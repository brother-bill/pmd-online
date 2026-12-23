import { BALANCE } from '../../config/balance.config';
import { getItemDef, ITEM_REGISTRY } from '../../config/item-registry';
import type { ItemDef } from '../../config/item-registry';
import {
    bagFace,
    itemNeedsPartyTarget,
    itemRestoresOneMove,
    moveRestoreRows,
    partyTargetRow,
    partyTargetRows,
    type PartyTargetMember,
} from './item-target';

/**
 * The bag's item-target picker (owner, 2026-09-21): who an item may be used
 * on, and the one fact that decides the pick.
 *
 * Two halves are asserted here and nowhere else:
 *  - the CLOSED list of effect kinds that take a party target, because the
 *    engine re-asks the same predicate and a drift between them would let
 *    the menu offer a target the handler then ignores; and
 *  - "disabled" meaning *the item cannot apply*, never merely "wasteful" —
 *    the row a player cannot pick has to be one the engine would refuse.
 */

function member(overrides: Partial<PartyTargetMember> = {}): PartyTargetMember {
    return {
        id: 'player',
        name: 'Pikachu',
        isLeader: true,
        moves: ['Thunder Shock'],
        moveSlots: [{ currentPp: 10, maxPp: 20 }],
        statuses: [],
        ...overrides,
        stats: {
            hp: 20,
            maxHp: 40,
            level: 12,
            atk: 11,
            def: 9,
            spAtk: 14,
            spDef: 10,
            speed: 10,
            travelSpeed: 1,
            iq: 80,
            ...overrides.stats,
        },
    };
}

const def = (id: string): ItemDef => {
    const found = getItemDef(id);
    if (!found) throw new Error(`no such item: ${id}`);
    return found;
};

describe('itemNeedsPartyTarget', () => {
    it.each([
        ['oran_berry', 'heal-hp'],
        ['rawst_berry', 'cure-status'],
        ['elixir', 'restore-pp'],
        ['max_elixir', 'restore-pp'],
        ['protein', 'permanent-stat'],
        ['joy_seed', 'level-change'],
        ['quick_seed', 'travel-speed'],
        ['tm_ice_beam', 'teach-move'],
        ['wonder_gummi', 'iq-gain'],
    ])('%s (%s) asks who it lands on', (id, kind) => {
        expect(def(id).effect.kind).toBe(kind);
        expect(itemNeedsPartyTarget(def(id))).toBe(true);
    });

    it.each([
        // Belly belongs to the RUN, not to a member.
        ['apple_red', 'heal-belly'],
        // Aimed at the tile in front of the user, not at a teammate.
        ['blast_seed', 'damage'],
        // The room's, the team's, or the user's own exit.
        ['luminous_orb', 'room-effect'],
        ['escape_orb', 'escape'],
        ['cleanse_orb', 'cleanse-sticky'],
        // Passive / spent somewhere other than the bag.
        ['reviver_seed', 'revive'],
        ['power_band', 'held'],
    ])('%s (%s) keeps the flow it had', (id, kind) => {
        expect(def(id).effect.kind).toBe(kind);
        expect(itemNeedsPartyTarget(def(id))).toBe(false);
    });

    it('is total over the registry and never throws on an unknown item', () => {
        for (const item of Object.values(ITEM_REGISTRY)) {
            expect(typeof itemNeedsPartyTarget(item)).toBe('boolean');
        }
        expect(itemNeedsPartyTarget(undefined)).toBe(false);
    });
});

/**
 * A lookalike (doc 06 §3.12) asks what its counterpart asks, and shows its
 * counterpart's row, so the bag menu never gives the disguise away.
 */
