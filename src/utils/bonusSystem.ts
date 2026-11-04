import { doc, getDoc, updateDoc, increment, addDoc, collection, onSnapshot } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { DEFAULT_THRESHOLDS, getLevelTier, getClientTier, getActiveThresholds } from './tierSystem';
import { ClientBonus } from '../types';

/**
 * Verifica se um bônus expirou com base no prazo de validade (expiresAt).
 * Se for bônus do pódio semanal sem expiresAt explícito, mas com mais de 7 dias de criação,
 * também é considerado expirado.
 */
export function isBonusExpired(bonus: ClientBonus): boolean {
  if (!bonus) return false;

  const now = Date.now();

  if (bonus.expiresAt) {
    const expireTime = new Date(bonus.expiresAt).getTime();
    if (!isNaN(expireTime) && now > expireTime) {
      return true;
    }
  }

  // Fallback para bônus de pódio semanal criados anteriormente sem o campo expiresAt
  const isWeekly = bonus.category === 'weekly_podium' || 
    (bonus.title && (bonus.title.includes('da Semana') || bonus.title.includes('Semanal')));
  
  if (isWeekly && bonus.createdAt) {
    const createdTime = new Date(bonus.createdAt).getTime();
    // 7 dias em ms = 7 * 24 * 60 * 60 * 1000
    if (!isNaN(createdTime) && now - createdTime > 7 * 24 * 60 * 60 * 1000) {
      return true;
    }
  }

  return false;
}

/**
 * Checa se o bônus está ativo e elegível para uso.
 */
export function isBonusActive(bonus: ClientBonus): boolean {
  if (!bonus) return false;
  if (isBonusExpired(bonus)) return false;

  if (bonus.type === 'vip_hours') {
    return (bonus.totalHours || 0) > (bonus.usedHours || 0);
  } else if (bonus.type === 'unlimited_vip') {
    return !bonus.isRedeemed;
  } else {
    return !bonus.isRedeemed;
  }
}

export interface RankBonusDefinition {
  level: number;
  tierName: string;
  rankKey: string;
  title: string;
  type: 'vip_hours' | 'discount_50' | 'unlimited_vip' | 'popsicle' | 'points' | 'custom';
  totalHours?: number;
  bonusPoints?: number;
  description?: string;
}

export const DEFAULT_RANK_BONUSES: RankBonusDefinition[] = [
  {
    level: 2,
    tierName: 'Bronze',
    rankKey: 'rank_bronze_popsicle',
    title: 'Bônus Patente Bronze (1 Picolé Grátis)',
    type: 'popsicle',
  },
  {
    level: 3,
    tierName: 'Prata',
    rankKey: 'rank_prata_vip',
    title: 'Bônus Patente Prata (1h VIP)',
    type: 'vip_hours',
    totalHours: 1,
  },
  {
    level: 4,
    tierName: 'Ouro',
    rankKey: 'rank_ouro_vip',
    title: 'Bônus Patente Ouro (1h VIP)',
    type: 'vip_hours',
    totalHours: 1,
  },
  {
    level: 4,
    tierName: 'Ouro',
    rankKey: 'rank_ouro_points',
    title: 'Bônus Patente Ouro (+5.000 pts)',
    type: 'points',
    bonusPoints: 5000,
  },
  {
    level: 5,
    tierName: 'Platina',
    rankKey: 'rank_platina_vip',
    title: 'Bônus Patente Platina (3h VIP)',
    type: 'vip_hours',
    totalHours: 3,
  },
  {
    level: 6,
    tierName: 'Diamante',
    rankKey: 'rank_diamante_50',
    title: 'Bônus Patente Diamante (50% OFF)',
    type: 'discount_50',
  },
  {
    level: 7,
    tierName: 'Elite',
    rankKey: 'rank_elite_50',
    title: 'Bônus Patente Elite (50% OFF)',
    type: 'discount_50',
  },
  {
    level: 8,
    tierName: 'Lenda',
    rankKey: 'rank_lenda_50',
    title: 'Bônus Patente Lenda (50% OFF)',
    type: 'discount_50',
  },
];

export const RANK_BONUSES_CONFIG: RankBonusDefinition[] = DEFAULT_RANK_BONUSES;

