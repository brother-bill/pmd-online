import { BALANCE } from '../../config/balance.config';
import { getItemDef } from '../../config/item-registry';
import { TYPE_PARTICLE_FALLBACK } from '../../config/type-particle-fallback';
import type { GridPosition, StatusType } from '../dungeon/turn-system/entity-types';
import type { ConsumableId, ConsumableTarget, ConsumableUse } from './colosseum-types';

/**
 * Seeds and orbs in the pit (doc 64 §4.3): one-bout consumables, named
 * after and drawn as PMD's items (`item-registry.ts`: their `texture` icon,
 * and their `particle` where the registry has one).
 *
 * Each is a Colosseum TOKEN, never a bag item. It lives in the run's pouch,
 * cannot be sold, and is gone when the run ends. This file is the data: the
 * table, the orb's square, the use cap and the seeded offer rolls. The sim
 * resolves a use (`ColosseumSim.useConsumable`) on a stream of its own, so
 * a bout with no uses plays exactly the draws it played before tokens
 * existed.
 *
 * The arena has no rooms, so an orb's "room" is a square of `orbRadius`
 * round the tile it is aimed at, and it touches at most `orbMaxTargets`
 * bodies. Wonder, Luminous, Escape and Warp Orbs mean nothing in an open pit
 * and are not offered.
 */

const C = BALANCE.colosseum;

/** Every token, in the order a list shows them: seeds, then orbs. */
export const CONSUMABLE_IDS = [
    'blast_seed',
    'sleep_seed',
    'stun_seed',
    'heal_seed',
    'violent_seed',
    'reviver_seed',
    'slumber_orb',
    'petrify_orb',
    'totter_orb',
    'all_protect_orb',
] as const satisfies readonly ConsumableId[];

export type ConsumableFamily = 'seed' | 'orb';

/** What a token does to each body it reaches. */
export type ConsumableEffect =
    /** `pct` of the body's max HP, as damage. */
    | { kind: 'damage'; pct: number }
    /** A status through the status engine (its own duration unless `turns`). */
    | { kind: 'status'; status: StatusType; turns?: number }
    /** Takes every affliction off, then heals `pct` of max HP. */
    | { kind: 'cure'; pct: number }
    /** Stat stages up (or down), through the combat resolver's one stage writer. */
    | { kind: 'stages'; stats: readonly ('atk' | 'spAtk')[]; delta: number }
    /** Held: the body gets back up once at `hpPct` if it faints this bout. */
    | { kind: 'reviver'; hpPct: number };

export interface ColosseumConsumable {
    id: ConsumableId;
    family: ConsumableFamily;
    /** Whose bodies it reaches: the other side's, or the user's own. */
    aim: 'foe' | 'ally';
    /** A seed is aimed at one fighter (by id), an orb at a tile (its square). */
    area: 'one' | 'square';
    effect: ConsumableEffect;
    /** i18n keys, and the numbers their text interpolates. */
    name: string;
    text: string;
    params: Record<string, number>;
    /** The registry's item texture (`Seed_Red.None`). */
    icon: string;
    /** The particle played on each body it reaches. */
    particle: string;
}

/**
 * The particle for a seed, which the registry leaves without one. Each is a
 * key the CDN is known to carry: the registry's own orb particles, or a row
 * of `TYPE_PARTICLE_FALLBACK` (checked against the live manifest).
 */
const SEED_PARTICLES: Readonly<Partial<Record<ConsumableId, string>>> = {
    blast_seed: TYPE_PARTICLE_FALLBACK['Fire']!,
    sleep_seed: 'Wave_Circle_Pink',
    stun_seed: TYPE_PARTICLE_FALLBACK['Electric']!,
    heal_seed: 'Wish',
    violent_seed: 'Swift_Star',
    reviver_seed: 'Wish',
};

function token(
    id: ConsumableId,
    aim: ColosseumConsumable['aim'],
    effect: ConsumableEffect,
    params: Record<string, number> = {},
): ColosseumConsumable {
    const def = getItemDef(id);
    if (!def) throw new Error(`colosseum token ${id} is not in the item registry`);
    const family: ConsumableFamily = def.category === 'orb' ? 'orb' : 'seed';
    const particle = def.particle ?? SEED_PARTICLES[id];
    if (!particle) throw new Error(`colosseum token ${id} has no particle`);
    const square = family === 'orb';
    return {
        id,
        family,
        aim,
        area: square ? 'square' : 'one',
        effect,
        name: `story.colosseum.consumable.${id}.name`,
        text: `story.colosseum.consumable.${id}.text`,
        params: square ? { size: C.orbRadius * 2 + 1, max: C.orbMaxTargets, ...params } : params,
        icon: def.texture,
        particle,
    };
}

