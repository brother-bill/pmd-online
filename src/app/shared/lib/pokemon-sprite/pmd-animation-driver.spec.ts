import walkOffsets from '../../../../testing/fixtures/sprite-0025-walk-offsets.json';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { Animations, GameObjects, Textures, Types } from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakePhaserScene, makeSpriteManifest } from '../../../../testing/phaser-scene.fake';
import { BALANCE } from '../../config/balance.config';
import { PokemonSpriteManager } from './pokemon-sprite-manager';
import { PMDAnimationDriver, setPokemonBaseTint } from './pmd-animation-driver';
import { ENTITY_SHADOW_TINT } from '../../config/entity-shadow.config';
import { tileToWorld } from '../../config/dungeon-grid/dungeon.config';
import { dungeonActorDepth, dungeonPropDepth, enableDungeonYSort } from './dungeon-depth';
import type { Direction8 } from '../../types/grid';

// Measured from assets.tahatime.com/sprites/0025/0000/{Idle,Walk,Attack}-Shadow.json
// and manifest.json on 2026-10-02. Idle is a 240×448 sheet, NOT a sprite that
// size: its 48 untrimmed frames are 40×56. The PNG contains RGB mask rings.
const ATLAS = {
    Idle: { width: 40, height: 56, durations: [40, 2, 3, 3, 3, 2] },
    Walk: { width: 32, height: 40, durations: [8, 10, 8, 10] },
    Sleep: { width: 32, height: 40, durations: [8, 8] },
    Attack: { width: 80, height: 80, durations: [2, 4, 1, 1, 1, 2, 2, 2, 2, 4] },
};

// As in phaser-gamepad-upstream.spec.ts, load the vendor source without
// booting a renderer or replacing the suite's shared Phaser module mock.
const require = createRequire(join(process.cwd(), 'package.json'));
const vendor = (path: string): unknown => require(join(process.cwd(), 'node_modules/phaser/src', path));
const Frame = vendor('textures/Frame.js') as typeof Textures.Frame;
const parseAtlas = vendor('textures/parsers/JSONHash.js') as (
    texture: Textures.Texture, sourceIndex: number, json: object,
) => void;
const animationState = vendor('animations/AnimationState.js') as typeof Animations.AnimationState;
const visibility = vendor('gameobjects/components/Visible.js') as { visible: PropertyDescriptor };
const size = vendor('gameobjects/components/Size.js') as { setSizeToFrame: (this: GameObjects.Sprite) => void };
const origin = vendor('gameobjects/components/Origin.js') as {
    updateDisplayOrigin: (this: GameObjects.Sprite) => void;
    displayOriginX: PropertyDescriptor;
    displayOriginY: PropertyDescriptor;
};

/** Real atlas parser/Frame geometry, with the loader still controlled by flush(). */
function atlasFrames(key: string, prefix: string, info: typeof ATLAS.Idle) {
    const frames = new Map<string, Textures.Frame>();
    const texture = {
        key,
        source: [{ width: info.width * info.durations.length, height: info.height * 8 }],
        add(name: string, sourceIndex: number, x: number, y: number, width: number, height: number) {
            const frame = new Frame(texture as unknown as Textures.Texture, name, sourceIndex, x, y, width, height);
            frames.set(name, frame);
            return frame;
        },
    };
    const json = { frames: Object.fromEntries(Array.from({ length: 8 }, (_, direction) =>
        info.durations.map((_, index) => [
            `${prefix}_${String(direction).padStart(3, '0')}_${String(index).padStart(3, '0')}.png`,
            {
                frame: { x: index * info.width, y: direction * info.height, w: info.width, h: info.height },
                rotated: false,
                trimmed: false,
                spriteSourceSize: { x: 0, y: 0, w: info.width, h: info.height },
                sourceSize: { w: info.width, h: info.height },
            },
        ]),
    ).flat()) };
    parseAtlas(texture as unknown as Textures.Texture, 0, json);
    return frames;
}

