/**
 * The boss scene's camera: frame everyone who is in the scene, then hand the
 * camera back to the leader (owner playtest 2026-10-07).
 *
 * The dungeon camera follows the leader at `dungeonZoom.base`, where the
 * view is 9 tiles tall. A boss scene puts the boss 4 rows above the walk-in
 * target and opens a story box over the bottom of the screen, so the boss
 * was at (or past) the top edge and the party under the box: the player
 * saw a portrait and a box and nobody standing in the room.
 *
 * While a scene holds it, this:
 *
 * - frames the cast — the boss, its stand-ins, every party member — in the
 *   strip the HUD and the story box leave clear (`frameCast`), zooming out
 *   down `BALANCE.bossSceneCamera`'s ladder only as far as that takes;
 * - when even the floor zoom cannot hold them (a small landscape phone,
 *   where the box is half the screen), pans to whoever is speaking on each
 *   line instead (`frameSpeaker`);
 * - re-frames, eased, when the scene says the picture changed (the boss
 *   appeared, the box measured taller than estimated);
 * - on `settle()`, under the final white, frames the hero's COMBAT slot
 *   (`frameSettled`) — co-op's `settleBossFormation` warps the hero there,
 *   up to two tiles from where the scene framed it — and from then on
 *   `pin()`s the camera against the warp, whose landing would otherwise
 *   re-centre it on the leader and re-arm the follow;
 * - on `release()`, eases the center back onto where the follow will hold
 *   the leader (its HUD bar offset included) and the zoom back to the one
 *   the scene started from, then re-arms the follow;
 * - on a boss arena's painting (`stage()`), slides every framing toward
 *   showing nothing but the painting, as far as that hides nobody who was
 *   on screen (`nudgeIntoStage`), and eases `release()` onto where the
 *   dungeon's bounds will hold the camera, so it does not jump when they
 *   come back (owner 2026-11-23, boss-arena-framing.ts);
 * - holds every framing on the floor (`floor()`: the painting, or the
 *   arena's tiles where there is none) as the dungeon's room bounds would:
 *   nothing past it on an axis the view fits inside, the floor centred on
 *   one the view is wider than. A zoom whose held framing would hide
 *   someone is not taken (`frameCast`'s floor), and the speaker-pan
 *   fallback zooms out no further than the floor fills the view
 *   (`keepOnFloor`, `floorFillZoom`; owner playtest 2026-11-29: Mew's quiz
 *   pulled out to the ladder's floor and showed the void left of the
 *   arena). A script's `{ pan }` aims at `clampTarget()`.
 *
 * Every move eases with `easeInOut`, except under Reduce motion (the
 * in-game setting, which defaults to the OS preference): then it cuts.
 *
 * It is local presentation and nothing else. Each client frames its own
 * cast on its own screen; no framing goes on the wire, and the party's
 * "read at your own pace" gate (`waitForBossReaders`) still decides when
 * the fight starts.
 */

import { BALANCE } from '../../../../shared/config/balance.config';
import type { CameraFraming, Cover, FramingTuning, FramingView, Rect } from './cutscene-framing';
import {
    easeInOut,
    floorFillZoom,
    frameCast,
    frameSettled,
    frameSpeaker,
    inflateRect,
    keepOnFloor,
    legibleMinZoom,
} from './cutscene-framing';
import { DungeonConfig } from '../../../../shared/lib/floor-generator/tile-config';
import { clampCenterToRoom } from '../../../../shared/lib/rendering/room-camera-bounds';

/** The slice of a Phaser camera this drives (structural, for the spec). */
export interface SceneCamera {
    zoom: number;
    scrollX: number;
    scrollY: number;
    width: number;
    height: number;
    setZoom(zoom: number): unknown;
    centerOn(x: number, y: number): unknown;
    stopFollow(): unknown;
}

/** What the scene answers, read fresh on every (re)frame. */
export interface BossSceneCameraHost {
    camera: SceneCamera;
    /** Reduce motion: cut, never ease. */
    reducedMotion(): boolean;
    /** Everyone in the scene, WORLD px sprite bounds. */
    cast(): Rect[];
    /** What is drawn over the canvas, VIEW px. */
    covers(): Cover[];
    /** The canvas's CSS px per VIEW px — what turns a zoom into an on-page size. */
    cssPerViewPx(): number;
    /** Whoever is speaking now, or null (a narrator, no box, someone unstaged). */
    speaker(): Rect | null;
    /**
     * Where the dungeon's follow will hold the view's center on the leader
     * at `zoom` (the leader less the HUD bar's follow offset, unclamped):
     * where `release()` lands, so the re-armed follow takes over without a
     * jump (`follow-handback.ts`).
     */
    leader(zoom: number): { x: number; y: number } | null;
    /** Re-arm the dungeon's follow (`followDungeonLeader`). */
    refollow(): void;
    /**
     * The drawn arena the dungeon camera is bounded to outside the scene
     * (a boss painting, WORLD px), or null: frame without it.
     */
    stage?(): Rect | null;
    /**
     * The map the scene stands on, WORLD px: the painting where there is
     * one, otherwise the floor's tiles. Every framing is kept on it
     * (`keepOnFloor`). Absent: `stage()`, else no floor at all.
     */
    floor?(): Rect | null;
}

