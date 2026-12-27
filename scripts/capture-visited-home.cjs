/**
 * What a visitor finds behind somebody's door (`homeToVisit`, owner
 * 2026-12-27): real visits, in at the door, each home answered by a stub of
 * `GET /pmd/homes/:id`, or an authored neighbor. Fails when a visit ends in
 * the old rooms (`HomeRoomScene`) or in no room at all.
 *
 *   node scripts/capture-visited-home.cjs [url] <outDir> [case...] [--preset=low] [--size=1280x720] [--out=2] [--talk]
 *
 * Cases: `old-0` … `old-4` (published before there was a `pack`, by tier),
 * `empty` and `broken` (its `pack` has nothing in it, or rooms on top of each
 * other), `bidoof`, `chansey`, `boarded`; default all. `--packs=<file.json>`
 * shows homes that are being drawn up instead: `{ "<name>": <HomePack> }`,
 * and those names are then cases.
 *
 * `--out` zooms that many steps out. `--talk` clicks whoever of the residents
 * is in view until one says a line, and shoots that too (`<case>-talk.png`).
 * About a minute for the boot and one visit under a software renderer, half of
 * that for each more: split the cases over two or three runs at once. The camp
 * is drawn in 2D meanwhile (`--camp=3d` for the real one).
 *
 * The furniture packs must be on: `pnpm run dev` (`http://localhost:4201`)
 * has them, and their files, which that build asks this computer's pack
 * server for, are answered here from the CDN. Writes `<case>.png`.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const auto = require('@singularity/pmd-capture/automation');

const argv = process.argv.slice(2);
const flag = (name, usual) => argv.find(each => each.startsWith(`--${name}=`))?.slice(name.length + 3) ?? usual;
const words = argv.filter(each => !each.startsWith('--'));
const BASE = /^https?:/.test(words[0] ?? '') ? words.shift() : 'http://localhost:4201';
const OUT = path.resolve(words.shift() ?? '.');
const DRAFTS = flag('packs') ? JSON.parse(fs.readFileSync(flag('packs'), 'utf8')) : {};
const [WIDTH, HEIGHT] = flag('size', '1280x720').split('x').map(Number);
const PACKS_CDN = 'https://assets.tahatime.com/packs/v1/';
const LONG = 120_000;

const room = (id, w, h) => ({ id, w, h, placed: id === 'main' ? [{ furnitureId: 'crate', instanceId: 'old-crate', x: 1, y: 1, rot: 0, layer: 'object' }] : [] });
const home = (tier, pack) => ({
    tier, terrain: 'forest', house: 'house', visibility: 'public', teamName: 'Team Marill', leaderSpecies: 'Marill', badge: '', rankTier: 1, updatedAt: '2026-10-14T00:00:00Z',
    rooms: tier === 0 ? [{ id: 'tent', w: 6, h: 5, placed: [] }] : [room('main', 12, 8), room('yard', 7, 7)],
    residents: tier === 0 ? [] : [{ species: 'Bidoof', shiny: false }, { species: 'Marill', shiny: true }].slice(0, tier),
    ...(pack && { pack }),
});
const oneRoom = (id, x) => ({ id, x, z: 0, w: 6, d: 5, kind: 'livingRoom', floor: 164, looks: { left: 269, back: 269, right: 269, front: 269 } });
const HOMES = {
    ...Object.fromEntries([0, 1, 2, 3, 4].map(tier => [`old-${tier}`, home(tier)])),
    empty: home(2, { rooms: [oneRoom(1, 0)], ways: {}, pieces: [] }),
    broken: home(2, { rooms: [oneRoom(1, 0), oneRoom(2, 1)], ways: {}, pieces: [] }),
    ...Object.fromEntries(Object.entries(DRAFTS).map(([name, pack]) => [name, home(pack.rooms.length > 2 ? 2 : 1, pack)])),
};
const CASES = words.length ? words : flag('packs') ? Object.keys(DRAFTS) : [...Object.keys(HOMES), 'bidoof', 'chansey', 'boarded'];

/** Reads whatever is said on, until `done`. */
async function dismissStory(page, done) {
    const next = page.locator('app-story-text-dialog button.ready').first();
    do {
        if (await next.isVisible().catch(() => false)) await next.press('Enter', { timeout: 2000 }).catch(() => undefined);
        await page.waitForTimeout(150);
    } while (!(await done()));
}

