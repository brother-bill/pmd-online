import { Injectable, Injector, computed, effect, inject, signal, type EffectRef } from '@angular/core';
import type Phaser from 'phaser';
import type { DialogRef } from '@angular/cdk/dialog';
import { firstValueFrom } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import { TutorialSkipService } from './tutorial-skip.service';
import { DatabaseService, TutorialSkipSettlementSchema, type TutorialSkipSettlement } from '../../../core/services/database/database.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { ConfirmDialogComponent, type ConfirmData } from '../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import { TUTORIAL_REWARD } from '../config/tutorial.config';

export interface TutorialSkipAction {
    eligible(): boolean;
    busy(): boolean;
    request(): Promise<void>;
    openMenu(): void;
    menuOpen(): boolean;
    closeMenu(): void;
}
export interface TutorialSkipRegistration {
    scene: Phaser.Scene;
    /** Visit/account/solo ownership; remains true after retiring this run. */
    isActive(): boolean;
    eligible(): boolean;
    /** Synchronous shared terminal latch, before capture or any save write. */
    admit(): boolean;
    /** Optional owned pause: finish already-committed actions before capture. */
    prepare?(signal: AbortSignal): Promise<boolean>;
    capture(): TutorialSkipSettlement;
    /** Called only AFTER durable admission. Closes only this narrative. */
    retire(): void;
    /** Undo pre-admission freeze only; never rolls back an admitted intent. */
    restore(): void;
    routeHome(): Promise<void>;
}
interface Registration {
    owner: TutorialSkipRegistration;
    active(): boolean;
    admitted: boolean;
    admitting: boolean;
    pending?: TutorialSkipSettlement;
    failed: boolean;
    dispose(): void;
    warning?: DialogRef<boolean, ConfirmDialogComponent>;
    request?: Promise<void>;
    abort: AbortController;
    disposed?: boolean;
}

/**
 * What a menu shows of the skip: whether it is on offer, working, open or
 * failed, and the action its button presses. It holds no service, so an
 * ordinary menu (and its spec) that injects it builds no save or auth graph.
 * `TutorialSkipControlsService` writes it; the scene that owns a tutorial
 * registers there.
 */
@Injectable({ providedIn: 'root' })
export class TutorialSkipState {
    private readonly available = signal(false);
    private readonly working = signal(false);
    private readonly menu = signal(false);
    private readonly failure = signal(false);
    private performer: (() => Promise<void>) | null = null;
    readonly eligible = this.available.asReadonly();
    readonly busy = this.working.asReadonly();
    readonly menuOpen = this.menu.asReadonly();
    readonly failed = this.failure.asReadonly();
    readonly action: TutorialSkipAction = { eligible: this.eligible, busy: this.busy,
        request: () => this.request(), openMenu: () => this.openMenu(), menuOpen: this.menuOpen, closeMenu: () => this.closeMenu() };
    readonly visible = computed(() => this.eligible() || this.busy());

    openMenu(): void { if (this.eligible() && !this.busy()) this.menu.set(true); }
    closeMenu(): void { this.menu.set(false); }
    /** Ask for the skip; nothing happens while no tutorial is registered. */
    request(): Promise<void> { return this.performer ? this.performer() : Promise.resolve(); }

    /** For `TutorialSkipControlsService`: the one writer of this state. */
    readonly write = {
        available: (value: boolean) => this.available.set(value),
        working: (value: boolean) => this.working.set(value),
        menu: (value: boolean) => this.menu.set(value),
        failure: (value: boolean) => this.failure.set(value),
        performer: (perform: (() => Promise<void>) | null) => { this.performer = perform; },
    };
}

/** Runs a registered tutorial's skip: the warning, the admission, the settlement. */
@Injectable({ providedIn: 'root' })
export class TutorialSkipControlsService {
    private readonly injector = inject(Injector);
    private readonly auth = inject(PmdAuthService);
    private readonly db = inject(DatabaseService);
    private readonly skip = inject(TutorialSkipService);
    private readonly translations = inject(TranslationService);
    private readonly dialogs = inject(DialogService);
    private readonly state = inject(TutorialSkipState);
    private readonly available = this.state.write.available;
    private readonly working = this.state.write.working;
    private readonly menu = this.state.write.menu;
    private readonly failure = this.state.write.failure;
    readonly eligible = this.state.eligible;
    readonly busy = this.state.busy;
    readonly menuOpen = this.state.menuOpen;
    readonly failed = this.state.failed;
    readonly action = this.state.action;
    readonly visible = this.state.visible;

    constructor() {
        this.state.write.performer(() => this.request());
    }
    private current?: Registration;

