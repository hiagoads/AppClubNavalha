import React, { useState, useMemo } from 'react';
import { X, Scissors, Box, Plus, Minus } from 'lucide-react';
import { Service } from '../../types';
import { parsePrice, parseServiceString, stringifyServices } from '../../utils';

interface EditingServicesState {
  id: string;
  serviceId: string;
  expectedPrice: number | string;
}

interface EditServicesModalProps {
  booking: EditingServicesState | null;
  setBooking: React.Dispatch<React.SetStateAction<EditingServicesState | null>>;
  services: Service[];
  onSubmit: (e: React.FormEvent) => void;
}

export function EditServicesModal({
  booking,
  setBooking,
  services,
  onSubmit
}: EditServicesModalProps) {
  const [activeCategoryTab, setActiveCategoryTab] = useState<'services' | 'products'>('services');

  const getServicePrice = (s: Service) => {
    if (!s) return 0;
    const promo = parsePrice(s.promoPrice);
    const reg = parsePrice(s.price);
    return promo > 0 ? promo : reg;
  };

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

  const parsedItems = useMemo(() => {
    return parseServiceString(booking?.serviceId || '');
  }, [booking?.serviceId]);

  const selectedServicesCount = useMemo(() => {
    return parsedItems.filter(ps => {
      const s = services.find(x => x.name.trim().toLowerCase() === ps.name.trim().toLowerCase());
      return s && !s.isProduct;
    }).reduce((acc, ps) => acc + ps.quantity, 0);
  }, [parsedItems, services]);

  const selectedProductsCount = useMemo(() => {
    return parsedItems.filter(ps => {
      const s = services.find(x => x.name.trim().toLowerCase() === ps.name.trim().toLowerCase());
      return s && !!s.isProduct;
    }).reduce((acc, ps) => acc + ps.quantity, 0);
  }, [parsedItems, services]);

  const recalculatePrice = (parsed: { quantity: number; name: string }[]) => {
    let newPrice = 0;
    parsed.forEach(ps => {
      const srv = services.find(x => x.name.trim().toLowerCase() === ps.name.trim().toLowerCase() || x.id === ps.name);
      if (srv) {
        newPrice += getServicePrice(srv) * ps.quantity;
      }
    });
    return newPrice;
  };

  const handleToggleService = (serviceName: string) => {
    setBooking(prev => {
      if (!prev) return prev;
      let parsed = parseServiceString(prev.serviceId);
      const isSelected = parsed.some(p => p.name.trim().toLowerCase() === serviceName.trim().toLowerCase());
      if (isSelected) {
        parsed = parsed.filter(p => p.name.trim().toLowerCase() !== serviceName.trim().toLowerCase());
      } else {
        parsed.push({ quantity: 1, name: serviceName });
      }
      return { 
        ...prev, 
        serviceId: stringifyServices(parsed), 
        expectedPrice: recalculatePrice(parsed) 
      };
    });
  };

  const handleUpdateProductQuantity = (productName: string, delta: number) => {
    setBooking(prev => {
      if (!prev) return prev;
      let parsed = parseServiceString(prev.serviceId);
      const existing = parsed.find(p => p.name.trim().toLowerCase() === productName.trim().toLowerCase());
      if (existing) {
        existing.quantity += delta;
        if (existing.quantity <= 0) {
          parsed = parsed.filter(p => p.name.trim().toLowerCase() !== productName.trim().toLowerCase());
        }
      } else if (delta > 0) {
        parsed.push({ quantity: delta, name: productName });
      }
      return { 
        ...prev, 
        serviceId: stringifyServices(parsed), 
        expectedPrice: recalculatePrice(parsed) 
      };
    });
  };

  const getProductQuantity = (productName: string) => {
    const item = parsedItems.find(p => p.name.trim().toLowerCase() === productName.trim().toLowerCase());
    return item ? item.quantity : 0;
  };

  if (!booking) return null;

  return (
    <div className="fixed inset-0 bg-carbon/80 backdrop-blur-sm z-50 flex p-4 pb-20 overflow-y-auto">
      <div className="m-auto bg-carbon-light border border-white/10 rounded-2xl p-6 w-full max-w-md shadow-2xl relative">
        <button 
          onClick={() => setBooking(null)}
          className="absolute top-4 right-4 text-white/40 hover:text-white"
        >
          <X className="w-5 h-5" />
        </button>
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-xl bg-gold/10 flex items-center justify-center text-gold">
            <Scissors className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xl font-display font-bold">Editar Serviços e Produtos</h2>
            <p className="text-xs text-white/40">Altere os itens e ajuste o valor total do atendimento</p>
          </div>
        </div>

        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs uppercase tracking-widest text-white/50 font-bold">Itens Selecionados</label>
              <span className="text-[10px] text-white/40">
                {selectedServicesCount} serviço(s) • {selectedProductsCount} produto(s)
              </span>
            </div>

            {/* Abas Superiores */}
            <div className="flex p-1 bg-black/40 rounded-xl border border-white/10 mb-2">
              <button
                type="button"
                onClick={() => setActiveCategoryTab('services')}
                className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs sm:text-sm font-bold transition-all ${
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
                className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs sm:text-sm font-bold transition-all ${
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

            {/* Conteúdo da Aba */}
            {activeCategoryTab === 'services' ? (
              <div className="flex flex-wrap gap-2 max-h-48 overflow-y-auto p-2 bg-black/20 rounded-lg border border-white/10 custom-scrollbar">
                {sortedServicesList.length === 0 ? (
                  <div className="w-full py-4 text-center text-xs text-white/40">Nenhum serviço disponível.</div>
                ) : (
                  sortedServicesList.map(s => {
                    const isSelected = parsedItems.some(ps => ps.name.trim().toLowerCase() === s.name.trim().toLowerCase());
                    const price = getServicePrice(s);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => handleToggleService(s.name)}
                        className={`px-3 py-2 rounded-xl text-xs sm:text-sm border font-medium transition-colors flex items-center gap-2 ${
                          isSelected 
                            ? 'bg-gold/20 border-gold/50 text-gold shadow-sm shadow-gold/10' 
                            : 'bg-white/5 border-white/10 text-white/60 hover:text-white hover:bg-white/10'
                        }`}
                      >
                        {isSelected && <div className="w-1.5 h-1.5 rounded-full bg-gold"></div>}
                        <span>{s.name}</span>
                        <span className="text-xs font-mono text-white/50">R$ {price.toFixed(2)}</span>
                      </button>
                    );
                  })
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto p-2 bg-black/20 rounded-lg border border-white/10 custom-scrollbar">
                {sortedProductsList.length === 0 ? (
                  <div className="col-span-full py-4 text-center text-xs text-white/40">Nenhum produto cadastrado.</div>
                ) : (
                  sortedProductsList.map(p => {
                    const quantity = getProductQuantity(p.name);
                    const isSelected = quantity > 0;
                    const price = getServicePrice(p);

                    return (
                      <div
                        key={p.id}
                        className={`p-2.5 rounded-xl border transition-all flex items-center justify-between gap-2 ${
                          isSelected 
                            ? 'bg-gold/15 border-gold shadow-sm shadow-gold/10' 
                            : 'bg-white/5 border-white/10 hover:bg-white/10'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <p className={`font-bold text-xs truncate ${isSelected ? 'text-gold' : 'text-white'}`}>
                            {p.name}
                          </p>
                          <p className="text-[10px] text-white/50 font-mono">
                            R$ {price.toFixed(2)} un.
                          </p>
                        </div>

                        {isSelected ? (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleUpdateProductQuantity(p.name, -1)}
                              className="w-6 h-6 rounded-md bg-white/10 hover:bg-white/20 text-white flex items-center justify-center font-bold text-xs transition-colors"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="w-5 text-center text-xs font-bold font-mono text-gold">
                              {quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleUpdateProductQuantity(p.name, 1)}
                              className="w-6 h-6 rounded-md bg-gold hover:bg-gold-light text-carbon flex items-center justify-center font-bold text-xs transition-colors"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleUpdateProductQuantity(p.name, 1)}
                            className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-gold/20 hover:text-gold text-white/70 text-[11px] font-bold transition-all flex items-center gap-1 shrink-0"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Adicionar</span>
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>

          <div>
            <label className="text-xs uppercase tracking-widest text-white/50 font-bold mt-2 block">
              Valor Total do Atendimento (R$)
            </label>
            <input
              type="number"
              step="0.01"
              value={booking.expectedPrice}
              onChange={(e) => {
                setBooking(prev => prev ? { ...prev, expectedPrice: e.target.value } : prev);
              }}
              placeholder="Valor total"
              className="w-full bg-carbon border border-white/10 rounded-lg p-3 text-sm text-white focus:border-gold outline-none transition-colors mb-2 font-mono"
            />
          </div>

          {parsedItems.length > 0 && (
            <div className="bg-white/5 border border-white/10 rounded-xl p-3 space-y-1">
              <span className="text-[10px] uppercase tracking-widest text-white/50 font-bold block mb-1">
                Resumo dos Itens
              </span>
              {parsedItems.map(ps => {
                const s = services.find(x => x.name.trim().toLowerCase() === ps.name.trim().toLowerCase() || x.id === ps.name);
                const unitPrice = s ? getServicePrice(s) : 0;
                return (
                  <div key={ps.name} className="flex justify-between items-center text-xs">
                    <span className="text-white/70 truncate pr-2">
                      • {ps.quantity > 1 ? `${ps.quantity}x ` : ''}{ps.name}
                      {s?.isProduct && <span className="ml-1 text-[9px] text-white/40 font-mono">(produto)</span>}
                    </span>
                    <span className="font-mono text-white/90 font-medium shrink-0">
                      R$ {(unitPrice * ps.quantity).toFixed(2)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          <div className="pt-2 flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setBooking(null)}
              className="px-6 py-3 rounded-lg font-bold text-white/40 hover:text-white transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="bg-gold text-carbon px-6 py-3 rounded-lg font-bold hover:bg-gold-dark transition-colors flex items-center gap-2"
            >
              Salvar Alterações
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
