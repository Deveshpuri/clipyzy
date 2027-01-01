import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Colors, Radius, Spacing } from '@/constants/colors';
import { fontFamilyFor } from '@/components/textFonts';
// No .d.ts for shared/fonts.js (allowJs, implicit any) — same import style as
// src/services/videoProcessor.ts uses for shared/overlays.js.
import * as sharedFonts from '../../shared/fonts';

const FONT_ORDER: string[] = sharedFonts.FONT_ORDER;
const FONT_PATHS: Record<string, { label: string; note: string }> = sharedFonts.FONT_PATHS;

type Props = {
  visible: boolean;
  selectedFont: string;
  favorites: string[];
  fontsLoaded: boolean;
  onToggleFavorite: (fontId: string) => void;
  onSelect: (fontId: string) => void;
  onClose: () => void;
};

/**
 * Full font list, favourites first. `shared/fonts.js`'s own display order is preserved
 * within each group, so starring something doesn't reshuffle everything else.
 */
function orderedFonts(favorites: string[]): string[] {
  const favoriteSet = new Set(favorites);
  const starred = FONT_ORDER.filter((id) => favoriteSet.has(id));
  const rest = FONT_ORDER.filter((id) => !favoriteSet.has(id));
  return [...starred, ...rest];
}

export function FontPickerModal({
  visible,
  selectedFont,
  favorites,
  fontsLoaded,
  onToggleFavorite,
  onSelect,
  onClose,
}: Props) {
  const fonts = orderedFonts(favorites);
  const insets = useSafeAreaInsets();

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        {/* A sibling rather than a wrapper, so it cannot swallow the list's scroll. */}
        <Pressable style={styles.dismiss} onPress={onClose} accessibilityLabel="Close font list" />
        <View style={[styles.sheet, { paddingBottom: Spacing.lg + insets.bottom }]}>
          <View style={styles.grabber} />
          <Text style={styles.title}>Font</Text>

          <ScrollView style={styles.list} showsVerticalScrollIndicator={false}>
            {fonts.map((fontId) => {
              const entry = FONT_PATHS[fontId];
              if (!entry) return null;
              const selected = fontId === selectedFont;
              const isFavorite = favorites.includes(fontId);

              return (
                <Pressable
                  key={fontId}
                  style={[styles.row, selected && styles.rowSelected]}
                  onPress={() => onSelect(fontId)}
                >
                  <View style={styles.rowText}>
                    <Text
                      style={[
                        styles.rowLabel,
                        { fontFamily: fontFamilyFor(fontId, fontsLoaded) },
                      ]}
                    >
                      {entry.label}
                    </Text>
                    <Text style={styles.rowNote}>{entry.note}</Text>
                  </View>
                  <Pressable
                    hitSlop={10}
                    accessibilityLabel={isFavorite ? 'Remove from favourites' : 'Add to favourites'}
                    onPress={() => onToggleFavorite(fontId)}
                    style={styles.star}
                  >
                    <Text style={[styles.starGlyph, isFavorite && styles.starGlyphOn]}>
                      {isFavorite ? '★' : '☆'}
                    </Text>
                  </Pressable>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  dismiss: { flex: 1 },
  sheet: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: Radius.lg,
    borderTopRightRadius: Radius.lg,
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    maxHeight: '75%',
  },
  grabber: {
    width: 36,
    height: 4,
    borderRadius: Radius.pill,
    backgroundColor: Colors.border,
    alignSelf: 'center',
    marginBottom: Spacing.sm,
  },
  title: { color: Colors.text, fontSize: 16, fontWeight: '800', marginBottom: Spacing.sm },
  list: { flexShrink: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.sm,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: 'transparent',
    marginBottom: 4,
  },
  rowSelected: { backgroundColor: Colors.accentSoft, borderColor: Colors.accent },
  rowText: { flex: 1, gap: 2 },
  rowLabel: { color: Colors.text, fontSize: 17 },
  rowNote: { color: Colors.textSecondary, fontSize: 12 },
  star: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  starGlyph: { color: Colors.textMuted, fontSize: 20 },
  starGlyphOn: { color: Colors.warning },
});