/** `BALANCE.bossSceneCamera`'s shape, widened so a spec can pass its own. */
export interface BossSceneCameraTuning {
    minZoom: number;
    minTileCssPx: number;
    zoomStep: number;
    marginPx: number;
    easeInMs: number;
    easeOutMs: number;
    adjustMs: number;
}

interface CameraPose {
    x: number;
    y: number;
    zoom: number;
}

interface Move {
    from: CameraPose;
    /** Read every frame: a release lands on the leader wherever the leader is now. */
    to: () => CameraPose;
    durationMs: number;
    elapsedMs: number;
    done: () => void;
}

export class BossSceneCamera {
    private held = false;
    /** `release()` is easing home — nothing may re-frame under it. */
    private releasing = false;
    /** The scene is gone: settle whoever waits, touch nothing. */
    private destroyed = false;
    /** The zoom the scene started at — `release()` returns to it. */
    private restoreZoom = 0;
    private framing: CameraFraming | null = null;
    private move: Move | null = null;
    /** The speaker rect the pan fallback is currently pointed at. */
    private speakerAt: Rect | null = null;
    /** Set by `settle()`: the hero's combat slot and the boss, WORLD px. */
    private settled: { hero: Rect; boss: Rect } | null = null;
    /** The pose last put on the camera — what `pin()` puts back. */
    private lastPose: CameraPose | null = null;
    /** `whenStill()` callers, settled the moment no move is running. */
    private stillWaiters: (() => void)[] = [];

    constructor(
        private readonly host: BossSceneCameraHost,
        private readonly tuning: BossSceneCameraTuning = BALANCE.bossSceneCamera,
    ) {}

    /** True from `frame()` until `release()` lands — the scene keeps its zoom pin off. */
    get holding(): boolean {
        return this.held;
    }

    /** A move (an ease into a framing, a pan, the release) is running. */
    get moving(): boolean {
        return this.move !== null;
    }

    /** The framing being held (null before `frame()`); for the scene's probes. */
    get current(): CameraFraming | null {
        return this.framing;
    }

    /** Take the camera and ease it onto the cast. */
    frame(): void {
        if (this.destroyed) return;
        const cam = this.host.camera;
        if (!this.held) {
            this.held = true;
            this.restoreZoom = cam.zoom;
            cam.stopFollow();
        }
        this.speakerAt = null;
        this.goTo(this.compute(), this.tuning.easeInMs);
    }

    /**
     * Re-frame if the picture changed — eased over `adjustMs`, and a no-op
     * when the answer is the framing already held (so calling it after every
     * line costs nothing on screen).
     */
    refresh(): void {
        if (!this.held || this.releasing) return;
        const speakerAt = this.speakerAt;
        this.speakerAt = null;
        const next = this.compute();
        // Against where the camera is headed — or, at rest, where it IS: a
        // script's own pan (Lugia's look across the water) may have moved it.
        const heading = this.move ? this.framing : this.restingFraming();
        if (!next || (heading && sameFraming(next, heading))) {
            this.speakerAt = speakerAt;
            return;
        }
        this.goTo(next, this.tuning.adjustMs);
    }

    /**
     * The hero is about to be put on its combat slot (`hero`, its body there,
     * WORLD px) under the white: frame so that slot is in the clear strip —
     * the whole cast, else the boss and the hero, else the hero alone
     * (`frameSettled`) — and CUT, since the white hides the move. From here
     * until `release()`, `pin()` holds the camera on that framing.
     */
    settle(hero: Rect, boss: Rect): void {
        if (!this.held || this.releasing || this.destroyed) return;
        this.settled = { hero, boss };
        this.speakerAt = null;
        this.goTo(this.compute(), 0);
    }

    /**
     * Once settled, put the camera back on the pose this holds — called per
     * frame AFTER everything else that moves the camera (the scene's
     * POST_UPDATE). A warp's landing centres the camera on the hero and
     * re-arms the follow from the player's own update, which runs after
     * `step()`, and the follow would win the frame's render: the white would
     * clear on the leader, not on the framing (handoff 2026-10-07).
     * Before `settle()` it does nothing, so a script's own pan stands.
     */
    pin(): void {
        if (!this.held || !this.settled || !this.lastPose) return;
        this.host.camera.stopFollow();
        this.apply(this.lastPose);
    }

