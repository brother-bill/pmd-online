import type { ItemResolution } from './item-resolution';
import { BALANCE } from '../../../shared/config/balance.config';
import { KECLEON_SHOPKEEPER_ID } from '../../../shared/config/shops/kecleon-shop.config';
import { chebyshev, deltaToDir, DIRECTION_OFFSETS } from '../../../shared/lib/grid/grid-util';
import type { Direction8 } from '../../../shared/types/grid';
import { logLine, type LogLine } from '../../../shared/lib/log-line/log-line';
import type {
    FloorEvent,
    FloorEventBody,
    FloorIntent,
    GridPos,
    PeerItemFlight,
    PeerSelfEffect,
    PeerVfxHit,
    ReplicatedHit,
    ResolvedStrike,
    SharedFloorWeather,
    StrikeRefusal,
} from './protocol';
import type { FloorItemInstance, FloorSimState } from './floor-state';
import { floorLeaves, isFloorsOwnDrop, mayCrossFloors } from './party-goods';
import type { ScenePhase } from './scene-sync';
import { fitStrikeMs, fitStrikeOutcome } from './parse';
import {
    applyEvent,
    clampAllowance,
    defeatRoster,
    enemyAt,
    escortAt,
    floorItemAt,
    decidingPeers,
    isAtStairs,
    isDeciding,
    isDowned,
    isEnemyDefeated,
    isSparring,
    isWallBroken,
    peerAt,
    regularOnlyAfterHits,
    regularOnlyKill,
    roundLaggards,
    roundShouldAdvance,
    shopDebtFor,
    shopTransactionWatermark,
    stairsTransitionWatermark,
    teamOf,
    trapReportWatermark,
} from './floor-state';
import {
    decideByElimination,
    decideByTurnLimit,
    orderHitsBySpeed,
    turnLimitReached,
} from './dojo-match';

/** A player-vs-player hit waiting for the round's speed-ordered flush. */
interface BufferedPeerHit {
    from: string;
    targetPeerId: string;
    damage: number;
    moveName?: string;
    status?: string[];
    crit?: boolean;
    eff?: number;
    vfx?: PeerVfxHit[];
    speed?: number;
}

/**
 * What the floor host's engine made of one strike (doc 55 §4.3): a peer's,
 * resolved from its `strike` intent by `resolvePartyStrike`, or the host's
 * own, resolved by its own engine at its hit frame. `FloorHost` turns it
 * into the ordered `strikeResolved` and everything a KO sets off.
 */
export interface HostStrikeOutcome {
    /** The move, or the regular attack's wire name. */
    moveName: string;
    /**
     * The action was the regular attack: no move, and not Struggle, which
     * goes to the host under the regular attack's name (`strike.struggle`).
     * The regular-only EXP ledger reads it (`strikeResolved.regular`).
     */
    regular?: boolean;
    /** Where the action went (a confused swing's is the roll's). */
    direction: string;
    /** The attacker's tile when it resolved. */
    at: GridPos;
    spd?: number;
    strikes: ResolvedStrike[];
    self?: PeerSelfEffect;
    log: LogLine[];
    /** Enemies the action knocked out, in the order they fell. */
    defeats: readonly string[];
    /**
     * The `defeats` nobody earned (a foe a Destiny Bond took down with its
     * caster): each still leaves every board, with an EMPTY EXP roster, as a
     * trap's KO does (`defeatEnemy.byPlayer`). Host-local, never on the wire.
     */
    uncredited?: readonly string[];
    hitDelayMs?: number;
    animMs?: number;
    /** A later swing of a turn its first swing already spent. */
    followUp?: boolean;
    /**
     * Volt Switch: the teammate player right behind the attacker, with whom
     * it trades tiles. Host-local (never on the wire): `resolvedStrike`
     * orders the trade as two free `peerMoved`s behind the strike.
     */
    swapWith?: string;
    /** The moves that hurt a foe, for the attacker's own rank points (`strikeResolved.foeHurtBy`). */
    foeHurtBy?: readonly string[];
    /**
     * Items the KOs left on the floor, already laid on the host's own board
     * (a teammate's Pay Day pile, `resolveHostedStrike`). Host-local (never
     * on the wire): `resolvedStrike` orders each as the host's own
     * `itemDropped` behind the KOs. Never filled for the host's own strike,
     * whose KOs drop through its engine and report themselves.
     */
    drops?: readonly HostStrikeDrop[];
}

/** One item a resolved strike left on the floor (`HostStrikeOutcome.drops`). */
export interface HostStrikeDrop {
    /** The tile it landed on, on the host's board. */
    at: GridPos;
    itemKey: string;
    count: number;
}

/**
 * A thrown item the floor host resolved (doc 55 ticket 8) — what its scene's
 * engine hands back for `FloorHost.throwItem` to order as one `itemUsed`.
 */
export interface HostThrowOutcome {
    /** The way it was thrown. */
    direction: string;
    /** The thrower's tile when it resolved. */
    at: GridPos;
    /** The flight on the host's board, with its launch → landing time. */
    flight: PeerItemFlight;
    /** One hit per body the host owns on the line, in flight order. */
    hits: ReplicatedHit[];
    /** Aftermath on the thrower's own body: the owner applies it. */
    self?: PeerSelfEffect;
    log: LogLine[];
    /** Enemies it knocked out, in the order they fell. */
    defeats: readonly string[];
}

/** Admits a `strike` and resolves it: the outcome, or why it would not. */
export type StrikeResolver = () => HostStrikeOutcome | StrikeRefusal;

/** Live HP the host reads from presence when a match needs it. */
export type PeerVitals = Record<string, { hp: number; maxHp: number } | undefined>;

/**
 * Intents that are a TURN — the things a defeated player can no longer do.
 * Claims, drops, KO reports and the like are consequences of an action
 * already spent (or somebody else's), so they are not listed here.
 */
const ACTION_INTENTS: ReadonlySet<FloorIntent['kind']> = new Set<FloorIntent['kind']>([
    'move',
    'attack',
    'strike',
    'useItem',
    'wait',
    'throwItem',
]);

/** One player's walk into a teammate, waiting for the walk back (`FloorHost.offerSwap`). */
interface SwapOffer {
    /** Where the offerer stood, and the teammate's tile they walked into. */
    from: GridPos;
    to: GridPos;
    /** The round it was made in, and the offerer's spend count then. */
    round: number;
    spent: number;
    /** The offerer's allowance, for the step the swap charges them. */
    spd?: number;
}

/** Still the offerer's last word: same round, same tile, nothing spent since. */
function offerStands(
    offer: SwapOffer,
    state: FloorSimState,
    offerer: { pos: GridPos; spent: number },
): boolean {
    return offer.round === state.round && offer.spent === offerer.spent && sameTile(offer.from, offerer.pos);
}

/**
 * Whether taking part of this pile can leave `left` on the tile (doc 104 §7).
 * Kecleon sells a ware whole and a job's item is always taken whole, so
 * neither leaves anything. With no ledger entry the pile is the floor's own.
 */
function leavesPile(pile: FloorItemInstance | undefined, itemKey: string, left: number): boolean {
    if (pile === undefined) return floorLeaves(itemKey, left);
    return left < pile.count && pile.shopPrice === undefined && pile.missionId === undefined;
}

function sameTile(a: GridPos, b: GridPos): boolean {
    return a.x === b.x && a.y === b.y;
}

/** An outlaw's enemy id is its mission's (`spawnOutlaw`), and so is a bodyguard job's attacker's. */
const OUTLAW_PREFIX = 'outlaw-';

/**
 * The client a mission guards on this floor, if it is a bodyguard job: the
 * only escort that shares a floor with its mission's completion, since a plain
 * one completes on arrival and is not placed. `down` covers one whose HP has
 * been ordered to 0 with its defeat still to come.
 */
function guardedClient(
    state: FloorSimState,
    missionId: string,
): { escortId: string; species: string; down: boolean } | undefined {
    const escort = state.escorts?.[`escort-${missionId}`];
    if (!escort) return undefined;
    return { escortId: escort.escortId, species: escort.species, down: escort.defeated === true || escort.hp <= 0 };
}

/**
 * Host-side intent validation (design doc 10 §2): the floor host runs this
 * over incoming intents and broadcasts the produced events. Pure — the
 * transport layer owns clocks, timers, and sending.
 *
 * Round lockstep (doc 10 §3): each action intent spends one of the sender's
 * per-round allowance; an intent from a peer who already spent their
 * allowance is rejected until the round advances. When the last owed action
 * lands, the host appends `roundAdvanced` in the same batch.
 */
export class FloorHost {
    private nextSeq: number;
    /**
     * Player-vs-player hits landed this round, awaiting the speed-ordered
     * flush (doc 25 §6). Sparring only — co-op friendly fire keeps landing
     * the instant it is reported.
     */
    private pendingPeerHits: BufferedPeerHit[] = [];
    /**
     * Teammate swaps offered and not yet answered, by the player who walked
     * into the other (owner 2026-11-06, doc 10 §3.1). A swap between two
     * players is MUTUAL: each walks into the other in the same round. The
     * first walk is a bump that spends nothing and leaves its offer here;
     * the answering walk turns the pair into the swap. An offer stands for
     * the round it was made in, while its maker has neither moved nor spent
     * an action since (`offerStands`), and any other action of theirs
     * withdraws it. Host-local like `pendingPeerHits`: a migrated host
     * starts with none, and an unanswered bump simply has to be repeated.
     */
    private swapOffers = new Map<string, SwapOffer>();

