import { useEffect, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';

import { fontFamilyFor } from '@/components/textFonts';
import { lineWidthEm } from '../../shared/fontMetrics';
import * as overlayModel from '../../shared/overlays';
import { Colors, Radius } from '@/constants/colors';
import type { TextBlock } from '@/store/useAppStore';

const MIN_FONT_SIZE = 8;

/** Where the outline's copies of the text sit around it: eight directions, one step away. */
const OUTLINE_STEPS = Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)]);

/**
 * Extra grabbable margin around a block, in points.
 *
 * A two-word title is barely a centimetre tall on screen, and a thumb is wider than
 * that. Without this you are aiming at the glyphs themselves.
 */
const GRAB_MARGIN = { top: 22, bottom: 22, left: 22, right: 22 };
const MAX_FONT_SIZE = 400;

type Props = {
  blocks: TextBlock[];
  selectedId: string | null;
  /** Seconds into the clip being previewed, deciding which blocks are on screen. */
  atSec?: number;
  /** Pinch anywhere on the frame resizes the selected block. Full-screen editor only. */
  framePinch?: boolean;
  /** Size of the box the blocks are placed within, in on-screen px. */
  boxSize: { width: number; height: number };
  fontsLoaded: boolean;
  onSelect: (id: string) => void;
  onDragEnd: (id: string, x: number, y: number) => void;
  /** Also responsible for turning autoFit off — a hand-pinched size must stick. */
  onPinchEnd: (id: string, fontSize: number) => void;
};

/** What this block actually shows on part 1 — mirrors `textForClip` in shared/overlays.js. */
function previewTextFor(block: TextBlock): string {
  const lines: string[] = [];
  const words = overlayModel.drawableText(block.text);
  if (words) lines.push(words);
  if (block.showPart) lines.push('Part 1');
  return lines.join('\n');
}

/**
 * Whether a block is on screen at this moment of the clip.
 *
 * A preview is only worth having if it shows what the clip will show, and a block with
 * a start time was drawn from the first frame regardless — so text timed to appear three
 * seconds in looked, in the editor, like text that never went away.
 *
 * `seconds` of 0 means "until the clip ends", matching shared/overlays.js.
 */
function visibleAt(block: TextBlock, atSec: number): boolean {
  const start = block.startSec || 0;
  if (atSec < start) return false;
  const seconds = block.seconds || 0;
  return seconds <= 0 || atSec <= start + seconds;
}

function hexToRgba(hex: string, opacity: number): string {
  const match = /^#([0-9a-fA-F]{6})$/.exec(hex);
  if (!match) return `rgba(0,0,0,${opacity})`;
  const int = parseInt(match[1], 16);
  return `rgba(${(int >> 16) & 255},${(int >> 8) & 255},${int & 255},${opacity})`;
}

/**
 * Live, interactive stand-in for one burned-in text block.
 *
 * Font metrics differ from the server's DejaVu Sans Bold / the bundled truetype files
 * ffmpeg draws with, so this is an approximation of size and position, not a
 * pixel-exact preview. Only the selected block is draggable and pinch-resizable —
 * `Gesture.Simultaneous` so both work in the same touch, the way a design tool's
 * canvas does. A tap on any block (selected or not) selects it, so the block list
 * below isn't the only way to switch what you're placing.
 */
