/**
 * The Colosseum's Champion screen (doc 64 polish, finding 3), won for real:
 * a run is paid for and its starter picked, the save is moved on to the Final
 * with an army of six and 1,900 P in the purse, and the Final is fought and
 * settled by the game itself. One picture without the double-or-nothing bet
 * and one with it, at one screen size a run:
 *
 *   pnpm run e2e:build
 *   node scripts/capture-colosseum-champion.cjs <build>/browser <out dir> <width>x<height> [2d|3d] [en|es|ja] [with|without]
 *
 * A width under 1000 is a phone: touch, with the on-screen deck pinned.
 * Beside each picture it checks that Continue has the focus, that nothing of
 * the screen is cut off or under a touch control, that Continue is a 44 px
 * target on a phone, and that the lines add up to what was paid. It prints
 * what fails as FAULTS and exits 1. The Final is lost now and then: the save
 * is moved back and it is fought again.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { enterNorth, openApp, bootToHub, waitForPlayerControl } = require('@singularity/pmd-capture/automation');

const ROOT = path.resolve(process.argv[2] || 'dist/apps/pmd-online-e2e/browser');
const OUT = path.resolve(process.argv[3] || 'docs/design/previews/colosseum-champion');
const [WIDTH, HEIGHT] = (process.argv[4] || '1920x1080').split('x').map(Number);
const VIEW = process.argv[5] || '2d';
const LANGUAGE = process.argv[6] || 'en';
/** Both pictures, or only the one named. */
const BETS = { with: [true], without: [false] }[process.argv[7]] ?? [false, true];
const PHONE = WIDTH < 1000;
const PURSE = 1900;
const ARMY = [
    { species: 'Garchomp', from: 'starter' },
    { species: 'Metagross', from: 'recruit' },
    { species: 'Gyarados', from: 'defeated', shiny: true },
    { species: 'Snorlax', from: 'recruit' },
    { species: 'Tyranitar', from: 'recruit' },
    { species: 'Gengar', from: 'recruit' },
];
/** The run's card, pinned: some cards' Finals are nearly out of this army's reach. The bout's own seed stays the game's. */
const CARD_SEED = Number(process.env.CARD_SEED || 26);
const RUN_KEY = 'colosseum.run.v3';

const at = (page, id) => page.locator(`[data-testid="${id}"]`).first();
const state = page => page.evaluate(() => window.__pmdTestApi.colosseumState());

