// PokemonSpriteManager.ts (updated sections)
import type { Scene } from 'phaser';
import { queueSpriteResource } from './sprite-request-policy';
import type { SpriteResourceRequest } from './sprite-request-policy';
import { hasLiveAnimationFrames } from './animation-lifetime';
import { spriteLoadMeter } from '../sprites/sprite-load-meter';
import { ANIMATION_FALLBACKS } from '../../config/sprite-animation-sets';
import { dollAnimationsOf } from '../../config/substitute-art';
import { SUBSTITUTE_SPRITE_ID, SUBSTITUTE_VARIANT_ID } from '../sprites/substitute-doll';
import type { AccessoryCell, OffsetData } from '../sprites/accessory-pose';
import { pmdDirIndex } from '../grid/grid-util';
import type { Direction8 } from '../../types/grid';
import { baseVariantId, drawnVariantId, manifestVariants } from '../sprites/sprite-variant';
import type { SpriteVariant } from '../sprites/sprite-variant';
import type { SpriteFaultReason } from './sprite-fallback';
import type { PokemonVariant, AnimationMetadata, PokemonManifest } from '../../types/sprite-manifest';
import { isLoopingAnimation } from './looping-animation';
import { loadedAtlasFrames, sheetDirections } from './sheet-directions';
import { isSpotSeed } from '../sprites/spot-seed';
import { foldAtlasTexture } from '../rendering/fold-sheet';
import { removeAnimation } from '../rendering/remove-animation';
import { keepShadowMarks } from './shadow-art';
import { nextPaintTask, paintSpottedAtlas, spindaCoatOfVariant, spottedAtlasKey, stockAtlasKey } from './spotted-atlas';

// The looping rule lives in its own Phaser-free file, so a 3D chunk reads it too.
export { isLoopingAnimation };

/**
 * The Substitute doll's coat as a variant of another sprite's manifest: the
 * one that plays the animations this sprite has none of (`borrowDoll`).
 */
const DOLL_VARIANT = 'substitute';

export class PokemonSpriteManager {
    // IDs are local to a scene; the WeakMap never owns a scene's lifetime.
    private static readonly diagnosticIds = new WeakMap<object, number>();
    private readonly diagnosticId: number;
    private readonly diagnosticVisit?: number;
    private diagnosticPass = 0;
    private readonly diagnosticPasses = new Map<number, { phase: string; variant: string }>();
    private manifestQueued = false;

    /** Copies only scalar ownership state, never loader/File references. */
    debugLoadSnapshot() {
        return {
            manager: this.diagnosticId, species: this.pokemonId,
            visit: this.diagnosticVisit, destroyed: this.destroyed,
            manifestKey: this.getManifestKey(),
            phase: this.diagnosticPasses.size ? 'manager passes' :
                this.manifestMissing ? 'manifest missing' : this.manifest ? 'initialized' : this.manifestQueued ? 'manifest wait' : 'not started',
            outstanding: [...this.diagnosticPasses].slice(0, 24).map(([id, pass]) => ({ id, ...pass })),
            outstandingTruncated: Math.max(0, this.diagnosticPasses.size - 24),
        };
    }

    private reportDiagnostic(): void {
        this.scene.events?.emit?.('debug-sprite-ownership');
    }

    private scene: Scene;
    private pokemonId: string;
    private currentVariant: string;
    private manifest: PokemonManifest | null = null;
    private loadedVariants = new Set<string>();
    private baseUrl: string;
    private animationData: Record<string, any> = {};
    private onVariantChangeCallbacks: ((variant: string) => void)[] = [];
    /** `initialize`'s coat, as asked (`getRequestedVariant`). */
    private requestedVariant: SpriteVariant | undefined;
    /**
     * A Spinda's spot seed (`SpriteVariant.spots`, doc 94 §7), set by
     * `initialize`, or undefined for the stock art. With one, each Anim atlas
     * still loads under its plain key, and the body draws from a painted copy
     * of it (`spottedAtlasKey`, `afterSpots`); shadows and offsets stay the
     * stock atlas's, shared with the plain coat.
     */
    private spots: number | undefined;
    private readonly resolveUrl: (rel: string) => string;
    private readonly baseRel: string;
    /**
     * The animation names this manager is scoped to, or undefined for "all
     * of them". `loadAnimations()` widens it, so a variant switch after an
     * on-demand upgrade re-loads the upgraded set rather than the original
     * one.
     */
    private scopedAnimations?: Set<string>;
    /** Animation names queued per variant, so an upgrade only adds the gaps. */
    private readonly queuedAnimations = new Map<string, Set<string>>();
    /** In-flight upgrades keyed `<variantId>:<animName>` (see loadAnimations). */
    private readonly pendingAnimations = new Map<string, Promise<void>>();
    /**
     * Borrowed animations: variant id → the variant whose sheets draw the
     * animations it has none of. Set for a LOOK (a recolor, `SpriteVariant.look`):
     * SpriteCollab draws many alts with only some of the base's animations
     * (owner 2026-12-19: "expect partial animation sets"), so each one the
     * alt lacks is drawn from the coat it would wear without the look, per
     * animation, instead of falling back to another animation. The borrowed
     * sheet keeps its source's texture keys, so a base-coat manager and this
     * one share one download and one hold count.
     */
    private readonly borrowFrom = new Map<string, string>();
    /**
     * Phaser resources this manager put into the game-wide caches, as
     * `<kind>:<key>` (see `hold`/`destroy`). Tracked because Phaser's
     * texture, JSON, XML and animation managers belong to the GAME, not to
     * a scene: nothing a sprite load puts there is freed by a scene
     * shutdown, so a manager that is evicted has to give them back itself.
     */
    private readonly held = new Set<string>();
    /**
     * Live holders per key, across every manager in ONE game.
     *
     * Managers of one species share keys by construction — the narrowed
     * enemy manager and the boss's Idle/Walk cutscene stand-in both hold
     * `Walk_Anim_0144_0000`, which is exactly why Phaser's loader skips the
     * second download. So a key is only really removed when its LAST holder
     * is destroyed; anything else would blank a sprite that is still on
     * screen.
     *
     * The SCOPE matters as much as the count, hence the WeakMap. These keys
     * are not unique to a process: two Phaser games (a `phaser-game`
     * component re-created, or the fake scene each spec builds its cast on)
     * hold `Walk_Anim_0025_0000` in two unrelated registries. A count kept
     * per process lets a live manager in one game veto eviction in the
     * other — the key is decremented to 1 instead of 0, nothing is freed,
     * and the atlas is pinned for as long as the process lives, which is the
     * exact accumulation this refcount exists to prevent. So the counts hang
     * off the registry they count into. `scene.textures` identifies it:
     * Phaser gives one TextureManager per GAME (shared by every scene in
     * it), and the animation and cache registries a manager writes to are
     * that same game's, so they live and die with it.
     */
    private static readonly refCounts = new WeakMap<object, Map<string, number>>();
    /** This manager's registry's holder counts — see `refCounts`. */
    private readonly counts: Map<string, number>;
    /** Eviction waits for active loader passes before relinquishing their warm art. */
    private activeLoads = 0;
    private drainingResources = 0;
    private readonly cancellation = new AbortController();
    private manifestRequest?: SpriteResourceRequest;
    private manifestLoad?: Promise<void>;
    /**
     * The requests the next `runLoad` pass waits on: a `required` one must
     * arrive, an `awaited` one only has to settle either way (a spotted
     * Spinda's offsets, which its painting reads but which may be missing).
     */
    private queuedRequests: { request: SpriteResourceRequest; required: boolean; awaited?: boolean }[] = [];
    private destroyed = false;
    /**
     * Set by `lockToOwner`: this manager has ONE owner (the loader's cache),
     * and a `destroy()` from anyone else does nothing. See `lockToOwner`.
     */
    private ownerLocked = false;
    /** Set when `initialize()` found no manifest — a 404, not "not yet". */
    private manifestMissing = false;

