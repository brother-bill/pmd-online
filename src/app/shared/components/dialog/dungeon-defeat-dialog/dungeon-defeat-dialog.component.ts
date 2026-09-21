import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { AccordionGroup, AccordionPanel, AccordionTrigger } from '@angular/aria/accordion';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system/dungeon-turn.store';
import { BALANCE } from '../../../config/balance.config';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { translateLine } from '../../../lib/dungeon/turn-system/log-line';
import type { TurnMessage } from '../../../lib/dungeon/turn-system/entity-types';

/** Frozen final-turn evidence, using the shared dialog keyboard/gamepad bridge. */
@Component({
    selector: 'app-dungeon-defeat-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent, AccordionGroup, AccordionPanel, AccordionTrigger],
    template: `
        <app-pmd-dialog-frame [label]="t('story.dungeon.defeat.title')">
            <h2 class="title" id="defeat-title">{{ headline() }}</h2>
            <p id="defeat-status">
                @if (cause; as hit) {
                    {{ t('story.dungeon.defeat.health', { hp: hit.hpBefore, max: hit.maxHp }) }}
                    {{ t('story.dungeon.defeat.status', { status: statusText() }) }}
                }
                {{ t('story.dungeon.defeat.floor', { floor: floor }) }}
            </p>
            @if (messages.length) {
                <div ngAccordionGroup>
                    <h3>
                        <button type="button" class="pmd-button" ngAccordionTrigger
                            [panel]="logPanel" [(expanded)]="expanded">
                            {{ t('story.dungeon.defeat.log') }}
                        </button>
                    </h3>
                    <div ngAccordionPanel #logPanel="ngAccordionPanel">
                        @if (expanded()) {
                            <ol class="log-lines" [attr.aria-label]="t('story.dungeon.defeat.log')"
                                [attr.start]="page() * pageSize + 1" aria-live="polite">
                                @for (line of pageLines(); track $index) {
                                    <li>{{ t('story.dungeon.defeat.turn', { turn: line.turn }) }} {{ logText(line) }}</li>
                                }
                            </ol>
                            <div class="pages">
                                <button type="button" class="pmd-button" [disabled]="page() === 0"
                                    (click)="changePage(-1)">{{ t('story.dungeon.defeat.older') }}</button>
                                <span role="status">{{ t('story.dungeon.defeat.page', { page: page() + 1, total: pageCount }) }}</span>
                                <button type="button" class="pmd-button" [disabled]="page() === pageCount - 1"
                                    (click)="changePage(1)">{{ t('story.dungeon.defeat.newer') }}</button>
                            </div>
                        }
                    </div>
                </div>
            }
            <div pmdDialogFooter class="actions">
                <button type="button" class="pmd-button" (click)="dialogRef.close(true)">
                    {{ t('story.dungeon.defeat.return') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [`
        app-pmd-dialog-frame { width: 480px; }
        .title { font-size: calc(20px * var(--ui-font-scale, 1)); color: #ffb3ad; margin: 0 0 12px; }
        p, .log-lines, .pages { font-size: calc(13px * var(--ui-font-scale, 1)); line-height: 1.3; }
        h3 { margin: 12px 0; }
        .log-lines { padding-left: 24px; overflow-wrap: anywhere; }
        .log-lines li { margin-bottom: 8px; }
        .pages, .actions { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
        .actions { justify-content: flex-end; }
    `],
})
export class DungeonDefeatDialogComponent {
    protected readonly dialogRef = inject<DialogRef<boolean>>(DialogRef);
    private readonly store = inject(DungeonTurnStore);
    private readonly trans = inject(TranslationService);
    protected readonly cause = this.store.fatalDamage();
    protected readonly floor = this.store.floorNumber();
    protected readonly messages = this.store.defeatMessages();
    protected readonly pageSize = BALANCE.defeatLogPageSize;
    protected readonly pageCount = Math.ceil(this.messages.length / this.pageSize);
    protected readonly page = signal(Math.max(0, this.pageCount - 1));
    protected readonly expanded = signal(false);
    protected readonly pageLines = computed(() => this.messages.slice(
        this.page() * this.pageSize, (this.page() + 1) * this.pageSize,
    ));

    protected headline(): string {
        const hit = this.cause;
        if (!hit) return this.t('story.dungeon.defeat.title');
        return hit.move
            ? this.t('story.dungeon.defeat.attack', { source: hit.source, move: hit.move, damage: hit.damage })
            : this.t('story.dungeon.defeat.damage', { source: hit.source, damage: hit.damage });
    }

    protected statusText(): string {
        return this.cause?.statuses.join(', ') || this.t('story.dungeon.defeat.no-status');
    }

    protected changePage(delta: number): void {
        this.page.update(page => Math.max(0, Math.min(this.pageCount - 1, page + delta)));
    }

    protected t(key: string, params?: Record<string, unknown>): string {
        return String(this.trans.instant(key, params));
    }

    /** A frozen log line, translated at render (doc 30 §1.7). */
    protected logText(line: TurnMessage): string {
        return translateLine(line, (key, params) => this.t(key, params));
    }
}
