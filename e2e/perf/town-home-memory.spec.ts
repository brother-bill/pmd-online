import { createWriteStream } from 'node:fs';
import { chromium, test, type CDPSession, type Page } from '@playwright/test';
import { FURNITURE_REGISTRY } from '@pmd-app/shared/config/furniture-registry';
import { HOME_TIER_COUNT } from '@pmd-app/shared/config/home.config';
import { VisitHomeResponseSchema } from '@singularity/pmd-contracts';
import { HUB_ENTRY_BEATS, assetsReachable, bootToHub, enterDungeon, enterNorth, enterPlot, enterSouth, waitForHub } from '../helpers/boot';
import { mirrorAssets } from '../helpers/asset-mirror';
import { installMemoryMeter, skipDraws, type MemoryReading } from '../helpers/memory-meter';
import { serveWithPacks } from '../helpers/packs';
import { playerPos, waitForPlayerControl, walkIntoExit } from '../helpers/walk';

/**
 * What the town and a home hold in memory on an iPhone's screen, and what a
 * session leaves behind from visit to visit (Sentry PMD-ONLINE-HA: Safari
 * ended the tab in the square and at a plot).
 *
 *   pnpm run e2e:build
 *   cd e2e && npx playwright test --config=perf.config.ts perf/town-home-memory.spec.ts
 *
 * One part a run, `PMD_MEMORY_PART`, so each fits a fleet job's eight minutes:
 *  - `visits` (the default): the square, then `PMD_MEMORY_VISITS` (20) trips
 *    out of it and back, in turn to the plot in 3D, the Guild Grounds, a
 *    dungeon, the Landing and a zone; the dungeon and the zone are another one
 *    each time (`PMD_MEMORY_TRIPS=plot` makes them all one kind, to say whose
 *    the growth is; `house` is the room at home, with the art packs on for the
 *    whole run, as players have them). One row per return to
 *    the square; `peak` covers the trip.
 *  - `crowd`: strangers standing in the square, in view, twenty at a time and
 *    every one another species; each twenty leaves as the next arrives.
 *  - `yard`: the plot in 3D with a full yard, twice.
 *  - `visitor`: another player's home from the plot, in 3D, then our own.
 * `PMD_MEMORY_SCREEN=sideways` holds the phone on its side, and
 * `PMD_MEMORY_SNAPSHOT=<file>` writes a heap snapshot after the last row.
 *
 * A row is read after a forced garbage collection, so it is HELD; `peak` is
 * the largest total since the row above. The Pokémon columns are Phaser's
 * registry; `Typed arrays` is not in `peak`. Draw calls are skipped
 * (`skipDraws`) but for each reading. The 3D views run at Low, as on an iPhone
 * that never chose.
 *
 * It asserts no size, and Chromium on software GL is not Safari: what it
 * shows is whether a session GROWS, never an iPhone's limit. COLD BOOT, in a
 * browser of its own, for the same reasons as `first-run-memory.spec.ts`.
 */
const SIDEWAYS = process.env['PMD_MEMORY_SCREEN'] === 'sideways';
const VIEWPORT = SIDEWAYS ? { width: 844, height: 390 } : { width: 390, height: 844 };
const DPR = 3;
const PART = process.env['PMD_MEMORY_PART'] ?? 'visits';
const VISITS = Number(process.env['PMD_MEMORY_VISITS'] ?? 20);
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1';
const MIB = 2 ** 20;
const TRIPS = (process.env['PMD_MEMORY_TRIPS'] ?? 'plot,north,dungeon,south,zone').split(',') as ('plot' | 'north' | 'dungeon' | 'south' | 'zone' | 'house')[];
const DUNGEONS = ['tiny-woods', 'thunderwave-cave', 'mt-steel', 'silent-chasm'];
const ZONES = ['beau-plains', 'mist-rise-forest', 'turtleshell-pond', 'mt-deepgreen'];
const CROWDS = 4;
const CROWD = 20;

