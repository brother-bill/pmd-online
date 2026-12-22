/**
 * Holds every doc's Open items against the fleet board (#6319, part 3): the
 * offline evaluator. It reads a saved board and the docs; it never calls the
 * network, so the operator's wrapper fetches the board and hands it over.
 *
 *   node scripts/doc-followups/sweep.mjs --tickets <board.json> --now <ISO date> [--json] [path...]
 *   pnpm run doc-followups:sweep -- --tickets <board.json> --now <ISO date>
 *
 * `<board.json>` is the body of `GET /admin/fleet/tickets?include_done=true`
 * saved to a file: `{ "tickets": [...] }` (a bare array is read too), each
 * ticket with the fields `scripts/fleet.mjs` reads, `id`, `status` and
 * `updated_at`. `--now` is the instant the grace period is measured to, given
 * rather than read off the clock so the same inputs give the same verdict.
 * The docs are check.mjs's (`docs/audit/**` and `docs/design/**`, or the
 * paths given inside them), read with its `readOpenItems`.
 *
 * A violation, per ticket id of an Open items bullet:
 *
 *   (unknown)     the id is not on the board;
 *   (done)        the id is closed (`CLOSED_STATUSES`: `done`, or `merged`,
 *                 a ticket whose pull request landed), last updated more than
 *                 `GRACE_DAYS` ago, and its bullet is not marked `done` (it is
 *                 open, or `frozen`). This is the closed parent with an
 *                 unbuilt bullet (the missed-work audit of 2026-12-19: #5578
 *                 closed with no children and one step of its plan built):
 *                 mark it `done` if the work is all built, and otherwise
 *                 write `#id done: <what was built>` and give the rest a
 *                 bullet of its own, under the ticket that holds it now;
 *   (abandoned)   the id is `abandoned` and its bullet does not say
 *                 `superseded by #id`;
 *   (dead-target) the bullet's `superseded by` target is not on the board,
 *                 or is `abandoned` itself.
 *
 * Only the board's own ids (`#1234`) are held to it. Another repository's
 * (`api-time#620`) lives in that repository's tracker, so it is counted as
 * skipped and judged by nothing here.
 *
 * Output, grouped per doc: a human report, or with `--json` one JSON object
 * for the wrapper. Exit 0 clean, 1 on a violation, 2 on a bad argument or an
 * unreadable board. Node builtins only, like check.mjs.
 */

import console from 'node:console';
import { readFileSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { APP_ROOT, readOpenItems, targets } from './check.mjs';

/** How long a closed ticket's bullet may stay open: the time to mark it. */
export const GRACE_DAYS = 7;

/**
 * Board statuses that say a ticket's work is finished: `done`, and `merged`
 * (its pull request landed; the board moves it to done later, or never, when
 * nothing else closes it). `planned` is not one: a planned parent closes when
 * its children are done.
 */
export const CLOSED_STATUSES = Object.freeze(['done', 'merged']);

/** Bullet statuses that say the cited work is not built yet. */
const UNBUILT_BULLETS = new Set(['open', 'frozen']);
const DAY_MS = 24 * 60 * 60 * 1000;

export const COMMAND =
    'pnpm run doc-followups:sweep -- --tickets <board.json> --now <ISO date> [--json]';

/** A board id as written in a doc: `#1234`, and nothing before the `#`. */
const BOARD_ID = /^#(\d+)$/;

/**
 * @typedef {{ id: number, status: string, updatedAt: number | null }} BoardTicket
 * @typedef {'unknown' | 'done' | 'abandoned' | 'dead-target'} ViolationKind
 * @typedef {{
 *   line: number, kind: ViolationKind, id: string, message: string,
 *   status?: string, updatedAt?: string | null, target?: string,
 * }} Violation
 * @typedef {{ path: string, violations: Violation[] }} DocReport
 */

/**
 * A board timestamp in milliseconds, or null. ISO 8601 is read as written;
 * a SQL-style `YYYY-MM-DD HH:MM:SS` with no zone is read as UTC, which is
 * what such a database stores.
 *
 * @param {unknown} value
 * @returns {number | null}
 */
export function parseTimestamp(value) {
    if (typeof value !== 'string' || !value.trim()) return null;
    let text = value.trim();
    const sql = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)$/.exec(text);
    if (sql) text = `${sql[1]}T${sql[2]}Z`;
    const ms = Date.parse(text);
    return Number.isNaN(ms) ? null : ms;
}

