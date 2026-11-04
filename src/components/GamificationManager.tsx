import React, { useState, useEffect, useRef } from 'react';
import { collection, query, onSnapshot, doc, updateDoc, increment, addDoc, getDocs, setDoc, getDoc, deleteDoc, orderBy } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { 
  Award, Check, X, Clock, Search, Plus, UserPlus, Star, Camera, Users, Trophy, Target, Gift, 
  Gamepad2, Scissors, Edit2, Save, Trash2, Sparkles, RefreshCw, Calendar, Crown, Zap, 
  ChevronDown, ChevronUp, ChevronLeft, ChevronRight, History, AlertTriangle, ShieldAlert, FileText, ArrowUpRight, ArrowDownRight, ExternalLink,
  RotateCcw, Sliders, TrendingUp
} from 'lucide-react';
import { DEFAULT_THRESHOLDS, getLevelTier, getClientTier, compareClientsForRanking, setActiveThresholds, getTierName, getTierTheme, parseDateToMs } from '../utils/tierSystem';
import { checkAndSyncClientRankBonuses, RANK_BONUSES_CONFIG, DEFAULT_RANK_BONUSES, DEFAULT_WEEKLY_BONUSES, RankBonusDefinition, setActiveRankBonuses, getActiveRankBonuses, getActiveWeeklyBonuses, setActiveWeeklyBonuses, formatWeeklyPositionSummary } from '../utils/bonusSystem';
import { DEFAULT_REWARDS, RewardItem, calculateSeasonDates } from '../hooks/useGamificationSettings';
import { useGamificationAutoSync } from '../hooks/useGamificationAutoSync';
import { getCurrentWeekWindow, recalculateAndRestoreWeeklyRanking } from '../utils/pointsReconciler';
import toast from 'react-hot-toast';
import { compressImage } from '../utils/imageUtils';
import { PastSeason, PastWeek, SeasonPodiumMember, PointTransaction } from '../types';
import { ClientPointsAuditModal } from './modals/ClientPointsAuditModal';
import { EditRankBonusModal } from './modals/EditRankBonusModal';
import { ManageDependentsModal } from './modals/ManageDependentsModal';
import { GlobalPointsAuditLog } from './gamification/GlobalPointsAuditLog';

