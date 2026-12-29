import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { LibGameButtonDirective, LibRovingToolbarItemDirective } from '@singularity/ngx-ui';
import { entityName } from '../../lib/turn-system/log-ref';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonTurnStore } from '../../lib/turn-system';
import { xpToNextLevel } from '../../lib/progression';
import { DungeonHudExpRingComponent, expRingLabel } from './leader-panel/hud-exp-ring.component';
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
 * them. Teammates' rows below (`app-party-sidebar part="team"`) keep their
 * HP bars, with smaller faces indented so their bars line up with each
 * other (`_dungeon-hud-chrome.scss`'s `$member-*`).
 *
 * EXP is a ring round the face, folded or not, and under the name the
 * number still to earn (owner 2026-12-24; the EXP bar had gone for space).
 * Both read the REAL total: under a first-clear cap that is the level the
 * EXP is banked toward, not the capped one beside the name. A dojo bout
 * pays no EXP to the copies that fight it, so there is neither there.
 *
 * Compact (the panel collapsed, sidenav-style): the face in its ring alone;
 * the name stays in the DOM for a screen reader. The row is a region named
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
    imports: [
        LibGameButtonDirective,
        LibRovingToolbarItemDirective,
        DungeonHudExpRingComponent,
        DungeonHudNameRowComponent,
        DungeonHudPortraitComponent,
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[class.compact]': 'compact() || line()', '[class.line]': 'line()' },
    template: `
        <section class="leader-block" [attr.aria-label]="t('dungeon.hud.leader.aria', { name: name() })">
            @if (player(); as leader) {
            <!-- The row's own button, over all of it: the leader's page of
                 the ground menu (Status, Take). mousedown is cancelled, as
                 on every HUD button, so a click never parks focus here.
                 The ring describes it, so HUD focus hears the EXP too. -->
            <button
                type="button"
                libGameBtn
                variant="ghost"
                class="member-hit"
                libRovingToolbarItem
                [attr.data-member-id]="leader.id"
                [attr.aria-label]="t('dungeon.hud.party.open_menu', { name: name() })"
                [attr.aria-describedby]="earnsExp() ? 'dhud-leader-exp' : null"
                (mousedown)="$event.preventDefault()"
                (click)="openMember.emit(leader.id)"></button>
            <div class="face-box" [class.ringed]="earnsExp()">
                <app-dungeon-hud-portrait
                    class="face"
                    [species]="leader.speciesName"
                    [forme]="leader.formeSpecies"
                    [mega]="leader.megaForme"
                    [shiny]="!!leader.isShiny"
                    [looks]="leader.looks"
                    [down]="hp() <= 0" />
                @if (earnsExp()) {
                <app-dungeon-hud-exp-ring id="dhud-leader-exp" [exp]="exp()" [label]="expLabel()" />
                }
            </div>
            } @else {
            <div class="face-box"><span class="face"></span></div>
            }
            <div class="facts">
                <app-dungeon-hud-name-row
                    class="who"
                    [name]="name()"
                    [level]="player()?.stats?.level"
                    [shiny]="!!player()?.isShiny"
                    [mega]="player()?.megaForme"
                    [capped]="player()?.stats?.levelCap !== undefined" />
                @if (player() && earnsExp()) {
                <!-- The ring's name says it to a screen reader, folded too -->
                <span class="exp" aria-hidden="true">{{ expText() }}</span>
                }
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

            /* The leader's face: the panel's biggest, in the gold frame, and
               round that the EXP ring, as far out (5px) as the folded
               panel's padding lets it reach. */
            .face-box {
                @include chrome.ringed-face(chrome.$member-face-lead, 5px, 4px, 2.5);
            }

            .face-box.ringed .face {
                box-shadow: none;
            }

            .face {
                flex: 1 1 auto;
                min-width: 0;
                box-sizing: border-box;
                border: 2px solid var(--dhud-gem);
                border-radius: 50%;
                box-shadow: 0 0 0 2px var(--dhud-panel-bg), 0 0 0 3px var(--dhud-gem-shade);
            }

            .facts {
                display: flex;
                flex-direction: column;
                gap: 2px;
                flex: 1 1 auto;
                min-width: 0;
            }

            .who {
                --dhud-name-px: 12px;
                --dhud-level-px: 10px;
            }

            /* Light blue, as the ring (--dhud-exp). A tight line: the row
               grows as little as it can on a phone. */
            .exp {
                color: var(--dhud-exp);
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1;
                font-variant-numeric: tabular-nums;
                /* One line at any number: "1951 EXP to Lv 26" on a phone */
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }

            :host-context(.phone) .exp {
                font-size: calc(9px * var(--ui-font-scale, 1));
            }

            /* Compact (the panel collapsed): the face alone. The name
               leaves the eye, never the reader (visually hidden below). */
            :host(.compact) .leader-block {
                flex-direction: column;
                align-items: center;
                gap: 0;
            }

            :host(.compact) .face-box {
                width: chrome.$member-face-compact-lead;
                height: chrome.$member-face-compact-lead;
            }

            :host(.line) .face-box {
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
    /** False where nothing pays EXP (a dojo bout): no ring and no number. */
    readonly earnsExp = input(true);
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

    /** EXP toward the next REAL level, the battle log's own reading; null at the top level. */
    protected readonly exp = computed(() => {
        const stats = this.player()?.stats;
        return stats ? xpToNextLevel(stats.level, stats.xp) : null;
    });
    protected readonly expText = computed(() => {
        const exp = this.exp();
        return exp
            ? this.t('dungeon.hud.exp.to_next', { remaining: exp.remaining, level: exp.next })
            : this.t('dungeon.hud.exp.max');
    });
    protected readonly expLabel = computed(() => expRingLabel(this.exp(), (key, params) => this.t(key, params)));
}
