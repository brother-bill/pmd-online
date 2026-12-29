import { BALANCE } from '../../config/balance.config';
import { isBerryGuard } from '../berry-guards/berry-guards';
import {
    isThrowOnlyItem,
    lookalikeCounterpart,
    type ItemDef,
    type ItemEffect,
    type LookalikeVariant,
} from '../../config/item-registry';
import { logLine, type LogLine } from '../log-line/log-line';
import { statLabel } from '../log-line/stat-label';
import { boostRoom, type PermanentBoosts } from '../permanent-boosts/boost-limits';
import { chebyshev } from '../grid/grid-util';

/**
 * Who a bag item is used ON (owner, 2026-09-21).
 *
 * Until now every `Use` fed the LEADER: `useItem` passed the acting entity as
 * both user and target, so an Elixir topped up the leader's PP and a TM could
 * only ever be taught to the leader — the partner you actually wanted to
 * teach was unreachable from the bag. This module is the one place that
 * answers the two questions that fixes:
 *
 *  1. **Does this item need a target at all?** (`itemNeedsPartyTarget`)
 *  2. **What is the one fact a player needs to pick well, and can the item
 *     apply here at all?** (`partyTargetRow`)
 *
 * It is pure and Angular-free on purpose: the in-dungeon bag menu renders
 * these rows, and the engine re-asks question 1 when the action arrives, so
 * the menu and the handler can never disagree about which items take a
 * target.
 *
 * ## Which effects take a target, and which deliberately do not
 *
 * The rule is "does this effect read or write ONE Pokémon's own state?".
 * That is the whole list below. Everything else keeps the flow it already
 * had, because it never had a per-Pokémon target to get wrong:
 *
 * - `heal-belly` — belly is the RUN's, not a member's (`store.restoreBelly`).
 * - `damage`, `apply-status`, `warp` — aimed at whatever is in front / at the
 *   user; a party pick would be a different item, not a different target.
 * - `escape`, `room-effect`, `cleanse-sticky` — the user's, the room's, or
 *   the whole team's by definition.
 * - `held`, `sealed-key`, `deposit-box`, `none` — not used from the bag at
 *   all; they answer with a line and are not consumed.
 * - `revive` — the one item with a target that is NOT a standing Pokémon.
 *   A Reviver Seed asks the same question ("who?") of a different list, so
 *   it gets its own predicate and row builder at the bottom of this file and
 *   feeds the SAME picker. See `itemRevivesTeammate`.
 */
const PARTY_TARGETED_EFFECTS: ReadonlySet<ItemEffect['kind']> = new Set([
    'heal-hp',
    'cure-status',
    'restore-pp',
    'permanent-stat',
    'level-change',
    'stat-stage',
    'travel-speed',
    'teach-move',
    'iq-gain',
]);

/**
 * The registry row whose bag affordances an item wears (doc 06 §3.12): its
 * "who?", the rows that answer it, and where the cursor starts.
 *
 * A lookalike wears its counterpart's, so the bag never gives the disguise
 * away. That holds whatever the lookalike's own effect kind is: the Oren
 * Berry asks like the Oran Berry, and the Dropeye Seed (an `apply-status`
 * seed) like the Eyedrop Seed, the Wander Gummi like the Wonder Gummi. What
 * RUNS is still the lookalike's own effect, on whoever was picked
 * (`ItemUseHandler.resolveUseTarget` asks `itemNeedsPartyTarget`, which reads
 * this face).
 *
 * Two exceptions, both Explorers of Sky's own:
 *
 * - A counterpart that is never used from the bag (`isThrowOnlyItem`: the
 *   Gravelerock and the Geo Pebble are ammunition) has no bag face to wear,
 *   while the Gravelyrock is food in Sky and the Gone Pebble is used from
 *   the bag. They keep their own effect's answers (`LOOKALIKE_TARGETED`)
 *   and their own action list.
 * - The Reviser Seed asks what the Reviver Seed asks of the PARTY list
 *   (nothing), but never offers the fallen-teammate list:
 *   `itemRevivesTeammate` stays the effect's, so no body is ever offered a
 *   seed that cannot revive it.
 *
 * An item with no counterpart row (everything that is not a lookalike, and
 * the Gaggle Specs and No-Slip Cap, whose counterparts this game lacks) is
 * its own face.
 */
export function bagFace(def: ItemDef): ItemDef {
    const counterpart = lookalikeCounterpart(def);
    return counterpart && !isThrowOnlyItem(counterpart) ? counterpart : def;
}

