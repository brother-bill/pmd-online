/**
 * ESM resolver hook: let the CLI scripts import app source directly.
 *
 * WHY THIS EXISTS. The generators under `scripts/` run on
 * `node --experimental-strip-types`, which executes TypeScript but does NOT
 * do TypeScript's module resolution: an extensionless relative specifier is
 * resolved as a literal file path, so `./furniture-registry` is a miss and
 * the load dies with ERR_MODULE_NOT_FOUND. App source is written for the
 * Angular bundler and is extensionless throughout, so a script that reaches
 * one app module transitively reaches dozens it cannot resolve.
 *
 * The two obvious fixes are both worse:
 *
 *   - Add `.ts` to the app's own specifiers. That needs
 *     `allowImportingTsExtensions` on the APP build — the whole application
 *     carrying a compiler option for one script's benefit, which is exactly
 *     what `audit-item-assets.ts` refused to do.
 *   - Read the source as text instead of importing it. Safe for an asset
 *     audit (it only wants string literals) and wrong for a generator:
 *     `ITEM_REGISTRY` folds in the furniture and swatch registries at
 *     RUNTIME and stamps derived flags by rule, so a text scan sees neither.
 *     Reimplementing those rules in a scraper is how the generated table and
 *     the registry it mirrors start to disagree.
 *
 * So the workaround stays here, in the script layer, where the problem is:
 * this hook is loaded with `--import` by the `scripts/` entries in
 * package.json and is invisible to `ng build`, `tsc -p tsconfig.app.json`,
 * and anything the app ships. Nothing in `src/` references it.
 *
 * WHAT IT DOES, precisely: when a RELATIVE specifier has no extension and
 * standard resolution fails, retry it as `<spec>.ts` and then as
 * `<spec>/index.ts`, but only if that file is actually on disk. Bare
 * specifiers (`@pkmn/data`, `node:fs`) are never touched, an existing
 * extension is never rewritten, and a genuinely missing module still fails
 * with the real ERR_MODULE_NOT_FOUND rather than a confusing substitute.
 *
 * Usage: node --experimental-strip-types --import ./scripts/ts-extension-resolver.mjs <script>.ts
 */
import { existsSync, statSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

/** `./x`, `../x` — the only specifiers app source uses to reach app source. */
const RELATIVE = /^\.{1,2}\//;

/**
 * Anything we must not append to. `.js` is included deliberately: a `./x.js`
 * specifier is TypeScript's NodeNext idiom for a sibling `.ts`, but no app
 * source here writes one, and silently redirecting `.js` → `.ts` would hide a
 * real missing-build error in a dependency.
 */
const HAS_EXTENSION = /\.(?:[cm]?[jt]sx?|json|node|wasm|css|html|svg)$/;

/** A candidate only wins if it is a real file — never a directory. */
function isFile(url) {
    try {
        return existsSync(url) && statSync(url).isFile();
    } catch {
        return false;
    }
}

registerHooks({
    resolve(specifier, context, nextResolve) {
        // Only extensionless relative specifiers with a parent to resolve
        // against are candidates; everything else goes straight through so
        // this hook cannot change how a package is resolved.
        if (
            !RELATIVE.test(specifier) ||
            HAS_EXTENSION.test(specifier) ||
            !context.parentURL
        ) {
            return nextResolve(specifier, context);
        }

        try {
            return nextResolve(specifier, context);
        } catch (error) {
            if (error?.code !== 'ERR_MODULE_NOT_FOUND') throw error;

            for (const suffix of ['.ts', '/index.ts']) {
                const candidate = new URL(specifier + suffix, context.parentURL);
                // Hand the rewritten specifier back to standard resolution
                // rather than returning a url ourselves, so node still picks
                // the format (`module-typescript`) and applies the usual
                // checks — this hook only spells the filename.
                if (isFile(candidate)) return nextResolve(specifier + suffix, context);
            }

            // Nothing on disk under either name: the module really is absent.
            // Re-throw so the message names the specifier the author wrote,
            // with this hook adding a hint about what it looked for.
            error.message +=
                `\n  (${fileURLToPath(new URL('.', context.parentURL))} — ` +
                `ts-extension-resolver also tried "${specifier}.ts" and ` +
                `"${specifier}/index.ts")`;
            throw error;
        }
    },
});
