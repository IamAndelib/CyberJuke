import { beforeEach, describe, expect, it, vi } from 'vitest';

const cap = vi.hoisted(() => ({ native: true, available: true, perform: vi.fn<(o: { kind: string }) => Promise<void>>() }));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => cap.native, isPluginAvailable: (name: string) => cap.available && name === 'JukeHaptics' },
  registerPlugin: () => ({ perform: cap.perform }),
}));

const { haptic } = await import('./haptics');

describe('haptic', () => {
  beforeEach(() => {
    cap.native = true;
    cap.available = true;
    cap.perform.mockReset().mockResolvedValue(undefined);
  });

  it('asks the native plugin for the kind', () => {
    haptic('pickUp');
    expect(cap.perform).toHaveBeenCalledWith({ kind: 'pickUp' });
  });

  it('does nothing off Android, or without the plugin', () => {
    cap.native = false;
    haptic('hold');
    cap.native = true;
    cap.available = false;
    haptic('hold');
    expect(cap.perform).not.toHaveBeenCalled();
  });

  it('never throws, whether the call throws or rejects', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    cap.perform.mockImplementationOnce(() => {
      throw new Error('gone');
    });
    expect(() => haptic('tick')).not.toThrow();
    cap.perform.mockRejectedValueOnce(new Error('no'));
    expect(() => haptic('drop')).not.toThrow();
    await Promise.resolve();
    warn.mockRestore();
  });
});
