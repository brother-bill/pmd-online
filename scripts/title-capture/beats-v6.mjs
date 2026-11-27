/**
 * The beats the 2026-11-21 recapture added: what the game
 * grew after the 2026-10-27 cut, filmed for the intro's Job Board notices.
 *
 *   camp3d     a decorated yard on a 3D base camp, the camera swinging round
 *              it (BUILD: the headline change, bases stand on 3D camps)
 *   colosseum  Marowak's Colosseum, an exhibition of the 30-a-side Final
 *              (COLOSSEUM). The arena opens in 3D for a player who never
 *              chose; under SwiftShader that view did not hold and the arena
 *              drew in 2D, which is what the 2026-11-21 clip shows
 *   cafe       Spinda's Café, a service cooked by the crew bot (COOK)
 *
 * The 3D views run under SwiftShader here. Each beat stores the High video
 * preset (`pmd:graphics`), which a player with a GPU gets from Auto; the
 * capture steps frames, so the software rasterizer's speed never shows on
 * film. Decorate over the 3D camp (the editor docked beside the camp view)
 * crashed the page or failed the view under SwiftShader, so `camp3d` stages
 * its yard in the 2D editor, lets the save land, and reloads onto the camp
 * in 3D.
 */

import { openClient, placePieces, setHudHidden, sleep, startFilm, until, waitForSquare, walkOnFilm } from './lib.mjs';

/** The video preset a player with a GPU gets from Auto. */
const HIGH_GRAPHICS = `localStorage.setItem('pmd:graphics', JSON.stringify({ v: 1, mode: 'high' }));`;

/** Clean plate for a 3D view: its own chrome (camera tools, chips, notices) hidden; the canvas stays. */
/** Press a 3D view's own button by its accessible name (a DOM click: the chrome is hidden for the plate). */
async function pressViewButton(page, name) {
    const ok = await page.evaluate(n => {
        const b = [...document.querySelectorAll('button')].find(e => (e.getAttribute('aria-label') ?? e.textContent ?? '').trim() === n);
        b?.click();
        return !!b;
    }, name);
    if (!ok) throw new Error(`no button named "${name}"`);
}

async function hide3dChrome(page) {
    await page.evaluate(() => {
        document.getElementById('title-capture-hide-3d')?.remove();
        const tag = document.createElement('style');
        tag.id = 'title-capture-hide-3d';
        tag.textContent = [
            'app-camp-3d-walk-host > *:not(app-camp-3d-view)',
            'app-camp-3d-view .stage-corner, app-camp-3d-view .sign-chip, app-camp-3d-view .name-chip',
            'app-camp-3d-view .prompt-chip, app-camp-3d-view .graphics-notice, app-camp-3d-view .chat-chip',
            'app-toast-host, app-hud-dock',
        ].join(', ') + ' { visibility: hidden !important; }';
        document.head.appendChild(tag);
    });
}

