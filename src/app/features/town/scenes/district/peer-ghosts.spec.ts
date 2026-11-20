import { describe, expect, it, vi } from 'vitest';
import { fakePhaserScene, makeSpriteManifest } from '../../../../../testing/phaser-scene.fake';
import { PokemonSpriteManager } from '../../../../shared/lib/pokemon-sprite/pokemon-sprite-manager';
import type { PokemonLoaderService } from '../../../../shared/lib/pokemon-sprite/pokemon-loader.service';
import type { PeerPresence } from '../../../multiplayer/services/party-session.service';
import { PeerGhostLayer, drawnGhostBox, ghostAtPoint } from './peer-ghosts';
import type { GhostSprite, PeerGhostOptions } from './peer-ghosts';

const peer: PeerPresence = {
    peerId: 'peer', name: 'Friend', species: 'Pikachu', badge: '',
    floor: 0, hp: 10, maxHp: 10, x: 10, y: 20, lastSeen: 0,
};

async function setup(policy?: PeerGhostOptions['readinessPolicy']) {
    const fake = fakePhaserScene(makeSpriteManifest(['Idle', 'Walk']));
    const manager = new PokemonSpriteManager(fake.scene, '0025', { animations: ['Idle', 'Walk'] });
    await manager.loadStandalone();
    let complete!: (manager: PokemonSpriteManager) => void;
    const pending = new Promise<PokemonSpriteManager>(resolve => { complete = resolve; });
    const loadPokemon = vi.fn(() => pending);
    const onSpawn = vi.fn();
    const opts: PeerGhostOptions = {
        labelDy: 20, readinessPolicy: policy, isActive: () => true,
        addLabel: () => ({ setPosition() {}, setText() {}, setColor() {}, destroy() {} }),
        sort() {}, onSpawn,
    };
    const layer = new PeerGhostLayer(fake.scene, { loadPokemon } as unknown as PokemonLoaderService, opts);
    return { fake, manager, layer, onSpawn, complete, pending, opts, loadPokemon };
}

describe('peer ghost readiness and pending lifetime', () => {
    it.each([undefined, 'intended-only'] as const)('forwards policy %s without assuming playback assigned a frame', async policy => {
        const f = await setup(policy);
        f.layer.render([peer]);
        f.complete(f.manager);
        await f.pending;
        expect(f.layer.size).toBe(1);
        const [, sprite, driver] = f.onSpawn.mock.calls[0];
        expect(driver.hasIntendedFrame()).toBe(false); // stock fake records play, no frame assignment
        expect(sprite.visible).toBe(policy === undefined);
        f.layer.reset();
    });

    it.each(['leave', 'reset', 'close'] as const)('retires a pending spawn on %s', async action => {
        const f = await setup('intended-only');
        const destroy = vi.spyOn(f.manager, 'destroy');
        f.layer.render([peer]);
        if (action === 'leave') f.layer.render([]);
        if (action === 'reset') f.layer.reset();
        if (action === 'close') f.opts.isActive = () => false;
        f.complete(f.manager);
        await f.pending;
        expect(destroy).toHaveBeenCalledOnce();
        expect(f.layer.size).toBe(0);
        expect(f.onSpawn).not.toHaveBeenCalled();
        expect(f.fake.sprites).toHaveLength(0);
    });
});


it('drops a previous visit load even after the same peer re-enters the room', async () => {
    const f = await setup('intended-only');
    f.layer.render([peer]);
    f.layer.reset();
    let finishNext!: (manager: PokemonSpriteManager) => void;
    const next = new Promise<PokemonSpriteManager>(resolve => { finishNext = resolve; });
    f.loadPokemon.mockReturnValue(next);
    f.layer.render([peer]);
    const destroy = vi.spyOn(f.manager, 'destroy');
    f.complete(f.manager);
    await f.pending;
    expect(destroy).toHaveBeenCalledOnce();
    expect(f.onSpawn).not.toHaveBeenCalled();
    expect(f.layer.size).toBe(0);
    const manager = new PokemonSpriteManager(f.fake.scene, '0025', { animations: ['Idle'] });
    await manager.loadStandalone();
    finishNext(manager);
    await next;
    expect(f.layer.size).toBe(1);
    f.layer.reset();
});

