import { afterAll, describe, expect, it, vi } from 'vitest';
import Phaser from 'phaser';
vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());

import { LibGamepadButton } from '@singularity/ngx-ui';
import { Subject } from 'rxjs';
import { LuminousSpringDialogComponent } from '../../ui/dialog/luminous-spring-dialog/luminous-spring-dialog.component';
import { BULLETIN_BOARD_DIALOG } from '../../../../core/dialogs/bulletin-board.dialog';
import { EVENSONG_LAMPS, EVENSONG_MAP, HALFTURN_MAP, HARROWFIELD_MAP, LASTLIGHT_MAP, OBSERVATORY_MAP, SALTLIGHT_MAP, SKYREACH_MAP, regionZoneId, type RegionMapDef } from './region-maps';
import { NOTICE_BOARD_KEY } from '../../../../core/scenes/district-kit/notice-board-prop';
import { Scenes } from '../../../../shared/enums/scenes';
import type { DistrictStationDef } from '../../../../core/scenes/district-kit/district-stations';
import { fakeGamepad } from '../../../../../testing/fake-gamepad';
import {
    EvensongScene,
    HalfturnScene,
    HarrowfieldScene,
    LastlightScene,
    ObservatoryScene,
    SaltlightScene,
    SkyreachStepsScene,
} from './region.scene';

/** The pad as the scene polls it (jsdom has no Gamepad API): X held while `pad.padX` is. */
const pad = { padX: false };
Object.defineProperty(navigator, 'getGamepads', {
    configurable: true,
    value: () => [fakeGamepad(pad.padX ? { [LibGamepadButton.X]: 1 } : {})],
});
// Files share a worker (`isolate: false`): a pad left on `navigator` keeps the
// next spec's frame loop polling (dialog-page-input.service.spec, 2026-12-21).
afterAll(() => {
    Reflect.deleteProperty(navigator, 'getGamepads');
});

/**
 * The region maps hear the interact press (owner 2026-11-04: "none of the
 * pokemon are talking when I try to interact with them, or the brass
 * telescope"). The prompt is the base class's and showed; the E / Space /
 * pad X listener is opt-in (`installStationInput`) and no region installed
 * it, so every press went nowhere. Driven on the real `onDistrictCreate`
 * of every region, through the real listener, to the walk-up resolver.
 */
const REGIONS = [
    ['Saltlight', SaltlightScene],
    ['Skyreach Steps', SkyreachStepsScene],
    ['Halfturn', HalfturnScene],
    ['the Observatory', ObservatoryScene],
    ['Harrowfield', HarrowfieldScene],
    ['Lastlight', LastlightScene],
    ['Evensong', EvensongScene],
] as const;

/** A glow image as `LampLightLayer` drives it: every setter chains. */
function glowStub() {
    const glow: Record<string, unknown> = { visible: false, alpha: 0 };
    for (const name of ['setBlendMode', 'setDepth', 'setScale', 'destroy']) glow[name] = vi.fn(() => glow);
    glow['setAlpha'] = vi.fn((alpha: number) => Object.assign(glow, { alpha }));
    glow['setVisible'] = vi.fn((visible: boolean) => Object.assign(glow, { visible }));
    return glow;
}

function region(ctor: (typeof REGIONS)[number][1]) {
    const keyboard = new Phaser.Events.EventEmitter();
    const events = new Phaser.Events.EventEmitter();
    const interact = vi.fn();
    const createStations = vi.fn(async () => {});
    const scene = Object.assign(Object.create(ctor.prototype) as object, {
        input: { keyboard },
        createStations,
        events,
        // The lit-lamp regions read a beat and bail once the visit is over.
        storyState: { hasBeat: async () => false },
        scene: { isActive: () => false },
        dialogService: { hasOpenDialogs: () => false },
        hubMenu: { open: () => false },
        worldMap: { isOpen: () => false },
        interactWithNearestStation: interact,
        // The end of a visit is BaseScene's own shutdown, which takes off the
        // frame listeners (`onFrame`); the rest of the teardown is not the
        // subject here.
        busSubscriptions: [],
        logger: { info: () => {} },
        onShutdown: () => {},
        cleanupScene: () => {},
    }) as unknown as { onDistrictCreate(): Promise<void>; handleShutdown(): void };
    return { scene, keyboard, events, interact, createStations };
}

