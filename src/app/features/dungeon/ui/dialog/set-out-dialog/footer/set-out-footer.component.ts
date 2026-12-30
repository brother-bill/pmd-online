import {
    ChangeDetectionStrategy,
    Component,
    effect,
    inject,
    input,
    output,
    untracked,
} from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { PokemonIconComponent } from '../../../../../../shared/components/pokemon-icon/pokemon-icon.component';
import { PortraitLoaderService } from '../../../../../../shared/lib/portraits/portrait-loader.service';
import { SpeciesArtCache } from '../../../../../../shared/components/species-art-note/species-art-cache';
import type { SettingOutMember } from './setting-out';
import type { JoinablePartyRun } from './party-runs';

/**
 * The Set Out Exploring footer (doc 69 §4 [Q] as amended by §13 Q3, ticket
 * G8): who is setting out, the line that matters before leaving, and the
 * actions. Projected into the frame's `[pmdDialogFooter]` slot, so it never
 * scrolls away from the list.
 *
 * - **One line for setting out** (#6365 item 2): a card per member who will
 *   embark (local team, or you and every multiplayer member online) and per
 *   invite still out, each a portrait, a name, a level and a state in words,
 *   then the bag and the place's first rule. Read-only (doc 59 §3.1: the
 *   team is edited at Chansey).
 * - **Invite** (only while you are in a Zosma world room): the world roster,
 *   filtered to players you can invite.
 * - **Play Together**: the party dialog, the same surface as Chimecho.
 * - **Join** (only while a party member is in a run): one per run in
 *   progress, "Join Ana in Tiny Woods B3F" (doc 50 §7a.5, #6463). The
 *   gate closes with that run's dungeon and the square follows it.
 * - **Enter**, the primary, naming the selected place, with the under-level
 *   warning right beside it (it describes Enter). Nothing here takes
 *   focus by itself (owner 2026-11-03): Tab, the pad's walk or a pointer
 *   reaches Enter. There is no Back (#6365): a phone's detail page has its
 *   own back bar, and side by side there is nothing to go back from.
 *
 * The buttons are `libGameBtn`s in DOM order, so Tab, the pad's walk and a
 * pointer all reach them; X is Play Together and Start is Enter on a pad
 * (the dialog binds both).
 */
