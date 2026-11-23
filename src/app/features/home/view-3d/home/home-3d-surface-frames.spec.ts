import { describe, expect, it } from 'vitest';
import { DmaNeighbor, DungeonTileSelector } from '../../../dungeon/lib/dungeon-renderer/dungeon-tile-selector';
import { SURFACE_MASKS, parseTilesetFrame, surfaceFrameIndices, surveySurfaceFrames } from './home-3d-surface-frames';

/** The 3D room surface frame survey (#4727, T1): the table's answer, then an atlas read. */

describe('home 3D surface frames', () => {
    it('takes its indices from the 47-rule table: 7 is the solid middle, 13 and 1 the straight edges', () => {
        expect(surfaceFrameIndices()).toEqual({ solidMiddle: 7, openSouth: 13, openNorth: 1 });
    });

    it('pins index 0 as the top-left corner, not the middle', () => {
        const selector = new DungeonTileSelector();
        // East, south and south-east the same terrain: a mass's top-left corner.
        expect(selector.getTileIndexFromMask(DmaNeighbor.EAST | DmaNeighbor.SOUTH | DmaNeighbor.SOUTH_EAST)).toBe(0);
        expect(selector.getTileIndexFromMask(SURFACE_MASKS.solidMiddle)).not.toBe(0);
    });

    it('reads base and animation frame names the way DungeonTileset does', () => {
        expect(parseTilesetFrame('tileset_0_wall_7')).toEqual({ kind: 'base', variant: '0', section: 'wall', index: 7 });
        expect(parseTilesetFrame('tileset_2_frame1_3.12_floor_13')).toEqual({
            kind: 'anim',
            variant: '2',
            animation: 1,
            seq: 3,
            ticks: 12,
            section: 'floor',
            index: 13,
        });
        expect(parseTilesetFrame('tileset_0_secondary_47')).toMatchObject({ section: 'secondary', index: 47 });
        expect(parseTilesetFrame('preview')).toBeNull();
        expect(parseTilesetFrame('tileset_0_roof_7')).toBeNull();
    });

    it('lists the middle and edge variants per section, and which of them animate', () => {
        const survey = surveySurfaceFrames([
            'tileset_0_wall_7',
            'tileset_10_wall_7',
            'tileset_2_wall_7',
            'tileset_0_wall_13',
            'tileset_0_wall_1',
            'tileset_1_wall_1',
            'tileset_0_wall_0',
            'tileset_0_floor_7',
            'tileset_0_frame0_0.9_floor_7',
            'tileset_0_frame0_1.9_floor_7',
            'tileset_0_frame0_0.9_wall_0',
            'tileset_0_secondary_7',
            'not_a_tile',
        ]);
        expect(survey.wall.solidMiddle).toEqual({
            index: 7,
            variants: ['0', '2', '10'],
            animatedVariants: [],
            frames: ['tileset_0_wall_7', 'tileset_2_wall_7', 'tileset_10_wall_7'],
        });
        expect(survey.wall.edges.openSouth.variants).toEqual(['0']);
        expect(survey.wall.edges.openNorth.variants).toEqual(['0', '1']);
        // Index 0 animating is not one of the three roles.
        expect(survey.wall.animatedIndices).toEqual([]);
        expect(survey.floor.solidMiddle.animatedVariants).toEqual(['0']);
        expect(survey.floor.animatedIndices).toEqual([7]);
        expect(survey.floor.edges.openSouth.variants).toEqual([]);
    });
});
