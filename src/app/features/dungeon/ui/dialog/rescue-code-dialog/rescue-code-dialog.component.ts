import {
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import type { ElementRef, WritableSignal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Grid, GridCell, GridCellWidget, GridRow } from '@angular/aria/grid';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { ProgressService } from '../../../../../core/services/progress/progress.service';
import { TEAM_AWAITING_RESCUE_KEY } from '../../../../../core/services/save/parked-job';
import { RescueCodeService } from '../../../services/rescue-code.service';
import type {
    AcceptSosOutcome,
    MissionRunRefusal,
    RedeemAokOutcome,
    RescueCodeOutboxEntry,
    RescueCodeReading,
    RescueCodeRejection,
    RescueCodeResultOf,
} from '../../../services/rescue-code.service';
import { DUNGEON_REGISTRY, dungeonName, type DungeonDef } from '../../../../../shared/config/dungeon-registry';
import { BOARD } from '../../../../../shared/config/balance.config';
import {
    RESCUE_CODE_ALPHABET,
    RESCUE_CODE_LENGTH,
    formatRescueCode,
    normalizeRescueCode,
} from '../../../lib/rescue-code/rescue-code';
import { LibCopyDirective, LibGameButtonDirective } from '@singularity/ngx-ui';

/** What the dialog was opened to show, if anything. */
export interface RescueCodeDialogData {
    /** A code to hand out — the player's own SOS, or an A-OK they owe. */
    show?: {
        code: string;
        title: string;
        body: string;
    };
}

export type RescueCodeDialogResult =
    | { action: 'accepted'; dungeonId: string; dungeonName: string }
    | { action: 'revived'; dungeonId: string; dungeonName: string }
    | null;

/** Eight per row — a 4x8 pad, which is what 32 glyphs wants to be. */
const KEYS_PER_ROW = 8;

/**
 * Rescue codes (doc 16 tier 3): hand one out, or type one in.
 *
 * The offline half of the rescue board. A fallen team reads its SOS code
 * out; whoever types it in generates the identical dungeon from the
 * identical seed and goes to get them, with no account, no server and no
 * second player online at the same time.
 *
 * ## Three input worlds, one dialog (doc 05 §7 / WCAG 2.1.1)
 *
 * - **Keyboard and touch** type into the field, which is also where a
 *   pasted code lands. Nothing else is needed for either.
 * - **A gamepad cannot type**, so the glyph pad below the field is the pad's
 *   entry method, and it is an `@angular/aria` grid: four rows of eight
 *   glyphs the d-pad walks in two dimensions, wrapping both ways, so any
 *   glyph is a handful of presses away rather than thirty.
 *
 * The pad's last row holds Back, Clear and Use — deliberately INSIDE the
 * grid. `DialogService` treats anything with `role="grid"` as owning the
 * arrow keys and stops walking its own roving order there, so a pad player
 * who entered the grid could not leave it if the actions sat outside; with
 * them inside, everything the entry flow needs is reachable from where the
 * d-pad already is, and "Done" hands focus back to the field.
 *
 * ## Mission codes (doc 16 "mission share")
 *
 * "Share an expedition" mints a `mission` code — a dungeon and the seed a
 * run there will use — through the same encoder as every other kind. The
 * dungeon is picked with Previous / Next buttons rather than a native
 * select, because a controller's A opens a select's OS dropdown and then
 * cannot drive it. Typing a mission code in turns Use into "Start run on
 * this seed", which launches through the square's own entry path
 * (`RescueCodeService.startMissionRun`); a refusal is a keyed sentence in
 * the status line, never a colour. Every line the dialog writes itself is
 * i18n-keyed, in the rescue_code block of the story packs; a handout's
 * title and body arrive already worded from whoever opened it.
 */
@Component({
    selector: 'app-rescue-code-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibCopyDirective, LibGameButtonDirective, PmdDialogFrameComponent, Grid, GridRow, GridCell, GridCellWidget],
    template: `
        <app-pmd-dialog-frame [label]="t('story.rescue_code.title')">
            <h2 class="title" pmdDialogHeader>{{ t('story.rescue_code.title') }}</h2>

            <!-- First on the screen (#chat 2026-12-06: the all-clear code sat
                 at the very bottom, under the pad and the mission share, and
                 a rescued player waited on a code nobody found). -->
            @if (outbox().length) {
            <section class="outbox" aria-labelledby="pmd-rescue-outbox-title">
                <h3 class="section" id="pmd-rescue-outbox-title">{{ t('story.rescue_code.outbox.title') }}</h3>
                <p class="body">{{ t('story.rescue_code.outbox.body') }}</p>
                <ul class="rows">
                    @for (entry of outbox(); track entry.code) {
                    <li class="row">
                        <span class="where">{{ outboxWhere(entry) }}</span>
                        <code class="mono">{{ pretty(entry.code) }}</code>
                        <button
                            type="button"
                            libGameBtn variant="secondary"
                            class="copy-outbox"
                            [attr.aria-label]="outboxCopyLabel(entry)"
                            [libCopy]="pretty(entry.code)"
                            [libCopyMessage]="t('story.rescue_code.copied')"
                            [libCopyFailedMessage]="t('story.rescue_code.copy_failed', { code: pretty(entry.code) })"
                            #outboxCopy="libCopy"
                            (click)="lastOutboxCopy.set(outboxCopy)">
                            {{ t('story.rescue_code.copy') }}
                        </button>
                        <button
                            type="button"
                            libGameBtn variant="secondary"
                            [attr.aria-label]="outboxSentLabel(entry)"
                            (click)="sent(entry)">
                            {{ t('story.rescue_code.outbox.sent') }}
                        </button>
                    </li>
                    }
                </ul>
                <!-- Not a live region: libCopy has already announced it. -->
                <p class="status copy-status">{{ lastOutboxCopy()?.message() }}</p>
            </section>
            }

            @if (data.show; as handout) {
            <section class="handout" aria-labelledby="pmd-rescue-handout-title">
                <h3 class="section" id="pmd-rescue-handout-title">{{ handout.title }}</h3>
                <p class="body">{{ handout.body }}</p>
                <div class="field-row">
                    <label class="sr-only" for="pmd-rescue-out">{{ t('story.rescue_code.handout_label') }}</label>
                    <input
                        id="pmd-rescue-out"
                        class="code-field"
                        type="text"
                        readonly
                        spellcheck="false"
                        [value]="prettyHandout()"
                        (focus)="selectAll($event)" />
                    <button
                        type="button"
                        libGameBtn
                        variant="secondary"
                        class="copy-handout"
                        [libCopy]="prettyHandout()"
                        [libCopyMessage]="t('story.rescue_code.copied')"
                        [libCopyFailedMessage]="t('story.rescue_code.copy_failed', { code: prettyHandout() })"
                        #handoutCopy="libCopy">
                        {{ t('story.rescue_code.copy') }}
                    </button>
                </div>
                <!-- Not a live region: libCopy has already announced it. -->
                <p class="status copy-status">{{ handoutCopy.message() }}</p>
            </section>
            }

            <section class="entry" aria-labelledby="pmd-rescue-entry-title">
                <h3 class="section" id="pmd-rescue-entry-title">{{ t('story.rescue_code.entry_title') }}</h3>
                <div class="field-row">
                    <label class="sr-only" for="pmd-rescue-in">{{ t('story.rescue_code.entry_label') }}</label>
                    <input
                        #entry
                        id="pmd-rescue-in"
                        class="code-field"
                        type="text"
                        autocomplete="off"
                        spellcheck="false"
                        inputmode="text"
                        [attr.aria-describedby]="'pmd-rescue-status'"
                        [value]="pretty()"
                        (input)="onType($event)"
                        (keydown.enter)="use()" />
                    <button
                        type="button"
                        libGameBtn variant="secondary"
                        [disabled]="!complete() || starting()"
                        (click)="use()">
                        {{ useLabel() }}
                    </button>
                </div>

                <p class="status" id="pmd-rescue-status" role="status">{{ status() }}</p>

                <!-- The pad's keyboard. Hidden from assistive tech is WRONG
                     here (it is the only way some players type at all), so it
                     is a labelled grid rather than decoration. -->
                <div
                    class="keypad"
                    ngGrid
                    focusMode="roving"
                    rowWrap="continuous"
                    colWrap="continuous"
                    [attr.aria-label]="t('story.rescue_code.pad.aria')">
                    @for (row of keyRows; track $index) {
                    <div class="key-row" ngGridRow [rowIndex]="$index + 1">
                        @for (glyph of row; track glyph) {
                        <span class="key-cell" ngGridCell [colIndex]="$index + 1">
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="key"
                                ngGridCellWidget
                                [attr.aria-label]="t('story.rescue_code.pad.add', { glyph })"
                                (click)="append(glyph)">
                                {{ glyph }}
                            </button>
                        </span>
                        }
                    </div>
                    }
                    <div class="key-row actions" ngGridRow [rowIndex]="keyRows.length + 1">
                        <span class="key-cell wide" ngGridCell [colIndex]="1" [colSpan]="2">
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="key"
                                ngGridCellWidget
                                (click)="backspace()">
                                {{ t('story.rescue_code.pad.back') }}
                            </button>
                        </span>
                        <span class="key-cell wide" ngGridCell [colIndex]="3" [colSpan]="2">
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="key"
                                ngGridCellWidget
                                (click)="clear()">
                                {{ t('story.rescue_code.pad.clear') }}
                            </button>
                        </span>
                        <span class="key-cell wide" ngGridCell [colIndex]="5" [colSpan]="2">
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="key"
                                ngGridCellWidget
                                [disabled]="!complete() || starting()"
                                (click)="use()">
                                {{ t('story.rescue_code.pad.use') }}
                            </button>
                        </span>
                        <span class="key-cell wide" ngGridCell [colIndex]="7" [colSpan]="2">
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="key"
                                ngGridCellWidget
                                (click)="leaveKeypad()">
                                {{ t('story.rescue_code.pad.done') }}
                            </button>
                        </span>
                    </div>
                </div>
            </section>

            <section class="share" aria-labelledby="pmd-rescue-share-title">
                <h3 class="section" id="pmd-rescue-share-title">
                    {{ t('story.rescue_code.mission.share_title') }}
                </h3>
                @if (shareDungeon(); as dungeon) {
                <p class="body">{{ t('story.rescue_code.mission.share_body') }}</p>
                <div class="field-row stepper" role="group" aria-labelledby="pmd-rescue-share-pick">
                    <span class="pick-label" id="pmd-rescue-share-pick">{{
                        t('story.rescue_code.mission.dungeon_label')
                    }}</span>
                    <button
                        type="button"
                        libGameBtn variant="secondary"
                        [attr.aria-label]="t('story.rescue_code.mission.prev_aria')"
                        (click)="stepShare(-1)">
                        {{ t('story.rescue_code.mission.prev') }}
                    </button>
                    <span class="pick-value" aria-live="polite">{{
                        t('story.rescue_code.mission.dungeon_value', {
                            dungeon: nameOf(dungeon),
                            position: shareIndex() + 1,
                            total: shareable().length,
                        })
                    }}</span>
                    <button
                        type="button"
                        libGameBtn variant="secondary"
                        [attr.aria-label]="t('story.rescue_code.mission.next_aria')"
                        (click)="stepShare(1)">
                        {{ t('story.rescue_code.mission.next') }}
                    </button>
                </div>
                <div class="field-row">
                    <label class="sr-only" for="pmd-rescue-share-out">{{
                        t('story.rescue_code.mission.code_label', { dungeon: nameOf(dungeon) })
                    }}</label>
                    <input
                        id="pmd-rescue-share-out"
                        class="code-field"
                        type="text"
                        readonly
                        spellcheck="false"
                        [attr.aria-describedby]="'pmd-rescue-share-status'"
                        [value]="prettyShare()"
                        (focus)="selectAll($event)" />
                    <button
                        type="button"
                        libGameBtn variant="secondary"
                        class="copy-share"
                        [attr.aria-label]="t('story.rescue_code.mission.copy_aria')"
                        [libCopy]="prettyShare()"
                        [libCopyMessage]="t('story.rescue_code.copied')"
                        [libCopyFailedMessage]="t('story.rescue_code.copy_failed', { code: prettyShare() })"
                        #shareCopy="libCopy">
                        {{ t('story.rescue_code.mission.copy') }}
                    </button>
                </div>
                <!-- Not a live region: libCopy has already announced it. -->
                <p class="status copy-status">{{ shareCopy.message() }}</p>
                <div class="field-row actions-row">
                    <button type="button" libGameBtn variant="secondary" (click)="rerollShare()">
                        {{ t('story.rescue_code.mission.reroll') }}
                    </button>
                    <button
                        type="button"
                        libGameBtn variant="secondary"
                        [disabled]="starting()"
                        (click)="startShared()">
                        {{ t('story.rescue_code.mission.start') }}
                    </button>
                </div>
                <p class="status" id="pmd-rescue-share-status" role="status">{{ shareNotice() }}</p>
                } @else {
                <p class="body">{{ t('story.rescue_code.mission.none_open') }}</p>
                }
            </section>

        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 520px;
            }

            .title {
                margin: 0;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .section {
                margin: 0 0 4px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.4;
                color: var(--pmd-gold-bright, #ffd86b);
            }

            .body {
                margin: 0 0 8px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }

            section {
                margin-bottom: 14px;
            }

            .field-row {
                display: flex;
                gap: 8px;
                align-items: stretch;
            }

            .code-field {
                flex: 1;
                min-width: 0;
                padding: 8px 10px;
                font-family: ui-monospace, "Courier New", monospace;
                font-size: calc(15px * var(--ui-font-scale, 1));
                line-height: 1.4;
                letter-spacing: 0.08em;
                text-transform: uppercase;
                color: #fff;
                background: rgba(0, 0, 0, 0.45);
                /* A colour, not --pmd-menu-border: that token is a
                   border-IMAGE value (url(...) 8), which makes a border
                   shorthand invalid, so the declaration was dropped and no
                   edge drawn. White at 0.5 is >= 4.6:1 against both the dialog
                   frame's navy and this element's own fill (WCAG 1.4.11);
                   --hud-panel-border, at 0.28, is only 2.5:1. */
                border: 2px solid rgba(255, 255, 255, 0.5);
                border-radius: 4px;
            }

            .status {
                margin: 8px 0 10px;
                min-height: 2.8em;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.4;
            }

            /* A copy outcome takes room only while it has something to say. */
            .copy-status {
                min-height: 0;
            }
            .copy-status:empty {
                display: none;
            }

            .keypad {
                display: flex;
                flex-direction: column;
                gap: 4px;
            }

            .key-row {
                display: flex;
                gap: 4px;
            }

            .key-cell {
                display: flex;
                flex: 1 1 0;
            }

            .key-cell.wide {
                flex: 2 1 0;
            }

            .key {
                flex: 1;
                /* 5px is the focus ring's inset (dialog-focus-indicator.spec):
                   anything tighter and the ring is painted over the glyph. */
                padding: 6px 5px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            .rows {
                margin: 0;
                padding: 0;
                list-style: none;
                display: flex;
                flex-direction: column;
                gap: 4px;
            }

            .row {
                display: flex;
                gap: 8px;
                align-items: center;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.4;
            }

            .where {
                flex: 1;
                min-width: 0;
            }

            .mono {
                font-family: ui-monospace, "Courier New", monospace;
                letter-spacing: 0.06em;
            }

            .stepper {
                align-items: center;
                margin-bottom: 8px;
            }

            .pick-label {
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.4;
            }

            .pick-value {
                flex: 1;
                min-width: 0;
                text-align: center;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.4;
            }

            .actions-row {
                justify-content: flex-end;
                margin-top: 8px;
            }

            /* Visible to assistive tech, not to the eye — the fields carry
               their own visible headings, so a second on-screen label would
               only repeat them. */
            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                padding: 0;
                margin: -1px;
                overflow: hidden;
                clip-path: inset(50%);
                white-space: nowrap;
            }
        `,
    ],
})
export class RescueCodeDialogComponent {
    protected readonly dialogRef = inject<DialogRef<RescueCodeDialogResult>>(DialogRef);
    protected readonly data = inject<RescueCodeDialogData>(DIALOG_DATA, { optional: true }) ?? {};
    private readonly codes = inject(RescueCodeService);
    private readonly trans = inject(TranslationService);
    private readonly progress = inject(ProgressService);

