import { getPMDMove } from '../../../../shared/lib/pokemon-data';

export interface MoveSlot {
    name: string;
    currentPp: number;
    maxPp: number;
}

/**
 * Tracks PP for each entity's moves. Pure logic, no Phaser dependency.
 */
export class PPTracker {
    private entityMoves = new Map<string, MoveSlot[]>();
    /** The bag's share of each entity's max PP (`setItemPpBonus`), already in its slots' `maxPp`. */
    private itemPpBonus = new Map<string, number>();

    /**
     * Register an entity's moves. `maxPpBonus` (the Multitalent IQ skill, doc 16)
     * raises every slot's max PP and starts it topped off at the new maximum.
     * `slotPpBonus` is the same per slot, parallel to `moveNames`: a move
     * rank's (doc 87 §3.3, `moveRankPpBonuses`). The two add up; a slot
     * the list does not reach gets none. `itemPpBonus` is a bag item's
     * (`setItemPpBonus`), which adds to both and is full from the start too.
     */
    initEntity(
        entityId: string,
        moveNames: string[],
        maxPpBonus = 0,
        slotPpBonus: readonly number[] = [],
        itemPpBonus = 0,
    ): void {
        this.itemPpBonus.set(entityId, itemPpBonus);
        const slots: MoveSlot[] = moveNames.map((name, i) => {
            const move = getPMDMove(name);
            const bonus = maxPpBonus + (slotPpBonus[i] ?? 0) + itemPpBonus;
            return {
                name,
                currentPp: move.pp + bonus,
                maxPp: move.maxPp + bonus,
            };
        });
        this.entityMoves.set(entityId, slots);
    }

    /**
     * What a bag item adds to every move's max PP now (doc 88 §8 EX-6e,
     * `ppBoost`), applied as a difference from what it added before, so the
     * same amount twice changes nothing. As in Explorers of Sky
     * (`ov29_02348100`), only the maximum moves: PP already spent stays
     * spent, so putting the item down and taking it back refills nothing,
     * and what stands above the lower maximum is lost as it comes off. An
     * entity not tracked yet is left to `initEntity`.
     */
    setItemPpBonus(entityId: string, amount: number): void {
        const slots = this.entityMoves.get(entityId);
        const delta = amount - (this.itemPpBonus.get(entityId) ?? 0);
        if (!slots || delta === 0) return;
        this.itemPpBonus.set(entityId, amount);
        for (const slot of slots) {
            slot.maxPp += delta;
            slot.currentPp = Math.min(slot.currentPp, slot.maxPp);
        }
    }

    deductPP(entityId: string, moveName: string): boolean {
        const slots = this.entityMoves.get(entityId);
        if (!slots) return false;

        const slot = slots.find(s => s.name === moveName);
        if (!slot || slot.currentPp <= 0) return false;

        slot.currentPp--;
        return true;
    }

    canUseMove(entityId: string, moveName: string): boolean {
        const slots = this.entityMoves.get(entityId);
        if (!slots) return true; // If not tracked, allow

        const slot = slots.find(s => s.name === moveName);
        if (!slot) return true; // Unknown move, allow
        return slot.currentPp > 0;
    }

    hasAnyUsableMove(entityId: string): boolean {
        const slots = this.entityMoves.get(entityId);
        if (!slots || slots.length === 0) return false;
        return slots.some(s => s.currentPp > 0);
    }

    getMoveSlotsForEntity(entityId: string): MoveSlot[] | undefined {
        const slots = this.entityMoves.get(entityId);
        return slots?.map(s => ({ ...s }));
    }

    /**
     * Swap a forgotten move's slot for a newly learned one (keep-4 flow).
     * `maxPpBonus` raises the new slot's max PP, and starts it full: the
     * team's rank in the learned move (doc 87 §4, `moveRankPpBonus`).
     */
    replaceMove(entityId: string, forgetName: string, learnName: string, maxPpBonus = 0): void {
        const slots = this.entityMoves.get(entityId);
        if (!slots) return;
        const index = slots.findIndex(s => s.name === forgetName);
        if (index === -1) return;
        const move = getPMDMove(learnName);
        const bonus = maxPpBonus + (this.itemPpBonus.get(entityId) ?? 0);
        slots[index] = { name: learnName, currentPp: move.pp + bonus, maxPp: move.maxPp + bonus };
    }

