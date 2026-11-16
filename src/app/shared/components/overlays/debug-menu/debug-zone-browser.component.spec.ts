import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import MAP from '../../../../../testing/fixtures/zone-test-map.json';
import { AssetService } from '../../../../core/services/asset.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { readDistrictMap } from '../../../../features/town/scenes/district/district-map';
import type { TiledMapJson } from '../../../../features/town/scenes/district/district-map';
import { ZONE_REGISTRY } from '../../../../features/town/config/zone-registry';
import { HOME_ZONE_IDS } from '../../../config/terrain-registry';
import { Scenes } from '../../../enums/scenes';
// Enter and Back import these lazily; loading them while the file is
// collected keeps their cold load out of a test's 5 s budget.
import { ZoneScene } from '../../../../features/town/scenes/zone/zone.scene';
import { HubWorldScene } from '../../../../features/town/scenes/hub-world/hub-world.scene';
import {
    DebugZoneBrowserComponent,
    ZONE_BROWSER_ROWS,
    filterZoneRows,
    zoneOverlay,
} from './debug-zone-browser.component';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

const MAPPED = 'magnetic-quarry';

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

/** `maps/zone-<slug>.json` answers with the fixture for MAPPED, a 404 for the rest. */
function stubMaps() {
    const fetchMap = vi.fn<typeof fetch>(async input => String(input) === `maps/zone-${MAPPED}.json`
        ? new Response(JSON.stringify(MAP))
        : new Response('not found', { status: 404 }));
    vi.stubGlobal('fetch', fetchMap);
    return fetchMap;
}

async function mount(sceneKey: string = Scenes.HubWorld) {
    const transitionTo = vi.fn(async () => undefined);
    const scene = { scene: { key: sceneKey }, transitionTo };
    TestBed.configureTestingModule({
        imports: [DebugZoneBrowserComponent],
        providers: [
            { provide: AssetService, useValue: { getAssetUrl: (key: string) => `https://cdn.test/${key}` } },
            { provide: SceneService, useValue: { getCurrentScene: () => scene } },
        ],
    });
    const fixture = TestBed.createComponent(DebugZoneBrowserComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, component: fixture.componentInstance, el: fixture.nativeElement as HTMLElement, transitionTo };
}

/** Let the map fetches settle and the view catch up. */
async function settle(fixture: Awaited<ReturnType<typeof mount>>['fixture']) {
    for (let i = 0; i < 3; i++) {
        await new Promise(resolve => setTimeout(resolve, 0));
        await fixture.whenStable();
        fixture.detectChanges();
    }
}

describe('zone browser rows', () => {
    it('lists every registry row, and each kind counts what the registry holds', () => {
        expect(ZONE_BROWSER_ROWS).toHaveLength(ZONE_REGISTRY.length);
        for (const kind of ['friend-area', 'boss-arena', 'map-background'] as const) {
            expect(filterZoneRows(ZONE_BROWSER_ROWS, kind, '')).toHaveLength(
                ZONE_REGISTRY.filter(row => row.kind === kind).length,
            );
        }
        // The batch the browser was built to review (#2613), as counted on 2026-10-16.
        expect([
            filterZoneRows(ZONE_BROWSER_ROWS, 'friend-area', '').length,
            filterZoneRows(ZONE_BROWSER_ROWS, 'boss-arena', '').length,
            filterZoneRows(ZONE_BROWSER_ROWS, 'map-background', '').length,
        ]).toEqual([58, 11, 383]);
    });

    it('filters on slug and name, case-blind, inside the chosen kind', () => {
        expect(filterZoneRows(ZONE_BROWSER_ROWS, 'all', 'MAGNETIC').map(row => row.slug)).toContain(MAPPED);
        expect(filterZoneRows(ZONE_BROWSER_ROWS, 'all', 'Magnetic Quarry').map(row => row.slug)).toEqual([MAPPED]);
        expect(filterZoneRows(ZONE_BROWSER_ROWS, 'boss-arena', MAPPED)).toEqual([]);
    });

    it('marks the offered homes', () => {
        const homes = ZONE_BROWSER_ROWS.filter(row => row.home).map(row => row.slug);
        expect(homes.sort()).toEqual([...HOME_ZONE_IDS].sort());
    });
});

