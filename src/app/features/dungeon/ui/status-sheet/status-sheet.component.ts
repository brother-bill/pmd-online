import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { translateLine } from '../../../../shared/lib/log-line/log-line';
import type { LogLine } from '../../../../shared/lib/log-line/log-line';
import { injectText } from '../../../../core/services/i18n/inject-text';
import { PAGE_LANGUAGE } from '../../../../core/services/i18n/page-language';
import { joinNames } from '../../../../shared/lib/items/exclusive-team-helps';
import { itemNameLang, itemNameText } from '../../../../shared/lib/items/item-name';
import { knowsOnlyFirstIqSkills } from '../../../../shared/lib/pokemon-data';
import type { ModifierSource, StatusReport } from '../../lib/status/describe-status';

/** Modifier groups, in the order the sheet stacks them. */
const SOURCES: readonly ModifierSource[] = ['item', 'status', 'weather', 'ability', 'iq'];

/** Each group's heading. Static keys so `validate:story-keys` can see them. */
const SOURCE_KEY: Record<ModifierSource, string> = {
    item: 'story.status.source.item',
    status: 'story.status.source.status',
    weather: 'story.status.source.weather',
    ability: 'story.status.source.ability',
    iq: 'story.status.source.iq',
};

/**
 * How much of the sheet a host shows.
 *
 * - `full`: everything the report carries, which is the Status panel's body
 *   (HP and the five stats as six tiles, then the bag's exclusive items that
 *   help it, then the stage table and the speed rule when the subject has
 *   them, then every modifier group, then every unlocked IQ skill).
 * - `stats`: the HP line and the five stats, one per line, with no heading.
 *   The team desk's cursor card, whose height must not change with the
 *   Pokémon under the cursor: six lines whoever it is.
 */
export type StatusSheetPart = 'full' | 'stats';

/**
 * ONE view of a Pokémon's numbers (owner, 2026-12-03): the Status panel's
 * body and the team desk's card are this component over the same
 * `describeStatus()` report, so the two cannot show different rows, labels or
 * numbers. Before it the desk computed its own line from species + level and
 * held items, and a Calcium changed nothing there.
 *
 * Presentational only: the host builds the report (`describeStatus` over
 * `rosterStatusSubject` for a roster member, over the live entity in a
 * dungeon) and decides which part to show. Dungeon-only rows (the stage
 * table, the speed rule, statuses, weather) appear because the REPORT has
 * them, never because of a flag here, which is `describeStatus`'s own rule.
 *
 * A stat a vitamin raised says so in words, inside the stat's own list item
 * ("Sp. Atk 36 Vitamins: 2 of 130"), so its accessible name carries it.
 * It is said for every stat a vitamin can raise, none used yet
 * included, so the most it takes can be read before the first. The
 * green is a third signal, never the only one (WCAG 1.4.1). The arrow glyph
 * beside a stage is `aria-hidden` decoration: the signed number carries it.
 *
 * Headings are `role="heading"` at `headingLevel` (groups one below), so the
 * sheet sits under whatever heading its host already has: the panel's frame
 * title, or the desk's Info title. Nothing in it is a control. With
 * `focusFirst`, the first heading is the dialog's initial focus, parked with
 * no ring (`data-lib-focus-target`).
 */
