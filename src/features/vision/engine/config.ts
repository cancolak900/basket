// OTOMATİK KOPYA: hoopsight/engine/src/config.ts @ 927d7d4. Elle düzenlemeyin; tools/app/sync_engine.sh ile güncelleyin.
// config/engine.json şeması. Motor dosya okumaz; yapılandırmayı çağıran verir (worklet uyumu).

export type ZoneAngle = { name: string; from: number; to: number };

export type EngineConfig = {
  version: number;
  court: {
    rimToBaseline: number;
    threePointRadius: number;
    threePointCornerX: number;
    freeThrowLineY: number;
    freeThrowCircleRadius: number;
    paintHalfWidth: number;
    lineWidth: number;
  };
  zones: {
    angles: ZoneAngle[];
    boundaryBandDeg: number;
    maxBeyondThreeM: number;
    lineUncertainM: number;
    imageTestRangeM: number;
  };
  made: { minConfidence: number; rimTimeoutMs: number; maxBallRimRatio: number; ballLostMs: number; netMotionMin: number; maxJumpRim: number; suspectScore?: number; suspectRimRatio?: [number, number] };
  shot: { minTrackPoints: number; windowMs: number; cooldownMs: number };
  drift: { maxPx: number; autoCorrectMaxPx: number };
  rimTrack: { alpha: number; jumpFrames: number; maxShift: number };
  session: { ambiguousWarnRate: number };
  /** Brief §4.1 (2026-12-08): çizgi yoksa potaya radiusM mesafe; bant = max(minBandM, bandSigmaK × σ). */
  threePoint?: import('./threepoint').ThreePointConfig;
  /** Brief §4.2 şut konumları. */
  positions?: import('./positions').PositionsConfig;
  /** Brief §4.3 turnike/smaç eşikleri (yoksa DEFAULT_SHOT_TYPE). */
  shotType?: import('./shottype').ShotTypeConfig;
  /** Brief §4.4 form hatası eşikleri (yoksa DEFAULT_FORM). */
  form?: import('./form').FormConfig;
  /** Iska nedeni eşikleri (yoksa DEFAULT_MISS). */
  miss?: Partial<import('./miss').MissConfig>;
  /** Bırakma ölçüleri (fizik sabitleri ve aralıklar). */
  release?: Partial<import('./release').ReleaseConfig>;
  roi: RoiSettings & { tiers?: Record<string, Partial<RoiTier>> };
  detector: { classes: { ball: string; rim: string; player: string }; minScore: { ball: number; rim: number; player: number } };
};

/** Cihaza göre değişen ROI ayarları (model girdileri ve tam kare sıklığı). */
export type RoiTier = {
  /** Tam kare modelinin girdi kenarı (piksel). */
  fullModelInput: number;
  /** Kırpıntı modelinin girdi kenarı. */
  modelInput: number;
  /** Görüntüden alınan native kırpıntı kenarı. */
  cropSize: number;
  fullFrameHzIdle: number;
  /** Şut penceresinde tam kare sıklığı; düşük tutulur ki kırpıntı hızlı dönsün. */
  fullFrameHzShot: number;
};
export type RoiSettings = import('./roi').RoiConfig & { fullFrameHzIdle: number; fullFrameHzShot: number; fullModelInput?: number };

/** roi + tiers[tier] birleşimi; tier tanımsızsa temel roi döner. */
export function roiForTier(cfg: EngineConfig, tier: string): RoiSettings {
  const { tiers, ...base } = cfg.roi;
  const t = tiers?.[tier];
  if (tier && tiers && !t) throw new Error(`roi.tiers: bilinmeyen kademe '${tier}'`);
  return { ...base, ...(t ?? {}) } as RoiSettings;
}

export function validateConfig(c: EngineConfig): EngineConfig {
  const a = c.zones.angles;
  if (!a.length || a[0]!.from !== 0 || a[a.length - 1]!.to !== 180) throw new Error('zones.angles 0..180 kapsamalı');
  for (let i = 1; i < a.length; i++) {
    if (a[i]!.from !== a[i - 1]!.to) throw new Error(`zones.angles boşluk/çakışma: ${a[i - 1]!.name}/${a[i]!.name}`);
  }
  if (c.court.threePointCornerX >= c.court.threePointRadius) throw new Error('court: köşe x < üçlük yarıçapı olmalı');
  return c;
}
