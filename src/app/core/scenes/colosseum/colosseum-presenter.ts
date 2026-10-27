import Phaser from 'phaser';
import { BALANCE } from '../../../shared/config/balance.config';
import { animationsForMoves } from '../../../shared/config/sprite-animation-sets';
import { chatBubbleAnchor, drawnBoxAboutCentre, drawnFrameBoxes } from '../../../shared/lib/chat/bubble-anchor';
import { layoutBars, type BarBox, type BarRequest, type BarSpot } from './colosseum-bar-layout';
import type { ColosseumBoutPlan } from '../../services/colosseum/colosseum-run.service';
import type { ColosseumEvent, ColosseumSide } from '../../../shared/lib/colosseum/colosseum-types';
import { PMDAnimationDriver, type Direction8 } from '../../../shared/lib/dungeon/dungeon-player/pmd-animation-driver';
import type { PokemonLoaderService } from '../../../shared/lib/dungeon/dungeon-player/pokemon-loader.service';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data/pmd-species-adapter';
import { getPMDMove } from '../../../shared/lib/pokemon-data/pmd-move-adapter';
import { emitMoveVfx, emitStrikeSfx, type MoveVfxHit, type StrikeSfx } from '../../../shared/lib/dungeon/turn-system/combat-vfx';
import { impactDelayMs } from '../../../shared/lib/dungeon/turn-system/combat-resolver';
import { playHitBlink } from '../../../shared/lib/dungeon/hit-flash';
import { createDamageNumber, floatDamageNumber, styleDamageNumber } from '../../../shared/lib/dungeon/damage-number';
import { groupTurn, type PresenterTurn, type PresenterWave, type StrikeEvent } from './colosseum-waves';
import { DegradeMonitor, tierBudget, type DegradeTier, type TierBudget } from './colosseum-degrade';
import { TILE } from './colosseum-layout';

/**
 * Plays a bout's event log (doc 64 §3.4, §3.7). The sim has already decided
 * everything; this only shows it, on the budget:
 *
 * - every step of a turn tweens in ONE movement beat;
 * - strikes play in WAVES (`groupTurn`), faints at the end of their wave;
 * - each strike lands on its attacker's own hit frame (the sheet's
 *   `HitFrame`, `getAttackHitDelayMs`, as the dungeon times it), plus a
 *   projectile's flight, and the hit body plays the dungeon's hit flash and
 *   Hurt pose (`hit-flash.ts`) while the turn waits on it;
 * - the damage number is the dungeon's (`damage-number.ts`), from a pool of
 *   `damageNumberPool` labels built once and re-styled;
 * - the strike's sounds are the dungeon's (`emitStrikeSfx`), a few a wave;
 * - at most `vfxMaxConcurrent` move emitters live at once, then type bursts,
 *   then nothing but the hit flash;
 * - ONE `Graphics` draws every HP bar, each above its fighter's real head
 *   (the drawn top of its sheet, `chatBubbleAnchor`, the same point the
 *   dungeon floats speech and status badges at), never through it;
 * - the degrade monitor steps the budget down when frames run long.
 *
 * Turns arrive through a `TurnSource`: a sealed plan's turns one after
 * another, or (hop-in) a live bout that waits for the player's order before
 * it steps.
 */

const P = BALANCE.colosseumPresenter;

export type ColosseumSpeed = 1 | 2 | 3;

export const SIDE_COLOURS: Record<ColosseumSide, { ring: number; bar: number; text: string }> = {
    red: { ring: 0xff5a4e, bar: 0xff6b5e, text: '#ff8a7e' },
    blue: { ring: 0x4f8dff, bar: 0x6fa3ff, text: '#8fb8ff' },
};

/** The hop-in pilot's gold. */
const PILOT_GOLD = 0xf8d030;

/** Fighters stand at this depth band, y-sorted inside it. */
export const FIGHTER_DEPTH = 100;
const RING_TEXTURE = 'colosseum-ring';
const GLOW_TEXTURE = 'colosseum-underglow';
const CHEVRON_TEXTURE = 'colosseum-pilot-chevron';
const RETICLE_TEXTURE = 'colosseum-reticle';

/** The HP bar: 16 px of fill inside a 1 px black and a 1 px side-coloured frame. */
const BAR_W = 16;
const BAR_H = 7;
/** Clear space between a fighter's drawn top and the bottom of its bar. */
const BAR_GAP = 1;
/** How far past the pose drawn now a bar may sit (world px; ~5 screen px at the pit's zoom). */
const HUG_SLACK = 2;

/** What the presenter needs to stand a bout up (a sealed plan or a live bout). */
export type BoutStaging = Pick<ColosseumBoutPlan, 'opening' | 'sides' | 'backed'>;

/**
 * The side standing on the WEST half (screen left) of a staged bout: the one
 * whose fighters' mean column is lower. Read from the very positions the
 * presenter puts the sprites at, so the start-line tint, the rings and the
 * HUD's left/right order all come from one place and cannot disagree
 * (Red is always west since the sim lane pinned the gates, 2026-10-26; this
 * keeps the HUD honest if that ever changes).
 */
export function westSideOf(plan: Pick<BoutStaging, 'opening' | 'sides'>): ColosseumSide {
    const sum = { red: 0, blue: 0 };
    const count = { red: 0, blue: 0 };
    for (const e of plan.opening) {
        const side = plan.sides.get(e.id);
        if (!side) continue;
        sum[side] += e.position.x;
        count[side]++;
    }
    if (count.red === 0 || count.blue === 0) return 'red';
    return sum.blue / count.blue < sum.red / count.red ? 'blue' : 'red';
}

/** The next turn's events, or null when the bout is over. */
export type TurnSource = () => Promise<readonly ColosseumEvent[] | null>;

/** A plan's turns, one after another. */
export function planSource(plan: Pick<ColosseumBoutPlan, 'turns'>): TurnSource {
    let i = 0;
    return () => Promise.resolve(i < plan.turns.length ? plan.turns[i++]! : null);
}

