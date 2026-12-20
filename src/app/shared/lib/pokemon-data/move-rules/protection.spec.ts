import { getMoveMechanics, mechanicsOf, moveRuleInput } from '../pmd-move-mechanics';
import {
    GUARD_HOLDING_STATES,
    GUARD_STATES_BY_MOVE,
    guardHolds,
    PROTECTION_MOVE_IDS,
    PROTECTION_STATES_BY_NAME,
    protectionRule,
    resolveBreaksScreens,
    resolveGuard,
    SCREEN_STATES,
    type GuardedAttack,
} from './protection';

describe('move rules: protection', () => {
    it('holds the guards, the protecting states and the Decoy, and not the reactive ones', () => {
        for (const name of [
            'Protect',
            'Detect',
            'Endure',
            "King's Shield",
            'Wide Guard',
            'Quick Guard',
            'Crafty Shield',
            'Mat Block',
            'Reflect',
            'Light Screen',
            'Safeguard',
            'Mist',
            'Substitute',
            'Shed Tail',
            'Brick Break',
            'Psychic Fangs',
            'Raging Bull',
        ]) {
            const input = moveRuleInput(name);
            expect(protectionRule.matches(input, mechanicsOf(input)), name).toBe(true);
        }
        for (const name of ['Counter', 'Mirror Coat', 'Tackle', 'Swords Dance']) {
            const input = moveRuleInput(name);
            expect(protectionRule.matches(input, mechanicsOf(input)), name).toBe(false);
        }
    });

    it('keys its lists by dex id', () => {
        for (const id of PROTECTION_MOVE_IDS) expect(moveRuleInput(id).dex?.id, id).toBe(id);
    });

    it("keys the by-name table by the dex's own display names (it is built before the dex loads)", () => {
        for (const name of Object.keys(PROTECTION_STATES_BY_NAME)) {
            expect(moveRuleInput(name).dex?.name, name).toBe(name);
        }
    });

    it('breaks screens with Brick Break (EoS), and Psychic Fangs and Raging Bull by its rule', () => {
        expect(getMoveMechanics('Brick Break').breaksScreens).toBe(true);
        expect(getMoveMechanics('Brick Break').sources.breaksScreens).toBe('eos');
        for (const name of ['Psychic Fangs', 'Raging Bull']) {
            expect(getMoveMechanics(name).breaksScreens, name).toBe(true);
            expect(getMoveMechanics(name).sources.breaksScreens, name).toBe('rule');
        }
        for (const name of ['Tackle', 'Defog', 'Crunch', 'Reflect']) {
            expect(getMoveMechanics(name).breaksScreens, name).toBe(false);
            expect(getMoveMechanics(name).sources.breaksScreens, name).toBe('dex');
        }
        expect(SCREEN_STATES).toEqual(['reflect', 'lightScreen']);
    });

    it('lets an override row take the screen break away', () => {
        const input = moveRuleInput('Brick Break');
        expect(resolveBreaksScreens({ ...input, mechanics: { breaksScreens: false } })).toEqual({
            value: false,
            source: 'override',
        });
    });

    it('takes Protect, Detect and Endure from Explorers of Sky: one chain, the user only', () => {
        for (const [name, state] of [
            ['Protect', 'protect'],
            ['Detect', 'protect'],
            ['Endure', 'enduring'],
        ] as const) {
            const mechanics = getMoveMechanics(name);
            expect(mechanics.guard, name).toEqual({ state, reach: 'self', odds: 'chain' });
            expect(mechanics.sources.guard, name).toBe('eos');
        }
    });

    it("puts the non-EoS shields on doc 83's rule: EoS's Protect with a contact punishment", () => {
        const punishments = {
            "King's Shield": { boosts: { atk: -1 } },
            'Spiky Shield': { maxHpShare: [1, 8] },
            'Baneful Bunker': { status: 'poison' },
            Obstruct: { boosts: { def: -2 } },
            'Silk Trap': { boosts: { spe: -1 } },
            'Burning Bulwark': { status: 'burn' },
        };
        for (const [name, punish] of Object.entries(punishments)) {
            const mechanics = getMoveMechanics(name);
            expect(mechanics.guard, name).toEqual({ state: 'protect', reach: 'self', odds: 'chain', punish });
            expect(mechanics.sources.guard, name).toBe('rule');
        }
        expect(getMoveMechanics('Max Guard').guard).toEqual({ state: 'protect', reach: 'self', odds: 'chain' });
    });

    it('lays the team guards on the team in the room; Mat Block only starts a chain', () => {
        expect(getMoveMechanics('Wide Guard').guard).toEqual({ state: 'wideGuard', reach: 'team', odds: 'chain' });
        expect(getMoveMechanics('Quick Guard').guard).toEqual({ state: 'quickGuard', reach: 'team', odds: 'chain' });
        expect(getMoveMechanics('Crafty Shield').guard).toEqual({ state: 'craftyShield', reach: 'team', odds: 'chain' });
        expect(getMoveMechanics('Mat Block').guard).toEqual({ state: 'matBlock', reach: 'team', odds: 'first' });
        for (const name of ['Wide Guard', 'Quick Guard', 'Crafty Shield', 'Mat Block']) {
            expect(getMoveMechanics(name).sources.guard, name).toBe('rule');
        }
    });

    it('gives every other move no guard, from the dex layer', () => {
        for (const name of ['Tackle', 'Reflect', 'Counter', 'Substitute']) {
            expect(resolveGuard(moveRuleInput(name)), name).toEqual({ value: null, source: 'dex' });
        }
    });

    it('lets an override replace or take away a guard', () => {
        const input = moveRuleInput('Protect');
        const taken = { ...input, mechanics: { guard: null } };
        expect(resolveGuard(taken)).toEqual({ value: null, source: 'override' });
    });

    it('lists the state each guard move lays', () => {
        expect(GUARD_STATES_BY_MOVE['protect']).toBe('protect');
        expect(GUARD_STATES_BY_MOVE['endure']).toBe('enduring');
        expect(GUARD_STATES_BY_MOVE['wideguard']).toBe('wideGuard');
        expect(Object.keys(GUARD_STATES_BY_MOVE)).toHaveLength(14);
    });
});

