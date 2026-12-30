import type { MegaLookBody } from '../mega-look';
import type { JointBody } from '../../../../shared/lib/sprites/body-joints';
import type { Scene } from 'phaser';
import { tileToWorld } from '../../../../shared/config/dungeon-grid/dungeon.config';
import { deltaToDir } from '../../../../shared/lib/grid/grid-util';
import {
    followerWalkPlan,
    gridWalkSpeedPxPerSec,
    maxCatchUpStepPx,
    MOVE_TWEEN_GRACE_MS,
    WALK_LANDING_SLACK_MS,
} from '../grid-walk';
import type { IDungeonAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { Direction8 } from '../../../../shared/types/grid';
import { EnemyAI } from './enemy-ai';
import { getPMDMove } from '../../../../shared/lib/pokemon-data';
import type { DungeonEntity, EntityAction, EntityStats, EntityStatus, ShownStatStages, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';
import { heldAim } from './held-aim';
import { hasStatus, showsSleepPose } from './status-engine';
import { StatusBadgeRig } from '../badges/status-badge-rig';
import { SpeciesNameplate, nameplateIfPlaceholder, nameplateOver } from '../badges/species-nameplate';
import { hitBlinksAt, playHitBlink } from '../hit-flash';
import { playOneShot } from '../../../../shared/lib/cutscene-stage/one-shot';
import { littleDance } from '../../../../shared/lib/cutscene-stage/little-dance';
import { prepareFaintSpin, startFaintSpin } from '../../../../shared/lib/pokemon-sprite/faint-spin';
import {
    playMonsterHouseDropIn,
    type MonsterHouseDropOptions,
} from '../monster-house-drop';

const ATTACK_TIMEOUT_MS = 400;
const ATTACK_TIMEOUT_FAST_MS = 150;
/** The fade and shrink of a faint, and all of a faint the turn waits for. */
const FAINT_DURATION_MS = 250;

export class EnemyEntity implements DungeonEntity {
    readonly isPlayer = false;
    /**
     * Recruited allies are EnemyEntity instances flipped to the player's side.
     * The flip also paints the body's shadow in the team's color
     * (`entity-shadow.config.ts`), and `swapVisual` carries it to a new body.
     */
    get isAlly(): boolean {
        return this.ally;
    }
    set isAlly(ally: boolean) {
        this.ally = ally;
        // Undefined only on a body built without its constructor (a spec's
        // `Object.create`), which has no shadow to paint.
        const driver = this.animationDriver as IDungeonAnimationDriver | undefined;
        driver?.setShadowTone?.(ally ? 'team' : 'plain');
    }
    private ally = false;
    direction: Direction8 = 'down';
    stats: EntityStats;
    moves: string[];
    statuses?: EntityStatus[];
    heldItem?: string | null;
    /** An ALLY's held item is stuck (doc 30 §1.4); wilds never set it. */
    heldItemSticky?: boolean;
    /** Boss-floor entities: boss damage scalar + status caps (docs 01/03/07). */
    isBoss = false;
    /** Weekly raid boss: steeper damage scalar, a low-HP enrage phase, and a Haze reset of a stacked foe. */
    isRaidBoss = false;
    /** A boss Perish Song reaches (`DungeonEntity.hearsPerishSong`); bosses resist it otherwise. */
    hearsPerishSong = false;
    /** A boss whose row names its attacks (`DungeonEntity.ignoresPowerCap`): the power cap does not bind them. */
    ignoresPowerCap = false;
    /** A boss body's own damage factor (`DungeonEntity.bossDamageScale`). */
    bossDamageScale = 1;
    /** Ids it never attacks (`DungeonEntity.spares`): a story crew member's tell. */
    spares?: ReadonlySet<string>;
    isShiny = false;
    isRosterMember?: boolean;
    /** A party ally's arrived form, look and spots (`DungeonEntity.looks`); wilds never set it. */
    looks?: DungeonEntity['looks'];
    /** A wild Spinda's spot seed (`DungeonEntity.spotSeed`). */
    spotSeed?: number;
    /**
     * The floor's coat draw that made this wild shiny (`ShinyRoll.drawn`),
     * on a salted floor only. A park records it once the shiny is knocked
     * out (`PmdRunState.coatsTaken`), so a resume brings it back plain.
     */
    coatDraw?: number;
    /** A party ally's nickname (`DungeonEntity.nickname`); wilds never set it. */
    nickname?: string;
    /** A roster partner's team move ranks (`DungeonEntity.moveRanks`, doc 87); wilds never set it. */
    moveRanks?: Readonly<Record<string, number>>;
    /** Kecleon behind his counter: solid, targetable, takes no turn (doc 30 §1.3). */
    isPassive = false;
    /** His own ring tile, to walk back to after a swap (`DungeonEntity.shopPost`). */
    shopPost?: GridPosition;
    /** A guard with nobody in sight waits instead of wandering (`DungeonEntity.holdsPost`). */
    holdsPost = false;
    /**
     * Mega forme suffix, set only on a party ally. Only the leader Mega
     * Evolves, but the Mega stays on its member for the expedition (owner,
     * 2026-12-20): a member that Mega Evolved while it led is still Mega as
     * an ally (`carriedMega`), until its stone comes off
     * (`endMegaIfStoneGone`). A foe is never Mega.
     */
    megaForme?: string;
    /** The forme a move switched a party ally into (`DungeonEntity.formeSpecies`); never set on a foe. */
    formeSpecies?: string;

    /** AI memory: last known player position */
    lastKnownPlayerPos?: GridPosition;
    /** AI memory: turns since player was last seen (loses track after 4) */
    turnsSinceLastSeen = 0;

    private sprite!: Phaser.GameObjects.Sprite;
    private shadow!: Phaser.GameObjects.Sprite;
    /** Takes back a settle `returnToIdle` left waiting on the walk cycle. */
    private pendingIdleListener?: () => void;
    /** Status badges, stat arrows and aggro markers (doc 30 §3.1, A2). */
    private badges?: StatusBadgeRig;
    /** The species' name over a placeholder body (`showNameplate`). */
    private nameplate: SpeciesNameplate | null = null;
    /** What the badge row's stage arrows read instead of `stats`; see `showStatStages`. */
    private shownStages: ShownStatStages | null = null;
    /** True while the confusion marker for THIS bout of confusion is spent. */
    private markedConfused = false;
    /** Mid Monster-House fall — see `playSpawnDropIn` / `finishDropIn`. */
    private droppingIn = false;
    /**
     * Spinning, then fading, after its faint (`playFaint`). The turn goes on
     * meanwhile and takes the entity off the board, so `destroy` leaves the
     * two sprites to the fall, which frees them when it ends.
     */
    private falling = false;
    /** `destroy` came while the body was still `falling`. */
    private leftWhileFalling = false;
    /** The body has left the board for good (`destroy`). */
    private destroyed = false;

    constructor(
        public readonly id: string,
        public readonly speciesName: string,
        public readonly pokemonId: string,
        public position: GridPosition,
        private readonly scene: Scene,
        private animationDriver: IDungeonAnimationDriver,
        stats: EntityStats,
        moves: string[],
    ) {
        this.stats = stats;
        this.moves = moves;

        const worldX = tileToWorld(position.x);
        const worldY = tileToWorld(position.y);
        const sprites = this.animationDriver.initSprites(worldX, worldY);
        this.sprite = sprites.sprite;
        this.shadow = sprites.shadow;
        this.animationDriver.ensureAnimations();
        this.animationDriver.setIdle(this.direction);
    }

    async waitForAction(engine: TurnEngineContext, movementOnly = false): Promise<EntityAction> {
        // An ambusher that gets a turn is on the ground by definition.
        this.finishDropIn();
        const hadTarget = !!this.lastKnownPlayerPos;
        const action = EnemyAI.decide(this, engine, movementOnly);
        this.showAggroMarker(hadTarget);
        return action;
    }

    /**
     * Aggro markers (doc 30 §3.1), read off the memory the AI keeps for its
     * own pathing — this decides nothing and changes nothing. `decide()` has
     * just refreshed `lastKnownPlayerPos`, so the edges are:
     *
     *  - it had no target and now has one → it noticed you ("!")
     *  - it had one and the memory ran out → it lost you ("?")
     *
     * Confusion outranks both: an entity about to stagger somewhere it did
     * not choose is not tracking anything. Marked once per bout rather than
     * once per turn, so four confused turns are one "?" spin, not four.
     */
    private showAggroMarker(hadTarget: boolean): void {
        if (hasStatus(this, 'confusion')) {
            if (!this.markedConfused) {
                this.markedConfused = true;
                this.rig()?.showMarker('confused');
            }
            return;
        }
        this.markedConfused = false;
        const hasTarget = !!this.lastKnownPlayerPos;
        if (hasTarget && !hadTarget) this.rig()?.showMarker('notice');
        else if (!hasTarget && hadTarget) this.rig()?.showMarker('lost');
    }

    async executeAction(action: EntityAction, engine: TurnEngineContext): Promise<void> {
        // Whatever this turn is, it starts from the tile, not from where a
        // coast drew the sprite (`coastBehindLeader`). A walk the coast
        // foresaw re-enters at the same point through its head start.
        this.endCoast(true);
        // This turn's own animation decides the pose now, not a settle left
        // over from the last round (`returnToIdle`).
        this.clearPendingIdle();
        switch (action.type) {
            case 'move':
                await this.executeMove(action, engine);
                break;
            case 'attack':
            case 'breakWall':
                // Breaking a wall plays the regular attack's swing at it.
                await this.executeAttack(action, engine);
                break;
            case 'wait':
                // Stop walking if we were walking last turn
                this.animationDriver.setIdle(this.direction);
                break;
        }
    }

    /**
     * Instant teleport — MP drift resync (doc 10 §4) and warp replication:
     * grid position and sprite must land together (warpTo pattern).
     */
    warpTo(pos: GridPosition, direction?: Direction8): void {
        this.position = { x: pos.x, y: pos.y };
        this.direction = heldAim(this) ?? direction ?? this.direction;
        const worldX = tileToWorld(pos.x);
        const worldY = tileToWorld(pos.y);
        this.cancelWalk?.();
        this.endCoast(false);
        this.scene.tweens.killTweensOf(this.sprite);
        this.scene.tweens.killTweensOf(this.shadow);
        this.sprite.setPosition(worldX, worldY);
        this.shadow.setPosition(worldX, worldY);
        this.animationDriver.setIdle(this.direction);
    }

    private async executeMove(action: EntityAction, engine: TurnEngineContext): Promise<void> {
        if (!action.targetPosition || !action.direction) return;

        // Carried in the middle of a charge (the leader's place-swap): it is
        // walked to the tile still facing the way it is aimed.
        this.direction = heldAim(this) ?? action.direction;

        const targetWorldX = tileToWorld(action.targetPosition.x);
        const targetWorldY = tileToWorld(action.targetPosition.y);

        const isVisible = this.isCameraVisible(targetWorldX, targetWorldY);

        if (!isVisible) {
            // Off-screen: teleport instantly
            this.sprite.setPosition(targetWorldX, targetWorldY);
            this.shadow.setPosition(targetWorldX, targetWorldY);
            this.animationDriver.setIdle(this.direction);
            return;
        }

        const fast = engine.isRunning?.() ?? false;
        // How long the walk lasts is `followerWalkPlan`'s answer (grid-walk.ts
        // has the history): the leader's whole step while he is stepping, this
        // sprite's own distance at the shared pace when he is not. Two things
        // it must never go back to, each of which shipped once:
        //
        // - A flat duration. A fixed 200ms against the leader's
        //   distance-proportional step made followers arrive early and freeze.
        // - `stepDurationMs()`, what the leader has LEFT of his step. A
        //   follower deciding 30% in crossed a tile in 70% of a step, at a
        //   multiple of his pace that changed every round — shake, and blur
        //   under `pixelArt: true` (owner report 2026-09-20).
        const stepPx = Math.hypot(targetWorldX - this.sprite.x, targetWorldY - this.sprite.y);

        // Drifted further than a slide can honestly cover: resync instead.
        //
        // Duration is bounded by a diagonal because the round will not wait,
        // so past a point closing the gap means a speed that is no longer
        // walking — a 5-tile drift would cross 120px in 354ms, 3.5x the
        // leader, the varying-speed artifact this method was rewritten to
        // remove, just on the recovery path. `maxCatchUpStepPx` is where that
        // point is and why; the snap is the same resync `warpTo` does, and a
        // position that arrived discontinuously is honestly rendered as one.
        // No real step is anywhere near the bound, so normal walking never
        // takes this branch.
        if (stepPx > maxCatchUpStepPx()) {
            this.sprite.setPosition(targetWorldX, targetWorldY);
            this.shadow.setPosition(targetWorldX, targetWorldY);
            this.animationDriver.setIdle(this.direction);
            return;
        }

        // With the leader stepping, this walk is his step — entered where he
        // has got to and lasting as long as his does — so the two land in one
        // frame and the round ends when he lands (`followerWalkPlan`).
        const { durationMs, headStartMs } = followerWalkPlan(stepPx, fast, engine.leaderStep?.() ?? null);

        // `fast` also drives the leg cadence (timeScale 2.5), exactly as the
        // leader's own startWalkAnimation does — a running follower used to
        // slide across the tile at a walking animation rate.
        this.animationDriver.playWalk(this.direction, fast);

        // Don't setIdle when it lands — the walk animation continues between
        // tiles for smooth multi-tile movement. Idle is set when the enemy
        // attacks, waits, or is destroyed.
        const vacated = engine.leaderVacatedTile?.();
        const trailed = !!vacated && vacated.x === action.targetPosition.x && vacated.y === action.targetPosition.y;
        const coast = trailed ? this.coastBehindLeader(action.targetPosition, engine) : null;
        await this.runWalk(targetWorldX, targetWorldY, durationMs, headStartMs, () => {
            if (coast) coast.landed = true;
        });
        // A walk that was cut short never reached the tile the coast starts from.
        if (coast && !coast.landed && this.coast === coast) this.endCoast(false);
    }

    /** The coast in progress: the tile it starts from, how far along it is, and how to stop watching. */
    private coast: {
        originX: number;
        originY: number;
        landed: boolean;
        frames: number;
        drawn: boolean;
        stop: () => void;
    } | null = null;

    /**
     * Draw a trailing partner with the leader across a landing: the two
     * frames a chained step needs that the round cannot give it in time.
     *
     * A held direction is one motion for the leader. His landing frame is
     * drawn past the tile by whatever the frame had left
     * (`DungeonPlayer.drawOvershoot`), and his next step walks its first frame
     * in the update that read the input. The partner's next step is decided
     * by the round that input starts, and the round is asynchronous: it
     * reaches `executeMove` after that frame has been drawn. Left alone, the
     * partner stood on its tile for both frames while the leader moved on,
     * and the head start put it right a frame later: a hitch on every tile it
     * arrived on (owner report 2026-11-30, measured from the rendered frames:
     * 1 frame in 15 behind by 1.6px, every species).
     *
     * A partner that has just trailed the leader will trail him again unless
     * something has changed, and the tile it would step onto is the one he
     * has just landed on. So:
     *
     * - on the landing frame, when the leader drew an overshoot, the partner
     *   is drawn the same travel toward that tile;
     * - on the next frame, when the leader is stepping off that tile, it is
     *   drawn where the walk's head start is about to enter it
     *   (`followerWalkPlan`, the same arithmetic).
     *
     * `executeAction` then puts it back on its tile and the real walk starts
     * from there: the same point when the guess was right, and a frame or two
     * of at most 1.6px to undo when the AI chose something else. A coast
     * nothing claimed is undone on the third frame, or as soon as the leader
     * turns out not to be stepping.
     *
     * Solo floors only: on a co-op floor `leaderOvershoot()` is null and
     * partners move on the shared world round.
     */
    private coastBehindLeader(tile: GridPosition, engine: TurnEngineContext): NonNullable<EnemyEntity['coast']> | null {
        this.endCoast(true);
        const events = this.scene.events;
        if (!events?.on) return null;
        const originX = tileToWorld(tile.x);
        const originY = tileToWorld(tile.y);
        /** A hazard on `to` (`hasTrapHazardAt`: never a Wonder Tile), or any trap for a context without it. */
        const hazardAt = (to: GridPosition): boolean =>
            engine.hasTrapHazardAt ? engine.hasTrapHazardAt(to) : !!engine.hasTrapAt?.(to);
        /**
         * Draw the sprite `px` of the way from its tile toward `to`, when `to`
         * is a tile it could trail onto: never a hazard, but a Wonder Tile is
         * none.
         */
        const drawToward = (to: { x: number; y: number }, px: (stepPx: number, fast: boolean) => number): boolean => {
            const dx = to.x - tile.x;
            const dy = to.y - tile.y;
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== 1 || hazardAt(to)) return false;
            const fast = engine.isRunning?.() ?? false;
            const targetX = tileToWorld(to.x);
            const targetY = tileToWorld(to.y);
            const stepPx = Math.hypot(targetX - originX, targetY - originY);
            const k = Math.min(1, px(stepPx, fast) / stepPx);
            const x = originX + (targetX - originX) * k;
            const y = originY + (targetY - originY) * k;
            this.sprite.setPosition(x, y);
            this.shadow.setPosition(x, y);
            this.animationDriver.playWalk(deltaToDir(dx, dy), fast);
            coast.drawn = true;
            return true;
        };
        // `postupdate`: after the scene's own update, where the leader lands,
        // reads his input and walks the first frame of his step.
        const onPostUpdate = () => {
            if (this.coast !== coast) return void coast.stop();
            if (!coast.landed) return;
            if (!this.sprite?.scene || !this.shadow?.scene) return void this.endCoast(false);
            coast.frames++;
            if (coast.frames === 1) {
                // The landing frame.
                const lead = engine.leaderOvershoot?.() ?? null;
                if (lead) drawToward(lead.tile, (_stepPx, fast) => (gridWalkSpeedPxPerSec(fast) * lead.carryMs) / 1000);
                return;
            }
            // Only the frame straight after the landing is a continuation.
            const step = coast.frames === 2 ? (engine.leaderStep?.() ?? null) : null;
            const to = step?.from;
            if (!step || !to || step.totalMs <= 0) return void this.endCoast(true);
            const entered = drawToward(to, (stepPx, fast) => {
                const { durationMs, headStartMs } = followerWalkPlan(stepPx, fast, step);
                return (stepPx * headStartMs) / durationMs;
            });
            if (!entered) this.endCoast(true);
        };
        const coast: NonNullable<EnemyEntity['coast']> = {
            originX,
            originY,
            landed: false,
            frames: 0,
            drawn: false,
            stop: () => events.off?.('postupdate', onPostUpdate),
        };
        this.coast = coast;
        events.on('postupdate', onPostUpdate);
        return coast;
    }

    /** Stop coasting, and with `settle` put the sprite back on the tile it coasted from. */
    private endCoast(settle: boolean): void {
        const coast = this.coast;
        if (!coast) return;
        this.coast = null;
        coast.stop();
        if (settle && coast.drawn && this.sprite?.scene && this.shadow?.scene) {
            this.sprite.setPosition(coast.originX, coast.originY);
            this.shadow.setPosition(coast.originX, coast.originY);
        }
    }

    /** Stops the walk in flight, if any, without moving the sprite. */
    private cancelWalk: (() => void) | null = null;

    /**
     * Slide the sprite to a world position over `durationMs`, starting
     * `headStartMs` into it, and resolve when it lands.
     *
     * Integrated from the scene's own `update` delta — the clock
     * `DungeonPlayer.updateMovement` walks the leader on — and NOT a Phaser
     * tween. The TweenManager keeps a separate clock (`Date.now()`, gated to
     * a fixed 60Hz gap) and starts a tween the frame after it is added, so a
     * tweened follower landed a frame or two after a leader who had covered
     * the same distance at the same pace, and the round waited for it: the
     * pause on every tile (grid-walk.ts, 2026-11-30). One clock, one frame.
     */
    private runWalk(
        targetX: number,
        targetY: number,
        durationMs: number,
        headStartMs: number,
        onLanded?: () => void,
    ): Promise<void> {
        this.cancelWalk?.();
        const fromX = this.sprite.x;
        const fromY = this.sprite.y;
        let elapsedMs = headStartMs;
        const place = () => {
            const k = Math.min(1, elapsedMs / durationMs);
            const x = fromX + (targetX - fromX) * k;
            const y = fromY + (targetY - fromY) * k;
            this.sprite.setPosition(x, y);
            this.shadow.setPosition(x, y);
        };
        return new Promise<void>(resolve => {
            let settled = false;
            const stop = () => {
                if (settled) return false;
                settled = true;
                this.scene.events?.off('update', onUpdate);
                safety?.remove?.();
                if (this.cancelWalk === cancel) this.cancelWalk = null;
                resolve();
                return true;
            };
            const land = () => {
                if (!stop() || !this.sprite?.scene) return;
                this.sprite.setPosition(targetX, targetY);
                this.shadow.setPosition(targetX, targetY);
                onLanded?.();
            };
            const cancel = () => void stop();
            const onUpdate = (_time: number, delta: number) => {
                if (!this.sprite?.scene || !this.shadow?.scene) return void stop();
                elapsedMs += delta;
                if (elapsedMs + WALK_LANDING_SLACK_MS >= durationMs) land();
                else place();
            };
            if (headStartMs > 0) place();
            this.cancelWalk = cancel;
            this.scene.events.on('update', onUpdate);
            // Safety net, mirroring executeAttack's. A walk whose scene stops
            // updating (paused, torn down mid-step) never lands, and the
            // movement batch would then wait out its ENTIRE 2s awaitAnimation
            // bound — measured in the wild as a 5.4s ally walk when this was
            // a tween. Capping it here turns the worst case into a dropped
            // animation frame instead of a visible input freeze.
            const safety = this.scene.time.delayedCall(durationMs - headStartMs + MOVE_TWEEN_GRACE_MS, land);
        });
    }

    private async executeAttack(action: EntityAction, engine: TurnEngineContext): Promise<void> {
        if (action.direction) {
            this.direction = action.direction;
        }

        if (!this.isCameraVisible(this.sprite.x, this.sprite.y)) {
            // Off-screen: skip animation entirely
            this.animationDriver.setIdle(this.direction);
            return;
        }

        const fast = engine.isRunning?.() ?? false;
        // Late in a long partner phase the swing plays faster
        // (`partner-pace.ts`), never cut shorter than a running party's.
        const pace = action.pace ?? 1;
        const timeout = fast ? ATTACK_TIMEOUT_FAST_MS : Math.max(ATTACK_TIMEOUT_FAST_MS, ATTACK_TIMEOUT_MS / pace);

        // Resolve best animation for this move
        if (this.animationDriver.resolveAttackAnim && action.moveName) {
            let animType: string | undefined;
            try {
                animType = getPMDMove(action.moveName).animationType;
            } catch {
                /* fallback */
            }
            const animName = this.animationDriver.resolveAttackAnim(
                animType,
                action.moveName,
                this.direction,
            );
            this.animationDriver.playNamed(animName, this.direction);
        } else {
            this.animationDriver.playAttack(this.direction);
        }
        // Every play sets its own rate, so this lasts for the swing alone.
        const playAt = (rate: number) => {
            for (const part of [this.sprite, this.shadow]) if (part?.anims) part.anims.timeScale = rate;
        };
        if (pace !== 1) playAt(pace);

        await new Promise<void>(resolve => {
            let resolved = false;
            const finish = () => {
                if (resolved) return;
                resolved = true;
                this.sprite.off('animationcomplete', handler);
                // A swing drawn with the Idle sheet is left playing by `setIdle`.
                if (pace !== 1) playAt(1);
                this.animationDriver.setIdle(this.direction);
                resolve();
            };
            const handler = () => finish();
            this.sprite.on('animationcomplete', handler);

            // Safety timeout in case animation is missing
            this.scene.time.delayedCall(timeout, finish);
        });
    }

    getAttackHitDelayMs(): number {
        return this.animationDriver.getAttackHitDelayMs?.() ?? 0;
    }

    /**
     * Cutscene: tween-walk straight to a grid tile, bypassing AI/turn
     * logic. Caller resyncs the entity grid afterwards (position index).
     */
    async cinematicWalkTo(target: GridPosition, speedPxPerSec = 96): Promise<void> {
        if (!this.sprite?.scene) return;
        const worldX = tileToWorld(target.x);
        const worldY = tileToWorld(target.y);
        const dx = Math.sign(target.x - this.position.x);
        const dy = Math.sign(target.y - this.position.y);
        if (dx !== 0 || dy !== 0) {
            this.direction = deltaToDir(dx, dy);
        }
        this.clearPendingIdle();
        this.animationDriver.playWalk(this.direction);
        const dist = Math.hypot(worldX - this.sprite.x, worldY - this.sprite.y);
        await new Promise<void>(resolve => {
            this.scene.tweens.add({
                targets: [this.sprite, this.shadow],
                x: worldX,
                y: worldY,
                duration: Math.max(1, (dist / speedPxPerSec) * 1000),
                ease: 'Linear',
                onComplete: () => resolve(),
            });
        });
        this.position = { ...target };
        this.animationDriver.setIdle(this.direction);
    }

    /**
     * Cutscene: the body as a scene points at it (an emote over its head, a
     * pan onto it), read live; null once it is gone.
     */
    /** The body's own sprite while it is drawn, for what is glued over its head. */
    drawnSprite(): Phaser.GameObjects.Sprite | null {
        return this.sprite?.scene ? this.sprite : null;
    }

    cinematicTarget(): { readonly x: number; readonly y: number; readonly displayHeight: number } | null {
        return this.sprite?.scene ? this.sprite : null;
    }

    /**
     * The Mega this body wears with no art of its own (its sprite draws the
     * base species), else undefined: what the Mega glow keys on
     * (`mega-look.ts`). Only a party ally is ever Mega.
     */
    megaWithoutArt(): string | undefined {
        return this.megaForme ? this.animationDriver.megaWithoutArt?.() : undefined;
    }

    /** The live sprite the Mega glow sits on, or null once it is gone. */
    megaLookBody(): MegaLookBody | null {
        return this.sprite?.scene ? this.sprite : null;
    }

    /**
     * Cutscene: the body's sprite and its joint dots, for an effect bound to
     * its hands or neck (Pecharunt's chains, `keeper-chains.ts`); null once
     * it is gone.
     */
    cinematicJoints(): JointBody | null {
        if (!this.sprite?.scene) return null;
        const driver = this.animationDriver;
        return { sprite: this.sprite, offsets: (animation, texture) => driver.frameOffsets?.(animation, texture) };
    }

    /** Cutscene: face a direction without moving. */
    cinematicFace(direction: Direction8): void {
        if (!this.sprite?.scene) return;
        this.direction = direction;
        this.animationDriver.setIdle(direction);
    }

    /** Cutscene: one animation once, then at rest (`playOneShot`). Not a turn action. */
    async cinematicPlayOnce(name: string, fallback: string | undefined, maxMs: number): Promise<void> {
        if (!this.sprite?.scene) return;
        await playOneShot(
            this.animationDriver,
            { name, fallback, direction: this.direction, maxMs },
            ms => new Promise(resolve => this.scene.time.delayedCall(ms, resolve)),
            () => !!this.sprite?.scene,
        );
    }

    /** Cutscene: the little dance where it stands (`little-dance.ts`), then at rest. Not a turn action. */
    async cinematicDance(reducedMotion: boolean): Promise<void> {
        if (!this.sprite?.scene) return;
        await littleDance(this.animationDriver, {
            facing: this.direction,
            reducedMotion,
            wait: ms => new Promise(resolve => this.scene.time.delayedCall(ms, resolve)),
            alive: () => !!this.sprite?.scene,
        });
    }

    /** Cutscene: fetch a scene's one-shots ahead of their first play; manifest names only. */
    preloadAnimations(names: readonly string[]): Promise<void> {
        return this.animationDriver.preloadAnimations?.(names) ?? Promise.resolve();
    }

    /**
     * Settle into the idle pose at the end of a round (foes and partners
     * alike, `TurnEngine.settleIdle`).
     *
     * A body still walking finishes its walk cycle first, so it never snaps
     * mid-stride. The walk loops (`repeat: -1`), so the cycle's end is its
     * `animationrepeat`: Phaser never sends `animationcomplete` for a loop,
     * and waiting on that one left every body that had walked in its walk
     * until it next acted (Discord report 2026-12-19: a partner that took
     * one step kept walking on the spot until the player acted again).
     *
     * At each cycle's end it idles only when nothing is moving any more:
     * not while its own slide is in flight, and not while `holdWhile` says
     * the party walks on (the leader in a step). A held direction keeps the
     * cycle going, and the next round's `executeAction` takes the pending
     * idle away, so a partner trailing the leader never flickers to idle
     * between tiles.
     */
    returnToIdle(holdWhile?: () => boolean): void {
        // The entity can be destroyed mid-phase (faint cascade rebuild) —
        // a destroyed sprite has no anims component
        if (!this.sprite?.anims) return;
        this.clearPendingIdle();
        if (!this.isWalking()) {
            this.animationDriver.setIdle(this.direction);
            return;
        }
        const sprite = this.sprite;
        const settle = () => {
            // Something else took over the sprite (a hurt flash, a swing):
            // whoever started it settles it.
            if (!this.isWalking()) return this.clearPendingIdle();
            if (this.cancelWalk || holdWhile?.()) return;
            this.clearPendingIdle();
            this.animationDriver.setIdle(this.direction);
        };
        // The cycle wraps in the sprite's own update, before the scene's,
        // where the leader starts the step that follows his landing. So the
        // question is asked at `postupdate` of the frame it wrapped in, when
        // that frame's steps have all begun.
        const events = this.scene.events;
        if (!events?.on) {
            sprite.on('animationrepeat', settle);
            this.pendingIdleListener = () => sprite.off('animationrepeat', settle);
            return;
        }
        let wrapped = false;
        const onRepeat = () => {
            wrapped = true;
        };
        const onPostUpdate = () => {
            if (!wrapped) return;
            wrapped = false;
            settle();
        };
        sprite.on('animationrepeat', onRepeat);
        events.on('postupdate', onPostUpdate);
        this.pendingIdleListener = () => {
            sprite.off('animationrepeat', onRepeat);
            events.off?.('postupdate', onPostUpdate);
        };
    }

    /** The walk loop is what the sprite is playing. */
    private isWalking(): boolean {
        const anims = this.sprite?.anims;
        return !!anims?.isPlaying && !!anims.currentAnim?.key.includes('_Walk_');
    }

    private clearPendingIdle(): void {
        const stop = this.pendingIdleListener;
        this.pendingIdleListener = undefined;
        stop?.();
    }

    async playDamageFlash(pace = 1): Promise<void> {
        // An area move's later flash can come due for a body that has left
        // (a guarded client whose attacker the same move felled).
        if (this.destroyed) return;
        if (!this.isCameraVisible(this.sprite.x, this.sprite.y)) return;
        if (!this.keepsOwnDefeat()) prepareFaintSpin(this.animationDriver);

        // Play Hurt animation if available
        if (this.animationDriver.hasAnimation?.('Hurt', this.direction)) {
            this.animationDriver.playNamed('Hurt', this.direction);
        }

        await playHitBlink(this.scene, [this.sprite, this.shadow], hitBlinksAt(pace));
        if (this.destroyed) return;

        // Return to idle after hurt
        if (this.animationDriver.hasAnimation?.('Hurt', this.direction)) {
            this.animationDriver.setIdle(this.direction);
        }
    }

    async playSpeedUpAnim(): Promise<void> {
        if (!this.animationDriver.hasAnimation?.('Double', this.direction)) return;
        if (!this.isCameraVisible(this.sprite.x, this.sprite.y)) return;

        this.animationDriver.playNamed('Double', this.direction);
        await new Promise<void>(resolve => {
            let resolved = false;
            const finish = () => {
                if (resolved) return;
                resolved = true;
                this.sprite.off('animationcomplete', handler);
                this.animationDriver.setIdle(this.direction);
                resolve();
            };
            const handler = () => finish();
            this.sprite.on('animationcomplete', handler);
            this.scene.time.delayedCall(500, finish);
        });
    }

    /**
     * Monster House arrival (doc 30 §1.7): fall onto the tile the sprites
     * were just placed on. Cosmetic and non-blocking — the engine already
     * holds this entity, so nothing waits on the tween.
     *
     * Off-camera members skip it: their sprites are not drawn, and a tween
     * that starts above a tile nobody can see is pure cost.
     */
    playSpawnDropIn(options: MonsterHouseDropOptions): void {
        if (!this.sprite?.scene) return;
        if (!this.isCameraVisible(this.sprite.x, this.sprite.y)) return;
        this.droppingIn = true;
        playMonsterHouseDropIn(this.scene.tweens, this.sprite, this.shadow, options);
    }

    /**
     * Land NOW, wherever the fall had got to. Called when this entity is
     * given a turn: a mob that acts while still in the air would drag its
     * drop tween against its own walk tween for the rest of the fall.
     */
    private finishDropIn(): void {
        if (!this.droppingIn) return;
        this.droppingIn = false;
        if (!this.sprite?.scene) return;
        this.scene.tweens.killTweensOf(this.sprite);
        this.scene.tweens.killTweensOf(this.shadow);
        const worldX = tileToWorld(this.position.x);
        const worldY = tileToWorld(this.position.y);
        this.sprite.setPosition(worldX, worldY);
        this.sprite.setScale(1, 1);
        this.sprite.setAlpha(1);
        this.shadow.setPosition(worldX, worldY);
        this.shadow.setScale(1, 1);
        this.shadow.setAlpha(1);
    }

    /**
     * The faint: one turn on the spot (`faint-spin.ts`), then the fade.
     *
     * Resolves after the fade's own length, as it did before there was a
     * spin, because the turn (on a party floor, everyone's turn) waits on
     * it. The body plays its spin and fade out behind the next action.
     * `pace` shortens only that wait (and a fade with no spin before it).
     */
    async playFaint(pace = 1): Promise<void> {
        // A floor torn down first took the body with it (`cleanupTurnSystem`).
        if (this.destroyed) return;
        if (!this.isCameraVisible(this.sprite.x, this.sprite.y)) {
            this.sprite.setAlpha(0);
            this.shadow.setAlpha(0);
            return;
        }

        const wait = (ms: number) => new Promise<void>(resolve => this.scene.time.delayedCall(ms, resolve));
        const spin = this.keepsOwnDefeat()
            ? null
            : startFaintSpin(this.animationDriver, { facing: this.direction, wait, alive: () => !!this.sprite?.scene });
        if (!spin) return this.fadeOut(pace);

        this.falling = true;
        void this.finishFall(spin);
        await wait(FAINT_DURATION_MS / pace);
    }

    /** A boss falls in its own defeat scene (owner 2026-12-21), never with a spin. */
    private keepsOwnDefeat(): boolean {
        return this.isBoss || this.isRaidBoss;
    }

    private async finishFall(spin: Promise<void>): Promise<void> {
        await spin;
        if (this.sprite?.scene) await this.fadeOut();
        this.falling = false;
        if (this.leftWhileFalling) this.destroySprites();
    }

    private async fadeOut(pace = 1): Promise<void> {
        await new Promise<void>(resolve => {
            this.scene.tweens.add({
                targets: [this.sprite, this.shadow],
                alpha: 0,
                scaleX: 0.5,
                scaleY: 0.5,
                duration: FAINT_DURATION_MS / pace,
                ease: 'Power2',
                onComplete: () => resolve(),
            });
        });
    }

    private isCameraVisible(worldX: number, worldY: number): boolean {
        const cam = this.scene.cameras.main?.worldView;
        if (!cam) return true;
        return cam.contains(worldX, worldY) || cam.contains(this.sprite.x, this.sprite.y);
    }

    /**
     * Status badges above the sprite (doc 07 §4 entity indicator), and the
     * sleep pose under them: every apply, expiry, cure, wake and floor
     * change reaches here, on every screen (a puppet's replicated ones
     * included), so the badge and the body cannot disagree.
     */
    updateStatusIndicator(statuses: EntityStatus[]): void {
        this.rig()?.setStatuses(statuses);
        this.animationDriver.setAsleep?.(showsSleepPose(statuses));
    }

    /** Rising arrows for a stage change the resolver just applied. */
    showStatStageChange(changes: Record<string, number>): void {
        this.rig()?.showStatStageChange(changes);
    }

    /** Hold the persistent stage arrows at `reading` until an area hit lands; null: live again. */
    showStatStages(reading: ShownStatStages | null): void {
        this.shownStages = reading;
    }

    /**
     * Write the species' name over this body when it is drawn as the
     * placeholder (no sprite on the CDN, owner R7): a boss, or a wild
     * Galarian Stunfisk, that you cannot recognize by its art is still named. Nothing for a species with its
     * own sprite, unless `always` (a Pit mini boss, doc 103 §7). Idempotent;
     * the label goes with the body.
     */
    showNameplate(always = false): void {
        if (this.nameplate && !this.nameplate.isDestroyed) return;
        if (!this.sprite?.scene) return;
        // Illusion (#6486, part 19): a guise is drawn, and named, as the
        // Pokémon it is.
        const name = this.stats.illusion?.species ?? this.speciesName;
        this.nameplate = (always ? nameplateOver : nameplateIfPlaceholder)(this.scene, this.sprite, name);
    }

    /**
     * A boss forme the CDN has no sprite of (owner R82, `BossDef.phases`):
     * the base sprite stands in, so the forme is told apart by its tint and
     * its name written over it (`speciesName`: 'Deoxys-Attack'). Never
     * throws; a body with no live sprite is left as it is.
     */
    dressAsForme(tint: number): void {
        if (!this.sprite?.scene) return;
        this.sprite.setTint(tint);
        if (this.nameplate && !this.nameplate.isDestroyed) return;
        try {
            this.nameplate = new SpeciesNameplate(this.scene, this.sprite, this.speciesName);
        } catch {
            this.nameplate = null;
        }
    }

    /** The name written over this body, or null (specs, the test API). */
    nameplateText(): string | null {
        return this.nameplate && !this.nameplate.isDestroyed ? this.nameplate.name : null;
    }

    /**
     * Draw this body with another driver, in place (an ally Meloetta's Relic
     * Song, `DungeonScene.redrawAllyForme`): the new sprite and shadow stand
     * where the old ones stood, facing the same way, wearing the same
     * accessories, and the old ones go. The badge rig and a placeholder's
     * nameplate were glued to the old sprite, so they are rebuilt on the
     * new one (the rig on the next `updateStatusIndicator`). Grid position,
     * stats and turn state are untouched. A body with no live sprite (gone
     * from the floor) is left as it is.
     */
    swapVisual(driver: IDungeonAnimationDriver): void {
        const old = this.sprite;
        const oldShadow = this.shadow;
        if (!old?.scene) return;
        this.clearPendingIdle();
        // The look's nudges come along with its pieces (parent #7316).
        driver.setAccessories?.(this.animationDriver.getAccessories?.() ?? [], this.animationDriver.getAccessoryFit?.());
        driver.setShadowTone?.(this.ally ? 'team' : 'plain');
        const { sprite, shadow } = driver.initSprites(old.x, old.y);
        this.animationDriver = driver;
        this.sprite = sprite;
        this.shadow = shadow;
        driver.ensureAnimations();
        driver.setIdle(this.direction);
        this.badges?.destroy();
        this.badges = undefined;
        const named = this.nameplate !== null && !this.nameplate.isDestroyed;
        this.nameplate?.destroy();
        this.nameplate = null;
        old.destroy();
        if (oldShadow?.scene) oldShadow.destroy();
        if (named) this.showNameplate();
    }

    /** Is there nothing to see here: the body destroyed, switched off or faded out? (`missing-partners.ts`) */
    isHidden(): boolean {
        const { visible, alpha } = this.sprite;
        return this.destroyed || visible === false || alpha === 0;
    }

    /** Built on first use: most enemies never take a status or a stage hit. */
    private rig(): StatusBadgeRig | null {
        if (!this.sprite?.scene) return null;
        this.badges ??= new StatusBadgeRig(this.scene, this.sprite, { stats: () => this.shownStages ?? this.stats });
        return this.badges;
    }

    destroy(): void {
        this.destroyed = true;
        this.cancelWalk?.();
        this.endCoast(false);
        this.clearPendingIdle();
        this.badges?.destroy();
        this.badges = undefined;
        this.nameplate?.destroy();
        this.nameplate = null;
        if (this.falling) this.leftWhileFalling = true;
        else this.destroySprites();
    }

    private destroySprites(): void {
        if (this.sprite?.scene) this.sprite.destroy();
        if (this.shadow?.scene) this.shadow.destroy();
    }
}
