import { describe, expect, it, onTestFinished, vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);
import { fakePhaserScene, makeSpriteManifest } from '../../../../testing/phaser-scene.fake';
import { BALANCE } from '../../../shared/config/balance.config';
import { PokemonSpriteManager } from '../../../shared/lib/pokemon-sprite/pokemon-sprite-manager';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { PokemonLoaderService } from '../../../shared/lib/pokemon-sprite/pokemon-loader.service';
import type { PeerPresence } from '../../multiplayer/services/party-session.service';
import { PeerGhostLayer } from '../../town/scenes/district/peer-ghosts';
import type { PeerGhostOptions } from '../../town/scenes/district/peer-ghosts';
import type { ChefState, KitchenState } from '../lib/kitchen/kitchen-machine';
import type { KitchenDir } from '../lib/kitchen/kitchen-protocol';
import { KitchenView } from './kitchen-view';
import type { ChefBody } from './kitchen-view';
import { RestaurantScene } from './restaurant.scene';

/**
 * Spinda's Café, the cook as everyone else in the room sees them (owner
 * 2026-12-19: "Moving around in spinda's cafe, doesn't animate players in
 * multiplayer/direction/walk animation. just floating idle animations").
 *
 * During a service the walker is hidden and only dragged along with the
 * chef, so its velocity is zero and its heading is the one it had when the
 * doors opened. Presence read the walker, so it sent `mv: 0` and one fixed
 * facing while x and y moved: everyone in the café who was not cooking in
 * that service (a Zosma visitor in the lobby, a teammate while Spinda's shift
 * runs solo) drew the cook gliding in an idle pose. Measured in two browsers
 * before the fix: the cook's own chef walked right then left, and the lobby's
 * ghost of them stayed `Idle_up` the whole way (`mv: 0, hd: 180`).
 *
 * The chain here is the shipped code end to end: a real `KitchenView` walks
 * the local chef from two ticks, the café's `syncPresence` (a prototype
 * stand-in, as a real scene needs a game) publishes presence, and a real
 * `PeerGhostLayer` on the other client draws it.
 */

const frameMs = BALANCE.townGhostFrameMs;

function chef(x: number, move: KitchenDir, face: KitchenDir): ChefState {
    return { peer: 'cook', species: '0004', x, y: 896, face, move, held: -1, work: -1, parked: false, bonk: 0 };
}

function tick(c: ChefState): KitchenState {
    return { chefs: [c] } as unknown as KitchenState;
}

/** The local chef's body: a sprite double the view moves, a driver double it animates. */
function kitchenView(): KitchenView {
    const view = new KitchenView({} as never, {} as PokemonLoaderService);
    const sprite = { x: 0, y: 0, depth: 0, setPosition(x: number, y: number) { sprite.x = x; sprite.y = y; }, setDepth(d: number) { sprite.depth = d; } };
    const shadow = { x: 0, y: 0, depth: 0, setPosition() {}, setDepth(d: number) { shadow.depth = d; } };
    const body = { sprite, shadow, driver: { playWalk() {}, setIdle() {} }, walking: false, facing: 'down' } as unknown as ChefBody;
    (view as unknown as { bodies: Map<number, ChefBody> }).bodies.set(0, body);
    return view;
}

/** The café mid-service, cooking as chef 0, with company to tell. */
function cafe(view: KitchenView, kitchen: { self: number } | null = { self: 0 }) {
    const sent: Record<string, unknown>[] = [];
    const scene = Object.assign(Object.create(RestaurantScene.prototype), {
        kitchen: kitchen ?? undefined,
        view,
        descriptor: { presence: 'restaurant', placeKey: '' },
        session: {
            selfId: 'me',
            hasCompany: () => true,
            townPeersIn: () => [],
            isPartyPeer: () => true,
            updateLocalStatus: (patch: Record<string, unknown>) => void sent.push(patch),
        },
        // The café draws no ghosts during a service (`peersHere`); this map's layer is not the subject.
        ghostLayer: { size: 0, render() {} },
        // The hidden walker: standing, facing up, wherever the chef was last put.
        player: { sprite: { x: 72, y: 48 }, heading: 180, isMoving: false },
        lastPresenceSync: 0,
    }) as RestaurantScene;
    const publish = (): Record<string, unknown> => {
        (scene as unknown as { lastPresenceSync: number }).lastPresenceSync = 0;
        (scene as unknown as { syncPresence(delta: number): void }).syncPresence(frameMs);
        return sent[sent.length - 1];
    };
    return { scene, publish };
}

