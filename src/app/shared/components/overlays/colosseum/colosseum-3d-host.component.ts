import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { Colosseum3dViewService } from '../../../../core/services/colosseum/colosseum-3d-view.service';
import { Colosseum3dViewComponent } from '../../../../features/colosseum-3d/colosseum-3d-view.component';

/**
 * The Colosseum's 3D view, in place over the Phaser canvas and under the
 * HUD (mounted by `phaser-game.component.html` before the UI overlay, as the
 * home's walk mode is). No modal gate and no pad claim: the HUD keeps both.
 *
 * The view is behind `@defer`, the only import of `features/colosseum-3d`,
 * so three.js is fetched the first time a player switches to 3D and never
 * before. A chunk that fails to load drops back to 2D with a note, as a
 * lost context does.
 */
@Component({
    selector: 'app-colosseum-3d-host',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, Colosseum3dViewComponent],
    template: `
        @if (view.isOpen()) {
            @defer (on immediate) {
                <app-colosseum-3d-view (lostContext)="view.contextLost()" />
            } @loading (minimum 200ms) {
                <p class="status" role="status">{{ t('story.colosseum.view.loading') }}</p>
            } @error {
                <p class="status" role="alert">{{ t('story.colosseum.view.loadFailed') }}</p>
            }
        }
        @if (view.interrupted()) {
            <div class="note" role="alert">
                <p>{{ t('story.colosseum.view.interrupted') }}</p>
                <button libGameBtn variant="secondary" type="button" (click)="view.dismissInterruption()">
                    {{ t('story.colosseum.view.dismiss') }}
                </button>
            </div>
        }
    `,
    styles: [
        `
            /* Screen space, a sibling of the canvas: no ancestor scale, so
               the host's own text magnifies the chat widget's way
               (ui-scale.config.ts), one font size off --ui-magnification on
               each block and em for the rest. On the blocks, not the host,
               so the view under them is not pulled up with it. */
            :host {
                position: absolute;
                inset: 0;
                display: flex;
                pointer-events: none;
                color: #fff;
                --ui-dialog-zoom-inv: 1;
                --ui-font-scale: 1;
            }
            app-colosseum-3d-view {
                flex: 1;
                pointer-events: auto;
            }
            .status,
            .note {
                font-size: max(12px, calc(12px * var(--ui-magnification, 3)));
                line-height: 1.35;
            }
            .status {
                margin: auto;
                padding: 0.85em 1.15em;
                background: var(--hud-panel-bg);
            }
            .note {
                position: absolute;
                left: 50%;
                top: 9%;
                transform: translateX(-50%);
                max-width: min(46em, calc(100% - 2em));
                display: flex;
                align-items: center;
                gap: 1em;
                padding: 0.85em 1.15em;
                background: var(--hud-panel-bg);
                pointer-events: auto;
            }
            .note p {
                margin: 0;
            }
            button {
                min-width: 44px;
                min-height: 44px;
            }
        `,
    ],
})
export class Colosseum3dHostComponent {
    protected readonly view = inject(Colosseum3dViewService);
    private readonly trans = inject(TranslationService);

    constructor() {
        const detach = this.view.attach();
        inject(DestroyRef).onDestroy(detach);
    }

    protected t(key: string): string {
        const value = this.trans.instant(key);
        return typeof value === 'string' ? value : key;
    }
}
