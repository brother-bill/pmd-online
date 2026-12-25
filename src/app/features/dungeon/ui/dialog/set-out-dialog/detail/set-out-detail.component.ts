import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, input, linkedSignal, output } from '@angular/core';
import {
    LibExpansionPanelComponent,
    LibExpansionPanelHeaderComponent,
    LibGameButtonDirective,
    LibGameGlyphComponent,
    LibGamepadButton,
    LibPanelTitleComponent,
} from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { InputDeviceService } from '../../../../../../core/services/input/input-device.service';
import { RegionIconComponent } from '../../../../../../shared/components/region-icon/region-icon.component';
import { gateDetailIcon, kickerGlyph, type GateDetail } from './gate-detail';
import { SetOutWildlifeComponent } from './set-out-wildlife.component';
import type { GateWildlife } from './wildlife';
import { SetOutMaterialsComponent } from './set-out-materials.component';
import type { GateMaterials } from './materials';
import type { PlaceRequest } from './place-requests';
import type { EventPanel } from './event-panel';
import { provideInputGlyphDevice } from '../../../../../../core/services/input/input-glyph-device';

/** The detail pane's sections that open (#6365 item 2). */
export type SetOutSection = 'requests' | 'wildlife' | 'materials' | 'rules';

/**
 * The Set Out Exploring gate's detail pane (doc 69 §4 [P], ticket G2) for
 * the selected row. Selection, not activation, updates it.
 *
 * Less at once (owner, #6365 item 2): always open are the banner (its
 * kickers icon + word), Why go, the one at-a-glance line, the event panel
 * and the story quests with Take. Requests and Materials (each with its
 * count), Local wildlife and Rules are ngx-ui expansion panels: each header a native button, so the
 * app-wide game ring draws on it, Enter and Space press it, and the dialog's
 * pad A clicks it like any other focused control. Which are open is this
 * component's, and every new place starts with all of them closed.
 *
 * Presentational: `gateDetail()` decides every word. The scroll region it
 * sits in is the DIALOG's (`dialog-scroll-ownership.spec.ts` reads the
 * dialog's own template for its one prose region), so this component never
 * scrolls itself.
 *
 * Local wildlife (G3) is `app-set-out-wildlife`, fed by `gateWildlife`;
 * the crafting materials a clear brings home are `app-set-out-materials`,
 * fed by `gateMaterials`, under one open line saying what kind of place it is
 * (`placeKindLine`, owner 2026-12-24);
 * requests for this place (G4) are `requests`, built by `placeRequests`;
 * the selected event's explanation and countdowns are `eventPanel`, built
 * by `event-panel.ts`.
 */
