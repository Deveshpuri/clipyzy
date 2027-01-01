import { StyleSheet, Text, View } from 'react-native';

import { Colors, Radius, Spacing } from '@/constants/colors';

export type NoticeTone = 'info' | 'success' | 'warning' | 'danger';

const TONE_COLOR: Record<NoticeTone, string> = {
  info: Colors.accent,
  success: Colors.success,
  warning: Colors.warning,
  danger: Colors.danger,
};

const TONE_GLYPH: Record<NoticeTone, string> = {
  info: 'ℹ',
  success: '✓',
  warning: '⚠',
  danger: '✕',
};

type Props = {
  tone: NoticeTone;
  title: string;
  message?: string;
};

/** Inline status callout — used for the instant-split and re-encode notices. */
export function NoticeCard({ tone, title, message }: Props) {
  const color = TONE_COLOR[tone];
  return (
    <View style={[styles.card, { borderColor: color }]}>
      <Text style={[styles.title, { color }]}>
        {TONE_GLYPH[tone]} {title}
      </Text>
      {message && <Text style={styles.message}>{message}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderLeftWidth: 3,
    padding: Spacing.md,
    gap: Spacing.xs,
  },
  title: { fontSize: 13, fontWeight: '700' },
  message: { color: Colors.textSecondary, fontSize: 12, lineHeight: 17 },
});
