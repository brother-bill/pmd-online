import { Injectable, inject, signal } from '@angular/core';
import { PartySessionService } from './party-session.service';
import { FloorHost, electHost } from '../../../shared/lib/multiplayer/floor-host';
import {
    applyEvent,
    clampAllowance,
    floorStateHash,
    initialFloorState,
    roundLaggards,
    upsertPeer,
} from '../../../shared/lib/multiplayer/floor-state';
import type { FloorSimState } from '../../../shared/lib/multiplayer/floor-state';
import type { FloorEvent, FloorIntent, GridPos } from '../../../shared/lib/multiplayer/protocol';
import { ROUND_TIMER_MS } from '../../../shared/lib/multiplayer/protocol';
import { mplog, sid } from '../../../shared/lib/multiplayer/mp-debug';

/** Per-peer round status for the HUD (doc 10 §3). */
export interface RoundPeerStatus {
    peerId: string;
    spent: number;
    allowance: number;
    /** Last committed action this round, human-readable ('moved', 'Ember', 'waited'). */
    lastAction: string | null;
}

/**
 * Runtime orchestration of the floor-host protocol (design doc 10 §2–§4):
 * hosts validate intents through the pure FloorHost, everyone applies the
 * ordered events through the pure reducer, and this service owns the
 * impure edges — transport, clocks (round timer, hash cadence), host
 * migration, and snapshot resync.
 *
 * Turn model: round lockstep (see protocol.ts) — every player spends their
 * allowance each round in any order; `roundAdvanced` triggers exactly one
 * world tick per client (the scene wires onRoundAdvanced to the engine).
 */
@Injectable({ providedIn: 'root' })
export class FloorSyncService {
    private readonly session = inject(PartySessionService);

    private state: FloorSimState | null = null;
    private host: FloorHost | null = null;
    private roundTimer: ReturnType<typeof setTimeout> | null = null;
    private hashTimer: ReturnType<typeof setInterval> | null = null;
    /** Optimistic pickups awaiting an itemClaimed confirmation, by "x,y". */
    private readonly pendingClaims = new Map<string, string>();

    private readonly _round = signal(0);
    private readonly _myTurn = signal(true);
    private readonly _roundPeers = signal<RoundPeerStatus[]>([]);
    private readonly _syncing = signal(false);
    /** Last action label per peer, reset each round (HUD flavor). */
    private lastActions = new Map<string, string>();

    /** Current world round (doc 10 §3). */
    readonly round = this._round.asReadonly();
    /** Do I still have actions left this round? Gates the local engine. */
    readonly myTurn = this._myTurn.asReadonly();
    /** Per-peer spent/allowance/last-action — the round HUD reads this. */
    readonly roundPeers = this._roundPeers.asReadonly();
    /** A floor is being synced. A real signal — `this.state` is a plain
     *  field, so a computed over it would never recompute. */
    readonly isSyncing = this._syncing.asReadonly();

    /** Scene callback: another peer's optimistic claim beat ours — roll back. */
    onClaimRejected?: (at: GridPos, itemKey: string) => void;
    /** Fallen-player callback: a teammate spent a Reviver Seed on us (§5). */
    onRevived?: (byPeerId: string) => void;
    /** A teammate's KO was ordered first — remove the enemy from our sim. */
    onEnemyDefeated?: (enemyId: string, byPeerId: string) => void;
    /** The host spawned a reinforcement — replicate it locally (non-hosts). */
    onEnemyReinforced?: (spawn: {
        enemyId: string;
        species: string;
        level: number;
        at: GridPos;
        shiny?: boolean;
    }) => void;
    /** Host-ordered enemy turn (doc 10 §2 upgrade) — non-hosts replay it. */
    onEnemyActed?: (act: {
        enemyId: string;
        action: 'move' | 'attack';
        direction: string;
        to?: GridPos;
        moveName?: string;
    }) => void;
    /** Authoritative enemy HP from the host — non-hosts clamp their copy. */
    onEnemyHpSet?: (enemyId: string, hp: number) => void;
    /** Host only: a peer's hit landed — apply to the authoritative enemy copy. */
    onEnemyDamageIntent?: (enemyId: string, damage: number, fromPeerId: string) => void;
    /** A teammate threw an item — replay the flight from their tile (visual). */
    onPeerThrew?: (t: { peerId: string; direction: string; itemKey: string }) => void;
    /** A teammate attacked — replay the swing on their ghost (visual). */
    onPeerActed?: (act: { peerId: string; direction: string; moveName?: string }) => void;
    /**
     * The round completed — every client runs exactly ONE world tick
     * (enemy + world phases). The host's tick also simulates enemy AI and
     * broadcasts the resulting enemyActed events.
     */
    onRoundAdvanced?: (round: number) => void;

