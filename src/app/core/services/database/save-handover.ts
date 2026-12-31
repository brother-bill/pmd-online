import { isRecord } from '../../../shared/lib/util/is-record';

/**
 * A newer build asking the game's other tabs to let go of the save before it
 * migrates it.
 *
 * Without the asking, a tab on the previous build learns of the migration
 * from the delete of the old database (`retire-migrated-database.ts`). By
 * then its rows have been copied, so a write it still had waiting goes into
 * a database about to be deleted. Asked first, the tab lets its waiting
 * writes land, closes the save and says so, and the migration copies them
 * with the rest.
 *
 * Both halves talk over one `BroadcastChannel` per save database:
 *
 * 1. The opening tab posts `ask` with the schema version of every collection
 *    it is about to migrate (`askTabsToLetGo`).
 * 2. A tab holding any of them at a LOWER version answers `letting-go` at
 *    once, lets go, and posts `let-go` (`answerHandover`). A tab of the same
 *    build, or a newer one, says nothing.
 * 3. The opening tab waits `answerMs` for answers, and up to `letGoMs` for
 *    the tabs that answered. Then it migrates, whatever they did.
 *
 * It is a courtesy and never a condition. A tab on a build from before this
 * one does not know the question, and a tab iOS has suspended cannot hear
 * it. Neither answers, and both are told by the delete as before. Which
 * tab may write is never decided here either: a tab that kept its save open
 * writes into the old version's database, never into the migrated one.
 */

/** What a tab needs of a `BroadcastChannel`. */
export type HandoverChannel = Pick<BroadcastChannel, 'postMessage' | 'addEventListener' | 'close'>;

type HandoverMessage =
    | { type: 'ask'; ask: string; versions: Record<string, number> }
    | { type: 'letting-go' | 'let-go'; ask: string; tab: string };

export function handoverChannelName(database: string): string {
    return `${database}:handover`;
}

/** The channel of `database`, or null where the browser has none (iOS before 15.4) or refuses one. */
export function openHandoverChannel(database: string): HandoverChannel | null {
    if (typeof BroadcastChannel === 'undefined') return null;
    try {
        return new BroadcastChannel(handoverChannelName(database));
    } catch {
        return null;
    }
}

/** `data` as a message of this protocol, or null: another build may say something else here. */
export function parseHandoverMessage(data: unknown): HandoverMessage | null {
    if (!isRecord(data) || typeof data['ask'] !== 'string') return null;
    const { type, ask, tab, versions } = data;
    if (type === 'ask') {
        if (!isRecord(versions)) return null;
        const entries = Object.entries(versions);
        if (!entries.every((entry): entry is [string, number] => typeof entry[1] === 'number')) return null;
        return { type, ask, versions: Object.fromEntries(entries) };
    }
    if ((type === 'letting-go' || type === 'let-go') && typeof tab === 'string') return { type, ask, tab };
    return null;
}

/** The first collection `asked` holds at a higher version than `own` does; undefined when there is none. */
export function newerCollection(own: Readonly<Record<string, number>>, asked: Readonly<Record<string, number>>): string | undefined {
    return Object.keys(asked).find(name => Object.hasOwn(own, name) && own[name] < asked[name]);
}

function post(channel: HandoverChannel, message: HandoverMessage): void {
    try {
        channel.postMessage(message);
    } catch {
        // A channel the browser closed (a page put away): nobody hears it, as if this tab were not there.
    }
}

/** How the asking went: how many tabs answered, and how many of those had let go in time. */
export interface HandoverOutcome {
    readonly answered: number;
    readonly letGo: number;
}

/**
 * Ask every other tab holding an older version of one of `versions` to let go
 * of the save. Resolves once each that answered has, or its time is up; never
 * rejects.
 */
export function askTabsToLetGo(
    channel: HandoverChannel,
    ask: string,
    versions: Readonly<Record<string, number>>,
    waits: { readonly answerMs: number; readonly letGoMs: number },
): Promise<HandoverOutcome> {
    return new Promise(resolve => {
        const answered = new Set<string>();
        const letGo = new Set<string>();
        let answersIn = false;
        const finish = () => {
            clearTimeout(answers);
            clearTimeout(limit);
            resolve({ answered: answered.size, letGo: letGo.size });
        };
        const finishWhenAllLetGo = () => {
            if (answersIn && letGo.size >= answered.size) finish();
        };
        channel.addEventListener('message', event => {
            const message = parseHandoverMessage(event.data);
            if (!message || message.type === 'ask' || message.ask !== ask) return;
            answered.add(message.tab);
            if (message.type === 'let-go') letGo.add(message.tab);
            finishWhenAllLetGo();
        });
        const answers = setTimeout(() => {
            answersIn = true;
            finishWhenAllLetGo();
        }, waits.answerMs);
        const limit = setTimeout(finish, waits.answerMs + waits.letGoMs);
        post(channel, { type: 'ask', ask, versions });
    });
}

/**
 * Answer the asks of newer builds for as long as `channel` is open. `own` is
 * the schema version of every collection this build opens. `letGo` is told
 * the collection that is moving on; whether it resolves or rejects, this tab
 * is then done with the save.
 */
export function answerHandover(
    channel: HandoverChannel,
    tab: string,
    own: Readonly<Record<string, number>>,
    letGo: (collection: string) => Promise<void>,
): void {
    channel.addEventListener('message', event => {
        const message = parseHandoverMessage(event.data);
        if (message?.type !== 'ask') return;
        const collection = newerCollection(own, message.versions);
        if (collection === undefined) return;
        post(channel, { type: 'letting-go', ask: message.ask, tab });
        const done = () => post(channel, { type: 'let-go', ask: message.ask, tab });
        letGo(collection).then(done, done);
    });
}
