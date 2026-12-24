import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { usePacks, useYardPieces } from '../../../shared/config/pack-assets';
import { emptyPackHome, type PackHome } from '../view-3d/rooms/pack-home';
import type { DecorPiece } from '../view-3d/rooms/pack-room-decor';
import { YARD_ID } from '../view-3d/rooms/pack-yard';
import { Camp3dWalkService } from './camp-3d-walk.service';
import { HomeVisitStore } from './home-visit.store';
import { PackHomeService } from './pack-home.service';
import { CAMP_YARD_LOADER, YardPiecesService } from './yard-pieces.service';

const WALL = { minX: 0, minZ: 0, maxX: 1, maxZ: 1 };
const yards: FakeYard[] = [];
class FakeYard {
    readonly show = vi.fn(async (pieces: readonly DecorPiece[]) => pieces.map(() => WALL));
    readonly dispose = vi.fn();
    constructor(readonly stage: object) {
        yards.push(this);
    }
}

const piece = (id: string): DecorPiece => ({ id, file: 1, name: 'R1_Chair_1', x: 0, y: 0, z: 0, turn: 0, on: null });
const homeOf = (...pieces: DecorPiece[]): PackHome => ({ ...emptyPackHome(), rooms: { [YARD_ID]: { pieces } } });

function setup() {
    const stage = signal<object | null>(null);
    const visiting = signal(false);
    const theirs = signal<{ yard?: object } | null>(null);
    const home = signal(emptyPackHome());
    const load = vi.fn(async () => home());
    TestBed.configureTestingModule({ providers: [
        { provide: CAMP_YARD_LOADER, useValue: async () => ({ CampYard: FakeYard }) },
        { provide: Camp3dWalkService, useValue: { stage } },
        { provide: HomeVisitStore, useValue: { readOnly: visiting, snapshot: theirs } },
        { provide: PackHomeService, useValue: { home, load } },
        { provide: CrashReportService, useValue: { reportRejection: () => (error: unknown) => { throw error; } } },
    ] });
    const service = TestBed.inject(YardPiecesService);
    const settle = async (): Promise<void> => {
        TestBed.tick();
        await new Promise(resolve => setTimeout(resolve, 0));
    };
    return { service, stage, visiting, theirs, home, load, settle };
}

describe('YardPiecesService', () => {
    beforeEach(() => {
        yards.length = 0;
        usePacks(true);
        useYardPieces();
    });
    afterEach(() => {
        usePacks(false);
        useYardPieces(false);
    });

    it('stands what is saved in the camp on show, again after a change, and takes it along when the camp goes', async () => {
        const { service, stage, home, settle } = setup();
        const camp = {};
        stage.set(camp);
        await settle();
        // Nothing out there: not even its code is loaded.
        expect(yards).toEqual([]);
        home.set(homeOf(piece('a')));
        await settle();
        expect(yards[0].stage).toBe(camp);
        expect(service.walls()).toEqual([WALL]);
        // The same save read again builds nothing.
        home.set(homeOf(piece('a')));
        await settle();
        expect(yards[0].show).toHaveBeenCalledOnce();
        home.set(homeOf(piece('a'), piece('b')));
        await settle();
        expect(service.walls()).toHaveLength(2);
        expect(yards).toHaveLength(1);
        home.set(homeOf());
        await settle();
        expect(service.walls()).toEqual([]);
        stage.set(null);
        await settle();
        expect(yards[0].dispose).toHaveBeenCalledOnce();
    });

    it('shows a visitor what the host sent of theirs, again when it changes, and none of the visitor’s own', async () => {
        const { stage, visiting, theirs, home, settle } = setup();
        visiting.set(true);
        home.set(homeOf(piece('mine')));
        stage.set({});
        theirs.set({ yard: { pieces: [{ f: 9999, n: 'BirchTree_1', x: 1, z: 2 }] } });
        await settle();
        const last = () => yards[0].show.mock.lastCall![0].map(({ id, file, x, z }) => ({ id, file, x, z }));
        expect(last()).toEqual([{ id: 'BirchTree_1', file: 9999, x: 1, z: 2 }]);
        // The whole home comes again for any change to it: the same yard builds nothing.
        theirs.set({ yard: { pieces: [{ f: 9999, n: 'BirchTree_1', x: 1, z: 2 }] } });
        await settle();
        expect(yards[0].show).toHaveBeenCalledOnce();
        theirs.set({});
        await settle();
        expect(last()).toEqual([]);
    });

    it('leaves the player’s own at home in someone else’s camp', async () => {
        const { service, stage, visiting, home, settle } = setup();
        visiting.set(true);
        home.set(homeOf(piece('a')));
        stage.set({});
        await settle();
        expect(yards).toEqual([]);
        expect(service.walls()).toEqual([]);
    });

    it.each([['without the packs', () => usePacks(false)], ['while the yard is not open to pieces', () => useYardPieces(false)]])('does nothing at all %s', async (_, close) => {
        close();
        const { service, stage, home, load, settle } = setup();
        service.load();
        home.set(homeOf(piece('a')));
        stage.set({});
        await settle();
        expect(load).not.toHaveBeenCalled();
        expect(yards).toEqual([]);
        expect(await service.surroundings()).toBeNull();
    });
});
