import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';

import type { IconName } from '@/components/icon/icon';
import { MIDS, THREES, zoneLabel } from '@/data/zones';
import { useSession } from '@/features/auth/session-store';

// İdman oyunları: oyuncu kendi rekoruyla yarışır, online yarış yok. Sonuçlar sunucuya ve sıralamaya gitmez;
// rekor yalnızca bu cihazda, kullanıcıya özel saklanır.
//
// Üç tür:
// - progress: noktalar sırayla; basket atınca sonraki noktaya geçilir, ıskada aynı yerden tekrar. Rekor: en kısa süre.
// - fixed:    her noktadan sabit sayıda şut. Rekor: en çok basket (eşitlikte kısa süre).
// - timed:    süre dolana kadar her yerden şut. Rekor: en çok basket (eşitlikte az şut).

export type DrillKind = 'progress' | 'fixed' | 'timed';

/** Oyuncunun durduğu yer. `level` 0 (potaya yakın) – 1 (uzak): yalnızca sahte motorun isabet olasılığı için. */
export type DrillSpot = { label: string; level: number; hint?: string };

export type Drill = {
  id: string;
  title: string;
  icon: IconName;
  kind: DrillKind;
  body: string;
  rules: string[];
  spots: DrillSpot[];
  /** fixed: her noktadan şut sayısı. */
  shotsPerSpot?: number;
  /** timed: süre (sn). */
  durationSec?: number;
  /** Oyun ekranındaki merdiven: kutu etiketleri ve n. noktanın hangi kutu olduğu. Yoksa her nokta bir kutu. */
  ladder?: { cells: string[]; cellOf: (spotIndex: number) => number };
};

// --- Tanımlar ---

const STEPS = 9;
const stepBackSpots: DrillSpot[] = Array.from({ length: STEPS * 2 + 1 }, (_, i) => {
  const pos = i <= STEPS ? i : STEPS * 2 - i;
  const last = i === STEPS * 2;
  return {
    label: pos === 0 ? 'Turnike' : `${pos}. adım`,
    level: pos / STEPS,
    hint: last ? 'Son basket' : i < STEPS ? 'Basket atınca bir adım geri' : 'Basket atınca bir adım öne',
  };
});

// Yıldız: 5 nokta, soldan sağa; her noktada önce orta mesafe (iç köşe), sonra üçlük (dış köşe).
const starSpots: DrillSpot[] = MIDS.flatMap((mid, i) => [
  { label: zoneLabel(mid), level: 0.55 },
  { label: zoneLabel(THREES[i]!), level: 0.9 },
]);

const worldSpots: DrillSpot[] = THREES.map((z, i) => ({
  label: zoneLabel(z),
  level: 0.9,
  hint: i === THREES.length - 1 ? 'Son nokta' : 'Basket atınca sonraki nokta',
}));

export const DRILLS: Drill[] = [
  {
    id: 'yildiz',
    title: 'Yıldız oyunu',
    icon: 'star',
    kind: 'fixed',
    shotsPerSpot: 2,
    body: 'Yıldızın 10 köşesinde dolaş: 5 noktada soldan sağa, her noktada önce orta mesafeden, sonra üçlükten şut at.',
    rules: ['Her noktadan 2 şut: toplam 20 şut.', 'Kaç basket attığın sayılır.', 'En çok basketi atıp kendi rekorunu geç; eşitlikte kısa süre kazanır.'],
    spots: starSpots,
  },
  {
    id: 'step-back',
    title: 'Bir adım geri',
    icon: 'step-back',
    kind: 'progress',
    body: 'Turnikeden başla. Her basketten sonra bir adım geri git. Üçlük çizgisine varınca bu kez her basketten sonra bir adım öne gel ve turnikeye dön.',
    rules: ['9 adım geri, 9 adım öne: toplam 19 basket.', 'Iskalarsan aynı yerden tekrar dene.', 'Süren ve şut sayın kaydedilir. Kendi rekorunu geçmeye çalış.'],
    spots: stepBackSpots,
    ladder: {
      cells: ['T', ...Array.from({ length: STEPS }, (_, i) => String(i + 1))],
      cellOf: (i) => (i <= STEPS ? i : STEPS * 2 - i),
    },
  },
  {
    id: 'dunya-turu',
    title: 'Dünya turu',
    icon: 'globe',
    kind: 'progress',
    body: 'Sol köşeden sağ köşeye 5 üçlük noktasında dolaş. Bir noktadan basket atmadan sonrakine geçme.',
    rules: ['5 nokta, soldan sağa: sol köşe, sol kanat, tepe, sağ kanat, sağ köşe.', 'Iskalarsan aynı yerden tekrar dene.', 'Turu en kısa sürede bitirip kendi rekorunu geç.'],
    spots: worldSpots,
  },
  {
    id: '60-saniye',
    title: '60 saniye',
    icon: 'timer',
    kind: 'timed',
    durationSec: 60,
    body: '60 saniyede olabildiğince çok basket at. Her yerden şut atabilirsin.',
    rules: ['Süre ilk şutla değil, geri sayım bitince başlar.', 'Atılan her basket sayılır.', 'En çok basketi atıp kendi rekorunu geç; eşitlikte az şut kazanır.'],
    spots: [{ label: 'Her yerden', level: 0.5 }],
  },
];

