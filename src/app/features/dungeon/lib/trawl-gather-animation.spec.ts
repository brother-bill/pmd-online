import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);
import type { Scene } from 'phaser';
import { BALANCE } from '../../../shared/config/balance.config';
import { tileToWorld } from '../../../shared/config/dungeon-grid/dungeon.config';
import { EFFECT_DEPTH_OVER } from './particle/effect-depth';
import { animateTrawlGather } from './trawl-gather-animation';

interface FakeSprite {
    x: number;
    y: number;
    destroy: ReturnType<typeof vi.fn>;
    setDepth: ReturnType<typeof vi.fn>;
}

function setup(textureExists = true) {
    const sprites: FakeSprite[] = [];
    const make = vi.fn((x: number, y: number) => {
        const sprite = { x, y, destroy: vi.fn(), setDepth: vi.fn().mockReturnThis(), setScale: vi.fn().mockReturnThis() };
        sprites.push(sprite);
        return sprite;
    });
    let tween: { targets: unknown; x: number; y: number; duration: number; onComplete(): void } | undefined;
    let shutdown: (() => void) | undefined;
    const scene = {
        textures: { exists: () => textureExists },
        add: { image: make, circle: vi.fn(make) },
        tweens: { add: vi.fn(config => { tween = config; }) },
        events: { once: vi.fn((_event, callback) => { shutdown = callback; }), off: vi.fn() },
    };
    return { scene: scene as unknown as Scene, fakes: scene, sprites, tween: () => tween, shutdown: () => shutdown?.() };
}

const ITEMS = [
    { x: 1, y: 1, itemKey: 'oran_berry', count: 1 },
    { x: 30, y: 12, itemKey: 'gravelerock', count: 4 },
];
const LEADER = { x: 5, y: 5 };

describe('animateTrawlGather (doc 95 §4.3)', () => {
    it('flies every item from its tile to the leader together, then clears up', async () => {
        const f = setup();
        let landed = false;
        const flight = animateTrawlGather(f.scene, ITEMS, LEADER).then(() => { landed = true; });

        expect(f.sprites.map(({ x, y }) => ({ x, y }))).toEqual(ITEMS.map(({ x, y }) => ({ x: tileToWorld(x), y: tileToWorld(y) })));
        expect(f.sprites[0].setDepth).toHaveBeenCalledWith(EFFECT_DEPTH_OVER);
        expect(f.tween()).toMatchObject({
            targets: f.sprites, x: tileToWorld(LEADER.x), y: tileToWorld(LEADER.y), duration: BALANCE.trawlGatherMs,
        });
        await Promise.resolve();
        expect(landed).toBe(false);

        f.tween()!.onComplete();
        await flight;
        for (const sprite of f.sprites) expect(sprite.destroy).toHaveBeenCalledOnce();
    });

    it('flies nothing under reduced motion', async () => {
        const f = setup();
        await animateTrawlGather(f.scene, ITEMS, LEADER, { reducedMotion: true });
        expect(f.sprites).toEqual([]);
        expect(f.fakes.tweens.add).not.toHaveBeenCalled();
    });

    it('flies a stand-in for an item whose picture never loaded', async () => {
        const f = setup(false);
        const flight = animateTrawlGather(f.scene, ITEMS, LEADER);
        expect(f.fakes.add.circle).toHaveBeenCalledTimes(2);
        f.tween()!.onComplete();
        await flight;
    });

    it('settles once, and leaves no sprite, when the scene shuts down mid-flight', async () => {
        const f = setup();
        const flight = animateTrawlGather(f.scene, ITEMS, LEADER);
        f.shutdown();
        f.tween()!.onComplete();
        await flight;
        for (const sprite of f.sprites) expect(sprite.destroy).toHaveBeenCalledOnce();
    });
});
