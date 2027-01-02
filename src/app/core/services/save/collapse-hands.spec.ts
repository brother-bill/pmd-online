import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { BALANCE } from '../../../shared/config/balance.config';
import { PIT_ID } from '../../../shared/config/pit-config';
import { FUSIONS } from '../../../shared/lib/pokemon-data/fusions';
import { HELD_FORMES, townFormeOf } from '../../../shared/lib/pokemon-data/held-formes';
import { entryFormeSpecies } from '../../../shared/lib/pokemon-data/battle-formes';
import { useCollapseHeldItems } from '../../../../testing/collapse-held-items-switch';
import { PAGE_DIED, stopAtWrite } from '../../../../testing/stop-at-write';
import { DatabaseService, type PmdPitPartyMember, type PmdRosterEntry, type PmdRunState } from '../database/database.service';
import { fakeDatabaseService, type FakeCollection } from '../database/database.testing';
import { collapseSettlement, handIsLost, teamThatFell, toolsLost, withDraw, withoutLostOwnHands, type CollapseLosses } from './collapse-hands';
import { withRunMemberIds } from './member-ids';
import { RosterIdentityService } from './roster-identity.service';
import { SaveService } from './save.service';
import { carriedRunOf } from './suspended-runs';

/** What a collapse takes from the hands of the team that fell (owner, 2027-01-02). */

const AT = '2027-01-02T00:00:00.000Z';
const WHERE = 'tiny-woods';
const SOS = 'sos-settlement';
const member = (id: string, heldItem: string | null, over: Partial<PmdRosterEntry> = {}): PmdRosterEntry => ({
    id, species: 'Eevee', dexNo: 133, partySlot: 0, heldItem, level: 40, xp: 7, moves: ['Tackle'],
    isBossRecruit: false, recruitedAt: AT, ...over,
});

/** An id whose hand is lost (or kept) by the collapse `settlement` names, so a test picks its outcome. */
function hand(settlement: string, lost: boolean, tag = ''): string {
    for (let n = 0; ; n++) if (handIsLost(settlement, `r${tag}${n}`) === lost) return `r${tag}${n}`;
}

function setup(roster: PmdRosterEntry[], over: { runs?: PmdRunState[]; storage?: string[]; bag?: string[]; flags?: Record<string, boolean> } = {}) {
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: over.flags ?? {}, updatedAt: '' }],
        roster: roster.map(entry => ({ ...entry })),
        runStates: (over.runs ?? []).map(run => ({ ...run })),
        storage: (over.storage ?? []).map(itemId => ({ itemId, qty: 1 })) as unknown as Record<string, unknown>[],
        bag: (over.bag ?? []).map(itemId => ({ itemId, qty: 1 })),
    });
    const { pmdRoster, pmdRunState, pmdBag, pmdStorage, pmdProfile, pmdPendingGrants } = fake.collections;
    const page = stopAtWrite([pmdRoster, pmdRunState, pmdBag, pmdStorage, pmdProfile, pmdPendingGrants] as unknown as FakeCollection<Record<string, unknown>>[]);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: fake.service }] });
    const save = TestBed.inject(SaveService);
    return {
        page, save,
        roster: async () => new Map((await save.getRoster()).map(entry => [entry.id, entry])),
        runs: () => pmdRunState.rows as unknown as PmdRunState[],
        stored: async () => Object.fromEntries((await save.getStorage()).map(row => [row.itemId, row.qty + row.lockedQty])),
    };
}

/** A live collapse, as `DungeonScene.returnToHub` asks for it. */
const SEED = 41;
const LIVE = collapseSettlement(WHERE, SEED, 1, 77);
const collapse = (save: SaveService, team: string[], tools: string[] = []) => save.settleRunBag(
    { dungeonId: WHERE, runSeed: SEED, floorNumber: 3, belly: 50 }, [], { to: 'storage', round: 1, pay: { money: 0, stolenValue: 0 }, fell: { settlement: LIVE, team, tools } });

const frozen = (party: string[], over: Partial<PmdRunState> = {}): PmdRunState => ({
    id: WHERE, dungeonId: WHERE, runSeed: SEED, floorNumber: 3, belly: 50, inventory: [], status: 'awaiting-rescue', rescueJobId: 9,
    collapseSettlementId: SOS, walletAtCollapse: 0, updatedAt: AT, party: party.map(rosterId => ({ rosterId, hp: 0, maxHp: 9, pp: [] })), ...over,
});

