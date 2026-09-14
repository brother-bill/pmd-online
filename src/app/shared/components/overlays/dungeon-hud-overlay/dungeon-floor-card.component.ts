import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    inject,
    signal,
} from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { AppEvents, EventBus } from '../../../events';
import { BALANCE } from '../../../config/balance.config';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system';

/**
 * The floor-entry card (doc 30 §1.7): the dungeon's name and the depth,
 * centred over the camera fade-in for `floorCardHoldMs`, then gone.
 *
 * Deliberately NOT a dialog and deliberately chrome-less — no panel, no
 * border, no focus. It takes no input (`pointer-events: none` from the
 * host overlay) and traps none, which is the whole difference between a
 * title card and the dialogs `PmdDialogFrameComponent` exists for.
 *
 * ## Accessibility
 *
 * The card itself is `aria-hidden`: it is decorative repetition of
 * something the player is *told*. The announcement goes out once through
 * the message log — the dungeon's existing `aria-live` region
 * (`dungeon-message-log.component.ts`) — so a screen-reader user hears
 * "Beach Cave — B3F" in the same stream as every other floor event instead
 * of from a second live region competing with it.
 *
 * ## Scaling
 *
 * This is DESIGN space (inside `.overlay-wrapper`), so lengths are raw
 * 1920x1080 px and only the font size is multiplied by `--ui-font-scale` —
 * never `--ui-scale` (the wrapper's transform already applied it) and never
 * `vh`/`vw`. See `shared/config/ui-scale.config.ts`.
 */
@Component({
    selector: 'app-dungeon-floor-card',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (card(); as text) {
            <div class="floor-card" aria-hidden="true">
                <span class="dungeon">{{ text.dungeon }}</span>
                <span class="floor">{{ text.floor }}</span>
            </div>
        }
    `,
    styles: [
        `
            :host {
                display: block;
                pointer-events: none;
            }

            .floor-card {
                position: absolute;
                inset: 0;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                gap: 10px;
                text-align: center;
                /* The card is the only thing on screen worth reading for its
                   1.2s, so it sits over the HUD panels rather than under. */
                z-index: 5;
                animation: floor-card-fade var(--floor-card-ms, 1200ms) ease-out forwards;
            }

            .dungeon,
            .floor,
            /* Pokemon-MD has no drop shadow of its own and the card draws
               over a lit tilemap; the outline is what keeps it legible on a
               pale floor without adding a panel behind it. */
            .floor-card > span {
                color: #fff;
                text-shadow:
                    0 2px 0 #000,
                    0 -2px 0 #000,
                    2px 0 0 #000,
                    -2px 0 0 #000;
                line-height: 1;
            }

            .dungeon {
                font-size: calc(28px * var(--ui-font-scale, 1));
            }

            .floor {
                font-size: calc(48px * var(--ui-font-scale, 1));
                color: var(--pmd-gold-bright, #ffe08a);
            }

            @keyframes floor-card-fade {
                0% {
                    opacity: 0;
                }
                15% {
                    opacity: 1;
                }
                75% {
                    opacity: 1;
                }
                100% {
                    opacity: 0;
                }
            }

            /* A cross-fade is not motion, but a player who asked for less of
               it gets the card plainly on and plainly off. */
            @media (prefers-reduced-motion: reduce) {
                .floor-card {
                    animation: none;
                }
            }
        `,
    ],
    // A custom property carries the hold time, so the keyframes and the
    // hide timer below are the same number and cannot drift. Written as an
    // explicit string: a unit suffix (`.ms`) is not applied to custom
    // properties, which would leave the animation with a unitless duration.
    host: { '[style.--floor-card-ms]': 'holdCss' },
})
export class DungeonFloorCardComponent {
    private readonly trans = inject(TranslationService);
    private readonly store = inject(DungeonTurnStore);

    protected readonly holdMs = BALANCE.floorCardHoldMs;
    protected readonly holdCss = `${BALANCE.floorCardHoldMs}ms`;
    protected readonly card = signal<{ dungeon: string; floor: string } | null>(null);

    /** The pending hide, so back-to-back floors don't fight over the card. */
    private hideTimer: ReturnType<typeof setTimeout> | null = null;

    constructor() {
        const onFloor = (data: { dungeonName: string; floor: number }) => this.show(data);
        EventBus.on(AppEvents.FLOOR_CARD, onFloor);
        inject(DestroyRef).onDestroy(() => {
            EventBus.off(AppEvents.FLOOR_CARD, onFloor);
            if (this.hideTimer) clearTimeout(this.hideTimer);
        });
    }

    private show(data: { dungeonName: string; floor: number }): void {
        const floor = this.trans.instant('story.dungeon.floorCard.floor', {
            floor: data.floor,
        }) as string;
        this.card.set({ dungeon: data.dungeonName, floor });

        // The one announcement, into the log's existing live region.
        this.store.addMessage(
            this.trans.instant('story.dungeon.floorCard.announce', {
                dungeon: data.dungeonName,
                floor: data.floor,
            }) as string,
        );

        if (this.hideTimer) clearTimeout(this.hideTimer);
        this.hideTimer = setTimeout(() => this.card.set(null), this.holdMs);
    }
}
