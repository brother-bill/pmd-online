import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { leaderTile, takeTurn } from '../helpers/dungeon-turn';
import { SECONDARY_TERRAIN_RUN_SEED } from '../../src/testing/e2e-floor-seeds';
import { APP_URL } from '../helpers/app-url';

/**
 * Secondary terrain, end to end (doc 30 §1.3).
 *
 * Enabling `f_secondary_terrain_generation` is one boolean in the generator;
 * what this proves is that the boolean actually reaches the PLAYER — that a
 * real floor, built by the real scene with the real tileset, contains water
 * the engine considers walkable for a Water-type leader, and that the leader
 * can step onto it.
 *
 * Everything is read through `__pmdTestApi.tileAt` / `tileUnderPlayer`, which
 * return the ENGINE's own `isWalkableFor` verdict. A probe that recomputed
 * traversal itself would be asserting against its own copy of the rule, and a
 * probe that looked at the canvas could not tell water from a blue floor
 * variant.
 *
 * No wall-clock assertions: the walk below is bounded by TURNS taken, per
 * `turn-pacing-probe`'s header, and nothing here measures how fast anything
 * is.
 *
 * ## Nothing here is drawn from a hat any more
 *
 * Both halves used to gamble, and between them the test was a coin flip
 * (3 of 6 local runs red; three attempts red on shard 4 of frontend-deploy
 * run 35548849792, at "no secondary terrain on any of four floors"):
 *
 *  - the floor was whatever `Math.random()` handed `startRun`, so the spec
 *    walked up to four floors hoping one of them was wet. About a third of
 *    DL-3 floors are (see `src/testing/e2e-floor-seeds.ts` for the
 *    measurement and for why a starter floor is ever wet given
 *    `secondaryTerrainDensityByDL` switches rivers off below DL 5), which
 *    leaves roughly one run in eight meeting none;
 *  - and then it warped the leader to a random tile up to 40 times waiting
 *    to land beside the water — a second draw, on a floor where the shoreline
 *    is a couple of dozen tiles out of several hundred.
 *
 * Both are gone. The run seed is PINNED before entry (`turn-pacing-probe`'s
 * idiom) so floor 1 is the same known-wet floor every run, and the leader
 * WALKS to the water breadth-first over the engine's own
 * `tileAt().walkableForLeader`, which is a route the floor chose rather than
 * a number the test hoped for.
 *
 * Widening the floor budget or adding retries was the other way out and it is
 * the counterfeit one: it moves the odds and calls that a fix.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

interface TileReport {
    x: number;
    y: number;
    type: number;
    terrain: 'water' | 'lava' | 'chasm' | null;
    walkableForLeader: boolean;
}

/** DmaType 1 = secondary terrain (water here); 2 = plain floor. */
const SECONDARY = 1;

/**
 * Ceiling on the walk — a bound, never the thing being measured. The pinned
 * floor puts water one step from the spawn; this is room for the leader to
 * be pushed around by a trap and walk back.
 */
const MAX_WALK_TURNS = 30;

async function waitForTestApi(page: Page): Promise<void> {
    await page.goto(APP_URL);
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15000 });
}

/**
 * Probes the DUNGEON's own assets, not just the hub's (ally-tactics' rule): a
 * box can reach the hub png and still 404 the Tiny Woods atlas, and when it
 * does the run never starts — which reads as a timeout rather than a skip.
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
            const res = await Promise.all(urls.map((u: string) => fetch(u, { method: 'HEAD' })));
            return res.every((r: Response) => r.ok);
        } catch {
            return false;
        }
    });
}

/** Every secondary tile on the floor, with the engine's verdict on each. */
async function waterTiles(page: Page): Promise<TileReport[]> {
    return page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        const found: TileReport[] = [];
        // The patched floor footprint is 56×32; scanning past it just
        // returns null, so the bound only has to be generous.
        for (let x = 0; x < 64; x++) {
            for (let y = 0; y < 40; y++) {
                const tile = api.tileAt(x, y);
                if (tile && tile.type === 1) found.push(tile);
            }
        }
        return found;
    });
}

