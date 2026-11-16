import { BALANCE } from '../../../shared/config/balance.config';
import type { FloorEvent, FloorHistoryPage, FloorHistoryRequest } from './protocol';

/** A bounded suffix, also retained by followers so an elected host can serve it. */
export class FloorEventJournal {
    private events: FloorEvent[] = [];

    clear(): void {
        this.events = [];
    }

    record(event: FloorEvent): void {
        // A hash consumes no seq, so it has no ordered slot (protocol.ts header).
        if (event.body.kind === 'stateHash') return;
        const last = this.events[this.events.length - 1];
        if (last && event.floor === last.floor && event.seq <= last.seq) return;
        if (last && (event.floor !== last.floor || event.seq !== last.seq + 1)) this.clear();
        // Scene callbacks may mutate nested hit/status payloads after delivery.
        this.events.push(structuredClone(event));
        if (this.events.length > BALANCE.floorEventHistoryLimit) this.events.shift();
    }

    page(request: FloorHistoryRequest, currentSeq: number): FloorHistoryPage {
        const throughSeq = Math.max(currentSeq, this.events[this.events.length - 1]?.seq ?? 0);
        const count = Math.min(throughSeq - request.afterSeq, BALANCE.floorEventReplayPageSize);
        const events = this.events.filter(event => event.floor === request.floor &&
            event.seq > request.afterSeq && event.seq <= request.afterSeq + count);
        const available = count >= 0 && events.length === count &&
            events.every((event, i) => event.seq === request.afterSeq + i + 1);
        return { ...request, throughSeq, events: available ? structuredClone(events) : null };
    }
}
