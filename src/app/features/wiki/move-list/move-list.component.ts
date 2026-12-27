import {
    afterNextRender, ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, Injector, input, linkedSignal,
    output, signal, untracked, viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { TYPE_LABEL_KEYS } from '../../../shared/config/type-labels.config';
import { moveCategoryKey, moveRangeKey, moveTargetKey } from '../../../shared/components/move-details/move-details.component';
import { moveDetails } from '../../../shared/lib/pokemon-data';
import { moveRangeShortKey } from '../../../shared/lib/pokemon-data/move-range-tiles';
import type { PMDMoveRange } from '../../../shared/lib/pokemon-data/pmd-types';
import {
    accuracyText, inGameText, MOVE_TYPES, moveAnchor, moveFacts, NO_DESCRIPTION, RANGE_MEANINGS, RULE_POWER,
    type MoveFacts, type MoveLearner,
} from '../lib/move-facts';
import {
    asksWhoLearns, filterMoves, isFiltered, LEARN_WAYS, learnsBy, NO_MOVE_FILTERS,
    type LearnWay, type MoveFilters, type MoveLearners,
} from '../lib/move-filter';
import {
    asksTeam, canLearn, filterTeamMoves, MY_TEAM, teamMemberValue,
    type TeamLearner, type TeamMember, type TeamMoves,
} from '../lib/team-moves';
import { MOVES_SECTION_ID, moveFragment } from './move-link';
import { WikiMoveLearnersService } from './move-learners.service';
import { WikiTeamMovesService } from './team-moves.service';

/** Rows drawn at first; the topics below the list stay a short scroll away. */
export const MOVE_LIST_FIRST = 25;
/** Rows each "Show more moves" adds. */
export const MOVE_LIST_MORE = 50;
/** A list of Pokémon longer than this waits behind its button. */
export const LEARNERS_SHOWN = 12;

const CATEGORIES = ['Physical', 'Special', 'Status'] as const;

const POWER_KEYS: Readonly<Record<string, string>> = {
    [RULE_POWER.other]: 'story.wiki.moveList.power.varies',
    [RULE_POWER.fixed]: 'story.wiki.moveList.power.fixed',
    [RULE_POWER.ohko]: 'story.wiki.moveList.power.ko',
    '—': 'story.moveDetails.power.none',
};

const WAY_KEYS: Readonly<Record<LearnWay, string>> = {
    level: 'story.wiki.moveList.how.level',
    tm: 'story.wiki.moveList.how.tm',
    egg: 'story.wiki.moveList.how.egg',
};

const LEARNER_KEYS: Readonly<Record<LearnWay, string>> = {
    level: 'story.wiki.moveList.learners.level',
    tm: 'story.wiki.moveList.learners.tm',
    egg: 'story.wiki.moveList.learners.egg',
};

/** The Pokémon that learn a move one way. `lines` has one line a level, and one line for a TM or an egg. */
interface LearnerGroup {
    readonly way: LearnWay;
    readonly title: string;
    readonly folds: boolean;
    readonly lines: readonly { readonly label: string; readonly names: string }[];
}

/** How the player's team stands with a move: a line for each member that can learn it, and who knows it. */
interface TeamGroup {
    readonly can: readonly { readonly id: string; readonly name: string; readonly ways: string }[];
    /** The names of the members that know it, or ''. */
    readonly knows: string;
    /** Somebody could learn it on Electivire's egg page, which the team's rank does not open yet. */
    readonly eggLocked: boolean;
}

/** An option of a filter: what it filters by and what it says. */
interface FilterOption {
    readonly value: string;
    readonly label: string;
}

/**
 * Every move, on the wiki's Moves section (doc 101 §8, ticket 11): the facts
 * of `lib/move-facts.ts` in one list with filters, and a move that opens in
 * place on what it does, its range in words and who learns it. Several can
 * stay open, so opening one never moves the row under the player's finger.
 *
 * A move has an address, `/wiki#moves?move=flamethrower` (`move-link.ts`).
 * The reader hands it in as `link`; the list then shows that move, opened,
 * and says so with `linkShown` for the reader to scroll to. Like the
 * calculator, the list never writes the address bar.
 *
 * "Learned by" also offers the player's team and each of its members when
 * this device's save has one (`WikiTeamMovesService`): the moves a TM,
 * Electivire or a level can still teach them, so none they know already. An
 * open move then says who on the team can learn it and how.
 *
 * Which Pokémon there are is asked for as the list is drawn; who learns what
 * (`WikiMoveLearnersService`) only once a move is opened or a filter needs it.
 *
 * Native fields and ngx-ui buttons, so the app's ring, the keyboard, touch
 * and the pad reach all of it. On a narrow page each row is drawn as a block
 * instead of a table row; the roles in the template keep it a table to a
 * screen reader there. No heading: the wiki's sections go h2, h3, and the
 * table's caption names the list.
 *
 * The words are the packs', in the player's language; the names and effects
 * of moves, the names of Pokémon and why a move is withheld are the wiki's
 * English.
 */
@Component({
    selector: 'app-wiki-move-list',
    imports: [LibGameButtonDirective],
    templateUrl: './move-list.component.html',
    styleUrl: './move-list.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[attr.lang]': 'lang()' },
})
export class WikiMoveListComponent {
    /** In the Journal: a move's link opens the public reader in a new tab. */
    readonly embedded = input(false);
    /** The move a link asks for. A new object asks again, for the same move too. */
    readonly link = input<{ readonly move: string } | null>(null);
    /** The id of the linked move's button, once it is on the page. */
    readonly linkShown = output<string>();

