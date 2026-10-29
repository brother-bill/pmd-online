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
        <div class="top-bar" [class.folded]="layout.hudFolded()">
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
        <div class="right-rail" [class.folded]="layout.hudFolded()">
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
            }

            .top-bar {
                position: absolute;
                top: 16px;
                left: 16px;
                display: flex;
                align-items: flex-start;
                gap: 8px;
            }

            .right-rail {
                position: absolute;
                top: 16px;
                right: 16px;
                width: 170px;
                display: flex;
                flex-direction: column;
                gap: 6px;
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
