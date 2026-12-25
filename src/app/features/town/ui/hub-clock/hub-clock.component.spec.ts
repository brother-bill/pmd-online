import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { HubMenuService } from '../../../../core/services/town-menu/hub-menu.service';
import { TouchDeckService } from '../../../../core/services/touch-device/touch-deck.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { TownLightingService } from '../../../../core/services/scene-lighting/town-lighting.service';
import { Scenes } from '../../../../shared/enums/scenes';
import { claimHudClearance } from '../../../../shared/lib/canvas-text/hud-clearance';
import { LIGHTING_PHASES, lightingAtTime } from '../../../../shared/lib/lighting/lighting-clock';
import { HUB_CLOCK_PHASE_KEYS, HUB_CLOCK_TICK_MS, HubClockComponent, formatTownTime } from './hub-clock.component';

/** 01:30Z on 16 July 2026 is 21:30 in New York (EDT): night. */
const NIGHT = new Date('2026-07-16T01:30:00Z');
/** 16:00Z the same day is 12:00 in New York: day. */
const NOON = new Date('2026-07-15T16:00:00Z');

function mount(opts: { scene?: string; now?: Date; alwaysDaytime?: boolean; game?: object } = {}) {
    const scene = signal<{ scene: { key: string }; game?: object } | null>({
        scene: { key: opts.scene ?? Scenes.HubWorld },
        game: opts.game,
    });
    let now = opts.now ?? NIGHT;
    const listeners = new Set<() => void>();
    const dialogOpen = signal(false);
    const corners = signal(false);
    const upright = signal(false);
    const lighting = {
        now: () => now,
        profile: (authored: object) => ({ ...authored, alwaysDaytime: opts.alwaysDaytime === true }),
        subscribe: (fn: () => void) => {
            listeners.add(fn);
            return () => listeners.delete(fn);
        },
    };
    TestBed.configureTestingModule({
        imports: [HubClockComponent],
        providers: [
            { provide: SceneService, useValue: { currentScene: scene } },
            { provide: TouchDeckService, useValue: { corners } },
            { provide: TouchDeviceService, useValue: { isPortraitTouch: upright } },
            { provide: TownLightingService, useValue: lighting },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: DialogService, useValue: { hasOpenDialogs: dialogOpen } },
        ],
    });
    const fixture = TestBed.createComponent(HubClockComponent);
    fixture.detectChanges();
    const el = () => fixture.nativeElement.querySelector('[data-testid="hub-clock"]') as HTMLElement | null;
    return {
        fixture, scene, el, listeners, dialogOpen, corners, upright,
        setNow: (next: Date) => { now = next; },
    };
}

