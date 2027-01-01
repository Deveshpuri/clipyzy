import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { Card } from '@/components/Card';
import { Chip } from '@/components/Chip';
import { PrimaryButton } from '@/components/PrimaryButton';
import { ScreenContainer } from '@/components/ScreenContainer';
import { SegmentTimeline } from '@/components/SegmentTimeline';
import { SelectableCard } from '@/components/SelectableCard';
import { StickyFooter } from '@/components/StickyFooter';
import { WorkflowSteps } from '@/components/WorkflowSteps';
import { Colors, Radius, Spacing } from '@/constants/colors';
import { useAppStore } from '@/store/useAppStore';
import { computeFixedSegments, computeRandomSegments, type Segment } from '@/utils/segments';
import { formatTime } from '@/utils/time';

const FIXED_PRESETS = [15, 30, 60];
const SPEED_PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2];

export default function SplitScreen() {
  const sourceSec = useAppStore((s) => s.durationSec);
  const speed = useAppStore((s) => s.speed);
  const keepPitch = useAppStore((s) => s.keepPitch);
  const setSpeed = useAppStore((s) => s.setSpeed);
  const setKeepPitch = useAppStore((s) => s.setKeepPitch);
  /** How long the video is once sped up or slowed down: what the clips are cut from. */
  const durationSec = sourceSec / speed;
  const splitMode = useAppStore((s) => s.splitMode);
  const fixedSeconds = useAppStore((s) => s.fixedSeconds);
  const randomMin = useAppStore((s) => s.randomMin);
  const randomMax = useAppStore((s) => s.randomMax);
  const setSplitMode = useAppStore((s) => s.setSplitMode);
  const setFixedSeconds = useAppStore((s) => s.setFixedSeconds);
  const setRandomRange = useAppStore((s) => s.setRandomRange);
  const setSegments = useAppStore((s) => s.setSegments);

  const [customFixedText, setCustomFixedText] = useState(
    FIXED_PRESETS.includes(fixedSeconds) ? '' : String(fixedSeconds)
  );
  const [speedText, setSpeedText] = useState(SPEED_PRESETS.includes(speed) ? '' : String(speed));
  const typedSpeed = Number(speedText.replace(',', '.'));
  const speedInvalid = speedText !== '' && !(typedSpeed >= 0.5 && typedSpeed <= 2);
  const [minText, setMinText] = useState(String(randomMin));
  const [maxText, setMaxText] = useState(String(randomMax));

  const parsedMin = Number(minText);
  const parsedMax = Number(maxText);
  const randomValid =
    Number.isFinite(parsedMin) && Number.isFinite(parsedMax) && parsedMin > 0 && parsedMax > parsedMin;

  useEffect(() => {
    if (randomValid && (parsedMin !== randomMin || parsedMax !== randomMax)) {
      setRandomRange(parsedMin, parsedMax);
    }
  }, [parsedMin, parsedMax, randomValid, randomMin, randomMax, setRandomRange]);

  // Anything under a second rounds to a zero-length clip, so it is refused out loud
  // rather than silently leaving the previous estimate on screen.
  const customInvalid = splitMode === 'fixed' && customFixedText !== '' && !(Number(customFixedText) >= 1);

  const segments: Segment[] = useMemo(() => {
    if (durationSec <= 0 || customInvalid || speedInvalid) return [];
    if (splitMode === 'fixed') {
      return fixedSeconds > 0 ? computeFixedSegments(durationSec, fixedSeconds) : [];
    }
    return randomValid ? computeRandomSegments(durationSec, randomMin, randomMax) : [];
  }, [durationSec, splitMode, fixedSeconds, randomValid, randomMin, randomMax, customInvalid, speedInvalid]);

  useEffect(() => {
    setSegments(segments);
  }, [segments, setSegments]);

  const canProceed = segments.length > 0;
  const durations = useMemo(() => segments.map((s) => s.endSec - s.startSec), [segments]);

  const selectPreset = (seconds: number) => {
    setCustomFixedText('');
    setFixedSeconds(seconds);
  };

  const onCustomFixedChange = (text: string) => {
    setCustomFixedText(text);
    const value = Number(text);
    if (Number.isFinite(value) && value >= 1) {
      setFixedSeconds(Math.round(value));
    }
  };

  const onSpeedChange = (text: string) => {
    setSpeedText(text);
    const value = Number(text.replace(',', '.'));
    if (text !== '' && value >= 0.5 && value <= 2) setSpeed(Math.round(value * 100) / 100);
  };

  return (
    <ScreenContainer>
      <WorkflowSteps current="Split" />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.subtitle}>How do you want to split your video?</Text>

        <View style={styles.modeRow}>
          <SelectableCard
            label="FIXED"
            description="Same duration for every clip"
            selected={splitMode === 'fixed'}
            onPress={() => setSplitMode('fixed')}
          />
          <SelectableCard
            label="RANDOM"
            description="Different duration for each clip"
            selected={splitMode === 'random'}
            onPress={() => setSplitMode('random')}
          />
        </View>

        {splitMode === 'fixed' ? (
          <Card title="Fixed duration" subtitle="Every clip will have the same duration.">
            <View style={styles.chipRow}>
              {FIXED_PRESETS.map((seconds) => (
                <Chip
                  key={seconds}
                  selected={fixedSeconds === seconds && customFixedText === ''}
                  onPress={() => selectPreset(seconds)}
                >
                  {`${seconds} sec`}
                </Chip>
              ))}
            </View>
            <Text style={styles.fieldLabel}>Custom duration</Text>
            <View style={styles.inputRow}>
              <TextInput
                style={[styles.input, styles.inputFlex]}
                placeholder={String(fixedSeconds)}
                placeholderTextColor={Colors.textMuted}
                keyboardType="number-pad"
                value={customFixedText}
                onChangeText={onCustomFixedChange}
              />
              <Text style={styles.unit}>seconds</Text>
            </View>
            {customInvalid && <Text style={styles.error}>Enter 1 second or more.</Text>}
          </Card>
        ) : (
          <Card
            title="Random duration"
            subtitle="Each clip gets a different duration within your selected range."
          >
            <Text style={styles.fieldLabel}>Minimum</Text>
            <View style={styles.inputRow}>
              <TextInput
                style={[styles.input, styles.inputFlex]}
                placeholder="25"
                placeholderTextColor={Colors.textMuted}
                keyboardType="number-pad"
                value={minText}
                onChangeText={setMinText}
              />
              <Text style={styles.unit}>seconds</Text>
            </View>

            <Text style={styles.fieldLabel}>Maximum</Text>
            <View style={styles.inputRow}>
              <TextInput
                style={[styles.input, styles.inputFlex]}
                placeholder="45"
                placeholderTextColor={Colors.textMuted}
                keyboardType="number-pad"
                value={maxText}
                onChangeText={setMaxText}
              />
              <Text style={styles.unit}>seconds</Text>
            </View>

            {!randomValid && (
              <Text style={styles.error}>Enter a minimum above 0 and a maximum larger than it.</Text>
            )}
          </Card>
        )}

        <Card title="Speed" subtitle="Changed before the video is cut, so clips keep the length you chose.">
          <View style={styles.chipRow}>
            {SPEED_PRESETS.map((value) => (
              <Chip
                key={value}
                selected={speed === value && speedText === ''}
                onPress={() => {
                  setSpeedText('');
                  setSpeed(value);
                }}
              >
                {value === 1 ? 'Original' : `${value}x`}
              </Chip>
            ))}
          </View>
          <Text style={styles.fieldLabel}>Custom speed</Text>
          <View style={styles.inputRow}>
            <TextInput
              style={[styles.input, styles.inputFlex]}
              placeholder={String(speed)}
              placeholderTextColor={Colors.textMuted}
              accessibilityLabel="Custom speed, 0.5 to 2"
              keyboardType="decimal-pad"
              value={speedText}
              onChangeText={onSpeedChange}
            />
            <Text style={styles.unit}>0.5 to 2</Text>
          </View>
          {speedInvalid && <Text style={styles.error}>Enter a speed from 0.5 to 2.</Text>}
          {speed !== 1 && (
            <View style={styles.inputRow}>
              <View style={styles.inputFlex}>
                <Text style={styles.pitchLabel}>Keep the voice natural</Text>
                <Text style={styles.resultDetail}>
                  {keepPitch
                    ? 'Only the speed changes. Voices keep their normal pitch.'
                    : `Voices get ${speed > 1 ? 'higher' : 'deeper'}, like a tape played ${speed > 1 ? 'fast' : 'slow'}.`}
                </Text>
              </View>
              <Switch
                value={keepPitch}
                onValueChange={setKeepPitch}
                accessibilityLabel="Keep the voice natural"
                trackColor={{ false: Colors.disabled, true: Colors.accent }}
                thumbColor={Colors.text}
              />
            </View>
          )}
        </Card>

        {canProceed && (
          <Card>
            <Text style={styles.resultLabel}>Estimated output</Text>
            <Text style={styles.resultCount}>
              {segments.length} clip{segments.length === 1 ? '' : 's'}
            </Text>
            <Text style={styles.resultDetail}>
              {formatTime(durationSec)} video
              {speed === 1 ? '' : ` (${formatTime(sourceSec)} at ${speed}x)`}
              {splitMode === 'fixed'
                ? ` → ${fixedSeconds} sec per clip`
                : ` · ${randomMin}–${randomMax} sec per clip`}
            </Text>

            <SegmentTimeline durations={durations} />

            <Pressable onPress={() => router.navigate('/segments')} style={styles.linkRow}>
              <Text style={styles.linkText}>See all clips →</Text>
            </Pressable>
          </Card>
        )}
      </ScrollView>

      <StickyFooter>
        <PrimaryButton title="Next" onPress={() => router.navigate('/format')} disabled={!canProceed} />
      </StickyFooter>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  scrollContent: { gap: Spacing.sm, paddingBottom: Spacing.sm },
  subtitle: { color: Colors.textSecondary, fontSize: 13 },
  modeRow: { flexDirection: 'row', gap: Spacing.sm },
  fieldLabel: { color: Colors.textSecondary, fontSize: 12, fontWeight: '600', marginTop: Spacing.xs },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  inputFlex: { flex: 1 },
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
  unit: { color: Colors.textSecondary, fontSize: 13 },
  error: { color: Colors.danger, fontSize: 12 },
  pitchLabel: { color: Colors.text, fontSize: 14, fontWeight: '600' },
  resultLabel: { color: Colors.textSecondary, fontSize: 12, fontWeight: '600' },
  resultCount: { color: Colors.text, fontSize: 22, fontWeight: '800' },
  resultDetail: { color: Colors.textSecondary, fontSize: 12 },
  linkRow: { minHeight: 44, justifyContent: 'center' },
  linkText: { color: Colors.accent, fontSize: 13, fontWeight: '700' },
});
