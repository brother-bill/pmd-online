/**
 * Host-authored barrier for a blocking shared cutscene.
 *
 * The story itself stays local: every player resolves their own cast, text,
 * choices and save writes.  Only the ordering fact crosses the wire: which
 * script instance is running, which dialogue batch is current, and who has
 * dismissed it.  That is enough to stop a fast reader entering combat while
 * a teammate is still inside the same blocking scene.
 *
 * This module is deliberately Angular/Phaser-free.  The transport adapter is
 * tiny, and the state machine can therefore be driven by deterministic
 * multi-peer tests without WebRTC or clocks.
 */

import { BALANCE } from '../../config/balance.config';

export type SharedCutscenePhase = 'active' | 'finishing' | 'complete' | 'cancelled';

export interface SharedCutsceneState {
    instanceId: string;
    scriptId: string;
    floor: number;
    /** Dialogue-batch index currently open. */
    step: number;
    phase: SharedCutscenePhase;
    hostId: string;
    /** Snapshot roster for this barrier. Late joiners are added explicitly. */
    participants: string[];
    /** Participants that dismissed `step`, or reached the final barrier. */
    ready: string[];
}

export interface SharedCutsceneRequest {
    instanceId: string;
    scriptId: string;
    floor: number;
}

export interface SharedCutsceneSignal extends SharedCutsceneRequest {
    step: number;
    /** This participant reached the whole-script barrier, not a dialogue step. */
    final?: boolean;
    /** This participant cancelled/left locally; remaining peers must not wait. */
    leave?: boolean;
}

export interface SharedCutsceneOpen extends SharedCutsceneRequest {
    hostId: string;
    participants: readonly string[];
}

export interface SharedCutsceneTransport {
    sendState(state: SharedCutsceneState, toPeerId?: string): void;
    sendRequest(request: SharedCutsceneRequest): void;
    sendSignal(signal: SharedCutsceneSignal, hostId: string): void;
}

const MAX_ID = 192;
/** A full party, every member in the scene (`BALANCE.partyMaxPlayers`). */
const MAX_PARTICIPANTS = BALANCE.partyMaxPlayers;

function record(value: unknown): Record<string, unknown> | null {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown>
        : null;
}

function id(value: unknown): string | null {
    return typeof value === 'string' && value.length > 0 && value.length <= MAX_ID
        ? value
        : null;
}

function uint(value: unknown): number | null {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
        ? value
        : null;
}

function ids(value: unknown): string[] | null {
    if (!Array.isArray(value) || value.length > MAX_PARTICIPANTS) return null;
    const parsed = value.map(id);
    if (parsed.some(entry => entry === null)) return null;
    const result = parsed as string[];
    return new Set(result).size === result.length ? result : null;
}

/** Parse an untrusted host state at the party transport boundary. */
export function parseSharedCutsceneState(value: unknown): SharedCutsceneState | null {
    const raw = record(value);
    if (!raw) return null;
    const instanceId = id(raw['instanceId']);
    const scriptId = id(raw['scriptId']);
    const floor = uint(raw['floor']);
    const step = uint(raw['step']);
    const hostId = id(raw['hostId']);
    const participants = ids(raw['participants']);
    const ready = ids(raw['ready']);
    const phase = raw['phase'];
    if (
        !instanceId || !scriptId || floor === null || step === null || !hostId ||
        !participants || !ready ||
        (phase !== 'active' && phase !== 'finishing' && phase !== 'complete' &&
            phase !== 'cancelled')
    ) {
        return null;
    }
    if (participants.length > 0 && !participants.includes(hostId)) return null;
    if (ready.some(peerId => !participants.includes(peerId))) return null;
    return { instanceId, scriptId, floor, step, phase, hostId, participants, ready };
}

/** Parse a late-join/state-replay request. */
export function parseSharedCutsceneRequest(value: unknown): SharedCutsceneRequest | null {
    const raw = record(value);
    if (!raw) return null;
    const instanceId = id(raw['instanceId']);
    const scriptId = id(raw['scriptId']);
    const floor = uint(raw['floor']);
    return instanceId && scriptId && floor !== null ? { instanceId, scriptId, floor } : null;
}

