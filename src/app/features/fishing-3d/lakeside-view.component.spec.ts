import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SaveService } from '../../core/services/save/save.service';
import { SceneService } from '../../core/services/scene/scene.service';
import { LakeTimeSettingService } from './lake-time-setting.service';
import { LakesideViewComponent } from './lakeside-view.component';

/**
 * The view's chrome, in jsdom — which has no WebGL, so the renderer cannot
 * be built. That is a case the view must survive on real hardware too (the
 * gate passed, the driver said no), and it is the §8.3 copy: the lake says it
 * was interrupted and offers the 2D pond back, and Phaser is not left asleep.
 */

const transStub = { instant: (key: string) => key };

function render() {
    const loop = { sleep: vi.fn(), wake: vi.fn() };
    TestBed.configureTestingModule({
        imports: [LakesideViewComponent],
        providers: [
            { provide: TranslationService, useValue: transStub },
            { provide: SceneService, useValue: { getCurrentScene: () => ({ game: { loop } }) } },
            { provide: SaveService, useValue: { getLeader: () => Promise.resolve(undefined) } },
        ],
    });
    // No WebGL here: say so the way a refusing driver does (null), rather
    // than through jsdom's not-implemented warning. three logs the failed
    // context loudly; the failure is the test.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fixture = TestBed.createComponent(LakesideViewComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, el, loop };
}

describe('LakesideViewComponent (doc 44 F3D-1)', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
    });

    it('the canvas is a named, focusable image of the scene (§3.4)', () => {
        const { el } = render();
        const canvas = el.querySelector('canvas')!;
        expect(canvas.getAttribute('role')).toBe('img');
        expect(canvas.getAttribute('tabindex')).toBe('0');
        expect(canvas.getAttribute('aria-label')).toMatch(/^story\.fishing\.ui\.lake\.scene\./);
    });

    it('the description hook replaces the name, and null restores it', () => {
        const { fixture, el } = render();
        const canvas = el.querySelector('canvas')!;
        const base = canvas.getAttribute('aria-label');
        fixture.componentInstance.setSceneDescription('The bobber is floating.');
        fixture.detectChanges();
        expect(canvas.getAttribute('aria-label')).toBe('The bobber is floating.');
        fixture.componentInstance.setSceneDescription(null);
        fixture.detectChanges();
        expect(canvas.getAttribute('aria-label')).toBe(base);
    });

    it('a renderer that cannot start says so, offers the 2D pond, and leaves Phaser awake', async () => {
        const { fixture, el, loop } = render();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(el.querySelector('[role="alert"]')?.textContent).toContain('story.fishing.ui.lake.interrupted');
        expect(loop.sleep.mock.calls.length).toBe(loop.wake.mock.calls.length);

        const left = vi.fn();
        fixture.componentInstance.leave.subscribe(left);
        const back = [...el.querySelectorAll<HTMLButtonElement>('[role="alert"] button')][0];
        back.click();
        expect(left).toHaveBeenCalledOnce();
    });

    it('the time-of-day override is a named group of pressed buttons, and it persists', () => {
        const { fixture, el } = render();
        const group = el.querySelector('[role="group"]')!;
        expect(group.getAttribute('aria-label')).toBe('story.fishing.ui.lake.time.label');
        const buttons = [...group.querySelectorAll<HTMLButtonElement>('button')];
        expect(buttons.map(b => b.textContent?.trim())).toEqual([
            'story.fishing.ui.lake.time.clock',
            'story.fishing.ui.lake.time.day',
            'story.fishing.ui.lake.time.night',
        ]);
        expect(buttons.map(b => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);

        buttons[2].click();
        fixture.detectChanges();
        expect(buttons.map(b => b.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true']);
        expect(TestBed.inject(LakeTimeSettingService).mode()).toBe('night');
        expect(el.querySelector('canvas')!.getAttribute('aria-label')).toBe('story.fishing.ui.lake.scene.night');
    });
});