interface Row extends MemoryReading { readonly at: string; readonly heap: number; readonly arrays: number; readonly layerBytes: number;
    readonly sheetMb: number; readonly speciesHeld: number }
interface Held { key: string; bytes: number }

const mb = (bytes: number) => (bytes / MIB).toFixed(1);
const inScene = (page: Page, key: string) => page.waitForFunction(want => {
    const api = (window as any).__pmdTestApi;
    return api.currentScene() === want && !!api.playerPos();
}, key, { timeout: 90_000 });

/** The camp's 3D view up and its house standing. */
const campUp = (page: Page) => page.waitForFunction(() => {
    const state = (window as any).__pmdTestApi.camp3d?.state();
    return state?.frames > 3 && !!state.counts?.house && !state.counts.houseHeld;
}, undefined, { timeout: 90_000 });

/** On this plot, its story lines read, and the walker the player's: held for a second, because the last line comes after the ground. */
const standingOn = (page: Page, terrain: string) => page.waitForFunction(want => {
    const box = document.querySelector('app-story-text-dialog');
    box?.querySelector<HTMLElement>('button.advance-hint')?.click();
    const api = (window as any).__pmdTestApi;
    const input = api.walkerInput();
    const standing = !box && api.currentScene() === 'PlotScene' && api.plotBase()?.terrain === want && !!api.playerPos() && !!input && !Object.values(input).some(Boolean);
    const w = window as any;
    w.__standing = standing ? (w.__standing ?? 0) + 1 : 0;
    return w.__standing >= 5;
}, terrain, { timeout: 90_000, polling: 250 });

/** Out of the plot by its road, as a player leaves (`camp-3d-default`): the 3D view's own way down. */
async function plotToSquare(page: Page): Promise<void> {
    const base = await page.evaluate(() => (window as any).__pmdTestApi.plotBase());
    const hub: { x: number; y: number; w: number; h: number } = base.exits.hub;
    const at = (await playerPos(page)) ?? base.spawn;
    await walkIntoExit(page, hub.x + hub.w / 2 > at.x ? 'ArrowRight' : 'ArrowLeft', 'HubWorldScene', 90_000);
}

