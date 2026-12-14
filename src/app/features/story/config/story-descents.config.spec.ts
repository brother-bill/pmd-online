import { describe, expect, it } from 'vitest';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import {
    CHASM_CREW,
    crewHpScales,
    descentCrewOpening,
    descentCrewWaves,
    storyDescentDungeon,
    storyDescentFor,
    type DescentCrewMember,
} from './story-descents.config';

describe('the Silent Chasm crew (doc 71 A4-5c, Phase 1)', () => {
    it('is Pecharunt and the re-bound Loyal Three as three waves, in the order Okidogi, Munkidori, Fezandipiti', () => {
        expect(CHASM_CREW.map(member => member.species)).toEqual(['Pecharunt', 'Okidogi', 'Munkidori', 'Fezandipiti']);
        expect(descentCrewWaves(CHASM_CREW).map(member => member.species)).toEqual(['Okidogi', 'Munkidori', 'Fezandipiti']);
        expect(descentCrewWaves(CHASM_CREW).map(member => member.wave)).toEqual([1, 2, 3]);
    });

    it('opens the fight on Pecharunt beside the first wave only', () => {
        expect(descentCrewOpening(CHASM_CREW).map(member => member.species)).toEqual(['Pecharunt', 'Okidogi']);
    });

    it('builds the descent\'s arena with one spawn slot per body standing at the start, Pecharunt first', () => {
        const descent = storyDescentFor('silent-chasm', 'act4.pecharunt')!;
        const boss = storyDescentDungeon(getDungeonById('silent-chasm')!, descent).boss;
        expect(boss).toMatchObject({ species: 'Pecharunt', dexNo: 1025, count: 2 });
    });

    it('stands a crew with no waves whole, as before', () => {
        const whole: DescentCrewMember[] = [
            { species: 'A', dexNo: 1 },
            { species: 'B', dexNo: 2 },
        ];
        expect(descentCrewWaves(whole)).toEqual([]);
        expect(descentCrewOpening(whole)).toEqual(whole);
    });

    it('weakens each friend the team was kind to (`loyal-mercy`), every wave alike, and never Pecharunt', () => {
        const kind = new Set(['loyal-mercy-okidogi', 'loyal-mercy-fezandipiti']);
        expect(crewHpScales(CHASM_CREW, id => kind.has(id), 0.7)).toEqual([1, 0.7, 1, 0.7]);
    });
});
