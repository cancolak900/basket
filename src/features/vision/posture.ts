// Telefonun duruşu (yatay / dik / düz), ivmeölçerden. Oyun ekranı yataya kilitli olduğundan işletim sisteminin ekran
// yönü telefon dik dursa da "yatay" der: duruş doğrudan yerçekimi yönünden bulunur. React Native'e bağımlı değil (test).
//
// Eksenler (iOS işareti, g birimi): x telefonun kısa kenarı boyunca sağa, y uzun kenarı boyunca yukarı, z ekrandan dışarı.
// Okunan vektör aşağıyı gösterir: dik dururken y ≈ -1, ekran yukarı düz yatarken z ≈ -1. Android'de expo-sensors ters
// işaretli verir (bkz. gravityFromSensor).

export type Posture = 'landscape' | 'portrait' | 'flat';
export type Gravity = { x: number; y: number; z: number };

export const POSTURE = {
  /** Ekrana dik bileşen bundan büyükse telefon düz yatıyor (uyarı yok). */
  flatZ: 0.85,
  /** Ekran düzlemindeki yerçekiminin kısa kenardan açısı (0° yatay, 90° dik): dik sayılmak için girme / çıkma eşiği. */
  enterDeg: 55,
  leaveDeg: 35,
  /** Yeni duruşun kabulü için kesintisiz süre (ms): kurarken elde çevirmek uyarıyı yakıp söndürmesin. */
  holdMs: 1000,
};

/** expo-sensors değerini iOS işaretine çevirir (Android'de ters). */
export function gravityFromSensor(g: Gravity, platform: string): Gravity {
  return platform === 'android' ? { x: -g.x, y: -g.y, z: -g.z } : g;
}

/** Tek ölçümden duruş (önceki duruşa göre gecikmeli eşik); hareket varsa (|g| ≠ 1) null. */
export function rawPosture(g: Gravity, prev: Posture | null, o = POSTURE): Posture | null {
  const n = Math.hypot(g.x, g.y, g.z);
  if (n < 0.5 || n > 1.5) return null;
  if (Math.abs(g.z) / n > o.flatZ) return 'flat';
  const deg = (Math.atan2(Math.abs(g.y), Math.abs(g.x)) * 180) / Math.PI;
  if (prev === 'portrait') return deg < o.leaveDeg ? 'landscape' : 'portrait';
  return deg > o.enterDeg ? 'portrait' : 'landscape';
}

/** Ölçüm akışından kararlı duruş: aday `holdMs` boyunca kesintisiz sürünce kabul edilir. */
export class PostureFilter {
  state: Posture | null = null;
  private cand: Posture | null = null;
  private since = 0;
  readonly o: typeof POSTURE;

  constructor(o = POSTURE) {
    this.o = o;
  }

  push(g: Gravity, tMs: number): Posture | null {
    const p = rawPosture(g, this.state, this.o);
    if (!p) return this.state;
    if (p === this.state) {
      this.cand = null;
      return this.state;
    }
    if (p !== this.cand) {
      this.cand = p;
      this.since = tMs;
    }
    // İlk karar beklemeden (uygulama açılırken telefon zaten bir duruşta)
    if (this.state === null || tMs - this.since >= this.o.holdMs) {
      this.state = p;
      this.cand = null;
    }
    return this.state;
  }
}

/**
 * Yatay kilitli ekranda, telefonu tutan kişinin düz okuyacağı içerik dönüşü (derece, saat yönü, 90'ın katı).
 * `interface`: ekranın yatay yönü; 'left' = cihazın üstü ekranın sağında (UIInterfaceOrientationLandscapeLeft).
 */
export function uprightRotation(g: Gravity, iface: 'left' | 'right'): number {
  // Yerçekiminin ekran koordinatlarındaki yönü (x sağ, y aşağı)
  const sx = iface === 'left' ? g.y : -g.y;
  const sy = iface === 'left' ? g.x : -g.x;
  if (Math.hypot(sx, sy) < 0.3) return 0; // düz: yön belirsiz
  // İçeriğin "aşağısı" (0, 1) θ kadar dönünce (-sin θ, cos θ) yerçekimine hizalanmalı
  const deg = (Math.atan2(-sx, sy) * 180) / Math.PI;
  return ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
}
