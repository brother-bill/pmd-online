import type { DungeonDef } from '../dungeon-registry';

/**
 * The Marowak Dojo — solo mazes against the cast (T5a).
 *
 * A dojo bout is a THIRD run mode beside the Pit and the weekly raid, and
 * the strictest of the three: one fixed symmetric arena, a level-capped
 * copy of your party, and nothing at all written back. No XP, no recruits,
 * no belly, no bag, no quicksave — a bout that ends leaves the save byte-
 * identical apart from the dojo's own records (belts, tickets, clears).
 * That is the whole point of a dojo: it is where you find out what you can
 * do, not where you get stronger.
 *
 * This file is the CONTENT half — belts, rulesets, the bout ladder and the
 * trap pool. Tuning numbers (tickets per win, the daily cap, hazard
 * densities) live in balance.config.ts like every other knob.
 *
 * Fiction (doc 20 §4 cast row). Marowak wants his old students' names
 * back — the honour wall behind him renders `▯▯▯` where they used to be,
 * and he sweeps it every morning anyway. His grudge is Munchlax, who calls
 * sparring "a game", which Marowak has never forgiven and never once
 * mentioned to Munchlax's face.
 */

/** Stable run id for dojo bouts (run-mode sentinel, BGM override key). */
export const DOJO_ID = 'marowak-dojo';

/** Rock-chamber tileset — a shipped registry tileset, so it always loads. */
export const DOJO_TILESET = 'WesternCave1';

/**
 * Belts, weakest first. A belt is a Gate: clearing the bout that awards it
 * opens the rulesets and hazards above it (and, from T5b, the matching
 * sparring rulesets). The ladder is the dojo's progression — tickets are
 * the currency, belts are the permission.
 */
export const DOJO_BELTS = [
    'white',
    'yellow',
    'orange',
    'green',
    'blue',
    'brown',
    'black',
] as const;

export type DojoBelt = (typeof DOJO_BELTS)[number];

/**
 * Traps the dojo is allowed to lay. Deliberately a SUBSET of the table
 * (doc 30 §1.2): a bagless, bellyless bout has no answer to a Grimy or
 * Sticky trap, a Pitfall has no floor below to drop to, and a Warp across a
 * 13-wide arena is not a hazard, it is a coin flip on who gets a free turn.
 * What is left tests footwork.
 */
export const DOJO_TRAP_POOL = ['Trip', 'Spin', 'Poison'] as const;

/**
 * A dojo ruleset: what the arena is allowed to contain and how far the
 * entrants are levelled down. Shown to the player as text (the dialog's
 * Belts & Prizes tab and every maze row) — a ruleset the player cannot
 * read is a rule they will feel cheated by.
 */
export interface DojoRuleset {
    id: string;
    /** Entrants fight as copies capped at this level. */
    levelCap: number;
    /** Mirror-symmetric pillars break line of sight. */
    pillars: boolean;
    /** Mirror-symmetric water pools — grounded fighters walk around. */
    water: boolean;
    /** Mirror-symmetric traps from DOJO_TRAP_POOL. */
    traps: boolean;
    /**
     * The fixed kit every entrant is handed. Empty for every solo maze: the
     * ladder is bagless by design (item depth is the dungeon's subject, not
     * the dojo's). A spar under `items: 'kit'` gets `DOJO_KIT` here instead
     * (`DungeonRunService.dojoArenaRules`).
     */
    kit: readonly { itemId: string; qty: number }[];
    /** Belt required to fight under this ruleset (null = open to all). */
    requiresBelt: DojoBelt | null;
}

/**
 * The matching kit a spar under `items: 'kit'` hands every fighter at bout
 * start (doc 25 §2.3, owner's call 2026-09-28): two Oran Berries and one
 * Reviver Seed — enough to turn one exchange, not to outlast a fight. It
 * lives only in the run inventory: it is discarded on exit with the rest of
 * the mat and never enters `pmdBag`.
 */
export const DOJO_KIT: readonly { itemId: string; qty: number }[] = [
    { itemId: 'oran_berry', qty: 2 },
    { itemId: 'reviver_seed', qty: 1 },
];

