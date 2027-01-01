/**
 * A short "how this works" shown once, the first time someone reaches the app.
 *
 * Four cards, because four is what it actually takes to go from a long video to clips
 * in the gallery, and a tour longer than the task it explains gets skipped. Dismissed
 * permanently on the device — a first-run tour that reappears is an irritation, not a
 * help — and skippable from the first card, since plenty of people would rather just
 * press things.
 */
import { Directory, File, Paths } from 'expo-file-system';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { PrimaryButton } from '@/components/PrimaryButton';
import { Colors, Radius, Spacing } from '@/constants/colors';

const seenFile = new File(new Directory(Paths.document), 'how-to-seen.json');

export function hasSeenHowTo(): boolean {
  try {
    return seenFile.exists;
  } catch {
    // If we cannot tell, assume it has been seen. Showing the tour to someone who has
    // already read it is worse than never showing it to someone who has not.
    return true;
  }
}

function markSeen(): void {
  try {
    seenFile.write(JSON.stringify({ at: Date.now() }));
  } catch {
    // Not fatal; the worst case is it appears once more.
  }
}

const STEPS = [
  {
    glyph: '🎬',
    title: 'Pick a long video',
    body: 'A podcast, a stream, a lecture. Import it from your gallery, your files or a direct link.',
  },
  {
    glyph: '✂️',
    title: 'Choose how to cut it',
    body: 'Fixed lengths or a random range, then the shape: 9:16, square or original. Add text and place it wherever you like.',
  },
  {
    glyph: '📱',
    title: 'Split on your phone',
    body: 'Free and unlimited. It works offline and your video never leaves the phone.',
  },
  {
    glyph: '📥',
    title: 'Save and post',
    body: 'Clips land in your gallery, numbered in order, ready for Reels, Shorts and TikTok. Splitting keeps running if you leave the app.',
  },
];

export function HowToOverlay({ onDone }: { onDone: () => void }) {
  const [index, setIndex] = useState(0);
  const step = STEPS[index];
  const isLast = index === STEPS.length - 1;

  const finish = () => {
    markSeen();
    onDone();
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={finish}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.glyph}>{step.glyph}</Text>
          <Text style={styles.title}>{step.title}</Text>
          <Text style={styles.body}>{step.body}</Text>

          <View style={styles.dots}>
            {STEPS.map((entry, i) => (
              <View key={entry.title} style={[styles.dot, i === index && styles.dotActive]} />
            ))}
          </View>

          <PrimaryButton
            title={isLast ? 'Start splitting' : 'Next'}
            onPress={() => (isLast ? finish() : setIndex(index + 1))}
          />

          {!isLast && (
            <Pressable onPress={finish} hitSlop={8}>
              <Text style={styles.skip}>Skip</Text>
            </Pressable>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.lg,
    gap: Spacing.sm,
    alignItems: 'center',
  },
  glyph: { fontSize: 44 },
  title: { color: Colors.text, fontSize: 20, fontWeight: '800', textAlign: 'center' },
  body: {
    color: Colors.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: Spacing.xs,
  },
  dots: { flexDirection: 'row', gap: 6, marginBottom: Spacing.sm },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: Colors.border },
  dotActive: { backgroundColor: Colors.accent, width: 18 },
  skip: { color: Colors.textMuted, fontSize: 13, fontWeight: '600', paddingTop: Spacing.xs },
});
