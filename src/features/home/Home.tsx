import { signal } from '@preact/signals';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { source } from '../../data';
import type { Track } from '../../data/model';
import { shuffled } from '../../core/shuffle';
import { isOffline } from '../../core/errors';
import { OFFLINE } from '../../core/offlineText';
import { catalog, mostSaved, type SavedRange } from '../../stores/catalog';
import { catalogGenre, chipGenres } from '../../stores/genres';
import { showNsfw } from '../../stores/library';
import { toast } from '../../stores/toast';
import { updateAvailable } from '../../stores/updates';
import { freshness, lightNew } from '../../stores/newTracks';
import { Icon } from '../../ui/icons';
import { CatalogError, CatalogPending, EmptyState, PagedTracks, Tracks } from '../../ui/components/TrackList';
import { OfflineGate, useSeenOnline } from '../../ui/components/OfflineGate';
import { OFFLINE_REASON_ID } from '../../ui/components/OfflineLine';
import { online } from '../../core/network';
import { savedLiked } from '../../stores/savedOffline';
import { SkeletonRows } from '../../ui/components/TrackRow';
import { Screen } from '../../ui/components/Screen';
import { jumpToTab, openSearch, openLocalList, openSettings } from '../../ui/nav';
import { afterPress } from '../../ui/press';
import { refreshCatalog } from '../../ui/refresh';
import { NewTracksPill } from './NewTracksPill';
import { Rail, RailRow, type RailItem } from '../../ui/components/Rail';
import { usePaged } from '../../ui/usePaged';
import { feedKey } from '../../stores/feed';
import { isSignedIn } from '../../data/auth';
import { localAvailable } from '../../data/local';
import { localTracks } from '../../stores/local';
import { LinkRow, ListTile } from '../../ui/components/LinkRow';
import { SignInHero } from '../../ui/components/SignIn';
import { AUTOPLAY_BATCH, canStartPlayback, shuffleLabel } from '../../player';
import { list as listCtx, playAll, radio, startedSoFar, withRest } from '../../ui/playAll';

/** Selected genre chip on Home (null = All). Survives tab switches. */
const homeGenre = signal<string | null>(null);
/** Home sort: newest posts (Cyberspace's pages) or Top picks, the most saved (local catalog). */
const homeSort = signal<'latest' | 'saved'>('latest');
const savedRange = signal<SavedRange>('month');

/** Most-saved list length; beyond this it's mostly single-save noise. */
const SAVED_MAX = 100;
const SAVED_CTX = radio('Home · Top picks');

/** How many random songs Shuffle starts with (S2): one batch, as each one after it. */
const SHUFFLE_SIZE = AUTOPLAY_BATCH;

/**
 * SHUFFLE_SIZE random songs from the whole Jukebox or the chip's genre, an endless queue (S2) that
 * goes on drawing from the same (shuffleLabel). Already random, they play in that order: the Shuffle button stays
 * off, so the next album you play isn't shuffled too.
 */
async function shuffleJukebox(genre: string | null): Promise<void> {
  const before = startedSoFar();
  const all = genre ? (await source.byGenre(genre)).tracks : catalog.tracks.value;
  const tracks = all.length || genre ? shuffled(all).slice(0, SHUFFLE_SIZE) : await source.shuffle(SHUFFLE_SIZE);
  if (!tracks.length) throw new Error('No tracks found');
  // Something else started playing meanwhile: that stays.
  if (startedSoFar() !== before) return;
  await playAll(tracks, { shuffle: false, ctx: radio(shuffleLabel(genre)) });
}

/** Offline, the liked songs saved on the phone, shuffled: what plays (Liked's own list). */
const LIKED_CTX = listCtx('Liked', 'liked');