    constructor(
        scene: Scene,
        pokemonId: string,
        opts?: { resolveUrl?: (rel: string) => string; animations?: readonly string[] },
    ) {
        this.scene = scene;
        this.diagnosticId = (PokemonSpriteManager.diagnosticIds.get(scene) ?? 0) + 1;
        PokemonSpriteManager.diagnosticIds.set(scene, this.diagnosticId);
        this.diagnosticVisit = (scene as Scene & { debugLifecycleVisit?: number }).debugLifecycleVisit;
        this.counts = PokemonSpriteManager.countsFor(scene);
        this.pokemonId = pokemonId.padStart(4, '0');
        this.baseRel = `sprites/${this.pokemonId}/`;
        this.baseUrl = this.baseRel;
        this.currentVariant = '0000';
        this.resolveUrl = opts?.resolveUrl ?? (rel => rel);
        this.scopedAnimations = opts?.animations ? new Set(opts.animations) : undefined;
    }

    /** The padded 4-digit sprite id this manager loads (`sprites/<id>/`). */
    getPokemonId(): string {
        return this.pokemonId;
    }

    /**
     * Why this manager cannot draw, or undefined when it can — or simply has
     * not finished loading yet, which is not a fault. `PMDAnimationDriver`
     * reads this once per play and falls back (sprite-fallback.ts) instead
     * of reading through a manager that will never hold its art.
     */
    fault(): SpriteFaultReason | undefined {
        if (this.destroyed) return 'destroyed-manager';
        if (this.manifestMissing) return 'manifest-missing';
        if (this.manifest && !this.manifest.variants[this.currentVariant]) return 'missing-variant';
        return undefined;
    }

    /** Initialised: the current variant's load has completed. */
    isReady(): boolean {
        return !this.destroyed && !!this.manifest && this.loadedVariants.has(this.currentVariant);
    }

    /**
     * The coat this manager was initialized for (shiny, mega, a fixed
     * variant, an arrived form), whatever the CDN had of it: what the body
     * IS, for the face that speaks for it (`portraitCoatOf`).
     */
    getRequestedVariant(): SpriteVariant | undefined {
        return this.requestedVariant;
    }

    /** The manifest KEY of the variant being drawn ('0000', '0000/0001'…). */
    getCurrentVariantId(): string {
        return this.currentVariant;
    }

    /**
     * The manifest's default (base) variant, once the manifest is known —
     * or its first variant when the default has no art (`baseVariantId`:
     * Gimmighoul 0999 and four more name a default they do not carry).
     */
    getDefaultVariantId(): string | undefined {
        const manifest = this.manifest;
        if (!manifest) return undefined;
        return baseVariantId(manifest) ?? manifest.default_variant;
    }

    /**
     * A new, unloaded manager on the same scene and URL joiner — for a
     * fallback that must not reuse this one (it was destroyed, or it is a
     * different species). `animations` defaults to this manager's scope.
     */
    sibling(pokemonId: string, animations?: readonly string[]): PokemonSpriteManager {
        return new PokemonSpriteManager(this.scene, pokemonId, {
            resolveUrl: this.resolveUrl,
            animations:
                animations ?? (this.scopedAnimations ? [...this.scopedAnimations] : undefined),
        });
    }

    /**
     * The whole standalone load — manifest, loader pass, first variant — for
     * a manager no loader service set up. Rejects when the manifest does not
     * arrive, like `initialize()`.
     */
    async loadStandalone(variant?: SpriteVariant): Promise<void> {
        await this.loadManifest();
        await this.initialize(variant);
    }

    /**
     * The manifest as loaded, or null before `initialize()` read it (or when
     * it 404'd). For the sprite viewer, which lists what it declares; a
     * render path asks the narrower getters below.
     */
    getManifest(): Readonly<PokemonManifest> | null {
        return this.manifest;
    }

    /** Manifest species name — for dev diagnostics, not for display. */
    getSpeciesLabel(): string {
        return this.manifest?.name ?? this.pokemonId;
    }

    /**
     * The animation names this manager has queued for a variant — what a
     * narrowed load actually asked for, including on-demand upgrades.
     * Unlike `getAnimationNames()` this does not depend on textures having
     * finished loading, so it is what a "you asked for X, I hold Y" dev
     * warning should print.
     */
    getRequestedAnimationNames(variantId?: string): string[] {
        return [...(this.queuedAnimations.get(variantId ?? this.currentVariant) ?? [])];
    }

