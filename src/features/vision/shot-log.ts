import { create } from 'zustand';

import type { ShotEvent } from './engine';

// Bir oyun boyunca motorun şut olayları (deneysel kamera motoru): oyun ekranı doldurur, sağ paneldeki ortalamalar
// ve sonuç ekranındaki "Şut analizi" buradan okunur. Yalnızca bellekte; yeni oyun başlayınca sıfırlanır.

type ShotLog = {
  events: ShotEvent[];
  add: (e: ShotEvent) => void;
  reset: () => void;
};

export const useShotLog = create<ShotLog>((set) => ({
  events: [],
  add: (e) => set((s) => ({ events: [...s.events, e] })),
  reset: () => set({ events: [] }),
}));
