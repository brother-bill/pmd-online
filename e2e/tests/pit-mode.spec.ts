import { pitDungeonOn, type PitRunOrder } from '@singularity/pmd-contracts';
import { test, expect } from '../helpers/fixtures';
import { openApp, openGateMap } from '../helpers/boot';

/**
 * The Pit (endless mode, pit-config): entered from the Dungeon Gate once
 * tiny-woods is cleared. Everyone descends as a LEVEL-5 COPY — the run
 * levels normally inside, but real roster progression must be completely
 * untouched afterward (the mode's core guarantee). Segments re-skin to
 * the next dungeon of the day's order (doc 106) every 5 floors. The run itself is saved at
 * every floor like any other (Discord 2026-12-10: a reload on floor 8 took
 * two players' bags and put their copies back to level 5).
 */



test.describe('the pit (endless mode)', () => {
    test('level-5 copies descend, segments cycle, a reload keeps the run, real progression untouched', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();

        // Mark the beat seen BEFORE publishing the clear: the clear can
        // start the cutscene between these two awaited persistence writes.
        // Act 1's Team Alakazam beat must already be seen. `markCleared` is
        // exactly what fires it (`A1-3: after Tiny Woods falls`), and
        // `openDungeonSelect` refuses while `cutsceneActive` — so without this
        // the gate stays shut for the whole walk-and-talk, measured at 39s of
        // it even while a probe presses Enter once a second to advance the
        // lines. Same line, same reason, as `expedition-board.spec.ts`.
        //
        // This spec used to get away with not saying it: until doc 32 §6 H4
        // the square bound Enter→gate in the FIRST line of `onCreate`
        // (`hub-world.scene.ts:572` at f269270), before the map was read, so
        // the first press opened the dialog over a still-black screen and the
        // beat never got to start. The rebased square binds it with the rest
        // of its input in `onDistrictReady` (`hub-world.scene.ts:363`), after
        // staging — which is the honest place for it, and leaves the beat
        // first in the queue. Nothing about the pit was under test there.
        // Both with Phaser's loop asleep (`arrange`), in that order.
        await page.evaluate(() => {
            const api = (window as any).__pmdTestApi;
            return api.arrange(async () => {
                await api.setStoryFlag('team-alakazam-intro');
                await api.markCleared('tiny-woods');
            });
        });
        const before = await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            const leader = (await api.getRoster()).find(
                (r: { partySlot: number }) => r.partySlot === 0,
            );
            await api.updateRosterEntry(leader.id, {
                level: 23,
                xp: 23 ** 3,
                moves: ['Flamethrower', 'Slash', 'Dragon Rage', 'Fire Spin'],
            });
            return (await api.getRoster()).find(
                (r: { partySlot: number }) => r.partySlot === 0,
            );
        });
        expect(before.level).toBe(23);

        // Through the real gate: the square's gate station → its Map view's
        // Pit node, then the Pit's row and Enter!.
        // `openGateMap` waits for the square to be STAGED first (#102's
        // rule — engine state, not a clock: `promptReady` is the last fact
        // `onCreate` publishes before `onDistrictReady` installs the gate's
        // step-in) and then opens the gate the way a step onto it does.
        const map = await openGateMap(page);
        await map.getByRole('button', { name: /pit of \d+ trials/i }).click();
        // The node opens the Pit's row on the Events tab (player feedback
        // 2026-09-24: nothing enters on the press that selected it): the
        // row is selected, and Enter! is the second, explicit press.
        const gate = page.locator('app-set-out-dialog');
        await gate.locator('.place-list button.place[data-kind="pit"]').click();
        await gate.locator('[data-set-out-enter]').click();

        // Floor 1: pit run live, wearing the FIRST dungeon of the day's
        // order (the one the run is saved with), and the player is a level-5 copy — not the level-23 original.
        //
        // `playerPromptReady()` rather than the store's own flags: those go
        // true while the scene is still building the floor, and this spec
        // then drives five floor advances off them (see the loop below).
        await page.waitForFunction(
            () => {
                const api = (window as any).__pmdTestApi;
                return (
                    api.runState().isPit &&
                    api.dungeonState().dungeonActive &&
                    api.dungeonState().player !== null &&
                    api.playerPromptReady()
                );
            },
            { timeout: 60_000 },
        );
        const entry = await page.evaluate(() => {
            const api = (window as any).__pmdTestApi;
            return {
                dungeonId: api.runState().dungeonId,
                level: api.dungeonState().player.stats.level,
                species: api.dungeonState().player.speciesName,
            };
        });
        // The entry save is not awaited by the floor build
        let order: PitRunOrder = {};
        await expect(async () => {
            const saved = await page.evaluate(() => (window as any).__pmdTestApi.getRunState('the-pit'));
            expect(saved?.pitOrder).toMatchObject({ pitRule: 1, pitDay: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) });
            order = saved.pitOrder;
        }).toPass({ timeout: 15_000 });
        expect(entry.dungeonId).toBe(pitDungeonOn(order, 1)); // segment 1 skin
        expect(entry.level).toBe(5);
        expect(entry.species).toBe('Charmander');

        // Descend past the segment boundary: floors 2..6.
        //
        // Each advance waits for the NEXT floor to be LIVE, not merely
        // counted. `advanceFloor()` emits the same FLOOR_ADVANCED the stairs
        // do, and the scene's handler bumps the store's floor number partway
        // through its rebuild — well before it has an engine again. Waiting
        // on the number alone therefore hands the next iteration a scene that
        // is still tearing down, and the second emit re-enters
        // `performFloorAdvance` on top of the first: the store advances twice,
        // the walk-past floor never equals `target`, and a probe that was
        // only ever slow dies at a 60s `waitForFunction` instead. That is how
        // this test failed under `--workers=4` and passed alone; there is no
        // clock in the fix, only the engine saying it has taken the floor up.
        for (let i = 0; i < 5; i++) {
            const target = i + 2;
            await page.evaluate(() => (window as any).__pmdTestApi.advanceFloor());
            await page.waitForFunction(
                (floor: number) => {
                    const api = (window as any).__pmdTestApi;
                    return (
                        api.dungeonState().floorNumber === floor &&
                        api.dungeonState().dungeonActive &&
                        api.playerPromptReady()
                    );
                },
                target,
                { timeout: 60_000 },
            );
        }

        // Floor 6 wears the SECOND dungeon of that order
        const segment2 = await page.evaluate(() => (window as any).__pmdTestApi.runState());
        expect(segment2.isPit).toBe(true);
        expect(segment2.dungeonId).toBe(pitDungeonOn(order, 6));

        // The floor's quicksave is not awaited by the floor build: wait for
        // it to name floor 6 before the reload. (toPass: an async
        // waitForFunction predicate is a truthy Promise at once.)
        await expect(async () => {
            const s = await page.evaluate(() => (window as any).__pmdTestApi.getRunState('the-pit'));
            expect(s?.floorNumber).toBe(6);
        }).toPass({ timeout: 15_000 });

        // Reload mid-run: the Pit run is still parked, its copies as they
        // stood, and the real roster is byte-identical to what went in.
        //
        // A real `goto` on the shared page, not `leaveDungeon`: "the run
        // survived" is a claim about what SURVIVED the browser, and the reset
        // between tests puts the page back in the square either way (see
        // `helpers/fixtures.ts`).
        await openApp(page);
        const after = await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            return {
                leader: (await api.getRoster()).find(
                    (r: { partySlot: number }) => r.partySlot === 0,
                ),
                quicksave: await api.getRunState('the-pit'),
            };
        });
        expect(after.quicksave).toMatchObject({ dungeonId: 'the-pit', mode: 'pit', floorNumber: 6, status: 'active' });
        // The copy, not the roster: what comes back on Resume
        expect(after.quicksave.pitParty[0].level).toBeGreaterThanOrEqual(5);
        expect(after.quicksave.pitParty[0].level).toBeLessThan(23);
        expect(after.leader.level).toBe(23);
        expect(after.leader.xp).toBe(23 ** 3);
        expect(after.leader.moves).toEqual([
            'Flamethrower',
            'Slash',
            'Dragon Rage',
            'Fire Spin',
        ]);
    });
});
