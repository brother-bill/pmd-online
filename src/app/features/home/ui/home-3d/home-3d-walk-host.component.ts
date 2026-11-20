import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';

import { Home3dWalkHintService } from '../../services/home-3d-walk-hint.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { Home3dWalkService } from '../../services/home-3d-walk.service';
import { Home3dViewComponent } from '../../view-3d/home/home-3d-view.component';
import { INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { HudDockItemDirective } from '../../../../shared/components/overlays/hud-dock/hud-dock-item.directive';
import { View3dHintComponent } from '../view-3d-hint/view-3d-hint.component';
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
 * puts up the one notice (`View3dFallbackNoticeComponent`). No button has to
 * be pressed to get the 2D room back, and none stores 2D.
 */
@Component({
    selector: 'app-home-3d-walk-host',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [HudDockItemDirective, Home3dViewComponent, View3dHintComponent, View3dToggleComponent, View3dChunkFailedComponent,
        View3dFallbackNoticeComponent],
    template: `
        @if (walk.isOpen()) {
            @defer (on immediate) {
                <app-home-3d-view [walk]="true" (ready)="mounted()" (leave)="walk.to2d()" (lostContext)="walk.contextLost()" />
            } @loading {
                <p class="status" role="status">{{ t('story.home.view3d.loading') }}</p>
            } @error {
                <app-view-3d-chunk-failed (failed)="walk.fail('chunk')" />
            }
            <!-- In the HUD dock (#3112), beside the chat's corner item, rather
                 than in the stage's own bottom-right corner where the chat
                 and the house's Decorate sat too. Declared here, outside the
                 view's lazy chunk, so it is there while three.js loads.
                 Named "2D view" alone; the key or pad button in front of it
                 is a hint, and aria-keyshortcuts says the key. The camp's
                 host draws the same switch (app-view-3d-toggle). -->
            <ng-template appHudDockItem [dockOrder]="10">
                <app-view-3d-toggle [name]="t('story.home.view3d.to-2d')" [prompt]="to2dPrompt()"
                    [shortcut]="to2dShortcut()" (toggled)="walk.to2d()" />
            </ng-template>
        }
        @if (walk.isOpen() && hint.visible()) {
            <app-view-3d-hint />
        }
        @if (walk.interrupted()) {
            <app-view-3d-fallback-notice (dismissed)="walk.dismissInterruption()" />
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
    protected readonly hint = inject(Home3dWalkHintService);
    private readonly input = inject(InputDeviceService);
    private readonly bindings = inject(InputBindingsService);
    /** "[J] 2D view" (or "[L3] …" on a pad, the bare words on touch): the toggle's own binding. */
    protected readonly to2dPrompt = computed(() =>
        this.input.boundPrompt(this.t('story.home.view3d.to-2d'), INPUT_ACTIONS.HOME_VIEW_3D),
    );
    protected readonly to2dShortcut = computed(() => {
        const key = this.bindings.keysFor(INPUT_ACTIONS.HOME_VIEW_3D)[0];
        return key ? key.toUpperCase() : null;
    });
    private readonly trans = inject(TranslationService);

    constructor() {
        const detach = this.walk.attach();
        effect(() => {
            if (!this.walk.isOpen()) this.hint.dismiss();
        });
        inject(DestroyRef).onDestroy(() => {
            this.hint.dismiss();
            detach();
        });
    }

    /** The view's successful-mount notification; creation alone is insufficient. */
    protected mounted(): void {
        if (!this.walk.isOpen()) return;
        this.walk.viewReady();
        this.hint.offer();
    }

    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
