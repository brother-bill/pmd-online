import Phaser from 'phaser';
import { BALANCE } from '../../../shared/config/balance.config';
import { animationsForMoves } from '../../../shared/config/sprite-animation-sets';
import { addReadableWorldText, readableGrowth } from '../../../shared/lib/canvas-text/screen-text-size';
import type { ColosseumBoutPlan } from '../../services/colosseum/colosseum-run.service';
import type { ColosseumResult, ColosseumSide } from '../../../shared/lib/colosseum/colosseum-types';
import { PMDAnimationDriver, type Direction8 } from '../../../shared/lib/dungeon/dungeon-player/pmd-animation-driver';
import type { PokemonLoaderService } from '../../../shared/lib/dungeon/dungeon-player/pokemon-loader.service';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data/pmd-species-adapter';
import { getPMDMove } from '../../../shared/lib/pokemon-data/pmd-move-adapter';
import { emitMoveVfx, type MoveVfxHit } from '../../../shared/lib/dungeon/turn-system/combat-vfx';
import { groupTurn, type PresenterTurn, type PresenterWave } from './colosseum-waves';
import { DegradeMonitor, tierBudget, type DegradeTier, type TierBudget } from './colosseum-degrade';
import { TILE } from './colosseum-layout';

/**
 * Plays a bout's event log (doc 64 §3.4, §3.7). The sim has already decided
 * everything; this only shows it, on the budget:
 *
 * - every step of a turn tweens in ONE movement beat;
 * - strikes play in WAVES (`groupTurn`), faints at the end of their wave;
 * - at most `vfxMaxConcurrent` move emitters live at once, then type bursts,
 *   then nothing but the hit flash;
 * - a pool of `damageNumberPool` text objects, built once and recycled;
 * - ONE `Graphics` draws every HP bar, redrawn only when something changed;
 * - the degrade monitor steps the budget down when frames run long.
 */

const P = BALANCE.colosseumPresenter;

export type ColosseumSpeed = 1 | 2 | 3;

export const SIDE_COLOURS: Record<ColosseumSide, { ring: number; bar: number; text: string }> = {
    red: { ring: 0xff5a4e, bar: 0xff6b5e, text: '#ff8a7e' },
    blue: { ring: 0x4f8dff, bar: 0x6fa3ff, text: '#8fb8ff' },
};

/** Fighters stand at this depth band, y-sorted inside it. */
export const FIGHTER_DEPTH = 100;
const RING_TEXTURE = 'colosseum-ring';
const GLOW_TEXTURE = 'colosseum-underglow';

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
}

