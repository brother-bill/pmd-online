import { ITEM_CONFIGS, ItemCategory } from '../../../../shared/types/dungeon-item-types';
import { BALANCE } from '../../../../shared/config/balance.config';
import { EventBus, AppEvents } from '../../../../shared/events';
import { TrapType, TRAP_DEFS } from '../../../../shared/config/trap-table';
import { enemySpringsTrap } from '../../../../shared/config/trap-rules';
import { isEnemy } from './entity-queries';
import { DEFAULT_PMD_STAT_STAGES } from '../../../../shared/lib/pokemon-data';
import { pick, randInt } from '../../../../shared/lib/util/rng';
import { CombatResolver } from './combat-resolver';
import { noteStageRaises } from './stats-rose';
import { abilityAnchorsItem, abilityNamed, abilityResistsWarp, applyUnburdenOnItemLoss } from './ability-engine';
import type { DungeonTurnStore } from './dungeon-turn.store';
import type { PPTracker } from './pp-tracker';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { logLine, type LogLine } from '../../../../shared/lib/log-line/log-line';
import type { StatusEngine } from './status-engine';
import { resetTravelSpeed } from './travel-speed';
import { permanentTravelSpeed } from './iq-skills';
import { indefiniteItem, indefiniteTrap } from '../../../../shared/lib/items/indefinite-item';
import { who } from './log-ref';

/** Item a Grimy Trap turns whatever it grabbed into. */
const GRIMY_FOOD_ITEM = 'grimy_food';

/**
 * What a Grimy Trap may spoil: food only (Apples, Gummis, the Meal Box).
 * EoS: "No seed, berry, or drink may be affected by Grimy Trap." Without
 * this a +5 belly berry became +30 belly Grimy Food, a trap that paid.
 */
