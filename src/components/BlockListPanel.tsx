import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Radius, Spacing } from '@/constants/colors';
import { MAX_BLOCKS, type TextBlock } from '@/store/useAppStore';
// No .d.ts for shared/fonts.js — implicit any, same as elsewhere in this feature.
import * as sharedFonts from '../../shared/fonts';

const FONT_LABELS: Record<string, string> = Object.fromEntries(
  Object.entries(sharedFonts.FONT_PATHS as Record<string, { label: string }>).map(([id, entry]) => [
    id,
    entry.label,
  ])
);

/** First non-blank line of the block's text, or its part-number fallback, for the row label. */
function summaryFor(block: TextBlock): string {
  const firstLine = block.text.split('\n').find((line) => line.trim() !== '');
  if (firstLine) return firstLine;
  if (block.showPart) return 'Part number';
  return 'Empty block';
}

type Props = {
  blocks: TextBlock[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onRemove: (id: string) => void;
  onMove: (id: string, direction: 'up' | 'down') => void;
};

/**
 * The list of up to `MAX_BLOCKS` text blocks a clip can carry — a hook line and a
 * "Part 12" caption are two different things now, not one line crammed together, so
 * each gets its own row here with its own edit panel below.
 */
export function BlockListPanel({ blocks, selectedId, onSelect, onAdd, onRemove, onMove }: Props) {
  // A stray tap on ✕ threw away typed text with no way back. An empty block has
  // nothing to lose, so it goes straight away.
  const confirmRemove = (block: TextBlock) => {
    if (!block.text.trim()) {
      onRemove(block.id);
      return;
    }
    Alert.alert('Remove text block', `Remove “${summaryFor(block)}”?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => onRemove(block.id) },
    ]);
  };

  return (
    <View style={styles.wrap}>
      {blocks.map((block, index) => {
        const selected = block.id === selectedId;
        return (
          <Pressable
            key={block.id}
            style={[styles.row, selected && styles.rowSelected]}
            onPress={() => onSelect(block.id)}
          >
            <View style={styles.rowText}>
              <Text style={styles.rowTitle} numberOfLines={1}>
                {summaryFor(block)}
              </Text>
              <Text style={styles.rowSubtitle}>{FONT_LABELS[block.font] ?? block.font}</Text>
            </View>

            <View style={styles.rowActions}>
              <Pressable
                                disabled={index === 0}
                onPress={() => onMove(block.id, 'up')}
                accessibilityLabel="Move block up"
                style={styles.iconButton}
              >
                <Text style={[styles.icon, index === 0 && styles.iconDisabled]}>↑</Text>
              </Pressable>
              <Pressable
                                disabled={index === blocks.length - 1}
                onPress={() => onMove(block.id, 'down')}
                accessibilityLabel="Move block down"
                style={styles.iconButton}
              >
                <Text style={[styles.icon, index === blocks.length - 1 && styles.iconDisabled]}>↓</Text>
              </Pressable>
              <Pressable
                onPress={() => confirmRemove(block)}
                style={styles.iconButton}
                accessibilityLabel="Remove block"
              >
                <Text style={[styles.icon, styles.iconDanger]}>✕</Text>
              </Pressable>
            </View>
          </Pressable>
        );
      })}

      {blocks.length < MAX_BLOCKS ? (
        <Pressable style={styles.addRow} onPress={onAdd}>
          <Text style={styles.addLabel}>+ Add text block</Text>
        </Pressable>
      ) : (
        <Text style={styles.limitHint}>Up to {MAX_BLOCKS} blocks per clip.</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.xs },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.surfaceElevated,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
  },
  rowSelected: { borderColor: Colors.accent, backgroundColor: Colors.accentSoft },
  rowText: { flex: 1, gap: 2, marginRight: Spacing.sm },
  rowTitle: { color: Colors.text, fontSize: 14, fontWeight: '700' },
  rowSubtitle: { color: Colors.textSecondary, fontSize: 11 },
  rowActions: { flexDirection: 'row', gap: 2 },
  iconButton: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  icon: { color: Colors.textSecondary, fontSize: 15, fontWeight: '700' },
  iconDisabled: { color: Colors.disabled },
  iconDanger: { color: Colors.danger },
  addRow: {
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.border,
    borderStyle: 'dashed',
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  addLabel: { color: Colors.accent, fontSize: 13, fontWeight: '700' },
  limitHint: { color: Colors.textMuted, fontSize: 11, textAlign: 'center' },
});