async function setup(
    initial = ['Idle', 'Walk', 'Attack'],
    opts: {
        ySorted?: boolean;
        intendedOnly?: boolean;
        /** The rows a sheet draws; all eight without one. */
        directions?: Partial<Record<keyof typeof ATLAS, Direction8[]>>;
        /** A sheet's `available_directions`, as the CDN's manifest lists it. */
        listed?: Partial<Record<keyof typeof ATLAS, Direction8[]>>;
    } = {},
) {
    const manifest = makeSpriteManifest(Object.keys(ATLAS));
    for (const [name, listed] of Object.entries(opts.listed ?? {})) {
        manifest.variants['0000'].animations[name].available_directions = listed;
    }
    const xml = new DOMParser().parseFromString(`<AnimData><Anims>${Object.entries(ATLAS).map(([name, info]) =>
        `<Anim><Name>${name}</Name><FrameWidth>${info.width}</FrameWidth><FrameHeight>${info.height}</FrameHeight>` +
        `<Durations>${info.durations.map(ticks => `<Duration>${ticks}</Duration>`).join('')}</Durations></Anim>`,
    ).join('')}</Anims></AnimData>`, 'text/xml');
    const fake = fakePhaserScene(manifest, xml, { sheetRows: opts.directions });
    const create = fake.scene.anims.create.bind(fake.scene.anims);
    vi.spyOn(fake.scene.anims, 'create').mockImplementation(config => {
        if (!config.key) throw new Error('Expected a named sprite animation');
        const result = create(config);
        const animation = fake.scene.anims.get(config.key)!;
        const entries = config.frames as Types.Animations.AnimationFrame[];
        const name = config.key.split('_')[2] as keyof typeof ATLAS;
        const shadow = config.key.includes('_shadow_');
        const frames = atlasFrames(entries[0].key!, `${name}-${shadow ? 'Shadow' : 'Anim'}`, ATLAS[name]);
        animation.frames = entries.map(entry => ({
            frame: frames.get(String(entry.frame)), duration: entry.duration,
        })) as Animations.AnimationFrame[];
        return result;
    });

    const add = fake.scene.add.sprite.bind(fake.scene.add);
    const tints: ReturnType<typeof vi.spyOn>[] = [];
    vi.spyOn(fake.scene.add, 'sprite').mockImplementation((x, y, texture, frame) => {
        const sprite = add(x, y, texture, frame);
        tints.push(vi.spyOn(sprite, 'setTint'));
        Object.assign(sprite, { _visible: true, renderFlags: 15 });
        Object.defineProperty(sprite, 'visible', { ...visibility.visible, configurable: true });
        // The stock fake records play keys but never assigns frames or bounds.
        // Exercise Phaser's actual frame assignment, size and origin code here.
        Object.assign(sprite, {
            width: 32, height: 32, originX: 0.5, originY: 0.5, _originComponent: true,
            setSizeToFrame: size.setSizeToFrame,
            updateDisplayOrigin: origin.updateDisplayOrigin,
        });
        Object.defineProperties(sprite, {
            displayOriginX: origin.displayOriginX,
            displayOriginY: origin.displayOriginY,
        });
        const play = sprite.play.bind(sprite);
        vi.spyOn(sprite, 'play').mockImplementation((config, ignore) => {
            play(config, ignore);
            const key = typeof config === 'string' ? config : config.key;
            if (typeof key !== 'string') throw new Error('Expected an animation key');
            animationState.prototype.setCurrentFrame.call(
                { parent: sprite } as unknown as Animations.AnimationState,
                fake.scene.anims.get(key)!.frames[0],
            );
            return sprite;
        });
        return sprite;
    });
    const manager = new PokemonSpriteManager(fake.scene, '0025', { animations: initial });
    await manager.loadStandalone();
    if (opts.ySorted) enableDungeonYSort(fake.scene);
    const driver = new PMDAnimationDriver(fake.scene, manager, undefined, opts.intendedOnly ? 'intended-only' : undefined);
    const { sprite, shadow } = driver.initSprites(100, 200);
    return { fake, manager, driver, sprite, shadow, tints };
}

afterEach(() => vi.restoreAllMocks());

