import { StyleSheet, Text, View } from 'react-native';

import { Colors, Spacing } from '@/constants/colors';

export const WORKFLOW_STEPS = ['Import', 'Split', 'Format', 'Preview'] as const;
export type WorkflowStep = (typeof WORKFLOW_STEPS)[number];

type Props = { current: WorkflowStep };

/** `●────●────○────○` progress rail shown across the four workflow screens. */
export function WorkflowSteps({ current }: Props) {
  const currentIndex = WORKFLOW_STEPS.indexOf(current);

  // One column per step, each holding its own dot and label, so the two cannot drift
  // apart. The rail is drawn as half-lines either side of the dot.
  return (
    <View style={styles.row}>
      {WORKFLOW_STEPS.map((step, index) => (
        <View key={step} style={styles.column}>
          <View style={styles.rail}>
            <View style={[styles.line, index === 0 && styles.lineHidden, index <= currentIndex && styles.lineActive]} />
            <View
              style={[styles.dot, index <= currentIndex && styles.dotActive, index === currentIndex && styles.dotCurrent]}
            />
            <View
              style={[
                styles.line,
                index === WORKFLOW_STEPS.length - 1 && styles.lineHidden,
                index < currentIndex && styles.lineActive,
              ]}
            />
          </View>
          <Text style={[styles.label, index === currentIndex && styles.labelCurrent]}>{step}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  column: { flex: 1, gap: Spacing.xs },
  rail: { flexDirection: 'row', alignItems: 'center', height: 10 },
  dot: { width: 7, height: 7, borderRadius: 999, backgroundColor: Colors.disabled },
  dotActive: { backgroundColor: Colors.accent },
  dotCurrent: { width: 10, height: 10 },
  line: { flex: 1, height: 2, backgroundColor: Colors.disabled },
  lineActive: { backgroundColor: Colors.accent },
  lineHidden: { opacity: 0 },
  label: { color: Colors.textMuted, fontSize: 11, textAlign: 'center' },
  labelCurrent: { color: Colors.accent, fontWeight: '700' },
});
