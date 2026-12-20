/**
 * The link preview (`public/og-image.png`, 1200x630): the game's own square
 * at night with a crowd standing in it, the title screen's wordmark over it.
 * And Whiscash Pond's lake at night as the second candidate. See README.md
 * in this folder.
 *
 *   pnpm run e2e:build      # once, and after any change to src/
 *   pnpm run og:image       # → scripts/og-image/out/og-plaza.png, og-fishing.png
 *
 * Options: `--only plaza|fishing`, `--publish plaza|fishing` (copy that card
 * to public/og-image.png, the one every link shows), `--build <dir>`
 * (another built app).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { APP_DIR, launchBrowser, loadChromium, nextFrames, openClient, serveStatic, sleep, until } from '../title-capture/lib.mjs';
import { CARD, LAYOUT, SAFE_MARGIN, TAGLINE, composeInPage } from './compose.mjs';
import { toPalettePng } from './palette-png.mjs';
import { SQUARE_V5_PREFIX, liveSquareV5Files } from '../lib/square-v5-live.mjs';
import { CROWD, NIGHT_HOUR, PLAZA_FRAME, PLAZA_ZOOM, placementProblems, screenRect, WALKER } from './crowd.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, 'out');
const CDN = 'https://assets.tahatime.com';
/** The live square's contract (the hashed name its manifest gives): its colliders and stations are what the crowd is checked against. */
const squareContractUrl = async () => `${CDN}/${SQUARE_V5_PREFIX}/${(await liveSquareV5Files(CDN)).contract}`;
/** The title screen's wordmark (`BOOT_WORDMARK_2X`, title-registry.ts). */
const WORDMARK = `${CDN}/feature/ui/wordmark@2x.png`;
/** Beats spent before Play, so no cutscene owns the square (`HUB_ENTRY_BEATS`, e2e/helpers/boot.ts). */
const BEATS = ['act1.tutorial', 'square.chat'];
/** What a card should stay under: every crawler of every shared link fetches it. */
const MAX_BYTES = 300 * 1024;
/** The lake's shot: rendered at twice the card, then halved (a 3D view, so this is its anti-aliasing). */
const LAKE_DPR = 2;

const { values: args } = parseArgs({
    // `pnpm run og:image -- --publish plaza` hands the script the `--` too.
    args: process.argv.slice(2).filter(arg => arg !== '--'),
    options: {
        only: { type: 'string' },
        publish: { type: 'string' },
        build: { type: 'string', default: join(APP_DIR, 'dist', 'apps', 'pmd-online-e2e', 'browser') },
    },
});

const log = (...parts) => console.log('[og-image]', ...parts);

async function fetchBytes(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
}

const dataUrl = (bytes, type) => `data:${type};base64,${bytes.toString('base64')}`;

/** Everything but the given canvas hidden: the shot is of the world, never the HUD. */
async function showOnly(page, canvasSelector) {
    await page.addStyleTag({
        content: `body * { visibility: hidden !important; } ${canvasSelector} { visibility: visible !important; }`,
    });
}

/**
 * The staged crowd, standing where `CROWD` says. Presence on the wire is in
 * the shipped square's px and the live square maps it (`square-presence.ts`),
 * so each ghost is staged, read back where it was drawn, and moved by the
 * difference until it stands within a quarter pixel of its spot.
 */
async function stageCrowd(page) {
    const wire = CROWD.map(member => ({ x: member.x, y: member.y }));
    const stage = () =>
        page.evaluate(
            ([crowd, points]) => {
                crowd.forEach((member, i) =>
                    window.__pmdTestApi.stagePeer({
                        // No name: a label over every head would be the HUD again.
                        name: '',
                        peerId: `og-${i}`,
                        species: member.species,
                        x: points[i].x,
                        y: points[i].y,
                        dir: member.dir,
                    }),
                );
            },
            [CROWD, wire],
        );
    for (let round = 0; round < 6; round++) {
        await stage();
        await until(
            page,
            count => {
                const ghosts = window.__pmdTestApi.hubGhosts();
                return ghosts.length === count && ghosts.every(g => g.anim && !g.walking);
            },
            { arg: CROWD.length, label: 'the crowd drawn', timeout: 90_000 },
        );
        const drawn = await page.evaluate(() => window.__pmdTestApi.hubGhosts());
        let worst = 0;
        CROWD.forEach((member, i) => {
            const ghost = drawn.find(g => g.peerId === `og-${i}`);
            const dx = member.x - ghost.targetX;
            const dy = member.y - ghost.targetY;
            worst = Math.max(worst, Math.hypot(dx, dy));
            wire[i] = { x: wire[i].x + dx, y: wire[i].y + dy };
        });
        if (worst < 0.25) return;
        log(`crowd round ${round}: furthest ghost ${worst.toFixed(2)} px off its spot`);
    }
    throw new Error('the crowd did not settle on its spots');
}