export const DOJO_RULESETS: Record<string, DojoRuleset> = {
    /** The bare mat: no hazards, nothing to hide behind. */
    bare: { id: 'bare', levelCap: 15, pillars: false, water: false, traps: false, kit: [], requiresBelt: null },
    /** Pillars only — the first ruleset that rewards footwork. */
    pillars: { id: 'pillars', levelCap: 20, pillars: true, water: false, traps: false, kit: [], requiresBelt: 'white' },
    /** Pillars plus traps: the patrol's ruleset, and Magnemite laid them. */
    hazard: { id: 'hazard', levelCap: 30, pillars: true, water: false, traps: true, kit: [], requiresBelt: 'yellow' },
    /** Water pools split the mat in two. */
    tide: { id: 'tide', levelCap: 40, pillars: true, water: true, traps: false, kit: [], requiresBelt: 'orange' },
    /** Everything at once — the master's ruleset. */
    master: { id: 'master', levelCap: 55, pillars: true, water: true, traps: true, kit: [], requiresBelt: 'green' },
};

export function getDojoRuleset(id: string): DojoRuleset {
    return DOJO_RULESETS[id] ?? DOJO_RULESETS['bare'];
}

/** One fighter in a bout's team — authored data, never rolled. */
export interface DojoOpponent {
    species: string;
    /** National dex number (portraits, sprite id). */
    dexNo: number;
    level: number;
    /** Authored kit. Omitted → the species' default moveset at `level`. */
    moves?: readonly string[];
}

/**
 * A solo maze: one authored team, one ruleset, one belt on first clear.
 * `requiresBelt` is the ladder rung below it — a bout is offered only once
 * its predecessor's belt is on the wall.
 */
export interface DojoBout {
    id: string;
    /** Belt awarded on FIRST clear. */
    belt: DojoBelt;
    requiresBelt: DojoBelt | null;
    ruleset: string;
    team: readonly DojoOpponent[];
    /** First-clear prize; repeat clears pay tickets only. */
    firstClearItem?: { itemId: string; qty: number };
}

/**
 * The belt ladder, drawn from the town's own cast (doc 20 §4). Every one of
 * these is somebody the player already knows, which is the difference
 * between a training mode and a list of stat blocks: losing to the Bidoof
 * gang is embarrassing in a way losing to "Enemy 3" never is.
 */
export const DOJO_BOUTS: readonly DojoBout[] = [
    {
        id: 'marowak-first',
        belt: 'white',
        requiresBelt: null,
        ruleset: 'bare',
        team: [
            {
                species: 'Marowak',
                dexNo: 105,
                level: 12,
                moves: ['Bone Club', 'Headbutt', 'Focus Energy', 'Growl'],
            },
        ],
    },
    {
        id: 'bidoof-gang',
        belt: 'yellow',
        requiresBelt: 'white',
        ruleset: 'pillars',
        team: [
            { species: 'Bidoof', dexNo: 399, level: 14, moves: ['Headbutt', 'Growl'] },
            { species: 'Bidoof', dexNo: 399, level: 14, moves: ['Headbutt', 'Tackle'] },
            { species: 'Bidoof', dexNo: 399, level: 13, moves: ['Tackle', 'Defense Curl'] },
            { species: 'Bidoof', dexNo: 399, level: 13, moves: ['Tackle', 'Rollout'] },
        ],
        firstClearItem: { itemId: 'reviver_seed', qty: 1 },
    },
    {
        id: 'magnemite-patrol',
        belt: 'orange',
        requiresBelt: 'yellow',
        ruleset: 'hazard',
        team: [
            { species: 'Magnemite', dexNo: 81, level: 22, moves: ['Thunder Shock', 'Sonic Boom', 'Supersonic'] },
            { species: 'Magnemite', dexNo: 81, level: 22, moves: ['Thunder Shock', 'Thunder Wave'] },
            { species: 'Magnemite', dexNo: 81, level: 21, moves: ['Tackle', 'Sonic Boom'] },
        ],
    },
    {
        id: 'kecleon-dispute',
        belt: 'green',
        requiresBelt: 'orange',
        ruleset: 'tide',
        team: [
            { species: 'Kecleon', dexNo: 352, level: 32, moves: ['Lick', 'Bind', 'Feint Attack'] },
            { species: 'Kecleon', dexNo: 352, level: 32, moves: ['Lick', 'Scratch', 'Screech'] },
        ],
        firstClearItem: { itemId: 'oran_berry', qty: 3 },
    },
    {
        id: 'team-rascal',
        belt: 'blue',
        requiresBelt: 'green',
        ruleset: 'tide',
        team: [
            { species: 'Sableye', dexNo: 302, level: 36, moves: ['Feint Attack', 'Fury Swipes', 'Confuse Ray'] },
            { species: 'Croagunk', dexNo: 453, level: 38, moves: ['Poison Sting', 'Revenge', 'Astonish'] },
            { species: 'Zangoose', dexNo: 335, level: 36, moves: ['Fury Cutter', 'Slash', 'Leer'] },
        ],
    },
    {
        id: 'team-alakazam',
        belt: 'brown',
        requiresBelt: 'blue',
        ruleset: 'master',
        team: [
            { species: 'Alakazam', dexNo: 65, level: 48, moves: ['Psybeam', 'Confusion', 'Reflect'] },
            { species: 'Tyranitar', dexNo: 248, level: 50, moves: ['Rock Slide', 'Bite', 'Screech'] },
            { species: 'Charizard', dexNo: 6, level: 48, moves: ['Flamethrower', 'Slash', 'Smokescreen'] },
        ],
        firstClearItem: { itemId: 'power_band', qty: 1 },
    },
    {
        id: 'marowak-last',
        belt: 'black',
        requiresBelt: 'brown',
        ruleset: 'master',
        team: [
            {
                species: 'Marowak',
                dexNo: 105,
                level: 55,
                moves: ['Bonemerang', 'Earthquake', 'Focus Energy', 'Thrash'],
            },
        ],
        firstClearItem: { itemId: 'joy_seed', qty: 1 },
    },
];