export function v6Beats({ EDIT, FPS, log }) {
    const shots = EDIT.shots;

    /**
     * BUILD: a yard staged with the 2D editor (pieces from `shots.camp3d`),
     * then the camp in 3D, the camera turning one azimuth stop round it.
     */
    async function camp3d({ browser, url }) {
        const shot = shots.camp3d;
        // The 2D renderers for the staging visit only: sessionStorage marks
        // the first load, so the reload below keeps the stored 3D.
        const initScript = {
            content: `try { ${HIGH_GRAPHICS} if (!sessionStorage.getItem('tc-staged')) { sessionStorage.setItem('tc-staged', '1'); localStorage.setItem('pmd:camp-renderer-v2', '2d'); } localStorage.setItem('pmd:home-renderer', '2d'); } catch {}`,
        };
        const { page } = await openClient(browser, url, { starter: shot.starter ?? 'Pikachu', name: 'Pikachu', log, initScript });
        await page.evaluate(async ({ terrain, tier, pieces }) => {
            const api = window.__pmdTestApi;
            api.pickTerrain(terrain);
            await api.setHomeTier(tier);
            for (const id of pieces) await api.addToBag(id, 1);
            await api.openPlot();
        }, { terrain: shot.terrain, tier: shot.tier, pieces: shot.pieces.map(p => p.id) });
        await until(page, () => window.__pmdTestApi.currentScene() === 'PlotScene' && !!window.__pmdTestApi.playerPos(), { label: 'the plot', timeout: 60_000 });
        await sleep(2500);
        // Decorate from the yard walks in and opens the editor on the Yard.
        await page.keyboard.press('f');
        await until(page, () => window.__pmdTestApi.homeEditor.state().open && window.__pmdTestApi.homeEditor.state().roomId === 'yard', { label: 'the yard editor', timeout: 60_000 });
        await placePieces(page, shot.pieces, log, 'camp3d');
        await page.evaluate(() => window.__pmdTestApi.homeEditor.close());
        await sleep(2500);
        // The starter garden's beds are planted in bloom (a bed placed from
        // the editor is a seed mound until the server clock grows it).
        if (shot.starterGarden) log(`   camp3d: starter garden ${JSON.stringify(await page.evaluate(() => window.__pmdTestApi.plantStarterGarden())).slice(0, 200)}`);
        // TC_WATER=1: a look check of the watered beds' twinkle, never part of the film.
        if (process.env.TC_WATER) {
            log(`   camp3d: garden ${JSON.stringify(await page.evaluate(() => window.__pmdTestApi.plantStarterGarden())).slice(0, 120)}`);
            const watered = await page.evaluate(async () => {
                const api = window.__pmdTestApi;
                const out = [];
                for (const f of api.gardenState()?.flowers ?? []) out.push(await api.waterFlower('yard', f.instanceId ?? f.id).catch(e => String(e)));
                return { state: JSON.stringify(api.gardenState()).slice(0, 300), out: JSON.stringify(out).slice(0, 300) };
            });
            log(`   camp3d: watered ${JSON.stringify(watered)}`);
        }
        // A tidied camp: the map's pickups (a log, a leaf bundle) light up
        // whenever the player is near one, so they are gathered first.
        if (shot.takePickups) {
            const ids = await page.evaluate(() => (window.__pmdTestApi.campPickups() ?? []).map(p => p.id));
            for (const id of ids) {
                await page.evaluate(i => void window.__pmdTestApi.takeCampPickup(i), id);
                for (let i = 0; i < 4; i++) {
                    await sleep(500);
                    await page.keyboard.press('Enter');
                }
            }
            log(`   camp3d: took ${ids.join(', ')}; left ${JSON.stringify(await page.evaluate(() => (window.__pmdTestApi.campPickups() ?? []).map(p => p.id)))}`);
        }
        await page.evaluate(() => localStorage.setItem('pmd:camp-renderer-v2', '3d'));
        await page.reload({ waitUntil: 'load' });
        await until(page, () => !!window.__pmdTestApi, { label: 'test api', timeout: 90_000 });
        await page.getByRole('option', { name: /^play$/i }).click();
        await waitForSquare(page);
        await page.evaluate(() => window.__pmdTestApi.openPlot());
        await until(page, () => window.__pmdTestApi.currentScene() === 'PlotScene' && !!window.__pmdTestApi.playerPos(), { label: 'the plot in 3D', timeout: 60_000 });
        await until(page, () => (window.__pmdTestApi.camp3d?.state()?.frames ?? 0) > 3, { label: 'the 3D camp', timeout: 120_000 });
        if (shot.walker) await page.evaluate(([x, y]) => window.__pmdTestApi.placeWalker(x, y), shot.walker);
        await until(page, () => window.__pmdTestApi.camp3d.state().counts?.houseHeld === false, { label: 'the house model', timeout: 120_000 });
        if (shot.timeOfDay) await page.evaluate(tod => window.__pmdTestApi.camp3d.setTimeOfDay(tod), shot.timeOfDay);
        // Pictures and models stream in over the next seconds of real time.
        await sleep(shot.settleMs ?? 15_000);
        await setHudHidden(page, true);
        await hide3dChrome(page);
        for (const name of shot.preButtons ?? []) {
            await pressViewButton(page, name);
            await sleep(1500);
        }
        const st = await page.evaluate(() => {
            const s = window.__pmdTestApi.camp3d.state();
            return { counts: s.counts, camera: s.camera, stop: s.stop, dist: s.dist, timeOfDay: s.timeOfDay, base: window.__pmdTestApi.plotBase(), me: window.__pmdTestApi.playerPos() };
        });
        log(`   camp3d: ${JSON.stringify({ counts: { pieces: st.counts.pieces, models: st.counts.models }, camera: st.camera, base: st.base, me: st.me }).slice(0, 1500)}`);
        // A still for the owner's preview (preview-stills.mjs): the staged camp, no film.
        if (shot.stillOnly) return { page, notes: { staged: st } };
        const film = await startFilm(page, { fps: FPS });
        await film.seconds(shot.leadSeconds ?? 0.5);
        for (const name of shot.filmButtons ?? []) {
            await pressViewButton(page, name);
            await film.seconds(shot.betweenSeconds ?? 1.5);
        }
        // Someone is playing (owner 2026-11-23): the player walks a short path through the take.
        if (shot.walk) await walkOnFilm(page, film, shot.walk);
        await film.seconds(shot.tailSeconds ?? 1.5);
        return { film, page, notes: { staged: st } };
    }

    /**
     * COLOSSEUM: the arena (3D by default, 2D where the 3D view does not
     * hold), an exhibition of one ladder row (`colosseumExhibition`: no
     * Poké, no receipt) at 1x. Row 8 is the 30-a-side Final; its armies
     * walk on for the first two seconds, so the notice starts later.
     */
    async function colosseum({ browser, url }) {
        const shot = shots.colosseum;
        const initScript = { content: `try { ${HIGH_GRAPHICS} localStorage.removeItem('pmd:colosseum-renderer'); } catch {}` };
        const { page } = await openClient(browser, url, {
            starter: 'Pikachu',
            name: 'Pikachu',
            log,
            initScript,
            beats: ['act1.lugia', 'square.dojo'],
        });
        await page.evaluate(async () => {
            const api = window.__pmdTestApi;
            await api.earnMoney(1000);
            api.colosseumGate(true);
        });
        await page.evaluate(() => window.__pmdTestApi.openRoad('north'));
        await until(page, () => window.__pmdTestApi.currentScene() === 'DistrictNorthScene' && !!window.__pmdTestApi.playerPos(), { label: 'the Guild Grounds', timeout: 60_000 });
        await sleep(2500);
        void page.evaluate(() => window.__pmdTestApi.openDistrictStation('colosseum')).catch(() => {});
        await until(page, () => window.__pmdTestApi.currentScene() === 'ColosseumScene', { label: 'the Colosseum', timeout: 90_000 });
        await page.getByTestId('colosseum-3d-canvas').waitFor({ state: 'visible', timeout: 60_000 });
        await sleep(shot.settleMs ?? 8000);
        await setHudHidden(page, true, { hud: shot.hideHud ?? false });
        const film = await startFilm(page, { fps: FPS });
        await film.frames(2);
        // Resolves when the bout ends; the film steps until it does or the shot is long enough.
        await film.during(() => page.evaluate(([b, s]) => window.__pmdTestApi.colosseumExhibition(b, s), [shot.bout, shot.seed]), {
            maxSeconds: shot.seconds,
            minSeconds: shot.seconds,
        });
        return { film, page };
    }

    /**
     * COOK: Spinda's tutorial shift with the crew bot at the stove, filmed
     * mid-service.
     */
    async function cafe({ browser, url }) {
        const shot = shots.cafe;
        const { page } = await openClient(browser, url, { starter: 'Pikachu', name: 'Pikachu', log, beats: ['square.restaurant'] });
        await page.evaluate(() => window.__pmdTestApi.openRoad('north'));
        await until(page, () => window.__pmdTestApi.currentScene() === 'DistrictNorthScene' && !!window.__pmdTestApi.playerPos(), { label: 'the Guild Grounds', timeout: 60_000 });
        await sleep(2500);
        void page.evaluate(() => window.__pmdTestApi.openDistrictStation('restaurant')).catch(() => {});
        await until(page, () => window.__pmdTestApi.currentScene() === 'RestaurantScene' && !!window.__pmdTestApi.playerPos(), { label: 'the café', timeout: 60_000 });
        await page.getByRole('button', { name: 'Look around', exact: true }).click({ timeout: 30_000 });
        await sleep(1500);
        void page.evaluate(() => window.__pmdTestApi.openDistrictStation('chef-table')).catch(() => {});
        // Spinda's ask, then "Let's cook".
        for (let i = 0; i < 20 && !(await page.getByRole('button', { name: "Let's cook" }).count()); i++) {
            if (await page.locator('app-story-text-dialog').isVisible().catch(() => false)) await page.keyboard.press('Enter');
            await sleep(600);
        }
        await page.getByRole('button', { name: "Let's cook" }).click({ timeout: 15_000 });
        await until(page, () => window.__pmdTestApi.restaurantBot(true), { label: 'the crew bot', timeout: 30_000 });
        await until(page, () => /^(service|lastOrders)$/.test(window.__pmdTestApi.restaurantState()?.phase ?? ''), { label: 'the service', timeout: 60_000 });
        await sleep(shot.warmMs ?? 8000);
        await setHudHidden(page, true, { hud: false });
        // The tutorial shift's coach card sits over the middle of the floor
        // (owner 2026-11-23): out of the shot.
        await page.addStyleTag({ content: 'app-restaurant-tutorial-coach { display: none !important; }' });
        const film = await startFilm(page, { fps: FPS });
        await film.seconds(shot.seconds);
        return { film, page };
    }

    return { camp3d, colosseum, cafe };
}
