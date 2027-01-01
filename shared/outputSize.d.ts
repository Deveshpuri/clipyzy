export type OutputSize = 'small' | 'full';
type Dims = { width: number; height: number };

export const SMALL_SCALE: number;
export const SMALL_VIDEO_BITRATE: number;
export const SMALL_AUDIO_BITRATE: number;
export function targetDims(aspect: string, size: OutputSize): Dims | null;
export function tooBigToCopy(source: Dims, dims: Dims | null, size: OutputSize): boolean;
