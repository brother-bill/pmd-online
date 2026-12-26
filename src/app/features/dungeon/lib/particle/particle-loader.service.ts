import { Injectable, inject, isDevMode } from '@angular/core';
import Phaser from 'phaser';
import { AssetService } from '../../../../core/services/asset.service';
import { DungeonConfig } from '../../../../shared/lib/floor-generator/tile-config';
import { foldSheetTexture } from '../../../../shared/lib/rendering/fold-sheet';
import { isDirection8, particleOrientation, travelDirection, type ParticleOrientation } from './particle-orientation';
import { EFFECT_DEPTH_OVER, EFFECT_DEPTH_UNDER } from './effect-depth';

/** The particle depth convention (`effect-depth.ts`), re-exported for the loader's callers. */
export { EFFECT_DEPTH_OVER, EFFECT_DEPTH_UNDER };

export interface ParticleSheet {
    key: string; // "Absorb.None"
    name: string; // "Absorb" — base name without suffix
    image: string; // "Absorb.None.png"
    json: string; // "Absorb.None.json"
    rows: number;
    frames_per_row: number;
    frame_width: number;
    frame_height: number;
    row_directions: string[]; // ["down", "down-left", ...]
    flip_hint: boolean;
}
export interface ParticleManifest {
    version: string;
    count: number;
    particles: ParticleSheet[];
}

/** Scene teardown is retryable, unlike a missing CDN asset. */
class ParticleLoadCancelled extends Error {}

/**
 * Stop a particle sprite's animation, if the sprite is still there to stop.
 *
 * A `ParticleInstance` is a CONTROLLER handed to a caller, and the caller is
 * allowed to outlive the sprite: Phaser tears the whole display list down on
 * scene shutdown (`BaseScene.cleanupScene` → `children.removeAll(true)`)
 * BEFORE the scene's own `onShutdown` teardown gets to call `stop()`.
 * `Sprite.preDestroy()` does `this.anims.destroy(); this.anims = undefined`,
 * so a bare `sprite.anims.stop()` in that window throws
 * "Cannot read properties of undefined (reading 'stop')" — out of the middle
 * of a teardown, which then never finishes and leaves everything after it
 * (an interior's Angular watcher, say) alive on a dead scene.
 *
 * `GameObject.destroy()` is already idempotent (`if (!this.scene) return`),
 * so the destroy half of `stop()` needed no such guard and gets none.
 */
function stopAnims(sprite: Phaser.GameObjects.Sprite): void {
    // Typed non-optional by Phaser; undefined in fact, once destroyed.
    const anims = sprite.anims as Phaser.Animations.AnimationState | undefined;
    anims?.stop();
}

/** A running particle with controls */
export interface ParticleInstance {
    sprite: Phaser.GameObjects.Sprite;
    /** stop animation; destroy sprite by default */
    stop(destroy?: boolean): void;
    /** resolves when this particle auto-completes (once/duration/tween), or when stop(true) called */
    whenComplete: Promise<void>;
}

@Injectable({ providedIn: 'root' })
export class ParticleLoaderService {
    private assets = inject(AssetService);

    private manifest?: ParticleManifest;
    private loaded = new Set<string>();
    /** Keys that 404'd — pay each missing asset once, never throw for it again. */
    private missing = new Set<string>();
    /** Keys already reported as unresolvable — one console line each, ever. */
    private reportedMissing = new Set<string>();

    preloadManifest(scene: Phaser.Scene): void {
        if (scene.cache.json.get('particle_manifest')) return;
        scene.load.json('particle_manifest', this.assets.getAssetUrl('particle/manifest.json'));
    }

    initFromCache(scene: Phaser.Scene): void {
        this.manifest = scene.cache.json.get('particle_manifest') as ParticleManifest;
    }

    list(): ParticleSheet[] {
        return this.manifest?.particles ?? [];
    }
    exists(key: string): boolean {
        return !!this.manifest?.particles.find(p => p.key === key);
    }

    /**
     * Resolve a short particle key (e.g. "Tackle") to a manifest key
     * (e.g. "Tackle.None" or "Bite.Dir8").
     * Tries exact match first, then common suffixes, then prefix match
     * for multi-part particles (e.g. "Petal_Dance" → "Petal_Dance_Back.None").
     * Returns null if no match found.
     */
    resolveParticleKey(shortKey: string): string | null {
        if (!this.manifest) return null;
        if (this.exists(shortKey)) return shortKey;

        const suffixes = ['.None', '.Dir8', '.Dir5', '.Dir2', '.Dir1', '.Flip'];
        for (const suffix of suffixes) {
            const candidate = shortKey + suffix;
            if (this.exists(candidate)) return candidate;
        }

        // Prefix match: pick first sub-particle (for multi-part like Petal_Dance_Back)
        const keys = this.resolveAllParticleKeys(shortKey);
        return keys.length > 0 ? keys[0] : null;
    }

