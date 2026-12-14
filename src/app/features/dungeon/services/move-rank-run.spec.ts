import { TestBed } from '@angular/core/testing';
import { DungeonRunService } from './dungeon-run.service';
import { RUN_REST } from '../../../core/services/town-ledger/run-provisions';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { getDungeonByIndex } from '../../../shared/config/dungeon-registry';
import { DOJO_BOUTS } from '../../../shared/config/dojo/dojo.config';
import { normalizeRuleset } from '../../multiplayer/lib/dojo-ruleset';
import { parkedRunResume } from './parked-resume';
import type { PmdRunState } from '../../../core/services/database/database.service';

/**
 * Which runs hold a move rank ledger, and what a resume brings back into it
 * (doc 87 §4, §5): every run of the team's own, a fresh one at each start,
 * the parked run's unbanked points on a resume, and none in a dojo bout or
 * a spar, where no body carries a rank or earns one.
 */
describe('the run\'s move rank ledger (doc 87 §4, §5)', () => {
    let run: DungeonRunService;
    const def = getDungeonByIndex(1)!;
    const raid = { sourceDungeonId: 'tiny-woods', boss: 'Mew', dexNo: 151 };
    const parked = {
        id: def.id, dungeonId: def.id, runSeed: 7, floorNumber: 3, belly: 80, inventory: [],
        status: 'active', updatedAt: '2026-12-13T00:00:00.000Z', moveRankPoints: { tackle: 6 },
    } as PmdRunState;

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                { provide: RUN_REST, useValue: { takeRested: async () => false } },
                { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
            ],
        });
        run = TestBed.inject(DungeonRunService);
    });

    it('is none outside a run', () => {
        expect(run.moveRankLedger()).toBeNull();
    });

    it('an expedition, the Pit, a raid and the tutorial each hold one', () => {
        run.startRun(def);
        expect(run.moveRankLedger()).not.toBeNull();
        run.startPitRun(3);
        expect(run.moveRankLedger()).not.toBeNull();
        expect(run.startRaidRun({ weekKey: '2026-W50', raid } as never, 9)).toBe(true);
        expect(run.moveRankLedger()).not.toBeNull();
        run.startTutorialRun();
        expect(run.moveRankLedger()).not.toBeNull();
    });

    it('a dojo bout and a spar hold none', () => {
        expect(run.startDojoBout(DOJO_BOUTS[0].id)).toBe(true);
        expect(run.moveRankLedger()).toBeNull();
        run.startSparring({ seed: 1, ruleset: normalizeRuleset({ items: 'bag' }), seats: ['a-host', 'b-peer'] });
        expect(run.moveRankLedger()).toBeNull();
    });

    it('each run starts its own: one run\'s unbanked points never reach the next', () => {
        run.startRun(def);
        run.moveRankLedger()!.earn('Tackle');
        expect(run.moveRankLedger()!.unbankedPoints()).toEqual({ tackle: 1 });
        run.endRun();
        run.startRun(def);
        expect(run.moveRankLedger()!.unbankedPoints()).toEqual({});
        expect(run.moveRankLedger()!.loaded).toBe(false);
    });

    it('a resume brings back the points the park had not banked', () => {
        run.startRun(def, parked.runSeed);
        run.setResume(parkedRunResume(parked, parked.floorNumber));
        expect(run.moveRankLedger()!.unbankedPoints()).toEqual({ tackle: 6 });
    });
});
