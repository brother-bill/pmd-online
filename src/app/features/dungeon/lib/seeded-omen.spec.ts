import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { SEEDED_WEEKLY_MODIFIERS, seededRunFor, seededWeekFor, type SeededModifierId, type SeededWeek } from '@singularity/pmd-contracts';
import { enInstant, enText } from '../../../../testing/en-pack';
import { seededModifier } from './seeded-run';
import {
    SEEDED_OMEN_FRAME_KEYS,
    SEEDED_OMEN_KEYS,
    seededOmenArrivalLine,
    seededOmenForWeek,
    seededOmenLines,
    seededOmenName,
    seededOmenRunInfo,
} from './seeded-omen';

/**
 * The week's omen in words (doc 95 §1.2 to §1.4, RM-2): which run carries
 * one, every key in all three packs, and the words each place reads.
 */

const t = (key: string, params?: Record<string, string | number>) => enInstant(key, params);
const IDS = Object.keys(SEEDED_OMEN_KEYS) as SeededModifierId[];

/** The pack `lang` as parsed JSON (`en-pack.ts`'s two-path lookup). */
function pack(lang: 'en' | 'es' | 'ja'): Record<string, unknown> {
    const path = [`public/i18n/${lang}.json`, `apps/pmd-online/public/i18n/${lang}.json`]
        .map(candidate => join(process.cwd(), candidate))
        .find(existsSync);
    if (!path) throw new Error(`${lang}.json not found from ${process.cwd()}`);
    return JSON.parse(readFileSync(path, 'utf-8')) as Record<string, unknown>;
}

function at(root: Record<string, unknown>, key: string): unknown {
    let node: unknown = root;
    for (const part of key.split('.')) {
        if (typeof node !== 'object' || node === null) return undefined;
        node = (node as Record<string, unknown>)[part];
    }
    return node;
}

describe('seeded-omen (doc 95 §1.4, RM-2)', () => {
    it('has a row for every omen the rotation deals', () => {
        expect(new Set(IDS)).toEqual(new Set(SEEDED_WEEKLY_MODIFIERS.ids));
    });

    it('keys every omen line in en, es and ja, the log line under dungeon.log', () => {
        const keys = [
            ...IDS.flatMap(id => Object.values(SEEDED_OMEN_KEYS[id])),
            ...Object.values(SEEDED_OMEN_FRAME_KEYS),
            'dungeon.seeded.modifier.menu_label',
            'dungeon.seeded.share.weekly_omen',
        ];
        for (const lang of ['en', 'es', 'ja'] as const) {
            const root = pack(lang);
            for (const key of keys) expect(typeof at(root, key), `${lang} ${key}`).toBe('string');
        }
        for (const id of IDS) expect(SEEDED_OMEN_KEYS[id].arrival.startsWith('dungeon.log.seeded.modifier.')).toBe(true);
    });

    it('reads the omen off the run: the Weekly Trial from its first omen week, never the daily', () => {
        const first = SEEDED_WEEKLY_MODIFIERS.fromWeek;
        const week = seededWeekFor(first)!;
        expect(week.modifier).toBe('trawl');
        expect(seededModifier(week)).toBe('trawl');
        expect(seededModifier(seededWeekFor('2027-W03'))).toBe('hallucination');
        expect(seededModifier(seededWeekFor('2026-W52'))).toBeNull();
        expect(seededModifier(seededRunFor('2027-01-12'))).toBeNull();
        expect(seededModifier(null)).toBeNull();
        // A week built before the field existed reads as no omen, never undefined.
        const { modifier: _dropped, ...older } = week;
        expect(seededModifier(older as SeededWeek)).toBeNull();
        expect(seededOmenForWeek(first)).toBe('trawl');
        expect(seededOmenForWeek('2026-W52')).toBeNull();
    });

    it('names each omen in words, with its upside and its downside in one line each', () => {
        expect(seededOmenName(t, 'trawl')).toBe('Trawl');
        expect(seededOmenName(t, 'hallucination')).toBe('Hallucination');
        for (const id of IDS) {
            const lines = seededOmenLines(t, id);
            expect(lines.week).toBe(enInstant('dungeon.seeded.modifier.week', { omen: enText(SEEDED_OMEN_KEYS[id].name) }));
            expect(lines.week).toContain('omen');
            expect(lines.upside).toMatch(/^Upside: /);
            expect(lines.downside).toMatch(/^Downside: /);
            for (const line of [lines.upside, lines.downside]) expect(line).not.toContain('\n');
        }
    });

    it('logs the omen as a key the HUD resolves, naming it in the sentence', () => {
        for (const id of IDS) {
            const line = seededOmenArrivalLine(id);
            expect(line).toEqual({ key: SEEDED_OMEN_KEYS[id].arrival });
            expect(enText(line.key)).toContain(enText(SEEDED_OMEN_KEYS[id].name));
        }
    });

    it('gives the ground menu its run line', () => {
        expect(seededOmenRunInfo(t, 'trawl')).toBe('Weekly Trial · Omen: Trawl');
    });
});
