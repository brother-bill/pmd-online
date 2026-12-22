import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ProgressService } from '../../../../core/services/progress/progress.service';
import {
    WORLD_MAP_ART,
    WORLD_MAP_MARKER,
    WORLD_MAP_ROOT,
    WORLD_MAP_STRIPS,
    worldMapEdges,
} from '../../../../shared/config/town/world-map.config';
import { REGIONS } from '../../../../shared/config/regions/regions.config';
import { setReducedMotionOverride } from '../../../../shared/lib/motion/reduced-motion';
import { enInstant, enText } from '../../../../../testing/en-pack';
import { ProgressionService } from '../../../story/services/progression.service';
import { WorldMapArtService, type WorldMapArtUrls } from '../../services/world-map-art.service';
import { WorldMapHereService } from '../../services/world-map-here.service';
import { GateMapComponent } from './gate-map.component';
import type { StoryLayerView } from './story-layer';

/**
 * "You are here" on the gate's map (doc 41 §5, §9 W4): the region the
 * player last set out to, with the furthest arrived region as the fallback
 * when that is not known. The next road stays on the head of the road.
 */

const SEALED_COAST = 'the-sealed-coast';
const ARRIVED = [WORLD_MAP_ROOT, SEALED_COAST];

@Component({
    imports: [GateMapComponent],
    template: `<app-gate-map [cursor]="cursor()" (cursorChange)="picked.push($event); cursor.set($event)" />`,
})
class HostComponent {
    readonly cursor = signal<string | null>(null);
    readonly picked: string[] = [];
}

describe('GateMapComponent: you are here', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslationService, useValue: { instant: enInstant } },
                {
                    provide: ProgressService,
                    useValue: {
                        isRegionArrived: (id: string) => ARRIVED.includes(id),
                        isCleared: () => false,
                        isUnlocked: () => false,
                    },
                },
                { provide: ProgressionService, useValue: { whyRegionLocked: () => ({ kind: 'rank' as const, tier: 2 }) } },
                {
                    provide: WorldMapArtService,
                    useValue: { status: signal('missing'), snapshot: () => ({}), ensureLoaded: () => undefined },
                },
            ],
        });
    });

    afterEach(() => TestBed.resetTestingModule());

    async function render() {
        const fixture = TestBed.createComponent(HostComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const here = () => [...root.querySelectorAll('button.node[aria-current="location"]')].map(b => b.getAttribute('data-node'));
        const cursorNode = () => root.querySelector('button.node[tabindex="0"]')?.getAttribute('data-node');
        const nextRoads = () => root.querySelectorAll('path.road-next').length;
        return { fixture, root, here, cursorNode, nextRoads };
    }

    it('marks the region the player set out to while they replay an early one', async () => {
        TestBed.inject(WorldMapHereService).setOutTo(WORLD_MAP_ROOT);
        const { root, here, cursorNode, fixture } = await render();
        expect(here()).toEqual([WORLD_MAP_ROOT]);
        expect(cursorNode()).toBe(WORLD_MAP_ROOT);
        // Said in words too: the node's status is "you are here".
        const node = root.querySelector(`button.node[data-node="${WORLD_MAP_ROOT}"]`)!;
        expect(node.textContent).toContain(enText('world_map.state.current'));
        // The gate's detail follows the node the map rings.
        expect(fixture.componentInstance.picked).toEqual([WORLD_MAP_ROOT]);
    });

    it('falls back to the furthest arrived region when where the player is is unknown', async () => {
        const { here, cursorNode, fixture } = await render();
        expect(here()).toEqual([SEALED_COAST]);
        expect(cursorNode()).toBe(SEALED_COAST);
        expect(fixture.componentInstance.picked).toEqual([SEALED_COAST]);
    });

    it('the next road leaves the head of the road wherever the player stands', async () => {
        const expected = worldMapEdges().filter(edge => edge.from === SEALED_COAST && !ARRIVED.includes(edge.to)).length;
        expect(expected).toBeGreaterThan(0);
        TestBed.inject(WorldMapHereService).setOutTo(WORLD_MAP_ROOT);
        const { fixture, nextRoads } = await render();
        // The painted stage (roads included) waits a frame after the map paints.
        const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
        await frame();
        await frame();
        fixture.detectChanges();
        expect(nextRoads()).toBe(expected);
    });

    it('a node the gate already selected is kept, and nothing is announced over it', async () => {
        const fixture = TestBed.createComponent(HostComponent);
        fixture.componentInstance.cursor.set(SEALED_COAST);
        TestBed.inject(WorldMapHereService).setOutTo(WORLD_MAP_ROOT);
        fixture.detectChanges();
        await fixture.whenStable();
        const root = fixture.nativeElement as HTMLElement;
        expect(root.querySelector('button.node[tabindex="0"]')?.getAttribute('data-node')).toBe(SEALED_COAST);
        expect(root.querySelector('button.node[aria-current="location"]')?.getAttribute('data-node')).toBe(WORLD_MAP_ROOT);
        expect(fixture.componentInstance.picked).toEqual([]);
    });
});

