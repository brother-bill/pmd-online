import Phaser from 'phaser';
import { BALANCE } from '../../config/balance.config';
import { lightingAtTime, mixTint } from './lighting-clock';
import { acquireDuskTexture, acquireGlowTexture, acquireShadowTexture, acquireWindowTexture, lightingCache } from './lighting-textures';
import type { BakedTexture, ShadowTexture } from './lighting-textures';
import type {
    AuthoredNight, BuildingShadow, CornerTints, LightingFrame, LightingProfile, LightingRegistration, LightingRenderer,
    LightingSprite, LightingSurfaceDraw, LightingTarget, Point, TextureLease,
} from './lighting.types';
import { castShadowVector, sunShadowStrength } from './soft-shadow';

const controllers = new WeakMap<object, TownLighting>();
const managerHooks = new WeakSet<object>();
const crossfadeModes = new WeakMap<object, number>();
const config = BALANCE.lighting;

/** Add the dusk RGB contribution without changing the alpha established by the day draw.
 * Phaser 4.2's addBlendMode discards separate alpha factors, so append the documented
 * blend-parameter shape directly. One mode per renderer, not one per sprite/scene.
 */
export function lightingCrossfadeMode(scene: Phaser.Scene): number | null {
    const renderer = scene.game.renderer;
    if (!renderer || !('gl' in renderer)) return null;
    const cached = crossfadeModes.get(renderer);
    if (cached !== undefined) return cached;
    try {
        const gl = renderer.gl;
        const mode = renderer.blendModes.push({
            ...renderer.blendModes[Phaser.BlendModes.NORMAL],
            func: [gl.ONE, gl.ONE, gl.ZERO, gl.ONE],
        }) - 1;
        crossfadeModes.set(renderer, mode);
        return mode;
    } catch { return null; }
}

export function composeLightingTint(base: number, lighting: number): number {
    let result = 0;
    for (const shift of [16, 8, 0]) {
        result |= Math.round(((base >> shift) & 255) * ((lighting >> shift) & 255) / 255) << shift;
    }
    return result;
}
/** An actor's feet, as the shadow sees them: the same ellipse the static shadows draw. */
export function actorShadowFootprint(width: number, height: number, sides = 12): Point[] {
    return Array.from({ length: sides }, (_, i) => {
        const angle = (i / sides) * Math.PI * 2;
        return { x: Math.cos(angle) * width / 2, y: Math.sin(angle) * height / 2 };
    });
}
const actorShadowKey = (width: number, height: number): string => `__outdoor-actor-shadow:${width}x${height}`;
function tints(sprite: LightingSprite): CornerTints {
    return [sprite.tintTopLeft, sprite.tintTopRight, sprite.tintBottomLeft, sprite.tintBottomRight];
}
function applyTint(sprite: LightingSprite, base: CornerTints, tint: number, mode: number): void {
    const colours = base.map(colour => composeLightingTint(colour, tint)) as unknown as CornerTints;
    sprite.setTint(...colours).setTintMode(mode);
}
/**
 * Same animation frame and transforms; the source remains in its original display list.
 * `frame` defaults to the source's own name, which is right for a bake that cloned the
 * source's frames; an authored night sheet names its frames differently and passes the
 * mapped one.
 */
export function syncLightingDraw(
    source: LightingSprite, draw: Phaser.GameObjects.Image, frame = String(source.frame.name),
): void {
    // Texture.get(0) selects firstFrame, which is the whole baked atlas.
    // Animation frame zero must remain a named slice, just like frames 1–11.
    draw.setFrame(frame);
    draw.setPosition(source.x, source.y).setOrigin(source.originX, source.originY)
        .setScale(source.scaleX, source.scaleY).setRotation(source.rotation)
        .setFlip(source.flipX, source.flipY).setScrollFactor(source.scrollFactorX, source.scrollFactorY)
        .setDepth(source.depth).setVisible(source.visible);
}
/** How the day draw and an authored night draw share one dusk mix. */
export interface AuthoredNightBlend {
    /** Multiplier on the day draw's lit RGB. */
    readonly dayRgb: number;
    /** The night draw's alpha, as a share of the day draw's own. */
    readonly nightAlpha: number;
    /** True: the alpha-preserving RGB crossfade mode; false: a NORMAL draw. */
    readonly crossfade: boolean;
}
/**
 * The transition policy for an authored night pair. With the crossfade mode
 * the night's RGB fades in as the day's fades out and the day's alpha stays
 * the only alpha — the same mix the generated bake uses. Without it (a
 * renderer that refused the custom blend mode) a NORMAL night draw mid-fade
 * would composite twice over every edge, so the day holds until the night
 * endpoint and the mapped night frame is then drawn whole over it. The two
 * sheets share one alpha silhouette (accepted cell proof), so it covers the
 * day exactly: no additive halo, and never a blank house.
 */
