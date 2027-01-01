import { Pressable, StyleSheet, Text } from 'react-native';

import { ButtonHeight, Colors, Radius, Spacing } from '@/constants/colors';

type Props = {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  /** `secondary` is the quieter partner to a primary CTA; `danger` is destructive. */
  variant?: 'primary' | 'secondary' | 'danger';
};

export function PrimaryButton({ title, onPress, disabled, variant = 'primary' }: Props) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [
        styles.button,
        variant === 'secondary' && styles.buttonSecondary,
        variant === 'danger' && styles.buttonDanger,
        pressed &&
          !disabled &&
          (variant === 'primary'
            ? styles.buttonPressed
            : variant === 'secondary'
              ? styles.secondaryPressed
              : styles.dangerPressed),
        disabled && styles.buttonDisabled,
      ]}
    >
      <Text
        style={[
          styles.label,
          variant === 'secondary' && styles.labelSecondary,
          disabled && styles.labelDisabled,
        ]}
      >
        {title}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    backgroundColor: Colors.accent,
    minHeight: ButtonHeight,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonSecondary: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  buttonDanger: { backgroundColor: Colors.danger },
  buttonPressed: { backgroundColor: Colors.accentPressed },
  secondaryPressed: { backgroundColor: Colors.surfaceElevated },
  dangerPressed: { opacity: 0.8 },
  buttonDisabled: { backgroundColor: Colors.disabled },
  label: {
    color: Colors.accentText,
    fontWeight: '700',
    fontSize: 15,
    textAlign: 'center',
  },
  labelSecondary: { color: Colors.text },
  labelDisabled: { color: Colors.textMuted },
});
