import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
    DEFAULT_GAME_LANGUAGE,
    GAME_LANGUAGES,
    GAME_LANGUAGE_NAMES,
    isGameLanguage,
    resolveStartLanguage,
} from './language.config';

describe('language.config', () => {
    it('offers exactly the packs the game ships, so no pack is maintained out of reach', () => {
        const packs = readdirSync('public/i18n')
            .filter(file => file.endsWith('.json'))
            .map(file => file.replace(/\.json$/, ''))
            .sort();
        expect([...GAME_LANGUAGES].sort()).toEqual(packs);
    });

    it('names each language in that language', () => {
        expect(GAME_LANGUAGE_NAMES).toEqual({ en: 'English', es: 'Español', ja: '日本語' });
    });

    it('accepts only a known code', () => {
        expect(isGameLanguage('ja')).toBe(true);
        expect(isGameLanguage('fr')).toBe(false);
        expect(isGameLanguage('ES')).toBe(false);
        expect(isGameLanguage(undefined)).toBe(false);
        expect(isGameLanguage(1)).toBe(false);
    });

    describe('resolveStartLanguage', () => {
        it('puts a saved choice ahead of the browser', () => {
            expect(resolveStartLanguage('en', 'ja')).toBe('en');
            expect(resolveStartLanguage('es', 'ja-JP')).toBe('es');
            expect(resolveStartLanguage('ja', undefined)).toBe('ja');
        });

        it('follows a browser that prefers a pack the game has, by primary subtag', () => {
            expect(resolveStartLanguage(undefined, 'es')).toBe('es');
            expect(resolveStartLanguage(undefined, 'es-MX')).toBe('es');
            expect(resolveStartLanguage(undefined, 'ja_JP')).toBe('ja');
            expect(resolveStartLanguage(undefined, 'JA')).toBe('ja');
        });

        it('falls back to English for any other browser language, or none', () => {
            expect(resolveStartLanguage(undefined, 'fr-FR')).toBe(DEFAULT_GAME_LANGUAGE);
            expect(resolveStartLanguage(undefined, '')).toBe(DEFAULT_GAME_LANGUAGE);
            expect(resolveStartLanguage(undefined, undefined)).toBe(DEFAULT_GAME_LANGUAGE);
            expect(DEFAULT_GAME_LANGUAGE).toBe('en');
        });
    });
});
