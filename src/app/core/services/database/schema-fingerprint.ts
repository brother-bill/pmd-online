/**
 * A short, stable name for one exact save schema: FNV-1a over its JSON.
 *
 * Shared by `scripts/generate-save-schema-fixture.ts` (which records today's
 * fingerprint in the fixture) and `database.migration-round-trip.spec.ts`
 * (which recomputes it), so the spec can tell when a schema moved without the
 * fixture being regenerated. No imports on purpose: the script loads this file
 * with Node's type stripping.
 *
 * The whole schema counts, descriptions included, because RxDB's own schema
 * hash does (`JSON.stringify(jsonSchema)`): an existing save whose stored hash
 * differs at the same version fails to open with DB6.
 */
export function schemaFingerprint(schema: unknown): string {
    const text = JSON.stringify(schema);
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(16).padStart(8, '0');
}
