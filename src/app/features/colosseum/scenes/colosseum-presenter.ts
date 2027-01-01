import Phaser from 'phaser';
import { BALANCE } from '../../../shared/config/balance.config';
import { CIRCLE_WIDTH_PX, type ShadowSize } from '../../../shared/config/entity-shadow.config';
import { animationsForMoves } from '../../../shared/config/sprite-animation-sets';
import { chatBubbleAnchor, drawnBoxAboutCentre, drawnFrameBoxes } from '../../multiplayer/lib/chat/bubble-anchor';
import { layoutBars, type BarBox, type BarRequest, type BarSpot } from './colosseum-bar-layout';
import type { ColosseumBoutPlan } from '../services/colosseum-run.service';
import type { ColosseumSide } from '../lib/colosseum-types';
import type { ShownEvent as ColosseumEvent, ShownHit } from '../services/colosseum-shown';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { ensureOvalTexture } from '../../../shared/lib/pokemon-sprite/shadow-art';
import { prepareFaintSpin, startFaintSpin } from '../../../shared/lib/pokemon-sprite/faint-spin';
import type { Direction8 } from '../../../shared/types/grid';
import type { PokemonLoaderService } from '../../../shared/lib/pokemon-sprite/pokemon-loader.service';
import { spriteVariantFor, spriteVariantKey, type SpriteVariant } from '../../../shared/lib/sprites/sprite-variant';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data/pmd-species-adapter';
import { getPMDMove, userMoveEffect } from '../../../shared/lib/pokemon-data/pmd-move-adapter';
import { emitMoveVfx, emitStrikeSfx, type MoveVfxHit, type StrikeSfx } from '../../dungeon/lib/turn-system/combat-vfx';
import { impactDelayMs } from '../../dungeon/lib/turn-system/combat-resolver';
import { AttackTimeline } from '../../dungeon/lib/turn-system/attack-timeline';
import { StatusBadgeRig } from '../../dungeon/lib/badges/status-badge-rig';
import type { EntityStatus } from '../../dungeon/lib/turn-system/entity-types';
import { playHitBlink } from '../../dungeon/lib/hit-flash';
import { createDamageNumber, floatDamageNumber, styleDamageNumber } from '../../dungeon/lib/damage-number';
import { addReadableWorldText } from '../../../shared/lib/canvas-text/screen-text-size';
import { DIRECTION_OFFSETS } from '../../../shared/lib/grid/grid-util';
import { groupTurn, hitStaggerMs, type FaintEvent, type ItemEvent, type PresenterTurn, type PresenterWave, type StrikeEvent } from './colosseum-waves';
import { COLOSSEUM_CONSUMABLES } from '../lib/colosseum-consumables';
import { AppEvents, EventBus } from '../../../shared/events';
import { PlaybackGate } from './colosseum-pause';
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
 * - the damage number is the dungeon's (`damage-number.ts`), one per hit
 *   as the hit lands, from a pool of `damageNumberPool` labels built once
 *   and re-styled; a body hit again while its number is still popping
 *   adds to that number (`numberMergeMs`);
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
 *
 * A bout can be paused (`setPaused`, owner 2026-10-27): each turn and each
 * wave waits at a gate (`PlaybackGate`) before it starts, and the attack
 * timeline runs on a playback clock that stands still while paused, so a
 * hit scheduled before the pause still lands its flight's length after its
 * hit frame. The scene freezes what is already in flight
 * (`freezeSceneClock`). The result is the sim's either way.
 */

const P = BALANCE.colosseumPresenter;

export type ColosseumSpeed = 1 | 2 | 3;

export const SIDE_COLOURS: Record<ColosseumSide, { ring: number; bar: number; text: string }> = {
    red: { ring: 0xff5a4e, bar: 0xff6b5e, text: '#ff8a7e' },
    blue: { ring: 0x4f8dff, bar: 0x6fa3ff, text: '#8fb8ff' },
};

/** The hop-in pilot's gold. */
const PILOT_GOLD = 0xf8d030;
/** An orb's square while it is aimed: the HUD's info blue, apart from the pilot's gold. */
const ORB_SQUARE = 0x9fd3ff;
/** How long a used token's icon hangs over the pit (ms, at 1x). */
const ITEM_ICON_MS = 900;

/** Fighters stand at this depth band, y-sorted inside it. */
export const FIGHTER_DEPTH = 100;
const RING_TEXTURE = 'colosseum-ring';
const GLOW_TEXTURE = 'colosseum-underglow';
const GLOW_TEXTURE_PX = 48;
/** The pool of light under a medium fighter's circle, as a scale of its texture. */
const GLOW_WIDTH_SCALE = 0.85;
/** The sides' circles and their light lie round the shadow: this far under the body's middle (`shadowMark`). */
const CIRCLE_DROP_PX = 4;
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

/**
 * The coat a body is drawn in. The player's own Pokémon (a body with
 * `looks`) wears its form, its alternate colors and its spots
 * (`spriteVariantFor`); everybody else its shiny and mega coat only.
 */
function coatOf(e: BoutStaging['opening'][number]): SpriteVariant {
    const mega = e.megaForme ? { mega: e.megaForme } : {};
    if (!e.looks) return { ...(e.isShiny ? { shiny: true } : {}), ...mega };
    return { ...spriteVariantFor({ ...e.looks, species: e.speciesName, shiny: e.isShiny === true }), ...mega };
}

/** Bodies with one key share a sheet: the species and its coat. */
function sheetKey(e: BoutStaging['opening'][number]): string {
    return `${e.speciesName}${spriteVariantKey(coatOf(e))}`;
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
    /** The statuses its badge row shows (the sim's names). */
    statuses?: string[];
}

interface NumberLabel {
    text: Phaser.GameObjects.Text;
    value: number;
    busy: boolean;
    tween?: Phaser.Tweens.Tween;
    /** The fighter it floats over, and when it popped (`playClock`), while busy. */
    owner?: string;
    bornAt?: number;
    crit?: boolean;
}

/** A mark over a fighter while the hop-in asks something of the player. */
export interface FighterMark {
    id: string;
    /** `hit`: the move reaches it. `step`: a step toward it. `pick`: a fighter the player can take. */
    kind: 'hit' | 'step' | 'blocked' | 'pick';
    /** Its number in the HUD's list, shown over it so two of a kind are told apart. */
    n?: number;
}

