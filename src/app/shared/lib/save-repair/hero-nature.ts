/**
 * Whose nature is which (player report 2026-12-02: "got Pikachu as Sassy
 * nature", while the quiz's Sassy suits Riolu and Totodile).
 *
 * Every quiz sitting has a nature, and every sitting since the first ADDS a
 * starter (the Quiz Tent's retake, `SaveService.completeQuiz`). Until this
 * fix the save kept one nature, `profile.quizNature`, and every sitting
 * overwrote it, while the hero (`heroRosterId`) is stamped by the first
 * sitting alone. A first quiz that gave Pikachu (Brave) and a retake that
 * scored Sassy left a Pikachu hero, a Riolu on the roster and "Sassy" as the
 * hero's nature. Since #2171 a player may also pick a starter outside the
 * nature's pair ("None of these, let me choose"), which could pair Pikachu with
 * Sassy on the very first quiz.
 *
 * So, from now on:
 *
 * - A quiz starter carries its OWN nature, on its roster entry
 *   (`PmdRosterEntry.quizNature`), and only when it is one of the two that
 *   nature suits, or its newcomer (`quizNatureFor`). A free pick has none:
 *   the quiz's verdict named two other Pokémon, and showing it beside this
 *   one is exactly the report.
 * - `profile.quizNature` is the HERO's nature once a hero exists, and before
 *   that the first sitting's verdict waiting on the starter choice (a reload
 *   on that choice resumes from it, `onboarding-owed.ts`). A retake never
 *   writes it.
 * - `HERO_NATURE_SETTLED_FLAG` (a story flag, so it survives the cloud save)
 *   says the profile's nature already means the hero's. A save without it
 *   was written under the old rule and is settled once by `settleHeroNature`.
 *
 * Kept free of Angular so a dev tool reading a parked blob and the save
 * service decide by the same rule.
 */
import { isStarterForNature } from '@singularity/pmd-contracts';
import { pmdGenerations } from '../pokemon-data';

/** Story flag: `profile.quizNature` is the hero's own nature, settled under the per-Pokémon rule. */
export const HERO_NATURE_SETTLED_FLAG = 'quiz.nature.hero-settled';

/** The parts of a roster entry these rules read. */
export interface NatureRosterEntry {
    readonly id: string;
    readonly species: string;
    readonly origin?: string;
    readonly quizNature?: string | null;
}

/** The parts of the profile these rules read. */
export interface NatureProfile {
    readonly quizNature?: string | null;
    readonly heroRosterId?: string | null;
    readonly storyFlags?: Readonly<Record<string, boolean>>;
}

/**
 * The nature a quiz starter is recorded with: the sitting's nature when the
 * species is one of the two it suits or its newcomer, otherwise none (a free
 * pick, #2171).
 */
export function quizNatureFor(nature: string | null | undefined, species: string): string | null {
    return nature && isStarterForNature(nature, species) ? nature : null;
}

/**
 * True when `nature` suits `species` or any Pokémon it evolved from: the
 * hero keeps its roster id through evolution (doc 13 §13), so a Raichu hero
 * is still a Brave or Hasty Pikachu's.
 */
export function natureFitsLine(nature: string, species: string): boolean {
    const dex = pmdGenerations.get(9);
    const seen = new Set<string>();
    for (let name: string | undefined = species; name && !seen.has(name); name = dex.species.get(name)?.prevo) {
        if (isStarterForNature(nature, name)) return true;
        seen.add(name);
    }
    return false;
}

/**
 * What `profile.quizNature` should hold for a save written under the OLD
 * rule (no `HERO_NATURE_SETTLED_FLAG`), or `undefined` while there is no
 * hero yet (the field is still the first sitting's pending verdict, and
 * stays as it is).
 *
 * The hero keeps the old nature only when nothing says a retake overwrote
 * it: no other quiz starter on the roster, and the nature suits the hero's
 * line. Anything else cannot be known, and no nature is shown rather than a
 * wrong one. A retake whose starter has since been released or traded away
 * leaves no trace in the save; its nature is still one that suits the hero,
 * so nothing it shows contradicts the hero.
 */
export function legacyHeroNature(
    profile: NatureProfile,
    roster: readonly NatureRosterEntry[],
): string | null | undefined {
    const heroId = profile.heroRosterId;
    const hero = heroId ? roster.find(entry => entry.id === heroId) : undefined;
    if (!hero) return undefined;
    const nature = profile.quizNature;
    if (!nature) return null;
    const retook = roster.some(entry => entry.id !== hero.id && entry.origin === 'quiz');
    if (retook) return null;
    return natureFitsLine(nature, hero.species) ? nature : null;
}

/**
 * The hero's nature as the game shows and uses it, or null when it is not
 * known. A settled save answers from the profile; an unsettled one by
 * `legacyHeroNature`. Either way a nature that does not suit the hero's line
 * is never returned (a client from before this fix, on another device, may
 * still overwrite the field on a retake).
 */
export function heroNature(profile: NatureProfile, roster: readonly NatureRosterEntry[]): string | null {
    const heroId = profile.heroRosterId;
    const hero = heroId ? roster.find(entry => entry.id === heroId) : undefined;
    if (!hero) return null;
    const nature = profile.storyFlags?.[HERO_NATURE_SETTLED_FLAG] === true
        ? profile.quizNature ?? null
        : legacyHeroNature(profile, roster) ?? null;
    return nature && natureFitsLine(nature, hero.species) ? nature : null;
}

/**
 * The nature of one Pokémon: its own record, or for the hero the hero's
 * nature (a hero from before the per-Pokémon record has only the profile's).
 * Null for anything the quiz did not bring, and for a starter whose nature
 * cannot be known.
 */
export function natureOf(
    entry: NatureRosterEntry,
    profile: NatureProfile,
    roster: readonly NatureRosterEntry[],
): string | null {
    if (entry.id === profile.heroRosterId) return heroNature(profile, roster);
    return entry.quizNature ?? null;
}
