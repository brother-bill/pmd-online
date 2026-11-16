import { describe, expect, it, vi } from 'vitest';
import type Phaser from 'phaser';
import { Scenes } from '../../shared/enums/scenes';
import {
    BOOT_ONLY_TEXTURES,
    MENU_TEXTURES,
    frontDoorResidentBytes,
    frontDoorSource,
    planFrontDoorRelease,
    releaseFrontDoorTextures,
    rememberFrontDoorSource,
    scheduleFrontDoorRelease,
} from './front-door-textures';
import { districtTextureLedger, textureBudgetReport } from '../../features/town/scenes/district/district-texture-budget';

vi.mock('phaser', async () => (await import('../../../testing/phaser.mock')).phaserModuleMock());

const RUNNING = 5;
const SHUTDOWN = 8;

/** The front door as the 2026-11-04 audit measured it (width × height of each source). */
const FRONT_DOOR: Record<string, [number, number]> = {
    bootGlow: [1200, 1200],
    bootWordmark: [560, 442],
    bootWordmarkInline: [560, 442],
    titleScreenPoster: [1920, 1080],
    menuBackground: [1280, 720],
};
const SQUARE = 'HubWorldScene-v5-below';

interface FakeScene {
    sys: { settings: { status: number }; displayList: { list: unknown[] } };
    scene: { key: string; manager: unknown };
    textures: unknown;
    anims: { anims: { getArray: () => unknown[] }; remove: () => void };
    events: { once: ReturnType<typeof vi.fn> };
}

function fakeGame(textures: Record<string, [number, number]>) {
    const list: Record<string, { source: { width: number; height: number }[] }> = {};
    for (const [key, [width, height]] of Object.entries(textures)) list[key] = { source: [{ width, height }] };
    const registry = {
        list,
        exists: (key: string) => key in list,
        remove: vi.fn((key: string) => { delete list[key]; }),
    };
    const scenes: FakeScene[] = [];
    const manager = { scenes, keys: {} as Record<string, FakeScene> };
    const addScene = (key: string, status: number, display: unknown[] = []) => {
        const scene: FakeScene = {
            sys: { settings: { status }, displayList: { list: display } },
            scene: { key, manager },
            textures: registry,
            anims: { anims: { getArray: () => [] }, remove: () => undefined },
            events: { once: vi.fn() },
        };
        scenes.push(scene);
        manager.keys[key] = scene;
        return scene;
    };
    const keys = () => Object.keys(list).sort();
    return { list, registry, addScene, keys };
}

const asScene = (scene: unknown) => scene as Phaser.Scene;

describe('front-door textures — the plan', () => {
    const everything = new Set([...BOOT_ONLY_TEXTURES, ...MENU_TEXTURES, SQUARE]);
    const none = () => false;

    it('entering the game releases boot and menu art once the front door has shut down', () => {
        const plan = planFrontDoorRelease(Scenes.HubWorld, everything, none, new Set());
        expect(plan.release.sort()).toEqual([...BOOT_ONLY_TEXTURES, ...MENU_TEXTURES].sort());
        expect(plan.waiting).toEqual([]);
    });

    it('never touches anything but the front door', () => {
        const plan = planFrontDoorRelease(Scenes.HubWorld, everything, none, new Set());
        expect(plan.release).not.toContain(SQUARE);
    });

    it('the title and the menu release boot art only, and keep their own', () => {
        for (const entering of [Scenes.Title, Scenes.MainMenu, Scenes.Intro]) {
            const plan = planFrontDoorRelease(entering, everything, none, new Set());
            expect(plan.release.sort()).toEqual([...BOOT_ONLY_TEXTURES].sort());
            expect(plan.waiting).toEqual([]);
        }
    });

    it('Boot and the preloader release nothing', () => {
        for (const entering of [Scenes.Boot, Scenes.Preloader]) {
            expect(planFrontDoorRelease(entering, everything, none, new Set())).toEqual({ release: [], waiting: [] });
        }
    });

    it('waits while the menu it is leaving is still live (a 0 ms transition starts the next scene first)', () => {
        const plan = planFrontDoorRelease(Scenes.HubWorld, everything, key => key === Scenes.MainMenu, new Set());
        expect(plan.release.sort()).toEqual([...BOOT_ONLY_TEXTURES].sort());
        expect(plan.waiting.sort()).toEqual([...MENU_TEXTURES].sort());
    });

    it('waits while the preloader is still live', () => {
        const plan = planFrontDoorRelease(Scenes.MainMenu, everything, key => key === Scenes.Preloader, new Set());
        expect(plan.release).toEqual([]);
        expect(plan.waiting.sort()).toEqual([...BOOT_ONLY_TEXTURES].sort());
    });

    it('keeps a texture any live scene still draws', () => {
        const plan = planFrontDoorRelease(Scenes.HubWorld, everything, none, new Set(['menuBackground']));
        expect(plan.release).not.toContain('menuBackground');
        expect(plan.waiting).toEqual(['menuBackground']);
    });

    it('has nothing to do once the art is gone', () => {
        expect(planFrontDoorRelease(Scenes.HubWorld, new Set([SQUARE]), none, new Set())).toEqual({ release: [], waiting: [] });
    });
});