    /**
     * `dropReach` is the furthest a player's dropped item may land from them,
     * asked as a drop arrives: a throw's range, or a Long Toss's while the
     * party has one (doc 88 §8 EX-6f, `PartySessionService.throwReach`).
     */
    constructor(
        private readonly floor: number,
        startSeq = 0,
        private readonly dropReach: () => number = () => BALANCE.throwRange,
    ) {
        this.nextSeq = startSeq + 1;
    }

    /** Resume issuing after host migration (doc 10 §4). */
    resumeFrom(seq: number): void {
        this.nextSeq = seq + 1;
    }

    /**
     * Is `from` near enough to `at` to be given what lies there? A drop's own
     * rule and tolerance (`dropReach`), so a player whose last steps the host
     * has not taken yet keeps the pickup. The host's own claims are its own
     * simulation's (a wild's pickup, a trap or a blast anywhere on the
     * floor) and are not measured.
     */
    private reachesItem(state: FloorSimState, from: string, at: GridPos): boolean {
        if (from === state.hostId) return true;
        const claimant = state.peers[from];
        return claimant !== undefined && chebyshev(claimant.pos, at) <= this.dropReach();
    }

    private emit(body: FloorEventBody): FloorEvent {
        return { seq: this.nextSeq++, floor: this.floor, body };
    }

    /**
     * A move decision opened or closed, or a stairs vote that is over (doc 97
     * §5.3). Both are stated, never toggled, so a repeat orders nothing. The
     * vote's end is only recorded here; `releaseLeave` lets the party go.
     */
    private orderExitWord(
        state: FloorSimState,
        from: string,
        { deciding, note, leave }: Extract<FloorIntent, { kind: 'stairsWait' }>,
    ): FloorEvent[] {
        const events: FloorEvent[] = [];
        const about = { kind: 'peerAtStairs', peerId: from, waiting: isAtStairs(state, from) } as const;
        // A note is news each time, but only from somebody the party waits for.
        const said = deciding && state.partyLeave?.go === false ? note : undefined;
        if (deciding !== undefined && (deciding !== isDeciding(state, from) || said !== undefined)) {
            events.push(this.emit({ ...about, deciding, ...(said !== undefined ? { note: said } : {}) }));
        }
        if (leave !== undefined && state.partyLeave?.from !== leave.from) {
            events.push(this.emit({ ...about, leave: { ...leave, go: false } }));
        }
        return events;
    }

    /**
     * The party's vote is over and nobody has a move decision open: it
     * leaves. The one place that is decided, asked after every change to
     * either half, so a decision opened in the vote's last moment holds the
     * whole party or nobody.
     */
    releaseLeave(state: FloorSimState): FloorEvent[] {
        const leave = state.partyLeave;
        if (!leave || leave.go || decidingPeers(state).length > 0) return [];
        return [this.emit({
            kind: 'peerAtStairs',
            peerId: state.hostId,
            waiting: isAtStairs(state, state.hostId),
            leave: { ...leave, go: true },
        })];
    }

    /** Publish peer-to-host delivery watermarks on the ordered event stream. */
    intentsSeen(through: Record<string, number>): FloorEvent {
        return this.emit({ kind: 'intentsSeen', through });
    }

    /**
     * A fresh floor-item instance id (see `FloorItemInstance`). Derived from
     * the seq the next event will carry, which is the floor's one ordered
     * host-owned counter — so ids are unique without a clock, a random draw
     * (both banned in the deterministic sim) or a round trip, and a migrated
     * host resuming from `resumeFrom` cannot re-issue one.
     */
    private mintInstanceId(): string {
        return `i${this.floor}:${this.nextSeq}`;
    }

    /**
     * A player walked into a teammate (owner 2026-11-06, doc 10 §3.1). On
     * its own that is a bump, like a wall: no event, nothing spent, and the
     * sender's client has already shown it. It is kept as an offer, and if
     * the teammate has an offer standing the other way, the pair is the
     * swap: both step, in one ordered batch, and each step spends its
     * player's turn exactly as a step of their own would.
     *
     * Refused outright (no offer kept) when either player has no action
     * left this round — the teammate has locked a different action, so the
     * walk is a wall — or when the two are not neighbours, not on one team
     * (an arena), or the tile holds nobody standing.
     */
    private offerSwap(
        state: FloorSimState,
        from: string,
        intent: Extract<FloorIntent, { kind: 'move' }>,
    ): FloorEvent[] {
        const peer = state.peers[from];
        if (!peer || isAtStairs(state, from) || this.allowanceSpent(state, from, intent.spd)) return [];
        if (chebyshev(peer.pos, intent.to) !== 1) return [];
        const partner = peerAt(state, intent.to, from);
        if (!partner || teamOf(state, partner.peerId) !== teamOf(state, from)) return [];
        if (this.allowanceSpent(state, partner.peerId)) return [];
        const theirs = this.swapOffers.get(partner.peerId);
        if (!theirs || !offerStands(theirs, state, partner) || !sameTile(theirs.to, peer.pos)) {
            this.swapOffers.set(from, {
                from: { ...peer.pos },
                to: { ...intent.to },
                round: state.round,
                spent: peer.spent,
                spd: intent.spd,
            });
            return [];
        }
        this.swapOffers.delete(from);
        this.swapOffers.delete(partner.peerId);
        return this.spendAndMaybeAdvance(state, [
            this.emit({
                kind: 'peerMoved',
                peerId: from,
                to: { ...intent.to },
                roomIndex: intent.roomIndex,
                spd: intent.spd,
                swap: true,
            }),
            this.emit({
                kind: 'peerMoved',
                peerId: partner.peerId,
                to: { ...peer.pos },
                roomIndex: peer.roomIndex,
                spd: theirs.spd,
                swap: true,
            }),
        ]);
    }

    /** Spend an action; append roundAdvanced when it was the last one owed. */
    private spendAndMaybeAdvance(
        state: FloorSimState,
        actionEvents: FloorEvent[],
    ): FloorEvent[] {
        // Replay the batch over a scratch state to see where the round lands
        let scratch = state;
        for (const event of actionEvents) scratch = applyEvent(scratch, event);
        if (roundShouldAdvance(state, scratch)) {
            this.closeRound(scratch, actionEvents);
        }
        return actionEvents;
    }

    /**
     * End-of-round sequence, shared by every path that can complete one
     * (an action, the AFK timer, a departure): flush the round's buffered
     * peer hits in speed order FIRST, then turn the round over. Damage that
     * landed during round N belongs to round N — resolving it after the
     * advance would let a fighter act again on HP they should have lost.
     */
    private closeRound(scratch: FloorSimState, into: FloorEvent[]): void {
        for (const event of this.flushPeerHits()) {
            into.push(event);
            scratch = applyEvent(scratch, event);
        }
        into.push(this.emit({ kind: 'roundAdvanced', round: scratch.round + 1 }));
    }

    /**
     * Drain the round's buffered player-vs-player hits into ordered events,
     * fastest attacker first (doc 25 §6). Public so the presence sweep can
     * flush before it advances a round on a departure.
     */
    flushPeerHits(): FloorEvent[] {
        if (this.pendingPeerHits.length === 0) return [];
        const ordered = orderHitsBySpeed(this.pendingPeerHits);
        this.pendingPeerHits = [];
        return ordered.map(hit =>
            this.emit({
                kind: 'peerAttackApplied',
                targetPeerId: hit.targetPeerId,
                byPeerId: hit.from,
                damage: hit.damage,
                moveName: hit.moveName,
                status: hit.status,
                crit: hit.crit,
                eff: hit.eff,
                vfx: hit.vfx,
            }),
        );
    }

    /** Drop a departed/eliminated fighter's buffered swings (forfeit path). */
    private dropPendingHitsFrom(peerId: string): void {
        this.pendingPeerHits = this.pendingPeerHits.filter(hit => hit.from !== peerId);
    }

    /** A peer still owes nothing this round → their action intents wait. */
    private allowanceSpent(state: FloorSimState, peerId: string, spd?: number): boolean {
        const peer = state.peers[peerId];
        if (!peer) return false;
        return peer.spent >= clampAllowance(spd, peer.allowance);
    }