/** Parse a dismissal/final/cancellation signal. Sender identity is transport-owned. */
export function parseSharedCutsceneSignal(value: unknown): SharedCutsceneSignal | null {
    const request = parseSharedCutsceneRequest(value);
    const raw = record(value);
    if (!request || !raw) return null;
    const step = uint(raw['step']);
    if (step === null) return null;
    const final = raw['final'];
    const leave = raw['leave'];
    if (final !== undefined && typeof final !== 'boolean') return null;
    if (leave !== undefined && typeof leave !== 'boolean') return null;
    if (final === true && leave === true) return null;
    return {
        ...request,
        step,
        ...(final === true ? { final: true } : {}),
        ...(leave === true ? { leave: true } : {}),
    };
}

/**
 * Compatibility only: give an older guest its own presentation authority.
 * Its existing barrier then plays every line with a one-player roster. New
 * clients never open a barrier or consume the resulting state themselves.
 */
export function localCutsceneForLegacyPeer(value: unknown, peerId: string): SharedCutsceneState | null {
    const request = parseSharedCutsceneRequest(value);
    return request ? {
        ...request, hostId: peerId, participants: [peerId], ready: [], step: 0, phase: 'active',
    } : null;
}

/** An older host must not wait for this build to dismiss any of its lines. */
export function leaveLegacyCutscene(
    value: unknown,
    fromPeerId: string,
    selfId: string,
): SharedCutsceneSignal | null {
    const state = parseSharedCutsceneState(value);
    if (!state || state.hostId !== fromPeerId || !state.participants.includes(selfId) ||
        (state.phase !== 'active' && state.phase !== 'finishing')) return null;
    return {
        instanceId: state.instanceId, scriptId: state.scriptId, floor: state.floor,
        step: state.step, leave: true,
    };
}

function sortedUnique(values: readonly string[]): string[] {
    return [...new Set(values)].sort();
}

function copyState(state: SharedCutsceneState): SharedCutsceneState {
    return { ...state, participants: [...state.participants], ready: [...state.ready] };
}

/**
 * One peer's replica of a shared cutscene barrier.
 *
 * Policy encoded here:
 * - the floor host alone advances an ordered step;
 * - every current participant must dismiss before it advances;
 * - a late joiner joins the current step and skips already-completed steps;
 * - a departing/cancelling peer is removed, never waited on forever;
 * - if the host leaves, the lowest remaining id resumes from the last state;
 * - completion itself is a final barrier, so controls return together.
 */
export class SharedCutsceneBarrier {
    private openRequest: SharedCutsceneOpen | null = null;
    private state: SharedCutsceneState | null = null;
    private departed = false;
    private pendingSignal: SharedCutsceneSignal | null = null;
    private revision = 0;
    private listeners = new Set<() => void>();

    constructor(
        readonly selfId: string,
        private readonly transport: SharedCutsceneTransport,
    ) {}

    open(request: SharedCutsceneOpen): void {
        const participants = sortedUnique([...request.participants, this.selfId]);
        this.openRequest = { ...request, participants };
        this.departed = false;
        if (request.hostId === this.selfId) {
            this.state = {
                instanceId: request.instanceId,
                scriptId: request.scriptId,
                floor: request.floor,
                step: 0,
                phase: 'active',
                hostId: this.selfId,
                participants,
                ready: [],
            };
            this.publish();
        } else {
            this.transport.sendRequest(this.identity(request));
        }
        this.changed();
    }

    snapshot(): SharedCutsceneState | null {
        return this.state ? copyState(this.state) : null;
    }

