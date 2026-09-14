import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

/**
 * Ally tactics through the real chain (doc 30 §1.5): the ground menu's
 * Party page writes the order, the turn engine hands it to the ally AI, and
 * the ally's TILE is what changes.
 *
 * The assertion is deliberately "where did it end up after N presses", not
 * "was a flag written": the flag was already there before this feature and
 * the whole gap was that nothing read it.
 *
 * No wall-clock anywhere — the walk is bounded by turns taken, per the
 * `turn-pacing-probe` header.
 */

interface AllyRow {
    id: string;
    species: string;
    x: number;
    y: number;
    hp: number;
    tactic: string;
}

async function waitForTestApi(page: Page): Promise<void> {
    await page.goto('/');
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15000 });
}

/**
 * Probes the DUNGEON's own assets, not the hub's.
 *
 * The usual `feature/hub-world/5327.png` HEAD is not enough here: a box can
 * reach that and still 404 `tilesets/TinyWoods/dungeon-atlas.*`, and when it
 * does `buildDungeon` throws "Tileset not found" and the run simply never
 * starts — which reads as a 3-minute timeout on the first `waitForFunction`
 * rather than as a skip. Ask for what this spec actually needs.
 */
async function dungeonAssetsReachable(page: Page): Promise<boolean> {
    return page.evaluate(async () => {
        try {
            const api = (window as any).__pmdTestApi;
            const urls = [
                api.assetUrl('feature/hub-world/5327.png'),
                api.assetUrl('tilesets/TinyWoods/dungeon-atlas.png'),
                api.assetUrl('tilesets/TinyWoods/dungeon-atlas.json'),
            ];
            const res = await Promise.all(
                urls.map((u: string) => fetch(u, { method: 'HEAD' })),
            );
            return res.every((r: Response) => r.ok);
        } catch {
            return false;
        }
    });
}

/** Walk the leader `turns` turns, waiting on the turn counter, not the clock. */
async function walk(page: Page, key: string, turns: number): Promise<void> {
    for (let i = 0; i < turns; i++) {
        const before = await page.evaluate(
            () => (window as any).__pmdTestApi.dungeonState().turnNumber,
        );
        await page.keyboard.press(key);
        await page
            .waitForFunction(
                (t: number) => (window as any).__pmdTestApi.dungeonState().turnNumber > t,
                before,
                { timeout: 15_000 },
            )
            // A press into a wall spends no turn; that is a legal outcome
            // here (the probe cares about the ALLY), so don't fail on it.
            .catch(() => undefined);
    }
}

async function firstAlly(page: Page): Promise<AllyRow> {
    return page.evaluate(
        () => (window as any).__pmdTestApi.dungeonState().allies[0] as AllyRow,
    );
}

test.describe('ally tactics move the ally, not just a flag', () => {
    test('"Wait there" roots the partner; "Let\'s go together" brings it back', async ({
        page,
    }) => {
        test.setTimeout(180_000);
        await waitForTestApi(page);
        test.skip(
            !(await dungeonAssetsReachable(page)),
            'dungeon tileset unreachable on this box — no floor to walk',
        );

        await page.evaluate(async () => {
            const api = (window as any).__pmdTestApi;
            await api.completeQuiz('Docile', 'Squirtle');
            await api.recruitPartner('Charmander');
        });

        await page.getByRole('option', { name: /^play/i }).click();
        const tinyWoods = page.getByRole('button', { name: /tiny woods/i });
        await expect(async () => {
            await page.keyboard.press('Enter');
            await expect(tinyWoods).toBeVisible({ timeout: 1000 });
        }).toPass({ timeout: 30_000 });
        await tinyWoods.click();
        await page.getByRole('button', { name: /enter!/i }).click();

        // Named, not a bare waitForFunction: when this box's CDN drops the
        // tileset mid-load (net::ERR_ABORTED on
        // `tilesets/TinyWoods/dungeon-atlas.*`, which the pre-flight HEAD
        // above does NOT predict) the run never starts, and a generic
        // timeout here sends the next reader hunting through the ally AI.
        await expect
            .poll(
                async () => {
                    const state = await page.evaluate(
                        () => (window as any).__pmdTestApi.dungeonState(),
                    );
                    return state.dungeonActive && !!state.player && state.allies.length > 0;
                },
                {
                    timeout: 60_000,
                    message:
                        'the floor never came up — check the console for ' +
                        '"Tileset not found: TinyWoods" before suspecting the party code',
                },
            )
            .toBe(true);

        const ally = await firstAlly(page);
        // Nothing ordered yet: the default is what the store hands the AI.
        expect(ally.tactic).toBe('together');

        // ─── the menu path: Party → member → Tactics → "Wait there!" ───
        await page.keyboard.press('Tab');
        await page.getByRole('button', { name: /^party$/i }).click();
        await page.getByRole('button', { name: new RegExp(ally.species, 'i') }).click();
        await page.getByRole('button', { name: /^tactics$/i }).click();

        // A real single-select listbox, driven the way a player would.
        const list = page.getByRole('listbox', { name: /tactics for/i });
        await expect(list).toBeVisible();
        const waitThere = page.getByRole('option', { name: /wait there/i });
        await waitThere.click();
        await expect(waitThere).toHaveAttribute('aria-selected', 'true');
        await page.keyboard.press('Escape');

        await expect
            .poll(async () => (await firstAlly(page)).tactic)
            .toBe('wait-there');

        // ─── the behaviour: it holds the tile while the leader walks off ───
        const rooted = await firstAlly(page);
        await walk(page, 'ArrowRight', 4);
        const afterHold = await firstAlly(page);
        expect({ x: afterHold.x, y: afterHold.y }).toEqual({ x: rooted.x, y: rooted.y });

        // ─── and follows again the moment the order is lifted ───
        await page.evaluate(
            (id: string) => (window as any).__pmdTestApi.setAllyTactic(id, 'together'),
            ally.id,
        );
        await walk(page, 'ArrowRight', 4);
        const afterFollow = await firstAlly(page);
        expect({ x: afterFollow.x, y: afterFollow.y }).not.toEqual({
            x: rooted.x,
            y: rooted.y,
        });

        const leader = await page.evaluate(() => {
            const p = (window as any).__pmdTestApi.dungeonState().player;
            return { x: p.position.x, y: p.position.y };
        });
        const gap = Math.max(
            Math.abs(afterFollow.x - leader.x),
            Math.abs(afterFollow.y - leader.y),
        );
        expect(gap, 'a following partner closes on the leader').toBeLessThanOrEqual(3);
    });

    test('setAllyTactic rejects an order that does not exist', async ({ page }) => {
        await waitForTestApi(page);
        const accepted = await page.evaluate(() =>
            (window as any).__pmdTestApi.setAllyTactic('roster-x', 'sit-and-spin'),
        );
        expect(accepted).toBe(false);
    });

    test('the leader switch is refused with no run to lead', async ({ page }) => {
        await waitForTestApi(page);
        // Same refusal string the menu greys the Switch row out on.
        const refusal = await page.evaluate(() =>
            (window as any).__pmdTestApi.switchLeader('roster-x'),
        );
        expect(refusal).toBe('no-run');
    });
});
