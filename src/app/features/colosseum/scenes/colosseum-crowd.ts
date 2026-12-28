import Phaser from 'phaser';
import { mulberry32 } from '@singularity/pmd-contracts';
import { getEmoteDef } from '../../../shared/config/emotes/emote-registry';
import { ChatBubbleManager } from '../../multiplayer/lib/chat/chat-bubbles';
import type { EmoteStage } from '../../multiplayer/lib/chat/emote-stage';
import { createSpeechBubble } from '../../../shared/lib/canvas-text/speech-bubble';
import { createSceneEmoteStage } from '../../multiplayer/lib/emote/scene-emote-stage';
import type { ColosseumSide } from '../lib/colosseum-types';
import type { Stand } from './colosseum-layout';
import { CHEER_HOPS, cheerHop, crowdSheetKey, type CrowdBody, type CrowdPlan, type CrowdTraits } from './colosseum-crowd-plan';
import type { ShadowSize } from '../../../shared/config/entity-shadow.config';
import { ensureShadowTexture, SHADOW_TEXTURE, shadowFrameName } from '../../../shared/lib/pokemon-sprite/shadow-art';
import { isCanvasRenderer } from '../../../shared/lib/rendering/canvas-renderer';
import { withoutStrayTexture } from '../../../shared/lib/rendering/stray-texture';
import { SpriteCrowdLayer } from './colosseum-crowd-sprites';

/**
 * The stands, alive (doc 64 §8.2; owner 2026-10-27: "the crowd all jumps up
 * and down very slowly, at the same time", then "it's lagging or they
 * aren't animated that well (very choppy)").
 *
 * Who sits where, in which coat, and how each one moves is the pure plan
 * (`colosseum-crowd-plan.ts`: half the seats, front tiers first, a few
 * shinies and now and then a legend, seeded per bout). This file draws it.
 *
 * Every body is a member of its stand's `SpriteGPULayer` (Phaser 4's batch
 * for many small animated quads), drawn straight to the screen every frame,
 * so a hop moves on every frame the display shows. (Until 2026-10-28 each
 * stand was redrawn into a texture one stand a frame and at most ten times
 * a second, which is what read as choppy.) The motion runs on the GPU: a
 * member's `y` is a looping eased curve from its own seeded period, height
 * and phase, so a frame costs the CPU nothing per body.
 *
 * - **Motion.** Most bodies hold one frame and bob (an eased sine) or hop
 *   (a parabola); a few only breathe, stand tall or sit low. A small share
 *   (`CROWD_ANIMATED_SHARE`, and every legend) plays its real Idle loop.
 *   Now and then a body turns to its neighbour for a moment and back.
 * - **Reactions.** A cheer ripples out along the stands from the point of
 *   the action, a body's two hops delayed by its distance from it and
 *   higher for a bigger moment. A crit or a KO makes the near stand gasp (a
 *   flinch, then still), and a KO makes the fallen side's fans gasp while
 *   the other side's cheer. On the big moments a few bodies near the action,
 *   on screen, pop the game's own emote bubbles (`createSceneEmoteStage`),
 *   rate-limited.
 *
 * A reaction edits only the members it reaches, when it reaches them, and
 * puts each back when it is over. Shadows never move, so they are stamped
 * once per stand into a texture.
 *
 * At the presenter's `low` tier (and under reduced motion) the crowd goes
 * calm (`setCalm`): resting bodies hold still, and each stand is shown as a
 * texture redrawn only while a body in it is reacting (at most every
 * `CROWD_BAKE_MS`), so a frame costs four quads whatever the head count.
 *
 * On Phaser's Canvas renderer ("Play with simple graphics") a
 * `SpriteGPULayer` cannot be built (it reads `renderer.renderNodes`), so
 * each stand is a `SpriteCrowdLayer` instead: the same members on plain
 * sprites, moved on the CPU (`colosseum-crowd-sprites.ts`), the row shade
 * drawn by the Canvas tint (`canvas-tint.ts`). There is no texture to bake:
 * calm only rests the bodies.
 */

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

/** One loaded crowd sheet: its Idle atlas. */
export interface CrowdSheet {
    atlas: string;
    /** The shadow its bodies stand on (`shadowSizeOf`). */
    shadow: ShadowSize;
}

/**
 * A stand's cheer as the 3D view reads it (`cheerWave`): how long ago it
 * started, where on the sand (null: a whole-bowl cheer, stand by stand) and
 * how big. Each body works out its own hops from that (`cheerHop`).
 */
