import { describe, expect, it } from 'vitest';
import { FISHING_PRIZES } from '../../../shared/config/fishing/fishing.config';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { getItemDef } from '../../../shared/config/item-registry';
import { QUICK_CHAT_GROUPS, baseQuickChatIds, findQuickChatGroup } from '../../multiplayer/config/quick-chat.config';
import { RANK_TIERS } from '../../../shared/config/rank.config';
import { YARD_PRIZES, yardPrizeOnSale } from './yard-prizes';
import { YARD_GAMES } from '../../../shared/lib/minigames/yard-games';

/**
 * The Play Yard prize wall's audit (doc 26 §5): everything the wall can take
 * tickets for is a thing that exists and is handed over by an owner that
 * already exists — the pond's rule (`fishing-prizes-placeable.spec.ts`),
 * because ownership with nothing behind it is worse than not selling the
 * thing at all.
 */
describe('Play Yard prize wall (doc 26 §5)', () => {
    it('a prize id is a save key — no duplicates', () => {
        const ids = YARD_PRIZES.map(prize => prize.id);
        expect(new Set(ids).size).toBe(ids.length);
    });

    it('every table is placeable furniture that opens the game it is named for', () => {
        for (const prize of YARD_PRIZES.filter(p => p.kind === 'furniture')) {
            expect(prize.gameId && YARD_GAMES[prize.gameId], prize.id).toBeTruthy();
            const def = prize.furnitureId ? getFurnitureDef(prize.furnitureId) : undefined;
            expect(def, `${prize.id} names no FURNITURE_REGISTRY row`).toBeDefined();
            expect(def?.table, prize.id).toBe(prize.gameId);
            expect(def?.source, prize.id).toBe('prize');
            // The grant puts an ITEM in the bag; the editor palette counts it.
            expect(getItemDef(prize.furnitureId!)?.category, prize.id).toBe('furniture');
            expect(prize.phraseId, prize.id).toBeUndefined();
        }
    });

    it('no table is sold twice, here or at the pond', () => {
        const pieces = YARD_PRIZES.flatMap(p => (p.furnitureId ? [p.furnitureId] : []));
        const pond = new Set(FISHING_PRIZES.map(p => p.furnitureId).filter(Boolean));
        expect(new Set(pieces).size).toBe(pieces.length);
        expect(pieces.filter(id => pond.has(id))).toEqual([]);
    });

    it('every phrase is a real Quick Chat row nobody gets any other way', () => {
        const base = new Set(baseQuickChatIds());
        const ranked = new Set(RANK_TIERS.flatMap(tier => tier.unlocksPhrases ?? []));
        const phrases = YARD_PRIZES.filter(p => p.kind === 'phrase');
        expect(phrases.length).toBeGreaterThan(0);
        for (const prize of phrases) {
            const id = prize.phraseId ?? '';
            expect(findQuickChatGroup(id), `${prize.id}: '${id}' is not a Quick Chat row`).not.toBeNull();
            expect(base.has(id), `${prize.id}: '${id}' is already free`).toBe(false);
            expect(ranked.has(id), `${prize.id}: '${id}' is already a rank reward`).toBe(false);
            expect(prize.furnitureId, prize.id).toBeUndefined();
        }
        const sold = new Set(phrases.map(p => p.phraseId));
        expect(sold.size).toBe(phrases.length);
        // …and every non-base row has SOME way in, so none is dead vocabulary.
        const reachable = new Set([...ranked, ...sold]);
        for (const group of QUICK_CHAT_GROUPS) {
            for (const phrase of group.phrases.filter(ph => !ph.base)) {
                expect(reachable.has(`${group.id}.${phrase.id}`), `${group.id}.${phrase.id}`).toBe(true);
            }
        }
    });

    it('sells tables and phrases, and not titles, which nothing can hand over yet', () => {
        for (const prize of YARD_PRIZES) {
            expect(yardPrizeOnSale(prize), prize.id).toBe(prize.kind !== 'title');
        }
    });
});
