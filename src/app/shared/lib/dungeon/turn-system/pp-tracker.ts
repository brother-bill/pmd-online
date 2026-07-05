import { getPMDMove } from '../../pokemon-data';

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

    initEntity(entityId: string, moveNames: string[]): void {
        const slots: MoveSlot[] = moveNames.map(name => {
            const move = getPMDMove(name);
            return { name, currentPp: move.pp, maxPp: move.maxPp };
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

    restorePP(entityId: string, moveName: string, amount: number): void {
        const slots = this.entityMoves.get(entityId);
        if (!slots) return;
        const slot = slots.find(s => s.name === moveName);
        if (slot) {
            slot.currentPp = Math.min(slot.maxPp, slot.currentPp + amount);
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
