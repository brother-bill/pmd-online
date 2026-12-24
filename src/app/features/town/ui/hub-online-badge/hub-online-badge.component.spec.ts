import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { HubMenuService } from '../../../../core/services/town-menu/hub-menu.service';
import { PopulationService } from '../../../multiplayer/services/population.service';
import { SceneLoadingService } from '../../../../core/services/scene/scene-loading.service';
import { TouchDeckService } from '../../../../core/services/touch-device/touch-deck.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { Scenes } from '../../../../shared/enums/scenes';
import { setReducedMotionOverride } from '../../../../shared/lib/motion/reduced-motion';
import type { Population } from '../../../../shared/lib/population/population';
import { HubOnlineBadgeComponent } from './hub-online-badge.component';

const ROWS: Record<string, string> = {
    'population.playingNow.one': '{{count}} playing now',
    'population.playingNow.other': '{{count}} playing now',
    'population.badgeHint': 'Each in their own town. Talk to Chimecho to team up.',
};

const { shownMs, fadeMs } = BALANCE.presence.hubOnlineBadge;

type Curtain = { revealing: boolean } | null;

function mount(opts: { scene?: string; population?: Population | null; curtain?: Curtain; dialogOpen?: boolean } = {}) {
    // A fresh object per publish, as `BaseScene.init` gives one per visit.
    const visit = (key: string) => ({ scene: { key } });
    const scene = signal<{ scene: { key: string } } | null>(visit(opts.scene ?? Scenes.HubWorld), { equal: () => false });
    const curtain = signal<Curtain>(opts.curtain ?? null);
    const population = signal<Population | null>(opts.population === undefined ? { rescueTeams: 1234, online: 37 } : opts.population);
    const dialogOpen = signal(opts.dialogOpen ?? false);
    const stop = vi.fn();
    const watch = vi.fn(() => stop);
    TestBed.configureTestingModule({
        imports: [HubOnlineBadgeComponent],
        providers: [
            { provide: SceneService, useValue: { currentScene: scene } },
            { provide: TouchDeckService, useValue: { corners: signal(false) } },
            { provide: SceneLoadingService, useValue: { curtain } },
            { provide: PopulationService, useValue: { population, watch } },
            { provide: DialogService, useValue: { hasOpenDialogs: dialogOpen } },
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: { count?: string }) => (ROWS[key] ?? key).replace('{{count}}', params?.count ?? ''),
                },
            },
        ],
    });
    const fixture = TestBed.createComponent(HubOnlineBadgeComponent);
    fixture.detectChanges();
    const el = () => fixture.nativeElement.querySelector('[data-testid="hub-online"]') as HTMLElement | null;
    const tick = (ms: number) => {
        vi.advanceTimersByTime(ms);
        fixture.detectChanges();
    };
    const enter = (key: string) => {
        scene.set(visit(key));
        fixture.detectChanges();
    };
    return { fixture, scene, curtain, population, el, watch, stop, tick, enter, dialogOpen };
}

