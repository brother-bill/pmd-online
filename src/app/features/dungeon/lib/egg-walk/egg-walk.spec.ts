import { describe, expect, it, vi, type Mock } from 'vitest';
import type { CarriedEgg, EggBag, EggWalk as CarriedEggWalk } from '../../../../core/services/town-ledger/carried-egg';
import { EggWalk, eggWalkBag, type EggWalkHost } from './egg-walk';

/** A carried Egg over one in-memory record, as `EggService` answers for it. */
function fakeEgg(start: CarriedEggWalk | null) {
    let record = start ? { ...start } : null;
    const carried: {
        walking: Mock<CarriedEgg['walking']>;
        addSteps: Mock<CarriedEgg['addSteps']>;
    } = {
        walking: vi.fn(async () => (record ? { ...record } : null)),
        addSteps: vi.fn(async (id: string, steps: number) => {
            if (!record || record.id !== id) return null;
            record = { ...record, steps: Math.min(record.goal, record.steps + steps) };
            return record.steps;
        }),
    };
    return {
        carried,
        steps: () => record?.steps ?? null,
        drop: () => {
            record = null;
        },
    };
}

function host(carrying: EggBag | null = 'run'): EggWalkHost & {
    moved: Mock<() => void>;
    failed: Mock<(error: unknown) => void>;
    carry: (bag: EggBag | null) => void;
} {
    let bag = carrying;
    return {
        carrying: () => bag,
        moved: vi.fn(),
        failed: vi.fn(),
        carry: value => {
            bag = value;
        },
    };
}

const EGG = { id: 'mission:m1:egg', steps: 0, goal: 250 };