    private readonly entry = viewChild<ElementRef<HTMLInputElement>>('entry');

    /** What the player has typed so far, already normalised to the alphabet. */
    protected readonly typed = signal('');
    protected readonly notice = signal('');
    protected readonly outbox = signal<RescueCodeOutboxEntry[]>(this.codes.outbox());
    /** A mission launch is in flight — Use and Start stay down until it answers. */
    protected readonly starting = signal(false);

    // ─── sharing an expedition (mission codes) ───

    /** Registry dungeons this save can enter — the only ones worth sharing. */
    protected readonly shareable = computed(() =>
        DUNGEON_REGISTRY.filter(dungeon => this.progress.isUnlocked(dungeon.id)),
    );
    protected readonly shareIndex = signal(0);
    protected readonly shareDungeon = computed(() => {
        const list = this.shareable();
        return list.length ? list[Math.min(this.shareIndex(), list.length - 1)] : null;
    });
    /** The seed the shared run will use; rolled once, rerolled on request. */
    private readonly shareSeed = signal(this.codes.freshMissionSeed());
    protected readonly shareCode = computed(() => {
        const dungeon = this.shareDungeon();
        return dungeon ? this.codes.missionCodeFor(dungeon.id, this.shareSeed()) : null;
    });
    protected readonly shareNotice = signal('');
    /** Mission Copy; a new dungeon or seed is a new code, so its message goes. */
    private readonly shareCopier = viewChild<LibCopyDirective>('shareCopy');
    /** The outbox Copy pressed last; the line under the list shows what it did. */
    protected readonly lastOutboxCopy = signal<LibCopyDirective | null>(null);

