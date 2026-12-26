import { describe, expect, it } from 'vitest';
import type { PokemonConfig } from '../../../shared/config/pokemon.config';
import { clampSpawnLevel, enemyLevelForFloor } from '../../../shared/config/dungeon-registry';
import { resetGameplayRng, setGameplayRng } from '../../../shared/lib/util/rng';
import { partyFoeWorth, wildFoes } from './party-foe-worth';
import { spawnLevelFor, topSpawnLevelFor } from './turn-system/enemy-spawner';

/** A foe another game announced pays only what this floor could hold (doc 100 §4.8). */

const entry = (name: string, level?: number) => ({ id: '0001', name, ...(level ? { level } : {}) }) as PokemonConfig;

describe('partyFoeWorth', () => {
    const floor = [{ species: 'Zubat', level: 12 }, { species: 'Zubat', level: 15 }, { species: 'Geodude', level: 12 }];

    it('pays a foe that fits as itself', () => {
        expect(partyFoeWorth({ speciesName: 'Geodude', level: 12 }, floor)).toEqual({ speciesName: 'Geodude', level: 12 });
        expect(partyFoeWorth({ speciesName: 'Geodude', level: 3 }, floor)).toEqual({ speciesName: 'Geodude', level: 3 });
    });

    it('pays one above the floor at the highest level it could stand at', () => {
        expect(partyFoeWorth({ speciesName: 'Zubat', level: 100 }, floor)).toEqual({ speciesName: 'Zubat', level: 15 });
    });

    it('keeps what its floor makes of the award (doc 106 §3.1)', () => {
        expect(partyFoeWorth({ speciesName: 'Zubat', level: 100, expFactor: 0.6 }, floor)).toEqual({ speciesName: 'Zubat', level: 15, expFactor: 0.6 });
    });

    it('pays nothing for a species the floor cannot hold, or on a floor that holds none', () => {
        expect(partyFoeWorth({ speciesName: 'Blissey', level: 5 }, floor)).toBeNull();
        expect(partyFoeWorth({ speciesName: 'Zubat', level: 5 }, [])).toBeNull();
    });
});

describe('the levels of a spawn table', () => {
    const options = { levelMin: 20, levelMax: 22, dungeonLevel: 20, floorNumber: 3, totalFloors: 9 };

    it('tops each entry where the spawner does, and draws nothing', () => {
        let draws = 0;
        setGameplayRng(() => { draws++; return 0.999; });
        try {
            const pool = [entry('Rattata'), entry('Starmie', 43), entry('Zubat', 2)];
            const tops = wildFoes(pool, options);
            expect(draws).toBe(0);
            expect(tops).toEqual([
                { species: 'Rattata', level: 22 },
                { species: 'Starmie', level: clampSpawnLevel(43, 20, 3, 9) },
                { species: 'Zubat', level: clampSpawnLevel(2, 20, 3, 9) },
            ]);
            // The highest roll there is lands exactly on it.
            for (const [i, species] of pool.entries()) expect(spawnLevelFor(species, options)).toBe(tops[i].level);
            expect(tops[1].level).toBeLessThanOrEqual(enemyLevelForFloor(20, 3, 9) + 2);
            expect(topSpawnLevelFor(entry('Rattata'))).toBe(spawnLevelFor(entry('Rattata')));
        } finally {
            resetGameplayRng();
        }
    });
});
