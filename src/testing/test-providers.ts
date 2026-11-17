import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import type { EnvironmentProviders, Provider } from '@angular/core';
import { provideApi } from '@singularity/contracts/angular';

/**
 * What every spec's TestBed starts with: an HttpClient over Angular's testing
 * backend, and the generated client (`@singularity/contracts/angular`) on
 * the app's base with credentials, as `providePmdAuth` sets it.
 *
 * So a spec that builds a service on a generated `Pmd*Service` for real gets
 * a backend that never answers, rather than a NullInjectorError. A spec that
 * wants an answer injects `HttpTestingController` and gives one
 * (`pmd-api-testing.ts`); one that provides its own HttpClient or client
 * stand-in overrides these, since a spec's providers come after them.
 *
 * Loaded twice, by the same array: `angular.json`'s `providersFile` for
 * `ng test`, and `angular-jit.setup.ts`'s TestModule for `pnpm run
 * test:dir`. The builder wants it as the default export.
 */
const TEST_PROVIDERS: (Provider | EnvironmentProviders)[] = [
    provideHttpClient(),
    provideHttpClientTesting(),
    provideApi({ basePath: '/api', withCredentials: true }),
];

export default TEST_PROVIDERS;
