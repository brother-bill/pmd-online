import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
import {
    ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal, untracked,
} from '@angular/core';
import { injectText } from '../../../core/services/i18n/inject-text';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import {
    LibGameButtonDirective,
    LibGameCheckboxDirective,
    LibGameChoiceDirective,
    LibGameRadioDirective,
    LibGameStepperComponent,
    type LibGameStepperCorrection,
} from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { BALANCE } from '../../../shared/config/balance.config';
import { MAX_LEVEL } from '../../../shared/types/pokemon';
import { lastIqSkillsOn } from '../../../shared/lib/pokemon-data';
import { getDefaultMoveset } from '../../dungeon/lib/turn-system/entity-stats-factory';
import {
    CALC_WEATHERS,
    FOE_KINDS,
    STAGE_CHANGE_MAX,
    abilitiesOf,
    calculableMoves,
    calculateMatchup,
    defaultAbility,
    defaultInputs,
    heldStatItems,
    inputsFromFragment,
    isCalculableMove,
    matchupFragment,
    speciesNames,
    type CalcFighter,
    type CalcInputs,
    type CalcSide,
    type CalcWeather,
    type FoeKind,
    type MatchupResult,
} from './damage-calculator';
import { TYPE_KEYS, WEATHER_KEYS, damageSteps, type StepParam } from './damage-steps';

/** The stepper's typed-entry corrections, in the player's language. */
const CORRECTION_KEYS: Readonly<Record<LibGameStepperCorrection['reason'], string>> = {
    invalid: 'story.wiki.calculator.correction.invalid',
    below: 'story.wiki.calculator.correction.below',
    above: 'story.wiki.calculator.correction.above',
};

/** Which side of the form a field belongs to. */
type Role = 'attacker' | 'defender';

/**
 * The damage calculator on the wiki's `damage-calculator` section (owner,
 * 2026-12-02). A form over `CalcInputs`, the damage and hits to defeat, and
 * the calculation step by step (`damageSteps`), all from the game's own
 * damage code (`damage-calculator.ts` says which). The reader loads it with
 * `@defer`, so neither the reader's chunk nor the game's boot carries it.
 *
 * The matchup lives in the link: `/wiki#damage-calculator?a=pikachu&…`
 * (`matchupFragment`). The reader passes a calculator fragment to this
 * component on load and on every `hashchange`; the form never writes the
 * address bar itself, so the Back button stays the reader's.
 *
 * Words are the language packs' (`story.wiki.calculator.*`) in the player's
 * language, on a `lang` of their own; names of species, moves, abilities and
 * items stay the dex's English, as the combat log's do.
 */
@Component({
    selector: 'app-damage-calculator',
    imports: [
        LibGameButtonDirective,
        LibGameCheckboxDirective,
        LibGameChoiceDirective,
        LibGameRadioDirective,
        LibGameStepperComponent,
        NgTemplateOutlet,
    ],
    templateUrl: './damage-calculator.component.html',
    styleUrl: './damage-calculator.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[attr.lang]': 'lang()' },
})
export class DamageCalculatorComponent {
    protected readonly t = injectText();
    /** In the Journal: the link opens the public reader in a new tab. */
    readonly embedded = input(false);

    private readonly translation = inject(TranslationService);
    private readonly document = inject(DOCUMENT);
    /** Changes on every language switch, so the computeds that translate follow it. */
    private readonly languageChange = toSignal(inject(TranslateService).onLangChange, { initialValue: null });

    protected readonly lang = computed(() => {
        this.languageChange();
        return this.translation.getCurrentLang() || 'en';
    });

    protected readonly inputs = signal<CalcInputs>(this.linkedInputs() ?? defaultInputs());

    protected readonly result = computed<MatchupResult | null>(() => {
        try {
            return calculateMatchup(this.inputs());
        } catch (error) {
            console.error('[DamageCalculator] matchup failed', error);
            return null;
        }
    });

    protected readonly steps = computed(() => {
        const result = this.result();
        this.languageChange();
        return result ? damageSteps(result).map(step => this.t(step.key, this.params(step.params))) : [];
    });

