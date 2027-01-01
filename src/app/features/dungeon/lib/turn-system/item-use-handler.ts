import { fillsBellyWhenEaten, gummiDungeonBelly, getItemDef, isExclusiveItem, isThrowOnlyItem } from '../../../../shared/config/item-registry';
import { raisePermanently } from './entity-stats-factory';
import type {
    ItemCategoryId,
    ItemDef,
    ItemEffect,
    RoomEffect,
} from '../../../../shared/config/item-registry';
import { EventBus, AppEvents } from '../../../../shared/events';
import { MAX_LEVEL } from '../../../../shared/types/pokemon';
import { itemNeedsPartyTarget } from '../../../../shared/lib/items/item-target';
import { indefiniteItem } from '../../../../shared/lib/items/indefinite-item';
import { staysInBag } from '../../../../shared/lib/items/stays-in-bag';
// `pmdGenerations` is gone from here on purpose: the learnset read the TM
// path used to do inline is `canLearnMove` now (inside `teachMoveFromTm`,
// which the town's item use asks too), so the bag menu's "can't learn it"
// row and this file's refusal ask one function (doc 03 §5).
import { applyLevelUpsWithSummary, bankedLevel, isLevelCapped, teachMoveFromTm, xpForLevel } from '../progression';
import type { DownedTeammate, DungeonTurnStore } from './dungeon-turn.store';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { StatusType } from '../../../../shared/types/status';
import type { GridPosition } from '../../../../shared/types/grid';
import type { PPTracker } from './pp-tracker';
import type { StatusEngine } from './status-engine';
import { hasAfflictingStatus, hasStatus, isAffliction, isEmbargoed, isHealBlocked, isMuzzled, statusBeamKey } from './status-engine';
import { magicRoomActive } from './floor-conditions';
import { isCalmShopkeeper, isEnemy } from './entity-queries';
import { heldBonuses, heldItemSilenced } from './held-item-gate';
import { raiseTimedTravelSpeedTo } from './travel-speed';
import {
    iqHealMultiplier,
    iqSurvivalist,
    iqThrowDamageMultiplier,
    iqPierceHurler,
    iqItemCatcher,
    iqItemMaster,
    iqNatureGifter,
    takeBerryBoost,
    ITEM_MASTER_HEAL_HP_FRACTION,
} from './iq-skills';
import { moveInForme } from '../../../../shared/lib/pokemon-data';
import { chance, pick } from '../../../../shared/lib/util/rng';
import { emitColumn, emitStatusBeam } from '../sheets/column-vfx';
import { chebyshev, DIRECTION_OFFSETS } from '../../../../shared/lib/grid/grid-util';
import { digTunnel } from './wall-dig';
import {
    isCatchableThrow,
    isSupportiveEffect,
    itemThrowPath,
    thrownItemRest,
    throwerFlight,
    throwRangeOf,
} from './item-throw-path';
import { exclusiveItemOfKind } from '../exclusive/exclusive-mechanics';
import { throwReach, turnedThrowPath, type ThrowReach } from '../exclusive/exclusive-throw-guard';
import { tileRefusesFloorItem } from '../dungeon-state';
import { BALANCE } from '../../../../shared/config/balance.config';
import { boostRoom } from '../../../../shared/lib/permanent-boosts/boost-limits';
import { RangeResolver } from './range-resolver';
import { reachFor } from './movement-corners';
import { CombatResolver } from './combat-resolver';
import { noteStageRaises } from './stats-rose';
import { isTradeable } from '../../../../shared/lib/items/item-trade';
import { logLine, type AddMessage, type LogLine } from '../../../../shared/lib/log-line/log-line';
import {
    abilityBerryHealFraction,
    abilityBerryRepeatTurns,
    abilityBerryScalar,
    abilityNamed,
    abilityUnnervesEater,
    type TeamAbility,
} from './ability-engine';
import { statLabel } from '../../../../shared/lib/log-line/stat-label';
import type { PeerItemFlight, ReplicatedHit } from '../../../multiplayer/lib/protocol';
import { markSupport } from './replicated-hits';
import { ITEM_THROW_LAUNCH_MS, itemThrowFlightMs } from '../item-throw-animation';
import type { Direction8 } from '../../../../shared/types/grid';
import { who } from './log-ref';
import { revealFloorMap } from './reveal-floor-map';
import { moveRankPpBonus } from './body-move-ranks';
import { runLookalikeEffect } from './lookalike-effects';
import type { ItemResolution } from '../../../multiplayer/lib/item-resolution';


/**
 * Executes item effects from the data-driven registry (design doc 06 §4).
 * One executor per ItemEffect kind; using and throwing share them —
 * a thrown Sleep Seed feeds its eat effect to the target, PMD-style.
 * Pure logic, no Phaser.
 */
/** Effect kinds a thrown item may deliver TO a teammate (no friendly fire). */
/**
 * The room orbs that work by putting a STATUS on every foe, and which one.
 * A table rather than a chain of `if`s so a new orb of this shape is one
 * row here plus one registry row — and so the three read as one family,
 * which is what they are.
 */
const ROOM_STATUS: Record<'confuse-foes' | 'hold-foes' | 'sleep-foes', StatusType> = {
    'confuse-foes': 'confusion',
    'hold-foes': 'petrified',
    'sleep-foes': 'sleep',
};

/**
 * What a mouthful of Grimy Food can leave behind (doc 30 §1.2). One draw
 * from this list, whatever its length — see the call site for why that
 * matters to the seeded stream.
 */
const GRIMY_STATUSES: readonly StatusType[] = ['poison', 'sleep', 'muzzled'];

/**
 * The bag categories a Muzzled Pokémon cannot get to its mouth (doc 30
 * §1.1, G4d): food, berries, seeds, drinks and Gummis. An ORB is not eaten
 * and a TM is not eaten, so both still work — Muzzled is "cannot eat", not
 * "cannot use items", and the difference is the whole reason it is a
 * separate state from the Embargo the shipped move data names elsewhere.
 *
 * By CATEGORY rather than by effect kind, because the question is what the
 * thing IS: a Reviver Seed heals nobody and is still a seed you swallow,
 * and an Escape Orb restores belly to nobody and is still an orb you smash.
 * Gummis are filed under `food`, so they are covered without a row.
 */
const EATEN_CATEGORIES: readonly ItemCategoryId[] = ['food', 'berry', 'seed', 'drink'];

/**
 * How an item's effect reached a body, for the berry abilities (#6486):
 * `eaten` from the bag, from its own hand or thrown into its mouth;
 * `shared`, a share of the leader's berry (Nature Gifter), which is not a
 * berry this body ate; `again`, Cud Chew's second helping.
 */
type EatenAs = 'eaten' | 'shared' | 'again';

/**
 * Unnerve: the foe whose nerve keeps `eater` from eating this item, or
 * undefined. Berries and seeds only, as the main series' Berries; a food,
 * a drink or a Gummi is eaten in spite of it.
 */
function unnervedBy(def: ItemDef, eater: DungeonEntity, context: TurnEngineContext): TeamAbility | undefined {
    if (def.category !== 'berry' && def.category !== 'seed') return undefined;
    return abilityUnnervesEater(eater, context.getFloorBodies?.() ?? []);
}

/**
 * Cheek Pouch: the extra HP this berry gives `eater`, before the cap at its
 * maximum: a share of its max HP, rounded down and at least 1. 0 for any
 * other item, without the ability, and under Heal Block.
 */
function cheekPouchHeal(def: ItemDef, eater: DungeonEntity): number {
    if (def.category !== 'berry' || isHealBlocked(eater)) return 0;
    const fraction = abilityBerryHealFraction(eater);
    return fraction > 0 ? Math.max(1, Math.floor(eater.stats.maxHp * fraction)) : 0;
}

/** HP an eaten item gives `eater` on top of its own effect, and the ability or bag item it comes from. */
interface EatingHeal {
    readonly source: string;
    readonly amount: number;
}

/**
 * What `eater` gets back for eating `def` itself, beyond the item's own
 * effect, in order: Cheek Pouch's share for a berry, then a bag item's flat
 * HP for anything eaten or drunk (doc 88 §8 EX-6h, `berryHeal`): Explorers
 * of Sky's `APPLES_AND_BERRIES_ITEM_IDS` holds every seed, drink, Gummi and
 * food it has, which are these categories here. `missing` is the HP still to
 * fill, which the two share. Nothing under Heal Block. Reads no RNG.
 */
function eatingHeals(def: ItemDef, eater: DungeonEntity, missing: number): EatingHeal[] {
    const heals: EatingHeal[] = [];
    let room = missing;
    const add = (source: string, amount: number): void => {
        const healed = Math.min(amount, room);
        if (healed <= 0) return;
        room -= healed;
        heals.push({ source, amount: healed });
    };
    const pouch = cheekPouchHeal(def, eater);
    if (pouch > 0) add(abilityNamed(eater, 'berryHeal'), pouch);
    if (EATEN_CATEGORIES.includes(def.category) && !isHealBlocked(eater)) {
        const item = exclusiveItemOfKind(eater.stats, 'berryHeal');
        if (item !== undefined) add(item, BALANCE.exclusiveItems.berryHealHp);
    }
    return heals;
}

/**
 * Cud Chew: book the berry `eater` just ate to work again. Counted down at
 * the end of each of its own turns, this one's included, so the tuned one
 * turn lands at the end of the next. A later berry replaces the booking.
 */
function scheduleCudChew(def: ItemDef, eater: DungeonEntity): void {
    if (def.category !== 'berry') return;
    const afterTurns = abilityBerryRepeatTurns(eater);
    if (afterTurns === undefined) return;
    eater.cudChew = { itemKey: def.id, turnsLeft: afterTurns + 1 };
}

/**
 * Does this Pokémon's held item make everything it throws pierce?
 * (Pierce Band, doc 06 §2.) A lookup and never a stored flag, so the answer
 * changes the instant the item does. Never for a Klutz holder (`heldBonuses`).
 */
export function thrownPierceFromHeldItem(entity: DungeonEntity): boolean {
    return heldBonuses(entity)?.thrownPierce === true;
}

/**
 * What this Pokémon's held item multiplies its thrown damage by (Pierce Band,
 * doc 06 §3.9): a share more for each level above
 * `BALANCE.pierceBandThrowFromLevel`, 1 for every other item and for Klutz.
 */
export function thrownDamageFromHeldItem(entity: DungeonEntity): number {
    const perLevel = heldBonuses(entity)?.thrownDamagePerLevel ?? 0;
    return 1 + perLevel * Math.max(0, entity.stats.level - BALANCE.pierceBandThrowFromLevel);
}

/** A Pokémon on the thrower's side: the leader, an ally, a teammate's mirror. */
const isTeammate = (entity: DungeonEntity): boolean =>
    entity.isRemotePeer === true || entity.isAlly || entity.isPlayer;

/**
 * Who catches a throw, if anybody. An item that does nothing on hit is caught
 * by the first teammate it reaches (`isCatchableThrow`). Anything else is
 * caught only by an Item Catcher (IQ) who is the first body on the line;
 * without the skill it hits them like it hits anyone.
 */
export function throwCatcher(def: ItemDef, targets: readonly DungeonEntity[]): DungeonEntity | undefined {
    if (isCatchableThrow(def)) return targets.find(isTeammate);
    const first = targets[0];
    return first && isTeammate(first) && iqItemCatcher(first) ? first : undefined;
}

/**
 * What a thrown item does to whoever it hits: the item's own damage, which
 * Power Pitcher IQ and a held Pierce Band raise. Read off the THROWER's body,
 * so on the floor host it is the thrower's sheet (its IQ skills, held item and
 * level) that decides it (doc 55 ticket 8).
 */
export function thrownItemDamage(def: ItemDef, thrower: DungeonEntity): number {
    return Math.round((def.throwable?.damage ?? 0) * iqThrowDamageMultiplier(thrower) * thrownDamageFromHeldItem(thrower));
}

/** "<who> used the <what>!" — the line every orb and room effect opens with. */
const usedItem = (user: DungeonEntity, item: string): LogLine =>
    logLine('dungeon.log.item.used', { name: who(user), item });

/**
 * Effects representable by itemUsed without owner-only bag/PP/save state.
 * Never a `lookalike` (doc 06 §3.12): each variant's effect block decides
 * where it resolves. The Wander Gummi is the one lookalike on an ordinary
 * kind (`apply-status`), and the host resolves it as it would a Blinker Seed.
 */