    /**
     * Validate an intent against the authoritative state.
     * Returns the ordered events to broadcast, or [] when rejected.
     *
     * A `strike` needs the floor host's engine to resolve, so it arrives with
     * its envelope `seq` and the resolver (`strike`); one validated without
     * them has nothing to answer and nothing to resolve with.
     */
    validate(
        state: FloorSimState,
        from: string,
        intent: FloorIntent,
        strike?: { seq: number; resolve: StrikeResolver },
    ): FloorEvent[] {
        // Before the downed drop below: a strike is ANSWERED either way, so
        // the attacker's gate opens on an ordered event (doc 55 §4.3).
        if (intent.kind === 'strike') {
            return strike ? this.strike(state, from, strike.seq, intent.spd, strike.resolve) : [];
        }
        // A downed player takes no turns (owner report 2026-09-21): they are
        // out of the round until a revive, so an action intent from them is
        // dropped OUTRIGHT rather than rejected — a `moveRejected` would warp
        // a body that is not supposed to be walking anywhere. Everything else
        // (chat lives off this channel entirely, and being revived is
        // somebody ELSE's intent) still goes through.
        if (isDowned(state, from) && ACTION_INTENTS.has(intent.kind)) return [];
        // Anything else the offerer does this round is their answer instead.
        if (ACTION_INTENTS.has(intent.kind) && !(intent.kind === 'move' && intent.swapOffer)) {
            this.swapOffers.delete(from);
        }
        switch (intent.kind) {
            case 'peerCue':
                return [this.emit({ ...intent, peerId: from })];
            case 'move': {
                if (intent.swapOffer) return this.offerSwap(state, from, intent);
                // Moves carry ABSOLUTE positions and are (almost) always
                // accepted: position honesty beats turn accounting. Traps,
                // warp orbs, and knockback reposition a player who already
                // spent their allowance — rejecting those strands the
                // sprite off the shared grid forever. Honest clients are
                // rate-limited by the local turn gate; the reducer simply
                // won't spend past the allowance. The one hard rejection
                // is a same-tile race: the loser must roll back or the two
                // screens disagree about who stands where.
                //
                // `peerAt` counts only players who are STANDING: a fallen
                // teammate reserves nothing, so walking over the tile they
                // died on is an ordinary step. It used to be an 'occupied'
                // rejection, and the rollback that followed is the "players
                // couldn't walk past me and end up getting teleported back"
                // in the 2026-09-21 owner report.
                const peer = state.peers[from];
                // An ENEMY on the tile is the one other hard rejection
                // (2026-09-21). `peerAt` only knows about players, so the
                // reducer used to happily seat a player on a tile the host's
                // own enemy was standing on — and then the host's LOCAL grid
                // refused to move that player's mirror there, because two
                // bodies on one square is exactly what EntityGrid exists to
                // prevent. Shared state and the host's own board disagreed
                // from then on, and no reconciler could see it: the mover's
                // drift check compares against the shared state that already
                // agreed with them, and the enemy's drift check on every
                // other client refuses to warp an enemy onto an occupied
                // tile. `scripts/mp-two-clients.mjs` caught it as
                // `[EntityGrid] enemy-3 cannot step onto player at 19,4`,
                // repeating for seconds with the enemy a tile out of place.
                //
                // Rejecting means the mover rolls back — the same path a
                // same-tile race with a teammate already takes — and their
                // local engine, which never walks into an enemy on purpose,
                // learns its board was stale.
                // …except the calm Kecleon shopkeeper (owner 2026-10-05),
                // whom a DELIBERATE step trades places with, exactly like a
                // teammate below. His half is an enemy step marked `swap`,
                // which every client replays (this one included — its own sim
                // never took it), and it is ordered FIRST: the mover's mirror
                // yields his tile and parks on the one he left
                // (`EntityGrid.claimStep`), while the mover's own client —
                // which traded locally — already has him there.
                const keeperStep =
                    peer && intent.swap ? shopkeeperSwapStep(state, peer.pos, intent.to) : undefined;
                if (peer && keeperStep) {
                    return this.spendAndMaybeAdvance(state, [
                        this.emit(keeperStep),
                        this.emit({
                            kind: 'peerMoved',
                            peerId: from,
                            to: intent.to,
                            roomIndex: intent.roomIndex,
                            spd: intent.spd,
                        }),
                    ]);
                }
                if (peer && (enemyAt(state, intent.to) || escortAt(state, intent.to))) {
                    return [
                        this.emit({
                            kind: 'moveRejected',
                            peerId: from,
                            at: { ...peer.pos },
                            reason: 'occupied',
                        }),
                    ];
                }
                const occupant = peerAt(state, intent.to, from);
                if (occupant) {
                    // A step onto a teammate's tile is a same-tile RACE (the
                    // mover thought the tile was empty), and the loser rolls
                    // back. It is never a swap, not even with `swap` set (an
                    // older client that traded locally): a swap between two
                    // players is mutual (owner 2026-11-06), and it reaches
                    // the host as two `swapOffer`s (`offerSwap`). Anything
                    // else would let one player shove another off a tile.
                    if (!peer) return [];
                    return [
                        this.emit({
                            kind: 'moveRejected',
                            peerId: from,
                            at: { ...peer.pos },
                            reason: 'occupied',
                        }),
                    ];
                }
                // A collapsed walk (doc 39 §2.5.1) is still one move: its
                // `via` rides the one event, and every client fires its
                // per-step tile triggers along it. Only the landing tile is
                // checked above, so a race there rolls the whole walk back.
                return this.spendAndMaybeAdvance(state, [
                    this.emit({
                        kind: 'peerMoved',
                        peerId: from,
                        to: intent.to,
                        roomIndex: intent.roomIndex,
                        spd: intent.spd,
                        ...(intent.via && intent.via.length > 0
                            ? { via: intent.via.map(tile => ({ ...tile })) }
                            : {}),
                    }),
                ]);
            }

            case 'attack': {
                const acted = (followUp = false) => this.emit({
                    kind: 'peerActed',
                    peerId: from,
                    direction: intent.direction,
                    moveName: intent.moveName,
                    spd: intent.spd,
                    vfx: intent.vfx,
                    hitDelayMs: intent.hitDelayMs,
                    animMs: intent.animMs,
                    sfx: intent.sfx,
                    ...(followUp ? { followUp } : {}),
                });
                // A later strike of a turn its first strike already spent:
                // particles for the room, no charge, no round to advance.
                if (intent.followUp) return [acted(true)];
                if (this.allowanceSpent(state, from, intent.spd)) return [];
                return this.spendAndMaybeAdvance(state, [acted()]);
            }

            case 'wait': {
                if (this.allowanceSpent(state, from, intent.spd)) return [];
                return this.spendAndMaybeAdvance(state, [
                    this.emit({ kind: 'peerWaited', peerId: from, spd: intent.spd }),
                ]);
            }

            case 'throwItem': {
                if (this.allowanceSpent(state, from, intent.spd)) return [];
                return this.spendAndMaybeAdvance(state, [
                    this.emit({
                        kind: 'peerThrew',
                        peerId: from,
                        direction: intent.direction,
                        itemKey: intent.itemKey,
                        // The thrower's own flight and whirl, so every screen
                        // plays the throw in the thrower's order.
                        ...(intent.flight ? { flight: intent.flight } : {}),
                        ...(intent.hitDelayMs !== undefined ? { hitDelayMs: intent.hitDelayMs } : {}),
                        ...(intent.animMs !== undefined ? { animMs: intent.animMs } : {}),
                    }),
                    // peerThrew doubles as the action spend via a paired wait
                    this.emit({ kind: 'peerWaited', peerId: from, spd: intent.spd }),
                ]);
            }

            case 'claimItem': {
                // SNATCH (owner ruling 2026-09-21): the first claim the host
                // resolves wins, whoever sent it — and EVERY claim produces a
                // broadcast verdict, win or lose. That is the half that was
                // missing. A lost claim used to return [], which reached
                // nobody: the loser kept the item, every other client kept
                // showing it, and only a claim the host itself had sent was
                // ever rolled back — so the rule ran in one direction only.
                //
                // The refusal being an EVENT rather than silence is also what
                // stops an item becoming two. A floor item is a real item:
                // picking it up writes a run inventory that run end banks into
                // the save, so "claimed exactly once" is the only thing
                // standing between one object and two. Returning [] told the
                // host's own client (it sees its intents synchronously) and
                // nobody else — so a NON-host whose claim lost kept the item
                // it had already banked, and the party ended the run with two.
                // That is the thrown-gift duplication (#202): a thrown item is
                // created at runtime by one client, so both the thrower and the
                // catcher hold a floor copy, and both could bank it.
                //
                // Claims ride along a move; they don't spend an action.
                const existing = floorItemAt(state, intent.at);
                // Nobody has it yet, and the claimant stands nowhere near it
                // (doc 100 §4.8). The item stays on every floor, which is
                // what `outOfReach` tells them: nobody took it.
                if (existing?.by === undefined && !this.reachesItem(state, from, intent.at)) {
                    return [
                        this.emit({
                            kind: 'itemClaimRejected',
                            peerId: from,
                            at: intent.at,
                            itemKey: intent.itemKey,
                            outOfReach: true,
                        }),
                    ];
                }
                const missionClaim = intent.missionId !== undefined || existing?.missionId !== undefined;
                const validMissionClaim =
                    intent.missionId !== undefined &&
                    existing?.missionId === intent.missionId &&
                    existing.itemKey === intent.itemKey &&
                    (existing.ownerPeerIds?.length ?? 0) > 0;
                if (missionClaim && !validMissionClaim) {
                    return [
                        this.emit({
                            kind: 'itemClaimRejected',
                            peerId: from,
                            at: intent.at,
                            itemKey: intent.itemKey,
                        }),
                    ];
                }
                if (existing?.by !== undefined) {
                    // Settled already — and WHO is asking decides the answer.
                    if (existing.by === from) {
                        // The winner replaying a claim it never saw confirmed.
                        // A sender that missed the ordered watermark retries
                        // through the generic intent outbox; answering
                        // that repeat with a REJECTION would roll back an item
                        // this peer rightfully won and has already banked.
                        // Re-assert the standing verdict instead: the reducer
                        // no-ops on it and the winner's client simply stops
                        // re-asserting.
                        return [
                            this.emit({
                                kind: 'itemClaimed',
                                peerId: existing.by,
                                at: intent.at,
                                itemKey: existing.itemKey,
                                instanceId: existing.id,
                                missionId: existing.missionId,
                                recipientPeerId: existing.recipientPeerId,
                                count: existing.count,
                                shopPrice: existing.shopPrice,
                            }),
                        ];
                    }
                    // A genuine loser. Name THEM, so the rollback is theirs
                    // alone and every other client still learns the tile is
                    // spent (`itemClaimRejected` retires it everywhere).
                    return [
                        this.emit({
                            kind: 'itemClaimRejected',
                            peerId: from,
                            at: intent.at,
                            itemKey: intent.itemKey,
                        }),
                    ];
                }
                if (existing !== undefined && existing.itemKey !== intent.itemKey) {
                    // The tile is free, but it is holding something ELSE —
                    // a drop re-stocked it. So this claim is about an item
                    // that no longer exists, and crediting it would hand the
                    // claimer a stack they never touched and delete it from
                    // every other floor.
                    //
                    // Silence is safe here, and only here. For a drop to
                    // land on this tile at all, the tile was free on the
                    // DROPPER's client (every bag→floor path skips an
                    // occupied tile), which for a tile somebody is claiming
                    // means the claim before this one was already settled
                    // and broadcast. So the sender is merely behind on an
                    // `itemClaimed` that clears its pending claim and stops
                    // its re-assert the moment it lands — and a client that
                    // somehow misses that heals off the snapshot ledger.
                    return [];
                }
                // What a partial take left is the same item on the same tile.
                // A claim that names another instance was sent before its
                // claimant heard of that take: they roll it back on that
                // take's `itemClaimed`, so it is answered as above. A build
                // that names none takes the leftover whole.
                if (existing?.leftBy !== undefined && intent.seen !== undefined && intent.seen !== existing.id) {
                    return [];
                }
                if (intent.left !== undefined && !leavesPile(existing, intent.itemKey, intent.left)) {
                    // Nothing on this tile could leave that many. Nobody took
                    // it, which is what `outOfReach` tells every floor.
                    return [
                        this.emit({
                            kind: 'itemClaimRejected',
                            peerId: from,
                            at: intent.at,
                            itemKey: intent.itemKey,
                            outOfReach: true,
                        }),
                    ];
                }
                const missionRecipient = existing?.missionId
                    ? this.missionItemRecipient(existing.ownerPeerIds ?? [], from, state)
                    : undefined;
                const events = [
                    this.emit({
                        kind: 'itemClaimed',
                        peerId: from,
                        at: intent.at,
                        itemKey: existing?.itemKey ?? intent.itemKey,
                        // An item nobody has touched has no ledger entry yet
                        // (the seeded spawn is identical everywhere, so it
                        // needs none until the floor has to agree about it).
                        // Mint its instance here, from the ordered seq.
                        instanceId: existing?.id ?? this.mintInstanceId(),
                        missionId: existing?.missionId,
                        recipientPeerId: missionRecipient?.peerId,
                        ownerPending: missionRecipient?.pending ? true : undefined,
                        count: existing?.count,
                        shopPrice: existing?.shopPrice,
                        consumed: intent.consumed ? true : undefined,
                        ...(intent.left !== undefined ? { left: intent.left } : {}),
                    }),
                ];
                if (intent.left !== undefined) {
                    // The rest of the pile, in the same batch: on no screen is
                    // it ever gone, and nobody can claim it in between.
                    events.push(this.emit({
                        kind: 'itemDropped',
                        byPeerId: existing?.from ?? from,
                        at: intent.at,
                        itemKey: intent.itemKey,
                        count: intent.left,
                        instanceId: this.mintInstanceId(),
                        leftBy: from,
                        ...(existing?.from === undefined ? { spawned: true as const } : {}),
                    }));
                }
                return events;
            }

            case 'adoptMissionItem': {
                const claim = state.missionItemClaims?.[intent.missionId];
                if (
                    !claim ||
                    !state.peers[from] ||
                    (!claim.ownerPending && state.peers[claim.recipientPeerId] !== undefined)
                ) return [];
                // A negotiated owner returning under the same transport id
                // wins directly. Otherwise every old owner id must still be
                // absent: only then is this the reconnect/new-id path. The
                // caller's accepted ledger is the final ownership gate, just
                // as it is when rebuilding the retained run mission plan.
                const presentOwner = claim.ownerPeerIds.find(
                    peerId => state.peers[peerId] !== undefined,
                );
                if (presentOwner !== undefined && presentOwner !== from) return [];
                return [
                    this.emit({
                        kind: 'missionItemAdopted',
                        missionId: intent.missionId,
                        recipientPeerId: from,
                    }),
                ];
            }

            case 'enemyEffect':
                // Ordered pass-through (doc 10 §2): the reporter already
                // applied it locally; everyone else replays it so enemy
                // stats agree wherever damage is next calculated
                if (isEnemyDefeated(state, intent.enemyId)) return [];
                return [
                    this.emit({
                        kind: 'enemyEffectSet',
                        enemyId: intent.enemyId,
                        byPeerId: from,
                        status: intent.status,
                        boosts: intent.boosts,
                    }),
                ];

            case 'defeatEnemy':
                // First kill wins (doc 10 §2): the reporter already resolved
                // the KO in its local sim; the host just orders it so every
                // peer removes the same enemy exactly once. Runs through the
                // round check because a kill can END combat (danger-scoped
                // rounds): if the last engaged player had already acted, the
                // round must flush now, not on the next action.
                //
                // The ordered event also carries the EXP roster (owner
                // 2026-09-21: the fight pays everyone who was IN it). The
                // host is the one client that has seen every human's
                // position every round, so its ledger is the authoritative
                // one — freezing it here is what stops two clients
                // disagreeing about who was in range.
                if (isEnemyDefeated(state, intent.enemyId)) return [];
                return this.spendAndMaybeAdvance(state, [
                    this.emit({
                        kind: 'enemyDefeated',
                        enemyId: intent.enemyId,
                        byPeerId: from,
                        // …and pays nobody for a kill the TEAM didn't make:
                        // a trap or an enemy's Explosion earns a solo player
                        // no EXP, so it must not earn a party any either.
                        participants:
                            intent.byPlayer === false
                                ? []
                                : defeatRoster(state, intent.enemyId, from),
                        // Not a strike's or a throw's KO (those come out of
                        // `strikeAftermath`): the ledger as it stands. A
                        // tick or a trap finishing a regular-only enemy
                        // leaves its mark above 0, so this pays in full.
                        regularOnly: regularOnlyKill(state.enemyRegularOnly, intent.enemyId),
                    }),
                ]);

            case 'completeMission': {
                // Only objectives in the starter-negotiated plan may enter
                // shared state. Repeats are acknowledgements by silence: the
                // completion is already in snapshots/history and save writes
                // are owner-idempotent.
                if (!(state.missionIds ?? []).includes(intent.missionId)) return [];
                if ((state.completedMissions ?? []).includes(intent.missionId)) return [];
                // An outlaw still on its feet is no finished job (the KO is
                // always reported ahead of this). A bodyguard job's attacker
                // is one too, for a peer that could not place it and reports
                // the arrival while everybody else is still fighting it; and
                // that job needs its client standing.
                const guarded = guardedClient(state, intent.missionId);
                const attackerId = `${OUTLAW_PREFIX}${intent.missionId}`;
                if (guarded?.down) return [];
                if (state.enemies?.[attackerId] && !isEnemyDefeated(state, attackerId)) return [];
                return [
                    this.emit({
                        kind: 'missionCompleted',
                        missionId: intent.missionId,
                        byPeerId: from,
                    }),
                ];
            }

            case 'dropItem': {
                // The dropper already put it on their own floor, so this is
                // still an ordered pass-through, and it still costs no action
                // — the trap/step that caused it already spent one.
                //
                // MP-1 (doc 19 §1), though: a dropped item is a REAL item.
                // Every other client materialises it, picking it up puts it in
                // a run inventory, and run end writes that inventory to the
                // save (`returnLootToBag`) and then to the server. So the host
                // validates what it CAN:
                //
                // - the dropper holds a place in this floor's roster. A peer
                //   who is not in the fight cannot litter in it, and without a
                //   roster entry there is no authoritative position to check
                //   the drop against — refusing is the safe direction.
                // - the tile is within reach of where the host believes they
                //   stand. Every real drop is a consequence of something that
                //   happened at the dropper's own tile: a full-bag swap lands
                //   on it, a Trip-trap scatter one step off it, and a thrown
                //   item that nobody caught backtracks along its flight, so
                //   a throw's range is the furthest honest drop there is
                //   (`dropReach`: longer while the party has a Long Toss).
                //   This is what stops a peer planting loot under your feet,
                //   or on the stairs, from across the floor.
                //
                // What the host CANNOT check is whether the sender ever held
                // the item: bags are client-authoritative by design (doc 10
                // §5 — the same reason a revive is just ordered), and there is
                // no server to ask. The item KEY is at least known to exist
                // (`parse.ts`'s `itemKey`), so a peer can no longer invent one.
                const dropper = state.peers[from];
                if (!dropper) return [];
                if (chebyshev(dropper.pos, intent.at) > this.dropReach()) return [];
                // The floor follows the trade table (doc 100 §4.8): what a
                // trade refuses stays on the dropper's own floor, and only a
                // drop the floor could have made is anything else.
                if (!mayCrossFloors(state, intent)) return [];
                // A caught throw (doc 06 §3.6) names who takes it. A catcher
                // who is not on this floor — gone, or never was — or is the
                // thrower is dropped from the event and the item simply lies
                // there: the drop is the real item, the catch only a pickup
                // on somebody's behalf, so refusing the name loses nothing.
                const catcherPeerId =
                    intent.catcher !== undefined &&
                    intent.catcher !== from &&
                    state.peers[intent.catcher]
                        ? intent.catcher
                        : undefined;
                return [
                    this.emit({
                        kind: 'itemDropped',
                        byPeerId: from,
                        at: intent.at,
                        itemKey: intent.itemKey,
                        count: intent.count ?? 1,
                        ...(intent.boxFoe !== undefined ? { boxFoe: intent.boxFoe } : {}),
                        // A NEW instance, so the drop is snatchable on its own
                        // terms and is not shadowed by the claim that retired
                        // whatever used to lie there — which is the common
                        // case, because the classic full-bag SWAP drops onto
                        // the very tile it just took an item from.
                        instanceId: this.mintInstanceId(),
                        ...(catcherPeerId !== undefined ? { catcherPeerId } : {}),
                        ...(isFloorsOwnDrop(state, intent) ? { spawned: true as const } : {}),
                    }),
                ];
            }

            case 'stairsWait': {
                // Leaving the fight for the stairs (doc 10 §3). Costs no
                // action — the step onto the stairs already spent one — and
                // the sender is telling the floor something only they can
                // know. The host validates what it can: they hold a place in
                // this roster, the report belongs to this floor, and its
                // transition is newer than the shared watermark.
                if (!state.peers[from]) return [];
                if (intent.floor !== undefined && intent.floor !== state.floor) return [];
                if (intent.deciding !== undefined || intent.leave !== undefined) {
                    return this.orderExitWord(state, from, intent);
                }
                const seen = stairsTransitionWatermark(state, from);
                if (
                    (intent.transitionId !== undefined && intent.transitionId <= seen) ||
                    (intent.transitionId === undefined && seen > 0)
                ) {
                    return [];
                }
                // A numbered transition is also its own acknowledgement. It
                // must be ordered even when the boolean already matches, or
                // `off #2` arriving before delayed `on #1` would record no
                // watermark and the stale `on` could put the player back.
                if (
                    intent.transitionId === undefined &&
                    isAtStairs(state, from) === intent.waiting
                ) {
                    return [];
                }
                const events = [
                    this.emit({
                        kind: 'peerAtStairs',
                        peerId: from,
                        waiting: intent.waiting,
                        transitionId: intent.transitionId,
                    }),
                ];
                // Stepping out of the round can COMPLETE it for everyone who
                // has already acted — and that is the whole point of this
                // intent, so it has to be checked here rather than at the
                // fighting teammate's next action (or, as it was, when the
                // 60s AFK backstop fired).
                let scratch = state;
                for (const event of events) scratch = applyEvent(scratch, event);
                if (roundShouldAdvance(state, scratch)) this.closeRound(scratch, events);
                return events;
            }

            case 'kecleonCheckout': {
                if (!state.peers[from] || state.shopHostile) return [];
                const seen = shopTransactionWatermark(state, from);
                if (
                    (intent.transactionId !== undefined && intent.transactionId <= seen) ||
                    (intent.transactionId === undefined && seen > 0)
                ) {
                    return [];
                }
                const debt = shopDebtFor(state, from);
                if (debt.length === 0) return [];
                const settled = intent.action === 'paid'
                    ? debt
                    : debt.filter(entry =>
                        (intent.items ?? []).some(at =>
                            at.x === entry.at.x && at.y === entry.at.y,
                        ),
                    );
                if (settled.length === 0) return [];
                return [this.emit({
                    kind: 'shopDebtSettled',
                    peerId: from,
                    action: intent.action,
                    transactionId: intent.transactionId,
                    items: settled,
                })];
            }

            case 'shopkeeperSwap': {
                // An ally's walk past the calm shopkeeper (owner 2026-10-05).
                // The ally is not in shared state, so the host checks the
                // half it can see: he is calm and on `from`, and `to` is one
                // step away and held by nobody shared. Refused, his real tile
                // is re-asserted, so the sender — who already traded locally
                // — gets him back, and its ally with him (`swap` steps onto
                // the sender's own ally trade, see `applyReplicatedEnemyMove`).
                if (!state.peers[from]) return [];
                const keeper = state.enemies?.[KECLEON_SHOPKEEPER_ID];
                if (!keeper || keeper.pos.x < 0 || keeper.hp === 0) return [];
                const accepted =
                    !state.shopHostile &&
                    keeper.pos.x === intent.from.x &&
                    keeper.pos.y === intent.from.y &&
                    chebyshev(intent.from, intent.to) === 1 &&
                    !peerAt(state, intent.to) &&
                    !enemyAt(state, intent.to) &&
                    !escortAt(state, intent.to);
                const at = accepted ? intent.to : keeper.pos;
                return [this.emit({
                    kind: 'enemyActed',
                    enemyId: KECLEON_SHOPKEEPER_ID,
                    action: 'move',
                    direction: accepted
                        ? deltaToDir(intent.to.x - intent.from.x, intent.to.y - intent.from.y)
                        : keeper.dir,
                    to: { ...at },
                    swap: true,
                })];
            }

            case 'kecleonTheft': {
                // An unpaid exit is host-validated against the shared claim
                // ledger. Assault is the one debt-free cause: damage to the
                // passive shopkeeper has already gone through enemy damage
                // authority and still turns the whole floor hostile.
                if (!state.peers[from] || state.shopHostile) return [];
                const debt = shopDebtFor(state, from);
                if ((intent.cause ?? 'unpaid') !== 'assault' && debt.length === 0) return [];
                return [this.emit({
                    kind: 'shopTurnedHostile',
                    byPeerId: from,
                    value: debt.reduce((sum, entry) => sum + entry.price, 0),
                })];
            }

            case 'trapSprung': {
                // A trap report is a REPORT, like `defeatEnemy`: the sender
                // already ran it in its own sim and the host just orders it
                // so the tile agrees everywhere. Costs no action — the step
                // that carried the stepper onto the trap already spent one.
                //
                // Two things are checked, and they are the two the host CAN
                // check. The sender holds a place in this floor's roster (a
                // peer who is not in the fight cannot reveal or destroy its
                // traps), and the report is not one we have already applied.
                //
                // The duplicate answer is SILENCE, unlike `claimItem`'s
                // standing-verdict re-emit, and for a reason: the original
                // `trapResolved` advanced the watermark, the downstream
                // channel is ordered and gap-repaired, so the sender is
                // merely behind on an event that is already on its way and
                // will retire its pending report the moment it lands. There
                // is no losing claimant here who needs to be told anything.
                if (!state.peers[from]) return [];
                if (intent.reportId <= trapReportWatermark(state, from)) return [];
                return [
                    this.emit({
                        kind: 'trapResolved',
                        byPeerId: from,
                        reportId: intent.reportId,
                        at: intent.at,
                        trapType: intent.trapType,
                        outcome: intent.outcome,
                        targetPeerId: intent.targetPeerId,
                        targetEnemyId: intent.targetEnemyId,
                        status: intent.status,
                        boosts: intent.boosts,
                    }),
                ];
            }

            case 'breakWall':
                // A REPORT, like `trapSprung`: costs no action, from anybody
                // in this floor's roster. The host does not know terrain and
                // must not pretend to: the breaker's client already checked
                // `canBreakWall` on the same seeded floor every client has.
                //
                // A repeat for a wall already broken is answered with
                // SILENCE, `trapSprung`'s answer and for its reason: the
                // `wallBroken` that settled it is already ordered and on its
                // way, and nobody lost anything that needs telling.
                if (!state.peers[from]) return [];
                if (isWallBroken(state, intent.at)) return [];
                return [this.emit({ kind: 'wallBroken', at: { ...intent.at }, by: from })];

            case 'reviveTeammate':
                // In-session co-op revive (doc 10 §5): the reviver consumed
                // their own Reviver Seed locally — inventories are
                // client-authoritative, so the host just orders the event.
                // Refused for anyone who is not actually down, so two
                // teammates racing to the same body only spend one seed's
                // worth of shared state.
                return this.revivePeer(state, intent.targetPeerId, from);

            case 'attackHitPeer': {
                // Friendly fire between teammates (confusion, room-wide
                // moves) — and, in an arena, the whole point of the match.
                // Either way the attacker resolved it against their cosmetic
                // mirror and only the TARGET owner can make it real, so the
                // host validates the target is on this floor and orders it.
                if (!state.peers[intent.targetPeerId]) return [];
                if (isSparring(state)) {
                    // A decided game takes no further hits — a swing already
                    // in flight when the KO landed must not damage anyone
                    if (state.match?.result !== undefined) return [];
                    // Buffer for the round's speed-ordered flush (doc 25 §6)
                    this.pendingPeerHits.push({
                        from,
                        targetPeerId: intent.targetPeerId,
                        damage: intent.damage,
                        moveName: intent.moveName,
                        status: intent.status,
                        crit: intent.crit,
                        eff: intent.eff,
                        vfx: intent.vfx,
                        speed: intent.speed,
                    });
                    return [];
                }
                return [
                    this.emit({
                        kind: 'peerAttackApplied',
                        targetPeerId: intent.targetPeerId,
                        byPeerId: from,
                        damage: intent.damage,
                        moveName: intent.moveName,
                        status: intent.status,
                        crit: intent.crit,
                        eff: intent.eff,
                        vfx: intent.vfx,
                    }),
                ];
            }

            case 'forfeit':
                // Always accepted: giving up is never blocked, and it is
                // the one way a match can end that nobody has to wait for.
                return this.forfeitPeer(state, from, 'quit');

            case 'faint':
                // Owner-reported, but never taken on the reporter's word —
                // FloorSyncService supplies the host's own presence view of
                // that peer's HP through faintPeer(). Routed there, not here.
                return [];

            case 'itemHitPeer':
                // Thrown supportive item on a teammate (doc 06 §3.6): the
                // thrower consumed the item locally; the TARGET owner
                // applies the real effect. Host just checks the target is
                // actually in this floor's roster and orders the event.
                if (!state.peers[intent.targetPeerId]) return [];
                return [
                    this.emit({
                        kind: 'peerItemApplied',
                        targetPeerId: intent.targetPeerId,
                        byPeerId: from,
                        itemKey: intent.itemKey,
                    }),
                ];

            case 'leaveRun':
                // FloorSyncService routes it (`peerDeparture` with its
                // reason), because a departure can close the round and the
                // round's advance is the service's to order.
                return [];

            default:
                return [];
        }
    }