/**
 * The next arrow key on a shortest path to WATER, or null if none is
 * reachable.
 *
 * Breadth-first over the engine's own `tileAt().walkableForLeader`, exactly
 * as `ally-tactics.stepAwayFrom` is: the route belongs to the floor, so a
 * pocket or a doorway is walked around rather than oscillated in. Teammates
 * and foes are treated as wall — stepping onto a teammate is a PMD swap and
 * an arrow into a foe is refused outright (attacking is its own input), and
 * neither press would spend the turn the caller is counting.
 */
async function stepTowardWater(page: Page): Promise<string | null> {
    return page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        const state = api.dungeonState();
        const start = { ...state.player.position };
        const blocked = new Set<string>(
            [...state.allies, ...state.enemies].map((t: { x: number; y: number }) => `${t.x},${t.y}`),
        );
        const STEPS = [
            { key: 'ArrowRight', dx: 1, dy: 0 },
            { key: 'ArrowDown', dx: 0, dy: 1 },
            { key: 'ArrowLeft', dx: -1, dy: 0 },
            { key: 'ArrowUp', dx: 0, dy: -1 },
        ];

        // `first` is the arrow that opened this branch — the only thing the
        // caller needs, since the path is recomputed every turn.
        const seen = new Set<string>([`${start.x},${start.y}`]);
        let frontier: { at: { x: number; y: number }; first: string; water: boolean }[] = [];
        for (const s of STEPS) {
            const at = { x: start.x + s.dx, y: start.y + s.dy };
            const id = `${at.x},${at.y}`;
            if (seen.has(id) || blocked.has(id)) continue;
            const tile = api.tileAt(at.x, at.y);
            seen.add(id);
            if (!tile?.walkableForLeader) continue;
            frontier.push({ at, first: s.key, water: tile.type === 1 });
        }

        while (frontier.length) {
            const reached = frontier.find(n => n.water);
            if (reached) return reached.first;
            const next: typeof frontier = [];
            for (const node of frontier) {
                for (const s of STEPS) {
                    const at = { x: node.at.x + s.dx, y: node.at.y + s.dy };
                    const id = `${at.x},${at.y}`;
                    if (seen.has(id) || blocked.has(id)) continue;
                    seen.add(id);
                    const tile = api.tileAt(at.x, at.y);
                    if (!tile?.walkableForLeader) continue;
                    next.push({ at, first: node.first, water: tile.type === 1 });
                }
            }
            frontier = next;
        }
        return null;
    });
}

/** Run state + the tail of the combat log, for a failure message. */
async function runLog(page: Page): Promise<string> {
    return page.evaluate(() => {
        const s = (window as any).__pmdTestApi.dungeonState();
        return JSON.stringify({
            active: s.dungeonActive,
            endReason: s.endReason,
            floor: s.floorNumber,
            turn: s.turnNumber,
            log: s.messages,
        });
    });
}

