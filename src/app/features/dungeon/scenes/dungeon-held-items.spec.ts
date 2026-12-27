import { describe, expect, it, vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { ALLY, EMPTY, LEADER, PARTNER, dungeonRun, holding, useHeldItemsStage, type HeldItemsRun as Run } from '../../../../testing/held-items-stage';

/**
 * Held items in an ordinary dungeon, whose bodies are the roster's own
 * members: a give, a take or a Pickup writes the member's slot as it happens,
 * and the parked bag is the one the run was last saved with. A reload goes
 * back to that bag, so the slots go back with it, as in the Pit
 * (`parked-hands.ts`, `pit-rest-held-items.spec.ts`).
 */
useHeldItemsStage();

describe('a reload without Save & leave goes back to the parked bag, and the roster with it', () => {
    const CASES = [
        ['given', {}, { zinc_band: 1 }, (run: Run) => run.give('zinc_band', ALLY)],
        ['given to the leader', {}, { zinc_band: 1 }, (run: Run) => run.give('zinc_band', 'player')],
        ['taken', { [ALLY]: 'zinc_band' }, {}, (run: Run) => run.take(ALLY)],
        ['taken from the leader', { [LEADER]: 'zinc_band' }, {}, (run: Run) => run.take('player')],
        ['swapped', { [ALLY]: 'zinc_band' }, { power_band: 1 }, (run: Run) => run.give('power_band', ALLY)],
        ['found and given', {}, {}, (run: Run) => { run.find('zinc_band'); run.give('zinc_band', ALLY); }],
        ['found by Pickup', {}, {}, (run: Run) => run.pickup('zinc_band')],
        ['given to one that then fainted', {}, { zinc_band: 1 }, (run: Run) => { run.give('zinc_band', ALLY); run.faint(ALLY); }],
        ['passed from one to another', { [ALLY]: 'zinc_band' }, {}, (run: Run) => { run.take(ALLY); run.give('zinc_band', PARTNER); }],
    ] as const;

    it.each(CASES)('%s on the floor', async (_what, hands, bag, act) => {
        const run = await dungeonRun({ hands, bag });
        act(run);
        expect(await run.reloadAndResume()).toEqual({ hands: holding(hands), atHome: holding(hands), bag });
        expect(await run.everything()).toEqual({ hands: holding(hands), run: bag, home: {}, storage: {} });
    });

    it.each(CASES)('%s, then the run is given up in town', async (_what, hands, bag, act) => {
        const run = await dungeonRun({ hands, bag });
        act(run);
        await run.arriveInTown();
        await run.save.returnParkedItems(run.parkedRun(), 'storage');
        await run.fake.service.clearRunState(run.parkedRun().dungeonId);
        expect(await run.home()).toEqual({ roster: holding(hands), bag: {}, storage: bag });
    });

    it('then taken in town: one copy, in the town bag', async () => {
        const run = await dungeonRun({ bag: { power_band: 1 }, hands: { [ALLY]: 'zinc_band' } });
        run.give('power_band', ALLY);
        await run.arriveInTown();
        await run.town.take(ALLY);
        // Town's from now on, however often it is entered
        await run.arriveInTown();
        expect(await run.roster(ALLY)).toBeNull();
        expect(run.parkedRun().inventory.map(stack => stack.itemKey)).toEqual(['power_band']);
        expect((await run.save.getBag()).map(stack => stack.itemId)).toEqual(['zinc_band']);
    });

    it('reloaded again in the resumed run', async () => {
        const run = await dungeonRun({ hands: { [ALLY]: 'zinc_band' }, bag: { power_band: 1 } });
        run.give('power_band', ALLY);
        await run.reloadAndResume();
        run.take(ALLY);
        await run.reloadAndResume();
        expect(await run.everything()).toEqual({ hands: holding({ [ALLY]: 'zinc_band' }), run: { power_band: 1 }, home: {}, storage: {} });
    });

    it('a run parked by a build from before the mark leaves the slots as they are', async () => {
        const run = await dungeonRun({ bag: { zinc_band: 1 } });
        const old = run.fake.collections.pmdRunState.rows[0] as unknown as { party: object[] };
        old.party = old.party.map(({ heldItem: _held, handLive: _live, ...vitals }: { heldItem?: string; handLive?: boolean }) => vitals);
        await run.save.updateRosterEntry(ALLY, { heldItem: 'power_band' });
        await run.arriveInTown();
        expect(await run.roster(ALLY)).toBe('power_band');
    });

    it('one released in town after the reload takes with it what it held as the run was parked', async () => {
        const run = await dungeonRun({ hands: { [ALLY]: 'zinc_band' }, bag: { power_band: 1 } });
        run.give('power_band', ALLY);
        const { hands, bag } = await run.reloadAndResume(() => run.save.releaseFromRoster([ALLY]));
        expect({ hands, bag }).toEqual({ hands: { [LEADER]: null, [PARTNER]: null }, bag: { power_band: 1 } });
        expect((await run.save.getStorage()).map(stack => [stack.itemId, stack.qty])).toEqual([['zinc_band', 1]]);
    });

    it('one that joined on this floor goes back to what it joined with', async () => {
        const run = await dungeonRun({ bag: { zinc_band: 1 } });
        const id = await run.recruit('Pidgey');
        run.give('zinc_band', id);
        expect(await run.roster(id)).toBe('zinc_band');
        await run.arriveInTown();
        expect(await run.roster(id)).toBeNull();
        expect(run.parkedRun().inventory).toEqual([{ itemKey: 'zinc_band', count: 1, sticky: false }]);
    });
});

describe('what left the floor by its own way stays where it went', () => {
    it.each([
        ['given out of the bag', {}, { zinc_band: 1 }, (run: Run) => run.give('zinc_band', ALLY), { [ALLY]: 'zinc_band' }, {}],
        ['taken into the bag', { [ALLY]: 'zinc_band' }, {}, (run: Run) => run.take(ALLY), {}, { zinc_band: 1 }],
        ['found here and given', {}, {}, (run: Run) => { run.find('zinc_band'); run.give('zinc_band', ALLY); }, {}, {}],
    ] as const)('Save & leave: %s', async (_what, hands, bag, act, held, kept) => {
        const run = await dungeonRun({ hands, bag });
        act(run);
        expect(await run.leaveAndResume()).toEqual({ hands: holding(held), atHome: holding(held), bag: kept });
    });

    it('a held item changed in town after Save & leave is what the member holds when the run resumes', async () => {
        const run = await dungeonRun({ hands: { [ALLY]: 'zinc_band' } });
        await run.save.addToBag('power_band', 1);
        await run.leaveAndResume(async () => {
            await run.town.give(ALLY, 'power_band');
            await run.arriveInTown();
        });
        // The town bag comes along, the swapped item in it
        expect(run.held()).toEqual(holding({ [ALLY]: 'power_band' }));
        expect((await run.save.getBag()).map(stack => stack.itemId)).toEqual(['zinc_band']);
    });

    it('carried down the stairs, then a reload on the next floor', async () => {
        const run = await dungeonRun({ bag: { zinc_band: 1 } });
        run.give('zinc_band', ALLY);
        await run.arrive();
        const hands = holding({ [ALLY]: 'zinc_band' });
        expect(await run.reloadAndResume()).toEqual({ hands, atHome: hands, bag: {} });
    });

    it('the run ended: the team keeps what it ended with', async () => {
        const run = await dungeonRun({ bag: { zinc_band: 1, power_band: 1 } });
        run.give('zinc_band', ALLY);
        await run.endRun('escape');
        await run.arriveInTown();
        expect(await run.home()).toEqual({ roster: { ...EMPTY, [ALLY]: 'zinc_band' }, bag: { power_band: 1 }, storage: {} });
    });
});
