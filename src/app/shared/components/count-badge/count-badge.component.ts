import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** Above this a badge reads "99+" (owner 2026-12-10): a count is a nudge, not a ledger. */
export const COUNT_BADGE_MAX = 99;

/** The text a badge shows for `count`; '' at 0 (and below), where no badge is drawn. */
export function countBadgeText(count: number): string {
    if (!Number.isFinite(count) || count <= 0) return '';
    return count > COUNT_BADGE_MAX ? `${COUNT_BADGE_MAX}+` : String(Math.floor(count));
}

/**
 * The game's ONE count of things waiting on the player: friend requests on
 * the menu's Friends row, on the touch deck's START and on the dock's
 * Friends button (owner 2026-12-02), and unread chat lines on the chat's
 * resting field and its icon. A new count is this, never a styled span.
 *
 * ── The look (owner 2026-12-10: the red badge was ugly, redo it) ──────
 *
 * A gold pill with dark numerals in the game's own font, framed in the HUD
 * panel's near-black, the tokens `--pmd-alert*` in styles.scss. Gold is the
 * game's "this matters" (the panel titles, the cursor), so the count reads as
 * part of the HUD rather than a phone's notification dot dropped on it, and
 * the frame separates it from a navy button, a gold selected row or light
 * grass alike. Its numerals hold 4.5:1 on the fill and the fill 3:1 against
 * the dock's button (ui-colours.config.spec.ts).
 *
 * Never color alone (1.4.1): the count is text, in a shape nothing else in
 * the HUD has. Above `COUNT_BADGE_MAX` it reads "99+".
 *
 * ── What a screen reader hears ────────────────────────────────────────
 *
 * The badge itself is `aria-hidden`, and the control it sits on says the
 * count in words in its accessible name ("Friends, 2 requests waiting",
 * "Open chat, 3 unread"), the EXACT count even past 99. A reader hearing
 * "Friends 2" from the badge's text would get the number without its
 * meaning, so a host that carries a badge must put the count in its name.
 *
 * ── Size ──────────────────────────────────────────────────────────────
 *
 * In `em` off its host's font, so it magnifies with the text it sits beside
 * in design space and screen space alike, and never under the HUD's text
 * floor (`--pmd-hud-text-floor`, 12 real px), which is what keeps it
 * readable on a phone. The line box is explicit (never `normal`, which the
 * pixel font re-rounds at every size), and the numerals are centered in it.
 *
 * Due to move into ngx-ui as a game primitive (with its tokens), and every
 * host above with it: this is its one copy until then.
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
                flex: none;
                align-items: center;
                pointer-events: none;
            }
            .count-badge {
                box-sizing: border-box;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                min-width: 1.6em;
                height: 1.6em;
                padding: 0 0.4em;
                border-radius: 999px;
                border: max(1px, 0.1em) solid var(--pmd-alert-frame);
                background: var(--pmd-alert);
                color: var(--pmd-alert-text);
                /* A lift off whatever is under it, in the frame's color. */
                box-shadow: 0 0.08em 0 var(--pmd-alert-frame);
                font-family: var(--ui-font-family, inherit);
                font-size: max(var(--pmd-hud-text-floor, 12px), 0.75em);
                font-weight: normal;
                line-height: 1;
                font-variant-numeric: tabular-nums;
                letter-spacing: 0;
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
