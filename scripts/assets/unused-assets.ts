/**
 * The other half of the asset reference check: files that are THERE and that
 * nothing in the game asks for any more.
 *
 * `asset-refs.ts` catches a file the client names and the CDN lacks. Nothing
 * caught the reverse, so when the old homes and the old furniture left the
 * code (2026-12-25 to 2027-01-01) their art stayed on the asset host and in
 * the repository with no list of it. This module finds such files, and
 * `unused-assets.json` beside it is the list: what each group was, what used
 * it last, and every file with its size.
 *
 * NOTHING HERE DELETES ANYTHING, and a file on the list is not cleared for
 * deletion. Deleting one, on the host or here, needs the owner's explicit yes
 * (`docs/audit/unused-home-art.md`).
 *
 * How a file gets noticed. The host cannot be listed, so the work list is
 * what it says about itself and what the repository holds:
 *
 * - `objects/manifest.json`: a sheet no string in the client names (a string
 *   literal, or a template such as `Flower_${x}_Base.None`), and no Tiled map
 *   that is loaded places;
 * - `models/manifest.json`: a model no `shipped` row of `MODEL_REGISTRY` has;
 * - `public/maps/`: a map no scene loads, its heightmap, and the paintings
 *   on the host that only such maps name;
 * - `cdn-keys.json`: a key the client stopped naming (the audit's `--write`
 *   moves it here instead of dropping it in silence).
 *
 * Two checks read it. `scripts/unused-assets.spec.ts` (offline, in
 * `pnpm run test`) fails when a change leaves a file unused that is not
 * listed, and when a listed file is asked for again. `audit-asset-refs.ts`
 * does the same against the live manifests, and its `--write` updates the list.
 *
 * What it cannot see: a file on the host that no manifest, map or earlier
 * key list ever named, and a use outside this client (the film scripts, an
 * older build still open in a browser). A string that happens to equal a
 * sheet's name keeps the sheet off the list, which is the safe side.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { CAMP_IDS } from '../../src/app/shared/config/terrain-registry.ts';
import { MODEL_REGISTRY, type ModelRow } from '../../src/app/shared/config/model-registry.ts';

/** Where the list is, from the app root. */
export const UNUSED_LIST_PATH = 'scripts/assets/unused-assets.json';

/** Where the audit puts a file nobody has described yet. */
export const NEW_GROUP_ID = 'new';

/** Files that were one thing to the player, and lost their last user together. */
export interface UnusedGroup {
    readonly id: string;
    readonly title: string;
    /** `host`: keys on the asset host. `repository`: paths from the app root. */
    readonly where: 'host' | 'repository';
    /** What asked for them last, and the commit that ended it. */
    readonly lastUser: string;
    /** File → bytes. */
    readonly files: Readonly<Record<string, number>>;
}

export interface UnusedList {
    /** The day every host file below last answered 200. */
    readonly checkedOn: string;
    readonly base: string;
    readonly groups: readonly UnusedGroup[];
}

/** One entry of a sheet manifest: what this needs of it. */
export interface HostSheet {
    readonly key: string;
    readonly name?: string;
    readonly image: string;
    readonly json: string;
}

/**
 * Files that name sheets without drawing one: the playback rates of every
 * animated strip, and the generated credits.
 */
const NOT_A_USER = /(?:animated-objects\.config|\.generated)\.ts$/;

/** Prose: a page's "Evolution" is the word, never the sheet of that name. */
const PROSE = /\/features\/wiki\//;

export interface ClientNames {
    /** Every string literal. */
    readonly literals: ReadonlySet<string>;
    /** The literals a sheet's bare name may be looked up in (no prose). */
    readonly bare: ReadonlySet<string>;
    /** Every template literal with enough text of its own to mean something. */
    readonly templates: readonly RegExp[];
}

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A template literal as a pattern, its holes one or more characters. Null
 * when it has under four letters of its own besides the folder and a sheet's
 * `.None` or `.Flip`: `objects/${name}.png` would match every sheet there is.
 */