export function hostResolvesItem(def: ItemDef): boolean {
    return def.effect.kind === 'heal-hp' || def.effect.kind === 'apply-status' ||
        (def.effect.kind === 'room-effect' && def.effect.effect in ROOM_STATUS);
}

/**
 * What the floor host's board takes a thrown item's hit for (doc 55 ticket
 * 8): an enemy or an escort. A player-side body is its owner's.
 */
function isHostResolvedTarget(target: DungeonEntity): boolean {
    return !target.isPlayer && !target.isRemotePeer;
}

/** One body as a thrown item found it — what its hit is measured against. */
interface BodyState {
    hp: number;
    level: number;
    statuses: Set<string>;
    stages: Record<string, number>;
    position: GridPosition;
}

function bodyState(body: DungeonEntity): BodyState {
    return {
        hp: body.stats.hp,
        level: body.stats.level,
        statuses: new Set((body.statuses ?? []).map(status => status.type)),
        stages: { ...(body.stats.statStages as unknown as Record<string, number>) },
        position: { ...body.position },
    };
}

/** The wire's account of one thrown-item hit: what changed, measured. */
function hitFrom(body: DungeonEntity, before: BodyState, damage: number, fainted: boolean): ReplicatedHit {
    const hit: ReplicatedHit = body.id.startsWith('escort-')
        ? { targetEscortId: body.id, damage }
        : { targetEnemyId: body.id, damage };
    const after = new Set<string>((body.statuses ?? []).map(entry => entry.type));
    const status = [...after].filter(type => !before.statuses.has(type));
    if (status.length > 0) hit.status = status;
    // A thrown cure, or a status the new one superseded: gone on every copy.
    const cured = [...before.statuses].filter(type => !after.has(type));
    if (cured.length > 0) hit.cured = cured;
    if (body.stats.level !== before.level) hit.levelAfter = body.stats.level;
    const stages = body.stats.statStages as unknown as Record<string, number>;
    const boosts: Record<string, number> = {};
    for (const [key, stage] of Object.entries(before.stages)) {
        if (stages[key] !== stage) boosts[key] = stages[key] - stage;
    }
    if (Object.keys(boosts).length > 0) hit.boosts = boosts;
    // An overkill's clamp to 0 is not a heal.
    const healed = fainted ? 0 : body.stats.hp - (before.hp - damage);
    if (healed > 0) hit.heal = healed;
    const { x, y } = body.position;
    if (x !== before.position.x || y !== before.position.y) {
        hit.displacement = { from: before.position, to: { x, y } };
    }
    hit.hpAfter = Math.max(0, body.stats.hp);
    if (fainted) hit.fainted = true;
    return markSupport(hit);
}

/** What the floor host's board made of one thrown item (`resolveHostThrow`). */
export interface HostThrowResolution {
    /** The flight on the host's board: thrower's tile → where it stopped. */
    flight: PeerItemFlight;
    /** One hit per body the host owns on the line, in flight order. */
    hits: ReplicatedHit[];
    /** Enemies it knocked out, in the order they fell. */
    defeats: string[];
}

/** One of the leader's throws, for the floor host to resolve (`sendThrow`). */
export interface HostThrowRequest {
    itemKey: string;
    /** The thrower's body: the scene reads its `CombatSheet` off it. */
    thrower: DungeonEntity;
    direction: Direction8;
    /** Swing start → the item leaving the hand (the whirl). */
    hitDelayMs: number;
}

/**
 * A throw that met nothing the floor host owns (the floor, a wall, a catch,
 * a body), as its whirl starts (`announceThrow`): where it really flies, and
 * how long the whirl holds it. Its thrower resolves it, so this is the cue
 * that lets every other screen play it in the thrower's order.
 */
export interface LocalThrowCue {
    itemKey: string;
    direction: Direction8;
    flight: PeerItemFlight;
    /** Swing start → the item leaving the hand (the whirl). */
    hitDelayMs: number;
}

/**
 * How a host-resolved throw ended for its thrower: its outcome was drawn,
 * the host refused it, or no answer came in time.
 */
export type HostThrowSettlement = 'drawn' | 'refused' | 'lost';

/**
 * Where a host-resolved throw that met nothing on the host's board came to
 * rest (doc 55 ticket 8): the end of its flight, when the host said it
 * landed. Its THROWER puts it down there — the one client whose bag it left,
 * so the drop is ordered exactly once. Undefined for a throw that hit
 * something, or vanished.
 */
export function thrownItemRestingAt(item: {
    flight?: PeerItemFlight;
    hits?: readonly ReplicatedHit[];
    log: readonly LogLine[];
}): GridPosition | undefined {
    if (!item.flight || (item.hits?.length ?? 0) > 0) return undefined;
    return item.log.some(line => line.key === 'dungeon.log.item.throw-landed') ? { ...item.flight.to } : undefined;
}

/** A throw on its way to the floor host. Settles once its outcome is drawn. */
export interface HostThrowTicket {
    settled: Promise<HostThrowSettlement>;
}

export class ItemUseHandler {
    /** Installed only on host-combat floors. Bag validation/spending stays here. */
    partyItemsEnabled?: () => boolean;
    sendUse?: (itemKey: string, user: DungeonEntity, resolve: boolean) => void;
    /** Host-combat floors: a throw at a host-owned body goes here (`throwViaHost`). */
    sendThrow?: (request: HostThrowRequest) => HostThrowTicket | null;
    /** Our goods may not reach another player (`TurnEngine.goodsClosed`). */
    goodsClosed?: () => boolean;
    /** A party floor: a throw resolved here goes on the wire as it starts. */
    announceThrow?: (cue: LocalThrowCue) => void;

    /** Synchronous: the caller holds this action's private RNG stream. */
    resolveHostUse(itemKey: string, user: DungeonEntity, context: TurnEngineContext, resolve = true): ItemResolution {
        const def = getItemDef(itemKey);
        const result: ItemResolution = { hits: [], self: {}, log: [] };
        if (!def) return result;
        const say = (key: string | LogLine, params?: Parameters<TurnEngineContext['addMessage']>[1]) =>
            result.log.push(typeof key === 'string' ? logLine(key, params) : key);
        const effect = def.effect;
        /** What eating it gives on top, as `afterEating` gives it on the owner's own board. */
        const eatenToo = (missing: number): void => {
            for (const heal of eatingHeals(def, user, missing)) {
                say('dungeon.log.ability.healed-by', { name: who(user), ability: heal.source, amount: heal.amount });
                result.self.heal = (result.self.heal ?? 0) + heal.amount;
            }
        };
        if (resolve && effect.kind === 'heal-hp') {
            // Ripen, Cheek Pouch and the bag, read off the eater's sheet as the
            // owner's own board reads them (`executeSync`, `afterEating`).
            const ripen = this.berryScalar(def, user, 'eaten', say);
            const missing = user.stats.maxHp - user.stats.hp;
            const amount = Math.max(0, Math.min(Math.round(effect.amount * iqHealMultiplier(user) * ripen), missing));
            say('dungeon.log.item.heal-hp', { name: who(user), item: def.name, amount });
            result.self.heal = amount;
            eatenToo(missing - amount);
        } else if (resolve && effect.kind === 'apply-status') {
            // The actor is a detached mirror, including for the host's own use.
            if (this.statusEngine?.apply(user, effect.status, say)) result.self.status = [effect.status];
            eatenToo(user.stats.maxHp - user.stats.hp);
        } else if (resolve && effect.kind === 'room-effect' && effect.effect in ROOM_STATUS) {
            say(usedItem(user, def.name));
            const status = ROOM_STATUS[effect.effect as keyof typeof ROOM_STATUS];
            for (const enemy of this.getRoomEnemies(user, context)) {
                if (!this.statusEngine?.apply(enemy, status, say)) continue;
                result.hits.push(markSupport({ targetEnemyId: enemy.id, damage: 0, status: [status], hpAfter: enemy.stats.hp }));
            }
            if (result.hits.length === 0) say('story.dungeon.item.orb-no-effect');
        } else {
            // Owner-only effects (belly, PP, teaching, permanent stats) have
            // already happened locally. Only their use/eat cue is shared.
            say(EATEN_CATEGORIES.includes(def.category) ? 'dungeon.log.item.ate' : 'dungeon.log.item.used', {
                name: who(user), item: def.name,
            });
        }
        return result;
    }

    constructor(
        private readonly store: DungeonTurnStore,
        private ppTracker?: PPTracker,
        private statusEngine?: StatusEngine,
        /** Missed throws land as floor items (doc 06 §3.6). */
        private dungeonState?: {
            getTileStateAt(
                x: number,
                y: number,
            ): { hasItem?: { pickedUp: boolean }; hasStairs?: object } | undefined;
            setItemAt(x: number, y: number, itemKey: string, count?: number): void;
        },
    ) {}

    /**
     * Use a bag item. `targetId` is the party member the bag menu picked
     * (owner, 2026-09-21) — absent means the user, which is every flow that
     * existed before the picker.
     *
     * `chosenMove` is the SECOND thing the bag menu may have picked (owner,
     * 2026-09-22): which move an Elixir tops up. It arrives as a value and
     * never as a callback, because the pick has to happen BEFORE the action
     * commits — an item use is one committed action for turn order, the same
     * convention confusion follows when it rewrites a direction at commit
     * time. Absent means "nobody chose", and every effect that could use one
     * falls back to the automatic pick it has always made: an AI ally's use,
     * a thrown Leppa Berry, a peer's supportive throw landing on us.
     */
    async useItem(
        itemKey: string,
        entity: DungeonEntity,
        context: TurnEngineContext,
        targetId?: string,
        chosenMove?: string,
    ): Promise<boolean> {
        if (!this.hasItem(itemKey, context)) return false;
        const def = getItemDef(itemKey);
        if (!def) {
            context.addMessage('dungeon.log.item.unknown');
            return false;
        }

        if (isThrowOnlyItem(def)) return false;

        // Embargo (doc 30 §1.1): the USER's state, where Muzzled below is
        // the eater's — "can't use items" is a fact about whose hand is in
        // the bag. So an embargoed leader cannot feed its partner either,
        // and a leader feeding an embargoed partner is not refused: that
        // partner is not the one using anything. Same refusal shape as the
        // muzzle: no item spent, no turn spent.
        if (this.itemsShut(entity, def.name, context)) return false;

        const target = this.resolveUseTarget(def, entity, context, targetId);
        if (!target) return false;

        // Muzzled (doc 30 §1.1, G4d): the one gate, on the one path that
        // means "put this in your mouth". Deliberately NOT in `throwItem`:
        // throwing a Sleep Seed at a foe is the foe eating it, and a muzzle
        // on your own face has nothing to say about that. Refused without
        // spending the item or the turn — `useItem`'s `false` is already the
        // "that did not happen" answer every caller handles.
        //
        // The muzzle checked is the EATER's, which is the target the bag menu
        // picked and not necessarily the one holding the bag: "cannot eat" is
        // a fact about a mouth, so a muzzled leader can still feed an Oran
        // Berry to the partner, and a muzzled PARTNER refuses one held out to
        // them. With no target picked the two are the same Pokémon, which is
        // this gate exactly as it shipped.
        if (EATEN_CATEGORIES.includes(def.category) && isMuzzled(target)) {
            context.addMessage('dungeon.log.status.muzzled.blocked', {
                name: who(target),
                item: def.name,
            });
            return false;
        }

        // Unnerve (#6486): a foe's nerve is on the same mouth, and refused the
        // same way, nothing spent.
        const nerve = unnervedBy(def, target, context);
        if (nerve) {
            context.addMessage('dungeon.log.ability.unnerved', {
                name: who(target),
                item: def.name,
                source: who(nerve.holder),
                ability: nerve.ability,
            });
            return false;
        }

        // A stat at its limit takes no more vitamins or Life Seeds: refused
        // like the two above, nothing spent.
        if (this.boostIsFull(def, target, context)) return false;

        const sendUse = this.partyItemsEnabled?.() ? this.sendUse : undefined;
        if (sendUse && target === entity && hostResolvesItem(def)) {
            this.store.removeFromInventory(itemKey, 1, { used: true });
            // Belly is owner-local: the host resolves the berry's HP or the
            // seed's status, never this team's belly, so it fills here.
            this.fillBellyFromEating(def, context);
            sendUse(itemKey, entity, true);
            // The host resolved the berry; when it comes back is this body's.
            scheduleCudChew(def, entity);
            this.boostFromBerry(def, entity, context);
            await this.shareNatureGift(def, entity, entity, context);
            return true;
        }

        // The EATER is both user and target: `restore-pp`, `teach-move`,
        // `iq-gain` and the rest read only `target`, and the two kinds that
        // read `user` (`damage`'s facing tile, `escape`'s exit column) never
        // take a party target, so for them this is still `entity, entity`.
        const used = await this.execute(def.effect, def, target, target, context, chosenMove);
        if (used) {
            this.store.removeFromInventory(itemKey, 1, { used: true });
            // A taught move is the roster's the moment its disc is gone, not
            // at the next checkpoint (player report 2026-12-04, Calm Mind).
            if (def.effect.kind === 'teach-move') context.moveTaught?.(target);
            this.fillBellyFromEating(def, context);
            sendUse?.(itemKey, entity, false);
            // Orb flash etc. — the scene resolves and plays the particle
            if (def.particle) {
                EventBus.emit(AppEvents.PLAY_PARTICLE, { key: def.particle, mode: 'once' });
            }
            await this.shareNatureGift(def, entity, target, context);
        }
        return used;
    }

