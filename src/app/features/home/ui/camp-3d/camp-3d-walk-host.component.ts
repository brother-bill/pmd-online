import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, effect, inject, untracked } from '@angular/core';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { acceptsTypedText } from '../../../../shared/lib/input/typed-text';
import { activeGamepad, padButtonPressed } from '../../../../shared/lib/input/gamepad-poll';
import { firstRowControl, padRoutesHeld, stepRowControl } from '../../lib/camp-hud-focus';

import { GraphicsSettingsService } from '../../../../core/services/graphics/graphics-settings.service';
import { ModelPrefetchService } from '../../../../core/services/graphics/model-prefetch.service';
import { Camp3dWalkService } from '../../services/camp-3d-walk.service';
import { HomeEditorStore } from '../../services/home-editor.store';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { Camp3dViewComponent } from '../../view-3d/camp/camp-3d-view.component';
import { INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { camp3dPrefetchModelIds } from '../../lib/camp-model-ids';
import { HudDockItemDirective } from '../../../../shared/components/overlays/hud-dock/hud-dock-item.directive';
import { View3dToggleComponent } from '../view-3d-hint/view-3d-toggle.component';
import { View3dChunkFailedComponent } from '../view-3d-hint/view-3d-chunk-failed.component';
import { View3dFallbackNoticeComponent } from '../view-3d-hint/view-3d-fallback-notice.component';

/**
 * The camp's 3D view, in place below the HUD (ticket #3303, B3D-10) —
 * `Home3dWalkHostComponent`'s shape for the outdoor plot, with no modal
 * gate and no pad claim. `phaser-game.component.html` mounts it while the
 * camp is offered in 3D, shown in 3D, or interrupted.
 *
 * - **In 3D** (`isOpen`): the view, behind this file's ONE @defer (three.js
 *   stays out of the main chunk, `camp-3d-chunk.spec.ts`).
 * - **On the way in** (`coming`): nothing is drawn, and the view's code is
 *   fetched while the 2D camp loads.
 * - **In 2D** on a pilot camp (`offered`), which is only after 3D failed:
 *   the dock's "3D view". J / L3 are the plot scene's, the same way.
 * - **2D-only** (`interrupted`, owner 2026-12-21): the one notice
 *   (`View3dFallbackNoticeComponent`) that the camp is the simple default
 *   one, not decoratable, with "Report a bug". Up once per visit where the
 *   device cannot draw 3D, and once per failure: every failure falls back
 *   by itself (owner 2026-11-19): a chunk that does not download (`@error`),
 *   a view that loses its context or cannot build (`lostContext`), or one
 *   that never says it is ready (`Camp3dWalkService.viewReady`, the mount
 *   deadline) is `Camp3dWalkService.fail`, and then "Try 3D again" is there
 *   too. Dismissing stores nothing (doc 56 §4).
 *
 * While the 2D camp offers 3D, the camp's models are fetched ahead at the
 * video preset's tier (`ModelPrefetchService`, #3531), so the switch finds
 * them here; with every slot a placeholder that asks for nothing.
 *
 * The view itself reports its mount to `Camp3dWalkService.attach`, so
 * `leavePlot` waits for the renderer, not for this host.
 *
 * **The row's keyboard and pad path** (ticket 5258). Tab is the browser's
 * everywhere in the game (owner 2026-12-01: the town menu is Esc / START),
 * so Tab and Shift+Tab reach the row's buttons as they reach any control.
 * The straight way there, for the keyboard and the only one for a pad, is
 * `CAMP_HUD_FOCUS`: F6 (the browser's "next pane" key, as on a dungeon
 * floor) or the right stick pushed up, toward the row. It focuses the row's
 * first button and holds the walk (`Camp3dWalkService.hudFocus`: the walker
 * stands still and the town menu stays shut) while the row takes the input
 * through a self-driven `DialogService.claimInput`: the d-pad and the arrows
 * walk its buttons (this host, wrapping at the ends), A presses the focused
 * one, the strip slides each into view, and the ring is the library's. B, Escape or the same key again hands focus back to where it
 * was; Decorate's own key or button does too, and then opens Decorate. Focus leaving the row any other way (Tab out, a click on the game,
 * Decorate's editor) ends the mode too, and so does the view going away.
 * Off touch the dock says so, "[F6] On-screen buttons" or "[R↑] …" by the
 * device last used, and a press of it does the same.
 */
/** The row's arrow keys: back or on along its buttons. */
const ROW_ARROWS: Readonly<Record<string, 1 | -1>> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };

