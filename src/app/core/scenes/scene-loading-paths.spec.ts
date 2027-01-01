import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { appSourceFiles, appSourceText } from '../../../testing/app-sources';
import { Injector, runInInjectionContext, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BaseScene } from './base/base.scene';
import { Scenes } from '../../shared/enums/scenes';
import { LOADING_PLACE_KEYS, OWN_ENTRANCE, loadingTitleFor } from '../../shared/config/loading-titles';
import { SceneLoadingService } from '../services/scene/scene-loading.service';
import { CONNECTION_HEALTH } from '../services/scene/connection-health';
import { SceneService } from '../services/scene/scene.service';
import { InjectableService } from '../services/injectable/injectable.service';
import { SceneCatalog } from './scene-catalog';
import { LoggerService } from '../services/logger/logger.service';
import { CrashReportService } from '../services/crash-report/crash-report.service';
import { BALANCE } from '../../shared/config/balance.config';

/**
 * Every scene handoff goes through the loading curtain (doc 66, owner
 * 2026-10-28: "cover every transition path … add a test that each one goes
 * through the loader").
 *
 * The curtain is put down in ONE place, `BaseScene` (`transitionTo`,
 * `transitionToKey`, `transitionToLazy`, `restartVisit`), and lifted in one
 * (`BaseScene.create`, once `onCreate` settles; the dungeon per floor). So
 * the guarantee has two halves, and this file holds both:
 *
 * 1. **Every handoff is one of those calls.** `HANDOFFS` is the list of
 *    them, by file, with where each goes; the scan below fails if a file
 *    gains or loses one without the list saying so. A bare Phaser handoff
 *    (`scene.start` / `transition` / `restart` / `switch` / `run` /
 *    `launch`) anywhere else fails unless `UNCURTAINED` names it and why.
 * 2. **Those calls put the curtain down and the target lifts it** — the
 *    behaviour tests at the bottom, on a real `BaseScene`.
 */

const appRoot = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '';

type Via = 'transitionTo' | 'transitionToKey' | 'transitionToLazy' | 'restartVisit';

