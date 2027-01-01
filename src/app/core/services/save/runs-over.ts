import { hashString } from '@singularity/pmd-contracts';
import type { PmdProfile, PmdRunState } from '../database/database.service';
import { bagWayHome, parkedRunItemsFlag, suspendedRunKey, type RunByName } from './suspended-runs';

/**
 * Which runs a save has ended, by name (doc 09 §2, "How a save records the
 * runs it ended"). One text in the profile's synced settings, so it is in the
 * save that has the bag at home: an older build carries it along unread, and
 * an older save brought back brings its own.
 *
 * A run's name is its activity, its seed and its coat salt, which is rolled
 * when the run starts and kept by every resume. So it is the same at every
 * floor and on every device, where `suspendedRunKey` names one moment.
 *
 * Every rule here leaves a run with no name alone, as if this text were not
 * there: a second copy of a bag is better than a lost one. These have none:
 * - a row with no salt (parked before salts, or on floors that replay as they
 *   were): its seed can be played twice;
 * - a party's run gone into after it had set out (`withRunsNameless`). The
 *   party's salt is the same for every visit, and each visit has a bag of its
 *   own;
 * - a run parked in a cloud save that does not vouch for it: an older build
 *   wrote that row, and cannot say which visit it is.
 *
 * The text: the names of the runs that are over, oldest first and with
 * nothing between them, among them the marks of the nameless ones. In a copy
 * that leaves this device, then a full stop and a mark for each parked row it
 * vouches for (`withRunsVouchedFor`).
 */
export const RUNS_OVER_SETTING = 'runsOver';

/** The newest this many names, as `RUNS_SEEN_KEPT`. */
export const RUNS_OVER_KEPT = 64;

/** How many parked rows a copy vouches for, the newest. */
export const RUNS_VOUCHED_KEPT = 16;

/** A 32-bit hash in base 36. */
const NAME_CHARS = 7;
const VOUCHED = '.';

/** The longest the text gets. */
export const RUNS_OVER_MAX_LENGTH = NAME_CHARS * (RUNS_OVER_KEPT + RUNS_VOUCHED_KEPT) + VOUCHED.length;

type Run = Pick<PmdRunState, 'dungeonId'> & Partial<Pick<PmdRunState, 'runSeed' | 'coatSalt'>>;
type Settings = PmdProfile['settings'];

const hashed = (text: string) => hashString(text).toString(36).padStart(NAME_CHARS, '0');

function named(run: Run, prefix = ''): string | null {
    const { dungeonId, runSeed, coatSalt } = run;
    return runSeed === undefined || coatSalt === undefined ? null : hashed(`${prefix}${dungeonId}:${runSeed}:${coatSalt}`);
}

/** The mark of a run with no name. Never the name itself, so it never says that one is over. */
const namelessMark = (run: Run) => named(run, 'nameless:');

/** The mark of one parked row. By its moment: an older build that plays on writes another, which nobody vouches for. */
const vouchedMark = (row: Pick<PmdRunState, 'dungeonId' | 'updatedAt'>) => hashed(suspendedRunKey(row));

function partsOf(settings: Settings): { names: string[]; vouched: string[] } {
    const value = settings?.[RUNS_OVER_SETTING];
    const [names, vouched] = (typeof value === 'string' ? value : '').split(VOUCHED).map(part => part.match(/[0-9a-z]{7}/g) ?? []);
    return { names, vouched: vouched ?? [] };
}

function withText(settings: Settings, text: string): NonNullable<Settings> {
    const { [RUNS_OVER_SETTING]: _former, ...rest } = settings ?? {};
    return text === '' ? rest : { ...rest, [RUNS_OVER_SETTING]: text };
}

/** The newest of `names`, and the mark of every nameless run still `parked`, however old. */
function newest(names: readonly string[], parked: readonly Run[]): string {
    const held = new Set(parked.map(namelessMark));
    let over = names.length - RUNS_OVER_KEPT;
    return names.filter(name => over <= 0 || held.has(name) || over-- <= 0).join('');
}

/** Every name these settings list. */
export function runsOverNames(settings: Settings): ReadonlySet<string> {
    return new Set(partsOf(settings).names);
}

/** Has this run no name on the device with these settings, whatever its row says? */
export function isNameless(settings: Settings, run: Run): boolean {
    const mark = namelessMark(run);
    return mark === null || partsOf(settings).names.includes(mark);
}

/** The run's name on the device with these settings, or null. */
export function runNameIn(settings: Settings, run: Run): string | null {
    return isNameless(settings, run) ? null : named(run);
}