    /**
     * An animation's frame cell, `[width, height]` px, as the manifest lists
     * it; null when the variant has no such animation. Every frame of it is
     * drawn inside this cell, centred on the sprite.
     */
    getFrameSize(animName: string, variantId?: string): [number, number] | null {
        const anim = this.animEntry(variantId ?? this.currentVariant, animName);
        return anim?.frame_width && anim.frame_height ? [anim.frame_width, anim.frame_height] : null;
    }

    /** True when the variant's manifest lists the animation at all. */
    hasAnimationInManifest(animName: string, variantId?: string): boolean {
        return !!this.animEntry(variantId ?? this.currentVariant, animName);
    }

    /** Queuing is not success: failed or evicted atlases must be loadable again. */
    hasAnimationLoaded(animName: string, variantId = this.currentVariant): boolean {
        const source = this.animSource(variantId, animName);
        const files = this.animEntry(variantId, animName)?.files;
        return !!files?.Anim && this.scene.textures.exists(this.bodyKey(animName, source)) &&
            (!files.Shadow || this.scene.textures.exists(this.getShadowKey(animName, source)));
    }

    /**
     * The variant whose sheet draws `animName` for `variantId`: its own when
     * it has one, else the variant it borrows from (`borrowFrom`) when THAT
     * has one, else itself (nothing to draw, as before).
     */
    private animSource(variantId: string, animName: string): string {
        if (this.manifest?.variants[variantId]?.animations[animName]) return variantId;
        const from = this.borrowFrom.get(variantId);
        return from && this.manifest?.variants[from]?.animations[animName] ? from : variantId;
    }

    /** `animName`'s manifest entry for `variantId`, its own or borrowed (`animSource`). */
    private animEntry(variantId: string, animName: string): AnimationMetadata | undefined {
        return this.manifest?.variants[this.animSource(variantId, animName)]?.animations[animName];
    }

    /** Every animation `variantId` can draw: its own in manifest order, then the borrowed. */
    private animNames(variantId: string): string[] {
        const own = Object.keys(this.manifest?.variants[variantId]?.animations ?? {});
        const from = this.borrowFrom.get(variantId);
        const borrowed = from ? Object.keys(this.manifest?.variants[from]?.animations ?? {}) : [];
        return [...own, ...borrowed.filter(name => !own.includes(name))];
    }

    /** The animations `variantId` draws from another variant's sheets (`borrowFrom`), for diagnostics. */
    getBorrowedAnimationNames(variantId = this.currentVariant): string[] {
        return this.animNames(variantId).filter(name => this.animSource(variantId, name) !== variantId);
    }

    preloadManifest(): void {
        this.manifestQueued = true;
        const manifestKey = this.getManifestKey();
        this.hold('json', manifestKey);
        this.manifestRequest ??= this.retainResource(queueSpriteResource(this.scene, 'json', manifestKey,
            () => !!this.scene.cache.json.get(manifestKey),
            () => { this.scene.load.json(manifestKey, this.url(`${this.baseRel}manifest.json`)); }));
    }

    /** Await this manifest's publication, independently of other scene requests. */
    loadManifest(): Promise<void> {
        if (this.destroyed) return Promise.resolve();
        if (this.manifestLoad) return this.manifestLoad;
        this.preloadManifest();
        this.queuedRequests.push({ request: this.manifestRequest!, required: true });
        const load = this.runLoad('manifest wait', this.currentVariant, () => {});
        this.manifestLoad = load;
        void load.catch(() => {
            // Failure is terminal for this attempt. A later explicit call may retry.
            if (this.manifestLoad === load) {
                this.manifestLoad = undefined;
                this.manifestRequest = undefined;
            }
        });
        return load;
    }

    private queueResource(type: 'json' | 'xml' | 'atlas', key: string, queue: () => void, required = true, awaited = false): SpriteResourceRequest {
        const present = () => type === 'atlas' ? this.scene.textures.exists(key)
            : !!this.scene.cache[type].get(key);
        const request = this.retainResource(queueSpriteResource(this.scene, type, key, present, queue));
        this.queuedRequests.push({ request, required, awaited });
        return request;
    }

    private retainResource(request: SpriteResourceRequest): SpriteResourceRequest {
        this.drainingResources++;
        void request.drained.then(() => {
            this.drainingResources--;
            if (this.destroyed && this.drainingResources === 0 && this.activeLoads === 0) this.releaseHeld();
        });
        return request;
    }

    /**
     * Resolve a relative asset path to its URL and count it.
     *
     * EVERY file a sprite load queues goes through here, which is the whole
     * reason the meter sits at this level rather than at the call sites: a
     * new caller cannot forget to be measured, and a file that stops being
     * requested stops being counted, without either of them knowing the
     * meter exists.
     */
    private url(rel: string): string {
        const resolved = this.resolveUrl(rel);
        spriteLoadMeter.record(this.pokemonId, resolved, this.scene.scene?.key);
        return resolved;
    }

    /**
     * The holder counts for the registry `scene` loads into, created on
     * first use. Resolved once per manager, in the constructor, so eviction
     * decrements the same map it incremented even if the scene is being
     * torn down around it.
     */
    private static countsFor(scene: Scene): Map<string, number> {
        const registry: object = (scene as { textures?: object }).textures ?? scene;
        let counts = PokemonSpriteManager.refCounts.get(registry);
        if (!counts) {
            counts = new Map<string, number>();
            PokemonSpriteManager.refCounts.set(registry, counts);
        }
        return counts;
    }

    /** Record that this manager is one of the live holders of a cache key. */
    private hold(kind: 'tex' | 'json' | 'xml' | 'anim', key: string): void {
        const id = `${kind}:${key}`;
        if (this.held.has(id)) return;
        this.held.add(id);
        this.counts.set(id, (this.counts.get(id) ?? 0) + 1);
    }

    getAnimationNames(variantId?: string): string[] {
        const v = variantId ?? this.currentVariant;
        return this.animNames(v).filter(n => this.scene.textures.exists(this.bodyKey(n, this.animSource(v, n))));
    }

    /**
     * The directions `animName`'s sheet draws, read off its loaded atlas
     * (`sheetDirections`; the manifest's list only while the sheet is not
     * in). Empty when the variant has no such animation.
     */
    getAvailableDirections(animName: string, variantId?: string): Direction8[] {
        const v = variantId ?? this.currentVariant;
        const entry = this.animEntry(v, animName);
        if (!entry) return [];
        const atlas = this.bodyKey(animName, this.animSource(v, animName));
        return sheetDirections(
            `${animName}-Anim`, loadedAtlasFrames(this.scene.textures, atlas), entry.available_directions,
        );
    }

