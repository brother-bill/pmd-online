import { bossPhasesOf, type BossDef } from '../../../../shared/config/dungeon-registry';
import { formeFormVariant } from '../../../../shared/lib/pokemon-data';

/**
 * A `phases` boss (owner R82, `BossDef.phases`): one guardian fought as a
 * row of formes. Pure, so every client of a party names the same forme by
 * the same id from the same replicated defeat, and the specs read it with
 * no scene.
 *
 * The id scheme is `spawnBosses`' own, `boss-<slot>`, for the first forme
 * (every boss floor, the goldens and the framing all read that id), and
 * `boss-<slot>-forme-<n>` for each later one. A fallen forme's id is in
 * the shared roster's defeated list for good, so the next forme can never
 * reuse it; the `boss-` prefix keeps every forme a replicated enemy
 * (`REPLICATED_ENEMY_ID_PREFIXES`).
 */

const FORME_ID = /^boss-(\d+)(?:-forme-(\d+))?$/;

/** The id the boss in `slot` is fought under as its `forme`-th forme (0 is the first). */
export function bossFormeId(slot: number, forme: number): string {
    return forme <= 0 ? `boss-${slot}` : `boss-${slot}-forme-${forme}`;
}

/** The slot and forme a boss id names, or null for an id that is not a boss's. */
export function bossFormeOf(id: string): { slot: number; forme: number } | null {
    const match = FORME_ID.exec(id);
    if (!match) return null;
    return { slot: Number(match[1]), forme: match[2] === undefined ? 0 : Number(match[2]) };
}

/** Is this the id of a forme after a `phases` boss's first (`boss-0-forme-1`)? */
export function isLaterBossFormeId(id: string): boolean {
    return (bossFormeOf(id)?.forme ?? 0) > 0;
}

/**
 * The formes a boss floor fights, or null when it fights its boss as
 * itself. Only a lone guardian fought as its own species has phases: a
 * swarm (`count`) or a story crew already names one body per slot.
 */
export function bossFloorPhases(boss: BossDef | undefined, crew: boolean): readonly string[] | null {
    const phases = bossPhasesOf(boss);
    if (!phases || crew || (boss?.count ?? 1) > 1) return null;
    return phases;
}

/**
 * How a forme is drawn while its own sprite is missing from the CDN: the
 * base sprite in this tint, with the forme's name written over it
 * (`EnemyEntity.dressAsForme`). Keyed by the dex forme name; a forme with no
 * row is drawn untinted.
 */
export const BOSS_FORME_TINTS: Readonly<Record<string, number>> = {
    // Deoxys (386): its three fighting formes, in the colors each is known by.
    'Deoxys-Defense': 0x8fe0c8,
    'Deoxys-Attack': 0xff8a7a,
    'Deoxys-Speed': 0xc8a8ff,
};

/** What the loader and the face are asked for to show a forme: its SpriteCollab form number, or null for a base forme. */
export function bossFormeForm(species: string): string | null {
    return formeFormVariant(species);
}

/**
 * Did the sprite the loader settled on show the forme? `variantId` is the
 * manager's current manifest key ('0002', '0002/0001' for its shiny); a
 * forme that fell back to the base art reads '0000…'.
 */
export function drawsForme(form: string | null, variantId: string | undefined): boolean {
    if (!form) return true;
    return !!variantId && (variantId === form || variantId.startsWith(`${form}/`) || variantId.startsWith(`${form}_`));
}