test.describe('secondary terrain: a Water-type leader in a water dungeon', () => {
    test('the floor holds walkable water, and the leader steps onto it', async ({ page }) => {
        // Over the 90s default: real asset loads (tileset + sprites), plus a
        // walk across a floor that is bounded by progress, not by seconds.
        test.slow();
        await waitForTestApi(page);
        test.skip(
            !(await dungeonAssetsReachable(page)),
            'dungeon tileset unreachable on this box — no floor to wade into',
        );

        // Piplup: a Water type, so `traversal.water` is true and the floor's
        // pools are shortcuts rather than walls.
        await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Piplup'));

        await page.getByRole('option', { name: /^play$/i }).click();

        // The hub binds Enter → dungeon select; scene creation is async, so
        // keep knocking until the dialog answers.
        const tinyWoods = page.getByRole('button', { name: /^\s*\d*\s*tiny woods\b/i });
        await expect(async () => {
            await page.keyboard.press('Enter');
            await expect(tinyWoods).toBeVisible({ timeout: 1000 });
        }).toPass({ timeout: 30_000 });
        await tinyWoods.click();

        // Pin the seed the party panel's "Enter!" is about to start the run
        // with, so floor 1 is the floor measured in
        // `src/testing/e2e-floor-seeds.ts` — 20 secondary tiles, all
        // of them reachable on foot — rather than a fresh `Math.random()`
        // one that may hold no water at all.
        //
        // `startRun(id, seed)` is what this spec (and two others) used to
        // call here, and it pinned NOTHING: `launchRun` starts the run again
        // on the click below, with its own seed. Hence the dedicated hook.
        await page.evaluate(
            (seed: number) => (window as any).__pmdTestApi.pinNextRunSeed(seed),
            SECONDARY_TERRAIN_RUN_SEED,
        );

        // Party-confirmation panel (doc 08 §1): party + bag summary → Enter!
        await page.getByRole('button', { name: /enter!/i }).click();

        await page.waitForFunction(
            () => {
                const api = (window as any).__pmdTestApi;
                const state = api.dungeonState();
                return (
                    state.dungeonActive &&
                    state.player !== null &&
                    // The ENGINE's registration, not the store's phase:
                    // `startDungeon()` sets phase 'player' the moment the run
                    // starts, well before the scene has built a turn engine,
                    // and presses before that land on nothing.
                    api.turnPacing() !== null
                );
            },
            { timeout: 60_000 },
        );

        // The pin held — said out loud, because the previous way of pinning
        // looked exactly like this one and silently did not, and every
        // assertion below is about the floor that seed builds.
        const runState = await page.evaluate(() => (window as any).__pmdTestApi.runState());
        expect(runState.runSeed, 'the hub started the run on its own seed').toBe(
            SECONDARY_TERRAIN_RUN_SEED,
        );

        // The subject is traversal, not a brawl: a leader picking its way to
        // the shore is otherwise alone with whatever the generator rolled,
        // and a turn spent trading Scratches is a turn not spent walking.
        await page.evaluate(() => (window as any).__pmdTestApi.clearEnemies());

        // ── 1. The generated floor really does carry secondary terrain ──
        const water = await waterTiles(page);
        expect(
            water.length,
            `no secondary terrain on the pinned floor (seed ${SECONDARY_TERRAIN_RUN_SEED}) — ` +
                'if the generator or BALANCE changed, e2e-floor-seeds.spec.ts says so too, ' +
                'and the seed needs re-picking rather than the budget widening',
        ).toBeGreaterThan(0);

        // The dungeon's terrain kind comes from its theme tags — Tiny Woods
        // is 'forest', so water (fire → lava, sky/space → chasm).
        expect(water[0].terrain).toBe('water');
        // …and the ENGINE says a Water type may stand there. This is the
        // whole point: the traversal system finally has something to act on.
        expect(water.every(t => t.walkableForLeader)).toBe(true);

        // ── 2. The leader actually steps onto it ──
        // A step, not a spawn: the generator never floods the player's own
        // tile, and this says so before the walk rather than assuming it.
        const start = await page.evaluate(() => (window as any).__pmdTestApi.tileUnderPlayer());
        expect(start, 'no live floor under the player').not.toBeNull();
        expect(start.type, 'the leader began the walk already standing in water').not.toBe(
            SECONDARY,
        );

        let stepped: TileReport | null = null;
        let turns = 0;
        while (turns < MAX_WALK_TURNS && !stepped) {
            const key = await stepTowardWater(page);
            expect(key, `no route to water from ${JSON.stringify(await leaderTile(page))}`).not.toBeNull();
            if (!(await takeTurn(page, () => page.keyboard.press(key!)))) break;
            turns++;
            const landed: TileReport | null = await page.evaluate(() =>
                (window as any).__pmdTestApi.tileUnderPlayer(),
            );
            if (landed?.type === SECONDARY) stepped = landed;
        }

        expect(
            stepped,
            `the leader never managed a step onto water in ${turns} turns — ${await runLog(page)}`,
        ).not.toBeNull();
        expect(stepped!.type).toBe(SECONDARY);
        expect(stepped!.terrain).toBe('water');
        expect(stepped!.walkableForLeader).toBe(true);

        // Standing in a river is not a hazard — only lava burns (doc 30 §1.3)
        const state = await page.evaluate(() => (window as any).__pmdTestApi.dungeonState());
        expect(state.dungeonActive).toBe(true);
        expect(state.endReason).toBeNull();
    });
});
