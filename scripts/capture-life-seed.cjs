/**
 * The Life Seed's picture, the previews (docs/art/orders/2026-12-04-berry-seed-icons.md,
 * row 15): the seed sprite it could take from the art we have, and three
 * recolors, on one sheet at 1x, at 3x and in the bag's own rows. The owner
 * picked D, the rose, on 2026-12-24; it is staged as
 * `docs/art/life-seed/cdn/item/Seed_Life.None.png`. The bag rows are the
 * built game's, with the Life Seed row's `<img>` pointed at the candidate in
 * the page.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &     # 4201
 *   node scripts/capture-life-seed.cjs [http://localhost:4201]
 *
 * It writes `docs/design/previews/life-seed/`: `sheet.png`, and the three
 * recolors as 16x16 PNGs, ready to upload. A recolor swaps the five colors
 * of `item/Seed_Blue.None.png` one for one, so its outline and shading are
 * the seed sprite's own.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { PNG } = require('pngjs');
const { openApp, playFromMenu, enterDungeon } = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://localhost:4201';
const CDN = process.env.ASSET_BASE_URL || 'https://assets.tahatime.com';
const OUT = path.join(__dirname, '..', 'docs', 'design', 'previews', 'life-seed');

/** `Seed_Blue`'s colors: body, shade, shine, light, glint. */
const SEED_BLUE = ['1898d8', '0060b0', 'f0f0f0', 'c0d0d0', '88d8f0'];

const CHOICES = [
    { id: 'now', title: 'Today: blue', note: 'The same picture as the Heal Seed', cdn: 'Seed_Blue' },
    { id: 'A', title: 'A: Pink', note: 'Explorers of Sky art, already online. The Cherubi Seed wears it too', cdn: 'Seed_Pink' },
    { id: 'B', title: 'B: Teal', note: 'New recolor', file: 'Seed_Life_Teal', colors: ['10a890', '006058', 'f0f0f0', 'a8f0d8', '50d8c0'] },
    { id: 'C', title: 'C: Sprout', note: 'New recolor: green with a pink shine', file: 'Seed_Life_Sprout', colors: ['48b070', '186848', 'f0f0f0', 'f090b0', 'f8b8c8'] },
    { id: 'D', title: 'D: Rose', note: 'New recolor', file: 'Seed_Life_Rose', colors: ['e03878', '900048', 'f0f0f0', 'f8b0c8', 'f87098'] },
];

/** The bag, in the order it lists: the Life Seed among the seeds it must read apart from. */
const ITEMS = ['life_seed', 'heal_seed', 'eyedrop_seed', 'warp_seed', 'blast_seed', 'joy_seed', 'reviver_seed', 'cherubi_seed'];

const BEATS = ['square.pond', 'act1.awakening', 'act1.tutorial', 'square.chat-intro'];

async function sprite(name) {
    const response = await fetch(`${CDN}/item/${name}.None.png`);
    if (!response.ok) throw new Error(`item/${name}.None.png answered ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
}

function recolor(source, colors) {
    const png = PNG.sync.read(source);
    for (let i = 0; i < png.data.length; i += 4) {
        const at = SEED_BLUE.indexOf(png.data.subarray(i, i + 3).toString('hex'));
        if (png.data[i + 3] && at >= 0) Buffer.from(colors[at], 'hex').copy(png.data, i);
    }
    return PNG.sync.write(png);
}

const uri = png => `data:image/png;base64,${png.toString('base64')}`;

/** The dungeon's Items page, once per choice, cropped to its rows. */
async function bagShots(browser, choices) {
    const context = await browser.newContext({ baseURL: BASE, viewport: { width: 1920, height: 1080 } });
    const page = await context.newPage();
    page.on('pageerror', error => console.warn('[pageerror]', error.message));
    await openApp(page);
    await playFromMenu(page, { beats: BEATS });
    await enterDungeon(page, 'tiny-woods', { seed: 2211 });
    await page.locator('app-dungeon-status-panel').first().waitFor({ state: 'visible', timeout: 30_000 });
    await page.waitForFunction(() => window.__pmdTestApi.dungeonState().phase === 'player', null, { timeout: 30_000 });
    await page.evaluate(ids => ids.forEach(id => window.__pmdTestApi.addToRunInventory(id, 1)), ITEMS);
    const menu = page.locator('app-dungeon-ground-menu .ground-menu');
    await page.keyboard.press('i');
    await menu.locator('.menu-scroll').waitFor({ state: 'visible', timeout: 10_000 });
    const art = menu.locator('app-bag-row[data-item="life_seed"] img');
    await art.waitFor({ state: 'visible', timeout: 20_000 });
    const shots = [];
    for (const choice of choices) {
        await page.evaluate(async src => {
            const images = [...document.querySelectorAll('[data-item="life_seed"] img')];
            for (const img of images) img.src = src;
            await Promise.all([...document.querySelectorAll('.ground-menu img')].map(img => img.decode().catch(() => null)));
            await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
        }, choice.uri);
        // Down to the last row: the empty rows and the item box below say nothing more about the picture.
        const top = await menu.boundingBox();
        const last = await menu.locator('app-bag-row').last().boundingBox();
        shots.push(await page.screenshot({ clip: { ...top, height: last.y + last.height + 12 - top.y } }));
    }
    await context.close();
    return shots;
}

function sheetHtml(choices) {
    const cards = choices.map(c => `
        <section>
            <h2>${c.title}</h2><p>${c.note}</p>
            <div class="sizes">
                <figure><img src="${c.uri}" width="16" height="16"><figcaption>1x</figcaption></figure>
                <figure><img src="${c.uri}" width="48" height="48"><figcaption>3x</figcaption></figure>
            </div>
            <img class="bag" src="${uri(c.bag)}">
        </section>`).join('');
    return `<!doctype html><style>
        body { margin: 0; padding: 24px; width: max-content; background: #1c2436; color: #fff; font: 16px 'Liberation Sans', sans-serif; }
        h1 { margin: 0 0 16px; font-size: 24px; } h2 { margin: 0; font-size: 20px; } p { margin: 4px 0 12px; }
        main { display: grid; grid-template-columns: repeat(3, max-content); gap: 24px; }
        section { padding: 16px; background: #30405a; width: min-content; }
        .sizes { display: flex; gap: 32px; align-items: end; height: 76px; margin-bottom: 12px; }
        figure { margin: 0; text-align: center; } figcaption { margin-top: 6px; font-size: 14px; }
        img { image-rendering: pixelated; } .bag { display: block; }
    </style><h1>Life Seed: its own picture (previews, nothing in the game has changed)</h1><main>${cards}</main>`;
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const blue = await sprite('Seed_Blue');
    const choices = [];
    for (const choice of CHOICES) {
        const png = choice.cdn ? await sprite(choice.cdn) : recolor(blue, choice.colors);
        if (choice.file) fs.writeFileSync(path.join(OUT, `${choice.file}.png`), png);
        choices.push({ ...choice, uri: uri(png) });
    }
    const browser = await chromium.launch({ args: ['--mute-audio', '--disable-dev-shm-usage'] });
    try {
        const shots = await bagShots(browser, choices);
        const page = await browser.newPage({ viewport: { width: 2400, height: 1400 } });
        await page.setContent(sheetHtml(choices.map((c, i) => ({ ...c, bag: shots[i] }))));
        await page.locator('body').screenshot({ path: path.join(OUT, 'sheet.png') });
        console.log('wrote', path.join(OUT, 'sheet.png'));
    } finally {
        await browser.close();
    }
})();
