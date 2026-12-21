import { EventEmitter } from 'node:events';
import { TestBed } from '@angular/core/testing';
import type { Scene } from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { AssetService } from '../../../../core/services/asset.service';
import { HubWorldPlayer } from '../../../../core/scenes/hub-props/HubWorldPlayer';
import { fakePhaserScene, makeSpriteManifest } from '../../../../../testing/phaser-scene.fake';
import { BALANCE } from '../../../../shared/config/balance.config';
import { PlayerCardService } from '../../services/player-card/player-card.service';
import type { PlayerCardTarget } from '../../services/player-card/player-card-target';
import { DistrictScene } from './district.scene';

/**
 * A player card up holds the walker (owner 2026-12-06): in the square, with
 * your own card open, WASD still walked the leader and the card jumped
 * after it. The real walker, its keys held down, under the real map gate
 * (`DistrictScene.isUiCaptured`, wired as `HubWorldPlayer.isUiCaptured`
 * the way the map's create wires it) and the real card seam. Focus is never
 * moved here: the card holds the map whether or not focus reached it.
 */

const OWN: PlayerCardTarget = {
    peerId: 'self',
    worldPeerId: null,
    partyMate: false,
    presence: { name: 'Team Me', species: 'Eevee', shiny: false, accessories: [], fit: {}, badge: '', rankTier: 0, level: 5, helper: false },
    figure: null,
    own: { rosterId: 'leader-1', origin: null },
};

function mountWalker() {
    TestBed.configureTestingModule({ providers: [{ provide: AssetService, useValue: { getAssetUrl: (url: string) => url } }] });
    const fake = fakePhaserScene(makeSpriteManifest(['Idle', 'Walk'], { variants: ['0000'] }));
    const events = new EventEmitter().setMaxListeners(0);
    // Every direction key and WASD share one fake key: held, it walks.
    const key = Object.assign(new EventEmitter(), { isDown: false });
    // A drawn frame, so the walker's update reads a live sprite (`HubWorldPlayer.spec`'s mount).
    const addSprite = fake.scene.add.sprite;
    fake.scene.add.sprite = ((...args: Parameters<typeof addSprite>) =>
        Object.assign(addSprite(...args), { frame: { source: {}, data: {} } })) as typeof addSprite;
    Object.assign(fake.scene, {
        events,
        debugLifecycleVisit: 1,
        input: { keyboard: { createCursorKeys: () => ({ up: key, down: key, left: key, right: key }), addKey: () => key } },
        physics: { add: { existing: (sprite: object) => Object.assign(sprite, { body: {
            setSize: vi.fn(), setOffset: vi.fn(), setCollideWorldBounds: vi.fn(), setVelocity: vi.fn(),
        } }) } },
    });
    fake.coldManifest();
    const player = TestBed.runInInjectionContext(() => new HubWorldPlayer(fake.scene as Scene, 0, 0, '0133', ['Idle', 'Walk']));
    const card = new PlayerCardService();
    // The map's own gate, on a stand-in with nothing else holding input.
    const map = Object.assign(Object.create(DistrictScene.prototype), {
        dialogService: { hasOpenDialogs: () => false },
        hubMenu: { open: () => false },
        worldMap: { isOpen: () => false },
        chatCapture: { inputCaptured: () => false },
        cutsceneFlag: false,
        playerCard: card,
    });
    player.isUiCaptured = () => Reflect.apply(Reflect.get(DistrictScene.prototype, 'isUiCaptured'), map, []) as boolean;
    const speed = () => {
        const setVelocity = (player.sprite.body as unknown as { setVelocity: Mock }).setVelocity;
        const [vx, vy] = (setVelocity.mock.lastCall ?? [0, 0]) as [number, number];
        return Math.hypot(vx, vy);
    };
    return { events, key, player, card, speed };
}

afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
});

describe('a player card up holds the walker (owner 2026-12-06)', () => {
    for (const openedBy of ['pointer', 'key'] as const) {
        it(`walks on held keys with no card, stands still under a ${openedBy}-opened card, walks again once it closes`, async () => {
            const w = mountWalker();
            await w.player.ready;
            w.key.isDown = true;
            w.events.emit('update');
            expect(w.speed()).toBeCloseTo(BALANCE.walkerWalkPxPerSecond, 6);

            w.card.open(OWN, openedBy);
            w.events.emit('update');
            expect(w.speed()).toBe(0);
            expect(w.player.pacePxPerSecond).toBe(0);
            w.events.emit('update');
            expect(w.speed()).toBe(0);

            w.card.close();
            w.events.emit('update');
            expect(w.speed()).toBeCloseTo(BALANCE.walkerWalkPxPerSecond, 6);
        });
    }

    it('cancels a click walk under way when the card goes up', async () => {
        const w = mountWalker();
        await w.player.ready;
        const walk = { active: true, steer: vi.fn(() => ({ x: 1, y: 0 })), cancel: vi.fn(function (this: { active: boolean }) { this.active = false; }) };
        w.player.autoWalk = walk;
        w.card.open(OWN, 'pointer');
        w.events.emit('update', 0, 16);
        expect(walk.cancel).toHaveBeenCalled();
        expect(walk.steer).not.toHaveBeenCalled();
        expect(w.speed()).toBe(0);
    });
});
