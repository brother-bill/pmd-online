import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { FINAL_BOUT } from '../../../lib/colosseum-opponents';
import { RENOWN_FLAG_COLORS, RENOWN_LOOKS, renownStep, type RenownChoice, type RenownLook } from '../../../lib/colosseum-renown';
import { ColosseumRenownService } from '../../../services/colosseum-renown.service';
import { RENOWN_LOOK_KEYS, colosseumT } from '../../colosseum-hud.model';

/** What each look does. */
const LOOK_TEXT_KEYS: Readonly<Record<RenownLook, string>> = {
    flags: 'story.colosseum.renown.flagsText',
    medal: 'story.colosseum.renown.medalText',
    fans: 'story.colosseum.renown.fansText',
    laurel: 'story.colosseum.renown.laurelText',
};

/**
 * Renown (doc 64 §17.4): the player's points, and the four looks they open,
 * in order. Each says in words that it is open or what it needs. The two
 * arena looks hold their choice here, a button a flag color and one that
 * turns the fans on and off, disabled until the look opens; the two worn
 * ones send the player to the Wardrobe.
 *
 * A choice is saved as it is pressed (`ColosseumRenownService.choose`), and
 * a save that fails says so. A record that cannot be read is said in the
 * points' place: every look is closed then, and nothing is written over it.
 */
@Component({
    selector: 'app-renown-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.colosseum.renown.title')" data-testid="renown-dialog">
            <h2 class="title" pmdDialogHeader>{{ t('story.colosseum.renown.title') }}</h2>
            @if (renown.unreadable()) {
                <p class="warn" data-testid="renown-unreadable">{{ t('story.colosseum.renown.unreadable') }}</p>
            } @else {
                <p class="points" data-testid="renown-points">{{ t('story.colosseum.renown.lineAll', { points: renown.points() }) }}</p>
            }
            <p>{{ about }}</p>
            <ol class="looks">
                @for (look of looks(); track look.id) {
                    <li class="look" [attr.data-testid]="'renown-look-' + look.id" [attr.data-open]="look.open">
                        <h3 class="name" [id]="'renown-name-' + look.id">{{ look.name }}</h3>
                        <p class="state" [class.open]="look.open" data-testid="renown-look-state">{{ look.state }}</p>
                        <p>{{ look.text }}</p>
                        @switch (look.id) {
                            @case ('flags') {
                                <div class="choices" role="group" aria-labelledby="renown-name-flags">
                                    @for (color of colors; track color.id) {
                                        <button type="button"
                                            libGameBtn variant="secondary"
                                            [attr.cdkFocusInitial]="look.open && renown.flags() === color.id ? '' : null"
                                            [attr.aria-pressed]="renown.flags() === color.id"
                                            [attr.data-testid]="'renown-flag-' + color.id"
                                            [disabled]="!look.open"
                                            (click)="choose({ flags: color.id })">
                                            {{ color.name }}
                                        </button>
                                    }
                                </div>
                            }
                            @case ('fans') {
                                <div class="choices">
                                    <button type="button"
                                        libGameBtn variant="secondary"
                                        data-testid="renown-fans"
                                        [attr.aria-pressed]="renown.fans()"
                                        [disabled]="!look.open"
                                        (click)="choose({ fans: !renown.fans() })">
                                        {{ t(renown.fans() ? 'story.colosseum.renown.fansOn' : 'story.colosseum.renown.fansOff') }}
                                    </button>
                                </div>
                            }
                            @default {
                                @if (look.open) {
                                    <p data-testid="renown-wear">{{ t('story.colosseum.renown.wear') }}</p>
                                }
                            }
                        }
                    </li>
                }
            </ol>
            <p>{{ t('story.colosseum.renown.later') }}</p>
            <p class="warn" role="status" data-testid="renown-failed">{{ failed() ? t('story.colosseum.renown.failed') : '' }}</p>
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

            p {
                margin: 0 0 calc(6px * var(--ui-chrome, 1));
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.4;
            }

            .points,
            .name {
                color: var(--pmd-gold-bright, #ffd86b);
            }

            .warn {
                color: var(--pmd-warn, #ffb347);
            }

            .warn:empty {
                display: none;
            }

            .looks {
                margin: 0 0 calc(8px * var(--ui-chrome, 1));
                padding: 0;
                list-style: none;
            }

            .look {
                padding: calc(8px * var(--ui-chrome, 1)) 0 calc(4px * var(--ui-chrome, 1));
                border-top: 2px solid rgba(255, 255, 255, 0.16);
            }

            .name {
                margin: 0;
                font-weight: normal;
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }

            .state {
                margin: 0;
                color: var(--pmd-info, #9fd3ff);
            }

            .state.open {
                color: var(--pmd-ok, #8fe39a);
            }

            .choices {
                display: flex;
                flex-wrap: wrap;
                gap: var(--ui-space-4);
                margin: 0 0 calc(6px * var(--ui-chrome, 1));
            }
        `,
    ],
})
export class RenownDialogComponent {
    protected readonly renown = inject(ColosseumRenownService);
    protected readonly t = colosseumT(inject(TranslationService));

    protected readonly colors = RENOWN_FLAG_COLORS.map(id => ({ id, name: this.t(`story.colosseum.renown.color.${id}`) }));
    /** The last choice could not be saved. */
    protected readonly failed = signal(false);

    /** What earns it, off the numbers the bouts pay. */
    protected readonly about = this.t('story.colosseum.renown.about', {
        first: BALANCE.colosseum.renownPerBout[0]!,
        last: BALANCE.colosseum.renownPerBout[FINAL_BOUT - 1]!,
        bout: FINAL_BOUT,
        final: BALANCE.colosseum.renownPerBout[FINAL_BOUT]!,
    });

    protected readonly looks = computed(() => {
        const open = this.renown.openLooks();
        return RENOWN_LOOKS.map(id => ({
            id,
            open: open.includes(id),
            name: this.t(RENOWN_LOOK_KEYS[id]),
            text: this.t(LOOK_TEXT_KEYS[id]),
            state: open.includes(id) ? this.t('story.colosseum.renown.open') : this.t('story.colosseum.renown.needs', { at: renownStep(id) }),
        }));
    });

    protected async choose(choice: RenownChoice): Promise<void> {
        this.failed.set(false);
        this.failed.set(!(await this.renown.choose(choice)));
    }
}
