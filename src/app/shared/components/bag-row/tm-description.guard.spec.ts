import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP_ROOT } from '../../../../testing/ui-font-metrics';

/**
 * Wherever a TM's description shows, so does what its move does (owner
 * 2026-12-29; in-game reports 8064 and 8105: "Teaches Dig to a team member"
 * never said what Dig is). The words are the shared move box's
 * (`app-move-box`), which three things draw: the box itself, the item box
 * (`app-item-box`) and the item shelf's pane (`app-pmd-item-shelf`, for a
 * detail that names its `itemId`). So a screen that calls `describeItem`
 * mounts one of them.
 */

/** File (under src/app) → why it describes items without a move. */
const EXEMPT: Readonly<Record<string, string>> = {
    'shared/config/item-registry.ts': 'the sentence itself',
    'features/wiki/wiki.content.ts': 'the wiki’s item tables: a page of rows, and every move has a page of its own',
    'features/dev-tools/ui/debug-menu/debug-asset-map.component.ts': 'the asset map, a developer tool',
};

const APP = join(APP_ROOT, 'src/app');
const describers = (readdirSync(APP, { recursive: true }) as string[])
    .map(file => file.replaceAll('\\', '/'))
    .filter(file => file.endsWith('.ts') && !file.endsWith('.spec.ts'))
    .map(file => ({ file, source: readFileSync(join(APP, file), 'utf8') }))
    .filter(({ source }) => /\bdescribeItem\(/.test(source) || /= describeItem;/.test(source));

const showsTheMove = (source: string): boolean =>
    /<app-item-box\b|<app-move-box\b/.test(source) ||
    (source.includes('<app-pmd-item-shelf') && /\bitemId: [^;]+,\n\s*(?:\w+:[^\n]*\n\s*)*\};/.test(source));

describe('a TM’s description says what its move does, on every screen', () => {
    it('finds the screens', () => {
        expect(describers.length).toBeGreaterThan(12);
    });

    it.each(describers.map(({ file, source }) => [file, source] as const))('%s', (file, source) => {
        expect(showsTheMove(source)).toBe(!(file in EXEMPT));
    });
});
