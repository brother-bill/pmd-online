import { HttpClient } from '@angular/common/http';
import { DestroyRef, Injectable, inject, provideAppInitializer, type EnvironmentProviders, makeEnvironmentProviders } from '@angular/core';
import { REGISTER_CONFIG, SaveResponseSchema, type RosterRow, type SaveRosterRows } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';
import { trackBackgroundChunkLoad } from '../../../../shared/lib/util/background-chunk-loads';
import { isRecord } from '../../../../shared/lib/util/is-record';
import { mintId } from '../../../../shared/lib/util/mint-id';
import { PmdAuthService } from '../../auth/pmd-auth.service';
import { CrashReportService } from '../../crash-report/crash-report.service';
import { DatabaseService, type PmdRosterEntry } from '../../database/database.service';
import { pmdRosterSchema } from '../../database/database.schema';
import { MapPreviewStateService } from '../../dev-state/map-preview-state.service';
import { StoryDevStateService } from '../../dev-state/story-dev-state.service';
import { RosterIdentityService } from '../../save/roster-identity.service';
import { SaveService } from '../../save/save.service';
import { activeSaveSlot } from '../../save-slots/save-slot-pointer';
import { TransferNoticeService } from '../../transfer/transfer-notice.service';
import { AWAY_NOTICES } from '../away-notices';
import { RUN_IN_PLAY } from '../run-in-play';
import { SavePushedEvents } from '../save-pushed';
import { byRosterId, pullRosterRows } from './roster-rows-read';
import type { RosterAdoption, RosterRowsEnd, RosterRowsHost, RosterRowsReplication } from './roster-rows-replication';
import { ROSTER_WIRE, clearRosterRows, readRosterRows, rosterRowsKey, writeRosterRows, type RosterRowsRecord } from './roster-rows-record';
import {
    ROSTER_ROWS_SYNC,
    type PutEnd,
    type RosterAgreement,
    type RosterRead,
    type RosterRowsListener,
    type RosterRowsSync,
    type WireRoster,
} from './roster-rows-sync';

/** The banner lines for Pokémon the server's full roster had no row for. */
export const ROSTER_ROWS_FULL_NOTICES = {
    one: 'transfer.sync.rowsFullOne',
    many: 'transfer.sync.rowsFullMany',
} as const;

/** One run of the push, and the record it runs under. */
interface Run {
    readonly record: RosterRowsRecord;
    /** Null until its chunk and the database are there. */
    replication: RosterRowsReplication | null;
    /** Settles once every Pokémon was weighed against the server (true), or the run ended first. */
    begun: Promise<boolean>;
    /** Paused, replaced, or ended by an answer. */
    over: boolean;
}

/** A start of the push from a save both sides agree on. */
interface Start {
    readonly agreement: RosterAgreement;
    /** The highest row the server had said it holds by then. */
    readonly seq: number;
}

/** The server's whole roster as last read (`RosterRowsService.readRoster`). */
interface RosterCopy {
    readonly account: number;
    readonly generation: number;
    readonly since: number;
    readonly entries: ReadonlyMap<string, WireRoster[number]>;
}

/** How often one read of the whole roster starts over from 0. */
const READ_TRIES = 3;

/**
 * The roster as rows (doc 96 §6.1, §9 steps 6 to 8; #7237): this device's
 * changes pushed, other devices' pulled, and the whole roster read for a
 * restore (`readRoster`).
 *
 * A Pokémon caught, released or leveled goes up as one change to
 * `POST /pmd/roster/changes`, before the save PUT, which then leaves the
 * roster out. `roster-rows-replication.ts` does the pushing,
 * over RxDB's replication plugin, in a chunk fetched when it first runs.
 * This service decides WHEN it runs, on what `SyncService` tells it
 * (`RosterRowsSync`):
 *
 * - **Only on a server that keeps rows**, for the account signed in, once the
 *   save on the device is one both agree on. A guest, an old server and a
 *   device that never got an answer push nothing.
 * - **The PUT says so** (`rosterRows: 'held'`, its roster empty), and the
 *   server then leaves the rows alone. A PUT may leave the roster out only
 *   while the rows ARE up to date, so `beforePut` answers true only right
 *   after everything waiting went up. Any other PUT carries the roster,
 *   unmarked, the server makes the rows from it as for an old client,
 *   and the push starts over from there. A row push that cannot get through
 *   therefore never costs the backup.
 * - **Never a wipe.** Replacing the local save removes every Pokémon before
 *   it inserts the new ones, and a push that ran through it would release the
 *   whole roster on the server. The record is gone before the first remove
 *   (`DatabaseService.onSaveReplaced`), every send asks for it again, and the
 *   next run starts from no checkpoint, where a delete of a Pokémon that run
 *   never saw is nothing (`planChange`).
 * - **A pull comes between pushes** (`RosterRowsReplication.catchUp`): after a
 *   save PUT or a reconcile whose answer names a higher row than this device
 *   has read, and when the page is looked at again. Like a push, never during
 *   floor play or from a hidden page.
 */
