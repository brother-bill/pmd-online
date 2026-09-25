import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
    type FishingCatchView,
    type FishingReel,
    FishingService,
    type FishingUiPhase,
} from '../../core/services/fishing/fishing.service';
import { DialogService } from '../../core/services/dialog/dialog.service';
import { SaveService } from '../../core/services/save/save.service';
import { SceneService } from '../../core/services/scene/scene.service';
import { FISHING_3D } from '../../shared/config/fishing-3d.config';
import type { FishingSnapshot3d } from '../../shared/lib/fishing/fishing-machine-3d';
import { UiSettingsService } from '../../core/services/ui-settings/ui-settings.service';
import { LakeQualitySettingService } from './lake-quality-setting.service';
import { LakeTimeSettingService } from './lake-time-setting.service';
import { LakesideViewComponent } from './lakeside-view.component';

/**
 * The view's chrome, in jsdom — which has no WebGL, so the renderer cannot
 * be built. That is a case the view must survive on real hardware too (the
 * gate passed, the driver said no), and it is the §8.3 copy: the lake says it
 * was interrupted and offers the 2D pond back, and Phaser is not left asleep.
 */

const transStub = {
    instant: (key: string, params?: Record<string, unknown>) =>
        params && Object.keys(params).length > 0 ? `${key} ${JSON.stringify(params)}` : key,
};

/** Enough of `FishingService` for the view: the session's signals and its commands. */
function fakeFishing() {
    const phase = signal<FishingUiPhase>('idle');
    const reel = signal<FishingReel>('2d');
    return {
        phase,
        reel,
        active: computed(() => phase() !== 'idle'),
        snapshot3d: signal<FishingSnapshot3d | null>(null),
        messages: signal<readonly string[]>([]),
        lastCatch: signal<FishingCatchView | null>(null),
        start: vi.fn(async (which: FishingReel) => {
            reel.set(which);
            phase.set('starting');
        }),
        press: vi.fn(),
        end: vi.fn(() => {
            phase.set('idle');
            reel.set('2d');
        }),
        leave: vi.fn(async () => undefined),
        advance: vi.fn(),
        setPull: vi.fn(),
        settingsHint: signal(false),
        dismissSettingsHint: vi.fn(async () => undefined),
    };
}

let fishing = fakeFishing();
const soundFx = { play: vi.fn() };

