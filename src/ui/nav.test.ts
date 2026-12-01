import { signal } from '@preact/signals';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { artistChoice, canGoBack, confirmRequest, goBack, jumpToTab, lyricsOpen, menuTrack, nowPlayingOpen, openArtistPage, openGenrePage, openLibraryPage, openLocalList, openNowPlayingWhen, openPlaylistInLibrary, openSettings, openStation, openUserPlaylist, pageBack, playlistEditing, popPage, popToRoot, selectTab, stacks, tab, topEntry, type Tab } from './nav';
import type { Track } from '../data/model';

describe('openNowPlayingWhen (notification tap)', () => {
  afterEach(() => {
    vi.useRealTimers();
    nowPlayingOpen.value = false;
    menuTrack.value = null;
    artistChoice.value = null;
  });

  it('opens Now Playing at once when there is a track, closing menus', () => {
    menuTrack.value = { id: 'x' } as Track;
    artistChoice.value = [{ name: 'A' }, { name: 'B' }];
    openNowPlayingWhen(signal(true));
    expect(nowPlayingOpen.value).toBe(true);
    expect(menuTrack.value).toBeNull();
    expect(artistChoice.value).toBeNull();
  });

  it('at a cold start, opens once the player reports a track', async () => {
    const has = signal(false);
    openNowPlayingWhen(has);
    expect(nowPlayingOpen.value).toBe(false);
    has.value = true;
    expect(nowPlayingOpen.value).toBe(true);
    // Once: closing it and a later track change don't reopen it.
    await Promise.resolve();
    nowPlayingOpen.value = false;
    has.value = false;
    has.value = true;
    expect(nowPlayingOpen.value).toBe(false);
  });

  it('gives up when no track comes in time', () => {
    vi.useFakeTimers();
    const has = signal(false);
    openNowPlayingWhen(has, 5000);
    vi.advanceTimersByTime(5000);
    has.value = true;
    expect(nowPlayingOpen.value).toBe(false);
  });
});

describe('Settings (its own screen, opened from Home)', () => {
  afterEach(() => {
    selectTab('home');
    nowPlayingOpen.value = false;
  });

  it('is not a page on Home: Home stays as it was, and the Home tab shows Home', () => {
    selectTab('home');
    openSettings();
    expect(tab.value).toBe('settings');
    expect(stacks.value.home).toEqual([]);
    // Another tab, then Home: Home itself, not Settings.
    selectTab('genres');
    selectTab('home');
    expect(tab.value).toBe('home');
    expect(topEntry.value).toBeNull();
  });

  it('closes over Now Playing and goes back to Home on Back, Android back or Escape', () => {
    for (const switchTab of [true, false]) {
      nowPlayingOpen.value = true;
      openSettings();
      expect(nowPlayingOpen.value).toBe(false);
      expect(goBack(switchTab)).toBe(true);
      expect(tab.value).toBe('home');
      expect(topEntry.value).toBeNull();
    }
  });

  it('goes back to the tab and the page it was opened from, on Back, Android back or Escape', () => {
    for (const switchTab of [true, false]) {
      selectTab('library');
      openGenrePage('Rock');
      const page = topEntry.value;
      openSettings();
      expect(goBack(switchTab)).toBe(true);
      expect(tab.value).toBe('library');
      expect(topEntry.value).toBe(page);
      popToRoot('library');
    }
  });
});

describe('canGoBack (Android back goes to the page only then)', () => {
  const reset = () => {
    confirmRequest.value = null;
    menuTrack.value = null;
    artistChoice.value = null;
    nowPlayingOpen.value = false;
    lyricsOpen.value = false;
    for (const t of ['home', 'genres', 'settings'] as const) popToRoot(t);
    selectTab('home');
  };
  afterEach(reset);

  it("is false only at Home's root, where Android back is left to Android", () => {
    reset();
    expect(canGoBack.value).toBe(false);
    expect(goBack()).toBe(false);
  });

  it('is true exactly while goBack has something to close, and false again once all of it is closed', () => {
    const states: [string, () => void][] = [
      ['a confirm sheet', () => (confirmRequest.value = { title: 'Clear?', confirm: 'Clear', run: () => {} })],
      ['a track menu', () => (menuTrack.value = { id: 'x' } as Track)],
      ['the artist chooser', () => (artistChoice.value = [{ name: 'A' }, { name: 'B' }])],
      ['Now Playing with lyrics', () => ((nowPlayingOpen.value = true), (lyricsOpen.value = true))],
      ['a page on Home', () => openArtistPage('A')],
      ['Settings', () => openSettings()],
      ['another tab', () => selectTab('genres')],
      ['a page on another tab', () => (selectTab('genres'), openGenrePage('Rock'))],
    ];
    for (const [what, open] of states) {
      reset();
      open();
      expect(canGoBack.value, what).toBe(true);
      let backs = 0;
      while (canGoBack.value) {
        expect(goBack(), what).toBe(true);
        expect(++backs, what).toBeLessThan(5);
      }
      expect(goBack(), what).toBe(false);
      expect(tab.value, what).toBe('home');
    }
  });
});

