import { signal } from '@angular/core';
import type { Population } from '../../../shared/lib/population/population';
import { BossFloor, type BossFloorHost } from './boss-floor';

/**
 * The sky of wells' online count (doc 70 §9, `BossEncounterContext.skyPulses`):
 * the boss floor reads `PopulationService`'s "playing now", starting its
 * ref-counted watch only when a sky first asks and ending it at scene
 * shutdown, the way the title screen holds it while it is up.
 */

function populationStub(initial: Population | null) {
    const population = signal<Population | null>(initial);
    const stop = vi.fn();
    const watch = vi.fn(() => stop);
    return { population, watch, stop, service: { population: population.asReadonly(), watch } };
}

function floorWith(population?: ReturnType<typeof populationStub>['service']) {
    const host = { stage: { events: { off: vi.fn() } }, population } as unknown as BossFloorHost;
    return new BossFloor(host) as unknown as { skyPulses(): number | null; shutdown(): void };
}

describe('BossFloor sky pulses', () => {
    it('watches the count from the first read, once, and lets it go at shutdown', () => {
        const stub = populationStub({ rescueTeams: 1_234, online: 37 });
        const floor = floorWith(stub.service);
        expect(stub.watch).not.toHaveBeenCalled();
        expect(floor.skyPulses()).toBe(37);
        stub.population.set({ rescueTeams: 1_234, online: 3 });
        expect(floor.skyPulses()).toBe(3);
        expect(stub.watch).toHaveBeenCalledTimes(1);
        floor.shutdown();
        expect(stub.stop).toHaveBeenCalledTimes(1);
        // A later visit on the reused scene watches again.
        floor.skyPulses();
        expect(stub.watch).toHaveBeenCalledTimes(2);
    });

    it('is null before any count, when api-time could not count, and with no population on the host', () => {
        const stub = populationStub(null);
        const floor = floorWith(stub.service);
        expect(floor.skyPulses()).toBeNull();
        stub.population.set({ rescueTeams: 9, online: null });
        expect(floor.skyPulses()).toBeNull();
        const bare = floorWith();
        expect(bare.skyPulses()).toBeNull();
        bare.shutdown();
    });

    it('stops nothing at shutdown when no sky asked', () => {
        const stub = populationStub({ rescueTeams: 1, online: 2 });
        floorWith(stub.service).shutdown();
        expect(stub.watch).not.toHaveBeenCalled();
        expect(stub.stop).not.toHaveBeenCalled();
    });
});
