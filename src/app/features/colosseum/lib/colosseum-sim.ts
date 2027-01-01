import type { TypeName } from '@pkmn/data';
import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { DIRECTION_OFFSETS } from '../../../shared/lib/grid/grid-util';
import type { Direction8 } from '../../../shared/types/grid';
import { mixSeed, withGameplayRng } from '../../../shared/lib/util/rng';
import { CombatResolver, type CombatResult } from '../../dungeon/lib/turn-system/combat-resolver';
import { rollConfusedDirection } from '../../dungeon/lib/turn-system/confusion-roll';
import { EnemyAI } from '../../dungeon/lib/turn-system/enemy-ai';
import { EntityGrid } from '../../dungeon/lib/turn-system/entity-grid';
import { dropCharge, heldAim, takeChargedRelease } from '../../dungeon/lib/turn-system/held-aim';
import { createEntityStats } from '../../dungeon/lib/turn-system/entity-stats-factory';
import { noteStageRaises } from '../../dungeon/lib/turn-system/stats-rose';
import type { LogLine, LogParams } from '../../../shared/lib/log-line/log-line';
import type { DungeonEntity, EntityAction, TurnEngineContext } from '../../dungeon/lib/turn-system/entity-types';
import type { StatusType } from '../../../shared/types/status';
import type { GridPosition } from '../../../shared/types/grid';
import { getPMDMove } from '../../../shared/lib/pokemon-data';
import { PPTracker } from '../../dungeon/lib/turn-system/pp-tracker';
import { strikeUser } from '../../dungeon/lib/turn-system/strike-inputs';
import { isSoundMove } from '../../dungeon/lib/turn-system/move-support';
import {
    isAffliction,
    StatusEngine,
    disabledMove,
    encoredMove,
    firstMoveLock,
    isThroatChopped,
    tauntBlocksMove,
    terrifiedBlocksMove,
    repeatLockoutBlocksMove,
    tormentBlocksMove,
} from '../../dungeon/lib/turn-system/status-engine';
import {
    COLOSSEUM_CONSUMABLES,
    aimFits,
    isConsumableId,
    orbReach,
    useCapRefusal,
    useTurnOpen,
    type ConsumableEffect,
    type ConsumableRefusal,
} from './colosseum-consumables';
import { applyKitToFighter, kitEffects, kitTotals } from './colosseum-kit';
import { COLOSSEUM_RULES, type ColosseumRules } from './colosseum-rules';
import { kittedMatchup, teraTypeFor } from './colosseum-kit-effects';
import { otherSide } from './colosseum-types';
import type {
    ColosseumEvent,
    ColosseumFighterSpec,
    ColosseumHit,
    ColosseumItemEffect,
    ColosseumKits,
    ColosseumLooks,
    ColosseumMatchup,
    ColosseumReaction,
    ColosseumReactions,
    ColosseumResult,
    ColosseumSide,
    ConsumableId,
    ConsumableTarget,
    ConsumableUse,
    KitEffectKind,
} from './colosseum-types';

/**
 * The Colosseum's battle (doc 64 §3.2): a slim, pure, synchronous loop over
 * the SHIPPED combat parts — `CombatResolver`, `EnemyAI`, `StatusEngine`,
 * `PPTracker`, `EntityGrid` — with both sides run by the AI as equals
 * (`neutralSides`).
 *
 * It is deliberately not `TurnEngine`: that engine is built around one
 * leader against wild enemies, is coupled to Phaser and an ngrx store, and
 * tunes the enemy side down. Here there is no leader and no scene, a turn
 * is one synchronous `step()`, and the sim owns its random stream
 * (`withGameplayRng`), so a live floor's draws can never interleave with a
 * bout's.
 *
 * The round follows the engine's order: every fighter that acts decides
 * against the board with claimed tiles (the engine's `decideEnemyActions`),
 * movers step together, then strikes resolve one at a time in initiative
 * order (travel speed, then a per-turn seeded shuffle so neither side
 * always swings first), then the world phase ticks statuses and kit regen.
 */

const C = BALANCE.colosseum;
const STRUGGLE_DAMAGE = 1;
const NO_MESSAGE = (): void => undefined;

export interface ColosseumSimOptions {
    seed: number;
    /** The rules it is fought by: a sealed bout's own (`rulesOf`), else today's. */
    rules?: ColosseumRules;
    kits?: ColosseumKits;
    /** Collect the event log (the presenter wants it; a bulk estimate does not). */
    record?: boolean;
    /** Override the ladder's turn limit (specs). */
    turnLimit?: number;
    /**
     * Where each side's fighters stand at the start, by fighter index, in
     * pit tiles (the player's placement, doc 64 §3.6). A side left out, or a
     * formation `validFormation` refuses, stands in `spawnTiles`' default.
     */
    formation?: ColosseumFormation;
}

/** Placed tiles per side, fighter i at `tiles[i]`. */
export type ColosseumFormation = Partial<Record<ColosseumSide, readonly GridPosition[]>>;

/** A fighter's body: the dungeon's, plus the looks an own Pokémon is drawn in. No rule reads them. */
export interface ColosseumBody extends DungeonEntity {
    readonly looks?: ColosseumLooks;
}

interface Fighter {
    entity: ColosseumBody;
    side: ColosseumSide;
    regenPct: number;
    /**
     * Regen's fractional HP carried to the next turn. A whole-HP floor of 1
     * made any regen at all worth 1 HP a turn, about 3% of a small
     * fighter's max HP: the harness measured +10pp, and up to +49pp, for a
     * kit with a hundredth of a percent of it (doc 64 §4.2).
     */
    regenCarry: number;
    /** Focus Sash: the knock-out blow it still survives. */
    sash: boolean;
    /** Choice item: locked into the first move it uses. */
    choice: boolean;
    locked?: string;
    /** Revived once already (a revive never fires twice on one body). */
    revived?: true;
    /** A Reviver Seed it holds (doc 64 §4.3): gets up once at this % HP. */
    reviverSeed?: number;
}

/** What a side's kit does beyond numbers, resolved once at the bell. */
interface SideKit {
    immune: boolean;
    firstStrike: boolean;
    /** Revives left, and at what share of max HP. */
    revives: number;
    reviveHpPct: number;
}

/** The statuses a Lum Berry keeps off (the majors, and what leads to them). */
const LUM_STATUSES: ReadonlySet<StatusType> = new Set<StatusType>([
    'sleep', 'yawn', 'poison', 'badPoison', 'burn', 'paralysis', 'freeze', 'confusion',
]);

/** The turn limit for a bout of this head count (doc 25 §5.3's rule). */
export function colosseumTurnLimit(bodies: number): number {
    return bodies >= C.turnLimitLargeFromBodies ? C.turnLimitLarge : C.turnLimit;
}

