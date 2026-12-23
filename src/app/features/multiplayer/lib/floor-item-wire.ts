import {
    TREASURE_BOX,
    registryItemId,
    treasureBoxFoe,
    treasureBoxIdFrom,
} from '../../../shared/config/treasure-box.config';
import { pmdGenerations } from '../../../shared/lib/pokemon-data/pmd-generations';
import type { FloorIntent } from './protocol';

/**
 * A Treasure Box between two players' floors (doc 88 §8 EX-4d).
 *
 * On this device a box remembers the foe that left it in its own item id
 * (`treasure_box_pikachu`). That id never goes on the wire: a build from
 * before it does not know the item, and `parse.ts` refuses a message with an
 * item it does not know, a whole floor snapshot included. So a message says
 * the plain `treasure_box`, and the drop, its event and the floor ledger's
 * entry carry the species beside it, as `boxFoe`. An older build ignores the
 * field and has the box it always had.
 *
 * Every other message about a box (a claim, a throw, a cue) needs only the
 * plain id: whoever picks the box up reads the foe off their own floor.
 */

/** An intent as it may be sent: any item id in it is one every build knows. */
export function wireIntent<T extends FloorIntent>(intent: T): T {
    if (!('itemKey' in intent) || intent.itemKey === undefined) return intent;
    const boxFoe = treasureBoxFoe(intent.itemKey);
    if (boxFoe === null) return intent;
    return {
        ...intent,
        itemKey: registryItemId(intent.itemKey),
        ...(intent.kind === 'dropItem' ? { boxFoe } : {}),
    };
}

/** The item id this device keeps for one the floor names, its `boxFoe` put back. */
export function localItemKey(itemKey: string, boxFoe: string | undefined): string {
    return boxFoe !== undefined && itemKey === TREASURE_BOX.id ? treasureBoxIdFrom(boxFoe) : itemKey;
}

/**
 * A received `boxFoe`: the dex id of a species this build has, else absent.
 * Never a refusal: a newer build's species must not cost us the message it
 * rides in, and without it the box is a plain one.
 */
export function parseBoxFoe(value: unknown): { boxFoe?: string } {
    if (typeof value !== 'string' || value.length > 32) return {};
    return pmdGenerations.get(9).species.get(value)?.id === value ? { boxFoe: value } : {};
}