/** The inventory: every handoff call, by file. This is the PR's list of paths. */
const HANDOFFS: readonly { file: string; calls: Partial<Record<Via, number>>; routes: readonly string[] }[] = [
    { file: 'shell/scenes/main-menu/main-menu.scene.ts', calls: { transitionToKey: 1 },
        routes: ['Main menu Play → Quiz / Beach / Plot / Square'] },
    { file: 'shell/scenes/title/title.scene.ts', calls: { transitionToKey: 1 },
        routes: ['Title → Main menu'] },
    { file: 'features/story/scenes/intro/intro.scene.ts', calls: { transitionToKey: 1 },
        routes: ['Intro film → Title (OWN_ENTRANCE: fades up from the white wash, no curtain)'] },
    { file: 'features/story/scenes/personality-quiz/personality-quiz.scene.ts', calls: { transitionTo: 2, transitionToKey: 1 },
        routes: ['Quiz → the scene that opened it', 'Quiz → Beach (first run)', 'Quiz → Square'] },
    { file: 'features/story/scenes/beach-intro/beach-intro.scene.ts', calls: { transitionTo: 2, transitionToKey: 1, transitionToLazy: 1 },
        routes: ['Beach → Tutorial dungeon (lazy chunk)', 'Beach → Square (plea answered or not)', 'Beach → Square (debug reset)', 'Beach → Plot (tutorial skip)'] },
    { file: 'features/town/scenes/hub-world/hub-world.scene.ts', calls: { transitionTo: 7, transitionToKey: 1, transitionToLazy: 4 },
        routes: ['Square → Plot (west road)', 'Square → Landing (south road)', 'Square → Guild Grounds (north road)',
            'Square → Beach (plea owed)', 'Square → Plot (tutorial plot)', 'Square → Plot (plot grant)', 'Square → Dungeon (the gate, lazy chunk)',
            "Square → a region's own map (the gate's Visit, doc 69 R2; a scene registered at boot)",
            "Square → a region's own map (a lazily loaded region chunk, doc 68 §5)",
            "Square → Guild Grounds (A1-4's town tour, R84)", "Square → Guild hall (the town tour's Skip, R84)",
            'Square → Guild hall (down the lit stairs at the hole by Ampharos, lazy chunk)'] },
    { file: 'features/town/scenes/region/region-scene-keys.ts', calls: { transitionToLazy: 1 },
        routes: ['Test API → a region map (enterRegion)'] },
    { file: 'features/town/scenes/district/district.scene.ts', calls: { transitionTo: 2, transitionToKey: 2, transitionToLazy: 1 },
        routes: ['Any town map → Main menu (skip recovery failed)', 'Any town map → Plot (skip home pending)',
            'Any town map → its road exit', 'Any town map → Square (party Follow)',
            'Square / Landing → a region map with a story scene (the Long Walk, Saltlight, Halfturn, the Observatory, Harrowfield, Lastlight, the hideout and summit sets; region-story-handoff.ts, R85)'] },
    { file: 'features/town/scenes/region/region.scene.ts', calls: { transitionTo: 2, transitionToLazy: 1 },
        routes: [
            'A region map → back where the player stood at home, once its story scene is told (R85)',
            "A region map's gate → the square, carrying the run it chose (set-out-handoff.ts, doc 68 §5)",
            "A region map's gate → another region's map (a Visit chosen there)",
        ] },
    { file: 'features/town/scenes/district/guild-grounds.scene.ts', calls: { transitionTo: 2, transitionToLazy: 5 },
        routes: ['Guild Grounds → Café', 'Guild Grounds → Colosseum', 'Guild Grounds → Stadium',
            'Guild Grounds → Pelipper Post Office (the tree-hut door, doc 87 §2)',
            "Guild Grounds → Square (A1-4's town tour, on to the guild's stairs, doc 87 §4)",
            'Guild Grounds → Quiz tent', 'Guild Grounds → Dungeon (dojo bout, lazy chunk)'] },
    { file: 'features/town/scenes/district/guild-hall.scene.ts', calls: { transitionTo: 1 },
        routes: ["Guild hall → back where the player stood in the square, once A4-7a is told (doc 71 §15 item 20)"] },
    { file: 'features/town/scenes/zone/zone.scene.ts', calls: { transitionToLazy: 1 },
        routes: ['Friend Area (camp) → Plot'] },
    { file: 'features/town/scenes/zone/enter-zone.ts', calls: { transitionTo: 2 },
        routes: ['F3 / test API → Zone', 'F3 / test API → Square'] },
    { file: 'features/home/scenes/plot.scene.ts', calls: { transitionTo: 1, transitionToLazy: 2, restartVisit: 2 },
        routes: ['House → Plot', 'Plot → Friend Area', 'Plot → House',
            'Plot restaged for a visited camp', 'Plot restaged round a moved house or shop'] },
    { file: 'features/home/services/home-visit-request.service.ts', calls: { transitionTo: 1 },
        routes: ["Any town map → Plot (a friend's home picked from the Escape menu's Friends list, visited on arrival)"] },
    { file: 'features/restaurant/scenes/restaurant.scene.ts', calls: { restartVisit: 6 },
        routes: ['Café rebuilt for a resumed layout', 'Café rebuilt for a dealt start',
            'Café rebuilt for a service on another layout (Spinda\'s tutorial shift, the Weekly Shift)',
            'Café back in its own layout after the Weekly Shift', 'Café rebuilt to watch a party service',
            'Test API → the café in another layout (restaurantRoom)'] },
    { file: 'features/rhythm/scenes/club.scene.ts', calls: { transitionTo: 1, transitionToKey: 1 },
        routes: ['Stadium → Square (party Follow)', 'Stadium → the map it was opened from'] },
    { file: 'features/colosseum/scenes/colosseum.scene.ts', calls: { transitionToKey: 1 },
        routes: ['Colosseum → the map it was opened from'] },
    { file: 'features/dungeon/scenes/dungeon.scene.ts', calls: { transitionTo: 2, transitionToKey: 2, restartVisit: 1 },
        routes: ['Dungeon → Square (every run end)', 'Tutorial → Plot (skip home)', 'Tutorial → Plot (home granted)', 'Tutorial → Beach',
            'Dungeon → Dungeon (a failed load\'s Try again, #6007)'] },
    { file: 'features/multiplayer/services/spar-arena-entry.service.ts', calls: { transitionToLazy: 1 },
        routes: ['Any world scene → Dungeon (a spar starts, lazy chunk)'] },
    { file: 'shell/test-api/test-api.service.ts', calls: { transitionToLazy: 1 },
        routes: ['test API → Dungeon (lazy chunk)'] },
    { file: 'features/dev-tools/services/map-preview.service.ts', calls: { transitionTo: 1 },
        routes: ['Developer map browser → a map'] },
    { file: 'features/town/services/story-stage/story-stage.service.ts', calls: { transitionTo: 1 },
        routes: ['Story stage (the story browser, a scene ledger replay) → a scene'] },
    { file: 'core/scenes/base/base.scene.ts', calls: { transitionToKey: 3, transitionToLazy: 1 },
        routes: ['transitionTo / transitionToLazy → transitionToKey (handOff)', "transitionToLazy's Retry",
            'test reset → Square', 'the curtain\'s way out → Main menu'] },
];