test('what the town and a home hold', async ({ baseURL }, testInfo) => {
    const browser = await chromium.launch({
        args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--js-flags=--expose-gc', `--force-device-scale-factor=${DPR}`],
    });
    const rows: Row[] = [];
    let held: Held[] = [];
    try {
        const context = await browser.newContext({ baseURL, viewport: VIEWPORT, deviceScaleFactor: DPR, isMobile: true, hasTouch: true, userAgent: IPHONE });
        await mirrorAssets(context);
        if (TRIPS.includes('house')) await serveWithPacks(context, new URL(baseURL!).origin);
        await context.addInitScript(installMemoryMeter, { gpuName: 'Apple GPU' });
        await context.addInitScript(skipDraws);
        // Safari does not say how much memory there is, which starts Auto at Low (`GRAPHICS.auto`); Chromium's 8 GB starts it at Medium.
        await context.addInitScript(() => { delete (Navigator.prototype as { deviceMemory?: number }).deviceMemory; });
        const page = await context.newPage();
        const cdp: CDPSession = await context.newCDPSession(page);
        let layers: { width: number; height: number; drawsContent: boolean }[] = [];
        cdp.on('LayerTree.layerTreeDidChange', event => { layers = event.layers ?? layers; });
        await cdp.send('LayerTree.enable');
        await bootToHub(page, { beats: [...HUB_ENTRY_BEATS, 'square.plot', 'home.arrival', 'act1.lugia', 'square.dojo', 'act2.sea-sound'] });
        test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');

        const skip = (on: boolean) => page.evaluate(value => { (window as any).__skipDraws = value; }, on);
        const take = async (at: string): Promise<void> => {
            await skip(false);
            await page.waitForTimeout(1200);
            await cdp.send('HeapProfiler.collectGarbage');
            await cdp.send('HeapProfiler.collectGarbage');
            // `backingStorageSize`: what typed arrays hold, which no other column has (a 3D view's geometry).
            const heap = await cdp.send('Runtime.getHeapUsage') as { usedSize: number; backingStorageSize?: number };
            const read = await page.evaluate(() => {
                const api = (window as any).__pmdTestApi;
                return { meter: (window as any).__memoryMeter() as MemoryReading, list: api.textureList() as Held[],
                    held: api.textureBudget().pokemon as { species: number; mb: number } };
            });
            await skip(true);
            const row = { at, ...read.meter, heap: heap.usedSize, arrays: heap.backingStorageSize ?? 0, sheetMb: read.held.mb, speciesHeld: read.held.species,
                layerBytes: layers.filter(l => l.drawsContent).reduce((sum, l) => sum + l.width * l.height * 4, 0) };
            const before = new Set(held.map(t => t.key));
            const fresh = read.list.filter(t => !before.has(t.key));
            const registry = read.list.reduce((sum, t) => sum + t.bytes, 0);
            held = read.list;
            rows.push(row);
            // As it goes: a run that is stopped still says what it saw.
            console.log(`${((Date.now() - started) / 1000).toFixed(0)}s ${at}: heap ${mb(row.heap)}, textures ${mb(row.textureBytes)} (${row.textures}; Phaser lists ${read.list.length}, ${mb(registry)}), ` +
                `images ${mb(row.imageBytes)}, canvases ${mb(row.canvasBytes)}, contexts ${row.contexts}, peak ${mb(row.peakBytes)}; new ${mb(fresh.reduce((sum, t) => sum + t.bytes, 0))}: ` +
                fresh.sort((a, b) => b.bytes - a.bytes).slice(0, 6).map(t => `${t.key} ${mb(t.bytes)}`).join(', '));
        };
        const started = Date.now();
        // The yard's slots grow with the house, so a full yard is the largest one's.
        await page.evaluate(tier => (window as any).__pmdTestApi.arrange(async () => {
            const api = (window as any).__pmdTestApi;
            await api.setHomeTier(tier);
            await api.pickTerrain('forest');
        }), PART === 'yard' ? HOME_TIER_COUNT - 1 : 1);
        await page.evaluate(() => (window as any).__pmdTestApi.campRendererPreference.clear());
        await take('Square, on arrival');
        const atFirst = new Set(held.map(t => t.key));
        console.log('largest on arrival', JSON.stringify(rows.at(-1)?.largest));

        if (PART === 'visits') {
            for (let n = 0; n < VISITS; n++) {
                const trip = TRIPS[n % TRIPS.length];
                const round = Math.floor(n / TRIPS.length);
                if (trip === 'plot') {
                    await enterPlot(page);
                    await campUp(page);
                    await waitForPlayerControl(page);
                    if (round === 0) await take('Plot in 3D');
                    await plotToSquare(page);
                } else if (trip === 'house') {
                    await enterPlot(page);
                    await campUp(page);
                    await waitForPlayerControl(page);
                    await page.evaluate(() => (window as any).__pmdTestApi.openDistrictStation('door'));
                    await page.locator('[data-testid="pack-room-canvas"]').waitFor({ timeout: 90_000 });
                    await page.locator('[data-testid="room-loading"]').waitFor({ state: 'detached', timeout: 90_000 });
                    if (round === 0) await take('The room at home');
                    await page.evaluate(() => (window as any).__pmdTestApi.closeDialogs());
                    await page.locator('[data-testid="pack-room-canvas"]').waitFor({ state: 'detached', timeout: 90_000 });
                    await waitForPlayerControl(page);
                    await page.evaluate(() => (window as any).__pmdTestApi.returnToSquare());
                } else if (trip === 'dungeon') {
                    await enterDungeon(page, DUNGEONS[round % DUNGEONS.length], { seed: 7 + round });
                    if (round === 0) await take('Dungeon, floor 1');
                    await page.evaluate(() => (window as any).__pmdTestApi.leaveDungeon());
                } else {
                    if (trip === 'north') await enterNorth(page);
                    else if (trip === 'south') await enterSouth(page);
                    else if (!(await page.evaluate(slug => (window as any).__pmdTestApi.enterZone(slug), ZONES[round % ZONES.length]))) throw new Error(`no zone ${ZONES[round % ZONES.length]}`);
                    await inScene(page, { north: 'DistrictNorthScene', south: 'DistrictSouthScene', zone: 'ZoneScene' }[trip]);
                    await waitForPlayerControl(page);
                    if (round === 0) await take({ north: 'Guild Grounds', south: 'The Landing', zone: 'A zone' }[trip]);
                    await page.evaluate(() => (window as any).__pmdTestApi.returnToSquare());
                }
                await waitForHub(page, trip !== 'dungeon');
                if (trip === 'dungeon') {
                    // The run just left is parked, and the square asks about it.
                    await page.locator('app-story-text-dialog, .pmd-dialog-pane').first().waitFor({ timeout: 4000 }).catch(() => undefined);
                    await page.evaluate(async () => {
                        const api = (window as any).__pmdTestApi;
                        api.closeDialogs();
                        // The game may be writing the same row: ask again.
                        await api.clearRunState().catch(() => api.clearRunState());
                    });
                    await waitForPlayerControl(page);
                }
                await take(`Square, after visit ${n + 1} (${trip})`);
            }
        } else if (PART === 'crowd') {
            const names = await page.evaluate(() => (window as any).__pmdTestApi.playerPos() as { x: number; y: number });
            const species = CROWD_SPECIES.slice(0, CROWDS * CROWD);
            for (let c = 0; c <= CROWDS; c++) {
                await page.evaluate(({ here, gone, at }) => {
                    const api = (window as any).__pmdTestApi;
                    for (const name of gone) api.stageWorldPeer({ name: `Calm ${name} #1`, species: name, x: 0, y: 0, location: 'dungeon' });
                    here.forEach((name, i) => api.stageWorldPeer({ name: `Calm ${name} #1`, species: name, x: at.x - 40 + (i % 5) * 20, y: at.y - 40 + Math.floor(i / 5) * 24 }));
                }, { here: species.slice(c * CROWD, (c + 1) * CROWD), gone: species.slice(Math.max(0, c - 1) * CROWD, c * CROWD), at: names });
                // By name: twenty of the last group is twenty too.
                await page.waitForFunction(want => {
                    const here = ((window as any).__pmdTestApi.worldGhosts() as { species: string }[]).map(ghost => ghost.species).sort();
                    return JSON.stringify(here) === want;
                }, JSON.stringify(species.slice(c * CROWD, (c + 1) * CROWD).sort()), { timeout: 90_000 });
                await take(c === CROWDS ? 'Everybody gone' : `Twenty players, group ${c + 1}`);
            }
            await enterNorth(page);
            await inScene(page, 'DistrictNorthScene');
            await page.evaluate(() => (window as any).__pmdTestApi.returnToSquare());
            await waitForHub(page);
            await take('Square, after a trip');
        } else if (PART === 'yard') {
            await enterPlot(page);
            await campUp(page);
            await waitForPlayerControl(page);
            await take('Plot in 3D, a new yard');
            const pieces = Object.values(FURNITURE_REGISTRY).filter(def => def.outdoors && !def.retired && def.layer === 'object' && def.footprint.w === 1 && def.footprint.h === 1).map(def => def.id);
            // Every cell once, each with the next piece; a few at a time, as the bag has room.
            const { placed, refused } = await page.evaluate(async ids => {
                const api = (window as any).__pmdTestApi;
                const editor = api.homeEditor;
                const refused = new Set<string>();
                let placed = 0;
                for (let cell = 0; cell < 49; cell += 7) {
                    const row = Array.from({ length: 7 }, (_, x) => ids[(cell + x) % ids.length]);
                    for (const id of row) await api.addToBag(id, 1);
                    if (!(await editor.open())) { refused.add('the editor'); break; }
                    for (let i = 0; i < 4 && editor.state().roomId !== 'yard'; i++) editor.room(i);
                    for (const [x, id] of row.entries()) {
                        editor.select(id);
                        editor.cursor(x, cell / 7);
                        if (!(await editor.place())) refused.add(String(editor.state().announcement));
                    }
                    placed = editor.state().placed.length;
                    editor.close();
                }
                return { placed, refused: [...refused] };
            }, pieces);
            console.log(`pieces in the yard: ${placed}; refused: ${refused.join(', ')}`);
            await campUp(page);
            await page.waitForTimeout(6000); // COMMAND: the pieces' models land.
            await take(`Plot in 3D, ${placed} pieces`);
            await plotToSquare(page);
            await waitForHub(page);
            await take('Square, after');
            await enterPlot(page);
            await campUp(page);
            await waitForPlayerControl(page);
            await page.waitForTimeout(6000);
            await take('Plot in 3D, second visit');
            await plotToSquare(page);
            await waitForHub(page);
            await take('Square, after the second');
        } else {
            const yard = Object.values(FURNITURE_REGISTRY).filter(def => def.outdoors && !def.retired).slice(0, 12).map((def, i) => ({ furnitureId: def.id, instanceId: `v-${i}`, x: (i % 4) * 2, y: Math.floor(i / 4) * 2, rot: 0, layer: 'object' }));
            const body = VisitHomeResponseSchema.parse({
                owner: { userId: 42, teamName: 'Team Bidoof', alias: 'Brave Bidoof #42', aliasAvatar: 'Bidoof', leaderSpecies: 'Bidoof', rankTier: 1 },
                layout: { tier: 2, terrain: 'spring', house: 'house', visibility: 'public',
                    rooms: [{ id: 'main', w: 12, h: 8, placed: [] }, { id: 'yard', w: 7, h: 7, placed: yard }],
                    residents: ['Bidoof', 'Snorlax', 'Gyarados', 'Arcanine'].map(species => ({ species, shiny: false })), teamName: 'Team Bidoof',
                    leaderSpecies: 'Bidoof', badge: '', rankTier: 1, updatedAt: '2026-10-14T00:00:00Z' },
                updatedAt: '2026-10-14T00:00:00Z',
            });
            await page.route('**/api/pmd/homes/42', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }));
            await enterPlot(page);
            await campUp(page);
            await waitForPlayerControl(page);
            await take('Own plot in 3D');
            for (let n = 1; n <= 3; n++) {
                await page.evaluate(() => { void (window as any).__pmdTestApi.visitHome('async:42'); });
                await standingOn(page, 'spring');
                await campUp(page);
                await standingOn(page, 'spring');
                await take(`Someone else's home, visit ${n}`);
                await page.evaluate(() => (window as any).__pmdTestApi.leaveHomeVisit());
                await standingOn(page, 'forest');
                await campUp(page);
                await standingOn(page, 'forest');
                await take(`Own plot again, ${n}`);
            }
            await plotToSquare(page);
            await waitForHub(page);
            await take('Square, after');
        }
        const snapshot = process.env['PMD_MEMORY_SNAPSHOT'];
        if (snapshot) {
            const file = createWriteStream(snapshot);
            cdp.on('HeapProfiler.addHeapSnapshotChunk', ({ chunk }) => file.write(chunk));
            await cdp.send('HeapProfiler.takeHeapSnapshot', {});
            await new Promise(done => file.end(done));
        }
        console.log('largest at the end', JSON.stringify(rows.at(-1)?.largest));
        // What the last square holds that the first did not, summed by family: whose the growth is.
        const families = new Map<string, { bytes: number; count: number }>();
        for (const texture of held.filter(t => !atFirst.has(t.key))) {
            const family = texture.key.replace(/_\d{4}_.*$/, '_<dex>').replace(/[0-9a-f]{8}-[0-9a-f-]{27}/, '<uuid>').replace(/\d+/g, '#').split(/[/:]/).slice(0, 3).join(':');
            const sum = families.get(family) ?? { bytes: 0, count: 0 };
            families.set(family, { bytes: sum.bytes + texture.bytes, count: sum.count + 1 });
        }
        console.log('new since the first row', [...families].sort((a, b) => b[1].bytes - a[1].bytes).slice(0, 40).map(([k, v]) => `${k} ×${v.count} ${mb(v.bytes)}`).join(', '));
        console.log('held at the end', held.sort((a, b) => b.bytes - a.bytes).slice(0, 40).map(t => `${t.key} ${mb(t.bytes)}`).join(', '));
    } finally {
        const table = [
            '| At | JS heap | Typed arrays | Textures | Pokémon sheets | Species held | GL + render buffers | Drawing buffers (contexts) | 2D canvases | Images | Layers | Sounds | Peak counted |',
            '|---|---|---|---|---|---|---|---|---|---|---|---|---|',
            ...rows.map(r => `| ${r.at} | ${mb(r.heap)} | ${mb(r.arrays)} | ${mb(r.textureBytes)} (${r.textures}) | ${r.sheetMb.toFixed(1)} | ${r.speciesHeld} | ${mb(r.bufferBytes + r.renderbufferBytes)} | ${mb(r.drawingBufferBytes)} (${r.contexts}) | ${mb(r.canvasBytes)} (${r.canvases}) | ${mb(r.imageBytes)} (${r.images}) | ${mb(r.layerBytes)} | ${mb(r.soundBytes)} (${r.sounds}) | ${mb(r.peakBytes)} |`),
        ].join('\n');
        console.log(`\nTown and home, ${PART}, MiB (${VIEWPORT.width}×${VIEWPORT.height} @${DPR}x):\n${table}\n`);
        await testInfo.attach('town-home-memory.md', { body: table, contentType: 'text/markdown' });
        await browser.close();
    }
});

