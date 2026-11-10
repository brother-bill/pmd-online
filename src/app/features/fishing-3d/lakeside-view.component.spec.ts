import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadButton, LibGamepadHapticsService, LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ServerClock } from '../../core/services/clock/server-clock.service';
import { DialogService } from '../../core/services/dialog/dialog.service';
import { keyEchoTranslation } from '../../../testing/fakes/translation';
import { SaveService } from '../../core/services/save/save.service';
import { SceneService } from '../../core/services/scene/scene.service';
import { TouchDeviceService } from '../../core/services/touch-device/touch-device.service';
import { View3dTouchService } from '../../core/services/touch-device/view-3d-touch.service';
import { FISHING_3D } from '../../shared/config/fishing-3d.config';
import { setVirtualButton, setVirtualPadEnabled } from '../../shared/lib/input/virtual-pad';
import {
    type FishingCatchView,
    FishingService,
    type FishingUiPhase,
} from '../../core/services/fishing/fishing.service';
import type { FishingSnapshot3d } from '../../shared/lib/fishing/fishing-machine-3d';
import type { ReelView } from '../../shared/lib/fishing/reel-sim';
import { UiSettingsService } from '../../core/services/ui-settings/ui-settings.service';
import { LakeQualitySettingService } from './lake-quality-setting.service';
import { LakesideViewComponent } from './lakeside-view.component';

