/**
 * The progression web (design doc 21 §2): REGIONS you travel to, THREADS
 * (doc 21 §2.3's lateral routes) that hang off them, and the `Gate` each
 * dungeon opens on.
 *
 * ── This file is the owner's table ─────────────────────────────────────────
 *
 * Doc 21 §2.2 asks for ~8–10 regions of 6–15 dungeons each and leaves the
 * exact assignment open; §3.3 keeps `DungeonDef.index` as an id in National
 * Dex order and strips it of unlock meaning. So the assignment here is BY
 * DEX-ORDER BAND — each region declares the inclusive `index` span it holds
 * and every dungeon in that span belongs to it. Moving a dungeon between
 * regions is editing two numbers; re-theming a region is editing one row.
 * Nothing below is code: it is a table with a lookup on the end of it.
 *
 * Deliberately dependency-free (type-only imports plus the registry, which
 * is itself dependency-free) so the node content scripts can read it, and so
 * that doc 21 §6's OFF-1 is structural rather than a promise: there is
 * nothing here that COULD reach the network.
 *
 * ── The three rules this table is written to ───────────────────────────────
 *
 * 1. **Every door is openable with shipped content.** Acts 2–3 are not
 *    written (doc 21 M-J), clear COUNTS are not persisted (M-E), and neither
 *    gang tokens nor progression key items exist (M-E). A gate that needed
 *    one of those would be a door with no key — so where doc 21's worked
 *    examples name one, it appears inside an `any` whose other branch is
 *    reachable today. The one token doc 21 names (the Northern Reach's
 *    three acorns) is left out altogether: nothing grants a token, and
 *    `regions.config.spec.ts` fails a door that asks for one.
 *
 *    Not to be confused with the dungeon Keys #220 shipped: those open a
 *    sealed staircase, are spent on the floor that dropped them, and never
 *    reach `GateSnapshot.keys`. `{ kind: 'key' }` is still an empty set here.
 *    `regions.config.spec.ts` proves it by playing the whole web out from a
 *    fresh save and asserting all 104 open.
 * 2. **Every gated thing keeps a slow path** (doc 21 §4.1): each region's
 *    `travel` is `any[ <the road through the story>, <a rank tier> ]`, so a
 *    player stuck at a wall can rank up out of it. That is doc 21 §1's
 *    consequence 7 — "failure is a dead end" — answered.
 * 3. **Beat ids are service-level**, the ids `markBeat()` takes: `act1.…`,
 *    `square.…`. NOT the `spine.` storage prefix StoryStateService adds —
 *    `gate.ts`'s GateSnapshot doc says so and FeatureGateService's snapshot
 *    builder strips it. Doc 21 §2.4 wrote `spine.act2.rayquaza-summons`;
 *    Act 2 as built (doc 68 §2.5) has no such beat: the Clash
 *    (`act2.clash`) is what sends the team up Sky Tower.
 */

import type { Gate } from '../../lib/progression-gate/gate';
import { DUNGEON_REGISTRY } from '../dungeon-registry';

/**
 * The open gate: an `all` over nothing is vacuously true, so this needs no
 * new `Gate` kind and no special case in the evaluator.
 */
export const ALWAYS_OPEN: Gate = { kind: 'all', of: [] };

/** What a dungeon is FOR (doc 21 §2.1's `role`). */
export type DungeonRole = 'spine' | 'branch' | 'short' | 'challenge';

/**
 * A place you travel to (doc 21 §2.2). Arrival is itself a gate, and
 * arriving opens the region's dungeons AS A CLUSTER — six doors at once,
 * not a line (doc 21 §2.4d).
 */