export function grimyCanSpoil(itemKey: string): boolean {
    return ITEM_CONFIGS[itemKey]?.category === ItemCategory.Food;
}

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
    /**
     * Grudge Trap: lay Grudge on a whole side of the floor. The handler has
     * no board, so it only names WHOSE side — the engine walks the entities.
     * `'foes'` is the hostile side of the board; `'stepperFoes'` is the side
     * opposing whoever sprang it (`BALANCE.grudgeTrapRelativeToStepper`).
     */
    grudge?: 'foes' | 'stepperFoes';
    /**
     * Statuses this trap actually LANDED on the stepper, and the stat-stage
     * / travel-speed deltas it actually applied.
     *
     * Reported, never re-rolled: in a party the trap travels as a resolved
     * outcome (doc 30 §1.2, `trapResolved`), because the seeded RNG streams
     * stop being in lockstep the moment the host resolves an enemy turn the
     * puppets never draw for — so a puppet re-running `mud()` would name a
     * different stat. Only what landed is here: `StatusEngine.apply` refuses
     * an immunity and `applyStatStageDeltas` clamps, and a receiving copy
     * told about a change that did not happen drifts by exactly that much.
     *
     * Everything else a trap does to the stepper — a sealed move, a drained
     * PP slot, a stuck or spoiled bag item — is deliberately absent: none of
     * it is replicated for ANY source today (an attack's Disable is not
     * either), and a trap is not the place to invent a second rule.
     */
    status?: string[];
    boosts?: Record<string, number>;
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
        const result = effect ? effect(this, entity, context) : {};
        // Suction Cups: nothing moves the holder from its tile. Stripped from the RESULT
        // rather than branched per trap, so it covers the Warp and Gust tiles
        // and whatever else later returns a warp — and so the trap still
        // fires, prints and counts as sprung. Only the displacement is
        // refused, which is exactly what the ability says.
        if (result.warp && abilityResistsWarp(entity)) {
            context.addMessage('dungeon.log.ability.suction-cups', {
                name: who(entity),
                ability: abilityNamed(entity, 'warpImmunity'),
            });
            return { ...result, warp: false };
        }
        return result;
    }

    // ─── Effects that live on the stepper or the bag ───

    /**
     * Apply pre-clamped stat-stage deltas and forward the log lines.
     * Hands back what LANDED (post-clamp), for the MP report.
     */
    private applyStages(
        entity: DungeonEntity,
        deltas: Record<string, number>,
        context: TurnEngineContext,
    ): Record<string, number> {
        const messages: LogLine[] = [];
        const applied = CombatResolver.applyStatStageDeltas(entity, deltas, messages);
        for (const message of messages) context.addMessage(message);
        noteStageRaises(context, entity, applied);
        return applied;
    }

    /** Mud Trap: one of the four combat stats loses a stage. */
    mud(entity: DungeonEntity, context: TurnEngineContext): TrapEffectResult {
        const stat = pick(['atk', 'def', 'spAtk', 'spDef'] as const);
        // WHICH stat is a seeded draw, so it rides the report rather than
        // being re-rolled by every peer (see TrapEffectResult.boosts).
        return { boosts: this.applyStages(entity, { [stat]: -BALANCE.trapMudStages }, context) };
    }

    /** Slow Trap: one travel-speed LEVEL down (doubles → normal → half). */
    slow(entity: DungeonEntity, context: TurnEngineContext): TrapEffectResult {
        return { boosts: this.applyStages(entity, { speed: -1 }, context) };
    }

    /**
     * Grimy Trap: 1 to `BALANCE.grimyTrapMaxItems` FOOD items in the bag
     * turn into Grimy Food, one unit each, each from a fresh random slot
     * (`grimyCanSpoil`: never a seed, berry, drink or anything not food,
     * as EoS). The count is rolled first, one seeded draw, and the trap
     * stops early when the bag runs out of food. Only the leader carries a
     * bag, so an enemy that steps on one is simply unlucky about nothing.
     *
     * ## "unusable permanently" — what this model does and does not give you
     *
     * The SUBSTITUTION is the EoS model and it is the one we keep. What the
     * trap takes is gone for good: nothing in the game turns Grimy Food back
     * into the Reviver Seed it used to be — not a Cleanse Orb, not a berry,
     * not leaving the floor. It survives a save and a sync by construction,
     * because the result is an ordinary item id (`grimy_food`) and not a
     * flag some schema has to learn.
     *
     * What it does NOT give you is the stronger reading: an item that keeps
     * its NAME and becomes a brick ("Grimy Oran Berry, unusable"). That is a
     * per-slot flag like `sticky`, and `sticky` is the measure of what it
     * costs: `InventoryItem`, the bag/storage/shop lists, `splitIntoStacks`,
     * `pmdBag`'s schema version and the run-collapse path all had to learn
     * about it. Every one of those is the item lane's, not this file's — so
     * if that reading is wanted, it is an item-lane ticket, not a change
     * here. The one thing this file would owe it is a call that sets the
     * flag instead of `convertRandomItem`.
     *
     * Grimy Food itself stays edible-with-a-risk (`grimyRisk`,
     * `BALANCE.grimyStatusChance`), which is also EoS: the punishment is
     * losing what you had, not gaining a rock.
     */
    grimy(entity: DungeonEntity, context: TurnEngineContext): TrapEffectResult {
        if (!entity.isPlayer) {
            context.addMessage(nothingHappened(entity));
            return {};
        }
        const count = 1 + randInt(BALANCE.grimyTrapMaxItems);
        let spoiledAny = false;
        for (let i = 0; i < count; i++) {
            const spoiled = this.store.convertRandomItem(GRIMY_FOOD_ITEM, grimyCanSpoil);
            if (!spoiled) break;
            spoiledAny = true;
            const name = ITEM_CONFIGS[spoiled]?.name ?? spoiled;
            context.addMessage('dungeon.log.trap.grimy', { item: name });
        }
        if (!spoiledAny) context.addMessage('dungeon.log.trap.nothing-to-spoil');
        return {};
    }

    /**
     * Sticky Trap: one STACK in the bag, or the stepper's own HELD item, is
     * glued down.
     *
     * The flag this sets is G5's (doc 30 §1.4), and G5 has landed, so the
     * trap has teeth: the stuck stack refuses to be used, thrown, given,
     * dropped, sold or deposited, it is marked as stuck in the bag, storage
     * and shop lists, it survives a save and a run collapse — and a Cleanse
     * Orb is the only way out of it.
     *
     * It sticks a SLOT, not every pile of that item: with 99 Oran Berries
     * and a 21 overflow stack, you lose one of the two.
     *
     * ## Whose item, and the one draw
     *
     * Same rule the Trip Trap learned on 2026-09-20: only the LEADER carries
     * the bag, so only the leader can lose a bag item to this. Everything
     * else risks what it is HOLDING — which is the EoS behaviour the wiki
     * describes ("held items never become sticky, although bag items do" is
     * about the bag's own copies of held items, not about a scarf already
     * tied on) and the half doc 30 §1.4 listed as missing. An enemy's held
     * item is explicitly out of scope, so a wild that steps on one is simply
     * unlucky about nothing.
     *
     * The roll is UNIFORM over candidate slots and is drawn exactly ONCE:
     * every clean bag slot counts as one, the stepper's clean held item as
     * `BALANCE.stickyTrapHeldItemWeight`. Bag slots are numbered first, so
     * with the held weight at 0 the draw is bit-for-bit what it was before
     * held items joined — a Sticky Trap costs the seeded stream one `randInt`
     * whatever it lands on, which is what keeps a party in sync (doc 10 §2).
     */
    sticky(entity: DungeonEntity, context: TurnEngineContext): TrapEffectResult {
        if (!entity.isPlayer && !entity.isAlly) {
            context.addMessage(nothingHappened(entity));
            return {};
        }
        const bagSlots = entity.isPlayer ? this.store.stickableSlots() : [];
        const heldWeight =
            entity.heldItem && !entity.heldItemSticky
                ? Math.max(0, Math.floor(BALANCE.stickyTrapHeldItemWeight))
                : 0;
        const total = bagSlots.length + heldWeight;
        if (total === 0) {
            context.addMessage(
                entity.isPlayer
                    ? logLine('dungeon.log.trap.nothing-to-stick')
                    : nothingHappened(entity),
            );
            return {};
        }
        const roll = randInt(total);
        if (roll < bagSlots.length) {
            const stuck = this.store.makeInventorySlotSticky(bagSlots[roll]);
            if (stuck) {
                context.addMessage('dungeon.log.trap.sticky-bag', {
                    item: ITEM_CONFIGS[stuck]?.name ?? stuck,
                });
            }
            return {};
        }
        const held = entity.heldItem as string;
        entity.heldItemSticky = true;
        // The scene writes the flag straight to the holder's roster entry,
        // the way it already does for an equip (doc 06 §3.5) — a run that
        // ends in a collapse still comes home with the item stuck on.
        EventBus.emit(AppEvents.HELD_ITEM_STICKY, { targetId: entity.id, sticky: true });
        context.addMessage('dungeon.log.trap.sticky-held', {
            item: ITEM_CONFIGS[held]?.name ?? held,
            name: who(entity),
        });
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
            context.addMessage('dungeon.log.trap.nothing-to-seal', { name: who(entity) });
            return {};
        }
        const move = pick(candidates);
        entity.stats.sealedMoves = [...sealed, move];
        context.addMessage('dungeon.log.trap.sealed', {
            name: who(entity),
            move,
        });
        return {};
    }

    /** PP-Zero Trap: one move is drained to 0 PP. */
    ppZero(entity: DungeonEntity, context: TurnEngineContext): TrapEffectResult {
        const slots = this.ppTracker?.getMoveSlotsForEntity(entity.id) ?? [];
        const usable = slots.filter(slot => slot.currentPp > 0);
        if (usable.length === 0) {
            context.addMessage('dungeon.log.trap.no-pp-to-lose', { name: who(entity) });
            return {};
        }
        const move = pick(usable).name;
        this.ppTracker?.drainPP(entity.id, move);
        context.addMessage('dungeon.log.trap.pp-zero', { name: who(entity), move });
        return {};
    }

    /**
     * Wonder Tile: every stat change the stepper is carrying is wiped, and
     * so is every status condition a TILE is allowed to cure (doc 07 §5).
     *
     * The second half landed 2026-09-20. Before it, the tile was stat-only:
     * you could walk onto a Wonder Tile asleep, confused and badly poisoned
     * and walk off it asleep, confused and badly poisoned, which is what
     * "wonder tiles should reset status conditions" was reporting.
     *
     * What it will NOT cure is the EoS exception the owner named — poison,
     * bad poison, burn and Leech Seed need an item, and a boon the stepper
     * put on itself (Protect, the screens, Safeguard, Mist) is not an
     * affliction to shake off. The rule and the reason per status live in
     * `curableByWonderTile`, not in a switch here.
     *
     * It fires for whoever stands on it — the tile is scenery, not an
     * ambush — so an enemy can walk its own paralysis off one too.
     */
    wonderTile(entity: DungeonEntity, context: TurnEngineContext): TrapEffectResult {
        entity.stats.statStages = { ...DEFAULT_PMD_STAT_STAGES };
        // Back to the body's own level: Time Tripper is not a change to undo.
        resetTravelSpeed(entity.stats, permanentTravelSpeed(entity.stats));
        context.addMessage('dungeon.log.trap.wonder-tile', { name: who(entity) });
        context.addMessage('dungeon.log.trap.stats-nullified', { name: who(entity) });
        this.statusEngine.clearWonderTileCurable(entity, (key, params) =>
            context.addMessage(key, params),
        );
        return {};
    }

    /**
     * Random Trap: fires some OTHER trap's effect. Tiles and Random itself
     * are excluded — a Wonder Tile boon from a hazard would be a strange
     * gift, and self-recursion would be a hang.
     *
     * Sprung by a WILD Pokémon it also never picks a trap a wild Pokémon
     * cannot spring by stepping on it (`enemySpringsTrap`: Summon, Pokémon,
     * Trigger), or the Random Trap would be the back door to the corridor
     * that keeps refilling itself (owner 2026-12-02). Still exactly one
     * seeded draw either way.
     *
     * A wild stepper only gets here when `trapEnemiesSpring` let it spring
     * the Random Trap itself, and then the list is never empty. Called
     * straight for one with every wild flag off, nothing happens and nothing
     * is drawn, rather than firing `undefined`.
     */
    random(entity: DungeonEntity, context: TurnEngineContext): TrapEffectResult {
        const choices = isEnemy(entity) ? RANDOM_TRAP_CHOICES.filter(enemySpringsTrap) : RANDOM_TRAP_CHOICES;
        if (choices.length === 0) return {};
        const choice = pick(choices);
        context.addMessage('dungeon.log.trap.random', { trap: indefiniteTrap(choice) });
        return this.applyTrapEffect(choice, entity, context);
    }

    /**
     * Trip Trap: the stepper drops something on the floor.
     *
     * WHOSE something is the whole rule, and it was wrong until 2026-09-20:
     * this reached straight into `store` — the LEADER's Treasure Bag —
     * whoever tripped. A Rattata on the far side of the room stepping on a
     * Trip Trap emptied a slot of your bag and scattered it at the Rattata's
     * feet ("Rattata tripped and dropped a Reviver Seed!"), because the bag
     * is the only inventory this handler could see and nothing checked that
     * the tripper owned it. Traps started firing for every entity on
     * 2026-09-14; this is what that let through.
     *
     * EoS: only the leader carries the bag, so only the leader loses a bag
     * item. Everything else drops what it is HOLDING, and an empty-handed
     * mob just trips.
     */
    trip(entity: DungeonEntity, context: TurnEngineContext): TrapEffectResult {
        // Sticky Hold: a Trip Trap cannot knock the held item loose (its line
        // in pmd-ability-effects.ts). The LEADER's bag is not a held item, so a Sticky
        // Hold leader still drops from the bag — the ability guards what the
        // Pokémon is carrying in its hands, which is what `heldItem` is.
        if (!entity.isPlayer && entity.heldItem && abilityAnchorsItem(entity)) {
            context.addMessage('dungeon.log.ability.sticky-hold', {
                name: who(entity),
                ability: abilityNamed(entity, 'itemAnchor'),
            });
            return {};
        }
        const droppedKey = entity.isPlayer ? this.store.dropRandomItem() : this.dropHeldItem(entity);
        if (droppedKey) {
            context.addMessage('dungeon.log.trap.tripped-drop', {
                name: who(entity),
                item: indefiniteItem(droppedKey),
            });
            // An ally's hand is a roster slot: the scene saves the emptied
            // slot on `ITEM_TAKEN`, the event a take and an Item Master meal
            // raise (`TurnEngine.useHeldItemIfNeeded`). Without it the roster
            // entry still named the item, so the ally came back holding it on
            // the next floor or reload while the copy on the floor could be
            // picked up: a dupe (#5850, in-game report 2026-12-06). A mob's
            // hand is no roster slot, and the leader dropped from the bag.
            if (entity.isAlly && !entity.isPlayer) {
                EventBus.emit(AppEvents.ITEM_TAKEN, { targetId: entity.id, itemKey: droppedKey });
            }
            // Unburden: empty hands, quicker feet. Held items only — the
            // leader shed a BAG item, and a bag is not what Unburden is about
            // (and the leader is still carrying the other nineteen things).
            if (!entity.isPlayer && applyUnburdenOnItemLoss(entity)) {
                context.addMessage('dungeon.log.ability.unburden', {
                    name: who(entity),
                    ability: abilityNamed(entity, 'unburdenSpeed'),
                });
            }
            return { droppedItemKey: droppedKey };
        }
        context.addMessage('dungeon.log.trap.tripped', { name: who(entity) });
        return {};
    }

    /**
     * Shake an ally's or a mob's held item loose; null when it holds none —
     * or when what it holds is STUCK (doc 30 §1.4). A Sticky Trap that could
     * be undone by tripping over the next one would be no trap at all, and
     * `dropRandomItem` already skips stuck piles on the bag side, so this is
     * the same rule on the other inventory.
     */
    private dropHeldItem(entity: DungeonEntity): string | null {
        const held = entity.heldItem;
        if (!held || entity.heldItemSticky) return null;
        entity.heldItem = null;
        return held;
    }

    /**
     * Apply a status through the StatusEngine (immunities, messages).
     * Reported only when it actually LANDED — an immunity, a Safeguard or a
     * duplicate refuses, and a peer told about a status that was refused
     * here would carry one this floor never applied.
     */
    status(
        entity: DungeonEntity,
        context: TurnEngineContext,
        type: 'sleep' | 'poison' | 'confusion',
    ): TrapEffectResult {
        const landed = this.statusEngine.apply(entity, type, (key, params) =>
            context.addMessage(key, params),
        );
        return landed ? { status: [type] } : {};
    }
}

