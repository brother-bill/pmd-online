/**
 * The dungeon on a phone on its side (doc 69 §7, owner 2026-12-23): the bar
 * put away, turned on as the slim row, in a fight, and the row on the
 * smallest phone, with the touch deck pinned on screen.
 *
 * First it proves what the hidden bar rests on: every action of the moves,
 * items, menu and bag, pressed with the on-screen buttons alone, and the row
 * turned on through the real Settings. A step that does nothing throws.
 *
 *   pnpm run e2e:build
 *   node scripts/capture-phone-landscape.cjs <build>/browser <out dir> <prefix> [situation,...]
 *
 * It serves the build itself (the e2e server, the assets proxied from the
 * CDN), so two builds can be captured side by side: today's live layout is a
 * build of `main`. Files are `<prefix>-<situation>-<width>x<height>.png`.
 *
 * Beside each picture it measures: a HUD button or panel under a touch
 * control, a button on the bar under 44 CSS px, anything off the screen, and
 * text cut off in the log. It prints them as FAULTS and exits 1 (the
 * baseline has some; that is what it is a baseline of).
 */
const fs = require('node:fs');
const path = require('node:path');
const { recordsDir } = require('./lib/records-dir.cjs');
const { chromium } = require('playwright');
const { bootToHub, enterDungeon } = require('@singularity/pmd-capture/automation');

const ROOT = path.resolve(process.argv[2] || 'dist/apps/pmd-online-e2e/browser');
const OUT = process.argv[3] || recordsDir('review', 'phone-landscape');
const PREFIX = process.argv[4] || 'new';
/**
 * The full case: four moves with long names, eight quick slots and a fuller
 * bag, with move 4 and slot 8 pressed at both sizes. The rest run when named:
 * `1-hidden-by-default`, `2-turned-on`, `3-in-a-fight`, `4-smallest-phone`,
 * `first-run-chat-locked`, `4-rescues`, `party-of-4`.
 */
const FULL = ['full-row', 'R-open-all-eight'];
const ONLY = (process.argv[5] || FULL.join(',')).split(',');

const SIZES = [{ width: 844, height: 390 }, { width: 640, height: 360 }];
const DUNGEON = 'tiny-woods';
/** What one ordinary run is stopped for, in order. */
const USUAL = ['1-hidden-by-default', '2-turned-on', '3-in-a-fight'];
/** The e2e suite's entry beats (`e2e/helpers/boot.ts`); a first run has not opened chat. */
const FIRST_RUN_BEATS = ['square.pond', 'act1.awakening', 'act1.tutorial'];
const BEATS = [...FIRST_RUN_BEATS, 'square.chat-intro'];
/** What quick slots 1-4 hold. */
const ITEMS = [['oran_berry', 3, 'Oran Berry'], ['pecha_berry', 2, 'Pecha Berry'], ['max_elixir', 1, 'Max Elixir'], ['reviver_seed', 2, 'Reviver Seed']];
const EIGHT = [...ITEMS, ['sleep_seed', 2, 'Sleep Seed'], ['blast_seed', 3, 'Blast Seed'], ['rawst_berry', 1, 'Rawst Berry'], ['escape_orb', 2, 'Escape Orb']];
/** More of the bag than the slots hold. */
const SPARE = [['heal_seed', 1], ['warp_seed', 2], ['luminous_orb', 1]];
const LONG_MOVES = ['Dynamic Punch', 'Ancient Power', 'Thunder Wave', 'Double-Edge'];
const RESCUES = ['Caterpie', 'Pidgey', 'Wurmple', 'Sunkern'];
const PEERS = [
    { name: 'Mika', species: 'Eevee', hp: 31, maxHp: 44, floor: 1, rankTier: 3 },
    { name: 'Jo', species: 'Squirtle', hp: 9, maxHp: 40, floor: 1, rankTier: 5 },
    { name: 'Robin', species: 'Pikachu', hp: 38, maxHp: 38, floor: 1, rankTier: 2 },
];

