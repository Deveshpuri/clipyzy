import type { AudioChoice, AudioTrackInfo } from '../services/audioTracks';
import { create } from 'zustand';

import type { OutputSize } from '../../shared/outputSize';
import type { Segment } from '@/utils/segments';
// The block model lives in shared/ so the app and the server agree on what a text block
// means and what its defaults are — see shared/overlays.js. No .d.ts exists for it, so
// this is an implicit-any import (allowJs), same as src/services/videoProcessor.ts.
import * as overlayModel from '../../shared/overlays';

export type Aspect = '9:16' | '1:1' | 'original';
export type Background = 'black' | 'blur' | 'crop';
export type SplitMode = 'fixed' | 'random';
/** Where exported clips land in the gallery: loose, in a new album, or in one that already exists. */
export type AlbumMode = 'none' | 'new' | 'existing';
/** Vertical placement fallback for a text block — used only when x/y are absent. */
export type OverlayPosition = 'top' | 'center' | 'bottom';

/** Server default outline/box on-state — see `DEFAULTS` in shared/overlays.js. */
const STROKE_WIDTH_ON = 3;
const BOX_OPACITY_ON = 0.45;

/** More than this on one clip is a collage, not a caption — mirrors shared/overlays.js. */
export const MAX_BLOCKS: number = overlayModel.MAX_BLOCKS ?? 5;

/**
 * One burned-in text block, as the editor holds it.
 *
 * Shaped to match `OverlayInput` in src/services/videoProcessor.ts field-for-field
 * (minus `id`, which is UI-only — the exporter never sees it) so exporting is a plain
 * `.map(({ id, ...rest }) => rest)` with nothing left to translate.
 */
export type TextBlock = {
  /** UI-only identity for list keys, selection and drag targeting. Never exported. */
  id: string;
  text: string;
  /** Appends `Part N` to the block, on its own line. */
  showPart: boolean;
  /** false → the block appears only on part 1, not on every clip. */
  everyPart: boolean;
  font: string;
  /** true → `fontSize` is a maximum, and the real size is computed to fit the frame. */
  autoFit: boolean;
  fontSize: number;
  /** Free-placement centre, percent of frame (0..100). */
  x: number;
  y: number;
  /** Fallback the server (and the on-device drawtext filter) use if x/y were ever absent. */
  position: OverlayPosition;
  color: string;
  strokeColor: string;
  /** 0 disables the outline. */
  strokeWidth: number;
  boxColor: string;
  /** 0..1; 0 removes the background box. */
  boxOpacity: number;
  align: 'left' | 'center' | 'right';
  opacity: number;
  /** When the block appears, in seconds from the start of each clip. */
  startSec: number;
  /** How long the block stays on screen once it appears. 0 means "until the clip ends". */
  seconds: number;
};

/** Where new blocks go, as percent of the frame height: the first spot no other block is near. */
const BLOCK_SPOTS = [90, 12, 30, 70, 50];

let blockSeq = 0;
function createBlockId(): string {
  blockSeq += 1;
  return `block-${Date.now()}-${blockSeq}`;
}

/** A fresh block with the same defaults `shared/overlays.js` falls back to. */
function createDefaultBlock(overrides: Partial<TextBlock> = {}): TextBlock {
  return {
    id: createBlockId(),
    text: '',
    showPart: false,
    everyPart: true,
    font: 'bebas',
    autoFit: true,
    fontSize: 60,
    x: 50,
    y: 90,
    position: 'bottom',
    color: '#FFFFFF',
    strokeColor: '#000000',
    strokeWidth: STROKE_WIDTH_ON,
    boxColor: '#000000',
    boxOpacity: BOX_OPACITY_ON,
    align: 'center',
    opacity: 1,
    startSec: 0,
    seconds: 3,
    ...overrides,
  };
}

