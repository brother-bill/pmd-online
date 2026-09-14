import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system';
import { DungeonStatusPanelComponent } from './dungeon-status-panel.component';
import { DungeonMessageLogComponent } from './dungeon-message-log.component';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { DungeonMinimapComponent } from './dungeon-minimap.component';
import { DungeonResultOverlayComponent } from './dungeon-result-overlay.component';
import { DungeonDamageTraceComponent } from './dungeon-damage-trace.component';
import { PartySidebarComponent } from './party-sidebar.component';
import { DungeonMissionTrackerComponent } from './dungeon-mission-tracker.component';
import { DungeonFloorCardComponent } from './dungeon-floor-card.component';
import { DungeonFloorBannerComponent } from './dungeon-floor-banner.component';

@Component({
    selector: 'app-dungeon-hud-overlay',
    standalone: true,
    imports: [
        DungeonStatusPanelComponent,
        DungeonMessageLogComponent,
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
        <div class="top-bar">
            <app-dungeon-status-panel />
            <app-dungeon-minimap />
        </div>
        <!-- Floor-clock warnings (doc 30 §1.3): centred between the status
             panel and the right rail, same chrome as the floor label -->
        <app-dungeon-floor-banner />
        <app-dungeon-message-log />
        <app-dungeon-ground-menu />
        <app-dungeon-damage-trace />
        <!-- Right rail: round/roam banner + party, then the job tracker
             stacks BELOW them (it used to sit top-left over the status bar) -->
        <div class="right-rail">
            <app-party-sidebar />
            <app-dungeon-mission-tracker />
        </div>
        } @if (!store.dungeonActive() && store.endReason()) {
        <app-dungeon-result-overlay />
        }
        <!-- Floor-entry card: centred over everything, for ~1.2s. Mounted
             UNCONDITIONALLY — the scene emits FLOOR_CARD while it stages the
             first floor, which is before dungeonActive() flips, and a
             component inside that @if would not exist yet to hear it. It
             renders nothing until a card is showing. -->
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
        `,
    ],
})
export class DungeonHudOverlayComponent {
    protected readonly store = inject(DungeonTurnStore);
}