/**
 * A side's front line: the column nearest the centre it may stand in. Red
 * always fights from the WEST gate and Blue from the east (owner,
 * 2026-10-26: a side stays on the side it lined up on), the two front lines
 * `BALANCE.colosseum.frontGap` tiles apart whatever the pit's width, so a
 * ranged side gets the same few turns of free fire in a 2v1 as in the
 * Finale. East is west mirrored about the centre line.
 */
export function frontColumn(pit: { w: number }, side: ColosseumSide): number {
    const west = Math.floor((pit.w - 1 - C.frontGap) / 2);
    return side === 'red' ? west : pit.w - 1 - west;
}

/**
 * The tiles a side may be placed on: its front line and up to
 * `formationDepth − 1` columns behind it, every row of the pit. The depth
 * limit is what stops a ranged team being parked out of reach.
 */
export function formationArea(pit: { w: number; h: number }, side: ColosseumSide): { x0: number; x1: number; y0: number; y1: number } {
    const front = frontColumn(pit, side);
    const back = side === 'red' ? front - (C.formationDepth - 1) : front + (C.formationDepth - 1);
    return { x0: Math.min(front, back), x1: Math.max(front, back), y0: 0, y1: pit.h - 1 };
}

/**
 * The default formation for one side: columns from the front line back,
 * each column centred on the pit's middle row (the phase-1 layout, moved up
 * to the front line). Fighter 0 stands front and top.
 */
export function spawnTiles(count: number, pit: { w: number; h: number }, side: ColosseumSide): GridPosition[] {
    const rows = Math.max(1, Math.min(count, pit.h - 2));
    const front = frontColumn(pit, side);
    const back = side === 'red' ? -1 : 1;
    const tiles: GridPosition[] = [];
    for (let i = 0; i < count; i++) {
        const col = Math.floor(i / rows);
        const inCol = Math.min(rows, count - col * rows);
        const row = i % rows;
        const top = Math.floor((pit.h - inCol) / 2);
        tiles.push({ x: front + back * col, y: top + row });
    }
    return tiles;
}

/** Is `tiles` a legal placement of `count` fighters for `side`? */
export function validFormation(
    tiles: readonly GridPosition[] | undefined,
    count: number,
    pit: { w: number; h: number },
    side: ColosseumSide,
): tiles is readonly GridPosition[] {
    if (!Array.isArray(tiles) || tiles.length !== count) return false;
    const area = formationArea(pit, side);
    const seen = new Set<string>();
    for (const t of tiles) {
        if (!t || !Number.isInteger(t.x) || !Number.isInteger(t.y)) return false;
        if (t.x < area.x0 || t.x > area.x1 || t.y < area.y0 || t.y > area.y1) return false;
        const key = `${t.x},${t.y}`;
        if (seen.has(key)) return false;
        seen.add(key);
    }
    return true;
}

/** The tiles a side starts on: its valid placement, else the default. */
export function startTiles(
    count: number,
    pit: { w: number; h: number },
    side: ColosseumSide,
    placed?: readonly GridPosition[],
): GridPosition[] {
    return validFormation(placed, count, pit, side) ? placed.map(t => ({ x: t.x, y: t.y })) : spawnTiles(count, pit, side);
}

/**
 * Free tiles for `count` reinforcements: the default line-up's next tiles
 * first, then any free tile of the formation area, front line first.
 */
export function reinforcementTiles(
    taken: readonly GridPosition[],
    count: number,
    pit: { w: number; h: number },
    side: ColosseumSide,
): GridPosition[] {
    const used = new Set(taken.map(t => `${t.x},${t.y}`));
    const out: GridPosition[] = [];
    const take = (t: GridPosition) => {
        const key = `${t.x},${t.y}`;
        if (out.length >= count || used.has(key)) return;
        used.add(key);
        out.push({ x: t.x, y: t.y });
    };
    spawnTiles(Math.min(taken.length + count, pit.h * C.formationDepth), pit, side).forEach(take);
    const area = formationArea(pit, side);
    const front = frontColumn(pit, side);
    const cols = Array.from({ length: area.x1 - area.x0 + 1 }, (_, i) => area.x0 + i).sort((a, b) => Math.abs(a - front) - Math.abs(b - front));
    for (const x of cols) for (let y = area.y0; y <= area.y1; y++) take({ x, y });
    return out;
}

