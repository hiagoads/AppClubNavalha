import React, { useState, useEffect } from 'react';
import { X, Gamepad2, Save, Plus, Trash2, DollarSign, Sparkles } from 'lucide-react';
import { VipStation, VipConsoleType, VipStationStatus, VipPricingTier } from '../../types';
import { useSettings } from '../../hooks/useSettings';

interface EditStationModalProps {
  isOpen: boolean;
  station: VipStation | null; // null se estiver criando nova
  onClose: () => void;
  onSave: (data: {
    name: string;
    consoleModel: string;
    consoleType: VipConsoleType;
    status?: VipStationStatus;
    notes?: string;
    pricingMode: 'default' | 'custom';
    customHourlyRate?: number;
    customPricingTiers?: VipPricingTier[];
  }) => void;
}

export function EditStationModal({
  isOpen,
  station,
  onClose,
  onSave
}: EditStationModalProps) {
  const { vipHourlyRate } = useSettings();
  const [name, setName] = useState('');
  const [consoleModel, setConsoleModel] = useState('');
  const [consoleType, setConsoleType] = useState<VipConsoleType>('arcade');
  const [status, setStatus] = useState<VipStationStatus>('available');
  const [notes, setNotes] = useState('');
  const [pricingMode, setPricingMode] = useState<'default' | 'custom'>('default');
  const [customHourlyRate, setCustomHourlyRate] = useState<number>(20);
  const [customTiers, setCustomTiers] = useState<VipPricingTier[]>([
    { hours: 1, price: 20 },
    { hours: 3, price: 50 }
  ]);

  useEffect(() => {
    if (station) {
      setName(station.name || '');
      setConsoleModel(station.consoleModel || '');
      setConsoleType(station.consoleType || 'arcade');
      setStatus(station.status || 'available');
      setNotes(station.notes || '');
      setPricingMode(station.pricingMode === 'custom' ? 'custom' : 'default');
      const baseRate = typeof station.customHourlyRate === 'number' ? station.customHourlyRate : 20;
      setCustomHourlyRate(baseRate);
      if (Array.isArray(station.customPricingTiers) && station.customPricingTiers.length > 0) {
        setCustomTiers(station.customPricingTiers);
      } else {
        setCustomTiers([
          { hours: 1, price: baseRate },
          { hours: 3, price: Math.max(baseRate, baseRate * 3 - 10) }
        ]);
      }
    } else {
      setName('');
      setConsoleModel('');
      setConsoleType('arcade');
      setStatus('available');
      setNotes('');
      setPricingMode('default');
      setCustomHourlyRate(20);
      setCustomTiers([
        { hours: 1, price: 20 },
        { hours: 3, price: 50 }
      ]);
    }
  }, [station, isOpen]);

  if (!isOpen) return null;

  const handleAddTier = () => {
    const existingHours = customTiers.map(t => Number(t.hours));
    let nextHour = 2;
    while (existingHours.includes(nextHour)) {
      nextHour++;
    }
    const base1h = customTiers.find(t => Number(t.hours) === 1)?.price ?? customHourlyRate ?? 20;
    setCustomTiers(prev =>
      [...prev, { hours: nextHour, price: nextHour * base1h }].sort((a, b) => a.hours - b.hours)
    );
  };

  const handleUpdateTier = (index: number, field: 'hours' | 'price', value: number) => {
    setCustomTiers(prev => {
      const updated = prev.map((t, i) => (i === index ? { ...t, [field]: Math.max(0, value) } : t));
      const tier1 = updated.find(t => Number(t.hours) === 1);
      if (tier1) {
        setCustomHourlyRate(tier1.price);
      }
      return updated;
    });
  };

  const handleRemoveTier = (index: number) => {
    setCustomTiers(prev => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !consoleModel.trim()) return;

    const cleanedTiers = customTiers
      .filter(t => Number(t.hours) > 0 && typeof t.price === 'number' && !isNaN(t.price))
      .map(t => ({ hours: Number(t.hours), price: Number(t.price) }))
      .sort((a, b) => a.hours - b.hours);

    const tier1 = cleanedTiers.find(t => t.hours === 1);
    const effectiveBaseRate = tier1 ? tier1.price : customHourlyRate;

    onSave({
      name: name.trim(),
      consoleModel: consoleModel.trim(),
      consoleType,
      status,
      notes: notes.trim(),
      pricingMode,
      customHourlyRate: pricingMode === 'custom' ? effectiveBaseRate : undefined,
      customPricingTiers: pricingMode === 'custom' ? cleanedTiers : []
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-carbon border border-white/15 w-full max-w-md rounded-2xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        {/* Topo */}
        <div className="p-5 border-b border-white/10 flex items-center justify-between bg-white/[0.02] shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gold/15 border border-gold/30 flex items-center justify-center text-gold">
              <Gamepad2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                {station ? `Editar • ${station.name}` : 'Nova Estação de Jogo'}
              </h2>
              <p className="text-xs text-white/50">Configure o console e o valor da estação</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-white/40 hover:text-white hover:bg-white/10 rounded-xl transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Formulário */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto custom-scrollbar">
          <div className="space-y-1">
            <label className="text-xs font-bold uppercase tracking-wider text-white/60">
              Nome da Estação
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: Xbox Series S, Estação 1, Cabine KOF"
              className="w-full bg-white/5 border border-white/10 rounded-xl px-3.5 py-2.5 text-white text-sm focus:outline-none focus:border-gold/50"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-bold uppercase tracking-wider text-white/60">
              Modelo do Console / Máquina
            </label>
            <input
              type="text"
              required
              value={consoleModel}
              onChange={(e) => setConsoleModel(e.target.value)}
              placeholder="Ex: Xbox Series S, PlayStation 5, Arcade KOF 2002"
              className="w-full bg-white/5 border border-white/10 rounded-xl px-3.5 py-2.5 text-white text-sm focus:outline-none focus:border-gold/50"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-bold uppercase tracking-wider text-white/60">
              Tipo do Console / Ícone
            </label>
            <select
              value={consoleType}
              onChange={(e) => setConsoleType(e.target.value as VipConsoleType)}
              className="w-full bg-carbon-light border border-white/10 rounded-xl px-3.5 py-2.5 text-white text-sm focus:outline-none focus:border-gold/50"
            >
              <option value="arcade">Fliperama / Arcade (The King of Fighters)</option>
              <option value="ps2">PlayStation 2 (PS2)</option>
              <option value="ps3">PlayStation 3 (PS3)</option>
              <option value="ps4">PlayStation 4 (PS4)</option>
              <option value="ps5">PlayStation 5 (PS5)</option>
              <option value="xbox">Xbox (360 / One / Series S|X)</option>
              <option value="retro">Console Retrô / Multijogos</option>
              <option value="other">Outro Console / Livre</option>
            </select>
          </div>

          {/* Configuração de Preço Individual da Estação */}
          <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-3">
            <div>
              <label className="text-xs font-bold uppercase tracking-wider text-gold flex items-center gap-1.5">
                <DollarSign className="w-3.5 h-3.5" />
                Valor desta Estação
              </label>
              <p className="text-[11px] text-white/50 mt-0.5">
                Use o valor padrão da Sala VIP ou defina preços personalizados por hora/pacote apenas para esta máquina.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPricingMode('default')}
                className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all ${
                  pricingMode === 'default'
                    ? 'bg-white/15 border-white/40 text-white'
                    : 'bg-white/5 border-white/10 text-white/50 hover:text-white'
                }`}
              >
                Padrão (R$ {Number(vipHourlyRate || 15).toFixed(2)}/h)
              </button>
              <button
                type="button"
                onClick={() => setPricingMode('custom')}
                className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all flex items-center justify-center gap-1 ${
                  pricingMode === 'custom'
                    ? 'bg-gold/20 border-gold text-gold shadow-sm'
                    : 'bg-white/5 border-white/10 text-white/50 hover:text-white'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                Personalizado
              </button>
            </div>

            {pricingMode === 'custom' && (
              <div className="pt-2 border-t border-white/10 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-white/70">
                    Tabela de Horas e Valores (Ex: 1h = R$ 20 • 3h = R$ 50)
                  </span>
                </div>

                <div className="space-y-2">
                  {customTiers.map((tier, idx) => (
                    <div key={idx} className="flex items-center gap-2 bg-black/30 p-2 rounded-xl border border-white/10">
                      <div className="flex items-center gap-1.5 flex-1">
                        <input
                          type="number"
                          min="1"
                          max="12"
                          value={tier.hours}
                          onChange={(e) => handleUpdateTier(idx, 'hours', parseInt(e.target.value, 10) || 1)}
                          className="w-14 bg-white/10 border border-white/15 rounded-lg px-2 py-1.5 text-center text-white font-mono text-xs font-bold focus:outline-none focus:border-gold"
                        />
                        <span className="text-xs text-white/60 font-medium">
                          {tier.hours === 1 ? 'hora =' : 'horas ='}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 flex-1">
                        <span className="text-xs text-gold font-bold">R$</span>
                        <input
                          type="number"
                          min="0"
                          step="0.50"
                          value={tier.price}
                          onChange={(e) => handleUpdateTier(idx, 'price', parseFloat(e.target.value) || 0)}
                          className="w-24 bg-gold/10 border border-gold/30 rounded-lg px-2.5 py-1.5 text-gold font-mono text-xs font-bold focus:outline-none focus:border-gold"
                        />
                      </div>

                      {customTiers.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveTier(idx)}
                          className="p-1.5 text-white/40 hover:text-red-400 rounded-lg transition-colors"
                          title="Remover faixa de horário"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleAddTier}
                  className="w-full py-2 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-dashed border-white/20 text-xs font-bold text-gold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Adicionar Opção de Hora / Pacote
                </button>

                <p className="text-[10px] text-white/40 leading-relaxed">
                  Se o cliente escolher uma quantidade de horas sem pacote fixo (ex: 2h quando só há 1h e 3h cadastrados), o sistema multiplica automaticamente pelo valor de 1 hora desta estação. As demais estações continuam com o valor padrão.
                </p>
              </div>
            )}
          </div>

          {station && (
            <div className="space-y-1">
              <label className="text-xs font-bold uppercase tracking-wider text-white/60">
                Status Operacional
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as VipStationStatus)}
                className="w-full bg-carbon-light border border-white/10 rounded-xl px-3.5 py-2.5 text-white text-sm focus:outline-none focus:border-gold/50"
              >
                <option value="available">Disponível para Jogo</option>
                <option value="maintenance">Em Manutenção / Desativado</option>
              </select>
            </div>
          )}

          <div className="space-y-1">
            <label className="text-xs font-bold uppercase tracking-wider text-white/60">
              Notas ou Observações (Opcional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex: 2 controles sem fio, Game Pass incluso"
              className="w-full bg-white/5 border border-white/10 rounded-xl px-3.5 py-2 text-white text-xs focus:outline-none focus:border-gold/50"
            />
          </div>

          <div className="pt-4 border-t border-white/10 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-bold text-white/60 hover:text-white transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="btn-primary flex items-center gap-2 text-xs font-bold py-2.5 px-5"
            >
              <Save className="w-4 h-4" /> {station ? 'Salvar Alterações' : 'Criar Estação'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