/** The pad buttons the row reads while it holds focus. */
const PAD_ROW_BUTTONS: readonly number[] = [
    LibGamepadButton.DPAD_LEFT, LibGamepadButton.DPAD_RIGHT, LibGamepadButton.DPAD_UP, LibGamepadButton.DPAD_DOWN,
    LibGamepadButton.A, LibGamepadButton.B,
];

@Component({
    selector: 'app-camp-3d-walk-host',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [HudDockItemDirective, Camp3dViewComponent, View3dToggleComponent, View3dChunkFailedComponent,
        View3dFallbackNoticeComponent],
    host: {
        '(document:keydown)': 'onKeydown($event)',
        '(document:focusin)': 'onFocusIn($event)',
    },
    template: `
        @if (walk.isOpen() || walk.coming()) {
            @defer (when walk.isOpen(); prefetch when walk.coming()) {
                @if (walk.isOpen()) {
                    <app-camp-3d-view (ready)="mounted()" (decorating)="leaveFocus(true)" (lostContext)="walk.contextLost()" />
                }
            } @loading {
                <p class="status" role="status">{{ t('story.home.view3d.camp.loading') }}</p>
            } @error {
                <app-view-3d-chunk-failed (failed)="walk.fail('chunk')" />
            }
            <!-- Slot 11: the way to the row's buttons, named with its key or
                 pad route (F6 / R-up). Not on touch, where a finger taps
                 the row itself. -->
            @if (walk.isOpen() && focusPromptShown()) {
                <ng-template appHudDockItem [dockOrder]="11">
                    <app-view-3d-toggle [name]="t('story.home.view3d.camp.hud-focus')" [prompt]="focusPrompt()"
                        [shortcut]="focusShortcut()" (toggled)="stepFocus()" />
                </ng-template>
            }
        } @else if (walk.offered()) {
            <!-- The way out of 2D, which is only where a failed 3D view left the player. -->
            <ng-template appHudDockItem [dockOrder]="10">
                <app-view-3d-toggle [name]="t('story.home.view3d.to-3d')" [prompt]="to3dPrompt()"
                    [shortcut]="viewShortcut()" (toggled)="walk.to3d()" />
            </ng-template>
        }
        @if (walk.interrupted()) {
            <app-view-3d-fallback-notice surface="camp" [retry]="walk.offered()" (retried)="walk.to3d()" (dismissed)="walk.dismissInterruption()" />
        }
    `,
    styles: [`
        /* Mounted in #game-container, outside every dialog pane and the full
           view, so no ancestor sets a text colour: without this the status
           and alert inherit the browser's black over the stage. The host
           lets every pointer through to the 2D camp underneath unless it
           draws something there. */
        :host { position: absolute; inset: 0; display: flex; pointer-events: none; color: #fff; }
        app-camp-3d-view { flex: 1; pointer-events: auto; }
        /* The host's own text magnifies the chat widget's way
           (ui-scale.config.ts, the canvas siblings): one font size off
           --ui-magnification on each block, em for the rest. On the blocks
           rather than the host, so the view, which magnifies its own, is
           not pulled up twice. */
        .status { font-size: max(12px, calc(12px * var(--ui-magnification, 3))); line-height: 1.35; margin: auto; }
    `],
})
export class Camp3dWalkHostComponent {
    protected readonly walk = inject(Camp3dWalkService);
    private readonly editor = inject(HomeEditorStore);
    private readonly input = inject(InputDeviceService);
    private readonly bindings = inject(InputBindingsService);
    private readonly trans = inject(TranslationService);
    private readonly graphics = inject(GraphicsSettingsService);
    private readonly prefetch = inject(ModelPrefetchService);
    private readonly dialogs = inject(DialogService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly document = inject(DOCUMENT);
    /** The focus mode's claim on the pad and the arrows; null outside the mode. */
    private releaseFocus: (() => void) | null = null;
    /** The row the mode holds. */
    private focusRow: HTMLElement | null = null;
    /** Where focus was before the mode, to hand it back. */
    private returnFocus: HTMLElement | null = null;
    /** The pad route was held a frame ago (edge detection). */
    private padWasDown = false;
    /** The row's pad buttons held a frame ago (edge detection). */
    private padHeld: readonly number[] = [];

    constructor() {
        // The pad's way in: polled each frame while the camp is walked in
        // 3D, as the gameplay input world is (`gamepad-poll.ts`), since a
        // stick flick is no button LibGamepadService would hear.
        effect(onCleanup => {
            if (!this.walk.isOpen()) {
                untracked(() => this.leaveFocus(false));
                return;
            }
            const view = this.document.defaultView;
            if (!view) return;
            let frame = 0;
            const tick = () => {
                const pad = activeGamepad();
                const down = padRoutesHeld(pad, this.bindings.buttonsFor(INPUT_ACTIONS.CAMP_HUD_FOCUS), this.padWasDown);
                if (down && !this.padWasDown && (this.releaseFocus || !this.dialogs.hasOpenDialogs())) this.stepFocus();
                this.padWasDown = down;
                this.readRowPad(pad);
                frame = view.requestAnimationFrame(tick);
            };
            frame = view.requestAnimationFrame(tick);
            onCleanup(() => view.cancelAnimationFrame(frame));
        });
        // The camp's HUD, chat and story box wear the home's near-black while it is up (styles.scss).
        const page = this.document.documentElement;
        page.setAttribute('data-pmd-place', '');
        inject(DestroyRef).onDestroy(() => {
            page.removeAttribute('data-pmd-place');
            this.leaveFocus(false);
        });
        effect(() => {
            if (!this.walk.offered() || this.walk.isOpen()) return;
            const tier = this.graphics.settings().modelTier;
            untracked(() => {
                const facts = this.walk.plotFacts();
                if (facts) void this.prefetch.prefetch(camp3dPrefetchModelIds(facts), tier);
            });
        });
    }

    /** The view built the camp and took its input: the mount deadline is met. */
    protected mounted(): void {
        this.walk.viewReady();
    }

    /** "[J] 3D view" (or "[L3] …" on a pad, the bare words on touch): the action's own binding. */
    protected readonly to3dPrompt = computed(() =>
        this.input.boundPrompt(this.t('story.home.view3d.to-3d'), INPUT_ACTIONS.HOME_VIEW_3D),
    );
    protected readonly viewShortcut = computed(() => {
        this.bindings.bindings();
        const key = this.bindings.keysFor(INPUT_ACTIONS.HOME_VIEW_3D)[0];
        return key ? key.toUpperCase() : null;
    });

    /** Off touch, while the camp is walked in 3D: the dock names the way to the row. */
    protected readonly focusPromptShown = computed(() => this.walk.isOpen() && this.input.device() !== 'touch');
    /** "[F6] On-screen buttons" (or "[R↑] …" on a pad): the action's own binding. */
    protected readonly focusPrompt = computed(() =>
        this.input.boundPrompt(this.t('story.home.view3d.camp.hud-focus'), INPUT_ACTIONS.CAMP_HUD_FOCUS),
    );
    protected readonly focusShortcut = computed(() => {
        this.bindings.bindings();
        return this.bindings.keysFor(INPUT_ACTIONS.CAMP_HUD_FOCUS)[0] ?? null;
    });

    /** F6 (or its remap) while walking in 3D: into the row, or back out of it; Escape leaves it. */
    onKeydown(event: KeyboardEvent): void {
        if (!this.walk.isOpen() || event.defaultPrevented) return;
        if (this.releaseFocus && event.key === 'Escape') {
            event.preventDefault();
            this.leaveFocus(true);
            return;
        }
        if (this.releaseFocus && this.bindings.actionFor(event, [INPUT_ACTIONS.HOME_EDITOR]) === INPUT_ACTIONS.HOME_EDITOR) {
            event.preventDefault();
            if (!event.repeat) this.decorate();
            return;
        }
        // The row's own walk: the arrows step its buttons, wrapping, as the
        // d-pad does (`readRowPad`). Enter and Space are the button's own.
        const step = this.releaseFocus ? ROW_ARROWS[event.key] : undefined;
        if (step) {
            event.preventDefault();
            this.stepRow(step);
            return;
        }
        if (this.bindings.actionFor(event, [INPUT_ACTIONS.CAMP_HUD_FOCUS]) !== INPUT_ACTIONS.CAMP_HUD_FOCUS) return;
        if (event.target instanceof Element && acceptsTypedText(event.target)) return;
        if (!this.releaseFocus && this.dialogs.hasOpenDialogs()) return;
        event.preventDefault();
        if (!event.repeat) this.stepFocus();
    }

    /** Focus landing anywhere outside the row ends the mode, without pulling it back. */
    onFocusIn(event: FocusEvent): void {
        if (!this.releaseFocus) return;
        if (event.target instanceof Node && this.focusRow?.contains(event.target)) return;
        this.leaveFocus(false);
    }

    /** Into the row's first button, or out of the mode when it is on. Public for specs and the dock's button. */
    stepFocus(): void {
        if (this.releaseFocus) {
            this.leaveFocus(true);
            return;
        }
        const row = this.host.nativeElement.querySelector<HTMLElement>('app-view-3d-camera-tools');
        const first = firstRowControl(row);
        if (!row || !first) return;
        const active = this.document.activeElement;
        this.returnFocus = active instanceof HTMLElement && active !== this.document.body ? active : null;
        this.focusRow = row;
        // Self-driven: the row reads its own arrows, d-pad, A and B (below),
        // so the dialog bridges stand down while still scoping the pane.
        this.releaseFocus = this.dialogs.claimInput({ element: row, cancel: () => this.leaveFocus(true), selfDriven: true });
        this.padHeld = this.rowButtons().filter(button => padButtonPressed(activeGamepad(), button));
        this.walk.setHudFocus(true);
        first.focus();
    }

    /** Decorate, asked for from inside the mode: its claim would refuse the press, so it ends first. */
    private decorate(): void {
        this.leaveFocus(true);
        this.editor.pressDecorate();
    }

    /** Focus to the row's next (1) or previous (-1) button, wrapping. */
    private stepRow(direction: 1 | -1): void {
        const next = stepRowControl(this.focusRow, this.document.activeElement, direction);
        next?.focus();
    }

    private rowButtons(): readonly number[] {
        return [...PAD_ROW_BUTTONS, ...this.bindings.buttonsFor(INPUT_ACTIONS.HOME_EDITOR)];
    }

    /** The pad's half of the row's walk, once a frame: the d-pad steps, A presses, B hands focus back. */
    private readRowPad(pad: Gamepad | null): void {
        const held = this.rowButtons().filter(button => padButtonPressed(pad, button));
        const fresh = held.filter(button => !this.padHeld.includes(button));
        this.padHeld = held;
        if (!this.releaseFocus || this.dialogs.hasOpenDialogs()) return;
        const decorate = this.bindings.buttonsFor(INPUT_ACTIONS.HOME_EDITOR);
        for (const button of fresh) {
            if (!PAD_ROW_BUTTONS.includes(button)) {
                if (decorate.includes(button)) this.decorate();
                return;
            }
            if (button === LibGamepadButton.B) {
                this.leaveFocus(true);
                return;
            }
            if (button === LibGamepadButton.A) {
                const active = this.document.activeElement;
                if (active instanceof HTMLElement && this.focusRow?.contains(active)) active.click();
                continue;
            }
            this.stepRow(button === LibGamepadButton.DPAD_LEFT || button === LibGamepadButton.DPAD_UP ? -1 : 1);
        }
    }

    /** Is the mode on? For specs. */
    focusHeld(): boolean {
        return this.releaseFocus !== null;
    }

    /** End the mode; `restore` puts focus back where it was before it. */
    protected leaveFocus(restore: boolean): void {
        const release = this.releaseFocus;
        if (!release) return;
        this.releaseFocus = null;
        release();
        this.walk.setHudFocus(false);
        const row = this.focusRow;
        const back = this.returnFocus;
        this.focusRow = null;
        this.returnFocus = null;
        if (!restore) return;
        const active = this.document.activeElement;
        if (back?.isConnected) back.focus();
        else if (active instanceof HTMLElement && row?.contains(active)) active.blur();
    }

    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
