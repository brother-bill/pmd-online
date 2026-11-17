import { TestBed } from '@angular/core/testing';
import type { Mock } from 'vitest';
import { DungeonRunService } from './dungeon-run.service';
import { RestaurantRecordsService } from '../../restaurant/services/restaurant-records.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { getDungeonByIndex } from '../../../shared/config/dungeon-registry';
import { DOJO_BOUTS } from '../../../shared/config/dojo/dojo.config';
import { BALANCE } from '../../../shared/config/balance.config';
import { normalizeRuleset } from '../../multiplayer/lib/dojo-ruleset';

/**
 * A Zosma café meal on a run (#4189, doc 75 §4.3), beside
 * `well-rested.spec.ts`: Well rested's path exactly. Which runs spend the
 * stamp, the buff's floors counted from the floor it was taken on, a resume
 * keeping the floors it was parked with, and the meal ending with the run.
 *
 * The stamp itself (`eatMeal` writes it, `takeMeal` spends it) is
 * `restaurant-records.ts`'s, pinned in `cafe-meal-balance.spec.ts`.
 */
describe('A café meal on a run (doc 75 §4.3)', () => {
    let run: DungeonRunService;
    let takeMeal: Mock<() => Promise<string | null>>;
    let reported: Mock<(error: unknown) => void>;
    const def = getDungeonByIndex(1)!;
    const raid = { sourceDungeonId: 'tiny-woods', boss: 'Mew', dexNo: 151 };
    const FLOORS = BALANCE.cafeMeal.floors;

    beforeEach(() => {
        takeMeal = vi.fn(async () => 'steak');
        reported = vi.fn();
        TestBed.configureTestingModule({
            providers: [
                { provide: RestaurantRecordsService, useValue: { takeMeal } },
                { provide: CrashReportService, useValue: { reportRejection: () => reported } },
            ],
        });
        run = TestBed.inject(DungeonRunService);
    });

    it('an expedition spends the stamp once, on its first floor, and its buff runs from there', async () => {
        run.startRun(def);
        expect(takeMeal).not.toHaveBeenCalled(); // spent on the first floor, not at the gate
        expect(await run.takeCafeMeal(1)).toEqual({ dish: 'steak', floorsLeft: FLOORS });
        // Each new floor counts one down; asking again spends nothing more
        expect(await run.takeCafeMeal(2)).toEqual({ dish: 'steak', floorsLeft: FLOORS - 1 });
        expect(run.cafeMealOn(3)).toEqual({ dish: 'steak', floorsLeft: FLOORS - 2 });
        expect(run.cafeMealOn(4)).toEqual({ dish: 'steak', floorsLeft: 0 });
        expect(takeMeal).toHaveBeenCalledTimes(1);
    });

    it('rebuilding a floor (a revive, a rejoin) spends no floor', async () => {
        run.startRun(def);
        await run.takeCafeMeal(1);
        expect(run.cafeMealOn(2)).toEqual(run.cafeMealOn(2));
        expect(run.cafeMealOn(2)?.floorsLeft).toBe(FLOORS - 1);
    });

    it('a follower joining deeper counts its floors from where it joined', async () => {
        run.startRun(def, 4242);
        expect(await run.takeCafeMeal(3)).toEqual({ dish: 'steak', floorsLeft: FLOORS });
        expect(run.cafeMealOn(3 + FLOORS)?.floorsLeft).toBe(0);
    });

    it('is no meal when none was eaten, or the take fails (reported, the run still starts)', async () => {
        takeMeal.mockResolvedValue(null);
        run.startRun(def);
        expect(await run.takeCafeMeal(1)).toBeNull();
        run.endRun();
        const error = new Error('save closed');
        takeMeal.mockRejectedValue(error);
        run.startRun(def);
        expect(await run.takeCafeMeal(1)).toBeNull();
        expect(reported).toHaveBeenCalledWith(error);
    });

    describe('never in the Pit, a raid, the dojo or a spar: the stamp waits for an expedition', () => {
        const kinds: [string, (run: DungeonRunService) => void][] = [
            ['the Pit', r => r.startPitRun(7)],
            ['a raid', r => void r.startRaidRun({ weekKey: '2026-W38', raid } as never, 9)],
            ['a dojo bout', r => void r.startDojoBout(DOJO_BOUTS[0].id)],
            [
                'a spar',
                r =>
                    r.startSparring({
                        seed: 123,
                        ruleset: normalizeRuleset({ items: 'bag' }),
                        seats: ['a-host', 'b-peer'],
                    }),
            ],
            ['the tutorial', r => r.startTutorialRun(5)],
        ];
        for (const [name, start] of kinds) {
            it(name, async () => {
                start(run);
                expect(await run.takeCafeMeal(1)).toBeNull();
                expect(takeMeal).not.toHaveBeenCalled();
            });
        }
    });

    it('a resume keeps the floors it was parked with and spends no new stamp', async () => {
        run.startRun(def, 77);
        run.setResume({ floor: 3, belly: 64, inventory: [], cafeMeal: { dish: 'lum_soup', floorsLeft: 1 } });
        expect(await run.takeCafeMeal(3)).toEqual({ dish: 'lum_soup', floorsLeft: 1 });
        expect(run.cafeMealOn(4)).toEqual({ dish: 'lum_soup', floorsLeft: 0 });
        expect(takeMeal).not.toHaveBeenCalled();
    });

    it('a resume with no meal (or a pre-v14 save) has none, and a parked meal is read defensively', async () => {
        run.startRun(def, 77);
        run.setResume({ floor: 3, belly: 64, inventory: [] });
        expect(await run.takeCafeMeal(3)).toBeNull();
        run.startRun(def, 77);
        run.setResume({ floor: 3, belly: 64, inventory: [], cafeMeal: { dish: 'moon_pie', floorsLeft: 2 } });
        expect(await run.takeCafeMeal(3)).toBeNull();
        expect(takeMeal).not.toHaveBeenCalled();
    });

    it('ends on leaving the dungeon, however the run ends', async () => {
        run.startRun(def);
        await run.takeCafeMeal(1);
        run.endRun();
        expect(run.cafeMealOn(1)).toBeNull();
        // …and a new run never inherits it, armed or not
        run.startPitRun();
        expect(run.cafeMealOn(1)).toBeNull();
        run.startRun(def);
        expect(run.cafeMealOn(1)).toBeNull();
    });

    it('a take that lands after its run ended does not leak into the next one', async () => {
        let answer!: (dish: string | null) => void;
        takeMeal.mockReturnValue(new Promise<string | null>(done => (answer = done)));
        run.startRun(def);
        const settling = run.takeCafeMeal(1);
        run.endRun();
        run.startPitRun();
        answer('steak');
        expect(await settling).toBeNull();
        expect(run.cafeMealOn(1)).toBeNull();
    });
});
