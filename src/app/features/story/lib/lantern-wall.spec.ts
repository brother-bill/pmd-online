import { LANTERN_WORDS, LANTERN_WORD_GROUPS, type LanternWord, type StoryLantern } from '@singularity/pmd-contracts';
import en from '../../../../../public/i18n/en.json';
import es from '../../../../../public/i18n/es.json';
import ja from '../../../../../public/i18n/ja.json';
import {
    LANTERN_OWNERS,
    LANTERN_TOWNSFOLK,
    LANTERN_TOWN_WORDS,
    townsfolkLanterns,
    type LanternTownState,
} from '../config/lantern-townsfolk.config';
import {
    canWriteLantern,
    lanternGroupKey,
    lanternGroupOf,
    lanternOwnerKey,
    lanternPickerGroups,
    lanternTextKey,
    lanternWallRows,
    lanternWordKey,
} from './lantern-wall';

/** The wall as the panel and the square read it (doc 92 §2.5, §3, §4, §7). */

const own = (word: string, dayKey = '2026-12-16'): StoryLantern => ({ word, writtenAt: `${dayKey}T12:00:00.000Z`, dayKey });

function lookup(pack: unknown, key: string): unknown {
    return key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], pack);
}

describe('lanternWallRows', () => {
    const town = townsfolkLanterns({ act2: true, act4: false, savings: null, kecleonDinner: false });

    it('lists yours first, then the town, then the server sample', () => {
        const rows = lanternWallRows({
            own: own('blue-step'),
            townsfolk: town,
            server: { dayKey: '2026-12-16', lanterns: [{ word: 'warm-kitchen' }], lit: 3, nextRollAt: '' },
        });
        expect(rows[0]).toEqual({ kind: 'own', text: { kind: 'word', word: 'blue-step' } });
        expect(rows.slice(1, 1 + town.length).every(row => row.kind === 'town')).toBe(true);
        expect(rows.at(-1)).toEqual({ kind: 'other', text: { kind: 'word', word: 'warm-kitchen' } });
    });

    it("offline, and with no lantern of the save's own, is the town's alone: no empty rows, nothing else", () => {
        const rows = lanternWallRows({ own: null, townsfolk: town, server: null });
        expect(rows).toHaveLength(town.length);
        expect(rows.every(row => row.kind === 'town')).toBe(true);
    });

    it('drops a saved word this build does not list (a newer build wrote it)', () => {
        expect(lanternWallRows({ own: own('a-word-from-the-future'), townsfolk: [], server: null })).toEqual([]);
    });
});

describe('canWriteLantern (once a game day)', () => {
    it('writes with no lantern yet, or one from another day, and not twice in one day', () => {
        expect(canWriteLantern(null, '2026-12-16')).toBe(true);
        expect(canWriteLantern(own('dusk', '2026-12-15'), '2026-12-16')).toBe(true);
        expect(canWriteLantern(own('dusk', '2026-12-16'), '2026-12-16')).toBe(false);
    });
});

describe('the picker (doc 92 §3)', () => {
    it("is §3's forty words under its six headings, in order", () => {
        const groups = lanternPickerGroups();
        expect(groups.map(entry => entry.group)).toEqual([...LANTERN_WORD_GROUPS]);
        expect(groups.flatMap(entry => entry.words)).toEqual(LANTERN_WORDS.map(word => word.id));
        expect(groups.flatMap(entry => entry.words)).toHaveLength(40);
    });

    it('finds the heading a word sits under', () => {
        expect(lanternGroupOf('blue-step')).toBe('places');
        expect(lanternGroupOf('blank')).toBe('bonds');
        expect(lanternGroupOf('nope')).toBeNull();
    });
});