@Injectable({ providedIn: 'root' })
export class RosterRowsService implements RosterRowsSync {
    private readonly db = inject(DatabaseService);
    private readonly save = inject(SaveService);
    private readonly auth = inject(PmdAuthService);
    private readonly http = inject(HttpClient);
    private readonly identity = inject(RosterIdentityService);
    private readonly notices = inject(TransferNoticeService);
    private readonly crashReports = inject(CrashReportService);
    private readonly pushed = inject(SavePushedEvents);
    private readonly runInPlay = inject(RUN_IN_PLAY);
    private readonly mapPreview = inject(MapPreviewStateService);
    private readonly storyDev = inject(StoryDevStateService);
    private readonly destroyRef = inject(DestroyRef);

    /** The slot this page plays, for the life of the page (`SyncService`'s reason). */
    private readonly slot = activeSaveSlot();
    private started = false;
    /** What the last save answer said this server keeps, and for whom. */
    private server: { readonly account: number; readonly generation: number; readonly seq: number } | null = null;
    private run: Run | null = null;
    /** The last run's teardown: the next one opens the same bookkeeping. */
    private closing: Promise<unknown> = Promise.resolve();
    /** Set while an unmarked PUT is out: no batch may land between it and the run it starts. */
    private held: { readonly over: Promise<void>; readonly release: () => void; record: RosterRowsRecord | null } | null = null;
    /** An answer this build cannot mend: whole PUTs until the page reloads. */
    private broken = false;
    /** Local ids re-keyed to a register id by this page (`RosterIdentityService.adoptions`). */
    private readonly rekeyed = new Set<string>();
    private readonly listeners = new Set<RosterRowsListener>();
    /** The roster as last read whole, so the next read asks only for what changed since. */
    private copy: RosterCopy | null = null;
    /** This build cannot read this server's rows: whole saves until the page reloads. */
    private unreadable = false;
    /** The generation a "superseded" was last told for: the same one twice is not news. */
    private supersededAt: string | null = null;
    /** When a page looked at again last asked for other devices' changes. */
    private askedAt = 0;

    start(): void {
        if (this.started) return;
        this.started = true;
        const adoptions = this.identity.adoptions.subscribe(id => this.rekeyed.add(id));
        const replaced = this.db.onSaveReplaced(() => this.forget());
        // Another tab replaced the save both play, or started the push over.
        const onStorage = (event: StorageEvent) => {
            if (event.key === rosterRowsKey() && this.run && readRosterRows()?.epoch !== this.run.record.epoch) this.pause();
        };
        window.addEventListener('storage', onStorage);
        const onVisibility = () => this.lookedAt();
        document.addEventListener('visibilitychange', onVisibility);
        this.destroyRef.onDestroy(() => {
            adoptions.unsubscribe();
            replaced();
            window.removeEventListener('storage', onStorage);
            document.removeEventListener('visibilitychange', onVisibility);
            this.pause();
        });
    }

    // ─── RosterRowsSync ───

    listen(listener: RosterRowsListener): () => void {
        this.listeners.add(listener);
        return () => { this.listeners.delete(listener); };
    }

    reads(): boolean {
        return this.started && !this.unreadable;
    }