/** One game for all the cases: its boot is most of what a visit costs. */
async function start(context) {
    const page = await context.newPage();
    page.on('pageerror', error => console.log('pageerror', error.message));
    await page.route('**/api/pmd/homes/*', route => {
        const userId = Number(new URL(route.request().url()).pathname.split('/').at(-1));
        const layout = HOMES[Object.keys(HOMES)[userId - 1]];
        return route.fulfill(layout ? { contentType: 'application/json', body: JSON.stringify({ owner: { userId, teamName: 'Team Marill', alias: 'Brave Marill', aliasAvatar: 'Marill', leaderSpecies: 'Marill', rankTier: 1 }, layout, updatedAt: layout.updatedAt }) } : { status: 404, body: '{}' });
    });
    await auto.bootToHub(page, {});
    await page.evaluate(async () => {
        const api = window.__pmdTestApi;
        await api.markStoryBeat('square.plot');
        await api.markStoryBeat('home.arrival');
        await api.openPlot();
    });
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'PlotScene' && !!window.__pmdTestApi.plotBase()?.door, undefined, { timeout: LONG });
    return page;
}

async function visit(page, name) {
    const began = Date.now();
    let visited = null;
    const key = HOMES[name] ? `async:${Object.keys(HOMES).indexOf(name) + 1}` : `model:${name}`;
    const visiting = (async () => {
        // The stage may still be loading: a visit asked for before it stands answers with none.
        while (visited?.status !== 'ready') visited = await page.evaluate(each => window.__pmdTestApi.visitHome(each), key);
    })();
    let arrived = false;
    void visiting.then(() => { arrived = true; }, () => { arrived = true; });
    await dismissStory(page, () => arrived);
    await visiting;
    // The line a visit arrives on comes once the host's camp is up.
    const line = page.locator('app-story-text-dialog');
    await line.waitFor({ state: 'visible', timeout: 8000 }).catch(() => undefined);
    await dismissStory(page, async () => !(await line.isVisible()));
    const canvas = page.getByTestId('pack-room-canvas');
    for (let tries = 0; tries < 40 && !(await canvas.isVisible()); tries++) {
        await page.evaluate(() => window.__pmdTestApi.openDistrictStation('door'));
        await canvas.waitFor({ state: 'visible', timeout: 5000 }).catch(() => undefined);
        const scene = await page.evaluate(() => window.__pmdTestApi.currentScene());
        if (scene !== 'PlotScene') throw new Error(`${name}: the door led to ${scene}`);
    }
    await page.waitForFunction(() => document.querySelector('app-room-cover') && !document.querySelector('app-room-cover').hasAttribute('data-covering'), undefined, { timeout: LONG });
    // The furniture comes in after the walls, and who lives there after that.
    await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => undefined);
    for (let i = 0; i < Number(flag('out', '0')); i++) await page.getByRole('button', { name: /zoom out/i }).first().click();
    await page.waitForTimeout(3000);
    await page.screenshot({ path: path.join(OUT, `${name}.png`), timeout: LONG });
    console.log(name, 'shown:', await page.getByTestId('pack-room-status').innerText().catch(() => ''), '|', await canvas.getAttribute('aria-label'), `${Math.round((Date.now() - began) / 1000)}s`);
    if (argv.includes('--talk')) {
        const said = page.locator('app-story-text-dialog');
        const { width, height } = page.viewportSize();
        // Nobody says where they stand: a press on the floor only walks there.
        for (let i = 0; i < 60 && !(await said.isVisible()); i++) {
            await page.mouse.click(width * (0.3 + (i % 10) * 0.045), height * (0.35 + Math.floor(i / 10) * 0.07));
            await page.waitForTimeout(200);
        }
        if (!(await said.isVisible())) throw new Error(`${name}: nobody in there talks`);
        await page.locator('app-story-text-dialog button.ready').waitFor({ timeout: LONG });
        console.log(name, 'says:', (await said.innerText()).trim());
        await page.screenshot({ path: path.join(OUT, `${name}-talk.png`), timeout: LONG });
        await dismissStory(page, async () => !(await said.isVisible()));
    }
    await page.getByTestId('visit-out').click({ timeout: LONG });
    await canvas.waitFor({ state: 'detached', timeout: LONG });
    await page.evaluate(() => window.__pmdTestApi.leaveHomeVisit());
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    try {
        const context = await browser.newContext({ baseURL: BASE, viewport: { width: WIDTH, height: HEIGHT }, reducedMotion: 'reduce' });
        await context.addInitScript(`try { localStorage.setItem('pmd:graphics', JSON.stringify({ v: 1, mode: '${flag('preset', 'low')}' })); localStorage.setItem('pmd:camp-renderer-v2', '${flag('camp', '2d')}'); } catch {}`);
        await context.route('http://localhost:8098/**', async route => {
            const answer = await fetch(PACKS_CDN + new URL(route.request().url()).pathname.slice(1));
            await route.fulfill({ status: answer.status, contentType: answer.headers.get('content-type') ?? undefined, body: Buffer.from(await answer.arrayBuffer()) });
        });
        const page = await start(context);
        for (const name of CASES) await visit(page, name);
    } finally {
        await browser.close();
    }
})().catch(error => {
    console.error(error);
    process.exit(1);
});
