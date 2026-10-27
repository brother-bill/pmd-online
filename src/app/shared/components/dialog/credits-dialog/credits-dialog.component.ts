import { ChangeDetectionStrategy, Component, InjectionToken, inject } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { environment } from '../../../../../environments/environment';
import type { DialogService } from '../../../../core/services/dialog/dialog.service';
import { GAME_AUTHOR } from '../../../config/credits.config';
import { CREDITS } from '../../../lib/credits/credits.generated';
import type { CreditsData } from '../../../lib/credits/notice-credits';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/**
 * The game's public source repository. Empty (every build until it exists)
 * means the Credits screen shows no link at all. A token rather than a bare
 * `environment` read so a spec can show both states.
 */
export const REPOSITORY_URL = new InjectionToken<string>('REPOSITORY_URL', {
    providedIn: 'root',
    factory: () => environment.repositoryUrl,
});

/** What the screen renders; a token for the same reason as the URL. */
export const CREDITS_DATA = new InjectionToken<CreditsData>('CREDITS_DATA', {
    providedIn: 'root',
    factory: () => CREDITS,
});

/** Settings → Credits, stacked over Settings so Done lands back in it. */
export function openCredits(dialogs: DialogService): void {
    // The heading, not the first link: the first link sits a screen down,
    // and focusing it would open the roll already scrolled past the author.
    dialogs.open(CreditsDialogComponent, { autoFocus: 'first-heading' });
}

/**
 * Settings → Credits: who made the game, the source link, and every
 * third-party work with its author, licence and source.
 *
 * Everything below the author is DATA — `THIRD_PARTY_NOTICES.md` and the
 * per-file records in `public/asset-attribution/`, compiled into
 * `credits.generated.ts` by `pnpm run generate:credits` — so the screen
 * says what the notices say and nothing a translator re-worded. That text
 * is English, marked `lang="en"` for a screen reader in a Spanish or
 * Japanese session, and the screen says so in the player's language.
 *
 * Input: the frame body is the one scroller (its scrollbar is a focus
 * stop the d-pad drives), every link is a stop in the dialog's roving walk,
 * and A / Enter follow the focused link. The frame auto-scrolls a body taller
 * than itself, which for a credits roll is what it should do.
 */
