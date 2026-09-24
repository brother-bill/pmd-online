import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SaveService } from '../../core/services/save/save.service';
import { SceneService } from '../../core/services/scene/scene.service';
import { FISHING_3D } from '../../shared/config/fishing-3d.config';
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

/**
 * F3D-3's seam: the DOM events reach `LakesideCamera`, and the keys are
 * taken before the dialog's own listeners (the tab strip's Q/E and the arrow
 * walk live on the DOCUMENT's capture phase). What each input MEANS is
 * `lakeside-camera.spec.ts`'s; this only proves the wiring.
 */
describe('LakesideViewComponent — input (doc 44 F3D-3)', () => {
    const O = FISHING_3D.orbit;

    afterEach(() => {
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
    });

    function pointer(type: string, init: { id: number; x: number; y: number; kind?: string; button?: number }): Event {
        const event = new MouseEvent(type, { bubbles: true, clientX: init.x, clientY: init.y, button: init.button ?? 0 });
        Object.defineProperty(event, 'pointerId', { value: init.id });
        Object.defineProperty(event, 'pointerType', { value: init.kind ?? 'mouse' });
        return event;
    }

    async function mounted() {
        const view = render();
        await view.fixture.whenStable();
        const canvas = view.el.querySelector('canvas')!;
        return { ...view, canvas, camera: view.fixture.componentInstance.camera };
    }

    it('keys on the focused canvas steer the camera and never reach the document (tab strip, arrow walk)', async () => {
        const { canvas, camera } = await mounted();
        const documentHeard = vi.fn();
        document.addEventListener('keydown', documentHeard, true);
        try {
            const q = new KeyboardEvent('keydown', { key: 'q', bubbles: true, cancelable: true });
            canvas.dispatchEvent(q);
            expect(q.defaultPrevented).toBe(true);
            camera.step(0.5);
            canvas.dispatchEvent(new KeyboardEvent('keyup', { key: 'q', bubbles: true }));
            expect(camera.goal.dist).toBeCloseTo(O.startDistance + O.zoomPerSec * 0.5, 6);

            canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
            camera.step(0.25);
            canvas.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowLeft', bubbles: true }));
            expect(camera.goal.az).toBeCloseTo(O.startAzimuth + O.keyRadPerSec * 0.25, 6);

            expect(documentHeard).not.toHaveBeenCalled();
        } finally {
            document.removeEventListener('keydown', documentHeard, true);
        }
    });

    it('keys elsewhere in the dialog are not the camera’s, and Tab/Esc pass through the canvas', async () => {
        const { el, canvas, camera } = await mounted();
        const button = el.querySelector<HTMLButtonElement>('.time button')!;
        const q = new KeyboardEvent('keydown', { key: 'q', bubbles: true, cancelable: true });
        button.dispatchEvent(q);
        expect(q.defaultPrevented).toBe(false);
        const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        canvas.dispatchEvent(esc);
        expect(esc.defaultPrevented).toBe(false);
        camera.step(1);
        expect(camera.goal.dist).toBe(O.startDistance);
    });

    it('a mouse drag and a finger drag orbit alike; a right-button drag does not', async () => {
        const { canvas, camera } = await mounted();
        canvas.dispatchEvent(pointer('pointerdown', { id: 1, x: 0, y: 0, button: 2 }));
        canvas.dispatchEvent(pointer('pointermove', { id: 1, x: 100, y: 0 }));
        expect(camera.goal.az).toBe(O.startAzimuth);

        canvas.dispatchEvent(pointer('pointerdown', { id: 2, x: 0, y: 0 }));
        canvas.dispatchEvent(pointer('pointermove', { id: 2, x: 50, y: 0 }));
        canvas.dispatchEvent(pointer('pointerup', { id: 2, x: 50, y: 0 }));
        canvas.dispatchEvent(pointer('pointerdown', { id: 3, x: 0, y: 0, kind: 'touch' }));
        canvas.dispatchEvent(pointer('pointermove', { id: 3, x: 50, y: 0, kind: 'touch' }));
        canvas.dispatchEvent(pointer('pointerup', { id: 3, x: 50, y: 0, kind: 'touch' }));
        expect(camera.goal.az).toBeCloseTo(O.startAzimuth - 100 * O.dragRadPerPx, 9);
        expect(camera.dragging).toBe(false);
    });

    it('the wheel zooms the camera and not the dialog', async () => {
        const { canvas, camera } = await mounted();
        const wheel = new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true });
        canvas.dispatchEvent(wheel);
        expect(wheel.defaultPrevented).toBe(true);
        expect(camera.goal.dist).toBeCloseTo(O.startDistance * (1 + 100 * O.zoomPerWheelPx), 6);
    });

    it('the recentre button puts the camera back, and the help line names the controls', async () => {
        const { el, canvas, camera } = await mounted();
        canvas.dispatchEvent(pointer('pointerdown', { id: 1, x: 0, y: 0 }));
        canvas.dispatchEvent(pointer('pointermove', { id: 1, x: 80, y: 20 }));
        el.querySelector<HTMLButtonElement>('button.recentre')!.click();
        expect(camera.goal).toEqual({ az: O.startAzimuth, polar: O.startPolar, dist: O.startDistance });
        expect(el.querySelector('button.recentre')!.textContent).toContain('story.fishing.ui.lake.recentre');
        expect(canvas.getAttribute('aria-describedby')).toBe('lake-controls-hint');
        expect(el.querySelector('#lake-controls-hint')!.textContent).toMatch(/^story\.fishing\.ui\.lake\.controls\./);
    });

    it('the reel pad appears for the wrangle only, and a press on its end is a full pull', async () => {
        const { fixture, el, camera } = await mounted();
        expect(el.querySelector('.reel-pad')).toBeNull();
        fixture.componentInstance.setWrangling(true);
        fixture.detectChanges();
        const reel = el.querySelector<HTMLElement>('.reel-pad')!;
        vi.spyOn(reel, 'getBoundingClientRect').mockReturnValue({ left: 0, width: 200 } as DOMRect);
        reel.dispatchEvent(pointer('pointerdown', { id: 4, x: 0, y: 10, kind: 'touch' }));
        expect(camera.pull()).toEqual({ x: -1, y: 0 });
        reel.dispatchEvent(pointer('pointerup', { id: 4, x: 0, y: 10, kind: 'touch' }));
        expect(camera.pull()).toEqual({ x: 0, y: 0 });
        fixture.componentInstance.setWrangling(false);
        fixture.detectChanges();
        expect(el.querySelector('.reel-pad')).toBeNull();
    });
});
