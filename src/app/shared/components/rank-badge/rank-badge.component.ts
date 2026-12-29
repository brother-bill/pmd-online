import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { AssetService } from '../../../core/services/asset.service';
import type { RankBadgeView } from '../../config/rank.config';

/**
 * One team rank badge (doc 04 §Badges) — the ONLY place the UI draws one.
 *
 * Every surface that used to interpolate `{{ peer.badge }}` renders this
 * instead: the hub menu's rank line, the guild register's rank card, the
 * party sidebar and party dialog, the home-visit directory, the chat log
 * and the rank-up dialog. That is what makes `rank.config.ts` the one
 * definition of a tier's badge rather than the first of seven copies.
 *
 * ## It is a named image, not an emoji
 *
 * A bare glyph is a WCAG 1.1.1 hole wherever it is the only thing marking a
 * rank: a screen reader reads ⚪ as "white circle" and 🌟 as "glowing star",
 * which names neither Normal nor Super. The badge is a `role="img"` with the
 * tier for its accessible name ("Bronze Rank"), whether it resolved to art
 * or to the emoji — and a badge we could NOT name (an older peer sending a
 * glyph this build does not have a tier for) is `aria-hidden` instead, so it
 * is silence rather than a wrong rank read aloud.
 *
 * `decorative` is for the surfaces that ALREADY print the tier in words
 * beside the badge — the hub menu's rank line, the register's rank card, the
 * rank-up dialog. There the badge is a second copy of a name the reader is
 * about to hear anyway, and "Bronze Rank Bronze Rank" is its own defect
 * (WCAG 1.1.1's decorative case). Everywhere the badge stands alone it is
 * named, which is every multiplayer surface.
 *
 * ## Art, where the tier has it
 *
 * Six tiers have a 16x16 `item/` badge (see `RankBadge`); the rest take the
 * glyph branch. The image is drawn at the text's size with nearest-neighbour
 * scaling, and the glyph is NOT drawn beside it — one badge, not two. An
 * image that fails to load falls back to the glyph rather than a broken box.
 *
 * Sizes are in `em` throughout, so one component is correct in DESIGN space
 * (the HUD overlay, which has already had `--ui-magnification` applied by
 * the wrapper transform) and in SCREEN space (the CDK dialog panes) without
 * either reaching for a scale variable — the badge is simply as big as the
 * text it sits beside. See `ui-scale.config.ts`.
 */
@Component({
    selector: 'app-rank-badge',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (rank(); as view) {
        <span
            class="rank-badge"
            [class.has-art]="!!artUrl()"
            [attr.role]="announced() ? 'img' : null"
            [attr.aria-label]="announced() ? view.label : null"
            [attr.aria-hidden]="announced() ? null : 'true'">
            @if (artUrl(); as url) {
            <img class="art" [src]="url" alt="" (error)="failedUrl.set(url)" />
            } @else {
            <span class="glyph">{{ view.badge.glyph }}</span>
            }
        </span>
        }
    `,
    styles: [
        `
            :host {
                display: inline-flex;
            }

            .rank-badge {
                display: inline-flex;
                align-items: center;
            }

            /* An image has no text baseline, so beside text it stood on the
               line with its whole height above the words. An empty line of
               text gives the badge the words' own baseline, and the art
               centers on that line: the middle of the game font's capitals. */
            .rank-badge.has-art::before {
                content: '\\200b';
                width: 0;
            }

            /* One square badge at text size, pixels kept crisp. */
            .art {
                display: block;
                flex: none;
                width: 1.15em;
                height: 1.15em;
                image-rendering: pixelated;
            }

            /*
             * No line-height of its own: the emoji INHERITS the box the
             * surrounding text already sized for it. The chat log is the
             * case that proves it — its rows are tuned to 1.15 precisely
             * because a rank badge is an emoji laid out by the fallback face
             * (see chat-widget's line-box note), and a 1 here would quietly
             * undo that.
             */
            .glyph {
                display: block;
            }
        `,
    ],
})
export class RankBadgeComponent {
    private readonly assets = inject(AssetService);

    /** Resolve with `rankBadgeView(tier, glyph)`; null draws nothing. */
    readonly rank = input.required<RankBadgeView | null>();

    /** Set where the tier is already written out beside the badge. */
    readonly decorative = input(false);

    /** Named unless it is decoration, or unless we have no name to give. */
    protected readonly announced = computed(
        () => !this.decorative() && !!this.rank()?.label,
    );

    /** The last art URL that failed to load; that badge draws its glyph instead. */
    protected readonly failedUrl = signal<string | null>(null);

    protected readonly artUrl = computed(() => {
        const image = this.rank()?.badge.image;
        const url = image ? this.assets.getAssetUrl(`item/${image}.png`) : null;
        return url === this.failedUrl() ? null : url;
    });
}
