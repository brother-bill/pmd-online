// PokemonSpriteManager.ts (updated sections)
import type { Scene } from 'phaser';

export interface PokemonVariant {
    id: string;
    name: string;
    isShiny: boolean;
    isFemale: boolean;
    isMega: boolean;
    isGigantamax: boolean;
    isAltcolor: boolean;
    path: string;
}

export interface AnimationMetadata {
    frame_width: number;
    frame_height: number;
    frame_count: number;
    durations: number[];
    available_directions?: string[]; // New field from Python script
    files: {
        Anim?: { image: string; json: string };
        Shadow?: { image: string; json: string };
        offset_data?: string;
        Offsets?: { image: string; json: string };
    };
}

export interface PokemonManifest {
    id: string;
    name: string;
    default_variant: string;
    variants: Record<
        string,
        {
            animations: Record<string, AnimationMetadata>;
            metadata: PokemonVariant;
        }
    >;
}

export class PokemonSpriteManager {
    private scene: Scene;
    private pokemonId: string;
    private currentVariant: string;
    private manifest: PokemonManifest | null = null;
    private loadedVariants = new Set<string>();
    private baseUrl: string;
    private animationData: Record<string, any> = {};
    private onVariantChangeCallbacks: ((variant: string) => void)[] = [];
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

