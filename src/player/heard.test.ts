import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '../data/model';

const heard = vi.fn();
const heardSaved = vi.fn();
const addHeard = vi.fn();
const loginUnread = vi.fn();
vi.mock('./native', () => ({ JukePlayer: { heard, heardSaved } }));
vi.mock('./nativePlayer', () => ({
  namedTrack: (t: { id?: string } | undefined) => (t?.id ? ({ id: t.id, title: `named ${t.id}` } as Track) : null),
}));
vi.mock('../stores/library', () => ({ addHeard }));
vi.mock('../data/auth', () => ({ auth: { loginUnread } }));
const { recordHeard } = await import('./heard');

beforeEach(() => {
  vi.clearAllMocks();
  loginUnread.mockReturnValue(false);
  addHeard.mockResolvedValue(true);
});

describe('recordHeard', () => {
  it('gives Recently played what native kept while the app was closed, newest first, junk left out', async () => {
    const now = 10_000;
    heard.mockResolvedValue({
      heard: [{ at: 1000, track: { id: 'a' } }, { at: '2000', track: { id: 'b' } }, { at: 3000 }, null, { at: 99_000, track: { id: 'c' } }],
    });
    await recordHeard(now);
    expect(addHeard).toHaveBeenCalledWith([
      // The phone's clock was put back since: not in the future.
      { track: { id: 'c', title: 'named c' }, playedAt: now },
      { track: { id: 'a', title: 'named a' }, playedAt: 1000 },
    ]);
  });

  it('native forgets them only once they are saved', async () => {
    heard.mockResolvedValue({ heard: [{ at: 1000, track: { id: 'a' } }] });
    addHeard.mockResolvedValue(false);
    await recordHeard();
    expect(heardSaved).not.toHaveBeenCalled();
    addHeard.mockImplementation(async () => (expect(heardSaved).not.toHaveBeenCalled(), true));
    await recordHeard();
    expect(heardSaved).toHaveBeenCalledOnce();
  });

  it('waits for the next start while the login can not be read', async () => {
    loginUnread.mockReturnValue(true);
    await recordHeard();
    expect(heard).not.toHaveBeenCalled();
  });

  it('with nothing kept, or an answer that makes no sense, records nothing', async () => {
    for (const r of [{ heard: [] }, {}, undefined]) {
      heard.mockResolvedValue(r);
      await recordHeard();
    }
    expect(addHeard).not.toHaveBeenCalled();
  });
});
