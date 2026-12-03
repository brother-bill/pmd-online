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

/** The run's party as the save held it when the run started. */
interface RunParty {
    readonly serial: number;
    readonly leader: string;
    readonly ids: readonly string[];
}

/**
 * Keeps the switched-off partner moves in the save between runs (owner
 * 2026-12-03, 5429; the record and its reset rules are
 * `ally-move-switch-save.ts`).
 *
 * The turn store stays the in-run truth the engine's move gate reads. This
 * service only moves it to and from the save, keyed on the store's own
 * signals so no scene has to call it: every `startDungeon` (a new run, a
 * quicksave resume) bumps `runStarts`, which reads the party and the saved
 * record and seeds the store; every later change to `allyMovesOff` in that
 * run is written back. A seed that changed the record (a new leader, a
 * partner swapped out, a forgotten move) writes the cleaned record at once,
 * so the save never carries switches for a party that no longer exists.
 */
@Injectable({ providedIn: 'root' })
export class AllyMoveSwitchService {
    private readonly store = inject(DungeonTurnStore);
    private readonly save = inject(SaveService);
    private readonly crashReports = inject(CrashReportService);
    private readonly injector = inject(Injector);

    /** The run whose party is known and seeded; null until the seed lands. */
    private party: RunParty | null = null;
    /** The `runStarts` value last seen, so a new run is told from a toggle. */
    private serial: number | null = null;
    /** What the seed itself put in the store: not a change to write back. */
    private seeded: unknown = null;
    private started = false;

    /** Arms the watch on the store (`provideAllyMoveSwitches`, at boot). */
    start(): void {
        if (this.started) return;
        this.started = true;
        effect(
            () => {
                const serial = this.store.runStarts();
                const movesOff = this.store.allyMovesOff();
                untracked(() => this.onStoreChange(serial, movesOff));
            },
            { injector: this.injector },
        );
    }

    /** Resolves once the save read for the run in hand has seeded the store. */
    whenSeeded(): Promise<void> {
        return this.pending;
    }

    private pending: Promise<void> = Promise.resolve();

    private onStoreChange(serial: number, movesOff: Readonly<Record<string, readonly string[]>>): void {
        // The store's initial state is no run at all.
        if (serial === 0) return;
        if (serial !== this.serial) {
            this.serial = serial;
            this.party = null;
            this.pending = this.seed(serial).catch(this.crashReports.reportRejection('ally-move-switch.seed'));
            return;
        }
        if (!this.party || movesOff === this.seeded) return;
        void this.write(this.party, movesOff).catch(this.crashReports.reportRejection('ally-move-switch.write'));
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
        const raw = profile.settings?.[ALLY_MOVES_OFF_SETTING];
        const forRun = movesOffForRun(parseSavedMoveSwitches(raw), members);
        const touched = Object.keys(this.store.allyMovesOff()).length > 0;
        this.store.seedAllyMovesOff(forRun);
        this.seeded = this.store.allyMovesOff();
        const party: RunParty = { serial, leader, ids: members.map(member => member.id) };
        this.party = party;
        // Write when the seed dropped something (or the player switched a
        // move before the read landed); a record already clean is left alone.
        const cleaned = serializeMoveSwitches(movesOffToSave(leader, party.ids, this.store.allyMovesOff()));
        if (touched || cleaned !== (typeof raw === 'string' && raw !== '' ? raw : null)) {
            await this.write(party, this.store.allyMovesOff());
        }
    }

    private async write(party: RunParty, movesOff: Readonly<Record<string, readonly string[]>>): Promise<void> {
        const value = serializeMoveSwitches(movesOffToSave(party.leader, party.ids, movesOff));
        await this.save.mutateProfile(current => {
            const settings = { ...(current.settings ?? {}) };
            if (value === null) {
                if (!(ALLY_MOVES_OFF_SETTING in settings)) return { patch: {}, result: null };
                delete settings[ALLY_MOVES_OFF_SETTING];
            } else {
                if (settings[ALLY_MOVES_OFF_SETTING] === value) return { patch: {}, result: null };
                settings[ALLY_MOVES_OFF_SETTING] = value;
            }
            return { patch: { settings }, result: null };
        });
    }
}

/** Starts `AllyMoveSwitchService` at boot (called in `app.config.ts`). */
export function provideAllyMoveSwitches(): EnvironmentProviders {
    return makeEnvironmentProviders([provideAppInitializer(() => inject(AllyMoveSwitchService).start())]);
}