export interface CrowdCheerWave {
    agoMs: number;
    atX: number | null;
    share: number;
}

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

/** What the crowd asks of a stand: the GPU layer, or its Canvas stand-in. */
interface CrowdLayer {
    readonly timeElapsed: number;
    addMember(member: Partial<Phaser.Types.GameObjects.SpriteGPULayer.Member>): unknown;
    editMember(index: number, member: Partial<Phaser.Types.GameObjects.SpriteGPULayer.Member>): unknown;
    setVisible(visible: boolean): unknown;
    destroy(): void;
}

/**
 * One stand's bodies: a `SpriteGPULayer` on screen, and the texture (`view`)
 * it is drawn into instead while the crowd is calm. On Canvas, a
 * `SpriteCrowdLayer` (`sprites`) and no texture.
 */
interface Bowl {
    layer: CrowdLayer;
    /** The WebGL layer (null on Canvas). */
    gpu: Phaser.GameObjects.SpriteGPULayer | null;
    /** The Canvas stand (null on WebGL). */
    sprites: SpriteCrowdLayer | null;
    view: Phaser.GameObjects.RenderTexture | null;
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
    /** Its resting member (the bob and the frame or loop), kept to put back after a reaction. */
    rest: CrowdMember;
    /** What it shows to either side (left, right): a loop's name, or a frame. */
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
/** Calm, a stand still moving is redrawn into its texture at most this often (ms). */
export const CROWD_BAKE_MS = 100;
const EMOTE_LIFE_MS = 1600;
/** A legend stands taller than the crowd round it (its shadow and its bubble's anchor). */
const LEGEND_SIZE = 1.5;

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

/** One Idle loop (a sheet facing one way) and whether a body plays it or only holds its first frame. */
interface Loop {
    atlas: string;
    frames: string[];
    played: boolean;
}

export class ColosseumCrowd {
    private bodies: Body[] = [];
    /** The stands, one `Bowl` each. */
    private bowls: Bowl[] = [];
    private nextBake = 0;
    /**
     * The presenter's lowest degrade tier: the bodies rest (no bob, no idle
     * loop, no glances) and each stand is shown as its texture, redrawn
     * only while it reacts. A frame then costs four static stand textures,
     * and the cheers, gasps and emotes still play.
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
    /** Each stand's last cheer (its start, its point, its size, its end), for the 3D view's stands. */
    private readonly cheers = new Map<Stand, { from: number; until: number; atX: number | null; share: number }>();
    /** Each loop's first frame (a still body, and a gasp, hold it). */
    private loopFirst = new Map<string, string>();
    private seatedPlan: CrowdPlan | null = null;
    /** Phaser's Canvas renderer: sprite stands, no baked textures. */
    private readonly canvas: boolean;

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly opts: CrowdOptions,
    ) {
        this.canvas = isCanvasRenderer(scene);
    }

    get size(): number {
        return this.bodies.length;
    }

    /** The plan the stands show now (the 3D view draws the same one). */
    get plan(): CrowdPlan | null {
        return this.seatedPlan;
    }

    /** What the stands hold now: bodies, shinies, legends, and how many play a loop. */
    stats(): { bodies: number; shiny: number; legends: string[]; animated: number } {
        const seated = this.seatedPlan?.bodies ?? [];
        return {
            bodies: this.bodies.length,
            shiny: seated.filter(b => b.shiny).length,
            legends: seated.filter(b => b.legend).map(b => `${b.species}${b.shiny ? ' (shiny)' : ''}`),
            animated: this.bodies.filter(b => !!b.rest.animation).length,
        };
    }

