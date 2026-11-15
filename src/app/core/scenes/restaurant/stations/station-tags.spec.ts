import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { gridOf, initKitchen } from '../../../../shared/lib/kitchen/kitchen-machine';
import { stationTag, stationTagKey } from './station-tags';
import type { StationTag } from './station-tags';

/**
 * The always-on word on each station's front (R23). On the Diner the stoves
 * are pot (7,1), pan (8,1) — "only x=8 is a pan", which the owner could not
 * tell from the other two — then the press (10,1), boards (13,1)/(14,1), the
 * sink / rack / bin column at x=22.
 */
const W = 24;
const at = (x: number, y: number) => y * W + x;

function diner() {
    const s = initKitchen({
        seed: 7,
        blueprintId: 'diner',
        menu: ['apple_slices', 'oran_stew', 'sitrus_sizzle', 'dream_juice'],
        chefs: [{ peer: 'me', species: '0025' }],
        countdownSeconds: 0,
    });
    const grid = gridOf(s);
    const tagAt = (cell: number) => {
        const i = grid.stationAt[cell];
        return stationTag(s, grid.stations[i], i);
    };
    return { s, grid, tagAt };
}

describe('station tags (R23)', () => {
    it('names each stove by the vessel on it: Pot, Pan', () => {
        const { tagAt } = diner();
        expect(tagAt(at(7, 1))).toBe('pot');
        expect(tagAt(at(8, 1))).toBe('pan');
    });

    it('follows the pan when it is carried off: the stove it left says Stove, the one it lands on says Pan', () => {
        const { s, grid, tagAt } = diner();
        const from = s.cells[grid.stationAt[at(8, 1)]];
        const pan = from.holds[0];
        from.holds = [];
        expect(tagAt(at(8, 1))).toBe('stove');
        s.cells[grid.stationAt[at(7, 1)]].holds = [pan];
        expect(tagAt(at(7, 1))).toBe('pan');
    });

    it('a steak straight on a stove (#4264 item 3) leaves it saying Stove', () => {
        const { s, grid, tagAt } = diner();
        const id = s.nextId++;
        s.items[id] = { id, kind: 'ing', itemId: 'steak', via: [], progress: 30 };
        s.cells[grid.stationAt[at(8, 1)]].holds = [id];
        expect(tagAt(at(8, 1))).toBe('stove');
    });

    it('tags every kitchen station, and none of the furniture', () => {
        const { tagAt, grid } = diner();
        expect(tagAt(at(10, 1))).toBe('press');
        expect(tagAt(at(13, 1))).toBe('board');
        expect(tagAt(at(22, 1))).toBe('sink');
        expect(tagAt(at(22, 2))).toBe('rack');
        expect(tagAt(at(22, 3))).toBe('bin');
        expect(tagAt(at(1, 1))).toBeNull(); // a crate draws its ingredient
        expect(tagAt(at(1, 5))).toBeNull(); // a counter
        expect(tagAt(grid.stations[grid.tables[0]].c)).toBeNull();
    });

    it('every tag has its word in en / es / ja, and the stove\'s name carries the vessel', () => {
        const tags: StationTag[] = ['pan', 'pot', 'stove', 'board', 'sink', 'rack', 'press', 'bin', 'pass', 'hatch', 'bell'];
        for (const lang of ['en', 'es', 'ja']) {
            const path = [`public/i18n/${lang}.json`, `apps/pmd-online/public/i18n/${lang}.json`]
                .map(p => join(process.cwd(), p))
                .find(existsSync);
            const pack = JSON.parse(readFileSync(path!, 'utf-8')) as Record<string, unknown>;
            const lookup = (key: string): unknown =>
                key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], pack);
            for (const tag of tags) expect(typeof lookup(stationTagKey(tag)), `${lang} ${tag}`).toBe('string');
            expect(lookup('story.restaurant.station.stoveOf'), lang).toContain('{{vessel}}');
            for (const kind of ['hatch', 'bell']) expect(typeof lookup(`story.restaurant.station.${kind}`), `${lang} ${kind}`).toBe('string');
        }
    });
});
