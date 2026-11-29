import type { BossSceneCameraHost, BossSceneCameraTuning, SceneCamera } from './boss-scene-camera';
import { BossSceneCamera } from './boss-scene-camera';
import type { Cover, Rect } from './cutscene-framing';
import { rectAround, rectInClearView } from './cutscene-framing';

const TILE = 24;
const at = (tx: number, ty: number, w = 32, h = 40): Rect => rectAround((tx + 0.5) * TILE, (ty + 0.5) * TILE, w, h);

const TUNING: BossSceneCameraTuning = {
    minZoom: 2,
    minTileCssPx: 20,
    zoomStep: 0.5,
    marginPx: 12,
    easeInMs: 700,
    easeOutMs: 600,
    adjustMs: 400,
};

/** A Phaser camera's centre/zoom arithmetic, and the follow as a flag. */
class FakeCamera implements SceneCamera {
    zoom = 5;
    scrollX = 0;
    scrollY = 0;
    width = 1920;
    height = 1080;
    following = true;
    setZoom(zoom: number) {
        this.zoom = zoom;
    }
    centerOn(x: number, y: number) {
        this.scrollX = x - this.width / 2;
        this.scrollY = y - this.height / 2;
    }
    stopFollow() {
        this.following = false;
    }
    get centre() {
        return { x: this.scrollX + this.width / 2, y: this.scrollY + this.height / 2 };
    }
}

const BOX: Cover = { x: 32, y: 692, width: 1856, height: 336, edge: 'bottom' };
const LEADER = { x: 10.5 * TILE, y: 8.5 * TILE };

function stage(over: Partial<BossSceneCameraHost> = {}) {
    const camera = new FakeCamera();
    camera.centerOn(LEADER.x, LEADER.y);
    const state = {
        reduced: false,
        cast: [at(10, 4, 64, 80), at(10, 8)],
        covers: [BOX] as Cover[],
        speaker: null as Rect | null,
        refollows: 0,
    };
    const host: BossSceneCameraHost = {
        camera,
        reducedMotion: () => state.reduced,
        cast: () => state.cast,
        covers: () => state.covers,
        cssPerViewPx: () => 1,
        speaker: () => state.speaker,
        leader: () => LEADER,
        refollow: () => {
            state.refollows++;
            camera.following = true;
        },
        ...over,
    };
    return { camera, state, rig: new BossSceneCamera(host, TUNING) };
}

/** Run `ms` of frames at 60 fps. */
function run(rig: BossSceneCamera, ms: number) {
    for (let t = 0; t < ms; t += 1000 / 60) rig.step(1000 / 60);
}

