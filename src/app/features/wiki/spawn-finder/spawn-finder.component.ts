import {
    afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef, inject, signal, viewChild,
} from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { FRIEND_AREAS_READER_HREF, STARTER_HOUSED_NOTE, friendAreaPriceText } from '../lib/friend-area-words';
import { IQ_GROUP_TEXT, IQ_SKILLS_READER_HREF } from '../lib/iq-groups';
import type { DungeonSpawnRow, DungeonSpawns, SpawnIndex, SpeciesSpawns } from '../lib/spawn-index';
import {
    DEX_GENERATIONS, TIER_WORDS, evolutionShort, floorsText, generationLabel, percentText, placeText, searchSpecies,
    speciesOfGeneration,
} from '../lib/spawn-words';
import type { WikiText } from '../wiki.models';
import { WikiSpawnIndexService } from './spawn-index.service';

/** The eighteen types, in the order the type chart lists them. */
export const FINDER_TYPES: readonly string[] = [
    'Normal', 'Fire', 'Water', 'Electric', 'Grass', 'Ice', 'Fighting', 'Poison',
    'Ground', 'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel', 'Fairy',
];

/** How many species cards a search shows at once; the status line says when there are more. */
export const FINDER_RESULT_LIMIT = 8;

export type FinderMode = 'pokemon' | 'dungeon' | 'dex';
type SortKey = 'share' | 'name';

/** A dungeon row with its species attached, for the dungeon view. */
interface DungeonViewRow {
    readonly row: DungeonSpawnRow;
    readonly species: SpeciesSpawns | undefined;
}

/** One Pokédex row: a species, where it lives and how it evolves, in words. */
interface DexViewRow {
    readonly species: SpeciesSpawns;
    /** Each dungeon it lives in, then each other way in. */
    readonly places: readonly string[];
    /** `evolutionShort`: what it evolves from, then into, and with what. */
    readonly evolution: readonly string[];
}

/** One evolution relative and where it lives. */
interface RelativeView {
    readonly name: string;
    readonly places: string;
}

/**
 * "Where Pokémon live" (owner 2026-12-02): search a Pokémon by its English,
 * Spanish or Japanese name and see every dungeon it spawns in, or pick a
 * dungeon and see who lives there, most common first, or browse the Pokédex
 * a generation at a time with every Pokémon's habitats on its row (Discord
 * #chat, 2026-12-05). Filters by type and by whether a wild one can be
 * recruited. Every card and row names the Friend Area the Pokémon lives in
 * and its price (#6139), linked to the wiki's Friend Areas section. A card
 * also names the Pokémon's IQ group, linked to the IQ skills table.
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
    private readonly translation = inject(TranslationService);
    private readonly results = viewChild<ElementRef<HTMLElement>>('results');

    protected readonly types = FINDER_TYPES;
    protected readonly tierWords = TIER_WORDS;
    protected readonly floorsText = floorsText;
    protected readonly percentText = percentText;
    protected readonly generations = DEX_GENERATIONS;
    protected readonly generationLabel = generationLabel;
    protected readonly friendAreasHref = FRIEND_AREAS_READER_HREF;
    protected readonly friendAreaPriceText = friendAreaPriceText;
    protected readonly starterNote = STARTER_HOUSED_NOTE;
    protected readonly iqSkillsHref = IQ_SKILLS_READER_HREF;
    protected readonly iqText = IQ_GROUP_TEXT;

    protected readonly index = signal<SpawnIndex | null>(null);
    protected readonly loadState = signal<'idle' | 'loading' | 'failed'>('idle');

    readonly mode = signal<FinderMode>('pokemon');
    readonly query = signal('');
    readonly typeFilter = signal('');
    readonly recruitableOnly = signal(false);
    readonly dungeonId = signal('');
    /** The Pokédex's generation, an index into `DEX_GENERATIONS`. */
    readonly generation = signal(0);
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

    /** The generation's species that pass the filters, in dex order, each with where it lives. */
    protected readonly dexRows = computed<DexViewRow[]>(() => {
        const index = this.index();
        if (!index) return [];
        const type = this.typeFilter();
        const recruitable = this.recruitableOnly();
        return speciesOfGeneration(index, DEX_GENERATIONS[this.generation()])
            .filter(species => (!type || species.types.includes(type as never)) && (!recruitable || this.recruitableInWild(species)))
            .map(species => ({ species, places: this.placesOf(species), evolution: evolutionShort(species) }));
    });

    /** One sentence for the live region: what is on screen now. */
    protected readonly status = computed(() => {
        const state = this.loadState();
        if (!this.index()) {
            return state === 'failed' ? 'The spawn tables did not load.' : 'Loading the spawn tables…';
        }
        if (this.mode() === 'dex') {
            const generation = DEX_GENERATIONS[this.generation()];
            const all = speciesOfGeneration(this.index()!, generation);
            const shown = this.dexRows().length;
            const head = `Generation ${generation.gen} (${generation.region})`;
            if (shown === all.length) {
                const living = all.filter(species => species.foundIn.length > 0).length;
                return `${head}: ${all.length} Pokémon, ${living} of them live in a dungeon.`;
            }
            return shown === 0
                ? `${head}: none of its ${all.length} Pokémon match the filters.`
                : `${head}: ${shown} of its ${all.length} Pokémon match the filters.`;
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

    /** The IQ line is in the player's language, unlike the rest of the finder. */
    protected language(): string {
        return this.translation.getCurrentLang() || 'en';
    }

    protected words(text: WikiText): string {
        return String(this.translation.instant(text.key, {}));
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

    /** `Linoone-Galar does not evolve into …`: the main-series evolutions the Luminous Spring does not offer. */
    protected elsewhereLine(species: SpeciesSpawns): string {
        const names = species.evolvesElsewhere;
        const list = names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
        return `${species.name} does not evolve into ${list} here yet: the Luminous Spring has no such evolution.`;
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

    /**
     * A Pokédex row's habitats: each dungeon, then every other way in, and
     * for a Pokémon with neither, the one it evolves from.
     */
    private placesOf(species: SpeciesSpawns): string[] {
        const places = [
            ...species.foundIn.map(({ dungeonId, row }) => placeText(this.dungeonName(dungeonId), row)),
            ...species.otherShort,
        ];
        if (places.length > 0) return places;
        const from = species.family?.steps.find(step => step.to === species.name)?.from;
        return [from ? `No wild home: evolves from ${from}` : 'Not found anywhere yet'];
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

    protected onGeneration(event: Event): void {
        this.generation.set(Number((event.target as HTMLSelectElement).value));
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
