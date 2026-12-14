import { describe, expect, it, vi } from 'vitest';
import Phaser from 'phaser';
vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());

import { LibGamepadButton } from '@singularity/ngx-ui';
import { Subject } from 'rxjs';
import { LuminousSpringDialogComponent } from '../../ui/dialog/luminous-spring-dialog/luminous-spring-dialog.component';
import { BULLETIN_BOARD_DIALOG } from '../../../../core/dialogs/bulletin-board.dialog';
import { HALFTURN_MAP, HARROWFIELD_MAP, LASTLIGHT_MAP, OBSERVATORY_MAP, SALTLIGHT_MAP, SKYREACH_MAP, type RegionMapDef } from './region-maps';
import { NOTICE_BOARD_KEY } from '../../../../core/scenes/district-kit/notice-board-prop';
import { Scenes } from '../../../../shared/enums/scenes';
import type { DistrictStationDef } from '../../../../core/scenes/district-kit/district-stations';
import { fakeGamepad } from '../../../../../testing/fake-gamepad';
import {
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
] as const;

function region(ctor: (typeof REGIONS)[number][1]) {
    const keyboard = new Phaser.Events.EventEmitter();
    const events = new Phaser.Events.EventEmitter();
    const interact = vi.fn();
    const scene = Object.assign(Object.create(ctor.prototype) as object, {
        input: { keyboard },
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
    return { scene, keyboard, events, interact };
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
        expect(scene.districtStations().map(station => [station.key, station.npcName])).toEqual([['spring', keeper], ['board', undefined]]);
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
        expect(halfturn.scene.districtStations().map(station => station.key)).toEqual(['board']);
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
        expect(scene.districtStations().map(station => [station.key, station.anchor])).toEqual([['board', 'board']]);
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
        ['Saltlight', SALTLIGHT_MAP, ['spring', 'board']],
        ['Skyreach Steps', SKYREACH_MAP, ['spring', 'board']],
        ['Halfturn', HALFTURN_MAP, ['board']],
        ['the Observatory', OBSERVATORY_MAP, ['board']],
        ['Harrowfield', HARROWFIELD_MAP, ['spring', 'board']],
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
        scene.decorateStation(board, { x: 224, y: 196 });
        expect(add.image).toHaveBeenCalledWith(224, 196, NOTICE_BOARD_KEY);
        expect(registerLightingArt).toHaveBeenCalledWith({ sprite: image, kind: 'actor' });
    });

    it('stands none on a painted board, and loads no sheet for it', () => {
        const { scene, board, add, loadImage, registerLightingArt } = propScene(LASTLIGHT_MAP);
        scene.onDistrictPreload();
        scene.decorateStation(board, { x: 183, y: 112 });
        expect(loadImage).not.toHaveBeenCalled();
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
