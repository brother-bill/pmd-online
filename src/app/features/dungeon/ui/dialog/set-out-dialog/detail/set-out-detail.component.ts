import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, input, output } from '@angular/core';
import { LibGameButtonDirective, LibGameGlyphComponent, LibGamepadButton } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { InputDeviceService } from '../../../../../../core/services/input/input-device.service';
import { RegionIconComponent } from '../../../../../../shared/components/region-icon/region-icon.component';
import { gateDetailIcon, type GateDetail } from './gate-detail';
import { SetOutWildlifeComponent } from './set-out-wildlife.component';
import type { GateWildlife } from './wildlife';
import type { PlaceRequest } from './place-requests';
import type { EventPanel } from './event-panel';
import { provideInputGlyphDevice } from '../../../../../../core/services/input/input-glyph-device';

/**
 * The Set Out Exploring gate's detail pane (doc 69 §4 [P], ticket G2):
 * banner, fact tiles, flag chips, story quests, requests and rules for the
 * selected row. Selection, not activation, updates it.
 *
 * Presentational: `gateDetail()` decides every word. The scroll region it
 * sits in is the DIALOG's (`dialog-scroll-ownership.spec.ts` reads the
 * dialog's own template for its one prose region), so this component never
 * scrolls itself.
 *
 * Local wildlife (G3) is `app-set-out-wildlife`, fed by `gateWildlife`;
 * requests for this place (G4) are `requests`, built by `placeRequests`;
 * the selected event's explanation and countdowns are `eventPanel`, built
 * by `event-panel.ts`.
 */