    /** Would this vitamin or Life Seed do nothing for `target`, whose stat is at its limit? Says so. */
    private boostIsFull(def: ItemDef, target: DungeonEntity, context: TurnEngineContext): boolean {
        const { effect } = def;
        if (effect.kind !== 'permanent-stat') return false;
        if (boostRoom(target.speciesName, effect.stat, target.stats.permanentBoosts?.[effect.stat]) > 0) return false;
        context.addMessage('dungeon.log.item.boost-max', {
            name: who(target),
            item: def.name,
            stat: statLabel(effect.stat),
        });
        return true;
    }

    /**
     * The little belly every berry, seed and drink gives as it is eaten
     * (`BALANCE.eatenItemBelly`, Explorers of Sky's +5; `fillsBellyWhenEaten`
     * says which). Called once per bag use from `useItem` and nowhere in
     * `execute`: Nature Gifter re-runs `execute` per ally and would multiply
     * it, and Item Master's held-item eat is an ally's, whose mouth is not the
     * team's belly. The team has ONE belly (the store's), so a berry fed to a
     * partner from the bag fills it, as an Apple fed to a partner does. The
     * line reports what the belly actually gained, and says nothing when the
     * belly was already full.
     */
    private fillBellyFromEating(def: ItemDef, context: TurnEngineContext): void {
        if (!fillsBellyWhenEaten(def)) return;
        const gained = this.store.restoreBelly(BALANCE.eatenItemBelly);
        if (gained > 0) context.addMessage('dungeon.log.item.belly-side', { amount: gained });
    }

    /**
     * Nature Gifter IQ (`iqNatureGifter`): a berry or seed the LEADER ate for
     * itself also works on every living local ally that needs it. Only the
     * effects a teammate may be handed (`isSupportiveEffect`), so a Sleep
     * Seed eaten by mistake puts nobody else to sleep. Each ally prints its
     * own line, which is how the player sees whom it reached. A teammate's
     * Pokémon is a mirror whose owner decides its HP, so it is left out.
     */
    private async shareNatureGift(
        def: ItemDef,
        user: DungeonEntity,
        eater: DungeonEntity,
        context: TurnEngineContext,
    ): Promise<void> {
        if (eater !== user || !eater.isPlayer || !iqNatureGifter(eater)) return;
        if (def.category !== 'berry' && def.category !== 'seed') return;
        if (!isSupportiveEffect(def.effect.kind)) return;
        for (const ally of context.getAllAllies?.() ?? []) {
            if (ally === eater || ally.isRemotePeer || ally.stats.hp <= 0) continue;
            if (!this.itemNeeded(def.effect, ally, false)) continue;
            // A share of the leader's berry, not a berry this ally ate.
            await this.execute(def.effect, def, ally, ally, context, undefined, 'shared');
        }
    }

    /**
     * Item Master IQ (`iqItemMaster`): an AI ally eats the item it is HOLDING,
     * on its own turn, when it needs it — a healing berry once its HP is at
     * `ITEM_MASTER_HEAL_HP_FRACTION` or below, a cure for a condition it has,
     * a Leppa Berry for a move out of PP. The item leaves its hand, never the
     * bag, and a stuck one stays put (a sticky item cannot be used, doc 30
     * §1.4). True means it ate and its turn is spent; the caller persists the
     * emptied slot. Embargo and a muzzle refuse it, as they refuse the bag.
     */
    async useHeldItem(entity: DungeonEntity, context: TurnEngineContext): Promise<boolean> {
        if (!entity.isAlly || !iqItemMaster(entity)) return false;
        const itemKey = entity.heldItem;
        if (!itemKey || entity.heldItemSticky) return false;
        const def = getItemDef(itemKey);
        if (!def || !EATEN_CATEGORIES.includes(def.category) || !isSupportiveEffect(def.effect.kind)) return false;
        if (!this.itemNeeded(def.effect, entity, true)) return false;
        if (isEmbargoed(entity) || isMuzzled(entity)) return false;
        // Klutz will not eat what it holds, and a foe's Unnerve keeps it from
        // eating at all (#6486); either way the berry stays in its hand.
        if (heldItemSilenced(entity) || unnervedBy(def, entity, context)) return false;
        if (magicRoomActive(context.getFloorConditions?.() ?? [])) return false;
        // The heal and PP lines already say who ate what; a cure's lines
        // name only the condition, so the berry is named first.
        if (def.effect.kind === 'cure-status') {
            context.addMessage('dungeon.log.item.ate', { name: who(entity), item: def.name });
        }
        if (!(await this.execute(def.effect, def, entity, entity, context))) return false;
        entity.heldItem = null;
        return true;
    }

    /**
     * Bug Bite and Pluck (Explorers of Sky's `TryEatItem`): `eater` eats the
     * food it took, at once and inside the strike's own stream, so nothing
     * here waits. `isHelpfulFood` has judged the item. A wild Pokémon has no
     * Belly, IQ or roster entry, so what feeds those is only eaten.
     */
    eatTaken(def: ItemDef, eater: DungeonEntity, context: TurnEngineContext): void {
        const { effect } = def;
        if (effect.kind === 'damage' || effect.kind === 'teach-move') return;
        const teamOnly = effect.kind === 'heal-belly' || effect.kind === 'iq-gain' || effect.kind === 'permanent-stat';
        if (teamOnly && isEnemy(eater)) return;
        this.executeSync(effect, def, eater, eater, context);
    }

    /**
     * Would this supportive effect do anything for `entity`? `pinch` is Item
     * Master's stricter bar: a heal waits for low HP, a PP item for a move
     * that is out and a cure berry for a condition it cures, where Nature
     * Gifter's share only skips a teammate it would do nothing for.
     */
    private itemNeeded(effect: ItemEffect, entity: DungeonEntity, pinch: boolean): boolean {
        switch (effect.kind) {
            case 'heal-hp':
                return pinch
                    ? entity.stats.hp <= Math.ceil(entity.stats.maxHp * ITEM_MASTER_HEAL_HP_FRACTION)
                    : entity.stats.hp < entity.stats.maxHp;
            case 'cure-status': {
                // Its guard is worth a share on its own, but not Item Master's
                // own berry: that one waits for the condition.
                if (effect.guard && !pinch) return true;
                if (effect.statuses === 'all') return hasAfflictingStatus(entity);
                const present = entity.statuses ?? [];
                return effect.statuses.some(status => present.some(p => p.type === status));
            }
            case 'restore-pp': {
                const slots = this.ppTracker?.getMoveSlotsForEntity(entity.id) ?? [];
                return slots.some(slot => (pinch ? slot.currentPp <= 0 : slot.currentPp < slot.maxPp));
            }
            default:
                return false;
        }
    }

    /**
     * Who eats it (owner, 2026-09-21).
     *
     * `itemNeedsPartyTarget` is the SAME predicate the bag menu asks before
     * it offers a picker, so an id arriving for an item that has no
     * per-Pokémon target is ignored rather than honoured — a Blast Seed
     * still goes off in front of the user no matter what the action carried.
     *
     * A target that is no longer there is refused out loud and the item is
     * NOT consumed: between opening the picker and the turn resolving, an
     * ally can faint, be recruited away or leave with a departing peer, and
     * silently feeding the Max Elixir to the leader instead would spend it
     * on the one Pokémon the player just chose not to.
     *
     * A peer's Pokémon is never a candidate — it is a cosmetic mirror that
     * presence re-clamps within a tick (doc 10 §2 owner authority), so any
     * effect applied here would be a lie. Throwing is still how you help one.
     */
    private resolveUseTarget(
        def: ItemDef,
        user: DungeonEntity,
        context: TurnEngineContext,
        targetId?: string,
    ): DungeonEntity | null {
        if (!targetId || targetId === user.id || !itemNeedsPartyTarget(def)) return user;
        const ally = (context.getAllAllies?.() ?? []).find(member => member.id === targetId);
        if (!ally || ally.isRemotePeer || ally.stats.hp <= 0) {
            context.addMessage('dungeon.log.item.target-gone');
            return null;
        }
        return ally;
    }

    /**
     * Would throwing `itemKey` now only fly into a calm shopkeeper? Nothing
     * hits him (owner 2026-12-29), so the engine refuses the throw before
     * the item or the turn is spent. The flight is `throwItem`'s own; a
     * confused thrower's is not known yet, so it is not asked.
     */
    throwStopsAtShopkeeper(itemKey: string, entity: DungeonEntity, context: TurnEngineContext): boolean {
        const def = getItemDef(itemKey);
        if (!def || !this.hasItem(itemKey, context) || hasStatus(entity, 'confusion')) return false;
        const pierce =
            (def.throwable?.pierce ?? false) || iqPierceHurler(entity) || thrownPierceFromHeldItem(entity);
        const { path, targets, stoppedByShopkeeper } = itemThrowPath(
            def, entity.position, entity.direction, entity.id, context, pierce, throwerFlight(entity),
        );
        return stoppedByShopkeeper && targets.length === 0 && !this.downedTeammateOnPath(def, path, targets);
    }

    /**
     * Would throwing `itemKey` now hand it to a teammate player while our
     * goods may not reach one (`goodsClosed`)? The engine refuses that throw
     * before the item or the turn is spent, as it does one at the calm
     * shopkeeper. A confused thrower's flight is not known yet: `throwItem`
     * then lets it pass the teammate by. A Reviver Seed for a fallen
     * teammate is a rescue, not a gift, and stays open.
     */
    throwGivesToTeammate(itemKey: string, entity: DungeonEntity, context: TurnEngineContext): boolean {
        const def = getItemDef(itemKey);
        if (!this.goodsClosed?.() || !def || !this.hasItem(itemKey, context) || hasStatus(entity, 'confusion')) return false;
        const pierce =
            (def.throwable?.pierce ?? false) || iqPierceHurler(entity) || thrownPierceFromHeldItem(entity);
        const { path, targets } = itemThrowPath(
            def, entity.position, entity.direction, entity.id, context, pierce, throwerFlight(entity),
        );
        return !this.downedTeammateOnPath(def, path, targets) && this.pastTeammates(def, targets).length < targets.length;
    }

    /** `onLine` as it is, or without the teammate players a throw would give `def` to while our goods are closed. */
    private pastTeammates(def: ItemDef, onLine: DungeonEntity[]): DungeonEntity[] {
        if (!this.goodsClosed?.()) return onLine;
        const helps = def.throwable?.applyEffectOnHit === true && isSupportiveEffect(def.effect.kind);
        const gives = helps || throwCatcher(def, onLine)?.isRemotePeer === true;
        return gives ? onLine.filter(target => !target.isRemotePeer) : onLine;
    }

