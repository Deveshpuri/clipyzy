import { StyleSheet, Text, View } from 'react-native';

import { Colors, Radius, Spacing } from '@/constants/colors';

/** Cap on drawn bars: past this the strip reads as texture, not information. */
const MAX_BARS = 28;

type Props = {
  /** Clip lengths in seconds. Widths are drawn proportionally. */
  durations: number[];
};

/**
 * Compact proof of how the video divides up. With Fixed lengths every bar matches;
 * with Random they visibly differ — which is the point the Split screen needs to make
 * without listing a hundred clips.
 */
export function SegmentTimeline({ durations }: Props) {
  if (durations.length === 0) return null;

  const shown = durations.slice(0, MAX_BARS);
  const total = shown.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return null;

  const hidden = durations.length - shown.length;

  const track = (
    <View style={styles.track}>
      {shown.map((duration, index) => (
        <View
          key={index}
          style={[
            styles.bar,
            {
              flex: duration / total,
              // Alternating tint keeps adjacent equal-width bars distinguishable.
              backgroundColor: index % 2 === 0 ? Colors.accent : Colors.accentPressed,
            },
          ]}
        />
      ))}
    </View>
  );

  // Say so when the strip is only the start, or a 300-clip split looks like 28.
  if (hidden === 0) return track;
  return (
    <View style={styles.wrap}>
      {track}
      <Text style={styles.more}>
        First {shown.length} shown · {hidden} more
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.xs },
  more: { color: Colors.textMuted, fontSize: 11 },
  track: {
    flexDirection: 'row',
    gap: 2,
    height: 28,
    alignItems: 'stretch',
    backgroundColor: Colors.surfaceElevated,
    borderRadius: Radius.sm,
    padding: Spacing.xs,
    overflow: 'hidden',
  },
  bar: { borderRadius: 3, minWidth: 2 },
});