export interface RegionDef {
    id: string;
    /**
     * i18n subtree root — `<keyBase>.name` and `<keyBase>.rumour` (the
     * one-line traveller rumour a LOCKED region shows, doc 21 §2.2, so the
     * player can see there is a *there*). `regions-i18n.spec.ts` requires
     * the whole family in en/es/ja.
     */
    keyBase: string;
    /** What it takes to get here. */
    travel: Gate;
    /**
     * The difficulty band its dungeons occupy (doc 21 §2.2). DISPLAY ONLY
     * until doc 21 M-C lands `tier`/`levelOffset` on `DungeonDef` — the
     * level curve is still `dungeonLevel(index)` and this ticket does not
     * touch it.
     */
    tierRange: readonly [number, number];
    /** Where you depart from, when it is a real station. */
    hubStation?: string;
    /**
     * The region's walkable map (doc 68 §5, doc 69 §11 R2): the scene key of
     * its `DistrictScene`, which also sends this region's id as presence
     * `placeKey`. Absent until the map is built (doc 69 D7). The gate's
     * Regions tab, and every Visit action, stay hidden while no region has
     * one: absent, not disabled.
     */
    mapSceneKey?: string;
    /**
     * Inclusive `DungeonDef.index` band, dex order (see the header). The
     * bands must tile 1..104 exactly once — `regions.config.spec.ts` is the
     * guard, so an edit that overlaps or leaves a hole fails loudly rather
     * than silently orphaning a dungeon.
     */
    dungeons: readonly [number, number];
}

/**
 * A lateral route — doc 21 §2.3's threads, made load-bearing. A thread owns
 * a named cluster of NON-spine dungeons inside one region and opens on its
 * own gate, so it is a way sideways when the spine is a wall.
 *
 * The spine rule from doc 13 §4 survives: the spine never requires a thread,
 * so every thread here is genuinely optional. `regions.config.spec.ts`
 * asserts no spine dungeon's gate names a thread dungeon.
 */
export interface ThreadDef {
    id: string;
    regionId: string;
    /** i18n subtree root — `<keyBase>.name`, `<keyBase>.blurb`. */
    keyBase: string;
    gate: Gate;
    role: Exclude<DungeonRole, 'spine'>;
    dungeonIds: readonly string[];
}

/** Everything the web knows about one dungeon (doc 21 §2.1's new fields). */
export interface DungeonPlacement {
    regionId: string;
    gate: Gate;
    role: DungeonRole;
    /** Set when the dungeon belongs to a lateral route. */
    threadId?: string;
    /** Set when a story road (`STORY_ROADS`) also opens it. */
    roadId?: string;
}

/**
 * A story road (doc 71 §1, §15 item 3): a door the CAMPAIGN opens across
 * regions, ahead of their travel gates. Not a thread: a thread is one
 * region's optional cluster and owns its dungeons, and a road is neither
 * (Act 4's crosses the Hollow Crown and the World's Edge, and three of its
 * doors are the Loyal Three thread's). So a road owns nothing: it ORs a
 * second way in onto each dungeon's own gate, which still opens it as
 * before (rank, the regions before it) for free play.
 */
export interface StoryRoadDef {
    id: string;
    /** i18n subtree root, `<keyBase>.name`, `<keyBase>.blurb`. */
    keyBase: string;
    /** When the road is drawn. */
    gate: Gate;
    /** The doors along it, in the order the story walks them. */
    dungeonIds: readonly string[];
    /** What each door needs beyond the road itself: its movement (R59), and Ogerpon's the three Paths. */
    alsoNeeds?: Readonly<Record<string, Gate>>;
}

// ─── Regions (doc 21 §2.2) ───

const rank = (tier: number): Gate => ({ kind: 'rank', tier });
const cleared = (dungeonId: string): Gate => ({ kind: 'cleared', dungeonId });
const region = (regionId: string): Gate => ({ kind: 'region', regionId });

/**
 * Ten regions over the 104. Named ones come from doc 21's worked examples
 * (`the-sealed-coast` §2.4c, `the-spine-of-the-sky` §2.4a,
 * `the-northern-reach` §2.4d, whose `hubStation: 'gate'` and `[4, 6]` band
 * are copied verbatim); the other seven are this ticket's proposal and the
 * owner's to rename.
 */
