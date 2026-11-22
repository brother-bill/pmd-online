import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject } from '@angular/core';
import { LibGameButtonDirective, LibIconComponent } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { Home3dWalkHintService } from '../../services/home-3d-walk-hint.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { HudDockService, type HudDockClearance } from '../../../../shared/components/overlays/hud-dock/hud-dock.service';

/** The gap the hint keeps from the HUD dock, in real px (the dock's own items are 0.5em apart). */
export const VIEW_3D_HINT_DOCK_GAP_PX = 8;

/**
 * Where the hint stands, from the HUD dock's clearance: which edge of the
 * canvas box it hangs from and how far in, in real px. `offset` null is the
 * stylesheet's own 1em off the bottom, with nothing docked down there.
 *
 * - The dock holds a bottom corner (a desktop: the chat's log bottom-left,
 *   the "2D view" bottom-right): the hint stands above the taller of the two.
 *   It sat on the log's line before, under the Quick Chat bar (owner look,
 *   2026-11-22, the West Road at 2560x1440).
 * - The dock holds only the top (touch landscape: the row top-right): the
 *   hint stands under it at the right, clear of the camera buttons in the
 *   top-left and the deck's stick in the bottom-left.
 * - Nothing docked in the box (a portrait phone docks under the canvas
 *   strip): bottom-left, 1em in.
 */
export function view3dHintPlacement(clearance: HudDockClearance): { edge: 'bottom' | 'top'; offset: number | null } {
    if (clearance.bottom === 0 && clearance.top > 0) return { edge: 'top', offset: clearance.top + VIEW_3D_HINT_DOCK_GAP_PX };
    return { edge: 'bottom', offset: clearance.bottom > 0 ? clearance.bottom + VIEW_3D_HINT_DOCK_GAP_PX : null };
}

/**
 * "Press J or choose “2D view” to return to 2D.", the 3D views' one-time
 * hint, ONE for the camp and the house (`Home3dWalkHintService` decides
 * when: once a device, after a view first mounts). A host renders it while
 * its view is open and the hint is visible; going away dismisses it, so a
 * view that closes takes its hint with it.
 *
 * The HUD's panel family (dark blue gradient, soft frame, rounded, gold
 * words, the game font) and a close button from ngx-ui: an icon, named
 * "Dismiss view hint" by `aria-label` and title. The words are a polite
 * status, said once as the hint appears. Sizing: one font size off
 * `--ui-magnification` (a canvas sibling, ui-scale.config.ts), em for the rest.
 *
 * It is not a dock item (it would widen the row every reserve reads), so it
 * stands clear of the dock by the dock's published clearance
 * (`view3dHintPlacement`), which keeps its box, and its close button, off
 * every docked control at every viewport.
 */
@Component({
    selector: 'app-view-3d-hint',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, LibIconComponent],
    host: {
        class: 'walk-hint',
        '[class.under-dock]': "placement().edge === 'top'",
        '[style.bottom.px]': "placement().edge === 'bottom' ? placement().offset : null",
        '[style.top.px]': "placement().edge === 'top' ? placement().offset : null",
    },
    template: `
        <p role="status" aria-live="polite" aria-atomic="true">{{ text() }}</p>
        <button libGameBtn variant="ghost" type="button" class="dismiss"
            [attr.aria-label]="t('story.home.view3d.walk-hint-dismiss')"
            [attr.title]="t('story.home.view3d.walk-hint-dismiss')"
            (click)="hint.dismiss()"><lib-icon name="close" /></button>
    `,
    styles: [`
        :host {
            position: absolute;
            left: 1em;
            bottom: 1em;
            z-index: 3;
            max-width: min(35em, calc(100% - 2em));
            display: flex;
            align-items: center;
            gap: 0.5em;
            padding: 0.35em 0.4em 0.35em 0.9em;
            box-sizing: border-box;
            background: #0b1633;
            background: linear-gradient(175deg, var(--dhud-panel-top, #18306b) 0%, var(--dhud-panel-bg, #0b1633) 70%);
            border: 1px solid var(--dhud-frame-soft, rgba(140, 176, 255, 0.45));
            border-radius: 0.45em;
            box-shadow: 0 0.12em 0.4em rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.08);
            color: var(--pmd-gold, #ffd76a);
            font-family: var(--ui-font-family, 'Pokemon-MD', sans-serif);
            font-size: max(12px, calc(12px * var(--ui-magnification, 3)));
            line-height: 1.35;
            pointer-events: auto;
        }
        /* Under the touch landscape dock, at its right inset. Narrower, so
           the camera buttons in the top-left keep their corner. */
        :host(.under-dock) {
            left: auto;
            bottom: auto;
            right: calc(12px + env(safe-area-inset-right, 0px));
            max-width: min(35em, 55%);
        }
        p { margin: 0; }
        .dismiss {
            --lib-game-btn-color: #fff;
            --lib-game-btn-bg-hover: #23418a;
            --lib-game-btn-bg-active: #2c4f9e;
            --lib-game-btn-radius: 0.3em;
            --lib-game-btn-padding: 0.2em;
            --lib-game-btn-display: inline-flex;
            flex: none;
            min-width: 44px;
            min-height: 44px;
        }
        .dismiss lib-icon { font-size: 1.1em; }
    `],
})
export class View3dHintComponent {
    protected readonly hint = inject(Home3dWalkHintService);
    private readonly input = inject(InputDeviceService);
    private readonly trans = inject(TranslationService);
    private readonly dock = inject(HudDockService);

    protected readonly placement = computed(() => view3dHintPlacement(this.dock.clearance()));

    protected readonly text = computed(() => {
        const binding = this.input.binding(INPUT_ACTIONS.HOME_VIEW_3D);
        return binding
            ? this.t('story.home.view3d.walk-hint-binding', { binding })
            : this.t('story.home.view3d.walk-hint-chip');
    });

    constructor() {
        inject(DestroyRef).onDestroy(() => this.hint.dismiss());
    }

    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
