import type { Scene } from 'phaser';
import type { PokemonSpriteManager } from './pokemon-sprite-manager';

export interface IDungeonAnimationDriver {
    initSprites(
        startWorldX: number,
        startWorldY: number,
    ): {
        sprite: Phaser.GameObjects.Sprite;
        shadow: Phaser.GameObjects.Sprite;
    };
    ensureAnimations(): void;
    playWalk(direction: Direction8): void;
    setIdle(direction: Direction8): void;
    playAttack(direction: Direction8): void;
    updateAttackTint?(sprite: Phaser.GameObjects.Sprite, currentFrameIndex: number): void;
    getOffsets(animName: string): any;
    getWalkFrameCount(): number;
    onVariantChanged?(): void;
    playNamed(animName: string, direction: Direction8): void;
    setDirection(direction: Direction8): void;
    getAvailableDirections(animName: string): Direction8[];
}

export type Direction8 =
    | 'down'
    | 'down-right'
    | 'right'
    | 'up-right'
    | 'up'
    | 'up-left'
    | 'left'
    | 'down-left';

const DIRS: Direction8[] = [
    'down',
    'down-right',
    'right',
    'up-right',
    'up',
    'up-left',
    'left',
    'down-left',
];

const dirIndex = (d: Direction8) => DIRS.indexOf(d);

export class PMDAnimationDriver implements IDungeonAnimationDriver {
    private sprite!: Phaser.GameObjects.Sprite;
    private shadow!: Phaser.GameObjects.Sprite;
    private currentDirection: Direction8 = 'down';

    constructor(private readonly scene: Scene, private readonly manager: PokemonSpriteManager) {}

    initSprites(x: number, y: number) {
        this.shadow = this.scene.add.sprite(x, y, '').setDepth(9);
        this.sprite = this.scene.add.sprite(x, y, '').setDepth(10);
        return { sprite: this.sprite, shadow: this.shadow };
    }

    ensureAnimations(): void {
        // Manager handles animation creation during initialize()/loadVariant()
    }

    setDirection(direction: Direction8): void {
        this.currentDirection = direction;
        // Update sprite facing if idle
        if (!this.sprite.anims.isPlaying) {
            this.setIdle(direction);
        }
    }

    playWalk(direction: Direction8): void {
        const d = this.resolvePlayableDirection('Walk', direction);
        this.currentDirection = d;
        const ak = this.manager.getAnimationKey('Walk', d);
        const sk = this.manager.getShadowAnimationKey('Walk', d);
        if (this.scene.anims.exists(ak)) {
            this.sprite.play(ak, true);
            this.sprite.anims.timeScale = 1;
        }
        if (this.scene.anims.exists(sk)) {
            this.shadow.play(sk, true);
            this.shadow.anims.timeScale = 1;
        }
    }

    setIdle(direction: Direction8): void {
        // Prefer dedicated Idle animation, fall back to Walk played slowly
        const hasIdle = this.hasPlayableAnimation('Idle', direction);
        const animName = hasIdle ? 'Idle' : 'Walk';

        const d = this.resolvePlayableDirection(animName, direction);
        this.currentDirection = d;

        const ak = this.manager.getAnimationKey(animName, d);
        const sk = this.manager.getShadowAnimationKey(animName, d);

        if (this.scene.anims.exists(ak)) {
            const current = this.sprite.anims.currentAnim;
            const alreadyPlaying = current?.key === ak && this.sprite.anims.isPlaying;
            if (!alreadyPlaying) {
                this.sprite.anims.stop();
                if (hasIdle) {
                    // Idle animation has its own timing from AnimData.xml and loops naturally
                    this.sprite.play({ key: ak, repeat: -1 });
                    this.sprite.anims.timeScale = 1;
                } else {
                    // Walk fallback: slow it down with a pause between loops
                    this.sprite.play({ key: ak, repeat: -1, repeatDelay: 250 });
                    this.sprite.anims.timeScale = 0.65;
                }
            }
        }

        if (this.scene.anims.exists(sk)) {
            const currentShadow = this.shadow.anims.currentAnim;
            const alreadyPlaying = currentShadow?.key === sk && this.shadow.anims.isPlaying;
            if (!alreadyPlaying) {
                this.shadow.anims.stop();
                if (hasIdle) {
                    this.shadow.play({ key: sk, repeat: -1 });
                    this.shadow.anims.timeScale = 1;
                } else {
                    this.shadow.play({ key: sk, repeat: -1, repeatDelay: 250 });
                    this.shadow.anims.timeScale = 0.65;
                }
            }
        }
    }

