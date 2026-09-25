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
    private readonly _blocking = signal(false);
    /** True as soon as a host state arrives, even before our local script catches up. */
    readonly blocking = this._blocking.asReadonly();
    /** A host announcement may beat the late joiner's scene construction. */
    private readonly pendingStates = new Map<string, { state: SharedCutsceneState; from: string }>();

    constructor() {
        this.session.onCutsceneState = (state, from) => {
            if (this.active && state.instanceId === this.activeInstanceId) {
                this._blocking.set(state.phase === 'active' || state.phase === 'finishing');
                this.active.receiveState(state, from);
            } else {
                this.pendingStates.set(state.instanceId, { state, from });
                // An unrelated stale packet must not unlock the active scene.
                if (!this.active) {
                    this._blocking.set(state.phase === 'active' || state.phase === 'finishing');
                }
            }
        };
        this.session.onCutsceneRequest = (request, from) =>
            this.active?.receiveRequest(request, from);
        this.session.onCutsceneSignal = (signal, from) =>
            this.active?.receiveSignal(signal, from);
        this.session.onCutscenePeerLeave = peerId => this.active?.peerLeft(peerId);
    }

    begin(open: SharedCutsceneOpen): SharedCutsceneRun {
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
                this.active = null;
                this.activeInstanceId = '';
                this._blocking.set(false);
            }
        });
    }
}
