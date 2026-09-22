/**
 * `Retry-After`, as a delay in milliseconds.
 *
 * Both the READ cache (`PmdReadService`) and the register's WRITE queue
 * (`RegistryService`) have to answer the same question after a 429 — "how
 * long until it is worth asking again?" — and they used to answer it in one
 * place only. The reads honoured the header; the writes did not, which is
 * how a drain could re-fire a burst the server had just told us to stop
 * sending (prod 429 loop, 2026-09-22).
 *
 * RFC 9110 allows the header in two forms and servers use both: delta
 * seconds (`120`) and an HTTP-date (`Wed, 21 Oct 2026 07:28:00 GMT`). An
 * absent, malformed or already-elapsed value is not an error — it just means
 * the caller's own backoff decides.
 */
export function retryAfterDelayMs(
    retryAfter: string | null,
    fallbackMs: number,
    now: number = Date.now(),
): number {
    // `Number('')` is 0, not NaN — an empty header would otherwise read as
    // "retry immediately", which is the one answer a 429 never means.
    const seconds = retryAfter === null ? NaN : Number(retryAfter);
    const until = Number.isFinite(seconds) ? now + seconds * 1000 : Date.parse(retryAfter ?? '');
    return Number.isFinite(until) && until > now ? until - now : fallbackMs;
}
