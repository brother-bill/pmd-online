import { describe, expect, it } from 'vitest';
import { fillWithDefaultSettings, INTERNAL_STORE_SCHEMA } from 'rxdb';
import { getValidator as ajvValidator } from 'rxdb/plugins/validate-ajv';
import { pmdLocalSchema } from './database.schema';
import { saveCollections } from './database.service';
import { SAVE_SCHEMA_FIXTURE } from './save-schema.fixture';
import { saveSchemaValidator, type SaveSchema } from './save-validation';

/**
 * The save's validator moved from ajv to z-schema (`save-validation.ts`):
 * ajv compiles with `new Function`, which the site's CSP refuses (#3714).
 * ajv stays here, in a spec, as the reference: for every schema RxDB
 * validates a save write against (each collection's, the last version before
 * it, and RxDB's own internal store), a document and a few hundred mutations
 * of it get the SAME verdict from both. A schema keyword the two read
 * differently, or one newer than draft-04 that z-schema would ignore, fails
 * the keyword check before it can change a verdict unseen.
 */

type Schema = Record<string, unknown>;

/** Keywords whose meaning ajv (draft-07) and z-schema (draft-04) agree on. */
const SHARED_KEYWORDS = new Set([
    'type', 'properties', 'required', 'additionalProperties', 'items', 'enum',
    'minimum', 'maximum', 'multipleOf', 'minLength', 'maxLength', 'minItems', 'maxItems',
    'title', 'description', 'default',
]);
/** RxDB's own annotations, which neither validator reads (ajv is told to ignore them). */
const RXDB_KEYWORDS = new Set([
    'version', 'primaryKey', 'indexes', 'encrypted', 'keyCompression', 'final',
    'sharding', 'internalIndexes', 'attachments', 'ref', 'crdt',
]);

const logger = { info: () => undefined };

/** RxDB's defaults on a schema, as a storage instance receives it. */
const filled = (schema: unknown): SaveSchema => fillWithDefaultSettings(schema as SaveSchema);

const schemas: [string, SaveSchema][] = [
    ...Object.entries(saveCollections(logger)).map(([name, creator]): [string, SaveSchema] => [name, filled(creator.schema)]),
    ...Object.entries(SAVE_SCHEMA_FIXTURE).flatMap(([name, entry]): [string, SaveSchema][] =>
        entry.previous ? [[`${name} v${entry.previous.version}`, filled(entry.previous.schema)]] : []),
    // Not registered until doc 74's switch, and the first schema whose
    // sub-objects carry their own `required`.
    ['pmdLocal (unregistered)', filled(pmdLocalSchema)],
    ['RxDB internal store', INTERNAL_STORE_SCHEMA],
];

const typesOf = (node: Schema): string[] =>
    node['type'] === undefined ? [] : Array.isArray(node['type']) ? (node['type'] as string[]) : [node['type'] as string];

/** Every keyword a schema node uses, by path; `properties`' children are names, not keywords. */
function keywordsOf(node: Schema, path: string, out: [string, string][]): [string, string][] {
    for (const [key, value] of Object.entries(node)) {
        out.push([path, key]);
        if (key === 'properties') {
            for (const [name, child] of Object.entries(value as Record<string, Schema>)) keywordsOf(child, `${path}.${name}`, out);
        } else if ((key === 'items' || key === 'additionalProperties') && value && typeof value === 'object') {
            keywordsOf(value as Schema, `${path}[${key}]`, out);
        }
    }
    return out;
}

/** A document that satisfies `node`, with every optional property filled in too. */
function sample(node: Schema): unknown {
    if (Array.isArray(node['enum'])) return node['enum'][0];
    const type = typesOf(node).find(candidate => candidate !== 'null') ?? typesOf(node)[0];
    switch (type) {
        case 'object': {
            const doc: Record<string, unknown> = {};
            for (const [name, child] of Object.entries((node['properties'] ?? {}) as Record<string, Schema>)) doc[name] = sample(child);
            const extra = node['additionalProperties'];
            if (extra && typeof extra === 'object') doc['someKey'] = sample(extra as Schema);
            return doc;
        }
        case 'array': {
            const items = node['items'] as Schema | undefined;
            const max = (node['maxItems'] as number | undefined) ?? 2;
            return items && max > 0 ? [sample(items)] : [];
        }
        case 'string':
            return 'a'.repeat(Math.min(Math.max((node['minLength'] as number | undefined) ?? 1, 1), (node['maxLength'] as number | undefined) ?? 8));
        case 'number':
        case 'integer': {
            const min = node['minimum'] as number | undefined;
            const max = node['maximum'] as number | undefined;
            return min ?? (max !== undefined && max < 1 ? max : 1);
        }
        case 'boolean':
            return false;
        case 'null':
            return null;
        default:
            return 'anything';
    }
}

