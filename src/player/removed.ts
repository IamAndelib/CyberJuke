import type { Player } from './types';

/**
 * Tracks removed from Up next this session, which autoplay doesn't pick again (Spotify, YouTube
 * Music); Undo puts one back. Wraps the player under the offline guard, so every new queue goes
 * through this playList, one that Add to queue starts (Q3) too.
 */
export function withRemoved(p: Player): { player: Player; removed: ReadonlySet<string> } {
  const removed = new Set<string>();
  /** The track each Undo token of this queue removed: a new queue voids them, as the players do. */
  const removedBy = new Map<number, string>();
  return {
    removed,
    player: {
      ...p,
      playList: (...a) => {
        removedBy.clear();
        return p.playList(...a);
      },
      clear: () => {
        removedBy.clear();
        return p.clear();
      },
      remove: async (index, expectId) => {
        const id = p.state.peek().queue[index]?.id;
        const removal = await p.remove(index, expectId);
        if (removal && id) {
          removed.add(id);
          removedBy.set(removal, id);
        }
        return removal;
      },
      restore: async (removal) => {
        await p.restore(removal);
        const id = removedBy.get(removal);
        removedBy.delete(removal);
        // Back in this queue (native's state may not show it yet): autoplay may pick it again.
        if (id) removed.delete(id);
      },
    },
  };
}
