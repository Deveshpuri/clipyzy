import { useEvent } from 'expo';
import { useFonts } from 'expo-font';
import * as MediaLibrary from 'expo-media-library';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  FlatList,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
  type LayoutChangeEvent,
  useWindowDimensions,
} from 'react-native';
import { resolveAudioIndex, shortLanguage } from '@/services/audioTracks';
import { useVideoPlayer } from 'expo-video';

import {
  isIgnoringBatteryOptimizations,
  openBatterySettings,
  openNotificationSettings,
  requestNotificationPermission,
} from '../../modules/export-service';
import { BlockCanvas } from '@/components/BlockCanvas';
import { BlockEditorPanel } from '@/components/BlockEditorPanel';
import { BlockListPanel } from '@/components/BlockListPanel';
import { Card } from '@/components/Card';
import { Chip } from '@/components/Chip';
import { SOCIAL_PLATFORMS, SocialPreviewOverlay, type SocialPlatform } from '@/components/SocialPreviewOverlay';
import { NoticeCard } from '@/components/NoticeCard';
import { PlacementEditorModal } from '@/components/PlacementEditorModal';
import { PreviewFrame, useSourceFrame } from '@/components/PreviewFrame';
import { PrimaryButton } from '@/components/PrimaryButton';
import { ScreenContainer } from '@/components/ScreenContainer';
import { StickyFooter } from '@/components/StickyFooter';
import { BUNDLED_FONT_MODULES } from '@/components/textFonts';
import { readFontFavorites, writeFontFavorites } from '@/components/fontFavorites';
import { WorkflowSteps } from '@/components/WorkflowSteps';
import { Colors, Radius, Spacing } from '@/constants/colors';
import { startQueue } from '@/services/exportQueue';
import type { OverlayInput } from '@/services/videoProcessor';
import * as overlayModel from '../../shared/overlays';
import type { Aspect, Background, TextBlock } from '@/store/useAppStore';
import { useAppStore } from '@/store/useAppStore';
import { useQueueStore } from '@/store/useQueueStore';
import { formatTime } from '@/utils/time';

/** Tallest the inline preview may get; its width follows from the aspect ratio. */
const PREVIEW_MAX_HEIGHT = 420;

/**
 * Opens a system settings screen and resolves once the user is back, so the split is
 * queued with the app in front. Android refuses a foreground service start otherwise.
 */
function openSettingsAndWait(open: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    let left = false;
    const finish = () => {
      clearTimeout(timer);
      subscription.remove();
      resolve();
    };
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') left = true;
      else if (left) finish();
    });
    // Settings never came up: carry on rather than leaving the button stuck.
    const timer = setTimeout(() => {
      if (!left) finish();
    }, 3000);
    if (!open()) finish();
  });
}

const ASPECT_RATIO: Record<Aspect, number> = {
  '9:16': 9 / 16,
  '1:1': 1,
  original: 16 / 9,
};

const ASPECT_LABEL: Record<Aspect, string> = {
  '9:16': '9:16 Reel',
  '1:1': '1:1',
  original: 'Original',
};

const BACKGROUND_LABEL: Record<Background, string> = {
  black: 'Black Bars',
  blur: 'Blurred',
  crop: 'Crop to Fill',
};

/** True once a block would actually draw something — an empty block costs a re-encode for nothing. */
function blockHasContent(block: TextBlock): boolean {
  return overlayModel.drawableText(block.text).trim() !== '' || block.showPart;
}

/** Strips the UI-only `id` — the exporter's `OverlayInput` shape matches `TextBlock` otherwise field-for-field. */
function toOverlayInput(block: TextBlock): OverlayInput {
  const { id: _id, ...rest } = block;
  return rest;
}

