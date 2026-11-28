import React, { useState } from 'react';
import { 
  Gamepad2, 
  Plus, 
  Tv, 
  Clock, 
  CheckCircle2, 
  Flame, 
  Wrench, 
  Users, 
  History, 
  Search,
  Sparkles,
  Award,
  CalendarClock,
  Play,
  XCircle,
  DollarSign,
  Coins,
  Scissors
} from 'lucide-react';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useVipRoom } from '../hooks/useVipRoom';
import { useSettings } from '../hooks/useSettings';
import { useQueue } from '../hooks/useQueue';
import { VipStationCard } from './vip/VipStationCard';
import { StartSessionModal } from './vip/StartSessionModal';
import { EditStationModal } from './vip/EditStationModal';
import { PausedGameResolutionModal } from './modals/PausedGameResolutionModal';
import { VipStation, VipConsoleType, VipStationStatus, VipPausedSession, Booking, BookingStatus } from '../types';
import toast from 'react-hot-toast';

export function VipRoomManager() {
  const {
    stations,
    recentHistory,
    pausedSessions,
    loading,
    addStation,
    updateStation,
    deleteStation,
    startSession,
    addTimeToSession,
    endSession,
    resumePausedSession,
    creditPausedSessionToClient,
    discardPausedSession
  } = useVipRoom();

  const {
    schedulingMode,
    vipHourlyRate,
    vipHourlyPointsCost,
    updateSettings
  } = useSettings();

  const { queue } = useQueue();
  const vipScheduledBookings = [...(queue || []).filter(b => b.isVipSchedule)].sort((a, b) => {
    const dateA = a.scheduledDate || '';
    const dateB = b.scheduledDate || '';
    if (dateA !== dateB) return dateA.localeCompare(dateB);
    return (a.scheduledTime || '').localeCompare(b.scheduledTime || '');
  });

  const formatVipBookingDay = (dateStr?: string) => {
    if (!dateStr) return 'Hoje';
    const [y, m, d] = dateStr.split('-').map(Number);
    if (!y || !m || !d) return dateStr;
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const shortDays = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    const jsD = new Date(y, m - 1, d);
    const ddMm = `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
    if (dateStr === todayStr) return `Hoje (${shortDays[jsD.getDay()]} ${ddMm})`;
    return `${shortDays[jsD.getDay()]} (${ddMm})`;
  };

  const [activeFilter, setActiveFilter] = useState<'all' | 'occupied' | 'available' | 'maintenance'>('all');
  const [sessionTargetStation, setSessionTargetStation] = useState<VipStation | null>(null);
  const [editingStation, setEditingStation] = useState<VipStation | null>(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [deletingStation, setDeletingStation] = useState<{ id: string; name: string } | null>(null);
  const [resolvingPausedSession, setResolvingPausedSession] = useState<VipPausedSession | null>(null);

  const handleToggleVipOnlyScheduling = async () => {
    const nextMode = schedulingMode === 'vip_only' ? 'normal' : 'vip_only';
    try {
      await updateSettings({ schedulingMode: nextMode });
      toast.success(
        nextMode === 'vip_only'
          ? 'Horários de agendamento definidos apenas para a Sala VIP!'
          : 'Agendamento voltou ao modo normal (Cortes e Serviços).'
      );
    } catch (err) {
      toast.error('Erro ao alterar modo de agendamento.');
    }
  };

  const handleStartScheduledVipBooking = async (booking: Booking) => {
    const availableList = stations.filter(s => s.status === 'available');
    if (availableList.length === 0) {
      toast.error('Nenhum console livre no momento. Libere uma estação primeiro.');
      return;
    }

    let targetStation = availableList.find(s => s.id === booking.vipStationId);
    if (!targetStation) {
      targetStation = availableList[0];
    }

    const totalMinutes = (booking.vipDurationHours || 1) * 60;
    const bonusTypeUsed =
      booking.vipPaymentMethod === 'vip_bonus'
        ? 'vip_hours'
        : 'manual';

    try {
      await startSession(targetStation.id, {
        clientId: booking.clientId || '',
        clientName: booking.clientName,
        clientWhatsapp: booking.clientWhatsapp,
        totalMinutes,
        bonusTypeUsed,
        hoursToDeduct: booking.vipPaymentMethod === 'vip_bonus' ? (booking.vipDurationHours || 1) : 0
      });

      await updateDoc(doc(db, 'bookings', booking.id), {
        status: BookingStatus.COMPLETED,
        price: booking.expectedPrice ?? 0,
        isPaid: true,
        serviceStartTime: new Date().toISOString()
      });
      toast.success(`Sessão iniciada em ${targetStation.name} para ${booking.clientName}!`);
    } catch (err) {
      console.error('Error completing VIP schedule booking:', err);
    }
  };

  const handleCancelVipBooking = async (bookingId: string) => {
    try {
      await updateDoc(doc(db, 'bookings', bookingId), {
        status: BookingStatus.CANCELLED
      });
      toast.success('Agendamento da Sala VIP removido.');
    } catch (err) {
      toast.error('Erro ao cancelar agendamento.');
    }
  };

  // Métricas
  const totalStations = stations.length;
  const occupiedStations = stations.filter(s => s.status === 'occupied' && s.currentSession).length;
  const availableStations = stations.filter(s => s.status === 'available').length;
  const maintenanceStations = stations.filter(s => s.status === 'maintenance').length;

  const todaySessionsCount = recentHistory.filter(h => {
    if (!h.endedAt) return false;
    const end = new Date(h.endedAt);
    const today = new Date();
    return end.toDateString() === today.toDateString();
  }).length;

  const filteredStations = stations.filter(s => {
    if (activeFilter === 'occupied') return s.status === 'occupied' && s.currentSession;
    if (activeFilter === 'available') return s.status === 'available';
    if (activeFilter === 'maintenance') return s.status === 'maintenance';
    return true;
  });

  const handleToggleMaintenance = (stationId: string, currentStatus: string) => {
    const newStatus: VipStationStatus = currentStatus === 'maintenance' ? 'available' : 'maintenance';
    updateStation(stationId, { 
      status: newStatus,
      currentSession: null 
    });
  };

  const handleDeleteConfirm = () => {
    if (deletingStation) {
      deleteStation(deletingStation.id, deletingStation.name);
      setDeletingStation(null);
    }
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-300">
      {/* Cabeçalho da Seção */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gold/15 border border-gold/30 flex items-center justify-center text-gold shadow-lg shadow-gold/10">
              <Gamepad2 className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-display font-bold tracking-wide text-white flex items-center gap-2">
                Sala VIP & Game Room
              </h1>
              <p className="text-sm text-white/50">
                Gerencie os consoles, fliperamas e o tempo de jogo dos clientes em tempo real.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0 flex-wrap">
          <button
            onClick={handleToggleVipOnlyScheduling}
            className={`flex items-center gap-2 py-2.5 px-4 text-xs font-bold rounded-xl border transition-all ${
              schedulingMode === 'vip_only'
                ? 'bg-gold/20 border-gold text-gold shadow-lg shadow-gold/10'
                : 'bg-white/5 border-white/15 text-white/70 hover:text-white hover:bg-white/10'
            }`}
          >
            <CalendarClock className="w-4 h-4" />
            <span>
              {schedulingMode === 'vip_only'
                ? 'Agendamento: Apenas Sala VIP (Ativo)'
                : 'Deixar Agendamento Apenas p/ Sala VIP'}
            </span>
          </button>

          <button
            onClick={() => setIsAddModalOpen(true)}
            className="btn-primary flex items-center gap-2 py-2.5 px-4 text-xs font-bold rounded-xl shadow-lg shadow-gold/20"
          >
            <Plus className="w-4 h-4" /> Nova Estação / Console
          </button>
        </div>
      </div>

      {/* Banner de Status do Modo de Agendamento Exclusivo Sala VIP */}
      <div className={`rounded-2xl p-4 border flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-all ${
        schedulingMode === 'vip_only'
          ? 'bg-gradient-to-r from-gold/15 via-carbon-light to-gold/5 border-gold/40'
          : 'bg-carbon-light border-white/10'
      }`}>
        <div className="flex items-start sm:items-center gap-3">
          <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
            schedulingMode === 'vip_only'
              ? 'bg-gold text-carbon font-bold'
              : 'bg-white/5 text-white/50'
          }`}>
            {schedulingMode === 'vip_only' ? <Gamepad2 className="w-5 h-5" /> : <Scissors className="w-5 h-5" />}
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-bold text-white">
                {schedulingMode === 'vip_only'
                  ? 'Horários de Agendamento Exclusivos para a Sala VIP'
                  : 'Modo de Agendamento Atual: Normal (Cortes e Serviços)'}
              </h3>
              <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                schedulingMode === 'vip_only'
                  ? 'bg-gold/20 text-gold border border-gold/40'
                  : 'bg-white/10 text-white/50'
              }`}>
                {schedulingMode === 'vip_only' ? 'Exclusivo Sala VIP' : 'Padrão'}
              </span>
            </div>
            <p className="text-xs text-white/60 mt-0.5">
              {schedulingMode === 'vip_only'
                ? `Qualquer cliente pode agendar console pagando R$ ${Number(vipHourlyRate).toFixed(2)}/h, usando ${vipHourlyPointsCost.toLocaleString('pt-BR')} pts/h ou bônus de horas VIP. Cortes funcionam na fila presencial.`
                : 'Ative a chave ao lado se quiser que os horários de agendamento do app fiquem exclusivos para reservas dos consoles da Sala VIP.'}
            </p>
          </div>
        </div>

        <button
          onClick={handleToggleVipOnlyScheduling}
          className={`px-4 py-2 rounded-xl text-xs font-bold shrink-0 transition-all ${
            schedulingMode === 'vip_only'
              ? 'bg-white/10 hover:bg-white/15 text-white border border-white/15'
              : 'bg-gold hover:bg-gold-light text-carbon shadow-md shadow-gold/10'
          }`}
        >
          {schedulingMode === 'vip_only' ? 'Voltar p/ Agendamento Normal' : 'Ativar Apenas Sala VIP'}
        </button>
      </div>

      {/* Seção de Agendamentos da Sala VIP */}
      {vipScheduledBookings.length > 0 && (
        <div className="bg-gradient-to-r from-gold/10 via-carbon-light to-gold/5 border border-gold/30 rounded-2xl p-5 space-y-3.5 shadow-lg shadow-black/40">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/10 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-gold/20 border border-gold/40 flex items-center justify-center text-gold">
                <CalendarClock className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-bold text-sm text-white flex items-center gap-2">
                  Reservas Agendadas para a Sala VIP ({vipScheduledBookings.length})
                </h3>
                <p className="text-xs text-white/50">
                  Clientes que agendaram horário para jogar nos consoles da Sala VIP.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {vipScheduledBookings.map(vb => (
              <div key={vb.id} className="bg-carbon border border-white/10 hover:border-gold/40 p-4 rounded-xl flex flex-col justify-between gap-3 transition-all">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] font-bold text-gold uppercase tracking-wider bg-gold/15 px-2 py-0.5 rounded border border-gold/30">
                        {formatVipBookingDay(vb.scheduledDate)} • {vb.scheduledTime || '-'}
                      </span>
                      {vb.vipPaymentMethod === 'vip_bonus' ? (
                        <span className="text-[10px] font-bold text-emerald-300 bg-emerald-500/15 px-2 py-0.5 rounded border border-emerald-500/30">
                          Bônus VIP
                        </span>
                      ) : vb.vipPaymentMethod === 'points' ? (
                        <span className="text-[10px] font-bold text-purple-300 bg-purple-500/15 px-2 py-0.5 rounded border border-purple-500/30">
                          Pago c/ Pontos ({vb.vipPointsCost || 0} pts)
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold text-amber-300 bg-amber-500/15 px-2 py-0.5 rounded border border-amber-500/30">
                          R$ {Number(vb.expectedPrice || 0).toFixed(2)}
                        </span>
                      )}
                    </div>
                    <h4 className="font-bold text-white text-base mt-1.5 truncate">{vb.clientName}</h4>
                    {vb.clientWhatsapp && <p className="text-xs text-white/50 font-mono">{vb.clientWhatsapp}</p>}
                    <p className="text-xs text-white/70 mt-1">
                      Console: <strong className="text-gold">{vb.vipStationName || 'Qualquer Console'}</strong>
                    </p>
                  </div>
                  <div className="text-right shrink-0 bg-gold/10 border border-gold/20 rounded-xl px-2.5 py-1.5">
                    <span className="text-[9px] font-bold text-gold uppercase block">Duração</span>
                    <span className="text-xl font-mono font-black text-gold">{vb.vipDurationHours || 1}h</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-white/5">
                  <button
                    onClick={() => handleStartScheduledVipBooking(vb)}
                    className="flex-1 btn-primary text-xs py-2 px-3 rounded-lg flex items-center justify-center gap-1.5 font-bold"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    Iniciar no Console
                  </button>
                  <button
                    onClick={() => handleCancelVipBooking(vb.id)}
                    title="Cancelar reserva"
                    className="p-2 bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/20 rounded-lg text-xs transition-colors shrink-0"
                  >
                    <XCircle className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Cards de Métricas / Visão Geral */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-carbon-light border border-white/10 rounded-2xl p-4 flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-white/5 flex items-center justify-center text-white/70">
            <Tv className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-bold text-white/50 uppercase tracking-wider">Total de Máquinas</p>
            <p className="text-2xl font-display font-bold text-white mt-0.5">{totalStations}</p>
          </div>
        </div>

        <div className="bg-carbon-light border border-gold/30 rounded-2xl p-4 flex items-center gap-4 shadow-lg shadow-gold/5">
          <div className="w-12 h-12 rounded-xl bg-gold/15 flex items-center justify-center text-gold">
            <Flame className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-bold text-gold uppercase tracking-wider">Em Partida</p>
            <p className="text-2xl font-display font-bold text-gold mt-0.5">{occupiedStations}</p>
          </div>
        </div>

        <div className="bg-carbon-light border border-emerald-500/30 rounded-2xl p-4 flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-emerald-500/15 flex items-center justify-center text-emerald-400">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-bold text-emerald-400 uppercase tracking-wider">Livres / Prontas</p>
            <p className="text-2xl font-display font-bold text-emerald-400 mt-0.5">{availableStations}</p>
          </div>
        </div>

        <div className="bg-carbon-light border border-white/10 rounded-2xl p-4 flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-white/5 flex items-center justify-center text-white/60">
            <History className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-bold text-white/50 uppercase tracking-wider">Partidas Hoje</p>
            <p className="text-2xl font-display font-bold text-white mt-0.5">{todaySessionsCount}</p>
          </div>
        </div>
      </div>

      {/* Filtros de Visualização */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div className="flex items-center gap-2 overflow-x-auto pb-1 max-w-full">
          <button
            onClick={() => setActiveFilter('all')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
              activeFilter === 'all'
                ? 'bg-gold text-carbon shadow-md shadow-gold/20'
                : 'bg-white/5 text-white/60 hover:text-white hover:bg-white/10'
            }`}
          >
            Todas ({totalStations})
          </button>
          <button
            onClick={() => setActiveFilter('occupied')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
              activeFilter === 'occupied'
                ? 'bg-gold text-carbon shadow-md shadow-gold/20'
                : 'bg-white/5 text-white/60 hover:text-white hover:bg-white/10'
            }`}
          >
            Em Jogo ({occupiedStations})
          </button>
          <button
            onClick={() => setActiveFilter('available')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
              activeFilter === 'available'
                ? 'bg-emerald-500 text-carbon shadow-md shadow-emerald-500/20'
                : 'bg-white/5 text-white/60 hover:text-white hover:bg-white/10'
            }`}
          >
            Disponíveis ({availableStations})
          </button>
          {maintenanceStations > 0 && (
            <button
              onClick={() => setActiveFilter('maintenance')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
                activeFilter === 'maintenance'
                  ? 'bg-amber-400 text-carbon'
                  : 'bg-white/5 text-white/60 hover:text-white hover:bg-white/10'
              }`}
            >
              Manutenção ({maintenanceStations})
            </button>
          )}
        </div>

        <p className="text-xs text-white/40">
          Atualização instantânea em tempo real com o banco de dados.
        </p>
      </div>

      {/* Seção de Jogadores com tempo pausado para corte */}
      {pausedSessions.length > 0 && (
        <div className="bg-gradient-to-r from-amber-500/10 via-carbon-light to-amber-500/5 border border-amber-500/30 rounded-2xl p-5 space-y-3.5 shadow-lg shadow-black/40">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/10 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400">
                <Clock className="w-4 h-4 animate-pulse" />
              </div>
              <div>
                <h3 className="font-bold text-sm text-white flex items-center gap-2">
                  Jogadores com Tempo Pausado ({pausedSessions.length})
                </h3>
                <p className="text-xs text-white/50">
                  O tempo foi pausado automaticamente quando o barbeiro chamou o cliente para o corte, liberando o console para outro jogador.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {pausedSessions.map(ps => (
              <div key={ps.id} className="bg-carbon border border-white/10 hover:border-gold/40 p-4 rounded-xl flex flex-col justify-between gap-3 transition-all">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-bold text-amber-300 uppercase tracking-wider bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                      Pausado para Corte
                    </span>
                    <h4 className="font-bold text-white text-base mt-1">{ps.clientName}</h4>
                    {ps.clientWhatsapp && <p className="text-xs text-white/50">{ps.clientWhatsapp}</p>}
                    <p className="text-xs text-white/60 mt-1">
                      Console original: <span className="text-white font-medium">{ps.stationName}</span>
                    </p>
                  </div>
                  <div className="text-right shrink-0 bg-gold/10 border border-gold/20 rounded-xl px-2.5 py-1.5">
                    <span className="text-[9px] font-bold text-gold uppercase block">Restante</span>
                    <span className="text-xl font-mono font-black text-gold">{ps.remainingMinutes}m</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-white/5">
                  <button
                    onClick={() => setResolvingPausedSession(ps)}
                    className="flex-1 btn-primary text-xs py-2 px-3 rounded-lg flex items-center justify-center gap-1.5 font-bold"
                  >
                    <Gamepad2 className="w-3.5 h-3.5" />
                    Gerenciar Tempo
                  </button>
                  <button
                    onClick={() => creditPausedSessionToClient(ps.id)}
                    title="Guardar tempo na conta do cliente para outro dia"
                    className="p-2 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/20 rounded-lg text-xs transition-colors shrink-0"
                  >
                    Guardar
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Grid de Estações */}
      {loading ? (
        <div className="p-12 text-center text-white/40">
          <div className="w-8 h-8 border-2 border-gold/30 border-t-gold rounded-full animate-spin mx-auto mb-3" />
          <p className="text-sm">Carregando estações da Sala VIP...</p>
        </div>
      ) : filteredStations.length === 0 ? (
        <div className="bg-carbon-light border border-white/10 rounded-2xl p-12 text-center">
          <Gamepad2 className="w-12 h-12 text-white/20 mx-auto mb-3" />
          <p className="text-white/60 font-bold text-base">Nenhuma estação encontrada</p>
          <p className="text-white/40 text-xs mt-1">Crie sua primeira estação ou altere o filtro selecionado.</p>
          <button
            onClick={() => setIsAddModalOpen(true)}
            className="btn-primary text-xs font-bold py-2 px-4 rounded-xl mt-4 inline-flex items-center gap-2"
          >
            <Plus className="w-4 h-4" /> Criar Estação
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredStations.map(station => (
            <VipStationCard
              key={station.id}
              station={station}
              onStartSession={(st) => setSessionTargetStation(st)}
              onAddMinutes={(stId, mins) => addTimeToSession(stId, mins)}
              onEndSession={(stId) => endSession(stId)}
              onEditStation={(st) => setEditingStation(st)}
              onDeleteStation={(stId, name) => setDeletingStation({ id: stId, name })}
              onToggleMaintenance={(stId, curStatus) => handleToggleMaintenance(stId, curStatus)}
            />
          ))}
        </div>
      )}

      {/* Seção de Histórico Recente de Partidas */}
      <div className="bg-carbon-light border border-white/10 rounded-2xl p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-white/10 pb-4">
          <div className="flex items-center gap-2.5">
            <History className="w-5 h-5 text-gold" />
            <h3 className="font-bold text-white text-base">Histórico Recente de Partidas na Sala VIP</h3>
          </div>
          <span className="text-xs text-white/40">{recentHistory.length} registros</span>
        </div>

        {recentHistory.length === 0 ? (
          <div className="py-8 text-center text-white/40 text-xs">
            Nenhuma partida finalizada registrada recentemente.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/5 text-white/40 font-bold uppercase tracking-wider">
                  <th className="py-3 px-3">Jogador</th>
                  <th className="py-3 px-3">Estação / Console</th>
                  <th className="py-3 px-3">Tempo de Jogo</th>
                  <th className="py-3 px-3">Tipo de Acesso</th>
                  <th className="py-3 px-3">Horário de Encerramento</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {recentHistory.map(session => (
                  <tr key={session.id} className="hover:bg-white/[0.02] transition-colors">
                    <td className="py-3 px-3 font-semibold text-white">
                      <div className="flex items-center gap-2">
                        {session.clientAvatar ? (
                          <img src={session.clientAvatar} alt="" className="w-6 h-6 rounded-full object-cover border border-white/10" />
                        ) : (
                          <div className="w-6 h-6 rounded-full bg-white/10 flex items-center justify-center text-[10px] font-bold text-white/60">
                            {session.clientName ? session.clientName.charAt(0).toUpperCase() : 'C'}
                          </div>
                        )}
                        <span>{session.clientName}</span>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-white/70">
                      <span className="font-medium text-white">{session.stationName}</span>
                      <span className="text-white/40 ml-1.5 font-normal">({session.consoleModel})</span>
                    </td>
                    <td className="py-3 px-3 font-mono font-bold text-gold">
                      {session.durationMinutes} min
                    </td>
                    <td className="py-3 px-3">
                      {session.bonusTypeUsed === 'vip_hours' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                          <Award className="w-3 h-3" /> Bônus VIP
                        </span>
                      )}
                      {session.bonusTypeUsed === 'unlimited_vip' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-gold bg-gold/10 px-2 py-0.5 rounded border border-gold/20">
                          <Sparkles className="w-3 h-3" /> VIP Ilimitado
                        </span>
                      )}
                      {session.bonusTypeUsed === 'courtesy' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-400 bg-blue-500/10 px-2 py-0.5 rounded border border-blue-500/20">
                          Cortesia
                        </span>
                      )}
                      {(!session.bonusTypeUsed || session.bonusTypeUsed === 'manual') && (
                        <span className="text-[11px] text-white/50">Avulso</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-white/40">
                      {session.endedAt ? new Date(session.endedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal: Iniciar Partida */}
      <StartSessionModal
        isOpen={!!sessionTargetStation}
        station={sessionTargetStation}
        onClose={() => setSessionTargetStation(null)}
        onConfirm={(stationId, data) => startSession(stationId, data)}
      />

      {/* Modal: Editar Estação Existente */}
      <EditStationModal
        isOpen={!!editingStation}
        station={editingStation}
        onClose={() => setEditingStation(null)}
        onSave={(data) => {
          if (editingStation) {
            updateStation(editingStation.id, data);
          }
        }}
      />

      {/* Modal: Gerenciar Tempo de Jogo Pausado */}
      <PausedGameResolutionModal
        isOpen={!!resolvingPausedSession}
        pausedSession={resolvingPausedSession}
        availableStations={stations.filter(s => s.status === 'available')}
        onClose={() => setResolvingPausedSession(null)}
        onResume={(psId, stId) => resumePausedSession(psId, stId)}
        onCreditToAccount={(psId, hours) => creditPausedSessionToClient(psId, hours)}
        onDiscard={(psId) => discardPausedSession(psId)}
      />

      {/* Modal: Criar Nova Estação */}
      <EditStationModal
        isOpen={isAddModalOpen}
        station={null}
        onClose={() => setIsAddModalOpen(false)}
        onSave={(data) => {
          addStation(data);
        }}
      />

      {/* Diálogo de Confirmação para Excluir Estação */}
      {deletingStation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-carbon border border-white/15 w-full max-w-sm rounded-2xl p-6 shadow-2xl space-y-4">
            <h3 className="font-bold text-white text-base">Excluir Estação?</h3>
            <p className="text-xs text-white/60">
              Tem certeza que deseja remover a <strong className="text-white">{deletingStation.name}</strong>? Esta ação não pode ser desfeita.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                onClick={() => setDeletingStation(null)}
                className="px-4 py-2 text-xs font-bold text-white/60 hover:text-white"
              >
                Cancelar
              </button>
              <button
                onClick={handleDeleteConfirm}
                className="px-4 py-2 text-xs font-bold bg-red-500/20 hover:bg-red-500/30 text-red-300 border border-red-500/30 rounded-xl"
              >
                Excluir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