    /**
     * Read the manifest and load the first variant: `variant`'s coat when
     * the CDN has it, the base one otherwise (`drawnVariantId`). Picked
     * here rather than switched to afterwards, so a shiny sprite never
     * downloads the normal coat's atlases first.
     */
    async initialize(variant?: SpriteVariant): Promise<void> {
        if (this.destroyed) return;
        this.requestedVariant = variant;
        this.spots = isSpotSeed(variant?.spots) ? variant.spots : undefined;
        const manifestKey = this.getManifestKey();
        this.manifest = this.scene.cache.json.get(manifestKey);

        if (!this.manifest) {
            this.manifestMissing = true;
            throw new Error(`Manifest not found for Pokemon ${this.pokemonId}`);
        }

        const initialVariant = drawnVariantId(this.manifest, variant) ?? this.manifest.default_variant;
        this.noteBorrowing(initialVariant, variant);
        const dolls = dollAnimationsOf(this.pokemonId);
        if (dolls.length > 0) {
            await this.borrowDoll(dolls);
            if (this.destroyed) return;
        }
        if (this.loadedVariants.size === 0) this.currentVariant = initialVariant;
        await this.loadVariant(initialVariant);
    }

    /**
     * When `variantId` is drawn because of the look `want` asked for (a
     * recolor, or a Mega's recolor in that look), borrow the animations it
     * lacks from the variant the same want draws without the look
     * (`borrowFrom`): a shiny alt from the shiny, a plain one from the base,
     * an `Original_Mega` from the Mega. A look that drew nothing of its own
     * is the usual variant, which borrows nothing.
     */
    private noteBorrowing(variantId: string, want: SpriteVariant | undefined): void {
        if (!this.manifest || !want?.look) return;
        const usual = drawnVariantId(this.manifest, { ...want, look: undefined });
        if (usual && usual !== variantId && this.manifest.variants[usual]) this.borrowFrom.set(variantId, usual);
    }

    /**
     * Have the Substitute doll play `names`, which this sprite has no sheet
     * of (`dollAnimationsOf`): the doll's coat joins a copy of the manifest,
     * carrying those animations alone, and every coat here borrows from it
     * (`borrowFrom`). A doll that does not arrive leaves the sprite as it was,
     * standing in its Idle for them.
     */
    private async borrowDoll(names: readonly string[]): Promise<void> {
        const own = this.manifest;
        if (!own || own.variants[DOLL_VARIANT]) return;
        const key = `pokemon_${SUBSTITUTE_SPRITE_ID}_manifest`;
        this.hold('json', key);
        this.queueResource('json', key, () => {
            this.scene.load.json(key, this.url(`sprites/${SUBSTITUTE_SPRITE_ID}/manifest.json`));
        }, false, true);
        await this.runLoad('manifest wait', this.currentVariant, () => {});
        if (this.destroyed) return;
        const doll = (this.scene.cache.json.get(key) as PokemonManifest | undefined)?.variants[SUBSTITUTE_VARIANT_ID];
        if (!doll) return;
        const animations = Object.fromEntries(names.flatMap(name => doll.animations[name] ? [[name, doll.animations[name]]] : []));
        for (const id of Object.keys(own.variants)) if (!this.borrowFrom.has(id)) this.borrowFrom.set(id, DOLL_VARIANT);
        // A copy: the cache's manifest is every manager's of this species.
        this.manifest = { ...own, variants: { ...own.variants, [DOLL_VARIANT]: { ...doll, animations } } };
    }

    /**
     * Load a variant's animation atlases. `opts.animations` (falling back
     * to the constructor's set) narrows the load to those manifest names;
     * animations outside the set simply never get textures, which
     * `getAnimationNames()` and the drivers already treat as "absent". A
     * name the VARIANT does not have is substituted rather than dropped
     * (`scopedNames`), so a one-animation set never resolves to nothing.
     * AnimData.xml always loads in full — `parseAnimationData` needs every
     * entry to resolve `CopyOf` timing references.
     *
     * A narrowed load is not a one-way door: `loadAnimations()` adds names
     * later, and `PMDAnimationDriver` asks for them the moment a script
     * plays something the set left out.
     */
    async loadVariant(
        variantId: string,
        opts?: { animations?: readonly string[] },
    ): Promise<void> {
        if (this.destroyed || !this.manifest) return;

        const variant = this.manifest.variants[variantId];
        if (!variant) return;

        if (this.loadedVariants.has(variantId) &&
            this.getRequestedAnimationNames(variantId).every(name => this.hasAnimationLoaded(name, variantId))) {
            this.currentVariant = variantId;
            this.notifyVariantChange();
            return;
        }

        // AnimData.xml, and the one a borrowed animation's timing is in.
        this.queueAnimData(variantId);
        const from = this.borrowFrom.get(variantId);
        if (from) this.queueAnimData(from);

        const animationSet =
            opts?.animations ??
            (this.scopedAnimations ? [...this.scopedAnimations] : undefined);
        const names = this.scopedNames(variantId, animationSet);
        this.queueAnimationFiles(variantId, names);
        return this.runLoad('variant', variantId, () => this.afterSpots(variantId, names, () => {
            this.loadedVariants.add(variantId);
            this.currentVariant = variantId;
            this.parseAnimationData(variantId);
            this.createAnimations(variantId);
            this.notifyVariantChange();
        }));
    }

