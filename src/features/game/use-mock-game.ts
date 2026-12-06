import * as Crypto from 'expo-crypto';
import { useCallback, useEffect, useRef, useState } from 'react';

import { maxScore, totalShots, type Playable } from '@/data/catalog';
import { ZONES, type ZoneCode } from '@/data/zones';

import type { Attempt, ZoneTally } from './attempt-store';
import type { ShotEvent } from './game-service';

// OYUN MOTORU (kurallar + skor). Şutlar iki kaynaktan gelir:
// - sahte (varsayılan): zamanlayıcıyla taklit, %70 basket, %8 sayılmadı (hak harcamaz)
// - external: görüntü işleme (hoopsight motoru) `shot(made, zone)` ile verir (docs/09 adım 17)

export type Phase = 'countdown' | 'playing' | 'paused' | 'finished';
export type Alert = 'none' | 'playerLost' | 'phoneMoved';
export type LastShot = { kind: 'make' | 'miss' | 'invalid'; points: number; id: number } | null;

const COUNTDOWN = 10;
const SHOT_EVERY_MS = 2200;

export function useMockGame(p: Playable, opts: { countdownSec?: number; training?: boolean; external?: boolean } = {}) {
  const [phase, setPhase] = useState<Phase>('countdown');
  const [countdown, setCountdown] = useState(opts.countdownSec ?? COUNTDOWN);
  const [alert, setAlert] = useState<Alert>('none');
  const [score, setScore] = useState(0);
  const [stepIndex, setStepIndex] = useState(0);
  const [shotsInStep, setShotsInStep] = useState(0);
  const [timeLeft, setTimeLeft] = useState(p.type === 'ZAMANA_KARSI' ? p.durationSec : (p.timeLimitSec ?? 0));
  const [lastShot, setLastShot] = useState<LastShot>(null);
  const tally = useRef<Map<ZoneCode, ZoneTally>>(new Map());
  const counters = useRef({ made: 0, shots: 0, invalid: 0, seq: 0 });
  const [doneZones, setDoneZones] = useState<ZoneCode[]>([]);
  // Şut olayları: sunucu skoru bunlardan yeniden hesaplar (submit-attempt). t: oyun başlangıcından ms.
  const events = useRef<ShotEvent[]>([]);
  const startedAt = useRef<number>(0);
  const lastZone = useRef<ZoneCode | null>(null);

  const isChallenge = p.type === 'CHALLENGE';
  const currentZone: ZoneCode | undefined = isChallenge ? p.steps[stepIndex]?.zone : undefined;
  const stepShots = isChallenge ? (p.steps[stepIndex]?.shots ?? 0) : 0;

  // Geri sayım
  useEffect(() => {
    if (phase !== 'countdown' || alert !== 'none') return;
    const id = setTimeout(() => {
      if (countdown <= 1) {
        if (!startedAt.current) startedAt.current = Date.now();
        setPhase('playing');
      }
      setCountdown((c) => Math.max(c - 1, 0));
    }, 1000);
    return () => clearTimeout(id);
  }, [phase, countdown, alert]);

  // Süre (zamana karşı ya da süreli challenge). Duraklatmada da akar (docs/07 §1.3) — burada sadeleştirildi.
  useEffect(() => {
    if (phase !== 'playing' || timeLeft <= 0 || (isChallenge && !p.timeLimitSec)) return;
    const id = setTimeout(() => setTimeLeft((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [phase, timeLeft, isChallenge, p]);

  const record = useCallback((zone: ZoneCode, made: boolean) => {
    events.current.push({ t: Date.now() - startedAt.current, zone, made, valid: true });
    const t = tally.current.get(zone) ?? { zone, made: 0, attempts: 0 };
    t.attempts += 1;
    if (made) t.made += 1;
    tally.current.set(zone, t);
    counters.current.shots += 1;
    if (made) counters.current.made += 1;
  }, []);

  // Tek şutu kurallara göre işler. invalid: bölge dışı vb. (hak harcamaz). zone: motorun bulduğu bölge (yoksa
  // challenge'da adımın hedef bölgesi; zamana karşıda saha kalibrasyonu gelene kadar izin verilen ilk bölge).
  const applyShot = useCallback(
    (made: boolean, zoneIn?: ZoneCode | null, invalid = false) => {
      const seq = ++counters.current.seq;
      if (invalid) {
        events.current.push({ t: Date.now() - startedAt.current, zone: null, made: false, valid: false });
        counters.current.invalid += 1;
        setLastShot({ kind: 'invalid', points: 0, id: seq });
        return;
      }
      if (isChallenge) {
        const zone = zoneIn ?? currentZone;
        if (!zone) return;
        record(zone, made);
        const pts = made ? ZONES[zone].value : 0;
        if (made) setScore((s) => s + pts);
        setLastShot({ kind: made ? 'make' : 'miss', points: pts, id: seq });
        if (shotsInStep + 1 >= stepShots) {
          setDoneZones((d) => [...d, zone]);
          setShotsInStep(0);
          setStepIndex((i) => i + 1);
        } else setShotsInStep((n) => n + 1);
      } else {
        let zone = zoneIn ?? null;
        if (!zone) {
          // "Aynı bölgeden art arda sayılmaz" kuralı varsa sahte oyuncu bölge değiştirir.
          const zones = p.noRepeatZone && p.allowedZones.length > 1 ? p.allowedZones.filter((z) => z !== lastZone.current) : p.allowedZones;
          zone = (opts.external ? zones[0] : zones[Math.floor(Math.random() * zones.length)]) as ZoneCode;
        }
        lastZone.current = zone;
        record(zone, made);
        const pts = made ? ZONES[zone].value : 0;
        if (made) setScore((s) => s + pts);
        setLastShot({ kind: made ? 'make' : 'miss', points: pts, id: seq });
      }
    },
    [isChallenge, currentZone, shotsInStep, stepShots, p, record, opts.external],
  );

  // Şut simülasyonu (yalnızca sahte kaynakta)
  useEffect(() => {
    if (opts.external || phase !== 'playing' || alert !== 'none') return;
    const id = setTimeout(() => {
      const roll = Math.random();
      if (roll < 0.08) applyShot(false, null, true);
      else applyShot(roll < 0.78);
    }, SHOT_EVERY_MS);
    return () => clearTimeout(id);
  }, [phase, alert, applyShot, lastShot, opts.external]);

  // Bitiş
  const challengeDone = isChallenge && stepIndex >= p.steps.length;
  const timeUp = (!isChallenge || !!p.timeLimitSec) && phase === 'playing' && timeLeft <= 0;
  const effectivePhase: Phase = phase === 'playing' && (challengeDone || timeUp) ? 'finished' : phase;

  const attempt = (): Attempt => ({
    id: Crypto.randomUUID(),
    playableId: p.id,
    score,
    max: isChallenge ? maxScore(p) : undefined,
    made: counters.current.made,
    shots: isChallenge ? totalShots(p) : counters.current.shots,
    invalid: counters.current.invalid,
    zones: [...tally.current.values()],
    training: !!opts.training,
    events: [...events.current],
    startedAt: new Date(startedAt.current || Date.now()).toISOString(),
    completedAt: new Date().toISOString(),
  });

  return {
    phase: effectivePhase,
    countdown,
    alert,
    score,
    timeLeft,
    lastShot,
    currentZone,
    shotsLeftInStep: Math.max(stepShots - shotsInStep, 0),
    stepShots,
    doneZones,
    pause: () => setPhase((ph) => (ph === 'playing' || ph === 'countdown' ? 'paused' : ph)),
    resume: () => setPhase(countdown > 0 ? 'countdown' : 'playing'),
    clearAlert: () => setAlert('none'),
    simulate: (a: Alert) => setAlert(a),
    /** Dış kaynaktan (görüntü işleme) şut; yalnızca oyun sürerken sayılır. */
    shot: (made: boolean, zone?: ZoneCode | null, invalid = false) => {
      if (effectivePhase === 'playing' && alert === 'none') applyShot(made, zone, invalid);
    },
    attempt,
  };
}
