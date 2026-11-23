import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { PMD_AUTH_CONFIG } from './pmd-auth.providers';

/**
 * The cookie session, app-wide (owner, 2026-11-10, LIB-05). pmd-online holds
 * no token, so no request it sends may carry an Authorization header: the
 * session travels as api-time's httpOnly cookies, on HttpClient through
 * ngx-auth's `authInterceptor` and on `fetch` through `pmdApiFetch`.
 *
 * The behaviour is pinned where it lives (`pmd-api.spec.ts`,
 * `pmd-auth.service.spec.ts`, each service's own spec). This spec pins that
 * nothing outside those seams can bring a bearer back: no app source names
 * the header, and the interceptor is installed for the same-origin API.
 */
describe('the cookie session, app-wide', () => {
    const APP = join(import.meta.dirname, '../../..');

    function sources(dir: string): string[] {
        return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
            const full = join(dir, entry.name);
            if (entry.isDirectory()) return sources(full);
            return entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts') ? [full] : [];
        });
    }

    it('no app source attaches an Authorization header, or reads a token to put in one', () => {
        // Split so this file does not match its own search.
        const forbidden = [/\bAuthorization\b/, new RegExp(`Bear${'er'} \\$\\{`), /bearerHeader/, /getValidAccessToken/];
        const offenders = sources(APP).flatMap(file => {
            const text = readFileSync(file, 'utf-8');
            return forbidden.filter(pattern => pattern.test(text)).map(pattern => `${relative(APP, file)}: ${pattern}`);
        });
        expect(offenders).toEqual([]);
    });

    it('installs authInterceptor first after the offline build\'s refusal, and the session, for the same-origin API', () => {
        expect(PMD_AUTH_CONFIG.apiBaseUrl).toBe('/api');
        const config = readFileSync(join(APP, 'app.config.ts'), 'utf-8');
        // `offlineBuildInterceptor` passes every request through in a build
        // with a server, so authInterceptor is the first that acts on one.
        expect(config).toMatch(/provideHttpClient\(withInterceptors\(\[\s*offlineBuildInterceptor,\s*authInterceptor,/);
        expect(config).toContain('providePmdAuth()');
    });
});