/** Settings, Controls, On-screen controls: Always (`e2e/helpers/touch-deck.ts`). */
const PIN_DECK = slim => {
    if (localStorage.getItem('pmd:ui-settings')) return;
    localStorage.setItem('pmd:ui-settings', JSON.stringify({
        v: 1, onScreenControls: 'always', ...(slim ? { dungeonHud: { slimBar: 'expanded' } } : {}),
    }));
};

const frames = (page, n = 3) =>
    page.evaluate(async count => {
        for (let i = 0; i < count; i++) await new Promise(r => requestAnimationFrame(() => r(null)));
    }, n);

/** A press of a deck button long enough for a frame to read it. */
async function pressDeck(page, selector) {
    const button = page.locator(`app-touch-controls ${selector}`).first();
    const box = await button.boundingBox();
    const cdp = await page.context().newCDPSession(page);
    const touchPoints = [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints });
    await frames(page, 4);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    await frames(page, 4);
}

/** Push the deck's stick one way for a few frames, then let go. */
async function pushStick(page, dx, dy) {
    const box = await page.locator('app-touch-controls .stick-base').boundingBox();
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: at.x + dx * 45, y: at.y + dy * 45 }] });
    await frames(page, 6);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    await frames(page, 4);
}

/** Pick a wheel's spoke: a tap on it. An open wheel's backdrop covers the deck's own buttons. */
const pressWheel = (page, _face, dir) => page.locator(`.wheel .spoke.${dir}`).first().tap();

const onPlayerPhase = page =>
    page.waitForFunction(() => window.__pmdTestApi.dungeonState().phase === 'player', undefined, { timeout: 15_000 });

/** The player's turn, and still the player's a moment later: a cast's own turn has played out. */
async function settled(page) {
    for (let quiet = 0; quiet < 12; ) {
        await onPlayerPhase(page);
        await frames(page, 1);
        quiet = await page.evaluate(n => (window.__pmdTestApi.dungeonState().phase === 'player' ? n + 1 : 0), quiet);
    }
}

/** `n` turns by touch (A, an attack at nothing), so the log has lines. */
async function takeTurns(page, n) {
    for (let i = 0; i < n; i++) {
        await onPlayerPhase(page);
        await pressDeck(page, '.face-a');
    }
    await onPlayerPhase(page);
}

/** The floor, standing, with quick slots 1-4 filled through the save. */
async function enterFloor(page, keepAll = false) {
    await enterDungeon(page, DUNGEON, { seed: 3114 });
    await page.locator('app-dungeon-move-cards button').first().waitFor({ state: 'attached', timeout: 30_000 });
    await page.waitForTimeout(3000); // COMMAND: the floor card's fade, sprites and atlases arriving.
    // The far foes only: the picture is the HUD's, and a turn must not end the run.
    if (!keepAll) await page.evaluate(() => {
        const api = window.__pmdTestApi;
        const state = api.dungeonState();
        const at = state.player.position;
        const near = state.enemies.filter(e => Math.max(Math.abs(e.x - at.x), Math.abs(e.y - at.y)) <= 6);
        api.clearEnemies(near.slice(0, 1).map(e => e.id));
    });
}

/**
 * Fill quick slots 1-4 through the game: Shift+n opens the picker for an
 * empty slot whether or not the row is drawn (today's landscape hides it),
 * and a tap picks the item. The tap also makes touch the last input again.
 */
async function fillSlots(page, items = ITEMS) {
    for (const [key, qty] of items) await page.evaluate(([k, n]) => window.__pmdTestApi.grantRunItems(k, n), [key, qty]);
    for (const [index, [key, , name]] of items.entries()) {
        await onPlayerPhase(page);
        await page.keyboard.press(`Shift+Digit${index + 1}`);
        const row = page.locator('app-dungeon-ground-menu .item-entry', { hasText: name }).first();
        await page.locator('app-dungeon-ground-menu .item-entry').first().waitFor();
        // A fuller bag has pages.
        for (let turned = 0; turned < 4 && !(await row.isVisible()); turned++) {
            await page.keyboard.press('PageDown');
            await frames(page, 3);
        }
        await row.tap();
        // The picker shuts on a pick. A slot the row draws shows its item; the slim row may draw only the first few.
        await page.locator('app-dungeon-ground-menu .ground-menu').waitFor({ state: 'detached' });
        const drawn = page.locator(`app-dungeon-quick-items button[data-quick-slot="${index + 1}"]`);
        if ((await drawn.count()) && (await drawn.evaluate(el => el.classList.contains('empty')))) throw new Error(`slot ${index + 1} did not take ${key}`);
    }
}

