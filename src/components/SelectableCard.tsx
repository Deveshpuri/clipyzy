import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Radius, Spacing } from '@/constants/colors';

type Props = {
  label: string;
  description?: string;
  /** Small tag in the corner, e.g. "Recommended". */
  badge?: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
};

/**
 * A large tap target for choices that are genuinely different in kind — split mode,
 * aspect ratio — where a segmented control would make them read as interchangeable.
 */
export function SelectableCard({ label, description, badge, selected, onPress, disabled }: Props) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ selected, disabled: !!disabled }}
      style={[styles.card, selected && styles.cardSelected, disabled && styles.cardDisabled]}
    >
      <View style={styles.header}>
        <Text style={[styles.label, selected && styles.labelSelected]}>{label}</Text>
        {badge && (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{badge}</Text>
          </View>
        )}
      </View>
      {description && <Text style={styles.description}>{description}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderRadius: Radius.md,
    borderWidth: 1.5,
    borderColor: Colors.border,
    padding: Spacing.md,
    gap: Spacing.xs,
    minHeight: 64,
    justifyContent: 'center',
  },
  cardSelected: { borderColor: Colors.accent, backgroundColor: Colors.accentSoft },
  cardDisabled: { opacity: 0.4 },
  // Wraps: in a three-across row the "Recommended" tag does not fit beside the label.
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.xs },
  label: { color: Colors.text, fontSize: 14, fontWeight: '700', letterSpacing: 0.3 },
  labelSelected: { color: Colors.accent },
  description: { color: Colors.textSecondary, fontSize: 11, lineHeight: 15 },
  badge: {
    backgroundColor: Colors.accent,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 2,
  },
  badgeText: { color: Colors.accentText, fontSize: 10, fontWeight: '700' },
});
