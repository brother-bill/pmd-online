import { isRecord } from '../../../shared/lib/util/is-record';

/**
 * Which wild shinies of the floor the team stands on have had their cue
 * (`shiny-sighting.ts`), kept past the page, so a reload that puts the same
 * floor back does not chime for the same Pokémon again (owner 2026-12-25).
 *
 * One floor, the last one with a shiny on it: a cue on another floor
 * replaces it. localStorage, like `remembered-party.ts`: it is about what
 * this player heard on this device, and losing it costs one more chime. A
 * storage that is blocked or full therefore reads as nothing heard.
 */
export const SHINY_HEARD_KEY = 'pmd.dungeon.shinyHeard';

/** The floor of one visit: a resume keeps both seeds, a new run rolls a new `coatSalt`. */
export interface ShinyHeardFloor {
    readonly runSeed: number;
    readonly coatSalt: number | null;
    readonly floor: number;
}

/**
 * Who a shiny is on that floor: its coat draw (`EnemyEntity.coatDraw`),
 * which a reload and a teammate's page roll the same, or its id on a floor
 * that rolls no coats of its own.
 */
export function shinyHeardName(foe: { readonly id: string; readonly coatDraw?: number }): string {
    return foe.coatDraw === undefined ? foe.id : `draw-${foe.coatDraw}`;
}

function floorKey({ runSeed, coatSalt, floor }: ShinyHeardFloor): string {
    return `${runSeed}:${coatSalt ?? '-'}:${floor}`;
}

function heardOn(key: string): string[] {
    try {
        const raw = localStorage.getItem(SHINY_HEARD_KEY);
        const record: unknown = raw ? JSON.parse(raw) : null;
        if (!isRecord(record) || record['floor'] !== key || !Array.isArray(record['heard'])) return [];
        return record['heard'].filter((name): name is string => typeof name === 'string');
    } catch {
        return [];
    }
}

/** Record `names` as heard on this floor. Returns the ones that were not already. */
export function recordShiniesHeard(floor: ShinyHeardFloor, names: readonly string[]): string[] {
    const key = floorKey(floor);
    const before = heardOn(key);
    const fresh = names.filter(name => !before.includes(name));
    if (fresh.length === 0) return fresh;
    try {
        localStorage.setItem(SHINY_HEARD_KEY, JSON.stringify({ floor: key, heard: [...before, ...fresh] }));
    } catch {
        /* a full or blocked quota costs one more chime after a reload */
    }
    return fresh;
}