/**
 * Which lookalikes ask "who?" when they wear no bag face of their own
 * (`bagFace`): today the Gravelyrock, whose species check needs an eater,
 * and the Gone Pebble, whose tears are its user's own. Every other variant
 * asks what its counterpart asks and never reads this table, but each row
 * still says what its own effect would ask. A mapped record, so a new
 * variant decides.
 */
const LOOKALIKE_TARGETED: Readonly<Record<LookalikeVariant, boolean>> = {
    'hurt-eater': true,
    'species-pp': true,
    'species-iq': true,
    'sob-endure': false,
    'see-ya-warp': true,
    reviser: false,
    dough: true,
};

/** Does using this item mean choosing WHICH party member it lands on? */
export function itemNeedsPartyTarget(def: ItemDef | undefined): boolean {
    if (!def) return false;
    const face = bagFace(def);
    if (face !== def) return itemNeedsPartyTarget(face);
    if (def.effect.kind === 'lookalike') return LOOKALIKE_TARGETED[def.effect.variant];
    return PARTY_TARGETED_EFFECTS.has(def.effect.kind);
}

/**
 * Does using this item mean choosing WHICH MOVE it lands on — the second
 * question an Elixir asks (owner, 2026-09-22)?
 *
 * Only a PP item with a NUMBER on it: `amount: 'all'` (Max Elixir) reaches
 * every slot, so there is nothing to choose and nothing to get wrong. Asked of
 * the registry effect rather than of the two drink ids, for the same reason
 * `itemRevivesTeammate` is: the Leppa Berry restores one move too, and a third
 * single-move PP item should get the picker the day it is added.
 *
 * Note this is a question about the ITEM, not about who is holding it: the
 * handler still auto-picks when nobody chose (an AI ally's use, a thrown
 * Leppa Berry, a peer's supportive throw landing on us). The pick is the bag
 * menu's to make and to carry, never the effect executor's to ask for.
 */
export function itemRestoresOneMove(def: ItemDef | undefined): boolean {
    return def?.effect.kind === 'restore-pp' && def.effect.amount !== 'all';
}

/** The move-slot fields the restore picker reads — `MoveSlot` satisfies it. */
export interface MoveRestoreSlot {
    name: string;
    currentPp: number;
    maxPp: number;
}

/** A row in the "Restore which move?" picker — same shape rule as a target row. */
export interface MoveRestoreRow {
    name: string;
    /** Current/max PP, or why this slot has nothing to take. */
    fact: LogLine;
    /** Already full. Rows stay focusable and say why (doc 29 §3.2). */
    disabled: boolean;
}

/**
 * One row per move slot, in slot order — the order the moves list and the
 * move wheel already show, so the picker reads as the same four moves.
 *
 * The facts are the target picker's own PP lines (`story.bag.target.pp` /
 * `.pp-full`): a row here answers the same question one row up ("is there
 * anything to restore?") about one move instead of about a whole Pokémon, and
 * a player who just read "12/35 PP" on the partner should read the same words
 * about the move they are spending the Elixir on.
 */
export function moveRestoreRows(slots: readonly MoveRestoreSlot[]): MoveRestoreRow[] {
    return slots.map(slot => ({
        name: slot.name,
        fact:
            slot.currentPp < slot.maxPp
                ? logLine('story.bag.target.pp', { current: slot.currentPp, max: slot.maxPp })
                : logLine('story.bag.target.pp-full'),
        disabled: slot.currentPp >= slot.maxPp,
    }));
}

/** The stat fields a target row reads — satisfied by `EntityStats` as-is. */
export interface PartyTargetStats {
    hp: number;
    maxHp: number;
    level: number;
    atk: number;
    def: number;
    spAtk: number;
    spDef: number;
    speed: number;
    travelSpeed: number;
    iq?: number;
    /** What it has already been given for good (`EntityStats.permanentBoosts`). */
    permanentBoosts?: PermanentBoosts;
}

/**
 * One candidate for the picker: a living member of YOUR party (the leader or
 * an ally). Peers' Pokémon are never candidates — they belong to another
 * client's owner authority (doc 10 §2), and throwing is still how you help
 * one.
 */
export interface PartyTargetMember {
    id: string;
    /** Species name — also what the learnset is looked up by. */
    name: string;
    /** Its species, where `name` is what the team calls it. */
    species?: string;
    isLeader: boolean;
    stats: PartyTargetStats;
    moves: readonly string[];
    moveSlots?: readonly { currentPp: number; maxPp: number }[];
    statuses?: readonly { type: string }[];
}

