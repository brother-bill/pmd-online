/**
 * A plain JSON-style object: not null, and not an array.
 *
 * The one guard every `parse*` reader and stored-record reader starts from.
 * Arrays are excluded on purpose — `typeof [] === 'object'`, and a wire
 * payload or a stored row that arrived as a list is malformed, not a record
 * with numeric keys. Eleven private copies of exactly this check were folded
 * onto this one (all eleven excluded arrays), so a reader that needs to
 * accept an array must say so with its own, differently named guard.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
