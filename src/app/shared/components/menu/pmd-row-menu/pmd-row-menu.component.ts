import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    Injector,
    afterNextRender,
    inject,
    input,
    output,
    signal,
    viewChild,
} from '@angular/core';
import type { ElementRef } from '@angular/core';
import { LibSoundFxService, createLibOverlay } from '@singularity/ngx-ui';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { UI_SFX_VOLUME } from '../../../config/ui-sfx.config';

/** One action in a row menu. `id` is what `(chosen)` emits. */
export interface PmdRowMenuItem {
    /** Stable identity, emitted on activation — never the label. */
    id: string;
    label: string;
    /** One line under the label: what this action will do, or why it can't. */
    hint?: string;
    /**
     * Soft-disabled: still focusable and still announced, it simply refuses.
     * `aria-disabled`, never the `disabled` attribute — the reason an action
     * is refused (the leader cannot promote itself) is exactly what the
     * player needs to read, and a natively disabled item is a row the screen
     * reader skips (doc 29 §3.2, the ground menu's call).
     */
    disabled?: boolean;
}

let nextId = 0;

/**
 * The actions of ONE list row, as a menu anchored to it.
 *
 * ## Why this exists
 *
 * A list row with its actions inline pays for them on every row: five
 * buttons × fifty rows is a wall on a desktop and unusable on a phone,
 * where they wrap or shrink under the 24px target floor (2.5.8). Reported
 * by the owner on 2026-09-21 against the team register — *"on mobile the
 * team register dialog is completely unusable… should just be a menu that
 * opens with all 5 options"*. The row becomes one control; its actions move
 * in here.
 *
 * ## Why it is a CDK overlay and not a positioned div
 *
 * Two clips and a stack, none of which `position: absolute` survives:
 *
 * 1. The list windows its rows (`overflow: hidden`, doc 29) and the dialog
 *    frame's body clips too, so a menu anchored inside a row is cut off at
 *    the row's own box.
 * 2. **The dialog is in the browser TOP LAYER.** `@angular/cdk` 21 renders
 *    every overlay as `popover="manual"` unless told otherwise, and this app
 *    never provides `OVERLAY_DEFAULT_CONFIG` — so `cdk-dialog-container`
 *    sits in the top layer, where NO z-index can reach it. A hand-positioned
 *    div inside the dialog would be clipped; one outside it would be
 *    painted under it. The only thing that goes above a popover is a later
 *    popover, which is exactly what a second CDK overlay is here.
 * 3. Escape then lands where it should: CDK's keyboard dispatcher delivers
 *    to the TOPMOST overlay only, so Escape closes the menu and cannot
 *    reach the dialog underneath it.
 *
 * `createLibOverlay` (ngx-ui) is the app's single floating-panel primitive —
 * connected positioning with flip/push, outside-pointer dismissal, focus
 * restore to the trigger. The panel element itself stays in this
 * component's template and is lifted by a `DomPortal`, so bindings keep
 * working while it is up.
 *
 * ## Input worlds
 *
 * Keyboard and pointer are this component's; the pad is
 * `LibGamepadService`'s, and it reaches here through `DialogService` rather
 * than through a second set of pad bindings (doc 10's two input worlds —
 * this is the Angular one). `claimInput()` is the seam: while the menu is
 * up, the dialog's pad walk is scoped to the menu's items, A clicks the
 * focused one, and B closes the MENU instead of the dialog.
 *
 * `data-pmd-arrow-owner` is the other half — it tells `DialogService` the
 * arrows belong to this widget, so its capture-phase walk stands down and
 * the d-pad is re-dispatched here as a real keydown. One code path for
 * both.
 *
 * ## Sizing
 *
 * The panel is portaled OUT of the dialog pane, so it never sees the pane's
 * `zoom: var(--ui-magnification)`. It is therefore authored the way every
 * other screen-space sibling is (shared/config/ui-scale.config.ts): ONE
 * magnified font size, every other length in `em` off it, and an explicit
 * `line-height` because `normal` is re-rounded per used size out here.
 */