/** Move the saved run on to an unfought Final, with the game shut (`index.html` is left first). */
async function toFinal(page) {
    await page.goto('/i18n/en.json');
    await page.evaluate(async ({ army, purse, key }) => {
        const open = name => new Promise((resolve, reject) => {
            const request = indexedDB.open(name);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        const done = request => new Promise((resolve, reject) => {
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        let moved = 0;
        for (const { name } of await indexedDB.databases()) {
            const db = await open(name);
            if (db.objectStoreNames.contains('docs')) {
                const store = db.transaction('docs', 'readwrite').objectStore('docs');
                for (const doc of await done(store.getAll())) {
                    const saved = doc.settings?.[key];
                    if (!saved) continue;
                    const r = JSON.parse(saved);
                    const { items, endReason, payout, ...run } = r.run;
                    r.run = { ...run, army, bout: 5, hearts: 2, purse, stallSpent: 0, kit: [], over: false };
                    Object.assign(r, { rev: r.rev + 1, paid: false, pick: null, boutRecord: null, stallBought: [], last: { bout: 4, matchupId: 'capture', winner: 'red', outcome: 'win', prize: 700 } });
                    delete r.hopIns;
                    doc.settings[key] = JSON.stringify(r);
                    await done(store.put(doc));
                    moved++;
                }
            }
            db.close();
        }
        if (moved !== 1) throw new Error(`moved ${moved} saved runs, not 1`);
    }, { army: ARMY, purse: PURSE, key: RUN_KEY });
}

/** From the main menu into the arena, standing. */
async function toArena(page) {
    await page.evaluate(() => window.__pmdTestApi.colosseumGate(true));
    await enterNorth(page);
    await waitForPlayerControl(page, 20_000);
    await page.evaluate(() => void window.__pmdTestApi.openDistrictStation('colosseum'));
    await page.waitForFunction(() => window.__pmdTestApi.colosseumState()?.stage === 'ready', undefined, { timeout: 25_000 });
}

/** Fight the Final, with or without the bet; true when it was won. */
async function fightFinal(page, bet) {
    // Pressed by script: the picker and the placement are other tickets' screens on a phone.
    const press = id => at(page, id).evaluate(el => el.click());
    await press('colosseum-to-sand');
    await at(page, 'colosseum-placement').waitFor();
    if (bet) {
        await press('colosseum-place-bet');
        const question = page.locator('app-confirm-dialog');
        // Its yes is the first button.
        await question.locator('button').first().evaluate(el => el.click());
        await question.waitFor({ state: 'detached' });
    }
    await press('colosseum-place-start');
    await page.waitForFunction(() => window.__pmdTestApi.colosseumState().run.sealed, undefined, { timeout: 30_000 });
    const sealed = await state(page);
    if (bet !== (sealed.run.sealed.finalBet === PURSE)) throw new Error(`the bet is ${sealed.run.sealed.finalBet}`);
    return sealed.sealedWinner === 'red';
}

function measure(page, phone) {
    return page.evaluate(isPhone => {
        const faults = [];
        const screen = document.querySelector('[data-testid=colosseum-champion]');
        const box = screen.getBoundingClientRect();
        const go = screen.querySelector('[data-testid=colosseum-continue]');
        if (document.activeElement !== go) faults.push('Continue has no focus');
        if (box.left < -1 || box.top < -1 || box.right > innerWidth + 1 || box.bottom > innerHeight + 1) faults.push('the screen leaves the window');
        // An upright phone under 844 px tall may scroll it: Continue stays in view, which is checked below.
        const short = innerHeight > innerWidth && innerHeight < 844;
        if (!short && screen.scrollHeight > screen.clientHeight + 1) faults.push(`the screen scrolls (${screen.scrollHeight} in ${screen.clientHeight})`);
        for (const el of screen.querySelectorAll('h2, p, .name, dt, dd')) {
            if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline') faults.push(`"${el.textContent}" is cut off`);
        }
        const target = go.getBoundingClientRect();
        if (target.height < (isPhone ? 43.5 : 24)) faults.push(`Continue is ${target.height.toFixed(0)} px tall`);
        const hit = document.elementFromPoint(target.x + target.width / 2, target.y + target.height / 2);
        if (!go.contains(hit)) faults.push(`Continue is under ${hit?.className}`);
        for (const control of document.querySelectorAll('app-touch-controls button, app-touch-controls .stick-base')) {
            const c = control.getBoundingClientRect();
            if (!control.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) || c.width === 0) continue;
            const over = Math.min(c.right, box.right) - Math.max(c.left, box.left) > 1 && Math.min(c.bottom, box.bottom) - Math.max(c.top, box.top) > 1;
            const seen = document.elementFromPoint(c.x + c.width / 2, c.y + c.height / 2);
            if (over && control.contains(seen)) faults.push(`${control.className} lies over the screen`);
        }
        const lines = [...screen.querySelectorAll('dd')].map(dd => Number(dd.textContent.replace(/[^0-9]/g, '')));
        const total = lines.pop();
        if (lines.reduce((a, b) => a + b, 0) !== total) faults.push(`${lines.join(' + ')} is not ${total}`);
        const px = [...screen.querySelectorAll('h2, p, .name, dt, button')].map(el => {
            const scale = el.getBoundingClientRect().height / el.offsetHeight || 1;
            return parseFloat(getComputedStyle(el).fontSize) * scale;
        });
        return { faults, total, smallest: Math.min(...px), box: `${box.width.toFixed(0)}x${box.height.toFixed(0)} at y ${box.top.toFixed(0)}` };
    }, phone);
}

async function main() {
    fs.mkdirSync(OUT, { recursive: true });
    const { createE2eServer } = await import('./e2e-serve.mjs');
    const { CDN_ORIGIN } = await import('./lib/asset-proxy.mjs');
    const port = Number(process.env.PORT || 4300 + (process.pid % 500));
    const server = createE2eServer({ root: ROOT, port, assetUpstream: CDN_ORIGIN });
    await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
    const browser = await chromium.launch();
    let faulty = false;
    const context = await browser.newContext({
        baseURL: `http://localhost:${port}`, viewport: { width: WIDTH, height: HEIGHT }, ...(PHONE ? { isMobile: true, hasTouch: true } : {}),
    });
    await context.addInitScript(phone => {
        if (localStorage.getItem('pmd:ui-settings')) return;
        localStorage.setItem('pmd:ui-settings', JSON.stringify({ v: 1, ...(phone ? { onScreenControls: 'always' } : {}) }));
        localStorage.setItem('pmd:colosseum-renderer', '2d');
        localStorage.setItem('pmd:colosseum-speed', '3');
    }, PHONE);
    const page = await context.newPage();
    page.setDefaultTimeout(20_000);
    page.on('pageerror', error => console.warn('[pageerror]', error.message));
    try {
        await bootToHub(page);
        await page.evaluate(async () => {
            const api = window.__pmdTestApi;
            await api.arrange(async () => {
                // The dojo's Gate, which the arena keeps too.
                for (const beat of ['act1.awakening', 'act1.lugia', 'square.dojo']) await api.markStoryBeat(beat);
                await api.earnMoney(1000);
            });
        });
        await toArena(page);
        await page.evaluate(seed => {
            const real = crypto.getRandomValues.bind(crypto);
            crypto.getRandomValues = array => (array instanceof Int32Array ? array.fill(seed) : real(array));
        }, CARD_SEED);
        await at(page, 'colosseum-start').evaluate(el => el.click());
        await page.locator('[data-testid^="army-picker-offer-"]').first().evaluate(el => el.click());
        await at(page, 'army-picker-confirm').evaluate(el => el.click());
        await page.waitForFunction(() => window.__pmdTestApi.colosseumState().run?.army.length === 1);
        for (const bet of BETS) {
            for (let tries = 1; ; tries++) {
                await toFinal(page);
                // The boot helper reads the menu in English, so the language is picked after the first boot.
                await page.evaluate(language => {
                    localStorage.setItem('pmd:ui-settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('pmd:ui-settings')), language }));
                    localStorage.setItem('pmd:colosseum-renderer', '2d');
                    localStorage.setItem('pmd:colosseum-speed', '3');
                }, LANGUAGE);
                await openApp(page);
                await page.getByRole('option').first().click();
                await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'HubWorldScene', undefined, { timeout: 40_000 });
                await toArena(page);
                if (await fightFinal(page, bet)) {
                    console.log(`won Final ${tries} on card ${CARD_SEED}`);
                    break;
                }
                if (tries === 15) throw new Error('fifteen Finals lost: this card is too hard, run it again');
            }
            await at(page, 'colosseum-champion').waitFor({ timeout: 90_000 });
            if (VIEW === '3d') {
                await at(page, 'colosseum-view-toggle').evaluate(el => el.click());
                await at(page, 'colosseum-3d-canvas').waitFor();
                await at(page, 'colosseum-continue').evaluate(el => el.focus());
            }
            // COMMANDS: the lines coming in and the camera's move to the gong (longer in 3D without a graphics card).
            await page.waitForTimeout(VIEW === '3d' ? 9000 : 2600);
            const { faults, total, smallest, box } = await measure(page, PHONE);
            const name = `${bet ? 'with' : 'without'}-bet-${WIDTH}x${HEIGHT}${VIEW === '3d' ? '-3d' : ''}${LANGUAGE === 'en' ? '' : `-${LANGUAGE}`}.png`;
            await page.screenshot({ path: path.join(OUT, name) });
            const paid = (await state(page)).run.payout;
            if (paid !== total) faults.push(`the screen says ${total}, the run paid ${paid}`);
            console.log(`${name}: ${box}, smallest text ${smallest.toFixed(1)} px, ${total} P: ${faults.length ? `FAULTS\n    ${faults.join('\n    ')}` : 'clear'}`);
            faulty ||= faults.length > 0;
        }
    } catch (error) {
        await page.screenshot({ path: path.join(require('node:os').tmpdir(), `champion-fault-${WIDTH}x${HEIGHT}.png`) }).catch(() => undefined);
        throw error;
    } finally {
        await browser.close();
        server.close();
        server.closeAllConnections?.();
    }
    process.exit(faulty ? 1 : 0);
}

main().catch(error => {
    console.error(error);
    process.exit(1);
});
