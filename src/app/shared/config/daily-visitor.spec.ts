import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HUB_VISITOR_POOL } from '@singularity/pmd-contracts';
import {
    DAILY_VISITOR_PERSONAS,
    VISITOR_LINE_SUFFIXES,
    visitorPersona,
} from './daily-visitor';

/**
 * The seam between the shared visitor POOL (which api-time also draws from)
 * and the personas that give each of them a voice.
 *
 * The pool is append-only and lives in another repo's contract, so the
 * failure this guards is a species being added there and reaching the square
 * with no lines — which the day's draw would surface silently, on one day,
 * for everyone at once. `validate:story-keys` checks the lines exist; this
 * checks the TABLE is complete, and reads the real i18n bundles so a locale
 * that dropped a subtree fails in `pnpm run test` too.
 */

const I18N = ['public/i18n', 'apps/pmd-online/public/i18n']
    .map(p => join(process.cwd(), p))
    .find(existsSync)!;

function bundle(locale: string): Record<string, unknown> {
    return JSON.parse(readFileSync(join(I18N, `${locale}.json`), 'utf-8'));
}

function lookup(root: Record<string, unknown>, key: string): unknown {
    let node: unknown = root;
    for (const part of key.split('.')) {
        if (typeof node !== 'object' || node === null) return undefined;
        node = (node as Record<string, unknown>)[part];
    }
    return node;
}

describe('daily visitor personas (doc 20 §8)', () => {
    it('covers every species the shared pool can draw', () => {
        const missing = HUB_VISITOR_POOL.filter(entry => !visitorPersona(entry.species)).map(
            entry => entry.species,
        );
        expect(missing, 'pool species with no persona').toEqual([]);
    });

    it('has no persona the pool can never draw', () => {
        const pool = new Set(HUB_VISITOR_POOL.map(entry => entry.species.toLowerCase()));
        const orphans = DAILY_VISITOR_PERSONAS.filter(
            persona => !pool.has(persona.species.toLowerCase()),
        ).map(persona => persona.species);
        expect(orphans, 'personas for species not in the pool').toEqual([]);
    });

    it('gives each visitor their own subtree', () => {
        const bases = DAILY_VISITOR_PERSONAS.map(persona => persona.keyBase);
        expect(new Set(bases).size).toBe(bases.length);
    });

    it('has all three lines in every locale, and none of them shared', () => {
        for (const locale of ['en', 'es', 'ja']) {
            const root = bundle(locale);
            const lines: string[] = [];
            for (const persona of DAILY_VISITOR_PERSONAS) {
                for (const suffix of VISITOR_LINE_SUFFIXES) {
                    const value = lookup(root, `${persona.keyBase}.${suffix}`);
                    expect(
                        typeof value,
                        `${locale}: ${persona.keyBase}.${suffix}`,
                    ).toBe('string');
                    lines.push(String(value));
                }
            }
            // Doc 20 §8: a visitor's lines are specific to who they are. A
            // duplicate here is the generic "a wild Pokémon appears" line
            // creeping back in under two names.
            expect(new Set(lines).size, `${locale}: duplicated visitor lines`).toBe(
                lines.length,
            );
        }
    });

    it('resolves case-insensitively, since the pool spells its own names', () => {
        expect(visitorPersona('pikachu')?.keyBase).toBe('story.visitor.pikachu');
        expect(visitorPersona('PIKACHU')?.keyBase).toBe('story.visitor.pikachu');
        expect(visitorPersona('Mewtwo')).toBeUndefined();
    });
});
