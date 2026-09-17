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
 *
 * ## The walk is chosen from the floor, never typed
 *
 * The first cut pressed ArrowRight four times and read the ally's tile. The
 * floor is generated from `Math.random()` (`DungeonRunService.startRun`), so
 * what those four presses did was a property of the seed, and it landed on
 * two different lies depending on it:
 *
 *  - The partner spawns beside the leader, often directly EAST of it. The
 *    first press then walks the leader THROUGH it — stepping onto a teammate
 *    is a PMD swap (`TurnEngine.commitPlayerMove`), so the "rooted" ally is
 *    dragged one tile by the leader's own move and the hold assertion fails
 *    on behaviour that is correct.
 *  - East runs into a wall within a few tiles. A press into a wall spends no
 *    turn, so the ally never gets one either — and an ally that was never
 *    asked to move is indistinguishable from one that refused, which is the
 *    release assertion failing on a floor rather than on the AI.
 *
 * Four things replace that guess, and none of them is a stopwatch:
 *
 *  - the run seed is PINNED before entry, the way `turn-pacing-probe` pins
 *    it, so the floor, the spawns and the wildlife are the same every run;
 *  - the walk is breadth-first over the engine's own
 *    `tileAt().walkableForLeader` (`stepAwayFrom`), so it routes AROUND the
 *    pocket a greedy "step furthest" walk dead-ends in;
 *  - the partner's tile and every foe's are treated as wall, so neither the
 *    swap nor a refused arrow can eat the turn the ally was owed;
 *  - and the release half spends its turns on the ground menu's own Wait
 *    row, so the leader stands still while the partner closes rather than
 *    racing it at exactly the same speed.
 *
 * The floor is also emptied of wild Pokemon first (`clearEnemies`). That is
 * not tidiness: a partner rooted by "Wait there" is alone with whatever the
 * generator rolled, and the runs this replaced died on it — the Charmander
 * fainted where it stood, or spent the turns it was supposed to walk trading
 * Scratches with a Pansage. The subject here is the ally AI.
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

interface Tile {
    x: number;
    y: number;
}

/**
 * How far the leader walks off before the hold is read. Four puts it well
 * outside the follow rule (`isEffectivelyAdjacent`), so a partner that is
 * still on its tile is holding rather than merely already in position.
 */
const HOLD_GAP = 4;

/** Ceiling on the walk — it is a bound, never the thing being measured. */
const MAX_WALK_TURNS = 20;

/** Turns the leader stands still for after the order is lifted. */
const FOLLOW_TURNS = 8;

/**
 * Pinned before "Enter!", the way `turn-pacing-probe` pins it: the floor
 * layout and every spawn position come off this number, so the walk below
 * meets the same room each run instead of a fresh `Math.random()` one.
 */
const RUN_SEED = 20260802;

/**
 * Presses allowed per turn. A tap that lands mid-round is dropped BY DESIGN
 * (turn-pacing-probe's header) — so a step the floor has already agreed to
 * is retried rather than failed, and the loop stays bounded by turns taken.
 */
const PRESS_ATTEMPTS = 6;