export function authoredNightBlend(duskMix: number, crossfade: boolean): AuthoredNightBlend {
    const mix = Number.isFinite(duskMix) ? Math.max(0, Math.min(1, duskMix)) : 0;
    if (crossfade) return { dayRgb: 1 - mix, nightAlpha: mix, crossfade };
    return { dayRgb: 1, nightAlpha: mix >= 1 ? 1 : 0, crossfade };
}
/** The target's authored night, when its sheet is loaded and maps the frame on screen. */
function usableAuthoredNight(scene: Phaser.Scene, target: LightingTarget): AuthoredNight | undefined {
    const authored = target.authoredNight;
    if (!authored || target.kind !== 'surface' || !scene.textures.exists(authored.texture)) return undefined;
    const frame = authored.frameFor(String(target.sprite.frame.name));
    return frame && scene.textures.get(authored.texture).has(frame) ? authored : undefined;
}
interface StaticShadow {
    readonly def: BuildingShadow;
    image?: Phaser.GameObjects.Image;
    resource?: ShadowTexture;
}
interface TargetState {
    target: LightingTarget;
    base: CornerTints;
    mode: number;
    texture: Phaser.Textures.Texture;
    release: (() => void)[];
    dusk?: Phaser.GameObjects.Image;
    /** Set at registration only when usable; replaces the bake, masks and bloom. */
    authored?: AuthoredNight;
    night?: Phaser.GameObjects.Image;
    window?: Phaser.GameObjects.Image;
    windowResource?: BakedTexture;
    bloom?: Phaser.GameObjects.Image;
    shadow?: Phaser.GameObjects.Image;
    shadowResource?: ShadowTexture;
    dead: boolean;
    surfacePrepared?: boolean;
}
/**
 * Scene-owned, service-free renderer. Register only unparented world art; camera/UI never enter it.
 * Scene postupdate runs after animation/y-sort, and samples civil time afresh, never accumulating dt.
 * Call setBaseTint whenever gameplay changes a semantic tint. Alpha changes are observed each update.
 */
export class TownLighting implements LightingRenderer {
    private readonly targets = new Set<TargetState>();
    private readonly leases: TextureLease<BakedTexture | ShadowTexture>[] = [];
    private readonly pools: { sprite: Phaser.GameObjects.Image; strength: number }[] = [];
    private readonly staticShadows: StaticShadow[] = [];
    private dead = false;
    private sleeping = false;
    private frame: LightingFrame;
    private readonly crossfadeMode: number | null;
    private readonly tick = (): void => this.update(lightingAtTime(this.now(), this.profile));
    private readonly sleep = (): void => this.suspend();
    private readonly wake = (): void => this.resume();
    private readonly shutdown = (): void => this.destroy();