function BlockLayer({
  block,
  selected,
  boxSize,
  fontsLoaded,
  onSelect,
  onDragEnd,
  onPinchEnd,
  framePinch,
  livePinchSize,
  pinchActive,
  stagePinch,
}: {
  block: TextBlock;
  selected: boolean;
  framePinch: boolean;
  /** The frame-wide pinch, so this layer's own gestures can run alongside it. */
  stagePinch: ReturnType<typeof Gesture.Pinch>;
  /** Size a frame-wide pinch is currently driving, for the selected block only. */
  livePinchSize: SharedValue<number>;
  pinchActive: SharedValue<number>;
  boxSize: { width: number; height: number };
  fontsLoaded: boolean;
  onSelect: (id: string) => void;
  onDragEnd: (id: string, x: number, y: number) => void;
  onPinchEnd: (id: string, fontSize: number) => void;
}) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const dragX = useSharedValue(block.x);
  const dragY = useSharedValue(block.y);
  // The size the clip will actually be drawn at. With auto-fit on, that is the fitted
  // size rather than the requested maximum — previewing the maximum showed text far
  // larger than the export, which is the opposite of what a preview is for. 1080 is the
  // width the canvas scales against below, and the width of the high-quality outputs.
  const shownSize = block.autoFit
    ? overlayModel.autoFitSize(overlayModel.fitTextFor({ ...block, text: overlayModel.drawableText(block.text) }), 1080, block.fontSize, block.font)
    : block.fontSize;

  const pinchBase = useSharedValue(shownSize);
  const pinchSize = useSharedValue(shownSize);

  // Resyncs from the committed store value — e.g. a different block was selected, or a
  // position preset / numeric field changed it. A gesture in progress never triggers
  // this: the store isn't touched until the gesture's onEnd.
  useEffect(() => {
    dragX.value = block.x;
    dragY.value = block.y;
    pinchBase.value = shownSize;
    pinchSize.value = shownSize;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [block.id, block.x, block.y, shownSize]);

  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setSize({ width, height });
  };

  const tapGesture = Gesture.Tap().onEnd(() => {
    'worklet';
    runOnJS(onSelect)(block.id);
  });

  const panGesture = Gesture.Pan()
    .enabled(selected)
    .onChange((event) => {
      'worklet';
      const dxPercent = boxSize.width > 0 ? (event.changeX / boxSize.width) * 100 : 0;
      const dyPercent = boxSize.height > 0 ? (event.changeY / boxSize.height) * 100 : 0;
      dragX.value = Math.min(100, Math.max(0, dragX.value + dxPercent));
      dragY.value = Math.min(100, Math.max(0, dragY.value + dyPercent));
    })
    .onEnd(() => {
      'worklet';
      runOnJS(onDragEnd)(block.id, dragX.value, dragY.value);
    });

  // Only used where the frame does not offer its own pinch. In the full-screen editor
  // it does, so the second finger can land anywhere instead of having to fit inside the
  // same small box as the first.
  const pinchGesture = Gesture.Pinch()
    .enabled(selected && !framePinch)
    .onStart(() => {
      'worklet';
      pinchBase.value = pinchSize.value;
    })
    .onUpdate((event) => {
      'worklet';
      pinchSize.value = Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, pinchBase.value * event.scale));
    })
    .onEnd(() => {
      'worklet';
      runOnJS(onPinchEnd)(block.id, Math.round(pinchSize.value));
    });

  /**
   * Declared simultaneous with the frame's pinch.
   *
   * Two GestureDetectors nested inside one another compete by default: the first finger
   * lands on the block, this pan claims the touch, and the pinch above never gets to
   * see the second finger at all. Saying they may run together is what lets a finger on
   * the text and a finger anywhere else be one pinch rather than a stuck drag.
   */
  const gesture = Gesture.Simultaneous(
    tapGesture,
    panGesture.simultaneousWithExternalGesture(stagePinch),
    pinchGesture
  );

  const containerStyle = useAnimatedStyle(
    () => ({
      left: (dragX.value / 100) * boxSize.width - size.width / 2,
      top: (dragY.value / 100) * boxSize.height - size.height / 2,
    }),
    [boxSize.width, boxSize.height, size.width, size.height]
  );

  const text = previewTextFor(block);
  const widestEm = text.split('\n').reduce((max, line) => Math.max(max, lineWidthEm(line, block.font) ?? 0), 0);

  // While the frame is being pinched, the selected block follows that live value; every
  // other block, and every other moment, uses its own committed size. The width is set
  // along with the size: clips never wrap a line, and a stale measurement did here.
  const textStyle = useAnimatedStyle(() => {
    const live = framePinch && selected && pinchActive.value === 1 ? livePinchSize.value : pinchSize.value;
    const fontSize = Math.max(6, (live * boxSize.width) / 1080);
    return { fontSize, minWidth: Math.ceil(fontSize * widestEm * 1.04 + (32 * boxSize.width) / 1080) };
  }, [boxSize.width, framePinch, selected, widestEm]);

  if (text === '') return null;

  // Output pixels, at the 1080 width everything is laid out in, to points on this screen.
  const scale = boxSize.width / 1080;
  const stroke = block.strokeWidth * scale;
  const fontFamily = fontFamilyFor(block.font, fontsLoaded);
  const lettering = [
    styles.text,
    { fontSize: Math.max(6, shownSize * scale) },
    textStyle,
    {
      fontFamily,
      // Only on the system's own face: asking a bundled one for a weight it has no file
      // for makes Android drop it and draw the system font.
      fontWeight: block.font === 'sans-bold' ? ('700' as const) : ('400' as const),
      textAlign: block.align,
      padding: 16 * scale,
    },
  ];

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        onLayout={onLayout}
        // A short line is a tiny target. The padding is real layout, not hitSlop, because
        // the drag maths reads this view's own size — and it is what makes "BEBAS" as easy
        // to grab as a full sentence.
        style={[styles.layer, containerStyle, { zIndex: selected ? 10 : 1 }]}
        hitSlop={GRAB_MARGIN}
      >
        <View
          style={{
            opacity: block.opacity,
            backgroundColor: block.boxOpacity > 0 ? hexToRgba(block.boxColor, block.boxOpacity) : 'transparent',
          }}
        >
          {/* React Native has no text outline, and a shadow came out as a soft glow, so the
              outline is the same text drawn around itself. */}
          {stroke > 0 &&
            OUTLINE_STEPS.map(([dx, dy]) => (
              <Animated.Text
                key={`${dx},${dy}`}
                style={[
                  ...lettering,
                  styles.outline,
                  { color: block.strokeColor, transform: [{ translateX: dx * stroke }, { translateY: dy * stroke }] },
                ]}
              >
                {text}
              </Animated.Text>
            ))}
          <Animated.Text style={[...lettering, { color: block.color }]}>{text}</Animated.Text>
        </View>
        {/* The drag/resize affordance sits OUTSIDE the text's own box, at a corner — it
            used to be centred over the text itself, which hid whatever glyph was under
            it (a "Part 56" read back as "Pa●56"). */}
        {selected && <View style={styles.handle} pointerEvents="none" />}
        {selected && <View style={styles.selectionRing} pointerEvents="none" />}
      </Animated.View>
    </GestureDetector>
  );
}