describe('region maps: the interact press reaches the walk-up', () => {
    it.each(REGIONS)('%s hears E and Space', async (_name, ctor) => {
        const { scene, keyboard, interact } = region(ctor);
        await scene.onDistrictCreate();
        keyboard.emit('keydown-E', { repeat: false });
        keyboard.emit('keydown-SPACE', { repeat: false });
        expect(interact).toHaveBeenCalledTimes(2);
        // A held key's auto-repeat is not a second press.
        keyboard.emit('keydown-E', { repeat: true });
        expect(interact).toHaveBeenCalledTimes(2);
    });

    it.each(REGIONS)('%s hears the pad X on its edge, not a press held in from the gate', async (_name, ctor) => {
        const { scene, events, interact } = region(ctor);
        pad.padX = true;
        await scene.onDistrictCreate();
        events.emit('update');
        expect(interact).not.toHaveBeenCalled();
        pad.padX = false;
        events.emit('update');
        pad.padX = true;
        events.emit('update');
        expect(interact).toHaveBeenCalledTimes(1);
        pad.padX = false;
    });

    // The board's prop, the trailhead's signpost and the Spring's keeper
    // are staged by `createStations`, which no region called before #6491.
    it.each(REGIONS)('%s stages its stations', async (_name, ctor) => {
        const { scene, createStations } = region(ctor);
        await scene.onDistrictCreate();
        expect(createStations).toHaveBeenCalledTimes(1);
    });

    it('stops listening when the visit ends', async () => {
        const { scene, events, interact } = region(ObservatoryScene);
        await scene.onDistrictCreate();
        scene.handleShutdown();
        pad.padX = false;
        events.emit('update');
        pad.padX = true;
        events.emit('update');
        pad.padX = false;
        expect(interact).not.toHaveBeenCalled();
    });
});

/**
 * A region's own Luminous Spring (Discord 2026-12-10, epic #84): the station
 * on Saltlight, Skyreach and Harrowfield, and the dialog it opens is told
 * which region it is in, so that region's forms are on offer there.
 */
describe('region maps: the regional Luminous Spring', () => {
    function springScene(map: RegionMapDef) {
        const closed = new Subject<void>();
        const open = vi.fn(() => ({ closed }));
        const scene = Object.assign(Object.create(HalfturnScene.prototype) as object, {
            region: map,
            dialogBusy: false,
            dialogService: { open },
        }) as unknown as {
            districtStations(): readonly { key: string; npcName?: string }[];
            openStation(key: string): Promise<void>;
            dialogBusy: boolean;
        };
        return { scene, open, closed };
    }

    it.each([
        ['Saltlight', SALTLIGHT_MAP, 'Primarina'],
        ['Skyreach Steps', SKYREACH_MAP, 'Wyrdeer'],
        ['Harrowfield', HARROWFIELD_MAP, 'Eldegoss'],
    ] as const)('%s keeps one, and opens the Spring told its region', async (_name, map, keeper) => {
        const { scene, open, closed } = springScene(map);
        expect(scene.districtStations().map(station => [station.key, station.npcName])).toEqual([['spring', keeper], ['board', undefined], ['trailhead', undefined]]);
        await scene.openStation('spring');
        expect(open).toHaveBeenCalledWith(LuminousSpringDialogComponent, { data: { regionId: map.regionId } });
        // The map holds every other walk-up until the dialog closes.
        expect(scene.dialogBusy).toBe(true);
        closed.next();
        await Promise.resolve();
        expect(scene.dialogBusy).toBe(false);
    });

    it('Halfturn keeps none, and opens nothing for a key it does not have', async () => {
        const halfturn = springScene(HALFTURN_MAP);
        expect(halfturn.scene.districtStations().map(station => station.key)).toEqual(['board', 'trailhead']);
        await halfturn.scene.openStation('spring');
        expect(halfturn.open).not.toHaveBeenCalled();
        const saltlight = springScene(SALTLIGHT_MAP);
        await saltlight.scene.openStation('pond');
        expect(saltlight.open).not.toHaveBeenCalled();
    });
});