export default function PreviewScreen() {
  const videoUri = useAppStore((s) => s.videoUri);
  const videoAssetId = useAppStore((s) => s.videoAssetId);
  const aspect = useAppStore((s) => s.aspect);
  const background = useAppStore((s) => s.background);
  const audioTrack = useAppStore((s) => s.audioTrack);
  const audioTracks = useAppStore((s) => s.audioTracks);
  const title = useAppStore((s) => s.title);
  const overlayEnabled = useAppStore((s) => s.overlayEnabled);
  const setOverlayEnabled = useAppStore((s) => s.setOverlayEnabled);
  const blocks = useAppStore((s) => s.blocks);
  const addBlock = useAppStore((s) => s.addBlock);
  const removeBlock = useAppStore((s) => s.removeBlock);
  const updateBlock = useAppStore((s) => s.updateBlock);
  const moveBlock = useAppStore((s) => s.moveBlock);
  const albumMode = useAppStore((s) => s.albumMode);
  const albumName = useAppStore((s) => s.albumName);
  const albumId = useAppStore((s) => s.albumId);
  const segments = useAppStore((s) => s.segments);
  const reset = useAppStore((s) => s.reset);
  const size = useAppStore((s) => s.size);
  const speed = useAppStore((s) => s.speed);
  const keepPitch = useAppStore((s) => s.keepPitch);
  const enqueue = useQueueStore((s) => s.enqueue);
  const activeJobs = useQueueStore(
    (s) => s.jobs.filter((job) => job.status === 'running' || job.status === 'queued').length
  );

  // The bundled display faces, registered as RN font families so the preview shows the
  // real typeface rather than the system default. `fontAssets.ts` handles the ffmpeg
  // side of the same files separately — Metro needs its own literal require() list here.
  const [fontsLoaded] = useFonts(BUNDLED_FONT_MODULES);

  // ---- font favourites, persisted to a small JSON file (see fontFavorites.ts) ----
  const [fontFavorites, setFontFavorites] = useState<string[]>(() => readFontFavorites());
  const toggleFontFavorite = (fontId: string) => {
    setFontFavorites((current) => {
      const next = current.includes(fontId)
        ? current.filter((id) => id !== fontId)
        : [...current, fontId];
      writeFontFavorites(next);
      return next;
    });
  };

  // ---- which block the editor / draggable preview is acting on ----
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(blocks[0]?.id ?? null);
  useEffect(() => {
    if (blocks.some((block) => block.id === selectedBlockId)) return;
    setSelectedBlockId(blocks[0]?.id ?? null);
  }, [blocks, selectedBlockId]);
  const selectedBlock = blocks.find((block) => block.id === selectedBlockId) ?? null;

  const [placementEditorOpen, setPlacementEditorOpen] = useState(false);

  const sourceFrame = useSourceFrame(videoUri);
  const boxWidthLimit = useWindowDimensions().width - 2 * Spacing.md;
  const player = useVideoPlayer(videoUri ?? null, (p) => {
    // Defaults to 0, which never emits timeUpdate: clips would not stop at their end.
    p.timeUpdateEventInterval = 0.25;
  });

  // Hear the clips at the speed and pitch they will have.
  useEffect(() => {
    player.preservesPitch = keepPitch;
    player.playbackRate = speed;
  }, [player, speed, keepPitch]);

  // Play the audio track that will be exported. The player (ExoPlayer) numbers its own
  // tracks and may leave out ones it cannot decode on this device, so tracks are matched
  // by language first, and by position only when both lists are the same length.
  useEffect(() => {
    const apply = () => {
      if (audioTrack === 'none') {
        player.muted = true;
        return;
      }
      player.muted = false;
      const index = resolveAudioIndex(audioTracks, audioTrack);
      const want = index === null ? null : audioTracks?.[index];
      const available = player.availableAudioTracks ?? [];
      if (!want || available.length === 0) return;
      const lang = shortLanguage(want.language);
      const byLanguage = available.filter((t) => (t.language || '').toLowerCase().slice(0, 2) === lang);
      const pick =
        byLanguage.length === 1
          ? byLanguage[0]
          : available.length === (audioTracks?.length ?? 0)
            ? available[index!]
            : byLanguage[0];
      if (pick) player.audioTrack = pick;
    };
    apply();
    const sub = player.addListener('availableAudioTracksChange', apply);
    return () => sub.remove();
  }, [player, audioTrack, audioTracks]);
  const timeUpdate = useEvent(player, 'timeUpdate', null);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  // ---- preview box, for the small inline canvas ----
  const [previewBoxSize, setPreviewBoxSize] = useState({ width: 0, height: 0 });
  // How the clip will sit in each app. Opens on Instagram, marked Recommended, as on the
  // website. Only meaningful for a vertical export.
  const [socialPlatform, setSocialPlatform] = useState<SocialPlatform>('reels');
  const [showSafeZones, setShowSafeZones] = useState(false);
  const onPreviewBoxLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setPreviewBoxSize({ width, height });
  };

  const handleDragEnd = (id: string, x: number, y: number) => {
    const yBand: 'top' | 'center' | 'bottom' = y < 33 ? 'top' : y < 66 ? 'center' : 'bottom';
    // Close to the middle means the middle: a thumb can't hit it exactly.
    updateBlock(id, { x: Math.abs(x - 50) < 2 ? 50 : x, y, position: yBand });
  };

  // Pinching has just chosen a size by hand — leaving auto-fit on would silently
  // override it the next time this block renders, so it's turned off here too.
  const handlePinchEnd = (id: string, fontSize: number) => {
    updateBlock(id, { fontSize, autoFit: false });
  };

  const [removeOriginalFromGallery, setRemoveOriginalFromGallery] = useState(false);
  /** Guards against double-taps between queueing and navigating away. */
  const [exporting, setExporting] = useState(false);
  const exportingRef = useRef(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const activeSegment = useMemo(
    () => (activeIndex === null ? null : (segments.find((s) => s.index === activeIndex) ?? null)),
    [activeIndex, segments]
  );

  useEffect(() => {
    if (!activeSegment || !timeUpdate) return;
    if (timeUpdate.currentTime >= activeSegment.endSec * speed) {
      player.pause();
      setActiveIndex(null);
    }
  }, [timeUpdate, activeSegment, player, speed]);

  const playSegment = (index: number) => {
    const segment = segments.find((s) => s.index === index);
    if (!segment) return;
    player.currentTime = segment.startSec * speed;
    setActiveIndex(index);
    player.play();
  };

  /**
   * How far into the clip being previewed the playhead is.
   *
   * Blocks are timed against the start of their own clip, not the whole video, so the
   * segment's start has to come off — otherwise a block timed to the first three seconds
   * would vanish for every clip except the first.
   *
   * With nothing playing this is 0, which is the first frame: the moment most people are
   * designing against anyway.
   */
  const previewAtSec = useMemo(() => {
    if (!activeSegment || !timeUpdate) return 0;
    return Math.max(0, timeUpdate.currentTime / speed - activeSegment.startSec);
  }, [timeUpdate, activeSegment, speed]);

  const activeBlocks = useMemo(() => blocks.filter(blockHasContent), [blocks]);
  const overlayForExport: OverlayInput[] | undefined =
    overlayEnabled && activeBlocks.length > 0 ? activeBlocks.map(toOverlayInput) : undefined;

  const handleExport = async () => {
    // A ref, not the state: two fast taps both run before the state has re-rendered.
    if (exportingRef.current) return;
    exportingRef.current = true;
    setExporting(true);
    try {
      await queueExport();
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Could not start the split.');
    } finally {
      exportingRef.current = false;
      setExporting(false);
    }
  };

  const queueExport = async () => {
    if (!videoUri || segments.length === 0) return;

    setExportError(null);
    player.pause();

    // Both prompts have to happen here, with the UI up: the queue runner does its
    // work in the background, where Android won't surface a permission dialog.
    const permission = await MediaLibrary.requestPermissionsAsync();
    if (!permission.granted) {
      setExportError('Media library permission is required to save clips to your gallery.');
      return;
    }
    // A denial here is worth saying out loud rather than swallowing: Android will not
    // ask twice, and without the progress notification the export is both invisible
    // and, on ROMs that judge apps by it, far more likely to be killed when
    // backgrounded. The export still goes ahead — this is a warning, not a gate.
    const notifications = await requestNotificationPermission();
    if (!notifications) {
      await new Promise<void>((resolve) => {
        Alert.alert(
          'Notifications are off',
          'Without the progress notification, Android is much more likely to stop the ' +
            'export when you leave the app. You can turn notifications on for Clipyzy ' +
            'in Settings.',
          [
            { text: 'Export anyway', style: 'cancel', onPress: () => resolve() },
            {
              text: 'Open settings',
              onPress: () => void openSettingsAndWait(openNotificationSettings).then(resolve),
            },
          ],
          { cancelable: false }
        );
      });
    }

    // Ask about battery optimisation only when it would actually bite: a long export
    // that the user is likely to background. Prompting on a 30-second job would be
    // noise, and prompting at launch would be noise before it means anything.
    const longExport = segments.length > 8;
    if (longExport && !isIgnoringBatteryOptimizations()) {
      await new Promise<void>((resolve) => {
        Alert.alert(
          'Let Clipyzy finish in the background?',
          'Android may stop this export when you switch apps or lock the screen. ' +
            'Allowing it to run in the background keeps it going to the end.\n\n' +
            'On the next screen, find Clipyzy and choose “Don’t optimise” or “Allow”.',
          [
            { text: 'Not now', style: 'cancel', onPress: () => resolve() },
            {
              text: 'Open settings',
              onPress: () => void openSettingsAndWait(openBatterySettings).then(resolve),
            },
          ],
          { cancelable: false }
        );
      });
    }

    enqueue({
      title,
      sourceUri: videoUri,
      videoAssetId,
      segments,
      speed,
      keepPitch,
      aspect,
      background,
      size,
      audioTrack,
      overlay: overlayForExport,
      albumMode,
      albumName,
      albumId,
      removeOriginal: removeOriginalFromGallery,
    });

    startQueue();

    // Clears the import selection so the next video can be picked straight away.
    reset();
    router.dismissTo('/jobs');
  };

  if (!videoUri) {
    return (
      <ScreenContainer>
        <Text style={styles.emptyText}>Import a video first.</Text>
        <PrimaryButton title="Choose a Video" onPress={() => router.dismissTo('/')} />
      </ScreenContainer>
    );
  }

  const badge =
    aspect === 'original'
      ? ASPECT_LABEL[aspect]
      : `${ASPECT_LABEL[aspect]} • ${BACKGROUND_LABEL[background]}`;

  /**
   * The video surface for the full-screen editor.
   *
   * Two VideoViews cannot share one player: mounting the second takes the surface from
   * the first, which is why the full-screen editor came up black while the small preview
   * behind it kept the picture. The inline one stands down while this is up.
   */
  const renderVideoFrame = () => (
    <PreviewFrame
      player={player}
      background={aspect === 'original' ? 'black' : background}
      boxRatio={ASPECT_RATIO[aspect]}
      frame={sourceFrame}
      nativeControls={false}
    />
  );

  return (
    <ScreenContainer>
      <WorkflowSteps current="Preview" />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {aspect === '9:16' && (
          <View style={styles.socialBar}>
            <Text style={styles.socialLabel}>Preview as</Text>
            <View style={styles.socialRow}>
              {SOCIAL_PLATFORMS.map((p) => (
                <Chip key={p.value} selected={socialPlatform === p.value} onPress={() => setSocialPlatform(p.value)}>
                  {p.recommended ? `${p.label} ★` : p.label}
                </Chip>
              ))}
            </View>
            <View style={styles.safeRow}>
              <Text style={styles.socialLabel}>Show safe zones</Text>
              <Switch value={showSafeZones} onValueChange={setShowSafeZones} />
            </View>
          </View>
        )}

        <View
          style={[
            styles.playerBox,
            {
              aspectRatio: ASPECT_RATIO[aspect],
              // A width, not a maxWidth: the height is worked out before a maximum is
              // applied, which left the 9:16 box more than twice as tall as it should be.
              width: Math.min(boxWidthLimit, PREVIEW_MAX_HEIGHT * ASPECT_RATIO[aspect]),
            },
          ]}
          onLayout={onPreviewBoxLayout}
        >
          {/* Stood down while the full-screen editor holds the surface — see
              renderVideoFrame. Two VideoViews on one player leaves one of them black. */}
          {!placementEditorOpen && (
            <PreviewFrame
              player={player}
              background={aspect === 'original' ? 'black' : background}
              boxRatio={ASPECT_RATIO[aspect]}
              frame={sourceFrame}
              nativeControls
            />
          )}
          {aspect === '9:16' ? (
            <SocialPreviewOverlay
              platform={socialPlatform}
              showSafeZones={showSafeZones}
              width={previewBoxSize.width}
            />
          ) : null}
          {/* The format badge sits where the apps put their top bar; it steps aside
              while one of them is being previewed. */}
          {!(aspect === '9:16' && socialPlatform !== 'none') && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{badge}</Text>
            </View>
          )}

          {/* Live, draggable/pinchable stand-in for the burned-in text — see BlockCanvas.
              Font metrics differ from the exporter's, so this is an approximation of
              size/position, not a pixel-exact preview. */}
          {overlayEnabled && (
            <BlockCanvas
              blocks={activeBlocks}
              selectedId={selectedBlockId}
              atSec={previewAtSec}
              boxSize={previewBoxSize}
              fontsLoaded={fontsLoaded}
              onSelect={setSelectedBlockId}
              onDragEnd={handleDragEnd}
              onPinchEnd={handlePinchEnd}
            />
          )}
        </View>

        {/* Deliberately a full-width button rather than a chip. The small preview is
            barely bigger than a thumb, so the full-screen editor is where placing text
            actually happens — and a quiet chip beneath the frame read as a minor option
            rather than the way in. */}
        {overlayEnabled && (
          <PrimaryButton
            title="⤢  Place text full-screen"
            onPress={() => setPlacementEditorOpen(true)}
            variant="secondary"
          />
        )}

        <Text style={styles.sectionLabel}>Segments</Text>
        {/* FlatList, not a mapped ScrollView: a 10-hour source can produce thousands of
            clips, and rendering them all at once freezes the screen. */}
        <FlatList
          horizontal
          data={segments}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}
          keyExtractor={(segment) => String(segment.index)}
          initialNumToRender={12}
          windowSize={5}
          removeClippedSubviews
          renderItem={({ item }) => (
            <Chip selected={activeIndex === item.index} onPress={() => playSegment(item.index)}>
              {`Clip ${item.index + 1}  ${formatTime(item.startSec)}–${formatTime(item.endSec)}`}
            </Chip>
          )}
          ListEmptyComponent={<Text style={styles.emptyText}>No segments yet — go back to Split.</Text>}
        />

        <Card>
          <View style={styles.toggleRow}>
            <View style={styles.toggleText}>
              <Text style={styles.cardTitle}>Text Overlay</Text>
              <Text style={styles.cardSubtitle}>
                {overlayEnabled ? 'Add text to every clip' : 'Add a title or part number to every clip.'}
              </Text>
            </View>
            <Switch
              value={overlayEnabled}
              onValueChange={setOverlayEnabled}
              disabled={exporting}
              trackColor={{ false: Colors.disabled, true: Colors.accent }}
              thumbColor={Colors.text}
            />
          </View>

          {overlayEnabled && (
            <>
              <Text style={styles.fieldLabel}>Blocks</Text>
              <BlockListPanel
                blocks={blocks}
                selectedId={selectedBlockId}
                onSelect={setSelectedBlockId}
                onAdd={() => {
                  const id = addBlock();
                  if (id) setSelectedBlockId(id);
                }}
                onRemove={(id) => removeBlock(id)}
                onMove={(id, direction) => moveBlock(id, direction)}
              />

              {selectedBlock ? (
                <BlockEditorPanel
                  block={selectedBlock}
                  favorites={fontFavorites}
                  fontsLoaded={fontsLoaded}
                  onToggleFavorite={toggleFontFavorite}
                  onChange={(patch) => updateBlock(selectedBlock.id, patch)}
                  disabled={exporting}
                />
              ) : (
                <Text style={styles.hint}>Add a block to start editing it.</Text>
              )}

              {activeBlocks.length === 0 && (
                <Text style={styles.hint}>
                  Nothing to show — add text or turn on the part number in a block.
                </Text>
              )}
            </>
          )}
        </Card>

        {aspect === 'original' &&
          ((overlayEnabled && activeBlocks.length > 0) || speed !== 1 ? (
            <NoticeCard
              tone="warning"
              title="This needs re-encoding"
              message="Text or another speed makes splitting slower and may increase file size."
            />
          ) : (
            <NoticeCard tone="success" title="Instant split" message="No re-encoding required." />
          ))}

        <Card>
          <View style={styles.toggleRow}>
            <View style={styles.toggleText}>
              <Text style={styles.cardTitle}>Also remove original from gallery</Text>
              <Text style={styles.cardSubtitle}>
                {videoAssetId
                  ? 'The original video will be removed only after all clips are successfully created.'
                  : "Unavailable for this video. It was picked through Google Photos, which doesn't hand the app a reference to the gallery file. Pick it from Gallery or Files to enable this."}
              </Text>
            </View>
            <Switch
              value={removeOriginalFromGallery}
              onValueChange={setRemoveOriginalFromGallery}
              disabled={exporting || !videoAssetId}
              trackColor={{ false: Colors.disabled, true: Colors.accent }}
              thumbColor={Colors.text}
            />
          </View>
        </Card>

        {exportError && <Text style={styles.error}>{exportError}</Text>}
      </ScrollView>

      <StickyFooter>
        <PrimaryButton
          title={
            exporting
              ? 'Queueing…'
              : activeJobs > 0
                  ? `Add ${segments.length} Clips to Queue`
                  : `Split ${segments.length} Clip${segments.length === 1 ? '' : 's'}`
          }
          onPress={handleExport}
          disabled={exporting || segments.length === 0}
        />
      </StickyFooter>

      <PlacementEditorModal
        visible={placementEditorOpen}
        aspectRatio={ASPECT_RATIO[aspect]}
        blocks={activeBlocks}
        selectedId={selectedBlockId}
        atSec={previewAtSec}
        fontsLoaded={fontsLoaded}
        onSelect={setSelectedBlockId}
        onDragEnd={handleDragEnd}
        onPinchEnd={handlePinchEnd}
        onDone={() => setPlacementEditorOpen(false)}
        renderFrame={renderVideoFrame}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  socialBar: { gap: 6 },
  socialLabel: { color: Colors.textSecondary, fontSize: 12, fontWeight: '600' },
  socialRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  safeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  scroll: { flex: 1 },
  scrollContent: { gap: Spacing.sm, paddingBottom: Spacing.sm },
  playerBox: {
    alignSelf: 'center',
    backgroundColor: '#000',
    borderRadius: Radius.md,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: Spacing.sm,
    left: Spacing.sm,
    backgroundColor: 'rgba(0,0,0,0.65)',
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
  },
  badgeText: { color: Colors.text, fontSize: 11, fontWeight: '700' },
  sectionLabel: { color: Colors.text, fontSize: 14, fontWeight: '700' },
  chipRow: { gap: Spacing.sm, paddingVertical: Spacing.xs },
  cardTitle: { color: Colors.text, fontSize: 14, fontWeight: '700' },
  cardSubtitle: { color: Colors.textSecondary, fontSize: 12, lineHeight: 17 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.md },
  toggleText: { flex: 1, gap: 2 },
  fieldLabel: { color: Colors.textSecondary, fontSize: 12, fontWeight: '600', marginTop: Spacing.xs },
  hint: { color: Colors.textSecondary, fontSize: 12 },
  error: { color: Colors.danger, fontSize: 13 },
  emptyText: { color: Colors.textMuted, textAlign: 'center', marginTop: Spacing.lg },
});