describe('PMDAnimationDriver shadow masks', () => {
    it('keeps outdoor registration inert in dungeon scenes, including replacement and semantic tints', async () => {
        const { driver, sprite, shadow, tints } = await setup();
        expect(tints[0]).not.toHaveBeenCalled();
        expect(tints[1]).not.toHaveBeenCalled();
        setPokemonBaseTint(sprite, 0x8899aa);
        expect(tints[1]).toHaveBeenLastCalledWith(0x8899aa);
        driver.setIdle('down');
        const replacement = driver.initSprites(50, 60);
        sprite.destroy(); shadow.destroy();
        driver.setIdle('down');
        expect(replacement.shadow.visible).toBe(true);
        expect(replacement.sprite.frame.name).toBe('Idle-Anim_000_000.png');
    });

    it('neutralizes only the shadow RGB and renders no missing texture before first play', async () => {
        const { driver, sprite, shadow, tints } = await setup();
        expect(shadow.visible).toBe(false);
        driver.setIdle('down');
        expect(tints[0]).toHaveBeenCalledWith(0x000000);
        expect(shadow.visible).toBe(true);
        expect(shadow.frame.name).toBe('Idle-Shadow_000_000.png');
        expect([shadow.width, shadow.height]).toEqual([40, 56]);
        expect([shadow.displayOriginX, shadow.displayOriginY]).toEqual([20, 28]);
        expect([shadow.x, shadow.y]).toEqual([100, 200]);
        expect(sprite.frame.name).toBe('Idle-Anim_000_000.png');
        expect(tints[1]).not.toHaveBeenCalled();
    });

    it('uses frame bounds, direction and timing across idle, walk and attack without resizing the mask', async () => {
        const { fake, driver, shadow, sprite, manager } = await setup();
        shadow.setScale(2);
        shadow.setAlpha(0.3);
        driver.setIdle('down');
        driver.playWalk('right', true);
        expect(shadow.frame.name).toBe('Walk-Shadow_002_000.png');
        expect([shadow.width, shadow.height]).toEqual([32, 40]);
        expect(shadow.anims.timeScale).toBe(2.5);
        expect(sprite.anims.timeScale).toBe(2.5);
        driver.playAttack('up');
        expect(shadow.frame.name).toBe('Attack-Shadow_004_000.png');
        expect([shadow.width, shadow.height]).toEqual([80, 80]);
        expect([shadow.displayOriginX, shadow.displayOriginY]).toEqual([40, 40]);
        expect(shadow.anims.timeScale).toBe(1);
        expect(shadow.scaleX).toBe(2);
        expect(shadow.scaleY).toBe(2);
        expect(shadow.alpha).toBe(0.3);
        expect(sprite.frame.name).toBe('Attack-Anim_004_000.png');
        const frames = fake.scene.anims.get(manager.getShadowAnimationKey('Attack', 'up'))!.frames;
        expect(frames.map(frame => frame.duration)).toEqual(ATLAS.Attack.durations.map(ticks => ticks * (1000 / 60)));
        animationState.prototype.setCurrentFrame.call({ parent: shadow } as unknown as Animations.AnimationState, frames[9]);
        expect(shadow.frame.name).toBe('Attack-Shadow_004_009.png');
        expect([shadow.width, shadow.height]).toEqual([80, 80]);
    });

    it('reveals the correct frame when a deferred atlas load finishes, without a timer or another play', async () => {
        const { fake, manager, driver, shadow } = await setup([]);
        fake.deferLoads(true);
        const upgrade = vi.spyOn(manager, 'loadAnimations');
        driver.setIdle('down');
        expect(shadow.visible).toBe(false);
        expect(shadow.anims.currentAnim).toBeNull();
        fake.flush();
        await Promise.all(upgrade.mock.results.map(result => result.value));
        expect(shadow.visible).toBe(true);
        expect(shadow.frame.name).toBe('Idle-Shadow_000_000.png');
        expect([shadow.width, shadow.height]).toEqual([40, 56]);
        expect(fake.timers).toEqual([]);
    });

    it('hides a missing or evicted shadow instead of holding a stale frame, then restores it on a valid play', async () => {
        const { fake, manager, driver, shadow, sprite } = await setup();
        driver.setIdle('down');
        fake.scene.anims.remove(manager.getShadowAnimationKey('Walk', 'down'));
        driver.playWalk('down');
        expect(shadow.visible).toBe(false);
        expect(shadow.anims.isPlaying).toBe(false);
        expect(sprite.frame.name).toBe('Walk-Anim_000_000.png');
        driver.setIdle('down');
        expect(shadow.visible).toBe(true);
        const frames = fake.scene.anims.get(manager.getShadowAnimationKey('Attack', 'down'))!.frames;
        frames[frames.length - 1].frame!.destroy();
        driver.playNamed('Attack', 'down');
        expect(shadow.visible).toBe(false);
        expect(sprite.frame.name).toBe('Attack-Anim_000_000.png');
    });

    it.each([false, true])('repairs a standing sprite after repeated atlas losses (intended-only: %s)', async intendedOnly => {
        const { fake, manager, driver, sprite } = await setup(['Idle'], { intendedOnly });
        driver.setIdle('down');
        const upgrade = vi.spyOn(manager, 'loadAnimations');
        fake.deferLoads(true);
        for (let visit = 0; visit < 2; visit++) {
            const previous = sprite.frame;
            fake.scene.textures.remove(manager._getAnimAtlasKey('Idle'));
            for (const frame of fake.scene.anims.get(manager.getAnimationKey('Idle', 'down'))!.frames) {
                frame.frame!.destroy();
            }
            driver.setIdle('down');
            expect(sprite.anims.isPlaying).toBe(false);
            if (intendedOnly) expect(sprite.visible).toBe(false);
            fake.flush();
            await Promise.all(upgrade.mock.results.map(result => result.value));
            expect(sprite.anims.isPlaying).toBe(true);
            expect(sprite.frame).not.toBe(previous);
            expect(sprite.frame.name).toBe('Idle-Anim_000_000.png');
            expect(sprite.frame.source).toBeTruthy();
            if (intendedOnly) expect(sprite.visible).toBe(true);
        }
        expect(upgrade).toHaveBeenCalledTimes(2);
        manager.destroy();
    });

    it('preserves a caller-hidden shadow when changing a valid animation', async () => {
        const { driver, shadow } = await setup();
        driver.setIdle('down');
        shadow.setVisible(false);
        driver.playWalk('down');
        expect(shadow.visible).toBe(false);
    });
});

