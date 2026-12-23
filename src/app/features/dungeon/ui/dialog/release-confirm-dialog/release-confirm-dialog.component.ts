import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { firstValueFrom } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import type { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { PmdScrollShellComponent } from '../../../../../shared/components/scrollbar/pmd-scroll-shell.component';
import { AutoScrollOverflowDirective } from '../../../../../shared/directives/auto-scroll-overflow.directive';
import { ItemIconComponent } from '../../../../../shared/components/item-icon/item-icon.component';
import { hasItemIcon } from '../../../../../shared/lib/items/item-icon';
import { itemNameText } from '../../../../../shared/lib/items/item-name';
import { BALANCE } from '../../../../../shared/config/balance.config';
import type { DuplicateThanks } from '../../../../../shared/lib/roster/duplicate-thanks';

/** One Pokémon the player is about to set free, as the confirm names it. */
export interface ReleaseConfirmMember {
    /** What the team calls it: its nickname, else the species (words only). */
    species: string;
    level: number;
    /** The held item, for its picture; null when it holds nothing. */
    heldItemId: string | null;
    /** The held item's name in the player's language, or null when it holds nothing. */
    heldItemName: string | null;
    /** Carries the guild seal, which a release loses for good (doc 28 §4). */
    registered: boolean;
    /** Said in words beside its ✨. */
    shiny: boolean;
}

export interface ReleaseConfirmData {
    members: readonly ReleaseConfirmMember[];
    /** Every one of them is a spare duplicate, so one of each stays (#7371). */
    oneOfEachStays: boolean;
    /** What the spares among them give back (`previewSpareThanks`); null when none pays. */
    thanks: DuplicateThanks | null;
}

/**
 * Set free's one confirmation (doc 28 §6), reworked at the owner's call on
 * 2026-12-06 after players could not tell what a release would cost them.
 *
 * The old prompt was a yes/no with a count in it ("Set 3 Pokémon free?").
 * This one NAMES every Pokémon, one list item each, with what it holds and
 * where that goes (storage, `SaveService.releaseFromRoster`), and the seal
 * it would lose. So the player reads the release they are about to make,
 * not a number.
 *
 * Keyboard and pad: two `libGameBtn` buttons in the footer, the game focus
 * ring on whichever has focus. Focus opens on Keep (`cdkFocusInitial`), the
 * answer that costs nothing, as every prompt that cannot be undone does
 * (`ConfirmData.defaultTo`). It opens as a prompt (`ConfirmGrace`), so a
 * press held from the menu that opened it cannot answer it. B, Escape and the
 * X close it, which is Keep. The list is a plain `<ul>` with an accessible
 * name: nothing in it is a control.
 *
 * Under that it says what comes back for the spare duplicates among them (doc
 * 28 §6): the Gummis, or how far short of one they are, what is left over and
 * lost, or that today's limit is reached.
 *
 * It scrolls between a title and two buttons that stay put, however many
 * names it holds (every spare duplicate at once can be hundreds). On a
 * phone's screen the frame would scroll the footer away with the rest, so the
 * dialog owns its scroller (`scroll="child"`) and gives it what the title and
 * the footer leave (`fillBody="rest"`).
 */
@Component({
    selector: 'app-release-confirm-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        AutoScrollOverflowDirective,
        ItemIconComponent,
        LibGameButtonDirective,
        PmdDialogFrameComponent,
        PmdDialogScrollDirective,
        PmdScrollShellComponent,
    ],
    template: `
        <app-pmd-dialog-frame [label]="title" scroll="child" fillBody="rest">
            <h2 class="title" pmdDialogHeader>{{ title }}</h2>
            <app-pmd-scroll-shell fill>
            <div class="release" appPmdDialogScroll [appAutoScrollOverflow]="true">
                <p class="intro">{{ intro }}</p>
                @if (data.oneOfEachStays) {
                <p class="intro one-of-each">{{ t('story.register.release.one_of_each') }}</p>
                }
                @for (line of thanksLines; track $index) {
                <p class="intro thanks">{{ line }}</p>
                }
                <ul class="members" [attr.aria-label]="t('story.register.release.list_label')">
                    @for (member of data.members; track $index) {
                    <li class="member">
                        <span class="who">
                            <span class="name">{{
                                t('story.register.release.row', { species: member.species, level: member.level })
                            }}</span>
                            @if (member.shiny) {
                            <span class="shiny"><span aria-hidden="true">✨ </span>{{ t('story.register.release.shiny') }}</span>
                            }
                        </span>
                        <span class="held" [class.nothing]="!member.heldItemName">@if (iconOf(member); as id) {<app-item-icon class="held-art" [itemId]="id" (failed)="iconFailed(id)" />}{{ holds(member) }}</span>
                        @if (member.registered) {
                        <span class="sealed">{{ t('story.register.release.sealed') }}</span>
                        }
                    </li>
                    }
                </ul>
                @if (anySealed) {
                <p class="warning" role="note">{{ t('story.register.release.sealed_warning') }}</p>
                }
            </div>
            </app-pmd-scroll-shell>
            <div class="actions" pmdDialogFooter>
                <button type="button" libGameBtn variant="secondary" class="yes" (click)="dialogRef.close(true)">
                    {{ t('story.register.release.yes') }}
                </button>
                <button
                    type="button"
                    libGameBtn
                    variant="secondary"
                    class="no"
                    cdkFocusInitial
                    (click)="dialogRef.close(false)">
                    {{ t('story.register.release.no') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* Screen space (a CDK pane): real px, and the pane zoom does the
               magnifying. Explicit line-heights: the pane rule (CLAUDE.md,
               "Line boxes in screen space"). */
            app-pmd-dialog-frame {
                width: 400px;
            }

            .release {
                min-height: 0;
                overflow-y: auto;
            }

            .title {
                margin: 0;
                font-size: calc(16px * var(--ui-font-scale, 1));
            }

            .intro,
            .warning {
                margin: 0 0 var(--ui-space-4);
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.5;
            }

            .members {
                list-style: none;
                margin: 0 0 var(--ui-space-4);
                padding: 0;
                display: flex;
                flex-direction: column;
                gap: var(--ui-space-2);
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.35;
            }

            .member {
                display: flex;
                flex-direction: column;
                background: rgba(255, 255, 255, 0.06);
                border-radius: calc(3px * var(--ui-chrome, 1));
                padding: var(--ui-space-2) var(--ui-space-3);
            }

            .name {
                color: var(--pmd-gold-bright);
            }

            .who {
                display: flex;
                flex-wrap: wrap;
                gap: 0 var(--ui-space-4);
            }

            .held,
            .sealed {
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
            }

            /* Decoration beside the words. The negative margins leave the
               line box to the text, so a row is as tall with it as without. */
            .held-art {
                display: inline-flex;
                width: 1.2em;
                height: 1.2em;
                margin-block: -0.5em;
                margin-inline-end: 0.3em;
                vertical-align: middle;
            }

            .held.nothing {
                opacity: 0.75;
            }

            .sealed,
            .warning {
                color: var(--pmd-warn);
            }

            @media (max-width: 500px) {
                .actions button {
                    min-height: calc(44 * var(--ui-real-px, 1px));
                }
            }

            .actions {
                display: flex;
                gap: var(--ui-space-4);
                justify-content: flex-end;
            }
        `,
    ],
})
export class ReleaseConfirmDialogComponent {
    protected readonly dialogRef = inject<DialogRef<boolean>>(DialogRef);
    protected readonly data = inject<ReleaseConfirmData>(DIALOG_DATA);
    private readonly trans = inject(TranslationService);

