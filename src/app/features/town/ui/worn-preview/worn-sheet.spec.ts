import { ACCESSORIES } from '../../../../shared/config/accessories.config';
import { resolveAccessoryPose } from '../../../../shared/lib/sprites/accessory-pose';
import { PMD_DIRECTIONS } from '../../../../shared/lib/grid/grid-util';
import { FACING_LAYOUTS, wornBox, wornPieces } from './worn-sheet';

/** A wardrobe piece on your Pokémon in all eight facings (owner, 2026-12-21). */
describe('the worn preview', () => {
    /** Every facing's dots, two frames, the second one up two pixels. */
    const offsets = PMD_DIRECTIONS.map((_, direction) => ({
        direction,
        frames: [0, 2].map(up => ({ black: [{ x: 16, y: 14 - up }], green: [{ x: 16, y: 20 - up }] })),
    }));
    const body = { x: 6, y: 6, w: 20, h: 26 };

    it.each(['compass', 'rows'] as const)('lays out each of the eight facings once (%s)', layout => {
        const facings = FACING_LAYOUTS[layout].flat().filter(facing => facing !== null);
        expect([...facings].sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    });

    it('puts each facing on the side it looks to', () => {
        const [top, middle, bottom] = FACING_LAYOUTS.compass.map(row => row.map(f => (f === null ? null : PMD_DIRECTIONS[f])));
        expect(top).toEqual(['up-left', 'up', 'up-right']);
        expect(middle).toEqual(['left', null, 'right']);
        expect(bottom).toEqual(['down-left', 'down', 'down-right']);
    });

    it.each(ACCESSORIES.map(def => [def.id, def] as const))('places %s where the game does, inside one box', (_id, def) => {
        const pieces = wornPieces(def, 2, offsets, undefined);
        const box = wornBox(body, pieces);
        pieces.forEach((frames, directionIndex) =>
            frames.forEach((piece, index) => {
                const pose = resolveAccessoryPose(
                    def, { animation: 'Idle', direction: PMD_DIRECTIONS[directionIndex], directionIndex, index }, offsets,
                );
                expect(piece && { x: piece.x, y: piece.y, behind: piece.behind }).toEqual(
                    pose && { x: pose.x, y: pose.y, behind: pose.layer === 'behind' },
                );
                if (!piece) return;
                expect(piece.x).toBeGreaterThanOrEqual(box.x);
                expect(piece.y).toBeGreaterThanOrEqual(box.y);
                expect(piece.x).toBeLessThanOrEqual(box.x + box.w);
                expect(piece.y).toBeLessThanOrEqual(box.y + box.h);
            }),
        );
        expect(box.x).toBeLessThanOrEqual(body.x);
        expect(box.y + box.h).toBeGreaterThanOrEqual(body.y + body.h);
    });
});