    protected readonly keyRows: string[][] = Array.from(
        { length: Math.ceil(RESCUE_CODE_ALPHABET.length / KEYS_PER_ROW) },
        (_, row) => [...RESCUE_CODE_ALPHABET.slice(row * KEYS_PER_ROW, (row + 1) * KEYS_PER_ROW)],
    );

    protected readonly complete = computed(() => this.typed().length === RESCUE_CODE_LENGTH);

    /** Use says what it will DO — for a mission code, start the run. */
    protected readonly useLabel = computed(() => {
        const reading = this.reading();
        return reading?.ok && reading.code.kind === 'mission'
            ? this.t('story.rescue_code.mission.start')
            : this.t('story.rescue_code.use_code');
    });

    /** The reading of whatever is typed — the status line's source. */
    private readonly reading = computed<RescueCodeResultOf | null>(() =>
        this.complete() ? this.codes.read(this.typed()) : null,
    );

    protected readonly status = computed(() => {
        const notice = this.notice();
        if (notice) return notice;
        const typed = this.typed();
        if (typed.length === 0) {
            return this.t('story.rescue_code.intro', { length: RESCUE_CODE_LENGTH });
        }
        const reading = this.reading();
        if (!reading) return this.t('story.rescue_code.progress', { count: typed.length, length: RESCUE_CODE_LENGTH });
        if (!reading.ok) return this.rejection(reading);
        const dungeon = this.nameOf(reading.dungeon);
        switch (reading.code.kind) {
            case 'sos':
                return reading.speciesName
                    ? this.t('story.rescue_code.reading.sos_named', {
                          species: reading.speciesName,
                          floor: reading.code.floor,
                          dungeon,
                      })
                    : this.t('story.rescue_code.reading.sos', { floor: reading.code.floor, dungeon });
            case 'a-ok':
                return this.t('story.rescue_code.reading.a_ok', { dungeon });
            case 'thank-you':
                return this.t('story.rescue_code.reading.thank_you', { dungeon });
            case 'mission':
                return this.t('story.rescue_code.mission.reading', {
                    dungeon: this.nameOf(reading.dungeon),
                });
        }
    });

