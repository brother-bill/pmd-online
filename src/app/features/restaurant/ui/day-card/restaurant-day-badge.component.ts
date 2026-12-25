import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { RestaurantHudStore } from '../hud/restaurant-hud.store';
import { dayCardOf, NESTED_PARAMS } from './restaurant-day-card.model';
import { resolveIngredientParams } from '../../lib/kitchen/ingredient-text';
import type { DayCardText } from './restaurant-day-card.model';

/**
 * The day's HUD badge (doc 45 §13.2, §16.5): the modifier's icon by the
 * clock, all day, so a skipped day card loses nothing. Focus, hover or a tap
 * opens the day's name and rule under it; a second tap, Escape or moving away closes it.
 *
 * Mounted by ONE line in R7's HUD, in design space like the rest of it (raw
 * 1920×1080 px, fonts × `--ui-font-scale`). The HUD is `pointer-events:
 * none` whole so it can never eat a tap meant for the touch deck; the badge
 * is the one thing on it a player may press, so it — and only it — opts
 * back in.
 *
 * The badge is ngx-ui's game button, so its focus ring and hover are the
 * library's (`.lib-game-focus-strong` on the wrap: it sits over the busy
 * room), and Enter and Space press it natively. Its fills and edge are the
 * HUD panel's.
 */
@Component({
    selector: 'app-restaurant-day-badge',
    standalone: true,
    imports: [LibGameButtonDirective],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (card(); as c) {
            <div class="badge-wrap lib-game-focus-strong" (mouseenter)="hover.set(true)" (mouseleave)="hover.set(false)">
                <button
                    type="button"
                    libGameBtn
                    variant="secondary"
                    class="badge"
                    [attr.aria-expanded]="open()"
                    aria-controls="restaurant-day-rule"
                    [attr.aria-label]="label()"
                    (focus)="focused.set(true)"
                    (blur)="focused.set(false)"
                    (click)="pinned.set(!pinned())"
                    (keydown.escape)="close()"
                >
                    <span class="glyph" aria-hidden="true">{{ c.glyph }}</span>
                </button>
                <p id="restaurant-day-rule" class="rule" role="note" [hidden]="!open()">
                    <span class="title">{{ t({ key: c.titleKey }) }}</span>
                    {{ t({ key: c.ruleKey }) }}
                    @for (note of c.notes; track note.key) {
                        <span class="note">{{ t(note) }}</span>
                    }
                </p>
            </div>
        }
    `,
    styles: [
        `
            :host {
                display: block;
                pointer-events: auto;
            }
            .badge-wrap {
                position: relative;
                display: flex;
                flex-direction: column;
                align-items: center;
            }
            /* The HUD panel's resting look. The library's hover, press and
               focus ring are state rules that outweigh this class, so they
               still draw over it. Their fills are solid here: the library's
               hover is a 30% wash, which left the white title on the room's
               cream wall (owner 2026-12-24). */
            .badge {
                --lib-game-btn-bg-hover: var(--pmd-panel-top);
                --lib-game-btn-bg-active: var(--pmd-panel-top);
                display: flex;
                align-items: center;
                gap: 8px;
                justify-content: center;
                box-sizing: border-box;
                /* The top bar's row: as tall as its panels, so nothing hangs over the counters. */
                min-width: 112px;
                min-height: 112px;
                padding: 0;
                background: var(--pmd-panel-bg);
                border: var(--hud-panel-border, 2px solid rgba(255, 255, 255, 0.28));
                border-radius: 4px;
                color: #fff;
                font-family: inherit;
                font-size: calc(16px * var(--ui-font-scale, 1));
                line-height: 1.2;
                text-shadow: inherit;
            }
            /* The day's icon in its gold square. Owner 2026-11-26: the sun
               overflowed it. The glyph is drawn at 20 design px times the
               font scale, which the player's text size and a phone's
               magnification both raise (to 60 and past), while the square
               was a fixed 36 px, so the glyph outgrew it. Now the square is
               sized in em of the glyph's own font: 1.8em across, the 36/20
               it was drawn at a font scale of 1, so it grows with the glyph
               at every UI scale and keeps the badge's proportions. The glyph
               sits centered in it (grid, place-items), and overflow is
               clipped, so a fallback face that draws a glyph larger than its
               em box (the sun and the umbrella on some platforms) still stays
               inside the border. Text, so it is crisp at any size.

               line-height 0.625 is the game font's own box
               (UI_FONT_LINE_HEIGHT), which centers a Pokemon-MD glyph to
               within 1px at every size measured (20 to 60px); the fallback
               glyphs change with the platform, so no one number centers
               those exactly. */
            .glyph {
                display: inline-grid;
                place-items: center;
                flex: none;
                box-sizing: border-box;
                width: 1.8em;
                height: 1.8em;
                overflow: hidden;
                border: 2px solid var(--pmd-gold, #f8d030);
                border-radius: 4px;
                color: var(--pmd-gold, #f8d030);
                font-size: calc(20px * var(--ui-font-scale, 1));
                line-height: 0.625;
                text-align: center;
            }
            /* Its own text color, always: the HUD around it sets the café's
               dark ink, for its cream panels, and inherited here that was
               1.1:1 on the navy (owner 2026-12-24).

               Flush with the badge's left edge and wide enough that the
               longest day, Japanese included, stays short. The badge stands
               just right of the clock, so 720px end inside the screen. Its
               top clears the menu cup, which stands 20px lower than the
               row and which the panel's right end reaches under. */
            .rule {
                position: absolute;
                top: calc(100% + 24px);
                z-index: 1;
                left: 0;
                box-sizing: border-box;
                width: 720px;
                margin: 0;
                padding: 8px 12px;
                background: var(--pmd-panel-bg);
                border: 2px solid var(--pmd-gold, #f8d030);
                border-radius: 4px;
                color: var(--pmd-panel-text);
                font-size: calc(16px * var(--ui-font-scale, 1));
                line-height: 1.3;
                text-align: center;
            }
            .title {
                display: block;
                font-size: calc(18px * var(--ui-font-scale, 1));
                color: var(--pmd-gold, #f8d030);
            }
            /* Joins the panel to the badge, so a pointer on its way down keeps it open. */
            .rule::before {
                content: '';
                position: absolute;
                left: 0;
                bottom: 100%;
                width: 112px;
                height: 26px;
            }
            .rule[hidden] {
                display: none;
            }
            .note {
                display: block;
                margin-top: 4px;
                color: var(--pmd-gold, #f8d030);
            }
        `,
    ],
})
export class RestaurantDayBadgeComponent {
    private readonly store = inject(RestaurantHudStore);
    private readonly trans = inject(TranslationService);

    protected readonly hover = signal(false);
    protected readonly focused = signal(false);
    protected readonly pinned = signal(false);
    protected readonly open = computed(() => this.hover() || this.focused() || this.pinned());

    protected readonly card = computed(() => {
        const feed = this.store.feed();
        return feed ? dayCardOf(feed.state) : null;
    });

    protected readonly label = computed(() => {
        const card = this.card();
        if (!card) return '';
        return this.t({ key: 'story.restaurant.daycard.badge', params: { title: card.titleKey } }, ['title']);
    });

    protected close(): void {
        this.pinned.set(false);
        this.hover.set(false);
        this.focused.set(false);
    }

    protected t(text: DayCardText, nested: readonly string[] = NESTED_PARAMS): string {
        const params = resolveIngredientParams(text.params, key => this.resolve(key));
        for (const name of nested) {
            const value = params[name];
            if (typeof value === 'string') params[name] = this.resolve(value);
        }
        return this.resolve(text.key, params);
    }

    private resolve(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