    /**
     * The manifest's row for a short key, resolved as `resolveParticleKey`
     * resolves it, or null when the manifest is not in yet or has no such
     * sheet: what a three.js view plays (`ParticleFlipbook`), so a 3D room's
     * ambience is the very sheet the 2D room's is.
     */
    sheet(shortKey: string): ParticleSheet | null {
        const key = this.resolveParticleKey(shortKey);
        return key ? this.manifest?.particles.find(p => p.key === key) ?? null : null;
    }

    /**
     * Resolve all particle keys matching a short key prefix.
     * For multi-part particles (e.g. "Petal_Dance" has _Back, _Flower_Pink, etc.)
     * returns all matching manifest keys so they can be played together.
     */
    resolveAllParticleKeys(shortKey: string): string[] {
        if (!this.manifest) return [];

        const prefix = shortKey + '_';
        const suffixes = ['.None', '.Dir8', '.Dir5', '.Dir2', '.Dir1', '.Flip'];
        const results: string[] = [];

        for (const p of this.manifest.particles) {
            // Match entries whose name starts with the prefix (e.g. "Petal_Dance_Back")
            if (p.name === shortKey || p.name.startsWith(prefix)) {
                results.push(p.key);
            }
        }

        // If no direct name matches, try suffix-stripped matching
        if (results.length === 0) {
            for (const p of this.manifest.particles) {
                for (const suffix of suffixes) {
                    if (p.key === shortKey + suffix) {
                        results.push(p.key);
                    }
                }
            }
        }

        return results;
    }

    /**
     * The ONE resolution a play call should use: the move's own key if the
     * manifest has it, otherwise the move's TYPE burst (doc 30 §1.7).
     *
     * Both arms are tried against the manifest, so a rotted authored key and
     * a stale fallback table both degrade instead of throwing — `keys: []`
     * is the documented "render nothing" outcome, not an error.
     *
     * Only the primary key gets the multi-layer prefix treatment (Petal
     * Dance's five sheets). A fallback is a FULL manifest key on purpose
     * (`Mud.None`), because prefix-matching a bare `Mud` would fire five
     * unrelated layers — see type-particle-fallback.ts.
     */
    resolveKeysWithFallback(
        key: string,
        fallbackKey?: string,
    ): { keys: string[]; usedFallback: boolean } {
        const layers = this.resolveAllParticleKeys(key);
        if (layers.length > 0) return { keys: layers, usedFallback: false };

        const single = this.resolveParticleKey(key);
        if (single) return { keys: [single], usedFallback: false };

        this.reportMissingKey(key);
        const fallback = fallbackKey ? this.resolveParticleKey(fallbackKey) : null;
        return fallback ? { keys: [fallback], usedFallback: true } : { keys: [], usedFallback: false };
    }

    /**
     * One console line per unresolvable key, ever — the list of moves whose
     * art we still owe, gathered from real play so PMD_MOVE_OVERRIDES can
     * grow. Silenced in production: a player gets the fallback burst, not a
     * console full of our homework.
     */
    private reportMissingKey(key: string): void {
        if (this.reportedMissing.has(key)) return;
        this.reportedMissing.add(key);
        if (!isDevMode()) return;
        console.info(
            `[Particle] no sheet for "${key}" — using the type fallback. ` +
                'Add an authored particleKey in pmd-move-overrides.ts to fix it.',
        );
    }

