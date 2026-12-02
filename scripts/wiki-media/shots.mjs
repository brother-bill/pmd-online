/**
 * The wiki's pictures, one row per named moment (README.md in this folder).
 * Each row says what the game is made to do and when the picture is taken;
 * `capture.mjs` runs the rows and `encode.mjs` writes the files. The list
 * of pictures itself is the app's `WIKI_MEDIA`
 * (`src/app/features/wiki/wiki-media.ts`): `shots.test.mjs` holds this table
 * to it, and the app's `wiki-media.spec.ts` holds the files on disk to it.
 *
 * Nothing here touches a browser: the staging functions get everything
 * they use from `kit` (`capture.mjs`'s `makeKit`), and their bodies only
 * run in a capture. It imports the app's manifest, so it loads under the
 * TypeScript resolver (`pnpm run wiki:media` passes it).
 */
import { WIKI_MEDIA_MAX, WIKI_MEDIA_MAX_BYTES } from '../../src/app/features/wiki/wiki-media.ts';

/** Every picture stays under this, still or loop. */
export const MAX_BYTES = WIKI_MEDIA_MAX_BYTES;

/** At most this many pictures. */
export const MAX_SHOTS = WIKI_MEDIA_MAX;

/** The page every capture renders: half of 1080p, so a 2D scene's art pixels stay whole. */
export const VIEWPORT = { width: 960, height: 540 };

/** A loop's frame rate on the page. The game is rendered at `FILM_FPS` and every other frame kept. */
export const LOOP_FPS = 12;
export const FILM_FPS = 24;

/** The run every dungeon picture is taken on: Tiny Woods B1F, the same floor each time. */
export const DUNGEON = { id: 'tiny-woods', seed: 1337 };

/**
 * The layout of that floor the pictures lean on, read off the live floor
 * (`capture.mjs --only dungeon` fails, naming the tile, if a change to the
 * generator moves any of it).
 */
export const FLOOR = {
    start: { x: 19, y: 14 },
    stairs: { x: 17, y: 7 },
    /** The Wingull a Thunder Shock knocks out in one super-effective hit. */
    wingull: 'enemy-0',
};

/**
 * Beats spent before Play, so no cutscene owns the screen
 * (`HUB_ENTRY_BEATS`, `e2e/helpers/boot.ts`).
 */
const BEATS = ['act1.tutorial', 'square.chat-intro'];

/** The hour the town pictures are lit for. */
const DAY_HOUR = 13.5;

/** Both views of the base start in 2D: the capture is 2D only (software rendering), and the 2D/3D switch is the subject. */
const TWO_D = `localStorage.setItem('pmd:camp-renderer-v2', '2d'); localStorage.setItem('pmd:home-renderer', '2d');`;

/**
 * A session is one boot. Its shots run in order on the same page, so a
 * later shot may lean on an earlier one (the level-up still is the moment
 * the attack loop ends on).
 */