    // ─── host-authoritative combat (doc 55 §4.3) ───

    /**
     * Why a strike from `from` would not be resolved, or null to resolve it.
     * The same three things that drop an `attack` (`validate` above): a
     * fallen attacker, one parked on the stairs (out of the round), and an
     * allowance already spent this round.
     */
    strikeRefusal(state: FloorSimState, from: string, spd?: number): StrikeRefusal | null {
        if (isDowned(state, from)) return 'downed';
        if (isAtStairs(state, from)) return 'atStairs';
        if (this.allowanceSpent(state, from, spd)) return 'allowance';
        return null;
    }

    /**
     * A peer's `strike` (doc 55 §4.3), charged exactly like an `attack`: a
     * refusal is ANSWERED (`strikeRefused`, ordered) rather than dropped, so
     * the attacker's gate opens on an event and not on a timeout. Admitted,
     * it runs `resolve` — the scene's engine — and orders what came out.
     *
     * A sender with no body on this floor's board has no tile to strike
     * from, which is the `'sheet'` refusal: there is no body to fold its
     * sheet onto.
     */
    strike(
        state: FloorSimState,
        from: string,
        seq: number,
        spd: number | undefined,
        resolve: StrikeResolver,
    ): FloorEvent[] {
        const refusal = this.strikeRefusal(state, from, spd) ?? (state.peers[from] ? null : 'sheet');
        if (refusal) return [this.refuseStrike(from, seq, refusal)];
        const outcome = resolve();
        if (typeof outcome === 'string') return [this.refuseStrike(from, seq, outcome)];
        return this.resolvedStrike(state, from, seq, outcome);
    }

