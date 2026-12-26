import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui/text';
import { useTheme } from '@/theme/theme-provider';

import { summarizeSession, type Spread } from './engine';
import { useShotLog } from './shot-log';
import { fmtSec, formLabel, missKindLabel } from './vision-overlay';

// Sonuç ekranının "Şut analizi" bölümü (deneysel kamera motoru): ortalama açı ve bırakış (± tutarlılık), giriş açısı,
// form uyarısı, ıska nedenleri ve form hataları dağılımı. Ölçülemeyen parça gösterilmez.

export function ShotAnalysis() {
  const { t } = useTranslation();
  const events = useShotLog((s) => s.events);
  if (!events.length) return null;
  const s = summarizeSession(events);
  const { angleDeg, releaseMs, entryAngleDeg } = s.release;
  const formErrShots = events.filter((e) => e.form?.length).length;
  const misses = s.misses.kinds.map((k) => ({ label: missKindLabel(k.kind), n: k.count }));
  const forms = s.form.errors.map((f) => ({ label: formLabel(f.id), n: f.count }));
  const hasNumbers = angleDeg || releaseMs || entryAngleDeg || s.form.measured;
  if (!hasNumbers && !misses.length && !forms.length) return null;

  return (
    <View style={styles.wrap}>
      <Text variant="label/s" color="text/secondary">
        {t('drill.shotAnalysis')}
      </Text>
      {angleDeg || releaseMs ? (
        <View style={styles.row}>
          {angleDeg ? <Stat label={t('drill.avgAngle')} value={`${Math.round(angleDeg.mean)}°`} note={sd(angleDeg, (x) => `±${Math.round(x)}°`)} /> : null}
          {releaseMs ? (
            <Stat label={t('drill.avgRelease')} value={fmtSec(releaseMs.mean)} note={`sn${sd(releaseMs, (x) => ` ±${fmtSec(x)}`)}`} />
          ) : null}
        </View>
      ) : null}
      {entryAngleDeg || s.form.measured ? (
        <View style={styles.row}>
          {entryAngleDeg ? <Stat label={t('drill.entryAngle')} value={`${Math.round(entryAngleDeg.mean)}°`} /> : null}
          {s.form.measured ? (
            <Stat label={t('drill.formWarnings')} value={`${formErrShots}/${s.form.measured}`} note={t('drill.shotUnit')} />
          ) : null}
        </View>
      ) : null}
      {misses.length ? <Bars title={t('drill.missesTitle', { count: s.misses.total })} rows={misses} max={s.misses.total} /> : null}
      {forms.length ? <Bars title={t('drill.formTitle')} rows={forms} max={s.form.measured} /> : null}
    </View>
  );
}

/** Tek şutta yayılım anlamsız: ± yalnızca 2+ ölçümde. */
const sd = (s: Spread, f: (x: number) => string) => (s.n >= 2 ? f(s.sd) : '');

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.stat, { backgroundColor: colors['surface/sunken'], borderColor: colors['border/subtle'] }]}>
      <Text variant="label/xs" color="text/tertiary">
        {label}
      </Text>
      <View style={styles.baseline}>
        <Text variant="numeric">{value}</Text>
        {note ? (
          <Text variant="label/xs" color="text/tertiary">
            {note}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function Bars({ title, rows, max }: { title: string; rows: { label: string; n: number }[]; max: number }) {
  const { colors } = useTheme();
  return (
    <View style={styles.bars}>
      <Text variant="label/s" color="text/secondary">
        {title}
      </Text>
      {rows.map((r) => (
        <View key={r.label} style={styles.bar}>
          <Text variant="body/m" style={styles.barName} numberOfLines={1}>
            {r.label}
          </Text>
          <View style={[styles.track, { backgroundColor: colors['surface/sunken'] }]}>
            <View style={[styles.fill, { width: `${Math.min(100, (r.n / Math.max(max, 1)) * 100)}%`, backgroundColor: colors['brand/primary'] }]} />
          </View>
          <Text variant="label/m" color="text/secondary" style={styles.barN}>
            {String(r.n)}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  row: { flexDirection: 'row', gap: 8 },
  stat: { flex: 1, gap: 2, padding: 12, borderWidth: 1 },
  baseline: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  bars: { gap: 8 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  barName: { width: 150 },
  track: { flex: 1, height: 8 },
  fill: { height: 8 },
  barN: { width: 22, textAlign: 'right' },
});
