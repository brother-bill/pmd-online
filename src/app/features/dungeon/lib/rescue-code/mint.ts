import { getDungeonById } from '../../../../shared/config/dungeon-registry';
import { encodeRescueCode } from './rescue-code';
import type { RescueCodeKind } from './rescue-code';

/**
 * The seed a code carries: a run's PUBLIC seed, and whether it is marked
 * offline (the seed is its own layout seed, doc 87 §9.2.3). `codeSeedOf`
 * (`shared/lib/run-seeds`) gives it for a run.
 */
export interface CodeSeed {
    readonly seed: number;
    readonly offline: boolean;
}

/**
 * A rescue code of `kind` for a place: a registry dungeon, a floor and the
 * run's public seed with its offline bit, and the dex number of whoever the
 * code names (0 for nobody). Null for a dungeon id the registry does not
 * know, which a code cannot name. `RescueCodeService` mints every code
 * through it, and Share seed (`share-seed.ts`) mints its expedition code
 * here without the service.
 */
export function mintRescueCode(
    kind: RescueCodeKind,
    dungeonId: string,
    floor: number,
    seed: CodeSeed,
    species = 0,
): string | null {
    const dungeon = dungeonId ? getDungeonById(dungeonId) : undefined;
    if (!dungeon) return null;
    return encodeRescueCode({
        kind,
        dungeonIndex: dungeon.index,
        // A run frozen on the boss floor reports floor 6 of a 5-floor
        // dungeon; the code is about a PLACE, so clamp it to one.
        floor: Math.max(1, Math.min(dungeon.floors + 1, Math.floor(floor) || 1)),
        seed: seed.seed,
        species,
        offline: seed.offline,
    });
}

/**
 * A mission code: a dungeon and the public seed a run there will use, so a
 * friend who starts from it walks the same floors (doc 16 "mission share").
 * Floor 1 because a run starts at the top; no species because a mission is
 * not about anybody.
 */
export function mintMissionCode(dungeonId: string, seed: CodeSeed): string | null {
    return mintRescueCode('mission', dungeonId, 1, seed);
}
