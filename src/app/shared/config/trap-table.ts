/**
 * The trap table (design doc 30 §1.2) — one row per trap, and the ONE place
 * that knows a trap's identity, its sprite, who it can catch, and how often a
 * floor lays it.
 *
 * Everything downstream is derived from this table and must stay derived:
 *  - `dungeon-object-types.ts` builds the `trap_*` object configs from it,
 *  - the dungeon scene queues its textures from `TRAP_TEXTURE_LOADS` (it used
 *    to hand-list five literal names, which is how the floor could hold a
 *    trap the scene had no sprite for),
 *  - `dungeon-state.ts` picks a tile's identity out of `trapPoolFor(dl)`,
 *  - `trap-effect-handler.ts` switches on `TrapType`.
 *
 * Tuning numbers (damage, counts, band thresholds) live in `balance.config.ts`
 * as always — this file holds identity and weights, not magnitudes.
 */

/** Every trap (and floor tile) a dungeon can lay. */
export enum TrapType {
    Warp = 'Warp',
    Spin = 'Spin',
    Poison = 'Poison',
    Trip = 'Trip',
    Mud = 'Mud',
    Grimy = 'Grimy',
    Summon = 'Summon',
    Pitfall = 'Pitfall',
    Gust = 'Gust',
    Slumber = 'Slumber',
    Slow = 'Slow',
    Seal = 'Seal',
    SelfDestruct = 'Self-Destruct',
    Explosion = 'Explosion',
    PpZero = 'PP-Zero',
    Chestnut = 'Chestnut',
    Pokemon = 'Pokémon',
    Random = 'Random',
    Sticky = 'Sticky',
    Trigger = 'Trigger',
    Grudge = 'Grudge',
    /** Not a trap: a permanent, always-visible tile (see `kind`). */
    WonderTile = 'Wonder Tile',
}

/** Difficulty bands for spawn weighting (doc 02 — DL is the difficulty axis). */
export type TrapBand = 'early' | 'mid' | 'late';

export interface TrapSheet {
    frameWidth: number;
    frameHeight: number;
    frameCount: number;
    /** ms per frame. */
    frameTime: number;
}

export interface TrapDef {
    type: TrapType;
    /**
     * How the log names it. The line reads "Oh no! It's a Slumber Trap!", so
     * this is the bare name — the word "Trap" is added by the caller, and
     * `kind: 'tile'` rows are announced without it.
     */
    label: string;
    /** `objects/<texture>.png` on the CDN; also the Phaser texture key. */
    texture: string;
    /** Present when the texture is a strip rather than a single square. */
    sheet?: TrapSheet;
    /**
     * A trap is armed, hidden and (once seen) inert; a tile is permanent
     * scenery that fires every time it is stepped on and is drawn from the
     * moment the floor is built.
     */
    kind: 'trap' | 'tile';
    /**
     * Can springing it carry the stepper off its tile (Warp, Gust, and
     * Random, which may fire either)? Such a trap on the only way to the
     * stairs locks the player out of them, so the floor generator moves it
     * off that way (`clearWayOut`, floor-reachability.ts). A trap that only
     * hurts, slows, puts to sleep or drops the stepper a floor leaves them
     * free to step on toward the stairs, so it may stay there.
     */
    displaces: boolean;
    /**
     * Works by contact with the floor, so anything airborne (Flying type or
     * Levitate) floats straight over it — the EoS exception. Gas, falling
     * and summoning traps are NOT ground traps: they catch everyone.
     */
    ground: boolean;
    /** Spawn weight per difficulty band; 0 = that band never lays it. */
    weight: Record<TrapBand, number>;
}

/**
 * Weights are relative within a band (they are expanded into a pool array,
 * so only their ratios matter). The shape of the curve: early floors lay
 * nuisances, late floors lay the traps that can end a run.
 */
