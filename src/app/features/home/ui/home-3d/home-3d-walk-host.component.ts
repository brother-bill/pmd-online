import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';

import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { Home3dWalkService } from '../../services/home-3d-walk.service';
import { Home3dViewComponent } from '../../view-3d/home/home-3d-view.component';
import { INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { HudDockItemDirective } from '../../../../shared/components/overlays/hud-dock/hud-dock-item.directive';
import { View3dToggleComponent } from '../view-3d-hint/view-3d-toggle.component';
import { View3dChunkFailedComponent } from '../view-3d-hint/view-3d-chunk-failed.component';
import { View3dFallbackNoticeComponent } from '../view-3d-hint/view-3d-fallback-notice.component';

/**
 * In-place renderer below the HUD, without a modal gate or a pad claim.
 *
 * Every failure falls back by itself (owner 2026-11-19): a chunk that does
 * not download (`@error`), a view that loses its context or cannot mount
 * (`lostContext`), or one that never says it is ready
 * (`Home3dWalkService.viewReady`, the mount deadline) is
 * `Home3dWalkService.fail`, which takes the view down onto the 2D room and
 * puts up the one notice (`View3dFallbackNoticeComponent`). The notice and
 * the dock then offer 3D again.
 *
 * That 2D room is 2D-only (owner 2026-12-21, `View2dOnlyService.room`): the
 * default room, nothing placed, not decoratable. Where the device cannot
 * draw 3D at all the same notice is up once per visit to the house, with
 * "Report a bug" and no retry.
 */
@Component({
    selector: 'app-home-3d-walk-host',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [HudDockItemDirective, Home3dViewComponent, View3dToggleComponent, View3dChunkFailedComponent,
        View3dFallbackNoticeComponent],
    template: `
        @if (walk.isOpen()) {
            @defer (on immediate) {
                <app-home-3d-view [walk]="true" (ready)="mounted()" (leave)="walk.contextLost()" (lostContext)="walk.contextLost()" />
            } @loading {
                <p class="status" role="status">{{ t('story.home.view3d.loading') }}</p>
            } @error {
                <app-view-3d-chunk-failed (failed)="walk.fail('chunk')" />
            }
        } @else if (walk.offered()) {
            <!-- The way out of 2D, where a failed 3D view left the player or the simple camp was chosen. -->
            <ng-template appHudDockItem [dockOrder]="10">
                <app-view-3d-toggle [name]="t('story.home.view3d.to-3d')" [prompt]="to3dPrompt()"
                    [shortcut]="to3dShortcut()" (toggled)="walk.to3d()" />
            </ng-template>
        }
        @if (walk.interrupted()) {
            <app-view-3d-fallback-notice surface="room" [retry]="walk.offered()" (retried)="walk.to3d()" (dismissed)="walk.dismissInterruption()" />
        }
    `,
    styles: [`
        /* Mounted in #game-container, outside every dialog pane and the full
           view, so no ancestor sets a text colour: without this the status,
           alert and view text inherit the browser's black over the stage. */
        :host { position: absolute; inset: 0; display: flex; pointer-events: none; color: #fff; --ui-dialog-zoom-inv: 1; --ui-font-scale: 1; }
        app-home-3d-view { flex: 1; pointer-events: auto; }
        /* The host's own text magnifies the chat widget's way
           (ui-scale.config.ts, the overlay's siblings): one font size off
           --ui-magnification on each block, em for the rest. On the blocks
           rather than the host, so the view's text, which inherits, is not
           pulled up with it. */
        .status { font-size: max(12px, calc(12px * var(--ui-magnification, 3))); line-height: 1.35; }
    `],
})
export class Home3dWalkHostComponent {
    protected readonly walk = inject(Home3dWalkService);
    private readonly input = inject(InputDeviceService);
    private readonly bindings = inject(InputBindingsService);
    /** "[J] 3D view" (or "[L3] …" on a pad, the bare words on touch): the toggle's own binding. */
    protected readonly to3dPrompt = computed(() =>
        this.input.boundPrompt(this.t('story.home.view3d.to-3d'), INPUT_ACTIONS.HOME_VIEW_3D),
    );
    protected readonly to3dShortcut = computed(() => {
        const key = this.bindings.keysFor(INPUT_ACTIONS.HOME_VIEW_3D)[0];
        return key ? key.toUpperCase() : null;
    });
    private readonly trans = inject(TranslationService);

    constructor() {
        const detach = this.walk.attach();
        inject(DestroyRef).onDestroy(() => detach());
    }

    /** The view's successful-mount notification; creation alone is insufficient. */
    protected mounted(): void {
        if (!this.walk.isOpen()) return;
        this.walk.viewReady();
    }

    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