    /** Host receives a join/replay request. */
    receiveRequest(request: SharedCutsceneRequest, fromPeerId: string): void {
        const state = this.state;
        if (!state || state.hostId !== this.selfId || !this.matches(request)) return;
        if (state.phase === 'complete' || state.phase === 'cancelled') {
            this.transport.sendState(copyState(state), fromPeerId);
            return;
        }
        if (!state.participants.includes(fromPeerId)) {
            state.participants = sortedUnique([...state.participants, fromPeerId]);
            state.ready = state.ready.filter(peerId => peerId !== fromPeerId);
            this.publish();
        } else {
            this.transport.sendState(copyState(state), fromPeerId);
        }
        this.changed();
    }

    /** Everyone receives host state. */
    receiveState(next: SharedCutsceneState, fromPeerId: string): void {
        if (!this.openRequest || !this.matches(next)) return;
        const previousHost = this.state?.hostId ?? this.openRequest.hostId;
        // Normal state comes from the named host. During a clean handoff the
        // previous host is also allowed to announce its successor.
        if (fromPeerId !== next.hostId && fromPeerId !== previousHost) return;
        if (this.state && next.step < this.state.step) return;
        const rank = { active: 0, finishing: 1, complete: 2, cancelled: 2 };
        if (this.state && next.step === this.state.step &&
            rank[next.phase] < rank[this.state.phase]) return;
        this.state = copyState(next);
        if (next.hostId === this.selfId && fromPeerId === previousHost && fromPeerId !== this.selfId) {
            this.settleOrPublish();
        } else this.changed();
        if (next.hostId !== previousHost) this.replayPendingSignal();
    }

    /** Host receives a participant's dismissal/final/leave signal. */
    receiveSignal(signal: SharedCutsceneSignal, fromPeerId: string): void {
        const state = this.state;
        if (
            !state || state.hostId !== this.selfId || !this.matches(signal) ||
            !state.participants.includes(fromPeerId)
        ) {
            return;
        }
        if (signal.leave) {
            this.removeParticipant(fromPeerId, true);
            return;
        }
        if (signal.step !== state.step) return;
        if (state.phase === 'complete' || state.phase === 'cancelled') return;
        if (signal.final) {
            if (state.phase === 'active') {
                state.phase = 'finishing';
                state.ready = [];
            }
            if (state.phase !== 'finishing') return;
        } else if (state.phase !== 'active') {
            // Different script shapes reached the same numeric step. Stopping
            // is safer than letting one peer enter combat with a divergent cut.
            this.cancelAll();
            return;
        }
        if (!state.ready.includes(fromPeerId)) state.ready.push(fromPeerId);
        this.settleOrPublish();
    }

    /** True means render this step; false means it was already passed/cancelled. */
    async waitForStep(step: number): Promise<boolean> {
        while (true) {
            const state = this.state;
            if (this.departed) return false;
            if (!state) {
                await this.waitForChange();
                continue;
            }
            if (state.phase === 'complete' || state.phase === 'cancelled') return false;
            if (state.step > step || state.phase === 'finishing') return false;
            if (state.step === step) return true;
            await this.waitForChange();
        }
    }

    /** Announce local dismissal, then wait for the host to advance. */
    async dismiss(step: number): Promise<void> {
        const state = this.state;
        if (!state || this.departed || state.step > step) return;
        this.signal({ ...this.identity(state), step });
        while (!this.departed) {
            const latest = this.state;
            if (!latest || latest.step > step || latest.phase !== 'active') return;
            await this.waitForChange();
        }
    }

    /** Final whole-script barrier. Resolves on authoritative complete/cancel. */
    async finish(step: number): Promise<void> {
        while (!this.departed) {
            const state = this.state;
            if (!state) {
                await this.waitForChange();
                continue;
            }
            if (state.phase === 'complete' || state.phase === 'cancelled') return;
            if (state.step < step) {
                await this.waitForChange();
                continue;
            }
            this.signal({ ...this.identity(state), step: state.step, final: true });
            while (!this.departed) {
                const latest = this.state;
                if (!latest || latest.phase === 'complete' || latest.phase === 'cancelled') return;
                await this.waitForChange();
            }
        }
    }