export function getDojoBout(id: string): DojoBout | undefined {
    return DOJO_BOUTS.find(bout => bout.id === id);
}

/** A bout is offered once the belt below it is on the wall. */
export function dojoBoutUnlocked(bout: DojoBout, belts: readonly string[]): boolean {
    return bout.requiresBelt === null || belts.includes(bout.requiresBelt);
}

/**
 * What dojo tickets buy (doc 25 §2.2), each once. Cosmetic only, like the
 * Play Yard's wall. The id is a save key (`PmdDojoRecord.prizes`), never
 * renamed.
 * - `furniture`: the `FURNITURE_REGISTRY` row it hands over.
 * - `accessory`: the `ACCESSORIES` row it puts in the wardrobe.
 */
export type DojoPrize = {
    readonly id: string;
    /** Dojo tickets. */
    readonly cost: number;
} & (
    | { readonly kind: 'furniture'; readonly furnitureId: string }
    | { readonly kind: 'accessory'; readonly accessoryId: string }
);

export const DOJO_PRIZES: readonly DojoPrize[] = [
    { id: 'dojo-prize-headband', kind: 'accessory', accessoryId: 'dojo-headband', cost: 24 },
    // Also crafted (`craft-recipes.config.ts`). In a home of the art packs it
    // is their training dummy (`FURNITURE_SWAPS`).
    { id: 'dojo-prize-dummy', kind: 'furniture', furnitureId: 'dojo_dummy', cost: 12 },
];

export function getDojoPrize(id: string): DojoPrize | undefined {
    return DOJO_PRIZES.find(prize => prize.id === id);
}

/** The grant id a furniture prize is delivered under: fixed, so `ItemGrantService` hands it over once. */
export function dojoPrizeGrantId(prizeId: string): string {
    return `dojo:prize:${prizeId}`;
}

/**
 * Bodies on the mat: the entrant plus the bout's team. Drives the arena
 * footprint — a four-Bidoof brawl needs more room than a one-on-one.
 */
export function dojoHeadCount(bout: DojoBout): number {
    return 1 + bout.team.length;
}

/**
 * The DungeonDef a bout wears. Its id is DOJO_ID, NOT a registry id — a
 * dojo run must never resolve a spawn table, a mission dungeon, a clear
 * record or a parked-run slot belonging to a real dungeon (the mistake
 * raid-config documents from the other direction).
 */
export function dojoDungeonDef(bout?: DojoBout): DungeonDef {
    const headline = bout?.team[0] ?? { species: 'Marowak', dexNo: 105 };
    return {
        id: DOJO_ID,
        index: 0,
        displayName: 'Marowak Dojo',
        // The dojo's own title row, so a reader through `dungeonName` says
        // it in the player's language (not `dungeon.name.*`: no registry id).
        nameKey: 'story.dojo.title',
        tileset: DOJO_TILESET,
        floors: 1,
        boss: { species: headline.species, dexNo: headline.dexNo },
        themeTags: ['rock'],
    };
}
