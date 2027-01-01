import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewEncapsulation, afterNextRender, effect, inject, input } from '@angular/core';
import { HUD_PARTY_INLINE_END_VAR } from '../../../../shared/components/overlays/hud-dock/hud-dock.service';
import type { SidewaysTrial } from '../../services/sideways-trial/sideways-trial.service';

/** The party panel's right edge, on `:root`: the touch deck is not inside the box the HUD publishes it on. */
const PARTY_END_VAR = '--sideways-trial-party-end';

/**
 * The layouts on trial for a phone on its side (`SidewaysTrialService`), all of
 * their look in one place: it is mounted only while one is on, and deleting
 * this file and the service ends the trial.
 *
 * No encapsulation, since the elements are the HUD's, the touch deck's and the
 * chat's. `:not(#_)` is there for its specificity alone.
 */
@Component({
    selector: 'app-dungeon-sideways-trial',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    encapsulation: ViewEncapsulation.None,
    template: '',
    styles: [
        `
            html:not(#_)[data-sideways-trial] {
                --trial-deck-start: calc(var(--sideways-trial-party-end, 60px) + 8px);

                /* In the HUD, where one CSS px is its own design px */
                .hud-frame.sideways {
                    --trial-text: max(28px, calc(14 * var(--ui-real-px, 1px)));
                    --trial-line: max(calc(24 * var(--ui-real-px, 1px)), calc(1.6 * var(--trial-text)));
                    --trial-card: clamp(calc(46 * var(--ui-real-px, 1px)), 96px, calc(54 * var(--ui-real-px, 1px)));
                    --trial-target: calc(44 * var(--ui-real-px, 1px));
                    --trial-gap: calc(3 * var(--ui-real-px, 1px));
                }

                /* At the foot the row runs on under Y, as far as B */
                .hud-frame.sideways .bar-slot {
                    margin-right: calc(
                        34 * var(--ui-real-px, 1px) + 2 * clamp(48px, 10vh, 64px) / var(--ui-scale, 1) - 8px
                    );
                    margin-bottom: calc(env(safe-area-inset-bottom, 0px) / var(--ui-scale, 1));
                    grid-template-columns: minmax(0, 1fr);
                }

                .hud-frame.sideways .bar-slot .toolbar-row {
                    margin-bottom: 0;
                }

                .hud-frame.sideways .bottom-bar {
                    align-items: flex-end;
                    gap: var(--trial-gap);
                }

                /* Items and Bag beside each other, a finger wide each */
                app-dungeon-quick-items.slim .system {
                    grid-template-rows: auto;
                    gap: var(--trial-gap);
                }

                app-dungeon-quick-items.slim .sys {
                    width: var(--trial-target);
                    height: var(--trial-target);
                }

                app-touch-controls .with-log .start {
                    font-size: max(14px, calc(10px * var(--ui-magnification, 3)));
                }
            }

            html:not(#_):is([data-sideways-trial='a'], [data-sideways-trial='b']) {
                app-dungeon-move-cards.slim {
                    flex: 0 1 auto;
                    min-width: 0;
                }

                app-dungeon-move-cards.slim .cards {
                    gap: var(--trial-gap);
                }

                /* The opened items end left of Y, which the row runs under */
                app-dungeon-quick-items.slim .strip {
                    right: calc(52 * var(--ui-real-px, 1px));
                }

                /* The three buttons are part of the party's column, so HP and
                   Belly keep right of them and wrap where that is too narrow */
                .hud-frame.sideways .party-region {
                    margin-right: calc(192 * var(--ui-real-px, 1px));
                }

                app-touch-controls .with-log :is(.log, .report, .start) {
                    top: calc(4px + env(safe-area-inset-top, 0px));
                    right: auto;
                    bottom: auto;
                    transform: none;
                }

                /* The log's first: the open log starts right of it */
                app-touch-controls .with-log .log {
                    left: var(--trial-deck-start);
                }

                app-touch-controls .with-log .report {
                    left: calc(var(--trial-deck-start) + 50px);
                }

                app-touch-controls .with-log .start {
                    left: calc(var(--trial-deck-start) + 100px);
                }

                /* Right of them, or under them where HP and Belly wrap and the
                   line is that low (the * 1000 is a switch) */
                .log-strip {
                    --beside: clamp(0px, calc((44px - var(--hud-pill-block-end, 30px)) * 1000), 192px);
                    left: calc(var(--trial-deck-start) + var(--beside));
                    width: calc(100vw - var(--trial-deck-start) - var(--beside) - var(--hud-side-log-end, 50vw) - 8px);
                }
            }

            html:not(#_)[data-sideways-trial='a'] {
                app-dungeon-move-cards.slim .card {
                    height: var(--trial-card);
                }

                app-dungeon-quick-items.slim .sys {
                    height: var(--trial-card);
                }
            }

            /* One line: the type, the name and the PP */
            html:not(#_):is([data-sideways-trial='b'], [data-sideways-trial='c']) {
                app-dungeon-move-cards.slim .card {
                    position: relative;
                    flex: 0 1 auto;
                    flex-direction: row;
                    align-items: center;
                    justify-content: flex-start;
                    gap: calc(3 * var(--ui-real-px, 1px));
                    width: auto;
                    height: var(--trial-line);
                    min-height: 0;
                    overflow: visible;
                }

                app-dungeon-move-cards.slim .slim-facts {
                    display: contents;
                }

                app-dungeon-move-cards.slim .type-badge {
                    flex: none;
                    order: -1;
                    margin: 0;
                }

                app-dungeon-move-cards.slim .name {
                    display: block;
                    flex: 0 1 auto;
                    min-width: 0;
                    overflow: hidden;
                    text-overflow: ellipsis;
                    white-space: nowrap;
                    line-height: 1;
                }

                app-dungeon-move-cards.slim :is(.pp, .state) {
                    flex: none;
                    margin-left: auto;
                }
            }

            html:not(#_)[data-sideways-trial='b'] {
                /* Four names on one line need the smallest text there may be */
                app-dungeon-move-cards.slim .card {
                    font-size: var(--trial-text);
                }

                app-dungeon-quick-items.slim .sys {
                    position: relative;
                    height: var(--trial-line);
                    overflow: visible;
                }

                /* A finger presses 44px, up from the foot, where 24 are drawn */
                :is(app-dungeon-move-cards.slim .card, app-dungeon-quick-items.slim .sys)::after {
                    content: '';
                    position: absolute;
                    inset: auto 0 0;
                    height: max(100%, var(--trial-target));
                }
            }

            /* No room for both numbers: what is left */
            @media (max-width: 830px) {
                html:not(#_)[data-sideways-trial='b'] app-dungeon-move-cards.slim .pp-max {
                    display: none;
                }
            }

            html:not(#_)[data-sideways-trial='c'] {
                /* A little left of the middle: Items and Bag stand beside them */
                app-touch-controls .with-log :is(.log, .report, .start) {
                    margin-inline: -20px 20px;
                }

                .hud-frame.sideways .bottom-bar {
                    justify-content: space-between;
                }

                /* To be read, not pressed: L has the moves. Up from the corner. */
                app-dungeon-move-cards.slim .cards {
                    flex-direction: column;
                    align-items: flex-start;
                    justify-content: flex-end;
                    gap: var(--trial-gap);
                    position: absolute;
                    bottom: calc(5 * var(--ui-real-px, 1px));
                    height: auto;
                }

                app-dungeon-move-cards.slim .card {
                    pointer-events: none;
                }

                app-dungeon-move-cards.slim .card:not(.low-pp) {
                    display: none;
                }
            }

            /* Right of START, which stays in the middle */
            html:not(#_)[data-sideways-trial='c'] app-dungeon-quick-items.slim {
                position: fixed;
                left: calc((50vw + 18px + max(84px, 40px * var(--ui-magnification, 3))) / var(--ui-scale, 1));
                bottom: calc((8px + env(safe-area-inset-bottom, 0px)) / var(--ui-scale, 1));
            }
        `,
    ],
})
export class DungeonSidewaysTrialComponent {
    readonly layout = input.required<SidewaysTrial>();

    constructor() {
        const root = inject(DOCUMENT).documentElement;
        const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
        const destroyRef = inject(DestroyRef);
        effect(() => root.setAttribute('data-sideways-trial', this.layout()));
        destroyRef.onDestroy(() => {
            root.removeAttribute('data-sideways-trial');
            root.style.removeProperty(PARTY_END_VAR);
        });
        afterNextRender(() => {
            const box = host.closest<HTMLElement>('#game-container');
            if (!box || typeof MutationObserver === 'undefined') return;
            const copy = () => {
                const end = box.style.getPropertyValue(HUD_PARTY_INLINE_END_VAR);
                if (end && root.style.getPropertyValue(PARTY_END_VAR) !== end) root.style.setProperty(PARTY_END_VAR, end);
            };
            copy();
            const observer = new MutationObserver(copy);
            observer.observe(box, { attributes: true, attributeFilter: ['style'] });
            destroyRef.onDestroy(() => observer.disconnect());
        });
    }
}
