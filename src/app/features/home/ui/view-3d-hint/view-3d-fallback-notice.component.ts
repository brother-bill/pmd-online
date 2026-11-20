import { ChangeDetectionStrategy, Component, inject, output } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

/**
 * The ONE notice a 3D failure gets, for the room and the camp
 * (`Home3dWalkHostComponent`, `Camp3dWalkHostComponent`): "the 3D view
 * stopped, so this is the 2D view" (owner 2026-11-19: 2D is the last
 * resort). The walk service puts it up once per failure and keeps 3D down
 * for the session, so it never repeats on its own.
 *
 * It is not a dialog and takes no focus: the 2D walker's keys and the pad
 * are heard on the window and must stay live, so it sits at the top of the
 * stage, clear of the walker, and only its own box takes the pointer. Its
 * button dismisses it and stores nothing; leaving the room or the camp
 * takes it down too. A canvas sibling's text (ui-scale.config.ts): one font
 * size off `--ui-magnification`, `em` for the rest, the 44px tap floor in
 * real px.
 */
@Component({
    selector: 'app-view-3d-fallback-notice',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective],
    template: `
        <div class="notice" role="alert">
            <p>{{ t('story.home.view3d.fallback') }}</p>
            <button libGameBtn variant="secondary" type="button" (click)="dismissed.emit()">{{ t('story.home.view3d.fallback-dismiss') }}</button>
        </div>
    `,
    styles: [`
        :host { position: absolute; inset: 0 0 auto 0; display: flex; justify-content: center; pointer-events: none; }
        .notice {
            pointer-events: auto;
            display: flex;
            align-items: center;
            gap: 0.6em;
            margin-top: 0.6em;
            padding: 0.4em 0.8em;
            max-width: min(90%, 36em);
            background: var(--hud-panel-bg);
            color: #fff;
            font-size: max(12px, calc(12px * var(--ui-magnification, 3)));
            line-height: 1.35;
        }
        p { margin: 0; }
        button { flex: 0 0 auto; min-width: 44px; min-height: 44px; }
    `],
})
export class View3dFallbackNoticeComponent {
    readonly dismissed = output<void>();
    private readonly trans = inject(TranslationService);

    protected t(key: string): string {
        const value = this.trans.instant(key);
        return typeof value === 'string' ? value : key;
    }
}