type AppState = {
  videoUri: string | null;
  durationSec: number;
  /** Gallery asset id of the imported video, if picked from the library (needed to optionally delete the original from the gallery after export). */
  videoAssetId: string | null;

  /** Base name for exported clips — clips are written as `<title>_part1.mp4`, `<title>_part2.mp4`, … */
  title: string;
  albumMode: AlbumMode;
  /** Name for the album to create when `albumMode` is 'new'. */
  albumName: string;
  /** Id of the chosen gallery album when `albumMode` is 'existing'. */
  albumId: string | null;

  /** Burns text into the start of every clip. Forces a re-encode when on. */
  overlayEnabled: boolean;
  /** Up to `MAX_BLOCKS` independent text blocks, drawn in order. */
  blocks: TextBlock[];

  aspect: Aspect;
  background: Background;
  /** 'small' keeps long videos to a few MB a minute; 'full' is 1080 wide. */
  size: OutputSize;
  /** The source's audio tracks, read when the video is picked; null until then. */
  audioTracks: AudioTrackInfo[] | null;
  /** Which track the clips get: an index, 'none', or null for the file's default. */
  audioTrack: AudioChoice;

  /** How much faster the clips play than the source: 0.5 to 2. Clip lengths are after it. */
  speed: number;
  /** Keeps voices natural at another speed; off, they go higher or deeper with it. */
  keepPitch: boolean;

  splitMode: SplitMode;
  fixedSeconds: number;
  randomMin: number;
  randomMax: number;
  segments: Segment[];

  setVideo: (uri: string, durationSec: number, assetId?: string | null) => void;
  setTitle: (title: string) => void;
  setAlbumMode: (mode: AlbumMode) => void;
  setAlbumName: (name: string) => void;
  setAlbumId: (id: string | null) => void;
  setOverlayEnabled: (enabled: boolean) => void;
  /** Appends a new default block, unless `MAX_BLOCKS` is already reached. Returns its id, or null. */
  addBlock: () => string | null;
  removeBlock: (id: string) => void;
  updateBlock: (id: string, patch: Partial<Omit<TextBlock, 'id'>>) => void;
  /** Swaps a block with its neighbour — blocks draw in array order. */
  moveBlock: (id: string, direction: 'up' | 'down') => void;
  setAspect: (aspect: Aspect) => void;
  setBackground: (background: Background) => void;
  setSize: (size: OutputSize) => void;
  setAudioTracks: (tracks: AudioTrackInfo[] | null) => void;
  setAudioTrack: (choice: AudioChoice) => void;
  setSpeed: (speed: number) => void;
  setKeepPitch: (keepPitch: boolean) => void;
  setSplitMode: (mode: SplitMode) => void;
  setFixedSeconds: (seconds: number) => void;
  setRandomRange: (min: number, max: number) => void;
  setSegments: (segments: Segment[]) => void;
  reset: () => void;
};

function freshState() {
  return {
    videoUri: null as string | null,
    durationSec: 0,
    videoAssetId: null as string | null,
    title: '',
    albumMode: 'none' as AlbumMode,
    albumName: '',
    albumId: null as string | null,
    overlayEnabled: false,
    // Kept non-empty by default so the block list — and the editing panel below it —
    // is never staring at the user with nothing to select.
    blocks: [createDefaultBlock()] as TextBlock[],
    aspect: '9:16' as Aspect,
    background: 'blur' as Background,
    size: 'small' as OutputSize,
    audioTracks: null as AudioTrackInfo[] | null,
    audioTrack: null as AudioChoice,
    speed: 1,
    keepPitch: true,
    splitMode: 'fixed' as SplitMode,
    fixedSeconds: 30,
    randomMin: 25,
    randomMax: 45,
    segments: [] as Segment[],
  };
}

export const useAppStore = create<AppState>((set) => ({
  ...freshState(),

  setVideo: (uri, durationSec, assetId = null) =>
    set({ videoUri: uri, durationSec, videoAssetId: assetId, segments: [], audioTracks: null, audioTrack: null }),
  setTitle: (title) => set({ title }),
  setAlbumMode: (albumMode) => set({ albumMode }),
  setAlbumName: (albumName) => set({ albumName }),
  setAlbumId: (albumId) => set({ albumId }),
  setOverlayEnabled: (overlayEnabled) => set({ overlayEnabled }),

  addBlock: () => {
    let newId: string | null = null;
    set((state) => {
      if (state.blocks.length >= MAX_BLOCKS) return state;
      const y = BLOCK_SPOTS.find((spot) => state.blocks.every((b) => Math.abs(b.y - spot) >= 15));
      const block = createDefaultBlock(y === undefined ? {} : { y });
      newId = block.id;
      return { blocks: [...state.blocks, block] };
    });
    return newId;
  },

  removeBlock: (id) =>
    set((state) => ({ blocks: state.blocks.filter((block) => block.id !== id) })),

  updateBlock: (id, patch) =>
    set((state) => ({
      blocks: state.blocks.map((block) => (block.id === id ? { ...block, ...patch } : block)),
    })),

  moveBlock: (id, direction) =>
    set((state) => {
      const index = state.blocks.findIndex((block) => block.id === id);
      if (index === -1) return state;
      const swapWith = direction === 'up' ? index - 1 : index + 1;
      if (swapWith < 0 || swapWith >= state.blocks.length) return state;
      const blocks = [...state.blocks];
      [blocks[index], blocks[swapWith]] = [blocks[swapWith], blocks[index]];
      return { blocks };
    }),

  setAspect: (aspect) => set({ aspect }),
  setBackground: (background) => set({ background }),
  setSize: (size) => set({ size }),
  setAudioTracks: (audioTracks) =>
    set((state) => ({
      audioTracks,
      // Pre-select the file's own default, as the website does.
      audioTrack:
        state.audioTrack !== null ? state.audioTrack : audioTracks?.find((t) => t.isDefault)?.index ?? null,
    })),
  setAudioTrack: (audioTrack) => set({ audioTrack }),
  setSpeed: (speed) => set({ speed }),
  setKeepPitch: (keepPitch) => set({ keepPitch }),
  setSplitMode: (splitMode) => set({ splitMode }),
  setFixedSeconds: (fixedSeconds) => set({ fixedSeconds }),
  setRandomRange: (randomMin, randomMax) => set({ randomMin, randomMax }),
  setSegments: (segments) => set({ segments }),
  reset: () => set({ ...freshState() }),
}));
