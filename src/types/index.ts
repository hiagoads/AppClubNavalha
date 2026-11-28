export enum BookingStatus {
  WAITING = 'waiting',
  CHECKING_IN = 'checking-in', // Notified/Arrived
  IN_SERVICE = 'in-service',
  PAUSED = 'paused',
  COMPLETED = 'completed',
  MISSED = 'missed',
  CANCELLED = 'cancelled'
}

export enum BookingType {
  WALK_IN = 'walk-in',
  SCHEDULED = 'scheduled'
}

export interface Barber {
  id: string;
  name: string;
  photoUrl?: string;
  isActive: boolean;
  specialties: string[];
}

export interface BarberBreak {
  id: string;
  startTime: number; // Start time in milliseconds
  duration: number; // in mins
  barberId?: string; // which barber, defaulting to any/all ('any' or specific ID)
  type?: 'now' | 'after_current' | 'scheduled';
  targetBookingId?: string;
  reason?: string;
  createdAt?: string | number;
}

export interface Service {
  id: string;
  name: string;
  duration: number; // in mins
  price: number;
  promoPrice?: number;
  isActive: boolean;
  imageUrl?: string;
  isProduct?: boolean;
  order?: number;
  createdAt?: string;
}

export interface Booking {
  id: string;
  clientName: string;
  clientWhatsapp: string;
  serviceId: string;
  barberId: string; // 'any' or specific ID
  originalBarberId?: string;
  type: BookingType;
  scheduledTime?: string;
  scheduledDate?: string;
  status: BookingStatus;
  checkInTime?: string;
  createdAt: string;
  serviceStartTime?: string;
  estimatedEndTime?: string;
  delayOffset?: number;
  priority?: number;
  pausedAt?: string;
  totalPausedDuration?: number;
  expectedPrice?: number | null; 
  price?: number | null; // Snapshotted price after completion
  isPaid?: boolean;
  pointsAwarded?: number;
  awardedClientId?: string;
  clientId?: string; // Linked Clube Navalha client account ID
  dependentId?: string; // ID do dependente selecionado para o corte
  dependentName?: string; // Nome do dependente
  awardedToDependentId?: string; // ID do dependente que recebeu os pontos deste corte
  awardedDependentName?: string; // Nome do dependente premiado
  // Notification Flags
  notifiedJoined?: boolean;
  notifiedPos2?: boolean;
  notifiedApproaching?: boolean;
  notifiedTurnArrived?: boolean;
  notifiedLost?: boolean;
  notifiedCompleted?: boolean;
  pushSubscription?: any;
  pausedGameSession?: VipPausedSession | null;
  // VIP Room Scheduling fields
  isVipSchedule?: boolean;
  vipStationId?: string;
  vipStationName?: string;
  vipDurationHours?: number;
  vipPaymentMethod?: 'cash' | 'vip_bonus' | 'points';
  vipPointsCost?: number;
}

export interface ClientStats {
  whatsapp: string;
  name: string;
  totalSpent: number;
  cutsCount: number;
  lastVisit: string;
}

