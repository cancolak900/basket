import Svg, { Circle, G, Path, Rect } from 'react-native-svg';

import { useTheme } from '@/theme/theme-provider';

export type CourtDiagramKind = 'star' | 'step-back' | 'world-tour' | 'sixty';

// FIBA yarım saha, metre -> birim: saha genişliği 15 m = 56 birim (x 4..60), dip çizgi y=4.
const K = 56 / 15;
const BY = 4;
const HX = 32;
const HY = BY + 1.575 * K; // pota merkezi dip çizgiden 1,575 m
const R3 = 6.75 * K; // üçlük yayı yarıçapı 6,75 m
const CX = 6.6 * K; // köşe üçlük çizgisi merkezden 6,6 m (yan çizgiden 0,9 m)
const JY = BY + 2.99 * K; // köşedeki düz kısım dip çizgiden 2,99 m
const PW = (4.9 * K) / 2; // boyalı alan 4,9 m genişlik
const PL = BY + 5.8 * K; // boyalı alan 5,8 m uzunluk (serbest atış çizgisi)
const BB = BY + 1.2 * K; // panya dip çizgiden 1,2 m
const BW = (1.8 * K) / 2; // panya 1,8 m genişlik
const RING = 2.2; // çember okunur olsun diye büyütüldü (gerçekte 0,225 m)

const f = (n: number) => n.toFixed(2);
/** Potadan `d` uzaklıkta, `deg` açısında nokta (0 = sağ, 90 = sahaya doğru). */
const at = (d: number, deg: number): [number, number] => {
  const r = (deg * Math.PI) / 180;
  return [HX + d * Math.cos(r), HY + d * Math.sin(r)];
};
const threeLine = (fromY: number) =>
  `M${f(HX - CX)} ${fromY} V${f(JY)} A${f(R3)} ${f(R3)} 0 0 0 ${f(HX + CX)} ${f(JY)} V${fromY}`;

const COURT = {
  baseline: `M4 ${BY} H60`,
  paint: `M${f(HX - PW)} ${BY} V${f(PL)} H${f(HX + PW)} V${BY}`,
  three: threeLine(BY),
  board: `M${f(HX - BW)} ${f(BB)} H${f(HX + BW)}`,
};

const STAR_MID = [10, 50, 90, 130, 170].map((a) => at(14, a));
const STAR_THREE: [number, number][] = [[HX + CX, 12], at(R3, 50), at(R3, 90), at(R3, 130), [HX - CX, 12]];
const WORLD: [number, number][] = [[HX - CX, 11], at(R3, 135), at(R3, 90), at(R3, 45), [HX + CX, 11]];
const STEPS = [8, 14, 19.7, R3].map((d) => at(d, 55));

/** Kronometre: merkez serbest atış çizgisinde; ibre ve dolan dilim 12'den saat yönünde 120°. */
const SW = { r: 6.5, cx: HX, cy: PL };
const SW_IN = SW.r - 2.2;
const SW_HAND: [number, number] = [SW.cx + SW_IN * Math.cos(Math.PI / 6), SW.cy + SW_IN * Math.sin(Math.PI / 6)];

type Props = { kind: CourtDiagramKind; width?: number };

/** İdman oyunları için yarım saha şeması: soluk saha çizgileri, parlak şut noktaları. */
export function CourtDiagram({ kind, width = 88 }: Props) {
  const { colors } = useTheme();
  const c = colors['state/success'];
  const bg = colors['surface/raised'];
  const dot = (p: [number, number], r = 2.6, o = 1, key?: string | number) => (
    <Circle key={key} cx={p[0]} cy={p[1]} r={r} fill={c} fillOpacity={o} />
  );

  return (
    <Svg width={width} height={(width * 40) / 64} viewBox="0 0 64 40" accessibilityElementsHidden importantForAccessibility="no">
      <G fill="none" stroke={c} strokeOpacity={0.35} strokeWidth={1.4} strokeLinecap="round">
        <Path d={COURT.baseline} />
        <Path d={COURT.paint} />
        <Path d={COURT.three} />
        <Path d={COURT.board} />
      </G>
      <Circle cx={HX} cy={HY} r={RING} fill="none" stroke={c} strokeOpacity={kind === 'sixty' ? 0.35 : 1} strokeWidth={1.4} />

      {kind === 'star' ? (
        <>
          {STAR_MID.map((p, i) => dot(p, 2.2, 1, `m${i}`))}
          {STAR_THREE.map((p, i) => dot(p, 2.6, 1, `t${i}`))}
        </>
      ) : null}

      {kind === 'world-tour' ? (
        <>
          <Path d={threeLine(11)} fill="none" stroke={c} strokeWidth={1.6} strokeLinecap="round" />
          {WORLD.map((p, i) => dot(p, 3, 1, i))}
        </>
      ) : null}

      {kind === 'step-back' ? (
        <>
          <Path
            d={`M${f(STEPS[0]![0])} ${f(STEPS[0]![1])} L${f(STEPS[3]![0])} ${f(STEPS[3]![1])}`}
            stroke={c}
            strokeWidth={1.2}
            strokeDasharray="2 2.4"
          />
          {STEPS.map((p, i) => dot(p, 1.8 + i * 0.5, 0.45 + i * 0.18, i))}
        </>
      ) : null}

      {kind === 'sixty' ? (
        <>
          <Rect x={SW.cx - 2.2} y={SW.cy - SW.r - 4.2} width={4.4} height={2.2} rx={0.8} fill={c} />
          <Path d={`M${SW.cx} ${SW.cy - SW.r - 2} V${SW.cy - SW.r}`} stroke={c} strokeWidth={1.6} />
          <Circle cx={SW.cx} cy={SW.cy} r={SW.r} fill={bg} stroke={c} strokeWidth={1.8} />
          <Path
            d={`M${SW.cx} ${SW.cy} L${SW.cx} ${f(SW.cy - SW_IN)} A${f(SW_IN)} ${f(SW_IN)} 0 0 1 ${f(SW_HAND[0])} ${f(SW_HAND[1])} Z`}
            fill={c}
            fillOpacity={0.3}
          />
          {[0, 90, 180, 270].map((a) => {
            const r = (a * Math.PI) / 180;
            const [ux, uy] = [Math.cos(r), Math.sin(r)];
            return (
              <Path
                key={a}
                d={`M${f(SW.cx + ux * (SW.r - 1.2))} ${f(SW.cy + uy * (SW.r - 1.2))} L${f(SW.cx + ux * (SW.r - 2.6))} ${f(SW.cy + uy * (SW.r - 2.6))}`}
                stroke={c}
                strokeWidth={1.1}
                strokeLinecap="round"
              />
            );
          })}
          <Path d={`M${SW.cx} ${SW.cy} L${f(SW_HAND[0])} ${f(SW_HAND[1])}`} stroke={c} strokeWidth={1.5} strokeLinecap="round" />
          <Circle cx={SW.cx} cy={SW.cy} r={1.3} fill={c} />
        </>
      ) : null}
    </Svg>
  );
}