    isHosting(): boolean {
        return this.host !== null;
    }

    /** Reducer view of live enemy state — the puppet drift back-stop reads it. */
    enemyStates(): Record<string, { pos: GridPos; dir: string; hp: number }> {
        return this.state?.enemies ?? {};
    }

    /** Begin syncing a floor (call on every floor build in a party run). */
    startFloor(floor: number): void {
        this.stopFloor();
        const hostId = this.electFloorHost(floor);
        this.state = initialFloorState(floor, hostId);
        if (hostId === this.session.selfId) {
            this.host = new FloorHost(floor);
        }

        this.session.onFloorIntent = envelope => this.handleIntent(envelope.from, envelope.intent);
        this.session.onFloorEvent = event => this.applyIncoming(event);
        this.session.onSnapshotRequest = peerId => {
            if (this.host && this.state) {
                this.session.sendSnapshot(this.state, peerId);
            }
        };
        this.session.onSnapshot = snapshot => {
            if (snapshot.floor === this.state?.floor) {
                mplog('resync', `applied host snapshot seq=${snapshot.seq}`);
                this.state = snapshot;
                this.refreshRoundSignals();
            }
        };

        // Periodic desync fingerprint from the host (doc 10 §4)
        this.hashTimer = setInterval(() => this.broadcastOrCheckHash(), 5000);
        this.armRoundTimer();
        this._syncing.set(true);
        this.refreshRoundSignals();
    }

    stopFloor(): void {
        this.state = null;
        this.host = null;
        this.pendingClaims.clear();
        this.lastActions.clear();
        this._round.set(0);
        this._myTurn.set(true);
        this._roundPeers.set([]);
        this._syncing.set(false);
        if (this.roundTimer) clearTimeout(this.roundTimer);
        if (this.hashTimer) clearInterval(this.hashTimer);
        this.roundTimer = null;
        this.hashTimer = null;
        this.session.onFloorIntent = undefined;
        this.session.onFloorEvent = undefined;
        this.session.onSnapshotRequest = undefined;
        this.session.onSnapshot = undefined;
    }

    // ─── intents from the local player ───

    /** Route an intent: hosts validate locally, others send to the host. */
    submitIntent(intent: FloorIntent): void {
        if (!this.state) return;
        mplog('intent-out', intent.kind, intent, this.host ? '(self-host)' : '→host');
        if (this.host) {
            this.handleIntent(this.session.selfId, intent);
        } else {
            this.session.sendFloorIntent({
                from: this.session.selfId,
                intent,
                sentAt: Date.now(),
            });
        }
    }

    /** Optimistic pickup: remember it so a rival claim can roll it back. */
    claimItem(at: GridPos, itemKey: string): void {
        this.pendingClaims.set(`${at.x},${at.y}`, itemKey);
        this.submitIntent({ kind: 'claimItem', at, itemKey });
    }

    /** One committed step: position + room + live allowance (doc 10 §3). */
    reportMove(to: GridPos, roomIndex?: number, spd?: number): void {
        this.submitIntent({ kind: 'move', to, roomIndex, spd });
    }

    /** Spend our Reviver Seed on a fallen teammate (doc 10 §5). */
    reviveTeammate(targetPeerId: string): void {
        this.submitIntent({ kind: 'reviveTeammate', targetPeerId });
    }

    /** Our sim resolved an enemy KO — the host orders it for everyone. */
    reportEnemyDefeated(enemyId: string): void {
        this.submitIntent({ kind: 'defeatEnemy', enemyId });
    }

    /** Our hit dealt damage — the host applies it and broadcasts the new HP. */
    reportEnemyDamage(enemyId: string, damage: number): void {
        this.submitIntent({ kind: 'damageEnemy', enemyId, damage });
    }

    /** We threw an item — peers replay the flight from our tile. */
    reportThrow(direction: string, itemKey: string, spd?: number): void {
        this.submitIntent({ kind: 'throwItem', direction, itemKey, spd });
    }

    // ─── host duties ───

    /** The host's sim spawned a reinforcement — announce it to every peer. */
    hostAnnounceReinforcement(
        enemyId: string,
        species: string,
        level: number,
        at: GridPos,
        shiny = false,
    ): void {
        if (!this.host || !this.state) return;
        this.broadcastAndApply([this.host.reinforceEnemy(enemyId, species, level, at, shiny)]);
    }

    /** The host's enemy phase resolved one action — replicate it everywhere. */
    hostAnnounceEnemyAction(
        enemyId: string,
        action: 'move' | 'attack',
        direction: string,
        to?: GridPos,
        moveName?: string,
    ): void {
        if (!this.host || !this.state) return;
        this.broadcastAndApply([this.host.enemyActed(enemyId, action, direction, to, moveName)]);
    }