    /** Local scene cancellation: withdraw this peer and release its waits. */
    leave(): void {
        if (this.departed) return;
        const state = this.state;
        this.departed = true;
        if (state && state.phase !== 'complete' && state.phase !== 'cancelled') {
            const signal = { ...this.identity(state), step: state.step, leave: true as const };
            if (state.hostId === this.selfId) this.receiveSignal(signal, this.selfId);
            else this.transport.sendSignal(signal, state.hostId);
        }
        this.changed();
    }

    /** Host-only fatal cancellation (script mismatch/error). */
    cancelAll(): void {
        const state = this.state;
        if (!state || state.hostId !== this.selfId) {
            this.leave();
            return;
        }
        state.phase = 'cancelled';
        state.ready = [];
        this.publish();
        this.changed();
    }

    /** Party transport proved a participant disconnected. */
    peerLeft(peerId: string): void {
        const state = this.state;
        if (!state?.participants.includes(peerId)) return;
        const wasHost = state.hostId === peerId;
        this.removeParticipant(peerId, false);
        if (wasHost) this.replayPendingSignal();
    }

    private removeParticipant(peerId: string, authoredByHost: boolean): void {
        const state = this.state;
        if (!state) return;
        const wasHost = state.hostId === peerId;
        state.participants = state.participants.filter(id => id !== peerId);
        state.ready = state.ready.filter(id => id !== peerId);
        if (state.participants.length === 0) {
            state.phase = 'cancelled';
            this.changed();
            return;
        }
        if (wasHost) state.hostId = sortedUnique(state.participants)[0];

        // Only the current authority writes progression. Every replica may
        // observe a disconnect, but exactly one publishes the repaired state.
        const nowHost = state.hostId === this.selfId;
        if (nowHost || (authoredByHost && !wasHost)) this.settleOrPublish();
        else {
            // A host can leave the scene while staying connected to the party.
            // Announce the successor before giving up authority.
            if (authoredByHost && wasHost) this.publish();
            this.changed();
        }
    }

    private signal(signal: SharedCutsceneSignal): void {
        this.pendingSignal = signal;
        const state = this.state;
        if (!state) return;
        if (state.hostId === this.selfId) this.receiveSignal(signal, this.selfId);
        else this.transport.sendSignal(signal, state.hostId);
    }

    /** A dismissal in flight to a lost host must reach its successor. */
    private replayPendingSignal(): void {
        const state = this.state;
        const signal = this.pendingSignal;
        if (!state || !signal || this.departed || signal.step !== state.step ||
            state.phase === 'complete' || state.phase === 'cancelled' ||
            (!signal.final && state.phase !== 'active')) return;
        if (state.hostId === this.selfId) this.receiveSignal(signal, this.selfId);
        else this.transport.sendSignal(signal, state.hostId);
    }

    private settleOrPublish(): void {
        const state = this.state;
        if (!state || state.hostId !== this.selfId) return;
        const everyoneReady = state.participants.every(peerId => state.ready.includes(peerId));
        if (everyoneReady) {
            if (state.phase === 'finishing') {
                state.phase = 'complete';
            } else if (state.phase === 'active') {
                state.step += 1;
            }
            state.ready = [];
        }
        this.publish();
        this.changed();
    }

    private publish(): void {
        if (this.state) this.transport.sendState(copyState(this.state));
    }

    private matches(value: SharedCutsceneRequest): boolean {
        const open = this.openRequest;
        return !!open && value.instanceId === open.instanceId &&
            value.scriptId === open.scriptId && value.floor === open.floor;
    }

    private identity(value: SharedCutsceneRequest): SharedCutsceneRequest {
        return {
            instanceId: value.instanceId,
            scriptId: value.scriptId,
            floor: value.floor,
        };
    }

    private changed(): void {
        this.revision += 1;
        const listeners = this.listeners;
        this.listeners = new Set();
        for (const listener of listeners) listener();
    }

    private waitForChange(): Promise<void> {
        const revision = this.revision;
        return new Promise(resolve => {
            if (this.revision !== revision) resolve();
            else this.listeners.add(resolve);
        });
    }
}
