import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { KITCHEN_SFX } from '../../../../shared/config/kitchen-sfx.config';
import { UI_SFX_ASSETS } from '../../../../shared/config/ui-sfx.config';
import { PATIENCE_SIGNALS, VESSEL_SIGNALS } from './fx-cues';

/**
 * The colour-blind audit (doc 45 §6.3), as a spec: every state a player has
 * to tell apart carries a signal that is not a colour.
 *
 * - A stove's vessel: every stage past `empty` has a glyph drawn over it
 *   (`stations-view.ts` draws exactly these), and every stage a player must
 *   ACT on (done, warning, burnt) also has a sound and a spoken line.
 * - A customer's patience: a distinct face and a distinct word per stage.
 * - The rest of the audit is in the components themselves and noted there:
 *   the ticket rail's impatient / cross tickets change border STYLE (dashed,
 *   double), the urgent clock gets a doubled frame, a run one loss from
 *   losing is underlined, a ticket's steps tick ✓ / ·, and tickets are told
 *   apart by table number and dish name, never by colour.
 */

const PACKS = ['en', 'es', 'ja'].map(lang => {
    const path = [`public/i18n/${lang}.json`, `apps/pmd-online/public/i18n/${lang}.json`]
        .map(p => join(process.cwd(), p))
        .find(existsSync);
    return { lang, pack: JSON.parse(readFileSync(path!, 'utf-8')) as Record<string, unknown> };
});

function lookup(pack: Record<string, unknown>, key: string): unknown {
    let node: unknown = pack;
    for (const part of key.split('.')) node = (node as Record<string, unknown> | undefined)?.[part];
    return node;
}

describe('the state-signal audit (§6.3)', () => {
    it('every stove stage past empty has a glyph, and the ones to act on a sound and a line', () => {
        for (const [stage, signal] of Object.entries(VESSEL_SIGNALS)) {
            if (stage === 'empty') continue;
            expect(signal.glyph, stage).not.toBe('');
            if (stage === 'cooking') continue;
            expect(signal.sfx, stage).not.toBeNull();
            expect([...Object.keys(UI_SFX_ASSETS), ...Object.values(KITCHEN_SFX).map(row => row.key)]).toContain(
                signal.sfx,
            );
            expect(signal.line, stage).not.toBeNull();
        }
    });

    it('the three stove sounds are three different blips', () => {
        const sounds = ['done', 'warning', 'burnt'].map(stage => VESSEL_SIGNALS[stage as 'done'].sfx);
        expect(new Set(sounds).size).toBe(3);
    });

    it('every stove glyph is distinct, so no two stages share a picture', () => {
        const glyphs = Object.values(VESSEL_SIGNALS).map(signal => signal.glyph).filter(Boolean);
        expect(new Set(glyphs).size).toBe(glyphs.length);
    });

    it('every patience stage has its own face and its own word, in every language', () => {
        expect(new Set(PATIENCE_SIGNALS.map(stage => stage.face)).size).toBe(3);
        for (const { lang, pack } of PACKS) {
            const words = PATIENCE_SIGNALS.map(stage => lookup(pack, stage.word));
            for (const word of words) expect(typeof word, lang).toBe('string');
            expect(new Set(words).size, lang).toBe(3);
        }
    });

    it('every stove line exists in every language', () => {
        for (const signal of Object.values(VESSEL_SIGNALS)) {
            if (!signal.line) continue;
            for (const { lang, pack } of PACKS) expect(typeof lookup(pack, signal.line), `${lang} ${signal.line}`).toBe('string');
        }
    });
});
