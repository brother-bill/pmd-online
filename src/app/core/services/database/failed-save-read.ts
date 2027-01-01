import type { RxCollection, RxQuery } from 'rxdb';
import { retry, throwError, timer, type MonoTypeOperatorFunction } from 'rxjs';
import { BALANCE } from '../../../shared/config/balance.config';
import { isDatabaseClosedError } from './save-database-closed';

/**
 * A read of the save that failed is failed once, not until the page reloads.
 *
 * RxDB keeps one `RxQuery` for every distinct query (`QueryCache`), and runs
 * them one after another on a promise of that query's own
 * (`_ensureEqualQueue = _ensureEqualQueue.then(run)`). One run that rejects
 * leaves the promise rejected, so no later run ever starts: every later
 * `exec()` of the same query gets the first failure back, whatever is written
 * in between, and a live query (`findOne().$`) ends on it. One transaction
 * the browser refused during play meant no bag, or no profile, and no cloud
 * save (`SyncService.buildSaveBlob` reads them all), until a reload.
 *
 * The failure itself still reaches whoever asked, and everyone who was
 * waiting on the same run: a failed read is never an empty answer.
 */

/** What is RxDB's own of the queries of a collection (`rx-query.js`, 17.7.2). */
type KeptQuery = Pick<RxQuery, '_ensureEqualQueue' | '_latestChangeEvent' | '_execOverDatabase'>;

/** Make every query of `collection` ask the storage again after a run that failed. Called once, as the collection opens. */
export function forgetFailedReads(collection: Pick<RxCollection, '_queryCache'>): void {
    const cache = collection._queryCache;
    const kept = cache.getByQuery.bind(cache);
    cache.getByQuery = query => {
        const found = kept(query);
        // The one it was handed is a query new to the cache.
        if (found === query) forgetFailure(query);
        return found;
    };
}

function forgetFailure(query: KeptQuery): void {
    const run = query._execOverDatabase.bind(query);
    query._execOverDatabase = async (rerunCount = 0) => {
        // RxDB calls itself again when a write landed meanwhile: the outer call answers for it.
        if (rerunCount > 0) return run(rerunCount);
        try {
            return await run();
        } catch (error) {
            query._ensureEqualQueue = Promise.resolve(false);
            // RxDB may have counted the changes this run was for as seen
            // already, and would answer with the result from before them.
            query._latestChangeEvent = -1;
            throw error;
        }
    };
}

/**
 * For a live query: follow it again after a read that failed, waiting
 * `BALANCE.saveReadRetry` in between, so that what the game keeps of the save
 * for the session does not stop following it. A save that closed under the
 * tab is not waited for: that has its own way back, or the Reload prompt.
 */
export function retryFailedRead<T>(): MonoTypeOperatorFunction<T> {
    const { firstMs, maxMs } = BALANCE.saveReadRetry;
    return retry({
        resetOnSuccess: true,
        delay: (error: unknown, failures) => {
            if (isDatabaseClosedError(error)) return throwError(() => error);
            console.warn('[save] a read the game follows failed; asking again', error);
            return timer(Math.min(maxMs, firstMs * 2 ** (failures - 1)));
        },
    });
}
