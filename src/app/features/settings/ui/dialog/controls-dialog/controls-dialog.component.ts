import { ChangeDetectionStrategy, Component, DestroyRef, afterNextRender, inject, signal, viewChild } from '@angular/core';
import type { ElementRef } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGameButtonDirective, LibGamepadButton, LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { InputBindingsService } from '../../../../../core/services/input/input-bindings.service';
import { InputDeviceService, TOUCH_DECK_FAMILY, padGlyph } from '../../../../../core/services/input/input-device.service';
import { Home3dOverlayService } from '../../../../home/services/home-3d-overlay.service';
import {
    CAMP_3D_CAMERA_ACTIONS,
    DEFAULT_INPUT_BINDINGS,
    HELD_ACTIONS,
    HOME_3D_CAMERA_ACTIONS,
    INPUT_ACTION_GROUPS,
    INPUT_ACTIONS,
    eventToken,
    findBindingConflict,
    floorPadClash,
    heldKeyToken,
} from '../../../../../shared/config/input-bindings.config';
import type {
    FloorPadUse,
    InputAction,
    InputActionGroup,
    InputActionGroupId,
    InputRoute,
} from '../../../../../shared/config/input-bindings.config';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { CAMP_3D_TERRAINS } from '../../../../../shared/config/camp-3d-pilot.config';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import {
    ACTION_LABEL_KEYS,
    BINDABLE_PAD_BUTTONS,
    FLOOR_USE_KEYS,
    GROUP_INTRO_KEYS,
    GROUP_LABEL_KEYS,
    TOUCH_INTRO_KEYS,
    keyName,
    keyRouteNames,
    padButtonName,
    padRouteNames,
} from '../../../../../shared/lib/controls-labels/controls-labels';
import { CONTROLS_DIALOG } from '../../../../../core/dialogs/controls.dialog';
import { injectDialogData, provideDialog } from '../../../../../core/services/dialog/dialog-key';
import type { Provider } from '@angular/core';

/** The pad action this dialog listens on while it is waiting for a press. */
const CAPTURE_ACTION = 'controlsCapture';

/** Keys that are only ever half of a press — wait for the key they modify. */
const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock']);

/**
 * The one modifier a HELD action may be bound to on its own. Ctrl, Alt and
 * Meta are not: held under a walk they turn WASD and the arrows into the
 * browser's own shortcuts (Ctrl+W closes the tab, Alt+Left goes back), and
 * neither those nor the OS's can be cancelled from a page.
 */
const HOLDABLE_MODIFIER = 'Shift';

/** Keys that are not a key at all yet (a dead key, an IME mid-composition). */
const NOT_A_KEY = new Set(['Dead', 'Unidentified', 'Process']);


interface ControlsSection {
    readonly id: InputActionGroupId;
    /** The group's actions that no earlier section already listed. */
    readonly actions: readonly InputAction[];
    /** The ones it shares with an earlier section, named in a note instead. */
    readonly shared: readonly InputAction[];
    /** The ones a later section lists (`InputActionGroup.listedBelow`), named in a note. */
    readonly below: readonly InputAction[];
}

/**
 * Hub menu → Controls: the player's remap screen for `InputBindingsService`
 * (doc 22 §9 — the store existed, and only `__pmdTestApi.remapInput` could
 * reach it).
 *
 * Every action in `ALL_INPUT_ACTIONS`, grouped by the surface it is live on
 * (`INPUT_ACTION_GROUPS`), each row saying its keys and pad buttons in words.
 * "Change" puts the row into CAPTURE: the next key or pad button pressed
 * becomes that action's key or button (replacing the old ones on that side
 * only). Escape or B cancels, and so does the row's button, which reads
 * "Cancel" meanwhile — that is how a mouse or a finger gets out. A route
 * another action on the same surface already answers to is refused, by name,
 * and the capture stays open for another try.
 *
 * ## How a capture gets the press before anything else does
 *
 * **Keyboard.** A capture-phase listener on WINDOW, the first stop of every
 * key event's dispatch. `DialogService` listens on document (capture) and
 * would turn an arrow into a focus move; CDK's overlay dispatcher would close
 * the dialog on Escape; Phaser's `KeyboardManager` listens on window in the
 * bubble phase and cancels the keys it captures. So while — and only while —
 * a capture is open, the keydown stops here: `preventDefault` so a focused
 * button is not activated by the Enter or Space being bound, and
 * `stopPropagation` so nothing downstream acts on it. The KEYUP is left to
 * propagate, so Phaser's `Key.isDown` can never stick (the reason
 * `scope-phaser-keyboard.ts` scopes only the default action). Nothing about
 * Phaser's capture list changes. Tab is never taken: it cancels the capture
 * and moves focus as usual, so the capture is not a keyboard trap.
 *
 * **Pad.** A pad button carries no target, so it goes to every subscriber —
 * and `DialogService` would click the focused "Change" on A and close the
 * dialog on B. The capture therefore claims the pad (`claimInput`) for a
 * panel with no controls in it (the status line): the d-pad has nowhere to
 * walk, A has nothing to click, and B calls this dialog's cancel instead of
 * closing it. The claim is held until the button that ended the capture is
 * RELEASED, because the lib auto-repeats a held button and a repeat of B
 * after the claim went would close the dialog after all.
 */
