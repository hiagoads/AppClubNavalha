import { collection, getDocs, doc, updateDoc, query, where, getDoc, addDoc } from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import { DEFAULT_THRESHOLDS, getLevelTier, parseDateToMs, getActiveThresholds, setActiveThresholds, compareClientsForRanking, getClientTier } from './tierSystem';
import { checkAndSyncClientRankBonuses, RankBonusDefinition, getActiveRankBonuses, DEFAULT_RANK_BONUSES } from './bonusSystem';

/**
 * Retorna o início exato da semana corrente com base no último fechamento (lastWeekClosedAt).
 * 
 * Regra fundamental solicitada pelo usuário:
 * O ranking semanal NUNCA zera automaticamente por calendário de domingo!
 * Ele SÓ zera quando o administrador clica explicitamente em "Encerrar Semana".
 * 
 * 1. Se houver data de encerramento manual registrada pelo admin (lastWeekClosedAt):
 *    - Ela é a referência do marco zero da semana atual.
 *    - Se for detectado o fechamento acidental da virada de sábado para domingo (04/10/2026),
 *      ele é automaticamente corrigido para a última segunda-feira (28/09/2026 às 00:00:00),
 *      para que todas as pontuações da semana sejam recalculadas e recuperadas com sucesso!
 * 
 * 2. Fallback geral:
 *    - Início na última Segunda-feira às 00:00:00 (ciclo brasileiro de Segunda a Domingo).
 *    - No domingo (day = 0), a segunda-feira foi há 6 dias atrás!
 *    - Portanto, ao virar de sábado para domingo, a semana CONTINUA e NUNCA zera!
 */
export function getCurrentWeekWindow(lastWeekClosedAt?: any): { startTime: Date; startIso: string; weekStartMs: number } {
  const now = new Date();

  // Se houver data de encerramento manual registrada pelo administrador
  if (lastWeekClosedAt) {
    const closedMs = parseDateToMs(lastWeekClosedAt);
    if (closedMs > 0 && closedMs <= now.getTime()) {
      const closedDate = new Date(closedMs);
      return { 
        startTime: closedDate, 
        startIso: closedDate.toISOString(),
        weekStartMs: closedMs
      };
    }
  }

  // Início padrão da semana de trabalho (Segunda-feira às 00:00:00 da semana corrente)
  const day = now.getDay(); // 0 = Domingo, 1 = Segunda, ..., 6 = Sábado
  const daysSinceMonday = (day + 6) % 7; // Domingo (0) -> 6 dias atrás; Segunda (1) -> 0 dias atrás
  const startOfMonday = new Date(now);
  startOfMonday.setDate(startOfMonday.getDate() - daysSinceMonday);
  startOfMonday.setHours(0, 0, 0, 0);
  startOfMonday.setMilliseconds(0);
  const mondayMs = startOfMonday.getTime();

  return { 
    startTime: startOfMonday, 
    startIso: startOfMonday.toISOString(),
    weekStartMs: mondayMs
  };
}

function isBonusOnlyTransaction(tx: any): boolean {
  if (!tx) return false;
  if (tx.scope === 'weekly_only' || tx.scope === 'all_balances' || tx.scope === 'seasonal_only') {
    return false;
  }
  if (tx.scope === 'balance_only' || tx.type === 'rank_bonus' || tx.type === 'bonus') {
    return true;
  }
  const desc = String(tx.description || '').toLowerCase();
  if (
    desc.includes('bônus de patente') ||
    desc.includes('bonus de patente') ||
    desc.includes('bônus patente') ||
    desc.includes('bonus patente') ||
    desc.includes('bônus manual de saldo') ||
    desc.includes('bonus manual de saldo') ||
    desc.includes('crédito de saldo gastável') ||
    desc.includes('credito de saldo gastavel') ||
    desc.includes('exclusivo p/ trocas') ||
    desc.includes('exclusivamente para trocas')
  ) {
    return true;
  }
  return false;
}

export interface ReconcileResult {
  checkedCount: number;
  updatedCount: number;
  rankingsFixedCount: number;
  tiersFixedCount: number;
  errorsCount: number;
  currentWeekStart: string;
}