@Component({
    selector: 'app-set-out-detail',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        LibExpansionPanelComponent,
        LibExpansionPanelHeaderComponent,
        LibGameButtonDirective,
        LibGameGlyphComponent,
        LibPanelTitleComponent,
        RegionIconComponent,
        SetOutMaterialsComponent,
        SetOutWildlifeComponent,
    ],
    // The glyph follows InputDeviceService (touch draws none), in a spec too.
    providers: [provideInputGlyphDevice()],
    template: `
        @if (detail(); as d) {
        <header class="banner" [attr.data-kind]="d.kind">
            <!-- Decorative: the subtitle names the region in words. -->
            @if (icon(); as region) {
            <app-region-icon class="banner-icon" [region]="region" [size]="32" />
            }
            @if (d.kickers.length > 0) {
            <ul class="kickers">
                @for (kicker of d.kickers; track kicker.key) {
                <li class="kicker" [attr.data-kicker]="kicker.key">
                    <span class="kicker-glyph" aria-hidden="true">{{ kickerGlyph(kicker.key) }}</span>{{ kicker.text }}
                </li>
                }
            </ul>
            }
            <h3 class="banner-title" tabindex="-1" data-lib-focus-target data-set-out-detail-heading>
                {{ d.title }}
            </h3>
            @if (d.subtitle) {
            <p class="banner-subtitle">{{ d.subtitle }}</p>
            }
        </header>

        @if (d.lines.length > 0 || foldHint()) {
        <ul class="lines">
            @for (line of d.lines; track $index) {
            <li>{{ line }}</li>
            }
            @if (foldHint(); as hint) {
            <!-- The glyph is decoration; the sr-only sentence names the key. -->
            <li class="fold-hint">
                <span aria-hidden="true">{{ hint.before }}@if (hint.glyph) {<lib-game-glyph
                    class="fold-glyph" decorative [keys]="foldKeys" [buttons]="foldButtons" />}{{ hint.after }}</span>
                <span class="sr-only">{{ hint.spoken }}</span>
            </li>
            }
        </ul>
        }

        @if (d.lead; as lead) {
        <!-- Why the team goes, or what changed in town since it went
             (owner playtest 2026-11-29): the act's reason, before the
             numbers. -->
        <section class="lead" [attr.data-set-out-lead]="lead.kind" aria-labelledby="set-out-lead-heading">
            <h4 class="section" id="set-out-lead-heading">{{ lead.heading }}</h4>
            <p class="lead-text">{{ lead.text }}</p>
        </section>
        }

        @if (d.glance) {
        <!-- One line of words where the fact tiles and flag chips were. -->
        <p class="glance" data-set-out-glance>{{ d.glance }}</p>
        }

        @if (d.kind === 'pit') {
        <!-- The Pit's move picks (doc 97 §4): the dialog opens the picker. -->
        <button
            type="button"
            libGameBtn
            variant="secondary"
            class="event-wiki pit-moves"
            data-set-out-pit-moves
            (click)="openPitMoves.emit()">
            {{ t('set_out.pit_moves.open') }}
        </button>
        }

        @if (eventPanel(); as ev) {
        <!-- The selected event, explained (owner playtest 2026-11-21): its
             state and countdowns first, then what it is and why. The times
             tick, so nothing here is a live region: a screen reader reads
             them when it reaches them, not every second. -->
        <section class="event" [attr.data-set-out-event]="ev.key" aria-labelledby="set-out-event-heading">
            <h4 class="section" id="set-out-event-heading">{{ ev.heading }}</h4>
            <p class="event-status" data-set-out-event-status>{{ ev.status }}</p>
            @if (ev.timers.length > 0) {
            <dl class="event-timers" [attr.aria-label]="t('set_out.event_panel.timers_label')">
                @for (timer of ev.timers; track timer.key) {
                <div class="event-timer" [attr.data-set-out-timer]="timer.key">
                    <dt>{{ timer.label }}</dt>
                    <dd>
                        <span class="event-countdown">{{ timer.value }}</span>
                        <time class="event-at" [attr.datetime]="timer.iso">{{ timer.at }}</time>
                    </dd>
                    @if (timer.note) {
                    <dd class="event-timer-note" data-set-out-timer-note>{{ timer.note }}</dd>
                    }
                </div>
                }
            </dl>
            }
            @if (ev.next) {
            <p class="event-next" data-set-out-event-next>{{ ev.next }}</p>
            }
            @for (note of ev.notes; track note) {
            <p class="event-note">{{ note }}</p>
            }
            @for (paragraph of ev.paragraphs; track $index) {
            <p class="event-text">{{ paragraph }}</p>
            }
            @if (ev.wiki; as wiki) {
            <button
                type="button"
                libGameBtn
                variant="secondary"
                class="event-wiki"
                data-set-out-event-wiki
                [attr.aria-label]="wiki.aria"
                (click)="openWiki.emit(wiki.section)">
                <span aria-hidden="true">▤</span> {{ wiki.label }}
            </button>
            }
            @if (ev.board; as board) {
            <button
                type="button"
                libGameBtn
                variant="secondary"
                class="event-wiki"
                data-set-out-event-board
                (click)="openSeededBoard.emit(board.mode)">
                {{ board.label }}
            </button>
            }
        </section>
        }

        <!-- Story quests first: they are this place's requests too, and the
             row's gold "!" marks them apart from the board's. They stay
             open, with Take, above the sections. -->
        @if (d.storyQuests.length > 0) {
        <h4 class="section"><span aria-hidden="true">!</span> {{ t('dungeon_select.info.story_quests_heading') }}</h4>
        <ul class="quests">
            @for (quest of d.storyQuests; track quest.id) {
            <li class="quest">
                <span class="quest-title">{{ t(quest.titleKey) }}</span>
                <span class="quest-detail">{{
                    t('dungeon_select.info.story_quest_detail', {
                        floor: quest.mission.targetFloor,
                        money: quest.reward.money,
                        rp: quest.reward.rp,
                    })
                }}</span>
            </li>
            }
        </ul>
        <button
            type="button"
            libGameBtn
            variant="secondary"
            class="take-quests"
            [attr.aria-disabled]="accepting() ? 'true' : null"
            [attr.aria-label]="
                t('dungeon_select.info.story_quests_action_label', { count: d.storyQuests.length, dungeon: d.title })
            "
            (click)="takeStoryQuests.emit()">
            {{ t('dungeon_select.info.story_quests_action', { count: d.storyQuests.length }) }}
        </button>
        }
        @if (storyNotice()) {
        <p class="notice" role="status">{{ storyNotice() }}</p>
        }

        <!-- The rest opens by section (#6365 item 2): each header is a
             button (the game ring, Enter / Space / pad A), closed for every
             new place. A closed section's body is not in the DOM, so the
             wildlife faces load when it is first opened. -->
        @if (requestsShown()) {
        <lib-expansion-panel
            class="disclosure"
            data-set-out-section="requests"
            [expanded]="isOpen('requests')"
            (expandedChange)="setOpen('requests', $event)">
            <lib-expansion-panel-header>
                <lib-panel-title class="disclosure-title">
                    <span>{{ t('set_out.detail.section.requests') }}</span>
                    <span class="disclosure-count" aria-hidden="true">({{ requests().length }})</span>
                    <span class="sr-only" data-set-out-section-count>{{ requestsCount() }}</span>
                    <!-- The team's count, the same on every place (#6365 item 2):
                         it left the gate's header for here. Its words are read
                         with the header, never as a live region. -->
                    <span class="disclosure-sep" aria-hidden="true">·</span>
                    <span class="disclosure-taken" data-set-out-taken-overall>{{
                        t('set_out.detail.section.requests_taken', { taken: takenOverall(), max: takenMax() })
                    }}</span>
                </lib-panel-title>
            </lib-expansion-panel-header>
            @if (requests().length > 0) {
            <ul class="place-requests">
                @for (request of requests(); track request.id) {
                <li>
                    <button
                        type="button"
                        libGameBtn
                        variant="secondary"
                        class="request"
                        [attr.data-state]="request.state"
                        [attr.aria-label]="request.aria"
                        (click)="openRequest.emit(request)">
                        <span class="request-glyph" aria-hidden="true">▤</span>
                        <span class="request-text">
                            <span class="request-title">{{ request.title }}</span>
                            <span class="request-detail">{{ request.detail }}</span>
                        </span>
                        <span class="request-state">{{ request.stateText }}</span>
                    </button>
                </li>
                }
            </ul>
            } @else if (d.storyQuests.length > 0) {
            <p class="note">{{ t('set_out.requests.none_board') }}</p>
            } @else {
            <p class="note">{{ t('set_out.requests.none') }}</p>
            }
        </lib-expansion-panel>
        }

        @if (wildlife() || d.wildFacts.length > 0) {
        <lib-expansion-panel
            class="disclosure"
            data-set-out-section="wildlife"
            [expanded]="isOpen('wildlife')"
            (expandedChange)="setOpen('wildlife', $event)">
            <lib-expansion-panel-header>
                <lib-panel-title class="disclosure-title">
                    <span>{{ wildlife()?.heading ?? t('set_out.wildlife.heading') }}</span>
                </lib-panel-title>
            </lib-expansion-panel-header>
            @if (d.wildFacts.length > 0) {
            <dl class="facts">
                @for (fact of d.wildFacts; track fact.key) {
                <div class="fact" [attr.data-fact]="fact.key">
                    <dt><span class="fact-glyph" aria-hidden="true">{{ fact.glyph }}</span>{{ fact.label }}</dt>
                    <dd>{{ fact.value }}</dd>
                </div>
                }
            </dl>
            }
            @if (wildlife(); as w) {
            <app-set-out-wildlife [wildlife]="w" [headed]="false" />
            }
        </lib-expansion-panel>
        }

        @if (placeKind()) {
        <!-- Forest, cave ... : what the materials under it depend on. -->
        <p class="place-kind" data-set-out-place-kind>{{ placeKind() }}</p>
        }

        @if (materials(); as m) {
        <lib-expansion-panel
            class="disclosure"
            data-set-out-section="materials"
            [expanded]="isOpen('materials')"
            (expandedChange)="setOpen('materials', $event)">
            <lib-expansion-panel-header>
                <lib-panel-title class="disclosure-title">
                    <span>{{ m.heading }}</span>
                    <span class="disclosure-count" aria-hidden="true">({{ m.count }})</span>
                    <span class="sr-only">{{ m.countLabel }}</span>
                </lib-panel-title>
            </lib-expansion-panel-header>
            <app-set-out-materials [materials]="m" />
        </lib-expansion-panel>
        }

        @if (d.rules.length > 0 || d.flags.length > 0 || d.partyCapNote) {
        <lib-expansion-panel
            class="disclosure"
            data-set-out-section="rules"
            [expanded]="isOpen('rules')"
            (expandedChange)="setOpen('rules', $event)">
            <lib-expansion-panel-header>
                <lib-panel-title class="disclosure-title">
                    <span>{{ t('dungeon_select.info.rules_heading') }}</span>
                </lib-panel-title>
            </lib-expansion-panel-header>
            @if (d.flags.length > 0) {
            <ul class="flags">
                @for (flag of d.flags; track flag.key) {
                <li class="flag" [attr.data-flag]="flag.key">
                    <span class="flag-glyph" aria-hidden="true">{{ flag.glyph }}</span>{{ flag.text }}
                </li>
                }
            </ul>
            }
            @if (d.rules.length > 0) {
            <ul class="rules">
                @for (rule of d.rules; track rule) {
                <li>{{ rule }}</li>
                }
            </ul>
            }
            @if (d.partyCapNote) {
            <p class="note">{{ d.partyCapNote }}</p>
            }
        </lib-expansion-panel>
        }
        } @else {
        <p class="empty">{{ emptyText() }}</p>
        }
    `,
    styles: [
        `
            :host {
                display: block;
                /* Screen space (a CDK pane): every line states its box
                   (ui-scale.config.ts). 1.25 rather than the game font's
                   0.625 because these lines carry glyphs it lacks. */
                font-size: 12px;
                line-height: 1.25;
            }

            .banner {
                position: relative;
                padding: var(--ui-space-4);
                margin-bottom: var(--ui-space-3);
                border: 1px solid rgba(255, 255, 255, 0.25);
                border-radius: calc(6px * var(--ui-chrome, 1));
                background: linear-gradient(180deg, rgba(255, 213, 79, 0.16), rgba(255, 255, 255, 0.04));
            }

            .banner-icon {
                position: absolute;
                top: var(--ui-space-3);
                right: var(--ui-space-3);
            }

            .banner[data-kind='raid'] {
                background: linear-gradient(180deg, rgba(186, 104, 200, 0.22), rgba(255, 255, 255, 0.04));
            }

            .banner[data-kind='locked'] {
                background: rgba(255, 255, 255, 0.04);
            }

            .kickers,
            .flags,
            .quests,
            .lines {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .fold-glyph {
                margin: 0 0.25em;
                vertical-align: middle;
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

            .kickers {
                display: flex;
                flex-wrap: wrap;
                gap: var(--ui-space-2);
                margin-bottom: var(--ui-space-2);
                padding-right: calc(36px * var(--ui-chrome, 1));
            }

            /* A word in a pill. The word is the meaning (1.4.1); the gold
               edge only adds. Dark text on gold is 4.5:1+ (the reference's
               STORY / CURRENT CHAPTER chips). */
            .kicker {
                padding: var(--ui-space-1) var(--ui-space-4);
                border-radius: 999px;
                border: 1px solid var(--pmd-gold-bright);
                color: var(--pmd-gold-bright);
                font-size: max(var(--ui-text-floor, 0px), 11px);
                line-height: 1.2;
                text-transform: uppercase;
                letter-spacing: 0.04em;
            }

            .banner-title {
                margin: 0;
                padding-right: calc(36px * var(--ui-chrome, 1));
                font-size: 17px;
                line-height: 1.1;
                color: var(--pmd-gold-bright);
            }

            .banner-subtitle {
                margin: var(--ui-space-2) 0 0;
                opacity: 0.85;
            }

            .lines li {
                margin-bottom: var(--ui-space-2);
            }



            .kicker-glyph {
                margin-right: 0.35em;
            }

            .fact-glyph,
            .flag-glyph {
                flex: none;
                line-height: 1;
                color: var(--pmd-info);
            }




            .glance {
                margin: 0 0 var(--ui-space-3);
                font-weight: bold;
            }

            /* The sections that open: ngx-ui's panel, given the pane's
               card look through its own tokens (the chevron reads
               --ui-on-surface-variant, the panel --ui-surface-container). */
            .disclosure {
                --ui-surface-container: rgba(255, 255, 255, 0.04);
                --ui-on-surface-variant: var(--pmd-gold-bright);
                margin-bottom: var(--ui-space-2);
                border: 1px solid rgba(255, 255, 255, 0.22);
                border-radius: var(--ui-radius-sm);
            }

            .place-kind {
                margin: var(--ui-space-3) 0 var(--ui-space-2);
            }

            .disclosure-title {
                flex-wrap: wrap;
                gap: 0.4em;
                line-height: 1.25;
                letter-spacing: 0.06em;
                text-transform: uppercase;
                color: var(--pmd-gold-bright);
            }

            .disclosure-count {
                color: var(--pmd-info);
            }

            /* The team's count: a quieter note, not a heading word. */
            .disclosure-sep,
            .disclosure-taken {
                color: var(--pmd-info);
                text-transform: none;
                letter-spacing: normal;
            }

            .facts {
                margin: 0 0 var(--ui-space-3);
            }

            .fact {
                display: flex;
                flex-wrap: wrap;
                align-items: baseline;
                justify-content: space-between;
                gap: 0 var(--ui-space-3);
                padding: var(--ui-space-1, 2px) 0;
                border-bottom: 1px solid rgba(255, 255, 255, 0.12);
            }

            .fact dt {
                display: inline-flex;
                align-items: baseline;
                gap: var(--ui-space-3);
                opacity: 0.85;
            }

            .fact dd {
                margin: 0;
                font-weight: bold;
            }

            .flags {
                margin-bottom: var(--ui-space-3);
            }

            .flag {
                display: flex;
                align-items: baseline;
                gap: var(--ui-space-3);
                margin-bottom: var(--ui-space-1);
            }

            .flag[data-flag='story'] .flag-glyph {
                color: var(--pmd-gold-bright);
            }

            /* The event panel: one bordered block, its countdowns as a
               two-column list (label, then time and local clock). */
            .event {
                margin-bottom: var(--ui-space-4);
                padding: var(--ui-space-3) var(--ui-space-4);
                border: 1px solid rgba(255, 255, 255, 0.25);
                border-left: 3px solid var(--pmd-gold);
                border-radius: var(--ui-radius-sm);
                background: rgba(255, 255, 255, 0.04);
            }

            .event .section {
                margin-top: 0;
            }

            .event p {
                margin: 0 0 var(--ui-space-2);
            }

            .event-status {
                font-weight: bold;
            }

            .event-timers {
                margin: 0 0 var(--ui-space-3);
            }

            .event-timer {
                display: flex;
                flex-wrap: wrap;
                align-items: baseline;
                justify-content: space-between;
                gap: 0 var(--ui-space-3);
                padding: var(--ui-space-1, 2px) 0;
                border-bottom: 1px solid rgba(255, 255, 255, 0.12);
            }

            .event-timer dt {
                opacity: 0.85;
            }

            .event-timer dd {
                margin: 0;
                display: flex;
                flex-wrap: wrap;
                align-items: baseline;
                gap: 0 var(--ui-space-3);
            }

            /* Its own line under the countdown: what can bring it sooner. */
            .event-timer dd.event-timer-note {
                flex-basis: 100%;
                font-size: max(var(--ui-text-floor, 0px), 11px);
                opacity: 0.85;
            }

            .event-countdown {
                font-weight: bold;
                color: var(--pmd-gold-bright);
                font-variant-numeric: tabular-nums;
            }

            .event-at,
            .event-next,
            .event-note {
                color: var(--pmd-info);
            }

            .event-wiki {
                min-height: max(var(--ui-target-min), calc(44px * var(--ui-chrome, 1)));
                padding: var(--ui-space-3) calc(14px * var(--ui-chrome, 1));
            }

            .pit-moves {
                margin-bottom: var(--ui-space-4);
            }

            .place-requests {
                list-style: none;
                margin: 0 0 var(--ui-space-4);
                padding: 0;
            }

            .request {
                width: 100%;
                min-height: max(var(--ui-target-min), calc(44px * var(--ui-chrome, 1)));
                display: flex;
                align-items: center;
                gap: var(--ui-space-4);
                margin-bottom: var(--ui-space-2);
                padding: var(--ui-space-3) var(--ui-space-4);
                text-align: left;
                font: inherit;
            }

            .request-glyph {
                flex: none;
                color: var(--pmd-info);
            }

            .request-text {
                flex: 1 1 auto;
                min-width: 0;
                display: flex;
                flex-direction: column;
            }

            .request-title {
                font-weight: bold;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .request-detail {
                font-size: max(var(--ui-text-floor, 0px), 11px);
                color: var(--pmd-info);
            }

            .request-state {
                flex: none;
                font-size: max(var(--ui-text-floor, 0px), 11px);
                padding: 1px var(--ui-space-3);
                border: 1px solid rgba(255, 255, 255, 0.3);
                border-radius: 999px;
            }

            .request[data-state='taken'] .request-state {
                color: var(--pmd-ok);
                border-color: var(--pmd-ok);
            }

            .section {
                margin: var(--ui-space-4) 0 var(--ui-space-2);
                font-size: 12px;
                letter-spacing: 0.06em;
                text-transform: uppercase;
                color: var(--pmd-gold-bright);
            }

            .quest {
                display: flex;
                flex-direction: column;
                padding: var(--ui-space-3) var(--ui-space-4);
                margin-bottom: var(--ui-space-2);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: var(--ui-radius-sm);
            }

            .quest-detail {
                font-size: max(var(--ui-text-floor, 0px), 11px);
                color: var(--pmd-info);
            }

            .take-quests {
                margin: var(--ui-space-2) 0 var(--ui-space-4);
                padding: var(--ui-space-3) var(--ui-space-5);
            }

            .rules {
                margin: 0 0 var(--ui-space-4);
                padding-left: calc(18px * var(--ui-chrome, 1));
                font-size: 12px;
            }

            .rules li {
                margin-bottom: var(--ui-space-1);
            }

            .lead {
                margin-bottom: var(--ui-space-3);
            }

            .lead .section {
                margin-top: 0;
            }

            /* A note from Team Alakazam is a haiku: keep its line breaks. */
            .lead-text {
                margin: 0;
                white-space: pre-line;
            }

            .note,
            .notice,
            .empty {
                margin: 0 0 var(--ui-space-4);
                font-size: 12px;
                color: var(--pmd-info);
            }
        `,
    ],
})
export class SetOutDetailComponent {
    private readonly trans = inject(TranslationService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

    readonly detail = input<GateDetail | null>(null);
    protected readonly icon = computed(() => {
        const detail = this.detail();
        return detail ? gateDetailIcon(detail) : null;
    });
    /** The Local wildlife section (G3), decided by `gateWildlife`; null leaves it out. */
    readonly wildlife = input<GateWildlife | null>(null);
    /** What a clear can bring home, decided by `gateMaterials`; null leaves the section out. */
    readonly materials = input<GateMaterials | null>(null);
    /** What kind of place it is, decided by `placeKindLine`; '' leaves the line out. */
    readonly placeKind = input('');
    /** The selected event explained (Jirachi's Week, the raid); null leaves it out. */
    readonly eventPanel = input<EventPanel | null>(null);
    /** The event panel's "Read more": the wiki section to open in the handbook. */
    readonly openWiki = output<string>();
    /** The seeded panel's Friends board: which board to open. */
    readonly openSeededBoard = output<'daily' | 'weekly'>();
    /** The Pit's "Choose Pit moves" was pressed. */
    readonly openPitMoves = output<void>();
    /** Requests for this place (G4); shown only for a dungeon (`requestsShown`). */
    readonly requests = input<readonly PlaceRequest[]>([]);
    readonly requestsShown = input(false);
    /** Requests taken across every place, and the team's limit: the Requests header's "3 of 8 taken overall". */
    readonly takenOverall = input(0);
    readonly takenMax = input(0);
    /** A request row was pressed: the dialog opens the board on its tab. */
    readonly openRequest = output<PlaceRequest>();
    /** What the pane says with nothing selected (an empty tab's sentence). */
    readonly emptyText = input('');
    readonly accepting = input(false);
    readonly storyNotice = input('');
    readonly takeStoryQuests = output<void>();

    protected t(key: string, params?: Record<string, string | number>): string {
        return String(this.trans.instant(key, params));
    }

    protected readonly kickerGlyph = kickerGlyph;

    /**
     * The place the open sections belong to. A detail is recomputed for the
     * same place (a tick, a refreshed request), and that must not close what
     * the player opened; another place starts closed.
     */
    private readonly placeKey = computed(() => {
        const d = this.detail();
        return d ? `${d.kind}|${d.placeId ?? d.title}` : '';
    });

    private readonly openSections = linkedSignal<string, ReadonlySet<SetOutSection>>({
        source: this.placeKey,
        computation: () => new Set<SetOutSection>(),
    });

    protected isOpen(section: SetOutSection): boolean {
        return this.openSections().has(section);
    }

    protected setOpen(section: SetOutSection, open: boolean): void {
        const next = new Set(this.openSections());
        if (open) next.add(section);
        else next.delete(section);
        this.openSections.set(next);
    }

    /** The Requests header's count in words, for a screen reader ("2 requests"). */
    protected readonly requestsCount = computed(() => {
        const count = this.requests().length;
        if (count === 0) return this.t('set_out.detail.section.requests_count_none');
        return count === 1
            ? this.t('set_out.detail.section.requests_count_one')
            : this.t('set_out.detail.section.requests_count_many', { count });
    });

    private readonly inputDevice = inject(InputDeviceService);
    /**
     * What folds a group: the list's own confirm (Enter, pad A — the cursor
     * list and `DialogService`'s pad CONFIRM), so the hint names the key
     * that does it rather than "Press to show or hide".
     */
    protected readonly foldKeys: readonly string[] = ['Enter'];
    protected readonly foldButtons: readonly number[] = [LibGamepadButton.A];

    /**
     * "Press [glyph] to show or hide the places in this group.", split around
     * the glyph so any word order (ja puts the key first) keeps it in place;
     * on touch, a sentence about tapping, with no glyph.
     */
    protected readonly foldHint = computed(() => {
        if (!this.detail()?.foldHint) return null;
        if (this.inputDevice.device() === 'touch') {
            const text = this.t('set_out.detail.group_hint_touch');
            return { before: text, after: '', glyph: false, spoken: text };
        }
        const mark = '\u0001';
        const [before, after = ''] = this.t('set_out.detail.group_hint', { key: mark }).split(mark);
        const key = this.inputDevice.shortcut(this.foldKeys, this.foldButtons);
        // The glyph's own margin is the gap, so a space in the sentence does not double it.
        return { before: before.trimEnd(), after: after.trimStart(), glyph: true, spoken: this.t('set_out.detail.group_hint', { key }) };
    });

    /** Park focus on the banner heading (the narrow layout's detail page). */
    focusHeading(): void {
        this.host.nativeElement.querySelector<HTMLElement>('[data-set-out-detail-heading]')?.focus();
    }
}
