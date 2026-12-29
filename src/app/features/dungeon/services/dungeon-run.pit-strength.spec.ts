import { GENERATOR_VERSION } from '../lib/dungeon-generator/generator-version';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { seededRunFor } from '@singularity/pmd-contracts';
import { usePitOrder } from '../../../../testing/pit-order-switch';
import { DUNGEON_REGISTRY, getDungeonById } from '../../../shared/config/dungeon-registry';
import { PIT_SEGMENT_FLOORS, isPitBossFloor } from '../../../shared/config/pit-config';
import { pitFloorStrength } from '../lib/pit-strength';
import { DungeonRunService } from './dungeon-run.service';

const DAY = { pitDay: '2027-01-04', pitRule: 1 };

/** Which runs' foes are as strong as their floor (doc 106 §2 and §8, PD-3 and PD-4). */
describe("a run's word on how strong its foes are", () => {
    let run: DungeonRunService;
    beforeEach(() => {
        TestBed.configureTestingModule({});
        run = TestBed.inject(DungeonRunService);
    });

    describe.each([false, true])("on a run in the main quest's order, the switch %s", enabled => {
        usePitOrder(enabled);

        it('leaves the foes of every Pit floor as their species make them', async () => {
            run.startPitRun(7);
            const touched: number[] = [];
            for (let floor = 1; floor <= DUNGEON_REGISTRY.length * PIT_SEGMENT_FLOORS; floor++) {
                run.pitAdvanceTo(floor);
                if (run.foeStrengthOn(floor, await run.buildEnemyPool(floor)) || run.guardianStrength()) touched.push(floor);
            }
            expect(touched).toEqual([]);
        });
    });

    describe('on a run in the order of a day, the switch off or on', () => {
        it('brings every Pit floor to its strength, and gives each trial its guardian\'s number', async () => {
            run.startPitRun(7, DAY);
            for (let floor = 1; floor <= 300; floor++) {
                run.pitAdvanceTo(floor);
                const strength = run.foeStrengthOn(floor, await run.buildEnemyPool(floor))!;
                expect(strength.stats, `floor ${floor}`).toBeGreaterThan(0.4);
                expect(strength.stats, `floor ${floor}`).toBeLessThan(2);
                if (isPitBossFloor(floor)) expect(run.guardianStrength(), `floor ${floor}`).toBeDefined();
            }
        });

        it('reads the floor it is asked about and the pool it is given', () => {
            run.startPitRun(7, DAY);
            const pool = [{ id: '0129', name: 'Magikarp' }];
            expect(run.foeStrengthOn(1, pool)!.stats).toBeCloseTo(pitFloorStrength(1).wild / 200);
            expect(run.foeStrengthOn(520, pool)!.stats).toBeCloseTo(pitFloorStrength(520).wild / 200);
        });

        it('changes no other run: not an expedition, a raid or a Daily Descent', async () => {
            run.startRun(getDungeonById('surrounded-sea')!, 7);
            expect([run.foeStrengthOn(3, await run.buildEnemyPool(3)), run.guardianStrength()]).toEqual([undefined, undefined]);
            // After a Pit run, so anything left standing would show
            run.startPitRun(7, DAY);
            run.pitAdvanceTo(50);
            expect(run.guardianStrength()).toBeDefined();
            const day = { ...seededRunFor('2026-12-28')!, generatorVersion: GENERATOR_VERSION };
            expect(run.startSeededRun(day, day.generatorVersion)).toBeNull();
            run.seededAdvanceTo(50);
            expect([run.foeStrengthOn(50, await run.buildEnemyPool(50)), run.guardianStrength()]).toEqual([undefined, undefined]);
        });

        it('ends with the run: nothing of it is left on the next one', () => {
            run.startPitRun(7, DAY);
            expect(run.describeForParty(3)).toMatchObject(DAY);
            run.endRun();
            expect(run.pitOrder()).toEqual({});
            run.startPitRun(8);
            expect(run.pitOrder()).toEqual({});
            for (const field of ['pitDay', 'pitRule']) expect(run.describeForParty(3)).not.toHaveProperty(field);
        });
    });
});
