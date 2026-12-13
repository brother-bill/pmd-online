import { correctionLabel, correctionValue } from './correction-labels';

describe('correctionLabel', () => {
    it('names the profile and progress fields in words', () => {
        expect(correctionLabel({ path: 'profile.money', subject: null })).toEqual({ key: 'player_notices.correction.field.money' });
        expect(correctionLabel({ path: 'profile.bankMoney', subject: null })).toEqual({
            key: 'player_notices.correction.field.bank_money',
        });
        expect(correctionLabel({ path: 'progress.highestUnlockedIndex', subject: null })).toEqual({
            key: 'player_notices.correction.field.dungeons_unlocked',
        });
    });

    it('names a row field after the row it was about', () => {
        expect(correctionLabel({ path: 'roster.3.level', subject: 'Sparky' })).toEqual({
            key: 'player_notices.correction.field.level',
            params: { name: 'Sparky' },
        });
        expect(correctionLabel({ path: 'roster.0.moves.length', subject: 'Eevee' })).toEqual({
            key: 'player_notices.correction.field.moves',
            params: { name: 'Eevee' },
        });
        expect(correctionLabel({ path: 'bag.2.qty', subject: 'Oran Berry' })).toEqual({
            key: 'player_notices.correction.field.bag_qty',
            params: { name: 'Oran Berry' },
        });
        expect(correctionLabel({ path: 'storage.0.qty', subject: 'Apple' })).toEqual({
            key: 'player_notices.correction.field.storage_qty',
            params: { name: 'Apple' },
        });
    });

    it('shows the path for a row with no name, or a path it has no words for', () => {
        expect(correctionLabel({ path: 'roster.3.level', subject: null })).toEqual({ path: 'roster.3.level' });
        expect(correctionLabel({ path: 'profile.rankPoints', subject: null })).toEqual({ path: 'profile.rankPoints' });
    });
});

describe('correctionValue', () => {
    it('formats numbers in the player\'s language and leaves the rest as they are', () => {
        expect(correctionValue(9999999, 'en')).toBe('9,999,999');
        expect(correctionValue(true, 'en')).toBe('true');
        expect(correctionValue('x', 'en')).toBe('x');
        expect(correctionValue(null, 'en')).toBe('');
    });
});
