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

    /**
     * Register an entity's moves. `maxPpBonus` (the Multitalent IQ skill, doc 16)
     * raises every slot's max PP and starts it topped off at the new maximum.
     */
    initEntity(entityId: string, moveNames: string[], maxPpBonus = 0): void {
        const slots: MoveSlot[] = moveNames.map(name => {
            const move = getPMDMove(name);
            return {
                name,
                currentPp: move.pp + maxPpBonus,
                maxPp: move.maxPp + maxPpBonus,
            };
        });
        this.entityMoves.set(entityId, slots);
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

    /** Swap a forgotten move's slot for a newly learned one (keep-4 flow). */
    replaceMove(entityId: string, forgetName: string, learnName: string): void {
        const slots = this.entityMoves.get(entityId);
        if (!slots) return;
        const index = slots.findIndex(s => s.name === forgetName);
        if (index === -1) return;
        const move = getPMDMove(learnName);
        slots[index] = { name: learnName, currentPp: move.pp, maxPp: move.maxPp };
    }

    /** Track a newly learned move (level-up learning) without resetting PP. */
    addMove(entityId: string, moveName: string): void {
        const slots = this.entityMoves.get(entityId);
        if (!slots || slots.some(s => s.name === moveName)) return;
        const move = getPMDMove(moveName);
        slots.push({ name: moveName, currentPp: move.pp, maxPp: move.maxPp });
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
    }

    clear(): void {
        this.entityMoves.clear();
    }
}
