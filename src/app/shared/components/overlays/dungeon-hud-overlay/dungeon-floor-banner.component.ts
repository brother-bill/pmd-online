import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    computed,
    effect,
    inject,
    signal,
} from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system';
import { BALANCE } from '../../../config/balance.config';

const WIND_LABEL_KEY = 'story.dungeon.wind.banner-label';
/**
 * Derived rather than written out, because `validate-story-keys.ts` scans
 * source for `story.*` literals and a bare NAMESPACE reads to it as a key
 * that does not exist. Deriving it also means the two cannot drift apart if
 * the wind warnings are ever renamespaced.
 */
const WIND_KEY_PREFIX = WIND_LABEL_KEY.replace(/[^.]+$/, '');

/**
 * The floor's clock, said out loud (doc 30 §1.3).
 *
 * The three wind warnings and the eject already land in the message log, but
 * the log is a scrolling five-line strip at the bottom of the screen and a
 * player mid-fight reads none of it. This is the same line held briefly
 * across the top, where the floor label is — and it is deliberately the SAME
 * chrome as that label (`--hud-panel-*`, `--ui-font-scale`), because a wind
 * warning is a fact about the floor, not a new kind of UI.
 *
 * Design space (inside `.overlay-wrapper`): raw 1920×1080 px, and only font
 * sizes take `--ui-font-scale` — see `ui-scale.config.ts`.
 *
 * The store carries the i18n KEY; the lookup happens here, so the banner
 * speaks the player's language even though the engine that raised it is
 * Angular-free. `role="status"` (not `alert`): a screen reader should hear
 * "It's getting windy…" at the next polite opportunity, not have the current
 * announcement cut off mid-word by a countdown warning.
 */
@Component({
    selector: 'app-dungeon-floor-banner',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (shown()) {
        <div class="floor-banner" role="status" [attr.aria-label]="label()">
            {{ text() }}
        </div>
        }
    `,
    styles: [
        `
            :host {
                display: block;
                position: absolute;
                top: 16px;
                left: 0;
                right: 0;
                pointer-events: none;
                text-align: center;
            }

            .floor-banner {
                display: inline-block;
                background: var(--dhud-bg);
                border: var(--dhud-frame);
                border-radius: var(--dhud-radius);
                box-shadow: var(--dhud-drop);
                padding: 8px 20px;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                /* Screen-space line-height rules don't bind in design space
                   (constant font size + a wrapper transform), but an explicit
                   one still keeps the box the same height in every language */
                line-height: 1.2;
                font-size: calc(18px * var(--ui-font-scale, 1));
                color: var(--pmd-gold);
                text-shadow: var(--hud-text-shadow);
                image-rendering: pixelated;
                -webkit-font-smoothing: none;
                animation: banner-in 180ms ease-out;
            }

            @keyframes banner-in {
                from {
                    opacity: 0;
                    transform: translateY(-6px);
                }
                to {
                    opacity: 1;
                    transform: none;
                }
            }

            @media (prefers-reduced-motion: reduce) {
                .floor-banner {
                    animation: none;
                }
            }
        `,
    ],
})
export class DungeonFloorBannerComponent {
    protected readonly store = inject(DungeonTurnStore);
    private readonly trans = inject(TranslationService);

    /** The banner currently held on screen (null once it has timed out). */
    protected readonly shown = signal<{
        key: string;
        params?: Record<string, string | number>;
        seq: number;
    } | null>(null);
    protected readonly text = computed(() => {
        const banner = this.shown();
        return this.t(banner?.key, banner?.params);
    });
    /**
     * The region's name, and ONLY for the wind warnings.
     *
     * Those three are a named countdown, so "Floor warning" is the useful
     * thing to hear on arrival. Anything else raised here — the Monster
     * House ambush — is a whole sentence of its own, and an `aria-label` on
     * a live region is read INSTEAD of its contents by several screen
     * readers: the ambush would announce itself as "Floor warning". Null
     * drops the attribute, so those speak their own text.
     */
    protected readonly label = computed(() =>
        this.shown()?.key?.startsWith(WIND_KEY_PREFIX) ? this.t(WIND_LABEL_KEY) : null,
    );

    private timer?: ReturnType<typeof setTimeout>;

    constructor() {
        // One live timer at a time: a second warning inside the hold window
        // replaces the first rather than letting the older timeout blank the
        // newer line early.
        effect(() => {
            const banner = this.store.floorBanner();
            clearTimeout(this.timer);
            this.shown.set(banner);
            if (!banner) return;
            this.timer = setTimeout(
                () => this.shown.set(null),
                BALANCE.floorWindBannerMs,
            );
        });
        inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
    }

    private t(key: string | undefined, params?: Record<string, string | number>): string {
        if (!key) return '';
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