export const DEFAULT_WEEKLY_BONUSES: RankBonusDefinition[] = [
  {
    level: 1,
    tierName: '1º da Semana',
    rankKey: 'weekly_1_unlimited_vip',
    title: 'Acesso Livre VIP (1º da Semana)',
    type: 'unlimited_vip',
  },
  {
    level: 2,
    tierName: '2º da Semana',
    rankKey: 'weekly_2_vip_1h',
    title: '1 Hora VIP (2º da Semana)',
    type: 'vip_hours',
    totalHours: 1,
  },
  {
    level: 2,
    tierName: '2º da Semana',
    rankKey: 'weekly_2_popsicle',
    title: 'Picolé Grátis (2º da Semana)',
    type: 'popsicle',
  },
  {
    level: 3,
    tierName: '3º da Semana',
    rankKey: 'weekly_3_popsicle',
    title: 'Picolé Grátis (3º da Semana)',
    type: 'popsicle',
  },
];

export function formatWeeklyPositionSummary(bonuses: RankBonusDefinition[], position: number): string {
  const list = (Array.isArray(bonuses) ? bonuses : DEFAULT_WEEKLY_BONUSES).filter(b => b.level === position);
  if (list.length === 0) return 'Sem prêmio';
  return list
    .map(b => {
      if (b.type === 'vip_hours') return `${b.totalHours || 1}h VIP`;
      if (b.type === 'unlimited_vip') return 'Acesso Livre VIP';
      if (b.type === 'popsicle') return 'Picolé Grátis';
      if (b.type === 'discount_50') return '50% OFF';
      if (b.type === 'points') return `+${(b.bonusPoints || 0).toLocaleString('pt-BR')} pts`;
      return b.title
        .replace(/\(\dº da Semana\)/gi, '')
        .replace(/Prêmio \dº da Semana/gi, '')
        .replace(/[()]/g, '')
        .trim() || b.title;
    })
    .join(' + ');
}

const getInitialRankBonuses = (): RankBonusDefinition[] => {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = localStorage.getItem('barbearia_rank_bonuses');
      if (saved !== null) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    }
  } catch (e) {}
  return [...DEFAULT_RANK_BONUSES];
};

const getInitialWeeklyBonuses = (): RankBonusDefinition[] => {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = localStorage.getItem('barbearia_weekly_bonuses');
      if (saved !== null) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    }
  } catch (e) {}
  return [...DEFAULT_WEEKLY_BONUSES];
};

let activeRankBonuses: RankBonusDefinition[] = getInitialRankBonuses();
let activeWeeklyBonuses: RankBonusDefinition[] = getInitialWeeklyBonuses();

try {
  onSnapshot(doc(db, 'settings', 'gamification'), (docSnap) => {
    if (docSnap.exists()) {
      const data = docSnap.data();
      if (Array.isArray(data.rankBonuses)) {
        activeRankBonuses = data.rankBonuses;
        try {
          if (typeof window !== 'undefined' && window.localStorage) {
            localStorage.setItem('barbearia_rank_bonuses', JSON.stringify(activeRankBonuses));
          }
        } catch (e) {}
      }
      if (Array.isArray(data.weeklyBonuses)) {
        activeWeeklyBonuses = data.weeklyBonuses;
        try {
          if (typeof window !== 'undefined' && window.localStorage) {
            localStorage.setItem('barbearia_weekly_bonuses', JSON.stringify(activeWeeklyBonuses));
          }
        } catch (e) {}
      }
    }
  }, (err) => {
    if (err.code !== 'permission-denied') console.warn('Error syncing active bonuses:', err);
  });
} catch (e) {
  console.warn('Failed to attach rankBonuses listener:', e);
}

export const getActiveRankBonuses = (): RankBonusDefinition[] => activeRankBonuses;
export const setActiveRankBonuses = (bonuses: RankBonusDefinition[]) => {
  if (Array.isArray(bonuses)) {
    activeRankBonuses = [...bonuses];
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        localStorage.setItem('barbearia_rank_bonuses', JSON.stringify(activeRankBonuses));
      }
    } catch (e) {}
  }
};

export const getActiveWeeklyBonuses = (): RankBonusDefinition[] => activeWeeklyBonuses;
export const setActiveWeeklyBonuses = (bonuses: RankBonusDefinition[]) => {
  if (Array.isArray(bonuses)) {
    activeWeeklyBonuses = [...bonuses];
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        localStorage.setItem('barbearia_weekly_bonuses', JSON.stringify(activeWeeklyBonuses));
      }
    } catch (e) {}
  }
};

