import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { AssetService } from '../../../../core/services/asset.service';
import { DungeonTurnStore, STATUS_META } from '../../../lib/dungeon/turn-system';
import type { StatusType } from '../../../lib/dungeon/turn-system';

@Component({
    selector: 'app-dungeon-status-panel',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="status-panel">
            <div class="floor-label">B{{ store.floorNumber() }}F</div>
            <div class="species-name">
                {{ player()?.speciesName }}
                @if (player()?.megaForme) {<span class="mega-tag" title="Mega evolved">MEGA</span> }
                <span class="level-tag">Lv {{ player()?.stats?.level }}</span>
                @if (player()?.stats?.raidBoonFrom; as own) {
                <span
                    class="boon-tag"
                    [title]="
                        t('story.raid.boon.hud-title', {
                            own: own,
                            fight: player()?.stats?.level
                        })
                    "
                    >{{ t('story.raid.boon.hud-tag', { own: own }) }}</span
                >
                }
            </div>
            <div class="hp-bar">
                <div
                    class="bar-fill hp"
                    [class.yellow]="hpPercent() <= 50 && hpPercent() > 25"
                    [class.red]="hpPercent() <= 25"
                    [style.width.%]="hpPercent()"></div>
                <span class="bar-text"
                    >{{ player()?.stats?.hp }} / {{ player()?.stats?.maxHp }}</span
                >
            </div>
            <div class="belly-bar">
                <div class="bar-fill belly" [style.width.%]="store.bellyPercent()"></div>
                <span class="bar-text">Belly {{ store.belly() }}/{{ store.maxBelly() }}</span>
            </div>
            @for (ally of store.allyEntities(); track ally.id) {
            <div class="ally-block">
                <div class="species-name ally-name">
                    @if (ally.isShiny) {<span title="Shiny">✨</span> }{{ ally.speciesName }}
                    @if (ally.megaForme) {<span class="mega-tag" title="Mega evolved">MEGA</span> }
                    <span class="level-tag">Lv {{ ally.stats.level }}</span>
                    @if (ally.stats.raidBoonFrom; as own) {
                    <span
                        class="boon-tag"
                        [title]="
                            t('story.raid.boon.hud-title', { own: own, fight: ally.stats.level })
                        "
                        >{{ t('story.raid.boon.hud-tag', { own: own }) }}</span
                    >
                    }
                </div>
                <div
                    class="hp-bar ally-hp"
                    role="img"
                    [attr.aria-label]="
                        ally.speciesName + ': ' + ally.stats.hp + ' of ' + ally.stats.maxHp + ' HP'
                    ">
                    <div
                        class="bar-fill hp"
                        [class.yellow]="allyHpPercent(ally) <= 50 && allyHpPercent(ally) > 25"
                        [class.red]="allyHpPercent(ally) <= 25"
                        [style.width.%]="allyHpPercent(ally)"></div>
                    <span class="bar-text">{{ ally.stats.hp }} / {{ ally.stats.maxHp }}</span>
                </div>
            </div>
            } @if (store.currentWeather(); as weather) {
            <div class="weather-label">{{ weather }}</div>
            } @if (playerStatuses().length > 0) {
            <div class="status-effects">
                @for (status of playerStatuses(); track status.type) {
                <span class="status-badge"
                    ><span class="status-icon"
                        ><img [src]="statusIconUrl(status.type)" alt="" /></span
                    >{{ statusLabel(status.type) }}</span
                >
                }
            </div>
            }
        </div>
    `,
    styles: [
        `
            :host {
                display: block;
                pointer-events: none;
            }

            .status-panel {
                background: var(--hud-panel-bg);
                border: var(--hud-panel-border);
                border-radius: 4px;
                padding: 8px 12px;
                min-width: 200px;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                color: white;
                font-size: calc(14px * var(--ui-font-scale, 1));
                image-rendering: pixelated;
                -webkit-font-smoothing: none;
            }

            .floor-label {
                font-size: calc(18px * var(--ui-font-scale, 1));
                margin-bottom: 4px;
            }

            .species-name {
                margin-bottom: 6px;
                opacity: 0.9;
            }

            .hp-bar,
            .belly-bar {
                position: relative;
                height: calc(12px * var(--ui-font-scale, 1));
                background: rgba(255, 255, 255, 0.15);
                border-radius: 2px;
                margin-bottom: 4px;
                overflow: hidden;
            }

            .bar-fill {
                position: absolute;
                top: 0;
                left: 0;
                height: 100%;
                border-radius: 2px;
                transition: width 0.3s ease;
            }

            .bar-fill.hp {
                background: #4caf50;
            }

            .bar-fill.hp.yellow {
                background: #ff9800;
            }

            .bar-fill.hp.red {
                background: #f44336;
            }

            .bar-fill.belly {
                background: #2196f3;
            }

            .bar-text {
                position: relative;
                z-index: 1;
                display: block;
                text-align: center;
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: calc(12px * var(--ui-font-scale, 1));
                text-shadow: var(--hud-text-shadow);
            }

            .level-tag {
                opacity: 0.75;
                font-size: calc(11px * var(--ui-font-scale, 1));
                margin-left: 4px;
            }

            /*
             * Raid boon (doc 18 §4). The chip is never the only carrier of
             * the fact: its own text names the real level ("Boon · from
             * Lv20"), so greyscale, a screen reader and a colour-blind
             * player all get the same sentence the gold outline suggests.
             */
            .boon-tag {
                margin-left: 4px;
                padding: 0 4px;
                border-radius: 3px;
                border: 1px solid var(--pmd-gold);
                color: var(--pmd-gold);
                font-size: calc(9px * var(--ui-font-scale, 1));
                letter-spacing: 0.5px;
                vertical-align: middle;
            }

            .mega-tag {
                margin-left: 4px;
                padding: 0 4px;
                border-radius: 3px;
                background: linear-gradient(90deg, #7b1fa2, #e040fb);
                color: #fff;
                font-size: calc(9px * var(--ui-font-scale, 1));
                letter-spacing: 0.5px;
                vertical-align: middle;
            }

            .ally-block {
                margin-top: 6px;
            }

            .ally-block .ally-name {
                margin-bottom: 4px;
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            .ally-block .level-tag {
                font-size: calc(10px * var(--ui-font-scale, 1));
            }

            .ally-block .boon-tag {
                font-size: calc(8px * var(--ui-font-scale, 1));
            }

            .ally-block .hp-bar {
                height: calc(11px * var(--ui-font-scale, 1));
            }

            .ally-block .bar-text {
                line-height: calc(11px * var(--ui-font-scale, 1));
            }

            .weather-label {
                font-size: calc(12px * var(--ui-font-scale, 1));
                color: #80d8ff;
                text-transform: capitalize;
                margin-bottom: 4px;
            }

            .status-effects {
                display: flex;
                gap: 4px;
                flex-wrap: wrap;
                margin-top: 4px;
            }

            .status-badge {
                display: inline-flex;
                align-items: center;
                gap: 4px;
                background: rgba(128, 0, 128, 0.7);
                border-radius: 2px;
                padding: 1px 6px;
                font-size: calc(10px * var(--ui-font-scale, 1));
                text-transform: capitalize;
            }

            /*
             * Frame 0 of the same icon/ strip the badge above the sprite
             * plays (doc 30 §3.1) — the chip is the still of the animation,
             * not a second piece of art.
             *
             * Cropping, not a background-position table: every icon sheet is
             * ONE row of SQUARE frames (locked by status-badge-icons.spec),
             * so scaling the strip to the chip's height makes each frame a
             * box of exactly that height, and a square window over the left
             * edge is frame 0 whatever the strip's length. Nothing here needs
             * the manifest's geometry, which the HUD has no way to read.
             *
             * The panel is in DESIGN space (see ui-scale.config): raw 1920×
             * 1080 px, --ui-magnification already applied by the wrapper's
             * transform. The chip tracks its own text rather than the
             * viewport, which is why the box is sized off --ui-font-scale
             * like the bars above it.
             */
            .status-icon {
                display: block;
                flex: none;
                width: calc(12px * var(--ui-font-scale, 1));
                height: calc(12px * var(--ui-font-scale, 1));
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

    protected readonly player = this.store.playerEntity;

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    protected readonly hpPercent = computed(() => {
        const p = this.player();
        if (!p?.stats) return 100;
        return Math.round((p.stats.hp / p.stats.maxHp) * 100);
    });

    protected readonly playerStatuses = computed(() => this.player()?.statuses ?? []);

    protected allyHpPercent(ally: { stats: { hp: number; maxHp: number } }): number {
        if (!ally.stats.maxHp) return 0;
        return Math.round((ally.stats.hp / ally.stats.maxHp) * 100);
    }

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
