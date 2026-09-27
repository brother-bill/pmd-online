import { Injectable, Injector, computed, inject, signal, type Type } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Subject, firstValueFrom, type Observable } from 'rxjs';

import type { NamedPanelRef } from '../../../../core/services/dialog/dialog-name';
import {
    ConfirmDialogComponent,
    type ConfirmData,
} from '../../dialog/confirm-dialog/confirm-dialog.component';

/** How a panel sits over its full-view surface. */
export interface FullViewPanelConfig<D> {
    readonly data?: D;
    /** B and Escape do nothing; the panel closes itself (results, a yes/no). */
    readonly disableClose?: boolean;
    /** The name a reader hears before the panel's frame forwards its own. */
    readonly ariaLabel?: string;
    /** `alertdialog` for a question the player must answer. */
    readonly role?: 'dialog' | 'alertdialog';
    /**
     * `false`: no scrim and no focus trap, docked top-right, and the surface
     * under it stays live — the café's planner, which the CDK version opened
     * with `hasBackdrop: false` for the same reason (the room stays in view
     * and a chef can walk it). Default true.
     */
    readonly modal?: boolean;
}

/**
 * The `DialogRef` a panel component injects. The dialog-shaped components
 * the café shares with its 2D renderer (`RestaurantResultsComponent`, the
 * lobby, the pause menu…) only ever read `close`, `closed` and
 * `disableClose`, so they run unchanged inside a full-view surface.
 */
export class FullViewPanelRef<R = unknown> implements NamedPanelRef {
    disableClose: boolean;
    private readonly closedSubject = new Subject<R | undefined>();
    readonly closed: Observable<R | undefined> = this.closedSubject.asObservable();
    private element: HTMLElement | null = null;
    private done = false;

    constructor(
        readonly id: number,
        disableClose: boolean,
        private readonly onClose: (ref: FullViewPanelRef<R>) => void,
    ) {
        this.disableClose = disableClose;
    }

    close(result?: R): void {
        if (this.done) return;
        this.done = true;
        this.onClose(this);
        this.closedSubject.next(result);
        this.closedSubject.complete();
    }

    /** Escape or B: close with no answer, unless the panel said not to. */
    cancel(): void {
        if (!this.disableClose) this.close();
    }

    nameTarget(): Element | null {
        return this.element;
    }

    /** The outlet hands over the element that carries the panel's role. */
    setElement(element: HTMLElement | null): void {
        this.element = element;
    }
}

/** One open panel, as the outlet renders it. */
export interface FullViewPanelEntry {
    readonly ref: FullViewPanelRef<unknown>;
    readonly component: Type<unknown>;
    readonly injector: Injector;
    readonly modal: boolean;
    readonly role: 'dialog' | 'alertdialog';
    readonly ariaLabel: string | null;
}

/**
 * Panels over a full-view surface, instead of CDK dialogs stacked on it.
 *
 * Owner playtest 2026-09-27, on the 3D café: HUD, planning, results and
 * lobby "become on-screen overlay panels, not nested dialogs". A surface
 * provides this (`providers: [FullViewPanels]`) and renders
 * `<app-full-view-panels>` inside its `FullViewComponent`; anything under the
 * surface opens a dialog-shaped component through `open()` exactly as it
 * would through `DialogService.open()`, and gets a `DialogRef`-shaped ref
 * back. The component itself sees `DIALOG_DATA` and a `DialogRef` and cannot
 * tell the difference.
 *
 * What a CDK pane gave the component, the outlet gives it here: a `role`
 * and a name, a focus trap with focus captured on open and returned on
 * close, `cdkFocusInitial`, a pad claim (so B reaches the panel first and
 * the d-pad walks it) with the yes/no grace, and Escape through the
 * surface's `dismiss` → `cancelTop()`.
 */
@Injectable()
export class FullViewPanels {
    private readonly injector = inject(Injector);
    private readonly entries = signal<readonly FullViewPanelEntry[]>([]);
    private nextId = 0;

    /** Open panels, oldest first — the last is on top. */
    readonly stack = this.entries.asReadonly();
    /** A modal panel is up: the surface under it is inert. */
    readonly blocking = computed(() => this.entries().some(entry => entry.modal));

    open<C, D = unknown, R = unknown>(
        component: Type<C>,
        config: FullViewPanelConfig<D> = {},
    ): FullViewPanelRef<R> {
        const ref = new FullViewPanelRef<R>(++this.nextId, config.disableClose ?? false, closed =>
            this.entries.update(list => list.filter(entry => entry.ref !== closed)),
        );
        const injector = Injector.create({
            parent: this.injector,
            providers: [
                { provide: DIALOG_DATA, useValue: config.data },
                { provide: DialogRef, useValue: ref },
            ],
        });
        this.entries.update(list => [
            ...list,
            {
                ref: ref as FullViewPanelRef<unknown>,
                component,
                injector,
                modal: config.modal ?? true,
                role: config.role ?? 'dialog',
                ariaLabel: config.ariaLabel ?? null,
            },
        ]);
        return ref;
    }

    /**
     * `DialogService.confirm()` for a surface: the same yes/no component, as
     * an `alertdialog` panel that B and Escape cannot answer. The pad's
     * grace comes from the panel's claim (`guardConfirm`).
     */
    async confirm(data: ConfirmData): Promise<boolean> {
        const ref = this.open<ConfirmDialogComponent, ConfirmData, boolean>(ConfirmDialogComponent, {
            data,
            role: 'alertdialog',
            disableClose: true,
            ariaLabel: data.title,
        });
        return (await firstValueFrom(ref.closed)) === true;
    }

    /**
     * Escape on the surface: the top panel's, when there is one (it may
     * refuse, `disableClose`). False when no panel is up, so the surface
     * can do its own thing.
     */
    cancelTop(): boolean {
        const entries = this.entries();
        const top = entries[entries.length - 1];
        if (!top) return false;
        top.ref.cancel();
        return true;
    }

    /** The surface is going: every panel closes with no answer. */
    closeAll(): void {
        for (const entry of [...this.entries()].reverse()) entry.ref.close();
    }
}
