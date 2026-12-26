import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { DungeonRunService } from './dungeon-run.service';
import { parkedRunResume } from './parked-resume';
import { RUN_MEAL } from '../../../core/services/town-ledger/run-provisions';
import type { PmdRunState } from '../../../core/services/database/database.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { parkedCafeMeal } from '../../../shared/lib/cafe-meal/cafe-meal';

/**
 * What a run remembers of its shortcuts (doc 105 §8): the floors skipped, the
 * last landing, and the three things that count floors walked because of it:
 * the haul's floors, the café meal's and a guest's story credit.
 */
describe('a run that takes shortcuts (doc 105)', () => {
    const DEF = getDungeonById('silent-chasm')!;
    const FLOORS = BALANCE.cafeMeal.floors;
    let run: DungeonRunService;

    beforeEach(() => {
        TestBed.configureTestingModule({ providers: [{ provide: RUN_MEAL, useValue: { takeMeal: async () => 'steak' } }] });
        run = TestBed.inject(DungeonRunService);
        run.startRun(DEF, 77);
    });

    /** The row a park on `floor` writes of this, and `run` resumed from it as after a reload. */
    function parkAndResume(floor: number): void {
        const row = {
            id: DEF.id, dungeonId: DEF.id, runSeed: 77, floorNumber: floor, belly: 50, inventory: [], status: 'active', updatedAt: '',
            ...run.shortcutRecord(),
            ...parkedCafeMeal(run.cafeMealOn(floor)),
        } as PmdRunState;
        run.startRun(DEF, 77);
        expect(run.floorsSkipped()).toBe(0);
        run.resumeSaved(row);
    }

    it('skipped nothing before the first, and parks nothing', () => {
        expect(run.floorsSkipped()).toBe(0);
        expect(run.shortcutLanding()).toBeNull();
        expect(run.shortcutRecord()).toEqual({});
        for (const floor of [1, 14, 40]) expect(run.floorsWalked(floor)).toBe(floor);
    });

    it('adds up the floors skipped and keeps the last landing', () => {
        run.noteShortcut(14, 25);
        expect([run.floorsSkipped(), run.shortcutLanding(), run.floorsWalked(25)]).toEqual([10, 25, 15]);
        run.noteShortcut(29, 43);
        expect([run.floorsSkipped(), run.shortcutLanding(), run.floorsWalked(43)]).toEqual([23, 43, 20]);
        expect(run.shortcutRecord()).toEqual({ shortcuts: { skipped: 23, landing: 43 } });
    });

    it('the ordinary stairs are no shortcut', () => {
        run.noteShortcut(14, 15);
        expect(run.shortcutRecord()).toEqual({});
    });

    it('a park and a resume keep both numbers, and a new run or its end forgets them', () => {
        run.noteShortcut(14, 25);
        parkAndResume(27);
        expect([run.floorsSkipped(), run.shortcutLanding()]).toEqual([10, 25]);
        run.startRun(DEF, 77);
        expect(run.shortcutRecord()).toEqual({});
        run.noteShortcut(14, 25);
        run.endRun();
        expect(run.shortcutRecord()).toEqual({});
        // A row parked before the field, or by a run that took none
        run.startRun(DEF, 77);
        run.noteShortcut(14, 25);
        run.setResume(parkedRunResume({ id: DEF.id, dungeonId: DEF.id, runSeed: 77, floorNumber: 5, belly: 50, inventory: [], status: 'active', updatedAt: '' } as unknown as PmdRunState, 5));
        expect([run.floorsSkipped(), run.shortcutLanding()]).toEqual([0, null]);
    });

    describe('the café meal counts floors walked', () => {
        it('15 floors skipped eat up none of it, on every floor after', async () => {
            await run.takeCafeMeal(1);
            const walked = Array.from({ length: FLOORS + 2 }, (_, i) => run.cafeMealOn(1 + i));
            run.noteShortcut(1, 17);
            expect(run.cafeMealOn(17)).toEqual(walked[1]);
            expect(Array.from({ length: FLOORS + 1 }, (_, i) => run.cafeMealOn(17 + i))).toEqual(walked.slice(1));
        });

        it('and a park and a resume after the landing keep that', async () => {
            await run.takeCafeMeal(1);
            const next = [run.cafeMealOn(2), run.cafeMealOn(3), run.cafeMealOn(4)];
            run.noteShortcut(1, 17);
            parkAndResume(17);
            expect([17, 18, 19].map(floor => run.cafeMealOn(floor))).toEqual(next);
        });

        it('one already used up stays used up', async () => {
            await run.takeCafeMeal(1);
            const stairs = 1 + FLOORS;
            expect(run.cafeMealOn(stairs)?.floorsLeft).toBe(0);
            run.noteShortcut(stairs, stairs + 16);
            expect(run.cafeMealOn(stairs + 16)?.floorsLeft).toBe(0);
        });

        it('a run with no meal gets none from a shortcut', () => {
            run.noteShortcut(1, 17);
            expect(run.cafeMealOn(17)).toBeNull();
        });
    });

    describe('a guest\'s story credit leaves the skipped floors out', () => {
        const walk = (from: number, to: number) => {
            for (let floor = from; floor <= to; floor++) run.notePresentOnFloor(floor);
        };

        it('a guest who walked every floor there was to walk has all of them', () => {
            walk(1, 14);
            run.noteShortcut(14, 25);
            walk(25, 30);
            expect(run.storyTally(30)).toEqual({ done: 20, total: 20 });
        });

        it('one who missed floors gains nothing by it', () => {
            walk(11, 14);
            run.noteShortcut(14, 25);
            walk(25, 30);
            // Met the run on B11F, as every tally that starts there
            expect(run.storyTally(30)).toEqual({ done: 10, total: 20 });
        });

        it('a run resumed below its shortcut counts from its floor, and leaves out only later ones', () => {
            run.noteShortcut(14, 25);
            parkAndResume(27);
            walk(27, 30);
            expect(run.storyTally(30)).toEqual({ done: 4, total: 4 });
            run.noteShortcut(30, 41);
            walk(41, 42);
            expect(run.storyTally(42)).toEqual({ done: 6, total: 6 });
        });

        it('a member who comes back in the middle counts from the first floor, less the ones nobody walked', () => {
            run.noteShortcut(14, 25);
            const { shortcuts } = run.shortcutRecord();
            run.startRun(DEF, 77);
            run.setJoiningInProgress();
            run.setResume({ floor: 25, belly: 50, inventory: [], shortcuts });
            walk(25, 30);
            expect(run.storyTally(30)).toEqual({ done: 6, total: 20 });
        });

        it('with no shortcut it is as before', () => {
            walk(1, 14);
            expect(run.storyTally(16)).toEqual({ done: 14, total: 16 });
        });
    });
});