/**
 * A region's notice board (doc 68 §5): a station on every map, beside the
 * Spring's where there is one. The bulletin board it opens is told the
 * region, so only that region's postings are on it; Lastlight's is Kirlia's
 * own (doc 71 §15 item 16), told which board it is instead.
 */
describe("region maps: the region's notice board", () => {
    function boardScene(map: RegionMapDef) {
        const closed = new Subject<void>();
        const open = vi.fn(() => ({ closed }));
        const openDialog = vi.fn(() => ({ closed }));
        const scene = Object.assign(Object.create(LastlightScene.prototype) as object, {
            region: map,
            dialogBusy: false,
            dialogService: { open, openDialog },
        }) as unknown as {
            districtStations(): readonly { key: string; anchor: string }[];
            openStation(key: string): Promise<void>;
            dialogBusy: boolean;
        };
        return { scene, open, openDialog, closed };
    }

    it('Lastlight keeps one on its painted board, and opens the bulletin board as Lastlight\'s', async () => {
        const { scene, open, openDialog, closed } = boardScene(LASTLIGHT_MAP);
        expect(scene.districtStations().map(station => [station.key, station.anchor])).toEqual([
            ['board', 'board'],
            ['trailhead', 'trailhead'],
        ]);
        await scene.openStation('board');
        expect(openDialog).toHaveBeenCalledWith(BULLETIN_BOARD_DIALOG, { data: { board: 'lastlight' } });
        expect(open).not.toHaveBeenCalled();
        // The map holds every other walk-up until the board closes.
        expect(scene.dialogBusy).toBe(true);
        closed.next();
        await Promise.resolve();
        expect(scene.dialogBusy).toBe(false);
    });

    it.each([
        ['Saltlight', SALTLIGHT_MAP, ['spring', 'board', 'trailhead']],
        ['Skyreach Steps', SKYREACH_MAP, ['spring', 'board', 'trailhead']],
        ['Halfturn', HALFTURN_MAP, ['board', 'trailhead']],
        ['the Observatory', OBSERVATORY_MAP, ['board', 'trailhead']],
        ['Harrowfield', HARROWFIELD_MAP, ['spring', 'board', 'trailhead']],
    ] as const)("%s keeps one, and opens the bulletin board on the region's postings", async (_name, map, keys) => {
        const { scene, open, openDialog, closed } = boardScene(map);
        expect(scene.districtStations().map(station => station.key)).toEqual(keys);
        await scene.openStation('board');
        expect(openDialog).toHaveBeenCalledWith(BULLETIN_BOARD_DIALOG, { data: { regionId: map.regionId } });
        expect(open).not.toHaveBeenCalled();
        expect(scene.dialogBusy).toBe(true);
        closed.next();
        await Promise.resolve();
        expect(scene.dialogBusy).toBe(false);
    });
});

/**
 * The shared notice-board prop (`notice-board-prop.ts`) stands on a region's
 * board unless the painting already shows one (Lastlight's), and its sheet
 * is only asked for where it is stood.
 */
