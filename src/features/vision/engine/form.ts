// OTOMATİK KOPYA: hoopsight/engine/src/form.ts @ 927d7d4. Elle düzenlemeyin; tools/app/sync_engine.sh ile güncelleyin.
// Brief §4.4: şut formu, hata odaklı. Motor formu puanlamaz; yalnız kesin hataları söyler.
// Girdi: şutörün bırakıştan önceki poz dizisi (COCO-17, görüntü pikseli) + bırakış anı ve topun yeri.
//
// Açı ölçümü (kamera çoğunlukla şutörün arkasında): görüntüdeki 2B açı, bakış yönündeki bükülmeyi göstermez (arkadan
// bükük kol düz çizgi gibi görünür). Bu yüzden her eklem için iki tahminin küçüğü alınır:
//   - 2B açı
//   - uzunluk tahmini: uçlar arası mesafe + segment boyları (pencerede görülen en uzun hâli), kosinüs kuralı
// Perspektif kısalması ikisini de yalnız "daha bükük" yönde yanıltır: hata kaçabilir, yanlış alarm çıkmaz.

export type FormErrorId = 'no_knee_bend' | 'two_hand_push' | 'no_elbow_bend';
export type Keypoint = [number, number, number];
export type PoseFrame = { t: number; kps: Keypoint[] };

export type FormConfig = {
  /** Eklem güveni bunun altındaysa görülmedi sayılır. */
  minKpConf: number;
  /** Bırakıştan önce bakılan süre (diz çökmesi). */
  windowMs: number;
  /** Ölçüm için gereken en az poz karesi (pencerede). */
  minFrames: number;
  /** En derin diz açısı bunun üstündeyse no_knee_bend. */
  kneeStraightDeg: number;
  /** Set noktasında (bilek omuz üstünde, bırakıştan önce) atış kolu dirseği bunun üstündeyse no_elbow_bend. */
  elbowStraightDeg: number;
  /** Set noktası aranan süre (bırakıştan geriye). */
  setWindowMs: number;
  /** İki elle itme: bırakışta iki bilek de topa bu kadar top genişliği yakın. */
  twoHandWristBall: number;
  /** İki elle itme: iki dirsek de son twoHandWindowMs içinde en az bu kadar açılmış. */
  twoHandExtendDeg: number;
  twoHandWindowMs: number;
  /** İki elle itme (simetri): iki bileğin yükseklik farkı en çok bu kadar top genişliği. */
  twoHandMaxWristDy: number;
  /** İki elle itme (simetri): iki bilek topun zıt yanlarında, her biri topa yatayda en az bu kadar top genişliği. */
  twoHandMinSideDx: number;
  /** İki elle itme (simetri): küçük yatay uzaklık / büyük yatay uzaklık en az bu oran. */
  twoHandMinSideRatio: number;
  /** Bırakışa en yakın poz bu kadar ms uzaktaysa iki el ölçülmez. */
  releaseMaxGapMs: number;
};

export const DEFAULT_FORM: FormConfig = {
  minKpConf: 0.3,
  windowMs: 1200,
  minFrames: 4,
  kneeStraightDeg: 160,
  elbowStraightDeg: 150,
  setWindowMs: 700,
  twoHandWristBall: 1.5,
  twoHandExtendDeg: 40,
  twoHandWindowMs: 250,
  twoHandMaxWristDy: 0.3,
  twoHandMinSideDx: 0.4,
  twoHandMinSideRatio: 0.75,
  releaseMaxGapMs: 80,
};

export type FormInfo = {
  /** En derin diz açısı (iki bacağın bükük olanı), derece. */
  kneeDeg?: number;
  /** Set noktasında atış kolu dirsek açısı. */
  elbowDeg?: number;
  /** Atış kolu: topa (bırakışta) yakın bilek. */
  arm?: 'l' | 'r';
  /** İki elle itme ölçüleri: iki dirseğin son pencerede açılması (sol, sağ), bileklerin yükseklik farkı (top
   *  genişliği), bileklerin topa yatay uzaklığı (top genişliği; sol, sağ; işaretli: - = topun solu). */
  twoHand?: { extendDeg: [number, number]; wristDy: number; sideDx: [number, number] };
  /** Pozu görülmediği için ölçülemeyen hatalar (hata sayılmaz). */
  unknown: FormErrorId[];
  frames: number;
  /** Tanı: bırakışa en yakın poz karesinin uzaklığı (ms) ve o karede bilek güvenleri (sol, sağ). */
  nearRelDt?: number;
  wristConf?: [number, number];
};

export type FormResult = { errors: { id: FormErrorId; conf: number }[]; info: FormInfo };

const K = { lSh: 5, rSh: 6, lEl: 7, rEl: 8, lWr: 9, rWr: 10, lHip: 11, rHip: 12, lKn: 13, rKn: 14, lAn: 15, rAn: 16 };

const dist = (a: Keypoint, b: Keypoint) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const deg = (r: number) => (r * 180) / Math.PI;