    /** Authoritative enemy HP after the host applied damage. */
    hostSetEnemyHp(enemyId: string, hp: number): void {
        if (!this.host || !this.state) return;
        this.broadcastAndApply([this.host.setEnemyHp(enemyId, hp)]);
    }

    // ─── internals ───

    private electFloorHost(floor: number): string {
        const onFloor = this.session
            .peersOnFloor(floor)
            .map(p => p.peerId)
            .concat(this.session.selfId);
        return electHost(onFloor);
    }

    private handleIntent(from: string, intent: FloorIntent): void {
        if (!this.host || !this.state) return;
        // Peer damage needs the host's live engine copy (HP isn't in the
        // pure shared state) — the scene applies it, then broadcasts the
        // authoritative HP via hostSetEnemyHp
        if (intent.kind === 'damageEnemy') {
            this.onEnemyDamageIntent?.(intent.enemyId, intent.damage, from);
            return;
        }
        // Make sure the peer exists in shared state before validating moves
        if (intent.kind === 'move' && !this.state.peers[from]) {
            this.state = upsertPeer(this.state, from, intent.to, intent.roomIndex);
        }
        const events = this.host.validate(this.state, from, intent);
        mplog(
            'host-validate',
            `${intent.kind} from ${sid(from)} →`,
            events.length > 0 ? events.map(e => e.body.kind).join(',') : 'REJECTED/no-op',
        );
        if (events.length > 0) {
            this.broadcastAndApply(events);
        } else if (intent.kind === 'claimItem' && from === this.session.selfId) {
            // Our own optimistic claim was rejected (someone was first)
            const key = `${intent.at.x},${intent.at.y}`;
            const itemKey = this.pendingClaims.get(key);
            if (itemKey) {
                this.pendingClaims.delete(key);
                this.onClaimRejected?.(intent.at, itemKey);
            }
        }
    }

    private broadcastAndApply(events: FloorEvent[]): void {
        // Trystero doesn't loop sends back to self — apply locally too
        this.session.broadcastFloorEvents(events);
        for (const event of events) {
            this.applyIncoming(event);
        }
    }

    private applyIncoming(event: FloorEvent): void {
        if (!this.state) return;

        mplog('event', `#${event.seq}`, event.body.kind, event.body);

        if (event.body.kind === 'stateHash') {
            this.checkRemoteHash(event.seq, event.body.hash);
            return;
        }

        // Sequence gap → we missed events; ask the host to resync us
        if (event.seq > this.state.seq + 1 && !this.host) {
            mplog('resync', `seq gap ${this.state.seq} → ${event.seq}, requesting snapshot`);
            this.session.requestSnapshot(this.state.floor);
        }

        const before = this.state;
        this.state = applyEvent(this.state, event);

        // HUD flavor: remember the last committed action per peer this round
        if (event.body.kind === 'peerMoved') this.lastActions.set(event.body.peerId, 'moved');
        if (event.body.kind === 'peerActed') {
            this.lastActions.set(event.body.peerId, event.body.moveName || 'attacked');
        }
        if (event.body.kind === 'peerWaited') this.lastActions.set(event.body.peerId, 'waited');

        if (event.body.kind === 'itemClaimed') {
            const key = `${event.body.at.x},${event.body.at.y}`;
            const pending = this.pendingClaims.get(key);
            if (pending !== undefined) {
                this.pendingClaims.delete(key);
                if (event.body.peerId !== this.session.selfId) {
                    // We picked it up optimistically but someone beat us
                    this.onClaimRejected?.(event.body.at, pending);
                }
            }
        }

        if (event.body.kind === 'peerRevived' && event.body.peerId === this.session.selfId) {
            this.onRevived?.(event.body.byPeerId);
        }

        // Enemy lifecycle (doc 10 §2): the author already applied it locally
        if (event.body.kind === 'enemyDefeated' && event.body.byPeerId !== this.session.selfId) {
            this.onEnemyDefeated?.(event.body.enemyId, event.body.byPeerId);
        }
        if (event.body.kind === 'enemyReinforced' && !this.host) {
            this.onEnemyReinforced?.({
                enemyId: event.body.enemyId,
                species: event.body.species,
                level: event.body.level,
                at: event.body.at,
                shiny: event.body.shiny === true,
            });
        }
        // Host-authoritative enemy replication: the host already executed
        // these in its own engine — only puppet clients replay them
        if (event.body.kind === 'enemyActed' && !this.host) {
            this.onEnemyActed?.({
                enemyId: event.body.enemyId,
                action: event.body.action,
                direction: event.body.direction,
                to: event.body.to,
                moveName: event.body.moveName,
            });
        }
        if (event.body.kind === 'enemyHpSet' && !this.host) {
            this.onEnemyHpSet?.(event.body.enemyId, event.body.hp);
        }
        if (event.body.kind === 'peerThrew' && event.body.peerId !== this.session.selfId) {
            this.onPeerThrew?.({
                peerId: event.body.peerId,
                direction: event.body.direction,
                itemKey: event.body.itemKey,
            });
        }
        if (event.body.kind === 'peerActed' && event.body.peerId !== this.session.selfId) {
            this.onPeerActed?.({
                peerId: event.body.peerId,
                direction: event.body.direction,
                moveName: event.body.moveName,
            });
        }

        if (event.body.kind === 'roundAdvanced') {
            mplog('turn', `round ${event.body.round} begins — world tick`);
            this.lastActions.clear();
            this.armRoundTimer();
            this.onRoundAdvanced?.(event.body.round);
        }

        if (
            event.body.kind === 'peerLeftFloor' &&
            before.hostId === event.body.peerId &&
            this.state
        ) {
            this.migrateHostIfNeeded();
        }

        this.refreshRoundSignals();
    }

