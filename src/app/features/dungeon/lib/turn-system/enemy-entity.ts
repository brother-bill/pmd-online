import type { JointBody } from '../../../../shared/lib/sprites/body-joints';
import type { Scene } from 'phaser';
import { tileToWorld } from '../../../../shared/config/dungeon-grid/dungeon.config';
import { deltaToDir } from '../../../../shared/lib/grid/grid-util';
import {
    clampStepDurationMs,
    defaultStepDurationMs,
    maxCatchUpStepPx,
    MOVE_TWEEN_GRACE_MS,
    walkDurationMs,
} from '../grid-walk';
import type { IDungeonAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { Direction8 } from '../../../../shared/types/grid';
import { EnemyAI } from './enemy-ai';
import { getPMDMove } from '../../../../shared/lib/pokemon-data';
import type { DungeonEntity, EntityAction, EntityStats, EntityStatus, ShownStatStages, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';
import { hasStatus, showsSleepPose } from './status-engine';
import { StatusBadgeRig } from '../badges/status-badge-rig';
import { SpeciesNameplate, nameplateIfPlaceholder } from '../badges/species-nameplate';
import { playHitBlink } from '../hit-flash';
import { playOneShot } from '../../../../shared/lib/cutscene-stage/one-shot';
import {
    playMonsterHouseDropIn,
    type MonsterHouseDropOptions,
} from '../monster-house-drop';

const ATTACK_TIMEOUT_MS = 400;
const ATTACK_TIMEOUT_FAST_MS = 150;
const FAINT_DURATION_MS = 250;

export class EnemyEntity implements DungeonEntity {
    readonly isPlayer = false;
    /** Recruited allies are EnemyEntity instances flipped to the player's side. */
    isAlly = false;
    direction: Direction8 = 'down';
    stats: EntityStats;
    moves: string[];
    statuses?: EntityStatus[];
    heldItem?: string | null;
    /** An ALLY's held item is stuck (doc 30 §1.4); wilds never set it. */
    heldItemSticky?: boolean;
    /** Boss-floor entities: boss damage scalar + status caps (docs 01/03/07). */
    isBoss = false;
    /** Weekly raid boss: steeper damage scalar plus a low-HP enrage phase. */
    isRaidBoss = false;
    isShiny = false;
    /** Kecleon behind his counter: solid, targetable, takes no turn (doc 30 §1.3). */
    isPassive = false;
    /** His own ring tile, to walk back to after a swap (`DungeonEntity.shopPost`). */
    shopPost?: GridPosition;
    /** Mega forme suffix when an ally mega-evolves via a held stone. */
    megaForme?: string;

    /** AI memory: last known player position */
    lastKnownPlayerPos?: GridPosition;
    /** AI memory: turns since player was last seen (loses track after 4) */
    turnsSinceLastSeen = 0;

    private sprite!: Phaser.GameObjects.Sprite;
    private shadow!: Phaser.GameObjects.Sprite;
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

    constructor(
        public readonly id: string,
        public readonly speciesName: string,
        public readonly pokemonId: string,
        public position: GridPosition,
        private readonly scene: Scene,
        private readonly animationDriver: IDungeonAnimationDriver,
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
        switch (action.type) {
            case 'move':
                await this.executeMove(action, engine);
                break;
            case 'attack':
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
        if (direction) this.direction = direction;
        const worldX = tileToWorld(pos.x);
        const worldY = tileToWorld(pos.y);
        this.scene.tweens.killTweensOf(this.sprite);
        this.scene.tweens.killTweensOf(this.shadow);
        this.sprite.setPosition(worldX, worldY);
        this.shadow.setPosition(worldX, worldY);
        this.animationDriver.setIdle(this.direction);
    }

    private async executeMove(action: EntityAction, engine: TurnEngineContext): Promise<void> {
        if (!action.targetPosition || !action.direction) return;

        this.direction = action.direction;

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
        // Walk at the LEADER'S PACE over this sprite's own distance — not for
        // the leader's remaining time.
        //
        // Both of those make a follower land with the leader, and only one of
        // them looks right. Sizing the tween from `stepDurationMs()` (what the
        // leader has LEFT of his step) meant a follower crossing a whole tile
        // in a fraction of a step: decide 30% into the leader's step and it
        // covers 24px in 70% of a step, about 1.43x his speed, with the
        // fraction different every round. It landed on time and moved at a
        // speed that changed under you — which reads as shaky, and under
        // `pixelArt: true` snaps across pixel-rounding boundaries as blur
        // (owner report 2026-09-20).
        //
        // Distance over a constant speed gives the leader's own arithmetic:
        // 250ms across a tile, 354ms across a diagonal, at exactly
        // `gridWalkSpeedPxPerSec`. Decisions resolve in the same tick as the
        // leader's commit, so starting together and moving at one pace is what
        // makes them land together — synchronising the END while letting the
        // SPEED float was solving the wrong half.
        //
        // Do NOT go back to a flat duration: a fixed 200ms against the leader's
        // distance-proportional step is what made followers arrive early and
        // freeze, the stutter this replaced (grid-walk.ts has the measurements).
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

        const duration = clampStepDurationMs(
            stepPx > 0 ? walkDurationMs(stepPx, fast) : defaultStepDurationMs(fast),
            fast,
        );

        // `fast` also drives the leg cadence (timeScale 2.5), exactly as the
        // leader's own startWalkAnimation does — a running follower used to
        // slide across the tile at a walking animation rate.
        this.animationDriver.playWalk(this.direction, fast);

        await new Promise<void>(resolve => {
            let settled = false;
            const finish = () => {
                // Don't setIdle here — walk animation continues between tiles
                // for smooth multi-tile movement. Idle is set when the enemy
                // attacks, waits, or is destroyed.
                if (settled) return;
                settled = true;
                resolve();
            };
            this.scene.tweens.add({
                targets: [this.sprite, this.shadow],
                x: targetWorldX,
                y: targetWorldY,
                duration,
                ease: 'Linear',
                onComplete: finish,
            });
            // Safety net, mirroring executeAttack's. A tween that is killed
            // mid-flight (warpTo, a drift resync) or otherwise starved never
            // fires onComplete, and the movement batch would then wait out
            // its ENTIRE 2s awaitAnimation bound — measured in the wild as a
            // 5.4s ally walk. Capping it here turns the worst case into a
            // dropped animation frame instead of a visible input freeze.
            this.scene.time.delayedCall(duration + MOVE_TWEEN_GRACE_MS, finish);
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
        const timeout = fast ? ATTACK_TIMEOUT_FAST_MS : ATTACK_TIMEOUT_MS;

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
    cinematicTarget(): { readonly x: number; readonly y: number; readonly displayHeight: number } | null {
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

    /** Cutscene: fetch a scene's one-shots ahead of their first play; manifest names only. */
    preloadAnimations(names: readonly string[]): Promise<void> {
        return this.animationDriver.preloadAnimations?.(names) ?? Promise.resolve();
    }

    returnToIdle(): void {
        // The entity can be destroyed mid-phase (faint cascade rebuild) —
        // a destroyed sprite has no anims component
        if (!this.sprite?.anims) return;
        // If a walk animation is playing, wait for it to finish its cycle
        // before transitioning to idle — prevents mid-frame snapping.
        if (this.sprite.anims.isPlaying && this.sprite.anims.currentAnim?.key.includes('_Walk_')) {
            this.clearPendingIdle();
            const handler = () => {
                this.pendingIdleListener = undefined;
                this.sprite.off('animationcomplete', handler);
                this.animationDriver.setIdle(this.direction);
            };
            this.pendingIdleListener = handler;
            this.sprite.on('animationcomplete', handler);
        } else {
            this.animationDriver.setIdle(this.direction);
        }
    }

    private clearPendingIdle(): void {
        if (this.pendingIdleListener) {
            this.sprite.off('animationcomplete', this.pendingIdleListener);
            this.pendingIdleListener = undefined;
        }
    }

    async playDamageFlash(): Promise<void> {
        if (!this.isCameraVisible(this.sprite.x, this.sprite.y)) return;

        // Play Hurt animation if available
        if (this.animationDriver.hasAnimation?.('Hurt', this.direction)) {
            this.animationDriver.playNamed('Hurt', this.direction);
        }

        await playHitBlink(this.scene, [this.sprite, this.shadow]);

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

    async playFaint(): Promise<void> {
        if (!this.isCameraVisible(this.sprite.x, this.sprite.y)) {
            this.sprite.setAlpha(0);
            this.shadow.setAlpha(0);
            return;
        }

        await new Promise<void>(resolve => {
            this.scene.tweens.add({
                targets: [this.sprite, this.shadow],
                alpha: 0,
                scaleX: 0.5,
                scaleY: 0.5,
                duration: FAINT_DURATION_MS,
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
     * placeholder (no sprite on the CDN, owner R7): a boss you cannot
     * recognize by its art is still named. Nothing for a species with its
     * own sprite. Idempotent; the label goes with the body.
     */
    showNameplate(): void {
        if (this.nameplate && !this.nameplate.isDestroyed) return;
        if (!this.sprite?.scene) return;
        this.nameplate = nameplateIfPlaceholder(this.scene, this.sprite, this.speciesName);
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

    /** Built on first use: most enemies never take a status or a stage hit. */
    private rig(): StatusBadgeRig | null {
        if (!this.sprite?.scene) return null;
        this.badges ??= new StatusBadgeRig(this.scene, this.sprite, { stats: () => this.shownStages ?? this.stats });
        return this.badges;
    }

    destroy(): void {
        this.clearPendingIdle();
        this.badges?.destroy();
        this.badges = undefined;
        this.nameplate?.destroy();
        this.nameplate = null;
        if (this.sprite?.scene) this.sprite.destroy();
        if (this.shadow?.scene) this.shadow.destroy();
    }
}
