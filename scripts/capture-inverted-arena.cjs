'use strict';
/**
 * Giratina's inverted arena as the game draws it (`inverted-arena.ts`), on a
 * desktop and an upright phone. A capture, not a spec: it asserts nothing.
 *
 *   pnpm run e2e:build && pnpm run e2e:serve &     # on 4201
 *   node scripts/capture-inverted-arena.cjs http://localhost:4201 <out folder>
 *
 * Boots a desktop (1600x900) and an upright phone (390x844 at 3x, in a
 * browser of its own: a context's deviceScaleFactor does not reach the
 * canvas), each with a full team of three, reads the intro of a second
 * visit and puts Giratina beside the team. Shots: the fight at rest, the
 * grid while Face is held, by the west wall where the door hangs, and the
 * view turned 90 and 180 degrees by Giratina's own HP, poisoned and with a
 * damage number over the leader. One file a shot:
 * `<device>-<rest|grid|wall|t1|t2>.png`. About a minute in all.
 *
 * It needs the capture library built once:
 * `pnpm --filter @singularity/pmd-capture run build`.
 */
const fs = require('node:fs');
const path = require('node:path');
const { recordsDir } = require('./lib/records-dir.cjs');
const { chromium } = require('playwright');
const { bootToHub, enterDungeon } = require('@singularity/pmd-capture/automation');

const BASE = process.argv[2] || 'http://localhost:4201';
const OUT = process.argv[3] || recordsDir('review', 'inverted-arena');
/** `act3.giratina` spent: a second visit's intro is two lines, not fifteen. */
const BEATS = ['square.pond', 'act1.awakening', 'act1.tutorial', 'square.chat', 'square.chat-intro', 'act3.giratina'];

/** `hp`: Giratina's share, which turns the view. `shift`: tiles the picture of everyone moves, not the board. */
const SHOTS = [
    { name: 'rest', hp: 1 },
    { name: 'wall', hp: 1, shift: -5 },
    { name: 'grid', hp: 1, face: true },
    { name: 't1', hp: 0.6, turns: 1, hurt: true },
    { name: 't2', hp: 0.3, turns: 2, hurt: true },
];

