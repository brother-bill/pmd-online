/**
 * 12–18 s, the reveal: several named players in one party — walking the
 * square, fighting on a floor, then up against a guardian — shot from ONE
 * of them. One sub-command (`multiplayer`) films all three clips
 * (`mp-hub`, `mp-dungeon`, `mp-boss`), because pairing four real clients
 * over Trystero is the expensive part and doing it three times buys nothing.
 *
 * The pairing is `mp-two-clients.mjs`'s, for four: separate browser contexts
 * (separate saves), a distinct starter and team name each, A creates the
 * party and the rest join by the share code A printed. All four contexts live
 * in ONE browser, and only the camera client renders at 1080p — the other
 * three are 960×540, which is plenty for a client nobody films and keeps the
 * whole thing inside this box's memory cap.
 *
 * Every client is stepped in lockstep with the camera (`startFilm`'s
 * `companions`): a teammate walking in real time while the camera's clock
 * crawls would cross the square five times too fast on film.
 */

import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { closeDialogs, openClient, setHudHidden, sleep, startFilm, until } from './lib.mjs';

export function multiplayerBeats({ EDIT, FPS, CAPTURE, opt, log, maxOffBeat }) {
    const shot = EDIT.shots.multiplayer;
    // Iteration aids: `--mp-players 2` pairs fewer clients, `--mp-skip hub,dungeon`
    // goes straight to the clips still to fix. A full take uses neither.
    const playerCount = Number(opt('mp-players', String(shot.players.length)));
    const skip = new Set(opt('mp-skip', '').split(',').filter(Boolean));

    /** Open Play-together on its party tab (`mp-two-clients.mjs` `openPartyDialog`). */
    async function openPartyDialog(page) {
        await page.evaluate(() => window.__pmdTestApi.openHubStation('party'));
        const tab = page.getByRole('tab', { name: /party/i });
        if (await tab.count()) await tab.first().click().catch(() => {});
    }

    async function pair(clients) {
        const [host, ...guests] = clients;
        await openPartyDialog(host.page);
        await host.page.getByRole('button', { name: /create a party/i }).click();
        await until(host.page, () => !!document.querySelector('.code')?.textContent?.trim(), { label: 'share code' });
        const code = (await host.page.locator('.code').first().innerText()).trim();
        log(`   party ${code}`);
        for (const g of guests) {
            await openPartyDialog(g.page);
            await g.page.getByLabel(/party code/i).fill(code);
            await g.page.getByRole('button', { name: /^join$/i }).click();
        }
        // Presence, not the dialog closing, is the proof they are talking.
        for (const c of clients) {
            await until(c.page, n => (window.__pmdTestApi.hubGhosts() ?? []).length >= n, {
                label: `${c.name} sees the party`,
                timeout: 120_000,
                arg: clients.length - 1,
            });
        }
        for (const c of clients) await closeDialogs(c.page);
    }

    /** Hold `keys` on `page` for `ms` of REAL time (setup only, never on film). */
    async function holdReal(page, keys, ms) {
        await page.evaluate(() => document.activeElement?.blur?.());
        for (const k of keys) await page.keyboard.down(k);
        await sleep(ms);
        for (const k of keys) await page.keyboard.up(k);
    }

    const ARROW = {
        '-1,-1': ['ArrowLeft', 'ArrowUp'], '0,-1': ['ArrowUp'], '1,-1': ['ArrowRight', 'ArrowUp'],
        '-1,0': ['ArrowLeft'], '1,0': ['ArrowRight'],
        '-1,1': ['ArrowLeft', 'ArrowDown'], '0,1': ['ArrowDown'], '1,1': ['ArrowRight', 'ArrowDown'],
    };

    /**
     * One party turn for one client: step at the nearest enemy, or face it
     * and use the first move once beside it; wait when there is none. In a
     * party the round holds until everyone engaged has acted, so every
     * client acts every round or the floor stands still.
     */
    async function act(page) {
        const s = await page.evaluate(() => {
            const api = window.__pmdTestApi;
            const st = api.dungeonState();
            return { ready: api.playerPromptReady(), me: st.player?.position, moves: st.player?.moves, foes: st.enemies ?? [], allies: st.allies ?? [] };
        });
        if (!s.ready || !s.me) return [];
        if (s.foes.length === 0) {
            await page.evaluate(() => window.__pmdTestApi.waitTurn());
            return [];
        }
        const dist = f => Math.max(Math.abs(f.x - s.me.x), Math.abs(f.y - s.me.y));
        const foe = [...s.foes].sort((a, b) => dist(a) - dist(b))[0];
        // Step at the foe, or round a teammate standing in the way: walking
        // into one is refused every turn ("… is in the way"), and the leader
        // stuttered on the spot for the whole take (owner 2026-11-27).
        const taken = new Set([...s.allies, ...s.foes].map(e => `${e.x},${e.y}`));
        const dx = Math.sign(foe.x - s.me.x);
        const dy = Math.sign(foe.y - s.me.y);
        const ways = [[dx, dy], ...(dx && dy ? [[dx, 0], [0, dy]] : dx ? [[dx, 1], [dx, -1]] : [[1, dy], [-1, dy]])];
        const way = dist(foe) <= 1 ? [dx, dy] : ways.find(([x, y]) => !taken.has(`${s.me.x + x},${s.me.y + y}`));
        if (!way) {
            await page.evaluate(() => window.__pmdTestApi.waitTurn());
            return [];
        }
        const keys = ARROW[`${way[0]},${way[1]}`] ?? [];
        for (const k of keys) await page.keyboard.down(k);
        return keys.map(k => async () => {
            await page.keyboard.up(k);
            if (dist(foe) <= 1) {
                const first = s.moves?.[0];
                await page.evaluate(m => window.__pmdTestApi.useMove(m), first?.name ?? first);
            }
        });
    }

    /** Every client fights, on film, for `seconds`. */
    async function partyFight(film, clients, seconds) {
        const end = film.count + Math.round(seconds * FPS);
        while (film.count < end) {
            const releases = [];
            for (const c of clients) releases.push(...(await act(c.page)));
            await film.frames(2);
            // A key release + (maybe) a move, once per client that stepped.
            for (const r of releases) await r();
            await film.frames(2);
        }
    }

    /** Aim the camera client between its leader and the nearest enemy. */
    async function frameFight(page, zoom) {
        await page.evaluate(z => {
            const api = window.__pmdTestApi;
            const s = api.dungeonState();
            const me = s.player?.position;
            if (!me) return null;
            const foe = [...(s.enemies ?? [])].sort(
                (a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y),
            )[0];
            const px = ((foe ? (me.x + foe.x) / 2 : me.x) + 0.5) * 24;
            const py = ((foe ? (me.y + foe.y) / 2 : me.y) + 0.5) * 24;
            return api.cameraFly({ fromX: px, fromY: py, toX: px, toY: py, zoom: z, ms: 0, refollow: false });
        }, zoom);
    }

    /** Click every open story box, on every client, until `done()` holds. */
    async function clickThroughStory(clients, done, { timeout = 180_000 } = {}) {
        const deadline = Date.now() + timeout;
        let lastDump = 0;
        // TC_DEBUG_STORY=1 prints every client's state every 3s while waiting.
        while (!(await done())) {
            if (process.env.TC_DEBUG_STORY && Date.now() - lastDump > 3000) {
                lastDump = Date.now();
                for (const c of clients) log(`   ~ ${c.name}: ${JSON.stringify(await describe(c.page))}`);
            }
            if (Date.now() > deadline) {
                for (const c of clients) log(`   ${c.name}: ${JSON.stringify(await describe(c.page))}`);
                throw new Error('the cutscene never handed over');
            }
            for (const c of clients) {
                const text = await c.page.evaluate(() => document.querySelector('.story-box')?.textContent ?? null).catch(() => null);
                if (text === null) continue;
                // A line that has not moved for a few rounds gets the keyboard
                // (the box also advances on a document-level Space).
                c.stuck = text === c.lastLine ? (c.stuck ?? 0) + 1 : 0;
                c.lastLine = text;
                if (c.stuck >= 3) await c.page.keyboard.press('Space').catch(() => {});
                else await c.page.locator('.story-box').first().click({ timeout: 1_000, force: true }).catch(() => {});
            }
            await sleep(400);
        }
    }

    /** What a client is doing, for a failure message. */
    const describe = page =>
        page
            .evaluate(() => {
                const api = window.__pmdTestApi;
                const s = api.dungeonState();
                return {
                    scene: api.currentScene(),
                    floor: s.floorNumber,
                    boss: api.runState().onBossFloor,
                    enemies: s.enemyCount,
                    prompt: api.playerPromptReady(),
                    phase: s.phase,
                    story: document.querySelector('.story-box')?.textContent?.slice(0, 60) ?? null,
                    dialogs: [...document.querySelectorAll('[role=dialog],[role=alertdialog]')].map(d => d.textContent.slice(0, 60)),
                };
            })
            .catch(e => String(e));

    async function endClip(film, name) {
        const stats = await film.end(join(CAPTURE, `${name}.mp4`));
        writeFileSync(join(CAPTURE, `${name}.json`), `${JSON.stringify({ beat: name, fps: FPS, ...stats }, null, 2)}\n`);
        if (stats.offBeat.length > maxOffBeat) {
            throw new Error(`${name}: ${stats.offBeat.length} frame(s) where game and film clocks disagreed`);
        }
        log(`   ${name}: ${stats.frames} frames in ${stats.wallSeconds.toFixed(0)}s`);
        return stats;
    }

    async function multiplayer({ browser, url }) {
        const clients = [];
        for (const [i, p] of shot.players.slice(0, playerCount).entries()) {
            const camera = i === 0;
            const c = await openClient(browser, url, {
                starter: p.starter,
                name: p.name,
                log,
                width: camera ? 1920 : 960,
                height: camera ? 1080 : 540,
            });
            clients.push({ ...c, name: p.name });
            log(`   ${p.name} (${p.starter}) is in the square`);
        }
        const [cam, ...rest] = clients;
        const companions = rest.map(c => c.page);
        await pair(clients);
        await setHudHidden(cam.page, true);

        let film;
        // ── the square ──────────────────────────────────────────────────
        if (!skip.has('hub')) {
        // Spread out on the real clock, then cross back past the camera on film.
        for (const [i, c] of rest.entries()) await holdReal(c.page, shot.hub.spread[i], shot.hub.spreadMs);
        await sleep(1500);
        // Park the camera on the group, closer than the follow zoom, so the
        // name over every teammate's head is readable at 1080p.
        await cam.page.evaluate(z => {
            const me = window.__pmdTestApi.cameraSample();
            return window.__pmdTestApi.cameraFly({ fromX: me.x, fromY: me.y + 20, toX: me.x, toY: me.y + 20, zoom: z, ms: 0, refollow: false });
        }, shot.hub.zoom);
        film = await startFilm(cam.page, { fps: FPS, companions });
        const legs = shot.hub.walk;
        for (const leg of legs) {
            for (const [i, c] of clients.entries()) for (const k of leg[i] ?? []) await c.page.keyboard.down(k);
            await film.seconds(leg.seconds ?? shot.hub.legSeconds);
            for (const [i, c] of clients.entries()) for (const k of leg[i] ?? []) await c.page.keyboard.up(k);
        }
        await endClip(film, 'mp-hub');
        }

        // ── a floor, together ───────────────────────────────────────────
        await cam.page.evaluate(s => window.__pmdTestApi.pinNextRunSeed(s), shot.dungeon.seed);
        await cam.page.evaluate(id => window.__pmdTestApi.enterDungeon(id), shot.dungeon.id);
        for (const c of clients) {
            await until(
                c.page,
                () => window.__pmdTestApi.dungeonState().dungeonActive && window.__pmdTestApi.playerPromptReady(),
                { label: `${c.name} on the floor`, timeout: 120_000 },
            );
        }
        await sleep(2500);
        if (!(await cam.page.evaluate(() => window.__pmdTestApi.dungeonState().enemyCount > 0))) {
            await cam.page.evaluate(r => window.__pmdTestApi.forceMonsterHouse(r), shot.dungeon.monsterHouseRadius);
            await sleep(2000);
        }
        if (!skip.has('dungeon')) {
            await setHudHidden(cam.page, true);
            // A clear floor: the seeded fog washed the whole shot pale.
            for (const c of clients) await c.page.evaluate(() => window.__pmdTestApi.clearWeather?.());
            await sleep(1500);
            await frameFight(cam.page, shot.dungeon.zoom);
            film = await startFilm(cam.page, { fps: FPS, companions });
            await partyFight(film, clients, shot.dungeon.seconds);
            await endClip(film, 'mp-dungeon');
        }

        // ── the guardian ────────────────────────────────────────────────
        // Everyone takes the stairs to the arena; in a party that is the
        // stairs vote, which opens when the first client arrives.
        for (const c of clients) await c.page.evaluate(() => window.__pmdTestApi.jumpToFloor(999));
        for (const c of clients) {
            await until(c.page, () => window.__pmdTestApi.runState().onBossFloor, {
                label: `${c.name} in the arena`,
                timeout: 120_000,
            });
        }
        await clickThroughStory(clients, async () => {
            for (const c of clients) {
                const ok = await c.page
                    .evaluate(
                        () => window.__pmdTestApi.playerPromptReady() && !document.querySelector('.story-box'),
                    )
                    .catch(() => false);
                if (!ok) return false;
            }
            return true;
        });
        await sleep(1500);
        await setHudHidden(cam.page, true);
        await frameFight(cam.page, shot.boss.zoom);
        film = await startFilm(cam.page, { fps: FPS, companions });
        await partyFight(film, clients, shot.boss.seconds);
        await endClip(film, 'mp-boss');

        for (const c of clients) await c.context.close().catch(() => {});
        return { clips: ['mp-hub', 'mp-dungeon', 'mp-boss'].filter(n => existsSync(join(CAPTURE, `${n}.mp4`))) };
    }

    return { multiplayer };
}
