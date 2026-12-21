import { EOS_EXCLUSIVE_ITEMS } from '../../../../shared/config/exclusive-items/eos-exclusive-items.generated';
import { exclusiveItemId } from '../../../../shared/config/exclusive-items/exclusive-item-id';
import { exclusiveItemStatuses } from '../../../../shared/config/exclusive-items/exclusive-items-status';
import { getItemDef } from '../../../../shared/config/item-registry';
import { exclusiveBagEntries } from '../../../../shared/lib/items/egg-item-binding';
import { pmdGenerations } from '../../../../shared/lib/pokemon-data/pmd-generations';
import { parseExclusiveSetMessage } from '../../../multiplayer/lib/parse';
import { exclusiveSetFor } from '../../../multiplayer/lib/party-exclusive-set';
import { exclusiveGrants, type ExclusiveTeamMember } from './exclusive-bag-hook';

/**
 * The fifteen egg items through the bag hook (doc 91 §6, EG-7 part 2).
 *
 * Every egg item with a built registry row is swept the same way, so an
 * item EX-4 (#7094) or EX-6 (#7096) builds is held to the binding rule the
 * day its kind is wired, with nothing added here: it helps the one Pokémon
 * that hatched with it while that Pokémon is still the baby, and nobody
 * else (the same species unbound, the same roster id evolved, an escort,
 * or another save's Pokémon with the same roster id).
 *
 * The co-op half: the set a player builds goes through JSON and the party
 * channel's validator (`parseExclusiveSetMessage`, the `exSet` message)
 * unchanged, and the set read back gives the same grants.
 */

const EGG_ROWS = EOS_EXCLUSIVE_ITEMS.filter(row => row.group === 'egg');
const STATUS = new Map(exclusiveItemStatuses().map(entry => [entry.name, entry.status]));
const BUILT = EGG_ROWS.filter(row => STATUS.get(row.name) !== 'not-started');

/** The five egg items whose kinds EX-1 wired (`maxHpBoost`, `ppSaver`). */
const EX1_EGG_ITEMS = ['Blue Jewel', 'Guard Sand', 'Red Jewel', 'Thundershard', 'Yellow Jewel'];

/** The species the baby evolves into first. */
function evolvedFrom(baby: string): string {
    const evo = pmdGenerations.get(9).species.get(baby)?.evos?.[0];
    if (!evo) throw new Error(`${baby} has no evolution in the dex`);
    return evo;
}

const member = (id: string, species: string, rosterId: string | null): ExclusiveTeamMember => ({ id, species, rosterId });

describe('the egg items in the bag hook (doc 91 §6)', () => {
    it('gives every built egg item a registry row, so a hatch hands it over', () => {
        // An egg item with no row waits in its Egg's record until it has one
        // (`EggHatchService.deliverOwedItems`); the ten EX-4 and EX-6 build do.
        expect(EGG_ROWS).toHaveLength(15);
        expect(BUILT.filter(row => !getItemDef(exclusiveItemId(row.name))).map(row => row.name)).toEqual([]);
    });

    it('builds the five egg items EX-1\'s kinds allow', () => {
        expect(BUILT.map(row => row.name).sort()).toEqual(expect.arrayContaining(EX1_EGG_ITEMS));
        expect(BUILT.length).toBeGreaterThanOrEqual(5);
    });

    describe.each(BUILT.map(row => [row.name, row] as const))('%s', (_name, row) => {
        const item = exclusiveItemId(row.name);
        const baby = row.family;
        const team = [
            member('hatched', baby, 'hatched-1'),
            member('recruited', baby, 'recruited-1'),
            member('evolved', evolvedFrom(baby), 'evolved-1'),
            member('escort', baby, null),
        ];
        const bindings = [
            { itemId: item, rosterId: 'hatched-1' },
            // Bound when it was the baby; it has evolved since.
            { itemId: item, rosterId: 'evolved-1' },
        ];
        const own = exclusiveBagEntries([item], bindings, team.map(m => m.rosterId).filter(id => id !== null));

        it('helps the baby it hatched with, and nobody else on the team', () => {
            const grants = exclusiveGrants(exclusiveSetFor(own, []), team);
            expect(grants.get('hatched')).not.toEqual({});
            expect(grants.get('recruited')).toEqual({});
            expect(grants.get('evolved')).toEqual({});
            expect(grants.get('escort')).toEqual({});
        });

        it('does nothing in the bag with no binding', () => {
            const grants = exclusiveGrants(exclusiveSetFor(exclusiveBagEntries([item], [], ['hatched-1']), []), team);
            expect(grants.get('hatched')).toEqual({});
        });

        it('never reaches a Pokémon of another save that shares the roster id', () => {
            // The binding is in a peer's set; this screen's own set is empty.
            const grants = exclusiveGrants(exclusiveSetFor([], [own]), team);
            expect(grants.get('hatched')).toEqual({});
        });

        it('crosses the party channel unchanged and gives the same grants read back', () => {
            const sent = { set: own, leader: 'hatched-1' };
            const heard = parseExclusiveSetMessage(JSON.parse(JSON.stringify(sent)));
            expect(heard).toEqual(sent);
            // The guest's own set, read back on the host for the guest's bodies.
            expect(exclusiveGrants(exclusiveSetFor(heard!.set, []), team)).toEqual(
                exclusiveGrants(exclusiveSetFor(own, []), team),
            );
        });
    });
});
