import { BALANCE } from '../../../shared/config/balance.config';
import type { DungeonEntity } from '../../dungeon/lib/turn-system/entity-types';
import { addCombatBonus } from '../../dungeon/lib/turn-system/entity-stats-factory';
import type { KitAffix, KitAffixKind, KitEffect, KitEffectKind, KitPiece, KitRarity } from './colosseum-types';

/**
 * The kit (doc 64 §4.2): three slots of pieces that change the fight.
 *
 * Owner, 2026-10-27: "All of it are just number adjustments, slight less
 * than 1% … we should at least err more on the side of fun here." So the
 * kit is a catalogue of TEMPLATES (`KIT_TEMPLATES`) in four rarities:
 *
 * - common: a plain stat piece worth noticing (Muscle Band, +6–10% Attack);
 * - uncommon: bigger stat pieces, and real held items (Choice Band, Focus
 *   Sash, Lum Berry, Quick Claw) and move tutors;
 * - rare: the game changers (a Reviver Seed, a reinforcement, an evolution,
 *   a type change, the weather at the bell) and the biggest stat pieces;
 * - legendary (Spoils only): Sacred Ash, the Rescue Team, the Soul Dew, the
 *   Wishing Star.
 *
 * Nothing prices a piece (doc 64 v2 §4.2): the kit equips onto the army,
 * and a strong kit is simply strong. The economy stays sane because a run
 * ends, its payout has a fixed ceiling, and the day has a cap (§5.3).
 *
 * Rolls take an explicit `rng`, never the gameplay stream: a Spoils draw is
 * the RUN's (seeded from the run), not a bout's.
 */

const C = BALANCE.colosseum;

type Roll = readonly [number, number];
type RollTable = Readonly<Partial<Record<KitRarity, Roll>>>;

/**
 * One kind of piece. `affix` templates roll a number from `rolls`; effect
 * templates are fixed by their rarity. `param` names what else is rolled
 * (a type, a move).
 */
export interface KitTemplate {
    id: string;
    rarities: readonly KitRarity[];
    /** A plain stat piece (weight 1) or a named effect (`effectTemplateWeight`). */
    plain: boolean;
    /** The affix kind a plain piece rolls, and its value table. */
    affix?: { kind: KitAffixKind; rolls: RollTable; step: number };
    param?: 'type' | 'move';
    /** The piece's effects and fixed affixes at `rarity`. */
    build?: (rarity: KitRarity, param?: string) => { affixes?: KitAffix[]; effects?: KitEffect[] };
    /** Effects that do nothing twice: a second copy in the kit is offered no more. */
    unique?: boolean;
    /**
     * `false` for a template the Spoils and the stall never draw. Its pieces
     * still read back (`makePiece`), so a kit that already holds one keeps it.
     */
    offered?: false;
}

const R = C.pieceRolls;

/** The types a type piece may name: the 17 that species carry often. */
export const KIT_TYPES: readonly string[] = [
    'Normal', 'Fire', 'Water', 'Grass', 'Electric', 'Ice', 'Fighting', 'Poison',
    'Ground', 'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel', 'Fairy',
];

const plain = (id: string, kind: KitAffixKind, rolls: RollTable, step = 1): KitTemplate => ({
    id,
    rarities: ['common', 'uncommon', 'rare'],
    plain: true,
    affix: { kind, rolls, step },
    ...(kind === 'typePct' ? { param: 'type' as const } : {}),
});

const effect = (
    id: string,
    rarities: readonly KitRarity[],
    build: NonNullable<KitTemplate['build']>,
    extra: Partial<KitTemplate> = {},
): KitTemplate => ({ id, rarities, plain: false, build, unique: true, ...extra });

