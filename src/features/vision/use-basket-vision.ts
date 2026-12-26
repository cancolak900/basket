import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useObjectDetector } from 'react-native-executorch';
import { useFrameOutput } from 'react-native-vision-camera';
import { useResizer } from 'react-native-vision-camera-resizer';
import { createSynchronizable, scheduleOnRN } from 'react-native-worklets';

import { deviceFocal35, intrinsicRatio, resolveFocal, type Focal } from './camera-focal';
import { cropYuvToRgb, type CropRect } from './crop';
import {
  ArcFinder, BasketEngine, calibrateFromArc, fitCourtAxis, lineMask, mergeDetections, pickRim, planCrops, roiForTier, scaleConic,
  type Calibration, type CourtCalibration, type Detection, type EngineConfig, type Pose, type ShotEvent, type ThreeArc,
} from './engine';
import type { Tilt } from './device-tilt';
import { intrinsicsFrom35mm } from './use-court-calibration';
import { ballNearBox, boxFromPose, pickShooter, POSE_H, POSE_W, runPose, usePoseModel } from './pose';
import engineJson from './engine/engine.json';
import { MODEL_VERSION, PLACEHOLDER, TIER, useBundledDetectors } from './models';

// Basket görüntü hattı (hoopsight motoru):
//   kamera karesi ─┬─ tam kare (GPU küçültme 640x360 -> model 384/256), şutta seyrek
//                  ├─ pota kırpıntısı (ham YUV'den native, -> model 384/160), her kare
//                  └─ top kırpıntısı: top son 0,5 sn içinde görüldüyse ve pota kırpıntısı dışındaysa, tahmini yerinde
//   -> birleştirme (NMS) -> BasketEngine (durum makinesi) -> ShotEvent
// Çember otomatik bulunur; 2 sn görünmezse yeniden aranır; ekrana dokunarak elle de verilebilir.

const CFG = engineJson as unknown as EngineConfig;
const ROI = roiForTier(CFG, TIER);
const FULL_IN = { width: 640, height: 360 };
const RIM_LOST_MS = 2000;
/** Top bu kadar süre görülmezse top kırpıntısı kapanır (tahmin güvenilmez olur). */
const BALL_HOLD_MS = 500;
/** Tahmin bir sonraki kareye yapılır (≈ 30 Hz). */
const BALL_LEAD_MS = 33;
const MAX_CROP = 512;

/**
 * Konum (brief §4.2): yay bulununca telefon eğimi (ivmeölçer) ve odak uzaklığıyla saha kalibrasyonu; pota altı
 * adımı gerekmez. Saha yönü düz çizgilerden (fitCourtAxis); yön belirsizse kamera saha ekseninde varsayılır.
 * med ve yay küçük karede (FULL_IN); dönen kalibrasyon tam kare pikseline (k = tam / küçük) ölçeklenir.
 */
function courtFromArc(med: Uint8Array, arc: ThreeArc, rim: Calibration['rim'], tilt: Tilt, focal35: number | undefined, k: number): CourtCalibration | null {
  const { width: W, height: H } = FULL_IN;
  const rw = rim.x2 - rim.x1;
  const cal = calibrateFromArc({
    conic: arc.conic, intrinsics: intrinsicsFrom35mm(focal35, W, H),
    rimCenter: { x: (rim.x1 + rim.x2) / 2, y: rim.y1 + 0.15 * rw }, rimWidthPx: rw,
    pitchRad: tilt.pitchRad, rollRad: tilt.rollRad,
  });
  if (!cal) return null;
  const mask = lineMask(med, W, H, rim.y2, {}, !!arc.dark);
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < mask.length; i++) if (mask[i]) { xs.push(i % W); ys.push(Math.floor(i / W)); }
  const fit = fitCourtAxis(cal, xs, ys);
  const sm = fit && fit.score > 1.6 * fit.medianScore ? fit.cal : cal;
  const Hm = sm.H.slice();
  for (const i of [0, 1, 3, 4, 6, 7]) Hm[i] = Hm[i]! / k;
  return { ...sm, H: Hm, pose: { ...sm.pose, f: sm.pose.f * k, cx: sm.pose.cx * k, cy: sm.pose.cy * k } };
}