export function findDrill(id?: string) {
  return DRILLS.find((d) => d.id === id);
}

/** fixed oyunda toplam şut; progress oyunda bitirmek için gereken basket. */
export function drillTarget(d: Drill) {
  return d.kind === 'fixed' ? d.spots.length * (d.shotsPerSpot ?? 1) : d.spots.length;
}

// --- Oyun (sahte motor) ---
// MOCK: gerçek basket/ıska olayları görüntü işleme motorundan gelecek (docs/06). Yakında isabet yüksek, uzakta düşük.

export type DrillPhase = 'countdown' | 'playing' | 'paused' | 'finished';
export type DrillShot = { made: boolean; id: number } | null;

const COUNTDOWN = 5;
const SHOT_EVERY_MS = 1600;
const makeChance = (level: number) => 0.85 - level * 0.45;

/** external: şutlar görüntü işlemeden `shot(made)` ile gelir (test derlemesi); yoksa sahte zamanlayıcı. */
export function useDrillGame(d: Drill, opts: { external?: boolean } = {}) {
  const [phase, setPhase] = useState<DrillPhase>('countdown');
  const [countdown, setCountdown] = useState(COUNTDOWN);
  const [made, setMade] = useState(0);
  const [shots, setShots] = useState(0);
  const [lastShot, setLastShot] = useState<DrillShot>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  // Oynanan süre: duraklatmada durur.
  const clock = useRef({ startedAt: 0, banked: 0 });
  const now = () => clock.current.banked + Date.now() - clock.current.startedAt;
  const limitMs = (d.durationSec ?? 0) * 1000;

  // Hangi noktada: progress → atılan basket sayısı; fixed → atılan şut / nokta başı şut; timed → tek nokta.
  const spotIndex =
    d.kind === 'progress' ? Math.min(made, d.spots.length - 1) : d.kind === 'fixed' ? Math.min(Math.floor(shots / (d.shotsPerSpot ?? 1)), d.spots.length - 1) : 0;

  useEffect(() => {
    if (phase !== 'countdown') return;
    const id = setTimeout(() => {
      if (countdown <= 1) {
        clock.current.startedAt = Date.now();
        setPhase('playing');
      }
      setCountdown((c) => Math.max(c - 1, 0));
    }, 1000);
    return () => clearTimeout(id);
  }, [phase, countdown]);

  useEffect(() => {
    if (phase !== 'playing') return;
    const id = setInterval(() => {
      const ms = now();
      if (d.kind === 'timed' && ms >= limitMs) {
        clock.current.banked = limitMs;
        clock.current.startedAt = Date.now();
        setElapsedMs(limitMs);
        setPhase('finished');
      } else setElapsedMs(ms);
    }, 200);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const applyShot = (hit: boolean) => {
    const nextShots = shots + 1;
    const nextMade = made + (hit ? 1 : 0);
    setShots(nextShots);
    setMade(nextMade);
    setLastShot({ made: hit, id: nextShots });
    const done = d.kind === 'progress' ? nextMade >= d.spots.length : d.kind === 'fixed' ? nextShots >= drillTarget(d) : false;
    if (done) {
      const total = now();
      clock.current.banked = total;
      clock.current.startedAt = Date.now();
      setElapsedMs(total);
      setPhase('finished');
    }
  };

  useEffect(() => {
    if (opts.external || phase !== 'playing') return;
    const id = setTimeout(() => applyShot(Math.random() < makeChance(d.spots[spotIndex]!.level)), SHOT_EVERY_MS);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, made, shots, opts.external]);

  return {
    phase,
    countdown,
    made,
    shots,
    lastShot,
    elapsedMs,
    spotIndex,
    /** fixed: bu noktada kalan şut. */
    shotsLeftAtSpot: d.kind === 'fixed' ? (d.shotsPerSpot ?? 1) - (shots % (d.shotsPerSpot ?? 1)) : 0,
    /** Dış kaynaktan (görüntü işleme) şut; yalnızca oyun sürerken sayılır. */
    shot: (hit: boolean) => {
      if (phase === 'playing') applyShot(hit);
    },
    /** timed: kalan süre (ms). */
    leftMs: Math.max(limitMs - elapsedMs, 0),
    pause: () =>
      setPhase((p) => {
        if (p !== 'playing') return p;
        clock.current.banked = now();
        return 'paused';
      }),
    resume: () =>
      setPhase((p) => {
        if (p !== 'paused') return p;
        clock.current.startedAt = Date.now();
        return 'playing';
      }),
  };
}

// --- Kişisel rekor (yalnızca bu cihazda) ---

export type DrillRun = { made: number; shots: number; timeMs: number; at: string };

/** a, b'den iyi mi? */
export function isBetter(d: Drill, a: DrillRun, b?: DrillRun) {
  if (!b) return true;
  if (d.kind === 'progress') return a.timeMs < b.timeMs || (a.timeMs === b.timeMs && a.shots < b.shots);
  if (a.made !== b.made) return a.made > b.made;
  return d.kind === 'fixed' ? a.timeMs < b.timeMs : a.shots < b.shots;
}

const keyFor = (drillId: string, userId?: string) => `drill:${drillId}:${userId ?? 'guest'}`;

function readBest(drillId: string, userId?: string): DrillRun | undefined {
  try {
    const raw = localStorage.getItem(keyFor(drillId, userId));
    if (!raw) return undefined;
    const run = JSON.parse(raw) as Partial<DrillRun>;
    // İlk sürümdeki Bir adım geri rekorunda `made` yoktu: o oyunda bitiren herkes bütün basketleri atmıştır.
    return { made: run.made ?? stepBackSpots.length, shots: run.shots ?? 0, timeMs: run.timeMs ?? 0, at: run.at ?? '' };
  } catch {
    return undefined;
  }
}

type RecordState = {
  /** Son biten oyun (sonuç ekranı okur). */
  last?: DrillRun & { drillId: string; record: boolean; previous?: DrillRun };
  finish: (d: Drill, run: DrillRun) => void;
};

export const useDrillRecords = create<RecordState>((set) => ({
  last: undefined,
  finish: (d, run) => {
    const userId = useSession.getState().userId;
    const previous = readBest(d.id, userId);
    const record = isBetter(d, run, previous);
    if (record) {
      try {
        localStorage.setItem(keyFor(d.id, userId), JSON.stringify(run));
      } catch {
        // Yazılamazsa rekor yalnızca bu oturumda görünür.
      }
    }
    set({ last: { ...run, drillId: d.id, record, previous } });
  },
}));

/** Bu kullanıcının bu cihazdaki rekoru; yeni bir oyun bitince yeniden okunur. */
export function useDrillBest(drillId: string) {
  const userId = useSession((s) => s.userId);
  useDrillRecords((s) => s.last);
  return readBest(drillId, userId);
}

/** 83 400 ms → "1:23" */
export function formatDuration(ms: number) {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
