import { router } from 'expo-router';
import { memo, useEffect, useState } from 'react';
import { AppState, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { areNotificationsEnabled, openNotificationSettings } from '../../../modules/export-service';

import { Card } from '@/components/Card';
import { NoticeCard } from '@/components/NoticeCard';
import { PrimaryButton } from '@/components/PrimaryButton';
import { ScreenContainer } from '@/components/ScreenContainer';
import { StatusPill, type StatusTone } from '@/components/StatusPill';
import { Colors, Radius, Spacing } from '@/constants/colors';
import { startQueue } from '@/services/exportQueue';
import { useQueueStore, type Job, type JobStatus } from '@/store/useQueueStore';

const STATUS_LABEL: Record<JobStatus, string> = {
  queued: 'Waiting',
  running: 'Splitting',
  done: 'Finished',
  failed: 'Failed',
  cancelled: 'Stopped',
};

const STATUS_TONE: Record<JobStatus, StatusTone> = {
  queued: 'waiting',
  running: 'progress',
  done: 'success',
  failed: 'danger',
  cancelled: 'neutral',
};

const STATUS_GLYPH: Record<JobStatus, string> = {
  queued: '●',
  running: '●',
  done: '✓',
  failed: '●',
  cancelled: '■',
};

function Action({
  label,
  onPress,
  tone,
  disabled,
}: {
  label: string;
  onPress: () => void;
  tone?: 'danger' | 'subtle';
  disabled?: boolean;
}) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={styles.action} accessibilityRole="button">
      <Text
        style={[
          styles.actionText,
          tone === 'danger' && styles.dangerText,
          tone === 'subtle' && styles.subtleAction,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/** Memoised: progress ticks patch one job, and only its card needs to redraw. */
const JobCard = memo(function JobCard({ job, position }: { job: Job; position: number }) {
  const requestCancel = useQueueStore((s) => s.requestCancel);
  const retry = useQueueStore((s) => s.retry);
  const remove = useQueueStore((s) => s.remove);

  const percent = Math.min(100, Math.max(0, Math.round(job.fraction * 100)));
  const saving = percent === 100;

  const handleRetry = () => {
    retry(job.id);
    startQueue();
  };

  return (
    <Card>
      <View style={styles.cardHeader}>
        <Text style={styles.cardTitle} numberOfLines={1}>
          {job.title || 'Untitled Video'}
        </Text>
        <StatusPill label={STATUS_LABEL[job.status]} tone={STATUS_TONE[job.status]} glyph={STATUS_GLYPH[job.status]} />
      </View>

      {job.status === 'running' && (
        <>
          <Text style={styles.percent}>{percent}%</Text>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${percent}%` }]} />
          </View>
          <Text style={styles.detail}>
            {saving
              ? 'Saving clips to your gallery…'
              : `Clip ${Math.min(job.clipsDone + 1, job.clipsTotal)} of ${job.clipsTotal}`}
          </Text>
        </>
      )}

      {job.status === 'queued' && (
        <Text style={styles.detail}>
          Queued #{position} · {job.clipsTotal} clips
        </Text>
      )}

      {job.status === 'done' && (
        <>
          <Text style={styles.detail}>{job.clipsDone} clips created</Text>
          {/* A finished job can still carry a note, e.g. the gallery ran out of space. */}
          {job.error ? <Text style={styles.warningText}>{job.error}</Text> : null}
        </>
      )}

      {job.status === 'cancelled' && (
        <Text style={styles.detail}>
          {job.clipsDone > 0
            ? `Stopped early · ${job.clipsDone} of ${job.clipsTotal} clips created`
            : 'Stopped before any clip was created'}
        </Text>
      )}

      {job.status === 'failed' && <Text style={styles.errorText}>{job.error ?? 'Export failed.'}</Text>}

      <View style={styles.cardActions}>
        {job.status === 'running' && (
          <Action
            label={job.cancelRequested ? 'Stopping…' : 'Stop after this clip'}
            tone="danger"
            disabled={job.cancelRequested}
            onPress={() => requestCancel(job.id)}
          />
        )}

        {job.status === 'queued' && (
          <Action label="Remove from Queue" tone="danger" onPress={() => requestCancel(job.id)} />
        )}

        {(job.status === 'done' || job.status === 'cancelled') && (
          <>
            <Action label="Dismiss" tone="subtle" onPress={() => remove(job.id)} />
            {job.clipsDone > 0 && <Action label="See Clips" onPress={() => router.navigate('/library')} />}
          </>
        )}

        {job.status === 'failed' && (
          <>
            <Action label="Remove" tone="danger" onPress={() => remove(job.id)} />
            <Action label="Retry" onPress={handleRetry} />
          </>
        )}
      </View>
    </Card>
  );
});

export default function JobsScreen() {
  const jobs = useQueueStore((s) => s.jobs);
  const clearFinished = useQueueStore((s) => s.clearFinished);

  const [notificationsOn, setNotificationsOn] = useState(areNotificationsEnabled);

  // Re-checked when jobs start or finish (the permission prompt appears then) and on
  // return from the system settings screen.
  useEffect(() => {
    const check = () => setNotificationsOn(areNotificationsEnabled());
    check();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => subscription.remove();
  }, [jobs.length]);

  const running = jobs.filter((job) => job.status === 'running').length;
  const queuedIds = jobs.filter((job) => job.status === 'queued').map((job) => job.id);
  const queued = queuedIds.length;
  const hasFinished = jobs.length > running + queued;

  return (
    <ScreenContainer>
      <View style={styles.headerRow}>
        <Text style={styles.summary}>
          {running > 0 ? `${running} splitting` : 'Nothing splitting'}
          {queued > 0 ? ` · ${queued} queued` : ''}
        </Text>
        {hasFinished && <Action label="Clear Finished" onPress={clearFinished} />}
      </View>

      {!notificationsOn && (
        <View>
          <NoticeCard
            tone="warning"
            title="Notifications are off"
            message="Splitting still works, but you won't see its progress outside the app."
          />
          <Action label="Turn On Notifications" onPress={openNotificationSettings} />
        </View>
      )}

      <FlatList
        data={jobs}
        keyExtractor={(job) => job.id}
        style={styles.list}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        renderItem={({ item }) => <JobCard job={item} position={queuedIds.indexOf(item.id) + 1} />}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Text style={styles.emptyTitle}>No splits yet</Text>
            <Text style={styles.emptySubtitle}>Your running and queued splits will appear here.</Text>
            <View style={styles.emptyAction}>
              <PrimaryButton title="+ Split a Video" onPress={() => router.navigate('/')} />
            </View>
          </View>
        }
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  summary: { color: Colors.text, fontSize: 14, fontWeight: '700' },
  list: { flex: 1 },
  listContent: { gap: Spacing.sm, paddingBottom: Spacing.md },
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm },
  cardTitle: { color: Colors.text, fontSize: 14, fontWeight: '700', flex: 1 },
  percent: { color: Colors.text, fontSize: 20, fontWeight: '800', fontVariant: ['tabular-nums'] },
  detail: { color: Colors.textSecondary, fontSize: 12 },
  warningText: { color: Colors.warning, fontSize: 12 },
  errorText: { color: Colors.danger, fontSize: 13 },
  progressTrack: {
    width: '100%',
    height: 8,
    borderRadius: Radius.pill,
    backgroundColor: Colors.surfaceElevated,
    overflow: 'hidden',
  },
  progressFill: { height: '100%', backgroundColor: Colors.accent, borderRadius: Radius.pill },
  cardActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: Spacing.sm },
  action: { minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.sm },
  actionText: { color: Colors.accent, fontWeight: '700', fontSize: 13 },
  subtleAction: { color: Colors.textSecondary, fontWeight: '600' },
  dangerText: { color: Colors.danger },
  emptyState: { alignItems: 'center', marginTop: Spacing.xl, gap: Spacing.sm },
  emptyTitle: { color: Colors.text, fontSize: 15, fontWeight: '700' },
  emptySubtitle: { color: Colors.textSecondary, fontSize: 13, textAlign: 'center' },
  emptyAction: { alignSelf: 'stretch', marginTop: Spacing.md },
});