    /**
     * Join-race repair (doc 10 §4): two peers can briefly both elect
     * themselves host — each entered the floor before the other's presence
     * carried the new floor number. The scene calls this every presence
     * tick; the peer that is no longer the rightful host demotes itself and
     * resyncs from the winner's authoritative stream.
     */
    reevaluateHost(): void {
        if (!this.state) return;
        const rightful = this.electFloorHost(this.state.floor);
        if (this.host && rightful !== this.session.selfId) {
            mplog('host', `demoting self — rightful host is ${sid(rightful)}`);
            this.host = null;
            this.state = { ...this.state, hostId: rightful };
            this.session.requestSnapshot(this.state.floor);
        } else if (!this.host && rightful === this.session.selfId) {
            // The interloper demoted (or everyone else left) without a
            // hostChanged event — claim the floor from the last seq
            this.migrateHostIfNeeded();
        }
    }

    /** Host drop (doc 10 §4): next lowest peer resumes from the last seq. */
    private migrateHostIfNeeded(): void {
        if (!this.state) return;
        const newHostId = this.electFloorHost(this.state.floor);
        if (newHostId === this.session.selfId && !this.host) {
            this.host = new FloorHost(this.state.floor, this.state.seq);
            this.broadcastAndApply([this.host.announceHost(newHostId)]);
            this.armRoundTimer();
        }
    }

    /** Host only: laggards are auto-waited when the round timer expires. */
    private armRoundTimer(): void {
        if (this.roundTimer) clearTimeout(this.roundTimer);
        this.roundTimer = setTimeout(() => {
            if (!this.host || !this.state) return;
            const timeout = this.host.timeoutRound(this.state);
            if (timeout.length > 0) {
                mplog('turn', `round timer expired — auto-waiting laggards`);
                this.broadcastAndApply(timeout);
            } else {
                // Nothing owed (e.g. empty floor) — re-arm for the next check
                this.armRoundTimer();
            }
        }, ROUND_TIMER_MS);
    }

    private broadcastOrCheckHash(): void {
        if (!this.state) return;
        if (this.host) {
            this.broadcastAndApply([this.host.stateHashEvent(floorStateHash(this.state))]);
        }
    }

    private checkRemoteHash(seq: number, remoteHash: number): void {
        if (!this.state || this.host) return;
        // Only comparable when we've applied everything up to the hash event
        if (this.state.seq < seq) return;
        if (floorStateHash(this.state) !== remoteHash) {
            mplog('resync', `state hash mismatch at seq ${seq} — requesting snapshot`);
            this.session.requestSnapshot(this.state.floor);
        }
    }

    private refreshRoundSignals(): void {
        if (!this.state) return;
        const me = this.state.peers[this.session.selfId];
        const canAct = !me || me.spent < me.allowance;
        if (this._myTurn() !== canAct) {
            mplog(
                'turn',
                canAct
                    ? `actions available (round ${this.state.round})`
                    : `allowance spent — waiting on [${roundLaggards(this.state).map(sid).join(',')}]`,
            );
        }
        this._myTurn.set(canAct);
        this._round.set(this.state.round);
        this._roundPeers.set(
            Object.values(this.state.peers).map(p => ({
                peerId: p.peerId,
                spent: p.spent,
                allowance: clampAllowance(undefined, p.allowance),
                lastAction: this.lastActions.get(p.peerId) ?? null,
            })),
        );
    }
}
