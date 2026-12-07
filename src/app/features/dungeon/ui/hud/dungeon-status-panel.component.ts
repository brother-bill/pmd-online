import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { entityName } from '../../lib/turn-system/log-ref';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonTurnStore } from '../../lib/turn-system';
import { DungeonHudMeterComponent } from './leader-panel/hud-meter.component';
import { DungeonHudNameRowComponent } from './leader-panel/hud-name-row.component';
import { DungeonHudPortraitComponent } from './leader-panel/hud-portrait.component';

/**
 * The leader's row, at the head of the top-left party panel (doc 69 §3 [A],
 * owner 2026-11-04: "for the pokemon icons/teams, should move to the top
 * left in the same container as in combat/status"). It used to be the
 * bottom bar's left end, a 96px face in a ring that was the HP meter (H2).
 *
 * The leader's face is the panel's largest, in a gold frame; beside it the
 * name row (the level in gold) and the HP meter on one line. The belly moved
 * to the top of the screen beside the floor pill with a second HP reading
 * (`app-dungeon-vitals`, owner dec7 review 2026-12-06: a player who keeps
 * this panel collapsed never found it), and the EXP bar is gone (the battle
 * log says what EXP each fight gave). Teammates' rows below
 * (`app-party-sidebar part="team"`) have smaller faces, indented so every HP
 * bar in the panel starts at the same x as this one: the face column plus
 * the gap is `$face` + `$gap` here and `$indent` + their face + the same gap
 * there (`_dungeon-hud-chrome.scss`'s `$member-*`).
 *
 * Compact (the panel collapsed, sidenav-style): the face and a thin HP bar
 * under it; the meters' readings stay in the DOM for a screen reader.
 *
 * HP never rests on colour: the meter prints the numbers, and its fill is
 * solid, hatched or cut into segments with the step (WCAG 1.4.1). Each
 * meter is `role="img"` with one spoken reading, and the row is a region
 * named "{{name}}, you". The element keeps its old name so imports, specs
 * and the cover measure keep theirs.
 *
 * The whole row is a button (owner 2026-12-06): it opens the leader's page
 * of the ground menu (`openMember`, which the overlay hands to
 * `DungeonGroundMenuComponent.openMemberFromHud`), as the teammates' cards
 * open theirs.
 */
@Component({
    selector: 'app-dungeon-status-panel',
    standalone: true,
    imports: [LibGameButtonDirective, DungeonHudMeterComponent, DungeonHudNameRowComponent, DungeonHudPortraitComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[class.compact]': 'compact()' },
    template: `
        <section class="leader-block" [attr.aria-label]="t('dungeon.hud.leader.aria', { name: name() })">
            @if (player(); as leader) {
            <!-- The row's own button, over all of it: the leader's page of
                 the ground menu (Status, Take). mousedown is cancelled, as
                 on every HUD button, so a click never parks focus here. -->
            <button
                type="button"
                libGameBtn
                variant="ghost"
                class="member-hit"
                [attr.data-member-id]="leader.id"
                [attr.aria-label]="t('dungeon.hud.party.open_menu', { name: name() })"
                (mousedown)="$event.preventDefault()"
                (click)="openMember.emit(leader.id)"></button>
            <app-dungeon-hud-portrait
                class="face"
                [species]="leader.speciesName"
                [shiny]="!!leader.isShiny"
                [down]="hp() <= 0" />
            } @else {
            <span class="face"></span>
            }
            <div class="facts">
                <app-dungeon-hud-name-row
                    class="who"
                    [name]="name()"
                    [level]="player()?.stats?.level"
                    [shiny]="!!player()?.isShiny"
                    [mega]="!!player()?.megaForme"
                    [capped]="player()?.stats?.levelCap !== undefined" />
                <app-dungeon-hud-meter
                    class="meter hp"
                    [layout]="compact() ? 'bar' : 'inline'"
                    [key]="t('dungeon.hud.hp')"
                    [value]="hp()"
                    [max]="maxHp()"
                    [label]="t('dungeon.hud.hp_aria', { hp: hp(), max: maxHp() })" />
            </div>
        </section>
    `,
    styles: [
        `
            @use './dungeon-hud-chrome' as chrome;

            /* Design space: raw 1920x1080 px, fonts times --ui-font-scale,
               colours from the --dhud-* tokens (styles.scss). A row of the
               party panel, which draws the frame; this draws none. */
            :host {
                display: block;
                pointer-events: none;
                color: var(--dhud-text);
            }

            .leader-block {
                position: relative;
                display: flex;
                align-items: flex-start;
                gap: chrome.$member-gap;
                min-width: 0;
            }

            .member-hit {
                @include chrome.member-hit;
            }

            /* The leader's face: the panel's biggest, in the gold frame */
            .face {
                flex: none;
                width: chrome.$member-face-lead;
                height: chrome.$member-face-lead;
                box-sizing: border-box;
                border: 2px solid var(--dhud-gem);
                border-radius: 50%;
                box-shadow: 0 0 0 2px var(--dhud-panel-bg), 0 0 0 3px var(--dhud-gem-shade);
            }

            .facts {
                display: flex;
                flex-direction: column;
                gap: 4px;
                flex: 1 1 auto;
                min-width: 0;
            }

            .who {
                --dhud-name-px: 12px;
                --dhud-level-px: 10px;
            }

            .meter.hp {
                --dhud-meter-track: 8px;
            }

            /* Compact (the panel collapsed): the face over a thin HP bar.
               The words leave the eye, never the reader: the meters keep
               their role="img" names. */
            :host(.compact) .leader-block {
                flex-direction: column;
                align-items: center;
                gap: 4px;
            }

            :host(.compact) .face {
                width: chrome.$member-face-compact-lead;
                height: chrome.$member-face-compact-lead;
            }

            :host(.compact) .facts {
                align-self: stretch;
            }

            :host(.compact) .who {
                display: none;
            }

            :host(.compact) .meter.hp {
                --dhud-meter-track: 5px;
            }
        `,
    ],
})
export class DungeonStatusPanelComponent {
    protected readonly store = inject(DungeonTurnStore);

    /** The party panel is collapsed to its compact column. */
    readonly compact = input(false);
    /**
     * The row was pressed (a click, a tap, or Enter / Space / Ⓐ in HUD
     * focus mode): the leader's id, for the ground menu's member page.
     */
    readonly openMember = output<string>();
    private readonly trans = inject(TranslationService);

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    protected readonly player = this.store.playerEntity;
    protected readonly name = computed(() => {
        const player = this.player();
        return player ? entityName(player) : '';
    });
    protected readonly hp = computed(() => this.player()?.stats?.hp ?? 0);
    protected readonly maxHp = computed(() => this.player()?.stats?.maxHp ?? 0);
}
