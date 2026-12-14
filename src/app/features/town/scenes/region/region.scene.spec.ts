import { describe, expect, it, vi } from 'vitest';
import Phaser from 'phaser';
vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());

import { LibGamepadButton } from '@singularity/ngx-ui';
import { Subject } from 'rxjs';
import { LuminousSpringDialogComponent } from '../../ui/dialog/luminous-spring-dialog/luminous-spring-dialog.component';
import { BULLETIN_BOARD_DIALOG } from '../../../../core/dialogs/bulletin-board.dialog';
import { HALFTURN_MAP, HARROWFIELD_MAP, LASTLIGHT_MAP, SALTLIGHT_MAP, SKYREACH_MAP, type RegionMapDef } from './region-maps';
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
        expect(scene.districtStations().map(station => [station.key, station.npcName])).toEqual([['spring', keeper]]);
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
        expect(halfturn.scene.districtStations()).toEqual([]);
        await halfturn.scene.openStation('spring');
        expect(halfturn.open).not.toHaveBeenCalled();
        const saltlight = springScene(SALTLIGHT_MAP);
        await saltlight.scene.openStation('pond');
        expect(saltlight.open).not.toHaveBeenCalled();
    });
});

/**
 * Kirlia's board at Lastlight (doc 71 §15 item 16): a station beside the
 * Spring's, and the bulletin board it opens is told which board it is, so
 * only the quests homed there are posted on it.
 */
describe("region maps: a region's own quest board", () => {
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

    it('Lastlight keeps one on its board, and opens the bulletin board as Lastlight\'s', async () => {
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

    it('a region with no board of its own opens nothing for the key', async () => {
        const { scene, open, openDialog } = boardScene(SALTLIGHT_MAP);
        expect(scene.districtStations().map(station => station.key)).toEqual(['spring']);
        await scene.openStation('board');
        expect(openDialog).not.toHaveBeenCalled();
        expect(open).not.toHaveBeenCalled();
        expect(scene.dialogBusy).toBe(false);
    });
});
