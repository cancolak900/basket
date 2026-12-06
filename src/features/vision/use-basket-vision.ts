import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useObjectDetector } from 'react-native-executorch';
import { useFrameOutput } from 'react-native-vision-camera';
import { useResizer } from 'react-native-vision-camera-resizer';
import { createSynchronizable, scheduleOnRN } from 'react-native-worklets';

import { cropYuvToRgb, type CropRect } from './crop';
import { BasketEngine, mergeDetections, planCrops, roiForTier, type Calibration, type Detection, type EngineConfig, type ShotEvent } from './engine';
import engineJson from './engine/engine.json';
import { MODEL_VERSION, PLACEHOLDER, TIER, useBundledDetectors } from './models';

// Basket görüntü hattı (hoopsight motoru):
//   kamera karesi ─┬─ tam kare (GPU küçültme 640x360 -> model 384/256), şutta seyrek
//                  └─ pota kırpıntısı (ham YUV'den native, -> model 384/160), her kare
//   -> birleştirme (NMS) -> BasketEngine (durum makinesi) -> ShotEvent
// Çember otomatik bulunur; 2 sn görünmezse yeniden aranır; ekrana dokunarak elle de verilebilir.

const CFG = engineJson as unknown as EngineConfig;
const ROI = roiForTier(CFG, TIER);
const FULL_IN = { width: 640, height: 360 };
const RIM_LOST_MS = 2000;
const MAX_CROP = 512;

export type FrameDets = { t: number; w: number; h: number; dets: Detection[]; ms: { full: number; crop: number; copy: number } };
export type VisionStatus = 'loading' | 'searching' | 'tracking' | 'manual' | 'error';

// Kamera iş parçacığı ile JS arasında paylaşılan durum (state kapanışına güvenmeden)
const cropSync = createSynchronizable<CropRect | null>(null);
const fullEveryMs = createSynchronizable(1000 / ROI.fullFrameHzIdle);
const lastFullAt = createSynchronizable(0);
// NV21 (V önce) mi: Android'de cihaz sınaması gerekebilir; dev ekranında değiştirilebilir
const vuOrder = createSynchronizable(false);

