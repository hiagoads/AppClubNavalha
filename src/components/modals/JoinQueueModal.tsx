import React, { useState, useMemo } from 'react';
import { motion } from 'framer-motion';
import { X, User, Phone, CheckCircle2, Scissors, Box, Plus, Minus } from 'lucide-react';
import { Service, ClientDependent } from '../../types';
import { formatPhone, parsePhone, parsePrice, parseServiceString } from '../../utils';

export interface FormData {
  name: string;
  whatsapp: string;
  serviceIds: string[];
  scheduledTime: string;
  dependentId?: string;
  dependentName?: string;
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
}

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
  parentName
}: JoinQueueModalProps) {
  const [activeCategoryTab, setActiveCategoryTab] = useState<'services' | 'products'>('services');

  const getServicePrice = (s: Service) => {
    if (!s) return 0;
    const promo = parsePrice(s.promoPrice);
    const reg = parsePrice(s.price);
    return promo > 0 ? promo : reg;
  };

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
  const { servicesTotal, productsTotal, totalExpectedPrice } = useMemo(() => {
    let sSum = 0;
    let pSum = 0;
    parsedSelected.forEach(ps => {
      const s = services.find(x => x.name.trim().toLowerCase() === ps.name.trim().toLowerCase() || x.id === ps.name);
      if (s) {
        const itemPrice = getServicePrice(s) * ps.quantity;
        if (s.isProduct) {
          pSum += itemPrice;
        } else {
          sSum += itemPrice;
        }
      }
    });
    const isScheduled = formType === 'scheduled';
    const fee = isScheduled ? Number(schedulingFee || 0) : 0;
    return {
      servicesTotal: sSum,
      productsTotal: pSum,
      totalExpectedPrice: sSum + pSum + fee
    };
  }, [parsedSelected, services, formType, schedulingFee]);

  if (!isOpen) return null;

  const isScheduled = formType === 'scheduled';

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
            <h2 className="text-2xl font-display font-bold gold-text-gradient">
              {formType === 'scheduled' ? 'Agendar' : 'Entrar na Fila'}
            </h2>
            <p className="text-white/40 text-sm">Preencha seus dados para entrar.</p>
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
                Quem vai cortar?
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
                  Corte para dependente. O WhatsApp abaixo é usado para avisos ao responsável.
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
              className={`flex-1 py-2.5 rounded-xl border text-sm font-bold transition-all ${formType === 'walk-in' ? 'bg-gold/20 border-gold/50 text-gold' : 'bg-white/5 border-white/10 text-white/40 hover:text-white'}`}
            >
              Presencial
            </button>
            <button
              type="button"
              onClick={() => setFormType('scheduled')}
              className={`flex-1 py-2.5 rounded-xl border text-sm font-bold transition-all ${formType === 'scheduled' ? 'bg-gold/20 border-gold/50 text-gold' : 'bg-white/5 border-white/10 text-white/40 hover:text-white'}`}
            >
              Agendado
            </button>
          </div>

          {formType === 'scheduled' && (
            <div>
              <label className="block text-[10px] uppercase tracking-widest text-white/50 mb-1.5 font-bold text-gold">Horário do Agendamento (R$ {schedulingFee.toFixed(2)} Taxa)</label>
              <input 
                required
                value={formData.scheduledTime}
                onChange={(e) => setFormData({...formData, scheduledTime: e.target.value})}
                type="time" 
                className="w-full bg-gold/10 border border-gold/30 rounded-xl py-2.5 px-4 focus:outline-none focus:border-gold text-sm text-gold font-bold"
              />
              <p className="text-[10px] text-white/40 mt-2">A taxa de agendamento é somada ao valor final dos serviços.</p>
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

          {/* Valor Previsto dos Serviços e Produtos */}
          <div className="bg-white/5 border border-white/10 rounded-2xl p-4 mt-2">
            <div className="flex justify-between items-center">
              <div>
                <span className="text-[10px] uppercase tracking-widest text-white/50 font-bold block">
                  Valor Previsto
                </span>
                <span className="text-xs text-white/50">
                  {parsedSelected.length === 0 
                    ? 'Nenhum item selecionado' 
                    : `${parsedSelected.length} ${parsedSelected.length === 1 ? 'item selecionado' : 'itens selecionados'}`}
                </span>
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

            {parsedSelected.length > 0 && (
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
            className="w-full bg-gold hover:bg-gold-light text-carbon font-bold py-3.5 rounded-xl transition-all shadow-lg shadow-gold/20 flex items-center justify-center gap-2 mt-2"
          >
            <span>{formType === 'scheduled' ? 'Confirmar Agendamento' : 'Confirmar e Entrar'}</span>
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
