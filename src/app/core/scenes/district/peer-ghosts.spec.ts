import { describe, expect, it, vi } from 'vitest';
import { fakePhaserScene, makeSpriteManifest } from '../../../../testing/phaser-scene.fake';
import { PokemonSpriteManager } from '../../../shared/lib/dungeon/dungeon-player/pokemon-sprite-manager';
import type { PokemonLoaderService } from '../../../shared/lib/dungeon/dungeon-player/pokemon-loader.service';
import type { PeerPresence } from '../../services/party/party-session.service';
import { PeerGhostLayer } from './peer-ghosts';
import type { PeerGhostOptions } from './peer-ghosts';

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
