'use strict';
/**
 * Getting a browser into Spinda's Café and around it, for the captures
 * (`capture-cafe-menus.cjs`, `capture-cafe-screens.cjs`): the boot over a
 * save whose kitchen lesson is worked, a day's doors opening, the solo
 * pause, and the way out and in again. Every wait is on the game's state.
 */
const { bootToHub, enterNorth, requirePlayerPos, waitForHub, waitForPlayerControl } = require('@singularity/pmd-capture/automation');

/** Any one step of the walk, at most: a step that takes longer is stuck. */
const WAIT_MS = 20_000;

/** The kitchen's phase is one of `wanted`. */
const phase = async (page, wanted, timeout = WAIT_MS) => {
    await page.waitForFunction(want => want.includes(window.__pmdTestApi.restaurantState()?.phase), wanted, { timeout });
};

/** Every picture on the page has arrived (or failed), and two frames have been drawn. */
async function settle(page) {
    // The café's music and presence keep a connection busy now and then: a bound, not a must.
    await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => undefined);
    await page.evaluate(async () => {
        await Promise.all([...document.images].map(img => img.complete || new Promise(r => { img.onload = img.onerror = r; })));
        // ...and the dialog has come to rest at its height.
        for (let i = 0; i < 90 && document.querySelector('app-pmd-dialog-frame[data-settling]'); i++) await new Promise(r => requestAnimationFrame(r));
        for (let i = 0; i < 2; i++) await new Promise(r => requestAnimationFrame(r));
    });
}

/** The top dialog's scroller, one screen on; false at its end. */
const scrollOn = () => {
    const el = [...document.querySelectorAll('.cdk-overlay-container [data-pmd-scroll-region]')].pop();
    if (!el) return false;
    const from = el.scrollTop;
    el.scrollTop += el.clientHeight * 0.88;
    return el.scrollTop > from + 2;
};

/** Past the day's card (any key), into the service. */
async function openDoors(page) {
    await page.waitForFunction(() => window.__pmdTestApi.restaurantState()?.run, undefined, { timeout: WAIT_MS });
    const card = page.locator('app-restaurant-day-card .card');
    await card.waitFor({ timeout: 5000 }).catch(() => undefined);
    for (let i = 0; i < 20 && (await card.count()); i++) {
        await page.keyboard.press('Space');
        await card.waitFor({ state: 'detached', timeout: 1500 }).catch(() => undefined);
    }
    await phase(page, ['service']);
}

/** The solo pause, by a real Escape held until the scene has read it. */
async function openPause(page) {
    const pause = page.locator('app-restaurant-pause');
    for (let i = 0; i < 10 && !(await pause.count()); i++) {
        await page.keyboard.down('Escape');
        await pause.waitFor({ timeout: 1500 }).catch(() => undefined);
        await page.keyboard.up('Escape');
    }
    await pause.waitFor({ timeout: WAIT_MS });
}

/** In through the Guild Grounds' door: the title card is up. */
async function walkIn(page) {
    await requirePlayerPos(page, 'the Guild Grounds');
    await page.evaluate(() => void window.__pmdTestApi.openDistrictStation('restaurant'));
    await page.locator('app-restaurant-title').waitFor({ timeout: WAIT_MS });
}

/** Out to the grounds by the pause's last row, and in again. */
async function leave(page) {
    await page.locator('app-restaurant-pause .menu button').last().click();
    const ask = page.locator('.cdk-overlay-container [role=alertdialog]');
    await ask.getByRole('button', { name: /^(Leave|Salir|でる)$/ }).click();
    await page.waitForFunction(() => window.__pmdTestApi.currentScene() === 'DistrictNorthScene', undefined, { timeout: WAIT_MS });
    await walkIn(page);
}

/**
 * `patch` merged into the save's café record (`townRecords.restaurant`), a
 * new one where the save has none yet.
 */
async function patchCafe(page, patch) {
    await page.evaluate(cafe => window.__pmdTestApi.arrange(async () => {
        const api = window.__pmdTestApi;
        const blob = await api.exportSave();
        const townRecords = {
            id: 'main', pendingRegistrations: [], pendingAcquisitions: [], pendingReleases: [], pendingRunReports: [],
            pendingPrizes: [], collectedIds: [], attestation: null, updatedAt: new Date().toISOString(),
            ...blob.townRecords?.[0],
        };
        townRecords.restaurant = { v: 1, xp: 0, dishes: [], blueprints: [], best: {}, paidServices: [], ...townRecords.restaurant, ...cafe };
        await api.importSave({ ...blob, townRecords: [townRecords] });
    }), patch);
}

/** A booted game in the café with its title card up, the kitchen's lesson worked, in `lang`. `cafe` is patched into its record. */
async function bootToCafe(page, { lang = 'en', cafe = {} } = {}) {
    await bootToHub(page, {});
    await page.evaluate(() => window.__pmdTestApi.arrange(async () => {
        for (const beat of ['act1.awakening', 'square.restaurant']) await window.__pmdTestApi.markStoryBeat(beat);
    }));
    await patchCafe(page, { tutorialDone: true, ...cafe });
    if (lang !== 'en') {
        // The boot presses Play by its English name, so the language changes over the save it made.
        await page.evaluate(language => {
            const saved = JSON.parse(localStorage.getItem('pmd:ui-settings') || '{}');
            localStorage.setItem('pmd:ui-settings', JSON.stringify({ ...saved, language }));
        }, lang);
        await page.reload();
        await page.getByRole('option').first().waitFor({ timeout: 60_000 });
        await page.keyboard.press('Enter');
        await waitForHub(page);
    }
    await enterNorth(page);
    await requirePlayerPos(page, 'the Guild Grounds');
    await waitForPlayerControl(page, WAIT_MS);
    await walkIn(page);
}

module.exports = { WAIT_MS, bootToCafe, leave, openDoors, openPause, patchCafe, phase, scrollOn, settle, walkIn };
