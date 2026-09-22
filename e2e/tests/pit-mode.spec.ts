import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

/**
 * The Pit (endless mode, pit-config): entered from the Dungeon Gate once
 * tiny-woods is cleared. Everyone descends as a LEVEL-5 COPY — the run
 * levels normally inside, but real roster progression must be completely
 * untouched afterward (the mode's core guarantee). Segments re-skin to
 * the next registry dungeon every 5 floors.
 */

async function waitForTestApi(page: Page): Promise<void> {
    await page.goto(APP_URL);
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15000 });
}

async function assetsReachable(page: Page): Promise<boolean> {
    return page.evaluate(async () => {
        try {
            const url = (window as any).__pmdTestApi.assetUrl('feature/hub-world/5327.png');
            const res = await fetch(url, { method: 'HEAD' });
            return res.ok;
        } catch {
            return false;
        }
    });
}

test.describe('the pit (endless mode)', () => {
    test('level-5 copies descend, segments cycle, real progression untouched', async ({
        page,
    }) => {
        test.setTimeout(180_000); // two tilesets + sprites load across segments
        await waitForTestApi(page);
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        // Arrange: a LEVELED leader (the pit must not see or touch this),
        // and tiny-woods cleared so the gate lists the pit
        await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'));
        await page.evaluate(() => (window as any).__pmdTestApi.markCleared('tiny-woods'));
        // …and Act 1's Team Alakazam beat already seen. `markCleared` above is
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
        await page.evaluate(() => (window as any).__pmdTestApi.setStoryFlag('team-alakazam-intro'));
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

        // Enter through the real gate: hub → Enter → pit row (no confirm).
        // Wait for the square to be STAGED first (#102's rule — engine state,
        // not a clock): `currentScene()` flips at scene START, which on a cold
        // CDN is a map read, a walker and eleven keepers before any key is
        // bound. `promptReady` (the `[E]` text object) is the last fact
        // `onCreate` publishes before it hands off to `onDistrictReady`, where
        // the gate key is installed — the retry loop below covers that last
        // hop, rather than being the whole wait.
        await page.getByRole('option', { name: /^play$/i }).click();
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.hubStations()?.promptReady === true,
            { timeout: 90_000 },
        );
        const pitRow = page.getByRole('button', { name: /pit of \d+ trials/i });
        await expect(async () => {
            await page.keyboard.press('Enter');
            await expect(pitRow).toBeVisible({ timeout: 1000 });
        }).toPass({ timeout: 30_000 });
        await pitRow.click();

        // Floor 1: pit run live, wearing the FIRST registry dungeon, and
        // the player is a level-5 copy — not the level-23 original.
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
        expect(entry.dungeonId).toBe('tiny-woods'); // segment 1 skin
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

        // Floor 6 wears the SECOND registry dungeon
        const segment2 = await page.evaluate(() => (window as any).__pmdTestApi.runState());
        expect(segment2.isPit).toBe(true);
        expect(segment2.dungeonId).toBe('frosty-forest');

        // Abandon via reload: the pit has NO quicksave, so the run is gone —
        // and the real roster must be byte-identical to what went in
        await waitForTestApi(page);
        const after = await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            return {
                leader: (await api.getRoster()).find(
                    (r: { partySlot: number }) => r.partySlot === 0,
                ),
                quicksave: await api.getRunState(),
            };
        });
        expect(after.quicksave).toBeNull(); // no pit resume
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