/**
 * Motion on the map (doc 41 §4.3, §4.5, §8): the next road's highlight, the
 * party marker's slot, and one answer for Reduce motion.
 */

@Component({
    imports: [GateMapComponent],
    template: `<app-gate-map [story]="story" />`,
})
class PaintedHostComponent {
    /** One bright beacon, the story layer's only animation. */
    readonly story: StoryLayerView = {
        segments: [],
        beacons: [{ regionId: SEALED_COAST, x: 639, y: 945, bright: true }],
        flags: [],
        summary: '',
        nodeFacts: new Map(),
    };
}

describe('GateMapComponent: motion and the party marker', () => {
    const PAINTED: WorldMapArtUrls = {
        [WORLD_MAP_ART.backdrop]: 'cdn/backdrop.png',
        [WORLD_MAP_ART.nodeFrame]: 'cdn/node-frame.png',
        [WORLD_MAP_STRIPS.sea.file]: 'cdn/sea.png',
        [WORLD_MAP_STRIPS.sky.file]: 'cdn/sky.png',
    };
    const MARKER_URL = 'cdn/marker-party.png';

    afterEach(() => {
        setReducedMotionOverride(undefined);
        vi.unstubAllGlobals();
        TestBed.resetTestingModule();
    });

    async function paint(options: { arrived?: readonly string[]; art?: WorldMapArtUrls } = {}) {
        const arrived = options.arrived ?? ARRIVED;
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslationService, useValue: { instant: enInstant } },
                {
                    provide: ProgressService,
                    useValue: {
                        isRegionArrived: (id: string) => arrived.includes(id),
                        isCleared: () => false,
                        isUnlocked: () => false,
                    },
                },
                { provide: ProgressionService, useValue: { whyRegionLocked: () => ({ kind: 'rank' as const, tier: 2 }) } },
                {
                    provide: WorldMapArtService,
                    useValue: { status: signal('ready'), snapshot: () => options.art ?? PAINTED, ensureLoaded: () => undefined },
                },
            ],
        });
        const fixture = TestBed.createComponent(PaintedHostComponent);
        fixture.detectChanges();
        // The painted stage waits two frames after the map mounts.
        const root = fixture.nativeElement as HTMLElement;
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(root.querySelector('.roads')).not.toBeNull();
        });
        const animation = (selector: string): string => {
            const element = root.querySelector(selector);
            expect(element, selector).not.toBeNull();
            const style = getComputedStyle(element!);
            // jsdom keeps the shorthand and the longhand apart: the rule that
            // turns an idle off sets the longhand over the shorthand.
            return style.animationName || style.animation;
        };
        const highlights = () => [...root.querySelectorAll('path.road-highlight')].map(path => path.getAttribute('d'));
        const nextRoads = () => [...root.querySelectorAll('path.road-next')].map(path => path.getAttribute('d'));
        return { fixture, root, animation, highlights, nextRoads };
    }

    /** Every looping piece of the map, by the selector that carries its animation. */
    const MOVING = ['.strip', '.marker.framed', '.party-marker', '.beacon.bright .halo'];
    const WITH_MARKER: WorldMapArtUrls = { ...PAINTED, [WORLD_MAP_MARKER.file]: MARKER_URL };

    it('the highlight runs over the next road, along the same curve, and over no other road', async () => {
        const { root, highlights, nextRoads, animation } = await paint();
        expect(nextRoads()).toHaveLength(worldMapEdges().filter(e => e.from === SEALED_COAST && !ARRIVED.includes(e.to)).length);
        expect(nextRoads().length).toBeGreaterThan(0);
        expect(highlights()).toEqual(nextRoads());
        expect(root.querySelectorAll('path.road').length).toBeGreaterThan(nextRoads().length);
        expect(animation('path.road-highlight')).toContain('gate-map-next-road');
    });

    it('no highlight when no road is next', async () => {
        const { root, highlights, nextRoads } = await paint({ arrived: REGIONS.map(region => region.id) });
        expect(root.querySelectorAll('path.road-arrived').length).toBeGreaterThan(0);
        expect(nextRoads()).toEqual([]);
        expect(highlights()).toEqual([]);
    });

    it('Reduce motion stops the highlight, the strips, the node idle, the marker and the beacon, live', async () => {
        const { fixture, root, animation, highlights, nextRoads } = await paint({ art: WITH_MARKER });
        for (const selector of MOVING) expect(animation(selector), selector).toMatch(/gate-map-|story-beacon/);
        const moving = getComputedStyle(root.querySelector('path.road-next')!).stroke;

        setReducedMotionOverride(true);
        fixture.detectChanges();
        for (const selector of MOVING) expect(animation(selector), selector).toBe('none');
        expect(highlights()).toEqual([]);
        // The next road is still told apart, by a brighter stroke.
        expect(nextRoads().length).toBeGreaterThan(0);
        expect(getComputedStyle(root.querySelector('path.road-next')!).stroke).not.toBe(moving);
    });

    it('follows an OS "reduce", and an in-game "motion on" beats it', async () => {
        vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: true }));
        const { fixture, root, animation, highlights } = await paint({ art: WITH_MARKER });
        for (const selector of MOVING) expect(animation(selector), selector).toBe('none');
        expect(highlights()).toEqual([]);

        setReducedMotionOverride(false);
        fixture.detectChanges();
        for (const selector of MOVING) expect(animation(selector), selector).toMatch(/gate-map-|story-beacon/);
        expect(highlights().length).toBeGreaterThan(0);
        // jsdom skips @media rules, so the sheets themselves are read: one
        // left here would hold the map still over the player's own choice.
        expect(root.querySelector('app-story-route-layer')).not.toBeNull();
        const css = [...document.querySelectorAll('style')].map(style => style.textContent ?? '');
        const own = css.filter(text => /gate-map-idle|story-beacon/.test(text));
        expect(own.length).toBeGreaterThanOrEqual(2);
        for (const text of own) expect(text).not.toContain('prefers-reduced-motion');
    });

    it('draws the arrow in CSS at the current region, and no flag, while the snapshot holds no marker', async () => {
        const { root } = await paint();
        expect(root.querySelectorAll('.party-marker, .marker .flag')).toHaveLength(0);
        const arrows = [...root.querySelectorAll('.here .arrow')];
        expect(arrows.map(arrow => arrow.closest('.here')?.getAttribute('data-node'))).toEqual([SEALED_COAST]);
    });

    it('draws the whole map without the strips and the marker when their files are missing', async () => {
        const missing = [WORLD_MAP_STRIPS.sea.file, WORLD_MAP_STRIPS.sky.file, WORLD_MAP_MARKER.file];
        const { root } = await paint({ art: { ...PAINTED, ...Object.fromEntries(missing.map(file => [file, null])) } });
        expect(root.querySelectorAll('.strip, .sky, .party-marker')).toHaveLength(0);
        expect(root.querySelector('img.backdrop')).not.toBeNull();
        expect(root.querySelectorAll('.marker.framed').length).toBeGreaterThan(0);
        expect(root.querySelectorAll('.here .arrow')).toHaveLength(1);
    });

    it('says YOU upright at the arrow, as text a screen reader skips: the node already says "You are here"', async () => {
        for (const art of [PAINTED, WITH_MARKER]) {
            const { root } = await paint({ art });
            const words = [...root.querySelectorAll<HTMLElement>('.you')];
            expect(words.map(word => word.textContent)).toEqual([enInstant('world_map.you')]);
            expect(words[0].getAttribute('aria-hidden')).toBe('true');
            expect(words[0].style.transform).not.toContain('rotate');
            expect(root.querySelector('button[aria-current="location"]')?.textContent).toContain(enInstant('world_map.state.current'));
            TestBed.resetTestingModule();
        }
    });

    it('turns the arrow about its tip where a region has no room above it', async () => {
        const turns: Record<string, string> = {};
        for (const region of ['the-sealed-coast', 'the-northern-reach', 'the-worlds-edge']) {
            const upTo = REGIONS.slice(0, REGIONS.findIndex(row => row.id === region) + 1).map(row => row.id);
            const { root } = await paint({ arrived: upTo, art: WITH_MARKER });
            const here = root.querySelector<HTMLElement>('.here')!;
            expect(here.getAttribute('data-node')).toBe(region);
            expect(here.style.transformOrigin).toBe('36px 90px');
            turns[region] = here.style.transform;
            TestBed.resetTestingModule();
        }
        expect(turns).toEqual({
            'the-sealed-coast': 'rotate(0deg)',
            'the-northern-reach': 'rotate(180deg)',
            'the-worlds-edge': 'rotate(45deg)',
        });
    });

    it('draws the marker art in place of the CSS arrow once the snapshot holds it, at x3', async () => {
        const { root } = await paint({ art: WITH_MARKER });
        expect(root.querySelectorAll('.here .arrow')).toHaveLength(0);
        const markers = [...root.querySelectorAll<HTMLElement>('.party-marker')];
        expect(markers.map(marker => marker.closest('.here')?.getAttribute('data-node'))).toEqual([SEALED_COAST]);
        const { style } = markers[0];
        expect(style.backgroundImage).toContain(MARKER_URL);
        // Two 72x96 frames side by side, one a half second: 2 fps.
        expect(style.backgroundSize).toBe('144px 96px');
        expect(style.getPropertyValue('--marker-travel')).toBe('-144px');
        expect(style.animationDuration).toBe('1s');
        expect(style.animationTimingFunction).toBe('steps(2)');
    });
});

