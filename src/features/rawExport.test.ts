// "Export raw database" on the launch failure screen (DESIGN §4.6): SQLite's own copy when it can
// read the file, and the file as it is when it can't.
import { rawDatabaseUri, readRawDatabase } from '@/data/drivers/expoSqlite';

import { exportRawDatabase } from './backup';
import { shareDatabase, shareFile } from './files';

jest.mock('@/services/clock', () => ({ now: jest.fn(), today: () => '2026-09-14' }));
jest.mock('@/data/drivers/expoSqlite', () => ({
  readRawDatabase: jest.fn(),
  rawDatabaseUri: jest.fn(() => 'file:///db'),
}));
jest.mock('./files', () => ({ shareDatabase: jest.fn(), shareFile: jest.fn() }));
jest.mock('./reminder', () => ({}));
jest.mock('./restTimer', () => ({}));

beforeEach(() => jest.clearAllMocks());

describe('exportRawDatabase (§4.6)', () => {
  it('shares a copy that includes the write-ahead log', async () => {
    const bytes = new Uint8Array([1, 2]);
    jest.mocked(readRawDatabase).mockResolvedValue(bytes);
    expect(await exportRawDatabase()).toEqual({ ok: true });
    expect(shareDatabase).toHaveBeenCalledWith('workout-planner-raw-2026-09-14.db', bytes);
    expect(shareFile).not.toHaveBeenCalled();
  });

  it('shares the file itself when SQLite can’t read it', async () => {
    jest.mocked(readRawDatabase).mockRejectedValue(new Error('malformed'));
    expect(await exportRawDatabase()).toEqual({ ok: true });
    expect(rawDatabaseUri).toHaveBeenCalledWith('workout-planner.db');
    expect(shareFile).toHaveBeenCalledWith('file:///db');
  });

  it('says so when nothing can be shared', async () => {
    jest.mocked(readRawDatabase).mockRejectedValue(new Error('malformed'));
    jest.mocked(shareFile).mockRejectedValueOnce(new Error('no file'));
    expect(await exportRawDatabase()).toMatchObject({ ok: false });
  });
});
