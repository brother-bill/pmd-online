import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { describe, expect, it, vi } from 'vitest';
import { PopulationService } from '../../../../core/services/presence/population.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { Scenes } from '../../../enums/scenes';
import type { Population } from '../../../lib/presence/population';
import { HubPopulationComponent } from './hub-population.component';

const ROWS: Record<string, string> = {
    'population.trainers.one': '{{count}} trainer',
    'population.trainers.other': '{{count}} trainers',
    'population.online': '{{count}} online',
    'population.inTown': '{{count}} in town',
};

function mount(opts: { scene?: string; population?: Population | null } = {}) {
    const scene = signal<{ scene: { key: string } } | null>({ scene: { key: opts.scene ?? Scenes.HubWorld } });
    const population = signal<Population | null>(opts.population === undefined ? { trainers: 1234, online: 37, inTown: 12 } : opts.population);
    const stop = vi.fn();
    const watch = vi.fn(() => stop);
    TestBed.configureTestingModule({
        imports: [HubPopulationComponent],
        providers: [
            { provide: SceneService, useValue: { currentScene: scene } },
            { provide: PopulationService, useValue: { population, watch } },
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: { count?: string }) => (ROWS[key] ?? key).replace('{{count}}', params?.count ?? ''),
                },
            },
        ],
    });
    const fixture = TestBed.createComponent(HubPopulationComponent);
    fixture.detectChanges();
    const el = () => fixture.nativeElement.querySelector('[data-testid="hub-population"]') as HTMLElement | null;
    return { fixture, scene, population, el, watch, stop };
}

describe('HubPopulationComponent (#3524)', () => {
    it('shows trainers, online and in town in the square', () => {
        document.documentElement.lang = 'en';
        const { el } = mount();
        expect(el()?.textContent?.trim()).toBe('1,234 trainers · 37 online · 12 in town');
    });

    it('is a readout: nothing focusable, no pointer', () => {
        const { el, fixture } = mount();
        expect(el()?.tagName).toBe('P');
        expect(el()?.hasAttribute('tabindex')).toBe(false);
        expect(getComputedStyle(fixture.nativeElement as HTMLElement).pointerEvents).toBe('none');
    });

    it('draws nothing until a count has come back', () => {
        const { el, population, fixture } = mount({ population: null });
        expect(el()).toBeNull();
        population.set({ trainers: 9, online: 1, inTown: null });
        fixture.detectChanges();
        expect(el()?.textContent?.trim()).toBe('9 trainers');
    });

    it('watches the count only while the square is up', () => {
        const { scene, fixture, watch, stop, el } = mount({ scene: Scenes.Dungeon });
        expect(el()).toBeNull();
        expect(watch).not.toHaveBeenCalled();
        scene.set({ scene: { key: Scenes.HubWorld } });
        fixture.detectChanges();
        expect(watch).toHaveBeenCalledTimes(1);
        scene.set({ scene: { key: Scenes.Dungeon } });
        fixture.detectChanges();
        expect(stop).toHaveBeenCalledTimes(1);
        expect(el()).toBeNull();
    });
});