export function templatePattern(parts: readonly string[]): RegExp | null {
    const own = parts.join('').replace(/^objects\/|\.(?:None|Flip|Night|png|json)/g, '').replace(/[^A-Za-z]/g, '');
    return own.length < 4 ? null : new RegExp(`^${parts.map(escape).join('.+')}$`);
}

/** Every string the client's source holds, comments left out. */
export function clientNames(files: readonly string[]): ClientNames {
    const literals = new Set<string>();
    const bare = new Set<string>();
    const templates = new Map<string, RegExp>();
    for (const path of files) {
        if (NOT_A_USER.test(path)) continue;
        const prose = PROSE.test(path);
        const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
        const visit = (node: ts.Node): void => {
            if (ts.isStringLiteralLike(node)) {
                literals.add(node.text);
                if (!prose) bare.add(node.text);
            } else if (ts.isTemplateExpression(node)) {
                const pattern = templatePattern([node.head.text, ...node.templateSpans.map(span => span.literal.text)]);
                if (pattern) templates.set(pattern.source, pattern);
            }
            ts.forEachChild(node, visit);
        };
        visit(source);
    }
    return { literals, bare, templates: [...templates.values()] };
}

/** Every string value in a JSON document. */
function jsonStrings(node: unknown, out: Set<string>): Set<string> {
    if (typeof node === 'string') out.add(node);
    else if (node && typeof node === 'object') Object.values(node).forEach(value => jsonStrings(value, out));
    return out;
}

/** A sheet's `objects/` files: its picture and its frame table. */
export const sheetFiles = (sheet: HostSheet): string[] => [`objects/${sheet.image}`, `objects/${sheet.json}`];

export interface PublicMaps {
    /** Map files no scene loads, and their heightmaps, as paths from the app root. */
    readonly unloaded: readonly string[];
    /** Host pictures only those maps name. */
    readonly paintings: readonly string[];
    /** Every string in a map that is loaded. */
    readonly strings: ReadonlySet<string>;
}

/** The maps in `public/maps`, split by whether anything loads them. */
export function readPublicMaps(publicDir: string, names: ClientNames, camps: readonly string[] = CAMP_IDS): PublicMaps {
    const dir = join(publicDir, 'maps');
    // A camp's map and every `zone-` map are loaded by an id; any other is named in full.
    const loads = (map: string): boolean => camps.includes(map) || map.startsWith('zone-') || names.literals.has(`maps/${map}.json`);
    const unloaded: string[] = [];
    const strings = new Set<string>();
    const idle = new Set<string>();
    for (const file of readdirSync(dir).filter(name => name.endsWith('.json')).sort()) {
        const map = file.slice(0, -'.json'.length);
        const used = loads(map);
        jsonStrings(JSON.parse(readFileSync(join(dir, file), 'utf8')), used ? strings : idle);
        if (used) continue;
        unloaded.push(`public/maps/${file}`);
        if (existsSync(join(dir, 'heightmaps', `${map}.png`))) unloaded.push(`public/maps/heightmaps/${map}.png`);
    }
    const paintings = [...idle].filter(key => /^(?:feature|tilesets)\/.+\.png$/.test(key) && !strings.has(key) && !names.literals.has(key));
    return { unloaded, paintings: paintings.sort(), strings };
}

/** Sheets of `objects/manifest.json` nothing draws. */
export function unusedSheets(sheets: readonly HostSheet[], names: ClientNames, maps: Pick<PublicMaps, 'strings'>): HostSheet[] {
    return sheets.filter(sheet => {
        const bare = sheet.name ?? sheet.key;
        const keys = [sheet.key, `objects/${sheet.image}`];
        return (
            !keys.some(key => names.literals.has(key) || maps.strings.has(key) || names.templates.some(pattern => pattern.test(key))) &&
            !names.bare.has(bare) &&
            !maps.strings.has(bare)
        );
    });
}

