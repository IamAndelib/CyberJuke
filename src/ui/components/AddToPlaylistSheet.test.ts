import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '../../data/model';

vi.mock('@capacitor/preferences', () => ({ Preferences: { get: async () => ({ value: null }), set: async () => {}, remove: async () => {} } }));

const { addListToPlaylist, createPlaylistWith } = await import('./AddToPlaylistSheet');
const { addToPlaylistFor, nameRequest } = await import('../nav');
const { PLAYLIST_MAX_SONGS, playlists } = await import('../../stores/playlists');
const { toasts } = await import('../../stores/toast');

const songs = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, title: `Song ${i}`, artist: 'A' }) as Track);

beforeEach(() => {
  playlists.value = [];
});

describe('a new playlist', () => {
  it('that takes only part of the songs says how many, and why; one that takes them all only says "Created"', () => {
    createPlaylistWith('Mix', songs(1400));
    expect(playlists.value[0].tracks).toHaveLength(PLAYLIST_MAX_SONGS);
    expect(toasts.value.at(-1)).toMatchObject({ text: "Created Mix with 1,000 of 1,400 tracks: it's full", action: { label: 'Open' } });
    // Each song counts once, however often the list has it.
    createPlaylistWith('All', [...songs(PLAYLIST_MAX_SONGS), ...songs(5)]);
    expect(toasts.value.at(-1)!.text).toBe('Created All');
  });
});

describe('Add to playlist for a whole list', () => {
  it("whose last pages couldn't load says so before anything is added, in the sheet and under New playlist", () => {
    addListToPlaylist('Hits', { tracks: songs(100), complete: false });
    expect(nameRequest.value!.note).toBe('With Hits · the first 100 tracks');
    playlists.value = [{ id: 'p', name: 'Mine', created: 1, updated: 1, tracks: [] }];
    addListToPlaylist('Hits', { tracks: songs(100), complete: false });
    expect(addToPlaylistFor.value!.label).toBe('Hits · the first 100 tracks');
    addListToPlaylist('Hits', { tracks: songs(100), complete: true }, 'p');
    expect(addToPlaylistFor.value).toMatchObject({ label: 'Hits · 100 tracks', from: 'p' });
  });
});
