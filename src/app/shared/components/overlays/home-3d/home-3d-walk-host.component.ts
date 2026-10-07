import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';

import { Home3dWalkService } from '../../../../core/services/home/home-3d-walk.service';
import { Home3dViewComponent } from '../../../../features/home-3d/home-3d-view.component';

/** In-place renderer below the HUD, without a modal gate or a pad claim. */
@Component({
    selector: 'app-home-3d-walk-host',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [Home3dViewComponent],
    template: `
        @if (walk.isOpen()) {
            @defer (on immediate) {
                <app-home-3d-view [walk]="true" (leave)="walk.to2d()" (lostContext)="walk.contextLost()" />
            } @loading {
                <p role="status">{{ t('story.home.view3d.loading') }}</p>
            } @error {
                <p role="alert">{{ t('story.home.view3d.load-failed') }}</p>
                <button class="pmd-button" type="button" (click)="walk.to2d()">{{ t('story.home.view3d.to-2d') }}</button>
            }
        }
        @if (walk.interrupted()) {
            <div class="interrupted" role="alert">
                <p>{{ t('story.home.view3d.interrupted') }}</p>
                <button class="pmd-button" type="button" (click)="walk.to2d()">{{ t('story.home.view3d.to-2d') }}</button>
            </div>
        }
    `,
    styles: [`
        :host { position: absolute; inset: 0; display: flex; pointer-events: none; --ui-dialog-zoom-inv: 1; --ui-font-scale: 1; }
        app-home-3d-view { flex: 1; pointer-events: auto; }
        .interrupted { pointer-events: auto; margin: auto; background: var(--hud-panel-bg); padding: 12px; line-height: 1.35; }
        button { min-width: 44px; min-height: 44px; }
    `],
})
export class Home3dWalkHostComponent {
    protected readonly walk = inject(Home3dWalkService);
    private readonly trans = inject(TranslationService);

    constructor() {
        const detach = this.walk.attach();
        inject(DestroyRef).onDestroy(detach);
    }

    protected t(key: string): string {
        const value = this.trans.instant(key);
        return typeof value === 'string' ? value : key;
    }
}