export const TRAP_TABLE: Record<TrapType, TrapDef> = {
    [TrapType.Warp]: {
        type: TrapType.Warp,
        label: 'Warp',
        texture: 'Trap_Warp.None',
        kind: 'trap',
        displaces: true,
        ground: false,
        weight: { early: 10, mid: 8, late: 6 },
    },
    [TrapType.Spin]: {
        type: TrapType.Spin,
        label: 'Spin',
        texture: 'Trap_Spin.None',
        kind: 'trap',
        displaces: false,
        ground: false,
        weight: { early: 10, mid: 8, late: 6 },
    },
    [TrapType.Poison]: {
        type: TrapType.Poison,
        label: 'Poison',
        texture: 'Trap_Poison.None',
        kind: 'trap',
        displaces: false,
        ground: false,
        weight: { early: 10, mid: 9, late: 7 },
    },
    [TrapType.Trip]: {
        type: TrapType.Trip,
        label: 'Trip',
        texture: 'Trap_Trip.None',
        kind: 'trap',
        displaces: false,
        ground: true,
        weight: { early: 12, mid: 9, late: 6 },
    },
    [TrapType.Mud]: {
        type: TrapType.Mud,
        label: 'Mud',
        texture: 'Trap_Mud.None',
        kind: 'trap',
        displaces: false,
        ground: true,
        weight: { early: 10, mid: 9, late: 7 },
    },
    [TrapType.Grimy]: {
        type: TrapType.Grimy,
        label: 'Grimy',
        texture: 'Trap_Grimy.None',
        kind: 'trap',
        displaces: false,
        ground: false,
        weight: { early: 8, mid: 8, late: 6 },
    },
    [TrapType.Summon]: {
        type: TrapType.Summon,
        label: 'Summon',
        texture: 'Trap_Summon.None',
        kind: 'trap',
        displaces: false,
        ground: false,
        weight: { early: 3, mid: 6, late: 9 },
    },
    [TrapType.Pitfall]: {
        type: TrapType.Pitfall,
        label: 'Pitfall',
        texture: 'Trap_Pitfall.None',
        kind: 'trap',
        displaces: false,
        ground: true,
        weight: { early: 4, mid: 6, late: 7 },
    },
    [TrapType.Gust]: {
        type: TrapType.Gust,
        label: 'Gust',
        texture: 'Trap_Gust.None',
        kind: 'trap',
        displaces: true,
        ground: false,
        weight: { early: 6, mid: 6, late: 5 },
    },
    [TrapType.Slumber]: {
        type: TrapType.Slumber,
        label: 'Slumber',
        texture: 'Trap_Slumber.None',
        kind: 'trap',
        displaces: false,
        ground: false,
        weight: { early: 4, mid: 7, late: 8 },
    },
    [TrapType.Slow]: {
        type: TrapType.Slow,
        label: 'Slow',
        texture: 'Trap_Slow.None',
        kind: 'trap',
        displaces: false,
        ground: false,
        weight: { early: 5, mid: 7, late: 7 },
    },
    [TrapType.Seal]: {
        type: TrapType.Seal,
        label: 'Seal',
        texture: 'Trap_Seal.None',
        kind: 'trap',
        displaces: false,
        ground: false,
        weight: { early: 3, mid: 6, late: 8 },
    },
    [TrapType.SelfDestruct]: {
        type: TrapType.SelfDestruct,
        label: 'Self-Destruct',
        texture: 'Trap_Self_Destruct.None',
        kind: 'trap',
        displaces: false,
        ground: true,
        weight: { early: 2, mid: 5, late: 8 },
    },
    [TrapType.Explosion]: {
        type: TrapType.Explosion,
        label: 'Explosion',
        texture: 'Trap_Explosion.None',
        kind: 'trap',
        displaces: false,
        ground: true,
        weight: { early: 0, mid: 3, late: 7 },
    },
    [TrapType.PpZero]: {
        type: TrapType.PpZero,
        label: 'PP-Zero',
        texture: 'Trap_PP_Zero.None',
        kind: 'trap',
        displaces: false,
        ground: false,
        weight: { early: 2, mid: 5, late: 7 },
    },
    [TrapType.Chestnut]: {
        type: TrapType.Chestnut,
        label: 'Chestnut',
        texture: 'Trap_Chestnut.None',
        kind: 'trap',
        displaces: false,
        ground: false,
        weight: { early: 6, mid: 6, late: 5 },
    },
    [TrapType.Pokemon]: {
        type: TrapType.Pokemon,
        label: 'Pokémon',
        texture: 'Trap_Pokemon.None',
        kind: 'trap',
        displaces: false,
        ground: false,
        weight: { early: 2, mid: 4, late: 7 },
    },
    [TrapType.Random]: {
        type: TrapType.Random,
        label: 'Random',
        texture: 'Trap_Random.None',
        kind: 'trap',
        displaces: true,
        ground: false,
        weight: { early: 3, mid: 5, late: 6 },
    },
    [TrapType.Sticky]: {
        type: TrapType.Sticky,
        label: 'Sticky',
        texture: 'Trap_Sticky.None',
        kind: 'trap',
        displaces: false,
        ground: true,
        weight: { early: 5, mid: 6, late: 6 },
    },
    [TrapType.Trigger]: {
        type: TrapType.Trigger,
        label: 'Trigger',
        // The dump has no Trap_Trigger: this is the signal tile, which is
        // exactly what the trap is (it rings the floor rather than doing
        // anything itself). 192×24 = eight 24² frames.
        texture: 'Tile_Signal.None',
        sheet: { frameWidth: 24, frameHeight: 24, frameCount: 8, frameTime: 120 },
        kind: 'trap',
        displaces: false,
        ground: true,
        weight: { early: 1, mid: 3, late: 5 },
    },
    [TrapType.Grudge]: {
        type: TrapType.Grudge,
        label: 'Grudge',
        // The dump does ship a Trap_Grudge — this row was never blocked on
        // art, only on somewhere to keep the flag (doc 30 §1.2).
        texture: 'Trap_Grudge.None',
        kind: 'trap',
        displaces: false,
        // A spite laid on the floor's occupants, not a plate underfoot:
        // a floater is cursed along with everyone else.
        ground: false,
        // The nastiest thing a trap can do to a strong party is make every
        // kill cost a move, so it belongs on the deep-floor end of the curve.
        weight: { early: 1, mid: 4, late: 7 },
    },
    [TrapType.WonderTile]: {
        type: TrapType.WonderTile,
        label: 'Wonder Tile',
        texture: 'Tile_Wonder.None',
        kind: 'tile',
        displaces: false,
        // A tile underfoot, but a boon rather than a hazard: it catches
        // everyone, airborne included, because standing on it is the point.
        ground: false,
        weight: { early: 4, mid: 4, late: 4 },
    },
};