@Component({
    selector: 'app-controls-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.controls.title')">
            <h2 class="title" pmdDialogHeader>{{ t('story.controls.title') }}</h2>
            <p class="hint">{{ t('story.controls.hint') }}</p>

            @for (section of sections; track section.id) {
                <section
                    class="group"
                    [attr.data-group]="section.id"
                    [attr.aria-labelledby]="'controls-group-' + section.id">
                    <h3 class="group-title" [id]="'controls-group-' + section.id">
                        {{ t(groupLabelKeys[section.id]) }}
                    </h3>
                    @for (key of groupIntroKeys[section.id] ?? []; track key) {
                        <p class="hint">{{ introText(key) }}</p>
                    }
                    @if (section.shared.length > 0) {
                        <p class="hint">{{ sharedNote(section) }}</p>
                    }
                    @if (section.below.length > 0) {
                        <p class="hint">{{ belowNote(section) }}</p>
                    }
                    <ul class="bindings">
                        @for (action of section.actions; track action) {
                            <li class="binding" [class.capturing]="capturing() === action">
                                <div class="binding-text">
                                    <span class="action-name">{{ actionName(action) }}</span>
                                    <span class="routes" [id]="routesId(action)">
                                        @if (capturing() === action) {
                                            {{ t('story.controls.capture.waiting') }}
                                        } @else {
                                            <span class="route">{{ t('story.controls.keyboard', { keys: keysText(action) }) }}</span>
                                            <span class="route">{{ t('story.controls.controller', { buttons: buttonsText(action) }) }}</span>
                                            @if (action === restAction) {
                                                <!-- The touch deck's chord is fixed, so it is said, not set. -->
                                                <span class="route">{{ t('story.controls.touchRest', deckGlyphs()) }}</span>
                                            }
                                        }
                                    </span>
                                    @if (floorClashNote(action); as note) {
                                        <span class="floor-clash" [id]="clashId(action)">{{ note }}</span>
                                    }
                                </div>
                                <div class="binding-actions">
                                    <button
                                        type="button"
                                        libGameBtn variant="secondary"
                                        [id]="changeId(action)"
                                        [attr.aria-label]="changeLabel(action)"
                                        [attr.aria-describedby]="describedBy(action)"
                                        (click)="toggleCapture(action)">
                                        {{
                                            capturing() === action
                                                ? t('story.controls.cancel')
                                                : t('story.controls.change')
                                        }}
                                    </button>
                                    <button
                                        type="button"
                                        libGameBtn variant="secondary"
                                        [attr.aria-label]="t('story.controls.resetOneLabel', { action: actionName(action) })"
                                        [disabled]="isDefault(action)"
                                        (click)="resetOne(action)">
                                        {{ t('story.controls.reset') }}
                                    </button>
                                </div>
                            </li>
                        }
                    </ul>
                </section>
            }

            <div class="footer" pmdDialogFooter>
                <!-- The capture prompt, the refusal and the confirmation all
                     land here, so a screen reader hears each of them. It is
                     also the panel the capture claims the pad for: it holds
                     no control, so the d-pad and A have nothing to act on. -->
                <p #status class="notice" role="status" aria-live="polite">{{ notice() }}</p>
                <div class="actions">
                    <button
                        type="button"
                        libGameBtn variant="secondary"
                        [disabled]="!bindings.customized()"
                        (click)="resetAll()">
                        {{ t('story.controls.resetAll.button') }}
                    </button>
                </div>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 520px;
            }

            h2.title {
                margin: 0;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .hint {
                margin: 0 0 10px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                opacity: 0.85;
            }

            .group {
                margin-top: 8px;
                padding-top: 10px;
                border-top: 1px solid rgba(255, 255, 255, 0.2);
            }

            .group-title {
                margin: 0 0 6px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.2;
                color: var(--pmd-gold-bright);
            }

            .bindings {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .binding {
                display: grid;
                grid-template-columns: 1fr auto;
                align-items: center;
                gap: 10px;
                padding: 4px 6px;
                border: 1px solid transparent;
                border-radius: 4px;
            }

            .binding.capturing {
                border-color: var(--pmd-gold);
            }

            .binding-text {
                display: flex;
                flex-direction: column;
                gap: 2px;
                min-width: 0;
            }

            .action-name {
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            .routes {
                display: flex;
                flex-wrap: wrap;
                column-gap: 12px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                opacity: 0.85;
            }

            .floor-clash {
                display: block;
                margin-top: 2px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                color: var(--pmd-warn);
            }

            .binding.capturing .routes {
                color: var(--pmd-gold-bright);
                opacity: 1;
            }

            .binding-actions {
                display: flex;
                gap: 6px;
            }

            .footer {
                display: flex;
                flex-direction: column;
                gap: 8px;
            }

            .notice {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }

            .notice:empty {
                display: none;
            }

            .actions {
                display: flex;
                justify-content: flex-end;
                gap: 8px;
            }
        `,
    ],
})
export class ControlsDialogComponent {
    static readonly dialogKey = CONTROLS_DIALOG;

    protected readonly bindings = inject(InputBindingsService);
    private readonly dialogService = inject(DialogService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly trans = inject(TranslationService);
    /** Whose printing a pad route is named in: the pad in hand (`padFamily`). */
    private readonly inputDevice = inject(InputDeviceService);
    private readonly document = inject(DOCUMENT);

    protected readonly restAction = INPUT_ACTIONS.DUNGEON_REST;
    protected readonly groupLabelKeys = GROUP_LABEL_KEYS;
    protected readonly groupIntroKeys = GROUP_INTRO_KEYS;
    private readonly data = injectDialogData(CONTROLS_DIALOG);

    private readonly home3d = inject(Home3dOverlayService);

    /**
     * An action whose feature is switched off is not listed: a row for a
     * control that does nothing anywhere is a puzzle, not a setting, and so
     * is a key refused for its sake. Today that is only the home's 3D view
     * key and its camera, the camp's camera and the way to the
     * notice a failed 3D view leaves
     * (`BALANCE.home3dEnabled`, and a camp in `CAMP_3D_TERRAINS`), and the
     * lake's Cheer (`BALANCE.sharedPier`).
     */
    private readonly offered = (action: InputAction): boolean => {
        if (action === INPUT_ACTIONS.FISHING_CHEER) return BALANCE.sharedPier;
        if ((CAMP_3D_CAMERA_ACTIONS.includes(action) && !HOME_3D_CAMERA_ACTIONS.includes(action))
            || action === INPUT_ACTIONS.CAMP_HUD_FOCUS) {
            return this.home3d.enabled() && CAMP_3D_TERRAINS.length > 0;
        }
        return (action !== INPUT_ACTIONS.HOME_VIEW_3D && !HOME_3D_CAMERA_ACTIONS.includes(action)) || this.home3d.enabled();
    };

    protected readonly sections: readonly ControlsSection[] = INPUT_ACTION_GROUPS.map(
        (group, index) => {
            const earlier = INPUT_ACTION_GROUPS.slice(0, index);
            const listsHere = (g: InputActionGroup, action: InputAction) =>
                g.actions.includes(action) && !(g.listedBelow ?? []).includes(action);
            const listed = (action: InputAction) => earlier.some(g => listsHere(g, action));
            const below = (action: InputAction) => (group.listedBelow ?? []).includes(action);
            return {
                id: group.id,
                actions: group.actions.filter(action => this.offered(action) && !listed(action) && !below(action)),
                shared: group.actions.filter(action => this.offered(action) && listed(action) && !below(action)),
                below: group.actions.filter(action => this.offered(action) && below(action)),
            };
        },
    ).filter(section => section.actions.length > 0);

    /** The action waiting for a press, or null. */
    protected readonly capturing = signal<InputAction | null>(null);
    /** The status line: the capture prompt, a refusal, or what just changed. */
    protected readonly notice = signal('');

    private readonly statusLine = viewChild.required<ElementRef<HTMLElement>>('status');

    /** Releases the pad claim and the capture action; null while not held. */
    private releasePad: (() => void) | null = null;
    /** The pad button whose release ends the claim (see the class docblock). */
    private releaseOnUp: number | null = null;
    /** The key whose keyup must not activate the focused button. */
    private swallowKeyup: string | null = null;

    constructor() {
        const win = this.document.defaultView;
        win?.addEventListener('keydown', this.onKeydown, true);
        win?.addEventListener('keyup', this.onKeyup, true);
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed())
            .subscribe(event => {
                if (event.action !== CAPTURE_ACTION) return;
                if (event.type === 'up') {
                    if (event.button === this.releaseOnUp) this.dropPad();
                    return;
                }
                const action = this.capturing();
                if (!action) return;
                // B is the claim's cancel, and DialogService has already
                // called it by the time this arrives — this is the belt.
                if (event.button === LibGamepadButton.B) {
                    this.cancelCapture(event.button);
                    return;
                }
                this.commit(action, { button: event.button }, event.button);
            });
        const section = this.data?.section;
        if (section) afterNextRender(() => this.openAt(section));
        inject(DestroyRef).onDestroy(() => {
            win?.removeEventListener('keydown', this.onKeydown, true);
            win?.removeEventListener('keyup', this.onKeyup, true);
            this.dropPad();
        });
    }

    /**
     * Scroll a section to the top of the panel and put focus on its first
     * Change, so a keyboard or pad press lands in it and a screen reader
     * hears the section's name on the way in. A section that is not listed
     * (its feature is off) leaves the dialog at the top, on its first row.
     */
    private openAt(section: InputActionGroupId): void {
        const root = this.statusLine().nativeElement.closest('app-controls-dialog') ?? this.document;
        const group = root.querySelector<HTMLElement>(`section[data-group="${section}"]`);
        group?.scrollIntoView?.({ block: 'start' });
        const first = (group ?? root).querySelector<HTMLButtonElement>('.binding-actions button');
        first?.focus({ preventScroll: group !== null });
    }

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    /**
     * A line above a section's rows. On touch, Wait's line names the touch
     * deck's two buttons: Sprint's as bound (the deck plays as a pad), and
     * Ⓐ, the floor's fixed attack.
     */
    protected introText(key: string): string {
        const touchKey = this.inputDevice.isTouch() ? TOUCH_INTRO_KEYS[key] : undefined;
        if (!touchKey) return this.t(key);
        return this.t(touchKey, this.deckGlyphs());
    }

    /** The touch deck's two buttons a rest is made of, as the deck prints them. */
    protected deckGlyphs(): { sprint: string; attack: string } {
        const sprint = this.bindings.buttonsFor(INPUT_ACTIONS.SPRINT)[0] ?? LibGamepadButton.B;
        return {
            sprint: padGlyph(sprint, TOUCH_DECK_FAMILY),
            attack: padGlyph(LibGamepadButton.A, TOUCH_DECK_FAMILY),
        };
    }

    protected actionName(action: InputAction): string {
        return this.t(ACTION_LABEL_KEYS[action]);
    }

    protected keysText(action: InputAction): string {
        const names = keyRouteNames(this.bindings.bindings(), action, this.t.bind(this));
        return names.length === 0 ? this.t('story.controls.none') : names.join(', ');
    }

    protected buttonsText(action: InputAction): string {
        const names = padRouteNames(this.bindings.bindings(), action, this.t.bind(this), this.inputDevice.padFamily());
        return names.length === 0 ? this.t('story.controls.none') : names.join(', ');
    }

    /** "RT opens the quick-item wheel on a dungeon floor.", in the pad in hand's printing. */
    private floorUseText(use: FloorPadUse, route: InputRoute): string {
        return this.t(FLOOR_USE_KEYS[use], { button: this.routeName(route) });
    }

    /** One key or pad button in words, the button in the pad in hand's printing. */
    private routeName(route: InputRoute): string {
        return 'key' in route
            ? keyName(route.key, this.t.bind(this))
            : padButtonName(route.button, this.t.bind(this), this.inputDevice.padFamily());
    }

    /**
     * The refusal, on the row of a binding saved before the floor's own
     * buttons were refused (#6105): kept, but it gives way on a floor, and
     * the row says so. Empty for every other row.
     */
    protected floorClashNote(action: InputAction): string {
        const clash = floorPadClash(this.bindings.bindings(), action);
        if (!clash) return '';
        return this.t('story.controls.floorClash', { reason: this.floorUseText(clash.use, clash) });
    }

    protected sharedNote(section: ControlsSection): string {
        return this.t('story.controls.sharedNote', {
            actions: section.shared.map(action => this.actionName(action)).join(', '),
        });
    }

    /** The note for actions live here whose rows a later section lists. */
    protected belowNote(section: ControlsSection): string {
        return this.t('story.controls.sharedNoteBelow', {
            actions: section.below.map(action => this.actionName(action)).join(', '),
        });
    }

    protected isDefault(action: InputAction): boolean {
        const mine = this.bindings.bindings()[action];
        const stock = DEFAULT_INPUT_BINDINGS[action];
        return (
            mine.keys.join('|') === stock.keys.join('|') &&
            mine.buttons.join('|') === stock.buttons.join('|')
        );
    }

    protected routesId(action: InputAction): string {
        return `controls-routes-${action.replace(/[^a-z0-9]/gi, '-')}`;
    }

    protected clashId(action: InputAction): string {
        return `controls-clash-${action.replace(/[^a-z0-9]/gi, '-')}`;
    }

    /** The row's routes, and its floor refusal when it has one. */
    protected describedBy(action: InputAction): string {
        return this.floorClashNote(action) ? `${this.routesId(action)} ${this.clashId(action)}` : this.routesId(action);
    }

    protected changeId(action: InputAction): string {
        return `controls-change-${action.replace(/[^a-z0-9]/gi, '-')}`;
    }

    protected changeLabel(action: InputAction): string {
        return this.capturing() === action
            ? this.t('story.controls.cancelLabel', { action: this.actionName(action) })
            : this.t('story.controls.changeLabel', { action: this.actionName(action) });
    }

    /** A row's "Change" — or, while that row is capturing, its "Cancel". */
    protected toggleCapture(action: InputAction): void {
        if (this.capturing() === action) {
            this.cancelCapture();
            return;
        }
        this.capturing.set(action);
        this.notice.set(this.t('story.controls.capture.prompt', { action: this.actionName(action) }));
        this.holdPad();
    }

    protected resetOne(action: InputAction): void {
        this.cancelCapture(undefined, false);
        this.bindings.reset(action);
        this.notice.set(this.t('story.controls.resetOneDone', { action: this.actionName(action) }));
        // The Reset button just disabled itself under the focus; hand focus to
        // its row's Change rather than dropping it on the body.
        this.document.getElementById(this.changeId(action))?.focus();
    }

    protected async resetAll(): Promise<void> {
        this.cancelCapture(undefined, false);
        const confirmed = await this.dialogService.confirm({
            title: this.t('story.controls.resetAll.title'),
            body: this.t('story.controls.resetAll.body'),
            confirmLabel: this.t('story.controls.resetAll.confirm'),
            cancelLabel: this.t('story.controls.resetAll.cancel'),
            defaultTo: 'cancel',
        });
        if (!confirmed) return;
        this.bindings.reset();
        this.notice.set(this.t('story.controls.resetAll.done'));
        // Reset all just disabled itself under the focus; hand focus to the
        // first row's Change rather than dropping it on the body.
        const root = this.statusLine().nativeElement.closest('app-controls-dialog') ?? this.document;
        root.querySelector<HTMLButtonElement>('.binding-actions button')?.focus();
    }

    /**
     * Save a captured route, unless another action on the same surface
     * already answers to it. A refusal keeps the capture open, so the next
     * press is the next try.
     */
    private commit(action: InputAction, route: InputRoute, button?: number): void {
        const routeName = this.routeName(route);
        const conflict = findBindingConflict(this.bindings.bindings(), action, route, this.offered);
        if (conflict && 'floor' in conflict) {
            this.notice.set(
                this.t('story.controls.refusedFloor', { reason: this.floorUseText(conflict.floor, conflict) }),
            );
            return;
        }
        if (conflict) {
            this.notice.set(
                this.t('story.controls.refused', {
                    route: routeName,
                    other: this.actionName(conflict.action),
                    group: this.t(GROUP_LABEL_KEYS[conflict.group]),
                }),
            );
            return;
        }
        this.bindings.setBinding(
            action,
            'key' in route ? { keys: [route.key] } : { buttons: [route.button] },
        );
        this.notice.set(
            this.t('story.controls.saved', { action: this.actionName(action), route: routeName }),
        );
        this.endCapture(button);
    }

    /**
     * Leave capture without saving. `announce` is false when the caller is
     * about to say something else anyway (a reset).
     */
    private cancelCapture(button?: number, announce = true): void {
        const action = this.capturing();
        if (!action) return;
        if (announce) {
            this.notice.set(
                this.t('story.controls.capture.cancelled', { action: this.actionName(action) }),
            );
        }
        this.endCapture(button);
    }

    /** `button`: the pad press that ended it — its release drops the claim. */
    private endCapture(button?: number): void {
        this.capturing.set(null);
        if (button === undefined) this.dropPad();
        else this.releaseOnUp = button;
    }

    private holdPad(): void {
        this.releaseOnUp = null;
        if (this.releasePad) return;
        this.gamepad.registerAction(CAPTURE_ACTION, {
            gamepad: { buttons: [...BINDABLE_PAD_BUTTONS] },
        });
        const releaseClaim = this.dialogService.claimInput({
            element: this.statusLine().nativeElement,
            cancel: () => this.cancelCapture(LibGamepadButton.B),
        });
        this.releasePad = () => {
            releaseClaim();
            this.gamepad.unregisterAction(CAPTURE_ACTION);
        };
    }

    private dropPad(): void {
        this.releaseOnUp = null;
        this.releasePad?.();
        this.releasePad = null;
    }

    private readonly onKeydown = (event: KeyboardEvent): void => {
        const action = this.capturing();
        if (!action) return;
        // Tab keeps moving focus — the capture must not be a keyboard trap.
        if (event.key === 'Tab') {
            this.cancelCapture();
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat || event.isComposing) return;
        const held = HELD_ACTIONS.includes(action);
        if (held && event.key === HOLDABLE_MODIFIER) {
            // A held action is one key held, so Shift alone IS the press.
            this.swallowKeyup = event.key.toLowerCase();
            this.commit(action, { key: heldKeyToken(event) });
            return;
        }
        if (held && MODIFIER_KEYS.has(event.key) && event.key !== 'CapsLock') {
            this.notice.set(this.t('story.controls.unbindable', { route: event.key }));
            return;
        }
        if (MODIFIER_KEYS.has(event.key) || NOT_A_KEY.has(event.key)) return;
        this.swallowKeyup = event.key.toLowerCase();
        if (event.key === 'Escape') {
            this.cancelCapture();
            return;
        }
        // '+' is the separator inside a key token ('shift+p'), so a binding
        // on it could never be read back. Say so rather than store garbage.
        if (event.key === '+') {
            this.notice.set(this.t('story.controls.unbindable', { route: '+' }));
            return;
        }
        // A held action takes the bare key: Shift+B held is B held.
        this.commit(action, { key: held ? heldKeyToken(event) : eventToken(event) });
    };

    /**
     * The captured key's keyup still reaches everyone (Phaser included) —
     * only its default is cancelled, so a SPACE bound to an action does not
     * then activate the "Change" button it was pressed on.
     */
    private readonly onKeyup = (event: KeyboardEvent): void => {
        if (this.swallowKeyup === null || event.key.toLowerCase() !== this.swallowKeyup) return;
        this.swallowKeyup = null;
        event.preventDefault();
    };
}

/** `CONTROLS_DIALOG` is this component. Provided once, in `app.config.ts`. */
export function provideControlsDialog(): Provider {
    return provideDialog(ControlsDialogComponent);
}