// Owner 2026-10-05: the Bidoof chest drew over the hero walking up to it from
// below. Bodies in a dungeon sort by their feet now, and the chest with them.
describe('PMDAnimationDriver dungeon y-sort', () => {
    it('keeps the flat depth 10 in a scene that does not sort (the towns sort their own)', async () => {
        const { fake, sprite, shadow } = await setup();
        sprite.y = 900;
        fake.fireSceneEvent('postupdate');
        expect(sprite.depth).toBe(10);
        expect(shadow.depth).toBe(9);
    });

    it('draws the body at its feet depth from the first frame, and follows a walk every frame', async () => {
        const { fake, sprite, shadow } = await setup(undefined, { ySorted: true });
        expect(sprite.depth).toBe(dungeonActorDepth(200));
        // Halfway through a step south: the depth moves with the tween, not per tile
        sprite.y = 212;
        fake.fireSceneEvent('postupdate');
        expect(sprite.depth).toBe(dungeonActorDepth(212));
        expect(sprite.depth).toBeGreaterThan(dungeonActorDepth(200));
        // Shadows stay flat, under every body and every standing prop
        expect(shadow.depth).toBe(9);
    });

    it('puts the hero in front of a chest from below and behind it from above', async () => {
        const chestRow = 5;
        const { fake, sprite } = await setup(undefined, { ySorted: true });
        sprite.y = tileToWorld(chestRow + 1);
        fake.fireSceneEvent('postupdate');
        expect(sprite.depth).toBeGreaterThan(dungeonPropDepth(chestRow));
        sprite.y = tileToWorld(chestRow - 1);
        fake.fireSceneEvent('postupdate');
        expect(sprite.depth).toBeLessThan(dungeonPropDepth(chestRow));
    });

    it('stops sorting a body a cutscene pinned, and one that was destroyed', async () => {
        const pinned = await setup(undefined, { ySorted: true });
        pinned.driver.pinDepth(9000);
        pinned.sprite.y = 400;
        pinned.fake.fireSceneEvent('postupdate');
        expect(pinned.sprite.depth).toBe(9000);

        const gone = await setup(undefined, { ySorted: true });
        const setDepth = vi.spyOn(gone.sprite, 'setDepth');
        gone.sprite.emit('destroy');
        gone.sprite.y = 400;
        gone.fake.fireSceneEvent('postupdate');
        expect(setDepth).not.toHaveBeenCalled();
    });
});


describe('intended-only body readiness', () => {
    it('starts hidden despite initialized atlases, then reveals actual idle, walk and named frames', async () => {
        const { driver, sprite, shadow, manager } = await setup(undefined, { intendedOnly: true });
        expect(sprite.visible).toBe(false);
        expect(sprite.renderFlags & 1).toBe(0);
        expect(driver.hasIntendedFrame()).toBe(false);
        driver.setIdle('down');
        expect(driver.hasIntendedFrame()).toBe(true);
        expect(sprite.visible).toBe(true);
        expect(sprite.renderFlags & 1).toBe(1);
        expect(shadow.visible).toBe(true);
        driver.playWalk('left');
        expect(driver.hasIntendedFrame()).toBe(true);
        driver.playNamed('Attack', 'up');
        expect(driver.hasIntendedFrame()).toBe(true);
        driver.setIdle('down');
        driver.setAsleep(true);
        await manager.loadAnimations(['Sleep']);
        driver.setIdle('down');
        expect(sprite.frame.name).toBe('Sleep-Anim_000_000.png');
        expect(driver.hasIntendedFrame()).toBe(true);
    });

    it('preserves external body and shadow hiding through repeated playback and repairs', async () => {
        const { driver, sprite, shadow } = await setup(undefined, { intendedOnly: true });
        sprite.setVisible(false);
        shadow.setVisible(false);
        driver.setIdle('down');
        driver.playWalk('up');
        driver.playAttack('left');
        expect(driver.hasIntendedFrame()).toBe(true);
        expect(sprite.visible).toBe(false);
        expect(shadow.visible).toBe(false);
        sprite.setVisible(true);
        expect(sprite.visible).toBe(true);
        expect(shadow.visible).toBe(false);
    });

    it('hides freed selected frames and rejects foreign textures without mutating in the query', async () => {
        const { fake, driver, sprite, shadow } = await setup(undefined, { intendedOnly: true });
        driver.setIdle('down');
        sprite.frame.destroy();
        expect(driver.hasIntendedFrame()).toBe(false);
        expect(sprite.visible).toBe(true); // the query has no side effects
        fake.fireSceneEvent('postupdate');
        expect(sprite.visible).toBe(false);
        expect(shadow.visible).toBe(false);
        driver.playWalk('down');
        expect(sprite.visible).toBe(true);
        Object.assign(sprite, { texture: { key: '__MISSING' } });
        expect(driver.hasIntendedFrame()).toBe(false);
        fake.fireSceneEvent('postupdate');
        expect(sprite.visible).toBe(false);
    });

    it('waits for an on-demand atlas to assign a live intended frame', async () => {
        const { fake, driver, sprite, shadow, manager } = await setup([], { intendedOnly: true });
        fake.deferLoads(true);
        driver.setIdle('down');
        expect(sprite.visible).toBe(false);
        expect(shadow.visible).toBe(false);
        fake.flush();
        await manager.loadAnimations(['Idle']);
        await Promise.resolve();
        expect(driver.hasIntendedFrame()).toBe(true);
        expect(sprite.visible).toBe(true);
    });

    it('does not reveal a destroyed body when an on-demand atlas lands', async () => {
        const { fake, driver, sprite, manager } = await setup([], { intendedOnly: true });
        fake.deferLoads(true);
        driver.setIdle('down');
        sprite.destroy();
        fake.flush();
        await manager.loadAnimations(['Idle']);
        expect(driver.hasIntendedFrame()).toBe(false);
        expect(sprite.visible).toBe(false);
        expect(sprite.play).not.toHaveBeenCalled();
    });
});