export const KIT_TEMPLATES: readonly KitTemplate[] = [
    // ─── Plain pieces: every rarity but legendary ───
    plain('muscleBand', 'atkPct', R.stat),
    plain('wiseGlasses', 'spAtkPct', R.stat),
    plain('defenseScarf', 'defPct', R.stat),
    plain('zincBand', 'spDefPct', R.stat),
    plain('oranCharm', 'hpPct', R.hp),
    plain('leftovers', 'regenPct', R.regen, 0.1),
    plain('typeBoost', 'typePct', R.type),
    plain('rallyFlag', 'swarmPct', R.swarm, 0.1),
    // Never offered (doc 64 §9.4, #6467): an army bout is N v N, so no side
    // is ever outnumbered two to one and the belt never applied. Kept so a
    // kit that already holds one still reads back.
    { ...plain('giantsBelt', 'titanPct', R.titan), offered: false },
    // ─── Held items (uncommon) ───
    effect('choiceBand', ['uncommon'], () => ({ effects: [{ kind: 'choice', stat: 'atk', pct: C.choicePct }] })),
    effect('choiceSpecs', ['uncommon'], () => ({ effects: [{ kind: 'choice', stat: 'spAtk', pct: C.choicePct }] })),
    effect('focusSash', ['uncommon'], () => ({ effects: [{ kind: 'sash' }] })),
    effect('lumBerry', ['uncommon'], () => ({ effects: [{ kind: 'immune' }] })),
    effect('quickClaw', ['uncommon'], () => ({ effects: [{ kind: 'firstStrike' }] })),
    effect('tm', ['uncommon'], (_r, move) => ({ effects: [{ kind: 'tutor', move: move ?? C.tutorMoves[0]! }] }), {
        param: 'move',
    }),
    // ─── Game changers (rare) ───
    effect('reviverSeed', ['rare'], () => ({ effects: [{ kind: 'revive', share: C.reviveShare, hpPct: C.reviveHpPct }] })),
    effect('callForBackup', ['rare'], () => ({ effects: [{ kind: 'reinforce', count: C.reinforceRare }] }), { unique: false }),
    effect('linkCable', ['rare'], () => ({ effects: [{ kind: 'evolve' }] })),
    effect('teraShard', ['rare'], () => ({ effects: [{ kind: 'tera' }] })),
    effect('heatRock', ['rare'], () => ({ effects: [{ kind: 'weather', weather: 'sunny' }] })),
    effect('dampRock', ['rare'], () => ({ effects: [{ kind: 'weather', weather: 'rain' }] })),
    // ─── Legendary (Spoils only) ───
    effect('sacredAsh', ['legendary'], () => ({ effects: [{ kind: 'revive', share: 1, hpPct: C.sacredAshHpPct }] })),
    effect('rescueTeam', ['legendary'], () => ({ effects: [{ kind: 'reinforce', count: C.reinforceLegendary }] }), { unique: false }),
    effect(
        'soulDew',
        ['legendary'],
        () => ({
            affixes: (['atkPct', 'spAtkPct', 'defPct', 'spDefPct'] as const).map(kind => ({ kind, value: C.soulDewPct })),
        }),
        { unique: false },
    ),
    effect('wishingStar', ['legendary'], () => ({ effects: [{ kind: 'sash' }, { kind: 'immune' }, { kind: 'firstStrike' }] })),
];

const BY_ID = new Map(KIT_TEMPLATES.map(t => [t.id, t]));

/** The templates the Spoils and the stall draw from. */
export const OFFERED_KIT_TEMPLATES: readonly KitTemplate[] = KIT_TEMPLATES.filter(t => t.offered !== false);

export function kitTemplate(id: string | undefined): KitTemplate | undefined {
    return id ? BY_ID.get(id) : undefined;
}

/** The item a type piece is named after, per type (PMD's type-boosting held items). */
export const KIT_TYPE_ITEMS: Readonly<Record<string, string>> = {
    Normal: 'silkScarf', Fire: 'charcoal', Water: 'mysticWater', Grass: 'miracleSeed', Electric: 'magnet',
    Ice: 'neverMeltIce', Fighting: 'blackBelt', Poison: 'poisonBarb', Ground: 'softSand', Flying: 'sharpBeak',
    Psychic: 'twistedSpoon', Bug: 'silverPowder', Rock: 'hardStone', Ghost: 'spellTag', Dragon: 'dragonFang',
    Dark: 'blackGlasses', Steel: 'metalCoat', Fairy: 'pixiePlate',
};

const RARITIES: readonly KitRarity[] = ['common', 'uncommon', 'rare', 'legendary'];

