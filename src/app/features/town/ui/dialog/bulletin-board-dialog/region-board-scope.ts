import { placementFor } from '../../../../../shared/config/regions/regions.config';

/**
 * A region map's notice board (doc 68 §5, parent #6491): the square's own
 * postings, narrowed to the ones whose dungeon lies in that region. It never
 * generates a posting of its own, so a region board and the square's can
 * never disagree about what is posted, only about how much of it they show.
 *
 * `regionId` absent is the square's board, and passes everything through.
 * A dungeon with no placement (an id the registry does not know, the Pit)
 * belongs to no region, so a region board never shows it.
 */
export function inBoardRegion(dungeonId: string, regionId: string | undefined): boolean {
    return regionId === undefined || placementFor(dungeonId)?.regionId === regionId;
}

/** `postings` scoped to `regionId` by each one's dungeon; the same array when unscoped. */
export function scopeToRegion<T>(
    postings: readonly T[],
    regionId: string | undefined,
    dungeonOf: (posting: T) => string,
): readonly T[] {
    if (regionId === undefined) return postings;
    return postings.filter(posting => inBoardRegion(dungeonOf(posting), regionId));
}
