import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SceneService } from '../../../core/services/scene/scene.service';
import { FRIENDS } from '../../../shared/config/balance.config';
import { Scenes } from '../../../shared/enums/scenes';
import { HomeVisitRequestService } from './home-visit-request.service';
import type { VisitTarget } from './home-visit.store';

const FRIEND: VisitTarget = { kind: 'async', userId: '328', teamName: 'Team 328' };

describe('HomeVisitRequestService', () => {
    let current: ReturnType<typeof signal<unknown>>;
    let service: HomeVisitRequestService;

    function standIn(key: string) {
        const transitionTo = vi.fn(async () => undefined);
        current.set({ scene: { key }, transitionTo });
        return transitionTo;
    }

    beforeEach(() => {
        current = signal<unknown>(undefined);
        TestBed.configureTestingModule({ providers: [
            { provide: SceneService, useValue: { getCurrentScene: () => current(), currentScene: current } },
        ] });
        service = TestBed.inject(HomeVisitRequestService);
    });
    afterEach(() => {
        vi.useRealTimers();
        TestBed.resetTestingModule();
    });

    it('on the camp, begins the visit in place through the door the camp registered', async () => {
        const door = vi.fn(async () => undefined);
        const transitionTo = standIn(Scenes.Plot);
        service.setDoor(door);
        await service.request(FRIEND);
        expect(door).toHaveBeenCalledWith(FRIEND);
        expect(transitionTo).not.toHaveBeenCalled();
        expect(service.takeOwed()).toBeNull();
    });

    it('elsewhere in town, walks home and owes the camp the visit, once', async () => {
        const transitionTo = standIn(Scenes.HubWorld);
        await service.request(FRIEND);
        expect(transitionTo).toHaveBeenCalledWith(Scenes.Plot);
        expect(service.takeOwed()).toEqual(FRIEND);
        expect(service.takeOwed()).toBeNull();
    });

    it('drops an owed visit older than FRIENDS.menuVisitTtlMs', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(1_000_000);
        standIn(Scenes.DistrictNorth);
        await service.request(FRIEND);
        vi.setSystemTime(1_000_000 + FRIENDS.menuVisitTtlMs + 1);
        expect(service.takeOwed()).toBeNull();
    });

    it('does nothing off the town (a dungeon floor, the title) or with no scene', async () => {
        const transitionTo = standIn(Scenes.Dungeon);
        await service.request(FRIEND);
        expect(transitionTo).not.toHaveBeenCalled();
        current.set(undefined);
        await service.request(FRIEND);
        expect(service.takeOwed()).toBeNull();
    });

    it('releases only its own door: the incoming camp\'s survives the outgoing one\'s shutdown', async () => {
        const outgoing = vi.fn(async () => undefined);
        const incoming = vi.fn(async () => undefined);
        const releaseOutgoing = service.setDoor(outgoing);
        const releaseIncoming = service.setDoor(incoming);
        releaseOutgoing();
        await service.request(FRIEND);
        expect(incoming).toHaveBeenCalledOnce();
        expect(outgoing).not.toHaveBeenCalled();
        releaseIncoming();
        const transitionTo = standIn(Scenes.HomeRoom);
        await service.request(FRIEND);
        expect(transitionTo).toHaveBeenCalledWith(Scenes.Plot);
    });
});
