import type { PmdMissionDoc } from '../../../core/services/database/database.service';
import { rescueCodeMissionId, rescueMissionId } from '../services/rescue.service';
import { missionResultLabel } from '../ui/dialog/expedition-results-dialog/expedition-results-dialog.component';
import type { Mission } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { EGG_ITEM_ID } from '../../../shared/config/item-registry';
import { PIT_NAME } from '../../../shared/config/pit-config';
import {
    tutorialSettlement,
    applyCollapseItemLoss,
    clearMoney,
    initialExpeditionResults,
    missionCredits,
} from './expedition-settlement';
import { shopTheftRpPenalty } from '../../../shared/lib/rank/rank-engine';

/**
 * The arithmetic of the run-end settlement, without the scene. The writes
 * that consume it (grants, bag returns, penalties, the parked run) are
 * driven end to end by `loot-return.spec.ts` and `shop-resume.spec.ts`.
 */
describe('expedition settlement', () => {
    describe('initialExpeditionResults', () => {
        it('opens on an uneventful clear of the named dungeon', () => {
            expect(initialExpeditionResults({ displayName: 'Tiny Woods' }, false)).toEqual({
                dungeonName: 'Tiny Woods',
                outcome: 'clear',
                firstClear: false,
                moneyEarned: 0,
                rpEarned: 0,
                moneyLost: 0,
                lootBanked: [],
                lootLostQty: 0,
                rescuesCompleted: 0,
                missionsCompleted: [],
            });
        });

        it('names the pit by its own title, whatever segment def it wears', () => {
            expect(initialExpeditionResults({ displayName: 'Tiny Woods' }, true).dungeonName).toBe(
                PIT_NAME,
            );
        });

        it('falls back to prose when the run has no def', () => {
            expect(initialExpeditionResults(undefined, false).dungeonName).toBe('story.results.unknown-dungeon');
        });

        it('hands out a fresh object every time — the branches mutate it', () => {
            const a = initialExpeditionResults(undefined, false);
            a.missionsCompleted.push({ key: 'story.results.mission.other', params: {} });
            a.lootBanked.push({ itemId: 'apple', qty: 1 });
            const b = initialExpeditionResults(undefined, false);
            expect(b.missionsCompleted).toEqual([]);
            expect(b.lootBanked).toEqual([]);
        });
    });

    it('clear money is proportional to the dungeon level (doc 03 §1)', () => {
        expect(clearMoney(1)).toBe(25);
        expect(clearMoney(4)).toBe(100);
    });

    describe('applyCollapseItemLoss', () => {
        it('cuts each row by the balance fraction, rounding down, and tallies the loss', () => {
            expect(BALANCE.collapseItemLossPct).toBe(0.5);
            const { inventory, lostQty } = applyCollapseItemLoss([
                { itemId: 'oran_berry', qty: 5, stickyQty: 0 },
                { itemId: 'apple', qty: 4, stickyQty: 0 },
            ]);
            expect(inventory).toEqual([
                { itemId: 'oran_berry', qty: 2, stickyQty: 0 },
                { itemId: 'apple', qty: 2, stickyQty: 0 },
            ]);
            expect(lostQty).toBe(5);
        });

        it('never cuts an item that gives a Pokémon another forme (doc 109): a lone one would always go', () => {
            const { inventory, lostQty } = applyCollapseItemLoss([
                { itemId: 'red_orb', qty: 1, stickyQty: 0 },
                { itemId: 'griseous_core', qty: 1, stickyQty: 0 },
                { itemId: 'oran_berry', qty: 1, stickyQty: 0 },
            ]);
            expect(inventory.map(row => row.itemId)).toEqual(['red_orb', 'griseous_core']);
            expect(lostQty).toBe(1);
        });

        it('drops a row cut to nothing', () => {
            const { inventory, lostQty } = applyCollapseItemLoss([
                { itemId: 'oran_berry', qty: 1, stickyQty: 0 },
                { itemId: 'apple', qty: 2, stickyQty: 0 },
            ]);
            expect(inventory).toEqual([{ itemId: 'apple', qty: 1, stickyQty: 0 }]);
            expect(lostQty).toBe(2);
        });

        it('keeps stickiness, shrinking the stuck share with the rest (doc 30 §1.4)', () => {
            const { inventory } = applyCollapseItemLoss([
                { itemId: 'oran_berry', qty: 5, stickyQty: 3 },
                { itemId: 'apple', qty: 4, stickyQty: 4 },
            ]);
            expect(inventory).toEqual([
                { itemId: 'oran_berry', qty: 2, stickyQty: 1 },
                { itemId: 'apple', qty: 2, stickyQty: 2 },
            ]);
        });

        it('takes the fraction as a parameter and leaves its input alone', () => {
            const rows = [{ itemId: 'apple', qty: 10, stickyQty: 5 }];
            const { inventory, lostQty } = applyCollapseItemLoss(rows, 0.25);
            expect(inventory).toEqual([{ itemId: 'apple', qty: 7, stickyQty: 3 }]);
            expect(lostQty).toBe(3);
            expect(rows).toEqual([{ itemId: 'apple', qty: 10, stickyQty: 5 }]);
            expect(applyCollapseItemLoss([], 0.5)).toEqual({ inventory: [], lostQty: 0, eggLost: false });
        });

        // Doc 91 §2.4, §12 Q1: the owner's answer B (2026-12-14). A carried
        // Egg is lost like any other item on a team collapse.
        it('takes a carried Egg like any item, counts it, and says it went', () => {
            const { inventory, lostQty, eggLost } = applyCollapseItemLoss([
                { itemId: EGG_ITEM_ID, qty: 1, stickyQty: 0 },
                { itemId: 'apple', qty: 4, stickyQty: 0 },
            ]);
            expect(inventory).toEqual([{ itemId: 'apple', qty: 2, stickyQty: 0 }]);
            expect(lostQty).toBe(3);
            expect(eggLost).toBe(true);
        });

        it('takes the Egg at any cut above nothing, and keeps it only when nothing is cut', () => {
            const egg = [{ itemId: EGG_ITEM_ID, qty: 1, stickyQty: 0 }];
            for (const pct of [0.01, 0.25, 0.5, 1]) {
                expect(applyCollapseItemLoss(egg, pct)).toEqual({ inventory: [], lostQty: 1, eggLost: true });
            }
            expect(applyCollapseItemLoss(egg, 0)).toEqual({ inventory: egg, lostQty: 0, eggLost: false });
        });

        it('spares an item that gives a form, until a collapse takes held items (owner, 2027-01-02): a lone one then always goes', () => {
            const rows = [{ itemId: 'red_orb', qty: 1, stickyQty: 0 }, { itemId: 'dna_splicers', qty: 1, stickyQty: 0 }];
            expect(applyCollapseItemLoss(rows, 0.5, false)).toEqual({ inventory: rows, lostQty: 0, eggLost: false });
            expect(applyCollapseItemLoss(rows, 0.5, true)).toEqual({ inventory: [], lostQty: 2, eggLost: false });
            expect(applyCollapseItemLoss(rows).inventory).toEqual(BALANCE.collapseTakesHeldItems ? [] : rows);
        });

        it('says no Egg went when none was carried', () => {
            expect(applyCollapseItemLoss([{ itemId: 'apple', qty: 1, stickyQty: 0 }]).eggLost).toBe(false);
        });
    });

    it('docks rank points per 100 Poké stolen, rounded up and capped (doc 30 §1.3)', () => {
        const per100 = BALANCE.kecleonTheftRpPenaltyPer100;
        expect(shopTheftRpPenalty(300)).toBe(3 * per100);
        expect(shopTheftRpPenalty(1)).toBe(Math.ceil(per100 / 100));
        expect(shopTheftRpPenalty(1_000_000)).toBe(BALANCE.kecleonTheftRpPenaltyCap);
    });

    describe('missionCredits', () => {
        const mission = (id: string, type: Mission['type']): Mission =>
            ({ id, type, client: 'Bulbasaur', target: 'Oran Berry' }) as unknown as Mission;
        const doc = (
            id: string,
            status: PmdMissionDoc['status'],
            type: Mission['type'] = 'find-item',
        ): PmdMissionDoc => ({
            id,
            boardDate: '2026-09-28',
            missionJson: mission(id, type) as unknown as Record<string, unknown>,
            status,
            progress: {},
            acceptedAt: '2026-09-28T00:00:00Z',
        });

        it('credits only carried missions that finished, in save order', () => {
            const docs = [
                doc('find', 'completed', 'find-item'),
                doc('still-open', 'accepted'),
                doc('left-home', 'completed'),
                doc('outlaw', 'completed', 'defeat-outlaw'),
                doc('paid-out', 'claimed'),
            ];
            const carried = new Set(['find', 'still-open', 'outlaw', 'paid-out']);
            expect(missionCredits(docs, carried)).toEqual({
                rescuesCompleted: 0,
                missionsCompleted: [
                    missionResultLabel(mission('find', 'find-item')),
                    missionResultLabel(mission('outlaw', 'defeat-outlaw')),
                ],
            });
        });

        it('counts player rescues — board job and code — instead of labelling them', () => {
            const board = rescueMissionId(42);
            const code = rescueCodeMissionId('ABCDEFGHIJ');
            const docs = [doc(board, 'completed', 'rescue'), doc(code, 'completed', 'rescue')];
            expect(missionCredits(docs, new Set([board, code]))).toEqual({
                rescuesCompleted: 2,
                missionsCompleted: [],
            });
        });

        it('credits nothing when the run carried nothing', () => {
            expect(missionCredits([doc('find', 'completed')], new Set())).toEqual({
                rescuesCompleted: 0,
                missionsCompleted: [],
            });
        });
    });
});

describe('tutorial settlement', () => {
    it.each(['clear', 'defeat'] as const)('returns the intact haul and carried money on %s without bonuses or losses', reason => {
        const inventory = [{ itemId: 'oran_berry', qty: 3, stickyQty: 1 }, { itemId: 'apple_red', qty: 1, stickyQty: 0 }];
        expect(tutorialSettlement(inventory, 27, reason)).toEqual({
            inventory, moneyEarned: 27, moneyLost: 0, lostQty: 0, outcome: reason,
        });
        expect(tutorialSettlement(inventory, 0, reason).inventory).not.toBe(inventory);
    });
});
