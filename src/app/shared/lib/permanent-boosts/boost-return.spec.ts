import { BALANCE } from '../../config/balance.config';
import { boostLimit } from './boost-limits';
import { boostItemFor, boostReturns, withReturnsTaken } from './boost-return';

describe('boosts above the limit, given back', () => {
    it('each stat comes back as the item that raised it', () => {
        expect(boostItemFor('atk')).toEqual({ itemId: 'protein', each: 1 });
        expect(boostItemFor('def')).toEqual({ itemId: 'iron', each: 1 });
        expect(boostItemFor('spAtk')).toEqual({ itemId: 'calcium', each: 1 });
        expect(boostItemFor('spDef')).toEqual({ itemId: 'zinc', each: 1 });
        expect(boostItemFor('maxHp')).toEqual({ itemId: 'life_seed', each: BALANCE.lifeSeedMaxHp });
        expect(boostItemFor('speed')).toBeNull();
    });

    it('returns what is over, and nothing the second time', () => {
        const limit = boostLimit('Kartana', 'atk');
        const boosts = { atk: limit + 7, def: 3 };
        const returns = boostReturns('Kartana', boosts);
        expect(returns).toEqual([{ stat: 'atk', from: limit + 7, to: limit, item: { itemId: 'protein', qty: 7 } }]);
        const lowered = withReturnsTaken(boosts, returns);
        expect(lowered).toEqual({ atk: limit, def: 3 });
        expect(boostReturns('Kartana', lowered)).toEqual([]);
    });

    it('returns whole Life Seeds, and keeps the one that still counts in part', () => {
        const limit = boostLimit('Blissey', 'maxHp');
        const last = Math.ceil(limit / 5) * 5;
        expect(boostReturns('Blissey', { maxHp: last })).toEqual([]);
        expect(boostReturns('Blissey', { maxHp: last + 10 })).toEqual([
            { stat: 'maxHp', from: last + 10, to: last, item: { itemId: 'life_seed', qty: 2 } },
        ]);
    });

    it('brings down a boost the game cannot have given, for nothing', () => {
        expect(boostReturns('Pikachu', { speed: 12 })).toEqual([{ stat: 'speed', from: 12, to: 0, item: null }]);
        const hp = boostLimit('Blissey', 'maxHp');
        expect(boostReturns('Blissey', { maxHp: Math.ceil(hp / 5) * 5 + 11 })).toEqual([
            expect.objectContaining({ to: hp, item: null }),
        ]);
        const atk = boostLimit('Pikachu', 'atk');
        expect(boostReturns('Pikachu', { atk: 99_999 })).toEqual([{ stat: 'atk', from: 99_999, to: atk, item: null }]);
    });

    it('an evolution gives back all its first species could take', () => {
        const full = boostLimit('Magikarp', 'atk');
        const kept = boostLimit('Gyarados', 'atk');
        expect(boostReturns('Gyarados', { atk: full }, 'Magikarp')).toEqual([
            { stat: 'atk', from: full, to: kept, item: { itemId: 'protein', qty: full - kept } },
        ]);
    });

    it('leaves a species the dex lacks alone, and a boost that moved meanwhile', () => {
        expect(boostReturns('No Such Species', { atk: 5000 })).toEqual([]);
        expect(boostReturns('Pikachu', undefined)).toEqual([]);
        const returns = boostReturns('Kartana', { atk: 80 });
        expect(withReturnsTaken({ atk: 81 }, returns)).toEqual({ atk: 81 });
    });
});
