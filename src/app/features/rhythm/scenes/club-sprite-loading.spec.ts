import type Phaser from 'phaser';
import { EventEmitter } from 'node:events';
import { TestBed } from '@angular/core/testing';
import { AssetService } from '../../../core/services/asset.service';
import { EnterClaimService } from '../../../core/services/input/enter-claim.service';
import { HubWorldPlayer } from '../../../core/scenes/hub-props/HubWorldPlayer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakePhaserScene, makeSpriteManifest } from '../../../../testing/phaser-scene.fake';
import { CLUB_CAST, CLUB_SITTER_ANIMATIONS } from '../config/rhythm.config';
import { PokemonSpriteManager } from '../../../shared/lib/pokemon-sprite/pokemon-sprite-manager';
import type { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { ClubScene } from './club.scene';
import type { PeerGhostLayer } from '../../town/scenes/district/peer-ghosts';
import type { PeerPresence } from '../../multiplayer/services/party-session.service';

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(done => { resolve = done; });
    return { promise, resolve };
}

interface Actor { driver: PMDAnimationDriver; sprite: Phaser.GameObjects.Sprite }
interface Harness {
    clubVisitId: number;
    spawn(member: typeof CLUB_CAST.star, x: number, y: number, opts: { scale: number; animations?: readonly string[] }): Promise<Actor | null>;
    buildCast(): Promise<void>;
    playDance(driver: PMDAnimationDriver): void;
    buildPlayer(): Promise<void>;
    bindWardrobe(leader: { id: string }): Promise<void>;
    mirror(source: Phaser.GameObjects.Sprite, y: number, drop?: number, driver?: PMDAnimationDriver): void;
    updateReflections(): void;
    onShutdown(): void;
    ghosts(): PeerGhostLayer;
    reflections: { mirror: Phaser.GameObjects.Sprite; attachments: Map<Phaser.GameObjects.Image, Phaser.GameObjects.Image> }[];
    dancers: PMDAnimationDriver[];
    star: PMDAnimationDriver | null;
    player?: HubWorldPlayer;
}

async function stage(initial: string[] = ['Idle', 'Dance', 'Sit']) {
    const fake = fakePhaserScene(makeSpriteManifest(['Idle', 'Dance', 'Sit']));
    const add = fake.scene.add.sprite.bind(fake.scene.add);
    vi.spyOn(fake.scene.add, 'sprite').mockImplementation((...args) => {
        const sprite = add(...args);
        Object.assign(sprite, {
            name: '', originX: 0.5, originY: 1,
            setName(name: string) { Object.assign(sprite, { name }); return sprite; },
            setFlip(flipX: boolean, flipY: boolean) { Object.assign(sprite, { flipX, flipY }); return sprite; },
        });
        const play = sprite.play.bind(sprite);
        vi.spyOn(sprite, 'play').mockImplementation((config, ignore) => {
            play(config, ignore);
            const key = typeof config === 'string' ? config : config.key;
            if (typeof key !== 'string') throw new Error('Expected an animation key');
            const currentFrame = fake.scene.anims.get(key)!.frames[0];
            const { frame } = currentFrame;
            Object.assign(sprite, { frame, texture: frame.texture });
            Object.assign(sprite.anims, { currentFrame });
            return sprite;
        });
        return sprite;
    });
    const create = fake.scene.anims.create.bind(fake.scene.anims);
    vi.spyOn(fake.scene.anims, 'create').mockImplementation(config => {
        const result = create(config);
        const frames = config.frames as { key: string; frame: string }[];
        Object.assign(fake.scene.anims.get(config.key!)!, {
            frames: frames.map(frame => ({ frame: { name: frame.frame, texture: { key: frame.key }, data: {}, source: {} } })),
        });
        return result;
    });
    const manager = new PokemonSpriteManager(fake.scene, '0025', { animations: initial });
    await manager.loadStandalone();
    const load = deferred<PokemonSpriteManager | undefined>();
    const loader = { loadPokemon: vi.fn(() => load.promise) };
    const timers: { callback: () => void; remove: ReturnType<typeof vi.fn> }[] = [];
    Object.assign(fake.scene.time, { delayedCall: (_ms: number, callback: () => void) => {
        const timer = { callback, remove: vi.fn() }; timers.push(timer); return timer;
    } });
    Object.setPrototypeOf(fake.scene, ClubScene.prototype);
    const scene = fake.scene as unknown as Harness;
    Object.assign(scene, {
        clubVisitId: 1, pokemonLoader: loader, reflections: [], danceTimers: [], dancers: [],
        ghostMirrorSources: new Map(), accessoryIds: [], cones: [],
        scene: { isActive: () => true },
        rhythm: { active: () => false, closeDiscovery: vi.fn() },
        enterClaim: new EnterClaimService(),
        nameplate: vi.fn(), playDance: vi.fn(),
    });
    Object.assign(fake.scene.add, {
        image: fake.scene.add.sprite,
        text: (x: number, y: number, text: string) => Object.assign(fake.scene.add.sprite(x, y, ''), {
            text, setText: vi.fn(), setColor: vi.fn(), style: { update: vi.fn() },
        }),
    });
    return { fake, scene, load, loader, manager, timers };
}

