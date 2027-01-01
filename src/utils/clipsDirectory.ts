import { Directory, File, Paths } from 'expo-file-system';

/**
 * Where clips are written while a split runs. Each one moves to the gallery when the split
 * ends, so only clips the gallery refused stay here.
 */
export const clipsDirectory = new Directory(Paths.document, 'clips');

/** Clips that live only in the gallery, so the Library can still list them. */
const indexFile = new File(Paths.document, 'saved-clips.json');

/** A finished clip, in the app's own storage or (with an `assetId`) in the gallery. */
export type LibraryClip = {
  uri: string;
  name: string;
  modifiedAt: number;
  assetId?: string;
};

function ensureClipsDirectory(): void {
  if (!clipsDirectory.exists) {
    clipsDirectory.create({ intermediates: true });
  }
}

/** Leftovers from older builds that wrote scratch files into this directory. */
const TEMP_PREFIXES = ['src-', 'overlay-'];

function readIndex(): LibraryClip[] {
  try {
    if (!indexFile.exists) return [];
    const parsed = JSON.parse(indexFile.textSync());
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Gallery apps can move or delete a clip at any time; one that is gone is not listed. */
function stillThere(clip: LibraryClip): boolean {
  try {
    return new File(clip.uri).exists;
  } catch {
    return false;
  }
}

export function listClips(): LibraryClip[] {
  ensureClipsDirectory();
  const own = clipsDirectory
    .list()
    .filter(
      (entry): entry is File =>
        entry instanceof File &&
        entry.name.toLowerCase().endsWith('.mp4') &&
        !TEMP_PREFIXES.some((prefix) => entry.name.startsWith(prefix))
    )
    .map((file) => ({ uri: file.uri, name: file.name, modifiedAt: file.modificationTime ?? 0 }));
  return [...own, ...readIndex().filter(stillThere)];
}

/** Remembers a clip that now lives in the gallery. Throws if that could not be written. */
export function rememberSavedClip(clip: LibraryClip & { assetId: string }): void {
  indexFile.write(JSON.stringify([...readIndex().filter((c) => c.assetId !== clip.assetId), clip]));
}

export function forgetSavedClips(assetIds: string[]): void {
  const gone = new Set(assetIds);
  indexFile.write(JSON.stringify(readIndex().filter((clip) => !clip.assetId || !gone.has(clip.assetId))));
}
