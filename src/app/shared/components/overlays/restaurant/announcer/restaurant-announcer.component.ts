import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { resolveCustomerLine } from '../../../../../core/scenes/restaurant/customers/customer-cues';
import type { KitchenState } from '../../../../lib/kitchen/kitchen-machine';
import { RestaurantHudStore } from '../hud/restaurant-hud.store';
import { isPortraitPhone, readA11yPrefs, writeA11yPrefs } from '../assists/restaurant-a11y-prefs';
import { AnnouncerQueue } from './announcer-queue';
import { PATIENCE_LINE_KEYS, kitchenAnnouncements } from './kitchen-announcements';
import type { AnnouncerLine } from './kitchen-announcements';

/** Appended to every other line (see `say`). */
const NBSP = String.fromCharCode(0xa0);

/** How often the queue is offered a turn. The queue itself holds the one-a-second pace. */
const DRAIN_MS = 200;

interface Spoken {
    line: AnnouncerLine;
    /** Bumped per line, so the same sentence twice is still a change the region reports. */
    n: number;
}

/**
 * The café's screen-reader voice (doc 45 §6.2) and its one-time portrait
 * hint (§4.4), mounted by R7's HUD in DESIGN space.
 *
 * - Every applied tick the scene publishes to `RestaurantHudStore` is diffed
 *   against the last one this saw (`kitchenAnnouncements`) and the lines go
 *   into an `AnnouncerQueue` — one line a second, urgent first.
 * - Two regions: **polite** for the kitchen's news, **assertive** for the
 *   urgent lines (a stove about to burn or burnt, a customer about to walk
 *   out, a power cut). Each holds the line as a KEY and resolves it when it
 *   renders, so a language switch re-translates rather than freezes it.
 * - The *announce patience* assist (`restaurant-a11y-prefs.ts`) drops the
 *   impatient / walk-out lines before they are queued; it is read as each
 *   service starts.
 * - On a phone held upright, the first countdown shows "turn your phone for
 *   a bigger kitchen" — once per device, never blocking (§4.4).
 */
@Component({
    selector: 'app-restaurant-announcer',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <p class="sr-only" role="status" aria-live="polite" aria-atomic="true">{{ politeText() }}</p>
        <p class="sr-only" aria-live="assertive" aria-atomic="true">{{ assertiveText() }}</p>
        @if (hintShown()) {
            <p class="portrait-hint" role="note">{{ t('story.restaurant.a11y.portraitHint') }}</p>
        }
    `,
    styles: [
        `
            :host {
                display: contents;
            }
            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                overflow: hidden;
                clip-path: inset(50%);
                white-space: nowrap;
            }
            /* Design space: raw px, font sizes times the font scale. */
            .portrait-hint {
                position: absolute;
                left: 50%;
                bottom: 96px;
                transform: translateX(-50%);
                max-width: 720px;
                margin: 0;
                padding: 8px 18px;
                text-align: center;
                font-size: calc(26px * var(--ui-font-scale, 1));
                color: #fff;
                background: var(--hud-panel-bg, rgba(0, 0, 0, 0.8));
                border: var(--hud-panel-border, 2px solid rgba(255, 255, 255, 0.28));
                border-radius: 4px;
            }
        `,
    ],
})
export class RestaurantAnnouncerComponent {
    private readonly store = inject(RestaurantHudStore);
    private readonly trans = inject(TranslationService);
    private readonly queue = new AnnouncerQueue();

    private readonly polite = signal<Spoken | null>(null);
    private readonly assertive = signal<Spoken | null>(null);
    protected readonly hintShown = signal(false);

    private lastState?: KitchenState;
    private patienceLines = true;
    private spoken = 0;

    protected readonly politeText = computed(() => this.say(this.polite()));
    protected readonly assertiveText = computed(() => this.say(this.assertive()));

    constructor() {
        effect(() => this.follow(this.store.feed()?.state ?? null));
        const timer = setInterval(() => this.drain(), DRAIN_MS);
        inject(DestroyRef).onDestroy(() => clearInterval(timer));
    }

    private follow(state: KitchenState | null): void {
        if (!state) {
            // Doors closed: a line about the last service is not news in the next.
            this.lastState = undefined;
            this.queue.clear();
            this.hintShown.set(false);
            return;
        }
        if (state === this.lastState) return;
        const first = !this.lastState;
        if (first) this.startService(state);
        for (const line of kitchenAnnouncements(this.lastState, state)) {
            if (!this.patienceLines && PATIENCE_LINE_KEYS.has(line.key)) continue;
            this.queue.push(line);
        }
        this.lastState = state;
        if (state.phase !== 'countdown') this.hintShown.set(false);
    }

    private startService(state: KitchenState): void {
        const prefs = readA11yPrefs();
        this.patienceLines = prefs.patienceLines;
        if (state.phase === 'countdown' && !prefs.portraitHintSeen && isPortraitPhone()) {
            this.hintShown.set(true);
            writeA11yPrefs({ portraitHintSeen: true });
        }
    }

    private drain(): void {
        const line = this.queue.take(Date.now());
        if (!line) return;
        const spoken = { line, n: ++this.spoken };
        (line.urgent ? this.assertive : this.polite).set(spoken);
    }

    private say(spoken: Spoken | null): string {
        if (!spoken) return '';
        const text = resolveCustomerLine(spoken.line, (key, params) => this.t(key, params));
        // A trailing no-break space on every other line: the same sentence
        // twice in a row still changes the region's text, so it is spoken twice.
        return spoken.n % 2 ? text : `${text}${NBSP}`;
    }

    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
