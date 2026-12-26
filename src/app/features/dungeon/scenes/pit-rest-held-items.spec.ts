import { describe, expect, it, vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { ALLY, EMPTY, LEADER, PARTNER, holding, pit, useHeldItemsStage, type HeldItemsRun as Pit } from '../../../../testing/held-items-stage';

/**
 * Save & leave in the Pit, and the items in the team's hands. A Pit body is a
 * copy, but its held item is real: Give, Take and Pickup write the roster
 * member's slot as they happen, so the parked copy and the roster member have
 * to name the same item when the run is left. What was gained on the floor
 * stays behind (`floor-gains.ts`), out of both.
 *
 * And back again: Chansey gives, takes and swaps on the roster member while
 * the run is parked, and a reload leaves a roster ahead of the parked bag.
 * Whichever way the run is left, every item is in one place when it resumes.
 */

useHeldItemsStage();

describe('an item gained on the floor stays behind, out of the copy and the roster', () => {
    it.each([['an ally', ALLY, ALLY], ['the leader', 'player', LEADER]])('found and given to %s', async (_who, target, id) => {
        const run = await pit();
        run.find('zinc_band');
        run.give('zinc_band', target);
        expect(run.held()[id]).toBe('zinc_band');
        expect(await run.roster(id)).toBe('zinc_band');
        expect(await run.leaveAndResume()).toEqual({ hands: EMPTY, atHome: EMPTY, bag: {} });
    });

    it('found by an ally\'s Pickup', async () => {
        const run = await pit();
        run.pickup('zinc_band');
        expect(run.held()[ALLY]).toBe('zinc_band');
        expect(await run.leaveAndResume()).toEqual({ hands: EMPTY, atHome: EMPTY, bag: {} });
    });

    it('one given off a stack that was all found here', async () => {
        const run = await pit();
        run.find('iron_thorn', 5);
        run.give('iron_thorn', ALLY);
        expect(await run.leaveAndResume()).toEqual({ hands: EMPTY, atHome: EMPTY, bag: {} });
    });
});

describe('what the team arrived with is kept, once, where it was last seen', () => {
    it('given out of the bag', async () => {
        const run = await pit({ bag: { zinc_band: 1 } });
        run.give('zinc_band', ALLY);
        const hands = holding({ [ALLY]: 'zinc_band' });
        expect(await run.leaveAndResume()).toEqual({ hands, atHome: hands, bag: {} });
    });

    it('taken into the bag', async () => {
        const run = await pit({ hands: { [ALLY]: 'zinc_band' } });
        run.take(ALLY);
        expect(await run.leaveAndResume()).toEqual({ hands: EMPTY, atHome: EMPTY, bag: { zinc_band: 1 } });
    });

    it('swapped off the ally for a find: the old item is in the bag, the find is gone', async () => {
        const run = await pit({ hands: { [ALLY]: 'power_band' } });
        run.find('zinc_band');
        run.give('zinc_band', ALLY);
        expect(await run.leaveAndResume()).toEqual({ hands: EMPTY, atHome: EMPTY, bag: { power_band: 1 } });
    });

    it('one of a stack, given while more of its kind were found', async () => {
        const run = await pit({ bag: { iron_thorn: 3 } });
        run.find('iron_thorn', 2);
        run.give('iron_thorn', ALLY);
        const hands = holding({ [ALLY]: 'iron_thorn' });
        expect(await run.leaveAndResume()).toEqual({ hands, atHome: hands, bag: { iron_thorn: 2 } });
    });

    it('a find carried down the stairs, then left from the next floor', async () => {
        const run = await pit();
        run.pickup('zinc_band');
        await run.arrive();
        const hands = holding({ [ALLY]: 'zinc_band' });
        expect(await run.leaveAndResume()).toEqual({ hands, atHome: hands, bag: {} });
    });

    it('an item held from the start and never touched', async () => {
        const hands = holding({ [LEADER]: 'power_band', [ALLY]: 'zinc_band' });
        const run = await pit({ hands });
        expect(await run.leaveAndResume()).toEqual({ hands, atHome: hands, bag: {} });
    });
});

describe('a held item changed in town while the run is parked', () => {
    it('taken: it is in the town bag, and the resumed copy\'s hand is empty', async () => {
        const run = await pit({ hands: { [ALLY]: 'zinc_band' }, bag: { power_band: 1 } });
        await run.leaveAndResume(() => run.town.take(ALLY));
        expect(await run.everything()).toEqual({ hands: EMPTY, run: { power_band: 1 }, home: { zinc_band: 1 }, storage: {} });

        run.give('power_band', ALLY);
        expect(await run.everything()).toEqual({
            hands: holding({ [ALLY]: 'power_band' }), run: {}, home: { zinc_band: 1 }, storage: {},
        });
        run.take(ALLY);
        expect(await run.everything()).toEqual({ hands: EMPTY, run: { power_band: 1 }, home: { zinc_band: 1 }, storage: {} });
    });

    it('given: the copy holds it, and a Take puts that one in the run\'s bag', async () => {
        const run = await pit({ bag: { power_band: 1 } });
        await run.save.addToBag('zinc_band', 1);
        await run.leaveAndResume(() => run.town.give(ALLY, 'zinc_band'));
        expect(await run.everything()).toEqual({ hands: holding({ [ALLY]: 'zinc_band' }), run: { power_band: 1 }, home: {}, storage: {} });

        run.take(ALLY);
        expect(await run.everything()).toEqual({ hands: EMPTY, run: { power_band: 1, zinc_band: 1 }, home: {}, storage: {} });
        run.give('power_band', ALLY);
        expect(await run.everything()).toEqual({ hands: holding({ [ALLY]: 'power_band' }), run: { zinc_band: 1 }, home: {}, storage: {} });
    });

    it('swapped: the copy holds the new one, and a Give swaps that one out', async () => {
        const run = await pit({ hands: { [ALLY]: 'zinc_band' }, bag: { iron_thorn: 1 } });
        await run.save.addToBag('power_band', 1);
        await run.leaveAndResume(() => run.town.give(ALLY, 'power_band'));
        expect(await run.everything()).toEqual({
            hands: holding({ [ALLY]: 'power_band' }), run: { iron_thorn: 1 }, home: { zinc_band: 1 }, storage: {},
        });

        run.give('iron_thorn', ALLY);
        expect(await run.everything()).toEqual({
            hands: holding({ [ALLY]: 'iron_thorn' }), run: { power_band: 1 }, home: { zinc_band: 1 }, storage: {},
        });
        run.take(ALLY);
        expect(await run.everything()).toEqual({ hands: EMPTY, run: { iron_thorn: 1, power_band: 1 }, home: { zinc_band: 1 }, storage: {} });
    });

    it('on the leader', async () => {
        const run = await pit({ hands: { [LEADER]: 'zinc_band' } });
        await run.save.addToBag('power_band', 1);
        await run.leaveAndResume(() => run.town.give(LEADER, 'power_band'));
        expect(await run.everything()).toEqual({ hands: holding({ [LEADER]: 'power_band' }), run: {}, home: { zinc_band: 1 }, storage: {} });
    });

    it('left and changed a second time', async () => {
        const run = await pit({ hands: { [ALLY]: 'zinc_band' } });
        await run.leaveAndResume(() => run.town.take(ALLY));
        await run.leaveAndResume(() => run.town.give(PARTNER, 'zinc_band'));
        expect(await run.everything()).toEqual({ hands: holding({ [PARTNER]: 'zinc_band' }), run: {}, home: {}, storage: {} });
    });

    it('released: its item went to storage, and the copy that plays on holds none', async () => {
        const run = await pit({ hands: { [ALLY]: 'zinc_band' } });
        const { hands } = await run.leaveAndResume(() => run.save.releaseFromRoster([ALLY]));
        expect(hands).toEqual(EMPTY);
        expect((await run.save.getStorage()).map(stack => [stack.itemId, stack.qty])).toEqual([['zinc_band', 1]]);
    });

    it('what a released member\'s copy was given in the run is still in its hand at the next resume', async () => {
        const run = await pit({ bag: { power_band: 1 } });
        await run.leaveAndResume(() => run.save.releaseFromRoster([ALLY]));
        run.give('power_band', ALLY);
        const { hands, bag } = await run.leaveAndResume();
        expect({ hands, bag }).toEqual({ hands: holding({ [ALLY]: 'power_band' }), bag: {} });
    });
});

describe('a reload without Save & leave goes back to the parked bag, and the roster with it', () => {
    it.each([
        ['given', {}, { zinc_band: 1 }, (run: Pit) => run.give('zinc_band', ALLY)],
        ['taken', { [ALLY]: 'zinc_band' }, {}, (run: Pit) => run.take(ALLY)],
        ['swapped', { [ALLY]: 'zinc_band' }, { power_band: 1 }, (run: Pit) => run.give('power_band', ALLY)],
        ['found and given', {}, {}, (run: Pit) => { run.find('zinc_band'); run.give('zinc_band', ALLY); }],
        ['found by Pickup', {}, {}, (run: Pit) => run.pickup('zinc_band')],
    ] as const)('%s on the floor', async (_what, hands, bag, act) => {
        const run = await pit({ hands, bag });
        act(run);
        const back = await run.reloadAndResume();
        expect(back).toEqual({ hands: holding(hands), atHome: holding(hands), bag });
        expect(await run.everything()).toEqual({ hands: holding(hands), run: bag, home: {}, storage: {} });
    });

    it('then taken in town: one copy, in the town bag', async () => {
        const run = await pit({ bag: { power_band: 1 }, hands: { [ALLY]: 'zinc_band' } });
        run.give('power_band', ALLY);
        await run.reloadAndResume(() => run.town.take(ALLY));
        expect(await run.everything()).toEqual({ hands: EMPTY, run: { power_band: 1 }, home: { zinc_band: 1 }, storage: {} });
        run.give('power_band', ALLY);
        run.take(ALLY);
        expect(await run.everything()).toEqual({ hands: EMPTY, run: { power_band: 1 }, home: { zinc_band: 1 }, storage: {} });
    });

    it('then given in town, and town entered again before the resume', async () => {
        const run = await pit({ bag: { zinc_band: 1 } });
        await run.save.addToBag('power_band', 1);
        run.give('zinc_band', ALLY);
        await run.reloadAndResume(async () => {
            await run.town.give(ALLY, 'power_band');
            await run.arriveInTown();
        });
        expect(await run.everything()).toEqual({ hands: holding({ [ALLY]: 'power_band' }), run: { zinc_band: 1 }, home: {}, storage: {} });
    });

    it('reloaded again in the resumed run', async () => {
        const run = await pit({ hands: { [ALLY]: 'zinc_band' }, bag: { power_band: 1 } });
        await run.leaveAndResume(() => run.town.take(ALLY));
        run.give('power_band', ALLY);
        await run.reloadAndResume();
        expect(await run.everything()).toEqual({ hands: EMPTY, run: { power_band: 1 }, home: { zinc_band: 1 }, storage: {} });
    });
});

describe('a member released while the run was paused: its copy\'s item reaches storage when the run ends', () => {
    /** Out of the slot again, by one of the ways a run ends. */
    const ENDINGS: readonly [string, (run: Pit) => Promise<void>][] = [
        ['the goal', run => run.endRun('clear')],
        ['walking out', run => run.endRun('escape')],
        ['a defeat', run => run.endRun('defeat')],
        ['giving up from town', run => run.giveUp()],
    ];
    const roster = { [LEADER]: null, [PARTNER]: null };
    const releaseAlly = (run: Pit) => run.leaveAndResume(() => run.save.releaseFromRoster([ALLY]));

    it.each(ENDINGS)('given in the resumed run, then %s', async (_ending, end) => {
        const run = await pit({ bag: { power_band: 1 } });
        await releaseAlly(run);
        run.give('power_band', ALLY);
        await end(run);
        expect(await run.home()).toEqual({ roster, bag: {}, storage: { power_band: 1 } });
    });

    it.each(ENDINGS)('beside the one it was released with, then %s', async (_ending, end) => {
        const run = await pit({ hands: { [ALLY]: 'power_band' }, bag: { power_band: 1 } });
        await releaseAlly(run);
        run.give('power_band', ALLY);
        await end(run);
        expect(await run.home()).toEqual({ roster, bag: {}, storage: { power_band: 2 } });
    });

    it.each(ENDINGS)('its copy fainted holding it, then %s', async (_ending, end) => {
        const run = await pit({ bag: { power_band: 1 } });
        await releaseAlly(run);
        run.give('power_band', ALLY);
        run.faint(ALLY);
        await end(run);
        expect(await run.home()).toEqual({ roster, bag: {}, storage: { power_band: 1 } });
    });

    it('fainted on an earlier floor, left, and resumed twice before the end', async () => {
        const run = await pit({ bag: { power_band: 1 } });
        await releaseAlly(run);
        run.give('power_band', ALLY);
        run.faint(ALLY);
        await run.arrive();
        expect((await run.leaveAndResume()).hands).toEqual(roster);
        expect((await run.leaveAndResume()).hands).toEqual(roster);
        await run.endRun('escape');
        expect(await run.home()).toEqual({ roster, bag: {}, storage: { power_band: 1 } });
    });

    it('taken back before the end: it comes home with the bag', async () => {
        const run = await pit({ bag: { power_band: 1 } });
        await releaseAlly(run);
        run.give('power_band', ALLY);
        run.take(ALLY);
        await run.endRun('escape');
        expect(await run.home()).toEqual({ roster, bag: { power_band: 1 }, storage: {} });
    });

    it('a reload in the resumed run puts it back in the bag, and nowhere else', async () => {
        const run = await pit({ bag: { power_band: 1 } });
        await releaseAlly(run);
        run.give('power_band', ALLY);
        expect(await run.reloadAndResume()).toMatchObject({ hands: EMPTY, bag: { power_band: 1 } });
        await run.endRun('escape');
        expect(await run.home()).toEqual({ roster, bag: { power_band: 1 }, storage: {} });
    });

    it('the item of a member still on the roster stays in its slot', async () => {
        const run = await pit({ hands: { [PARTNER]: 'zinc_band' }, bag: { power_band: 1 } });
        await releaseAlly(run);
        run.give('power_band', ALLY);
        await run.endRun('defeat');
        expect(await run.home()).toEqual({ roster: { ...roster, [PARTNER]: 'zinc_band' }, bag: {}, storage: { power_band: 1 } });
    });

    it('back on the roster under its own id, it and its copy each keep what they hold', async () => {
        const run = await pit({ bag: { power_band: 1, zinc_band: 1 } });
        const [{ id: _id, ...ally }] = (await run.save.getRoster()).filter(entry => entry.id === ALLY);
        await releaseAlly(run);
        run.give('power_band', ALLY);
        await run.leaveAndResume(async () => {
            await run.save.addToRoster(ally.species, 40, { id: ALLY, origin: 'wild' });
            await run.save.updateRosterEntry(ALLY, { heldItem: 'iron_thorn' });
            await run.arriveInTown();
        });
        expect(run.held()[ALLY]).toBe('power_band');
        run.give('zinc_band', ALLY);
        expect(await run.roster(ALLY)).toBe('iron_thorn');
        await run.endRun('escape');
        expect(await run.home()).toEqual({
            roster: { ...roster, [ALLY]: 'iron_thorn' }, bag: { power_band: 1 }, storage: { zinc_band: 1 },
        });
    });
});
