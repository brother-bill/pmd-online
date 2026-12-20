import { afterEach, describe, expect, it } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import type { DungeonDef } from '../../../shared/config/dungeon-registry';
import { gameplayRng, resetGameplayRng, seedGameplayRng } from '../../../shared/lib/util/rng';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import type { WeatherState, WeatherType } from '../lib/turn-system/dungeon-turn.store';

/**
 * `DungeonScene.rollFloorWeather`'s draws from the shared gameplay stream,
 * through the prototype over a stand-in (as `boss-recruit-roll-wiring.spec.ts`
 * does). In a party every screen has to draw the SAME count, or every later
 * seeded roll on the floor (crits, secondaries, spawns) splits between them.
 * A weather ability is the trap: a screen whose own leader carries Drizzle
 * used to settle the sky before drawing, solo-style, while its teammate drew.
 */

const DUNGEON = { id: 'test-woods', themeTags: [], weatherPool: ['rain', 'sandstorm', 'fog'] } as unknown as DungeonDef;

function body(id: string, ability: string): DungeonEntity {
    return { id, speciesName: id, stats: { ability, hp: 30, maxHp: 30 } } as unknown as DungeonEntity;
}

/** A screen's scene: its leader, the enemies, solo or in a party. */
function scene(leader: DungeonEntity, opts: { party: boolean; enemies?: DungeonEntity[] }) {
    let sky: WeatherState | null = null;
    const instance = Object.assign(Object.create(DungeonScene.prototype) as object, {
        run: { dungeon: () => DUNGEON },
        session: { isActive: () => opts.party },
        playerAdapter: leader,
        // The scene settles Neutralizing Gas before it reads the weather
        // abilities (`floorWeatherBoardVerdicts`); no holder stands here.
        turnEngine: {
            getAllAllies: () => [],
            getAllEnemies: () => opts.enemies ?? [],
            settleNeutralizingGas: () => undefined,
        },
        dungeonTurnStore: {
            weather: () => sky,
            setWeather: (type: WeatherType, remainingTurns: number) => { sky = { type, remainingTurns }; },
            clearWeather: () => { sky = null; },
            addMessage: () => undefined,
        },
        // Not started: the sky waits for the host (`FloorWeather.goLive`)
        floorSync: {
            isHosting: () => false,
            round: () => 0,
            sharedWeather: () => undefined,
            hostSetWeather: () => false,
            floorTeammateWeatherAbilities: () => [],
        },
    }) as unknown as DungeonScene;
    const roll = () => (instance as unknown as { rollFloorWeather(): void }).rollFloorWeather();
    return { roll, sky: () => sky };
}

/** Where the stream stands after `roll`: the next draw, from the same seed. */
function nextDrawAfter(seed: number, roll: () => void): number {
    seedGameplayRng(seed);
    roll();
    return gameplayRng();
}

describe('rollFloorWeather — the shared stream (doc 02 §2)', () => {
    afterEach(() => resetGameplayRng());

    it('draws the same on two party screens whose leaders differ in weather abilities', () => {
        for (let seed = 1; seed <= 64; seed++) {
            const drizzle = scene(body('politoed', 'Drizzle'), { party: true });
            const plain = scene(body('eevee', 'Run Away'), { party: true });
            const cloudNine = scene(body('golduck', 'Cloud Nine'), { party: true, enemies: [body('e', 'Drought')] });
            const expected = nextDrawAfter(seed, plain.roll);
            expect(nextDrawAfter(seed, drizzle.roll)).toBe(expected);
            expect(nextDrawAfter(seed, cloudNine.roll)).toBe(expected);
        }
    });

    it('puts no sky on a party screen before the floor host settles it', () => {
        for (let seed = 1; seed <= 16; seed++) {
            const party = scene(body('politoed', 'Drizzle'), { party: true });
            seedGameplayRng(seed);
            party.roll();
            expect(party.sky()).toBeNull();
        }
    });

    it('solo, still settles an ability\'s sky without a draw, and rolls the pool otherwise', () => {
        const drizzle = scene(body('politoed', 'Drizzle'), { party: false });
        seedGameplayRng(7);
        const untouched = gameplayRng();
        expect(nextDrawAfter(7, drizzle.roll)).toBe(untouched);
        expect(drizzle.sky()).toEqual({ type: 'rain', remainingTurns: 999 });

        const plain = scene(body('eevee', 'Run Away'), { party: false });
        expect(nextDrawAfter(7, plain.roll)).not.toBe(untouched);
    });
});
