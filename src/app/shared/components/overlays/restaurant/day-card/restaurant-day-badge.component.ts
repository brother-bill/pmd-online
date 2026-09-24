import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { RestaurantHudStore } from '../hud/restaurant-hud.store';
import { dayCardOf, NESTED_PARAMS } from './restaurant-day-card.model';
import type { DayCardText } from './restaurant-day-card.model';

/**
 * The day's HUD badge (doc 45 §13.2, §16.5): the modifier's icon by the
 * clock, all day, so a skipped day card loses nothing. Focus, hover or a tap
 * opens the rule beside it; a second tap, Escape or moving away closes it.
 *
 * Mounted by ONE line in R7's HUD, in design space like the rest of it (raw
 * 1920×1080 px, fonts × `--ui-font-scale`). The HUD is `pointer-events:
 * none` whole so it can never eat a tap meant for the touch deck; the badge
 * is the one thing on it a player may press, so it — and only it — opts
 * back in.
 */
@Component({
    selector: 'app-restaurant-day-badge',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (card(); as c) {
            <div class="badge-wrap" (mouseenter)="hover.set(true)" (mouseleave)="hover.set(false)">
                <button
                    type="button"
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
                    <span class="title">{{ t({ key: c.titleKey }) }}</span>
                </button>
                <p id="restaurant-day-rule" class="rule" role="note" [hidden]="!open()">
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
            .badge {
                display: flex;
                align-items: center;
                gap: 8px;
                min-height: 44px;
                padding: 2px 12px 2px 4px;
                background: var(--hud-panel-bg, rgba(0, 0, 0, 0.8));
                border: var(--hud-panel-border, 2px solid rgba(255, 255, 255, 0.28));
                border-radius: 4px;
                color: #fff;
                font: inherit;
                font-size: calc(16px * var(--ui-font-scale, 1));
                line-height: 1.2;
                text-shadow: inherit;
                cursor: pointer;
            }
            .badge:focus-visible {
                outline: 3px solid var(--pmd-gold, #f8d030);
                outline-offset: 2px;
            }
            .glyph {
                display: inline-grid;
                place-items: center;
                width: 36px;
                height: 36px;
                border: 2px solid var(--pmd-gold, #f8d030);
                border-radius: 4px;
                color: var(--pmd-gold, #f8d030);
                font-size: calc(20px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }
            .rule {
                position: absolute;
                top: calc(100% + 6px);
                width: 420px;
                margin: 0;
                padding: 8px 12px;
                background: var(--hud-panel-bg, rgba(0, 0, 0, 0.8));
                border: 2px solid var(--pmd-gold, #f8d030);
                border-radius: 4px;
                font-size: calc(16px * var(--ui-font-scale, 1));
                line-height: 1.3;
                text-align: center;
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
        const params: Record<string, string | number> = { ...text.params };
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
