import React, { useState, useMemo } from 'react';
import { motion } from 'framer-motion';
import { X, User, Phone, CheckCircle2, Scissors, Box, Plus, Minus, Gamepad2, Clock, Award, Coins, DollarSign, Tv, Sparkles, Calendar } from 'lucide-react';
import { Service, ClientDependent, VipStation, ClientProfile } from '../../types';
import { formatPhone, parsePhone, parsePrice, parseServiceString, getVipStationPricing, getVipStationAvailableHours, formatVipStationPriceSummary } from '../../utils';
import { SchedulingMode } from '../../hooks/useSettings';

export interface FormData {
  name: string;
  whatsapp: string;
  serviceIds: string[];
  barberId?: string;
  scheduledTime: string;
  scheduledDate?: string;
  dependentId?: string;
  dependentName?: string;
  vipStationId?: string;
  vipDurationHours?: number;
  vipPaymentMethod?: 'cash' | 'vip_bonus' | 'points';
}

interface JoinQueueModalProps {
  isOpen: boolean;
  onClose: () => void;
  formType: 'walk-in' | 'scheduled';
  setFormType: (type: 'walk-in' | 'scheduled') => void;
  formData: FormData;
  setFormData: React.Dispatch<React.SetStateAction<FormData>>;
  services: Service[];
  onSubmit: (e: React.FormEvent) => void;
  schedulingFee: number;
  dependents?: ClientDependent[];
  parentName?: string;
  schedulingMode?: SchedulingMode;
  vipHourlyRate?: number;
  vipHourlyPointsCost?: number;
  vipStations?: VipStation[];
  availableSlots?: string[];
  clientProfile?: ClientProfile | null;
}

const SHORT_WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const FULL_WEEKDAYS = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado'
];

