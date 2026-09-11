/**
 * Resolve extensionless relative specifiers to `.ts` for the generator
 * scripts that import app source under `node --experimental-strip-types`.
 *
 * `item-registry.ts` reaches `furniture-registry`/`swatch-registry` through
 * extensionless specifiers (T2b), which the ESM resolver cannot follow. The
 * alternative — `.ts` specifiers in app source — would push
 * `allowImportingTsExtensions` onto the whole app build for one script's
 * benefit, which is the trade audit-item-assets.ts declined to make. A
 * resolver hook keeps the cost inside `scripts/`.
 */
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';

register('./resolve-ts-hooks.mjs', pathToFileURL(import.meta.filename));