    constructor(
        private readonly scene: Phaser.Scene,
        private readonly profile: LightingProfile = {},
        private readonly now: () => Date = () => new Date(),
    ) {
        if (controllers.has(scene)) throw new Error('An outdoor lighting controller already owns this scene');
        controllers.set(scene, this);
        this.frame = lightingAtTime(now(), profile);
        this.crossfadeMode = lightingCrossfadeMode(scene);
        if (!managerHooks.has(scene.textures)) {
            managerHooks.add(scene.textures);
            const textures = scene.textures;
            scene.game.events.once(Phaser.Core.Events.DESTROY, () => lightingCache(textures).destroy());
        }
        scene.events.on(Phaser.Scenes.Events.POST_UPDATE, this.tick);
        scene.events.on(Phaser.Scenes.Events.SLEEP, this.sleep);
        scene.events.on(Phaser.Scenes.Events.PAUSE, this.sleep);
        scene.events.on(Phaser.Scenes.Events.WAKE, this.wake);
        scene.events.on(Phaser.Scenes.Events.RESUME, this.wake);
        scene.events.once(Phaser.Scenes.Events.SHUTDOWN, this.shutdown);
        scene.events.once(Phaser.Scenes.Events.DESTROY, this.shutdown);
        scene.game.events.on(Phaser.Core.Events.FOCUS, this.tick);
        scene.game.events.on(Phaser.Core.Events.VISIBLE, this.tick);
        for (const def of profile.buildingShadows ?? []) {
            // Keyed on the authored footprint, so a revisit reuses the bake.
            const lease = acquireShadowTexture(scene.textures, def, def.points, def.height, true);
            const shadow: StaticShadow = { def };
            this.leases.push(lease);
            this.staticShadows.push(shadow);
            void lease.ready.then(resource => {
                if (!resource || this.dead) return;
                try {
                    shadow.image = scene.add.image(resource.x, resource.y, resource.texture.key, '__BASE')
                        .setOrigin(0).setDepth(def.depth).setVisible(false);
                    shadow.resource = resource;
                    this.update(this.frame);
                } catch { shadow.image?.destroy(); shadow.image = undefined; lease.release(); }
            });
        }
        if (profile.pools?.length) {
            const lease = acquireGlowTexture(scene.textures);
            this.leases.push(lease);
            void lease.ready.then(resource => {
                if (!resource || this.dead) return;
                try {
                    for (const pool of profile.pools ?? []) {
                        const sprite = scene.add.image(pool.x, pool.y, resource.texture.key, '__BASE')
                            .setDisplaySize(pool.width ?? config.glow.poolWidth, pool.height ?? config.glow.poolHeight)
                            .setDepth(pool.depth).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
                        this.pools.push({ sprite, strength: pool.strength ?? 1 });
                    }
                    this.update(this.frame);
                } catch {
                    for (const pool of this.pools) pool.sprite.destroy();
                    this.pools.length = 0;
                    lease.release();
                }
            });
        }
        this.update(this.frame);
    }

