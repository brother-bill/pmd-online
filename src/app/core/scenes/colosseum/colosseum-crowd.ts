import Phaser from 'phaser';
import { mulberry32 } from '@singularity/pmd-contracts';
import { getEmoteDef } from '../../../shared/config/emote-registry';
import { ChatBubbleManager } from '../../../shared/lib/chat/chat-bubbles';
import type { EmoteStage } from '../../../shared/lib/chat/emote-stage';
import { createSpeechBubble } from '../../../shared/lib/canvas-text/speech-bubble';
import { createSceneEmoteStage } from '../../../shared/lib/emote/scene-emote-stage';
import type { ColosseumSide } from '../../../shared/lib/colosseum/colosseum-types';
import type { Stand } from './colosseum-layout';

/**
 * The stands, alive (doc 64 §8.2; owner 2026-10-27: "the crowd all jumps up
 * and down very slowly, at the same time").
 *
 * Every body is a member of its stand's `SpriteGPULayer` (Phaser 4's batch
 * for many small animated quads), so each one moves on its own. The layers
 * never draw to the screen: each is drawn into its stand's texture,
 * round-robin, one stand a frame and at most every `CROWD_BAKE_MS`, so the
 * screen pays for four quads whatever the head count:
 *
 * - **Variance.** Seeded per body: its own idle frame rate and phase (the
 *   sheet's real Idle frames, not a squash), its own bob speed and height,
 *   and a temperament: most bob, some only breathe, a few stand tall and
 *   still, a few sit low. Now and then a body turns to its neighbour for a
 *   moment and back.
 * - **Reactions.** A cheer ripples out along the stands from the point of
 *   the action (`react`), a body's hop delayed by its distance from it. A
 *   crit or a KO makes the near stand gasp (a flinch, then still), and a KO
 *   makes the fallen side's fans gasp while the other side's cheer. On the
 *   big moments a few bodies pop the game's own emote bubbles
 *   (`createSceneEmoteStage`, the hub's and the dungeon's), rate-limited.
 *
 * The idle frames and the bob run on the GPU (a member's `y` is a looping
 * sine and its frame an `animation`, each from the member's own seeded
 * period and phase). A reaction edits only the members it reaches, when
 * it reaches them, and puts each back when it is over. Shadows never move,
 * so they are stamped once per stand into a texture.
 *
 * At the presenter's `low` tier the crowd goes calm (`setCalm`): resting
 * bodies hold their first idle frame and a stand is redrawn only while a
 * body in it is reacting.
 */

/** One loaded crowd species: its Idle atlas. */
export interface CrowdSheet {
    atlas: string;
}

/** A seat to fill: where, which tier, which species. */
export interface CrowdSeat {
    x: number;
    y: number;
    row: number;
    pick: number;
    stand: Stand;
}

export type CrowdTemper = 'bob' | 'breathe' | 'stand' | 'sit';

/** A body's seeded traits (pure: `crowdTraits`). */
export interface CrowdTraits {
    temper: CrowdTemper;
    /** Bob period, ms. */
    periodMs: number;
    /** Bob height, world px. */
    amp: number;
    /** Phase offset, 0..1. */
    phase: number;
    /** Idle frame time, ms. */
    frameMs: number;
    /** Ms between glances to a neighbour (0: never). */
    glanceEveryMs: number;
}

/**
 * A body's traits from its seat's pick. 70% bob, 18% only breathe, 7% stand
 * tall and still, 5% sit low; every period, height and phase differs.
 */
export function crowdTraits(pick: number): CrowdTraits {
    const rnd = mulberry32((pick * 2654435761) | 0);
    const roll = rnd();
    const temper: CrowdTemper = roll < 0.7 ? 'bob' : roll < 0.88 ? 'breathe' : roll < 0.95 ? 'stand' : 'sit';
    const periodMs = temper === 'bob' ? 520 + rnd() * 900 : 1400 + rnd() * 1400;
    const amp = temper === 'bob' ? 0.6 + rnd() * 1.6 : temper === 'breathe' ? 0.5 : 0;
    return {
        temper,
        periodMs,
        amp,
        phase: rnd(),
        frameMs: 120 + rnd() * 160,
        glanceEveryMs: rnd() < 0.35 ? 5000 + rnd() * 14000 : 0,
    };
}