describe('region maps: the board prop', () => {
    function propScene(map: RegionMapDef) {
        const image = { setOrigin: vi.fn(), setDisplaySize: vi.fn(), setDepth: vi.fn() };
        for (const fn of Object.values(image)) fn.mockReturnValue(image);
        const add = { image: vi.fn(() => image), ellipse: vi.fn() };
        const loadImage = vi.fn();
        const registerLightingArt = vi.fn();
        const scene = Object.assign(Object.create(SaltlightScene.prototype) as object, {
            region: map,
            add,
            textures: { exists: () => true },
            load: { image: loadImage },
            assetService: { getAssetUrl: (path: string) => `cdn/${path}` },
            registerLightingArt,
        }) as unknown as {
            districtStations(): readonly DistrictStationDef[];
            onDistrictPreload(): void;
            decorateStation(station: DistrictStationDef, point: { x: number; y: number }): void;
        };
        const board = scene.districtStations().find(station => station.key === 'board')!;
        return { scene, board, add, loadImage, registerLightingArt, image };
    }

    it('stands the prop on a region whose painting has no board, lit as an actor', () => {
        const { scene, board, add, loadImage, registerLightingArt, image } = propScene(HALFTURN_MAP);
        scene.onDistrictPreload();
        expect(loadImage).toHaveBeenCalledWith(NOTICE_BOARD_KEY, `cdn/objects/${NOTICE_BOARD_KEY}.png`);
        expect(loadImage).toHaveBeenCalledWith('Sign.None', 'cdn/objects/Sign.None.png');
        scene.decorateStation(board, { x: 224, y: 196 });
        expect(add.image).toHaveBeenCalledWith(224, 196, NOTICE_BOARD_KEY);
        expect(registerLightingArt).toHaveBeenCalledWith({ sprite: image, kind: 'actor' });
    });

    it('stands none on a painted board, and loads no sheet for it', () => {
        const { scene, board, add, loadImage, registerLightingArt } = propScene(LASTLIGHT_MAP);
        scene.onDistrictPreload();
        scene.decorateStation(board, { x: 183, y: 112 });
        expect(loadImage).not.toHaveBeenCalledWith(NOTICE_BOARD_KEY, expect.anything());
        expect(add.image).not.toHaveBeenCalled();
        expect(registerLightingArt).not.toHaveBeenCalled();
    });
});

/**
 * A region map's own gate (doc 68 §5, `set-out-handoff.ts`): it opens Set Out
 * Exploring on a focus and starts nothing itself. A run is carried to the
 * square, which takes it on the gate's one path; a visit to another region
 * goes straight there; this region, or backing out, leaves the player be.
 */
describe("region maps: the region's gate hands its choice to the square", () => {
    function gateScene(answer: unknown, { open = false, active = true } = {}) {
        const openGate = vi.fn(async () => answer);
        const transitionTo = vi.fn(async () => undefined);
        const transitionToLazy = vi.fn(async () => undefined);
        const scene = Object.assign(Object.create(SaltlightScene.prototype) as object, {
            region: SALTLIGHT_MAP,
            dialogBusy: false,
            scene: { key: SALTLIGHT_MAP.descriptor.key, isActive: () => active },
            worldMap: { isOpen: () => open, openGate },
            transitionTo,
            transitionToLazy,
        }) as unknown as { openRegionGate(focus: string): Promise<void>; dialogBusy: boolean };
        return { scene, openGate, transitionTo, transitionToLazy };
    }

    const place = { id: 'surrounded-sea', name: 'Surrounded Sea' };

    it('opens the gate on the focus, and carries a run to the square', async () => {
        const { scene, openGate, transitionTo, transitionToLazy } = gateScene(place);
        const pending = scene.openRegionGate('surrounded-sea');
        // Every other walk-up waits while the gate is up.
        expect(scene.dialogBusy).toBe(true);
        await pending;
        expect(openGate).toHaveBeenCalledWith({ focus: 'surrounded-sea' });
        expect(scene.dialogBusy).toBe(false);
        expect(transitionTo).toHaveBeenCalledWith(Scenes.HubWorld, { from: 'region', setOut: place });
        expect(transitionToLazy).not.toHaveBeenCalled();
    });

    it('walks straight to another region on a Visit, and stays for its own', async () => {
        const elsewhere = gateScene({ kind: 'visit', regionId: SKYREACH_MAP.regionId, sceneKey: SKYREACH_MAP.descriptor.key });
        await elsewhere.scene.openRegionGate(SALTLIGHT_MAP.regionId);
        expect(elsewhere.transitionToLazy).toHaveBeenCalledWith(SKYREACH_MAP.descriptor.key, { from: 'gate' });
        expect(elsewhere.transitionTo).not.toHaveBeenCalled();

        const here = gateScene({ kind: 'visit', regionId: SALTLIGHT_MAP.regionId, sceneKey: SALTLIGHT_MAP.descriptor.key });
        await here.scene.openRegionGate(SALTLIGHT_MAP.regionId);
        expect(here.transitionTo).not.toHaveBeenCalled();
        expect(here.transitionToLazy).not.toHaveBeenCalled();
    });

    it('does nothing when backed out of, when the visit ended first, or when the gate is already up', async () => {
        const backedOut = gateScene(undefined);
        await backedOut.scene.openRegionGate('surrounded-sea');
        expect(backedOut.transitionTo).not.toHaveBeenCalled();
        expect(backedOut.scene.dialogBusy).toBe(false);

        const gone = gateScene(place, { active: false });
        await gone.scene.openRegionGate('surrounded-sea');
        expect(gone.transitionTo).not.toHaveBeenCalled();

        const alreadyUp = gateScene(place, { open: true });
        await alreadyUp.scene.openRegionGate('surrounded-sea');
        expect(alreadyUp.openGate).not.toHaveBeenCalled();
    });
});