it('keeps accessories hidden when the intended body loses drawable frames', async () => {
    const { fake, driver, sprite } = await setup(undefined, { intendedOnly: true });
    const image = {
        visible: false, depth: 0, cameraFilter: 0,
        setVisible(visible: boolean) { this.visible = visible; return this; },
        setName() { return this; }, setOrigin() { return this; },
        setPosition() { return this; }, setScale() { return this; },
        setFlip() { return this; }, setRotation() { return this; },
        setDepth() { return this; }, setAlpha() { return this; },
        setScrollFactor() { return this; }, destroy() {},
    };
    Object.assign(fake.scene.add, { image: () => image });
    Object.assign(fake.scene.textures, { createCanvas: () => ({
        add() {}, refresh() {}, getContext: () => ({ fillStyle: '', fillRect() {} }),
    }) });
    Object.assign(sprite, { active: true });
    fake.seedJson('Walk_Offsets_0025_0000', walkOffsets);
    driver.setAccessories(['straw-hat']);
    expect(image.visible).toBe(false);
    driver.playWalk('down');
    fake.fireSceneEvent('postupdate');
    expect(driver.accessoryImages()).toHaveLength(1);
    expect(image.visible).toBe(true);
    sprite.frame.destroy();
    fake.fireSceneEvent('postupdate');
    expect(image.visible).toBe(false);
});

describe('PMDAnimationDriver.shownAnimation (gaps 5 and 12 of the 2026-11-18 parity audit)', () => {
    it('names the manifest animation the body shows, for a second renderer to play the same', async () => {
        const { driver } = await setup();
        driver.setIdle('down');
        expect(driver.shownAnimation).toBe('Idle');
        driver.playWalk('right');
        expect(driver.shownAnimation).toBe('Walk');
        driver.playNamed('Attack', 'up');
        expect(driver.shownAnimation).toBe('Attack');
    });

    it('is null once the body is gone', async () => {
        const { driver, sprite, shadow } = await setup();
        driver.setIdle('down');
        sprite.destroy();
        shadow.destroy();
        expect(driver.shownAnimation).toBeNull();
    });
});

/**
 * A walk sheet is one cycle drawn in eight rows, so a turn changes the row
 * and nothing else. Starting the new row at pose 0 put a walker back on its
 * first pose at every corner (owner report 2026-11-30).
 */
