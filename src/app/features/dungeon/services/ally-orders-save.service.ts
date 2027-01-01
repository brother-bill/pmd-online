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
import type { PmdProfile, PmdRosterEntry } from '../../../core/services/database/database.service';
import { fusedFormeSpecies, moveInForme, plainMoves } from '../../../shared/lib/pokemon-data';

/** The run's party as the save held it when the run started. */
interface RunParty {
    readonly serial: number;
    readonly leader: string;
    readonly ids: readonly string[];
    /** Each member as the save has it, which names a fused one's moves plainly (doc 113 §2). */
    readonly members: ReadonlyMap<string, PmdRosterEntry>;
}

type MovesOff = Readonly<Record<string, readonly string[]>>;
type Tactics = Readonly<Record<string, AllyTactic>>;

/** A stored setting read as the string it would be written as (absent: null). */
function storedString(settings: PmdProfile['settings'], key: string): string | null {
    const raw = settings?.[key];
    return typeof raw === 'string' && raw !== '' ? raw : null;
}

/** Saved switches as the run's bodies name the moves: a fused partner's by its form's names. */
function onBodies(movesOff: MovesOff, members: RunParty['members']): Record<string, string[]> {
    return Object.fromEntries(Object.entries(movesOff).map(([id, moves]) => {
        const member = members.get(id);
        const forme = member && fusedFormeSpecies(member);
        return [id, moves.map(move => moveInForme(move, forme))];
    }));
}

/** The run's switches as the save names the moves (`onBodies`, undone). */
function inSave(movesOff: MovesOff, members: RunParty['members']): Record<string, string[]> {
    return Object.fromEntries(Object.entries(movesOff).map(([id, moves]) => {
        const member = members.get(id);
        return [id, member ? plainMoves(member.species, moves, member.moves) : [...moves]];
    }));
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
        const party = roster.filter(entry => entry.partySlot >= 0);
        const members: MoveSwitchPartyMember[] = party.map(({ id, partySlot, moves }) => ({ id, partySlot, moves }));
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
        const byId = new Map(party.map(entry => [entry.id, entry]));
        this.store.seedAllyMovesOff(onBodies(movesOffForRun(parseSavedMoveSwitches(rawMoves), members), byId));
        this.store.seedAllyTactics(tacticsForParty(parseSavedTactics(rawTactics), ids));
        this.seededMoves = this.store.allyMovesOff();
        this.seededTactics = this.store.allyTactics();
        const runParty: RunParty = { serial, leader, ids, members: byId };
        this.party = runParty;
        // Write when the seed dropped something (or the player gave an order
        // before the read landed); records already clean are left alone.
        const values = this.recordsFor(runParty, this.store.allyMovesOff(), this.store.allyTactics());
        if (touched || values.moves !== rawMoves || values.tactics !== rawTactics) {
            await this.write(runParty, this.store.allyMovesOff(), this.store.allyTactics());
        }
    }

    private recordsFor(
        party: RunParty,
        movesOff: MovesOff,
        tactics: Tactics,
    ): { moves: string | null; tactics: string | null } {
        return {
            moves: serializeMoveSwitches(movesOffToSave(party.leader, party.ids, inSave(movesOff, party.members))),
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
