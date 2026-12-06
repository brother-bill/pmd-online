import { describe, expect, it } from 'vitest';
import { entityName, logSideOf, who } from './log-ref';
import { toneOf } from '../../../../shared/lib/log-tone/log-tone';
import { logLine, translateLine } from '../../../../shared/lib/log-line/log-line';
import type { DungeonEntity } from './entity-types';

/**
 * The log call-site sweep (doc 69 §5.1 / §11 H9): the turn system passes a
 * named Pokémon as a side-tagged ref, so the HUD can colour it, and a line's
 * tone can tell your side's hurt from a foe's. Words never change: a ref
 * prints exactly the name the bare string did.
 */
describe('who / logSideOf (doc 69 §5.1, H9)', () => {
    const body = (flags: Partial<Pick<DungeonEntity, 'isPlayer' | 'isAlly' | 'isRemotePeer' | 'isPassive'>>) => ({
        speciesName: 'Pikachu',
        isPlayer: false,
        isAlly: false,
        ...flags,
    });

    it('reads the side from the entity, from this client’s point of view', () => {
        expect(logSideOf(body({ isPlayer: true }))).toBe('self');
        expect(logSideOf(body({ isAlly: true }))).toBe('ally');
        // A mirrored teammate is flagged ally too; it is another player's
        expect(logSideOf(body({ isAlly: true, isRemotePeer: true }))).toBe('peer');
        expect(logSideOf(body({ isPassive: true }))).toBe('neutral');
        expect(logSideOf(body({}))).toBe('foe');
    });

    it('prints the same words as the bare name', () => {
        const translate = (key: string, params?: Record<string, string | number>) => `${key}:${params?.['name']}`;
        const bare = translateLine(logLine('dungeon.log.combat.fainted', { name: 'Pikachu' }), translate);
        const ref = translateLine(logLine('dungeon.log.combat.fainted', { name: who(body({})) }), translate);
        expect(ref).toBe(bare);
    });

    it('lets the tone tell your hurt from a foe’s (the side rule F2 built for)', () => {
        const took = (flags: Parameters<typeof body>[0]) =>
            toneOf(logLine('dungeon.log.combat.took-damage', { name: who(body(flags)), damage: 3, hp: 4, maxHp: 7 }));
        expect(took({ isPlayer: true })).toBe('hurt');
        expect(took({ isAlly: true })).toBe('hurt');
        expect(took({})).toBe('hit');
        const fainted = (flags: Parameters<typeof body>[0]) =>
            toneOf(logLine('dungeon.log.combat.fainted', { name: who(body(flags)) }));
        expect(fainted({ isAlly: true })).toBe('danger');
        expect(fainted({})).toBe('hit');
    });
    // The status family's own proof is status-engine.spec's refusal line
    // (`entityRef('foe', 'Testmon')`); item, combat and party lines are
    // pinned as refs in their specs too.
});

describe('entityName / who: the player’s nickname for their own Pokémon (owner 2026-12-06)', () => {
    const ally = { speciesName: 'Pikachu', isPlayer: false, isAlly: true };

    it('names a nicknamed body by its nickname, in the log and the HUD alike', () => {
        expect(entityName({ ...ally, nickname: 'Sparky' })).toBe('Sparky');
        const translate = (key: string, params?: Record<string, string | number>) => `${key}:${params?.['name']}`;
        const line = translateLine(logLine('dungeon.log.combat.fainted', { name: who({ ...ally, nickname: 'Sparky' }) }), translate);
        expect(line).toBe('dungeon.log.combat.fainted:Sparky');
    });

    it('falls back to the species with no nickname, or one the rule refuses', () => {
        expect(entityName(ally)).toBe('Pikachu');
        expect(entityName({ ...ally, nickname: '' })).toBe('Pikachu');
        expect(entityName({ ...ally, nickname: 'Fuck' })).toBe('Pikachu');
    });
});
