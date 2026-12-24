import type { LogLine } from '../lib/log-line/log-line';

/**
 * A logged line, as the store keeps it: the i18n key and its params (doc 30
 * §1.7), never a finished sentence. Translation happens in the HUD at render
 * time — see `log-line.ts` for why.
 */
export interface TurnMessage extends LogLine {
    turn: number;
    /** How many repeated ticks a kept log's line stands for (`foldedMessages`); absent for one. */
    times?: number;
}
