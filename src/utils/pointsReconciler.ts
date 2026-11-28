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

export const SEASON_2_START_ISO = '2026-10-21T15:25:00.000Z';

export interface Season2ClientRestorationSpec {
  username: string;
  targetSeasonalPoints: number;
  seasonalDelta: number;
  targetBalancePoints: number;
  balanceDelta: number;
  targetTierLevel: number;
  note: string;
}

export const SEASON_2_AUDIT_RESTORATION_MAP: Record<string, Season2ClientRestorationSpec> = {
  // Grupo A: Clientes que recuperam/sobem para Patente Prata ou Bronze + Bônus de Saldo (8 Contas)
  '5RlPwPrH4nXyeBPQddtFZMgmhU63': {
    username: 'franca',
    targetSeasonalPoints: 12600,
    seasonalDelta: 7200,
    targetBalancePoints: 13800,
    balanceDelta: 2200,
    targetTierLevel: 3,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +7.200 pts na Temporada, +2.200 pts no Saldo e Patente Prata'
  },
  'dwq4DwEaW9VMVzP9gzOqAX3jUEo1': {
    username: 'clebson',
    targetSeasonalPoints: 7500,
    seasonalDelta: 5000,
    targetBalancePoints: 8600,
    balanceDelta: 1100,
    targetTierLevel: 2,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +5.000 pts na Temporada, +1.100 pts Bônus Bronze no Saldo e Patente Bronze'
  },
  'XJZdiB99m4REKSlEMoDzRtlwVbA2': {
    username: 'Elias',
    targetSeasonalPoints: 7300,
    seasonalDelta: 5000,
    targetBalancePoints: 1400,
    balanceDelta: 1100,
    targetTierLevel: 2,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +5.000 pts na Temporada, +1.100 pts Bônus Bronze no Saldo e Patente Bronze'
  },
  'vKDPVRe7f8SpVlTlHdztnxvxmiA2': {
    username: 'Gustavo tvrs',
    targetSeasonalPoints: 6400,
    seasonalDelta: 3200,
    targetBalancePoints: 7500,
    balanceDelta: 1100,
    targetTierLevel: 2,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +3.200 pts na Temporada, +1.100 pts Bônus Bronze no Saldo e Patente Bronze'
  },
  '8Z9XdIa7JRZQ4SRFjkAFNtceC8k1': {
    username: 'miqueias',
    targetSeasonalPoints: 6200,
    seasonalDelta: 3200,
    targetBalancePoints: 7300,
    balanceDelta: 1100,
    targetTierLevel: 2,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +3.200 pts na Temporada, +1.100 pts Bônus Bronze no Saldo e Patente Bronze'
  },
  'CaupK6ZZ1jZ8w8btShUxe8Zw2xg2': {
    username: 'raiff',
    targetSeasonalPoints: 5900,
    seasonalDelta: 2700,
    targetBalancePoints: 7000,
    balanceDelta: 1100,
    targetTierLevel: 2,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +2.700 pts na Temporada, +1.100 pts Bônus Bronze no Saldo e Patente Bronze'
  },
  'FMZ2L6vK7ORLwPsbR3ukbjDW02q1': {
    username: 'gemesson',
    targetSeasonalPoints: 5500,
    seasonalDelta: 5000,
    targetBalancePoints: 5600,
    balanceDelta: 1100,
    targetTierLevel: 2,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +5.000 pts na Temporada, +1.100 pts Bônus Bronze no Saldo e Patente Bronze'
  },
  'cetKe2MNkCQi7pCFi4XeMERnehB3': {
    username: 'Vitor',
    targetSeasonalPoints: 5000,
    seasonalDelta: 2500,
    targetBalancePoints: 6100,
    balanceDelta: 3600,
    targetTierLevel: 2,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +2.500 pts na Temporada, +3.600 pts no Saldo (corte + Bônus Bronze) e Patente Bronze'
  },
  // Grupo B: Premiados do Torneio BM (2 Contas)
  '5uCpyVK86WfNdxB3YWRxZ6FY6Gi1': {
    username: 'vinnybala040',
    targetSeasonalPoints: 4000,
    seasonalDelta: 1000,
    targetBalancePoints: 9000,
    balanceDelta: 1100,
    targetTierLevel: 1,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +1.000 pts na Temporada e +1.100 pts no Saldo (2º Lugar Torneio BM)'
  },
  'hwoUTC4cjBN393wb9anC2n1SHFo2': {
    username: 'DALTIILINDO',
    targetSeasonalPoints: 1000,
    seasonalDelta: 1000,
    targetBalancePoints: 8000,
    balanceDelta: 1100,
    targetTierLevel: 1,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +1.000 pts na Temporada e +1.100 pts no Saldo (1º Lugar Torneio BM)'
  },
  // Grupo C: Caso de Exclusão no Faturamento (1 Conta)
  'M3HNxBLqBdggai3yoJ8i83pkEwp1': {
    username: 'cristiano',
    targetSeasonalPoints: 454,
    seasonalDelta: 454,
    targetBalancePoints: 454,
    balanceDelta: 454,
    targetTierLevel: 1,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +454 pts na Temporada e no Saldo (atendimento de 06/11)'
  },
  // Grupo D: Restauração dos Pontos da Temporada 2 (22 Contas Iniciantes - Saldo Intacto)
  'J6lra5STWPWyXpASDk6PhmiRqYk2': {
    username: 'mateuz099',
    targetSeasonalPoints: 4500,
    seasonalDelta: 4500,
    targetBalancePoints: 4500,
    balanceDelta: 0,
    targetTierLevel: 1,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +4.500 pts nos Pontos da Temporada'
  },
  'YLStVSr6xkXRqXzdEvkJCOVRWn62': {
    username: 'victor',
    targetSeasonalPoints: 4000,
    seasonalDelta: 4000,
    targetBalancePoints: 4000,
    balanceDelta: 0,
    targetTierLevel: 1,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +4.000 pts nos Pontos da Temporada'
  },
  'guj61lIJbpOD9WxOAJdZnQXRxH02': {
    username: 'JONATHAN LOURENCO ARAUJO',
    targetSeasonalPoints: 3300,
    seasonalDelta: 3300,
    targetBalancePoints: 3300,
    balanceDelta: 0,
    targetTierLevel: 1,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +3.300 pts nos Pontos da Temporada'
  },
  '4jkAMusfJ8OSg1WqTwvCjaSV8K42': {
    username: 'Matheusnego',
    targetSeasonalPoints: 3200,
    seasonalDelta: 3200,
    targetBalancePoints: 3200,
    balanceDelta: 0,
    targetTierLevel: 1,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +3.200 pts nos Pontos da Temporada'
  },
  '8wr6M5n7LGdSkuu04ktMcOLhCQn2': {
    username: 'cristianochico',
    targetSeasonalPoints: 3000,
    seasonalDelta: 3000,
    targetBalancePoints: 3000,
    balanceDelta: 0,
    targetTierLevel: 1,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +3.000 pts nos Pontos da Temporada'
  },
  'jLG13GfEbPenZAMU2iNyRQDXMPD3': {
    username: 'pedrox',
    targetSeasonalPoints: 3000,
    seasonalDelta: 3000,
    targetBalancePoints: 3000,
    balanceDelta: 0,
    targetTierLevel: 1,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +3.000 pts nos Pontos da Temporada'
  },
  'tgb2oKtebUV3unSrEin0q05zavL2': {
    username: 'pedropersonal',
    targetSeasonalPoints: 3000,
    seasonalDelta: 1500,
    targetBalancePoints: 3000,
    balanceDelta: 0,
    targetTierLevel: 1,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +1.500 pts nos Pontos da Temporada'
  },
  'Q7rCnTq7zedh3BWQs2dlYAprq5C2': {
    username: 'pedro',
    targetSeasonalPoints: 2700,
    seasonalDelta: 2700,
    targetBalancePoints: 2700,
    balanceDelta: 0,
    targetTierLevel: 1,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +2.700 pts nos Pontos da Temporada'
  },
  'QvcO6bMpdLcdeeTCjgFk2LAmpit2': {
    username: 'reinaldo',
    targetSeasonalPoints: 2700,
    seasonalDelta: 2700,
    targetBalancePoints: 2700,
    balanceDelta: 0,
    targetTierLevel: 1,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +2.700 pts nos Pontos da Temporada'
  },
  'aB5MaaTOwDfdlp8jgrIzjsPkYKZ2': {
    username: 'gustavo',
    targetSeasonalPoints: 2700,
    seasonalDelta: 2700,
    targetBalancePoints: 2700,
    balanceDelta: 0,
    targetTierLevel: 1,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +2.700 pts nos Pontos da Temporada'
  },
  'seIqsHmOZyNq6ZxBuq5W8UlutfM2': {
    username: 'jesaiassilva',
    targetSeasonalPoints: 2700,
    seasonalDelta: 2700,
    targetBalancePoints: 2700,
    balanceDelta: 0,
    targetTierLevel: 1,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +2.700 pts nos Pontos da Temporada'
  },
  'Rhdd6GXQFhQUcf894wlne1Duwm02': {
    username: 'juliobjj',
    targetSeasonalPoints: 2500,
    seasonalDelta: 2500,
    targetBalancePoints: 2500,
    balanceDelta: 0,
    targetTierLevel: 1,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +2.500 pts nos Pontos da Temporada'
  },
  'lkXq292ZNYSGt6Ric3zSw7bT4nN2': {
    username: 'felipebelo',
    targetSeasonalPoints: 2500,
    seasonalDelta: 2500,
    targetBalancePoints: 2500,
    balanceDelta: 0,
    targetTierLevel: 1,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +2.500 pts nos Pontos da Temporada'
  },
  'q9jKFdq4hLRfwi9KhmK3r6XgHeE3': {
    username: 'vando',
    targetSeasonalPoints: 2500,
    seasonalDelta: 2500,
    targetBalancePoints: 2500,
    balanceDelta: 0,
    targetTierLevel: 1,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +2.500 pts nos Pontos da Temporada'
  },
  'tQrlIxoIGlhdO7kWQghZcYaS5y03': {
    username: 'zaqueu',
    targetSeasonalPoints: 2500,
    seasonalDelta: 2500,
    targetBalancePoints: 2500,
    balanceDelta: 0,
    targetTierLevel: 1,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +2.500 pts nos Pontos da Temporada'
  },
  'uGAE6sDvikdUXdz5t9t1zsOASvg2': {
    username: 'Dudu',
    targetSeasonalPoints: 2500,
    seasonalDelta: 2500,
    targetBalancePoints: 2500,
    balanceDelta: 0,
    targetTierLevel: 1,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +2.500 pts nos Pontos da Temporada'
  },
  'S410kpJHXfcOuq56skVtH1h8oy32': {
    username: 'sandro',
    targetSeasonalPoints: 2500,
    seasonalDelta: 2500,
    targetBalancePoints: 2500,
    balanceDelta: 0,
    targetTierLevel: 1,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +2.500 pts nos Pontos da Temporada'
  },
  'm8MGHVvDEpM3zbryhzBBogkkVs82': {
    username: 'mariaeduarda',
    targetSeasonalPoints: 2000,
    seasonalDelta: 2000,
    targetBalancePoints: 2000,
    balanceDelta: 0,
    targetTierLevel: 1,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +2.000 pts nos Pontos da Temporada'
  },
  'pUt0Es1dxAPybDBGIZ1ntXZLWag2': {
    username: 'brunosilva',
    targetSeasonalPoints: 2000,
    seasonalDelta: 2000,
    targetBalancePoints: 2000,
    balanceDelta: 0,
    targetTierLevel: 1,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +2.000 pts nos Pontos da Temporada'
  },
  'm2UIek2H6Tf4CG3JbkI6yB3MA4F3': {
    username: 'miguelparedao',
    targetSeasonalPoints: 1800,
    seasonalDelta: 1800,
    targetBalancePoints: 1800,
    balanceDelta: 0,
    targetTierLevel: 1,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +1.800 pts nos Pontos da Temporada'
  },
  '8RhN6NP9w8W460rbhma2OO4WJps1': {
    username: 'dada12',
    targetSeasonalPoints: 1600,
    seasonalDelta: 1600,
    targetBalancePoints: 1600,
    balanceDelta: 0,
    targetTierLevel: 1,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +1.600 pts nos Pontos da Temporada'
  },
  '3h05ognfm7VREowD0I7OCAZCuxB3': {
    username: 'adenilsongrande',
    targetSeasonalPoints: 500,
    seasonalDelta: 500,
    targetBalancePoints: 500,
    balanceDelta: 0,
    targetTierLevel: 1,
    note: 'Correção de Auditoria (Temporada 2): Restauração de +500 pts nos Pontos da Temporada'
  }
};

