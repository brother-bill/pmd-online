import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';

import { Home3dWalkHintService } from '../../../../core/services/home/home-3d-walk-hint.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { Home3dWalkService } from '../../../../core/services/home/home-3d-walk.service';
import { Home3dViewComponent } from '../../../../features/home-3d/home-3d-view.component';
import { INPUT_ACTIONS } from '../../../config/input-bindings.config';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { HudDockItemDirective } from '../hud-dock/hud-dock-item.directive';

/** In-place renderer below the HUD, without a modal gate or a pad claim. */
@Component({
    selector: 'app-home-3d-walk-host',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, HudDockItemDirective, Home3dViewComponent],
    template: `
        @if (walk.isOpen()) {
            @defer (on immediate) {
                <app-home-3d-view [walk]="true" (ready)="mounted()" (leave)="walk.to2d()" (lostContext)="walk.contextLost()" />
            } @loading {
                <p class="status" role="status">{{ t('story.home.view3d.loading') }}</p>
            } @error {
                <p class="status" role="alert">{{ t('story.home.view3d.load-failed') }}</p>
                <button libGameBtn variant="secondary" type="button" (click)="walk.to2d()">{{ t('story.home.view3d.to-2d') }}</button>
            }
            <!-- In the HUD dock (#3112), beside the chat's corner item, rather
                 than in the stage's own bottom-right corner where the chat
                 and the house's Decorate sat too. Declared here, outside the
                 view's lazy chunk, so it is there while three.js loads.
                 Named "2D view" alone; the key or pad button in front of it
                 is a hint, and aria-keyshortcuts says the key. -->
            <ng-template appHudDockItem [dockOrder]="10">
                <span class="walk-dock"><button type="button" libGameBtn variant="secondary" class="walk-toggle"
                    [attr.aria-label]="t('story.home.view3d.to-2d')"
                    [attr.aria-keyshortcuts]="to2dShortcut()"
                    (click)="walk.to2d()">{{ to2dPrompt() }}</button></span>
            </ng-template>
        }
        @if (walk.isOpen() && hint.visible()) {
            <aside class="walk-hint">
                <p role="status" aria-live="polite" aria-atomic="true">{{ hintText() }}</p>
                <button libGameBtn variant="secondary" type="button" (click)="hint.dismiss()"
                    [attr.aria-label]="t('story.home.view3d.walk-hint-dismiss')">{{ t('story.home.view3d.walk-hint-dismiss') }}</button>
            </aside>
        }
        @if (walk.interrupted()) {
            <div class="interrupted" role="alert">
                <p>{{ t('story.home.view3d.interrupted') }}</p>
                <button libGameBtn variant="secondary" type="button" (click)="walk.dismissInterruption()">{{ t('story.home.view3d.to-2d') }}</button>
            </div>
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
        .status, .interrupted, .walk-hint { font-size: max(12px, calc(12px * var(--ui-magnification, 3))); line-height: 1.35; }
        .interrupted { pointer-events: auto; margin: auto; background: var(--hud-panel-bg); padding: 1em; }
        .walk-hint { position: absolute; left: 1em; bottom: 1em; max-width: min(35em, calc(100% - 2em)); display: flex; align-items: center; gap: 0.65em; padding: 0.65em 1em; background: var(--hud-panel-bg); color: var(--pmd-gold); pointer-events: auto; }
        .walk-hint p { margin: 0; }
        button { min-width: 44px; min-height: 44px; }
        /* In the HUD dock (hud-dock.component.ts): screen space off the
           dock's one magnified font size, so em for the box and real px only
           for the 2.5.8 floor (the rule above). The house's Decorate beside
           it (home-editor .dock-button) is the same box, so the row is one
           height; the line height is the dock's own. */
        .walk-toggle { padding: 0.3em 0.7em; border-radius: 0.25em; border-width: max(1px, 0.03em); }
        /* The view's stage-tools fill, at a specificity the lib's hover wash
           cannot beat: the translucent default sits over the room itself,
           which may be papered light. */
        .walk-dock .walk-toggle { background: #101722; }
    `],
})
export class Home3dWalkHostComponent {
    protected readonly walk = inject(Home3dWalkService);
    protected readonly hint = inject(Home3dWalkHintService);
    private readonly input = inject(InputDeviceService);
    private readonly bindings = inject(InputBindingsService);
    protected readonly hintText = computed(() => {
        const binding = this.input.binding(INPUT_ACTIONS.HOME_VIEW_3D);
        return binding
            ? this.t('story.home.view3d.walk-hint-binding', { binding })
            : this.t('story.home.view3d.walk-hint-chip');
    });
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
        if (this.walk.isOpen()) this.hint.offer();
    }

    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