describe('guardHolds: what each guard turns away', () => {
    const attack = (over: Partial<GuardedAttack>): GuardedAttack => ({
        category: 'Physical',
        range: 'front-1',
        distance: 1,
        ...over,
    });

    it('Protect turns every move away', () => {
        expect(guardHolds('protect', attack({}))).toBe(true);
        expect(guardHolds('protect', attack({ category: 'Status', range: 'room', distance: 5 }))).toBe(true);
    });

    it('Wide Guard turns away a move that reaches more than one body', () => {
        for (const range of ['front-1-wide', 'front-area', 'front-10-piercing', 'around-1', 'around-2', 'room', 'floor'] as const) {
            expect(guardHolds('wideGuard', attack({ range })), range).toBe(true);
        }
        for (const range of ['front-1', 'front-2', 'front-10', 'front-endlessly'] as const) {
            expect(guardHolds('wideGuard', attack({ range })), range).toBe(false);
        }
    });

    it('Quick Guard turns away a move used from more than a tile away', () => {
        expect(guardHolds('quickGuard', attack({ range: 'front-10', distance: 2 }))).toBe(true);
        expect(guardHolds('quickGuard', attack({ range: 'front-10', distance: 1 }))).toBe(false);
    });

    it('Crafty Shield turns status moves away and Mat Block damaging ones', () => {
        expect(guardHolds('craftyShield', attack({ category: 'Status' }))).toBe(true);
        expect(guardHolds('craftyShield', attack({ category: 'Special' }))).toBe(false);
        expect(guardHolds('matBlock', attack({ category: 'Special' }))).toBe(true);
        expect(guardHolds('matBlock', attack({ category: 'Status' }))).toBe(false);
    });

    it('Enduring is not a guard: the hit lands', () => {
        expect(GUARD_HOLDING_STATES).not.toContain('enduring');
        expect(guardHolds('enduring', attack({}))).toBe(false);
    });
});
