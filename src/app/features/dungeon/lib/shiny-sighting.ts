import { isKecleonShopEnemy } from '../../../shared/config/shops/kecleon-shop.config';
import { bossFormeId, bossFormeOf } from './boss/boss-phases';

/**
 * WHEN A SHINY FOE IS FIRST SEEN ON A FLOOR (owner 2026-12-06, Discord
 * #chat: "shinies are hard to spot on the floor"; bosses too since
 * 2026-12-19, Discord: "Add shiny message for boss battles as well").
 *
 * The recruit rate stays as it is; the fix is noticing. The first time the
 * leader can SEE a shiny foe on a floor, the scene plays one cue: a sparkle
 * off its sprite, a sound and a log line ("A shiny X appeared!"). Once per
 * Pokémon per floor, so walking in and out of its room does not repeat it.
 *
 * A shiny boss gets the same cue, every boss the same way: a story boss
 * that rolled the coat, and the Pit trial's or the weekly raid's, which is
 * shiny every time (a sparkle on the prize the gate promised). The scene
 * hands a boss in only once its intro is over, so the cue lands as the
 * fight opens, never under the cutscene. A `phases` boss's later formes
 * are the same Pokémon (`sightKey`), so a forme change does not announce
 * it again; each wave of a crew is a Pokémon of its own and does.
 *
 * BEFORE THAT, A WILD ONE IS HEARD (owner 2026-12-25, Discord: "when a shiny
 * spawns on a floor the shiny noise notification should go off"). As soon as
 * a wild shiny is on the floor, at its start or as a later spawn, the same
 * sound plays with a line that says only that one is here: no name, no
 * sparkle, no mark on the map. One already in view when it would be heard
 * gets its first sight instead. A boss and Kecleon are never heard this way.
 *
 * "Can see" is not a new rule. It is Z-targeting's (`canTarget`,
 * `visibility/target-sight.ts`): the darkness mask, then adjacency, the room
 * you stand in, and line of sight down a corridor. The scene hands this
 * tracker the foes that rule returns, so "the game said it appeared" and
 * "you could have targeted it" can never disagree.
 *
 * Pure on purpose: no Phaser, no clock, no renderer. The 2D floor draws the
 * sparkle today, and a view drawn some other way (there is no 3D dungeon
 * view yet) asks this same tracker rather than re-deciding first sight.
 *
 * Multiplayer: local presentation, like the darkness mask (authority bucket
 * 0). Each client cues off its own leader's sight and nothing goes on the
 * wire; the shiny flag it reads is already the host's (a boss's coat is the
 * shared run seed's, `boss-variant.ts`).
 */

/** What the tracker reads off a foe: a live enemy or a snapshot both fit. */
export interface ShinySightCandidate {
    readonly id: string;
    readonly isShiny?: boolean;
    readonly isAlly: boolean;
    /** A calm shopkeeper (the purple Kecleon wears a shiny coat by design). */
    readonly isPassive?: boolean;
    readonly isBoss?: boolean;
    readonly stats: { readonly hp: number };
}

/** A shiny this cue is about: alive, hostile (a wild one or a boss), not a shopkeeper. */
export function isAnnouncedShiny(foe: ShinySightCandidate): boolean {
    return foe.isShiny === true && !foe.isAlly && foe.isPassive !== true && foe.stats.hp > 0;
}

/** A shiny the floor lets you hear before you see it: a wild one, never a boss or a Kecleon, calm or robbed. */
export function isHeardShiny(foe: ShinySightCandidate): boolean {
    return isAnnouncedShiny(foe) && foe.isBoss !== true && !isKecleonShopEnemy(foe.id);
}

/**
 * Who a foe IS for the once-per-floor rule: its id, except that a `phases`
 * boss's later forme (`boss-0-forme-1`) is the guardian it changed from
 * (`boss-0`), so the change does not announce the same Pokémon twice.
 */
export function sightKey(id: string): string {
    const forme = bossFormeOf(id);
    return forme && forme.forme > 0 ? bossFormeId(forme.slot, 0) : id;
}

export class ShinySightings {
    private readonly seen = new Set<string>();
    private readonly heard = new Set<string>();

    /** A new floor: nothing on it has been seen or heard yet. */
    reset(): void {
        this.seen.clear();
        this.heard.clear();
    }

    /**
     * The wild shinies on the floor this has not returned before, in view or
     * not, in the order given. Each is marked heard.
     */
    hear<T extends ShinySightCandidate>(foes: readonly T[]): T[] {
        const fresh = foes.filter(foe => isHeardShiny(foe) && !this.heard.has(foe.id));
        for (const foe of fresh) this.heard.add(foe.id);
        return fresh;
    }

    /**
     * Is there a shiny foe on the floor nobody has seen yet? The scene's
     * per-frame fast path: on the floors with no shiny at all (nearly every
     * one) it is the only work done, and the sight rule is never asked.
     */
    anyUnseen(foes: readonly ShinySightCandidate[]): boolean {
        return foes.some(foe => isAnnouncedShiny(foe) && !this.seen.has(sightKey(foe.id)));
    }

    /**
     * Of the foes the leader can see right now, the shinies seen for the
     * first time on this floor, in the order given. Each is marked seen, so
     * the next call does not return it again.
     */
    sight<T extends ShinySightCandidate>(visible: readonly T[]): T[] {
        const firsts: T[] = [];
        for (const foe of visible) {
            const key = sightKey(foe.id);
            if (!isAnnouncedShiny(foe) || this.seen.has(key)) continue;
            this.seen.add(key);
            firsts.push(foe);
        }
        return firsts;
    }

    /** Has this foe already had its cue on this floor? */
    hasSeen(id: string): boolean {
        return this.seen.has(sightKey(id));
    }
}
