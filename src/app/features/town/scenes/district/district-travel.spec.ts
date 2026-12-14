import { describe, expect, it, vi } from 'vitest';
import NORTH from '../../../../../../public/maps/north.json';
import { readDistrictMap, type TiledMapJson } from '../../../../core/scenes/district-kit/district-map';
import { arrivalPoint } from '../../../../core/scenes/district-kit/district-descriptor';
import { Scenes } from '../../../../shared/enums/scenes';
import { PlotScene } from '../../../home/scenes/plot.scene';
import { RestaurantScene } from '../../../restaurant/scenes/restaurant.scene';
import { RegionScene } from '../region/region.scene';
import { HubWorldScene } from '../hub-world/hub-world.scene';
import { GuildGroundsScene } from './guild-grounds.scene';
import { GuildHallScene } from './guild-hall.scene';
import { LandingScene } from './landing.scene';
import { NORTH_DESCRIPTOR } from './guild-grounds-stations';

/**
 * Fast travel, the map's half (`DistrictScene.travelTo`, `town-travel.ts`):
 * the town's own maps take a pick from the Tab menu's Travel page; a stop on
 * another map leaves by a road with no road (`depart`), a stop on this map
 * is a fade in place to the arrival its door already lands on, and every
 * gate a road out has refuses a pick too. Driven through the real methods on
 * a prototype stand-in, as `district-peer-card.spec.ts` is.
 */

const north = readDistrictMap(NORTH as unknown as TiledMapJson);
const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0));

function standIn(proto: object, sceneKey: string, extra: Record<string, unknown> = {}) {
    const reset = vi.fn();
    const sprite = { x: 10, y: 10, body: { reset } };
    const face = vi.fn();
    const depart = vi.fn();
    const fadeIn = vi.fn();
    const centerOn = vi.fn();
    let finishFade: () => void = () => undefined;
    const fadeOut = vi.fn(() => new Promise<void>(resolve => { finishFade = resolve; }));
    const scene = Object.assign(Object.create(proto), {
        scene: { key: sceneKey, isActive: () => true },
        descriptor: NORTH_DESCRIPTOR,
        map: north,
        player: { sprite, inputLocked: false, face },
        departing: false,
        dialogBusy: false,
        cutsceneFlag: false,
        inputHeld: false,
        pendingHandOffs: 0,
        dialogService: { hasOpenDialogs: () => false },
        clickWalkState: { cancel: vi.fn() },
        cameras: { main: { centerOn, fadeIn } },
        crashReports: { reportRejection: () => () => undefined },
        depart,
        fadeOut,
        ...extra,
    });
    const travel = (stopId: string) => (Reflect.get(proto, 'travelTo') as (id: string) => boolean).call(scene, stopId);
    return { scene, travel, depart, fadeOut, finish: () => finishFade(), reset, face, centerOn, fadeIn };
}

describe('DistrictScene.travelTo', () => {
    it('is the town\'s own maps only: a region and the café keep their roads and doors', () => {
        for (const proto of [HubWorldScene.prototype, GuildGroundsScene.prototype, GuildHallScene.prototype, LandingScene.prototype]) {
            const { travel, depart } = standIn(proto, Scenes.HubWorld);
            expect(travel('landing')).toBe(true);
            expect(depart).toHaveBeenCalledWith({ to: Scenes.DistrictSouth, spawnOnArrival: 'hub' });
        }
        for (const proto of [RegionScene.prototype, RestaurantScene.prototype]) {
            const { travel, depart } = standIn(proto, Scenes.Restaurant);
            expect(travel('square')).toBe(false);
            expect(depart).not.toHaveBeenCalled();
        }
    });

    it('leaves for another map by a road with no road, landing where that map\'s road or door lands', () => {
        const { travel, depart } = standIn(HubWorldScene.prototype, Scenes.HubWorld);
        expect(travel('cafe')).toBe(true);
        expect(depart).toHaveBeenLastCalledWith({ to: Scenes.DistrictNorth, spawnOnArrival: Scenes.Restaurant });
        expect(travel('camp')).toBe(true);
        expect(depart).toHaveBeenLastCalledWith({ to: Scenes.Plot, spawnOnArrival: 'hub' });
    });

    it('refuses an unknown stop, and every gate a road out has: leaving, a talk, a scene, the curtain, a dialog', () => {
        expect(standIn(HubWorldScene.prototype, Scenes.HubWorld).travel('nowhere')).toBe(false);
        for (const busy of [
            { departing: true },
            { dialogBusy: true },
            { cutsceneFlag: true },
            { inputHeld: true },
            { pendingHandOffs: 1 },
            { dialogService: { hasOpenDialogs: () => true } },
            { map: undefined },
        ]) {
            const { travel, depart } = standIn(HubWorldScene.prototype, Scenes.HubWorld, busy);
            expect(travel('grounds')).toBe(false);
            expect(depart).not.toHaveBeenCalled();
        }
    });

    it('on the camp, waits for the house to close and never leaves from another player\'s home', () => {
        const at = (extra: Record<string, unknown>) =>
            standIn(PlotScene.prototype, Scenes.Plot, { visits: { visit: () => null }, interiorOpen: false, visitBusy: false, ...extra });
        expect(at({}).travel('square')).toBe(true);
        expect(at({ interiorOpen: true }).travel('square')).toBe(false);
        expect(at({ visitBusy: true }).travel('square')).toBe(false);
        expect(at({ visits: { visit: () => ({ ownerId: 'friend' }) } }).travel('square')).toBe(false);
    });

    it('on the same map, fades out, stands the walker where that door lands, and fades back in', async () => {
        const f = standIn(GuildGroundsScene.prototype, Scenes.DistrictNorth);
        expect(f.travel('cafe')).toBe(true);
        expect(f.depart).not.toHaveBeenCalled();
        expect(f.fadeOut).toHaveBeenCalledWith(300);
        // Locked for the fade, and a second pick or an exit cannot start meanwhile.
        expect(f.scene.player.inputLocked).toBe(true);
        expect(f.scene.departing).toBe(true);
        expect(f.travel('guild')).toBe(false);

        f.finish();
        await settle();
        const { spawn, facing } = arrivalPoint(NORTH_DESCRIPTOR, north, Scenes.Restaurant);
        expect(f.reset).toHaveBeenCalledWith(spawn.x, spawn.y);
        expect(f.face).toHaveBeenCalledWith(facing);
        expect(f.centerOn).toHaveBeenCalledWith(spawn.x, spawn.y);
        expect(f.fadeIn).toHaveBeenCalled();
        expect(f.scene.player.inputLocked).toBe(false);
        expect(f.scene.departing).toBe(false);
    });
});
