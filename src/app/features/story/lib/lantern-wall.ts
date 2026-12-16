import {
    LANTERN_WORD_GROUPS,
    lanternWordDef,
    writableLanternWords,
    type LanternWall,
    type LanternWord,
    type LanternWordGroup,
    type StoryLantern,
} from '@singularity/pmd-contracts';
import type { LanternOwner, LanternText, LanternTownsfolkRow } from '../config/lantern-townsfolk.config';

/**
 * The lantern wall as the panel reads it (doc 92 §2.5, §7): pure, so the
 * dialog, the square's canvas and their specs share one answer.
 *
 * The wall always holds the town's own lanterns and the save's own one; the
 * server's sample of other players' lanterns is added when it answered, and
 * the count line with it. Without an answer the wall is the town's and
 * yours: no empty slots, no error.
 */

/** One lantern on the wall. */
export type LanternWallRow =
    | { readonly kind: 'own'; readonly text: LanternText }
    | { readonly kind: 'town'; readonly owner: LanternOwner; readonly text: LanternText }
    | { readonly kind: 'other'; readonly text: LanternText };

/** The i18n key of a word of the closed list (`story.lanterns.word.<id>`). */
export function lanternWordKey(word: LanternWord): string {
    return `story.lanterns.word.${word}`;
}

/** The i18n key of what a lantern says. */
export function lanternTextKey(text: LanternText): string {
    return text.kind === 'word' ? lanternWordKey(text.word) : `story.lanterns.town.${text.id}`;
}

/** The i18n key of a townsfolk lantern's owner, as the panel names them. */
export function lanternOwnerKey(owner: LanternOwner): string {
    return `story.lanterns.owner.${owner}`;
}

/** The i18n key of a picker heading. */
export function lanternGroupKey(group: LanternWordGroup): string {
    return `story.lanterns.group.${group}`;
}

/** The save's own lantern as a row, or null when it has none this build can read. */
function ownRow(own: StoryLantern | null): LanternWallRow | null {
    if (!own || lanternWordDef(own.word) === undefined) return null;
    return { kind: 'own', text: { kind: 'word', word: own.word as LanternWord } };
}

/**
 * What the wall shows, in the panel's order: yours first, then the town's,
 * then everyone else's from the server's sample.
 */
export function lanternWallRows(input: {
    own: StoryLantern | null;
    townsfolk: readonly LanternTownsfolkRow[];
    server: LanternWall | null;
}): LanternWallRow[] {
    const rows: LanternWallRow[] = [];
    const own = ownRow(input.own);
    if (own) rows.push(own);
    for (const row of input.townsfolk) rows.push({ kind: 'town', owner: row.owner, text: row.text });
    for (const entry of input.server?.lanterns ?? []) rows.push({ kind: 'other', text: { kind: 'word', word: entry.word } });
    return rows;
}

/**
 * Once a game day (doc 92 §2.4): may this save write today? The festival
 * offer counts as that day's write. `today` is `gameDayKey` on the game
 * clock (the server's, or the device's offline).
 */
export function canWriteLantern(own: StoryLantern | null, today: string): boolean {
    return own?.dayKey !== today;
}

/** One heading of the picker and its writable words, in §3's order. */
export interface LanternPickerGroup {
    readonly group: LanternWordGroup;
    readonly words: readonly LanternWord[];
}

/** The picker's six headings with their words; a retired word is dropped, an emptied heading too. */
export function lanternPickerGroups(): LanternPickerGroup[] {
    const writable = writableLanternWords();
    return LANTERN_WORD_GROUPS.map(group => ({
        group,
        words: writable.filter(def => def.group === group).map(def => def.id as LanternWord),
    })).filter(entry => entry.words.length > 0);
}

/** The heading `word` sits under, or null for a word this build does not list. */
export function lanternGroupOf(word: string): LanternWordGroup | null {
    return lanternWordDef(word)?.group ?? null;
}