    /** An item is admitted and charged by the same rules as a strike. */
    useItem(
        state: FloorSimState,
        from: string,
        seq: number,
        intent: Extract<FloorIntent, { kind: 'useItem' }>,
        resolve: () => ItemResolution | StrikeRefusal,
    ): FloorEvent[] {
        const refusal = this.strikeRefusal(state, from, intent.spd) ?? (state.peers[from] ? null : 'sheet');
        if (refusal) return [this.refuseStrike(from, seq, refusal)];
        const outcome = resolve();
        if (typeof outcome === 'string') return [this.refuseStrike(from, seq, outcome)];
        const fit = fitStrikeOutcome({ log: outcome.log, strikes: [{ vfx: [], hits: outcome.hits }] });
        return this.spendAndMaybeAdvance(state, [this.emit({
            kind: 'itemUsed', peerId: from, seq, itemKey: intent.itemKey, spd: intent.spd,
            hits: fit.strikes[0]?.hits ?? [], ...(intent.sheet ? { self: outcome.self } : {}), log: fit.log,
        })]);
    }

    /**
     * A thrown item from `from` that carries its thrower's sheet (doc 55
     * ticket 8): admitted and charged exactly like a strike, resolved by the
     * scene's engine, and ordered as ONE `itemUsed` (`action: 'throw'`) with
     * its flight, its hits and their timing — then the KOs and what they set
     * off, as a strike's are. A throw with no sheet (an older peer) is not
     * this: it takes `validate`'s `peerThrew` path, as it always has.
     *
     * `impactMs` is swing start → landing: the thrower's whirl
     * (`hitDelayMs`) plus the flight, so every screen lands the number when
     * its own tween does.
     */
    throwItem(
        state: FloorSimState,
        from: string,
        seq: number,
        intent: Extract<FloorIntent, { kind: 'throwItem' }>,
        resolve: () => HostThrowOutcome | StrikeRefusal,
    ): FloorEvent[] {
        const refusal = this.strikeRefusal(state, from, intent.spd) ?? (state.peers[from] ? null : 'sheet');
        if (refusal) return [this.refuseStrike(from, seq, refusal)];
        const outcome = resolve();
        if (typeof outcome === 'string') return [this.refuseStrike(from, seq, outcome)];
        const { log, after } = this.strikeAftermath(state, from, outcome.hits, outcome.defeats, outcome.log, false);
        const fit = fitStrikeOutcome({ log, strikes: [{ vfx: [], hits: outcome.hits }] });
        const hitDelayMs = fitStrikeMs(intent.hitDelayMs);
        const animMs = fitStrikeMs(intent.animMs);
        const impactMs = fitStrikeMs((intent.hitDelayMs ?? 0) + (outcome.flight.impactMs ?? 0));
        const used = this.emit({
            kind: 'itemUsed',
            peerId: from,
            seq,
            itemKey: intent.itemKey,
            action: 'throw',
            direction: outcome.direction,
            at: { ...outcome.at },
            flight: outcome.flight,
            ...(intent.spd !== undefined ? { spd: intent.spd } : {}),
            hits: fit.strikes[0]?.hits ?? [],
            ...(outcome.self && Object.keys(outcome.self).length > 0 ? { self: outcome.self } : {}),
            log: fit.log,
            ...(hitDelayMs !== undefined ? { hitDelayMs } : {}),
            ...(animMs !== undefined ? { animMs } : {}),
            ...(impactMs !== undefined ? { impactMs } : {}),
        });
        return this.spendAndMaybeAdvance(state, [used, ...after.map(body => this.emit(body))]);
    }

