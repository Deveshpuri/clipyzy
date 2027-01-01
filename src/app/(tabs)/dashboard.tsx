/**
 * Home — what is being split right now and how many clips are ready, at a glance.
 */
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Card } from '@/components/Card';
import { PrimaryButton } from '@/components/PrimaryButton';
import { ScreenContainer } from '@/components/ScreenContainer';
import { Colors, Radius, Spacing } from '@/constants/colors';
import { useQueueStore } from '@/store/useQueueStore';
import { listClips } from '@/utils/clipsDirectory';

export default function DashboardScreen() {
  const jobs = useQueueStore((s) => s.jobs);
  const active = jobs.filter((job) => job.status === 'running' || job.status === 'queued');
  const finished = jobs.length - active.length;

  const [clipCount, setClipCount] = useState(0);

  // Recounted on focus, and again when a split ends while this screen is showing.
  useFocusEffect(
    useCallback(() => {
      try {
        setClipCount(listClips().length);
      } catch {
        setClipCount(0);
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [finished])
  );

  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.intro}>
          <Text style={styles.title}>Clipyzy</Text>
          <Text style={styles.subtitle}>Free, unlimited splits — all on your phone.</Text>
        </View>

        <PrimaryButton title="+ Split a Video" onPress={() => router.navigate('/')} />

        <View style={styles.tileRow}>
          <Pressable
            style={styles.tile}
            accessibilityRole="button"
            onPress={() => router.navigate('/jobs')}
          >
            <Text style={styles.tileValue}>{active.length}</Text>
            <Text style={styles.tileLabel}>In progress ›</Text>
          </Pressable>
          <Pressable
            style={styles.tile}
            accessibilityRole="button"
            onPress={() => router.navigate('/library')}
          >
            <Text style={styles.tileValue}>{clipCount}</Text>
            <Text style={styles.tileLabel}>Clips ready ›</Text>
          </Pressable>
        </View>

        {active.length > 0 && (
          <Card title="Splitting now">
            {active.slice(0, 3).map((job) => (
              <View key={job.id} style={styles.miniRow}>
                <Text style={styles.miniTitle} numberOfLines={1}>
                  {job.title || 'Untitled Video'}
                </Text>
                <Text style={styles.miniStage}>
                  {job.status === 'running' ? `${Math.round(job.fraction * 100)}%` : 'Waiting'}
                </Text>
              </View>
            ))}
            {active.length > 3 && <Text style={styles.subtitle}>+{active.length - 3} more</Text>}
          </Card>
        )}
      </ScrollView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  content: { gap: Spacing.sm, paddingBottom: Spacing.md },
  intro: { gap: Spacing.xs },
  title: { color: Colors.text, fontSize: 24, fontWeight: '800' },
  subtitle: { color: Colors.textSecondary, fontSize: 13 },
  tileRow: { flexDirection: 'row', gap: Spacing.sm },
  tile: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.md,
    gap: 2,
  },
  tileValue: { color: Colors.text, fontSize: 28, fontWeight: '800' },
  tileLabel: { color: Colors.textSecondary, fontSize: 12 },
  miniRow: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.sm },
  miniTitle: { color: Colors.text, fontSize: 13, flex: 1 },
  miniStage: { color: Colors.accent, fontSize: 12, fontWeight: '700' },
});