    private readonly translation = inject(TranslationService);
    private readonly learnersService = inject(WikiMoveLearnersService);
    private readonly teamService = inject(WikiTeamMovesService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly injector = inject(Injector);
    private readonly nameField = viewChild.required<ElementRef<HTMLInputElement>>('nameField');
    /** Changes on every language switch, so the computeds that translate follow it. */
    private readonly languageChange = toSignal(inject(TranslateService).onLangChange, { initialValue: null });

    protected readonly lang = computed(() => {
        this.languageChange();
        return this.translation.getCurrentLang() || 'en';
    });

    private readonly moves = moveFacts();
    protected readonly filters = signal<MoveFilters>(NO_MOVE_FILTERS);
    protected readonly filtered = computed(() => isFiltered(this.filters()));

    protected readonly species = signal<readonly string[]>([]);
    private readonly learners = signal<MoveLearners | null>(null);
    protected readonly learnersFailed = signal(false);
    /** The latest load of who learns what; a spec awaits it. */
    learnersLoaded: Promise<void> = Promise.resolve();

    /** The player's team; null with no save, nobody on it, or a save that cannot be read. */
    private readonly team = signal<TeamMoves | null>(null);
    /** The read of the team; a spec awaits it. */
    readonly teamLoaded: Promise<void>;
    protected readonly myTeam = MY_TEAM;
    protected readonly teamOptions = computed<readonly FilterOption[]>(() => {
        this.languageChange();
        return (this.team()?.members ?? []).map(member => ({
            value: teamMemberValue(member),
            label: this.t('story.wiki.moveList.filter.team-member', { name: memberName(member), level: member.level }),
        }));
    });
    /** Filtered by the team, which leaves out the moves it knows; the status line says so. */
    private readonly byTeam = computed(() => asksTeam(this.filters().learnedBy));

    /** The moves that match, or null while the filters wait for who learns what. */
    private readonly matches = computed(() => {
        const team = this.team();
        if (team && this.byTeam()) {
            const { learnedBy, how } = this.filters();
            const others = filterMoves(this.moves, { ...this.filters(), learnedBy: '', how: '' }, new Map());
            return filterTeamMoves(others, team, learnedBy, how);
        }
        const learners = this.learners();
        if (!learners && asksWhoLearns(this.filters())) return null;
        return filterMoves(this.moves, this.filters(), learners ?? new Map());
    });
    private readonly limit = linkedSignal({ source: this.filters, computation: () => MOVE_LIST_FIRST });
    protected readonly shown = computed(() => this.matches()?.slice(0, this.limit()) ?? []);
    protected readonly hasMore = computed(() => (this.matches()?.length ?? 0) > this.limit());

    /** The one polite status line: how many moves the list holds now. */
    protected readonly status = computed(() => {
        this.languageChange();
        const matches = this.matches();
        if (!matches) {
            return this.t(this.learnersFailed() ? 'story.wiki.moveList.learners.failed' : 'story.wiki.moveList.learners.loading');
        }
        if (matches.length === 0) return this.t('story.wiki.moveList.status.none');
        const count = this.filtered()
            ? this.t('story.wiki.moveList.status.some', { count: matches.length, total: this.moves.length })
            : this.t('story.wiki.moveList.status.all', { count: this.moves.length });
        return [
            count,
            this.byTeam() ? this.t('story.wiki.moveList.status.team') : '',
            this.hasMore() ? this.t('story.wiki.moveList.status.shown', { shown: this.limit() }) : '',
        ].filter(Boolean).join(' ');
    });

    protected readonly typeOptions = this.options(MOVE_TYPES, type => TYPE_LABEL_KEYS[type]);
    protected readonly rangeOptions = this.options(Object.keys(RANGE_MEANINGS) as PMDMoveRange[], moveRangeShortKey);
    protected readonly categoryOptions = this.options(CATEGORIES, moveCategoryKey);
    protected readonly howOptions = this.options(LEARN_WAYS, way => WAY_KEYS[way]);

    /** The open moves' ids. */
    private readonly opened = signal<ReadonlySet<string>>(new Set());
    /** The long lists of Pokémon that are open, as `<move id>:<way>`. */
    private readonly unfolded = signal<ReadonlySet<string>>(new Set());

    constructor() {
        this.loadSpecies();
        this.teamLoaded = this.teamService.load().then(team => this.team.set(team), () => undefined);
        effect(() => {
            const link = this.link();
            if (link) untracked(() => this.openLinked(moveAnchor(link.move)));
        });
        effect(() => {
            if ((asksWhoLearns(this.filters()) && !this.byTeam()) || this.opened().size > 0) untracked(() => this.loadLearners());
        });
    }

    /** On a failure the "Learned by" filter stays at any Pokémon until `loadLearners` gets through. */
    private loadSpecies(): void {
        this.learnersService.species().then(species => this.species.set(species), () => undefined);
    }

    /** Starts the load once; after a failure, "Try again" starts another. */
    private loadLearners(): void {
        if (this.learners() || this.learnersFailed() || this.loading) return;
        this.loading = true;
        this.learnersLoaded = this.learnersService.load().then(
            learners => {
                this.learners.set(learners);
                if (this.species().length === 0) this.loadSpecies();
            },
            () => this.learnersFailed.set(true),
        ).finally(() => { this.loading = false; });
    }
    private loading = false;

    protected retry(): void {
        this.learnersFailed.set(false);
        this.loadLearners();
    }

    private openLinked(id: string): void {
        const move = this.moves.find(entry => entry.id === id);
        if (!move) return;
        this.filters.set({ ...NO_MOVE_FILTERS, name: move.name });
        this.opened.update(opened => new Set(opened).add(id));
        afterNextRender(() => this.linkShown.emit(this.buttonId(move)), { injector: this.injector });
    }

    // ─── Input ───

    protected setFilter(filter: keyof MoveFilters, event: Event): void {
        const { value } = event.target as HTMLInputElement | HTMLSelectElement;
        this.filters.update(filters => ({ ...filters, [filter]: value }));
    }

    /** The button goes away with the filters, so focus moves to the first of them. */
    protected clear(): void {
        this.filters.set(NO_MOVE_FILTERS);
        this.nameField().nativeElement.focus();
    }

    protected toggle(move: MoveFacts): void {
        this.opened.update(opened => toggled(opened, move.id));
    }

    protected toggleLearners(move: MoveFacts, way: LearnWay): void {
        this.unfolded.update(unfolded => toggled(unfolded, `${move.id}:${way}`));
    }

    /** Adds rows and puts focus on the first new one. */
    protected showMore(): void {
        const next = this.matches()?.[this.limit()];
        this.limit.update(limit => limit + MOVE_LIST_MORE);
        if (!next) return;
        afterNextRender(
            () => this.host.nativeElement.querySelector<HTMLElement>(`#${this.buttonId(next)}`)?.focus(),
            { injector: this.injector },
        );
    }

    // ─── What a row says ───

    protected isOpen(move: MoveFacts): boolean { return this.opened().has(move.id); }
    protected isUnfolded(move: MoveFacts, way: LearnWay): boolean { return this.unfolded().has(`${move.id}:${way}`); }
    protected buttonId(move: MoveFacts): string { return `${MOVES_SECTION_ID}-list-${move.id}`; }
    protected shareHref(move: MoveFacts): string { return `/wiki#${moveFragment(move.id)}`; }

    protected typeText(move: MoveFacts): string { return this.t(TYPE_LABEL_KEYS[move.type]); }
    protected categoryText(move: MoveFacts): string { return this.t(`story.moveDetails.category.${move.category}`); }
    protected powerText(move: MoveFacts): string {
        const key = POWER_KEYS[move.power];
        return key ? this.t(key) : move.power;
    }
    protected accuracyText(move: MoveFacts): string {
        return move.accuracy === accuracyText(0)
            ? this.t('story.moveDetails.accuracy.sure')
            : this.t('story.moveDetails.accuracy.value', { value: parseInt(move.accuracy, 10) });
    }
    protected rangeText(move: MoveFacts): string { return this.t(moveRangeShortKey(move.range)); }
    protected rangeInWords(move: MoveFacts): string { return this.t(moveRangeKey(move.range)); }
    protected targetText(move: MoveFacts): string { return this.t(moveTargetKey(moveDetails(move.name).target)); }
    protected effectText(move: MoveFacts): string { return move.description ?? NO_DESCRIPTION; }
    protected withheldText(move: MoveFacts): string { return inGameText(move); }

    /** Who learns the move, a group for each way somebody does; null until that is known. */
    protected learnersOf(move: MoveFacts): readonly LearnerGroup[] | null {
        const all = this.learners();
        if (!all) return null;
        const learners = all.get(move.id) ?? [];
        return LEARN_WAYS.flatMap(way => {
            const group = learners.filter(learner => learnsBy(learner, way));
            if (group.length === 0) return [];
            return [{
                way,
                title: this.t(LEARNER_KEYS[way], { count: group.length }),
                folds: group.length > LEARNERS_SHOWN,
                lines: way === 'level' ? this.levelLines(group) : [{ label: '', names: namesOf(group) }],
            }];
        });
    }

    /** How the team stands with the move; null with no team. */
    protected teamOf(move: MoveFacts): TeamGroup | null {
        const team = this.team();
        if (!team) return null;
        const learners = team.learners.get(move.id) ?? [];
        const can = learners.filter(learner => canLearn(learner));
        return {
            can: can.map(learner => ({
                id: learner.member.id, name: memberName(learner.member), ways: this.waysText(learner),
            })),
            knows: learners.filter(learner => learner.knows).map(learner => memberName(learner.member)).join(this.separator()),
            eggLocked: team.eggPageLocked && can.some(learner => learner.egg),
        };
    }

    private waysText({ levels, relearn, tm, egg }: TeamLearner): string {
        return [
            ...levels.map(level => this.t('story.wiki.moveList.learners.at-level', { level })),
            relearn ? this.t('story.wiki.moveList.team.relearn') : '',
            tm ? this.t(WAY_KEYS.tm) : '',
            egg ? this.t('story.wiki.moveList.team.egg') : '',
        ].filter(Boolean).join(this.separator());
    }

    private separator(): string { return this.t('story.shop.tm-learners.separator'); }

    private levelLines(learners: readonly MoveLearner[]): LearnerGroup['lines'] {
        const byLevel = new Map<number, MoveLearner[]>();
        for (const learner of learners) {
            for (const level of new Set(learner.levels)) byLevel.set(level, [...(byLevel.get(level) ?? []), learner]);
        }
        return [...byLevel].sort(([a], [b]) => a - b).map(([level, at]) => ({
            label: level === 0
                ? this.t('story.wiki.moveList.learners.on-evolving')
                : this.t('story.wiki.moveList.learners.at-level', { level }),
            names: namesOf(at),
        }));
    }

    protected t(key: string, params?: Record<string, unknown>): string {
        return String(this.translation.instant(key, params));
    }

    private options<T extends string>(values: readonly T[], key: (value: T) => string) {
        return computed<readonly FilterOption[]>(() => {
            this.languageChange();
            return values.map(value => ({ value, label: this.t(key(value)) }));
        });
    }
}

/** A nickname does not say which Pokémon it is, so the species follows it. */
function memberName({ name, species }: TeamMember): string {
    return name === species ? species : `${name} (${species})`;
}

function namesOf(learners: readonly MoveLearner[]): string {
    return learners.map(learner => learner.species).join(', ');
}

function toggled(set: ReadonlySet<string>, value: string): ReadonlySet<string> {
    const next = new Set(set);
    if (!next.delete(value)) next.add(value);
    return next;
}
