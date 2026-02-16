import type { Scene } from 'phaser';
import type { Direction8, IDungeonAnimationDriver } from '../dungeon-player/pmd-animation-driver';
import { DungeonConfig } from '../../../config/dungeon.config';
import { EnemyAI } from './enemy-ai';
import type {
    DungeonEntity,
    EntityAction,
    EntityStats,
    GridPosition,
    TurnEngineContext,
} from './entity-types';

const TILE_SIZE = DungeonConfig.TILE.TILE_SIZE;
const MOVE_DURATION_MS = 200;
const MOVE_DURATION_FAST_MS = 50;
const ATTACK_TIMEOUT_MS = 400;
const ATTACK_TIMEOUT_FAST_MS = 150;
const FAINT_DURATION_MS = 250;
const FAINT_DURATION_FAST_MS = 100;

export class EnemyEntity implements DungeonEntity {
    readonly isPlayer = false;
    readonly isAlly = false;
    direction: Direction8 = 'down';
    stats: EntityStats;
    moves: string[];

    /** AI memory: last known player position */
    lastKnownPlayerPos?: GridPosition;
    /** AI memory: turns since player was last seen (loses track after 4) */
    turnsSinceLastSeen = 0;

    private sprite!: Phaser.GameObjects.Sprite;
    private shadow!: Phaser.GameObjects.Sprite;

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

        const worldX = (position.x + 0.5) * TILE_SIZE;
        const worldY = (position.y + 0.5) * TILE_SIZE;
        const sprites = this.animationDriver.initSprites(worldX, worldY);
        this.sprite = sprites.sprite;
        this.shadow = sprites.shadow;
        this.animationDriver.ensureAnimations();
        this.animationDriver.setIdle(this.direction);
    }

    async waitForAction(engine: TurnEngineContext): Promise<EntityAction> {
        return EnemyAI.decide(this, engine);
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
                // No animation needed
                break;
        }
    }

    private async executeMove(action: EntityAction, engine: TurnEngineContext): Promise<void> {
        if (!action.targetPosition || !action.direction) return;

        this.direction = action.direction;

        const targetWorldX = (action.targetPosition.x + 0.5) * TILE_SIZE;
        const targetWorldY = (action.targetPosition.y + 0.5) * TILE_SIZE;

        const isVisible = this.isCameraVisible(targetWorldX, targetWorldY);

        if (!isVisible) {
            // Off-screen: teleport instantly
            this.sprite.setPosition(targetWorldX, targetWorldY);
            this.shadow.setPosition(targetWorldX, targetWorldY);
            this.animationDriver.setIdle(this.direction);
            return;
        }

        const fast = engine.isRunning?.() ?? false;
        const duration = fast ? MOVE_DURATION_FAST_MS : MOVE_DURATION_MS;

        this.animationDriver.playWalk(this.direction);

        await new Promise<void>(resolve => {
            this.scene.tweens.add({
                targets: [this.sprite, this.shadow],
                x: targetWorldX,
                y: targetWorldY,
                duration,
                ease: 'Linear',
                onComplete: () => {
                    this.animationDriver.setIdle(this.direction);
                    resolve();
                },
            });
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

        this.animationDriver.playAttack(this.direction);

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

    destroy(): void {
        if (this.sprite?.scene) this.sprite.destroy();
        if (this.shadow?.scene) this.shadow.destroy();
    }
}
