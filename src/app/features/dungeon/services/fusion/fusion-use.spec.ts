import { describe, expect, it } from 'vitest';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import type { LogLine } from '../../../../shared/lib/log-line/log-line';
import { enText } from '../../../../../testing/en-pack';
import { baseFact, fusionPartners, fusionTeam, partnerFact } from './fusion-use';

/** Who can fuse with whom, and every refusal in the player's words (doc 113 §3). */

const SPLICERS = 'dna_splicers';
const mon = (id: string, species: string, extra: Partial<PmdRosterEntry> = {}): PmdRosterEntry => ({
    id, species, dexNo: 1, level: 60, xp: 0, moves: [], partySlot: -1, isBossRecruit: true, recruitedAt: '2027-01-01T00:00:00.000Z', ...extra,
});
const words = ({ key, params }: LogLine) => enText(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name]));
const kyurem = (extra: Partial<PmdRosterEntry> = {}) => mon('kyurem', 'Kyurem', { partySlot: 0, ...extra });
const fusedKyurem = kyurem({ fusedWith: { id: 'zekrom', species: 'Zekrom' } });
const zekrom = (extra: Partial<PmdRosterEntry> = {}) => mon('zekrom', 'Zekrom', extra);

interface Away { runs?: string[]; waiting?: string[] }
const teamOf = (roster: PmdRosterEntry[], { runs = [], waiting = [] }: Away = {}) =>
    fusionTeam(roster, runs.map(rosterId => ({ party: [{ rosterId }] })) as never, new Set(waiting));
const base = (entry: PmdRosterEntry, others: PmdRosterEntry[], item = SPLICERS, away?: Away) => {
    const { fact, refused } = baseFact(item, entry, teamOf([entry, ...others], away));
    return [refused, words(fact)];
};
const partner = (entry: PmdRosterEntry, others: PmdRosterEntry[], away?: Away) => {
    const { fact, refused } = partnerFact(others[0], entry, teamOf([entry, ...others], away));
    return [refused, words(fact)];
};

describe('the first list: who uses the item', () => {
    it('offers Kyurem the partners it has here, in the party or the box', () => {
        expect(base(kyurem(), [zekrom()])).toEqual([false, 'can fuse with: Zekrom']);
        expect(base(kyurem({ partySlot: -1 }), [mon('r', 'Reshiram'), zekrom()])).toEqual([false, 'can fuse with: Zekrom, Reshiram']);
    });

    it('offers a fused one to be separated', () => {
        expect(base(fusedKyurem, [zekrom({ nickname: 'Volt' })])).toEqual([false, 'fused with Volt, pick it to separate them']);
    });

    it.each<[string, PmdRosterEntry, PmdRosterEntry[], string, Away | undefined, string]>([
        ['another species', mon('a', 'Zekrom'), [kyurem()], SPLICERS, undefined, 'only Kyurem can use it'],
        ['another item', kyurem(), [zekrom()], 'n_solarizer', undefined, 'only Necrozma can use it'],
        ['one stored as the form', mon('b', 'Kyurem-Black'), [zekrom()], SPLICERS, undefined, 'it is always in this form, so it can neither fuse nor separate'],
        ['nobody to fuse with', kyurem(), [mon('s', 'Solgaleo')], SPLICERS, undefined, 'it needs one of these on your team: Zekrom, Reshiram'],
        ['out on a saved run', kyurem(), [zekrom()], SPLICERS, { runs: ['kyurem'] }, 'it\'s out on a saved run, so finish that run first'],
        ['fused, and out on a saved run', fusedKyurem, [zekrom()], SPLICERS, { runs: ['kyurem'] }, 'it\'s out on a saved run, so finish that run first'],
        ['still waiting for the Guild', kyurem(), [zekrom()], SPLICERS, { waiting: ['kyurem'] }, 'its registration with the Guild is still waiting'],
    ])('refuses %s', (_why, entry, others, item, away, line) => {
        expect(base(entry, others, item, away)).toEqual([true, line]);
    });

    it('separates a fused one that is still waiting for the Guild', () => {
        expect(base(fusedKyurem, [zekrom()], SPLICERS, { waiting: ['kyurem', 'zekrom'] })[0]).toBe(false);
    });

    it('does not part Dawn Wings with Dusk Mane’s item', () => {
        const dawn = mon('n', 'Necrozma', { fusedWith: { id: 'l', species: 'Lunala' } });
        expect(base(dawn, [mon('l', 'Lunala')], 'n_solarizer')).toEqual(
            [true, 'it is fused with Lunala, and only Separate at Chansey\'s desk or that fusion\'s own item parts them']);
        expect(base(dawn, [mon('l', 'Lunala')], 'n_lunarizer')[0]).toBe(false);
    });
});

describe('the second list: whom it fuses with', () => {
    it('lists everyone of its partners’ species and nobody else', () => {
        const roster = [kyurem(), zekrom(), mon('z2', 'Zekrom'), mon('r', 'Reshiram'), mon('p', 'Pikachu'), mon('b', 'Kyurem-Black')];
        expect(fusionPartners(SPLICERS, roster[0], roster).map(({ id }) => id)).toEqual(['zekrom', 'z2', 'r']);
        expect(fusionPartners('n_solarizer', roster[0], roster)).toEqual([]);
    });

    it('says what the two become', () => {
        expect(partner(zekrom(), [kyurem()])).toEqual([false, 'together they are Black Kyurem']);
        expect(partner(mon('r', 'Reshiram'), [kyurem()])).toEqual([false, 'together they are White Kyurem']);
    });

    it.each<[string, PmdRosterEntry, PmdRosterEntry[], Away | undefined, string]>([
        ['one in the party', zekrom({ partySlot: 1 }), [kyurem()], undefined, 'it\'s in your party, so send it to rest at Chansey\'s desk first'],
        ['one in another fusion', zekrom(), [kyurem({ id: 'k2' }), fusedKyurem], undefined, 'it is already fused with Kyurem'],
        ['one out on a saved run', zekrom(), [kyurem()], { runs: ['zekrom'] }, 'it\'s out on a saved run, so finish that run first'],
        ['one waiting for the Guild', zekrom(), [kyurem()], { waiting: ['zekrom'] }, 'its registration with the Guild is still waiting'],
    ])('refuses %s', (_why, entry, others, away, line) => {
        expect(partner(entry, others, away)).toEqual([true, line]);
    });
});