export type FrameDets = { t: number; w: number; h: number; dets: Detection[]; poses: Pose[]; ms: { full: number; crop: number; copy: number; ball: number; pose: number } };
export type VisionStatus = 'loading' | 'searching' | 'tracking' | 'manual' | 'error';

// Kamera iş parçacığı ile JS arasında paylaşılan durum (state kapanışına güvenmeden)
const cropSync = createSynchronizable<CropRect | null>(null);
const ballCropSync = createSynchronizable<CropRect | null>(null);
/** Üçlük yayı araması için tam kare (640x360 RGB) kopyası istensin mi (P8, brief §4.1). */
const arcGrab = createSynchronizable(false);
const fullEveryMs = createSynchronizable(1000 / ROI.fullFrameHzIdle);
const lastFullAt = createSynchronizable(0);
/**
 * Şut formu (brief §4.4) bırakış çevresinde sık poz ister: tam kareler (5 Hz) arasında top şutörün elindeyken son
 * şutör kutusunda (her pozdan sonra eklemlerden güncellenir) POSE_EVERY_MS aralıkla poz.
 */
const shooterSync = createSynchronizable<{ box: Detection; at: number } | null>(null);
const lastPoseAt = createSynchronizable(0);
/** Top şutörün yanında en son ne zaman görüldü: kamera arkadayken top göğüste gövdenin arkasında kalır (toplama anı). */
const ballNearAt = createSynchronizable(0);
const BALL_NEAR_HOLD_MS = 1500;
const POSE_HOLD_MS = 700;
/**
 * Güçlü oyuncu (minScore.player) yoksa zayıf tespit de poz kutusu olur (ör. güneşe karşı siluet: skor 0,25–0,5); poz
 * ancak en az WEAK_POSE_MIN_KPS eklemi güvenliyse (≥ 0,3) kabul edilir. Çevrimdışı çalıştırıcıyla aynı (live_server.py).
 */
const WEAK_PLAYER_MIN = 0.25;
const WEAK_POSE_MIN_KPS = 8;
const POSE_EVERY_MS = 66;
// NV21 (V önce) mi: Android'de cihaz sınaması gerekebilir; dev ekranında değiştirilebilir
const vuOrder = createSynchronizable(false);
/** Kamera iç parametre matrisinden odak / uzun kenar (yalnız iOS; 0 = henüz yok). */
const focalSync = createSynchronizable(0);
// JS geri basıncı: işlenmeyi bekleyen kare varken (gönderildiği an, ms) yenisi işlenmez. Yoksa JS bir kareyi kareler arası
// süreden uzun işlediğinde kuyruk sınırsız büyüyor, arayüz donuyor (dokunuş çalışmıyor, kamera açık kalıyor).
const jsPendingAt = createSynchronizable(0);
const JS_PENDING_MAX_MS = 1500;

