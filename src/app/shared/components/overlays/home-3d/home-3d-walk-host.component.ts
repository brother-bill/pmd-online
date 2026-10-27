import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';

import { Home3dWalkHintService } from '../../../../core/services/home/home-3d-walk-hint.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { Home3dWalkService } from '../../../../core/services/home/home-3d-walk.service';
import { Home3dViewComponent } from '../../../../features/home-3d/home-3d-view.component';
import { INPUT_ACTIONS } from '../../../config/input-bindings.config';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/** In-place renderer below the HUD, without a modal gate or a pad claim. */
@Component({
    selector: 'app-home-3d-walk-host',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, Home3dViewComponent],
    template: `
        @if (walk.isOpen()) {
            @defer (on immediate) {
                <app-home-3d-view [walk]="true" (ready)="mounted()" (leave)="walk.to2d()" (lostContext)="walk.contextLost()" />
            } @loading {
                <p role="status">{{ t('story.home.view3d.loading') }}</p>
            } @error {
                <p role="alert">{{ t('story.home.view3d.load-failed') }}</p>
                <button libGameBtn variant="secondary" type="button" (click)="walk.to2d()">{{ t('story.home.view3d.to-2d') }}</button>
            }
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
        .interrupted { pointer-events: auto; margin: auto; background: var(--hud-panel-bg); padding: 12px; line-height: 1.35; }
        .walk-hint { position: absolute; left: 12px; bottom: 12px; max-width: min(420px, calc(100% - 24px)); display: flex; align-items: center; gap: 8px; padding: 8px 12px; background: var(--hud-panel-bg); color: var(--pmd-gold); pointer-events: auto; line-height: 1.35; }
        .walk-hint p { margin: 0; }
        button { min-width: 44px; min-height: 44px; }
    `],
})
export class Home3dWalkHostComponent {
    protected readonly walk = inject(Home3dWalkService);
    protected readonly hint = inject(Home3dWalkHintService);
    private readonly input = inject(InputDeviceService);
    protected readonly hintText = computed(() => {
        const binding = this.input.binding(INPUT_ACTIONS.HOME_VIEW_3D);
        return binding
            ? this.t('story.home.view3d.walk-hint-binding', { binding })
            : this.t('story.home.view3d.walk-hint-chip');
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
