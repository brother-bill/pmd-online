import { Injectable, Injector, computed, effect, inject, signal, type EffectRef } from '@angular/core';
import type Phaser from 'phaser';
import type { DialogRef } from '@angular/cdk/dialog';
import { firstValueFrom } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import { TutorialSkipService } from './tutorial-skip.service';
import { DatabaseService, type TutorialSkipSettlement } from '../database/database.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { DialogService } from '../dialog/dialog.service';
import { ConfirmDialogComponent, type ConfirmData } from '../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import { TUTORIAL_REWARD } from '../../../shared/config/tutorial.config';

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
    failed: boolean;
    dispose(): void;
    warning?: DialogRef<boolean, ConfirmDialogComponent>;
    request?: Promise<void>;
}

/** UI state is deliberately light: ordinary menus need no save/auth graph. */
@Injectable({ providedIn: 'root' })
export class TutorialSkipControlsService {
    private readonly injector = inject(Injector);
    private readonly available = signal(false);
    private readonly working = signal(false);
    private readonly menu = signal(false);
    private readonly failure = signal(false);
    readonly eligible = this.available.asReadonly();
    readonly busy = this.working.asReadonly();
    readonly menuOpen = this.menu.asReadonly();
    readonly failed = this.failure.asReadonly();
    readonly action: TutorialSkipAction = { eligible: this.eligible, busy: this.busy,
        request: () => this.request(), openMenu: () => this.openMenu(), menuOpen: this.menuOpen, closeMenu: () => this.closeMenu() };
    readonly visible = computed(() => this.eligible() || this.busy());
    private current?: Registration;

    register(owner: TutorialSkipRegistration): () => void {
        this.current?.dispose();
        const auth = this.injector.get(PmdAuthService), db = this.injector.get(DatabaseService);
        const account = auth.accountVersion, signedIn = auth.isSignedIn(), generation = db.saveGeneration;
        const lifecycle: { watch?: EffectRef } = {};
        const record: Registration = {
            owner, admitted: false, failed: false,
            active: () => owner.isActive() && auth.accountVersion === account && auth.isSignedIn() === signedIn && db.saveGeneration === generation,
            dispose: () => {
                lifecycle.watch?.destroy(); owner.scene.events.off('update', refresh);
                owner.scene.events.off('shutdown', record.dispose); owner.scene.events.off('destroy', record.dispose);
                record.warning?.close(false);
                if (this.current === record) { this.current = undefined; this.available.set(false); this.working.set(false); this.menu.set(false); this.failure.set(false); }
            },
        };
        const refresh = () => {
            if (this.current !== record) return;
            if (!record.active()) { record.dispose(); return; }
            this.available.set(owner.eligible() || (record.admitted && record.failed));
        };
        this.current = record; this.failure.set(false); refresh();
        if (this.current !== record) return record.dispose;
        owner.scene.events.on('update', refresh);
        owner.scene.events.once('shutdown', record.dispose); owner.scene.events.once('destroy', record.dispose);
        lifecycle.watch = effect(refresh, { injector: this.injector });
        return record.dispose;
    }

    openMenu(): void { if (this.eligible() && !this.busy()) this.menu.set(true); }
    closeMenu(): void { this.menu.set(false); }

    request(): Promise<void> {
        const record = this.current;
        if (!record || !record.active()) return Promise.resolve();
        if (record.request) return record.request;
        if (!this.eligible()) return Promise.resolve();
        const work = this.perform(record).finally(() => {
            if (record.request === work) record.request = undefined;
            if (this.current === record) this.working.set(false);
        });
        record.request = work; return work;
    }

    private async perform(record: Registration): Promise<void> {
        this.menu.set(false); this.working.set(true); this.failure.set(false);
        const core = this.injector.get(TutorialSkipService);
        const focus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        try {
            if (!record.admitted) {
                const trans = this.injector.get(TranslationService);
                const materials = TUTORIAL_REWARD.materials;
                record.warning = this.injector.get(DialogService).open<ConfirmDialogComponent, ConfirmData, boolean>(ConfirmDialogComponent, {
                    role: 'alertdialog', disableClose: false, restoreFocus: false,
                    data: { title: trans.instant('story.tutorial.skip.title'),
                        body: trans.instant('story.tutorial.skip.warning', { money: TUTORIAL_REWARD.money, rp: TUTORIAL_REWARD.rp,
                            wood: materials[0].qty, twigs: materials[1].qty, plantFiber: materials[2].qty }),
                        confirmLabel: trans.instant('story.tutorial.skip.confirm'), cancelLabel: trans.instant('story.tutorial.skip.cancel'), defaultTo: 'cancel' },
                }, { prompt: true });
                const confirmed = await firstValueFrom(record.warning.closed, { defaultValue: false });
                record.warning = undefined;
                if (confirmed !== true || this.current !== record || !record.active() || !record.owner.eligible()) return;
                if (!record.owner.admit()) return;
                const value = record.owner.capture();
                const completed = await core.begin(value, () => this.current === record && record.active(), () => {
                    record.admitted = true;
                    if (record.active()) record.owner.retire();
                });
                if (!completed) {
                    if (!record.admitted && this.current === record && record.active()) record.owner.restore();
                    throw new Error('Tutorial skip recovery remains pending');
                }
            } else if (!(await core.recoverPending())) throw new Error('Tutorial skip recovery remains pending');
            if (this.current === record && record.active()) await record.owner.routeHome();
        } catch {
            if (!record.admitted && this.current === record && record.active()) record.owner.restore();
            record.failed = true;
            if (this.current === record && record.active()) { this.failure.set(true); this.available.set(true); }
        } finally {
            if (this.current === record && record.active() && focus?.isConnected) focus.focus({ preventScroll: true });
        }
    }
}