describe('EggWalk (doc 91 §2.2)', () => {
    it('counts each step with the Egg in the bag and writes them on flush', async () => {
        const egg = fakeEgg(EGG);
        const walk = new EggWalk(egg.carried, host());
        for (let i = 0; i < 12; i++) walk.step();
        expect(egg.carried.addSteps).not.toHaveBeenCalled();
        await walk.flush();
        expect(egg.carried.addSteps).toHaveBeenCalledExactlyOnceWith(EGG.id, 12);
        expect(egg.steps()).toBe(12);
        expect(walk.unwritten).toBe(0);
    });

    it('counts nothing while the bag does not hold the Egg, and never asks for it', async () => {
        const egg = fakeEgg(EGG);
        const run = host(null);
        const walk = new EggWalk(egg.carried, run);
        walk.step();
        walk.step();
        await walk.flush();
        expect(egg.carried.walking).not.toHaveBeenCalled();
        expect(egg.carried.addSteps).not.toHaveBeenCalled();
        // Picked back up: steps count again.
        run.carry('run');
        walk.step();
        await walk.flush();
        expect(egg.steps()).toBe(1);
    });

    it('asks for the Egg once, and keeps the steps taken while the answer is on its way', async () => {
        const egg = fakeEgg(EGG);
        const walk = new EggWalk(egg.carried, host());
        walk.step();
        walk.step();
        walk.step();
        await walk.flush();
        expect(egg.carried.walking).toHaveBeenCalledExactlyOnceWith('run');
        expect(egg.steps()).toBe(3);
    });

    it('a flush with nothing counted writes nothing', async () => {
        const egg = fakeEgg(EGG);
        const walk = new EggWalk(egg.carried, host());
        await walk.flush();
        await walk.flush();
        expect(egg.carried.addSteps).not.toHaveBeenCalled();
    });

    it('says the Egg moved once, on the step that reaches the goal', async () => {
        const egg = fakeEgg({ ...EGG, steps: 247 });
        const run = host();
        const walk = new EggWalk(egg.carried, run);
        walk.step();
        await walk.flush();
        expect(run.moved).not.toHaveBeenCalled();
        walk.step();
        expect(run.moved).not.toHaveBeenCalled();
        walk.step();
        expect(run.moved).toHaveBeenCalledTimes(1);
        walk.step();
        walk.step();
        await walk.flush();
        expect(run.moved).toHaveBeenCalledTimes(1);
        // The count stops at its goal: the steps past it were not counted.
        expect(egg.steps()).toBe(250);
        expect(egg.carried.addSteps).toHaveBeenLastCalledWith(EGG.id, 2);
    });

    it('says the Egg moved when the answer lands after the step that reached the goal', async () => {
        const egg = fakeEgg({ ...EGG, steps: 249 });
        const run = host();
        const walk = new EggWalk(egg.carried, run);
        walk.step();
        expect(run.moved).not.toHaveBeenCalled();
        await walk.flush();
        expect(run.moved).toHaveBeenCalledTimes(1);
    });

    it('says nothing for an Egg that had walked enough before the run began', async () => {
        const egg = fakeEgg({ ...EGG, steps: 250 });
        const run = host();
        const walk = new EggWalk(egg.carried, run);
        walk.step();
        walk.step();
        await walk.flush();
        expect(run.moved).not.toHaveBeenCalled();
        expect(egg.carried.addSteps).not.toHaveBeenCalled();
    });

    it('ends the walk when no Egg is waiting', async () => {
        const egg = fakeEgg(null);
        const walk = new EggWalk(egg.carried, host());
        walk.step();
        await walk.flush();
        walk.step();
        await walk.flush();
        expect(egg.carried.walking).toHaveBeenCalledTimes(1);
        expect(egg.carried.addSteps).not.toHaveBeenCalled();
    });

    it('ends the walk when the record no longer has the Egg waiting in the bag', async () => {
        const egg = fakeEgg(EGG);
        const walk = new EggWalk(egg.carried, host());
        walk.step();
        await walk.flush();
        egg.drop();
        walk.step();
        await walk.flush();
        walk.step();
        await walk.flush();
        expect(egg.carried.addSteps).toHaveBeenCalledTimes(2);
        expect(walk.unwritten).toBe(0);
    });

    it('keeps the steps of a failed write for the next flush, and reports it', async () => {
        const egg = fakeEgg(EGG);
        const run = host();
        const walk = new EggWalk(egg.carried, run);
        egg.carried.addSteps.mockRejectedValueOnce(new Error('disk'));
        walk.step();
        walk.step();
        await walk.flush();
        expect(run.failed).toHaveBeenCalledTimes(1);
        expect(walk.unwritten).toBe(2);
        walk.step();
        await walk.flush();
        expect(egg.steps()).toBe(3);
    });

    it('writes every step once when flushes overlap', async () => {
        const egg = fakeEgg(EGG);
        const walk = new EggWalk(egg.carried, host());
        walk.step();
        await walk.flush();
        walk.step();
        const first = walk.flush();
        walk.step();
        walk.step();
        const second = walk.flush();
        await Promise.all([first, second]);
        const written = egg.carried.addSteps.mock.calls.reduce((sum, call) => sum + (call[1] as number), 0);
        expect(written).toBe(4);
        expect(egg.steps()).toBe(4);
        expect(walk.unwritten).toBe(0);
    });
});

describe('eggWalkBag (doc 91 §2.2, doc 87 §10.2 and §10.6)', () => {
    const run = { seeded: null, rewarded: false, eggInRunBag: false };

    it('walks the run bag\'s Egg in a run that took the bag along, and none without one', () => {
        expect(eggWalkBag({ ...run, eggInRunBag: true })).toBe('run');
        expect(eggWalkBag(run)).toBeNull();
    });

    it('walks the town bag\'s Egg in the daily and in the week\'s rewarded attempt', () => {
        expect(eggWalkBag({ ...run, seeded: 'daily' })).toBe('town');
        expect(eggWalkBag({ ...run, seeded: 'weekly', rewarded: true })).toBe('town');
    });

    it('walks nothing in a practice weekly', () => {
        expect(eggWalkBag({ ...run, seeded: 'weekly' })).toBeNull();
    });
});
