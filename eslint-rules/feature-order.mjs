/**
 * `pmd/feature-order` — features import each other in one direction.
 *
 * `FEATURE_ORDER` lists the folders under `src/app/features/` from the one
 * the others build on to the one that builds on all of them. A feature may
 * import a feature listed BEFORE it; importing one listed after it is the
 * back edge that makes two features a loop.
 *
 * Reported: a static import, `export … from`, or dynamic `import()` whose
 * relative specifier resolves into a feature listed later than the file's
 * own, type-only included; and any import between features when one of them
 * is not in the list (add the new folder where it belongs). Spec files are
 * exempt: a spec composes what it tests.
 *
 * To remove one: move what both sides read to `shared/` (or to the lower
 * feature), or have the lower feature publish a token the higher one fills.
 * The imports that predate the rule are counted in `eslint-suppressions.json`,
 * which only shrinks.
 */
import { dirname, posix, relative, sep } from 'node:path';

export const FEATURE_ORDER = [
    // The online-play gate: every online mode (multiplayer, the café) asks it first.
    'online-consent',
    'multiplayer',
    'player-notices',
    'story',
    'dungeon',
    'home',
    'restaurant',
    'rhythm',
    'fishing',
    'colosseum',
    'town',
    // The player's own stories (doc 90 §3): its converters read story, dungeon and town.
    'player-stories',
    'settings',
    'wiki',
    'dev-tools',
];

const FEATURE = /(?:^|\/)src\/app\/features\/([^/]+)\//;
const SPEC = /\.spec\.ts$/;

export default {
    meta: {
        type: 'problem',
        docs: { description: 'a feature imports only the features listed before it in FEATURE_ORDER' },
        messages: {
            backEdge:
                '{{from}} is below {{to}} in FEATURE_ORDER and may not import it ({{target}}). Move what both read to shared/, or publish a token here that {{to}} fills (scripts/restructure/README.md, "Import direction").',
            unlisted:
                'The feature "{{name}}" is not in FEATURE_ORDER (eslint-rules/feature-order.mjs). Add it where it belongs.',
        },
        schema: [],
    },
    create(context) {
        const file = relative(context.cwd, context.filename).split(sep).join('/');
        const own = FEATURE.exec(file)?.[1];
        if (!own || SPEC.test(file)) return {};
        const ownRank = FEATURE_ORDER.indexOf(own);
        const check = source => {
            if (!source || source.type !== 'Literal' || typeof source.value !== 'string' || !source.value.startsWith('.')) return;
            const target = posix.normalize(posix.join(dirname(file), source.value));
            const other = FEATURE.exec(target + '/')?.[1];
            if (!other || other === own) return;
            const otherRank = FEATURE_ORDER.indexOf(other);
            if (ownRank < 0 || otherRank < 0) {
                context.report({ node: source, messageId: 'unlisted', data: { name: ownRank < 0 ? own : other } });
                return;
            }
            if (otherRank > ownRank) {
                context.report({
                    node: source,
                    messageId: 'backEdge',
                    data: { from: own, to: other, target: target.replace(/^.*src\/app\//, '') },
                });
            }
        };
        return {
            ImportDeclaration: node => check(node.source),
            ExportNamedDeclaration: node => check(node.source),
            ExportAllDeclaration: node => check(node.source),
            ImportExpression: node => check(node.source),
        };
    },
};
