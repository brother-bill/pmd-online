import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import type { Cell } from '../../../shared/lib/home-layout/placement';

/** What the words need from the editor: where the cursor is and what stands there. */
export interface EditorCursorSource {
    cursor(): Cell;
    itemUnderCursor(): { readonly furnitureId: string } | undefined;
}

/** A translator: a key and its params to words (a missing key comes back as itself). */
export type EditorWordsTranslate = (key: string, params?: Record<string, string>) => string;

/**
 * The editor's cursor in words (#4474 part 3): "Cursor at column 3, row 2.
 * Under the cursor: Table." These were the Cursor pane's last two lines;
 * the pane is gone, and they are the room's description now, on the 3D
 * canvas's name and on the 2D room's (screen-reader only) description, so
 * every view says them the same way.
 *
 * Column and row count from 1. A Free cursor between grid lines says where
 * in tiles, to two places (a nudge is 0.0625, so every press still changes
 * the number), in the digits of `lang` (`<html lang>`, which follows the
 * active pack).
 */
export function editorCursorWords(source: EditorCursorSource, t: EditorWordsTranslate, lang?: string): string {
    const cursor = source.cursor();
    const format = new Intl.NumberFormat(lang || undefined, { maximumFractionDigits: 2 });
    const at = t('story.home.editor.cursor-at', { x: format.format(cursor.x + 1), y: format.format(cursor.y + 1) });
    const item = source.itemUnderCursor();
    const def = item ? getFurnitureDef(item.furnitureId) : undefined;
    const under = item
        ? t('story.home.editor.under-cursor', { item: def ? t(def.nameKey) : item.furnitureId })
        : t('story.home.editor.under-cursor-empty');
    return `${at}. ${under}.`;
}
