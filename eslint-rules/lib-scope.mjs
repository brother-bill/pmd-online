/**
 * Where controls may be built, and the counted allowlist both lib rules use.
 *
 * The UI lib is @singularity/ngx-ui (libs/kit/ngx-ui in the monorepo): its game
 * controls (`libGameBtn`, `libGameRange`, `<lib-game-menu>`, the game focus
 * ring) are what every screen composes, so ONE fix to a control's focus,
 * hover or selected state reaches every screen of every app. A primitive
 * ngx-ui lacks is added to ngx-ui, never here.
 *
 * `LIB_DIRS` are the LOCAL control wrappers that predate that rule (cursor
 * lists, the row menu, the dialog frame, the tab strip...). Code inside them
 * may build controls from raw elements and style their states; code outside
 * composes them or ngx-ui (`pmd/no-raw-interactive`,
 * `pmd/no-component-interaction-styles`). The list only SHRINKS, as each
 * moves into ngx-ui (lib-rules.test.mjs pins it): a new local control dir is
 * the duplicate this rule exists to stop.
 */
import { relative, sep } from 'node:path';

export const LIB_DIRS = [
    'src/app/shared/components/cursor-list/',
    'src/app/shared/components/menu/',
    'src/app/shared/components/scrollbar/',
    'src/app/shared/components/hover-detail/',
    'src/app/shared/components/item-icon/',
    'src/app/shared/components/pokemon-icon/',
    'src/app/shared/components/rank-badge/',
    'src/app/shared/components/registered-seal/',
    'src/app/shared/components/species-art-note/',
    'src/app/shared/components/dialog/pmd-dialog-frame/',
    'src/app/shared/components/dialog/pmd-tab-strip/',
];

/**
 * The app-relative path of the file being linted, `/`-separated. An inline
 * template is linted as a virtual `<file>.ts/<n>_<name>.component.html`; it
 * maps back to its `.ts`, the path ESLint reports it under. (Each template
 * is counted on its own, so a file holding two components with violations
 * cannot be allowlisted; there is none.)
 */
export function appPath(context) {
    return relative(context.cwd, context.physicalFilename ?? context.filename)
        .split(sep)
        .join('/');
}

export function inLib(path) {
    return path === 'src/styles.scss' || LIB_DIRS.some(dir => path.startsWith(dir));
}

/** `{ allow: { [appPath]: count } }`, the rule option every lib rule takes. */
export const ALLOWANCE_SCHEMA = [
    {
        type: 'object',
        properties: { allow: { type: 'object', additionalProperties: { type: 'integer', minimum: 1 } } },
        additionalProperties: false,
    },
];

export const STALE_MESSAGE =
    '{{path}} is allowlisted for {{allowed}} violation(s) of this rule but has {{found}}. ' +
    'The allowlist only shrinks: lower its count to {{found}} (or delete the entry at 0) in ' +
    'eslint-rules/lib-allowlist.mjs.';

/**
 * Report `problems` unless the file's allowance covers them. A file at or
 * under its count passes; a file over it reports every problem (the new one
 * is among them); a file UNDER it also reports once, so a fixed violation
 * shrinks the list instead of leaving headroom for the next one.
 */
export function reportWithAllowance(context, problems, report) {
    const path = appPath(context);
    const allowed = context.options[0]?.allow?.[path] ?? 0;
    if (problems.length > allowed) {
        for (const p of problems) report(p);
        return;
    }
    if (problems.length < allowed) {
        context.report({
            loc: { line: 1, column: 0 },
            messageId: 'staleAllowance',
            data: { path, allowed: String(allowed), found: String(problems.length) },
        });
    }
}
