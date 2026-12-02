import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** Above this a badge reads "9+": a count is a nudge, not a ledger. */
export const COUNT_BADGE_MAX = 9;

/** The text a badge shows for `count`; '' at 0 (and below), where no badge is drawn. */
export function countBadgeText(count: number): string {
    if (!Number.isFinite(count) || count <= 0) return '';
    return count > COUNT_BADGE_MAX ? `${COUNT_BADGE_MAX}+` : String(Math.floor(count));
}

/**
 * A red count of things waiting on the player (owner 2026-12-02: friend
 * requests on the menu's Friends row, on the touch deck's START and on the
 * dock's Friends button).
 *
 * Decorative by design: `aria-hidden`, because the control it sits on says
 * the same thing in words in its accessible name ("Friends, 2 requests
 * waiting"), and a screen reader hearing "Friends 2" would get the number
 * without its meaning. Not color alone either: the count is text. Nothing
 * at 0. Sized in `em` off its host's font, so it magnifies with whatever
 * text it sits beside, in design space or screen space alike.
 */
@Component({
    selector: 'app-count-badge',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { 'aria-hidden': 'true' },
    template: `
        @if (text(); as text) {
        <span class="count-badge" data-testid="count-badge">{{ text }}</span>
        }
    `,
    styles: [
        `
            :host {
                display: inline-flex;
                align-items: center;
            }
            .count-badge {
                box-sizing: border-box;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                min-width: 1.5em;
                height: 1.5em;
                padding: 0 0.35em;
                border-radius: 0.75em;
                /* The ring separates the fill from any panel or canvas behind it. */
                border: 0.1em solid var(--pmd-alert-text);
                background: var(--pmd-alert);
                color: var(--pmd-alert-text);
                font-size: 0.85em;
                line-height: 1;
                font-variant-numeric: tabular-nums;
                text-shadow: none;
                white-space: nowrap;
            }
        `,
    ],
})
export class CountBadgeComponent {
    readonly count = input(0);
    protected readonly text = computed(() => countBadgeText(this.count()));
}
