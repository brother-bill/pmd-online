import { RESTAURANT_A11Y_STORAGE_KEY, readA11yPrefs, writeA11yPrefs } from './restaurant-a11y-prefs';

/**
 * The per-player café prefs (doc 45 §6.2, §4.4). `localStorage` is reset
 * per test by `worker-state.setup.ts`, so nothing here cleans up.
 */
describe('restaurant a11y prefs', () => {
    it('defaults to announcing patience and an unseen portrait hint', () => {
        expect(readA11yPrefs()).toEqual({ patienceLines: true, portraitHintSeen: false });
    });

    it('writes a patch and keeps the other field', () => {
        writeA11yPrefs({ patienceLines: false });
        writeA11yPrefs({ portraitHintSeen: true });
        expect(readA11yPrefs()).toEqual({ patienceLines: false, portraitHintSeen: true });
    });

    it('falls back field by field on a malformed row', () => {
        localStorage.setItem(RESTAURANT_A11Y_STORAGE_KEY, '{"patienceLines":"no","portraitHintSeen":true}');
        expect(readA11yPrefs()).toEqual({ patienceLines: true, portraitHintSeen: true });
        localStorage.setItem(RESTAURANT_A11Y_STORAGE_KEY, 'not json');
        expect(readA11yPrefs()).toEqual({ patienceLines: true, portraitHintSeen: false });
    });
});