    /**
     * Where a script's own pan (`{ pan }`, `floor-staging.ts`) should aim to
     * look at `at` (WORLD px): the centre the floor holds the view at, at the
     * camera's zoom now, so a pan onto someone by the wall stops at the map's
     * edge instead of showing past it. `at` itself with no floor.
     */
    clampTarget(at: { x: number; y: number }): { x: number; y: number } {
        const floor = this.floorRect();
        const cam = this.host.camera;
        if (!floor || !(cam.zoom > 0)) return { x: at.x, y: at.y };
        return clampCenterToRoom(at, floor, { width: cam.width, height: cam.height, zoom: cam.zoom });
    }

    /**
     * Ease back onto the leader at the zoom the scene started from, then hand
     * the camera back to the follow. Resolves when the follow is re-armed —
     * the caller opens input after it. `immediate` cuts (a scene that
     * failed part-way has nothing left to ease into).
     */
    release(immediate = false): Promise<void> {
        if (!this.held || this.releasing) return Promise.resolve();
        this.releasing = true;
        const zoom = this.restoreZoom;
        const leader = this.restingOn(this.host.leader(zoom), zoom);
        const finish = () => {
            if (this.destroyed) return;
            this.held = false;
            this.releasing = false;
            this.framing = null;
            this.speakerAt = null;
            this.settled = null;
            this.lastPose = null;
            this.host.camera.setZoom(zoom);
            this.host.refollow();
        };
        if (immediate || !leader || this.host.reducedMotion() || this.tuning.easeOutMs <= 0) {
            this.move?.done();
            this.move = null;
            if (leader) this.host.camera.centerOn(leader.x, leader.y);
            finish();
            this.settleStillWaiters();
            return Promise.resolve();
        }
        return new Promise(resolve => {
            this.start(
                () => {
                    const at = this.restingOn(this.host.leader(zoom), zoom) ?? leader;
                    return { x: at.x, y: at.y, zoom };
                },
                this.tuning.easeOutMs,
                () => {
                    finish();
                    resolve();
                },
            );
        });
    }

    /**
     * Resolves once no move is running: at once when the camera is at rest,
     * otherwise when the last move in flight (and any that replaced it)
     * lands, or the scene is torn down. A party vote's answer waits on it,
     * so the reply is never said under a re-frame still easing.
     */
    whenStill(): Promise<void> {
        if (!this.move || this.destroyed) return Promise.resolve();
        return new Promise(resolve => this.stillWaiters.push(resolve));
    }

    /** Per frame (the scene's `update`): advance the ease; follow the speaker. */
    step(deltaMs: number): void {
        if (!this.held) return;
        this.trackSpeaker();
        const move = this.move;
        if (!move) return;
        move.elapsedMs += deltaMs;
        const t = move.durationMs > 0 ? move.elapsedMs / move.durationMs : 1;
        const e = easeInOut(t);
        const to = move.to();
        this.apply({
            x: move.from.x + (to.x - move.from.x) * e,
            y: move.from.y + (to.y - move.from.y) * e,
            zoom: move.from.zoom + (to.zoom - move.from.zoom) * e,
        });
        if (t >= 1) {
            this.move = null;
            move.done();
            if (!this.move) this.settleStillWaiters();
        }
    }

    /** Drop everything without touching the camera (scene shutdown). */
    destroy(): void {
        this.destroyed = true;
        this.move?.done();
        this.move = null;
        this.settleStillWaiters();
        this.held = false;
        this.releasing = false;
        this.framing = null;
        this.settled = null;
        this.lastPose = null;
    }

    /** Where the camera rests on `at` once the dungeon's bounds are back. */
    private restingOn(at: { x: number; y: number } | null, zoom: number): { x: number; y: number } | null {
        const stage = this.host.stage?.() ?? null;
        if (!at || !stage) return at;
        const cam = this.host.camera;
        return clampCenterToRoom(at, stage, { width: cam.width, height: cam.height, zoom });
    }

    private compute(): CameraFraming | null {
        return this.onStage(this.computeFraming());
    }

    /** The map every framing is kept on, or null (`BossSceneCameraHost.floor`). */
    private floorRect(): Rect | null {
        return this.host.floor?.() ?? this.host.stage?.() ?? null;
    }

    /** `keepOnFloor` with everyone this scene holds on screen. */
    private onStage(framing: CameraFraming | null): CameraFraming | null {
        const stage = this.floorRect();
        if (!framing || !stage) return framing;
        // Whoever the framing holds, with its margin where it had room for it.
        const cast = this.host.cast();
        const speaker = this.host.speaker();
        const settled = this.settled ? [this.settled.hero, this.settled.boss] : [];
        const keep = [...cast, ...settled, ...(speaker ? [speaker] : [])];
        const padded = keep.map(rect => inflateRect(rect, this.tuning.marginPx));
        return keepOnFloor(framing, [...padded, ...keep], stage, this.view());
    }

