import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import type { EnvironmentProviders, Provider } from '@angular/core';

/**
 * What every spec's TestBed starts with: an HttpClient over Angular's testing
 * backend.
 *
 * Every api-time call goes through a route definition from
 * `@singularity/pmd-contracts` (`pmdRoute`, `pmdRouteSend`) over HttpClient,
 * so a spec that builds such a service for real gets a backend that never
 * answers, rather than a NullInjectorError. A spec that wants an answer
 * injects `HttpTestingController` and gives one (`pmd-api-testing.ts`); one
 * that provides its own HttpClient overrides these, since a spec's providers
 * come after them.
 *
 * Loaded twice, by the same array: `angular.json`'s `providersFile` for
 * `ng test`, and `angular-jit.setup.ts`'s TestModule for `pnpm run
 * test:dir`. The builder wants it as the default export.
 */
const TEST_PROVIDERS: (Provider | EnvironmentProviders)[] = [
    provideHttpClient(),
    provideHttpClientTesting(),
];

export default TEST_PROVIDERS;