interface Fighter {
    id: string;
    side: ColosseumSide;
    species: string;
    driver: PMDAnimationDriver | null;
    sprite: Phaser.GameObjects.Sprite | null;
    shadow: Phaser.GameObjects.Sprite | null;
    ring: Phaser.GameObjects.Image;
    /** The side's light pooled under the fighter: Red and Blue at a glance. */
    glow: Phaser.GameObjects.Image;
    tx: number;
    ty: number;
    hp: number;
    maxHp: number;
    alive: boolean;
    dir: Direction8;
    /** Px from the sprite's y up to just above its drawn top: the bar sits here. */
    headRise: number;
    /** The highest `headRise` its Idle sheet has shown: the bar's resting height. */
    restRise: number;
}

interface NumberLabel {
    text: Phaser.GameObjects.Text;
    value: number;
    busy: boolean;
    tween?: Phaser.Tweens.Tween;
}

/** A mark over a fighter while the hop-in asks something of the player. */
export interface FighterMark {
    id: string;
    /** `hit`: the move reaches it. `step`: a step toward it. `pick`: a claimable fighter. */
    kind: 'hit' | 'step' | 'blocked' | 'pick';
}

export interface PresenterDeps {
    pokemonLoader: PokemonLoaderService;
    /** Whether the scene visit that owns this presenter is still current. */
    isActive: () => boolean;
}

export interface PresenterOptions {
    /** The pit's (0, 0), in grid tiles. */
    offset: { x: number; y: number };
    speed: ColosseumSpeed;
    reducedMotion: boolean;
    forcedTier?: DegradeTier | null;
    /** The gate corridors' grid x (west, east) and mid row, for the walk-out. */
    gates: { westX: number; eastX: number; midY: number };
}

/** Frame report for the test API (doc 64 §3.7's acceptance numbers). */
export interface PresenterFrameStats {
    frames: number;
    p50: number;
    p95: number;
    p5Fps: number;
    medianFps: number;
    tier: DegradeTier;
    vfxPeak: number;
    numbersPeak: number;
}

/** Hooks the scene listens on while a bout plays. */
export interface PlayHooks {
    /** A turn is about to play (the HUD's counter). */
    onTurn?: (n: number) => void;
    /** A turn has finished playing: its events (the battle log reads them here). */
    onTurnPlayed?: (events: readonly ColosseumEvent[]) => void;
}

const DIR_DELTA: Record<Direction8, { x: number; y: number }> = {
    down: { x: 0, y: 1 },
    'down-right': { x: 1, y: 1 },
    right: { x: 1, y: 0 },
    'up-right': { x: 1, y: -1 },
    up: { x: 0, y: -1 },
    'up-left': { x: -1, y: -1 },
    left: { x: -1, y: 0 },
    'down-left': { x: -1, y: 1 },
};

function dirTowards(dx: number, dy: number): Direction8 {
    const sx = Math.sign(dx);
    const sy = Math.sign(dy);
    const hit = (Object.keys(DIR_DELTA) as Direction8[]).find(d => DIR_DELTA[d].x === sx && DIR_DELTA[d].y === sy);
    return hit ?? 'down';
}

/** Type effectiveness as the battle SFX reads it: super, not very, or plain. */
function sfxEffectiveness(eff: number | undefined): number {
    if (eff === undefined || eff === 1) return 1;
    return eff > 1 ? 1.4 : 0.7;
}