/**
 * The trailhead (doc 68 §5's doors, as one per map: operator 2026-12-14): a
 * signpost whose press opens Set Out Exploring on this region, every one of
 * its dungeons listed there.
 */
describe("region maps: the region's trailhead", () => {
    function trailScene(map: RegionMapDef, { signLoaded = true } = {}) {
        const image = { displayHeight: 24, y: 0, setDepth: vi.fn() };
        image.setDepth.mockReturnValue(image);
        const add = { image: vi.fn((_x: number, y: number) => Object.assign(image, { y })) };
        const registerLightingArt = vi.fn();
        const openRegionGate = vi.fn(async () => undefined);
        const scene = Object.assign(Object.create(HarrowfieldScene.prototype) as object, {
            region: map,
            add,
            textures: { exists: () => signLoaded },
            registerLightingArt,
            openRegionGate,
            crashReports: { reportRejection: () => () => undefined },
        }) as unknown as {
            districtStations(): readonly DistrictStationDef[];
            decorateStation(station: DistrictStationDef, point: { x: number; y: number }): void;
            openStation(key: string): Promise<void>;
        };
        const trailhead = scene.districtStations().find(station => station.key === 'trailhead')!;
        return { scene, trailhead, add, registerLightingArt, openRegionGate, image };
    }

    it.each([SALTLIGHT_MAP, SKYREACH_MAP, HALFTURN_MAP, OBSERVATORY_MAP, HARROWFIELD_MAP, LASTLIGHT_MAP])(
        '$regionId opens the gate on the region',
        async map => {
            const { scene, openRegionGate } = trailScene(map);
            await scene.openStation('trailhead');
            expect(openRegionGate).toHaveBeenCalledWith(map.regionId);
        },
    );

    it('stands a signpost on the point, lit as a surface; none when the sheet never loaded', () => {
        const point = HARROWFIELD_MAP.trailhead!;
        const lit = trailScene(HARROWFIELD_MAP);
        lit.scene.decorateStation(lit.trailhead, point);
        expect(lit.add.image).toHaveBeenCalledWith(point.x, point.y, 'Sign.None');
        expect(lit.registerLightingArt).toHaveBeenCalledWith({ sprite: lit.image, kind: 'surface' });

        const missing = trailScene(HARROWFIELD_MAP, { signLoaded: false });
        missing.scene.decorateStation(missing.trailhead, point);
        expect(missing.add.image).not.toHaveBeenCalled();
        expect(missing.registerLightingArt).not.toHaveBeenCalled();
    });
});

/**
 * Strangers on a region map (doc 68 §5, doc 50 §5.1): the map is its
 * region's Zosma room, so the world's peers in it arrive as `zone` with that
 * region's `zoneId`. `peersHere` keeps exactly those, never a friend area's,
 * the guild hall's or another region's, whoever sent them.
 */