    refuseStrike(peerId: string, seq: number, reason: StrikeRefusal): FloorEvent {
        return this.emit({ kind: 'strikeRefused', peerId, seq, reason });
    }

    /**
     * Order a resolved strike: ONE `strikeResolved`, then an `enemyDefeated`
     * (with the frozen EXP roster, exactly as `defeatEnemy` freezes it) for
     * each KO in the order they fell, then what those hits set off on the
     * floor. Every client renders that one ordered outcome.
     *
     * Not refused here. The host's OWN strike reaches this directly: it has
     * already happened on the authoritative copies, so refusing it would only
     * hide it from everybody else (a spend past the allowance is capped by
     * the reducer, like an over-allowance move).
     *
     * The side effects are rolled here because the resolver's own reports
     * never fire for a peer's strike (`captureCombatEvent` drops them):
     * - a calm shopkeeper who took damage turns the shop (`shopTurnedHostile`,
     *   the assault the attacker's own `KECLEON_THEFT` used to report);
     * - a fallen outlaw completes its agreed mission (`missionCompleted`),
     *   and a bodyguard job's attacker does while the client stands;
     * - a fallen escort is lost (`escortDefeated`).
     * Each is idempotent against the report the host's own engine still
     * sends for its own strike (the reducer and `validate` refuse a repeat).
     */
    resolvedStrike(
        state: FloorSimState,
        from: string,
        seq: number,
        outcome: HostStrikeOutcome,
    ): FloorEvent[] {
        const { log, after } = this.strikeAftermath(
            state,
            from,
            outcome.strikes.flatMap(strike => strike.hits),
            outcome.defeats,
            outcome.log,
            outcome.regular === true,
            outcome.uncredited,
        );
        const fit = fitStrikeOutcome({ log, strikes: outcome.strikes });
        const hitDelayMs = fitStrikeMs(outcome.hitDelayMs);
        const animMs = fitStrikeMs(outcome.animMs);
        const resolved = this.emit({
            kind: 'strikeResolved',
            peerId: from,
            seq,
            moveName: outcome.moveName,
            ...(outcome.regular ? { regular: true as const } : {}),
            direction: outcome.direction,
            at: { ...outcome.at },
            ...(outcome.spd !== undefined ? { spd: outcome.spd } : {}),
            strikes: fit.strikes,
            ...(outcome.self && Object.keys(outcome.self).length > 0 ? { self: outcome.self } : {}),
            log: fit.log,
            ...(hitDelayMs !== undefined ? { hitDelayMs } : {}),
            ...(animMs !== undefined ? { animMs } : {}),
            ...(outcome.followUp ? { followUp: true as const } : {}),
            ...(outcome.foeHurtBy?.length ? { foeHurtBy: [...outcome.foeHurtBy] } : {}),
        });
        const aftermath = after.map(body => this.emit(body));
        const drops = this.strikeDrops(state, outcome);
        return this.spendAndMaybeAdvance(state, [
            resolved,
            ...aftermath,
            ...drops,
            ...this.strikeSwap(state, from, outcome),
        ]);
    }

    /**
     * What a strike's KOs left on the floor (`HostStrikeOutcome.drops`, a
     * teammate's Pay Day pile), as one `itemDropped` each behind the KOs. The
     * host already laid each on its own board, so the dropper named is the
     * HOST: every other screen, the killer's included, materializes it, and
     * the host skips its own copy (`FloorSyncService`, "everyone EXCEPT the
     * dropper"). Naming the killer would hide the pile from the player who
     * earned it. A new instance each, and a count held to `itemStackCap`,
     * which `parse.ts` refuses above.
     */
    private strikeDrops(state: FloorSimState, outcome: HostStrikeOutcome): FloorEvent[] {
        return (outcome.drops ?? []).map(drop =>
            this.emit({
                kind: 'itemDropped',
                byPeerId: state.hostId,
                at: { x: drop.at.x, y: drop.at.y },
                itemKey: drop.itemKey,
                count: Math.min(Math.max(1, Math.floor(drop.count)), BALANCE.itemStackCap),
                instanceId: this.mintInstanceId(),
                spawned: true,
            }),
        );
    }

