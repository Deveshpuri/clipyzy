import { StyleSheet, Text, View } from 'react-native';

import { Colors, Radius, Spacing } from '@/constants/colors';

export type StatusTone = 'neutral' | 'progress' | 'waiting' | 'success' | 'danger';

const TONE_COLOR: Record<StatusTone, string> = {
  neutral: Colors.textMuted,
  progress: Colors.accent,
  waiting: Colors.warning,
  success: Colors.success,
  danger: Colors.danger,
};

type Props = {
  label: string;
  tone: StatusTone;
  /** Glyph before the label — ● running, ✓ done, ■ stopped. */
  glyph?: string;
};

export function StatusPill({ label, tone, glyph = '●' }: Props) {
  const color = TONE_COLOR[tone];
  return (
    <View style={[styles.pill, { borderColor: color }]}>
      <Text style={[styles.text, { color }]}>
        {glyph} {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    borderWidth: 1,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 3,
  },
  text: { fontSize: 11, fontWeight: '700' },
});