describe('Back while editing a playlist', () => {
  afterEach(() => {
    playlistEditing.value = null;
    popToRoot('library');
    selectTab('home');
  });

  it('ends the editing first, staying on the playlist; the next Back leaves it', () => {
    selectTab('library');
    openUserPlaylist('p1');
    const page = topEntry.value;
    playlistEditing.value = 'p1';
    nowPlayingOpen.value = true;
    expect(goBack()).toBe(true);
    expect(nowPlayingOpen.value).toBe(false);
    expect(playlistEditing.value).toBe('p1');
    expect(goBack()).toBe(true);
    expect(playlistEditing.value).toBeNull();
    expect(topEntry.value).toBe(page);
    expect(goBack()).toBe(true);
    expect(topEntry.value).toBeNull();
  });
});

describe('Back after an in-app jump to another tab', () => {
  const reset = () => {
    for (const t of ['home', 'genres', 'artists', 'library', 'radio'] as const) popToRoot(t);
    selectTab('home');
  };
  afterEach(reset);

  /** On `from`, with a page open (so "as it was" means that page). */
  const at = (from: Tab) => {
    reset();
    selectTab(from);
    if (from === 'library') openUserPlaylist('empty');
    else openArtistPage('A');
    return topEntry.value;
  };

  // Each jump, from where, and the pages it opens on the target (Back from there returns at once, as the page's ← does).
  const jumps: [string, Tab, () => void, number][] = [
    ['Browse the Jukebox', 'library', () => jumpToTab('home'), 0],
    ['Library from the offline line', 'genres', () => jumpToTab('library', () => popToRoot('library')), 0],
    ['On Signal Radio', 'library', () => openStation('ym-1'), 0],
    ['On this phone (Library → Local)', 'home', openLocalList, 1],
    ["Created X's [Open]", 'artists', () => openPlaylistInLibrary('p1'), 1],
  ];

  it('one Back from where it landed (a page on Library too) returns to the tab and the page it came from: Android back, Escape, the page’s ←', () => {
    for (const [what, from, jump, pages] of jumps) {
      for (const back of [() => goBack(), () => goBack(false), pageBack]) {
        const page = at(from);
        jump();
        const to = tab.value;
        expect(to, what).not.toBe(from);
        expect(stacks.value[to], what).toHaveLength(pages);
        expect(canGoBack.value, what).toBe(true);
        back();
        expect(tab.value, what).toBe(from);
        expect(topEntry.value, what).toBe(page);
        // The tab it took you to is back at its root, as the jump found it: the page it landed on closed.
        expect(stacks.value[to], what).toHaveLength(0);
      }
    }
  });

  it('pops a page opened over the one it landed on first, then returns', () => {
    const page = at('home');
    openPlaylistInLibrary('p1');
    openLocalList();
    expect(goBack()).toBe(true);
    expect(tab.value).toBe('library');
    expect(topEntry.value?.page).toEqual({ kind: 'userPlaylist', id: 'p1' });
    expect(goBack()).toBe(true);
    expect(tab.value).toBe('home');
    expect(topEntry.value).toBe(page);
  });

  it('pops the pages opened on the target first, then returns', () => {
    const page = at('library');
    jumpToTab('home');
    openArtistPage('B');
    openGenrePage('Rock');
    expect(goBack()).toBe(true);
    expect(topEntry.value?.page).toEqual({ kind: 'artist', name: 'B' });
    expect(goBack()).toBe(true);
    expect(tab.value).toBe('home');
    expect(topEntry.value).toBeNull();
    expect(goBack()).toBe(true);
    expect(tab.value).toBe('library');
    expect(topEntry.value).toBe(page);
  });

  it('goes back through several jumps in turn', () => {
    const page = at('library');
    jumpToTab('home');
    openStation('ym-1');
    goBack();
    expect(tab.value).toBe('home');
    goBack();
    expect(tab.value).toBe('library');
    expect(topEntry.value).toBe(page);
  });

  it('is forgotten on a tab-bar tap, which keeps today’s rule (a tab’s root → Home → leave the app)', () => {
    at('library');
    jumpToTab('home');
    // The tab you're on, tapped.
    selectTab('home');
    expect(canGoBack.value).toBe(false);
    expect(goBack()).toBe(false);
    at('library');
    jumpToTab('home');
    selectTab('genres');
    selectTab('home');
    expect(canGoBack.value).toBe(false);
  });

  it('forgets the return once the page it landed on has closed without Back (Delete playlist): a page opened after pops as usual', () => {
    at('home');
    openPlaylistInLibrary('p1');
    popPage();
    openLibraryPage('liked');
    pageBack();
    expect(tab.value).toBe('library');
    expect(topEntry.value).toBeNull();
    // Forgotten: Library's list is a tab's root as any other.
    expect(goBack(false)).toBe(false);
  });

  it('leaves a jump within the tab you are on as a page opened there (Back pops it)', () => {
    const page = at('library');
    openPlaylistInLibrary('p1');
    expect(goBack()).toBe(true);
    expect(tab.value).toBe('library');
    expect(topEntry.value).toBe(page);
  });
});