/** The entry apart from its hand: what no collapse may touch. */
const besidesHand = ({ heldItem: _item, heldItemSticky: _stuck, ...rest }: PmdRosterEntry) => rest;

describe('the chance (`collapseItemLossPct`)', () => {
    it('ships off', () => expect(BALANCE.collapseTakesHeldItems).toBe(false));

    it('is one in two for each hand, by itself, however often it is asked', () => {
        const rounds = Array.from({ length: 4000 }, (_, n) => ['a', 'b'].map(id => handIsLost(collapseSettlement(WHERE, n * 7919, 1, 77), id)));
        const share = (hits: number) => hits / rounds.length;
        expect(share(rounds.filter(([a]) => a).length)).toBeCloseTo(0.5, 1);
        expect(share(rounds.filter(([, b]) => b).length)).toBeCloseTo(0.5, 1);
        // Both go in a quarter of them: one draw says nothing of the other
        expect(share(rounds.filter(([a, b]) => a && b).length)).toBeCloseTo(0.25, 1);
        expect(handIsLost(LIVE, 'a')).toBe(handIsLost(LIVE, 'a'));
    });

    it('a seed played again is another draw: it cannot be learned by trying', () => {
        const draws = Array.from({ length: 2000 }, (_, salt) => handIsLost(collapseSettlement(WHERE, SEED, 1, salt + 1), 'a'));
        expect(draws.filter(lost => lost).length / draws.length).toBeCloseTo(0.5, 1);
    });

    it('takes none at 0 and all at 1; half of one item, rounded down, would be all of them at one half', () => {
        const ids = Array.from({ length: 50 }, (_, n) => `m${n}`);
        expect(ids.some(id => handIsLost(LIVE, id, 0))).toBe(false);
        expect(ids.every(id => handIsLost(LIVE, id, 1))).toBe(true);
        expect(Math.floor(1 * (1 - BALANCE.collapseItemLossPct))).toBe(0);
        expect(ids.some(id => !handIsLost(LIVE, id))).toBe(true);
    });
});

describe('a live collapse (`settleRunBag`)', () => {
    const lost = hand(LIVE, true);
    const kept = hand(LIVE, false);
    const home = hand(LIVE, true, 'home');

    it('takes what was drawn from the team alone, and names it with who held it', async () => {
        const team = [member(lost, 'power_band', { nickname: 'Biscuit', heldItemSticky: true }), member(kept, 'zinc_band', { partySlot: 1 }), member(home, 'iron_thorn', { partySlot: -1 })];
        const s = setup(team);
        const settled = await collapse(s.save, [lost, kept]);
        expect(settled.taken).toEqual({ hands: [{ itemId: 'power_band', name: 'Biscuit', rosterId: lost }], fusions: [] });
        const after = await s.roster();
        expect([lost, kept, home].map(id => after.get(id)?.heldItem)).toEqual([null, 'zinc_band', 'iron_thorn']);
        expect(after.get(lost)?.heldItemSticky).toBe(false);
        expect([...after.values()].map(besidesHand)).toEqual(team.map(besidesHand));
        // It is gone, not put away
        expect(await s.stored()).toEqual({});
        expect(s.runs()).toEqual([]);
    });

    it('draws nothing for a run that does not ask, nor for one that comes home with its bag', async () => {
        const s = setup([member(lost, 'power_band')]);
        const run = { dungeonId: WHERE, runSeed: SEED, floorNumber: 3, belly: 50 };
        expect((await s.save.settleRunBag(run, [], { to: 'storage', round: 1 })).taken).toBeUndefined();
        expect((await s.save.settleRunBag(run, [], { to: 'bag', round: 1, fell: { settlement: LIVE, team: [lost], tools: [] } })).taken).toBeUndefined();
        expect((await s.roster()).get(lost)?.heldItem).toBe('power_band');
    });

    it('says so at once, for whoever draws the Pokémon in town', async () => {
        const s = setup([member(lost, 'griseous_core', { species: 'Giratina', dexNo: 487 })]);
        const heard: (string | null | undefined)[] = [];
        TestBed.inject(RosterIdentityService).changes.subscribe(({ after }) => heard.push(after.heldItem));
        await collapse(s.save, [lost]);
        expect(heard).toEqual([null]);
    });

    it('is the same draw, made once, whatever write the page dies before', async () => {
        for (let write = 1; ; write++) {
            const before = [member(lost, 'power_band'), member(kept, 'zinc_band', { partySlot: 1 })];
            const s = setup(before);
            s.page.dieAt(write);
            await collapse(s.save, [lost, kept]).catch((error: unknown) => expect(error).toBe(PAGE_DIED));
            const stopped = s.page.died();
            s.page.revive();
            await s.save.finishBagReturns();
            const after = await s.roster();
            const hands = [lost, kept].map(id => after.get(id)?.heldItem ?? null);
            // Before the row was written the run is not over, and nothing of it is taken
            expect([['power_band', 'zinc_band'], [null, 'zinc_band']], `write ${write}`).toContainEqual(hands);
            expect([...after.values()].map(besidesHand)).toEqual(before.map(besidesHand));
            expect(s.runs(), `write ${write}`).toEqual([]);

            // Town gives it another of the same, and the next visit takes nothing more
            await s.save.updateRosterEntry(lost, { heldItem: 'power_band' });
            await s.save.finishBagReturns();
            expect((await s.roster()).get(lost)?.heldItem, `write ${write}`).toBe('power_band');
            if (!stopped) {
                expect(hands).toEqual([null, 'zinc_band']);
                expect(write).toBeGreaterThan(4);
                return;
            }
        }
    });
});

