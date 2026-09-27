import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DailyCycleService } from '../../core/services/daily/daily-cycle.service';
import { SaveService } from '../../core/services/save/save.service';
import { SceneService } from '../../core/services/scene/scene.service';
import { FISHING_3D } from '../../shared/config/fishing-3d.config';
import {
    type FishingCatchView,
    FishingService,
    type FishingUiPhase,
} from '../../core/services/fishing/fishing.service';
import { LakeQualitySettingService } from './lake-quality-setting.service';
import { LakesideViewComponent } from './lakeside-view.component';

const transStub = {
    instant: (key: string, params?: Record<string, unknown>) =>
        params && Object.keys(params).length > 0 ? `${key} ${JSON.stringify(params)}` : key,
};

function fakeFishing() {
    const phase = signal<FishingUiPhase>('idle');
    const patientFishing = signal(false);
    return {
        phase,
        patientFishing,
        active: computed(() => phase() !== 'idle'),
        messages: signal<readonly string[]>([]),
        lastCatch: signal<FishingCatchView | null>(null),
        loadSettings: vi.fn(async () => undefined),
        setPatientFishing: vi.fn(async (on: boolean) => patientFishing.set(on)),
        cast: vi.fn(async () => phase.set('starting')),
        start: vi.fn(async () => phase.set('starting')),
        press: vi.fn(),
        end: vi.fn(() => {
            phase.set('idle');
        }),
        leave: vi.fn(async () => undefined),
        advance: vi.fn(),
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
            { provide: DailyCycleService, useValue: { resolve: async () => ({ serverTime: '2026-09-25T12:00:00.000Z' }) } },
        ],
    });
    // jsdom has no WebGL. The renderer failure path still mounts accessible
    // controls, input bindings, and its explicit leave action.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fixture = TestBed.createComponent(LakesideViewComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, el, loop };
}

function pointer(type: string, init: { id?: number; x?: number; y?: number; kind?: string; button?: number }): Event {
    const event = new MouseEvent(type, { bubbles: true, clientX: init.x ?? 0, clientY: init.y ?? 0, button: init.button ?? 0 });
    Object.defineProperty(event, 'pointerId', { value: init.id ?? 1 });
    Object.defineProperty(event, 'pointerType', { value: init.kind ?? 'touch' });
    return event;
}

const action = (el: HTMLElement) => el.querySelector<HTMLButtonElement>('button.lake-action')!;

function strikePad(pressed: boolean): Gamepad {
    return {
        buttons: [{ pressed, value: pressed ? 1 : 0, touched: pressed } as GamepadButton],
        connected: true,
        axes: [],
        id: 'test-pad',
        index: 0,
        mapping: 'standard',
        timestamp: 0,
        vibrationActuator: null,
        hapticActuators: [],
    } as unknown as Gamepad;
}