describe('PMDAnimationDriver.playWalk across a turn', () => {
    /** Walking down, part-way through pose `index`. */
    async function walking(index: number) {
        const ctx = await setup();
        ctx.driver.playWalk('down');
        for (const target of [ctx.sprite, ctx.shadow]) {
            const anim = ctx.fake.scene.anims.get(target.anims.currentAnim!.key)!;
            Object.assign(target.anims, { currentFrame: anim.frames[index], accumulator: 70, nextTick: 133, isPlaying: true });
        }
        return ctx;
    }
    const lastPlay = (target: GameObjects.Sprite) => vi.mocked(target.play).mock.calls.at(-1)![0] as Types.Animations.PlayAnimationConfig;

    it('carries the pose and the time left on it into the new direction, body and shadow', async () => {
        const { driver, sprite, shadow } = await walking(2);
        driver.playWalk('right');
        for (const target of [sprite, shadow]) {
            expect(lastPlay(target)).toMatchObject({ repeat: -1, startFrame: 2 });
            expect(target.anims.currentAnim!.key).toContain('_right');
            expect(target.anims.accumulator).toBe(70);
            expect(target.anims.nextTick).toBe(133);
        }
    });

    it('does not restart a walk that keeps its direction', async () => {
        const { driver, sprite } = await walking(2);
        const plays = vi.mocked(sprite.play).mock.calls.length;
        driver.playWalk('down');
        expect(vi.mocked(sprite.play).mock.calls.length).toBe(plays);
    });

    it('starts from the first pose out of an idle, and out of any other animation', async () => {
        const { driver, sprite } = await walking(2);
        driver.setIdle('down');
        driver.playWalk('right');
        expect(lastPlay(sprite).startFrame).toBeUndefined();
        Object.assign(sprite.anims, { currentFrame: null });
        driver.playNamed('Attack', 'right');
        driver.playWalk('up');
        expect(lastPlay(sprite).startFrame).toBeUndefined();
    });
});

describe('PMDAnimationDriver.holdFrame (the little dance, doc 71 §15 item 9)', () => {
    /** The stock fake has no `pause`; Phaser's own stops the clock and sets the frame. */
    async function holding(initial?: string[]) {
        const ctx = await setup(initial);
        for (const target of [ctx.sprite, ctx.shadow]) {
            const pause = vi.fn((frame?: Animations.AnimationFrame) => {
                target.anims.isPlaying = false;
                if (frame) Object.assign(target.anims, { currentFrame: frame });
                return target;
            });
            Object.assign(target.anims, { pause });
        }
        return ctx;
    }
    const pausedAt = (target: GameObjects.Sprite) => vi.mocked(target.anims.pause).mock.calls.at(-1)?.[0];

    it('stands body and shadow still on one frame of the walk, facing the way asked', async () => {
        const { fake, driver, sprite, shadow } = await holding();
        expect(driver.holdFrame('Walk', 'left', 1)).toBe(true);
        for (const target of [sprite, shadow]) {
            const key = target.anims.currentAnim!.key;
            expect(key).toMatch(/_Walk_(shadow_)?left$/);
            expect(pausedAt(target)).toBe(fake.scene.anims.get(key)!.frames[1]);
            expect(target.anims.isPlaying).toBe(false);
        }
        expect(driver.facing).toBe('left');
        expect(driver.shownAnimation).toBe('Walk');
    });

    it('wraps the frame to the cycle, so a four-pose walk asked for pose 5 holds pose 1', async () => {
        const { fake, driver, sprite } = await holding();
        driver.holdFrame('Walk', 'right', 5);
        expect(pausedAt(sprite)).toBe(fake.scene.anims.get(sprite.anims.currentAnim!.key)!.frames[1]);
    });

    it('lets the next rest take the body back off the held frame', async () => {
        const { driver, sprite } = await holding();
        driver.holdFrame('Walk', 'left', 3);
        driver.setIdle('down');
        expect(sprite.anims.currentAnim!.key).toContain('_Idle_down');
    });

    it('holds the frame against the walker idling when asked to hold it as an emote, until a walk', async () => {
        const { driver, sprite } = await holding();
        expect(driver.emoteHolding).toBe(false);
        expect(driver.holdFrame('Walk', 'left', 1, 260)).toBe(true);
        expect(driver.emoteHolding).toBe(true);
        driver.setIdle('down');
        expect(sprite.anims.currentAnim!.key, 'the walker standing still').toMatch(/_Walk_left$/);
        expect(sprite.anims.isPlaying).toBe(false);

        driver.playWalk('up');
        expect(driver.emoteHolding).toBe(false);
        driver.setIdle('up');
        expect(sprite.anims.currentAnim!.key).toContain('_Idle_up');
    });

    it('lets a held frame go once its hold and the backstop are past', async () => {
        const { driver, sprite } = await holding();
        const now = vi.spyOn(Date, 'now').mockReturnValue(1_000);
        driver.holdFrame('Walk', 'left', 1, 260);
        now.mockReturnValue(1_000 + 260 + BALANCE.emoteHoldBackstopMs);
        expect(driver.emoteHolding).toBe(false);
        driver.setIdle('down');
        expect(sprite.anims.currentAnim!.key).toContain('_Idle_down');
    });

    it('holds nothing of a walk that is not loaded: false, the body as it was, and the walk asked for', async () => {
        const { driver, sprite, manager } = await holding(['Idle']);
        driver.setIdle('down');
        const load = vi.spyOn(manager, 'loadAnimations');
        expect(driver.holdFrame('Walk', 'left', 1)).toBe(false);
        expect(sprite.anims.currentAnim!.key).toContain('_Idle_down');
        expect(sprite.anims.pause).not.toHaveBeenCalled();
        expect(load).toHaveBeenCalledWith(['Walk']);
    });
});