    /**
     * The whole roster, all pages or nothing: a restore never starts on half
     * of one. The first read of a page is whole; a later one of the same
     * account and generation asks for the rows after it (every reconcile
     * reads the save, at most once a minute), and starts over from 0 when the
     * server says those are not all there is (410).
     */
    async readRoster(account: number, { generation, seq }: SaveRosterRows): Promise<RosterRead> {
        const { copy } = this;
        // A sequence that went back is a server put back to an older state.
        let from = copy?.account === account && copy.generation === generation && copy.since <= seq ? copy : null;
        for (let tries = 0; tries < READ_TRIES; tries++) {
            if (from?.since === seq) return { kind: 'read', roster: rosterOf(from), since: seq };
            const read = await pullRosterRows(
                { http: this.http, session: this.auth, account, slot: this.slot, generation },
                from?.since ?? 0,
            );
            if (read.kind === 'too-old') {
                from = null;
                continue;
            }
            if (read.kind !== 'read') {
                if (read.kind === 'unreadable') {
                    this.unreadable = true;
                    this.crashReports.reportRejection('sync/roster-rows-read')(new Error('roster rows could not be read'));
                }
                return { kind: read.kind };
            }
            const entries = new Map(from?.entries);
            for (const { id, entry } of read.rows.values()) {
                if (entry) entries.set(id, entry);
                else entries.delete(id);
            }
            const whole: RosterCopy = { account, generation, since: read.since, entries };
            this.copy = whole;
            return { kind: 'read', roster: rosterOf(whole), since: read.since };
        }
        return { kind: 'unanswered' };
    }

    serverSaid(account: number, body: unknown): void {
        // An answer whose body did not read says nothing either way.
        if (!this.started || !isRecord(body)) return;
        const parsed = SaveResponseSchema.pick({ rosterRows: true }).safeParse(body);
        const rows = parsed.success ? parsed.data.rosterRows : undefined;
        this.server = rows ? { account, ...rows } : null;
        // No rows any more, or another generation's: what was recorded about
        // them is not true of the next ones.
        const record = readRosterRows();
        if (record && !this.fits(record)) this.forget();
    }

    agreed(agreement: RosterAgreement): void {
        if (!this.mayRun(agreement.account) || !this.server) return;
        const record = readRosterRows();
        if (!agreement.stored && record?.started && this.fits(record)) {
            this.resume(record);
            return;
        }
        const next: RosterRowsRecord = {
            account: agreement.account,
            generation: this.server.generation,
            schema: pmdRosterSchema.version,
            wire: ROSTER_WIRE,
            epoch: mintId('rows'),
            started: false,
            unbacked: [],
            foreign: [],
        };
        this.pause();
        if (writeRosterRows(next)) this.open(next, { agreement, seq: this.server.seq });
    }

    beforePut(account: number, whole: boolean): Promise<boolean> | null {
        if (!this.mayRun(account)) return null;
        return this.upToDate(whole).then(up => {
            if (!up) this.hold();
            return up;
        });
    }

    whole(): boolean {
        return this.run?.replication?.whole() ?? true;
    }

    unbacked(): ReadonlySet<string> {
        return new Set(readRosterRows()?.unbacked);
    }

    foreign(): ReadonlySet<string> | null {
        const record = readRosterRows();
        return record?.started && record.account === this.auth.user()?.id ? new Set(record.foreign) : null;
    }

    afterPut(end: PutEnd): void {
        this.release(end);
        // Its answer named the highest row there is.
        this.run?.replication?.catchUp();
    }

    /** The unmarked PUT that held every batch back is over (`hold`). */
    private release(end: PutEnd): void {
        const held = this.held;
        if (!held) return;
        this.held = null;
        // `agreed` already started the next run when the PUT was stored.
        if (held.record && readRosterRows()?.epoch === held.record.epoch) {
            // It may have been stored with its answer lost, and then the rows
            // are not what this run believes. The next save answer settles it.
            if (end === 'unknown') this.forget();
            else writeRosterRows(held.record);
        }
        held.release();
    }

    pause(): void {
        const run = this.run;
        if (!run) return;
        this.run = null;
        this.endRun(run);
    }

    // ─── a run ───

    /** The save on the device is being replaced, or the server's rows were: the next run starts from nothing. */
    private forget(): void {
        clearRosterRows();
        this.pause();
    }

    private endRun(run: Run): void {
        run.over = true;
        const { replication } = run;
        if (replication) this.closing = Promise.all([this.closing, replication.close()]);
    }

