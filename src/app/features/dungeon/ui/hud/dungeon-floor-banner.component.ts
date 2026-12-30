import {
    ChangeDetectionStrategy,
    Component,
    DOCUMENT,
    DestroyRef,
    computed,
    effect,
    inject,
    signal,
} from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonTurnStore } from '../../lib/turn-system';
import { BALANCE } from '../../../../shared/config/balance.config';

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
 * under the leader strip and its floor plate, and it is deliberately the SAME
 * chrome and gold as that plate (`chrome.panel-frame`, `--dhud-header-text`),
 * because a wind warning is a fact about the floor, not a new kind of UI.
 *
 * Design space (inside `.overlay-wrapper`): raw 1920×1080 px, and only font
 * sizes take `--ui-font-scale` — see `ui-scale.config.ts`.
 *
 * The store carries the i18n KEY; the lookup happens here, so the banner
 * speaks the player's language even though the engine that raised it is
 * Angular-free. `role="status"` (not `alert`): a screen reader should hear
 * "It's getting windy…" at the next polite opportunity, not have the current
 * announcement cut off mid-word by a countdown warning.
 *
 * It never holds the field (owner, dec7 review 2026-12-06, after two iPhone
 * players had the zoom refusal stuck over theirs): it takes no pointer, so a
 * tap goes through it to the floor, it times out after `floorWindBannerMs` (or its own `holdMs`),
 * and the next press anywhere (a tap, a click, a pen) puts it away at once.
 * The wind warnings and the eject keep their line in the log, so a banner
 * tapped away early loses nothing.
 */
@Component({
    selector: 'app-dungeon-floor-banner',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (shown()) {
        <div class="floor-banner" data-wheel-avoid role="status" [attr.aria-label]="label()">
            {{ text() }}
        </div>
        }
    `,
    styles: [
        `
            @use './dungeon-hud-chrome' as chrome;

            /* Placed by the HUD's banner slot (dungeon-hud-overlay): under
               the leader strip, in the column between the map and the rail,
               so it can neither cover the strip nor run into the rail. */
            :host {
                display: block;
                /* Never a target: a tap here is the floor's (and closes the
                   banner, see the class comment) */
                pointer-events: none;
                text-align: center;
            }

            /* A panel of the family, in the floor plate's gold (the header
               text token): a wind warning is a fact about the floor. No text
               shadow, as on every panel of the family. It never outgrows the
               slot: a long line wraps inside it, a long word breaks. The
               720px cap keeps a long line (the Spanish Specs notice) a
               centred block of even lines rather than a full-width bar with
               one word under it. */
            .floor-banner {
                @include chrome.panel-frame;
                display: inline-block;
                max-width: min(100%, 720px);
                text-wrap: balance;
                padding: 8px 20px;
                color: var(--dhud-header-text);
                font-size: calc(18px * var(--ui-font-scale, 1));
                line-height: chrome.$line-height;
                overflow-wrap: anywhere;
                animation: banner-in 180ms ease-out;
            }

            /* Phone: the slot is a few hundred design px between the map
               and the rail, so the panel tightens round its line */
            :host-context(.phone) .floor-banner {
                padding: 4px 12px;
                font-size: calc(14px * var(--ui-font-scale, 1));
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
                banner.holdMs ?? BALANCE.floorWindBannerMs,
            );
        });
        // Any press puts it away. Capture phase on the document, so this runs
        // before the game hears the same press: a press that raises a new
        // banner (a step into a Monster House) closes the old one first.
        const doc = inject(DOCUMENT);
        const dismiss = (): void => {
            if (!this.shown()) return;
            clearTimeout(this.timer);
            this.shown.set(null);
        };
        doc.addEventListener('pointerdown', dismiss, { capture: true, passive: true });
        inject(DestroyRef).onDestroy(() => {
            clearTimeout(this.timer);
            doc.removeEventListener('pointerdown', dismiss, { capture: true });
        });
    }

    private t(key: string | undefined, params?: Record<string, string | number>): string {
        if (!key) return '';
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
