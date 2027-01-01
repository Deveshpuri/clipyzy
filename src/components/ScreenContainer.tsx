import { useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { Keyboard, StyleSheet, View, type ViewStyle } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';

import { Colors, Spacing } from '@/constants/colors';

type Props = PropsWithChildren<{
  style?: ViewStyle;
  /**
   * Which sides to inset. Screens under a navigation header omit `top` because the
   * header already clears the status bar; screens rendered on their own (the licence
   * gate) must include it or content slides under the notch.
   */
  edges?: readonly Edge[];
}>;

const DEFAULT_EDGES: readonly Edge[] = ['bottom', 'left', 'right'];

/**
 * How much of this view the keyboard is covering.
 *
 * Android draws edge to edge, so the window no longer shrinks when the keyboard opens and
 * inputs (and the sticky footer) ended up underneath it. Measuring the overlap, rather
 * than assuming the keyboard height, stays correct under a header or a tab bar — and
 * comes out as 0 on a device that does still resize the window.
 */
function useKeyboardOverlap() {
  const ref = useRef<View>(null);
  const [overlap, setOverlap] = useState(0);

  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', (event) => {
      ref.current?.measureInWindow((_x, y, _width, height) => {
        const covered = y + height - event.endCoordinates.screenY;
        setOverlap(Math.max(0, Math.min(covered, event.endCoordinates.height)));
      });
    });
    const hidden = Keyboard.addListener('keyboardDidHide', () => setOverlap(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);

  return { ref, overlap };
}

/** Shared dark, safe-area-aware page wrapper used by every screen. */
export function ScreenContainer({ children, style, edges = DEFAULT_EDGES }: Props) {
  const { ref, overlap } = useKeyboardOverlap();

  return (
    <SafeAreaView style={styles.safeArea} edges={edges}>
      <View
        ref={ref}
        collapsable={false}
        style={[styles.container, style, overlap > 0 && { paddingBottom: overlap }]}
      >
        {children}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  container: {
    flex: 1,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
});