export function useBasketVision(
  opts: {
    onShot?: (e: ShotEvent) => void;
    /** Her işlenen karede (birleştirilmiş tespitler + motorun izlediği çember); ör. saha kalibrasyonu. */
    onFrame?: (f: { t: number; w: number; h: number; dets: Detection[] }, rim: Calibration['rim'] | undefined) => void;
    active?: boolean;
    /** Telefon eğimi, ana lensin 35 mm odağı ve ekrandaki yakınlaştırma (ör. 0,7): bırakış ölçüleri ve yaydan saha
     *  kalibrasyonu (pota altı adımı olmadan) için. */
    camera?: { tilt: Tilt | null; focal35?: number; zoom?: number };
  } = {},
) {
  const models = useBundledDetectors();
  const fullDet = useObjectDetector(models.full ?? PLACEHOLDER, { preventLoad: !models.full });
  const sameModel = models.full?.modelPath === models.crop?.modelPath;
  const cropDet = useObjectDetector(models.crop ?? PLACEHOLDER, { preventLoad: !models.crop || sameModel });
  const cropReady = sameModel ? fullDet : cropDet;
  const { pose } = usePoseModel();
  const { resizer } = useResizer({ ...FULL_IN, channelOrder: 'rgb', dataType: 'uint8', scaleMode: 'stretch', pixelLayout: 'interleaved' });

  const [frame, setFrame] = useState<FrameDets | null>(null);
  const [calib, setCalib] = useState<Calibration | null>(null);
  const [crop, setCrop] = useState<CropRect | null>(null);
  const [ballCrop, setBallCrop] = useState<CropRect | null>(null);
  const [threeArc, setThreeArc] = useState<ThreeArc | null>(null);
  const calibRef = useRef<Calibration | null>(null);
  useEffect(() => {
    calibRef.current = calib;
  }, [calib]);
  const cameraRef = useRef(opts.camera);
  const [focal, setFocal] = useState<Focal | null>(null);
  const currentFocal = useCallback(
    (w: number, h: number) => resolveFocal({ ratio: focalSync.getDirty(), focal35: deviceFocal35(cameraRef.current?.focal35), zoom: cameraRef.current?.zoom }, w, h),
    [],
  );
  useEffect(() => {
    cameraRef.current = opts.camera;
  }, [opts.camera]);
  // Üçlük yayı araması (motor ArcFinder): bulunana kadar aralıklarla yeniden dener, iki ardışık denemede aynı yay gerekir
  const arcFind = useRef<{ finder: ArcFinder; w: number; h: number } | null>(null);
  const [manual, setManual] = useState(false);
  const [events, setEvents] = useState<ShotEvent[]>([]);
  const engine = useRef<BasketEngine | null>(null);
  const t0 = useRef(0);
  const lastRimSeen = useRef(0);
  const onShot = useRef(opts.onShot);
  const onFrame = useRef(opts.onFrame);
  useEffect(() => {
    onShot.current = opts.onShot;
    onFrame.current = opts.onFrame;
  }, [opts.onShot, opts.onFrame]);
  const [engineState, setEngineState] = useState<ReturnType<BasketEngine['debugState']> | undefined>();

  const applyCrop = useCallback((c: CropRect | null) => {
    cropSync.setBlocking(c);
    setCrop(c);
  }, []);

  const applyBallCrop = useCallback((c: CropRect | null) => {
    ballCropSync.setBlocking(c);
    setBallCrop(c);
  }, []);

  const startWithRim = useCallback(
    (rim: Calibration['rim'], w: number, h: number, isManual: boolean) => {
      const c: Calibration = { H: [1, 0, 0, 0, 1, 0, 0, 0, 1], rim, imageWidth: w, imageHeight: h };
      // Odak (piksel): bırakış açısı/yüksekliğinde mesafe için. Varsayılansa motor kendi varsayılanını kullanır.
      const f = currentFocal(w, h);
      setFocal(f);
      engine.current = new BasketEngine(CFG, f.source === 'assumed' ? {} : { focalPx: f.px }, c);
      setCalib(c);
      setManual(isManual);
      const [p] = planCrops({ width: w, height: h }, rim, undefined, ROI);
      applyCrop(p ? { x: p.x, y: p.y, size: Math.min(p.size, MAX_CROP) } : null);
      // Çember (yeniden) bulundu: üçlük yayı yeniden aranır (kamera değişmiş olabilir)
      setThreeArc(null);
      arcFind.current = { finder: new ArcFinder(FULL_IN.width, FULL_IN.height), w, h };
      arcGrab.setBlocking(true);
    },
    [applyCrop, currentFocal],
  );

  const reset = useCallback(() => {
    engine.current = null;
    setEngineState(undefined);
    setCalib(null);
    setManual(false);
    setEvents([]);
    applyCrop(null);
    applyBallCrop(null);
    setThreeArc(null);
    arcFind.current = null;
    arcGrab.setBlocking(false);
    lastFullAt.setBlocking(0);
    shooterSync.setBlocking(null);
  }, [applyCrop, applyBallCrop]);

  /**
   * Üçlük yayı (P8): çember bulununca küçük karelerin medyanında aranır; bulunamazsa aralıklarla yeniden denenir
   * (oyuncu çizgide durmuş, kamera yeni yerleşmiş olabilir), sahte yaylar iki ardışık denemede doğrulamayla elenir.
   * Bulunursa 2/3 kararı kalibrasyonsuz çizgiye göre verilir; bulunmazsa 2/3 için pota altı kalibrasyonu gerekir.
   */
  const collectArcFrame = useCallback((rgb: Uint8Array, t: number) => {
    const a = arcFind.current;
    if (!a || !a.w) return;
    const s = FULL_IN.width / a.w;
    const sy = FULL_IN.height / a.h;
    const r = engine.current?.debugState().rim ?? calibRef.current?.rim;
    const rimSmall = r ? { x1: r.x1 * s, y1: r.y1 * sy, x2: r.x2 * s, y2: r.y2 * sy } : null;
    const arc = a.finder.push(rgb, t, rimSmall);
    if (!arc) return;
    arcGrab.setBlocking(false);
    const med = a.finder.median!;
    const rimAt = a.finder.rim!;
    const k = a.w / FULL_IN.width;
    const full: ThreeArc = { ...arc, conic: scaleConic(arc.conic, k), center: { x: arc.center.x * k, y: arc.center.y * k }, spanPx: arc.spanPx * k };
    setThreeArc(full);
    const e = engine.current;
    const c = calibRef.current;
    const cam = cameraRef.current;
    // Pota altı kalibrasyonu varsa o öncelikli; yoksa yaydan (eğim gerekli)
    const court = cam?.tilt && !(c?.court && c.court.source !== 'arc')
      ? courtFromArc(med, arc, rimAt, cam.tilt, currentFocal(a.w, a.h).f35, k)
      : null;
    if (e && c) {
      const next = { ...c, threeArc: full, ...(court ? { court, H: court.H } : {}) };
      e.setCalibration({ ...next, rim: e.debugState().rim ?? next.rim });
      setCalib(next);
    }
  }, [currentFocal]);

  /** Saha kalibrasyonu (pota altı adımı) bitince: motor 2/3 kararını mesafeyle vermeye başlar (brief §4.1). */
  const setCourt = useCallback((court: CourtCalibration | null) => {
    const e = engine.current;
    if (!e || !calib) return;
    const c: Calibration = court ? { ...calib, H: court.H, court } : { ...calib, H: [1, 0, 0, 0, 1, 0, 0, 0, 1] };
    e.setCalibration({ ...c, rim: e.debugState().rim ?? c.rim });
    setCalib(c);
  }, [calib]);

  /** Çemberi elle ver (görüntü pikseli, merkez). Genişlik bilinmiyorsa kare genişliğinin %4'ü. */
  const setManualRim = useCallback(
    (cx: number, cy: number, w: number, h: number, rimW = w * 0.04) => {
      startWithRim({ x1: cx - rimW / 2, y1: cy - rimW * 0.15, x2: cx + rimW / 2, y2: cy + rimW * 0.15 }, w, h, true);
    },
    [startWithRim],
  );

  // JS tarafı: birleştir, kalibre et, motoru besle
  const handleFrameInner = useCallback(
    (f: Omit<FrameDets, 'poses'> & { poses?: Pose[]; cropDets: Detection[]; fullDets: Detection[]; ballDets: Detection[]; cropUsed: CropRect | null; arcFrame?: Uint8Array }) => {
      if (!t0.current) t0.current = f.t;
      const t = f.t - t0.current;
      if (f.arcFrame) collectArcFrame(f.arcFrame, t);
      // Bir sonraki tam karenin kopyası yalnızca yay araması kare isterse alınır
      const af = arcFind.current?.finder;
      if (af) arcGrab.setBlocking(af.wants(t));
      const dets = mergeDetections([...f.fullDets, ...f.cropDets, ...f.ballDets], ROI);
      const poses = f.poses ?? [];
      setFrame({ t, w: f.w, h: f.h, dets, poses, ms: f.ms });

      if (!engine.current) {
        // Karede birden çok pota olabilir: kenara değen (yarım görünen) çember yalnızca başka aday yoksa (motor pickRim)
        const best = pickRim(dets, f.w, f.h, { minScore: CFG.detector.minScore.rim });
        if (best) {
          lastRimSeen.current = t;
          startWithRim({ x1: best.x1, y1: best.y1, x2: best.x2, y2: best.y2 }, f.w, f.h, false);
        }
        return;
      }

      // Kırpıntıda çember görünüyorsa kırpıntıyı ona göre kaydır; uzun süre yoksa yeniden ara (kamera oynadı)
      const inCrop = f.cropDets.filter((d) => d.cls === 'rim' && d.score >= 0.4 && !(d as { truncated?: boolean }).truncated);
      if (inCrop.length && f.cropUsed) {
        lastRimSeen.current = t;
        const r = inCrop.sort((a, b) => b.score - a.score)[0]!;
        const [p] = planCrops({ width: f.w, height: f.h }, r, undefined, ROI);
        if (p && (Math.abs(p.x - f.cropUsed.x) > 0.12 * f.cropUsed.size || Math.abs(p.y - f.cropUsed.y) > 0.12 * f.cropUsed.size)) {
          applyCrop({ x: p.x, y: p.y, size: Math.min(p.size, MAX_CROP) });
        }
      } else if (!manual && t - lastRimSeen.current > RIM_LOST_MS) {
        reset();
        return;
      }

      const out = engine.current.push({ t, detections: dets, ...(poses.length ? { poses } : {}) });
      onFrame.current?.({ t, w: f.w, h: f.h, dets }, engine.current.debugState().rim);
      // Şut penceresinde tam kareyi seyrelt (kırpıntı hızlı dönsün)
      const dbg = engine.current.debugState();
      setEngineState(dbg);
      const phase = dbg.phase;
      fullEveryMs.setBlocking(1000 / (phase === 'idle' ? ROI.fullFrameHzIdle : ROI.fullFrameHzShot));

      // Top kırpıntısı: son iki gözlemden sabit hızla bir sonraki kareye tahmin. Uçuştaki uzak top tam karede
      // ~6 px'e düşüyor; native kırpıntıda bulunuyor (hoopsight ölçümü: uçuşta %29 -> %71).
      const tr = dbg.track;
      const last = tr[tr.length - 1];
      let bc: CropRect | null = null;
      if (last && t - last[0] <= BALL_HOLD_MS && dbg.rim) {
        const prev = tr[tr.length - 2];
        const dt = prev ? Math.max(last[0] - prev[0], 1) : 1;
        const vx = prev ? (last[1] - prev[1]) / dt : 0;
        const vy = prev ? (last[2] - prev[2]) / dt : 0;
        const ahead = t - last[0] + BALL_LEAD_MS;
        const center = { x: last[1] + vx * ahead, y: last[2] + vy * ahead };
        const sigmaPx = Math.max(last[3], Math.hypot(vx, vy) * ahead);
        const p = planCrops({ width: f.w, height: f.h }, dbg.rim, { center, sigmaPx }, ROI).find((c) => c.reason === 'ball');
        if (p) bc = { x: p.x, y: p.y, size: Math.min(p.size, MAX_CROP) };
      }
      applyBallCrop(bc);
      if (out.length) {
        const stamped = out.map((e) => ({ ...e, modelVersion: MODEL_VERSION }));
        setEvents((ev) => [...ev, ...stamped]);
        stamped.forEach((e) => onShot.current?.(e));
      }
    },
    [applyCrop, applyBallCrop, collectArcFrame, manual, reset, startWithRim],
  );
  const handleFrame = useCallback(
    (f: Parameters<typeof handleFrameInner>[0]) => {
      try {
        handleFrameInner(f);
      } finally {
        jsPendingAt.setBlocking(0);
      }
    },
    [handleFrameInner],
  );

  const detectFull = fullDet.detectObjectsWorklet;
  const detectCrop = cropReady.detectObjectsWorklet;
  const cropBuf = useMemo(() => new Uint8Array(MAX_CROP * MAX_CROP * 3), []);
  const poseBuf = useMemo(() => new Float32Array(POSE_W * POSE_H * 3), []);
  const poseXy = useMemo(() => new Float32Array(34), []);
  const poseConf = useMemo(() => new Float32Array(17), []);
  const minPlayer = CFG.detector.minScore.player;
  const ballBuf = useMemo(() => new Uint8Array(MAX_CROP * MAX_CROP * 3), []);
  const minScore = Math.min(CFG.detector.minScore.ball, 0.25);
  const border = ROI.borderPx;
  const cropIn = ROI.modelInput;

  const frameOutput = useFrameOutput({
    pixelFormat: 'yuv',
    dropFramesWhileBusy: true,
    // Gerçek odak (iOS): karelere iç parametre matrisi eklenir (video sabitleme kapalıyken; Android'de yok sayılır)
    enableCameraMatrixDelivery: true,
    enablePhysicalBufferRotation: true,
    onFrameDropped: () => {},
    onFrame(frame) {
      'worklet';
      let resized;
      try {
        if (detectFull == null || detectCrop == null || resizer == null) return;
        const now = Date.now();
        // JS önceki kareyi bitirmediyse bu kare atlanır (çıkarım da yapılmaz)
        const pending = jsPendingAt.getDirty();
        if (pending && now - pending < JS_PENDING_MAX_MS) return;
        const W = frame.width;
        const H = frame.height;
        // Her karede: yakınlaştırma ya da lens değişirse eski matris kalmasın
        const fr = intrinsicRatio(frame.cameraIntrinsicMatrix, W, H);
        if (fr && fr !== focalSync.getDirty()) focalSync.setBlocking(fr);
        const c = cropSync.getDirty();
        const bcrop = ballCropSync.getDirty();
        const ms = { full: 0, crop: 0, copy: 0, ball: 0, pose: 0 };
        // Native kırpıntıyı ham YUV'den alıp modele verir; tespitleri görüntü pikseline taşır
        const runCrop = (r: CropRect, store: Uint8Array, out: Detection[]): boolean => {
          const buf = store.subarray(0, r.size * r.size * 3);
          if (!cropYuvToRgb(frame, r, buf, vuOrder.getDirty())) return false;
          const raw = detectCrop({ data: buf, width: r.size, height: r.size, format: 'rgb', layout: 'hwc' }, { confidenceThreshold: minScore });
          const edge = (border * r.size) / cropIn;
          for (const d of raw) {
            const b = d.box as unknown as { xmin: number; ymin: number; xmax: number; ymax: number };
            out.push({
              cls: String(d.label),
              score: d.confidence,
              x1: r.x + b.xmin, y1: r.y + b.ymin, x2: r.x + b.xmax, y2: r.y + b.ymax,
              truncated: b.xmin <= edge || b.ymin <= edge || b.xmax >= r.size - edge || b.ymax >= r.size - edge,
            } as Detection);
          }
          return true;
        };
        const cropDets: Detection[] = [];
        if (c) {
          const s0 = Date.now();
          if (runCrop(c, cropBuf, cropDets)) ms.crop = Date.now() - s0;
        }
        // Top kırpıntısından yalnız top alınır (pota kırpıntısının kaydırılması bundan etkilenmesin)
        const ballDets: Detection[] = [];
        if (bcrop) {
          const s2 = Date.now();
          const tmp: Detection[] = [];
          if (runCrop(bcrop, ballBuf, tmp)) {
            for (const d of tmp) if (d.cls === 'ball') ballDets.push(d);
            ms.ball = Date.now() - s2;
          }
        }
        const fullDets: Detection[] = [];
        let arcFrame: Uint8Array | undefined;
        if (!c || now - lastFullAt.getDirty() >= fullEveryMs.getDirty()) {
          lastFullAt.setBlocking(now);
          const s1 = Date.now();
          resized = resizer.resize(frame);
          const data = new Uint8Array(resized.getPixelBuffer());
          if (arcGrab.getDirty()) arcFrame = new Uint8Array(data);
          const raw = detectFull({ data, ...FULL_IN, format: 'rgb', layout: 'hwc' }, { confidenceThreshold: minScore });
          const sx = W / FULL_IN.width;
          const sy = H / FULL_IN.height;
          for (const d of raw) {
            const b = d.box as unknown as { xmin: number; ymin: number; xmax: number; ymax: number };
            fullDets.push({ cls: String(d.label), score: d.confidence, x1: b.xmin * sx, y1: b.ymin * sy, x2: b.xmax * sx, y2: b.ymax * sy });
          }
          ms.full = Date.now() - s1;
        }
        // Poz: tam karede topa en yakın oyuncu; aradaki karelerde top şutörün elindeyse (form analizi) izlenen kutuda
        const poses: Pose[] = [];
        if (pose) {
          let target: Detection | undefined;
          let weak = false;
          if (fullDets.length) {
            target = pickShooter([...fullDets, ...ballDets], minPlayer);
            if (!target) {
              // Güçlü oyuncu yok: önce son pozun kutusu (sıçrarken skor düşer), yoksa zayıf tespit
              const sh = shooterSync.getDirty();
              if (sh && now - sh.at <= POSE_HOLD_MS) target = sh.box;
              else {
                target = pickShooter([...fullDets, ...ballDets], WEAK_PLAYER_MIN);
                weak = !!target;
              }
            }
            if (target && ballNearBox([...fullDets, ...cropDets, ...ballDets], target)) ballNearAt.setBlocking(now);
          }
          else {
            const sh = shooterSync.getDirty();
            if (sh && now - sh.at <= POSE_HOLD_MS && now - lastPoseAt.getDirty() >= POSE_EVERY_MS) {
              if (ballNearBox([...cropDets, ...ballDets], sh.box)) ballNearAt.setBlocking(now);
              if (now - ballNearAt.getDirty() <= BALL_NEAR_HOLD_MS) target = sh.box;
            }
          }
          if (target) {
            const s3 = Date.now();
            lastPoseAt.setBlocking(now);
            const p = runPose(frame, pose, target, poseBuf, poseXy, poseConf, vuOrder.getDirty());
            let good = 0;
            if (p && weak) for (const k of p.kps) if (k[2] >= 0.3) good++;
            if (p && (!weak || good >= WEAK_POSE_MIN_KPS)) {
              poses.push(p);
              shooterSync.setBlocking({ box: boxFromPose(p, 0.3) ?? target, at: now });
            }
            ms.pose = Date.now() - s3;
          }
        }
        jsPendingAt.setBlocking(now);
        scheduleOnRN(handleFrame, { t: now, w: W, h: H, dets: [], poses, fullDets, cropDets, ballDets, cropUsed: c, ms, ...(arcFrame ? { arcFrame } : {}) });
      } catch {
        // tek kare hatası hattı durdurmasın
      } finally {
        resized?.dispose();
        frame.dispose();
      }
    },
  });

  useEffect(() => reset, [reset]);

  const status: VisionStatus = models.error || fullDet.error || cropReady.error
    ? 'error'
    : !fullDet.isReady || !cropReady.isReady
      ? 'loading'
      : manual
        ? 'manual'
        : calib
          ? 'tracking'
          : 'searching';

  return {
    frameOutput,
    status,
    error: models.error ?? (fullDet.error ? String(fullDet.error) : cropReady.error ? String(cropReady.error) : undefined),
    frame,
    calib,
    crop,
    ballCrop,
    threeArc,
    /** Kullanılan kamera odağı ve kaynağı (çember bulununca belirlenir). */
    focal,
    events,
    engineState,
    setManualRim,
    setCourt,
    reset,
    setVuOrder: (v: boolean) => vuOrder.setBlocking(v),
    tier: TIER,
    modelVersion: MODEL_VERSION,
  };
}