/**
 * The board as a map from ticket number to ticket. Throws with a message
 * fit for the operator on a payload that is not a ticket list.
 *
 * @param {unknown} payload the parsed JSON of the saved board
 * @returns {Map<number, BoardTicket>}
 */
export function readBoard(payload) {
    const list = Array.isArray(payload)
        ? payload
        : payload &&
          typeof payload === 'object' &&
          Array.isArray(/** @type {{ tickets?: unknown }} */ (payload).tickets)
        ? /** @type {{ tickets: unknown[] }} */ (payload).tickets
        : null;
    if (!list)
        throw new Error(
            'the board file holds no ticket list: expected { "tickets": [...] } or an array',
        );
    /** @type {Map<number, BoardTicket>} */
    const board = new Map();
    list.forEach((ticket, index) => {
        const id = Number(ticket?.id);
        if (!Number.isInteger(id) || id <= 0)
            throw new Error(`ticket ${index} on the board has no numeric id`);
        if (typeof ticket.status !== 'string')
            throw new Error(`ticket #${id} on the board has no status`);
        board.set(id, { id, status: ticket.status, updatedAt: parseTimestamp(ticket.updated_at) });
    });
    return board;
}

const iso = ms => (ms === null ? null : new Date(ms).toISOString());

/**
 * The violations in one doc's Open items.
 *
 * @param {import('./check.mjs').OpenItem[]} items
 * @param {Map<number, BoardTicket>} board
 * @param {number} now milliseconds
 * @returns {{ violations: Violation[], skipped: number }}
 */
export function sweepItems(items, board, now) {
    /** @type {Violation[]} */
    const violations = [];
    let skipped = 0;
    for (const item of items) {
        for (const id of item.ids) {
            const number = BOARD_ID.exec(id)?.[1];
            if (number === undefined) {
                skipped++;
                continue;
            }
            const ticket = board.get(Number(number));
            if (!ticket) {
                violations.push({
                    line: item.line,
                    kind: 'unknown',
                    id,
                    message: `${id} is not on the board: fix the id, or file the work and name it`,
                });
                continue;
            }
            if (CLOSED_STATUSES.includes(ticket.status) && UNBUILT_BULLETS.has(item.status)) {
                const age = ticket.updatedAt === null ? null : now - ticket.updatedAt;
                if (age === null || age > GRACE_DAYS * DAY_MS) {
                    const since =
                        age === null
                            ? 'with no updated_at on the board'
                            : `since ${iso(ticket.updatedAt)} (${Math.floor(age / DAY_MS)} days)`;
                    const marked = item.status === 'frozen' ? 'marked frozen' : 'still open';
                    violations.push({
                        line: item.line,
                        kind: 'done',
                        id,
                        status: ticket.status,
                        updatedAt: iso(ticket.updatedAt),
                        message:
                            `${id} is ${ticket.status} ${since} and its bullet is ${marked}: write \`${id} done\` ` +
                            'or remove the bullet, and if part of the work is unbuilt, give it a bullet of its own ' +
                            'under the ticket that holds it now',
                    });
                }
            }
            if (ticket.status === 'abandoned' && item.status !== 'superseded') {
                violations.push({
                    line: item.line,
                    kind: 'abandoned',
                    id,
                    status: ticket.status,
                    updatedAt: iso(ticket.updatedAt),
                    message: `${id} is abandoned and its bullet does not say where the work went: write \`${id} superseded by #id\``,
                });
            }
        }
        if (item.status === 'superseded' && item.supersededBy) {
            const target = item.supersededBy;
            const number = BOARD_ID.exec(target)?.[1];
            if (number === undefined) {
                skipped++;
                continue;
            }
            const ticket = board.get(Number(number));
            if (!ticket || ticket.status === 'abandoned') {
                violations.push({
                    line: item.line,
                    kind: 'dead-target',
                    id: item.ids.join(', '),
                    target,
                    ...(ticket ? { status: ticket.status } : {}),
                    message: ticket
                        ? `superseded by ${target}, which is abandoned too: name the ticket that holds the work now`
                        : `superseded by ${target}, which is not on the board: fix the id`,
                });
            }
        }
    }
    return { violations, skipped };
}