export function BlockCanvas({
  blocks,
  selectedId,
  atSec = 0,
  boxSize,
  fontsLoaded,
  framePinch = false,
  onSelect,
  onDragEnd,
  onPinchEnd,
}: Props) {
  // Live size while a frame-wide pinch is running. Kept here rather than in the layer
  // because the gesture is on the frame, and only the selected layer should follow it.
  const livePinchSize = useSharedValue(0);
  const pinchActive = useSharedValue(0);

  const selectedBlock = blocks.find((block) => block.id === selectedId) ?? null;
  const selectedSize = selectedBlock?.fontSize ?? 0;
  const selectedForPinch = selectedBlock?.id ?? '';

  /**
   * Pinch anywhere on the frame, not just on the text.
   *
   * Both fingers had to land inside the block's own box, which for a two-word title is
   * a target smaller than one fingertip — so resizing short text was close to
   * impossible. One finger on the block and one anywhere else now works, and so does
   * two fingers nowhere near it: whichever block is selected is the one that resizes.
   */
  const stagePinch = Gesture.Pinch()
    .enabled(framePinch && selectedForPinch !== '')
    .onStart(() => {
      'worklet';
      livePinchSize.value = selectedSize;
      pinchActive.value = 1;
    })
    .onUpdate((event) => {
      'worklet';
      livePinchSize.value = Math.min(
        MAX_FONT_SIZE,
        Math.max(MIN_FONT_SIZE, selectedSize * event.scale)
      );
    })
    .onEnd(() => {
      'worklet';
      pinchActive.value = 0;
      runOnJS(onPinchEnd)(selectedForPinch, Math.round(livePinchSize.value));
    });

  const layers = blocks
    .filter((block) => visibleAt(block, atSec))
    .map((block) => (
      <BlockLayer
        key={block.id}
        block={block}
        selected={block.id === selectedId}
        framePinch={framePinch}
        livePinchSize={livePinchSize}
        pinchActive={pinchActive}
        stagePinch={stagePinch}
        boxSize={boxSize}
        fontsLoaded={fontsLoaded}
        onSelect={onSelect}
        onDragEnd={onDragEnd}
        onPinchEnd={onPinchEnd}
      />
    ));

  // Only the full-screen editor gets the frame-wide pinch. Inline, the same wrapper
  // would sit over the video and swallow taps meant for its playback controls.
  if (!framePinch) return <>{layers}</>;

  return (
    <GestureDetector gesture={stagePinch}>
      <View style={StyleSheet.absoluteFill}>{layers}</View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  layer: { position: 'absolute' },
  text: {
    includeFontPadding: false,
  },
  outline: { position: 'absolute', top: 0, left: 0, right: 0 },
  selectionRing: {
    position: 'absolute',
    top: -4,
    left: -4,
    right: -4,
    bottom: -4,
    borderRadius: Radius.sm,
    borderWidth: 1.5,
    borderColor: Colors.accent,
    borderStyle: 'dashed',
  },
  handle: {
    position: 'absolute',
    top: -10,
    right: -10,
    width: 20,
    height: 20,
    borderRadius: Radius.pill,
    backgroundColor: Colors.accent,
    borderWidth: 2,
    borderColor: Colors.text,
  },
});
