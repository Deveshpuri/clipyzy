import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { Chip } from '@/components/Chip';
import { FontPickerModal } from '@/components/FontPickerModal';
import { SegmentedControl } from '@/components/SegmentedControl';
import { Colors, Radius, Spacing } from '@/constants/colors';
import type { TextBlock } from '@/store/useAppStore';
import * as sharedFonts from '../../shared/fonts';
import * as overlayModel from '../../shared/overlays';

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

/** One-tap looks. The first six are the desktop app's; each sets the whole look, so
 *  nothing is left over from the one before. */
type Look = Pick<TextBlock, 'font' | 'color' | 'strokeWidth' | 'strokeColor' | 'boxOpacity' | 'boxColor'>;
const look = (font: string, patch: Partial<Look> = {}): Look => ({
  font,
  color: '#FFFFFF',
  strokeWidth: STROKE_WIDTH_ON,
  strokeColor: '#000000',
  boxOpacity: 0,
  boxColor: '#000000',
  ...patch,
});
const PRESETS: { label: string; patch: Look }[] = [
  { label: 'Classic', patch: look('sans', { boxOpacity: BOX_OPACITY_ON }) },
  { label: 'Bold', patch: look('anton', { strokeWidth: 6 }) },
  { label: 'Hype', patch: look('bangers', { color: '#FFD400', strokeWidth: 6 }) },
  { label: 'Cinema', patch: look('bebas', { strokeWidth: 0, boxOpacity: 0.6 }) },
  { label: 'Clean', patch: look('montserrat') },
  { label: 'Label', patch: look('montserrat', { color: '#111111', strokeWidth: 0, boxOpacity: 1, boxColor: '#FFFFFF' }) },
  { label: 'Anime', patch: look('teko') },
  { label: 'Legendary', patch: look('cinzel') },
  { label: 'Emotional', patch: look('cormorant') },
];

const STROKE_OPTIONS = [
  { label: 'Off', value: 0 },
  { label: 'Thin', value: STROKE_WIDTH_ON },
  { label: 'Medium', value: 6 },
  { label: 'Thick', value: 10 },
];
const BOX_OPTIONS = [
  { label: 'Off', value: 0 },
  { label: 'Light', value: BOX_OPACITY_ON },
  { label: 'Strong', value: 0.75 },
  { label: 'Solid', value: 1 },
];
const PLACES: { label: string; y: number; position: TextBlock['position'] }[] = [
  { label: 'Top', y: 12, position: 'top' },
  { label: 'Middle', y: 50, position: 'center' },
  { label: 'Bottom', y: 90, position: 'bottom' },
];

/** Swatches, plus a box for any other colour. */
function ColorRow({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (color: string) => void;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.optionRow}>
        {COLOR_PRESETS.map((color) => (
          <Pressable
            key={color}
            onPress={() => onChange(color)}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel={`${label} ${color}`}
            disabled={disabled}
            style={[styles.swatch, { backgroundColor: color }, value.toUpperCase() === color.toUpperCase() && styles.swatchSelected]}
          />
        ))}
        <TextInput
          style={[styles.numberInput, styles.hexInput]}
          accessibilityLabel={`${label} code`}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={7}
          editable={!disabled}
          value={draft ?? value.toUpperCase()}
          selectTextOnFocus
          onChangeText={(text) => {
            setDraft(text);
            const hex = text.trim().replace(/^#?/, '#');
            if (/^#[0-9a-fA-F]{6}$/.test(hex)) onChange(hex.toUpperCase());
          }}
          onBlur={() => setDraft(null)}
        />
      </View>
    </>
  );
}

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
      <Text style={styles.fieldLabel}>Style</Text>
      <View style={styles.optionRow}>
        {PRESETS.map((preset) => (
          <Chip key={preset.label} onPress={() => onChange(preset.patch)} disabled={disabled}>
            {preset.label}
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
      {overlayModel.drawableText(block.text) !== block.text.replace(/ {2,}/g, ' ').replace(/^ +| +$/gm, '') && (
        <Text style={styles.hint}>Emojis and Hindi letters can’t be drawn on clips yet, so they are left out.</Text>
      )}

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
        <Chip onPress={() => onChange({ fontSize: Math.max(10, block.fontSize - 5) })} disabled={disabled}>
          A −
        </Chip>
        <Chip onPress={() => onChange({ fontSize: Math.min(400, block.fontSize + 5) })} disabled={disabled}>
          A +
        </Chip>
      </View>
      <Text style={styles.hint}>Now {block.fontSize}. Or pinch the block on the preview to size it by hand.</Text>

      <ColorRow
        key={`text-${block.id}`}
        label="Text colour"
        value={block.color}
        onChange={(color) => onChange({ color })}
        disabled={disabled}
      />

      <Text style={styles.fieldLabel}>Outline</Text>
      <View style={styles.optionRow}>
        {STROKE_OPTIONS.map(({ label, value }) => (
          <Chip key={label} selected={block.strokeWidth === value} onPress={() => onChange({ strokeWidth: value })} disabled={disabled}>
            {label}
          </Chip>
        ))}
      </View>
      {/* A colour for something invisible would be a control that does nothing. */}
      {block.strokeWidth > 0 && (
        <ColorRow
          key={`stroke-${block.id}`}
          label="Outline colour"
          value={block.strokeColor}
          onChange={(strokeColor) => onChange({ strokeColor })}
          disabled={disabled}
        />
      )}

      <Text style={styles.fieldLabel}>Background box</Text>
      <View style={styles.optionRow}>
        {BOX_OPTIONS.map(({ label, value }) => (
          <Chip key={label} selected={block.boxOpacity === value} onPress={() => onChange({ boxOpacity: value })} disabled={disabled}>
            {label}
          </Chip>
        ))}
      </View>
      {block.boxOpacity > 0 && (
        <ColorRow
          key={`box-${block.id}`}
          label="Box colour"
          value={block.boxColor}
          onChange={(boxColor) => onChange({ boxColor })}
          disabled={disabled}
        />
      )}

      <Text style={styles.fieldLabel}>Position</Text>
      <View style={styles.optionRow}>
        {PLACES.map(({ label, y, position }) => (
          <Chip
            key={label}
            selected={block.x === 50 && block.y === y}
            onPress={() => onChange({ x: 50, y, position })}
            disabled={disabled}
          >
            {label}
          </Chip>
        ))}
      </View>
      <Text style={styles.hint}>Or drag the text on the preview.</Text>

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
  hexInput: { width: 104, minHeight: 40 },
  numberInputDisabled: { opacity: 0.5 },
});
