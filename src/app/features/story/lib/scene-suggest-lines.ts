/**
 * The lines of one seen scene a player can suggest a better wording for
 * (#6273): the game half of the wiki's Story script "Suggest edit"
 * (`scripts/site-pages/pages/story-script/suggest-edit.ts`).
 *
 * A scene's ledger script (`scene-ledger.ts`) flattened into rows, in script
 * order: every line, every choice's prompt, then each option's label
 * followed by the replies it gets, and BOTH sides of every branch, the
 * `then` side first (decided: a seen scene lists all its lines, as the wiki
 * does, not only the side this save heard). A key that comes up twice in
 * one scene (the same reply under two options, a line on both sides of a
 * branch) is listed once, where it first appears.
 *
 * Pure: no Angular.
 */
import type { LedgerEntry, LedgerSpeaker } from './scene-ledger';

/** What a row is in its scene: a line, a choice's prompt, or an answer the player can pick. */
export type SuggestLineKind = 'line' | 'prompt' | 'option';

/** One line a player can suggest on. */
export interface SuggestLine {
    /** The line's translation key: what a suggestion names. */
    key: string;
    kind: SuggestLineKind;
    /** Who says it; null for an option, which is the player's own answer. */
    who: LedgerSpeaker | null;
    /** Thought, not said (`LedgerLine.thought`); false for a prompt or an option. */
    thought: boolean;
}

/** `entries` as the rows a player can suggest on, in script order, each key once. */
export function sceneSuggestLines(entries: readonly LedgerEntry[]): SuggestLine[] {
    const rows: SuggestLine[] = [];
    const seen = new Set<string>();
    const add = (row: SuggestLine) => {
        if (seen.has(row.key)) return;
        seen.add(row.key);
        rows.push(row);
    };
    const walk = (list: readonly LedgerEntry[]): void => {
        for (const entry of list) {
            switch (entry.kind) {
                case 'line':
                    add({ key: entry.key, kind: 'line', who: entry.who, thought: entry.thought === true });
                    break;
                case 'choice':
                    add({ key: entry.promptKey, kind: 'prompt', who: entry.who, thought: false });
                    for (const option of entry.options) {
                        add({ key: option.labelKey, kind: 'option', who: null, thought: false });
                        walk(option.replies);
                    }
                    break;
                case 'branch':
                    walk(entry.then);
                    walk(entry.otherwise ?? []);
                    break;
            }
        }
    };
    walk(entries);
    return rows;
}
