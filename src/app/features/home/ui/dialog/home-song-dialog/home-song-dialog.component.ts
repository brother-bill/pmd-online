import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { HomeSongService, type HomeSong } from '../../../services/home-song.service';

interface Option {
    readonly song: HomeSong | null;
    readonly nameKey: string;
    readonly noteKey: string;
}

/**
 * The song at home (owner 2026-12-29), from the song button. A press plays
 * the song at once and leaves the window open, so the songs can be compared;
 * the line on top says which one plays now, and is read out as it changes.
 */
@Component({
    selector: 'app-home-song-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, PmdDialogFrameComponent],
    template: `
        <app-pmd-dialog-frame [label]="t('story.home.song.title')">
            <h2 class="title" pmdDialogHeader>{{ t('story.home.song.title') }}</h2>
            <p class="now" role="status" data-testid="home-song-now">{{ songs.playingLine() }}</p>
            <div class="songs" role="group" [attr.aria-label]="t('story.home.song.title')">
                @for (option of options; track option.nameKey) {
                    <button
                        type="button"
                        libGameBtn
                        variant="card"
                        class="song"
                        [attr.data-song]="option.song ?? 'auto'"
                        [attr.aria-pressed]="songs.choice() === option.song"
                        (click)="songs.choose(option.song)">
                        <span class="name">{{ t(option.nameKey) }}</span>
                        <span class="note">{{ t(option.noteKey) }}</span>
                    </button>
                }
            </div>
            <p class="note">{{ t('story.home.song.kept') }}</p>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            :host { display: block; width: min(360px, calc(100dvw * var(--ui-dialog-zoom-inv, 1))); }
            .now, .note { margin: 0; line-height: 1.35; }
            .now { margin-bottom: 8px; font-size: max(var(--ui-text-floor, 0px), 0.875rem); color: var(--pmd-info); }
            .note { font-size: max(var(--ui-text-floor, 0px), 0.75rem); }
            .songs { display: flex; flex-direction: column; gap: 6px; margin-bottom: 8px; }
            .song { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; width: 100%; min-height: 44px; text-align: start; }
            .name { font-size: max(var(--ui-text-floor, 0px), 0.875rem); line-height: 1.35; }
        `,
    ],
})
export class HomeSongDialogComponent {
    protected readonly songs = inject(HomeSongService);
    private readonly translations = inject(TranslationService);

    protected readonly options: readonly Option[] = [
        { song: null, nameKey: 'story.home.song.auto', noteKey: 'story.home.song.note.auto' },
        { song: 'camp', nameKey: 'story.home.song.name.camp', noteKey: 'story.home.song.note.camp' },
        { song: 'base', nameKey: 'story.home.song.name.base', noteKey: 'story.home.song.note.base' },
    ];

    protected t(key: string): string {
        return this.translations.instant(key) as string;
    }
}
