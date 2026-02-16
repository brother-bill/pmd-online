import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system';
import { DungeonStatusPanelComponent } from './dungeon-status-panel.component';
import { DungeonMessageLogComponent } from './dungeon-message-log.component';
import { DungeonGroundMenuComponent } from './dungeon-ground-menu.component';
import { DungeonMinimapComponent } from './dungeon-minimap.component';
import { DungeonResultOverlayComponent } from './dungeon-result-overlay.component';

@Component({
    selector: 'app-dungeon-hud-overlay',
    standalone: true,
    imports: [
        DungeonStatusPanelComponent,
        DungeonMessageLogComponent,
        DungeonGroundMenuComponent,
        DungeonMinimapComponent,
        DungeonResultOverlayComponent,
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (store.dungeonActive()) {
            <app-dungeon-status-panel />
            <app-dungeon-minimap />
            <app-dungeon-message-log />
            <app-dungeon-ground-menu />
        }
        @if (!store.dungeonActive() && store.endReason()) {
            <app-dungeon-result-overlay />
        }
    `,
    styles: [`
        :host {
            display: block;
            position: absolute;
            top: 0;
            left: 0;
            right: 0;
            bottom: 0;
            pointer-events: none;
        }
    `],
})
export class DungeonHudOverlayComponent {
    protected readonly store = inject(DungeonTurnStore);
}