afterEach(() => { vi.restoreAllMocks(); TestBed.resetTestingModule(); });

describe('club actors use intended frames within one visit', () => {
    it('requests idle immediately and mirrors only real, visible frames and moving transforms', async () => {
        const { scene, load, manager } = await stage();
        const pending = scene.spawn(CLUB_CAST.crowd[0]!, 100, 200, { scale: 3 });
        expect(scene.reflections).toHaveLength(0);
        load.resolve(manager);
        const actor = (await pending)!;
        expect(actor.driver.hasIntendedFrame()).toBe(true);
        scene.mirror(actor.sprite, 220, 20, actor.driver);
        const mirror = scene.reflections[0].mirror;
        expect(mirror.visible).toBe(false);
        actor.sprite.setPosition(300, 400).setScale(4, 5).setOrigin(0.2, 0.8).setFlip(true, true);
        scene.updateReflections();
        expect(mirror.visible).toBe(true);
        expect(mirror.texture).toBe(actor.sprite.texture.key);
        expect(mirror.frame).toBe(actor.sprite.frame.name);
        expect([mirror.x, mirror.y, mirror.scaleX, mirror.scaleY, mirror.flipX, mirror.flipY]).toEqual([300, 420, 4, -5 * 0.62, true, true]);
        actor.sprite.setVisible(false);
        scene.updateReflections();
        expect(mirror.visible).toBe(false);
        actor.sprite.setVisible(true);
        Object.assign(actor.sprite.frame, { data: null });
        scene.updateReflections();
        expect(mirror.visible).toBe(false);
        actor.sprite.destroy();
        scene.updateReflections();
        expect(scene.reflections).toHaveLength(0);
    });

    it.each([{ initial: [] }, { initial: ['Idle'] }])('keeps pending or failed art hidden ($initial)', async ({ initial }) => {
        const { scene, load, manager, fake } = await stage(initial);
        fake.deferLoads(true);
        if (initial.length) fake.scene.textures.remove(manager._getAnimAtlasKey('Idle')!);
        const pending = scene.spawn(CLUB_CAST.barkeep, 1, 2, { scale: 2, animations: CLUB_SITTER_ANIMATIONS });
        load.resolve(manager);
        const actor = (await pending)!;
        expect(actor.sprite.visible).toBe(false);
        expect(fake.sprites[0].visible).toBe(false);
        scene.mirror(actor.sprite, 20, undefined, actor.driver);
        scene.updateReflections();
        expect(scene.reflections[0].mirror.visible).toBe(false);
    });

    it.each([CLUB_CAST.star, CLUB_CAST.dj, CLUB_CAST.barkeep, ...CLUB_CAST.barflies])('gives $name a safe real idle pose before its role animation', async member => {
        const { scene, load, manager, fake } = await stage();
        const pending = scene.spawn(member, 1, 2, { scale: 2 });
        load.resolve(manager);
        const actor = (await pending)!;
        expect(actor.driver.hasIntendedFrame()).toBe(true);
        expect(actor.sprite.visible).toBe(true);
        expect(fake.sprites[0].visible).toBe(true);
    });

    it('reveals an on-demand idle only after the atlas completes', async () => {
        const { scene, load, manager, fake } = await stage([]);
        fake.deferLoads(true);
        const pending = scene.spawn(CLUB_CAST.crowd[0]!, 1, 2, { scale: 3 });
        load.resolve(manager);
        const actor = (await pending)!;
        scene.mirror(actor.sprite, 20, undefined, actor.driver);
        scene.updateReflections();
        expect(actor.sprite.visible).toBe(false);
        fake.flush();
        await manager.loadAnimations(['Idle']);
        actor.driver.setIdle('down');
        scene.updateReflections();
        expect(actor.sprite.visible).toBe(true);
        expect(scene.reflections[0].mirror.visible).toBe(true);
    });

    it('reconciles wardrobe mirrors with body readiness, pose, removal and shutdown', async () => {
        const { scene, load, manager, fake } = await stage();
        const pending = scene.spawn(CLUB_CAST.crowd[0]!, 10, 20, { scale: 3 });
        load.resolve(manager);
        const actor = (await pending)!;
        const hat = fake.scene.add.sprite(12, 10, '') as Phaser.GameObjects.Image;
        Object.assign(hat, { texture: { key: 'hat' }, frame: { name: 'hat-frame', data: {}, source: {} }, depth: actor.sprite.depth + 1 });
        vi.spyOn(actor.driver, 'accessoryImages').mockReturnValue([hat]);
        scene.mirror(actor.sprite, 40, undefined, actor.driver);
        scene.updateReflections();
        const entry = scene.reflections[0];
        const mirror = entry.attachments.get(hat)!;
        expect(mirror.visible).toBe(true);
        expect([mirror.x, mirror.y]).toEqual([12, 46.2]);
        expect(mirror.depth).toBeGreaterThan(entry.mirror.depth);
        actor.sprite.setVisible(false);
        scene.updateReflections();
        expect(mirror.visible).toBe(false);
        actor.sprite.setVisible(true);
        scene.updateReflections();
        expect(mirror.visible).toBe(true);
        hat.setVisible(false);
        scene.updateReflections();
        expect(mirror.visible).toBe(false);
        hat.destroy();
        scene.updateReflections();
        expect(entry.attachments.size).toBe(0);
        scene.onShutdown();
        expect(scene.reflections).toHaveLength(0);
        expect(entry.mirror.scene).toBeUndefined();
    });

    it('cancels staggered dances and stops subsequent cast work on re-entry', async () => {
        const { scene, load, manager, timers } = await stage();
        const pending = scene.spawn(CLUB_CAST.crowd[0]!, 1, 2, { scale: 3 });
        load.resolve(manager);
        const actor = (await pending)!;
        const next = deferred<Actor | null>();
        const spawn = vi.spyOn(scene, 'spawn').mockResolvedValue(null);
        spawn.mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce(null)
            .mockResolvedValueOnce(actor).mockReturnValueOnce(next.promise);
        const cast = scene.buildCast();
        // Wait for the next actor request, rather than a timer.
        await vi.waitFor(() => expect(spawn).toHaveBeenCalledTimes(5));
        expect(timers).toHaveLength(1);
        scene.onShutdown();
        ++scene.clubVisitId;
        timers[0].callback();
        expect(scene.playDance).not.toHaveBeenCalled();
        next.resolve(actor);
        await cast;
        expect(timers[0].remove).toHaveBeenCalled();
        expect(scene.dancers).toHaveLength(0);
        expect(scene.reflections).toHaveLength(0);
        expect(spawn).toHaveBeenCalledTimes(5);
    });

    it.each([false, true])('uses the real walker lifetime while its sheet is pending (shutdown: %s)', async shutdown => {
        const { scene, fake } = await stage();
        TestBed.configureTestingModule({ providers: [
            { provide: AssetService, useValue: { getAssetUrl: (url: string) => url } },
        ] });
        const events = new EventEmitter();
        const key = Object.assign(new EventEmitter(), { isDown: false });
        const collider = vi.fn();
        const physics = {
            world: { setBounds: vi.fn() },
            add: {
                existing: (sprite: object) => Object.assign(sprite, { body: {
                    setSize: vi.fn(), setOffset: vi.fn(), setCollideWorldBounds: vi.fn(), setVelocity: vi.fn(),
                } }),
                collider, staticGroup: () => ({ add: vi.fn() }),
            },
        };
        Object.assign(fake.scene, {
            events, physics,
            input: { keyboard: { createCursorKeys: () => ({ up: key, down: key, left: key, right: key }), addKey: () => key } },
        });
        Object.assign(fake.scene.add, { rectangle: () => ({}) });
        const create = vi.fn((_kind: unknown, args: ConstructorParameters<typeof HubWorldPlayer>) =>
            TestBed.runInInjectionContext(() => new HubWorldPlayer(...args)));
        Object.assign(scene, {
            save: { getTownLook: () => Promise.resolve({ look: { id: 'leader', dexNo: 25 } }) },
            bindWardrobe: () => Promise.resolve(),
            injectableService: { createInjectableClass: create },
        });
        fake.deferLoads(true);
        const pending = scene.buildPlayer();
        await Promise.resolve();
        expect(create.mock.calls[0][1][6]).toBe('intended-only');
        expect(collider).not.toHaveBeenCalled();
        expect(scene.reflections).toHaveLength(0);
        if (shutdown) {
            scene.onShutdown();
            events.emit('shutdown');
            ++scene.clubVisitId;
        }
        fake.flush();
        await Promise.resolve();
        fake.flush();
        await pending;
        if (shutdown) {
            expect(collider).not.toHaveBeenCalled();
            expect(fake.sprites).toHaveLength(0);
            expect(scene.player).toBeUndefined();
        } else {
            expect(collider).toHaveBeenCalledTimes(1);
            expect(scene.player!.sprite.visible).toBe(true);
            expect(scene.player!.shadow.visible).toBe(true);
            scene.updateReflections();
            expect(scene.reflections[0].mirror.visible).toBe(true);
            events.emit('shutdown');
        }
    });

    it('mirrors a live peer and removes its mirror on despawn', async () => {
        const { scene, load, manager } = await stage();
        Object.assign(scene, {
            session: { isPartyPeer: () => false, inWorld: () => false },
            guildMarks: { of: () => null, nameplate: (_scene: unknown, words: unknown) => words },
            trans: { instant: () => '' },
        });
        const layer = scene.ghosts();
        const peer = { peerId: 'peer', name: 'Guest', species: 'Pikachu', x: 10, y: 20, dir: 'down' } as PeerPresence;
        layer.render([peer]);
        load.resolve(manager);
        await load.promise;
        expect(layer.size).toBe(1);
        scene.updateReflections();
        expect(scene.reflections[0].mirror.visible).toBe(true);
        layer.render([]);
        expect(scene.reflections).toHaveLength(0);
    });

    it('binds a ghost layer to its original visit, even without resetting that old layer', async () => {
        const { scene, load, manager, fake } = await stage();
        const layer = scene.ghosts();
        const peer = { peerId: 'peer', species: 'Pikachu', x: 10, y: 20, dir: 'down' } as PeerPresence;
        layer.render([peer]);
        ++scene.clubVisitId;
        load.resolve(manager);
        await load.promise;
        expect(layer.size).toBe(0);
        expect(fake.sprites).toHaveLength(0);
        expect(scene.reflections).toHaveLength(0);
    });

    it('rejects a cast load completed after shutdown and re-entry, before labels or subsequent loads', async () => {
        const { scene, load, manager, loader, fake } = await stage();
        const pending = scene.buildCast();
        scene.onShutdown();
        ++scene.clubVisitId;
        load.resolve(manager);
        await pending;
        expect(fake.sprites).toHaveLength(0);
        expect(loader.loadPokemon).toHaveBeenCalledTimes(1);
        expect(scene.star).toBeNull();
        expect(scene.reflections).toHaveLength(0);
    });

    it('rejects stale leader profiles and wardrobe callbacks on a still-active re-entry', async () => {
        const { scene } = await stage();
        const leader = deferred<{ id: string; dexNo: number }>();
        const create = vi.fn();
        const status = vi.fn();
        let wardrobe!: (ids: string[]) => void;
        Object.assign(scene, {
            save: { getTownLook: () => leader.promise.then(look => ({ look })) }, injectableService: { createInjectableClass: create },
            session: { updateLocalStatus: status },
            appearance: { bind: (_scene: unknown, _id: string, callback: typeof wardrobe) => { wardrobe = callback; return Promise.resolve(); } },
        });
        const player = scene.buildPlayer();
        await scene.bindWardrobe({ id: 'leader' });
        scene.onShutdown();
        ++scene.clubVisitId;
        wardrobe(['hat']);
        leader.resolve({ id: 'leader', dexNo: 25 });
        await player;
        expect(create).not.toHaveBeenCalled();
        expect(status).not.toHaveBeenCalled();
    });
});
