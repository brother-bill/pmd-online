import { getItemDef, ITEM_REGISTRY, isThrowOnlyItem, lookalikeCounterpart } from '../../../../shared/config/item-registry';
import type { ItemDef } from '../../../../shared/config/item-registry';
import {
    bagFace,
    itemNeedsPartyTarget,
    itemRestoresOneMove,
    itemRevivesTeammate,
    partyTargetRows,
    type PartyTargetMember,
} from '../../../../shared/lib/items/item-target';
import { bagItemActions, defaultBagAction } from './bag-actions';

/**
 * The bag never gives a lookalike's disguise away (doc 06 §3.12, #6643).
 *
 * For EVERY registry row with a `lookalike.of`, the dungeon bag asks what
 * the counterpart asks: the same action list, the same "who?", the same
 * rows with the same facts and refusals, the same "which move?", and the
 * cursor on the same row. Swept over the registry, so a new lookalike is
 * held to it the day it is added. What runs is still the lookalike's own
 * effect: `item-use-target.spec.ts` feeds a Dropeye Seed and a Wander
 * Gummi to a picked partner.
 *
 * The exceptions are listed by id with their reason, so one cannot grow
 * quietly. They are Explorers of Sky's own:
 */
const OWN_FACE: Readonly<Record<string, string>> = {
    // Sky's Gravelyrock is food and its Gravelerock ammunition: the rock's
    // whole effect is being eaten, so it keeps a Use the Gravelerock lacks.
    gravelyrock: 'counterpart is throw-only ammunition; the lookalike is eaten',
    // Sky's Gone Pebble is ammunition that can also be used from the bag
    // (its tears and Endure), which the Geo Pebble cannot.
    gone_pebble: 'counterpart is throw-only ammunition; the lookalike is also used from the bag',
};

/**
 * The Reviser Seed asks the Reviver Seed's party question (nothing), but no
 * list of fallen teammates ever offers it: it cannot revive a body there.
 */
const NO_BODY_LIST = new Set(['reviser_seed']);

const party: PartyTargetMember[] = [
    member('player', true),
    member('ally-hurt', false, { hp: 5 }),
    member('ally-full', false, { hp: 40 }, { moveSlots: [{ currentPp: 20, maxPp: 20 }] }),
    member('ally-blind', false, {}, { statuses: [{ type: 'blinker' }, { type: 'dropeye' }] }),
    member('ally-low', false, { level: 1, travelSpeed: 2 }, { name: 'Linoone', moveSlots: [] }),
];

function member(
    id: string,
    isLeader: boolean,
    stats: Partial<PartyTargetMember['stats']> = {},
    overrides: Partial<PartyTargetMember> = {},
): PartyTargetMember {
    return {
        id,
        name: 'Pikachu',
        isLeader,
        moves: ['Thunder Shock'],
        moveSlots: [{ currentPp: 10, maxPp: 20 }],
        statuses: [],
        ...overrides,
        stats: { hp: 20, maxHp: 40, level: 12, atk: 11, def: 9, spAtk: 14, spDef: 10, speed: 10, travelSpeed: 1, iq: 80, ...stats },
    };
}

/** Everything the dungeon bag shows or asks for one item, before it runs. */
function bagAffordances(def: ItemDef) {
    return {
        actions: bagItemActions(def, false),
        actionsAtCounter: bagItemActions(def, true),
        quickSlotOpensOn: defaultBagAction(def),
        asksWho: itemNeedsPartyTarget(def),
        offersBodies: itemRevivesTeammate(def),
        asksWhichMove: itemRestoresOneMove(def),
        rows: partyTargetRows(def, party),
        // Where the picker's cursor starts (`openUseTargets`), and which TM
        // learnset it loads (`useSelectedItem`).
        faceKind: bagFace(def).effect.kind,
    };
}

const LOOKALIKES = Object.values(ITEM_REGISTRY).filter(item => item.lookalike !== undefined);
const WITH_COUNTERPART = LOOKALIKES.filter(item => lookalikeCounterpart(item) !== undefined);

