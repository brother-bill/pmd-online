import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { PIT_ID } from '../../../shared/config/pit-config';
import { placementFor } from '../../../shared/config/regions/regions.config';
import { WorldMapHereService } from './world-map-here.service';
import {
    SET_OUT_DIALOG_LOADER,
    WorldMapService,
    isJoinRunChoice,
    isRegionVisit,
    isStoryRunChoice,
    setOutRegion,
} from './world-map.service';

/** The gate's component is a lazy chunk (PMD-04); a stand-in here, which lands a microtask later. */
class StandInSetOutDialog {}
const STAND_IN_LOADER = {
    provide: SET_OUT_DIALOG_LOADER,
    useValue: () => Promise.resolve(StandInSetOutDialog),
};

/** The gate's dialog opens once its component has landed. */
async function opened(open: ReturnType<typeof vi.fn>, times = 1): Promise<void> {
    await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(times));
}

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
        TestBed.configureTestingModule({ providers: [{ provide: DialogService, useValue: { open } }, STAND_IN_LOADER] });
        service = TestBed.inject(WorldMapService);
    });

    afterEach(() => TestBed.resetTestingModule());

    it('a place resolves as itself, and isOpen covers exactly the gate being up', async () => {
        const pending = service.openGate();
        expect(service.isOpen()).toBe(true);
        await opened(open);
        expect(service.isOpen()).toBe(true);
        closed.next(DUNGEON_REGISTRY[0]);
        expect(await pending).toBe(DUNGEON_REGISTRY[0]);
        expect(service.isOpen()).toBe(false);
    });

    it('a region visit resolves as the visit (R2)', async () => {
        const pending = service.openGate();
        await opened(open);
        closed.next({ kind: 'visit', regionId: 'the-hometown-wilds', sceneKey: 'HometownMap' });
        const result = await pending;
        expect(isRegionVisit(result)).toBe(true);
        expect(isRegionVisit(DUNGEON_REGISTRY[0])).toBe(false);
        expect(isRegionVisit(undefined)).toBe(false);
    });

    it('a story run from the Story tab resolves as itself, and sets out to no region (R74)', async () => {
        const pending = service.openGate();
        await opened(open);
        closed.next({ kind: 'story-run', runId: 'rascal-chase' });
        const result = await pending;
        expect(isStoryRunChoice(result)).toBe(true);
        expect(isRegionVisit(result)).toBe(false);
        expect(setOutRegion(result)).toBeNull();
        expect(isStoryRunChoice(DUNGEON_REGISTRY[0])).toBe(false);
        expect(isStoryRunChoice(undefined)).toBe(false);
    });

    it('joining the party’s run resolves as itself, and sets out to no region (doc 50 §7a.5)', async () => {
        const pending = service.openGate();
        await opened(open);
        closed.next({ kind: 'join-run', dungeonId: 'tiny-woods' });
        const result = await pending;
        expect(isJoinRunChoice(result)).toBe(true);
        expect(isStoryRunChoice(result)).toBe(false);
        expect(isRegionVisit(result)).toBe(false);
        expect(setOutRegion(result)).toBeNull();
        expect(isJoinRunChoice({ kind: 'join-run', dungeonId: null })).toBe(true);
        expect(isJoinRunChoice(DUNGEON_REGISTRY[0])).toBe(false);
        expect(isJoinRunChoice({ kind: 'story-run', runId: 'rascal-chase' })).toBe(false);
        expect(isJoinRunChoice(undefined)).toBe(false);
    });

    it('close() takes the gate down with no answer; a second ask reuses the open gate', async () => {
        const first = service.openGate();
        const second = service.openGate();
        await opened(open);
        service.close();
        expect(await first).toBeUndefined();
        expect(await second).toBeUndefined();
        expect(open).toHaveBeenCalledTimes(1);
        expect(service.isOpen()).toBe(false);
    });

    it('a gate closed while its component is still being fetched never opens', async () => {
        const pending = service.openGate();
        expect(service.isOpen()).toBe(true);
        service.close();
        expect(await pending).toBeUndefined();
        expect(open).not.toHaveBeenCalled();
        expect(service.isOpen()).toBe(false);
        // The next ask opens it as usual.
        const next = service.openGate();
        await opened(open);
        closed.next(DUNGEON_REGISTRY[0]);
        expect(await next).toBe(DUNGEON_REGISTRY[0]);
    });
});

