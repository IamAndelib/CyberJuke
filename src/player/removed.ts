import type { Player } from './types';

/**
 * Tracks removed from Up next this session, which autoplay doesn't pick again (Spotify, YouTube
 * Music); Undo puts one back. Wraps the player under the offline guard, so every new queue goes
 * through this playList, one that Add to queue starts (Q3) too.
 */
export function withRemoved(p: Player): { player: Player; removed: ReadonlySet<string> } {
  const removed = new Set<string>();
  /** The tracks each Undo token of this queue removed: a new queue voids them, as the players do. */
  const removedBy = new Map<number, string[]>();
  const took = (removal: number, ids: string[]) => {
    if (!removal) return;
    for (const id of ids) removed.add(id);
    removedBy.set(removal, ids);
  };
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
        if (id) took(removal, [id]);
        return removal;
      },
      clearQueued: async () => {
        const { queue, queueKinds } = p.state.peek();
        const removal = await p.clearQueued();
        took(
          removal,
          queue.filter((_, j) => queueKinds[j] === 'q').map((t) => t.id),
        );
        return removal;
      },
      restore: async (removal) => {
        await p.restore(removal);
        const ids = removedBy.get(removal) ?? [];
        removedBy.delete(removal);
        // Back in this queue (native's state may not show it yet): autoplay may pick them again.
        for (const id of ids) removed.delete(id);
      },
    },
  };
}