function angle2d(a: Keypoint, b: Keypoint, c: Keypoint): number {
  const ux = a[0] - b[0], uy = a[1] - b[1], vx = c[0] - b[0], vy = c[1] - b[1];
  const n = Math.hypot(ux, uy) * Math.hypot(vx, vy);
  return n > 0 ? deg(Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / n)))) : 180;
}

/** Kosinüs kuralıyla açı: segment boyları l1, l2 (en uzun görülen), uçlar arası d. */
function angleFromLengths(l1: number, l2: number, d: number): number {
  if (l1 <= 0 || l2 <= 0) return 180;
  const c = (l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2);
  return deg(Math.acos(Math.max(-1, Math.min(1, c))));
}

/** Yüzdelik (0–1), sıralı kopya üzerinden; boş dizide 0. */
function quantile(xs: number[], q: number): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))]!;
}

/** Bir eklemin (a-b-c) karelere göre açı tahmini; segment boyu pencerede görülen en uzun hâli (%90 yüzdelik). */
function jointSeries(frames: PoseFrame[], a: number, b: number, c: number, minConf: number): { t: number; deg: number }[] {
  const ok = frames.filter((f) => [a, b, c].every((i) => (f.kps[i]?.[2] ?? 0) >= minConf));
  if (!ok.length) return [];
  const l1 = quantile(ok.map((f) => dist(f.kps[a]!, f.kps[b]!)), 0.9);
  const l2 = quantile(ok.map((f) => dist(f.kps[b]!, f.kps[c]!)), 0.9);
  return ok.map((f) => {
    const pa = f.kps[a]!, pb = f.kps[b]!, pc = f.kps[c]!;
    return { t: f.t, deg: Math.min(angle2d(pa, pb, pc), angleFromLengths(l1, l2, dist(pa, pc))) };
  });
}

/** Eşikten uzaklığa göre güven: sınırda 0,5, `span` derece ötede 0,95. */
const confFromMargin = (margin: number, span: number) => Math.round(Math.min(0.95, 0.5 + (0.45 * margin) / span) * 100) / 100;

/**
 * Şut formu hataları (brief §4.4).
 * @param frames şutörün pozları (zaman sıralı); bırakıştan sonrası da olabilir, yok sayılır
 * @param release bırakış anı ve topun yeri, w = top genişliği (piksel)
 */