/** Values to put in a node's place: wrong types, bounds either side, JSON's edge cases. */
function replacements(node: Schema): unknown[] {
    const values: unknown[] = [undefined, null, '', 'x', 0, 1, -1, 1.5, true, [], {}, Number.NaN, Number.POSITIVE_INFINITY];
    const { minimum, maximum, minLength, maxLength, maxItems, minItems, enum: choices } = node as Record<string, unknown>;
    for (const bound of [minimum, maximum]) {
        if (typeof bound === 'number') values.push(bound, bound - 1, bound + 1, bound - 0.5, bound + 0.5);
    }
    for (const bound of [minLength, maxLength]) {
        if (typeof bound === 'number') {
            for (const length of [bound - 1, bound, bound + 1]) {
                if (length >= 0) values.push('a'.repeat(length), '😀'.repeat(length));
            }
        }
    }
    const item = node['items'] && typeof node['items'] === 'object' ? sample(node['items'] as Schema) : 1;
    for (const bound of [minItems, maxItems]) {
        if (typeof bound === 'number') {
            for (const length of [bound - 1, bound, bound + 1]) if (length >= 0) values.push(Array.from({ length }, () => item));
        }
    }
    if (typesOf(node).includes('array')) values.push([undefined], [null], [item, 'x']);
    if (Array.isArray(choices)) values.push(...choices, `${String(choices[0])}-not`);
    return values;
}

interface Case { label: string; doc: unknown }

/** The sample and, for every node in it, the sample with that node removed or replaced. */
function cases(schema: Schema): Case[] {
    const base = sample(schema);
    const out: Case[] = [{ label: 'the sample', doc: base }];
    const visit = (node: Schema, path: string[]) => {
        const set = (value: unknown, remove = false): unknown => {
            const doc = structuredClone(base) as Record<string, unknown>;
            let parent: Record<string, unknown> = doc;
            for (const step of path.slice(0, -1)) parent = parent[step] as Record<string, unknown>;
            const last = path[path.length - 1];
            if (remove) delete parent[last];
            else parent[last] = value;
            return doc;
        };
        if (path.length > 0) {
            out.push({ label: `${path.join('.')} removed`, doc: set(undefined, true) });
            for (const value of replacements(node)) out.push({ label: `${path.join('.')} = ${String(JSON.stringify(value))}`, doc: set(value) });
        }
        if (typesOf(node).includes('object')) {
            const target = path.length === 0 ? base : path.reduce<unknown>((at, step) => (at as Record<string, unknown>)[step], base);
            if (target && typeof target === 'object' && !Array.isArray(target)) {
                const extraKey = structuredClone(base) as Record<string, unknown>;
                const at = path.reduce<Record<string, unknown>>((parent, step) => parent[step] as Record<string, unknown>, extraKey);
                at['notInTheSchema'] = 1;
                out.push({ label: `${path.join('.') || 'root'} + an unknown key`, doc: extraKey });
            }
            for (const [name, child] of Object.entries((node['properties'] ?? {}) as Record<string, Schema>)) visit(child, [...path, name]);
        }
    };
    visit(schema, []);
    return out;
}

describe('save validation without eval (z-schema, judged against ajv)', () => {
    it('covers every save collection', () => {
        expect(schemas.length).toBeGreaterThan(Object.keys(saveCollections(logger)).length);
    });

    it.each(schemas)('%s uses only keywords both validators read the same way', (_name, schema) => {
        const unknown = keywordsOf(schema as unknown as Schema, '#', [])
            .filter(([, key]) => !SHARED_KEYWORDS.has(key) && !RXDB_KEYWORDS.has(key))
            .map(([path, key]) => `${path}: ${key}`);
        expect(unknown).toEqual([]);
    });

    it.each(schemas)('%s: z-schema and ajv agree on the sample and every mutation of it', (_name, schema) => {
        const ajv = ajvValidator(schema) as (doc: unknown) => unknown[];
        const ours = saveSchemaValidator(schema);
        const all = cases(schema as unknown as Schema);
        expect(ours(all[0].doc)).toEqual([]);
        expect(ajv(all[0].doc)).toEqual([]);
        const disagreements = all
            .map(({ label, doc }) => ({ label, ajv: ajv(doc).length === 0, zSchema: ours(doc).length === 0 }))
            .filter(verdict => verdict.ajv !== verdict.zSchema);
        expect(disagreements).toEqual([]);
        // The mutations are not all accepted: the check would agree trivially if nothing were validated.
        expect(all.filter(({ doc }) => ours(doc).length > 0).length).toBeGreaterThan(all.length / 4);
    });

    it('reads a key set to undefined as absent, as ajv does, but not an undefined array item', () => {
        const schema = filled({
            version: 0, primaryKey: 'id', type: 'object',
            properties: { id: { type: 'string', maxLength: 8 }, note: { type: 'string' }, list: { type: 'array', items: { type: 'string' } } },
            required: ['id'],
        });
        const ours = saveSchemaValidator(schema);
        const doc = sample(schema as unknown as Schema) as Record<string, unknown>;
        expect(ours({ ...doc, note: undefined })).toEqual([]);
        expect(ours({ ...doc, list: [undefined] })).not.toEqual([]);
    });
});
