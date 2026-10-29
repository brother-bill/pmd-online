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
        <!-- On a phone, a scripted scene folds the two corners away
             (PhoneLayoutService.hudFolded): they are half the canvas there. -->
        <div class="top-bar" [class.folded]="layout.hudFolded()" [class.phone]="layout.phone()">
            <app-dungeon-status-panel />
            <app-dungeon-minimap />
        </div>
        <!-- Floor-clock warnings (doc 30 §1.3): centred between the status
             panel and the right rail, same chrome as the floor label -->
        <app-dungeon-floor-banner />
        <app-dungeon-ground-menu />
        <app-dungeon-damage-trace />
        <!-- Right rail: round/roam banner + party, then the job tracker
             stacks BELOW them (it used to sit top-left over the status bar) -->
        <div class="right-rail" [class.folded]="layout.hudFolded()" [class.phone]="layout.phone()">
            <app-party-sidebar />
            <app-dungeon-mission-tracker />
        </div>
        } @if (!store.dungeonActive() && store.endReason()) {
        <app-dungeon-result-overlay />
        }
        <!-- Loading title: mounted before dungeonActive; its retained state
             also covers preload before this HUD exists. -->
        <app-dungeon-floor-card />
    `,
    styles: [
        `
            :host {
                display: block;
                position: absolute;
                top: 0;
                left: 0;
                right: 0;
                bottom: 0;
                pointer-events: none;

                /* The dungeon HUD's panel family (#3114). Every panel here
                   and in the children reads these, never a literal, so the
                   status card, the team cards, the map plate, the rail and
                   the job tracker are one frame. Contrast is measured over
                   PURE WHITE (the worst floor): the panel composites to
                   #242a3e there. */
                --dhud-bg: rgba(14, 20, 44, 0.9);
                --dhud-head: rgba(255, 255, 255, 0.08);
                --dhud-plate: rgba(14, 20, 44, 0.7);
                --dhud-edge: rgba(168, 192, 255, 0.55);
                --dhud-frame: 2px solid var(--dhud-edge);
                --dhud-radius: 6px;
                --dhud-drop: 0 2px 0 rgba(0, 0, 0, 0.35);
                --dhud-text: #ffffff;
                --dhud-text-dim: #c6d0e8;
                --dhud-accent: var(--pmd-gold);
                --dhud-track: rgba(0, 0, 0, 0.6);
                --dhud-track-edge: rgba(255, 255, 255, 0.3);
                --dhud-hp: #4fd16b;
                --dhud-hp-mid: #ffb733;
                --dhud-hp-low: #ff5b4f;
                --dhud-belly: #52aaff;
                --dhud-chip-bg: rgba(255, 255, 255, 0.1);
                --dhud-chip-edge: rgba(255, 255, 255, 0.35);
            }

            /* Layout A: a card column down the left edge (leader, then each
               ally), the map on its own plate beside it */
            .top-bar {
                position: absolute;
                top: 16px;
                left: 16px;
                display: flex;
                align-items: flex-start;
                gap: 10px;
            }

            .right-rail {
                position: absolute;
                top: 16px;
                right: 16px;
                width: 230px;
                display: flex;
                flex-direction: column;
                gap: 6px;
            }

            /* On a phone (390x844 upright: a ~1000x460 design box) the
               column and the rail both narrow, and the children compact
               themselves off the same class (:host-context(.phone)) */
            .top-bar.phone {
                top: 8px;
                left: 8px;
                gap: 6px;
            }

            .right-rail.phone {
                top: 8px;
                right: 8px;
                width: 200px;
            }

            /* Hidden, not removed: the panels keep their state, and the
               camera already frames as if they were gone (it reads the same
               signal), so the fade is only for the eye. A fade, not a
               slide: there is no movement for Reduce motion to take out. */
            .top-bar,
            .right-rail {
                transition: opacity 200ms ease-out,
                    visibility 0s linear 0s;
            }

            .top-bar.folded,
            .right-rail.folded {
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