/** Ms a cheer takes to reach a body `dx` world px from the action (a ripple, ~0.45 px/ms). */
export function rippleDelayMs(dx: number): number {
    return Math.round(Math.abs(dx) / 0.45);
}

/**
 * The emote bubbles each moment pops, by registry id (`emoji.<slug>`, the
 * chat's own rows; a bare slug matches nothing, and the bubbles never
 * showed while they were bare).
 */
export const CROWD_EMOTES = {
    super: ['emoji.exclaim', 'emoji.sparkle', 'emoji.happy'],
    fallen: ['emoji.shock', 'emoji.sweatdrop'],
    winners: ['emoji.happy', 'emoji.exclaim', 'emoji.heart', 'emoji.thumbsup'],
    comeback: ['emoji.exclaim', 'emoji.star', 'emoji.glowing'],
} as const satisfies Record<string, readonly string[]>;

/** The stand whose fans back a side (Red's sit north, Blue's south). */
export const FANS_OF: Record<ColosseumSide, Stand> = { red: 'north', blue: 'south' };

/**
 * A layer member as this file writes it. The layer reads `animation` as a
 * name OR as `{ base, duration }` (a loop at its own speed); Phaser's typings
 * only list the first, so the object form is typed here and handed over
 * through `toMember`.
 */
type CrowdMember = Omit<Partial<Phaser.Types.GameObjects.SpriteGPULayer.Member>, 'animation'> & {
    animation?: { base: string; duration: number };
};

const toMember = (m: CrowdMember) => m as unknown as Partial<Phaser.Types.GameObjects.SpriteGPULayer.Member>;

/**
 * One stand's bodies: a `SpriteGPULayer` drawn into a texture (`view`),
 * never straight to the screen.
 */
interface Bowl {
    layer: Phaser.GameObjects.SpriteGPULayer;
    view: Phaser.GameObjects.RenderTexture;
    x0: number;
    y0: number;
    bakedAt: number;
    count: number;
    /** Calm: a member moves until then. */
    liveUntil: number;
    /** A member changed (or the stand was never drawn) since the last redraw. */
    dirty: boolean;
}

interface Body {
    bowl: Bowl;
    index: number;
    stand: Stand;
    /** Its tier, 0 the row nearest the sand. */
    row: number;
    x: number;
    baseY: number;
    height: number;
    traits: CrowdTraits;
    /** Its resting member (the bob and the idle), kept to put back after a reaction. */
    rest: CrowdMember;
    /** Glance animations (left, right) for its facing. */
    glance: [string, string];
    nextGlance: number;
    /** When the reaction it shows now ends (0: resting). */
    busyUntil: number;
    /** A reaction waiting to start (a later one replaces it). */
    pending: Cue | null;
}

/** A reaction: from `at`, show `member` until `until`. */
interface Cue {
    at: number;
    member: CrowdMember;
    until: number;
}

/** The crowd's own texture: every Idle frame its bodies show, packed into one image. */
const CROWD_PACK = 'colosseum-crowd-pack';

/** Budget for the emote bubbles: at most this many at once, and a gap between bursts. */
const EMOTE_MAX_LIVE = 3;
const EMOTE_BURST_GAP_MS = 1800;
/** How often the bowl is redrawn (ms): ten times a second, a pixel crowd's own beat. */
export const CROWD_BAKE_MS = 100;
const EMOTE_LIFE_MS = 1600;

export interface CrowdOptions {
    reducedMotion: boolean;
    depth: number;
    /**
     * Whether a world point shows on screen, clear of the HUD (the
     * scoreboard covers the south stand's front while a bout plays). A
     * bubble only goes to a body where it can be seen.
     */
    onScreen?: (x: number, y: number) => boolean;
}

