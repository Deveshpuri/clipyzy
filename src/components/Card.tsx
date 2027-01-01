import type { PropsWithChildren } from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { Colors, Radius, Spacing } from '@/constants/colors';

type Props = PropsWithChildren<{
  title?: string;
  subtitle?: string;
  style?: ViewStyle;
}>;

/** Standard content surface: 16px radius, hairline border, generous padding. */
export function Card({ title, subtitle, children, style }: Props) {
  return (
    <View style={[styles.card, style]}>
      {title && <Text style={styles.title}>{title}</Text>}
      {subtitle && <Text style={styles.subtitle}>{subtitle}</Text>}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.md,
    gap: Spacing.xs,
  },
  title: { color: Colors.text, fontSize: 15, fontWeight: '700' },
  subtitle: { color: Colors.textSecondary, fontSize: 12 },
});
