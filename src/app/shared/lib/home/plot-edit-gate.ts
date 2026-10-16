/**
 * The decorate gate (design doc 22 §6.4): may the player standing in a
 * friend-plot slot's view open the editor on it?
 *
 * MP-1 still holds everywhere else on a visit — the host's house, yard,
 * chest and every other slot stay read-only. This opens exactly one thing:
 * the viewer's OWN slot, by account id, on a road with an account behind it
 * (an async visit, or a live one whose host sent its plots in `homeSnap`).
 * A model home has no account and a guest has no deed, so neither ever
 * passes.
 *
 * Holding the deed without "May decorate" still yields a target, frozen: the
 * pieces stay where they are, the editor refuses, and Pack up (which needs no
 * permission) is still the deed holder's.
 *
 * A PURE module, so the gate is a unit spec and not a playtest.
 */

/** The slot an editor may write: whose road, which slot, and whether it is frozen. */
export interface PlotEditTarget {
    /** The host's account id — the `:host` in `PUT /pmd/homes/:host/plots/:slot/layout`. */
    host: number;
    hostName: string;
    slot: number;
    /** False is frozen: the host has not granted (or has revoked) "May decorate". */
    mayDecorate: boolean;
}

export interface PlotEditGateInput {
    /** The signed-in account, or null for a guest. */
    viewerUserId: number | null;
    /** The road's account id, or null where the road has none (model, live without plots). */
    hostUserId: number | null;
    hostName: string;
    slot: number;
    /** The slot as last read (server or `homeSnap`); null when unread. */
    plot: { owner: { userId: number } | null; mayDecorate: boolean } | null;
}

/** The viewer's own slot as an edit target, or null when this slot is not theirs to touch. */
export function plotEditTarget(input: PlotEditGateInput): PlotEditTarget | null {
    const { viewerUserId, hostUserId, plot } = input;
    if (viewerUserId === null || hostUserId === null) return null;
    // Your own road's slots belong to your friends, never to you.
    if (viewerUserId === hostUserId) return null;
    if (!plot?.owner || plot.owner.userId !== viewerUserId) return null;
    return {
        host: hostUserId,
        hostName: input.hostName,
        slot: input.slot,
        mayDecorate: plot.mayDecorate,
    };
}

/** Same deed (host and slot) — a permission change is the same target, a new slot is not. */
export function sameDeed(a: PlotEditTarget | null, b: PlotEditTarget | null): boolean {
    return !!a && !!b && a.host === b.host && a.slot === b.slot;
}
