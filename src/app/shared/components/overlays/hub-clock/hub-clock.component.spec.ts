import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { HubMenuService } from '../../../../core/services/hub-menu/hub-menu.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { TownLightingService } from '../../../../core/services/town-lighting/town-lighting.service';
import { Scenes } from '../../../enums/scenes';
import { LIGHTING_PHASES, lightingAtTime } from '../../../lib/lighting/lighting-clock';
import { HUB_CLOCK_PHASE_KEYS, HUB_CLOCK_TICK_MS, HubClockComponent, formatTownTime } from './hub-clock.component';

/** 01:30Z on 16 July 2026 is 21:30 in New York (EDT): night. */
const NIGHT = new Date('2026-07-16T01:30:00Z');
/** 16:00Z the same day is 12:00 in New York: day. */
const NOON = new Date('2026-07-15T16:00:00Z');

function mount(opts: { scene?: string; now?: Date; alwaysDaytime?: boolean } = {}) {
    const scene = signal<{ scene: { key: string } } | null>({ scene: { key: opts.scene ?? Scenes.HubWorld } });
    let now = opts.now ?? NIGHT;
    const listeners = new Set<() => void>();
    const dialogOpen = signal(false);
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
            { provide: TownLightingService, useValue: lighting },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: DialogService, useValue: { hasOpenDialogs: dialogOpen } },
        ],
    });
    const fixture = TestBed.createComponent(HubClockComponent);
    fixture.detectChanges();
    const el = () => fixture.nativeElement.querySelector('[data-testid="hub-clock"]') as HTMLElement | null;
    return {
        fixture, scene, el, listeners, dialogOpen,
        setNow: (next: Date) => { now = next; },
    };
}

describe('HubClockComponent', () => {
    afterEach(() => vi.useRealTimers());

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

    it('is a readout: nothing focusable, no live region', () => {
        const { el } = mount();
        expect(el()?.querySelector('button, a, [tabindex]')).toBeNull();
        expect(el()?.getAttribute('aria-live')).toBeNull();
    });

    it('has a key for every phase the lighting animates', () => {
        expect(Object.keys(HUB_CLOCK_PHASE_KEYS).sort()).toEqual([...LIGHTING_PHASES].sort());
    });
});
