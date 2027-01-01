import { File } from 'expo-file-system';
import * as MediaLibrary from 'expo-media-library';
import { router, useFocusEffect } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useCallback, useMemo, useState } from 'react';
import { Alert, Linking, Pressable, SectionList, StyleSheet, Text, View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';

import { PrimaryButton } from '@/components/PrimaryButton';
import { ScreenContainer } from '@/components/ScreenContainer';
import { Colors, Radius, Spacing } from '@/constants/colors';
import { useQueueStore } from '@/store/useQueueStore';
import { forgetSavedClips, listClips, type LibraryClip } from '@/utils/clipsDirectory';

/** `dev_part3.mp4` → title `dev`, part `3`. */
const CLIP_NAME = /^(.+)_part(\d+)\.mp4$/i;

type ClipGroup = {
  title: string;
  data: LibraryClip[];
  /** Newest modification time in the group, used to sort recent exports to the top. */
  latest: number;
};

/**
 * Buckets clips by the source video they were split from, so exports from different
 * videos don't read as one undifferentiated list.
 */
function groupClips(files: LibraryClip[]): ClipGroup[] {
  const groups = new Map<string, { file: LibraryClip; part: number }[]>();

  for (const file of files) {
    const match = CLIP_NAME.exec(file.name);
    // Clips exported before titles existed keep their old name and collect together.
    const title = match ? match[1] : 'Earlier clips';
    const part = match ? Number(match[2]) : Number.MAX_SAFE_INTEGER;
    const entries = groups.get(title) ?? [];
    entries.push({ file, part });
    groups.set(title, entries);
  }

  return Array.from(groups, ([title, entries]) => ({
    title,
    data: entries.sort((a, b) => a.part - b.part).map((entry) => entry.file),
    latest: entries.reduce((newest, entry) => Math.max(newest, entry.file.modifiedAt), 0),
  })).sort((a, b) => b.latest - a.latest);
}

/** Within a titled group the shared prefix is redundant — show just the part number. */
function clipLabel(file: LibraryClip): string {
  const match = CLIP_NAME.exec(file.name);
  return match ? `Part ${Number(match[2])}` : file.name;
}

export default function LibraryScreen() {
  const [files, setFiles] = useState<LibraryClip[]>([]);
  const [playingUri, setPlayingUri] = useState<string | null>(null);
  const [permissionResponse, requestPermission] = MediaLibrary.usePermissions();

  // A split that ends while this tab is showing has to appear without leaving and returning.
  const finishedJobs = useQueueStore(
    (s) => s.jobs.filter((job) => job.status !== 'queued' && job.status !== 'running').length
  );

  const refresh = useCallback(() => {
    try {
      setFiles(listClips());
    } catch {
      Alert.alert('Could not load clips', 'Leave this tab and open it again.');
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      refresh();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [refresh, finishedJobs])
  );

  const sections = useMemo(() => groupClips(files), [files]);
  // Starts on load: tapping Play and then having to press play again read as broken.
  const player = useVideoPlayer(playingUri, (instance) => instance.play());

  const handleShare = async (file: LibraryClip) => {
    const available = await Sharing.isAvailableAsync();
    if (!available) {
      Alert.alert('Sharing unavailable', 'Sharing is not supported on this device.');
      return;
    }
    try {
      await Sharing.shareAsync(file.uri);
    } catch {
      Alert.alert('Share failed', 'Could not share this clip.');
    }
  };

  /** Clips in the gallery go through Android's own delete prompt, all of them at once. */
  const deleteClips = async (clips: LibraryClip[]) => {
    if (clips.some((clip) => clip.uri === playingUri)) setPlayingUri(null);
    const savedIds = clips.flatMap((clip) => (clip.assetId ? [clip.assetId] : []));
    try {
      if (savedIds.length > 0 && (await MediaLibrary.deleteAssetsAsync(savedIds))) forgetSavedClips(savedIds);
      for (const clip of clips) if (!clip.assetId) new File(clip.uri).delete();
    } catch {
      Alert.alert('Not deleted', 'Some clips could not be deleted.');
    }
    refresh();
  };

  const confirmDelete = (clips: LibraryClip[], what: string) => {
    const message = clips.some((clip) => clip.assetId)
      ? `Delete ${what}? This deletes from your gallery too.`
      : `Delete ${what} from the app? A copy saved to your gallery is kept.`;
    Alert.alert(clips.length === 1 ? 'Delete clip' : 'Delete all clips', message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void deleteClips(clips) },
    ]);
  };

  return (
    <ScreenContainer>
      {permissionResponse && !permissionResponse.granted && (
        <View style={styles.permissionRow}>
          <Text style={styles.permissionText}>Allow media access so splits can save to your gallery.</Text>
          {/* Once Android stops asking, requesting again does nothing visible. */}
          <PrimaryButton
            title={permissionResponse.canAskAgain ? 'Allow' : 'Open settings'}
            onPress={() => (permissionResponse.canAskAgain ? requestPermission() : Linking.openSettings())}
          />
        </View>
      )}

      {playingUri && (
        <View style={styles.playerBox}>
          <VideoView player={player} style={styles.player} contentFit="contain" nativeControls />
          <Pressable
            onPress={() => setPlayingUri(null)}
            style={styles.closePlayer}
            accessibilityRole="button"
            accessibilityLabel="Close player"
          >
            <Text style={styles.closeText}>✕</Text>
          </Pressable>
        </View>
      )}

      <SectionList
        sections={sections}
        style={styles.list}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        keyExtractor={(file) => file.uri}
        stickySectionHeadersEnabled
        renderSectionHeader={({ section }) => (
          <View style={styles.sectionHeader}>
            <View style={styles.sectionHeading}>
              <Text style={styles.sectionTitle} numberOfLines={1}>
                {section.title}
              </Text>
              <Text style={styles.sectionCount}>
                {section.data.length} {section.data.length === 1 ? 'clip' : 'clips'}
              </Text>
            </View>
            <Pressable onPress={() => confirmDelete(section.data, `all ${section.data.length} clips of "${section.title}"`)} style={styles.actionButton}>
              <Text style={[styles.actionText, styles.deleteText]}>Delete all</Text>
            </Pressable>
          </View>
        )}
        renderItem={({ item }) => (
          <View style={[styles.row, item.uri === playingUri && styles.rowPlaying]}>
            <Text style={styles.rowText} numberOfLines={1}>
              {clipLabel(item)}
            </Text>
            <View style={styles.actions}>
              <Pressable onPress={() => setPlayingUri(item.uri)} style={styles.actionButton}>
                <Text style={styles.actionText}>Play</Text>
              </Pressable>
              <Pressable onPress={() => handleShare(item)} style={styles.actionButton}>
                <Text style={styles.actionText}>Share</Text>
              </Pressable>
              <Pressable onPress={() => confirmDelete([item], item.name)} style={styles.actionButton}>
                <Text style={[styles.actionText, styles.deleteText]}>Delete</Text>
              </Pressable>
            </View>
          </View>
        )}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Text style={styles.emptyTitle}>No clips yet</Text>
            <Text style={styles.emptySubtitle}>Split a video to see finished clips here.</Text>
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
  permissionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  permissionText: { color: Colors.textSecondary, flex: 1, fontSize: 12 },
  playerBox: {
    width: '100%',
    height: 320,
    backgroundColor: '#000',
    borderRadius: Radius.md,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  player: { width: '100%', height: '100%' },
  closePlayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  closeText: { color: Colors.text, fontSize: 16, fontWeight: '700' },
  list: { flex: 1 },
  listContent: { paddingBottom: Spacing.md },
  rowPlaying: { borderColor: Colors.accent },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.background,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.sm,
    gap: Spacing.sm,
  },
  sectionHeading: { flex: 1 },
  sectionTitle: { color: Colors.text, fontSize: 15, fontWeight: '800' },
  sectionCount: { color: Colors.textMuted, fontSize: 12 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.surface,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingLeft: Spacing.md,
    paddingRight: Spacing.xs,
    paddingVertical: Spacing.xs,
    marginBottom: Spacing.sm,
  },
  rowText: { color: Colors.text, flex: 1, marginRight: Spacing.sm },
  actions: { flexDirection: 'row', gap: Spacing.xs },
  actionButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.sm },
  actionText: { color: Colors.accent, fontWeight: '700', fontSize: 13 },
  deleteText: { color: Colors.danger },
  emptyState: { alignItems: 'center', marginTop: Spacing.xl, gap: Spacing.xs },
  emptyTitle: { color: Colors.text, fontSize: 16, fontWeight: '700' },
  emptySubtitle: { color: Colors.textSecondary, fontSize: 13 },
  emptyAction: { alignSelf: 'stretch', marginTop: Spacing.md },
});