/**
 * Parse `argv`. Throws with a usage message on a bad argument.
 *
 * @param {string[]} argv
 * @returns {{ tickets: string, now: number, json: boolean, paths: string[] }}
 */
export function parseArgs(argv) {
    let tickets = null;
    let now = null;
    let json = false;
    const paths = [];
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--') continue;
        if (arg === '--json') json = true;
        else if (arg === '--tickets' || arg === '--now') {
            const value = argv[++i];
            if (value === undefined || value.startsWith('--'))
                throw new Error(`${arg} needs a value`);
            if (arg === '--tickets') tickets = value;
            else {
                now = parseTimestamp(value);
                if (now === null) throw new Error(`--now ${value} is not a date`);
            }
        } else if (arg.startsWith('--')) throw new Error(`unknown option ${arg}`);
        else paths.push(arg);
    }
    if (tickets === null) throw new Error('--tickets <board.json> is required');
    if (now === null) throw new Error('--now <ISO date> is required');
    return { tickets, now, json, paths };
}

/**
 * The human report: each doc's violations together, `path:line  (kind)
 * message`, a blank line between docs, and a summary last (a CI log shows the
 * tail).
 *
 * @param {DocReport[]} docs only the docs with a violation
 * @param {{ read: number, skipped: number, now: number }} totals
 */
export function formatReport(docs, { read, skipped, now }) {
    const count = docs.reduce((sum, doc) => sum + doc.violations.length, 0);
    const foreign = skipped ? `; ${skipped} other-repository id(s) skipped` : '';
    if (count === 0)
        return `doc-followups sweep: ${read} doc(s) clean against the board at ${iso(
            now,
        )}${foreign}.`;
    const lines = [];
    for (const doc of docs) {
        lines.push(`${doc.path} (${doc.violations.length})`);
        for (const v of doc.violations)
            lines.push(`  ${doc.path}:${v.line}  (${v.kind}) ${v.message}`);
        lines.push('');
    }
    lines.push(
        `doc-followups sweep: ${count} violation(s) in ${
            docs.length
        } of ${read} doc(s), against the board at ${iso(now)}${foreign}.`,
        `A done or merged ticket's bullet is marked done or removed within ${GRACE_DAYS} days, its unbuilt rest a bullet of its own; an abandoned one's says superseded by the ticket that holds the work.`,
    );
    return lines.join('\n');
}

/**
 * `sweep.mjs --tickets <file> --now <date> [--json] [path...]`.
 *
 * @param {string[]} argv
 * @param {{ root?: string, cwd?: string, log?: (s: string) => void, error?: (s: string) => void }} [options]
 * @returns {0 | 1 | 2}
 */
export function main(
    argv,
    { root = APP_ROOT, cwd = process.cwd(), log = console.log, error = console.error } = {},
) {
    let args;
    let board;
    try {
        args = parseArgs(argv);
        let payload;
        try {
            payload = JSON.parse(readFileSync(resolve(cwd, args.tickets), 'utf8'));
        } catch (cause) {
            throw new Error(`cannot read the board from ${args.tickets}: ${cause.message}`);
        }
        board = readBoard(payload);
    } catch (problem) {
        error(`doc-followups sweep: ${problem.message}\nUsage: ${COMMAND} [path...]`);
        return 2;
    }

    /** @type {DocReport[]} */
    const docs = [];
    let read = 0;
    let skipped = 0;
    for (const file of targets(root, args.paths, cwd)) {
        read++;
        const path = relative(root, file).split(sep).join('/');
        const result = sweepItems(readOpenItems(file), board, args.now);
        skipped += result.skipped;
        if (result.violations.length > 0) docs.push({ path, violations: result.violations });
    }
    const count = docs.reduce((sum, doc) => sum + doc.violations.length, 0);
    if (args.json) {
        log(
            JSON.stringify(
                {
                    now: iso(args.now),
                    graceDays: GRACE_DAYS,
                    docsRead: read,
                    skipped,
                    violations: count,
                    docs,
                },
                null,
                2,
            ),
        );
    } else if (count > 0) {
        error(formatReport(docs, { read, skipped, now: args.now }));
    } else {
        log(formatReport(docs, { read, skipped, now: args.now }));
    }
    return count > 0 ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
    process.exitCode = main(process.argv.slice(2));
}
