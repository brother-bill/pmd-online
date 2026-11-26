'use strict';
/**
 * Where review captures, handoff stills and audit evidence go.
 *
 * Those are process records, not part of the game's source: the maintainers
 * keep them in a private records folder (handoffs, archive, review, audit,
 * captures), and a path written `records/<folder>/...` in a comment or a doc
 * names a file there (docs/README.md). Every script that writes such a file
 * takes its default directory from here, so one rule decides where they land:
 *
 *   1. `PMD_RECORDS_DIR`, when it is set (absolute, or relative to the
 *      current directory);
 *   2. `../../records/pmd-online` from this app's root, when that folder
 *      exists: the maintainers' workspace, which holds this app at
 *      `apps/pmd-online` and the records beside it;
 *   3. `tmp/records` under this app's root (gitignored) anywhere else, so a
 *      standalone checkout never writes captures into its own tree.
 *
 * CommonJS so the `.cjs` probes can `require` it; `.mjs` and `.ts` scripts
 * and the e2e specs import it (types in `records-dir.d.cts`). As a command,
 * `node scripts/lib/records-dir.cjs review/menu-chrome` prints that folder's
 * absolute path, for a usage line that passes an output directory.
 */
const fs = require('node:fs');
const path = require('node:path');

/** This app's root (`apps/pmd-online` in the maintainers' workspace). */
const APP_ROOT = path.resolve(__dirname, '..', '..');

/** The records folder beside this app in the maintainers' workspace. */
const WORKSPACE_RECORDS = path.resolve(APP_ROOT, '..', '..', 'records', 'pmd-online');

/** The fallback inside this app: gitignored, never committed. */
const LOCAL_RECORDS = path.join(APP_ROOT, 'tmp', 'records');

/**
 * The records root, by the rule above. `env` and `exists` are seams for the
 * test; callers pass nothing.
 */
function recordsRoot(env = process.env, exists = fs.existsSync) {
    const override = env.PMD_RECORDS_DIR;
    if (override) return path.resolve(override);
    if (exists(WORKSPACE_RECORDS)) return WORKSPACE_RECORDS;
    return LOCAL_RECORDS;
}

/** A path under the records root: `recordsDir('review', 'menu-chrome')`. */
function recordsDir(...segments) {
    return path.join(recordsRoot(), ...segments);
}

module.exports = { APP_ROOT, WORKSPACE_RECORDS, LOCAL_RECORDS, recordsRoot, recordsDir };

if (require.main === module) {
    process.stdout.write(`${recordsDir(...process.argv.slice(2))}\n`);
}
