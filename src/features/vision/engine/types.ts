/* eslint-disable @typescript-eslint/array-type -- hoopsight kod stili */
// OTOMATİK KOPYA: hoopsight/engine/src/types.ts @ 927d7d4. Elle düzenlemeyin; tools/app/sync_engine.sh ile güncelleyin.
// Brief §9.2–9.3 veri tipleri. Bağımlılıksız; worklet, Node ve web'de aynı.

export type Vec2 = { x: number; y: number };

export type ZoneCode =
  | 'SOL_KOSE_3' | 'SOL_KANAT_3' | 'TEPE_3' | 'SAG_KANAT_3' | 'SAG_KOSE_3'
  | 'SOL_KOSE_2' | 'SOL_KANAT_2' | 'TEPE_2' | 'SAG_KANAT_2' | 'SAG_KOSE_2'
  | 'SERBEST';

export type ShotType = 'jump_shot' | 'layup' | 'dunk' | 'free_throw' | 'tip_in';
export type LineState = 'behind' | 'uncertain' | 'on_or_inside';
export type Violation =
  | 'line_touch' | 'zone_uncertain' | 'zone_not_allowed' | 'ft_line_cross' | 'player_lost' | 'camera_moved';
export type Ambiguity =
  | 'rim_depth' | 'line_uncertain' | 'player_lost' | 'ball_lost' | 'zone_boundary' | 'no_calibration' | 'no_feet';

/** Görüntü pikselinde tespit (dedektör çıktısı, letterbox'tan geri ölçeklenmiş). */
export type Detection = { cls: string; score: number; x1: number; y1: number; x2: number; y2: number };

/** Bir oyuncunun pozu: kutusu ve 17 eklem [x, y, güven] (COCO sırası; 15 sol, 16 sağ ayak bileği). */
export type Pose = { box: { x1: number; y1: number; x2: number; y2: number }; kps: Array<[number, number, number]> };

/** Kare başına motor girdisi (§9.2). */
export type FrameInput = {
  /** Oyun başından ms. */
  t: number;
  detections: Detection[];
  /** Şutörün ayak noktaları (görüntü pikseli): taban/ayak ucu; P5 çıktısı. */
  feet?: Vec2[];
  /** Oyuncu pozları (RTMPose, COCO 17 eklem; görüntü pikseli + güven). Varsa şutörün ayakları ayak bileklerinden. */
  poses?: Pose[];
  /** P8 görüntü örtme testi sonucu (varsa). */
  lineObservation?: LineState;
  /** IMU özeti: son kareden beri dönüş (derece). */
  imu?: { rotDeg: number };
  /** P9: statik arka plan noktalarının ortalama kayması (piksel). */
  driftPx?: number;
};

/** Kalibrasyon: görüntü -> saha (metre) homografisi ve çember. */
export type Calibration = {
  /** P4 saha kalibrasyonu (pota altı + ivmeölçer). Varsa 2/3 kararı mesafeyle verilir (§4.1). */
  court?: import('./calibration').CourtCalibration;
  /** P8 üçlük yayı (görüntü pikseli). Varsa 2/3 kararı önce çizgiye göre, kalibrasyonsuz (§4.1, karar 2026-12-15). */
  threeArc?: import('./lines').ThreeArc;
  /** 3x3, satır öncelikli, görüntü pikseli -> saha metre. */
  H: number[];
  /** Çember kutusu (görüntü pikseli). */
  rim: { x1: number; y1: number; x2: number; y2: number };
  imageWidth: number;
  imageHeight: number;
};

export type ShotEvent = {
  t: number;
  shotType: ShotType;
  zone: ZoneCode | null;
  valid: boolean;
  violation?: Violation;
  made: boolean;
  conf: { made: number; zone: number; player: number };
  line: LineState;
  /** §4.1: 2, 3 ya da null (belirsiz). Saha kalibrasyonu ve ayak noktası yoksa alan yok. */
  points?: 2 | 3 | null;
  pointsMethod?: 'distance' | 'line';
  /** Potaya en yakın ayağın mesafesi (metre) ve kullanılan bant. */
  distanceM?: number;
  bandM?: number;
  ambiguity?: Ambiguity[];
  /** Atış anındaki iki ayak noktası (saha, metre). */
  feet: Vec2[];
  /** Şutörün ayak noktaları görüntüde (piksel) ve alındıkları an (ms); ekranda gösterim ve doğrulama için. */
  shooter?: { t: number; feetPx: Vec2[] };
  /** Brief §4.2 şut konumu (saha kalibrasyonu varsa: pota altı adımı ya da üçlük yayı). null = sınırda, belirsiz. */
  /** §4.3 atış türü ölçüleri (çember genişliği cinsinden; hata ayıklama ve eşik ayarı için). */
  shotTypeInfo?: import('./shottype').ShotTypeFeatures & { near: boolean };
  position?: { code: import('./positions').PositionCode | null; angleDeg: number; distanceM: number; source: 'under_rim' | 'arc' };
  /** Bırakma açısı/hızı/yüksekliği ve bırakma süresi (Ball AI tarzı ölçüler). */
  release?: import('./release').ReleaseMetrics;
  /** §4.4 form hataları; boş dizi = belirgin hata yok, alan yok = ölçülemedi (poz yok / turnike / smaç). */
  form?: { id: import('./form').FormErrorId; conf: number }[];
  /** Form ölçüleri (açılar) ve ölçülemeyen hatalar (unknown, hata sayılmaz). */
  formInfo?: import('./form').FormInfo;
  /** Çizim için şutun top izi (bırakıştan sonuca; filled = kayıp karede parabolle doldurulmuş). */
  trail?: import('./balltrack').TrailPoint[];
  /** Iskanın nedeni (yalnız ıskada): hava topu, sağ/sol, çemberden döndü, kısa/uzun ya da bilinmiyor. */
  miss?: import('./miss').MissInfo;
  /** Hata kaydı: kararın ve ölçülemeyen alanların nedeni (yalnız motor `debug` seçeneği açıkken). */
  debug?: import('./debuglog').ShotDebug;
  /** Saha düzleminde 20–40 noktalık top izi + parabol (görüntü düzleminde y = a t² + b t + c). */
  track: { pts: Array<[number, number, number]>; parabola?: [number, number, number] };
};