/** The mark under the HUD's cursor: white, larger, pulsing (the pilot keeps the gold). */
const HOVER_WHITE = 0xffffff;
/** The other marks, by what choosing them does. */
const MARK_TINT: Record<FighterMark['kind'], number> = { hit: 0xff8a7e, step: 0xc8c8c8, blocked: 0xa8a8a8, pick: 0x9fd3ff };
/** World px of a mark's number (readable-sized like the damage numbers). */
const MARK_NUMBER_PX = 9;

export interface PresenterDeps {
    pokemonLoader: PokemonLoaderService;
    /** Whether the scene visit that owns this presenter is still current. */
    isActive: () => boolean;
    /**
     * A staging has asked for every sheet its fighters wear, and the last
     * bout's fighters are gone: free what neither needs, before the new
     * sheets arrive.
     */
    freeLeftSheets: () => void;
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
    /** Damage numbers popped (a merge into a live one counts again). */
    numbersShown: number;
}

/** Hooks the scene listens on while a bout plays. */
export interface PlayHooks {
    /** A turn is about to play: its number (the HUD's counter) and its events (the log's lines). */
    onTurn?: (n: number, events: readonly ColosseumEvent[]) => void;
    /** A turn has finished playing: its events (the momentum sample reads them here). */
    onTurnPlayed?: (events: readonly ColosseumEvent[]) => void;
    /**
     * A piece of the turn is on screen now: a strike at its hit frame
     * (`hit` undefined), one of its hits as it lands (its index in the
     * strike's `hits`, a miss included), a faint as the body falls, a tick
     * as the world phase applies it. The battle log lets each line out here
     * (`LogPacer`), so it keeps pace with the field at every speed. A faint
     * may be reported twice (its blow, then the wave's sweep).
     */
    onShown?: (event: ColosseumEvent, hit?: number) => void;
    /**
     * Something the scoreboard shows just changed on the sand (a hit's HP
     * landed, a body fell): called at that moment, possibly several times a
     * frame, so the listener coalesces.
     */
    onChange?: () => void;
    /** A moment the crowd reacts to, at the moment it lands on the sand. */
    onMoment?: (moment: PresenterMoment) => void;
}