export interface ClientBonus {
  id: string;
  rankKey?: string;
  title: string;
  type: 'unlimited_vip' | 'vip_hours' | 'popsicle' | 'discount_50' | 'points' | 'custom';
  category?: 'weekly_podium' | 'rank_level' | 'special';
  totalHours?: number; // For vip_hours
  usedHours?: number; // For vip_hours
  bonusPoints?: number; // For points rank bonus
  level?: number; // Tier level that awarded this bonus
  isRedeemed?: boolean; // For single-use bonuses
  createdAt: string;
  expiresAt?: string; // Data/hora limite de expiração (ex: 7 dias / próximo fechamento)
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

export interface SeasonPodiumMember {
  position: number;
  username: string;
  avatarUrl?: string;
  points: number;
  reward?: string;
  tierName?: string;
}

export interface PastSeason {
  id: string;
  seasonNumber: number;
  title: string;
  startDate: string;
  endDate: string;
  totalParticipants: number;
  totalSeasonalPoints: number;
  topPodium: SeasonPodiumMember[];
  ranking?: SeasonPodiumMember[];
  createdAt: string;
}

export interface PastWeek {
  id: string;
  weekNumber: number;
  title: string;
  startDate?: string;
  endDate: string;
  closedAt: string;
  totalParticipants: number;
  totalWeeklyPoints: number;
  topPodium: SeasonPodiumMember[];
  ranking?: SeasonPodiumMember[];
  createdAt: string;
}

export interface ClientDependent {
  id: string;
  name: string;
  dateOfBirth?: string;
  points: number;
  weeklyPoints?: number; // Pontos do ranking semanal
  avatarUrl?: string;
  lastPointsUpdate?: string;
  createdAt: string;
}

export interface ClientProfile {
  id: string; // The uid from auth
  username: string;
  firstName?: string;
  lastName?: string;
  dateOfBirth?: string;
  email: string;
  whatsapp: string;
  avatarUrl?: string;
  points: number;
  seasonalPoints?: number;
  weeklyPoints?: number;
  level?: number;
  lifetimePoints?: number;
  seasonHighestPoints?: number;
  highestSeasonalPoints?: number;
  seasonHighestTierLevel?: number;
  highestTierLevel?: number;
  manualTierLevel?: number;
  manualTierOverride?: boolean;
  lastPointsUpdate?: string; // Timestamp de quando os pontos foram atualizados (critério de desempate)
  bonuses?: ClientBonus[];
  dependents?: ClientDependent[]; // Dependentes/filhos vinculados à conta
  createdAt: string;
}

export type VipConsoleType = 'arcade' | 'ps2' | 'ps3' | 'ps4' | 'ps5' | 'xbox' | 'retro' | 'other';
export type VipStationStatus = 'available' | 'occupied' | 'maintenance';

export interface VipActiveSession {
  clientId: string;
  clientName: string;
  clientAvatar?: string;
  clientWhatsapp?: string;
  startTime: string; // ISO string
  endTime: string;   // ISO string
  totalMinutes: number;
  bonusTypeUsed?: 'vip_hours' | 'unlimited_vip' | 'courtesy' | 'manual';
  bonusId?: string;
  startedBy?: string;
}

export interface VipPricingTier {
  hours: number;
  price: number;
  pointsCost?: number;
}

export interface VipStation {
  id: string;
  name: string;
  consoleModel: string;
  consoleType: VipConsoleType;
  status: VipStationStatus;
  order: number;
  currentSession?: VipActiveSession | null;
  notes?: string;
  pricingMode?: 'default' | 'custom';
  customHourlyRate?: number;
  customHourlyPointsCost?: number;
  customPricingTiers?: VipPricingTier[];
  createdAt: string;
  updatedAt?: string;
}

export interface VipSessionHistory {
  id: string;
  stationId: string;
  stationName: string;
  consoleModel: string;
  clientId: string;
  clientName: string;
  clientAvatar?: string;
  clientWhatsapp?: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  bonusTypeUsed?: string;
  endedAt: string;
  endedBy?: string;
}

export interface PointTransaction {
  id: string;
  clientId: string;
  clientName?: string;
  clientAvatar?: string;
  dependentId?: string;
  dependentName?: string;
  points: number;
  type: 'earned' | 'redeem' | 'manual_add' | 'manual_remove' | 'rank_bonus' | 'correction' | 'reverted' | 'tier_override' | 'adjusted';
  scope?: 'balance_only' | 'all_balances' | 'custom_adjustment' | 'custom_direct' | 'weekly_only' | 'seasonal_only';
  description: string;
  balanceAfter?: number;
  weeklyBalanceAfter?: number;
  seasonalBalanceAfter?: number;
  weeklyPointsChange?: number;
  seasonalPointsChange?: number;
  balancePointsChange?: number;
  bookingId?: string;
  createdAt: string;
}

export interface VipPausedSession {
  id: string;
  stationId: string;
  stationName: string;
  consoleModel: string;
  consoleType?: VipConsoleType;
  clientId?: string;
  clientName: string;
  clientWhatsapp?: string;
  clientAvatar?: string;
  remainingMinutes: number;
  remainingMs?: number;
  bonusTypeUsed?: 'vip_hours' | 'unlimited_vip' | 'courtesy' | 'manual';
  bonusId?: string;
  bookingId?: string;
  barberId?: string;
  pausedAt: string; // ISO string
  status: 'paused' | 'resumed' | 'credited' | 'discarded' | 'saved_for_later';
  resumedAt?: string;
  resumedStationId?: string;
  resumedStationName?: string;
  creditedAt?: string;
  creditBonusId?: string;
}

