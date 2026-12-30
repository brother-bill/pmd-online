import { TestBed } from '@angular/core/testing';
import { COAT_ROLL_VECTORS, type CoatRun } from '@singularity/pmd-contracts';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { DungeonRunService } from '../services/dungeon-run.service';
import { storyBossShiny } from './boss/boss-variant';
import { contentsShinyRoll } from './floor-contents';

/**
 * The game rolls the coats the contract's formulas give for the same run
 * (pmd-contracts `coat-roll.ts`): a wild Pokémon's and a story boss's, from
 * the seeds `DungeonRunService` makes of the run's layout seed and number.
 * The vectors change only together with the game.
 *
 * A roll is read off the game by its odds: true just above it, false at it.
 */
const JUST_ABOVE = 1e-9;

describe('the coats of a numbered run (COAT_ROLL_VECTORS)', () => {
    let run: DungeonRunService;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        run = TestBed.inject(DungeonRunService);
    });

    afterEach(() => TestBed.resetTestingModule());

    const start = ({ layoutSeed, coatNumber }: CoatRun): void => {
        run.startRun(DUNGEON_REGISTRY[0], layoutSeed);
        run.setCoatSalt(coatNumber);
    };

    it.each(COAT_ROLL_VECTORS.wild)('wild: seed $layoutSeed, number $coatNumber, floor $floor, draw $draw', vector => {
        start(vector);
        const shinyAt = (odds: number): boolean => {
            const roll = contentsShinyRoll(run.floorCoatSeed(vector.floor), { odds });
            for (let draw = 0; draw < vector.draw; draw++) roll();
            return roll();
        };
        expect(shinyAt(vector.roll + JUST_ABOVE)).toBe(true);
        expect(shinyAt(vector.roll)).toBe(false);
        expect(shinyAt(COAT_ROLL_VECTORS.odds.wild)).toBe(vector.shiny);
    });

    it.each(COAT_ROLL_VECTORS.boss)('boss: seed $layoutSeed, number $coatNumber, floor $floor, slot $slot', vector => {
        start(vector);
        const shinyAt = (odds: number): boolean => storyBossShiny(run.contentsRunSeed(vector.floor), vector.floor, vector.slot, odds);
        expect(shinyAt(vector.roll + JUST_ABOVE)).toBe(true);
        expect(shinyAt(vector.roll)).toBe(false);
        expect(shinyAt(COAT_ROLL_VECTORS.odds.boss)).toBe(vector.shiny);
    });
});