    /**
     * Volt Switch's trade between two players (`HostStrikeOutcome.swapWith`):
     * the attacker steps onto the tile of the teammate right behind it and
     * the teammate onto the attacker's, as two `peerMoved`s that are `free`
     * (the strike already spent the attacker's turn, and the teammate did
     * nothing). Every screen walks them in order behind the strike, each
     * player's own client its own body (`FloorSyncService.onSwapped`).
     *
     * Checked against the shared board rather than trusted: both on this
     * floor, on one team, off the stairs, the attacker on the tile it struck
     * from and the teammate on the one behind it. A pair that no longer
     * stands that way (a second swing after the first trade) trades nothing.
     */
    private strikeSwap(state: FloorSimState, from: string, outcome: HostStrikeOutcome): FloorEvent[] {
        const partnerId = outcome.swapWith;
        if (partnerId === undefined || partnerId === from) return [];
        const peer = state.peers[from];
        const partner = state.peers[partnerId];
        if (!peer || !partner || teamOf(state, partnerId) !== teamOf(state, from)) return [];
        if (isAtStairs(state, from) || isAtStairs(state, partnerId)) return [];
        if (!Object.hasOwn(DIRECTION_OFFSETS, outcome.direction)) return [];
        const ahead = DIRECTION_OFFSETS[outcome.direction as Direction8];
        if (!sameTile(peer.pos, outcome.at)) return [];
        if (!sameTile(partner.pos, { x: outcome.at.x - ahead.x, y: outcome.at.y - ahead.y })) return [];
        return [
            this.emit({ kind: 'peerMoved', peerId: from, to: { ...partner.pos }, roomIndex: partner.roomIndex, free: true }),
            this.emit({ kind: 'peerMoved', peerId: partnerId, to: { ...peer.pos }, roomIndex: peer.roomIndex, free: true }),
        ];
    }

    /**
     * What a resolved action's hits set off on the floor, ordered behind it
     * (`resolvedStrike`, `throwItem`): an `enemyDefeated` with the frozen EXP
     * roster per KO in the order they fell (an empty one for a KO in
     * `uncredited`), a fallen escort, a fallen outlaw's mission, the calm
     * shopkeeper's assault — and the lines those add to the action's log.
     *
     * Each KO's regular-only verdict is read off the ledger as it stands
     * once these hits have landed (`regular`: they are a regular attack's),
     * which the `state` passed in, from before the action, does not hold yet.
     */
    private strikeAftermath(
        state: FloorSimState,
        from: string,
        hits: readonly ReplicatedHit[],
        defeats: readonly string[],
        outcomeLog: readonly LogLine[],
        regular: boolean,
        uncredited: readonly string[] = [],
    ): { log: LogLine[]; after: FloorEventBody[] } {
        const log = [...outcomeLog];
        const after: FloorEventBody[] = [];
        const fallen = new Set<string>();
        const ledger = defeats.length > 0 ? regularOnlyAfterHits(state, hits, regular) : undefined;
        for (const enemyId of defeats) {
            if (fallen.has(enemyId) || isEnemyDefeated(state, enemyId)) continue;
            fallen.add(enemyId);
            after.push({
                kind: 'enemyDefeated',
                enemyId,
                byPeerId: from,
                participants: uncredited.includes(enemyId) ? [] : defeatRoster(state, enemyId, from),
                regularOnly: regularOnlyKill(ledger, enemyId),
            });
        }
        for (const hit of hits) {
            const escort = hit.targetEscortId ? state.escorts?.[hit.targetEscortId] : undefined;
            if (!hit.fainted || !escort || escort.defeated) continue;
            if (after.some(body => body.kind === 'escortDefeated' && body.escortId === hit.targetEscortId)) continue;
            after.push({ kind: 'escortDefeated', escortId: hit.targetEscortId! });
        }
        for (const enemyId of fallen) {
            if (!enemyId.startsWith(OUTLAW_PREFIX)) continue;
            const missionId = enemyId.slice(OUTLAW_PREFIX.length);
            if (!(state.missionIds ?? []).includes(missionId)) continue;
            if ((state.completedMissions ?? []).includes(missionId)) continue;
            const guarded = guardedClient(state, missionId);
            if (guarded) {
                // The client can go down in the very strike that fells its attacker.
                const fell = after.some(body => body.kind === 'escortDefeated' && body.escortId === guarded.escortId);
                if (guarded.down || fell) continue;
                log.push(logLine('dungeon.log.mission.attacker-defeated', {
                    target: state.enemies?.[enemyId]?.species ?? '',
                    name: guarded.species,
                }));
            } else {
                log.push(logLine('dungeon.log.mission.outlaw-defeated'));
            }
            after.push({ kind: 'missionCompleted', missionId, byPeerId: from });
        }
        const assault = hits.some(
            hit => hit.targetEnemyId === KECLEON_SHOPKEEPER_ID && !hit.miss && hit.damage > 0,
        );
        if (assault && BALANCE.kecleonAggro.onDamage && !state.shopHostile) {
            log.push(logLine('dungeon.log.shop.thief'));
            after.push({ kind: 'shopTurnedHostile', byPeerId: from, value: 0 });
        }
        return { log, after };
    }

    /** Prefer an owner who picked it; otherwise transfer to a present owner. */
    private missionItemRecipient(
        ownerPeerIds: readonly string[],
        claimantPeerId: string,
        state: FloorSimState,
    ): { peerId: string; pending: boolean } {
        if (ownerPeerIds.includes(claimantPeerId)) {
            return { peerId: claimantPeerId, pending: false };
        }
        const presentOwner = ownerPeerIds.find(peerId => state.peers[peerId] !== undefined);
        if (presentOwner !== undefined) return { peerId: presentOwner, pending: false };
        // A reconnect gets a new transport id. Keep the one physical copy on
        // the helper until an accepted owner adopts the durable claim; do not
        // discard it merely because every run-start transport id is stale.
        return { peerId: claimantPeerId, pending: true };
    }

    /**
     * Co-op turn timeout (doc 10 §3; owner report 2026-09-30): the players
     * in `peers` sat on their turn for `BALANCE.coopTurnTimeoutMs`, so their
     * turn is resolved as a wait and the round goes on. `peers` is the
     * host's per-player clock (`FloorSyncService`); anyone in it who is no
     * longer a laggard — they acted while the timer was in flight — is left
     * alone, and so is anyone in `exclude` (watching a cutscene: they act the
     * moment it ends).
     *
     * A timed-out player's WHOLE remaining allowance is waited out, one
     * `peerWaited` per action owed, each marked `timedOut`. A fast mover
     * (allowance 2) waited only once would still gate the round, and the
     * skip would not have unstuck anything. The events are ordinary ordered
     * events, so every client applies the same skip at the same seq.
     *
     * NEVER drops anyone: floor membership is presence-driven (see
     * FloorSyncService.sweepDepartedPeers). Being slow is not the same as
     * being gone, and timeout-drops were how a player watching the boss
     * cinematic got kicked out of the round roster while their teammate's
     * rounds free-ran.
     */
    timeoutRound(
        state: FloorSimState,
        peers: Iterable<string>,
        exclude?: ReadonlySet<string>,
    ): FloorEvent[] {
        const due = new Set(peers);
        const laggards = roundLaggards(state).filter(id => due.has(id) && !exclude?.has(id));
        if (laggards.length === 0) return [];
        const events: FloorEvent[] = [];
        for (const peerId of laggards) {
            const peer = state.peers[peerId];
            for (let owed = peer.allowance - peer.spent; owed > 0; owed--) {
                events.push(this.emit({ kind: 'peerWaited', peerId, timedOut: true }));
            }
        }
        // Whatever remains after the waits completes the round
        let scratch = state;
        for (const event of events) scratch = applyEvent(scratch, event);
        if (roundShouldAdvance(state, scratch)) {
            this.closeRound(scratch, events);
        }
        return events;
    }

    // ─── sparring (doc 25 §5/§6) ───

    /**
     * Order a KO — on ANY floor, co-op or arena (owner report 2026-09-21).
     *
     * `presenceHp` is the HOST's own presence view of that peer's HP, not a
     * number the reporter sent: HP is owner-authoritative, but a faint takes
     * a player off the shared board and out of the round (and decides a
     * match), so the host will only order one it can independently see. An
     * unknown peer (no presence yet) reports `undefined` and is refused —
     * the sweep removes genuinely absent players, which is the honest
     * outcome for someone who vanished rather than fell. That also makes
     * this safe to re-assert: the reporter replays its faint until the
     * ordered event comes back, and every repeat past the first is a no-op.
     */
    faintPeer(
        state: FloorSimState,
        peerId: string,
        by: string | undefined,
        presenceHp: number | undefined,
    ): FloorEvent[] {
        if (!state.peers[peerId]) return []; // not in this floor's roster
        if (isDowned(state, peerId)) return []; // idempotent
        const match = state.match;
        if (match) {
            if (match.result !== undefined) return [];
            if (!match.seats.includes(peerId)) return []; // spectators can't faint
            if (match.fainted.includes(peerId) || match.forfeited.includes(peerId)) return [];
        }
        if (presenceHp === undefined || presenceHp > 0) return [];
        this.dropPendingHitsFrom(peerId);
        const events = [this.emit({ kind: 'peerFainted', peerId, by })];
        return this.appendVerdict(state, events, 'ko');
    }

