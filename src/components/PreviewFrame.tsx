import { Image } from 'expo-image';
import { VideoView, type VideoPlayer } from 'expo-video';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { Background } from '@/store/useAppStore';

/** A frame of the source: fills the blurred background and gives the video's true shape. */
export type SourceFrame = { uri: string; width: number; height: number };

export function useSourceFrame(videoUri: string | null): SourceFrame | null {
  const [frame, setFrame] = useState<(SourceFrame & { source: string }) | null>(null);

  useEffect(() => {
    if (!videoUri) return;
    let current = true;
    VideoThumbnails.getThumbnailAsync(videoUri, { time: 1000, quality: 0.3 })
      .then(({ uri, width, height }) => {
        if (current && width > 0 && height > 0) setFrame({ uri, width, height, source: videoUri });
      })
      .catch(() => {
        // No frame, no blur: the preview falls back to black bars.
      });
    return () => {
      current = false;
    };
  }, [videoUri]);

  return frame?.source === videoUri ? frame : null;
}

type Props = {
  player: VideoPlayer;
  background: Background;
  /** Width over height of the box this fills. */
  boxRatio: number;
  frame: SourceFrame | null;
  nativeControls: boolean;
};

/**
 * The video as the export will frame it. The blur is a still: a second moving copy of the
 * video would need a second decoder just for a background nobody looks at.
 */
export function PreviewFrame({ player, background, boxRatio, frame, nativeControls }: Props) {
  const blurred = background === 'blur' && frame !== null;
  const ratio = frame ? frame.width / frame.height : 0;

  return (
    <View style={styles.fill}>
      {blurred && (
        <Image source={{ uri: frame.uri }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={12} />
      )}
      {/* The player paints its own bars black, so over a blur it is only as big as the picture. */}
      <VideoView
        player={player}
        style={blurred ? [ratio > boxRatio ? styles.fullWidth : styles.fullHeight, { aspectRatio: ratio }] : styles.video}
        contentFit={background === 'crop' ? 'cover' : 'contain'}
        nativeControls={nativeControls}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' },
  video: { width: '100%', height: '100%' },
  fullWidth: { width: '100%' },
  fullHeight: { height: '100%' },
});
