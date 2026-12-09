import { leaderSpeciesName } from './leader-species-name';
import { speciesFormVariant } from '../../../../shared/lib/sprites/sprite-variant';

describe('leaderSpeciesName', () => {
    it("names a switched-in Decidueye by the roster's species, which draws the base form", () => {
        const name = leaderSpeciesName({ species: 'Decidueye', dexNo: 724 }, '0724');
        expect(name).toBe('Decidueye');
        expect(speciesFormVariant(name!)).toBeNull();
    });

    it('keeps a forme the player really has, so its own form is drawn', () => {
        const name = leaderSpeciesName({ species: 'Decidueye-Hisui', dexNo: 724 }, '0724');
        expect(name).toBe('Decidueye-Hisui');
        expect(speciesFormVariant(name!)).toBe('0001');
    });

    it('names nothing for a number that is not the roster leader (a debug species swap)', () => {
        expect(leaderSpeciesName({ species: 'Empoleon', dexNo: 395 }, '0724')).toBeUndefined();
    });

    it('names nothing without a leader or with a blank species', () => {
        expect(leaderSpeciesName(undefined, '0724')).toBeUndefined();
        expect(leaderSpeciesName({ species: '', dexNo: 724 }, '0724')).toBeUndefined();
    });
});
