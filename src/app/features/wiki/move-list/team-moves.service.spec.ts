import { TestBed } from '@angular/core/testing';
import { SaveService } from '../../../core/services/save/save.service';
import { WikiTeamMovesService } from './team-moves.service';

const entry = (id: string, partySlot: number, extra: object = {}) =>
    ({ id, species: 'Charmander', level: 12, moves: ['Ember'], partySlot, ...extra });

function service(roster: object[], profile: object | null): WikiTeamMovesService {
    // Only the two reads: anything that writes would throw here.
    const save = { getRoster: async () => roster, findProfile: async () => profile };
    TestBed.configureTestingModule({ providers: [{ provide: SaveService, useValue: save }] });
    return TestBed.inject(WikiTeamMovesService);
}

describe('WikiTeamMovesService', () => {
    it('reads the team, leader first, without those who wait at home', async () => {
        const team = await service([entry('home', -1), entry('second', 1), entry('first', 0, { nickname: 'Sparky' })], null).load();
        expect(team!.members.map(({ id, name }) => [id, name])).toEqual([['first', 'Sparky'], ['second', 'Charmander']]);
        // A save with no profile has no rank.
        expect(team!.eggPageLocked).toBe(true);
    });

    it('opens the egg page with the rank', async () => {
        expect((await service([entry('a', 0)], { rankPoints: 1_000_000 }).load())!.eggPageLocked).toBe(false);
    });

    it('is no team at all on a device with no save', async () => {
        expect(await service([], null).load()).toBeNull();
    });
});
