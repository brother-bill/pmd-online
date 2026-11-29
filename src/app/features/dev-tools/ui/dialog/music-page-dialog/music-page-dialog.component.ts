import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { LibGameButtonDirective, LibGameScrollStripComponent, copyText } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { MusicService } from '../../../../../core/services/music/music.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { DebugToolsService } from '../../../services/debug-tools.service';
import { MusicNotesService } from '../../../services/music-page/music-notes.service';
import { MUSIC_USAGE_KIND_LABELS, musicFlags, musicUsage } from '../../../lib/music-page/music-usage';
import type { MusicFlag, MusicUsage } from '../../../lib/music-page/music-usage';
import type { MusicNote } from '../../../lib/music-page/music-notes';

/** The page's filters, in the order the strip lists them. */
export const MUSIC_FILTERS = ['all', 'favorites', 'flagged', 'undescribed', 'in-game', 'unused', 'edited'] as const;
export type MusicFilter = (typeof MUSIC_FILTERS)[number];

const FILTER_LABELS: Readonly<Record<MusicFilter, string>> = {
    all: 'All',
    favorites: 'Favorites',
    flagged: 'Flagged for review',
    undescribed: 'No notes yet',
    'in-game': 'Plays in the game',
    unused: 'Not used yet',
    edited: 'Edited here',
};

/** One row of the page: a track of the pass, or a track the game plays from outside it. */
export interface MusicRow {
    readonly id: string;
    /** The owner's number; null for a track outside the listening pass. */
    readonly n: number | null;
    readonly title: string;
    /** `explorers_of_sky`, `custom`, … */
    readonly game: string;
    /** The owner's notes; null outside the pass (nothing to edit). */
    readonly note: MusicNote | null;
    readonly usages: readonly MusicUsage[];
    readonly flags: readonly MusicFlag[];
}

/** The soundtrack folders, by the names the games go by. */
const GAME_NAMES: Readonly<Record<string, string>> = {
    rescue_team_dx: 'Rescue Team DX',
    explorers_of_sky: 'Explorers of Sky',
    blue_rescue_team: 'Blue Rescue Team',
    custom: 'Made for this game',
    original: "Original: the owner's own, not from a game",
    feature: 'A screen of its own',
    fanfare: 'Fanfare',
};

/** `explorers_of_sky/1-19-boss-battle` → `Explorers of Sky`. */
function gameOf(id: string): string {
    const folder = id.split('/')[0];
    return GAME_NAMES[folder] ?? folder;
}

/** A safe DOM id part for a track. */
function domKey(id: string): string {
    return id.replace(/[^a-z0-9]+/gi, '-');
}

/**
 * Dev tools → Music → Music page (owner R19: "give me the list of songs or
 * somewhere I can view them all so I can tell you the vibes/emotions the
 * songs portray").
 *
 * Every track of the owner's listening pass, by the owner's number, with
 * the owner's tags, vibe and favorite, the scene uses the game picks from,
 * and every place it plays (`musicUsage`). Tracks the game plays from
 * outside the pass (the Stadium's rave, the quiz, a fanfare) follow, with
 * nothing to edit. The tracks at the story points the owner flagged (R20)
 * carry the owner's words.
 *
 * A row opens its editor: Play / Stop through `MusicService`, Favorite,
 * the tag toggles and a new tag, the vibe. Edits persist in this browser
 * (`MusicNotesService`); Export downloads and copies every track in the
 * owner's export shape, and Import reads one back.
 *
 * Closing the page gives the scene its music back when a preview changed
 * it. Keyboard and pad come from `DialogService`: arrows / the d-pad walk
 * the controls, Enter / Space / A press, Escape / B closes.
 */
@Component({
    selector: 'app-music-page-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, LibGameScrollStripComponent, PmdDialogFrameComponent],
    templateUrl: './music-page-dialog.component.html',
    styleUrl: './music-page-dialog.component.scss',
})
export class MusicPageDialogComponent {
    private readonly tools = inject(DebugToolsService);
    private readonly music = inject(MusicService);
    private readonly translations = inject(TranslationService);
    protected readonly store = inject(MusicNotesService);

    /** The gate, asked again here: a player who reaches the dialog some other way sees a locked notice. */
    protected readonly allowed = this.tools.canUseDevTools();
    protected readonly title = this.translations.instant('devTools.music.title') as string;
    protected readonly kindLabels = MUSIC_USAGE_KIND_LABELS;
    protected readonly domKey = domKey;

    protected readonly text = signal('');
    protected readonly filter = signal<MusicFilter>('all');
    /** The track whose editor is open. */
    protected readonly openId = signal<string | null>(null);
    protected readonly newTag = signal('');
    protected readonly status = signal<string | null>(null);
    /** The track playing now (`MusicService.track`). */
    protected readonly playing = this.music.track;

    /** What was playing when the page opened, and whether a preview has changed it. */
    private readonly before = this.music.current();
    private previewed = false;

    private readonly usage = musicUsage();
    private readonly flagIndex = musicFlags();

    /** Tracks the game plays that the pass does not list, in the order the index met them. */
    private readonly extras: readonly MusicRow[] = [...this.usage.keys()]
        .filter(id => this.store.note(id) === undefined)
        .map(id => ({
            id,
            n: null,
            title: id.split('/').pop()!.replace(/\.(mp3|ogg)$/, ''),
            game: gameOf(id),
            note: null,
            usages: this.usage.get(id) ?? [],
            flags: this.flagIndex.get(id) ?? [],
        }));

    protected readonly rows = computed<readonly MusicRow[]>(() => [
        ...this.store.notes().map(note => ({
            id: note.id,
            n: note.n,
            title: note.title,
            game: gameOf(note.id),
            note,
            usages: this.usage.get(note.id) ?? [],
            flags: this.flagIndex.get(note.id) ?? [],
        })),
        ...this.extras,
    ]);

