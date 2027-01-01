import { afterAll } from 'vitest';
import { CAMP_3D_LIGHTS } from '../app/features/home/config/camp-3d-lights.config';
import { CAMP_3D_PIECE_FLAMES } from '../app/features/home/config/camp-3d-vfx.config';
import { FURNITURE_3D_FIT_ROWS } from '../app/features/home/config/furniture-3d-fit.config';
import { FURNITURE_3D_HEIGHTS } from '../app/features/home/config/furniture-3d-heights.config';
import { FURNITURE_MODEL_BOUNDS } from '../app/features/home/config/furniture-model-bounds.generated';
import { FLAT_FURNITURE_3D } from '../app/shared/config/flat-furniture-3d.config';
import { FURNITURE_REGISTRY } from '../app/shared/config/furniture-registry';
import { MODEL_REGISTRY } from '../app/shared/config/model-registry';
import { ObjectFrameType } from '../app/shared/types/dungeon-object-types';
import SHAPES from './fixtures/furniture-shapes.json';

/**
 * Pieces for the specs of the placement rules and of the two views that draw
 * a room. Those rules take every shape a row may declare, and the pieces the
 * game still stands are few: none is a 2x2 rug, a bookcase two cells wide or
 * a statue with empty rows under its feet. These rows are, with their models'
 * sizes. The old furniture had them, and here they are test data only.
 *
 * Call it at the top of a spec, outside any `describe`: a table a test is
 * built from reads the registry as the file is collected. They leave again
 * after the file, for the next one in this worker.
 */
export function useFurnitureShapes(): void {
    const tables: readonly (readonly [Record<string, unknown>, Record<string, object>])[] = [
        [FURNITURE_REGISTRY, Object.fromEntries(Object.entries(SHAPES.rows).map(([id, row]) => [
            id, { id, name: id, nameKey: `story.home.furniture.${id}`, frameType: ObjectFrameType.Single, ...row },
        ]))],
        [MODEL_REGISTRY as Record<string, unknown>, SHAPES.models],
        [FLAT_FURNITURE_3D as Record<string, unknown>, SHAPES.flat],
        [FURNITURE_3D_FIT_ROWS as Record<string, unknown>, SHAPES.fit],
        [FURNITURE_MODEL_BOUNDS as Record<string, unknown>, SHAPES.bounds],
        [FURNITURE_3D_HEIGHTS.flatModelCells as Record<string, unknown>, SHAPES.caps as unknown as Record<string, object>],
        [CAMP_3D_PIECE_FLAMES.rows as Record<string, unknown>, SHAPES.flames],
    ];
    const added = tables.map(([table, rows]) => Object.keys(rows).filter(id => !Object.hasOwn(table, id)));
    for (const [table, rows] of tables) Object.assign(table, rows);
    const fires = CAMP_3D_LIGHTS.campFirePieces as string[];
    const shipped = fires.length;
    fires.push(...Object.entries(SHAPES.flames).filter(([, row]) => row.kind === 'campfire').map(([id]) => id));
    afterAll(() => {
        fires.length = shipped;
        tables.forEach(([table], i) => { for (const id of added[i]) delete table[id]; });
    });
}
