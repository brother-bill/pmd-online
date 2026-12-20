import { vi } from 'vitest';
// Angular bundles dungeon specs into shared chunks; keep Phaser stubbed
// whichever of those entry points a worker evaluates first.
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);
import type { Scene } from 'phaser';
import {
    ITEM_THROW_IMPACT_KEY,
    ITEM_THROW_LAUNCH_MS,
    animateItemThrow,
    itemThrowArcs,
    itemThrowFlightMs,
    itemThrowImpactKey,
    whirlThrower,
} from './item-throw-animation';
import { tileToWorld } from '../../../shared/config/dungeon-grid/dungeon.config';
import { BALANCE } from '../../../shared/config/balance.config';
import { AppEvents, EventBus } from '../../../shared/events';
import { floorItemArt } from './dungeon-item-manager/floor-item-art';
import { EFFECT_DEPTH_OVER, EFFECT_DEPTH_UNDER } from './particle/effect-depth';
import { THROW_SFX, throwSfxFor } from '../../../shared/config/throw-sfx.config';
import { BATTLE_SFX_KEYS } from '../../../shared/config/battle-sfx-keys';

function setup(textureExists = true) {
    const sprite = {
        x: 0, y: 0, depth: 0,
        setDepth: vi.fn(function (this: { depth: number }, depth: number) { this.depth = depth; return this; }),
        setScale: vi.fn().mockReturnThis(),
        setVisible: vi.fn().mockReturnThis(), destroy: vi.fn(),
    };
    let tween!: {
        duration: number;
        onUpdate(t: { progress: number }): void;
        onComplete(): void;
        onStop(): void;
    };
    let shutdown!: () => void;
    const timers: { delay: number; callback(): void; remove: ReturnType<typeof vi.fn> }[] = [];
    const scene = {
        textures: { exists: () => textureExists },
        add: { image: vi.fn(() => sprite), circle: vi.fn(() => sprite) },
        tweens: { add: vi.fn(config => { tween = config; }) },
        events: { once: vi.fn((_event, callback) => { shutdown = callback; }), off: vi.fn() },
        time: { delayedCall: (delay: number, callback: () => void) => {
            const timer = { delay, callback, remove: vi.fn() };
            timers.push(timer);
            return timer;
        } },
    };
    return { scene, sprite, timers, tween: () => tween, shutdown: () => shutdown() };
}
const data = { itemKey: 'gravelerock', from: { x: 1, y: 1 }, to: { x: 6, y: 1 }, pierce: false };

describe('throw animation without a target', () => {
    it('finishes the flourish before launching, arcs, and resolves only on landing', async () => {
        const fake = setup();
        const face = vi.fn();
        let finished = false;
        const animation = animateItemThrow(fake.scene as unknown as Scene, data, { direction: 'right', face })
            .then(() => { finished = true; });
        expect(fake.scene.tweens.add).not.toHaveBeenCalled();
        for (const timer of fake.timers) timer.callback();
        expect(face.mock.calls.map(call => call[0])).toEqual(['left', 'up', 'right', 'down', 'right']);
        expect(fake.timers.at(-1)!.delay).toBe(4 * BALANCE.throwWhirlStepMs);
        fake.tween().onUpdate({ progress: 0.5 });
        expect(fake.sprite.y).toBeLessThan(tileToWorld(1));
        await Promise.resolve();
        expect(finished).toBe(false);
        fake.tween().onUpdate({ progress: 1 });
        expect(fake.sprite.y).toBe(tileToWorld(1));
        fake.tween().onComplete();
        await animation;
        expect(fake.sprite.destroy).toHaveBeenCalledOnce();
    });

    it('uses a visible projectile when the item texture is unavailable', async () => {
        const fake = setup(false);
        const animation = animateItemThrow(fake.scene as unknown as Scene, data);
        expect(fake.scene.add.circle).toHaveBeenCalled();
        expect(fake.sprite.setVisible).toHaveBeenCalledWith(true);
        fake.tween().onComplete();
        await animation;
    });

    it('flies a furniture piece as the floor draws it once its art is loaded', async () => {
        const fake = setup();
        const artKey = floorItemArt('crate')!.key;
        Object.assign(fake.scene.textures, {
            get: () => ({ source: [{ width: 24, height: 24 }], has: () => false, add: vi.fn() }),
        });
        const animation = animateItemThrow(fake.scene as unknown as Scene, { ...data, itemKey: 'crate' });
        expect(fake.scene.add.image).toHaveBeenCalledWith(tileToWorld(1), tileToWorld(1), artKey, undefined);
        expect(fake.sprite.setScale).toHaveBeenCalledWith(BALANCE.throwSpriteScale * (BALANCE.floorItemArtPx / 24));
        fake.tween().onComplete();
        await animation;
    });

    it('still lobs a rock when it lands at the thrower’s feet', async () => {
        const fake = setup();
        const animation = animateItemThrow(fake.scene as unknown as Scene, { ...data, to: data.from });
        fake.tween().onUpdate({ progress: 0.5 });
        expect(fake.sprite.y).toBeLessThan(tileToWorld(data.from.y));
        fake.tween().onComplete();
        await animation;
    });

    it('settles and cancels pending flourish timers when the scene shuts down', async () => {
        const fake = setup();
        const animation = animateItemThrow(fake.scene as unknown as Scene, data, { direction: 'right', face: vi.fn() });
        fake.shutdown();
        await animation;
        expect(fake.timers.every(timer => timer.remove.mock.calls.length === 1)).toBe(true);
        expect(fake.sprite.destroy).toHaveBeenCalledOnce();
    });
});

