import { router } from 'expo-router';
import { FlatList, StyleSheet, Text, View } from 'react-native';

import { PrimaryButton } from '@/components/PrimaryButton';
import { ScreenContainer } from '@/components/ScreenContainer';
import { StickyFooter } from '@/components/StickyFooter';
import { Colors, Radius, Spacing } from '@/constants/colors';
import { useAppStore } from '@/store/useAppStore';
import { formatTime } from '@/utils/time';

/**
 * The full clip breakdown, split out of the Split screen: with a long source this is
 * a hundred-plus rows, which buried the actual controls when shown inline.
 */
export default function SegmentsScreen() {
  const segments = useAppStore((s) => s.segments);

  return (
    <ScreenContainer>
      <Text style={styles.heading}>
        {segments.length} clip{segments.length === 1 ? '' : 's'}
      </Text>

      <FlatList
        data={segments}
        keyExtractor={(item) => String(item.index)}
        style={styles.list}
        contentContainerStyle={styles.listContent}
        renderItem={({ item }) => (
          <View style={styles.row}>
            <Text style={styles.rowTitle}>Clip {item.index + 1}</Text>
            <Text style={styles.rowTime}>
              {formatTime(item.startSec)}–{formatTime(item.endSec)}
            </Text>
          </View>
        )}
        ListEmptyComponent={<Text style={styles.emptyText}>No segments yet.</Text>}
      />

      <StickyFooter>
        <PrimaryButton title="Done" onPress={() => router.back()} />
      </StickyFooter>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  heading: { color: Colors.text, fontSize: 18, fontWeight: '700' },
  list: { flex: 1 },
  listContent: { gap: Spacing.sm, paddingBottom: Spacing.md },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.surface,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  rowTitle: { color: Colors.text, fontSize: 14, fontWeight: '600' },
  rowTime: { color: Colors.textSecondary, fontSize: 13 },
  emptyText: { color: Colors.textMuted, textAlign: 'center', marginTop: Spacing.lg },
});