export const REGIONS: readonly RegionDef[] = [
    {
        id: 'the-hometown-wilds',
        keyBase: 'dungeon_select.region.the-hometown-wilds',
        // Where the game starts. No gate, and there must never be one.
        travel: ALWAYS_OPEN,
        tierRange: [1, 2],
        dungeons: [1, 8],
    },
    {
        id: 'the-sealed-coast',
        keyBase: 'dungeon_select.region.the-sealed-coast',
        travel: {
            kind: 'any',
            of: [
                {
                    kind: 'all',
                    of: [cleared('frosty-forest'), cleared('mt-thunder'), cleared('mt-blaze')],
                },
                rank(2),
            ],
        },
        tierRange: [2, 3],
        // Saltlight (doc 68 §5): `features/town/scenes/region/region-maps.ts`.
        mapSceneKey: 'SaltlightScene',
        dungeons: [9, 16],
    },
    {
        id: 'the-spine-of-the-sky',
        keyBase: 'dungeon_select.region.the-spine-of-the-sky',
        travel: {
            kind: 'any',
            of: [
                { kind: 'all', of: [region('the-sealed-coast'), cleared('surrounded-sea')] },
                rank(3),
            ],
        },
        tierRange: [3, 4],
        // Skyreach Steps (doc 68 §5): `features/town/scenes/region/region-maps.ts`.
        mapSceneKey: 'SkyreachStepsScene',
        dungeons: [17, 25],
    },
    {
        id: 'the-riven-hours',
        keyBase: 'dungeon_select.region.the-riven-hours',
        travel: {
            kind: 'any',
            of: [
                { kind: 'all', of: [region('the-spine-of-the-sky'), cleared('sky-tower')] },
                rank(4),
            ],
        },
        tierRange: [4, 5],
        // Halfturn (doc 70 §2): `features/town/scenes/region/region-maps.ts`.
        mapSceneKey: 'HalfturnScene',
        dungeons: [26, 36],
    },
    {
        id: 'the-northern-reach',
        keyBase: 'dungeon_select.region.the-northern-reach',
        // The story road first: Act 3's road north (A3-7a). Doc 21 §2.4d also
        // has the Bidoof gang's three acorns shift a boulder on it, but no
        // token is ever granted, so that half could never be met and is not
        // asked for. Then the two slow paths §4.1 requires anyway.
        travel: {
            kind: 'any',
            of: [
                { kind: 'beat', beat: 'act3.the-road-north' },
                { kind: 'all', of: [region('the-riven-hours'), cleared('hidden-land')] },
                rank(5),
            ],
        },
        tierRange: [4, 6],
        hubStation: 'gate',
        // The Observatory (doc 70 §2.1): `features/town/scenes/region/region-maps.ts`.
        mapSceneKey: 'ObservatoryScene',
        dungeons: [37, 49],
    },
    {
        id: 'the-lantern-marches',
        keyBase: 'dungeon_select.region.the-lantern-marches',
        travel: {
            kind: 'any',
            of: [
                { kind: 'all', of: [region('the-northern-reach'), cleared('darknight-relic')] },
                rank(6),
            ],
        },
        tierRange: [6, 7],
        dungeons: [50, 61],
    },
    {
        id: 'the-riftfall-isles',
        keyBase: 'dungeon_select.region.the-riftfall-isles',
        travel: {
            kind: 'any',
            of: [
                { kind: 'all', of: [region('the-lantern-marches'), cleared('spacial-cliffs')] },
                rank(6),
            ],
        },
        tierRange: [7, 8],
        dungeons: [62, 73],
    },
    {
        id: 'the-sunless-span',
        keyBase: 'dungeon_select.region.the-sunless-span',
        travel: {
            kind: 'any',
            of: [
                { kind: 'all', of: [region('the-riftfall-isles'), cleared('murky-forest')] },
                rank(7),
            ],
        },
        tierRange: [8, 9],
        dungeons: [74, 85],
    },
    {
        id: 'the-hollow-crown',
        keyBase: 'dungeon_select.region.the-hollow-crown',
        travel: {
            kind: 'any',
            of: [
                {
                    kind: 'all',
                    of: [region('the-sunless-span'), cleared('deep-boulder-quarry')],
                },
                rank(7),
            ],
        },
        tierRange: [9, 10],
        // Harrowfield (doc 71 §2): `features/town/scenes/region/region-maps.ts`.
        mapSceneKey: 'HarrowfieldScene',
        dungeons: [86, 96],
    },
    {
        id: 'the-worlds-edge',
        keyBase: 'dungeon_select.region.the-worlds-edge',
        travel: {
            kind: 'any',
            of: [
                { kind: 'all', of: [region('the-hollow-crown'), cleared('golden-chamber')] },
                rank(8),
            ],
        },
        tierRange: [10, 10],
        // Lastlight (doc 71 §2): `features/town/scenes/region/region-maps.ts`.
        mapSceneKey: 'LastlightScene',
        dungeons: [97, 104],
    },
];