export const COLOSSEUM_CONSUMABLES: Readonly<Record<ConsumableId, ColosseumConsumable>> = {
    blast_seed: token('blast_seed', 'foe', { kind: 'damage', pct: C.blastSeedPct }, { pct: C.blastSeedPct }),
    sleep_seed: token('sleep_seed', 'foe', { kind: 'status', status: 'sleep' }),
    stun_seed: token('stun_seed', 'foe', { kind: 'status', status: 'paralysis' }),
    heal_seed: token('heal_seed', 'ally', { kind: 'cure', pct: C.healSeedPct }, { pct: C.healSeedPct }),
    violent_seed: token(
        'violent_seed',
        'ally',
        { kind: 'stages', stats: ['atk', 'spAtk'], delta: C.violentSeedStages },
        { stages: C.violentSeedStages },
    ),
    reviver_seed: token('reviver_seed', 'ally', { kind: 'reviver', hpPct: C.reviverSeedHpPct }, { hpPct: C.reviverSeedHpPct }),
    slumber_orb: token('slumber_orb', 'foe', { kind: 'status', status: 'sleep' }),
    petrify_orb: token('petrify_orb', 'foe', { kind: 'status', status: 'petrified' }),
    totter_orb: token('totter_orb', 'foe', { kind: 'status', status: 'confusion' }),
    all_protect_orb: token('all_protect_orb', 'ally', { kind: 'status', status: 'protect', turns: C.allProtectTurns }),
};

export function isConsumableId(v: unknown): v is ConsumableId {
    return typeof v === 'string' && (CONSUMABLE_IDS as readonly string[]).includes(v);
}

/** Is `target` the right KIND of aim for `item` (a fighter id for a seed, a whole tile for an orb)? */
export function aimFits(item: ConsumableId, target: ConsumableTarget): boolean {
    const square = COLOSSEUM_CONSUMABLES[item].area === 'square';
    if (typeof target === 'string') return !square && target.length > 0;
    return square && !!target && Number.isInteger(target.x) && Number.isInteger(target.y);
}

/**
 * The bodies an orb aimed at `center` reaches: those within `orbRadius`
 * (the square), nearest the centre first and, among equals, in the order
 * given, at most `orbMaxTargets`. No roll, so who it reaches never draws.
 */
export function orbReach<T extends { position: GridPosition }>(center: GridPosition, bodies: readonly T[]): T[] {
    const dist = (b: T) => Math.max(Math.abs(b.position.x - center.x), Math.abs(b.position.y - center.y));
    return bodies
        .map((b, i) => ({ b, i, d: dist(b) }))
        .filter(x => x.d <= C.orbRadius)
        .sort((a, b) => a.d - b.d || a.i - b.i)
        .slice(0, C.orbMaxTargets)
        .map(x => x.b);
}

/** Why a use is refused. */
export type ConsumableRefusal =
    /** Not a token the pit offers. */
    | 'unknown'
    /** A seed not aimed at a fighter of the right side, or an orb not at a tile in the pit. */
    | 'target'
    /** A turn already played (or the bell, once the bout has begun). */
    | 'past'
    /** `itemsPerBout` already used this bout. */
    | 'cap'
    /** A token already used for that turn. */
    | 'turnTaken'
    /** The bout is over. */
    | 'over';

/**
 * The per-bout cap (§4.3 S5): at most `itemsPerBout` a bout and one a turn
 * (the bell, turn 0, is a turn of its own). `prior` is the side's uses so
 * far, accepted or saved.
 */
export function useCapRefusal(prior: readonly Pick<ConsumableUse, 'turn'>[], turn: number): 'cap' | 'turnTaken' | null {
    if (prior.length >= C.itemsPerBout) return 'cap';
    if (prior.some(u => u.turn === turn)) return 'turnTaken';
    return null;
}

/**
 * Is `turn` still open for a use, when `played` turns of the bout have been
 * played? The bell (0) only before the first; any later turn not yet played.
 */
export function useTurnOpen(turn: number, played: number): boolean {
    if (!Number.isSafeInteger(turn) || turn < 0) return false;
    return turn === 0 ? played === 0 : turn > played;
}

// ─── Offers (§4.1): the Spoils pouch and the stall's stacks ────────────────

/** A stack of one token. */
export interface ConsumableStack {
    item: ConsumableId;
    count: number;
}

/** One token by `consumableWeights`, never one in `exclude`. One draw. */
export function rollConsumable(rng: () => number, exclude: ReadonlySet<ConsumableId> = new Set()): ConsumableId {
    const pool = CONSUMABLE_IDS.filter(id => !exclude.has(id));
    const ids: readonly ConsumableId[] = pool.length > 0 ? pool : CONSUMABLE_IDS;
    const total = ids.reduce((sum, id) => sum + C.consumableWeights[id], 0);
    let roll = rng() * total;
    for (const id of ids) {
        roll -= C.consumableWeights[id];
        if (roll < 0) return id;
    }
    return ids[ids.length - 1]!;
}

/**
 * The Spoils pouch (§4.1 S1): `pouchCount` of one token. `rng` is the
 * run's (seeded from the run seed and the bout), never the gameplay stream.
 */
export function rollPouch(rng: () => number): ConsumableStack {
    return { item: rollConsumable(rng), count: C.pouchCount };
}

