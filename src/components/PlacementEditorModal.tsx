import type { ReactNode } from 'react';
import { Modal, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { useState } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BlockCanvas } from '@/components/BlockCanvas';
import { PrimaryButton } from '@/components/PrimaryButton';
import { Colors, Radius, Spacing } from '@/constants/colors';
import type { TextBlock } from '@/store/useAppStore';

type Props = {
  visible: boolean;
  aspectRatio: number;
  blocks: TextBlock[];
  selectedId: string | null;
  atSec?: number;
  fontsLoaded: boolean;
  onSelect: (id: string) => void;
  onDragEnd: (id: string, x: number, y: number) => void;
  onPinchEnd: (id: string, fontSize: number) => void;
  onDone: () => void;
  /** The video frame behind the blocks — passed in so this stays a placement editor, not a player. */
  renderFrame: () => ReactNode;
};

/**
 * Full-screen placement editor.
 *
 * The inline preview box on the main screen is small — comfortable for checking the
 * overall look, but fiddly for actually placing text precisely with a thumb. This gives
 * the frame as much of the screen as it can get, at the same aspect ratio, so a drag
 * here lands exactly where it will in the small preview and in the export.
 */
export function PlacementEditorModal({
  visible,
  aspectRatio,
  blocks,
  selectedId,
  atSec,
  fontsLoaded,
  onSelect,
  onDragEnd,
  onPinchEnd,
  onDone,
  renderFrame,
}: Props) {
  const [boxSize, setBoxSize] = useState({ width: 0, height: 0 });

  // A Modal covers the whole display, status bar and navigation bar included, and knows
  // nothing about either. Without these the hint sat under the clock and the Done button
  // sat under the back gesture area, where a tap reaches the system before the app.
  const insets = useSafeAreaInsets();

  const onBoxLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setBoxSize({ width, height });
  };

  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onDone}>
      {/*
        A Modal renders into its own native view hierarchy, outside the
        GestureHandlerRootView that wraps the app. Gestures inside it are simply not
        seen without a root of its own — which is why the block could be looked at here
        but not dragged or pinched, the one thing this screen exists to do.
      */}
      <GestureHandlerRootView
        style={[
          styles.screen,
          { paddingTop: insets.top + Spacing.md, paddingBottom: insets.bottom },
        ]}
      >
        <Text style={styles.hint}>Drag to move · pinch anywhere to resize</Text>

        <View style={styles.stage}>
          <View style={[styles.frame, { aspectRatio }]} onLayout={onBoxLayout}>
            {renderFrame()}
            <BlockCanvas
              blocks={blocks}
              selectedId={selectedId}
              atSec={atSec}
              boxSize={boxSize}
              fontsLoaded={fontsLoaded}
              onSelect={onSelect}
              onDragEnd={onDragEnd}
              onPinchEnd={onPinchEnd}
              framePinch
            />
          </View>
        </View>

        <View style={styles.footer}>
          <PrimaryButton title="Done" onPress={onDone} />
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  hint: {
    color: Colors.textSecondary,
    fontSize: 12,
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.md },
  frame: {
    width: '100%',
    maxHeight: '100%',
    backgroundColor: '#000',
    borderRadius: Radius.md,
    overflow: 'hidden',
  },
  // Extra breathing room under the button so it clears the gesture bar rather than
  // sitting flush against it.
  footer: { padding: Spacing.md, paddingBottom: Spacing.lg },
});
