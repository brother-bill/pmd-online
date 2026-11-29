import type { StoryLine } from '../../../story/ui/dialog/story-text-dialog/story-text-dialog.component';

/**
 * Line cues: something a scene does as one of its lines shows. Its own
 * module, with no scene imports, so any scene file can cue its lines
 * (`painting-cast.ts` re-exports it for the painting scenes).
 */

/** Cues by line index within a block (`cueLines`). */
export type LineCues = Readonly<Partial<Record<number, () => void>>>;

/**
 * The same lines with a cue run as each listed one shows (`StoryLine.onShow`,
 * by index): a glyph, a turn, a walk set going, the map coming up. A cue
 * never holds the box.
 */
export function cueLines(lines: readonly StoryLine[], cues: LineCues): StoryLine[] {
    return lines.map((line, i) => {
        const cue = cues[i];
        if (!cue) return line;
        const before = line.onShow;
        return {
            ...line,
            onShow: () => {
                before?.();
                cue();
            },
        };
    });
}
