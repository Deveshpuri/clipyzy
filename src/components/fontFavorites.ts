/**
 * Starred fonts in the font picker, persisted across launches.
 *
 * A small
 * JSON file in the document directory, read once and written on every change, with every
 * read and write wrapped so a corrupt or missing file degrades to "no favourites" rather
 * than crashing the picker.
 */
import { Directory, File, Paths } from 'expo-file-system';

const favoritesFile = new File(new Directory(Paths.document), 'font-favorites.json');

export function readFontFavorites(): string[] {
  try {
    if (!favoritesFile.exists) return [];
    const parsed = JSON.parse(favoritesFile.textSync());
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === 'string') : [];
  } catch {
    return [];
  }
}

export function writeFontFavorites(favorites: string[]): void {
  try {
    favoritesFile.write(JSON.stringify(favorites));
  } catch {
    // Not fatal — the star just won't have stuck this time.
  }
}