export function GamificationManager() {
  const [redemptions, setRedemptions] = useState<any[]>([]);
  const [clients, setClients] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [defaultAvatarUrl, setDefaultAvatarUrl] = useState('');
  const [isUpdatingAvatar, setIsUpdatingAvatar] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Tab State
  const [activeTab, setActiveTab] = useState<'overview' | 'audit' | 'redemptions' | 'clients'>('overview');

  // Audit and Transactions State
  const [pointTransactions, setPointTransactions] = useState<PointTransaction[]>([]);
  const [loadingTransactions, setLoadingTransactions] = useState(true);
  const [auditClient, setAuditClient] = useState<any | null>(null);
  const [isAuditingOpen, setIsAuditingOpen] = useState(false);
  const [dependentsClient, setDependentsClient] = useState<any | null>(null);
  const [fixingClientId, setFixingClientId] = useState<string | null>(null);

  // Add Points State
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedClient, setSelectedClient] = useState<any | null>(null);
  const [pointsToAdd, setPointsToAdd] = useState('');
  const [addDescription, setAddDescription] = useState('Bônus Manual');
  const [clientListSearchTerm, setClientListSearchTerm] = useState('');
  const [isAdding, setIsAdding] = useState(false);

  const [pointAction, setPointAction] = useState<'add'|'remove'>('remove');
  const [pointScope, setPointScope] = useState<'weekly_only' | 'seasonal_only' | 'all_balances' | 'balance_only' | 'custom_direct'>('weekly_only');
  const [customDirectPts, setCustomDirectPts] = useState('');
  const [customDirectSeasonal, setCustomDirectSeasonal] = useState('');
  const [customDirectWeekly, setCustomDirectWeekly] = useState('');

  // Season State
  const [seasonStart, setSeasonStart] = useState('');
  const [seasonEnd, setSeasonEnd] = useState('');
  const [seasonDuration, setSeasonDuration] = useState('3');
  const [currentSeasonNumber, setCurrentSeasonNumber] = useState<number>(1);
  
  const [weekStart, setWeekStart] = useState('');
  const [currentWeekNumber, setCurrentWeekNumber] = useState<number>(1);
  const [tierThresholds, setTierThresholds] = useState<number[]>(DEFAULT_THRESHOLDS);
  const [rankBonuses, setRankBonuses] = useState<RankBonusDefinition[]>(getActiveRankBonuses() || DEFAULT_RANK_BONUSES);
  const [weeklyBonuses, setWeeklyBonuses] = useState<RankBonusDefinition[]>(getActiveWeeklyBonuses() || DEFAULT_WEEKLY_BONUSES);
  const [editingTierForBonus, setEditingTierForBonus] = useState<number | null>(null);
  const [editingWeeklyPositionForBonus, setEditingWeeklyPositionForBonus] = useState<number | null>(null);
  const [isResetting, setIsResetting] = useState(false);
  const [isRecalculatingWeek, setIsRecalculatingWeek] = useState(false);
  const [isSavingSeason, setIsSavingSeason] = useState(false);
  const [isSyncingRankBonuses, setIsSyncingRankBonuses] = useState(false);

  // Past Seasons and Past Weeks State
  const [pastSeasons, setPastSeasons] = useState<PastSeason[]>([]);
  const [expandedSeasonAdmin, setExpandedSeasonAdmin] = useState<string | null>(null);
  const [lastWeekPodium, setLastWeekPodium] = useState<SeasonPodiumMember[]>([]);
  const [lastWeekClosedAt, setLastWeekClosedAt] = useState<string>('');
  const [pastWeeks, setPastWeeks] = useState<PastWeek[]>([]);
  const [expandedWeekAdmin, setExpandedWeekAdmin] = useState<string | null>(null);

  // Auto-sync hook para verificação periódica a cada 1 minuto e em tempo real
  const { isSyncing: isAutoSyncing, triggerManualSync } = useGamificationAutoSync({ enabled: true, intervalMs: 60000 });

  // Lista dos competidores ativos na semana corrente (inclui titulares e subcontas de dependentes)
  const activeWeeklyClients = React.useMemo(() => {
    const list: any[] = [];
    clients.forEach((c: any) => {
      const weekly = Number(c.weeklyPoints || 0);
      if (weekly > 0) {
        list.push({ ...c, isDependent: false });
      }
      if (Array.isArray(c.dependents)) {
        c.dependents.forEach((dep: any) => {
          const depWeekly = Number(dep.weeklyPoints || 0);
          if (depWeekly > 0) {
            list.push({
              id: `${c.id}_dep_${dep.id}`,
              isDependent: true,
              dependentId: dep.id,
              parentId: c.id,
              parentName: c.username || c.firstName || 'Responsável',
              username: `${dep.name} (Dep. de ${c.username || c.firstName || 'Responsável'})`,
              displayName: dep.name,
              avatarUrl: dep.avatarUrl || c.avatarUrl || '',
              weeklyPoints: depWeekly,
              points: dep.points || depWeekly,
              seasonalPoints: dep.points || depWeekly,
              lifetimePoints: dep.points || depWeekly,
              level: c.level || 1,
              highestTierLevel: c.highestTierLevel || 1,
              seasonHighestTierLevel: c.seasonHighestTierLevel || c.highestTierLevel || 1,
              lastPointsUpdate: dep.lastPointsUpdate || c.lastPointsUpdate
            });
          }
        });
      }
    });

    return [...list].sort(compareClientsForRanking);
  }, [clients]);

  // Prêmios da patente atualmente selecionada para edição
  const currentTierBonuses = React.useMemo(() => {
    if (editingTierForBonus === null) return [];
    return rankBonuses.filter(b => b.level === editingTierForBonus);
  }, [rankBonuses, editingTierForBonus]);

  // Prêmios da posição do ranking semanal selecionada para edição
  const currentWeeklyPositionBonuses = React.useMemo(() => {
    if (editingWeeklyPositionForBonus === null) return [];
    return weeklyBonuses.filter(b => b.level === editingWeeklyPositionForBonus);
  }, [weeklyBonuses, editingWeeklyPositionForBonus]);

  // Rewards State
  const [rewards, setRewards] = useState<RewardItem[]>(DEFAULT_REWARDS);
  const [isSavingRewards, setIsSavingRewards] = useState(false);
  const rewardsCarouselRef = useRef<HTMLDivElement>(null);

  const scrollRewards = (direction: 'left' | 'right') => {
    if (rewardsCarouselRef.current) {
      const scrollAmount = direction === 'left' ? -320 : 320;
      rewardsCarouselRef.current.scrollBy({ left: scrollAmount, behavior: 'smooth' });
    }
  };

  const getRewardIcon = (iconName?: string) => {
    switch (iconName) {
      case 'award': return <Award className="w-5 h-5 text-gold" />;
      case 'scissors': return <Scissors className="w-5 h-5 text-gold" />;
      case 'gamepad': return <Gamepad2 className="w-5 h-5 text-gold" />;
      case 'star': return <Star className="w-5 h-5 text-gold" />;
      case 'gift':
      default: return <Gift className="w-5 h-5 text-gold" />;
    }
  };

  useEffect(() => {
    // Listen to redemptions
    const q = query(collection(db, 'redemptions'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const data = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as any));
      data.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      setRedemptions(data);
    });

    // Real-time listener for clients to keep balances updated immediately
    const unsubClients = onSnapshot(collection(db, 'clients'), (snap) => {
      const clientsData = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      setClients(clientsData);
    }, (e) => {
      if (e.code !== 'permission-denied') console.error('Error listening to clients:', e);
    });

    // Real-time listener for point transactions (audit log)
    const unsubTx = onSnapshot(collection(db, 'point_transactions'), (snapshot) => {
      const list = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as PointTransaction));
      list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      setPointTransactions(list);
      setLoadingTransactions(false);
    }, (err) => {
      if (err.code !== 'permission-denied') console.error('Error loading point transactions:', err);
      setLoadingTransactions(false);
    });

    // Load settings in real-time
    const unsubSettings = onSnapshot(doc(db, 'settings', 'gamification'), (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        setDefaultAvatarUrl(data.defaultAvatarUrl || '');
        setSeasonStart(data.seasonStartDate || '');
        setSeasonEnd(data.seasonEndDate || '');
        setSeasonDuration(data.seasonDurationMonths?.toString() || '3');
        if (data.currentSeasonNumber) setCurrentSeasonNumber(Number(data.currentSeasonNumber));
        if (data.currentWeekNumber) setCurrentWeekNumber(Number(data.currentWeekNumber));
        if (data.lastWeekPodium && Array.isArray(data.lastWeekPodium)) {
          const hasPoints = data.lastWeekPodium.some((p: any) => (p.points || 0) > 0);
          setLastWeekPodium(hasPoints ? data.lastWeekPodium : []);
        }
        if (data.lastWeekClosedAt) {
          setLastWeekClosedAt(data.lastWeekClosedAt);
        }
        if (data.tierThresholds) {
          setTierThresholds(data.tierThresholds);
          setActiveThresholds(data.tierThresholds);
        }
        if (data.rankBonuses && Array.isArray(data.rankBonuses)) {
          setRankBonuses(data.rankBonuses);
          setActiveRankBonuses(data.rankBonuses);
        }
        if (data.weeklyBonuses && Array.isArray(data.weeklyBonuses)) {
          setWeeklyBonuses(data.weeklyBonuses);
          setActiveWeeklyBonuses(data.weeklyBonuses);
        }
        if (data.rewards && Array.isArray(data.rewards)) setRewards(data.rewards);
      }
      setLoading(false);
    }, () => {
      setLoading(false);
    });

    // Listen to past seasons
    const qPast = query(collection(db, 'past_seasons'), orderBy('seasonNumber', 'desc'));
    const unsubPast = onSnapshot(qPast, (snapshot) => {
      const data = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as PastSeason));
      setPastSeasons(data);
    }, (err) => {
      if (err.code !== 'permission-denied') console.error('Error loading past seasons:', err);
    });

    // Listen to past weeks
    const qPastWeeks = query(collection(db, 'past_weeks'), orderBy('weekNumber', 'desc'));
    const unsubPastWeeks = onSnapshot(qPastWeeks, (snapshot) => {
      const data = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as PastWeek));
      setPastWeeks(data);
    }, (err) => {
      if (err.code !== 'permission-denied') console.error('Error loading past weeks:', err);
    });

    return () => {
      unsubscribe();
      unsubClients();
      unsubTx();
      unsubSettings();
      unsubPast();
      unsubPastWeeks();
    };
  }, []);

  const handleSaveTierBonuses = async (
    tierLevel: number,
    newTierBonuses: RankBonusDefinition[],
    syncClients: boolean = true
  ) => {
    const otherBonuses = rankBonuses.filter(b => b.level !== tierLevel);
    const updated = [...otherBonuses, ...newTierBonuses].sort((a, b) => a.level - b.level);
    setRankBonuses(updated);
    setActiveRankBonuses(updated);

    try {
      await setDoc(doc(db, 'settings', 'gamification'), {
        rankBonuses: updated
      }, { merge: true });

      if (newTierBonuses.length === 0) {
        toast.success(`✨ Patente ${getTierName(tierLevel)} agora está sem bônus!`);
      } else {
        toast.success(`🎉 Prêmios da patente ${getTierName(tierLevel)} salvos com sucesso!`);
      }

      if (syncClients && newTierBonuses.length > 0) {
        // Executa sincronização com clientes em segundo plano para não travar a interface
        (async () => {
          try {
            const snap = await getDocs(collection(db, 'clients'));
            let syncedCount = 0;
            for (const d of snap.docs) {
              const clientData = d.data();
              const peak = Math.max(
                0,
                clientData.seasonalPoints ?? 0
              );
              const calculatedTier = getLevelTier(peak, tierThresholds, 1);
              const clientLvl = Math.max(
                clientData.seasonHighestTierLevel ?? 1,
                clientData.highestTierLevel ?? 1,
                clientData.manualTierLevel ?? 1,
                calculatedTier.tierLevel
              );

              if (clientLvl >= tierLevel) {
                const res = await checkAndSyncClientRankBonuses(
                  d.id,
                  clientData,
                  tierThresholds,
                  updated
                );
                if (res && res.awardedBonuses && res.awardedBonuses.length > 0) {
                  syncedCount++;
                }
              }
            }
            if (syncedCount > 0) {
              toast.success(`🎁 Prêmios de ${getTierName(tierLevel)} creditados para ${syncedCount} cliente(s) elegíveis!`, { id: `sync-bonuses-${tierLevel}` });
            }
          } catch (syncErr) {
            console.warn('Erro ao sincronizar clientes para novos prêmios:', syncErr);
          }
        })();
      }
    } catch (err: any) {
      if (err.code !== 'permission-denied') console.error('Erro ao salvar prêmios da patente:', err);
      toast.error('Erro ao salvar prêmios no banco de dados.');
      throw err;
    }
  };

  const handleDeleteSingleBonus = async (bonusToDelete: RankBonusDefinition, tierName: string) => {
    const updated = rankBonuses.filter(b => {
      if (b.rankKey && bonusToDelete.rankKey) {
        return b.rankKey !== bonusToDelete.rankKey;
      }
      return !(b.level === bonusToDelete.level && b.title === bonusToDelete.title);
    });
    setRankBonuses(updated);
    setActiveRankBonuses(updated);

    try {
      await setDoc(doc(db, 'settings', 'gamification'), {
        rankBonuses: updated
      }, { merge: true });
      toast.success(`🗑️ Prêmio "${bonusToDelete.title}" excluído da patente ${tierName}!`);
    } catch (e: any) {
      if (e.code !== 'permission-denied') console.error('Erro ao excluir prêmio:', e);
      toast.error('Erro ao excluir prêmio do banco de dados.');
    }
  };

  const handleQuickSetNoBonus = async (tierLevel: number, tierName: string) => {
    const updated = rankBonuses.filter(b => b.level !== tierLevel);
    setRankBonuses(updated);
    setActiveRankBonuses(updated);

    try {
      await setDoc(doc(db, 'settings', 'gamification'), {
        rankBonuses: updated
      }, { merge: true });
      toast.success(`✨ Patente ${tierName} definida como sem bônus com sucesso!`);
    } catch (e: any) {
      if (e.code !== 'permission-denied') console.error('Erro ao salvar patente sem bônus:', e);
      toast.error('Erro ao salvar no banco de dados.');
    }
  };

  const handleSaveWeeklyBonuses = async (
    positionLevel: number,
    newPositionBonuses: RankBonusDefinition[]
  ) => {
    const otherBonuses = weeklyBonuses.filter(b => b.level !== positionLevel);
    const updated = [...otherBonuses, ...newPositionBonuses].sort((a, b) => a.level - b.level);
    setWeeklyBonuses(updated);
    setActiveWeeklyBonuses(updated);

    try {
      await setDoc(doc(db, 'settings', 'gamification'), {
        weeklyBonuses: updated
      }, { merge: true });

      if (newPositionBonuses.length === 0) {
        toast.success(`✨ ${positionLevel}º Lugar da Semana definido como sem prêmio!`);
      } else {
        toast.success(`🏆 Prêmios do ${positionLevel}º Lugar da Semana salvos com sucesso!`);
      }
    } catch (err: any) {
      if (err.code !== 'permission-denied') console.error('Erro ao salvar prêmios do ranking semanal:', err);
      toast.error('Erro ao salvar prêmios no banco de dados.');
      throw err;
    }
  };

  const handleDeleteSingleWeeklyBonus = async (bonusToDelete: RankBonusDefinition, posLabel: string) => {
    const updated = weeklyBonuses.filter(b => {
      if (b.rankKey && bonusToDelete.rankKey) {
        return b.rankKey !== bonusToDelete.rankKey;
      }
      return !(b.level === bonusToDelete.level && b.title === bonusToDelete.title);
    });
    setWeeklyBonuses(updated);
    setActiveWeeklyBonuses(updated);

    try {
      await setDoc(doc(db, 'settings', 'gamification'), {
        weeklyBonuses: updated
      }, { merge: true });
      toast.success(`🗑️ Prêmio "${bonusToDelete.title}" excluído do ${posLabel}!`);
    } catch (e: any) {
      if (e.code !== 'permission-denied') console.error('Erro ao excluir prêmio semanal:', e);
      toast.error('Erro ao excluir prêmio do banco de dados.');
    }
  };

  const handleQuickSetNoWeeklyBonus = async (positionLevel: number, posLabel: string) => {
    const updated = weeklyBonuses.filter(b => b.level !== positionLevel);
    setWeeklyBonuses(updated);
    setActiveWeeklyBonuses(updated);

    try {
      await setDoc(doc(db, 'settings', 'gamification'), {
        weeklyBonuses: updated
      }, { merge: true });
      toast.success(`✨ ${posLabel} definido como sem prêmio com sucesso!`);
    } catch (e: any) {
      if (e.code !== 'permission-denied') console.error('Erro ao salvar posição sem prêmio:', e);
      toast.error('Erro ao salvar no banco de dados.');
    }
  };

  const handleSaveSeason = async () => {
    setIsSavingSeason(true);
    try {
      // Atualiza o cache em memória imediatamente em todo o sistema
      setActiveThresholds(tierThresholds);
      setActiveRankBonuses(rankBonuses);
      setActiveWeeklyBonuses(weeklyBonuses);

      await setDoc(doc(db, 'settings', 'gamification'), {
        seasonStartDate: seasonStart,
        seasonEndDate: seasonEnd || null,
        seasonDurationMonths: parseInt(seasonDuration) || 3,
        currentSeasonNumber: Number(currentSeasonNumber),
        tierThresholds,
        rankBonuses,
        weeklyBonuses
      }, { merge: true });

      // Atualiza também todos os clientes existentes cujas patentes salvas estejam desalinhadas com os novos limites
      try {
        const snap = await getDocs(collection(db, 'clients'));
        for (const d of snap.docs) {
          const clientData = d.data();
          const peak = Math.max(
            0,
            clientData.seasonalPoints ?? 0
          );
          const calculatedTier = getLevelTier(peak, tierThresholds, 1);
          const newHighest = (clientData.manualTierOverride && typeof clientData.manualTierLevel === 'number')
            ? clientData.manualTierLevel
            : calculatedTier.tierLevel;
          if (clientData.seasonHighestTierLevel !== newHighest || clientData.highestTierLevel !== newHighest || clientData.level !== newHighest) {
            await updateDoc(doc(db, 'clients', d.id), {
              seasonHighestTierLevel: newHighest,
              highestTierLevel: newHighest,
              level: newHighest
            });
          }
          await checkAndSyncClientRankBonuses(d.id, {
            ...clientData,
            seasonHighestTierLevel: newHighest,
            highestTierLevel: newHighest
          }, tierThresholds, rankBonuses);
        }
      } catch (clientErr) {
        console.warn('Erro ao atualizar patentes dos clientes com novos limites:', clientErr);
      }

      toast.success('Níveis e prêmios por patente salvos com sucesso!');
    } catch (e: any) {
      if (e.code !== 'permission-denied') console.error(e);
      toast.error('Erro ao salvar temporada.');
    } finally {
      setIsSavingSeason(false);
    }
  };

  const handleSaveRewards = async (newRewards: RewardItem[]) => {
    setIsSavingRewards(true);
    try {
      await setDoc(doc(db, 'settings', 'gamification'), {
        rewards: newRewards
      }, { merge: true });
      setRewards(newRewards);
      toast.success('Catálogo de prêmios atualizado!');
    } catch (e) {
      if ((e as any).code !== 'permission-denied') console.error(e);
      toast.error('Erro ao salvar prêmios.');
    } finally {
      setIsSavingRewards(false);
    }
  };

  const handleAddReward = () => {
    const newReward: RewardItem = {
      id: `rew_${Date.now()}`,
      title: 'Novo Prêmio',
      points: 1000,
      icon: 'gift'
    };
    handleSaveRewards([...rewards, newReward]);
  };

  const handleRemoveReward = (id: string) => {
    handleSaveRewards(rewards.filter(r => r.id !== id));
  };

  const handleUpdateReward = (id: string, field: keyof RewardItem, value: any) => {
    const updated = rewards.map(r => r.id === id ? { ...r, [field]: value } : r);
    setRewards(updated); // Update local state for fast UI feedback
  };

  const handleConfirmRewardUpdates = () => {
    handleSaveRewards(rewards);
  };

  const handleResetWeek = async () => {
    setIsResetting(true);
    try {
      const snap = await getDocs(collection(db, 'clients'));
      const allClients: any[] = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      // Ordena com os 3 critérios oficiais de desempate
      const sortedClients = [...allClients].sort(compareClientsForRanking);

      const now = new Date();
      // O bônus fica disponível por exatamente 7 dias (até o próximo fechamento semanal no domingo seguinte)
      const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
      const createdAt = now.toISOString();

      // 1. Capturar todos os competidores da semana (titulares e dependentes)
      const allCompetitors: any[] = [];
      allClients.forEach((c: any) => {
        const weekly = Number(c.weeklyPoints || 0);
        if (weekly > 0) {
          allCompetitors.push({ ...c, isDependent: false });
        }
        if (Array.isArray(c.dependents)) {
          c.dependents.forEach((dep: any) => {
            const depWeekly = Number(dep.weeklyPoints || 0);
            if (depWeekly > 0) {
              allCompetitors.push({
                id: `${c.id}_dep_${dep.id}`,
                isDependent: true,
                dependentId: dep.id,
                parentId: c.id,
                parentName: c.username || c.firstName || 'Responsável',
                username: `${dep.name} (${c.username || c.firstName || 'Responsável'})`,
                dependentName: dep.name,
                avatarUrl: dep.avatarUrl || c.avatarUrl || '',
                weeklyPoints: depWeekly,
                points: dep.points || depWeekly,
                seasonalPoints: dep.points || depWeekly,
                lifetimePoints: dep.points || depWeekly,
                level: c.level || 1,
                highestTierLevel: c.highestTierLevel || 1,
                lastPointsUpdate: dep.lastPointsUpdate || c.lastPointsUpdate
              });
            }
          });
        }
      });

      allCompetitors.sort(compareClientsForRanking);

      if (allCompetitors.length === 0) {
        toast.error('Nenhum cliente ou dependente possui pontos acumulados nesta semana. Clique em "Recalcular Pontos da Semana" para atualizar o ranking antes de encerrar.');
        setIsResetting(false);
        return;
      }

      const topThreeClients = allCompetitors.slice(0, 3);

      const podiumMembers: SeasonPodiumMember[] = topThreeClients.map((c, idx) => {
        const tier = getClientTier(c, tierThresholds);
        const position = idx + 1;
        const rewardDesc = formatWeeklyPositionSummary(weeklyBonuses, position);

        return {
          position,
          username: c.isDependent ? `${c.dependentName} (Filho de ${c.parentName})` : (c.username || c.firstName || `Ganhador ${position}`),
          avatarUrl: c.avatarUrl || '',
          points: Number(c.weeklyPoints || 0),
          reward: rewardDesc,
          tierName: tier.name
        };
      });

      const weeklyRankingSnapshot: SeasonPodiumMember[] = allCompetitors.slice(0, 25).map((c, idx) => {
        const tier = getClientTier(c, tierThresholds);
        return {
          position: idx + 1,
          username: c.isDependent ? `${c.dependentName} (Filho de ${c.parentName})` : (c.username || c.firstName || `Competidor ${idx + 1}`),
          avatarUrl: c.avatarUrl || '',
          points: Number(c.weeklyPoints || 0),
          tierName: tier.name
        };
      });

      const totalWeeklyPts = allCompetitors.reduce((acc, c) => acc + (c.weeklyPoints || 0), 0);

      for (let i = 0; i < allClients.length; i++) {
        const c = allClients[i];
        
        let clientBonuses: any[] = c.bonuses || [];
        let weeklyBonusPointsToAdd = 0;

        // 1. Limpar bônus semanais anteriores expirados ou não resgatados da semana que passou
        clientBonuses = clientBonuses.filter((b: any) => {
          const isWeeklyBonus = b.category === 'weekly_podium' || 
            (b.title && (b.title.includes('da Semana') || b.title.includes('Semanal')));
          
          if (!isWeeklyBonus) return true;
          return false;
        });

        const addBonusWithoutStacking = (bonusDef: any) => {
          clientBonuses = clientBonuses.filter((b: any) => {
            if (b.type === bonusDef.type && b.category === 'weekly_podium') {
              if (b.type === 'vip_hours') return (b.usedHours || 0) >= (b.totalHours || 1);
              return b.isRedeemed === true;
            }
            return true;
          });
          clientBonuses.push(bonusDef);
        };

        const grantPodiumRankPrizes = (rank: number, dependentSuffix?: string) => {
          const configuredPrizes = weeklyBonuses.filter(b => b.level === rank);
          configuredPrizes.forEach((cfg) => {
            const baseTitle = cfg.title || `${rank}º da Semana`;
            const finalTitle = dependentSuffix ? `${baseTitle} (${dependentSuffix})` : baseTitle;

            addBonusWithoutStacking({
              id: crypto.randomUUID(),
              rankKey: cfg.rankKey,
              title: finalTitle,
              type: cfg.type,
              category: 'weekly_podium',
              createdAt,
              expiresAt,
              ...(cfg.type === 'vip_hours' ? { totalHours: cfg.totalHours || 1, usedHours: 0 } : {}),
              ...(cfg.type === 'points' ? { isRedeemed: true, bonusPoints: cfg.bonusPoints || 0 } : { isRedeemed: false })
            });

            if (cfg.type === 'points' && cfg.bonusPoints && cfg.bonusPoints > 0) {
              weeklyBonusPointsToAdd += cfg.bonusPoints;
            }
          });
        };

        // Verifica se o titular ficou no Top 3
        const titularCompIdx = allCompetitors.findIndex(comp => !comp.isDependent && comp.id === c.id);
        if (titularCompIdx >= 0 && titularCompIdx < 3) {
          grantPodiumRankPrizes(titularCompIdx + 1);
        }

        // Verifica se algum dependente deste titular ficou no Top 3
        if (Array.isArray(c.dependents)) {
          c.dependents.forEach((dep: any) => {
            const depCompIdx = allCompetitors.findIndex(comp => comp.isDependent && comp.parentId === c.id && comp.dependentId === dep.id);
            if (depCompIdx >= 0 && depCompIdx < 3) {
              grantPodiumRankPrizes(depCompIdx + 1, `Filho ${dep.name}`);
            }
          });
        }

        // Zera pontuação semanal do titular e de todos os seus dependentes
        const updatedDependents = (c.dependents || []).map((dep: any) => ({
          ...dep,
          weeklyPoints: 0
        }));

        const clientUpdatePayload: any = {
          weeklyPoints: 0,
          dependents: updatedDependents,
          bonuses: clientBonuses
        };

        // Pontos de bônus do pódio semanal vão EXCLUSIVAMENTE para o saldo de trocas (points), nunca para o ranking ou temporada
        if (weeklyBonusPointsToAdd > 0) {
          clientUpdatePayload.points = increment(weeklyBonusPointsToAdd);
        }

        await updateDoc(doc(db, 'clients', c.id), clientUpdatePayload);

        if (weeklyBonusPointsToAdd > 0) {
          await addDoc(collection(db, 'point_transactions'), {
            clientId: c.id,
            clientName: c.username || c.firstName || 'Cliente',
            points: weeklyBonusPointsToAdd,
            type: 'rank_bonus',
            scope: 'balance_only',
            weeklyPointsChange: 0,
            seasonalPointsChange: 0,
            balancePointsChange: weeklyBonusPointsToAdd,
            balanceAfter: (c.points || 0) + weeklyBonusPointsToAdd,
            seasonalBalanceAfter: c.seasonalPoints || 0,
            weeklyBalanceAfter: 0,
            description: `Prêmio Pódio Semanal (Exclusivo p/ Trocas): +${weeklyBonusPointsToAdd} pts`,
            createdAt
          });
        }
      }

      // 2. Salvar pódio e comprovação dos ganhadores em settings/gamification
      const nextWeekNum = (currentWeekNumber || 1) + 1;
      await setDoc(doc(db, 'settings', 'gamification'), {
        lastWeekPodium: podiumMembers,
        lastWeekRanking: weeklyRankingSnapshot,
        lastWeekClosedAt: createdAt,
        currentWeekNumber: nextWeekNum
      }, { merge: true });

      // 3. Arquivar semana na coleção past_weeks para comprovação permanente
      await addDoc(collection(db, 'past_weeks'), {
        weekNumber: currentWeekNumber || 1,
        title: `Semana ${currentWeekNumber || 1}`,
        endDate: now.toISOString().split('T')[0],
        closedAt: createdAt,
        totalParticipants: allCompetitors.length,
        totalWeeklyPoints: totalWeeklyPts,
        topPodium: podiumMembers,
        ranking: weeklyRankingSnapshot,
        createdAt
      });

      setCurrentWeekNumber(nextWeekNum);
      setLastWeekPodium(podiumMembers);
      setLastWeekClosedAt(createdAt);

      toast.success(`Semana encerrada! Pódio dos ganhadores registrado e ranking reiniciado.`);
    } catch (e: any) {
      console.error(e);
      toast.error('Erro ao encerrar a semana.');
    } finally {
      setIsResetting(false);
    }
  };

  const handleRecalculateWeek = async () => {
    setIsRecalculatingWeek(true);
    try {
      const res = await recalculateAndRestoreWeeklyRanking({ thresholds: tierThresholds });
      if (res.updatedCount > 0) {
        toast.success(
          `Ranking da semana atualizado com sucesso! ${res.updatedCount} cliente(s) tiveram suas pontuações restauradas desde segunda-feira (${res.totalPointsRestored.toLocaleString('pt-BR')} pts no total)!`,
          { duration: 6000, icon: '⚡' }
        );
      } else {
        toast.success(
          `Tudo certo! ${res.checkedCount} clientes verificados. Todas as pontuações da semana de segunda até hoje já estão 100% sincronizadas!`,
          { duration: 4000, icon: '✅' }
        );
      }
    } catch (err: any) {
      console.error('Erro ao recalcular pontos da semana:', err);
      toast.error('Erro ao recalcular ranking da semana.');
    } finally {
      setIsRecalculatingWeek(false);
    }
  };

  const handleResetSeason = async () => {
    setIsResetting(true);
    try {
      const snap = await getDocs(collection(db, 'clients'));
      const allClients: any[] = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      
      const sortedClients = [...allClients].sort((a, b) => {
        const ptsA = Math.max(a.seasonHighestPoints ?? 0, a.highestSeasonalPoints ?? 0, a.seasonalPoints ?? 0, a.points ?? 0);
        const ptsB = Math.max(b.seasonHighestPoints ?? 0, b.highestSeasonalPoints ?? 0, b.seasonalPoints ?? 0, b.points ?? 0);
        if (ptsB !== ptsA) return ptsB - ptsA;
        return compareClientsForRanking(a, b);
      });

      const todayStr = new Date().toISOString().split('T')[0];

      // Build Podium snapshot
      const topPodium = sortedClients.slice(0, 3).map((c, idx) => {
        const pos = idx + 1;
        const pts = Math.max(0, c.seasonalPoints ?? 0);
        const tier = getClientTier(c, tierThresholds);
        let reward = '';
        if (pos === 1) reward = 'Ouro da Temporada';
        else if (pos === 2) reward = 'Prata da Temporada';
        else if (pos === 3) reward = 'Bronze da Temporada';

        return {
          position: pos,
          username: c.username || 'Cliente',
          avatarUrl: c.avatarUrl || '',
          points: pts,
          reward,
          tierName: tier.name
        };
      });

      // Build Top 10 Ranking snapshot
      const seasonRanking = sortedClients.slice(0, 10).map((c, idx) => {
        const pts = Math.max(0, c.seasonalPoints ?? 0);
        const tier = getClientTier(c, tierThresholds);
        return {
          position: idx + 1,
          username: c.username || 'Cliente',
          avatarUrl: c.avatarUrl || '',
          points: pts,
          tierName: tier.name
        };
      });

      const totalSeasonalPoints = sortedClients.reduce((acc, c) => acc + Math.max(0, c.seasonalPoints ?? 0), 0);
      const totalParticipants = sortedClients.filter(c => Math.max(0, c.seasonalPoints ?? 0) > 0).length;

      // 1. Save past season archive to Firestore
      await addDoc(collection(db, 'past_seasons'), {
        seasonNumber: currentSeasonNumber,
        title: `Temporada ${currentSeasonNumber}`,
        startDate: seasonStart || todayStr,
        endDate: todayStr,
        durationMonths: parseInt(seasonDuration) || 3,
        totalParticipants,
        totalSeasonalPoints,
        topPodium,
        ranking: seasonRanking,
        createdAt: new Date().toISOString()
      });

      // 2. Reset points & seasonalPoints, PRESERVING account level and lifetimePoints
      let count = 0;
      for (let i = 0; i < sortedClients.length; i++) {
        const c = sortedClients[i];
        
        // Lock in permanent account level and cumulative lifetime XP
        const existingLifetime = c.lifetimePoints ?? Math.max(c.points || 0, c.seasonalPoints || 0);
        const permanentLevel = Math.max(c.level || 1, Math.floor(existingLifetime / 10000) + 1);

        await updateDoc(doc(db, 'clients', c.id), {
           points: 0,
           seasonalPoints: 0,
           seasonHighestPoints: 0,
           highestSeasonalPoints: 0,
           seasonHighestTierLevel: 1,
           highestTierLevel: 1,
           level: permanentLevel,
           lifetimePoints: existingLifetime
        });
        count++;
      }

      // 3. Increment season number and start fresh from today
      const nextSeason = currentSeasonNumber + 1;
      await setDoc(doc(db, 'settings', 'gamification'), {
        currentSeasonNumber: nextSeason,
        seasonStartDate: todayStr,
        seasonEndDate: null
      }, { merge: true });

      setCurrentSeasonNumber(nextSeason);
      setSeasonStart(todayStr);
      setSeasonEnd('');

      toast.success(`Temporada ${currentSeasonNumber} encerrada e arquivada! Nova Temporada #${nextSeason} iniciada.`);
    } catch (e: any) {
      console.error(e);
      toast.error('Erro ao encerrar a temporada.');
    } finally {
      setIsResetting(false);
    }
  };

  const handleDeletePastSeason = async (seasonId: string, seasonTitle: string) => {
    try {
      await deleteDoc(doc(db, 'past_seasons', seasonId));
      toast.success(`${seasonTitle} removida do histórico.`);
    } catch (e) {
      console.error(e);
      toast.error('Erro ao remover temporada.');
    }
  };

  const handleDeletePastWeek = async (weekId: string, weekTitle: string) => {
    try {
      await deleteDoc(doc(db, 'past_weeks', weekId));
      toast.success(`${weekTitle} removida do histórico.`);
    } catch (e) {
      console.error(e);
      toast.error('Erro ao remover semana arquivada.');
    }
  };

  const handleSyncAllRankBonuses = async () => {
    setIsSyncingRankBonuses(true);
    try {
      const snap = await getDocs(collection(db, 'clients'));
      let awardedClientsCount = 0;
      let totalBonusesAwarded = 0;

      for (const d of snap.docs) {
        const clientData = d.data();
        const res = await checkAndSyncClientRankBonuses(d.id, clientData, tierThresholds, rankBonuses);
        if (res && res.awardedBonuses && res.awardedBonuses.length > 0) {
          awardedClientsCount++;
          totalBonusesAwarded += res.awardedBonuses.length;
        }
      }

      if (awardedClientsCount > 0) {
        toast.success(`${totalBonusesAwarded} bônus creditados para ${awardedClientsCount} cliente(s)!`);
      } else {
        toast.success('Todos os clientes já estão com seus bônus de rank em dia!');
      }
    } catch (err) {
      console.error('Error syncing all rank bonuses:', err);
      toast.error('Erro ao sincronizar bônus de rank.');
    } finally {
      setIsSyncingRankBonuses(false);
    }
  };

  const handleImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      try {
        setIsUpdatingAvatar(true);
        const base64 = await compressImage(file);
        
        await setDoc(doc(db, 'settings', 'gamification'), {
          defaultAvatarUrl: base64
        }, { merge: true });
        
        setDefaultAvatarUrl(base64);
        toast.success('Avatar padrão atualizado!');
      } catch (err) {
        toast.error('Erro ao atualizar imagem.');
      } finally {
        setIsUpdatingAvatar(false);
      }
    }
  };

  const handleFixNegativeBalance = async (targetClient: any) => {
    if (!targetClient?.id) return;
    setFixingClientId(targetClient.id);
    try {
      const clientRef = doc(db, 'clients', targetClient.id);
      const snap = await getDoc(clientRef);
      const data = snap.exists() ? snap.data() : targetClient;
      const prevPoints = data.points ?? 0;

      await updateDoc(clientRef, {
        points: 0,
        seasonalPoints: Math.max(0, data.seasonalPoints ?? 0),
        weeklyPoints: Math.max(0, data.weeklyPoints ?? 0)
      });

      await addDoc(collection(db, 'point_transactions'), {
        clientId: targetClient.id,
        clientName: targetClient.username || targetClient.firstName || 'Cliente',
        points: Math.abs(prevPoints),
        type: 'correction',
        description: `Ajuste corretivo: normalização de saldo negativo de ${prevPoints} para 0 pts`,
        balanceAfter: 0,
        createdAt: new Date().toISOString()
      });

      toast.success(`Saldo de ${targetClient.username} corrigido para 0 pts com sucesso!`);
    } catch (e: any) {
      console.error('Erro ao normalizar saldo:', e);
      toast.error('Erro ao normalizar saldo.');
    } finally {
      setFixingClientId(null);
    }
  };

  const handleFixAllNegative = async () => {
    const list = clients.filter(c => (c.points ?? 0) < 0 || (c.seasonalPoints ?? 0) < 0 || (c.weeklyPoints ?? 0) < 0);
    if (list.length === 0) return;
    try {
      for (const nc of list) {
        await handleFixNegativeBalance(nc);
      }
      toast.success('Todos os saldos negativos foram normalizados para 0 pts!');
    } catch (e) {
      console.error(e);
      toast.error('Erro ao normalizar todos os saldos.');
    }
  };

  const handleApprove = async (redemption: any) => {
    // Bypass confirm to avoid iframe blocking
    try {
      if (redemption.isBonus) {
         const clientDoc = await getDoc(doc(db, 'clients', redemption.clientId));
         if (clientDoc.exists()) {
             const data = clientDoc.data();
             let bonuses = data.bonuses || [];
             bonuses = bonuses.map((b: any) => {
                 if (b.id === redemption.bonusId) {
                     if (b.type === 'vip_hours') {
                         return { ...b, usedHours: (b.usedHours || 0) + (redemption.hoursToUse || 1) };
                     } else {
                         return { ...b, isRedeemed: true };
                     }
                 }
                 return b;
             });
             await updateDoc(doc(db, 'clients', redemption.clientId), { bonuses });
         }
      } else {
        const clientRef = doc(db, 'clients', redemption.clientId);
        const clientDoc = await getDoc(clientRef);
        let newPoints = 0;
        const cost = Math.abs(redemption.cost || 0);

        if (clientDoc.exists()) {
          const currentPoints = Math.max(0, clientDoc.data().points ?? 0);
          newPoints = Math.max(0, currentPoints - cost);
          await updateDoc(clientRef, { points: newPoints });
        }

        // Registra a transação de resgate no extrato de auditoria
        await addDoc(collection(db, 'point_transactions'), {
          clientId: redemption.clientId,
          clientName: redemption.clientName || 'Cliente',
          points: -cost,
          type: 'redeem',
          description: `Resgate aprovado: ${redemption.rewardTitle || 'Recompensa'}`,
          balanceAfter: newPoints,
          createdAt: new Date().toISOString()
        });
      }
      
      await updateDoc(doc(db, 'redemptions', redemption.id), {
        status: 'approved'
      });
      toast.success('Resgate aprovado com sucesso!');
    } catch (e: any) {
      if (e.code !== 'permission-denied') console.error(e);
      toast.error('Erro ao aprovar resgate.');
    }
  };

  const handleReject = async (redemption: any) => {
    // Bypass confirm to avoid iframe blocking
    try {
      await updateDoc(doc(db, 'redemptions', redemption.id), {
        status: 'rejected'
      });
      toast.success('Resgate recusado.');
    } catch (e) {
      if (e.code !== 'permission-denied') console.error(e);
      toast.error('Erro ao recusar.');
    }
  };

  const handleAddPoints = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClient) {
      toast.error('Selecione um cliente primeiro.');
      return;
    }

    if (pointScope === 'custom_direct') {
      if (customDirectPts === '' || customDirectSeasonal === '' || customDirectWeekly === '') {
        toast.error('Informe os valores para todos os 3 saldos.');
        return;
      }
    } else {
      const pts = parseInt(pointsToAdd);
      if (!pts || pts <= 0) {
        toast.error('O valor de pontos deve ser maior que zero.');
        return;
      }
    }

    setIsAdding(true);
    try {
      const clientRef = doc(db, 'clients', selectedClient.id);
      const clientSnap = await getDoc(clientRef);
      const clientData = clientSnap.exists() ? clientSnap.data() : selectedClient;

      const currentPts = Math.max(0, clientData.points ?? 0);
      const currentSeasonal = Math.max(0, clientData.seasonalPoints ?? 0);
      const currentWeekly = Math.max(0, clientData.weeklyPoints ?? 0);
      const currentLifetime = Math.max(0, clientData.lifetimePoints ?? Math.max(currentPts, currentSeasonal));

      let newPts = currentPts;
      let newSeasonal = currentSeasonal;
      let newWeekly = currentWeekly;
      let newLifetime = currentLifetime;
      let seasonHighest = Math.max(0, currentSeasonal);
      let highestTier = clientData.seasonHighestTierLevel ?? clientData.highestTierLevel ?? 1;
      let deltaPoints = 0;

      const isReversionAll = pointScope === 'all_balances';
      const isCustomDirect = pointScope === 'custom_direct';

      if (isCustomDirect) {
        newPts = Math.max(0, parseInt(customDirectPts) || 0);
        newSeasonal = Math.max(0, parseInt(customDirectSeasonal) || 0);
        newWeekly = Math.max(0, parseInt(customDirectWeekly) || 0);
        newLifetime = Math.max(currentLifetime, newSeasonal);
        seasonHighest = Math.max(0, newSeasonal);
        const tierInfo = getLevelTier(seasonHighest, tierThresholds, 1);
        highestTier = (clientData.manualTierOverride && typeof clientData.manualTierLevel === 'number')
          ? clientData.manualTierLevel
          : tierInfo.tierLevel;
        
        const bChange = newPts - currentPts;
        const wChange = newWeekly - currentWeekly;
        const sChange = newSeasonal - currentSeasonal;
        deltaPoints = bChange !== 0 ? bChange : (wChange !== 0 ? wChange : sChange);
      } else {
        const pts = parseInt(pointsToAdd);
        if (pointScope === 'weekly_only') {
          if (pointAction === 'add') {
            newWeekly = currentWeekly + pts;
            deltaPoints = pts;
          } else {
            newWeekly = Math.max(0, currentWeekly - pts);
            deltaPoints = -(currentWeekly - newWeekly);
          }
        } else if (pointScope === 'seasonal_only') {
          if (pointAction === 'add') {
            newSeasonal = currentSeasonal + pts;
            newLifetime = Math.max(currentLifetime, newSeasonal);
            seasonHighest = Math.max(seasonHighest, newSeasonal);
            deltaPoints = pts;
          } else {
            newSeasonal = Math.max(0, currentSeasonal - pts);
            seasonHighest = Math.max(0, newSeasonal);
            deltaPoints = -(currentSeasonal - newSeasonal);
          }
          const tierInfo = getLevelTier(seasonHighest, tierThresholds, 1);
          highestTier = (clientData.manualTierOverride && typeof clientData.manualTierLevel === 'number')
            ? clientData.manualTierLevel
            : tierInfo.tierLevel;
        } else if (pointScope === 'balance_only') {
          if (pointAction === 'add') {
            newPts = currentPts + pts;
            deltaPoints = pts;
          } else {
            newPts = Math.max(0, currentPts - pts);
            deltaPoints = -(currentPts - newPts);
          }
        } else if (pointScope === 'all_balances') {
          if (pointAction === 'add') {
            newPts = currentPts + pts;
            newSeasonal = currentSeasonal + pts;
            newWeekly = currentWeekly + pts;
            newLifetime = currentLifetime + pts;
            seasonHighest = Math.max(seasonHighest, newSeasonal);
            deltaPoints = pts;
          } else {
            newPts = Math.max(0, currentPts - pts);
            newSeasonal = Math.max(0, currentSeasonal - pts);
            newWeekly = Math.max(0, currentWeekly - pts);
            newLifetime = Math.max(0, currentLifetime - pts);
            seasonHighest = Math.max(0, newSeasonal);
            deltaPoints = -(currentPts - newPts);
          }
          const tierInfo = getLevelTier(seasonHighest, tierThresholds, 1);
          highestTier = (clientData.manualTierOverride && typeof clientData.manualTierLevel === 'number')
            ? clientData.manualTierLevel
            : tierInfo.tierLevel;
        }
      }

      const balanceChange = newPts - currentPts;
      const seasonalChange = newSeasonal - currentSeasonal;
      const weeklyChange = newWeekly - currentWeekly;

      const nowIso = new Date().toISOString();

      const updateData: any = pointScope === 'balance_only'
        ? {
            points: newPts,
            lastPointsUpdate: nowIso
          }
        : pointScope === 'weekly_only'
        ? {
            weeklyPoints: newWeekly,
            lastPointsUpdate: nowIso
          }
        : {
            points: newPts,
            seasonalPoints: newSeasonal,
            seasonHighestPoints: seasonHighest,
            highestSeasonalPoints: seasonHighest,
            seasonHighestTierLevel: highestTier,
            highestTierLevel: highestTier,
            level: highestTier,
            weeklyPoints: newWeekly,
            lifetimePoints: newLifetime,
            lastPointsUpdate: nowIso
          };

      if (isReversionAll || isCustomDirect) {
        updateData.manualTierOverride = false;
        updateData.manualTierLevel = highestTier;

        // Limpeza de bônus indevidos de patentes superiores que o cliente não atinge mais
        let clientBonuses: any[] = Array.isArray(clientData.bonuses) ? [...clientData.bonuses] : [];
        clientBonuses = clientBonuses.filter((b: any) => {
          if (b.category === 'rank_level' && !b.isRedeemed) {
            const def = rankBonuses.find(cfg => 
              cfg.rankKey === b.rankKey || 
              cfg.title?.trim().toLowerCase() === b.title?.trim().toLowerCase()
            );
            if (def && def.level > highestTier) return false;
          }
          return true;
        });
        updateData.bonuses = clientBonuses;
      }

      await updateDoc(clientRef, updateData);

      const txType = isReversionAll && pointAction === 'remove'
        ? 'reverted'
        : (isCustomDirect ? 'correction' : (pointAction === 'add' ? 'manual_add' : 'manual_remove'));

      let defaultDesc = 'Ajuste de Pontos';
      if (pointScope === 'weekly_only') {
        defaultDesc = weeklyChange >= 0
          ? `Ajuste manual: +${weeklyChange} pts no Ranking Semanal`
          : `Ajuste manual: ${weeklyChange} pts no Ranking Semanal`;
      } else if (pointScope === 'seasonal_only') {
        defaultDesc = seasonalChange >= 0
          ? `Ajuste manual: +${seasonalChange} pts na Temporada`
          : `Ajuste manual: ${seasonalChange} pts na Temporada`;
      } else if (pointScope === 'balance_only') {
        defaultDesc = pointAction === 'add' ? 'Bônus Manual de Saldo Gastável' : 'Remoção Manual de Saldo Gastável';
      } else if (pointScope === 'all_balances') {
        defaultDesc = pointAction === 'add' ? 'Ajuste de Pontuação em Todos os Saldos' : 'Estorno por Erro de Sistema (Todos os Saldos)';
      } else if (pointScope === 'custom_direct') {
        if (balanceChange === 0 && weeklyChange !== 0 && seasonalChange === 0) {
          defaultDesc = weeklyChange >= 0
            ? `Correção de auditoria: +${weeklyChange} pts no Ranking Semanal`
            : `Correção de auditoria: ${weeklyChange} pts no Ranking Semanal`;
        } else {
          defaultDesc = `Definição direta de saldos (Saldo: ${newPts}, Temp: ${newSeasonal}, Semana: ${newWeekly})`;
        }
      }

      const txDateIso = nowIso;

      await addDoc(collection(db, 'point_transactions'), {
        clientId: selectedClient.id,
        clientName: selectedClient.username || selectedClient.firstName || 'Cliente',
        points: deltaPoints,
        type: txType,
        scope: pointScope,
        weeklyPointsChange: weeklyChange,
        seasonalPointsChange: seasonalChange,
        balancePointsChange: balanceChange,
        weeklyBalanceAfter: newWeekly,
        seasonalBalanceAfter: newSeasonal,
        description: addDescription || defaultDesc,
        balanceAfter: newPts,
        createdAt: txDateIso
      });

      const updated = {
        ...clientData,
        ...updateData,
        id: selectedClient.id
      };

      // Atualiza o estado em memória imediatamente (0 delay de interface)
      setClients(prev => prev.map(c => c.id === selectedClient.id ? { ...c, ...updated } : c));
      setSelectedClient(prev => prev ? { ...prev, ...updated } : null);
      if (auditClient?.id === selectedClient.id) setAuditClient(prev => ({ ...prev, ...updated }));

      if (pointAction === 'add' && isReversionAll) {
        await checkAndSyncClientRankBonuses(selectedClient.id, updated, tierThresholds, rankBonuses);
      }

      toast.success(
        isCustomDirect
          ? `Saldos de ${selectedClient.username || 'Cliente'} atualizados com sucesso!`
          : (isReversionAll
              ? `${pointsToAdd} pontos ${pointAction === 'add' ? 'adicionados' : 'revertidos'} em todos os saldos com sucesso!`
              : `${pointsToAdd} pontos ${pointAction === 'add' ? 'creditados' : 'debitados'} no saldo atual com sucesso!`)
      );
      
      setPointsToAdd('');
      setAddDescription('');
    } catch (e) {
      if (e.code !== 'permission-denied') console.error(e);
      toast.error('Erro ao ajustar pontos.');
    } finally {
      setIsAdding(false);
    }
  };

  const pending = redemptions.filter(r => r.status === 'pending');
  const history = redemptions.filter(r => r.status !== 'pending');
  const negativeClients = clients.filter(c => (c.points ?? 0) < 0 || (c.seasonalPoints ?? 0) < 0 || (c.weeklyPoints ?? 0) < 0);

  const filteredClientList = clients.filter(c => 
    (c.username || '').toLowerCase().includes(clientListSearchTerm.toLowerCase()) || 
    (c.whatsapp || '').includes(clientListSearchTerm) || 
    (c.email || '').toLowerCase().includes(clientListSearchTerm.toLowerCase()) ||
    (c.firstName || '').toLowerCase().includes(clientListSearchTerm.toLowerCase()) ||
    (c.lastName || '').toLowerCase().includes(clientListSearchTerm.toLowerCase())
  ).sort((a, b) => (b.points || 0) - (a.points || 0));

  const filteredClients = searchTerm.length > 1 
    ? clients.filter(c => 
        (c.username || '').toLowerCase().includes(searchTerm.toLowerCase()) || 
        (c.whatsapp || '').includes(searchTerm) || 
        (c.email || '').toLowerCase().includes(searchTerm.toLowerCase())
      ).slice(0, 5) 
    : [];

  useEffect(() => {
    if (selectedClient) {
      setCustomDirectPts(String(selectedClient.points ?? 0));
      setCustomDirectSeasonal(String(selectedClient.seasonalPoints ?? 0));
      setCustomDirectWeekly(String(selectedClient.weeklyPoints ?? 0));
    }
  }, [selectedClient?.id]);

  const overviewAdjustPreview = React.useMemo(() => {
    if (!selectedClient) return null;
    const curPts = selectedClient.points ?? 0;
    const curSeasonal = selectedClient.seasonalPoints ?? 0;
    const curWeekly = selectedClient.weeklyPoints ?? 0;
    const pts = parseInt(pointsToAdd) || 0;

    let resPts = curPts;
    let resSeasonal = curSeasonal;
    let resWeekly = curWeekly;

    if (pointScope === 'custom_direct') {
      resPts = Math.max(0, parseInt(customDirectPts) || 0);
      resSeasonal = Math.max(0, parseInt(customDirectSeasonal) || 0);
      resWeekly = Math.max(0, parseInt(customDirectWeekly) || 0);
    } else if (pointScope === 'all_balances') {
      if (pointAction === 'add') {
        resPts = curPts + pts;
        resSeasonal = curSeasonal + pts;
        resWeekly = curWeekly + pts;
      } else {
        resPts = Math.max(0, curPts - pts);
        resSeasonal = Math.max(0, curSeasonal - pts);
        resWeekly = Math.max(0, curWeekly - pts);
      }
    } else {
      if (pointAction === 'add') {
        resPts = curPts + pts;
      } else {
        resPts = Math.max(0, curPts - pts);
      }
    }

    const peak = Math.max(0, resSeasonal);
    const oldTier = getClientTier(selectedClient, tierThresholds);
    const newTier = (pointScope === 'balance_only' || pointScope === 'weekly_only')
      ? oldTier
      : getLevelTier(peak, tierThresholds, 1);

    return {
      curPts,
      curSeasonal,
      curWeekly,
      resPts,
      resSeasonal,
      resWeekly,
      oldTier,
      newTier
    };
  }, [selectedClient, pointScope, pointAction, pointsToAdd, customDirectPts, customDirectSeasonal, customDirectWeekly, tierThresholds]);

  const currentSeasonDates = calculateSeasonDates(seasonStart, parseInt(seasonDuration) || 3, seasonEnd);

  if (loading) {
    return <div className="p-8 text-center text-white/50 animate-pulse">Carregando dados...</div>;
  }

  return (
    <div className="space-y-6">
      
      {/* Header with Avatar Settings */}
      <div className="glass-card p-6 border-gold/50 mb-6 flex flex-col sm:flex-row justify-between sm:items-center gap-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-gold/10 flex items-center justify-center">
            <Award className="w-5 h-5 text-gold" />
          </div>
          <div>
            <h2 className="text-xl font-bold font-display text-white">Clube Navalha</h2>
            <p className="text-white/50 text-sm mt-1">Gerencie pontos e configurações do clube</p>
          </div>
        </div>
        
        <div className="flex items-center gap-4 bg-white/5 p-3 rounded-2xl border border-white/5">
          <div className="text-right">
            <p className="text-xs font-bold text-white uppercase tracking-widest">Avatar Padrão</p>
            <p className="text-[10px] text-white/40">Exibido p/ usuários sem foto</p>
          </div>
          <div className="relative group cursor-pointer" onClick={() => !isUpdatingAvatar && fileInputRef.current?.click()}>
            <div className="w-12 h-12 rounded-full border-2 border-white/10 bg-black overflow-hidden flex items-center justify-center">
              {isUpdatingAvatar ? (
                <div className="w-4 h-4 border-2 border-gold/20 border-t-gold rounded-full animate-spin" />
              ) : defaultAvatarUrl ? (
                <img src={defaultAvatarUrl} alt="Default" className="w-full h-full object-cover" />
              ) : (
                <Camera className="w-5 h-5 text-white/20" />
              )}
            </div>
            {!isUpdatingAvatar && (
              <div className="absolute inset-0 bg-black/60 rounded-full opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                <Camera className="w-5 h-5 text-white" />
              </div>
            )}
            <input type="file" accept="image/*" className="hidden" ref={fileInputRef} onChange={handleImageChange} />
          </div>
        </div>
      </div>

      {/* Alerta de Saldo Negativo - Sempre visível se houver conta afetada */}
      {negativeClients.length > 0 && (
        <div className="p-5 rounded-2xl bg-red-950/60 border-2 border-red-500/80 shadow-2xl shadow-red-950/60 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-xl bg-red-500/20 border border-red-500/40 flex items-center justify-center text-red-400 shrink-0">
                <AlertTriangle className="w-6 h-6 animate-pulse" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base font-bold text-white">
                    Saldo Negativo Detectado em Conta ({negativeClients.length} cliente{negativeClients.length > 1 ? 's' : ''})
                  </h3>
                  <span className="bg-red-500 text-white text-[10px] font-mono font-bold px-2 py-0.5 rounded-full uppercase">
                    Piso Zero Corrigido
                  </span>
                </div>
                <p className="text-xs text-red-200/80 mt-1 max-w-2xl leading-relaxed">
                  Identificamos saldo negativo decorrente de deduções ou resgates anteriores sem trava de piso. O sistema já foi blindado para <strong>impedir qualquer saldo negativo daqui em diante</strong>. Utilize o botão abaixo para normalizar para 0 pontos imediatamente e registrar no extrato de auditoria.
                </p>
              </div>
            </div>

            {negativeClients.length > 1 && (
              <button
                onClick={handleFixAllNegative}
                className="bg-red-500 hover:bg-red-600 text-white text-xs font-bold px-4 py-2.5 rounded-xl transition-all shadow-lg shadow-red-500/30 shrink-0 flex items-center gap-2 self-start sm:self-auto"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Corrigir Todas ({negativeClients.length})</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 pt-3 border-t border-red-500/30">
            {negativeClients.map(nc => (
              <div key={nc.id} className="p-3 rounded-xl bg-black/50 border border-red-500/40 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-bold text-xs text-white truncate">
                    {nc.firstName ? `${nc.firstName} ${nc.lastName || ''}` : nc.username}
                  </p>
                  <p className="text-[11px] text-white/50 truncate font-mono">@{nc.username}</p>
                  <span className="inline-block mt-1 text-xs font-mono font-bold text-red-400 bg-red-500/15 px-2 py-0.5 rounded border border-red-500/30">
                    {nc.points ?? 0} pts
                  </span>
                </div>
                <div className="flex flex-col gap-1.5 shrink-0">
                  <button
                    onClick={() => {
                      setAuditClient(nc);
                      setIsAuditingOpen(true);
                    }}
                    className="text-[10px] font-bold text-white/80 hover:text-white bg-white/10 hover:bg-white/20 px-2.5 py-1 rounded-lg transition-colors flex items-center justify-center gap-1"
                  >
                    <History className="w-3 h-3" />
                    <span>Extrato</span>
                  </button>
                  <button
                    onClick={() => handleFixNegativeBalance(nc)}
                    disabled={fixingClientId === nc.id}
                    className="text-[10px] font-bold text-white bg-red-500 hover:bg-red-600 disabled:opacity-50 px-2.5 py-1 rounded-lg transition-colors flex items-center justify-center gap-1 shadow"
                  >
                    {fixingClientId === nc.id ? (
                      <RefreshCw className="w-3 h-3 animate-spin" />
                    ) : (
                      <Check className="w-3 h-3" />
                    )}
                    <span>Zerar (0)</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tabs de Navegação do Clube Navalha */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 custom-scrollbar border-b border-white/10">
        <button
          type="button"
          onClick={() => setActiveTab('overview')}
          className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl transition-all whitespace-nowrap ${
            activeTab === 'overview'
              ? 'bg-gold text-carbon shadow-lg shadow-gold/10'
              : 'text-white/60 hover:text-white hover:bg-white/5'
          }`}
        >
          <Crown className="w-4 h-4" />
          <span>Temporada & Prêmios</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('audit')}
          className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl transition-all whitespace-nowrap ${
            activeTab === 'audit'
              ? 'bg-gold text-carbon shadow-lg shadow-gold/10'
              : 'text-white/60 hover:text-white hover:bg-white/5'
          }`}
        >
          <History className="w-4 h-4" />
          <span>Extrato & Logs de Auditoria</span>
          <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono font-bold ${
            activeTab === 'audit' ? 'bg-carbon/20 text-carbon' : 'bg-white/10 text-white/70'
          }`}>
            {pointTransactions.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('redemptions')}
          className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl transition-all whitespace-nowrap ${
            activeTab === 'redemptions'
              ? 'bg-gold text-carbon shadow-lg shadow-gold/10'
              : 'text-white/60 hover:text-white hover:bg-white/5'
          }`}
        >
          <Gift className="w-4 h-4" />
          <span>Resgates & Pontos Manuais</span>
          {pending.length > 0 && (
            <span className="text-[10px] bg-red-500 text-white px-1.5 py-0.5 rounded-full font-bold">
              {pending.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('clients')}
          className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl transition-all whitespace-nowrap ${
            activeTab === 'clients'
              ? 'bg-gold text-carbon shadow-lg shadow-gold/10'
              : 'text-white/60 hover:text-white hover:bg-white/5'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>Clientes & Saldos</span>
          <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono font-bold ${
            activeTab === 'clients' ? 'bg-carbon/20 text-carbon' : 'bg-white/10 text-white/70'
          }`}>
            {clients.length}
          </span>
          {negativeClients.length > 0 && (
            <span className="text-[10px] bg-red-500 text-white px-1.5 py-0.5 rounded-full font-bold animate-pulse">
              {negativeClients.length} neg
            </span>
          )}
        </button>
      </div>

      {/* Conteúdo da Aba: Extrato & Auditoria Geral */}
      {activeTab === 'audit' && (
        <div className="glass-card p-6 border-gold/40">
          <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-2 mb-6">
            <div>
              <h3 className="text-base font-bold uppercase tracking-wider text-gold flex items-center gap-2">
                <History className="w-5 h-5" /> Auditoria & Extrato Completo de Pontos
              </h3>
              <p className="text-xs text-white/50 mt-0.5">
                Registro detalhado de todas as movimentações, créditos de serviços, bônus, resgates e correções de saldo.
              </p>
            </div>
          </div>

          <GlobalPointsAuditLog
            transactions={pointTransactions}
            loading={loadingTransactions}
            clients={clients}
            onOpenClientAudit={(c) => {
              setAuditClient(c);
              setIsAuditingOpen(true);
            }}
          />
        </div>
      )}

      {/* Conteúdo da Aba: Temporadas & Prêmios */}
      {activeTab === 'overview' && (
        <>
          {/* Season Config */}
          <div className="glass-card p-6 border-gold/50 mb-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h3 className="text-sm font-bold uppercase tracking-widest text-gold flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-gold" /> Configuração de Temporada
                </h3>
                <p className="text-sm text-white/60 mt-1">A temporada define o ranking atual dos clientes. Ao encerrar, um snapshot com o ranking final é salvo no Histórico e os prêmios do Top 3 são distribuídos.</p>
              </div>
              <span className="text-xs font-bold text-gold px-3 py-1 bg-gold/10 rounded-xl border border-gold/30">
                Temporada #{currentSeasonNumber}
              </span>
            </div>

        {/* Resumo da Temporada Atual */}
        {(() => {
          const dates = currentSeasonDates;
          const activeCount = clients.filter(c => (c.seasonalPoints || c.points || 0) > 0).length;
          const totalXP = clients.reduce((acc, c) => acc + (c.seasonalPoints || c.points || 0), 0);

          return (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 bg-black/40 rounded-2xl border border-white/5 mb-6 text-xs">
              <div>
                <span className="text-[10px] uppercase font-bold text-white/40 block">Início</span>
                <span className="font-semibold text-white/90 flex items-center gap-1.5 mt-1">
                  <Calendar className="w-3.5 h-3.5 text-gold" />
                  {dates.startDateFormatted}
                </span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-gold block">Término Definido</span>
                <span className="font-bold text-gold flex items-center gap-1.5 mt-1">
                  <Calendar className="w-3.5 h-3.5 text-gold" />
                  {dates.endDateFormatted}
                </span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-white/40 block">Tempo Restante</span>
                <span className="font-bold text-white flex items-center gap-1.5 mt-1">
                  <Clock className="w-3.5 h-3.5 text-gold" />
                  {dates.daysRemaining} dias
                </span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-white/40 block">Membros / XP</span>
                <span className="font-bold text-white flex items-center gap-1.5 mt-1">
                  <Users className="w-3.5 h-3.5 text-gold" />
                  {activeCount} ({totalXP.toLocaleString('pt-BR')} pts)
                </span>
              </div>
            </div>
          );
        })()}

        {/* Form: Configuração dos Parâmetros */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5 items-end mb-6">
          <div className="space-y-1.5">
            <label className="text-xs font-bold uppercase text-white/50 tracking-wider block">
              Nº Temporada
            </label>
            <input 
              type="number" 
              min="1"
              value={currentSeasonNumber}
              onChange={(e) => setCurrentSeasonNumber(parseInt(e.target.value) || 1)}
              className="w-full bg-black/40 border border-white/10 rounded-xl py-2.5 px-3 text-white focus:outline-none focus:border-gold/50 font-medium" 
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold uppercase text-white/50 tracking-wider block">
              Início (Dia/Mês/Ano)
            </label>
            <input 
              type="date" 
              value={seasonStart}
              onChange={(e) => {
                const newStart = e.target.value;
                setSeasonStart(newStart);
                if (!seasonEnd && newStart) {
                  const parts = newStart.split('-');
                  if (parts.length === 3) {
                    const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1 + (parseInt(seasonDuration) || 3), parseInt(parts[2], 10));
                    const y = d.getFullYear();
                    const m = String(d.getMonth() + 1).padStart(2, '0');
                    const day = String(d.getDate()).padStart(2, '0');
                    setSeasonEnd(`${y}-${m}-${day}`);
                  }
                }
              }}
              className="w-full bg-black/40 border border-white/10 rounded-xl py-2.5 px-3 text-white focus:outline-none focus:border-gold/50 font-medium [color-scheme:dark]"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold uppercase text-gold tracking-wider block">
                Término Exato (Dia/Mês/Ano)
              </label>
            </div>
            <input 
              type="date" 
              value={seasonEnd || currentSeasonDates.endDateRaw}
              onChange={(e) => {
                setSeasonEnd(e.target.value);
              }}
              className="w-full bg-black/40 border border-gold/40 rounded-xl py-2.5 px-3 text-gold focus:outline-none focus:border-gold font-bold [color-scheme:dark]" 
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold uppercase text-white/50 tracking-wider block">
              Ou Duração (Meses)
            </label>
            <input 
              type="number" 
              min="1"
              max="24"
              value={seasonDuration}
              onChange={(e) => {
                const dur = e.target.value;
                setSeasonDuration(dur);
                const sDate = seasonStart || new Date().toISOString().split('T')[0];
                const parts = sDate.split('-');
                if (parts.length === 3) {
                  const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1 + (parseInt(dur) || 3), parseInt(parts[2], 10));
                  const y = d.getFullYear();
                  const m = String(d.getMonth() + 1).padStart(2, '0');
                  const day = String(d.getDate()).padStart(2, '0');
                  setSeasonEnd(`${y}-${m}-${day}`);
                }
              }}
              className="w-full bg-black/40 border border-white/10 rounded-xl py-2.5 px-3 text-white focus:outline-none focus:border-gold/50 font-medium" 
            />
          </div>

          <div>
            <button 
              onClick={handleSaveSeason}
              disabled={isSavingSeason}
              className="w-full py-2.5 px-4 bg-gold hover:bg-gold-light text-carbon rounded-xl font-bold transition-all disabled:opacity-50 flex items-center justify-center gap-2 shadow-lg shadow-gold/20"
            >
              <Save className="w-4 h-4 text-carbon" />
              <span>{isSavingSeason ? 'Salvando...' : 'Salvar'}</span>
            </button>
          </div>
        </div>

        {/* Ações de Ciclo & Encerramento */}
        <div className="border-t border-white/10 pt-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-0.5">
              <h4 className="text-xs font-bold uppercase tracking-wider text-white/70 flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 text-gold" />
                Ações de Ciclo & Premiação
              </h4>
              <p className="text-xs text-white/40">
                Encerre a semana para premiar o pódio semanal ou encerre a temporada completa para arquivar o ranking.
              </p>
            </div>

            {isResetting ? (
              <div className="flex items-center gap-2.5 py-2.5 px-5 bg-white/5 border border-white/10 rounded-xl text-white/60 text-xs font-semibold">
                <RefreshCw className="w-4 h-4 animate-spin text-gold" />
                <span>Processando encerramento...</span>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <button 
                  type="button"
                  onClick={() => handleRecalculateWeek()}
                  disabled={isRecalculatingWeek}
                  className="px-4 py-2.5 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/30 hover:border-emerald-500/50 rounded-xl font-bold transition-all text-xs flex items-center justify-center gap-2 shadow-sm"
                  title="Recalcula e recupera os pontos acumulados por todos os clientes desde a última segunda-feira até hoje, restaurando as posições legítimas do ranking semanal"
                >
                  <TrendingUp className={`w-4 h-4 text-emerald-400 shrink-0 ${isRecalculatingWeek ? 'animate-spin' : ''}`} />
                  <span>{isRecalculatingWeek ? 'Recalculando Semana...' : 'Recalcular Pontos da Semana (Segunda até Hoje)'}</span>
                  <span className="text-[10px] opacity-80 font-normal bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20">
                    Restaurar Ranking
                  </span>
                </button>
                <button 
                  onClick={() => triggerManualSync()}
                  disabled={isAutoSyncing}
                  className="px-4 py-2.5 bg-blue-500/15 hover:bg-blue-500/25 text-blue-400 border border-blue-500/30 hover:border-blue-500/50 rounded-xl font-bold transition-all text-xs flex items-center justify-center gap-2 shadow-sm"
                  title="Executa a verificação periódica de pontuações e transações de todos os clientes, atualizando o ranking semanal e as patentes"
                >
                  <RefreshCw className={`w-4 h-4 text-blue-400 shrink-0 ${isAutoSyncing ? 'animate-spin' : ''}`} />
                  <span>{isAutoSyncing ? 'Verificando...' : 'Verificar Ranking & Patentes'}</span>
                  <span className="text-[10px] opacity-80 font-normal bg-blue-500/10 px-1.5 py-0.5 rounded border border-blue-500/20">
                    Auto 1m
                  </span>
                </button>
                <button 
                  onClick={() => handleResetWeek()}
                  className="px-4 py-2.5 bg-gold/15 hover:bg-gold/25 text-gold border border-gold/30 hover:border-gold/50 rounded-xl font-bold transition-all text-xs flex items-center justify-center gap-2 shadow-sm"
                  title="Distribui os prêmios da semana e reinicia o ranking semanal"
                >
                  <Award className="w-4 h-4 text-gold shrink-0" />
                  <span>Encerrar Semana</span>
                  <span className="text-[10px] opacity-80 font-normal bg-gold/10 px-1.5 py-0.5 rounded border border-gold/20">
                    Premiar Pódio & Zerar
                  </span>
                </button>
                <button 
                  onClick={() => handleResetSeason()}
                  className="px-4 py-2.5 bg-red-500/15 hover:bg-red-500/25 text-red-400 border border-red-500/30 hover:border-red-500/50 rounded-xl font-bold transition-all text-xs flex items-center justify-center gap-2 shadow-sm"
                  title="Arquiva a temporada no histórico e reinicia a pontuação geral"
                >
                  <Trophy className="w-4 h-4 text-red-400 shrink-0" />
                  <span>Encerrar Temporada</span>
                  <span className="text-[10px] opacity-80 font-normal bg-red-500/10 px-1.5 py-0.5 rounded border border-red-500/20">
                    Arquivar & Zerar XP
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Pódio da Semana Anterior (Comprovação dos Ganhadores) */}
      <div className="glass-card p-6 border-gold/40 mb-6 bg-gradient-to-br from-yellow-500/10 via-black/40 to-transparent">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gold/20 border border-gold/40 flex items-center justify-center text-gold">
              <Crown className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold uppercase tracking-widest text-gold">
                  Pódio da Semana Anterior
                </h3>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-gold/20 text-gold border border-gold/30">
                  Ganhadores Comprovados
                </span>
              </div>
              <p className="text-xs text-white/60 mt-0.5">
                {lastWeekClosedAt && (!lastWeekPodium || lastWeekPodium.length === 0 || lastWeekPodium.some(p => (p.points || 0) > 0))
                  ? `Fechamento realizado em ${new Date(lastWeekClosedAt).toLocaleString('pt-BR')}`
                  : 'Nenhum fechamento semanal registrado ainda.'}
              </p>
            </div>
          </div>
        </div>

        {lastWeekPodium.length === 0 || lastWeekPodium.every(p => (p.points || 0) === 0) ? (
          <div className="p-6 rounded-2xl bg-white/[0.02] border border-white/5 text-center">
            <Trophy className="w-8 h-8 text-white/20 mx-auto mb-2" />
            <p className="text-sm text-white/60 font-medium">Nenhum pódio de semana anterior arquivado ainda.</p>
            <p className="text-xs text-white/40 mt-1">Ao clicar em "Encerrar Semana", os ganhadores legítimos do 1º, 2º e 3º lugar aparecerão aqui como comprovação oficial.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {/* 1º Lugar */}
            {(() => {
              const p1 = lastWeekPodium.find(p => p.position === 1);
              return (
                <div className="p-4 rounded-xl bg-gradient-to-b from-yellow-500/20 to-yellow-500/5 border border-yellow-500/40 text-center relative overflow-hidden">
                  <div className="w-12 h-12 rounded-full bg-yellow-500/20 border-2 border-yellow-500 flex items-center justify-center mx-auto mb-2 text-yellow-400 font-bold relative">
                    <Crown className="w-6 h-6 text-yellow-400" />
                    <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-yellow-500 text-carbon text-[10px] font-black flex items-center justify-center">1</span>
                  </div>
                  <span className="text-[10px] font-black uppercase text-yellow-400 tracking-wider">1º Lugar • Campeão</span>
                  <h4 className="font-bold text-white text-base truncate mt-0.5">{p1?.username || '—'}</h4>
                  <p className="text-xs font-mono font-bold text-yellow-400 mt-0.5">{(p1?.points || 0).toLocaleString('pt-BR')} pts</p>
                  <div className="mt-2 pt-2 border-t border-yellow-500/20 text-[11px] text-yellow-200/90 font-medium bg-black/30 rounded-lg py-1 px-2">
                    🎁 {p1?.reward || 'Acesso Livre Sala VIP'}
                  </div>
                </div>
              );
            })()}

            {/* 2º Lugar */}
            {(() => {
              const p2 = lastWeekPodium.find(p => p.position === 2);
              return (
                <div className="p-4 rounded-xl bg-gradient-to-b from-gray-300/15 to-gray-300/5 border border-gray-300/30 text-center relative overflow-hidden">
                  <div className="w-12 h-12 rounded-full bg-gray-300/20 border-2 border-gray-300 flex items-center justify-center mx-auto mb-2 text-gray-300 font-bold relative">
                    <Trophy className="w-6 h-6 text-gray-300" />
                    <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-gray-300 text-carbon text-[10px] font-black flex items-center justify-center">2</span>
                  </div>
                  <span className="text-[10px] font-black uppercase text-gray-300 tracking-wider">2º Lugar • Vice</span>
                  <h4 className="font-bold text-white text-base truncate mt-0.5">{p2?.username || '—'}</h4>
                  <p className="text-xs font-mono font-bold text-gray-300 mt-0.5">{(p2?.points || 0).toLocaleString('pt-BR')} pts</p>
                  <div className="mt-2 pt-2 border-t border-gray-300/20 text-[11px] text-gray-200/90 font-medium bg-black/30 rounded-lg py-1 px-2">
                    🎁 {p2?.reward || '1h VIP + Picolé Grátis'}
                  </div>
                </div>
              );
            })()}

            {/* 3º Lugar */}
            {(() => {
              const p3 = lastWeekPodium.find(p => p.position === 3);
              return (
                <div className="p-4 rounded-xl bg-gradient-to-b from-amber-700/20 to-amber-700/5 border border-amber-700/30 text-center relative overflow-hidden">
                  <div className="w-12 h-12 rounded-full bg-amber-700/20 border-2 border-amber-700 flex items-center justify-center mx-auto mb-2 text-amber-500 font-bold relative">
                    <Award className="w-6 h-6 text-amber-500" />
                    <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-amber-700 text-white text-[10px] font-black flex items-center justify-center">3</span>
                  </div>
                  <span className="text-[10px] font-black uppercase text-amber-500 tracking-wider">3º Lugar</span>
                  <h4 className="font-bold text-white text-base truncate mt-0.5">{p3?.username || '—'}</h4>
                  <p className="text-xs font-mono font-bold text-amber-500 mt-0.5">{(p3?.points || 0).toLocaleString('pt-BR')} pts</p>
                  <div className="mt-2 pt-2 border-t border-amber-700/20 text-[11px] text-amber-200/90 font-medium bg-black/30 rounded-lg py-1 px-2">
                    🎁 {p3?.reward || 'Picolé Grátis'}
                  </div>
                </div>
              );
            })()}
          </div>
        )}
      </div>

      {/* Histórico de Semanas Encerradas */}
      <div className="glass-card p-6 border-white/10 mb-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-sm font-bold uppercase tracking-widest text-white flex items-center gap-2">
              <History className="w-4 h-4 text-gold" /> Histórico de Semanas Encerradas
            </h3>
            <p className="text-sm text-white/60 mt-1">Semanas finalizadas com seus respectivos pódios de ganhadores arquivados.</p>
          </div>
          <span className="text-xs text-white/40">
            {pastWeeks.length} {pastWeeks.length === 1 ? 'semana arquivada' : 'semanas arquivadas'}
          </span>
        </div>

        {pastWeeks.length === 0 ? (
          <div className="p-8 rounded-2xl bg-white/[0.02] border border-white/5 text-center">
            <History className="w-8 h-8 text-white/20 mx-auto mb-2" />
            <p className="text-sm text-white/60 font-medium">Nenhuma semana arquivada ainda.</p>
            <p className="text-xs text-white/40 mt-1">Ao clicar em "Encerrar Semana", a semana será salva aqui com o pódio para comprovar os ganhadores.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {pastWeeks.map((week) => {
              const isExpanded = expandedWeekAdmin === week.id;
              const top1 = week.topPodium?.find(p => p.position === 1);
              const top2 = week.topPodium?.find(p => p.position === 2);
              const top3 = week.topPodium?.find(p => p.position === 3);

              return (
                <div key={week.id} className="p-4 rounded-2xl bg-black/30 border border-white/10 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="font-bold text-white text-base">{week.title || `Semana ${week.weekNumber}`}</h4>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-gold/15 text-gold border border-gold/30">Fechada</span>
                      </div>
                      <p className="text-xs text-white/40 flex items-center gap-1.5 mt-0.5">
                        <Calendar className="w-3.5 h-3.5 text-gold/70" />
                        Encerrada em {new Date(week.closedAt || week.createdAt).toLocaleDateString('pt-BR')}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="text-xs text-white/60 bg-white/5 px-3 py-1.5 rounded-xl border border-white/5 flex items-center gap-2">
                        <span>{week.totalParticipants || 0} competidores</span>
                        <span>•</span>
                        <span className="font-bold text-gold">{(week.totalWeeklyPoints || 0).toLocaleString('pt-BR')} pts</span>
                      </div>

                      <button
                        onClick={() => handleDeletePastWeek(week.id, week.title || `Semana ${week.weekNumber}`)}
                        className="p-2 text-white/30 hover:text-red-400 hover:bg-red-500/10 rounded-xl transition-colors"
                        title="Remover do Histórico"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Pódio dos 3 primeiros */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                    <div className="p-2.5 rounded-xl bg-yellow-500/10 border border-yellow-500/20 flex items-center gap-2">
                      <span className="w-6 h-6 rounded-full bg-yellow-500 text-carbon font-bold flex items-center justify-center text-[10px] shrink-0">1º</span>
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-white truncate">{top1?.username || '—'}</p>
                        <p className="text-[10px] text-yellow-400 font-mono font-bold">{(top1?.points || 0).toLocaleString('pt-BR')} pts • {top1?.reward || 'Acesso VIP'}</p>
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-gray-300/10 border border-gray-300/20 flex items-center gap-2">
                      <span className="w-6 h-6 rounded-full bg-gray-300 text-carbon font-bold flex items-center justify-center text-[10px] shrink-0">2º</span>
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-white truncate">{top2?.username || '—'}</p>
                        <p className="text-[10px] text-gray-300 font-mono font-bold">{(top2?.points || 0).toLocaleString('pt-BR')} pts • {top2?.reward || '1h VIP + Picolé'}</p>
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-amber-700/10 border border-amber-700/20 flex items-center gap-2">
                      <span className="w-6 h-6 rounded-full bg-amber-700 text-white font-bold flex items-center justify-center text-[10px] shrink-0">3º</span>
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-white truncate">{top3?.username || '—'}</p>
                        <p className="text-[10px] text-amber-500 font-mono font-bold">{(top3?.points || 0).toLocaleString('pt-BR')} pts • {top3?.reward || 'Picolé'}</p>
                      </div>
                    </div>
                  </div>

                  {/* Expandir Ranking Completo */}
                  {week.ranking && week.ranking.length > 0 && (
                    <div>
                      <button
                        onClick={() => setExpandedWeekAdmin(isExpanded ? null : week.id)}
                        className="w-full flex items-center justify-center gap-2 py-1.5 px-3 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-medium text-white/60 hover:text-white transition-colors"
                      >
                        <span>{isExpanded ? 'Ocultar Classificação' : 'Ver Classificação Gravada'}</span>
                        {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      </button>

                      {isExpanded && (
                        <div className="mt-2 space-y-1.5 pt-2 border-t border-white/5">
                          {week.ranking.map((member, idx) => (
                            <div key={idx} className="flex items-center justify-between p-2 rounded-lg bg-black/40 text-xs">
                              <div className="flex items-center gap-2">
                                <span className="text-white/40 w-4 font-mono font-bold">{member.position}º</span>
                                <span className="text-white font-medium">{member.username}</span>
                                {member.tierName && <span className="text-[10px] text-white/40">({member.tierName})</span>}
                              </div>
                              <span className="font-mono font-bold text-gold">{member.points.toLocaleString('pt-BR')} pts</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Histórico de Temporadas Encerradas */}
      <div className="glass-card p-6 border-white/10 mb-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-sm font-bold uppercase tracking-widest text-white flex items-center gap-2">
              <History className="w-4 h-4 text-gold" /> Histórico de Temporadas Encerradas
            </h3>
            <p className="text-sm text-white/60 mt-1">Temporadas finalizadas com seus respectivos pódios e classificações arquivadas.</p>
          </div>
          <span className="text-xs text-white/40">
            {pastSeasons.length} {pastSeasons.length === 1 ? 'temporada arquivada' : 'temporadas arquivadas'}
          </span>
        </div>

        {pastSeasons.length === 0 ? (
          <div className="p-8 rounded-2xl bg-white/[0.02] border border-white/5 text-center">
            <History className="w-8 h-8 text-white/20 mx-auto mb-2" />
            <p className="text-sm text-white/60 font-medium">Nenhuma temporada arquivada ainda.</p>
            <p className="text-xs text-white/40 mt-1">Ao clicar em "Encerrar Temporada", a temporada atual será salva aqui automaticamente com o Top 3 e ranking.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {pastSeasons.map((season) => {
              const isExpanded = expandedSeasonAdmin === season.id;
              const top1 = season.topPodium?.find(p => p.position === 1);
              const top2 = season.topPodium?.find(p => p.position === 2);
              const top3 = season.topPodium?.find(p => p.position === 3);

              return (
                <div key={season.id} className="p-4 rounded-2xl bg-black/30 border border-white/10 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="font-bold text-white text-base">{season.title || `Temporada ${season.seasonNumber}`}</h4>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/10 text-white/60">Encerrada</span>
                      </div>
                      <p className="text-xs text-white/40 flex items-center gap-1.5 mt-0.5">
                        <Calendar className="w-3.5 h-3.5 text-gold/70" />
                        {season.startDate} até {season.endDate}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="text-xs text-white/60 bg-white/5 px-3 py-1.5 rounded-xl border border-white/5 flex items-center gap-2">
                        <span>{season.totalParticipants || 0} competidores</span>
                        <span>•</span>
                        <span className="font-bold text-gold">{(season.totalSeasonalPoints || 0).toLocaleString('pt-BR')} XP</span>
                      </div>

                      <button
                        onClick={() => handleDeletePastSeason(season.id, season.title || `Temporada ${season.seasonNumber}`)}
                        className="p-2 text-white/30 hover:text-red-400 hover:bg-red-500/10 rounded-xl transition-colors"
                        title="Remover do Histórico"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Pódio dos Campeões */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                    <div className="p-2.5 rounded-xl bg-yellow-500/10 border border-yellow-500/20 flex items-center gap-2.5">
                      <span className="w-6 h-6 rounded-full bg-yellow-500 text-carbon font-bold flex items-center justify-center text-[10px] shrink-0">1º</span>
                      <div className="min-w-0">
                        <p className="font-bold text-white truncate">{top1?.username || '—'}</p>
                        <p className="text-[10px] text-yellow-400 font-mono">{(top1?.points || 0).toLocaleString('pt-BR')} pts • {top1?.reward || 'Acesso VIP'}</p>
                      </div>
                    </div>

                    <div className="p-2.5 rounded-xl bg-gray-300/10 border border-gray-300/20 flex items-center gap-2.5">
                      <span className="w-6 h-6 rounded-full bg-gray-300 text-carbon font-bold flex items-center justify-center text-[10px] shrink-0">2º</span>
                      <div className="min-w-0">
                        <p className="font-bold text-white truncate">{top2?.username || '—'}</p>
                        <p className="text-[10px] text-gray-300 font-mono">{(top2?.points || 0).toLocaleString('pt-BR')} pts • {top2?.reward || '1h VIP + Picolé'}</p>
                      </div>
                    </div>

                    <div className="p-2.5 rounded-xl bg-amber-700/10 border border-amber-700/20 flex items-center gap-2.5">
                      <span className="w-6 h-6 rounded-full bg-amber-700 text-white font-bold flex items-center justify-center text-[10px] shrink-0">3º</span>
                      <div className="min-w-0">
                        <p className="font-bold text-white truncate">{top3?.username || '—'}</p>
                        <p className="text-[10px] text-amber-500 font-mono">{(top3?.points || 0).toLocaleString('pt-BR')} pts • {top3?.reward || 'Picolé'}</p>
                      </div>
                    </div>
                  </div>

                  {/* Detalhes expansíveis */}
                  {season.ranking && season.ranking.length > 0 && (
                    <div>
                      <button
                        onClick={() => setExpandedSeasonAdmin(isExpanded ? null : season.id)}
                        className="w-full flex items-center justify-center gap-2 py-1.5 px-3 rounded-lg bg-white/5 hover:bg-white/10 text-xs font-medium text-white/60 hover:text-white transition-colors"
                      >
                        <span>{isExpanded ? 'Ocultar Classificação' : 'Ver Classificação Gravada'}</span>
                        {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      </button>

                      {isExpanded && (
                        <div className="mt-2 space-y-1.5 pt-2 border-t border-white/5">
                          {season.ranking.map((member, idx) => (
                            <div key={idx} className="flex items-center justify-between p-2 rounded-lg bg-black/40 text-xs">
                              <div className="flex items-center gap-2">
                                <span className="text-white/40 w-4 font-mono font-bold">{member.position}º</span>
                                <span className="text-white font-medium">{member.username}</span>
                                {member.tierName && <span className="text-[10px] text-white/40">({member.tierName})</span>}
                              </div>
                              <span className="font-mono font-bold text-gold">{member.points.toLocaleString('pt-BR')} pts</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Prêmios do Ranking Semanal (Top 3 Pódio) */}
      <div className="glass-card p-6 border-gold/50 mb-6">
        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 mb-4">
          <div>
            <h3 className="text-sm font-bold uppercase tracking-widest text-gold flex items-center gap-2">
              <Crown className="w-4 h-4 text-gold" /> Prêmios do Ranking Semanal (Top 3 Pódio)
            </h3>
            <p className="text-sm text-white/60 mt-1">
              Personalize as recompensas concedidas automaticamente aos 3 primeiros colocados ao encerrar o ciclo da semana.
            </p>
          </div>
          <span className="text-xs font-bold text-amber-400 bg-amber-400/10 border border-amber-400/30 px-3 py-1.5 rounded-xl shrink-0">
            Validade do Prêmio: 7 dias
          </span>
        </div>

        <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-3.5 mb-5 flex items-start gap-3">
          <Sparkles className="w-5 h-5 text-gold shrink-0 mt-0.5" />
          <div className="text-xs text-white/80 leading-relaxed">
            <strong className="text-gold">Regra Oficial de Pontos Bônus:</strong> Qualquer prêmio em pontos configurado no pódio semanal ou nas patentes é creditado <strong className="text-white">exclusivamente no saldo para trocas</strong>, sem interferir no Ranking Semanal ou na progressão de Patente.
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            {
              level: 1,
              title: '1º Lugar • Campeão',
              badgeBg: 'bg-yellow-500 text-carbon',
              borderClass: 'border-yellow-500/30 from-yellow-500/15 to-yellow-500/5',
              accentText: 'text-yellow-400'
            },
            {
              level: 2,
              title: '2º Lugar • Vice-Campeão',
              badgeBg: 'bg-gray-300 text-carbon',
              borderClass: 'border-gray-300/30 from-gray-300/15 to-gray-300/5',
              accentText: 'text-gray-200'
            },
            {
              level: 3,
              title: '3º Lugar • 3º Colocado',
              badgeBg: 'bg-amber-700 text-white',
              borderClass: 'border-amber-700/30 from-amber-700/15 to-amber-700/5',
              accentText: 'text-amber-500'
            }
          ].map((pos) => {
            const posBonuses = weeklyBonuses.filter(b => b.level === pos.level);
            return (
              <div
                key={pos.level}
                className={`p-4 rounded-2xl bg-gradient-to-b ${pos.borderClass} border flex flex-col justify-between gap-4`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div className="flex items-center gap-2.5">
                      <span className={`w-7 h-7 rounded-full ${pos.badgeBg} font-black text-xs flex items-center justify-center shadow-md`}>
                        {pos.level}º
                      </span>
                      <div>
                        <h4 className={`font-bold text-sm ${pos.accentText}`}>{pos.title}</h4>
                        <p className="text-[10px] text-white/50">Resumo: {formatWeeklyPositionSummary(weeklyBonuses, pos.level)}</p>
                      </div>
                    </div>
                  </div>

                  {/* Lista de Prêmios da Posição */}
                  <div className="space-y-1.5 min-h-[68px]">
                    {posBonuses.length === 0 ? (
                      <div className="h-full flex items-center justify-center py-4 px-3 rounded-xl bg-black/30 border border-white/5 text-xs text-white/40 italic">
                        Sem prêmio configurado para {pos.level}º lugar
                      </div>
                    ) : (
                      posBonuses.map((bonus, idx) => (
                        <div
                          key={`${pos.level}_${idx}`}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <Gift className="w-3.5 h-3.5 text-gold shrink-0" />
                            <div className="truncate">
                              <span className="font-bold text-white">{bonus.title}</span>
                              {bonus.type === 'points' && bonus.bonusPoints ? (
                                <span className="ml-1.5 text-[10px] text-emerald-400 font-mono">
                                  (+{bonus.bonusPoints.toLocaleString('pt-BR')} pts trocas)
                                </span>
                              ) : null}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteSingleWeeklyBonus(bonus, pos.title)}
                            className="text-white/30 hover:text-red-400 p-1 rounded-lg hover:bg-red-500/10 transition-colors shrink-0"
                            title="Remover este prêmio"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => setEditingWeeklyPositionForBonus(pos.level)}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-gold/20 hover:bg-gold/30 text-gold border border-gold/30 text-xs font-bold transition-all"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    <span>{posBonuses.length > 0 ? 'Editar Prêmios' : 'Adicionar Prêmio'}</span>
                  </button>
                  {posBonuses.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleQuickSetNoWeeklyBonus(pos.level, pos.title)}
                      className="py-2 px-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/20 text-xs font-bold transition-all"
                      title="Deixar posição sem bônus"
                    >
                      Limpar
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Tier Configuration */}
      <div className="glass-card p-6 border-gold/50 mb-6">
        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 mb-4">
          <div>
            <h3 className="text-sm font-bold uppercase tracking-widest text-gold flex items-center gap-2">
              <Target className="w-4 h-4 text-gold" /> Requisitos de Pontos e Prêmios por Patente
            </h3>
            <p className="text-sm text-white/60 mt-1">Configure as metas de pontos e edite os prêmios exclusivos de cada patente do clube.</p>
          </div>
          <button
            onClick={handleSyncAllRankBonuses}
            disabled={isSyncingRankBonuses}
            className="flex items-center gap-2 bg-gold/15 hover:bg-gold/25 text-gold border border-gold/30 px-4 py-2 rounded-xl font-bold transition-all text-sm shrink-0"
            title="Verifica todos os clientes e concede os prêmios configurados das patentes que já alcançaram"
          >
            <RefreshCw className={`w-4 h-4 ${isSyncingRankBonuses ? 'animate-spin' : ''}`} />
            {isSyncingRankBonuses ? 'Sincronizando...' : 'Sincronizar Bônus por Nível'}
          </button>
        </div>

        <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-3.5 mb-6 flex items-start gap-3">
          <Sparkles className="w-5 h-5 text-gold shrink-0 mt-0.5" />
          <div className="text-xs text-white/80 leading-relaxed">
            <strong className="text-gold">Prêmios Concedidos por Meta Atingida:</strong> Os bônus e prêmios são creditados automaticamente no perfil do cliente assim que ele atinge a pontuação da patente. Clique em <strong>"Editar Prêmios"</strong> em qualquer patente para alterar benefícios (Horas VIP, Pontos, Picolé, 50% OFF ou recompensas personalizadas).
          </div>
        </div>
        
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
          {[ 
            { name: 'Iniciante', level: 1 },
            { name: 'Bronze', level: 2 },
            { name: 'Prata', level: 3 },
            { name: 'Ouro', level: 4 },
            { name: 'Platina', level: 5 },
            { name: 'Diamante', level: 6 },
            { name: 'Elite', level: 7 },
            { name: 'Lenda', level: 8 }
          ].map((item, idx) => {
            const lvl = item.level;
            const tierTheme = getTierTheme(lvl);
            const tierBonuses = rankBonuses.filter(b => b.level === lvl);
            
            return (
              <div key={idx} className="space-y-2.5 p-3.5 rounded-2xl bg-black/30 border border-white/10 hover:border-gold/30 transition-all flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-1.5">
                      <span className={`w-2.5 h-2.5 rounded-full ${tierTheme.bg}`} />
                      <label className="text-xs font-bold uppercase text-white tracking-wider">{item.name}</label>
                    </div>
                    <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${tierTheme.bg} bg-opacity-20 ${tierTheme.text} border border-current border-opacity-30`}>
                      Nível {lvl}
                    </span>
                  </div>

                  <div className="space-y-1 mb-3">
                    <label className="text-[10px] font-semibold uppercase text-white/40 tracking-wider">
                      Meta de Pontos
                    </label>
                    <input 
                      type="number" 
                      value={tierThresholds[idx] ?? 0}
                      disabled={idx === 0}
                      onChange={(e) => {
                        const newThresholds = [...tierThresholds];
                        newThresholds[idx] = parseInt(e.target.value) || 0;
                        setTierThresholds(newThresholds);
                      }}
                      className={`w-full bg-black/50 border ${idx === 0 ? 'border-white/5 opacity-50' : 'border-white/10'} rounded-xl py-2 px-3 text-white font-mono font-bold focus:outline-none focus:border-gold/50 text-xs`}
                    />
                  </div>

                  {/* Resumo dos Prêmios */}
                  <div className="space-y-1">
                    <span className="text-[10px] font-semibold uppercase text-white/40 tracking-wider flex items-center justify-between">
                      <span>Prêmio(s) da Patente</span>
                    </span>
                    <div className="min-h-[44px] flex flex-wrap items-center gap-1.5 p-2 rounded-xl bg-black/40 border border-white/5">
                      {tierBonuses.length === 0 ? (
                        <span className="text-[11px] text-amber-300/80 font-semibold px-2 py-0.5 rounded-lg bg-amber-500/10 border border-amber-500/20 italic">
                          Sem bônus
                        </span>
                      ) : (
                        tierBonuses.map((b, bIdx) => (
                          <span 
                            key={bIdx}
                            className={`text-[10px] font-bold pl-2 pr-1.5 py-0.5 rounded-lg border flex items-center gap-1.5 shadow-sm ${
                              b.type === 'points' ? 'bg-gold/15 text-gold border-gold/30' :
                              b.type === 'vip_hours' ? 'bg-teal-500/15 text-teal-300 border-teal-500/30' :
                              b.type === 'discount_50' ? 'bg-purple-500/15 text-purple-300 border-purple-500/30' :
                              b.type === 'popsicle' ? 'bg-amber-500/15 text-amber-300 border-amber-500/30' :
                              b.type === 'unlimited_vip' ? 'bg-red-500/15 text-red-300 border-red-500/30' :
                              'bg-blue-500/15 text-blue-300 border-blue-500/30'
                            }`}
                            title={b.title}
                          >
                            <span>
                              {b.type === 'vip_hours' ? `${b.totalHours || 1}h VIP` :
                               b.type === 'points' ? `+${(b.bonusPoints || 0).toLocaleString('pt-BR')} pts` :
                               b.type === 'discount_50' ? '50% OFF' :
                               b.type === 'popsicle' ? '1 Picolé' :
                               b.type === 'unlimited_vip' ? 'VIP Ilimitado' :
                               b.title.replace(`Bônus Patente ${item.name} `, '').replace(/[()]/g, '')}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteSingleBonus(b, item.name);
                              }}
                              className="text-white/40 hover:text-red-400 p-0.5 rounded hover:bg-black/40 transition-colors"
                              title={`Excluir "${b.title}" da patente ${item.name}`}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 mt-2">
                  <button
                    type="button"
                    onClick={() => setEditingTierForBonus(lvl)}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-gold/10 hover:bg-gold/20 text-gold border border-gold/30 hover:border-gold/50 text-xs font-bold transition-all shadow-sm group"
                  >
                    <Gift className="w-3.5 h-3.5 group-hover:scale-110 transition-transform" />
                    <span>{tierBonuses.length === 0 ? '+ Adicionar Prêmio' : 'Editar Prêmios'}</span>
                  </button>

                  {tierBonuses.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleQuickSetNoBonus(lvl, item.name)}
                      className="flex items-center justify-center gap-1 py-2 px-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/30 text-xs font-bold transition-all shadow-sm shrink-0"
                      title={`Definir a patente ${item.name} como sem bônus (excluir todos)`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Sem Bônus</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <div className="mt-6 flex justify-end gap-3">
          <button 
            onClick={handleSaveSeason}
            disabled={isSavingSeason}
            className="btn-primary"
          >
            {isSavingSeason ? 'Salvando...' : 'Salvar Níveis e Prêmios'}
          </button>
        </div>
      </div>

      {/* Rewards Configuration */}
      <div className="glass-card p-6 border-gold/50 mb-6">
        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 mb-6">
          <div>
            <h3 className="text-sm font-bold uppercase tracking-widest text-gold flex items-center gap-2">
              <Gift className="w-4 h-4 text-gold" /> Catálogo de Prêmios (Cartões de Troca)
            </h3>
            <p className="text-sm text-white/60 mt-1">Defina os prêmios disponíveis para resgate e seus respectivos valores em pontos.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Controles de Navegação do Carrossel */}
            <div className="flex items-center gap-1 bg-black/40 p-1 rounded-xl border border-white/10">
              <button 
                type="button"
                onClick={() => scrollRewards('left')}
                className="p-1.5 text-white/60 hover:text-white hover:bg-white/10 rounded-lg transition-colors"
                title="Rolar para a esquerda"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button 
                type="button"
                onClick={() => scrollRewards('right')}
                className="p-1.5 text-white/60 hover:text-white hover:bg-white/10 rounded-lg transition-colors"
                title="Rolar para a direita"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <button 
              type="button"
              onClick={handleAddReward}
              className="flex items-center gap-2 bg-white/10 hover:bg-white/20 text-white px-3.5 py-2 rounded-xl font-bold transition-colors text-xs shrink-0"
            >
              <Plus className="w-4 h-4 text-gold" /> Novo Prêmio
            </button>
            
            <button 
              type="button"
              onClick={handleConfirmRewardUpdates}
              disabled={isSavingRewards}
              className="btn-primary flex items-center gap-2 py-2 px-4 text-xs font-bold shrink-0"
            >
              {isSavingRewards ? (
                <div className="w-3.5 h-3.5 border-2 border-carbon/20 border-t-carbon rounded-full animate-spin" />
              ) : <Save className="w-3.5 h-3.5" />}
              {isSavingRewards ? 'Salvando...' : 'Salvar Catálogo'}
            </button>
          </div>
        </div>

        {/* Carrossel de Prêmios */}
        <div 
          ref={rewardsCarouselRef}
          className="flex overflow-x-auto gap-4 pb-4 -mx-2 px-2 snap-x snap-mandatory scroll-smooth [&::-webkit-scrollbar]:h-2 [&::-webkit-scrollbar-thumb]:bg-white/10 [&::-webkit-scrollbar-thumb]:rounded-full"
        >
          {rewards.map((reward) => (
            <div 
              key={reward.id} 
              className="min-w-[280px] w-[280px] sm:min-w-[300px] sm:w-[300px] snap-start bg-black/40 border border-white/10 rounded-2xl p-5 flex flex-col justify-between shrink-0 relative overflow-hidden group hover:border-gold/40 transition-all shadow-lg shadow-black/20"
            >
              {/* Topo do Card: Ícone & Remover */}
              <div className="flex items-center justify-between mb-4">
                <div className="w-12 h-12 rounded-xl bg-gold/10 border border-gold/20 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                  {getRewardIcon(reward.icon)}
                </div>
                <button 
                  onClick={() => handleRemoveReward(reward.id)}
                  className="p-2 text-white/30 hover:text-red-400 hover:bg-red-400/10 rounded-xl transition-colors"
                  title="Remover Prêmio"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              {/* Formulário do Cartão */}
              <div className="space-y-3 mb-4">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase text-white/50 tracking-wider block">
                    Título do Prêmio
                  </label>
                  <input 
                    type="text" 
                    value={reward.title}
                    onChange={(e) => handleUpdateReward(reward.id, 'title', e.target.value)}
                    placeholder="Ex: Corte Grátis"
                    className="w-full bg-white/5 border border-white/10 rounded-xl py-2 px-3 text-white text-sm font-semibold focus:outline-none focus:border-gold/50"
                  />
                </div>
                
                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase text-white/50 tracking-wider block">
                    Pontos (Custo de Resgate)
                  </label>
                  <div className="relative">
                    <input 
                      type="number" 
                      min="1"
                      value={reward.points}
                      onChange={(e) => handleUpdateReward(reward.id, 'points', parseInt(e.target.value) || 0)}
                      className="w-full bg-white/5 border border-white/10 rounded-xl py-2 px-3 text-gold font-mono font-bold focus:outline-none focus:border-gold/50"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gold/60 font-mono font-bold pointer-events-none">
                      pts
                    </span>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold uppercase text-white/50 tracking-wider block">
                    Ícone do Cartão
                  </label>
                  <select 
                    value={reward.icon || 'gift'}
                    onChange={(e) => handleUpdateReward(reward.id, 'icon', e.target.value)}
                    className="w-full bg-carbon-light border border-white/10 rounded-xl py-2 px-3 text-white text-xs focus:outline-none focus:border-gold/50 appearance-none cursor-pointer"
                  >
                    <option value="gift">Presente</option>
                    <option value="award">Troféu / Medalha</option>
                    <option value="scissors">Tesoura</option>
                    <option value="gamepad">Videogame</option>
                    <option value="star">Estrela</option>
                  </select>
                </div>
              </div>

              {/* Rodapé do Card com Preview */}
              <div className="pt-3 border-t border-white/5 flex items-center justify-between text-[11px] text-white/40">
                <span>Resgate por:</span>
                <span className="font-bold text-gold font-mono text-xs">
                  {reward.points.toLocaleString('pt-BR')} pts
                </span>
              </div>
            </div>
          ))}

          {/* Card de Adicionar Novo Prêmio */}
          <button 
            type="button"
            onClick={handleAddReward}
            className="min-w-[200px] w-[200px] sm:min-w-[220px] sm:w-[220px] snap-start bg-white/[0.02] hover:bg-white/[0.05] border-2 border-dashed border-white/10 hover:border-gold/40 rounded-2xl p-6 flex flex-col items-center justify-center gap-3 shrink-0 cursor-pointer transition-all group"
          >
            <div className="w-12 h-12 rounded-full bg-white/5 group-hover:bg-gold/10 border border-white/10 group-hover:border-gold/30 flex items-center justify-center transition-colors">
              <Plus className="w-6 h-6 text-white/40 group-hover:text-gold group-hover:scale-110 transition-all" />
            </div>
            <div className="text-center">
              <p className="text-xs font-bold text-white/80 group-hover:text-white uppercase tracking-wider">
                Novo Prêmio
              </p>
              <p className="text-[10px] text-white/40 mt-0.5">
                Adicionar outro cartão
              </p>
            </div>
          </button>

          {rewards.length === 0 && (
            <div className="min-w-[300px] text-center p-8 bg-white/5 border border-white/10 rounded-2xl flex items-center justify-center">
              <p className="text-white/40 text-sm">Nenhum prêmio cadastrado.</p>
            </div>
          )}
        </div>

        <div className="mt-4 flex justify-between items-center pt-4 border-t border-white/10">
          <p className="text-xs text-white/40">
            {rewards.length} {rewards.length === 1 ? 'prêmio cadastrado' : 'prêmios cadastrados'} no catálogo.
          </p>
          <button 
            type="button"
            onClick={handleConfirmRewardUpdates}
            disabled={isSavingRewards}
            className="btn-primary flex items-center gap-2"
          >
            {isSavingRewards ? (
              <div className="w-4 h-4 border-2 border-carbon/20 border-t-carbon rounded-full animate-spin" />
            ) : <Save className="w-4 h-4" />}
            {isSavingRewards ? 'Salvando...' : 'Salvar Catálogo'}
          </button>
        </div>
      </div>
    </>
  )}

  {/* Conteúdo da Aba: Resgates & Pontos Manuais */}
  {activeTab === 'redemptions' && (
    <>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        
        {/* Col 1: Pending Redemptions */}
        <div className="glass-card p-6">
          <h3 className="text-sm font-bold uppercase tracking-widest text-gold mb-4 flex items-center gap-2">
            <Clock className="w-4 h-4" /> Solicitações Pendentes ({pending.length})
          </h3>
          
          {pending.length === 0 ? (
            <div className="bg-white/5 rounded-xl p-6 text-center border border-white/5">
              <p className="text-white/40 text-sm">Nenhuma solicitação pendente no momento.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {pending.map(req => (
                <div key={req.id} className="bg-white/5 border border-white/10 rounded-xl p-4 flex flex-col sm:flex-row justify-between sm:items-center gap-4">
                  <div>
                    <h4 className="font-bold text-white text-base">{req.clientName}</h4>
                    <p className="text-gold font-bold text-sm mb-1">{req.rewardTitle} <span className="text-white/40 font-mono">({req.cost} pts)</span></p>
                    <div className="flex items-center gap-2">
                      <Clock className="w-3 h-3 text-white/30" />
                      <span className="text-xs text-white/30">{new Date(req.createdAt).toLocaleString('pt-BR')}</span>
                    </div>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2 shrink-0">
                    <button
                      onClick={() => handleReject(req)}
                      className="flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-red-500/30 text-red-400 hover:bg-red-500/10 font-bold text-xs transition-colors"
                    >
                      <X className="w-4 h-4" /> Recusar
                    </button>
                    <button
                      onClick={() => handleApprove(req)}
                      className="flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-green-500/20 text-green-400 border border-green-500/30 hover:bg-green-500/30 font-bold text-xs transition-colors"
                    >
                      <Check className="w-4 h-4" /> Aprovar
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Col 2: Add Points Manual */}
        <div className="glass-card p-6">
          <h3 className="text-sm font-bold uppercase tracking-widest text-gold mb-4 flex items-center gap-2">
            <Plus className="w-4 h-4" /> Adicionar / Remover Pontos
          </h3>

          <div className="space-y-4">
            {!selectedClient ? (
              <div>
                <label className="block text-xs uppercase tracking-widest text-white/50 font-bold mb-2">Buscar Cliente</label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <Search className="h-4 w-4 text-white/40" />
                  </div>
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full bg-white/5 border border-white/10 rounded-xl py-3 pl-10 pr-4 text-white placeholder:text-white/30 focus:outline-none focus:border-gold/50 transition-colors"
                    placeholder="Nome, e-mail ou WhatsApp..."
                  />
                </div>

                {searchTerm.length > 1 && (
                  <div className="mt-2 bg-[#1a1a1a] border border-white/10 rounded-xl overflow-hidden shadow-xl max-h-60 overflow-y-auto custom-scrollbar">
                    {filteredClients.length > 0 ? (
                      filteredClients.map(client => (
                        <button
                          key={client.id}
                          onClick={() => setSelectedClient(client)}
                          className="w-full text-left p-3 hover:bg-white/5 border-b border-white/5 last:border-0 transition-colors flex justify-between items-center group"
                        >
                          <div>
                            <p className="font-bold text-sm text-white group-hover:text-gold transition-colors">{client.username}</p>
                            <p className="text-xs text-white/40 font-mono mt-0.5">{client.whatsapp || client.email}</p>
                          </div>
                          <div className="text-right">
                            <p className="text-xs font-bold text-gold">{client.points || 0} pts</p>
                          </div>
                        </button>
                      ))
                    ) : (
                      <div className="p-4 text-center text-white/40 text-sm">
                        Nenhum cliente encontrado.
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <form onSubmit={handleAddPoints} className="bg-white/5 border border-white/10 rounded-xl p-5 space-y-4">
                <div className="flex justify-between items-start border-b border-white/5 pb-3">
                  <div>
                    <p className="text-[10px] uppercase tracking-widest text-white/50 font-bold mb-1">Cliente Selecionado</p>
                    <p className="font-bold text-white text-lg">{selectedClient.username}</p>
                    <p className="text-xs text-white/40 font-mono mt-0.5">{selectedClient.whatsapp || selectedClient.email}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => { setSelectedClient(null); setSearchTerm(''); }}
                    className="text-white/40 hover:text-white p-1 rounded-md bg-white/5"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* 4 Cards com os saldos atuais do cliente */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="p-2.5 rounded-lg bg-black/40 border border-white/10">
                    <span className="text-[10px] uppercase tracking-wider text-white/40 font-bold block">
                      Saldo Atual
                    </span>
                    <span className="text-sm font-mono font-bold text-gold block mt-0.5">
                      {(selectedClient.points ?? 0).toLocaleString('pt-BR')} pts
                    </span>
                  </div>

                  <div className="p-2.5 rounded-lg bg-black/40 border border-white/10">
                    <span className="text-[10px] uppercase tracking-wider text-white/40 font-bold block">
                      Temporada
                    </span>
                    <span className="text-sm font-mono font-bold text-white block mt-0.5">
                      {(selectedClient.seasonalPoints ?? 0).toLocaleString('pt-BR')} pts
                    </span>
                  </div>

                  <div className="p-2.5 rounded-lg bg-black/40 border border-white/10">
                    <span className="text-[10px] uppercase tracking-wider text-white/40 font-bold block">
                      Semana (Ranking)
                    </span>
                    <span className="text-sm font-mono font-bold text-cyan-400 block mt-0.5">
                      {(selectedClient.weeklyPoints ?? 0).toLocaleString('pt-BR')} pts
                    </span>
                  </div>

                  <div className="p-2.5 rounded-lg bg-black/40 border border-white/10">
                    <span className="text-[10px] uppercase tracking-wider text-white/40 font-bold block">
                      Patente
                    </span>
                    <div className="mt-0.5">
                      {(() => {
                        const tier = getClientTier(selectedClient, tierThresholds);
                        return (
                          <span className={`text-[11px] font-bold px-1.5 py-0.5 rounded ${tier.bgColor} bg-opacity-20 ${tier.colorText} border border-current border-opacity-30 inline-flex items-center gap-1`}>
                            <Crown className="w-3 h-3" /> {tier.name}
                          </span>
                        );
                      })()}
                    </div>
                  </div>
                </div>

                {/* Dependentes deste cliente */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl bg-white/[0.03] border border-white/10">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-gold/10 border border-gold/20 flex items-center justify-center text-gold shrink-0">
                      <Users className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-white flex items-center gap-1.5">
                        <span>Dependentes Vinculados</span>
                        <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-gold/15 text-gold border border-gold/30 font-mono">
                          {selectedClient.dependents?.length || 0}
                        </span>
                      </p>
                      <p className="text-[11px] text-white/50">
                        {selectedClient.dependents && selectedClient.dependents.length > 0
                          ? selectedClient.dependents.map((d: any) => `${d.name} (${d.points || 0} pts)`).join(', ')
                          : 'Nenhum dependente/filho vinculado a este cliente'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDependentsClient(selectedClient)}
                    className="px-3 py-1.5 text-xs font-bold text-gold bg-gold/10 hover:bg-gold/20 border border-gold/30 rounded-lg transition-colors flex items-center justify-center gap-1.5 shrink-0 self-start sm:self-auto"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>Gerenciar Dependentes</span>
                  </button>
                </div>

                {/* Seletor de Escopo / Tipo de Ajuste */}
                <div className="space-y-1.5 pt-1">
                  <label className="text-[10px] uppercase font-bold text-white/50 block">
                    Tipo de Ajuste
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                    <button
                      type="button"
                      onClick={() => setPointScope('weekly_only')}
                      className={`p-2 rounded-xl border text-left transition-all ${
                        pointScope === 'weekly_only'
                          ? 'bg-cyan-500/20 border-cyan-500/50 text-white shadow-lg shadow-cyan-950/20'
                          : 'bg-white/[0.02] border-white/10 text-white/60 hover:text-white hover:bg-white/5'
                      }`}
                    >
                      <div className="flex items-center gap-1 font-bold text-xs text-cyan-300">
                        <Trophy className="w-3.5 h-3.5 text-cyan-400" />
                        <span>Ranking Semanal</span>
                      </div>
                      <p className="text-[10px] text-white/50 mt-0.5 leading-tight">
                        Altera apenas pontos da semana (ranking). Saldo e Temporada intactos.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setPointScope('balance_only')}
                      className={`p-2 rounded-xl border text-left transition-all ${
                        pointScope === 'balance_only'
                          ? 'bg-amber-500/20 border-amber-500/50 text-white shadow-lg shadow-amber-950/20'
                          : 'bg-white/[0.02] border-white/10 text-white/60 hover:text-white hover:bg-white/5'
                      }`}
                    >
                      <div className="flex items-center gap-1 font-bold text-xs text-amber-300">
                        <Zap className="w-3.5 h-3.5 text-amber-400" />
                        <span>Apenas Saldo Atual</span>
                      </div>
                      <p className="text-[10px] text-white/50 mt-0.5 leading-tight">
                        Altera saldo gastável (resgates). Preserva temporada e ranking intactos.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setPointScope('seasonal_only')}
                      className={`p-2 rounded-xl border text-left transition-all ${
                        pointScope === 'seasonal_only'
                          ? 'bg-purple-500/20 border-purple-500/50 text-white shadow-lg shadow-purple-950/20'
                          : 'bg-white/[0.02] border-white/10 text-white/60 hover:text-white hover:bg-white/5'
                      }`}
                    >
                      <div className="flex items-center gap-1 font-bold text-xs text-purple-300">
                        <Crown className="w-3.5 h-3.5 text-purple-400" />
                        <span>Apenas Temporada</span>
                      </div>
                      <p className="text-[10px] text-white/50 mt-0.5 leading-tight">
                        Altera pontos da temporada e patente. Saldo e semana intactos.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setPointScope('all_balances')}
                      className={`p-2 rounded-xl border text-left transition-all ${
                        pointScope === 'all_balances'
                          ? 'bg-rose-500/20 border-rose-500/50 text-white shadow-lg shadow-rose-950/20'
                          : 'bg-white/[0.02] border-white/10 text-white/60 hover:text-white hover:bg-white/5'
                      }`}
                    >
                      <div className="flex items-center gap-1 font-bold text-xs text-rose-300">
                        <RotateCcw className="w-3.5 h-3.5 text-rose-400" />
                        <span>Reversão de Erro</span>
                      </div>
                      <p className="text-[10px] text-white/50 mt-0.5 leading-tight">
                        Estorna Saldo, Temporada e Semana, recalculando Patente.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setPointScope('custom_direct')}
                      className={`p-2 rounded-xl border text-left transition-all ${
                        pointScope === 'custom_direct'
                          ? 'bg-blue-500/20 border-blue-500/50 text-white shadow-lg shadow-blue-950/20'
                          : 'bg-white/[0.02] border-white/10 text-white/60 hover:text-white hover:bg-white/5'
                      }`}
                    >
                      <div className="flex items-center gap-1 font-bold text-xs text-blue-300">
                        <Sliders className="w-3.5 h-3.5 text-blue-400" />
                        <span>Definir Saldos Exatos</span>
                      </div>
                      <p className="text-[10px] text-white/50 mt-0.5 leading-tight">
                        Edite manualmente os 3 saldos exatos do cliente.
                      </p>
                    </button>
                  </div>
                </div>

                {/* Campos quando for por Quantidade (all_balances ou balance_only) */}
                {pointScope !== 'custom_direct' ? (
                  <div className="space-y-3">
                    <div className="flex bg-black/40 border border-white/10 rounded-xl p-1 gap-1">
                      <button
                        type="button"
                        onClick={() => setPointAction('remove')}
                        className={`flex-1 py-1.5 text-xs font-bold uppercase tracking-wider rounded-lg transition-all ${pointAction === 'remove' ? 'bg-red-500/25 text-red-300 border border-red-500/40' : 'text-white/40 hover:text-white/70'}`}
                      >
                        Remover / Estornar (-)
                      </button>
                      <button
                        type="button"
                        onClick={() => setPointAction('add')}
                        className={`flex-1 py-1.5 text-xs font-bold uppercase tracking-wider rounded-lg transition-all ${pointAction === 'add' ? 'bg-white/10 text-white border border-white/10' : 'text-white/40 hover:text-white/70'}`}
                      >
                        Adicionar (+)
                      </button>
                    </div>

                    <div>
                      <label className="block text-xs uppercase tracking-widest text-white/50 font-bold mb-1.5">Quantidade de Pontos</label>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                          <Star className="h-4 w-4 text-gold" />
                        </div>
                        <input
                          type="number"
                          required
                          min="1"
                          value={pointsToAdd}
                          onChange={(e) => setPointsToAdd(e.target.value)}
                          className="w-full bg-black/40 border border-white/10 rounded-xl py-2 pl-9 pr-4 text-white font-mono font-bold focus:outline-none focus:border-gold/50 text-sm"
                          placeholder="Ex: 5000"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs uppercase tracking-widest text-white/50 font-bold mb-1.5">Motivo / Descrição</label>
                      <input
                        type="text"
                        required
                        value={addDescription}
                        onChange={(e) => setAddDescription(e.target.value)}
                        className="w-full bg-black/40 border border-white/10 rounded-xl py-2 px-4 text-white focus:outline-none focus:border-gold/50 text-sm"
                        placeholder={pointScope === 'all_balances' ? 'Ex: Estorno de falha de sistema' : 'Ex: Bônus ou ajuste manual'}
                      />
                    </div>
                  </div>
                ) : (
                  /* Campos quando for Definir Saldos Exatos (custom_direct) */
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div>
                        <label className="text-[10px] uppercase font-bold text-gold block mb-1">
                          Novo Saldo Atual (Gastável)
                        </label>
                        <input
                          type="number"
                          min="0"
                          required
                          value={customDirectPts}
                          onChange={(e) => setCustomDirectPts(e.target.value)}
                          className="w-full bg-black/40 border border-gold/40 rounded-xl py-2 px-3 text-gold font-mono font-bold text-sm focus:outline-none focus:border-gold"
                          placeholder="Ex: 0"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] uppercase font-bold text-white/50 block mb-1">
                          Novos Pontos Temporada
                        </label>
                        <input
                          type="number"
                          min="0"
                          required
                          value={customDirectSeasonal}
                          onChange={(e) => setCustomDirectSeasonal(e.target.value)}
                          className="w-full bg-black/40 border border-white/20 rounded-xl py-2 px-3 text-white font-mono font-bold text-sm focus:outline-none focus:border-gold"
                          placeholder="Ex: 0"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] uppercase font-bold text-cyan-400 block mb-1">
                          Novos Pontos Semana (Ranking)
                        </label>
                        <input
                          type="number"
                          min="0"
                          required
                          value={customDirectWeekly}
                          onChange={(e) => setCustomDirectWeekly(e.target.value)}
                          className="w-full bg-black/40 border border-cyan-500/40 rounded-xl py-2 px-3 text-cyan-300 font-mono font-bold text-sm focus:outline-none focus:border-cyan-400"
                          placeholder="Ex: 0"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs uppercase tracking-widest text-white/50 font-bold mb-1.5">Motivo da Alteração Direta</label>
                      <input
                        type="text"
                        required
                        value={addDescription}
                        onChange={(e) => setAddDescription(e.target.value)}
                        className="w-full bg-black/40 border border-white/10 rounded-xl py-2 px-4 text-white focus:outline-none focus:border-gold/50 text-sm"
                        placeholder="Ex: Correção direta de saldos pelo administrador"
                      />
                    </div>
                  </div>
                )}

                {/* Prévia Antes ➔ Depois */}
                {overviewAdjustPreview && (
                  <div className="p-3 rounded-xl bg-black/40 border border-white/10 text-xs flex flex-wrap items-center gap-3">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-white/40">Prévia:</span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-white/60">Saldo:</span>
                      <span className="font-mono text-white/40">{overviewAdjustPreview.curPts}</span>
                      <span className="text-gold font-bold">➔</span>
                      <span className="font-mono font-bold text-gold">{overviewAdjustPreview.resPts} pts</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-white/60">Temporada:</span>
                      <span className="font-mono text-white/40">{overviewAdjustPreview.curSeasonal}</span>
                      <span className="text-white font-bold">➔</span>
                      <span className="font-mono font-bold text-white">{overviewAdjustPreview.resSeasonal} pts</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-white/60">Semana:</span>
                      <span className="font-mono text-white/40">{overviewAdjustPreview.curWeekly}</span>
                      <span className="text-cyan-400 font-bold">➔</span>
                      <span className="font-mono font-bold text-cyan-400">{overviewAdjustPreview.resWeekly} pts</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-white/60">Patente:</span>
                      <span className="text-white/50">{overviewAdjustPreview.oldTier.name}</span>
                      <span className="text-purple-400 font-bold">➔</span>
                      <span className={`font-bold ${overviewAdjustPreview.newTier.colorText}`}>
                        {overviewAdjustPreview.newTier.name} (Nv. {overviewAdjustPreview.newTier.tierLevel})
                      </span>
                    </div>
                  </div>
                )}
                
                <button
                  type="submit"
                  disabled={isAdding}
                  className={`w-full flex justify-center items-center gap-2 font-bold py-3 rounded-xl transition-colors shadow-lg ${
                    pointAction === 'add' && pointScope !== 'custom_direct'
                      ? 'bg-gold text-carbon hover:bg-gold/90 shadow-gold/20' 
                      : 'bg-red-500 text-white hover:bg-red-600 shadow-red-500/20'
                  }`}
                >
                  {isAdding ? (
                    <div className={`w-5 h-5 border-2 ${pointAction === 'add' && pointScope !== 'custom_direct' ? 'border-carbon/20 border-t-carbon' : 'border-white/20 border-t-white'} rounded-full animate-spin`} />
                  ) : (
                    <>
                      {pointScope === 'all_balances' && <RotateCcw className="w-4 h-4" />}
                      {pointScope === 'balance_only' && <Zap className="w-4 h-4" />}
                      {pointScope === 'custom_direct' && <Sliders className="w-4 h-4" />}
                      <span>
                        {pointScope === 'custom_direct'
                          ? 'Salvar Novos Saldos'
                          : (pointScope === 'all_balances'
                              ? (pointAction === 'remove' ? 'Reverter Erro (Estornar Todos os Saldos)' : 'Adicionar em Todos os Saldos')
                              : (pointAction === 'add' ? 'Adicionar ao Saldo Atual' : 'Remover do Saldo Atual'))}
                      </span>
                    </>
                  )}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>

      {/* History */}
      {history.length > 0 && (
        <div className="glass-card p-6">
          <h3 className="text-sm font-bold uppercase tracking-widest text-white/40 mb-4">Histórico de Resgates</h3>
          <div className="space-y-2 max-h-80 overflow-y-auto custom-scrollbar pr-2">
            {history.map(req => (
              <div key={req.id} className="bg-white/5 border border-white/5 rounded-xl p-3 flex justify-between items-center hover:bg-white/10 transition-colors">
                <div>
                  <p className="font-bold text-sm text-white/80">{req.clientName}</p>
                  <p className="text-xs text-white/50">{req.rewardTitle}</p>
                  <div className="flex items-center gap-2 mt-1">
                    <Clock className="w-3 h-3 text-white/30" />
                    <span className="text-[10px] text-white/40">{new Date(req.createdAt).toLocaleString('pt-BR')}</span>
                  </div>
                </div>
                <div className="text-right">
                  {req.status === 'approved' ? (
                    <span className="text-[10px] font-bold text-green-500 bg-green-500/10 px-2 py-1 rounded-md uppercase tracking-wider">Aprovado</span>
                  ) : (
                    <span className="text-[10px] font-bold text-red-500 bg-red-500/10 px-2 py-1 rounded-md uppercase tracking-wider">Recusado</span>
                  )}
                  <p className="text-xs text-gold font-mono mt-1 font-bold">{req.cost} pts</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  )}
    
  {/* Conteúdo da Aba: Clientes Registrados */}
  {activeTab === 'clients' && (
    <div className="glass-card p-6">
      <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 mb-6">
        <div>
          <h3 className="text-sm font-bold uppercase tracking-widest text-gold flex items-center gap-2">
            <Users className="w-4 h-4" /> Clientes Registrados ({clients.length})
          </h3>
          <p className="text-xs text-white/50 mt-0.5">
            Visualize o saldo de cada cliente, audite o histórico completo de pontos ou corrija anomalias de pontuação.
          </p>
        </div>
        <div className="relative max-w-sm w-full">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
            <Search className="h-4 w-4 text-white/40" />
          </div>
          <input
            type="text"
            value={clientListSearchTerm}
            onChange={(e) => setClientListSearchTerm(e.target.value)}
            className="w-full bg-white/5 border border-white/10 rounded-xl py-2 pl-9 pr-4 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-gold/50 transition-colors"
            placeholder="Buscar por nome, @username, WhatsApp ou e-mail..."
          />
        </div>
      </div>
      <div className="overflow-x-auto custom-scrollbar">
        <table className="w-full text-left text-sm text-white/70 min-w-[650px]">
          <thead className="text-xs uppercase bg-white/5 text-white/50 border-b border-white/10">
            <tr>
              <th className="px-4 py-3 rounded-tl-lg font-bold">Cliente</th>
              <th className="px-4 py-3 font-bold">Patente</th>
              <th className="px-4 py-3 font-bold">Contato</th>
              <th className="px-4 py-3 font-bold">Nascimento</th>
              <th className="px-4 py-3 font-bold">Cadastro</th>
              <th className="px-4 py-3 text-right font-bold">Pontos</th>
              <th className="px-4 py-3 text-center rounded-tr-lg font-bold">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {filteredClientList.map(client => {
              const tier = getClientTier(client, tierThresholds);
              return (
              <tr key={client.id} className={`hover:bg-white/5 transition-colors ${(client.points ?? 0) < 0 ? 'bg-red-950/20' : ''}`}>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-black/50 overflow-hidden shrink-0 border border-white/10">
                      {client.avatarUrl || defaultAvatarUrl ? (
                        <img src={client.avatarUrl || defaultAvatarUrl} alt="Avatar" className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-white/20"><Users className="w-4 h-4"/></div>
                      )}
                    </div>
                    <div>
                      <p className="font-bold text-white">{client.firstName ? `${client.firstName} ${client.lastName || ''}` : client.username}</p>
                      {client.firstName && <p className="text-[10px] text-white/40">@{client.username}</p>}
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3">
                  <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold ${tier.bgColor} bg-opacity-20 ${tier.colorText} border border-current border-opacity-30`}>
                    {tier.name} (Nv. {tier.tierLevel})
                  </span>
                </td>
                <td className="px-4 py-3">
                  <p className="font-mono text-xs text-white/90">{client.whatsapp}</p>
                  <p className="text-[10px] text-white/40">{client.email}</p>
                </td>
                <td className="px-4 py-3">
                  <span className="text-xs">
                    {client.dateOfBirth ? new Date(client.dateOfBirth).toLocaleDateString('pt-BR', { timeZone: 'UTC' }) : '-'}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <span className="text-[10px] text-white/40">
                    {client.createdAt ? new Date(client.createdAt).toLocaleDateString('pt-BR') : '-'}
                  </span>
                </td>
                <td className="px-4 py-3 text-right">
                  {(client.points ?? 0) < 0 ? (
                    <span className="inline-flex items-center gap-1 font-bold text-red-400 bg-red-500/15 border border-red-500/30 px-2 py-0.5 rounded-md font-mono text-xs">
                      {client.points} pts
                    </span>
                  ) : (
                    <span className="font-bold text-gold font-mono">{client.points || 0} pts</span>
                  )}
                </td>
                <td className="px-4 py-3 text-center">
                  <div className="flex items-center justify-center gap-1.5">
                    <button
                      onClick={() => {
                        setAuditClient(client);
                        setIsAuditingOpen(true);
                      }}
                      className="text-xs font-bold text-white/70 hover:text-gold bg-white/5 hover:bg-gold/10 border border-white/10 hover:border-gold/30 px-2.5 py-1 rounded-lg transition-all flex items-center gap-1"
                      title="Ver extrato, ajustar saldo ou alterar patente"
                    >
                      <History className="w-3.5 h-3.5 text-gold" />
                      <span>Extrato</span>
                    </button>

                    <button
                      onClick={() => {
                        setAuditClient(client);
                        setIsAuditingOpen(true);
                      }}
                      className="text-xs font-bold text-purple-300 hover:text-purple-200 bg-purple-500/10 hover:bg-purple-500/20 border border-purple-500/20 hover:border-purple-500/40 px-2.5 py-1 rounded-lg transition-all flex items-center gap-1"
                      title="Editar manualmente a patente deste cliente"
                    >
                      <Crown className="w-3.5 h-3.5 text-purple-400" />
                      <span>Patente</span>
                    </button>

                    <button
                      onClick={() => setDependentsClient(client)}
                      className="text-xs font-bold text-cyan-300 hover:text-cyan-200 bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/20 hover:border-cyan-500/40 px-2.5 py-1 rounded-lg transition-all flex items-center gap-1"
                      title="Gerenciar dependentes deste cliente"
                    >
                      <Users className="w-3.5 h-3.5 text-cyan-400" />
                      <span>Dependentes ({client.dependents?.length || 0})</span>
                    </button>

                    {(client.points ?? 0) < 0 && (
                      <button
                        onClick={() => handleFixNegativeBalance(client)}
                        disabled={fixingClientId === client.id}
                        className="text-xs font-bold text-white bg-red-500 hover:bg-red-600 disabled:opacity-50 px-2.5 py-1 rounded-lg transition-all flex items-center gap-1 shadow-md shadow-red-500/20"
                        title="Zerar saldo negativo"
                      >
                        {fixingClientId === client.id ? (
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Check className="w-3.5 h-3.5" />
                        )}
                        <span>Corrigir (0)</span>
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            );
            })}
            {filteredClientList.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-white/40">
                  Nenhum cliente encontrado.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )}

  {/* Modal de Auditoria e Extrato Detalhado do Cliente */}
  {auditClient && (
    <ClientPointsAuditModal
      isOpen={isAuditingOpen}
      onClose={() => {
        setIsAuditingOpen(false);
        setAuditClient(null);
      }}
      client={auditClient}
      onClientUpdated={(updated) => {
        setClients(prev => prev.map(c => c.id === updated.id ? { ...c, ...updated } : c));
      }}
    />
  )}

  {/* Modal de Gestão de Dependentes do Cliente */}
  {dependentsClient && (
    <ManageDependentsModal
      isOpen={!!dependentsClient}
      onClose={() => setDependentsClient(null)}
      client={dependentsClient}
      onClientUpdated={(updated) => {
        setClients(prev => prev.map(c => c.id === updated.id ? { ...c, ...updated } : c));
        if (selectedClient?.id === updated.id) {
          setSelectedClient(updated);
        }
      }}
    />
  )}

  {/* Modal de Edição de Prêmios da Patente */}
  {editingTierForBonus !== null && (
    <EditRankBonusModal
      isOpen={true}
      onClose={() => setEditingTierForBonus(null)}
      tierLevel={editingTierForBonus}
      tierName={getTierName(editingTierForBonus)}
      currentBonuses={currentTierBonuses}
      clientCount={clients.filter(c => {
        const peak = Math.max(
          0,
          c.seasonalPoints ?? 0
        );
        const calculatedTier = getLevelTier(peak, tierThresholds, 1);
        const clientLvl = Math.max(
          c.seasonHighestTierLevel ?? 1,
          c.highestTierLevel ?? 1,
          c.manualTierLevel ?? 1,
          calculatedTier.tierLevel
        );
        return clientLvl >= editingTierForBonus;
      }).length}
      onSave={handleSaveTierBonuses}
    />
  )}

  {/* Modal de Edição de Prêmios do Ranking Semanal (Top 3) */}
  {editingWeeklyPositionForBonus !== null && (
    <EditRankBonusModal
      isOpen={true}
      onClose={() => setEditingWeeklyPositionForBonus(null)}
      tierLevel={editingWeeklyPositionForBonus}
      tierName={`${editingWeeklyPositionForBonus}º Lugar da Semana`}
      currentBonuses={currentWeeklyPositionBonuses}
      mode="weekly"
      onSave={(posLevel, bonuses) => handleSaveWeeklyBonuses(posLevel, bonuses)}
    />
  )}
</div>
  );
}