describe('front-door textures — release and reload', () => {
    it('removes the art from the registry and logs each release in the district ledger', () => {
        const game = fakeGame({ ...FRONT_DOOR, [SQUARE]: [1024, 1024] });
        game.addScene(Scenes.Boot, SHUTDOWN);
        game.addScene(Scenes.Preloader, SHUTDOWN);
        game.addScene(Scenes.Title, SHUTDOWN);
        game.addScene(Scenes.MainMenu, SHUTDOWN);
        const hub = game.addScene(Scenes.HubWorld, RUNNING);

        const plan = releaseFrontDoorTextures(asScene(hub));

        expect(plan.waiting).toEqual([]);
        expect(game.keys()).toEqual([SQUARE]);
        const evictions = districtTextureLedger(game.registry).evictions();
        expect(evictions.map(e => e.key).sort()).toEqual(Object.keys(FRONT_DOOR).sort());
        expect(evictions.every(e => e.by === Scenes.HubWorld)).toBe(true);
        expect(evictions.find(e => e.key === 'titleScreenPoster')?.bytes).toBe(1920 * 1080 * 4);
        expect(frontDoorResidentBytes(game.registry as unknown as Phaser.Textures.TextureManager)).toBe(0);
    });

    it('a title screen that was never started (a `?title=0` load) holds nothing', () => {
        const game = fakeGame(FRONT_DOOR);
        game.addScene(Scenes.Intro, 1 /* INIT */);
        game.addScene(Scenes.Title, 1 /* INIT */);
        game.addScene(Scenes.MainMenu, SHUTDOWN);
        const hub = game.addScene(Scenes.HubWorld, RUNNING);
        expect(releaseFrontDoorTextures(asScene(hub)).waiting).toEqual([]);
        expect(game.keys()).toEqual([]);
    });

    it('keeps the menu painting while the shutting-down menu still draws it', () => {
        const game = fakeGame(FRONT_DOOR);
        game.addScene(Scenes.MainMenu, RUNNING, [{ texture: { key: 'menuBackground' } }]);
        const hub = game.addScene(Scenes.HubWorld, RUNNING);

        const plan = releaseFrontDoorTextures(asScene(hub));

        expect(game.keys()).toEqual(['menuBackground', 'titleScreenPoster']);
        expect(plan.waiting.sort()).toEqual(['menuBackground', 'titleScreenPoster']);
    });

    it('tries again each frame until the menu has shut down, then releases', () => {
        const game = fakeGame(FRONT_DOOR);
        const menu = game.addScene(Scenes.MainMenu, RUNNING, [{ texture: { key: 'menuBackground' } }]);
        const hub = game.addScene(Scenes.HubWorld, RUNNING);

        scheduleFrontDoorRelease(asScene(hub), () => true);
        expect(game.keys()).toEqual(['menuBackground', 'titleScreenPoster']);
        expect(hub.events.once).toHaveBeenCalledTimes(1);
        expect(hub.events.once.mock.calls[0]![0]).toBe('postupdate');

        // The next frame: the menu is still up, so it waits again.
        (hub.events.once.mock.calls[0]![1] as () => void)();
        expect(hub.events.once).toHaveBeenCalledTimes(2);

        // The menu shuts down; the frame after, the art goes.
        menu.sys.settings.status = SHUTDOWN;
        menu.sys.displayList.list = [];
        (hub.events.once.mock.calls[1]![1] as () => void)();
        expect(game.keys()).toEqual([]);
        expect(hub.events.once).toHaveBeenCalledTimes(2);
    });

    it('gives up after its frame budget, and stops when the visit is no longer current', () => {
        const game = fakeGame(FRONT_DOOR);
        game.addScene(Scenes.MainMenu, RUNNING);
        const hub = game.addScene(Scenes.HubWorld, RUNNING);
        scheduleFrontDoorRelease(asScene(hub), () => true, { frames: 2 });
        (hub.events.once.mock.calls[0]![1] as () => void)();
        (hub.events.once.mock.calls[1]![1] as () => void)();
        expect(hub.events.once).toHaveBeenCalledTimes(2);

        const other = fakeGame(FRONT_DOOR);
        const quiz = other.addScene(Scenes.PersonalityQuiz, RUNNING);
        let current = false;
        scheduleFrontDoorRelease(asScene(quiz), () => current);
        expect(other.keys().length).toBe(Object.keys(FRONT_DOOR).length);
        current = true;
        scheduleFrontDoorRelease(asScene(quiz), () => current);
        expect(other.keys()).toEqual([]);
    });

    it('logs what it released', () => {
        const game = fakeGame(FRONT_DOOR);
        const hub = game.addScene(Scenes.HubWorld, RUNNING);
        const log = vi.fn();
        scheduleFrontDoorRelease(asScene(hub), () => true, { log });
        expect(log).toHaveBeenCalledTimes(1);
        expect(log.mock.calls[0]![0]).toMatch(/^\[FrontDoor\] HubWorldScene: released /);
        scheduleFrontDoorRelease(asScene(hub), () => true, { log });
        expect(log).toHaveBeenCalledTimes(1);
    });

    it('does nothing on a scene with no texture registry (a spec\'s stub)', () => {
        const stub = { scene: { key: Scenes.HubWorld, manager: {} }, events: { once: vi.fn() } };
        expect(releaseFrontDoorTextures(asScene(stub))).toEqual({ release: [], waiting: [] });
    });

    it('the district readout reports the release and the art left', () => {
        const game = fakeGame(FRONT_DOOR);
        game.addScene(Scenes.MainMenu, SHUTDOWN);
        const hub = game.addScene(Scenes.HubWorld, RUNNING);
        const registry = game.registry as unknown as Phaser.Textures.TextureManager;
        expect(textureBudgetReport(registry).residentCount).toBe(5);
        releaseFrontDoorTextures(asScene(hub));
        const report = textureBudgetReport(registry);
        expect(report.residentCount).toBe(0);
        expect(report.evictions).toHaveLength(5);
    });

    it('remembers the painting this session picked, per registry, so a return is the same picture', () => {
        const a = {};
        const b = {};
        rememberFrontDoorSource(a, 'menuBackground', 'feature/main-menu/4.png');
        expect(frontDoorSource(a, 'menuBackground')).toBe('feature/main-menu/4.png');
        expect(frontDoorSource(b, 'menuBackground')).toBeUndefined();
        expect(frontDoorSource(a, 'titleScreenPoster')).toBeUndefined();
    });
});
