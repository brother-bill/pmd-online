import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';

import { HudDockService, type HudDockSide } from './hud-dock.service';

/**
 * A lane of the HUD dock drawn inside a full view (`HudDockView`): the chat
 * over Whiscash Pond. The view places it and gives it its room; the lane is
 * only the dock's box for what docks there, so an item means the same in
 * both (the chat's `em`s, its px floors, the buttons' solid fills, which
 * styles.scss gives this host with the dock's).
 *
 * The full view is `zoom`ed by `--ui-magnification` and a docked item is
 * screen space (hud-dock.component.ts, "Sizing"), so styles.scss, where the
 * scale model is applied, takes that zoom back off this host, and the lane
 * restates the dock's one magnified font: the same size on screen, at every
 * UI size, as the panel the player knows from town.
 */
@Component({
    selector: 'app-hud-dock-lane',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [NgTemplateOutlet],
    template: `
        @for (item of items(); track item.id) {
        <div class="hud-dock-item" data-screen-notice-avoid><ng-container [ngTemplateOutlet]="item.template" /></div>
        }
    `,
    styles: [
        `
            :host {
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                min-width: 0;
                min-height: 0;
                pointer-events: none;
                font-family: var(--ui-font-family);
                font-size: max(var(--pmd-hud-text-floor, 12px), calc(12px * var(--ui-magnification, 3)));
                line-height: 1.25;
                color: #fff;
                /* The touch deck is under the view: its room is not this lane's. */
                --pmd-touch-dock-room: 100%;
            }

            .hud-dock-item {
                display: contents;
                pointer-events: auto;
            }
        `,
    ],
})
export class HudDockLaneComponent {
    readonly side = input.required<Extract<HudDockSide, 'view' | 'beside'>>();

    private readonly dock = inject(HudDockService);
    protected readonly items = computed(() => this.dock.items().filter(item => item.side() === this.side()));
}