    protected readonly filters = computed(() =>
        MUSIC_FILTERS.map(id => ({
            id,
            label: FILTER_LABELS[id],
            count: this.rows().filter(row => matchesFilter(row, id)).length,
        })),
    );

    protected readonly shown = computed<readonly MusicRow[]>(() => {
        const filter = this.filter();
        const words = this.text().trim().toLowerCase().split(/\s+/).filter(Boolean);
        return this.rows().filter(row => matchesFilter(row, filter) && words.every(word => haystack(row).includes(word)));
    });

    constructor() {
        const { moved, left } = this.store.migration;
        if (moved > 0 || left > 0) {
            this.status.set(
                `Brought ${moved} mood note${moved === 1 ? '' : 's'} over from the asset map into the vibes` +
                    (left > 0 ? `; ${left} for tracks outside the catalog stay where they were.` : '.'),
            );
        }
        inject(DestroyRef).onDestroy(() => this.giveMusicBack());
    }

    protected toggle(id: string): void {
        this.openId.set(this.openId() === id ? null : id);
        this.newTag.set('');
    }

    protected async playOrStop(row: MusicRow): Promise<void> {
        this.previewed = true;
        if (this.playing() === row.id) {
            await this.music.stop(300);
            this.status.set(`Stopped ${row.title}.`);
            return;
        }
        const result = await this.music.play(row.id, { loop: true, crossfadeMs: 300 });
        this.status.set(
            result === 'playing'
                ? `Playing ${row.n === null ? '' : `${row.n}. `}${row.title}.`
                : result === 'blocked'
                  ? 'The browser held the music back until the next click or key press.'
                  : `The browser could not play ${row.id}.`,
        );
    }

    protected async stopAll(): Promise<void> {
        this.previewed = true;
        await this.music.stop(300);
        this.status.set('Music stopped.');
    }

    protected toggleFavorite(note: MusicNote): void {
        this.store.update(note.id, { favorite: !note.favorite });
    }

    protected toggleTag(note: MusicNote, tag: string): void {
        const tags = note.tags.includes(tag) ? note.tags.filter(t => t !== tag) : [...note.tags, tag];
        this.store.update(note.id, { tags });
    }

    protected addTag(note: MusicNote): void {
        const added = this.newTag()
            .split(',')
            .map(tag => tag.trim())
            .filter(Boolean);
        if (added.length === 0) return;
        this.store.update(note.id, { tags: [...note.tags, ...added] });
        this.newTag.set('');
    }

    protected setVibe(note: MusicNote, event: Event): void {
        this.store.update(note.id, { vibe: (event.target as HTMLTextAreaElement).value });
    }

    protected revert(note: MusicNote): void {
        this.store.revert(note.id);
        this.status.set(`${note.n}. ${note.title} is back to the listening pass.`);
    }

    /** Every track in the owner's export shape: downloaded, and copied for the operator. */
    protected async exportJson(): Promise<void> {
        const rows = this.store.exportRows();
        const json = JSON.stringify(rows, null, 2);
        const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = 'pmd-music-notes.json';
        link.click();
        URL.revokeObjectURL(url);
        const copied = await copyText(json, document);
        const edited = this.store.editedCount();
        this.status.set(
            `Exported ${rows.length} tracks (${edited} edited here) ` +
                (copied ? '(downloaded and copied).' : '(downloaded; the clipboard refused).'),
        );
    }

    protected async importFile(event: Event): Promise<void> {
        const input = event.target as HTMLInputElement;
        const file = input.files?.[0];
        input.value = '';
        if (!file) return;
        try {
            const result = this.store.importJson(await file.text());
            const extra = [
                result.unknown.length ? `${result.unknown.length} named no track (${result.unknown.slice(0, 3).join(', ')})` : '',
                result.invalid ? `${result.invalid} unreadable` : '',
            ].filter(Boolean);
            this.status.set(
                `Imported ${file.name}: ${result.matched} tracks read, ${result.changed} changed` +
                    (extra.length ? `; ${extra.join('; ')}.` : '.'),
            );
        } catch (error) {
            this.status.set(`Could not import ${file.name}: ${error instanceof Error ? error.message : String(error)}`);
        }
    }

    protected usageLine(usage: MusicUsage): string {
        return usage.detail ? `${usage.where}: ${usage.detail}` : usage.where;
    }

    /** The scene had music when the page opened and a preview changed it: put it back. */
    private giveMusicBack(): void {
        if (!this.previewed || this.music.current() === this.before) return;
        if (this.before) void this.music.play(this.before, { loop: true, crossfadeMs: 300 });
        else void this.music.stop(300);
    }
}

function matchesFilter(row: MusicRow, filter: MusicFilter): boolean {
    switch (filter) {
        case 'all':
            return true;
        case 'favorites':
            return row.note?.favorite === true;
        case 'flagged':
            return row.flags.length > 0;
        case 'undescribed':
            return row.note !== null && row.note.tags.length === 0 && !row.note.vibe.trim();
        case 'in-game':
            return row.usages.length > 0;
        case 'unused':
            return row.usages.length === 0;
        case 'edited':
            return row.note?.edited === true;
    }
}

/** What the search box matches: number, title, id, tags, vibe, uses and where it plays. */
function haystack(row: MusicRow): string {
    const note = row.note;
    return [
        row.n === null ? '' : `#${row.n} ${row.n}`,
        row.title,
        row.id,
        row.game,
        ...(note ? [...note.tags, note.vibe, ...note.uses] : []),
        ...row.usages.map(usage => `${usage.where} ${usage.detail ?? ''}`),
    ]
        .join(' ')
        .toLowerCase();
}