describe('an item that gives a form (doc 109): lost from the hand, its Pokémon is in its ordinary form', () => {
    it.each(HELD_FORMES.map(row => [row.itemId, row] as const))('%s', async (itemId, row) => {
        const id = hand(LIVE, true);
        const before = member(id, itemId, { species: row.species, nickname: 'Same', shiny: true });
        const s = setup([before]);
        if (townFormeOf(before)) expect(townFormeOf(before)).toBe(row.forme.slice(row.species.length + 1));
        await collapse(s.save, [id]);
        const after = (await s.roster()).get(id)!;
        expect(after.heldItem).toBeNull();
        expect(townFormeOf(after)).toBe('');
        expect(entryFormeSpecies(after)).toBe(entryFormeSpecies({ ...before, heldItem: null }));
        expect(besidesHand(after)).toEqual(besidesHand(before));
    });
});

describe('a fusion tool lost from the bag (doc 113)', () => {
    it.each(FUSIONS.map(row => [row.displayName, row] as const))('%s: two complete Pokémon again', async (_name, row) => {
        const id = hand(LIVE, false);
        const partner = member('partner', 'zinc_band', { species: row.partner, partySlot: -1, nickname: 'Inside' });
        const { fusedWith: _note, ...plain } = member(id, 'power_band', { species: row.base });
        const fused: PmdRosterEntry = { ...plain, fusedWith: { id: 'partner', species: row.partner } };
        expect(entryFormeSpecies(fused)).toBe(row.forme);
        const s = setup([fused, partner]);
        const { taken } = await collapse(s.save, [id], [row.itemId]);
        expect(taken).toEqual({ hands: [], fusions: [{ itemId: row.itemId, name: row.base, partner: 'Inside' }] });
        expect([...(await s.roster()).values()]).toEqual([plain, partner]);
        expect(entryFormeSpecies(plain)).toBe(row.base);
    });

    it('ends the fusion of one that stayed in town, and no fusion another tool made', async () => {
        const s = setup([
            member('k', null, { species: 'Kyurem', partySlot: -1, fusedWith: { id: 'z', species: 'Zekrom' } }), member('z', null, { species: 'Zekrom', partySlot: -1 }),
            member('n', null, { species: 'Necrozma', partySlot: -1, fusedWith: { id: 's', species: 'Solgaleo' } }), member('s', null, { species: 'Solgaleo', partySlot: -1 }),
        ]);
        await collapse(s.save, [], ['dna_splicers']);
        const after = await s.roster();
        expect(after.size).toBe(4);
        expect(after.get('k')).not.toHaveProperty('fusedWith');
        expect(after.get('n')?.fusedWith).toEqual({ id: 's', species: 'Solgaleo' });
    });

    it.each([['storage', { storage: ['dna_splicers'] }], ['the bag', { bag: ['dna_splicers'] }]] as const)('ends none while another copy is in %s', async (_where, over) => {
        const s = setup([member('k', null, { species: 'Kyurem', fusedWith: { id: 'z', species: 'Zekrom' } }), member('z', null, { species: 'Zekrom', partySlot: -1 })],
            { storage: [...('storage' in over ? over.storage : [])], bag: [...('bag' in over ? over.bag : [])] });
        expect((await collapse(s.save, ['k'], ['dna_splicers'])).taken).toBeUndefined();
        expect((await s.roster()).get('k')?.fusedWith).toBeDefined();
    });

    it('toolsLost: what was there and is not now, and only a fusion tool', () => {
        const rows = (...ids: string[]) => ids.map(itemId => ({ itemId }));
        expect(toolsLost(rows('dna_splicers', 'n_solarizer', 'red_orb', 'oran_berry'), rows('n_solarizer'))).toEqual(['dna_splicers']);
    });
});