    /**
     * Widen an already-initialised variant with animations its original
     * load skipped — the safety net under `loadVariant`'s narrowing.
     *
     * Only the names still missing are queued, and each one is tracked in
     * an in-flight map while its load runs, so a second caller asking for
     * the same animation (a driver's fallback path firing every frame, a
     * cutscene declaring what a peer ghost just requested) awaits the first
     * load instead of queueing the files again. Phaser's loader accepts
     * additions mid-run, so this is safe to call while the scene plays.
     *
     * Names absent from the manifest, or already loaded, resolve
     * immediately: asking for an animation a species simply does not have
     * is a no-op, not an error.
     */
    async loadAnimations(
        animNames: readonly string[],
        variantId = this.currentVariant,
    ): Promise<void> {
        const variant = this.manifest?.variants[variantId];
        if (this.destroyed || !variant) return;

        const waits: Promise<void>[] = [];
        const missing: string[] = [];
        for (const animName of new Set(animNames)) {
            if (!this.animEntry(variantId, animName)) continue; // species has no such animation
            const pending = this.pendingAnimations.get(`${variantId}:${animName}`);
            if (pending) {
                waits.push(pending);
                continue;
            }
            if (this.hasAnimationLoaded(animName, variantId)) {
                // Repair after the current play call returns, like a real
                // loader completion, rather than changing frames mid-play.
                waits.push(Promise.resolve().then(() => {
                    if (!this.destroyed) this.createAnimations(variantId, [animName]);
                }));
                continue;
            }
            missing.push(animName);
        }

        if (missing.length > 0) {
            // Widen the manager's scope so a later variant switch carries
            // the upgrade with it.
            if (this.scopedAnimations) for (const n of missing) this.scopedAnimations.add(n);
            this.queueAnimationFiles(variantId, missing);
            const load = this.runLoad('animations', variantId, () => this.afterSpots(variantId, missing, () => {
                this.parseAnimationData(variantId);
                this.createAnimations(variantId, missing);
            })).finally(() => {
                for (const n of missing) this.pendingAnimations.delete(`${variantId}:${n}`);
            });
            for (const n of missing) this.pendingAnimations.set(`${variantId}:${n}`, load);
            waits.push(load);
        }

        await Promise.all(waits);
    }

    /**
     * A scene shutdown or destroy aborts a pass; neither emits loader complete
     * afterwards. Destroy can arrive without a shutdown (`SceneManager.remove`,
     * game teardown), and the loader drops its completion listeners on it, so
     * the pass settles on either event rather than waiting on its requests.
     */
    private runLoad(phase: string, variant: string, complete: () => void | Promise<void>): Promise<void> {
        const requests = this.queuedRequests.splice(0);
        const pass = ++this.diagnosticPass;
        this.diagnosticPasses.set(pass, { phase, variant });
        this.activeLoads++;
        this.reportDiagnostic();
        // Keep held cache keys until every physical File can no longer publish,
        // even if cancellation has already settled the logical caller.
        void Promise.all(requests.map(({ request }) => request.drained)).then(() => {
            this.activeLoads--;
            if (this.destroyed && this.activeLoads === 0 && this.drainingResources === 0) this.releaseHeld();
        });
        return new Promise<void>((resolve, reject) => {
            let settled = false;
            const finish = (error?: unknown) => {
                if (settled) return;
                settled = true;
                this.diagnosticPasses.delete(pass);
                this.reportDiagnostic();
                this.cancellation.signal.removeEventListener('abort', cancel);
                this.scene.events?.off('shutdown', shutdown);
                this.scene.events?.off('destroy', shutdown);
                try {
                    if (this.destroyed) resolve();
                    else if (error) reject(error);
                    else {
                        // A spotted Spinda's pass paints one atlas a task, and settles after the last.
                        const painting = complete();
                        if (painting) painting.then(resolve, reject);
                        else resolve();
                    }
                } catch (failure) { reject(failure); }
            };
            const cancel = () => finish();
            const shutdown = () => finish(new Error(`Sprite load interrupted for ${this.pokemonId}`));
            this.cancellation.signal.addEventListener('abort', cancel, { once: true });
            this.scene.events?.once('shutdown', shutdown);
            this.scene.events?.once('destroy', shutdown);
            void Promise.all(requests.flatMap(item => item.required ? [item.request.result]
                : item.awaited ? [item.request.result.catch(() => {})] : []))
                .then(() => finish(), error => finish(error));
            if (this.destroyed) { finish(); return; }
            try { this.scene.load.start(); } catch (error) { finish(error); }
        });
    }

    /**
     * The manifest names a scoped load queues for one variant.
     *
     * A set names what a ROLE plays; a manifest says what a SPECIES has,
     * and the two disagree often enough to matter. Ask a variant with no
     * `Idle` for `['Idle']` and the honest intersection is the empty set —
     * a sprite with no texture at all. So a name the variant lacks is
     * replaced by the first `ANIMATION_FALLBACKS` entry it does have: the
     * same Idle→Walk substitution `PMDAnimationDriver.setIdle` makes at
     * play time, decided here where it costs ONE atlas group instead of
     * the two a set carrying both would always have fetched.
     *
     * A set that already lists its own fallback is unchanged — the
     * substitute is a `Set` member either way — so this only ever narrows.
     * Manifest order is preserved because `createAnimations` walks the
     * parsed AnimData in that order and a spec reads the queue back.
     */
    private scopedNames(
        variantId: string,
        animationSet: readonly string[] | undefined,
    ): string[] {
        const variant = this.manifest?.variants[variantId];
        if (!variant) return [];
        const all = this.animNames(variantId);
        if (!animationSet) return all;

        const has = (animName: string) => !!this.animEntry(variantId, animName);
        const wanted = new Set<string>();
        for (const animName of animationSet) {
            if (has(animName)) {
                wanted.add(animName);
                continue;
            }
            const substitute = (ANIMATION_FALLBACKS[animName] ?? []).find(has);
            if (substitute) wanted.add(substitute);
        }
        return all.filter(animName => wanted.has(animName));
    }

    /** Queue a variant's AnimData.xml (frame timings) under its own key. */
    private queueAnimData(variantId: string): void {
        const animDataKey = this.getAnimDataKey(variantId);
        this.hold('xml', animDataKey);
        this.queueResource('xml', animDataKey, () => {
            this.scene.load.xml(animDataKey, this.url(`${this.variantRel(variantId)}AnimData.xml`));
        });
    }

    /** Asset root for a variant (`sprites/<id>/<variant path>/`). */
    private variantRel(variantId: string): string {
        if (variantId === DOLL_VARIANT) return `sprites/${SUBSTITUTE_SPRITE_ID}/${SUBSTITUTE_VARIANT_ID}/`;
        const vPath = this.manifest?.variants[variantId]?.metadata.path ?? variantId;
        return `${this.baseRel}${vPath}/`;
    }

