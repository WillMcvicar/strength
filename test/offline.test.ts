// NFR-2, NFR-11: the app has no network code at all, so nothing in it can need a connection. The
// one link out, Settings → About → Source code, opens the phone's browser.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '..');
const NETWORK =
  /\bfetch\(|XMLHttpRequest|\bWebSocket\b|EventSource|sendBeacon|downloadFileAsync|uploadAsync|axios/;

const sources = ['src', 'app'].flatMap((dir) =>
  readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
    .map((file) => join(dir, file)),
);

describe('no network code (NFR-2, NFR-11)', () => {
  it('finds the source files', () => {
    expect(sources.length).toBeGreaterThan(150);
  });

  it('has no network calls in src or app', () => {
    const found = sources.filter((file) => NETWORK.test(readFileSync(join(root, file), 'utf8')));
    expect(found).toEqual([]);
  });
});
