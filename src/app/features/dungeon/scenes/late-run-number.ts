import { PIT_ORDER_FIXED, type PitRunOrder, type RunNumber } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { LATE_NUMBER_FLOOR_MAX, numberAskDay, type LateNumber } from '../../../shared/lib/registry/late-number';
import type { NoRunNumber } from '../../../shared/lib/registry/run-number';
import type { LateNumberMessage, LateNumberStep } from '../../multiplayer/lib/protocol';
import type { DungeonRunService } from '../services/dungeon-run.service';

/** What the ask needs of the scene. Read live, never kept. */
export interface LateRunNumberHost {
    readonly run: Pick<
        DungeonRunService,
        'runInstanceId' | 'contentsSalt' | 'numberKey' | 'lateNumber' | 'setLateNumber' | 'numberAskDay' | 'setNumberAskDay' | 'pitOrder'
    >;
    /** The run is on. */
    running(): boolean;
    /** The server's clock, and its game day. */
    now(): Date;
    gameDay(): string;
    signedIn(): boolean;
    /** The one who asks: a player alone, or the floor host. */
    asks(): boolean;
    /** A floor nobody leaves by a vote (a boss arena), so nothing can be agreed on before it is left. */
    leavesAlone(): boolean;
    /** This player is leaving the floor, or the party is being asked to. */
    leaving(): boolean;
    /** The teammates in this dungeon, on whichever floor. */
    members(): readonly string[];
    /** Every member's game can take a number on the way (`supportsLateNumber`). */
    partyKnows(): boolean;
    request(fromFloor: number): Promise<RunNumber | NoRunNumber>;
    send(message: LateNumberMessage, toPeerId: string): void;
    /** The run has its number: keep it on the parked row. */
    keep(number: LateNumber): void;
    report(error: unknown): void;
}

/**
 * A run that started without its server number because no answer came asks
 * again on its way (doc 28 §3.1.4): once a floor, when a new one is reached,
 * in the background. Nothing ever waits for it. The number is for the floors
 * after the one it was asked on, so the floor underfoot keeps its coats, and
 * an answer that comes once the floor is being left is dropped.
 *
 * In a party the floor host asks, and everybody rolls from the number from the
 * same floor on, or nobody does:
 *
 * - the host `offer`s it, and a member who is not past its first floor says
 *   `ready`. Until every member in the dungeon has, nobody uses it;
 * - the host then says `go`, and only while no way off its floor is open. A
 *   member leaves by the stairs vote, which needs the host's own word, sent
 *   after the `go` on the same link, or `BALANCE.stairsVoteMs` to run out: the
 *   `go` is there first;
 * - whoever takes the number tells the others too, so a host that goes offline
 *   halfway leaves nobody behind;
 * - whoever comes in later is told by the run start, and by the host until it
 *   says it is `armed`.
 *
 * One member on a build that does not know this, and nothing is asked for.
 */
export class LateRunNumber {
    /** The deepest floor built, or being built. */
    private reached = 0;
    /** That floor is still on its way. */
    private left = false;
    /** A floor newly reached, not asked on yet. */
    private due = false;
    /** Counts the floors left, so an answer knows its own is still underfoot. */
    private round = 0;
    private asking = false;
    /** The host's number, before everybody can take it. */
    private offer: LateNumber | null = null;
    private readonly ready = new Set<string>();
    private readonly armed = new Set<string>();
    private armedFor: string | null = null;
    private timer: ReturnType<typeof setInterval> | undefined;

    constructor(private readonly host: LateRunNumberHost) {}

    /** The run is entered on `floor`: set out, resumed or joined. Nothing is asked before the next one. */
    entered(floor: number): void {
        this.leave(floor);
        this.watch();
    }

    /** The team has come down to `floor`. Nothing for a detour or its way back, which leave the floor's number as it was. */
    cameDownTo(floor: number): void {
        if (!this.left) return;
        this.reached = floor;
        this.due = true;
        this.watch();
    }

    /** The floor is being left for `next`: an answer or a promise that is not in by now is dropped. */
    leave(next: number): void {
        this.round++;
        this.left = true;
        this.reached = next;
        this.due = false;
        this.asking = false;
        this.offer = null;
        this.ready.clear();
        clearInterval(this.timer);
        this.timer = undefined;
    }

