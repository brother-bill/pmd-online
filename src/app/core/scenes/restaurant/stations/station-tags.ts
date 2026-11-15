import type { StationDef, StationKind } from '../../../../shared/lib/kitchen/kitchen-grid';
import type { KitchenState } from '../../../../shared/lib/kitchen/kitchen-machine';

/**
 * The small always-on word on the front of every kitchen station (R23), so
 * nobody has to walk up to a block to learn what it is. The owner's
 * playtests: "there was no pan that worked" (three stoves, one pan, the pots
 * and the pan drawn alike) and "where is the chopping board? I don't see it".
 *
 * A stove is named by what stands on it, not by its cell: pots and pans are
 * items a chef carries off and puts down elsewhere, so the label follows the
 * vessel — "Pan" goes where the pan goes, and a stove with nothing on it, or
 * with a steak cooking straight on it (#4264 item 3), says "Stove". Crates draw their ingredient, counters and tables are furniture,
 * and the radio and the mop stand are their own layers: none has a tag.
 *
 * The words are `story.restaurant.station.tag.*` — the same words the order
 * card's step chain uses, so the ticket says "Pan" and so does the stove.
 */
export type StationTag = 'pan' | 'pot' | 'stove' | 'board' | 'sink' | 'rack' | 'press' | 'bin' | 'pass' | 'hatch' | 'bell';

const FIXED: Partial<Record<StationKind, StationTag>> = {
    board: 'board',
    sink: 'sink',
    rack: 'rack',
    press: 'press',
    bin: 'bin',
    pass: 'pass',
    hatch: 'hatch',
    bell: 'bell',
};

/** The tag under station `at` (an index into `grid.stations`), or null for one that has none. */
export function stationTag(state: Pick<KitchenState, 'cells' | 'items'>, station: StationDef, at: number): StationTag | null {
    if (station.kind !== 'stove') return FIXED[station.kind] ?? null;
    const vessel = state.items[state.cells[at]?.holds[0] ?? -1];
    return vessel?.kind === 'pan' || vessel?.kind === 'pot' ? vessel.kind : 'stove';
}

/** A tag's i18n key. */
export function stationTagKey(tag: StationTag): string {
    return `story.restaurant.station.tag.${tag}`;
}