    protected readonly summary = computed(() => {
        const result = this.result();
        this.languageChange();
        if (!result) return null;
        const { inputs } = result;
        const [min, max] = result.range;
        const hits = result.hitsToDefeat;
        return {
            matchup: this.t('story.wiki.calculator.summary.matchup', {
                attacker: inputs.attacker.species, attackerLevel: inputs.attacker.level,
                attackerTypes: this.types(result.attackerTypes),
                defender: inputs.defender.species, defenderLevel: inputs.defender.level,
                defenderTypes: this.types(result.defenderTypes),
                move: inputs.move, moveType: this.types([result.moveType]),
            }),
            damage: min === max
                ? this.t('story.wiki.calculator.summary.damage-exact', { damage: this.number(min) })
                : this.t('story.wiki.calculator.summary.damage', { min: this.number(min), max: this.number(max) }),
            hp: result.hpMultiplier !== 1
                ? this.t('story.wiki.calculator.summary.hp-boss', {
                    defender: inputs.defender.species, hp: this.number(result.defenderHp),
                    multiplier: this.number(result.hpMultiplier), team: inputs.teamSize,
                })
                : this.t('story.wiki.calculator.summary.hp', {
                    defender: inputs.defender.species, hp: this.number(result.defenderHp),
                }),
            hits: !hits
                ? this.t('story.wiki.calculator.summary.no-hits')
                : hits[0] === hits[1]
                    ? this.t('story.wiki.calculator.summary.hits-exact', { hits: hits[0] })
                    : this.t('story.wiki.calculator.summary.hits', { fewest: hits[0], most: hits[1] }),
        };
    });

    protected readonly speciesNames = speciesNames();
    protected readonly items = heldStatItems();
    protected readonly weathers = CALC_WEATHERS;
    /** Giant Toppler's box is there only while the skill is in the game. */
    protected readonly lastIqSkills = lastIqSkillsOn();
    protected readonly foeKinds = FOE_KINDS;
    protected readonly maxLevel = MAX_LEVEL;
    protected readonly stageMax = STAGE_CHANGE_MAX;
    protected readonly maxTeam = BALANCE.partyMaxPlayers;
    protected readonly weatherKeys = WEATHER_KEYS;

    /** The attacker's moves at its level (`getDefaultMoveset`), the ones the calculator can show. */
    protected readonly knownMoves = signal<readonly string[]>([]);
    protected readonly otherMoves = computed(() => {
        const known = new Set(this.knownMoves());
        return calculableMoves().filter(move => !known.has(move));
    });
    /** Set when the attacker changed species: its first known move replaces the move. */
    private pickKnownMove = false;
    /** The latest moveset load; a spec awaits it. */
    movesLoaded: Promise<void> = Promise.resolve();

    protected readonly fragment = computed(() => matchupFragment(this.inputs()));
    protected readonly shareHref = computed(() => `/wiki#${this.fragment()}`);
    protected readonly copyNote = signal('');

    constructor() {
        effect(() => {
            const { species, level } = this.inputs().attacker;
            untracked(() => this.loadKnownMoves(species, level));
        });
        const view = this.document.defaultView;
        if (view) {
            const onHashChange = () => {
                const linked = this.linkedInputs();
                if (linked) this.inputs.set(linked);
            };
            view.addEventListener('hashchange', onHashChange);
            inject(DestroyRef).onDestroy(() => view.removeEventListener('hashchange', onHashChange));
        }
    }

    /** The matchup in the address bar's fragment, when it is the calculator's. */
    private linkedInputs(): CalcInputs | null {
        if (this.embedded()) return null;
        return inputsFromFragment(this.document.location?.hash ?? '');
    }

    private loadKnownMoves(species: string, level: number): void {
        this.movesLoaded = getDefaultMoveset(species, level).then(
            moves => {
                const current = this.inputs().attacker;
                if (current.species !== species || current.level !== level) return;
                const known = moves.filter(isCalculableMove);
                this.knownMoves.set(known);
                if (this.pickKnownMove && known.length > 0) this.update(inputs => ({ ...inputs, move: known[0] }));
                this.pickKnownMove = false;
            },
            () => this.knownMoves.set([]),
        );
    }