describe('an SOS given up, withdrawn or expired (`settleFrozenCollapse`)', () => {
    const lost = hand(SOS, true);
    const kept = hand(SOS, false);
    const down = hand(SOS, true, 'down');
    const sent = hand(SOS, true, 'sent');
    const team = () => [member(lost, 'red_orb', { species: 'Groudon' }), member(kept, 'zinc_band', { partySlot: 1 }), member(down, 'iron_thorn', { partySlot: 2 }), member(sent, 'power_band', { partySlot: -1 })];
    const sos = (over: Partial<PmdRunState> = {}) => {
        const row = frozen([lost, kept], { inventory: [{ itemKey: 'hearthflame_mask', count: 1 }, { itemKey: 'oran_berry', count: 4 }], sentHome: [sent], ...over });
        row.party![0].fallen = [down];
        return row;
    };
    const yes = () => true;

    describe('switched on', () => {
        useCollapseHeldItems(true);

        it('takes nothing while it waits, then the same draw: the standing and the fainted, never one sent home', async () => {
            const s = setup(team(), { runs: [sos()] });
            await s.save.finishBagReturns();
            await s.save.settleParkedHands();
            expect([...(await s.roster()).values()].map(entry => entry.heldItem)).toEqual(['red_orb', 'zinc_band', 'iron_thorn', 'power_band']);

            const heard: CollapseLosses[] = [];
            expect(await s.save.settleFrozenCollapse(s.runs()[0], yes, losses => heard.push(losses))).toBe(true);
            expect(heard).toEqual([{ hands: [{ itemId: 'red_orb', name: 'Groudon', rosterId: lost }, { itemId: 'iron_thorn', name: 'Eevee', rosterId: down }], fusions: [] }]);
            const after = await s.roster();
            expect([lost, kept, down, sent].map(id => after.get(id)?.heldItem)).toEqual([null, 'zinc_band', null, 'power_band']);
            expect([...after.values()].map(besidesHand)).toEqual(team().map(besidesHand));
            // The bag's own cut spares no form item now
            expect(await s.stored()).toEqual({ oran_berry: 2 });
        });

        it('is drawn once, whatever write the page dies before', async () => {
            for (let write = 1; ; write++) {
                const s = setup(team(), { runs: [sos()] });
                const row = structuredClone(s.runs()[0]);
                s.page.dieAt(write);
                await s.save.settleFrozenCollapse(row, yes).catch((error: unknown) => expect(error).toBe(PAGE_DIED));
                const stopped = s.page.died();
                s.page.revive();
                if (s.runs().length > 0) expect(await s.save.settleFrozenCollapse(row, yes)).toBe(true);
                const after = await s.roster();
                expect([lost, kept, down, sent].map(id => after.get(id)?.heldItem ?? null), `write ${write}`).toEqual([null, 'zinc_band', null, 'power_band']);
                expect([...after.values()].map(besidesHand)).toEqual(team().map(besidesHand));
                expect(await s.stored(), `write ${write}`).toEqual({ oran_berry: 2 });

                await s.save.updateRosterEntry(lost, { heldItem: 'red_orb' });
                expect(await s.save.settleFrozenCollapse(row, yes)).toBe(false);
                expect((await s.roster()).get(lost)?.heldItem).toBe('red_orb');
                if (!stopped) {
                    expect(write).toBeGreaterThan(5);
                    return;
                }
            }
        });

        it('a fusion tool offered to a rescuer comes back, so its fusion holds', async () => {
            const fused = [member(kept, null, { species: 'Kyurem', fusedWith: { id: 'z', species: 'Zekrom' } }), member('z', null, { species: 'Zekrom', partySlot: -1 })];
            const inventory = [{ itemKey: 'dna_splicers', count: 1 }];
            const s = setup(fused, { runs: [frozen([kept], { inventory, rescueRewardItem: 'dna_splicers' })] });
            await s.save.settleFrozenCollapse(s.runs()[0], yes);
            expect((await s.roster()).get(kept)?.fusedWith).toBeDefined();

            const gone = setup(fused, { runs: [frozen([kept], { inventory })] });
            await gone.save.settleFrozenCollapse(gone.runs()[0], yes);
            expect((await gone.roster()).get(kept)).not.toHaveProperty('fusedWith');
            expect((await gone.roster()).size).toBe(2);
        });

        it('waitsForRescue names the whole team that fell, and nobody of a run that was left', async () => {
            const s = setup(team(), { runs: [sos(), { ...frozen(['parked']), id: 'mt-steel', dungeonId: 'mt-steel', status: 'active' }] });
            const waits = await Promise.all([lost, kept, down, sent, 'parked'].map(id => s.save.waitsForRescue(id)));
            expect(waits).toEqual([true, true, true, false, false]);
        });
    });

    describe('switched off, as shipped', () => {
        useCollapseHeldItems(false);

        it('no hand is read, and a form item in the bag is kept', async () => {
            const s = setup(team(), { runs: [sos()] });
            const heard: CollapseLosses[] = [];
            expect(await s.save.settleFrozenCollapse(s.runs()[0], yes, losses => heard.push(losses))).toBe(true);
            expect([...(await s.roster()).values()]).toEqual(team());
            expect(await s.stored()).toEqual({ hearthflame_mask: 1, oran_berry: 2 });
            expect(heard).toEqual([]);
        });
    });
});

