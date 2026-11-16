import type { LogLine, LogTone, Translate } from '../../../../shared/lib/dungeon/turn-system/log-line';
import { segmentLine, toneOf, type LogSegment } from '../../../../shared/lib/dungeon/turn-system/log-tone';
import { translateLine } from '../../../../shared/lib/dungeon/turn-system/log-line';

/**
 * One dungeon log line as the chat widget draws it (doc 69 §5.2, ticket
 * H8): the whole sentence (the row's accessible name), its tone (the row's
 * `data-tone`, which picks its colour and glyph) and its segments (names
 * bold and coloured by side, numbers and terms bold).
 */
export interface DungeonLogView {
    readonly text: string;
    readonly tone: LogTone;
    readonly segments: readonly LogSegment[];
}

export function dungeonLogView(line: LogLine, translate: Translate): DungeonLogView {
    return { text: translateLine(line, translate), tone: toneOf(line), segments: segmentLine(line, translate) };
}

/**
 * The glyph at the head of a line, by tone (doc 69 §5.2): an 8-unit pixel
 * path drawn in the line's colour, `aria-hidden` (the sentence already says
 * what happened). Each tone has its own SHAPE, so the glyph still tells the
 * tones apart without colour (SC 1.4.1): a burst for a hit, a bang for a
 * hurt or a danger, a cross for a heal, an up-arrow for a level-up, a
 * diamond for a reward, a ring for a status, a dot for the rest.
 */
export const LOG_TONE_GLYPHS: Readonly<Record<LogTone, string>> = {
    hit: 'M3 0h2v2h2v2H5v2H3V4H1V2h2zM0 0h1v1H0zM7 0h1v1H7zM0 7h1v1H0zM7 7h1v1H7z',
    hurt: 'M3 0h2v5H3zM3 6h2v2H3z',
    danger: 'M3 0h2v5H3zM3 6h2v2H3zM0 7h1v1H0zM7 7h1v1H7z',
    heal: 'M3 0h2v3h3v2H5v3H3V5H0V3h3z',
    levelUp: 'M3 0h2v1h1v1h1v1h1v2H5v3H3V5H0V3h1V2h1V1h1z',
    reward: 'M3 0h2v1h1v1h1v1h1v2H7v1H6v1H5v1H3V7H2V6H1V5H0V3h1V2h1V1h1z',
    status: 'M2 0h4v1h1v1h1v4H7v1H6v1H2V7H1V6H0V2h1V1h1zM3 2v1H2v2h1v1h2V5h1V3H5V2z',
    info: 'M3 3h2v2H3z',
};
