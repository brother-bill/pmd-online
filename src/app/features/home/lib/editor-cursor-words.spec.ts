import { editorCursorWords } from './editor-cursor-words';

describe('editorCursorWords (#4474 part 3: the Cursor pane\'s lines, now the room\'s description)', () => {
    const t = (key: string, params?: Record<string, string>) => (params ? `${key} ${JSON.stringify(params)}` : key);

    it('says the cursor from 1 and what stands there, by its name key', () => {
        const words = editorCursorWords({ cursor: () => ({ x: 2, y: 0 }), itemUnderCursor: () => ({ furnitureId: 'table' }) }, t, 'en');
        expect(words).toBe(
            'story.home.editor.cursor-at {"x":"3","y":"1"}. story.home.editor.under-cursor {"item":"story.home.furniture.table"}.',
        );
    });

    it('says bare floor with nothing there, and a Free cursor to two places in the language\'s digits', () => {
        const words = editorCursorWords({ cursor: () => ({ x: 1.0625, y: 2.5 }), itemUnderCursor: () => undefined }, t, 'en');
        expect(words).toBe('story.home.editor.cursor-at {"x":"2.06","y":"3.5"}. story.home.editor.under-cursor-empty.');
    });

    it('names an unknown piece by its id rather than nothing', () => {
        const words = editorCursorWords({ cursor: () => ({ x: 0, y: 0 }), itemUnderCursor: () => ({ furnitureId: 'nope' }) }, t);
        expect(words).toContain('"item":"nope"');
    });
});