export function getEligibleRankBonuses(
  clientData: any,
  thresholds: number[] = DEFAULT_THRESHOLDS,
  customRankBonuses?: RankBonusDefinition[]
) {
  if (!clientData) return { toAddBonuses: [], pointsToAdd: 0, currentLevel: 1 };

  const tier = getClientTier(clientData, thresholds);
  const currentTierLevel = (clientData.manualTierOverride && typeof clientData.manualTierLevel === 'number')
    ? clientData.manualTierLevel
    : tier.tierLevel;

  const existingBonuses: ClientBonus[] = clientData.bonuses || [];
  const toAddBonuses: ClientBonus[] = [];
  let pointsToAdd = 0;

  const bonusesConfig = Array.isArray(customRankBonuses) 
    ? customRankBonuses 
    : (Array.isArray(activeRankBonuses) ? activeRankBonuses : DEFAULT_RANK_BONUSES);

  for (const cfg of bonusesConfig) {
    if (currentTierLevel >= cfg.level) {
      const alreadyHas = existingBonuses.some((b) => {
        if (b.rankKey && b.rankKey === cfg.rankKey) return true;
        if (b.title && b.title.trim().toLowerCase() === cfg.title.trim().toLowerCase()) return true;
        const tLower = (b.title || '').toLowerCase();
        if (cfg.type === 'popsicle' && (tLower.includes('picolé') || tLower.includes('picole')) && tLower.includes(cfg.tierName.toLowerCase())) return true;
        if (cfg.type === 'vip_hours' && tLower.includes('vip') && tLower.includes(cfg.tierName.toLowerCase())) return true;
        if (cfg.type === 'discount_50' && (tLower.includes('50%') || tLower.includes('desconto')) && tLower.includes(cfg.tierName.toLowerCase())) return true;
        if (cfg.type === 'points' && tLower.includes('pontos') && tLower.includes(cfg.tierName.toLowerCase())) return true;
        return false;
      });

      if (!alreadyHas) {
        toAddBonuses.push({
          id: crypto.randomUUID(),
          rankKey: cfg.rankKey,
          title: cfg.title,
          type: cfg.type as any,
          category: 'rank_level',
          createdAt: new Date().toISOString(),
          ...(cfg.totalHours ? { totalHours: cfg.totalHours, usedHours: 0 } : {}),
          ...(cfg.type === 'discount_50' || cfg.type === 'popsicle' || cfg.type === 'custom' || cfg.type === 'unlimited_vip' ? { isRedeemed: false } : {}),
          ...(cfg.type === 'points' ? { isRedeemed: true, bonusPoints: cfg.bonusPoints } : {})
        });

        if (cfg.bonusPoints && cfg.bonusPoints > 0) {
          pointsToAdd += cfg.bonusPoints;
        }
      }
    }
  }

  return { toAddBonuses, pointsToAdd, currentLevel: currentTierLevel };
}

const syncingClients = new Set<string>();