function weighted<T extends string>(rng: () => number, weights: Readonly<Record<T, number>>, keys: readonly T[]): T {
    const total = keys.reduce((sum, key) => sum + weights[key], 0);
    let roll = rng() * total;
    for (const key of keys) {
        roll -= weights[key];
        if (roll < 0) return key;
    }
    return keys[keys.length - 1]!;
}

/** A value in `[lo, hi]` on a `step` grid, uniform. */
function rollIn(rng: () => number, [lo, hi]: Roll, step: number): number {
    const steps = Math.round((hi - lo) / step);
    return Math.round((lo + Math.floor(rng() * (steps + 1)) * step) * 100) / 100;
}

/**
 * Build a piece from its template and roll. The receipt stores only
 * `template`, `rarity`, the plain value and the param, and re-derives the
 * rest here on read, so a saved piece can never claim an effect its
 * template does not have.
 */
export function makePiece(
    id: string,
    templateId: string,
    rarity: KitRarity,
    roll: { value?: number; param?: string } = {},
): KitPiece | null {
    const t = BY_ID.get(templateId);
    if (!t || !t.rarities.includes(rarity)) return null;
    const affixes: KitAffix[] = [];
    let effects: KitEffect[] | undefined;
    const params: Record<string, string | number> = {};
    let name = `story.colosseum.piece.${t.id}.name`;
    let icon = `kit-${t.id}`;
    if (t.affix) {
        const range = t.affix.rolls[rarity];
        if (!range || roll.value === undefined || !Number.isFinite(roll.value)) return null;
        const value = Math.round(Math.min(range[1], Math.max(range[0], roll.value)) * 100) / 100;
        const affix: KitAffix = { kind: t.affix.kind, value };
        params['value'] = value;
        if (t.affix.kind === 'typePct') {
            if (!roll.param || !KIT_TYPES.includes(roll.param)) return null;
            affix.type = roll.param;
            params['type'] = roll.param;
            name = `story.colosseum.piece.typeBoost.items.${KIT_TYPE_ITEMS[roll.param]}`;
            icon = `kit-type-${roll.param.toLowerCase()}`;
        }
        if (t.affix.kind === 'swarmPct') params['from'] = C.swarmFrom;
        if (t.affix.kind === 'titanPct') params['ratio'] = Math.round(1 / C.titanShare);
        affixes.push(affix);
    }
    if (t.build) {
        if (t.param === 'move' && (!roll.param || !(C.tutorMoves as readonly string[]).includes(roll.param))) return null;
        const built = t.build(rarity, roll.param);
        affixes.push(...(built.affixes ?? []));
        effects = built.effects;
        for (const e of effects ?? []) {
            if (e.kind === 'choice') params['pct'] = e.pct;
            if (e.kind === 'tutor') params['move'] = e.move;
            if (e.kind === 'revive') {
                params['hpPct'] = e.hpPct;
                params['sharePct'] = Math.round(e.share * 100);
            }
            if (e.kind === 'reinforce') {
                params['count'] = e.count;
                // The side cap the text names (#7349): a full side gets none.
                params['cap'] = C.teamCap;
            }
        }
        if (t.id === 'soulDew') params['pct'] = C.soulDewPct;
    }
    const piece: KitPiece = {
        id,
        rarity,
        template: t.id,
        affixes,
        name,
        text: `story.colosseum.piece.${t.id}.text`,
        params,
        icon,
    };
    if (effects?.length) piece.effects = effects;
    return piece;
}

/**
 * What makes two pieces "the same piece" in one offer: the template and
 * what it names (a type, a move). Two Muscle Bands of different sizes are
 * the same piece for this purpose.
 */
export function pieceSignature(p: Pick<KitPiece, 'template' | 'affixes' | 'effects'>): string {
    const type = p.affixes.find(a => a.type)?.type ?? '';
    const move = p.effects?.find(e => e.kind === 'tutor');
    return `${p.template ?? p.affixes.map(a => a.kind).join('+')}|${type}|${move && move.kind === 'tutor' ? move.move : ''}`;
}

/** Signatures a kit already holds that a second copy would add nothing to. */
export function uniqueSignatures(kit: readonly KitPiece[]): Set<string> {
    const out = new Set<string>();
    for (const p of kit) if (kitTemplate(p.template)?.unique) out.add(pieceSignature(p));
    return out;
}

