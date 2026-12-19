// OTOMATİK KOPYA: hoopsight/engine/src/debuglog.ts @ 927d7d4. Elle düzenlemeyin; tools/app/sync_engine.sh ile güncelleyin.
// Şut hata kaydı (ShotDebugLog, brief §9.5): kararın nedeni ve "ölçülemedi" alanlarının nedeni. Motor seçeneği
// `debug: true` iken her şut olayında `debug` alanı dolar; kapalıyken hiç hesaplanmaz (telefonda maliyet yok).

/** Basket/ıska kararını veren kural (stepRim). */
export type DecisionRule =
  | 'cross_inside' // top çember ortası hizasını çemberin içinden geçti
  | 'cross_outside' // ... dışından geçti
  | 'cross_gap' // top çemberin üstünde kayboldu, çemberin hemen altında geri geldi; geçiş boşluktan hesaplandı
  | 'net_after_lost' // top kayboldu; son görüldüğü yer çember hizasında, iniyor ve file oynadı
  | 'net_after_jump' // top görünmezken sıçradı (fileden yere); öncesi çember hizasında ve file oynadı
  | 'ball_lost' // top kayboldu, file kuralı tutmadı
  | 'jump_lost' // top sıçradı, file kuralı tutmadı
  | 'rim_timeout'; // top çemberin üstünde kaldı, süre doldu

/** Bırakma ölçülerinin nerede durduğu (release.ts); ilk eksik adım. */
export type ReleaseSkip =
  | 'no_release' // bırakış (topun oyuncu kutusundan çıkışı) bulunamadı
  | 'not_jump_shot' // turnike/smaç: ölçülmez
  | 'no_calibration'
  | 'release_jump' // bırakıştan hemen sonra iz kopuk (başka top ya da yükseliş görülmedi: top kadraj üstünden çıktı)
  | 'short_trail' // bırakıştan sonra < 5 iz noktası
  | 'apex_below_ring' // top halka hizasının üstüne çıkmadı
  | 'short_descent' // tepeden sonra < 3 nokta (top erken kayboldu ya da sekti)
  | 'bad_fit' // parabol açılmıyor (a ≤ 0) ya da halka hizasını kesmiyor
  | 'flight_out_of_range' // uçuş süresi 0,3–3 sn dışında
  | 'no_feet' // ayak noktası yok: yükseklik ölçülemez
  | 'height_out_of_range' // bırakış yüksekliği aralık dışında
  | 'apex_mismatch'; // fizik tepe / görüntü tepe tutarsız

export type ReleaseDiag = {
  skip?: ReleaseSkip;
  /** Bırakma süresi yoksa: toplama anı (en alçak nokta) bulunamadı; kaynak bilekler mi top mu denendi. */
  gather?: 'wrists' | 'ball' | 'none';
  apexRatio?: number;
  /** Bırakıştan sonraki ilk adımda süreklilik bozuldu. */
  relJump?: boolean;
  /** Bırakış kaynağı: pozdan (top yükselişte görülmedi) ve pozla da ölçülemediyse nedeni. */
  relSource?: 'pose';
  poseSkip?: ReleaseSkip;
  postPts?: number;
  descentPts?: number;
  flightMs?: number;
  heightM?: number;
};

export type FormSkip = 'not_jump_shot' | 'no_poses' | 'no_release' | 'no_shooter_chain' | 'too_few_frames';

export type ShotDebug = {
  decision: {
    rule: DecisionRule;
    /** Şut tepe görülmeden başladı (yükselen top kayboldu, çemberin içinde halka hizasında geri geldi). */
    gapEntry?: boolean;
    /** Çember genişliği (piksel); diğer ölçüler bu cinsten. */
    rimW: number;
    rim: { x1: number; y1: number; x2: number; y2: number };
    /** Geçiş noktasının çember merkezine yatay uzaklığı / rimW (yalnız cross_* kurallarında). */
    crossDx?: number;
    /** File hareketi (çember kutusu alt kenarı sapması / rimW) ve eşiği. */
    netMax: number;
    netMotionMin: number;
    /** Çemberin üstüne çıkıştan karara geçen süre ve top son görüleli geçen süre (ms). */
    aboveMs: number;
    lostMs: number;
    /** Kararda kullanılan eşikler. */
    minConfidence: number;
    rimTimeoutMs: number;
    ballLostMs: number;
    /** Boyut kapısından geçen / tüm top noktaları (şut penceresi). */
    trackPts: number;
    trackPtsOk: number;
  };
  release: ReleaseDiag;
  form: { skip?: FormSkip; frames?: number; unknown?: string[] };
  /** Kullanılan kaynaklar: poz kare sayısı, oyuncu kutusu karesi, ayak kaynağı. */
  inputs: { poseFrames: number; playerFrames: number; feet: 'input' | 'ankles' | 'box' | 'none' };
};

/** Kısa insan okunur özet (canlı site ve rapor). */
export function debugSummary(d: ShotDebug): string[] {
  const r2 = (x: number) => Math.round(x * 100) / 100;
  const out = [
    `karar: ${d.decision.rule}${d.decision.crossDx !== undefined ? ` (merkezden ${r2(d.decision.crossDx)} w)` : ''}`,
    `file: ${r2(d.decision.netMax)} (eşik ${d.decision.netMotionMin}) · üstte ${d.decision.aboveMs} ms · top kayıp ${d.decision.lostMs} ms`,
    `top noktası: ${d.decision.trackPtsOk}/${d.decision.trackPts} (boyut kapısı)`,
  ];
  const rl = d.release;
  out.push(`bırakış ölçüsü: ${rl.relSource === 'pose' ? '(bırakış pozdan) ' : ''}${rl.skip ?? 'tamam'}${rl.apexRatio !== undefined ? ` · tepe oranı ${rl.apexRatio}` : ''}${rl.gather === 'none' ? ' · toplama anı yok' : ''}`);
  out.push(`form: ${d.form.skip ?? 'tamam'}${d.form.unknown?.length ? ` · bilinmiyor: ${d.form.unknown.join(', ')}` : ''}`);
  out.push(`girdi: poz ${d.inputs.poseFrames} kare · oyuncu ${d.inputs.playerFrames} kare · ayak ${d.inputs.feet}`);
  return out;
}