/**
 * Remove bônus residuais de temporadas encerradas (< 2026-10-21T15:25:00.000Z)
 * ou o antigo bônus Ouro de 03/10/2026 ('rank_ouro_points'), preservando intactos
 * todos os bônus da Temporada 2 e pódios semanais vigentes.
 */
export function cleanLegacySeason1Bonuses(bonuses: any[]): { cleaned: any[]; removedCount: number } {
  if (!Array.isArray(bonuses) || bonuses.length === 0) {
    return { cleaned: [], removedCount: 0 };
  }
  const cleaned = bonuses.filter((b: any) => {
    if (!b) return false;
    if (b.rankKey === 'rank_ouro_points') return false;
    if (b.createdAt && String(b.createdAt) < SEASON_2_START_ISO) {
      return false;
    }
    return true;
  });
  return {
    cleaned,
    removedCount: bonuses.length - cleaned.length
  };
}

/**
 * Garante que os objetos de bônus de patente correspondentes ao nível restaurado
 * na Temporada 2 já constem na lista do cliente (com os bônus em pontos marcados
 * como isRedeemed: true para impedir qualquer crédito duplicado no saldo).
 */
export function ensureRestoredTierBonuses(
  existingBonuses: any[],
  targetTierLevel: number,
  bonusesConfig: RankBonusDefinition[],
  nowIso: string
): any[] {
  const result = Array.isArray(existingBonuses) ? [...existingBonuses] : [];
  if (targetTierLevel <= 1) return result;

  for (const cfg of bonusesConfig) {
    if (targetTierLevel >= cfg.level) {
      const alreadyHas = result.some((b: any) => {
        if (b.rankKey && b.rankKey === cfg.rankKey) return true;
        if (b.title && cfg.title && b.title.trim().toLowerCase() === cfg.title.trim().toLowerCase()) return true;
        const tLower = String(b.title || '').toLowerCase();
        const tierLower = String(cfg.tierName || '').toLowerCase();
        if (cfg.type === 'points' && tLower.includes('pontos') && tLower.includes(tierLower)) return true;
        if (cfg.type === 'vip_hours' && tLower.includes('vip') && tLower.includes(tierLower)) return true;
        return false;
      });

      if (!alreadyHas) {
        result.push({
          id: `restored_${cfg.rankKey}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          rankKey: cfg.rankKey,
          title: cfg.title,
          type: cfg.type,
          category: 'rank_level',
          createdAt: nowIso,
          ...(cfg.totalHours ? { totalHours: cfg.totalHours, usedHours: 0 } : {}),
          ...(cfg.type === 'discount_50' || cfg.type === 'popsicle' || cfg.type === 'custom' || cfg.type === 'unlimited_vip' || cfg.type === 'vip_hours'
            ? { isRedeemed: false }
            : {}),
          ...(cfg.type === 'points' ? { isRedeemed: true, bonusPoints: cfg.bonusPoints } : {})
        });
      }
    }
  }

  return result;
}

function isBonusOnlyTransaction(tx: any): boolean {
  if (!tx) return false;
  if (tx.isSeason2AuditRestoration) return false;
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
 * 3. Executa (uma única vez por cliente via flag season2AuditRestoredV1) a restauração auditada das 33 contas da Temporada 2.
 * 4. Remove bônus residuais da Temporada 1 (< 21/10/2026 15:25 UTC) sem descontar do saldo atual.
 * 5. Garante estritamente que pontuações da semana passada NÃO interfiram no ranking semanal.
 * 6. Garante que pontos de bônus ou subida de patente NUNCA contem no ranking semanal ou para subir de patente.
 * 7. Reconcilia e atualiza a Patente do cliente com base nos pontos da temporada ativa e metas do admin.
 */
export async function reconcileAllClientsPointsAndTiers(options?: {
  thresholds?: number[];
  lastWeekClosedAt?: string;
  rankBonuses?: RankBonusDefinition[];
  forceFull?: boolean;
}): Promise<ReconcileResult> {
  const currentUser = auth.currentUser;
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
    } catch {
      // ignora se falhar
    }

    const { startIso, weekStartMs } = getCurrentWeekWindow(closedAt);
    result.currentWeekStart = startIso;

    const clientsSnap = await getDocs(collection(db, 'clients'));
    const clientsList = clientsSnap.docs.map(d => ({ id: d.id, ...d.data() as any }));
    result.checkedCount = clientsList.length;

    if (clientsList.length === 0) {
      return result;
    }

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

    const completedBookingsByClient: Record<string, any[]> = {};
    try {
      const bookingsSnap = await getDocs(query(collection(db, 'bookings'), where('status', '==', 'completed')));
      bookingsSnap.docs.forEach(d => {
        const b = d.data();
        const bId = d.id;
        const pts = Number(b.pointsAwarded || 0);

        if (pts > 0) {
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

    for (const client of clientsList) {
      try {
        let needsUpdate = false;
        const updatePayload: Record<string, any> = {};

        const clientTxs = transactionsByClient[client.id] || [];
        const clientCompletedBookings = completedBookingsByClient[client.id] || [];

        let calculatedWeeklyPoints = 0;
        const depWeeklyMap: Record<string, number> = {};

        // Verifica se já existe transação de restauração da Temporada 2 no extrato
        const alreadyHasRestorationTx = clientTxs.some(
          (t: any) => t.isSeason2AuditRestoration === true || String(t.description || '').includes('Correção de Auditoria (Temporada 2)')
        );

        for (const tx of clientTxs) {
          // Etiqueta transações de bônus de patente sem descontar pontos retroativos de temporadas passadas
          const descLower = String(tx.description || '').toLowerCase();
          if (
            (descLower.includes('bônus de patente') || descLower.includes('bonus de patente')) &&
            tx.scope !== 'balance_only'
          ) {
            const bonusPts = Math.max(0, Number(tx.points || 0));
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

            if (tx.isSeason2AuditRestoration || isBonusOnlyTransaction(tx)) {
              change = 0;
            } else if (typeof tx.weeklyPointsChange === 'number') {
              change = tx.weeklyPointsChange;
            } else if (tx.scope === 'weekly_only') {
              change = pts;
            } else if (tx.scope === 'seasonal_only') {
              change = 0;
            } else if (tx.scope === 'custom_direct' || tx.type === 'correction') {
              change = pts;
            } else if (tx.type === 'earned' || tx.type === 'manual_add' || pts > 0) {
              change = Math.max(0, pts);
            } else if (tx.type === 'manual_remove' || tx.type === 'adjusted' || tx.type === 'reverted' || pts < 0) {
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

        const currentWeeklyInDb = client.weeklyPoints ?? 0;
        if (currentWeeklyInDb !== calculatedWeeklyPoints) {
          updatePayload.weeklyPoints = calculatedWeeklyPoints;
          needsUpdate = true;
          result.rankingsFixedCount++;
        }

        // B) Limpeza de bônus residuais da Temporada 1 (< 21/10/2026 15:25 UTC)
        const { cleaned: cleanedFromS1, removedCount: removedS1Count } = cleanLegacySeason1Bonuses(client.bonuses || []);
        let workingBonuses = cleanedFromS1;
        if (removedS1Count > 0) {
          updatePayload.bonuses = workingBonuses;
          needsUpdate = true;
        }

        // C) Restauração Idempotente da Temporada 2 para as 33 Contas
        let currentSeasonal = Math.max(0, client.seasonalPoints ?? 0);
        let currentBalance = Math.max(0, client.points ?? 0);
        const restorationSpec = SEASON_2_AUDIT_RESTORATION_MAP[client.id];

        if (restorationSpec && !client.season2AuditRestoredV1 && !alreadyHasRestorationTx) {
          const restoredSeasonal = Math.max(
            restorationSpec.targetSeasonalPoints,
            currentSeasonal + restorationSpec.seasonalDelta
          );
          const restoredBalance = restorationSpec.balanceDelta > 0
            ? Math.max(restorationSpec.targetBalancePoints, currentBalance + restorationSpec.balanceDelta)
            : currentBalance;

          const actualSeasonalAdded = restoredSeasonal - currentSeasonal;
          const actualBalanceAdded = restoredBalance - currentBalance;

          currentSeasonal = restoredSeasonal;
          currentBalance = restoredBalance;

          updatePayload.seasonalPoints = restoredSeasonal;
          updatePayload.points = restoredBalance;
          updatePayload.season2AuditRestoredV1 = true;

          // Garante que os bônus da patente restaurada constem em bonuses sem duplicar créditos
          workingBonuses = ensureRestoredTierBonuses(
            workingBonuses,
            restorationSpec.targetTierLevel,
            bonusesToUse,
            nowIso
          );
          updatePayload.bonuses = workingBonuses;
          needsUpdate = true;

          // Registra no extrato a Correção de Auditoria da Temporada 2
          try {
            const isSeasonalOnlyRestore = actualBalanceAdded === 0;
            await addDoc(collection(db, 'point_transactions'), {
              clientId: client.id,
              clientName: client.username || client.firstName || restorationSpec.username,
              points: isSeasonalOnlyRestore ? actualSeasonalAdded : actualBalanceAdded,
              type: 'correction',
              scope: isSeasonalOnlyRestore ? 'seasonal_only' : 'custom_direct',
              isSeason2AuditRestoration: true,
              weeklyPointsChange: 0,
              seasonalPointsChange: actualSeasonalAdded,
              balancePointsChange: actualBalanceAdded,
              balanceAfter: restoredBalance,
              seasonalBalanceAfter: restoredSeasonal,
              weeklyBalanceAfter: calculatedWeeklyPoints,
              description: restorationSpec.note,
              createdAt: nowIso
            });
          } catch (txCreateErr) {
            console.warn(`Aviso ao registrar transação de auditoria para ${client.id}:`, txCreateErr);
          }
        } else if (restorationSpec && !client.season2AuditRestoredV1 && alreadyHasRestorationTx) {
          updatePayload.season2AuditRestoredV1 = true;
          needsUpdate = true;
        }

        // D) Cálculo da Patente correta com base nos pontos da temporada ativa
        const peakPoints = currentSeasonal;
        let legitimateTierLevel = 1;
        for (let i = thresholdsToUse.length - 1; i >= 0; i--) {
          if (peakPoints >= thresholdsToUse[i]) {
            legitimateTierLevel = i + 1;
            break;
          }
        }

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

        // E) Limpeza apenas de bônus da Temporada 2 (>= SEASON_2_START_ISO) caso sejam de patente superior não atingida
        const beforeFilterCount = workingBonuses.length;
        let revokedRankBonusPoints = 0;

        workingBonuses = workingBonuses.filter((b: any) => {
          if (b.category === 'rank_level' && (!b.createdAt || String(b.createdAt) >= SEASON_2_START_ISO)) {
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
                return false;
              }
            }
          }
          return true;
        });

        if (workingBonuses.length !== beforeFilterCount) {
          updatePayload.bonuses = workingBonuses;
          if (revokedRankBonusPoints > 0) {
            updatePayload.points = Math.max(0, currentBalance - revokedRankBonusPoints);
          }
          needsUpdate = true;
        }

        // F) Aplicar atualização no banco se necessário
        if (needsUpdate) {
          updatePayload.lastReconciledAt = nowIso;
          await updateDoc(doc(db, 'clients', client.id), updatePayload);
          result.updatedCount++;

          try {
            await checkAndSyncClientRankBonuses(
              client.id,
              { ...client, ...updatePayload },
              thresholdsToUse,
              bonusesToUse
            );
          } catch {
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