    ensureLoaded(scene: Phaser.Scene, key: string): Promise<void> {
        if (scene.load?.state >= Phaser.Loader.LOADER_SHUTDOWN) {
            return Promise.reject(new ParticleLoadCancelled(`load cancelled: ${key}`));
        }
        if (this.loaded.has(key)) return Promise.resolve();

        const p = this.manifest?.particles.find(x => x.key === key);
        if (!p) return Promise.reject(new Error(`particle not found: ${key}`));

        const baseUrl = this.assets.getAssetUrl('particle/');
        return new Promise<void>((resolve, reject) => {
            let settled = false;
            // Only THIS key's failure rejects: several keys load in one
            // batch (a teammate's moveset preload), and one 404 among them
            // used to mark every sheet in the batch missing for good.
            const onError = (file: Phaser.Loader.File) => {
                if (file.key !== key) return;
                if (!settle()) return;
                reject(new Error(`load error: ${key}`));
            };
            const onShutdown = () => {
                if (!settle()) return;
                reject(new ParticleLoadCancelled(`load cancelled: ${key}`));
            };
            const onComplete = () => {
                if (!settle()) return;
                if (!scene.textures.exists(key)) {
                    reject(new Error(`atlas unavailable: ${key}`));
                    return;
                }
                // A strip over the GPU's texture limit draws as black squares.
                if (!foldSheetTexture(scene, p)) {
                    reject(new Error(`too large for this GPU: ${key}`));
                    return;
                }
                this.loaded.add(key);
                this.createAnimations(scene, p);
                resolve();
            };
            const settle = () => {
                if (settled) return false;
                settled = true;
                scene.load.off(Phaser.Loader.Events.FILE_LOAD_ERROR, onError);
                scene.load.off(Phaser.Loader.Events.COMPLETE, onComplete);
                scene.events.off(Phaser.Scenes.Events.SHUTDOWN, onShutdown);
                scene.events.off(Phaser.Scenes.Events.DESTROY, onShutdown);
                return true;
            };
            scene.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, onError);
            scene.load.once(Phaser.Loader.Events.COMPLETE, onComplete);
            scene.events.on(Phaser.Scenes.Events.SHUTDOWN, onShutdown);
            scene.events.on(Phaser.Scenes.Events.DESTROY, onShutdown);
            scene.load.atlas(key, baseUrl + p.image, baseUrl + p.json);
            scene.load.start();
        });
    }

    /**
     * Fetch every sheet a moveset can play, ahead of its first cast (doc 51
     * §2): a teammate's ghost arriving is the cue, so their first move on
     * our screen does not stall on a CDN fetch while its damage number is
     * already up. Resolution is `resolveKeysWithFallback`, the one a play
     * uses, so this fetches exactly what that play will ask for. A missing
     * sheet degrades the way a play's does — never a rejection.
     */
    async preloadMoves(
        scene: Phaser.Scene,
        moves: readonly { particleKey?: string; particleFallbackKey?: string }[],
    ): Promise<void> {
        const keys = new Set<string>();
        for (const move of moves) {
            if (!move.particleKey) continue;
            const resolved = this.resolveKeysWithFallback(move.particleKey, move.particleFallbackKey);
            for (const key of resolved.keys) keys.add(key);
        }
        await Promise.all([...keys].map(key => this.ensureLoadedSafe(scene, key)));
    }

    /** This key's atlas 404'd — the flag the asset gallery shows as "broken". */
    isMissing(key: string): boolean {
        return this.missing.has(key);
    }

    /**
     * Load for a play call: a missing asset (CDN 404) must degrade to
     * "no particle", never an unhandled rejection — a peer's attack replay
     * or combat VFX is fire-and-forget and a throw would surface as a page
     * error (and kill the caller's async chain).
     *
     * Public because the asset gallery (doc 30 §4) needs the ANSWER, not
     * just the degradation: it plays through `AppEvents.PLAY_PARTICLE` like
     * everything else, and that path deliberately cannot report a 404 back,
     * so the gallery pre-loads here and reads the boolean.
     */
    async ensureLoadedSafe(scene: Phaser.Scene, key: string): Promise<boolean> {
        if (this.missing.has(key)) return false;
        try {
            await this.ensureLoaded(scene, key);
            return true;
        } catch (error) {
            if (error instanceof ParticleLoadCancelled) return false;
            this.missing.add(key);
            console.debug(`[Particle] unavailable, skipping "${key}"`, error);
            return false;
        }
    }

    private createAnimations(scene: Phaser.Scene, p: ParticleSheet) {
        // One animation per row (direction), key: "particle:<key>:<dir>"
        for (let r = 0; r < p.rows; r++) {
            const dir = p.row_directions[r] ?? `row${r}`;
            const animKey = this.animKey(p.key, dir);
            if (scene.anims.exists(animKey)) continue;

            const frames = scene.anims.generateFrameNames(p.key, {
                prefix: `${p.key}_${r.toString().padStart(3, '0')}_`,
                start: 0,
                end: p.frames_per_row - 1,
                zeroPad: 3,
                suffix: '.png',
            });

            // IMPORTANT: Create as single-cycle by default (repeat: 0), 30 fps.
            // We'll override repeat per play call.
            scene.anims.create({
                key: animKey,
                frames,
                frameRate: 30,
                repeat: 0,
            });
        }
    }

    animKey(key: string, dir: string) {
        return `particle:${key}:${dir}`;
    }

    /**
     * Direction-aware anim resolution: non-directional sheets (.None — one
     * row) only register their own row direction, so asking for :up would
     * make Phaser warn "Missing animation" and skip the particle entirely.
     * Falls back to whatever row the sheet actually has.
     */
    private resolveAnim(scene: Phaser.Scene, key: string, dir: string): string {
        const exact = this.animKey(key, dir);
        if (scene.anims.exists(exact)) return exact;
        const sheet = this.manifest?.particles.find(x => x.key === key);
        for (const rowDir of sheet?.row_directions ?? []) {
            const candidate = this.animKey(key, rowDir);
            if (scene.anims.exists(candidate)) return candidate;
        }
        return this.animKey(key, 'down');
    }

    /**
     * The animation, mirror and rotation that face `key`'s art toward
     * `dir` (`particle-orientation.ts`): a `.Dir5` sheet facing right plays
     * its left row mirrored, a `.Dir1` sheet is turned onto the line. A
     * `dir` that is not a facing plays the art as it is.
     */
    private faced(scene: Phaser.Scene, key: string, dir: string): { anim: string } & Omit<ParticleOrientation, 'row'> {
        const facing = particleOrientation(key, isDirection8(dir) ? dir : 'down');
        return { anim: this.resolveAnim(scene, key, facing.row), flipX: facing.flipX, rotation: facing.rotation };
    }

    /** A particle sprite at `worldX, worldY`, centred and faced as `faced` says. */
    private addFacedSprite(
        scene: Phaser.Scene,
        key: string,
        worldX: number,
        worldY: number,
        dir: string,
        depth: number,
    ): { sprite: Phaser.GameObjects.Sprite; anim: string } {
        const { anim, flipX, rotation } = this.faced(scene, key, dir);
        const sprite = scene.add
            .sprite(worldX, worldY, key)
            .setOrigin(0.5, 0.5)
            .setDepth(depth)
            .setFlipX(flipX)
            .setRotation(rotation);
        return { sprite, anim };
    }

    /** Inert instance for unavailable particles — callers never special-case. */
    private noopInstance(scene: Phaser.Scene): ParticleInstance {
        const sprite = scene.add.sprite(-10000, -10000, '__DEFAULT').setVisible(false);
        sprite.destroy();
        return { sprite, stop: () => undefined, whenComplete: Promise.resolve() };
    }

    /** bare-bones spawn: loop until you stop it (returns controller) */
    async playLoopAt(
        scene: Phaser.Scene,
        key: string,
        worldX: number,
        worldY: number,
        dir = 'down',
    ): Promise<ParticleInstance> {
        if (!(await this.ensureLoadedSafe(scene, key))) return this.noopInstance(scene);
        const { sprite, anim } = this.addFacedSprite(scene, key, worldX, worldY, dir, EFFECT_DEPTH_OVER);

        let resolve!: () => void;
        const whenComplete = new Promise<void>(r => (resolve = r));

        // play infinite
        sprite.anims.play({ key: anim, repeat: -1, frameRate: 30 });
        // nothing fires automatically; you control stop()
        const stop = (destroy = true) => {
            stopAnims(sprite);
            if (destroy) sprite.destroy();
            resolve();
        };

        return { sprite, stop, whenComplete };
    }

    /** play exactly one full loop, then destroy automatically */
    async playOnceAt(
        scene: Phaser.Scene,
        key: string,
        worldX: number,
        worldY: number,
        dir = 'down',
    ): Promise<ParticleInstance> {
        if (!(await this.ensureLoadedSafe(scene, key))) return this.noopInstance(scene);
        const { sprite, anim } = this.addFacedSprite(scene, key, worldX, worldY, dir, EFFECT_DEPTH_OVER);

        let done = false;
        let resolve!: () => void;
        const whenComplete = new Promise<void>(r => (resolve = r));

        const onComplete = (
            _: Phaser.Animations.Animation,
            __: Phaser.Animations.AnimationFrame,
        ) => {
            if (done) return;
            done = true;
            sprite.off(Phaser.Animations.Events.ANIMATION_COMPLETE, onComplete);
            sprite.destroy();
            resolve();
        };

        sprite.on(Phaser.Animations.Events.ANIMATION_COMPLETE, onComplete);
        sprite.anims.play({ key: anim, repeat: 0, frameRate: 30 });

        const stop = (destroy = true) => {
            if (done) return;
            done = true;
            sprite.off(Phaser.Animations.Events.ANIMATION_COMPLETE, onComplete);
            stopAnims(sprite);
            if (destroy) sprite.destroy();
            resolve();
        };

        return { sprite, stop, whenComplete };
    }

    /** loop for a fixed duration (ms), then destroy */
    async playForAt(
        scene: Phaser.Scene,
        key: string,
        worldX: number,
        worldY: number,
        durationMs: number,
        dir = 'down',
    ): Promise<ParticleInstance> {
        if (!(await this.ensureLoadedSafe(scene, key))) return this.noopInstance(scene);
        const { sprite, anim } = this.addFacedSprite(scene, key, worldX, worldY, dir, EFFECT_DEPTH_OVER);

        let timer: Phaser.Time.TimerEvent | null = null;
        let resolve!: () => void;
        const whenComplete = new Promise<void>(r => (resolve = r));

        sprite.anims.play({ key: anim, repeat: -1, frameRate: 30 });

        const finish = () => {
            stopAnims(sprite);
            sprite.destroy();
            resolve();
        };

        timer = scene.time.addEvent({
            delay: Math.max(0, durationMs | 0),
            callback: finish,
            callbackScope: this,
            loop: false,
        });

        const stop = (destroy = true) => {
            if (timer) {
                timer.remove(false);
                timer = null;
            }
            stopAnims(sprite);
            if (destroy) sprite.destroy();
            resolve();
        };

        return { sprite, stop, whenComplete };
    }

    /**
     * Move to a destination (tween) while looping; stop + destroy on arrival.
     * speed: pixels/second (default 120). You can pass an explicit duration instead.
     */
    async playTo(
        scene: Phaser.Scene,
        key: string,
        fromX: number,
        fromY: number,
        toX: number,
        toY: number,
        opts?: {
            dir?: string;
            speed?: number;
            ease?: string;
            durationMs?: number;
        },
    ): Promise<ParticleInstance> {
        if (!(await this.ensureLoadedSafe(scene, key))) return this.noopInstance(scene);
        // A shot faces the way it flies: its own direction if the caller
        // gave one, else the line it is about to travel (a `.Dir1` jet is
        // turned onto it, a `.Dir8` shot plays that row).
        const dir = opts?.dir ?? travelDirection(fromX, fromY, toX, toY) ?? 'down';
        const { sprite, anim } = this.addFacedSprite(scene, key, fromX, fromY, dir, EFFECT_DEPTH_UNDER);

        let resolve!: () => void;
        const whenComplete = new Promise<void>(r => (resolve = r));

        sprite.anims.play({ key: anim, repeat: -1, frameRate: 30 });

        const dx = toX - fromX;
        const dy = toY - fromY;
        const dist = Math.hypot(dx, dy);
        const duration =
            opts?.durationMs ??
            (opts?.speed && opts.speed > 0 ? (dist / opts.speed) * 1000 : (dist / 120) * 1000);

        const halfTile = DungeonConfig.TILE.TILE_SIZE / 2;
        const tween = scene.tweens.add({
            targets: sprite,
            x: toX,
            y: toY,
            duration: Math.max(0, Math.round(duration)),
            ease: opts?.ease ?? 'Linear',
            onUpdate: () => {
                if (
                    sprite.depth !== EFFECT_DEPTH_OVER &&
                    Math.hypot(sprite.x - fromX, sprite.y - fromY) > halfTile
                ) {
                    sprite.setDepth(EFFECT_DEPTH_OVER);
                }
            },
            onComplete: () => {
                stopAnims(sprite);
                sprite.destroy();
                resolve();
            },
        });

        const stop = (destroy = true) => {
            tween.remove();
            stopAnims(sprite);
            if (destroy) sprite.destroy();
            resolve();
        };

        return { sprite, stop, whenComplete };
    }

    /** Legacy convenience: infinite loop spawn (returns the same controller as playLoopAt) */
    async playAt(
        scene: Phaser.Scene,
        key: string,
        worldX: number,
        worldY: number,
        dir = 'down',
    ): Promise<ParticleInstance> {
        return this.playLoopAt(scene, key, worldX, worldY, dir);
    }
}