describe('lookalikes in the target picker', () => {
    it.each([
        ['oren_berry', 'oran_berry'],
        ['mix_elixir', 'max_elixir'],
        ['via_seed', 'vile_seed'],
        ['dough_seed', 'doom_seed'],
        ['reviser_seed', 'reviver_seed'],
    ])('%s asks what %s asks', (id, counterpart) => {
        expect(def(id).effect.kind).toBe('lookalike');
        expect(itemNeedsPartyTarget(def(id))).toBe(itemNeedsPartyTarget(def(counterpart)));
    });

    // The lookalikes whose effect is an ordinary kind (#6643): an
    // `apply-status` seed or Gummi wears the "who?" of what it imitates,
    // and its own kind never decides the prompt.
    it.each([
        ['dropeye_seed', 'eyedrop_seed', true],
        ['wander_gummi', 'wonder_gummi', true],
        ['slip_seed', 'sleep_seed', false],
    ])('%s asks what %s asks, whatever its own effect kind', (id, counterpart, asks) => {
        expect(def(id).effect.kind).toBe('apply-status');
        expect(bagFace(def(id))).toBe(def(counterpart));
        expect(itemNeedsPartyTarget(def(id))).toBe(asks);
        expect(itemNeedsPartyTarget(def(counterpart))).toBe(asks);
    });

    it('a Dropeye Seed offered to clear eyes is refused as an Eyedrop Seed would be', () => {
        const clear = member();
        const blinded = member({ statuses: [{ type: 'blinker' }] });
        for (const who of [clear, blinded]) {
            expect(partyTargetRow(def('dropeye_seed'), who)).toEqual(partyTargetRow(def('eyedrop_seed'), who));
            expect(partyTargetRow(def('wander_gummi'), who)).toEqual(partyTargetRow(def('wonder_gummi'), who));
        }
        expect(partyTargetRow(def('dropeye_seed'), clear).disabled).toBe(true);
        expect(partyTargetRow(def('dropeye_seed'), blinded).disabled).toBe(false);
    });

    it('the Gaggle Specs wear the Goggle Specs’ face, and neither asks who (#7051)', () => {
        expect(bagFace(def('gaggle_specs'))).toBe(def('goggle_specs'));
        expect(itemNeedsPartyTarget(def('gaggle_specs'))).toBe(false);
    });

    it('an item with no counterpart, or only ammunition to imitate, is its own face', () => {
        for (const id of ['oran_berry', 'no_slip_cap', 'gravelyrock', 'gone_pebble']) {
            expect(bagFace(def(id)), id).toBe(def(id));
        }
    });

    it('the Gravelyrock asks for its eater, and the Gone Pebble is its user’s own', () => {
        expect(itemNeedsPartyTarget(def('gravelyrock'))).toBe(true);
        expect(itemNeedsPartyTarget(def('gone_pebble'))).toBe(false);
    });

    it('shows the counterpart’s row, refusal and all', () => {
        const full = member({ stats: { hp: 40, maxHp: 40 } as PartyTargetMember['stats'] });
        expect(partyTargetRow(def('oren_berry'), full)).toEqual(partyTargetRow(def('oran_berry'), full));
        expect(partyTargetRow(def('oren_berry'), full).disabled).toBe(true);
        const hurt = member();
        expect(partyTargetRow(def('oren_berry'), hurt)).toEqual(partyTargetRow(def('oran_berry'), hurt));
        expect(partyTargetRow(def('dough_seed'), hurt)).toEqual(partyTargetRow(def('doom_seed'), hurt));
        // No targeted counterpart (a Gravelerock is thrown): the level.
        expect(partyTargetRow(def('gravelyrock'), hurt).fact).toEqual(partyTargetRow(def('vile_seed'), hurt).fact);
        expect(partyTargetRow(def('gravelyrock'), hurt).disabled).toBe(false);
    });

    it('keeps the Mix Elixir’s disguise: a Linoone or not, every row is the Max Elixir’s (owner, 2026-12-15)', () => {
        for (const who of [member({ name: 'Linoone' }), member(), member({ name: 'Zigzagoon' })]) {
            expect(partyTargetRow(def('mix_elixir'), who)).toEqual(partyTargetRow(def('max_elixir'), who));
        }
        const full = member({ name: 'Pikachu', moveSlots: [{ currentPp: 20, maxPp: 20 }] });
        expect(partyTargetRow(def('mix_elixir'), full)).toEqual(partyTargetRow(def('max_elixir'), full));
        expect(partyTargetRow(def('mix_elixir'), full).disabled).toBe(true);
    });
});

/**
 * The second question (owner, 2026-09-22): WHICH MOVE an Elixir tops up.
 *
 * Asked of the effect and never of the two drink ids, so the Leppa Berry —
 * the third single-move PP item in the registry — gets the picker for free,
 * and a Max Elixir never grows a step it has no choice to make.
 */