@Component({
    selector: 'app-set-out-footer',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PokemonIconComponent],
    host: { '[attr.data-compact]': 'compact() ? "" : null' },
    template: `
        <!-- One line for setting out (#6365 item 2): who goes, then the bag
             and the place's first rule. -->
        <div class="setting-out" data-set-out-line>
            <span class="heading-label">{{ t('set_out.footer.setting_out') }}</span>
            <ul class="members" [attr.aria-label]="t('set_out.footer.party_label')">
                @for (member of members(); track member.id) {
                <li
                    class="member"
                    [class.stays]="!member.goes"
                    [attr.data-state]="member.state">
                    <span class="sr-only">{{ member.ariaLabel }}</span>
                    <span class="face">
                        @if (member.portrait && member.level !== null) {
                        <!-- No level badge: the level is under the name, and the
                             badge covered most of a 28px face (owner 2026-11-10). -->
                        <app-pokemon-icon
                            [portraitUrl]="art.url(member.portrait) ?? undefined"
                            [shiny]="member.shiny" />
                        } @else {
                        <span class="invite-face" aria-hidden="true">✉</span>
                        }
                    </span>
                    <span class="who" aria-hidden="true">
                        <span class="name">{{ member.name || member.species }}</span>
                        <span class="meta">@if (member.levelText) {<span class="level">{{ member.levelText }}</span><span class="state-sep"> · </span>}<span class="state">{{ member.stateText }}</span></span>
                    </span>
                </li>
                } @empty {
                <li class="member none">{{ t('set_out.footer.none') }}</li>
                }
            </ul>
            @if (bagSummary() || ruleLine()) {
            <p class="carry" data-set-out-carry>
                @if (bagSummary()) {
                <span class="bag">{{ bagSummary() }}</span>
                }
                @if (bagSummary() && ruleLine()) {
                <span class="sep" aria-hidden="true">·</span>
                }
                @if (ruleLine()) {
                <span class="rule">{{ ruleLine() }}</span>
                }
            </p>
            }
        </div>
        <div class="actions">
            @if (showInvite()) {
            <button
                type="button"
                libGameBtn
                variant="secondary"
                class="action invite"
                [attr.aria-label]="t('set_out.footer.invite_aria')"
                (click)="invite.emit()">
                {{ t('set_out.footer.invite') }}
            </button>
            }
            <button
                type="button"
                libGameBtn
                variant="secondary"
                class="action play-together"
                (click)="playTogether.emit()">
                {{ t('set_out.footer.play_together') }}
                @if (padHint()) {
                <span class="hint" aria-hidden="true">{{ padHint() }}</span>
                }
            </button>
            <!-- Join (doc 50 §7a.5): one per party run in progress, beside
                 Play Together, only while there is one. A native button in
                 DOM order: Enter and Space press it, Tab and the pad walk
                 reach it, and it has no pad binding of its own. -->
            @for (run of joinRuns(); track run.dungeonId) {
            <button
                type="button"
                libGameBtn
                variant="secondary"
                class="action join"
                data-set-out-join
                [attr.aria-label]="run.ariaLabel"
                (click)="joinRun.emit(run.dungeonId)">
                {{ run.label }}
            </button>
            }
            <!-- The under-level warning sits right beside Enter!, which it
                 describes, so the two are read together. -->
            @if (warning()) {
            <p class="under-level" [id]="warningId">
                <span aria-hidden="true">⚠ </span>{{ warning() }}
            </p>
            }
            <button
                type="button"
                libGameBtn
                class="action enter"
                data-set-out-enter
                [attr.aria-disabled]="enterLabel() ? null : 'true'"
                [attr.aria-label]="enterLabel() ? t('set_out.footer.enter_aria', { place: enterLabel() }) : t('set_out.footer.enter_none')"
                [attr.aria-describedby]="warning() ? warningId : null"
                (click)="onEnter()">
                <!-- The glyph is drawn, not a text ▶: a font's triangle sits on
                     the baseline, off the button's centre (owner 2026-11-03). -->
                <svg class="enter-icon" viewBox="0 0 8 10" aria-hidden="true" focusable="false">
                    <path d="M0 0 L8 5 L0 10 Z" fill="currentColor" />
                </svg>
                <span>{{ t('set_out.footer.enter') }}</span>
                @if (enterLabel()) {
                <span class="enter-place" data-set-out-enter-place>{{ enterLabel() }}</span>
                }
                @if (enterPadHint()) {
                <span class="hint" aria-hidden="true">{{ enterPadHint() }}</span>
                }
            </button>
        </div>
    `,
    styles: [
        `
            /* One row: who sets out on the left, the actions on the right
               (playtest 2026-11-03: the footer was eating the list's room). */
            :host {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: var(--ui-space-2) var(--ui-space-5);
                padding-top: var(--ui-space-2);
                font-size: max(var(--ui-text-floor, 0px), 11px);
                line-height: 1.2;
            }

            .setting-out {
                flex: 1 1 300px;
                min-width: 0;
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: var(--ui-space-2) var(--ui-space-4);
            }

            .heading-label {
                flex: none;
                color: var(--pmd-gold-bright);
                text-transform: uppercase;
                letter-spacing: 0.06em;
                font-size: max(var(--ui-text-floor, 0px), 10px);
            }

            /* The bag and the rule, after the faces: they take what is left
               of the line, and wrap under the faces only when it is short. */
            .carry {
                flex: 1 1 12em;
                min-width: 0;
                display: flex;
                flex-wrap: wrap;
                gap: 0 var(--ui-space-3);
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), 10px);
            }

            .sep {
                opacity: 0.5;
            }

            .members {
                display: flex;
                flex-wrap: wrap;
                gap: var(--ui-space-3);
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .member {
                display: flex;
                align-items: center;
                gap: var(--ui-space-3);
                min-width: 0;
                padding: var(--ui-space-1) var(--ui-space-3) var(--ui-space-1) var(--ui-space-1);
                border: 1px solid rgba(255, 255, 255, 0.25);
                border-radius: var(--ui-radius-sm);
                background: rgba(255, 255, 255, 0.05);
            }

            /* Staying behind is said in words on the card; the dashed edge
               only adds (1.4.1). */
            .member.stays {
                border-style: dashed;
            }

            .face {
                flex: none;
                width: calc(28px * var(--ui-chrome, 1));
                height: calc(28px * var(--ui-chrome, 1));
            }

            .invite-face {
                display: flex;
                align-items: center;
                justify-content: center;
                width: 100%;
                height: 100%;
                font-size: 18px;
            }

            .who {
                display: flex;
                flex-direction: column;
                min-width: 0;
            }

            .name {
                font-weight: bold;
            }

            .meta {
                font-size: max(var(--ui-text-floor, 0px), 10px);
                color: var(--pmd-info);
            }

            .under-level {
                flex: 0 1 auto;
                max-width: 24em;
                margin: 0;
                padding: calc(3px * var(--ui-chrome, 1)) var(--ui-space-3);
                border: 1px solid var(--pmd-gold, rgba(255, 213, 79, 0.6));
                border-radius: var(--ui-radius-sm);
                background: rgba(255, 213, 79, 0.12);
                color: var(--pmd-gold-bright);
            }

            .actions {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: var(--ui-space-3);
                margin-left: auto;
            }

            .action {
                min-height: max(var(--ui-target-min), calc(28px * var(--ui-chrome, 1)));
                padding: calc(5px * var(--ui-chrome, 1)) var(--ui-space-5);
                font-size: 12px;
            }

            .action.enter {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                gap: var(--ui-space-3);
                min-width: 104px;
                max-width: 100%;
                font-size: 14px;
            }

            /* A Join names a player and a place, so it is cut short before it
               can push the row wider than a phone (the accessible name says
               it whole). */
            .action.join {
                max-width: 18em;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            /* The place's name, cut short before it can push the row wider
               than a phone (the accessible name says it whole). */
            .enter-place {
                min-width: 0;
                max-width: 14em;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
                font-size: 0.75rem;
            }

            .enter-icon {
                flex: none;
                width: 0.6em;
                height: 0.75em;
                display: block;
            }

            .hint {
                margin-left: var(--ui-space-2);
                opacity: 0.75;
                font-size: max(var(--ui-text-floor, 0px), 11px);
            }

            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                padding: 0;
                margin: -1px;
                overflow: hidden;
                clip: rect(0, 0, 0, 0);
                white-space: nowrap;
                border: 0;
            }

            @media (pointer: coarse) {
                .action {
                    min-height: 44px;
                }
            }

            /* Short: the line never wraps. The faces keep their room and the
               bag and rule clip first; a face, a name and a level are enough
               to say who sets out (each card's words, its state included,
               stay for a screen reader), and the buttons keep a 2.5.8
               target. */
            :host([data-compact]) {
                padding-top: var(--ui-space-1);
            }

            :host([data-compact]) .setting-out {
                flex: 1 1 160px;
                flex-wrap: nowrap;
            }

            :host([data-compact]) .carry {
                display: block;
                overflow: hidden;
                white-space: nowrap;
                text-overflow: ellipsis;
            }

            :host([data-compact]) .members {
                flex: none;
                flex-wrap: nowrap;
            }

            /* The level stays under the name even here: the face carries
               no badge, so this is the only place it is drawn. */
            :host([data-compact]) .state-sep,
            :host([data-compact]) .state {
                display: none;
            }

            :host([data-compact]) .face {
                width: var(--ui-icon-md);
                height: var(--ui-icon-md);
            }

            :host([data-compact]) .action {
                min-height: max(var(--ui-target-min), calc(28px * var(--ui-chrome, 1)));
                padding: calc(5px * var(--ui-chrome, 1)) calc(10px * var(--ui-chrome, 1));
            }
        `,
    ],
})
export class SetOutFooterComponent {
    private readonly trans = inject(TranslationService);