    /** Track a newly learned move (level-up learning) without resetting PP. `maxPpBonus` as `replaceMove`'s. */
    addMove(entityId: string, moveName: string, maxPpBonus = 0): void {
        const slots = this.entityMoves.get(entityId);
        if (!slots || slots.some(s => s.name === moveName)) return;
        const move = getPMDMove(moveName);
        const bonus = maxPpBonus + (this.itemPpBonus.get(entityId) ?? 0);
        slots.push({ name: moveName, currentPp: move.pp + bonus, maxPp: move.maxPp + bonus });
    }

    /**
     * Put an entity's slots in a new order (`moveSlot`'s `order`: `order[i]`
     * is the slot the move now in slot `i` came from), so each move keeps
     * its own PP. A permutation that does not cover the slots is ignored.
     */
    reorder(entityId: string, order: readonly number[]): void {
        const slots = this.entityMoves.get(entityId);
        if (!slots || order.length !== slots.length) return;
        const next = order.map(old => slots[old]);
        if (next.some(slot => slot === undefined) || new Set(order).size !== order.length) return;
        this.entityMoves.set(entityId, next);
    }

    /** Remaining PP in slot order (quicksave snapshot, doc 09 §1). */
    snapshotPp(entityId: string): number[] | undefined {
        return this.entityMoves.get(entityId)?.map(s => s.currentPp);
    }

    /** Apply a saved PP snapshot (parallel to slot order), clamped to max. */
    applyPpSnapshot(entityId: string, pp: number[]): void {
        const slots = this.entityMoves.get(entityId);
        if (!slots) return;
        slots.forEach((slot, i) => {
            const saved = pp[i];
            if (typeof saved === 'number') {
                slot.currentPp = Math.max(0, Math.min(slot.maxPp, saved));
            }
        });
    }

    /**
     * A move rank's PP (doc 87 §3.3, §4): raise one slot's max PP by
     * `amount`, and its current PP by the same, so a rank-up mid-run never
     * reads as PP lost. A move the entity does not hold, or an amount of 0
     * or less, changes nothing.
     */
    raiseMaxPp(entityId: string, moveName: string, amount: number): void {
        if (!(amount > 0)) return;
        const slot = this.entityMoves.get(entityId)?.find(s => s.name === moveName);
        if (!slot) return;
        slot.maxPp += amount;
        slot.currentPp += amount;
    }

        /** PP-Zero Trap (doc 30 §1.2): empty one slot outright. */
    drainPP(entityId: string, moveName: string): void {
        const slot = this.entityMoves.get(entityId)?.find(s => s.name === moveName);
        if (slot) slot.currentPp = 0;
    }

    restorePP(entityId: string, moveName: string, amount: number): void {
        const slots = this.entityMoves.get(entityId);
        if (!slots) return;
        const slot = slots.find(s => s.name === moveName);
        if (slot) {
            slot.currentPp = Math.min(slot.maxPp, slot.currentPp + amount);
        }
    }

    /** `amount` PP back to every slot, none past its maximum (Chrono Veil, doc 88 §8 EX-6e). */
    restoreEachPP(entityId: string, amount: number): void {
        for (const slot of this.entityMoves.get(entityId) ?? []) {
            slot.currentPp = Math.min(slot.maxPp, slot.currentPp + amount);
        }
    }

    /**
     * Raise every slot to at least `fraction` of its max PP (revive
     * restores, doc 06 §3.4). Never lowers a slot that's already above.
     */
    restorePPFraction(entityId: string, fraction: number): void {
        const slots = this.entityMoves.get(entityId);
        if (!slots) return;
        for (const slot of slots) {
            const floor = Math.min(slot.maxPp, Math.ceil(slot.maxPp * fraction));
            slot.currentPp = Math.max(slot.currentPp, floor);
        }
    }

    restoreAllPP(entityId: string): void {
        const slots = this.entityMoves.get(entityId);
        if (!slots) return;
        for (const slot of slots) {
            slot.currentPp = slot.maxPp;
        }
    }

    removeEntity(entityId: string): void {
        this.entityMoves.delete(entityId);
        this.itemPpBonus.delete(entityId);
    }

    clear(): void {
        this.entityMoves.clear();
        this.itemPpBonus.clear();
    }
}