export interface RollOptions {
    rarity?: KitRarity;
    /** Rarity weights (the Spoils' by default; the stall has its own). */
    weights?: Readonly<Record<KitRarity, number>>;
    /** Signatures the piece must not have (the rest of its offer, the kit's unique pieces). */
    exclude?: ReadonlySet<string>;
}

/** Rejection draws before a piece may repeat an excluded one (never, in practice). */
const DISTINCT_TRIES = 40;

/**
 * Roll one piece: a rarity, a template of that rarity (plain pieces weigh 1,
 * effects `effectTemplateWeight`), then its number or its param. A piece
 * whose signature is in `exclude` is redrawn, so an offer never shows the
 * same piece twice (owner, 2026-10-27: "Max HP +0.9% when outnumbered"
 * twice in one Spoils).
 */
export function rollKitPiece(rng: () => number, id: string, opts: RollOptions | KitRarity = {}): KitPiece {
    const o: RollOptions = typeof opts === 'string' ? { rarity: opts } : opts;
    let last: KitPiece | null = null;
    for (let tries = 0; tries < DISTINCT_TRIES; tries++) {
        const rarity = o.rarity ?? weighted(rng, o.weights ?? C.pieceRarityWeights, RARITIES);
        const pool = OFFERED_KIT_TEMPLATES.filter(t => t.rarities.includes(rarity));
        const weights = Object.fromEntries(pool.map(t => [t.id, t.plain ? 1 : C.effectTemplateWeight])) as Record<string, number>;
        const t = BY_ID.get(weighted(rng, weights, pool.map(p => p.id)))!;
        const roll: { value?: number; param?: string } = {};
        if (t.affix) roll.value = rollIn(rng, t.affix.rolls[rarity]!, t.affix.step);
        if (t.param === 'type') roll.param = KIT_TYPES[Math.floor(rng() * KIT_TYPES.length)]!;
        if (t.param === 'move') roll.param = C.tutorMoves[Math.floor(rng() * C.tutorMoves.length)]!;
        last = makePiece(id, t.id, rarity, roll)!;
        if (!o.exclude?.has(pieceSignature(last))) return last;
    }
    return last!;
}

/**
 * Roll `n` pieces, all distinct from each other and from `exclude`.
 */
export function rollOffer(
    rng: () => number,
    n: number,
    idOf: (i: number) => string,
    opts: Omit<RollOptions, 'rarity'> = {},
): KitPiece[] {
    const taken = new Set(opts.exclude ?? []);
    const out: KitPiece[] = [];
    for (let i = 0; i < n; i++) {
        const piece = rollKitPiece(rng, idOf(i), { ...opts, exclude: taken });
        taken.add(pieceSignature(piece));
        out.push(piece);
    }
    return out;
}

/** Every effect a side's kit carries, in piece order. */
export function kitEffects(pieces: readonly KitPiece[] | undefined): KitEffect[] {
    return (pieces ?? []).flatMap(p => p.effects ?? []);
}

/** What a side's kit adds up to, after the caps — the thing the fighters get. */
export interface KitTotals {
    atkPct: number;
    spAtkPct: number;
    defPct: number;
    spDefPct: number;
    hpPct: number;
    regenPct: number;
    /** Per type: atk and spAtk percent for fighters carrying it. */
    typePct: Record<string, number>;
}

/**
 * Fold a side's pieces into capped totals. Swarm and titan are conditional
 * and resolve here against the opening head counts, into plain atk/spAtk and
 * hp percentages, and a Choice item's boost joins its stat, so the fighters
 * only ever see stats.
 */