/** The Phaser game is on no global: note every object that sets `isBooted`, as its constructor does. */
function trapGame() {
    Object.defineProperty(Object.prototype, 'isBooted', {
        configurable: true,
        set(value) {
            Object.defineProperty(this, 'isBooted', { value, writable: true, configurable: true, enumerable: true });
            (window.__booted ??= []).push(this);
        },
        get() { return undefined; },
    });
}
/** Find the live scene, and put Giratina two tiles from the leader. */
function stage() {
    const game = window.__booted.find(b => b.scene?.getScene && b.textures);
    const scene = window.__sc = game.scene.getScene('DungeonScene');
    const at = scene.player.currentGridPosition;
    window.__pmdTestApi.stageEnemy('boss-0', at.x + 2, at.y - 1);
}
/** Giratina's HP for the shot, and everyone drawn on their tiles, `shift` tiles over. */
function pose({ hp, shift = 0 }) {
    const scene = window.__sc, player = scene.player, boss = scene.turnEngine.getAllEnemies()[0];
    boss.stats.hp = Math.round(boss.stats.maxHp * hp);
    for (const [body, tile, facing] of [
        [player, player.currentGridPosition, 'right'],
        [boss, boss.position, 'left'],
        ...scene.turnEngine.getAllAllies().map(ally => [ally, ally.position, 'up-right']),
    ]) {
        body.animationDriver.setIdle(facing);
        for (const part of [body.sprite, body.animationDriver.shadow]) part.setPosition((tile.x + shift) * 24 + 12, tile.y * 24 + 12);
    }
    const { x, y } = player.sprite;
    scene.cameras.main.centerOn(x, y);
}
async function settle(page, frames) {
    for (let i = 0; i < frames; i++) await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r(null))));
}
async function shoot(page, name) {
    for (const shot of SHOTS) {
        await page.evaluate(pose, shot);
        await page.waitForFunction(turns => {
            const { angle, inversion } = window.__sc.bossFloorController.invertedArena;
            return inversion === 1 && Math.abs(angle / (Math.PI / 2) - turns) < 1e-6;
        }, shot.turns ?? 0, { timeout: 15_000 });
        if (shot.face) {
            if (name === 'phone') await page.getByRole('button', { name: /^face/i }).first().click();
            else await page.keyboard.down('z');
        }
        if (shot.hurt) {
            await page.evaluate(() => {
                window.__pmdTestApi.applyStatusToPlayer('poison');
            });
        }
        // The follow sliding to its place after a turn, and the badge's arrival.
        await settle(page, shot.hurt ? 60 : 3);
        if (shot.hurt) {
            await page.evaluate(() => window.__pmdTestApi.popLeaderDamageNumber(24));
            await settle(page, 2);
        }
        // The phone's game is the strip at the top of the screen.
        const clip = name === 'phone' ? { clip: { x: 0, y: 0, width: 390, height: 180 } } : {};
        await page.screenshot({ path: path.join(OUT, `${name}-${shot.name}.png`), ...clip });
        console.log(name, shot.name, JSON.stringify(await page.evaluate(() => window.__sc.bossFloorController.invertedArenaSnapshot())));
        if (shot.face) {
            if (name === 'phone') await page.getByRole('button', { name: /^face/i }).first().click();
            else await page.keyboard.up('z');
        }
    }
}
async function run(browser, name, viewport, extra) {
    const t0 = Date.now(); const log = (...a) => console.log(`[${name} ${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);
    const context = await browser.newContext({ baseURL: BASE, viewport, ...extra });
    const page = await context.newPage();
    page.on('pageerror', e => log('pageerror', e.message));
    await page.addInitScript(trapGame);
    await bootToHub(page, { beats: BEATS });
    log('hub');
    log(await page.evaluate(async () => {
        const api = window.__pmdTestApi;
        await api.arrange(async () => {
            await api.recruitPartner('Pikachu');
            await api.addToRoster('Dragonite', 50, false);
            await api.resetLevels(60);
        });
        return (await api.getRoster()).map(r => `${r.species}:${r.partySlot}:${r.level}`).join(' ');
    }));
    await enterDungeon(page, 'world-abyss', { seed: 3217 });
    log('floor');
    await page.evaluate(() => window.__pmdTestApi.jumpToFloor(99));
    await page.waitForFunction(() => window.__pmdTestApi.bossEncounter()?.dungeonId === 'world-abyss', null, { timeout: 60000 });
    // One press every 150ms until the fight is on and the leader's.
    for (let i = 0; i < 240; i++) {
        const on = await page.evaluate(() => {
            const api = window.__pmdTestApi, input = api.walkerInput(), s = api.dungeonState();
            return !!input && !input.cutsceneActive && !input.uiOpen && s.phase === 'player' && !document.querySelector('app-story-text-dialog');
        });
        if (on) break;
        // Touch presses the button: a key would put the phone's touch deck away.
        if (extra.hasTouch) await page.evaluate(() => document.querySelector('app-story-text-dialog button')?.click());
        else if (await page.locator('app-story-text-dialog').isVisible()) await page.keyboard.press('Enter');
        await page.waitForTimeout(150);
    }
    log('fight');
    await page.waitForTimeout(1500);
    await page.evaluate(stage);
    return page;
}
const DEVICES = {
    desktop: { viewport: { width: 1600, height: 900 }, args: [], extra: {} },
    phone: { viewport: { width: 390, height: 844 }, args: ['--force-device-scale-factor=3'], extra: { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } },
};
(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    // One browser at a time: each is about a hundred processes and threads.
    for (const [name, { viewport, args, extra }] of Object.entries(DEVICES)) {
        const browser = await chromium.launch({ args: ['--mute-audio', '--disable-dev-shm-usage', ...args] });
        try {
            await shoot(await run(browser, name, viewport, extra), name);
        } catch (error) {
            console.error(`[${name}] failed:`, error.message);
            process.exitCode = 1;
        } finally {
            await browser.close();
        }
    }
})();
