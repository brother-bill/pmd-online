/**
 * The furniture loan (design doc 22 §6.4): what a deed holder's pieces on a
 * friend's plot do to their own inventory.
 *
 * Nothing moves. Placing a piece on a deed transfers no item — the storeroom
 * and the bag keep it — and the server's deed list says where it stands. So
 * what can still be placed is DERIVED, every time, from three counts:
 *
 *     available = owned − placed at home − pieces on deeds
 *
 * Placing at home IS a transfer (`SaveService.placeHomeItem` debits the
 * storeroom or the bag), so "owned − placed at home" is simply what the
 * storeroom and the bag hold; that is the `held` count every function here
 * takes. Pack up, evict and give up therefore need no credit at all: the
 * deed (or its pieces) leaves the server's list and the count comes back by
 * itself, which is what makes an eviction safe to run from the host's side.
 *
 * A PURE module: the deed list arrives from `GET /pmd/plots/mine` (or the
 * offline copy of it), and nothing here touches a save.
 */

/** One deed, as much of it as the loan needs. */
export interface LoanDeed {
    host: { userId: number; name: string };
    slot: number;
    placed: readonly { furnitureId: string }[];
}

/** Which deed to leave out — the one an editor is holding a newer copy of. */
export interface DeedRef {
    host: number;
    slot: number;
}

/** Pieces standing on deeds, by furniture id. `except` skips one deed. */
export function loanedCounts(deeds: readonly LoanDeed[], except?: DeedRef): Map<string, number> {
    const counts = new Map<string, number>();
    for (const deed of deeds) {
        if (except && deed.host.userId === except.host && deed.slot === except.slot) continue;
        for (const item of deed.placed) counts.set(item.furnitureId, (counts.get(item.furnitureId) ?? 0) + 1);
    }
    return counts;
}

/** The same count for one placed list — an editor's working copy of its own deed. */
export function placedCounts(placed: readonly { furnitureId: string }[]): Map<string, number> {
    return loanedCounts([{ host: { userId: 0, name: '' }, slot: 0, placed }]);
}

/** Two count maps added together. */
export function addCounts(a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): Map<string, number> {
    const sum = new Map(a);
    for (const [id, n] of b) sum.set(id, (sum.get(id) ?? 0) + n);
    return sum;
}

/**
 * What is left to place: `held` (storeroom + bag, i.e. owned − placed at
 * home) less what stands on deeds. Never negative — a piece sold while it
 * stood on a friend's plot leaves the plot as it was and simply offers none
 * — and a row that reaches zero is dropped, so the palette never lists a
 * piece it would then refuse.
 */
export function availableFurniture(
    held: ReadonlyMap<string, number>,
    onDeeds: ReadonlyMap<string, number>,
): Map<string, number> {
    const available = new Map<string, number>();
    for (const [id, n] of held) {
        const left = n - (onDeeds.get(id) ?? 0);
        if (left > 0) available.set(id, left);
    }
    return available;
}

/** Where one piece is on loan, host by host, for the inventory's "on loan at" line. */
export function loanHosts(deeds: readonly LoanDeed[], furnitureId: string): { name: string; count: number }[] {
    const byHost = new Map<number, { name: string; count: number }>();
    for (const deed of deeds) {
        const count = deed.placed.filter(item => item.furnitureId === furnitureId).length;
        if (count === 0) continue;
        const row = byHost.get(deed.host.userId) ?? { name: deed.host.name, count: 0 };
        row.count += count;
        byHost.set(deed.host.userId, row);
    }
    return [...byHost.values()];
}
