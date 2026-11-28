/**
 * The single-player beats of the title intro. Each boots its own client,
 * sets up on the REAL clock (loading, walking in, opening a counter), and
 * films only what the edit uses, on the stepped clock.
 *
 * A beat returns `{ film, page }` (still running — the driver ends it and
 * judges the take) or, when it films several clips itself, `{ clips }`.
 *
 * ## What the second cut changed, and why (owner review, 2026-09-22)
 *
 * - **No in-engine zoom.** A Phaser zoom that changes every frame re-snaps
 *   every pixel-art edge to a new device pixel, which shimmered. Flyovers now
 *   pan at ONE zoom, on a straight line at a constant speed, and the slow
 *   push-in is done by ffmpeg on the finished frames (`zoom` in edit.json).
 * - **No flip-book.** 104 stills at a frame each read as a strobe. Three
 *   floors are shown instead, each long enough to see, with a Monster House
 *   wave sprung so the floor is busy and two rounds of real actions filmed.
 * - **Nothing under two seconds** except a boss roar (one second), and no
 *   words on screen except the multiplayer title — the edit list holds the
 *   rule, the beats just film enough to cut from.
 */

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { nextFrames, openClient, setHudHidden, sleep, startFilm, until, walkOnFilm } from './lib.mjs';

