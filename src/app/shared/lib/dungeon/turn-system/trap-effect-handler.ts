import { ITEM_CONFIGS } from '../../../types/dungeon-item-types';
import { BALANCE } from '../../../config/balance.config';
import { TrapType, TRAP_DEFS, trapDisplayName } from '../../../config/trap-table';
import { DEFAULT_PMD_STAT_STAGES } from '../../pokemon-data';
import { pick, randInt } from '../rng';
import { CombatResolver } from './combat-resolver';
import type { DungeonTurnStore } from './dungeon-turn.store';
import type { PPTracker } from './pp-tracker';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { StatusEngine } from './status-engine';

/** Item a Grimy Trap turns whatever it grabbed into. */
const GRIMY_FOOD_ITEM = 'grimy_food';

export interface TrapEffectResult {
    skipTurn?: boolean;
    warp?: boolean;
    /**
     * Item knocked out of the bag by a Trip trap. The CALLER scatters it onto
     * the floor — this handler is Phaser-free and has no tile state. Before
     * 2026-07-27 nothing consumed it and the item was simply destroyed: the
     * log said "tripped and dropped a Apple" and the Apple ceased to exist.
     */
    droppedItemKey?: string;
    /** Flat damage to the stepper (Chestnut) — the caller owns faints. */
    damage?: number;
    /**
     * Damage everything within `radius` tiles (Self-Destruct, Explosion).
     * The bite is a share of each victim's own max HP — see the BALANCE
     * knobs for why it is not a flat number — floored at `min`.
     */
    blast?: { radius: number; fraction: number; min: number };
    /** Spawn enemies around the stepper (Summon), or FROM the floor's items
     *  (Pokémon trap) — the caller owns the spawner and the sprite loads. */
    summon?: { count: number; fromItems?: boolean };
    /** Drop to the next floor, party in tow (Pitfall). */
    pitfall?: boolean;
    /** Ring the floor: spring the Monster House, or summon if there is none. */
    alarm?: boolean;
}

/**
 * What each trap does, once something has stepped on it (doc 30 §1.2).
 *
 * Pure logic, no Phaser and no grid: effects that need the board (blasts,
 * summons, the floor below) are RETURNED for the turn engine to carry out,
 * and effects that only touch the stepper or the bag are applied here.
 *
 * Every roll uses the seeded gameplay stream, so an enemy tripping a trap
 * replays identically on every peer (doc 10 §2).
 */
export class TrapEffectHandler {
    constructor(
        private readonly store: DungeonTurnStore,
        private readonly statusEngine: StatusEngine,
        /** Needed only by PP-Zero; absent in the pure-bag unit specs. */
        private readonly ppTracker?: PPTracker,
    ) {}

    applyTrapEffect(
        trapType: string,
        entity: DungeonEntity,
        context: TurnEngineContext,
    ): TrapEffectResult {
        const effect = TRAP_EFFECTS[trapType as TrapType];
        return effect ? effect(this, entity, context) : {};
    }

    // ─── Effects that live on the stepper or the bag ───

    /** Apply pre-clamped stat-stage deltas and forward the log lines. */
    private applyStages(
        entity: DungeonEntity,
        deltas: Record<string, number>,
        context: TurnEngineContext,
    ): void {
        const messages: string[] = [];
        CombatResolver.applyStatStageDeltas(entity, deltas, messages);
        for (const message of messages) context.addMessage(message);
    }

    /** Mud Trap: one of the four combat stats loses a stage. */
    mud(entity: DungeonEntity, context: TurnEngineContext): TrapEffectResult {
        const stat = pick(['atk', 'def', 'spAtk', 'spDef'] as const);
        this.applyStages(entity, { [stat]: -BALANCE.trapMudStages }, context);
        return {};
    }

    /** Slow Trap: one travel-speed LEVEL down (doubles → normal → half). */
    slow(entity: DungeonEntity, context: TurnEngineContext): TrapEffectResult {
        this.applyStages(entity, { speed: -1 }, context);
        return {};
    }

