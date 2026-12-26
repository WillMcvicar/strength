// The open-source notices for Settings → About (DESIGN §7.14, NFR-13), read from
// THIRD_PARTY_NOTICES.md itself so the app and the repository can't disagree.
import markdown from '../../THIRD_PARTY_NOTICES.md';

export interface Notice {
  name: string;
  licence: string;
  source: string;
}

/** The rows of the "Runtime dependencies" table. */
export function parseNotices(text: string): Notice[] {
  return [...text.matchAll(/^\| `([^`]+)` \| ([^|]+) \| (\S+) \|$/gm)].map((m) => ({
    name: m[1]!,
    licence: m[2]!.trim(),
    source: m[3]!,
  }));
}

export const NOTICES: readonly Notice[] = parseNotices(markdown);

export const SOURCE_CODE_URL = 'https://github.com/WillMcvicar/strength';