describe('PMDAnimationDriver, a sheet short of a direction', () => {
    /** The stock fake has no `pause`; Phaser's own stops the clock and sets the frame. */
    async function partial(directions: Partial<Record<keyof typeof ATLAS, Direction8[]>>) {
        const ctx = await setup(['Idle', 'Walk', 'Attack'], { directions });
        for (const target of [ctx.sprite, ctx.shadow]) {
            const pause = vi.fn((frame?: Animations.AnimationFrame) => {
                target.anims.isPlaying = false;
                if (frame) {
                    animationState.prototype.setCurrentFrame.call(
                        { parent: target } as unknown as Animations.AnimationState, frame,
                    );
                }
                return target;
            });
            Object.assign(target.anims, { pause });
        }
        return ctx;
    }
    const ALL: Direction8[] = ['down', 'down-right', 'right', 'up-right', 'up', 'up-left', 'left', 'down-left'];
    const NO_SIDES: Direction8[] = ['down', 'down-right', 'up-right', 'up', 'up-left', 'down-left'];

    it("rests on Farigiraf's own side rows, which its manifest leaves out (owner 2026-12-24)", async () => {
        const { driver, sprite, shadow } = await setup(undefined, { listed: { Idle: NO_SIDES } });
        for (const [row, direction] of ALL.entries()) {
            driver.setIdle(direction);
            const frame = `${String(row).padStart(3, '0')}_000.png`;
            expect(sprite.frame.name).toBe(`Idle-Anim_${frame}`);
            expect(shadow.frame.name).toBe(`Idle-Shadow_${frame}`);
        }
        expect(driver.getAvailableDirections('Idle')).toEqual(ALL);
    });

    it("lies down on a Sleep whose manifest lists no direction at all (Galarian Weezing)", async () => {
        const { driver, sprite, manager } = await setup(undefined, { directions: { Sleep: ['down'] }, listed: { Sleep: [] } });
        await manager.loadAnimations(['Sleep']);
        driver.setAsleep(true);
        expect(sprite.frame.name).toBe('Sleep-Anim_000_000.png');
    });

    it('rests facing left on a left-facing frame, never turned to the camera or the wall', async () => {
        const { driver, sprite, shadow } = await partial({ Idle: NO_SIDES });
        driver.setIdle('left');
        expect(sprite.frame.name).toBe('Idle-Anim_007_000.png');
        expect(shadow.frame.name).toBe('Idle-Shadow_007_000.png');
        expect(driver.facing, 'the facing is kept for the next walk or turn').toBe('left');
        driver.setIdle('right');
        expect(sprite.frame.name).toBe('Idle-Anim_001_000.png');
        expect(driver.facing).toBe('right');
    });

    it('draws a species with complete sheets exactly as before', async () => {
        const { driver, sprite } = await partial({});
        for (const [row, direction] of ALL.entries()) {
            driver.setIdle(direction);
            expect(sprite.frame.name).toBe(`Idle-Anim_${String(row).padStart(3, '0')}_000.png`);
            expect(driver.facing).toBe(direction);
        }
        driver.playAttack('left');
        expect(sprite.frame.name).toBe('Attack-Anim_006_000.png');
    });

    it('stands on Walk\'s first frame facing the way asked when no row of the rest is within 45°', async () => {
        const { driver, sprite, shadow } = await partial({ Idle: ['down', 'up'] });
        driver.setIdle('left');
        expect(sprite.anims.currentAnim!.key).toMatch(/_Walk_left$/);
        expect(sprite.frame.name).toBe('Walk-Anim_006_000.png');
        expect(shadow.frame.name).toBe('Walk-Shadow_006_000.png');
        expect(sprite.anims.isPlaying, 'a still, not a walk').toBe(false);
        expect(driver.facing).toBe('left');
        driver.setIdle('down');
        expect(sprite.frame.name).toBe('Idle-Anim_000_000.png');
    });

    it('swings on the nearest row, and ends a Walk still standing in for a swing as the swing would', async () => {
        const near = await partial({ Attack: ALL.filter(d => d !== 'right') });
        near.driver.playAttack('right');
        expect(near.sprite.frame.name).toBe('Attack-Anim_001_000.png');

        const far = await partial({ Attack: ['up', 'down'] });
        const fired = vi.fn();
        const delays: number[] = [];
        const clock = far.fake.scene.time as unknown as { delayedCall: (ms: number, cb: () => void) => unknown };
        const inline = clock.delayedCall;
        vi.spyOn(clock, 'delayedCall').mockImplementation((ms, cb) => {
            delays.push(ms);
            return inline(ms, cb);
        });
        far.sprite.on('animationcomplete', fired);
        far.driver.playAttack('left');
        expect(far.sprite.frame.name).toBe('Walk-Anim_006_000.png');
        expect(far.driver.facing).toBe('left');
        const ticks = ATLAS.Attack.durations.reduce((sum, t) => sum + t, 0);
        expect(delays).toEqual([ticks * (1000 / 60)]);
        expect(fired, 'the swing lock waits on it').toHaveBeenCalledTimes(1);
    });

    it('keeps a one-row sheet direction-less: the sleep pose lies down whichever way the body faces', async () => {
        const { driver, sprite, manager } = await partial({ Sleep: ['down'] });
        await manager.loadAnimations(['Sleep']);
        driver.setAsleep(true);
        driver.setIdle('left');
        expect(sprite.anims.currentAnim!.key).toMatch(/_Sleep_down$/);
        expect(driver.facing).toBe('left');
    });
});