    private readonly one = this.data.members.length === 1;

    protected readonly title = this.one
        ? this.t('story.register.release.title_one', { species: this.data.members[0].species })
        : this.t('story.register.release.title_many', { count: this.data.members.length });

    protected readonly intro = this.t(
        this.one ? 'story.register.release.intro_one' : 'story.register.release.intro_many',
    );

    protected readonly anySealed = this.data.members.some(member => member.registered);

    /**
     * What comes back, one sentence a line; none when no spare pays. Above
     * the list, which can be hundreds of names long.
     */
    protected readonly thanksLines: readonly string[] = this.linesFor(this.data.thanks);

    private linesFor(thanks: DuplicateThanks | null): string[] {
        if (!thanks) return [];
        const { pointsPerGummi: per, shinyPoints: shiny, gummisPerDay: limit } = BALANCE.duplicateThanks;
        if (thanks.dayFull) return [this.t('story.register.release.thanks_limit', { limit })];
        if (thanks.count === 0) {
            return [this.t('story.register.release.thanks_short', { per, shiny, points: thanks.points })];
        }
        const lines = [
            this.t('story.register.release.thanks_gives', {
                item: itemNameText(thanks.itemId, (key, params) => this.t(key, params)),
                count: thanks.count,
            }),
        ];
        if (thanks.withheld > 0) {
            lines.push(this.t('story.register.release.thanks_limit_cut', { limit }));
        } else if (thanks.leftover > 0) {
            lines.push(this.t('story.register.release.thanks_leftover', { per, shiny, points: thanks.leftover }));
        }
        return lines;
    }

    /** Items whose every icon link failed: the words stand alone. */
    private readonly brokenIcons = signal<ReadonlySet<string>>(new Set());

    protected iconOf(member: ReleaseConfirmMember): string | null {
        const id = member.heldItemId;
        return id && hasItemIcon(id) && !this.brokenIcons().has(id) ? id : null;
    }

    protected iconFailed(itemId: string): void {
        this.brokenIcons.update(set => new Set(set).add(itemId));
    }

    protected holds(member: ReleaseConfirmMember): string {
        return member.heldItemName
            ? this.t('story.register.release.holds', { item: member.heldItemName })
            : this.t('story.register.release.holds_nothing');
    }

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }
}

/**
 * Ask before a release. True only on the player's own "Set free": Keep, B,
 * Escape and the X are all false. Opened as a prompt (`ConfirmGrace`) and an
 * alertdialog, like `DialogService.confirm`.
 */
export async function confirmRelease(
    dialogs: DialogService,
    members: readonly ReleaseConfirmMember[],
    oneOfEachStays: boolean,
    thanks: DuplicateThanks | null,
): Promise<boolean> {
    const ref = dialogs.open<ReleaseConfirmDialogComponent, ReleaseConfirmData, boolean>(
        ReleaseConfirmDialogComponent,
        { role: 'alertdialog', data: { members, oneOfEachStays, thanks } },
        { prompt: true },
    );
    return (await firstValueFrom(ref.closed)) === true;
}
