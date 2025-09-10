// PokemonSpriteManager.ts (updated sections)
import { Scene } from 'phaser';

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
    private loadedVariants: Set<string> = new Set();
    private baseUrl: string;
    private animationData: Record<string, any> = {};
    private onVariantChangeCallbacks: Array<(variant: string) => void> = [];
    private readonly resolveUrl: (rel: string) => string;
    private readonly baseRel: string;

    constructor(
        scene: Scene,
        pokemonId: string,
        opts?: { resolveUrl?: (rel: string) => string },
    ) {
        this.scene = scene;
        this.pokemonId = pokemonId.padStart(4, '0');
        this.baseRel = `sprites/${this.pokemonId}/`;
        this.baseUrl = this.baseRel;
        this.currentVariant = '0000';
        this.resolveUrl = opts?.resolveUrl ?? (rel => rel);
    }

    preloadManifest(): void {
        const manifestKey = this.getManifestKey();
        this.scene.load.json(
            manifestKey,
            this.resolveUrl(`${this.baseRel}manifest.json`),
        );
    }

    getAnimationNames(variantId?: string): string[] {
        const v = variantId ?? this.currentVariant;
        const names = Object.keys(this.manifest?.variants[v]?.animations ?? {});
        return names.filter(n =>
            this.scene.textures.exists(this.getAnimKey(n, v)),
        );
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
            const frameName = `${animName}-Anim_${idx
                .toString()
                .padStart(3, '0')}_000.png`;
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

    async loadVariant(variantId: string): Promise<void> {
        if (!this.manifest) return;

        const variant = this.manifest.variants[variantId];
        if (!variant) return;

        if (this.loadedVariants.has(variantId)) {
            this.currentVariant = variantId;
            this.notifyVariantChange();
            return;
        }

        const vPath = variant.metadata.path;
        const rel = `${this.baseRel}${vPath}/`;

        // AnimData.xml
        const animDataKey = this.getAnimDataKey(variantId);
        this.scene.load.xml(animDataKey, this.resolveUrl(`${rel}AnimData.xml`));

        // Per animation
        Object.entries(variant.animations).forEach(
            ([animName, animData]: [string, AnimationMetadata]) => {
                if (animData.files.Anim) {
                    const k = this.getAnimKey(animName, variantId);
                    this.scene.load.atlas(
                        k,
                        this.resolveUrl(`${rel}${animData.files.Anim.image}`),
                        this.resolveUrl(`${rel}${animData.files.Anim.json}`),
                    );
                }
                if (animData.files.Shadow) {
                    const k = this.getShadowKey(animName, variantId);
                    this.scene.load.atlas(
                        k,
                        this.resolveUrl(`${rel}${animData.files.Shadow.image}`),
                        this.resolveUrl(`${rel}${animData.files.Shadow.json}`),
                    );
                }
                if (animData.files.offset_data) {
                    const offsetKey = this.getOffsetKey(animName, variantId);
                    this.scene.load.json(
                        offsetKey,
                        this.resolveUrl(`${rel}${animData.files.offset_data}`),
                    );
                }
            },
        );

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
                const frameWidth = parseInt(
                    anim.querySelector('FrameWidth')?.textContent || '0',
                );
                const frameHeight = parseInt(
                    anim.querySelector('FrameHeight')?.textContent || '0',
                );
                const durations = Array.from(
                    anim.querySelectorAll('Duration'),
                ).map(d => parseInt(d.textContent || '0'));

                animData[name] = {
                    frameWidth,
                    frameHeight,
                    durations,
                    rushFrame:
                        parseInt(
                            anim.querySelector('RushFrame')?.textContent || '0',
                        ) || undefined,
                    hitFrame:
                        parseInt(
                            anim.querySelector('HitFrame')?.textContent || '0',
                        ) || undefined,
                    returnFrame:
                        parseInt(
                            anim.querySelector('ReturnFrame')?.textContent ||
                                '0',
                        ) || undefined,
                    // Include available_directions from manifest if present
                    available_directions:
                        variant.animations[name]?.available_directions,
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

    private createAnimations(variantId: string): void {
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

            const shouldLoop =
                animName === '' || /idle|sleep|breathe/i.test(animName);

            // Use available_directions from manifest if present
            const availableDirections =
                variant.animations[animName]?.available_directions ||
                directions;
            const directionIndices = availableDirections
                .map(dir => directions.indexOf(dir))
                .filter(idx => idx >= 0);

            directionIndices.forEach(dirIndex => {
                const direction = directions[dirIndex];
                const animKey = this.getAnimationKey(
                    animName,
                    direction,
                    variantId,
                );
                const atlasKey = this.getAnimKey(animName, variantId);

                if (this.scene.textures.exists(atlasKey)) {
                    const frames = this.scene.anims.generateFrameNames(
                        atlasKey,
                        {
                            prefix: `${animName}-Anim_${dirIndex
                                .toString()
                                .padStart(3, '0')}_`,
                            start: 0,
                            end: data.durations.length - 1,
                            zeroPad: 3,
                            suffix: '.png',
                        },
                    );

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
                const shadowKey = this.getShadowAnimationKey(
                    animName,
                    direction,
                    variantId,
                );
                const shadowAtlasKey = this.getShadowKey(animName, variantId);

                if (this.scene.textures.exists(shadowAtlasKey)) {
                    const shadowFrames = this.scene.anims.generateFrameNames(
                        shadowAtlasKey,
                        {
                            prefix: `${animName}-Shadow_${dirIndex
                                .toString()
                                .padStart(3, '0')}_`,
                            start: 0,
                            end: data.durations.length - 1,
                            zeroPad: 3,
                            suffix: '.png',
                        },
                    );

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

    getAnimationKey(
        animName: string,
        direction: string,
        variantId?: string,
    ): string {
        const variant = variantId || this.currentVariant;
        return `${this.pokemonId}_${variant}_${animName}_${direction}`;
    }

    getShadowAnimationKey(
        animName: string,
        direction: string,
        variantId?: string,
    ): string {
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
        this.animationData = {};
    }
}
