import { vi } from 'vitest';
import type { Scene } from 'phaser';
import type { PokemonManifest } from '../app/shared/lib/dungeon/dungeon-player/pokemon-sprite-manager';

/**
 * A Phaser `Scene` test double for the sprite/animation stack.
 *
 * This is NOT a second `vi.mock('phaser', …)` — that one lives in
 * `phaser.mock.ts` and there is only ever one of those. Nothing here
 * replaces the module; it is a plain object shaped like the slice of
 * `Scene` that `PokemonSpriteManager`, `PMDAnimationDriver` and
 * `CutsceneStage` touch: the loader, the texture and animation registries,
 * `add.sprite`, `tweens` and `time`.
 *
 * The loader is the point of it. Real Phaser accepts files mid-run and
 * fires one `complete` for whatever is queued when it drains; on-demand
 * animation loading depends on exactly that, so `deferLoads()` lets a spec
 * hold a load in flight, queue more work against it, and then `flush()`
 * the lot — the shape a synchronous "start() completes instantly" stub
 * cannot express.
 */

export interface LoadCall {
    kind: 'atlas' | 'json' | 'xml';
    key: string;
    urls: string[];
}

export interface FakeSprite {
    x: number;
    y: number;
    displayHeight: number;
    alpha: number;
    depth: number;
    /** Every animation key handed to `play()`, in order. */
    readonly played: string[];
    anims: {
        currentAnim: { key: string } | null;
        isPlaying: boolean;
        timeScale: number;
        stop(): void;
    };
    play(config: string | { key: string }, ignoreIfPlaying?: boolean): FakeSprite;
    setDepth(depth: number): FakeSprite;
    setAlpha(alpha: number): FakeSprite;
    setOrigin(): FakeSprite;
    setScale(): FakeSprite;
    setTint(): FakeSprite;
    clearTint(): FakeSprite;
    destroy(): void;
}

export interface FakePhaserScene {
    scene: Scene;
    /** Every load call in order (atlas/json/xml). */
    readonly loads: LoadCall[];
    /** Keys passed to `anims.create`, in order. */
    readonly createdAnims: string[];
    /** Sprites handed out by `add.sprite`, in order. */
    readonly sprites: FakeSprite[];
    /** Number of times `load.start()` ran. */
    startCount(): number;
    /** Hold loads in flight until `flush()` (default: complete on start). */
    deferLoads(defer: boolean): void;
    /** Complete everything queued, firing every `complete` listener. */
    flush(): void;
    /** Animation names whose Anim atlas has finished loading. */
    loadedAnimNames(): string[];
    /** Texture keys the game still holds — eviction asserts shrink this. */
    liveTextureKeys(): string[];
    /** Registered animation keys the game still holds. */
    liveAnimKeys(): string[];
    /** JSON + XML cache keys the game still holds. */
    liveCacheKeys(): string[];
}

const FRAME_DURATIONS = [8, 8, 8, 8];

/** A manifest with one entry per animation name, for each variant. */
export function makeSpriteManifest(
    animNames: readonly string[],
    opts: { id?: string; name?: string; variants?: readonly string[] } = {},
): PokemonManifest {
    const id = opts.id ?? '0025';
    const variants = opts.variants ?? ['0000'];
    const animations = Object.fromEntries(
        animNames.map(name => [
            name,
            {
                frame_width: 24,
                frame_height: 24,
                frame_count: FRAME_DURATIONS.length,
                durations: [...FRAME_DURATIONS],
                files: {
                    Anim: { image: `${name}-Anim.png`, json: `${name}-Anim.json` },
                    Shadow: { image: `${name}-Shadow.png`, json: `${name}-Shadow.json` },
                    offset_data: `${name}-Offsets.json`,
                },
            },
        ]),
    );
    return {
        id,
        name: opts.name ?? 'Pikachu',
        default_variant: variants[0],
        variants: Object.fromEntries(
            variants.map(v => [
                v,
                {
                    animations,
                    metadata: {
                        id: v,
                        name: v === variants[0] ? 'Normal' : 'Shiny',
                        isShiny: v !== variants[0],
                        isFemale: false,
                        isMega: false,
                        isGigantamax: false,
                        isAltcolor: false,
                        path: v,
                    },
                },
            ]),
        ),
    };
}

/**
 * The AnimData.xml the manager parses for frame timings. Parsed for real
 * (jsdom's DOMParser) because `parseAnimationData` walks it with
 * querySelector — a hand-shaped object would only prove the fake right.
 */
export function makeAnimDataXml(animNames: readonly string[]): Document {
    const anims = animNames
        .map(
            name => `<Anim>
                <Name>${name}</Name>
                <FrameWidth>24</FrameWidth>
                <FrameHeight>24</FrameHeight>
                <Durations>${FRAME_DURATIONS.map(d => `<Duration>${d}</Duration>`).join('')}</Durations>
            </Anim>`,
        )
        .join('');
    return new DOMParser().parseFromString(
        `<AnimData><Anims>${anims}</Anims></AnimData>`,
        'text/xml',
    );
}

