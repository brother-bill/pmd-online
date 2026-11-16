import type { StatusType } from '../../../features/dungeon/lib/turn-system/entity-types';
import type { Translate } from '../../../features/dungeon/lib/turn-system/log-line';
import { STATUS_META } from '../../../features/dungeon/lib/turn-system/status-engine';

/**
 * A dungeon status condition's NAME in the player's language — the word on a
 * HUD chip ("Burn", "Quemadura", "やけど").
 *
 * `STATUS_META[type].label` is the same word in English only, and it stays:
 * the party-status dialog, the wiki and the combat log's params still read it,
 * because registry names are English params by design for now (CLAUDE.md,
 * "Content rules"). This family is for a caller that wants the translated
 * chip, which is why nothing is switched over to it here.
 *
 * The en row is `label` word for word; `status-name.spec.ts` holds that, and
 * holds every type to a row in all three packs.
 */

/** Every status this family names: all of `STATUS_META`, so a new one joins it. */
export const STATUS_NAME_TYPES: readonly StatusType[] = Object.keys(STATUS_META) as StatusType[];

/** The pack key of a status's name. */
export function statusNameKey(type: StatusType): string {
    return `dungeon.status.name.${type}`;
}

/** A status's name, resolved through `translate` (`TranslationService.instant`). */
export function statusName(translate: Translate, type: StatusType): string {
    return translate(statusNameKey(type));
}