/** The gate's chunk did not come (offline, a deploy mid-session). */
describe('WorldMapService.openGate when its component cannot be fetched', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('answers "backed out", reports it, and fetches again on the next ask', async () => {
        const closed = new Subject<unknown>();
        const open = vi.fn(() => ({ closed, close: () => closed.next(undefined) }));
        const report = vi.fn();
        const load = vi
            .fn<() => Promise<unknown>>()
            .mockRejectedValueOnce(new Error('chunk failed'))
            .mockResolvedValue(StandInSetOutDialog);
        TestBed.configureTestingModule({
            providers: [
                { provide: DialogService, useValue: { open } },
                { provide: SET_OUT_DIALOG_LOADER, useValue: load },
                { provide: CrashReportService, useValue: { reportRejection: () => report } },
            ],
        });
        const service = TestBed.inject(WorldMapService);

        expect(await service.openGate()).toBeUndefined();
        expect(open).not.toHaveBeenCalled();
        expect(report).toHaveBeenCalledTimes(1);
        expect(service.isOpen()).toBe(false);

        const next = service.openGate();
        await opened(open);
        closed.next(DUNGEON_REGISTRY[0]);
        expect(await next).toBe(DUNGEON_REGISTRY[0]);
    });
});

/** "You are here" (doc 41 §9 W4): the region each way out of the gate sets out to. */
describe('WorldMapService stamps where the player set out to', () => {
    let closed: Subject<unknown>;
    let open: ReturnType<typeof vi.fn>;
    let service: WorldMapService;
    let here: WorldMapHereService;

    beforeEach(() => {
        closed = new Subject();
        open = vi.fn(() => ({ closed, close: () => closed.next(undefined) }));
        TestBed.configureTestingModule({ providers: [{ provide: DialogService, useValue: { open } }, STAND_IN_LOADER] });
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
        await opened(open);
        closed.next(placed);
        await pending;
        expect(here.region()).toBe('the-sealed-coast');

        pending = service.openGate();
        await opened(open, 2);
        closed.next({ kind: 'visit', regionId: 'the-hometown-wilds', sceneKey: 'HometownMap' });
        await pending;
        expect(here.region()).toBe('the-hometown-wilds');
    });

    it('opens on the dungeon last entered, unless it was opened for a row (owner 2026-12-23)', async () => {
        const dataOf = (call: number) => (open.mock.calls[call][1] as { data?: unknown }).data;
        async function openWith(call: number, data?: { focus: string }): Promise<void> {
            const pending = service.openGate(data);
            await opened(open, call + 1);
            closed.next(undefined);
            await pending;
        }
        await openWith(0);
        expect(dataOf(0)).toBeUndefined();
        here.enterDungeon(placed.id);
        await openWith(1);
        expect(dataOf(1)).toEqual({ lastDungeon: placed.id });
        await openWith(2, { focus: 'the-hometown-wilds' });
        expect(dataOf(2)).toEqual({ focus: 'the-hometown-wilds' });
    });

    it('backing out, the Pit or a raid leaves the last region as it was', async () => {
        let pending = service.openGate();
        await opened(open);
        closed.next(placed);
        await pending;

        pending = service.openGate();
        await opened(open, 2);
        service.close();
        await pending;
        expect(here.region()).toBe('the-sealed-coast');

        pending = service.openGate();
        await opened(open, 3);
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