export function JoinQueueModal({
  isOpen,
  onClose,
  formType,
  setFormType,
  formData,
  setFormData,
  services,
  onSubmit,
  schedulingFee,
  dependents,
  parentName,
  schedulingMode = 'normal',
  vipHourlyRate = 15,
  vipHourlyPointsCost = 1500,
  vipStations = [],
  availableSlots = [],
  clientProfile = null
}: JoinQueueModalProps) {
  const [activeCategoryTab, setActiveCategoryTab] = useState<'services' | 'products'>('services');

  const isScheduled = formType === 'scheduled';
  const isVipOnlySchedule = isScheduled && schedulingMode === 'vip_only';

  // Gera os 7 dias da semana a partir de hoje para o cliente escolher qual dia reservar
  const weekDayOptions = useMemo(() => {
    const base = new Date();
    base.setHours(0, 0, 0, 0);
    return Array.from({ length: 7 }, (_, idx) => {
      const d = new Date(base);
      d.setDate(base.getDate() + idx);
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const dow = d.getDay();
      return {
        dateStr: `${yyyy}-${mm}-${dd}`,
        dayOfWeek: dow,
        shortLabel: SHORT_WEEKDAYS[dow],
        fullLabel: FULL_WEEKDAYS[dow],
        dateFormatted: `${dd}/${mm}`,
        isToday: idx === 0,
        isTomorrow: idx === 1
      };
    });
  }, []);

  const selectedDayOption = useMemo(() => {
    return weekDayOptions.find(d => d.dateStr === formData.scheduledDate) || weekDayOptions[0];
  }, [weekDayOptions, formData.scheduledDate]);

  const getServicePrice = (s: Service) => {
    if (!s) return 0;
    const promo = parsePrice(s.promoPrice);
    const reg = parsePrice(s.price);
    return promo > 0 ? promo : reg;
  };

  // Cálculo de bônus de horas VIP disponíveis na conta do cliente logado
  const { hasUnlimitedVip, availableVipHours } = useMemo(() => {
    if (!clientProfile?.bonuses) return { hasUnlimitedVip: false, availableVipHours: 0 };
    const nowMs = Date.now();
    let unlimited = false;
    let hours = 0;
    clientProfile.bonuses.forEach(b => {
      if (b.expiresAt && new Date(b.expiresAt).getTime() <= nowMs) return;
      if (b.type === 'unlimited_vip' && !b.isRedeemed) {
        unlimited = true;
      } else if (b.type === 'vip_hours') {
        const rem = Math.max(0, (b.totalHours || 0) - (b.usedHours || 0));
        if (rem > 0 && !b.isRedeemed) {
          hours += rem;
        }
      }
    });
    return { hasUnlimitedVip: unlimited, availableVipHours: Math.round(hours * 10) / 10 };
  }, [clientProfile?.bonuses]);

  const vipDuration = formData.vipDurationHours || 1;
  const vipPayment = formData.vipPaymentMethod || 'cash';
  const selectedVipStation = useMemo(() => {
    if (!formData.vipStationId || formData.vipStationId === 'any') return null;
    return vipStations.find(st => st.id === formData.vipStationId) || null;
  }, [formData.vipStationId, vipStations]);

  const stationPricing = useMemo(() => {
    return getVipStationPricing(selectedVipStation, vipDuration, vipHourlyRate, vipHourlyPointsCost);
  }, [selectedVipStation, vipDuration, vipHourlyRate, vipHourlyPointsCost]);

  const availableHoursForStation = useMemo(() => {
    return getVipStationAvailableHours(selectedVipStation);
  }, [selectedVipStation]);

  const canUseVipBonus = hasUnlimitedVip || availableVipHours >= vipDuration;
  const requiredVipPoints = stationPricing.pointsCost;
  const clientPoints = clientProfile?.points || 0;
  const canUsePoints = !!clientProfile && clientPoints >= requiredVipPoints && requiredVipPoints > 0;

  // Separação de Serviços e Produtos respeitando estritamente a ordem configurada pelo administrador
  const sortedServicesList = useMemo(() => {
    return services
      .filter(s => !s.isProduct && s.isActive !== false)
      .sort((a, b) => {
        const orderA = typeof a.order === 'number' ? a.order : 999999;
        const orderB = typeof b.order === 'number' ? b.order : 999999;
        if (orderA !== orderB) return orderA - orderB;
        return a.name.localeCompare(b.name);
      });
  }, [services]);

  const sortedProductsList = useMemo(() => {
    return services
      .filter(s => !!s.isProduct && s.isActive !== false)
      .sort((a, b) => {
        const orderA = typeof a.order === 'number' ? a.order : 999999;
        const orderB = typeof b.order === 'number' ? b.order : 999999;
        if (orderA !== orderB) return orderA - orderB;
        return a.name.localeCompare(b.name);
      });
  }, [services]);

  // Itens atualmente selecionados analisados por quantidade
  const parsedSelected = useMemo(() => {
    return parseServiceString(formData.serviceIds);
  }, [formData.serviceIds]);

  // Contagem de itens selecionados por aba para os badges
  const selectedServicesCount = useMemo(() => {
    return parsedSelected.filter(ps => {
      const s = services.find(x => x.name.trim().toLowerCase() === ps.name.trim().toLowerCase());
      return s && !s.isProduct;
    }).reduce((acc, ps) => acc + ps.quantity, 0);
  }, [parsedSelected, services]);

  const selectedProductsCount = useMemo(() => {
    return parsedSelected.filter(ps => {
      const s = services.find(x => x.name.trim().toLowerCase() === ps.name.trim().toLowerCase());
      return s && !!s.isProduct;
    }).reduce((acc, ps) => acc + ps.quantity, 0);
  }, [parsedSelected, services]);

  // Alterna a seleção de um serviço
  const handleToggleService = (serviceName: string) => {
    setFormData(prev => {
      let parsed = parseServiceString(prev.serviceIds);
      const isSelected = parsed.some(ps => ps.name.trim().toLowerCase() === serviceName.trim().toLowerCase());
      if (isSelected) {
        parsed = parsed.filter(ps => ps.name.trim().toLowerCase() !== serviceName.trim().toLowerCase());
      } else {
        parsed.push({ quantity: 1, name: serviceName });
      }
      return {
        ...prev,
        serviceIds: parsed.map(p => p.quantity > 1 ? `${p.quantity}x ${p.name}` : p.name)
      };
    });
  };

  // Atualiza quantidade de um produto com + e -
  const handleUpdateProductQuantity = (productName: string, delta: number) => {
    setFormData(prev => {
      let parsed = parseServiceString(prev.serviceIds);
      const existing = parsed.find(ps => ps.name.trim().toLowerCase() === productName.trim().toLowerCase());
      if (existing) {
        existing.quantity += delta;
        if (existing.quantity <= 0) {
          parsed = parsed.filter(ps => ps.name.trim().toLowerCase() !== productName.trim().toLowerCase());
        }
      } else if (delta > 0) {
        parsed.push({ quantity: delta, name: productName });
      }
      return {
        ...prev,
        serviceIds: parsed.map(p => p.quantity > 1 ? `${p.quantity}x ${p.name}` : p.name)
      };
    });
  };

  const getProductQuantity = (productName: string) => {
    const item = parsedSelected.find(ps => ps.name.trim().toLowerCase() === productName.trim().toLowerCase());
    return item ? item.quantity : 0;
  };

  // Cálculo detalhado dos valores
  const { servicesTotal, productsTotal, vipCashTotal, totalExpectedPrice } = useMemo(() => {
    let sSum = 0;
    let pSum = 0;
    parsedSelected.forEach(ps => {
      const s = services.find(x => x.name.trim().toLowerCase() === ps.name.trim().toLowerCase() || x.id === ps.name);
      if (s) {
        const itemPrice = getServicePrice(s) * ps.quantity;
        if (s.isProduct) {
          pSum += itemPrice;
        } else if (!isVipOnlySchedule) {
          sSum += itemPrice;
        }
      }
    });
    const fee = isScheduled ? Number(schedulingFee || 0) : 0;
    const vipCash = isVipOnlySchedule
      ? (vipPayment === 'cash' ? stationPricing.cashPrice : 0)
      : 0;
    return {
      servicesTotal: sSum,
      productsTotal: pSum,
      vipCashTotal: vipCash,
      totalExpectedPrice: sSum + pSum + vipCash + fee
    };
  }, [parsedSelected, services, isScheduled, isVipOnlySchedule, schedulingFee, vipPayment, stationPricing.cashPrice]);

  if (!isOpen) return null;

  const activeVipStations = vipStations.filter(st => st.status !== 'maintenance');

  return (
    <motion.div 
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 bg-black/80 flex flex-col justify-end sm:justify-center items-center p-0 sm:p-4"
    >
      <motion.div 
        initial={{ y: 200 }}
        animate={{ y: 0 }}
        exit={{ y: 200 }}
        className="bg-carbon-light flex-shrink-0 w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 border-t sm:border border-white/10 max-h-[85vh] overflow-y-auto overflow-x-hidden"
      >
        <div className="flex justify-between items-start mb-5">
          <div>
            <h2 className="text-2xl font-display font-bold gold-text-gradient flex items-center gap-2">
              {isVipOnlySchedule ? (
                <>
                  <Gamepad2 className="w-6 h-6 text-gold shrink-0" />
                  <span>Agendar Sala VIP</span>
                </>
              ) : formType === 'scheduled' ? (
                'Agendar Horário'
              ) : (
                'Entrar na Fila'
              )}
            </h2>
            <p className="text-white/40 text-sm">
              {isVipOnlySchedule
                ? 'Reserve seu horário nos consoles da Sala VIP.'
                : 'Preencha seus dados para entrar.'}
            </p>
          </div>
          <button 
            onClick={onClose} 
            className="text-white/40 hover:text-white p-2 -mr-2 -mt-2 transition-colors"
            aria-label="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={onSubmit} className="space-y-4">
          {dependents && dependents.length > 0 && (
            <div className="bg-white/5 border border-white/10 rounded-2xl p-3.5 space-y-2">
              <label className="block text-[10px] uppercase tracking-widest text-gold font-bold">
                {isVipOnlySchedule ? 'Quem vai jogar?' : 'Quem vai cortar?'}
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setFormData(prev => ({
                      ...prev,
                      name: parentName || '',
                      dependentId: undefined,
                      dependentName: undefined
                    }));
                  }}
                  className={`flex-1 min-w-[120px] py-2 px-3 rounded-xl border text-xs font-bold transition-all text-left flex items-center justify-between ${
                    !formData.dependentId
                      ? 'bg-gold/20 border-gold/60 text-gold shadow-sm shadow-gold/10'
                      : 'bg-white/5 border-white/10 text-white/50 hover:text-white'
                  }`}
                >
                  <span className="truncate">Para mim {parentName ? `(${parentName})` : ''}</span>
                  {!formData.dependentId && <CheckCircle2 className="w-3.5 h-3.5 text-gold shrink-0 ml-1.5" />}
                </button>
                {dependents.map(dep => {
                  const isSelected = formData.dependentId === dep.id;
                  return (
                    <button
                      key={dep.id}
                      type="button"
                      onClick={() => {
                        setFormData(prev => ({
                          ...prev,
                          name: dep.name,
                          dependentId: dep.id,
                          dependentName: dep.name
                        }));
                      }}
                      className={`flex-1 min-w-[120px] py-2 px-3 rounded-xl border text-xs font-bold transition-all text-left flex items-center justify-between ${
                        isSelected
                          ? 'bg-purple-500/20 border-purple-500/60 text-purple-300 shadow-sm shadow-purple-500/10'
                          : 'bg-white/5 border-white/10 text-white/50 hover:text-white'
                      }`}
                    >
                      <div className="truncate pr-1">
                        <span className="block truncate">{dep.name}</span>
                        <span className="text-[9px] font-mono opacity-60 font-normal">{dep.points || 0} pts</span>
                      </div>
                      {isSelected && <CheckCircle2 className="w-3.5 h-3.5 text-purple-400 shrink-0 ml-1.5" />}
                    </button>
                  );
                })}
              </div>
              {formData.dependentId && (
                <p className="text-[10px] text-purple-300/80 pt-0.5">
                  Reserva para dependente. O WhatsApp abaixo é usado para avisos ao responsável.
                </p>
              )}
            </div>
          )}

          <div>
            <label className="block text-[10px] uppercase tracking-widest text-white/50 mb-1.5 font-bold">
              {formData.dependentId ? 'Nome do Dependente' : 'Nome Completo'}
            </label>
            <div className="relative">
              <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30" />
              <input 
                required
                value={formData.name}
                onChange={(e) => setFormData({...formData, name: e.target.value})}
                type="text" 
                placeholder="Ex: João Silva" 
                className="w-full bg-white/5 border border-white/10 rounded-xl py-2.5 pl-9 pr-4 focus:outline-none focus:border-gold/50 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-[10px] uppercase tracking-widest text-white/50 mb-1.5 font-bold">WhatsApp</label>
            <div className="relative">
              <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30" />
              <input 
                required
                value={formatPhone(formData.whatsapp)}
                onChange={(e) => setFormData({...formData, whatsapp: parsePhone(e.target.value)})}
                type="tel" 
                placeholder="(11) 99999-9999" 
                className="w-full bg-white/5 border border-white/10 rounded-xl py-2.5 pl-9 pr-4 focus:outline-none focus:border-gold/50 text-sm font-mono"
              />
            </div>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setFormType('walk-in')}
              className={`flex-1 py-2.5 px-2 rounded-xl border text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-1.5 ${
                formType === 'walk-in'
                  ? 'bg-gold/20 border-gold/50 text-gold'
                  : 'bg-white/5 border-white/10 text-white/40 hover:text-white'
              }`}
            >
              <Scissors className="w-3.5 h-3.5 shrink-0" />
              <span>{schedulingMode === 'vip_only' ? 'Fila de Corte (Presencial)' : 'Presencial'}</span>
            </button>
            <button
              type="button"
              onClick={() => setFormType('scheduled')}
              className={`flex-1 py-2.5 px-2 rounded-xl border text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-1.5 ${
                formType === 'scheduled'
                  ? 'bg-gold/20 border-gold/50 text-gold'
                  : 'bg-white/5 border-white/10 text-white/40 hover:text-white'
              }`}
            >
              {schedulingMode === 'vip_only' ? (
                <>
                  <Gamepad2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Agendar Sala VIP</span>
                </>
              ) : (
                <span>Agendado</span>
              )}
            </button>
          </div>

          {/* MODO AGENDAMENTO SALA VIP */}
          {isVipOnlySchedule ? (
            <div className="space-y-4">
              <div className="p-3 rounded-xl bg-gold/10 border border-gold/30 flex items-start gap-2.5">
                <Gamepad2 className="w-4 h-4 text-gold shrink-0 mt-0.5" />
                <p className="text-[11px] text-white/80 leading-relaxed">
                  Os horários de agendamento estão dedicados aos <strong className="text-gold">consoles da Sala VIP</strong>. Para cortar o cabelo, utilize a opção <strong className="text-white">Fila de Corte (Presencial)</strong>.
                </p>
              </div>

              {/* Seleção do Dia da Semana */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[10px] uppercase tracking-widest font-bold text-gold flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5" />
                    <span>Escolha o Dia da Semana</span>
                  </label>
                  <span className="text-[10px] text-white/60 font-medium">
                    {selectedDayOption.fullLabel} ({selectedDayOption.dateFormatted})
                  </span>
                </div>
                <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
                  {weekDayOptions.map(dayOpt => {
                    const isSelectedDay = (formData.scheduledDate || weekDayOptions[0].dateStr) === dayOpt.dateStr;
                    return (
                      <button
                        key={dayOpt.dateStr}
                        type="button"
                        onClick={() =>
                          setFormData(prev => ({
                            ...prev,
                            scheduledDate: dayOpt.dateStr,
                            scheduledTime: prev.scheduledDate === dayOpt.dateStr ? prev.scheduledTime : ''
                          }))
                        }
                        className={`py-2 px-1 rounded-xl border text-center transition-all flex flex-col items-center justify-center relative ${
                          isSelectedDay
                            ? 'bg-gold text-carbon border-gold shadow-md shadow-gold/20'
                            : 'bg-white/5 border-white/10 text-white/70 hover:border-gold/40 hover:text-white'
                        }`}
                      >
                        <span className="text-[11px] font-extrabold leading-tight">
                          {dayOpt.shortLabel}
                        </span>
                        <span className={`text-[9px] font-mono mt-0.5 ${isSelectedDay ? 'text-carbon/80 font-bold' : 'text-white/40'}`}>
                          {dayOpt.dateFormatted}
                        </span>
                        {dayOpt.isToday && (
                          <span
                            className={`mt-0.5 text-[7px] uppercase font-black px-1 rounded ${
                              isSelectedDay ? 'bg-carbon/20 text-carbon' : 'bg-gold/20 text-gold'
                            }`}
                          >
                            Hoje
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Seleção de Horário Disponível do Dia Selecionado */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-[10px] uppercase tracking-widest font-bold text-gold">
                    Horários Disponíveis — {selectedDayOption.shortLabel} ({selectedDayOption.dateFormatted}){' '}
                    {Number(schedulingFee) > 0 ? `(+ R$ ${Number(schedulingFee).toFixed(2)} Taxa)` : ''}
                  </label>
                  <span className="text-[10px] text-white/40 font-mono">
                    {availableSlots.length} {availableSlots.length === 1 ? 'horário' : 'horários'}
                  </span>
                </div>
                {availableSlots.length > 0 ? (
                  <div className="grid grid-cols-4 gap-1.5 max-h-36 overflow-y-auto p-1.5 bg-black/30 rounded-xl border border-white/10 custom-scrollbar">
                    {availableSlots.map(slot => {
                      const isSel = formData.scheduledTime === slot;
                      return (
                        <button
                          key={slot}
                          type="button"
                          onClick={() => setFormData(prev => ({ ...prev, scheduledTime: slot }))}
                          className={`py-2 px-1 rounded-lg text-xs font-mono font-bold border transition-all ${
                            isSel
                              ? 'bg-gold text-carbon border-gold shadow-sm'
                              : 'bg-white/5 text-white/70 border-white/10 hover:border-gold/40 hover:text-white'
                          }`}
                        >
                          {slot}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="p-3.5 rounded-xl bg-white/5 border border-white/10 text-center">
                    <p className="text-xs font-bold text-white/70">
                      Nenhum horário disponível para {selectedDayOption.fullLabel} ({selectedDayOption.dateFormatted}).
                    </p>
                    <p className="text-[11px] text-white/40 mt-0.5">
                      Selecione outro dia da semana acima para ver os horários livres.
                    </p>
                  </div>
                )}
              </div>

              {/* Seleção do Console / Estação */}
              <div>
                <label className="block text-[10px] uppercase tracking-widest text-white/50 mb-1.5 font-bold">
                  Escolha o Console / Estação
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setFormData(prev => ({ ...prev, vipStationId: 'any' }))}
                    className={`p-2.5 rounded-xl border text-left transition-all flex items-start gap-2 ${
                      !formData.vipStationId || formData.vipStationId === 'any'
                        ? 'bg-gold/20 border-gold text-gold shadow-sm'
                        : 'bg-white/5 border-white/10 text-white/60 hover:text-white'
                    }`}
                  >
                    <Tv className="w-4 h-4 shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <span className="block text-xs font-bold truncate">Qualquer Console</span>
                      <span className="block text-[10px] opacity-60 truncate">Primeiro livre</span>
                      <span className="block text-[10px] font-mono font-bold text-gold/90 mt-0.5 truncate">
                        R$ {Number(vipHourlyRate).toFixed(2)}/h
                      </span>
                    </div>
                  </button>
                  {activeVipStations.map(st => {
                    const isSel = formData.vipStationId === st.id;
                    const priceSummary = formatVipStationPriceSummary(st, vipHourlyRate);
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setFormData(prev => ({ ...prev, vipStationId: st.id }))}
                        className={`p-2.5 rounded-xl border text-left transition-all flex items-start gap-2 ${
                          isSel
                            ? 'bg-gold/20 border-gold text-gold shadow-sm'
                            : 'bg-white/5 border-white/10 text-white/60 hover:text-white'
                        }`}
                      >
                        <Gamepad2 className="w-4 h-4 shrink-0 mt-0.5" />
                        <div className="min-w-0 flex-1">
                          <span className="block text-xs font-bold truncate">{st.name}</span>
                          <span className="block text-[10px] opacity-60 truncate">{st.consoleModel}</span>
                          <span className={`block text-[10px] font-mono font-bold mt-0.5 truncate ${
                            st.pricingMode === 'custom' ? 'text-gold' : 'opacity-75'
                          }`} title={priceSummary}>
                            {priceSummary}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Duração da Sessão */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-[10px] uppercase tracking-widest text-white/50 font-bold">
                    Tempo de Jogo
                  </label>
                  {selectedVipStation?.pricingMode === 'custom' && (
                    <span className="text-[10px] text-gold font-bold flex items-center gap-1">
                      <Sparkles className="w-3 h-3" /> Tabela exclusiva: {selectedVipStation.name}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {availableHoursForStation.map(hrs => {
                    const isSel = vipDuration === hrs;
                    const hrsPricing = getVipStationPricing(selectedVipStation, hrs, vipHourlyRate, vipHourlyPointsCost);
                    return (
                      <button
                        key={hrs}
                        type="button"
                        onClick={() => {
                          setFormData(prev => {
                            const nextMethod =
                              prev.vipPaymentMethod === 'vip_bonus' && !hasUnlimitedVip && availableVipHours < hrs
                                ? 'cash'
                                : prev.vipPaymentMethod === 'points' && clientPoints < hrsPricing.pointsCost
                                ? 'cash'
                                : prev.vipPaymentMethod || 'cash';
                            return { ...prev, vipDurationHours: hrs, vipPaymentMethod: nextMethod };
                          });
                        }}
                        className={`py-2 px-2 rounded-xl border text-xs font-bold transition-all flex flex-col items-center justify-center relative ${
                          isSel
                            ? 'bg-gold/20 border-gold text-gold shadow-sm'
                            : 'bg-white/5 border-white/10 text-white/60 hover:text-white'
                        }`}
                      >
                        <div className="flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          <span>{hrs} {hrs === 1 ? 'Hora' : 'Horas'}</span>
                        </div>
                        <span className="text-[10px] font-mono font-bold opacity-85 mt-0.5">
                          R$ {hrsPricing.cashPrice.toFixed(2)}
                        </span>
                        {hrsPricing.isPackagePromo && (
                          <span className="text-[8px] uppercase font-extrabold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-1.5 py-0.2 rounded-full mt-0.5">
                            Pacote
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Forma de Acesso / Pagamento */}
              <div>
                <label className="block text-[10px] uppercase tracking-widest text-white/50 mb-1.5 font-bold">
                  Como deseja acessar?
                </label>
                <div className="space-y-2">
                  {/* Opção 1: Pagamento por hora no local */}
                  <button
                    type="button"
                    onClick={() => setFormData(prev => ({ ...prev, vipPaymentMethod: 'cash' }))}
                    className={`w-full p-3 rounded-xl border text-left transition-all flex items-center justify-between gap-2 ${
                      vipPayment === 'cash'
                        ? 'bg-gold/15 border-gold text-white ring-1 ring-gold/40'
                        : 'bg-white/5 border-white/10 text-white/70 hover:bg-white/10'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                        vipPayment === 'cash' ? 'bg-gold text-carbon' : 'bg-white/10 text-white/60'
                      }`}>
                        <DollarSign className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <span className="block text-xs font-bold text-white">Pagar pela Hora no Local</span>
                        <span className="block text-[10px] text-white/50 truncate">
                          {stationPricing.isCustom
                            ? `${selectedVipStation?.name}: ${vipDuration}h por R$ ${stationPricing.cashPrice.toFixed(2)}`
                            : `Valor padrão • R$ ${Number(vipHourlyRate).toFixed(2)} por hora`}
                        </span>
                      </div>
                    </div>
                    <span className="font-mono font-bold text-xs text-gold shrink-0">
                      R$ {stationPricing.cashPrice.toFixed(2)}
                    </span>
                  </button>

                  {/* Opção 2: Usar Pontos do Clube */}
                  <button
                    type="button"
                    disabled={!canUsePoints}
                    onClick={() => {
                      if (canUsePoints) {
                        setFormData(prev => ({ ...prev, vipPaymentMethod: 'points' }));
                      }
                    }}
                    className={`w-full p-3 rounded-xl border text-left transition-all flex items-center justify-between gap-2 ${
                      vipPayment === 'points'
                        ? 'bg-purple-500/20 border-purple-400 text-white ring-1 ring-purple-400/40'
                        : canUsePoints
                        ? 'bg-white/5 border-white/10 text-white/70 hover:bg-white/10'
                        : 'bg-white/[0.02] border-white/5 text-white/30 cursor-not-allowed'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                        vipPayment === 'points' ? 'bg-purple-400 text-carbon' : 'bg-white/10 text-purple-300/60'
                      }`}>
                        <Coins className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <span className="block text-xs font-bold">Usar Pontos do Clube</span>
                        <span className="block text-[10px] opacity-70 truncate">
                          {clientProfile
                            ? `Seu saldo: ${clientPoints.toLocaleString('pt-BR')} pts`
                            : 'Faça login no Clube para usar pontos'}
                        </span>
                      </div>
                    </div>
                    <span className="font-mono font-bold text-xs text-purple-300 shrink-0">
                      {requiredVipPoints.toLocaleString('pt-BR')} pts
                    </span>
                  </button>

                  {/* Opção 3: Usar Bônus de Horas VIP */}
                  <button
                    type="button"
                    disabled={!canUseVipBonus}
                    onClick={() => {
                      if (canUseVipBonus) {
                        setFormData(prev => ({ ...prev, vipPaymentMethod: 'vip_bonus' }));
                      }
                    }}
                    className={`w-full p-3 rounded-xl border text-left transition-all flex items-center justify-between gap-2 ${
                      vipPayment === 'vip_bonus'
                        ? 'bg-emerald-500/20 border-emerald-400 text-white ring-1 ring-emerald-400/40'
                        : canUseVipBonus
                        ? 'bg-white/5 border-white/10 text-white/70 hover:bg-white/10'
                        : 'bg-white/[0.02] border-white/5 text-white/30 cursor-not-allowed'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                        vipPayment === 'vip_bonus' ? 'bg-emerald-400 text-carbon' : 'bg-white/10 text-emerald-300/60'
                      }`}>
                        <Award className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <span className="block text-xs font-bold">Bônus de Horas VIP (Patente / Pódio)</span>
                        <span className="block text-[10px] opacity-70 truncate">
                          {hasUnlimitedVip
                            ? 'Acesso VIP Ilimitado disponível'
                            : clientProfile
                            ? `${availableVipHours}h disponíveis na sua conta`
                            : 'Disponível para clientes com bônus VIP'}
                        </span>
                      </div>
                    </div>
                    <span className="font-mono font-bold text-xs text-emerald-400 shrink-0">
                      GRÁTIS
                    </span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <>
              {formType === 'scheduled' && (
                <div className="space-y-3">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-[10px] uppercase tracking-widest font-bold text-gold flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5" />
                        <span>Escolha o Dia da Semana</span>
                      </label>
                      <span className="text-[10px] text-white/60 font-medium">
                        {selectedDayOption.fullLabel} ({selectedDayOption.dateFormatted})
                      </span>
                    </div>
                    <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
                      {weekDayOptions.map(dayOpt => {
                        const isSelectedDay = (formData.scheduledDate || weekDayOptions[0].dateStr) === dayOpt.dateStr;
                        return (
                          <button
                            key={dayOpt.dateStr}
                            type="button"
                            onClick={() =>
                              setFormData(prev => ({
                                ...prev,
                                scheduledDate: dayOpt.dateStr,
                                scheduledTime: prev.scheduledDate === dayOpt.dateStr ? prev.scheduledTime : ''
                              }))
                            }
                            className={`py-2 px-1 rounded-xl border text-center transition-all flex flex-col items-center justify-center relative ${
                              isSelectedDay
                                ? 'bg-gold text-carbon border-gold shadow-md shadow-gold/20'
                                : 'bg-white/5 border-white/10 text-white/70 hover:border-gold/40 hover:text-white'
                            }`}
                          >
                            <span className="text-[11px] font-extrabold leading-tight">
                              {dayOpt.shortLabel}
                            </span>
                            <span className={`text-[9px] font-mono mt-0.5 ${isSelectedDay ? 'text-carbon/80 font-bold' : 'text-white/40'}`}>
                              {dayOpt.dateFormatted}
                            </span>
                            {dayOpt.isToday && (
                              <span
                                className={`mt-0.5 text-[7px] uppercase font-black px-1 rounded ${
                                  isSelectedDay ? 'bg-carbon/20 text-carbon' : 'bg-gold/20 text-gold'
                                }`}
                              >
                                Hoje
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-[10px] uppercase tracking-widest font-bold text-gold">
                        Horários Disponíveis — {selectedDayOption.shortLabel} ({selectedDayOption.dateFormatted}) (R$ {schedulingFee.toFixed(2)} Taxa)
                      </label>
                      <span className="text-[10px] text-white/40 font-mono">
                        {availableSlots.length} {availableSlots.length === 1 ? 'horário' : 'horários'}
                      </span>
                    </div>
                    {availableSlots.length > 0 ? (
                      <div className="grid grid-cols-4 gap-1.5 max-h-36 overflow-y-auto p-1.5 bg-black/30 rounded-xl border border-white/10 custom-scrollbar">
                        {availableSlots.map(slot => {
                          const isSel = formData.scheduledTime === slot;
                          return (
                            <button
                              key={slot}
                              type="button"
                              onClick={() => setFormData(prev => ({ ...prev, scheduledTime: slot }))}
                              className={`py-2 px-1 rounded-lg text-xs font-mono font-bold border transition-all ${
                                isSel
                                  ? 'bg-gold text-carbon border-gold shadow-sm'
                                  : 'bg-white/5 text-white/70 border-white/10 hover:border-gold/40 hover:text-white'
                              }`}
                            >
                              {slot}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="p-3.5 rounded-xl bg-white/5 border border-white/10 text-center">
                        <p className="text-xs font-bold text-white/70">
                          Nenhum horário disponível para {selectedDayOption.fullLabel} ({selectedDayOption.dateFormatted}).
                        </p>
                        <p className="text-[11px] text-white/40 mt-0.5">
                          Selecione outro dia da semana acima para ver os horários livres.
                        </p>
                      </div>
                    )}
                    <p className="text-[10px] text-white/40 mt-2">A taxa de agendamento é somada ao valor final dos serviços.</p>
                  </div>
                </div>
              )}

              {/* Seletor de Abas Superiores: Serviços vs Produtos */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-[10px] uppercase tracking-widest text-white/50 font-bold">
                    Escolha o que deseja
                  </label>
                  <span className="text-[10px] text-white/40">
                    {selectedServicesCount} serviço(s) • {selectedProductsCount} produto(s)
                  </span>
                </div>

                <div className="flex p-1 bg-black/40 rounded-2xl border border-white/10 mb-3">
                  <button
                    type="button"
                    onClick={() => setActiveCategoryTab('services')}
                    className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs sm:text-sm font-bold transition-all ${
                      activeCategoryTab === 'services'
                        ? 'bg-gold/20 text-gold border border-gold/40 shadow-sm shadow-gold/5'
                        : 'text-white/60 hover:text-white hover:bg-white/5'
                    }`}
                  >
                    <Scissors className="w-3.5 h-3.5" />
                    <span>Serviços</span>
                    {selectedServicesCount > 0 && (
                      <span className="text-[10px] px-1.5 py-0.2 bg-gold text-carbon font-extrabold rounded-full">
                        {selectedServicesCount}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveCategoryTab('products')}
                    className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs sm:text-sm font-bold transition-all ${
                      activeCategoryTab === 'products'
                        ? 'bg-gold/20 text-gold border border-gold/40 shadow-sm shadow-gold/5'
                        : 'text-white/60 hover:text-white hover:bg-white/5'
                    }`}
                  >
                    <Box className="w-3.5 h-3.5" />
                    <span>Produtos</span>
                    {selectedProductsCount > 0 && (
                      <span className="text-[10px] px-1.5 py-0.2 bg-gold text-carbon font-extrabold rounded-full">
                        {selectedProductsCount}
                      </span>
                    )}
                  </button>
                </div>

                {/* Conteúdo da Aba: Serviços */}
                {activeCategoryTab === 'services' ? (
                  <div className="grid grid-cols-2 gap-2 max-h-[28vh] overflow-y-auto pr-1 custom-scrollbar">
                    {sortedServicesList.length === 0 ? (
                      <div className="col-span-2 py-6 text-center text-xs text-white/40 bg-white/5 rounded-xl border border-white/10">
                        Nenhum serviço disponível no momento.
                      </div>
                    ) : (
                      sortedServicesList.map(s => {
                        const isSelected = parsedSelected.some(ps => ps.name.trim().toLowerCase() === s.name.trim().toLowerCase());
                        const regPrice = parsePrice(s.price);
                        const promoPrice = parsePrice(s.promoPrice);
                        const hasPromo = promoPrice > 0 && promoPrice < regPrice;

                        return (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => handleToggleService(s.name)}
                            className={`p-3 rounded-xl border text-left transition-all relative overflow-hidden group ${
                              isSelected 
                                ? 'bg-gold/15 border-gold shadow-md shadow-gold/10 ring-1 ring-gold/40' 
                                : 'bg-white/5 border-white/10 hover:bg-white/10 hover:border-white/20'
                            }`}
                          >
                            <div className="flex justify-between items-start gap-1">
                              <span className={`font-bold text-sm leading-snug ${isSelected ? 'text-gold' : 'text-white'}`}>
                                {s.name}
                              </span>
                              {isSelected && (
                                <CheckCircle2 className="w-4 h-4 text-gold shrink-0 mt-0.5" />
                              )}
                            </div>
                            <div className="mt-1 flex items-baseline gap-1.5">
                              {hasPromo ? (
                                <>
                                  <span className="text-xs font-bold text-gold font-mono">
                                    R$ {promoPrice.toFixed(2)}
                                  </span>
                                  <span className="text-[10px] text-white/40 line-through font-mono">
                                    R$ {regPrice.toFixed(2)}
                                  </span>
                                </>
                              ) : (
                                <span className={`text-xs font-semibold font-mono ${isSelected ? 'text-gold/90' : 'text-white/60'}`}>
                                  R$ {regPrice.toFixed(2)}
                                </span>
                              )}
                              {s.duration > 0 && (
                                <span className="text-[10px] text-white/30 ml-auto">{s.duration} min</span>
                              )}
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                ) : (
                  /* Conteúdo da Aba: Produtos */
                  <div className="grid grid-cols-2 gap-2 max-h-[28vh] overflow-y-auto pr-1 custom-scrollbar">
                    {sortedProductsList.length === 0 ? (
                      <div className="col-span-2 py-6 text-center text-xs text-white/40 bg-white/5 rounded-xl border border-white/10">
                        Nenhum produto cadastrado no momento.
                      </div>
                    ) : (
                      sortedProductsList.map(p => {
                        const quantity = getProductQuantity(p.name);
                        const isSelected = quantity > 0;
                        const regPrice = parsePrice(p.price);
                        const promoPrice = parsePrice(p.promoPrice);
                        const hasPromo = promoPrice > 0 && promoPrice < regPrice;
                        const finalUnitPrice = hasPromo ? promoPrice : regPrice;

                        return (
                          <div
                            key={p.id}
                            className={`p-3 rounded-xl border text-left transition-all relative overflow-hidden flex flex-col justify-between gap-2 ${
                              isSelected 
                                ? 'bg-gold/15 border-gold shadow-md shadow-gold/10 ring-1 ring-gold/40' 
                                : 'bg-white/5 border-white/10 hover:bg-white/10 hover:border-white/20'
                            }`}
                          >
                            <div>
                              <div className="flex justify-between items-start gap-1">
                                <span className={`font-bold text-sm leading-snug ${isSelected ? 'text-gold' : 'text-white'}`}>
                                  {p.name}
                                </span>
                                {isSelected && (
                                  <CheckCircle2 className="w-4 h-4 text-gold shrink-0 mt-0.5" />
                                )}
                              </div>
                              <div className="mt-1 flex items-baseline gap-1.5">
                                {hasPromo ? (
                                  <>
                                    <span className="text-xs font-bold text-gold font-mono">
                                      R$ {promoPrice.toFixed(2)}
                                    </span>
                                    <span className="text-[10px] text-white/40 line-through font-mono">
                                      R$ {regPrice.toFixed(2)}
                                    </span>
                                  </>
                                ) : (
                                  <span className={`text-xs font-semibold font-mono ${isSelected ? 'text-gold/90' : 'text-white/60'}`}>
                                    R$ {regPrice.toFixed(2)}
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Controles de Quantidade (+ e -) */}
                            <div className="pt-1 border-t border-white/10 flex items-center justify-between">
                              {isSelected ? (
                                <div className="w-full flex items-center justify-between gap-1">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleUpdateProductQuantity(p.name, -1);
                                    }}
                                    className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center font-bold text-xs transition-colors shrink-0"
                                    title="Diminuir quantidade"
                                  >
                                    <Minus className="w-3.5 h-3.5" />
                                  </button>
                                  <div className="text-center font-mono font-bold text-xs text-gold">
                                    <span>{quantity}x</span>
                                    <span className="block text-[9px] text-white/50">
                                      R$ {(finalUnitPrice * quantity).toFixed(2)}
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleUpdateProductQuantity(p.name, 1);
                                    }}
                                    className="w-7 h-7 rounded-lg bg-gold hover:bg-gold-light text-carbon flex items-center justify-center font-bold text-xs transition-colors shrink-0"
                                    title="Aumentar quantidade"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleUpdateProductQuantity(p.name, 1)}
                                  className="w-full py-1.5 px-2 rounded-lg bg-white/10 hover:bg-gold/20 hover:text-gold hover:border-gold/30 border border-transparent text-white/70 text-xs font-bold transition-all flex items-center justify-center gap-1"
                                >
                                  <Plus className="w-3 h-3" />
                                  <span>Adicionar</span>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            </>
          )}

          {/* Valor Previsto */}
          <div className="bg-white/5 border border-white/10 rounded-2xl p-4 mt-2">
            <div className="flex justify-between items-center">
              <div>
                <span className="text-[10px] uppercase tracking-widest text-white/50 font-bold block">
                  {isVipOnlySchedule ? 'Resumo da Reserva VIP' : 'Valor Previsto'}
                </span>
                <span className="text-xs text-white/50 block">
                  {isVipOnlySchedule
                    ? `${vipDuration}h de Sala VIP (${
                        vipPayment === 'vip_bonus'
                          ? 'Bônus VIP'
                          : vipPayment === 'points'
                          ? `${requiredVipPoints.toLocaleString('pt-BR')} pts`
                          : `R$ ${vipCashTotal.toFixed(2)}`
                      })`
                    : parsedSelected.length === 0 
                    ? 'Nenhum item selecionado' 
                    : `${parsedSelected.length} ${parsedSelected.length === 1 ? 'item selecionado' : 'itens selecionados'}`}
                </span>
                {isScheduled && (
                  <span className="text-[11px] text-gold font-bold mt-0.5 block">
                    {selectedDayOption.fullLabel} ({selectedDayOption.dateFormatted})
                    {formData.scheduledTime ? ` às ${formData.scheduledTime}` : ' • selecione um horário'}
                  </span>
                )}
              </div>
              <div className="text-right">
                <span className="text-gold font-bold text-2xl font-mono block">
                  R$ {totalExpectedPrice.toFixed(2)}
                </span>
                {isScheduled && Number(schedulingFee) > 0 && (
                  <span className="text-[10px] text-white/40 block">
                    Taxa inclusa: R$ {Number(schedulingFee).toFixed(2)}
                  </span>
                )}
              </div>
            </div>

            {!isVipOnlySchedule && parsedSelected.length > 0 && (
              <div className="mt-3 pt-2.5 border-t border-white/5 space-y-1.5">
                {parsedSelected.map(ps => {
                  const s = services.find(x => x.name.trim().toLowerCase() === ps.name.trim().toLowerCase() || x.id === ps.name);
                  if (!s) return null;
                  const unitPrice = getServicePrice(s);
                  const lineTotal = unitPrice * ps.quantity;
                  return (
                    <div key={ps.name} className="flex justify-between items-center text-xs">
                      <span className="text-white/70 truncate pr-2">
                        • {ps.quantity > 1 ? `${ps.quantity}x ` : ''}{s.name}
                        {s.isProduct && <span className="ml-1 text-[9px] text-white/40 font-mono">(produto)</span>}
                      </span>
                      <span className="font-mono text-white/90 font-medium shrink-0">R$ {lineTotal.toFixed(2)}</span>
                    </div>
                  );
                })}
                {isScheduled && Number(schedulingFee) > 0 && (
                  <div className="flex justify-between items-center text-xs text-gold/80">
                    <span className="truncate pr-2">• Taxa de Agendamento</span>
                    <span className="font-mono font-medium shrink-0">R$ {Number(schedulingFee).toFixed(2)}</span>
                  </div>
                )}
              </div>
            )}
          </div>

          <button 
            type="submit"
            disabled={isScheduled && (!formData.scheduledTime || !availableSlots.includes(formData.scheduledTime))}
            className={`w-full font-bold py-3.5 rounded-xl transition-all flex items-center justify-center gap-2 mt-2 ${
              isScheduled && (!formData.scheduledTime || !availableSlots.includes(formData.scheduledTime))
                ? 'bg-white/10 text-white/40 cursor-not-allowed'
                : 'bg-gold hover:bg-gold-light text-carbon shadow-lg shadow-gold/20'
            }`}
          >
            <span>
              {isVipOnlySchedule
                ? 'Confirmar Reserva na Sala VIP'
                : formType === 'scheduled'
                ? 'Confirmar Agendamento'
                : 'Confirmar e Entrar'}
            </span>
            {totalExpectedPrice > 0 && (
              <span className="bg-carbon/20 px-2.5 py-0.5 rounded-md text-xs font-mono font-bold">
                R$ {totalExpectedPrice.toFixed(2)}
              </span>
            )}
          </button>
        </form>
      </motion.div>
    </motion.div>
  );
}
