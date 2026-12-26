import { describe, expect, it, vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { ALLY, LEADER, PARTNER, dungeonRun, pit, useHeldItemsStage, type HeldItemsRun as Run } from '../../../../testing/held-items-stage';

/**
 * The Guild Register's receipt for a roster member can land while a run is in
 * play: the hub asks for it without waiting (`syncPending`), and the player
 * may have set out by then. The member's roster id changes under the run
 * (`SaveService.adoptRegisteredId`), and everything the run writes for it from
 * then on has to reach the entry under its new id, and the saved run has to
 * name it.
 */
useHeldItemsStage();

const SERVER = '11111111-1111-4111-8111-111111111111';
const GROWN = { level: 42, xp: 74_088, moves: ['Thunderbolt', 'Quick Attack'] };
const members = (run: Run) => (run.parkedRun().pitParty ?? run.parkedRun().party ?? []).map(member => member.rosterId);
const BODIES = [['the leader', LEADER, 'player'], ['an ally', ALLY, ALLY]] as const;

describe.each(BODIES)('%s gets its register id mid-run', (_who, id, body) => {
    it('a give, a take, a level-up, a reload and the end of the run all reach the renamed entry', async () => {
        const run = await dungeonRun({ hands: { [id]: 'zinc_band' }, bag: { power_band: 1 } });
        await run.register(id, SERVER);
        expect(members(run)).toContain(SERVER);
        expect(members(run)).not.toContain(id);

        run.take(body);
        await vi.waitFor(async () => expect(await run.roster(SERVER)).toBeNull());
        run.give('power_band', body);
        await vi.waitFor(async () => expect(await run.roster(SERVER)).toBe('power_band'));

        run.grow(body, GROWN);
        await run.arrive();
        await run.bank();
        expect(await run.entry(SERVER)).toMatchObject({ ...GROWN, heldItem: 'power_band', registered: true });
        expect(members(run)).not.toContain(id);

        const { hands, atHome, bag } = await run.reloadAndResume();
        expect(hands[SERVER]).toBe('power_band');
        expect(atHome).toEqual(hands);
        expect(bag).toEqual({ zinc_band: 1 });

        await run.endRun('escape');
        await run.arriveInTown();
        const home = await run.home();
        expect(home.roster[SERVER]).toBe('power_band');
        expect(home.bag).toEqual({ zinc_band: 1 });
        expect(await run.entry(SERVER)).toMatchObject({ level: GROWN.level, xp: GROWN.xp });
        expect(await run.entry(id)).toBeUndefined();
    });

    it('a reload puts its slot back as the run was parked', async () => {
        const run = await dungeonRun({ hands: { [id]: 'zinc_band' }, bag: { power_band: 1 } });
        await run.register(id, SERVER);
        run.give('power_band', body);
        const { hands, atHome, bag } = await run.reloadAndResume();
        expect(hands[SERVER]).toBe('zinc_band');
        expect(atHome).toEqual(hands);
        expect(bag).toEqual({ power_band: 1 });
    });

    it('Save & leave empties its slot of what was found on this floor', async () => {
        const run = await dungeonRun();
        await run.register(id, SERVER);
        run.find('zinc_band');
        run.give('zinc_band', body);
        const { hands, atHome, bag } = await run.leaveAndResume();
        expect(hands[SERVER]).toBeNull();
        expect(atHome).toEqual(hands);
        expect(bag).toEqual({});
    });

    it('in the Pit, whose copies are the row\'s', async () => {
        const run = await pit({ hands: { [id]: 'zinc_band' }, bag: { power_band: 1 } });
        await run.register(id, SERVER);
        expect(members(run)).toContain(SERVER);
        run.give('power_band', body);
        await vi.waitFor(async () => expect(await run.roster(SERVER)).toBe('power_band'));
        const { hands, atHome, bag } = await run.leaveAndResume();
        expect(hands[SERVER]).toBe('power_band');
        expect(atHome).toEqual(hands);
        expect(bag).toEqual({ zinc_band: 1 });
        expect(run.parkedRun().pitParty?.some(member => member.handOwn)).toBe(false);
    });
});

describe('the receipt and the run at the same moment', () => {
    it.each(BODIES)('a give to %s as the id changes is not lost', async (_who, id, body) => {
        for (let ticks = 0; ticks < 24; ticks++) {
            const run = await dungeonRun({ bag: { zinc_band: 1 } });
            const registered = run.register(id, SERVER);
            for (let i = 0; i < ticks; i++) await Promise.resolve();
            run.give('zinc_band', body);
            await registered;
            await vi.waitFor(async () => expect(await run.roster(SERVER), `after ${ticks} ticks`).toBe('zinc_band'));
        }
    });

    it.each(BODIES)('a save of the run as the id of %s changes names the new one', async (_who, id) => {
        for (let ticks = 0; ticks < 24; ticks++) {
            const run = await dungeonRun();
            const registered = run.register(id, SERVER);
            for (let i = 0; i < ticks; i++) await Promise.resolve();
            await Promise.all([registered, run.bank()]);
            expect(members(run).sort(), `after ${ticks} ticks`).toEqual([LEADER, ALLY, PARTNER].map(m => (m === id ? SERVER : m)).sort());
        }
    });
});

it('an ally registered on one floor walks onto the next with what it had', async () => {
    const run = await dungeonRun({ hands: { [ALLY]: 'zinc_band' } });
    await run.register(ALLY, SERVER);
    run.grow(ALLY, GROWN);
    await run.nextFloor();
    expect(run.held()).toEqual({ [LEADER]: null, [SERVER]: 'zinc_band', [PARTNER]: null });
    await run.bank();
    expect(await run.entry(SERVER)).toMatchObject({ ...GROWN, heldItem: 'zinc_band' });
});
