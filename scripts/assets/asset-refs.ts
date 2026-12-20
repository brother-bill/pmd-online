/**
 * Static asset references: every file path the client names in full, and
 * whether the build or the CDN carries it.
 *
 * Why. On 2026-11-28 the owner found four CDN keys answering 404 in
 * production (ticket 5066): `feature/world-map/sea.png`, `sky.png` and
 * `marker-party.png` (art never made) and `ui/type-icons.png` (art never
 * uploaded). A sweep then found more: six region paintings, twelve story
 * props, the square's old well and cracked bell, the `BackLanes` tileset and
 * two home-editor icons. Each had a fallback in the app, so nothing but the
 * browser console said so, for weeks. This module is what lets a missing
 * file fail before deploy instead: the unit check
 * (`asset-refs.spec.ts`, offline, in `pnpm run test`) holds every static
 * reference to the list below, and the audit (`scripts/audit-asset-refs.ts`,
 * in `validate:content`) HEADs everything the client asks for at a base URL.
 *
 * What it reads. Every `.ts` file under `src/app` but specs and `.testing.ts` helpers, parsed with the
 * TypeScript compiler (so comments, which quote keys in backticks as house
 * style, are never mistaken for references). A reference is a string
 * literal, or a template literal whose every `${…}` is a top-level string
 * `const` (in the same file first, else a name declared once in `src/app`),
 * that ends in an asset extension and starts with a known root:
 *
 * - a CDN root (`CDN_ROOTS`): it must be listed in the CDN key list
 *   (`cdn-keys.json` beside this file), which holds only keys that answered
 *   200 to a HEAD when it was written (`pnpm run audit:asset-refs -- --write`);
 * - a top-level folder of `public/`: the file must exist there, because the
 *   build copies `public/` as is.
 *
 * Anything else that looks like a path (a provenance filename, a docs path,
 * a path relative to some base the code joins later) is not a reference.
 * Two kinds of reference are not held to the CDN key list:
 *
 * - a key in an object literal that also says `shipped: false` (the art
 *   rows of `exit-marker-art.config.ts` and `WORLD_MAP_STRIPS`): the code
 *   never asks for it until the row is flipped, and flipping it is what
 *   puts the key under the check;
 * - a key on `PENDING_UPLOAD`: asked for today, 404 today, and waiting on
 *   the owner's upload. The list only shrinks: a pending key the CDN key
 *   list holds fails this check, and one that answers 200, or that the
 *   audit no longer asks for, fails the audit.
 *
 * What it cannot see. A path built at run time from data (`item/${texture}`,
 * `sprites/${id}/manifest.json`, `musicTrackPath(track)`, a manifest's own
 * entries) is not a static reference; it is counted as dynamic and left to
 * the gates that own those tables (`audit-item-assets.ts`,
 * `validate-dungeon-registry.ts`, `validate-boot-assets.ts`). Nor can it say
 * whether code that names a key ever fetches it: a named key is held to
 * exist, which is the point (a key named and never fetched is dead code).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import ts from 'typescript';

/** The CDN's top-level folders the client fetches from by a fixed key. */
export const CDN_ROOTS: readonly string[] = [
    'beam',
    'bg',
    'feature',
    'icon',
    'item',
    'models',
    'objects',
    'particle',
    'portraits',
    'sound',
    'sprites',
    'tilesets',
    'ui',
    'video',
];

/**
 * Keys the client asks for that the CDN does not carry yet, each waiting on
 * an upload only the owner can run (a production write). Emptied on
 * 2026-11-28, when the owner uploaded art pass 2 (the region paintings, the
 * type-icon strip, the story props and the BackLanes tileset), and again on
 * 2026-11-30, when the owner uploaded the summit's painting
 * (`feature/story/vast-ice-summit.png`). The hideout set's painting
 * (`feature/set/hideout.png`, doc 70 §14 item 7) answers 200 since
 * 2026-12-14 and left the list on 2026-12-16. The two throw sounds went on
 * on 2026-12-20: the game plays them from the build that adds them, and
 * until the upload a throw is silent as before (`BattleSfxService`
 * negative-caches the 404). So did Sentry Duty's 42 footprint prints the
 * same day: until the upload a print shows no card (`loadSentryFootprint` is
 * null on a miss), as before the wiring.
 *
 * A key goes on this list for one of two reasons, and the reason says which:
 * the file is made and staged, waiting on the upload (the throw sounds, the
 * footprint prints); or it is art the owner is sourcing, named here so the
 * code that asks for it can land first (the exclusive items' icons,
 * `exclusive-item-art.config.ts`, "owner procuring, #7097"; the files are
 * listed in `docs/art/exclusive-items/README.md`). Never add a key for
 * convenience, to make a red check green. Remove a key once it answers 200
 * (the audit says which) and `--write` records it.
 */