describe('region maps: who is drawn here', () => {
    const peer = (peerId: string, zoneId: string) =>
        ({ peerId, name: peerId, location: 'zone', zoneId, placeKey: zoneId.replace(/^region:/, '') }) as const;

    it.each([
        ['Saltlight', SALTLIGHT_MAP],
        ['Skyreach Steps', SKYREACH_MAP],
        ['Halfturn', HALFTURN_MAP],
        ['the Observatory', OBSERVATORY_MAP],
        ['Harrowfield', HARROWFIELD_MAP],
        ['Lastlight', LASTLIGHT_MAP],
        ['Evensong', EVENSONG_MAP],
    ] as const)('%s draws the strangers in its own room only', (_name, map) => {
        const here = regionZoneId(map.regionId);
        const elsewhere = regionZoneId(map === SALTLIGHT_MAP ? SKYREACH_MAP.regionId : SALTLIGHT_MAP.regionId);
        const everyone = [peer('w-eve', here), peer('w-sam', elsewhere), peer('w-hall', 'guild-hall'), peer('p-bob', here)];
        const asked: string[] = [];
        const scene = Object.assign(Object.create(SaltlightScene.prototype) as object, {
            region: map,
            descriptor: map.descriptor,
            visiblePeersIn: (location: string) => {
                asked.push(location);
                return everyone;
            },
        }) as unknown as { peersHere(): { peerId: string }[] };
        expect(scene.peersHere().map(p => p.peerId)).toEqual(['w-eve', 'p-bob']);
        expect(asked).toEqual(['zone']);
    });
});

/**
 * Evensong (doc 71 A4-7c, #6491): a story place walked like a region map. It
 * keeps no board, trailhead or Spring (no postings, no dungeons), and its
 * lamps, one at each door, are dark by day and lit by dusk, door by door.
 */
describe('Evensong', () => {
    function evensong(duskMix: () => number) {
        const events = new Phaser.Events.EventEmitter();
        const images: ReturnType<typeof glowStub>[] = [];
        const loadImage = vi.fn();
        const scene = Object.assign(Object.create(EvensongScene.prototype) as object, {
            region: EVENSONG_MAP,
            events,
            add: { image: vi.fn(() => { const glow = glowStub(); images.push(glow); return glow; }) },
            textures: { exists: () => true },
            load: { image: loadImage },
            assetService: { getAssetUrl: (path: string) => `cdn/${path}` },
            outdoorLightingFrame: () => ({ duskMix: duskMix() }),
            effectiveReducedMotion: () => true,
            time: { now: 0 },
        }) as unknown as {
            districtStations(): readonly DistrictStationDef[];
            onDistrictPreload(): void;
            onRegionCreate(): Promise<void>;
            openStation(key: string): Promise<void>;
            lampReport(): { lamps: readonly { id: string; lit: boolean; level: number }[] } | null;
        };
        return { scene, events, images, loadImage };
    }

    it('keeps no station, loads no board or signpost sheet, and opens nothing', async () => {
        const { scene, loadImage } = evensong(() => 0);
        expect(scene.districtStations()).toEqual([]);
        scene.onDistrictPreload();
        expect(loadImage).not.toHaveBeenCalled();
        await expect(scene.openStation('board')).resolves.toBeUndefined();
    });

    it('lights its lamps on the town\'s dusk: all dark by day, all lit by full dusk, each at the doors', async () => {
        let dusk = 0;
        const { scene, events } = evensong(() => dusk);
        expect(scene.lampReport()).toBeNull();
        await scene.onRegionCreate();
        const day = scene.lampReport()!;
        expect(day.lamps.map(lamp => lamp.id)).toEqual(EVENSONG_LAMPS.map(lamp => lamp.id));
        expect(day.lamps.every(lamp => !lamp.lit && lamp.level === 0)).toBe(true);
        dusk = 1;
        events.emit('update', 10_000);
        expect(scene.lampReport()!.lamps.every(lamp => lamp.lit && lamp.level > 0)).toBe(true);
        dusk = 0;
        events.emit('update', 20_000);
        expect(scene.lampReport()!.lamps.every(lamp => !lamp.lit)).toBe(true);
    });

    it('takes the lamps down with the visit', async () => {
        const { scene, events, images } = evensong(() => 1);
        await scene.onRegionCreate();
        expect(images.length).toBeGreaterThan(0);
        events.emit('shutdown');
        for (const image of images) expect(image['destroy']).toHaveBeenCalled();
    });
});
