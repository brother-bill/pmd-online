/**
 * WHEN A WILD SHINY IS FIRST SEEN ON A FLOOR (owner 2026-12-06, Discord
 * #chat: "shinies are hard to spot on the floor").
 *
 * The recruit rate stays as it is; the fix is noticing. The first time the
 * leader can SEE a wild shiny on a floor, the scene plays one cue: a sparkle
 * off its sprite, a sound and a log line ("A shiny X appeared!"). Once per
 * Pokémon per floor, so walking in and out of its room does not repeat it.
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
 * wire; the shiny flag it reads is already the host's.
 */

/** What the tracker reads off a foe: a live enemy or a snapshot both fit. */
export interface ShinySightCandidate {
    readonly id: string;
    readonly isShiny?: boolean;
    readonly isAlly: boolean;
    /** A boss floor's own: a pit or raid boss is shiny every time, so it is not news. */
    readonly isBoss?: boolean;
    /** A calm shopkeeper (the purple Kecleon wears a shiny coat by design). */
    readonly isPassive?: boolean;
    readonly stats: { readonly hp: number };
}

/** A wild shiny this cue is about: alive, hostile, not a boss, not a shopkeeper. */
export function isWildShiny(foe: ShinySightCandidate): boolean {
    return (
        foe.isShiny === true &&
        !foe.isAlly &&
        foe.isBoss !== true &&
        foe.isPassive !== true &&
        foe.stats.hp > 0
    );
}

export class ShinySightings {
    private readonly seen = new Set<string>();

    /** A new floor: nothing on it has been seen yet. */
    reset(): void {
        this.seen.clear();
    }

    /**
     * Is there a wild shiny on the floor nobody has seen yet? The scene's
     * per-frame fast path: on the floors with no shiny at all (nearly every
     * one) it is the only work done, and the sight rule is never asked.
     */
    anyUnseen(foes: readonly ShinySightCandidate[]): boolean {
        return foes.some(foe => isWildShiny(foe) && !this.seen.has(foe.id));
    }

    /**
     * Of the foes the leader can see right now, the wild shinies seen for the
     * first time on this floor, in the order given. Each is marked seen, so
     * the next call does not return it again.
     */
    sight<T extends ShinySightCandidate>(visible: readonly T[]): T[] {
        const firsts: T[] = [];
        for (const foe of visible) {
            if (!isWildShiny(foe) || this.seen.has(foe.id)) continue;
            this.seen.add(foe.id);
            firsts.push(foe);
        }
        return firsts;
    }

    /** Has this foe already had its cue on this floor? */
    hasSeen(id: string): boolean {
        return this.seen.has(id);
    }
}
