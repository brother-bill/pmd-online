export const RESET_LIFECYCLE_PREFIX = '[resetLifecycle] ';
export const RESET_LIFECYCLE_CAP = 64;

interface Events {
    on(event: string, listener: (...args: any[]) => void): unknown;
    off(event: string, listener: (...args: any[]) => void): unknown;
}

export interface ResetLifecycleOwner {
    scene?: { key: string; isActive?: () => boolean };
    load?: Events & { isLoading?: () => boolean };
    events?: Events;
    cutsceneActive?: boolean;
    debugLifecycleVisit?: number;
    debugLifecycleTasks?: readonly string[];
    debugLifecycleTaskOwners?: readonly { label: string; visit: number }[];
}

/** Event-driven, bounded evidence. No polling, deadlines or task cancellation. */
export function observeResetLifecycle(
    owners: () => readonly ResetLifecycleOwner[],
    publish: (message: string) => void,
): { record(event: string, owner?: ResetLifecycleOwner, visit?: number): void; close(): void } {
    const attached = new Set<ResetLifecycleOwner>();
    const cleanup: (() => void)[] = [];
    let count = 0;
    const record = (event: string, owner?: ResetLifecycleOwner, visit?: number) => {
        if (count >= RESET_LIFECYCLE_CAP) return;
        const all = owners();
        // Discover newly registered scenes on ownership transitions too.
        for (const candidate of all) attach(candidate);
        publish(RESET_LIFECYCLE_PREFIX + JSON.stringify({
            sequence: ++count,
            event: count === RESET_LIFECYCLE_CAP ? 'diagnostic cap reached' : event,
            trigger: owner?.scene?.key,
            taskVisit: visit,
            owners: all.map(candidate => ({
                key: candidate.scene?.key,
                visit: candidate.debugLifecycleVisit,
                active: candidate.scene?.isActive?.(),
                loading: candidate.load?.isLoading?.(),
                cutscene: candidate.cutsceneActive === true,
                pending: [...(candidate.debugLifecycleTasks ?? [])],
                tasks: candidate.debugLifecycleTaskOwners?.map(task => ({ ...task })),
            })),
        }));
    };
    const attach = (owner: ResetLifecycleOwner) => {
        if (attached.has(owner)) return;
        attached.add(owner);
        if (owner.events) {
            const changed = (change: { event: string; visit: number }) => record(change.event, owner, change.visit);
            owner.events.on('debug-lifecycle', changed);
            cleanup.push(() => { owner.events?.off('debug-lifecycle', changed); });
        }
        for (const event of ['start', 'complete', 'loaderror']) {
            if (!owner.load) continue;
            const changed = () => record(`loader ${event}`, owner);
            owner.load.on(event, changed);
            cleanup.push(() => { owner.load?.off(event, changed); });
        }
    };
    record('settlement entry');
    return {
        record,
        close() {
            record('settlement exit');
            for (const detach of cleanup) detach();
        },
    };
}
