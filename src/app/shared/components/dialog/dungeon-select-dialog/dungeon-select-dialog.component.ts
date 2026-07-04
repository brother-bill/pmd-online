import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import type { DungeonDef } from '../../../config/dungeon-registry';
import {
    DUNGEON_REGISTRY,
    dungeonLevel,
    rankBand,
} from '../../../config/dungeon-registry';
import { ProgressService } from '../../../../core/services/progress/progress.service';

interface DungeonRow {
    def: DungeonDef;
    unlocked: boolean;
    cleared: boolean;
    recommendedLevel: number;
    band: string;
}

/**
 * Dungeon-select list (doc 02 DoD): unlocked dungeons with recommended
 * level and rank band; locked entries greyed. Closes with the chosen
 * DungeonDef (or undefined on cancel).
 */
@Component({
    selector: 'app-dungeon-select-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="select-panel" role="dialog" aria-label="Choose a dungeon">
            <h2 class="title">Dungeon Gate</h2>
            <ul class="dungeon-list">
                @for (row of rows(); track row.def.id) {
                <li>
                    <button
                        type="button"
                        class="dungeon-row"
                        [class.locked]="!row.unlocked"
                        [disabled]="!row.unlocked"
                        (click)="choose(row)">
                        <span class="index">{{ row.def.index }}</span>
                        <span class="name">
                            {{ row.unlocked ? row.def.displayName : '???' }}
                        </span>
                        <span class="meta">
                            @if (row.unlocked) {
                            <span class="band">{{ row.band }}</span>
                            <span class="level">Lv ~{{ row.recommendedLevel }}</span>
                            @if (row.cleared) {
                            <span class="cleared" title="Cleared">★</span>
                            } } @else {
                            <span class="band">Locked</span>
                            }
                        </span>
                    </button>
                </li>
                }
            </ul>
        </div>
    `,
    styles: [
        `
            :host {
                display: block;
            }

            .select-panel {
                width: 440px;
                max-height: 70vh;
                display: flex;
                flex-direction: column;
                background: rgba(16, 24, 48, 0.97);
                border: 3px solid #f8f8f8;
                border-radius: 8px;
                padding: 12px;
                font-family: 'Pokemon-MD', sans-serif;
                color: white;
            }

            .title {
                margin: 0 0 8px;
                font-size: calc(18px * var(--ui-font-scale, 1));
                text-align: center;
            }

            .dungeon-list {
                list-style: none;
                margin: 0;
                padding: 0;
                overflow-y: auto;
            }

            .dungeon-row {
                width: 100%;
                display: flex;
                align-items: center;
                gap: 10px;
                background: rgba(255, 255, 255, 0.08);
                border: 1px solid rgba(255, 255, 255, 0.25);
                border-radius: 4px;
                color: inherit;
                font: inherit;
                font-size: calc(13px * var(--ui-font-scale, 1));
                padding: 6px 10px;
                margin-bottom: 4px;
                cursor: pointer;
                text-align: left;
            }

            .dungeon-row:hover:not(:disabled) {
                background: rgba(255, 255, 255, 0.2);
            }

            .dungeon-row.locked {
                opacity: 0.45;
                cursor: not-allowed;
            }

            .index {
                width: 2.2em;
                opacity: 0.7;
            }

            .name {
                flex: 1;
            }

            .meta {
                display: flex;
                gap: 8px;
                align-items: center;
            }

            .band {
                font-size: calc(11px * var(--ui-font-scale, 1));
                opacity: 0.8;
            }

            .level {
                color: #80d8ff;
            }

            .cleared {
                color: #ffd54f;
            }
        `,
    ],
})
export class DungeonSelectDialogComponent {
    private readonly dialogRef = inject<DialogRef<DungeonDef | undefined>>(DialogRef);
    private readonly progress = inject(ProgressService);

    protected readonly rows = computed<DungeonRow[]>(() =>
        DUNGEON_REGISTRY.map(def => ({
            def,
            unlocked: this.progress.isUnlocked(def.index),
            cleared: this.progress.isCleared(def.id),
            recommendedLevel: dungeonLevel(def.index),
            band: rankBand(def.index),
        })),
    );

    protected choose(row: DungeonRow): void {
        if (!row.unlocked) return;
        this.dialogRef.close(row.def);
    }
}
