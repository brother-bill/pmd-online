import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ProgressService } from '../../../../core/services/progress/progress.service';
import { WORLD_MAP_ROOT, worldMapEdges } from '../../../../shared/config/town/world-map.config';
import { enInstant, enText } from '../../../../../testing/en-pack';
import { ProgressionService } from '../../../story/services/progression.service';
import { WorldMapArtService } from '../../services/world-map-art.service';
import { WorldMapHereService } from '../../services/world-map-here.service';
import { GateMapComponent } from './gate-map.component';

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