    /**
     * Ammunition aims at the nearest foe ahead; other items follow facing.
     * Piercing throws continue down the aimed line. Doc 06 §3.2.
     */
    async throwItem(
        itemKey: string,
        entity: DungeonEntity,
        context: TurnEngineContext,
    ): Promise<boolean> {
        if (!this.hasItem(itemKey, context)) return false;
        const def = getItemDef(itemKey);
        if (!def) return false;
        // The Egg stays in the bag (doc 91 §8): thrown, it lands on a floor
        // the run leaves behind, and an Egg not carried out is lost. So does
        // a client's box, which whoever picked it up would keep. Both are
        // held on to, as a refused throw (Embargo's) holds on to its item.
        if (staysInBag(itemKey, this.store.inventory(), this.store.clientBoxes?.())) {
            context.addMessage('dungeon.log.egg.kept', { item: def.name });
            return false;
        }
        // An exclusive item works from the bag and is never thrown (doc 88
        // §3): refused like the Egg, nothing spent.
        if (isExclusiveItem(itemKey)) {
            context.addMessage('dungeon.log.item.exclusive', { item: def.name });
            return false;
        }

        // Embargo covers the throw as well (doc 30 §1.1): a throw is the
        // other half of the bag menu's "use", and a Blast Seed hurled at a
        // foe is exactly the item use the move exists to shut. Checked
        // before the flight is even computed, so nothing is spent.
        if (this.itemsShut(entity, def.name, context)) return false;

        // Confusion (EoS): the item may fly off in a random direction. The
        // thrower turns to face it, so the flight, the sprite and the
        // `direction` a co-op host is sent all agree.
        const flail = context.confusedThrowDirection?.(entity);
        if (flail) entity.direction = flail;

        const itemName = def.name;
        // Three ways to pierce, ORed: the ammunition's own shape, the Pierce
        // Hurler IQ skill, and the Pierce Band in the thrower's hand (doc 06
        // §2). The band is read live off `heldItem` — same idiom as the
        // status-immunity hook — so giving it away mid-floor takes the
        // pierce with it.
        const pierce =
            (def.throwable?.pierce ?? false) ||
            iqPierceHurler(entity) ||
            thrownPierceFromHeldItem(entity);
        // Gap Prober IQ lets a thrown item fly over allies to reach a foe, and
        // the bag's Long Toss and Slip Scarf change a flight too (EX-6f).
        const gifts = throwerFlight(entity);
        const { path, targets: reachable, landing } = itemThrowPath(
            def, entity.position, entity.direction, entity.id, context, pierce, gifts,
        );
        const onLine = this.pastTeammates(def, reachable);
        // A Reviver Seed thrown at the body (doc 10 §5, owner 2026-09-21 —
        // "just throw the reviver seed at the corpse"). A downed teammate is
        // NOT an entity on anybody's grid, so `targets` can never contain
        // one: the flight has to be asked about the shared downed list
        // separately, and the seed stops at the first body it reaches.
        const body = this.downedTeammateOnPath(def, path, onLine);
        // A teammate CATCHES a throw that does nothing on hit (doc 06 §3.6,
        // owner 2026-09-25): the first one it reaches takes it, and the
        // flight ends there. Nothing earlier on a piercing line was touched
        // by it either — that is what "does nothing on hit" means. Item
        // Catcher IQ catches the rest too, but only as the FIRST body the
        // flight reaches: a seed that already went off on a foe ahead of it
        // is not there to catch.
        const catcher = body ? undefined : throwCatcher(def, onLine);
        // The bag's guards (doc 88 §8 EX-6c): a holder the throw does not
        // touch, or that sends it back. After the catch, which is no hit.
        const reach = body || catcher ? { reached: onLine, turned: [] } : throwReach(onLine);
        const targets = reach.reached;
        const rest = targets.length === 0 ? this.throwRest(def, path, reach, throwRangeOf(def, gifts), entity, context) : undefined;
        const bouncedOff = reach.turned.find(turn => turn.bounced)?.holder;

        // Host-combat floor (doc 55 ticket 8): a throw that reaches anything
        // the floor host owns is the host's to resolve. A body, a catch and a
        // miss stay here — they are about bags and teammates, which are ours.
        const sendThrow = this.partyItemsEnabled?.() ? this.sendThrow : undefined;
        if (sendThrow && !body && !catcher && targets.some(isHostResolvedTarget)) {
            return this.throwViaHost(itemKey, def, entity, targets, context, sendThrow);
        }

        context.addMessage('dungeon.log.item.threw', {
            name: who(entity),
            item: itemName,
        });
        const from = { ...entity.position };
        // A bounced item flies to its holder first, and from there to `rest`.
        const stop = bouncedOff?.position ?? rest ?? landing;
        const to = body ? { x: body.x, y: body.y } : catcher ? { ...catcher.position } : stop;
        // Before our own flight starts, not after it: the drop it ends in is
        // reported at the landing, and a teammate who heard of the item first
        // saw it appear on the floor with no throw (playtest 2026-10-06).
        this.announceThrow?.({
            itemKey,
            direction: entity.direction,
            flight: { from, to: { ...to }, pierce, impactMs: Math.round(itemThrowFlightMs(from, to)) },
            hitDelayMs: ITEM_THROW_LAUNCH_MS,
        });
        // Scene plays the arc/pierce tween along the flight path (doc 06 §3.6)
        const fly = async (leg: { from: GridPosition; to: GridPosition; hits?: GridPosition[] }): Promise<void> => {
            const animations: Promise<void>[] = [];
            EventBus.emit(AppEvents.ITEM_THROWN, {
                itemKey,
                ...leg,
                pierce,
                animate: animation => { animations.push(animation); },
            });
            await Promise.all(animations);
        };
        await fly({
            from,
            to,
            // Where it bursts on the way: every body it reaches, unless a
            // catch or a body ends it (those are not hits).
            hits: body || catcher ? undefined : targets.map(target => ({ ...target.position })),
        });
        if (bouncedOff && rest && chebyshev(rest, bouncedOff.position) > 0) await fly({ from: to, to: rest });
        this.sayTurned(def.name, reach, context);
        if (body) {
            // The seed breaks on the body rather than landing as loot: it is
            // spent here and the SCENE turns it into the host-ordered revive
            // (and refunds it if the host says they are already up).
            this.store.removeFromInventory(itemKey, 1, { used: true });
            context.addMessage('dungeon.log.party.peer-revive-sent', {
                item: indefiniteItem(itemKey),
                name: body.name,
            });
            EventBus.emit(AppEvents.PEER_REVIVE_REQUEST, {
                peerId: body.peerId,
                itemKey,
                thrown: true,
            });
            return true;
        }
        if (targets.length === 0) {
            // Nothing in the flight path: the item lands on the last open
            // tile — for a straight throw that's the tile hugging the wall
            // it smacked into (doc 06 §3.6), not thin air.
            //
            // Out of the bag and narrated BEFORE the drop is announced: in a
            // party a drop the floor host can never receive is refunded by
            // the ITEM_DROPPED listener (#6482), which needs the bag to have
            // let go of it already and its line to follow the landing's.
            this.store.removeFromInventory(itemKey, 1, { used: true });
            // Ball Fetch (#6486, part 13): a team's miss comes back to an
            // empty-handed holder instead of landing or being lost. Never
            // announced as a drop, so nothing is refunded or replicated.
            if (context.fetchMissedThrow?.(itemKey, entity, rest ?? landing)) return true;
            context.addMessage(
                rest
                    ? logLine('dungeon.log.item.throw-landed', { item: itemName })
                    : logLine('dungeon.log.item.throw-vanished'),
            );
            if (rest) {
                this.dungeonState!.setItemAt(rest.x, rest.y, itemKey, 1);
                EventBus.emit(AppEvents.ITEM_DROPPED, { ...rest, itemKey, fromBag: true });
            }
            return true;
        }

        if (catcher) return this.catchThrow(itemKey, itemName, catcher, path, entity, context);

        // The first teammate a supportive item reaches carries it (#6482):
        // that hit's intent is the one a co-op refund pays it back on. A
        // second teammate down a piercing line is reached by the same item.
        // Out of the bag first, so such a refund (the scene's PEER_ITEM_HIT
        // listener) finds the bag without it.
        this.store.removeFromInventory(itemKey, 1, { used: true });
        let carried = false;
        for (const target of targets) {
            // A remote teammate mirror is cosmetic — presence re-clamps it
            // within a tick, so local effects are lies. Supportive throws
            // instead ride an intent to the OWNER, who applies the real
            // effect (doc 10 §2 owner authority). Thrown damage at peers
            // stays out (friendly-fire policy undecided).
            if (target.isRemotePeer) {
                carried = this.throwAtTeammate(def, itemKey, target, context, !carried) || carried;
                continue;
            }
            // Orbs activate through Use, not Throw. A hit used to consume the
            // orb with no outcome line because it has no throwable effect.
            if (def.category === 'orb' && !def.throwable?.applyEffectOnHit) {
                context.addMessage('story.dungeon.item.orb-thrown', {
                    name: who(target),
                });
            }
            if (def.throwable?.damage) {
                await this.dealDamage(target, thrownItemDamage(def, entity), entity, context, itemName);
            }
            if (def.throwable?.applyEffectOnHit) {
                await this.execute(def.effect, def, entity, target, context);
                // Item-inflicted enemy statuses ride the same replication
                // channel as move-inflicted ones (doc 10 §2.1) — otherwise
                // a non-host's sleep seed slept the enemy locally only
                if (
                    def.effect.kind === 'apply-status' &&
                    !target.isPlayer &&
                    !target.isAlly
                ) {
                    context.reportEnemyItemEffect?.(target.id, [def.effect.status]);
                }
                // …and so does the guard a cure berry left on it.
                if (def.effect.kind === 'cure-status' && def.effect.guard && !target.isPlayer && !target.isAlly) {
                    context.reportEnemyItemEffect?.(target.id, [def.effect.guard]);
                }
            }
        }
        return true;
    }

    /**
     * A thrown item reached a remote teammate's mirror. Supportive throws
     * ride an intent to the OWNER, who applies the real effect (doc 10 §2
     * owner authority); anything else bounces off.
     */
    private throwAtTeammate(
        def: ItemDef,
        itemKey: string,
        target: DungeonEntity,
        context: TurnEngineContext,
        carries: boolean,
    ): boolean {
        if (def.throwable?.applyEffectOnHit && isSupportiveEffect(def.effect.kind)) {
            // Narrated before the hit is announced: a hit the floor host can
            // never receive is refunded by the scene's PEER_ITEM_HIT
            // listener (#6482), and its line follows this one.
            context.addMessage('dungeon.log.item.throw-hit', {
                item: def.name,
                name: who(target),
            });
            EventBus.emit(AppEvents.PEER_ITEM_HIT, {
                peerEntityId: target.id,
                itemKey,
                ...(carries ? { fromBag: true as const } : {}),
            });
            return true;
        }
        context.addMessage('dungeon.log.item.throw-bounced', {
            item: def.name,
            name: who(target),
        });
        return false;
    }

    /**
     * The thrower's half of a host-resolved throw (doc 55 ticket 8). The item
     * leaves the bag at decision time, as PP does for a strike; a teammate on
     * the line is still reached from here. Then the throw goes to the floor
     * host, and what it did to anything else — flight, numbers, statuses, a
     * warp, the log — lands when its outcome does (`sendThrow`). Nothing is
     * rolled here.
     *
     * A refusal hands the item back: the host says the throw never happened.
     * A silence does not, because a late outcome still lands on every copy.
     * (A host whose board had nothing on the line answers with where the item
     * came to rest; the scene puts it down, `thrownItemRestingAt`.)
     */
    private async throwViaHost(
        itemKey: string,
        def: ItemDef,
        entity: DungeonEntity,
        targets: readonly DungeonEntity[],
        context: TurnEngineContext,
        send: NonNullable<ItemUseHandler['sendThrow']>,
    ): Promise<boolean> {
        this.store.removeFromInventory(itemKey, 1, { used: true });
        // The throw's own intent carries the item, so no teammate hit does.
        for (const target of targets) {
            if (target.isRemotePeer) this.throwAtTeammate(def, itemKey, target, context, false);
        }
        const ticket = send({ itemKey, thrower: entity, direction: entity.direction, hitDelayMs: ITEM_THROW_LAUNCH_MS });
        const settled: HostThrowSettlement = ticket ? await ticket.settled : 'refused';
        if (settled !== 'drawn') {
            context.addMessage('dungeon.log.party.throw-lost', { name: who(entity), item: def.name });
        }
        // Refused (or never sent): the item comes back, and says so (#6482).
        // A full bag cannot take it, and that is said too. Lost (no answer in
        // time, or the floor ended) is not refunded here: a late outcome
        // still lands, and the floor's end refunds what never reached the
        // host (the scene's `refundUnsentItems`).
        if (settled === 'refused') {
            const back = this.store.addToInventory(itemKey, 1, { returned: true, unused: true });
            context.addMessage(back ? 'dungeon.log.mp.refunded' : 'dungeon.log.mp.refund-full', { item: def.name });
        }
        return true;
    }

