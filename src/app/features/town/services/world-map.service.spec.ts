import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { WorldMapService, isRegionVisit } from './world-map.service';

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