    /**
     * Fill the stands from `plan` (again, after a pit change or a new bout).
     * `sheets` holds each loaded (species, coat) by `crowdSheetKey`; a body
     * whose sheet failed wears its species' normal coat, else a common's.
     */
    seat(plan: CrowdPlan, sheets: ReadonlyMap<string, CrowdSheet>, facing: Record<Stand, number>, shrink: number, dim: number): void {
        this.clear();
        const commons = plan.sheets.filter(n => !n.shiny).map(n => sheets.get(crowdSheetKey(n))).filter((s): s is CrowdSheet => !!s);
        if (commons.length === 0) return;
        const sheetOf = (b: CrowdBody): CrowdSheet =>
            sheets.get(crowdSheetKey(b)) ?? sheets.get(crowdSheetKey({ species: b.species, shiny: false })) ?? commons[b.pick % commons.length]!;
        const byStand = new Map<Stand, CrowdBody[]>();
        for (const b of plan.bodies) byStand.set(b.stand, [...(byStand.get(b.stand) ?? []), b]);
        // Every (sheet, direction) Idle loop a body may show, by name.
        const loops = new Map<string, Loop>();
        const loopFor = (atlas: string, dir: number, played: boolean): string | null => {
            const name = `${atlas}@${dir}`;
            const known = loops.get(name);
            if (known) {
                known.played ||= played;
                return name;
            }
            const frames = this.idleFrames(atlas, dir);
            if (frames.length === 0) return null;
            loops.set(name, { atlas, frames, played });
            return name;
        };
        const planned: { b: CrowdBody; loop: string; glance: [string, string] }[] = [];
        for (const [stand, list] of byStand) {
            // The shadows, once per stand: they never move.
            ensureShadowTexture(this.scene.textures);
            const x0 = Math.min(...list.map(b => b.x)) - 16;
            const y0 = Math.min(...list.map(b => b.y)) - 8;
            const x1 = Math.max(...list.map(b => b.x)) + 16;
            const y1 = Math.max(...list.map(b => b.y)) + 8;
            const rt = withoutStrayTexture(this.scene, () => this.scene.add.renderTexture(x0, y0, Math.ceil(x1 - x0), Math.ceil(y1 - y0))).setOrigin(0, 0);
            rt.texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
            for (const b of list) {
                const scale = (1 - b.row * shrink) * (b.legend ? LEGEND_SIZE : 1);
                rt.stamp(SHADOW_TEXTURE, shadowFrameName(sheetOf(b).shadow), b.x - x0, b.y - y0, { alpha: 0.4, scale });
            }
            rt.render();
            rt.setDepth(this.opts.depth - 0.001);
            this.shadows.push(rt);
            const dir = facing[stand];
            for (const b of list) {
                const { atlas } = sheetOf(b);
                const played = b.traits.animated && !this.opts.reducedMotion;
                const loop = loopFor(atlas, dir, played);
                if (!loop) continue;
                const left = loopFor(atlas, (dir + 7) % 8, played) ?? loop;
                const right = loopFor(atlas, (dir + 1) % 8, played) ?? loop;
                planned.push({ b, loop, glance: [left, right] });
            }
        }
        if (!this.pack(loops)) return;
        this.seatedPlan = plan;
        // Back to front: a member draws over the ones before it.
        planned.sort((p, q) => p.b.y - q.b.y || p.b.x - q.b.x);
        const played = [...loops].filter(([, loop]) => loop.played);
        const animations = played.map(([name, loop]) => ({ name, frames: loop.frames.map(f => `${loop.atlas}|${f}`), duration: 1000 }));
        this.loopFirst = new Map([...loops].map(([name, loop]) => [name, `${loop.atlas}|${loop.frames[0]}`]));
        const bowlOf = new Map<Stand, Bowl>();
        for (const stand of new Set(planned.map(p => p.b.stand))) {
            const here = planned.filter(p => p.b.stand === stand);
            if (this.canvas) {
                const sprites = new SpriteCrowdLayer(this.scene, CROWD_PACK).setDepth(this.opts.depth);
                if (animations.length > 0) sprites.setAnimations(animations);
                const bowl: Bowl = {
                    layer: sprites,
                    gpu: null,
                    sprites,
                    view: null,
                    bakedAt: -Infinity,
                    count: 0,
                    liveUntil: Infinity,
                    dirty: false,
                };
                this.bowls.push(bowl);
                bowlOf.set(stand, bowl);
                continue;
            }
            const layer = this.scene.add.spriteGPULayer(CROWD_PACK, here.length).setDepth(this.opts.depth);
            if (animations.length > 0) layer.setAnimations(animations);
            const x0 = Math.floor(Math.min(...here.map(p => p.b.x)) - 40);
            const y0 = Math.floor(Math.min(...here.map(p => p.b.y)) - 72);
            const x1 = Math.ceil(Math.max(...here.map(p => p.b.x)) + 40);
            const y1 = Math.ceil(Math.max(...here.map(p => p.b.y)) + 8);
            const view = withoutStrayTexture(this.scene, () => this.scene.add.renderTexture(x0, y0, x1 - x0, y1 - y0)).setOrigin(0, 0).setDepth(this.opts.depth).setVisible(false);
            view.texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
            // The layer's shader places members by the drawing camera alone
            // (it never reads a draw offset or its own x/y), so the view's
            // camera is scrolled to the stand instead.
            view.camera.setScroll(x0, y0);
            const bowl: Bowl = { layer, gpu: layer, sprites: null, view, bakedAt: -Infinity, count: 0, liveUntil: Infinity, dirty: true };
            this.bowls.push(bowl);
            bowlOf.set(stand, bowl);
        }
        this.baked = false;
        const still = this.opts.reducedMotion;
        planned.forEach(({ b, loop, glance }) => {
            const bowl = bowlOf.get(b.stand)!;
            const traits = b.traits;
            const scale = 1 - b.row * shrink;
            const shade = 1 - b.row * dim;
            const tint = Phaser.Display.Color.GetColor(255 * shade, 248 * shade, 236 * shade);
            const lift = traits.temper === 'stand' ? 2 : traits.temper === 'sit' ? -2 : 0;
            const baseY = Math.round(b.y - 9 * scale - lift);
            const theLoop = loops.get(loop)!;
            const plays = theLoop.played && traits.animated && !still;
            const rest: CrowdMember = {
                x: b.x,
                y: still || traits.amp === 0 ? baseY : restY(baseY, traits),
                scaleX: scale,
                scaleY: traits.temper === 'sit' ? scale * 0.92 : scale,
                tintTopLeft: tint,
                tintTopRight: tint,
                tintBottomLeft: tint,
                tintBottomRight: tint,
                // Each body's own phase for its bob and its idle loop.
                creationTime: -traits.phase * 20_000,
                ...(plays
                    ? { animation: { base: loop, duration: traits.frameMs * theLoop.frames.length } }
                    : { frame: this.loopFirst.get(loop)! }),
            };
            bowl.layer.addMember(toMember(rest));
            this.bodies.push({
                bowl,
                index: bowl.count++,
                stand: b.stand,
                row: b.row,
                x: b.x,
                baseY,
                height: 24 * scale * (b.legend ? LEGEND_SIZE : 1),
                traits,
                rest,
                // A body that plays its loop turns into the side loop; one
                // that holds a frame holds the side loop's first.
                glance: plays ? glance : [this.loopFirst.get(glance[0])!, this.loopFirst.get(glance[1])!],
                nextGlance: traits.glanceEveryMs ? traits.phase * traits.glanceEveryMs : Infinity,
                busyUntil: 0,
                pending: null,
            });
        });
        this.show();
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
     * Copy every frame a body shows into one canvas texture (`CROWD_PACK`),
     * a frame each (`atlas|frame`): a played loop's every frame, a held
     * one's first. Each is cut down to its opaque pixels (a PMD frame is
     * mostly empty margin, and the layers draw every body every frame, so
     * the margin was most of the crowd's fill), with a pivot that puts the
     * body exactly where its untrimmed frame would. One plain image, a power
     * of two tall and wide, as the layer wants.
     */
    private pack(loops: ReadonlyMap<string, Loop>): boolean {
        const textures = this.scene.textures;
        if (textures.exists(CROWD_PACK)) textures.remove(CROWD_PACK);
        const sources: { key: string; frame: Phaser.Textures.Frame; w: number; h: number }[] = [];
        const seen = new Set<string>();
        for (const loop of loops.values()) {
            for (const name of loop.played ? loop.frames : loop.frames.slice(0, 1)) {
                const key = `${loop.atlas}|${name}`;
                if (seen.has(key)) continue;
                seen.add(key);
                const frame = textures.getFrame(loop.atlas, name);
                if (frame) sources.push({ key, frame, w: Math.ceil(frame.realWidth), h: Math.ceil(frame.realHeight) });
            }
        }
        if (sources.length === 0) return false;
        const cells = trimToOpaque(sources);
        cells.sort((a, b) => b.box.h - a.box.h);
        const width = 1024;
        let x = 0;
        let y = 0;
        let shelf = 0;
        const placed: { cell: (typeof cells)[number]; x: number; y: number }[] = [];
        for (const cell of cells) {
            if (x + cell.box.w > width) {
                x = 0;
                y += shelf + 1;
                shelf = 0;
            }
            placed.push({ cell, x, y });
            x += cell.box.w + 1;
            shelf = Math.max(shelf, cell.box.h);
        }
        const height = 2 ** Math.ceil(Math.log2(Math.max(2, y + shelf)));
        const canvas = textures.createCanvas(CROWD_PACK, width, height);
        if (!canvas) return false;
        const ctx = canvas.getContext();
        ctx.imageSmoothingEnabled = false;
        for (const { cell, x: cx, y: cy } of placed) {
            const { frame: f, box } = cell;
            // The box is in the untrimmed frame's space; the atlas holds the
            // frame's cut at (f.x, f.y) inside it.
            const image = f.source.image as CanvasImageSource;
            ctx.drawImage(image, f.cutX + box.x - f.x, f.cutY + box.y - f.y, box.w, box.h, cx, cy, box.w, box.h);
        }
        for (const { cell, x: cx, y: cy } of placed) {
            const frame = canvas.add(cell.key, 0, cx, cy, cell.box.w, cell.box.h);
            if (!frame) continue;
            frame.customPivot = true;
            frame.pivotX = (cell.w / 2 - cell.box.x) / cell.box.w;
            frame.pivotY = (cell.h / 2 - cell.box.y) / cell.box.h;
        }
        canvas.refresh();
        canvas.setFilter(Phaser.Textures.FilterMode.NEAREST);
        return true;
    }

    /** Live: the layers draw to the screen. Calm or still: their textures do (never on Canvas, which has none). */
    private show(): void {
        const baked = (this.calm || this.opts.reducedMotion) && !this.canvas;
        for (const bowl of this.bowls) {
            bowl.layer.setVisible(!baked);
            bowl.view?.setVisible(baked);
        }
    }

    setCalm(calm: boolean): void {
        if (calm === this.calm || this.opts.reducedMotion) return;
        this.calm = calm;
        for (const b of this.bodies) {
            if (b.busyUntil > 0 || b.pending) continue;
            b.bowl.layer.editMember(b.index, toMember(calm ? this.still(b) : b.rest));
        }
        // Every stand is redrawn at once on its new members, however slow
        // the frame: a re-seat at this tier left three stands empty when
        // this was a 100 ms window one stand a frame could not cover.
        for (const bowl of this.bowls) {
            bowl.liveUntil = this.now;
            if (calm) this.bake(bowl, this.now);
        }
        this.show();
        this.tickSprites(this.now);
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

    update(time: number): void {
        this.now = time;
        if (this.bowls.length === 0) return;
        if (this.opts.reducedMotion) {
            // Still: drawn once.
            if (!this.baked) for (const bowl of this.bowls) this.bake(bowl, time);
            this.baked = true;
            return;
        }
        // Canvas: each stand's clock moves its sprites (the layer's runs on its own).
        this.tickSprites(time);
        // The layers' clocks run on their own (`preUpdate`, the scene's
        // update list). One pass over the bodies: reactions due now start,
        // finished ones go back to rest (O(bodies) a frame, whatever the
        // cheer's size).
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
            if (b.busyUntil > time) continue;
            const side = b.glance[this.rnd() < 0.5 ? 0 : 1];
            const anim = b.rest.animation;
            this.cue(b, time, anim ? { ...b.rest, animation: { ...anim, base: side } } : { ...b.rest, frame: side }, hold);
        }
        if (!this.calm) return;
        // Calm: one stand a frame, the stalest, once it is `CROWD_BAKE_MS`
        // old, and only while something in it moves.
        for (let i = 0; i < this.bowls.length; i++) {
            const bowl = this.bowls[(this.nextBake + i) % this.bowls.length]!;
            if (time > bowl.liveUntil && !bowl.dirty) continue;
            if (time - bowl.bakedAt < CROWD_BAKE_MS) continue;
            this.bake(bowl, time);
            this.nextBake += i + 1;
            break;
        }
    }

    private bake(bowl: Bowl, time: number): void {
        bowl.bakedAt = time;
        bowl.dirty = false;
        // A Canvas stand is drawn live: there is no texture to bake.
        if (!bowl.view || !bowl.gpu) return;
        bowl.view.clear();
        bowl.view.draw(bowl.gpu);
        bowl.view.render();
    }

    /** Canvas: advance each sprite stand to `time` (a no-op on WebGL). */
    private tickSprites(time: number): void {
        for (const bowl of this.bowls) bowl.sprites?.tick(time);
    }

    private cue(body: Body, at: number, member: CrowdMember, ms: number): void {
        // A later reaction replaces one still waiting on the same body.
        body.pending = { at, member, until: at + ms };
    }

    /**
     * Everyone (or one stand) cheers, higher for a bigger moment. From a
     * point (`atX`), the cheer ripples out along the stands from there.
     * Each body hops twice, a parabola each (`cheerHop`).
     */
    cheer(share: number, stand?: Stand, atX?: number): void {
        if (this.opts.reducedMotion) return;
        const t0 = this.now;
        for (const b of this.bodies) {
            if (stand && b.stand !== stand) continue;
            const hop = cheerHop(b.traits, b.x, b.stand, share, atX);
            const ms = hop.hopMs * CHEER_HOPS;
            const y = { base: b.baseY, amplitude: -hop.amp, duration: hop.hopMs / 2, ease: 'Quad.easeOut', yoyo: true };
            this.cue(b, t0 + hop.delayMs, { ...b.rest, y }, ms);
            const c = this.cheers.get(b.stand);
            const end = t0 + hop.delayMs + ms;
            this.cheers.set(b.stand, { from: t0, until: c && c.from === t0 ? Math.max(c.until, end) : end, atX: atX ?? null, share });
        }
    }

    /**
     * A stand's cheer now, or null at rest: the 3D view's stands hop with
     * the 2D ones, body by body, from this (it cannot read the GPU layer).
     */
    cheerWave(stand: Stand): CrowdCheerWave | null {
        const c = this.cheers.get(stand);
        if (!c || this.now > c.until) return null;
        return { agoMs: this.now - c.from, atX: c.atX, share: c.share };
    }

    /** One stand (or every body within `radius` px of `atX`) gasps: a flinch, then still. */
    gasp(stand?: Stand, atX?: number, radius = 220): void {
        if (this.opts.reducedMotion) return;
        const t0 = this.now;
        for (const b of this.bodies) {
            if (stand && b.stand !== stand) continue;
            if (atX !== undefined && Math.abs(b.x - atX) > radius) continue;
            // A pixel up (the flinch) and frozen on the first frame of its loop.
            this.cue(b, t0 + ((b.traits.phase * 90) | 0), { ...this.still(b), y: b.baseY - 1 }, Math.round(520 + b.traits.phase * 300));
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
            bowl.view?.destroy();
        }
        this.bowls = [];
        for (const s of this.shadows) s.destroy();
        this.bodies = [];
        this.shadows = [];
        this.seatedPlan = null;
        this.cheers.clear();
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

/**
 * A resting body's `y`: a bob (an eased sine) or a hop (a parabola: the
 * layer's `Quad.easeOut` up, and its yoyo back down), half its period each
 * way.
 */
function restY(baseY: number, traits: CrowdTraits): CrowdMember['y'] {
    return {
        base: baseY,
        amplitude: -traits.amp,
        duration: traits.periodMs / 2,
        ease: traits.temper === 'hop' ? 'Quad.easeOut' : 'Sine.easeInOut',
        yoyo: true,
    };
}

/**
 * Each frame's opaque box, in its untrimmed frame's space (x, y from the
 * frame's top left): drawn once into a scratch canvas and read back. A frame
 * with nothing opaque keeps a one-pixel box at its centre.
 */
function trimToOpaque<T extends { frame: Phaser.Textures.Frame; w: number; h: number }>(
    sources: readonly T[],
): (T & { box: { x: number; y: number; w: number; h: number } })[] {
    const scratch = document.createElement('canvas');
    scratch.width = Math.max(1, ...sources.map(s => s.w));
    scratch.height = Math.max(1, ...sources.map(s => s.h));
    const ctx = scratch.getContext('2d', { willReadFrequently: true });
    return sources.map(source => {
        const full = { x: 0, y: 0, w: source.w, h: source.h };
        if (!ctx) return { ...source, box: full };
        const f = source.frame;
        ctx.clearRect(0, 0, source.w, source.h);
        ctx.drawImage(f.source.image as CanvasImageSource, f.cutX, f.cutY, f.cutWidth, f.cutHeight, f.x, f.y, f.cutWidth, f.cutHeight);
        const alpha = ctx.getImageData(0, 0, source.w, source.h).data;
        let x0 = source.w;
        let y0 = source.h;
        let x1 = -1;
        let y1 = -1;
        for (let y = 0; y < source.h; y++) {
            for (let x = 0; x < source.w; x++) {
                if (alpha[(y * source.w + x) * 4 + 3] === 0) continue;
                if (x < x0) x0 = x;
                if (x > x1) x1 = x;
                if (y < y0) y0 = y;
                if (y > y1) y1 = y;
            }
        }
        const box = x1 < 0 ? { x: Math.floor(source.w / 2), y: Math.floor(source.h / 2), w: 1, h: 1 } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
        return { ...source, box };
    });
}
