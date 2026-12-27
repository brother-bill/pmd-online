import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import {
    LibGameButtonDirective,
    LibRovingToolbarDirective,
    LibRovingToolbarItemDirective,
} from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { itemNameText } from '../../../../shared/lib/items/item-name';
import { secondaryTerrainFor } from '../../config/secondary-terrain.config';
import { DungeonTurnStore } from '../../lib/turn-system';
import { entityName } from '../../lib/turn-system/log-ref';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { DungeonMinimapComponent } from '../hud/dungeon-minimap.component';

type BandPage = 'map' | 'team' | 'bag';

const PAGES: readonly { readonly page: BandPage; readonly labelKey: string }[] = [
    { page: 'map', labelKey: 'set_out.view.map' },
    { page: 'team', labelKey: 'story.party.menu.title' },
    { page: 'bag', labelKey: 'dungeon.hud.items.bag' },
];

/**
 * What stands in the band under the picture on a phone held upright while
 * the log is hidden: the map, the team or the bag, one at a time. A preview
 * (`upright-layout.ts`, Dev tools), to look at rather than a second menu: the
 * map walks as the HUD's does, the other two only say what is there.
 *
 * Screen space, a canvas sibling: one font size off `--ui-magnification`,
 * every other length in `em` off it (ui-scale.config.ts).
 */
@Component({
    selector: 'app-dungeon-band-panel',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [DungeonMinimapComponent, LibGameButtonDirective, LibRovingToolbarDirective, LibRovingToolbarItemDirective],
    template: `
        @if (store.dungeonActive() && !store.cutsceneActive()) {
        <section class="band" [attr.aria-label]="t(label())" data-screen-notice-avoid>
            <div class="inner">
            <div class="tabs" libRovingToolbar [attr.aria-label]="t('dungeon.hud.side.aria')">
                @for (tab of pages; track tab.page) {
                <button type="button" libGameBtn variant="secondary" class="tab" libRovingToolbarItem
                    [attr.aria-pressed]="page() === tab.page"
                    (click)="page.set(tab.page)">{{ t(tab.labelKey) }}</button>
                }
            </div>
            @switch (page()) {
            @case ('map') {
            <app-dungeon-minimap class="map" size="large" [secondaryTerrain]="terrain()" (walk)="store.requestMapWalk($event)" />
            }
            @case ('team') {
            <ul class="rows">
                @for (member of team(); track member.id) {
                <li class="row"><span>{{ nameOf(member) }}</span><span>{{ t('dungeon.hud.level', { level: member.stats.level }) }}</span><span>{{ member.stats.hp }}/{{ member.stats.maxHp }}</span></li>
                }
            </ul>
            }
            @case ('bag') {
            <ul class="rows">
                @for (stack of store.inventory(); track $index) {
                <li class="row"><span>{{ itemName(stack.itemKey) }}</span><span>{{ stack.count }}</span></li>
                }
            </ul>
            }
            }
            </div>
        </section>
        }
    `,
    styles: [
        `
            @use '../hud/dungeon-hud-chrome' as chrome;

            :host {
                font-size: max(12px, calc(12px * var(--ui-magnification, 3)));
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
            }

            /* Between the picture (and the row, where that stands under it)
               and the deck's first control (phaser-game.component.scss). */
            .band {
                @include chrome.panel-frame;
                position: fixed;
                z-index: var(--pmd-z-dock);
                top: calc(100vw / var(--pmd-game-aspect, 1.78) + var(--pmd-touch-band-gap, var(--pmd-touch-shoulder-h, 64px)) + 8px);
                right: 8px;
                bottom: var(--pmd-upright-foot, 300px);
                left: 8px;
                padding: 0.4em;
                overflow: hidden;
                container-type: size;
            }

            .inner {
                display: flex;
                flex-direction: column;
                gap: 0.4em;
                height: 100%;
            }

            .tabs {
                display: flex;
                flex: none;
                gap: 0.4em;
            }

            .tab {
                flex: 1 1 0;
                min-height: 44px;
                font-size: 1em;
                line-height: 1.2;
            }

            .map {
                flex: 1 1 auto;
                display: flex;
                align-items: center;
                justify-content: center;
                min-height: 0;
                overflow: hidden;
            }

            /* The map is one bitmap of the whole floor: as large as the band
               leaves room for under the buttons (44px, the gaps, the plate). */
            :host ::ng-deep .minimap-canvas {
                width: auto;
                height: auto;
                max-width: calc(100cqw - 20px);
                max-height: calc(100cqh - 44px - 0.4em - 16px);
            }

            /* The lowest band stands its buttons beside the map instead. */
            @container (max-height: 180px) {
                .inner {
                    flex-direction: row;
                }

                .tabs {
                    flex-direction: column;
                    width: 5.5em;
                }

                .tab {
                    flex: none;
                }

                :host ::ng-deep .minimap-canvas {
                    max-width: calc(100cqw - 5.9em - 20px);
                    max-height: calc(100cqh - 16px);
                }
            }

            .rows {
                flex: 1 1 auto;
                min-height: 0;
                margin: 0;
                padding: 0.2em 0.4em;
                overflow-y: auto;
                list-style: none;
                line-height: 1.3;
            }

            .row {
                display: flex;
                gap: 1em;
                padding-block: 0.2em;
            }

            .row > :first-child {
                flex: 1 1 auto;
            }
        `,
    ],
})
export class DungeonBandPanelComponent {
    protected readonly store = inject(DungeonTurnStore);
    private readonly run = inject(DungeonRunService);
    private readonly trans = inject(TranslationService);

    protected readonly pages = PAGES;
    protected readonly page = signal<BandPage>('map');
    protected readonly label = computed(() => PAGES.find(tab => tab.page === this.page())!.labelKey);
    protected readonly terrain = computed(() => secondaryTerrainFor(this.run.floorTileset(this.store.floorNumber())));
    protected readonly team = computed(() => this.store.entities().filter(body => body.isPlayer || body.isAlly));

    protected readonly nameOf = entityName;

    protected itemName(itemKey: string): string {
        return itemNameText(itemKey, (key, params) => this.t(key, params));
    }

    protected t(key: string, params?: Record<string, unknown>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
