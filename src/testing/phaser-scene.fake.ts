import { vi } from 'vitest';
import { EventEmitter } from 'node:events';
import type { Scene } from 'phaser';
import { pmdDirIndex } from '../app/shared/lib/grid/grid-util';
import type { Direction8 } from '../app/shared/types/grid';
import type { PokemonManifest } from '../app/shared/types/sprite-manifest';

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
    kind: 'atlas' | 'image' | 'json' | 'xml';
    key: string;
    urls: string[];
}

export interface FakeSprite {
    x: number;
    y: number;
    displayHeight: number;
    /**
     * Half the frame, the way Phaser's default centre origin gives it —
     * `origin (0.5) × frame size`, so a 24px frame reads 12. Real, because
     * `walker-body.ts` derives the walker's Arcade body FROM it, and a fake
     * that left it undefined would hand the body `NaN` while every assertion
     * about the box still looked green.
     */
    displayOriginX: number;
    displayOriginY: number;
    alpha: number;
    depth: number;
    rotation: number;
    scaleX: number;
    scaleY: number;
    /** Real Phaser sprites start visible; a badge row rides its anchor's. */
    visible: boolean;
    /** Texture key passed to `add.sprite` (beams namespace theirs). */
    texture: string;
    /** Atlas frame — `add.sprite`'s 4th argument, then `setFrame`. */
    frame: string;
    /**
     * The scene that made it, cleared on `destroy()` — real Phaser does both.
     * Production code tests `sprite.scene` to mean "still alive and mounted"
     * (the badge rig will not build against a sprite without one), so a fake
     * that left it undefined made every such guard silently take the bail-out
     * branch and the spec pass while asserting nothing.
     */
    scene?: Scene;
    destroyed: boolean;
    /** Every animation key handed to `play()`, in order. */
    readonly played: string[];
    /**
     * The last config `play()` was given, verbatim. An ambient prop's phase
     * offset lives in `delay`, which the key alone cannot show.
     */
    playConfig: { key: string; delay?: number; startFrame?: number; repeat?: number; skipMissedFrames?: boolean } | null;
    anims: {
        currentAnim: { key: string } | null;
        isPlaying: boolean;
        timeScale: number;
        repeat: number;
        frameRate: number;
        stop(): void;
        play(config: string | { key: string; repeat?: number; frameRate?: number }): FakeSprite;
    };
    play(
        config: string | { key: string; delay?: number; startFrame?: number; repeat?: number; skipMissedFrames?: boolean },
        ignoreIfPlaying?: boolean,
    ): FakeSprite;
    setFrame(frame: string): FakeSprite;
    /** Swap the texture (and frame) — a sprite's placeholder goes on this way. */
    setTexture(texture: string, frame?: string): FakeSprite;
    setPosition(x: number, y: number): FakeSprite;
    setDepth(depth: number): FakeSprite;
    setAlpha(alpha: number): FakeSprite;
    setVisible(visible: boolean): FakeSprite;
    setOrigin(): FakeSprite;
    setRotation(rotation: number): FakeSprite;
    setScale(x?: number, y?: number): FakeSprite;
    /**
     * Its four corner tints, as Phaser keeps them (white until tinted): what
     * the outdoor lighting writes on a body, and what a spec reads back.
     */
    tintTopLeft: number;
    tintTopRight: number;
    tintBottomLeft: number;
    tintBottomRight: number;
    setTint(topLeft?: number, topRight?: number, bottomLeft?: number, bottomRight?: number): FakeSprite;
    /** Phaser 4: how the tint blends (`TintModes`); `setTintFill` is gone. */
    tintMode: number;
    setTintMode(mode: number): FakeSprite;
    clearTint(): FakeSprite;
    /** `context` is `this` for `fn`, as Phaser's emitter binds it. */
    on(event: string, fn: () => void, context?: unknown): FakeSprite;
    once(event: string, fn: () => void, context?: unknown): FakeSprite;
    off(event: string, fn: () => void, context?: unknown): FakeSprite;
    /** Fire the sprite's listeners for `event` (animation completion). */
    emit(event: string): void;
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
    /** Timers queued through `time.addEvent`, in order. */
    readonly timers: { delay: number; callback: () => void }[];
    /**
     * Every `tweens.add` config, in order. The fake applies a tween's end
     * state and completes it inline, so this is the only place a spec can
     * read what was ASKED for — "fades out over 200ms" and "jumps to alpha 0"
     * are otherwise the same observation.
     */
    readonly tweenCalls: Record<string, unknown>[];
    /** Number of times `load.start()` ran. */
    startCount(): number;
    /** Hold loads in flight until `flush()` (default: complete on start). */
    deferLoads(defer: boolean): void;
    /**
     * Put a value in the JSON cache directly — the shape `scene.load.json`
     * leaves behind once a manifest has landed. Takes priority over the
     * `*_manifest` sprite-manifest shortcut, so a spec can serve its own
     * fixture manifest under any key.
     */
    seedJson(key: string, value: unknown): void;
    /** Require the manifest to pass the loader barrier instead of priming it. */
    coldManifest(): void;
    /**
     * Make these load keys 404: the next `flush()`/`start()` fires
     * `loaderror` for them (with the file's key) instead of adding a
     * texture, and `complete` still follows. That asymmetry is real Phaser
     * — one missing file does not fail the batch.
     */
    failLoads(...keys: string[]): void;
    /** Run every queued `time.addEvent` callback, in order. */
    fireTimers(): void;
    /**
     * Fire a scene-level event (`update`, `postupdate`) at whatever
     * registered through `scene.events.on`. The glue that keeps a badge row
     * or a chat bubble on a moving sprite lives in one of those listeners.
     */
    fireSceneEvent(event: string): void;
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
                    // The CDN's shape: snake_case flags, and the NAME is
                    // what a coat is read from (`variantTraits`).
                    metadata: {
                        id: v,
                        name: v === variants[0] ? '0000' : 'Shiny',
                        is_shiny: v !== variants[0],
                        is_female: false,
                        is_mega: false,
                        is_gigantamax: false,
                        is_altcolor: false,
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

function makeSprite(x: number, y: number, texture = '', frame = ''): FakeSprite {
    const listeners = new Map<string, { fn: () => void; context?: unknown }[]>();
    const sprite: FakeSprite = {
        x,
        y,
        displayHeight: 24,
        // The fake's AnimData says 24×24 (`makeAnimDataXml`); a centred
        // origin on that frame is 12, and deliberately NOT the 16 a 32×32
        // frame would give — the frame size a body must not assume.
        displayOriginX: 12,
        displayOriginY: 12,
        alpha: 1,
        depth: 0,
        rotation: 0,
        scaleX: 1,
        scaleY: 1,
        visible: true,
        texture,
        frame,
        destroyed: false,
        played: [],
        playConfig: null,
        anims: {
            currentAnim: null,
            isPlaying: false,
            timeScale: 1,
            repeat: 0,
            frameRate: 0,
            stop() {
                sprite.anims.isPlaying = false;
            },
            play(config) {
                if (typeof config !== 'string') {
                    sprite.anims.repeat = config.repeat ?? 0;
                    sprite.anims.frameRate = config.frameRate ?? 0;
                }
                return sprite.play(config);
            },
        },
        play(config) {
            const key = typeof config === 'string' ? config : config.key;
            sprite.played.push(key);
            sprite.playConfig = typeof config === 'string' ? { key } : { ...config };
            sprite.anims.currentAnim = { key };
            sprite.anims.isPlaying = true;
            return sprite;
        },
        setFrame(frame) {
            sprite.frame = frame;
            return sprite;
        },
        setTexture(texture, frame = '') {
            sprite.texture = texture;
            sprite.frame = frame;
            return sprite;
        },
        setPosition(x, y) {
            sprite.x = x;
            sprite.y = y;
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
        setVisible(visible) {
            sprite.visible = visible;
            return sprite;
        },
        setOrigin: () => sprite,
        setRotation(rotation) {
            sprite.rotation = rotation;
            return sprite;
        },
        setScale(sx = 1, sy) {
            sprite.scaleX = sx;
            sprite.scaleY = sy ?? sx;
            return sprite;
        },
        tintTopLeft: 0xffffff,
        tintTopRight: 0xffffff,
        tintBottomLeft: 0xffffff,
        tintBottomRight: 0xffffff,
        // Phaser's own defaults: no argument is white, one colours all four.
        setTint(topLeft = 0xffffff, topRight = topLeft, bottomLeft = topLeft, bottomRight = topLeft) {
            sprite.tintTopLeft = topLeft;
            sprite.tintTopRight = topRight;
            sprite.tintBottomLeft = bottomLeft;
            sprite.tintBottomRight = bottomRight;
            return sprite;
        },
        tintMode: 0,
        setTintMode(mode) {
            sprite.tintMode = mode;
            return sprite;
        },
        clearTint: () => sprite.setTint(),
        on(event, fn, context) {
            listeners.set(event, [...(listeners.get(event) ?? []), { fn, context }]);
            return sprite;
        },
        once(event, fn, context) {
            return sprite.on(event, fn, context);
        },
        off(event, fn) {
            const rest = (listeners.get(event) ?? []).filter(entry => entry.fn !== fn);
            listeners.set(event, rest);
            return sprite;
        },
        emit(event) {
            for (const { fn, context } of [...(listeners.get(event) ?? [])]) fn.call(context);
        },
        destroy() {
            sprite.destroyed = true;
            sprite.scene = undefined;
        },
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
    opts: {
        /** The directions an animation's atlas has frames for, by animation name; all eight without one. */
        sheetRows?: Readonly<Record<string, readonly Direction8[] | undefined>>;
    } = {},
): FakePhaserScene {
    const loads: LoadCall[] = [];
    const createdAnims: string[] = [];
    const sprites: FakeSprite[] = [];
    const timers: { delay: number; callback: () => void }[] = [];
    const tweenCalls: Record<string, unknown>[] = [];
    const sceneEvents = new Map<string, (() => void)[]>();
    const textures = new Set<string>();
    const anims = new Set<string>();
    const animationFrames = new Map<string, { frames: { frame: { data: object | null; source: object | null } }[] }>();
    const jsonCache = new Map<string, unknown>();
    const seededJson = new Map<string, unknown>();
    const xmlCache = new Set<string>();
    const failing = new Set<string>();
    let primeManifest = true;

    // Phaser uses EventEmitter3, which has no Node listener warning threshold.
    const loaderEvents = new EventEmitter().setMaxListeners(0);
    const textureEvents = new EventEmitter().setMaxListeners(0);
    let pending: LoadCall[] = [];
    let deferred = false;
    let starts = 0;

    const drain = () => {
        const batch = pending;
        pending = [];
        for (const call of batch) {
            if (failing.has(call.key)) {
                loaderEvents.emit('loaderror', { key: call.key, type: call.kind === 'atlas' ? 'image' : call.kind });
                continue;
            }
            if (call.kind === 'atlas' || call.kind === 'image') textures.add(call.key);
            else if (call.kind === 'json') jsonCache.set(call.key, /^pokemon_.+_manifest$/.test(call.key) ? manifest : {});
            else xmlCache.add(call.key);
            loaderEvents.emit('filecomplete', call.key, call.kind === 'atlas' ? 'atlasjson' : call.kind);
        }
        loaderEvents.emit('complete');
    };

    const scene = {
        load: {
            atlas: (key: string, image: string, json: string) => {
                loads.push({ kind: 'atlas', key, urls: [image, json] });
                pending.push(loads[loads.length - 1]);
            },
            image: (key: string, url: string) => {
                loads.push({ kind: 'image', key, urls: [url] });
                pending.push(loads[loads.length - 1]);
            },
            json: (key: string, url: string) => {
                loads.push({ kind: 'json', key, urls: [url] });
                pending.push(loads[loads.length - 1]);
            },
            xml: (key: string, url: string) => {
                loads.push({ kind: 'xml', key, urls: [url] });
                pending.push(loads[loads.length - 1]);
            },
            once: loaderEvents.once.bind(loaderEvents),
            on: loaderEvents.on.bind(loaderEvents),
            off: loaderEvents.off.bind(loaderEvents),
            start: () => {
                starts++;
                if (!deferred) drain();
            },
        },
        cache: {
            json: {
                // The sprite manifest is served under the manager's own key
                // (`pokemon_<id>_manifest`) without a spec having to seed it.
                // That shortcut used to match ANY `*_manifest` key, which
                // silently handed the Pokémon manifest to every other loader
                // that keys a manifest the same way (the sheet categories do)
                // — and a truthy cache hit there reads as "already loaded".
                get: (key: string) =>
                    seededJson.has(key)
                        ? seededJson.get(key)
                        : primeManifest && /^pokemon_.+_manifest$/.test(key)
                          ? manifest
                          : jsonCache.get(key),
                remove: (key: string) => jsonCache.delete(key),
            },
            xml: {
                get: (key: string) => xmlCache.has(key) ? animXml : undefined,
                remove: (key: string) => xmlCache.delete(key),
            },
        },
        textures: {
            exists: (key: string) => textures.has(key),
            getFrame: (atlas: string, frame: string) =>
                textures.has(atlas) ? { name: frame } : undefined,
            // A sheet's atlas: `<Anim>-<layer>_<row>_<frame>.png`, for the rows it draws.
            get: (key: string) => ({
                key,
                has: (frame: string) => {
                    const at = /^(\w+)-(?:Anim|Shadow)_(\d{3})_\d{3}\.png$/.exec(frame);
                    if (!at || !textures.has(key)) return false;
                    const drawn = opts.sheetRows?.[at[1]];
                    return !drawn || drawn.some(direction => pmdDirIndex(direction) === Number(at[2]));
                },
            }),
            // Phaser's TextureManager emits REMOVE ('removetexture') with the
            // key once the texture is gone, synchronously, as this does.
            remove: (key: string) => {
                const had = textures.delete(key);
                if (had) textureEvents.emit('removetexture', key);
                return had;
            },
            on: textureEvents.on.bind(textureEvents),
            off: textureEvents.off.bind(textureEvents),
        },
        anims: {
            exists: (key: string) => anims.has(key),
            get: (key: string) => animationFrames.get(key),
            remove: (key: string) => {
                anims.delete(key);
                animationFrames.delete(key);
            },
            create: (config: { key: string; frames: unknown[] }) => {
                animationFrames.set(config.key, {
                    frames: config.frames.map(() => ({ frame: { data: {}, source: {} } })),
                });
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
            sprite: (x: number, y: number, texture?: string, frame?: string) => {
                const sprite = makeSprite(x, y, texture, frame);
                sprite.scene = scene;
                sprites.push(sprite);
                return sprite;
            },
        },
        events: {
            once: (event: string, fn: () => void) => {
                const once = () => {
                    scene.events.off(event, once);
                    fn();
                };
                scene.events.on(event, once);
            },
            on: (event: string, fn: () => void) => {
                sceneEvents.set(event, [...(sceneEvents.get(event) ?? []), fn]);
            },
            off: (event: string, fn: () => void) => {
                sceneEvents.set(
                    event,
                    (sceneEvents.get(event) ?? []).filter(entry => entry !== fn),
                );
            },
        },
        tweens: {
            add: (config: Record<string, unknown> & { onComplete?: () => void }) => {
                tweenCalls.push(config);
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
            // Unlike delayedCall this does NOT fire inline: the callers that
            // use it (a beam's hold, a looping particle's duration) tear the
            // visual down in it, so firing on creation would leave nothing
            // for a spec to look at. Drive it with `fireTimers()`.
            addEvent: (config: { delay: number; callback: () => void }) => {
                const entry = { delay: config.delay, callback: config.callback };
                timers.push(entry);
                const remove = () => {
                    const at = timers.indexOf(entry);
                    if (at >= 0) timers.splice(at, 1);
                };
                // A TimerEvent's own `destroy()` takes it off the clock too.
                return { remove, destroy: remove };
            },
        },
    } as unknown as Scene;

    return {
        scene,
        loads,
        createdAnims,
        sprites,
        timers,
        tweenCalls,
        startCount: () => starts,
        deferLoads: (defer: boolean) => {
            deferred = defer;
        },
        seedJson: (key: string, value: unknown) => {
            seededJson.set(key, value);
        },
        failLoads: (...keys: string[]) => {
            for (const key of keys) failing.add(key);
        },
        fireTimers: () => {
            for (const timer of [...timers]) timer.callback();
        },
        fireSceneEvent: (event: string) => {
            for (const listener of [...(sceneEvents.get(event) ?? [])]) listener();
        },
        flush: drain,
        coldManifest: () => { primeManifest = false; },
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
