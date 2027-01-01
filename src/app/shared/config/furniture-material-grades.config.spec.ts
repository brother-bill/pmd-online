import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { FURNITURE_MATERIAL_GRADES, GRADE_TARGETS, type FurnitureAuditColor } from './furniture-material-grades.config';
import { MODEL_REGISTRY, type ModelRow } from './model-registry';

interface AuditRow {
    readonly id: string;
    readonly clusters: readonly { readonly hex: string; readonly share: number }[];
}

/** The audit the grades were read off: the "before" capture, part 1 of #4820. */
const AUDIT = JSON.parse(
    readFileSync(resolve(process.cwd(), 'docs/art/furniture-material-audit-2026-11/audit.json'), 'utf8'),
) as { readonly rows: readonly AuditRow[] };
const AUDIT_ROWS = new Map(AUDIT.rows.map(row => [row.id, row]));

/** The proposal's fate table: the ids it marks remap, the game's own and the old furniture's. */
const PROPOSAL = readFileSync(resolve(process.cwd(), 'docs/art/furniture-sets-2026-11/README.md'), 'utf8');
const REMAP_FATES = [...PROPOSAL.matchAll(/^\| `([a-z0-9_]+)` \| [a-z-]+ \| remap \|/gm)].map(match => match[1]);

const GRADES = Object.entries(FURNITURE_MATERIAL_GRADES);
const MODELS: Readonly<Record<string, ModelRow>> = MODEL_REGISTRY;

describe('FURNITURE_MATERIAL_GRADES', () => {
    it('grades exactly the models the proposal marks remap that the game still stands', () => {
        expect(Object.keys(FURNITURE_MATERIAL_GRADES).sort()).toEqual(REMAP_FATES.filter(id => id in MODELS).sort());
    });

    it('keys every grade by a shipped MODEL_REGISTRY row', () => {
        const unshipped = GRADES.map(([id]) => id).filter(id => MODELS[id]?.status !== 'shipped');
        expect(unshipped).toEqual([]);
    });

    it('moves every remap onto one of the targets, and every target has one', () => {
        const wrong = GRADES.flatMap(([id, grade]) =>
            grade.remaps.filter(remap => !(remap.target in GRADE_TARGETS)).map(remap => `${id}: ${remap.target}`),
        );
        expect(wrong).toEqual([]);
        expect([...new Set(GRADES.flatMap(([, grade]) => grade.remaps.map(remap => remap.target)))].sort()).toEqual(Object.keys(GRADE_TARGETS).sort());
        expect(GRADES.filter(([, grade]) => grade.remaps.length === 0).map(([id]) => id)).toEqual([]);
    });

    it.each(GRADES)('%s: every color is a cluster of its audit row, at its share, and every cluster is named once', (id, grade) => {
        const row = AUDIT_ROWS.get(id);
        expect(row, `${id} has no audit row`).toBeDefined();
        const named: FurnitureAuditColor[] = [...grade.remaps.flatMap(remap => [remap.source, ...remap.shades]), ...grade.keep];
        expect(named.map(color => color.hex).sort()).toEqual(row!.clusters.map(cluster => cluster.hex).sort());
        for (const color of named) {
            expect(color.share).toBe(row!.clusters.find(cluster => cluster.hex === color.hex)?.share);
        }
    });

    it('bounds every remap with a tolerance of ΔE 12 to 30', () => {
        const out = GRADES.flatMap(([id, grade]) =>
            grade.remaps.filter(remap => remap.toleranceDeltaE < 12 || remap.toleranceDeltaE > 30).map(remap => `${id}: ${remap.toleranceDeltaE}`),
        );
        expect(out).toEqual([]);
    });

    it("names the fate table's own cluster as each source", () => {
        const wrong = GRADES.flatMap(([id, grade]) => {
            const line = PROPOSAL.split('\n').find(text => text.startsWith(`| \`${id}\` |`)) ?? '';
            return grade.remaps.filter(remap => !line.includes(`| remap | ${remap.source.hex} (`)).map(() => id);
        });
        expect(wrong).toEqual([]);
    });
});
