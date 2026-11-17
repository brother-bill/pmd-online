import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { VIEW_3D_PINCH_LEARNED_KEY, View3dTouchService } from '../../../../core/services/touch-device/view-3d-touch.service';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { keyEchoTranslation } from '../../../../../testing/fakes/translation';
import { PINCH_HINT_FADE_MS, View3dPinchHintComponent } from './view-3d-pinch-hint.component';

function render(reduceMotion = false) {
    TestBed.configureTestingModule({
        imports: [View3dPinchHintComponent],
        providers: [
            { provide: TranslationService, useValue: keyEchoTranslation() },
            { provide: UiSettingsService, useValue: { reduceMotion: signal(reduceMotion) } },
        ],
    });
    const fixture = TestBed.createComponent(View3dPinchHintComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, el, touch: TestBed.inject(View3dTouchService), hint: () => el.querySelector<HTMLElement>('.hint') };
}

describe('View3dPinchHintComponent', () => {
    afterEach(() => {
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    it('is a named image until the first pinch, then fades and is gone', () => {
        vi.useFakeTimers();
        const { fixture, touch, hint } = render();
        expect(hint()?.getAttribute('role')).toBe('img');
        expect(hint()?.getAttribute('aria-label')).toBe('story.home.view3d.camera.pinch-hint');
        expect(hint()?.classList.contains('fading')).toBe(false);
        touch.markPinchLearned();
        TestBed.tick();
        fixture.detectChanges();
        expect(hint()?.classList.contains('fading')).toBe(true);
        vi.advanceTimersByTime(PINCH_HINT_FADE_MS);
        fixture.detectChanges();
        expect(hint()).toBeNull();
    });

    it('goes at once under reduced motion', () => {
        const { fixture, touch, hint } = render(true);
        touch.markPinchLearned();
        TestBed.tick();
        fixture.detectChanges();
        expect(hint()).toBeNull();
    });

    it('never shows on a device that has pinched before', () => {
        localStorage.setItem(VIEW_3D_PINCH_LEARNED_KEY, 'seen');
        const { hint } = render();
        expect(hint()).toBeNull();
    });
});