    register(target: LightingTarget): LightingRegistration {
        if (this.dead) return inertRegistration();
        if (target.sprite.parentContainer) throw new Error('Lighting targets must remain in the world display list');
        if ([...this.targets].some(state => state.target.sprite === target.sprite)) throw new Error('Lighting target already registered');
        const sprite = target.sprite;
        const state: TargetState = { target, base: tints(sprite), mode: sprite.tintMode,
            texture: sprite.texture, release: [], dead: false, authored: usableAuthoredNight(this.scene, target) };
        this.targets.add(state);
        const destroy = (): void => this.remove(state);
        sprite.once(Phaser.GameObjects.Events.DESTROY, destroy);
        state.release.push(() => sprite.off(Phaser.GameObjects.Events.DESTROY, destroy));
        if (target.projectedShadow) {
            const { actorWidth: w, actorHeight: h } = config.shadows;
            const lease = acquireShadowTexture(this.scene.textures, actorShadowKey(w, h), actorShadowFootprint(w, h), 1, false);
            state.release.push(() => lease.release());
            void lease.ready.then(resource => {
                if (!resource || state.dead || this.dead) { lease.release(); return; }
                try {
                    state.shadow = this.scene.add.image(sprite.x, sprite.y, resource.texture.key, '__BASE').setOrigin(0).setVisible(false);
                    state.shadowResource = resource;
                } catch { state.shadow?.destroy(); state.shadow = undefined; lease.release(); }
                if (!this.sleeping) this.renderTarget(state);
            });
        }
        if (target.emissive && target.lightDepth !== undefined && !state.authored) {
            this.use(state, acquireGlowTexture(this.scene.textures), resource => {
                const style = target.bloom;
                const bloom = this.scene.add.image(sprite.x, sprite.y, resource.texture.key, '__BASE')
                    .setDisplaySize(style?.width ?? config.glow.bloomWidth, style?.height ?? config.glow.bloomHeight)
                    .setDepth(target.lightDepth ?? sprite.depth).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
                // A fill keeps the glow's falloff (its alpha) and swaps its warm RGB for the target's.
                if (style?.color !== undefined) bloom.setTint(style.color).setTintMode(Phaser.TintModes.FILL);
                state.bloom = bloom;
            });
        }
        this.renderTarget(state);
        return {
            setBaseTint: (tint, mode = state.mode) => {
                if (state.dead) return;
                state.base = typeof tint === 'number' ? [tint, tint, tint, tint] : tint;
                state.mode = mode;
                if (this.sleeping) applyTint(sprite, state.base, 0xffffff, mode);
                else this.renderTarget(state);
            },
            destroy,
        };
    }
    /** Every live surface's day draw and its night twin, in registration order (a probe's read). */
    surfaceDraws(): LightingSurfaceDraw[] {
        return [...this.targets].filter(state => state.target.kind === 'surface' && !state.dead)
            .map(state => {
                const night = state.dusk ?? state.night;
                return night ? { day: state.target.sprite, night } : { day: state.target.sprite };
            });
    }
    private use(state: TargetState, lease: TextureLease<BakedTexture>, accept: (resource: BakedTexture) => void): void {
        state.release.push(() => lease.release());
        void lease.ready.then(resource => {
            if (!resource || state.dead || this.dead || state.target.sprite.texture !== state.texture) {
                lease.release();
                return;
            }
            try { accept(resource); }
            catch {
                state.dusk?.destroy(); state.dusk = undefined;
                state.window?.destroy(); state.window = undefined;
                state.bloom?.destroy(); state.bloom = undefined;
                lease.release(); // Allocation failure leaves the original art usable with composed tint.
            }
            if (!this.sleeping) this.renderTarget(state);
        });
    }
    private prepareSurface(state: TargetState): void {
        // One attempt per target, including failed/budget-refused allocations.
        // Keep leases across toggles; removal/shutdown remains their sole owner.
        state.surfacePrepared = true;
        if (state.authored) {
            // The art carries its own night palette and lit openings: no dusk bake,
            // no window mask, no readback. The sheet is the loader's; only the draw is ours.
            try {
                state.night = this.scene.add.image(0, 0, state.authored.texture,
                    state.authored.frameFor(String(state.target.sprite.frame.name))).setAlpha(0).setVisible(false);
                this.scene.children.moveAbove(state.night, state.target.sprite);
            } catch { state.night?.destroy(); state.night = undefined; }
            return;
        }
        if (this.crossfadeMode !== null) this.use(state, acquireDuskTexture(this.scene.textures, state.texture), resource => {
            state.dusk = this.scene.add.image(0, 0, resource.texture.key, '__BASE').setAlpha(0)
                .setBlendMode(this.crossfadeMode ?? Phaser.BlendModes.NORMAL);
            // Equal depth preserves the source's y-band. Put the paired draw immediately above its owner.
            this.scene.children.moveAbove(state.dusk, state.target.sprite);
        });
        const target = state.target;
        if (target.windows?.length && target.emissionDepth !== undefined) {
            this.use(state, acquireWindowTexture(this.scene.textures, state.texture, target.windows), resource => {
                state.windowResource = resource;
                state.window = this.scene.add.image(0, 0, resource.texture.key, '__BASE')
                    .setOrigin(0).setDepth(target.emissionDepth ?? target.sprite.depth).setAlpha(0);
            });
        }
    }
    update(frame: LightingFrame): void {
        if (this.dead) return;
        // A caller may supply frames directly; profile overrides still apply to that path.
        const timed = this.profile.alwaysDaytime ? lightingAtTime(this.now(), this.profile)
            : this.profile.reducedMotion ? { ...frame, lightModulation: 1 } : frame;
        // A light map IS the night (its ambient is this frame's tint and
        // grade, over everything): no tint, no grade, no dusk bake and no
        // window glow here. Sun shadows still fade out with the evening.
        this.frame = this.profile.lightMap
            ? { ...timed, tint: 0xffffff, duskMix: 0, emissiveStrength: 0, nightStrength: Math.max(timed.nightStrength, timed.duskMix) }
            : timed;
        if (this.sleeping) return;
        for (const state of this.targets) this.renderTarget(state);
        const emission = this.frame.emissiveStrength * this.frame.lightModulation;
        for (const pool of this.pools) pool.sprite.setAlpha(emission * pool.strength);
        const sun = sunShadowStrength(this.frame);
        for (const { def, image, resource } of this.staticShadows) {
            if (!image || !resource) continue;
            const vector = castShadowVector(this.frame.shadow, def.height);
            const lit = sun > 0 && (vector.x !== 0 || vector.y !== 0);
            if (lit) resource.draw(vector);
            image.setVisible(lit).setAlpha(lit ? sun : 0);
        }
    }
    private renderTarget(state: TargetState): void {
        const { sprite } = state.target;
        if (state.dead || this.sleeping) return;
        if (state.target.kind === 'surface' && !state.surfacePrepared && !this.profile.alwaysDaytime && !this.profile.lightMap
            && sprite.texture === state.texture) this.prepareSurface(state);
        const frame = this.frame;
        const grade = mixTint(0xffffff, config.grade.actorTint, frame.duskMix);
        const tint = composeLightingTint(frame.tint, grade);
        const paired = state.dusk && sprite.texture === state.texture && state.dusk.texture.has(sprite.frame.name)
            && sprite.blendMode === Phaser.BlendModes.NORMAL
            && (state.mode === Phaser.TintModes.MULTIPLY || state.mode === Phaser.TintModes.FILL);
        if (state.authored) {
            this.renderAuthored(state, state.authored, tint);
        } else if (paired && state.dusk) {
            syncLightingDraw(sprite, state.dusk);
            // Keep source alpha exactly intact; only its RGB contribution fades.
            applyTint(sprite, state.base, mixTint(0x000000, frame.tint, 1 - frame.duskMix), state.mode);
            applyTint(state.dusk, state.base, frame.tint, state.mode);
            state.dusk.setAlpha(sprite.alpha * frame.duskMix);
            this.scene.children.moveAbove(state.dusk, sprite);
        } else {
            state.dusk?.setVisible(false);
            applyTint(sprite, state.base, tint, state.mode);
        }
        const emission = frame.emissiveStrength * frame.lightModulation * sprite.alpha;
        if (state.window && state.windowResource) {
            // Authored openings address the base painting, not arbitrary animation/atlas slices.
            const visible = sprite.visible && sprite.texture === state.texture && sprite.frame.name === '__BASE';
            const resource = state.windowResource;
            const sx = sprite.scaleX * (sprite.flipX ? -1 : 1), sy = sprite.scaleY * (sprite.flipY ? -1 : 1);
            const x = (resource.x - sprite.width * (sprite.flipX ? 1 - sprite.originX : sprite.originX)) * sx;
            const y = (resource.y - sprite.height * (sprite.flipY ? 1 - sprite.originY : sprite.originY)) * sy;
            const cos = Math.cos(sprite.rotation), sin = Math.sin(sprite.rotation);
            state.window.setPosition(sprite.x + x * cos - y * sin, sprite.y + x * sin + y * cos)
                .setScale(sx, sy).setRotation(sprite.rotation).setVisible(visible).setAlpha(emission)
                .setScrollFactor(sprite.scrollFactorX, sprite.scrollFactorY);
        }
        const bloom = state.target.bloom;
        state.bloom?.setPosition(sprite.x, sprite.y - (bloom?.lift ?? 0)).setVisible(sprite.visible)
            .setAlpha(bloom?.steady ? frame.emissiveStrength * sprite.alpha : emission)
            .setScrollFactor(sprite.scrollFactorX, sprite.scrollFactorY);
        if (state.shadow && state.shadowResource) {
            // The feet's ellipse cast along the same capped vector as the buildings,
            // feathered and faded with them; the existing static shadow is untouched.
            const vector = castShadowVector(frame.shadow, 1);
            const sun = sunShadowStrength(frame);
            const lit = sprite.visible && sun > 0 && (vector.x !== 0 || vector.y !== 0);
            if (lit) state.shadowResource.draw(vector);
            const sx = Math.abs(sprite.scaleX), sy = Math.abs(sprite.scaleY);
            state.shadow.setPosition(sprite.x + state.shadowResource.x * sx, sprite.y + state.shadowResource.y * sy)
                .setScale(sx, sy).setDepth(sprite.depth).setVisible(lit).setAlpha(lit ? sun * sprite.alpha : 0)
                .setScrollFactor(sprite.scrollFactorX, sprite.scrollFactorY);
            if (lit) this.scene.children.moveBelow(state.shadow, sprite);
        }
    }
    /**
     * The authored pair: the day frame on screen mapped to its night twin by
     * row and column, never by name. Its night palette is the art's own, so
     * the night draw carries only the semantic tint — no grade, no ambient
     * multiply on top of a palette already authored for the dark.
     */
    private renderAuthored(state: TargetState, authored: AuthoredNight, tint: number): void {
        const { sprite } = state.target;
        const night = state.night;
        const name = night && sprite.texture === state.texture ? authored.frameFor(String(sprite.frame.name)) : undefined;
        const paired = night && name !== undefined && night.texture.has(name)
            && sprite.blendMode === Phaser.BlendModes.NORMAL
            && (state.mode === Phaser.TintModes.MULTIPLY || state.mode === Phaser.TintModes.FILL);
        if (!paired || !night || name === undefined) {
            night?.setVisible(false);
            applyTint(sprite, state.base, tint, state.mode);
            return;
        }
        const blend = authoredNightBlend(this.frame.duskMix, this.crossfadeMode !== null);
        syncLightingDraw(sprite, night, name);
        if (blend.crossfade) {
            applyTint(sprite, state.base, mixTint(0x000000, this.frame.tint, blend.dayRgb), state.mode);
            night.setBlendMode(this.crossfadeMode ?? Phaser.BlendModes.NORMAL);
        } else {
            applyTint(sprite, state.base, tint, state.mode);
            night.setBlendMode(Phaser.BlendModes.NORMAL);
            if (blend.nightAlpha === 0) night.setVisible(false);
        }
        applyTint(night, state.base, 0xffffff, state.mode);
        night.setAlpha(sprite.alpha * blend.nightAlpha);
        this.scene.children.moveAbove(night, sprite);
    }
    private restore(state: TargetState): void {
        const sprite = state.target.sprite;
        applyTint(sprite, state.base, 0xffffff, state.mode);
    }
    suspend(): void {
        if (this.dead || this.sleeping) return;
        this.sleeping = true;
        for (const state of this.targets) {
            this.restore(state);
            state.dusk?.setVisible(false); state.night?.setVisible(false); state.window?.setVisible(false);
            state.bloom?.setVisible(false); state.shadow?.setVisible(false);
        }
        for (const pool of this.pools) pool.sprite.setAlpha(0);
        for (const shadow of this.staticShadows) shadow.image?.setVisible(false);
    }
    resume(): void { if (!this.dead) { this.sleeping = false; this.tick(); } }
    private remove(state: TargetState): void {
        if (state.dead) return;
        state.dead = true;
        this.restore(state);
        state.dusk?.destroy(); state.night?.destroy(); state.window?.destroy(); state.bloom?.destroy(); state.shadow?.destroy();
        for (const release of state.release) release();
        this.targets.delete(state);
    }
    destroy(): void {
        if (this.dead) return;
        this.dead = true;
        for (const state of this.targets) this.remove(state);
        for (const pool of this.pools) pool.sprite.destroy();
        for (const shadow of this.staticShadows) shadow.image?.destroy();
        for (const lease of this.leases) lease.release();
        const events = this.scene.events;
        events.off(Phaser.Scenes.Events.POST_UPDATE, this.tick);
        events.off(Phaser.Scenes.Events.SLEEP, this.sleep); events.off(Phaser.Scenes.Events.PAUSE, this.sleep);
        events.off(Phaser.Scenes.Events.WAKE, this.wake); events.off(Phaser.Scenes.Events.RESUME, this.wake);
        events.off(Phaser.Scenes.Events.SHUTDOWN, this.shutdown); events.off(Phaser.Scenes.Events.DESTROY, this.shutdown);
        this.scene.game.events.off(Phaser.Core.Events.FOCUS, this.tick);
        this.scene.game.events.off(Phaser.Core.Events.VISIBLE, this.tick);
        if (controllers.get(this.scene) === this) controllers.delete(this.scene);
    }
}
function inertRegistration(): LightingRegistration { return { setBaseTint: () => {}, destroy: () => {} }; }
/** Shared Pokémon helpers call this without importing any outdoor/core scene or Angular service. */
export function registerOutdoorPokemon(scene: object, sprite: LightingSprite, options: Omit<LightingTarget, 'sprite' | 'kind'> = {}): LightingRegistration {
    return controllers.get(scene)?.register({ ...options, sprite, kind: 'actor' }) ?? inertRegistration();
}
