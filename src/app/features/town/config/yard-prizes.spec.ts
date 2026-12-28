import { describe, expect, it } from 'vitest';
import { FISHING_PRIZES } from '../../../shared/config/fishing/fishing.config';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { getItemDef } from '../../../shared/config/item-registry';
import { QUICK_CHAT_GROUPS, baseQuickChatIds, findQuickChatGroup } from '../../multiplayer/config/quick-chat.config';
import { RANK_TIERS } from '../../../shared/config/rank.config';
import { PACK_PRIZES } from '../../../shared/config/pack-prizes.config';
import { FURNITURE_SWAPS } from '../../../shared/config/furniture-swaps.config';
import { CONVERTED_ROWS, PACK_YARD_PRIZES, YARD_PRIZES } from './yard-prizes';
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

    it('every piece is placeable furniture, and a table opens the game it is named for', () => {
        for (const prize of YARD_PRIZES.filter(p => p.kind === 'furniture')) {
            const def = prize.furnitureId ? getFurnitureDef(prize.furnitureId) : undefined;
            expect(def, `${prize.id} names no FURNITURE_REGISTRY row`).toBeDefined();
            if (prize.gameId !== undefined) expect(YARD_GAMES[prize.gameId], prize.id).toBeTruthy();
            // A table carries the game; a piece that is not one carries none.
            expect(def?.table, prize.id).toBe(prize.gameId);
            expect(def?.shopWeight, `${prize.id} is also on Kecleon's shelf`).toBe(0);
            // `fish_mount`'s registry row still declares the pond (doc 43
            // §1.3), which never stocked it; the wall is where it is had now.
            expect(['prize', ...(prize.furnitureId === 'fish_mount' ? ['fishing'] : [])], prize.id).toContain(
                def?.source,
            );
            // The grant puts an ITEM in the bag; the editor palette counts it.
            expect(getItemDef(prize.furnitureId!)?.category, prize.id).toBe('furniture');
            expect(prize.phraseId, prize.id).toBeUndefined();
        }
    });

    it('hands out the prize pieces nothing else awards (doc 43 §1.3)', () => {
        const pieces = new Set(YARD_PRIZES.map(p => p.furnitureId));
        for (const id of ['bidoof_plaque', 'fish_mount', 'lantern_stone', 'punching_bag']) {
            expect(pieces.has(id), id).toBe(true);
        }
    });

    it('the packs\' prizes are the ones that have a ware, under ids of their own', () => {
        const ids = PACK_YARD_PRIZES.map(prize => prize.id);
        expect(ids.sort()).toEqual(Object.keys(PACK_PRIZES).filter(id => PACK_PRIZES[id].wall === 'yard').sort());
        expect(YARD_PRIZES.filter(prize => ids.includes(prize.id))).toEqual([]);
    });

    it('an old piece is pictured as what the conversion makes of it', () => {
        for (const [id, { ware }] of Object.entries(CONVERTED_ROWS)) expect(FURNITURE_SWAPS.find(([old]) => old === id)?.[1], id).toBe(ware);
    });

    it('no piece is sold twice, here or at the pond', () => {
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

    it('every prize carries what its kind hands over, so nothing is sold with nothing behind it', () => {
        for (const prize of YARD_PRIZES) {
            const payload = prize.kind === 'furniture' ? prize.furnitureId : prize.phraseId;
            expect(payload, prize.id).toBeTruthy();
        }
    });
});
