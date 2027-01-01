import { ChangeDetectionStrategy, Component, ViewEncapsulation } from '@angular/core';

/**
 * The dungeon HUD's frame round its bar (`HudBarShape`, hud-fit.ts): the floor
 * counter on the screen's center line, and where the bar, the party column and
 * the requests stand where the HUD is low on space.
 *
 * It draws nothing: it is these rules, on the frame's own classes. They are a
 * component of their own because the frame's sheet and these together pass the
 * 12 kB anyComponentStyle budget (angular.json). No encapsulation, since the
 * elements are the overlay's: a class is written twice where the overlay's own
 * rule for it has to give way.
 */
@Component({
    selector: 'app-dungeon-bar-layouts',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    encapsulation: ViewEncapsulation.None,
    template: '',
    styles: [
        `
            @use './dungeon-hud-chrome' as chrome;
            @use './dungeon-hud-frame' as *;

            /* What of the screen's edge a tablet's notch and home bar take,
               for a layout of the player's own (hud-arranger.ts) */
            app-dungeon-hud-overlay {
                --dhud-notch-left: env(safe-area-inset-left, 0px);
                --dhud-notch-top: env(safe-area-inset-top, 0px);
                --dhud-notch-right: env(safe-area-inset-right, 0px);
                --dhud-notch-bottom: env(safe-area-inset-bottom, 0px);
            }

            /* Out of a scripted scene's way, as the bar is */
            .hud-frame [data-hud-away] {
                visibility: hidden;
            }

            /* The party panel on the right half: its tab and the queued
               move's ring are on the side that faces the middle */
            .hud-frame .side-wrap.side-wrap.on-right {
                flex-direction: row-reverse;

                .side-collapse {
                    margin-left: 0;
                    margin-right: -1px;
                    border-left: chrome.$frame-width solid var(--dhud-frame-soft);
                    border-right: 0;
                    border-radius: 10px 0 0 10px;
                }

                .queued-ring {
                    left: auto;
                    right: calc(100% + 2px);
                }
            }

            /* The centered counter's half of the row is not the map's
               (hudTopRow): half the box, less half a counter and the gaps. */
            app-dungeon-hud-overlay.centered:not(.phone) {
                --dhud-map-room: calc(var(--ui-box-w, 1920px) / 2 - 160px);
            }

            app-dungeon-hud-overlay.centered.phone {
                --dhud-map-room: calc(var(--ui-box-w, 1000px) / 2 - 130px);
            }

            /* The floor counter on the screen's own center line: its row is
               the whole frame, with equal sides, whatever stands in them.
               HP and Belly give way to it (hudTopRow, data-vitals). */
            .hud-frame.hud-frame.centered:not(.sideways) .pill-slot.pill-slot {
                grid-column: 1 / -1;
                grid-row: 1;
                justify-self: stretch;
                display: grid;
                grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
                align-items: center;
                gap: 6px 10px;
                padding: 0;
                z-index: 1;
            }

            .hud-frame.hud-frame.centered:not(.sideways) .pill-slot.pill-slot app-dungeon-floor-pill {
                grid-area: 1 / 2;
                margin: 0;
                max-width: var(--dhud-pill-max, none);
            }

            .hud-frame.hud-frame.centered:not(.sideways) .pill-slot.pill-slot app-dungeon-vitals {
                grid-area: 1 / 1;
                justify-self: end;
            }

            .hud-frame.hud-frame.centered:is([data-vitals='under-row'], [data-vitals='under-stack']):not(.sideways) .pill-slot.pill-slot app-dungeon-vitals {
                grid-area: 2 / 1 / 3 / -1;
                justify-self: center;
                translate: var(--dhud-vitals-shift, 0) 0;
            }

            .hud-frame.hud-frame.centered.phone:not(.sideways) .pill-slot.pill-slot {
                row-gap: 2px;
            }

            /* On the center line too, and a long line wraps between the sides.
               Contained: a line of two sentences widened the frame, and the
               map and the bar left the screen (2026-12-29). */
            .hud-frame.hud-frame.centered:not(.sideways) .banner-slot.banner-slot {
                --banner-side: calc(var(--dhud-map-inline, 0px) + 8px);
                grid-column: 1 / -1;
                justify-self: stretch;
                contain: inline-size;
                display: grid;
                grid-template-columns: minmax(var(--banner-start, var(--banner-side)), 1fr) minmax(0, auto) minmax(var(--banner-side), 1fr);
            }

            /* Upright, the folded party panel takes less than the map */
            .hud-frame.hud-frame.centered.portrait:not(.sideways) .banner-slot.banner-slot {
                --banner-start: 150px;
            }

            .hud-frame.hud-frame.centered:not(.sideways) .banner-slot.banner-slot app-dungeon-floor-banner {
                grid-column: 2;
            }

            .hud-frame.hud-frame.centered:not(.sideways) .party-region.party-region {
                margin-top: var(--dhud-party-top, 0px);
            }

            /* Beside the bar the log is in its corner, under the party panel */
            .hud-frame.hud-frame.centered:not(.sideways, .phone, .log-over) .party-region.party-region {
                max-height: calc(100% - max(0px, #{$log-block} - #{$gutter} + 8px, #{$bar-under-party}) - var(--dhud-party-top, 0px));
            }

            /* The log's line starts where the bar does, so it is in the party
               panel's way only where the bar is */
            .hud-frame.hud-frame.centered.log-over:not(.sideways, .phone) .party-region.party-region {
                max-height: calc(
                    100% - max(0px, min(#{$log-block} - #{$gutter} + 8px, #{$bar-under-party} * 1000), #{$bar-under-party}) -
                        var(--dhud-party-top, 0px)
                );
            }

            .hud-frame.hud-frame.centered.deck-corners:not(.sideways) .party-region.party-region {
                max-height: calc(100% - max(0px, #{$bar-under-party}) - var(--dhud-party-top, 0px));
            }

            .hud-frame.hud-frame.centered.phone:not(.sideways) .party-region.party-region {
                max-height: calc(
                    min(100% - max(0px, #{$log-block} - #{$phone-gutter} + 8px), var(--dhud-party-bottom, 100%)) -
                        var(--dhud-party-top, 0px)
                );
            }

            .hud-frame.hud-frame.low {
                --dhud-target: var(--ui-target-min, 24px);
            }

            .hud-frame.hud-frame.low {
                --dhud-bar-h: max(140px, calc(2 * var(--bar-button-size, 40px) + 22px));
            }

            .hud-frame.hud-frame.low:has(app-dungeon-quick-items.panel) {
                --dhud-bar-h: max(140px, calc(3 * var(--bar-button-size, 40px) + 22px));
            }

            .hud-frame.hud-frame.low.row-bar {
                --dhud-bar-h: var(--row-height, 76px);
            }

            /* The pad over the picture's corners: the bar stands between the
               stick and the diamond, above START (barBand), as the slim row
               does, and no side panel runs down to L or R. */
            .hud-frame.hud-frame.low.deck-corners:not(.sideways) {
                .bar-slot.bar-slot {
                    margin-left: max(0px, calc(var(--pmd-touch-bar-left, 0px) / var(--ui-scale, 1) - #{$gutter}));
                    margin-right: max(0px, calc(var(--pmd-touch-bar-right, 0px) / var(--ui-scale, 1) - #{$gutter}));
                    margin-bottom: max(0px, calc(var(--pmd-touch-bar-bottom, 0px) / var(--ui-scale, 1) - #{$gutter}));
                    /* Made narrow by its left edge, its right edge stays */
                    padding-left: var(--dhud-bar-given, 0px);
                    justify-content: center;
                }

                .party-region.party-region {
                    max-height: calc(
                        min(
                                var(--pmd-touch-shoulder-room, 50vh) / var(--ui-scale, 1) - #{$gutter},
                                100% - max(0px, min(#{$log-block} - #{$gutter} + 8px, #{$bar-under-party} * 1000), #{$bar-under-party})
                            ) - var(--dhud-party-top, 0px)
                    );
                }
            }

            .hud-frame.hud-frame.low .bottom-bar.bottom-bar {
                height: var(--dhud-bar-h);
                min-height: 0;
            }

            .hud-frame.hud-frame.low .bar-divider.bar-divider {
                margin-block: 8px;
                margin-inline: -2px;
            }

            .hud-frame.hud-frame.low .toolbar-row.toolbar-row {
                margin-bottom: 5px;
            }

            .hud-frame.hud-frame.log-over .bar-slot.bar-slot {
                margin-left: 0;
            }

            /* The log has the strip's left end there, so the Face button and
               the opened requests keep their own places. */
            .hud-frame.hud-frame.log-over .toolbar-row.toolbar-row {
                align-items: flex-end;
            }

            .hud-frame.hud-frame.log-over .requests-slot.requests-slot {
                max-height: 100%;
            }

            /* One slim row: each control on its own, with no panel round them */
            .hud-frame.hud-frame.row-bar .bar-slot.bar-slot {
                grid-template-columns: minmax(0, 1fr);
            }

            .hud-frame.hud-frame.row-bar .bottom-bar.bottom-bar:not([hidden]) {
                gap: calc(2 * var(--ui-real-px, 1px));
                align-items: center;
                height: auto;
                padding: 0;
                border: 0;
                background: none;
                box-shadow: none;
            }

            .hud-frame.hud-frame.row-bar .bar-divider.bar-divider {
                display: none;
            }
        `,
    ],
})
export class DungeonBarLayoutsComponent {}