/** Ids of host models that no row of the registry ships. */
export function unusedModels(ids: readonly string[], registry: Readonly<Record<string, ModelRow>> = MODEL_REGISTRY): string[] {
    return ids.filter(id => !Object.hasOwn(registry, id) || registry[id].status !== 'shipped');
}

/** The model a host key is a file of (`models/bed.phone.glb` → `bed`), or null. */
export const modelIdOf = (key: string): string | null => /^models\/([^./]+)(?:\.[a-z]+)?\.glb$/.exec(key)?.[1] ?? null;

/** Read and shape-check `unused-assets.json`. */
export function readUnusedList(path: string): UnusedList {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as UnusedList;
    if (typeof raw.checkedOn !== 'string' || typeof raw.base !== 'string' || !Array.isArray(raw.groups)) {
        throw new Error(`${path}: expected { checkedOn, base, groups[] }`);
    }
    const seen = new Set<string>();
    for (const group of raw.groups) {
        if (!group.id || !group.title || !group.lastUser || !['host', 'repository'].includes(group.where)) {
            throw new Error(`${path}: group ${group.id || '(no id)'} needs an id, a title, a lastUser and where`);
        }
        for (const [file, bytes] of Object.entries(group.files as Record<string, number>)) {
            if (!Number.isInteger(bytes) || bytes <= 0) throw new Error(`${path}: ${file} has no size`);
            if (seen.has(file)) throw new Error(`${path}: ${file} is listed twice`);
            seen.add(file);
        }
    }
    return raw;
}

/** How the list is written: files sorted in each group, empty groups gone. */
export function serializeUnusedList(list: UnusedList): string {
    const groups = list.groups
        .filter(group => Object.keys(group.files).length > 0)
        .map(({ id, title, where, lastUser, files }) => ({
            id, title, where, lastUser,
            files: Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))),
        }));
    return `${JSON.stringify({ checkedOn: list.checkedOn, base: list.base, groups }, null, 2)}\n`;
}

/** Every listed file of one place. */
export function listedFiles(list: UnusedList, where: UnusedGroup['where']): Map<string, number> {
    return new Map(list.groups.filter(group => group.where === where).flatMap(group => Object.entries(group.files)));
}

/**
 * The list after a sweep: `found` files it does not hold go under
 * {@link NEW_GROUP_ID} (a person then says what they were), and files that
 * are `gone` or asked for again leave it.
 */
export function updateUnusedList(
    list: UnusedList,
    found: ReadonlyMap<string, number>,
    leave: ReadonlySet<string>,
    checked: Pick<UnusedList, 'checkedOn' | 'base'>,
): UnusedList {
    const held = listedFiles(list, 'host');
    const added = Object.fromEntries([...found].filter(([file]) => !held.has(file)));
    const groups = list.groups.map(group => ({
        ...group,
        files: Object.fromEntries([
            ...Object.entries(group.files)
                .filter(([file]) => !leave.has(file))
                .map(([file, bytes]) => [file, (group.where === 'host' ? found.get(file) : undefined) ?? bytes] as const),
            ...(group.id === NEW_GROUP_ID ? Object.entries(added) : []),
        ]),
    }));
    if (!groups.some(group => group.id === NEW_GROUP_ID)) {
        groups.push({ id: NEW_GROUP_ID, title: 'Found by the audit, not described yet', where: 'host', lastUser: 'not looked up yet', files: added });
    }
    return { ...checked, groups };
}

/** `262 files, 250.1 MB`. */
export function describeSize(sizes: Iterable<number>): string {
    const all = [...sizes];
    const bytes = all.reduce((sum, size) => sum + size, 0);
    const size = bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`;
    return `${all.length} file${all.length === 1 ? '' : 's'}, ${size}`;
}