    /**
     * Queue the Anim/Shadow atlases and offset JSON for each animation and
     * record the request for the variant. Shared by the initial variant
     * load and `loadAnimations`; the caller owns starting the loader.
     */
    private queueAnimationFiles(variantId: string, animNames: readonly string[]): void {
        const variant = this.manifest?.variants[variantId];
        if (!variant) return;
        const loaded = this.queuedAnimations.get(variantId) ?? new Set<string>();

        for (const animName of animNames) {
            const animData: AnimationMetadata | undefined = this.animEntry(variantId, animName);
            if (!animData) continue;
            loaded.add(animName);
            // A borrowed animation loads from, and is keyed by, its source variant.
            const source = this.animSource(variantId, animName);
            const rel = this.variantRel(source);

            const anim = animData.files.Anim;
            const shadow = animData.files.Shadow;
            if (anim) {
                const key = this.getAnimKey(animName, source);
                this.hold('tex', key);
                // The painted copy is this manager's too: freed with its last holder.
                if (this.spots !== undefined) this.hold('tex', spottedAtlasKey(key, this.spots));
                if (!this.scene.textures.exists(key)) this.queueResource('atlas', key, () => {
                    this.scene.load.atlas(key, this.url(`${rel}${anim.image}`), this.url(`${rel}${anim.json}`));
                });
            }
            if (shadow) {
                const key = this.getShadowKey(animName, source);
                this.hold('tex', key);
                const { textures } = this.scene;
                if (!textures.exists(key)) {
                    const { result } = this.queueResource('atlas', key, () => {
                        this.scene.load.atlas(key, this.url(`${rel}${shadow.image}`), this.url(`${rel}${shadow.json}`));
                    });
                    // Each sheet as it lands, so a load never holds all of its
                    // shadow pictures at once. A failed one is the pass's to report.
                    void result.then(() => keepShadowMarks(textures, key), () => {});
                }
            }
            if (animData.files.offset_data) {
                const key = this.getOffsetKey(animName, source);
                this.hold('json', key);
                // Not required: a sprite draws without its dots. A spotted Spinda's
                // pass waits for them to settle, since its painting reads them.
                this.queueResource('json', key, () => {
                    this.scene.load.json(key, this.url(`${rel}${animData.files.offset_data}`));
                }, false, this.spots !== undefined);
            }
        }

        this.queuedAnimations.set(variantId, loaded);
    }

    private parseAnimationData(variantId: string): void {
        const own = this.readAnimData(variantId);
        if (!own) return;
        // A borrowed animation's timing is its source's (`borrowFrom`).
        const from = this.borrowFrom.get(variantId);
        const borrowed = from ? this.readAnimData(from) : undefined;
        for (const [name, data] of Object.entries(borrowed ?? {})) {
            if (!(name in own) && this.animSource(variantId, name) === from) own[name] = data;
        }
        this.animationData[variantId] = own;
    }

    /** One variant's AnimData.xml, parsed and with its `CopyOf` entries resolved. */
    private readAnimData(variantId: string): Record<string, any> | undefined {
        const animDataKey = this.getAnimDataKey(variantId);
        const xmlData = this.scene.cache.xml.get(animDataKey);
        if (!xmlData) return undefined;

        const variant = this.manifest?.variants[variantId];
        if (!variant) return undefined;

        const animData: Record<string, any> = {};
        const anims = xmlData.querySelectorAll('Anim');

        anims.forEach((anim: Element) => {
            const name = anim.querySelector('Name')?.textContent;
            if (!name) return;

            const copyOf = anim.querySelector('CopyOf');
            if (!copyOf) {
                const frameWidth = parseInt(anim.querySelector('FrameWidth')?.textContent || '0');
                const frameHeight = parseInt(anim.querySelector('FrameHeight')?.textContent || '0');
                const durations = Array.from(anim.querySelectorAll('Duration')).map(d =>
                    parseInt(d.textContent || '0'),
                );

                animData[name] = {
                    frameWidth,
                    frameHeight,
                    durations,
                    rushFrame:
                        parseInt(anim.querySelector('RushFrame')?.textContent || '0') || undefined,
                    hitFrame:
                        parseInt(anim.querySelector('HitFrame')?.textContent || '0') || undefined,
                    returnFrame:
                        parseInt(anim.querySelector('ReturnFrame')?.textContent || '0') ||
                        undefined,
                };
            } else {
                animData[name] = { copyOf: copyOf.textContent };
            }
        });

        // Resolve copies
        Object.entries(animData).forEach(([name, data]) => {
            if (data.copyOf && animData[data.copyOf]) {
                animData[name] = { ...animData[data.copyOf] };
            }
        });

        return animData;
    }

    /**
     * Is the atlas in, and one this GPU can draw? A sheet over its texture
     * limit draws as black squares, so it is folded here, before the first
     * animation is built on it (`fold-sheet.ts`). One that cannot be folded
     * gets no animations, and the driver plays another.
     */
    private drawableAtlas(key: string): boolean {
        return this.scene.textures.exists(key) && foldAtlasTexture(this.scene, key);
    }