export function useBasketVision(opts: { onShot?: (e: ShotEvent) => void; active?: boolean } = {}) {
  const models = useBundledDetectors();
  const fullDet = useObjectDetector(models.full ?? PLACEHOLDER, { preventLoad: !models.full });
  const sameModel = models.full?.modelPath === models.crop?.modelPath;
  const cropDet = useObjectDetector(models.crop ?? PLACEHOLDER, { preventLoad: !models.crop || sameModel });
  const cropReady = sameModel ? fullDet : cropDet;
  const { resizer } = useResizer({ ...FULL_IN, channelOrder: 'rgb', dataType: 'uint8', scaleMode: 'stretch', pixelLayout: 'interleaved' });

  const [frame, setFrame] = useState<FrameDets | null>(null);
  const [calib, setCalib] = useState<Calibration | null>(null);
  const [crop, setCrop] = useState<CropRect | null>(null);
  const [manual, setManual] = useState(false);
  const [events, setEvents] = useState<ShotEvent[]>([]);
  const engine = useRef<BasketEngine | null>(null);
  const t0 = useRef(0);
  const lastRimSeen = useRef(0);
  const onShot = useRef(opts.onShot);
  useEffect(() => {
    onShot.current = opts.onShot;
  }, [opts.onShot]);
  const [engineState, setEngineState] = useState<ReturnType<BasketEngine['debugState']> | undefined>();

  const applyCrop = useCallback((c: CropRect | null) => {
    cropSync.setBlocking(c);
    setCrop(c);
  }, []);

  const startWithRim = useCallback(
    (rim: Calibration['rim'], w: number, h: number, isManual: boolean) => {
      const c: Calibration = { H: [1, 0, 0, 0, 1, 0, 0, 0, 1], rim, imageWidth: w, imageHeight: h };
      engine.current = new BasketEngine(CFG, {}, c);
      setCalib(c);
      setManual(isManual);
      const [p] = planCrops({ width: w, height: h }, rim, undefined, ROI);
      applyCrop(p ? { x: p.x, y: p.y, size: Math.min(p.size, MAX_CROP) } : null);
    },
    [applyCrop],
  );

  const reset = useCallback(() => {
    engine.current = null;
    setEngineState(undefined);
    setCalib(null);
    setManual(false);
    setEvents([]);
    applyCrop(null);
    lastFullAt.setBlocking(0);
  }, [applyCrop]);

  /** Çemberi elle ver (görüntü pikseli, merkez). Genişlik bilinmiyorsa kare genişliğinin %4'ü. */
  const setManualRim = useCallback(
    (cx: number, cy: number, w: number, h: number, rimW = w * 0.04) => {
      startWithRim({ x1: cx - rimW / 2, y1: cy - rimW * 0.15, x2: cx + rimW / 2, y2: cy + rimW * 0.15 }, w, h, true);
    },
    [startWithRim],
  );

  // JS tarafı: birleştir, kalibre et, motoru besle
  const handleFrame = useCallback(
    (f: FrameDets & { cropDets: Detection[]; fullDets: Detection[]; cropUsed: CropRect | null }) => {
      if (!t0.current) t0.current = f.t;
      const t = f.t - t0.current;
      const dets = mergeDetections([...f.fullDets, ...f.cropDets], ROI);
      setFrame({ t, w: f.w, h: f.h, dets, ms: f.ms });

      const rims = dets.filter((d) => d.cls === 'rim' && d.score >= CFG.detector.minScore.rim);
      if (!engine.current) {
        const best = rims.sort((a, b) => b.score - a.score)[0];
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

      const out = engine.current.push({ t, detections: dets });
      // Şut penceresinde tam kareyi seyrelt (kırpıntı hızlı dönsün)
      const dbg = engine.current.debugState();
      setEngineState(dbg);
      const phase = dbg.phase;
      fullEveryMs.setBlocking(1000 / (phase === 'idle' ? ROI.fullFrameHzIdle : ROI.fullFrameHzShot));
      if (out.length) {
        const stamped = out.map((e) => ({ ...e, modelVersion: MODEL_VERSION }));
        setEvents((ev) => [...ev, ...stamped]);
        stamped.forEach((e) => onShot.current?.(e));
      }
    },
    [applyCrop, manual, reset, startWithRim],
  );

  const detectFull = fullDet.detectObjectsWorklet;
  const detectCrop = cropReady.detectObjectsWorklet;
  const cropBuf = useMemo(() => new Uint8Array(MAX_CROP * MAX_CROP * 3), []);
  const minScore = Math.min(CFG.detector.minScore.ball, 0.25);
  const border = ROI.borderPx;
  const cropIn = ROI.modelInput;

  const frameOutput = useFrameOutput({
    pixelFormat: 'yuv',
    dropFramesWhileBusy: true,
    enablePhysicalBufferRotation: true,
    onFrameDropped: () => {},
    onFrame(frame) {
      'worklet';
      let resized;
      try {
        if (detectFull == null || detectCrop == null || resizer == null) return;
        const now = Date.now();
        const W = frame.width;
        const H = frame.height;
        const c = cropSync.getDirty();
        const ms = { full: 0, crop: 0, copy: 0 };
        const cropDets: Detection[] = [];
        if (c) {
          const s0 = Date.now();
          const buf = cropBuf.subarray(0, c.size * c.size * 3);
          if (cropYuvToRgb(frame, c, buf, vuOrder.getDirty())) {
            ms.copy = Date.now() - s0;
            const raw = detectCrop({ data: buf, width: c.size, height: c.size, format: 'rgb', layout: 'hwc' }, { confidenceThreshold: minScore });
            const edge = (border * c.size) / cropIn;
            for (const d of raw) {
              const b = d.box as unknown as { xmin: number; ymin: number; xmax: number; ymax: number };
              cropDets.push({
                cls: String(d.label),
                score: d.confidence,
                x1: c.x + b.xmin, y1: c.y + b.ymin, x2: c.x + b.xmax, y2: c.y + b.ymax,
                truncated: b.xmin <= edge || b.ymin <= edge || b.xmax >= c.size - edge || b.ymax >= c.size - edge,
              } as Detection);
            }
            ms.crop = Date.now() - s0 - ms.copy;
          }
        }
        const fullDets: Detection[] = [];
        if (!c || now - lastFullAt.getDirty() >= fullEveryMs.getDirty()) {
          lastFullAt.setBlocking(now);
          const s1 = Date.now();
          resized = resizer.resize(frame);
          const data = new Uint8Array(resized.getPixelBuffer());
          const raw = detectFull({ data, ...FULL_IN, format: 'rgb', layout: 'hwc' }, { confidenceThreshold: minScore });
          const sx = W / FULL_IN.width;
          const sy = H / FULL_IN.height;
          for (const d of raw) {
            const b = d.box as unknown as { xmin: number; ymin: number; xmax: number; ymax: number };
            fullDets.push({ cls: String(d.label), score: d.confidence, x1: b.xmin * sx, y1: b.ymin * sy, x2: b.xmax * sx, y2: b.ymax * sy });
          }
          ms.full = Date.now() - s1;
        }
        scheduleOnRN(handleFrame, { t: now, w: W, h: H, dets: [], fullDets, cropDets, cropUsed: c, ms });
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
    events,
    engineState,
    setManualRim,
    reset,
    setVuOrder: (v: boolean) => vuOrder.setBlocking(v),
    tier: TIER,
    modelVersion: MODEL_VERSION,
  };
}
