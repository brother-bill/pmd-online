import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { WIKI_SECTIONS, TYPE_CHART, ACCURACY_STAGES } from './wiki.content';
import { calculatePMDDamage } from '../../shared/lib/pokemon-data/pmd-damage';

const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;

describe('player wiki reference integrity', () => {
    it('keeps every section addressable and every cited source present', () => {
        const ids = WIKI_SECTIONS.map(section => section.id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const section of WIKI_SECTIONS) {
            expect(section.id).toMatch(/^[a-z]+(?:-[a-z]+)*$/);
            expect(section.topics.length).toBeGreaterThan(0);
            expect(section.sources.length).toBeGreaterThan(0);
            for (const source of section.sources) {
                expect(existsSync(join(nodeProcess?.cwd() ?? '', source)), source).toBe(true);
            }
            for (const topic of section.topics) {
                if (topic.table) {
                    for (const row of topic.table.rows) {
                        expect(row.length, topic.table.caption).toBe(topic.table.headings.length);
                    }
                }
                for (const link of topic.links ?? []) {
                    if (link.href.startsWith('/asset-attribution/')) {
                        expect(existsSync(join(nodeProcess?.cwd() ?? '', 'public', link.href)), link.href).toBe(true);
                    } else {
                        expect(new URL(link.href).protocol).toBe('https:');
                    }
                }
            }
        }
    });

    it('documents PMD factors and separates declared immunity from actual damage', () => {
        expect(TYPE_CHART.rows).toHaveLength(18);
        const electric = TYPE_CHART.rows.find(row => row[0] === 'Electric')!;
        expect(electric[1]).toContain('Water');
        expect(electric[4]).toContain('Ground');
        const ground = TYPE_CHART.rows.find(row => row[0] === 'Ground')!;
        expect(ground[3]).toContain('Flying');
        // If these are fixed in combat, the wiki's explicit limitation needs review.
        expect(calculatePMDDamage('Pikachu', 'Sandshrew', 'Thunder Shock').damage).toEqual([1, 1]);
        expect(calculatePMDDamage('Sandshrew', 'Pidgey', 'Earthquake').damage).toEqual([1, 1]);
    });

    it('retains the accuracy scale described by the worked example', () => {
        expect(ACCURACY_STAGES.rows).toHaveLength(21);
        expect(ACCURACY_STAGES.rows[10]).toEqual(['0', '×1']);
        expect(ACCURACY_STAGES.rows[12]).toEqual(['+2', '×1.25']);
    });
});
