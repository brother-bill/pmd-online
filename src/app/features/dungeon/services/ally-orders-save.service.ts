import {
    Injectable,
    Injector,
    effect,
    inject,
    makeEnvironmentProviders,
    provideAppInitializer,
    untracked,
    type EnvironmentProviders,
} from '@angular/core';
import { SaveService } from '../../../core/services/save/save.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import {
    ALLY_MOVES_OFF_SETTING,
    movesOffForRun,
    movesOffToSave,
    parseSavedMoveSwitches,
    partyLeaderId,
    serializeMoveSwitches,
    type MoveSwitchPartyMember,
} from '../lib/ally-move-switch-save';
import { ALLY_TACTICS_SETTING, parseSavedTactics, serializeTactics, tacticsForParty } from '../lib/ally-tactics-save';
import type { AllyTactic } from '../lib/turn-system/ally-tactics';
import type { PmdProfile } from '../../../core/services/database/database.service';

/** The run's party as the save held it when the run started. */
interface RunParty {
    readonly serial: number;
    readonly leader: string;
    readonly ids: readonly string[];
}

type MovesOff = Readonly<Record<string, readonly string[]>>;
type Tactics = Readonly<Record<string, AllyTactic>>;

/** A stored setting read as the string it would be written as (absent: null). */
function storedString(settings: PmdProfile['settings'], key: string): string | null {
    const raw = settings?.[key];
    return typeof raw === 'string' && raw !== '' ? raw : null;
}

/**
 * Keeps a partner's standing orders in the save between runs: its tactic
 * (owner 2026-12-04; record and reset rules in `ally-tactics-save.ts`) and
 * its switched-off moves (owner 2026-12-03, 5429; `ally-move-switch-save.ts`).
 *
 * The turn store stays the in-run truth the AI and the engine's move gate
 * read. This service only moves it to and from the save, keyed on the
 * store's own signals so no scene has to call it: every `startDungeon` (a
 * new run, a quicksave resume) bumps `runStarts`, which reads the party and
 * the saved records and seeds the store; every later change to
 * `allyMovesOff` or `allyTactics` in that run is written back. A seed that
 * changed a record (a new leader, a partner swapped out, a forgotten move)
 * writes the cleaned record at once, so the save never carries orders for a
 * party that no longer exists.
 */
@Injectable({ providedIn: 'root' })
export class AllyOrdersSaveService {
    private readonly store = inject(DungeonTurnStore);
    private readonly save = inject(SaveService);
    private readonly crashReports = inject(CrashReportService);
    private readonly injector = inject(Injector);

    /** The run whose party is known and seeded; null until the seed lands. */
    private party: RunParty | null = null;
    /** The `runStarts` value last seen, so a new run is told from a toggle. */
    private serial: number | null = null;
    /** What the seed itself put in the store: not a change to write back. */
    private seededMoves: unknown = null;
    private seededTactics: unknown = null;
    private started = false;

    /** Arms the watch on the store (`provideAllyOrdersSave`, at boot). */
    start(): void {
        if (this.started) return;
        this.started = true;
        effect(
            () => {
                const serial = this.store.runStarts();
                const movesOff = this.store.allyMovesOff();
                const tactics = this.store.allyTactics();
                untracked(() => this.onStoreChange(serial, movesOff, tactics));
            },
            { injector: this.injector },
        );
    }

    /** Resolves once the save read for the run in hand has seeded the store. */
    whenSeeded(): Promise<void> {
        return this.pending;
    }

    private pending: Promise<void> = Promise.resolve();

    private onStoreChange(serial: number, movesOff: MovesOff, tactics: Tactics): void {
        // The store's initial state is no run at all.
        if (serial === 0) return;
        if (serial !== this.serial) {
            this.serial = serial;
            this.party = null;
            this.pending = this.seed(serial).catch(this.crashReports.reportRejection('ally-orders-save.seed'));
            return;
        }
        if (!this.party || (movesOff === this.seededMoves && tactics === this.seededTactics)) return;
        void this.write(this.party, movesOff, tactics).catch(
            this.crashReports.reportRejection('ally-orders-save.write'),
        );
    }

    private async seed(serial: number): Promise<void> {
        const roster = await this.save.getRoster();
        const members: MoveSwitchPartyMember[] = roster
            .filter(entry => entry.partySlot >= 0)
            .map(entry => ({ id: entry.id, partySlot: entry.partySlot, moves: entry.moves }));
        const profile = await this.save.getProfile();
        // Another run began while this one read the save: that one seeds.
        if (serial !== this.serial) return;
        const leader = partyLeaderId(members);
        if (!leader) return;
        const ids = members.map(member => member.id);
        const rawMoves = storedString(profile.settings, ALLY_MOVES_OFF_SETTING);
        const rawTactics = storedString(profile.settings, ALLY_TACTICS_SETTING);
        // Orders the player gave before the read landed are kept over the save's.
        const touched =
            Object.keys(this.store.allyMovesOff()).length > 0 || Object.keys(this.store.allyTactics()).length > 0;
        this.store.seedAllyMovesOff(movesOffForRun(parseSavedMoveSwitches(rawMoves), members));
        this.store.seedAllyTactics(tacticsForParty(parseSavedTactics(rawTactics), ids));
        this.seededMoves = this.store.allyMovesOff();
        this.seededTactics = this.store.allyTactics();
        const party: RunParty = { serial, leader, ids };
        this.party = party;
        // Write when the seed dropped something (or the player gave an order
        // before the read landed); records already clean are left alone.
        const values = this.recordsFor(party, this.store.allyMovesOff(), this.store.allyTactics());
        if (touched || values.moves !== rawMoves || values.tactics !== rawTactics) {
            await this.write(party, this.store.allyMovesOff(), this.store.allyTactics());
        }
    }

    private recordsFor(
        party: RunParty,
        movesOff: MovesOff,
        tactics: Tactics,
    ): { moves: string | null; tactics: string | null } {
        return {
            moves: serializeMoveSwitches(movesOffToSave(party.leader, party.ids, movesOff)),
            tactics: serializeTactics(tacticsForParty(tactics, party.ids)),
        };
    }

    private async write(party: RunParty, movesOff: MovesOff, tactics: Tactics): Promise<void> {
        const values = this.recordsFor(party, movesOff, tactics);
        const wanted: readonly [string, string | null][] = [
            [ALLY_MOVES_OFF_SETTING, values.moves],
            [ALLY_TACTICS_SETTING, values.tactics],
        ];
        await this.save.mutateProfile(current => {
            const settings = { ...(current.settings ?? {}) };
            let changed = false;
            for (const [key, value] of wanted) {
                if (value === null) {
                    if (!(key in settings)) continue;
                    delete settings[key];
                } else {
                    if (settings[key] === value) continue;
                    settings[key] = value;
                }
                changed = true;
            }
            return { patch: changed ? { settings } : {}, result: null };
        });
    }
}

/** Starts `AllyOrdersSaveService` at boot (called in `app.config.ts`). */
export function provideAllyOrdersSave(): EnvironmentProviders {
    return makeEnvironmentProviders([provideAppInitializer(() => inject(AllyOrdersSaveService).start())]);
}
