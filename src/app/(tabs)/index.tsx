import { FFprobeKit } from '@apescoding/ffmpeg-kit-react-native';
import { probeAudioTracks } from '@/services/audioTracks';
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import * as MediaLibrary from 'expo-media-library';
import { router } from 'expo-router';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { Card } from '@/components/Card';
import { PrimaryButton } from '@/components/PrimaryButton';
import { ScreenContainer } from '@/components/ScreenContainer';
import { SegmentedControl } from '@/components/SegmentedControl';
import { StickyFooter } from '@/components/StickyFooter';
import { WorkflowSteps } from '@/components/WorkflowSteps';
import { Colors, Radius, Spacing } from '@/constants/colors';
import { sanitizeTitle } from '@/services/videoProcessor';
import type { AlbumMode } from '@/store/useAppStore';
import { useAppStore } from '@/store/useAppStore';
import { formatTime } from '@/utils/time';

const ALBUM_OPTIONS: { label: string; value: AlbumMode }[] = [
  { label: 'No album', value: 'none' },
  { label: 'New album', value: 'new' },
  { label: 'Existing', value: 'existing' },
];

/**
 * YouTube links can't be fetched in-app: YouTube signs its stream URLs and the
 * signature scheme changes every few weeks, so any bundled extractor goes stale
 * between app builds. Download those with a self-updating yt-dlp front-end on the
 * phone (Seal, from F-Droid), then import the saved file.
 */
const YOUTUBE_URL = /^(https?:\/\/)?(www\.|m\.)?(youtube\.com\/(watch\?|shorts\/|live\/|embed\/)|youtu\.be\/)/i;

const UUID_LIKE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Full filename for display, e.g. `My Video.mp4`. */
function fileNameFromUri(uri: string): string {
  return decodeURIComponent(uri.split('/').pop() ?? '');
}

/**
 * Derives a default clip title from a file uri: `.../my_vid.mp4` -> `my_vid`.
 * Picker copies are often named with a bare UUID, which is meaningless to the user,
 * so those fall back to a readable placeholder instead.
 */
function titleFromUri(uri: string): string {
  const base = fileNameFromUri(uri).replace(/\.[^.]+$/, '');
  if (!base || UUID_LIKE.test(base)) return 'Untitled Video';
  return base;
}

const THUMBNAIL_COUNT = 4;

/** Evenly spaced sample points across the clip, in milliseconds, for thumbnail generation. */
function thumbnailTimes(durationSec: number): number[] {
  return Array.from({ length: THUMBNAIL_COUNT }, (_, i) =>
    Math.floor(((i + 0.5) / THUMBNAIL_COUNT) * durationSec * 1000)
  );
}

/** Strips the `file://` scheme so ffprobe gets a plain filesystem path. */
function toFsPath(uri: string): string {
  return uri.startsWith('file://') ? uri.slice('file://'.length) : uri;
}