describe('itemRestoresOneMove', () => {
    it.each(['elixir', 'leppa_berry'])('%s restores ONE move, so it asks which', id => {
        expect(itemRestoresOneMove(def(id))).toBe(true);
    });

    it('a Max Elixir reaches every slot — nothing to choose', () => {
        expect((def('max_elixir').effect as { amount: unknown }).amount).toBe('all');
        expect(itemRestoresOneMove(def('max_elixir'))).toBe(false);
    });

    it('is total over the registry and never throws on an unknown item', () => {
        for (const item of Object.values(ITEM_REGISTRY)) {
            expect(typeof itemRestoresOneMove(item)).toBe('boolean');
        }
        expect(itemRestoresOneMove(undefined)).toBe(false);
    });

    it('every single-move PP item in the registry asks, and only those', () => {
        for (const item of Object.values(ITEM_REGISTRY)) {
            const single =
                item.effect.kind === 'restore-pp' && item.effect.amount !== 'all';
            expect(itemRestoresOneMove(item), item.id).toBe(single);
        }
    });
});

describe('moveRestoreRows — one row per slot, in slot order', () => {
    it('carries the PP a slot has and greys the ones with no room', () => {
        const rows = moveRestoreRows([
            { name: 'Scratch', currentPp: 12, maxPp: 35 },
            { name: 'Ember', currentPp: 25, maxPp: 25 },
        ]);
        expect(rows).toEqual([
            {
                name: 'Scratch',
                fact: { key: 'story.bag.target.pp', params: { current: 12, max: 35 } },
                disabled: false,
            },
            { name: 'Ember', fact: { key: 'story.bag.target.pp-full' }, disabled: true },
        ]);
    });

    it('a Pokémon with no moves has no rows — the picker declines to open', () => {
        expect(moveRestoreRows([])).toEqual([]);
    });
});

