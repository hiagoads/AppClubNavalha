export function parsePrice(val: any): number {
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    let cleaned = val.replace(/[^\d.,]/g, '');
    const lastCommaIndex = cleaned.lastIndexOf(',');
    const lastDotIndex = cleaned.lastIndexOf('.');
    const lastSeparatorIndex = Math.max(lastCommaIndex, lastDotIndex);
    
    if (lastSeparatorIndex !== -1) {
       const before = cleaned.substring(0, lastSeparatorIndex).replace(/[.,]/g, '');
       const after = cleaned.substring(lastSeparatorIndex + 1).replace(/[.,]/g, '');
       cleaned = before + '.' + after;
    }
    const parsed = parseFloat(cleaned);
    return isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

export function parseServiceString(serviceStr: string | string[]) {
  if (!serviceStr) return [];
  
  let items: string[] = [];
  if (Array.isArray(serviceStr)) {
    items = serviceStr.map(s => String(s).trim()).filter(Boolean);
  } else {
    items = String(serviceStr).split(',').map(s => s.trim()).filter(Boolean);
  }
  
  return items.map(item => {
    const match = item.match(/^(\d+)x\s*(.*)$/i);
    if (match) {
      return { quantity: parseInt(match[1], 10), name: match[2].trim() };
    }
    return { quantity: 1, name: item };
  });
}

export function stringifyServices(parsed: {quantity: number, name: string}[]) {
  return parsed.map(p => p.quantity > 1 ? `${p.quantity}x ${p.name}` : p.name).join(', ');
}

export function formatTime(totalMinutes: number): string {
  if (!totalMinutes || totalMinutes < 0) return '0 min';
  if (totalMinutes < 60) return `${Math.floor(totalMinutes)} min`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = Math.floor(totalMinutes % 60);
  return mins > 0 ? `${hours}h ${mins}min` : `${hours}h`;
}

export function getDistanceFromLatLonInMeters(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371e3; // Radius of the earth in m
  const dLat = deg2rad(lat2 - lat1);
  const dLon = deg2rad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(deg2rad(lat1)) * Math.cos(deg2rad(lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const d = R * c; // Distance in m
  return d;
}

function deg2rad(deg: number) {
  return deg * (Math.PI / 180);
}

export function formatPhone(val: string): string {
  if (!val) return '';
  const numeric = val.replace(/\D/g, '');
  if (numeric.length === 0) return '';
  if (numeric.length <= 2) return `(${numeric}`;
  if (numeric.length <= 7) return `(${numeric.slice(0, 2)}) ${numeric.slice(2)}`;
  return `(${numeric.slice(0, 2)}) ${numeric.slice(2, 7)}-${numeric.slice(7, 11)}`;
}

export function parsePhone(val: string): string {
  if (!val) return '';
  return val.replace(/\D/g, '').slice(0, 11);
}

/**
 * Remove acentos, converte para minúsculas e remove espaços e caracteres especiais não permitidos.
 * Mantém apenas letras minúsculas (a-z), números (0-9) e underscores opcionais se digitados.
 */
export function sanitizeUsername(val: string): string {
  if (!val || typeof val !== 'string') return '';
  try {
    const withoutAccents = typeof val.normalize === 'function'
      ? val.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      : val;
    return withoutAccents
      .toLowerCase()
      .replace(/\s+/g, '') // remove qualquer espaço
      .replace(/[^a-z0-9_.]/g, ''); // apenas a-z, números e _
  } catch {
    return val.toLowerCase().replace(/\s+/g, '').replace(/[^a-z0-9_.]/g, '');
  }
}

export interface UsernameValidationResult {
  isValid: boolean;
  error?: string;
}

/**
 * Validação rigorosa do nome de usuário:
 * - Apenas letras minúsculas e números (sem acentos nem espaços)
 * - Mínimo de 5 caracteres
 */
export function validateUsername(username: string): UsernameValidationResult {
  if (!username) {
    return { isValid: false, error: 'O nome de usuário é obrigatório.' };
  }

  // Verifica se tem espaços
  if (/\s/.test(username)) {
    return { isValid: false, error: 'O nome de usuário não pode conter espaços.' };
  }

  // Verifica se tem letras maiúsculas
  if (/[A-Z]/.test(username)) {
    return { isValid: false, error: 'Use apenas letras minúsculas.' };
  }

  // Verifica se tem acentos ou caracteres especiais acentuados
  const normalized = username.normalize('NFD');
  if (/[\u0300-\u036f]/.test(normalized)) {
    return { isValid: false, error: 'O nome de usuário não pode conter acentos.' };
  }

  // Verifica comprimento mínimo de 5 caracteres
  if (username.length < 5) {
    return { isValid: false, error: 'O nome de usuário deve ter no mínimo 5 caracteres.' };
  }

  // Deve conter apenas a-z, 0-9 e _
  if (!/^[a-z0-9_.]+$/.test(username)) {
    return { isValid: false, error: 'Apenas letras minúsculas (sem acentos), números e sublinhados são permitidos.' };
  }

  return { isValid: true };
}

import type { VipStation } from './types';

export function getVipStationAvailableHours(station?: VipStation | null): number[] {
  const defaultHours = [1, 2, 3];
  if (!station || station.pricingMode !== 'custom' || !Array.isArray(station.customPricingTiers) || station.customPricingTiers.length === 0) {
    return defaultHours;
  }
  const tierHours = station.customPricingTiers
    .map(t => Number(t.hours))
    .filter(h => !isNaN(h) && h > 0);
  const combined = Array.from(new Set([...defaultHours, ...tierHours])).sort((a, b) => a - b);
  return combined.length > 0 ? combined : defaultHours;
}

export function getVipStationPricing(
  station: VipStation | undefined | null,
  hours: number,
  defaultHourlyRate: number = 15,
  defaultHourlyPointsCost: number = 1500
): {
  cashPrice: number;
  pointsCost: number;
  baseOneHourPrice: number;
  isCustom: boolean;
  isPackagePromo: boolean;
} {
  const hrs = Math.max(1, Number(hours) || 1);
  const defRate = Math.max(0, Number(defaultHourlyRate) || 0);
  const defPts = Math.max(0, Number(defaultHourlyPointsCost) || 0);

  if (!station || station.pricingMode !== 'custom') {
    return {
      cashPrice: hrs * defRate,
      pointsCost: hrs * defPts,
      baseOneHourPrice: defRate,
      isCustom: false,
      isPackagePromo: false
    };
  }

  const tiers = Array.isArray(station.customPricingTiers) ? station.customPricingTiers : [];
  const tier1h = tiers.find(t => Number(t.hours) === 1 && typeof t.price === 'number' && !isNaN(t.price));
  const baseOneHourPrice = tier1h
    ? Number(tier1h.price)
    : typeof station.customHourlyRate === 'number' && !isNaN(station.customHourlyRate)
    ? station.customHourlyRate
    : defRate;

  const exactTier = tiers.find(t => Number(t.hours) === hrs && typeof t.price === 'number' && !isNaN(t.price));
  const cashPrice = exactTier ? Number(exactTier.price) : hrs * baseOneHourPrice;

  const basePts =
    typeof station.customHourlyPointsCost === 'number' && station.customHourlyPointsCost > 0
      ? station.customHourlyPointsCost
      : defPts;
  const pointsCost =
    exactTier && typeof exactTier.pointsCost === 'number' && exactTier.pointsCost > 0
      ? Number(exactTier.pointsCost)
      : hrs * basePts;

  const isPackagePromo = hrs > 1 && cashPrice < hrs * baseOneHourPrice;

  return {
    cashPrice,
    pointsCost,
    baseOneHourPrice,
    isCustom: true,
    isPackagePromo
  };
}

export function formatVipStationPriceSummary(
  station: VipStation | undefined | null,
  defaultHourlyRate: number = 15
): string {
  if (!station || station.pricingMode !== 'custom') {
    return `Padrão (R$ ${Number(defaultHourlyRate || 0).toFixed(2)}/h)`;
  }
  const tiers = Array.isArray(station.customPricingTiers)
    ? [...station.customPricingTiers]
        .filter(t => Number(t.hours) > 0 && typeof t.price === 'number' && !isNaN(t.price))
        .sort((a, b) => Number(a.hours) - Number(b.hours))
    : [];

  if (tiers.length > 0) {
    return tiers
      .map(t => `${t.hours}h = R$ ${Number(t.price).toFixed(2).replace('.00', '')}`)
      .join(' • ');
  }

  const base = typeof station.customHourlyRate === 'number' ? station.customHourlyRate : defaultHourlyRate;
  return `R$ ${Number(base).toFixed(2)}/h`;
}