const SENTRY_FOOTPRINT_UPLOAD =
    'a Sentry Duty footprint card (owner 2026-12-20); staged for cdn.upload job 10702, waiting on the owner\'s approval';

export const PENDING_UPLOAD: Readonly<Record<string, string>> = {
    'item/Belt_Purple.None.png': 'owner procuring, #7097',
    'item/Belt_Red.None.png': 'owner procuring, #7097',
    'item/Bottle_Blue.None.png': 'owner procuring, #7097',
    'item/Brooch_Gold.None.png': 'owner procuring, #7097',
    'item/Cape_White.None.png': 'owner procuring, #7097',
    'item/Charm_DarkBlue.None.png': 'owner procuring, #7097',
    'item/Charm_Gray.None.png': 'owner procuring, #7097',
    'item/Charm_Yellow.None.png': 'owner procuring, #7097',
    'item/Crystal_Pink.None.png': 'owner procuring, #7097',
    'item/Fang_Gray.None.png': 'owner procuring, #7097',
    'item/Hair_Brown.None.png': 'owner procuring, #7097',
    'item/Hat_Blue.None.png': 'owner procuring, #7097',
    'item/Hat_Gold.None.png': 'owner procuring, #7097',
    'item/Hat_Gray.None.png': 'owner procuring, #7097',
    'item/Hat_Yellow.None.png': 'owner procuring, #7097',
    'item/Heart_2_Pink.None.png': 'owner procuring, #7097',
    'item/Horn_DarkBlue.None.png': 'owner procuring, #7097',
    'item/Horn_Tan.None.png': 'owner procuring, #7097',
    'item/Key_LightBlue.None.png': 'owner procuring, #7097',
    'item/Leaf_Green.None.png': 'owner procuring, #7097',
    'item/Medal_Gray.None.png': 'owner procuring, #7097',
    'item/Orb_LightPurple.None.png': 'owner procuring, #7097',
    'item/Rock_2_Blue.None.png': 'owner procuring, #7097',
    'item/Rock_2_Gold.None.png': 'owner procuring, #7097',
    'item/Rock_2_Purple.None.png': 'owner procuring, #7097',
    'item/Rock_2_Red.None.png': 'owner procuring, #7097',
    'item/Rock_2_White.None.png': 'owner procuring, #7097',
    'item/Rock_2_Yellow.None.png': 'owner procuring, #7097',
    'item/Scarf_2_Blue.None.png': 'owner procuring, #7097',
    'item/Seed_Pink.None.png': 'owner procuring, #7097',
    'item/Silk_Clear.None.png': 'owner procuring, #7097',
    'item/Silk_Magenta.None.png': 'owner procuring, #7097',
    'item/Silk_Violet.None.png': 'owner procuring, #7097',
    'item/Slab_Yellow.None.png': 'owner procuring, #7097',
    'item/Song_Blue.None.png': 'owner procuring, #7097',
    'item/Specs_Gray.None.png': 'owner procuring, #7097',
    'item/Tail_2_White.None.png': 'owner procuring, #7097',
    'item/Tail_Brown.None.png': 'owner procuring, #7097',
    'item/Tooth_White.None.png': 'owner procuring, #7097',
    'item/Torc_Blue.None.png': 'owner procuring, #7097',
    'item/Torc_Gold.None.png': 'owner procuring, #7097',
    'item/Torc_Gray.None.png': 'owner procuring, #7097',
    'item/Torc_LightBlue.None.png': 'owner procuring, #7097',
    'item/Torc_Red.None.png': 'owner procuring, #7097',
    'item/Torc_Silver.None.png': 'owner procuring, #7097',
    'item/Wing_LightBlue.None.png': 'owner procuring, #7097',
    'sound/battle/DUN_Throw_Arc.mp3':
        'the throw sound (epic #85, owner 2026-12-19); encoded from the rip\'s Ogg into cdn-upload/, 2026-12-20',
    'sound/battle/DUN_Throw_Spike.mp3':
        'the throw sound (epic #85, owner 2026-12-19); encoded from the rip\'s Ogg into cdn-upload/, 2026-12-20',
    'feature/sentry-duty/footprints/0001.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0004.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0007.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0025.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0037.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0054.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0066.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0079.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0133.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0152.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0155.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0158.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0163.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0194.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0198.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0231.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0235.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0252.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0255.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0258.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0265.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0278.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0293.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0300.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0307.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0322.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0329.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0345.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0387.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0390.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0393.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0396.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0399.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0403.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0417.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0447.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0509.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0511.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0532.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0566.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0585.png': SENTRY_FOOTPRINT_UPLOAD,
    'feature/sentry-duty/footprints/0622.png': SENTRY_FOOTPRINT_UPLOAD,
};