describe('LakesideViewComponent — the player casts, then one accessible strike', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
    });

    it('names the canvas and announces the resolved server day/night presentation', async () => {
        const { fixture, el } = render();
        await fixture.whenStable();
        fixture.detectChanges();
        const canvas = el.querySelector('canvas')!;
        expect(canvas.getAttribute('role')).toBe('img');
        expect(canvas.getAttribute('tabindex')).toBe('0');
        expect(canvas.getAttribute('aria-label')).toContain('story.fishing.ui.lake.scene.day');
        fixture.componentInstance.setSceneDescription('The bobber is floating.');
        fixture.detectChanges();
        expect(canvas.getAttribute('aria-label')).toBe('The bobber is floating.');
        fixture.componentInstance.setSceneDescription(null);
        fixture.detectChanges();
        expect(canvas.getAttribute('aria-label')).toContain('story.fishing.ui.lake.scene.day');
    });

    it('shows an accessible explanation and leave action when WebGL is unavailable', async () => {
        const { fixture, el, loop } = render();
        await fixture.whenStable();
        fixture.detectChanges();
        const alert = el.querySelector('[role="alert"]')!;
        expect(alert.textContent).toContain('story.fishing.ui.lake.interrupted');
        expect(alert.querySelector('button')?.textContent).toContain('story.fishing.ui.leave');
        expect(el.querySelector('.time')?.getAttribute('aria-label')).toBe('story.fishing.ui.lake.quality.label');
        expect(el.querySelector('.time-of-day')).toBeNull();
        expect(loop.sleep).not.toHaveBeenCalled();
        expect(loop.wake).not.toHaveBeenCalled();
        // A lake that cannot draw casts nothing.
        action(el).click();
        action(el).dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
        expect(fishing.cast).not.toHaveBeenCalled();
    });

    it('opens at rest: no cast until the player asks, and Cast is the button', async () => {
        // Owner playtest 2026-09-27: "it keeps casting the line immediately".
        const { fixture, el } = render();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(fishing.start).not.toHaveBeenCalled();
        expect(fishing.cast).not.toHaveBeenCalled();
        expect(action(el).textContent).toContain('story.fishing.ui.lake.action.cast');
        expect(action(el).getAttribute('aria-disabled')).toBeNull();
        // …and the resting lake says so in the canvas's name.
        expect(el.querySelector('canvas')!.getAttribute('aria-label')).toContain('story.fishing.ui.lake.phase.cast');
        expect(fishing.loadSettings).toHaveBeenCalledOnce();
    });

    it('casts from the configured key, the button and the pad; waits while the line is out', () => {
        const { fixture, el } = render();
        (fixture.componentInstance as unknown as { interrupted: { set(v: boolean): void } }).interrupted.set(false);
        const cast = new KeyboardEvent('keydown', { key: 'e', bubbles: true, cancelable: true });
        action(el).dispatchEvent(cast);
        expect(cast.defaultPrevented).toBe(true);
        expect(fishing.cast).toHaveBeenCalledOnce();
        fixture.detectChanges();
        expect(action(el).textContent).toContain('story.fishing.ui.lake.action.waiting');
        expect(action(el).getAttribute('aria-disabled')).toBe('true');

        // A press while the line is out does nothing at all.
        fishing.phase.set('wait');
        fixture.detectChanges();
        action(el).dispatchEvent(pointer('pointerdown', { kind: 'touch' }));
        expect(fishing.cast).toHaveBeenCalledOnce();
        expect(fishing.press).not.toHaveBeenCalled();
    });

    it('after a miss the lake waits for the player — no automatic recast', () => {
        vi.useFakeTimers();
        try {
            const { fixture, el } = render();
            (fixture.componentInstance as unknown as { interrupted: { set(v: boolean): void } }).interrupted.set(false);
            fishing.phase.set('missed');
            fixture.detectChanges();
            vi.advanceTimersByTime(60_000);
            expect(fishing.cast).not.toHaveBeenCalled();
            expect(fishing.start).not.toHaveBeenCalled();
            expect(action(el).textContent).toContain('story.fishing.ui.lake.action.cast');
            // The miss card says it got away, and where the timer can be turned off.
            expect(el.querySelector('.result')?.textContent).toContain('story.fishing.ui.phase.missed');
            expect(el.querySelector('.result-tip')?.textContent).toContain('story.fishing.ui.lake.missedTip');
            action(el).dispatchEvent(pointer('pointerdown', { kind: 'mouse' }));
            expect(fishing.cast).toHaveBeenCalledOnce();
        } finally {
            vi.useRealTimers();
        }
    });

    it('the miss card drops the Patient fishing tip once it is on', () => {
        const { fixture, el } = render();
        fishing.patientFishing.set(true);
        fishing.phase.set('missed');
        fixture.detectChanges();
        expect(el.querySelector('.result')).not.toBeNull();
        expect(el.querySelector('.result-tip')).toBeNull();
    });

    it('Patient fishing is a labelled, described checkbox in the Controls panel (WCAG 2.2.1)', () => {
        const { fixture, el } = render();
        const panel = el.querySelector<HTMLElement>('#lake-controls-panel')!;
        const box = panel.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
        expect(box.closest('label')?.textContent).toContain('story.fishing.ui.patient');
        const hint = el.querySelector(`#${box.getAttribute('aria-describedby')}`);
        expect(hint?.textContent).toContain('story.fishing.ui.patientHint');
        expect(box.checked).toBe(false);
        box.checked = true;
        box.dispatchEvent(new Event('change', { bubbles: true }));
        fixture.detectChanges();
        expect(fishing.setPatientFishing).toHaveBeenCalledWith(true);
        expect(box.checked).toBe(true);
    });

    it('a pad A held from the walk-up is not a cast, and an A on another control is not the lake\'s', () => {
        const { fixture } = render();
        (fixture.componentInstance as unknown as { interrupted: { set(v: boolean): void } }).interrupted.set(false);
        const component = fixture.componentInstance as unknown as {
            checkStrikeButtons(pad: Gamepad | null, mayAct?: boolean): void;
        };
        component.checkStrikeButtons(strikePad(true));
        expect(fishing.cast).not.toHaveBeenCalled();
        component.checkStrikeButtons(strikePad(false));
        component.checkStrikeButtons(strikePad(true), false);
        expect(fishing.cast).not.toHaveBeenCalled();
        // Still held when the lake gets the pad back: not a fresh press.
        component.checkStrikeButtons(strikePad(true), true);
        expect(fishing.cast).not.toHaveBeenCalled();
        component.checkStrikeButtons(strikePad(false), true);
        component.checkStrikeButtons(strikePad(true), true);
        expect(fishing.cast).toHaveBeenCalledOnce();
    });

    it('lets the configured keyboard binding strike from the canvas or action button only during bite', () => {
        const { fixture, el } = render();
        fishing.phase.set('wait');
        const waiting = new KeyboardEvent('keydown', { key: 'e', bubbles: true, cancelable: true });
        action(el).dispatchEvent(waiting);
        expect(fishing.press).not.toHaveBeenCalled();

        fishing.phase.set('bite');
        fixture.detectChanges();
        const strike = new KeyboardEvent('keydown', { key: 'e', bubbles: true, cancelable: true });
        action(el).dispatchEvent(strike);
        expect(strike.defaultPrevented).toBe(true);
        expect(fishing.press).toHaveBeenCalledOnce();

        const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
        el.querySelector('canvas')!.dispatchEvent(enter);
        expect(enter.defaultPrevented).toBe(true);
        expect(fishing.press).toHaveBeenCalledTimes(2);
    });

    it('supports one touch action on pointerdown and avoids repeating on the synthetic click', () => {
        const { fixture, el } = render();
        fishing.phase.set('bite');
        fixture.detectChanges();
        action(el).dispatchEvent(pointer('pointerdown', { kind: 'touch' }));
        expect(fishing.press).toHaveBeenCalledOnce();
        action(el).dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
        expect(fishing.press).toHaveBeenCalledOnce();
    });

    it('uses the configured gamepad strike button on a rising edge only', () => {
        const { fixture } = render();
        fishing.phase.set('bite');
        fixture.detectChanges();
        const component = fixture.componentInstance as unknown as { checkStrikeButtons(pad: Gamepad | null): void };
        // The first read only learns what is already down.
        component.checkStrikeButtons(strikePad(false));
        component.checkStrikeButtons(strikePad(true));
        component.checkStrikeButtons(strikePad(true));
        expect(fishing.press).toHaveBeenCalledOnce();
        component.checkStrikeButtons(strikePad(false));
        component.checkStrikeButtons(strikePad(true));
        expect(fishing.press).toHaveBeenCalledTimes(2);
    });

    it('keeps camera presentation keys and mouse/touch orbit operable', () => {
        const { el, fixture } = render();
        const camera = fixture.componentInstance.camera;
        const canvas = el.querySelector('canvas')!;
        canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'q', bubbles: true, cancelable: true }));
        camera.step(0.5);
        canvas.dispatchEvent(new KeyboardEvent('keyup', { key: 'q', bubbles: true }));
        expect(camera.goal.dist).toBeCloseTo(FISHING_3D.orbit.startDistance + FISHING_3D.orbit.zoomPerSec * 0.5, 6);
        canvas.dispatchEvent(pointer('pointerdown', { id: 2, x: 0, y: 0 }));
        canvas.dispatchEvent(pointer('pointermove', { id: 2, x: 50, y: 0 }));
        canvas.dispatchEvent(pointer('pointerup', { id: 2, x: 50, y: 0 }));
        expect(camera.goal.az).not.toBe(FISHING_3D.orbit.startAzimuth);
    });

    it('preserves quality settings as presentation controls only, inside the Controls panel', () => {
        const { fixture, el } = render();
        const group = el.querySelector('#lake-controls-panel [role="group"]')!;
        expect(group.getAttribute('aria-label')).toBe('story.fishing.ui.lake.quality.label');
        const buttons = [...group.querySelectorAll<HTMLButtonElement>('button')];
        expect(buttons.map(button => button.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
        buttons[1].click();
        fixture.detectChanges();
        expect(TestBed.inject(LakeQualitySettingService).mode()).toBe('full');
    });

    it('offers no Full screen button — the pond already fills the view', () => {
        const { el } = render();
        const labels = [...el.querySelectorAll('button')].map(button => button.textContent ?? '');
        expect(labels.some(label => label.includes('fullscreen'))).toBe(false);
    });

    it('leaves the shared fishing session when the lake closes during a cast', () => {
        const { fixture } = render();
        fishing.phase.set('wait');
        fixture.detectChanges();
        fixture.destroy();
        expect(fishing.leave).toHaveBeenCalledOnce();
    });
});

describe('LakesideViewComponent — fishing feedback', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
    });

    it('announces bite feedback assertively and session messages politely', () => {
        const { fixture, el } = render();
        fishing.phase.set('bite');
        fishing.messages.set(['Cast.', 'Bite!']);
        fixture.detectChanges();
        expect(el.querySelector('[aria-live="assertive"]')?.textContent).toContain('story.fishing.msg.bite');
        expect(el.querySelector('[role="log"]')?.getAttribute('aria-live')).toBe('polite');
        expect(el.querySelector('[role="log"]')?.textContent).toContain('Bite!');
    });

    it('shows the landing and destination in text rather than color alone', () => {
        const { fixture, el } = render();
        fishing.lastCatch.set({ kind: 'junk', junkKind: 'berry', label: 'Oran Berry', landedIn: 'storage' });
        fishing.phase.set('landed');
        fixture.detectChanges();
        expect(el.querySelector('.result')?.textContent).toContain('story.fishing.ui.phase.landed');
        expect(el.querySelector('.result')?.textContent).toContain('Oran Berry');
        expect(el.querySelector('.result')?.textContent).toContain('story.fishing.ui.landedIn.storage');
        expect(soundFx.play).toHaveBeenCalledWith('menuConfirm', expect.anything());
    });
});