describe('BossSceneCamera', () => {
    it('takes the camera off the follow and eases onto the framing', () => {
        const { camera, rig } = stage();
        rig.frame();
        expect(rig.holding).toBe(true);
        expect(camera.following).toBe(false);
        const target = rig.current!;
        expect(target.fits).toBe(true);
        expect(target.zoom).toBeLessThan(5);

        // Half way: between where it was and where it is going.
        run(rig, 350);
        expect(camera.zoom).toBeLessThan(5);
        expect(camera.zoom).toBeGreaterThan(target.zoom);

        run(rig, 400);
        expect(camera.zoom).toBe(target.zoom);
        expect(camera.centre.x).toBeCloseTo(target.centerX, 6);
        expect(camera.centre.y).toBeCloseTo(target.centerY, 6);
    });

    it('cuts instead of easing under Reduce motion', () => {
        const { camera, state, rig } = stage();
        state.reduced = true;
        rig.frame();
        expect(camera.zoom).toBe(rig.current!.zoom);
        expect(camera.centre.y).toBeCloseTo(rig.current!.centerY, 6);
    });

    it('eases back to the leader and the starting zoom, then re-arms the follow', async () => {
        const { camera, state, rig } = stage();
        rig.frame();
        run(rig, 800);
        let landed = false;
        const release = rig.release().then(() => (landed = true));
        run(rig, 300);
        await Promise.resolve();
        expect(landed).toBe(false);
        expect(rig.holding).toBe(true);
        run(rig, 400);
        await release;
        expect(landed).toBe(true);
        expect(rig.holding).toBe(false);
        expect(camera.zoom).toBe(5);
        expect(camera.centre.x).toBeCloseTo(LEADER.x, 6);
        expect(camera.centre.y).toBeCloseTo(LEADER.y, 6);
        expect(state.refollows).toBe(1);
    });

    it('asks for the leader at the zoom it returns to: where the follow will hold it, HUD bar offset and all', async () => {
        const asked: number[] = [];
        // The dungeon's follow holds the leader 22 px above the view's center.
        const { camera, rig } = stage({ leader: zoom => (asked.push(zoom), { x: LEADER.x, y: LEADER.y + 22 }) });
        rig.frame();
        run(rig, 800);
        const release = rig.release();
        run(rig, 800);
        await release;
        expect(new Set(asked)).toEqual(new Set([5]));
        expect(camera.centre.y).toBeCloseTo(LEADER.y + 22, 6);
    });

    it('releases at once under Reduce motion', async () => {
        const { camera, state, rig } = stage();
        rig.frame();
        state.reduced = true;
        await rig.release();
        expect(camera.zoom).toBe(5);
        expect(camera.centre.y).toBeCloseTo(LEADER.y, 6);
        expect(state.refollows).toBe(1);
    });

    it('re-frames only when the picture changed', () => {
        const { camera, state, rig } = stage();
        state.reduced = true;
        rig.frame();
        const first = rig.current!;
        rig.refresh();
        expect(rig.current).toBe(first);

        // The box measured taller than estimated: the cast has less room.
        state.covers = [{ ...BOX, y: 400, height: 680 }];
        rig.refresh();
        expect(rig.current).not.toBe(first);
        expect(camera.zoom).toBeLessThan(first.zoom);
    });

    it('comes back to the framing after a script panned the camera away', () => {
        const { camera, state, rig } = stage();
        state.reduced = true;
        rig.frame();
        const framed = { ...camera.centre };
        camera.centerOn(framed.x, framed.y - 120); // Lugia's look across the water
        rig.refresh();
        expect(camera.centre.y).toBeCloseTo(framed.y, 6);
    });

    it('pans to whoever speaks when the cast cannot fit at the floor zoom', () => {
        const { camera, state, rig } = stage();
        state.reduced = true;
        state.cast = [at(10, 0, 64, 80), at(10, 40)];
        rig.frame();
        expect(rig.current!.fits).toBe(false);

        state.speaker = state.cast[0];
        rig.step(16);
        expect(camera.centre.y).toBeLessThan(10 * TILE);

        state.speaker = state.cast[1];
        rig.step(16);
        expect(camera.centre.y).toBeGreaterThan(30 * TILE);
    });

    it('frames the hero on its combat slot when the co-op settle moves it', () => {
        const { camera, state, rig } = stage();
        state.reduced = true;
        // A cast that cannot fit: the camera is on the boss for its line.
        state.cast = [at(10, 0, 64, 80), at(10, 40)];
        state.speaker = state.cast[0];
        rig.frame();
        expect(rig.current!.fits).toBe(false);

        // The settle: everyone on a combat slot, ours two tiles to the left.
        const slot = at(8, 8);
        state.cast = [state.cast[0], slot, at(10, 8)];
        state.speaker = null;
        rig.settle(slot, state.cast[0]);
        const shown = rig.current!;
        const onScreen = (r: Rect) => {
            const x = (r.x - camera.centre.x) * camera.zoom + camera.width / 2;
            const y = (r.y - camera.centre.y) * camera.zoom + camera.height / 2;
            return x >= 0 && y >= 0 && x + r.width * camera.zoom <= camera.width && y + r.height * camera.zoom <= BOX.y;
        };
        expect(shown.fits).toBe(true);
        expect(onScreen(slot)).toBe(true);
    });

    it('holds the settled framing against the warp re-centring the camera and re-arming the follow', () => {
        const { camera, state, rig } = stage();
        state.reduced = true;
        rig.frame();
        const slot = at(8, 8);
        rig.settle(slot, state.cast[0]);
        const held = { ...camera.centre, zoom: camera.zoom };

        // The warp's landing, from the player's own update.
        camera.centerOn(slot.x, slot.y);
        camera.following = true;
        rig.pin();
        expect(camera.following).toBe(false);
        expect(camera.centre.x).toBeCloseTo(held.x, 6);
        expect(camera.centre.y).toBeCloseTo(held.y, 6);
        expect(camera.zoom).toBe(held.zoom);
    });

    it('does not pin before the settle, so a script may pan, nor after the release', async () => {
        const { camera, state, rig } = stage();
        state.reduced = true;
        rig.frame();
        camera.centerOn(0, 0);
        rig.pin();
        expect(camera.centre).toEqual({ x: 0, y: 0 });

        rig.settle(at(8, 8), state.cast[0]);
        await rig.release();
        camera.centerOn(0, 0);
        rig.pin();
        expect(camera.centre).toEqual({ x: 0, y: 0 });
        expect(camera.following).toBe(true);
    });

    it('settles a pending release on shutdown without touching the scene', async () => {
        const { state, rig } = stage();
        rig.frame();
        const release = rig.release();
        rig.destroy();
        await release;
        expect(state.refollows).toBe(0);
        expect(rig.holding).toBe(false);
    });

    describe('on a painted arena', () => {
        // A 432 x 352 painting round the room, at (36, 28).
        const PAINTING: Rect = { x: 36, y: 28, width: 432, height: 352 };

        it('slides the framing onto the painting where nobody leaves the clear view', () => {
            const plain = stage();
            plain.rig.frame();
            run(plain.rig, 800);
            const { camera, rig, state } = stage({ stage: () => PAINTING });
            state.covers = [];
            rig.frame();
            run(rig, 800);
            const halfH = camera.height / camera.zoom / 2;
            const halfW = camera.width / camera.zoom / 2;
            expect(camera.centre.y - halfH).toBeGreaterThanOrEqual(PAINTING.y - 0.5);
            expect(camera.centre.y + halfH).toBeLessThanOrEqual(PAINTING.y + PAINTING.height + 0.5);
            expect(camera.centre.x - halfW).toBeGreaterThanOrEqual(PAINTING.x - 0.5);
            expect(camera.centre.x + halfW).toBeLessThanOrEqual(PAINTING.x + PAINTING.width + 0.5);
            for (const who of state.cast) expect(rectInClearView(who, rig.current!, { width: 1920, height: 1080, covers: [] })).toBe(true);
        });

        it('keeps everyone who speaks in the clear view under the story box', () => {
            const { rig, state } = stage({ stage: () => PAINTING });
            rig.frame();
            run(rig, 800);
            const view = { width: 1920, height: 1080, covers: state.covers };
            for (const who of state.cast) expect(rectInClearView(who, rig.current!, view)).toBe(true);
        });

        it('eases the release onto where the bounds will hold the camera, not past the painting', async () => {
            const low = { x: 10.5 * TILE, y: 15.5 * TILE };
            const { camera, rig } = stage({ stage: () => PAINTING, leader: () => low });
            rig.frame();
            run(rig, 800);
            const release = rig.release();
            run(rig, 700);
            await release;
            // 216 / 2 = 108 above the painting's bottom edge, not on the leader.
            expect(camera.zoom).toBe(5);
            expect(camera.centre.y).toBeCloseTo(PAINTING.y + PAINTING.height - 108, 5);
            expect(camera.centre.x).toBeCloseTo(low.x, 5);
        });
    });
});