async function shootPlaza(browser, url) {
    const contract = JSON.parse((await fetchBytes(await squareContractUrl())).toString('utf8'));
    const problems = placementProblems(contract, CROWD);
    if (problems.length > 0) throw new Error(`the crowd breaks the square's rules:\n  ${problems.join('\n  ')}`);

    const { context, page } = await openClient(browser, url, { starter: WALKER.species, beats: BEATS, log });
    try {
        await showOnly(page, 'canvas');
        await page.evaluate(hour => window.__pmdLighting.setHour(hour), NIGHT_HOUR);
        await page.evaluate(([x, y]) => window.__pmdTestApi.placeWalker(x, y), [WALKER.x, WALKER.y]);
        await until(
            page,
            () => {
                const report = window.__pmdTestApi.squareTownsfolk();
                return !!report && report.standing.length === report.expected.length;
            },
            { label: "the square's townsfolk", timeout: 90_000 },
        );
        const townsfolk = await page.evaluate(() => window.__pmdTestApi.squareTownsfolk().standing);
        const crowded = placementProblems(contract, CROWD, { standing: townsfolk.map(({ id, x, y }) => ({ id, x, y, size: 'medium' })) });
        if (crowded.length > 0) throw new Error(`the crowd stands on the square's townsfolk:\n  ${crowded.join('\n  ')}`);
        await stageCrowd(page);

        const cx = PLAZA_FRAME.x + PLAZA_FRAME.width / 2;
        const cy = PLAZA_FRAME.y + PLAZA_FRAME.height / 2;
        await page.evaluate(
            ([x, y, zoom]) => window.__pmdTestApi.cameraFly({ fromX: x, fromY: y, toX: x, toY: y, zoom, fromZoom: zoom, ms: 0, refollow: false }),
            [cx, cy, PLAZA_ZOOM],
        );
        // COMMAND: the arrival's fade and the ghosts' first idle frames; nothing to wait FOR.
        await sleep(2500);
        await nextFrames(page, 6);
        const camera = await page.evaluate(() => window.__pmdTestApi.cameraFrame());
        if (camera.zoom !== PLAZA_ZOOM) throw new Error(`the camera is at zoom ${camera.zoom}, not ${PLAZA_ZOOM}`);
        const clip = screenRect(PLAZA_FRAME, camera.worldView, camera.zoom);
        if (!clip.exact || clip.width !== CARD.width || clip.height !== CARD.height) {
            throw new Error(`the plaza frame lands on ${JSON.stringify(clip)}: not a whole-pixel ${CARD.width}x${CARD.height}`);
        }
        const prompt = await page.evaluate(() => window.__pmdTestApi.hubStations()?.prompt ?? null);
        if (prompt) throw new Error(`a walk-up prompt is showing (${prompt}): move the walker`);
        const { x, y, width, height } = clip;
        return await page.screenshot({ clip: { x, y, width, height } });
    } finally {
        await context.close();
    }
}

async function shootLake(browser, url) {
    const { context, page } = await openClient(browser, url, {
        starter: WALKER.species,
        beats: BEATS,
        log,
        width: CARD.width,
        height: CARD.height,
        dpr: LAKE_DPR,
        initScript: () =>
            localStorage.setItem('pmd:graphics', JSON.stringify({ v: 1, mode: 'high', limits: { devicePixelRatioCap: 2, fpsCap: 0 } })),
    });
    try {
        await page.evaluate(() => window.__pmdTestApi.openHubStation('pond'));
        await page.waitForSelector('app-lakeside-view canvas', { timeout: 90_000 });
        await until(page, () => Boolean(window.__pmdTestApi.lakeside), { label: 'the lake', timeout: 90_000 });
        await page.evaluate(() => window.__pmdTestApi.lakeside.modelsSettled());
        await page.evaluate(() => window.__pmdTestApi.lakeside.pinStop('night'));
        await showOnly(page, 'app-lakeside-view canvas');
        // The overlay's chrome takes a band of the viewport (and its zoom can
        // leave the canvas a fraction of a px short), so the viewport is grown
        // until the lake's own canvas covers the card, and the card is cut
        // from inside it.
        const canvas = page.locator('app-lakeside-view canvas');
        const covers = b => b.width >= CARD.width && b.height >= CARD.height && b.width < CARD.width + 2 && b.height < CARD.height + 2;
        let box = await canvas.boundingBox();
        for (let round = 0; round < 4 && !covers(box); round++) {
            const viewport = page.viewportSize();
            await page.setViewportSize({
                width: viewport.width + Math.ceil(CARD.width - box.width),
                height: viewport.height + Math.ceil(CARD.height - box.height),
            });
            await nextFrames(page, 4);
            box = await canvas.boundingBox();
        }
        if (!covers(box)) throw new Error(`the lake's canvas is ${box.width}x${box.height}, not ${CARD.width}x${CARD.height}`);
        const clip = { x: Math.ceil(box.x * LAKE_DPR) / LAKE_DPR, y: Math.ceil(box.y * LAKE_DPR) / LAKE_DPR, width: CARD.width, height: CARD.height };
        // COMMAND: the leader's walk onto the jetty and the night's fade.
        await sleep(4000);
        await nextFrames(page, 6);
        return await page.screenshot({ clip, scale: 'device' });
    } finally {
        await context.close();
    }
}

