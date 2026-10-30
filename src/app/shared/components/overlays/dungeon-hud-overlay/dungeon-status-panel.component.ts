import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { AssetService } from '../../../../core/services/asset.service';
import { DungeonTurnStore, STATUS_META } from '../../../lib/dungeon/turn-system';
import type { StatusType, WeatherType } from '../../../lib/dungeon/turn-system';
import { statusNameKey } from '../../../lib/status/status-name';
import { DungeonHudMeterComponent } from './leader-panel/hud-meter.component';
import { DungeonHudNameRowComponent } from './leader-panel/hud-name-row.component';
import { weatherNameKey } from './leader-panel/weather-name';

/**
 * The leader panel (layout B of #3114, owner 2026-10-29): floor, leader,
 * level, HP, belly, the floor's weather and the leader's statuses in ONE
 * strip, read left to right in the order a player checks them, and the AI
 * allies in a tray of pills of the same frame under it.
 *
 * The element name stays `app-dungeon-status-panel`: the boss camera
 * (`measureHudCovers`) and the e2e layout probe read its box.
 */
@Component({
    selector: 'app-dungeon-status-panel',
    standalone: true,
    imports: [DungeonHudMeterComponent, DungeonHudNameRowComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="leader-strip">
            <h2 class="seg floor-plate">{{ t('dungeon.hud.floor', { floor: store.floorNumber() }) }}</h2>
            <app-dungeon-hud-name-row
                class="seg who"
                [name]="player()?.speciesName ?? ''"
                [level]="player()?.stats?.level"
                [shiny]="!!player()?.isShiny"
                [mega]="!!player()?.megaForme"
                [capped]="player()?.stats?.levelCap !== undefined"
                [foldName]="true" />
            <app-dungeon-hud-meter
                class="seg meter"
                [key]="t('dungeon.hud.hp')"
                [value]="hp()"
                [max]="maxHp()"
                [label]="t('dungeon.hud.hp_aria', { hp: hp(), max: maxHp() })" />
            <app-dungeon-hud-meter
                class="seg meter"
                kind="belly"
                [key]="t('dungeon.hud.belly')"
                [value]="store.belly()"
                [max]="store.maxBelly()"
                [label]="t('dungeon.hud.belly_aria', { belly: store.belly(), max: store.maxBelly() })" />
            @if (weather() || playerStatuses().length > 0) {
            <ul class="seg chips" [attr.aria-label]="t('dungeon.hud.conditions')">
                @if (weather(); as sky) {
                <li class="chip weather-chip">{{ t(weatherKey(sky)) }}</li>
                } @for (status of playerStatuses(); track status.type) {
                <li class="chip status-chip">
                    <span class="status-icon"><img [src]="statusIconUrl(status.type)" alt="" /></span
                    ><span class="chip-label">{{ statusLabel(status.type) }}</span>
                </li>
                }
            </ul>
            }
        </div>
        @if (store.allyEntities().length > 0) {
        <div class="ally-tray">
            @for (ally of store.allyEntities(); track ally.id) {
            <div class="ally-pill">
                <app-dungeon-hud-name-row
                    class="ally-name"
                    [name]="ally.speciesName"
                    [level]="ally.stats.level"
                    [shiny]="!!ally.isShiny"
                    [mega]="!!ally.megaForme"
                    [capped]="ally.stats.levelCap !== undefined" />
                <app-dungeon-hud-meter
                    [key]="t('dungeon.hud.hp')"
                    [value]="ally.stats.hp"
                    [max]="ally.stats.maxHp"
                    [label]="
                        t('dungeon.hud.ally_hp_aria', {
                            name: ally.speciesName,
                            hp: ally.stats.hp,
                            max: ally.stats.maxHp,
                        })
                    " />
            </div>
            }
        </div>
        }
    `,
    styles: [
        `
            @use './dungeon-hud-chrome' as chrome;

            /* Design space: raw 1920x1080 px, fonts times --ui-font-scale,
               colours from the --dhud-* tokens (styles.scss). Nothing here
               clips: the strip and the chip list wrap, the tray wraps, and
               a pill grows with a long name instead of cutting it. */
            :host {
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 6px;
                max-width: 100%;
                pointer-events: none;
            }

            .leader-strip {
                @include chrome.panel-frame;
                display: flex;
                flex-wrap: wrap;
                align-items: stretch;
                max-width: 100%;
                min-width: 320px;
                min-height: 64px;
            }

            /* Each fact is a cell; a hairline of the frame's colour divides
               them, so the strip reads as one panel, not a row of boxes */
            .seg {
                display: flex;
                align-items: center;
                flex: none;
                box-sizing: border-box;
                padding: 6px 14px;
                border-left: 1px solid var(--dhud-frame);
            }

            .floor-plate {
                @include chrome.header-strip(20px, left);
                margin: 0;
                border-left: none;
                font-weight: normal;
                letter-spacing: 1px;
            }

            .who {
                --dhud-name-px: 14px;
                --dhud-level-px: 11px;
            }

            /* .seg's flex would outrank the meter's own grid (a parent's
               class beats a :host), so the cell says grid again */
            .meter {
                display: grid;
                width: 260px;
            }

            /* The chip cell is the one that gives. A zero basis keeps it on
               the strip's first line beside the meters, where it takes what
               is left and wraps its chips onto more lines inside the cell;
               its min-content (the widest chip) is the floor, below which
               the whole cell wraps instead. The strip itself is still as
               wide as its content, so a short list does not stretch it. */
            .chips {
                flex: 1 1 0;
                flex-wrap: wrap;
                align-content: center;
                gap: 4px;
                margin: 0;
                padding: 6px 12px;
                list-style: none;
            }

            .chip {
                @include chrome.condition-chip(10px);
            }

            /* The sky is a fact about the floor, not the leader: the same
               chip, told apart by its dashed edge as well as its word */
            .weather-chip {
                border-style: dashed;
                color: var(--dhud-text-dim);
            }

            /*
             * Frame 0 of the same icon/ strip the badge above the sprite
             * plays (doc 30 §3.1): the chip is the still of the animation,
             * not a second piece of art.
             *
             * Cropping, not a background-position table: every icon sheet is
             * ONE row of SQUARE frames (locked by status-badge-icons.spec),
             * so scaling the strip to the chip's height makes each frame a
             * box of exactly that height, and a square window over the left
             * edge is frame 0 whatever the strip's length. Nothing here needs
             * the manifest's geometry, which the HUD has no way to read. The
             * window tracks the chip's text, so it is sized off
             * --ui-font-scale like the words beside it.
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

            /* The AI allies: a pill each, of the strip's frame, name and
               level over the same meter the leader's HP is */
            .ally-tray {
                display: flex;
                flex-wrap: wrap;
                gap: 6px;
                max-width: 100%;
            }

            .ally-pill {
                @include chrome.panel-frame;
                display: flex;
                flex-direction: column;
                gap: 6px;
                min-width: 240px;
                padding: 6px 12px 8px;
            }

            .ally-name {
                --dhud-name-px: 12px;
                --dhud-level-px: 10px;
            }

            /* Phone (a ~1000x460 design box held upright): tighter cells and
               narrower meters, and the leader's name folds away (the name
               row's own rule), so the strip stays about a line tall */
            :host-context(.phone) .leader-strip {
                min-height: 0;
            }

            :host-context(.phone) .seg {
                padding: 4px 10px;
            }

            /* 200px keeps the weather and a status on the strip's one line
               beside the meters; at 230px the chip cell wrapped under them */
            :host-context(.phone) .meter {
                width: 200px;
            }

            :host-context(.phone) .ally-pill {
                min-width: 200px;
                padding: 4px 10px 6px;
                gap: 4px;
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
    protected readonly hp = computed(() => this.player()?.stats?.hp ?? 0);
    protected readonly maxHp = computed(() => this.player()?.stats?.maxHp ?? 0);
    protected readonly weather = this.store.currentWeather;
    protected readonly playerStatuses = computed(() => this.player()?.statuses ?? []);

    protected weatherKey(type: WeatherType): string {
        return weatherNameKey(type);
    }

    /**
     * The chip's icon strip on the CDN. `alt=""` on the image and a text
     * label beside it, always: the icon is decoration on a named chip
     * (WCAG 1.4.1 / 4.1.2), never the only carrier of "you are asleep".
     */
    protected statusIconUrl(type: StatusType): string {
        return this.assets.getAssetUrl(`icon/${STATUS_META[type].icon}.png`);
    }

    /** The chip's word in the player's language (status-name.ts). */
    protected statusLabel(type: StatusType): string {
        return this.t(statusNameKey(type));
    }
}
