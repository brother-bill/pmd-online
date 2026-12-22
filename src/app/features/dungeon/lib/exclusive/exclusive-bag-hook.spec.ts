import { exclusiveBagEntries } from '../../../../shared/lib/items/egg-item-binding';
import { exclusiveGrants, type ExclusiveTeamMember } from './exclusive-bag-hook';
import { exclusiveSetFor } from '../../../multiplayer/lib/party-exclusive-set';

/**
 * The bag hook's rules (doc 88 §3, EX-1b), pure: the set in, each member's
 * grant out. The engine's half is `exclusive-bag-hook.engine.spec.ts`.
 */
describe('exclusiveGrants', () => {
    const member = (id: string, species: string, rosterId: string | null = id): ExclusiveTeamMember => ({
        id,
        species,
        rosterId,
    });

    it('gives each member it helps the item\'s numbers, and every member an entry', () => {
        const grants = exclusiveGrants(
            [{ item: 'grass_silk' }],
            [member('bulba', 'Bulbasaur'), member('char', 'Charmander')],
        );
        expect(grants.get('bulba')).toEqual({ spAtk: 10, spDef: 7 });
        expect(grants.get('char')).toEqual({});
    });

    it('adds different items, and counts an item once however many entries name it', () => {
        const grants = exclusiveGrants(
            [{ item: 'grass_silk' }, { item: 'grass_dust' }, { item: 'grass_silk' }, { item: 'leafy_tie' }],
            [member('bulba', 'Bulbasaur')],
        );
        expect(grants.get('bulba')).toEqual({ spAtk: 10, def: 7, spDef: 14, maxHp: 10 });
    });

    it('helps nobody with a kind that is not wired, an ordinary item or a name it does not know', () => {
        // Lunar Veil is `statMovesShareParty`, which EX-6f wires.
        const grants = exclusiveGrants(
            [{ item: 'lunar_veil' }, { item: 'oran_berry' }, { item: 'no_such_item' }],
            [member('cress', 'Cresselia')],
        );
        expect(grants.get('cress')).toEqual({});
    });

    it('records EX-6d\'s recovery and Pickup items on a body, and never its two floor kinds, which are the run\'s', () => {
        const grants = exclusiveGrants(
            [{ item: 'heal_pendant' }, { item: 'merry_scarf' }, { item: 'lively_scarf' }, { item: 'kecleon_torc' }],
            [member('skitty', 'Skitty'), member('ziggy', 'Zigzagoon'), member('natu', 'Natu'), member('kec', 'Kecleon')],
        );
        expect(grants.get('skitty')).toEqual({ mechanics: ['heal_pendant'] });
        expect(grants.get('ziggy')).toEqual({ mechanics: ['merry_scarf'] });
        expect(grants.get('natu')).toEqual({});
        expect(grants.get('kec')).toEqual({});
    });

    it('records the type families\' Gems and Globes for every body of their type, a dual type both families\'', () => {
        const grants = exclusiveGrants(
            [{ item: 'soothe_globe' }, { item: 'grass_gem' }, { item: 'poison_gem' }, { item: 'fairy_gem' }, { item: 'grass_gem' }],
            [member('bulba', 'Bulbasaur'), member('tangela', 'Tangela'), member('clefairy', 'Clefairy'), member('pika', 'Pikachu')],
        );
        expect(grants.get('bulba')).toEqual({ mechanics: ['grass_gem', 'poison_gem', 'soothe_globe'] });
        expect(grants.get('tangela')).toEqual({ mechanics: ['grass_gem', 'soothe_globe'] });
        expect(grants.get('clefairy')).toEqual({ mechanics: ['fairy_gem'] });
        expect(grants.get('pika')).toEqual({});
    });

    it('gives an egg item only to the Pokémon its owner\'s set binds it to', () => {
        const team = [member('elekid-a', 'Elekid'), member('elekid-b', 'Elekid'), member('escort', 'Elekid', null)];
        const set = exclusiveBagEntries(['yellow_jewel'], [{ itemId: 'yellow_jewel', rosterId: 'elekid-a' }], [
            'elekid-a',
            'elekid-b',
        ]);
        const grants = exclusiveGrants(set, team);
        expect(grants.get('elekid-a')).toEqual({ maxHp: 10 });
        expect(grants.get('elekid-b')).toEqual({});
        expect(grants.get('escort')).toEqual({});
        // Unbound, the item is not in the set at all.
        expect(exclusiveGrants(exclusiveBagEntries(['yellow_jewel'], [], ['elekid-a']), team).get('elekid-a')).toEqual(
            {},
        );
    });

    it('helps a body that is nobody\'s (an escort client) by type and species', () => {
        const grants = exclusiveGrants([{ item: 'scizor_wing' }], [member('escort-1', 'Scyther', null)]);
        expect(grants.get('escort-1')).toEqual({ atk: 5 });
    });

    it('names the items whose effect is an ability mechanic (EX-1c), in id order, beside the stats', () => {
        const team = [member('scizor', 'Scizor'), member('bulba', 'Bulbasaur')];
        const grants = exclusiveGrants(
            [{ item: 'scizor_wing' }, { item: 'red_armlet' }, { item: 'grass_silk' }, { item: 'red_armlet' }],
            team,
        );
        expect(grants.get('scizor')).toEqual({ atk: 5, mechanics: ['red_armlet'] });
        // Bulbasaur is helped by the Silk and by no mechanic item.
        expect(grants.get('bulba')).toEqual({ spAtk: 10, spDef: 7 });

        const legend = exclusiveGrants([{ item: 'silver_veil' }, { item: 'flying_silk' }], [member('lugia', 'Lugia')]);
        expect(legend.get('lugia')?.mechanics).toEqual(['silver_veil']);
    });
});

/**
 * The party's set into the hook (EX-1e, doc 88 §3 Co-op): the union of every
 * player's non-egg items, and an egg item read only from its owner's set
 * (`exclusiveSetFor`, doc 91 §6).
 */
describe('exclusiveGrants over the party\'s set (EX-1e)', () => {
    const member = (id: string, species: string, rosterId: string | null): ExclusiveTeamMember => ({
        id,
        species,
        rosterId,
    });
    const leader = member('leader', 'Bulbasaur', 'r1');

    it('helps the host\'s Grass leader with a guest\'s Grass Silk, once with the host\'s own copy', () => {
        expect(exclusiveGrants(exclusiveSetFor([], [[{ item: 'grass_silk' }]]), [leader]).get('leader')).toEqual({
            spAtk: 10,
            spDef: 7,
        });
        const both = exclusiveSetFor([{ item: 'grass_silk' }], [[{ item: 'grass_silk' }], [{ item: 'grass_silk' }]]);
        expect(exclusiveGrants(both, [leader]).get('leader')).toEqual({ spAtk: 10, spDef: 7 });
    });

    it('answers the egg test from the owner\'s set only, even for a roster id two saves share', () => {
        const hatched = member('mine', 'Elekid', 'elekid-1');
        const bound = [{ item: 'yellow_jewel', rosterId: 'elekid-1' }];
        expect(exclusiveGrants(exclusiveSetFor(bound, []), [hatched]).get('mine')).toEqual({ maxHp: 10 });
        expect(exclusiveGrants(exclusiveSetFor([], [bound]), [hatched]).get('mine')).toEqual({});
        // A peer's egg item sent bare is a name no egg test matches.
        expect(exclusiveGrants(exclusiveSetFor([], [[{ item: 'yellow_jewel' }]]), [hatched]).get('mine')).toEqual({});
    });
});
