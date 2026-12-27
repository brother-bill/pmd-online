import { describe, expect, it, vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { dungeonRun, pit, useHeldItemsStage } from '../../../../testing/held-items-stage';

/**
 * Save & leave keeps the wallet with the run (doc 05 section 4's `L..` rows,
 * owner 2026-12-27), through the scene's own `SUSPEND_RUN`: what the player's
 * choice holds, and what no other save of a run does.
 */
useHeldItemsStage();

describe.each([['an ordinary dungeon', dungeonRun], ['the Pit', pit]] as const)('Save & leave in %s', (_where, enter) => {
    /** A team on a floor with 200 on it and 700 in the bank. */
    async function carrying(money = 200) {
        const sentUp: unknown[] = [];
        let poke = (): unknown => undefined;
        const run = await enter({ uploading: () => sentUp.push(poke()) });
        await run.save.updateProfile({ money, bankMoney: 700, storyFlags: {} });
        poke = () => [run.profile().money, run.profile().bankMoney, run.parkedRun().walletAtCollapse ?? 0];
        return { run, sentUp, poke };
    }

    it('L01 keeps the whole wallet with the run and leaves the bank alone, before the upload is built', async () => {
        const { run, sentUp, poke } = await carrying();
        await run.leaveAndResume(async () => { expect(poke()).toEqual([0, 700, 200]); });
        expect(sentUp).toEqual([[0, 700, 200]]);
    });

    it('L06 holds nothing when there is nothing to hold', async () => {
        const { run, poke } = await carrying(0);
        await run.leaveAndResume(async () => {
            expect(poke()).toEqual([0, 700, 0]);
            expect(run.parkedRun().walletAtCollapse).toBeUndefined();
            expect(run.parkedRun().collapseSettlementId).toBeUndefined();
        });
    });

    it('L10 the save at a floor, and a reload or a crash after it, leave the wallet alone', async () => {
        const { run, poke } = await carrying();
        await run.arrive();
        expect(poke()).toEqual([200, 700, 0]);
        await run.reloadAndResume(async () => { await run.save.holdSosWallets(); });
        expect(poke()).toEqual([200, 700, 0]);
        expect(run.profile().storyFlags).toEqual({});
    });
});
