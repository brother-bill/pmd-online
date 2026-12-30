import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    Injector,
    afterNextRender,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { SAVE_SLOT_IDS } from '@singularity/pmd-contracts';
import type { SaveSlotId } from '@singularity/pmd-contracts';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { DEFAULT_TEAM_NAME } from '../../../../../shared/lib/team/team-name';
import { COMMUNITY_LINKS } from '../../../../../shared/config/community-links.config';
import {
    SaveSlotsService,
    type SaveResetOutcome,
    type SaveSlotSwitchBlock,
} from '../../../services/save-slots.service';
import { SaveFileService, type SetAsideCopy } from '../../../services/save-file.service';
import { localDay, type SaveFileRefusal } from '../../../lib/save-file';
import { saveWithoutPokemon } from '../../../lib/save-without-pokemon';
import { suspendedRunPlace } from '../../../../../shared/lib/suspended-run/suspended-run-place';
import { openResetSaveDialog } from '../reset-save-dialog/reset-save-dialog.component';

/** Why a switch is refused right now, as a sentence the player can act on. */
const BLOCK_KEYS: Record<SaveSlotSwitchBlock, string> = {
    storyDev: 'saveSlots.block.storyDev',
    mapPreview: 'saveSlots.block.mapPreview',
    inRun: 'saveSlots.block.inRun',
    switching: 'saveSlots.block.switching',
    resetting: 'saveSlots.block.resetting',
    loading: 'saveSlots.block.loading',
};

/** Why a picked file was refused, as a sentence that says nothing changed. */
const REFUSAL_KEYS: Record<SaveFileRefusal, string> = {
    tooLarge: 'saveSlots.file.refused.tooLarge',
    unreadable: 'saveSlots.file.refused.unreadable',
    notSave: 'saveSlots.file.refused.notSave',
    newer: 'saveSlots.file.refused.newer',
    invalid: 'saveSlots.file.refused.invalid',
};

/**
 * Why a reset is refused when a switch is not: the save is backed up to an
 * account, and api-time has no reset route yet (it answered 404 or 405).
 */
const SIGNED_IN_KEY = 'saveSlots.reset.signedIn';

/** What a reset that changed nothing says, by how it ended. */
const RESET_FAILED_KEYS: Record<Exclude<SaveResetOutcome, 'reset'>, string> = {
    refused: 'saveSlots.reset.notice.failed',
    failed: 'saveSlots.reset.notice.failed',
    // The Discord line itself is shown under the button from now on (`resetBlock`).
    unavailable: 'saveSlots.reset.notice.unavailable',
    superseded: 'saveSlots.reset.notice.superseded',
};

/**
 * Settings → Save slots (owner 2026-11-03): the two saves, which one is in
 * use, and the way to the other, open to every player from the first boot
 * (owner 2026-12-02). Under them, Reset this save (owner 2026-12-02): erase
 * the slot in use and start over at the personality quiz, asked first by
 * `ResetSaveDialogComponent` (the slot and team named, the team's name
 * typed). For a signed-in player it erases the slot on their account too
 * (`SaveSlotsService.resetActive`), and the row and the confirm say so. It
 * is refused, said in words under it, wherever a switch is, and for a
 * signed-in player whose api-time has no reset route yet
 * (`SaveSlotResetBlock`): they are pointed to Discord instead. A reset that
 * failed says why here, and nothing was erased.
 *
 * A row per slot in a list named by the heading, each with its state in
 * words; the one action per row is a real `libGameBtn`, and the switch is
 * asked first (`DialogService.confirm`, focus on Cancel: it restarts the
 * game). A refused switch says why in a live region, and a reason that holds
 * already (a dungeon run, the story browser) is said under the list and
 * linked to each button with `aria-describedby`, the button left focusable
 * (`aria-disabled`) so a keyboard or screen-reader user can still find it.
 *
 * Between the list and the reset, the save as a file (ticket 5418: a guest
 * save left behind on www.pmd-online.com, a new phone, cleared storage):
 * Download save writes the slot in use (`SaveFileService.download`); when
 * this device put its own save aside because another replaced it here (the
 * cloud save restored over a new game, or "Use the cloud save" in the
 * "Which save do you want?" dialog, which promises it), Download set-aside
 * save writes that copy in the same format (`SaveFileService.downloadSetAside`);
 * and
 * Load save file opens the browser's file picker (a hidden file input, the
 * one control a page cannot draw itself; the visible control is the
 * `libGameBtn` that opens it), reads the file (`SaveFileService.read`),
 * refuses a newer or broken one in words with nothing changed, and asks
 * before it replaces the slot (the slot, both teams and the file's day
 * named, and the Pokémon the other slot already has, which the file loads
 * without: `SaveSlotsService.heldByOtherSlot`; focus on Cancel), then `SaveSlotsService.loadFile` reloads into it.
 */