@Component({
    selector: 'app-set-out-detail',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, LibGameGlyphComponent, RegionIconComponent, SetOutWildlifeComponent],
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
                <li class="kicker" [attr.data-kicker]="kicker.key">{{ kicker.text }}</li>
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

        @if (d.actions; as actions) {
        <div class="actions">
            @if (actions.visit; as visit) {
            <button
                type="button"
                libGameBtn
                class="visit"
                data-set-out-visit
                [attr.aria-label]="visit.aria"
                (click)="visitRegion.emit(actions.regionId)">
                {{ visit.label }}{{ visitPadHint() }}
            </button>
            }
            <button
                type="button"
                libGameBtn
                variant="secondary"
                class="browse"
                data-set-out-browse
                [attr.aria-label]="actions.browse.aria"
                (click)="browseRegion.emit(actions.regionId)">
                {{ actions.browse.label }}
            </button>
        </div>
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
            <button
                type="button"
                libGameBtn
                variant="secondary"
                class="event-wiki"
                data-set-out-event-wiki
                [attr.aria-label]="ev.wiki.aria"
                (click)="openWiki.emit(ev.wiki.section)">
                <span aria-hidden="true">▤</span> {{ ev.wiki.label }}
            </button>
        </section>
        }

        @if (d.tiles.length > 0) {
        <ul class="tiles" [attr.aria-label]="t('set_out.detail.tiles_label')">
            @for (tile of d.tiles; track tile.key) {
            <li class="tile" [attr.data-tile]="tile.key">
                <span class="tile-glyph" aria-hidden="true">{{ tile.glyph }}</span>
                <span class="tile-text">
                    <span class="tile-value">{{ tile.value }}</span>
                    <span class="tile-label">{{ tile.label }}</span>
                </span>
            </li>
            }
        </ul>
        }

        @if (wildlife(); as w) {
        <app-set-out-wildlife [wildlife]="w" />
        }

        @if (d.flags.length > 0) {
        <ul class="flags" [attr.aria-label]="t('set_out.detail.flags_label')">
            @for (flag of d.flags; track flag.key) {
            <li class="flag" [attr.data-flag]="flag.key">
                <span class="flag-glyph" aria-hidden="true">{{ flag.glyph }}</span>{{ flag.text }}
            </li>
            }
        </ul>
        }

        <!-- Story quests first: they are this place's requests too, and the
             row's gold "!" marks them apart from the board's. -->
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

        @if (requestsShown()) {
        <h4 class="section" id="set-out-requests-heading">{{ t('set_out.requests.heading') }}</h4>
        @if (requests().length > 0) {
        <ul class="place-requests" aria-labelledby="set-out-requests-heading">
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
        }


        @if (d.rules.length > 0) {
        <h4 class="section">{{ t('dungeon_select.info.rules_heading') }}</h4>
        <ul class="rules">
            @for (rule of d.rules; track rule) {
            <li>{{ rule }}</li>
            }
        </ul>
        }
        @if (d.partyCapNote) {
        <p class="note">{{ d.partyCapNote }}</p>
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
            .tiles,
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

            .tiles {
                display: grid;
                grid-template-columns: repeat(auto-fill, minmax(112px, 1fr));
                gap: var(--ui-space-2);
                margin-bottom: var(--ui-space-3);
            }

            .tile {
                display: flex;
                align-items: center;
                gap: var(--ui-space-3);
                padding: calc(3px * var(--ui-chrome, 1)) var(--ui-space-3);
                border: 1px solid rgba(255, 255, 255, 0.22);
                border-radius: var(--ui-radius-sm);
                background: rgba(255, 255, 255, 0.05);
            }

            .tile-glyph,
            .flag-glyph {
                flex: none;
                line-height: 1;
                color: var(--pmd-info);
            }

            .tile-text {
                display: flex;
                flex-direction: column;
                min-width: 0;
            }

            .tile-value {
                font-weight: bold;
            }

            .tile-label {
                font-size: max(var(--ui-text-floor, 0px), 11px);
                opacity: 0.8;
            }

            .flags {
                display: flex;
                flex-wrap: wrap;
                gap: var(--ui-space-3);
                margin-bottom: calc(10px * var(--ui-chrome, 1));
            }

            .flag {
                display: inline-flex;
                align-items: center;
                gap: var(--ui-space-3);
                padding: calc(3px * var(--ui-chrome, 1)) calc(10px * var(--ui-chrome, 1));
                border: 1px solid rgba(255, 255, 255, 0.3);
                border-radius: 999px;
                font-size: 12px;
            }

            .flag[data-flag='story'] {
                border-color: var(--pmd-gold-bright);
            }

            .actions {
                display: flex;
                flex-wrap: wrap;
                gap: var(--ui-space-4);
                margin-bottom: calc(10px * var(--ui-chrome, 1));
            }

            .actions button {
                min-height: max(var(--ui-target-min), calc(44px * var(--ui-chrome, 1)));
                padding: var(--ui-space-3) calc(14px * var(--ui-chrome, 1));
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
    /** The selected event explained (Jirachi's Week, the raid); null leaves it out. */
    readonly eventPanel = input<EventPanel | null>(null);
    /** The event panel's "Read more": the wiki section to open in the handbook. */
    readonly openWiki = output<string>();
    /** Requests for this place (G4); shown only for a dungeon (`requestsShown`). */
    readonly requests = input<readonly PlaceRequest[]>([]);
    readonly requestsShown = input(false);
    /** Visit [region] (R2) and Enter a dungeon, from a region's actions. */
    readonly visitRegion = output<string>();
    readonly browseRegion = output<string>();
    /** " (Y)" on a pad, '' otherwise: the Visit button's pad prompt. */
    readonly visitPadHint = input('');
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

    /** Focus the region's first action (Visit, else Enter a dungeon). */
    focusAction(): boolean {
        const button = this.host.nativeElement.querySelector<HTMLElement>('.actions button');
        button?.focus();
        return !!button;
    }

    /** Park focus on the banner heading (the narrow layout's detail page). */
    focusHeading(): void {
        this.host.nativeElement.querySelector<HTMLElement>('[data-set-out-detail-heading]')?.focus();
    }
}
