import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGameButtonDirective, LibGamepadInputDevice, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { HudDockItemDirective } from '../../../../shared/components/overlays/hud-dock/hud-dock-item.directive';
import { INPUT_ACTIONS, type InputAction } from '../../../../shared/config/input-bindings.config';
import { DECORATE_BLOCK_KEYS } from '../../lib/decorate-entry';
import { HomeEditorStore } from '../../services/home-editor.store';
import { HomeSongService } from '../../services/home-song.service';
import { View3dHudPanelService } from '../../services/view-3d-hud-panel.service';
import { HomeResidentsDialogComponent } from '../dialog/home-residents-dialog/home-residents-dialog.component';

/** The pad's half of this component; the keyboard's Residents is the plot scene's. */
const ENTRY_ACTIONS: readonly InputAction[] = [INPUT_ACTIONS.HOME_EDITOR, INPUT_ACTIONS.HOME_RESIDENTS];

let reasonIds = 0;

/**
 * The home's actions, for keyboard, pad and touch: Decorate on the player's
 * own camp, Residents in their own house and the song in both, each an item of the
 * HUD dock (#3112). A label names the real key or pad button, bare on touch
 * (`boundPrompt`).
 *
 * Decorate follows ONE rule (`decorate-entry.ts`, `HomeEditorStore.entry`):
 * the button, F and the pad's Y all end in `pressDecorate`. Where it cannot
 * open yet (a tent) it stays reachable, `aria-disabled`, and a press says why
 * beside it.
 *
 * It also says how many pieces a loaded home had to send back to storage.
 */
@Component({
    selector: 'app-home-entry',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, HudDockItemDirective],
    host: { '(document:keydown)': 'onKeydown($event)' },
    template: `
        <!-- Not while a walking 3D view's row draws Decorate itself
             (View3dHudPanelService): then only a refused press's line docks here. -->
        @if (decorateShown() && (!hudPanel.holdsHud() || doorNotice())) {
        <ng-template appHudDockItem [dockOrder]="20">
            @if (!hudPanel.holdsHud()) {
            <button type="button" libGameBtn variant="secondary" class="dock-button decorate"
                [attr.aria-disabled]="blockedReason() ? 'true' : null"
                [attr.aria-describedby]="blockedReason() ? reasonId : null"
                (click)="releasePointerFocus($event); decorate()">{{ inputDevice.boundPrompt(t('story.home.editor.action.decorate'), actions.HOME_EDITOR) }}</button>
            @if (blockedReason(); as reason) {
            <span class="sr-only" [id]="reasonId">{{ reason }}</span>
            }
            }
            @if (doorNotice(); as notice) {
            <p class="dock-notice" role="status">{{ notice }}</p>
            }
        </ng-template>
        }
        @if (store.insideHouse()) {
        <ng-template appHudDockItem [dockOrder]="21">
            <button type="button" libGameBtn variant="secondary" class="dock-button" (click)="releasePointerFocus($event); openResidents()">{{ inputDevice.boundPrompt(t('story.home.residents.title'), actions.HOME_RESIDENTS) }}</button>
        </ng-template>
        }
        <!-- The song at home, camp and house (owner 2026-12-29), wherever the
             ground is the player's own; the scene opens the choice, and
             answers its key and pad button. -->
        @if (songs.offered() && !hudPanel.holdsHud()) {
        <ng-template appHudDockItem [dockOrder]="22">
            <button type="button" libGameBtn variant="secondary" class="dock-button" data-testid="home-song" (click)="releasePointerFocus($event); songs.openMenu()">{{ inputDevice.boundPrompt(songs.buttonLabel(), actions.HOME_SONG) }}</button>
        </ng-template>
        }
        @if (reconciliationNotice(); as notice) {
        <p class="reconciliation-notice" role="status" aria-live="polite">{{ notice }}</p>
        }
    `,
    styles: [`
        /* In the HUD dock, so SCREEN space: its one font size is magnified off
           --ui-magnification, and every length here is em off it. 44px is the
           2.5.8 floor on the rendered size, so it does not scale. */
        .dock-button { min-height: 44px; }
        .dock-notice {
            margin: 0;
            max-width: 18em;
            padding: 0.3em 0.6em;
            border-radius: 0.25em;
            background: var(--pmd-panel-bg);
            color: var(--pmd-warn, #ffd479);
            font-size: 0.75em;
            line-height: 1.3;
            pointer-events: none;
        }
        /* Design space: this component is inside .overlay-wrapper. */
        .reconciliation-notice {
            position: absolute;
            left: calc(16px + env(safe-area-inset-left, 0px) / var(--ui-scale, 1));
            top: calc(16px + env(safe-area-inset-top, 0px) / var(--ui-scale, 1));
            z-index: 41;
            margin: 0;
            min-height: calc(11px * var(--ui-font-scale, 1));
            max-width: calc(var(--ui-box-w) - 32px);
            padding: 8px 12px;
            background: var(--pmd-panel-bg);
            color: var(--pmd-ok);
            font-size: calc(9px * var(--ui-font-scale, 1));
            line-height: 1.3;
        }
    `],
})
export class HomeEntryComponent {
    protected readonly store = inject(HomeEditorStore);
    protected readonly hudPanel = inject(View3dHudPanelService);
    /** The song at home: its button's words, and the way to the choice. */
    protected readonly songs = inject(HomeSongService);
    protected readonly inputDevice = inject(InputDeviceService);
    protected readonly actions = INPUT_ACTIONS;
    private readonly gamepad = inject(LibGamepadService);
    private readonly bindings = inject(InputBindingsService);
    private readonly dialogs = inject(DialogService);
    private readonly trans = inject(TranslationService);
    protected readonly reasonId = `home-entry-reason-${++reasonIds}`;

