/**
 * The single-player beats of the title intro. Each boots its own client,
 * sets up on the REAL clock (loading, walking in, opening a counter), and
 * films only what the edit uses, on the stepped clock.
 *
 * A beat returns `{ film, page }` (still running — the driver ends it and
 * judges the take) or, for a stills beat, a plain report object.
 */

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { nextFrames, openClient, setHudHidden, sleep, startFilm, until } from './lib.mjs';

export function singlePlayerBeats({ EDIT, FPS, CAPTURE, opt, log }) {
    /**
     * 0–3 s: the sky over the square. A camera flight from high over the
     * painting's north-west down onto the fountain, with the HUD hidden so it is
     * just the town — NPCs wandering and the map's own animations playing.
     */
    async function hub({ browser, url }) {
        const { page } = await openClient(browser, url, { starter: 'Pikachu', name: 'Pikachu', log });
        await setHudHidden(page, true, { overlays: true });
        // The square fades in from black on arrival; let that finish off camera.
        await sleep(2500);
        const shot = EDIT.shots.hub;
        const film = await startFilm(page, { fps: FPS });
        await film.during(() => page.evaluate(o => window.__pmdTestApi.cameraFly(o), { ...shot.flight, refollow: false }));
        await film.frames(Math.round((shot.tailSeconds ?? 0) * FPS));
        return { film, page };
    }

    /**
     * 3–8 s: every dungeon in the registry, first floor, one still each. The
     * flip-book itself is assembled by `stitch.sh` from `edit.json`, so which
     * dungeons are held longer is an edit decision, not a re-capture.
     *
     * Stills are PLAIN screenshots (no stepped clock): nothing moves in one.
     * The leader holds Farsight Specs, the item that unlocks the dungeon camera —
     * without it the scene pins the zoom back to ×5 every frame, and ×5 shows a
     * room, not a map. `--only a,b` re-shoots just those ids.
     */
    const BLANK_STILL_BYTES = 25_000;

    async function dungeons({ browser, url }) {
        const shot = EDIT.shots.dungeons;
        const dir = join(CAPTURE, 'dungeons');
        mkdirSync(dir, { recursive: true });
        const { page } = await openClient(browser, url, { starter: 'Pikachu', name: 'Pikachu', log });
        const roster = await page.evaluate(() => window.__pmdTestApi.getRoster());
        for (const member of roster.filter(m => m.partySlot >= 0)) {
            await page.evaluate(
                ([id, item]) => window.__pmdTestApi.updateRosterEntry(id, { heldItem: item }),
                [member.id, 'farsight_specs'],
            );
        }
        const list = (await page.evaluate(() => window.__pmdTestApi.titleNumbers())).dungeonList;
        const only = opt('only', '').split(',').filter(Boolean);
        const shots = [];
        for (const [i, d] of list.entries()) {
            if (only.length && !only.includes(d.id)) continue;
            const file = join(dir, `${String(i + 1).padStart(3, '0')}-${d.id}.jpg`);
            const started = Date.now();
            await until(page, () => window.__pmdTestApi.currentScene() === 'HubWorldScene', {
                label: 'the square', timeout: 90_000,
            });
            if (!(await page.evaluate(id => window.__pmdTestApi.enterDungeon(id), d.id))) {
                throw new Error(`enterDungeon refused ${d.id}`);
            }
            await until(
                page,
                () => {
                    const s = window.__pmdTestApi.dungeonState();
                    return s.dungeonActive && !!s.player && window.__pmdTestApi.playerPromptReady();
                },
                { label: `${d.id} floor`, timeout: 90_000 },
            );
            await setHudHidden(page, true, { overlays: true });
            // The floor fades in and the enemies' sheets arrive after the tiles.
            await sleep(shot.settleMs);
            const [x, y] = await dungeonFraming(page, shot.zoom);
            await page.evaluate(
                ([cx, cy, zoom]) =>
                    window.__pmdTestApi.cameraFly({ fromX: cx, fromY: cy, toX: cx, toY: cy, zoom, ms: 0, refollow: false }),
                [x, y, shot.zoom],
            );
            await nextFrames(page, 3);
            await page.screenshot({ path: file, type: 'jpeg', quality: 95 });
            // A floor whose tiles have not painted yet is one flat colour, and a
            // flat 1080p JPEG is a few KB where a real floor is 150+. Wait and
            // shoot again rather than put a blank page in the flip-book.
            for (let retry = 0; retry < 4 && statSync(file).size < BLANK_STILL_BYTES; retry++) {
                log(`   ${d.id}: still looks blank (${statSync(file).size} B), waiting`);
                await sleep(2000);
                await nextFrames(page, 3);
                await page.screenshot({ path: file, type: 'jpeg', quality: 95 });
            }
            await setHudHidden(page, false);
            await page.evaluate(() => window.__pmdTestApi.leaveDungeon());
            shots.push({ id: d.id, name: d.name, file });
            log(`   ${String(i + 1).padStart(3)} ${d.id} (${((Date.now() - started) / 1000).toFixed(1)}s)`);
        }
        // An `--only` re-shoot merges into the manifest instead of replacing it.
        const manifest = join(dir, 'stills.json');
        const previous = only.length && existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')) : [];
        const merged = [...previous.filter(p => !shots.some(s => s.id === p.id)), ...shots].sort((a, b) =>
            a.file.localeCompare(b.file),
        );
        writeFileSync(manifest, `${JSON.stringify(merged, null, 2)}\n`);
        return { stills: shots.length };
    }

    /**
     * Where to point a zoomed-out dungeon camera: on the leader, but slid back
     * inside the map, so a spawn near the edge does not frame the black beyond
     * it. The map's size is walked off `tileAt` (null past the last column/row),
     * because floors range from 56×32 to 136×78 tiles.
     */
    async function dungeonFraming(page, zoom) {
        return page.evaluate(z => {
            const api = window.__pmdTestApi;
            const TILE = 24;
            let w = 0;
            while (w < 400 && api.tileAt(w, 0)) w++;
            let h = 0;
            while (h < 400 && api.tileAt(0, h)) h++;
            const me = api.cameraSample();
            const fit = (v, size, view) =>
                size * TILE <= view ? (size * TILE) / 2 : Math.min(Math.max(v, view / 2), size * TILE - view / 2);
            return [fit(me.x, w, innerWidth / z), fit(me.y, h, innerHeight / z)];
        }, zoom);
    }

    // ─── shared moves ────────────────────────────────────────────────────

    const boot = (browser, url, extra = {}) =>
        openClient(browser, url, { starter: 'Pikachu', name: 'Pikachu', log, ...extra });

    /** Take a road out of the square and wait for the district to stand up. */
    async function takeRoad(page, road, sceneKey) {
        await page.evaluate(r => window.__pmdTestApi.openRoad(r), road);
        await until(
            page,
            key =>
                window.__pmdTestApi.currentScene() === key &&
                window.__pmdTestApi.districtStations()?.stations?.length > 0,
            { label: sceneKey, timeout: 90_000, arg: sceneKey },
        );
        // Arrival fade + the district's NPC sheets.
        await sleep(2500);
    }

    /** Click the story box on until `pred(text)` holds. */
    async function readStoryUntil(page, pred, { maxClicks = 60 } = {}) {
        for (let i = 0; i < maxClicks; i++) {
            const text = await page.evaluate(() => document.querySelector('.story-box')?.textContent ?? null);
            if (text !== null && pred(text)) return text;
            if (text !== null) await page.locator('.story-box').first().click({ timeout: 2_000 }).catch(() => {});
            await sleep(text === null ? 400 : 700);
        }
        throw new Error('the story never reached the line this shot is waiting for');
    }

    /** Every party member holds Farsight Specs — the item that unlocks the dungeon zoom. */
    async function equipFarsight(page) {
        const roster = await page.evaluate(() => window.__pmdTestApi.getRoster());
        for (const member of roster.filter(m => m.partySlot >= 0)) {
            await page.evaluate(
                ([id, item]) => window.__pmdTestApi.updateRosterEntry(id, { heldItem: item }),
                [member.id, 'farsight_specs'],
            );
        }
    }

    /** Click a visible button by its text (accessible names differ from labels here). */
    const press = (page, text) => page.locator('button', { hasText: text }).first().click({ timeout: 10_000 });

    const ARROW = {
        '-1,-1': ['ArrowLeft', 'ArrowUp'], '0,-1': ['ArrowUp'], '1,-1': ['ArrowRight', 'ArrowUp'],
        '-1,0': ['ArrowLeft'], '1,0': ['ArrowRight'],
        '-1,1': ['ArrowLeft', 'ArrowDown'], '0,1': ['ArrowDown'], '1,1': ['ArrowRight', 'ArrowDown'],
    };

    /**
     * Fight on film: walk at the nearest enemy and, once beside it, swing
     * the leader's first move at it, for `seconds` of film. Turn-based, so
     * each action waits for the prompt; the frames between are animation.
     */
    async function fightOnFilm(film, page, seconds) {
        const end = film.count + Math.round(seconds * FPS);
        while (film.count < end) {
            const s = await page.evaluate(() => {
                const api = window.__pmdTestApi;
                const st = api.dungeonState();
                return { ready: api.playerPromptReady(), me: st.player?.position, moves: st.player?.moves, foes: st.enemies ?? [] };
            });
            if (!s.ready || !s.me || s.foes.length === 0) {
                await film.frames(1);
                continue;
            }
            const dist = f => Math.max(Math.abs(f.x - s.me.x), Math.abs(f.y - s.me.y));
            const foe = [...s.foes].sort((a, b) => dist(a) - dist(b))[0];
            const keys = ARROW[`${Math.sign(foe.x - s.me.x)},${Math.sign(foe.y - s.me.y)}`] ?? [];
            // A step — or, beside it, a turn to face it (the tile is taken).
            for (const k of keys) await page.keyboard.down(k);
            await film.frames(2);
            for (const k of keys) await page.keyboard.up(k);
            if (dist(foe) <= 1) {
                const first = s.moves?.[0];
                await page.evaluate(m => window.__pmdTestApi.useMove(m), first?.name ?? first);
            }
            await film.frames(2);
        }
    }

    /** Aim the camera between the leader and the nearest enemy, at `zoom`. */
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

    // ─── 8–12 s: the feature cuts ────────────────────────────────────────

    /** Blackjack: a hand dealt, the house turning its hole card. */
    async function casino({ browser, url }) {
        const { page } = await boot(browser, url);
        await page.evaluate(() => window.__pmdTestApi.earnMoney(5000));
        await setHudHidden(page, true);
        await sleep(2000);
        await page.evaluate(() => window.__pmdTestApi.openHubStation('casino'));
        await page.locator('button', { hasText: 'Bet & deal' }).waitFor({ timeout: 15_000 });
        await sleep(800);
        const film = await startFilm(page, { fps: FPS });
        await film.frames(6);
        await press(page, 'Bet & deal');
        await film.seconds(EDIT.shots.casino.seconds);
        return { film, page };
    }

    /** Coin toss: a bet on heads and the coin in the air. */
    async function coin({ browser, url }) {
        const { page } = await boot(browser, url);
        await page.evaluate(() => window.__pmdTestApi.earnMoney(5000));
        await setHudHidden(page, true);
        await sleep(2000);
        await page.evaluate(() => window.__pmdTestApi.openHubStation('casino'));
        await page.getByRole('tab', { name: /coin toss/i }).click({ timeout: 15_000 });
        await page.locator('button', { hasText: 'Bet on heads' }).waitFor({ timeout: 15_000 });
        await sleep(800);
        const film = await startFilm(page, { fps: FPS });
        await film.frames(6);
        await press(page, 'Bet on heads');
        await film.seconds(EDIT.shots.coin.seconds);
        return { film, page };
    }

    /** The Stadium: across the dance floor under the lights. */
    async function stadium({ browser, url }) {
        const { page } = await boot(browser, url);
        await setHudHidden(page, true);
        await takeRoad(page, 'north', 'DistrictNorthScene');
        await page.evaluate(() => window.__pmdTestApi.openDistrictStation('stadium'));
        await until(page, () => window.__pmdTestApi.currentScene() === 'ClubScene', { label: 'the Stadium', timeout: 60_000 });
        await sleep(3500);
        const film = await startFilm(page, { fps: FPS });
        for (const leg of EDIT.shots.stadium.walk) {
            for (const k of leg.keys) await page.keyboard.down(k);
            await film.seconds(leg.seconds);
            for (const k of leg.keys) await page.keyboard.up(k);
        }
        return { film, page };
    }

    /**
     * A legendary guardian at the roar: the boss floor of `shot.dungeon`,
     * the intro clicked through on the real clock to the line before, then
     * the roar (`story.guardian.snap.6`, after `EVT_Roar`) filmed as it types.
     */
    async function boss({ browser, url }) {
        const shot = EDIT.shots.boss;
        const { page } = await boot(browser, url);
        await equipFarsight(page);
        await setHudHidden(page, true);
        await sleep(1500);
        await page.evaluate(id => window.__pmdTestApi.enterDungeon(id), shot.dungeon);
        await until(page, () => window.__pmdTestApi.playerPromptReady(), { label: 'floor', timeout: 90_000 });
        await sleep(1000);
        await page.evaluate(() => window.__pmdTestApi.jumpToFloor(999));
        await until(page, () => window.__pmdTestApi.runState().onBossFloor, { label: 'boss floor', timeout: 90_000 });
        await readStoryUntil(page, t => t.includes(shot.lineBefore));
        await sleep(1500); // the line finishes typing
        // The guardian stands a few tiles north of the leader, which the
        // follow camera leaves half off the top: lift the frame onto both.
        await page.evaluate(([z, lift]) => {
            const me = window.__pmdTestApi.cameraSample();
            const y = me.y - lift;
            return window.__pmdTestApi.cameraFly({ fromX: me.x, fromY: y, toX: me.x, toY: y, zoom: z, ms: 0, refollow: false });
        }, [shot.zoom, shot.liftPx]);
        const film = await startFilm(page, { fps: FPS });
        await film.frames(3);
        await page.locator('.story-box').first().click();
        await film.seconds(shot.roarSeconds);
        await page.locator('.story-box').first().click();
        await film.seconds(shot.afterSeconds);
        return { film, page };
    }

    /** Fishing at the Landing: the bite, the strike, the catch. */
    async function fishing({ browser, url }) {
        const { page } = await boot(browser, url);
        await page.evaluate(() => window.__pmdTestApi.setFishingAssists(true, true));
        await setHudHidden(page, true, { hud: false });
        await takeRoad(page, 'south', 'DistrictSouthScene');
        // Cast on the frozen clock and step (unfilmed) to the bite: waiting
        // for it on the real clock left the scene canvas black on film.
        // Patient fishing holds the bite until the press.
        const film = await startFilm(page, { fps: FPS });
        await page.evaluate(() => window.__pmdTestApi.startFishing());
        if (!(await film.settle(() => window.__pmdTestApi.fishingState().phase === 'bite', { maxFrames: 20 * FPS }))) {
            throw new Error('no bite in 20s of game time');
        }
        await film.seconds(0.4);
        await page.evaluate(() => window.__pmdTestApi.fishingPress());
        await film.seconds(0.4);
        await page.evaluate(() => window.__pmdTestApi.fishingPress());
        await film.seconds(EDIT.shots.fishing.catchSeconds);
        return { film, page };
    }

    /**
     * The dojo: Marowak's first lesson, framed on the mat. Its Gate is Act 1
     * (`act1.lugia`), so that beat is spent before Play.
     */
    async function dojo({ browser, url }) {
        const shot = EDIT.shots.dojo;
        const { page } = await boot(browser, url, { beats: ['act1.lugia'] });
        await equipFarsight(page);
        await setHudHidden(page, true);
        await takeRoad(page, 'north', 'DistrictNorthScene');
        // Resolves only when the bout starts, so it is not awaited here.
        void page.evaluate(() => window.__pmdTestApi.openDistrictStation('dojo')).catch(() => {});
        for (let i = 0; i < 20 && !(await page.locator('button', { hasText: 'Step up' }).count()); i++) {
            await page.locator('.story-box').first().click({ timeout: 1_000 }).catch(() => {});
            await sleep(700);
        }
        await press(page, 'Step up');
        await press(page, 'Step onto the mat');
        await until(
            page,
            () => window.__pmdTestApi.dungeonState().enemyCount > 0 && window.__pmdTestApi.playerPromptReady(),
            { label: 'the bout', timeout: 90_000 },
        );
        await sleep(1500);
        await frameFight(page, shot.zoom);
        const film = await startFilm(page, { fps: FPS });
        await fightOnFilm(film, page, shot.seconds);
        return { film, page };
    }

    /**
     * The Trade Post with its Market page stocked. Signed out, the Post shows
     * its offline face — the last page the server served — and a fresh
     * browser has never been served one, so `shots.post.staged` seeds that
     * cache with real items (README: "The Trade Post shot").
     */
    async function post({ browser, url }) {
        const shot = EDIT.shots.post;
        const now = Date.now();
        const market = {
            items: shot.listings.map((l, i) => ({
                id: 9000 + i,
                sellerId: 100 + i,
                sellerTeamName: l.seller,
                kind: 'item',
                itemId: l.item,
                qty: l.qty,
                pokemon: null,
                priceEach: l.price,
                total: l.price * l.qty,
                status: 'active',
                expiresAt: new Date(now + 3 * 86_400_000).toISOString(),
                createdAt: new Date(now - 60_000 * (i * 7 + 3)).toISOString(),
                soldAt: null,
            })),
            nextCursor: null,
            hasMore: false,
        };
        const initScript = shot.staged
            ? { content: `try { localStorage.setItem('pmd-market-cache-v2', ${JSON.stringify(JSON.stringify(market))}); } catch {}` }
            : undefined;
        const { page } = await boot(browser, url, { initScript });
        await setHudHidden(page, true);
        await sleep(2000);
        const film = await startFilm(page, { fps: FPS });
        await film.frames(3);
        await page.evaluate(() => window.__pmdTestApi.openHubStation('post'));
        await film.seconds(shot.seconds);
        return { film, page };
    }

    /**
     * Home: inside the house with the editor open, furniture going down a
     * piece at a time (`homeEditor.place`, the editor's own commit).
     */
    async function home({ browser, url }) {
        const shot = EDIT.shots.home;
        const { page } = await boot(browser, url);
        await page.evaluate(async ids => {
            await window.__pmdTestApi.setHomeTier(2);
            for (const id of ids) await window.__pmdTestApi.addToBag(id, 2);
        }, shot.pieces.map(p => p.id));
        await setHudHidden(page, true);
        await page.evaluate(() => window.__pmdTestApi.openPlot());
        await until(page, () => window.__pmdTestApi.currentScene() === 'PlotScene', { label: 'the plot', timeout: 60_000 });
        await sleep(2000);
        let inside = false;
        for (let i = 0; i < 20 && !inside; i++) {
            inside = await page.evaluate(() => window.__pmdTestApi.openPlotHouse());
            if (!inside) await sleep(500);
        }
        if (!inside) throw new Error('never got inside the house');
        await sleep(2000);
        await page.evaluate(() => window.__pmdTestApi.homeEditor.open());
        await sleep(1500);
        const film = await startFilm(page, { fps: FPS });
        await film.frames(4);
        for (const piece of shot.pieces) {
            await page.evaluate(
                ([id, x, y]) => {
                    const e = window.__pmdTestApi.homeEditor;
                    e.select(id);
                    e.cursor(x, y);
                },
                [piece.id, piece.x, piece.y],
            );
            await film.frames(4);
            await page.evaluate(() => window.__pmdTestApi.homeEditor.place());
            await film.seconds(shot.beatSeconds);
        }
        return { film, page };
    }

    return { hub, dungeons, casino, coin, stadium, boss, fishing, dojo, post, home };
}
