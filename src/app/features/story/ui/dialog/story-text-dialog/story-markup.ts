/**
 * The story box's inline markup (#5072 R32, doc 13 §14): the one parser for
 * what a `story.*` line may carry besides its words.
 *
 * - `[item]…[/item]`: a special item the line hands over or names, drawn in
 *   the item gold (`.item-text`).
 * - `[key]…[/key]`: a key term of the plot where the story first names it
 *   (the Refrain, the Old Well, the Lampkeepers' Guild), drawn in
 *   `--pmd-key-term` AND underlined, so the mark never rests on color alone.
 * - `[buyer]…[/buyer]`: the buyer, every time a plot line names it (owner
 *   2026-11-29: "Bolding/coloring out the Buyer … might help us remember
 *   the mishaps"). One color of its own, `--pmd-buyer`, AND a double
 *   underline, so it reads apart from a key term without color as well.
 * - a line break: a real newline in the pack (`\n` in the JSON), which the
 *   box keeps with `white-space: pre-line`. Not a tag, so this file only
 *   passes it through.
 *
 * Tags do not nest. The runtime is forgiving where the validators are not:
 * an unclosed tag marks the rest of the line, and a stray or nested tag is
 * dropped, so a broken string never shows a bracket to a player. What fails
 * is the build: `storyMarkupProblems` is what `validate-story-keys.ts` and
 * `src/app/i18n-keys.spec.ts` run on every pack, and `storyMarkupCounts` is
 * how they hold en, es and ja to the same marks.
 *
 * Pure and import-free: the component, the dev Script reader, the Team Log,
 * the e2e helpers and a node script (`--experimental-strip-types`) all read
 * this file, so it may use nothing a type stripper cannot erase.
 */

/** The tag names the box understands, in the order the counts report them. */
export const STORY_MARKS = ['item', 'key', 'buyer'] as const;

export type StoryMark = (typeof STORY_MARKS)[number];

/** One run of a line: its words, and the mark they are drawn with (none for plain text). */
export interface StorySegment {
    readonly text: string;
    readonly mark: StoryMark | null;
}

/** An opening or closing tag of a known mark. Anything else in brackets is text. */
const TAG = /\[(\/?)(item|key|buyer)\]/g;

/**
 * The line as runs of plain and marked text, the tags taken out. Never
 * empty: a line with no text is one empty plain run, so the box always has
 * something to render.
 */
export function parseStoryMarkup(text: string): StorySegment[] {
    const segments: StorySegment[] = [];
    let open: StoryMark | null = null;
    let last = 0;
    const push = (words: string) => {
        if (words) segments.push({ text: words, mark: open });
    };
    for (const match of text.matchAll(TAG)) {
        push(text.slice(last, match.index));
        last = match.index + match[0].length;
        const mark = match[2] as StoryMark;
        if (match[1] === '/') {
            if (open === mark) open = null;
        } else if (open === null) {
            open = mark;
        }
    }
    push(text.slice(last));
    return segments.length ? segments : [{ text: '', mark: null }];
}

/** The line as a player reads it: every tag taken out, everything else (newlines too) kept. */
export function plainStoryText(text: string): string {
    return parseStoryMarkup(text)
        .map(segment => segment.text)
        .join('');
}

/**
 * What is wrong with a line's tags, one sentence each; empty when nothing
 * is. A closing tag with nothing open (or the wrong one open), a tag opened
 * inside another, a tag left open at the end, and a mark with no words
 * between its tags.
 */
export function storyMarkupProblems(text: string): string[] {
    const problems: string[] = [];
    let open: { mark: StoryMark; end: number } | null = null;
    for (const match of text.matchAll(TAG)) {
        const mark = match[2] as StoryMark;
        if (match[1] === '/') {
            if (open?.mark !== mark) {
                problems.push(`[/${mark}] closes ${open ? `[${open.mark}]` : 'nothing'}`);
                continue;
            }
            if (text.slice(open.end, match.index).trim() === '') problems.push(`[${mark}] marks no words`);
            open = null;
        } else if (open) {
            problems.push(`[${mark}] opens inside [${open.mark}]`);
        } else {
            open = { mark, end: match.index + match[0].length };
        }
    }
    if (open) problems.push(`[${open.mark}] is never closed`);
    return problems;
}

/** How many times each mark is opened in a line (`{ item: 0, key: 2, buyer: 1 }`). */
export function storyMarkupCounts(text: string): Record<StoryMark, number> {
    const counts = Object.fromEntries(STORY_MARKS.map(mark => [mark, 0])) as Record<StoryMark, number>;
    for (const match of text.matchAll(TAG)) {
        if (match[1] !== '/') counts[match[2] as StoryMark]++;
    }
    return counts;
}
