import type { AcquisitionAnswer } from '../../../core/services/registry/registry.service';

/**
 * A run's acquisition run (`RegistryService.requestRunGrant`), asked again
 * while it got no answer (2026-12-09: user 696's Sky Tower entry left no
 * `pmd_acquisition_run` row, and the client asked once, ever). Every entry
 * must send it: it is the one request a dungeon entry makes, and the owner's
 * run loadout is to ride it.
 *
 * Only a miss that was NOT an answer is asked again (`offline`, `timeout`:
 * no network, a timeout, a 5xx, a 429 or its cooldown, which the registry
 * reports as no answer). A refusal, an ineligible dungeon, an unreadable
 * answer or a signed-out session is the answer, and asking again would get
 * the same one. Every retry sends the SAME request (its Idempotency-Key is
 * the caller's, minted once per run), so a retry through a dropped response
 * returns the run the server already opened.
 *
 * `alive` says whether the run that asked is still the one being played; a
 * run that ended stops asking. Resolves null then, and the last miss when
 * the waits run out. `onMiss` hears each miss that will be asked again, at
 * once, so a recruit offered while the retries wait can say why it is local.
 *
 * Asking late is the design's (doc 28 §3.1.7): a run grant asked for later
 * starts its pace clock later, and a recruit made before it stays local.
 */
export async function askRunGrant<T>(
    ask: () => Promise<AcquisitionAnswer<T>>,
    opts: {
        readonly waits: readonly number[];
        readonly alive: () => boolean;
        readonly onMiss?: (miss: AcquisitionAnswer<T>) => void;
        readonly sleep?: (ms: number) => Promise<void>;
    },
): Promise<AcquisitionAnswer<T> | null> {
    const sleep = opts.sleep ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)));
    for (let attempt = 0; ; attempt++) {
        const answer = await ask();
        if (!opts.alive()) return null;
        if (answer.ok || !isUnanswered(answer.reason)) return answer;
        if (attempt >= opts.waits.length) return answer;
        opts.onMiss?.(answer);
        await sleep(opts.waits[attempt]);
        if (!opts.alive()) return null;
    }
}

function isUnanswered(reason: string): boolean {
    return reason === 'offline' || reason === 'timeout';
}