export const SESSIONS = [
    {
        id: 'dungeon',
        starter: 'Pikachu',
        beats: BEATS,
        initScript: TWO_D,
        shots: [
            {
                id: 'dungeon-stairs',
                kind: 'loop',
                /** Seconds into the clip the poster is cut from: beside the stairs, one step short. */
                posterAt: 2.0,
                async stage(kit) {
                    await kit.enterRun();
                    await kit.api(() => window.__pmdTestApi.clearEnemies());
                    // Off film: out of the room and up the corridor.
                    await kit.walk([['ArrowRight', 2], ['ArrowUp', 5]]);
                    // A camera that holds still while the leader walks: the whole route
                    // in view, and a loop that only redraws what moves.
                    await kit.holdCamera({ x: FLOOR.stairs.x + 2, y: FLOOR.stairs.y + 1 });
                },
                async film(kit, film) {
                    await film.seconds(0.4);
                    await kit.walk([['ArrowLeft', 3], ['ArrowUp', 2]], film);
                    await kit.expectTile({ x: FLOOR.stairs.x + 1, y: FLOOR.stairs.y });
                    // Onto the stairs: the floor ends at once, as in the main games, and the next one comes up.
                    await film.during(async () => {
                        await kit.page.keyboard.press('ArrowLeft');
                        await kit.waitFor(() => window.__pmdTestApi.dungeonState().floorNumber === 2, 'the next floor');
                    }, { maxSeconds: 12 });
                    await film.seconds(0.4);
                },
            },
            {
                id: 'dungeon-attack',
                kind: 'loop',
                /** The bolt on the Wingull, with "super effective" in the log. */
                posterAt: 0.7,
                async stage(kit) {
                    await kit.leaveRun();
                    await kit.leaderNearLevelUp();
                    await kit.enterRun();
                    const kept = await kit.api(id => window.__pmdTestApi.clearEnemies([id]), FLOOR.wingull);
                    if (kept < 1) throw new Error('the floor has no Wingull to keep');
                    await kit.approach(FLOOR.wingull);
                    await kit.settle(1.0);
                },
                async film(kit, film) {
                    await film.seconds(0.5);
                    await film.during(async () => {
                        await kit.api(() => window.__pmdTestApi.useMove('Thunder Shock'));
                        // The engine's list: the HUD's copy only syncs on the next turn, after the panel.
                        await kit.waitFor(id => !window.__pmdTestApi.dungeonEnemies().some(e => e.id === id), 'the Wingull fainted', { arg: FLOOR.wingull });
                    }, { maxSeconds: 4 });
                    // The level-up panel fills in a stat at a time, then closes on its own about four seconds in.
                    await film.seconds(2.6);
                },
            },
            {
                id: 'dungeon-level-up',
                kind: 'still',
                /**
                 * A frame of the attack's clip, this many seconds before its end:
                 * the level-up panel is open with every stat filled in, and it
                 * closes on its own soon after.
                 */
                fromClip: { shot: 'dungeon-attack', beforeEnd: 0.3 },
                async stage(kit) {
                    const log = await kit.api(() => window.__pmdTestApi.dungeonState().messages.join('\n'));
                    if (!/super effective/i.test(log) || !/grew to level/i.test(log)) throw new Error(`the log does not show the hit and the level-up:\n${log}`);
                },
            },
            {
                id: 'dungeon-shop',
                kind: 'still',
                async stage(kit) {
                    const shop = await kit.api(() => window.__pmdTestApi.forceKecleonShop(1));
                    if (!shop || shop.wares.length === 0 || !shop.keeper) throw new Error('no Kecleon shop stood up');
                    await kit.settle(2.0);
                },
            },
            {
                id: 'dungeon-bag',
                kind: 'still',
                async stage(kit) {
                    await kit.api(() => {
                        window.__pmdTestApi.grantRunItems('oran_berry', 3);
                        window.__pmdTestApi.grantRunItems('reviver_seed', 1);
                    });
                    await kit.page.getByRole('button', { name: /^bag/i }).first().click();
                    await kit.page.getByText('Reviver Seed', { exact: true }).first().waitFor({ state: 'visible', timeout: 30_000 });
                    // Whatever the walk picked up comes first: move the cursor down to the Oran Berry.
                    await kit.cursorTo('Oran Berry');
                    await kit.settle(1.0);
                },
            },
        ],
    },
    {
        id: 'square',
        starter: 'Pikachu',
        /** The town's lighting pinned to early afternoon (`__pmdLighting.setHour`), so the square reads by day. */
        hour: DAY_HOUR,
        beats: BEATS,
        initScript: TWO_D,
        shots: [
            {
                id: 'town-shop',
                kind: 'still',
                async stage(kit) {
                    // The counter's stock is the day's roll, the same for every player (`dailyShopStock`),
                    // so the picture shows whatever today's is.
                    await kit.api(() => window.__pmdTestApi.openHubStation('shop'));
                    await kit.page.locator('.cdk-overlay-pane [role=dialog]').first().waitFor({ state: 'visible', timeout: 30_000 });
                    await kit.settle(1.0);
                },
            },
            {
                id: 'play-together',
                kind: 'still',
                async stage(kit) {
                    await kit.closeDialogs();
                    await kit.api(() => window.__pmdTestApi.openHubStation('party'));
                    await kit.page.locator('.cdk-overlay-pane [role=dialog]').first().waitFor({ state: 'visible', timeout: 30_000 });
                    await kit.settle(1.0);
                },
            },
            {
                id: 'square-players',
                kind: 'still',
                async stage(kit) {
                    await kit.closeDialogs();
                    await kit.stageCrowd(SQUARE_CROWD);
                    await kit.api(() => window.__pmdTestApi.sendChat('Hello!'));
                    await kit.settle(1.0);
                },
            },
        ],
    },
    {
        id: 'base',
        starter: 'Pikachu',
        hour: DAY_HOUR,
        beats: BEATS,
        initScript: TWO_D,
        shots: [
            {
                id: 'base-camp',
                kind: 'still',
                async stage(kit) {
                    await kit.api(() => window.__pmdTestApi.setHomeTier(1));
                    await kit.enterPlot();
                    await kit.settle(2.0);
                },
            },
            {
                id: 'home-room',
                kind: 'still',
                async stage(kit) {
                    for (const [id, x, y] of HOME_PIECES) await kit.placePiece(id, x, y);
                    await kit.enterHouse();
                    await kit.api(() => window.__pmdTestApi.homeEditor.open());
                    await kit.page.getByRole('button', { name: '3D view', exact: true }).waitFor({ state: 'visible', timeout: 30_000 });
                    await kit.settle(1.5);
                },
            },
        ],
    },
];

/**
 * Who stands around the leader in the square picture: other players' own
 * Pokémon, drawn the way the game draws a party member or a Zosma stranger
 * (`__pmdTestApi.stagePeer`). Offsets are world px from the leader.
 */
export const SQUARE_CROWD = [
    { name: 'Mika', species: 'Eevee', dx: -72, dy: 8, dir: 'right' },
    { name: 'Tomo', species: 'Squirtle', dx: 64, dy: -6, dir: 'left' },
    { name: 'Ana', species: 'Bulbasaur', dx: 24, dy: 52, dir: 'up' },
];

/** The furniture in the room picture: a chair, a table and a wall clock (home-3d.spec.ts's three kinds). */
export const HOME_PIECES = [
    ['chair_wood', 1, 2],
    ['table', 4, 2],
    ['clock', 2, 0],
];

/** Every shot, in capture order. */
export const SHOTS = SESSIONS.flatMap(session => session.shots.map(shot => ({ ...shot, session: session.id })));