/** Reads a video's duration (seconds) with FFprobe — works for formats the picker can't measure. */
async function probeDurationSec(uri: string): Promise<number> {
  try {
    const session = await FFprobeKit.getMediaInformation(toFsPath(uri));
    const durationStr = session.getMediaInformation()?.getDuration();
    const value = durationStr ? Number(durationStr) : 0;
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

export default function ImportScreen() {
  const videoUri = useAppStore((s) => s.videoUri);
  const durationSec = useAppStore((s) => s.durationSec);
  const setVideo = useAppStore((s) => s.setVideo);
  const title = useAppStore((s) => s.title);
  const setTitle = useAppStore((s) => s.setTitle);
  const albumMode = useAppStore((s) => s.albumMode);
  const setAlbumMode = useAppStore((s) => s.setAlbumMode);
  const albumName = useAppStore((s) => s.albumName);
  const setAlbumName = useAppStore((s) => s.setAlbumName);
  const albumId = useAppStore((s) => s.albumId);
  const setAlbumId = useAppStore((s) => s.setAlbumId);

  const [thumbnails, setThumbnails] = useState<string[]>([]);
  /** Which import is running, so only its own button says so. */
  const [loading, setLoading] = useState<'gallery' | 'files' | 'link' | null>(null);
  const busy = loading !== null;
  /** Set synchronously: a second tap lands before the re-render that disables the button. */
  const importing = useRef(false);
  const [albumsLoading, setAlbumsLoading] = useState(false);
  const [sourceUrl, setSourceUrl] = useState('');

  const [albums, setAlbums] = useState<MediaLibrary.Album[]>([]);

  /**
   * Which import the arriving thumbnails belong to. A frame that finishes decoding after
   * a different video was picked belongs to the old one, and must not land on the new.
   */
  const thumbnailRun = useRef(0);

  const resetThumbnails = useCallback(() => {
    thumbnailRun.current += 1;
    setThumbnails([]);
  }, []);

  /**
   * Fills the filmstrip in the background, one frame at a time.
   *
   * Every frame is a seek into the source, and on a two-hour recording four of them take
   * the better part of fifteen seconds. The strip is decoration — the video is loaded and
   * ready to split long before it finishes — so the frames appear as they arrive rather
   * than the screen waiting on all of them.
   */
  const generateThumbnails = useCallback(async (uri: string, seconds: number) => {
    const run = thumbnailRun.current;
    for (const time of thumbnailTimes(seconds)) {
      try {
        const { uri: thumbUri } = await VideoThumbnails.getThumbnailAsync(uri, { time, quality: 0.5 });
        if (run !== thumbnailRun.current) return;
        setThumbnails((current) => [...current, thumbUri]);
      } catch {
        // A frame near a boundary can fail to decode on some devices; skip it, not fatal.
      }
    }
  }, []);

  /**
   * Shared tail of both import paths: resolve a duration, store the video, build
   * thumbnails. `reportedSec` is whatever the source already knows (0 if nothing).
   * Returns false if the file turned out not to be a readable video.
   */
  const loadVideo = useCallback(
    async (uri: string, reportedSec: number, assetId?: string | null, titleOverride?: string) => {
      let seconds = reportedSec;
      if (seconds <= 0) {
        // Some formats/sources don't report a duration — read it with FFprobe.
        seconds = await probeDurationSec(uri);
      }
      if (seconds <= 0) return false;

      setVideo(uri, seconds, assetId ?? undefined);
      // Read the audio tracks in the background: the format step offers a choice when
      // there is more than one, and the preview switches to the chosen one.
      void probeAudioTracks(toFsPath(uri)).then((tracks) => {
        if (useAppStore.getState().videoUri === uri) useAppStore.getState().setAudioTracks(tracks);
      });
      // Prefill the clip title from the source; the user can overwrite it.
      setTitle(titleOverride ?? titleFromUri(uri));
      // Deliberately not awaited: see generateThumbnails.
      void generateThumbnails(uri, seconds);
      return true;
    },
    [generateThumbnails, setVideo, setTitle]
  );

  const chooseAlbumMode = useCallback(
    async (mode: AlbumMode) => {
      setAlbumMode(mode);
      if (mode !== 'existing') return;

      setAlbumsLoading(true);
      try {
        const permission = await MediaLibrary.requestPermissionsAsync();
        if (!permission.granted) {
          Alert.alert('Permission needed', 'Allow gallery access to list your albums.');
          setAlbumMode('none');
          return;
        }
        const existing = await MediaLibrary.getAlbumsAsync({ includeSmartAlbums: false });
        setAlbums(existing);
        if (existing.length === 0) {
          Alert.alert('No albums', 'No albums found on this device. Create a new one instead.');
          setAlbumMode('new');
        }
      } catch {
        Alert.alert('Could not list albums', 'Create a new album instead, or try again.');
        setAlbumMode('none');
      } finally {
        setAlbumsLoading(false);
      }
    },
    [setAlbumMode]
  );

  /**
   * Runs one import at a time and always clears the loading state, including when the
   * picker is cancelled or throws.
   */
  const runImport = useCallback(
    async (source: 'gallery' | 'files' | 'link', task: () => Promise<void>) => {
      if (importing.current) return;
      importing.current = true;
      setLoading(source);
      try {
        await task();
      } catch (error) {
        Alert.alert(
          source === 'link' ? 'Download failed' : 'Could not open that file',
          error instanceof Error ? error.message : 'Please try a different video.'
        );
      } finally {
        importing.current = false;
        setLoading(null);
      }
    },
    []
  );

  const pickVideo = useCallback(
    () =>
      runImport('gallery', async () => {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          Alert.alert('Permission needed', 'Allow access to your videos to import one.');
          return;
        }

        // `legacy` uses Android's classic picker. Two reasons: it lists media from outside
        // the photo library (long recordings in Downloads are invisible to the modern photo
        // picker), and it returns an `assetId`, which the "remove original" toggle needs.
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['videos'],
          quality: 1,
          legacy: true,
        });
        if (result.canceled || result.assets.length === 0) return;

        const asset = result.assets[0];
        resetThumbnails();
        const loaded = await loadVideo(asset.uri, asset.duration ? asset.duration / 1000 : 0, asset.assetId);
        if (!loaded) {
          Alert.alert('Could not read video', 'This file could not be read. Please try a different video.');
        }
      }),
    [runImport, loadVideo, resetThumbnails]
  );

  /**
   * Opens the system file browser rather than the media picker, reaching files the media
   * scanner hasn't indexed — a fresh download, a file on SD.
   *
   * Uses DocumentPicker rather than the file-system picker because Android hands back a
   * Storage Access Framework `content://` URI, which neither FFmpeg nor
   * `FileSystemFile.copy` can open. `copyToCacheDirectory` makes Android itself stream
   * the content into the app's cache and returns a real `file://` path.
   */
  const pickFromFiles = useCallback(
    () =>
      runImport('files', async () => {
        const result = await DocumentPicker.getDocumentAsync({
          type: 'video/*',
          copyToCacheDirectory: true,
          multiple: false,
        });
        // Cancelling leaves the current video, and its thumbnails, alone.
        if (result.canceled || result.assets.length === 0) return;

        const asset = result.assets[0];
        resetThumbnails();
        const name = asset.name ? asset.name.replace(/\.[^.]+$/, '') : undefined;
        const loaded = await loadVideo(asset.uri, 0, null, name);
        if (!loaded) {
          Alert.alert('Could not read video', 'This file could not be read. Please try a different video.');
        }
      }),
    [runImport, loadVideo, resetThumbnails]
  );

  const importFromUrl = useCallback(async () => {
    const url = sourceUrl.trim();
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) {
      Alert.alert('Invalid link', 'Enter a direct video file link starting with http:// or https://');
      return;
    }
    if (YOUTUBE_URL.test(url)) {
      Alert.alert(
        'YouTube links not supported',
        'YouTube protects its stream URLs, so they can\'t be downloaded here. Download the video with Seal (install F-Droid, then Seal), then use "Choose Video" to import it.'
      );
      return;
    }

    await runImport('link', async () => {
      // A folder of its own: downloading the same file name twice otherwise fails, and
      // overwriting it could change the source of a split that is still queued.
      const target = new Directory(Paths.cache, 'imports', String(Date.now()));
      target.create({ intermediates: true, idempotent: true });

      const downloaded = await File.downloadFileAsync(url, target);
      resetThumbnails();
      const loaded = await loadVideo(downloaded.uri, 0, null);
      if (!loaded) {
        // A link that serves a web page rather than a media file lands here.
        try {
          downloaded.delete();
        } catch {
          // Best-effort cleanup of the unusable download.
        }
        Alert.alert('Not a video', 'That link did not return a video file. Use a direct link to the file itself.');
        return;
      }
      setSourceUrl('');
    });
  }, [sourceUrl, runImport, loadVideo, resetThumbnails]);

  const hasVideo = !!videoUri && durationSec > 0;
  const rawName = videoUri ? fileNameFromUri(videoUri) : '';
  const displayName =
    !rawName || UUID_LIKE.test(rawName.replace(/\.[^.]+$/, '')) ? 'Untitled Video' : rawName;

  const needsAlbumName = albumMode === 'new' && !albumName.trim();
  const needsAlbumPick = albumMode === 'existing' && !albumId;
  const canProceed = hasVideo && !busy && !needsAlbumName && !needsAlbumPick;
  // A disabled button with no reason given looks broken.
  const blockedReason = !hasVideo
    ? null
    : needsAlbumName
      ? 'Name the new album to continue.'
      : needsAlbumPick
        ? 'Pick an album to continue.'
        : null;

  return (
    <ScreenContainer>
      <WorkflowSteps current="Import" />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.intro}>
          <Text style={styles.title}>Import a video</Text>
          <Text style={styles.subtitle}>Choose a video to start splitting.</Text>
        </View>

        {hasVideo && (
          <Card>
            <Text style={styles.fileName} numberOfLines={1}>
              {displayName}
            </Text>
            <Text style={styles.duration}>{formatTime(durationSec)}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.thumbRow}>
              {Array.from({ length: THUMBNAIL_COUNT }, (_, i) =>
                thumbnails[i] ? (
                  <Image key={`${thumbnails[i]}-${i}`} source={{ uri: thumbnails[i] }} style={styles.thumb} />
                ) : (
                  // Holds the slot while the frame decodes, so the strip fills in place
                  // instead of shunting the controls below it down the screen.
                  <View key={`pending-${i}`} style={[styles.thumb, styles.thumbPending]} />
                )
              )}
            </ScrollView>
          </Card>
        )}

        <Card title={hasVideo ? 'Change video' : 'Choose a video'} subtitle="From your device">
          <PrimaryButton
            title={loading === 'gallery' ? 'Loading…' : 'Choose Video'}
            onPress={pickVideo}
            disabled={busy}
            variant={hasVideo ? 'secondary' : 'primary'}
          />
          <PrimaryButton
            title={loading === 'files' ? 'Loading…' : 'Browse Files'}
            onPress={pickFromFiles}
            disabled={busy}
            variant="secondary"
          />
          <Text style={styles.hint}>
            Use Browse Files if a long video does not appear in the gallery — downloads are
            often not indexed by the photo picker.
          </Text>
          {busy && (
            <View style={styles.loadingRow}>
              <ActivityIndicator color={Colors.accent} />
              <Text style={styles.hint}>
                {loading === 'link' ? 'Downloading the video…' : 'Reading the video…'} Long videos take a while.
              </Text>
            </View>
          )}
        </Card>

        <Text style={styles.divider}>or</Text>

        <Card>
          <TextInput
            style={styles.input}
            value={sourceUrl}
            onChangeText={setSourceUrl}
            placeholder="Paste direct video link"
            placeholderTextColor={Colors.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            editable={!busy}
            onSubmitEditing={importFromUrl}
            returnKeyType="go"
          />
          <PrimaryButton
            title={loading === 'link' ? 'Downloading…' : 'Import from Link'}
            onPress={importFromUrl}
            disabled={busy || !sourceUrl.trim()}
            variant="secondary"
          />
          <Text style={styles.hint}>Direct .mp4 links only.</Text>
        </Card>

        {hasVideo && (
          <Card title="Clip title">
            <TextInput
              style={styles.input}
              value={title}
              onChangeText={setTitle}
              placeholder="My Video"
              placeholderTextColor={Colors.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <Text style={styles.hint}>
              Clips will be saved as {sanitizeTitle(title)}_part1, {sanitizeTitle(title)}_part2, …
            </Text>
          </Card>
        )}

        {hasVideo && (
          <Card title="Save clips to">
            <SegmentedControl options={ALBUM_OPTIONS} value={albumMode} onChange={chooseAlbumMode} />

            {albumMode === 'new' && (
              <TextInput
                style={styles.input}
                value={albumName}
                onChangeText={setAlbumName}
                placeholder="Album name"
                placeholderTextColor={Colors.textMuted}
                autoCorrect={false}
              />
            )}

            {albumMode === 'existing' && albumsLoading && <ActivityIndicator color={Colors.accent} />}

            {albumMode === 'existing' && !albumsLoading && (
              // Its own capped scroll: a phone with dozens of albums made one endless page.
              <ScrollView style={styles.albumScroll} contentContainerStyle={styles.albumList} nestedScrollEnabled>
                {albums.map((album) => (
                  <Pressable
                    key={album.id}
                    style={[styles.albumRow, album.id === albumId && styles.albumRowSelected]}
                    onPress={() => setAlbumId(album.id)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: album.id === albumId }}
                  >
                    <Text
                      style={[styles.albumText, album.id === albumId && styles.albumTextSelected]}
                      numberOfLines={1}
                    >
                      {album.title}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            )}
          </Card>
        )}
      </ScrollView>

      <StickyFooter>
        {blockedReason && <Text style={styles.blocked}>{blockedReason}</Text>}
        <PrimaryButton title="Next" onPress={() => router.navigate('/split')} disabled={!canProceed} />
      </StickyFooter>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  scrollContent: { gap: Spacing.sm, paddingBottom: Spacing.sm },
  intro: { gap: Spacing.xs },
  title: { color: Colors.text, fontSize: 20, fontWeight: '800' },
  subtitle: { color: Colors.textSecondary, fontSize: 13 },
  divider: { color: Colors.textMuted, fontSize: 12, textAlign: 'center' },
  input: {
    backgroundColor: Colors.surfaceElevated,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.border,
    color: Colors.text,
    fontSize: 15,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  hint: { color: Colors.textMuted, fontSize: 12 },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingRight: Spacing.lg },
  blocked: { color: Colors.warning, fontSize: 12, textAlign: 'center' },
  fileName: { color: Colors.text, fontSize: 15, fontWeight: '700' },
  duration: { color: Colors.textSecondary, fontSize: 13 },
  thumbRow: { gap: Spacing.sm, paddingTop: Spacing.xs },
  thumbPending: { backgroundColor: Colors.surfaceElevated },
  thumb: { width: 68, height: 120, borderRadius: Radius.sm, backgroundColor: Colors.surfaceElevated },
  albumScroll: { maxHeight: 220 },
  albumList: { gap: Spacing.xs },
  albumRow: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: Colors.surfaceElevated,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: Spacing.md,
  },
  albumRowSelected: { backgroundColor: Colors.accentSoft, borderColor: Colors.accent },
  albumText: { color: Colors.text, fontSize: 14 },
  albumTextSelected: { color: Colors.accent, fontWeight: '700' },
});