export function singlePlayerBeats({ EDIT, FPS, CAPTURE, opt, log, maxOffBeat = 3 }) {
    const boot = (browser, url, extra = {}) =>
        openClient(browser, url, { starter: 'Pikachu', name: 'Pikachu', log, ...extra });

    /** End one clip of a multi-clip beat the way the driver would, and judge it. */
    async function endClip(film, name, notes = {}) {
        const stats = await film.end(join(CAPTURE, `${name}.mp4`));
        writeFileSync(
            join(CAPTURE, `${name}.json`),
            `${JSON.stringify({ beat: name, fps: FPS, ...stats, ...notes }, null, 2)}\n`,
        );
        if (stats.offBeat.length > maxOffBeat) {
            throw new Error(`${name}: ${stats.offBeat.length} frame(s) where game and film clocks disagreed`);
        }
        log(`   ${name}: ${stats.frames} frames (${stats.seconds.toFixed(2)}s) in ${stats.wallSeconds.toFixed(0)}s`);
        return stats;
    }

    /**
     * A steady pan: one zoom, a straight line, constant speed. `flight` is
     * relative to the leader's spot unless it names absolute `fromX`…, so
     * the same shape pans every district the same way regardless of where
     * that map's door drops the walker.
     *
     * Two halves, and the split is load-bearing: `parkForPan` runs on the
     * REAL clock, before the film starts, because `cameraFly` resolves off a
     * tween — and a tween on a frozen clock never completes (the first take
     * of the second cut hung here for eight minutes). `flyPan` then runs the
     * flight under `film.during`, which is what steps the clock.
     */
    async function parkForPan(page, flight) {
        const abs = await page.evaluate(f => {
            const api = window.__pmdTestApi;
            const me = api.cameraSample();
            const at = (v, base) => (typeof v === 'number' ? v : base);
            const want = {
                fromX: at(f.fromX, me.x + (f.dx0 ?? 0)),
                fromY: at(f.fromY, me.y + (f.dy0 ?? 0)),
                toX: at(f.toX, me.x + (f.dx1 ?? 0)),
                toY: at(f.toY, me.y + (f.dy1 ?? 0)),
            };
            // Keep the whole flight inside the map: a district is smaller
            // than the square, and a view centre nearer an edge than half a
            // view films black past it. On an axis where the map is smaller
            // than the view, the centre is the map's centre and that axis
            // does not pan at all.
            const b = api.cameraBounds?.();
            if (!b?.useBounds) return want;
            const viewW = b.viewWidth / f.zoom;
            const viewH = b.viewHeight / f.zoom;
            const clampAxis = (v, start, size, view) =>
                size <= view ? start + size / 2 : Math.min(Math.max(v, start + view / 2), start + size - view / 2);
            return {
                fromX: clampAxis(want.fromX, b.x, b.width, viewW),
                fromY: clampAxis(want.fromY, b.y, b.height, viewH),
                toX: clampAxis(want.toX, b.x, b.width, viewW),
                toY: clampAxis(want.toY, b.y, b.height, viewH),
            };
        }, flight);
        // Park on the start point (ms 0) so the first frame is already the shot.
        await page.evaluate(
            o => window.__pmdTestApi.cameraFly({ ...o, ms: 0, refollow: false }),
            { fromX: abs.fromX, fromY: abs.fromY, toX: abs.fromX, toY: abs.fromY, zoom: flight.zoom },
        );
        await nextFrames(page, 2);
        return abs;
    }

    async function flyPan(film, page, abs, flight) {
        // Linear, on purpose: an ease reads as the camera hesitating, and the
        // review asked for one steady direction.
        await film.during(
            () =>
                page.evaluate(o => window.__pmdTestApi.cameraFly(o), {
                    ...abs,
                    zoom: flight.zoom,
                    fromZoom: flight.zoom,
                    ms: flight.ms,
                    ease: 'Linear',
                    refollow: false,
                }),
            { maxSeconds: flight.ms / 1000 + 2 },
        );
        await film.frames(Math.round((flight.tailSeconds ?? 0.2) * FPS));
    }

    /** Park, roll, fly: the whole flyover for a page already standing on its map. */
    async function filmPan(page, flight) {
        const abs = await parkForPan(page, flight);
        const film = await startFilm(page, { fps: FPS });
        await flyPan(film, page, abs, flight);
        return film;
    }

    /** The square from above: townsfolk wandering, the map's own animations playing. */
    async function hub({ browser, url }) {
        const { page } = await boot(browser, url);
        await setHudHidden(page, true, { overlays: true });
        // The square fades in from black on arrival; let that finish off camera.
        await sleep(2500);
        const film = await filmPan(page, EDIT.shots.hub.flight);
        return { film, page };
    }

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

    /** The Guild Grounds, panned the same way as the square. */
    async function north({ browser, url }) {
        const { page } = await boot(browser, url);
        await setHudHidden(page, true, { overlays: true });
        await takeRoad(page, 'north', 'DistrictNorthScene');
        const film = await filmPan(page, EDIT.shots.north.flight);
        return { film, page };
    }

    /** The Landing — the pier and the pond — panned the same way. */
    async function south({ browser, url }) {
        const { page } = await boot(browser, url);
        await setHudHidden(page, true, { overlays: true });
        await takeRoad(page, 'south', 'DistrictSouthScene');
        const film = await filmPan(page, EDIT.shots.south.flight);
        return { film, page };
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

    /** Enter `id` from the square and wait for the leader's first prompt. */
    async function enterFloor(page, id, seed) {
        await until(page, () => window.__pmdTestApi.currentScene() === 'HubWorldScene', {
            label: 'the square', timeout: 90_000,
        });
        if (seed) await page.evaluate(s => window.__pmdTestApi.pinNextRunSeed(s), seed);
        if (!(await page.evaluate(d => window.__pmdTestApi.enterDungeon(d), id))) {
            throw new Error(`enterDungeon refused ${id}`);
        }
        await until(
            page,
            () => {
                const s = window.__pmdTestApi.dungeonState();
                return s.dungeonActive && !!s.player && window.__pmdTestApi.playerPromptReady();
            },
            { label: `${id} floor`, timeout: 90_000 },
        );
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

    const ARROW = {
        '-1,-1': ['ArrowLeft', 'ArrowUp'], '0,-1': ['ArrowUp'], '1,-1': ['ArrowRight', 'ArrowUp'],
        '-1,0': ['ArrowLeft'], '1,0': ['ArrowRight'],
        '-1,1': ['ArrowLeft', 'ArrowDown'], '0,1': ['ArrowDown'], '1,1': ['ArrowRight', 'ArrowDown'],
    };

    /**
     * Fight on film: walk at the nearest enemy and, once beside it, swing
     * the leader's first move at it, for `seconds` of film. Turn-based, so
     * each action waits for the prompt; the frames between are animation —
     * and every round the enemies and the allies take their own actions,
     * which is what makes a busy floor look alive.
     */
    async function fightOnFilm(film, page, seconds) {
        const end = film.count + Math.round(seconds * FPS);
        while (film.count < end) {
            const s = await page.evaluate(() => {
                const api = window.__pmdTestApi;
                const st = api.dungeonState();
                return { ready: api.playerPromptReady(), me: st.player?.position, moves: st.player?.moves, foes: st.enemies ?? [] };
            });
            if (!s.ready || !s.me) {
                await film.frames(1);
                continue;
            }
            if (s.foes.length === 0) {
                await page.evaluate(() => window.__pmdTestApi.waitTurn());
                await film.frames(4);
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

    /**
     * Three floors, alive: each one entered, a Monster House wave sprung
     * around the party so there is a crowd, the camera pulled back onto the
     * map, then `seconds` of real rounds — the leader closing on the nearest
     * enemy while everything else on the floor walks and attacks. One clip
     * per floor (`dungeon-<id>.mp4`); the edit dips to black between them.
     */
    async function dungeons({ browser, url }) {
        const shot = EDIT.shots.dungeons;
        const { page } = await boot(browser, url);
        await equipFarsight(page);
        const clips = [];
        for (const floor of shot.floors) {
            await enterFloor(page, floor.id, floor.seed);
            await setHudHidden(page, true, { overlays: true });
            // The floor fades in and the enemies' sheets arrive after the tiles.
            await sleep(shot.settleMs);
            await page.evaluate(r => window.__pmdTestApi.forceMonsterHouse(r), floor.radius ?? shot.radius);
            await sleep(shot.waveMs);
            const [x, y] = await dungeonFraming(page, floor.zoom ?? shot.zoom);
            await page.evaluate(
                ([cx, cy, zoom]) =>
                    window.__pmdTestApi.cameraFly({ fromX: cx, fromY: cy, toX: cx, toY: cy, zoom, ms: 0, refollow: false }),
                [x, y, floor.zoom ?? shot.zoom],
            );
            await nextFrames(page, 3);
            const film = await startFilm(page, { fps: FPS });
            await fightOnFilm(film, page, shot.seconds);
            const name = `dungeon-${floor.id}`;
            await endClip(film, name, { dungeon: floor.id });
            clips.push(name);
            await setHudHidden(page, false);
            await page.evaluate(() => window.__pmdTestApi.leaveDungeon());
        }
        return { clips };
    }

    /** Click the story box on until `pred(text)` holds. */
    async function readStoryUntil(page, pred, { maxClicks = 400 } = {}) {
        let seen;
        for (let i = 0; i < maxClicks; i++) {
            const text = await page.evaluate(() => document.querySelector('.story-box')?.textContent ?? null);
            if (text !== null && pred(text)) return text;
            if (text !== seen) log(`   story: ${JSON.stringify(text)?.slice(0, 120)} scene=${await page.evaluate(() => JSON.stringify([window.__pmdTestApi.currentScene(), window.__pmdTestApi.runState?.()]).slice(0, 200))}`);
            seen = text;
            if (text !== null) await page.locator('.story-box').first().click({ timeout: 2_000 }).catch(() => {});
            await sleep(text === null ? 400 : 700);
        }
        throw new Error('the story never reached the line this shot is waiting for');
    }

    /**
     * Legendary guardians at the roar, one clip each (`boss-<id>.mp4`): the
     * boss floor of each dungeon, the intro clicked through on the real
     * clock to the line before, then the roar filmed as it types. A guardian
     * with its own cutscene (Mewtwo) names its own `lineBefore`.
     */
    async function bosses({ browser, url }) {
        const shot = EDIT.shots.bosses;
        const { page } = await boot(browser, url);
        await equipFarsight(page);
        const clips = [];
        // BOSSES_ONLY=tiny-woods,… films a subset (one arena is ~1 min).
        const only = process.env.BOSSES_ONLY?.split(',');
        for (const b of shot.list.filter(x => !only || only.includes(x.dungeon))) {
            await enterFloor(page, b.dungeon);
            await setHudHidden(page, true);
            await sleep(1000);
            await page.evaluate(() => window.__pmdTestApi.jumpToFloor(999));
            await until(page, () => window.__pmdTestApi.runState().onBossFloor, { label: `${b.dungeon} arena`, timeout: 90_000 });
            await readStoryUntil(page, t => t.includes(b.lineBefore ?? shot.lineBefore));
            await sleep(1500); // the line finishes typing
            // `skip`: lines to click past (on the real clock) before filming —
            // the guardian's three "……" before he snaps (boss-cutscene.ts).
            for (let i = 0; i < (b.skip ?? 0); i++) {
                await page.locator('.story-box').first().click();
                await sleep(1200);
            }
            // The guardian stands a few tiles north of the leader, which the
            // follow camera leaves half off the top: lift the frame onto both.
            await page.evaluate(([z, lift]) => {
                const me = window.__pmdTestApi.cameraSample();
                const y = me.y - lift;
                return window.__pmdTestApi.cameraFly({ fromX: me.x, fromY: y, toX: me.x, toY: y, zoom: z, ms: 0, refollow: false });
            }, [b.zoom ?? shot.zoom, b.liftPx ?? shot.liftPx]);
            const film = await startFilm(page, { fps: FPS });
            await film.frames(3);
            await page.locator('.story-box').first().click();
            await film.seconds(b.roarSeconds ?? shot.roarSeconds);
            await page.locator('.story-box').first().click();
            await film.seconds(b.afterSeconds ?? shot.afterSeconds);
            const name = `boss-${b.dungeon}`;
            await endClip(film, name, { dungeon: b.dungeon });
            clips.push(name);
            await setHudHidden(page, false);
            await page.evaluate(() => window.__pmdTestApi.leaveDungeon());
        }
        return { clips };
    }

    /**
     * The Stadium: a few steps onto the dance floor under the lights, then
     * the rhythm game itself — the note highway coming down over the floor.
     * The HUD stays because the highway is drawn in it; only the chat hides.
     */
    async function stadium({ browser, url }) {
        const shot = EDIT.shots.stadium;
        const { page } = await boot(browser, url);
        await setHudHidden(page, true, { hud: false });
        await takeRoad(page, 'north', 'DistrictNorthScene');
        await page.evaluate(() => window.__pmdTestApi.openDistrictStation('stadium'));
        await until(page, () => window.__pmdTestApi.currentScene() === 'ClubScene', { label: 'the Stadium', timeout: 60_000 });
        await sleep(3500);
        const film = await startFilm(page, { fps: FPS });
        for (const leg of shot.walk) {
            for (const k of leg.keys) await page.keyboard.down(k);
            await film.seconds(leg.seconds);
            for (const k of leg.keys) await page.keyboard.up(k);
        }
        if (!(await page.evaluate(() => window.__pmdTestApi.startRhythmRun()))) {
            throw new Error('the club would not start a rhythm run');
        }
        // Play it: each stepped frame, press the lane of any note that has
        // reached the receptor (`progress` 1) and has not been pressed yet.
        // Nobody at the keyboard means every note reads "Miss", and a wall
        // of misses is not the showcase.
        const pressed = new Set();
        const end = film.count + Math.round(shot.runSeconds * FPS);
        while (film.count < end) {
            const due = await page.evaluate(
                ([seen, from]) => {
                    const api = window.__pmdTestApi;
                    const state = api.rhythmNotes?.();
                    if (!state?.running) return [];
                    const hits = state.notes.filter(n => n.progress >= from && !seen.includes(n.index));
                    for (const n of hits) api.rhythmPress(n.lane);
                    return hits.map(n => n.index);
                },
                [[...pressed], shot.pressAtProgress ?? 0.97],
            );
            for (const i of due) pressed.add(i);
            await film.frames(1);
        }
        return { film, page };
    }

    /** Fishing at the Landing: the bite, the strike, the catch. */
    async function fishing({ browser, url }) {
        const { page } = await boot(browser, url);
        await setHudHidden(page, true, { hud: false });
        await takeRoad(page, 'south', 'DistrictSouthScene');
        // The lake opens on a wide camera and snaps in to the dock (owner
        // 2026-11-23: "cut too abruptly to another fishing camera scene"), so
        // the view is opened and left to settle on the real clock, and the
        // film starts on the resting dock camera.
        // The lake's sky follows the server clock in New York time, so an evening capture came out at night:
        // the clock is pinned to early afternoon there, whenever the film is shot.
        const nyHours = (() => {
            const [h, m] = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
                .format(new Date())
                .split(':')
                .map(Number);
            return h + m / 60;
        })();
        await page.evaluate(offsetMs => window.__pmdTestApi.serverClock({ offsetMs, trusted: true }), Math.round((13 - nyHours) * 3_600_000));
        await page.evaluate(() => window.__pmdTestApi.openHubStation('pond'));
        await until(page, () => !!window.__pmdTestApi.fishingState?.(), { label: 'the pond', timeout: 60_000 });
        await sleep(12_000);
        // Owner 2026-11-27 ("the quality seems low, and on the right edge a
        // dialog pops up"): the shot was a 1.5x crop of the full view, with
        // the reel's panel sliding in at its edge. So the lake is filmed
        // clean, with the pond's bar, log, tools and reel panel off (the
        // bite's "!" and the catch's leap are drawn in the lake itself), and
        // the lake's own camera does the zoom, at full resolution.
        for (let i = 0; i < (EDIT.shots.fishing.zoomIn ?? 0); i++) {
            await page.getByRole('button', { name: /zoom in/i }).first().click();
            await sleep(350);
        }
        await page.evaluate(() => {
            const tag = document.createElement('style');
            tag.id = 'title-capture-clean-lake';
            tag.textContent =
                'app-pond-overlay * { visibility: hidden !important; } app-pond-overlay canvas { visibility: visible !important; } app-pond-overlay .bar { display: none !important; }';
            document.head.appendChild(tag);
        });
        await sleep(1500);
        await page.evaluate(() => window.__pmdTestApi.fishingAutoReel(true));
        const film = await startFilm(page, { fps: FPS });
        await film.seconds(0.8);
        await page.evaluate(() => window.__pmdTestApi.castFishing());
        if (!(await film.settle(() => window.__pmdTestApi.fishingState().phase === 'bite', { maxFrames: 40 * FPS }))) {
            const st = await page.evaluate(() => window.__pmdTestApi.fishingState());
            throw new Error(`no bite in 40s of game time (state ${JSON.stringify(st)})`);
        }
        await film.seconds(0.5);
        const strikeFrame = film.count;
        await page.evaluate(() => window.__pmdTestApi.fishingPress());
        // The reference controller reels it in, ON FILM (owner 2026-11-27: "it seems to stutter when reeling in,
        // like we skipped ahead": `settle` steps without shooting, so the reel was a hole in the clip and the
        // water jumped across it). The film runs on through the landing and its leap.
        let landed = false;
        for (let i = 0; i < 30 * FPS && !landed; i++) {
            await film.frames(1);
            landed = await page.evaluate(() => ['landed', 'missed'].includes(window.__pmdTestApi.fishingState().phase));
        }
        console.log(`[fishing] strike at film frame ${strikeFrame}, landed at ${film.count}`);
        console.log(`[fishing] reel ended: ${await page.evaluate(() => window.__pmdTestApi.fishingState().phase)} (settled ${landed})`);
        await film.seconds(EDIT.shots.fishing.catchSeconds);
        return { film, page };
    }

    /**
     * Home, decked out: the room re-skinned from animated swatches (a floor
     * and a wall that move on their own) and furnished, then filmed as a
     * visitor first sees it.
     *
     * Decorating happens from the PLOT, before stepping inside: the room is
     * built from the saved layout on entry and is not repainted under the
     * walker's feet, so a swatch applied from within is saved but invisible
     * until the next visit. The editor can target the interior from outside
     * (`homeEditor.inside(true)`), which is what makes this a single entry.
     */
    async function home({ browser, url }) {
        const shot = EDIT.shots.home;
        // Staged as the owner's preview still is (preview-stills.mjs): the
        // room dressed in the editor, entered in 3D at the High preset.
        const { stageRoom } = await import('./preview-stills.mjs');
        const { page } = await stageRoom(browser, url, shot, log);
        // A walked take starts at the door (stageRoom hides the "[E] Leave" prompt) and walks in on the film's
        // own clock; a standing take steps off the door first, in real time.
        for (const step of shot.walk ? [] : shot.stillWalk ?? [{ key: 'ArrowUp', ms: shot.stepInMs ?? 650 }]) {
            await page.keyboard.down(step.key);
            await sleep(step.ms);
            await page.keyboard.up(step.key);
        }
        await sleep(800);
        const film = await startFilm(page, { fps: FPS });
        // `walk` is honored, but the 3D room's walker moves on real time, not the film clock (a held key crosses
        // the floor in a few film frames), so edit.json leaves it out until the game steps that walker by game time.
        if (shot.walk) await walkOnFilm(page, film, shot.walk);
        else await film.seconds(shot.seconds);
        return { film, page };
    }

    // ─── kept from the first cut, not in the current edit ───────────────

    const press = (page, text) => page.locator('button', { hasText: text }).first().click({ timeout: 10_000 });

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

    /** The dojo: Marowak's first lesson, framed on the mat (Act 1's `act1.lugia` beat spent first). */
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

    /** The Trade Post with its Market page stocked from a seeded offline cache (README: "The Trade Post shot"). */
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

    return { hub, north, south, dungeons, stadium, fishing, home, bosses, casino, coin, dojo, post };
}