function ShuffleHero() {
  const [busy, setBusy] = useState(false);
  const genre = homeGenre.value;
  // Offline with liked songs saved, the hero shuffles them: Home always leads to music. With none,
  // nothing plays: it looks off, and a tap still says why (canStartPlayback).
  const liked = !online.value && savedLiked.value.length > 0;
  const off = !online.value && !liked;
  const go = async () => {
    // The liked songs are saved: no connection needed (canStartPlayback would refuse it).
    if (busy || (!liked && !canStartPlayback())) return;
    setBusy(true);
    try {
      if (liked) await playAll(shuffled(savedLiked.peek()), { shuffle: false, ctx: LIKED_CTX });
      else await shuffleJukebox(genre);
    } catch (e) {
      toast(isOffline(e) ? OFFLINE.tap : "Couldn't shuffle right now");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="dos">
      <button
        class={'hero dos-frame' + (off ? ' off' : '')}
        onClick={go}
        data-testid="shuffle-all"
        aria-busy={busy}
        aria-disabled={off || undefined}
        aria-describedby={off ? OFFLINE_REASON_ID : undefined}
      >
        <span class="hero-text">
          <span class="hero-kicker">{liked ? OFFLINE.heroKicker : 'Feeling lucky?'}</span>
          <span class="hero-title">{liked ? OFFLINE.heroLiked : genre ? `Shuffle ${genre}` : 'Shuffle the Jukebox'}</span>
          <span class="hero-sub">{busy ? 'Spinning the reels…' : liked ? OFFLINE.heroLikedSub : `Random picks from ${genre ?? 'the whole Jukebox'}`}</span>
        </span>
        <span class="hero-btn" aria-hidden="true">
          {busy ? <span class="spinner big" /> : <Icon name="shuffle" size={32} />}
        </span>
      </button>
      <div class="dos-shadow" aria-hidden="true" />
    </div>
  );
}

function GenreChips() {
  const sel = homeGenre.value;
  const names = chipGenres(24);
  // Keep a selected genre visible even if it's not in the top slice.
  if (sel && !names.includes(sel)) names.unshift(sel);
  // P12: a row of toggles (aria-pressed), not tabs: tapping the selected one clears it.
  return (
    <div class="chips" role="group" aria-label="Filter by genre" data-testid="genre-chips">
      <button class={'chip' + (sel == null ? ' on' : '')} aria-pressed={sel == null} onClick={() => (homeGenre.value = null)} data-testid="chip-all">
        All
      </button>
      {names.map((name) => (
        <button
          key={name}
          class={'chip' + (sel === name ? ' on' : '')}
          aria-pressed={sel === name}
          onClick={() => (homeGenre.value = sel === name ? null : name)}
          data-testid="genre-chip"
          data-genre={name}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

const SORTS: RailItem<'latest' | 'saved'>[] = [
  { id: 'latest', label: 'Latest', testid: 'sort-latest' },
  { id: 'saved', label: 'Top picks', testid: 'sort-saved' },
];
const RANGES: RailItem<SavedRange>[] = [
  // The last 30 days, not the calendar month (catalog's 'month').
  { id: 'month', label: 'past 30 days', testid: 'range-month' },
  { id: 'all', label: 'all time', testid: 'range-all' },
];

/** Latest | Top picks on the shared Rail; under Top picks, its range as a filter rail. */
function SortRail() {
  const sort = homeSort.value;
  return (
    <>
      <RailRow ruled class="home-rail" testid="home-rail">
        <Rail items={SORTS} value={sort} onChange={(v) => (homeSort.value = v)} kind="radio" label="Order" testid="home-sort" />
      </RailRow>
      {sort === 'saved' && (
        <RailRow class="range-rail">
          <Rail
            items={RANGES}
            value={savedRange.value}
            onChange={(v) => (savedRange.value = v)}
            kind="radio"
            variant="filter"
            label="Time range"
            testid="saved-range"
          />
        </RailRow>
      )}
    </>
  );
}

function MostSaved({ genre }: { genre: string | null }) {
  const status = catalog.status.value;
  const all = catalog.tracks.value;
  const range = savedRange.value;
  const list = useMemo(() => mostSaved(all, { genre, range }).slice(0, SAVED_MAX), [all, genre, range]);
  if (!all.length) {
    if (status === 'error') {
      return <CatalogError />;
    }
    return <SkeletonRows />;
  }
  if (!list.length) {
    // What is still to be read may have some.
    if (!catalog.complete.value) return <CatalogPending />;
    return (
      <EmptyState title={range === 'month' ? 'No saves in the past 30 days' : 'No saves yet'}>
        {range === 'month' ? (
          <div>
            <button class="btn primary" onClick={() => (savedRange.value = 'all')} data-testid="saved-all-time">
              Show all time
            </button>
          </div>
        ) : (
          'Top picks are the tracks Cyberspace bookmarks most.'
        )}
      </EmptyState>
    );
  }
  return (
    <div data-testid="saved-list">
      <Tracks tracks={list} ctx={SAVED_CTX} showSaves hideGenre={genre != null} />
      <div class="list-foot end">— {list.length === SAVED_MAX ? `top ${SAVED_MAX}` : 'end of tape'} —</div>
    </div>
  );
}

/** The saved Jukebox as it first showed (each genre cut from it), and for which NSFW setting. */
interface Saved {
  nsfw: boolean;
  all: Track[];
  byGenre: Map<string, Track[]>;
}

/**
 * Latest or Top picks. Opened offline, Latest is the Jukebox saved on the phone from before
 * (newest first, the chip's genre): its saved liked songs play and the rest are dimmed, as a
 * list that loses the connection keeps its rows. Back online it stays that list, as it was (its
 * rows light up, your place stays, nothing arrives on its own): its newest post counts as seen,
 * so **N new tracks** says what's new, and the pill or a pull brings the live one (`fromStore`,
 * a snapshot per genre). Changing Show NSFW tracks lets it go too. With nothing saved, the offline state.
 */
function LatestOrSaved({
  sort,
  genre,
  paged,
  queue,
  chunkKey,
  fromStore,
  nsfw,
}: {
  sort: 'latest' | 'saved';
  genre: string | null;
  paged: ReturnType<typeof usePaged>;
  queue: () => Track[];
  chunkKey: string;
  fromStore: { current: Saved | null };
  nsfw: boolean;
}) {
  const seen = useSeenOnline();
  const ctx = radio(genre == null ? 'Home · Latest' : `Home · ${genre}`);
  // Top picks is the stored Jukebox already.
  if (sort === 'saved')
    return (
      <OfflineGate seen={seen || catalog.tracks.value.length > 0}>
        <MostSaved genre={genre} />
      </OfflineGate>
    );
  const stored = genre == null ? catalog.tracks.value : catalogGenre(genre);
  if (fromStore.current && fromStore.current.nsfw !== nsfw) {
    fromStore.current = null;
    freshness.release();
  }
  if (!seen && stored.length && !fromStore.current) {
    fromStore.current = { nsfw, all: catalog.tracks.value, byGenre: new Map() };
    // What's new is what came after this list: the pill counts from its newest post.
    const newest = catalog.tracks.value[0]?.createdAt;
    if (newest) freshness.hold(newest);
  }
  const frozen = fromStore.current;
  // The list as it was when it first showed: the saved Jukebox taking new posts doesn't move it.
  let shown = frozen?.all;
  if (frozen && genre != null) {
    shown = frozen.byGenre.get(genre);
    if (!shown) frozen.byGenre.set(genre, (shown = frozen.all.filter((t) => t.genre === genre)));
  }
  if (shown?.length) return <Tracks tracks={shown} ctx={ctx} chunkKey={chunkKey} glow="home" />;
  return (
    <OfflineGate seen={seen}>
      {genre != null && !paged.tracks.length && !catalog.complete.value ? (
        <CatalogPending />
      ) : (
        <PagedTracks paged={paged} ctx={ctx} queue={queue} chunkKey={chunkKey} glow="home" />
      )}
    </OfflineGate>
  );
}

/** Latest from every genre: where the new posts the pill counts are. */
function toLatest(): void {
  homeSort.value = 'latest';
  homeGenre.value = null;
}

export function Home() {
  const g = homeGenre.value;
  const sort = homeSort.value;
  const nsfw = showNsfw.value;
  // Latest stays loaded while Top picks is shown, so switching back is instant.
  const key = feedKey.home(g, nsfw);
  const paged = usePaged(key, (c) => (g == null ? source.latest(c) : source.byGenre(g)));
  // P2: a tap plays from the whole list (the cached catalog), not only the loaded pages.
  const queue = () => withRest(paged.tracks, g == null ? catalog.tracks.value : catalogGenre(g));
  // Opened offline on the saved Jukebox: kept as it was once back online, until a pull or the pill (LatestOrSaved).
  const fromStore = useRef<Saved | null>(null);
  const toLive = () => {
    fromStore.current = null;
    freshness.release();
  };
  useEffect(() => () => freshness.release(), []);
  return (
    <Screen
      testid="screen-home"
      title={<span class="brand">CYBERJUKE</span>}
      subtitle="The Cyberspace Jukebox"
      right={<SettingsButton />}
      scrollKey={`home:${sort}:${sort === 'saved' ? savedRange.value : ''}:${g ?? ''}`}
      // A pull refreshes the list on screen; the pill is the way to the new posts (Latest from every genre).
      onRefresh={() => {
        if (sort === 'saved') return refreshCatalog();
        return lightNew(() => {
          // The saved list gives way to Cyberspace's, at the top where a pull happens.
          toLive();
          // A genre is read from the catalog: that is what to bring up to date.
          return g == null ? paged.refresh() : refreshCatalog().then(paged.refresh);
        });
      }}
    >
      <NewTracksPill
        toLatest={() => {
          // The live Latest, where the new posts are, in place of the saved list.
          toLive();
          toLatest();
        }}
      />
      <ShuffleHero />
      <GenreChips />
      <SortRail />
      <LatestOrSaved sort={sort} genre={g} paged={paged} queue={queue} chunkKey={key} fromStore={fromStore} nsfw={nsfw} />
    </Screen>
  );
}

/** The Home tab: the Jukebox, or signed out the way in and what plays without it. */
export function HomeTab() {
  return isSignedIn.value ? <Home /> : <SignedOutHome />;
}

function SignedOutHome() {
  return (
    <Screen testid="screen-home" title={<span class="brand">CYBERJUKE</span>} subtitle="The Cyberspace Jukebox" right={<SettingsButton />} scrollKey="home:out">
      <OfflineGate fill>
        <SignInHero />
        <section data-testid="home-without">
          <div class="section-head">
            <h2 class="section-title">Plays without an account</h2>
          </div>
          <ul class="list">
            <LinkRow
              art={<ListTile icon="radio" />}
              title="Signal Radio"
              sub="Curated stations, always on"
              onOpen={() => jumpToTab('radio')}
              testid="home-radio"
            />
            <LinkRow
              art={<ListTile icon="search" />}
              title="Search Global"
              sub="Any track, album or artist"
              onOpen={() => openSearch(null, 'global')}
              testid="home-global"
            />
            {localAvailable() && (
              <LinkRow
                art={<ListTile icon="folder" />}
                title="Local music"
                sub={localTracks.value.length ? 'Songs on this phone' : 'Choose folders to play'}
                onOpen={openLocalList}
                testid="home-local"
              />
            )}
          </ul>
        </section>
      </OfflineGate>
    </Screen>
  );
}

/** Settings, top right on Home; a dot when a newer release is out (stores/updates). */
function SettingsButton() {
  const update = updateAvailable.value;
  return (
    <button
      class="icon-btn settings-btn"
      aria-label={update ? 'Settings (update available)' : 'Settings'}
      // Settings replaces Home: its press shows first.
      onClick={(e) => afterPress(e.currentTarget, openSettings)}
      data-testid="open-settings"
    >
      <Icon name="settings" />
      {update && <span class="update-dot" aria-hidden="true" data-testid="settings-update-dot" />}
    </button>
  );
}