const CROWD_SPECIES = ['Bulbasaur', 'Charizard', 'Blastoise', 'Butterfree', 'Pidgeot', 'Arbok', 'Raichu', 'Sandslash', 'Nidoking', 'Clefable', 'Ninetales', 'Wigglytuff',
    'Vileplume', 'Parasect', 'Venomoth', 'Dugtrio', 'Persian', 'Golduck', 'Primeape', 'Arcanine', 'Poliwrath', 'Alakazam', 'Machamp', 'Victreebel', 'Tentacruel', 'Golem',
    'Rapidash', 'Slowbro', 'Magneton', 'Dodrio', 'Dewgong', 'Muk', 'Cloyster', 'Gengar', 'Onix', 'Hypno', 'Kingler', 'Electrode', 'Exeggutor', 'Marowak', 'Hitmonlee',
    'Hitmonchan', 'Lickitung', 'Weezing', 'Rhydon', 'Chansey', 'Tangela', 'Kangaskhan', 'Seadra', 'Seaking', 'Starmie', 'Scyther', 'Jynx', 'Electabuzz', 'Magmar', 'Pinsir',
    'Tauros', 'Gyarados', 'Lapras', 'Ditto', 'Vaporeon', 'Jolteon', 'Flareon', 'Porygon', 'Omastar', 'Kabutops', 'Aerodactyl', 'Snorlax', 'Dragonite', 'Meganium',
    'Typhlosion', 'Feraligatr', 'Furret', 'Noctowl', 'Ledian', 'Ariados', 'Crobat', 'Lanturn', 'Togetic', 'Xatu'];