// ─── Threads: the lateral routes (doc 21 §2.3) ───

/**
 * One route per region, each a cluster the spine never asks for. They are
 * what the dungeon select shows as a named sub-group with its own state, and
 * what doc 21 §1's consequence 7 wanted: somewhere else to go.
 */
export const THREADS: readonly ThreadDef[] = [
    {
        id: 'the-crater-dare',
        regionId: 'the-hometown-wilds',
        keyBase: 'dungeon_select.route.the-crater-dare',
        role: 'challenge',
        dungeonIds: ['lightning-field', 'deep-dark-crater'],
        gate: {
            kind: 'any',
            of: [
                {
                    kind: 'all',
                    of: [cleared('frosty-forest'), cleared('mt-thunder'), cleared('mt-blaze')],
                },
                rank(2),
            ],
        },
    },
    {
        // Doc 21 §2.4c: the Ruin Scholars need rubbings of the dot-script to
        // work the Aegis seals. The document's gate is
        // `all[ beat cipher.scholars-hired, cleared buried-relic ×2 ]`; clear
        // COUNTS are not persisted yet (FeatureGateService's snapshot pins
        // every clear at 1, doc 21 M-E), so a `times: 2` here would be a door
        // that can never open. One rubbing today, inside the `any` that will
        // hold two when M-E lands.
        id: 'the-ruin-scholars',
        regionId: 'the-sealed-coast',
        keyBase: 'dungeon_select.route.the-ruin-scholars',
        role: 'branch',
        dungeonIds: ['aegis-cave-rock', 'aegis-cave-ice', 'aegis-cave-steel'],
        gate: {
            kind: 'all',
            of: [
                region('the-sealed-coast'),
                {
                    kind: 'any',
                    of: [{ kind: 'beat', beat: 'cipher.scholars-hired' }, cleared('buried-relic')],
                },
            ],
        },
    },
    {
        id: 'the-lake-guardians',
        regionId: 'the-spine-of-the-sky',
        keyBase: 'dungeon_select.route.the-lake-guardians',
        role: 'branch',
        dungeonIds: ['foggy-forest', 'quicksand-cave', 'crystal-crossing'],
        gate: {
            kind: 'all',
            of: [
                region('the-spine-of-the-sky'),
                { kind: 'any', of: [cleared('northern-range'), rank(3)] },
            ],
        },
    },
    {
        id: 'the-tidal-errand',
        regionId: 'the-riven-hours',
        keyBase: 'dungeon_select.route.the-tidal-errand',
        role: 'short',
        dungeonIds: ['miracle-sea', 'waterfall-pond'],
        gate: {
            kind: 'all',
            of: [
                region('the-riven-hours'),
                { kind: 'any', of: [cleared('stormy-sea'), rank(4)] },
            ],
        },
    },
    {
        id: 'the-swords-of-justice',
        regionId: 'the-northern-reach',
        keyBase: 'dungeon_select.route.the-swords-of-justice',
        role: 'branch',
        dungeonIds: ['mt-steel-depths', 'great-canyon', 'lush-prairie'],
        gate: {
            kind: 'all',
            of: [
                region('the-northern-reach'),
                { kind: 'any', of: [cleared('final-maze'), rank(5)] },
            ],
        },
    },
    {
        id: 'the-island-trials',
        regionId: 'the-lantern-marches',
        keyBase: 'dungeon_select.route.the-island-trials',
        role: 'branch',
        dungeonIds: ['electric-maze', 'joyous-tower', 'grass-maze', 'water-maze'],
        gate: {
            kind: 'all',
            of: [
                region('the-lantern-marches'),
                { kind: 'any', of: [cleared('steam-cave'), rank(6)] },
            ],
        },
    },
    {
        id: 'the-ultra-verge',
        regionId: 'the-riftfall-isles',
        keyBase: 'dungeon_select.route.the-ultra-verge',
        role: 'short',
        dungeonIds: ['poison-maze', 'southern-jungle', 'mystery-jungle'],
        gate: {
            kind: 'all',
            of: [
                region('the-riftfall-isles'),
                { kind: 'any', of: [cleared('moonlit-courtyard'), rank(6)] },
            ],
        },
    },
    {
        id: 'the-tower-of-two-fists',
        regionId: 'the-sunless-span',
        keyBase: 'dungeon_select.route.the-tower-of-two-fists',
        role: 'challenge',
        dungeonIds: ['mt-travail', 'mt-horn'],
        gate: {
            kind: 'all',
            of: [region('the-sunless-span'), { kind: 'any', of: [cleared('rock-maze'), rank(7)] }],
        },
    },
    {
        id: 'the-treasures-of-ruin',
        regionId: 'the-hollow-crown',
        keyBase: 'dungeon_select.route.the-treasures-of-ruin',
        role: 'branch',
        dungeonIds: ['deep-dusk-forest', 'ice-maze', 'desert-region', 'golden-chamber'],
        gate: {
            kind: 'all',
            of: [
                region('the-hollow-crown'),
                { kind: 'any', of: [cleared('apple-woods'), rank(7)] },
            ],
        },
    },
    {
        id: 'the-loyal-three',
        regionId: 'the-worlds-edge',
        keyBase: 'dungeon_select.route.the-loyal-three',
        role: 'short',
        dungeonIds: ['rock-path', 'side-path', 'forest-path'],
        gate: {
            kind: 'all',
            of: [
                region('the-worlds-edge'),
                { kind: 'any', of: [cleared('deep-limestone-cavern'), rank(8)] },
            ],
        },
    },
];