describe('a peer whose sheet does not arrive', () => {
    // `render` runs every presence tick. A retry there was a fresh CDN
    // request per tick while the sheet kept failing, and the Stadium's
    // loader never went idle (stadium-sprite-loading e2e, case 2).
    it('is not asked for again on the next ticks', async () => {
        const f = await setup('intended-only');
        f.loadPokemon.mockResolvedValue(undefined as never);
        for (let tick = 0; tick < 5; tick++) {
            f.layer.render([peer]);
            await Promise.resolve();
        }
        expect(f.loadPokemon).toHaveBeenCalledOnce();
        expect(f.layer.size).toBe(0);
    });

    it('is asked for again as a new identity, after leaving, and after a reset', async () => {
        const f = await setup('intended-only');
        f.loadPokemon.mockResolvedValue(undefined as never);
        const settle = async (peers: PeerPresence[]) => { f.layer.render(peers); await Promise.resolve(); };
        await settle([peer]);
        await settle([{ ...peer, species: 'Raichu' }]);
        expect(f.loadPokemon).toHaveBeenCalledTimes(2);
        await settle([]);
        await settle([peer]);
        expect(f.loadPokemon).toHaveBeenCalledTimes(3);
        f.layer.reset();
        await settle([peer]);
        expect(f.loadPokemon).toHaveBeenCalledTimes(4);
    });

    it('is not marked failed when the load arrives after the room stopped wanting it', async () => {
        const f = await setup('intended-only');
        f.opts.isActive = () => false;
        f.layer.render([peer]);
        f.complete(f.manager);
        await f.pending;
        await Promise.resolve();
        f.opts.isActive = () => true;
        f.loadPokemon.mockReturnValue(Promise.resolve(f.manager));
        f.layer.render([peer]);
        expect(f.loadPokemon).toHaveBeenCalledTimes(2);
        f.layer.reset();
    });
});

describe('what a click on a ghost hits (the player card, parent #4541)', () => {
    const body = (x: number, y: number, depth = 1, extra: Partial<{ visible: boolean; active: boolean }> = {}) => ({
        x, y, depth, visible: true, active: true, ...extra,
        getBounds: () => ({ x: x - 10, y: y - 20, width: 20, height: 24 }),
    });

    it('hits a drawn body on its box, the front one where two overlap', () => {
        expect(ghostAtPoint({ x: 100, y: 90 }, [['a', body(100, 100)]])).toBe('a');
        expect(ghostAtPoint({ x: 111, y: 90 }, [['a', body(100, 100)]])).toBeNull();
        expect(ghostAtPoint({ x: 104, y: 95 }, [['back', body(100, 100, 1)], ['front', body(106, 100, 2)]])).toBe('front');
        expect(ghostAtPoint({ x: 104, y: 95 }, [['front', body(106, 100, 2)], ['back', body(100, 100, 1)]])).toBe('front');
    });

    it('never hits a hidden, inactive or boxless body', () => {
        expect(ghostAtPoint({ x: 100, y: 90 }, [['a', body(100, 100, 1, { visible: false })]])).toBeNull();
        expect(ghostAtPoint({ x: 100, y: 90 }, [['a', body(100, 100, 1, { active: false })]])).toBeNull();
        expect(drawnGhostBox({ visible: true })).toBeNull();
        expect(drawnGhostBox(body(100, 100))).toEqual({ left: 90, top: 80, right: 110, bottom: 104 });
    });

    it('the layer answers for the bodies it drew, and forgets one that left', async () => {
        const f = await setup();
        f.layer.render([peer]);
        f.complete(f.manager);
        await f.pending;
        const [, sprite] = f.onSpawn.mock.calls[0] as [string, GhostSprite];
        sprite.getBounds = () => ({ x: 0, y: 0, width: 20, height: 30 });
        expect(f.layer.bodyAt({ x: 10, y: 10 })).toBe('peer');
        expect(f.layer.boxOf('peer')).toEqual({ left: 0, top: 0, right: 20, bottom: 30 });
        expect(f.layer.standing()).toEqual([{ peerId: 'peer', x: 10, y: 20 }]);
        f.layer.render([]);
        expect(f.layer.bodyAt({ x: 10, y: 10 })).toBeNull();
        expect(f.layer.boxOf('peer')).toBeNull();
        expect(f.layer.standing()).toEqual([]);
        f.layer.reset();
    });
});
