import { describe, expect, it, vi } from 'vitest';
import { fakePhaserScene, makeSpriteManifest } from '../../../../../testing/phaser-scene.fake';
import { withDestroyEvents } from '../../../../../testing/sprite-destroy-events.fake';
import { PokemonSpriteManager } from '../../../../shared/lib/pokemon-sprite/pokemon-sprite-manager';
import type { PeerPresence } from '../../../multiplayer/services/party-session.service';
import { HubWorldScene } from './hub-world.scene';

/**
 * A teammate's body in the square is dressed on the frame it first exists.
 *
 * The square builds its ghosts itself (`spawnHubGhost`, not the district
 * layer), and it used to leave the hat to the next presence tick's
 * `reconcileHubGhosts`. So for one frame a party member back from a dungeon
 * stood in the square bare-headed, and `boss-scene-party`'s "each sees the
 * other dressed" read that frame on the deploy runner (run 46713486014).
 */

const peer: PeerPresence = {
    peerId: 'peer', name: 'Friend', species: 'Pikachu', badge: '',
    floor: 0, hp: 10, maxHp: 10, x: 10, y: 20, lastSeen: 0,
    accessories: 'straw-hat',
};

interface SpawnDouble {
    spawnHubGhost(peer: PeerPresence): Promise<void>;
    debugGhosts(): { peerId: string; accessories: string[] }[];
    peerGhostAt(at: { x: number; y: number }): string | null;
    /** The text a ghost's nameplate is written on. */
    nameText: { destroy: ReturnType<typeof vi.fn> };
    hubGhosts: Map<string, { sprite: { destroy(): void; getBounds?(): unknown }; label: { destroy(): void } }>;
}

async function square(wanted: PeerPresence) {
    const fake = fakePhaserScene(makeSpriteManifest(['Idle', 'Walk']));
    withDestroyEvents(fake.scene);
    const manager = new PokemonSpriteManager(fake.scene, '0025', { animations: ['Idle', 'Walk'] });
    await manager.loadStandalone();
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
    const label = {
        text: '',
        setOrigin() { return this; }, setDepth() { return this; },
        setPosition() { return this; }, setText() { return this; },
        setColor() { return this; }, destroy: vi.fn(),
    };
    const double = Object.assign(Object.create(HubWorldScene.prototype) as SpawnDouble, fake.scene, {
        nameText: label,
        pokemonLoader: { loadPokemon: vi.fn(async () => manager), giveBack: vi.fn() },
        hubGhosts: new Map(),
        hubGhostsLoading: new Map(),
        hubGhostsWanted: new Map([[wanted.peerId, wanted]]),
        scene: { isActive: () => true },
        hubGhostLabel: (p: PeerPresence) => ({ text: p.name, colour: '#ffffff' }),
        addDistrictText: (_x: number, _y: number, text: string) => Object.assign(label, { text }),
    });
    return double;
}

describe('HubWorldScene: a teammate in the square', () => {
    it('is wearing their hat on the frame the body is built, before any presence tick', async () => {
        const double = await square(peer);
        await double.spawnHubGhost(peer);
        const [ghost] = double.debugGhosts();
        expect(ghost.peerId).toBe('peer');
        expect(ghost.accessories).toEqual(['straw-hat']);
    });

    it('wears what the NEWEST presence says, not the record that asked for the body', async () => {
        // The look changed while the sheet loaded: the body wears the new one.
        const double = await square({ ...peer, accessories: '' });
        await double.spawnHubGhost(peer);
        expect(double.debugGhosts()[0].accessories).toEqual([]);
    });

    // Sentry PMD-ONLINE-BF (2026-12-08): the loader hands one manager to
    // every caller of the same species and coat in the square (two players'
    // Pikachus), and a load that came back unwanted destroyed it, freeing
    // the sheets the other bodies still showed. The cache frees it.
    it.each([
        ['a body already stands for that peer', peer],
        ['the peer changed species while it loaded', { ...peer, species: 'Eevee' }],
    ])('leaves the shared manager be when a load comes back unwanted: %s', async (_case, latest) => {
        const double = await square(peer);
        await double.spawnHubGhost(peer);
        const manager = await (double as unknown as { pokemonLoader: { loadPokemon(): Promise<PokemonSpriteManager> } })
            .pokemonLoader.loadPokemon();
        const destroy = vi.spyOn(manager, 'destroy');
        (double as unknown as { hubGhostsWanted: Map<string, PeerPresence> }).hubGhostsWanted.set(peer.peerId, latest);

        await double.spawnHubGhost(peer);

        expect(destroy).not.toHaveBeenCalled();
        expect(manager.fault()).toBeUndefined();
        expect((double as unknown as { pokemonLoader: { giveBack: unknown } }).pokemonLoader.giveBack).toHaveBeenCalledExactlyOnceWith(manager);
        expect(double.hubGhosts.size).toBe(1);
    });

    // Sentry PMD-ONLINE 7879826284: the click-walk cursor hit-tests these
    // bodies on every pointer move, and a dead one threw out of `getBounds`.
    it('lets go of a body destroyed under it: the pointer over it hits nothing and throws nothing', async () => {
        const double = await square(peer);
        await double.spawnHubGhost(peer);
        const ghost = double.hubGhosts.get('peer');
        expect(ghost).toBeDefined();
        ghost!.sprite.getBounds = () => { throw new TypeError('can\'t access property "sourceSize", this.data is null'); };
        ghost!.sprite.destroy();
        // …and its sheets go back with it, or the square keeps everybody who ever stood in it.
        expect((double as unknown as { pokemonLoader: { giveBack: unknown } }).pokemonLoader.giveBack).toHaveBeenCalledOnce();
        expect(double.hubGhosts.size).toBe(0);
        expect(double.nameText.destroy).toHaveBeenCalled();
        expect(() => double.peerGhostAt({ x: 10, y: 10 })).not.toThrow();
        expect(double.peerGhostAt({ x: 10, y: 10 })).toBeNull();
    });
});