    private computeFraming(): CameraFraming | null {
        const view = this.view();
        const tuning: FramingTuning = {
            baseZoom: this.restoreZoom,
            minZoom: legibleMinZoom(
                this.tuning.minZoom,
                this.tuning.minTileCssPx,
                DungeonConfig.TILE.TILE_SIZE,
                this.host.cssPerViewPx(),
            ),
            zoomStep: this.tuning.zoomStep,
            marginPx: this.tuning.marginPx,
        };
        if (this.settled) {
            const { hero, boss } = this.settled;
            const settled = frameSettled(this.host.cast(), boss, hero, view, tuning, this.floorRect());
            // The hero alone: as close as the speaker pan, not the ladder's floor.
            if (settled?.shot !== 'hero') return settled;
            return frameSpeaker(hero, view, this.fallbackZoom(settled.zoom, view), this.tuning.marginPx);
        }
        const whole = frameCast(this.host.cast(), view, tuning, this.floorRect());
        if (!whole || whole.fits) return whole;
        // The cast will not fit: open on the speaker if there is one, and
        // otherwise on the cast's centre, pulled back no further than the
        // floor fills the view: pulling out to hold nobody shows only void.
        const zoom = this.fallbackZoom(whole.zoom, view);
        const speaker = this.host.speaker();
        if (!speaker) return { ...whole, zoom };
        this.speakerAt = speaker;
        return { ...frameSpeaker(speaker, view, zoom, this.tuning.marginPx), fits: false };
    }

    /** The speaker pan's zoom: the ladder's floor, raised to where the floor fills the view. */
    private fallbackZoom(ladderFloor: number, view: FramingView): number {
        const floor = this.floorRect();
        if (!floor) return ladderFloor;
        return Math.max(ladderFloor, floorFillZoom(floor, view, this.restoreZoom, this.tuning.zoomStep));
    }

    /** The pan fallback: a new speaker on screen → ease onto them. */
    private trackSpeaker(): void {
        if (this.releasing || this.settled || !this.framing || this.framing.fits) return;
        const speaker = this.host.speaker();
        if (!speaker || (this.speakerAt && sameRect(speaker, this.speakerAt))) return;
        this.speakerAt = speaker;
        const next = frameSpeaker(speaker, this.view(), this.framing.zoom, this.tuning.marginPx);
        this.goTo(this.onStage({ ...next, fits: false }), this.tuning.adjustMs);
    }

    private restingFraming(): CameraFraming {
        const at = this.pose();
        return { centerX: at.x, centerY: at.y, zoom: at.zoom, fits: this.framing?.fits ?? true };
    }

    private view(): FramingView {
        const cam = this.host.camera;
        return { width: cam.width, height: cam.height, covers: this.host.covers() };
    }

    private goTo(framing: CameraFraming | null, durationMs: number): void {
        if (!framing) return;
        this.framing = framing;
        // Anything that re-armed the follow since (a warp landing re-points
        // the camera at the leader) would win every frame's preRender.
        this.host.camera.stopFollow();
        const target = { x: framing.centerX, y: framing.centerY, zoom: framing.zoom };
        if (this.host.reducedMotion() || durationMs <= 0) {
            this.move?.done();
            this.move = null;
            this.apply(target);
            this.settleStillWaiters();
            return;
        }
        this.start(() => target, durationMs, () => undefined);
    }

    private start(to: () => CameraPose, durationMs: number, done: () => void): void {
        // A move cut short by the next one still settles whoever awaits it.
        this.move?.done();
        this.move = { from: this.pose(), to, durationMs, elapsedMs: 0, done };
    }

    private settleStillWaiters(): void {
        const waiters = this.stillWaiters;
        this.stillWaiters = [];
        for (const resolve of waiters) resolve();
    }

    private pose(): CameraPose {
        const cam = this.host.camera;
        // Phaser's centre is `scroll + size / 2` at every zoom.
        return { x: cam.scrollX + cam.width / 2, y: cam.scrollY + cam.height / 2, zoom: cam.zoom };
    }

    private apply(pose: CameraPose): void {
        this.lastPose = pose;
        const cam = this.host.camera;
        cam.setZoom(pose.zoom);
        cam.centerOn(pose.x, pose.y);
    }
}

function sameFraming(a: CameraFraming, b: CameraFraming): boolean {
    return a.zoom === b.zoom && Math.abs(a.centerX - b.centerX) < 1 && Math.abs(a.centerY - b.centerY) < 1;
}

function sameRect(a: Rect, b: Rect): boolean {
    return (
        Math.abs(a.x - b.x) < 1 &&
        Math.abs(a.y - b.y) < 1 &&
        Math.abs(a.width - b.width) < 1 &&
        Math.abs(a.height - b.height) < 1
    );
}
