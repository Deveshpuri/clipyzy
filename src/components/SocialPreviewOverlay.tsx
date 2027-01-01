import { StyleSheet, Text, View } from 'react-native';

export type SocialPlatform = 'none' | 'reels' | 'tiktok' | 'shorts';

export const SOCIAL_PLATFORMS: { value: SocialPlatform; label: string; recommended?: boolean }[] = [
  { value: 'none', label: 'Clean' },
  { value: 'reels', label: 'Instagram', recommended: true },
  { value: 'tiktok', label: 'TikTok' },
  { value: 'shorts', label: 'YouTube Shorts' },
];

/**
 * Where a platform's own buttons and caption sit over a vertical clip.
 *
 * A creator burning text into a clip could not tell whether it would end up under the
 * app's action rail or caption until it was posted. This draws those areas over the
 * preview — generic shapes and glyphs, no logos: a layout guide, not a copy of anyone's
 * interface.
 *
 * Sized as fractions of the frame width, so it scales with whatever size the preview
 * box is laid out at. Touch-transparent: the draggable text on top keeps working.
 */
export function SocialPreviewOverlay({
  platform,
  showSafeZones,
  width,
}: {
  platform: SocialPlatform;
  showSafeZones: boolean;
  width: number;
}) {
  if ((platform === 'none' && !showSafeZones) || width <= 0) return null;
  const u = width / 100; // one "container width" unit, as the web overlay uses cqw
  const shadow = { textShadowColor: 'rgba(0,0,0,0.8)', textShadowRadius: 3 };

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {showSafeZones && (
        <>
          {/* The bands the apps' own UI covers: caption along the bottom, action rail
              up the right. Text burned in here can end up hidden on a phone. */}
          <View style={[styles.safe, { left: 0, right: 0, bottom: 0, height: '20%' }]} />
          <View style={[styles.safe, { right: 0, top: '30%', bottom: '20%', width: '16%' }]} />
        </>
      )}

      {platform !== 'none' && (
        <>
          <View style={[styles.shade, { height: '38%' }]} />

          <View style={[styles.top, { top: 3.5 * u, paddingLeft: platform === 'reels' ? 5 * u : 0 }]}>
            {platform === 'reels' && <Text style={[styles.topText, shadow, { fontSize: 4.6 * u }]}>Reels</Text>}
            {platform === 'tiktok' && (
              <View style={{ flexDirection: 'row', gap: 4 * u, alignSelf: 'center' }}>
                <Text style={[styles.topText, shadow, { fontSize: 4.6 * u, opacity: 0.65 }]}>Following</Text>
                <Text style={[styles.topText, shadow, styles.topActive, { fontSize: 4.6 * u }]}>For You</Text>
              </View>
            )}
          </View>

          <View style={[styles.rail, { right: 3 * u, bottom: 22 * u, gap: 5 * u }]}>
            {platform === 'tiktok' && <View style={[styles.avatar, { width: 10 * u, height: 10 * u }]} />}
            {['♥', '💬', '➦'].map((glyph) => (
              <Text key={glyph} style={[styles.glyph, shadow, { fontSize: 7.5 * u }]}>
                {glyph}
              </Text>
            ))}
          </View>

          <View style={[styles.bottom, { left: 4 * u, right: 20 * u, bottom: 7 * u, gap: 1.4 * u }]}>
            <View style={styles.userRow}>
              <View style={[styles.avatar, { width: 7 * u, height: 7 * u }]} />
              <Text style={[styles.user, shadow, { fontSize: 4 * u, marginLeft: 2 * u }]}>@yourname</Text>
              {platform !== 'tiktok' && (
                <Text
                  style={[
                    styles.follow,
                    { fontSize: 3.2 * u, marginLeft: 2 * u, paddingHorizontal: 2.4 * u },
                    platform === 'shorts' && styles.followShorts,
                  ]}
                >
                  {platform === 'shorts' ? 'Subscribe' : 'Follow'}
                </Text>
              )}
            </View>
            <Text style={[styles.caption, shadow, { fontSize: 3.8 * u }]}>Your caption goes here…</Text>
            {platform !== 'shorts' && (
              <Text style={[styles.caption, shadow, { fontSize: 3.4 * u, opacity: 0.9 }]}>♪ Original audio</Text>
            )}
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: {
    position: 'absolute',
    backgroundColor: 'rgba(248, 113, 113, 0.2)',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: 'rgba(248, 113, 113, 0.85)',
  },
  shade: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.28)' },
  top: { position: 'absolute', left: 0, right: 0 },
  topText: { color: '#fff', fontWeight: '700' },
  topActive: { borderBottomWidth: 2, borderBottomColor: '#fff' },
  rail: { position: 'absolute', alignItems: 'center' },
  glyph: { color: '#fff' },
  avatar: { borderRadius: 999, backgroundColor: '#7c6cff', borderWidth: 1.5, borderColor: '#fff' },
  bottom: { position: 'absolute' },
  userRow: { flexDirection: 'row', alignItems: 'center' },
  user: { color: '#fff', fontWeight: '700' },
  follow: {
    color: '#fff',
    fontWeight: '700',
    borderWidth: 1,
    borderColor: '#fff',
    borderRadius: 6,
    overflow: 'hidden',
  },
  followShorts: { backgroundColor: '#fff', color: '#000', borderRadius: 999 },
  caption: { color: '#fff' },
});