describe('a lookalike in the bag asks what its counterpart asks (doc 06 §3.12)', () => {
    it('sweeps every lookalike row the registry has', () => {
        expect(WITH_COUNTERPART.map(item => item.id).sort()).toEqual([
            'dough_seed', 'dropeye_seed', 'gone_pebble', 'gravelyrock', 'mix_elixir', 'oren_berry',
            'reviser_seed', 'slip_seed', 'via_seed', 'wander_gummi', 'yray_specs',
        ]);
    });

    it.each(WITH_COUNTERPART.filter(item => !(item.id in OWN_FACE)).map(item => [item.id, item.lookalike!]))(
        '%s: actions, target prompt, rows and cursor are its counterpart’s',
        (id, disguise) => {
            const item = getItemDef(id)!;
            const counterpart = lookalikeCounterpart(item)!;
            expect('of' in disguise && disguise.of).toBe(counterpart.id);
            const [own, worn] = [bagAffordances(item), bagAffordances(counterpart)];
            if (NO_BODY_LIST.has(id)) {
                // The one listed difference, asserted below; everything else matches.
                expect([own.offersBodies, worn.offersBodies]).toEqual([false, true]);
                own.offersBodies = worn.offersBodies;
            }
            expect(own).toEqual(worn);
        },
    );

    it('the two that imitate ammunition keep their own face, and only those', () => {
        const ownFace = WITH_COUNTERPART.filter(item => bagFace(item) === item).map(item => item.id).sort();
        expect(ownFace).toEqual(Object.keys(OWN_FACE).sort());
        for (const id of ownFace) {
            const item = getItemDef(id)!;
            expect(isThrowOnlyItem(lookalikeCounterpart(item)!), id).toBe(true);
            // Their own effect is reached from the bag: neither is throw-only.
            expect(bagItemActions(item, false), id).toContain('Use');
        }
        expect(itemNeedsPartyTarget(getItemDef('gravelyrock'))).toBe(true);
        expect(itemNeedsPartyTarget(getItemDef('gone_pebble'))).toBe(false);
    });

    it('the Reviser Seed alone stays off the fallen-teammate list, which the Reviver Seed opens', () => {
        expect(itemRevivesTeammate(getItemDef('reviver_seed'))).toBe(true);
        for (const id of NO_BODY_LIST) expect(itemRevivesTeammate(getItemDef(id)), id).toBe(false);
    });

    it('the Dropeye Seed and the Wander Gummi ask "who?", as the Eyedrop Seed and the Wonder Gummi do (#6643)', () => {
        for (const id of ['dropeye_seed', 'wander_gummi', 'eyedrop_seed', 'wonder_gummi']) {
            expect(itemNeedsPartyTarget(getItemDef(id)), id).toBe(true);
        }
    });

    it('wearing a face changes nothing about what the item IS: its own effect still runs', () => {
        for (const item of WITH_COUNTERPART) {
            const before = JSON.stringify(item.effect);
            bagAffordances(item);
            expect(getItemDef(item.id)!.effect, item.id).toBe(item.effect);
            expect(JSON.stringify(item.effect), item.id).toBe(before);
            if (bagFace(item) !== item) expect(bagFace(item).id, item.id).not.toBe(item.id);
        }
        expect(getItemDef('dropeye_seed')!.effect).toEqual({ kind: 'apply-status', status: 'dropeye' });
        expect(getItemDef('wander_gummi')!.effect).toEqual({ kind: 'apply-status', status: 'blinker' });
    });

    it('the two whose counterparts this game lacks are held items, whatever they wear', () => {
        const noRow = LOOKALIKES.filter(item => lookalikeCounterpart(item) === undefined);
        expect(noRow.map(item => item.id).sort()).toEqual(['gaggle_specs', 'no_slip_cap']);
        for (const item of noRow) {
            expect(bagFace(item), item.id).toBe(item);
            expect(item.effect.kind, item.id).toBe('held');
            expect(itemNeedsPartyTarget(item), item.id).toBe(false);
        }
    });
});