/** Step the fake tween to `t`, moving the sprite's x as the real one would. */
function fly(fake: ReturnType<typeof setup>, from: { x: number }, to: { x: number }, t: number): void {
    fake.sprite.x = tileToWorld(from.x) + (tileToWorld(to.x) - tileToWorld(from.x)) * t;
    fake.tween().onUpdate({ progress: t });
}

describe('throw animation: the particle depth convention', () => {
    it('leaves from behind the thrower and lands over the bodies', async () => {
        const fake = setup();
        const animation = animateItemThrow(fake.scene as unknown as Scene, data);
        expect(fake.sprite.depth).toBe(EFFECT_DEPTH_UNDER);
        fly(fake, data.from, data.to, 0.05);
        expect(fake.sprite.depth).toBe(EFFECT_DEPTH_UNDER);
        fly(fake, data.from, data.to, 0.3);
        expect(fake.sprite.depth).toBe(EFFECT_DEPTH_OVER);
        fake.tween().onComplete();
        await animation;
    });

    it('a lob at the thrower’s own feet still comes down over them', async () => {
        const fake = setup();
        const animation = animateItemThrow(fake.scene as unknown as Scene, { ...data, to: data.from });
        fly(fake, data.from, data.from, 0.4);
        expect(fake.sprite.depth).toBe(EFFECT_DEPTH_UNDER);
        fly(fake, data.from, data.from, 0.5);
        expect(fake.sprite.depth).toBe(EFFECT_DEPTH_OVER);
        fake.tween().onComplete();
        await animation;
    });
});

describe('throw animation: impact bursts', () => {
    afterEach(() => EventBus.removeAllListeners(AppEvents.PLAY_PARTICLE));

    it('a damaging item bursts on the body it lands on, at the landing', async () => {
        const fake = setup();
        const particles = vi.fn();
        EventBus.on(AppEvents.PLAY_PARTICLE, particles);
        const animation = animateItemThrow(fake.scene as unknown as Scene, { ...data, hits: [data.to] });
        fly(fake, data.from, data.to, 0.9);
        expect(particles).not.toHaveBeenCalled();
        fake.tween().onComplete();
        await animation;
        expect(particles).toHaveBeenCalledExactlyOnceWith({
            key: ITEM_THROW_IMPACT_KEY,
            mode: 'once',
            worldX: tileToWorld(data.to.x),
            worldY: tileToWorld(data.to.y),
        });
    });

    it('a piercing throw bursts on each body as it passes, in flight order', async () => {
        const fake = setup();
        const at: { x: number }[] = [];
        EventBus.on(AppEvents.PLAY_PARTICLE, event => at.push({ x: event.worldX! }));
        const thorn = { itemKey: 'iron_thorn', from: { x: 1, y: 1 }, to: { x: 9, y: 1 }, pierce: true };
        const hits = [{ x: 7, y: 1 }, { x: 3, y: 1 }];
        const animation = animateItemThrow(fake.scene as unknown as Scene, { ...thorn, hits });
        fly(fake, thorn.from, thorn.to, 0.3); // past x=3 (2/8 of the way)
        expect(at).toEqual([{ x: tileToWorld(3) }]);
        fly(fake, thorn.from, thorn.to, 0.8); // past x=7 (6/8)
        expect(at).toEqual([{ x: tileToWorld(3) }, { x: tileToWorld(7) }]);
        fake.tween().onComplete();
        await animation;
        expect(at).toHaveLength(2);
    });

    it('an item that deals no damage plays no burst (its effect is its own feedback)', async () => {
        const fake = setup();
        const particles = vi.fn();
        EventBus.on(AppEvents.PLAY_PARTICLE, particles);
        expect(itemThrowImpactKey('sleep_seed')).toBeUndefined();
        const animation = animateItemThrow(fake.scene as unknown as Scene, { ...data, itemKey: 'sleep_seed', hits: [data.to] });
        fake.tween().onComplete();
        await animation;
        expect(particles).not.toHaveBeenCalled();
    });

    it('a flight cut short by shutdown owes no burst', async () => {
        const fake = setup();
        const particles = vi.fn();
        EventBus.on(AppEvents.PLAY_PARTICLE, particles);
        const animation = animateItemThrow(fake.scene as unknown as Scene, { ...data, hits: [data.to] });
        fake.shutdown();
        await animation;
        fake.tween().onComplete();
        expect(particles).not.toHaveBeenCalled();
    });
});

