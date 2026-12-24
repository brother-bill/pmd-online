import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { LibGameButtonDirective, LibRovingToolbarItemDirective } from '@singularity/ngx-ui';
import { entityName } from '../../lib/turn-system/log-ref';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonTurnStore } from '../../lib/turn-system';
import { DungeonHudNameRowComponent } from './leader-panel/hud-name-row.component';
import { DungeonHudPortraitComponent } from './leader-panel/hud-portrait.component';

/**
 * The leader's row, at the head of the top-left party panel (doc 69 §3 [A],
 * owner 2026-11-04: "for the pokemon icons/teams, should move to the top
 * left in the same container as in combat/status"). It used to be the
 * bottom bar's left end, a 96px face in a ring that was the HP meter (H2).
 *
 * The leader's face is the panel's largest, in a gold frame, drawn in the
 * forme its body is in now (`formeSpecies`: Relic Song's Pirouette); beside
 * it the name row (the level in gold). No HP here (owner playtest
 * 2026-12-10: "the leader's HP is shown twice"): the leader's HP and belly
 * are the top of the screen's (`app-dungeon-vitals`, beside the floor pill,
 * owner dec7 review 2026-12-06), which is also where a screen reader finds
 * them, and the EXP bar is gone (the battle log says what EXP each fight
 * gave). Teammates' rows below (`app-party-sidebar part="team"`) keep their
 * HP bars, with smaller faces indented so their bars line up with each
 * other (`_dungeon-hud-chrome.scss`'s `$member-*`).
 *
 * Compact (the panel collapsed, sidenav-style): the face alone; the name
 * stays in the DOM for a screen reader. The row is a region named
 * "{{name}}, you". The element keeps its old name so imports, specs and the
 * cover measure keep theirs.
 *
 * The whole row is a button (owner 2026-12-06): it opens the leader's page
 * of the ground menu (`openMember`, which the overlay hands to
 * `DungeonGroundMenuComponent.openMemberFromHud`), as the teammates' cards
 * open theirs.
 */
@Component({
    selector: 'app-dungeon-status-panel',
    standalone: true,
    imports: [LibGameButtonDirective, LibRovingToolbarItemDirective, DungeonHudNameRowComponent, DungeonHudPortraitComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[class.compact]': 'compact() || line()', '[class.line]': 'line()' },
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
                libRovingToolbarItem
                [attr.data-member-id]="leader.id"
                [attr.aria-label]="t('dungeon.hud.party.open_menu', { name: name() })"
                (mousedown)="$event.preventDefault()"
                (click)="openMember.emit(leader.id)"></button>
            <app-dungeon-hud-portrait
                class="face"
                [species]="leader.speciesName"
                [forme]="leader.formeSpecies"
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
                /* The name row beside the face's middle: with no meter under
                   it, a top-aligned name left the face's lower half bare. */
                align-items: center;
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

            /* Compact (the panel collapsed): the face alone. The name
               leaves the eye, never the reader (visually hidden below). */
            :host(.compact) .leader-block {
                flex-direction: column;
                align-items: center;
                gap: 0;
            }

            :host(.compact) .face {
                width: chrome.$member-face-compact-lead;
                height: chrome.$member-face-compact-lead;
            }

            :host(.line) .face {
                $face: max(#{chrome.$member-face-line}, var(--ui-target-min, 24px));
                width: $face;
                height: $face;
            }

            :host(.compact) .facts {
                position: absolute;
                width: 1px;
                height: 1px;
                margin: -1px;
                overflow: hidden;
                clip: rect(0, 0, 0, 0);
                white-space: nowrap;
            }
        `,
    ],
})
export class DungeonStatusPanelComponent {
    protected readonly store = inject(DungeonTurnStore);

    /** The party panel is collapsed to its compact column. */
    readonly compact = input(false);
    /** The panel's head is one line (`party-fit.ts`): the face alone, as small as a finger allows. */
    readonly line = input(false);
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
    /** Only for the face: a fainted leader's is greyed. The number is the top vitals'. */
    protected readonly hp = computed(() => this.player()?.stats?.hp ?? 0);
}
