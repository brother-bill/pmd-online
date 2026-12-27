import { Component, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ScreenNoticeService } from '../../../core/services/screen-notice/screen-notice.service';
import { LibGamepadButton, LibGamepadHapticsService, LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import * as THREE from 'three';

import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { InputBindingsService } from '../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../core/services/input/input-device.service';
import { INPUT_ACTIONS } from '../../../shared/config/input-bindings.config';
import { keyEchoTranslation } from '../../../../testing/fakes/translation';
import { SaveService } from '../../../core/services/save/save.service';
import { SceneService } from '../../../core/services/scene/scene.service';
import { TouchDeviceService } from '../../../core/services/touch-device/touch-device.service';
import { View3dTouchService } from '../../../core/services/touch-device/view-3d-touch.service';
import { FISHING_3D } from '../config/fishing-3d.config';
import { setVirtualButton, setVirtualPadEnabled } from '../../../shared/lib/input/virtual-pad';
import {
    type FishingCatchView,
    FishingService,
    type FishingUiPhase,
} from '../services/fishing.service';
import type { PierAngler, RareCatch } from '../lib/pier/pier-anglers';
import { PierService } from '../services/pier.service';
import type { FishingSnapshot3d } from '../lib/fishing-machine-3d';
import type { ReelView } from '../lib/reel-sim';
import { HudDockItemDirective } from '../../../shared/components/overlays/hud-dock/hud-dock-item.directive';
import { HudDockService, type HudDockSide } from '../../../shared/components/overlays/hud-dock/hud-dock.service';
import { UiSettingsService } from '../../../core/services/ui-settings/ui-settings.service';
import { GraphicsSettingsService } from '../../../core/services/graphics/graphics-settings.service';
import { GRAPHICS } from '../../../shared/config/graphics.config';
import { graphicsPreset, withGraphicsControl, type GraphicsPreset } from '../../../shared/lib/graphics/graphics-settings';
import { BALANCE } from '../../../shared/config/balance.config';
import { Scenes } from '../../../shared/enums/scenes';
import { AppEvents, EventBus } from '../../../shared/events';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { ChatService } from '../../multiplayer/services/chat.service';
import { EmoteService } from '../../multiplayer/services/emote.service';
import { EmoteWheelComponent } from '../../multiplayer/ui/emote-wheel/emote-wheel.component';
import { LakesideViewComponent } from './lakeside-view.component';
import { FestivalAfterglowService } from '../../story/services/festival-afterglow.service';
import type { FestivalId } from '../../story/lib/festival-afterglow';
import type { CampSeason } from '../../../shared/config/pack-seasons.config';
import type { LakesideGrass } from './lakeside-grass';
import type { LakeTextures } from './lakeside-textures';
import { ThreeStage } from '../../../shared/lib/three/three-stage';
import { lakeArmsRect } from './lake-layout';
import { pierFeet } from './lake-pier';
import { LakesideAnglers } from './lakeside-anglers';
import { LAKESIDE_FLYER_DEX_ID } from './lakeside-wildlife';
import { PMD_BILLBOARD_DEPTH_NUDGE, type PmdBillboard } from '../../../shared/lib/three/pmd-billboard';
import { isPlaceDrawn, PIER_PLACES } from '../lib/pier/pier-places';
import { lakeFogRange, lakeGraphics, lakeSceneryCount, LakesideScene } from './lakeside-scene';

function fakeFishing() {
    const phase = signal<FishingUiPhase>('idle');
    return {
        phase,
        snapshot3d: signal<FishingSnapshot3d | null>(null),
        setReelHold: vi.fn(),
        active: computed(() => phase() !== 'idle'),
        messages: signal<readonly string[]>([]),
        lastCatch: signal<FishingCatchView | null>(null),
        cast: vi.fn(async () => phase.set('starting')),
        start: vi.fn(async () => phase.set('starting')),
        press: vi.fn(),
        end: vi.fn(() => {
            phase.set('idle');
        }),
        leave: vi.fn(async () => undefined),
        lakeOpened: vi.fn(),
        lakeClosed: vi.fn(),
        advance: vi.fn(),
        keepCatch: vi.fn(() => true),
        releaseCatch: vi.fn(async () => true),
    };
}

let fishing = fakeFishing();
/** `PierService` as the view reads it: the arms are up. */
let armsUp = signal(false);
/** …and who else is fishing. */
let anglers = signal<readonly PierAngler[]>([]);
/** …and the last rare catch among them. */
let rareCatch = signal<RareCatch | null>(null);
const soundFx = { play: vi.fn() };

/** `ServerClock` at a pinned instant; `resync` is a re-sync that moves it. */
function fakeClock(iso: string) {
    let now = new Date(iso);
    const listeners = new Set<() => void>();
    return {
        now: () => now,
        gameDay: () => iso.slice(0, 10),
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

function render(opts: { touch?: boolean; afterglow?: FestivalId | null; armsUp?: boolean } = {}) {
    const loop = { sleep: vi.fn(), wake: vi.fn() };
    fishing = fakeFishing();
    armsUp = signal(opts.armsUp ?? false);
    anglers = signal<readonly PierAngler[]>([]);
    rareCatch = signal<RareCatch | null>(null);
    // Noon in New York (EDT): day.
    clock = fakeClock('2026-09-25T16:00:00.000Z');
    soundFx.play.mockReset();
    TestBed.configureTestingModule({
        imports: [LakesideViewComponent],
        providers: [
            { provide: TranslationService, useValue: keyEchoTranslation() },
            { provide: SceneService, useValue: { getCurrentScene: () => ({ game: { loop } }) } },
            { provide: SaveService, useValue: { getTownLook: () => Promise.resolve({ leader: undefined, look: undefined }) } },
            { provide: FishingService, useValue: fishing as unknown as FishingService },
            { provide: PierService, useValue: { armsUp, anglers, rareCatch, count: computed(() => anglers().length) } },
            { provide: ChatService, useValue: { chatEnabled: signal(false), sendEmote: () => false } },
            { provide: PartySessionService, useValue: { isPartyPeer: () => false, inWorld: () => true, partyTag: () => null } },
            { provide: LibSoundFxService, useValue: soundFx },
            { provide: ServerClock, useValue: clock },
            { provide: TouchDeviceService, useValue: { isTouchDevice: signal(opts.touch ?? false) } },
            { provide: FestivalAfterglowService, useValue: { current: () => Promise.resolve(opts.afterglow ?? null) } },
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

    it.each([
        [0, null],
        [1, 'story.fishing.ui.pier.othersOne'],
        [2, 'story.fishing.ui.pier.others {"n":2}'],
    ])('with %i others fishing, the canvas\'s name says %s', async (count, sentence) => {
        const { fixture, el } = render();
        await fixture.whenStable();
        anglers.set(Array.from({ length: count }, (_, arrival) => ({ arrival, party: false, held: null, place: null, peer: { peerId: `p${arrival}`, name: 'Ann', species: 'Pikachu' } })) as unknown as readonly PierAngler[]);
        fixture.detectChanges();
        const parts = ['story.fishing.ui.lake.scene.day', sentence, 'story.fishing.ui.lake.phase.cast'];
        expect(el.querySelector('canvas')!.getAttribute('aria-label')).toBe(parts.filter(Boolean).join(' '));
    });

    it("says the festival's lanterns are in the sky while its afterglow lasts, and only then", async () => {
        const lit = render({ afterglow: 'act2' });
        await lit.fixture.whenStable();
        lit.fixture.detectChanges();
        expect(lit.el.querySelector('canvas')!.getAttribute('aria-label')).toContain('story.fishing.ui.lake.scene.lanterns');
        lit.fixture.destroy();
        TestBed.resetTestingModule();
        const plain = render({ afterglow: null });
        await plain.fixture.whenStable();
        plain.fixture.detectChanges();
        expect(plain.el.querySelector('canvas')!.getAttribute('aria-label')).not.toContain('lanterns');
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

    it('tells the scene of a new cast on the press itself, before the session gets as far as the wait', () => {
        const { fixture, el } = render();
        const setReelPhase = vi.fn();
        const lake = fixture.componentInstance as unknown as { interrupted: { set(v: boolean): void }; scene: unknown };
        lake.interrupted.set(false);
        lake.scene = { setReelPhase, showCatch: vi.fn(async () => true), dispose: vi.fn() };
        fishing.phase.set('landed');
        fixture.detectChanges();
        setReelPhase.mockClear();
        action(el).dispatchEvent(pointer('pointerdown', { kind: 'mouse' }));
        // No render in between: the session may be waiting for a bite by the next one.
        expect(setReelPhase.mock.calls).toEqual([['starting']]);
        fishing.phase.set('wait');
        fixture.detectChanges();
        expect(setReelPhase.mock.calls).toEqual([['starting'], ['wait']]);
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
            // The miss card says it got away, and nothing more.
            expect(el.querySelector('.result')?.textContent).toContain('story.fishing.ui.phase.missed');
            expect(el.querySelector('.result-tip')).toBeNull();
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

    it('stands the Town look on the jetty with its coat and, for a Spinda, its own spots (doc 94 §7)', async () => {
        const { fixture } = render();
        const save = TestBed.inject(SaveService) as unknown as { getTownLook: () => Promise<unknown> };
        const lake = fixture.componentInstance as unknown as { scene: unknown; showLeader(): Promise<void> };
        const showLeader = vi.fn(async () => true);
        lake.scene = { showLeader, dispose: vi.fn() };
        const spinda = { id: 'r1', species: 'Spinda', dexNo: 327, shiny: true, spotSeed: 0x2c5e91a7 };
        save.getTownLook = () => Promise.resolve({ leader: spinda, look: spinda });
        await lake.showLeader();
        expect(showLeader).toHaveBeenLastCalledWith({ dexId: '327', shiny: true, spots: 0x2c5e91a7 });
        // The look picked at Chansey, and the Mega its held stone shows in town, as everybody else sees them.
        const alt = { id: 'r3', species: 'Bulbasaur', dexNo: 1, shiny: true, look: 1 };
        save.getTownLook = () => Promise.resolve({ leader: spinda, look: alt });
        await lake.showLeader();
        expect(showLeader).toHaveBeenLastCalledWith({ dexId: '1', shiny: true, look: '0001' });
        const mega = { id: 'r4', species: 'Venusaur', dexNo: 3, shiny: false, heldItem: 'venusaurite' };
        save.getTownLook = () => Promise.resolve({ leader: mega, look: mega });
        await lake.showLeader();
        expect(showLeader).toHaveBeenLastCalledWith({ dexId: '3', mega: 'Mega' });
        // Any other species carries no seed at all.
        const pikachu = { id: 'r2', species: 'Pikachu', dexNo: 25, shiny: false };
        save.getTownLook = () => Promise.resolve({ leader: pikachu, look: pikachu });
        await lake.showLeader();
        expect(showLeader).toHaveBeenLastCalledWith({ dexId: '25' });
        lake.scene = null;
    });

    it('stands a leader and draws a catch in the form it is, not its usual one (player report 2026-12-24)', async () => {
        const { fixture } = render();
        const save = TestBed.inject(SaveService) as unknown as { getTownLook: () => Promise<unknown> };
        const lake = fixture.componentInstance as unknown as {
            scene: unknown;
            showLeader(): Promise<void>;
            drawCatch(caught: { kind: 'pokemon'; label: string; species: string; shiny?: boolean }): void;
        };
        const showLeader = vi.fn(async () => true);
        const showCatch = vi.fn(async () => true);
        lake.scene = { showLeader, showCatch, dispose: vi.fn() };
        const stand = async (look: object) => {
            save.getTownLook = () => Promise.resolve({ leader: look, look });
            await lake.showLeader();
        };
        await stand({ id: 'r1', species: 'Marowak-Alola', dexNo: 105, shiny: false });
        expect(showLeader).toHaveBeenLastCalledWith({ dexId: '105', form: '0001' });
        await stand({ id: 'r2', species: 'Unown', dexNo: 201, shiny: true, arrivedAs: { name: 'Unown-B' } });
        expect(showLeader).toHaveBeenLastCalledWith({ dexId: '201', shiny: true, form: '0001' });

        lake.drawCatch({ kind: 'pokemon', label: 'Qwilfish-Hisui', species: 'Qwilfish-Hisui', shiny: true });
        expect(showCatch).toHaveBeenLastCalledWith({ kind: 'pokemon', dexId: '0211', shiny: true, form: '0001' });
        lake.drawCatch({ kind: 'pokemon', label: 'Magikarp', species: 'Magikarp', shiny: false });
        expect(showCatch).toHaveBeenLastCalledWith({ kind: 'pokemon', dexId: '0129', shiny: false });
        lake.scene = null;
    });

    it('says its controls as the canvas\'s hidden description, with no Controls panel and no fishing options', () => {
        const { el } = render();
        const hint = el.querySelector<HTMLElement>('#lake-controls-hint')!;
        expect(hint.hidden).toBe(true);
        expect(el.querySelector('canvas')!.getAttribute('aria-describedby')).toBe('lake-controls-hint');
        expect(el.querySelector('#lake-controls-panel')).toBeNull();
        expect(el.querySelector('[aria-controls="lake-controls-panel"]')).toBeNull();
        expect(el.querySelector('input[type="checkbox"]')).toBeNull();
    });

    it('words the description from the player\'s bindings, on the device in hand', () => {
        const { el, fixture } = render();
        const params = vi.spyOn(TestBed.inject(TranslationService), 'instant');
        // A remap re-words it: the bindings are read live.
        TestBed.inject(InputBindingsService).setBinding(INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT, { keys: ['z'] });
        fixture.detectChanges();
        const call = params.mock.calls.filter(([key]) => key === 'story.fishing.ui.lake.controls.keyboard').at(-1);
        expect(call?.[1]).toEqual({
            strike: 'story.controls.key.space',
            turnLeft: 'Z',
            turnRight: 'story.controls.key.period',
            zoomIn: '=',
            zoomOut: '-',
            recentre: 'C',
        });
        expect(el.querySelector('#lake-controls-hint')!.textContent).toContain('story.fishing.ui.lake.controls.keyboard');
        TestBed.inject(InputBindingsService).reset();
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

    it('is the camp\'s stage-set camera on the lake\'s numbers: a fixed pitch, stops within ±π/4, the leader held', () => {
        const { fixture } = render();
        const camera = fixture.componentInstance.camera;
        expect(camera.goal).toEqual({ az: FISHING_3D.camera.startAzimuth, polar: FISHING_3D.camera.pitch, dist: FISHING_3D.camera.startDistance });
        expect(FISHING_3D.camera.stops).toContain(FISHING_3D.camera.startAzimuth);
        for (const stop of FISHING_3D.camera.stops) expect(Math.abs(stop)).toBeLessThanOrEqual(Math.PI / 4);
        expect([FISHING_3D.camera.minDistance, FISHING_3D.camera.maxDistance]).toEqual([4, 18]);
        expect(camera.pivot).toEqual({ x: FISHING_3D.leaderAnchor[0], z: FISHING_3D.leaderAnchor[2] });
        // No follow: the frame hands the camera no target, so the pivot stays on the leader.
        (fixture.componentInstance as unknown as { frame(dt: number): unknown }).frame(1);
        expect(camera.pivot).toEqual({ x: FISHING_3D.leaderAnchor[0], z: FISHING_3D.leaderAnchor[2] });
    });

    it('turns, zooms and recentres on the player\'s camera keys; no drag orbits, the wheel zooms', () => {
        const { el, fixture } = render();
        const release = TestBed.inject(DialogService).claimInput({ element: el, cancel: () => undefined });
        const camera = fixture.componentInstance.camera;
        const canvas = el.querySelector('canvas')!;
        canvas.focus();
        const key = (type: 'keydown' | 'keyup', k: string) => {
            const event = new KeyboardEvent(type, { key: k, bubbles: true, cancelable: true });
            canvas.dispatchEvent(event);
            return event;
        };
        const start = camera.stop;
        expect(key('keydown', '.').defaultPrevented).toBe(true);
        key('keyup', '.');
        expect(camera.stop).toBe(start + 1);
        key('keydown', ',');
        key('keyup', ',');
        key('keydown', ',');
        key('keyup', ',');
        expect(camera.stop).toBe(start - 1);
        // Zoom is held: one frame of it moves the goal.
        key('keydown', '-');
        (fixture.componentInstance as unknown as { frame(dt: number): unknown }).frame(0.1);
        key('keyup', '-');
        expect(camera.goal.dist).toBeGreaterThan(FISHING_3D.camera.startDistance);
        key('keydown', 'c');
        key('keyup', 'c');
        expect(camera.goal).toEqual({ az: FISHING_3D.camera.startAzimuth, polar: FISHING_3D.camera.pitch, dist: FISHING_3D.camera.startDistance });
        // A drag is not an orbit.
        canvas.dispatchEvent(pointer('pointerdown', { id: 2, x: 0, y: 0, kind: 'mouse' }));
        canvas.dispatchEvent(pointer('pointermove', { id: 2, x: 200, y: 80, kind: 'mouse' }));
        canvas.dispatchEvent(pointer('pointerup', { id: 2, x: 200, y: 80, kind: 'mouse' }));
        expect(camera.goal.az).toBe(FISHING_3D.camera.startAzimuth);
        canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }));
        expect(camera.goal.dist).toBeGreaterThan(FISHING_3D.camera.startDistance);
        release();
    });

    it('leaves the reel\'s keys to the reel: a strike key or Enter on the canvas is never the camera\'s', () => {
        const { el, fixture } = render();
        const release = TestBed.inject(DialogService).claimInput({ element: el, cancel: () => undefined });
        // A remap that puts a camera turn on the strike key: the reel keeps it.
        TestBed.inject(InputBindingsService).setBinding(INPUT_ACTIONS.CAMP_CAMERA_TURN_RIGHT, { keys: ['e'] });
        TestBed.inject(InputBindingsService).setBinding(INPUT_ACTIONS.HOME_CAMERA_RECENTRE, { keys: ['enter'] });
        fishing.phase.set('bite');
        fixture.detectChanges();
        const camera = fixture.componentInstance.camera;
        const start = camera.stop;
        const canvas = el.querySelector('canvas')!;
        canvas.focus();
        canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', bubbles: true, cancelable: true }));
        expect(fishing.press).toHaveBeenCalledOnce();
        expect(camera.stop).toBe(start);
        fishing.phase.set('bite');
        fixture.detectChanges();
        canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        expect(fishing.press).toHaveBeenCalledTimes(2);
        TestBed.inject(InputBindingsService).reset();
        release();
    });

    it('takes no camera key while something is raised over the lake', () => {
        const { el, fixture } = render();
        const camera = fixture.componentInstance.camera;
        const start = camera.stop;
        const canvas = el.querySelector('canvas')!;
        canvas.focus();
        // No claim names the lake: a panel or a prompt has the keys.
        const press = new KeyboardEvent('keydown', { key: '.', bubbles: true, cancelable: true });
        canvas.dispatchEvent(press);
        expect(press.defaultPrevented).toBe(false);
        expect(camera.stop).toBe(start);
    });

    it('a desktop gets the camp\'s full camera strip, Recenter labelled, and no pinch hint', () => {
        const { el, fixture } = render();
        const strip = el.querySelector<HTMLElement>('.stage-corner app-view-3d-camera-tools')!;
        expect(strip.getAttribute('role')).toBe('group');
        expect(strip.getAttribute('aria-label')).toBe('story.home.view3d.camera.label');
        const commands = [...strip.querySelectorAll<HTMLButtonElement>('button[data-command]')].map(b => b.dataset['command']);
        expect(commands).toEqual(['turnLeft', 'turnRight', 'zoomIn', 'zoomOut', 'recentre']);
        expect(strip.querySelector('button.toggle')).toBeNull();
        const recentre = strip.querySelector<HTMLButtonElement>('button[data-command="recentre"]')!;
        expect(recentre.classList).toContain('labelled');
        expect(recentre.textContent?.trim()).toBe('story.home.view3d.recentre');
        expect(strip.querySelector('button[data-command="turnRight"]')!.getAttribute('aria-keyshortcuts')).toBe('.');
        expect(el.querySelector('app-view-3d-pinch-hint')).toBeNull();
        // Each button is one step of its gesture.
        const camera = fixture.componentInstance.camera;
        const start = camera.stop;
        strip.querySelector<HTMLButtonElement>('button[data-command="turnRight"]')!.click();
        expect(camera.stop).toBe(start + 1);
        strip.querySelector<HTMLButtonElement>('button[data-command="zoomIn"]')!.click();
        expect(camera.goal.dist).toBe(FISHING_3D.camera.startDistance - FISHING_3D.camera.zoomPerPress);
        recentre.click();
        expect(camera.stop).toBe(start);
        expect(camera.goal.dist).toBe(FISHING_3D.camera.startDistance);
        // No Controls disclosure is left among the stage's buttons.
        expect(el.textContent).not.toContain('story.fishing.ui.lake.controls.button');
    });

    it('a touch device gets the compact strip, its fold remembered, and the pinch hint, which goes once a pinch zooms (owner 2026-11-06)', () => {
        const { el, fixture } = render({ touch: true });
        const strip = el.querySelector<HTMLElement>('.stage-corner app-view-3d-camera-tools')!;
        const commands = [...strip.querySelectorAll<HTMLButtonElement>('button[data-command]')].map(b => b.dataset['command']);
        expect(commands).toEqual(['turnLeft', 'turnRight']);
        const toggle = strip.querySelector<HTMLButtonElement>('button.toggle')!;
        expect(toggle.getAttribute('aria-label')).toBe('story.home.view3d.camera.toggle');
        expect(toggle.getAttribute('aria-expanded')).toBe('true');
        toggle.click();
        fixture.detectChanges();
        expect(TestBed.inject(View3dTouchService).toolsCollapsed()).toBe(true);
        expect(toggle.getAttribute('aria-expanded')).toBe('false');
        TestBed.inject(View3dTouchService).setToolsCollapsed(false);
        expect(el.querySelector('app-view-3d-pinch-hint .hint')?.getAttribute('aria-label')).toBe('story.home.view3d.camera.pinch-hint');
        const camera = fixture.componentInstance.camera;
        const canvas = el.querySelector('canvas')!;
        canvas.dispatchEvent(pointer('pointerdown', { id: 1, x: 100, y: 100 }));
        canvas.dispatchEvent(pointer('pointerdown', { id: 2, x: 200, y: 100 }));
        canvas.dispatchEvent(pointer('pointermove', { id: 2, x: 300, y: 100 }));
        expect(camera.goal.dist).toBeLessThan(FISHING_3D.camera.startDistance);
        expect(TestBed.inject(View3dTouchService).pinchLearned()).toBe(true);
        TestBed.tick();
        fixture.detectChanges();
        expect(el.querySelector('app-view-3d-pinch-hint .hint')?.classList.contains('fading')).toBe(true);
    });

    it('has no Detail of its own: Settings → Video is where the lake’s detail is chosen', () => {
        const { el } = render();
        // The stage's one group is the camera strip; nothing offers a detail choice.
        expect([...el.querySelectorAll('[role="group"]')].map(group => group.getAttribute('aria-label'))).toEqual([
            'story.home.view3d.camera.label',
        ]);
        expect(el.textContent).not.toContain('story.fishing.ui.lake.quality');
    });

    it('applies Settings → Video live: the row with its preset, and the caps', () => {
        const { fixture } = render();
        const lake = fixture.componentInstance as unknown as { scene: unknown };
        const setGraphics = vi.fn();
        const setLimits = vi.fn();
        lake.scene = { setGraphics, setLimits, dispose: vi.fn() };
        const store = TestBed.inject(GraphicsSettingsService);
        store.setMode('low');
        TestBed.tick();
        expect(setGraphics).toHaveBeenLastCalledWith(graphicsPreset('low'), 'low');
        store.setLimit('devicePixelRatioCap', 1);
        store.setLimit('fpsCap', 30);
        TestBed.tick();
        expect(setLimits).toHaveBeenLastCalledWith({ devicePixelRatioCap: 1, fpsCap: 30 });
        lake.scene = null;
    });

    it('says Auto’s step down once, with the preset’s name, through the one screen notice (owner 2026-11-30)', () => {
        const { fixture, el } = render();
        const lake = fixture.componentInstance as unknown as { onAutoStepDown(step: { preset: string; tell: boolean }): void };
        const notices = TestBed.inject(ScreenNoticeService);
        // No box of the lake's own: the shell's notice is placed clear of the chat and this HUD.
        expect(el.querySelector('.graphics-notice')).toBeNull();
        lake.onAutoStepDown({ preset: 'medium', tell: false });
        expect(notices.current()).toBeNull();
        lake.onAutoStepDown({ preset: 'medium', tell: true });
        expect(notices.current()?.text).toContain('story.settings.video.stepDown.line');
        expect(notices.current()?.text).toContain('story.settings.video.preset.medium.name');
        expect(notices.current()?.dismissLabel).toContain('story.settings.video.stepDown.dismiss');
        // The lake's HUD keeps the notice off itself.
        for (const part of ['.stage-corner', '.lake-action']) {
            expect(el.querySelector(part)?.hasAttribute('data-screen-notice-avoid'), part).toBe(true);
        }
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

describe('LakesideViewComponent — whether we stand on the shared pier (doc 108 §5)', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
    });

    /** A lake whose scene builds: the renderer is a stand-in, and no frame ever runs. */
    async function openLake(opts: Parameters<typeof render>[0] = {}) {
        const createRenderer = vi.spyOn(ThreeStage.prototype as unknown as { createRenderer(): unknown }, 'createRenderer');
        createRenderer.mockImplementation(() => ({
            outputColorSpace: '',
            render: vi.fn(),
            setPixelRatio: vi.fn(),
            setSize: vi.fn(),
            getDrawingBufferSize: (target: { set(x: number, y: number): unknown }) => target.set(1, 1),
            info: { render: { calls: 0, triangles: 0 } },
            getContext: () => ({ getExtension: () => null, getParameter: () => '' }),
            dispose: vi.fn(),
            forceContextLoss: vi.fn(),
        }));
        vi.spyOn(globalThis, 'requestAnimationFrame').mockReturnValue(1);
        vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network in this spec'));
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const view = render(opts);
        await view.fixture.whenStable();
        return { ...view, lake: view.fixture.componentInstance as unknown as { scene: unknown; interrupt(): void } };
    }

    it('says the lake is open once its scene stands, and closed when the view goes', async () => {
        const { fixture, lake } = await openLake();
        expect(lake.scene).not.toBeNull();
        expect(fishing.lakeOpened).toHaveBeenCalledOnce();
        expect(fishing.lakeClosed).not.toHaveBeenCalled();
        fixture.destroy();
        expect(fishing.lakeClosed).toHaveBeenCalledOnce();
    });

    /** The lake opened in a view of this shape, and the pose its first frame is drawn at. */
    async function openIn(width: number, height: number, others: boolean) {
        vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, width, height));
        const view = await openLake({ armsUp: others });
        const { camera } = view.fixture.componentInstance;
        return { ...view, camera, drawn: () => camera.step(1 / 60, null).dist };
    }

    it.each([
        ['alone on a wide screen', 1280, 720, false, 9],
        ['alone on an upright phone', 390, 700, false, 9],
        ['with others on a wide screen', 1280, 720, true, 12],
        ['with others on an upright phone', 390, 700, true, 15],
    ])('opens %s at its own distance from the first frame, and Recenter returns there', async (_, width, height, others, dist) => {
        const { camera, drawn } = await openIn(width, height, others);
        expect(drawn()).toBe(dist);
        camera.zoomStep(-1);
        camera.turn(1);
        expect(camera.goal.dist).toBe(dist - FISHING_3D.camera.zoomPerPress);
        camera.recentre();
        expect(camera.goal).toEqual({ az: FISHING_3D.camera.startAzimuth, polar: FISHING_3D.camera.pitch, dist });
    });

    it('brings the arms up while the lake is open and moves no camera for them, Recenter\'s place included', async () => {
        const { fixture, lake, camera, drawn } = await openIn(1280, 720, false);
        const arms = vi.spyOn(lake.scene as LakesideScene, 'setPierArms');
        armsUp.set(true);
        fixture.detectChanges();
        expect(arms.mock.calls).toEqual([[true]]);
        expect(drawn()).toBe(9);
        camera.recentre();
        expect(camera.goal.dist).toBe(9);
    });

    it('stands the arms from the first frame when others are there as it opens', async () => {
        const arms = vi.spyOn(LakesideScene.prototype, 'setPierArms');
        await openLake({ armsUp: true });
        expect(arms).toHaveBeenLastCalledWith(true);
    });

    it('hands the scene everyone on the pier, as they come and go, and lets them load once your own Pokémon has answered', async () => {
        const drawn = vi.spyOn(LakesideScene.prototype, 'setAnglers');
        const load = vi.spyOn(LakesideScene.prototype, 'loadAnglers');
        const { fixture } = await openLake();
        expect(drawn.mock.calls).toEqual([[[]]]);
        await vi.waitFor(() => expect(load).toHaveBeenCalledOnce());
        const here = [{ arrival: 0, party: false, held: null, place: null, peer: { peerId: 'ann', name: 'Ann', species: 'Pikachu' } }] as unknown as readonly PierAngler[];
        const set = drawn.mockImplementation(() => undefined);
        anglers.set(here);
        fixture.detectChanges();
        expect(set).toHaveBeenLastCalledWith(here);
    });

    it('says it is closed when a standing lake is lost, before the line comes in', async () => {
        const { lake } = await openLake();
        fishing.phase.set('wait');
        lake.interrupt();
        expect(fishing.lakeClosed).toHaveBeenCalledOnce();
        expect(fishing.leave).toHaveBeenCalledOnce();
        expect(fishing.lakeClosed.mock.invocationCallOrder[0]).toBeLessThan(fishing.leave.mock.invocationCallOrder[0]);
    });

    it('never says a lake that could not draw is open', async () => {
        const { fixture } = render();
        await fixture.whenStable();
        expect(fishing.lakeOpened).not.toHaveBeenCalled();
    });
});

describe('LakesideViewComponent — the chat over the lake (owner 2026-12-26)', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
    });

    /** The chat as the shell mounts it: a template docked by the side the open view says. */
    @Component({
        imports: [HudDockItemDirective],
        template: `<ng-template appHudDockItem [dockSide]="side()"><button type="button" class="chat">chat</button></ng-template>`,
    })
    class DockedChat {
        readonly side = signal<HudDockSide>('view');
    }

    function open(opts: { touch?: boolean } = {}) {
        const { fixture, el } = render(opts);
        const lake = fixture.componentInstance as unknown as { interrupted: { set(v: boolean): void }; frame(dt: number): unknown };
        lake.interrupted.set(false);
        fixture.detectChanges();
        const chat = TestBed.createComponent(DockedChat);
        // TestBed takes the first component off the page for the second.
        document.body.append(el);
        onTestFinished(() => el.remove());
        chat.detectChanges();
        fixture.detectChanges();
        return { fixture, el, lake, chat, dock: TestBed.inject(HudDockService), button: () => el.querySelector<HTMLElement>('.chat') };
    }

    it('gives it a place after Cast in the Tab order, and takes it back under a side panel, a dead scene and on leaving', () => {
        const { fixture, el, lake, dock, button } = open();
        expect(dock.view()).not.toBeNull();
        expect(action(el).compareDocumentPosition(button()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        fixture.componentRef.setInput('covered', true);
        fixture.detectChanges();
        expect(dock.view()).toBeNull();
        fixture.componentRef.setInput('covered', false);
        fixture.detectChanges();
        expect(dock.view()).not.toBeNull();
        lake.interrupted.set(true);
        fixture.detectChanges();
        expect(dock.view()).toBeNull();
        lake.interrupted.set(false);
        fixture.detectChanges();
        fixture.destroy();
        expect(dock.view()).toBeNull();
    });

    it('rests it as its icon on a touch screen, and stands its composer outside the scene', () => {
        const desk = open();
        expect(desk.dock.view()!.compact()).toBe(false);
        desk.fixture.destroy();
        TestBed.resetTestingModule();
        const { fixture, el, chat, dock, button } = open({ touch: true });
        expect(dock.view()!.compact()).toBe(true);
        expect(button()!.closest('.stage')).not.toBeNull();
        chat.componentInstance.side.set('beside');
        chat.detectChanges();
        fixture.detectChanges();
        expect(button()!.closest('.stage')).toBeNull();
        expect(button()!.closest('.chat-beside')).not.toBeNull();
        // Still after Cast, and the scene is whole: nothing of it moved into the chat.
        expect(action(el).closest('.stage')).not.toBeNull();
    });

    it('takes focus back on the action button', () => {
        const { el, dock, button } = open();
        button()!.focus();
        dock.view()!.focusBack();
        expect(document.activeElement).toBe(action(el));
    });

    it('never casts or strikes on a pad press made in the chat', () => {
        const { fixture, el, lake, button } = open();
        const release = TestBed.inject(DialogService).claimInput({ element: el, cancel: () => undefined });
        setVirtualPadEnabled(true);
        onTestFinished(() => {
            setVirtualButton(LibGamepadButton.A, false);
            setVirtualPadEnabled(false);
        });
        const press = (down: boolean) => {
            setVirtualButton(LibGamepadButton.A, down);
            lake.frame(1 / 60);
        };
        press(false);
        button()!.focus();
        press(true);
        expect(fishing.cast).not.toHaveBeenCalled();
        fishing.phase.set('bite');
        fixture.detectChanges();
        press(false);
        press(true);
        expect(fishing.press).not.toHaveBeenCalled();
        // The bite is still there for the same button on the lake.
        press(false);
        action(el).focus();
        press(true);
        expect(fishing.press).toHaveBeenCalledOnce();
        release();
    });
});

describe('LakesideViewComponent — the emote wheel over the lake (doc 108 §4)', () => {
    const balance = BALANCE as { sharedPier: boolean };
    const shipped = balance.sharedPier;

    afterEach(() => {
        balance.sharedPier = shipped;
        setVirtualPadEnabled(false);
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
    });

    /**
     * The real lake and the real wheel beside it, as the shell mounts them,
     * over the real dialog layer: the pond's full view holds the modal flag
     * and the pad (`FullViewComponent`), and the wheel is outside it.
     */
    function open(opts: { sharedPier?: boolean; touch?: boolean } = {}) {
        balance.sharedPier = opts.sharedPier ?? true;
        const playSlot = vi.fn((_index: number) => true);
        const slots = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(id => ({ id, nameKey: id, glyph: id }));
        TestBed.overrideProvider(SceneService, {
            useValue: { getCurrentScene: () => ({ scene: { key: Scenes.DistrictSouth }, game: { loop: { sleep: vi.fn(), wake: vi.fn() } } }) },
        });
        TestBed.overrideProvider(EmoteService, {
            useValue: {
                enabled: signal(true), wheelOpen: signal(false), composing: signal(false), slotCount: slots.length,
                spokes: signal(slots), slots: signal(slots.map(slot => slot.id)), ownedDefs: signal(slots), speakerName: signal(''),
                canPlay: () => true, syncSpeaker: async () => undefined, setSlot: async () => undefined, playSlot,
            },
        });
        const { fixture, el } = render({ touch: opts.touch });
        const lake = fixture.componentInstance;
        const inner = lake as unknown as { interrupted: { set(v: boolean): void }; frame(dt: number): unknown };
        inner.interrupted.set(false);
        const dialogs = TestBed.inject(DialogService);
        const leave = vi.fn();
        const releases = [dialogs.holdModal(), dialogs.claimInput({ element: el, cancel: leave, guardConfirm: true })];
        fixture.detectChanges();
        const wheel = TestBed.createComponent(EmoteWheelComponent);
        const root = wheel.nativeElement as HTMLElement;
        // TestBed takes the first component off the page for the second.
        document.body.append(el, root);
        onTestFinished(() => {
            releases.forEach(release => release());
            el.remove();
            root.remove();
        });
        const detect = () => {
            fixture.detectChanges();
            wheel.detectChanges();
            // The wheel's button is drawn in the lake's lane.
            fixture.detectChanges();
        };
        detect();
        action(el).focus();

        const key = (type: 'keydown' | 'keyup', name: string, repeat = false) => {
            const event = new KeyboardEvent(type, { key: name, code: name === 'v' ? 'KeyV' : name, repeat, bubbles: true, cancelable: true });
            (document.activeElement ?? document.body).dispatchEvent(event);
            detect();
        };
        const bridge = TestBed.inject(LibGamepadService);
        setVirtualPadEnabled(true);
        inner.frame(1 / 60);
        /** A pad button as the app hears it: the bridge's event and the lake's own poll. */
        const pad = (button: number, down: boolean) => {
            setVirtualButton(button, down);
            bridge.setVirtualButton(button, down);
            detect();
            inner.frame(1 / 60);
            detect();
        };
        const goal = { ...lake.camera.goal };
        const untouched = () => {
            expect(fishing.cast).not.toHaveBeenCalled();
            expect(fishing.press).not.toHaveBeenCalled();
            expect(fishing.setReelHold).not.toHaveBeenCalled();
            expect(lake.camera.goal).toEqual(goal);
            expect(leave).not.toHaveBeenCalled();
        };
        const emotesButton = () => [...el.querySelectorAll<HTMLButtonElement>('.chat-lane button')].find(b => b.textContent!.includes('story.emote.wheel.open')) ?? null;
        return { fixture, el, lake, root, dialogs, detect, key, pad, playSlot, untouched, emotesButton, up: () => root.querySelector('.wheel') !== null };
    }

    it('has the Emotes button on a touch screen, gone while reeling and with the shared pier off', async () => {
        const t = open({ touch: true });
        for (const phase of ['idle', 'wait', 'bite'] as const) {
            fishing.phase.set(phase);
            t.detect();
            expect(t.emotesButton(), phase).not.toBeNull();
        }
        // A finger moves no focus until it lifts, so the button may still have it as it goes.
        t.emotesButton()!.focus();
        fishing.press.mockImplementation(() => fishing.phase.set('reel'));
        action(t.el).dispatchEvent(pointer('pointerdown', { kind: 'touch' }));
        t.detect();
        expect(t.emotesButton()).toBeNull();
        expect(document.activeElement).toBe(action(t.el));
        fishing.phase.set('landed');
        t.detect();
        t.emotesButton()!.click();
        await Promise.resolve();
        t.detect();
        expect(t.up()).toBe(true);
        TestBed.resetTestingModule();
        expect(open({ touch: true, sharedPier: false }).emotesButton()).toBeNull();
        TestBed.resetTestingModule();
        // With the chat's panel up there is a V or an LB to hold.
        expect(open().emotesButton()).toBeNull();
    });

    it('takes one press of A to open from the button, one to play, and neither reaches the lake', async () => {
        const t = open({ touch: true });
        // Past the pond's own guard against a press from before it opened.
        const opened = Date.now();
        vi.spyOn(Date, 'now').mockImplementation(() => opened + BALANCE.confirmGraceMs);
        fishing.phase.set('bite');
        t.detect();
        t.emotesButton()!.focus();
        t.pad(LibGamepadButton.A, true);
        await Promise.resolve();
        t.detect();
        expect(t.up()).toBe(true);
        t.pad(LibGamepadButton.A, false);
        expect(t.playSlot).not.toHaveBeenCalled();
        t.pad(LibGamepadButton.A, true);
        expect(t.playSlot).toHaveBeenCalledOnce();
        t.pad(LibGamepadButton.A, false);
        expect(t.up()).toBe(false);
        expect(document.activeElement).toBe(action(t.el));
        t.untouched();
        t.pad(LibGamepadButton.A, true);
        expect(fishing.press).toHaveBeenCalledOnce();
    });

    it.each([
        ['the strike', INPUT_ACTIONS.FISHING_STRIKE],
        ['a camera turn', INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT],
    ])('gives a press to %s alone when the player has bound it to LB, or to V', (_, bound) => {
        const t = open();
        const bindings = TestBed.inject(InputBindingsService);
        onTestFinished(() => bindings.reset());
        bindings.setBinding(bound, { keys: ['v'], buttons: [LibGamepadButton.LB] });
        fishing.phase.set('bite');
        t.detect();
        const before = t.lake.camera.goal.az;
        const turned = () => t.lake.camera.goal.az !== before;
        const strike = bound === INPUT_ACTIONS.FISHING_STRIKE;
        t.pad(LibGamepadButton.LB, true);
        expect(t.up()).toBe(false);
        t.pad(LibGamepadButton.LB, false);
        expect(fishing.press).toHaveBeenCalledTimes(strike ? 1 : 0);
        expect(turned()).toBe(!strike);
        t.key('keydown', 'v');
        expect(t.up()).toBe(false);
        t.key('keyup', 'v');
        expect(fishing.press).toHaveBeenCalledTimes(strike ? 2 : 0);
        expect(t.playSlot).not.toHaveBeenCalled();
    });

    it.each<FishingUiPhase>(['idle', 'wait', 'bite', 'landed', 'missed'])('opens while the lake is at "%s", on V and on LB', phase => {
        const t = open();
        fishing.phase.set(phase);
        t.detect();
        t.key('keydown', 'v');
        expect(t.up()).toBe(true);
        t.key('keydown', 'Escape');
        t.key('keyup', 'v');
        expect(t.up()).toBe(false);
        t.pad(LibGamepadButton.LB, true);
        expect(t.up()).toBe(true);
        t.pad(LibGamepadButton.LB, false);
        expect(t.up()).toBe(false);
        t.untouched();
    });

    it.each<[string, (t: ReturnType<typeof open>) => void]>([
        ['on the reel', () => fishing.phase.set('reel')],
        ['with a side panel open', t => t.fixture.componentRef.setInput('covered', true)],
        ['under a dialog', t => void t.dialogs.confirm({ title: 'a', message: 'b' } as never)],
        ['under the Dev tools hub', t => void t.dialogs.holdModal()],
    ])('refuses %s', (_, arrange) => {
        const t = open();
        arrange(t);
        t.detect();
        t.key('keydown', 'v');
        expect(t.up()).toBe(false);
        t.key('keyup', 'v');
        t.pad(LibGamepadButton.LB, true);
        expect(t.up()).toBe(false);
        expect(t.playSlot).not.toHaveBeenCalled();
    });

    it('refuses while the shared pier is switched off', () => {
        const t = open({ sharedPier: false });
        t.key('keydown', 'v');
        t.pad(LibGamepadButton.LB, true);
        expect(t.up()).toBe(false);
    });

    it('closes without sending when a fish takes the line to the reel, and does not come back for the same hold', () => {
        const t = open();
        t.pad(LibGamepadButton.LB, true);
        expect(t.up()).toBe(true);
        fishing.phase.set('reel');
        t.detect();
        expect(t.up()).toBe(false);
        expect(document.activeElement).toBe(action(t.el));
        fishing.phase.set('landed');
        t.detect();
        t.pad(LibGamepadButton.LB, false);
        expect(t.up()).toBe(false);
        expect(t.playSlot).not.toHaveBeenCalled();
    });

    it('keeps every key pressed in it off the reel and the camera, then hands focus back to the action button', () => {
        const t = open();
        fishing.phase.set('bite');
        t.detect();
        t.key('keydown', 'v');
        t.key('keydown', 'v', true);
        for (const name of ['ArrowRight', ',', '.', '=', '-', 'c', ' ', 'Enter']) {
            t.key('keydown', name);
            t.key('keyup', name);
        }
        expect(t.playSlot).toHaveBeenCalledExactlyOnceWith(1);
        // Enter still down as V comes up: its repeat on the button is not a strike.
        t.key('keydown', 'Enter');
        t.key('keyup', 'v');
        expect(document.activeElement).toBe(action(t.el));
        t.key('keydown', 'Enter', true);
        t.key('keydown', ' ', true);
        t.untouched();
        // The bite is still there for a press of its own.
        t.key('keydown', ' ');
        expect(fishing.press).toHaveBeenCalledOnce();
    });

    it('keeps every pad press made in it off the reel, the camera and the way out', () => {
        const t = open();
        fishing.phase.set('bite');
        t.detect();
        t.pad(LibGamepadButton.LB, true);
        for (const button of [LibGamepadButton.DPAD_RIGHT, LibGamepadButton.R3, LibGamepadButton.LT, LibGamepadButton.RT]) {
            t.pad(button, true);
            t.pad(button, false);
        }
        // A plays, and is still down as LB comes up.
        t.pad(LibGamepadButton.A, true);
        t.pad(LibGamepadButton.LB, false);
        expect(t.playSlot).toHaveBeenCalledExactlyOnceWith(1);
        expect(document.activeElement).toBe(action(t.el));
        t.untouched();
        t.pad(LibGamepadButton.A, false);
        // B cancels the wheel and is not the pond's Leave.
        t.pad(LibGamepadButton.LB, true);
        t.pad(LibGamepadButton.B, true);
        expect(t.up()).toBe(false);
        t.pad(LibGamepadButton.B, false);
        t.pad(LibGamepadButton.LB, false);
        t.untouched();
        t.pad(LibGamepadButton.A, true);
        expect(fishing.press).toHaveBeenCalledOnce();
    });
});

describe('LakesideViewComponent — cheering for a rare catch (doc 108 §4)', () => {
    const balance = BALANCE as { sharedPier: boolean };
    const shipped = balance.sharedPier;

    beforeEach(() => void (balance.sharedPier = true));
    afterEach(() => {
        balance.sharedPier = shipped;
        setVirtualPadEnabled(false);
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
    });

    const ANN = { arrival: 3, party: false, held: null, place: PIER_PLACES[1], peer: { peerId: 'ann', name: 'Ann', species: 'Pikachu' } } as unknown as PierAngler;

    function open(opts: { touch?: boolean } = {}) {
        const sendEmote = vi.fn((_id: string) => true);
        TestBed.overrideProvider(ChatService, { useValue: { chatEnabled: signal(true), sendEmote } });
        const { fixture, el } = render(opts);
        const lake = fixture.componentInstance as unknown as {
            interrupted: { set(v: boolean): void };
            frame(dt: number): unknown;
            scene: unknown;
            camera: LakesideViewComponent['camera'];
        };
        lake.interrupted.set(false);
        const cheerFor = vi.fn();
        lake.scene = { cheerFor, setAnglers: vi.fn(), setReelPhase: vi.fn(), dispose: vi.fn() };
        document.body.append(el);
        const release = TestBed.inject(DialogService).claimInput({ element: el, cancel: () => undefined });
        onTestFinished(() => {
            release();
            el.remove();
        });
        const land = (caught: Partial<RareCatch['caught']> = {}) => {
            anglers.set([ANN]);
            rareCatch.set({ angler: ANN.arrival, name: 'Ann', caught: { species: 'Dratini', tier: 'rare', shiny: false, ...caught }, at: performance.now() });
            fixture.detectChanges();
        };
        const key = (init: KeyboardEventInit, target: Element = document.activeElement!) => {
            const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
            target.dispatchEvent(event);
            fixture.detectChanges();
            return event;
        };
        const pad = (button: number, down: boolean) => {
            setVirtualButton(button, down);
            lake.frame(1 / 60);
            fixture.detectChanges();
        };
        fixture.detectChanges();
        action(el).focus();
        return {
            fixture, el, lake, sendEmote, cheerFor, land, key, pad,
            button: () => el.querySelector<HTMLButtonElement>('button.cheer'),
            said: () => el.querySelector('[data-said="news"]')!.textContent!.trim(),
        };
    }

    it('says it in a polite region that was already there, beside a button that takes no focus', () => {
        const t = open();
        const region = t.el.querySelector('[data-said="news"]')!;
        expect([region.getAttribute('role'), t.said(), t.button()]).toEqual(['status', '', null]);
        t.land();
        expect(t.el.querySelector('[data-said="news"]')).toBe(region);
        expect(t.said()).toBe('story.fishing.ui.pier.rareCatch {"name":"Ann","species":"Dratini"}');
        expect(region.contains(t.button())).toBe(false);
        expect(document.activeElement).toBe(action(t.el));
        // Your own bite stays the one assertive line.
        expect(t.el.querySelectorAll('[aria-live="assertive"], [role="alert"]')).toHaveLength(1);
        t.land({ shiny: true });
        expect(t.said()).toContain('shinyCatch');
    });

    it('names the key, the pad\'s button in words for a reader, and on touch neither', () => {
        const t = open();
        t.land();
        const device = TestBed.inject(InputDeviceService);
        const names = () => [t.button()!.textContent!.trim(), t.button()!.getAttribute('aria-label')];
        expect(names()).toEqual(['[H] story.fishing.ui.pier.cheer', '[H] story.fishing.ui.pier.cheer']);
        TestBed.inject(InputBindingsService).setBinding(INPUT_ACTIONS.FISHING_CHEER, { keys: ['k'] });
        t.fixture.detectChanges();
        expect(names()[0]).toBe('[K] story.fishing.ui.pier.cheer');
        device.use('gamepad');
        t.fixture.detectChanges();
        expect(names()).toEqual([`[${device.padGlyph(LibGamepadButton.Y)}] story.fishing.ui.pier.cheer`, '[story.controls.pad.y] story.fishing.ui.pier.cheer']);
        device.use('touch');
        t.fixture.detectChanges();
        expect(names()).toEqual(['story.fishing.ui.pier.cheer', 'story.fishing.ui.pier.cheer']);
    });

    it.each<[string, (t: ReturnType<typeof open>) => void]>([
        ['the key, from the action button', t => void t.key({ key: 'h' })],
        ['the key, from the canvas', t => void t.key({ key: 'h' }, t.el.querySelector('canvas')!)],
        ['a pointer', t => t.button()!.click()],
        ['pad Y', t => {
            setVirtualPadEnabled(true);
            t.pad(LibGamepadButton.Y, false);
            t.pad(LibGamepadButton.Y, true);
            t.pad(LibGamepadButton.Y, true);
        }],
    ])('cheers once with %s, turns your Pokémon to them, and says so', (_, press) => {
        const t = open();
        t.land();
        press(t);
        t.fixture.detectChanges();
        expect(t.sendEmote).toHaveBeenCalledExactlyOnceWith('emoji.happy');
        expect(t.cheerFor).toHaveBeenCalledExactlyOnceWith(ANN.place);
        expect(t.said()).toBe('story.fishing.ui.pier.cheered {"name":"Ann"}');
        expect(t.button()).toBeNull();
        expect(document.activeElement).toBe(action(t.el));
        expect(fishing.cast).not.toHaveBeenCalled();
        t.key({ key: 'h' });
        expect(t.sendEmote).toHaveBeenCalledOnce();
    });

    it('takes the pad\'s A on the button as the button\'s, never as a cast once focus is back', () => {
        const t = open();
        t.land();
        setVirtualPadEnabled(true);
        t.pad(LibGamepadButton.A, false);
        t.button()!.focus();
        // The dialog layer's click for the press comes before the lake's own look at the pad.
        setVirtualButton(LibGamepadButton.A, true);
        t.button()!.click();
        t.fixture.detectChanges();
        expect(document.activeElement).toBe(action(t.el));
        t.pad(LibGamepadButton.A, true);
        expect(t.sendEmote).toHaveBeenCalledOnce();
        expect(fishing.cast).not.toHaveBeenCalled();
        t.pad(LibGamepadButton.A, false);
        t.pad(LibGamepadButton.A, true);
        expect(fishing.cast).toHaveBeenCalledOnce();
    });

    it('keeps the button when the chat refuses, with nothing moved', () => {
        const t = open();
        t.land();
        t.sendEmote.mockReturnValueOnce(false);
        t.key({ key: 'h' });
        expect(t.cheerFor).not.toHaveBeenCalled();
        expect(t.button()).not.toBeNull();
        t.key({ key: 'h' });
        expect(t.cheerFor).toHaveBeenCalledOnce();
    });

    it('leaves the key alone with nobody to cheer for, held down, with Ctrl, in typed text and in the chat', () => {
        const t = open();
        expect(t.key({ key: 'h' }).defaultPrevented).toBe(false);
        t.land();
        const input = document.createElement('input');
        t.el.append(input);
        const lane = t.el.querySelector('app-hud-dock-lane')!;
        const chat = lane.appendChild(document.createElement('button'));
        input.focus();
        expect(t.key({ key: 'h' }).defaultPrevented).toBe(false);
        chat.focus();
        expect(t.key({ key: 'h' }).defaultPrevented).toBe(false);
        setVirtualPadEnabled(true);
        t.pad(LibGamepadButton.Y, false);
        t.pad(LibGamepadButton.Y, true);
        action(t.el).focus();
        t.key({ key: 'h', ctrlKey: true });
        t.key({ key: 'h', repeat: true });
        expect(t.sendEmote).not.toHaveBeenCalled();
    });

    it('is not pressed under something raised over the lake', () => {
        const t = open();
        t.land();
        const over = document.createElement('div');
        const release = TestBed.inject(DialogService).claimInput({ element: over, cancel: () => undefined });
        t.key({ key: 'h' });
        release();
        expect(t.sendEmote).not.toHaveBeenCalled();
    });

    it('gives a camera turn bound to H back its key once there is nobody to cheer for', () => {
        const t = open();
        const bindings = TestBed.inject(InputBindingsService);
        bindings.setBinding(INPUT_ACTIONS.CAMP_CAMERA_TURN_RIGHT, { keys: ['h'] });
        const { az } = t.lake.camera.goal;
        t.land();
        t.key({ key: 'h' });
        expect(t.sendEmote).toHaveBeenCalledOnce();
        expect(t.lake.camera.goal.az).toBe(az);
        t.key({ key: 'h' });
        expect(t.lake.camera.goal.az).not.toBe(az);
    });

    it.each<[string, (t: ReturnType<typeof open>) => void]>([
        ['its time is up', () => vi.advanceTimersByTime(FISHING_3D.pier.cheerOfferMs)],
        ['your own bite is on', () => fishing.phase.set('bite')],
        ['the angler left or was muted', () => rareCatch.set(null)],
        ['a side panel opens', t => t.fixture.componentRef.setInput('covered', true)],
    ])('hands focus back to the action button when %s, and takes none it did not have', (_, end) => {
        vi.useFakeTimers();
        try {
            const t = open();
            t.land();
            t.button()!.focus();
            expect(document.activeElement).toBe(t.button());
            end(t);
            t.fixture.detectChanges();
            expect(t.button()).toBeNull();
            expect(t.said()).toBe('');
            expect(document.activeElement).toBe(action(t.el));
        } finally {
            vi.useRealTimers();
        }
    });

    it('takes no focus from elsewhere when it goes', () => {
        const t = open();
        t.land();
        const canvas = t.el.querySelector('canvas')!;
        canvas.focus();
        rareCatch.set(null);
        t.fixture.detectChanges();
        expect(document.activeElement).toBe(canvas);
    });

    it('waits while you reel, on the lake as in the service', () => {
        const t = open();
        hook();
        t.land();
        expect([t.said(), t.button()]).toEqual(['', null]);
        fishing.phase.set('landed');
        t.fixture.detectChanges();
        expect(t.button()).not.toBeNull();
    });

    it('has no line and no region with the shared pier switched off', () => {
        balance.sharedPier = false;
        const { el } = render();
        expect(el.querySelector('.news')).toBeNull();
    });
});

describe('LakesideViewComponent — fishing feedback', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.restoreAllMocks();
    });

    it('says an emote on the pier once, in a polite region of its own, and never a line', async () => {
        const balance = BALANCE as { sharedPier: boolean };
        const shipped = balance.sharedPier;
        onTestFinished(() => void (balance.sharedPier = shipped));
        balance.sharedPier = false;
        expect(render().el.querySelector('[data-said="emote"], app-lakeside-labels')).toBeNull();
        TestBed.resetTestingModule();
        balance.sharedPier = true;
        const { fixture, el } = render();
        const region = el.querySelector('[data-said="emote"]')!;
        expect(region.getAttribute('role')).toBe('status');
        EventBus.emit(AppEvents.CHAT_BUBBLE, { speakerId: 'self', text: 'Hello' });
        fixture.detectChanges();
        expect(region.textContent!.trim()).toBe('');
        EventBus.emit(AppEvents.CHAT_BUBBLE, { speakerId: 'self', text: 'Heart', emoteId: 'emoji.heart', announce: 'You: Heart' });
        fixture.detectChanges();
        const said = [...el.querySelectorAll('[aria-live], [role="status"], [role="log"]')].filter(live => live.textContent!.includes('You: Heart'));
        expect(said).toEqual([region]);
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

    it('offers Keep and Let it go for a Pokémon that joined, then says which (Discord 2026-12-08)', () => {
        const { fixture, el } = render();
        const karp: FishingCatchView = { kind: 'pokemon', label: 'Magikarp', species: 'Magikarp', sizeCm: 95, tier: 'common' };
        fishing.lastCatch.set(karp);
        fishing.phase.set('landed');
        fixture.detectChanges();
        // Not yet on the roster: nothing to decide.
        expect(el.querySelector('.result-choice')).toBeNull();

        fishing.lastCatch.set({ ...karp, choice: 'open' });
        fixture.detectChanges();
        const group = el.querySelector<HTMLElement>('.result-choice')!;
        expect(group.getAttribute('role')).toBe('group');
        expect(el.querySelector(`#${group.getAttribute('aria-labelledby')}`)?.textContent).toContain('story.fishing.ui.choice.prompt');
        const [keep, release] = Array.from(group.querySelectorAll<HTMLButtonElement>('button'));
        expect(keep.textContent).toContain('story.fishing.ui.choice.keep');
        expect(release.textContent).toContain('story.fishing.ui.choice.release');

        // Enter presses it like any button, and focus goes back to Cast.
        pressKeyOn(release, 'Enter');
        expect(fishing.releaseCatch).toHaveBeenCalledTimes(1);
        expect(el.ownerDocument.activeElement).toBe(action(el));
        fishing.lastCatch.set({ ...karp, choice: 'released' });
        fixture.detectChanges();
        expect(el.querySelector('.result-choice')).toBeNull();
        expect(el.querySelector('.result')?.textContent).toContain('story.fishing.ui.choice.released');

        fishing.lastCatch.set({ ...karp, choice: 'open' });
        fixture.detectChanges();
        el.querySelector<HTMLButtonElement>('.result-choice button')!.click();
        expect(fishing.keepCatch).toHaveBeenCalledTimes(1);
        expect(fishing.releaseCatch).toHaveBeenCalledTimes(1);
    });

    it('hides the result card on the player\'s word, until the next result (owner 2026-12-19)', () => {
        const { fixture, el } = render();
        const karp: FishingCatchView = { kind: 'pokemon', label: 'Magikarp', species: 'Magikarp', sizeCm: 95, tier: 'common', choice: 'open' };
        fishing.lastCatch.set(karp);
        fishing.phase.set('landed');
        fixture.detectChanges();
        const hide = el.querySelector<HTMLButtonElement>('.result .result-hide')!;
        expect(hide.getAttribute('aria-label')).toBe('story.fishing.ui.lake.hideResult');
        expect(hide.hasAttribute('libgamebtn')).toBe(true);

        // Enter presses it like any button; the card goes, Keep / Let it go
        // with it (the catch stays kept), and focus goes back to Cast.
        pressKeyOn(hide, 'Enter');
        fixture.detectChanges();
        expect(el.querySelector('.result')).toBeNull();
        expect(fishing.keepCatch).not.toHaveBeenCalled();
        expect(fishing.releaseCatch).not.toHaveBeenCalled();
        expect(el.ownerDocument.activeElement).toBe(action(el));

        // A choice landing on the same catch does not bring it back...
        fishing.lastCatch.set({ ...karp, choice: 'kept' });
        fixture.detectChanges();
        expect(el.querySelector('.result')).toBeNull();

        // ...the next cast and its result do.
        fishing.phase.set('wait');
        fixture.detectChanges();
        fishing.phase.set('missed');
        fixture.detectChanges();
        expect(el.querySelector('.result')?.textContent).toContain('story.fishing.ui.phase.missed');
        el.querySelector<HTMLButtonElement>('.result-hide')!.click();
        fixture.detectChanges();
        expect(el.querySelector('.result')).toBeNull();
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
        camera: { readonly stop: number };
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
        const start = lake.camera.stop;
        el.querySelector<HTMLButtonElement>('.stage-tools button[data-command="turnRight"]')!.focus();
        padA(lake, bridge, false);
        // The A clicked the camera's Turn right, and did nothing else.
        expect(lake.camera.stop).toBe(start + 1);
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
        expect(fixture.componentInstance.camera.goal.az).toBe(FISHING_3D.camera.startAzimuth);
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

    it('a fish that got away off the reel says so, and points at no setting', () => {
        const { fixture, el } = render();
        fishing.snapshot3d.set({ phase: 'missed', tier: 'rare', reel: { ...REEL_AT_REST, progress: 0 }, escaped: true });
        fishing.phase.set('missed');
        fixture.detectChanges();
        expect(el.querySelector('.result')?.textContent).toContain('story.fishing.ui.phase.escaped');
        expect(el.querySelector('.result-tip')).toBeNull();
    });
});

const PRESETS = Object.keys(GRAPHICS.presets) as GraphicsPreset[];

/** The lake under Settings → Video (#3531): the store's rows, read as the lake's levers. */
describe('lakeGraphics — the store’s presets at the lake', () => {
    it('has a water row for every preset the store has, software included', () => {
        expect(Object.keys(FISHING_3D.graphics.water).sort()).toEqual([...PRESETS].sort());
    });

    it('draws the Light plane at Low and on a software rasterizer, Full from Medium up', () => {
        const water = Object.fromEntries(PRESETS.map(p => [p, lakeGraphics(graphicsPreset(p), p).water]));
        expect(water).toEqual({ software: 'light', low: 'light', medium: 'full', high: 'full', ultra: 'full' });
        expect(lakeGraphics(graphicsPreset('low'), 'low').waterSegments).toBe(64);
        expect(lakeGraphics(graphicsPreset('high'), 'high').waterSegments).toBe(FISHING_3D.water.segments);
    });

    it('scales the scenery by the row’s own foliage density and cover share', () => {
        for (const preset of PRESETS) {
            const row = graphicsPreset(preset);
            expect(lakeGraphics(row, preset).sceneryShare).toBeCloseTo(row.foliageDensity * row.coverShare, 9);
        }
        expect(lakeGraphics(graphicsPreset('software'), 'software').sceneryShare).toBeCloseTo(0.35 * 0.25, 9);
        expect(lakeGraphics(graphicsPreset('ultra'), 'ultra').sceneryShare).toBe(1);
    });

    it('bounds the fog by the row’s draw distance: as designed from Medium up, pulled in at Low', () => {
        const palettes = Object.values(FISHING_3D.palettes);
        for (const preset of PRESETS) {
            const row = graphicsPreset(preset);
            expect(lakeGraphics(row, preset).fogFarMax).toBe(row.drawDistance * FISHING_3D.graphics.fogPerDrawDistance);
        }
        for (const preset of ['medium', 'high', 'ultra'] as const) {
            const { fogFarMax } = lakeGraphics(graphicsPreset(preset), preset);
            for (const p of palettes) expect(lakeFogRange(p.fogNear, p.fogFar, fogFarMax)).toEqual({ near: p.fogNear, far: p.fogFar });
        }
        const low = lakeGraphics(graphicsPreset('low'), 'low').fogFarMax;
        for (const p of palettes) expect(lakeFogRange(p.fogNear, p.fogFar, low).far).toBe(low);
        // The ramp keeps its shape as the far edge comes in.
        expect(lakeFogRange(60, 190, 95).near).toBeCloseTo(30, 9);
    });

    it('reads a Custom row’s water off its render scale, as Low’s 0.75 reads', () => {
        expect(lakeGraphics(withGraphicsControl(graphicsPreset('low'), 'renderScale', 1), null).water).toBe('full');
        expect(lakeGraphics(withGraphicsControl(graphicsPreset('high'), 'renderScale', 0.5), null).water).toBe('light');
    });

    it('draws all of a scatter at a full share, none at nothing, and at least one between', () => {
        expect(lakeSceneryCount(38, 1)).toBe(38);
        expect(lakeSceneryCount(38, 0)).toBe(0);
        expect(lakeSceneryCount(6, 0.0875)).toBe(1);
        expect(lakeSceneryCount(24, 0.85)).toBe(21);
    });
});

describe('LakesideScene — on a ThreeStage, under Settings → Video', () => {
    /** The GPU fake: what the stage and the lake ask of a `WebGLRenderer`. */
    function headless() {
        const css = { width: 1, height: 1 };
        let ratio = 1;
        return {
            outputColorSpace: '',
            render: vi.fn(),
            setPixelRatio: vi.fn((r: number) => { ratio = r; }),
            setSize: vi.fn((w: number, h: number) => { css.width = w; css.height = h; }),
            getDrawingBufferSize: (target: { set(x: number, y: number): unknown }) => target.set(Math.floor(css.width * ratio), Math.floor(css.height * ratio)),
            info: { render: { calls: 3, triangles: 9 } },
            getContext: () => ({ getExtension: () => null, getParameter: () => '' }),
            dispose: vi.fn(),
            forceContextLoss: vi.fn(),
        };
    }
    let frames: FrameRequestCallback[] = [];

    function build(options: Partial<ConstructorParameters<typeof LakesideScene>[1]> = {}) {
        const gpu = headless();
        const render = gpu.render;
        const offline = (): Promise<never> => Promise.reject(new Error('no sprites in this spec'));
        const lake = new LakesideScene(document.createElement('canvas'), {
            night: 0,
            twilight: 'dusk',
            reducedMotion: true,
            resolveAssetUrl: rel => rel,
            createRenderer: () => gpu as never,
            spriteSheets: { fetchJson: offline, loadImage: offline },
            ...options,
        });
        return { lake, gpu, render };
    }

    afterEach(() => {
        vi.restoreAllMocks();
        frames = [];
    });

    function stubFrames(): void {
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
        vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(frame => {
            frames.push(frame);
            return frames.length;
        });
        vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => undefined);
    }

    it('keeps linear output over the stage’s sRGB, and frees the stage’s context on dispose', () => {
        stubFrames();
        const { lake, gpu } = build();
        expect(gpu.outputColorSpace).toBe('srgb-linear');
        lake.dispose();
        expect(gpu.dispose).toHaveBeenCalledOnce();
        expect(gpu.forceContextLoss).toHaveBeenCalledOnce();
    });

    it('loads the leader and the catch from their form\'s own sheets', async () => {
        stubFrames();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const animations = { Idle: { files: {} }, Walk: { files: {} }, Hop: { files: {} } };
        const variants = Object.fromEntries(
            ['0000', '0000/0001', '0001', '0001/0001'].map(path => [path, { metadata: { id: path, name: path, path }, animations }]),
        );
        const asked: string[] = [];
        // The manifest is served and every sheet is refused: what was asked for is the subject.
        const fetchJson = async (url: string): Promise<unknown> => {
            asked.push(url);
            if (url.endsWith('manifest.json')) return { default_variant: '0000', variants };
            throw new Error('no sheets in this spec');
        };
        const loadImage = async (url: string): Promise<never> => {
            asked.push(url);
            throw new Error('no sheets in this spec');
        };
        const { lake } = build({ spriteSheets: { fetchJson, loadImage } });
        const sheetsOf = async (load: () => Promise<boolean>): Promise<string[]> => {
            asked.length = 0;
            await load();
            return [...new Set(asked.filter(url => !url.endsWith('manifest.json')).map(url => url.slice(0, url.lastIndexOf('/'))))];
        };
        expect(await sheetsOf(() => lake.showLeader({ dexId: '105', form: '0001' }))).toEqual(['sprites/0105/0001']);
        expect(await sheetsOf(() => lake.showLeader({ dexId: '105', shiny: true, form: '0001' }))).toEqual(['sprites/0105/0001/0001']);
        expect(await sheetsOf(() => lake.showLeader({ dexId: '105' }))).toEqual(['sprites/0105/0000']);
        expect(await sheetsOf(() => lake.showCatch({ kind: 'pokemon', dexId: '0211', form: '0001' }))).toEqual(['sprites/0211/0001']);
        lake.dispose();
    });

    /** What stands on the jetty, as the scene and its tackle hold it. */
    interface Jetty {
        catchBillboard: unknown;
        catchSprite: THREE.Sprite | null;
        tackle: { catchArt: { kind: string } };
    }

    /** A lake whose item icons arrive when the test says so. */
    function lakeWithIcons() {
        stubFrames();
        const waiting: { texture: THREE.Texture<HTMLImageElement>; arrive: () => void }[] = [];
        vi.spyOn(THREE.TextureLoader.prototype, 'loadAsync').mockImplementation(
            () =>
                new Promise(resolve => {
                    const texture = new THREE.Texture<HTMLImageElement>();
                    waiting.push({ texture, arrive: () => resolve(texture) });
                }),
        );
        const { lake } = build();
        const jetty = lake as unknown as Jetty;
        const land = (): Promise<boolean> => {
            for (const phase of ['wait', 'bite', 'reel', 'landed'] as const) lake.setReelPhase(phase);
            return lake.showCatch({ kind: 'item', url: 'item/pearl.png' });
        };
        const standing = () => jetty.catchSprite !== null || jetty.catchBillboard !== null || jetty.tackle.catchArt.kind !== 'none';
        return { lake, jetty, land, standing, waiting };
    }

    // A cast from a result runs landed → idle → starting → wait with nothing
    // drawn between, so any of the last three can be the one edge heard.
    it.each(['idle', 'starting', 'wait'] as const)('takes the last catch off the jetty when the next edge heard is %s', async phase => {
        const { lake, jetty, land, standing, waiting } = lakeWithIcons();
        const shown = land();
        waiting[0].arrive();
        expect(await shown).toBe(true);
        expect(standing()).toBe(true);
        const sprite = jetty.catchSprite!;
        const freed = vi.spyOn(waiting[0].texture, 'dispose');
        lake.setReelPhase(phase);
        expect(standing()).toBe(false);
        expect(sprite.parent).toBeNull();
        expect(freed).toHaveBeenCalledOnce();
        lake.dispose();
    });

    it('drops a catch still loading when the line goes out again, and shows the next one', async () => {
        const { lake, land, standing, waiting } = lakeWithIcons();
        const slow = land();
        lake.setReelPhase('wait');
        const freed = vi.spyOn(waiting[0].texture, 'dispose');
        waiting[0].arrive();
        expect(await slow).toBe(false);
        expect(standing()).toBe(false);
        expect(freed).toHaveBeenCalledOnce();
        const next = land();
        waiting[1].arrive();
        expect(await next).toBe(true);
        expect(standing()).toBe(true);
        lake.dispose();
    });

    it('paints the bank in the season the pond wears, and stands no grass in the snow', () => {
        stubFrames();
        const bank = (season?: CampSeason) => {
            const { lake } = build({ season });
            const { textures, grass } = lake as unknown as { textures: LakeTextures; grass: LakesideGrass };
            const seen = { ground: textures.grass.mean.getHex(), sand: textures.sand.mean.getHex(), tufts: grass.scattered };
            lake.dispose();
            return seen;
        };
        const plain = bank();
        expect(bank('summer')).toEqual(plain);
        const seasons = (['spring', 'autumn', 'winter'] as const).map(bank);
        expect(new Set([plain, ...seasons].map(({ ground }) => ground)).size).toBe(4);
        expect(seasons.map(({ sand }) => sand)).toEqual([plain.sand, plain.sand, plain.sand]);
        expect(seasons.map(({ tufts }) => tufts)).toEqual([plain.tufts, plain.tufts, 0]);
    });

    it('builds at the row Auto guessed from the context’s GPU, and moves with the store live', () => {
        stubFrames();
        const asked: string[] = [];
        const { lake } = build({
            graphics: gpu => {
                asked.push(gpu);
                return { settings: graphicsPreset('low'), preset: 'low' };
            },
        });
        try {
            expect(asked).toEqual(['']);
            const low = lake.graphicsState();
            expect(low).toMatchObject({ water: 'light', waterSegments: 64, renderScale: 0.75 });
            expect(low.fogFar).toBe(45 * FISHING_3D.graphics.fogPerDrawDistance);
            lake.setGraphics(graphicsPreset('ultra'), 'ultra');
            const ultra = lake.graphicsState();
            expect(ultra).toMatchObject({ water: 'full', waterSegments: FISHING_3D.water.segments, renderScale: 1.5 });
            expect(ultra.scenery).toBeGreaterThan(low.scenery);
            expect(ultra.fogFar).toBe(FISHING_3D.palettes.day.fogFar);
        } finally {
            lake.dispose();
        }
    });

    it('draws at the preset’s render scale under the player’s DPR cap', () => {
        stubFrames();
        const { lake, gpu } = build({ graphics: { settings: graphicsPreset('low'), preset: 'low' } });
        try {
            lake.resize(1920, 1080, 3);
            expect(gpu.setPixelRatio).toHaveBeenLastCalledWith(2 * 0.75);
            lake.setLimits({ devicePixelRatioCap: 1, fpsCap: 0 });
            expect(gpu.setPixelRatio).toHaveBeenLastCalledWith(0.75);
        } finally {
            lake.dispose();
        }
    });

    it('stands the shipped camp models through its library at the preset\'s tier, and swaps the tier live', async () => {
        stubFrames();
        const urls: string[] = [];
        const fetcher = vi.fn(async (url: string | URL | Request) => {
            urls.push(String(url));
            return new Response(new ArrayBuffer(8), { status: 200 });
        });
        const freed: ReturnType<typeof vi.fn>[] = [];
        const createParser = async () => ({
            parse: async () => {
                const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
                freed.push(vi.spyOn(mesh.geometry, 'dispose') as unknown as ReturnType<typeof vi.fn>);
                return mesh;
            },
            dispose: () => undefined,
        });
        const { lake } = build({
            graphics: { settings: graphicsPreset('low'), preset: 'low' },
            resolveAssetUrl: rel => `https://cdn.test/${rel}`,
            models: { fetch: fetcher as typeof fetch, createParser, misses: new Set() },
        });
        try {
            await lake.modelsSettled();
            const low = lake.graphicsState();
            // Low's tier, and only shipped rows asked for: the lake's own set shipped on 2026-11-20, the jetty always stands.
            expect(low.models.tier).toBe('phone');
            expect(urls.length).toBeGreaterThan(0);
            expect(urls.every(url => url.endsWith('.phone.glb'))).toBe(true);
            expect(urls.some(url => url.includes('/models/lake_jetty.'))).toBe(true);
            for (const slot of ['scenery_conifer_a', 'bench', 'crate', 'barrel', 'iron_lantern']) {
                expect(urls.some(url => url.includes(`/models/${slot}.`)), slot).toBe(true);
            }
            expect(low.dressing.models).toBeGreaterThan(0);
            lake.setGraphics(graphicsPreset('ultra'), 'ultra');
            await lake.modelsSettled();
            const ultra = lake.graphicsState();
            expect(ultra.models.tier).toBe('high');
            expect(ultra.models.files.some(file => file.tier === 'high')).toBe(true);
            expect(ultra.scenery).toBeGreaterThan(low.scenery);
        } finally {
            lake.dispose();
        }
        // Every file the library parsed is freed: the phone tier's once swapped away, the rest with the lake.
        expect(freed.length).toBeGreaterThan(0);
        expect(freed.every(spy => spy.mock.calls.length > 0)).toBe(true);
    });

    /** One made-up angler at the nearest place on the right arm, and so on out. */
    const others = (n: number): PierAngler[] =>
        Array.from({ length: n }, (_, i) => ({
            arrival: i, party: false, phase: 'line-out', held: null, heldUntil: 0, place: PIER_PLACES[i],
            peer: { peerId: `p${i}`, name: '', species: 'Pikachu', badge: '', floor: 0, hp: 1, maxHp: 1, x: 0, y: 0, location: 'south', lastSeen: 0 },
        }));

    /** A CDN with one 32x40 frame of everything, each manifest noted as it is asked for. */
    function onePokemonCdn() {
        const asked: string[] = [];
        const animation = (name: string) => ({ frame_width: 32, frame_height: 40, frame_count: 1, durations: [30], files: { Anim: { image: `${name}.png`, json: `${name}.json` } } });
        const animations = Object.fromEntries(['Idle', 'Throw', 'Hop', 'Hover'].map(name => [name, animation(name)]));
        const fetchJson = async (url: string): Promise<unknown> => {
            if (!url.endsWith('manifest.json')) return { frames: { 'A_000_000.png': { frame: { x: 0, y: 0, w: 32, h: 40 } } } };
            asked.push(url.split('/')[1]);
            return { default_variant: '0000', variants: { '0000': { metadata: { id: '0000', name: '0000', path: '0000' }, animations } } };
        };
        return { asked, spriteSheets: { fetchJson, loadImage: async () => ({ width: 32, height: 40 }) as never, readPixels: () => null } };
    }

    it('loads nobody else\'s picture until the leader and the lake are in, then draws them on their own shade', async () => {
        stubFrames();
        const { asked, spriteSheets } = onePokemonCdn();
        const { lake } = build({ spriteSheets });
        lake.resize(640, 360, 1);
        lake.start();
        try {
            lake.setPierArms(true);
            lake.setAnglers(others(3));
            await vi.waitFor(() => expect(asked).toEqual([LAKESIDE_FLYER_DEX_ID]));
            frames.at(-1)!(performance.now());
            await lake.showLeader({ dexId: '1' });
            frames.at(-1)!(performance.now());
            expect(asked).toEqual([LAKESIDE_FLYER_DEX_ID, '0001']);
            await lake.loadAnglers();
            const { contacts } = lake as unknown as { contacts: { count: number } };
            const alone = contacts.count;
            frames.at(-1)!(performance.now());
            // One Pikachu's sheet, shared by the three of them.
            expect(asked).toEqual([LAKESIDE_FLYER_DEX_ID, '0001', '0025']);
            await vi.waitFor(() => expect(lake.graphicsState().anglers).toMatchObject({ drawn: 3, loading: 0 }));
            frames.at(-1)!(performance.now());
            expect(contacts.count).toBe(alone + 3);
        } finally {
            lake.dispose();
        }
        expect(lake.graphicsState().anglers.drawn).toBe(0);
    });

    it('says on each frame where the heads in the picture are, and plays your own emotes on you', async () => {
        stubFrames();
        const { spriteSheets } = onePokemonCdn();
        const pose: { az: number; polar: number; dist: number } = { az: 0, polar: FISHING_3D.camera.pitch, dist: FISHING_3D.pier.openDistance.wide };
        let heads = new Map<string, [number, number]>();
        const { lake } = build({
            spriteSheets,
            camera: { step: () => pose },
            onDrawn: () => {
                heads = new Map();
                lake.eachHead((id, x, y) => heads.set(id, [x, y]));
            },
        });
        lake.resize(640, 360, 1);
        lake.start();
        const draw = () => frames.at(-1)!(performance.now());
        try {
            expect(lake.emoteDriver('self')).toBeNull();
            lake.setAnglers(others(2));
            await lake.showLeader({ dexId: '1' });
            await lake.loadAnglers();
            draw();
            await vi.waitFor(() => expect(lake.graphicsState().anglers).toMatchObject({ drawn: 2, loading: 0 }));
            draw();
            draw();
            expect([...heads.keys()].sort()).toEqual(['0', '1', 'self']);
            // You in the middle, the first two on either side of you.
            const [you, right, left] = ['self', '0', '1'].map(id => heads.get(id)!);
            expect(left[0]).toBeLessThan(you[0]);
            expect(right[0]).toBeGreaterThan(you[0]);
            expect([...heads.values()].flat().every(share => share > 0 && share < 1)).toBe(true);

            const { leader } = lake as unknown as { leader: PmdBillboard };
            lake.emoteDriver('self')!.playEmote!('Throw', 'down', 'until-moved');
            draw();
            expect(leader.role).toBe('Throw');
            lake.setReelPhase('bite');
            draw();
            expect(leader.role).toBe('Idle');

            // An upright view up close: both neighbors' heads are past its sides.
            lake.resize(120, 360, 1);
            pose.dist = FISHING_3D.camera.minDistance;
            draw();
            expect([...heads.keys()]).toEqual(['self']);
        } finally {
            lake.dispose();
        }
    });

    /** Your Pokémon on the jetty, one frame drawn, on a clock of the test's. */
    async function onTheJetty(reducedMotion: boolean) {
        stubFrames();
        let now = 1_000;
        vi.spyOn(performance, 'now').mockImplementation(() => now);
        const { lake } = build({ spriteSheets: onePokemonCdn().spriteSheets, reducedMotion });
        onTestFinished(() => lake.dispose());
        lake.resize(640, 360, 1);
        lake.start();
        await lake.showLeader({ dexId: '1' });
        const { leader } = lake as unknown as { leader: PmdBillboard };
        const draw = async (ms = 0) => {
            now += ms;
            frames.at(-1)!(now);
            await new Promise(resolve => setTimeout(resolve));
            frames.at(-1)!(now);
        };
        await draw();
        const facing = () => [Math.sign(leader.facing.x), Math.sign(leader.facing.z)];
        return { lake, leader, draw, facing };
    }
    const TO_THE_LAKE = [0, -1];

    it('turns your Pokémon to the angler it cheers for, hops it once, and faces it to the lake again', async () => {
        const { lake, leader, draw, facing } = await onTheJetty(false);
        for (const place of PIER_PLACES.slice(0, 2)) {
            lake.cheerFor(place);
            await draw();
            expect(facing()).toEqual([Math.sign(pierFeet(place).x), 0]);
            expect(leader.role).toBe('Hop');
            await draw(FISHING_3D.pier.cheerTurnMs - 1);
            expect(leader.role).toBe('Hop');
            await draw(1);
            expect([facing(), leader.role]).toEqual([TO_THE_LAKE, 'Idle']);
        }
    });

    it('under reduced motion only turns it', async () => {
        const { lake, leader, draw, facing } = await onTheJetty(true);
        lake.cheerFor(PIER_PLACES[0]);
        await draw();
        expect([facing(), leader.role]).toEqual([[Math.sign(pierFeet(PIER_PLACES[0]).x), 0], 'Idle']);
        await draw(FISHING_3D.pier.cheerTurnMs);
        expect(facing()).toEqual(TO_THE_LAKE);
    });

    it('waits out a throw to cheer, and faces the lake for a bite', async () => {
        const { lake, leader, draw, facing } = await onTheJetty(false);
        lake.setReelPhase('starting');
        lake.cheerFor(PIER_PLACES[0]);
        lake.setReelPhase('wait');
        await draw();
        expect([facing(), leader.role]).toEqual([TO_THE_LAKE, 'Throw']);
        await draw(FISHING_3D.reel.castMs);
        await draw();
        expect(leader.role).toBe('Hop');
        expect(facing()).not.toEqual(TO_THE_LAKE);
        lake.setReelPhase('bite');
        await draw();
        expect([facing(), leader.role]).toEqual([TO_THE_LAKE, 'Idle']);
    });

    it('moves how many are drawn with the preset, live: the arms alone at Low, whose lines are then the only ones', () => {
        const rows = Object.fromEntries((['software', 'low', 'medium', 'high', 'ultra'] as const).map(p => [p, lakeGraphics(graphicsPreset(p), p).pierDrawn]));
        expect(rows).toEqual({ software: 12, low: 12, medium: 24, high: 49, ultra: 49 });
        for (const preset of ['software', 'low'] as const) {
            expect(PIER_PLACES.filter(place => isPlaceDrawn(place, rows[preset])).every(place => place.on === 'arm')).toBe(true);
        }
        stubFrames();
        const setDrawn = vi.spyOn(LakesideAnglers.prototype, 'setDrawn');
        const { lake } = build({ graphics: { settings: graphicsPreset('high'), preset: 'high' } });
        lake.setGraphics(graphicsPreset('low'), 'low');
        lake.setGraphics(graphicsPreset('medium'), 'medium');
        lake.dispose();
        expect(setDrawn.mock.calls).toEqual([[12], [24]]);
    });

    it('draws your Pokémon over the arm\'s post at the far camera stop, and only with the arms up', async () => {
        stubFrames();
        const { spriteSheets } = onePokemonCdn();
        const pose = { az: 0.7, polar: FISHING_3D.camera.pitch, dist: FISHING_3D.camera.minDistance };
        const { lake } = build({ spriteSheets, camera: { step: () => pose } });
        lake.resize(640, 360, 1);
        lake.start();
        await lake.showLeader({ dexId: '1' });
        await lake.showCatch({ kind: 'pokemon', dexId: '129' });
        const drawn = lake as unknown as { leader: PmdBillboard; catchBillboard: PmdBillboard };
        const nudges = (): number[] => {
            frames.at(-1)!(performance.now());
            return [drawn.leader.depthNudge, drawn.catchBillboard.depthNudge];
        };
        try {
            expect(nudges()).toEqual([PMD_BILLBOARD_DEPTH_NUDGE, PMD_BILLBOARD_DEPTH_NUDGE]);
            lake.setPierArms(true);
            const [leader, caught] = nudges();
            // The post stands 1.5 nearer the lens than the feet.
            expect(leader).toBeGreaterThan(1.4);
            // The catch keeps its place in front of the leader.
            expect(caught).toBe(leader);
            pose.az = 0;
            expect(nudges()).toEqual([PMD_BILLBOARD_DEPTH_NUDGE, PMD_BILLBOARD_DEPTH_NUDGE]);
        } finally {
            lake.dispose();
        }
    });

    it('puts the pier\'s arms up and down: two more jetties, the same count of pads, and their shade on the water', () => {
        stubFrames();
        const { lake } = build();
        const { water } = lake as unknown as { water: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> };
        const { uDeckRect, uArmsRect } = water.material.uniforms;
        const jetties = () => {
            const scene = (lake as unknown as { scene: THREE.Scene }).scene;
            return (scene.getObjectByName('lake-placeholder:jetty') as THREE.InstancedMesh).count;
        };
        try {
            const alone = lake.graphicsState().scenery;
            const deck = uDeckRect.value.toArray();
            const shader = water.material.version;
            expect(jetties()).toBe(1);
            // Far off the lake, whose water is 300 across: no shade of theirs anywhere on it.
            expect(uArmsRect.value.x).toBeGreaterThan(1000);
            const lens = lake.camera.position.toArray();
            lake.setPierArms(true);
            expect(jetties()).toBe(3);
            expect(lake.graphicsState().scenery).toBe(alone + 2);
            expect(uArmsRect.value.toArray()).toEqual([...lakeArmsRect()]);
            expect(uDeckRect.value.toArray()).toEqual(deck);
            // No recompile, and the camera stays.
            expect(water.material.version).toBe(shader);
            expect(lake.camera.position.toArray()).toEqual(lens);
            lake.setPierArms(false);
            expect(jetties()).toBe(1);
            expect(lake.graphicsState().scenery).toBe(alone);
            expect(uArmsRect.value.x).toBeGreaterThan(1000);
        } finally {
            lake.dispose();
        }
        // A closed lake takes no arms.
        lake.setPierArms(true);
        expect(uArmsRect.value.x).toBeGreaterThan(1000);
    });

    it('holds the fps cap: an early frame is neither drawn nor rendered, and the bench counts drawn frames', async () => {
        stubFrames();
        const step = vi.fn(() => ({ az: 0.35, polar: 1.3, dist: 9 }));
        const { lake, render } = build({ camera: { step }, limits: { devicePixelRatioCap: 2, fpsCap: 30 } });
        try {
            lake.start();
            const bench = lake.bench(0);
            // A 60 Hz display under a 30 cap: every other frame draws.
            for (let i = 0; i < 6; i++) frames[i]!(1000 + i * (1000 / 60));
            expect(render).toHaveBeenCalledTimes(3);
            expect(step).toHaveBeenCalledTimes(3);
            // The skipped frame's time is not lost: the next draw takes both.
            expect((step.mock.calls as unknown as number[][])[1]![0]).toBeCloseTo(2 / 60, 6);
            expect((await bench)?.frames).toBe(2);
            lake.setLimits({ devicePixelRatioCap: 2, fpsCap: 0 });
            frames[6]!(1100);
            frames[7]!(1110);
            expect(render).toHaveBeenCalledTimes(5);
        } finally {
            lake.dispose();
        }
    });
});
