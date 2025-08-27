import { Scene } from 'phaser';
import { PokemonSpriteManager } from './pokemon-sprite-manager';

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
    updateAttackTint?(
        sprite: Phaser.GameObjects.Sprite,
        currentFrameIndex: number,
    ): void;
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

    constructor(
        private readonly scene: Scene,
        private readonly manager: PokemonSpriteManager,
    ) {}

    initSprites(x: number, y: number) {
        this.shadow = this.scene.add.sprite(x, y, '');
        this.sprite = this.scene.add.sprite(x, y, '');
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
        if (this.scene.anims.exists(ak)) this.sprite.play(ak, true);
        if (this.scene.anims.exists(sk)) this.shadow.play(sk, true);
    }

    setIdle(direction: Direction8): void {
        const d = this.resolvePlayableDirection('Walk', direction);
        this.currentDirection = d;
        const atlasKey = this.manager._getAnimAtlasKey('Walk');
        const shadowAtlasKey = this.manager._getShadowAtlasKey('Walk');
        const idx = dirIndex(d).toString().padStart(3, '0');
        const frameName = `Walk-Anim_${idx}_000.png`;
        const shadowFrameName = `Walk-Shadow_${idx}_000.png`;

        if (atlasKey && this.scene.textures.exists(atlasKey)) {
            this.sprite.setTexture(atlasKey, frameName);
            const akey = this.manager.getAnimationKey('Walk', d);
            const anim = this.scene.anims.get(akey);
            if (anim) {
                this.sprite.anims.currentAnim = anim;
                this.sprite.anims.setCurrentFrame(anim.frames[0]);
            }
        }

        if (shadowAtlasKey && this.scene.textures.exists(shadowAtlasKey)) {
            this.shadow.setTexture(shadowAtlasKey, shadowFrameName);
            const skey = this.manager.getShadowAnimationKey('Walk', d);
            const sanim = this.scene.anims.get(skey);
            if (sanim) {
                this.shadow.anims.currentAnim = sanim;
                this.shadow.anims.setCurrentFrame(sanim.frames[0]);
            }
        }
    }

    playAttack(direction: Direction8): void {
        const d = this.resolvePlayableDirection('Attack', direction);
        this.currentDirection = d;
        const ak = this.manager.getAnimationKey('Attack', d);
        const sk = this.manager.getShadowAnimationKey('Attack', d);
        if (this.scene.anims.exists(ak)) this.sprite.play(ak);
        if (this.scene.anims.exists(sk)) this.shadow.play(sk);
    }

    updateAttackTint(
        sprite: Phaser.GameObjects.Sprite,
        frameIndex: number,
    ): void {
        const data = this.manager._getAnimMetadata('Attack');
        if (!data) {
            sprite.clearTint();
            return;
        }
        if (data.rushFrame !== undefined && frameIndex === data.rushFrame)
            sprite.setTint(0xff0000);
        else if (data.hitFrame !== undefined && frameIndex === data.hitFrame)
            sprite.setTint(0x00ff00);
        else if (
            data.returnFrame !== undefined &&
            frameIndex === data.returnFrame
        )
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
            this.sprite.play(ak);
        } else {
            console.warn(`Animation ${animName} not found for direction ${d}`);
        }

        if (this.scene.anims.exists(sk)) {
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

    private hasFrame(
        scene: Phaser.Scene,
        atlas: string,
        frame: string,
    ): boolean {
        return !!scene.textures.getFrame(atlas, frame);
    }

    private pad3(n: number): string {
        return n.toString().padStart(3, '0');
    }

    private resolvePlayableDirection(
        animName: string,
        direction: Direction8,
    ): Direction8 {
        const atlas = this.manager._getAnimAtlasKey(animName);
        if (!atlas || !this.scene.textures.exists(atlas)) return direction;

        // First check if requested direction exists
        const idx = this.pad3(dirIndex(direction));
        const fname = `${animName}-Anim_${idx}_000.png`;
        if (this.hasFrame(this.scene, atlas, fname)) {
            return direction;
        }

        // For animations that typically only have forward facing (like Sleep, Eat, etc)
        // Try 'down' first as it's the most common single-direction animation
        const fallbackOrder: Direction8[] = ['down', 'right', 'left', 'up'];

        for (const d of fallbackOrder) {
            const fallbackIdx = this.pad3(dirIndex(d));
            const fallbackFrame = `${animName}-Anim_${fallbackIdx}_000.png`;
            if (this.hasFrame(this.scene, atlas, fallbackFrame)) {
                return d;
            }
        }

        // Last resort: try all directions
        for (const d of DIRS) {
            const anyIdx = this.pad3(dirIndex(d));
            const anyFrame = `${animName}-Anim_${anyIdx}_000.png`;
            if (this.hasFrame(this.scene, atlas, anyFrame)) {
                return d;
            }
        }

        return direction; // Return original if nothing found
    }
}
