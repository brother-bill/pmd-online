import { ChangeDetectionStrategy, Component, computed, effect, inject, untracked } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';

import { GraphicsSettingsService } from '../../../../core/services/graphics/graphics-settings.service';
import { Home3dWalkHintService } from '../../services/home-3d-walk-hint.service';
import { ModelPrefetchService } from '../../../../core/services/graphics/model-prefetch.service';
import { Camp3dWalkService } from '../../services/camp-3d-walk.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { Camp3dViewComponent } from '../../view-3d/camp/camp-3d-view.component';
import { INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { camp3dPrefetchModelIds } from '../../lib/camp-model-ids';
import { HudDockItemDirective } from '../../../../shared/components/overlays/hud-dock/hud-dock-item.directive';
import { View3dHintComponent } from '../view-3d-hint/view-3d-hint.component';
import { View3dToggleComponent } from '../view-3d-hint/view-3d-toggle.component';
import { View3dChunkFailedComponent } from '../view-3d-hint/view-3d-chunk-failed.component';
import { View3dFallbackNoticeComponent } from '../view-3d-hint/view-3d-fallback-notice.component';

/**
 * The camp's 3D view, in place below the HUD (ticket #3303, B3D-10) —
 * `Home3dWalkHostComponent`'s shape for the outdoor plot, with no modal
 * gate and no pad claim. `phaser-game.component.html` mounts it while the
 * camp is offered in 3D, shown in 3D, or interrupted.
 *
 * - **In 3D** (`isOpen`): the view, behind this file's ONE @defer (three.js
 *   stays out of the main chunk, `camp-3d-chunk.spec.ts`), and the dock's
 *   "2D view", declared here so it is there while the chunk loads, and,
 *   once the view has mounted, the house's one-time "Press J … to return
 *   to 2D" (`View3dHintComponent`, `Home3dWalkHintService`).
 * - **In 2D** on a pilot camp (`offered`): the dock's "3D view (preview)",
 *   the touch way in. J / L3 are the plot scene's, both ways.
 * - **Fallen back** (`interrupted`): the one notice a failure gets
 *   (`View3dFallbackNoticeComponent`). Every failure falls back by itself
 *   (owner 2026-11-19): a chunk that does not download (`@error`), a view
 *   that loses its context or cannot build (`lostContext`), or one that
 *   never says it is ready (`Camp3dWalkService.viewReady`, the mount
 *   deadline) is `Camp3dWalkService.fail`. The notice's button only
 *   dismisses it; nothing is stored (doc 56 §4).
 *
 * While the 2D camp offers 3D, the camp's models are fetched ahead at the
 * video preset's tier (`ModelPrefetchService`, #3531), so the switch finds
 * them here; with every slot a placeholder that asks for nothing.
 *
 * The view itself reports its mount to `Camp3dWalkService.attach`, so
 * `leavePlot` waits for the renderer, not for this host.
 */
@Component({
    selector: 'app-camp-3d-walk-host',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [HudDockItemDirective, Camp3dViewComponent, View3dHintComponent, View3dToggleComponent, View3dChunkFailedComponent,
        View3dFallbackNoticeComponent],
    template: `
        @if (walk.isOpen()) {
            @defer (on immediate) {
                <app-camp-3d-view (ready)="mounted()" (lostContext)="walk.contextLost()" />
            } @loading {
                <p class="status" role="status">{{ t('story.home.view3d.camp.loading') }}</p>
            } @error {
                <app-view-3d-chunk-failed (failed)="walk.fail('chunk')" />
            }
            <!-- The HUD dock's slot 10 (hud-dock.service.ts), the room walk
                 view's "2D view" slot: the two are never up at once. Named
                 "2D view" alone; the key or pad button in front of it is a
                 hint, and aria-keyshortcuts says the key. The house's walk
                 host draws the same switch (app-view-3d-toggle). -->
            <ng-template appHudDockItem [dockOrder]="10">
                <app-view-3d-toggle [name]="t('story.home.view3d.to-2d')" [prompt]="to2dPrompt()"
                    [shortcut]="viewShortcut()" (toggled)="walk.to2d()" />
            </ng-template>
            <!-- The house's one-time "Press J … to return to 2D", the same
                 component and the same once-a-device record. -->
            @if (hint.visible()) {
                <app-view-3d-hint />
            }
        } @else if (walk.offered()) {
            <ng-template appHudDockItem [dockOrder]="10">
                <app-view-3d-toggle [name]="t('story.home.view3d.camp.to-3d')" [prompt]="to3dPrompt()"
                    [shortcut]="viewShortcut()" (toggled)="walk.to3d()" />
            </ng-template>
        }
        @if (walk.interrupted()) {
            <app-view-3d-fallback-notice (dismissed)="walk.dismissInterruption()" />
        }
    `,
    styles: [`
        /* Mounted in #game-container, outside every dialog pane and the full
           view, so no ancestor sets a text colour: without this the status
           and alert inherit the browser's black over the stage. The host
           lets every pointer through to the 2D camp underneath unless it
           draws something there. */
        :host { position: absolute; inset: 0; display: flex; pointer-events: none; color: #fff; }
        app-camp-3d-view { flex: 1; pointer-events: auto; }
        /* The host's own text magnifies the chat widget's way
           (ui-scale.config.ts, the canvas siblings): one font size off
           --ui-magnification on each block, em for the rest. On the blocks
           rather than the host, so the view, which magnifies its own, is
           not pulled up twice. */
        .status { font-size: max(12px, calc(12px * var(--ui-magnification, 3))); line-height: 1.35; margin: auto; }
    `],
})
export class Camp3dWalkHostComponent {
    protected readonly walk = inject(Camp3dWalkService);
    protected readonly hint = inject(Home3dWalkHintService);
    private readonly input = inject(InputDeviceService);
    private readonly bindings = inject(InputBindingsService);
    private readonly trans = inject(TranslationService);
    private readonly graphics = inject(GraphicsSettingsService);
    private readonly prefetch = inject(ModelPrefetchService);

    constructor() {
        effect(() => {
            if (!this.walk.offered() || this.walk.isOpen()) return;
            const tier = this.graphics.settings().modelTier;
            untracked(() => {
                const facts = this.walk.plotFacts();
                if (facts) void this.prefetch.prefetch(camp3dPrefetchModelIds(facts), tier);
            });
        });
    }

    /** The view built the camp and took its input: the mount deadline is met, and the hint may show. */
    protected mounted(): void {
        this.walk.viewReady();
        this.hint.offer();
    }

    /** "[J] 2D view" (or "[L3] …" on a pad, the bare words on touch): the toggle's own binding. */
    protected readonly to2dPrompt = computed(() =>
        this.input.boundPrompt(this.t('story.home.view3d.to-2d'), INPUT_ACTIONS.HOME_VIEW_3D),
    );
    /** "[J] 3D view (preview)", the same way. */
    protected readonly to3dPrompt = computed(() =>
        this.input.boundPrompt(this.t('story.home.view3d.camp.to-3d'), INPUT_ACTIONS.HOME_VIEW_3D),
    );
    protected readonly viewShortcut = computed(() => {
        this.bindings.bindings();
        const key = this.bindings.keysFor(INPUT_ACTIONS.HOME_VIEW_3D)[0];
        return key ? key.toUpperCase() : null;
    });

    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