function fakeFishing() {
    const phase = signal<FishingUiPhase>('idle');
    const patientFishing = signal(false);
    const easyReel = signal(false);
    return {
        phase,
        patientFishing,
        easyReel,
        snapshot3d: signal<FishingSnapshot3d | null>(null),
        setEasyReel: vi.fn(async (on: boolean) => easyReel.set(on)),
        setReelHold: vi.fn(),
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

/** `ServerClock` at a pinned instant; `resync` is a re-sync that moves it. */
function fakeClock(iso: string) {
    let now = new Date(iso);
    const listeners = new Set<() => void>();
    return {
        now: () => now,
        ensureSynced: async () => true,
        onSync: (listener: () => void) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        resync(next: string) {
            now = new Date(next);
            for (const listener of listeners) listener();
        },
        listeners,
    };
}
let clock = fakeClock('2026-09-25T16:00:00.000Z');

function render(opts: { touch?: boolean } = {}) {
    const loop = { sleep: vi.fn(), wake: vi.fn() };
    fishing = fakeFishing();
    // Noon in New York (EDT): day.
    clock = fakeClock('2026-09-25T16:00:00.000Z');
    soundFx.play.mockReset();
    TestBed.configureTestingModule({
        imports: [LakesideViewComponent],
        providers: [
            { provide: TranslationService, useValue: keyEchoTranslation() },
            { provide: SceneService, useValue: { getCurrentScene: () => ({ game: { loop } }) } },
            { provide: SaveService, useValue: { getLeader: () => Promise.resolve(undefined) } },
            { provide: FishingService, useValue: fishing as unknown as FishingService },
            { provide: LibSoundFxService, useValue: soundFx },
            { provide: ServerClock, useValue: clock },
            { provide: TouchDeviceService, useValue: { isTouchDevice: signal(opts.touch ?? false) } },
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

const REEL_AT_REST: ReelView = {
    zonePos: 0,
    zoneSize: 0.28,
    fish: 0.5,
    progress: 0.3,
    inZone: false,
    holding: false,
    diff: 0.14,
};

/** Put a fish on the line: the service's phase and snapshot, as the machine publishes them. */
function hook(reel: Partial<ReelView> = {}, escaped = false): void {
    fishing.snapshot3d.set({ phase: 'reel', tier: 'common', reel: { ...REEL_AT_REST, ...reel }, escaped });
    fishing.phase.set('reel');
}

/** Space / Enter on a focused button, with the browser's own click for Enter unless the keydown was cancelled. */
function pressKeyOn(target: HTMLElement, key: string): void {
    target.focus();
    const down = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    target.dispatchEvent(down);
    if (!down.defaultPrevented) target.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
}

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

    it('reads ServerClock in New York time and repaints when a re-sync moves it', async () => {
        const { fixture, el } = render();
        await fixture.whenStable();
        fixture.detectChanges();
        const canvas = el.querySelector('canvas')!;
        expect(canvas.getAttribute('aria-label')).toContain('story.fishing.ui.lake.scene.day');
        // 09:00Z is 05:00 EDT: still night in New York, though the UTC
        // clock the lake used to read says day.
        clock.resync('2026-09-26T09:00:00.000Z');
        fixture.detectChanges();
        expect(canvas.getAttribute('aria-label')).toContain('story.fishing.ui.lake.scene.night');
        fixture.destroy();
        expect(clock.listeners.size).toBe(0);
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

    /**
     * Owner report (2026-10-05): after a catch the line and bobber stayed in
     * the water while the button already said Cast. The scene reports the
     * tackle's pose (`onTacklePose`); while it reels in, Cast is not offered
     * and no press casts.
     */
    for (const result of ['landed', 'missed'] as const) {
        it(`holds Cast back while the line reels in after ${result === 'landed' ? 'a catch' : 'a miss'}`, () => {
            const { fixture, el } = render();
            const lake = fixture.componentInstance as unknown as {
                interrupted: { set(v: boolean): void };
                tacklePose: { set(pose: 'stowed' | 'out' | 'reeling'): void };
            };
            lake.interrupted.set(false);
            fishing.phase.set('bite');
            lake.tacklePose.set('out');
            fixture.detectChanges();
            fishing.phase.set(result);
            lake.tacklePose.set('reeling');
            fixture.detectChanges();
            expect(el.querySelector('.result')?.textContent).toContain(`story.fishing.ui.phase.${result}`);
            expect(action(el).textContent).toContain('story.fishing.ui.lake.action.reeling');
            expect(action(el).getAttribute('aria-disabled')).toBe('true');
            action(el).dispatchEvent(pointer('pointerdown', { kind: 'touch' }));
            pressKeyOn(action(el), 'Enter');
            expect(fishing.cast).not.toHaveBeenCalled();

            // Back on the rod: now the button is Cast, and it casts.
            lake.tacklePose.set('stowed');
            fixture.detectChanges();
            expect(action(el).textContent).toContain('story.fishing.ui.lake.action.cast');
            expect(action(el).getAttribute('aria-disabled')).toBeNull();
            action(el).dispatchEvent(pointer('pointerdown', { kind: 'touch' }));
            expect(fishing.cast).toHaveBeenCalledOnce();
        });
    }

    it('a press in the same task as the landing takes the edge first, so the reel-in already holds Cast', () => {
        const { fixture, el } = render();
        const lake = fixture.componentInstance as unknown as {
            interrupted: { set(v: boolean): void };
            tacklePose: { set(pose: 'stowed' | 'out' | 'reeling'): void };
            scene: unknown;
        };
        lake.interrupted.set(false);
        // A scene stand-in that reports the pose the way LakesideScene does:
        // synchronously, inside setReelPhase.
        const setReelPhase = vi.fn((phase: string) =>
            lake.tacklePose.set(phase === 'landed' || phase === 'missed' ? 'reeling' : phase === 'bite' ? 'out' : 'stowed'),
        );
        lake.scene = { setReelPhase, showCatch: vi.fn(async () => true), dispose: vi.fn() };
        fishing.phase.set('bite');
        fixture.detectChanges();
        expect(setReelPhase).toHaveBeenLastCalledWith('bite');
        // No change detection between the landing and the press.
        fishing.phase.set('landed');
        action(el).dispatchEvent(pointer('pointerdown', { kind: 'touch' }));
        expect(setReelPhase).toHaveBeenLastCalledWith('landed');
        expect(fishing.cast).not.toHaveBeenCalled();
        fixture.detectChanges();
        // The edge effect does not take it a second time.
        expect(setReelPhase).toHaveBeenCalledTimes(2);
        expect(action(el).textContent).toContain('story.fishing.ui.lake.action.reeling');
        lake.scene = null;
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

    it('a desktop keeps Recenter and shows no pinch hint', () => {
        const { el } = render();
        expect(el.querySelector('.stage-tools button.recentre')?.textContent?.trim()).toBe('story.fishing.ui.lake.recentre');
        expect(el.querySelector('app-view-3d-pinch-hint')).toBeNull();
    });

    it('a touch device drops Recenter for the pinch hint, which goes once a pinch zooms (owner 2026-11-06)', () => {
        const { el, fixture } = render({ touch: true });
        expect(el.querySelector('.stage-tools button.recentre')).toBeNull();
        expect(el.querySelector('.stage-tools button')?.textContent?.trim()).toBe('story.fishing.ui.lake.controls.button');
        expect(el.querySelector('app-view-3d-pinch-hint .hint')?.getAttribute('aria-label')).toBe('story.home.view3d.camera.pinch-hint');
        const camera = fixture.componentInstance.camera;
        const canvas = el.querySelector('canvas')!;
        canvas.dispatchEvent(pointer('pointerdown', { id: 1, x: 100, y: 100 }));
        canvas.dispatchEvent(pointer('pointerdown', { id: 2, x: 200, y: 100 }));
        canvas.dispatchEvent(pointer('pointermove', { id: 2, x: 300, y: 100 }));
        expect(camera.goal.dist).toBeLessThan(FISHING_3D.orbit.startDistance);
        expect(TestBed.inject(View3dTouchService).pinchLearned()).toBe(true);
        TestBed.tick();
        fixture.detectChanges();
        expect(el.querySelector('app-view-3d-pinch-hint .hint')?.classList.contains('fading')).toBe(true);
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

    it('rumbles the pad through the shared haptics on the bite and the catch, and nowhere else', () => {
        const { fixture } = render();
        const rumble = vi.spyOn(TestBed.inject(LibGamepadHapticsService), 'rumble').mockReturnValue(true);
        fishing.phase.set('bite');
        fixture.detectChanges();
        expect(rumble).toHaveBeenLastCalledWith({ strong: 0.6, weak: 0.4, durationMs: 200 });
        fishing.phase.set('missed');
        fixture.detectChanges();
        expect(rumble).toHaveBeenCalledTimes(1);
        fishing.lastCatch.set({ kind: 'junk', junkKind: 'berry', label: 'Oran Berry', landedIn: 'storage' });
        fishing.phase.set('landed');
        fixture.detectChanges();
        expect(rumble).toHaveBeenLastCalledWith({ strong: 0.6, weak: 0.4, durationMs: 80 });
        expect(rumble).toHaveBeenCalledTimes(2);
    });
});

/**
 * Owner bug report (2026-09-29): "when I get a bite and press the interact
 * button again, it just casts the line again and doesn't reel in". The
 * machine lands on a bite; the lake's one button then reads Cast, so a press
 * that reaches `act()` twice lands the catch and casts straight over it.
 *
 * Every input path, driven the way the browser and the app drive it — one
 * physical press each, at the bite: the strike lands once, nothing casts,
 * and the catch card stays up.
 */
describe('LakesideViewComponent — one press at the bite hooks the fish, once', () => {
    interface Lake {
        frame(dtSec: number): unknown;
        interrupted: { set(v: boolean): void };
        controlsOpen(): boolean;
    }
    const FRAME = 1 / 60;
    let releaseClaim = (): void => undefined;

    afterEach(() => {
        releaseClaim();
        releaseClaim = () => undefined;
        setVirtualPadEnabled(false);
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
    });

    /** The lake mid-bite, inside the pond's claim, with the pad read once (at rest). */
    function atTheBite() {
        const { fixture, el } = render();
        const lake = fixture.componentInstance as unknown as Lake;
        lake.interrupted.set(false);
        // The machine's rule: a strike during the bite hooks it, and the reel begins.
        fishing.press.mockImplementation(() => {
            if (fishing.phase() === 'bite') hook();
        });
        // The pond's full view claims the pad for the surface the lake is in,
        // with the confirm grace its result card needs (full-view.component.ts).
        const t0 = Date.now();
        releaseClaim = TestBed.inject(DialogService).claimInput({
            element: el,
            cancel: () => undefined,
            guardConfirm: true,
        });
        vi.spyOn(Date, 'now').mockReturnValue(t0 + 1_000);
        setVirtualPadEnabled(true);
        lake.frame(FRAME);
        fishing.phase.set('bite');
        fixture.detectChanges();
        return { fixture, el, lake, bridge: TestBed.inject(LibGamepadService) };
    }

    /**
     * One press of the pad's A as the app sees it: the frame poll reads it
     * from `activeGamepad()` and `LibGamepadService` emits it to the dialog
     * bridge — for a physical pad and for the touch deck's on-screen A alike
     * (`TouchControlsComponent.setButton` writes both). Which of the two
     * hears it first depends on the frame, so both orders are driven.
     */
    function padA(lake: Lake, bridge: LibGamepadService, pollFirst: boolean): void {
        setVirtualButton(LibGamepadButton.A, true);
        if (pollFirst) lake.frame(FRAME);
        bridge.setVirtualButton(LibGamepadButton.A, true);
        if (!pollFirst) lake.frame(FRAME);
        lake.frame(FRAME);
        setVirtualButton(LibGamepadButton.A, false);
        bridge.setVirtualButton(LibGamepadButton.A, false);
        lake.frame(FRAME);
    }

    /**
     * One key press on a focused element, with the browser's own activation
     * of a focused button modelled: Enter clicks on keydown and Space on
     * keyup (both detail 0) unless the keydown was cancelled. jsdom does
     * neither, so without this a double path through the click is invisible.
     */
    function pressKey(target: HTMLElement, key: string): void {
        target.focus();
        const down = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        target.dispatchEvent(down);
        const activates = target instanceof HTMLButtonElement && !down.defaultPrevented;
        if (activates && key === 'Enter') target.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
        target.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true, cancelable: true }));
        if (activates && key === ' ') target.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
    }

    function expectLandedOnce(fixture: { detectChanges(): void }, el: HTMLElement, lake: Lake): void {
        expect(fishing.press).toHaveBeenCalledOnce();
        expect(fishing.cast).not.toHaveBeenCalled();
        expect(fishing.phase()).toBe('reel');
        fixture.detectChanges();
        // The reel is up and the button is its hold, not a Cast.
        expect(el.querySelector('.reel')).not.toBeNull();
        expect(action(el).textContent).toContain('story.fishing.ui.lake.action.reel');
        // The press has come back up: whatever held the reel has let go.
        expect(fishing.setReelHold.mock.calls.at(-1)?.[0] ?? false).toBe(false);
        // The reel lands it; the next frames leave the catch card up for the player to read.
        fishing.phase.set('landed');
        fixture.detectChanges();
        lake.frame(FRAME);
        lake.frame(FRAME);
        fixture.detectChanges();
        expect(el.querySelector('.result')?.textContent).toContain('story.fishing.ui.phase.landed');
        expect(action(el).textContent).toContain('story.fishing.ui.lake.action.cast');
    }

    for (const pollFirst of [false, true]) {
        const order = pollFirst ? 'the poll hears it first' : 'the bridge hears it first';
        it(`pad A with focus on the action button (${order})`, () => {
            const { fixture, el, lake, bridge } = atTheBite();
            action(el).focus();
            padA(lake, bridge, pollFirst);
            expectLandedOnce(fixture, el, lake);
            // The next press is the Cast the card offers — once.
            padA(lake, bridge, pollFirst);
            expect(fishing.cast).toHaveBeenCalledOnce();
        });

        it(`pad A with focus on the canvas (${order})`, () => {
            const { fixture, el, lake, bridge } = atTheBite();
            el.querySelector('canvas')!.focus();
            padA(lake, bridge, pollFirst);
            expectLandedOnce(fixture, el, lake);
        });
    }

    for (const key of ['e', ' ']) {
        const name = key === ' ' ? 'Space' : key.toUpperCase();
        it(`${name} with focus on the canvas`, () => {
            const { fixture, el, lake } = atTheBite();
            pressKey(el.querySelector('canvas')!, key);
            expectLandedOnce(fixture, el, lake);
        });

        it(`${name} with focus on the action button`, () => {
            const { fixture, el, lake } = atTheBite();
            pressKey(action(el), key);
            expectLandedOnce(fixture, el, lake);
        });
    }

    it('Enter with focus on the canvas', () => {
        const { fixture, el, lake } = atTheBite();
        pressKey(el.querySelector('canvas')!, 'Enter');
        expectLandedOnce(fixture, el, lake);
    });

    it('Enter with focus on the action button', () => {
        const { fixture, el, lake } = atTheBite();
        pressKey(action(el), 'Enter');
        expectLandedOnce(fixture, el, lake);
    });

    for (const kind of ['mouse', 'touch']) {
        it(`a ${kind} press on the action button`, () => {
            const { fixture, el, lake } = atTheBite();
            action(el).dispatchEvent(pointer('pointerdown', { kind }));
            action(el).dispatchEvent(pointer('pointerup', { kind }));
            action(el).dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
            expectLandedOnce(fixture, el, lake);
        });
    }

    it('a screen reader\'s click (detail 0, no pad button down) still strikes', () => {
        const { fixture, el, lake } = atTheBite();
        action(el).click();
        expectLandedOnce(fixture, el, lake);
    });

    it('pad A on another control is that control\'s click — no strike, no cast', () => {
        const { el, lake, bridge } = atTheBite();
        el.querySelector<HTMLButtonElement>('.stage-tools button')!.focus();
        padA(lake, bridge, false);
        expect(lake.controlsOpen()).toBe(true);
        expect(fishing.press).not.toHaveBeenCalled();
        expect(fishing.cast).not.toHaveBeenCalled();
        expect(fishing.phase()).toBe('bite');
    });
});

/**
 * The reel (owner ask 2026-10-21: "more like our FriendSlop fishing… hold
 * down to move the fish to line up with a moving bar"). The sim is the
 * machine's; this is the seam — every way of holding reaches
 * `setReelHold`, the HUD draws the machine's frame, and it says in words
 * what the colours say.
 */
describe('LakesideViewComponent — the reel: hold to lift the band', () => {
    interface Lake {
        frame(dtSec: number): unknown;
        interrupted: { set(v: boolean): void };
        checkStrikeButtons(pad: Gamepad | null, mayAct?: boolean): void;
    }

    afterEach(() => {
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
    });

    function onTheReel(reel: Partial<ReelView> = {}) {
        const { fixture, el } = render();
        const lake = fixture.componentInstance as unknown as Lake;
        lake.interrupted.set(false);
        hook(reel);
        fixture.detectChanges();
        return { fixture, el, lake };
    }

    const holds = () => fishing.setReelHold.mock.calls.map(call => call[0]);

    it('draws the column, the band, the fish and the meter from the machine\'s frame', () => {
        const { fixture, el } = onTheReel({ zonePos: 0.25, zoneSize: 0.3, fish: 0.6, progress: 0.45, inZone: false });
        const reel = el.querySelector<HTMLElement>('.reel')!;
        expect(reel.getAttribute('role')).toBe('group');
        expect(reel.getAttribute('aria-label')).toBe('story.fishing.ui.lake.reel.label');
        const band = reel.querySelector<HTMLElement>('.reel-band')!;
        expect(band.style.bottom).toBe('25%');
        expect(band.style.height).toBe('30%');
        expect(reel.querySelector<HTMLElement>('.reel-fish')!.style.bottom).toBe('60%');
        const meter = reel.querySelector<HTMLElement>('[role="progressbar"]')!;
        expect(meter.getAttribute('aria-label')).toBe('story.fishing.ui.lake.reel.meter');
        // Read out in tens, so a reader is not told every frame; the fill is exact.
        expect(meter.getAttribute('aria-valuetext')).toBe('50%');
        expect(meter.getAttribute('aria-valuenow')).toBe('45');
        expect(meter.querySelector<HTMLElement>('.lib-progress-bar__fill')!.style.height).toBe('45%');
        // Off the fish: said in words, not colour alone (1.4.1).
        expect(reel.querySelector('.reel-state')?.textContent).toContain('story.fishing.ui.lake.reel.off');
        expect(band.classList).not.toContain('reel-band--on');
        hook({ fish: 0.4, inZone: true });
        fixture.detectChanges();
        expect(reel.querySelector('.reel-state')?.textContent).toContain('story.fishing.ui.lake.reel.on');
        expect(reel.querySelector('.reel-band')!.classList).toContain('reel-band--on');
        // The same panel, updated in place (the pointer holding it keeps its capture).
        expect(el.querySelector('.reel')).toBe(reel);
    });

    it('names the button to hold, and calls a hard fighter a big one', () => {
        const { fixture, el } = onTheReel({ diff: 0.14 });
        expect(el.querySelector('.reel-title')?.textContent).toContain('story.fishing.ui.phase.reel');
        expect(el.querySelector('.reel-prompt')?.textContent).toMatch(/story\.fishing\.ui\.lake\.reel\.prompt\.(keyboard|gamepad|touch)/);
        expect(action(el).textContent).toContain('story.fishing.ui.lake.action.reel');
        hook({ diff: 0.74 });
        fixture.detectChanges();
        expect(el.querySelector('.reel-title')?.textContent).toContain('story.fishing.ui.lake.reel.big');
    });

    it('stills the fish\'s wiggle under reduced motion; the positions are the game and still move', () => {
        const { fixture, el } = onTheReel();
        const settings = TestBed.inject(UiSettingsService);
        settings.setReduceMotion(false);
        fixture.detectChanges();
        expect(el.querySelector('.reel')!.classList).not.toContain('reel--still');
        settings.setReduceMotion(true);
        fixture.detectChanges();
        expect(el.querySelector('.reel')!.classList).toContain('reel--still');
        hook({ fish: 0.9 });
        fixture.detectChanges();
        expect(el.querySelector<HTMLElement>('.reel-fish')!.style.bottom).toBe('90%');
    });

    it('the strike key, held, holds the reel until it comes up — from the bite onwards', () => {
        const { fixture, el } = render();
        (fixture.componentInstance as unknown as Lake).interrupted.set(false);
        fishing.press.mockImplementation(() => hook());
        fishing.phase.set('bite');
        fixture.detectChanges();
        const down = new KeyboardEvent('keydown', { key: 'e', code: 'KeyE', bubbles: true, cancelable: true });
        action(el).dispatchEvent(down);
        expect(fishing.press).toHaveBeenCalledOnce();
        expect(holds()).toEqual([true]);
        // Auto-repeat is neither a strike nor a second hold.
        action(el).dispatchEvent(new KeyboardEvent('keydown', { key: 'e', code: 'KeyE', repeat: true, bubbles: true, cancelable: true }));
        expect(fishing.press).toHaveBeenCalledOnce();
        expect(holds()).toEqual([true]);
        // The key comes up wherever focus is.
        window.dispatchEvent(new KeyboardEvent('keyup', { key: 'e', code: 'KeyE' }));
        expect(holds()).toEqual([true, false]);
        // A fresh press on the reel holds again; Space too, and both must come up.
        fixture.detectChanges();
        action(el).dispatchEvent(new KeyboardEvent('keydown', { key: 'e', code: 'KeyE', bubbles: true, cancelable: true }));
        el.querySelector('canvas')!.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true }));
        window.dispatchEvent(new KeyboardEvent('keyup', { key: 'e', code: 'KeyE' }));
        expect(holds()).toEqual([true, false, true]);
        window.dispatchEvent(new KeyboardEvent('keyup', { key: ' ', code: 'Space' }));
        expect(holds()).toEqual([true, false, true, false]);
        expect(fishing.press).toHaveBeenCalledOnce();
    });

    it('a finger or the mouse holds on the button, the reel panel, or anywhere on the lake', () => {
        const { fixture, el } = onTheReel();
        const layer = el.querySelector<HTMLElement>('.hold-layer')!;
        expect(layer.getAttribute('aria-hidden')).toBe('true');
        for (const target of [action(el), el.querySelector<HTMLElement>('.reel')!, layer]) {
            fishing.setReelHold.mockClear();
            target.dispatchEvent(pointer('pointerdown', { id: 7, kind: 'touch' }));
            expect(holds()).toEqual([true]);
            target.dispatchEvent(pointer('pointerup', { id: 7, kind: 'touch' }));
            expect(holds()).toEqual([true, false]);
        }
        // Two fingers: the hold lasts until the last one lifts.
        fishing.setReelHold.mockClear();
        layer.dispatchEvent(pointer('pointerdown', { id: 1 }));
        action(el).dispatchEvent(pointer('pointerdown', { id: 2 }));
        layer.dispatchEvent(pointer('pointerup', { id: 1 }));
        expect(holds()).toEqual([true]);
        action(el).dispatchEvent(pointer('pointercancel', { id: 2 }));
        expect(holds()).toEqual([true, false]);
        // A mouse's right button is not a hold.
        layer.dispatchEvent(pointer('pointerdown', { id: 3, kind: 'mouse', button: 2 }));
        expect(holds()).toEqual([true, false]);
        // While the reel runs, the camera does not orbit under the finger.
        expect(fixture.componentInstance.camera.goal.az).toBe(FISHING_3D.orbit.startAzimuth);
    });

    it('the pad\'s strike button holds for as long as it is down', () => {
        const { lake } = onTheReel();
        lake.checkStrikeButtons(strikePad(false));
        lake.checkStrikeButtons(strikePad(true));
        lake.checkStrikeButtons(strikePad(true));
        expect(holds()).toEqual([true]);
        lake.checkStrikeButtons(strikePad(false));
        expect(holds()).toEqual([true, false]);
        // A pad that is unplugged mid-hold lets go.
        lake.checkStrikeButtons(strikePad(true));
        lake.checkStrikeButtons(null);
        expect(holds()).toEqual([true, false, true, false]);
        // A strike on the reel is never a second strike.
        expect(fishing.press).not.toHaveBeenCalled();
    });

    it('a screen reader\'s activation (detail 0) toggles the hold, since it cannot hold', () => {
        const { el } = onTheReel();
        action(el).click();
        expect(holds()).toEqual([true]);
        expect(action(el).getAttribute('aria-pressed')).toBe('false');
        action(el).click();
        expect(holds()).toEqual([true, false]);
    });

    it('the button says when it is held (aria-pressed), and only on the reel', () => {
        const { fixture, el } = onTheReel();
        expect(action(el).getAttribute('aria-pressed')).toBe('false');
        action(el).dispatchEvent(pointer('pointerdown', { id: 4 }));
        fixture.detectChanges();
        expect(action(el).getAttribute('aria-pressed')).toBe('true');
        fishing.phase.set('landed');
        fixture.detectChanges();
        expect(action(el).getAttribute('aria-pressed')).toBeNull();
    });

    it('the reel ending lets go of every hold, and a key still down is not a hold on the next one', () => {
        const { fixture, el } = onTheReel();
        action(el).dispatchEvent(new KeyboardEvent('keydown', { key: 'e', code: 'KeyE', bubbles: true, cancelable: true }));
        el.querySelector('.hold-layer')!.dispatchEvent(pointer('pointerdown', { id: 9 }));
        expect(holds()).toEqual([true]);
        fishing.phase.set('missed');
        fixture.detectChanges();
        expect(holds()).toEqual([true, false]);
        expect(el.querySelector('.reel')).toBeNull();
        expect(el.querySelector('.hold-layer')).toBeNull();
        window.dispatchEvent(new KeyboardEvent('keyup', { key: 'e', code: 'KeyE' }));
        expect(holds()).toEqual([true, false]);
    });

    it('a fish that got away off the reel says so, and points at Easy reel', () => {
        const { fixture, el } = render();
        fishing.snapshot3d.set({ phase: 'missed', tier: 'rare', reel: { ...REEL_AT_REST, progress: 0 }, escaped: true });
        fishing.phase.set('missed');
        fixture.detectChanges();
        expect(el.querySelector('.result')?.textContent).toContain('story.fishing.ui.phase.escaped');
        expect(el.querySelector('.result-tip')?.textContent).toContain('story.fishing.ui.lake.escapedTip');
        // Once Easy reel is on, the tip goes.
        fishing.easyReel.set(true);
        fixture.detectChanges();
        expect(el.querySelector('.result-tip')).toBeNull();
    });

    it('Easy reel is a labelled, described checkbox in the Controls panel', () => {
        const { fixture, el } = render();
        const box = el.querySelector<HTMLInputElement>('#lake-controls-panel input.easy-reel')!;
        expect(box.closest('label')?.textContent).toContain('story.fishing.ui.easyReel');
        expect(el.querySelector(`#${box.getAttribute('aria-describedby')}`)?.textContent).toContain(
            'story.fishing.ui.easyReelHint',
        );
        box.checked = true;
        box.dispatchEvent(new Event('change', { bubbles: true }));
        fixture.detectChanges();
        expect(fishing.setEasyReel).toHaveBeenCalledWith(true);
        expect(box.checked).toBe(true);
    });
});