export const TRAP_DEFS: readonly TrapDef[] = Object.values(TRAP_TABLE);

/** Row for a trap id, or undefined for an id no table row claims. */
export function trapDef(type: string): TrapDef | undefined {
    return TRAP_TABLE[type as TrapType];
}

/** "Slumber Trap" / "Wonder Tile" — how the log names what was stepped on. */
export function trapDisplayName(type: string): string {
    const def = trapDef(type);
    if (!def) return `${type} Trap`;
    return def.kind === 'tile' ? def.label : `${def.label} Trap`;
}

/** The OBJECT_CONFIGS key (and object-manager handle) for a trap's sprite. */
export function trapObjectKey(type: string): string {
    return `trap_${type.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
}

/**
 * Does a trap of this type block the way to the stairs if it is the only
 * way (`TrapDef.displaces`)? An id no row claims answers yes: an unknown
 * trap is treated as the dangerous kind.
 */
export function trapBlocksWayOut(type: string): boolean {
    return trapDef(type)?.displaces ?? true;
}

/**
 * Is a trap of this type something to keep off? Every `kind: 'trap'` row is;
 * a `kind: 'tile'` row (the Wonder Tile) is a boon, so a partner walks over
 * it. An id no row claims answers yes, as in `trapBlocksWayOut`.
 */
export function trapIsHazard(type: string): boolean {
    const def = trapDef(type);
    return !def || def.kind !== 'tile';
}

/** Tiles that are drawn from floor build, never hidden (Wonder Tile). */
export const ALWAYS_VISIBLE_TRAP_TYPES: readonly string[] = TRAP_DEFS.filter(
    d => d.kind === 'tile',
).map(d => d.type);

/**
 * Every texture the dungeon scene has to queue to be able to draw any trap
 * this table can lay — derived, so adding a row can never outrun the loader.
 */
export const TRAP_TEXTURE_LOADS: readonly { key: string; file: string; sheet?: TrapSheet }[] =
    TRAP_DEFS.map(def => ({
        key: def.texture,
        file: `objects/${def.texture}.png`,
        ...(def.sheet ? { sheet: def.sheet } : {}),
    }));

/**
 * Difficulty band for a dungeon level. The thresholds are BALANCE knobs
 * (`trapBandMidDl` / `trapBandLateDl`) — passed in rather than imported so
 * this table stays a pure data module.
 */
export function trapBandForDl(dl: number, midDl: number, lateDl: number): TrapBand {
    if (dl >= lateDl) return 'late';
    if (dl >= midDl) return 'mid';
    return 'early';
}

/**
 * The weighted pool a floor draws tile identities from.
 *
 * Returned as an EXPANDED array (each type repeated `weight` times) because
 * `DungeonStateManager.revealTrap` indexes it with a pure hash of
 * (salt, x, y) — authority bucket 1 (doc 10 §2.1), identical on every peer.
 * Weighting by repetition keeps that hash the only source of randomness.
 */
export function trapPoolForBand(band: TrapBand): string[] {
    const pool: string[] = [];
    for (const def of TRAP_DEFS) {
        for (let i = 0; i < def.weight[band]; i++) pool.push(def.type);
    }
    return pool;
}
