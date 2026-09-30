import { isDevMode } from '@angular/core';
import type { GameObjects, Scene } from 'phaser';
import type { PokemonSpriteManager } from './pokemon-sprite-manager';
import { selectAccessories } from '../../../config/accessories.config';
import { BALANCE } from '../../../config/balance.config';
import { PokemonAccessoryRig } from './pokemon-accessory-rig';
import type { AccessoryDefinition } from './accessory-pose';
import { hasLiveAnimationFrames } from './animation-lifetime';
import { PMD_DIRECTIONS, pmdDirIndex } from '../grid-util';

export interface IDungeonAnimationDriver {
    /** Local visual preview only; returns the supported ids equipped in distinct slots. */
    setAccessories?(ids: readonly string[]): string[];
    getAccessories?(): string[];
    initSprites(
        startWorldX: number,
        startWorldY: number,
    ): {
        sprite: Phaser.GameObjects.Sprite;
        shadow: Phaser.GameObjects.Sprite;
    };
    ensureAnimations(): void;
    playWalk(direction: Direction8, fast?: boolean): void;
    setIdle(direction: Direction8): void;
    playAttack(direction: Direction8): void;
    updateAttackTint?(sprite: Phaser.GameObjects.Sprite, currentFrameIndex: number): void;
    getOffsets(animName: string): any;
    getWalkFrameCount(): number;
    onVariantChanged?(): void;
    playNamed(animName: string, direction: Direction8): void;
    setDirection(direction: Direction8): void;
    getAvailableDirections(animName: string): Direction8[];
    /** Time in ms from animation start to the Attack hitFrame (when the strike connects). */
    getAttackHitDelayMs?(): number;
    /** Length in ms of one play of an animation (0 = no metadata for it). */
    getAnimDurationMs?(animName: string): number;
    /** Check if a specific animation exists and is playable for the current sprite. */
    hasAnimation?(animName: string, direction: Direction8): boolean;
    /**
     * Does the sprite's MANIFEST list this animation? (doc 23 §11.1's
     * degrade rule.) Optional because a test double is three lines and does
     * not need it; `EmoteStage` reads it as "no" when absent, which
     * degrades to the glyph bubble rather than guessing.
     */
    hasAnimationInManifest?(animName: string): boolean;
    /** The 4-digit sprite id, for the portrait reaction's fetch. */
    readonly spriteId?: string;
    /**
     * Resolve the best animation name for a move based on animationType and move name.
     * Returns the animation name to play, falling back to 'Attack' if the preferred anim is missing.
     */
    resolveAttackAnim?(
        animationType: string | undefined,
        moveName: string | undefined,
        direction: Direction8,
    ): string;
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

/** Tried in order when the requested animation was never loaded. */
const FALLBACK_ANIMS = ['Idle', 'Walk'];

export class PMDAnimationDriver implements IDungeonAnimationDriver {
    private accessoryDefinitions: AccessoryDefinition[] = [];
    private accessoryRig?: PokemonAccessoryRig;
    private accessoryDepthOffset: number = BALANCE.accessoryDepthOffset;
    private sprite!: Phaser.GameObjects.Sprite;
    private shadow!: Phaser.GameObjects.Sprite;
    private currentDirection: Direction8 = 'down';
    /**
     * Animations this driver has already asked the manager to load on
     * demand. Play calls repeat (setIdle runs on every arrival), and the
     * answer does not change until the load lands — so the upgrade is
     * requested once per name, and the dev warning printed once per name.
     */
    private readonly upgradesRequested = new Set<string>();

    constructor(private readonly scene: Scene, private readonly manager: PokemonSpriteManager) {}

    /**
     * Does this sprite's MANIFEST list the animation? (doc 23 §11.1)
     *
     * Deliberately the manifest and not `hasAnimationLoaded`: a narrowed
     * sprite load is repaired on demand by `resolveLoadedAnim` below, so an
     * emote that degraded on "not queued yet" would permanently downgrade a
     * species that really does have the animation — the first Dance of a
     * session would be a spin and every later one a dance.
     */
    hasAnimationInManifest(animName: string): boolean {
        return this.manager.hasAnimationInManifest(animName);
    }

    /** The 4-digit sprite id this driver animates — for the portrait fetch. */
    get spriteId(): string {
        return this.manager.getPokemonId();
    }