@Component({
    selector: 'app-status-sheet',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[class.part-stats]': "part() === 'stats'" },
    template: `
        <!-- &ngsp; keeps a real space between the parts, which the template
             compiler would otherwise strip: without it a stat's accessible
             name ran together as "Sp. Atk20". -->
        @if (part() === 'stats') {
        <p class="hp" data-testid="status-hp">
            {{ hpText() }}@if (report().maxHpVitaminMost > 0) {&ngsp;<span
                class="vitamin" [class.unused]="report().maxHpVitaminBoost === 0">{{
                vitaminText(report().maxHpVitaminBoost, report().maxHpVitaminMost)
            }}</span>}
        </p>
        <ul class="stat-grid">
            @for (row of report().baseStats; track row.stat) {
            <li class="stat-cell" [attr.data-stat]="row.stat">
                <span class="stat-name">{{ line(row.label) }}</span>&ngsp;<span class="stat-value">{{
                    row.value
                }}</span>@if (row.vitaminMost > 0) {&ngsp;<span
                    class="vitamin" [class.unused]="row.vitaminBoost === 0">{{
                    vitaminText(row.vitaminBoost, row.vitaminMost)
                }}</span>}
            </li>
            }
        </ul>
        } @else {
        <div class="content">
            <section class="block">
                <p
                    class="block-title"
                    role="heading"
                    [attr.aria-level]="headingLevel()"
                    tabindex="-1"
                    data-lib-focus-target
                    [attr.cdkFocusInitial]="focusFirst() ? '' : null">
                    {{ t('story.status.section.stats') }}
                </p>
                <!-- Six tiles (owner 2026-12-23), the name over the number.
                     HP's words are one sentence that puts "HP" after the
                     numbers or, in Japanese, before them; it is cut there and
                     read in its own order, and only drawn name first. -->
                <div class="tiles-box">
                    <ul class="stat-tiles">
                        <li class="stat-tile" data-testid="status-hp">
                            @for (piece of hpPieces(); track piece.kind) {
                            <span [class]="piece.kind">{{ piece.text }}</span>&ngsp;
                            }
                            @if (report().maxHpVitaminMost > 0) {
                            <span class="vitamin" [class.unused]="report().maxHpVitaminBoost === 0">{{
                                vitaminText(report().maxHpVitaminBoost, report().maxHpVitaminMost)
                            }}</span>
                            }
                        </li>
                        @for (row of report().baseStats; track row.stat) {
                        <li class="stat-tile" [attr.data-stat]="row.stat">
                            <span class="tile-name">{{ line(row.label) }}</span>&ngsp;<span class="tile-value">{{
                                row.value
                            }}</span>@if (row.vitaminMost > 0) {&ngsp;<span
                                class="vitamin" [class.unused]="row.vitaminBoost === 0">{{
                                vitaminText(row.vitaminBoost, row.vitaminMost)
                            }}</span>}
                        </li>
                        }
                    </ul>
                </div>
                @if (report().speciesTotal; as total) {
                <p class="quiet" data-testid="status-species-total">{{ t('story.status.species-total', { total }) }}</p>
                }
            </section>

            <!-- The bag's exclusive items that help this Pokémon (owner
                 2026-12-29): they work unheld, so without this list a
                 working item looked dead. Right under the numbers they add
                 to: below a floor's stage table they were off the screen. -->
            @if (report().bagItems.length > 0) {
            <section class="block" data-testid="status-bag-items">
                <p class="block-title" role="heading" [attr.aria-level]="headingLevel()">
                    {{ t('story.status.section.bag-items') }}
                </p>
                <ul class="rows">
                    @for (item of report().bagItems; track item.itemId) {
                    <li class="row skill" [attr.data-item]="item.itemId">
                        <span class="row-name" [attr.lang]="nameLang(item.itemId)">{{ itemName(item.itemId) }}</span>&ngsp;@if (item.lent) {<span class="lent">{{
                            t('story.status.bag-items.lent')
                        }}</span>&ngsp;}<span class="row-effect" [attr.lang]="item.effect === null ? null : 'en'">{{
                            item.effect ?? statsText(item.stats)
                        }}</span>
                    </li>
                    }
                </ul>
            </section>
            }

            @if (report().stages.length > 0) {
            <section class="block">
                <p class="block-title" role="heading" [attr.aria-level]="headingLevel()">
                    {{ t('story.status.section.stages') }}
                </p>
                @if (!report().stagesChanged) {
                <p class="quiet">{{ t('story.status.stages.none') }}</p>
                }
                <ul class="rows">
                    @for (row of report().stages; track row.stat) {
                    <li class="row" [class.quiet]="row.neutral">
                        <!-- Glyph is decoration: the signed number beside
                             it is what carries the direction (WCAG 1.4.1) -->
                        <span class="glyph" aria-hidden="true">{{ stageGlyph(row.stage) }}</span>
                        <span class="row-name">{{ line(row.label) }}</span>
                        <span class="row-effect">{{ stageText(row) }}</span>
                    </li>
                    }
                </ul>
            </section>
            }

            @if (report().speed; as speed) {
            <section class="block">
                <p class="block-title" role="heading" [attr.aria-level]="headingLevel()">
                    {{ t('story.status.section.speed') }}
                </p>
                <p class="speed-level">
                    {{ t('story.status.speed.level', { level: speedLevelText(speed.level) }) }}
                </p>
                <p class="speed-rule">{{ line(speed.rule) }}</p>
            </section>
            }

            <section class="block">
                <p class="block-title" role="heading" [attr.aria-level]="headingLevel()">
                    {{ t('story.status.section.modifiers') }}
                </p>
                @if (report().modifiers.length === 0) {
                <p class="quiet">{{ t('story.status.modifiers.none') }}</p>
                }
                @for (group of groups(); track group.source) {
                <p class="group-title" role="heading" [attr.aria-level]="headingLevel() + 1">
                    {{ t(sourceKey(group.source)) }}
                </p>
                <ul class="rows">
                    @for (row of group.rows; track row.id) {
                    <li class="row">
                        <span class="row-name">{{ rowName(row.name) }}</span>
                        <span class="row-effect">{{ line(row.effect) }}</span>
                        @if (row.turns !== undefined) {
                        <span class="turns">{{ turnsText(row.turns) }}</span>
                        }
                    </li>
                    }
                </ul>
                }
            </section>

            <!-- Every unlocked IQ skill, read-only (owner 2026-12-06): the
                 team menu's Status panel is where a player looks a Pokémon
                 up, and Chansey's desk, where skills are changed, is not. -->
            @if (report().iqSkills; as skills) {
            <section class="block iq-skills" data-testid="status-iq-skills">
                <p class="block-title" role="heading" [attr.aria-level]="headingLevel()">
                    {{ t('story.status.section.iq-skills') }}
                </p>
                @if (skills.length > 0) {
                <ul class="rows">
                    @for (skill of skills; track skill.name) {
                    <!-- &ngsp;: a real space between name and sentence, or
                         the item's accessible name runs them together. -->
                    <!-- A skill switched off at the team desk (owner
                         2026-12-10) says so in words, inside its own item,
                         so its accessible name carries it; the dimming is
                         a second signal, never the only one. -->
                    <li class="row skill" [class.off]="!skill.on">
                        <span class="row-name">{{ skill.name }}</span>&ngsp;@if (!skill.on) {<span class="skill-off">{{
                            t('story.status.iq-skills.off')
                        }}</span>&ngsp;}<span class="row-effect">{{
                            skill.effect
                        }}</span>
                    </li>
                    }
                </ul>
                }
                @if (teachesIq()) {
                <p class="quiet">{{ t('story.status.iq-skills.none') }}</p>
                }
            </section>
            }
        </div>
        }
    `,
    styles: [
        `
            /* Lengths in em off the host's font size, which the host sets:
               the Status panel's pane says 12px, the desk's card inherits its
               own. Both hosts are CDK panes (screen space), where the zoom
               does the magnifying; the explicit line-height is the pane rule
               (CLAUDE.md, "Line boxes in screen space"). */
            :host {
                display: block;
                line-height: 1.35;
            }

            p {
                margin: 0;
            }

            .content {
                display: flex;
                flex-direction: column;
                gap: var(--ui-space-5);
            }

            .block {
                display: flex;
                flex-direction: column;
                gap: var(--ui-space-2);
            }

            /* No ring is ever drawn on the first one (data-lib-focus-target),
               so it needs none of the room every [tabindex] in a pane gets,
               which set it in from the rows under it and from the others. */
            .block-title {
                padding: 0;
                font-size: 1.08em;
                line-height: 1.15;
                color: var(--pmd-gold-bright);
            }

            .group-title {
                margin: var(--ui-space-3) 0 0;
                font-size: max(var(--ui-text-floor, 0px), 0.92em);
                opacity: 0.75;
            }

            .quiet {
                font-size: max(var(--ui-text-floor, 0px), 0.92em);
                opacity: 0.65;
            }

            /* The full sheet's six tiles, all one width and one height
               whichever of them has a vitamin line (1fr both ways). One row
               as wide as its content where six fit, else three and three
               across the page, else two and two for the largest text on the
               smallest phone. Asked of the box and in em, so the player's
               text size and the host's width both count. */
            .tiles-box {
                container-type: inline-size;
            }

            .stat-tiles {
                display: grid;
                grid-template-columns: repeat(2, minmax(0, 1fr));
                grid-auto-rows: 1fr;
                gap: var(--ui-space-2);
                list-style: none;
                margin: 0;
                padding: 0;
            }

            @container (min-width: 15em) {
                .stat-tiles {
                    grid-template-columns: repeat(3, minmax(0, 1fr));
                }
            }

            @container (min-width: 32em) {
                .stat-tiles {
                    grid-template-columns: repeat(6, minmax(0, 1fr));
                    width: fit-content;
                }
            }

            .stat-tile {
                display: flex;
                flex-direction: column;
                align-items: center;
                min-width: 0;
                padding: var(--ui-space-1) var(--ui-space-4);
                border-radius: var(--ui-radius-sm);
                background: rgba(255, 255, 255, 0.06);
                text-align: center;
                line-height: 1.15;
            }

            .tile-name {
                order: -1;
                font-size: max(var(--ui-text-floor, 0px), 0.92em);
                opacity: 0.75;
            }

            .tile-value {
                font-size: 1.4em;
                color: var(--pmd-gold-bright);
                white-space: nowrap;
            }

            /* The card's own six lines. */
            .stat-grid {
                display: grid;
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .stat-cell {
                display: flex;
                column-gap: var(--ui-space-4);
            }

            .stat-name {
                flex: none;
                min-width: 4.5em;
                color: var(--pmd-info);
            }

            .stat-value {
                color: var(--pmd-gold-bright);
            }

            /* Words first ("Vitamins: 2 of 130"), color third. In a tile it
               takes its own line under the number; in the card it trails
               the number, so every stat stays one line. */
            .vitamin {
                font-size: max(var(--ui-text-floor, 0px), 0.92em);
                color: var(--pmd-ok);
            }

            /* None drunk yet: only the most it takes. */
            .vitamin.unused {
                color: inherit;
                opacity: 0.75;
            }

            .stat-cell .vitamin {
                flex: none;
                white-space: nowrap;
            }

            .hp .vitamin {
                margin-left: var(--ui-space-3);
            }

            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                flex-direction: column;
                gap: var(--ui-space-1);
            }

            .row {
                display: flex;
                align-items: baseline;
                gap: var(--ui-space-3);
                background: rgba(255, 255, 255, 0.06);
                border-radius: calc(3px * var(--ui-chrome, 1));
                padding: calc(3px * var(--ui-chrome, 1)) var(--ui-space-3);
            }

            .row.quiet {
                background: none;
                opacity: 0.55;
            }

            .glyph {
                flex: none;
                width: 1em;
                text-align: center;
            }

            .row-name {
                flex: none;
                min-width: 5.5em;
            }

            .row-effect {
                flex: 1;
                min-width: 0;
                opacity: 0.85;
            }

            .turns {
                flex: none;
                font-size: max(var(--ui-text-floor, 0px), 0.83em);
                color: var(--pmd-gold-bright);
            }

            .speed-level {
                color: var(--pmd-gold-bright);
            }

            /* A skill's or a bag item's effect is a sentence, and its name
               can be three words long: the sentence takes its own line under the name. */
            .row.skill {
                flex-direction: column;
                align-items: stretch;
                gap: 0;
            }

            .row.skill .row-name {
                color: var(--pmd-gold-bright);
            }

            .row.skill .row-effect {
                font-size: max(var(--ui-text-floor, 0px), 0.92em);
            }

            .lent {
                font-size: max(var(--ui-text-floor, 0px), 0.92em);
                color: var(--pmd-info);
            }

            /* The word is what says it is off; the color only repeats it.
               No dimming: the effect line must stay readable (WCAG 1.4.3). */
            .skill-off {
                flex: none;
                color: var(--pmd-warn);
            }
        `,
    ],
})
export class StatusSheetComponent {
    protected readonly t = injectText();
    private readonly language = inject(PAGE_LANGUAGE);

