import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { pitLapOrder } from '@singularity/pmd-contracts';

import { BALANCE } from '../../../shared/config/balance.config';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { PIT_SEGMENT_FLOORS, isPitBossFloor, pitFloorDef } from '../../../shared/config/pit-config';
import { DungeonRunService } from './dungeon-run.service';

/**
 * The Pit as it ships: in the order of the day (doc 106) and with its mini
 * bosses (doc 103). Which order a run is on is `pit-order-start.spec.ts`.
 */
const LAP = DUNGEON_REGISTRY.length * PIT_SEGMENT_FLOORS;
/** Every day of the first year, and some far off. */
const DAYS = [
    ...Array.from({ length: 366 }, (_, i) => new Date(Date.UTC(2026, 11, 27 + i)).toISOString().slice(0, 10)),
    '2028-02-29', '2031-07-04', '2040-12-31',
];
const floorsTo = (last: number, holds: (floor: number) => boolean) =>
    Array.from({ length: last }, (_, i) => i + 1).filter(holds);

describe('the Pit as it ships', () => {
    let run: DungeonRunService;
    beforeEach(() => {
        TestBed.configureTestingModule({});
        run = TestBed.inject(DungeonRunService);
    });

    it('goes through all 104 dungeons once in the first 520 floors, five floors each, whatever the day', () => {
        expect(LAP).toBe(520);
        const all = DUNGEON_REGISTRY.map(def => def.id).sort();
        const orders = new Set<string>();
        for (const day of DAYS) {
            const met = pitLapOrder(day, 0)!;
            expect([...met].sort(), day).toEqual(all);
            orders.add(met.join());
        }
        expect(orders.size, 'no two days alike').toBe(DAYS.length);
        // …and that is what the floors wear
        for (const pitDay of [DAYS[0], DAYS[200], DAYS.at(-1)!]) {
            const worn = floorsTo(LAP, () => true).map(floor => pitFloorDef(floor, { pitDay, pitRule: 1 }).id);
            expect(worn, pitDay).toEqual(pitLapOrder(pitDay, 0)!.flatMap(id => Array<string>(PIT_SEGMENT_FLOORS).fill(id)));
        }
    });

    it('has a mini boss on the tens, a trial on every 50th floor, and neither on a rest floor', () => {
        const tens = floorsTo(LAP, floor => floor % 10 === 0 && floor % 50 !== 0);
        for (let seed = 1; seed <= 60; seed++) {
            run.startPitRun(seed, { pitDay: DAYS[seed], pitRule: 1 });
            expect(floorsTo(LAP, floor => run.isMiniBossFloor(floor))).toEqual(tens);
            expect(floorsTo(LAP, floor => run.owesTrial(floor))).toEqual(floorsTo(LAP, floor => floor % 50 === 0));
            const rests = floorsTo(LAP, floor => run.isRestFloor(floor));
            expect(rests.filter(floor => floor <= 100), `seed ${seed}`).toHaveLength(4);
            expect(rests.filter(floor => run.isMiniBossFloor(floor) || isPitBossFloor(floor)), `seed ${seed}`).toEqual([]);
        }
    });

    it('says the next floor is a trial right above one, and no mini boss is one', () => {
        run.startPitRun(7, { pitDay: DAYS[0], pitRule: 1 });
        expect(BALANCE.pitMiniBoss.intervalFloors).toBe(10);
        for (const [floor, trial] of [[9, false], [49, true], [99, true], [109, false]] as const) expect(run.stairsLeadToBoss(floor), `floor ${floor}`).toBe(trial);
    });
});
