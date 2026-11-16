import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { AccordionGroup, AccordionPanel, AccordionTrigger } from '@angular/aria/accordion';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonTurnStore } from '../../../lib/turn-system/dungeon-turn.store';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { DungeonLogPagesComponent } from './dungeon-log-pages.component';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/** Frozen final-turn evidence, using the shared dialog keyboard/gamepad bridge. */
@Component({
    selector: 'app-dungeon-defeat-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent, AccordionGroup, AccordionPanel, AccordionTrigger, DungeonLogPagesComponent],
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
                        <button type="button" libGameBtn variant="secondary" ngAccordionTrigger
                            [panel]="logPanel" [(expanded)]="expanded">
                            {{ t('story.dungeon.defeat.log') }}
                        </button>
                    </h3>
                    <div ngAccordionPanel #logPanel="ngAccordionPanel">
                        @if (expanded()) {
                            <app-dungeon-log-pages [lines]="messages" [pageSize]="pageSize"
                                [label]="t('story.dungeon.defeat.log')" />
                        }
                    </div>
                </div>
            }
            <div pmdDialogFooter class="actions">
                <button type="button" libGameBtn variant="secondary" (click)="dialogRef.close(true)">
                    {{ t('story.dungeon.defeat.return') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [`
        app-pmd-dialog-frame { width: 480px; }
        .title { font-size: calc(20px * var(--ui-font-scale, 1)); color: #ffb3ad; margin: 0 0 12px; }
        p { font-size: calc(13px * var(--ui-font-scale, 1)); line-height: 1.3; }
        h3 { margin: 12px 0; }
        .actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; }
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
    protected readonly expanded = signal(false);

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

    protected t(key: string, params?: Record<string, unknown>): string {
        return String(this.trans.instant(key, params));
    }
}
