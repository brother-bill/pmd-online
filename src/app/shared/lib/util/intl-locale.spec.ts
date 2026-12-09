import { documentLocale, intlLocale } from './intl-locale';

describe('intlLocale', () => {
    it('keeps a tag Intl takes', () => {
        expect(intlLocale('es', 'en-US')).toBe('es');
        expect(intlLocale('ja', '')).toBe('ja');
        expect(intlLocale('en-us', 'fr')).toBe('en-US');
    });

    it("turns 'auto' into the browser's language before Intl sees it (PMD-ONLINE-9H)", () => {
        expect(() => new Intl.NumberFormat('auto')).toThrow(RangeError);
        expect(intlLocale('auto', 'es-MX')).toBe('es-MX');
        expect(() => new Intl.NumberFormat(intlLocale('auto', 'es-MX'))).not.toThrow();
    });

    it('falls back to English when the browser language is refused or missing too', () => {
        expect(intlLocale('auto', 'auto')).toBe('en');
        expect(intlLocale('', '')).toBe('en');
        expect(intlLocale(null, '')).toBe('en');
    });

    it("reads the browser's language by default", () => {
        expect(intlLocale('auto')).toBe(Intl.getCanonicalLocales(navigator.language)[0]);
    });
});

describe('documentLocale', () => {
    afterEach(() => {
        document.documentElement.lang = 'en';
    });

    it('reads <html lang>', () => {
        document.documentElement.lang = 'ja';
        expect(documentLocale()).toBe('ja');
    });

    it('survives a translator rewriting <html lang> to auto', () => {
        document.documentElement.lang = 'auto';
        expect(() => new Intl.DateTimeFormat(documentLocale()).format(new Date(0))).not.toThrow();
    });
});
