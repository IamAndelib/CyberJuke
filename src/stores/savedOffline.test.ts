import { effect } from '@preact/signals';
import { describe, expect, it } from 'vitest';
import type { Track } from '../data/model';
import { allLikes, localHere, settings } from './library';
import { isSaved, savedLiked, savedOffline, savedQueue, savedTracks, setSavedOffline } from './savedOffline';

const t = (id: string): Track => ({ id, ytId: id.padEnd(11, '0') }) as Track;
const setLiked = (tracks: Track[]) => void (allLikes.value = tracks.map((track) => ({ track })));
const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(t);

describe('savedOffline', () => {
  it('holds what native reports, and changes only when the set does', () => {
    let runs = 0;
    const stop = effect(() => {
      void savedOffline.value;
      runs++;
    });
    setSavedOffline([a.ytId, b.ytId]);
    expect(runs).toBe(2);
    // The same set again (another order, a duplicate): no change, nothing re-renders.
    setSavedOffline([b.ytId, a.ytId, a.ytId]);
    expect(runs).toBe(2);
    expect(isSaved(a)).toBe(true);
    expect(isSaved(c)).toBe(false);
    // Junk from the bridge is ignored.
    setSavedOffline([c.ytId, 3, null, '']);
    expect([...savedOffline.value]).toEqual([c.ytId]);
    expect(runs).toBe(3);
    stop();
    setSavedOffline([]);
  });

  it('knows a saved Jukebox MP3 by its audio id', () => {
    const mp3 = { id: 'p1', ytId: '', mp3: 'https://latex.gg/share/IZq8cMcx.mp3' } as Track;
    const other = { id: 'p2', ytId: '', mp3: 'https://latex.gg/share/FEHdI7AK.mp3' } as Track;
    setLiked([other, mp3, a]);
    setSavedOffline(['mp3:IZq8cMcx.mp3', a.ytId]);
    expect(isSaved(mp3)).toBe(true);
    expect(isSaved(other)).toBe(false);
    expect(savedLiked.value).toEqual([mp3, a]);
    expect(savedQueue([other, mp3, a], 1, savedOffline.value)).toEqual({ tracks: [mp3, a], start: 0 });
    // Not by its link, nor by a placeholder's empty id.
    setSavedOffline(['https://latex.gg/share/IZq8cMcx.mp3', '']);
    expect(isSaved(mp3)).toBe(false);
    expect(isSaved({ id: 'x', ytId: '' } as Track)).toBe(false);
    setLiked([]);
    setSavedOffline([]);
  });

  it('lists the liked songs that play offline, in Liked order', () => {
    setLiked([d, c, b, a]);
    setSavedOffline([a.ytId, c.ytId, 'notliked00']);
    expect(savedLiked.value).toEqual([c, a]);
    expect(savedLiked.value.length).toBeGreaterThan(0);
    setSavedOffline([]);
    expect(savedLiked.value).toEqual([]);
    // Saved, but not liked any more: not offered.
    setSavedOffline([b.ytId]);
    setLiked([a]);
    expect(savedLiked.value).toEqual([]);
    setLiked([]);
    setSavedOffline([]);
  });

  it('counts only the liked songs Liked shows: a saved NSFW song hidden by Settings doesn\u2019t make Liked playable', () => {
    const hidden = { ...a, nsfw: true };
    setLiked([hidden]);
    setSavedOffline([hidden.ytId]);
    expect(settings.peek().showNsfw).toBe(false);
    expect(savedLiked.value).toEqual([]);
    settings.value = { ...settings.peek(), showNsfw: true };
    expect(savedLiked.value).toEqual([hidden]);
    settings.value = { ...settings.peek(), showNsfw: false };
    setLiked([]);
    setSavedOffline([]);
  });

  it('builds the offline queue from the tapped song: the saved ones, in order', () => {
    const saved = new Set([a.ytId, c.ytId, d.ytId]);
    expect(savedQueue([a, b, c, d], 2, saved)).toEqual({ tracks: [a, c, d], start: 1 });
    expect(savedQueue([a, b, c, d], 0, saved)).toEqual({ tracks: [a, c, d], start: 0 });
    expect(savedQueue([b, a], 1, saved)).toEqual({ tracks: [a], start: 0 });
    // The tapped one isn't saved (or there is none): nothing to start from.
    expect(savedQueue([a, b, c, d], 1, saved)).toBeNull();
    expect(savedQueue([a], 5, saved)).toBeNull();
    expect(savedQueue([a, b], 0, new Set())).toBeNull();
  });

  it('offline, any list plays its saved songs, in order (Play and Shuffle)', () => {
    const saved = new Set([a.ytId, c.ytId]);
    expect(savedTracks([d, c, b, a], saved)).toEqual([c, a]);
    expect(savedTracks([b, d], saved)).toEqual([]);
  });
  it('a local song always plays offline, saved or not', () => {
    const l = {
      id: 'loc:0123456789abcdef',
      ytId: '',
      title: 'L',
      artist: 'A',
      genre: '',
      by: '',
      postTitle: '',
      postUrl: '',
      createdAt: '',
      nsfw: false,
      artworkUrl: '',
      source: 'local' as const,
    };
    expect(isSaved(l, new Set())).toBe(true);
    expect(savedTracks([l], new Set())).toEqual([l]);
  });

  it('counts a liked local song as saved even while nothing else is saved yet', () => {
    const local = { id: 'loc:0123456789abcdef', ytId: '', source: 'local' } as Track;
    localHere.value = new Set([local.id]);
    setLiked([local, a]);
    setSavedOffline([]);
    expect(savedLiked.value).toEqual([local]);
    localHere.value = new Set();
    setLiked([]);
  });
});