// ─── Story roads (doc 71 §1) ───

/** Act 4's movement gates, as `act4.campaign.ts` writes them: a door opens with its Keeper. */
const beat = (id: string): Gate => ({ kind: 'beat', beat: id });
const ACT4_KING = beat('act4.two-seats');
const ACT4_CHAINS = beat('act4.hold-it');
const ACT4_THREE_SNAPPED: Gate = {
    kind: 'all',
    of: [beat('act4.okidogi'), beat('act4.munkidori'), beat('act4.fezandipiti')],
};

/**
 * Alakazam's map (doc 70 A3-7e, doc 71 §1): the road under the mountain,
 * along the edge of the world and down. Drawn once the map is in hand
 * (`act3.map`), and it opens exactly Act 4's eight doors and nothing else in
 * those two regions (doc 71 §17 Q3).
 *
 * Each door opens with the movement whose Keeper it holds (R59, doc 71 §1
 * "The doors"), never all eight at the map: a door is open on the road only
 * while its run IS the story descent (`story-descents.config.ts`, decided
 * by the Keeper's beat being due), so the story never walks one of these
 * 56- to 99-floor dungeons at full depth. Apple Woods and Tiny Meadow open
 * with Two seats (A4-0a), the three Paths with "Hold it for me" (A4-1c),
 * Uproar Forest and Crystal Cave Depths once the three chains have snapped
 * (Uproar Forest also keeps its three Paths cleared), and the Silent Chasm
 * with the walk to the gate, the morning after the second festival (doc 71
 * §16.3). Each row matches its Keeper beat's `requires` in
 * `act4.campaign.ts`; `act4.campaign.spec.ts` holds the two together.
 *
 * Full depth is the post-game's: the regions' own travel gates (rank 7 and
 * 8, or the regions before them), and a door the story opened stays open
 * once its Keeper has fallen.
 */