export async function checkAndSyncClientRankBonuses(
  clientId: string,
  clientData: any,
  thresholds?: number[],
  customRankBonuses?: RankBonusDefinition[]
) {
  if (!clientId || !clientData) return null;
  if (syncingClients.has(clientId)) return null;

  let activeThresholds = thresholds;
  let rankBonusesToUse = customRankBonuses;
  try {
    const settingsDoc = await getDoc(doc(db, 'settings', 'gamification'));
    if (settingsDoc.exists()) {
      const data = settingsDoc.data();
      if (Array.isArray(data.tierThresholds) && data.tierThresholds.length >= 8) {
        activeThresholds = data.tierThresholds.map((n: any) => Number(n) || 0);
      }
      if (rankBonusesToUse === undefined && Array.isArray(data.rankBonuses)) {
        rankBonusesToUse = data.rankBonuses;
      }
    }
  } catch {
    // fallback
  }

  const effectiveRankBonuses = Array.isArray(rankBonusesToUse) 
    ? rankBonusesToUse 
    : (Array.isArray(activeRankBonuses) ? activeRankBonuses : DEFAULT_RANK_BONUSES);

  syncingClients.add(clientId);
  try {
    // Buscar sempre dados mais recentes preservando valores mais altos e bônus existentes
    let freshData = { ...clientData };
    try {
      const freshSnap = await getDoc(doc(db, 'clients', clientId));
      if (freshSnap.exists()) {
        const snapData = freshSnap.data();
        freshData = {
          ...snapData,
          ...clientData,
          points: Math.max(clientData.points ?? 0, snapData.points ?? 0),
          seasonalPoints: Math.max(clientData.seasonalPoints ?? 0, snapData.seasonalPoints ?? 0),
          seasonHighestPoints: Math.max(
            clientData.seasonHighestPoints ?? 0,
            snapData.seasonHighestPoints ?? 0,
            clientData.seasonalPoints ?? 0,
            snapData.seasonalPoints ?? 0
          ),
          highestSeasonalPoints: Math.max(
            clientData.highestSeasonalPoints ?? 0,
            snapData.highestSeasonalPoints ?? 0
          ),
          seasonHighestTierLevel: Math.max(
            clientData.seasonHighestTierLevel ?? 1,
            snapData.seasonHighestTierLevel ?? 1
          ),
          highestTierLevel: Math.max(
            clientData.highestTierLevel ?? 1,
            snapData.highestTierLevel ?? 1
          ),
          manualTierLevel: clientData.manualTierLevel ?? snapData.manualTierLevel,
          manualTierOverride: clientData.manualTierOverride ?? snapData.manualTierOverride,
          bonuses: snapData.bonuses || clientData.bonuses || []
        };
      }
    } catch (e) {
      // fallback
    }

    const { toAddBonuses, pointsToAdd, currentLevel } = getEligibleRankBonuses(
      freshData,
      activeThresholds || getActiveThresholds(),
      effectiveRankBonuses
    );

    if (toAddBonuses.length === 0 && pointsToAdd === 0) {
      return null;
    }

    const currentBonuses = freshData.bonuses || [];
    const newBonuses = [...currentBonuses, ...toAddBonuses];
    const nowIso = new Date().toISOString();

    const updatePayload: any = {
      bonuses: newBonuses,
      seasonHighestTierLevel: Math.max(freshData.seasonHighestTierLevel ?? 1, currentLevel),
      highestTierLevel: Math.max(freshData.highestTierLevel ?? 1, currentLevel),
      lastPointsUpdate: nowIso,
    };

    const currentPts = freshData.points ?? 0;
    const currentSeasonal = freshData.seasonalPoints ?? 0;
    const currentWeekly = freshData.weeklyPoints ?? 0;

    // REGRA: Pontos provenientes de bônus ou subida de patente servem EXCLUSIVAMENTE para trocas (points).
    // NUNCA devem ser somados ao ranking semanal (weeklyPoints) nem aos pontos de temporada/patente (seasonalPoints / seasonHighestPoints).
    if (pointsToAdd > 0) {
      updatePayload.points = increment(pointsToAdd);
    }

    await updateDoc(doc(db, 'clients', clientId), updatePayload);

    if (pointsToAdd > 0) {
      try {
        await addDoc(collection(db, 'point_transactions'), {
          clientId,
          clientName: freshData.username || freshData.firstName || 'Cliente',
          points: pointsToAdd,
          type: 'rank_bonus',
          scope: 'balance_only',
          weeklyPointsChange: 0,
          seasonalPointsChange: 0,
          balancePointsChange: pointsToAdd,
          balanceAfter: currentPts + pointsToAdd,
          seasonalBalanceAfter: currentSeasonal,
          weeklyBalanceAfter: currentWeekly,
          description: `Bônus de Patente (Exclusivo p/ Trocas): ${toAddBonuses.find(b => b.type === 'points')?.title || `Patente (+${pointsToAdd} pts)`}`,
          createdAt: nowIso,
        });
      } catch (err) {
        console.error('Error logging point transaction for rank bonus:', err);
      }
    }

    return {
      awardedBonuses: toAddBonuses,
      pointsAdded: pointsToAdd,
      updatedBonuses: newBonuses,
      newTierLevel: currentLevel
    };
  } catch (err: any) {
    if (err.code !== 'permission-denied') {
      console.error('Error syncing rank bonuses:', err);
    }
    return null;
  } finally {
    syncingClients.delete(clientId);
  }
}