    /**
     * FLOOR HOST: a thrown item, resolved from the thrower's body (doc 55
     * ticket 8) — on a mirror its `CombatSheet` was folded onto, standing on
     * its ordered tile and facing the way it threw. The flight is this
     * board's: the same `itemThrowPath` the thrower's own screen walks, with
     * the sheet's pierce and the thrower's flight (`throwerFlight`). Each body the host owns on it (an
     * enemy, an escort) takes the hit for real: the item's damage (Power
     * Pitcher read off the sheet) and its on-hit effect, through the same
     * executors a local throw uses. A player-side body is skipped — its
     * owner's, and the thrower already reached it.
     *
     * Synchronous on purpose: the caller holds the action's private RNG
     * stream (`resolvePartyThrow`). Lines go to `context.addMessage` and
     * nothing is defeated here — the fallen are returned, and the ordered
     * `enemyDefeated` that follows does the rest on every screen. The item
     * is never put down here: with nothing on the line, the flight ends on
     * its resting tile and the thrower drops it.
     */
    resolveHostThrow(itemKey: string, thrower: DungeonEntity, context: TurnEngineContext): HostThrowResolution {
        const from = { ...thrower.position };
        const def = getItemDef(itemKey);
        if (!def) return { flight: { from, to: from, pierce: false }, hits: [], defeats: [] };
        const pierce =
            (def.throwable?.pierce ?? false) || iqPierceHurler(thrower) || thrownPierceFromHeldItem(thrower);
        const gifts = throwerFlight(thrower);
        const { path, targets: onLine, landing } = itemThrowPath(
            def, from, thrower.direction, thrower.id, context, pierce, gifts,
        );
        const reach = throwReach(onLine);
        const targets = reach.reached;
        context.addMessage('dungeon.log.item.threw', { name: who(thrower), item: def.name });
        this.sayTurned(def.name, reach, context);
        const flightTo = (to: GridPosition): PeerItemFlight => ({
            from, to: { ...to }, pierce, impactMs: Math.round(itemThrowFlightMs(from, to)),
        });
        if (targets.length === 0) {
            const rest = this.throwRest(def, path, reach, throwRangeOf(def, gifts), thrower, context);
            context.addMessage(rest
                ? logLine('dungeon.log.item.throw-landed', { item: def.name })
                : logLine('dungeon.log.item.throw-vanished'));
            return { flight: flightTo(rest ?? landing), hits: [], defeats: [] };
        }
        const hits: ReplicatedHit[] = [];
        const defeats: string[] = [];
        for (const target of targets.filter(isHostResolvedTarget)) {
            const before = bodyState(target);
            let damage = 0;
            if (def.category === 'orb' && !def.throwable?.applyEffectOnHit) {
                context.addMessage('story.dungeon.item.orb-thrown', { name: who(target) });
            }
            if (def.throwable?.damage) {
                damage = thrownItemDamage(def, thrower);
                this.woundWithItem(target, damage, thrower, context, def.name);
            }
            const faint = (): true => {
                target.stats.hp = 0;
                context.addMessage('dungeon.log.combat.fainted', { name: who(target) });
                if (!target.isAlly) defeats.push(target.id);
                return true;
            };
            let fainted = before.hp > 0 && target.stats.hp <= 0 && faint();
            if (!fainted && def.throwable?.applyEffectOnHit && def.effect.kind !== 'damage' && def.effect.kind !== 'teach-move') {
                const hp = target.stats.hp;
                this.executeSync(def.effect, def, thrower, target, context);
                // A lookalike's hurt (the Oren Berry) is part of the hit: its
                // damage on the wire, and a knock-out the host's like any.
                if (def.effect.kind === 'lookalike' && target.stats.hp < hp) {
                    damage += hp - target.stats.hp;
                    fainted = hp > 0 && target.stats.hp <= 0 && faint();
                }
            }
            hits.push(hitFrom(target, before, damage, fainted));
        }
        // A piercing throw a bag item sent back ends its flight on that holder.
        const bouncedOff = reach.turned.find(turn => turn.bounced)?.holder;
        return { flight: flightTo(bouncedOff?.position ?? landing), hits, defeats };
    }

    /**
     * Where a throw that hit nobody comes to rest: the nearest tile that can
     * hold it, back from the end of its flight, or from where a bag's guard
     * sent it (`turnedThrowPath`). Undefined when nothing can hold it.
     */
    private throwRest(
        def: ItemDef,
        path: readonly GridPosition[],
        reach: ThrowReach,
        range: number,
        thrower: DungeonEntity,
        context: TurnEngineContext,
    ): GridPosition | undefined {
        const tiles = turnedThrowPath(path, reach, {
            arc: def.throwable?.arc ?? false,
            range,
        });
        return this.restOn(tiles, thrower, context);
    }

    /**
     * The tile of `flight` a thrown item comes to rest on, from its end back.
     * Only the thrower's own tile can be a wall (a Ghost in the rock whose
     * throw went nowhere), and nothing is left in there: it goes to the
     * nearest floor the leader can walk to (`TurnEngineContext.wallDropTile`),
     * and is not lost when the flight had no room for it either.
     */
    private restOn(
        flight: readonly GridPosition[],
        thrower: DungeonEntity,
        context: TurnEngineContext,
    ): GridPosition | undefined {
        if (!this.dungeonState) return undefined;
        const rest = thrownItemRest(flight, pos => tileRefusesFloorItem(this.dungeonState!.getTileStateAt(pos.x, pos.y)));
        const end = rest ?? flight[0];
        if (!end || context.isWalkable(end)) return rest;
        return context.wallDropTile?.(end, thrower) ?? rest;
    }

    /** One line for each holder a bag item kept the throw off (doc 88 §8 EX-6c). */
    private sayTurned(item: string, { turned }: ThrowReach, context: TurnEngineContext): void {
        for (const { holder, item: guard, bounced } of turned) {
            context.addMessage(
                bounced ? 'dungeon.log.item.exclusive-throw-bounce' : 'dungeon.log.item.exclusive-throw-guard',
                { name: who(holder), guard, item },
            );
        }
    }

    /**
     * A teammate caught the thrown item. Exactly ONE bag ends up with it.
     *
     * A local ally shares our bag, so a catch is the item staying where it
     * was: nothing is spent, only the turn.
     *
     * A remote teammate's bag lives on THEIR client, so the item cannot be
     * written into it from here. It leaves our bag and lands as a real floor
     * item at their feet, addressed to them — the same `ITEM_DROPPED` a miss
     * makes, with the catcher named. Their client picks it up through the
     * ordinary pickup and claim (`TurnEngine.catchThrownItem`), which is
     * what makes it transfer once: the host orders the drop exactly once and
     * the tile is claimed exactly once, so no retry, echo or race can put it
     * in two bags. If their bag is full, or they never get the event, it is
     * still on the floor for anyone to pick up — never lost.
     *
     * Landing backtracks off a tile that already holds an item, exactly as a
     * miss does, rather than overwriting what the teammate is standing on.
     */
    private catchThrow(
        itemKey: string,
        itemName: string,
        catcher: DungeonEntity,
        path: readonly GridPosition[],
        thrower: DungeonEntity,
        context: TurnEngineContext,
    ): boolean {
        if (!catcher.isRemotePeer) {
            context.addMessage('dungeon.log.item.throw-caught', {
                name: who(catcher),
                item: itemName,
            });
            return true;
        }
        const reach = path.findIndex(
            p => p.x === catcher.position.x && p.y === catcher.position.y,
        );
        const flight = reach < 0 ? path : path.slice(0, reach + 1);
        const rest = this.restOn(flight, thrower, context);
        // Handed on, not used: whoever has it now counts the use.
        this.store.removeFromInventory(itemKey);
        if (!rest) {
            context.addMessage('dungeon.log.item.throw-vanished');
            return true;
        }
        // Narrated before the drop is announced, whose refund line (a drop
        // the floor host can never receive, #6482) follows it. An item that
        // cannot change hands (doc 100 §4.8) is nobody's catch: it lands on
        // the thrower's own floor, and the drop's listener says so.
        const passes = isTradeable(itemKey);
        context.addMessage(
            passes
                ? logLine('dungeon.log.item.throw-passed', { name: who(catcher), item: itemName })
                : logLine('dungeon.log.item.throw-landed', { item: itemName }),
        );
        this.dungeonState!.setItemAt(rest.x, rest.y, itemKey, 1);
        EventBus.emit(AppEvents.ITEM_DROPPED, {
            ...rest,
            itemKey,
            ...(passes ? { catcherEntityId: catcher.id } : {}),
            fromBag: true,
        });
        return true;
    }

    // ─── effect executors (doc 06 §4) ───

    /**
     * Use a reviving item on a DOWNED teammate, chosen in the bag (doc 10
     * §5, owner 2026-09-21 — "use and choose a teammate"). No range gate:
     * the picker is the aim.
     *
     * The seed is spent HERE — the bag is this handler's business — and the
     * intent is the scene's, because only it can talk to the floor host and
     * only it can put the seed back when the host refuses. `false` means
     * nothing was spent: no such item, not a reviving one, or that teammate
     * is not on the store's downed list (the bag menu only offers bodies that
     * are, so this is the race-with-a-revive guard rather than the UI's).
     *
     * Deliberately NOT gated by Muzzled (doc 30 §1.1), on the same reading
     * `throwItem` already takes: the seed goes in the TEAMMATE's mouth, and a
     * muzzle on your own face has nothing to say about that. `useItem` is the
     * path that means "eat this yourself", and that is where the gate lives.
     *
     * Embargo DOES gate it: that one is about the hand in the bag, not the
     * mouth, and `user` is whose hand it is. Optional because the leader is
     * the only one who can reach this path, and a caller that does not say
     * so is simply not asking.
     */
    useReviveOnTeammate(
        itemKey: string,
        peerId: string,
        context: TurnEngineContext,
        user?: DungeonEntity,
    ): boolean {
        if (!this.hasItem(itemKey, context)) return false;
        const def = getItemDef(itemKey);
        if (!def || def.effect.kind !== 'revive') return false;
        if (user && this.itemsShut(user, def.name, context)) return false;
        const body = this.store.downedTeammates().find(p => p.peerId === peerId);
        if (!body) return false;
        this.store.removeFromInventory(itemKey, 1, { used: true });
        context.addMessage('dungeon.log.party.peer-revive-sent', {
            item: indefiniteItem(itemKey),
            name: body.name,
        });
        EventBus.emit(AppEvents.PEER_REVIVE_REQUEST, { peerId, itemKey });
        return true;
    }

    /**
     * The first fallen teammate this throw reaches, if the item can revive
     * one at all. Undefined for every other item and every throw that hits a
     * standing body first — a live target is closer to the thrower than a
     * body further down the same line, so the entity wins that tie.
     */
    private downedTeammateOnPath(
        def: ItemDef,
        path: readonly GridPosition[],
        targets: readonly DungeonEntity[],
    ): DownedTeammate | undefined {
        if (def.effect.kind !== 'revive') return undefined;
        const downed = this.store.downedTeammates();
        if (downed.length === 0) return undefined;
        // path[0] is the thrower's own tile — a seed dropped on your own feet
        // revives nobody.
        for (let step = 1; step < path.length; step++) {
            const tile = path[step];
            const hitsEntityHere = targets.some(
                t => t.position.x === tile.x && t.position.y === tile.y,
            );
            if (hitsEntityHere) return undefined;
            const body = downed.find(p => p.x === tile.x && p.y === tile.y);
            if (body) return body;
        }
        return undefined;
    }

    /**
     * Apply a teammate's thrown supportive item to OUR live player — the
     * receiving end of the itemHitPeer intent. The thrower already paid
     * the item; only the effect lands here.
     *
     * A REVIVE is deliberately not in `isSupportiveEffect`: a standing
     * teammate cannot be revived, so a seed that hits one bounces (the line
     * the thrower already gets), and the downed case never comes through here
     * — it has no entity to hit and rides PEER_REVIVE_REQUEST instead.
     */
    async applyPeerThrownItem(
        itemKey: string,
        target: DungeonEntity,
        context: TurnEngineContext,
    ): Promise<boolean> {
        const def = getItemDef(itemKey);
        // The SENDER's rule, re-asked on arrival: only an item that goes off
        // on whoever it hits may be applied here. A stale or forged
        // `itemHitPeer` naming an Apple must not make us eat it — a thrown
        // Apple is caught into the bag instead (`isCatchableThrow`).
        if (!def?.throwable?.applyEffectOnHit || !isSupportiveEffect(def.effect.kind)) {
            return false;
        }
        return this.execute(def.effect, def, target, target, context);
    }