/**
 * Files whose keys are written relative to a CDN folder the code joins on
 * later, with that folder. Only for a constant compared against data that
 * is itself relative (the square's contract names its sheets this way).
 */
export const RELATIVE_BASES: Readonly<Record<string, string>> = {
    'src/app/features/town/scenes/hub-world/square-v5-station-lights.ts': 'feature/hub-world/square-v5',
};

/** The file types the client loads as assets. */
const ASSET_EXTENSION = /\.(?:png|jpe?g|webp|gif|json|ogg|mp3|m4a|wav|mp4|webm|glb|gltf|bin|ktx2)$/i;

/** A path in full: a root folder, at least one more segment, no placeholder, query or space. */
const PATH_SHAPE = /^[a-z0-9][a-z0-9_-]*\/[^\s?#<>*{}$\\]+$/i;

export interface AssetRef {
    /** The path as the code names it, e.g. `feature/world-map/backdrop.png`. */
    readonly key: string;
    /** Where it is named: `src/app/…/file.ts:line`, from the app root. */
    readonly at: string;
    /** `cdn` for a CDN root, `site` for a folder of `public/`. */
    readonly where: 'cdn' | 'site';
}

export interface AssetRefScan {
    /** Every static reference, one per site that names it. */
    readonly refs: readonly AssetRef[];
    /** Template literals shaped like a key under a known root that could not be resolved. */
    readonly dynamic: number;
    /** Keys in a `shipped: false` row: named, never asked for. */
    readonly unshipped: readonly AssetRef[];
}

/** Classify a string: a reference to the CDN, to `public/`, or not a reference at all. */
export function classifyPath(path: string, siteRoots: ReadonlySet<string>): AssetRef['where'] | null {
    if (!PATH_SHAPE.test(path) || !ASSET_EXTENSION.test(path)) return null;
    const root = path.slice(0, path.indexOf('/'));
    if (CDN_ROOTS.includes(root)) return 'cdn';
    if (siteRoots.has(root)) return 'site';
    return null;
}

/** The top-level folders of `public/`. */
export function siteRootsOf(publicDir: string): Set<string> {
    return new Set(
        readdirSync(publicDir, { withFileTypes: true })
            .filter(entry => entry.isDirectory())
            .map(entry => entry.name),
    );
}

/** Every `.ts` file under `dir` but specs, `.testing.ts` helpers and declarations, sorted. */
export function clientSourceFiles(dir: string): string[] {
    const out: string[] = [];
    const walk = (at: string): void => {
        for (const entry of readdirSync(at, { withFileTypes: true })) {
            const path = join(at, entry.name);
            if (entry.isDirectory()) walk(path);
            else if (/(?<!\.spec|\.testing|\.d)\.ts$/.test(entry.name)) out.push(path);
        }
    };
    walk(dir);
    return out.sort();
}

type StringExpr = ts.StringLiteral | ts.NoSubstitutionTemplateLiteral | ts.TemplateExpression;

function unwrap(node: ts.Expression): ts.Expression {
    let at = node;
    while (ts.isAsExpression(at) || ts.isSatisfiesExpression(at) || ts.isParenthesizedExpression(at)) at = at.expression;
    return at;
}

function isStringExpr(node: ts.Expression): node is StringExpr {
    return ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node);
}