/** A row in the picker: who, the one relevant fact, and whether it applies. */
export interface PartyTargetRow {
    id: string;
    name: string;
    /**
     * Set when this row is a FALLEN TEAMMATE rather than one of our own
     * Pokémon (doc 10 §5) — the one row flavour whose target lives on
     * another client, so the action carries `targetPeerId` instead of
     * `targetId` and the engine routes it out to its owner rather than
     * through the effect executor. `id` is the peer id in that case, which
     * is what makes it a usable row key either way.
     */
    peerId?: string;
    isLeader: boolean;
    /**
     * The fact this item makes relevant — current PP for an Elixir, "already
     * knows it" for a TM — and, when `disabled`, the reason in the same
     * breath. One line rather than a label plus a separate refusal, so the
     * row a screen reader announces is the row a sighted player reads.
     */
    fact: LogLine;
    /** The item cannot apply here. Rows stay focusable and say why (doc 29 §3.2). */
    disabled: boolean;
}

/**
 * TM learnability, resolved per member id. The learnset is an async dex read,
 * so the menu loads it in flight and passes what it has: an id that is not in
 * the map yet reads as "still checking", which is shown and left ENABLED —
 * the engine re-checks and refuses without consuming the disc, so a fast
 * confirm during the load costs nothing, whereas a disabled row that becomes
 * enabled a tick later is a cursor trap.
 */
export type TmLearnability = Readonly<Record<string, boolean>>;

/**
 * Build one picker row. `learnable` is only read for TMs.
 *
 * "Disabled" means the item has NOTHING to do here — full PP for an Elixir, a
 * move already known for a TM — never merely "wasteful": eating an Oran Berry
 * at full HP is the player's call and the engine has always allowed it, so
 * only a target the effect genuinely cannot move is refused.
 */
export function partyTargetRow(
    def: ItemDef,
    member: PartyTargetMember,
    learnable: TmLearnability = {},
): PartyTargetRow {
    // A lookalike shows its counterpart's row, fact and refusal alike
    // (`bagFace`): an Oren Berry offered to a Pokémon at full HP is refused
    // as an Oran Berry would be, and a Dropeye Seed offered to a Pokémon
    // with nothing in its eyes as an Eyedrop Seed would be. The Mix Elixir
    // too: every row is the Max Elixir's, a Linoone's or not, as Explorers
    // of Sky shows nothing (owner, 2026-12-15).
    const face = bagFace(def);
    if (face !== def) return partyTargetRow(face, member, learnable);
    const row = (fact: LogLine, disabled = false): PartyTargetRow => ({
        id: member.id,
        name: member.name,
        isLeader: member.isLeader,
        fact,
        disabled,
    });
    const effect = def.effect;

    switch (effect.kind) {
        case 'heal-hp': {
            const { hp, maxHp } = member.stats;
            return hp >= maxHp
                ? row(logLine('story.bag.target.hp-full'), true)
                : row(logLine('story.bag.target.hp', { current: hp, max: maxHp }));
        }

        case 'restore-pp': {
            const slots = member.moveSlots ?? [];
            const current = slots.reduce((sum, slot) => sum + slot.currentPp, 0);
            const max = slots.reduce((sum, slot) => sum + slot.maxPp, 0);
            // No slots at all is "nothing to restore" just as surely as full
            // PP is — a Pokémon with no moves cannot spend an Elixir.
            return max > 0 && current < max
                ? row(logLine('story.bag.target.pp', { current, max }))
                : row(logLine('story.bag.target.pp-full'), true);
        }

        case 'cure-status': {
            const present = (member.statuses ?? []).map(status => status.type);
            // A cure berry's guard is nothing to cure (doc 07 §6).
            const count =
                effect.statuses === 'all'
                    ? present.filter(type => !isBerryGuard(type)).length
                    : present.filter(type =>
                          (effect.statuses as readonly string[]).includes(type),
                      ).length;
            if (count > 0) return row(logLine('story.bag.target.status', { count }));
            // Nothing to cure, but the berry's guard is worth eating it for.
            return effect.guard
                ? row(logLine('story.bag.target.status-guard', { turns: BALANCE.berryGuardTurns }))
                : row(logLine('story.bag.target.status-none'), true);
        }

        case 'permanent-stat':
            // At its limit a vitamin or a Life Seed does nothing, and the
            // engine refuses it unspent (`boost-limits.ts`).
            if (boostRoom(member.species ?? member.name, effect.stat, member.stats.permanentBoosts?.[effect.stat]) <= 0) {
                return row(logLine('story.bag.target.stat-max', { stat: statLabel(effect.stat) }), true);
            }
            return row(
                logLine('story.bag.target.stat', {
                    stat: statLabel(effect.stat),
                    value: member.stats[effect.stat],
                }),
            );

        case 'level-change':
            // A Doom Seed at level 1 has nowhere to push. A Joy or Golden
            // Seed at level 100 stays a choice: it is eaten and raises
            // nothing, and the dungeon log says so (`dungeon.log.item.level-max`).
            return effect.delta < 0 && member.stats.level <= 1
                ? row(logLine('story.bag.target.level-min'), true)
                : row(logLine('story.bag.target.level', { level: member.stats.level }));

        case 'travel-speed':
            return (member.stats.travelSpeed ?? 1) >= BALANCE.itemTravelSpeedLevel
                ? row(logLine('story.bag.target.speed-already'), true)
                : row(logLine('story.bag.target.speed-normal'));

        case 'iq-gain':
            return row(logLine('story.bag.target.iq', { iq: member.stats.iq ?? 0 }));

        case 'teach-move': {
            const { fact, disabled } = tmTargetFact(effect.move, member.moves, learnable[member.id]);
            return row(fact, disabled);
        }

        // `stat-stage` (Violent / Vile Seed) moves a stage on whoever eats it
        // and can always do so — the stage clamp is the engine's to print.
        // The level is the useful glance for picking. So it is for a
        // lookalike with no bag face (the Gravelyrock looks like
        // ammunition, `bagFace`).
        default:
            return row(logLine('story.bag.target.level', { level: member.stats.level }));
    }
}