function makeSprite(x: number, y: number): FakeSprite {
    const sprite: FakeSprite = {
        x,
        y,
        displayHeight: 24,
        alpha: 1,
        depth: 0,
        played: [],
        anims: {
            currentAnim: null,
            isPlaying: false,
            timeScale: 1,
            stop() {
                sprite.anims.isPlaying = false;
            },
        },
        play(config) {
            const key = typeof config === 'string' ? config : config.key;
            sprite.played.push(key);
            sprite.anims.currentAnim = { key };
            sprite.anims.isPlaying = true;
            return sprite;
        },
        setDepth(depth) {
            sprite.depth = depth;
            return sprite;
        },
        setAlpha(alpha) {
            sprite.alpha = alpha;
            return sprite;
        },
        setOrigin: () => sprite,
        setScale: () => sprite,
        setTint: () => sprite,
        clearTint: () => sprite,
        destroy: () => undefined,
    };
    return sprite;
}

/**
 * Build the double. `manifest` is served from the JSON cache under the
 * manager's manifest key; `animXml` from the XML cache under any key.
 */
export function fakePhaserScene(
    manifest: PokemonManifest,
    animXml: Document = makeAnimDataXml(
        Object.keys(manifest.variants[manifest.default_variant].animations),
    ),
): FakePhaserScene {
    const loads: LoadCall[] = [];
    const createdAnims: string[] = [];
    const sprites: FakeSprite[] = [];
    const textures = new Set<string>();
    const anims = new Set<string>();
    const jsonCache = new Map<string, unknown>();
    const xmlCache = new Set<string>();

    let pendingTextures: string[] = [];
    let completeListeners: (() => void)[] = [];
    let deferred = false;
    let starts = 0;

    const drain = () => {
        for (const key of pendingTextures) textures.add(key);
        pendingTextures = [];
        const listeners = completeListeners;
        completeListeners = [];
        for (const listener of listeners) listener();
    };

    const scene = {
        load: {
            atlas: (key: string, image: string, json: string) => {
                loads.push({ kind: 'atlas', key, urls: [image, json] });
                pendingTextures.push(key);
            },
            json: (key: string, url: string) => {
                loads.push({ kind: 'json', key, urls: [url] });
                jsonCache.set(key, {});
            },
            xml: (key: string, url: string) => {
                loads.push({ kind: 'xml', key, urls: [url] });
                xmlCache.add(key);
            },
            once: (event: string, cb: () => void) => {
                if (event === 'complete') completeListeners.push(cb);
            },
            start: () => {
                starts++;
                if (!deferred) drain();
            },
        },
        cache: {
            json: {
                get: (key: string) =>
                    key.endsWith('_manifest') ? manifest : jsonCache.get(key),
                remove: (key: string) => jsonCache.delete(key),
            },
            xml: {
                get: () => animXml,
                remove: (key: string) => xmlCache.delete(key),
            },
        },
        textures: {
            exists: (key: string) => textures.has(key),
            getFrame: (atlas: string, frame: string) =>
                textures.has(atlas) ? { name: frame } : undefined,
            remove: (key: string) => textures.delete(key),
        },
        anims: {
            exists: (key: string) => anims.has(key),
            remove: (key: string) => anims.delete(key),
            create: (config: { key: string }) => {
                anims.add(config.key);
                createdAnims.push(config.key);
                return config;
            },
            generateFrameNames: (
                key: string,
                cfg: {
                    prefix: string;
                    start: number;
                    end: number;
                    zeroPad: number;
                    suffix: string;
                },
            ) =>
                Array.from({ length: Math.max(0, cfg.end - cfg.start + 1) }, (_, i) => ({
                    key,
                    frame: `${cfg.prefix}${String(cfg.start + i).padStart(cfg.zeroPad, '0')}${cfg.suffix}`,
                })),
        },
        add: {
            sprite: (x: number, y: number) => {
                const sprite = makeSprite(x, y);
                sprites.push(sprite);
                return sprite;
            },
        },
        tweens: {
            add: (config: Record<string, unknown> & { onComplete?: () => void }) => {
                const targets = ([] as unknown[]).concat(config['targets'] ?? []);
                for (const target of targets) {
                    for (const prop of ['x', 'y', 'alpha', 'scale'] as const) {
                        if (typeof config[prop] === 'number') {
                            (target as Record<string, unknown>)[prop] = config[prop];
                        }
                    }
                }
                config.onComplete?.();
                return config;
            },
        },
        time: {
            delayedCall: (_ms: number, cb: () => void) => {
                cb();
                return { remove: vi.fn() };
            },
        },
    } as unknown as Scene;

    return {
        scene,
        loads,
        createdAnims,
        sprites,
        startCount: () => starts,
        deferLoads: (defer: boolean) => {
            deferred = defer;
        },
        flush: drain,
        loadedAnimNames: () =>
            loads
                .filter(
                    call =>
                        call.kind === 'atlas' &&
                        call.key.includes('_Anim_') &&
                        textures.has(call.key),
                )
                .map(call => call.key.split('_Anim_')[0]),
        liveTextureKeys: () => [...textures],
        liveAnimKeys: () => [...anims],
        liveCacheKeys: () => [...jsonCache.keys(), ...xmlCache],
    };
}
