import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    inject,
} from '@angular/core';
import { AppEvents, EventBus } from '../../../events';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system';

/**
 * The floor card's announcement: one line into the message log's live region
 * per staged floor (FLOOR_CARD). The card itself, black with the dungeon and
 * floor, is the loading curtain's (`SceneLoadingCurtainComponent`, doc 66),
 * which every scene handoff shares; it hides its title from screen readers
 * on a floor because this line already says it.
 */
@Component({
    selector: 'app-dungeon-floor-card',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: '',
})
export class DungeonFloorCardComponent {
    private readonly store = inject(DungeonTurnStore);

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
            'story.dungeon.floorCard.announce',
            { dungeon: data.dungeonName, floor: data.floor },
        );
    }
}
