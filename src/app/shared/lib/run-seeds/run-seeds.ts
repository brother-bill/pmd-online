/**
 * A run's two seeds (doc 87 §9.2.1): the PUBLIC seed a player sees and
 * shares, and the LAYOUT seed its floors are built from.
 *
 * - `layoutSeed` is what `DungeonRunService.runSeed()` holds, and it keeps
 *   that meaning: `floorSeed(floor)`, the contents salt, the parked-run
 *   guard and a party's rejoin all read it unchanged.
 * - `publicSeed` is the number on the Share seed line and in an expedition
 *   or SOS code.
 * - `layoutSource` says how the one became the other. `'salted'`: api-time
 *   answered `GET /pmd/seeds/layout` under this build's generator version
 *   (`LayoutSeedService`). `'offline'`: nobody asked, or nobody answered, so
 *   the public seed IS the layout seed (`L = P`). An offline run stays
 *   offline to its end, every code it mints says so (the code's offline
 *   bit), and anyone can replay it with no server (§9.2.3).
 *
 * Every run mode but a fresh expedition is offline: the pit, a raid, a dojo
 * bout, a story run, the tutorial and the seeded runs build from the seed
 * they are given. So is a run that knows only its layout seed (a board
 * rescue, a follower whose starter predates the fields): it shares `L` as an
 * offline seed, which is the same floors and honest about having no public
 * seed.
 *
 * Both seeds are held as the int32 the run starts from (`seed | 0`), as
 * `runSeed` always was; a code or the Share seed line shows them unsigned.
 *
 * Platform, not a feature: the save (`PmdRunState`), the party protocol
 * (`RunStartPayload`) and the dungeon all carry the pair.
 */

/** How a run's layout seed came from its public seed. */
export const LAYOUT_SOURCES = ['salted', 'offline'] as const;
export type LayoutSource = (typeof LAYOUT_SOURCES)[number];

/** A run's public seed, its layout seed, and how the one became the other. */
export interface RunSeeds {
    readonly publicSeed: number;
    readonly layoutSeed: number;
    readonly layoutSource: LayoutSource;
}

/** The two fields a saved run, a run start and a code carry beside the layout seed. */
export interface RunSeedRecord {
    publicSeed: number;
    layoutSource: LayoutSource;
}

/** `seed` played unsalted: the public seed is the layout seed. */
export function offlineSeeds(seed: number): RunSeeds {
    const int = seed | 0;
    return { publicSeed: int, layoutSeed: int, layoutSource: 'offline' };
}

/** `publicSeed` under the server's salt: the run builds `layoutSeed`'s floors. */
export function saltedSeeds(publicSeed: number, layoutSeed: number): RunSeeds {
    return { publicSeed: publicSeed | 0, layoutSeed: layoutSeed | 0, layoutSource: 'salted' };
}

/** Is `value` one of `LAYOUT_SOURCES`? */
export function isLayoutSource(value: unknown): value is LayoutSource {
    return (LAYOUT_SOURCES as readonly unknown[]).includes(value);
}

/**
 * The seeds of a saved run or a run start: its `runSeed` is the layout seed,
 * and `publicSeed` and `layoutSource` beside it say where that came from.
 *
 * Only a salted record with a public seed reads as salted. Anything else
 * (a row or a starter from before the fields, a field that does not read,
 * an offline record whose public seed is not its layout seed) is the
 * layout seed played offline, which is what such a run always was.
 */
export function runSeedsOf(record: {
    readonly runSeed: number;
    readonly publicSeed?: unknown;
    readonly layoutSource?: unknown;
}): RunSeeds {
    const { runSeed, publicSeed, layoutSource } = record;
    if (layoutSource === 'salted' && typeof publicSeed === 'number' && Number.isInteger(publicSeed)) {
        return saltedSeeds(publicSeed, runSeed);
    }
    return offlineSeeds(runSeed);
}

/** The two fields to store beside `runSeed` (`PmdRunState`, `RunStartPayload`). */
export function runSeedRecord(seeds: RunSeeds): RunSeedRecord {
    return { publicSeed: seeds.publicSeed, layoutSource: seeds.layoutSource };
}

/**
 * The seed a code carries for this run, and whether it is marked offline:
 * the public seed, unsigned. A salted code asks the server for its layout
 * seed again wherever it is typed in; an offline one is its own layout seed.
 */
export function codeSeedOf(seeds: RunSeeds): { readonly seed: number; readonly offline: boolean } {
    return { seed: seeds.publicSeed >>> 0, offline: seeds.layoutSource === 'offline' };
}
