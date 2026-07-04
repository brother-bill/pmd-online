import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { generateDailyBoard } from '@singularity/pmd-contracts';
import type { Mission } from '@singularity/pmd-contracts';
import { getDungeonById } from '../../../config/dungeon-registry';
import { SaveService } from '../../../../core/services/save/save.service';
import type { PmdMissionDoc } from '../../../../core/services/database/database.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { StoryTextDialogComponent } from '../story-text-dialog/story-text-dialog.component';
import type { StoryTextData } from '../story-text-dialog/story-text-dialog.component';

/**
 * Bulletin board (doc 08 §2). The daily tab renders the seeded shared
 * board (same rotation for every player); accepting missions and rescue
 * jobs arrive with M6/M8.
 */
@Component({
    selector: 'app-bulletin-board-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="panel" role="dialog" aria-label="Bulletin board">
            <h2 class="title">Bulletin Board</h2>
            <div class="tabs" role="tablist">
                @for (t of tabs; track t.key) {
                <button
                    type="button"
                    role="tab"
                    class="tab"
                    [attr.aria-selected]="tab() === t.key"
                    [class.active]="tab() === t.key"
                    (click)="tab.set(t.key)">
                    {{ t.label }}
                </button>
                }
            </div>
            @if (tab() === 'daily') {
            <ul class="missions">
                @for (mission of missions(); track mission.id) {
                <li class="mission">
                    <span class="mission-title">
                        {{ missionTitle(mission) }}
                    </span>
                    <span class="mission-detail">
                        {{ dungeonName(mission.dungeonId) }} · B{{ mission.targetFloor }}F ·
                        {{ '★'.repeat(mission.difficulty) }} · {{ mission.reward.money }}P +
                        {{ mission.reward.rp }} RP
                    </span>
                    <span class="mission-actions">
                        @if (acceptedIds().has(mission.id)) {
                        <span class="taken">Accepted</span>
                        } @else {
                        <button
                            type="button"
                            class="action"
                            [attr.aria-label]="'Accept mission ' + missionTitle(mission)"
                            (click)="accept(mission)">
                            Accept
                        </button>
                        }
                    </span>
                </li>
                }
            </ul>
            } @else if (tab() === 'accepted') {
            <ul class="missions">
                @for (doc of accepted(); track doc.id) {
                <li class="mission">
                    <span class="mission-title">{{ missionTitle(asMission(doc)) }}</span>
                    <span class="mission-detail">
                        {{ dungeonName(asMission(doc).dungeonId) }} · B{{ asMission(doc).targetFloor }}F ·
                        {{ asMission(doc).reward.money }}P + {{ asMission(doc).reward.rp }} RP
                    </span>
                    <span class="mission-actions">
                        @if (doc.status === 'completed') {
                        <button
                            type="button"
                            class="action claim"
                            [attr.aria-label]="'Claim reward for ' + missionTitle(asMission(doc))"
                            (click)="claim(doc)">
                            Claim
                        </button>
                        } @else {
                        <button
                            type="button"
                            class="action"
                            [attr.aria-label]="'Abandon ' + missionTitle(asMission(doc))"
                            (click)="abandon(doc)">
                            Abandon
                        </button>
                        }
                    </span>
                </li>
                } @empty {
                <li class="mission">You haven't accepted any missions.</li>
                }
            </ul>
            } @else {
            <p class="empty">No rescue jobs posted yet. Fallen teams will appear here.</p>
            }
            @if (notice()) {
            <p class="notice" role="status">{{ notice() }}</p>
            }
            <button type="button" class="action close" (click)="dialogRef.close()">Close</button>
        </div>
    `,
    styles: [
        `
            .panel {
                width: 420px;
                background: rgba(16, 24, 48, 0.97);
                border: 3px solid #f8f8f8;
                border-radius: 8px;
                padding: 14px;
                font-family: 'Pokemon-MD', sans-serif;
                color: white;
                display: flex;
                flex-direction: column;
            }

            .title {
                margin: 0 0 8px;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .tabs {
                display: flex;
                gap: 4px;
                margin-bottom: 8px;
            }

            .tab {
                flex: 1;
                background: rgba(255, 255, 255, 0.08);
                border: 1px solid rgba(255, 255, 255, 0.3);
                border-radius: 4px 4px 0 0;
                color: inherit;
                font: inherit;
                font-size: calc(12px * var(--ui-font-scale, 1));
                padding: 4px;
                cursor: pointer;
            }

            .tab.active {
                background: rgba(255, 255, 255, 0.25);
            }

            .missions {
                list-style: none;
                margin: 0;
                padding: 0;
                overflow-y: auto;
                max-height: 50vh;
            }

            .mission {
                display: flex;
                flex-direction: column;
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: 4px;
                padding: 6px 8px;
                margin-bottom: 4px;
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .mission-detail {
                font-size: calc(10px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }

            .mission-actions {
                margin-top: 4px;
                display: flex;
                gap: 6px;
                align-items: center;
            }

            .taken {
                font-size: calc(10px * var(--ui-font-scale, 1));
                color: #a5d6a7;
            }

            .action {
                background: rgba(255, 255, 255, 0.12);
                border: 1px solid rgba(255, 255, 255, 0.35);
                border-radius: 4px;
                color: inherit;
                font: inherit;
                font-size: calc(10px * var(--ui-font-scale, 1));
                padding: 2px 10px;
                cursor: pointer;
                align-self: flex-start;
            }

            .action:hover {
                background: rgba(255, 255, 255, 0.25);
            }

            .action.claim {
                border-color: #ffd54f;
                color: #ffd54f;
            }

            .notice {
                margin: 8px 0 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }

            .empty {
                min-height: 80px;
                margin: 0;
                font-size: calc(13px * var(--ui-font-scale, 1));
                opacity: 0.75;
                line-height: 1.5;
            }

            .action.close {
                margin-top: 10px;
                align-self: flex-end;
                background: rgba(255, 255, 255, 0.12);
                border: 1px solid rgba(255, 255, 255, 0.35);
                border-radius: 4px;
                color: inherit;
                font: inherit;
                padding: 4px 14px;
                cursor: pointer;
            }
        `,
    ],
})
export class BulletinBoardDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly save = inject(SaveService);
    private readonly dialogService = inject(DialogService);
    protected readonly tabs = [
        { key: 'daily' as const, label: 'Daily' },
        { key: 'rescue' as const, label: 'Rescues' },
        { key: 'accepted' as const, label: 'Accepted' },
    ];
    protected readonly tab = signal<'daily' | 'rescue' | 'accepted'>('daily');
    /** Same seeded board the server generates (doc 05 §2 offline fallback). */
    protected readonly missions = signal<Mission[]>(
        generateDailyBoard(new Date().toISOString().slice(0, 10)),
    );

    protected readonly accepted = signal<PmdMissionDoc[]>([]);
    protected readonly acceptedIds = signal<ReadonlySet<string>>(new Set());
    protected readonly notice = signal('');

    constructor() {
        void this.refresh();
    }

    protected asMission(doc: PmdMissionDoc): Mission {
        return doc.missionJson as unknown as Mission;
    }

    protected async accept(mission: Mission): Promise<void> {
        const result = await this.save.acceptMission(mission);
        this.notice.set(
            result === 'accepted'
                ? 'Mission accepted! Objectives appear on the target floor.'
                : result === 'full'
                  ? 'You already carry 8 missions — finish or abandon one first.'
                  : 'Already accepted.',
        );
        await this.refresh();
    }

    protected async abandon(doc: PmdMissionDoc): Promise<void> {
        await this.save.abandonMission(doc.id);
        this.notice.set('Mission abandoned.');
        await this.refresh();
    }

    /** Turn-in (doc 04): rewards + RP; rank-ups celebrate right here. */
    protected async claim(doc: PmdMissionDoc): Promise<void> {
        if (doc.status !== 'completed') return;
        const mission = this.asMission(doc);
        await this.save.setMissionStatus(doc.id, 'claimed');
        await this.save.earnMoney(mission.reward.money);
        if (mission.reward.item) {
            await this.save.addToBag(mission.reward.item, 1);
        }
        const { crossed } = await this.save.awardRp(mission.reward.rp);
        this.notice.set(`Claimed ${mission.reward.money}P + ${mission.reward.rp} RP!`);
        await this.refresh();

        for (const tier of crossed) {
            this.dialogService.open<StoryTextDialogComponent, StoryTextData>(
                StoryTextDialogComponent,
                {
                    data: {
                        lines: [
                            'Congratulations! Your team ranked up!',
                            `${tier.badge} You are now a ${tier.name} Rank rescue team!`,
                            tier.rewardMoney > 0
                                ? `Tier reward: ${tier.rewardMoney} Poké! Bag expanded to ${tier.bagSlots} slots.`
                                : `Bag expanded to ${tier.bagSlots} slots.`,
                        ],
                    },
                },
            );
        }
    }

    private async refresh(): Promise<void> {
        const missions = await this.save.getMissions();
        this.accepted.set(missions.filter(m => m.status !== 'claimed'));
        this.acceptedIds.set(new Set(missions.map(m => m.id)));
    }

    protected dungeonName(id: string): string {
        return getDungeonById(id)?.displayName ?? id;
    }

    protected missionTitle(mission: Mission): string {
        switch (mission.type) {
            case 'rescue':
                return `${mission.client}: "Please rescue ${mission.target}!"`;
            case 'defeat-outlaw':
                return `WANTED: ${mission.target}`;
            case 'find-item':
                return `${mission.client}: "Find my ${mission.target}!"`;
            case 'deliver-item':
                return `${mission.client}: "Deliver a ${mission.target}!"`;
            case 'escort':
                return `${mission.client}: "Escort me, please!"`;
        }
    }
}
