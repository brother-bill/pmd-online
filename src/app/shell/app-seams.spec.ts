import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Every seam has its real side plugged in.
 *
 * A seam here is a token with a default that is safe to use (nobody in a
 * party, the device's clock, a run with no meal) and a `provideX()` that
 * says what it really is. That is what lets a class declare the dependency
 * and still build alone in a spec. The cost: forget the `provideX()` in
 * `app.config.ts` and nothing fails, the game just runs on the default.
 * This is the check that replaces the failure.
 */
const appRoot = join((globalThis as { process?: { cwd(): string } }).process?.cwd() ?? '', 'src/app');

function sources(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) return sources(path);
        return entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts') ? [path] : [];
    });
}

/** `export function provideX(): Provider | Provider[] | EnvironmentProviders`. */
const PROVIDER = /^export function (provide[A-Z]\w*)\(\): (?:Provider(?:\[\])?|EnvironmentProviders)\b/gm;

/**
 * Provider functions that belong to a component, not to the app: each one
 * re-provides a token for one host's subtree, so `app.config.ts` must NOT
 * call it. Each has to be in some component's `providers: [...]` instead.
 */
const COMPONENT_SCOPED = ['provideHeldInputGlyphDevice'];

describe('app seams', () => {
    const config = readFileSync(join(appRoot, 'app.config.ts'), 'utf8');
    const files = sources(appRoot).map(file => readFileSync(file, 'utf8'));
    const declared = files.flatMap(text => [...text.matchAll(PROVIDER)].map(match => match[1]));

    it('finds the provider functions (the audit is not scanning a stub)', () => {
        expect(declared).toEqual(expect.arrayContaining(['provideGameClock', 'providePartyRoster', 'provideGameScenes']));
        expect(declared.length).toBeGreaterThanOrEqual(12);
    });

    it('app.config.ts calls every provider function the app defines', () => {
        const missing = declared
            .filter(name => !COMPONENT_SCOPED.includes(name))
            .filter(name => !new RegExp(`^\\s+${name}\\(\\),$`, 'm').test(config));
        expect(missing, 'defined but not provided in app.config.ts').toEqual([]);
    });

    it('every component-scoped provider function is in a component\'s providers', () => {
        const unused = COMPONENT_SCOPED.filter(
            name => !files.some(text => new RegExp(`providers: \\[[^\\]]*\\b${name}\\(\\)`).test(text)),
        );
        expect(unused, 'component-scoped but in no providers list').toEqual([]);
        expect(COMPONENT_SCOPED.filter(name => !declared.includes(name)), 'listed but not defined').toEqual([]);
    });
});
