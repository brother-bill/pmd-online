import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';

import { StoryScript } from '../../../story/lib/story-script';
import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';
import { STORY_BACKDROPS, backdropTextureKey } from '../../../story/scenes/story-backdrops';
import { decodePng } from '../../../../shared/lib/wardrobe/wardrobe-art';
import { SALTLIGHT_LAMP, type Act2LandingContext } from './act2-landing-cutscenes';
import {
    ACT2_SALTLIGHT_EPILOGUE_LINES,
    SALTLIGHT_EPILOGUE_ANIMATIONS,
    SALTLIGHT_EPILOGUE_STAGING,
    playSaltlightEpilogue,
} from './act2-saltlight-epilogue';
import { SALTLIGHT_LAMP_AT, SALTLIGHT_LIGHT, beamAlpha, haloAlpha } from './saltlight-lamp-light';

vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * A2-5e over its painting (owner R17, point 60: "it should be
 * animated/show the glow"): the lamp is lit AT the lantern room on the
 * `saltlight-dusk` painting, not as a flare over the whole screen, it is
 * still lit when the close is said and while the painting lifts, and
 * Ampharos is on the painting. The scene runs over a fake Phaser scene
 * whose painting is already in the texture cache; tweens are recorded, and
 * every finite one lands at once.
 */

const PAINTING = join(import.meta.dirname, '../../../../../../docs/reference/story-backdrops/staging', STORY_BACKDROPS['saltlight-dusk']);

/** The camera: 640×360 at zoom 1, so the 320×180 painting is drawn at 2 canvas px a painting px. */
const CAMERA = { width: 640, height: 360, zoom: 1 };
const PAINT_SCALE = 2;
const toScreen = (at: { x: number; y: number }) => ({
    x: CAMERA.width / 2 + (at.x - 160) * PAINT_SCALE,
    y: CAMERA.height / 2 + (at.y - 90) * PAINT_SCALE,
});

interface FakeObject {
    kind: string;
    key?: string;
    color?: number;
    x: number;
    y: number;
    alpha: number;
    scaleX: number;
    scaleY: number;
    active: boolean;
    visible: boolean;
    blendMode?: unknown;
    origin: [number, number];
    width: number;
    height: number;
    destroy(): void;
    [method: string]: unknown;
}

interface TweenRecord {
    targets: FakeObject | FakeObject[];
    repeat?: number;
    yoyo?: boolean;
    [prop: string]: unknown;
}

function fakeObject(kind: string, x: number, y: number, extra: Partial<FakeObject> = {}): FakeObject {
    const obj = {
        kind,
        x,
        y,
        alpha: 1,
        scaleX: 1,
        scaleY: 1,
        active: true,
        visible: true,
        origin: [0.5, 0.5],
        width: 16,
        height: 16,
        ...extra,
    } as FakeObject;
    const chain = (fn: (...args: never[]) => void) => (...args: never[]) => {
        fn(...args);
        return obj;
    };
    obj['setScrollFactor'] = chain(() => undefined);
    obj['setDepth'] = chain(() => undefined);
    obj['setAngle'] = chain(() => undefined);
    obj['setAlpha'] = chain((alpha: number) => (obj.alpha = alpha));
    obj['setVisible'] = chain((visible: boolean) => (obj.visible = visible));
    obj['setPosition'] = chain((px: number, py: number) => {
        obj.x = px;
        obj.y = py;
    });
    obj['setScale'] = chain((sx: number, sy?: number) => {
        obj.scaleX = sx;
        obj.scaleY = sy ?? sx;
    });
    obj['setOrigin'] = chain((ox: number, oy?: number) => (obj.origin = [ox, oy ?? ox]));
    obj['setBlendMode'] = chain((mode: unknown) => (obj.blendMode = mode));
    obj.destroy = vi.fn(() => {
        obj.active = false;
    });
    return obj;
}

const TWEEN_CONFIG = new Set(['targets', 'duration', 'ease', 'yoyo', 'repeat', 'onComplete', 'delay']);

function fakeScene(opts: { painting: boolean }) {
    const objects: FakeObject[] = [];
    const tweens: TweenRecord[] = [];
    const textures = new Set<string>(opts.painting ? [backdropTextureKey('saltlight-dusk')] : []);
    const loadErrors: ((file: { key: string }) => void)[] = [];
    const keep = (obj: FakeObject) => {
        objects.push(obj);
        return obj;
    };
    const scene = {
        cameras: { main: { ...CAMERA, shake: vi.fn(), stopFollow: vi.fn(), centerOn: vi.fn(), fadeIn: vi.fn() } },
        assetUrl: (path: string) => path,
        // A painting not in the cache fails to load, as a 404 does.
        load: {
            once: vi.fn(),
            off: vi.fn(),
            on: (event: string, fn: (file: { key: string }) => void) => {
                if (event === 'loaderror') loadErrors.push(fn);
            },
            image: (key: string) => {
                for (const fail of loadErrors) fail({ key });
            },
            isLoading: () => true,
        },
        textures: {
            exists: (key: string) => textures.has(key),
            createCanvas: (key: string, width: number, height: number) => {
                textures.add(key);
                return {
                    getContext: () => ({
                        createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
                        putImageData: vi.fn(),
                    }),
                    refresh: vi.fn(),
                    setFilter: vi.fn(),
                    width,
                    height,
                };
            },
        },
        add: {
            rectangle: (x: number, y: number, _w: number, _h: number, color: number) => keep(fakeObject('rectangle', x, y, { color })),
            image: (x: number, y: number, key: string) =>
                keep(fakeObject('image', x, y, key.startsWith('story-backdrop-') ? { key, width: 320, height: 180 } : { key })),
        },
        tweens: {
            add: (config: TweenRecord & { onComplete?: () => void }) => {
                tweens.push(config);
                // A looping tween never completes; every other one lands at once.
                if (config.repeat === -1) return config;
                const targets = Array.isArray(config.targets) ? config.targets : [config.targets];
                for (const [prop, value] of Object.entries(config)) {
                    if (TWEEN_CONFIG.has(prop)) continue;
                    for (const target of targets) (target as unknown as Record<string, unknown>)[prop] = value;
                }
                config.onComplete?.();
                return config;
            },
            killTweensOf: vi.fn(),
        },
        time: { delayedCall: (_ms: number, fn: () => void) => fn() },
    };
    return { scene: scene as unknown as Phaser.Scene, objects, tweens, killTweensOf: scene.tweens.killTweensOf };
}

function fakeStage() {
    const spawned: FakeObject[] = [];
    const driver = { playWalk: vi.fn(), setIdle: vi.fn(), pinDepth: vi.fn() };
    const stage = {
        spawn: vi.fn(async (_species: string, at: { x: number; y: number }) => {
            const sprite = fakeObject('sprite', at.x, at.y);
            spawned.push(sprite);
            return { sprite, shadow: fakeObject('shadow', at.x, at.y), driver };
        }),
        remove: vi.fn(),
    };
    return { stage, spawned, driver };
}

const speaker = { rosterId: 'hero', dexNo: 1, name: 'Bulbasaur', species: 'Bulbasaur' };
const script = () => new StoryScript({ instant: (key: string) => key } as never, { hero: speaker, partner: speaker } as never);
const L = ACT2_SALTLIGHT_EPILOGUE_LINES;
const keysOf = (...tables: readonly { key: string }[][]) => tables.flat().map(line => line.key);

function play(opts: { painting: boolean; still: boolean }) {
    const fake = fakeScene({ painting: opts.painting });
    const { stage, spawned, driver } = fakeStage();
    const keys: string[] = [];
    /** What was on screen as each line was said. */
    const atLine = new Map<string, { halo?: FakeObject; beam?: FakeObject; backdrop?: FakeObject; ampharos?: FakeObject }>();
    const live = (pred: (obj: FakeObject) => boolean) => fake.objects.find(obj => obj.active && pred(obj));
    const say = vi.fn(async (lines: (string | StoryLine)[]) => {
        for (const line of lines) {
            const key = typeof line === 'string' ? line : line.text;
            keys.push(key);
            const snap = (obj: FakeObject | undefined) => (obj ? { ...obj } : undefined);
            atLine.set(key, {
                halo: snap(live(obj => obj.key?.startsWith('saltlight-lamp-halo') ?? false)),
                beam: snap(live(obj => obj.key?.startsWith('saltlight-lamp-beam') ?? false)),
                backdrop: snap(live(obj => obj.key === backdropTextureKey('saltlight-dusk'))),
                ampharos: snap(spawned.find(sprite => sprite.active)),
            });
        }
        return {};
    });
    const ctx = {
        scene: fake.scene,
        director: new Proxy({}, { get: () => vi.fn(() => Promise.resolve()) }),
        stage,
        script: script(),
        speciesName: (s: string) => s,
        say,
        stationAt: () => null,
        playerSprite: { x: 400, y: 300 },
        reducedMotion: () => opts.still,
        restoreCamera: vi.fn(),
    } as unknown as Act2LandingContext;
    return { ctx, keys, atLine, stage, spawned, driver, ...fake, run: () => playSaltlightEpilogue(ctx) };
}

describe('the Saltlight lamp on its painting', () => {
    it('sits on the lantern room’s lit glass: the 2×2 brightest pixels of the committed painting', () => {
        const image = decodePng(readFileSync(PAINTING), inflateSync);
        const rgb = (x: number, y: number) => {
            const i = (y * image.width + x) * 4;
            return [image.data[i], image.data[i + 1], image.data[i + 2]];
        };
        // The point is the corner the four glass pixels share.
        for (const [x, y] of [
            [SALTLIGHT_LAMP_AT.x - 1, SALTLIGHT_LAMP_AT.y - 1],
            [SALTLIGHT_LAMP_AT.x, SALTLIGHT_LAMP_AT.y - 1],
            [SALTLIGHT_LAMP_AT.x - 1, SALTLIGHT_LAMP_AT.y],
            [SALTLIGHT_LAMP_AT.x, SALTLIGHT_LAMP_AT.y],
        ]) {
            expect(rgb(x, y), `(${x}, ${y})`).toEqual([250, 217, 151]);
        }
    });

    it('glows in flat bands that fade outward, and nothing past the halo’s edge', () => {
        const alphas = [0, 0.29, 0.31, 0.59, 0.61, 0.99].map(haloAlpha);
        expect(alphas).toEqual([...alphas].sort((a, b) => b - a));
        expect(new Set(alphas).size).toBe(SALTLIGHT_LIGHT.haloBands.length);
        expect(haloAlpha(1)).toBe(0);
    });

    it('throws a beam that widens and fades along its length, and is dark outside its wedge', () => {
        const near = beamAlpha(0.5, 0);
        const far = beamAlpha(SALTLIGHT_LIGHT.beamLength - 0.5, 0);
        expect(near).toBe(SALTLIGHT_LIGHT.beamAlpha);
        expect(far).toBeGreaterThan(0);
        expect(far).toBeLessThan(near);
        expect(beamAlpha(1, 2)).toBe(0);
        expect(beamAlpha(SALTLIGHT_LIGHT.beamLength - 1, 5)).toBeGreaterThan(0);
        expect(beamAlpha(SALTLIGHT_LIGHT.beamLength, 0)).toBe(0);
    });
});

describe('A2-5e over the saltlight-dusk painting (owner R17, point 60)', () => {
    it('says every line in order: the close over the painting, the Partner’s line on the Landing', async () => {
        const run = play({ painting: true, still: false });
        await run.run();
        expect(run.keys).toEqual(keysOf([...L.open], [...L.why], [...L.meet], [...L.lit], [...L.bell], [...L.watch], [...L.thanks], [...L.close]));
        expect(run.atLine.get(L.close[0].key)?.backdrop).toBeDefined();
        expect(run.atLine.get(L.close[1].key)?.backdrop).toBeUndefined();
        expect(run.ctx.restoreCamera).toHaveBeenCalled();
    });

    it('lights the lamp AT the lantern room, never as a flare over the whole screen', async () => {
        const run = play({ painting: true, still: false });
        await run.run();
        const lit = run.atLine.get(L.lit[0].key);
        const lamp = toScreen(SALTLIGHT_LAMP_AT);
        expect(lit?.halo).toMatchObject({ x: lamp.x, y: lamp.y, alpha: 1, scaleX: PAINT_SCALE });
        expect(lit?.beam).toMatchObject({ x: lamp.x, y: lamp.y, origin: [0, 0.5] });
        expect(run.objects.filter(obj => obj.kind === 'rectangle' && obj.color === SALTLIGHT_LAMP)).toEqual([]);
    });

    it('animates it: the halo blooms and breathes, the beam turns, and at the second bell it dips and holds', async () => {
        const run = play({ painting: true, still: false });
        await run.run();
        const halo = run.objects.find(obj => obj.key?.startsWith('saltlight-lamp-halo'));
        const beam = run.objects.find(obj => obj.key?.startsWith('saltlight-lamp-beam'));
        const loops = run.tweens.filter(tween => tween.repeat === -1);
        expect(loops.find(tween => tween.targets === beam)).toMatchObject({ scaleX: -PAINT_SCALE, yoyo: true });
        expect(loops.find(tween => tween.targets === halo)).toMatchObject({ yoyo: true });
        expect(run.tweens.find(tween => tween.targets === halo && tween['scaleX'] === PAINT_SCALE && tween.repeat === undefined)).toBeDefined();
        expect(run.tweens.some(tween => Array.isArray(tween.targets) && tween['alpha'] === SALTLIGHT_LIGHT.dipAlpha)).toBe(true);
        // Held at the bell, and still lit when the close is said.
        expect(run.atLine.get(L.bell[0].key)?.halo?.alpha).toBe(1);
        expect(run.atLine.get(L.close[0].key)?.halo).toMatchObject({ alpha: 1 });
        expect(run.atLine.get(L.close[0].key)?.beam).toBeDefined();
        // The looping tweens end with the scene.
        expect(run.killTweensOf).toHaveBeenCalledWith(halo);
        expect(run.killTweensOf).toHaveBeenCalledWith(beam);
    });

    it('fades the lamp with the painting as it lifts, not before', async () => {
        const run = play({ painting: true, still: false });
        await run.run();
        const halo = run.objects.find(obj => obj.key?.startsWith('saltlight-lamp-halo'));
        const backdrop = run.objects.find(obj => obj.key === backdropTextureKey('saltlight-dusk'));
        const fadesOut = (target: FakeObject | undefined) =>
            run.tweens.findIndex(tween => tween.targets === target && tween['alpha'] === 0 && tween['duration'] === 900);
        expect(fadesOut(halo)).toBeGreaterThan(-1);
        // One lift: the painting's fade and the lamp's are the same call.
        expect(Math.abs(fadesOut(halo) - fadesOut(backdrop))).toBeLessThanOrEqual(3);
        expect(halo?.active).toBe(false);
    });

    it('stages Ampharos on the painting: up the path to the lighthouse, and home again under the close', async () => {
        const run = play({ painting: true, still: false });
        await run.run();
        const A = SALTLIGHT_EPILOGUE_STAGING.ampharos;
        expect(run.stage.spawn).toHaveBeenCalledWith('Ampharos', { x: 400, y: 300 }, expect.objectContaining({ footing: 'air' }));
        expect(SALTLIGHT_EPILOGUE_ANIMATIONS.map(need => need.species)).toEqual(['Ampharos']);
        const sprite = run.spawned[0];
        expect(sprite.scaleX).toBe(PAINT_SCALE * A.scale);
        const upAt = toScreen(A.at);
        expect(run.atLine.get(L.meet[0].key)?.ampharos).toMatchObject({ x: upAt.x, y: upAt.y, alpha: 1 });
        expect(run.driver.playWalk).toHaveBeenCalledWith('up-right');
        expect(run.driver.playWalk).toHaveBeenCalledWith('down-left');
        const home = toScreen(A.home);
        expect(run.tweens.find(tween => tween.targets === sprite && tween['x'] === home.x)).toMatchObject({ alpha: 0, duration: A.walkHomeMs });
        expect(run.stage.remove).toHaveBeenCalled();
    });

    it('under reduced motion: the lamp is simply lit and steady, Ampharos already at the lighthouse', async () => {
        const run = play({ painting: true, still: true });
        await run.run();
        expect(run.tweens.filter(tween => tween.repeat === -1)).toEqual([]);
        expect(run.tweens.some(tween => tween['alpha'] === SALTLIGHT_LIGHT.dipAlpha)).toBe(false);
        expect(run.atLine.get(L.lit[0].key)?.halo).toMatchObject({ alpha: 1, scaleX: PAINT_SCALE });
        expect(run.atLine.get(L.close[0].key)?.halo).toMatchObject({ alpha: 1 });
        const at = toScreen(SALTLIGHT_EPILOGUE_STAGING.ampharos.at);
        expect(run.atLine.get(L.open[0].key)?.ampharos).toMatchObject({ x: at.x, y: at.y });
        expect(run.driver.playWalk).not.toHaveBeenCalled();
        expect(run.keys).toEqual(keysOf([...L.open], [...L.why], [...L.meet], [...L.lit], [...L.bell], [...L.watch], [...L.thanks], [...L.close]));
    });

    it('on plain black (no painting): nobody is staged and the lamp falls back to the screen flare', async () => {
        const run = play({ painting: false, still: true });
        await run.run();
        expect(run.stage.spawn).not.toHaveBeenCalled();
        expect(run.objects.some(obj => obj.key?.startsWith('saltlight-lamp'))).toBe(false);
        expect(run.objects.filter(obj => obj.kind === 'rectangle' && obj.color === SALTLIGHT_LAMP)).toHaveLength(2);
        expect(run.keys).toEqual(keysOf([...L.open], [...L.why], [...L.meet], [...L.lit], [...L.bell], [...L.watch], [...L.thanks], [...L.close]));
    });
});