export function kitTotals(
    pieces: readonly KitPiece[] | undefined,
    ownBodies: number,
    otherBodies: number,
): KitTotals {
    const totals: KitTotals = {
        atkPct: 0, spAtkPct: 0, defPct: 0, spDefPct: 0, hpPct: 0, regenPct: 0, typePct: {},
    };
    for (const piece of pieces ?? []) {
        for (const affix of piece.affixes) {
            switch (affix.kind) {
                case 'swarmPct': {
                    const extra = Math.max(0, ownBodies - C.swarmFrom) * affix.value;
                    totals.atkPct += extra;
                    totals.spAtkPct += extra;
                    break;
                }
                case 'titanPct':
                    if (ownBodies <= otherBodies * C.titanShare) totals.hpPct += affix.value;
                    break;
                case 'typePct':
                    if (affix.type) totals.typePct[affix.type] = (totals.typePct[affix.type] ?? 0) + affix.value;
                    break;
                default:
                    totals[affix.kind] += affix.value;
            }
        }
        for (const e of piece.effects ?? []) {
            if (e.kind === 'choice') totals[e.stat === 'atk' ? 'atkPct' : 'spAtkPct'] += e.pct;
        }
    }
    const cap = (n: number) => Math.min(C.kitStatCapPct, Math.round(n * 100) / 100);
    totals.atkPct = cap(totals.atkPct);
    totals.spAtkPct = cap(totals.spAtkPct);
    totals.defPct = cap(totals.defPct);
    totals.spDefPct = cap(totals.spDefPct);
    totals.hpPct = cap(totals.hpPct);
    totals.regenPct = Math.min(C.kitRegenCapPct, Math.round(totals.regenPct * 100) / 100);
    for (const type of Object.keys(totals.typePct)) totals.typePct[type] = cap(totals.typePct[type]!);
    return totals;
}

/**
 * Round `x` to a whole number up or down with the odds of its fraction, so
 * the expected value is exactly `x`; with no `rng`, to the nearest.
 */
function wholeOf(x: number, rng?: () => number): number {
    if (!rng) return Math.round(x);
    const floor = Math.floor(x);
    return floor + (rng() < x - floor ? 1 : 0);
}

/**
 * Put a side's totals onto one fighter: percentages become flat raises of
 * the four battle stats the damage calc reads (each recorded in
 * `combatBonuses` too, as a vitamin is), and max HP grows in place. Every
 * percentage is of the stat before the kit.
 * Before 2026-12-07 the raise went into `combatBonuses` alone, which the calc
 * then folded in as a ratio over its own species stats.
 * A type piece stacks with the plain one, under the same per-stat cap.
 *
 * Stats are whole numbers, so with `rng` (the sim's kit stream) each bonus
 * rounds up with the odds of its fraction: across a side the kit is worth
 * what it says.
 */
export function applyKitToFighter(fighter: DungeonEntity, totals: KitTotals, rng?: () => number): void {
    const stats = fighter.stats;
    const typeBonus = Math.max(
        0,
        ...stats.types.map(type => totals.typePct[type] ?? 0),
    );
    const atk = Math.min(C.kitStatCapPct, totals.atkPct + typeBonus);
    const spAtk = Math.min(C.kitStatCapPct, totals.spAtkPct + typeBonus);
    // Worked out first, in this order, so the rng draws are the ones the
    // kit always drew.
    const raises = {
        atk: wholeOf((stats.atk * atk) / 100, rng),
        spAtk: wholeOf((stats.spAtk * spAtk) / 100, rng),
        def: wholeOf((stats.def * totals.defPct) / 100, rng),
        spDef: wholeOf((stats.spDef * totals.spDefPct) / 100, rng),
    };
    for (const key of ['atk', 'spAtk', 'def', 'spDef'] as const) {
        stats[key] += raises[key];
        addCombatBonus(stats, key, raises[key]);
    }
    const extraHp = Math.min(
        wholeOf((stats.maxHp * totals.hpPct) / 100, rng),
        BALANCE.boostLimits.maxHp - stats.maxHp,
    );
    if (extraHp > 0) {
        stats.maxHp += extraHp;
        stats.hp += extraHp;
    }
}

/** The kit effects the sim logs a `kit` event for (`ColosseumEvent`), for the HUD's label. */
export const KIT_EVENT_EFFECTS = ['sash', 'revive', 'reinforce'] as const satisfies readonly KitEffectKind[];

/** The HUD line for a `kit` event: `{{who}}` is the fighter's name. */
export function kitEventKey(effect: (typeof KIT_EVENT_EFFECTS)[number]): string {
    return `story.colosseum.kitEvent.${effect}`;
}
