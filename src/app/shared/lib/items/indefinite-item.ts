import { getItemDef } from '../../config/item-registry';
import { trapDisplayName } from '../../../features/dungeon/config/trap-table';
import { logLine, type LogLine } from '../../../features/dungeon/lib/turn-system/log-line';

/**
 * "You picked up an Apple!" — an item (or trap) named with its indefinite
 * article, as a NESTED log line (playtest 2026-10-17: the log said "a Apple"
 * and "a Oran Berry", because en.json wrote "a {{item}}" round every name).
 *
 * The article is part of the translated noun phrase, not of the sentence and
 * never of the code: en.json's `dungeon.log.article.an` is "an {{name}}",
 * and es/ja carry the bare "{{name}}", which is what their sentences already
 * said around `{{item}}`. A line that names "a" thing takes the phrase as its
 * param (`{ item: indefiniteItem(key) }`) and its en row drops the "a". It is
 * the same nested-param mechanism `statLabel` uses, so it resolves at render
 * time in whatever language is active (doc 30 §1.7).
 *
 * Which article is a fact about the ENGLISH name, which is the only name the
 * registries hold today. A pack that one day needs its own (Spanish un/una)
 * gets it by keying its own rows, not by changing this.
 */
export type IndefiniteArticle = 'a' | 'an' | 'some';

/** The literal keys, so the log-i18n scan sees each one in all three packs. */
const ARTICLE_KEY: Record<IndefiniteArticle, string> = {
    a: 'dungeon.log.article.a',
    an: 'dungeon.log.article.an',
    some: 'dungeon.log.article.some',
};

/**
 * The article an English name takes when its row does not declare one:
 * "an" before a vowel letter, and before an initialism whose first letter is
 * SAID with a vowel ("an HP Up", "an X-Ray"), "a" otherwise.
 *
 * Spelling is not sound, so this is a default, never the last word: a name
 * the letters get wrong ("a Unity Orb", "an Hour…") or a plural / mass noun
 * ("some Twigs") declares `article` on its row, and
 * `indefinite-item.spec.ts` fails on a registry name of a shape this rule
 * cannot be trusted with.
 */
export function derivedArticle(name: string): 'a' | 'an' {
    if (/^[aeiou]/i.test(name)) return 'an';
    if (/^[FHLMNRSX](?:[A-Z0-9]|-)/.test(name)) return 'an';
    return 'a';
}

/** Any display name with its article — the row's own, or the derived one. */
export function indefinite(name: string, article: IndefiniteArticle = derivedArticle(name)): LogLine {
    return logLine(ARTICLE_KEY[article], { name });
}

/** A registry item by id: "an Apple", "a Reviver Seed", "some Twigs". */
export function indefiniteItem(itemKey: string): LogLine {
    const def = getItemDef(itemKey);
    return indefinite(def?.name ?? itemKey, def?.article);
}

/** A trap or floor tile by type: "an Explosion Trap", "a Wonder Tile". */
export function indefiniteTrap(trapType: string): LogLine {
    return indefinite(trapDisplayName(trapType));
}
