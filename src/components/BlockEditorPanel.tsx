import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { Chip } from '@/components/Chip';
import { FontPickerModal } from '@/components/FontPickerModal';
import { SegmentedControl } from '@/components/SegmentedControl';
import { Colors, Radius, Spacing } from '@/constants/colors';
import type { TextBlock } from '@/store/useAppStore';
import * as sharedFonts from '../../shared/fonts';

const FONT_LABELS: Record<string, string> = Object.fromEntries(
  Object.entries(sharedFonts.FONT_PATHS as Record<string, { label: string }>).map(([id, entry]) => [
    id,
    entry.label,
  ])
);

/** One-tap colours: the ones that read on almost any footage, plus the brand accent.
 *  The same set the website offers. */
const COLOR_PRESETS = [
  '#FFFFFF', '#000000', '#FFD400', '#FF3B30', '#00E5FF', '#FF4FD8', '#7DFF4F', '#FF9F0A', Colors.accent,
];

const ALIGN_OPTIONS: { label: string; value: TextBlock['align'] }[] = [
  { label: 'Left', value: 'left' },
  { label: 'Center', value: 'center' },
  { label: 'Right', value: 'right' },
];

/** Px at 1080-wide output — matches SIZE_PRESETS the screen used to offer. */
const SIZE_PRESETS: { label: string; value: number }[] = [
  { label: 'Small', value: 40 },
  { label: 'Medium', value: 60 },
  { label: 'Large', value: 80 },
  { label: 'Huge', value: 110 },
];

const STROKE_WIDTH_ON = 3;
const BOX_OPACITY_ON = 0.45;

/** One-tap starting points, applied to whichever block is selected. */
/** The two styles that suit most short-form clips — loud captions, and quieter titles.
 *  Marked Recommended, as on the website. */
const RECOMMENDED_PRESETS = new Set(['Hype', 'Emotional']);

const PRESETS: { label: string; patch: Partial<TextBlock> }[] = [
  {
    label: 'Cinematic',
    patch: { font: 'bebas', color: '#FFFFFF', strokeColor: '#000000', strokeWidth: STROKE_WIDTH_ON, boxOpacity: 0 },
  },
  {
    label: 'Hype',
    patch: { font: 'anton', color: '#FFFFFF', strokeColor: '#000000', strokeWidth: 8 },
  },
  { label: 'Anime', patch: { font: 'teko' } },
  { label: 'Legendary', patch: { font: 'cinzel' } },
  { label: 'Emotional', patch: { font: 'cormorant' } },
];

/**
 * A number box that can be cleared and typed into.
 *
 * Bound straight to the stored number, deleting the last digit put "0" back and a decimal
 * point vanished as it was typed, so "1.5" could not be entered. The typed text is held
 * here while the field has focus and only valid numbers are passed on.
 */
function NumberField({
  value,
  min,
  onCommit,
  editable,
  dimmed,
  label,
}: {
  value: number;
  min: number;
  onCommit: (value: number) => void;
  editable: boolean;
  dimmed?: boolean;
  label: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <TextInput
      style={[styles.numberInput, dimmed && styles.numberInputDisabled]}
      accessibilityLabel={label}
      keyboardType="decimal-pad"
      editable={editable}
      value={draft ?? String(value)}
      selectTextOnFocus
      onChangeText={(text) => {
        setDraft(text);
        const n = Number(text.replace(',', '.'));
        if (text.trim() !== '' && Number.isFinite(n) && n >= min) onCommit(n);
      }}
      onBlur={() => setDraft(null)}
    />
  );
}

/** Mirrors shared/overlays.js's enableExprFor() in plain language. */
function timingSummary(block: TextBlock): string {
  const start = block.startSec || 0;
  const seconds = block.seconds || 0;
  if (seconds <= 0) {
    return start > 0 ? `Shown from ${start.toFixed(1)}s until the clip ends` : 'Shown for the whole clip';
  }
  return start > 0
    ? `Shown from ${start.toFixed(1)}s for ${seconds.toFixed(1)}s`
    : `Shown for ${seconds.toFixed(1)}s`;
}

type Props = {
  block: TextBlock;
  favorites: string[];
  fontsLoaded: boolean;
  onToggleFavorite: (fontId: string) => void;
  onChange: (patch: Partial<Omit<TextBlock, 'id'>>) => void;
  disabled?: boolean;
};

/**
 * Every control for one text block: content, face, size, colour, outline, box, alignment,
 * timing, and the part-number options. Pinching the block on the preview also changes
 * `fontSize` (see `BlockCanvas`) — this panel is just the other way to get there.
 */
