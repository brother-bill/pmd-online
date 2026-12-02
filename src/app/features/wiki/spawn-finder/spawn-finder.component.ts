import {
    afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef, inject, signal, viewChild,
} from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import type { DungeonSpawnRow, DungeonSpawns, SpawnIndex, SpeciesSpawns } from '../lib/spawn-index';
import { TIER_WORDS, floorsText, percentText, searchSpecies } from '../lib/spawn-words';
import { WikiSpawnIndexService } from './spawn-index.service';

/** The eighteen types, in the order the type chart lists them. */
export const FINDER_TYPES: readonly string[] = [
    'Normal', 'Fire', 'Water', 'Electric', 'Grass', 'Ice', 'Fighting', 'Poison',
    'Ground', 'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel', 'Fairy',
];

/** How many species cards a search shows at once; the status line says when there are more. */
export const FINDER_RESULT_LIMIT = 8;

export type FinderMode = 'pokemon' | 'dungeon';
type SortKey = 'share' | 'name';

/** A dungeon row with its species attached, for the dungeon view. */
interface DungeonViewRow {
    readonly row: DungeonSpawnRow;
    readonly species: SpeciesSpawns | undefined;
}

/** One evolution relative and where it lives. */
interface RelativeView {
    readonly name: string;
    readonly places: string;
}

/**
 * "Where Pokémon live" (owner 2026-12-02): search a Pokémon by its English,
 * Spanish or Japanese name and see every dungeon it spawns in, or pick a
 * dungeon and see who lives there, most common first. Filters by type and by
 * whether a wild one can be recruited.
 *
 * The data is `buildSpawnIndex` over the live spawn tables, loaded the
 * first time the finder scrolls near the screen or is touched
 * (`WikiSpawnIndexService`), so opening the wiki does not fetch it.
 *
 * Plain native controls (a search field, two selects, a checkbox) and
 * ngx-ui buttons, so the app's focus ring, the keyboard and the pad reach
 * all of it. No heading below h3: the wiki's sections stop there, so a card
 * is named by its first line (`aria-labelledby`).
 */