/** Bare Phaser handoffs that do not take the curtain, and why each is right not to. */
const UNCURTAINED: readonly { file: string; method: string; count: number; why: string }[] = [
    { file: 'shell/scenes/boot/boot.scene.ts', method: 'start', count: 1,
        why: 'Boot → Preloader: the pre-boot splash in index.html is up.' },
    { file: 'shell/scenes/preloader/preloader.scene.ts', method: 'start', count: 2,
        why: 'The preloader IS the loading screen; it leaves only once the next screen\'s assets are in.' },
    { file: 'shell/test-api/test-api.service.ts', method: 'start', count: 1,
        why: '__pmdTestApi.showTitleScreen: the title makes its own entrance (OWN_ENTRANCE).' },
    { file: 'features/dev-tools/services/map-preview.service.ts', method: 'restart', count: 1,
        why: 'Developer map browser re-rendering the map it is on.' },
    { file: 'features/town/services/story-stage/story-stage.service.ts', method: 'restart', count: 1,
        why: 'The story stage (the story browser, a scene ledger replay) re-running the scene it is on.' },
    { file: 'core/scenes/base/base.scene.ts', method: 'start', count: 1,
        why: 'transitionToKey itself (stop this scene, then start the target), after beginCurtain.' },
    { file: 'core/scenes/base/base.scene.ts', method: 'restart', count: 3,
        why: 'restartVisit (after beginCurtain), the curtain\'s Retry, and the test API rebuild.' },
    // three.js scenes, not Phaser handoffs: their hosts show their own loading state.
    { file: 'features/colosseum/view-3d/colosseum-3d-view.component.ts', method: 'start', count: 1, why: 'three.js render loop.' },
    { file: 'features/fishing/view-3d/lakeside-view.component.ts', method: 'start', count: 1, why: 'three.js render loop.' },
];

/** Every non-spec `.ts` under `src/app`, as a path relative to it. */
function sourceFiles(): string[] {
    const app = join(appRoot, 'src/app');
    return appSourceFiles('src/app', { extensions: ['.ts'] }).map(file => relative(app, file).split('\\').join('/'));
}

/** Source with comments removed: prose naming a call is not a call. */
function code(file: string): string {
    return appSourceText(join(appRoot, 'src/app', file))
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/[^\n]*/g, '');
}

function count(text: string, pattern: RegExp): Map<string, number> {
    const found = new Map<string, number>();
    for (const match of text.matchAll(pattern)) found.set(match[1], (found.get(match[1]) ?? 0) + 1);
    return found;
}

