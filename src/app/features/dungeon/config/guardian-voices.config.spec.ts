import { describe, expect, it } from 'vitest';
import en from '../../../../../public/i18n/en.json';
import es from '../../../../../public/i18n/es.json';
import ja from '../../../../../public/i18n/ja.json';
import {
    BIDOOF_GUARDIAN_VOICE,
    GUARDIAN_NOTE_SLOTS,
    GUARDIAN_TEMPLATE_SLOTS,
    GUARDIAN_VOICES,
    guardianLineKey,
    guardianVoice,
    guardianVoiceKey,
    guardianVoiceLines,
} from './guardian-voices.config';
import type { GuardianVoice } from './guardian-voices.config';

/** #5072 R55: the guardian template in a boss's own voice. */

const PACKS = { en, es, ja } as const;

function lookup(pack: unknown, key: string): unknown {
    return key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], pack);
}

const VOICES = Object.entries(GUARDIAN_VOICES as Readonly<Record<string, GuardianVoice>>);

describe('guardian voices', () => {
    it('lists each slot once, in play order, and only slots the template knows', () => {
        const order: readonly string[] = [...GUARDIAN_TEMPLATE_SLOTS.slice(0, 15), ...GUARDIAN_NOTE_SLOTS, ...GUARDIAN_TEMPLATE_SLOTS.slice(15)];
        for (const [id, voice] of VOICES) {
            const at = voice.lines.map(slot => order.indexOf(slot));
            expect(at.every(i => i >= 0), id).toBe(true);
            expect([...at].sort((a, b) => a - b), id).toEqual(at);
            expect(new Set(at).size, id).toBe(at.length);
        }
    });

    it('has every voiced line in English, Spanish and Japanese, each its own', () => {
        for (const [id, voice] of VOICES) {
            for (const slot of voice.lines) {
                const key = guardianVoiceKey(id, slot);
                for (const [lang, pack] of Object.entries(PACKS)) {
                    const text = lookup(pack, key);
                    expect(typeof text, `${lang} ${key}`).toBe('string');
                    if (slot.startsWith('note.')) continue;
                    expect(text, `${lang} ${key} differs from the template`).not.toBe(lookup(pack, `story.guardian.${slot}`));
                }
            }
        }
    });

    it('keeps the template party-agnostic and the packs free of em dashes', () => {
        for (const line of guardianVoiceLines()) {
            for (const [lang, pack] of Object.entries(PACKS)) {
                const text = String(lookup(pack, `story.guardian.voice.${line}`));
                expect(text, `${lang} ${line}`).not.toContain('{{partner}}');
                expect(text, `${lang} ${line}`).not.toContain('—');
            }
        }
    });

    it('has no voiced line the table does not list', () => {
        const listed = new Set(guardianVoiceLines());
        const voiced = lookup(en, 'story.guardian.voice') as Record<string, Record<string, Record<string, string>>>;
        const inPack = Object.entries(voiced).flatMap(([id, groups]) =>
            Object.entries(groups).flatMap(([group, lines]) => Object.keys(lines).map(n => `${id}.${group}.${n}`)),
        );
        expect(inPack.filter(line => !listed.has(line))).toEqual([]);
    });

    it("keeps Bidoof's first-battle voice apart from the nine, to the intro's boss lines, each its own and with a business title (doc 60 §7 R4)", () => {
        expect(guardianVoice('tiny-woods')).toBeNull();
        const { dungeonId, voice } = BIDOOF_GUARDIAN_VOICE;
        const bossIntroLines = ['intro.1', 'intro.2', 'snap.1', 'snap.4', 'snap.5', 'snap.6', 'snap.7'];
        expect(voice.lines.every(slot => bossIntroLines.includes(slot))).toBe(true);
        for (const slot of voice.lines) {
            const key = guardianVoiceKey(dungeonId, slot);
            for (const [lang, pack] of Object.entries(PACKS)) {
                const text = lookup(pack, key);
                expect(typeof text, `${lang} ${key}`).toBe('string');
                expect(text, `${lang} ${key} differs from the template`).not.toBe(lookup(pack, `story.guardian.${slot}`));
            }
        }
        expect(guardianVoiceLines()).toEqual(expect.arrayContaining(voice.lines.map(slot => `tiny-woods.${slot}`)));
        expect(String(lookup(en, guardianVoiceKey(dungeonId, 'snap.4')))).toMatch(/associate/i);
    });

    it('falls back to the template for a slot the voice does not list, and to no note', () => {
        const heatran = { dungeonId: 'magma-cavern-pit', voice: guardianVoice('magma-cavern-pit')! };
        expect(guardianLineKey('intro.1', heatran)).toBe('story.guardian.voice.magma-cavern-pit.intro.1');
        expect(guardianLineKey('intro.3', heatran)).toBe('story.guardian.intro.3');
        expect(guardianLineKey('note.1', heatran)).toBe('story.guardian.voice.magma-cavern-pit.note.1');
        expect(guardianLineKey('note.2', heatran)).toBeNull();
        expect(guardianLineKey('snap.7')).toBe('story.guardian.snap.7');
        expect(guardianLineKey('note.1', null)).toBeNull();
        expect(guardianVoice('craggy-coast')).toBeNull();
    });
});