describe('PMDAnimationDriver shadow tone (team shadows, owner 2026-12-19)', () => {
    const FILL = 1;
    const MULTIPLY = 0;

    it('fills a team shadow yellow on its first play and leaves the body untinted', async () => {
        const { driver, sprite, shadow, tints } = await setup();
        const setMode = vi.spyOn(shadow, 'setTintMode');
        driver.setShadowTone('team');
        // Still hidden until a play gives it a frame.
        expect(shadow.visible).toBe(false);
        driver.setIdle('down');
        expect(shadow.visible).toBe(true);
        expect(shadow.tintTopLeft).toBe(ENTITY_SHADOW_TINT.team);
        expect(shadow.tintMode).toBe(FILL);
        expect(setMode).toHaveBeenCalledWith(FILL);
        expect(tints[1]).not.toHaveBeenCalled();
        expect(sprite.tintMode).toBe(MULTIPLY);
        // Every later play keeps it: a walk and an attack repaint the same fill.
        driver.playWalk('left');
        driver.playAttack('up');
        expect(shadow.tintTopLeft).toBe(ENTITY_SHADOW_TINT.team);
        expect(shadow.tintMode).toBe(FILL);
    });

    it('repaints a shadow already on screen at once, and back to the black multiply', async () => {
        const { driver, shadow } = await setup();
        driver.setIdle('down');
        expect(shadow.tintTopLeft).toBe(0x000000);
        driver.setShadowTone('team');
        expect(shadow.tintTopLeft).toBe(ENTITY_SHADOW_TINT.team);
        expect(shadow.tintMode).toBe(FILL);
        driver.setShadowTone('plain');
        expect(shadow.tintTopLeft).toBe(0x000000);
        expect(shadow.tintMode).toBe(MULTIPLY);
    });

    it('draws a plain shadow exactly as before: black, and its tint mode never touched', async () => {
        const { driver, shadow } = await setup();
        const setMode = vi.spyOn(shadow, 'setTintMode');
        driver.setShadowTone('plain');
        driver.setIdle('down');
        driver.playWalk('right');
        expect(shadow.tintTopLeft).toBe(ENTITY_SHADOW_TINT.plain);
        expect(setMode).not.toHaveBeenCalled();
    });

    it('keeps the tone for the shadow a later initSprites builds', async () => {
        const { driver, sprite, shadow } = await setup();
        driver.setShadowTone('team');
        const replacement = driver.initSprites(50, 60);
        sprite.destroy(); shadow.destroy();
        driver.setIdle('down');
        expect(replacement.shadow.tintTopLeft).toBe(ENTITY_SHADOW_TINT.team);
        expect(replacement.shadow.tintMode).toBe(FILL);
    });

    it('fills the whole mask, since a multiply would leave its size rings black, red and green', () => {
        // The sheet's rings (blue, red, green, a white center pixel; measured on
        // sprites/0025/0000/Walk-Shadow.png, 2026-12-20) under a yellow MULTIPLY:
        const multiply = (mask: number, tint: number) =>
            [16, 8, 0].reduce((out, shift) =>
                out | ((((mask >> shift) & 0xff) * ((tint >> shift) & 0xff) / 255) << shift), 0);
        const rings = [0x0000ff, 0xff0000, 0x00ff00, 0xffffff];
        expect(new Set(rings.map(ring => multiply(ring, ENTITY_SHADOW_TINT.team))).size).toBeGreaterThan(1);
        // ...while black multiplies every ring to the one black (the plain shadow).
        expect(new Set(rings.map(ring => multiply(ring, ENTITY_SHADOW_TINT.plain)))).toEqual(new Set([0]));
    });
});
