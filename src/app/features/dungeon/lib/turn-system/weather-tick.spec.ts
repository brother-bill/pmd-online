import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter (see bag-stacking.spec.ts).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { DungeonTurnStore } from './dungeon-turn.store';

/**
 * The sky's count (`DungeonTurnStore.tickWeather`). Solo and on the floor
 * host it ends the sky at none left; a party guest's tick (`expire: false`)
 * runs the count down to one and waits there, because on a party floor the
 * host's `weatherSet` is what ends a sky (`floor-weather.ts`).
 */
describe('DungeonTurnStore.tickWeather', () => {
    let store: InstanceType<typeof DungeonTurnStore>;

    beforeEach(() => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({});
        store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
    });

    it('ends the sky when its turns run out', () => {
        store.setWeather('rain', 2);
        expect(store.tickWeather()).toBe('rain');
        expect(store.weather()).toEqual({ type: 'rain', remainingTurns: 1 });
        expect(store.tickWeather()).toBe('rain');
        expect(store.weather()).toBeNull();
    });

    it('never ends it on a guest\'s tick, only counts it down', () => {
        store.setWeather('hail', 2);
        for (let turn = 0; turn < 5; turn++) expect(store.tickWeather({ expire: false })).toBe('hail');
        expect(store.weather()).toEqual({ type: 'hail', remainingTurns: 1 });
    });
});