@Component({
    selector: 'app-wiki-spawn-finder',
    imports: [LibGameButtonDirective],
    templateUrl: './spawn-finder.component.html',
    styleUrl: './spawn-finder.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '(focusin)': 'requestData()',
        '(pointerdown)': 'requestData()',
    },
})
export class WikiSpawnFinderComponent {
    private readonly loader = inject(WikiSpawnIndexService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly results = viewChild<ElementRef<HTMLElement>>('results');

    protected readonly types = FINDER_TYPES;
    protected readonly tierWords = TIER_WORDS;
    protected readonly floorsText = floorsText;
    protected readonly percentText = percentText;

    protected readonly index = signal<SpawnIndex | null>(null);
    protected readonly loadState = signal<'idle' | 'loading' | 'failed'>('idle');

    readonly mode = signal<FinderMode>('pokemon');
    readonly query = signal('');
    readonly typeFilter = signal('');
    readonly recruitableOnly = signal(false);
    readonly dungeonId = signal('');
    readonly sortKey = signal<SortKey>('share');
    readonly sortDescending = signal(true);

    /** Species matching the search and the filters, best match first. */
    private readonly speciesMatches = computed<SpeciesSpawns[]>(() => {
        const index = this.index();
        if (!index) return [];
        const query = this.query().trim();
        const type = this.typeFilter();
        const recruitable = this.recruitableOnly();
        if (!query && !type && !recruitable) return [];
        // With no name typed, a filter lists the species that live somewhere.
        const base = query ? searchSpecies(index, query) : index.species.filter(s => s.foundIn.length > 0);
        return base.filter(s => (!type || s.types.includes(type as never)) && (!recruitable || this.recruitableInWild(s)));
    });

    protected readonly speciesShown = computed(() => this.speciesMatches().slice(0, FINDER_RESULT_LIMIT));

    protected readonly dungeon = computed<DungeonSpawns | null>(() => {
        const index = this.index();
        if (!index) return null;
        return index.dungeonById.get(this.dungeonId()) ?? index.dungeons[0] ?? null;
    });

    protected readonly dungeonRows = computed<DungeonViewRow[]>(() => {
        const index = this.index();
        const dungeon = this.dungeon();
        if (!index || !dungeon) return [];
        const type = this.typeFilter();
        const recruitable = this.recruitableOnly();
        const rows = dungeon.rows
            .map(row => ({ row, species: index.speciesByName.get(row.species) }))
            .filter(({ species }) =>
                (!type || (species?.types.includes(type as never) ?? false)) &&
                (!recruitable || (species?.recruit.recruitable ?? false)));
        const sign = this.sortDescending() ? -1 : 1;
        return rows.sort((a, b) => this.sortKey() === 'share'
            ? sign * (a.row.share - b.row.share) || a.row.species.localeCompare(b.row.species)
            : sign * a.row.species.localeCompare(b.row.species));
    });

    /** One sentence for the live region: what is on screen now. */
    protected readonly status = computed(() => {
        const state = this.loadState();
        if (!this.index()) {
            return state === 'failed' ? 'The spawn tables did not load.' : 'Loading the spawn tables…';
        }
        if (this.mode() === 'dungeon') {
            const dungeon = this.dungeon();
            if (!dungeon) return '';
            const shown = this.dungeonRows().length;
            const all = dungeon.rows.length;
            return shown === all
                ? `${dungeon.name}: ${all} Pokémon.`
                : `${dungeon.name}: ${shown} of its ${all} Pokémon match the filters.`;
        }
        const matches = this.speciesMatches().length;
        if (!this.query().trim() && !this.typeFilter() && !this.recruitableOnly()) {
            return 'Type a Pokémon’s name, or pick a type.';
        }
        if (matches === 0) return 'No Pokémon match.';
        if (matches > FINDER_RESULT_LIMIT) {
            return `${matches} Pokémon match. Showing the first ${FINDER_RESULT_LIMIT}: type more of the name to narrow it.`;
        }
        return matches === 1 ? '1 Pokémon matches.' : `${matches} Pokémon match.`;
    });

    constructor() {
        const destroyRef = inject(DestroyRef);
        afterNextRender(() => {
            // Fetch once the finder comes near the screen. Without an
            // observer (jsdom, an old browser) the first touch fetches it.
            const view = this.host.nativeElement.ownerDocument.defaultView;
            if (!view?.IntersectionObserver) return;
            const observer = new view.IntersectionObserver(entries => {
                if (entries.some(entry => entry.isIntersecting)) {
                    observer.disconnect();
                    void this.requestData();
                }
            }, { rootMargin: '600px 0px' });
            observer.observe(this.host.nativeElement);
            destroyRef.onDestroy(() => observer.disconnect());
        });
    }

    /** Starts the load once; a failed load can be asked for again. */
    requestData(): Promise<void> {
        if (this.index() || this.loadState() === 'loading') return Promise.resolve();
        this.loadState.set('loading');
        return this.loader.load().then(
            index => {
                this.index.set(index);
                this.loadState.set('idle');
            },
            () => this.loadState.set('failed'),
        );
    }

    protected recruitableInWild(species: SpeciesSpawns): boolean {
        return species.foundIn.length > 0 && species.recruit.recruitable;
    }

    protected dungeonName(id: string): string {
        return this.index()?.dungeonById.get(id)?.name ?? id;
    }

    protected dungeonReach(id: string): string {
        return this.index()?.dungeonById.get(id)?.reach ?? '';
    }

    /** `Yes, 8.2%`, `Always`, `With bonuses`, `No`: the dungeon view's short recruit cell. */
    protected recruitShort(species: SpeciesSpawns | undefined): string {
        if (!species) return '';
        const recruit = species.recruit;
        if (recruit.always) return 'Always joins';
        if (!recruit.recruitable) return 'No';
        if (recruit.baseRate <= 0) return 'With bonuses';
        return `Yes, ${percentText(recruit.baseRate)}`;
    }

    /** `Dreepy → Drakloak at level 50; Drakloak → Dragapult at level 60`. */
    protected familyLine(species: SpeciesSpawns): string {
        return species.family?.steps.map(step => `${step.from} → ${step.to} ${step.condition}`).join('; ') ?? '';
    }

    /** Every other member of its family, and where each one lives. */
    protected relatives(species: SpeciesSpawns): RelativeView[] {
        const index = this.index();
        if (!index || !species.family) return [];
        return species.family.members
            .filter(name => name !== species.name)
            .map(name => {
                const relative = index.speciesByName.get(name);
                const places = relative?.foundIn.length
                    ? relative.foundIn
                        .map(({ dungeonId, row }) => `${this.dungeonName(dungeonId)} (${floorsText(row, true)}, ${TIER_WORDS[row.tier].toLowerCase()})`)
                        .join('; ')
                    : 'not found in dungeons';
                return { name, places };
            });
    }

    protected cardId(species: SpeciesSpawns): string {
        return `finder-${species.dexNo}-${species.name.replace(/[^A-Za-z0-9]+/g, '-')}`;
    }

    // ─── Input ───

    setMode(mode: FinderMode): void {
        this.mode.set(mode);
        void this.requestData();
    }

    protected onQuery(event: Event): void {
        this.query.set((event.target as HTMLInputElement).value);
    }

    protected onType(event: Event): void {
        this.typeFilter.set((event.target as HTMLSelectElement).value);
    }

    protected onRecruitable(event: Event): void {
        this.recruitableOnly.set((event.target as HTMLInputElement).checked);
    }

    protected onDungeon(event: Event): void {
        this.dungeonId.set((event.target as HTMLSelectElement).value);
    }

    sortBy(key: SortKey): void {
        if (this.sortKey() === key) this.sortDescending.update(d => !d);
        else {
            this.sortKey.set(key);
            // Most common first; names A to Z.
            this.sortDescending.set(key === 'share');
        }
    }

    protected ariaSort(key: SortKey): 'ascending' | 'descending' | null {
        if (this.sortKey() !== key) return null;
        return this.sortDescending() ? 'descending' : 'ascending';
    }

    /** From a dungeon's table to that Pokémon's card. */
    showSpecies(name: string): void {
        this.query.set(name);
        this.mode.set('pokemon');
        this.focusResults();
    }

    /** From a Pokémon's card to that dungeon's table. */
    showDungeon(id: string): void {
        this.dungeonId.set(id);
        this.mode.set('dungeon');
        this.focusResults();
    }

    private focusResults(): void {
        queueMicrotask(() => this.results()?.nativeElement.focus({ preventScroll: false }));
    }
}