    readonly members = input<readonly SettingOutMember[]>([]);
    readonly bagSummary = input('');
    /** The one rule worth reading before leaving (the first of the place's rules). */
    readonly ruleLine = input('');
    /** The under-level warning, or '' (Enter is described by it). */
    readonly warning = input('');
    /** The selected place's name, or '' when nothing enterable is selected. */
    readonly enterLabel = input('');
    readonly showInvite = input(false);
    /** "(X)" on a pad, '' otherwise: the Play Together button's pad cue. */
    readonly padHint = input('');
    /** "(Start)" on a pad, '' otherwise: Enter's pad cue. */
    readonly enterPadHint = input('');
    /** A short pane: the line never wraps (the bag and rule clip first), tighter buttons. */
    readonly compact = input(false);
    /** The party's runs in progress (`joinablePartyRuns`): one Join each, none while there are none. */
    readonly joinRuns = input<readonly JoinablePartyRun[]>([]);

    readonly enter = output<void>();
    readonly playTogether = output<void>();
    readonly invite = output<void>();
    /** A Join was pressed: the run's dungeon, or null for a party too old to name it. */
    readonly joinRun = output<string | null>();

    protected readonly warningId = 'set-out-under-level';
    /**
     * Each card's own face: species, coat and arrived form (`member.portrait`),
     * so a shiny Groudon shows the shiny Groudon portrait (owner 2026-12-10).
     */
    protected readonly art = new SpeciesArtCache(inject(PortraitLoaderService));

    constructor() {
        // Best-effort and cached by the loader; a miss keeps the icon's "?".
        effect(() => {
            const subjects = this.members().flatMap(member => (member.portrait ? [member.portrait] : []));
            if (subjects.length > 0) untracked(() => void this.art.load(subjects));
        });
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        return String(this.trans.instant(key, params));
    }

    protected onEnter(): void {
        if (this.enterLabel()) this.enter.emit();
    }
}