async function compose(browser, shot, assets) {
    const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
    try {
        return await page.evaluate(composeInPage, {
            shot: dataUrl(shot, 'image/png'),
            wordmark: assets.wordmark,
            fonts: assets.fonts,
            card: CARD,
            layout: LAYOUT,
            tagline: TAGLINE,
            margin: SAFE_MARGIN,
        });
    } finally {
        await page.close();
    }
}

/** The lake shot is rendered at `LAKE_DPR`: halve it to the card on a canvas (an average of each 2x2). */
async function halve(browser, shot) {
    const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
    try {
        const png = await page.evaluate(
            async ([src, card]) => {
                const image = new Image();
                await new Promise((ok, fail) => {
                    image.onload = ok;
                    image.onerror = fail;
                    image.src = src;
                });
                const canvas = document.createElement('canvas');
                canvas.width = card.width;
                canvas.height = card.height;
                const ctx = canvas.getContext('2d');
                ctx.imageSmoothingEnabled = true;
                ctx.imageSmoothingQuality = 'high';
                ctx.drawImage(image, 0, 0, card.width, card.height);
                return canvas.toDataURL('image/png');
            },
            [dataUrl(shot, 'image/png'), CARD],
        );
        return Buffer.from(png.split(',')[1], 'base64');
    } finally {
        await page.close();
    }
}

async function main() {
    for (const [flag, value] of [['--only', args.only], ['--publish', args.publish]]) {
        if (value !== undefined && !['plaza', 'fishing'].includes(value)) throw new Error(`${flag} takes plaza or fishing, not ${value}`);
    }
    if (args.publish && args.only && args.only !== args.publish) throw new Error(`--publish ${args.publish} with --only ${args.only} shoots nothing to publish`);
    mkdirSync(OUT, { recursive: true });
    const assets = {
        wordmark: dataUrl(await fetchBytes(WORDMARK), 'image/png'),
        fonts: {
            game: dataUrl(readFileSync(join(APP_DIR, 'public/fonts/pokemon-mystery-dungeon/pokemon-mystery-dungeon.otf')), 'font/otf'),
            fallback: dataUrl(readFileSync(join(APP_DIR, 'public/fonts/PixelOperator.ttf')), 'font/ttf'),
        },
    };
    const chromium = await loadChromium();
    const server = await serveStatic(resolve(args.build));
    const browser = await launchBrowser(chromium);
    try {
        const shots = [];
        if (!args.only || args.only === 'plaza') shots.push(['plaza', () => shootPlaza(browser, server.url)]);
        if (!args.only || args.only === 'fishing') shots.push(['fishing', async () => halve(browser, await shootLake(browser, server.url))]);
        for (const [name, shoot] of shots) {
            const started = Date.now();
            const shot = await shoot();
            writeFileSync(join(OUT, `${name}-shot.png`), shot);
            const card = await compose(browser, shot, assets);
            const file = join(OUT, `og-${name}.png`);
            const png = toPalettePng(Buffer.from(card.png.split(',')[1], 'base64'));
            writeFileSync(file, png);
            log(`${file}: ${Math.round(png.length / 1024)} KB (${((Date.now() - started) / 1000).toFixed(0)} s)`, JSON.stringify(card.boxes));
            if (png.length > MAX_BYTES) log(`!! over ${MAX_BYTES / 1024} KB: link previews may refuse it`);
            if (name === args.publish) {
                writeFileSync(join(APP_DIR, 'public', 'og-image.png'), readFileSync(file));
                log(`published as public/og-image.png`);
            }
        }
    } finally {
        await browser.close();
        server.close();
    }
}

main().catch(error => {
    console.error(error);
    process.exit(1);
});