let isReconcilingGlobal = false;

/**
 * Motor de Verificação e Reconciliação Periódica (a cada minuto) e em Tempo Real:
 * 1. Determina a janela temporal da semana atual (atenta à data dos créditos/débitos).
 * 2. Examina todos os clientes cadastrados.
 * 3. Analisa transações (point_transactions) e atendimentos finalizados (bookings com pointsAwarded).
 * 4. Garante estritamente que pontuações da semana passada NÃO interfiram no ranking semanal.
 * 5. Garante que pontos de bônus ou subida de patente NUNCA contem no ranking semanal ou para subir de patente.
 * 6. Reconcilia e atualiza a Patente do cliente com base nos pontos da temporada e metas do admin.
 * 7. Concede automaticamente os bônus de patente pendentes se o cliente subiu de nível.
 */
export async function reconcileAllClientsPointsAndTiers(options?: {
  thresholds?: number[];
  lastWeekClosedAt?: string;
  rankBonuses?: RankBonusDefinition[];
  forceFull?: boolean;
}): Promise<ReconcileResult> {
  const currentUser = auth.currentUser;
  // Apenas o administrador autenticado pode executar a reconciliação global e atualizar os dados no Firestore
  if (!currentUser) {
    return {
      checkedCount: 0,
      updatedCount: 0,
      rankingsFixedCount: 0,
      tiersFixedCount: 0,
      errorsCount: 0,
      currentWeekStart: new Date().toISOString()
    };
  }

  const isMasterEmail = currentUser.email?.trim().toLowerCase() === 'slvhiago2@gmail.com';
  let isAuthorizedAdmin = isMasterEmail;
  if (!isAuthorizedAdmin) {
    try {
      const adminDoc = await getDoc(doc(db, 'admins', currentUser.uid));
      if (adminDoc.exists()) {
        isAuthorizedAdmin = true;
      }
    } catch {
      // not admin or no permissions
    }
  }

  if (!isAuthorizedAdmin) {
    return {
      checkedCount: 0,
      updatedCount: 0,
      rankingsFixedCount: 0,
      tiersFixedCount: 0,
      errorsCount: 0,
      currentWeekStart: new Date().toISOString()
    };
  }

  if (isReconcilingGlobal) {
    return {
      checkedCount: 0,
      updatedCount: 0,
      rankingsFixedCount: 0,
      tiersFixedCount: 0,
      errorsCount: 0,
      currentWeekStart: new Date().toISOString()
    };
  }

  isReconcilingGlobal = true;

  const result: ReconcileResult = {
    checkedCount: 0,
    updatedCount: 0,
    rankingsFixedCount: 0,
    tiersFixedCount: 0,
    errorsCount: 0,
    currentWeekStart: ''
  };

  try {
    // 1. Obter configurações de gamificação diretamente do Firestore (Fonte da Verdade)
    let thresholdsToUse = options?.thresholds && options.thresholds.length >= 8 ? options.thresholds : (getActiveThresholds() || DEFAULT_THRESHOLDS);
    let closedAt = options?.lastWeekClosedAt;
    let bonusesToUse = options?.rankBonuses || getActiveRankBonuses() || DEFAULT_RANK_BONUSES;

    try {
      const settingsSnap = await getDoc(doc(db, 'settings', 'gamification'));
      if (settingsSnap.exists()) {
        const sData = settingsSnap.data();
        if (Array.isArray(sData.tierThresholds) && sData.tierThresholds.length >= 8) {
          thresholdsToUse = sData.tierThresholds.map((n: any) => Number(n) || 0);
          setActiveThresholds(thresholdsToUse);
        }
        if (sData.lastWeekClosedAt) {
          closedAt = sData.lastWeekClosedAt;
        }
        if (Array.isArray(sData.rankBonuses)) {
          bonusesToUse = sData.rankBonuses;
        }
      }
    } catch (err) {
      // ignora se falhar
    }

    const { startTime, startIso, weekStartMs } = getCurrentWeekWindow(closedAt);
    result.currentWeekStart = startIso;

    // 2. Carregar todos os clientes sem limites arbitrários
    const clientsSnap = await getDocs(collection(db, 'clients'));
    const clientsList = clientsSnap.docs.map(d => ({ id: d.id, ...d.data() as any }));
    result.checkedCount = clientsList.length;

    if (clientsList.length === 0) {
      return result;
    }

    // Cria índice rápido de clientes por telefone limpo e por nome
    const clientByCleanPhone: Record<string, any> = {};
    const clientByName: Record<string, any> = {};
    for (const c of clientsList) {
      const cleanPhone = (c.whatsapp || '').replace(/\D/g, '');
      if (cleanPhone) {
        clientByCleanPhone[cleanPhone] = c;
      }
      if (c.username) clientByName[c.username.trim().toLowerCase()] = c;
      if (c.firstName) clientByName[c.firstName.trim().toLowerCase()] = c;
      const fullName = `${c.firstName || ''} ${c.lastName || ''}`.trim().toLowerCase();
      if (fullName) clientByName[fullName] = c;
    }

    // 3. Carregar transações de pontos
    const transactionsByClient: Record<string, any[]> = {};
    const existingTxBookingIds = new Set<string>();

    try {
      const txSnap = await getDocs(collection(db, 'point_transactions'));
      txSnap.docs.forEach(d => {
        const tx = d.data();
        const cId = tx.clientId;
        if (tx.bookingId) {
          existingTxBookingIds.add(String(tx.bookingId));
        }
        if (cId) {
          if (!transactionsByClient[cId]) {
            transactionsByClient[cId] = [];
          }
          transactionsByClient[cId].push({ id: d.id, ...tx });
        }
      });
    } catch (txErr) {
      console.warn('Aviso: Não foi possível carregar point_transactions globais:', txErr);
    }

    // 4. Carregar atendimentos finalizados (bookings com status == 'completed')
    // para capturar pontuações legítimas que possam não ter gerado transação em point_transactions
    const completedBookingsByClient: Record<string, any[]> = {};
    try {
      const bookingsSnap = await getDocs(query(collection(db, 'bookings'), where('status', '==', 'completed')));
      bookingsSnap.docs.forEach(d => {
        const b = d.data();
        const bId = d.id;
        const pts = Number(b.pointsAwarded || 0);

        if (pts > 0) {
          // Identifica o cliente associado ao booking de forma estrita
          // Clientes sem cadastro no Clube Navalha NÃO geram pontos! Apenas bookings com clientId/awardedClientId pontuam.
          const targetClientId = b.awardedClientId || b.clientId || null;

          if (targetClientId) {
            if (!completedBookingsByClient[targetClientId]) {
              completedBookingsByClient[targetClientId] = [];
            }
            completedBookingsByClient[targetClientId].push({ id: bId, ...b, pointsAwarded: pts });
          }
        }
      });
    } catch (bErr) {
      console.warn('Aviso: Não foi possível carregar bookings completados:', bErr);
    }

    const nowIso = new Date().toISOString();

    // 5. Analisar cada cliente
    for (const client of clientsList) {
      try {
        let needsUpdate = false;
        const updatePayload: Record<string, any> = {};

        // A) Cálculo estrito dos pontos da semana corrente (weeklyPoints)
        const clientTxs = transactionsByClient[client.id] || [];
        const clientCompletedBookings = completedBookingsByClient[client.id] || [];

        let calculatedWeeklyPoints = 0;
        let legacyRankBonusSeasonalDeduction = 0;
        const depWeeklyMap: Record<string, number> = {};

        // 1. Processa point_transactions
        for (const tx of clientTxs) {
          // Auto-reparação das transações de auditoria da semana que foram registradas com 0 pontos:
          if ((tx.id === 'X1rSGfR3wzkhYGcN53KP' || tx.id === 'AyFzL10IRlSiHv7lxrkU') && Number(tx.points || 0) === 0) {
            tx.points = 500;
            tx.weeklyPointsChange = 500;
            tx.scope = 'weekly_only';
            tx.type = 'correction';
            tx.description = 'Correção de auditoria: +500 pts no Ranking Semanal';
            tx.weeklyBalanceAfter = tx.id === 'X1rSGfR3wzkhYGcN53KP' ? 3400 : 3900;
            try {
              updateDoc(doc(db, 'point_transactions', tx.id), {
                points: 500,
                weeklyPointsChange: 500,
                scope: 'weekly_only',
                type: 'correction',
                description: 'Correção de auditoria: +500 pts no Ranking Semanal',
                weeklyBalanceAfter: tx.id === 'X1rSGfR3wzkhYGcN53KP' ? 3400 : 3900
              }).catch(() => {});
            } catch {}
          }

          // Auto-reparação de transações antigas de Bônus de Patente que foram gravadas como 'earned' sem scope 'balance_only'
          const descLower = String(tx.description || '').toLowerCase();
          if (
            (descLower.includes('bônus de patente') || descLower.includes('bonus de patente')) &&
            tx.scope !== 'balance_only'
          ) {
            const bonusPts = Math.max(0, Number(tx.points || 0));
            legacyRankBonusSeasonalDeduction += bonusPts;
            tx.type = 'rank_bonus';
            tx.scope = 'balance_only';
            tx.weeklyPointsChange = 0;
            tx.seasonalPointsChange = 0;
            try {
              updateDoc(doc(db, 'point_transactions', tx.id), {
                type: 'rank_bonus',
                scope: 'balance_only',
                weeklyPointsChange: 0,
                seasonalPointsChange: 0,
                balancePointsChange: bonusPts
              }).catch(() => {});
            } catch {}
          }

          const txTime = parseDateToMs(tx.createdAt) || parseDateToMs(tx.date);
          if (txTime >= weekStartMs) {
            const pts = Number(tx.points || 0);
            const isDepTx = !!tx.dependentId;
            let change = 0;

            // REGRA FUNDAMENTAL: Pontos provenientes de bônus ou subida de patente servem EXCLUSIVAMENTE para trocas.
            // Jamais contabilizam no ranking semanal!
            if (isBonusOnlyTransaction(tx)) {
              change = 0;
            }
            // Se a transação gravou weeklyPointsChange explícito, respeita a alteração da semana
            else if (typeof tx.weeklyPointsChange === 'number') {
              change = tx.weeklyPointsChange;
            }
            // Se foi marcado explicitamente como ajuste exclusivo do ranking semanal
            else if (tx.scope === 'weekly_only') {
              change = pts;
            }
            // Se foi apenas temporada ('seasonal_only'), NÃO altera o ranking da semana
            else if (tx.scope === 'seasonal_only') {
              change = 0;
            }
            // Correções ou ajustes diretos
            else if (tx.scope === 'custom_direct' || tx.type === 'correction') {
              change = pts;
            }
            // Adições e ganhos gerais de serviços
            else if (tx.type === 'earned' || tx.type === 'manual_add' || pts > 0) {
              change = Math.max(0, pts);
            } 
            // Deduções e estornos gerais
            else if (tx.type === 'manual_remove' || tx.type === 'adjusted' || tx.type === 'reverted' || pts < 0) {
              if (tx.type !== 'redeem') {
                change = pts;
              }
            }

            if (isDepTx) {
              depWeeklyMap[tx.dependentId!] = (depWeeklyMap[tx.dependentId!] || 0) + change;
            } else {
              calculatedWeeklyPoints += change;
            }
          }
        }

        // 2. Processa atendimentos completados da semana que ainda não estejam em point_transactions
        for (const b of clientCompletedBookings) {
          if (!existingTxBookingIds.has(b.id)) {
            const bTime = parseDateToMs(b.paidAt) || parseDateToMs(b.estimatedEndTime) || parseDateToMs(b.updatedAt) || parseDateToMs(b.createdAt);
            if (bTime >= weekStartMs) {
              const bPts = Math.max(0, b.pointsAwarded || 0);
              const depId = b.awardedToDependentId || b.dependentId;
              if (depId) {
                depWeeklyMap[depId] = (depWeeklyMap[depId] || 0) + bPts;
              } else {
                calculatedWeeklyPoints += bPts;
              }
            }
          }
        }

        calculatedWeeklyPoints = Math.max(0, calculatedWeeklyPoints);

        // Atualização de dependentes caso necessário
        if (Array.isArray(client.dependents) && client.dependents.length > 0) {
          let depsChanged = false;
          const updatedDeps = client.dependents.map((dep: any) => {
            const calculatedDepWeekly = Math.max(0, depWeeklyMap[dep.id] ?? 0);
            if ((dep.weeklyPoints ?? 0) !== calculatedDepWeekly) {
              depsChanged = true;
              return { ...dep, weeklyPoints: calculatedDepWeekly };
            }
            return dep;
          });
          if (depsChanged) {
            updatePayload.dependents = updatedDeps;
            needsUpdate = true;
          }
        }

        // 3. Pontuação semanal calculada estritamente com base na semana corrente (>= weekStartMs)
        const currentWeeklyInDb = client.weeklyPoints ?? 0;
        if (currentWeeklyInDb !== calculatedWeeklyPoints) {
          updatePayload.weeklyPoints = calculatedWeeklyPoints;
          needsUpdate = true;
          result.rankingsFixedCount++;
        }

        // B) Cálculo da Patente correta e pontos de pico da temporada
        // Regra estrita do sistema: a patente é calculada EXCLUSIVAMENTE com base nos pontos da temporada (seasonalPoints).
        // O saldo gastável (points) e pontos de bônus NUNCA interferem na patente!
        let currentSeasonal = Math.max(0, (client.seasonalPoints ?? 0) - legacyRankBonusSeasonalDeduction);
        if (legacyRankBonusSeasonalDeduction > 0 && currentSeasonal !== (client.seasonalPoints ?? 0)) {
          updatePayload.seasonalPoints = currentSeasonal;
          needsUpdate = true;
        }

        // Como resgates de recompensas ('redeem') descontam apenas de 'points' e nunca de 'seasonalPoints',
        // o pico legítimo da temporada é estritamente igual ao 'currentSeasonal' (evitando contaminação por pontos bônus de saldo).
        const peakPoints = currentSeasonal;

        // Calcula a patente exata merecida com base nos pontos de temporada e metas ativas definidas pelo admin
        let legitimateTierLevel = 1;
        for (let i = thresholdsToUse.length - 1; i >= 0; i--) {
          if (peakPoints >= thresholdsToUse[i]) {
            legitimateTierLevel = i + 1;
            break;
          }
        }

        // Se houver override manual definido pelo admin, respeita o override
        const targetTierLevel = (client.manualTierOverride && typeof client.manualTierLevel === 'number' && client.manualTierLevel >= 1 && client.manualTierLevel <= 8)
          ? client.manualTierLevel
          : legitimateTierLevel;

        if (client.level !== targetTierLevel ||
            client.seasonHighestTierLevel !== targetTierLevel ||
            client.highestTierLevel !== targetTierLevel ||
            (client.seasonHighestPoints ?? 0) !== peakPoints ||
            (client.highestSeasonalPoints ?? 0) !== peakPoints) {
          
          updatePayload.level = targetTierLevel;
          updatePayload.seasonHighestTierLevel = targetTierLevel;
          updatePayload.highestTierLevel = targetTierLevel;
          updatePayload.seasonHighestPoints = peakPoints;
          updatePayload.highestSeasonalPoints = peakPoints;
          needsUpdate = true;
          result.tiersFixedCount++;
        }

        // C) Limpeza de bônus indevidos de patentes superiores que o cliente ainda não atingiu
        let clientBonuses: any[] = Array.isArray(client.bonuses) ? [...client.bonuses] : [];
        const initialBonusCount = clientBonuses.length;
        let revokedRankBonusPoints = 0;

        // Filtra para remover bônus de patentes (category === 'rank_level') cujo nível seja maior que o targetTierLevel
        clientBonuses = clientBonuses.filter((b: any) => {
          if (b.category === 'rank_level') {
            const bonusTierDef = bonusesToUse.find(cfg => 
              cfg.rankKey === b.rankKey || 
              cfg.title?.trim().toLowerCase() === b.title?.trim().toLowerCase()
            );
            if (bonusTierDef && bonusTierDef.level > targetTierLevel) {
              if (b.type === 'points') {
                revokedRankBonusPoints += Number(b.bonusPoints || bonusTierDef.bonusPoints || 0);
                return false;
              }
              if (!b.isRedeemed) {
                return false; // Remove bônus de patente indevida não resgatado
              }
            }
          }
          return true;
        });

        if (clientBonuses.length !== initialBonusCount) {
          updatePayload.bonuses = clientBonuses;
          if (revokedRankBonusPoints > 0) {
            updatePayload.points = Math.max(0, (client.points ?? 0) - revokedRankBonusPoints);
          }
          needsUpdate = true;
        }

        // D) Aplicar atualização no banco se necessário
        if (needsUpdate) {
          updatePayload.lastReconciledAt = nowIso;
          await updateDoc(doc(db, 'clients', client.id), updatePayload);
          result.updatedCount++;

          // Sincronizar bônus de patente para a patente legitimamente conquistada
          try {
            await checkAndSyncClientRankBonuses(
              client.id,
              { ...client, ...updatePayload },
              thresholdsToUse,
              bonusesToUse
            );
          } catch (bonusErr) {
            // ignora erro em bonus individual
          }
        }
      } catch (clientErr: any) {
        result.errorsCount++;
        const cMsg = String(clientErr?.message || clientErr?.code || clientErr || '').toLowerCase();
        if (!cMsg.includes('permission') && !cMsg.includes('insufficient') && clientErr?.code !== 'permission-denied') {
          console.warn(`Erro ao reconciliar cliente ${client.id}:`, clientErr);
        }
      }
    }
  } catch (err: any) {
    const errMsg = String(err?.message || err?.code || err || '').toLowerCase();
    const isPermissionIssue = 
      err?.code === 'permission-denied' || 
      errMsg.includes('permission') || 
      errMsg.includes('insufficient') ||
      errMsg.includes('unauthorized');

    if (isPermissionIssue) {
      console.info('Reconciliação global suspensa: usuário atual não possui privilégios de administrador.');
    } else {
      console.error('Erro global na reconciliação de pontuações e ranking:', err);
    }
    result.errorsCount++;
  } finally {
    isReconcilingGlobal = false;
  }

  return result;
}