function render() {
    const loop = { sleep: vi.fn(), wake: vi.fn() };
    fishing = fakeFishing();
    soundFx.play.mockReset();
    TestBed.configureTestingModule({
        imports: [LakesideViewComponent],
        providers: [
            { provide: TranslationService, useValue: transStub },
            { provide: SceneService, useValue: { getCurrentScene: () => ({ game: { loop } }) } },
            { provide: SaveService, useValue: { getLeader: () => Promise.resolve(undefined) } },
            { provide: FishingService, useValue: fishing as unknown as FishingService },
            { provide: LibSoundFxService, useValue: soundFx },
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

    it('the detail setting (D9) is a named group too: Auto until picked, and Auto says what it chose', () => {
        const { fixture, el } = render();
        const group = [...el.querySelectorAll('[role="group"]')].find(
            g => g.getAttribute('aria-label') === 'story.fishing.ui.lake.quality.label',
        )!;
        expect(group.getAttribute('aria-describedby')).toBe('lake-quality-hint');
        const buttons = [...group.querySelectorAll<HTMLButtonElement>('button')];
        expect(buttons.map(b => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
        const hint = () => el.querySelector('#lake-quality-hint')!.textContent!.trim();
        expect(hint()).toBe('story.fishing.ui.lake.quality.hint');

        TestBed.inject(LakeQualitySettingService).recordAuto('light');
        fixture.detectChanges();
        expect(hint()).toContain('story.fishing.ui.lake.quality.autoPicked');
        expect(hint()).toContain('story.fishing.ui.lake.quality.light');

        buttons[1].click();
        fixture.detectChanges();
        expect(buttons.map(b => b.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false']);
        expect(TestBed.inject(LakeQualitySettingService).mode()).toBe('full');
        expect(hint()).toBe('story.fishing.ui.lake.quality.hint');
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

    it('Controls is a disclosure over the scene: expanded, focus in, Escape or the pad’s B shuts it and focus comes back', async () => {
        const { fixture, el } = await mounted();
        const dialogs = TestBed.inject(DialogService);
        const claim = vi.spyOn(dialogs, 'claimInput');
        const button = [...el.querySelectorAll<HTMLButtonElement>('.stage-tools button')].find(b =>
            b.textContent?.includes('story.fishing.ui.lake.controls.button'),
        )!;
        const panel = el.querySelector<HTMLElement>('#lake-controls-panel')!;
        expect(button.getAttribute('aria-controls')).toBe('lake-controls-panel');
        expect(button.getAttribute('aria-expanded')).toBe('false');
        expect(panel.hidden).toBe(true);
        // Shut, the canvas still reads its description from it.
        expect(panel.querySelector('#lake-controls-hint')).not.toBeNull();
        expect(panel.getAttribute('role')).toBe('dialog');
        expect(panel.getAttribute('aria-labelledby')).toBe('lake-controls-title');

        button.click();
        fixture.detectChanges();
        await fixture.whenStable();
        expect(button.getAttribute('aria-expanded')).toBe('true');
        expect(panel.hidden).toBe(false);
        expect(panel.contains(document.activeElement)).toBe(true);
        expect(claim).toHaveBeenCalledWith(expect.objectContaining({ element: panel }));

        // Escape from inside: the panel shuts, and the dialog never hears it.
        const documentHeard = vi.fn();
        document.addEventListener('keydown', documentHeard);
        try {
            const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
            document.activeElement!.dispatchEvent(esc);
            expect(esc.defaultPrevented).toBe(true);
        } finally {
            document.removeEventListener('keydown', documentHeard);
        }
        expect(documentHeard).not.toHaveBeenCalled();
        fixture.detectChanges();
        expect(panel.hidden).toBe(true);
        expect(button.getAttribute('aria-expanded')).toBe('false');
        expect(document.activeElement).toBe(button);

        // The pad's B arrives as the claim's cancel.
        button.click();
        fixture.detectChanges();
        claim.mock.calls.at(-1)![0].cancel();
        fixture.detectChanges();
        expect(panel.hidden).toBe(true);
        expect(document.activeElement).toBe(button);
    });

    it('Full screen puts the stage itself full screen; Esc/B or the button leave; closing the pond leaves too', async () => {
        // The Fullscreen API as the browser has it: the document says which
        // element is full screen and fires fullscreenchange when that moves.
        let fullscreenElement: Element | null = null;
        const fire = (): void => void document.dispatchEvent(new Event('fullscreenchange'));
        // The test DOM has no Fullscreen API at all; give the document one.
        Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, get: () => true });
        Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fullscreenElement });
        const exit = vi.fn(async () => {
            fullscreenElement = null;
            fire();
        });
        Object.defineProperty(document, 'exitFullscreen', { configurable: true, value: exit });
        const enter = (element: Element): void => {
            fullscreenElement = element;
            fire();
        };
        const request = vi.fn(async function (this: Element) {
            enter(this);
        });
        Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', { configurable: true, value: request });
        try {
            const { fixture, el, canvas } = await mounted();
            const dialogs = TestBed.inject(DialogService);
            const claim = vi.spyOn(dialogs, 'claimInput');
            const stage = el.querySelector<HTMLElement>('.stage')!;
            const button = [...el.querySelectorAll<HTMLButtonElement>('.stage-tools button')].find(b =>
                b.textContent?.includes('story.fishing.ui.lake.fullscreen'),
            )!;
            expect(button.textContent).toContain('story.fishing.ui.lake.fullscreen.enter');
            expect(button.getAttribute('aria-pressed')).toBe('false');

            button.click();
            await fixture.whenStable();
            fixture.detectChanges();
            expect(request).toHaveBeenCalledTimes(1);
            expect(request.mock.contexts[0]).toBe(stage);
            expect(stage.classList.contains('fullscreen')).toBe(true);
            expect(button.getAttribute('aria-pressed')).toBe('true');
            expect(button.textContent).toContain('story.fishing.ui.lake.fullscreen.exit');
            // The pad is scoped to the stage, and keys go to the scene.
            expect(claim).toHaveBeenCalledWith(expect.objectContaining({ element: stage }));
            expect(document.activeElement).toBe(canvas);

            // The pad's B leaves full screen (not the pond).
            claim.mock.calls.at(-1)![0].cancel();
            await fixture.whenStable();
            fixture.detectChanges();
            expect(exit).toHaveBeenCalledTimes(1);
            expect(stage.classList.contains('fullscreen')).toBe(false);
            expect(button.getAttribute('aria-pressed')).toBe('false');

            // Esc / F11 / the browser's own UI: the document moves, the view follows.
            fullscreenElement = stage;
            fire();
            fixture.detectChanges();
            expect(button.getAttribute('aria-pressed')).toBe('true');

            // Closing the pond while full screen does not leave a black screen.
            fixture.destroy();
            expect(exit).toHaveBeenCalledTimes(2);
        } finally {
            for (const key of ['fullscreenEnabled', 'fullscreenElement', 'exitFullscreen']) {
                delete (document as unknown as Record<string, unknown>)[key];
            }
            delete (HTMLElement.prototype as { requestFullscreen?: unknown }).requestFullscreen;
        }
    });

    it('no Full screen button where the browser cannot do it (iPhone Safari)', async () => {
        Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, get: () => false });
        const { el } = await mounted().finally(() => {
            delete (document as unknown as Record<string, unknown>)['fullscreenEnabled'];
        });
        const labels = [...el.querySelectorAll('.stage-tools button')].map(b => b.textContent ?? '');
        expect(labels.some(l => l.includes('fullscreen'))).toBe(false);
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

/**
 * F3D-5's seam: the view drives the SAME `FishingService` session the 2D
 * overlay does, with the 3D reel chosen at the cast, and says every phase.
 * What the machine does with a press is `fishing-machine-3d.spec.ts`'s, and
 * the landing is the service's own specs'; this proves the wiring.
 */
describe('LakesideViewComponent — the reel (doc 44 F3D-5)', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
    });

    function snap(overrides: Partial<FishingSnapshot3d> = {}): FishingSnapshot3d {
        return {
            phase: 'timing',
            tier: 'rare',
            progress: 1,
            tension: 0.2,
            swim: null,
            segment: 0,
            pull: null,
            marker: 0.25,
            zoneHalf: 0.11,
            stopsLeft: 3,
            stopsTotal: 3,
            misses: 0,
            lastStop: null,
            ...overrides,
        };
    }

    const action = (el: HTMLElement) => el.querySelector<HTMLButtonElement>('button.lake-action')!;

    function touch(target: HTMLElement): void {
        const event = new MouseEvent('pointerdown', { bubbles: true, button: 0 });
        Object.defineProperty(event, 'pointerType', { value: 'touch' });
        target.dispatchEvent(event);
    }

    it('the action button casts on the 3D reel, taken on pointerdown (a stop lands when the finger does)', () => {
        const { el } = render();
        expect(action(el).textContent).toContain('story.fishing.ui.lake.action.cast');
        touch(action(el));
        expect(fishing.start).toHaveBeenCalledWith('3d');
        // The pointer's own click that follows must not act a second time.
        action(el).dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
        expect(fishing.start).toHaveBeenCalledTimes(1);
    });

    it('the pad’s A (a detail-0 click from the dialog bridge) and Space both press', () => {
        const { fixture, el } = render();
        fishing.reel.set('3d');
        fishing.phase.set('bite');
        fixture.detectChanges();
        expect(action(el).textContent).toContain('story.fishing.ui.lake.action.strike');
        action(el).click();
        expect(fishing.press).toHaveBeenCalledTimes(1);
        const space = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
        action(el).dispatchEvent(space);
        expect(space.defaultPrevented).toBe(true);
        expect(fishing.press).toHaveBeenCalledTimes(2);
    });

    it('Space on the focused scene acts too, and never reaches the dialog', async () => {
        const { fixture, el } = render();
        await fixture.whenStable();
        fishing.reel.set('3d');
        fishing.phase.set('timing');
        fixture.detectChanges();
        const space = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
        el.querySelector('canvas')!.dispatchEvent(space);
        expect(space.defaultPrevented).toBe(true);
        expect(fishing.press).toHaveBeenCalledOnce();
    });

    it('in the wrangle the button presses nothing and says so; a result casts again', () => {
        const { fixture, el } = render();
        fishing.reel.set('3d');
        fishing.phase.set('wrangle');
        fishing.snapshot3d.set(snap({ phase: 'wrangle', swim: 'left', stopsLeft: 0 }));
        fixture.detectChanges();
        expect(action(el).getAttribute('aria-disabled')).toBe('true');
        action(el).click();
        expect(fishing.press).not.toHaveBeenCalled();
        // The fish's direction is a glyph and a word, never a colour.
        expect(el.querySelector('.swim')!.textContent).toContain('←');
        expect(el.querySelector('.swim')!.textContent).toContain('story.fishing.ui.lake.pull.right');
        expect(el.querySelector('.reel-pad')).not.toBeNull();

        fishing.phase.set('escaped');
        fixture.detectChanges();
        expect(action(el).textContent).toContain('story.fishing.ui.lake.action.again');
        action(el).click();
        expect(fishing.end).toHaveBeenCalledOnce();
        expect(fishing.start).toHaveBeenCalledWith('3d');
    });

    it('the timing bar draws the zone, the marker and a pip per stop', () => {
        const { fixture, el } = render();
        fishing.reel.set('3d');
        fishing.phase.set('timing');
        fishing.snapshot3d.set(snap({ stopsLeft: 2, misses: 1, lastStop: 'miss' }));
        fixture.detectChanges();
        const zone = el.querySelector<HTMLElement>('.timing .zone')!;
        expect(parseFloat(zone.style.height)).toBeCloseTo(22, 6);
        expect(parseFloat(el.querySelector<HTMLElement>('.timing .marker')!.style.bottom)).toBeCloseTo(25, 6);
        const pips = [...el.querySelectorAll('.pip')].map(p => p.getAttribute('data-pip'));
        expect(pips).toEqual(['hit', 'owed', 'owed', 'miss']);
        expect(el.querySelector('.timing')!.getAttribute('aria-hidden')).toBe('true');
    });

    it('a timing hit pulses the bar once, and never under reduced motion (§3.1, §3.2)', () => {
        // The pulse is armed on the next frame: hold the frames, run them once.
        const frames: FrameRequestCallback[] = [];
        vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => frames.push(cb));
        for (const reduce of [false, true]) {
            const { fixture, el } = render();
            TestBed.inject(UiSettingsService).setReduceMotion(reduce);
            fishing.reel.set('3d');
            fishing.phase.set('timing');
            fishing.snapshot3d.set(snap());
            fixture.detectChanges();
            fishing.snapshot3d.set(snap({ stopsLeft: 2, lastStop: 'hit' }));
            fixture.detectChanges();
            frames.splice(0).forEach(cb => cb(0));
            fixture.detectChanges();
            expect(el.querySelector('.timing')!.classList.contains('flash'), `reduce=${reduce}`).toBe(!reduce);
            TestBed.resetTestingModule();
        }
    });

    it('announces through the session log — only lines the service added — and the bite assertively (§3.4)', () => {
        const { fixture, el } = render();
        fishing.reel.set('3d');
        fishing.phase.set('wait');
        fishing.messages.set(['cast']);
        fixture.detectChanges();
        const log = el.querySelector('[role="log"]')!;
        expect(log.getAttribute('aria-live')).toBe('polite');
        expect(log.textContent).toContain('cast');

        fishing.phase.set('bite');
        fishing.messages.set(['cast', 'bite!']);
        fixture.detectChanges();
        expect(el.querySelector('[aria-live="assertive"]')!.textContent).toContain('story.fishing.msg.bite');
        const biteLine = log.querySelectorAll('.log-line')[1];

        fishing.phase.set('wrangle');
        fishing.messages.set(['cast', 'bite!', 'hooked', 'left']);
        fixture.detectChanges();
        expect([...log.querySelectorAll('.log-line')].map(p => p.textContent?.trim())).toEqual(['bite!', 'hooked', 'left']);
        // A line already on show keeps its node: nothing is re-announced.
        expect(log.querySelectorAll('.log-line')[0]).toBe(biteLine);
        expect(el.querySelector('[aria-live="assertive"]')!.textContent?.trim()).toBe('');
    });

    it('the canvas name gains the phase, and a 2D cast is not the lake’s to draw', () => {
        const { fixture, el } = render();
        const canvas = el.querySelector('canvas')!;
        fishing.reel.set('2d');
        fishing.phase.set('bite');
        fixture.detectChanges();
        expect(canvas.getAttribute('aria-label')).not.toContain('story.fishing.ui.lake.phase');
        expect(el.querySelector('[aria-live="assertive"]')!.textContent?.trim()).toBe('');

        fishing.phase.set('idle');
        fixture.detectChanges();
        fishing.reel.set('3d');
        fishing.phase.set('wait');
        fixture.detectChanges();
        expect(canvas.getAttribute('aria-label')).toContain('story.fishing.ui.lake.phase.wait');
    });

    it('the landing says what came up, where it went, with the shared catch-card words', () => {
        const { fixture, el } = render();
        fishing.reel.set('3d');
        fishing.phase.set('timing');
        fixture.detectChanges();
        fishing.lastCatch.set({ kind: 'junk', junkKind: 'berry', label: 'Oran Berry', landedIn: 'storage' });
        fishing.phase.set('landed');
        fixture.detectChanges();
        const result = el.querySelector('.result')!;
        expect(result.textContent).toContain('story.fishing.ui.phase.landed');
        expect(result.textContent).toContain('Oran Berry');
        expect(result.textContent).toContain('story.fishing.ui.landedIn.storage');
        expect(el.querySelector('canvas')!.getAttribute('aria-label')).toContain('Oran Berry');
        expect(soundFx.play).toHaveBeenCalledWith('menuConfirm', expect.anything());
    });

    it('the settings hint is a status line naming the Fish tab’s own labels, and dismissible', () => {
        const { fixture, el } = render();
        const status = el.querySelector('.settings-hint [role="status"]')!;
        // The live region exists, empty, before the line arrives.
        expect(status).not.toBeNull();
        expect(status.textContent?.trim()).toBe('');
        expect(el.querySelector('.hint-dismiss')).toBeNull();

        fishing.settingsHint.set(true);
        fixture.detectChanges();
        expect(status.textContent).toContain('story.fishing.ui.lake.settingsHint.text');
        expect(status.textContent).toContain('story.fishing.ui.patient');
        expect(status.textContent).toContain('story.fishing.ui.simpleReel');
        const dismiss = el.querySelector<HTMLButtonElement>('.hint-dismiss')!;
        // The button is not part of the announced sentence.
        expect(status.contains(dismiss)).toBe(false);
        dismiss.click();
        expect(fishing.dismissSettingsHint).toHaveBeenCalledOnce();
        expect(document.activeElement).toBe(el.querySelector('button.lake-action'));
    });

    it('closing the lake mid-cast reels the line in, as walking off the 2D pond does', () => {
        const { fixture } = render();
        fishing.reel.set('3d');
        fishing.phase.set('wait');
        fixture.detectChanges();
        fixture.destroy();
        expect(fishing.leave).toHaveBeenCalledOnce();
    });

    it('closing it with no line out, or over a 2D cast, touches nothing', () => {
        const { fixture } = render();
        fishing.reel.set('2d');
        fishing.phase.set('wait');
        fixture.detectChanges();
        fixture.destroy();
        expect(fishing.leave).not.toHaveBeenCalled();
    });
});
