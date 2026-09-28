import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';

import { Cafe3dOverlayService } from '../../../../core/services/restaurant/cafe-3d-overlay.service';
import { Cafe3dViewComponent } from '../../../../features/cafe-3d/cafe-3d-view.component';
import { FullViewComponent } from '../full-view/full-view.component';
import { FullViewPanels } from '../full-view/full-view-panels';
import { FullViewPanelsComponent } from '../full-view/full-view-panels.component';

/**
 * Spinda's Café in 3D, full view (owner playtest 2026-09-27: "the entire 3D
 * game is in a dialog again. It should cover the canvas as part of the
 * game"). The kitchen covers the game canvas the way Whiscash Pond's lake
 * does, in the same chrome (`FullViewComponent`: the pane's zoom, the modal
 * gate that stops the walker, the pad claim, the focus trap and focus
 * return, Escape and B), opened through `Cafe3dOverlayService`.
 *
 * three.js keeps its own canvas inside this overlay with Phaser's loop
 * parked (`Cafe3dViewComponent.parkPhaser`) rather than drawing into
 * Phaser's WebGL context: two renderers sharing one context is a large,
 * risky change for no difference a player can see (decided in the ticket).
 *
 * Everything the café used to stack on itself as a CDK dialog — the lobby,
 * the day card, the results, the run summary, the pause menu and its
 * settings and yes/no, the planner — is a panel over the kitchen instead
 * (`FullViewPanels`, provided here so the view and the planning dock under
 * it open into this surface). While a modal panel is up the kitchen and the
 * bar are inert; the planner is docked and leaves the room live.
 *
 * Escape and B: the top panel first (it may refuse — the results wait for
 * an answer), then leave. The kitchen canvas takes Escape itself for the
 * solo pause.
 *
 * The view is behind `@defer`, so three.js stays in the café's lazy chunk.
 */
@Component({
    selector: 'app-cafe-3d-overlay',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [FullViewComponent, FullViewPanelsComponent, Cafe3dViewComponent],
    providers: [FullViewPanels],
    template: `
        <app-full-view class="cafe" labelledBy="cafe3d-title" (dismiss)="onDismiss()">
            <div class="surface" [attr.inert]="panels.blocking() ? '' : null">
                <div class="bar">
                    <div class="bar-info">
                        <h2 id="cafe3d-title" class="title">{{ t('story.restaurant.cafe3d.title') }}</h2>
                        <p class="intro">{{ t('story.restaurant.cafe3d.intro') }}</p>
                    </div>
                    <button type="button" class="pmd-button bar-button leave" (click)="close()">
                        {{ t('story.restaurant.cafe3d.leave') }}
                    </button>
                </div>
                <div class="room">
                    <!-- The one dynamic import site, so three.js stays in the
                         café chunk and is fetched only when the door opens. -->
                    @defer (on immediate) {
                        <app-cafe-3d-view (leave)="close()" />
                    } @loading (minimum 200ms) {
                        <p class="room-status" role="status">{{ t('story.restaurant.cafe3d.loading') }}</p>
                    } @error {
                        <p class="room-status" role="alert">{{ t('story.restaurant.cafe3d.loadFailed') }}</p>
                    }
                </div>
            </div>
            <app-full-view-panels />
        </app-full-view>
    `,
    styles: [
        `
            /* Position, zoom and stacking are the full-view chrome's. */
            :host {
                display: contents;
            }
            .surface {
                flex: 1 1 auto;
                min-height: 0;
                display: flex;
                flex-direction: column;
            }
            .bar {
                flex: 0 0 auto;
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 4px 8px;
                padding: 4px 8px;
                background: var(--hud-panel-bg, rgba(0, 0, 0, 0.8));
                /* A colour, not --pmd-menu-border: that token is a
                   border-IMAGE value (url(...) 8), which makes a border
                   shorthand invalid, so the declaration was dropped and no
                   edge drawn. White at 0.5 over --hud-panel-bg is >= 4.4:1
                   (WCAG 1.4.11); --hud-panel-border, at 0.28, is only 2.4:1. */
                border-bottom: 1px solid rgba(255, 255, 255, 0.5);
            }
            .bar-info {
                flex: 1 1 auto;
                display: flex;
                align-items: baseline;
                flex-wrap: wrap;
                gap: 2px 10px;
                min-width: 0;
            }
            .title {
                margin: 0;
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1.35;
            }
            .intro {
                margin: 0;
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1.35;
                opacity: 0.8;
            }
            /* Never under a 44 x 44 CSS px target for touch (2.5.8 asks 24);
               divided by the zoom, as the kitchen's own buttons are. */
            .bar-button {
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1.35;
                padding: 4px 10px;
                min-width: calc(44px * var(--ui-dialog-zoom-inv, 1));
                min-height: calc(44px * var(--ui-dialog-zoom-inv, 1));
            }
            /* The kitchen takes every pixel under the bar. */
            .room {
                position: relative;
                flex: 1 1 auto;
                min-height: 0;
                display: flex;
                flex-direction: column;
            }
            .room > app-cafe-3d-view {
                flex: 1 1 auto;
                min-height: 0;
            }
            .room-status {
                margin: 8px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.35;
            }
        `,
    ],
})
export class Cafe3dOverlayComponent {
    private readonly cafe = inject(Cafe3dOverlayService);
    private readonly trans = inject(TranslationService);
    protected readonly panels = inject(FullViewPanels);

    constructor() {
        const detach = this.cafe.attach();
        inject(DestroyRef).onDestroy(() => {
            // Anything still waiting on a panel's answer hears "no answer".
            this.panels.closeAll();
            detach();
        });
    }

    /** Leave the café. The view stops the service and wakes Phaser on its way out. */
    close(): Promise<void> {
        return this.cafe.close();
    }

    /** Escape or the pad's B on the surface: the top panel first, then leave. */
    protected onDismiss(): void {
        if (this.panels.cancelTop()) return;
        void this.close();
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