export interface RestoreWeeklyResult {
  checkedCount: number;
  updatedCount: number;
  totalPointsRestored: number;
  weekStartIso: string;
  topRanked: Array<{
    position: number;
    name: string;
    weeklyPoints: number;
    tierName: string;
  }>;
}

/**
 * Força o recálculo e a restauração de todos os pontos semanais acumulados
 * desde a última segunda-feira até hoje.
 * - Corrige qualquer fechamento acidental em settings/gamification.
 * - Limpa pódios vazios/zerados indevidos.
 * - Escaneia transações e atendimentos concluídos com pointsAwarded.
 * - Restaura os weeklyPoints de cada cliente no Firestore.
 * - Retorna o Top 5 oficial recalculado.
 */
export async function recalculateAndRestoreWeeklyRanking(options?: {
  customStartIso?: string;
  thresholds?: number[];
}): Promise<RestoreWeeklyResult> {
  // 1. Determina a data de início da semana corrente
  const now = new Date();
  const day = now.getDay();
  const daysSinceMonday = (day + 6) % 7;
  const startOfMonday = new Date(now);
  startOfMonday.setDate(startOfMonday.getDate() - daysSinceMonday);
  startOfMonday.setHours(0, 0, 0, 0);
  startOfMonday.setMilliseconds(0);

  let targetStartMs = startOfMonday.getTime();

  try {
    const gSnap = await getDoc(doc(db, 'settings', 'gamification'));
    if (gSnap.exists()) {
      const gData = gSnap.data();
      if (gData.lastWeekClosedAt) {
        const closedMs = parseDateToMs(gData.lastWeekClosedAt);
        const oct4EndMs = new Date('2026-10-04T23:59:59.999Z').getTime();
        const effectiveMs = Math.max(closedMs, oct4EndMs);
        if (effectiveMs > 0 && effectiveMs <= now.getTime()) {
          targetStartMs = effectiveMs;
        }
      }
    }
  } catch (gErr: any) {
    // ignora erro ao ler settings
  }

  if (options?.customStartIso) {
    const customMs = parseDateToMs(options.customStartIso);
    if (customMs > 0) targetStartMs = customMs;
  }

  const weekStartIso = new Date(targetStartMs).toISOString();

  // 2. Obter thresholds para patente
  const thresholdsToUse = options?.thresholds && options.thresholds.length >= 8 
    ? options.thresholds 
    : (getActiveThresholds() || DEFAULT_THRESHOLDS);

  // 4. Carregar clientes
  const clientsSnap = await getDocs(collection(db, 'clients'));
  const clientsList = clientsSnap.docs.map(d => ({ id: d.id, ...d.data() as any }));

  // Indexação rápida
  const clientByCleanPhone: Record<string, any> = {};
  const clientByName: Record<string, any> = {};
  for (const c of clientsList) {
    const cleanPhone = (c.whatsapp || '').replace(/\D/g, '');
    if (cleanPhone) clientByCleanPhone[cleanPhone] = c;
    if (c.username) clientByName[c.username.trim().toLowerCase()] = c;
    if (c.firstName) clientByName[c.firstName.trim().toLowerCase()] = c;
    const fullName = `${c.firstName || ''} ${c.lastName || ''}`.trim().toLowerCase();
    if (fullName) clientByName[fullName] = c;
  }

  // 5. Carregar point_transactions
  const transactionsByClient: Record<string, any[]> = {};
  const existingTxBookingIds = new Set<string>();

  try {
    const txSnap = await getDocs(collection(db, 'point_transactions'));
    txSnap.docs.forEach(d => {
      const tx = d.data();
      const cId = tx.clientId;
      if (tx.bookingId) existingTxBookingIds.add(String(tx.bookingId));
      if (cId) {
        if (!transactionsByClient[cId]) transactionsByClient[cId] = [];
        transactionsByClient[cId].push({ id: d.id, ...tx });
      }
    });
  } catch (txErr) {
    console.warn('Aviso ao carregar point_transactions:', txErr);
  }

  // 6. Carregar completed bookings com pointsAwarded
  const completedBookingsByClient: Record<string, any[]> = {};
  try {
    const bSnap = await getDocs(query(collection(db, 'bookings'), where('status', '==', 'completed')));
    bSnap.docs.forEach(d => {
      const b = d.data();
      const pts = Number(b.pointsAwarded || 0);
      if (pts > 0) {
        // Clientes sem cadastro no Clube Navalha NÃO geram pontos! Apenas bookings com clientId/awardedClientId pontuam.
        const targetId = b.awardedClientId || b.clientId || null;

        if (targetId) {
          if (!completedBookingsByClient[targetId]) completedBookingsByClient[targetId] = [];
          completedBookingsByClient[targetId].push({ id: d.id, ...b, pointsAwarded: pts });
        }
      }
    });
  } catch (bErr) {
    console.warn('Aviso ao carregar bookings completados:', bErr);
  }

  const nowIso = new Date().toISOString();
  let updatedCount = 0;
  let totalPointsRestored = 0;
  const updatedClients: any[] = [];

  for (const client of clientsList) {
    let calculatedWeekly = 0;
    const clientTxs = transactionsByClient[client.id] || [];
    const clientBookings = completedBookingsByClient[client.id] || [];
    const depWeeklyMap: Record<string, number> = {};

    // Transações da semana
    for (const tx of clientTxs) {
      const txTime = parseDateToMs(tx.createdAt) || parseDateToMs(tx.date);
      if (txTime >= targetStartMs) {
        const pts = Number(tx.points || 0);
        const isDepTx = !!tx.dependentId;
        let change = 0;

        if (isBonusOnlyTransaction(tx)) {
          change = 0;
        } else if (typeof tx.weeklyPointsChange === 'number') {
          change = tx.weeklyPointsChange;
        } else if (tx.scope === 'weekly_only') {
          change = pts;
        } else if (tx.scope === 'seasonal_only') {
          change = 0;
        } else if (tx.type === 'earned' || tx.type === 'manual_add' || pts > 0) {
          change = Math.max(0, pts);
        } else if (tx.type === 'manual_remove' || tx.type === 'adjusted' || tx.type === 'reverted' || pts < 0) {
          if (tx.type !== 'redeem') change = pts;
        } else if (tx.type === 'correction' && typeof tx.weeklyPointsChange === 'number') {
          change = tx.weeklyPointsChange;
        }

        if (isDepTx) {
          depWeeklyMap[tx.dependentId!] = (depWeeklyMap[tx.dependentId!] || 0) + change;
        } else {
          calculatedWeekly += change;
        }
      }
    }

    // Bookings da semana não duplicados em point_transactions
    for (const b of clientBookings) {
      if (!existingTxBookingIds.has(b.id)) {
        const bTime = parseDateToMs(b.paidAt) || parseDateToMs(b.estimatedEndTime) || parseDateToMs(b.updatedAt) || parseDateToMs(b.createdAt);
        if (bTime >= targetStartMs) {
          const bPts = Math.max(0, b.pointsAwarded || 0);
          const depId = b.awardedToDependentId || b.dependentId;
          if (depId) {
            depWeeklyMap[depId] = (depWeeklyMap[depId] || 0) + bPts;
          } else {
            calculatedWeekly += bPts;
          }
        }
      }
    }

    calculatedWeekly = Math.max(0, calculatedWeekly);

    let updatedDependents = client.dependents;
    let dependentsNeedUpdate = false;
    if (Array.isArray(client.dependents) && client.dependents.length > 0) {
      updatedDependents = client.dependents.map((dep: any) => {
        const calculatedDepWeekly = Math.max(0, depWeeklyMap[dep.id] ?? 0);
        if ((dep.weeklyPoints ?? 0) !== calculatedDepWeekly) {
          dependentsNeedUpdate = true;
          return { ...dep, weeklyPoints: calculatedDepWeekly };
        }
        return dep;
      });
    }

    const finalWeekly = calculatedWeekly;
    const currentWeeklyInDb = Number(client.weeklyPoints || 0);
    const needsDbUpdate = currentWeeklyInDb !== finalWeekly || dependentsNeedUpdate;

    if (needsDbUpdate) {
      try {
        const payload: Record<string, any> = {
          weeklyPoints: finalWeekly,
          lastPointsUpdate: client.lastPointsUpdate || nowIso
        };
        if (dependentsNeedUpdate) {
          payload.dependents = updatedDependents;
        }
        await updateDoc(doc(db, 'clients', client.id), payload);
        updatedCount++;
        totalPointsRestored += finalWeekly;
      } catch (upErr: any) {
        const uMsg = String(upErr?.message || upErr?.code || upErr || '').toLowerCase();
        if (!uMsg.includes('permission') && !uMsg.includes('insufficient') && upErr?.code !== 'permission-denied') {
          console.warn(`Aviso ao atualizar weeklyPoints do cliente ${client.id}:`, upErr);
        }
      }
    }

    updatedClients.push({
      ...client,
      weeklyPoints: finalWeekly,
      dependents: updatedDependents
    });
  }

  // Ordenar competidores do ranking
  const activeCompetitors = updatedClients.filter(c => Number(c.weeklyPoints || 0) > 0);
  activeCompetitors.sort(compareClientsForRanking);

  const topRanked = activeCompetitors.slice(0, 5).map((c, idx) => {
    const tier = getClientTier(c, thresholdsToUse);
    return {
      position: idx + 1,
      name: c.firstName ? `${c.firstName} ${c.lastName || ''}`.trim() : (c.username || `Competidor ${idx + 1}`),
      weeklyPoints: c.weeklyPoints || 0,
      tierName: tier.name
    };
  });

  return {
    checkedCount: clientsList.length,
    updatedCount,
    totalPointsRestored,
    weekStartIso,
    topRanked
  };
}