    // ─── edits ───

    private update(change: (inputs: CalcInputs) => CalcInputs): void {
        this.inputs.update(change);
        this.copyNote.set('');
    }

    private updateFighter(role: Role, change: Partial<CalcFighter>): void {
        this.update(inputs => ({ ...inputs, [role]: { ...inputs[role], ...change } }));
    }

    protected setSpecies(role: Role, species: string): void {
        if (role === 'attacker') this.pickKnownMove = true;
        this.updateFighter(role, { species, ability: defaultAbility(species) });
    }

    protected setLevel(role: Role, level: number): void { this.updateFighter(role, { level }); }
    protected setAbility(role: Role, ability: string): void { this.updateFighter(role, { ability }); }
    protected setItem(role: Role, item: string): void { this.updateFighter(role, { item }); }
    protected setStage(role: Role, stage: number): void { this.updateFighter(role, { stage }); }
    protected setMove(move: string): void { this.update(inputs => ({ ...inputs, move })); }
    protected setSide(side: CalcSide): void { this.update(inputs => ({ ...inputs, side })); }
    protected setFoe(foe: FoeKind): void { this.update(inputs => ({ ...inputs, foe })); }
    protected setTeamSize(teamSize: number): void { this.update(inputs => ({ ...inputs, teamSize })); }
    protected setWeather(weather: string): void { this.update(inputs => ({ ...inputs, weather: weather as CalcWeather })); }
    protected setFlag(flag: 'critical' | 'burned' | 'screen' | 'wideOpen' | 'grounded' | 'giantToppler', on: boolean): void {
        this.update(inputs => ({ ...inputs, [flag]: on }));
    }

    /** The other side swings: the two Pokémon trade places, stages reset, and the new attacker's first move is picked. */
    protected swap(): void {
        this.pickKnownMove = true;
        this.update(inputs => ({
            ...inputs,
            attacker: { ...inputs.defender, stage: 0 },
            defender: { ...inputs.attacker, stage: 0 },
            side: inputs.side === 'team' ? 'foe' : 'team',
        }));
    }

    protected reset(): void {
        this.pickKnownMove = false;
        this.update(() => defaultInputs());
    }

    protected async copyLink(): Promise<void> {
        const url = new URL(this.shareHref(), this.document.location?.href ?? 'https://pmd-online.com/').href;
        try {
            await this.document.defaultView?.navigator.clipboard.writeText(url);
            this.copyNote.set(this.t('story.wiki.calculator.share.copied'));
        } catch {
            this.copyNote.set(this.t('story.wiki.calculator.share.copy-failed'));
        }
    }

    // ─── words ───

    protected abilities(role: Role): string[] {
        return abilitiesOf(this.inputs()[role].species);
    }

    protected weatherName(weather: Exclude<CalcWeather, ''>): string {
        return this.t(WEATHER_KEYS[weather]);
    }

    protected stageText = (value: number): string => (value > 0 ? `+${value}` : String(value));

    protected correction = (correction: LibGameStepperCorrection): string =>
        this.t(CORRECTION_KEYS[correction.reason], {
            min: correction.min, max: correction.max ?? '', value: correction.value,
        });

    private number(value: number): string {
        return new Intl.NumberFormat(this.lang(), { maximumFractionDigits: 2 }).format(value);
    }

    private types(types: readonly string[]): string {
        return types.map(type => this.t(TYPE_KEYS[type as keyof typeof TYPE_KEYS] ?? TYPE_KEYS['???'])).join(' / ');
    }

    private params(params: Readonly<Record<string, StepParam>>): Record<string, string> {
        const out: Record<string, string> = {};
        for (const [name, value] of Object.entries(params)) {
            out[name] = typeof value === 'number'
                ? this.number(value)
                : typeof value === 'string'
                    ? value
                    : Array.isArray(value)
                        ? value.map(term => this.t(term.term)).join(' / ')
                        : this.t((value as { term: string }).term);
        }
        return out;
    }
}