export class ColosseumCrowd {
    private bodies: Body[] = [];
    /**
     * The stands, one `Bowl` each. The screen shows each stand's texture,
     * and one stand is redrawn a frame, at most every `CROWD_BAKE_MS`. The
     * bodies' own clocks still run every frame (each redraw is where that
     * body is now), so the crowd keeps its variance while a frame pays for
     * a quarter of the bowl at most. Drawn every frame, the layers cost a
     * software-GPU Finale more than main's four static stand textures.
     */
    private bowls: Bowl[] = [];
    private nextBake = 0;
    /**
     * The presenter's lowest degrade tier: the bodies rest (no bob, no idle
     * loop, no glances), so a stand is redrawn only while it reacts. A
     * frame then costs main's four static stand textures, and the cheers,
     * gasps and emotes still play.
     */
    private calm = false;
    private baked = false;
    private shadows: Phaser.GameObjects.RenderTexture[] = [];
    private emotes: EmoteStage | null = null;
    private bubbles: ChatBubbleManager | null = null;
    private emoteLive = new Map<string, number>();
    private lastBurst = -Infinity;
    private emoteSeq = 0;
    private readonly rnd = mulberry32(0x5eed);
    private now = 0;
    /** Each stand's cheer as a whole (its window and its tallest hop), for the 3D view's stands. */
    private readonly cheers = new Map<Stand, { from: number; until: number; amp: number }>();
    /** Each loop's first frame (a gasp freezes on it). */
    private loopFirst = new Map<string, string>();

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly opts: CrowdOptions,
    ) {}

    get size(): number {
        return this.bodies.length;
    }

    /** Fill the stands (again, after a pit change). */
    seat(seats: readonly CrowdSeat[], sheets: readonly CrowdSheet[], facing: Record<Stand, number>, shrink: number, dim: number, shadowKey: string): void {
        this.clear();
        if (sheets.length === 0) return;
        const byStand = new Map<Stand, CrowdSeat[]>();
        for (const s of seats) byStand.set(s.stand, [...(byStand.get(s.stand) ?? []), s]);
        // Every (species, direction) Idle loop a body may show, by name.
        const loops = new Map<string, { atlas: string; frames: string[] }>();
        const loopFor = (atlas: string, dir: number): string | null => {
            const name = `${atlas}@${dir}`;
            if (!loops.has(name)) {
                const frames = this.idleFrames(atlas, dir);
                if (frames.length === 0) return null;
                loops.set(name, { atlas, frames });
            }
            return name;
        };
        const planned: { s: CrowdSeat; stand: Stand; loop: string; glance: [string, string] }[] = [];
        for (const [stand, list] of byStand) {
            // The shadows, once per stand: they never move.
            const x0 = Math.min(...list.map(b => b.x)) - 12;
            const y0 = Math.min(...list.map(b => b.y)) - 6;
            const x1 = Math.max(...list.map(b => b.x)) + 12;
            const y1 = Math.max(...list.map(b => b.y)) + 6;
            const rt = this.scene.add.renderTexture(x0, y0, Math.ceil(x1 - x0), Math.ceil(y1 - y0)).setOrigin(0, 0);
            rt.texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
            for (const s of list) rt.stamp(shadowKey, undefined, s.x - x0, s.y - y0, { alpha: 0.4, scale: 1 - s.row * shrink });
            rt.render();
            rt.setDepth(this.opts.depth - 0.001);
            this.shadows.push(rt);
            const dir = facing[stand];
            for (const s of list) {
                const atlas = sheets[s.pick % sheets.length]!.atlas;
                const loop = loopFor(atlas, dir);
                if (!loop) continue;
                const left = loopFor(atlas, (dir + 7) % 8) ?? loop;
                const right = loopFor(atlas, (dir + 1) % 8) ?? loop;
                planned.push({ s, stand, loop, glance: [left, right] });
            }
        }
        if (!this.pack(loops)) return;
        // Back to front: a member draws over the ones before it.
        planned.sort((a, b) => a.s.y - b.s.y || a.s.x - b.s.x);
        const animations = [...loops].map(([name, loop]) => ({ name, frames: loop.frames.map(f => `${loop.atlas}|${f}`), duration: 1000 }));
        this.loopFirst = new Map([...loops].map(([name, loop]) => [name, `${loop.atlas}|${loop.frames[0]}`]));
        const bowlOf = new Map<Stand, Bowl>();
        for (const stand of new Set(planned.map(p => p.stand))) {
            const here = planned.filter(p => p.stand === stand);
            const layer = this.scene.add.spriteGPULayer(CROWD_PACK, here.length);
            // Drawn into its view only; its clock is driven from `update`.
            layer.removeFromDisplayList();
            layer.setAnimations(animations);
            const x0 = Math.floor(Math.min(...here.map(p => p.s.x)) - 24);
            const y0 = Math.floor(Math.min(...here.map(p => p.s.y)) - 48);
            const x1 = Math.ceil(Math.max(...here.map(p => p.s.x)) + 24);
            const y1 = Math.ceil(Math.max(...here.map(p => p.s.y)) + 8);
            const view = this.scene.add.renderTexture(x0, y0, x1 - x0, y1 - y0).setOrigin(0, 0).setDepth(this.opts.depth);
            view.texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
            // The layer's shader places members by the drawing camera alone
            // (it never reads a draw offset or its own x/y), so the view's
            // camera is scrolled to the stand instead.
            view.camera.setScroll(x0, y0);
            const bowl: Bowl = { layer, view, x0, y0, bakedAt: -Infinity, count: 0, liveUntil: Infinity, dirty: true };
            this.bowls.push(bowl);
            bowlOf.set(stand, bowl);
        }
        this.baked = false;
        const still = this.opts.reducedMotion;
        planned.forEach(({ s, stand, loop, glance }) => {
            const bowl = bowlOf.get(stand)!;
            const traits = crowdTraits(s.pick);
            const scale = 1 - s.row * shrink;
            const shade = 1 - s.row * dim;
            const tint = Phaser.Display.Color.GetColor(255 * shade, 248 * shade, 236 * shade);
            const lift = traits.temper === 'stand' ? 2 : traits.temper === 'sit' ? -2 : 0;
            const baseY = Math.round(s.y - 9 * scale - lift);
            const frames = loops.get(loop)!.frames.length;
            const rest: CrowdMember = {
                x: s.x,
                y: still || traits.amp === 0 ? baseY : { base: baseY, amplitude: -traits.amp, duration: traits.periodMs / 2, ease: 'Sine.easeInOut', yoyo: true },
                scaleX: scale,
                scaleY: traits.temper === 'sit' ? scale * 0.92 : scale,
                tintTopLeft: tint,
                tintTopRight: tint,
                tintBottomLeft: tint,
                tintBottomRight: tint,
                // Each body's own phase for its bob and its idle loop.
                creationTime: -traits.phase * 20_000,
                ...(still
                    ? { frame: `${loops.get(loop)!.atlas}|${loops.get(loop)!.frames[0]}` }
                    : { animation: { base: loop, duration: traits.frameMs * frames } }),
            };
            bowl.layer.addMember(toMember(rest));
            this.bodies.push({
                bowl,
                index: bowl.count++,
                stand,
                row: s.row,
                x: s.x,
                baseY,
                height: 24 * scale,
                traits,
                rest,
                glance,
                nextGlance: traits.glanceEveryMs ? traits.phase * traits.glanceEveryMs : Infinity,
                busyUntil: 0,
                pending: null,
            });
        });
        // Seated calm (a re-seat at the low tier): rest them now.
        if (this.calm) {
            this.calm = false;
            this.setCalm(true);
        }
    }

    /** Every Idle frame the atlas has for a direction (`Idle-Anim_DDD_FFF.png`). */
    private idleFrames(atlas: string, dir: number): string[] {
        const out: string[] = [];
        const d = String(Math.max(0, dir)).padStart(3, '0');
        const texture = this.scene.textures.get(atlas);
        for (let i = 0; i < 24; i++) {
            const name = `Idle-Anim_${d}_${String(i).padStart(3, '0')}.png`;
            if (!texture.has(name)) break;
            out.push(name);
        }
        return out;
    }

    /**
     * Copy every loop's frames into one canvas texture (`CROWD_PACK`), a
     * frame each (`atlas|frame`), at the frame's untrimmed size so a body
     * stands exactly where its atlas frame would. One plain image, a power of
     * two tall and wide, as the layer wants.
     */
    private pack(loops: ReadonlyMap<string, { atlas: string; frames: string[] }>): boolean {
        const textures = this.scene.textures;
        if (textures.exists(CROWD_PACK)) textures.remove(CROWD_PACK);
        const cells: { key: string; frame: Phaser.Textures.Frame; w: number; h: number }[] = [];
        const seen = new Set<string>();
        for (const loop of loops.values()) {
            for (const name of loop.frames) {
                const key = `${loop.atlas}|${name}`;
                if (seen.has(key)) continue;
                seen.add(key);
                const frame = textures.getFrame(loop.atlas, name);
                if (frame) cells.push({ key, frame, w: Math.ceil(frame.realWidth), h: Math.ceil(frame.realHeight) });
            }
        }
        if (cells.length === 0) return false;
        cells.sort((a, b) => b.h - a.h);
        const width = 1024;
        let x = 0;
        let y = 0;
        let shelf = 0;
        const placed: { cell: (typeof cells)[number]; x: number; y: number }[] = [];
        for (const cell of cells) {
            if (x + cell.w > width) {
                x = 0;
                y += shelf + 1;
                shelf = 0;
            }
            placed.push({ cell, x, y });
            x += cell.w + 1;
            shelf = Math.max(shelf, cell.h);
        }
        const height = 2 ** Math.ceil(Math.log2(Math.max(2, y + shelf)));
        const canvas = textures.createCanvas(CROWD_PACK, width, height);
        if (!canvas) return false;
        const ctx = canvas.getContext();
        ctx.imageSmoothingEnabled = false;
        for (const { cell, x: cx, y: cy } of placed) {
            const f = cell.frame;
            const image = f.source.image as CanvasImageSource;
            ctx.drawImage(image, f.cutX, f.cutY, f.cutWidth, f.cutHeight, cx + f.x, cy + f.y, f.cutWidth, f.cutHeight);
        }
        for (const { cell, x: cx, y: cy } of placed) canvas.add(cell.key, 0, cx, cy, cell.w, cell.h);
        canvas.refresh();
        canvas.setFilter(Phaser.Textures.FilterMode.NEAREST);
        return true;
    }

    setCalm(calm: boolean): void {
        if (calm === this.calm || this.opts.reducedMotion) return;
        this.calm = calm;
        for (const b of this.bodies) {
            if (b.busyUntil > 0 || b.pending) continue;
            b.bowl.layer.editMember(b.index, toMember(calm ? this.still(b) : b.rest));
        }
        // Every stand is redrawn once more on its new members, however
        // slow the frame: a re-seat at this tier left three stands empty
        // when this was a 100 ms window one stand a frame could not cover.
        for (const bowl of this.bowls) {
            bowl.liveUntil = this.now;
            bowl.dirty = true;
        }
    }

    /** A body at rest with no motion: its loop's first frame, on its seat. */
    private still(b: Body): CrowdMember {
        const out: CrowdMember = { ...b.rest, y: b.baseY };
        const anim = b.rest.animation;
        if (anim) {
            delete out.animation;
            const first = this.loopFirst.get(anim.base);
            if (first) out.frame = first;
        }
        return out;
    }

    update(time: number, delta: number): void {
        this.now = time;
        if (this.bowls.length === 0) return;
        if (this.opts.reducedMotion) {
            // Still: drawn once.
            if (!this.baked) for (const bowl of this.bowls) this.bake(bowl, time);
            this.baked = true;
            return;
        }
        for (const bowl of this.bowls) bowl.layer.updateTimer(time, delta);
        // Reactions due now, then the ones that are over.
        // One pass over the bodies: reactions due now start, finished ones
        // go back to rest (O(bodies) a frame, whatever the cheer's size).
        for (const b of this.bodies) {
            const c = b.pending;
            if (c && c.at <= time) {
                const layer = b.bowl.layer;
                layer.editMember(b.index, toMember({ ...c.member, creationTime: layer.timeElapsed }));
                b.busyUntil = c.until;
                b.pending = null;
                b.bowl.liveUntil = Math.max(b.bowl.liveUntil, c.until + CROWD_BAKE_MS);
                b.bowl.dirty = true;
            } else if (b.busyUntil > 0 && b.busyUntil <= time) {
                b.bowl.layer.editMember(b.index, toMember(this.calm ? this.still(b) : b.rest));
                b.busyUntil = 0;
                b.bowl.dirty = true;
            }
        }
        // A few glances a second across the bowl: a body looks to its
        // neighbour for a moment, then back.
        for (const b of this.bodies) {
            if (this.calm || time < b.nextGlance) continue;
            const hold = 900 + this.rnd() * 1400;
            b.nextGlance = time + hold + b.traits.glanceEveryMs * (0.6 + this.rnd() * 0.8);
            if (b.busyUntil > time || !b.rest.animation) continue;
            const anim = b.glance[this.rnd() < 0.5 ? 0 : 1];
            this.cue(b, time, { ...b.rest, animation: { ...b.rest.animation, base: anim } }, hold);
        }
        // One stand a frame, the stalest, once it is `CROWD_BAKE_MS` old.
        // Calm, a stand that has stopped moving is not redrawn at all.
        for (let i = 0; i < this.bowls.length; i++) {
            const bowl = this.bowls[(this.nextBake + i) % this.bowls.length]!;
            if (this.calm && time > bowl.liveUntil && !bowl.dirty) continue;
            if (time - bowl.bakedAt < CROWD_BAKE_MS) continue;
            this.bake(bowl, time);
            this.nextBake += i + 1;
            break;
        }
    }

    private bake(bowl: Bowl, time: number): void {
        bowl.bakedAt = time;
        bowl.dirty = false;
        bowl.view.clear();
        bowl.view.draw(bowl.layer);
        bowl.view.render();
    }

    private cue(body: Body, at: number, member: CrowdMember, ms: number): void {
        // A later reaction replaces one still waiting on the same body.
        body.pending = { at, member, until: at + ms };
    }

    /**
     * Everyone (or one stand) cheers, higher for a bigger moment. From a
     * point (`atX`), the cheer ripples out along the stands from there.
     */
    cheer(share: number, stand?: Stand, atX?: number): void {
        if (this.opts.reducedMotion) return;
        const t0 = this.now;
        const order: Record<Stand, number> = { north: 0, east: 90, south: 180, west: 270 };
        for (const b of this.bodies) {
            if (stand && b.stand !== stand) continue;
            const jitter = (b.traits.phase * 160) | 0;
            const delay = (atX === undefined ? order[b.stand] : rippleDelayMs(b.x - atX)) + jitter;
            // Sitters bounce least; those standing tall bounce most.
            const temper = b.traits.temper === 'sit' ? 0.5 : b.traits.temper === 'stand' ? 1.3 : 1;
            const hopMs = Math.round(300 + b.traits.phase * 160);
            const amp = Math.max(1, Math.round((2 + 5 * share) * temper * (0.75 + 0.5 * b.traits.phase)));
            // Two hops: up and down twice over the cue.
            this.cue(b, t0 + delay, { ...b.rest, y: { base: b.baseY, amplitude: -amp, duration: hopMs / 2, ease: 'Quad.easeOut', yoyo: true } }, hopMs * 2);
            const c = this.cheers.get(b.stand);
            const fresh = !c || c.until < t0;
            this.cheers.set(b.stand, {
                from: fresh ? t0 + delay : Math.min(c.from, t0 + delay),
                until: fresh ? t0 + delay + hopMs * 2 : Math.max(c.until, t0 + delay + hopMs * 2),
                amp: fresh ? amp : Math.max(c.amp, amp),
            });
        }
    }

    /**
     * How high a stand is hopping now (world px, 0 at rest): the 3D view's
     * stands cheer with the 2D ones, which it cannot read off the GPU layer.
     */
    cheerLift(stand: Stand): number {
        const c = this.cheers.get(stand);
        if (!c || this.now < c.from || this.now > c.until) return 0;
        return c.amp * Math.abs(Math.sin(((this.now - c.from) / 380) * Math.PI));
    }

    /** One stand (or every body within `radius` px of `atX`) gasps: a flinch, then still. */
    gasp(stand?: Stand, atX?: number, radius = 220): void {
        if (this.opts.reducedMotion) return;
        const t0 = this.now;
        for (const b of this.bodies) {
            if (stand && b.stand !== stand) continue;
            if (atX !== undefined && Math.abs(b.x - atX) > radius) continue;
            const anim = b.rest.animation;
            // A pixel up (the flinch) and frozen on the first frame of its loop.
            const still: CrowdMember = { ...b.rest, y: b.baseY - 1 };
            if (anim) {
                delete still.animation;
                const first = this.loopFirst.get(anim.base);
                if (first) still.frame = first;
            }
            this.cue(b, t0 + ((b.traits.phase * 90) | 0), still, Math.round(520 + b.traits.phase * 300));
        }
    }

    /**
     * A big moment: a few bodies near the action pop an emote bubble (the
     * game's own), at most `EMOTE_MAX_LIVE` at once and one burst per
     * `EMOTE_BURST_GAP_MS`, so a Finale's KO chain stays a handful.
     */
    emote(ids: readonly string[], atX: number, stand?: Stand): void {
        const t0 = this.now;
        if (t0 - this.lastBurst < EMOTE_BURST_GAP_MS) return;
        for (const [key, until] of this.emoteLive) if (until <= t0) this.emoteLive.delete(key);
        const room = EMOTE_MAX_LIVE - this.emoteLive.size;
        if (room <= 0 || this.bodies.length === 0) return;
        const stage = this.emoteStage();
        // Near the action and where the bubble can be seen, the front rows
        // first (the row nearest the sand), so it is never lost behind a head.
        const seen = this.opts.onScreen;
        const near = this.bodies
            .map((b, i) => ({ b, i }))
            .filter(({ b }) => (!stand || b.stand === stand) && Math.abs(b.x - atX) < 260 && (!seen || seen(b.x, b.baseY - b.height - 14)))
            .sort((a, z) => a.b.row - z.b.row);
        if (near.length === 0) return;
        this.lastBurst = t0;
        const count = Math.min(room, 1 + Math.floor(this.rnd() * Math.min(3, room)));
        for (let n = 0; n < count; n++) {
            const pick = near[Math.floor(this.rnd() * Math.min(near.length, 24))]!;
            const def = getEmoteDef(ids[Math.floor(this.rnd() * ids.length)]!);
            if (!def) continue;
            const key = `crowd-${this.emoteSeq++}-${pick.i}`;
            this.bubbleAnchor.set(key, pick.b);
            this.emoteLive.set(key, t0 + EMOTE_LIFE_MS);
            this.scene.time.delayedCall(n * 140, () => {
                stage.perform(key, def, def.id);
                this.scene.time.delayedCall(EMOTE_LIFE_MS + 400, () => this.bubbleAnchor.delete(key));
            });
        }
    }

    private readonly bubbleAnchor = new Map<string, Body>();

    private anchorOf(key: string): { x: number; y: number } | null {
        const b = this.bubbleAnchor.get(key);
        return b ? { x: b.x, y: b.baseY - b.height * 0.5 } : null;
    }

    private emoteStage(): EmoteStage {
        if (this.emotes) return this.emotes;
        const scene = this.scene;
        const bubbles = new ChatBubbleManager(scene, (text, iconKey) =>
            createSpeechBubble(scene, text, {
                zoom: scene.cameras.main?.zoom ?? 1,
                textSizeWorldPx: 8,
                depth: this.opts.depth + 30,
                maxWidthPx: 60,
                reducedMotion: this.opts.reducedMotion,
                ...(iconKey ? { icon: { key: iconKey, sizeWorldPx: 16 } } : {}),
            }),
        );
        this.bubbles = bubbles;
        this.emotes = createSceneEmoteStage({
            scene,
            bubbles,
            reducedMotion: this.opts.reducedMotion,
            speaker: key => ({ driver: null, head: this.anchorOf(key), spriteId: null, hasAnimation: () => false }),
        });
        scene.events.on('postupdate', this.follow);
        return this.emotes;
    }

    private readonly follow = (): void => {
        this.bubbles?.updatePositions(key => this.anchorOf(key));
    };

    private clear(): void {
        for (const bowl of this.bowls) {
            bowl.layer.destroy();
            bowl.view.destroy();
        }
        this.bowls = [];
        for (const s of this.shadows) s.destroy();
        this.bodies = [];
        this.shadows = [];
    }

    destroy(): void {
        this.clear();
        if (this.scene.textures.exists(CROWD_PACK)) this.scene.textures.remove(CROWD_PACK);
        this.scene.events.off('postupdate', this.follow);
        this.bubbles?.destroyAll();
        this.bubbles = null;
        this.emotes = null;
        this.bubbleAnchor.clear();
        this.emoteLive.clear();
    }
}