function measure(page) {
    return page.evaluate(() => {
        const box = el => {
            const r = el.getBoundingClientRect();
            return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width, h: r.height };
        };
        const shown = el => getComputedStyle(el).visibility !== 'hidden' && (el.checkVisibility?.({ checkOpacity: true }) ?? true);
        const all = (sel, name) => Array.from(document.querySelectorAll(sel))
            .filter(shown)
            .map(el => ({ el, name: name ?? `${el.className} "${(el.getAttribute('aria-label') || el.textContent).trim().replace(/\s+/g, ' ').slice(0, 30)}"`, ...box(el) }))
            .filter(b => b.w > 0 && b.h > 0);
        const controls = all('app-touch-controls button, app-touch-controls .stick-base:not(.planted)');
        const bar = all('app-dungeon-hud-overlay .bottom-bar', 'bar');
        const barTargets = all('app-dungeon-move-cards button, app-dungeon-quick-items button');
        const panels = [
            ...bar,
            ...all('app-dungeon-hud-toolbar button', 'fold and Face').slice(0, 2),
            ...all('app-dungeon-hud-overlay .side-panel', 'party panel'),
            ...all('app-dungeon-hud-overlay .pill-slot', 'HP and floor'),
            ...all('app-dungeon-minimap .map-button, app-dungeon-minimap canvas', 'map'),
            ...all('app-dungeon-mission-tracker .tracker', 'requests'),
            ...all('.chat-panel, .chat-icon, .log-rest', 'log'),
        ];
        const others = [...barTargets, ...all('app-dungeon-hud-toolbar button, app-dungeon-mission-tracker button, .chat-panel button')];
        const over = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
        const faults = [];
        for (const p of [...panels, ...others]) {
            for (const c of controls) if (over(p, c)) faults.push(`${p.name} is under ${c.name}`);
            if (p.left < -1 || p.top < -1 || p.right > innerWidth + 1 || p.bottom > innerHeight + 1) faults.push(`${p.name} leaves the screen`);
        }
        panels.forEach((a, i) => panels.slice(i + 1).forEach(b => {
            if (a.name !== b.name && over(a, b)) faults.push(`${a.name} overlaps ${b.name}`);
        }));
        for (const t of barTargets) if (t.w < 43.5 || t.h < 43.5) faults.push(`${t.name} is ${t.w.toFixed(0)}x${t.h.toFixed(0)}`);
        const l = controls.find(c => /shoulder-l/.test(c.name));
        const r = controls.find(c => /shoulder-r/.test(c.name));
        if (l && r && Math.abs(l.top - r.top) > 1) faults.push(`L (y ${l.top.toFixed(0)}) and R (y ${r.top.toFixed(0)}) are not level`);
        for (const el of document.querySelectorAll('.unlock-notice, .log-title, app-dungeon-move-cards .name')) {
            if (!shown(el) || el.clientWidth === 0) continue;
            const name = el.textContent.trim().slice(0, 24);
            if (el.scrollWidth > el.clientWidth + 1) faults.push(`"${name}" is cut off sideways`);
            const panel = el.closest('.chat-panel');
            const scroller = el.closest('.chat-log');
            if (panel && !scroller && el.getBoundingClientRect().bottom > panel.getBoundingClientRect().bottom + 1) faults.push(`"${name}" is cut off below`);
        }
        const line = b => `${b.name}: x ${b.left.toFixed(0)}-${b.right.toFixed(0)}, y ${b.top.toFixed(0)}-${b.bottom.toFixed(0)}`;
        return { faults, boxes: [...panels, ...controls].map(line) };
    });
}