    /**
     * Check if a given animation has any playable direction registered.
     */
    private hasPlayableAnimation(animName: string, preferredDirection: Direction8): boolean {
        const atlas = this.manager._getAnimAtlasKey(animName);
        if (!atlas || !this.scene.textures.exists(atlas)) return false;
        // Check if at least the preferred direction or any fallback has a registered animation
        const d = this.resolvePlayableDirection(animName, preferredDirection);
        const ak = this.manager.getAnimationKey(animName, d);
        return this.scene.anims.exists(ak);
    }

    playAttack(direction: Direction8): void {
        const d = this.resolvePlayableDirection('Attack', direction);
        this.currentDirection = d;
        const ak = this.manager.getAnimationKey('Attack', d);
        const sk = this.manager.getShadowAnimationKey('Attack', d);
        if (this.scene.anims.exists(ak)) {
            this.sprite.anims.timeScale = 1;
            this.sprite.play(ak);
        }
        if (this.scene.anims.exists(sk)) {
            this.shadow.anims.timeScale = 1;
            this.shadow.play(sk);
        }
    }

    updateAttackTint(sprite: Phaser.GameObjects.Sprite, frameIndex: number): void {
        const data = this.manager._getAnimMetadata('Attack');
        if (!data) {
            sprite.clearTint();
            return;
        }
        if (data.rushFrame !== undefined && frameIndex === data.rushFrame) sprite.setTint(0xff0000);
        else if (data.hitFrame !== undefined && frameIndex === data.hitFrame)
            sprite.setTint(0x00ff00);
        else if (data.returnFrame !== undefined && frameIndex === data.returnFrame)
            sprite.setTint(0x0000ff);
        else sprite.clearTint();
    }

    playNamed(animName: string, direction: Direction8): void {
        // Use current direction as fallback, then resolve to playable direction
        const targetDirection = direction || this.currentDirection;
        const d = this.resolvePlayableDirection(animName, targetDirection);
        const ak = this.manager.getAnimationKey(animName, d);
        const sk = this.manager.getShadowAnimationKey(animName, d);

        if (this.scene.anims.exists(ak)) {
            this.sprite.anims.timeScale = 1;
            this.sprite.play(ak);
        } else {
            console.warn(`Animation ${animName} not found for direction ${d}`);
        }

        if (this.scene.anims.exists(sk)) {
            this.shadow.anims.timeScale = 1;
            this.shadow.play(sk);
        }
    }

    getOffsets(animName: string): any {
        return this.manager.getOffsetData(animName);
    }

    getWalkFrameCount(): number {
        const meta = this.manager._getAnimMetadata('Walk');
        return meta?.durations?.length ?? 1;
    }

    onVariantChanged(): void {
        // Keys are derived each call from manager.currentVariant
    }

    getAvailableDirections(animName: string): Direction8[] {
        const atlas = this.manager._getAnimAtlasKey(animName);
        if (!atlas || !this.scene.textures.exists(atlas)) return [];

        const available: Direction8[] = [];
        for (const dir of DIRS) {
            const idx = this.pad3(dirIndex(dir));
            const fname = `${animName}-Anim_${idx}_000.png`;
            if (this.hasFrame(this.scene, atlas, fname)) {
                available.push(dir);
            }
        }
        return available;
    }

    private hasFrame(scene: Phaser.Scene, atlas: string, frame: string): boolean {
        return !!scene.textures.getFrame(atlas, frame);
    }

    private pad3(n: number): string {
        return n.toString().padStart(3, '0');
    }

    private resolvePlayableDirection(animName: string, direction: Direction8): Direction8 {
        const atlas = this.manager._getAnimAtlasKey(animName);
        if (!atlas || !this.scene.textures.exists(atlas)) return direction;

        // Check both frame existence AND animation registration
        const isPlayable = (d: Direction8): boolean => {
            const idx = this.pad3(dirIndex(d));
            const fname = `${animName}-Anim_${idx}_000.png`;
            if (!this.hasFrame(this.scene, atlas, fname)) return false;
            // Also verify the animation was actually registered
            const ak = this.manager.getAnimationKey(animName, d);
            return this.scene.anims.exists(ak);
        };

        // First check if requested direction exists
        if (isPlayable(direction)) {
            return direction;
        }

        // For animations that typically only have forward facing (like Sleep, Eat, etc)
        // Try 'down' first as it's the most common single-direction animation
        const fallbackOrder: Direction8[] = ['down', 'right', 'left', 'up'];

        for (const d of fallbackOrder) {
            if (isPlayable(d)) {
                return d;
            }
        }

        // Last resort: try all directions
        for (const d of DIRS) {
            if (isPlayable(d)) {
                return d;
            }
        }

        return direction; // Return original if nothing found
    }
}
