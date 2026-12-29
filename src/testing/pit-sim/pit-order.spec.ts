import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { PIT_ORDER_DAILY } from '@singularity/pmd-contracts';
import { DungeonRunService } from '../../app/features/dungeon/services/dungeon-run.service';
import { PIT_BOSS_INTERVAL, PIT_SEGMENT_FLOORS, pitFloorDef, pitSegmentDef } from '../../app/shared/config/pit-config';
import { PIT_STRENGTH } from '../../app/shared/lib/pit-order/pit-order';
import type { SpawnEntry } from '../../app/shared/config/dungeon-registry';
import { TODAY, bossFit, dayOrder, wildFit } from './pit-order';

/** The Pit's simulator plays the game's own orders and strengths (doc 106 §8, PD-6). */
const DAY = '2027-03-14';
const RUN = { pitDay: DAY, pitRule: PIT_ORDER_DAILY };

describe("the Pit simulator's order of a day", () => {
    it('is the one a run is laid by, into the second lap', () => {
        const order = dayOrder(DAY);
        for (let floor = 1; floor <= 700; floor++) {
            expect(order(floor).id, `floor ${floor}`).toBe(pitFloorDef(floor, RUN).id);
            expect(TODAY(floor).id, `floor ${floor}`).toBe(pitFloorDef(floor, {}).id);
        }
    });

    it('can be had as first dealt and as shuffled again', () => {
        const lap = (again: boolean) => Array.from({ length: 104 }, (_, i) => dayOrder(DAY, again)(i * PIT_SEGMENT_FLOORS + 1).id);
        expect(lap(true)).not.toEqual(lap(false));
        expect([...lap(true)].sort()).toEqual([...lap(false)].sort());
        expect(() => dayOrder('2027-02-29')(1)).toThrow();
    });

    it('has the strengths from before the last change on its arm `past`, as a run that set out on them', async () => {
        const run = TestBed.inject(DungeonRunService);
        run.startPitRun(7, RUN);
        run.pitAdvanceTo(299);
        const pool = await run.buildEnemyPool(299);
        const entries = pool.map(({ name, weight }) => ({ species: name, weight })) as SpawnEntry[];
        const past = { leveling: 'floor', pitStrength: PIT_STRENGTH - 1, order: dayOrder(DAY) } as const;
        expect(wildFit(past, 299, entries)).toEqual(run.foeStrengthOn(299, pool));
    });

    it("gives its foes the strength a run's have", async () => {
        const run = TestBed.inject(DungeonRunService);
        const daily = { leveling: 'floor', order: dayOrder(DAY) } as const;
        const level = { leveling: 'level', order: TODAY } as const;
        run.startPitRun(7, { ...RUN, pitStrength: PIT_STRENGTH });
        for (let floor = 3; floor <= 300; floor += 7) {
            run.pitAdvanceTo(floor);
            const pool = await run.buildEnemyPool(floor);
            const entries = pool.map(({ name, weight }) => ({ species: name, weight })) as SpawnEntry[];
            expect(wildFit(daily, floor, entries), `floor ${floor}`).toEqual(run.foeStrengthOn(floor, pool));
            expect(wildFit(level, floor, entries)).toEqual({ stats: 1, exp: 1 });
        }
        for (let floor = PIT_BOSS_INTERVAL; floor <= 300; floor += PIT_BOSS_INTERVAL) {
            run.pitAdvanceTo(floor);
            expect(bossFit(daily, daily.order(floor), floor), `floor ${floor}`).toEqual(run.guardianStrength());
            expect(bossFit(level, pitSegmentDef(floor), floor)).toEqual({ stats: 1, exp: 1 });
        }
    });
});