    private async execute(
        effect: ItemEffect,
        def: ItemDef,
        user: DungeonEntity,
        target: DungeonEntity,
        context: TurnEngineContext,
        /** The move the player chose for a single-move PP item, if they did. */
        chosenMove?: string,
        /** How the effect reached `target` (`EatenAs`); an eat unless said. */
        how: EatenAs = 'eaten',
    ): Promise<boolean> {
        const name = def.name;
        if (effect.kind === 'damage') {
            // Eaten/used blast items hit the tile in front of the user
            const offset = DIRECTION_OFFSETS[user.direction];
            const frontTarget =
                target !== user
                    ? target
                    : offset
                      ? context.getEntityAt({
                            x: user.position.x + offset.x,
                            y: user.position.y + offset.y,
                        })
                      : undefined;
            if (!frontTarget || frontTarget.id === user.id) {
                context.addMessage('dungeon.log.item.used-nothing', {
                    name: who(user),
                    item: name,
                });
            } else {
                await this.dealDamage(frontTarget, effect.amount, user, context, name);
            }
            // A Blast Seed was eaten all the same, or thrown into `target`'s mouth.
            this.afterEating(def, target, context, how);
            return true;
        }
        if (effect.kind === 'teach-move') return this.teachMove(effect.move, def, target, context);
        if (effect.kind === 'level-change') {
            // A Joy Seed's level, or a Golden Seed's five, learns what an
            // experience level-up learns, keep-4 prompt and all: the same
            // walk over every level crossed (`learnLevelUpMoves`). For our
            // own team only, as the XP path is: a teammate's body learns on
            // its own client, and an enemy's moveset is not ours to grow.
            // The REAL level on both sides (`bankedLevel`): under the
            // first-clear cap a seed raises the banked level and leaves the
            // body at the cap, and those levels teach their moves too.
            const before = bankedLevel(target.stats);
            const used = this.executeSync(effect, def, user, target, context, chosenMove, how);
            const after = bankedLevel(target.stats);
            if (after > before && (target.isPlayer || target.isAlly) && !target.isRemotePeer) {
                await context.learnLevelUpMoves?.(target, before, after);
            }
            return used;
        }
        if (effect.kind === 'lookalike') {
            // An Oren Berry's hurt (`hurt-eater`) is shown as an item's hit
            // is. Thrown, a knock-out is the thrower's, through the defeat
            // pipeline; eaten, the eater goes down in the turn's
            // `settleFaints`, as a body felled by its own recoil does.
            const hp = target.stats.hp;
            const used = this.executeSync(effect, def, user, target, context, chosenMove, how);
            const lost = hp - target.stats.hp;
            if (lost > 0) await this.afterItemWound(target, lost, user, context, target !== user);
            return used;
        }
        return this.executeSync(effect, def, user, target, context, chosenMove, how);
    }

    /**
     * Every effect that finishes without waiting on anything — all but a
     * blast item's damage (the defeat pipeline) and a TM (the keep-4 prompt).
     * Split out so the floor host can resolve a thrown item's effect inside
     * the action's own RNG stream, which an `await` would leak out of
     * (`resolveHostThrow`, doc 55 ticket 8).
     */
    private executeSync(
        effect: Exclude<ItemEffect, { kind: 'damage' | 'teach-move' }>,
        def: ItemDef,
        user: DungeonEntity,
        target: DungeonEntity,
        context: TurnEngineContext,
        chosenMove?: string,
        how: EatenAs = 'eaten',
    ): boolean {
        const used = this.executeEffect(effect, def, user, target, context, chosenMove, how);
        if (used) this.afterEating(def, target, context, how);
        return used;
    }

    /**
     * What eating gives beyond the item's own effect, once that has landed on
     * `eater`: Cheek Pouch's extra HP for a berry (#6486), a bag item's for
     * anything eaten (doc 88 §8 EX-6h), then Cud Chew's second helping of
     * a berry booked and Berry Booster's stats. Nothing for any other item, for a share of
     * someone else's berry (Nature Gifter), and no second booking for the
     * second helping itself. Reads no RNG.
     */
    private afterEating(def: ItemDef, eater: DungeonEntity, context: TurnEngineContext, how: EatenAs): void {
        // A body its own berry knocked out (an Oren Berry, doc 06 §3.12)
        // eats nothing more: no pouch to heal it back, no second helping.
        if (how === 'shared' || eater.stats.hp <= 0) return;
        for (const heal of eatingHeals(def, eater, eater.stats.maxHp - eater.stats.hp)) {
            eater.stats.hp += heal.amount;
            context.addMessage('dungeon.log.ability.healed-by', {
                name: who(eater),
                ability: heal.source,
                amount: heal.amount,
            });
        }
        if (how !== 'eaten') return;
        scheduleCudChew(def, eater);
        this.boostFromBerry(def, eater, context);
    }

    /**
     * Berry Booster IQ: the first berry it eats on a floor raises four stats
     * too, until it leaves the floor. Raised on the eater's own game, whose
     * stages the rest of the party reads off its presence. Reads no RNG.
     */
    private boostFromBerry(def: ItemDef, eater: DungeonEntity, context: TurnEngineContext): void {
        const stages = def.category === 'berry' ? takeBerryBoost(eater) : null;
        if (!stages) return;
        const messages: LogLine[] = [logLine('dungeon.log.iq.berry-booster', { name: who(eater) })];
        const landed = CombatResolver.applyStatStageDeltas(eater, stages, messages);
        for (const message of messages) context.addMessage(message);
        noteStageRaises(context, eater, landed);
    }

    /**
     * Ripen: what this berry's HP or PP is multiplied by for `eater`, with
     * the line that says so when it is more than 1. 1 for any other item,
     * and for a share of someone else's berry.
     */
    private berryScalar(def: ItemDef, eater: DungeonEntity, how: EatenAs, say: AddMessage): number {
        if (def.category !== 'berry' || how === 'shared') return 1;
        const scalar = abilityBerryScalar(eater);
        if (scalar !== 1) {
            say('dungeon.log.ability.ripen', {
                name: who(eater),
                ability: abilityNamed(eater, 'berryEffectScalar'),
                item: def.name,
            });
        }
        return scalar;
    }

    /**
     * Cud Chew's second helping (#6486), at the end of each of the holder's
     * own turns (`TurnEngine`'s status ticks): counts down the berry it
     * booked, and when it is due the berry works again, read as eaten again
     * (Ripen and Cheek Pouch apply) but never booked a third time. On a
     * host-combat floor the leader's heal is the host's, so it goes there
     * as the first helping did. True when a berry came back. Synchronous,
     * and reads no RNG.
     */
    chewCud(entity: DungeonEntity, context: TurnEngineContext): boolean {
        const pending = entity.cudChew;
        if (!pending) return false;
        pending.turnsLeft -= 1;
        if (pending.turnsLeft > 0) return false;
        delete entity.cudChew;
        const def = getItemDef(pending.itemKey);
        if (!def || entity.stats.hp <= 0) return false;
        const effect = def.effect;
        if (effect.kind === 'damage' || effect.kind === 'teach-move') return false;
        context.addMessage('dungeon.log.ability.cud-chew', {
            name: who(entity),
            ability: abilityNamed(entity, 'berryRepeat'),
            item: def.name,
        });
        const sendUse = this.partyItemsEnabled?.() ? this.sendUse : undefined;
        if (sendUse && entity.isPlayer && hostResolvesItem(def)) {
            sendUse(def.id, entity, true);
            return true;
        }
        this.executeSync(effect, def, entity, entity, context, undefined, 'again');
        return true;
    }