    private mayRun(account: number): boolean {
        return this.started && !this.broken && this.server?.account === account && canHash();
    }

    /** Is `record` about the rows this server keeps now, for the save schema and the contract this build runs? */
    private fits(record: RosterRowsRecord): boolean {
        const { server } = this;
        return (
            server !== null &&
            record.account === server.account &&
            record.generation === server.generation &&
            record.schema === pmdRosterSchema.version &&
            record.wire === ROSTER_WIRE
        );
    }

    private resume(record: RosterRowsRecord): void {
        const { run } = this;
        if (run?.record.epoch === record.epoch && !run.over && !run.replication?.over) {
            run.replication?.catchUp();
            return;
        }
        this.pause();
        this.open(record, null);
    }

    /** The page is looked at again: another device may have been played meanwhile. */
    private lookedAt(): void {
        if (document.visibilityState !== 'visible' || !this.run?.replication) return;
        const now = Date.now();
        if (now - this.askedAt < BALANCE.rosterRows.gapMs) return;
        this.askedAt = now;
        this.run.replication.catchUp(true);
    }

    private open(record: RosterRowsRecord, start: Start | null): void {
        const run: Run = { record, replication: null, begun: Promise.resolve(false), over: false };
        this.run = run;
        run.begun = this.begin(run, start).catch((error: unknown) => {
            // The chunk did not load, say: PUTs stay whole, and the next one tries again.
            this.crashReports.reportRejection('sync/roster-rows')(error);
            this.endRun(run);
            return false;
        });
    }

    private async begin(run: Run, start: Start | null): Promise<boolean> {
        const { record } = run;
        const [{ RosterRowsReplication }, { agreedHashes }] = await trackBackgroundChunkLoad(
            Promise.all([import('./roster-rows-replication'), import('./roster-row-changes')]),
        );
        const agreed = start ? await agreedHashes(start.agreement.server, start.agreement.device) : new Map<string, string>();
        const { pmdRoster } = await this.db.collections();
        await this.closing;
        if (!this.isCurrent(run)) return false;
        const replication = new RosterRowsReplication({
            collection: pmdRoster,
            http: this.http,
            session: this.auth,
            account: record.account,
            slot: this.slot,
            generation: record.generation,
            fresh: start !== null,
            since: start ? readUpTo(start, agreed.size) : 0,
            agreed,
            unbacked: new Set(record.unbacked),
            foreign: new Set(record.foreign),
            rekeyed: this.rekeyed,
            host: this.hostFor(run),
        });
        run.replication = replication;
        const begun = await replication.begin();
        if (!begun || !this.isCurrent(run)) return false;
        this.amend(run, { started: true });
        if (this.foreign()?.size) this.tellForeignChanged();
        return true;
    }

    /** Is `run` still the push of the save on this device, in this tab and by the record every tab shares? */
    private isCurrent(run: Run): boolean {
        return (
            this.run === run &&
            !run.over &&
            this.auth.isSignedIn() &&
            this.auth.user()?.id === run.record.account &&
            readRosterRows()?.epoch === run.record.epoch
        );
    }

    private amend(run: Run, change: Partial<Pick<RosterRowsRecord, 'started' | 'unbacked' | 'foreign'>>): void {
        const { held } = this;
        // While a PUT is out the record says not started (`hold`); what it
        // comes back to is kept beside it.
        if (held?.record?.epoch === run.record.epoch) {
            held.record = { ...held.record, ...change };
            return;
        }
        const record = readRosterRows();
        if (record?.epoch === run.record.epoch) writeRosterRows({ ...record, ...change });
    }

    private unbackedChanged(run: Run, unbacked: ReadonlySet<string>, foreign: ReadonlySet<string>): void {
        // Null while a start weighs the roster: `begin` says it once, at the end.
        const before = this.foreign();
        this.amend(run, { unbacked: [...unbacked], foreign: [...foreign] });
        if (before && !(before.size === foreign.size && [...foreign].every(id => before.has(id)))) this.tellForeignChanged();
    }

    private tellForeignChanged(): void {
        for (const listener of this.listeners) listener.foreignChanged();
    }