describe('throw animation: reduced motion', () => {
    afterEach(() => EventBus.removeAllListeners(AppEvents.PLAY_PARTICLE));

    it('no whirl, no arc and no burst, on the very same timeline', async () => {
        const fake = setup();
        const face = vi.fn();
        const particles = vi.fn();
        EventBus.on(AppEvents.PLAY_PARTICLE, particles);
        const animation = animateItemThrow(
            fake.scene as unknown as Scene,
            { ...data, hits: [data.to] },
            { direction: 'right', face },
            { reducedMotion: true },
        );
        // The thrower faces the throw and holds for the launch it would have whirled.
        expect(face.mock.calls.map(call => call[0])).toEqual(['right']);
        expect(fake.timers.map(timer => timer.delay)).toEqual([ITEM_THROW_LAUNCH_MS]);
        for (const timer of fake.timers) timer.callback();
        // Straight, and as long as the full-motion flight: a host stamps both.
        expect(fake.tween().duration).toBe(itemThrowFlightMs(data.from, data.to));
        fake.tween().onUpdate({ progress: 0.5 });
        expect(fake.sprite.y).toBe(tileToWorld(data.from.y));
        fake.tween().onComplete();
        await animation;
        expect(particles).not.toHaveBeenCalled();
    });

    it('the predicted whirl of a host-resolved throw turns once and starts no timers', () => {
        const fake = setup();
        const face = vi.fn();
        whirlThrower(fake.scene as unknown as Scene, { direction: 'up', face }, { reducedMotion: true });
        expect(face.mock.calls.map(call => call[0])).toEqual(['up']);
        expect(fake.timers).toHaveLength(0);
    });

    it('with motion on, the predicted whirl still spins and lands on the facing at launch', () => {
        const fake = setup();
        const face = vi.fn();
        whirlThrower(fake.scene as unknown as Scene, { direction: 'up', face });
        for (const timer of fake.timers) timer.callback();
        expect(face.mock.calls.map(call => call[0])).toEqual(['left', 'up', 'right', 'down', 'up']);
        expect(fake.timers.at(-1)!.delay).toBe(ITEM_THROW_LAUNCH_MS);
    });
});

describe('throw animation: the launch (its sound, owner 2026-12-19)', () => {
    it('calls onLaunch once, as the item leaves the hand after the whirl', async () => {
        const fake = setup();
        const onLaunch = vi.fn();
        const animation = animateItemThrow(fake.scene as unknown as Scene, data, { direction: 'right', face: vi.fn() }, { onLaunch });
        // Whirling: nothing has left the hand yet.
        for (const timer of fake.timers.slice(0, -1)) timer.callback();
        expect(onLaunch).not.toHaveBeenCalled();
        fake.timers.at(-1)!.callback();
        expect(onLaunch).toHaveBeenCalledOnce();
        expect(fake.scene.tweens.add).toHaveBeenCalledOnce();
        fake.tween().onComplete();
        await animation;
        expect(onLaunch).toHaveBeenCalledOnce();
    });

    it('with no thrower it launches at once; under reduced motion after the same hold', async () => {
        const bare = setup();
        const atOnce = vi.fn();
        const flight = animateItemThrow(bare.scene as unknown as Scene, data, undefined, { onLaunch: atOnce });
        expect(atOnce).toHaveBeenCalledOnce();
        bare.tween().onComplete();
        await flight;

        const still = setup();
        const held = vi.fn();
        const reduced = animateItemThrow(still.scene as unknown as Scene, data, { direction: 'right', face: vi.fn() }, { reducedMotion: true, onLaunch: held });
        expect(held).not.toHaveBeenCalled();
        expect(still.timers.map(timer => timer.delay)).toEqual([ITEM_THROW_LAUNCH_MS]);
        still.timers[0].callback();
        expect(held).toHaveBeenCalledOnce();
        still.tween().onComplete();
        await reduced;
    });

    it('a throw cut short by shutdown before its launch makes no sound', async () => {
        const fake = setup();
        const onLaunch = vi.fn();
        const animation = animateItemThrow(fake.scene as unknown as Scene, data, { direction: 'right', face: vi.fn() }, { onLaunch });
        fake.shutdown();
        await animation;
        expect(onLaunch).not.toHaveBeenCalled();
    });

    it('arcs for a lob and anything that does not pierce; straight for a piercing thorn', () => {
        expect(itemThrowArcs({ itemKey: 'gravelerock', pierce: false })).toBe(true);
        expect(itemThrowArcs({ itemKey: 'oran_berry', pierce: false })).toBe(true);
        expect(itemThrowArcs({ itemKey: 'iron_thorn', pierce: true })).toBe(false);
    });

    it('the sound follows the flight: the arc lob, the straight spike, both battle-rip keys the audit asks for', () => {
        expect(throwSfxFor(true)).toBe(THROW_SFX.arc);
        expect(throwSfxFor(false)).toBe(THROW_SFX.straight);
        for (const sound of Object.values(THROW_SFX)) {
            expect(BATTLE_SFX_KEYS).toContain(sound.key);
            expect(sound.volume).toBeGreaterThan(0);
            expect(sound.volume).toBeLessThanOrEqual(1);
        }
    });
});
