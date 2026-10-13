import { of, type Observable } from 'rxjs';
import { vi, type Mock } from 'vitest';
import { enInstant } from '../en-pack';

/**
 * A `TranslationService` for a spec, in the two shapes the suite keeps
 * re-inlining. Provide it with
 * `{ provide: TranslationService, useValue: keyEchoTranslation() }`.
 *
 * `instant` is a `vi.fn`, so a spec can count the lookups a render made or
 * swap the wording for one case (`mockImplementation`). Build one per file
 * or per test, never share one between files: a `mockImplementation` sticks
 * to the object it was set on.
 */
export interface FakeTranslation {
    instant: Mock<(key: string, params?: Record<string, unknown>) => string>;
    get(key: string, params?: Record<string, unknown>): Observable<string>;
    getCurrentLang(): string;
}

function fakeTranslation(read: (key: string, params?: Record<string, unknown>) => string): FakeTranslation {
    const instant = vi.fn(read);
    return {
        instant,
        get: (key, params) => of(instant(key, params)),
        getCurrentLang: () => 'en',
    };
}

/**
 * Every key reads as itself, followed by its params as JSON when it has any
 * (`'story.x {"count":2}'`) — so a spec can assert WHICH line was asked for,
 * and with what, without depending on today's English.
 */
export function keyEchoTranslation(): FakeTranslation {
    return fakeTranslation((key, params) =>
        params && Object.keys(params).length > 0 ? `${key} ${JSON.stringify(params)}` : key,
    );
}

/**
 * The English that ships (`en-pack.ts`), with `{{ name }}` filled from the
 * params and an unfilled one reading empty. A key with no English string
 * throws `missing en.json key: …`, so a renamed or dropped key fails the spec
 * that shows it.
 */
export function enTranslation(): FakeTranslation {
    return fakeTranslation(enInstant);
}