    /** `describeStatus()`'s answer: the only source of a number here. */
    readonly report = input.required<StatusReport>();

    /** Nothing learned from IQ yet: the section says how, under what the Pokémon knows anyway. */
    protected readonly teachesIq = computed(() => knowsOnlyFirstIqSkills(this.report().iqSkills ?? []));
    readonly part = input<StatusSheetPart>('full');
    /** The `aria-level` of the section headings; groups take one below. */
    readonly headingLevel = input(3);
    /** Make the first heading the dialog's initial focus (`cdkFocusInitial`). */
    readonly focusFirst = input(false);

    /** Modifier rows grouped by family, empty families dropped. */
    protected readonly groups = computed(() =>
        SOURCES.map(source => ({
            source,
            rows: this.report().modifiers.filter(row => row.source === source),
        })).filter(group => group.rows.length > 0),
    );

    protected readonly hpText = computed(() =>
        this.t('story.status.hp', { hp: this.report().hp, max: this.report().maxHp }),
    );

    /**
     * The HP line cut into the numbers and the word beside them ("89 / 89"
     * and "HP"), in the pack's own order: nothing reworded, so the tile reads
     * out as the line does.
     */
    protected readonly hpPieces = computed(() => {
        const text = this.hpText();
        const numbers = `${this.report().hp} / ${this.report().maxHp}`;
        const at = text.indexOf(numbers);
        if (at < 0) return [{ kind: 'tile-value', text }];
        const name = { kind: 'tile-name', text: (text.slice(0, at) + text.slice(at + numbers.length)).trim() };
        const value = { kind: 'tile-value', text: numbers };
        return at > 0 ? [name, value] : [value, name];
    });