interface NumberLabel {
    text: Phaser.GameObjects.Text;
    value: number;
    busy: boolean;
    tween?: Phaser.Tweens.Tween;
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
    private budget: TierBudget;
    private bodies = 0;
    private backed: ColosseumSide | undefined;
    private vfxLive: number[] = [];
    private vfxPeak = 0;
    private numbersPeak = 0;
    private frameTimes: number[] = [];
    private destroyed = false;
    private stopRequested = false;

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly deps: PresenterDeps,
        private readonly opts: PresenterOptions,
    ) {
        this.speed = opts.speed;
        this.monitor = new DegradeMonitor('high', opts.forcedTier ?? null, opts.reducedMotion);
        this.budget = tierBudget(this.monitor.tier, 0);
        this.bars = scene.add.graphics().setDepth(FIGHTER_DEPTH + 50);
        ColosseumPresenter.ensureRingTexture(scene);
        for (let i = 0; i < P.damageNumberPool; i++) {
            const text = addReadableWorldText(scene, scene.cameras.main.zoom, 0, 0, '0', 7, {
                color: '#ffffff',
                stroke: '#000000',
                strokeThickness: 4,
            })
                .setOrigin(0.5, 1)
                .setDepth(FIGHTER_DEPTH + 60)
                .setVisible(false);
            this.pool.push({ text, value: 0, busy: false });
        }
    }

    /**
     * A bold ellipse, tinted per side (every ring is the same frame), and a
     * soft pool of light under it. At a Finale's 1.5× a two-pixel ring on a
     * brown fighter disappeared; three pixels and a filled centre do not.
     */
    private static ensureRingTexture(scene: Phaser.Scene): void {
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
    async stage(plan: ColosseumBoutPlan): Promise<void> {
        this.live = false;
        this.clearFighters();
        this.bodies = plan.opening.length;
        this.backed = plan.backed;
        // Each bout starts at full budget and measures afresh: a 2v1's
        // frames say nothing about a 30v30's.
        this.monitor = new DegradeMonitor('high', this.opts.forcedTier ?? null, this.opts.reducedMotion);
        this.budget = tierBudget(this.monitor.tier, this.bodies);
        // One animation set per species (the union of its fighters' moves),
        // so every fighter of a species shares one manager and one sheet.
        const movesBySpecies = new Map<string, Set<string>>();
        for (const e of plan.opening) {
            const set = movesBySpecies.get(e.speciesName) ?? new Set<string>();
            e.moves.forEach(m => set.add(m));
            movesBySpecies.set(e.speciesName, set);
        }
        const managers = new Map<string, Awaited<ReturnType<PokemonLoaderService['loadPokemon']>>>();
        await Promise.all(
            [...movesBySpecies].map(async ([species, moves]) => {
                const info = getPMDSpriteInfo(species);
                try {
                    managers.set(
                        species,
                        await this.deps.pokemonLoader.loadPokemon(this.scene, info.spriteId, species, {
                            animations: [...animationsForMoves([...moves]), 'Hurt'],
                        }),
                    );
                } catch {
                    managers.set(species, null as never);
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
            };
            this.fighters.set(e.id, fighter);
            const manager = managers.get(e.speciesName);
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
        return new Promise(resolve => this.scene.time.delayedCall(ms, () => resolve()));
    }

    // ─── Playing ───────────────────────────────────────────────────────────

    /**
     * Play the bout to its end. `onTurn` reports progress (the HUD's turn
     * counter and side summaries). Resolves with the plan's own result.
     */
    async play(plan: ColosseumBoutPlan, onTurn?: (n: number) => void): Promise<ColosseumResult> {
        this.live = true;
        this.barsDirty = true;
        for (const events of plan.turns) {
            if (this.stopRequested || this.destroyed || !this.deps.isActive()) break;
            const turn = groupTurn(events, P.maxPerWave);
            onTurn?.(turn.n);
            await this.playTurn(turn);
        }
        this.barsDirty = true;
        return plan.result;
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
            await this.playWave(wave, beats.waveMs);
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

    private async playWave(wave: PresenterWave, ms: number): Promise<void> {
        const now = this.scene.time.now;
        this.vfxLive = this.vfxLive.filter(end => end > now);
        const hitDelay = Math.round(ms * 0.35);
        const sums = new Map<string, { dmg: number; crit: boolean; eff: number }>();
        for (const strike of wave.strikes) {
            const f = this.fighters.get(strike.id);
            if (!f) continue;
            f.dir = strike.dir;
            const move = getPMDMove(strike.move);
            if (f.driver) {
                const anim = f.driver.resolveAttackAnim(move?.animationType, strike.move, strike.dir);
                f.driver.playNamed(anim, strike.dir);
            }
            this.emitVfx(strike, move, now);
            for (const hit of strike.hits) {
                if (hit.miss || hit.dmg <= 0) continue;
                const sum = sums.get(hit.id) ?? { dmg: 0, crit: false, eff: 1 };
                sum.dmg += hit.dmg;
                sum.crit ||= !!hit.crit;
                sum.eff = Math.max(sum.eff, hit.eff ?? 1);
                sums.set(hit.id, sum);
            }
        }
        await this.wait(hitDelay);
        // The hits land: HP, hurt flinches, one number per target per wave.
        const koIds = new Set(wave.faints.map(fa => fa.id));
        for (const strike of wave.strikes) {
            for (const hit of strike.hits) {
                const f = this.fighters.get(hit.id);
                if (!f) continue;
                f.hp = Math.max(0, Math.min(f.maxHp, f.hp - hit.dmg + (hit.healed ?? 0)));
                if (hit.dmg > 0 && f.driver && f.alive) f.driver.playNamed('Hurt', f.dir);
            }
        }
        for (const [id, sum] of sums) this.showNumber(id, sum.dmg, sum.crit, koIds.has(id));
        this.barsDirty = true;
        await this.wait(ms - hitDelay);
        this.faint(wave.faints.map(fa => fa.id));
        for (const strike of wave.strikes) {
            const f = this.fighters.get(strike.id);
            if (f?.alive) f.driver?.setIdle(f.dir);
            for (const hit of strike.hits) {
                const t = this.fighters.get(hit.id);
                if (t?.alive) t.driver?.setIdle(t.dir);
            }
        }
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
        const backedHurt = this.backed !== undefined && f.side === this.backed;
        label.text
            .setText(crit ? `${dmg}!` : `${dmg}`)
            .setColor(backedHurt ? '#ff6b6b' : crit ? '#ffe066' : '#ffffff')
            .setAlpha(1)
            .setVisible(true);
        const growth = readableGrowth(label.text);
        const x = f.sprite?.x ?? f.ring.x;
        const y = (f.sprite?.y ?? f.ring.y) - TILE / 2 - 2;
        label.text.setPosition(Math.round(x), Math.round(y));
        const float = { p: 0 };
        label.tween?.stop();
        label.tween = this.scene.tweens.add({
            targets: float,
            p: 1,
            duration: 900,
            ease: 'Cubic.easeOut',
            onUpdate: () => {
                label.text.y = Math.round(y - 12 * growth * float.p);
                label.text.setAlpha(1 - float.p * float.p);
            },
            onComplete: () => {
                label.busy = false;
                label.text.setVisible(false);
            },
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

    // ─── Per frame ─────────────────────────────────────────────────────────

    /** Called from the scene's update: frame accounting and the HP bars. */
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
        }
        if (this.barsDirty || this.moving) this.drawBars();
    }

    private drawBars(): void {
        this.barsDirty = false;
        const g = this.bars;
        g.clear();
        // Before the first turn every bar is full and says nothing; at the
        // gates they would only crowd the line-up.
        const hideFull = this.budget.hideFullBars || !this.live;
        for (const f of this.fighters.values()) {
            if (!f.alive || !f.sprite?.visible) continue;
            if (hideFull && f.hp >= f.maxHp) continue;
            const w = 16;
            const x = Math.round(f.sprite.x - w / 2);
            const y = Math.round(f.sprite.y - TILE / 2 - 6);
            const share = Math.max(0, Math.min(1, f.hp / Math.max(1, f.maxHp)));
            // The frame is the side's colour, so even a yellow (low) bar
            // still says whose it is.
            g.fillStyle(SIDE_COLOURS[f.side].ring, 1);
            g.fillRect(x - 2, y - 2, w + 4, 7);
            g.fillStyle(0x000000, 0.9);
            g.fillRect(x - 1, y - 1, w + 2, 5);
            g.fillStyle(0x2a2a2a, 1);
            g.fillRect(x, y, w, 3);
            g.fillStyle(share > 0.25 ? SIDE_COLOURS[f.side].bar : 0xffd04a, 1);
            g.fillRect(x, y, Math.max(1, Math.round(w * share)), 3);
        }
    }

    /** World-px box around every standing fighter (null: none), for the action camera. */
    aliveBounds(): { x0: number; y0: number; x1: number; y1: number } | null {
        let box: { x0: number; y0: number; x1: number; y1: number } | null = null;
        for (const f of this.fighters.values()) {
            if (!f.alive) continue;
            const x = f.sprite?.x ?? f.ring.x;
            const y = f.sprite?.y ?? f.ring.y - 8;
            if (!box) box = { x0: x, y0: y, x1: x, y1: y };
            else {
                box.x0 = Math.min(box.x0, x);
                box.y0 = Math.min(box.y0, y);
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
    }
}

/** Direction from one tile to another (the walk-out's facing). */
export { dirTowards };
