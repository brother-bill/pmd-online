import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    inject,
    computed,
} from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { AppEvents, EventBus } from '../../../events';
import { DungeonFloorEntryService } from '../../../../core/services/scene/dungeon-floor-entry.service';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system';

/** Loading title in design space. The scene owns its lifetime; the message log
 * remains the single screen-reader announcement through FLOOR_CARD. */
@Component({
    selector: 'app-dungeon-floor-card',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (card(); as text) {
            <div class="floor-card" aria-hidden="true"
                [class.revealing]="entry.card()?.revealing"
                [style.--floor-fade-ms]="entry.card()?.fadeMs + 'ms'">
                <span class="dungeon">{{ text.dungeon }}</span>
                <span class="floor">{{ text.floor }}</span>
            </div>
        }
    `,
    styles: [
        `
            :host {
                display: block;
                pointer-events: none;
            }

            .floor-card {
                position: absolute;
                inset: 0;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                gap: 10px;
                padding: 24px;
                background: #000;
                pointer-events: auto;
                text-align: center;
                z-index: 5;
                opacity: 1;
            }

            .floor-card.revealing {
                animation: floor-card-fade var(--floor-fade-ms) ease-out forwards;
            }

            .floor-card > span {
                color: #fff;
                line-height: 1;
                max-width: 100%;
                overflow-wrap: anywhere;
            }

            .dungeon {
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .floor {
                font-size: calc(22px * var(--ui-font-scale, 1));
                color: var(--pmd-gold-bright, #ffe08a);
            }

            @keyframes floor-card-fade {
                from { opacity: 1; }
                to { opacity: 0; }
            }
        `,
    ],
})
export class DungeonFloorCardComponent {
    private readonly trans = inject(TranslationService);
    private readonly store = inject(DungeonTurnStore);

    protected readonly entry = inject(DungeonFloorEntryService);
    protected readonly card = computed(() => {
        const data = this.entry.card();
        return data ? {
            dungeon: data.dungeonName,
            floor: this.trans.instant('story.dungeon.floorCard.floor', { floor: data.floor }),
        } : null;
    });

    constructor() {
        const onFloor = (data: { dungeonName: string; floor: number }) => this.show(data);
        EventBus.on(AppEvents.FLOOR_CARD, onFloor);
        inject(DestroyRef).onDestroy(() => {
            EventBus.off(AppEvents.FLOOR_CARD, onFloor);
        });
    }

    private show(data: { dungeonName: string; floor: number }): void {
        // The one announcement, into the log's existing live region.
        this.store.addMessage(
            this.trans.instant('story.dungeon.floorCard.announce', {
                dungeon: data.dungeonName,
                floor: data.floor,
            }) as string,
        );
    }
}