    /**
     * Order a revive (doc 10 §5). The reviver spent their own Reviver Seed —
     * inventories are client-authoritative — so the host validates only that
     * there is someone down to stand back up, and orders it once. The
     * revived client re-places its own body (nearest free tile if the one it
     * fell on is taken now) and reports the result as an ordinary move.
     *
     * A refusal is ORDERED TOO (`reviveRejected`), not silence: the seed is
     * already out of the reviver's bag by the time this runs, so the loser of
     * a race to the same body — or anyone who aimed at a teammate the host
     * never had down — has to hear about it to get the seed back. Same rule
     * the item-claim race learned (see `itemClaimRejected`).
     */
    revivePeer(state: FloorSimState, peerId: string, by: string): FloorEvent[] {
        // A body cannot hand out seeds. `reviveTeammate` is deliberately not
        // an ACTION intent (being revived is somebody else's intent, and a
        // downed player's own actions are dropped), so this is the one place
        // that rule reaches the reviver side of it.
        if (!isDowned(state, peerId) || isDowned(state, by)) {
            return [this.emit({ kind: 'reviveRejected', peerId, byPeerId: by })];
        }
        return [this.emit({ kind: 'peerRevived', peerId, byPeerId: by })];
    }

    /** A seat gave up — by choice, or because the sweep proved them gone. */
    forfeitPeer(
        state: FloorSimState,
        peerId: string,
        reason: 'quit' | 'disconnect',
    ): FloorEvent[] {
        const match = state.match;
        if (!match || match.result !== undefined) return [];
        if (!match.seats.includes(peerId)) return [];
        if (match.forfeited.includes(peerId)) return [];
        this.dropPendingHitsFrom(peerId);
        const events = [this.emit({ kind: 'peerForfeited', peerId, reason })];
        return this.appendVerdict(state, events, 'forfeit');
    }

    /**
     * Round-limit check, run by the host after every `roundAdvanced`. Team
     * HP% decides it (doc 25 §6); the vitals come from presence, which is
     * why this cannot live in the pure reducer.
     */
    checkTurnLimit(state: FloorSimState, vitals: PeerVitals): FloorEvent[] {
        const match = state.match;
        if (!match || match.result !== undefined || !state.teams) return [];
        if (!turnLimitReached(match, state.round)) return [];
        const verdict = decideByTurnLimit(state.teams, match, vitals);
        return [
            this.emit({
                kind: 'matchEnded',
                winnerTeam: verdict.winnerTeam,
                reason: verdict.reason,
                game: match.game,
            }),
        ];
    }

    /** Next game of a best-of series — same seats, same ruleset, clean slate. */
    restartMatch(state: FloorSimState): FloorEvent[] {
        const match = state.match;
        if (!match || match.result === undefined) return [];
        this.pendingPeerHits = [];
        return [
            this.emit({ kind: 'matchRestarted', game: match.game + 1, round: state.round }),
        ];
    }

    /**
     * Append `matchEnded` when the elimination that just happened decided
     * the game. Replayed over a scratch state so the verdict is read from
     * the world AFTER the faint/forfeit lands, not before it.
     *
     * On a CO-OP floor there is no verdict to decide, but the round check
     * below still runs — and it is the half of the soft-lock fix that makes
     * the fight keep moving the instant someone goes down, rather than at
     * the next action or the 60s AFK backstop.
     */
    private appendVerdict(
        state: FloorSimState,
        events: FloorEvent[],
        cause: 'ko' | 'forfeit',
    ): FloorEvent[] {
        let scratch = state;
        for (const event of events) scratch = applyEvent(scratch, event);
        const match = scratch.match;
        const verdict =
            scratch.teams && match ? decideByElimination(scratch.teams, match, cause) : null;
        if (!verdict || !match) {
            // Still a live floor — but losing a fighter can complete the
            // round for everyone left standing (they are no longer waited
            // on), so the round has to be re-checked right here
            if (roundShouldAdvance(state, scratch)) this.closeRound(scratch, events);
            return events;
        }
        events.push(
            this.emit({
                kind: 'matchEnded',
                winnerTeam: verdict.winnerTeam,
                reason: verdict.reason,
                game: match.game,
            }),
        );
        return events;
    }

    /**
     * The host's floor clock ran out (doc 30 §1.3) — the whole party is
     * blown out of the dungeon together.
     */
    windEject(): FloorEvent {
        return this.emit({ kind: 'windEjected' });
    }

    /** The floor's weather as the host has it now (`weatherSet`). */
    weatherSet(weather: SharedFloorWeather, announce: boolean): FloorEvent {
        return this.emit(
            announce ? { kind: 'weatherSet', ...weather, announce: true } : { kind: 'weatherSet', ...weather },
        );
    }

    /** The host moved the party's story scene (`scene-sync.ts`). */
    scenePhase(sceneId: string, phase: ScenePhase, step: number): FloorEvent {
        return this.emit({ kind: 'scenePhase', sceneId, phase, step });
    }

    /** The host's sim spawned a reinforcement — every peer replicates it. */
    reinforceEnemy(
        enemyId: string,
        species: string,
        level: number,
        at: { x: number; y: number },
        shiny = false,
        coatDraw?: number,
    ): FloorEvent {
        return this.emit({
            kind: 'enemyReinforced', enemyId, species, level, at, shiny,
            ...(coatDraw !== undefined ? { coatDraw } : {}),
        });
    }

    /**
     * The host's enemy phase resolved one enemy action — replay everywhere.
     * Attacks carry the attacker's tile and the host-resolved hits so
     * puppets apply the exact same outcome (no local re-roll).
     */
    enemyActed(
        enemyId: string,
        action: 'move' | 'attack',
        direction: string,
        to?: { x: number; y: number },
        moveName?: string,
        at?: { x: number; y: number },
        hits?: ReplicatedHit[],
    ): FloorEvent {
        return this.emit({ kind: 'enemyActed', enemyId, action, direction, to, moveName, at, hits });
    }

    /** Authoritative enemy HP after host-applied damage (any peer's hit). */
    setEnemyHp(enemyId: string, hp: number, byPeerId?: string): FloorEvent {
        return this.emit({ kind: 'enemyHpSet', enemyId, hp, ...(byPeerId ? { byPeerId } : {}) });
    }

    /** Statuses the host's own copy of an enemy lost this round, for every other copy to drop. */
    endEnemyStatuses(enemyId: string, statuses: string[], hostId: string): FloorEvent {
        return this.emit({ kind: 'enemyEffectSet', enemyId, byPeerId: hostId, ended: [...statuses] });
    }

    escortMoved(escortId: string, to: { x: number; y: number }, direction: string): FloorEvent {
        return this.emit({ kind: 'escortMoved', escortId, to, direction });
    }

    setEscortHp(escortId: string, hp: number): FloorEvent {
        return this.emit({ kind: 'escortHpSet', escortId, hp });
    }

    defeatEscort(escortId: string): FloorEvent {
        return this.emit({ kind: 'escortDefeated', escortId });
    }

    reviveEscort(escortId: string, hp: number): FloorEvent {
        return this.emit({ kind: 'escortRevived', escortId, hp });
    }

    carryEscorts(): FloorEvent {
        return this.emit({ kind: 'escortsCarried' });
    }

    peerLeft(peerId: string, reason?: 'leftRun'): FloorEvent {
        return this.emit(reason ? { kind: 'peerLeftFloor', peerId, reason } : { kind: 'peerLeftFloor', peerId });
    }

    /**
     * A peer cannot erase unpaid wares by disconnecting from the floor, nor
     * by leaving after a finished request (`reason: 'leftRun'`).
     */
    peerDeparture(state: FloorSimState, peerId: string, reason?: 'leftRun'): FloorEvent[] {
        const events: FloorEvent[] = [];
        const debt = shopDebtFor(state, peerId);
        if (!state.shopHostile && debt.length > 0) {
            events.push(this.emit({
                kind: 'shopTurnedHostile',
                byPeerId: peerId,
                value: debt.reduce((sum, entry) => sum + entry.price, 0),
            }));
        }
        events.push(this.peerLeft(peerId, reason));
        return events;
    }

    /** A departure completed the round for everyone who already acted. */
    advanceRound(round: number): FloorEvent {
        return this.emit({ kind: 'roundAdvanced', round });
    }

    announceHost(hostId: string): FloorEvent {
        return this.emit({ kind: 'hostChanged', hostId });
    }

    /**
     * Desync fingerprint. Consumes no seq — the rule and its reason are
     * stated once, in `protocol.ts`'s header ("a fingerprint consumes no seq").
     */
    stateHashEvent(hash: number, round?: number): FloorEvent {
        return {
            seq: this.nextSeq - 1,
            floor: this.floor,
            body: { kind: 'stateHash', hash, ...(round !== undefined ? { round } : {}) },
        };
    }
}

/**
 * The shopkeeper's half of a walk past him (owner 2026-10-05): he steps
 * onto the mover's tile. Only while the shop is calm — a hostile Kecleon is
 * an enemy like any other, and a step into him is the 'occupied' rejection —
 * and only from an adjacent tile, since anything else is a mover whose view
 * of the board was stale, and he would be teleported rather than stepped.
 */
export function shopkeeperSwapStep(
    state: FloorSimState,
    from: GridPos,
    to: GridPos,
): FloorEventBody | undefined {
    if (state.shopHostile) return undefined;
    if (enemyAt(state, to) !== KECLEON_SHOPKEEPER_ID) return undefined;
    if (chebyshev(from, to) !== 1) return undefined;
    return {
        kind: 'enemyActed',
        enemyId: KECLEON_SHOPKEEPER_ID,
        action: 'move',
        direction: deltaToDir(from.x - to.x, from.y - to.y),
        to: { ...from },
        swap: true,
    };
}