    private hostFor(run: Run): RosterRowsHost {
        return {
            current: () => this.isCurrent(run),
            busy: () => this.busy(),
            clear: () => this.clear(),
            unbackedChanged: (ids, foreign) => this.unbackedChanged(run, ids, foreign),
            full: count => this.tellFull(count),
            corrected: entries => {
                for (const listener of this.listeners) listener.corrected(entries);
            },
            sealedPushed: () => this.pushed.emitMirror(),
            drop: rows => this.drop(run, rows),
            adopted: pairs => this.adopted(run, pairs),
            pulled: () => void this.endFalseFusions(run),
            behind: since => this.server !== null && this.fits(run.record) && this.server.seq > since,
            pulling: () => this.pulling(),
            holdSave: written => this.holdSave(run, written),
            ended: (why, error) => this.ended(run, why, error),
        };
    }

    /**
     * Never during floor play (owner, 2026-12-09, `RUN_IN_PLAY`), whose exit
     * PUT sends what waited. A hidden page waits too: going hidden already
     * sent its save, and a second tab may be the one playing.
     */
    private busy(): boolean {
        return this.runInPlay.inPlay() || this.previewing() || document.visibilityState === 'hidden';
    }

    /** The save on disk is a dev tool's throwaway: nothing of it is ever sent. */
    private previewing(): boolean {
        return this.mapPreview.active() || this.storyDev.active();
    }

    private async clear(): Promise<void> {
        while (this.held) await this.held.over;
        if (this.previewing()) {
            await new Promise<void>(resolve => {
                if (this.mapPreview.active()) this.mapPreview.whenInactive(resolve);
                else this.storyDev.whenInactive(resolve);
            });
            await this.clear();
        }
    }

    // ─── the PUT ───

    /** Send everything waiting, within `putWaitMs`: are the server's rows this device's roster now? */
    private async upToDate(whole: boolean): Promise<boolean> {
        const record = readRosterRows();
        if (whole || !record || !this.fits(record)) return false;
        // Another tab's run, or one this page has not picked up again.
        if (record.started) this.resume(record);
        const { run } = this;
        if (!run) return false;
        // A page going to the background may not live to send twice: the PUT
        // carries whatever is waiting.
        if (document.visibilityState === 'hidden') return !!run.replication?.idle() && (readRosterRows()?.started ?? false);
        const deadline = Date.now() + BALANCE.rosterRows.putWaitMs;
        if (!(await within(run.begun, deadline - Date.now()))) return false;
        return (await run.replication?.flush(Math.max(0, deadline - Date.now()))) === true && this.isCurrent(run);
    }

    /**
     * An unmarked PUT is going out. Nothing is sent until it is over, and a
     * page that dies meanwhile does not resume: the server may have made its
     * rows from that PUT.
     */
    private hold(): void {
        if (this.held) return;
        let release!: () => void;
        const over = new Promise<void>(resolve => (release = resolve));
        const record = readRosterRows();
        this.held = { over, release, record };
        if (record) writeRosterRows({ ...record, started: false });
    }

    // ─── what an answer does here ───

    private ended(run: Run, why: RosterRowsEnd, error?: unknown): void {
        if (this.run !== run) return;
        if (why === 'signed-out') {
            // The next save request finds the same session and says so.
            this.pause();
            return;
        }
        this.forget();
        if (why === 'superseded') this.tellSuperseded(run);
        if (why === 'unsupported') this.server = null;
        if (why === 'broken') {
            this.broken = true;
            this.crashReports.reportRejection('sync/roster-rows')(error);
        }
    }

    /**
     * The slot was replaced: its new save, roster and all, is read and adopted
     * now rather than at the next PUT's refusal. Told once a generation, so a
     * server whose two routes disagree is not asked in a circle.
     */
    private tellSuperseded({ record }: Run): void {
        const told = `${record.account}:${record.generation}`;
        if (this.supersededAt === told) return;
        this.supersededAt = told;
        for (const listener of this.listeners) listener.superseded();
    }

    private async pulling(): ReturnType<RosterRowsListener['pulling']> {
        const done = await Promise.all([...this.listeners].map(listener => listener.pulling()));
        return merge => { for (const written of done) written(merge); };
    }