export function analyzeForm(frames: PoseFrame[], release: { t: number; x: number; y: number; w: number }, cfg: FormConfig = DEFAULT_FORM): FormResult {
  const pre = frames.filter((f) => f.t >= release.t - cfg.windowMs && f.t <= release.t + cfg.releaseMaxGapMs);
  const errors: FormResult['errors'] = [];
  const info: FormInfo = { unknown: [], frames: pre.length };
  const c = cfg.minKpConf;
  const seen = (f: PoseFrame, i: number) => (f.kps[i]?.[2] ?? 0) >= c;

  // Atış kolu: bırakışa en yakın karede topa yakın bilek
  let relF: PoseFrame | undefined;
  for (const f of pre) if (!relF || Math.abs(f.t - release.t) < Math.abs(relF.t - release.t)) relF = f;
  // Bırakış karesi: ±releaseMaxGapMs içinde bilekleri en iyi görünen (iki bilek görünen önce, sonra bırakışa yakın);
  // top elden çıkarken bilek bulanıklaşır ve tam o karede güven eşiğin altına düşebilir.
  const wristsSeen = (f: PoseFrame) => (seen(f, K.lWr) ? 1 : 0) + (seen(f, K.rWr) ? 1 : 0);
  const nearRel = pre.reduce<PoseFrame | undefined>((b, f) => {
    if (Math.abs(f.t - release.t) > cfg.releaseMaxGapMs || !wristsSeen(f)) return b;
    if (!b || wristsSeen(f) > wristsSeen(b) || (wristsSeen(f) === wristsSeen(b) && Math.abs(f.t - release.t) < Math.abs(b.t - release.t))) return f;
    return b;
  }, undefined);
  if (relF) {
    info.nearRelDt = Math.round(relF.t - release.t);
    info.wristConf = [Math.round((relF.kps[K.lWr]?.[2] ?? 0) * 100) / 100, Math.round((relF.kps[K.rWr]?.[2] ?? 0) * 100) / 100];
  }
  let arm: 'l' | 'r' | undefined;
  if (nearRel) {
    const dl = seen(nearRel, K.lWr) ? Math.hypot(nearRel.kps[K.lWr]![0] - release.x, nearRel.kps[K.lWr]![1] - release.y) : Infinity;
    const dr = seen(nearRel, K.rWr) ? Math.hypot(nearRel.kps[K.rWr]![0] - release.x, nearRel.kps[K.rWr]![1] - release.y) : Infinity;
    if (dl < Infinity || dr < Infinity) arm = dl <= dr ? 'l' : 'r';
  }
  if (arm) info.arm = arm;

  // 1) Diz: bırakıştan önceki en derin diz açısı (iki bacağın daha bükük olanı)
  const knees = [jointSeries(pre, K.lHip, K.lKn, K.lAn, c), jointSeries(pre, K.rHip, K.rKn, K.rAn, c)]
    .map((s) => s.filter((p) => p.t <= release.t))
    .filter((s) => s.length >= cfg.minFrames);
  if (!knees.length) info.unknown.push('no_knee_bend');
  else {
    const kneeDeg = Math.min(...knees.map((s) => Math.min(...s.map((p) => p.deg))));
    info.kneeDeg = Math.round(kneeDeg);
    if (kneeDeg >= cfg.kneeStraightDeg) errors.push({ id: 'no_knee_bend', conf: confFromMargin(kneeDeg - cfg.kneeStraightDeg, 180 - cfg.kneeStraightDeg) });
  }

  // 2) Dirsek: set noktası = bırakıştan önceki setWindowMs içinde atış bileğinin omuz üstünde olduğu kareler
  if (!arm) info.unknown.push('no_elbow_bend');
  else {
    const [sh, el, wr] = arm === 'l' ? [K.lSh, K.lEl, K.lWr] : [K.rSh, K.rEl, K.rWr];
    const setT = new Set(pre.filter((f) => f.t >= release.t - cfg.setWindowMs && f.t < release.t && seen(f, sh) && seen(f, wr)
      && f.kps[wr]![1] < f.kps[sh]![1]).map((f) => f.t));
    const s = jointSeries(pre, sh, el, wr, c).filter((p) => setT.has(p.t));
    if (s.length < 2) info.unknown.push('no_elbow_bend');
    else {
      const elbowDeg = Math.min(...s.map((p) => p.deg));
      info.elbowDeg = Math.round(elbowDeg);
      if (elbowDeg >= cfg.elbowStraightDeg) errors.push({ id: 'no_elbow_bend', conf: confFromMargin(elbowDeg - cfg.elbowStraightDeg, 180 - cfg.elbowStraightDeg) });
    }
  }

  // 3) İki elle itme. Arkadan bakışta destek kolu da topla birlikte yükselip açılır ve bilekler çoğu zaman aynı
  //    yüksekliktedir (tek elle atışta da), bu yüzden ayırt edici olan yatay simetri: tek elle atışta atış bileği topun
  //    altında (warmup: |dx| ≤ 0,25 top), destek bileği yanında (0,4–0,75); iki elle itmede iki bilek topun iki yanında
  //    eşit uzaklıkta. Ayrıca iki dirsek de son itişte açılıyor ve bilekler aynı yükseklikte. Destek elinin topta
  //    durması hata değildir. Pozitif örnekle doğrulanmadı (yalnız tek elle atan şutörlerde yanlış alarm ölçüldü).
  const arms = [[K.lSh, K.lEl, K.lWr], [K.rSh, K.rEl, K.rWr]] as const;
  const relOk = nearRel && [K.lWr, K.rWr].every((i) => seen(nearRel, i));
  const ext = relOk ? arms.map(([s, e, w]) => {
    const ser = jointSeries(pre, s, e, w, c).filter((p) => p.t >= release.t - cfg.twoHandWindowMs && p.t <= nearRel.t);
    const atRel = ser.find((p) => p.t === nearRel.t);
    return atRel && ser.length >= 2 ? atRel.deg - Math.min(...ser.map((p) => p.deg)) : undefined;
  }) : undefined;
  if (!relOk || !ext || ext.some((v) => v === undefined)) info.unknown.push('two_hand_push');
  else {
    const k = nearRel.kps;
    const [eL, eR] = ext as [number, number];
    const bw = Math.max(1, release.w);
    const wristDy = Math.abs(k[K.lWr]![1] - k[K.rWr]![1]) / bw;
    const dxL = (k[K.lWr]![0] - release.x) / bw, dxR = (k[K.rWr]![0] - release.x) / bw;
    const r2 = (v: number) => Math.round(v * 100) / 100;
    info.twoHand = { extendDeg: [Math.round(eL), Math.round(eR)], wristDy: r2(wristDy), sideDx: [r2(dxL), r2(dxR)] };
    const aL = Math.abs(dxL), aR = Math.abs(dxR);
    const lo = Math.min(aL, aR), hi = Math.max(aL, aR);
    const sides = dxL * dxR < 0 && lo >= cfg.twoHandMinSideDx && lo / hi >= cfg.twoHandMinSideRatio;
    const near = [K.lWr, K.rWr].every((w) => Math.hypot(k[w]![0] - release.x, k[w]![1] - release.y) / bw <= cfg.twoHandWristBall);
    const both = Math.min(eL, eR);
    if (near && sides && both >= cfg.twoHandExtendDeg && wristDy <= cfg.twoHandMaxWristDy) {
      // Güven: ölçülerin eşiğe en yakın olanı
      const m = Math.min((both - cfg.twoHandExtendDeg) / cfg.twoHandExtendDeg, 1 - wristDy / cfg.twoHandMaxWristDy,
        (lo - cfg.twoHandMinSideDx) / cfg.twoHandMinSideDx, (lo / hi - cfg.twoHandMinSideRatio) / (1 - cfg.twoHandMinSideRatio));
      errors.push({ id: 'two_hand_push', conf: confFromMargin(m, 1) });
    }
  }

  return { errors, info };
}
