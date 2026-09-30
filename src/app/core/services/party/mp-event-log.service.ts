import { DestroyRef, Injectable, Injector, computed, effect, inject, signal, untracked } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';
import { attachMpLogSink } from '../../../shared/lib/multiplayer/mp-debug';
import {
    MpEventLog,
    PeerAliases,
    mplogDetail,
    payloadFacts,
    rttStats,
    scrubMpDetail,
    type MpLogEntry,
    type MpLogRoom,
    type MpRttStats,
} from '../../../shared/lib/multiplayer/mp-event-log';
import { FloorSyncService } from './floor-sync.service';

/** Round trips kept per peer for `summary()` — the party service keeps as many. */
const RTT_SAMPLES_KEPT = 12;

/** What a relay round trip is logged against: the world has one link, not one per peer. */
export const MP_LOG_RELAY = 'relay';

/** One link, as `summary()` reports it. */
export interface MpLogRttSummary extends MpRttStats {
    room: MpLogRoom;
    /** A peer's alias, or `MP_LOG_RELAY`. */
    peer: string;
}

/**
 * What the log knows about the session, anonymised (doc 51 §6 reads it for
 * the issue report). Party size, the floor and the ICE route are not the
 * log's to know; the report takes them from their own services.
 */
export interface MpLogSummary {
    /** Entries held now, and entries the bound has already pushed out. */
    entries: number;
    dropped: number;
    /** Milliseconds since the log began. */
    sessionMs: number;
    /** Messages per room and direction since the log began, evicted ones included. */
    traffic: Record<MpLogRoom, { send: number; recv: number }>;
    rtt: MpLogRttSummary[];
    /** The floor host's alias now, or null off a floor. */
    host: string | null;
    hostChanges: number;
    desyncs: number;
    recoveries: number;
}

/**
 * The multiplayer event log (doc 51 §5, §7): one bounded ring
 * (`BALANCE.mpEventLogCap`) that interleaves the party room, the Zosma world
 * room and floor sync on one clock, so a report about "we partied up in
 * Zosma and then…" can be read in order.
 *
 *  - `PartySessionService` records every party action's send and receive
 *    (its `admittedOnly` Proxy), every world action's, the rooms opening and
 *    closing, peers joining and leaving, and round-trip samples.
 *  - Every `mplog` line lands here as a `sys` entry, whether or not the
 *    console is on (`attachMpLogSink`).
 *  - This service watches `FloorSyncService`'s host, desync and recovering
 *    signals itself, so floor sync is logged without being edited.
 *
 * Nothing here stores a name, a share code, a relay URL, an IP or a payload;
 * `mp-event-log.ts` says how.
 */
@Injectable({ providedIn: 'root' })
export class MpEventLogService {
    private readonly injector = inject(Injector);
    private readonly origin = Date.now();
    private readonly log = new MpEventLog(BALANCE.mpEventLogCap);
    private readonly aliases = new PeerAliases();
    /** Bumped on every push, so `entries` recomputes only when read after one. */
    private readonly revision = signal(0);
    private readonly rttSamples = new Map<string, { room: MpLogRoom; peer: string; samples: number[] }>();
    private readonly traffic: MpLogSummary['traffic'] = {
        party: { send: 0, recv: 0 },
        world: { send: 0, recv: 0 },
    };
    private floorHost: string | null = null;
    private floorDesync: string | null = null;
    private floorRecovering = false;
    private hostChanges = 0;
    private desyncs = 0;
    private recoveries = 0;

    /** Everything held, oldest first — a signal for a view that shows the log. */
    readonly entries = computed(() => {
        this.revision();
        return this.log.toArray();
    });

    constructor() {
        const detach = attachMpLogSink({
            line: (tag, args) => this.system('party', tag, { detail: mplogDetail(args, this.aliases) }),
            peer: id => void this.aliases.alias(id),
        });
        inject(DestroyRef).onDestroy(detach);
        // Resolved lazily: floor sync injects the party session, which
        // injects this log — the same cycle PartySessionService breaks for
        // DungeonRunService.
        effect(() => {
            const floor = untracked(() => this.injector.get(FloorSyncService));
            const host = floor.hostId();
            const desync = floor.desync();
            const recovering = floor.recovering();
            untracked(() => this.noteFloor(host, desync, recovering));
        });
    }