    /** `executeSync`'s effects, one executor per kind (doc 06 §4). */
    private executeEffect(
        effect: Exclude<ItemEffect, { kind: 'damage' | 'teach-move' }>,
        def: ItemDef,
        user: DungeonEntity,
        target: DungeonEntity,
        context: TurnEngineContext,
        chosenMove: string | undefined,
        how: EatenAs,
    ): boolean {
        const name = def.name;
        const say: AddMessage = (key, params) => context.addMessage(key, params);
        switch (effect.kind) {
            case 'heal-hp': {
                // Heal Block (EoS, dungeon moves 2/2): the berry is eaten and
                // restores nothing.
                if (isHealBlocked(target)) {
                    context.addMessage('dungeon.log.status.healBlock.blocked', { name: who(target) });
                    return true;
                }
                // Wise Healer IQ skill boosts healing by 15%, and Ripen
                // doubles a berry's.
                const ripen = this.berryScalar(def, target, how, say);
                const amount = Math.round(effect.amount * iqHealMultiplier(target) * ripen);
                const healed = Math.min(amount, target.stats.maxHp - target.stats.hp);
                target.stats.hp += healed;
                context.addMessage('dungeon.log.item.heal-hp', {
                    name: who(target),
                    item: name,
                    amount: healed,
                });
                return true;
            }

            case 'heal-belly': {
                // A Huge or Golden Apple (`raisesAlways`) raises the run's max
                // belly whatever the belly was, BEFORE the refill, so the
                // eater ends full at the new max: Explorers of Sky's 999
                // restore (#6317, `docs/audit/belly-costs.md` row 13).
                const raisedFirst =
                    effect.maxBellyRaise && effect.raisesAlways ? this.store.raiseMaxBelly(effect.maxBellyRaise) : 0;
                const gained = this.store.restoreBelly(effect.amount);
                context.addMessage('dungeon.log.item.heal-belly', {
                    name: who(target),
                    item: name,
                    amount: effect.amount,
                });
                // Any other apple eaten with the belly already full raises
                // the run's max belly (Explorers of Sky, owner 2026-12-06).
                // Full is read off the refill itself: a positive amount that
                // gained nothing met a belly at its cap. Nothing past the
                // ceiling, and the log says only a raise that happened.
                const raised =
                    effect.maxBellyRaise && !effect.raisesAlways && effect.amount > 0 && gained === 0
                        ? this.store.raiseMaxBelly(effect.maxBellyRaise)
                        : raisedFirst;
                if (raised > 0) {
                    context.addMessage('dungeon.log.item.max-belly-raised', { amount: raised });
                }
                // Survivalist IQ: 50% chance to shrug off Grimy Food's risk.
                // The resist roll is drawn only when the risk would have fired
                // AND the eater has the skill, so non-holders keep the stream.
                if (effect.grimyRisk && chance(BALANCE.grimyStatusChance)) {
                    if (!(iqSurvivalist(target) && chance(0.5))) {
                        // Muzzled joins poison and sleep here (doc 30 §1.1,
                        // G4d). It is the one G4d state EoS gives no producer
                        // at all — no move, no trap, no item — and rotten
                        // food is where it belongs: a mouthful so foul the
                        // eater will not face another. `pick` draws exactly
                        // one number, the same as the `chance(0.5)` it
                        // replaces, so the seeded stream keeps its shape.
                        const status = pick(GRIMY_STATUSES);
                        this.statusEngine?.apply(target, status, (key, params) =>
                            context.addMessage(key, params),
                        );
                    }
                }
                return true;
            }

            case 'restore-pp': {
                if (!this.ppTracker) return false;
                if (effect.amount === 'all') {
                    this.ppTracker.restoreAllPP(target.id);
                    context.addMessage('dungeon.log.item.pp-all', {
                        name: who(target),
                        item: name,
                    });
                    return true;
                }
                const slots = this.ppTracker.getMoveSlotsForEntity(target.id);
                // A chosen move is honoured or REFUSED, never quietly swapped
                // for the automatic pick — the same call `resolveUseTarget`
                // makes about a party member who left between the pick and the
                // turn: spending the Elixir on a move the player just chose
                // not to is worse than not spending it at all. The item
                // survives both refusals.
                if (chosenMove !== undefined) {
                    const picked = slots?.find(s => s.name === chosenMove);
                    if (!picked) {
                        context.addMessage('dungeon.log.item.pp-move-gone', {
                            name: who(target),
                            move: chosenMove,
                        });
                        return false;
                    }
                    if (picked.currentPp >= picked.maxPp) {
                        context.addMessage('dungeon.log.item.pp-move-full', {
                            move: chosenMove,
                        });
                        return false;
                    }
                }
                const slot =
                    chosenMove !== undefined
                        ? slots?.find(s => s.name === chosenMove)
                        : slots?.find(s => s.currentPp < s.maxPp);
                if (!slot) {
                    context.addMessage('dungeon.log.item.pp-full');
                    return false;
                }
                this.ppTracker.restorePP(
                    target.id,
                    slot.name,
                    Math.round(effect.amount * this.berryScalar(def, target, how, say)),
                );
                context.addMessage('dungeon.log.item.pp-one', {
                    name: who(target),
                    item: name,
                    move: slot.name,
                });
                return true;
            }

            case 'cure-status': {
                if (!this.statusEngine) return false;
                const present = target.statuses ?? [];
                // 'all' (the Heal Seed, the Lum Berry) is every AFFLICTION:
                // the target's own boons stay, Slip and Invisible among them
                // (owner, 2026-12-19, doc 06 §3.12). A Slip walker standing on
                // water keeps its way off it.
                const toCure =
                    effect.statuses === 'all'
                        ? present.map(s => s.type).filter(isAffliction)
                        : effect.statuses.filter(s => present.some(p => p.type === s));
                if (toCure.length === 0) {
                    // A cure berry with nothing to cure still leaves its guard.
                    context.addMessage(effect.guard ? 'dungeon.log.item.ate' : 'dungeon.log.item.ate-nothing', {
                        name: who(target),
                        item: name,
                    });
                }
                for (const status of toCure) {
                    this.statusEngine.cure(target, status, (key, params) =>
                        context.addMessage(key, params),
                    );
                }
                if (effect.guard) {
                    this.statusEngine.layBerryGuard(target, effect.guard, (key, params) =>
                        context.addMessage(key, params),
                    );
                }
                return true; // consumed, whether or not it cured anything
            }

            case 'apply-status': {
                // A Stun Seed paralyses, and paralysis lands with the GBA
                // bolt on it (doc 30 §3.3, A5) — the same beam the move half
                // plays, because the status is what the bolt is about.
                if (
                    this.statusEngine?.apply(target, effect.status, (key, params) =>
                        context.addMessage(key, params),
                    )
                ) {
                    emitStatusBeam(statusBeamKey(effect.status), target.position);
                }
                return true;
            }

            case 'warp': {
                // Enemy positions are host-authoritative: a puppet-side
                // warp of an enemy would snap back on the next reconcile
                // (a lying item) — honest no-op instead. Self/ally warps
                // are owner-authoritative and sync via presence/moves.
                const isEnemyTarget = !target.isPlayer && !target.isAlly;
                if (isEnemyTarget && context.isMpPuppet?.()) {
                    context.addMessage('story.dungeon.item.no-effect');
                    return true;
                }
                const moved = context.warpEntity?.(target) ?? false;
                context.addMessage(
                    moved
                        ? logLine('dungeon.log.item.warped', { name: who(target) })
                        : logLine('story.dungeon.item.no-effect'),
                );
                return true;
            }

            case 'permanent-stat': {
                // `useItem` refused it already at the limit; food taken with
                // Bug Bite is eaten all the same, for nothing.
                if (this.boostIsFull(def, target, context)) return true;
                const amount = Math.min(
                    effect.amount,
                    boostRoom(target.speciesName, effect.stat, target.stats.permanentBoosts?.[effect.stat]),
                );
                raisePermanently(target.stats, effect.stat, amount);
                // Scene persists the boost to the eater's roster entry so it
                // outlives the run (doc 06 §4) — enemies/wilds are ignored.
                EventBus.emit(AppEvents.ITEM_STAT_BOOST, {
                    entityId: target.id,
                    stat: effect.stat,
                    amount: effect.amount,
                });
                // Which stat and by how much: "drank the Calcium! Its Sp. Atk
                // rose by 1!". The stat name is a nested line so it
                // translates with the sentence (doc 30 §1.7).
                context.addMessage('dungeon.log.item.vitamin', {
                    name: who(target),
                    item: name,
                    stat: statLabel(effect.stat),
                    amount,
                });
                return true;
            }

            case 'level-change': {
                // Already at MAX_LEVEL (its real level, under a first-clear
                // cap): a Joy or Golden Seed raises nothing. It is still
                // eaten, and the log says why nothing happened rather than
                // claiming a level-up (Discord report 2026-12-07: a Golden
                // Seed at 100 went on raising the level with no limit).
                if (effect.delta > 0 && bankedLevel(target.stats) >= MAX_LEVEL) {
                    context.addMessage('dungeon.log.item.level-max', {
                        name: who(target),
                        item: name,
                        level: MAX_LEVEL,
                    });
                    return true;
                }
                if (isLevelCapped(target.stats)) {
                    // First-clear cap (doc 02 §3.1): the seed moves the REAL
                    // level, which lives in the banked XP; the body keeps
                    // fighting at the cap. A Doom Seed that brings the real
                    // level down to the cap ends the cap — from there the
                    // body IS its real level and levels like anyone else.
                    const cap = target.stats.levelCap!;
                    const real = Math.max(
                        1,
                        Math.min(MAX_LEVEL, bankedLevel(target.stats) + effect.delta),
                    );
                    target.stats.xp = xpForLevel(real);
                    if (real <= cap) {
                        target.stats.level = real;
                        delete target.stats.levelCap;
                    }
                    context.addMessage(
                        effect.delta > 0
                            ? 'dungeon.log.item.level-up-banked'
                            : 'dungeon.log.item.level-down-banked',
                        { name: who(target), item: name, level: real },
                    );
                    return true;
                }
                if (effect.delta > 0) {
                    // `applyLevelUps` stops at MAX_LEVEL, so a Golden Seed
                    // at 98 gives 100 and the XP matches the level reached.
                    const { result, summary } = applyLevelUpsWithSummary(
                        target,
                        target.stats.level + effect.delta,
                    );
                    target.stats.xp = xpForLevel(result.newLevel);
                    context.addMessage('dungeon.log.item.level-up', {
                        name: who(target),
                        item: name,
                        level: result.newLevel,
                    });
                    // The level-up panel, for our own team only: a Joy Seed
                    // thrown at a foe, or fed to a teammate's body, is
                    // nobody's celebration on this screen.
                    if (summary && (target.isPlayer || target.isAlly) && !target.isRemotePeer) {
                        EventBus.emit(AppEvents.LEVEL_UP, summary);
                    }
                } else {
                    target.stats.level = Math.max(1, target.stats.level + effect.delta);
                    target.stats.xp = xpForLevel(target.stats.level);
                    context.addMessage('dungeon.log.item.level-down', {
                        name: who(target),
                        item: name,
                        level: target.stats.level,
                    });
                }
                return true;
            }

            case 'stat-stage': {
                // Enemy stat stages are host-authoritative, exactly as enemy
                // POSITIONS are (see 'warp' above): a puppet-side drop would
                // be overwritten by the next reconcile while the host's AI
                // kept hitting at full strength — a lying item. Refuse out
                // loud instead; the seed is still spent, as PMD spends it.
                const isEnemyTarget = !target.isPlayer && !target.isAlly;
                if (isEnemyTarget && context.isMpPuppet?.()) {
                    context.addMessage('story.dungeon.item.no-effect');
                    return true;
                }
                context.addMessage(
                    target === user
                        ? logLine('dungeon.log.item.ate', {
                              name: who(target),
                              item: name,
                          })
                        : logLine('dungeon.log.item.hit', {
                              name: who(target),
                              item: name,
                          }),
                );
                // The ONE stage writer: it clamps to 0–20, prints the
                // rose/fell lines and pops the arrows, so an item and a move
                // move a stage the same way and look the same doing it.
                const messages: LogLine[] = [];
                const landed = CombatResolver.applyStatStageDeltas(
                    target,
                    Object.fromEntries(effect.stats.map(stat => [stat, effect.delta])),
                    messages,
                );
                for (const message of messages) context.addMessage(message);
                noteStageRaises(context, target, landed);
                return true;
            }

            case 'travel-speed': {
                const raised = this.raiseTravelSpeed(target);
                if (raised) noteStageRaises(context, target, { speed: 1 });
                context.addMessage(
                    raised
                        ? 'story.dungeon.item.speed-boost'
                        : 'story.dungeon.item.speed-already',
                    { name: who(target), item: name },
                );
                // Consumed either way: a player who could poll "am I fast
                // already?" for free would never have to remember.
                return true;
            }

            case 'revive':
                context.addMessage('dungeon.log.item.revive-passive', { item: name });
                return false;

            case 'escape':
                // A thief cannot leave by orb (owner 2026-12-29, as Explorers
                // of Sky's `DoMoveEscape` under its thief alert). The orb
                // stays in the bag, and the stairs are open.
                if (this.store.shopHostile?.()) {
                    context.addMessage('dungeon.log.shop.no-escape', { item: name });
                    return false;
                }
                context.addMessage('dungeon.log.item.escape', {
                    name: who(user),
                    item: name,
                });
                // Blue column on the way out (doc 30 §3.3) — the orb's own
                // exit, told apart from the warp trap's purple and the
                // staircase's white by colour alone.
                emitColumn('escape-orb', { at: user.position });
                this.store.setEndReason('escape');
                return true;

            case 'room-effect':
                return this.executeRoomEffect(effect.effect, def, user, context);

            case 'iq-gain':
                // Gummis fill the belly AND raise IQ in-dungeon (doc 16) —
                // the scene persists the type-derived gain to the eater's
                // roster entry (team-menu Feed at base does the same math).
                // The belly is the Info text's number too (`describeItem`).
                this.store.restoreBelly(gummiDungeonBelly(effect));
                EventBus.emit(AppEvents.ITEM_IQ_GAIN, {
                    entityId: target.id,
                    itemKey: def.id,
                });
                context.addMessage('dungeon.log.item.gummi', {
                    name: who(target),
                    item: name,
                });
                return true;

            case 'cleanse-sticky': {
                // Cleanse Orb (doc 30 §1.4). Consumed even when nothing is
                // stuck — the orb went off, and refunding it would let a
                // player poll "am I sticky?" for free.
                //
                // It frees the TEAM as well as the bag: a Sticky Trap can
                // glue a scarf to a Pokémon, and the orb is the only way off
                // it, so an orb that cleaned only the bag would leave the
                // trap's worse half with no counter at all.
                const freed =
                    this.store.cleanseStickyItems() + this.cleanseHeldItems(user, context);
                context.addMessage(usedItem(user, name));
                context.addMessage(
                    freed === 0
                        ? logLine('dungeon.log.item.cleanse-none')
                        : logLine(
                              freed === 1
                                  ? 'dungeon.log.item.cleanse-one'
                                  : 'dungeon.log.item.cleanse-many',
                              { count: freed },
                          ),
                );
                return true;
            }

            case 'held':
                context.addMessage('dungeon.log.item.held-at-hub', { item: name });
                return false;

            // The Key, the boxes (doc 30 §1.3.3–§1.3.4) and the Link Box
            // (owner, 2026-09-22) are spent somewhere other than the bag, so
            // "use" here is the game saying WHERE — and returning false, so
            // the item is not consumed and the turn is not spent. The Key is
            // taken by the sealed staircase itself
            // (`tile-interaction-handler`); a box is opened by Xatu at the
            // hub; a Link Box is taken by the Link Moves page
            // (`TurnEngine.toggleMoveLink`).
            case 'sealed-key':
                context.addMessage('dungeon.log.item.sealed-key', { item: name });
                return false;

            case 'deposit-box':
                context.addMessage('dungeon.log.item.deposit-box', { item: name });
                return false;

            case 'link-box':
                context.addMessage('dungeon.log.item.link-box', { item: name });
                return false;

            // An Egg is walked, not used (doc 91 §2.2): carried in the bag
            // it counts steps. Refused like the Key, item and turn kept.
            case 'egg':
                context.addMessage('dungeon.log.item.egg', { item: name });
                return false;

            // An exclusive item works by being in the bag (doc 88 §3), never
            // by being used. Refused like the Egg, item and turn kept.
            case 'exclusive':
                context.addMessage('dungeon.log.item.exclusive', { item: name });
                return false;

            case 'tunnel': {
                // The Tunnel Wand (`digTunnel`). Nothing to dig is not a use:
                // the wand stays in the bag and the turn is not spent, the
                // way the Key answers away from a sealed staircase.
                const dug = digTunnel(user, context).length;
                if (dug === 0) {
                    context.addMessage('dungeon.log.item.tunnel-nothing', { item: name });
                    return false;
                }
                context.addMessage(usedItem(user, name));
                context.addMessage(
                    dug === 1
                        ? logLine('dungeon.log.item.tunnel-one')
                        : logLine('dungeon.log.item.tunnel-many', { count: dug }),
                );
                return true;
            }

            // The lookalikes (doc 06 §3.12): `lookalike-effects.ts`. The
            // Wander Gummi is `apply-status` above, and the Plain Seed
            // `heal-belly`.
            case 'lookalike':
                return runLookalikeEffect(effect, def, user, target, context, {
                    store: this.store,
                    ppTracker: this.ppTracker,
                    statusEngine: this.statusEngine,
                });

            case 'none':
            default:
                context.addMessage('dungeon.log.item.unusable', { item: name });
                return false;
        }
    }