describe('HubClockComponent', () => {
    afterEach(() => vi.useRealTimers());

    it('stands beside the HUD dock only while the touch buttons are up, else in the corner (owner 2026-12-23)', () => {
        const { el, fixture, corners } = mount();
        expect(el()?.classList).not.toContain('beside-dock');
        corners.set(true);
        fixture.detectChanges();
        expect(el()?.classList).toContain('beside-dock');
    });

    it('shows the town time in New York and the phase the lighting is in', () => {
        const { el } = mount();
        expect(el()?.querySelector('time')?.textContent?.trim()).toBe(formatTownTime(NIGHT, 'en'));
        expect(formatTownTime(NIGHT, 'en')).toBe('9:30 PM');
        expect(el()?.dataset['phase']).toBe('night');
        expect(el()?.textContent).toContain('story.hub.clock.phase.night');
        // The sky at that instant is the night's: one source.
        expect(lightingAtTime(NIGHT).duskMix).toBe(1);
    });

    it('names the day when the always-daytime setting holds the sky at day', () => {
        const { el } = mount({ alwaysDaytime: true });
        expect(el()?.dataset['phase']).toBe('day');
    });

    it('is only on the town maps the registry gives a clock', () => {
        const { el, scene, fixture } = mount({ scene: Scenes.Dungeon });
        expect(el()).toBeNull();
        scene.set({ scene: { key: Scenes.DistrictNorth } });
        fixture.detectChanges();
        expect(el()).not.toBeNull();
    });

    it('steps aside while a dialog or the story box is open, and while a town cutscene runs', () => {
        const { el, fixture, dialogOpen } = mount();
        const hubMenu = TestBed.inject(HubMenuService);
        expect(el()).not.toBeNull();
        dialogOpen.set(true);
        fixture.detectChanges();
        expect(el()).toBeNull();
        dialogOpen.set(false);
        fixture.detectChanges();
        expect(el()).not.toBeNull();

        // Between two story batches the box is closed but the scene still runs.
        const scene = {};
        hubMenu.setCutscene(scene, true);
        fixture.detectChanges();
        expect(el()).toBeNull();
        // Another scene's shutdown cannot clear this one's cutscene.
        hubMenu.setCutscene({}, false);
        fixture.detectChanges();
        expect(el()).toBeNull();
        hubMenu.setCutscene(scene, false);
        fixture.detectChanges();
        expect(el()).not.toBeNull();
    });

    it('moves with the lighting clock: a pinned hour repaints at once, and the minute turns on its tick', () => {
        vi.useFakeTimers();
        const { el, fixture, listeners, setNow } = mount();
        setNow(NOON);
        for (const listener of listeners) listener();
        fixture.detectChanges();
        expect(el()?.dataset['phase']).toBe('day');
        setNow(new Date(NOON.getTime() + 60_000));
        vi.advanceTimersByTime(HUB_CLOCK_TICK_MS);
        fixture.detectChanges();
        expect(el()?.querySelector('time')?.textContent?.trim()).toBe('12:01 PM');
    });

    it('steps aside while a speech bubble on the canvas is under it, and comes back when it moves off', () => {
        // A game drawn at one CSS px a game px, its canvas at the origin, and
        // the frame the clock checks after (POST_RENDER) in our hands.
        const frames = new Set<() => void>();
        const game = {
            canvas: { getBoundingClientRect: () => ({ left: 0, top: 0 }) },
            scale: { displayScale: { x: 1, y: 1 } },
            events: {
                on: (_event: string, fn: () => void) => void frames.add(fn),
                off: (_event: string, fn: () => void) => void frames.delete(fn),
            },
        };
        const { el, fixture } = mount({ game });
        const frame = () => {
            for (const fn of frames) fn();
            fixture.detectChanges();
        };
        // The panel's box in the top-right corner of a 400-px-wide canvas.
        el()!.getBoundingClientRect = () => ({ left: 300, top: 10, right: 390, bottom: 60 }) as DOMRect;
        const bubble = { left: 40, top: 40, width: 60, height: 20 };
        const scene = { game, cameras: { main: { zoom: 1, worldView: { x: 0, y: 0 } } } };
        const release = claimHudClearance(scene, () => bubble);

        frame();
        expect(frames.size).toBe(1);
        expect(el()!.classList.contains('stepped-aside')).toBe(false);

        // A keeper under the corner speaks: the bubble rises under the panel.
        bubble.left = 320;
        bubble.top = 30;
        frame();
        expect(el()!.classList.contains('stepped-aside')).toBe(true);
        // Still laid out (faded, not removed), so the next frame can test it.
        expect(el()).not.toBeNull();

        release();
        frame();
        expect(el()!.classList.contains('stepped-aside')).toBe(false);

        fixture.destroy();
        expect(frames.size).toBe(0);
    });

    it('on an upright phone takes the left corner while a picture is under the right one, and never swaps back over it', () => {
        const frames = new Set<() => void>();
        const game = {
            canvas: { getBoundingClientRect: () => ({ left: 0, top: 0 }) },
            scale: { displayScale: { x: 1, y: 1 } },
            events: { on: (_event: string, fn: () => void) => void frames.add(fn), off: (_event: string, fn: () => void) => void frames.delete(fn) },
        };
        const { el, fixture, upright } = mount({ game });
        const panel = el()!;
        const far = () => panel.classList.contains('far-corner');
        Object.defineProperty(panel, 'offsetParent', { value: { getBoundingClientRect: () => ({ left: 0, right: 400 }) } });
        panel.getBoundingClientRect = () => ({ ...(far() ? { left: 10, right: 190 } : { left: 210, right: 390 }), top: 10, bottom: 80 }) as DOMRect;
        const frame = () => {
            for (const fn of frames) fn();
            fixture.detectChanges();
        };
        const banner = { left: 215, top: 20, width: 20, height: 30 };
        const release = claimHudClearance({ game, cameras: { main: { zoom: 1, worldView: { x: 0, y: 0 } } } }, () => banner, 'sight');
        frame();
        // A desktop or a phone on its side keeps its corner.
        expect(far()).toBe(false);
        upright.set(true);
        for (let i = 0; i < 3; i++) {
            frame();
            expect(far()).toBe(true);
            // A picture is not a line being said: the panel stays readable.
            expect(panel.classList.contains('stepped-aside')).toBe(false);
        }
        // Under both corners: no better place, so it stays in its own.
        banner.left = 100;
        banner.width = 150;
        frame();
        expect(far()).toBe(false);
        banner.left = 215;
        frame();
        expect(far()).toBe(true);
        release();
        frame();
        expect(far()).toBe(false);
    });

    it('is a readout: nothing focusable, no live region', () => {
        const { el } = mount();
        expect(el()?.querySelector('button, a, [tabindex]')).toBeNull();
        expect(el()?.getAttribute('aria-live')).toBeNull();
    });

    it('has a key for every phase the lighting animates', () => {
        expect(Object.keys(HUB_CLOCK_PHASE_KEYS).sort()).toEqual([...LIGHTING_PHASES].sort());
    });
});
