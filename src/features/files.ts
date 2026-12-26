// Backup files on the phone (FR-12.7, DESIGN §8.5, D-50): the share sheet for exports, the file
// picker for imports, and the one kept backup from before the last import.
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

const JSON_FILE = { mimeType: 'application/json', UTI: 'public.json' };
const DATABASE_FILE = { mimeType: 'application/vnd.sqlite3', UTI: 'public.database' };

/**
 * Writes the file to the cache and opens the share sheet. It resolves when the sheet closes; the
 * OS doesn't say reliably whether the file was saved or the sheet was cancelled (D-50).
 */
async function share(
  name: string,
  contents: string | Uint8Array,
  options: Sharing.SharingOptions,
): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing isn’t available.');
  const file = new File(Paths.cache, name);
  file.create({ overwrite: true });
  file.write(contents);
  await Sharing.shareAsync(file.uri, options);
}

export const shareBackup = (name: string, json: string) => share(name, json, JSON_FILE);
export const shareDatabase = (name: string, bytes: Uint8Array) => share(name, bytes, DATABASE_FILE);

/** Shares a file that is already on the phone, for a database SQLite can't open. */
export async function shareFile(uri: string): Promise<void> {
  await Sharing.shareAsync(uri, DATABASE_FILE);
}

/** The text of a file the user picks, or null if they cancel. */
export async function pickText(): Promise<string | null> {
  // Any type: Android providers often don't know .json. The contents are checked afterwards.
  const picked = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
  if (picked.canceled) return null;
  return new File(picked.assets[0]!.uri).text();
}

const PREFIX = 'before-import-';

// The document directory, so the OS never clears it as it may the cache.
const folder = () => new Directory(Paths.document, 'backups');

const kept = (): File[] => {
  const dir = folder();
  if (!dir.exists) return [];
  return dir
    .list()
    .filter((f): f is File => f instanceof File && f.name.startsWith(PREFIX))
    .sort((a, b) => (a.name < b.name ? 1 : -1));
};

/** Saves the current data before an import. The older one stays until the import has worked. */
export async function saveBeforeImport(json: string, now: string): Promise<{ discard(): void }> {
  const dir = folder();
  dir.create({ intermediates: true, idempotent: true });
  const file = new File(dir, `${PREFIX}${now.replace(/[:.]/g, '-')}.json`);
  try {
    file.create({ overwrite: true });
    file.write(json);
  } catch (error) {
    // A half-written file mustn't pass for the newest backup.
    if (file.exists) file.delete();
    throw error;
  }
  return { discard: () => file.delete() };
}

/** Keeps only the newest backup from before an import. */
export function pruneBeforeImport(): void {
  for (const file of kept().slice(1)) file.delete();
}

/** The backup from before the last import, or null if there is none to read. */
export function beforeImport(): { share: () => Promise<void> } | null {
  try {
    const file = kept()[0];
    return file ? { share: () => Sharing.shareAsync(file.uri, JSON_FILE) } : null;
  } catch {
    return null;
  }
}