export const STORY_ROADS: readonly StoryRoadDef[] = [
    {
        id: 'the-map-road',
        keyBase: 'story.act4.road',
        gate: { kind: 'beat', beat: 'act3.map' },
        dungeonIds: [
            'apple-woods',
            'tiny-meadow',
            'rock-path',
            'side-path',
            'forest-path',
            'uproar-forest',
            'crystal-cave-depths',
            'silent-chasm',
        ],
        alsoNeeds: {
            'apple-woods': ACT4_KING,
            'tiny-meadow': ACT4_KING,
            'rock-path': ACT4_CHAINS,
            'side-path': ACT4_CHAINS,
            'forest-path': ACT4_CHAINS,
            'uproar-forest': {
                kind: 'all',
                of: [ACT4_THREE_SNAPPED, cleared('rock-path'), cleared('side-path'), cleared('forest-path')],
            },
            'crystal-cave-depths': ACT4_THREE_SNAPPED,
            'silent-chasm': beat('act4.walk'),
        },
    },
];

// ─── Hand-authored dungeon gates (doc 21 §2.4) ───

/**
 * The exceptions to "arrival opens the cluster". A dungeon named here gets
 * this gate instead of its region's; everything else is
 * `{ kind: 'region', regionId }` and opens with its neighbours.
 *
 * Keep this table SHORT. Its whole purpose is that a handful of doors in the
 * game open because of what happened rather than because of where you are —
 * a door per act, not a door per dungeon.
 */
export const DUNGEON_GATES: Readonly<Record<string, Gate>> = {
    // The one dungeon that is open on a brand-new save. Everything else in
    // the Hometown Wilds waits on it, which is the Act 1 teaching sequence
    // (doc 15 A1-2) kept intact: one door, then seven.
    'tiny-woods': ALWAYS_OPEN,
    'frosty-forest': cleared('tiny-woods'),
    'mt-thunder': cleared('tiny-woods'),
    'mt-blaze': cleared('tiny-woods'),
    'western-cave': cleared('tiny-woods'),
    'buried-relic': cleared('tiny-woods'),

    // Doc 21 §2.4a, the worked example: Sky Tower does not open because
    // Magma Cavern closed. The sky notices when any TWO of Kyogre (Stormy
    // Sea), Groudon (Magma Cavern) and Deoxys (Meteor Cave) have fallen, in
    // either order — three routes through the act, one door, no branching
    // content. Doc 21 routed that through a board notice beat
    // (`act2.rayquaza-summons`); Act 2 as built (doc 68 §2.5) sends the team
    // up after the Clash instead, so `act2.clash` rides alongside the
    // predicate.
    'sky-tower': {
        kind: 'all',
        of: [
            region('the-spine-of-the-sky'),
            {
                kind: 'any',
                of: [
                    { kind: 'beat', beat: 'act2.clash' },
                    { kind: 'all', of: [cleared('stormy-sea'), cleared('magma-cavern')] },
                    { kind: 'all', of: [cleared('stormy-sea'), cleared('meteor-cave')] },
                    { kind: 'all', of: [cleared('magma-cavern'), cleared('meteor-cave')] },
                ],
            },
        ],
    },

    // Ogerpon answers for her three, and only after they have answered for
    // themselves — the Loyal Three route is the key to the last spine door.
    // A thread the spine DOES ask for would break doc 13 §4's rule, so this
    // names the three dungeons, not the thread.
    'uproar-forest': {
        kind: 'all',
        of: [
            region('the-worlds-edge'),
            cleared('rock-path'),
            cleared('side-path'),
            cleared('forest-path'),
        ],
    },
};