    /** `only` restricts creation to freshly loaded names (on-demand upgrade). */
    private createAnimations(variantId: string, only?: readonly string[]): void {
        const animData = this.animationData[variantId];
        if (!animData) return;

        const variant = this.manifest?.variants[variantId];
        if (!variant) return;

        Object.entries(animData).forEach(([animName, data]: [string, any]) => {
            if (data.copyOf) return;
            if (only && !only.includes(animName)) return;

            const shouldLoop = isLoopingAnimation(animName);

            const source = this.animSource(variantId, animName);
            const atlasKey = this.bodyKey(animName, source);
            const shadowAtlasKey = this.getShadowKey(animName, source);
            const bodyFits = this.drawableAtlas(atlasKey);
            // Never drawn, only played for its marks (`keepShadowMarks`), so any
            // size will do; but a body that cannot be drawn casts none.
            const shadowFits = bodyFits && this.scene.textures.exists(shadowAtlasKey);

            this.getAvailableDirections(animName, variantId).forEach(direction => {
                const dirIndex = pmdDirIndex(direction);
                const animKey = this.getAnimationKey(animName, direction, variantId);

                if (bodyFits) {
                    this.hold('anim', animKey);
                    const frames = this.scene.anims.generateFrameNames(atlasKey, {
                        prefix: `${animName}-Anim_${dirIndex.toString().padStart(3, '0')}_`,
                        start: 0,
                        end: data.durations.length - 1,
                        zeroPad: 3,
                        suffix: '.png',
                    });

                    if (this.scene.anims.exists(animKey) &&
                        !hasLiveAnimationFrames(this.scene.anims.get(animKey))) removeAnimation(this.scene.anims, animKey);
                    if (!this.scene.anims.exists(animKey)) {
                        this.scene.anims.create({
                            key: animKey,
                            frames: frames.map((frame, i) => ({
                                key: frame.key,
                                frame: frame.frame,
                                duration: data.durations[i] * (1000 / 60),
                            })),
                            frameRate: 60,
                            repeat: shouldLoop ? -1 : 0,
                        });
                    }
                }

                // Create shadow animation
                const shadowKey = this.getShadowAnimationKey(animName, direction, variantId);

                if (shadowFits) {
                    this.hold('anim', shadowKey);
                    const shadowFrames = this.scene.anims.generateFrameNames(shadowAtlasKey, {
                        prefix: `${animName}-Shadow_${dirIndex.toString().padStart(3, '0')}_`,
                        start: 0,
                        end: data.durations.length - 1,
                        zeroPad: 3,
                        suffix: '.png',
                    });

                    if (this.scene.anims.exists(shadowKey) &&
                        !hasLiveAnimationFrames(this.scene.anims.get(shadowKey))) removeAnimation(this.scene.anims, shadowKey);
                    if (!this.scene.anims.exists(shadowKey)) {
                        this.scene.anims.create({
                            key: shadowKey,
                            frames: shadowFrames.map((frame, i) => ({
                                key: frame.key,
                                frame: frame.frame,
                                duration: data.durations[i] * (1000 / 60),
                            })),
                            frameRate: 60,
                            repeat: shouldLoop ? -1 : 0,
                        });
                    }
                }
            });
        });
    }

    // Rest of the methods remain the same...
    async switchVariant(variantId: string): Promise<void> {
        if (!this.manifest?.variants[variantId]) {
            console.error(`Variant ${variantId} does not exist`);
            return;
        }
        if (variantId === this.currentVariant &&
            this.getRequestedAnimationNames(variantId).every(name => this.hasAnimationLoaded(name, variantId))) {
            return;
        }
        await this.loadVariant(variantId);
    }

    /** Every variant, `id` being the manifest KEY `switchVariant` takes. */
    getAvailableVariants(): PokemonVariant[] {
        return this.manifest ? manifestVariants(this.manifest).filter(({ id }) => id !== DOLL_VARIANT) : [];
    }

    getCurrentVariant(): PokemonVariant | null {
        if (!this.manifest) return null;
        return this.manifest.variants[this.currentVariant]?.metadata || null;
    }

    onVariantChange(callback: (variant: string) => void): void {
        this.onVariantChangeCallbacks.push(callback);
    }

    private notifyVariantChange(): void {
        this.onVariantChangeCallbacks.forEach(cb => cb(this.currentVariant));
    }

    /**
     * The registered animation for a row. A spotted Spinda's carries its seed
     * (`<id>_<variant>:spots:<seed>_<anim>_<dir>`): it plays the painted
     * copy's frames, and the animation registry is the game's, shared by
     * every Spinda in it.
     */
    getAnimationKey(animName: string, direction: string, variantId?: string): string {
        const variant = variantId || this.currentVariant;
        const spots = this.spots === undefined ? '' : `:spots:${this.spots}`;
        return `${this.pokemonId}_${variant}${spots}_${animName}_${direction}`;
    }

    getShadowAnimationKey(animName: string, direction: string, variantId?: string): string {
        const variant = variantId || this.currentVariant;
        return `${this.pokemonId}_${variant}_${animName}_shadow_${direction}`;
    }

    /** The texture key of `animName`'s loaded sheet (one untrimmed grid of frames). */
    getAnimTextureKey(animName: string, variantId?: string): string {
        const v = variantId || this.currentVariant;
        return this.bodyKey(animName, this.animSource(v, animName));
    }

    getOffsetData(animName: string): any {
        const offsetKey = this.getOffsetKey(animName, this.animSource(this.currentVariant, animName));
        return this.scene.cache.json.get(offsetKey);
    }

    /** The last `restCell`, kept so the same sheet hands back the same object. */
    private rest: AccessoryCell | undefined;

    /**
     * The current coat's resting frame, which says how far a worn piece may
     * be moved (`accessoryReach`): Idle's cell and its dots. Undefined until
     * Idle's offsets are loaded.
     */
    restCell(): AccessoryCell | undefined {
        const offsets = this.getOffsetData('Idle') as OffsetData | undefined;
        const size = Array.isArray(offsets) ? this.getFrameSize('Idle') : null;
        if (!offsets || !size) return undefined;
        const [width, height] = size;
        const { rest } = this;
        if (rest?.offsets === offsets && rest.width === width && rest.height === height) return rest;
        return (this.rest = { width, height, offsets });
    }

    /** Match the displayed atlas even while a variant swap holds its previous frame. */
    getFrameOffsetData(animName: string, textureKey: string): OffsetData | undefined {
        const prefix = `${animName}_Anim_${this.pokemonId}_`;
        // A painted copy's dots are its stock atlas's (`stockAtlasKey`).
        const stock = stockAtlasKey(textureKey);
        if (!stock.startsWith(prefix)) return undefined;
        return this.scene.cache.json.get(this.getOffsetKey(animName, stock.slice(prefix.length)));
    }

    private getManifestKey(): string {
        return `pokemon_${this.pokemonId}_manifest`;
    }

    private getAnimDataKey(variantId: string): string {
        return `animData_${this.pokemonId}_${variantId}`;
    }

    private getAnimKey(animName: string, variantId: string): string {
        return `${animName}_Anim_${this.pokemonId}_${variantId}`;
    }

    /** The texture a body draws `animName` from: the stock atlas, or a spotted Spinda's painted copy of it. */
    private bodyKey(animName: string, variantId: string): string {
        const key = this.getAnimKey(animName, variantId);
        return this.spots === undefined ? key : spottedAtlasKey(key, this.spots);
    }

