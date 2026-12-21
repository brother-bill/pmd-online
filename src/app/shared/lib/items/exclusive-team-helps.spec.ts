import { enInstant } from '../../../../testing/en-pack';
import { EXCLUSIVE_ITEMS_TABLE } from '../../config/exclusive-items/exclusive-item-additions';
import { exclusiveItemId } from '../../config/exclusive-items/exclusive-item-id';
import { exclusiveBagEntries } from './egg-item-binding';
import { exclusiveItemHelps } from './exclusive-item-helps';
import { exclusiveHelpsLine, exclusiveItemHelpsMember, teamHelpedBy } from './exclusive-team-helps';

/**
 * Who on a team an exclusive item helps (doc 88 §6, EX-1f): the bag hook's
 * member test, and the list the bag's "Helps:" line names. It dispatches to
 * EX-1b's tests and adds none of its own.
 */
describe('exclusive-team-helps', () => {
    const member = (rosterId: string | null, species: string) => ({ rosterId, species });
    const team = [member('lead', 'Bulbasaur'), member('mate', 'Charmander'), member('elekid-a', 'Elekid')];

    it('answers exactly as exclusiveItemHelps for every item that is not an egg item', () => {
        for (const row of EXCLUSIVE_ITEMS_TABLE) {
            if (row.group === 'egg') continue;
            const id = exclusiveItemId(row.name);
            for (const { species } of team) {
                expect(exclusiveItemHelpsMember(id, member(null, species), []), `${row.name} / ${species}`).toBe(
                    exclusiveItemHelps(row, species),
                );
            }
        }
    });

    it('lists the members a type item and a species item help, in the team order', () => {
        expect(teamHelpedBy('grass_silk', team, []).map(m => m.rosterId)).toEqual(['lead']);
        expect(teamHelpedBy('red_silk', team, []).map(m => m.rosterId)).toEqual(['mate']);
        expect(teamHelpedBy('blue_silk', team, [])).toEqual([]);
        // Two Grass members, in the order given.
        const twoGrass = [member('a', 'Oddish'), member('b', 'Charmander'), member('c', 'Bulbasaur')];
        expect(teamHelpedBy('grass_silk', twoGrass, []).map(m => m.rosterId)).toEqual(['a', 'c']);
        // A species item: Scyther and Scizor, a Mega as its base.
        const bugs = [member('s', 'Scyther'), member('m', 'Scizor-Mega'), member('k', 'Kleavor')];
        expect(teamHelpedBy('scizor_wing', bugs, []).map(m => m.rosterId)).toEqual(['s', 'm']);
    });

    it('helps with an egg item only the member it is bound to, through the owner set', () => {
        const twoElekid = [member('elekid-a', 'Elekid'), member('elekid-b', 'Elekid'), member(null, 'Elekid')];
        const set = exclusiveBagEntries(['yellow_jewel'], [{ itemId: 'yellow_jewel', rosterId: 'elekid-a' }], [
            'elekid-a',
            'elekid-b',
        ]);
        expect(teamHelpedBy('yellow_jewel', twoElekid, set).map(m => m.rosterId)).toEqual(['elekid-a']);
        // No binding: nobody, not every Elekid.
        expect(teamHelpedBy('yellow_jewel', twoElekid, [])).toEqual([]);
    });

    it('helps nobody with an id that is no source item', () => {
        expect(exclusiveItemHelpsMember('oran_berry', member('lead', 'Bulbasaur'), [])).toBe(false);
    });

    it('words the line: the names joined, or nobody', () => {
        const t = (key: string, params?: Record<string, string>) => enInstant(key, params);
        expect(exclusiveHelpsLine(['Bulbasaur'], t, 'en')).toBe('Helps: Bulbasaur.');
        expect(exclusiveHelpsLine(['Bulbasaur', 'Oddish', 'Sprout'], t, 'en')).toBe(
            'Helps: Bulbasaur, Oddish, and Sprout.',
        );
        expect(exclusiveHelpsLine([], t, 'en')).toBe('Helps nobody on this team.');
        // A tag Intl refuses still names them.
        expect(exclusiveHelpsLine(['Bulbasaur', 'Oddish'], t, 'auto')).toBe('Helps: Bulbasaur, Oddish.');
    });
});