/** The clouds over the painting (doc 41 §4.4): still pictures that drift, never frames. */
describe('GateMapComponent: the drifting sky', () => {
    const drift = WORLD_MAP_STRIPS.sky;

    beforeEach(() => {
        const urls = { [WORLD_MAP_ART.backdrop]: 'backdrop.png', [WORLD_MAP_ART.nodeFrame]: null, [drift.file]: 'sky.png' };
        TestBed.configureTestingModule({
            providers: [
                { provide: TranslationService, useValue: { instant: enInstant } },
                { provide: ProgressService, useValue: { isRegionArrived: () => false, isCleared: () => false, isUnlocked: () => false } },
                { provide: ProgressionService, useValue: { whyRegionLocked: () => ({ kind: 'rank' as const, tier: 2 }) } },
                { provide: WorldMapArtService, useValue: { status: signal('ready'), snapshot: () => urls, ensureLoaded: () => undefined } },
            ],
        });
    });

    afterEach(() => {
        setReducedMotionOverride(undefined);
        vi.unstubAllGlobals();
        TestBed.resetTestingModule();
    });

    async function render() {
        const fixture = TestBed.createComponent(HostComponent);
        fixture.detectChanges();
        // The painted stage waits two frames after the map mounts.
        const root = fixture.nativeElement as HTMLElement;
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(root.querySelector('.roads')).not.toBeNull();
        });
        return { fixture, root };
    }

    it('moves each layer by its own period in whole stage px, over one shared loop', async () => {
        setReducedMotionOverride(false);
        const { root } = await render();
        expect(root.querySelector<HTMLElement>('.sky')!.style.animationDuration).toBe(`${drift.loopSeconds}s`);
        const layers = [...root.querySelectorAll<HTMLElement>('.sky .clouds')];
        expect(layers.map(el => el.style.getPropertyValue('--cloud-travel'))).toEqual(drift.periods.map(period => `${period * 3}px`));
        expect(layers.map(el => el.style.left)).toEqual(drift.periods.map(period => `${-period * 3}px`));
        // Each layer keeps to its one row of the sheet: no frame ever changes a cloud.
        expect(layers.map(el => el.style.backgroundPosition)).toEqual(
            drift.periods.map((period, i) => `0px ${-(i + 1) * 252}px, ${period * 3}px ${-(i + 1) * 252}px`),
        );
    });

    it('leaves the painting alone under reduced motion, also when it is turned on with the map open', async () => {
        setReducedMotionOverride(false);
        const { fixture, root } = await render();
        expect(root.querySelector('.sky')).not.toBeNull();
        setReducedMotionOverride(true);
        fixture.detectChanges();
        expect(root.querySelector('.sky')).toBeNull();
        expect(root.querySelector('img.backdrop')).not.toBeNull();
    });

    it('follows an OS "reduce", and an in-game "motion on" beats it', async () => {
        vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: true }));
        const { fixture, root } = await render();
        expect(root.querySelector('.sky')).toBeNull();

        setReducedMotionOverride(false);
        fixture.detectChanges();
        const layers = [...root.querySelectorAll('.sky .clouds')];
        expect(layers).toHaveLength(drift.periods.length);
        for (const layer of layers) expect(getComputedStyle(layer).animationName).toContain('gate-map-drift');
    });
});