    /**
     * Cleanse Orb, held half (doc 30 §1.4): unstick what the TEAM is
     * wearing and report how many came loose.
     *
     * The whole party, not just the user, for the same reason the bag half
     * cleans every slot: one orb, one clean sweep. Enemies are untouched —
     * their held items never stick in the first place.
     *
     * Each freed holder raises `HELD_ITEM_STICKY` so the scene clears the
     * flag on its roster entry too; without that the orb would work for the
     * rest of the run and the stickiness would be back at the door.
     */
    private cleanseHeldItems(user: DungeonEntity, context: TurnEngineContext): number {
        const team = [user, ...(context.getAllAllies?.() ?? [])];
        const seen = new Set<string>();
        let freed = 0;
        for (const member of team) {
            if (seen.has(member.id)) continue;
            seen.add(member.id);
            if (!member.heldItemSticky) continue;
            member.heldItemSticky = false;
            freed++;
            EventBus.emit(AppEvents.HELD_ITEM_STICKY, { targetId: member.id, sticky: false });
        }
        return freed;
    }

    /**
     * Raise one Pokémon to the item travel-speed level, animation included.
     * Returns false when it was already there — both the All-Mach Orb and
     * the Quick Seed go through here, so the two can never grant different
     * speeds or skip each other's speed-up flash.
     */
    private raiseTravelSpeed(member: DungeonEntity): boolean {
        // Timed, like every item speed-up in EoS: one counter for the climb.
        if (!raiseTimedTravelSpeedTo(member.stats, BALANCE.itemTravelSpeedLevel)) return false;
        void member.playSpeedUpAnim?.();
        return true;
    }

    private executeRoomEffect(
        effect: RoomEffect,
        def: ItemDef,
        user: DungeonEntity,
        context: TurnEngineContext,
    ): boolean {
        const name = def.name;
        context.addMessage(usedItem(user, name));

        switch (effect) {
            case 'reveal-map': {
                const lit = revealFloorMap(this.store);
                context.addMessage('dungeon.log.item.map-revealed');
                if (lit) context.addMessage('dungeon.log.item.floor-lit');
                return true;
            }
            case 'confuse-foes':
            case 'hold-foes':
            case 'sleep-foes': {
                const status = ROOM_STATUS[effect];
                let affected = false;
                for (const enemy of this.getRoomEnemies(user, context)) {
                    if (
                        this.statusEngine?.apply(enemy, status, (key, params) =>
                            context.addMessage(key, params),
                        )
                    ) {
                        affected = true;
                    }
                    context.reportEnemyItemEffect?.(enemy.id, [status]);
                }
                // EoS orbs are spent on use (docs/faq/iq skill.txt, One-Room
                // Orb). Keep that cost even when no target accepts the status.
                if (!affected) context.addMessage('story.dungeon.item.orb-no-effect');
                return true;
            }
            case 'warp-foes':
                // Host-authoritative enemy positions (see 'warp' above)
                if (context.isMpPuppet?.()) {
                    context.addMessage('dungeon.log.item.orb-inert');
                    return true;
                }
                for (const enemy of this.getRoomEnemies(user, context)) {
                    context.warpEntity?.(enemy);
                }
                context.addMessage('dungeon.log.item.foes-scattered');
                return true;
            case 'team-speed': {
                // "All"-Mach: the WHOLE team — user + allies (it only sped
                // up the leader before; the partner never got the boost)
                const team = [user, ...(context.getAllAllies?.() ?? [])];
                for (const member of team) {
                    if (this.raiseTravelSpeed(member)) noteStageRaises(context, member, { speed: 1 });
                }
                context.addMessage('dungeon.log.item.team-sped-up');
                return true;
            }
            case 'team-invisible': {
                // Invisify Orb (doc 30 §1.1, G4d). Built exactly like the
                // All-Protect Orb below it and for the same two reasons: the
                // state it grants is the same one nothing else has to know
                // about, and the team is owner-authoritative, so this is
                // honest on a puppet with no host round-trip.
                const team = [user, ...(context.getAllAllies?.() ?? [])];
                let affected = false;
                for (const member of team) {
                    if (
                        this.statusEngine?.apply(member, 'invisible', (key, params) =>
                            context.addMessage(key, params),
                        )
                    ) {
                        affected = true;
                    }
                }
                context.addMessage(
                    affected
                        ? 'story.dungeon.item.team-invisible'
                        : 'story.dungeon.item.orb-no-effect',
                );
                return true;
            }
            case 'team-protect': {
                // The team's own orb. `protect` is the same state the move
                // grants and expires the same way, so nothing new has to
                // know about it — and allies are owner-authoritative, so
                // this is honest on a puppet too.
                const team = [user, ...(context.getAllAllies?.() ?? [])];
                let affected = false;
                for (const member of team) {
                    if (
                        this.statusEngine?.apply(member, 'protect', (key, params) =>
                            context.addMessage(key, params),
                        )
                    ) {
                        affected = true;
                    }
                }
                context.addMessage(
                    affected
                        ? 'story.dungeon.item.team-protect'
                        : 'story.dungeon.item.orb-no-effect',
                );
                return true;
            }
        }
    }

    private getRoomEnemies(user: DungeonEntity, context: TurnEngineContext): DungeonEntity[] {
        // Share move targeting's room boundaries, limited hallway reach and
        // the user's own reach into walls.
        // Filter the enemy list so effect/RNG order stays in engine order.
        const tiles = RangeResolver.getTargetTiles(
            user.position,
            user.direction,
            'room',
            reachFor(user, context),
            false,
            context.getRoomIndex ? pos => context.getRoomIndex!(pos) : undefined,
        );
        const room = new Set(tiles.map(pos => `${pos.x},${pos.y}`));
        return (context.getAllEnemies?.() ?? []).filter(enemy =>
            // A calm shopkeeper is no orb's target either (owner 2026-12-29).
            !isCalmShopkeeper(enemy) && room.has(`${enemy.position.x},${enemy.position.y}`),
        );
    }

    private async teachMove(
        disc: string,
        def: ItemDef,
        target: DungeonEntity,
        context: TurnEngineContext,
    ): Promise<boolean> {
        // The SAME rule the town's item use asks (`teachMoveFromTm`): known,
        // then the learnset the bag's target picker greys a row with, then
        // the keep-4 prompt (doc 03 §5). On a fused body the disc's move is
        // its form's (`moveInForme`), here and in the log.
        const move = moveInForme(disc, target.formeSpecies);
        const outcome = await teachMoveFromTm(
            { speciesName: target.speciesName, moves: target.moves, formeSpecies: target.formeSpecies },
            disc,
            async () => context.promptMoveReplace?.(target, move),
        );
        switch (outcome.kind) {
            case 'knows':
                context.addMessage('dungeon.log.item.already-knows', {
                    name: who(target),
                    move,
                });
                return false;
            case 'cannot':
                context.addMessage('dungeon.log.item.cannot-learn', {
                    name: who(target),
                    move,
                });
                return false;
            case 'kept':
                context.addMessage('dungeon.log.move.kept', { name: who(target) });
                return false; // TM not consumed
        }
        // A run copy's roster member takes the move too (the Pit), or the
        // player keeps that member's own set and nothing is spent. That one is
        // in the save, so it is asked about the move on the disc.
        if (context.stageRosterTeach && !(await context.stageRosterTeach(target, disc))) {
            context.addMessage('dungeon.log.move.kept', { name: who(target) });
            return false;
        }
        const forget = outcome.forgot;
        if (forget) {
            // Read off the live moveset, not the one asked about: the prompt
            // waited on the player, and a slot that left meanwhile is "kept".
            const slot = target.moves.indexOf(forget);
            if (slot === -1) {
                context.addMessage('dungeon.log.move.kept', { name: who(target) });
                return false;
            }
            target.moves[slot] = move;
            this.ppTracker?.replaceMove(target.id, forget, move, moveRankPpBonus(target, move));
            context.addMessage('dungeon.log.item.tm-replaced', {
                name: who(target),
                forgot: forget,
                move,
                item: def.name,
            });
            return true;
        }
        target.moves.push(move);
        this.ppTracker?.addMove(target.id, move, moveRankPpBonus(target, move));
        context.addMessage('dungeon.log.item.tm-learned', {
            name: who(target),
            move,
            item: def.name,
        });
        return true;
    }

    // ─── helpers ───

    /**
     * A SPENDABLE pile of this item: sticky stacks are skipped, so holding
     * one stuck Oran Berry and one loose one still lets you eat the loose
     * one, and holding only the stuck one is refused by name rather than
     * with the misleading "you don't have that item" (doc 30 §1.4).
     */
    /**
     * Is the bag shut to `entity` right now? Embargo on the user (doc 30
     * §1.1), or Magic Room on the floor (dungeon moves 2/2, Gates to
     * Infinity: "prevents the use, eating and throwing of items"). Says
     * which, and nothing is spent: the callers return before the item goes.
     */
    private itemsShut(entity: DungeonEntity, item: string, context: TurnEngineContext): boolean {
        if (isEmbargoed(entity)) {
            context.addMessage('dungeon.log.status.embargo.blocked', { name: who(entity), item });
            return true;
        }
        if (magicRoomActive(context.getFloorConditions?.() ?? [])) {
            context.addMessage('dungeon.log.weather.condition.magic-room-blocked', { item });
            return true;
        }
        return false;
    }

    private hasItem(itemKey: string, context: TurnEngineContext): boolean {
        const inventory = this.store.inventory();
        if (inventory.some(i => i.itemKey === itemKey && i.count > 0 && !i.sticky)) return true;
        if (inventory.some(i => i.itemKey === itemKey && i.count > 0 && i.sticky)) {
            const name = getItemDef(itemKey)?.name ?? itemKey;
            context.addMessage('dungeon.log.item.stuck-in-bag', { item: name });
            return false;
        }
        context.addMessage('dungeon.log.item.not-held');
        return false;
    }

    /**
     * The HP half of an item's damage, which the floor host shares
     * (`resolveHostThrow`): the hit and its line, nothing drawn and nothing
     * defeated. The hit may leave HP below zero, as `dealDamage` expects.
     */
    private woundWithItem(
        target: DungeonEntity,
        damage: number,
        attacker: DungeonEntity,
        context: TurnEngineContext,
        itemName: string,
    ): void {
        context.recordFatalDamage?.(target, { source: attacker.speciesName, move: itemName, damage });
        target.stats.hp -= damage;
        context.addMessage('dungeon.log.combat.took-damage-plain', {
            name: who(target),
            damage,
        });
    }

    private async dealDamage(
        target: DungeonEntity,
        damage: number,
        attacker: DungeonEntity,
        context: TurnEngineContext,
        itemName: string,
    ): Promise<void> {
        this.woundWithItem(target, damage, attacker, context, itemName);
        await this.afterItemWound(target, damage, attacker, context, true);
    }

    /**
     * What follows an item's hit once the HP is gone: the damage shown and,
     * when `defeats` and the hit knocked it out, the faint. Without
     * `defeats` the body is left at 0 HP for the turn's `settleFaints`.
     */
    private async afterItemWound(
        target: DungeonEntity,
        damage: number,
        attacker: DungeonEntity,
        context: TurnEngineContext,
        defeats: boolean,
    ): Promise<void> {
        EventBus.emit(AppEvents.ENTITY_DAMAGED, {
            entityId: target.id,
            damage,
            remainingHp: Math.max(0, target.stats.hp),
        });
        if (defeats && target.stats.hp <= 0) {
            target.stats.hp = 0;
            context.addMessage('dungeon.log.combat.fainted', { name: who(target) });
            EventBus.emit(AppEvents.ENTITY_DEFEATED, {
                entityId: target.id,
                defeatedBy: attacker.id,
            });
            // Route through the full defeat pipeline so the kill awards XP,
            // triggers recruitment/Aftermath, and — crucially — REMOVES the
            // entity, which fires the boss annihilation-victory. Without this a
            // thrown-item boss kill left a 0-HP boss on the board and hung the
            // run (music never stopped, room never cleared).
            await context.defeatEntity?.(target, attacker);
        }
    }
}