/** True when `node` is a property value in an object literal that says `shipped: false`. */
function inUnshippedRow(node: ts.Node): boolean {
    const property = node.parent;
    if (!property || !ts.isPropertyAssignment(property) || property.initializer !== node) return false;
    const row = property.parent;
    if (!ts.isObjectLiteralExpression(row)) return false;
    return row.properties.some(
        other =>
            ts.isPropertyAssignment(other) &&
            ts.isIdentifier(other.name) &&
            other.name.text === 'shipped' &&
            other.initializer.kind === ts.SyntaxKind.FalseKeyword,
    );
}

/** Top-level `const NAME = <string expression>` declarations of one file. */
function topLevelStringConsts(file: ts.SourceFile): Map<string, StringExpr> {
    const out = new Map<string, StringExpr>();
    for (const statement of file.statements) {
        if (!ts.isVariableStatement(statement)) continue;
        if (!(statement.declarationList.flags & ts.NodeFlags.Const)) continue;
        for (const decl of statement.declarationList.declarations) {
            if (!ts.isIdentifier(decl.name) || !decl.initializer) continue;
            const init = unwrap(decl.initializer);
            if (isStringExpr(init)) out.set(decl.name.text, init);
        }
    }
    return out;
}

/**
 * Scan source files for static asset references.
 *
 * @param files absolute paths to read
 * @param appRoot the app root, for the `at` of each reference
 * @param siteRoots the top-level folders of `public/`
 */
export function scanAssetRefs(files: readonly string[], appRoot: string, siteRoots: ReadonlySet<string>): AssetRefScan {
    const parsed = files.map(path => ({
        path,
        source: ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS),
    }));
    const locals = new Map<ts.SourceFile, Map<string, StringExpr>>();
    // A name declared in more than one file resolves only where it is local.
    const global = new Map<string, { file: ts.SourceFile; expr: StringExpr } | null>();
    for (const { source } of parsed) {
        const consts = topLevelStringConsts(source);
        locals.set(source, consts);
        for (const [name, expr] of consts) global.set(name, global.has(name) ? null : { file: source, expr });
    }

    const resolving = new Set<StringExpr>();
    const resolve = (expr: StringExpr, file: ts.SourceFile): string | null => {
        if (!ts.isTemplateExpression(expr)) return expr.text;
        if (resolving.has(expr)) return null;
        resolving.add(expr);
        try {
            let text = expr.head.text;
            for (const span of expr.templateSpans) {
                const value = resolveExpression(span.expression, file);
                if (value === null) return null;
                text += value + span.literal.text;
            }
            return text;
        } finally {
            resolving.delete(expr);
        }
    };
    const resolveExpression = (node: ts.Expression, file: ts.SourceFile): string | null => {
        const inner = unwrap(node);
        if (isStringExpr(inner)) return resolve(inner, file);
        if (ts.isNumericLiteral(inner)) return inner.text;
        if (!ts.isIdentifier(inner)) return null;
        const local = locals.get(file)?.get(inner.text);
        if (local) return resolve(local, file);
        const shared = global.get(inner.text);
        return shared ? resolve(shared.expr, shared.file) : null;
    };

    const refs: AssetRef[] = [];
    const unshipped: AssetRef[] = [];
    let dynamic = 0;
    for (const { path, source } of parsed) {
        const file = relative(appRoot, path).split(sep).join('/');
        const base = RELATIVE_BASES[file];
        const visit = (node: ts.Node): void => {
            if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node)) {
                const value = resolve(node, source);
                if (value === null) {
                    // An unresolved template under a known root: counted, not checked.
                    const head = (node as ts.TemplateExpression).head.text;
                    if (classifyPath(`${head}x.png`, siteRoots) !== null) dynamic++;
                } else {
                    const where = classifyPath(value, siteRoots);
                    if (where) {
                        const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
                        const key = base && where === 'cdn' && !value.startsWith(`${base}/`) ? `${base}/${value}` : value;
                        (inUnshippedRow(node) ? unshipped : refs).push({ key, at: `${file}:${line}`, where });
                    }
                }
                if (ts.isTemplateExpression(node)) ts.forEachChild(node, visit);
                return;
            }
            ts.forEachChild(node, visit);
        };
        visit(source);
    }
    return { refs, dynamic, unshipped };
}