describe('zone browser overlay', () => {
    it('draws the fixture map: colliders of both shapes, every station, every exit', () => {
        const json = structuredClone(MAP) as TiledMapJson;
        json.layers.find(layer => layer.name === 'obstacles')!.objects!.push(
            { name: 'stump', x: 100, y: 120, width: 20, height: 20, ellipse: true },
        );
        expect(zoneOverlay(readDistrictMap(json))).toEqual({
            width: 480,
            height: 336,
            colliders: [
                { kind: 'rect', x: 200, y: 100, w: 40, h: 40 },
                { kind: 'circle', cx: 110, cy: 130, r: 10 },
            ],
            stations: [
                { name: 'spawn', x: 240, y: 280 },
                { name: 'lookout', x: 240, y: 60 },
            ],
            exits: [{ name: 'square', x: 220, y: 332, w: 40, h: 4 }],
        });
    });

    it('renders it over the painting at native px, and the toggle hides it', async () => {
        stubMaps();
        const { fixture, component, el } = await mount();
        component.select(MAPPED);
        await settle(fixture);
        const img = el.querySelector<HTMLImageElement>('.zb-stage img')!;
        expect(img.getAttribute('src')).toBe('https://cdn.test/feature/zone/magnetic-quarry.png');
        expect(img.getAttribute('width')).toBeNull();
        const svg = el.querySelector('.zb-stage svg')!;
        expect(svg.getAttribute('viewBox')).toBe('0 0 480 336');
        expect(svg.querySelectorAll('rect.col')).toHaveLength(1);
        expect(svg.querySelectorAll('rect.exit')).toHaveLength(1);
        expect([...svg.querySelectorAll('text')].map(t => t.textContent?.trim()))
            .toEqual(['square', 'spawn', 'lookout']);

        const toggle = el.querySelector<HTMLInputElement>('.zb-toggle input')!;
        toggle.checked = false;
        toggle.dispatchEvent(new Event('change'));
        fixture.detectChanges();
        expect(el.querySelector('.zb-stage svg')).toBeNull();
    });
});

describe('zone browser list', () => {
    it('draws a window of rows, not all 452, and checks maps only for those', async () => {
        const fetchMap = stubMaps();
        const { fixture, el } = await mount();
        await settle(fixture);
        const drawn = el.querySelectorAll('.zb-row').length;
        expect(drawn).toBeGreaterThan(0);
        expect(drawn).toBeLessThan(40);
        expect(fetchMap.mock.calls.length).toBe(drawn);
        // Shows kind, group and tags, and the map verdict once it lands.
        const first = ZONE_BROWSER_ROWS[0];
        const row = el.querySelector('.zb-row')!;
        expect(row.textContent).toContain(first.kind!);
        expect(row.textContent).toContain(first.group);
        expect(row.textContent).toContain(first.tags[0]);
        expect(row.querySelector('.zb-map')?.textContent?.trim()).toBe('no map');
    });

    it('scrolls the window and never asks twice for the same slug', async () => {
        const fetchMap = stubMaps();
        const { fixture, el } = await mount();
        await settle(fixture);
        const list = el.querySelector<HTMLElement>('.zb-list')!;
        list.scrollTop = 200 * 36;
        list.dispatchEvent(new Event('scroll'));
        fixture.detectChanges();
        await settle(fixture);
        const ids = [...el.querySelectorAll('.zb-row')].map(row => row.id);
        expect(ids).toContain(`zb-${ZONE_BROWSER_ROWS[200].slug}`);
        expect(ids).not.toContain(`zb-${ZONE_BROWSER_ROWS[0].slug}`);
        list.scrollTop = 0;
        list.dispatchEvent(new Event('scroll'));
        await settle(fixture);
        const asked = fetchMap.mock.calls.map(call => String(call[0]));
        expect(new Set(asked).size).toBe(asked.length);
    });

    it('filters the list by kind with the registry count on each button', async () => {
        stubMaps();
        const { fixture, el } = await mount();
        const labels = [...el.querySelectorAll('.zb-head .tab')].map(b => b.textContent?.trim());
        expect(labels).toContain(`friend-area (${ZONE_REGISTRY.filter(r => r.kind === 'friend-area').length})`);
        expect(labels).toContain(`all (${ZONE_REGISTRY.length})`);
        const bosses = [...el.querySelectorAll<HTMLButtonElement>('.zb-head .tab')]
            .find(b => b.textContent?.includes('boss-arena'))!;
        bosses.click();
        await settle(fixture);
        expect(el.querySelectorAll('.zb-row')).toHaveLength(ZONE_REGISTRY.filter(r => r.kind === 'boss-arena').length);
    });
});

describe('zone browser travel', () => {
    it('Enter goes through enterZone into the selected zone', async () => {
        stubMaps();
        const { fixture, component, el, transitionTo } = await mount();
        component.select(MAPPED);
        await settle(fixture);
        el.querySelector<HTMLButtonElement>('.zb-detail-head button')!.click();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(el.querySelector('.zb-status')?.textContent).toContain('entered magnetic-quarry');
        });
        expect(transitionTo).toHaveBeenCalledWith(Scenes.Zone, ZoneScene, { slug: MAPPED });
    });

    it('Enter stays disabled for a zone with no map', async () => {
        stubMaps();
        const { fixture, component, el } = await mount();
        // Every slug but MAPPED is a 404 under stubMaps.
        component.select(ZONE_BROWSER_ROWS.find(r => r.slug !== MAPPED)!.slug);
        await settle(fixture);
        expect(el.querySelector<HTMLButtonElement>('.zb-detail-head button')!.disabled).toBe(true);
    });

    it('Back to square goes through returnToSquare', async () => {
        stubMaps();
        const { fixture, el, transitionTo } = await mount(Scenes.Zone);
        [...el.querySelectorAll<HTMLButtonElement>('.zb-head .tab')]
            .find(b => b.textContent?.includes('Back to square'))!.click();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(el.querySelector('.zb-status')?.textContent).toContain('back to the square');
        });
        expect(transitionTo).toHaveBeenCalledWith(Scenes.HubWorld, HubWorldScene, { from: 'zone' });
    });
});