    /**
     * Paint a spotted Spinda's copy of each of `animNames`' Anim atlases
     * that is in and not painted yet (`spotJobs`), then run `then`, which
     * makes the animations. So a body never shows the stock spots first.
     *
     * One atlas a task (doc 94 §6.1): the first paints at once, and each
     * further one after `nextPaintTask`, so a dungeon Spinda's eight never
     * hold the main thread in one piece. A pass with at most one to paint,
     * and every other species, runs `then` in the same task, as before, and
     * returns nothing. A manager destroyed between two paints stops there:
     * the copies it painted are held keys, freed with it.
     */
    private afterSpots(variantId: string, animNames: readonly string[], then: () => void): Promise<void> | undefined {
        const jobs = this.spotJobs(variantId, animNames);
        if (jobs.length <= 1) {
            jobs[0]?.();
            then();
            return undefined;
        }
        return (async () => {
            jobs[0]();
            for (const job of jobs.slice(1)) {
                await nextPaintTask();
                if (this.destroyed) return;
                job();
            }
            then();
        })();
    }

    /**
     * One paint per Anim atlas of `animNames` that is loaded and has no
     * painted copy yet (`paintSpottedAtlas`), from its own `offset_data`, in
     * the coat of the sheet it came from. None for a manager with no seed.
     */
    private spotJobs(variantId: string, animNames: readonly string[]): (() => void)[] {
        const seed = this.spots;
        if (seed === undefined) return [];
        const jobs: (() => void)[] = [];
        for (const animName of new Set(animNames)) {
            if (!this.animEntry(variantId, animName)?.files.Anim) continue;
            const source = this.animSource(variantId, animName);
            const stock = this.getAnimKey(animName, source);
            const painted = spottedAtlasKey(stock, seed);
            if (this.scene.textures.exists(painted) || !this.scene.textures.exists(stock)) continue;
            jobs.push(() => {
                const offsets: unknown = this.scene.cache.json.get(this.getOffsetKey(animName, source));
                try {
                    paintSpottedAtlas(this.scene.textures, stock, painted, {
                        animation: animName,
                        seed,
                        coat: spindaCoatOfVariant(source),
                        offsets: Array.isArray(offsets) ? offsets as OffsetData : undefined,
                    });
                } catch (error) {
                    // One sheet that could not be copied must not fail the whole
                    // load: the driver falls back from an animation it cannot play.
                    console.error(`Spinda spots: could not paint ${stock}`, error);
                }
            });
        }
        return jobs;
    }

    private getShadowKey(animName: string, variantId: string): string {
        return `${animName}_Shadow_${this.pokemonId}_${variantId}`;
    }

    private getOffsetKey(animName: string, variantId: string): string {
        return `${animName}_Offsets_${this.pokemonId}_${variantId}`;
    }

    _getAnimAtlasKey(animName: string): string {
        return this.bodyKey(animName, this.animSource(this.currentVariant, animName));
    }

    _getAnimMetadata(animName: string): any {
        return this.animationData[this.currentVariant]?.[animName];
    }

    /**
     * Give this manager to one owner, and return that owner's release, the
     * only call that frees it from now on. A `destroy()` from anyone else is
     * a no-op.
     *
     * `PokemonLoaderService` calls it on every manager it caches, because
     * one cached manager is handed to every caller in the scene that asks
     * for the same species, coat and set: two Zosma players' Pikachu ghosts,
     * a station keeper and the player card's snapshot. A manager holds each
     * key once whoever draws with it (`refCounts` counts managers, not
     * sprites), so a caller that destroyed "its" manager gave back every
     * other body's hold too, and the sheets went while those bodies still
     * showed them. The ghost layers did exactly that whenever a load came
     * back for a peer who had moved on (Sentry PMD-ONLINE-BF, -BG,
     * 2026-12-08), and left the destroyed manager in the cache for the next
     * caller. A cached manager is freed by its scene's shutdown or
     * `unloadAllExcept`, never by a caller.
     */
    lockToOwner(): () => void {
        this.ownerLocked = true;
        return () => {
            this.ownerLocked = false;
            this.destroy();
        };
    }

    /**
     * Give back everything this manager put into the game-wide caches.
     *
     * Without this, evicting a manager frees its bookkeeping and nothing
     * else: the atlases stay in the TextureManager, the animations stay
     * registered, and a session that walks hub → dungeon → hub accumulates
     * every set it has ever loaded. Keys still held by another live manager
     * of the same species are left alone (see `refCounts`) — the eviction
     * is a decrement, not a delete.
     *
     * Safe to call on a torn-down scene: the four managers it touches are
     * owned by the Game, and each removal is guarded so a half-built
     * manager (manifest 404, scene killed mid-load) still releases the rest.
     */
    destroy(): void {
        // Shared: only its owner's release frees it (`lockToOwner`).
        if (this.ownerLocked) return;
        this.destroyed = true;
        this.cancellation.abort();
        this.reportDiagnostic();
        this.onVariantChangeCallbacks = [];
        this.loadedVariants.clear();
        this.queuedAnimations.clear();
        this.pendingAnimations.clear();
        this.animationData = {};
        if (this.activeLoads === 0 && this.drainingResources === 0) this.releaseHeld();
    }

    /** Whether any of these texture keys is a sheet this manager holds. */
    holdsAnyTexture(keys: ReadonlySet<string>): boolean {
        for (const id of this.held) if (id.startsWith('tex:') && keys.has(id.slice(4))) return true;
        return false;
    }

    private releaseHeld(): void {
        const counts = this.counts;
        for (const id of this.held) {
            const remaining = (counts.get(id) ?? 1) - 1;
            if (remaining > 0) {
                counts.set(id, remaining);
                continue;
            }
            counts.delete(id);
            this.removeResource(id);
        }
        this.held.clear();
    }

    private removeResource(id: string): void {
        const separator = id.indexOf(':');
        const kind = id.slice(0, separator);
        const key = id.slice(separator + 1);
        try {
            if (kind === 'tex') {
                if (this.scene.textures.exists(key)) this.scene.textures.remove(key);
            } else if (kind === 'anim') {
                if (this.scene.anims.exists(key)) removeAnimation(this.scene.anims, key);
            } else if (kind === 'json') {
                this.scene.cache.json.remove(key);
            } else {
                this.scene.cache.xml.remove(key);
            }
        } catch {
            /* a dead scene reference must not turn cleanup into a throw */
        }
    }
}