describe('the packs (doc 92 §3, §4)', () => {
    const packs = { en, es, ja } as const;
    const keys = [
        ...LANTERN_WORDS.map(word => lanternWordKey(word.id as LanternWord)),
        ...LANTERN_TOWN_WORDS.map(id => lanternTextKey({ kind: 'town', id })),
        ...LANTERN_OWNERS.map(lanternOwnerKey),
        ...LANTERN_WORD_GROUPS.map(lanternGroupKey),
    ];

    it.each(Object.keys(packs))('%s carries every word, town word, owner and heading', locale => {
        const pack = packs[locale as keyof typeof packs];
        const missing = keys.filter(key => typeof lookup(pack, key) !== 'string' || lookup(pack, key) === '');
        expect(missing).toEqual([]);
    });

    it('holds every word to 28 characters in en and es, 14 in ja', () => {
        const limits = { en: 28, es: 28, ja: 14 } as const;
        for (const [locale, limit] of Object.entries(limits)) {
            const pack = packs[locale as keyof typeof packs];
            const long = LANTERN_WORDS.map(word => [word.id, String(lookup(pack, lanternWordKey(word.id as LanternWord)))] as const).filter(
                ([, text]) => [...text].length > limit,
            );
            expect(long, locale).toEqual([]);
        }
    });

    it('takes the English of §3 for the words', () => {
        expect(lookup(en, lanternWordKey('treasure-box'))).toBe('a treasure box nobody opened');
        expect(lookup(en, lanternWordKey('blank'))).toBe('(left blank)');
    });
});

describe('townsfolkLanterns (doc 92 §4)', () => {
    const state = (over: Partial<LanternTownState>): LanternTownState => ({
        act2: true,
        act4: false,
        savings: null,
        kecleonDinner: false,
        ...over,
    });
    const owners = (over: Partial<LanternTownState>) => townsfolkLanterns(state(over)).map(row => row.owner);

    it('hangs nothing before the first festival', () => {
        expect(townsfolkLanterns(state({ act2: false }))).toEqual([]);
    });

    it("hangs A2-4b's nine after it, Jirachi's blank among them", () => {
        const rows = townsfolkLanterns(state({}));
        expect(rows).toHaveLength(9);
        expect(rows.find(row => row.owner === 'jirachi')?.text).toEqual({ kind: 'word', word: 'blank' });
        expect(rows.find(row => row.owner === 'manaphy')?.text).toEqual({ kind: 'town', id: 'manaphy' });
    });

    it("from A4-4a on, replaces the Kecleon brothers' and Jirachi's and adds the Act 4 rows", () => {
        const list = owners({ act4: true, savings: 'refuse', kecleonDinner: true });
        expect(list).not.toContain('kecleon');
        expect(list).not.toContain('tmshop');
        expect(list).not.toContain('jirachi');
        for (const kept of ['munchlax', 'kangaskhan', 'pachirisu', 'smeargle', 'ampharos', 'manaphy']) expect(list).toContain(kept);
        for (const added of ['tyranitar', 'zangoose', 'nib', 'whiscash', 'ogerpon', 'partner-jirachi']) expect(list).toContain(added);
    });

    it("follows the save's choices: Bidoof's savings, and the Kecleon brothers' dinner", () => {
        expect(owners({ act4: true, savings: 'refuse' })).toContain('bidoof-gang');
        expect(owners({ act4: true, savings: 'refuse' })).not.toContain('bidoof');
        expect(owners({ act4: true, savings: 'take' })).toContain('bidoof');
        expect(owners({ act4: true, savings: null })).not.toContain('bidoof');

        const dinner = townsfolkLanterns(state({ act4: true, kecleonDinner: true })).filter(row => row.owner === 'kecleon-brothers');
        expect(dinner.map(row => row.text)).toEqual([{ kind: 'town', id: 'kecleon-dinner' }]);
        const apart = townsfolkLanterns(state({ act4: true, kecleonDinner: false })).filter(row => row.owner === 'kecleon-brothers');
        expect(apart.map(row => row.text)).toEqual([
            { kind: 'word', word: 'old-sign' },
            { kind: 'word', word: 'old-sign' },
        ]);
    });

    it('leaves out Latias, Latios, the hero and the Partner', () => {
        const all = LANTERN_TOWNSFOLK.map(row => row.owner as string);
        for (const absent of ['latias', 'latios', 'hero', 'partner']) expect(all).not.toContain(absent);
    });
});
