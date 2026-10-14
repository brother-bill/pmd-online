import type { TutorialTipId } from '../../../config/tutorial-lines';

/** Scene-owned observations; enemiesNear counts living enemies within DANGER_RANGE_TILES. */
export interface TutorialSnapshot {
    turn: number;
    leaderLevel: number;
    enemiesNear: number;
    belly: number;
    bellyMax: number;
    hpRatio: number;
    floor: number;
    onStairsRoom: boolean;
}

/** Simultaneous candidates always use this order, regardless of callback order. */
const TIP_PRIORITY = [
    'turns', 'enemy-near', 'levels', 'belly', 'oran', 'reviver', 'coop', 'journal',
] as const satisfies readonly TutorialTipId[];

/** One instance per run. No scene, event bus, clock or gameplay state is mutated. */
export class TutorialCoach {
    private readonly pending = new Set<TutorialTipId>();
    private readonly fired = new Set<TutorialTipId>();
    private turn: number | null = null;
    private emittedTurn: number | null = null;
    private leaderLevel: number | null = null;
    private floor: number | null = null;
    private enemyTurn: number | null = null;
    private fightResolved = false;

    observe(snapshot: TutorialSnapshot): void {
        this.turn = snapshot.turn;
        if (this.floor !== snapshot.floor) this.queue('turns');
        this.floor = snapshot.floor;

        if (this.leaderLevel !== null && snapshot.leaderLevel > this.leaderLevel) this.queue('levels');
        this.leaderLevel = snapshot.leaderLevel;

        if (snapshot.enemiesNear > 0) {
            this.queue('enemy-near');
            if (!this.fightResolved) this.enemyTurn = snapshot.turn;
        } else if (this.enemyTurn !== null) {
            this.fightResolved = true;
        }
        // A clear observed again during the fight's turn cannot speak until the next turn.
        if (this.fightResolved && this.enemyTurn !== null && snapshot.turn > this.enemyTurn) {
            this.queue('coop');
        }
        if (snapshot.onStairsRoom) this.queue('journal');
    }

    pickedUp(itemKey: string): void {
        switch (itemKey) {
            case 'apple_red': this.queue('belly'); break;
            case 'oran_berry': this.queue('oran'); break;
            case 'reviver_seed': this.queue('reviver'); break;
        }
    }

    /** Drains one candidate only when an observed turn has an unused speaking slot. */
    next(): TutorialTipId | null {
        if (this.turn === null || this.emittedTurn === this.turn) return null;
        const tip = TIP_PRIORITY.find(id => this.pending.has(id));
        if (!tip) return null;
        this.pending.delete(tip);
        this.fired.add(tip);
        this.emittedTurn = this.turn;
        return tip;
    }

    /** A detached record in emission order, suitable for the scene's test API. */
    firedTips(): readonly TutorialTipId[] {
        return [...this.fired];
    }

    private queue(tip: TutorialTipId): void {
        if (!this.fired.has(tip)) this.pending.add(tip);
    }
}