    /** A copy of the log, oldest first — what a report attaches. */
    snapshot(): MpLogEntry[] {
        return this.log.toArray();
    }

    summary(): MpLogSummary {
        const rtt: MpLogRttSummary[] = [];
        for (const { room, peer, samples } of this.rttSamples.values()) {
            const stats = rttStats(samples);
            if (stats) rtt.push({ room, peer, ...stats });
        }
        return {
            entries: this.log.size,
            dropped: this.log.dropped,
            sessionMs: this.now(),
            traffic: {
                party: { ...this.traffic.party },
                world: { ...this.traffic.world },
            },
            rtt,
            host: this.floorHost === null ? null : this.aliases.alias(this.floorHost),
            hostChanges: this.hostChanges,
            desyncs: this.desyncs,
            recoveries: this.recoveries,
        };
    }

    /**
     * The alias `peerId` is logged under — what the issue report names a
     * teammate's link by (doc 51 §6), so its route and its round trip meet.
     */
    alias(peerId: string): string {
        return this.aliases.alias(peerId);
    }

    /** One of our own ids (the party's `selfId`, the world's from `welcome`): it logs as `me`. */
    noteSelf(id: string | null): void {
        if (id) this.aliases.self(id);
    }

    /** We sent `kind` in `room`, to `target` or to everyone. */
    send(room: MpLogRoom, kind: string, payload: unknown, target?: string | string[] | null): void {
        this.traffic[room].send += 1;
        this.push({
            room,
            dir: 'send',
            kind,
            ...payloadFacts(kind, payload),
            ...(typeof target === 'string' ? { peer: this.aliases.alias(target) } : {}),
        });
    }

    /** `peerId` sent us `kind` in `room`. */
    recv(room: MpLogRoom, kind: string, payload: unknown, peerId: string): void {
        this.traffic[room].recv += 1;
        this.push({ room, dir: 'recv', kind, ...payloadFacts(kind, payload), peer: this.aliases.alias(peerId) });
    }

    /**
     * Something happened that is not a message: a room opened, a peer left, a
     * status changed. `detail` is scrubbed like an `mplog` line, so it may
     * name a peer by id.
     */
    system(room: MpLogRoom, kind: string, extra: { peer?: string; detail?: string } = {}): void {
        this.push({
            room,
            dir: 'sys',
            kind,
            ...(extra.peer ? { peer: this.aliases.alias(extra.peer) } : {}),
            ...(extra.detail ? { detail: scrubMpDetail(extra.detail, this.aliases) } : {}),
        });
    }

    /** One measured round trip to `peerId`, or to the Zosma relay (`null`: the world's one link). */
    rtt(room: MpLogRoom, peerId: string | null, ms: number): void {
        const peer = peerId === null ? MP_LOG_RELAY : this.aliases.alias(peerId);
        const key = `${room}:${peer}`;
        const kept = this.rttSamples.get(key) ?? { room, peer, samples: [] };
        kept.samples = [...kept.samples, ms].slice(-RTT_SAMPLES_KEPT);
        this.rttSamples.set(key, kept);
        this.push({ room, dir: 'sys', kind: 'rtt', peer, detail: `${Math.round(ms)}ms` });
    }

    private noteFloor(host: string | null, desync: string | null, recovering: boolean): void {
        if (host !== this.floorHost) {
            if (host !== null && this.floorHost !== null) this.hostChanges += 1;
            this.floorHost = host;
            this.system('party', 'host', host === null ? { detail: 'none' } : { peer: host });
        }
        if (desync !== this.floorDesync) {
            this.floorDesync = desync;
            if (desync !== null) {
                this.desyncs += 1;
                this.system('party', 'desync', { detail: desync });
            }
        }
        if (recovering !== this.floorRecovering) {
            this.floorRecovering = recovering;
            if (recovering) this.recoveries += 1;
            this.system('party', 'recovering', { detail: recovering ? 'start' : 'end' });
        }
    }

    private push(entry: Omit<MpLogEntry, 't'>): void {
        this.log.push({ t: this.now(), ...entry });
        this.revision.update(value => value + 1);
    }

    private now(): number {
        return Date.now() - this.origin;
    }
}