/**
 * A TM row's fact, for the dungeon's bag picker and the town's item use
 * alike: already known (refused), still checking the learnset (enabled, see
 * `TmLearnability`), can learn, or can't (refused). `canLearn` undefined is
 * "still checking".
 */
export function tmTargetFact(
    move: string,
    moves: readonly string[],
    canLearn: boolean | undefined,
): { fact: LogLine; disabled: boolean } {
    if (moves.includes(move)) {
        return { fact: logLine('story.bag.target.tm-knows', { move }), disabled: true };
    }
    if (canLearn === undefined) {
        return { fact: logLine('story.bag.target.tm-checking', { move }), disabled: false };
    }
    return canLearn
        ? { fact: logLine('story.bag.target.tm-can', { move }), disabled: false }
        : { fact: logLine('story.bag.target.tm-cannot', { move }), disabled: true };
}

/** Every candidate as a row, in party order (leader first — see the menu). */
export function partyTargetRows(
    def: ItemDef,
    members: readonly PartyTargetMember[],
    learnable: TmLearnability = {},
): PartyTargetRow[] {
    return members.map(member => partyTargetRow(def, member, learnable));
}

// ─── the other list: teammates who are already down (doc 10 §5) ───

/**
 * Does this item bring a FALLEN teammate back?
 *
 * Asked of the registry EFFECT and never of the two seed ids, so a third
 * reviving item reaches a body the day it is added. `revive` is deliberately
 * absent from `PARTY_TARGETED_EFFECTS` above, and that is what keeps the two
 * candidate lists from ever mixing: a standing Pokémon cannot be revived, and
 * a body cannot drink an Elixir, so the picker shows one list or the other.
 */
export function itemRevivesTeammate(def: ItemDef | undefined): boolean {
    return def?.effect.kind === 'revive';
}

/**
 * A teammate the HOST has down on this floor — the store's `DownedTeammate`,
 * narrowed to what a row needs.
 *
 * Not an entity, and it cannot be: the scene takes the grid mirror away the
 * moment the host orders the faint, so a body has a peer id and a tile where
 * a party member has an entity id and stats.
 */
export interface DownedTargetMember {
    peerId: string;
    name: string;
    x: number;
    y: number;
}

/**
 * One row per body a reviving item can be spent on.
 *
 * Never disabled and never range-gated (owner, 2026-09-21 — "use and choose
 * a teammate"): the pick IS the aim, so the walk is information the row
 * carries rather than a reason to refuse it — a player with two friends down
 * picks the one they can actually reach afterwards. `from` is the leader's
 * tile when the store has one; without it the distance reads 0 rather than
 * inventing a number.
 */
export function downedTargetRows(
    bodies: readonly DownedTargetMember[],
    floor: number,
    from?: { x: number; y: number },
): PartyTargetRow[] {
    return bodies.map(body => ({
        id: body.peerId,
        peerId: body.peerId,
        name: body.name,
        isLeader: false,
        fact: logLine('story.party.revive.where', {
            floor,
            x: body.x,
            y: body.y,
            tiles: from ? chebyshev(from, body) : 0,
        }),
        disabled: false,
    }));
}
