import { environment } from '../../../../environments/environment';
import { bearerHeader, optionalBearerHeader, pmdApiUrl } from './pmd-api';

describe('pmdApiUrl', () => {
    const base = environment.apiBaseUrl;
    afterEach(() => {
        environment.apiBaseUrl = base;
    });

    it('puts the path on the configured base', () => {
        environment.apiBaseUrl = '/api';
        expect(pmdApiUrl('/pmd/save?fork=true')).toBe('/api/pmd/save?fork=true');
    });

    it('drops trailing slashes from the base, so no path gets a double one', () => {
        environment.apiBaseUrl = 'https://api.example.test//';
        expect(pmdApiUrl('/pmd/daily')).toBe('https://api.example.test/pmd/daily');
    });
});

describe('bearer headers', () => {
    it('carries the token as a bearer credential', () => {
        expect(bearerHeader('abc')).toEqual({ Authorization: 'Bearer abc' });
    });

    it('sends nothing for a missing token, rather than "Bearer null"', () => {
        expect(optionalBearerHeader(null)).toEqual({});
        expect(optionalBearerHeader(undefined)).toEqual({});
        expect(optionalBearerHeader('')).toEqual({});
        expect(optionalBearerHeader('abc')).toEqual({ Authorization: 'Bearer abc' });
    });
});