@Component({
    selector: 'app-credits-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent, NgTemplateOutlet],
    template: `
        <!-- Each span is the only thing in its branch, wrapped in an element,
             so the template's own indentation never reaches the text: a bare
             interpolation here kept a space before the comma after a link. -->
        <ng-template #rich let-text>
            @for (span of text; track $index) {
                @if (span.href) {
                    <a class="credit-link" [href]="span.href" target="_blank" rel="noopener noreferrer"
                        >{{ span.text }}<span class="sr-only"> {{ t('story.settings.credits.newTab') }}</span></a
                    >
                } @else {
                    <ng-container>{{ span.text }}</ng-container>
                }
            }
        </ng-template>

        <app-pmd-dialog-frame [title]="t('story.settings.credits.title')">
            <section class="game" aria-labelledby="credits-game">
                <h3 id="credits-game" class="game-name">{{ t('title.game') }}</h3>
                <p class="made-by">{{ madeBy() }}</p>
                @if (repositoryUrl) {
                    <p class="repo">
                        <a class="credit-link repo-link" [href]="repositoryUrl" target="_blank" rel="noopener noreferrer"
                            >{{ t('story.settings.credits.source') }}<span class="sr-only">
                                {{ t('story.settings.credits.newTab') }}</span
                            ></a
                        >
                    </p>
                }
            </section>

            <p class="note">{{ t('story.settings.credits.englishNote') }}</p>

            <div class="notices" lang="en">
                @for (section of credits.notices; track $index) {
                    <section class="notice-section">
                        @if (section.heading) {
                            <h3 class="section-heading">{{ section.heading }}</h3>
                        }
                        @for (block of section.blocks; track $index) {
                            @if (block.kind === 'text') {
                                <p class="notice-text">
                                    <ng-container *ngTemplateOutlet="rich; context: { $implicit: block.text }" />
                                </p>
                            } @else {
                                <ul class="entries">
                                    @for (entry of block.entries; track $index) {
                                        <li class="entry">
                                            <p class="work">
                                                <ng-container *ngTemplateOutlet="rich; context: { $implicit: entry.work }" />
                                            </p>
                                            <dl class="fields">
                                                @for (field of entry.fields; track $index) {
                                                    <div class="field">
                                                        <dt>{{ field.label }}</dt>
                                                        <dd>
                                                            <ng-container
                                                                *ngTemplateOutlet="rich; context: { $implicit: field.value }" />
                                                        </dd>
                                                    </div>
                                                }
                                            </dl>
                                        </li>
                                    }
                                </ul>
                            }
                        }
                    </section>
                }
            </div>

            <section class="artists" aria-labelledby="credits-artists">
                <h3 id="credits-artists" class="section-heading">{{ t('story.settings.credits.spriteArtists') }}</h3>
                <p class="note">{{ t('story.settings.credits.spriteArtistsHint') }}</p>
                <ul class="names" lang="en">
                    @for (name of credits.spriteArtists.names; track name) {
                        <li>{{ name }}</li>
                    }
                </ul>
                @if (credits.spriteArtists.unnamed) {
                    <p class="note">{{ unnamedArtists() }}</p>
                }
            </section>

            @if (credits.assetRoles.length) {
                <section class="file-credits" aria-labelledby="credits-files">
                    <h3 id="credits-files" class="section-heading">{{ t('story.settings.credits.fileCredits') }}</h3>
                    <p class="note">{{ t('story.settings.credits.fileCreditsHint') }}</p>
                    <dl class="fields" lang="en">
                        @for (group of credits.assetRoles; track group.role) {
                            <div class="field">
                                <dt>{{ group.role }}</dt>
                                <dd>{{ group.names.join(', ') }}</dd>
                            </div>
                        }
                    </dl>
                </section>
            }

            <div class="actions" pmdDialogFooter>
                <button type="button" libGameBtn variant="secondary" (click)="dialogRef.close()">
                    {{ t('story.settings.credits.done') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 560px;
            }

            .game {
                margin-bottom: 12px;
                text-align: center;
            }

            .game-name {
                margin: 0 0 4px;
                color: var(--pmd-gold-bright);
                font-size: calc(18px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            .made-by,
            .repo {
                margin: 0 0 4px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }

            .note {
                margin: 0 0 10px;
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1.3;
                opacity: 0.8;
            }

            .notice-section,
            .artists,
            .file-credits {
                padding-top: 10px;
                border-top: 1px solid rgba(255, 255, 255, 0.2);
            }

            .section-heading {
                margin: 0 0 8px;
                color: var(--pmd-gold-bright);
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            .notice-text,
            .work,
            .fields,
            .names {
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.35;
            }

            .notice-text {
                margin: 0 0 10px;
            }

            .entries,
            .names {
                list-style: none;
                margin: 0 0 10px;
                padding: 0;
            }

            .entry {
                margin-bottom: 10px;
            }

            .work {
                margin: 0 0 2px;
                color: var(--pmd-gold-bright);
            }

            .fields {
                margin: 0 0 10px;
            }

            .field {
                display: grid;
                grid-template-columns: 110px 1fr;
                gap: 8px;
            }

            .field dt {
                opacity: 0.8;
            }

            .field dd {
                margin: 0;
                overflow-wrap: anywhere;
            }

            .names {
                display: flex;
                flex-wrap: wrap;
                gap: 2px 12px;
            }

            .credit-link {
                color: var(--pmd-info);
                text-decoration: underline;
                overflow-wrap: anywhere;
            }

            .actions {
                display: flex;
                justify-content: flex-end;
                margin-top: 6px;
            }

            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                margin: -1px;
                padding: 0;
                overflow: hidden;
                clip: rect(0, 0, 0, 0);
                white-space: nowrap;
                border: 0;
            }
        `,
    ],
})
export class CreditsDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    protected readonly repositoryUrl = inject(REPOSITORY_URL);
    protected readonly credits = inject(CREDITS_DATA);
    private readonly trans = inject(TranslationService);

    /** Methods, not `computed`s: the language is not a signal here. */
    protected madeBy(): string {
        return this.trans.instant('story.settings.credits.madeBy', { author: GAME_AUTHOR }) as string;
    }

    protected unnamedArtists(): string {
        return this.trans.instant('story.settings.credits.spriteArtistsUnnamed', {
            count: this.credits.spriteArtists.unnamed,
        }) as string;
    }

    protected t(key: string): string {
        return this.trans.instant(key) as string;
    }
}
