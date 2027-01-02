import { BALANCE } from '../../config/balance.config';
import { IQ_SKILL_ROWS, IQ_GROUPS, type IqSkillRow } from './pmd-iq-data.generated';
import { IQ_SKILL_EFFECTS } from './pmd-iq-effects';
import { LEGENDARY_IQ_GROUPS } from './pmd-iq-legendary';
import { PARADOX_IQ } from './pmd-iq-paradox';

/**
 * PMD IQ groups + skill unlocking (doc 16; data from docs/faq/iq skill.txt).
 *
 * IQ groups (A–J) are a hardcoded gen-1-4 per-species table that does NOT derive
 * from type. The legendaries and mythicals after it (and Arceus, which it
 * lacks) have a hand-picked table of their own (`pmd-iq-legendary.ts`, owner
 * 2026-12-19), and so have the 16 Paradox Pokémon of the wild
 * (`pmd-iq-paradox.ts`, doc 115). Every other gen 5+ mon (dex #494+) derives a
 * group deterministically from the primary EGG GROUP (role-clustered like the
 * real assignments). Either way every mon has a stable group identical on all
 * peers — feeding, unlocking, and any skill proc stay in sync. The tiny
 * legendary groups (I/J: Dialga/Palkia/Darkrai) are never given to newer mons.
 */

/** A skill's facts (generated) with its effect line (hand-written, pmd-iq-effects.ts). */
export interface IqSkill extends IqSkillRow {
    effect: string;
}

/**
 * This game's own skills, which Explorers of Sky does not have, so the
 * generated table cannot carry them. Item Gatherer (owner 2026-12-26): every
 * Pokémon of every group knows it from IQ 0, a recruit's first day included,
 * and it is switched off per Pokémon like any other (`iqSkillsOff`).
 */
export const OWN_IQ_SKILL_ROWS: readonly IqSkillRow[] = [
    { name: 'Item Gatherer', iqvReq: 0, groups: 'ABCDEFGHIJ' },
];

/** This game's own last skills (doc 112), behind one switch (`lastIqSkillsOn`). */
export const LAST_IQ_SKILL_ROWS: readonly IqSkillRow[] = [
    { name: 'Berry Booster', iqvReq: 900, groups: 'A' },
    { name: 'Giant Toppler', iqvReq: 900, groups: 'CF' },
    { name: 'Nimble Stepper', iqvReq: 900, groups: 'D' },
    { name: 'Big-Hit Softener', iqvReq: 900, groups: 'E' },
    { name: 'Sly Dodger', iqvReq: 900, groups: 'G' },
];

/**
 * Every skill there is, by the IQ it takes, the ones behind the switch
 * included: what a save or another player's game may name. What a player is
 * shown or a Pokémon learns is `listedIqSkills`.
 */
export const IQ_SKILLS: readonly IqSkill[] = [...OWN_IQ_SKILL_ROWS, ...IQ_SKILL_ROWS, ...LAST_IQ_SKILL_ROWS]
    .sort((a, b) => a.iqvReq - b.iqvReq)
    .map(row => ({ ...row, effect: IQ_SKILL_EFFECTS[row.name] ?? '' }));

/** Are the last IQ skills in the game? The one read of their switch. */
export function lastIqSkillsOn(): boolean {
    return BALANCE.lastIqSkills.enabled;
}

const LAST_IQ_SKILL_NAMES: ReadonlySet<string> = new Set(LAST_IQ_SKILL_ROWS.map(row => row.name));

/** Is this skill in the game now? Only the last ones can be out of it. */
export function iqSkillListed(name: string): boolean {
    return lastIqSkillsOn() || !LAST_IQ_SKILL_NAMES.has(name);
}

/** The skills in the game now. */
export function listedIqSkills(): readonly IqSkill[] {
    return IQ_SKILLS.filter(skill => iqSkillListed(skill.name));
}

/**
 * Is a Pokémon's list of learned skills only what it knew from IQ 0? The
 * screens that list them then also say how to learn more.
 */
export function knowsOnlyFirstIqSkills(skills: readonly { readonly name: string }[]): boolean {
    return skills.every(({ name }) => OWN_IQ_SKILL_ROWS.some(row => row.iqvReq === 0 && row.name === name));
}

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
    Undiscovered: 'C', // Ultra Beasts, Toxel; legendaries and Paradox Pokémon have their own tables
};

/**
 * The IQ group ('A'..'J') for a mon. Gen 1-4 uses the authored table, a later
 * legendary or mythical its own row in `LEGENDARY_IQ_GROUPS`, a Paradox
 * Pokémon of the wild its own in `PARADOX_IQ`; any other gen 5+ mon derives
 * from egg group (fallback 'F' Utilitarian for the unmapped).
 */
export function iqGroupFor(dexNo: number, eggGroups: readonly string[] = []): string {
    const authored = IQ_GROUPS[dexNo] ?? LEGENDARY_IQ_GROUPS[dexNo] ?? PARADOX_IQ[dexNo]?.group;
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
    return listedIqSkills().filter(s => s.iqvReq <= iq && s.groups.includes(group));
}

/**
 * Whether a specific named skill is unlocked AND switched on (drives Phase C
 * effect hooks). `off` is the Pokémon's switched-off list
 * (`PmdRosterEntry.iqSkillsOff`, owner 2026-12-10): a skill named there is
 * still learned, and does nothing until the player switches it back on.
 */
export function hasIqSkill(iq: number, group: string, skillName: string, off?: readonly string[]): boolean {
    if (off?.includes(skillName) || !iqSkillListed(skillName)) return false;
    const skill = IQ_SKILLS.find(s => s.name === skillName);
    return !!skill && skill.iqvReq <= iq && skill.groups.includes(group);
}

/**
 * The most names a switched-off list may hold, the save's own bound
 * (`pmdRoster` v15, `maxItems`). The table is longer, but only a skill a
 * Pokémon has learned can be switched off, and no Pokémon learns this many
 * even when its evolution changes its group.
 */
export const IQ_SKILLS_OFF_MAX = 64;

/**
 * A saved switched-off list as the game reads it (owner 2026-12-10, IQ skills
 * can be switched off per Pokémon): only names in the IQ table, each once,
 * in the table's order. Anything else (a name a later table dropped, a
 * non-string, no list at all) reads as on, which is every skill's default. A
 * last skill stays named while its switch is off, so the choice is kept.
 */
export function normalizeIqSkillsOff(raw: unknown): string[] {
    if (!Array.isArray(raw) || raw.length === 0) return [];
    const named = new Set(raw.filter((name): name is string => typeof name === 'string'));
    return IQ_SKILLS.filter(skill => named.has(skill.name)).map(skill => skill.name).slice(0, IQ_SKILLS_OFF_MAX);
}