function makeFighter(spec: ColosseumFighterSpec, side: ColosseumSide, index: number, pos: GridPosition): ColosseumBody {
    // A mega fights on its mega forme's stats and types (the dex entry,
    // "Charizard-Mega-X"); the sprite is the base species' mega coat.
    const stats = createEntityStats(spec.mega ? `${spec.species}-${spec.mega}` : spec.species, spec.level);
    return {
        id: `${side === 'red' ? 'r' : 'b'}${index}`,
        speciesName: spec.species,
        pokemonId: '0000',
        position: { ...pos },
        direction: side === 'red' ? 'right' : 'left',
        ...(spec.mega ? { megaForme: spec.mega } : {}),
        ...(spec.shiny ? { isShiny: true } : {}),
        ...(spec.looks ? { looks: spec.looks } : {}),
        stats,
        moves: [...spec.moves],
        heldItem: spec.heldItem ?? null,
        isPlayer: false,
        // Red is built as the "team" side and Blue as the "wild" side, which
        // is what makes `areHostile` split them; `neutralSides` is what keeps
        // that labelling from favouring either.
        isAlly: side === 'red',
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

/** FNV-1a over the board: the per-turn checkpoint lockstep compares (§6.1). */
function boardHash(fighters: readonly Fighter[], turn: number): number {
    let h = 2166136261 ^ turn;
    for (const { entity } of fighters) {
        h = Math.imul(h ^ Math.max(0, entity.stats.hp), 16777619);
        h = Math.imul(h ^ (entity.position.x * 64 + entity.position.y), 16777619);
    }
    return h >>> 0;
}

/** `mixSeed` salt for the kit's rounding stream. */
const KIT_STREAM = 0x6b17;
/** `mixSeed` salt for the seeds and orbs' stream (doc 64 §4.3 S7). */
const ITEM_STREAM = 0x17e5;

/**
 * Focus Sash over one strike: each holder's HP before the latest hit on it,
 * and the hits a sash held (the body and what that hit took).
 */
interface SashWatch {
    before: Map<string, number>;
    held: Map<CombatResult, { id: string; lost: number }>;
}

/**
 * A recorded strike's attacker, watched hit by hit (`ColosseumReaction`):
 * what it stood on as the current target's hit began, the ability a
 * reaction line named during it, and what each hit did, by its result.
 */
interface ReactionWatch {
    attacker: DungeonEntity;
    before: { hp: number; statuses: string[]; stages: Record<string, number> } | null;
    ability?: string;
    byResult: Map<CombatResult, ColosseumReaction>;
}

/** The resolver's lines for a defender's ability landing on the attacker. */
const REACTION_LINES = new Set([
    'dungeon.log.ability.hurt',
    'dungeon.log.ability.affected',
    'dungeon.log.ability.immobilized',
    'dungeon.log.ability.liquid-ooze',
]);

const stagesOf = (entity: DungeonEntity): Record<string, number> => ({ ...(entity.stats.statStages as unknown as Record<string, number>) });

/** A use accepted for a later turn, and the side that made it. */
interface QueuedUse {
    side: ColosseumSide;
    use: ConsumableUse;
    resolved?: true;
}

export class ColosseumSim {
    readonly matchup: ColosseumMatchup;
    private readonly fighters: Fighter[] = [];
    private readonly byId = new Map<string, Fighter>();
    private readonly grid = new EntityGrid();
    private readonly pp = new PPTracker();
    private readonly status: StatusEngine;
    private readonly stream: () => number;
    /** The board the shipped AI and resolver see (specs probe it directly). */
    readonly context: TurnEngineContext;
    private readonly record: boolean;
    private readonly turnLimit: number;
    private claimed: Set<string> | null = null;
    private turnNumber = 0;
    /**
     * Core Enforcer (doc 83 §3.11): the turn each fighter last used a move
     * or the regular attack on (`noteActed`), as the turn engine's record.
     */
    private readonly actedOnTurn = new Map<string, number>();
    /**
     * Alluring Voice and Burning Jealousy (doc 83 §3.11, #7114): the turn
     * each fighter's stats last rose, by id, as the dungeon's engine keeps it.
     */
    private readonly statsRoseOnTurn = new Map<string, number>();
    private strikeCount = 0;
    private log: ColosseumEvent[] = [];
    /** The turn's attacker reactions, beside `log` (never in it: the fingerprint hashes the log). */
    private reactionLog = new Map<number, Map<number, ColosseumReaction>>();
    /** The type each of the turn's strikes had, beside `log` as `reactionLog` is. */
    private typeLog = new Map<number, TypeName>();
    /** Damage the recorded strike dealt to a body none of its hits names (`noteBondShare`), logged as ticks after it. */
    private shares: { id: string; dmg: number }[] = [];
    /** The recorded strike being resolved, its attacker watched hit by hit. */
    private watch: ReactionWatch | null = null;
    private outcome: ColosseumResult | null = null;
    /** Hop-in orders for the next `step()` only (doc 64 §3.6), by fighter id. */
    private readonly orders = new Map<string, EntityAction>();
    private readonly sideKit: Record<ColosseumSide, SideKit>;
    /** The weather a kit set at the bell (null: clear skies, the bank's bout). */
    private readonly weather: string | null;
    private readonly anySash: boolean;
    /** The strike being resolved, while a sash is in the pit (`holdSash`). */
    private sashes: SashWatch | null = null;
    private readonly seed: number;
    private readonly rules: ColosseumRules;
    /** Seeds and orbs accepted, resolved and not: the cap counts both. */
    private readonly uses: QueuedUse[] = [];
    /**
     * The tokens' own stream and status engine, made on the first use: the
     * battle's stream never sees a token, so a bout with no uses plays
     * exactly the draws it played before they existed.
     */
    private items: { stream: () => number; status: StatusEngine } | null = null;

    constructor(base: ColosseumMatchup, options: ColosseumSimOptions) {
        // The kit can change who fights (an evolution, a tutor, a
        // reinforcement): the sim fights, and `matchup` reports, the KITTED
        // matchup, so the presenter draws the fighters that are there.
        const matchup = kittedMatchup(base, options.kits);
        this.matchup = matchup;
        this.seed = options.seed | 0;
        this.rules = options.rules ?? COLOSSEUM_RULES;
        this.stream = mulberry32(this.seed);
        this.status = new StatusEngine(() => this.stream());
        // The team veils look for a holder's teammates among the fighters
        // standing in the pit (`teammatesNear`), as a dungeon floor's bodies.
        this.status.getFloorBodies = () => this.living();
        this.record = options.record ?? false;
        const bodies = matchup.red.length + matchup.blue.length;
        this.turnLimit = options.turnLimit ?? colosseumTurnLimit(bodies);

        // The kit's rounding draws from a stream of its own, so a bout with a
        // kit plays the same battle draws as the bout without it (and a bout
        // with no kit draws nothing from it at all).
        const kitStream = options.kits ? mulberry32(mixSeed(options.seed | 0, KIT_STREAM)) : undefined;
        let weather: string | null = null;
        const sideKit = {} as Record<ColosseumSide, SideKit>;
        let anySash = false;
        for (const side of ['red', 'blue'] as const) {
            const specs = matchup[side];
            const other = matchup[side === 'red' ? 'blue' : 'red'];
            const kit = options.kits?.[side];
            const effects = kitEffects(kit);
            const has = (k: KitEffectKind) => effects.some(e => e.kind === k);
            const totals = kitTotals(kit, specs.length, other.length);
            // Reinforcements join after the matchup's own fighters: the
            // placed formation is the matchup's, the newcomers take the
            // free tiles nearest the default line-up.
            const own = base[side].length;
            const tiles = startTiles(own, matchup.pit, side, options.formation?.[side]);
            if (specs.length > own) tiles.push(...reinforcementTiles(tiles, specs.length - own, matchup.pit, side));
            const revive = effects.reduce((best, e) => (e.kind === 'revive' && e.share > best.share ? e : best), { share: 0, hpPct: 0 });
            sideKit[side] = {
                immune: has('immune'),
                firstStrike: has('firstStrike'),
                revives: revive.share > 0 ? Math.max(1, Math.round(specs.length * revive.share)) : 0,
                reviveHpPct: revive.hpPct,
            };
            const weatherEffect = effects.find(e => e.kind === 'weather');
            if (weatherEffect && weatherEffect.kind === 'weather' && weather === null) weather = weatherEffect.weather;
            const tera = has('tera') ? teraTypeFor(matchup, side, this.rules) : null;
            const sash = has('sash');
            anySash ||= sash;
            const choice = has('choice');
            specs.forEach((spec, i) => {
                const entity = makeFighter(spec, side, i, tiles[i]!);
                if (this.rules < 3) entity.oldMoveTypes = true;
                if (tera) entity.stats.types = [tera];
                applyKitToFighter(entity, totals, kitStream);
                const fighter: Fighter = { entity, side, regenPct: totals.regenPct, regenCarry: 0, sash, choice };
                this.fighters.push(fighter);
                this.byId.set(entity.id, fighter);
                this.grid.add(entity);
                this.pp.initEntity(entity.id, entity.moves);
            });
        }
        this.sideKit = sideKit;
        this.weather = weather;
        this.anySash = anySash;
        this.context = this.buildContext();
        if (this.record) {
            // The reinforcements' arrival, for the HUD's label.
            for (const side of ['red', 'blue'] as const) {
                for (let i = base[side].length; i < matchup[side].length; i++) {
                    this.bellEvents.push({ k: 'kit', id: `${side === 'red' ? 'r' : 'b'}${i}`, effect: 'reinforce' });
                }
            }
        }
    }

    /** Kit events at the bell, played with turn 1. */
    private readonly bellEvents: ColosseumEvent[] = [];

    get turns(): number {
        return this.turnNumber;
    }

    get result(): ColosseumResult | null {
        return this.outcome;
    }

    /**
     * What each hit of the last `step()`'s strikes did to its attacker
     * (empty unless `record`): read beside the events it returned, for the
     * presenter (`annotateTurn`). Not part of the log, so not of `simVersion`.
     */
    get reactions(): ColosseumReactions {
        return this.reactionLog;
    }

    /**
     * The type each of the last `step()`'s strikes had, by its index in the
     * events (empty unless `record`): what its effect is drawn from
     * (`userMoveEffect`). Beside the log, as `reactions` is.
     */
    get strikeTypes(): ReadonlyMap<number, TypeName> {
        return this.typeLog;
    }

    /** Every fighter, fainted included, for the presenter and the specs. */
    get entities(): readonly ColosseumBody[] {
        return this.fighters.map(f => f.entity);
    }

    sideOf(id: string): ColosseumSide | undefined {
        return this.byId.get(id)?.side;
    }

    /** Play one turn. Returns that turn's events (empty unless `record`). */
    step(): ColosseumEvent[] {
        if (this.outcome) return [];
        this.log = this.turnNumber === 0 ? [...this.bellEvents] : [];
        this.reactionLog = new Map();
        this.typeLog = new Map();
        try {
            withGameplayRng(this.stream, () => this.playTurn());
        } finally {
            this.orders.clear();
        }
        return this.log;
    }

    /**
     * Hop-in (doc 64 §3.6): what fighter `id` does on the NEXT turn, in place
     * of the AI's choice. Consumed by that `step()`. The order is a player's
     * input saved with the bet, so a replay that gives the same orders on
     * the same turns plays the same bout. An order the board does not allow
     * when the fighter's turn comes (a tile a faster fighter claimed first,
     * a move out of PP) leaves that turn to the AI, the same way every time.
     */
    order(id: string, action: EntityAction): void {
        if (this.byId.has(id)) this.orders.set(id, action);
    }

    /**
     * A seed or an orb (doc 64 §4.3), used by `side` for `turn`: 0 is the
     * bell, n the boundary before turn n. It resolves at the start of that
     * turn, before anyone decides, on the tokens' own stream. A seed is aimed
     * at a fighter's id (a foe, or an ally for a Heal, Violent or Reviver
     * Seed), an orb at a tile in the pit (its square).
     *
     * Like a hop-in order, a use is a player's saved input: a replay that
     * gives the same uses for the same turns plays the same bout. Returns
     * null when it is accepted, else why not; a refused use changes nothing.
     * A seed whose target is down by its turn is spent on nothing.
     */
    useConsumable(turn: number, item: ConsumableId, target: ConsumableTarget, side: ColosseumSide = 'red'): ConsumableRefusal | null {
        if (this.outcome) return 'over';
        if (!isConsumableId(item)) return 'unknown';
        if (!useTurnOpen(turn, this.turnNumber)) return 'past';
        if (!this.aimOk(item, target, side)) return 'target';
        const capped = useCapRefusal(this.uses.filter(q => q.side === side).map(q => q.use), turn);
        if (capped) return capped;
        const aim = typeof target === 'string' ? target : { x: target.x, y: target.y };
        this.uses.push({ side, use: { turn, item, target: aim } });
        return null;
    }

    private aimOk(item: ConsumableId, target: ConsumableTarget, side: ColosseumSide): boolean {
        if (!aimFits(item, target)) return false;
        if (typeof target !== 'string') return this.inPit(target);
        const def = COLOSSEUM_CONSUMABLES[item];
        return this.byId.get(target)?.side === (def.aim === 'foe' ? otherSide(side) : side);
    }

    /** Will fighter `id` decide anything next turn (standing, and not on a half-speed rest)? */
    actsNextTurn(id: string): boolean {
        const fighter = this.byId.get(id);
        if (!fighter || !this.alive(fighter) || this.outcome) return false;
        return (fighter.entity.stats.travelSpeed ?? 1) >= 1 || (this.turnNumber + 1) % 2 === 0;
    }

    /** Play to the end and return the result. */
    run(): ColosseumResult {
        while (!this.outcome) this.step();
        return this.outcome!;
    }

    // ─── The turn ──────────────────────────────────────────────────────────

    private playTurn(): void {
        this.turnNumber++;
        if (this.uses.length > 0 && this.resolveUses()) return;
        const acting = this.initiativeOrder();

        // Speed sub-rounds: a fast fighter gets extra MOVEMENT-only steps
        // first (the engine's Quad/Double/Triple order, collapsed).
        const extra = Math.max(...acting.map(f => this.extraSteps(f.entity)), 0);
        for (let sub = 1; sub <= extra; sub++) {
            const movers = acting.filter(f => this.extraSteps(f.entity) >= sub && this.alive(f) && !this.standsCharging(f));
            this.applyMoves(this.decide(movers, true));
        }

        const decided = this.decide(acting, false);
        this.applyMoves(decided.filter(d => d.action.type === 'move'));
        for (const { fighter, action } of decided) {
            if (action.type !== 'attack' || !this.alive(fighter)) continue;
            this.strike(fighter, action);
            if (this.checkEnd()) return;
        }
        this.worldPhase();
        if (this.record) this.log.push({ k: 'turn', n: this.turnNumber, hash: boardHash(this.fighters, this.turnNumber) });
        if (this.checkEnd()) return;
        if (this.turnNumber >= this.turnLimit) this.finish('turnLimit');
    }

    private alive(f: Fighter): boolean {
        return f.entity.stats.hp > 0;
    }

    /** Half-speed bodies act on even turns only (the engine's `actsThisTurn`). */
    private actsThisTurn(f: Fighter): boolean {
        return (f.entity.stats.travelSpeed ?? 1) >= 1 || this.turnNumber % 2 === 0;
    }

    private extraSteps(entity: DungeonEntity): number {
        return Math.max(0, Math.floor(entity.stats.travelSpeed ?? 1) - 1);
    }

    /**
     * A fighter in the middle of a two-turn move takes no extra steps: its
     * turn is the release. By rules 1 it did, and the first step spent the
     * charge on nothing.
     */
    private standsCharging(f: Fighter): boolean {
        return this.rules >= 2 && heldAim(f.entity) !== null;
    }

    /** Travel speed first, then a seeded shuffle drawn fresh every turn. */
    private initiativeOrder(): Fighter[] {
        const living = this.fighters.filter(f => this.alive(f) && this.actsThisTurn(f));
        const keyed = living.map(f => ({
            f,
            speed: f.entity.stats.travelSpeed ?? 1,
            first: this.sideKit[f.side].firstStrike ? 1 : 0,
            roll: this.stream(),
        }));
        // Quick Claw: a side that strikes first goes ahead of every fighter
        // of the same speed (the roll is drawn either way, so a kit never
        // moves the battle's draws).
        keyed.sort((a, b) => b.speed - a.speed || b.first - a.first || a.roll - b.roll);
        return keyed.map(k => k.f);
    }

    private decide(fighters: Fighter[], movementOnly: boolean): { fighter: Fighter; action: EntityAction }[] {
        const claimed = new Set<string>();
        for (const f of this.fighters) if (this.alive(f)) claimed.add(`${f.entity.position.x},${f.entity.position.y}`);
        this.claimed = claimed;
        const out: { fighter: Fighter; action: EntityAction }[] = [];
        for (const fighter of fighters) {
            const entity = fighter.entity;
            const own = `${entity.position.x},${entity.position.y}`;
            claimed.delete(own);
            let action: EntityAction;
            const ordered = this.orders.get(entity.id);
            if (!this.status.canAct(entity, NO_MESSAGE)) {
                // The charge goes with the lost turn, as a dungeon's does
                // (`TurnEngine.canTakeTurn`). By rules 1 it waited.
                if (this.rules >= 2) dropCharge(entity);
                action = { type: 'wait' };
            } else {
                // A hop-in order is the fighter's one action of the turn: it
                // takes no extra speed steps, and an order the board no
                // longer allows goes to the AI.
                const chosen = ordered
                    ? movementOnly
                        ? { type: 'wait' as const }
                        : this.orderAllowed(entity, ordered)
                          ? { ...ordered }
                          : EnemyAI.decide(entity, this.context, movementOnly)
                    : EnemyAI.decide(entity, this.context, movementOnly);
                action = this.redirectIfConfused(entity, chosen);
                const release = takeChargedRelease(entity);
                if (release) action = release;
                action = this.applyEncore(entity, action);
                action = this.applyChoiceLock(fighter, action);
            }
            if (movementOnly && action.type !== 'move') action = { type: 'wait' };
            out.push({ fighter, action });
            if (action.type === 'move' && action.targetPosition) {
                claimed.add(`${action.targetPosition.x},${action.targetPosition.y}`);
            } else {
                claimed.add(own);
            }
        }
        this.claimed = null;
        return out;
    }

    private orderAllowed(entity: DungeonEntity, order: EntityAction): boolean {
        switch (order.type) {
            case 'wait':
                return true;
            case 'move': {
                const to = order.targetPosition;
                if (!to || !order.direction) return false;
                const near = Math.max(Math.abs(to.x - entity.position.x), Math.abs(to.y - entity.position.y)) === 1;
                return near && this.canMoveTo(to);
            }
            case 'attack':
                return !!order.moveName && !!order.direction && entity.moves.includes(order.moveName) && this.canUseMove(entity.id, order.moveName);
            default:
                return false;
        }
    }

    private applyMoves(moves: { fighter: Fighter; action: EntityAction }[]): void {
        for (const { fighter, action } of moves) {
            if (action.type !== 'move' || !action.targetPosition || !this.alive(fighter)) continue;
            const entity = fighter.entity;
            const from = { ...entity.position };
            if (!this.grid.moveEntity(entity, from, action.targetPosition)) continue;
            if (action.direction) entity.direction = action.direction;
            if (this.record) {
                this.log.push({ k: 'step', id: entity.id, to: { ...action.targetPosition }, dir: entity.direction });
            }
        }
    }

    private strike(fighter: Fighter, action: EntityAction): void {
        const entity = fighter.entity;
        if (action.direction) entity.direction = action.direction;
        const moveName = action.moveName ?? entity.moves[0] ?? 'Tackle';
        // Shut since it charged (Disable, Torment ...): nothing goes off, and
        // the charge and the turn are spent (`TurnEngine.releaseRefused`). By
        // rules 1 it went off anyway.
        if (this.rules >= 2 && action.chargedRelease && this.moveShut(entity, moveName)) return;
        let results: CombatResult[];
        let strikeType: TypeName | undefined;
        const sashes = this.anySash ? (this.sashes = { before: this.hpBefore(), held: new Map() }) : null;
        const watch = this.record ? (this.watch = { attacker: entity, before: null, byResult: new Map() }) : null;
        try {
            if (!action.chargedRelease && this.mustStruggle(entity)) {
                results = this.struggle(entity);
            } else if (action.chargedRelease || this.pp.canUseMove(entity.id, moveName)) {
                if (!action.chargedRelease) this.pp.deductPP(entity.id, moveName);
                if (this.record) strikeType = strikeUser(entity, getPMDMove(moveName), this.context)?.strikeType;
                results = CombatResolver.resolve(entity, { ...action, moveName }, this.context);
                if (fighter.choice && !fighter.locked && !action.chargedRelease) fighter.locked = moveName;
            } else if (!entity.moves.includes(moveName)) {
                // The picker's basic attack: no move of the fighter's own is
                // worth a turn here (its one attack is a False Swipe and the
                // foe is on 1 HP), so it swings, as a wild Pokémon would.
                results = CombatResolver.resolve(entity, { ...action, moveName: undefined }, this.context);
            } else {
                return;
            }
        } finally {
            this.sashes = null;
            this.watch = null;
        }
        this.strikeCount++;
        // A hit outside an area move's per-target loop (Struggle, the moves
        // the resolver branches by name) is the strike's one hit on that body.
        if (sashes) for (const r of results) if (r.targetId) this.holdSash(sashes, r.targetId, r);
        const held = sashes?.held.size ? sashes.held : null;
        if (this.record) {
            const hits: ColosseumHit[] = [];
            const reactions = new Map<number, ColosseumReaction>();
            for (const r of results) {
                if (!r.targetId) continue;
                const reaction = watch?.byResult.get(r);
                if (reaction) reactions.set(hits.length, reaction);
                // A sash held: that hit took the body to 1 HP, so the bars read true.
                const hit: ColosseumHit = { id: r.targetId, dmg: held?.get(r)?.lost ?? r.damage };
                if (!r.hit) hit.miss = true;
                if (r.isCritical) hit.crit = true;
                if (r.typeEffectiveness !== undefined && r.typeEffectiveness !== 1) hit.eff = r.typeEffectiveness;
                if (r.statusApplied?.length) hit.status = [...r.statusApplied];
                if (r.healed) hit.healed = r.healed;
                hits.push(hit);
            }
            if (strikeType) this.typeLog.set(this.log.length, strikeType);
            if (reactions.size > 0) this.reactionLog.set(this.log.length, reactions);
            this.log.push({ k: 'strike', id: entity.id, move: moveName, dir: entity.direction, hits });
            for (const { id, dmg } of this.shares) this.log.push({ k: 'tick', id, dmg });
            this.shares = [];
            if (held) for (const { id } of held.values()) this.log.push({ k: 'kit', id, effect: 'sash' });
        }
        this.sweepFaints(entity.id);
    }

    private worldPhase(): void {
        for (const fighter of this.fighters) {
            if (!this.alive(fighter)) continue;
            const entity = fighter.entity;
            const { damage } = this.status.tick(entity, NO_MESSAGE, {
                getEntitiesById: id => this.byId.get(id)?.entity,
                getRoomIndex: () => 0,
                // Healer: a teammate in reach may cure the ticking fighter.
                getFloorBodies: () => this.living(),
            });
            let healed = 0;
            if (fighter.regenPct > 0 && entity.stats.hp > damage) {
                fighter.regenCarry += (entity.stats.maxHp * fighter.regenPct) / 100;
                healed = Math.floor(fighter.regenCarry);
                fighter.regenCarry -= healed;
            }
            if (damage > 0 || healed > 0) {
                entity.stats.hp = Math.min(entity.stats.maxHp, entity.stats.hp - damage + healed);
                if (this.record) this.log.push({ k: 'tick', id: entity.id, dmg: damage, ...(healed ? { healed } : {}) });
                if (damage > 0) CombatResolver.enrageUnreported(entity, this.context);
            }
        }
        this.sweepFaints();
    }

    /** Take every newly fainted body off the board, once. */
    private sweepFaints(by?: string): void {
        for (const fighter of this.fighters) {
            const entity = fighter.entity;
            if (entity.stats.hp > 0 || !this.grid.isIndexed(entity)) continue;
            if (this.revive(fighter)) continue;
            entity.stats.hp = 0;
            this.grid.remove(entity);
            this.pp.removeEntity(entity.id);
            if (this.record) this.log.push({ k: 'faint', id: entity.id, ...(by && by !== entity.id ? { by } : {}) });
        }
    }

    /** A recorded strike's next hit begins: what its attacker stands on now (a hit on itself is the hit's own). */
    private watchHit(watch: ReactionWatch, target: DungeonEntity): void {
        const a = watch.attacker;
        watch.ability = undefined;
        watch.before =
            target.id === a.id ? null : { hp: Math.max(0, a.stats.hp), statuses: (a.statuses ?? []).map(s => s.type), stages: stagesOf(a) };
    }

    /** That hit is settled: what it did to the attacker, if anything. Reads only. */
    private settleHit(watch: ReactionWatch, result: CombatResult): void {
        const was = watch.before;
        watch.before = null;
        if (!was) return;
        const a = watch.attacker;
        const reaction: ColosseumReaction = {};
        const hp = Math.max(0, a.stats.hp);
        if (hp !== was.hp) reaction.hp = hp;
        const caught = (a.statuses ?? []).map(s => s.type).filter(t => !was.statuses.includes(t));
        if (caught.length > 0) reaction.status = [...new Set(caught)];
        const stages: Record<string, number> = {};
        for (const [stat, stage] of Object.entries(stagesOf(a))) {
            const d = stage - (was.stages[stat] ?? 0);
            if (d !== 0) stages[stat] = d;
        }
        if (Object.keys(stages).length > 0) reaction.stages = stages;
        if (Object.keys(reaction).length === 0) return;
        if (watch.ability) reaction.ability = watch.ability;
        watch.byResult.set(result, reaction);
    }

    /** A resolver line: silent, but one naming a defender's ability inside a watched hit is noted. */
    private heard(key: string | LogLine, params?: LogParams): void {
        if (!this.watch?.before) return;
        const line = typeof key === 'string' ? { key, params } : key;
        const ability = line.params?.['ability'];
        if (REACTION_LINES.has(line.key) && typeof ability === 'string' && ability) this.watch.ability = ability;
    }

    /** HP of every standing sash holder, before a strike. */
    private hpBefore(): Map<string, number> {
        const out = new Map<string, number>();
        for (const f of this.fighters) if (f.sash && this.alive(f)) out.set(f.entity.id, f.entity.stats.hp);
        return out;
    }

    /**
     * Focus Sash, checked per hit: a holder this hit would have knocked out
     * keeps 1 HP, once, so the strike's next hit (an area move's next
     * target, a multi-hit's next strike) meets a standing body. Records what
     * the hit took, for the log.
     */
    private holdSash(sashes: SashWatch, id: string, result: CombatResult): void {
        const was = sashes.before.get(id);
        const fighter = this.byId.get(id);
        if (was === undefined || was <= 0 || !fighter || !fighter.sash || fighter.entity.stats.hp > 0) return;
        fighter.sash = false;
        fighter.entity.stats.hp = 1;
        result.targetDefeated = false;
        sashes.held.set(result, { id, lost: was - 1 });
    }

    /**
     * A fainting body gets back up: on the Reviver Seed it holds (the token,
     * spent, and the side's kit revives kept for another body), else on the
     * kit's Reviver Seed or Sacred Ash while the side has revives left, once
     * a body.
     */
    private revive(fighter: Fighter): boolean {
        const kit = this.sideKit[fighter.side];
        let hpPct: number;
        if (fighter.reviverSeed !== undefined) {
            hpPct = fighter.reviverSeed;
            fighter.reviverSeed = undefined;
        } else {
            if (kit.revives <= 0 || fighter.revived) return false;
            kit.revives--;
            fighter.revived = true;
            hpPct = kit.reviveHpPct;
        }
        const entity = fighter.entity;
        const hp = Math.max(1, Math.round((entity.stats.maxHp * hpPct) / 100));
        entity.stats.hp = hp;
        entity.statuses = [];
        entity.stats.charging = undefined;
        fighter.locked = undefined;
        if (this.record) {
            this.log.push({ k: 'kit', id: entity.id, effect: 'revive' });
            // The bars count HP from hits and ticks: the body went to 0, and
            // this puts it back.
            this.log.push({ k: 'tick', id: entity.id, dmg: 0, healed: hp });
        }
        return true;
    }

    private checkEnd(): boolean {
        const red = this.fighters.some(f => f.side === 'red' && this.alive(f));
        const blue = this.fighters.some(f => f.side === 'blue' && this.alive(f));
        if (red && blue) return false;
        this.finish(red ? 'ko' : blue ? 'ko' : 'double', red ? 'red' : blue ? 'blue' : null);
        return true;
    }

    private finish(reason: ColosseumResult['reason'], koWinner?: ColosseumSide | null): void {
        const share = (side: ColosseumSide) => {
            let hp = 0;
            let max = 0;
            for (const f of this.fighters) {
                if (f.side !== side) continue;
                hp += Math.max(0, f.entity.stats.hp);
                max += f.entity.stats.maxHp;
            }
            return max > 0 ? hp / max : 0;
        };
        const hpShare = { red: share('red'), blue: share('blue') };
        let winner: ColosseumSide | null;
        if (reason === 'turnLimit') {
            winner = hpShare.red > hpShare.blue ? 'red' : hpShare.blue > hpShare.red ? 'blue' : null;
        } else {
            winner = koWinner ?? null;
        }
        const survivors = {
            red: this.fighters.filter(f => f.side === 'red' && this.alive(f)).length,
            blue: this.fighters.filter(f => f.side === 'blue' && this.alive(f)).length,
        };
        this.outcome = { winner, reason, turns: this.turnNumber, hpShare, survivors, strikes: this.strikeCount };
        if (this.record) this.log.push({ k: 'end', winner, reason });
    }

    /** Every status the pit lays goes through here: a move's on the battle's engine, a token's on its own. */
    private applyStatus(
        engine: StatusEngine,
        target: DungeonEntity,
        status: StatusType,
        source?: DungeonEntity,
        data?: Parameters<StatusEngine['apply']>[4],
        options?: Parameters<StatusEngine['apply']>[5],
    ): boolean {
        if (status === 'terrified') return false;
        // Lum Berry: the majors never take hold on that side.
        const side = this.byId.get(target.id)?.side;
        if (side && this.sideKit[side].immune && LUM_STATUSES.has(status)) return false;
        return engine.apply(target, status, NO_MESSAGE, source, data, options);
    }

    // ─── Seeds and orbs (doc 64 §4.3) ──────────────────────────────────────

    /**
     * Resolve the uses due this turn (the bell's with turn 1), red's before
     * blue's, then take the fallen off the board. True when that ended the
     * bout.
     */
    private resolveUses(): boolean {
        const due = this.uses
            .filter(q => !q.resolved && q.use.turn <= this.turnNumber)
            .sort((a, b) => a.use.turn - b.use.turn || (a.side === b.side ? 0 : a.side === 'red' ? -1 : 1));
        if (due.length === 0) return false;
        this.items ??= this.itemEngine();
        const items = this.items;
        withGameplayRng(items.stream, () => {
            for (const q of due) {
                q.resolved = true;
                this.resolveUse(q.side, q.use, items.status);
            }
        });
        this.sweepFaints();
        return this.checkEnd();
    }

    private itemEngine(): { stream: () => number; status: StatusEngine } {
        const stream = mulberry32(mixSeed(this.seed, ITEM_STREAM));
        const status = new StatusEngine(() => stream());
        status.getFloorBodies = () => this.living();
        return { stream, status };
    }

    private resolveUse(side: ColosseumSide, use: ConsumableUse, engine: StatusEngine): void {
        const def = COLOSSEUM_CONSUMABLES[use.item];
        const reachSide = def.aim === 'foe' ? otherSide(side) : side;
        let at: GridPosition;
        let reached: Fighter[];
        if (typeof use.target === 'string') {
            const one = this.byId.get(use.target);
            at = one ? { ...one.entity.position } : { x: 0, y: 0 };
            reached = one && this.alive(one) && one.side === reachSide ? [one] : [];
        } else {
            at = { x: use.target.x, y: use.target.y };
            const bodies = this.fighters.filter(f => f.side === reachSide && this.alive(f)).map(f => ({ f, position: f.entity.position }));
            reached = orbReach(at, bodies).map(b => b.f);
        }
        const effects: ColosseumItemEffect[] = [];
        for (const fighter of reached) {
            const effect = this.applyToken(def.effect, fighter, engine);
            if (effect) effects.push(effect);
        }
        if (this.record) {
            this.log.push({ k: 'item', item: use.item, side, at, targets: reached.map(f => f.entity.id), effects });
        }
    }

    /** One token's effect on one body: what it did, or null when nothing took. */
    private applyToken(
        effect: ConsumableEffect,
        fighter: Fighter,
        engine: StatusEngine,
    ): ColosseumItemEffect | null {
        const entity = fighter.entity;
        const id = entity.id;
        switch (effect.kind) {
            case 'damage': {
                const dmg = Math.min(entity.stats.hp, Math.max(1, Math.round((entity.stats.maxHp * effect.pct) / 100)));
                entity.stats.hp -= dmg;
                // A blow like any other: it may wake a sleeper, and breaks petrification.
                if (entity.stats.hp > 0) engine.onDamaged(entity, NO_MESSAGE);
                return { id, dmg };
            }
            case 'status': {
                if (!this.applyStatus(engine, entity, effect.status)) return null;
                if (effect.turns !== undefined) {
                    const laid = entity.statuses?.find(s => s.type === effect.status);
                    if (laid) laid.turnsLeft = effect.turns;
                }
                return { id, status: effect.status };
            }
            case 'cure': {
                // Every affliction; a Protect or a Reflect is the body's own, and stays.
                const cured = (entity.statuses ?? []).map(s => s.type).filter(isAffliction);
                for (const type of cured) engine.cure(entity, type, NO_MESSAGE);
                const healed = Math.min(entity.stats.maxHp - entity.stats.hp, Math.round((entity.stats.maxHp * effect.pct) / 100));
                entity.stats.hp += healed;
                if (cured.length === 0 && healed <= 0) return null;
                return { id, ...(cured.length ? { cured } : {}), ...(healed > 0 ? { healed } : {}) };
            }
            case 'stages': {
                const stages = CombatResolver.applyStatStageDeltas(
                    entity,
                    Object.fromEntries(effect.stats.map(stat => [stat, effect.delta])),
                    [],
                );
                noteStageRaises(this.context, entity, stages);
                return Object.keys(stages).length > 0 ? { id, stages } : null;
            }
            case 'reviver': {
                if (fighter.reviverSeed !== undefined) return null;
                fighter.reviverSeed = effect.hpPct;
                return { id, held: true };
            }
        }
    }

    // ─── The engine's small rules, mirrored ────────────────────────────────

    /** A Choice item: the move a fighter used first is the move it uses, while it has PP. */
    private applyChoiceLock(fighter: Fighter, action: EntityAction): EntityAction {
        const locked = fighter.locked;
        if (!locked || action.type !== 'attack' || action.chargedRelease || action.moveName === locked) return action;
        if (!this.canUseMove(fighter.entity.id, locked)) return action;
        return { ...action, moveName: locked };
    }

    private applyEncore(entity: DungeonEntity, action: EntityAction): EntityAction {
        if (action.type !== 'attack' || action.chargedRelease || !action.moveName) return action;
        const locked = encoredMove(entity);
        if (!locked || action.moveName === locked) return action;
        if (!this.canUseMove(entity.id, locked)) return action;
        return { ...action, moveName: locked };
    }

    private mustStruggle(entity: DungeonEntity): boolean {
        const locked = encoredMove(entity);
        if (locked) return !this.canUseMove(entity.id, locked);
        return !this.pp.hasAnyUsableMove(entity.id);
    }

    private struggle(entity: DungeonEntity): CombatResult[] {
        const offset = DIRECTION_OFFSETS[entity.direction];
        const target = this.grid.getAt({ x: entity.position.x + offset.x, y: entity.position.y + offset.y });
        if (!target || target.stats.hp <= 0) return [];
        target.stats.hp -= STRUGGLE_DAMAGE;
        return [{ hit: true, damage: STRUGGLE_DAMAGE, messages: [], targetDefeated: target.stats.hp <= 0, targetId: target.id }];
    }

    private redirectIfConfused(entity: DungeonEntity, action: EntityAction): EntityAction {
        if (action.type !== 'attack' && action.type !== 'move') return action;
        const dir = rollConfusedDirection(entity, action.type, {
            confusionRoll: e => this.status.confusionRoll(e),
            getEntityAt: pos => this.livingAt(pos),
            addMessage: NO_MESSAGE,
        });
        if (dir === null) return action;
        if (dir === 'hold') return { type: 'wait' };
        if (action.type === 'attack') {
            entity.direction = dir;
            return { ...action, direction: dir, confused: true };
        }
        const offset = DIRECTION_OFFSETS[dir];
        const targetPosition = { x: entity.position.x + offset.x, y: entity.position.y + offset.y };
        return this.canMoveTo(targetPosition)
            ? { type: 'move', direction: dir as Direction8, targetPosition, confused: true }
            : { type: 'wait' };
    }

    private canUseMove(id: string, moveName: string): boolean {
        const entity = this.byId.get(id)?.entity;
        return !!entity && !this.moveShut(entity, moveName) && this.pp.canUseMove(id, moveName);
    }

    /** Does a state shut `moveName` to this fighter? PP is not asked: a release paid on its charge turn. */
    private moveShut(entity: DungeonEntity, moveName: string): boolean {
        if (entity.stats.sealedMoves?.includes(moveName)) return true;
        if (tormentBlocksMove(entity, moveName) || disabledMove(entity) === moveName) return true;
        if (repeatLockoutBlocksMove(entity, moveName)) return true;
        if ((firstMoveLock(entity) ?? moveName) !== moveName) return true;
        // Throat Chop shuts the sound moves, as the dungeon's gate does
        // (`TurnEngine.moveLockReason`, doc 83 §3.11).
        if (isThroatChopped(entity) && isSoundMove(moveName)) return true;
        let category: string | undefined;
        try {
            category = getPMDMove(moveName).category;
        } catch {
            category = undefined;
        }
        return !!category && (tauntBlocksMove(entity, category) || terrifiedBlocksMove(entity, category));
    }

    // ─── The board the shipped parts see ───────────────────────────────────

    private inPit(pos: GridPosition): boolean {
        const { w, h } = this.matchup.pit;
        return pos.x >= 0 && pos.y >= 0 && pos.x < w && pos.y < h;
    }

    private livingAt(pos: GridPosition): DungeonEntity | undefined {
        const entity = this.grid.getAt(pos);
        return entity && entity.stats.hp > 0 ? entity : undefined;
    }

    private canMoveTo(pos: GridPosition): boolean {
        if (!this.inPit(pos) || this.livingAt(pos)) return false;
        return !this.claimed?.has(`${pos.x},${pos.y}`);
    }

    private living(side?: ColosseumSide): DungeonEntity[] {
        return this.fighters.filter(f => this.alive(f) && (!side || f.side === side)).map(f => f.entity);
    }

    private buildContext(): TurnEngineContext {
        return {
            neutralSides: true,
            // Capture, never emit: a bout draws nothing at resolve time (§3.3).
            captureCombatEvent: () => undefined,
            getEntityAt: pos => this.livingAt(pos),
            canMoveTo: (_entity, pos) => this.canMoveTo(pos),
            isWalkable: pos => this.inPit(pos),
            getTurnNumber: () => this.turnNumber,
            // Core Enforcer: strikes resolve one at a time in initiative
            // order, so "already moved this turn" reads as on a floor.
            noteActed: entity => {
                this.actedOnTurn.set(entity.id, this.turnNumber);
            },
            hasActedThisTurn: entity => this.actedOnTurn.get(entity.id) === this.turnNumber,
            getPhase: () => 'enemy',
            noteStatsRose: entity => void this.statsRoseOnTurn.set(entity.id, this.turnNumber),
            statsRoseThisTurn: entity => this.statsRoseOnTurn.get(entity.id) === this.turnNumber,
            // Silent, except that a recorded strike hears which ability a
            // reaction came from (`ColosseumReaction.ability`).
            addMessage: (key, params) => this.heard(key, params),
            // A Vital Throw's second foe, a Destiny Bond's share: HP the
            // strike took off a body it never hit. The attacker's own is its
            // reaction's to show.
            noteBondShare: (body, dmg) => {
                if (this.watch && body.id !== this.watch.attacker.id) this.shares.push({ id: body.id, dmg });
            },
            removeEntity: () => undefined,
            canEntityUseMove: (id, moveName) => this.canUseMove(id, moveName),
            getEntitiesById: id => this.byId.get(id)?.entity,
            // Focus Sash is settled hit by hit (`holdSash`), and a recorded
            // strike's attacker is read around each hit (`ReactionWatch`).
            beginTargetHit: (_index, target) => {
                if (this.sashes && this.byId.get(target.id)?.sash) this.sashes.before.set(target.id, target.stats.hp);
                if (this.watch) this.watchHit(this.watch, target);
            },
            endTargetHit: (_index, target, result) => {
                if (this.sashes) this.holdSash(this.sashes, target.id, result);
                if (this.watch) this.settleHit(this.watch, result);
            },
            getRoomIndex: pos => (this.inPit(pos) ? 0 : 0xff),
            getDungeonLevel: () => C.dungeonLevel,
            getWeather: () => this.weather,
            getAllEnemies: () => this.living('blue'),
            getAllAllies: () => this.living('red'),
            getAllCombatants: () => this.living(),
            getFloorBodies: () => this.living(),
            getTeamLeader: () => undefined,
            isXpDisabled: () => true,
            // Run Away's pinch (the only source of `terrified`) sends a hurt
            // fighter backing off across the pit for the rest of the bout:
            // a flight, not a reposition, and the pit has no stairs to run
            // to (owner, 2026-10-26). The ability stays a dungeon rule.
            applyStatusToEntity: (target, status: StatusType, source, data, options) =>
                this.applyStatus(this.status, target, status, source, data, options),
            // A broken screen or guard, a Rapid Spin's freed holds.
            cureStatusOnEntity: (target, status) => this.status.cure(target, status),
            notifyEntityDamaged: (target, moveType) => this.status.onDamaged(target, NO_MESSAGE, moveType),
            spendExtraPp: (entity, moveName, amount) => {
                for (let i = 0; i < amount; i++) if (!this.pp.deductPP(entity.id, moveName)) break;
            },
            movePpFraction: (entity, moveName) => {
                const slot = this.pp.getMoveSlotsForEntity(entity.id)?.find(s => s.name === moveName);
                return slot && slot.maxPp > 0 ? slot.currentPp / slot.maxPp : undefined;
            },
        };
    }
}
