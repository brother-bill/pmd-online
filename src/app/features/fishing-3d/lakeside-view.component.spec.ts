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
    return {
        phase,
        active: computed(() => phase() !== 'idle'),
        messages: signal<readonly string[]>([]),
        lastCatch: signal<FishingCatchView | null>(null),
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

describe('LakesideViewComponent — one accessible strike', () => {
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
        expect(el.querySelector('.lake-action')?.textContent).toContain('story.fishing.ui.lake.action.waiting');
        expect(el.querySelector('.time')?.getAttribute('aria-label')).toBe('story.fishing.ui.lake.quality.label');
        expect(el.querySelector('.time-of-day')).toBeNull();
        expect(loop.sleep).not.toHaveBeenCalled();
        expect(loop.wake).not.toHaveBeenCalled();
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

    it('preserves quality settings as presentation controls only', () => {
        const { fixture, el } = render();
        const group = el.querySelector('[role="group"]')!;
        expect(group.getAttribute('aria-label')).toBe('story.fishing.ui.lake.quality.label');
        const buttons = [...group.querySelectorAll<HTMLButtonElement>('button')];
        expect(buttons.map(button => button.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
        buttons[1].click();
        fixture.detectChanges();
        expect(TestBed.inject(LakeQualitySettingService).mode()).toBe('full');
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