export class ColosseumPresenter {
    private readonly fighters = new Map<string, Fighter>();
    private readonly bars: Phaser.GameObjects.Graphics;
    private readonly pool: NumberLabel[] = [];
    private barsDirty = true;
    private moving = false;
    private speed: ColosseumSpeed;
    private monitor: DegradeMonitor;
    /** A bout is playing (bars show from the first turn). */
    private live = false;
    /** The bout is over: the survivors stand without bars until the next staging. */
    private over = false;
    private budget: TierBudget;
    private bodies = 0;
    private backed: ColosseumSide | undefined;
    private vfxLive: number[] = [];
    private vfxPeak = 0;
    private numbersPeak = 0;
    private frameTimes: number[] = [];
    private destroyed = false;
    private stopRequested = false;
    /** Hop-in: the fighter the player controls, and the marks over the board. */
    private pilotId: string | null = null;
    private readonly pilotChevron: Phaser.GameObjects.Image;
    private readonly pilotRing: Phaser.GameObjects.Image;
    private readonly reticles: Phaser.GameObjects.Image[] = [];
    private marks: FighterMark[] = [];
    private selectedMark: string | null = null;
    private markClock = 0;

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly deps: PresenterDeps,
        private readonly opts: PresenterOptions,
    ) {
        this.speed = opts.speed;
        this.monitor = new DegradeMonitor('high', opts.forcedTier ?? null, opts.reducedMotion);
        this.budget = tierBudget(this.monitor.tier, 0);
        // Under every fighter (above the rings): a bar the layout could not
        // keep clear of a neighbour is hidden behind its body, never over it.
        this.bars = scene.add.graphics().setDepth(FIGHTER_DEPTH - 0.25);
        ColosseumPresenter.ensureTextures(scene);
        for (let i = 0; i < P.damageNumberPool; i++) {
            const text = createDamageNumber(scene, scene.cameras.main.zoom, 0, 0, false)
                .setDepth(FIGHTER_DEPTH + 60)
                .setVisible(false);
            this.pool.push({ text, value: 0, busy: false });
        }
        this.pilotRing = scene.add.image(0, 0, RING_TEXTURE).setTint(PILOT_GOLD).setScale(1.3).setDepth(FIGHTER_DEPTH - 0.5).setVisible(false);
        this.pilotChevron = scene.add.image(0, 0, CHEVRON_TEXTURE).setOrigin(0.5, 1).setDepth(FIGHTER_DEPTH + 55).setVisible(false);
    }

    /**
     * A bold ellipse, tinted per side (every ring is the same frame), and a
     * soft pool of light under it. At a Finale's 1.5× a two-pixel ring on a
     * brown fighter disappeared; three pixels and a filled centre do not.
     * Plus the hop-in's pilot chevron and target reticle.
     */
    private static ensureTextures(scene: Phaser.Scene): void {
        if (!scene.textures.exists(RING_TEXTURE)) {
            const g = scene.make.graphics({ x: 0, y: 0 }, false);
            g.fillStyle(0xffffff, 0.38);
            g.fillEllipse(15, 8, 26, 12);
            g.lineStyle(3, 0xffffff, 1);
            g.strokeEllipse(15, 8, 26, 12);
            g.generateTexture(RING_TEXTURE, 30, 16);
            g.destroy();
        }
        if (!scene.textures.exists(GLOW_TEXTURE)) {
            const size = 48;
            const canvas = scene.textures.createCanvas(GLOW_TEXTURE, size, size);
            const ctx = canvas!.getContext();
            const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
            grad.addColorStop(0, 'rgba(255,255,255,0.95)');
            grad.addColorStop(0.45, 'rgba(255,255,255,0.45)');
            grad.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, size, size);
            canvas!.refresh();
        }
        if (!scene.textures.exists(CHEVRON_TEXTURE)) {
            // A pixel chevron pointing down, gold on a black outline.
            const g = scene.make.graphics({ x: 0, y: 0 }, false);
            g.fillStyle(0x000000, 1);
            g.fillTriangle(0, 0, 12, 0, 6, 7);
            g.fillStyle(PILOT_GOLD, 1);
            g.fillTriangle(2, 1, 10, 1, 6, 5);
            g.generateTexture(CHEVRON_TEXTURE, 12, 8);
            g.destroy();
        }
        if (!scene.textures.exists(RETICLE_TEXTURE)) {
            // Four corner brackets round a tile, white (tinted per use).
            const s = 24;
            const arm = 6;
            const g = scene.make.graphics({ x: 0, y: 0 }, false);
            const bracket = (colour: number, w: number, inset: number) => {
                g.fillStyle(colour, 1);
                for (const [x, y, dx, dy] of [
                    [inset, inset, 1, 1],
                    [s - inset, inset, -1, 1],
                    [inset, s - inset, 1, -1],
                    [s - inset, s - inset, -1, -1],
                ] as const) {
                    g.fillRect(dx > 0 ? x : x - arm, dy > 0 ? y : y - w, arm, w);
                    g.fillRect(dx > 0 ? x : x - w, dy > 0 ? y : y - arm, w, arm);
                }
            };
            bracket(0x000000, 4, 0);
            bracket(0xffffff, 2, 1);
            g.generateTexture(RETICLE_TEXTURE, s, s);
            g.destroy();
        }
    }

    /** Pin the degrade tier from the next bout on (null: frame times decide). */
    setForcedTier(tier: DegradeTier | null): void {
        this.opts.forcedTier = tier;
    }

    get tier(): DegradeTier {
        return this.monitor.tier;
    }

    setSpeed(speed: ColosseumSpeed): void {
        this.speed = speed;
    }

    get currentSpeed(): ColosseumSpeed {
        return this.speed;
    }

    /** Stop after the beat in flight (leaving the scene). */
    stop(): void {
        this.stopRequested = true;
    }

    // ─── Staging ───────────────────────────────────────────────────────────

    private world(tx: number, ty: number): { x: number; y: number } {
        return { x: (tx + this.opts.offset.x) * TILE + TILE / 2, y: (ty + this.opts.offset.y) * TILE + TILE / 2 };
    }

    private depthFor(y: number): number {
        return FIGHTER_DEPTH + y / 10_000;
    }

    /**
     * Load every fighter's sheet (one manager per species, shared), place
     * them in the gate corridors, and walk them out to their marks.
     */
    async stage(plan: BoutStaging): Promise<void> {
        this.live = false;
        this.over = false;
        this.clearFighters();
        this.bodies = plan.opening.length;
        this.backed = plan.backed;
        // Each bout starts at full budget and measures afresh: a 2v1's
        // frames say nothing about a 30v30's.
        this.monitor = new DegradeMonitor('high', this.opts.forcedTier ?? null, this.opts.reducedMotion);
        this.budget = tierBudget(this.monitor.tier, this.bodies);
        // One animation set per coat (species, shiny, mega: the union of its
        // fighters' moves), so every fighter in one coat shares one manager
        // and one sheet.
        const coatOf = (e: ColosseumBoutPlan['opening'][number]) => `${e.speciesName}|${e.isShiny ? 's' : ''}|${e.megaForme ?? ''}`;
        const coats = new Map<string, { species: string; shiny: boolean; mega?: string; moves: Set<string> }>();
        for (const e of plan.opening) {
            const key = coatOf(e);
            const coat = coats.get(key) ?? { species: e.speciesName, shiny: e.isShiny === true, mega: e.megaForme, moves: new Set<string>() };
            e.moves.forEach(m => coat.moves.add(m));
            coats.set(key, coat);
        }
        const managers = new Map<string, Awaited<ReturnType<PokemonLoaderService['loadPokemon']>>>();
        await Promise.all(
            [...coats].map(async ([key, coat]) => {
                const info = getPMDSpriteInfo(coat.species);
                try {
                    managers.set(
                        key,
                        await this.deps.pokemonLoader.loadPokemon(this.scene, info.spriteId, coat.species, {
                            animations: [...animationsForMoves([...coat.moves]), 'Hurt'],
                            ...(coat.shiny ? { shiny: true } : {}),
                            ...(coat.mega ? { mega: coat.mega } : {}),
                        }),
                    );
                } catch {
                    managers.set(key, null as never);
                }
            }),
        );
        if (!this.deps.isActive() || this.destroyed) return;

        const walkMs = this.speed === 3 ? 700 : this.speed === 2 ? 900 : 1300;
        const arrivals: Promise<void>[] = [];
        for (const e of plan.opening) {
            const side = plan.sides.get(e.id)!;
            const west = e.direction === 'right';
            const ring = this.scene.add.image(0, 0, RING_TEXTURE).setTint(SIDE_COLOURS[side].ring).setAlpha(0.95);
            const glow = this.scene.add
                .image(0, 0, GLOW_TEXTURE)
                .setTint(SIDE_COLOURS[side].ring)
                .setBlendMode(Phaser.BlendModes.ADD)
                .setScale(0.95, 0.5)
                .setAlpha(0.7);
            const fighter: Fighter = {
                id: e.id,
                side,
                species: e.speciesName,
                driver: null,
                sprite: null,
                shadow: null,
                ring,
                glow,
                tx: e.position.x,
                ty: e.position.y,
                hp: e.stats.hp,
                maxHp: e.stats.maxHp,
                alive: true,
                dir: e.direction as Direction8,
                headRise: TILE / 2,
                restRise: 0,
            };
            this.fighters.set(e.id, fighter);
            const manager = managers.get(coatOf(e));
            const mark = this.world(e.position.x, e.position.y);
            // Out of the gate: the corridor's mouth, staggered by row.
            const gateX = (west ? this.opts.gates.westX : this.opts.gates.eastX) * TILE + TILE / 2;
            const start = { x: gateX, y: (this.opts.gates.midY + (e.position.y % 3) - 1) * TILE + TILE / 2 };
            if (manager) {
                const driver = new PMDAnimationDriver(this.scene, manager, undefined, 'intended-only');
                const sprites = driver.initSprites(start.x, start.y);
                driver.ensureAnimations();
                sprites.sprite.setName(`colosseum-${e.id}`);
                fighter.driver = driver;
                fighter.sprite = sprites.sprite;
                fighter.shadow = sprites.shadow;
            }
            this.place(fighter, start.x, start.y);
            arrivals.push(this.tweenTo(fighter, mark.x, mark.y, walkMs, fighter.dir));
        }
        this.moving = true;
        await Promise.all(arrivals);
        this.moving = false;
        for (const f of this.fighters.values()) f.driver?.setIdle(f.dir);
        this.barsDirty = true;
    }

    /**
     * The placement phase's preview (doc 64 §1.6, owned by the sim lane):
     * stand a staged fighter on another tile, at once, facing the enemy.
     */
    moveStaged(id: string, tx: number, ty: number): void {
        const f = this.fighters.get(id);
        if (!f || this.live || (f.tx === tx && f.ty === ty)) return;
        f.tx = tx;
        f.ty = ty;
        const at = this.world(tx, ty);
        this.place(f, at.x, at.y);
        this.barsDirty = true;
    }

    private place(f: Fighter, x: number, y: number): void {
        const depth = this.depthFor(y);
        f.sprite?.setPosition(x, y).setDepth(depth);
        f.shadow?.setPosition(x, y).setDepth(depth - 0.00005);
        f.ring.setPosition(x, y + 8).setDepth(FIGHTER_DEPTH - 1);
        f.glow.setPosition(x, y + 8).setDepth(FIGHTER_DEPTH - 2);
    }

    private tweenTo(f: Fighter, x: number, y: number, ms: number, dir: Direction8): Promise<void> {
        const from = { x: f.sprite?.x ?? f.ring.x, y: f.sprite?.y ?? f.ring.y - 8 };
        if (Math.abs(from.x - x) < 0.5 && Math.abs(from.y - y) < 0.5) return Promise.resolve();
        f.dir = dir;
        f.driver?.playWalk(dir, this.speed);
        return new Promise(resolve => {
            const pos = { ...from };
            this.scene.tweens.add({
                targets: pos,
                x,
                y,
                duration: ms,
                ease: 'Linear',
                onUpdate: () => this.place(f, pos.x, pos.y),
                onComplete: () => {
                    this.place(f, x, y);
                    resolve();
                },
            });
        });
    }

    private wait(ms: number): Promise<void> {
        if (ms <= 0) return Promise.resolve();
        return new Promise(resolve => this.scene.time.delayedCall(ms, () => resolve()));
    }

    // ─── Playing ───────────────────────────────────────────────────────────

    /**
     * Play the bout to its end, pulling each turn from `next` (a sealed
     * plan's next turn, or a live bout that may wait on the player first).
     * Resolves with the bout's end event, or null when it was stopped.
     */
    async play(next: TurnSource, hooks: PlayHooks = {}): Promise<Extract<ColosseumEvent, { k: 'end' }> | null> {
        this.live = true;
        this.barsDirty = true;
        let end: Extract<ColosseumEvent, { k: 'end' }> | null = null;
        for (;;) {
            if (this.stopRequested || this.destroyed || !this.deps.isActive()) break;
            const events = await next();
            if (!events || this.stopRequested || this.destroyed) break;
            const turn = groupTurn(events, P.maxPerWave);
            hooks.onTurn?.(turn.n);
            await this.playTurn(turn);
            hooks.onTurnPlayed?.(events);
            if (turn.end) {
                end = turn.end;
                break;
            }
        }
        this.live = false;
        this.over = end !== null;
        this.barsDirty = true;
        return end;
    }

    private async playTurn(turn: PresenterTurn): Promise<void> {
        const beats = P.speeds[this.speed];
        if (turn.steps.length > 0) {
            this.moving = true;
            await this.playSteps(turn.steps, beats.moveMs);
            this.moving = false;
        }
        for (const wave of turn.waves) {
            if (this.stopRequested || this.destroyed) return;
            await this.playWave(wave, beats);
        }
        if (turn.ticks.length > 0 || turn.tickFaints.length > 0) {
            const ticked = new Map<string, number>();
            for (const tick of turn.ticks) {
                const f = this.fighters.get(tick.id);
                if (!f) continue;
                f.hp = Math.max(0, Math.min(f.maxHp, f.hp - tick.dmg + (tick.healed ?? 0)));
                if (tick.dmg > 0) ticked.set(tick.id, (ticked.get(tick.id) ?? 0) + tick.dmg);
            }
            this.barsDirty = true;
            for (const [id, dmg] of ticked) this.showNumber(id, dmg, false, false);
            this.faint(turn.tickFaints.map(f => f.id));
            await this.wait(beats.waveMs / 2);
        }
    }

    private async playSteps(steps: readonly { id: string; to: { x: number; y: number }; dir: Direction8 }[], ms: number): Promise<void> {
        // A fighter may step twice in a turn (a fast one's extra sub-round):
        // its steps share the beat.
        const byId = new Map<string, typeof steps[number][]>();
        for (const s of steps) byId.set(s.id, [...(byId.get(s.id) ?? []), s]);
        await Promise.all(
            [...byId].map(async ([id, list]) => {
                const f = this.fighters.get(id);
                if (!f || !f.alive) return;
                for (const s of list) {
                    const at = this.world(s.to.x, s.to.y);
                    f.tx = s.to.x;
                    f.ty = s.to.y;
                    await this.tweenTo(f, at.x, at.y, ms / list.length, s.dir);
                }
                f.driver?.setIdle(f.dir);
            }),
        );
    }

    /**
     * One wave: every attacker swings at once; each strike lands on its own
     * attacker's hit frame (and a projectile after its flight), where the
     * target flashes, flinches and takes its number while the wave waits on
     * the flash, as a dungeon turn does. Faints wait for the whole wave.
     */
    private async playWave(wave: PresenterWave, beats: { waveMs: number; animScale: number }): Promise<void> {
        const now = this.scene.time.now;
        this.vfxLive = this.vfxLive.filter(end => end > now);
        const koIds = new Set(wave.faints.map(fa => fa.id));
        let sounds = 0;
        const landings: Promise<void>[] = [this.wait(beats.waveMs)];
        for (const strike of wave.strikes) {
            const f = this.fighters.get(strike.id);
            if (!f) continue;
            f.dir = strike.dir;
            let move: ReturnType<typeof getPMDMove> | undefined;
            try {
                move = getPMDMove(strike.move);
            } catch {
                move = undefined;
            }
            if (f.driver) {
                const anim = f.driver.resolveAttackAnim(move?.animationType, strike.move, strike.dir);
                f.driver.playNamed(anim, strike.dir);
                if (f.sprite) f.sprite.anims.timeScale = beats.animScale;
                if (f.shadow) f.shadow.anims.timeScale = beats.animScale;
            }
            this.emitVfx(strike, move, now);
            // The dungeon's timing: the strike connects on the sheet's hit
            // frame, played `animScale` times as fast at the bout's speed.
            const hitFrameMs = f.driver?.getAttackHitDelayMs?.() ?? 0;
            const hitMs = (hitFrameMs > 0 ? hitFrameMs : beats.waveMs * 0.35 * beats.animScale) / beats.animScale;
            const withSound = sounds++ < 4;
            landings.push(this.wait(hitMs).then(() => this.land(strike, move, koIds, beats.animScale, withSound)));
        }
        await Promise.all(landings);
        this.faint(wave.faints.map(fa => fa.id));
        for (const strike of wave.strikes) {
            const f = this.fighters.get(strike.id);
            if (f?.alive) {
                f.driver?.setIdle(f.dir);
                if (f.sprite) f.sprite.anims.timeScale = 1;
                if (f.shadow) f.shadow.anims.timeScale = 1;
            }
        }
    }

    /** One strike connects: HP, the flash and Hurt pose, the number, the sounds. */
    private async land(
        strike: StrikeEvent,
        move: ReturnType<typeof getPMDMove> | undefined,
        koIds: ReadonlySet<string>,
        animScale: number,
        withSound: boolean,
    ): Promise<void> {
        const attacker = this.fighters.get(strike.id);
        const sfx: StrikeSfx = {};
        const flashes: Promise<void>[] = [];
        let firstImpact = 0;
        for (const hit of strike.hits) {
            const f = this.fighters.get(hit.id);
            if (!f) continue;
            const flight = attacker
                ? impactDelayMs(move?.animationType, { x: attacker.tx, y: attacker.ty }, { x: f.tx, y: f.ty }) / animScale
                : 0;
            if (hit.miss) {
                sfx.outcome ??= 'miss';
                continue;
            }
            if (hit.dmg > 0) {
                sfx.outcome = 'hit';
                sfx.eff = Math.max(sfx.eff ?? 1, sfxEffectiveness(hit.eff));
                if (flight > 0 && (sfx.impactMs === undefined || flight < sfx.impactMs)) sfx.impactMs = flight;
                if (hit.crit) sfx.critMs = flight;
                if (firstImpact === 0) firstImpact = flight;
            }
            flashes.push(
                this.wait(flight).then(async () => {
                    f.hp = Math.max(0, Math.min(f.maxHp, f.hp - hit.dmg + (hit.healed ?? 0)));
                    this.barsDirty = true;
                    if (hit.dmg <= 0 || !f.alive) return;
                    this.showNumber(f.id, hit.dmg, !!hit.crit, koIds.has(f.id));
                    await this.flash(f);
                }),
            );
        }
        if (withSound) emitStrikeSfx(sfx, strike.move);
        await Promise.all(flashes);
    }

    /** The dungeon's hit flash on a fighter: its Hurt pose under three blinks. */
    private async flash(f: Fighter): Promise<void> {
        const hurt = !!f.driver?.hasAnimation?.('Hurt', f.dir);
        if (hurt) f.driver!.playNamed('Hurt', f.dir);
        await playHitBlink(this.scene, [f.sprite, f.shadow]);
        if (hurt && f.alive) f.driver?.setIdle(f.dir);
    }

    private emitVfx(
        strike: { id: string; dir: Direction8; hits: { id: string; miss?: true }[] },
        move: ReturnType<typeof getPMDMove> | undefined,
        now: number,
    ): void {
        if (!move?.particleKey && !move?.beamKey) return;
        const live = this.vfxLive.length;
        if (live >= P.vfxBurstCeiling) return;
        const burstOnly = !this.budget.moveSheets || live >= this.budget.vfxCap;
        const attacker = this.fighters.get(strike.id);
        if (!attacker) return;
        const ox = this.opts.offset.x;
        const oy = this.opts.offset.y;
        const hits: MoveVfxHit[] = strike.hits
            .map(h => this.fighters.get(h.id))
            .filter((t): t is Fighter => !!t)
            .map(t => ({
                particleKey: burstOnly ? (move.particleFallbackKey ?? undefined) : move.particleKey,
                fallbackKey: move.particleFallbackKey,
                animationType: move.animationType,
                beamKey: burstOnly ? undefined : move.beamKey,
                beamFallbackKey: move.beamFallbackKey,
                beamShape: move.beamShape,
                attacker: { x: attacker.tx + ox, y: attacker.ty + oy },
                target: { x: t.tx + ox, y: t.ty + oy },
            }));
        if (hits.length === 0) return;
        emitMoveVfx(hits, strike.dir);
        this.vfxLive.push(now + P.vfxHoldMs);
        this.vfxPeak = Math.max(this.vfxPeak, this.vfxLive.length);
    }

    private faint(ids: readonly string[]): void {
        for (const id of ids) {
            const f = this.fighters.get(id);
            if (!f || !f.alive) continue;
            f.alive = false;
            f.hp = 0;
            const targets = [f.sprite, f.shadow, f.ring, f.glow].filter(Boolean) as Phaser.GameObjects.Components.Alpha[];
            this.scene.tweens.add({ targets, alpha: 0, duration: 320, ease: 'Quad.easeIn' });
        }
        if (ids.length) this.barsDirty = true;
    }

    // ─── Numbers ───────────────────────────────────────────────────────────

    private showNumber(id: string, dmg: number, crit: boolean, ko: boolean): void {
        const f = this.fighters.get(id);
        if (!f || dmg <= 0) return;
        const policy = this.budget.numbers;
        if (policy === 'koAndCrits' && !crit && !ko) return;
        if (policy === 'backedAndCrits' && !crit && !ko && f.side !== this.backed) return;
        // Big bouts: a chip under 5% of max HP is noise (doc 64 §3.7).
        if (this.bodies >= P.bigBoutBodies && !crit && !ko && dmg < f.maxHp * P.mergeNumbersBelowShare) return;
        const label = this.acquireLabel(dmg);
        // The dungeon's colours: red when the side you backed is hurt.
        styleDamageNumber(label.text, dmg, this.backed !== undefined && f.side === this.backed);
        label.text.setX(Math.round(f.sprite?.x ?? f.ring.x));
        label.tween?.stop();
        label.tween = floatDamageNumber(this.scene, label.text, this.barTop(f) - 1, 0, () => {
            label.busy = false;
            label.text.setVisible(false);
        });
        this.numbersPeak = Math.max(this.numbersPeak, this.pool.filter(l => l.busy).length);
    }

    /** A free label, or (pool dry) the one showing the smallest number. */
    private acquireLabel(value: number): NumberLabel {
        let label = this.pool.find(l => !l.busy);
        if (!label) {
            label = this.pool.reduce((min, l) => (l.value < min.value ? l : min), this.pool[0]!);
            label.tween?.stop();
        }
        label.busy = true;
        label.value = value;
        return label;
    }

    // ─── Hop-in marks ──────────────────────────────────────────────────────

    /** The fighter the player controls (a gold ring and a chevron), or none. */
    setPilot(id: string | null): void {
        this.pilotId = id;
        this.barsDirty = true;
    }

    /** Marks over fighters the player is choosing between; `selected` pulses. */
    setMarks(marks: readonly FighterMark[], selected: string | null): void {
        this.marks = [...marks];
        this.selectedMark = selected;
        while (this.reticles.length < this.marks.length) {
            this.reticles.push(this.scene.add.image(0, 0, RETICLE_TEXTURE).setDepth(FIGHTER_DEPTH + 54).setVisible(false));
        }
    }

    private drawMarks(delta: number): void {
        this.markClock = (this.markClock + delta) % 1200;
        const pulse = this.opts.reducedMotion ? 1 : 0.75 + 0.25 * Math.sin((this.markClock / 1200) * Math.PI * 2);
        const pilot = this.pilotId ? this.fighters.get(this.pilotId) : undefined;
        const showPilot = !this.over && !!pilot && pilot.alive && !!pilot.sprite;
        this.pilotRing.setVisible(showPilot);
        this.pilotChevron.setVisible(showPilot);
        if (showPilot) {
            const x = Math.round(pilot.sprite!.x);
            this.pilotRing.setPosition(x, Math.round(pilot.sprite!.y + 8)).setAlpha(pulse);
            // The chevron points at the pilot's bar wherever the layout put it
            // (beside the head in a packed column), never into a neighbour.
            const spot = this.barDrawn.get(pilot.id);
            const cx = spot ? spot.x + (BAR_W + 4) / 2 : x;
            const top = spot ? spot.y : this.barTop(pilot);
            this.pilotChevron.setPosition(Math.round(cx), Math.round(top - 2 - (this.opts.reducedMotion ? 0 : Math.round(pulse * 2))));
        }
        this.reticles.forEach((reticle, i) => {
            const mark = this.marks[i];
            const f = mark ? this.fighters.get(mark.id) : undefined;
            if (!mark || !f || !f.alive || !f.sprite) {
                reticle.setVisible(false);
                return;
            }
            const selected = mark.id === this.selectedMark;
            const tint = selected ? PILOT_GOLD : mark.kind === 'hit' ? 0xffffff : mark.kind === 'pick' ? 0xbfe3ff : 0x9a9a9a;
            reticle
                .setVisible(true)
                .setTint(tint)
                .setAlpha(selected ? 1 : 0.8)
                .setScale(selected ? 1.15 + (pulse - 0.75) * 0.4 : 1)
                .setPosition(Math.round(f.sprite.x), Math.round(f.sprite.y - 4));
        });
    }

    // ─── Per frame ─────────────────────────────────────────────────────────

    /** Called from the scene's update: frame accounting, the HP bars, the marks. */
    update(time: number, delta: number): void {
        if (this.destroyed) return;
        if (this.fighters.size > 0) {
            this.frameTimes.push(delta);
            if (this.frameTimes.length > 20_000) this.frameTimes.shift();
            const before = this.monitor.tier;
            const after = this.monitor.push(delta, time);
            if (after !== before) {
                this.budget = tierBudget(after, this.bodies);
                this.barsDirty = true;
            }
            // A sheet change can raise a head (an Attack pose taller than
            // Idle): the bar rises with it for that move and comes back to
            // the Idle sheet's top after, so it never cuts through the
            // sprite and never floats into the fighter standing above.
            for (const f of this.fighters.values()) {
                if (f.alive && f.sprite && this.measureHead(f)) this.barsDirty = true;
                // A bar hugs the pose (`hugPose`): a new frame, or a nudge
                // the turn's walk did not make (a hit's recoil), redraws it.
                if (f.sprite && this.barSpots.has(f.id)) {
                    const frame = `${f.sprite.frame.name}@${Math.round(f.sprite.x)},${Math.round(f.sprite.y)}`;
                    if (this.barPoseFrame.get(f.id) !== frame) {
                        this.barPoseFrame.set(f.id, frame);
                        this.barsDirty = true;
                    }
                }
            }
        }
        if (this.barsDirty || this.moving) this.drawBars();
        if (this.pilotId || this.marks.length > 0) this.drawMarks(delta);
    }

    /**
     * Put `headRise` just above the drawn top of the sheet the sprite shows
     * now (every frame and direction of it, `chatBubbleAnchor`), never below
     * the Idle sheet's: a flier's whole-run highest pose (its Attack lunge)
     * sat a tile above its idle head, inside the neighbour's sprite one row
     * up (owner 2026-10-26). True when it moved.
     */
    private measureHead(f: Fighter): boolean {
        const sprite = f.sprite;
        if (!sprite?.texture) return false;
        const anchor = chatBubbleAnchor(sprite);
        const rise = Math.round(sprite.y - anchor.y) + BAR_GAP;
        if (String(sprite.texture.key).startsWith('Idle_') && rise > f.restRise) f.restRise = rise;
        const next = Math.max(rise, f.restRise);
        if (next === f.headRise) return false;
        f.headRise = next;
        return true;
    }

    /** World y of the top of a fighter's bar. */
    private barTop(f: Fighter): number {
        const y = f.sprite?.y ?? f.ring.y - 8;
        return Math.round(y - f.headRise) - BAR_H;
    }

    private drawBars(): void {
        this.barsDirty = false;
        const g = this.bars;
        g.clear();
        if (this.over) return;
        // Before the first turn every bar is full and says nothing; at the
        // gates they would only crowd the line-up.
        const hideFull = this.budget.hideFullBars || !this.live;
        const bodies = new Map<string, BarBox>();
        const requests: BarRequest[] = [];
        for (const f of this.fighters.values()) {
            if (!f.alive || !f.sprite?.visible) continue;
            const body = this.bodyBox(f);
            bodies.set(f.id, body);
            if (hideFull && f.hp >= f.maxHp && f.id !== this.pilotId) continue;
            // Above the pose on screen, a pixel clear of it: the bar sits on its
            // own fighter's head, whatever that fighter is doing.
            requests.push({ id: f.id, cx: f.sprite.x, aboveTop: Math.round(body.y0) - BAR_GAP - BAR_H, body });
        }
        // Re-solve only when a fighter moved, appeared, fell or showed its bar;
        // a standing line-up (or a frame where only HP changed) keeps its spots.
        if (this.barInputsChanged(requests, bodies)) this.barSpots = layoutBars(requests, bodies, BAR_W + 4, BAR_H);
        this.barDrawn.clear();
        for (const f of this.fighters.values()) {
            const solved = this.barSpots.get(f.id);
            if (!solved || !f.sprite) continue;
            const spot = this.hugPose(f, solved);
            this.barDrawn.set(f.id, spot);
            const pilot = f.id === this.pilotId;
            // The layout speaks in the bar's outer box; the fills sit 2 px in.
            const x = spot.x + 2;
            const y = spot.y + 2;
            const share = Math.max(0, Math.min(1, f.hp / Math.max(1, f.maxHp)));
            // The frame is the side's colour (gold for the pilot), so even a
            // yellow (low) bar still says whose it is.
            g.fillStyle(pilot ? PILOT_GOLD : SIDE_COLOURS[f.side].ring, 1);
            g.fillRect(x - 2, y - 2, BAR_W + 4, BAR_H);
            g.fillStyle(0x000000, 0.9);
            g.fillRect(x - 1, y - 1, BAR_W + 2, BAR_H - 2);
            g.fillStyle(0x2a2a2a, 1);
            g.fillRect(x, y, BAR_W, BAR_H - 4);
            g.fillStyle(share > 0.25 ? SIDE_COLOURS[f.side].bar : 0xffd04a, 1);
            g.fillRect(x, y, Math.max(1, Math.round(BAR_W * share)), BAR_H - 4);
        }
    }

    /** The layout's answer: which side of its fighter each bar takes. */
    private barSpots = new Map<string, BarSpot>();
    /** Where each bar was drawn this frame (the pilot's chevron sits over it). */
    private readonly barDrawn = new Map<string, BarSpot>();
    /** The frame (and sprite spot) each bar last hugged. */
    private readonly barPoseFrame = new Map<string, string>();

    /**
     * The bar follows the pose on screen, not only the animation's extreme
     * frames: a lunge's reach or a hop's height left a bar a body off a
     * fighter that had come back down (owner 2026-10-26: a bar stays within
     * a few px of its own sprite). The side it takes is the layout's, from
     * the steady animation box, so it never flips per frame; only the
     * distance is pulled in, to at most HUG_SLACK px past the frame drawn
     * now, which also keeps an idle bob of a pixel or two from shaking it.
     */
    private hugPose(f: Fighter, spot: BarSpot): BarSpot {
        const pose = this.poseBox(f);
        if (!pose) return spot;
        const w = BAR_W + 4;
        switch (spot.at) {
            case 'above':
                return { ...spot, y: Math.max(spot.y, Math.round(pose.y0) - BAR_GAP - BAR_H - HUG_SLACK) };
            case 'below':
                return { ...spot, y: Math.min(spot.y, Math.round(pose.y1) + 1 + HUG_SLACK) };
            case 'left':
                return { ...spot, x: Math.max(spot.x, Math.floor(pose.x0) - w - 1 - HUG_SLACK) };
            case 'right':
                return { ...spot, x: Math.min(spot.x, Math.ceil(pose.x1) + 1 + HUG_SLACK) };
        }
    }

    /** The world box of the frame a fighter shows right now, or null. */
    private poseBox(f: Fighter): BarBox | null {
        const s = f.sprite!;
        const box = drawnFrameBoxes(s.texture)?.get(String(s.frame.name));
        if (!box) return null;
        const cx = s.x - (s.displayOriginX - s.width / 2) * s.scaleX;
        const cy = s.y - (s.displayOriginY - s.height / 2) * s.scaleY;
        return { x0: cx + box.left * s.scaleX, x1: cx + box.right * s.scaleX, y0: cy + box.top * s.scaleY, y1: cy + box.bottom * s.scaleY };
    }
    /** The layout's last inputs, flattened (ids, then numbers), to skip an unchanged re-solve. */
    private barIds: string[] = [];
    private barNums: number[] = [];

    private barInputsChanged(requests: readonly BarRequest[], bodies: ReadonlyMap<string, BarBox>): boolean {
        const ids: string[] = [];
        const nums: number[] = [];
        for (const r of requests) {
            ids.push(r.id);
            nums.push(r.cx, r.aboveTop);
        }
        for (const [id, b] of bodies) {
            ids.push(id);
            nums.push(b.x0, b.y0, b.x1, b.y1);
        }
        const same =
            ids.length === this.barIds.length &&
            nums.length === this.barNums.length &&
            ids.every((id, i) => id === this.barIds[i]) &&
            nums.every((n, i) => n === this.barNums[i]);
        this.barIds = ids;
        this.barNums = nums;
        return !same;
    }

    /**
     * The world box a fighter's sprite draws in now: the drawn box of the
     * animation it is playing (every frame of it, `drawnBoxAboutCentre`), placed
     * at the frame centre. Not the whole sheet's: that spans every direction
     * and a flier's highest hop, and a bar laid out against it floated a
     * fighter-height off its Pidgey (owner 2026-10-26). When the sheet cannot
     * be read, a tile-wide box from its head to its feet.
     */
    private bodyBox(f: Fighter): BarBox {
        const s = f.sprite!;
        const box = drawnBoxAboutCentre(s.texture, this.animFrames(s));
        if (box) {
            const cx = s.x - (s.displayOriginX - s.width / 2) * s.scaleX;
            const cy = s.y - (s.displayOriginY - s.height / 2) * s.scaleY;
            return {
                x0: cx + box.left * s.scaleX,
                x1: cx + box.right * s.scaleX,
                y0: cy + box.top * s.scaleY,
                y1: cy + box.bottom * s.scaleY,
            };
        }
        return { x0: s.x - TILE * 0.4, x1: s.x + TILE * 0.4, y0: s.y - f.headRise + BAR_GAP, y1: s.y + 4 };
    }

    /** The frame names of the animation a sprite plays (its current frame when none). */
    private animFrames(s: Phaser.GameObjects.Sprite): readonly string[] {
        const anim = s.anims?.currentAnim;
        if (!anim) return [String(s.frame.name)];
        let names = this.animFrameNames.get(anim);
        if (!names) {
            names = anim.frames.map(fr => String(fr.textureFrame));
            this.animFrameNames.set(anim, names);
        }
        return names;
    }

    private readonly animFrameNames = new WeakMap<object, readonly string[]>();

    /** World-px box around every standing fighter (null: none), for the action camera. */
    aliveBounds(): { x0: number; y0: number; x1: number; y1: number } | null {
        let box: { x0: number; y0: number; x1: number; y1: number } | null = null;
        for (const f of this.fighters.values()) {
            if (!f.alive) continue;
            const x = f.sprite?.x ?? f.ring.x;
            const y = f.sprite?.y ?? f.ring.y - 8;
            // The head and its bar count: a tall fighter's bar stays in frame.
            const top = this.barTop(f);
            if (!box) box = { x0: x, y0: top, x1: x, y1: y };
            else {
                box.x0 = Math.min(box.x0, x);
                box.y0 = Math.min(box.y0, top);
                box.x1 = Math.max(box.x1, x);
                box.y1 = Math.max(box.y1, y);
            }
        }
        return box;
    }

    /** Standing fighters and HP per side, for the HUD's summaries. */
    sideSummary(): Record<ColosseumSide, { standing: number; total: number; hp: number; maxHp: number }> {
        const out = {
            red: { standing: 0, total: 0, hp: 0, maxHp: 0 },
            blue: { standing: 0, total: 0, hp: 0, maxHp: 0 },
        };
        for (const f of this.fighters.values()) {
            const s = out[f.side];
            s.total++;
            s.maxHp += f.maxHp;
            if (f.alive) {
                s.standing++;
                s.hp += f.hp;
            }
        }
        return out;
    }

    /** One fighter as the screen shows it (the hop-in's claim and target lists). */
    fighterView(id: string): { id: string; side: ColosseumSide; species: string; hp: number; maxHp: number; alive: boolean } | null {
        const f = this.fighters.get(id);
        return f ? { id: f.id, side: f.side, species: f.species, hp: f.hp, maxHp: f.maxHp, alive: f.alive } : null;
    }

    /**
     * The winners face the stands and bounce (a tween: fighters load only
     * their moves' sheets, so no Hop sheet is guaranteed); everyone else idles.
     */
    celebrate(winner: ColosseumSide | null): void {
        let i = 0;
        for (const f of this.fighters.values()) {
            if (!f.alive || !f.driver) continue;
            const won = winner !== null && f.side === winner;
            f.dir = won ? 'down' : f.dir;
            f.driver.setIdle(f.dir);
            if (!won || this.opts.reducedMotion || !f.sprite) continue;
            this.scene.tweens.add({
                targets: f.sprite,
                y: f.sprite.y - 6,
                duration: 160,
                yoyo: true,
                repeat: 2,
                delay: (i++ % 8) * 50,
                ease: 'Sine.easeOut',
            });
        }
    }

    frameStats(): PresenterFrameStats {
        const sorted = [...this.frameTimes].sort((a, b) => a - b);
        const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
        const p50 = at(0.5);
        const p95 = at(0.95);
        return {
            frames: sorted.length,
            p50,
            p95,
            medianFps: p50 > 0 ? 1000 / p50 : 0,
            p5Fps: p95 > 0 ? 1000 / p95 : 0,
            tier: this.monitor.tier,
            vfxPeak: this.vfxPeak,
            numbersPeak: this.numbersPeak,
        };
    }

    resetFrameStats(): void {
        this.frameTimes = [];
        this.vfxPeak = 0;
        this.numbersPeak = 0;
    }

    private clearFighters(): void {
        for (const f of this.fighters.values()) {
            f.sprite?.destroy();
            f.shadow?.destroy();
            f.ring.destroy();
            f.glow.destroy();
        }
        this.fighters.clear();
        this.bars.clear();
        this.stopRequested = false;
        this.pilotId = null;
        this.marks = [];
        this.selectedMark = null;
        for (const r of this.reticles) r.setVisible(false);
        this.pilotRing.setVisible(false);
        this.pilotChevron.setVisible(false);
    }

    destroy(): void {
        this.destroyed = true;
        this.clearFighters();
        this.bars.destroy();
        for (const l of this.pool) {
            l.tween?.stop();
            l.text.destroy();
        }
        this.pool.length = 0;
        for (const r of this.reticles) r.destroy();
        this.reticles.length = 0;
        this.pilotRing.destroy();
        this.pilotChevron.destroy();
    }
}

/** Direction from one tile to another (the walk-out's facing). */
export { dirTowards };
