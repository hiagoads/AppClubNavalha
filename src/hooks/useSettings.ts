import { useState, useEffect } from 'react';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';

export type SchedulingMode = 'normal' | 'vip_only';

export function useSettings() {
  const [isOpen, setIsOpen] = useState(true);
  const [schedulingFee, setSchedulingFee] = useState<number>(0);
  const [scheduleHours, setScheduleHours] = useState<any>({});
  const [schedulingMode, setSchedulingMode] = useState<SchedulingMode>('normal');
  const [vipHourlyRate, setVipHourlyRate] = useState<number>(15);
  const [vipHourlyPointsCost, setVipHourlyPointsCost] = useState<number>(1500);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'settings', 'general'), (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        setIsOpen(data.isOpen ?? true);
        setSchedulingFee(data.schedulingFee ?? 0);
        setScheduleHours(data.scheduleHours ?? {});
        setSchedulingMode(data.schedulingMode === 'vip_only' ? 'vip_only' : 'normal');
        setVipHourlyRate(typeof data.vipHourlyRate === 'number' ? data.vipHourlyRate : 15);
        setVipHourlyPointsCost(typeof data.vipHourlyPointsCost === 'number' ? data.vipHourlyPointsCost : 1500);
      } else {
        // Init if doesn't exist
        setDoc(doc(db, 'settings', 'general'), {
          isOpen: true,
          schedulingFee: 0,
          scheduleHours: {},
          schedulingMode: 'normal',
          vipHourlyRate: 15,
          vipHourlyPointsCost: 1500
        }, { merge: true }).catch(() => {
          console.warn("Could not write initial settings, using defaults.");
        });
        setIsOpen(true);
        setSchedulingFee(0);
        setScheduleHours({});
        setSchedulingMode('normal');
        setVipHourlyRate(15);
        setVipHourlyPointsCost(1500);
      }
      setLoading(false);
    }, (err) => { if(err.code !== "permission-denied") console.error(err); setLoading(false); });

    return () => unsub();
  }, []);

  const toggleOpenStatus = async (currentStatus: boolean) => {
    try {
      await setDoc(doc(db, 'settings', 'general'), { isOpen: !currentStatus }, { merge: true });
    } catch (err) {
      if (err.code !== "permission-denied") console.error("Error toggling shop status", err);
    }
  };

  const updateSettings = async (updates: Partial<{
    schedulingFee: number;
    scheduleHours: any;
    schedulingMode: SchedulingMode;
    vipHourlyRate: number;
    vipHourlyPointsCost: number;
  }>) => {
    try {
      await setDoc(doc(db, 'settings', 'general'), updates, { merge: true });
    } catch (err) {
      if (err.code !== "permission-denied") console.error("Error updating settings", err);
      throw err;
    }
  };

  return { 
    isOpen,
    schedulingFee,
    scheduleHours,
    schedulingMode,
    vipHourlyRate,
    vipHourlyPointsCost,
    loading, 
    toggleOpenStatus,
    updateSettings 
  };
}