describe('the row that carries the draw', () => {
    it('teamThatFell: each once, the fainted too, without who went home', () => {
        const row = frozen(['a', 'b'], { sentHome: ['c'] });
        row.party![0].fallen = ['b', 'c', 'd'];
        expect(teamThatFell(row)).toEqual(['a', 'b', 'd']);
        expect(teamThatFell({})).toEqual([]);
    });

    it('goes to another device whole, and by the ids the members have now', () => {
        const party = withDraw([{ rosterId: 'a', hp: 1, maxHp: 2, pp: [3], fallen: ['b'] }], new Map([['a', { heldItem: 'power_band' }], ['k', { fusedWith: 'z' }]]));
        expect(party.map(({ rosterId, taken }) => [rosterId, taken])).toEqual([['a', { heldItem: 'power_band' }], ['k', { fusedWith: 'z' }]]);
        const row = { ...frozen([]), status: 'active' as const, party };
        expect(carriedRunOf(JSON.parse(JSON.stringify(row)))?.party).toEqual(party);
        const renamed = withRunMemberIds(row, id => `new-${id}`).party!;
        expect(renamed[0]).toMatchObject({ rosterId: 'new-a', fallen: ['new-b'], taken: { heldItem: 'power_band' } });
        expect(renamed[1]).toMatchObject({ rosterId: 'new-k', taken: { fusedWith: 'new-z' } });
        expect(withRunMemberIds(row, id => (id === 'b' ? 'srv' : id)).party![0].fallen).toEqual(['srv']);
        expect(withRunMemberIds(row, id => id)).toBe(row);
    });
});

it('the Pit\'s copies with no roster member are drawn as well, and a lost one never goes to storage', () => {
    const key = collapseSettlement(PIT_ID, SEED, 1, 77);
    const copy = (rosterId: string, heldItem: string | null, over: Partial<PmdPitPartyMember> = {}): PmdPitPartyMember =>
        ({ rosterId, species: 'Eevee', dexNo: 133, level: 9, xp: 1, moves: ['Tackle'], heldItem, ...over });
    const gone = hand(key, true);
    const stays = hand(key, false);
    const party = [copy(gone, 'power_band'), copy(gone, 'zinc_band', { handOwn: true }), copy(stays, 'iron_thorn', { handOwn: true }),
        copy('x', null, { fallenHands: ['power_band', 'zinc_band'] })];
    const { pitParty, lost } = withoutLostOwnHands(party, key);
    // The first is a roster member's slot, which `settleRunBag` draws
    expect(pitParty.slice(0, 3).map(({ heldItem }) => heldItem)).toEqual(['power_band', null, 'iron_thorn']);
    expect(lost[0]).toEqual({ itemId: 'zinc_band', name: 'Eevee' });
    expect((pitParty[3].fallenHands?.length ?? 0) + lost.length).toBe(3);
    expect(party[1].heldItem).toBe('zinc_band');
});