/** Every trap's "you were spared" line, in one place. */
const nothingHappened = (entity: DungeonEntity): LogLine =>
    logLine('dungeon.log.trap.nothing-happened', { name: who(entity) });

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
        context.addMessage('dungeon.log.trap.warped', { name: who(entity) });
        return { warp: true };
    },
    [TrapType.Gust]: (_h, entity, context) => {
        context.addMessage('dungeon.log.trap.gust', { name: who(entity) });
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
        context.addMessage('dungeon.log.trap.chestnut', { name: who(entity) });
        return { damage: BALANCE.trapChestnutDamage };
    },
    [TrapType.SelfDestruct]: (_h, entity, context) => {
        context.addMessage('dungeon.log.trap.self-destruct', { name: who(entity) });
        return {
            blast: {
                radius: BALANCE.trapSelfDestructRadius,
                fraction: BALANCE.trapSelfDestructHpFraction,
                min: BALANCE.trapBlastMinDamage,
            },
        };
    },
    [TrapType.Explosion]: (_h, entity, context) => {
        context.addMessage('dungeon.log.trap.explosion', { name: who(entity) });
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
        context.addMessage('dungeon.log.trap.summon');
        return { summon: { count } };
    },
    [TrapType.Pokemon]: (_h, _entity, context) => {
        context.addMessage('dungeon.log.trap.pokemon');
        return { summon: { count: BALANCE.trapPokemonMaxSpawns, fromItems: true } };
    },
    [TrapType.Pitfall]: (_h, entity, context) => {
        context.addMessage('dungeon.log.trap.pitfall', { name: who(entity) });
        return { pitfall: true };
    },
    [TrapType.Trigger]: (_h, _entity, context) => {
        context.addMessage('dungeon.log.trap.alarm');
        return { alarm: true };
    },
    /**
     * Grudge Trap (doc 30 §1.2): a whole side of the floor turns spiteful.
     * Nothing happens to the stepper and nothing happens now — the price is
     * paid later, one move at a time, every time a cursed Pokémon is felled.
     *
     * Who it catches when an ENEMY springs it is the one ruling this trap
     * needed, and it is a BALANCE knob rather than a branch here: see
     * `grudgeTrapRelativeToStepper`.
     */
    [TrapType.Grudge]: (_h, _entity, context) => {
        context.addMessage('dungeon.log.trap.grudge');
        return { grudge: BALANCE.grudgeTrapRelativeToStepper ? 'stepperFoes' : 'foes' };
    },
};

/** What a Random Trap may fire: every hazard, no tiles, never itself. */
const RANDOM_TRAP_CHOICES: readonly TrapType[] = TRAP_DEFS.filter(
    def => def.kind === 'trap' && def.type !== TrapType.Random,
).map(def => def.type);