// ─── Lookups ───

export function getRegion(id: string): RegionDef | undefined {
    return REGIONS.find(r => r.id === id);
}

export function getThread(id: string): ThreadDef | undefined {
    return THREADS.find(t => t.id === id);
}

/** dungeonId → the story road along which it lies, for the few that are on one. */
const ROAD_BY_DUNGEON: ReadonlyMap<string, StoryRoadDef> = new Map(
    STORY_ROADS.flatMap(road => road.dungeonIds.map(id => [id, road] as const)),
);

/** The story road a dungeon lies on (`STORY_ROADS`), or undefined for the many that are on none. */
export function storyRoadOf(dungeonId: string): StoryRoadDef | undefined {
    return ROAD_BY_DUNGEON.get(dungeonId);
}

/** The road's way in to one of its doors: the road drawn, and whatever else that door needs. */
function roadGate(road: StoryRoadDef, dungeonId: string): Gate {
    const extra = road.alsoNeeds?.[dungeonId];
    return extra ? { kind: 'all', of: [road.gate, extra] } : road.gate;
}

/** dungeonId → the thread that owns it, for the few that are on one. */
const THREAD_BY_DUNGEON: ReadonlyMap<string, ThreadDef> = new Map(
    THREADS.flatMap(thread => thread.dungeonIds.map(id => [id, thread] as const)),
);

/**
 * The whole placement table, built once from the bands + the two override
 * tables. Precedence, highest first:
 *
 *   1. `DUNGEON_GATES[id]`  — a hand-authored door (doc 21 §2.4)
 *   2. the owning `ThreadDef.gate` — a lateral route's cluster
 *   3. `{ kind: 'region', regionId }` — arrival opens it with its neighbours
 *
 * A story road then ORs its own way in onto whichever of those won.
 */
const PLACEMENTS: ReadonlyMap<string, DungeonPlacement> = new Map(
    DUNGEON_REGISTRY.map(def => {
        const owner = REGIONS.find(
            r => def.index >= r.dungeons[0] && def.index <= r.dungeons[1],
        );
        // A hole in the bands is a config bug, not a runtime state: the
        // dungeon would have no region to be in and no gate to open on.
        // `regions.config.spec.ts` fails first; this keeps it non-fatal.
        const regionId = owner?.id ?? REGIONS[0].id;
        const thread = THREAD_BY_DUNGEON.get(def.id);
        const own = DUNGEON_GATES[def.id] ?? thread?.gate ?? region(regionId);
        const road = ROAD_BY_DUNGEON.get(def.id);
        const gate: Gate = road ? { kind: 'any', of: [own, roadGate(road, def.id)] } : own;
        const placement: DungeonPlacement = {
            regionId,
            gate,
            role: thread?.role ?? 'spine',
        };
        if (thread) placement.threadId = thread.id;
        if (road) placement.roadId = road.id;
        return [def.id, placement] as const;
    }),
);

export function placementFor(dungeonId: string): DungeonPlacement | undefined {
    return PLACEMENTS.get(dungeonId);
}

/** Every placement, keyed by dungeon id — read-only view for specs and UI. */
export function allPlacements(): ReadonlyMap<string, DungeonPlacement> {
    return PLACEMENTS;
}

/** The region's dungeon ids in registry order (spine and threads alike). */
export function dungeonIdsInRegion(regionId: string): readonly string[] {
    return DUNGEON_REGISTRY.filter(d => PLACEMENTS.get(d.id)?.regionId === regionId).map(
        d => d.id,
    );
}

/** The region's lateral routes, in declaration order. */
export function threadsInRegion(regionId: string): readonly ThreadDef[] {
    return THREADS.filter(t => t.regionId === regionId);
}