@Component({
    imports: [LibGameButtonDirective],
    selector: 'app-save-slots-section',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <h2 id="save-slots-title" tabindex="-1" data-lib-focus-target class="title controls-title">{{ t('saveSlots.title') }}</h2>
        <ul class="slot-list" aria-labelledby="save-slots-title">
            @for (slot of slotIds; track slot) {
                <li class="account-row" [attr.data-testid]="'save-slot-' + slot">
                    <span class="account-status" [id]="'save-slot-' + slot + '-status'">
                        <strong>{{ slotName(slot) }}</strong>
                        <span class="slot-detail">{{ statusText(slot) }}</span>
                    </span>
                    @if (slot !== slots.active) {
                        <button
                            type="button"
                            libGameBtn
                            variant="secondary"
                            class="save-slot-switch"
                            [attr.aria-describedby]="describedBy(slot)"
                            [attr.aria-disabled]="slots.switchBlock() ? 'true' : null"
                            (click)="switchTo(slot)">
                            {{ slots.started(slot) ? t('saveSlots.switch') : t('saveSlots.startNew') }}
                        </button>
                    }
                </li>
            }
        </ul>
        @if (blockText(); as reason) {
            <p id="save-slots-block" class="chat-hint account-hint">{{ reason }}</p>
        }
        <p class="chat-hint account-hint">{{ t('saveSlots.hint') }}</p>
        <div class="account-row" data-testid="save-file-download">
            <span class="account-status" id="save-download-status">
                <strong>{{ t('saveSlots.file.download.title') }}</strong>
                <span class="slot-detail">{{ t('saveSlots.file.download.detail', { slot: slots.active }) }}</span>
            </span>
            <button
                type="button"
                libGameBtn
                variant="secondary"
                class="save-file-download"
                [attr.aria-describedby]="downloadBlock() ? 'save-download-status save-slots-block' : 'save-download-status'"
                [attr.aria-disabled]="downloadBlock() ? 'true' : null"
                (click)="download()">
                {{ t('saveSlots.file.download.button') }}
            </button>
        </div>
        @if (setAside(); as aside) {
            <div class="account-row" data-testid="save-file-set-aside">
                <span class="account-status" id="save-set-aside-status">
                    <strong>{{ t('saveSlots.file.setAside.title') }}</strong>
                    <span class="slot-detail">{{ setAsideDetail(aside) }}</span>
                </span>
                <button
                    type="button"
                    libGameBtn
                    variant="secondary"
                    class="save-file-set-aside"
                    aria-describedby="save-set-aside-status"
                    (click)="downloadSetAside()">
                    {{ t('saveSlots.file.setAside.button') }}
                </button>
            </div>
        }
        <div class="account-row" data-testid="save-file-load">
            <span class="account-status" id="save-load-status">
                <strong>{{ t('saveSlots.file.load.title') }}</strong>
                <span class="slot-detail">{{ t('saveSlots.file.load.detail', { slot: slots.active }) }}</span>
            </span>
            <button
                type="button"
                libGameBtn
                variant="secondary"
                class="save-file-load"
                [attr.aria-describedby]="describedByBlock('save-load-status')"
                [attr.aria-disabled]="slots.switchBlock() ? 'true' : null"
                (click)="pickFile()">
                {{ t('saveSlots.file.load.button') }}
            </button>
            <!-- The browser's own picker, opened by the button above. No accept
                 filter: phones offer a downloaded save as JSON, plain text or
                 nothing at all, and a filter would grey it out; a file that is
                 not a save is refused in words instead. -->
            <input #fileInput type="file" class="file-input" tabindex="-1" aria-hidden="true" (change)="fileChosen($event)" />
        </div>
        <div class="account-row reset-row" data-testid="save-slot-reset">
            <span class="account-status" id="save-reset-status">
                <strong>{{ t('saveSlots.reset.title') }}</strong>
                <span class="slot-detail">{{
                    t(slots.resetsAccountCopy() ? 'saveSlots.reset.detailAccount' : 'saveSlots.reset.detail', { slot: slots.active })
                }}</span>
            </span>
            <button
                type="button"
                libGameBtn
                variant="secondary"
                class="save-slot-reset"
                [attr.aria-describedby]="resetDescribedBy()"
                [attr.aria-disabled]="slots.resetBlock() ? 'true' : null"
                (click)="reset()">
                {{ t('saveSlots.reset.button', { slot: slots.active }) }}
            </button>
        </div>
        @if (slots.resetBlock() === 'signedIn') {
            <p id="save-reset-block" class="chat-hint account-hint">{{ t(signedInKey) }}</p>
        }
        <p class="chat-hint account-hint" role="status" aria-live="polite" aria-atomic="true">{{ notice() }}</p>
    `,
    styles: [
        `
            :host {
                display: block;
            }

            .title {
                margin: 0 0 14px;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .controls-title {
                margin-top: 8px;
                padding-top: 12px;
                border-top: 1px solid rgba(255, 255, 255, 0.2);
            }

            .slot-list {
                margin: 0;
                padding: 0;
                list-style: none;
            }

            .account-row {
                line-height: 1.5;
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 10px;
                margin-bottom: 12px;
                font-size: calc(13px * var(--ui-font-scale, 1));
            }

            .account-status {
                display: flex;
                flex-direction: column;
                min-width: 0;
                overflow-wrap: anywhere;
            }

            .slot-detail {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }

            .lib-game-btn[aria-disabled='true'] {
                opacity: 1;
            }

            .file-input {
                position: absolute;
                width: 1px;
                height: 1px;
                overflow: hidden;
                clip-path: inset(50%);
                opacity: 0;
                pointer-events: none;
            }

            .chat-hint {
                margin: -6px 0 12px;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.5;
            }
        `,
    ],
})
export class SaveSlotsSectionComponent {
    protected readonly slots = inject(SaveSlotsService);
    private readonly trans = inject(TranslationService);
    private readonly dialogs = inject(DialogService);
    private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly injector = inject(Injector);

    private readonly save = inject(SaveService);
    private readonly files = inject(SaveFileService);
    private readonly crashReports = inject(CrashReportService);
    private readonly serverName = inject(COMMUNITY_LINKS).discordServerName;
    private readonly fileInput = viewChild.required<ElementRef<HTMLInputElement>>('fileInput');

    /** Files picked so far (`fileChosen`). */
    private picks = 0;

    protected readonly slotIds = SAVE_SLOT_IDS;
    protected readonly signedInKey = SIGNED_IN_KEY;
    protected readonly notice = signal('');
    /**
     * This device's own save as it was put aside when another save replaced
     * it in the slot in use (`SaveFileService.setAside`): the copy the
     * "Which save do you want?" dialog promises. Read when the section opens.
     */
    protected readonly setAside = signal<SetAsideCopy | null>(null);

    constructor() {
        this.slots.refresh();
        this.setAside.set(this.files.setAside());
    }

    protected t(key: string, params?: Record<string, unknown>): string {
        return this.trans.instant(key, params) as string;
    }

    protected slotName(slot: SaveSlotId): string {
        return this.t('saveSlots.slotName', { slot });
    }

    /** The slot's state in words: in use, kept, or empty. */
    protected statusText(slot: SaveSlotId): string {
        if (slot === this.slots.active) return this.t('saveSlots.status.active');
        return this.slots.started(slot) ? this.t('saveSlots.status.saved') : this.t('saveSlots.status.empty');
    }

    protected blockText(): string {
        const block = this.slots.switchBlock();
        return block ? this.t(BLOCK_KEYS[block]) : '';
    }

    protected describedBy(slot: SaveSlotId): string {
        return this.describedByBlock(`save-slot-${slot}-status`);
    }

    /** `status`, and the reason under the list while a switch is refused. */
    protected describedByBlock(status: string): string {
        return this.slots.switchBlock() ? `${status} save-slots-block` : status;
    }

    protected downloadBlock(): SaveSlotSwitchBlock | null {
        return this.files.downloadBlock();
    }

    /** Download save: the slot in use as a file, or why not. */
    protected async download(): Promise<void> {
        const block = this.files.downloadBlock();
        if (block) {
            this.notice.set(this.t(BLOCK_KEYS[block]));
            return;
        }
        try {
            const { name, signed } = await this.files.download();
            this.notice.set(
                this.t(signed ? 'saveSlots.file.notice.downloadedSigned' : 'saveSlots.file.notice.downloadedUnsigned', { name }),
            );
        } catch (error) {
            this.crashReports.reportRejection('save-slots/download')(error);
            this.notice.set(this.t('saveSlots.file.notice.downloadFailed'));
        }
    }

    protected setAsideDetail(aside: SetAsideCopy): string {
        const at = new Date(aside.setAsideAt);
        return this.t('saveSlots.file.setAside.detail', {
            team: aside.teamName.trim() || DEFAULT_TEAM_NAME,
            date: Number.isNaN(at.getTime()) ? '?' : localDay(at),
            slot: this.slots.active,
        });
    }

    /**
     * Download set-aside save: the put-aside copy as a save file. Allowed
     * whatever else is going on (a run, the story browser): it is a copy on
     * the side, not the save in play.
     */
    protected async downloadSetAside(): Promise<void> {
        try {
            const name = await this.files.downloadSetAside();
            this.notice.set(this.t('saveSlots.file.notice.downloaded', { name }));
        } catch (error) {
            this.crashReports.reportRejection('save-slots/download-set-aside')(error);
            this.notice.set(this.t('saveSlots.file.notice.downloadFailed'));
        }
    }

    /** Load save file: say why not, or open the browser's file picker. */
    protected pickFile(): void {
        const block = this.slots.switchBlock();
        if (block) {
            this.notice.set(this.t(BLOCK_KEYS[block]));
            return;
        }
        this.fileInput().nativeElement.click();
    }

    /**
     * A file was picked: read it, refuse it in words, or ask before it
     * replaces the slot in use, then load it (the page reloads). Every way
     * out that changed nothing says so here, with focus back on the button.
     */
    protected async fileChosen(event: Event): Promise<void> {
        const input = event.target as HTMLInputElement;
        const file = input.files?.[0];
        // Cleared at once, so picking the same file again is a change too.
        input.value = '';
        if (!file) return;
        const read = await this.files.read(file);
        if (!read.ok) {
            this.notice.set(this.t(REFUSAL_KEYS[read.reason]));
            this.focusLoad();
            return;
        }
        let current = DEFAULT_TEAM_NAME;
        try {
            current = (await this.save.getProfile()).teamName.trim() || DEFAULT_TEAM_NAME;
        } catch {
            // Unreadable now: named as every new team is, and still replaceable.
        }
        const slot = this.slots.active;
        const other = SAVE_SLOT_IDS.find(id => id !== slot) ?? slot;
        // The Pokémon the other slot already has stay there: the file loads
        // without them, said before the answer (owner, 2026-12-28).
        this.notice.set(this.t('saveSlots.file.notice.checking', { other }));
        const pick = ++this.picks;
        const held = await this.slots.heldByOtherSlot(read.blob);
        const sosDungeons = await this.slots.sosRunDungeons();
        // Another file was picked meanwhile: that one is asked about.
        if (pick !== this.picks) return;
        const blob = saveWithoutPokemon(read.blob, held);
        if (held.size > 0 && blob.roster.length === 0) {
            this.notice.set(this.t('saveSlots.file.refused.allHeld', { other }));
            this.focusLoad();
            return;
        }
        this.notice.set('');
        const exported = new Date(read.exportedAt);
        const params = {
            slot,
            other,
            team: read.teamName.trim() || DEFAULT_TEAM_NAME,
            current,
            date: Number.isNaN(exported.getTime()) ? read.exportedAt : localDay(exported),
        };
        // Registered Pokémon whose seals stay on the account the file names
        // (player report 2026-12-12): said in the body, before the answer.
        const leftBehind = this.slots.registeredLeftBehind(blob);
        const body = [
            this.t('saveSlots.file.confirm.body', params),
            ...sosDungeons.map(id => this.t('saveSlots.file.confirm.sosRun', { dungeon: suspendedRunPlace(id, key => this.t(key)) })),
        ];
        if (held.size > 0) {
            body.push(this.t(held.size === 1 ? 'saveSlots.file.confirm.heldOne' : 'saveSlots.file.confirm.heldMany', { count: held.size, other }));
            const hero = read.blob.profile.heroRosterId;
            if (hero && held.has(hero)) body.push(this.t('saveSlots.file.confirm.heldHero'));
        }
        if (leftBehind > 0) {
            body.push(
                this.t(leftBehind === 1 ? 'save_recovery.left_behind.count_one' : 'save_recovery.left_behind.count_other', { count: leftBehind }),
                this.t('save_recovery.left_behind.help', { server: this.serverName }),
            );
        }
        const confirmed = await this.dialogs.confirm({
            title: this.t('saveSlots.file.confirm.title', params),
            body: body.join(' '),
            note: this.t(this.slots.resetsAccountCopy() ? 'saveSlots.file.confirm.noteAccount' : 'saveSlots.file.confirm.note', params),
            confirmLabel: this.t('saveSlots.file.confirm.load', params),
            cancelLabel: this.t('saveSlots.confirm.cancel'),
            defaultTo: 'cancel',
        });
        if (!confirmed) {
            this.focusLoad();
            return;
        }
        this.notice.set(this.t('saveSlots.file.notice.loading'));
        const outcome = await this.slots.loadFile(blob);
        if (outcome !== 'refused') return;
        const block = this.slots.switchBlock();
        this.notice.set(block ? this.t(BLOCK_KEYS[block]) : this.t('saveSlots.file.notice.refused'));
        this.focusLoad();
    }

    /** Back on Load save file once the picker or the question is gone. */
    private focusLoad(): void {
        afterNextRender(() => {
            this.element.nativeElement.querySelector<HTMLElement>('.save-file-load')?.focus();
        }, { injector: this.injector });
    }

    protected resetDescribedBy(): string {
        const block = this.slots.resetBlock();
        if (block === 'signedIn') return 'save-reset-status save-reset-block';
        return block ? 'save-reset-status save-slots-block' : 'save-reset-status';
    }

    /**
     * Reset this save: say why not, or ask (the slot and team named, the
     * team's name typed), then erase and reload. A refusal after the
     * question changed nothing, and says so here with focus kept on the
     * button.
     */
    protected async reset(): Promise<void> {
        const block = this.slots.resetBlock();
        if (block) {
            this.notice.set(this.t(block === 'signedIn' ? SIGNED_IN_KEY : BLOCK_KEYS[block]));
            return;
        }
        let teamName = DEFAULT_TEAM_NAME;
        let rosterCount = 0;
        try {
            const [profile, roster] = await Promise.all([this.save.getProfile(), this.save.getRoster()]);
            teamName = profile.teamName.trim() || DEFAULT_TEAM_NAME;
            rosterCount = roster.length;
        } catch {
            // An unreadable save is still one a player may want gone: ask
            // about it under the name every new team starts with.
        }
        const active = this.slots.active;
        const ref = openResetSaveDialog(this.dialogs, {
            slot: active,
            otherSlot: SAVE_SLOT_IDS.find(id => id !== active) ?? active,
            teamName,
            rosterCount,
            accountBackup: this.slots.hasAccountBackup(),
            account: this.slots.resetsAccountCopy(),
        });
        // A no (Cancel, Escape, the X) changes nothing; the dialog hands
        // focus back to this button as it closes.
        if ((await firstValueFrom(ref.closed)) !== true) return;
        this.notice.set(this.t('saveSlots.reset.notice.erasing', { slot: active }));
        const outcome = await this.slots.resetActive();
        if (outcome === 'reset') return;
        // A signed-in player's reset that changed nothing: no answer from the
        // server reads differently from a guest's that could not be done.
        const key = outcome === 'failed' && this.slots.resetsAccountCopy() ? 'saveSlots.reset.notice.serverFailed' : RESET_FAILED_KEYS[outcome];
        this.notice.set(this.t(key, { slot: active }));
        this.focusReset();
    }

    /** Back on the reset button once its dialog is gone, so the player is where they were. */
    private focusReset(): void {
        afterNextRender(() => {
            this.element.nativeElement.querySelector<HTMLElement>('.save-slot-reset')?.focus();
        }, { injector: this.injector });
    }

    protected async switchTo(slot: SaveSlotId): Promise<void> {
        const block = this.slots.switchBlock();
        if (block) {
            this.notice.set(this.t(BLOCK_KEYS[block]));
            return;
        }
        const fresh = !this.slots.started(slot);
        const params = { from: this.slots.active, to: slot };
        const confirmed = await this.dialogs.confirm({
            title: this.t('saveSlots.confirm.title', params),
            body: this.t(fresh ? 'saveSlots.confirm.bodyNew' : 'saveSlots.confirm.body', params),
            confirmLabel: fresh ? this.t('saveSlots.startNew') : this.t('saveSlots.switch'),
            cancelLabel: this.t('saveSlots.confirm.cancel'),
            defaultTo: 'cancel',
        });
        if (!confirmed) return;
        this.notice.set(this.t('saveSlots.notice.switching'));
        if (await this.slots.switchTo(slot)) return;
        // Refused or not recorded: nothing changed, and the player is told so
        // where they are, with focus kept in the section.
        this.notice.set(this.t('saveSlots.notice.failed'));
        afterNextRender(() => {
            const button = this.element.nativeElement.querySelector<HTMLElement>(
                `[data-testid="save-slot-${slot}"] .save-slot-switch`,
            );
            (button ?? this.element.nativeElement.querySelector<HTMLElement>('#save-slots-title'))?.focus();
        }, { injector: this.injector });
    }
}