describe('HubOnlineBadgeComponent (#3524, owner 2026-11-03)', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        document.documentElement.lang = 'en';
        setReducedMotionOverride(false);
    });
    afterEach(() => {
        vi.useRealTimers();
        setReducedMotionOverride(undefined);
    });

    it('says "37 playing now", never "online", and under it how to meet anyone (owner 2026-12-02)', () => {
        const { el } = mount();
        expect(el()?.querySelector('.count')?.textContent?.trim()).toBe('37 playing now');
        expect(el()?.querySelector('.hint')?.textContent?.trim()).toBe('Each in their own town. Talk to Chimecho to team up.');
        expect(el()?.textContent).not.toMatch(/online/i);
    });

    it('says only "37 playing now" as its count on entering the square: no rescue teams, no town count', () => {
        const { el, fixture } = mount();
        expect(el()?.querySelector('.count')?.textContent?.trim()).toBe('37 playing now');
        expect(el()?.dataset['state']).toBe('entering');
        expect(fixture.componentInstance.state()).toBe('entering');
    });

    it('waits for an open dialog or story box to close before its few seconds start', () => {
        const { el, tick, dialogOpen, fixture } = mount({ dialogOpen: true });
        expect(el()).toBeNull();
        tick(shownMs + fadeMs);
        expect(el()).toBeNull();
        dialogOpen.set(false);
        fixture.detectChanges();
        expect(el()?.querySelector('.count')?.textContent?.trim()).toBe('37 playing now');
    });

    it('hides while a town cutscene runs or a dialog opens over it', () => {
        const { el, dialogOpen, fixture } = mount();
        const hubMenu = TestBed.inject(HubMenuService);
        expect(el()).not.toBeNull();
        const owner = {};
        hubMenu.setCutscene(owner, true);
        fixture.detectChanges();
        expect(el()).toBeNull();
        hubMenu.setCutscene(owner, false);
        fixture.detectChanges();
        expect(el()).not.toBeNull();
        dialogOpen.set(true);
        fixture.detectChanges();
        expect(el()).toBeNull();
    });

    it('fades after a few seconds, then is gone', () => {
        const { el, tick, fixture } = mount();
        tick(shownMs - 1);
        expect(el()?.dataset['state']).toBe('entering');
        tick(1);
        expect(el()?.dataset['state']).toBe('fading');
        expect(el()?.style.transitionDuration).toBe(`${fadeMs}ms`);
        tick(fadeMs);
        expect(el()).toBeNull();
        expect(fixture.componentInstance.state()).toBe('hidden');
    });

    it('under reduced motion skips the fade and hides at the same moment', () => {
        setReducedMotionOverride(true);
        const { el, tick, fixture } = mount();
        tick(shownMs - 1);
        expect(el()?.dataset['state']).toBe('entering');
        tick(1);
        expect(el()).toBeNull();
        expect(fixture.componentInstance.state()).toBe('hidden');
    });

    it('waits for the loading curtain to come off before its clock starts', () => {
        const { el, tick, curtain, fixture } = mount({ curtain: { revealing: false } });
        tick(shownMs * 2);
        expect(el()).toBeNull();
        expect(fixture.componentInstance.state()).toBe('waiting');
        curtain.set({ revealing: true });
        fixture.detectChanges();
        expect(el()?.dataset['state']).toBe('entering');
    });

    it('waits for a count, and starts its clock when one comes back', () => {
        const { el, tick, population, fixture } = mount({ population: null });
        tick(shownMs * 2);
        expect(el()).toBeNull();
        population.set({ rescueTeams: 9, online: 4 });
        fixture.detectChanges();
        expect(el()?.querySelector('.count')?.textContent?.trim()).toBe('4 playing now');
        tick(shownMs);
        expect(el()?.dataset['state']).toBe('fading');
    });

    it('shows nothing under the live-count floor', () => {
        const floor = BALANCE.presence.liveCountShownFrom;
        const { el, population, fixture } = mount({ population: { rescueTeams: 40, online: floor - 1 } });
        expect(el()).toBeNull();
        population.set({ rescueTeams: 40, online: floor });
        fixture.detectChanges();
        expect(el()?.querySelector('.count')?.textContent?.trim()).toBe(`${floor} playing now`);
    });

    it('is a readout: nothing focusable, no pointer, not a live region', () => {
        const { el, fixture } = mount();
        expect([...(el()?.children ?? [])].map(child => child.tagName)).toEqual(['P', 'P']);
        expect(el()?.hasAttribute('tabindex')).toBe(false);
        expect(el()?.getAttribute('aria-live')).toBeNull();
        expect(getComputedStyle(fixture.nativeElement as HTMLElement).pointerEvents).toBe('none');
    });

    it('shows again on every entry, and never outside the square', () => {
        const { el, tick, enter } = mount({ scene: Scenes.Dungeon });
        expect(el()).toBeNull();
        enter(Scenes.HubWorld);
        expect(el()?.dataset['state']).toBe('entering');
        tick(shownMs + fadeMs);
        expect(el()).toBeNull();
        enter(Scenes.Dungeon);
        tick(1);
        expect(el()).toBeNull();
        enter(Scenes.HubWorld);
        expect(el()?.dataset['state']).toBe('entering');
    });

    it('leaving mid-show takes the badge down with the square', () => {
        const { el, enter } = mount();
        expect(el()).not.toBeNull();
        enter(Scenes.Dungeon);
        expect(el()).toBeNull();
    });

    it('watches the count only until the badge is done', () => {
        const { tick, watch, stop, enter } = mount({ scene: Scenes.Dungeon });
        expect(watch).not.toHaveBeenCalled();
        enter(Scenes.HubWorld);
        expect(watch).toHaveBeenCalledTimes(1);
        tick(shownMs + fadeMs);
        expect(stop).toHaveBeenCalledTimes(1);
        enter(Scenes.Dungeon);
        expect(watch).toHaveBeenCalledTimes(1);
    });
});
