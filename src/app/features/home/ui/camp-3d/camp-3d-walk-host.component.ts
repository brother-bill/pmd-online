import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, untracked } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';

import { GraphicsSettingsService } from '../../../../core/services/graphics/graphics-settings.service';
import { ModelPrefetchService } from '../../../../core/services/graphics/model-prefetch.service';
import { Camp3dWalkService } from '../../services/camp-3d-walk.service';
import { View2dOnlyService } from '../../services/view-2d-only.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { Camp3dViewComponent } from '../../view-3d/camp/camp-3d-view.component';
import { INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { camp3dPrefetchModelIds } from '../../lib/camp-model-ids';
import { HudDockItemDirective } from '../../../../shared/components/overlays/hud-dock/hud-dock-item.directive';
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
 *   stays out of the main chunk, `camp-3d-chunk.spec.ts`).
 * - **On the way in** (`coming`): nothing is drawn, and the view's code is
 *   fetched while the 2D camp loads.
 * - **In 2D** on a pilot camp (`offered`), after 3D failed or by the
 *   player's choice of the simple camp: the dock's "3D view". J / L3 are the plot scene's, the same way.
 * - **2D-only** (`interrupted`, owner 2026-12-21): the one notice
 *   (`View3dFallbackNoticeComponent`) that the camp is the simple default
 *   one, not decoratable, with "Report a bug". Up once per visit where the
 *   device cannot draw 3D, and once per failure: every failure falls back
 *   by itself (owner 2026-11-19): a chunk that does not download (`@error`),
 *   a view that loses its context or cannot build (`lostContext`), or one
 *   that never says it is ready (`Camp3dWalkService.viewReady`, the mount
 *   deadline) is `Camp3dWalkService.fail`, and then "Try 3D again" is there
 *   too. Dismissing stores nothing (doc 56 §4).
 *
 * While the 2D camp offers 3D, the camp's models are fetched ahead at the
 * video preset's tier (`ModelPrefetchService`, #3531), so the switch finds
 * them here; with every slot a placeholder that asks for nothing.
 *
 * The view itself reports its mount to `Camp3dWalkService.attach`, so
 * `leavePlot` waits for the renderer, not for this host.
 *
 * **The row's keyboard and pad path**: Tab is the browser's everywhere in the
 * game (owner 2026-12-01), so Tab and Shift+Tab reach the row's buttons as
 * they reach any control, and each has a key and a pad route of its own
 * (`CAMP_3D_CAMERA_COMMANDS`, Decorate's F and Y). There was a mode that took
 * focus there and held the walk (F6, ticket 5258); it is gone (owner
 * 2026-12-26: "kind of useless").
 */
@Component({
    selector: 'app-camp-3d-walk-host',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [HudDockItemDirective, Camp3dViewComponent, View3dToggleComponent, View3dChunkFailedComponent,
        View3dFallbackNoticeComponent],
    template: `
        @if (walk.isOpen() || walk.coming()) {
            @defer (when walk.isOpen(); prefetch when walk.coming()) {
                @if (walk.isOpen()) {
                    <app-camp-3d-view (ready)="mounted()" (lostContext)="walk.contextLost()" />
                }
            } @loading {
                <p class="status" role="status">{{ t('story.home.view3d.camp.loading') }}</p>
            } @error {
                <app-view-3d-chunk-failed (failed)="walk.fail('chunk')" />
            }
        } @else if (walk.offered()) {
            <!-- The way out of 2D, where a failed 3D view left the player or the simple camp was chosen. -->
            <ng-template appHudDockItem [dockOrder]="10">
                <app-view-3d-toggle [name]="t('story.home.view3d.to-3d')" [prompt]="to3dPrompt()"
                    [shortcut]="viewShortcut()" (toggled)="walk.to3d()" />
            </ng-template>
        }
        @if (walk.interrupted()) {
            <app-view-3d-fallback-notice surface="camp" [retry]="walk.offered()" (retried)="walk.to3d()" (dismissed)="walk.dismissInterruption()" />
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
    private readonly input = inject(InputDeviceService);
    private readonly bindings = inject(InputBindingsService);
    private readonly trans = inject(TranslationService);
    private readonly graphics = inject(GraphicsSettingsService);
    private readonly prefetch = inject(ModelPrefetchService);
    private readonly document = inject(DOCUMENT);
    private readonly modes = inject(View2dOnlyService);

    constructor() {
        // The camp's HUD and story box wear the home's near-black while it is up (styles.scss).
        const page = this.document.documentElement;
        page.setAttribute('data-pmd-place', '');
        inject(DestroyRef).onDestroy(() => page.removeAttribute('data-pmd-place'));
        effect(() => {
            // Not for the simple camp the player chose: a slow device is spared the download too.
            if (!this.walk.offered() || this.walk.isOpen() || this.modes.simple()) return;
            const tier = this.graphics.settings().modelTier;
            untracked(() => {
                const facts = this.walk.plotFacts();
                if (facts) void this.prefetch.prefetch(camp3dPrefetchModelIds(facts), tier);
            });
        });
    }

    /** The view built the camp and took its input: the mount deadline is met. */
    protected mounted(): void {
        this.walk.viewReady();
    }

    /** "[J] 3D view" (or "[L3] …" on a pad, the bare words on touch): the action's own binding. */
    protected readonly to3dPrompt = computed(() =>
        this.input.boundPrompt(this.t('story.home.view3d.to-3d'), INPUT_ACTIONS.HOME_VIEW_3D),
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