/** What the stands react to (crit, super-effective, KO), and where on the sand. */
export interface PresenterMoment {
    kind: 'hit' | 'crit' | 'super' | 'ko';
    /** World x of the fighter it happened to. */
    x: number;
    /** The side that fighter is on. */
    side: ColosseumSide;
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
    private backed: ColosseumSide | undefined;
    private vfxLive: number[] = [];
    private vfxPeak = 0;
    private numbersPeak = 0;
    /** Numbers popped this bout, merges included (the frame report's `numbersShown`). */
    private numbersShown = 0;
    private frameTimes: number[] = [];
    /** Bodies knocked out and still spinning or fading, and who waits for the last of them (`lastFall`). */
    private readonly falling = new Set<Fighter>();
    private fallWaiters: (() => void)[] = [];
    private destroyed = false;
    private stopRequested = false;
    /** Paused playback: turns and waves wait here. */
    private readonly gate = new PlaybackGate();
    /** `scene.time.now` when the pause began, and all paused time before it. */
    private pausedAt = 0;
    private pausedMs = 0;
    /** The dungeon's attack timeline (doc 51 §2) on this scene's clock. */
    private readonly timeline: AttackTimeline;
    private hooks: PlayHooks = {};
    /** Status badge rows, built on a fighter's first status (`StatusBadgeRig`, the dungeon's). */
    private readonly badges = new Map<string, StatusBadgeRig>();
    /** Hop-in: the fighter the player controls, and the marks over the board. */
    private pilotId: string | null = null;
    private readonly pilotChevron: Phaser.GameObjects.Image;
    private readonly pilotRing: Phaser.GameObjects.Image;
    private readonly reticles: Phaser.GameObjects.Image[] = [];
    private readonly markNumbers: Phaser.GameObjects.Text[] = [];
    /** The pilot's aim (the order's facing): the tile it faces, outlined. */
    private aim: Direction8 | null = null;
    private readonly aimTile: Phaser.GameObjects.Graphics;
    /** An orb's aim: its square round the tile under the item panel's cursor. */
    private readonly orbSquare: Phaser.GameObjects.Graphics;
    private marks: FighterMark[] = [];
    private selectedMark: string | null = null;
    private markClock = 0;

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly deps: PresenterDeps,
        private readonly opts: PresenterOptions,
    ) {
        this.speed = opts.speed;
        this.timeline = new AttackTimeline(
            // The playback clock: its absolute times (a strike's hit frame,
            // read again when the hit lands) must not count a pause.
            { now: () => this.playClock(), after: (ms, run) => void scene.time.delayedCall(ms, run) },
            P.speeds[1].waveMs * 4,
        );
        this.monitor = new DegradeMonitor('high', opts.forcedTier ?? null, opts.reducedMotion);
        this.budget = tierBudget(this.monitor.tier);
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
        // Under the side's circle: a gold rim round it, in whichever size it is.
        this.pilotRing = scene.add.image(0, 0, RING_TEXTURE, 'medium').setTint(PILOT_GOLD).setScale(1.3).setDepth(FIGHTER_DEPTH - 1.5).setVisible(false);
        this.pilotChevron = scene.add.image(0, 0, CHEVRON_TEXTURE).setOrigin(0.5, 1).setDepth(FIGHTER_DEPTH + 55).setVisible(false);
        this.aimTile = scene.add.graphics().setDepth(FIGHTER_DEPTH - 0.4).setVisible(false);
        this.orbSquare = scene.add.graphics().setDepth(FIGHTER_DEPTH - 0.45).setVisible(false);
    }

    /**
     * The sides' circles, a frame a size (`CIRCLE_WIDTH_PX`, the dungeon
     * team's four widths), white for the side's tint, and a soft pool of
     * light under them. Filled whole: at a Finale's 1.5× a two-pixel ring on
     * a brown fighter disappeared. The fighter's black shadow lies inside.
     * Plus the hop-in's pilot chevron and target reticle.
     */
    private static ensureTextures(scene: Phaser.Scene): void {
        ensureOvalTexture(scene.textures, RING_TEXTURE, Object.entries(CIRCLE_WIDTH_PX)
            .map(([name, width]) => ({ name, width, layers: [{ width, color: 0xffffff }] })));
        if (!scene.textures.exists(GLOW_TEXTURE)) {
            const size = GLOW_TEXTURE_PX;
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

    /** Stop after the beat in flight (leaving the scene). */
    stop(): void {
        this.stopRequested = true;
        this.gate.open();
    }

    /**
     * Pause or resume playback. Nothing new starts while paused (a turn, a
     * wave); what is in flight is the scene's to freeze. Resuming picks up
     * where it stopped: the playback clock skips the paused time.
     */
    setPaused(paused: boolean): void {
        if (paused === this.gate.paused) return;
        const now = this.scene.time.now;
        if (paused) this.pausedAt = now;
        else this.pausedMs += now - this.pausedAt;
        this.gate.set(paused);
    }

    get paused(): boolean {
        return this.gate.paused;
    }

    /** The scene's clock less every pause: what the attack timeline schedules on. */
    private playClock(): number {
        return (this.gate.paused ? this.pausedAt : this.scene.time.now) - this.pausedMs;
    }

    // ─── Staging ───────────────────────────────────────────────────────────

    private world(tx: number, ty: number): { x: number; y: number } {
        return { x: (tx + this.opts.offset.x) * TILE + TILE / 2, y: (ty + this.opts.offset.y) * TILE + TILE / 2 };
    }

    private depthFor(y: number): number {
        return FIGHTER_DEPTH + y / 10_000;
    }

    /**
     * Load every fighter's sheet (one manager per species and coat, shared), place
     * them in the gate corridors, and walk them out to their marks.
     */
    async stage(plan: BoutStaging): Promise<void> {
        this.live = false;
        this.over = false;
        this.clearFighters();
        this.backed = plan.backed;
        // Each bout starts at full budget and measures afresh: a 2v1's
        // frames say nothing about a 30v30's.
        this.monitor = new DegradeMonitor('high', this.opts.forcedTier ?? null, this.opts.reducedMotion);
        this.budget = tierBudget(this.monitor.tier);
        // One animation set per coat (`sheetKey`: the union of its fighters'
        // moves), so every fighter in one coat shares one manager and one
        // sheet.
        const coats = new Map<string, { species: string; variant: SpriteVariant; moves: Set<string> }>();
        for (const e of plan.opening) {
            const key = sheetKey(e);
            const coat = coats.get(key) ?? { species: e.speciesName, variant: coatOf(e), moves: new Set<string>() };
            e.moves.forEach(m => coat.moves.add(m));
            coats.set(key, coat);
        }
        const managers = new Map<string, Awaited<ReturnType<PokemonLoaderService['loadPokemon']>>>();
        const loads = Promise.all(
            [...coats].map(async ([key, coat]) => {
                const info = getPMDSpriteInfo(coat.species);
                try {
                    managers.set(
                        key,
                        await this.deps.pokemonLoader.loadPokemon(this.scene, info.spriteId, coat.species, {
                            animations: [...animationsForMoves([...coat.moves]), 'Hurt'],
                            ...coat.variant,
                        }),
                    );
                } catch {
                    managers.set(key, null as never);
                }
            }),
        );
        // Every load above is asked for by now (each runs up to its own await).
        this.deps.freeLeftSheets();
        await loads;
        if (!this.deps.isActive() || this.destroyed) return;

        const walkMs = this.speed === 3 ? 700 : this.speed === 2 ? 900 : 1300;
        const arrivals: Promise<void>[] = [];
        for (const e of plan.opening) {
            const side = plan.sides.get(e.id)!;
            const west = e.direction === 'right';
            const ring = this.scene.add.image(0, 0, RING_TEXTURE, 'medium' satisfies ShadowSize).setTint(SIDE_COLOURS[side].ring).setAlpha(0.95);
            const glow = this.scene.add
                .image(0, 0, GLOW_TEXTURE)
                .setTint(SIDE_COLOURS[side].ring)
                .setBlendMode(Phaser.BlendModes.ADD)
                .setScale(GLOW_WIDTH_SCALE, GLOW_WIDTH_SCALE / 2)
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
            const manager = managers.get(sheetKey(e));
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
                ring.setFrame(driver.shadowSize);
                // The light reaches as far past every circle as past the medium one.
                const reach = GLOW_WIDTH_SCALE + (CIRCLE_WIDTH_PX[driver.shadowSize] - CIRCLE_WIDTH_PX.medium) / GLOW_TEXTURE_PX;
                glow.setScale(reach, reach / 2);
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
        f.ring.setPosition(x, y + CIRCLE_DROP_PX).setDepth(FIGHTER_DEPTH - 1);
        f.glow.setPosition(x, y + CIRCLE_DROP_PX).setDepth(FIGHTER_DEPTH - 2);
    }

    private tweenTo(f: Fighter, x: number, y: number, ms: number, dir: Direction8): Promise<void> {
        const from = { x: f.sprite?.x ?? f.ring.x, y: f.sprite?.y ?? f.ring.y - CIRCLE_DROP_PX };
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
        this.hooks = hooks;
        this.barsDirty = true;
        let end: Extract<ColosseumEvent, { k: 'end' }> | null = null;
        for (;;) {
            if (this.stopRequested || this.destroyed || !this.deps.isActive()) break;
            const events = await next();
            if (!events || this.stopRequested || this.destroyed) break;
            // Paused at the turn's edge: the next turn waits (a live bout's
            // order may already be in; the sim has stepped, the screen waits).
            await this.gate.wait();
            if (this.stopRequested || this.destroyed) break;
            const turn = groupTurn(events, P.maxPerWave);
            hooks.onTurn?.(turn.n, events);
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
        this.hooks = {};
        return end;
    }

    private async playTurn(turn: PresenterTurn): Promise<void> {
        const beats = P.speeds[this.speed];
        if (turn.items?.length) {
            await this.playItems(turn.items, turn.itemFaints ?? [], beats);
            if (this.stopRequested || this.destroyed) return;
        }
        if (turn.steps.length > 0) {
            this.moving = true;
            await this.playSteps(turn.steps, beats.moveMs);
            this.moving = false;
        }
        for (const wave of turn.waves) {
            await this.gate.wait();
            if (this.stopRequested || this.destroyed) return;
            await this.playWave(wave, beats);
        }
        if (turn.ticks.length > 0 || turn.tickFaints.length > 0) {
            await this.gate.wait();
            if (this.stopRequested || this.destroyed) return;
            const ticked = new Map<string, number>();
            for (const tick of turn.ticks) {
                const f = this.fighters.get(tick.id);
                if (!f) continue;
                this.setHp(f, f.hp - tick.dmg + (tick.healed ?? 0));
                if (tick.dmg > 0) ticked.set(tick.id, (ticked.get(tick.id) ?? 0) + tick.dmg);
                this.hooks.onShown?.(tick);
            }
            for (const [id, dmg] of ticked) this.showNumber(id, dmg, false, false);
            this.faint(turn.tickFaints);
            await this.wait(beats.waveMs / 2);
        }
        // The turn's end, where the dungeon expires and cures statuses too:
        // every row matches what the sim has standing now.
        if (turn.statuses) this.reconcileStatuses(turn.statuses);
        if (turn.hp) {
            for (const f of this.fighters.values()) {
                const hp = turn.hp[f.id];
                if (f.alive && hp !== undefined) this.setHp(f, hp);
            }
        }
    }

    /**
     * The item beat (doc 64 §4.3 S7): each seed or orb used at the turn's
     * start, before anyone moves. The token's own icon rises over where it
     * landed, its registry particle plays on every body it reached, and what
     * it did lands on each: HP (the damage number for a Blast Seed), the
     * status badge it laid, a cure taking the badges off. A body it knocked
     * out falls at the end of the beat.
     */
    private async playItems(items: readonly ItemEvent[], faints: readonly FaintEvent[], beats: { waveMs: number }): Promise<void> {
        const koIds = new Set(faints.map(f => f.id));
        for (const item of items) {
            await this.gate.wait();
            if (this.stopRequested || this.destroyed) return;
            const def = COLOSSEUM_CONSUMABLES[item.item];
            this.hooks.onShown?.(item);
            this.showItemIcon(def.icon, item.at, beats.waveMs);
            for (const id of item.targets) {
                const f = this.fighters.get(id);
                if (!f?.alive) continue;
                const at = f.sprite ? { x: f.sprite.x, y: f.sprite.y } : this.world(f.tx, f.ty);
                EventBus.emit(AppEvents.PLAY_PARTICLE, { key: def.particle, mode: 'once', worldX: at.x, worldY: at.y });
            }
            let moment: Fighter | undefined;
            for (const fx of item.effects) {
                const f = this.fighters.get(fx.id);
                if (!f?.alive) continue;
                moment ??= f;
                if (fx.dmg || fx.healed) this.setHp(f, f.hp - (fx.dmg ?? 0) + (fx.healed ?? 0));
                if (fx.dmg) this.showNumber(f.id, fx.dmg, false, koIds.has(f.id));
                if (fx.status) this.statusApplied(f, [fx.status]);
                if (fx.cured?.length && f.statuses) {
                    f.statuses = f.statuses.filter(st => !fx.cured!.includes(st as never));
                    this.badges.get(f.id)?.setStatuses(f.statuses.map(type => ({ type }) as EntityStatus));
                }
            }
            if (moment) this.hooks.onMoment?.({ kind: 'hit', x: moment.sprite?.x ?? moment.ring.x, side: moment.side });
            await this.wait(beats.waveMs);
        }
        this.faint(faints);
    }

    /** A used token's own icon over where it landed, rising and fading (still, under reduced motion). */
    private showItemIcon(texture: string, at: { x: number; y: number }, ms: number): void {
        if (!this.scene.textures.exists(texture)) return;
        const spot = this.world(at.x, at.y);
        const icon = this.scene.add.image(Math.round(spot.x), Math.round(spot.y - TILE), texture).setDepth(FIGHTER_DEPTH + 56);
        this.scene.tweens.add({
            targets: icon,
            alpha: { from: 1, to: 0 },
            ...(this.opts.reducedMotion ? {} : { y: icon.y - TILE / 2 }),
            delay: ms / 2,
            duration: Math.max(ITEM_ICON_MS, ms),
            ease: 'Quad.easeIn',
            onComplete: () => icon.destroy(),
        });
    }

    /** A hit applied statuses: the dungeon's arrival flash, and the row. */
    private statusApplied(f: Fighter, types: readonly string[]): void {
        const now = new Set([...(f.statuses ?? []), ...types]);
        f.statuses = [...now];
        // The row follows (a fighter with no sheet yet has none to draw on).
        this.badgeRig(f)?.setStatuses(f.statuses.map(type => ({ type }) as EntityStatus));
    }

    private reconcileStatuses(standing: Readonly<Record<string, readonly string[]>>): void {
        for (const f of this.fighters.values()) {
            const want = f.alive ? (standing[f.id] ?? []) : [];
            const have = f.statuses ?? [];
            if (want.length === have.length && want.every(t => have.includes(t))) continue;
            f.statuses = [...want];
            if (want.length === 0 && !this.badges.has(f.id)) continue;
            this.badgeRig(f)?.setStatuses(want.map(type => ({ type }) as EntityStatus));
        }
    }

    /** The fighter's badge row, built on first use (most fighters never need one). */
    private badgeRig(f: Fighter): StatusBadgeRig | null {
        if (!f.sprite) return null;
        let rig = this.badges.get(f.id);
        if (!rig) {
            rig = new StatusBadgeRig(this.scene, f.sprite, { reducedMotion: this.opts.reducedMotion });
            this.badges.set(f.id, rig);
        }
        return rig;
    }

    private changed(): void {
        this.hooks.onChange?.();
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
     * One wave on the dungeon's own attack timeline (`AttackTimeline`, the
     * one a party observer plays a replicated strike on, doc 51 §2): every
     * attacker swings at once, and each strike then runs the dungeon's
     * sequence for it, relative to its swing:
     *
     * - at the sheet's hit frame (`getAttackHitDelayMs`), the move's
     *   particles and the hit / miss / crit sound, and the attacker's own
     *   recoil or drain;
     * - at the hit frame plus the projectile's flight to each target
     *   (`outcomeDelayMs`, the same rule `landStrikeHit` uses), that
     *   target's HP (the sim's own value after the hit), its status badges,
     *   its damage number and its hit flash, and a body the blow knocked out
     *   falls right after its flash (`handleDefeatedEntities`' order);
     * - an area move's targets one at a time, in the sim's order: hit j
     *   lands `aoeHitStaggerMs(j)` after the first, shortened with the
     *   bout's speed (`hitStaggerMs`), and what it did back to the attacker
     *   (Rough Skin, Static, Liquid Ooze: `ShownHit.self*`) shows on the
     *   attacker with it; a reaction that knocks the attacker out drops it
     *   there, and the sim never hit the targets after it (doc 64 §11.3,
     *   §11.4);
     * - at the animation's end, back to idle.
     *
     * So a bar, a badge and the scoreboard change exactly when the blow
     * that changed them lands, whatever else is moving.
     */
    private async playWave(wave: PresenterWave, beats: { waveMs: number; animScale: number }): Promise<void> {
        const now = this.scene.time.now;
        this.vfxLive = this.vfxLive.filter(end => end > now);
        const koIds = new Set(wave.faints.map(fa => fa.id));
        if (wave.steps.length > 0) {
            this.moving = true;
            await this.playSteps(wave.steps, P.speeds[this.speed].moveMs);
            this.moving = false;
        }
        let sounds = 0;
        const done: Promise<void>[] = [this.wait(beats.waveMs)];
        wave.strikes.forEach((strike, i) => {
            const f = this.fighters.get(strike.id);
            if (!f) return;
            f.dir = strike.dir;
            let move: ReturnType<typeof getPMDMove> | undefined;
            try {
                move = userMoveEffect(getPMDMove(strike.move), {
                    species: f.species,
                    ...(strike.type ? { strikeType: strike.type } : {}),
                });
            } catch {
                move = undefined;
            }
            const scale = beats.animScale;
            const anim = f.driver?.resolveAttackAnim(move?.animationType, strike.move, strike.dir);
            const hitFrameMs = f.driver?.getAttackHitDelayMs?.() ?? 0;
            const animMs = anim ? (f.driver?.getAnimDurationMs?.(anim) ?? 0) : 0;
            const timing = {
                hitDelayMs: (hitFrameMs > 0 ? hitFrameMs : beats.waveMs * 0.35 * scale) / scale,
                animMs: animMs / scale,
            };
            const withSound = sounds++ < 4;
            const vfx = this.vfxHits(strike, move);
            let ended!: () => void;
            done.push(new Promise<void>(resolve => (ended = resolve)));
            const falls = new Map((wave.strikeFaints[i] ?? []).map(fa => [fa.id, fa] as const));
            let hitDone!: (landed: Promise<void>) => void;
            const hitLanded = new Promise<void>(resolve => (hitDone = landed => void landed.then(resolve)));
            this.timeline.strike(
                strike.id,
                timing,
                {
                    swing: () => {
                        if (!f.driver || !anim) return;
                        f.driver.playNamed(anim, strike.dir);
                        if (f.sprite) f.sprite.anims.timeScale = scale;
                        if (f.shadow) f.shadow.anims.timeScale = scale;
                    },
                    hit: () => {
                        this.hooks.onShown?.(strike);
                        this.emitVfx(vfx, strike.dir, move);
                        if (withSound) emitStrikeSfx(this.strikeSfx(strike, move), strike.move);
                        // What no hit accounts for lands with the swing, or,
                        // when the hits carry the attacker's own changes,
                        // after the last of them (it is the later value).
                        const self = strike.self;
                        const perHit = strike.hits.some(h => h.selfHp !== undefined);
                        if (self !== undefined && !perHit) this.setHp(f, self);
                        // Called here, at the hit frame, so the flights are
                        // read while this strike is still the attacker's latest.
                        const landed = this.landHits(strike, koIds, falls, scale);
                        hitDone(perHit && self !== undefined ? landed.then(() => void (f.alive && this.setHp(f, self))) : landed);
                    },
                    idle: () => {
                        if (f.alive) {
                            f.driver?.setIdle(f.dir);
                            if (f.sprite) f.sprite.anims.timeScale = 1;
                            if (f.shadow) f.shadow.anims.timeScale = 1;
                        }
                        ended();
                    },
                },
                // The flight is NOT sped up with the bout: the particle that
                // carries the hit flies at its own speed, and the number
                // and flash wait for it (they landed early at 3× before).
                { vfx },
            );
            done.push(hitLanded);
        });
        await Promise.all(done);
        // Anything the sim swept that no blow above claimed (a recoil KO).
        this.faint(wave.faints);
    }

    /**
     * A strike's hits at their own impact: each waits out its projectile's
     * flight from the hit frame (the timeline's `outcomeDelayMs`, asked at
     * the hit frame, so it is the flight alone), plus its place in an area
     * move's order (`hitStaggerMs`; `animScale` is the bout's speed). The
     * attacker's reaction to a hit lands with that hit.
     */
    private async landHits(strike: StrikeEvent, koIds: ReadonlySet<string>, falls: ReadonlyMap<string, FaintEvent>, animScale: number): Promise<void> {
        const attacker = this.fighters.get(strike.id);
        const outcomes: Promise<void>[] = [];
        strike.hits.forEach((hit, j) => {
            const f = this.fighters.get(hit.id);
            if (!f) return;
            const flightMs = this.timeline.outcomeDelayMs(strike.id, { x: f.tx + this.opts.offset.x, y: f.ty + this.opts.offset.y });
            outcomes.push(
                this.wait(flightMs + hitStaggerMs(hit, animScale)).then(async () => {
                    this.hooks.onShown?.(strike, j);
                    if (hit.miss) return;
                    const back = attacker && attacker !== f ? this.react(attacker, hit, koIds, falls) : undefined;
                    await Promise.all([this.landHit(f, hit, koIds, falls), back]);
                }),
            );
        });
        await Promise.all(outcomes);
    }

    /** One hit on its target: HP, badges, number and flash, then the fall a knock-out earns. */
    private async landHit(f: Fighter, hit: ShownHit, koIds: ReadonlySet<string>, falls: ReadonlyMap<string, FaintEvent>): Promise<void> {
        this.setHp(f, hit.hp ?? f.hp - hit.dmg + (hit.healed ?? 0));
        if (hit.status?.length) this.statusApplied(f, hit.status);
        if (hit.dmg > 0 && f.alive) {
            this.showNumber(f.id, hit.dmg, !!hit.crit, koIds.has(f.id));
            const kind = hit.crit ? 'crit' : (hit.eff ?? 1) > 1 ? 'super' : 'hit';
            this.hooks.onMoment?.({ kind, x: f.sprite?.x ?? f.ring.x, side: f.side });
            await this.flash(f);
        }
        const fall = falls.get(f.id);
        if (fall) this.faint([fall]);
    }

    /**
     * What one hit did back to its attacker, as that hit lands (doc 64
     * §11.4): its bar, the badge it caught, its own number and flash for
     * the HP it lost, and the fall when that knocked it out.
     */
    private async react(a: Fighter, hit: ShownHit, koIds: ReadonlySet<string>, falls: ReadonlyMap<string, FaintEvent>): Promise<void> {
        if (!a.alive || (hit.selfHp === undefined && !hit.selfStatus?.length)) return;
        if (hit.selfHp !== undefined) this.setHp(a, hit.selfHp);
        if (hit.selfStatus?.length) this.statusApplied(a, hit.selfStatus);
        const down = hit.selfHp === 0;
        if (hit.selfDmg) {
            this.showNumber(a.id, hit.selfDmg, false, down && koIds.has(a.id));
            this.hooks.onMoment?.({ kind: 'hit', x: a.sprite?.x ?? a.ring.x, side: a.side });
            await this.flash(a);
        }
        const fall = down ? falls.get(a.id) : undefined;
        if (fall) this.faint([fall]);
    }

    /** Set a fighter's shown HP, and tell the scene (the scoreboard follows the bar). */
    private setHp(f: Fighter, hp: number): void {
        const next = Math.max(0, Math.min(f.maxHp, hp));
        if (next === f.hp) return;
        f.hp = next;
        this.barsDirty = true;
        this.changed();
    }

    /** The sounds of a strike, as the dungeon's `strikeSfxFromResults` reads them. */
    private strikeSfx(strike: StrikeEvent, move: ReturnType<typeof getPMDMove> | undefined): StrikeSfx {
        const attacker = this.fighters.get(strike.id);
        const sfx: StrikeSfx = {};
        for (const hit of strike.hits) {
            const f = this.fighters.get(hit.id);
            if (!f) continue;
            if (hit.miss) {
                sfx.outcome ??= 'miss';
                continue;
            }
            if (hit.dmg <= 0) continue;
            const flight = attacker ? impactDelayMs(move?.animationType, { x: attacker.tx, y: attacker.ty }, { x: f.tx, y: f.ty }) : 0;
            sfx.outcome = 'hit';
            sfx.eff = Math.max(sfx.eff ?? 1, sfxEffectiveness(hit.eff));
            if (flight > 0 && (sfx.impactMs === undefined || flight < sfx.impactMs)) sfx.impactMs = flight;
            if (hit.crit) sfx.critMs = flight;
        }
        return sfx;
    }

    /** The dungeon's hit flash on a fighter: its Hurt pose under three blinks. */
    private async flash(f: Fighter): Promise<void> {
        prepareFaintSpin(f.driver);
        const hurt = !!f.driver?.hasAnimation?.('Hurt', f.dir);
        if (hurt) f.driver!.playNamed('Hurt', f.dir);
        await playHitBlink(this.scene, [f.sprite, f.shadow]);
        if (hurt && f.alive) f.driver?.setIdle(f.dir);
    }

    /** The strike's particle hits, in absolute grid tiles (the dungeon's `vfxHitsFromResults` shape). */
    private vfxHits(strike: StrikeEvent, move: ReturnType<typeof getPMDMove> | undefined): MoveVfxHit[] {
        const attacker = this.fighters.get(strike.id);
        if (!attacker) return [];
        const ox = this.opts.offset.x;
        const oy = this.opts.offset.y;
        return strike.hits
            .map(h => this.fighters.get(h.id))
            .filter((t): t is Fighter => !!t)
            .map(t => ({
                particleKey: move?.particleKey,
                fallbackKey: move?.particleFallbackKey,
                animationType: move?.animationType,
                beamKey: move?.beamKey,
                beamFallbackKey: move?.beamFallbackKey,
                beamShape: move?.beamShape,
                ...(move?.vfxAnchor === 'user' ? { anchor: 'user' as const } : {}),
                attacker: { x: attacker.tx + ox, y: attacker.ty + oy },
                target: { x: t.tx + ox, y: t.ty + oy },
            }));
    }

    /** The move's particles at the hit frame, under the VFX budget. */
    private emitVfx(hits: readonly MoveVfxHit[], dir: Direction8, move: ReturnType<typeof getPMDMove> | undefined): void {
        if (!move?.particleKey && !move?.beamKey) return;
        const now = this.scene.time.now;
        const live = this.vfxLive.length;
        if (live >= P.vfxBurstCeiling || hits.length === 0) return;
        const burstOnly = !this.budget.moveSheets || live >= this.budget.vfxCap;
        emitMoveVfx(
            burstOnly ? hits.map(h => ({ ...h, particleKey: move.particleFallbackKey ?? undefined, beamKey: undefined })) : [...hits],
            dir,
        );
        this.vfxLive.push(now + P.vfxHoldMs);
        this.vfxPeak = Math.max(this.vfxPeak, this.vfxLive.length);
    }

    private faint(faints: readonly FaintEvent[]): void {
        let fell = false;
        for (const event of faints) {
            this.hooks.onShown?.(event);
            const f = this.fighters.get(event.id);
            if (!f || !f.alive) continue;
            f.alive = false;
            f.hp = 0;
            f.statuses = [];
            this.badges.get(f.id)?.setStatuses([]);
            const targets = [f.sprite, f.shadow, f.ring, f.glow].filter(Boolean) as Phaser.GameObjects.Components.Alpha[];
            this.falling.add(f);
            const fade = () =>
                void this.scene.tweens.add({ targets, alpha: 0, duration: 320, ease: 'Quad.easeIn', onComplete: () => this.fallen(f) });
            // One turn on the spot first, at the bout's speed; the bout plays on.
            const standing = () => this.fighters.get(f.id) === f && !!f.sprite?.scene;
            const spin = f.driver && !this.opts.reducedMotion
                ? startFaintSpin(f.driver, {
                    facing: f.dir,
                    wait: ms => this.wait(ms),
                    alive: standing,
                    rate: P.speeds[this.speed].animScale,
                    bodies: [f.sprite, f.shadow],
                })
                : null;
            if (spin) void spin.then(() => standing() && fade());
            else fade();
            this.hooks.onMoment?.({ kind: 'ko', x: f.sprite?.x ?? f.ring.x, side: f.side });
            fell = true;
        }
        if (fell) {
            this.barsDirty = true;
            this.changed();
        }
    }

    /** `f` has finished its fall: the last one lets `lastFall` go. */
    private fallen(f: Fighter): void {
        this.falling.delete(f);
        if (this.falling.size > 0) return;
        for (const resolve of this.fallWaiters.splice(0)) resolve();
    }

    /**
     * Resolves once every knocked-out body has spun and faded (now, when
     * none is falling). It runs on the scene's clock, so it never resolves
     * once the scene has stopped: race it against leaving.
     */
    lastFall(): Promise<void> {
        return this.falling.size === 0 ? Promise.resolve() : new Promise(resolve => this.fallWaiters.push(resolve));
    }

    // ─── Numbers ───────────────────────────────────────────────────────────

    /**
     * A number over fighter `id`, one per hit, landing with that hit (an AOE
     * move lands one per target). A second hit on the same body while its
     * last number is still popping (`numberMergeMs`) adds to that number and
     * pops it again rather than drawing a second one on top (the doc's
     * "small numbers merge", which used to DROP a big bout's chips instead).
     * Anything older stacks above the numbers still floating there.
     */
    private showNumber(id: string, dmg: number, crit: boolean, ko: boolean): void {
        const f = this.fighters.get(id);
        if (!f || dmg <= 0) return;
        const policy = this.budget.numbers;
        if (policy === 'backedAndCrits' && !crit && !ko && f.side !== this.backed) return;
        const now = this.playClock();
        const over = this.pool.filter(l => l.busy && l.owner === id);
        const fresh = over.find(l => now - (l.bornAt ?? -Infinity) <= P.numberMergeMs);
        const label = fresh ?? this.acquireLabel(dmg);
        const value = fresh ? fresh.value + dmg : dmg;
        const stacked = fresh ? over.filter(l => l !== fresh && (l.bornAt ?? 0) < (fresh.bornAt ?? 0)).length : over.length;
        label.value = value;
        label.owner = id;
        label.bornAt = now;
        label.crit = crit || (fresh?.crit ?? false);
        // The dungeon's colours: red when the side you backed is hurt.
        styleDamageNumber(label.text, value, this.backed !== undefined && f.side === this.backed);
        label.text.setX(Math.round(f.sprite?.x ?? f.ring.x));
        label.tween?.stop();
        label.tween = floatDamageNumber(
            this.scene,
            label.text,
            this.barTop(f) - 1,
            stacked,
            () => {
                label.busy = false;
                label.owner = undefined;
                label.text.setVisible(false);
            },
            { crit: label.crit, reducedMotion: this.opts.reducedMotion },
        );
        this.numbersShown++;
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
        // Nothing redraws the marks once there are none: hide the gold now.
        if (!id) {
            this.pilotRing.setVisible(false);
            this.pilotChevron.setVisible(false);
        }
    }

    /**
     * Marks over fighters the player is choosing between, each with its
     * number from the HUD's list; `selected` (under the HUD's cursor) is the
     * white one, larger and pulsing, apart from the pilot's gold.
     */
    setMarks(marks: readonly FighterMark[], selected: string | null): void {
        this.marks = [...marks];
        this.selectedMark = selected;
        while (this.reticles.length < this.marks.length) {
            this.reticles.push(this.scene.add.image(0, 0, RETICLE_TEXTURE).setDepth(FIGHTER_DEPTH + 54).setVisible(false));
        }
        while (this.markNumbers.length < this.marks.length) {
            this.markNumbers.push(
                addReadableWorldText(this.scene, this.scene.cameras.main.zoom, 0, 0, '', MARK_NUMBER_PX, {
                    color: '#ffffff',
                    stroke: '#000000',
                    strokeThickness: 3,
                })
                    .setOrigin(0.5, 1)
                    .setDepth(FIGHTER_DEPTH + 56)
                    .setVisible(false),
            );
        }
        for (let i = this.marks.length; i < this.markNumbers.length; i++) this.markNumbers[i]!.setVisible(false);
        if (this.marks.length === 0) for (const r of this.reticles) r.setVisible(false);
    }

    /** The pilot's aim: outline the tile it faces (null clears it). */
    setAim(dir: Direction8 | null): void {
        if (dir === this.aim) return;
        this.aim = dir;
        if (!dir) this.aimTile.clear().setVisible(false);
        // The pilot turns on the field as the order turns it (the dungeon's
        // face-in-place), and back to where it really faces when the aim
        // goes: the order's strike sets its facing for real.
        const pilot = this.pilotId ? this.fighters.get(this.pilotId) : undefined;
        if (pilot?.alive && pilot.driver) pilot.driver.setIdle(dir ?? pilot.dir);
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
            this.pilotRing.setFrame(pilot.ring.frame.name).setPosition(x, Math.round(pilot.sprite!.y + CIRCLE_DROP_PX)).setAlpha(pulse);
            // The chevron points at the pilot's bar wherever the layout put it
            // (beside the head in a packed column), never into a neighbour.
            const spot = this.barDrawn.get(pilot.id);
            const cx = spot ? spot.x + (BAR_W + 4) / 2 : x;
            const top = spot ? spot.y : this.barTop(pilot);
            this.pilotChevron.setPosition(Math.round(cx), Math.round(top - 2 - (this.opts.reducedMotion ? 0 : Math.round(pulse * 2))));
        }
        this.reticles.forEach((reticle, i) => {
            const mark = this.marks[i];
            const label = this.markNumbers[i];
            const f = mark ? this.fighters.get(mark.id) : undefined;
            if (!mark || !f || !f.alive || !f.sprite) {
                reticle.setVisible(false);
                label?.setVisible(false);
                return;
            }
            const selected = mark.id === this.selectedMark;
            const x = Math.round(f.sprite.x);
            const y = Math.round(f.sprite.y - 4);
            reticle
                .setVisible(true)
                .setTint(selected ? HOVER_WHITE : MARK_TINT[mark.kind])
                .setAlpha(selected ? 1 : 0.9)
                .setScale(selected ? 1.2 + (pulse - 0.75) * 0.4 : 1)
                .setDepth(FIGHTER_DEPTH + (selected ? 54.5 : 54))
                .setPosition(x, y);
            if (label && mark.n !== undefined) {
                // The number sits on the reticle's top edge: above the body,
                // under the bar's band, the HUD card's own number.
                label
                    .setText(String(mark.n))
                    .setVisible(true)
                    .setColor(selected ? '#ffffff' : '#d8e6f5')
                    .setAlpha(selected ? 1 : 0.85)
                    .setPosition(x - 9, y - 7);
            } else label?.setVisible(false);
        });
        this.drawAim(pilot);
    }

    /**
     * An orb's square (doc 64 §4.3 S4): `radius` tiles round `tile` (pit
     * tiles), outlined on the sand with a faint wash, clipped to the pit; or
     * none. Drawn at once, under every fighter.
     */
    setSquare(tile: { x: number; y: number } | null, radius = 0): void {
        const g = this.orbSquare;
        if (!tile) {
            if (g.visible) g.clear().setVisible(false);
            return;
        }
        const tl = this.world(tile.x - radius, tile.y - radius);
        const x = Math.round(tl.x - TILE / 2);
        const y = Math.round(tl.y - TILE / 2);
        const w = (radius * 2 + 1) * TILE;
        g.clear().setVisible(true);
        g.fillStyle(ORB_SQUARE, 0.16);
        g.fillRect(x, y, w, w);
        g.fillStyle(ORB_SQUARE, 1);
        g.fillRect(x, y, w, 1);
        g.fillRect(x, y + w - 1, w, 1);
        g.fillRect(x, y + 1, 1, w - 2);
        g.fillRect(x + w - 1, y + 1, 1, w - 2);
    }

    /** One tile outline in front of the pilot, the way the order would face. */
    private drawAim(pilot: Fighter | undefined): void {
        const g = this.aimTile;
        if (!this.aim || this.over || !pilot?.alive || !pilot.sprite) {
            if (g.visible) g.clear().setVisible(false);
            return;
        }
        const d = DIRECTION_OFFSETS[this.aim];
        const cx = this.world(pilot.tx + d.x, pilot.ty + d.y);
        const x = Math.round(cx.x - TILE / 2);
        const y = Math.round(cx.y - TILE / 2);
        g.clear().setVisible(true);
        g.fillStyle(PILOT_GOLD, 0.18);
        g.fillRect(x, y, TILE, TILE);
        g.fillStyle(PILOT_GOLD, 1);
        g.fillRect(x, y, TILE, 1);
        g.fillRect(x, y + TILE - 1, TILE, 1);
        g.fillRect(x, y + 1, 1, TILE - 2);
        g.fillRect(x + TILE - 1, y + 1, 1, TILE - 2);
    }

    // ─── Per frame ─────────────────────────────────────────────────────────

    /** Called from the scene's update: frame accounting, the HP bars, the marks. */
    update(time: number, delta: number): void {
        if (this.destroyed) return;
        // A paused frame draws nothing new: it says nothing about the budget.
        if (this.fighters.size > 0 && !this.gate.paused) {
            this.frameTimes.push(delta);
            if (this.frameTimes.length > 20_000) this.frameTimes.shift();
            const before = this.monitor.tier;
            const after = this.monitor.push(delta, time);
            if (after !== before) {
                this.budget = tierBudget(after);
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
        if (this.pilotId || this.marks.length > 0 || this.aim) this.drawMarks(delta);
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
        const y = f.sprite?.y ?? f.ring.y - CIRCLE_DROP_PX;
        return Math.round(y - f.headRise) - BAR_H;
    }

    private drawBars(): void {
        this.barsDirty = false;
        const g = this.bars;
        g.clear();
        if (this.over) return;
        // A bar shows only once its fighter is hurt (owner 2026-10-27): it
        // appears on the first hit that lands and stays while HP is below
        // max, so a full bar never crowds the line-up.
        const bodies = new Map<string, BarBox>();
        const requests: BarRequest[] = [];
        for (const f of this.fighters.values()) {
            if (!f.alive || !f.sprite?.visible) continue;
            const body = this.bodyBox(f);
            bodies.set(f.id, body);
            if (f.hp >= f.maxHp) continue;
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

    /**
     * World-px box around every standing fighter (null: none), for the action
     * camera. It reads each body at rest, never the pose of the moment: a
     * strike's Attack sheet or a Hurt sheet taller than Idle raised the top
     * for the length of the blow, and the camera chased it there and back
     * on every hit (owner 2026-10-29: "the screen shakes and it's jarring").
     */
    aliveBounds(): { x0: number; y0: number; x1: number; y1: number } | null {
        let box: { x0: number; y0: number; x1: number; y1: number } | null = null;
        for (const f of this.fighters.values()) {
            if (!f.alive) continue;
            const x = f.sprite?.x ?? f.ring.x;
            const y = f.sprite?.y ?? f.ring.y - CIRCLE_DROP_PX;
            // The head and its bar at rest count: a tall fighter's bar stays in frame.
            const top = Math.round(y - (f.restRise || f.headRise)) - BAR_H;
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

    /**
     * One fighter as the screen shows it (the hop-in's claim and target
     * lists, the 3D view's bars). `bar`: whether its HP bar is up now, by
     * `drawBars`' own rule (hurt, standing, on screen, the bout not over).
     */
    fighterView(id: string): { id: string; side: ColosseumSide; species: string; hp: number; maxHp: number; alive: boolean; bar: boolean } | null {
        const f = this.fighters.get(id);
        if (!f) return null;
        const bar = !this.over && f.alive && !!f.sprite?.visible && f.hp < f.maxHp;
        return { id: f.id, side: f.side, species: f.species, hp: f.hp, maxHp: f.maxHp, alive: f.alive, bar };
    }

    /** The tile the pilot's aim outlines (`drawAim`), in arena tiles, or null while none is. */
    aimTileAt(): { x: number; y: number } | null {
        const pilot = this.pilotId ? this.fighters.get(this.pilotId) : undefined;
        if (!this.aim || this.over || !pilot?.alive || !pilot.sprite) return null;
        const d = DIRECTION_OFFSETS[this.aim];
        return { x: pilot.tx + d.x + this.opts.offset.x, y: pilot.ty + d.y + this.opts.offset.y };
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
            numbersShown: this.numbersShown,
        };
    }

    resetFrameStats(): void {
        this.frameTimes = [];
        this.vfxPeak = 0;
        this.numbersPeak = 0;
        this.numbersShown = 0;
    }

    private clearFighters(): void {
        for (const f of this.fighters.values()) {
            f.sprite?.destroy();
            f.shadow?.destroy();
            f.ring.destroy();
            f.glow.destroy();
        }
        this.fighters.clear();
        this.falling.clear();
        for (const rig of this.badges.values()) rig.destroy();
        this.badges.clear();
        this.bars.clear();
        this.stopRequested = false;
        this.pilotId = null;
        this.marks = [];
        this.selectedMark = null;
        for (const r of this.reticles) r.setVisible(false);
        for (const n of this.markNumbers) n.setVisible(false);
        this.orbSquare.clear().setVisible(false);
        this.setAim(null);
        this.pilotRing.setVisible(false);
        this.pilotChevron.setVisible(false);
    }

    destroy(): void {
        this.destroyed = true;
        this.gate.open();
        this.clearFighters();
        this.bars.destroy();
        for (const l of this.pool) {
            l.tween?.stop();
            l.text.destroy();
        }
        this.pool.length = 0;
        for (const r of this.reticles) r.destroy();
        this.reticles.length = 0;
        for (const n of this.markNumbers) n.destroy();
        this.markNumbers.length = 0;
        this.aimTile.destroy();
        this.orbSquare.destroy();
        this.pilotRing.destroy();
        this.pilotChevron.destroy();
    }
}

/** Direction from one tile to another (the walk-out's facing). */
export { dirTowards };