    initSprites(x: number, y: number) {
        this.accessoryRig?.destroy();
        this.shadow = this.scene.add.sprite(x, y, '').setDepth(9);
        this.sprite = this.scene.add.sprite(x, y, '').setDepth(10);
        this.mountAccessories();
        return { sprite: this.sprite, shadow: this.shadow };
    }

    getAccessories(): string[] {
        return this.accessoryDefinitions.map(def => def.id);
    }

    setAccessories(ids: readonly string[]): string[] {
        const definitions = selectAccessories(ids);
        if (definitions.length === this.accessoryDefinitions.length &&
            definitions.every((def, index) => def === this.accessoryDefinitions[index])) {
            return this.getAccessories();
        }
        this.accessoryDefinitions = definitions;
        this.accessoryRig?.destroy();
        this.accessoryRig = undefined;
        this.mountAccessories();
        return this.accessoryDefinitions.map(def => def.id);
    }

    /**
     * How far in front of / behind the body this driver's accessories sort.
     *
     * A ROOM's call, not a driver's: the default brackets a dungeon's flat
     * depths, and a y-sorted room (a district, the club) spends a thousandth
     * of that per row — see `BALANCE.accessoryDepthOffsetSorted`. Remounts a
     * live rig, so it may be set before or after `setAccessories`.
     */
    setAccessoryDepthOffset(offset: number): void {
        if (offset === this.accessoryDepthOffset) return;
        this.accessoryDepthOffset = offset;
        this.accessoryRig?.destroy();
        this.accessoryRig = undefined;
        this.mountAccessories();
    }

    /** The live accessory images, for a room that mirrors what it draws. */
    accessoryImages(): readonly GameObjects.Image[] {
        return this.accessoryRig?.images ?? [];
    }

    private mountAccessories(): void {
        if (!this.sprite?.scene || !this.accessoryDefinitions.length) return;
        this.accessoryRig = new PokemonAccessoryRig(
            this.scene, this.sprite, this.accessoryDefinitions,
            (animation, texture) => this.manager.getFrameOffsetData(animation, texture),
            this.accessoryDepthOffset,
        );
    }

    ensureAnimations(): void {
        // Manager handles animation creation during initialize()/loadVariant()
    }

    setDirection(direction: Direction8): void {
        if (!this.spritesAlive()) return;
        this.currentDirection = direction;
        // Update sprite facing if idle
        if (!this.sprite.anims.isPlaying) {
            this.setIdle(direction);
        }
    }

    playWalk(direction: Direction8, fast = false): void {
        if (!this.spritesAlive()) return;
        const animName = this.resolveLoadedAnim('Walk', direction);
        const d = this.resolvePlayableDirection(animName, direction);
        this.currentDirection = d;
        const ak = this.manager.getAnimationKey(animName, d);
        const sk = this.manager.getShadowAnimationKey(animName, d);
        const timeScale = fast ? 2.5 : 1;
        if (hasLiveAnimationFrames(this.scene.anims.get(ak))) {
            // Don't restart if already playing the same walk direction
            if (this.sprite.anims.currentAnim?.key !== ak || !this.sprite.anims.isPlaying) {
                this.sprite.play({ key: ak, repeat: -1 }, true);
            }
            this.sprite.anims.timeScale = timeScale;
        }
        if (hasLiveAnimationFrames(this.scene.anims.get(sk))) {
            if (this.shadow.anims.currentAnim?.key !== sk || !this.shadow.anims.isPlaying) {
                this.shadow.play({ key: sk, repeat: -1 }, true);
            }
            this.shadow.anims.timeScale = timeScale;
        }
    }