export function BlockEditorPanel({ block, favorites, fontsLoaded, onToggleFavorite, onChange, disabled }: Props) {
  const [fontPickerOpen, setFontPickerOpen] = useState(false);
  // Remembers the last non-zero "show for" duration per block, so switching "Whole
  // clip" off restores something sensible instead of landing on 0.
  const lastSecondsById = useRef<Map<string, number>>(new Map());
  const isWholeClip = block.seconds <= 0;

  return (
    <View style={styles.wrap}>
      <Text style={styles.fieldLabel}>Presets</Text>
      <Text style={styles.presetHint}>★ Recommended: Hype for loud captions, Emotional for titles.</Text>
      <View style={styles.optionRow}>
        {PRESETS.map((preset) => (
          <Chip key={preset.label} onPress={() => onChange(preset.patch)} disabled={disabled}>
            {RECOMMENDED_PRESETS.has(preset.label) ? `${preset.label} ★` : preset.label}
          </Chip>
        ))}
      </View>

      <Text style={styles.fieldLabel}>Text</Text>
      <TextInput
        style={styles.textArea}
        value={block.text}
        onChangeText={(text) => onChange({ text })}
        placeholder="Type your text — line breaks are kept"
        placeholderTextColor={Colors.textMuted}
        editable={!disabled}
        multiline
        numberOfLines={4}
        textAlignVertical="top"
      />

      <View style={styles.toggleRow}>
        <Text style={styles.cardSubtitle}>Include “Part N”</Text>
        <Switch
          value={block.showPart}
          onValueChange={(showPart) => onChange({ showPart })}
          disabled={disabled}
          trackColor={{ false: Colors.disabled, true: Colors.accent }}
          thumbColor={Colors.text}
        />
      </View>

      <View style={styles.toggleRow}>
        <View style={styles.toggleText}>
          <Text style={styles.cardSubtitle}>Show on every clip</Text>
          <Text style={styles.hint}>Off shows this block on Part 1 only.</Text>
        </View>
        <Switch
          value={block.everyPart}
          onValueChange={(everyPart) => onChange({ everyPart })}
          disabled={disabled}
          trackColor={{ false: Colors.disabled, true: Colors.accent }}
          thumbColor={Colors.text}
        />
      </View>

      <Text style={styles.fieldLabel}>Font</Text>
      <Pressable style={styles.fontButton} onPress={() => setFontPickerOpen(true)} disabled={disabled}>
        <Text style={styles.fontButtonLabel}>{FONT_LABELS[block.font] ?? block.font}</Text>
        <Text style={styles.fontButtonChevron}>Change ›</Text>
      </Pressable>

      <View style={styles.toggleRow}>
        <View style={styles.toggleText}>
          <Text style={styles.cardSubtitle}>Auto-fit size</Text>
          <Text style={styles.hint}>Fits the frame; the size below becomes a maximum.</Text>
        </View>
        <Switch
          value={block.autoFit}
          onValueChange={(autoFit) => onChange({ autoFit })}
          disabled={disabled}
          trackColor={{ false: Colors.disabled, true: Colors.accent }}
          thumbColor={Colors.text}
        />
      </View>

      <Text style={styles.fieldLabel}>Text size {block.autoFit ? '(maximum)' : ''}</Text>
      <View style={styles.optionRow}>
        {SIZE_PRESETS.map((preset) => (
          <Chip
            key={preset.label}
            selected={block.fontSize === preset.value}
            onPress={() => onChange({ fontSize: preset.value })}
            disabled={disabled}
          >
            {preset.label}
          </Chip>
        ))}
      </View>
      <Text style={styles.hint}>Or pinch the block on the preview to size it by hand.</Text>

      <Text style={styles.fieldLabel}>Colour</Text>
      <View style={styles.optionRow}>
        {COLOR_PRESETS.map((color) => (
          <Pressable
            key={color}
            onPress={() => onChange({ color })}
            hitSlop={4}
            accessibilityLabel={`Text colour ${color}`}
            disabled={disabled}
            style={[styles.swatch, { backgroundColor: color }, block.color === color && styles.swatchSelected]}
          />
        ))}
      </View>

      <View style={styles.toggleRow}>
        <Text style={styles.cardSubtitle}>Outline</Text>
        <Switch
          value={block.strokeWidth > 0}
          onValueChange={(on) => onChange({ strokeWidth: on ? STROKE_WIDTH_ON : 0 })}
          disabled={disabled}
          trackColor={{ false: Colors.disabled, true: Colors.accent }}
          thumbColor={Colors.text}
        />
      </View>

      <View style={styles.toggleRow}>
        <Text style={styles.cardSubtitle}>Background box</Text>
        <Switch
          value={block.boxOpacity > 0}
          onValueChange={(on) => onChange({ boxOpacity: on ? BOX_OPACITY_ON : 0 })}
          disabled={disabled}
          trackColor={{ false: Colors.disabled, true: Colors.accent }}
          thumbColor={Colors.text}
        />
      </View>

      {/* Only when the box is actually on: a colour picker for something invisible is
          a control that does nothing, which reads as a bug. The website has had this
          since the block editor shipped; without it every box here was black. */}
      {block.boxOpacity > 0 && (
        <>
          <Text style={styles.fieldLabel}>Box colour</Text>
          <View style={styles.optionRow}>
            {COLOR_PRESETS.map((color) => (
              <Pressable
                key={`box-${color}`}
                onPress={() => onChange({ boxColor: color })}
                hitSlop={4}
                accessibilityLabel={`Box colour ${color}`}
                disabled={disabled}
                style={[
                  styles.swatch,
                  { backgroundColor: color },
                  block.boxColor === color && styles.swatchSelected,
                ]}
              />
            ))}
          </View>
        </>
      )}

      <Text style={styles.fieldLabel}>Alignment</Text>
      <SegmentedControl options={ALIGN_OPTIONS} value={block.align} onChange={(align) => onChange({ align })} />

      <Text style={styles.fieldLabel}>Timing</Text>
      <View style={styles.numberRow}>
        <View style={styles.numberField}>
          <Text style={styles.hint}>Show from (seconds)</Text>
          <NumberField
            key={`start-${block.id}`}
            label="Show from, in seconds"
            value={block.startSec}
            min={0}
            editable={!disabled}
            onCommit={(startSec) => onChange({ startSec })}
          />
        </View>
        <View style={styles.numberField}>
          <Text style={styles.hint}>Show for (seconds)</Text>
          <NumberField
            key={`for-${block.id}`}
            label="Show for, in seconds"
            value={isWholeClip ? lastSecondsById.current.get(block.id) ?? 3 : block.seconds}
            min={0.1}
            editable={!disabled && !isWholeClip}
            dimmed={isWholeClip}
            onCommit={(seconds) => {
              lastSecondsById.current.set(block.id, seconds);
              onChange({ seconds });
            }}
          />
        </View>
      </View>

      <View style={styles.toggleRow}>
        <Text style={styles.cardSubtitle}>Whole clip</Text>
        <Switch
          value={isWholeClip}
          onValueChange={(on) => {
            if (on) {
              if (block.seconds > 0) lastSecondsById.current.set(block.id, block.seconds);
              onChange({ seconds: 0 });
            } else {
              onChange({ seconds: lastSecondsById.current.get(block.id) ?? 3 });
            }
          }}
          disabled={disabled}
          trackColor={{ false: Colors.disabled, true: Colors.accent }}
          thumbColor={Colors.text}
        />
      </View>
      <Text style={styles.hint}>{timingSummary(block)}</Text>

      <FontPickerModal
        visible={fontPickerOpen}
        selectedFont={block.font}
        favorites={favorites}
        fontsLoaded={fontsLoaded}
        onToggleFavorite={onToggleFavorite}
        onSelect={(font) => {
          onChange({ font });
          setFontPickerOpen(false);
        }}
        onClose={() => setFontPickerOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  presetHint: { color: Colors.textSecondary, fontSize: 11, marginTop: -4 },
  wrap: { gap: Spacing.xs },
  fieldLabel: { color: Colors.textSecondary, fontSize: 12, fontWeight: '600', marginTop: Spacing.xs },
  optionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, paddingVertical: Spacing.xs },
  textArea: {
    backgroundColor: Colors.surfaceElevated,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.border,
    color: Colors.text,
    fontSize: 15,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    minHeight: 90,
  },
  toggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.md, marginTop: Spacing.xs },
  toggleText: { flex: 1, gap: 2 },
  cardSubtitle: { color: Colors.textSecondary, fontSize: 12, lineHeight: 17 },
  hint: { color: Colors.textMuted, fontSize: 11 },
  fontButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.surfaceElevated,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: Spacing.md,
    minHeight: 44,
    paddingVertical: Spacing.sm,
  },
  fontButtonLabel: { color: Colors.text, fontSize: 15, fontWeight: '600' },
  fontButtonChevron: { color: Colors.accent, fontSize: 13, fontWeight: '600' },
  swatch: {
    width: 36,
    height: 36,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  swatchSelected: { borderWidth: 2, borderColor: Colors.accent },
  numberRow: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.xs },
  numberField: { flex: 1, gap: 4 },
  numberInput: {
    backgroundColor: Colors.surfaceElevated,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.border,
    color: Colors.text,
    fontSize: 15,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  numberInputDisabled: { opacity: 0.5 },
});