/** Kecleon's stacks (§4.1 S2): `stallTokens` different tokens, seeds by twos and orbs singly. */
export function rollStallStacks(rng: () => number): ConsumableStack[] {
    const taken = new Set<ConsumableId>();
    const out: ConsumableStack[] = [];
    for (let i = 0; i < C.stallTokens; i++) {
        const item = rollConsumable(rng, taken);
        taken.add(item);
        out.push({ item, count: C.stackCount[COLOSSEUM_CONSUMABLES[item].family] });
    }
    return out;
}

// ─── The run's pouch (§4.3 S5, S6) ─────────────────────────────────────────

/** A stall stack's price in Poké, from the purse (§4.4). */
export function stackPrice(item: ConsumableId): number {
    return C.stallStackPrices[COLOSSEUM_CONSUMABLES[item].family];
}

/** Tokens of `item` in the pouch. */
export function pouchCount(pouch: readonly ConsumableStack[] | undefined, item: ConsumableId): number {
    return pouch?.find(s => s.item === item)?.count ?? 0;
}

/** Tokens left in the pouch, every kind. */
export function pouchTotal(pouch: readonly ConsumableStack[] | undefined): number {
    return (pouch ?? []).reduce((n, s) => n + s.count, 0);
}

/**
 * The pouch with `stack` in it: onto the stack of the same token, else a
 * new stack, and with every slot taken, in place of stack `replace`. Null
 * when it cannot go in (a full pouch and no slot named).
 */
export function addToPouch(
    pouch: readonly ConsumableStack[] | undefined,
    stack: ConsumableStack,
    replace?: number,
): ConsumableStack[] | null {
    const now = [...(pouch ?? [])];
    const same = now.findIndex(s => s.item === stack.item);
    if (same >= 0) {
        now[same] = { item: stack.item, count: now[same]!.count + stack.count };
        return now;
    }
    if (now.length < C.pouchSlots) return replace === undefined ? [...now, { ...stack }] : null;
    if (replace === undefined || !Number.isInteger(replace) || replace < 0 || replace >= now.length) return null;
    now[replace] = { ...stack };
    return now;
}

/** Does `stack` need a slot swapped out to go in (a full pouch without that token)? */
export function pouchNeedsSwap(pouch: readonly ConsumableStack[] | undefined, item: ConsumableId): boolean {
    return (pouch?.length ?? 0) >= C.pouchSlots && pouchCount(pouch, item) === 0;
}

/** The pouch less one `item` (an emptied stack leaves it). Null when there is none to take. */
export function takeFromPouch(pouch: readonly ConsumableStack[] | undefined, item: ConsumableId): ConsumableStack[] | null {
    const i = (pouch ?? []).findIndex(s => s.item === item && s.count > 0);
    if (i < 0) return null;
    const now = [...pouch!];
    const left = now[i]!.count - 1;
    if (left > 0) now[i] = { item, count: left };
    else now.splice(i, 1);
    return now;
}

// ─── Parse (the receipt reads these fail-closed) ───────────────────────────

/** No stack grows past this: every pouch and stall stack a run can win, and more. */
const STACK_MAX = 99;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNat = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;

/** A saved pouch: at most `pouchSlots` stacks, each a known token, distinct, with 1 or more in it. */
export function isPouch(v: unknown): v is ConsumableStack[] {
    if (!Array.isArray(v) || v.length > C.pouchSlots) return false;
    const seen = new Set<string>();
    for (const s of v) {
        if (!isObj(s) || !isConsumableId(s['item']) || !isNat(s['count']) || s['count'] < 1 || s['count'] > STACK_MAX) return false;
        if (seen.has(s['item'])) return false;
        seen.add(s['item']);
    }
    return true;
}

/** The fighter-id shape a seed is aimed at (`r0`..`b29`). */
const FIGHTER_ID = /^[rb]\d{1,2}$/;

/**
 * One saved use, read fail-closed (§4.3 S6): a known token, a target of the
 * right kind (a fighter of the side the token reaches when the army, Red,
 * uses it, or a whole tile inside a `pit.w` × `pit.h` pit), and a turn no
 * later than `maxTurn`.
 */
export function isUse(v: unknown, pit: { w: number; h: number }, maxTurn: number): v is ConsumableUse {
    if (!isObj(v) || !isNat(v['turn']) || v['turn'] > maxTurn || !isConsumableId(v['item'])) return false;
    const def = COLOSSEUM_CONSUMABLES[v['item']];
    const target = v['target'];
    if (typeof target === 'string') {
        // The army is Red: a foe's token goes on Blue, an ally's on Red.
        return def.area === 'one' && FIGHTER_ID.test(target) && target[0] === (def.aim === 'foe' ? 'b' : 'r');
    }
    return (
        def.area === 'square' &&
        isObj(target) &&
        Object.keys(target).length === 2 &&
        isNat(target['x']) &&
        isNat(target['y']) &&
        target['x'] < pit.w &&
        target['y'] < pit.h
    );
}
