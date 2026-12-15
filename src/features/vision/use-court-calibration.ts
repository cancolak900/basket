import { useCallback, useEffect, useRef, useState } from 'react';

import { calibrate, type CourtCalibration, type Detection, type Intrinsics } from './engine';
import type { Tilt } from './device-tilt';

// Saha kalibrasyonu, pota altı adımı (brief §4.0 adım 2–3, 6):
//   "Potanın altına git, 2 saniye dur." Çemberin altında duran oyuncunun ayak noktası 2 sn sabit kalınca
//   çemberin zemin izdüşümü (orijin) sayılır; ivmeölçer eğimiyle kamera yüksekliği ve saha düzlemi çözülür.
// Kalibrasyon yalnız 2/3 ve konum için gerekir; basket/ıska onsuz da çalışır.

type Box = { x1: number; y1: number; x2: number; y2: number };

/** Brief §4.0 adım 6: bunun altında 2/3 ve konum kararları kapanır, "telefonu biraz yükselt" denir. */
export const MIN_CAMERA_HEIGHT_M = 1.0;
const HOLD_MS = 2000;
const TIMEOUT_MS = 30000;

export type CourtCalibState =
  | { step: 'idle' }
  | { step: 'under'; since: number; heldMs: number; seen: boolean }
  | { step: 'done'; court: CourtCalibration; lowCamera: boolean; suspicious: boolean }
  | { step: 'failed'; reason: string };

/**
 * Kamera iç parametreleri: odak uzaklığı cihazın 35 mm karşılığından (köşegen 43,27 mm), 4:3 sensörün tam
 * genişliği kullanılıyor varsayımıyla (16:9 video üstten/alttan kırpılır). Odak noktası görüntü merkezi.
 */
export function intrinsicsFrom35mm(focal35: number | undefined, w: number, h: number): Intrinsics {
  const f35 = focal35 && focal35 > 10 && focal35 < 80 ? focal35 : 26;
  const diag43 = (Math.max(w, h) * 5) / 4;
  return { f: (diag43 * f35) / 43.27, cx: w / 2, cy: h / 2 };
}

function median(a: number[]): number {
  const s = [...a].sort((p, q) => p - q);
  return s[Math.floor(s.length / 2)]!;
}

/** Çemberin altında duran oyuncunun ayak noktası (kutunun alt kenarının ortası). */
function footUnderRim(dets: Detection[], rim: Box): { x: number; y: number } | null {
  const rw = rim.x2 - rim.x1;
  const cx = (rim.x1 + rim.x2) / 2;
  let best: { x: number; y: number; d: number } | null = null;
  for (const d of dets) {
    if (d.cls !== 'player' || d.score < 0.5) continue;
    const fx = (d.x1 + d.x2) / 2;
    const dx = Math.abs(fx - cx);
    // Ayak çemberin altında (görüntüde aşağıda) ve yatayda çemberle hizalı; oyuncu kutusu çember hizasına uzanıyor.
    if (d.y2 <= rim.y2 || dx > Math.max(1.5 * rw, 0.6 * (d.x2 - d.x1)) || d.y1 > rim.y2 + 4 * rw) continue;
    if (!best || dx < best.d) best = { x: fx, y: d.y2, d: dx };
  }
  return best ? { x: best.x, y: best.y } : null;
}

/**
 * Kare başına `feed` çağrılır (use-basket-vision onFrame). Durum geçişleri efekt yerine bu geri çağrıda yapılır.
 */
export function useCourtCalibration(opts: { tilt: Tilt | null; focal35: number | undefined; onCalibrated: (c: CourtCalibration) => void }) {
  const [state, setStateRaw] = useState<CourtCalibState>({ step: 'idle' });
  const st = useRef<CourtCalibState>(state);
  const setState = useCallback((v: CourtCalibState) => {
    st.current = v;
    setStateRaw(v);
  }, []);
  const samples = useRef<{ t: number; x: number; y: number; pitch: number; roll: number }[]>([]);
  const live = useRef(opts);
  useEffect(() => {
    live.current = opts;
  }, [opts]);

  const start = useCallback(() => {
    samples.current = [];
    setState({ step: 'under', since: Date.now(), heldMs: 0, seen: false });
  }, [setState]);
  const cancel = useCallback(() => setState({ step: 'idle' }), [setState]);

  const feed = useCallback(
    (frame: { t: number; w: number; h: number; dets: Detection[] }, rim: Box | undefined) => {
      const state = st.current;
      if (state.step !== 'under') return;
      const { tilt, focal35 } = live.current;
      if (Date.now() - state.since > TIMEOUT_MS) {
        setState({ step: 'failed', reason: 'Potanın altında duran oyuncu görülemedi. Pota ve ayakların kadrajda olduğundan emin ol.' });
        return;
      }
      if (!rim) return;
      if (!tilt) {
        setState({ step: 'failed', reason: 'İvmeölçer okunamadı.' });
        return;
      }
      const foot = footUnderRim(frame.dets, rim);
      const s = samples.current;
      if (!foot) {
        s.length = 0;
        if (state.seen || state.heldMs) setState({ ...state, heldMs: 0, seen: false });
        return;
      }
      // Ayak kıpırdarsa (çember genişliğinin %40'ı) süre baştan başlar
      const tol = Math.max(12, 0.4 * (rim.x2 - rim.x1));
      if (s.length && (Math.abs(foot.x - median(s.map((p) => p.x))) > tol || Math.abs(foot.y - median(s.map((p) => p.y))) > tol)) s.length = 0;
      s.push({ t: frame.t, ...foot, pitch: tilt.pitchRad, roll: tilt.rollRad });
      const heldMs = s[s.length - 1]!.t - s[0]!.t;
      if (heldMs < HOLD_MS) {
        setState({ ...state, heldMs, seen: true });
        return;
      }
      const court = calibrate({
        intrinsics: intrinsicsFrom35mm(focal35, frame.w, frame.h),
        rimCenter: { x: (rim.x1 + rim.x2) / 2, y: rim.y1 + 0.15 * (rim.x2 - rim.x1) },
        rimWidthPx: rim.x2 - rim.x1,
        origin: { x: median(s.map((p) => p.x)), y: median(s.map((p) => p.y)) },
        pitchRad: median(s.map((p) => p.pitch)),
        rollRad: median(s.map((p) => p.roll)),
      });
      if (!court) {
        setState({ step: 'failed', reason: 'Kalibrasyon çözülemedi. Telefonu sabitleyip yeniden dene.' });
        return;
      }
      // Çember genişliğinden ölçülen uzaklık pozla %25'ten fazla uyuşmuyorsa şüpheli (odak uzaklığı ya da ayak noktası)
      const suspicious = Math.abs(court.rimRangeRatio - 1) > 0.25;
      const lowCamera = court.pose.heightM < MIN_CAMERA_HEIGHT_M;
      setState({ step: 'done', court, lowCamera, suspicious });
      // Alçak telefonda 2/3 ve konum kapalı kalır (brief §4.0 adım 6); basket/ıska etkilenmez.
      if (!lowCamera) live.current.onCalibrated(court);
    },
    [setState],
  );

  return { state, start, cancel, feed };
}