async function main() {
    fs.mkdirSync(OUT, { recursive: true });
    const { createE2eServer } = await import('./e2e-serve.mjs');
    const { CDN_ORIGIN } = await import('./lib/asset-proxy.mjs');
    // Port 0 cannot be used: the server proxies its own fallback by number.
    const port = Number(process.env.PORT || 4300 + (process.pid % 500));
    const server = createE2eServer({ root: ROOT, port, assetUpstream: CDN_ORIGIN });
    await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
    const browser = await chromium.launch();
    let faulty = false;

    const newPage = async (viewport, beats, slim = false) => {
        const context = await browser.newContext({ baseURL: `http://localhost:${port}`, viewport, isMobile: true, hasTouch: true });
        await context.addInitScript(PIN_DECK, slim);
        const page = await context.newPage();
        page.on('pageerror', error => console.warn('[pageerror]', error.message));
        await bootToHub(page, { beats });
        // Chat opens a moment after the beats are spent; a floor entered before it does reads as a first run.
        if (beats === BEATS) await page.waitForFunction(() => window.__pmdTestApi.chatReady(), undefined, { timeout: 20_000 });
        page.setDefaultTimeout(12_000); // after the boot, which a loaded box may stretch
        return page;
    };
    const wants = (...names) => names.some(name => ONLY.includes(name));
    const shoot = async (page, situation) => {
        if (!wants(situation)) return;
        await page.waitForTimeout(600); // COMMAND: a fold's or a menu's transition, and the camera's ease.
        const { width, height } = page.viewportSize();
        const name = `${PREFIX}-${situation}-${width}x${height}`;
        const { faults, boxes } = await measure(page);
        await page.screenshot({ path: path.join(OUT, `${name}.png`), type: 'png' });
        console.log(`${name}: ${faults.length ? `FAULTS\n    ${faults.join('\n    ')}` : 'clear'}${process.env.BOXES ? `\n  ${boxes.join('\n  ')}` : ''}`);
        if (faults.length) faulty = true;
    };
    const visible = (page, selector) => page.locator(selector).first().isVisible();

    /** Every action the bar holds, by the deck alone, with the bar put away. */
    const proveReach = async page => {
        const done = [];
        const step = async (what, act, check, arg) => {
            await settled(page);
            await act();
            await page.waitForFunction(check, arg, { timeout: 8_000 }).catch(async () => {
                await page.screenshot({ path: path.join(OUT, 'fault.png') });
                throw new Error(`not reachable: ${what} (after ${done.length} steps; ${await page.evaluate(() => JSON.stringify([window.__pmdTestApi.dungeonState().phase, window.__pmdTestApi.dungeonState().player.stats?.hp]))})`);
            });
            done.push(what);
        };
        const menuOpen = () => !!document.querySelector('app-dungeon-ground-menu .ground-menu');
        const menuShut = () => !document.querySelector('app-dungeon-ground-menu .ground-menu');
        const back = () => step('B backs out', () => pressDeck(page, '.face-b'), menuShut);
        if (await visible(page, 'app-dungeon-hud-overlay .bottom-bar')) throw new Error('the bar is not put away');
        // No foes: a Wurmple's String Shot makes the leader miss turns, which reads as a dropped press.
        await page.evaluate(() => window.__pmdTestApi.clearEnemies());
        const pps = () => page.evaluate(() => window.__pmdTestApi.dungeonState().player.moveSlots.map(m => m.currentPp));
        const moves = (await pps()).length;
        // The wheel's own order: slot 1 up (Y), 2 right (B), 3 down (A), 4 left (X).
        for (const [slot, face] of ['.face-y', '.face-b', '.face-a', '.face-x'].slice(0, moves).entries()) {
            const before = (await pps())[slot];
            const turn = await page.evaluate(() => window.__pmdTestApi.dungeonState().turnNumber);
            await step(`move ${slot + 1}: L then its spoke`, async () => {
                await pressDeck(page, '.shoulder-l');
                await page.locator('.wheel').first().waitFor({ state: 'visible' });
                await pressWheel(page, face, ['up', 'right', 'down', 'left'][slot]);
            }, ({ slot: at, was, turn: from }) => {
                const state = window.__pmdTestApi.dungeonState();
                return state.player.moveSlots[at].currentPp < was && state.turnNumber > from;
            }, { slot, was: before, turn });
        }
        for (let slot = 1; slot <= 8; slot++) {
            await step(`quick slot ${slot}: R then its spoke`, async () => {
                await pressDeck(page, '.shoulder-r');
                await page.locator(`app-dungeon-item-wheel .spoke[data-quick-slot="${slot}"]`).tap();
            }, menuOpen);
            await back();
        }
        await step('menu: START', () => pressDeck(page, '.start'), menuOpen);
        await back();
        await step('menu: X', () => pressDeck(page, '.face-x'), menuOpen);
        await step('bag: menu, stick down, A', async () => {
            await pushStick(page, 0, 1);
            await pressDeck(page, '.face-a');
        }, () => !!document.querySelector('app-dungeon-ground-menu .item-entry'));
        await step('use an item: A on it, A on Use', async () => {
            await pressDeck(page, '.face-a');
            await page.waitForTimeout(300); // COMMAND: the item's page opening.
            await pressDeck(page, '.face-a');
        }, () => (window.__pmdTestApi.runBagStacks().find(i => i.itemKey === 'oran_berry')?.count ?? 0) < 3);
        await onPlayerPhase(page);
        await pressDeck(page, '.start');
        const face = page.locator('app-dungeon-ground-menu [role="option"]', { hasText: 'Face in place' });
        const chip = 'app-dungeon-hud-toolbar [data-hud-tool="face"]';
        await face.tap();
        if (!(await page.locator(chip).waitFor({ state: 'visible' }).then(() => true))) throw new Error('no Face chip');
        await page.locator(chip).tap();
        await page.locator(chip).waitFor({ state: 'detached' });
        done.push('Face in place stays on: START, Face in place; tap Face to stop');
        console.log(`reached by the on-screen buttons alone:\n    ${done.filter(d => d !== 'B backs out').join('\n    ')}`);
    };

    /** Settings, Controls, the way a player gets there from a floor. */
    const turnOn = async page => {
        await onPlayerPhase(page);
        await pressDeck(page, '.start');
        await page.locator('app-dungeon-ground-menu [role="option"]', { hasText: 'Options' }).tap();
        await page.getByRole('tab', { name: 'Controls' }).tap();
        const toggle = page.locator('#slim-bar-toggle');
        await toggle.scrollIntoViewIfNeeded();
        if (await toggle.isChecked()) throw new Error('the row is on before anybody asked for it');
        await toggle.tap();
        if (process.env.SETTINGS_SHOT) await page.screenshot({ path: process.env.SETTINGS_SHOT });
        await page.getByRole('dialog').getByRole('button', { name: /close|back/i }).first().tap();
        await page.locator('#slim-bar-toggle').waitFor({ state: 'detached' });
        for (let i = 0; i < 2 && (await visible(page, 'app-dungeon-ground-menu .ground-menu')); i++) await pressDeck(page, '.face-b');
        await page.locator('app-dungeon-hud-overlay .bottom-bar').waitFor({ state: 'visible' });
        const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('pmd:ui-settings')).dungeonHud?.slimBar);
        if (kept !== 'expanded') throw new Error('the device did not keep it');
    };

    /** A foe beside the leader, and turns enough to be hurt by it. */
    const stageFight = async page => {
        await page.evaluate(() => {
            const api = window.__pmdTestApi;
            const { player, enemies } = api.dungeonState();
            const at = player.position;
            const [foe] = enemies;
            for (const [dx, dy] of [[-1, 0], [1, 0], [0, 1], [0, -1]]) if (api.stageEnemy(foe.id, at.x + dx, at.y + dy)) break;
        });
        for (let i = 0; i < 3; i++) await takeTurns(page, 1);
    };

    const usualRun = async viewport => {
        const page = await newPage(viewport, BEATS);
        await enterFloor(page);
        await fillSlots(page);
        await shoot(page, '1-hidden-by-default');
        await proveReach(page);
        await turnOn(page);
        await shoot(page, '2-turned-on');
        if (wants('3-in-a-fight')) {
            // Back to what everybody starts with.
            await page.evaluate(() => {
                const all = JSON.parse(localStorage.getItem('pmd:ui-settings'));
                delete all.dungeonHud;
                localStorage.setItem('pmd:ui-settings', JSON.stringify(all));
            });
            await page.context().close();
            const fight = await newPage(viewport, BEATS);
            await enterFloor(fight, true);
            await stageFight(fight);
            await shoot(fight, '3-in-a-fight');
            await fight.context().close();
            return;
        }
        await page.context().close();
    };

    /** The row on where it is tightest. */
    const smallRun = async viewport => {
        const page = await newPage(viewport, BEATS, true);
        await enterFloor(page);
        await fillSlots(page);
        await shoot(page, '4-smallest-phone');
        await page.context().close();
    };

    /** Four long-named moves, eight slots, a fuller bag; then move 4 and slot 8 by the deck. */
    const fullRun = async viewport => {
        const page = await newPage(viewport, BEATS, true);
        await page.evaluate(async moves => {
            const api = window.__pmdTestApi;
            const [leader] = (await api.getRoster()).filter(entry => entry.partySlot === 0);
            await api.updateRosterEntry(leader.id, { moves });
        }, LONG_MOVES);
        await enterFloor(page);
        const known = await page.evaluate(() => window.__pmdTestApi.dungeonState().player.moveSlots.map(m => m.name));
        if (known.join() !== LONG_MOVES.join()) throw new Error(`the leader knows ${known.join(', ')}`);
        await page.evaluate(() => window.__pmdTestApi.clearEnemies());
        for (const [key, qty] of SPARE) await page.evaluate(([k, n]) => window.__pmdTestApi.grantRunItems(k, n), [key, qty]);
        await fillSlots(page, EIGHT);
        await shoot(page, 'full-row');
        const cut = await page.evaluate(() => Array.from(document.querySelectorAll('app-dungeon-move-cards .name'), el => ({
            text: el.textContent.trim(),
            cut: el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1,
            size: parseFloat(getComputedStyle(el).fontSize) * (el.getBoundingClientRect().width / el.offsetWidth),
            box: el.closest('button').getBoundingClientRect().toJSON(),
        })));
        const where = `${viewport.width}x${viewport.height}`;
        for (const c of cut) console.log(`  ${where} "${c.text}" ${c.cut ? 'CUT' : 'whole'}, ${c.size.toFixed(1)} px text in ${c.box.width.toFixed(0)}x${c.box.height.toFixed(0)}`);
        if (cut.some(c => c.cut)) faulty = true;

        const read = () => page.evaluate(() => {
            const api = window.__pmdTestApi;
            const state = api.dungeonState();
            return { turn: state.turnNumber, pp: state.player.moveSlots.map(m => m.currentPp), bag: Object.fromEntries(api.runBagStacks().map(i => [i.itemKey, i.count])) };
        });
        const report = (what, happened) => console.log(`  ${where} ${what}: ${happened}`);
        // Move 4: L and its spoke, then its own button in the row.
        for (const [what, press] of [
            ['L, then the 4th move', async () => { await pressDeck(page, '.shoulder-l'); await page.locator('.wheel .spoke.left').first().tap(); }],
            ['the 4th move in the row', () => page.locator('app-dungeon-move-cards [data-slot="4"]').tap()],
        ]) {
            await settled(page);
            const was = await read();
            await press();
            await page.waitForFunction(t => window.__pmdTestApi.dungeonState().turnNumber > t, was.turn);
            await settled(page);
            const now = await read();
            const line = await page.evaluate(() => window.__pmdTestApi.dungeonState().messages.at(-1));
            if (now.pp[3] !== was.pp[3] - 1) throw new Error(`${what} did not use Double-Edge`);
            report(what, `${LONG_MOVES[3]} PP ${was.pp[3]} to ${now.pp[3]}, turn ${was.turn} to ${now.turn}, log ${JSON.stringify(line)}`);
        }
        // Slot 8: R and its spoke, then A twice down to Use.
        await settled(page);
        await pressDeck(page, '.shoulder-r');
        await page.locator('app-dungeon-item-wheel .spoke[data-quick-slot="8"]').waitFor();
        await shoot(page, 'R-open-all-eight');
        const wheel = await page.locator('app-dungeon-item-wheel .spoke').evaluateAll(els => els.map(el => el.getAttribute('aria-label')));
        report('R', `${wheel.length} slots: ${wheel.join(' | ')}`);
        await page.locator('app-dungeon-item-wheel .spoke[data-quick-slot="8"]').tap();
        await page.locator('app-dungeon-ground-menu .ground-menu').waitFor();
        const title = await page.locator('app-dungeon-ground-menu .menu-title').first().innerText();
        const rows = await page.locator('app-dungeon-ground-menu [role="option"]').allInnerTexts();
        if (!title.includes(EIGHT[7][2])) throw new Error(`slot 8 opened "${title}"`);
        report('R, then slot 8', `opened "${title.trim()}": ${rows.map(row => row.trim()).join(', ')}`);
        await page.context().close();
    };

    const partyRun = async viewport => {
        const page = await newPage(viewport, BEATS);
        await enterFloor(page);
        await page.evaluate(peers => {
            const api = window.__pmdTestApi;
            const at = api.dungeonState().player.position;
            peers.forEach((peer, i) =>
                api.stagePeer({ ...peer, location: 'dungeon', dungeonId: 'tiny-woods', x: (at.x - 1 - i) * 24, y: at.y * 24 }));
        }, PEERS);
        await page.waitForTimeout(1500); // COMMAND: the teammates' portraits arriving.
        await shoot(page, 'party-of-4');
        await page.context().close();
    };

    /** A first run (chat still locked), then the same player back with four rescues. */
    const firstRun = async viewport => {
        const page = await newPage(viewport, FIRST_RUN_BEATS);
        await enterFloor(page);
        await takeTurns(page, 3);
        await shoot(page, 'first-run-chat-locked');
        await page.context().close();
    };
    const rescueRun = async viewport => {
        const page = await newPage(viewport, BEATS);
        const outcomes = await page.evaluate(async ({ clients, dungeonId }) => {
            const out = [];
            for (const [i, client] of clients.entries()) {
                out.push(await window.__pmdTestApi.acceptMission({
                    id: `capture-rescue-${i}`, kind: 'daily', type: 'rescue', client, target: client, dungeonId,
                    targetFloor: 1 + (i % 3), difficulty: 2, reward: { money: 100, rp: 1 },
                }));
            }
            return out;
        }, { clients: RESCUES, dungeonId: DUNGEON });
        if (outcomes.some(o => o !== 'accepted')) throw new Error(`acceptMission: ${outcomes.join(', ')}`);
        await enterFloor(page);
        await fillSlots(page);
        await takeTurns(page, 1);
        await shoot(page, '4-rescues');
        await page.context().close();
    };

    const runs = [
        [fullRun, FULL, SIZES],
        [usualRun, USUAL, SIZES.slice(0, 1)],
        [smallRun, ['4-smallest-phone'], SIZES.slice(1)],
        [partyRun, ['party-of-4'], SIZES],
        [firstRun, ['first-run-chat-locked'], SIZES],
        [rescueRun, ['4-rescues'], SIZES],
    ].filter(([, names]) => wants(...names));
    try {
        // Two renderers at once (about 0.7 GB each), the longest runs first.
        const queue = runs.flatMap(([run, , sizes]) => sizes.map(viewport => () => run(viewport)));
        const failures = [];
        await Promise.all([1, 2].map(async () => {
            for (let job = queue.shift(); job; job = queue.shift()) await job().catch(error => failures.push(error));
        }));
        for (const failure of failures) console.error(failure);
        if (failures.length || faulty) process.exitCode = 1;
    } finally {
        await browser.close();
        server.close();
    }
}

main().then(() => process.exit(), error => {
    console.error(error);
    process.exit(1);
});