/** The other client's café lobby: a real ghost layer over a sheet with Idle and Walk. */
async function lobby() {
    const fake = fakePhaserScene(makeSpriteManifest(['Idle', 'Walk']));
    const manager = new PokemonSpriteManager(fake.scene, '0004', { animations: ['Idle', 'Walk'] });
    await manager.loadStandalone();
    const opts: PeerGhostOptions = {
        labelDy: 20,
        isActive: () => true,
        addLabel: () => ({ setPosition() {}, setText() {}, setColor() {}, destroy() {} }),
        sort() {},
    };
    const layer = new PeerGhostLayer(fake.scene, { loadPokemon: vi.fn(async () => manager) } as unknown as PokemonLoaderService, opts);
    const playWalk = vi.spyOn(PMDAnimationDriver.prototype, 'playWalk');
    const setIdle = vi.spyOn(PMDAnimationDriver.prototype, 'setIdle');
    onTestFinished(() => {
        playWalk.mockRestore();
        setIdle.mockRestore();
        layer.reset();
    });
    return { layer, playWalk, setIdle };
}

const base: PeerPresence = {
    peerId: 'cook', name: 'Cook', species: 'Charmander', badge: '', floor: 0, hp: 1, maxHp: 1, x: 0, y: 0, lastSeen: 0,
};

/** One presence record as the other client holds it, and a frame of the ghost layer drawing it. */
function receive(patch: Record<string, unknown>, lastSeen: number): PeerPresence {
    return { ...base, ...(patch as Partial<PeerPresence>), lastSeen };
}

describe("the café's cook, as the lobby sees them", () => {
    it('publishes the chef walking and its facing during a service, not the hidden walker', () => {
        const view = kitchenView();
        const { publish } = cafe(view);

        view.render(tick(chef(1408, 3, 3)), tick(chef(1280, 3, 3)), 1);
        expect(publish()).toMatchObject({ location: 'restaurant', mv: 1, dir: 'right', hd: 270 });

        view.render(tick(chef(1152, 7, 7)), tick(chef(1280, 7, 7)), 1);
        expect(publish()).toMatchObject({ mv: 1, dir: 'left', hd: 90 });

        // Stopped against the counter: standing, still facing the way it walked.
        view.render(tick(chef(1152, 0, 7)), tick(chef(1152, 7, 7)), 1);
        expect(publish()).toMatchObject({ mv: 0, dir: 'left' });
    });

    it('reports the walker between services, and for a watcher with no chef', () => {
        const view = kitchenView();
        view.render(tick(chef(1408, 3, 3)), tick(chef(1280, 3, 3)), 1);
        expect(cafe(view, null).publish()).toMatchObject({ x: 72, y: 48, mv: 0, dir: 'up', hd: 180 });
        expect(cafe(view, { self: -1 }).publish()).toMatchObject({ x: 72, y: 48, mv: 0, dir: 'up' });
    });

    it('plays Walk in the cook’s facing on the other client, and Idle when they stop', async () => {
        const view = kitchenView();
        const { publish } = cafe(view);
        const { layer, playWalk, setIdle } = await lobby();

        // Standing at the door when the lobby first sees them.
        view.render(tick(chef(1280, 0, 5)), tick(chef(1280, 0, 5)), 1);
        let seen = 1;
        layer.render([receive(publish(), seen)], frameMs);
        await vi.waitFor(() => expect(layer.size).toBe(1));
        playWalk.mockClear();
        setIdle.mockClear();

        // Walking right, one tick a report.
        for (let x = 1280; x < 1280 + 128 * 8; x += 128) {
            view.render(tick(chef(x + 128, 3, 3)), tick(chef(x, 3, 3)), 1);
            layer.render([receive(publish(), ++seen)], frameMs);
        }
        for (let n = 0; n < 10; n++) layer.render([receive(publish(), seen)], frameMs);
        expect(playWalk).toHaveBeenCalledWith('right');
        expect(layer.snapshot()[0]).toMatchObject({ walking: true, direction: 'right' });

        // Then left: it turns.
        for (let x = 2304; x > 2304 - 128 * 4; x -= 128) {
            view.render(tick(chef(x - 128, 7, 7)), tick(chef(x, 7, 7)), 1);
            layer.render([receive(publish(), ++seen)], frameMs);
        }
        for (let n = 0; n < 10; n++) layer.render([receive(publish(), seen)], frameMs);
        expect(playWalk).toHaveBeenLastCalledWith('left');
        expect(layer.snapshot()[0]).toMatchObject({ walking: true, direction: 'left' });

        // Stopped: Idle, facing left, once the track has drawn the last step.
        view.render(tick(chef(1792, 0, 7)), tick(chef(1792, 7, 7)), 1);
        layer.render([receive(publish(), ++seen)], frameMs);
        for (let n = 0; n < 60; n++) layer.render([receive(publish(), seen)], frameMs);
        expect(setIdle).toHaveBeenLastCalledWith('left');
        expect(layer.snapshot()[0]).toMatchObject({ walking: false, direction: 'left' });
    });
});