    constructor(
        scene: Scene,
        pokemonId: string,
        opts?: { resolveUrl?: (rel: string) => string; animations?: readonly string[] },
    ) {
        this.scene = scene;
        this.pokemonId = pokemonId.padStart(4, '0');
        this.baseRel = `sprites/${this.pokemonId}/`;
        this.baseUrl = this.baseRel;
        this.currentVariant = '0000';
        this.resolveUrl = opts?.resolveUrl ?? (rel => rel);
        this.scopedAnimations = opts?.animations ? new Set(opts.animations) : undefined;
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

    /** True when the variant's manifest lists the animation at all. */
    hasAnimationInManifest(animName: string, variantId?: string): boolean {
        const v = variantId ?? this.currentVariant;
        return !!this.manifest?.variants[v]?.animations[animName];
    }

    /** True once the atlases for `animName` have been queued for the variant. */
    hasAnimationLoaded(animName: string, variantId?: string): boolean {
        return (this.queuedAnimations.get(variantId ?? this.currentVariant) ?? new Set()).has(
            animName,
        );
    }

    preloadManifest(): void {
        const manifestKey = this.getManifestKey();
        this.scene.load.json(manifestKey, this.resolveUrl(`${this.baseRel}manifest.json`));
    }

    getAnimationNames(variantId?: string): string[] {
        const v = variantId ?? this.currentVariant;
        const names = Object.keys(this.manifest?.variants[v]?.animations ?? {});
        return names.filter(n => this.scene.textures.exists(this.getAnimKey(n, v)));
    }

    /**
     * Get available directions for a specific animation
     */
    getAvailableDirections(animName: string, variantId?: string): string[] {
        const v = variantId ?? this.currentVariant;
        const animData = this.manifest?.variants[v]?.animations[animName];

        if (animData?.available_directions) {
            return animData.available_directions;
        }

        // Fallback: detect from loaded textures
        const atlas = this.getAnimKey(animName, v);
        if (!atlas || !this.scene.textures.exists(atlas)) return [];

        const directions = [
            'down',
            'down-right',
            'right',
            'up-right',
            'up',
            'up-left',
            'left',
            'down-left',
        ];

        const available: string[] = [];
        for (const [idx, dir] of directions.entries()) {
            const frameName = `${animName}-Anim_${idx.toString().padStart(3, '0')}_000.png`;
            if (this.scene.textures.getFrame(atlas, frameName)) {
                available.push(dir);
            }
        }

        return available;
    }

    async initialize(): Promise<void> {
        const manifestKey = this.getManifestKey();
        this.manifest = this.scene.cache.json.get(manifestKey);

        if (!this.manifest) {
            throw new Error(`Manifest not found for Pokemon ${this.pokemonId}`);
        }

        this.currentVariant = this.manifest.default_variant;
        await this.loadVariant(this.currentVariant);
    }

    /**
     * Load a variant's animation atlases. `opts.animations` (falling back
     * to the constructor's set) narrows the load to those manifest names;
     * animations outside the set simply never get textures, which
     * `getAnimationNames()` and the drivers already treat as "absent".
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
        if (!this.manifest) return;

        const variant = this.manifest.variants[variantId];
        if (!variant) return;

        if (this.loadedVariants.has(variantId)) {
            this.currentVariant = variantId;
            this.notifyVariantChange();
            return;
        }

        // AnimData.xml
        const animDataKey = this.getAnimDataKey(variantId);
        this.scene.load.xml(
            animDataKey,
            this.resolveUrl(`${this.variantRel(variantId)}AnimData.xml`),
        );

        const animationSet =
            opts?.animations ??
            (this.scopedAnimations ? [...this.scopedAnimations] : undefined);
        const names = Object.keys(variant.animations).filter(
            animName => !animationSet || animationSet.includes(animName),
        );
        this.queueAnimationFiles(variantId, names);

        return new Promise(resolve => {
            this.scene.load.once('complete', () => {
                this.loadedVariants.add(variantId);
                this.currentVariant = variantId;
                this.parseAnimationData(variantId);
                this.createAnimations(variantId);
                this.notifyVariantChange();
                resolve(undefined);
            });
            this.scene.load.start();
        });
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
        if (!variant) return;

        const waits: Promise<void>[] = [];
        const missing: string[] = [];
        for (const animName of new Set(animNames)) {
            if (!variant.animations[animName]) continue; // species has no such animation
            const pending = this.pendingAnimations.get(`${variantId}:${animName}`);
            if (pending) {
                waits.push(pending);
                continue;
            }
            if (this.hasAnimationLoaded(animName, variantId)) continue;
            missing.push(animName);
        }

        if (missing.length > 0) {
            // Widen the manager's scope so a later variant switch carries
            // the upgrade with it.
            if (this.scopedAnimations) for (const n of missing) this.scopedAnimations.add(n);
            this.queueAnimationFiles(variantId, missing);
            const load = new Promise<void>(resolve => {
                this.scene.load.once('complete', () => {
                    for (const n of missing) this.pendingAnimations.delete(`${variantId}:${n}`);
                    this.createAnimations(variantId, missing);
                    resolve();
                });
                this.scene.load.start();
            });
            for (const n of missing) this.pendingAnimations.set(`${variantId}:${n}`, load);
            waits.push(load);
        }

        await Promise.all(waits);
    }

    /** Asset root for a variant (`sprites/<id>/<variant path>/`). */
    private variantRel(variantId: string): string {
        const vPath = this.manifest?.variants[variantId]?.metadata.path ?? variantId;
        return `${this.baseRel}${vPath}/`;
    }

    /**
     * Queue the Anim/Shadow atlases and offset JSON for each animation and
     * record it as loaded for the variant. Shared by the initial variant
     * load and `loadAnimations`; the caller owns starting the loader.
     */
    private queueAnimationFiles(variantId: string, animNames: readonly string[]): void {
        const variant = this.manifest?.variants[variantId];
        if (!variant) return;
        const rel = this.variantRel(variantId);
        const loaded = this.queuedAnimations.get(variantId) ?? new Set<string>();

        for (const animName of animNames) {
            const animData: AnimationMetadata | undefined = variant.animations[animName];
            if (!animData) continue;
            loaded.add(animName);

            if (animData.files.Anim) {
                this.scene.load.atlas(
                    this.getAnimKey(animName, variantId),
                    this.resolveUrl(`${rel}${animData.files.Anim.image}`),
                    this.resolveUrl(`${rel}${animData.files.Anim.json}`),
                );
            }
            if (animData.files.Shadow) {
                this.scene.load.atlas(
                    this.getShadowKey(animName, variantId),
                    this.resolveUrl(`${rel}${animData.files.Shadow.image}`),
                    this.resolveUrl(`${rel}${animData.files.Shadow.json}`),
                );
            }
            if (animData.files.offset_data) {
                this.scene.load.json(
                    this.getOffsetKey(animName, variantId),
                    this.resolveUrl(`${rel}${animData.files.offset_data}`),
                );
            }
        }

        this.queuedAnimations.set(variantId, loaded);
    }

    private parseAnimationData(variantId: string): void {
        const animDataKey = this.getAnimDataKey(variantId);
        const xmlData = this.scene.cache.xml.get(animDataKey);
        if (!xmlData) return;

        const variant = this.manifest?.variants[variantId];
        if (!variant) return;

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
                    // Include available_directions from manifest if present
                    available_directions: variant.animations[name]?.available_directions,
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

        this.animationData[variantId] = animData;
    }

    /** `only` restricts creation to freshly loaded names (on-demand upgrade). */
    private createAnimations(variantId: string, only?: readonly string[]): void {
        const animData = this.animationData[variantId];
        if (!animData) return;

        const variant = this.manifest?.variants[variantId];
        if (!variant) return;

        const directions = [
            'down',
            'down-right',
            'right',
            'up-right',
            'up',
            'up-left',
            'left',
            'down-left',
        ];

        Object.entries(animData).forEach(([animName, data]: [string, any]) => {
            if (data.copyOf) return;
            if (only && !only.includes(animName)) return;

            const shouldLoop = animName === '' || /idle|sleep|breathe/i.test(animName);

            // Use available_directions from manifest if present
            const availableDirections =
                variant.animations[animName]?.available_directions || directions;
            const directionIndices = availableDirections
                .map(dir => directions.indexOf(dir))
                .filter(idx => idx >= 0);

            directionIndices.forEach(dirIndex => {
                const direction = directions[dirIndex];
                const animKey = this.getAnimationKey(animName, direction, variantId);
                const atlasKey = this.getAnimKey(animName, variantId);

                if (this.scene.textures.exists(atlasKey)) {
                    const frames = this.scene.anims.generateFrameNames(atlasKey, {
                        prefix: `${animName}-Anim_${dirIndex.toString().padStart(3, '0')}_`,
                        start: 0,
                        end: data.durations.length - 1,
                        zeroPad: 3,
                        suffix: '.png',
                    });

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
                const shadowAtlasKey = this.getShadowKey(animName, variantId);

                if (this.scene.textures.exists(shadowAtlasKey)) {
                    const shadowFrames = this.scene.anims.generateFrameNames(shadowAtlasKey, {
                        prefix: `${animName}-Shadow_${dirIndex.toString().padStart(3, '0')}_`,
                        start: 0,
                        end: data.durations.length - 1,
                        zeroPad: 3,
                        suffix: '.png',
                    });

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
        if (variantId === this.currentVariant) {
            return;
        }
        await this.loadVariant(variantId);
    }

    getAvailableVariants(): PokemonVariant[] {
        if (!this.manifest) return [];
        return Object.values(this.manifest.variants).map(v => v.metadata);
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

    getAnimationKey(animName: string, direction: string, variantId?: string): string {
        const variant = variantId || this.currentVariant;
        return `${this.pokemonId}_${variant}_${animName}_${direction}`;
    }

    getShadowAnimationKey(animName: string, direction: string, variantId?: string): string {
        const variant = variantId || this.currentVariant;
        return `${this.pokemonId}_${variant}_${animName}_shadow_${direction}`;
    }

    getOffsetData(animName: string): any {
        const offsetKey = this.getOffsetKey(animName, this.currentVariant);
        return this.scene.cache.json.get(offsetKey);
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

    private getShadowKey(animName: string, variantId: string): string {
        return `${animName}_Shadow_${this.pokemonId}_${variantId}`;
    }

    private getOffsetKey(animName: string, variantId: string): string {
        return `${animName}_Offsets_${this.pokemonId}_${variantId}`;
    }

    _getAnimAtlasKey(animName: string): string {
        return this.getAnimKey(animName, this.currentVariant);
    }

    _getShadowAtlasKey(animName: string): string {
        return this.getShadowKey(animName, this.currentVariant);
    }

    _getAnimMetadata(animName: string): any {
        return this.animationData[this.currentVariant]?.[animName];
    }

    destroy(): void {
        this.onVariantChangeCallbacks = [];
        this.loadedVariants.clear();
        this.queuedAnimations.clear();
        this.pendingAnimations.clear();
        this.animationData = {};
    }
}
