import { TestBed } from '@angular/core/testing';
import type { Mock } from 'vitest';
import { DungeonRunService } from './dungeon-run.service';
import { TownRecordsService } from '../../../features/town/services/town-records.service';
import { CrashReportService } from '../crash-report/crash-report.service';
import { getDungeonByIndex } from '../../../shared/config/dungeon-registry';
import { DOJO_BOUTS } from '../../../features/town/config/dojo.config';
import { BALANCE } from '../../../shared/config/balance.config';
import { normalizeRuleset } from '../../../features/multiplayer/lib/dojo-ruleset';

/**
 * Well rested raises the next EXPEDITION's max belly (doc 58 §4.2, item 5).
 *
 * The stamp itself (`recordHomeSleep` marks it, `takeRested` spends it) is
 * `TownRecordsService`'s and is specced there; this is which runs spend it,
 * what bonus a run carries, and that a resume keeps rather than re-takes it.
 */
describe('Well rested on a run (doc 58 §4.2, item 5)', () => {
    let run: DungeonRunService;
    let takeRested: Mock<() => Promise<boolean>>;
    let reported: Mock<(error: unknown) => void>;
    const def = getDungeonByIndex(1)!;
    const raid = { sourceDungeonId: 'tiny-woods', boss: 'Mew', dexNo: 151 };
    const BONUS = BALANCE.home.restedMaxBellyBonus;

    beforeEach(() => {
        takeRested = vi.fn(async () => true);
        reported = vi.fn();
        TestBed.configureTestingModule({
            providers: [
                { provide: TownRecordsService, useValue: { takeRested } },
                { provide: CrashReportService, useValue: { reportRejection: () => reported } },
            ],
        });
        run = TestBed.inject(DungeonRunService);
    });

    it('is a real bonus, so a rested run differs from an unrested one', () => {
        expect(BONUS).toBeGreaterThan(0);
    });

    it('an expedition spends the stamp once and carries the bonus', async () => {
        run.startRun(def);
        expect(takeRested).not.toHaveBeenCalled(); // spent on the first floor, not at the gate
        expect(await run.takeRestedBellyBonus()).toBe(BONUS);
        expect(run.restedBellyBonus()).toBe(BONUS);
        // The second floor asks again and gets the same answer for free
        expect(await run.takeRestedBellyBonus()).toBe(BONUS);
        expect(takeRested).toHaveBeenCalledTimes(1);
    });

    it('a rescue or party run is an expedition too: a seeded startRun spends it', async () => {
        run.startRun(def, 4242);
        expect(await run.takeRestedBellyBonus()).toBe(BONUS);
        expect(takeRested).toHaveBeenCalledTimes(1);
    });

    it('is 0 when the player is not rested', async () => {
        takeRested.mockResolvedValue(false);
        run.startRun(def);
        expect(await run.takeRestedBellyBonus()).toBe(0);
        expect(run.restedBellyBonus()).toBe(0);
    });

    it('is 0, and the run still starts, when the take fails — which is reported', async () => {
        const error = new Error('save closed');
        takeRested.mockRejectedValue(error);
        run.startRun(def);
        expect(await run.takeRestedBellyBonus()).toBe(0);
        expect(reported).toHaveBeenCalledWith(error);
    });

    describe('never in the Pit, a raid, the dojo or a spar — the stamp survives them', () => {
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
        ];
        for (const [name, start] of kinds) {
            it(name, async () => {
                start(run);
                expect(run.isActive()).toBe(true);
                expect(run.capRunKind()).not.toBe('expedition');
                expect(await run.takeRestedBellyBonus()).toBe(0);
                expect(run.restedBellyBonus()).toBe(0);
                expect(takeRested).not.toHaveBeenCalled();
            });
        }
    });

    it('a resume keeps the bonus it was parked with and spends no new stamp', async () => {
        // `launchFrozenRun` / a rejoin of our own run: startRun, then the resume
        run.startRun(def, 77);
        run.setResume({ floor: 3, belly: 64, inventory: [], restedBellyBonus: BONUS });
        expect(await run.takeRestedBellyBonus()).toBe(BONUS);
        expect(run.restedBellyBonus()).toBe(BONUS);
        expect(takeRested).not.toHaveBeenCalled();
    });

    it('a resume of an unrested run (or a pre-v10 save) stays at 0', async () => {
        run.startRun(def, 77);
        run.setResume({ floor: 3, belly: 64, inventory: [] });
        expect(await run.takeRestedBellyBonus()).toBe(0);
        expect(takeRested).not.toHaveBeenCalled();
    });

    it('the next run starts over: endRun drops the bonus', async () => {
        run.startRun(def);
        await run.takeRestedBellyBonus();
        run.endRun();
        expect(run.restedBellyBonus()).toBe(0);
        run.startPitRun();
        expect(run.restedBellyBonus()).toBe(0);
    });

    it('a take that lands after its run ended does not leak into the next one', async () => {
        let answer!: (rested: boolean) => void;
        takeRested.mockReturnValue(new Promise<boolean>(done => (answer = done)));
        run.startRun(def);
        const settling = run.takeRestedBellyBonus();
        run.endRun();
        run.startPitRun();
        answer(true);
        expect(await settling).toBe(0);
        expect(run.restedBellyBonus()).toBe(0);
    });
});