    /** `RosterRowsHost.holdSave`: `written` as one of the save's own operations, which a replacement waits for. */
    private holdSave(run: Run, written: Promise<unknown>): Promise<boolean> {
        return new Promise(resolve => {
            const over = () => resolve(false);
            void this.db
                .withSaveMutation(this.db.saveGeneration, () => this.isCurrent(run), async () => {
                    resolve(true);
                    await written;
                })
                .then(over, over);
        });
    }

    private tellFull(count: number): void {
        const cap = REGISTER_CONFIG.rosterCap.toLocaleString();
        this.notices.show(count === 1 ? ROSTER_ROWS_FULL_NOTICES.one : ROSTER_ROWS_FULL_NOTICES.many, { count, cap });
    }

    /**
     * The Pokémon left the slot elsewhere. Said only for one that went to
     * another game, in the words a PUT that finds it says it. One the save
     * will not part with (the hero, the partner) stays, with no row: those are
     * the ids answered.
     */
    private async drop(run: Run, rows: readonly RosterRow[]): Promise<readonly string[]> {
        if (!this.isCurrent(run)) return [];
        const dropped = await this.save.dropAwayElsewhere(rows.map(row => row.id));
        const left = new Set(dropped.map(entry => entry.id));
        for (const game of ['brobot', 'minecraft'] as const) {
            const gone = dropped.filter(entry => rows.some(row => row.id === entry.id && row.deletedReason === game));
            if (gone.length === 1) this.notices.show(AWAY_NOTICES[game].one, { species: gone[0]!.species });
            else if (gone.length > 1) this.notices.show(AWAY_NOTICES[game].many, { count: gone.length });
        }
        return rows.filter(row => !left.has(row.id)).map(row => row.id);
    }

    /** Server rows were written into the roster: the party's slots put right, and bodies on screen told. */
    private async adopted(run: Run, pairs: readonly RosterAdoption[]): Promise<void> {
        if (!this.isCurrent(run)) return;
        try {
            await this.save.settlePartySlots(pairs.map(pair => pair.after.id));
            for (const { before, after } of pairs) {
                if (before && LOOKS.some(look => look(before) !== look(after))) this.identity.publish({ before, after });
            }
        } catch (error) {
            this.crashReports.reportRejection('sync/roster-rows-adopted')(error);
        }
    }

    /** What another device changed is in, all of it: a fusion it ended ends here too (doc 113 §4). */
    private async endFalseFusions(run: Run): Promise<void> {
        if (!this.isCurrent(run)) return;
        await this.save.endFalseFusions().catch(this.crashReports.reportRejection('sync/end-false-fusions'));
    }
}

/** What a Pokémon's body is drawn from (`RosterIdentityService`). */
const LOOKS: readonly ((entry: PmdRosterEntry) => unknown)[] = [
    entry => entry.species, entry => entry.forme, entry => entry.look, entry => entry.shiny, entry => entry.fusedWith?.id,
];

/**
 * How far into the server's rows a new start already is. Only a roster that is
 * the server's to the last Pokémon counts as read (`alike` entries are the
 * same on both sides); from any other the pull reads the whole roster.
 */
function readUpTo({ agreement, seq }: Start, alike: number): number {
    if (alike !== agreement.server.length || alike !== agreement.device.length) return 0;
    return agreement.stored ? seq : (agreement.since ?? 0);
}

function rosterOf({ entries }: RosterCopy): WireRoster {
    return [...entries.values()].sort(byRosterId);
}

/** Hashing needs WebCrypto, which a page outside a secure context does not have. */
function canHash(): boolean {
    return typeof globalThis.crypto?.subtle?.digest === 'function';
}

/** `work`'s answer, or false once `ms` have passed without one. */
async function within(work: Promise<boolean>, ms: number): Promise<boolean> {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<false>(resolve => (timeout = setTimeout(() => resolve(false), ms)));
    return Promise.race([work, late]).finally(() => clearTimeout(timeout));
}

/** The roster's rows, on the sync service's seam and started at boot. Called in `app.config.ts`. */
export function provideRosterRows(): EnvironmentProviders {
    return makeEnvironmentProviders([
        { provide: ROSTER_ROWS_SYNC, useExisting: RosterRowsService },
        provideAppInitializer(() => inject(RosterRowsService).start()),
    ]);
}
