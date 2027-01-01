import { router } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { NoticeCard } from '@/components/NoticeCard';
import { PrimaryButton } from '@/components/PrimaryButton';
import { ScreenContainer } from '@/components/ScreenContainer';
import { SelectableCard } from '@/components/SelectableCard';
import { StickyFooter } from '@/components/StickyFooter';
import { WorkflowSteps } from '@/components/WorkflowSteps';
import { Colors, Spacing } from '@/constants/colors';
import type { OutputSize } from '../../shared/outputSize';
import type { Aspect, Background } from '@/store/useAppStore';
import { useAppStore } from '@/store/useAppStore';

const ASPECT_OPTIONS: { label: string; description: string; badge?: string; value: Aspect }[] = [
  { label: '9:16', description: 'Reel / Story', badge: 'Recommended', value: '9:16' },
  { label: '1:1', description: 'Square', value: '1:1' },
  { label: 'Original', description: 'Keep original', value: 'original' },
];

const BACKGROUND_OPTIONS: { label: string; description: string; badge?: string; value: Background }[] = [
  { label: 'Black Bars', description: 'Letterbox the video', value: 'black' },
  { label: 'Blurred', description: 'Blurred copy behind', badge: 'Recommended', value: 'blur' },
  { label: 'Crop to Fill', description: 'Zoom in, trim edges', value: 'crop' },
];

const SIZE_OPTIONS: { label: string; description: string; badge?: string; value: OutputSize }[] = [
  { label: 'Small size', description: 'About 4 MB a minute, 540 px wide', badge: 'Saves space', value: 'small' },
  { label: 'Full quality', description: '23–60 MB a minute, 1080 px wide', value: 'full' },
];

export default function FormatScreen() {
  const aspect = useAppStore((s) => s.aspect);
  const background = useAppStore((s) => s.background);
  const setAspect = useAppStore((s) => s.setAspect);
  const setBackground = useAppStore((s) => s.setBackground);
  const size = useAppStore((s) => s.size);
  const setSize = useAppStore((s) => s.setSize);
  const audioTracks = useAppStore((s) => s.audioTracks);
  const audioTrack = useAppStore((s) => s.audioTrack);
  const setAudioTrack = useAppStore((s) => s.setAudioTrack);
  // A real choice only: more than one track. A single-track file has nothing to pick.
  const showAudio = (audioTracks?.length ?? 0) > 1;
  const selectedAudio = audioTrack === 'none' ? 'none' : audioTrack ?? audioTracks?.find((t) => t.isDefault)?.index;

  return (
    <ScreenContainer>
      <WorkflowSteps current="Format" />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.subtitle}>Choose how your clips should fit the screen.</Text>

        <Text style={styles.sectionLabel}>Aspect ratio</Text>
        <View style={styles.aspectRow}>
          {ASPECT_OPTIONS.map((option) => (
            <SelectableCard
              key={option.value}
              label={option.label}
              description={option.description}
              badge={option.badge}
              selected={aspect === option.value}
              onPress={() => setAspect(option.value)}
            />
          ))}
        </View>

        {aspect === 'original' ? (
          <NoticeCard
            tone="success"
            title="Original format"
            message="No reformatting needed. Unless you add text or change the speed, clips are cut without re-encoding."
          />
        ) : (
          <>
            <Text style={styles.sectionLabel}>When the video doesn&apos;t fit</Text>
            <View style={styles.backgroundColumn}>
              {BACKGROUND_OPTIONS.map((option) => (
                <SelectableCard
                  key={option.value}
                  label={option.label}
                  description={option.description}
                  badge={option.badge}
                  selected={background === option.value}
                  onPress={() => setBackground(option.value)}
                />
              ))}
            </View>
            <Text style={styles.sectionLabel}>Clip size</Text>
            <View style={styles.backgroundColumn}>
              {SIZE_OPTIONS.map((option) => (
                <SelectableCard
                  key={option.value}
                  label={option.label}
                  description={option.description}
                  badge={option.badge}
                  selected={size === option.value}
                  onPress={() => setSize(option.value)}
                />
              ))}
            </View>
          </>
        )}

        {showAudio ? (
          <>
            <Text style={styles.sectionLabel}>Audio track</Text>
            <Text style={styles.hint}>
              This video has {audioTracks!.length} audio tracks. The one you pick is what the clips
              get, as AAC stereo — what Instagram, TikTok and Shorts expect.
            </Text>
            <View style={styles.backgroundColumn}>
              {audioTracks!.map((t) => (
                <SelectableCard
                  key={t.index}
                  label={t.languageLabel}
                  description={[t.name && t.name !== t.languageLabel ? t.name : '', t.codec, t.channelLabel]
                    .filter(Boolean)
                    .join(' · ')}
                  badge={t.isDefault ? 'Default' : undefined}
                  selected={selectedAudio === t.index}
                  onPress={() => setAudioTrack(t.index)}
                />
              ))}
              <SelectableCard
                label="No audio"
                description="Export silent clips"
                selected={selectedAudio === 'none'}
                onPress={() => setAudioTrack('none')}
              />
            </View>
          </>
        ) : null}
      </ScrollView>

      <StickyFooter>
        <PrimaryButton title="Next" onPress={() => router.navigate('/preview')} />
      </StickyFooter>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  scrollContent: { gap: Spacing.sm, paddingBottom: Spacing.sm },
  subtitle: { color: Colors.textSecondary, fontSize: 13 },
  sectionLabel: { color: Colors.text, fontSize: 14, fontWeight: '700' },
  aspectRow: { flexDirection: 'row', gap: Spacing.sm },
  backgroundColumn: { gap: Spacing.sm },
  hint: { color: Colors.textSecondary, fontSize: 12, lineHeight: 17 },
});
