import { Injectable, inject, isDevMode } from '@angular/core';
import { generateDailyBoard } from '@singularity/pmd-contracts';
import type { Mission } from '@singularity/pmd-contracts';
// Import the store file directly — the turn-system barrel pulls Phaser in,
// which breaks jsdom unit suites that (transitively) import AppComponent.
import { DungeonTurnStore } from '../../../shared/lib/dungeon/turn-system/dungeon-turn.store';
import { SaveService } from '../save/save.service';
import { ProgressService } from '../progress/progress.service';
import { DungeonRunService } from '../dungeon-run/dungeon-run.service';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { DatabaseService } from '../database/database.service';
import type { PmdRunState } from '../database/database.service';
import { AssetService } from '../asset.service';

/**
 * Dev-only e2e hook (design doc 11 §1): `window.__pmdTestApi` exposes game
 * state so Playwright asserts real state instead of pixel-guessing, plus a
 * few setup shortcuts (e.g. completing the quiz without 16 clicks).
 * Never installed in production builds.
 */
@Injectable({ providedIn: 'root' })
export class TestApiService {
    private readonly store = inject(DungeonTurnStore);
    private readonly save = inject(SaveService);
    private readonly progress = inject(ProgressService);
    private readonly run = inject(DungeonRunService);
    private readonly db = inject(DatabaseService);
    private readonly assets = inject(AssetService);

    install(): void {
        if (!isDevMode()) return;

        (window as unknown as { __pmdTestApi?: unknown }).__pmdTestApi = {
            // ─── read: live dungeon state ───
            dungeonState: () => ({
                dungeonActive: this.store.dungeonActive(),
                floorNumber: this.store.floorNumber(),
                endReason: this.store.endReason(),
                belly: this.store.belly(),
                inventory: this.store.inventory(),
                messages: this.store.messages().slice(-10).map(m => m.text),
                player: this.store.playerEntity() ?? null,
                enemyCount: this.store.enemyCount(),
            }),
            runState: () => ({
                dungeonId: this.run.dungeon()?.id ?? null,
                onBossFloor: this.run.onBossFloor(),
                runSeed: this.run.isActive() ? this.run.runSeed() : null,
            }),

            // ─── read: persistence ───
            getProfile: () => this.save.getProfile(),
            getRoster: () => this.save.getRoster(),
            getBag: () => this.save.getBag(),
            getMissions: () => this.save.getMissions(),
            isQuizCompleted: () => this.save.isQuizCompleted(),
            highestUnlockedIndex: () => this.progress.highestUnlockedIndex(),

            // ─── setup shortcuts (deterministic e2e arrangement) ───
            completeQuiz: (nature: string, starter: string) =>
                this.save.completeQuiz(nature, starter),
            earnMoney: (amount: number) => this.save.earnMoney(amount),
            addToBag: (itemId: string, qty: number) => this.save.addToBag(itemId, qty),
            acceptMission: (mission: Mission) => this.save.acceptMission(mission),
            todaysBoard: () => generateDailyBoard(new Date().toISOString().slice(0, 10)),
            startRun: (dungeonId: string, seed?: number) => {
                const def = getDungeonById(dungeonId);
                if (!def) return false;
                this.run.startRun(def, seed);
                return true;
            },

            /** Asset reachability probe — canvas e2e skips when the CDN is down. */
            assetUrl: (path: string) => this.assets.getAssetUrl(path),

            // ─── run-state quicksave (doc 05 §4) ───
            getRunState: () => this.db.getRunState(),
            saveRunState: (state: Omit<PmdRunState, 'id' | 'updatedAt'>) =>
                this.db.saveRunState(state),
            clearRunState: () => this.db.clearRunState(),
        };
    }
}