    register(owner: TutorialSkipRegistration): () => void {
        this.current?.dispose();
        const auth = this.auth, db = this.db;
        const account = auth.accountVersion, signedIn = auth.isSignedIn(), generation = db.saveGeneration;
        const lifecycle: { watch?: EffectRef } = {};
        const record: Registration = {
            owner, admitted: false, admitting: false, failed: false, abort: new AbortController(),
            active: () => owner.isActive() && auth.accountVersion === account && auth.isSignedIn() === signedIn && db.saveGeneration === generation,
            dispose: () => {
                if (record.disposed) return;
                record.disposed = true;
                record.abort.abort();
                // The callback owns its captured token/player. Releasing a
                // pre-admission hold must not depend on still being eligible.
                if (!record.admitted && !record.admitting) owner.restore();
                lifecycle.watch?.destroy(); owner.scene.events.off('update', refresh);
                owner.scene.events.off('shutdown', record.dispose); owner.scene.events.off('destroy', record.dispose);
                record.warning?.close(false);
                if (this.current === record) { this.current = undefined; this.available(false); this.working(false); this.menu(false); this.failure(false); }
            },
        };
        const refresh = () => {
            if (this.current !== record) return;
            if (!record.active()) { record.dispose(); return; }
            this.available(owner.eligible() || ((record.admitted || record.admitting) && record.failed));
        };
        this.current = record; this.failure(false); refresh();
        if (this.current !== record) return record.dispose;
        owner.scene.events.on('update', refresh);
        owner.scene.events.once('shutdown', record.dispose); owner.scene.events.once('destroy', record.dispose);
        lifecycle.watch = effect(refresh, { injector: this.injector });
        return record.dispose;
    }

    openMenu(): void { this.state.openMenu(); }
    closeMenu(): void { this.state.closeMenu(); }

    request(): Promise<void> {
        const record = this.current;
        if (!record || !record.active()) return Promise.resolve();
        if (record.request) return record.request;
        if (!this.eligible()) return Promise.resolve();
        const work = this.perform(record).finally(() => {
            if (record.request === work) record.request = undefined;
            if (this.current === record) this.working(false);
        });
        record.request = work; return work;
    }

    private async perform(record: Registration): Promise<void> {
        this.menu(false); this.working(true); this.failure(false);
        const core = this.skip;
        const focus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        try {
            if (!record.admitted) {
                if (!record.admitting) {
                    const trans = this.translations;
                    const material = (itemId: string) => TUTORIAL_REWARD.materials.find(row => row.itemId === itemId)?.qty ?? 0;
                    record.warning = this.dialogs.open<ConfirmDialogComponent, ConfirmData, boolean>(ConfirmDialogComponent, {
                        role: 'alertdialog', disableClose: false, restoreFocus: false,
                        data: { title: trans.instant('story.tutorial.skip.title'),
                            body: trans.instant('story.tutorial.skip.warning', { money: TUTORIAL_REWARD.money, rp: TUTORIAL_REWARD.rp,
                                wood: material('wood'), twigs: material('twigs'), plantFiber: material('plant_fiber') }),
                            confirmLabel: trans.instant('story.tutorial.skip.confirm'), cancelLabel: trans.instant('story.tutorial.skip.cancel'), defaultTo: 'cancel' },
                    }, { prompt: true });
                    const confirmed = await firstValueFrom(record.warning.closed, { defaultValue: false });
                    record.warning = undefined;
                    if (confirmed !== true || this.current !== record || !record.active() || !record.owner.eligible()) return;
                    const prepared = record.owner.prepare ? await record.owner.prepare(record.abort.signal) : true;
                    if (prepared === false || this.current !== record || !record.active() || !record.owner.eligible()) {
                        if (this.current === record && record.active()) record.owner.restore();
                        return;
                    }
                    if (!record.owner.admit()) { record.owner.restore(); return; }
                    record.pending = TutorialSkipSettlementSchema.parse(record.owner.capture());
                    record.admitting = true;
                }
                const value = record.pending;
                if (!value) throw new Error('Missing captured tutorial settlement');
                const completed = await core.begin(value, () => this.current === record && record.active(), () => {
                    record.admitted = true; record.admitting = false;
                    record.owner.retire();
                });
                record.admitting = false;
                if (!record.admitted) { record.pending = undefined; record.owner.restore(); }
                if (!completed) {
                    throw new Error('Tutorial skip recovery remains pending');
                }
            } else if (!(await core.recoverPending())) throw new Error('Tutorial skip recovery remains pending');
            if (this.current === record && record.active()) await record.owner.routeHome();
        } catch {
            if (!record.admitted && !record.admitting) record.owner.restore();
            record.failed = true;
            if (this.current === record && record.active()) { this.failure(true); this.available(true); }
        } finally {
            if (this.current === record && record.active() && focus?.isConnected) focus.focus({ preventScroll: true });
        }
    }
}

/** A synchronous, visit-owned winner before either branch credits live loot.
 * A pending admission keeps the original continuation until it commits or rolls back. */
export class TutorialSkipTerminal {
    private state: 'open' | 'pending' | 'skip' | 'normal' = 'open';
    private decision?: { promise: Promise<void>; resolve(): void };
    get pending(): boolean { return this.state === 'pending'; }
    get skipped(): boolean { return this.state === 'skip'; }
    get available(): boolean { return this.state === 'open'; }
    claimSkip(): boolean {
        if (!this.available) return false;
        this.state = 'pending';
        let resolve!: () => void;
        const promise = new Promise<void>(done => { resolve = done; });
        this.decision = { promise, resolve }; return true;
    }
    commitSkip(): void { if (this.state === 'pending') { this.state = 'skip'; this.decision?.resolve(); } }
    restore(): void { if (this.state === 'pending') { this.state = 'open'; this.decision?.resolve(); } }
    async wait(): Promise<void> { if (this.state === 'pending') await this.decision?.promise; }
    claimNormal(): boolean {
        if (!this.available) return false;
        this.state = 'normal'; return true;
    }
}
