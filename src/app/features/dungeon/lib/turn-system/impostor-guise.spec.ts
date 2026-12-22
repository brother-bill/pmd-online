import { describe, expect, it } from 'vitest';
import { impostorGuise, wildIllusionGuise } from './illusion';

/** Who an impostor outlaw passes for (#7152). Its staging is `outlaw-variants.spec.ts`. */

const FLOOR_SEED = 0x2c05_809a;
const TABLE = ['Rattata', 'Geodude', 'Pidgey', 'Zorua'].map(name => ({ name }));
const ids = Array.from({ length: 400 }, (_, i) => `outlaw-daily-${i}`);
const worn = (species: string, id: string, table: { name: string }[] = TABLE) =>
    impostorGuise(species, table, FLOOR_SEED, id)?.species;

describe('impostorGuise', () => {
    it('is any species of the table but its own, evenly, and the same for the same floor and body', () => {
        const counts = new Map<string, number>();
        for (const id of ids) {
            const guise = impostorGuise('Rattata', TABLE, FLOOR_SEED, id)!;
            expect(guise.name).toBe(guise.species);
            expect(worn('Rattata', id)).toBe(guise.species);
            counts.set(guise.species, (counts.get(guise.species) ?? 0) + 1);
        }
        expect([...counts.keys()].sort()).toEqual(['Geodude', 'Pidgey', 'Zorua']);
        for (const count of counts.values()) expect(count).toBeGreaterThan(95);
    });

    it('counts a species once however many rows the table gives it', () => {
        const twice = [...TABLE, TABLE[1], TABLE[1]];
        for (const id of ids.slice(0, 40)) expect(worn('Rattata', id, twice)).toBe(worn('Rattata', id));
    });

    it('gives none when the table holds nobody else', () => {
        expect(worn('Rattata', ids[0], [])).toBeUndefined();
        expect(worn('Rattata', ids[0], [{ name: 'Rattata' }])).toBeUndefined();
    });

    it("runs on a stream apart from Illusion's and the omen's", () => {
        const three = TABLE.slice(0, 3);
        for (const [species, omen] of [['Zorua', false], ['Mew', true]] as const) {
            const parted = ids.filter(id =>
                worn(species, id, three) !== wildIllusionGuise(species, three, FLOOR_SEED, id, omen)?.species);
            expect(parted.length).toBeGreaterThan(200);
        }
    });
});