/** The settings once all of this run's bag is home. A nameless run leaves no name, and its mark goes. */
export function withRunOver(settings: Settings, run: Run, parked: readonly Run[] = []): Settings {
    const name = named(run);
    if (name === null) return settings;
    const { names } = partsOf(settings);
    if (isNameless(settings, run)) return withText(settings, newest(names.filter(other => other !== namelessMark(run)), parked));
    return withText(settings, newest([...names.filter(other => other !== name), name], parked));
}

/** The settings once these runs have no name on this device. */
export function withRunsNameless(settings: Settings, runs: readonly Run[], parked: readonly Run[] = []): Settings {
    const marks = new Set(runs.filter(run => !isNameless(settings, run)).map(run => namelessMark(run)!));
    return marks.size === 0 ? settings : withText(settings, newest([...partsOf(settings).names, ...marks], [...parked, ...runs]));
}

/** The settings of a copy that carries `rows`, newest first, vouching for the ones that have a name here. */
export function withRunsVouchedFor(settings: Settings, rows: readonly PmdRunState[]): Settings {
    const marks = rows.filter(row => runNameIn(settings, row) !== null).slice(0, RUNS_VOUCHED_KEPT).map(vouchedMark);
    const names = partsOf(settings).names.join('');
    if (names === '' && marks.length === 0 && settings?.[RUNS_OVER_SETTING] === undefined) return settings;
    return withText(settings, marks.length > 0 ? `${names}${VOUCHED}${marks.join('')}` : names);
}

/** Does a copy with these settings vouch for this parked row? */
export function vouchesFor(settings: Settings, row: Pick<PmdRunState, 'dungeonId' | 'updatedAt'>): boolean {
    return partsOf(settings).vouched.includes(vouchedMark(row));
}

/**
 * What a cloud save says, by name, of the runs the device knows.
 *
 * `rows` are the runs parked in it (null: it says nothing about runs, and then
 * neither does this). One whose bag is all home there is only a row left to
 * delete, so that run is over.
 */
export class RunsThere {
    private readonly parked = new Map<string, PmdRunState>();
    private readonly ended = new Set<string>();

    constructor(
        rows: readonly PmdRunState[] | null,
        private readonly there: Pick<PmdProfile, 'settings' | 'storyFlags'>,
    ) {
        if (rows === null) return;
        for (const name of partsOf(there.settings).names) this.ended.add(name);
        for (const row of rows) {
            const name = this.nameOf(row);
            if (name === null) continue;
            if (there.storyFlags[parkedRunItemsFlag(row)]) this.ended.add(name);
            else this.parked.set(name, row);
        }
    }

    /** The name of a row of that save, or null. */
    nameOf(row: PmdRunState): string | null {
        return vouchesFor(this.there.settings, row) ? runNameIn(this.there.settings, row) : null;
    }

    /** Is the run over there? One that is parked there too counts as a run, whatever the list says. */
    isOver(name: string | null): boolean {
        return name !== null && this.ended.has(name) && !this.parked.has(name);
    }

    /** Does its list name the run, parked there or not? */
    saysOver(name: string): boolean {
        return this.ended.has(name);
    }

    /** The run as it is parked there, or null. */
    parkedAs(name: string | null): PmdRunState | null {
        return name === null ? null : (this.parked.get(name) ?? null);
    }

    /** Is the run `row` of this device there at a later moment, or on its way home? */
    isLater(name: string | null, row: Pick<PmdRunState, 'updatedAt'>): boolean {
        const other = this.parkedAs(name);
        return other !== null && (other.updatedAt > row.updatedAt || bagWayHome(this.there.storyFlags, other) !== null);
    }
}

/**
 * What a cloud save does, by name, to the runs of the device with the settings
 * `here`. `told` are the runs an upload from this device said it ended
 * (`ended-here.ts`). Those stay: the cloud's word can be this device's own,
 * and then it does not count what never left.
 */
export function runsByName(there: RunsThere, here: Settings, told: ReadonlySet<string>): RunByName {
    return {
        over: row => {
            const name = runNameIn(here, row);
            return there.isOver(name) && !told.has(name ?? '');
        },
        later: row => there.isLater(runNameIn(here, row), row),
    };
}

/**
 * Is `run`, parked in the cloud save, one this save has ended? Then it is not
 * written back before the question (`cloudRunsToAdopt`). In doubt it is: a
 * cloud save that lists the run as over and has it parked kept it for a reason.
 */
export function endedInThisSave(run: PmdRunState, there: RunsThere, here: Settings, parkedHere: readonly Run[]): boolean {
    const name = there.nameOf(run);
    if (name === null || there.saysOver(name) || parkedHere.some(row => runNameIn(here, row) === name)) return false;
    return runsOverNames(here).has(name);
}
