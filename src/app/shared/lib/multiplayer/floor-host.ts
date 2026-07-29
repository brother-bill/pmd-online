import type { FloorEvent, FloorEventBody, FloorIntent, ReplicatedHit } from './protocol';
import type { FloorSimState } from './floor-state';
import {
    applyEvent,
    clampAllowance,
    isEnemyDefeated,
    isItemClaimed,
    roundComplete,
    roundLaggards,
} from './floor-state';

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

    constructor(private readonly floor: number, startSeq = 0) {
        this.nextSeq = startSeq + 1;
    }

    /** Resume issuing after host migration (doc 10 §4). */
    resumeFrom(seq: number): void {
        this.nextSeq = seq + 1;
    }

    private emit(body: FloorEventBody): FloorEvent {
        return { seq: this.nextSeq++, floor: this.floor, body };
    }

    /** Spend an action; append roundAdvanced when it was the last one owed. */
    private spendAndMaybeAdvance(
        state: FloorSimState,
        actionEvents: FloorEvent[],
    ): FloorEvent[] {
        // Replay the batch over a scratch state to see where the round lands
        let scratch = state;
        for (const event of actionEvents) scratch = applyEvent(scratch, event);
        if (roundComplete(scratch)) {
            actionEvents.push(this.emit({ kind: 'roundAdvanced', round: scratch.round + 1 }));
        }
        return actionEvents;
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
     */
    validate(state: FloorSimState, from: string, intent: FloorIntent): FloorEvent[] {
        switch (intent.kind) {
            case 'move': {
                // Moves carry ABSOLUTE positions and are (almost) always
                // accepted: position honesty beats turn accounting. Traps,
                // warp orbs, and knockback reposition a player who already
                // spent their allowance — rejecting those strands the
                // sprite off the shared grid forever. Honest clients are
                // rate-limited by the local turn gate; the reducer simply
                // won't spend past the allowance. The one hard rejection
                // is a same-tile race: the loser must roll back or the two
                // screens disagree about who stands where.
                const peer = state.peers[from];
                const occupant = Object.values(state.peers).find(
                    p => p.peerId !== from && p.pos.x === intent.to.x && p.pos.y === intent.to.y,
                );
                if (occupant) {
                    // PMD swap (mirrors the local-ally rule): a DELIBERATE
                    // step into a teammate (intent.swap — the mover's own
                    // engine resolved it as a swap) exchanges places. A
                    // same-tile RACE (no swap flag: the mover thought the
                    // tile was empty) still rejects — swapping there would
                    // yank the race winner out of a tile they fairly won.
                    if (!peer) return [];
                    if (!intent.swap) {
                        return [
                            this.emit({
                                kind: 'moveRejected',
                                peerId: from,
                                at: { ...peer.pos },
                                reason: 'occupied',
                            }),
                        ];
                    }
                    const origin = { ...peer.pos };
                    return this.spendAndMaybeAdvance(state, [
                        this.emit({
                            kind: 'peerMoved',
                            peerId: from,
                            to: intent.to,
                            roomIndex: intent.roomIndex,
                            spd: intent.spd,
                        }),
                        this.emit({
                            kind: 'peerMoved',
                            peerId: occupant.peerId,
                            to: origin,
                            roomIndex: peer.roomIndex,
                            free: true,
                        }),
                    ]);
                }
                return this.spendAndMaybeAdvance(state, [
                    this.emit({
                        kind: 'peerMoved',
                        peerId: from,
                        to: intent.to,
                        roomIndex: intent.roomIndex,
                        spd: intent.spd,
                    }),
                ]);
            }

            case 'attack': {
                if (this.allowanceSpent(state, from, intent.spd)) return [];
                return this.spendAndMaybeAdvance(state, [
                    this.emit({
                        kind: 'peerActed',
                        peerId: from,
                        direction: intent.direction,
                        moveName: intent.moveName,
                        spd: intent.spd,
                        vfx: intent.vfx,
                    }),
                ]);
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
                    }),
                    // peerThrew doubles as the action spend via a paired wait
                    this.emit({ kind: 'peerWaited', peerId: from, spd: intent.spd }),
                ]);
            }

            case 'claimItem':
                // First claim wins; the loser's pickup is rolled back (doc 10 §2).
                // Claims ride along a move — they don't spend an action.
                if (isItemClaimed(state, intent.at)) return [];
                return [
                    this.emit({
                        kind: 'itemClaimed',
                        peerId: from,
                        at: intent.at,
                        itemKey: intent.itemKey,
                    }),
                ];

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
                if (isEnemyDefeated(state, intent.enemyId)) return [];
                return this.spendAndMaybeAdvance(state, [
                    this.emit({ kind: 'enemyDefeated', enemyId: intent.enemyId, byPeerId: from }),
                ]);

            case 'dropItem':
                // Ordered pass-through: the dropper already put it on their
                // own floor. Costs no action — the trap/step that caused it
                // already spent one.
                return [
                    this.emit({
                        kind: 'itemDropped',
                        byPeerId: from,
                        at: intent.at,
                        itemKey: intent.itemKey,
                    }),
                ];

            case 'reviveTeammate':
                // In-session co-op revive (doc 10 §5): the reviver consumed
                // their own Reviver Seed locally — inventories are
                // client-authoritative, so the host just orders the event.
                return [
                    this.emit({ kind: 'peerRevived', peerId: intent.targetPeerId, byPeerId: from }),
                ];

            case 'attackHitPeer':
                // Friendly fire between teammates (confusion, room-wide
                // moves): the attacker resolved it against their cosmetic
                // mirror; only the TARGET owner can make it real. Host just
                // validates the target is on this floor and orders it.
                if (!state.peers[intent.targetPeerId]) return [];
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
                    }),
                ];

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

            default:
                return [];
        }
    }

    /**
     * Round timer expiry (doc 10 §3): the AFK backstop. Auto-waits every
     * laggard not in `exclude` (peers watching a cutscene are excluded —
     * they'll act the moment it ends) and advances the round if that
     * completes it. NEVER drops anyone: floor membership is presence-
     * driven (see FloorSyncService.sweepDepartedPeers) — being slow is not
     * the same as being gone, and timeout-drops were how a player watching
     * the boss cinematic got kicked out of the round roster while their
     * teammate's rounds free-ran.
     */
    timeoutRound(state: FloorSimState, exclude?: ReadonlySet<string>): FloorEvent[] {
        const laggards = roundLaggards(state).filter(id => !exclude?.has(id));
        if (laggards.length === 0) return [];
        const events: FloorEvent[] = laggards.map(peerId =>
            this.emit({ kind: 'peerWaited', peerId }),
        );
        // Whatever remains after the waits completes the round
        let scratch = state;
        for (const event of events) scratch = applyEvent(scratch, event);
        if (roundComplete(scratch)) {
            events.push(this.emit({ kind: 'roundAdvanced', round: scratch.round + 1 }));
        }
        return events;
    }

    /** The host's sim spawned a reinforcement — every peer replicates it. */
    reinforceEnemy(
        enemyId: string,
        species: string,
        level: number,
        at: { x: number; y: number },
        shiny = false,
    ): FloorEvent {
        return this.emit({ kind: 'enemyReinforced', enemyId, species, level, at, shiny });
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
    setEnemyHp(enemyId: string, hp: number): FloorEvent {
        return this.emit({ kind: 'enemyHpSet', enemyId, hp });
    }

    peerLeft(peerId: string): FloorEvent {
        return this.emit({ kind: 'peerLeftFloor', peerId });
    }

    /** A departure completed the round for everyone who already acted. */
    advanceRound(round: number): FloorEvent {
        return this.emit({ kind: 'roundAdvanced', round });
    }

    announceHost(hostId: string): FloorEvent {
        return this.emit({ kind: 'hostChanged', hostId });
    }

    /**
     * Desync fingerprint. Deliberately does NOT consume a seq number:
     * stateHash events are consumed by the checker without being applied,
     * so a seq-numbered hash after a quiet period read as a "lost event"
     * and triggered an endless snapshot-request loop every 5s.
     */
    stateHashEvent(hash: number): FloorEvent {
        return { seq: this.nextSeq - 1, floor: this.floor, body: { kind: 'stateHash', hash } };
    }
}

/** Deterministic host election (doc 10 §2): lowest peer id present. */
export function electHost(peerIds: string[]): string {
    return [...peerIds].sort()[0] ?? '';
}
