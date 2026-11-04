import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * The dungeon HUD's divider (owner 2026-11-04: "Better looking dividers with
 * a little gem piece in the middle"): a gold hairline fading out at both
 * ends with a small cut gem at its centre, `_dungeon-hud-chrome.scss`'s
 * `gem-divider`. Between the sections of a panel (`axis="x"`, the default)
 * or the cells of a row (`axis="y"`, the bottom bar's).
 *
 * Pure decoration: `aria-hidden`, no role. A panel's sections are already
 * named by their own headings and groups.
 */
@Component({
    selector: 'app-hud-divider',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { 'aria-hidden': 'true', class: 'hud-divider', '[attr.data-axis]': 'axis()' },
    template: ``,
    styles: [
        `
            @use './dungeon-hud-chrome' as chrome;

            :host([data-axis='x']) {
                @include chrome.gem-divider(x);
            }

            :host([data-axis='y']) {
                @include chrome.gem-divider(y);
            }
        `,
    ],
})
export class HudDividerComponent {
    readonly axis = input<'x' | 'y'>('x');
}