@Component({
    selector: 'app-pmd-row-menu',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <!-- The panel element is always present so the DomPortal has
             something to lift; the ITEMS are only rendered while open. That
             is not a detail: a closed menu whose buttons were still in the
             tree would put five tab stops back on every row, which is the
             defect this component exists to remove. -->
        <!-- eslint-disable-next-line @angular-eslint/template/interactive-supports-focus -- a menu composite: keydown is delegated from its focused items -->
        <div
            #panel
            class="pmd-row-menu"
            role="menu"
            data-pmd-arrow-owner
            [hidden]="!isOpen()"
            [attr.aria-labelledby]="headingId"
            (keydown)="onKeydown($event)">
            @if (isOpen()) {
            <p class="menu-title" [id]="headingId">{{ heading() }}</p>
            @for (item of items(); track item.id; let i = $index) {
            <button
                type="button"
                role="menuitem"
                class="menu-item"
                [class.refused]="item.disabled === true"
                [attr.tabindex]="i === activeIndex() ? 0 : -1"
                [attr.aria-disabled]="item.disabled === true ? 'true' : null"
                (mouseenter)="focusItem(i)"
                (click)="choose(i)">
                <span class="item-label">{{ item.label }}</span>
                @if (item.hint) {
                <span class="item-hint">{{ item.hint }}</span>
                }
            </button>
            } }
        </div>
    `,
    styles: [
        `
            :host {
                display: contents;
            }

            /* ONE magnified font size, everything else in em — the recipe
               for a surface mounted outside both the design wrapper and a
               CDK pane (ui-scale.config.ts). 13px x the magnification is
               what a 13px dialog length renders at inside a pane, so the
               menu matches the row it came from.

               The explicit line-height is required, not tidiness: this is
               screen space, where 'normal' is re-resolved AND re-rounded to
               whole device pixels at every used font size, so a box left on
               'normal' stops tracking the viewport (CLAUDE.md). */
            .pmd-row-menu {
                display: flex;
                flex-direction: column;
                box-sizing: border-box;
                min-width: 9em;
                max-width: min(18em, 92dvw);
                max-height: 80dvh;
                overflow-y: auto;
                padding: 0 0 0.3em;
                /* The panel surface every menu wears (styles.scss
                   --pmd-panel-*, owner 2026-11-23), from the line's outer
                   edge so the gradient does not tile into it. */
                background: var(--pmd-panel-bg);
                background: var(--pmd-panel-surface);
                background-origin: border-box;
                border: var(--hud-panel-border);
                border-radius: 0.3em;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                font-size: calc(13px * var(--ui-magnification, 3));
                line-height: 1.3;
                color: white;
                image-rendering: pixelated;
                -webkit-font-smoothing: none;
            }

            /* The host is display: contents, so the UA's [hidden] rule has
               nothing to win against the display: flex above — say it again
               or a closed menu is an open one. */
            .pmd-row-menu[hidden] {
                display: none;
            }

            /* The panel's header tone: a strip flush with the top edge,
               taking the panel's old 0.3em of top padding into its own (0.3em
               of the panel is ~0.35em of this smaller text), so the rows
               under it sit where they did. The panel's overflow clips the
               strip's corners to its rounded edge. */
            .menu-title {
                margin: 0 0 0.25em;
                padding: 0.5em 0.7em 0.3em;
                font-size: max(var(--ui-text-floor, 0px), 0.85em);
                background: var(--pmd-panel-header-bg);
                color: var(--pmd-panel-header-text);
                overflow-wrap: anywhere;
            }

            /* 2.5.8 Target Size: 0.3em x 2 of padding plus a 1.3 line box is
               1.9em, and the smallest this font size ever is — the 1.3
               legibility floor x 13px — makes that ~32 real px. Stated in em
               off the one magnified size so the target grows with the
               player's magnification rather than needing a second floor. */
            .menu-item {
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                width: 100%;
                box-sizing: border-box;
                padding: 0.3em 0.7em;
                background: transparent;
                border: 0;
                color: inherit;
                font: inherit;
                text-align: left;
                cursor: pointer;
            }

            .menu-item:hover,
            .menu-item:focus {
                background: rgba(255, 255, 255, 0.15);
            }

            /* A refused action stays focusable and readable (aria-disabled,
               never disabled). The dim is the SECOND signal — the hint line
               says why in words (WCAG 1.4.1). */
            .menu-item.refused {
                opacity: 0.6;
            }

            .item-label {
                overflow-wrap: anywhere;
            }

            .item-hint {
                font-size: max(var(--ui-text-floor, 0px), 0.72em);
                line-height: 1.35;
                color: var(--pmd-info);
                overflow-wrap: anywhere;
            }
        `,
    ],
})
export class PmdRowMenuComponent {
    private readonly dialogs = inject(DialogService);
    private readonly soundFx = inject(LibSoundFxService);
    private readonly injector = inject(Injector);
    private readonly panel = viewChild.required<ElementRef<HTMLElement>>('panel');

    /** The actions, in the order they are offered. */
    readonly items = input.required<readonly PmdRowMenuItem[]>();
    /**
     * The menu's accessible name AND its visible title — one string, so what
     * a screen reader announces on open is what a sighted player reads. It
     * must name the row (the Pokémon), because "Menu" over a fifty-row list
     * says nothing about which row's menu this is.
     */
    readonly heading = input.required<string>();

    /** The chosen item's `id`. Emitted after focus is back on the trigger. */
    readonly chosen = output<string>();
    /** Emitted whenever the menu closes, however it closed. */
    readonly closed = output<void>();

    readonly headingId = `pmd-row-menu-${nextId++}`;

    private readonly open = signal(false);
    readonly isOpen = this.open.asReadonly();
    protected readonly activeIndex = signal(0);

    /** Releases this menu's claim on the dialog's pad input. */
    private releaseClaim: (() => void) | null = null;

    private readonly overlay = createLibOverlay({
        panelClass: 'pmd-row-menu-pane',
        // A menu is not a mini-dialog: Tab leaves it. `sequentialFocusEdges`
        // is what makes that true in both directions, and with a roving
        // tabindex the ONE tabbable item is both the first and the last, so
        // every Tab out of the menu takes the edge path.
        trapFocus: false,
        sequentialFocusEdges: true,
        // Focus is placed by `open()` in the same frame the portal moves the
        // panel — deterministic, and it does not depend on an animation
        // frame arriving.
        initialFocus: 'none',
        onClosed: () => this.afterClose(),
    });

    constructor() {
        inject(DestroyRef).onDestroy(() => this.releaseClaim?.());
    }

    /**
     * Open against `anchor`, with the first item focused.
     *
     * The items only exist once `open` is true, so the portal and the focus
     * both wait for that render — `afterNextRender`, not a timeout.
     */
    openAt(anchor: HTMLElement): void {
        if (this.open()) return;
        this.activeIndex.set(0);
        this.open.set(true);
        afterNextRender(
            () => {
                const element = this.panel().nativeElement;
                this.overlay.open({ trigger: anchor, element });
                // B closes the MENU, and the pad's walk stays inside it —
                // without the claim, B would close the whole dialog and the
                // d-pad would walk off into the dialog's own controls.
                this.releaseClaim = this.dialogs.claimInput({
                    element,
                    cancel: () => this.close(),
                });
                this.focusItem(0);
            },
            { injector: this.injector },
        );
    }

    /** Close and hand focus back to the row that opened us. */
    close(): void {
        if (!this.open()) return;
        this.soundFx.play('menuCancel', { volume: UI_SFX_VOLUME.menuNav });
        // Routed through the overlay so that focus restore, the portal's
        // return trip and `onClosed` happen in the one order.
        this.overlay.close();
    }

    /** The overlay has closed — by us, by Escape, or by an outside pointer. */
    private afterClose(): void {
        this.releaseClaim?.();
        this.releaseClaim = null;
        if (!this.open()) return;
        this.open.set(false);
        this.closed.emit();
    }

    /** Move the roving tabindex (and DOM focus) onto item `index`. */
    protected focusItem(index: number): void {
        const buttons = this.itemButtons();
        if (buttons.length === 0) return;
        const next = (index + buttons.length) % buttons.length;
        if (next !== this.activeIndex()) {
            this.activeIndex.set(next);
            this.soundFx.play('menuSelect', { volume: UI_SFX_VOLUME.menuNav });
        }
        // Focus before the tabindex binding has flushed: the roving attribute
        // is what a later Tab reads, not what focus() needs.
        buttons[next].focus();
    }

    protected choose(index: number): void {
        const item = this.items()[index];
        if (!item || item.disabled) {
            // A refused item does not close the menu — the player is still
            // choosing, and the hint under it says why this one is out.
            this.soundFx.play('menuCancel', { volume: UI_SFX_VOLUME.menuNav });
            return;
        }
        this.soundFx.play('menuConfirm', { volume: UI_SFX_VOLUME.menuNav });
        // Close FIRST: the overlay restores focus to the trigger row, so the
        // action runs with the cursor already back where the player left it
        // — which is what lets a sub-panel remember the column to return to.
        this.overlay.close();
        this.chosen.emit(item.id);
    }

    protected onKeydown(event: KeyboardEvent): void {
        switch (event.key) {
            case 'ArrowDown':
                event.preventDefault();
                event.stopPropagation();
                this.focusItem(this.activeIndex() + 1);
                break;
            case 'ArrowUp':
                event.preventDefault();
                event.stopPropagation();
                this.focusItem(this.activeIndex() - 1);
                break;
            case 'Home':
                event.preventDefault();
                this.focusItem(0);
                break;
            case 'End':
                event.preventDefault();
                this.focusItem(this.items().length - 1);
                break;
            // The console idiom the ground menu already uses: right enters
            // the selection, left backs out. The pad's d-pad arrives here as
            // these same two keys (DialogService.forwardToArrowOwner), so
            // there is no second binding table to keep in step.
            case 'ArrowRight':
                event.preventDefault();
                event.stopPropagation();
                this.choose(this.activeIndex());
                break;
            case 'ArrowLeft':
            case 'Escape':
                event.preventDefault();
                // Consume it: unhandled, Escape reaches CDK's dispatcher and
                // closes the DIALOG under us.
                event.stopPropagation();
                this.close();
                break;
        }
    }

    private itemButtons(): HTMLElement[] {
        return [
            ...this.panel().nativeElement.querySelectorAll<HTMLElement>('[role="menuitem"]'),
        ];
    }
}