describe('every scene handoff goes through the loading curtain', () => {
    const files = sourceFiles();

    it('HANDOFFS lists every transitionTo / transitionToKey / transitionToLazy / restartVisit call', () => {
        const calls = /\.(transitionTo|transitionToKey|transitionToLazy|restartVisit)\(/g;
        const scanned: Record<string, Record<string, number>> = {};
        for (const file of files) {
            const found = count(code(file), calls);
            if (found.size) scanned[file] = Object.fromEntries([...found].sort());
        }
        const listed = Object.fromEntries(HANDOFFS.map(row =>
            [row.file, Object.fromEntries(Object.entries(row.calls).sort())]));
        expect(scanned).toEqual(listed);
    });

    it('a bare Phaser handoff exists only where UNCURTAINED says why', () => {
        const raw = /\.scene\.(start|transition|restart|switch|run|launch)\(/g;
        const scanned: string[] = [];
        for (const file of files) {
            for (const [method, n] of count(code(file), raw)) scanned.push(`${file} ${method} ×${n}`);
        }
        expect(scanned.sort()).toEqual(UNCURTAINED.map(row => `${row.file} ${row.method} ×${row.count}`).sort());
    });

    it('names every place in all three packs, and decides every scene', () => {
        expect(Object.keys(LOADING_PLACE_KEYS).sort()).toEqual(Object.values(Scenes).sort());
        for (const lang of ['en', 'es', 'ja']) {
            const pack = JSON.parse(readFileSync(join(appRoot, 'public/i18n', `${lang}.json`), 'utf8'));
            for (const key of Object.values(LOADING_PLACE_KEYS).filter((k): k is string => !!k)) {
                const value = key.split('.').reduce((node, part) => node?.[part], pack);
                expect(typeof value, `${lang}: ${key}`).toBe('string');
            }
        }
    });

    it('titles a Friend Area by its own name, and an unnamed one generically', () => {
        expect(loadingTitleFor(Scenes.Zone, { slug: 'eos-d19p11a-png-878' }))
            .toEqual({ place: { key: 'zone.eos.dark-hill-entrance' } });
        expect(loadingTitleFor(Scenes.Zone, { slug: 'eos-d31p41a-png-878' }))
            .toEqual({ place: { key: 'story.loading.place.zone' } });
        expect(loadingTitleFor(Scenes.MainMenu)).toBeNull();
    });
});

class Room extends BaseScene {
    creation: Promise<void> = Promise.resolve();
    constructor(key: string) { super({ key }); }
    protected override onCreate(): Promise<void> { return this.creation; }
    go(target: string, data?: object): void { this.transitionToKey(target, data); }
    rebuild(data?: object): void { this.restartVisit(data); }
}

class OwnCurtain extends Room {
    protected override readonly liftsOwnCurtain = true;
}

describe('BaseScene puts the curtain down and the target lifts it', () => {
    let loading: SceneLoadingService;
    let restarts: { key: string; data?: object }[];

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
        vi.stubGlobal('matchMedia', () => ({ matches: false }));
        TestBed.configureTestingModule({ providers: [{ provide: CONNECTION_HEALTH, useValue: signal('good') }] });
        loading = TestBed.inject(SceneLoadingService);
        restarts = [];
    });

    afterEach(() => {
        loading.clear();
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    /** A registered scene that is neither running nor on its way in. */
const idle = { sys: { isActive: () => false, isTransitioning: () => false, settings: {} } };

/** The doors these tests open: a fresh catalog a test fills with its own chunk. */
    let catalog: SceneCatalog;

    function scene<T extends Room>(Kind: new (key: string) => T, key: string): T {
        catalog = new SceneCatalog();
        const injector = Injector.create({
            providers: [
                { provide: SceneCatalog, useValue: catalog },
                { provide: SceneLoadingService, useValue: loading },
                { provide: SceneService, useValue: { setCurrentScene: () => {}, getCurrentScene: () => undefined } },
                { provide: InjectableService, useValue: {} },
                { provide: LoggerService, useValue: { info: () => {}, warn: () => {} } },
                { provide: CrashReportService, useValue: { reportRejection: () => () => undefined, captureDegradation: () => undefined } },
            ],
        });
        const made = runInInjectionContext(injector, () => new Kind(key));
        const events = { on: () => {}, off: () => {}, once: () => {}, emit: () => {}, removeAllListeners: () => {} };
        Object.assign(made as unknown as Record<string, unknown>, {
            events,
            load: { on: () => {}, off: () => {}, state: 0 },
            // What a shutdown's sweep touches.
            sound: { stopAll: () => {} },
            tweens: { killAll: () => {} },
            time: { removeAllEvents: () => {} },
            children: { removeAll: () => {} },
            game: { scene: { getScene: (k: string) => ({ scene: { restart: (data?: object) => restarts.push({ key: k, data }) } }) } },
            scene: {
                key,
                start: vi.fn(),
                restart: vi.fn(),
                // A target that is registered and not running: the handoff is made.
                manager: { getScene: () => idle, moveAbove: () => {} },
            },
        });
        return made;
    }

    it('a handoff puts the curtain down, titled, with Retry restarting the target', () => {
        scene(Room, Scenes.HubWorld).go(Scenes.DistrictNorth, { from: 'north' });
        expect(loading.curtain()).toMatchObject({
            target: Scenes.DistrictNorth,
            title: { place: { key: 'story.loading.place.north' } },
            canRetry: true,
            canExit: true,
        });
        loading.retry();
        expect(restarts).toEqual([{ key: Scenes.DistrictNorth, data: { from: 'north' } }]);
    });

    it('a handoff with no data hands Phaser an empty object, never undefined, and Retry the same', () => {
        // Phaser's Systems.start keeps the LAST entry's data when given none:
        // the square's plea opened the beach as the map browser's preview.
        const hub = scene(Room, Scenes.HubWorld);
        hub.go(Scenes.BeachIntro);
        const start = (hub as unknown as { scene: { start: { mock: { calls: [string, unknown][] } } } })
            .scene.start;
        expect(start.mock.calls[0]).toEqual([Scenes.BeachIntro, {}]);
        loading.retry();
        expect(restarts).toEqual([{ key: Scenes.BeachIntro, data: {} }]);
    });

    it('the target lifts it once its onCreate settles, not before', async () => {
        scene(Room, Scenes.HubWorld).go(Scenes.Plot);
        const plot = scene(Room, Scenes.Plot);
        let finish!: () => void;
        plot.creation = new Promise(resolve => { finish = resolve; });
        plot.create();
        await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.indicatorAfterMs);
        expect(loading.status()).toBe('loading');
        finish();
        // The place's name holds its reading time (the load counted toward
        // it), then the curtain fades.
        await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.placeTitleHoldMs - BALANCE.sceneLoading.indicatorAfterMs - 1);
        expect(loading.curtain()?.revealing).toBe(false);
        await vi.advanceTimersByTimeAsync(1 + BALANCE.sceneLoading.fadeInMs);
        expect(loading.curtain()).toBeNull();
        expect(loading.log.at(-1)).toMatchObject({ target: Scenes.Plot, outcome: 'arrived' });
    });

    it('a target whose build throws offers Retry at once', async () => {
        scene(Room, Scenes.HubWorld).go(Scenes.Club);
        const club = scene(Room, Scenes.Club);
        club.creation = Promise.reject(new Error('sheet 404'));
        club.create();
        // The rejection still reaches the crash report the way it always did.
        await expect((club as unknown as { debugCreation: Promise<void> }).debugCreation).rejects.toThrow('sheet 404');
        expect(loading.status()).toBe('stalled');
    });

    it('a rebuilt room is a plain curtain, lifted by its own create', async () => {
        const cafe = scene(Room, Scenes.Restaurant);
        cafe.rebuild({ blueprintId: 'b' });
        expect(loading.curtain()).toMatchObject({ target: Scenes.Restaurant, title: null });
        cafe.create();
        await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.fadeInMs);
        expect(loading.curtain()).toBeNull();
    });

    it('Square → Dungeon: the curtain is down before the chunk is fetched, then the dungeon lifts it per floor', async () => {
        const hub = scene(Room, Scenes.HubWorld);
        const transition = (hub as unknown as { scene: { start: ReturnType<typeof vi.fn> } }).scene.start;
        // Phaser's registration is not this test's subject: the class lands
        // on a manager that already holds the key.
        Object.assign(hub.scene, { get: () => ({}) });
        let arrive!: (kind: typeof Room) => void;
        const load = vi.fn(() => new Promise<typeof Room>(resolve => { arrive = resolve; }));
        catalog.register({ [Scenes.Dungeon]: { load } });
        const going = hub.transitionToLazy(Scenes.Dungeon);
        // Untitled (the floor card is the title) and retryable: no floor has
        // been built, so fetching the chunk again is safe.
        expect(loading.curtain()).toMatchObject({ target: Scenes.Dungeon, title: null, canRetry: true, canExit: true });
        await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.coverMs);
        expect(load).toHaveBeenCalledOnce();
        expect(transition).not.toHaveBeenCalled();
        arrive(Room);
        await going;
        // The handoff: the dungeon's own curtain, which never offers Retry,
        // because its create starts a run.
        expect(transition).toHaveBeenCalledOnce();
        expect(loading.curtain()).toMatchObject({ target: Scenes.Dungeon, canRetry: false, canExit: true });
        scene(OwnCurtain, Scenes.Dungeon).create();
        await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.fadeInMs);
        expect(loading.curtain()).toMatchObject({ target: Scenes.Dungeon, revealing: false });
    });

    it('Square → Dungeon: a chunk that fails offers Retry, and Retry fetches it again from the square', async () => {
        const hub = scene(Room, Scenes.HubWorld);
        const handoff = vi.spyOn(hub as unknown as { handOff(): Promise<void> }, 'handOff').mockResolvedValue();
        const load = vi.fn<() => Promise<typeof Room>>()
            .mockRejectedValueOnce(new Error('chunk 503'))
            .mockResolvedValueOnce(Room);
        catalog.register({ [Scenes.Dungeon]: { load } });
        await hub.transitionToLazy(Scenes.Dungeon).catch(() => undefined);
        expect(loading.status()).toBe('stalled');
        expect(handoff).not.toHaveBeenCalled();
        loading.retry();
        await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.coverMs);
        expect(load).toHaveBeenCalledTimes(2);
        expect(handoff).toHaveBeenCalledOnce();
    });

    it('a handoff Phaser refuses takes its curtain back up, unless the target is still building', () => {
        const hub = scene(Room, Scenes.HubWorld);
        const plot = scene(Room, Scenes.Plot);
        // Refused the way Phaser's transition was: the target reads as on
        // its way in already.
        const refuse = (from: Room, live: Room) => {
            Object.assign(live, { sys: { isActive: () => false, isTransitioning: () => true, settings: {} } });
            Object.assign(from.scene, { manager: { getScene: () => live, moveAbove: () => {} } });
        };
        refuse(hub, plot);
        hub.go(Scenes.Plot);
        expect(loading.curtain()).toBeNull();

        // The plot is mid-build (init ran, its create has not settled):
        // its own arrival will lift the curtain, so the refusal leaves it.
        plot.init();
        hub.go(Scenes.Plot);
        expect(loading.curtain()).toMatchObject({ target: Scenes.Plot });
    });

    it('a door fades the room out under the curtain while its chunk downloads, then hands off', async () => {
        const grounds = scene(Room, Scenes.DistrictNorth);
        const handoff = vi.spyOn(grounds as unknown as { handOff(): Promise<void> }, 'handOff').mockResolvedValue();
        catalog.register({ [Scenes.Restaurant]: { load: async () => Room } });
        const going = grounds.transitionToLazy(Scenes.Restaurant);
        expect(loading.curtain()).toMatchObject({ target: Scenes.Restaurant, coverMs: BALANCE.sceneLoading.coverMs });
        await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.coverMs - 1);
        expect(handoff).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        await going;
        expect(handoff).toHaveBeenCalledOnce();
    });

    it('a door whose chunk is still coming when the player picks Main menu never hands off', async () => {
        const grounds = scene(Room, Scenes.DistrictNorth);
        const handoff = vi.spyOn(grounds as unknown as { handOff(): Promise<void> }, 'handOff').mockResolvedValue();
        let arrive!: (kind: typeof Room) => void;
        catalog.register({ [Scenes.Club]: { load: () => new Promise<typeof Room>(resolve => { arrive = resolve; }) } });
        const going = grounds.transitionToLazy(Scenes.Club);
        await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.timeLimitMs - 1);
        loading.clear(); // what Main menu does before its own handoff
        arrive(Room);
        await going;
        expect(handoff).not.toHaveBeenCalled();
    });

    it('a door whose chunk never lands is given up at the time limit: no curtain, no late handoff', async () => {
        const grounds = scene(Room, Scenes.DistrictNorth);
        const handoff = vi.spyOn(grounds as unknown as { handOff(): Promise<void> }, 'handOff').mockResolvedValue();
        let arrive!: (kind: typeof Room) => void;
        catalog.register({ [Scenes.Club]: { load: () => new Promise<typeof Room>(resolve => { arrive = resolve; }) } });
        const going = grounds.transitionToLazy(Scenes.Club);
        await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.timeLimitMs);
        expect(loading.curtain()).toBeNull();
        arrive(Room);
        await going;
        expect(handoff).not.toHaveBeenCalled();
    });

    it('a scene still building at the time limit gets the screen (the Colosseum resuming a bout)', async () => {
        scene(Room, Scenes.DistrictNorth).go(Scenes.Colosseum);
        const arena = scene(Room, Scenes.Colosseum);
        arena.creation = new Promise(() => {}); // the bout never ends
        arena.init();
        arena.create();
        await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.timeLimitMs + BALANCE.sceneLoading.fadeInMs);
        expect(loading.curtain()).toBeNull();
    });

    it('a scene that leaves before arriving takes its curtain with it; a rebuild keeps the new one', () => {
        scene(Room, Scenes.HubWorld).go(Scenes.Plot);
        const plot = scene(Room, Scenes.Plot);
        plot.init();
        (plot as unknown as { handleShutdown(): void }).handleShutdown();
        expect(loading.curtain()).toBeNull();

        const cafe = scene(Room, Scenes.Restaurant);
        scene(Room, Scenes.DistrictNorth).go(Scenes.Restaurant);
        cafe.init();
        cafe.rebuild({ blueprintId: 'b' });
        (cafe as unknown as { handleShutdown(): void }).handleShutdown();
        expect(loading.curtain()).toMatchObject({ target: Scenes.Restaurant });
    });

    describe('leaving a run for the square (zosma-party, CI 40824308230)', () => {
        /** What the square's entry flow waits on before it opens anything. */
        const settled = () => {
            let done = false;
            void loading.whenClear(Scenes.HubWorld).then(() => { done = true; });
            return () => done;
        };
        /** The walker's input as the e2e reads it: nothing over the square, nothing waiting. */
        const inputRestored = () => loading.curtain() === null && loading.status() === null;

        function leaveRun() {
            const dungeon = scene(OwnCurtain, Scenes.Dungeon);
            dungeon.init();
            dungeon.go(Scenes.HubWorld, { from: 'dungeon' });
            const square = scene(Room, Scenes.HubWorld);
            square.init();
            // The floor's own teardown comes after the square inits, as in
            // a Phaser transition; it must not touch the square's curtain.
            (dungeon as unknown as { handleShutdown(): void }).handleShutdown();
            return square;
        }

        it('success: the square arrives, the curtain lifts, and only then does the entry flow go on', async () => {
            const square = leaveRun();
            const entry = settled();
            expect(loading.curtain()).toMatchObject({ target: Scenes.HubWorld });
            square.create();
            await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.placeTitleHoldMs - 1);
            expect(entry()).toBe(false);
            await vi.advanceTimersByTimeAsync(1 + BALANCE.sceneLoading.fadeInMs);
            expect(entry()).toBe(true);
            expect(inputRestored()).toBe(true);
        });

        it('timeout: a square whose create never settles still gets its input at the time limit', async () => {
            const square = leaveRun();
            square.creation = new Promise(() => {});
            const entry = settled();
            square.create();
            await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.timeLimitMs + BALANCE.sceneLoading.fadeInMs);
            expect(entry()).toBe(true);
            expect(inputRestored()).toBe(true);
        });

        it('timeout: a square whose camera is still shut keeps the card, never a black picture', async () => {
            const square = leaveRun();
            Object.assign(square, { cameras: { main: { alpha: 0 } } });
            let built!: () => void;
            square.creation = new Promise(resolve => { built = resolve; });
            square.create();
            await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.timeLimitMs);
            expect(loading.status()).toBe('stalled');
            expect(loading.curtain()).toMatchObject({ target: Scenes.HubWorld, canRetry: true, revealing: false });
            // The last file came after all: the card lifts by itself.
            built();
            await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.fadeInMs);
            expect(inputRestored()).toBe(true);
        });

        it('timeout: a square still in its preload keeps the card: the floor behind it is gone', async () => {
            leaveRun();
            await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.timeLimitMs);
            expect(loading.status()).toBe('stalled');
        });

        it('failure: a square that throws offers Try again, and the curtain still clears at the limit', async () => {
            const square = leaveRun();
            square.creation = Promise.reject(new Error('square map 404'));
            const entry = settled();
            square.create();
            await expect((square as unknown as { debugCreation: Promise<void> }).debugCreation).rejects.toThrow();
            expect(loading.status()).toBe('stalled');
            await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.timeLimitMs + BALANCE.sceneLoading.fadeInMs);
            expect(entry()).toBe(true);
            expect(inputRestored()).toBe(true);
        });

        it('retry: Try again restarts the square and its arrival clears the curtain', async () => {
            const square = leaveRun();
            square.creation = Promise.reject(new Error('square map 404'));
            square.create();
            await expect((square as unknown as { debugCreation: Promise<void> }).debugCreation).rejects.toThrow();
            loading.retry();
            expect(restarts).toEqual([{ key: Scenes.HubWorld, data: { from: 'dungeon' } }]);
            square.creation = Promise.resolve();
            square.init();
            const entry = settled();
            square.create();
            await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.placeTitleHoldMs + BALANCE.sceneLoading.fadeInMs);
            expect(entry()).toBe(true);
            expect(inputRestored()).toBe(true);
        });

        it('a handoff Phaser refuses leaves nothing to wait on', () => {
            const dungeon = scene(OwnCurtain, Scenes.Dungeon);
            Object.assign(dungeon.scene, { transition: () => false, manager: { getScene: () => undefined } });
            dungeon.go(Scenes.HubWorld, { from: 'dungeon' });
            const entry = settled();
            return Promise.resolve().then(() => {
                expect(entry()).toBe(true);
                expect(inputRestored()).toBe(true);
            });
        });

        it('the party Follow (P2P or world) walks home by the same handoff, and clears the same way', async () => {
            const stadium = scene(Room, Scenes.Club);
            stadium.go(Scenes.HubWorld, { from: 'club' });
            const square = scene(Room, Scenes.HubWorld);
            square.init();
            const entry = settled();
            square.create();
            await vi.advanceTimersByTimeAsync(BALANCE.sceneLoading.placeTitleHoldMs + BALANCE.sceneLoading.fadeInMs);
            expect(entry()).toBe(true);
            expect(inputRestored()).toBe(true);
        });
    });

    it('the title screen makes its own entrance', () => {
        expect(OWN_ENTRANCE.has(Scenes.Title)).toBe(true);
        scene(Room, Scenes.Intro).go(Scenes.Title, { fadeFrom: 'white' });
        expect(loading.curtain()).toBeNull();
    });
});