describe('partyTargetRow — the fact, and when the item cannot apply', () => {
    it('an Elixir shows summed PP and is refused at full PP', () => {
        const low = partyTargetRow(def('elixir'), member());
        expect(low.disabled).toBe(false);
        expect(low.fact).toEqual({
            key: 'story.bag.target.pp',
            params: { current: 10, max: 20 },
        });

        const full = partyTargetRow(
            def('elixir'),
            member({ moveSlots: [{ currentPp: 20, maxPp: 20 }] }),
        );
        expect(full.disabled).toBe(true);
        expect(full.fact.key).toBe('story.bag.target.pp-full');
    });

    it('a Max Elixir reads the same PP rule as an Elixir', () => {
        const rows = partyTargetRows(def('max_elixir'), [
            member({ id: 'a', moveSlots: [{ currentPp: 5, maxPp: 20 }] }),
            member({ id: 'b', moveSlots: [{ currentPp: 20, maxPp: 20 }] }),
        ]);
        expect(rows.map(row => row.disabled)).toEqual([false, true]);
    });

    it('a Pokémon with no move slots has no PP to restore', () => {
        const row = partyTargetRow(def('elixir'), member({ moves: [], moveSlots: [] }));
        expect(row.disabled).toBe(true);
        expect(row.fact.key).toBe('story.bag.target.pp-full');
    });

    it('a TM greys what already knows the move and what cannot learn it', () => {
        const tm = def('tm_ice_beam');
        const move = (tm.effect as { move: string }).move;

        const knows = partyTargetRow(tm, member({ id: 'k', moves: [move] }), { k: true });
        expect(knows.disabled).toBe(true);
        expect(knows.fact).toEqual({ key: 'story.bag.target.tm-knows', params: { move } });

        const cannot = partyTargetRow(tm, member({ id: 'c' }), { c: false });
        expect(cannot.disabled).toBe(true);
        expect(cannot.fact).toEqual({ key: 'story.bag.target.tm-cannot', params: { move } });

        const can = partyTargetRow(tm, member({ id: 'y' }), { y: true });
        expect(can.disabled).toBe(false);
        expect(can.fact).toEqual({ key: 'story.bag.target.tm-can', params: { move } });
    });

    it('an unresolved learnset says so and stays pickable', () => {
        // The dex read is in flight: a row that greys now and un-greys a tick
        // later is a cursor trap, and the engine refuses an incompatible disc
        // without consuming it anyway.
        const row = partyTargetRow(def('tm_ice_beam'), member(), {});
        expect(row.disabled).toBe(false);
        expect(row.fact.key).toBe('story.bag.target.tm-checking');
    });

    it('a vitamin names its stat through the shared stat-label table', () => {
        const row = partyTargetRow(def('protein'), member());
        expect(row.disabled).toBe(false);
        expect(row.fact).toEqual({
            key: 'story.bag.target.stat',
            params: { stat: { key: 'dungeon.log.stat.name.atk' }, value: 11 },
        });
    });

    it('a Life Seed names Max HP — the stat only the item union reaches', () => {
        const row = partyTargetRow(def('life_seed'), member());
        expect(row.fact.params?.['stat']).toEqual({ key: 'dungeon.log.stat.name.maxHp' });
        expect(row.fact.params?.['value']).toBe(40);
    });

    it('a Joy Seed shows the level and never refuses; a Doom Seed stops at Lv 1', () => {
        expect(partyTargetRow(def('joy_seed'), member()).fact).toEqual({
            key: 'story.bag.target.level',
            params: { level: 12 },
        });
        expect(partyTargetRow(def('joy_seed'), member({ stats: { level: 1 } as never })).disabled)
            .toBe(false);

        const floored = partyTargetRow(
            def('doom_seed'),
            member({ stats: { ...member().stats, level: 1 } }),
        );
        expect(floored.disabled).toBe(true);
        expect(floored.fact.key).toBe('story.bag.target.level-min');
    });

    it('an Oran Berry is refused only at full HP — a partial heal is the player′s call', () => {
        expect(partyTargetRow(def('oran_berry'), member()).disabled).toBe(false);
        const full = partyTargetRow(
            def('oran_berry'),
            member({ stats: { ...member().stats, hp: 40 } }),
        );
        expect(full.disabled).toBe(true);
        expect(full.fact.key).toBe('story.bag.target.hp-full');
    });

    it('a cure berry counts only the statuses IT cures', () => {
        const rawst = def('rawst_berry');
        expect((rawst.effect as { statuses: string[] }).statuses).toContain('burn');

        const burned = partyTargetRow(rawst, member({ statuses: [{ type: 'burn' }] }));
        expect(burned.disabled).toBe(false);
        expect(burned.fact).toEqual({ key: 'story.bag.target.status', params: { count: 1 } });

        // Asleep, but not burned: nothing to cure, and its guard to give (doc 07 §6).
        const asleep = partyTargetRow(rawst, member({ statuses: [{ type: 'sleep' }] }));
        expect(asleep.disabled).toBe(false);
        expect(asleep.fact.key).toBe('story.bag.target.status-guard');
        // The Eyedrop Seed leaves none, so with nothing in the eyes it is refused.
        const seed = partyTargetRow(def('eyedrop_seed'), member({ statuses: [{ type: 'sleep' }] }));
        expect(seed.disabled).toBe(true);
        expect(seed.fact.key).toBe('story.bag.target.status-none');
    });

    it('a cure-all berry counts every status present', () => {
        const heal = Object.values(ITEM_REGISTRY).find(
            item => item.effect.kind === 'cure-status' && item.effect.statuses === 'all',
        );
        expect(heal).toBeDefined();
        const row = partyTargetRow(
            heal!,
            member({ statuses: [{ type: 'burn' }, { type: 'sleep' }] }),
        );
        expect(row.fact).toEqual({ key: 'story.bag.target.status', params: { count: 2 } });
    });

    it('a Quick Seed is refused by someone already at the item speed level', () => {
        expect(partyTargetRow(def('quick_seed'), member()).fact.key).toBe(
            'story.bag.target.speed-normal',
        );
        const quick = partyTargetRow(
            def('quick_seed'),
            member({
                stats: { ...member().stats, travelSpeed: BALANCE.itemTravelSpeedLevel },
            }),
        );
        expect(quick.disabled).toBe(true);
        expect(quick.fact.key).toBe('story.bag.target.speed-already');
    });

    it('a Gummi shows IQ and is never refused', () => {
        const row = partyTargetRow(def('wonder_gummi'), member());
        expect(row.disabled).toBe(false);
        expect(row.fact).toEqual({ key: 'story.bag.target.iq', params: { iq: 80 } });
    });

    it('keeps party order and carries the leader flag through', () => {
        const rows = partyTargetRows(def('elixir'), [
            member({ id: 'player', name: 'Pikachu', isLeader: true }),
            member({ id: 'ally-1', name: 'Bulbasaur', isLeader: false }),
        ]);
        expect(rows.map(row => [row.id, row.isLeader])).toEqual([
            ['player', true],
            ['ally-1', false],
        ]);
    });

    it('every party-targeted item yields a row for every member', () => {
        const targeted = Object.values(ITEM_REGISTRY).filter(itemNeedsPartyTarget);
        expect(targeted.length).toBeGreaterThan(20);
        for (const item of targeted) {
            const rows = partyTargetRows(item, [member({ id: 'a' }), member({ id: 'b' })]);
            expect(rows).toHaveLength(2);
            for (const row of rows) expect(row.fact.key.startsWith('story.bag.target.')).toBe(true);
        }
    });
});
