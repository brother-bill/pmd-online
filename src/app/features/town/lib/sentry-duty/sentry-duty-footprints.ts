/**
 * Species whose footprint Sentry Duty can show (doc 87 §5).
 *
 * The footprint is the vaguest clue, and it is offered ONLY for a species
 * listed here. The table is empty until the footprint art lands (G-7), so
 * today every visitor opens on its first text clue. The cards, the 59
 * species and each print's written description are ordered in
 * `docs/art/orders/2026-12-14-sentry-duty-footprints.md`. A name here is a
 * `@pkmn/data` species name ('Pikachu'), the same string the visitor pool
 * carries.
 */
export const SENTRY_DUTY_FOOTPRINTS: ReadonlySet<string> = new Set<string>();