function chebyshev(a: Tile, b: Tile): number {
    return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

async function leaderTile(page: Page): Promise<Tile> {
    return page.evaluate(() => {
        const p = (window as any).__pmdTestApi.dungeonState().player;
        return { x: p.position.x, y: p.position.y };
    });
}

/**
 * Spend ONE turn on `act`, and say whether it landed.
 *
 * Two things are going on, and neither is a stopwatch.
 *
 * The phase wait is not politeness: the engine only takes input in `player`
 * (`DungeonTurnStore.isPlayerTurn`). And even then a tap that arrives while
 * the round is still resolving is dropped — that is the documented input
 * behaviour, not a bug (turn-pacing-probe's header), so an action the floor
 * has already agreed to is REPRESSED rather than failed. The per-attempt
 * bound is a retry budget; what the caller counts is turns taken.
 */
async function takeTurn(page: Page, act: () => Promise<void>): Promise<boolean> {
    const before = await page.evaluate(
        () => (window as any).__pmdTestApi.dungeonState().turnNumber,
    );
    for (let attempt = 0; attempt < PRESS_ATTEMPTS; attempt++) {
        await page.waitForFunction(
            () => (window as any).__pmdTestApi.dungeonState().phase === 'player',
            undefined,
            { timeout: 15_000 },
        );
        await act();
        const landed = await page
            .waitForFunction(
                (t: number) => (window as any).__pmdTestApi.dungeonState().turnNumber > t,
                before,
                { timeout: 3_000 },
            )
            .then(() => true)
            .catch(() => false);
        if (landed) return true;
    }
    return false;
}

/**
 * The next arrow key on a PATH that ends `gap` tiles from `from`.
 *
 * Breadth-first over the engine's own `tileAt().walkableForLeader`, so the
 * route is the floor's, not a guess. Greedily stepping to whichever
 * neighbour is furthest from `from` was the obvious version and it dead-ends:
 * a leader in a pocket off the room walks to the back of it, then oscillates
 * on the boundary until the turn budget runs out and the probe reports "a
 * corridor" about a floor that had a perfectly good way round.
 *
 * Two kinds of tile are treated as wall. The partner's, because stepping
 * onto a teammate is a PMD swap and would move the ally under observation.
 * And every foe's, because an arrow into a foe is refused outright (attacking
 * is its own input), so that press would spend no turn at all.
 *
 * Null when there is genuinely no such tile reachable — the caller says so,
 * rather than letting it read as a rooted ally.
 */
async function stepAwayFrom(
    page: Page,
    from: Tile,
    avoid: Tile,
    gap: number,
): Promise<string | null> {
    return page.evaluate(
        ({ from, avoid, gap }: { from: Tile; avoid: Tile; gap: number }) => {
            const api = (window as any).__pmdTestApi;
            const state = api.dungeonState();
            const start: Tile = { ...state.player.position };
            const cheb = (a: Tile, b: Tile) =>
                Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
            const blocked = new Set<string>(
                [avoid, ...state.enemies].map((t: Tile) => `${t.x},${t.y}`),
            );
            const STEPS = [
                { key: 'ArrowRight', dx: 1, dy: 0 },
                { key: 'ArrowDown', dx: 0, dy: 1 },
                { key: 'ArrowLeft', dx: -1, dy: 0 },
                { key: 'ArrowUp', dx: 0, dy: -1 },
            ];

            // `first` is the arrow that opened this branch — the only thing
            // the caller needs, since the path is recomputed every turn.
            const seen = new Set<string>([`${start.x},${start.y}`]);
            let frontier = STEPS.map(s => ({
                at: { x: start.x + s.dx, y: start.y + s.dy },
                first: s.key,
            })).filter(n => {
                const id = `${n.at.x},${n.at.y}`;
                if (seen.has(id) || blocked.has(id)) return false;
                if (!api.tileAt(n.at.x, n.at.y)?.walkableForLeader) return false;
                seen.add(id);
                return true;
            });

            while (frontier.length) {
                const reached = frontier.find(n => cheb(n.at, from) >= gap);
                if (reached) return reached.first;
                const next: typeof frontier = [];
                for (const node of frontier) {
                    for (const s of STEPS) {
                        const at = { x: node.at.x + s.dx, y: node.at.y + s.dy };
                        const id = `${at.x},${at.y}`;
                        if (seen.has(id) || blocked.has(id)) continue;
                        seen.add(id);
                        if (!api.tileAt(at.x, at.y)?.walkableForLeader) continue;
                        next.push({ at, first: node.first });
                    }
                }
                frontier = next;
            }
            return null;
        },
        { from, avoid, gap },
    );
}

/**
 * Walk the leader until it stands `gap` tiles from `from`, bounded by TURNS
 * taken. Returns the turns it spent; the caller asserts on the distance,
 * because "the leader never got away" and "the ally followed" are two
 * different failures and must not read the same.
 */
async function walkAwayFrom(
    page: Page,
    from: Tile,
    avoid: Tile,
    gap: number,
    maxTurns: number,
): Promise<number> {
    let turns = 0;
    while (turns < maxTurns && chebyshev(await leaderTile(page), from) < gap) {
        const key = await stepAwayFrom(page, from, avoid, gap);
        // No route right now usually means a foe is standing in the only
        // doorway. Stand still and look again — it is chasing, so it moves.
        const spent = key
            ? await takeTurn(page, () => page.keyboard.press(key))
            : await waitOneTurn(page);
        if (!spent) break;
        turns++;
    }
    return turns;
}

/**
 * Spend one turn standing still, through the ground menu's own Wait row —
 * the only turn on the floor that no wall, foe or teammate can refuse.
 */
async function waitOneTurn(page: Page): Promise<boolean> {
    return takeTurn(page, async () => {
        await page.keyboard.press('Tab');
        const wait = page.getByRole('button', { name: /^wait$/i });
        // The Tab itself can be dropped mid-round; a missing menu is a
        // dropped press, not a failure — `takeTurn` will press again.
        if (await wait.isVisible()) await wait.click();
    });
}

/** Run state + the tail of the combat log, for a failure message. */
async function runLog(page: Page): Promise<string> {
    return page.evaluate(() => {
        const s = (window as any).__pmdTestApi.dungeonState();
        return JSON.stringify({
            active: s.dungeonActive,
            endReason: s.endReason,
            turn: s.turnNumber,
            log: s.messages,
        });
    });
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

        await page.getByRole('option', { name: /^play$/i }).click();
        const tinyWoods = page.getByRole('button', { name: /tiny woods/i });
        await expect(async () => {
            await page.keyboard.press('Enter');
            await expect(tinyWoods).toBeVisible({ timeout: 1000 });
        }).toPass({ timeout: 30_000 });
        await tinyWoods.click();
        // Pin the seed BEFORE entering (turn-pacing-probe's idiom): the
        // layout, the spawns and the wildlife all come off it, so the walk
        // below meets the same floor every run instead of a fresh
        // `Math.random()` one.
        await page.evaluate(
            (seed: number) => (window as any).__pmdTestApi.startRun('tiny-woods', seed),
            RUN_SEED,
        );
        await page.getByRole('button', { name: /enter!/i }).click();

        // Named, not a bare waitForFunction: when this box's CDN drops the
        // tileset mid-load (net::ERR_ABORTED on
        // `tilesets/TinyWoods/dungeon-atlas.*`, which the pre-flight HEAD
        // above does NOT predict) the run never starts, and a generic
        // timeout here sends the next reader hunting through the ally AI.
        await expect
            .poll(
                async () => {
                    return page.evaluate(() => {
                        const api = (window as any).__pmdTestApi;
                        const state = api.dungeonState();
                        return (
                            state.dungeonActive &&
                            !!state.player &&
                            state.allies.length > 0 &&
                            // The ENGINE's registration, not the store's
                            // phase: `startDungeon()` sets phase 'player' the
                            // moment the run starts, well before the scene
                            // has built a turn engine, and presses before
                            // that land on nothing (turn-pacing-probe).
                            api.turnPacing() !== null
                        );
                    });
                },
                {
                    timeout: 60_000,
                    message:
                        'the floor never came up — check the console for ' +
                        '"Tileset not found: TinyWoods" before suspecting the party code',
                },
            )
            .toBe(true);

        // Clear the floor before a single order is given. A partner left on
        // its tile by "Wait there" is alone with whatever the generator
        // rolled, and the runs this replaced died on exactly that: the
        // Charmander fainted where it stood, or spent the turns it was
        // supposed to walk trading Scratches with a Pansage. The subject
        // here is the ally AI, so the wildlife goes.
        await page.evaluate(() => (window as any).__pmdTestApi.clearEnemies());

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
        const held = await firstAlly(page);
        const rooted: Tile = { x: held.x, y: held.y };
        await walkAwayFrom(page, rooted, rooted, HOLD_GAP, MAX_WALK_TURNS);

        // The hold only means something once the leader is out of following
        // range — assert that separately, so a floor that boxed the leader
        // in reads as a floor and not as a rooted ally.
        expect(
            chebyshev(await leaderTile(page), rooted),
            'the leader never got clear of the rooted tile — a corridor, not the AI',
        ).toBeGreaterThanOrEqual(HOLD_GAP);

        const afterHold = await firstAlly(page);
        expect({ x: afterHold.x, y: afterHold.y }).toEqual(rooted);

        // ─── and follows again the moment the order is lifted ───
        await page.evaluate(
            (id: string) => (window as any).__pmdTestApi.setAllyTactic(id, 'together'),
            ally.id,
        );
        // The leader stands still for these: a partner closing a gap of
        // HOLD_GAP needs the turns, and a leader that kept walking away
        // would be racing it at exactly the same speed. It stops the moment
        // the partner is back beside it — every extra turn is one more the
        // separated partner spends alone with whatever else is on the floor.
        for (let i = 0; i < FOLLOW_TURNS; i++) {
            const ally = await firstAlly(page);
            if (ally && chebyshev(ally, await leaderTile(page)) <= 1) break;
            await waitOneTurn(page);
        }

        const afterFollow = await firstAlly(page);
        // An empty party list is two different stories — the partner was
        // knocked out while it stood there, or the LEADER was and the run
        // ended under the probe. Print the log either way: neither is the
        // ally AI, and the next reader should not have to guess which.
        expect(afterFollow, `the party is empty — ${await runLog(page)}`).toBeTruthy();
        expect({ x: afterFollow.x, y: afterFollow.y }).not.toEqual(rooted);

        const leader = await leaderTile(page);
        expect(
            chebyshev(afterFollow, leader),
            'a following partner closes on the leader',
        ).toBeLessThanOrEqual(3);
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
