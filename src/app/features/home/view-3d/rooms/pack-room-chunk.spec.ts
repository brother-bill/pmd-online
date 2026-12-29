import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { appSourceFiles } from '../../../../../testing/app-sources';

/**
 * The furnished rooms cost a player nothing: the stage is three.js and only
 * ever a dynamic import made by the dialog, and the dialog only ever one made
 * by its opener. And a build's `packsUrl` alone says where the bought files are.
 */
const APP = join(process.cwd(), 'src/app');

function importers(module: string): { file: string; dynamic: boolean }[] {
    return appSourceFiles(APP, { extensions: ['.ts'] })
        .filter(path => !path.endsWith('.spec.ts'))
        .flatMap(path => {
            const source = readFileSync(path, 'utf-8');
            const found: { file: string; dynamic: boolean }[] = [];
            for (const match of source.matchAll(/(import\s+type[^;]*?from\s+|import\(\s*|from\s+)['"]([^'"]+)['"]/g)) {
                if (!match[2].endsWith(`/${module}`) || match[1].startsWith('import type')) continue;
                found.push({ file: path.split('/').at(-1)!, dynamic: match[1].startsWith('import(') });
            }
            return found;
        });
}

describe('the furnished rooms chunk', () => {
    it('loads the stage and the dialogs only on demand', () => {
        expect(importers('pack-room-stage')).toEqual([{ file: 'room-view.component.ts', dynamic: true }]);
        expect(importers('pack-room-editor')).toEqual([{ file: 'pack-room-stage.ts', dynamic: false }]);
        expect(importers('pack-room-pieces').map(({ file }) => file).sort()).toEqual(['camp-yard.ts', 'pack-room-set.ts', 'pack-room-stage.ts', 'piece-preview-stage.ts']);
        // One piece by itself, once the quick shop's preview panel is open.
        expect(importers('piece-preview-stage')).toEqual([{ file: 'piece-preview.component.ts', dynamic: true }]);
        expect(importers('pack-room-set').map(({ file }) => file).sort()).toEqual(['camp-yard.ts', 'pack-room-editor.ts', 'pack-room-footprint.ts', 'pack-room-stage.ts']);
        // The yard's own chunk, and only once something stands there.
        expect(importers('camp-yard')).toEqual([{ file: 'yard-pieces.service.ts', dynamic: true }]);
        expect(importers('wares-shop-dialog.component')).toEqual([{ file: 'open-pack-room.ts', dynamic: true }, { file: 'provide-wares-shop.ts', dynamic: true }]);
        expect(importers('pack-room-dialog.component')).toEqual([{ file: 'open-pack-room.ts', dynamic: true }, { file: 'plot.scene.ts', dynamic: true }]);
    });

    it('reads the files from where the build says the packs are', () => {
        const source = readFileSync(join(APP, 'features/home/view-3d/rooms/pack-yard.ts'), 'utf-8');
        expect(source).toContain("PACK_PIECE_URL = `${PACKS_URL}pack/piece/`");
    });
});
