import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { AssetService } from '../../../../core/services/asset.service';
import { DungeonTurnStore, STATUS_META } from '../../../lib/dungeon/turn-system';
import type { StatusType } from '../../../lib/dungeon/turn-system';
import { DungeonHudMeterComponent } from './dungeon-hud-meter.component';

@Component({
    selector: 'app-dungeon-status-panel',
    standalone: true,
    imports: [DungeonHudMeterComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <!-- Layout A (#3114 concept): one card family down the left edge.
             The leader card leads with the floor plate, then the vitals;
             every ally is a smaller card of the SAME frame under it. No
             number sits on a coloured fill: HP and belly read beside their
             bars, white on the panel. -->
        <section class="card leader-card">
            <header class="card-head">
                <span class="floor-plate">B{{ store.floorNumber() }}F</span>
                @if (store.currentWeather(); as weather) {
                <span class="chip weather-chip"><span class="chip-key">Sky</span> {{ weather }}</span>
                }
            </header>
            <div class="who">
                <span class="name">{{ player()?.speciesName }}</span>
                @if (player()?.megaForme) {<span class="tag mega-tag" [title]="t('dungeon.hud.mega_evolved')">MEGA</span>}
                @if (player()?.stats?.levelCap !== undefined) {<span class="tag cap-tag">{{ t('dungeon.hud.level_capped') }}</span>}
                <span class="level">Lv {{ player()?.stats?.level }}</span>
            </div>
            <app-dungeon-hud-meter
                key="HP"
                [value]="player()?.stats?.hp ?? 0"
                [max]="player()?.stats?.maxHp ?? 0"
                [label]="'HP ' + (player()?.stats?.hp ?? 0) + ' of ' + (player()?.stats?.maxHp ?? 0)" />
            <app-dungeon-hud-meter
                key="Belly"
                kind="belly"
                [value]="store.belly()"
                [max]="store.maxBelly()"
                [label]="'Belly ' + store.belly() + ' of ' + store.maxBelly()" />
            @if (playerStatuses().length > 0) {
            <ul class="chips" [attr.aria-label]="'Status conditions'">
                @for (status of playerStatuses(); track status.type) {
                <li class="chip status-chip">
                    <span class="status-icon"><img [src]="statusIconUrl(status.type)" alt="" /></span>
                    {{ statusLabel(status.type) }}
                </li>
                }
            </ul>
            }
        </section>
        @for (ally of store.allyEntities(); track ally.id) {
        <section class="card team-card">
            <div class="who">
                @if (ally.isShiny) {<span [title]="t('dungeon.hud.shiny')">✨</span>}
                <span class="name">{{ ally.speciesName }}</span>
                @if (ally.megaForme) {<span class="tag mega-tag" [title]="t('dungeon.hud.mega_evolved')">MEGA</span>}
                @if (ally.stats.levelCap !== undefined) {<span class="tag cap-tag">{{ t('dungeon.hud.level_capped') }}</span>}
                <span class="level">Lv {{ ally.stats.level }}</span>
            </div>
            <app-dungeon-hud-meter
                key="HP"
                [value]="ally.stats.hp"
                [max]="ally.stats.maxHp"
                [label]="ally.speciesName + ': ' + ally.stats.hp + ' of ' + ally.stats.maxHp + ' HP'" />
        </section>
        }
    `,
    styles: [
        `
            /* Design space: raw 1920x1080 px, fonts x --ui-font-scale. The
               --dhud-* tokens are declared once on app-dungeon-hud-overlay
               and every HUD panel reads them, so the family is one frame. */
            :host {
                display: flex;
                flex-direction: column;
                gap: 6px;
                width: 290px;
                pointer-events: none;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                color: var(--dhud-text);
                image-rendering: pixelated;
                -webkit-font-smoothing: none;
            }

            .card {
                background: var(--dhud-bg);
                border: var(--dhud-frame);
                border-radius: var(--dhud-radius);
                box-shadow: var(--dhud-drop);
                padding: 8px 12px 10px;
                display: flex;
                flex-direction: column;
                gap: 6px;
            }

            .card-head {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                margin: -8px -12px 2px;
                padding: 6px 12px;
                background: var(--dhud-head);
                border-bottom: 1px solid var(--dhud-edge);
                border-radius: var(--dhud-radius) var(--dhud-radius) 0 0;
            }

            .floor-plate {
                font-size: calc(20px * var(--ui-font-scale, 1));
                line-height: 1;
                color: var(--dhud-accent);
                letter-spacing: 1px;
            }

            .who {
                display: flex;
                align-items: baseline;
                gap: 6px;
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1;
                white-space: nowrap;
            }

            .team-card .who {
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .name {
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
            }

            .level {
                margin-left: auto;
                color: var(--dhud-text-dim);
                font-size: calc(11px * var(--ui-font-scale, 1));
            }

            .tag {
                padding: 0 4px;
                border-radius: 3px;
                font-size: calc(9px * var(--ui-font-scale, 1));
                letter-spacing: 0.5px;
                align-self: center;
            }

            .cap-tag {
                border: 1px solid currentColor;
            }

            .mega-tag {
                background: #7b1fa2;
            }

            .chips {
                display: flex;
                flex-wrap: wrap;
                gap: 4px;
                margin: 2px 0 0;
                padding: 0;
                list-style: none;
            }

            .chip {
                display: inline-flex;
                align-items: center;
                gap: 4px;
                padding: 2px 6px;
                background: var(--dhud-chip-bg);
                border: 1px solid var(--dhud-chip-edge);
                border-radius: 4px;
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1;
                text-transform: capitalize;
                white-space: nowrap;
            }

            .weather-chip .chip-key {
                color: var(--dhud-text-dim);
            }

            /* Phone: the leader card keeps every row (they are what the
               player is reading); each ally folds to ONE row, name then
               meter, so two allies cost two lines instead of two cards */
            :host-context(.phone) {
                width: 250px;
                gap: 4px;
            }

            :host-context(.phone) .team-card {
                flex-direction: row;
                align-items: center;
                gap: 8px;
                padding: 4px 10px;
            }

            :host-context(.phone) .team-card .who {
                flex: 0 1 40%;
                min-width: 0;
            }

            :host-context(.phone) .team-card .level {
                display: none;
            }

            :host-context(.phone) .team-card app-dungeon-hud-meter {
                flex: 1 1 auto;
                --dhud-meter-key: 1.6em;
            }

            /* Frame 0 of the status's icon strip (see the shipped panel's
               note): a square window over the strip's left edge */
            .status-icon {
                display: block;
                flex: none;
                width: calc(11px * var(--ui-font-scale, 1));
                height: calc(11px * var(--ui-font-scale, 1));
                overflow: hidden;
            }

            .status-icon img {
                display: block;
                width: auto;
                height: 100%;
                image-rendering: pixelated;
            }
        `,
    ],
})
export class DungeonStatusPanelComponent {
    protected readonly store = inject(DungeonTurnStore);
    private readonly assets = inject(AssetService);
    private readonly trans = inject(TranslationService);

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    protected readonly player = this.store.playerEntity;

    protected readonly playerStatuses = computed(() => this.player()?.statuses ?? []);

    /**
     * The chip's icon strip on the CDN. `alt=""` on the image and a text
     * label beside it, always — the icon is decoration on a named chip
     * (WCAG 1.4.1 / 4.1.2), never the only carrier of "you are asleep".
     */
    protected statusIconUrl(type: StatusType): string {
        return this.assets.getAssetUrl(`icon/${STATUS_META[type].icon}.png`);
    }

    protected statusLabel(type: StatusType): string {
        return STATUS_META[type].label;
    }
}
