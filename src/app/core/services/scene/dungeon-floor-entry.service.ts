import { Injectable, signal } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import { prefersReducedMotion } from '../../../shared/lib/motion/reduced-motion';

/** Scene-owned loading curtain, retained even if the HUD mounts after preload. */
@Injectable({ providedIn: 'root' })
export class DungeonFloorEntryService {
    readonly card = signal<{
        dungeonName: string;
        floor: number;
        revealing: boolean;
        fadeMs: number;
    } | null>(null);

    private startedAt = 0;
    private generation = 0;
    private cancelWait?: () => void;

    begin(dungeonName: string, floor: number): void {
        this.clear();
        this.startedAt = performance.now();
        this.card.set({
            dungeonName,
            floor,
            revealing: false,
            fadeMs: prefersReducedMotion()
                ? BALANCE.floorEntryReducedFadeMs
                : BALANCE.floorEntryFadeInMs,
        });
    }

    /** Called only once tiles, items and actors are ready. Loading counts toward the hold. */
    async reveal(showFloor: () => void): Promise<boolean> {
        const generation = this.generation;
        const card = this.card();
        if (!card) return false;
        const remaining = BALANCE.floorCardHoldMs - (performance.now() - this.startedAt);
        if (remaining > 0) await this.wait(remaining);
        if (generation !== this.generation) return false;
        showFloor();
        this.card.set({ ...card, revealing: true });
        await this.wait(card.fadeMs);
        if (generation !== this.generation) return false;
        this.card.set(null);
        return true;
    }

    clear(): void {
        this.generation++;
        this.cancelWait?.();
        this.card.set(null);
    }

    private wait(ms: number): Promise<void> {
        return new Promise(resolve => {
            const finish = () => {
                clearTimeout(timer);
                this.cancelWait = undefined;
                resolve();
            };
            const timer = setTimeout(finish, ms);
            this.cancelWait = finish;
        });
    }
}
