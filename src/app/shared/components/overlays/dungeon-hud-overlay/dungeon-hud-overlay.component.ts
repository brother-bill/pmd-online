import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system';
import { DungeonStatusPanelComponent } from './dungeon-status-panel.component';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { DungeonMinimapComponent } from './dungeon-minimap.component';
import { DungeonResultOverlayComponent } from './dungeon-result-overlay.component';
import { DungeonDamageTraceComponent } from './dungeon-damage-trace.component';
import { PartySidebarComponent } from './party-sidebar.component';
import { DungeonMissionTrackerComponent } from './dungeon-mission-tracker.component';
import { DungeonFloorCardComponent } from './dungeon-floor-card.component';
import { DungeonFloorBannerComponent } from './dungeon-floor-banner.component';
import { PhoneLayoutService } from '../../../../core/services/phone-layout/phone-layout.service';

@Component({
    selector: 'app-dungeon-hud-overlay',
    standalone: true,
    imports: [
        DungeonStatusPanelComponent,
        DungeonGroundMenuComponent,
        DungeonMinimapComponent,
        DungeonResultOverlayComponent,
        DungeonDamageTraceComponent,
        PartySidebarComponent,
        DungeonMissionTrackerComponent,
        DungeonFloorCardComponent,
        DungeonFloorBannerComponent,
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (store.dungeonActive()) {
        <!-- Layout B of #3114 (owner 2026-10-29), as regions: the leader
             cluster across the top, the map under it, the floor banner
             between the map and the rail, and the rail down the right. This
             component owns WHERE each piece sits; each piece draws itself
             (_dungeon-hud-chrome.scss), so a new piece nests inside the
             component it belongs to rather than being added here.
             .phone is the hook the children compact on
             (:host-context(.phone)). On a phone a scripted scene folds the
             leader, the map and the rail away (PhoneLayoutService.hudFolded):
             they are half the canvas there. -->
        <div class="hud-frame" [class.phone]="layout.phone()">
            <div class="hud-region leader-region" [class.folded]="layout.hudFolded()">
                <app-dungeon-status-panel />
            </div>
            <div class="hud-region map-slot" [class.folded]="layout.hudFolded()">
                <app-dungeon-minimap />
            </div>
            <!-- Floor-clock warnings (doc 30 §1.3), under the leader strip
                 and centred between the map and the rail -->
            <div class="hud-region banner-slot">
                <app-dungeon-floor-banner />
            </div>
            <!-- Round/roam banner and party, then the job tracker under them -->
            <div class="hud-region rail-region" [class.folded]="layout.hudFolded()">
                <app-party-sidebar />
                <app-dungeon-mission-tracker />
            </div>
        </div>
        <app-dungeon-ground-menu />
        <app-dungeon-damage-trace />
        } @if (!store.dungeonActive() && store.endReason()) {
        <app-dungeon-result-overlay />
        }
        <!-- Loading title: mounted before dungeonActive; its retained state
             also covers preload before this HUD exists. -->
        <app-dungeon-floor-card />
    `,
    styles: [
        `
            /* Design space (inside .overlay-wrapper): raw 1920x1080 px, the
               box is --ui-box-w x --ui-box-h, and nothing here sets a font. */
            $gutter: 16px;
            $phone-gutter: 8px;
            $rail-width: 260px;
            $phone-rail-width: 200px;
            $chip-room: 12px;
            /* How far the bottom-right HUD dock (the chat's resting log and
               its open button, app-hud-dock) reaches into the canvas, in
               design px. The dock publishes it in SCREEN px on
               #game-container (HUD_DOCK_BLOCK_SIZE_VAR, hud-dock.service.ts);
               over --ui-scale it is design px. 0 when the dock sits outside
               the canvas (a portrait phone). */
            $dock-reach: calc(var(--hud-dock-block-size, 0px) / var(--ui-scale, 1));

            :host {
                display: block;
                position: absolute;
                top: 0;
                left: 0;
                right: 0;
                bottom: 0;
                pointer-events: none;
            }

            /*
             * The regions, on one grid inside the gutter:
             *
             *     leader leader rail
             *     map    banner rail
             *
             * The leader cluster runs from the left edge to the rail, so
             * however wide the strip grows it stops short of the rail and
             * wraps instead. The map's column is as wide as the map; the
             * banner takes what is left between it and the rail, so the two
             * can never overlap. The frame stops above the dock's reach,
             * which keeps the chat's corner clear at every size.
             */
            .hud-frame {
                position: absolute;
                top: $gutter;
                left: $gutter;
                right: $gutter;
                bottom: calc(#{$gutter} + #{$dock-reach});
                display: grid;
                grid-template-columns: auto minmax(0, 1fr) $rail-width;
                grid-template-rows: auto minmax(0, 1fr);
                grid-template-areas:
                    'leader leader rail'
                    'map banner rail';
                column-gap: 10px;
                row-gap: 8px;
                align-items: start;
                justify-items: start;
            }

            .leader-region {
                grid-area: leader;
                min-width: 0;
                max-width: 100%;
            }

            .map-slot {
                grid-area: map;
                min-height: 0;
                max-height: 100%;
                overflow: hidden;
            }

            .banner-slot {
                grid-area: banner;
                justify-self: stretch;
            }

            /* The rail never runs into the dock: it is bounded by the frame
               and clips what does not fit. When a long party and a job list
               do not fit, the job tracker gives way first (it shrinks a
               thousand times faster), then the party's last cards. The
               negative margin and the padding give back the room above the
               rail, where the sync chip rides half over the turn banner's
               top edge (party-sidebar's .sync-chip), so the clip spares it. */
            .rail-region {
                grid-area: rail;
                justify-self: stretch;
                display: flex;
                flex-direction: column;
                gap: 6px;
                min-height: 0;
                max-height: 100%;
                overflow: hidden;
                margin-top: -$chip-room;
                padding-top: $chip-room;
            }

            .rail-region > * {
                min-height: 0;
            }

            .rail-region > app-dungeon-mission-tracker {
                flex-shrink: 1000;
                overflow: hidden;
            }

            /* Phone (a ~1000x460 design box held upright): a narrower
               gutter and rail; the children compact themselves. */
            .hud-frame.phone {
                top: $phone-gutter;
                left: $phone-gutter;
                right: $phone-gutter;
                bottom: calc(#{$phone-gutter} + #{$dock-reach});
                grid-template-columns: auto minmax(0, 1fr) $phone-rail-width;
                column-gap: 8px;
                row-gap: 6px;
            }

            /* A touch screen held sideways anchors the dock to the TOP right
               instead (the virtual diamond owns the bottom-right), and its
               reach is measured from that edge: the rail starts under it.
               Same query as TOUCH_DEVICE_QUERY. */
            @media (hover: none) and (pointer: coarse) and (orientation: landscape) {
                .hud-frame {
                    bottom: $gutter;
                }

                .hud-frame.phone {
                    bottom: $phone-gutter;
                }

                .rail-region {
                    margin-top: calc(#{$dock-reach} - #{$chip-room});
                    max-height: calc(100% - #{$dock-reach});
                }
            }

            /* Hidden, not removed: the panels keep their state, and the
               camera already frames as if they were gone (it reads the same
               signal), so the fade is only for the eye. A fade, not a
               slide: there is no movement for Reduce motion to take out. */
            .hud-region {
                transition: opacity 200ms ease-out,
                    visibility 0s linear 0s;
            }

            .hud-region.folded {
                opacity: 0;
                visibility: hidden;
                transition: opacity 200ms ease-out,
                    visibility 0s linear 200ms;
            }
        `,
    ],
})
export class DungeonHudOverlayComponent {
    protected readonly store = inject(DungeonTurnStore);
    protected readonly layout = inject(PhoneLayoutService);
}
