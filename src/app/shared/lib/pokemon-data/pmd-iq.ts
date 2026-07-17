import { IQ_SKILLS, IQ_GROUPS, type IqSkill } from './pmd-iq-data.generated';

/**
 * PMD IQ groups + skill unlocking (doc 16; data from docs/faq/iq skill.txt).
 *
 * IQ groups (A–J) are a hardcoded gen-1-4 per-species table that does NOT derive
 * from type. For gen 5+ mons (dex #494+) we derive a group deterministically
 * from the primary EGG GROUP (role-clustered like the real assignments), so
 * every mon has a stable group identical on all peers — feeding, unlocking, and
 * any skill proc stay in sync. The tiny legendary groups (I/J: Dialga/Palkia/
 * Darkrai) are never synthesised for newer mons.
 */

export type { IqSkill };
export { IQ_SKILLS };

/** Egg group → IQ group, role-matched. Deterministic; used only for #494+. */
const EGG_GROUP_TO_IQ: Record<string, string> = {
    Monster: 'C', // Aggressor
    Dragon: 'C',
    Field: 'D', // Speedster
    Flying: 'D',
    Bug: 'A', // Gatherer
    Grass: 'F', // Utilitarian
    'Human-Like': 'F',
    Water1: 'E', // Tank
    Water2: 'E',
    Water3: 'E',
    Mineral: 'E',
    Fairy: 'H', // Cleric
    Amorphous: 'B', // Materialist
    Ditto: 'B',
    Undiscovered: 'C', // legendaries → Aggressor (not the bespoke I/J)
};

/**
 * The IQ group ('A'..'J') for a mon. Gen 1-4 uses the authored table; gen 5+
 * derives from egg group (fallback 'F' Utilitarian for the unmapped).
 */
export function iqGroupFor(dexNo: number, eggGroups: readonly string[] = []): string {
    const authored = IQ_GROUPS[dexNo];
    if (authored) return authored;
    for (const eg of eggGroups) {
        const mapped = EGG_GROUP_TO_IQ[eg];
        if (mapped) return mapped;
    }
    return 'F';
}

/**
 * Skills a mon has unlocked at its current IQ: those whose group includes the
 * mon's group and whose IQ requirement is met. Static, deterministic.
 */
export function unlockedIqSkills(iq: number, group: string): IqSkill[] {
    return IQ_SKILLS.filter(s => s.iqvReq <= iq && s.groups.includes(group));
}

/** Whether a specific named skill is unlocked (drives Phase C effect hooks). */
export function hasIqSkill(iq: number, group: string, skillName: string): boolean {
    const skill = IQ_SKILLS.find(s => s.name === skillName);
    return !!skill && skill.iqvReq <= iq && skill.groups.includes(group);
}