    /**
     * Grimy Trap: a bag item turns into Grimy Food. Only the leader carries a
     * bag, so an enemy that steps on one is simply unlucky about nothing.
     */
    grimy(entity: DungeonEntity, context: TurnEngineContext): TrapEffectResult {
        if (!entity.isPlayer) {
            context.addMessage(`Nothing happened to ${entity.speciesName}.`);
            return {};
        }
        const spoiled = this.store.convertRandomItem(GRIMY_FOOD_ITEM);
        if (!spoiled) {
            context.addMessage('Nothing in the bag to spoil!');
            return {};
        }
        const name = ITEM_CONFIGS[spoiled]?.name ?? spoiled;
        context.addMessage(`The ${name} turned into Grimy Food!`);
        return {};
    }

    /**
     * Sticky Trap: one bag STACK is glued down.
     *
     * The flag this sets is G5's (doc 30 §1.4), and G5 has landed, so the
     * trap now has teeth: the stuck stack refuses to be used, thrown, given,
     * dropped, sold or deposited, it is marked as stuck in the bag, storage
     * and shop lists, it survives a save and a run collapse — and a Cleanse
     * Orb is the only way out of it.
     *
     * It sticks a SLOT, not every pile of that item: with 99 Oran Berries
     * and a 21 overflow stack, you lose one of the two.
     */
    sticky(entity: DungeonEntity, context: TurnEngineContext): TrapEffectResult {
        if (!entity.isPlayer) {
            context.addMessage(`Nothing happened to ${entity.speciesName}.`);
            return {};
        }
        const stuck = this.store.makeRandomItemSticky();
        if (!stuck) {
            context.addMessage('Nothing in the bag to stick!');
            return {};
        }
        const name = ITEM_CONFIGS[stuck]?.name ?? stuck;
        context.addMessage(`The ${name} became sticky!`);
        return {};
    }

    /**
     * Seal Trap: one move is sealed shut. Enforced by the engine's
     * `canEntityUseMove`, so it binds the AI and the leader alike.
     */
    seal(entity: DungeonEntity, context: TurnEngineContext): TrapEffectResult {
        const sealed = entity.stats.sealedMoves ?? [];
        const candidates = entity.moves.filter(move => !sealed.includes(move));
        if (candidates.length === 0) {
            context.addMessage(`${entity.speciesName} has nothing left to seal!`);
            return {};
        }
        const move = pick(candidates);
        entity.stats.sealedMoves = [...sealed, move];
        context.addMessage(`${entity.speciesName}'s ${move} was sealed!`);
        return {};
    }

    /** PP-Zero Trap: one move is drained to 0 PP. */
    ppZero(entity: DungeonEntity, context: TurnEngineContext): TrapEffectResult {
        const slots = this.ppTracker?.getMoveSlotsForEntity(entity.id) ?? [];
        const usable = slots.filter(slot => slot.currentPp > 0);
        if (usable.length === 0) {
            context.addMessage(`${entity.speciesName} had no PP to lose!`);
            return {};
        }
        const move = pick(usable).name;
        this.ppTracker?.drainPP(entity.id, move);
        context.addMessage(`${entity.speciesName}'s ${move} lost all its PP!`);
        return {};
    }

    /** Wonder Tile: every stat change the stepper is carrying is wiped. */
    wonderTile(entity: DungeonEntity, context: TurnEngineContext): TrapEffectResult {
        entity.stats.statStages = { ...DEFAULT_PMD_STAT_STAGES };
        entity.stats.travelSpeed = 1;
        context.addMessage(`${entity.speciesName} stepped on a Wonder Tile!`);
        context.addMessage(`${entity.speciesName}'s stat changes were nullified!`);
        return {};
    }

    /**
     * Random Trap: fires some OTHER trap's effect. Tiles and Random itself
     * are excluded — a Wonder Tile boon from a hazard would be a strange
     * gift, and self-recursion would be a hang.
     */
    random(entity: DungeonEntity, context: TurnEngineContext): TrapEffectResult {
        const choice = pick(RANDOM_TRAP_CHOICES);
        context.addMessage(`It was a ${trapDisplayName(choice)}!`);
        return this.applyTrapEffect(choice, entity, context);
    }

    /** Trip Trap: an item is knocked out of the bag onto the floor. */
    trip(entity: DungeonEntity, context: TurnEngineContext): TrapEffectResult {
        const droppedKey = this.store.dropRandomItem();
        if (droppedKey) {
            const name = ITEM_CONFIGS[droppedKey]?.name ?? droppedKey;
            context.addMessage(`${entity.speciesName} tripped and dropped a ${name}!`);
            return { droppedItemKey: droppedKey };
        }
        context.addMessage(`${entity.speciesName} tripped!`);
        return {};
    }

