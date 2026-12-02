/**
 * The party's REPORT tag (owner 2026-12-02): eight random hex digits that
 * every member of one party carries in its issue report, its connection
 * report and its Sentry breadcrumbs, so two players' reports of the same
 * session can be put side by side. Before it, nothing tied them together:
 * the reports are anonymous by design.
 *
 * It is NOT the share code and is not derived from it (a hash of a six
 * character code can be walked back), and it is not the cosmetic three-digit
 * `partyTag` Zosma shows strangers. It is random, made by the member who
 * CREATED the party, and handed to each teammate once, as the teammate is
 * admitted, on the party's `diagTag` channel. A joiner holds none until it
 * hears one. Should two ever meet (two creators of one code, a member that
 * rejoined as the creator), every member keeps the LOWER, so they converge
 * without another message. It lives for one party and is forgotten on leave.
 */

const TAG = /^[0-9a-f]{8}$/;

/** Eight lowercase hex digits from the platform's random source. */
export function mintReportTag(random: (bytes: Uint8Array) => Uint8Array = bytes => crypto.getRandomValues(bytes)): string {
    return [...random(new Uint8Array(4))].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

/** A tag as a caller hands it, or null for anything that is not one. The wire's is `parseDiagTag` (`parse.ts`). */
export function parseReportTag(value: unknown): string | null {
    return typeof value === 'string' && TAG.test(value) ? value : null;
}

/** The tag a member keeps after hearing `heard`: the lower of the two, or whichever there is. */
export function mergeReportTag(own: string | null, heard: string | null): string | null {
    if (own === null) return heard;
    if (heard === null) return own;
    return heard < own ? heard : own;
}
