import {
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import type { ElementRef } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Grid, GridCell, GridCellWidget, GridRow } from '@angular/aria/grid';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { RescueCodeService } from '../../../../core/services/rescue/rescue-code.service';
import type {
    RescueCodeOutboxEntry,
    RescueCodeResultOf,
} from '../../../../core/services/rescue/rescue-code.service';
import {
    RESCUE_CODE_ALPHABET,
    RESCUE_CODE_LENGTH,
    formatRescueCode,
    normalizeRescueCode,
} from '../../../lib/rescue-code/rescue-code';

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
 */
@Component({
    selector: 'app-rescue-code-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [PmdDialogFrameComponent, Grid, GridRow, GridCell, GridCellWidget],
    template: `
        <app-pmd-dialog-frame label="Rescue codes">
            <h2 class="title">Rescue codes</h2>

            @if (data.show; as handout) {
            <section class="handout" aria-labelledby="pmd-rescue-handout-title">
                <h3 class="section" id="pmd-rescue-handout-title">{{ handout.title }}</h3>
                <p class="body">{{ handout.body }}</p>
                <div class="field-row">
                    <label class="sr-only" for="pmd-rescue-out">Your rescue code</label>
                    <input
                        id="pmd-rescue-out"
                        class="code-field"
                        type="text"
                        readonly
                        spellcheck="false"
                        [value]="prettyHandout()"
                        (focus)="selectAll($event)" />
                    <button type="button" class="pmd-button" (click)="copy(handout.code)">
                        Copy
                    </button>
                </div>
            </section>
            }

            <section class="entry" aria-labelledby="pmd-rescue-entry-title">
                <h3 class="section" id="pmd-rescue-entry-title">Type a code</h3>
                <div class="field-row">
                    <label class="sr-only" for="pmd-rescue-in">Rescue code</label>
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
                        class="pmd-button"
                        [disabled]="!complete()"
                        (click)="use()">
                        Use code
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
                    aria-label="Rescue code glyphs">
                    @for (row of keyRows; track $index) {
                    <div class="key-row" ngGridRow [rowIndex]="$index + 1">
                        @for (glyph of row; track glyph) {
                        <span class="key-cell" ngGridCell [colIndex]="$index + 1">
                            <button
                                type="button"
                                class="pmd-button key"
                                ngGridCellWidget
                                [attr.aria-label]="'Add ' + glyph"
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
                                class="pmd-button key"
                                ngGridCellWidget
                                (click)="backspace()">
                                Back
                            </button>
                        </span>
                        <span class="key-cell wide" ngGridCell [colIndex]="3" [colSpan]="2">
                            <button
                                type="button"
                                class="pmd-button key"
                                ngGridCellWidget
                                (click)="clear()">
                                Clear
                            </button>
                        </span>
                        <span class="key-cell wide" ngGridCell [colIndex]="5" [colSpan]="2">
                            <button
                                type="button"
                                class="pmd-button key"
                                ngGridCellWidget
                                [disabled]="!complete()"
                                (click)="use()">
                                Use
                            </button>
                        </span>
                        <span class="key-cell wide" ngGridCell [colIndex]="7" [colSpan]="2">
                            <button
                                type="button"
                                class="pmd-button key"
                                ngGridCellWidget
                                (click)="leaveKeypad()">
                                Done
                            </button>
                        </span>
                    </div>
                </div>
            </section>

            @if (outbox().length) {
            <section class="outbox" aria-labelledby="pmd-rescue-outbox-title">
                <h3 class="section" id="pmd-rescue-outbox-title">Codes to send back</h3>
                <p class="body">
                    You reached these teams. Send each one their code so their game can bring
                    them home.
                </p>
                <ul class="rows">
                    @for (entry of outbox(); track entry.code) {
                    <li class="row">
                        <span class="where"
                            >{{ entry.rescued ?? 'A team' }} — {{ entry.dungeonId }} F{{
                                entry.floor
                            }}</span
                        >
                        <code class="mono">{{ pretty(entry.code) }}</code>
                        <button
                            type="button"
                            class="pmd-button"
                            [attr.aria-label]="'Copy the code for ' + (entry.rescued ?? 'a team')"
                            (click)="copy(entry.code)">
                            Copy
                        </button>
                        <button
                            type="button"
                            class="pmd-button"
                            [attr.aria-label]="'Mark the code for ' + (entry.rescued ?? 'a team') + ' as sent'"
                            (click)="sent(entry)">
                            Sent
                        </button>
                    </li>
                    }
                </ul>
            </section>
            }

            <button type="button" class="pmd-button close" pmdDialogFooter (click)="dialogRef.close(null)">
                Close
            </button>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 520px;
            }

            .title {
                margin: 0 0 6px;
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
                border: 2px solid var(--pmd-menu-border, #8a6a2f);
                border-radius: 4px;
            }

            .status {
                margin: 8px 0 10px;
                min-height: 2.8em;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.4;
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

            .close {
                align-self: flex-end;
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

    private readonly entry = viewChild<ElementRef<HTMLInputElement>>('entry');

    /** What the player has typed so far, already normalised to the alphabet. */
    protected readonly typed = signal('');
    protected readonly notice = signal('');
    protected readonly outbox = signal<RescueCodeOutboxEntry[]>(this.codes.outbox());

    protected readonly keyRows: string[][] = Array.from(
        { length: Math.ceil(RESCUE_CODE_ALPHABET.length / KEYS_PER_ROW) },
        (_, row) => [...RESCUE_CODE_ALPHABET.slice(row * KEYS_PER_ROW, (row + 1) * KEYS_PER_ROW)],
    );

    protected readonly complete = computed(() => this.typed().length === RESCUE_CODE_LENGTH);

    /** The reading of whatever is typed — the status line's source. */
    private readonly reading = computed<RescueCodeResultOf | null>(() =>
        this.complete() ? this.codes.read(this.typed()) : null,
    );

    protected readonly status = computed(() => {
        const notice = this.notice();
        if (notice) return notice;
        const typed = this.typed();
        if (typed.length === 0) {
            return `A rescue code is ${RESCUE_CODE_LENGTH} letters and numbers. Paste it, type it, or use the pad below.`;
        }
        const reading = this.reading();
        if (!reading) return `${typed.length} of ${RESCUE_CODE_LENGTH}…`;
        if (!reading.ok) return reading.message;
        const who = reading.speciesName ? `${reading.speciesName}'s team` : 'A team';
        switch (reading.code.kind) {
            case 'sos':
                return `${who} is down on floor ${reading.code.floor} of ${reading.dungeon.displayName}. Take the job and their floors will match yours exactly.`;
            case 'a-ok':
                return `Good news from ${reading.dungeon.displayName} — someone reached your team. Use the code to bring them home.`;
            case 'thank-you':
                return `A thank-you from ${reading.dungeon.displayName}. They made it home.`;
            case 'mission':
                return `A shared expedition: ${reading.dungeon.displayName}, floor ${reading.code.floor}. Start a run there on this seed to walk the same floors.`;
        }
    });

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

    protected async copy(code: string): Promise<void> {
        const text = formatRescueCode(code);
        try {
            await navigator.clipboard.writeText(text);
            this.notice.set('Copied — paste it to whoever needs it.');
        } catch {
            // No clipboard permission (or no clipboard at all): the code is
            // on screen and selectable, which is the fallback that always
            // works. Say so rather than failing silently.
            this.notice.set(`Couldn't reach the clipboard — the code is ${text}.`);
        }
    }

    protected sent(entry: RescueCodeOutboxEntry): void {
        this.codes.forgetAok(entry.code);
        this.outbox.set(this.codes.outbox());
    }

    /** Take the typed code and do what its kind says. */
    protected async use(): Promise<void> {
        const reading = this.reading();
        if (!reading) return;
        if (!reading.ok) {
            this.notice.set(reading.message);
            return;
        }
        switch (reading.code.kind) {
            case 'sos': {
                const outcome = await this.codes.acceptSosCode(reading);
                if (outcome === 'accepted') {
                    this.dialogRef.close({
                        action: 'accepted',
                        dungeonId: reading.dungeon.id,
                        dungeonName: reading.dungeon.displayName,
                    });
                    return;
                }
                this.notice.set(ACCEPT_NOTICES[outcome]);
                return;
            }
            case 'a-ok': {
                const outcome = await this.codes.redeemAokCode(reading);
                if (outcome === 'revived') {
                    this.dialogRef.close({
                        action: 'revived',
                        dungeonId: reading.dungeon.id,
                        dungeonName: reading.dungeon.displayName,
                    });
                    return;
                }
                this.notice.set(
                    outcome === 'wrong-kind'
                        ? 'That is not an all-clear code.'
                        : "No frozen run here matches that code — check it's the reply to YOUR rescue call.",
                );
                return;
            }
            case 'thank-you': {
                // The loop closing: their game says they got home, so the
                // reminder to send them anything can go.
                const owed = this.outbox().find(e => e.dungeonId === reading.dungeon.id);
                if (owed) this.sent(owed);
                this.notice.set('They made it home. Nice work.');
                return;
            }
            case 'mission':
                this.notice.set(
                    `Noted: ${reading.dungeon.displayName} on a shared seed. Start a run there together to walk the same floors.`,
                );
                return;
        }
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

/** One sentence per way an SOS code can be refused. */
const ACCEPT_NOTICES: Record<string, string> = {
    'wrong-kind': 'That code is not a call for help.',
    'own-run': "That's your own team's code — someone else has to come and get you.",
    locked: "You haven't reached that dungeon yet, so you can't set out for it.",
    duplicate: 'You already took that rescue on.',
    full: 'Your job board is full — finish or abandon one first.',
    expedition: 'You have a pending expedition — finish or abandon it before taking new jobs.',
};
