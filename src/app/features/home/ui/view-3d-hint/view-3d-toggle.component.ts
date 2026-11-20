import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/**
 * The HUD dock's 2D/3D switch, ONE for the camp and the house
 * (`Camp3dWalkHostComponent`, `Home3dWalkHostComponent`): "[J] 2D view",
 * "[J] 3D view (preview)". It used to be two copies, box for box.
 *
 * Named by its words alone (`name`); the key or pad button in front of
 * them in `prompt` is a hint, and `shortcut` says the key. A solid fill, and
 * a solid hover, because the view under the dock may be light: the lib's
 * translucent wash would sit over grass or wallpaper. Sizing is the dock's:
 * `em` off its one magnified font size, and the 44px tap floor (2.5.8) in
 * real px (`--view3d-toggle-min`, which the docked editor's quick-actions
 * row restates through its zoom, `Home3dOverlayComponent`). The face is the
 * game font with its own explicit line box, never `normal` (owner
 * 2026-11-20: the bar's "[J] 2D view" drew in the wrong face).
 *
 * It is the ONE 2D/3D toggle on screen in 3D: in the HUD dock while
 * walking, in the docked editor's quick-actions row while decorating.
 */
@Component({
    selector: 'app-view-3d-toggle',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective],
    template: `
        <button type="button" libGameBtn variant="secondary" class="walk-toggle"
            [attr.aria-label]="name()"
            [attr.aria-keyshortcuts]="shortcut()"
            (click)="toggled.emit()">{{ prompt() }}</button>
    `,
    styles: [`
        :host { display: contents; }
        .walk-toggle {
            --lib-game-btn-bg: #101722;
            --lib-game-btn-bg-hover: #1d2a40;
            --lib-game-btn-bg-active: #24344f;
            --lib-game-btn-font-family: var(--ui-font-family, 'Pokemon-MD', sans-serif);
            --lib-game-btn-font-size: inherit;
            --lib-game-btn-line-height: 1.25;
            min-width: var(--view3d-toggle-min, 44px);
            min-height: var(--view3d-toggle-min, 44px);
            padding: 0.3em 0.7em;
            border-radius: 0.25em;
            border-width: max(1px, 0.03em);
        }
    `],
})
export class View3dToggleComponent {
    /** The accessible name: the words, without the key. */
    readonly name = input.required<string>();
    /** What it shows: the words with the key or pad button in front. */
    readonly prompt = input.required<string>();
    /** `aria-keyshortcuts`, or null with no key bound. */
    readonly shortcut = input<string | null>(null);
    readonly toggled = output<void>();
}
