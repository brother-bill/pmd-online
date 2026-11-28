import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { PIT_ID } from '../../../shared/config/pit-config';
import { placementFor } from '../../../shared/config/regions/regions.config';
import { WorldMapHereService } from './world-map-here.service';
import { WorldMapService, isRegionVisit, isStoryRunChoice, setOutRegion } from './world-map.service';

/** The gate's door (doc 69 G1, R2): what each way out of Set Out Exploring resolves to. */
describe('WorldMapService.openGate', () => {
    let closed: Subject<unknown>;
    let close: ReturnType<typeof vi.fn>;
    let open: ReturnType<typeof vi.fn>;
    let service: WorldMapService;

    beforeEach(() => {
        closed = new Subject();
        close = vi.fn(() => closed.next(undefined));
        open = vi.fn(() => ({ closed, close }));
        TestBed.configureTestingModule({ providers: [{ provide: DialogService, useValue: { open } }] });
        service = TestBed.inject(WorldMapService);
    });

    afterEach(() => TestBed.resetTestingModule());

    it('a place resolves as itself, and isOpen covers exactly the gate being up', async () => {
        const pending = service.openGate();
        expect(service.isOpen()).toBe(true);
        closed.next(DUNGEON_REGISTRY[0]);
        expect(await pending).toBe(DUNGEON_REGISTRY[0]);
        expect(service.isOpen()).toBe(false);
    });

    it('a region visit resolves as the visit (R2)', async () => {
        const pending = service.openGate();
        closed.next({ kind: 'visit', regionId: 'the-hometown-wilds', sceneKey: 'HometownMap' });
        const result = await pending;
        expect(isRegionVisit(result)).toBe(true);
        expect(isRegionVisit(DUNGEON_REGISTRY[0])).toBe(false);
        expect(isRegionVisit(undefined)).toBe(false);
    });

    it('a story run from the Story tab resolves as itself, and sets out to no region (R74)', async () => {
        const pending = service.openGate();
        closed.next({ kind: 'story-run', runId: 'rascal-chase' });
        const result = await pending;
        expect(isStoryRunChoice(result)).toBe(true);
        expect(isRegionVisit(result)).toBe(false);
        expect(setOutRegion(result)).toBeNull();
        expect(isStoryRunChoice(DUNGEON_REGISTRY[0])).toBe(false);
        expect(isStoryRunChoice(undefined)).toBe(false);
    });

    it('close() takes the gate down with no answer; a second ask reuses the open gate', async () => {
        const first = service.openGate();
        const second = service.openGate();
        expect(open).toHaveBeenCalledTimes(1);
        service.close();
        expect(await first).toBeUndefined();
        expect(await second).toBeUndefined();
        expect(service.isOpen()).toBe(false);
    });
});

/** "You are here" (doc 41 §9 W4): the region each way out of the gate sets out to. */
describe('WorldMapService stamps where the player set out to', () => {
    let closed: Subject<unknown>;
    let service: WorldMapService;
    let here: WorldMapHereService;

    beforeEach(() => {
        closed = new Subject();
        const open = vi.fn(() => ({ closed, close: () => closed.next(undefined) }));
        TestBed.configureTestingModule({ providers: [{ provide: DialogService, useValue: { open } }] });
        service = TestBed.inject(WorldMapService);
        here = TestBed.inject(WorldMapHereService);
    });

    afterEach(() => TestBed.resetTestingModule());

    const placed = DUNGEON_REGISTRY.find(def => placementFor(def.id)?.regionId === 'the-sealed-coast')!;

    it('is unknown until the first set-out', () => {
        expect(here.region()).toBeNull();
    });

    it('a place stamps the region it stands in, a visit its region', async () => {
        let pending = service.openGate();
        closed.next(placed);
        await pending;
        expect(here.region()).toBe('the-sealed-coast');

        pending = service.openGate();
        closed.next({ kind: 'visit', regionId: 'the-hometown-wilds', sceneKey: 'HometownMap' });
        await pending;
        expect(here.region()).toBe('the-hometown-wilds');
    });

    it('backing out, the Pit or a raid leaves the last region as it was', async () => {
        let pending = service.openGate();
        closed.next(placed);
        await pending;

        pending = service.openGate();
        service.close();
        await pending;
        expect(here.region()).toBe('the-sealed-coast');

        pending = service.openGate();
        closed.next({ id: PIT_ID });
        await pending;
        expect(here.region()).toBe('the-sealed-coast');
    });

    it('setOutRegion reads the region off each kind of answer', () => {
        expect(setOutRegion(placed)).toBe('the-sealed-coast');
        expect(setOutRegion({ kind: 'visit', regionId: 'the-sealed-coast', sceneKey: 'SaltlightScene' })).toBe(
            'the-sealed-coast',
        );
        expect(setOutRegion(undefined)).toBeNull();
    });

    it('a name that is not a region is never stamped', () => {
        here.setOutTo('the-sealed-coast');
        here.setOutTo('not-a-region');
        here.setOutTo(null);
        expect(here.region()).toBe('the-sealed-coast');
    });
});
