import { Injectable, inject, signal } from '@angular/core';
import type { StoryTextResult } from '../../../shared/components/dialog/story-text-dialog/story-text-dialog.component';
import {
    SharedCutsceneBarrier,
} from '../../../shared/lib/multiplayer/cutscene-barrier';
import type {
    SharedCutsceneOpen,
    SharedCutsceneState,
} from '../../../shared/lib/multiplayer/cutscene-barrier';
import { PartySessionService } from './party-session.service';

/** Scene-facing handle. Each `dialog` call is one ordered dismissal step. */
export class SharedCutsceneRun {
    private nextStep = 0;
    private closed = false;

    constructor(
        private readonly barrier: SharedCutsceneBarrier,
        private readonly release: () => void,
    ) {}

    async dialog(work: () => Promise<StoryTextResult>): Promise<StoryTextResult> {
        const step = this.nextStep++;
        const shouldPlay = await this.barrier.waitForStep(step);
        if (!shouldPlay) return {};
        const result = await work();
        await this.barrier.dismiss(step);
        return result;
    }

    /** Whole-script barrier: nobody returns to gameplay before every peer arrives. */
    async complete(): Promise<void> {
        if (this.closed) return;
        await this.barrier.finish(this.nextStep);
        this.closed = true;
        this.release();
    }

    /** Local teardown/error. Remaining peers remove us from their barrier. */
    cancel(fatalForParty = false): void {
        if (this.closed) return;
        this.closed = true;
        if (fatalForParty) this.barrier.cancelAll();
        else this.barrier.leave();
        this.release();
    }
}

/**
 * Owns the one blocking shared cutscene a dungeon client can be watching.
 * PartySessionService is transport only; the pure barrier owns policy.
 */
@Injectable({ providedIn: 'root' })
export class SharedCutsceneService {
    private readonly session = inject(PartySessionService);
    private active: SharedCutsceneBarrier | null = null;
    private activeInstanceId = '';
    private floorPrefix: string | null = null;
    private readonly _blocking = signal(false);
    /** True as soon as a host state arrives, even before our local script catches up. */
    readonly blocking = this._blocking.asReadonly();
    /** A host announcement may beat the late joiner's scene construction. */
    private readonly pendingStates = new Map<string, { state: SharedCutsceneState; from: string }>();

    constructor() {
        this.session.onCutsceneState = (state, from) => {
            if (!this.floorPrefix || !state.instanceId.startsWith(this.floorPrefix)) return;
            const retained = this.pendingStates.get(state.instanceId)?.state;
            if (retained?.phase === 'complete' || retained?.phase === 'cancelled') return;
            if (this.active && state.instanceId === this.activeInstanceId) {
                this.active.receiveState(state, from);
                const accepted = this.active.snapshot();
                this._blocking.set(accepted?.phase === 'active' || accepted?.phase === 'finishing');
            } else {
                if (from !== state.hostId) return;
                this.pendingStates.set(state.instanceId, { state, from });
                // Only intro/outro replay is useful; never retain a run's history.
                if (this.pendingStates.size > 2) {
                    this.pendingStates.delete(this.pendingStates.keys().next().value!);
                }
                // An unrelated stale packet must not unlock the active scene.
                if (!this.active) {
                    this._blocking.set(state.phase === 'active' || state.phase === 'finishing');
                }
            }
        };
        this.session.onCutsceneRequest = (request, from) => {
            if (this.active && request.instanceId === this.activeInstanceId) {
                this.active.receiveRequest(request, from);
                return;
            }
            const retained = this.pendingStates.get(request.instanceId)?.state;
            if (retained && retained.hostId === this.session.selfId &&
                retained.scriptId === request.scriptId && retained.floor === request.floor &&
                (retained.phase === 'complete' || retained.phase === 'cancelled')) {
                this.session.sendCutsceneState(retained, from);
            }
        };
        this.session.onCutsceneSignal = (signal, from) =>
            this.active?.receiveSignal(signal, from);
        this.session.onCutscenePeerLeave = peerId => this.active?.peerLeft(peerId);
        this.session.onCutsceneSessionLeave = () => this.reset();
    }

    /** Floor/run identity limits early announcements to this scene lifetime. */
    prepareFloor(instancePrefix: string): void {
        if (this.floorPrefix === instancePrefix) return;
        this.reset();
        this.floorPrefix = instancePrefix;
    }

    /** Scene or party teardown releases every waiter and forgets replay state. */
    reset(): void {
        this.active?.leave();
        this.active = null;
        this.activeInstanceId = '';
        this.floorPrefix = null;
        this.pendingStates.clear();
        this._blocking.set(false);
    }

    begin(open: SharedCutsceneOpen): SharedCutsceneRun {
        // Solo cutscenes also use the same state machine.
        this.prepareFloor(`${open.instanceId.split(':')[0]}:${open.floor}:`);
        if (this.active) this.active.leave();
        const barrier = new SharedCutsceneBarrier(this.session.selfId, {
            sendState: (state, to) => {
                this._blocking.set(state.phase === 'active' || state.phase === 'finishing');
                this.session.sendCutsceneState(state, to);
            },
            sendRequest: request => this.session.requestCutsceneState(request),
            sendSignal: (signal, hostId) => this.session.sendCutsceneSignal(signal, hostId),
        });
        this.active = barrier;
        this.activeInstanceId = open.instanceId;
        this._blocking.set(true);
        barrier.open(open);
        const pending = this.pendingStates.get(open.instanceId);
        if (pending) {
            this.pendingStates.delete(open.instanceId);
            barrier.receiveState(pending.state, pending.from);
        }
        return new SharedCutsceneRun(barrier, () => {
            if (this.active === barrier) {
                const state = barrier.snapshot();
                if (state && (state.phase === 'complete' || state.phase === 'cancelled')) {
                    this.pendingStates.set(state.instanceId, { state, from: state.hostId });
                }
                this.active = null;
                this.activeInstanceId = '';
                this._blocking.set(false);
            }
        });
    }
}
