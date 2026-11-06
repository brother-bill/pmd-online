import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { LibIconComponent } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { View3dTouchService } from '../../../../core/services/touch-device/view-3d-touch.service';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';

/** How long the hint takes to fade once a pinch has zoomed, ms (none under reduced motion). */
export const PINCH_HINT_FADE_MS = 600;

/**
 * The 3D views' pinch hint (owner 2026-11-06): on a touch device zoom is a
 * pinch, with no buttons, so a small two-finger icon sits by the camera
 * controls until the player has pinched once (`View3dTouchService`), then
 * fades and is gone for good on that device. The camp and the lake both
 * mount it, and only on a touch device.
 *
 * It is an image named "Pinch to zoom" (1.1.1), not a control: nothing to
 * focus, and taps pass through it to the scene. The fade is opacity alone,
 * and with reduced motion (the OS's or the game's) it simply goes.
 *
 * Sized in `em` off the host's font size, which the view sets.
 */
@Component({
    selector: 'app-view-3d-pinch-hint',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibIconComponent],
    template: `
        @if (state() !== 'gone') {
            <span class="hint" role="img" [class.fading]="state() === 'fading'" [class.instant]="ui.reduceMotion()"
                [attr.aria-label]="t('story.home.view3d.camera.pinch-hint')"
                [attr.title]="t('story.home.view3d.camera.pinch-hint')"><lib-icon name="pinch" /></span>
        }
    `,
    styles: [`
        :host { display: inline-flex; pointer-events: none; }
        .hint {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 1.9em;
            height: 1.9em;
            box-sizing: border-box;
            border-radius: 50%;
            background: rgba(11, 22, 51, 0.72);
            border: 1px solid var(--dhud-frame-soft, rgba(140, 176, 255, 0.45));
            color: var(--pmd-gold, #ffd76a);
            opacity: 1;
            transition: opacity 600ms ease-out;
        }
        .hint lib-icon { font-size: 1.25em; }
        .hint.fading { opacity: 0; }
        .hint.instant { transition: none; }
        @media (prefers-reduced-motion: reduce) { .hint { transition: none; } }
    `],
})
export class View3dPinchHintComponent {
    private readonly touch = inject(View3dTouchService);
    private readonly trans = inject(TranslationService);
    protected readonly ui = inject(UiSettingsService);

    /** Shown until a pinch, then fading, then gone; a device that has pinched before starts gone. */
    protected readonly state = signal<'shown' | 'fading' | 'gone'>(this.touch.pinchLearned() ? 'gone' : 'shown');

    constructor() {
        let timer: ReturnType<typeof setTimeout> | null = null;
        effect(() => {
            if (!this.touch.pinchLearned()) return;
            untracked(() => {
                if (this.state() !== 'shown') return;
                if (this.ui.reduceMotion()) {
                    this.state.set('gone');
                    return;
                }
                this.state.set('fading');
                timer = setTimeout(() => this.state.set('gone'), PINCH_HINT_FADE_MS);
            });
        });
        inject(DestroyRef).onDestroy(() => {
            if (timer !== null) clearTimeout(timer);
        });
    }

    protected t(key: string): string {
        const value = this.trans.instant(key);
        return typeof value === 'string' ? value : key;
    }
}