    /** Resolve a `LogLine` — nested params included — at render time. */
    protected line(value: LogLine): string {
        return translateLine(value, (key, params) => this.t(key, params));
    }

    /** A registry name as itself; a status or weather in the player's language. */
    protected rowName(name: string | LogLine): string {
        return typeof name === 'string' ? name : this.line(name);
    }

    protected itemName(itemId: string): string {
        return itemNameText(itemId, (key, params) => this.t(key, params));
    }

    /** `en` on a name shown in English on a page that is not (WCAG 3.1.2). */
    protected nameLang(itemId: string): 'en' | null {
        return itemNameLang(itemId, this.language());
    }

    /** "Attack +10 and Defense +7". */
    protected statsText(stats: readonly LogLine[]): string {
        return joinNames(stats.map(stat => this.line(stat)), this.language());
    }

    protected vitaminText(amount: number, most: number): string {
        return this.t('story.status.vitamin', { amount, most });
    }

    protected sourceKey(source: ModifierSource): string {
        return SOURCE_KEY[source];
    }

    protected stageGlyph(stage: number): string {
        return stage > 0 ? '▲' : stage < 0 ? '▼' : '·';
    }

    /** "+2 (x1.25)" / "-4 (x0.63)" / "normal". */
    protected stageText(row: { stage: number; multiplier: number; neutral: boolean }): string {
        if (row.neutral) return this.t('story.status.stage.neutral');
        return this.t(row.stage > 0 ? 'story.status.stage.up' : 'story.status.stage.down', {
            stage: Math.abs(row.stage),
            multiplier: row.multiplier,
        });
    }

    /** Half speed is the one level that is not a whole number of turns. */
    protected speedLevelText(level: number): string {
        return level < 1 ? '½' : String(level);
    }

    protected turnsText(turns: number): string {
        return this.t(turns === 1 ? 'story.status.turns-one' : 'story.status.turns', { turns });
    }
}
