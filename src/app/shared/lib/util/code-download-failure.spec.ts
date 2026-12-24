import { describe, expect, it } from 'vitest';
import { isCodeDownloadFailure } from './code-download-failure';

describe('isCodeDownloadFailure', () => {
    it.each([
        ['Chromium', 'Failed to fetch dynamically imported module: https://pmd-online.com/chunk-A1.js'],
        ['Firefox', 'error loading dynamically imported module: https://pmd-online.com/chunk-A1.js'],
        ['Safari', 'Importing a module script failed.'],
        ["Angular, for a @defer block's file (production)", 'NG0750'],
        ["Angular, for a @defer block's file (development)", 'NG0750: Loading dependencies for `@defer` block failed'],
    ])('knows the words of %s', (_browser, message) => {
        expect(isCodeDownloadFailure(new TypeError(message))).toBe(true);
    });

    it.each([
        ['a request that failed', new TypeError('Failed to fetch')],
        ['a scene nothing registered', new Error('Scene "X" is not in the scene catalog (shell/game-scenes.ts)')],
        ['another Angular error', new Error('NG0950')],
        ['no error at all', undefined],
    ])('is not %s', (_what, error) => {
        expect(isCodeDownloadFailure(error)).toBe(false);
    });
});
