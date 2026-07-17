import type { DungeonEntity, EntityStats, StatusType } from './entity-types';
import { hasIqSkill } from '../../pokemon-data';

/**
 * IQ-skill EFFECT runtime (doc 16 Phase C). Data (skills, groups, unlock rules)
 * lives in pokemon-data/pmd-iq.ts; this is the single place that turns an
 * unlocked skill into dungeon behaviour, gated by the entity's plumbed
 * `stats.iq` + `stats.iqGroup`.
 *
 * NETCODE: IQ skills only live on PLAYER-side entities (leader/allies), whose
 * actions are resolved locally by their owner (host-authoritative combat only
 * covers enemies). So a skill's effect — including any % proc — runs on the
 * owner's own resolution path, exactly like the ability contact effects, and
 * needs no protocol event. Wild enemies carry no IQ.
 *
 * Currently WIRED: Brick Tough (+10 max HP), Nonsleeper (sleep immunity).
 * The remaining ~60 skills are unlocked + displayed (Phase B) but not yet
 * mechanised; add them here against the same `active()` gate.
 */

/** Whether `entity` currently has `skillName` active (unlocked for its group). */
export function active(entity: DungeonEntity, skillName: string): boolean {
    const { iq, iqGroup } = entity.stats;
    return iq != null && iqGroup != null && hasIqSkill(iq, iqGroup, skillName);
}

/** Same check against a bare stats object (used before an entity exists). */
function activeStats(stats: EntityStats, skillName: string): boolean {
    return (
        stats.iq != null && stats.iqGroup != null && hasIqSkill(stats.iq, stats.iqGroup, skillName)
    );
}

/**
 * Apply IQ skills that modify base stats at build time (after iq/iqGroup are
 * plumbed onto the stats). Idempotent per build. Currently: Brick Tough (+10
 * max HP, and top up current HP to match).
 */
export function applyIqStatSkills(stats: EntityStats): void {
    if (activeStats(stats, 'Brick Tough')) {
        stats.maxHp += 10;
        stats.hp += 10;
    }
}

/** IQ skills that grant status immunity (Nonsleeper → sleep/yawn). */
export function iqBlocksStatus(entity: DungeonEntity, status: StatusType): boolean {
    if ((status === 'sleep' || status === 'yawn') && active(entity, 'Nonsleeper')) return true;
    return false;
}

/** Sure-Hit Attacker — the holder's regular attacks never miss. */
export function iqSureHit(attacker: DungeonEntity): boolean {
    return active(attacker, 'Sure-Hit Attacker');
}

/**
 * XP multiplier — Exp. Elite grants +10% EXP (its actual EoS effect). (Exp.
 * Go-Getter is an AI targeting skill, not an XP boost, so it's not wired here.)
 */
export function iqXpMultiplier(entity: DungeonEntity): number {
    return active(entity, 'Exp. Elite') ? 1.1 : 1;
}