    setIdle(direction: Direction8): void {
        if (!this.spritesAlive()) return;
        // Prefer dedicated Idle animation, fall back to Walk played slowly
        // (or, on a set that loaded neither, whatever this sprite does have)
        const animName = this.resolveLoadedAnim('Idle', direction);
        const hasIdle = animName === 'Idle';

        const d = this.resolvePlayableDirection(animName, direction);
        this.currentDirection = d;

        const ak = this.manager.getAnimationKey(animName, d);
        const sk = this.manager.getShadowAnimationKey(animName, d);

        if (hasLiveAnimationFrames(this.scene.anims.get(ak))) {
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

        if (hasLiveAnimationFrames(this.scene.anims.get(sk))) {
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

    hasAnimation(animName: string, direction: Direction8): boolean {
        return this.hasPlayableAnimation(animName, direction);
    }

    /**
     * Resolve the best animation for a move.
     * Priority: move-specific name → animationType hint → Attack fallback.
     */
    resolveAttackAnim(
        animationType: string | undefined,
        moveName: string | undefined,
        direction: Direction8,
    ): string {
        // 1. Try move-specific animation (e.g. "Withdraw" for the Withdraw move)
        if (moveName) {
            // Capitalize first letter to match animation names (e.g. "withdraw" → "Withdraw")
            const moveAnim = moveName.charAt(0).toUpperCase() + moveName.slice(1).toLowerCase();
            if (this.hasPlayableAnimation(moveAnim, direction)) {
                return moveAnim;
            }
        }

        // 2. Try animationType-based animation
        const typeAnimMap: Record<string, string> = {
            projectile: 'Shoot',
            special: 'Charge',
            status: 'Charge',
        };
        const typeAnim = animationType ? typeAnimMap[animationType] : undefined;
        if (typeAnim && this.hasPlayableAnimation(typeAnim, direction)) {
            return typeAnim;
        }

        // 3. Fallback to Attack
        return 'Attack';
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
        if (!this.spritesAlive()) return;
        const animName = this.resolveLoadedAnim('Attack', direction);
        const d = this.resolvePlayableDirection(animName, direction);
        this.currentDirection = d;
        const ak = this.manager.getAnimationKey(animName, d);
        const sk = this.manager.getShadowAnimationKey(animName, d);
        if (hasLiveAnimationFrames(this.scene.anims.get(ak))) {
            this.sprite.anims.timeScale = 1;
            this.sprite.play(ak);
        }
        if (hasLiveAnimationFrames(this.scene.anims.get(sk))) {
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
        if (!this.spritesAlive()) return;
        // Use current direction as fallback, then resolve to an animation
        // that is actually loaded, then to a playable direction of it
        const targetDirection = direction || this.currentDirection;
        const resolved = this.resolveLoadedAnim(animName, targetDirection);
        const d = this.resolvePlayableDirection(resolved, targetDirection);
        const ak = this.manager.getAnimationKey(resolved, d);
        const sk = this.manager.getShadowAnimationKey(resolved, d);

        if (hasLiveAnimationFrames(this.scene.anims.get(ak))) {
            this.sprite.anims.timeScale = 1;
            this.sprite.play(ak);
        }

        if (hasLiveAnimationFrames(this.scene.anims.get(sk))) {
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

    getAttackHitDelayMs(): number {
        const meta = this.manager._getAnimMetadata('Attack');
        if (!meta?.durations || meta.hitFrame == null) return 0;
        // Sum frame durations up to hitFrame; each duration unit = 1/60s
        let ticks = 0;
        for (let i = 0; i < meta.hitFrame && i < meta.durations.length; i++) {
            ticks += meta.durations[i];
        }
        return ticks * (1000 / 60);
    }

    getAnimDurationMs(animName: string): number {
        const meta = this.manager._getAnimMetadata(animName);
        if (!meta?.durations) return 0;
        // Same unit as the hit delay: each duration is 1/60s
        let ticks = 0;
        for (const duration of meta.durations) ticks += duration;
        return ticks * (1000 / 60);
    }

    onVariantChanged(): void {
        // Keys are derived each call from manager.currentVariant
    }

    getAvailableDirections(animName: string): Direction8[] {
        const atlas = this.manager._getAnimAtlasKey(animName);
        if (!atlas || !this.scene.textures.exists(atlas)) return [];

        const available: Direction8[] = [];
        for (const dir of PMD_DIRECTIONS) {
            const idx = this.pad3(pmdDirIndex(dir));
            const fname = `${animName}-Anim_${idx}_000.png`;
            if (this.hasFrame(this.scene, atlas, fname)) {
                available.push(dir);
            }
        }
        return available;
    }

    private spritesAlive(): boolean {
        return !!this.sprite?.scene && !!this.sprite.anims &&
            !!this.shadow?.scene && !!this.shadow.anims;
    }

    private hasFrame(scene: Phaser.Scene, atlas: string, frame: string): boolean {
        return !!scene.textures.getFrame(atlas, frame);
    }

    private pad3(n: number): string {
        return n.toString().padStart(3, '0');
    }

    /**
     * Resolve an animation NAME the same way `resolvePlayableDirection`
     * resolves a direction: if the requested one was never loaded (a role's
     * animation set narrowed it away, or a script asked for something this
     * species does not have), keep the sprite rendering by playing the
     * nearest thing that IS loaded — Idle, then Walk, then whatever the
     * variant holds — and ask the manager to load the real one so the next
     * play is correct.
     *
     * Returning the requested name when nothing at all is playable is
     * deliberate: the caller's `anims.exists()` guards then skip the play
     * and the sprite holds its last frame, exactly as before.
     */
    private resolveLoadedAnim(animName: string, direction: Direction8): string {
        if (this.hasPlayableAnimation(animName, direction)) return animName;

        const fallback = this.firstPlayableAnim(animName, direction);
        this.requestUpgrade(animName, fallback, direction);
        return fallback ?? animName;
    }

    /** Idle → Walk → the first loaded animation with a playable direction. */
    private firstPlayableAnim(requested: string, direction: Direction8): string | undefined {
        const playable = (name: string) =>
            name !== requested && this.hasPlayableAnimation(name, direction);
        return (
            FALLBACK_ANIMS.find(playable) ?? this.manager.getAnimationNames().find(playable)
        );
    }

    /**
     * Kick off the on-demand load for a missing animation (once per name)
     * and, in dev only, say out loud what was asked for and what is held —
     * a narrowed set that turns out to be wrong should show up while
     * someone is playing, not in a bug report. Never throws: a failed
     * upgrade leaves the fallback on screen.
     *
     * `playing` is what the caller will show meanwhile, and `undefined`
     * there is the one case worth a second request: the sprite has NOTHING
     * — no Idle, no Walk, nothing in the set that loaded — so it is blank
     * rather than merely wrong, and waiting for the name the manifest does
     * not have would keep it blank forever. Then the fallback CHAIN is
     * asked for instead, restricted to names this variant really has, and
     * `showWhenBlank` puts the first of them on screen when it lands.
     */
    private requestUpgrade(
        animName: string,
        playing: string | undefined,
        direction: Direction8,
    ): void {
        if (this.upgradesRequested.has(animName)) return;
        this.upgradesRequested.add(animName);

        const inManifest = this.manager.hasAnimationInManifest(animName);
        // Read the loaded set BEFORE the upgrade widens it — the warning is
        // about what was held at the moment of the miss.
        const species = this.manager.getSpeciesLabel();
        const loaded = this.manager.getRequestedAnimationNames().join(', ') || 'none';
        const shown = playing ? `"${playing}"` : 'its last frame';

        const request = inManifest
            ? [animName]
            : playing
              ? []
              : FALLBACK_ANIMS.filter(name => this.manager.hasAnimationInManifest(name));
        if (request.length > 0) {
            void this.manager
                .loadAnimations(request)
                .then(() => this.showWhenBlank(direction))
                .catch(() => undefined);
        }

        if (!isDevMode()) return;
        console.warn(
            inManifest
                ? `[PMD] ${species}: "${animName}" is not loaded (loaded: ${loaded}) — showing ${shown}, loading it on demand`
                : `[PMD] ${species}: no "${animName}" animation in this variant's manifest (loaded: ${loaded}) — showing ${shown}`,
        );
    }

    /**
     * An on-demand load has landed — show it if the sprite is still empty.
     *
     * The play call that triggered the upgrade has long since returned, so
     * nothing else will ask again: a sprite that had nothing to fall back
     * on stays blank until something re-plays it, and a standing NPC is
     * played exactly once. Re-running `setIdle` re-resolves through
     * `resolveLoadedAnim`, which now finds what just arrived. A sprite that
     * IS playing something is left alone — interrupting a walk or an attack
     * to idle would be a worse bug than the one this fixes.
     */
    private showWhenBlank(direction: Direction8): void {
        if (!this.spritesAlive()) return;
        if (this.sprite.anims.currentAnim) return;
        this.setIdle(direction);
    }

    private resolvePlayableDirection(animName: string, direction: Direction8): Direction8 {
        const atlas = this.manager._getAnimAtlasKey(animName);
        if (!atlas || !this.scene.textures.exists(atlas)) return direction;

        // Check both frame existence AND animation registration
        const isPlayable = (d: Direction8): boolean => {
            const idx = this.pad3(pmdDirIndex(d));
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
        for (const d of PMD_DIRECTIONS) {
            if (isPlayable(d)) {
                return d;
            }
        }

        return direction; // Return original if nothing found
    }
}