    /** One keyed string; a missing key renders as the key (StoryScript rule). */
    protected t(key: string, params?: Record<string, string | number>): string {
        const value: unknown = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    /** A dungeon's name in the player's language. */
    protected nameOf(def: DungeonDef): string {
        return dungeonName(key => this.t(key), def);
    }

    /** An outbox row's place line: who (if the code named them), where, which floor. */
    protected outboxWhere(entry: RescueCodeOutboxEntry): string {
        const params = { name: entry.rescued ?? '', dungeon: entry.dungeonId, floor: entry.floor };
        return entry.rescued
            ? this.t('story.rescue_code.outbox.where', params)
            : this.t('story.rescue_code.outbox.where_unnamed', params);
    }

    protected outboxCopyLabel(entry: RescueCodeOutboxEntry): string {
        return entry.rescued
            ? this.t('story.rescue_code.outbox.copy_aria', { name: entry.rescued })
            : this.t('story.rescue_code.outbox.copy_aria_unnamed');
    }

    protected outboxSentLabel(entry: RescueCodeOutboxEntry): string {
        return entry.rescued
            ? this.t('story.rescue_code.outbox.sent_aria', { name: entry.rescued })
            : this.t('story.rescue_code.outbox.sent_aria_unnamed');
    }

    protected prettyHandout(): string {
        return this.data.show ? formatRescueCode(this.data.show.code) : '';
    }

    protected pretty(code?: string): string {
        return formatRescueCode(code ?? this.typed());
    }

    protected onType(event: Event): void {
        const input = event.target as HTMLInputElement;
        this.set(normalizeRescueCode(input.value));
        // Re-render the grouped form under the caret the player is at the
        // end of anyway — every edit here is an append or a paste.
        input.value = this.pretty();
    }

    protected append(glyph: string): void {
        if (this.typed().length >= RESCUE_CODE_LENGTH) return;
        this.set(this.typed() + glyph);
        this.syncField();
    }

    protected backspace(): void {
        this.set(this.typed().slice(0, -1));
        this.syncField();
    }

    protected clear(): void {
        this.set('');
        this.syncField();
    }

    protected leaveKeypad(): void {
        this.entry()?.nativeElement.focus();
    }

    protected selectAll(event: Event): void {
        (event.target as HTMLInputElement).select();
    }

    protected prettyShare(): string {
        const code = this.shareCode();
        return code ? formatRescueCode(code) : '';
    }

    /** Previous / Next through the open dungeons, wrapping both ways. */
    protected stepShare(direction: 1 | -1): void {
        const count = this.shareable().length;
        if (!count) return;
        this.shareIndex.set((this.shareIndex() + direction + count) % count);
        this.shareNotice.set('');
        this.shareCopier()?.reset();
    }

    protected rerollShare(): void {
        this.shareSeed.set(this.codes.freshMissionSeed());
        this.shareCopier()?.reset();
        const dungeon = this.shareDungeon();
        this.shareNotice.set(
            dungeon
                ? this.t('story.rescue_code.mission.rerolled', { dungeon: this.nameOf(dungeon) })
                : '',
        );
    }

    /** The issuer walks their own code's floors — the same start a friend's does. */
    protected async startShared(): Promise<void> {
        const code = this.shareCode();
        if (!code) return;
        const reading = this.codes.read(code);
        if (reading.ok) await this.startMission(reading, this.shareNotice);
    }

    protected sent(entry: RescueCodeOutboxEntry): void {
        // Its row (and the Copy that spoke last, if it was this one) goes.
        this.lastOutboxCopy.set(null);
        this.codes.forgetAok(entry.code);
        this.outbox.set(this.codes.outbox());
    }

    /** Take the typed code and do what its kind says. */
    protected async use(): Promise<void> {
        const reading = this.reading();
        if (!reading) return;
        if (!reading.ok) {
            this.notice.set(this.rejection(reading));
            return;
        }
        switch (reading.code.kind) {
            case 'sos': {
                const outcome = await this.codes.acceptSosCode(reading);
                if (outcome === 'accepted') {
                    this.dialogRef.close({
                        action: 'accepted',
                        dungeonId: reading.dungeon.id,
                        dungeonName: this.nameOf(reading.dungeon),
                    });
                    return;
                }
                this.notice.set(this.t(ACCEPT_NOTICES[outcome], { count: BOARD.maxAcceptedRescues, dungeon: this.nameOf(reading.dungeon) }));
                return;
            }
            case 'a-ok': {
                const outcome = await this.codes.redeemAokCode(reading);
                if (outcome === 'revived') {
                    this.dialogRef.close({
                        action: 'revived',
                        dungeonId: reading.dungeon.id,
                        dungeonName: this.nameOf(reading.dungeon),
                    });
                    return;
                }
                this.notice.set(this.t(REDEEM_NOTICES[outcome]));
                return;
            }
            case 'thank-you': {
                // The loop closing: their game says they got home, so the
                // reminder to send them anything can go.
                const owed = this.outbox().find(e => e.dungeonId === reading.dungeon.id);
                if (owed) this.sent(owed);
                this.notice.set(this.t('story.rescue_code.home'));
                return;
            }
            case 'mission':
                await this.startMission(reading, this.notice);
                return;
        }
    }

    /**
     * Start a run on a mission code's seed. On success the launch closes
     * every dialog (this one included) on its way into the dungeon, so only
     * a refusal ever comes back here — as a sentence on `line`.
     */
    private async startMission(
        reading: RescueCodeReading,
        line: WritableSignal<string>,
    ): Promise<void> {
        if (this.starting()) return;
        const dungeon = this.nameOf(reading.dungeon);
        this.starting.set(true);
        line.set(this.t('story.rescue_code.mission.starting', { dungeon }));
        try {
            const outcome = await this.codes.startMissionRun(reading);
            if (outcome !== 'started') line.set(this.t(MISSION_REFUSALS[outcome], { dungeon }));
        } finally {
            this.starting.set(false);
        }
    }

    /** A code that did not read, in the player's language. */
    private rejection(reading: RescueCodeRejection): string {
        return this.t(REJECTIONS[reading.error], { ...reading.params });
    }

    private set(code: string): void {
        this.typed.set(code.slice(0, RESCUE_CODE_LENGTH));
        this.notice.set('');
    }

    private syncField(): void {
        const field = this.entry()?.nativeElement;
        if (field) field.value = this.pretty();
    }
}

/** One keyed sentence per way a typed code can fail to read. */
const REJECTIONS: Record<RescueCodeRejection['error'], string> = {
    empty: 'story.rescue_code.error.empty',
    length: 'story.rescue_code.error.length',
    charset: 'story.rescue_code.error.charset',
    checksum: 'story.rescue_code.error.checksum',
    format: 'story.rescue_code.error.format',
    reserved: 'story.rescue_code.error.reserved',
    field: 'story.rescue_code.error.field',
    generator: 'story.rescue_code.error.generator',
    'unknown-dungeon': 'story.rescue_code.error.unknown_dungeon',
};

/** One keyed sentence per way a mission code's run can be refused. */
const MISSION_REFUSALS: Record<MissionRunRefusal, string> = {
    'wrong-kind': 'story.rescue_code.mission.refusal.wrong_kind',
    'in-run': 'story.rescue_code.mission.refusal.in_run',
    'not-in-town': 'story.rescue_code.mission.refusal.not_in_town',
    locked: 'story.rescue_code.mission.refusal.locked',
    sos: TEAM_AWAITING_RESCUE_KEY,
    parked: 'story.rescue_code.mission.refusal.parked',
    'rescue-here': 'story.rescue_code.mission.refusal.rescue_here',
    'seed-unreachable': 'story.rescue_code.mission.refusal.seed_unreachable',
    'seed-retired': 'story.rescue_code.mission.refusal.seed_retired',
};

/** One keyed sentence per way an SOS code can be refused. */
const ACCEPT_NOTICES: Record<Exclude<AcceptSosOutcome, 'accepted'>, string> = {
    'wrong-kind': 'story.rescue_code.accept.wrong_kind',
    'own-run': 'story.rescue_code.accept.own_run',
    locked: 'story.rescue_code.accept.locked',
    sos: TEAM_AWAITING_RESCUE_KEY,
    duplicate: 'story.rescue_code.accept.duplicate',
    full: 'story.rescue_code.accept.full',
    'rescues-full': 'story.rescue_code.accept.rescues_full',
    expedition: 'story.rescue_code.accept.expedition',
};

/** What an all-clear that did not thaw a run says, keyed by why. */
const REDEEM_NOTICES: Record<Exclude<RedeemAokOutcome, 'revived'>, string> = {
    'wrong-kind': 'story.rescue_code.redeem.wrong_kind',
    'no-match': 'story.rescue_code.redeem.no_match',
    'board-unreachable': 'story.rescue_code.redeem.board_unreachable',
    'board-rescued': 'story.rescue_code.redeem.board_rescued',
};