    /** Apply a status through the StatusEngine (immunities, messages). */
    status(
        entity: DungeonEntity,
        context: TurnEngineContext,
        type: 'sleep' | 'poison' | 'confusion',
    ): TrapEffectResult {
        this.statusEngine.apply(entity, type, msg => context.addMessage(msg));
        return {};
    }
}

type TrapEffect = (
    handler: TrapEffectHandler,
    entity: DungeonEntity,
    context: TurnEngineContext,
) => TrapEffectResult;

/**
 * The effect table — one row per `TrapType`, so a trap declared in
 * `trap-table.ts` and missing here is a compile error rather than a tile that
 * silently does nothing.
 */
const TRAP_EFFECTS: Record<TrapType, TrapEffect> = {
    [TrapType.Warp]: (_h, entity, context) => {
        context.addMessage(`${entity.speciesName} was warped to another location!`);
        return { warp: true };
    },
    [TrapType.Gust]: (_h, entity, context) => {
        context.addMessage(`A gust of wind blew ${entity.speciesName} away!`);
        return { warp: true };
    },
    [TrapType.Spin]: (h, entity, context) => h.status(entity, context, 'confusion'),
    [TrapType.Poison]: (h, entity, context) => h.status(entity, context, 'poison'),
    [TrapType.Slumber]: (h, entity, context) => h.status(entity, context, 'sleep'),
    [TrapType.Trip]: (h, entity, context) => h.trip(entity, context),
    [TrapType.Mud]: (h, entity, context) => h.mud(entity, context),
    [TrapType.Slow]: (h, entity, context) => h.slow(entity, context),
    [TrapType.Grimy]: (h, entity, context) => h.grimy(entity, context),
    [TrapType.Sticky]: (h, entity, context) => h.sticky(entity, context),
    [TrapType.Seal]: (h, entity, context) => h.seal(entity, context),
    [TrapType.PpZero]: (h, entity, context) => h.ppZero(entity, context),
    [TrapType.WonderTile]: (h, entity, context) => h.wonderTile(entity, context),
    [TrapType.Random]: (h, entity, context) => h.random(entity, context),
    [TrapType.Chestnut]: (_h, entity, context) => {
        context.addMessage(`A huge chestnut fell on ${entity.speciesName}!`);
        return { damage: BALANCE.trapChestnutDamage };
    },
    [TrapType.SelfDestruct]: (_h, entity, context) => {
        context.addMessage(`The trap exploded under ${entity.speciesName}!`);
        return {
            blast: {
                radius: BALANCE.trapSelfDestructRadius,
                fraction: BALANCE.trapSelfDestructHpFraction,
                min: BALANCE.trapBlastMinDamage,
            },
        };
    },
    [TrapType.Explosion]: (_h, entity, context) => {
        context.addMessage(`A huge explosion engulfed ${entity.speciesName}!`);
        return {
            blast: {
                radius: BALANCE.trapExplosionRadius,
                fraction: BALANCE.trapExplosionHpFraction,
                min: BALANCE.trapBlastMinDamage,
            },
        };
    },
    [TrapType.Summon]: (_h, _entity, context) => {
        const span = BALANCE.trapSummonMax - BALANCE.trapSummonMin + 1;
        const count = BALANCE.trapSummonMin + randInt(Math.max(1, span));
        context.addMessage('Enemies appeared out of nowhere!');
        return { summon: { count } };
    },
    [TrapType.Pokemon]: (_h, _entity, context) => {
        context.addMessage('The items on the floor turned into Pokémon!');
        return { summon: { count: BALANCE.trapPokemonMaxSpawns, fromItems: true } };
    },
    [TrapType.Pitfall]: (_h, entity, context) => {
        context.addMessage(`${entity.speciesName} fell through a hole in the floor!`);
        return { pitfall: true };
    },
    [TrapType.Trigger]: (_h, _entity, context) => {
        context.addMessage('The trap let out a piercing alarm!');
        return { alarm: true };
    },
};

/** What a Random Trap may fire: every hazard, no tiles, never itself. */
const RANDOM_TRAP_CHOICES: readonly TrapType[] = TRAP_DEFS.filter(
    def => def.kind === 'trap' && def.type !== TrapType.Random,
).map(def => def.type);