/** The CDN key list on disk: keys that answered 200 to a HEAD when it was written. */
export interface CdnKeyList {
    readonly checkedOn: string;
    readonly base: string;
    readonly keys: readonly string[];
}

/** Read and shape-check `cdn-keys.json`. */
export function readCdnKeyList(path: string): CdnKeyList {
    const raw: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (typeof raw !== 'object' || raw === null) throw new Error(`${path}: not an object`);
    const list = raw as Record<string, unknown>;
    if (typeof list['checkedOn'] !== 'string' || typeof list['base'] !== 'string' || !Array.isArray(list['keys'])) {
        throw new Error(`${path}: expected { checkedOn, base, keys[] }`);
    }
    const keys = list['keys'].filter((key): key is string => typeof key === 'string');
    if (keys.length !== list['keys'].length) throw new Error(`${path}: every key must be a string`);
    return { checkedOn: list['checkedOn'], base: list['base'], keys };
}

/** How `cdn-keys.json` is written: sorted, unique, two-space JSON and a final newline. */
export function serializeCdnKeyList(list: CdnKeyList): string {
    const keys = [...new Set(list.keys)].sort();
    return `${JSON.stringify({ checkedOn: list.checkedOn, base: list.base, keys }, null, 2)}\n`;
}

export interface AssetRefProblems {
    /** CDN references the key list does not hold, and not pending: the file was never seen on the CDN. */
    readonly missingOnCdn: readonly AssetRef[];
    /** Site references with no file under `public/`. */
    readonly missingOnSite: readonly AssetRef[];
    /** Listed keys nothing references any more: the list is out of date. */
    readonly unreferenced: readonly string[];
    /** Pending keys the CDN key list now holds: take them off `PENDING_UPLOAD`. */
    readonly stalePending: readonly string[];
    /** References still waiting on an upload (not a failure, said out loud). */
    readonly pending: readonly AssetRef[];
}

/** Compare a scan against the CDN key list and `public/`. */
export function findAssetRefProblems(
    refs: readonly AssetRef[],
    cdnKeys: ReadonlySet<string>,
    publicDir: string,
    pendingUpload: Readonly<Record<string, string>> = PENDING_UPLOAD,
): AssetRefProblems {
    const cdnReferenced = new Set(refs.filter(ref => ref.where === 'cdn').map(ref => ref.key));
    const isPending = (key: string): boolean => Object.hasOwn(pendingUpload, key) && !cdnKeys.has(key);
    const siteFile = (key: string): boolean => {
        const path = join(publicDir, ...key.split('/'));
        return existsSync(path) && statSync(path).isFile();
    };
    const cdnMisses = refs.filter(ref => ref.where === 'cdn' && !cdnKeys.has(ref.key));
    return {
        missingOnCdn: cdnMisses.filter(ref => !isPending(ref.key)),
        missingOnSite: refs.filter(ref => ref.where === 'site' && !siteFile(ref.key)),
        unreferenced: [...cdnKeys].filter(key => !cdnReferenced.has(key)).sort(),
        stalePending: Object.keys(pendingUpload)
            .filter(key => cdnKeys.has(key))
            .sort(),
        pending: cdnMisses.filter(ref => isPending(ref.key)),
    };
}

/** Every problem as a line a person can act on; empty when the tree passes. */
export function describeAssetRefProblems(problems: AssetRefProblems, keyListPath: string): string[] {
    return [
        ...problems.missingOnCdn.map(
            ref => `${ref.at}: ${ref.key} is not in ${keyListPath} (upload it, then \`pnpm run audit:asset-refs -- --write\`; or mark its row \`shipped: false\`)`,
        ),
        ...problems.missingOnSite.map(ref => `${ref.at}: ${ref.key} is not a file under public/`),
        ...problems.unreferenced.map(key => `${keyListPath}: ${key} is referenced nowhere (\`pnpm run audit:asset-refs -- --write\` drops it)`),
        ...problems.stalePending.map(key => `PENDING_UPLOAD: ${key} is on the CDN key list now; remove it`),
    ];
}

/** Paths of the app this check reads, from the app root. */
export function appPaths(appRoot: string): { src: string; publicDir: string; keyList: string } {
    return {
        src: join(appRoot, 'src', 'app'),
        publicDir: join(appRoot, 'public'),
        keyList: join(appRoot, 'scripts', 'assets', 'cdn-keys.json'),
    };
}