    protected readonly decorateShown = computed(() => this.store.entry().kind !== 'hidden');
    /** Why Decorate does not open here, or null where it does. */
    protected readonly blockedReason = computed(() => {
        const entry = this.store.entry();
        return entry.kind === 'blocked' ? this.t(DECORATE_BLOCK_KEYS[entry.block]) : null;
    });
    /** A blocked press's line, beside Decorate until the door changes. */
    protected readonly doorNotice = computed(() => {
        const notice = this.store.doorNotice();
        return notice ? this.t(notice.key, notice.params) : null;
    });
    protected readonly reconciliationNotice = computed(() => {
        const notice = this.store.reconciliationNotice();
        return notice ? this.t(notice.key, notice.params) : null;
    });

    constructor() {
        // A remap has to reach the pad too: registering again by name is the
        // update, and it is what a copy mounted beside an outgoing one needs.
        effect(() => {
            this.bindings.bindings();
            for (const action of ENTRY_ACTIONS) {
                this.gamepad.registerAction(action, { gamepad: { buttons: [...this.bindings.buttonsFor(action)] } });
            }
        });
        inject(DestroyRef).onDestroy(() => {
            for (const action of ENTRY_ACTIONS) this.gamepad.unregisterAction(action);
        });
        const held = new Set<string>();
        this.gamepad.buttonEvents().pipe(takeUntilDestroyed()).subscribe(event => {
            // An 'up' that lands while a dialog is open still counts.
            if (event.type === 'up') held.delete(event.action);
            if (event.type !== 'down') return;
            const repeat = held.has(event.action);
            held.add(event.action);
            // The press that just closed a dialog is that dialog's.
            if (repeat || this.dialogs.handledPadPress(event) || this.dialogs.hasOpenDialogs()) return;
            if (event.device === LibGamepadInputDevice.KEYBOARD) return;
            if (event.action === INPUT_ACTIONS.HOME_EDITOR) this.decorate();
            else if (event.action === INPUT_ACTIONS.HOME_RESIDENTS && this.store.insideHouse()) this.openResidents();
        });
    }

    onKeydown(event: KeyboardEvent): void {
        if (event.defaultPrevented || this.dialogs.hasOpenDialogs()) return;
        if (this.bindings.actionFor(event, [INPUT_ACTIONS.HOME_EDITOR]) !== INPUT_ACTIONS.HOME_EDITOR) return;
        // A held key is one press.
        if (event.repeat || this.decorate()) event.preventDefault();
    }

    /**
     * A dock button pressed with a mouse or a finger lets go of focus: left
     * there it would take Space from the walk (`domOwnsKey`). A keyboard's or
     * a pad's click carries no `detail` and keeps its focus (WCAG 2.4.3).
     */
    protected releasePointerFocus(event: MouseEvent): void {
        if (event.detail > 0) (event.currentTarget as HTMLElement | null)?.blur();
    }

    protected decorate(): boolean {
        return this.store.pressDecorate();
    }

    protected openResidents(): void {
        if (this.dialogs.hasOpenDialogs()) return;
        this.dialogs.open(HomeResidentsDialogComponent, { backdropClass: 'cdk-overlay-transparent-backdrop' });
    }

    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