    /** A teammate's step. */
    hear(message: LateNumberMessage, from: string): void {
        const { host } = this;
        if (!host.running() || message.runId !== host.run.runInstanceId()) return;
        const own = host.run.lateNumber();
        switch (message.step) {
            case 'offer':
                if (own) this.tell('go', own, from);
                // Two who both take themselves for the host: neither says yes to the other
                else if (this.takes(message) && !(host.asks() && (this.asking || this.offer))) this.tell('ready', message, from);
                return;
            case 'ready':
                if (this.offer?.numberKey !== message.numberKey) return;
                this.ready.add(from);
                this.tick();
                return;
            case 'go':
                if (!own && host.run.numberKey(this.reached) === null) this.take(message);
                this.tell('armed', message, from);
                return;
            case 'armed':
                if (own?.numberKey === message.numberKey) this.armedIn(own).add(from);
        }
    }

    private watch(): void {
        this.left = false;
        if (!this.concerned()) return;
        this.timer = setInterval(() => this.tick(), BALANCE.lateRunNumberTickMs);
        this.tick();
    }

    /** Can this run still come to a number, or have one others must hear of? */
    private concerned(): boolean {
        return this.host.running() && (this.host.run.lateNumber() !== null || this.host.run.numberAskDay() !== null);
    }

    private tick(): void {
        const { host } = this;
        if (!this.concerned()) return;
        if (!host.asks()) {
            this.offer = null;
            return;
        }
        const own = host.run.lateNumber();
        if (own) {
            const armed = this.armedIn(own);
            for (const member of host.members()) if (!armed.has(member)) this.tell('go', own, member);
        } else if (this.offer) this.settle(this.offer);
        else if (this.due && this.mayAsk()) {
            this.due = false;
            void this.ask().catch(error => host.report(error));
        }
    }

    private mayAsk(): boolean {
        const { host } = this;
        const day = host.run.numberAskDay();
        return day !== null && host.gameDay() >= day
            && host.signedIn()
            && host.run.contentsSalt() !== null
            && !host.leavesAlone()
            && !host.leaving()
            && host.partyKnows()
            && this.reached < LATE_NUMBER_FLOOR_MAX
            && pitDayStands(host.run.pitOrder(), host.gameDay());
    }

    private async ask(): Promise<void> {
        const { host, round } = this;
        const runId = host.run.runInstanceId();
        const fromFloor = this.reached + 1;
        this.asking = true;
        let answer: RunNumber | NoRunNumber;
        try {
            answer = await host.request(fromFloor);
        } finally {
            if (this.round === round) this.asking = false;
        }
        if (!host.running() || host.run.runInstanceId() !== runId) return;
        if (typeof answer === 'string') {
            host.run.setNumberAskDay(numberAskDay(answer, host.now()) ?? null);
            return;
        }
        // The floor was left meanwhile, or a teammate had one
        if (this.round !== round || host.run.lateNumber()) return;
        this.offer = { numberKey: answer.numberKey, coatSalt: answer.coatNumber, fromFloor };
        this.tick();
    }

    /** Everybody can take it: everybody does. Otherwise ask whoever has not said so, again. */
    private settle(offer: LateNumber): void {
        const { host } = this;
        if (host.leaving() || !host.partyKnows()) return;
        const waiting = host.members().filter(member => !this.ready.has(member));
        if (waiting.length === 0) this.take(offer);
        else for (const member of waiting) this.tell('offer', offer, member);
    }

    private takes({ fromFloor }: LateNumber): boolean {
        const { run } = this.host;
        return run.contentsSalt() !== null && run.numberKey(this.reached) === null && fromFloor > this.reached;
    }

    /**
     * The run has its number, and every teammate hears it from here too. One
     * whose `go` came only after its first floor was built takes it from the
     * next floor on: a floor never changes its coats.
     */
    private take(told: LateNumber): void {
        const { host } = this;
        const { numberKey, coatSalt, fromFloor } = told;
        const number: LateNumber = { numberKey, coatSalt, fromFloor: Math.max(fromFloor, this.reached + 1) };
        this.offer = null;
        host.run.setLateNumber(number);
        host.keep(number);
        for (const member of host.members()) this.tell('go', told, member);
    }

    private tell(step: LateNumberStep, { numberKey, coatSalt, fromFloor }: LateNumber, to: string): void {
        this.host.send({ step, runId: this.host.run.runInstanceId(), numberKey, coatSalt, fromFloor }, to);
    }

    private armedIn({ numberKey }: LateNumber): Set<string> {
        if (this.armedFor !== numberKey) {
            this.armedFor = numberKey;
            this.armed.clear();
        }
        return this.armed;
    }
}

/** A Pit run in an order of the day can only take a number on the day it began: the server opens it without one after. */
function pitDayStands({ pitDay, pitRule = PIT_ORDER_FIXED }: PitRunOrder, today: string): boolean {
    return pitRule === PIT_ORDER_FIXED || pitDay === undefined || pitDay === today;
}
