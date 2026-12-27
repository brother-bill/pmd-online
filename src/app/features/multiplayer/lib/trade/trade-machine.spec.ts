import { usePacks } from '../../../../shared/config/pack-assets';
import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';
import { INTENT_RESEND_INTERVAL_MS } from '../protocol';
import {
    deriveReplyKey,
    mintTradeId,
    termsHash,
    toBase64Url,
    tradeGrantId,
    tradeRefundGrantId,
    type TradeLedgerRow,
    type TradeMessage,
    type TradeRow,
} from '../trade-protocol';
import {
    currentTermsHash,
    isExpiredTradeRow,
    mayOpenTrade,
    mayReclaim,
    openTrade,
    orphanGiveReply,
    receiveTrade,
    restoreTrade,
    stepTrade,
    TRADE_FINAL_PHASES,
    tradeView,
    type TradeCommand,
    type TradeEvent,
    type TradeState,
    type TradeStep,
    type TradeTarget,
} from './trade-machine';

const NOW = 1_000_000;
const DAY = 86_400_000;
const ROOM = BALANCE.partyGoods.itemsPerDay;
const ID = mintTradeId(new Uint8Array(16).fill(7));
const R_KEY = 'RRRRRRRRRRR';
const P_KEY = 'PPPPPPPPPPP';
const C_KEY = 'CCCCCCCCCCC';
const R_PEER = { name: 'Teddiursa', species: 'teddiursa' };
const P_PEER = { name: 'Pikachu', species: 'pikachu' };
const R_ROWS: TradeRow[] = [['oran_berry', 3], ['wood', 5]];
const P_ROWS: TradeRow[] = [['apple_red', 2]];

const sends = (s: TradeStep): TradeMessage[] =>
    s.commands.flatMap(c => (c.c === 'send' ? [c.msg] : []));
const targets = (s: TradeStep): TradeTarget[] =>
    s.commands.flatMap(c => (c.c === 'send' ? [c.to] : []));
const only = <K extends TradeCommand['c']>(s: TradeStep, c: K): Extract<TradeCommand, { c: K }>[] =>
    s.commands.filter((cmd): cmd is Extract<TradeCommand, { c: K }> => cmd.c === c);
const recv = (msg: TradeMessage): TradeEvent => ({ e: 'recv', msg });
/** Nothing an item could move with. */
const MOVES: readonly TradeCommand['c'][] = ['escrow', 'commit', 'grant'];
const moves = (s: TradeStep): TradeCommand[] => s.commands.filter(c => MOVES.includes(c.c));

/** Apply every message `from` sent to `to`, collecting `to`'s steps. */
function relay(from: TradeStep, to: TradeState, now = NOW): TradeStep {
    let state = to;
    const commands: TradeCommand[] = [];
    for (const msg of sends(from)) {
        const next = stepTrade(state, recv(msg), now);
        state = next.state;
        commands.push(...next.commands);
    }
    return { state, commands };
}

/** Both sides open, both offers across, the partner Ready. The requester's Ready is next. */
function opened(rRows: TradeRow[] = R_ROWS, pRows: TradeRow[] = P_ROWS, pKey = P_KEY): { r: TradeState; p: TradeState } {
    const ask = openTrade({ id: ID, myKey: R_KEY, peer: P_PEER, room: ROOM, now: NOW });
    let p = receiveTrade({ id: ID, myKey: pKey, peer: R_PEER, room: ROOM, now: NOW });
    const ans = stepTrade(p, { e: 'accept' }, NOW);
    p = ans.state;
    let r = relay(ans, ask.state).state;
    const rOffer = stepTrade(r, { e: 'offer', rows: rRows }, NOW);
    r = rOffer.state;
    p = relay(rOffer, p).state;
    const pOffer = stepTrade(p, { e: 'offer', rows: pRows }, NOW);
    p = pOffer.state;
    r = relay(pOffer, r).state;
    return { r, p };
}

/** Through both Readys: the requester has just been told to escrow. */
function bothReady(): { r: TradeState; p: TradeState; escrow: TradeStep } {
    const { r, p } = opened();
    const pReady = stepTrade(p, { e: 'ready' }, NOW);
    const r1 = relay(pReady, r).state;
    const escrow = stepTrade(r1, { e: 'ready' }, NOW);
    return { r: escrow.state, p: relay(escrow, pReady.state).state, escrow };
}

/** The requester escrowed and sent `give`; the partner has not heard it. */
function escrowed(): { r: TradeState; p: TradeState; give: TradeStep } {
    const { r, p } = bothReady();
    const give = stepTrade(r, { e: 'escrowed' }, NOW);
    return { r: give.state, p, give };
}

/** The partner committed and sent `take`; the requester has not heard it. */
function committed(): { r: TradeState; p: TradeState; take: TradeStep } {
    const { r, p, give } = escrowed();
    const commit = relay(give, p);
    const take = stepTrade(commit.state, { e: 'committed' }, NOW);
    return { r, p: take.state, take };
}

describe('trade machine: negotiation', () => {
    it('asks, and the partner prompt answers accept, decline or times out', () => {
        const ask = openTrade({ id: ID, myKey: R_KEY, peer: P_PEER, room: ROOM, now: NOW });
        expect(sends(ask)).toEqual([{ k: 'ask', id: ID, v: 1, room: ROOM }]);
        const p = receiveTrade({ id: ID, myKey: P_KEY, peer: R_PEER, room: ROOM, now: NOW });
        expect(tradeView(p).phase).toBe('asked');

        const declined = stepTrade(p, { e: 'decline' }, NOW);
        expect(sends(declined)).toEqual([{ k: 'ans', id: ID, r: 'decline' }]);
        expect(relay(declined, ask.state).state.phase).toBe('declined');

        const busy = stepTrade(ask.state, recv({ k: 'ans', id: ID, r: 'busy' }), NOW);
        expect(busy.state.phase).toBe('busy');

        const lapsed = stepTrade(p, { e: 'tick' }, NOW + BALANCE.trade.askTimeoutMs);
        expect(lapsed.state.phase).toBe('declined');
        expect(sends(lapsed)).toEqual([{ k: 'ans', id: ID, r: 'decline' }]);
        expect(stepTrade(p, { e: 'tick' }, NOW + BALANCE.trade.askTimeoutMs - 1).state.phase).toBe('asked');

        const unanswered = stepTrade(ask.state, { e: 'tick' }, NOW + BALANCE.trade.askTimeoutMs);
        expect(unanswered.state.phase).toBe('cancelled');
        expect(sends(unanswered)).toEqual([{ k: 'cancel', id: ID }]);
    });

    it('both sides see the same terms hash once the offers are across', () => {
        const { r, p } = opened();
        const h = termsHash({ id: ID, requester: R_ROWS, partner: P_ROWS });
        expect(currentTermsHash(r)).toBe(h);
        expect(currentTermsHash(p)).toBe(h);
        // Canonical: row order on the wire does not matter.
        expect(termsHash({ id: ID, requester: [...R_ROWS].reverse(), partner: P_ROWS })).toBe(h);
        expect(termsHash({ id: ID, requester: P_ROWS, partner: R_ROWS })).not.toBe(h);
        expect(tradeView(r)).toMatchObject({ mine: R_ROWS, theirs: P_ROWS, canEdit: true });
        expect(tradeView(p)).toMatchObject({ mine: P_ROWS, theirs: R_ROWS });
    });

    it('an offer change on either side clears BOTH Readys, and says so', () => {
        const { r, p } = opened();
        const pReady = stepTrade(p, { e: 'ready' }, NOW);
        const r1 = relay(pReady, r).state;
        expect(tradeView(r1)).toMatchObject({ theirReady: true, myReady: false });
        expect(r1.change).toEqual({ c: 'theirReady' });

        // The partner swaps at the last second: both Readys go, the requester is told.
        const swap = stepTrade(pReady.state, { e: 'offer', rows: [['apple_red', 1]] }, NOW);
        expect(tradeView(swap.state)).toMatchObject({ myReady: false, theirReady: false });
        expect(swap.state.change).toEqual({ c: 'readyCleared' });
        const r2 = relay(swap, r1).state;
        expect(tradeView(r2)).toMatchObject({ myReady: false, theirReady: false });
        expect(r2.change).toEqual({
            c: 'theirOffer', delta: [{ itemId: 'apple_red', from: 2, to: 1 }], clearedReady: false,
        });

        // A Ready of mine that their change clears is announced, not just repainted.
        const mine = stepTrade(r2, { e: 'ready' }, NOW);
        const swap2 = stepTrade(swap.state, { e: 'offer', rows: [['apple_red', 1], ['wood', 1]] }, NOW);
        const r3 = relay(swap2, mine.state);
        expect(r3.state.change).toMatchObject({ c: 'theirOffer', clearedReady: true });
        expect(tradeView(r3.state).myReady).toBe(false);
        expect(moves(r3)).toEqual([]);
    });

    it('only the requester escrows, and only on both Readys on the same hash', () => {
        const { r, p } = opened();
        // The requester first: it holds one Ready, nothing moves.
        const rReady = stepTrade(r, { e: 'ready' }, NOW);
        expect(moves(rReady)).toEqual([]);
        // The partner then holds both: it still escrows nothing.
        const pBoth = relay(rReady, p);
        const pReady = stepTrade(pBoth.state, { e: 'ready' }, NOW);
        expect(moves(pReady)).toEqual([]);
        expect(tradeView(pReady.state)).toMatchObject({ myReady: true, theirReady: true, phase: 'open' });
        // The partner's Ready reaches the requester: escrow.
        const escrow = relay(pReady, rReady.state);
        const [cmd] = only(escrow, 'escrow');
        expect(cmd.row).toMatchObject({
            id: ID, role: 'requester', phase: 'escrowing', out: R_ROWS, in: P_ROWS, peerKey: P_KEY,
            h: currentTermsHash(r), createdAt: NOW, settledAt: null, peerName: 'Pikachu',
        });
        expect(escrow.state.phase).toBe('escrowing');
        expect(tradeView(escrow.state)).toMatchObject({ handingOver: true, canCancel: false, canEdit: false });
    });

    it('a Ready on an old hash, a stale rev and a duplicate offer are all ignored', () => {
        const { r, p } = opened();
        const oldH = currentTermsHash(r) ?? 0;
        const swap = stepTrade(p, { e: 'offer', rows: [['apple_red', 9]] }, NOW);
        const r1 = relay(swap, r).state;
        const stale = stepTrade(r1, recv({ k: 'ready', id: ID, h: oldH, rk: P_KEY }), NOW);
        expect(tradeView(stale.state).theirReady).toBe(false);
        // The first offer (rev 1) arriving again after rev 2: ignored.
        const replay = stepTrade(r1, recv({ k: 'offer', id: ID, rev: 1, rows: P_ROWS }), NOW);
        expect(replay.state).toBe(r1);
        // A message for another trade id is ignored outright.
        const other = stepTrade(r1, recv({ k: 'cancel', id: mintTradeId(new Uint8Array(16)) }), NOW);
        expect(other.state).toBe(r1);
    });

    it('refuses a local offer the table cannot hold, and a Ready on nothing at all', () => {
        const { r } = opened([], []);
        for (const rows of [
            [['key', 1]], [['poke_money', 5]], [['oran_berry', 0]], [['oran_berry', 1.5]],
            [['oran_berry', 1], ['oran_berry', 2]],
            Array.from({ length: BALANCE.trade.maxRows + 1 }, (_, i) => [['oran_berry', 'wood', 'clay', 'sand', 'twigs', 'apple_red', 'big_apple', 'sitrus_berry', 'lum_berry'][i], 1]),
        ] as TradeRow[][]) {
            expect(stepTrade(r, { e: 'offer', rows }, NOW).state).toBe(r);
        }
        expect(stepTrade(r, { e: 'ready' }, NOW).commands).toEqual([]);
    });

    it('a gift is the same flow with one side empty', () => {
        const { r, p } = opened(R_ROWS, []);
        const pReady = stepTrade(p, { e: 'ready' }, NOW);
        const escrow = stepTrade(relay(pReady, r).state, { e: 'ready' }, NOW);
        expect(only(escrow, 'escrow')[0].row).toMatchObject({ out: R_ROWS, in: [] });
    });

    it('unready withdraws a Ready on both screens', () => {
        const { r, p } = opened();
        const pReady = stepTrade(p, { e: 'ready' }, NOW);
        const r1 = relay(pReady, r).state;
        const unready = stepTrade(pReady.state, { e: 'unready' }, NOW);
        expect(sends(unready)).toEqual([{ k: 'unready', id: ID }]);
        const r2 = relay(unready, r1).state;
        expect(tradeView(r2).theirReady).toBe(false);
        expect(r2.change).toEqual({ c: 'theirUnready' });
        // Pressing Ready now escrows nothing.
        expect(moves(stepTrade(r2, { e: 'ready' }, NOW))).toEqual([]);
    });
});

/** Doc 54 §4.3, one case per row. */
describe('trade machine: §4.3, what happens when someone drops', () => {
    it('before both Ready: peer leave, cancel and timeout each cancel, and nothing moves', () => {
        const { r, p } = opened();
        const left = stepTrade(r, { e: 'peerLeft' }, NOW);
        expect(left.state.phase).toBe('cancelled');
        expect(left.commands).toEqual([]);

        const cancel = stepTrade(p, { e: 'cancel' }, NOW);
        expect(sends(cancel)).toEqual([{ k: 'cancel', id: ID }]);
        expect(relay(cancel, r).state.phase).toBe('cancelled');

        const ready = stepTrade(r, { e: 'ready' }, NOW);
        expect(tradeView(ready.state).readyDeadline).toBe(NOW + BALANCE.trade.readyTimeoutMs);
        expect(stepTrade(ready.state, { e: 'tick' }, NOW + BALANCE.trade.readyTimeoutMs - 1).state.phase).toBe('open');
        const lapsed = stepTrade(ready.state, { e: 'tick' }, NOW + BALANCE.trade.readyTimeoutMs);
        expect(lapsed.state.phase).toBe('cancelled');
        expect(sends(lapsed)).toEqual([{ k: 'cancel', id: ID }]);
        for (const s of [left, cancel, lapsed]) expect(moves(s)).toEqual([]);
    });

    it('requester drops after Ready, before its escrowing row: the partner times out, and a late give gets void', () => {
        const { r, p } = opened();
        const rReady = stepTrade(r, { e: 'ready' }, NOW);
        const pBoth = stepTrade(relay(rReady, p).state, { e: 'ready' }, NOW);
        const lapsed = stepTrade(pBoth.state, { e: 'tick' }, NOW + BALANCE.trade.readyTimeoutMs);
        expect(lapsed.state.phase).toBe('cancelled');
        // The partner can never commit this id now.
        const late = stepTrade(lapsed.state, recv({ k: 'give', id: ID, h: currentTermsHash(r) ?? 0 }), NOW);
        expect(moves(late)).toEqual([]);
        expect(sends(late)).toEqual([{ k: 'void', id: ID, rk: P_KEY }]);
        // …and a peer leave at the same point cancels at once.
        expect(stepTrade(pBoth.state, { e: 'peerLeft' }, NOW).state.phase).toBe('cancelled');
    });

    it('requester escrowed, give lost, partner still there: resend, and the first give that lands commits', () => {
        const { r, p, give } = escrowed();
        expect(sends(give)).toEqual([{ k: 'give', id: ID, h: currentTermsHash(r) }]);
        expect(targets(give)).toEqual(['peer']);
        // Lost. The resend waits its interval, then goes again.
        expect(sends(stepTrade(r, { e: 'tick' }, NOW + INTENT_RESEND_INTERVAL_MS - 1))).toEqual([]);
        const resend = stepTrade(r, { e: 'tick' }, NOW + INTENT_RESEND_INTERVAL_MS);
        expect(sends(resend)).toEqual(sends(give));
        // It lands: the partner commits its side and credits the requester's under trade:<id>:<item>.
        const commit = relay(resend, p);
        const [cmd] = only(commit, 'commit');
        expect(cmd.row).toMatchObject({ role: 'partner', phase: 'committing', out: P_ROWS, in: R_ROWS });
        expect(cmd.grants).toEqual(R_ROWS.map(([itemId, qty]) => ({ id: tradeGrantId(ID, itemId), itemId, qty })));
        // A duplicate give while the commit is being written is ignored, not answered twice.
        expect(relay(resend, commit.state).commands).toEqual([]);
        const take = stepTrade(commit.state, { e: 'committed' }, NOW);
        expect(sends(take)).toEqual([{ k: 'take', id: ID, h: currentTermsHash(r), rk: P_KEY }]);
        // A duplicate give after the commit gets the same take, and no second commit.
        const again = relay(resend, take.state);
        expect(sends(again)).toEqual(sends(take));
        expect(targets(again)).toEqual(['sender']);
        expect(moves(again)).toEqual([]);
    });

    it('requester escrowed, partner reloaded or left before committing: the give gets void, and the requester refunds', () => {
        const { r, give } = escrowed();
        // The partner holds neither state nor a row: the session answers for it.
        const reply = orphanGiveReply(sends(give)[0] as Extract<TradeMessage, { k: 'give' }>, P_KEY);
        expect(reply).toEqual({ c: 'send', to: 'sender', msg: { k: 'void', id: ID, rk: P_KEY } });
        const refund = stepTrade(r, recv({ k: 'void', id: ID, rk: P_KEY }), NOW + 5);
        expect(refund.state.phase).toBe('refunded');
        expect(refund.commands).toEqual([
            { c: 'grant', grants: R_ROWS.map(([itemId, qty]) => ({ id: tradeRefundGrantId(ID, itemId), itemId, qty })) },
            { c: 'mark', id: ID, phase: 'refunded', settledAt: NOW + 5 },
        ]);
        // A repeat void refunds nothing more.
        expect(stepTrade(refund.state, recv({ k: 'void', id: ID, rk: P_KEY }), NOW).commands).toEqual([]);
    });

    it('a partner that left: the give goes to the whole party, on each join and every orphanResendMs', () => {
        const { r } = escrowed();
        const gone = stepTrade(r, { e: 'peerLeft' }, NOW).state;
        expect(gone.peerPresent).toBe(false);
        expect(sends(stepTrade(gone, { e: 'tick' }, NOW + INTENT_RESEND_INTERVAL_MS))).toEqual([]);
        const orphan = stepTrade(gone, { e: 'tick' }, NOW + BALANCE.trade.orphanResendMs);
        expect(targets(orphan)).toEqual(['party']);
        const joined = stepTrade(gone, { e: 'peerJoined' }, NOW + 1);
        expect(targets(joined)).toEqual(['party']);
        expect(sends(joined)[0]).toMatchObject({ k: 'give' });
    });

    it('partner committed, take lost: the resent give gets the same take from the row, and the requester settles', () => {
        const { r, p } = committed();
        const resend = stepTrade(r, { e: 'tick' }, NOW + INTENT_RESEND_INTERVAL_MS);
        const take = relay(resend, p);
        const settle = relay(take, r, NOW + 9);
        expect(settle.state.phase).toBe('done');
        expect(settle.commands).toEqual([
            { c: 'grant', grants: P_ROWS.map(([itemId, qty]) => ({ id: tradeGrantId(ID, itemId), itemId, qty })) },
            { c: 'mark', id: ID, phase: 'done', settledAt: NOW + 9 },
            { c: 'send', to: 'sender', msg: { k: 'fin', id: ID } },
        ]);
        // fin retires the partner's row; a lost fin only leaves it committed longer.
        const fin = relay(settle, take.state, NOW + 10);
        expect(fin.state.phase).toBe('done');
        expect(fin.commands).toEqual([{ c: 'mark', id: ID, phase: 'done', settledAt: NOW + 10 }]);
        // A done partner row still answers a late give with the same take.
        expect(sends(relay(resend, fin.state))).toEqual(sends(take));
    });

    it('either side reloads after its row exists: both rebuild from the row and finish', () => {
        const { r, p, take } = committed();
        const rRow = r.ledger;
        const pRow = p.ledger;
        if (rRow?.role !== 'requester' || pRow?.role !== 'partner') throw new Error('rows expected');
        expect(take.commands.length).toBeGreaterThan(0);

        // Requester reloads: it only has its row, and broadcasts give on the next join.
        const rBack = restoreTrade({ ...rRow, expectOut: {} } as TradeLedgerRow, R_KEY, NOW + 100);
        expect(tradeView(rBack)).toMatchObject({ phase: 'escrowed', mine: R_ROWS, theirs: P_ROWS, handingOver: true });
        const broadcast = stepTrade(rBack, { e: 'peerJoined' }, NOW + 100);
        expect(targets(broadcast)).toEqual(['party']);

        // Partner reloads too: its row answers.
        const pBack = restoreTrade(pRow, P_KEY, NOW + 100);
        const answer = relay(broadcast, pBack);
        expect(sends(answer)).toEqual([{ k: 'take', id: ID, h: rRow.h, rk: P_KEY }]);
        expect(relay(answer, rBack).state.phase).toBe('done');

        // A row the ledger is still rolling forward waits for its result, then carries on.
        const rolling = restoreTrade({ ...rRow, phase: 'escrowing' }, R_KEY, NOW);
        expect(stepTrade(rolling, { e: 'tick' }, NOW + 60_000).commands).toEqual([]);
        expect(sends(stepTrade(rolling, { e: 'escrowed' }, NOW))).toEqual([{ k: 'give', id: ID, h: rRow.h }]);
        const pRolling = restoreTrade({ ...pRow, phase: 'committing' }, P_KEY, NOW);
        expect(relay(broadcast, pRolling).commands).toEqual([]);
        // Restored, the partner does not know where to send take; the next give gets it.
        const pRolled = stepTrade(pRolling, { e: 'committed' }, NOW);
        expect(pRolled.commands).toEqual([]);
        expect(sends(relay(broadcast, pRolled.state))[0]).toMatchObject({ k: 'take' });
    });

    it('partner committed and never meets the requester again: held, then Take them back after reclaimAfterDays', () => {
        const { r } = committed();
        const row = r.ledger;
        if (row === null) throw new Error('row expected');
        const tooSoon = NOW + BALANCE.trade.reclaimAfterDays * DAY - 1;
        expect(mayReclaim(row, tooSoon)).toBe(false);
        expect(stepTrade(r, { e: 'reclaim' }, tooSoon).commands).toEqual([]);
        const later = NOW + BALANCE.trade.reclaimAfterDays * DAY;
        expect(mayReclaim(row, later)).toBe(true);
        const reclaim = stepTrade(r, { e: 'reclaim' }, later);
        expect(reclaim.state.phase).toBe('reclaimed');
        expect(reclaim.commands).toEqual([
            { c: 'grant', grants: R_ROWS.map(([itemId, qty]) => ({ id: tradeRefundGrantId(ID, itemId), itemId, qty })) },
            { c: 'mark', id: ID, phase: 'reclaimed', settledAt: later },
        ]);
        // The partner had committed after all: its take grants nothing and is logged.
        const late = stepTrade(reclaim.state, recv({ k: 'take', id: ID, h: row.h, rk: P_KEY }), later + 1);
        expect(only(late, 'grant')).toEqual([]);
        expect(only(late, 'log')).toEqual([{ c: 'log', id: ID, note: 'take-after-reclaim' }]);
        expect(sends(late)).toEqual([{ k: 'fin', id: ID }]);
    });

    it('duplicate, reordered and replayed messages are answered from the row or ignored', () => {
        const { r, p, take } = committed();
        const settle = relay(take, r);
        expect(only(settle, 'grant')).toHaveLength(1);
        // The same take again: the same fin, and no second grant.
        const dup = relay(take, settle.state);
        expect(dup.commands).toEqual([{ c: 'send', to: 'sender', msg: { k: 'fin', id: ID } }]);
        // Pre-escrow traffic arriving after the commit changes nothing.
        for (const msg of [
            { k: 'offer', id: ID, rev: 99, rows: [['wood', 1]] },
            { k: 'ready', id: ID, h: 1, rk: P_KEY },
            { k: 'unready', id: ID },
            { k: 'cancel', id: ID },
            { k: 'ans', id: ID, r: 'accept' },
            { k: 'ask', id: ID, v: 1 },
        ] as TradeMessage[]) {
            expect(stepTrade(settle.state, recv(msg), NOW).commands).toEqual([]);
            expect(stepTrade(p, recv(msg), NOW).commands).toEqual([]);
            expect(stepTrade(r, recv(msg), NOW).commands).toEqual([]);
        }
        // A void after the settle refunds nothing.
        expect(stepTrade(settle.state, recv({ k: 'void', id: ID, rk: P_KEY }), NOW).commands).toEqual([]);
        // A cancel while escrowed does not unwind the escrow.
        expect(stepTrade(r, recv({ k: 'cancel', id: ID }), NOW).state.phase).toBe('escrowed');
        expect(stepTrade(r, { e: 'cancel' }, NOW).commands).toEqual([]);
    });

    it('a third party forging take or void is refused: wrong rk (or wrong h)', () => {
        const { r } = escrowed();
        const h = currentTermsHash(r) ?? 0;
        for (const msg of [
            { k: 'take', id: ID, h, rk: C_KEY },
            { k: 'void', id: ID, rk: C_KEY },
            { k: 'take', id: ID, h: h + 1, rk: P_KEY },
            { k: 'take', id: ID, h, rk: R_KEY },
        ] as TradeMessage[]) {
            const forged = stepTrade(r, recv(msg), NOW);
            expect(forged.state).toBe(r);
            expect(forged.commands).toEqual([]);
        }
        // A third party's own answer to a broadcast give carries its own key.
        expect(orphanGiveReply({ k: 'give', id: ID, h }, C_KEY)).toMatchObject({ msg: { rk: C_KEY } });
    });
});

describe('trade machine: refusals and the partner side of void', () => {
    it('an escrow the bag refuses refunds and cancels', () => {
        const { escrow } = bothReady();
        const refused = stepTrade(escrow.state, { e: 'escrowRefused' }, NOW);
        expect(refused.state.phase).toBe('refunded');
        expect(sends(refused)).toEqual([{ k: 'cancel', id: ID }]);
        expect(moves(refused)).toEqual([]);
    });

    it('a commit the bag refuses answers void, now and for every later give', () => {
        const { p, give } = escrowed();
        const commit = relay(give, p);
        const refused = stepTrade(commit.state, { e: 'commitRefused' }, NOW);
        expect(refused.state.phase).toBe('void');
        expect(sends(refused)).toEqual([{ k: 'void', id: ID, rk: P_KEY }]);
        expect(sends(relay(give, refused.state))).toEqual([{ k: 'void', id: ID, rk: P_KEY }]);
        if (refused.state.ledger === null) throw new Error('row expected');
        const restored = restoreTrade(refused.state.ledger, P_KEY, NOW);
        expect(sends(relay(give, restored))).toEqual([{ k: 'void', id: ID, rk: P_KEY }]);
    });

    it('a give on terms the partner no longer holds gets void, and the partner never commits that id', () => {
        const { p, give } = escrowed();
        // The partner changed its side after its Ready; the give crossed it.
        const swapped = stepTrade(p, { e: 'offer', rows: [['apple_red', 1]] }, NOW).state;
        const answer = relay(give, swapped);
        expect(moves(answer)).toEqual([]);
        expect(sends(answer)).toEqual([{ k: 'void', id: ID, rk: P_KEY }]);
        expect(answer.state.phase).toBe('void');
        expect(TRADE_FINAL_PHASES).toContain(answer.state.phase);
        // Even back on the old terms, Ready again, the same give is void.
        const back = stepTrade(answer.state, { e: 'offer', rows: P_ROWS }, NOW).state;
        const readyAgain = stepTrade(back, { e: 'ready' }, NOW).state;
        expect(moves(relay(give, readyAgain))).toEqual([]);
    });
});

describe('trade machine: two tabs of one install (Sentry PMD-ONLINE-AV)', () => {
    // Two tabs of one browser share the trade secret, so each derives the
    // SAME reply key for a trade id, and they share one save and one ledger.
    const sameInstall = (): { r: TradeState; p: TradeState } => opened(R_ROWS, P_ROWS, R_KEY);

    it('the partner Ready first: the requester hears its own key and calls it off instead of escrowing', () => {
        const { r, p } = sameInstall();
        const pReady = stepTrade(p, { e: 'ready' }, NOW);
        const heard = relay(pReady, r);
        expect(heard.state.phase).toBe('cancelled');
        expect(moves(heard)).toEqual([]);
        expect(sends(heard)).toEqual([{ k: 'cancel', id: ID }]);
        expect(relay(heard, pReady.state).state.phase).toBe('cancelled');
        // Its own Ready afterwards is not an escrow either.
        expect(moves(stepTrade(heard.state, { e: 'ready' }, NOW))).toEqual([]);
    });

    it('the requester Ready first: the partner calls it off, and a give that comes anyway is void', () => {
        const { r, p } = sameInstall();
        const rReady = stepTrade(r, { e: 'ready' }, NOW);
        expect(moves(rReady)).toEqual([]);
        const heard = relay(rReady, p);
        expect(heard.state.phase).toBe('cancelled');
        expect(sends(heard)).toEqual([{ k: 'cancel', id: ID }]);
        expect(relay(heard, rReady.state).state.phase).toBe('cancelled');
        // A tab on an older build escrows anyway and sends give: never a commit.
        const late = stepTrade(heard.state, recv({ k: 'give', id: ID, h: currentTermsHash(r) ?? 0 }), NOW);
        expect(moves(late)).toEqual([]);
        expect(sends(late)).toEqual([{ k: 'void', id: ID, rk: R_KEY }]);
    });

    it('two different installs are untouched by the check', () => {
        expect(bothReady().escrow.commands.map(c => c.c)).toContain('escrow');
    });
});

describe('trade ledger questions', () => {
    const row = (over: Partial<TradeLedgerRow>): TradeLedgerRow => ({
        id: ID, role: 'requester', phase: 'escrowed', h: 1, out: [], in: [], peerKey: P_KEY,
        peerName: '', peerSpecies: '', createdAt: NOW, settledAt: null, expectOut: {},
        ...over,
    } as TradeLedgerRow);

    it('maxPending open escrows refuse a new trade', () => {
        const open = Array.from({ length: BALANCE.trade.maxPending }, () => row({}));
        expect(mayOpenTrade(open.slice(1))).toBe(true);
        expect(mayOpenTrade(open)).toBe(false);
        expect(mayOpenTrade([...open.slice(1), row({ phase: 'done' }), row({ role: 'partner', phase: 'committed' })])).toBe(true);
    });

    it('keeps a partner tombstone tombstoneDays, and never an open escrow', () => {
        const keep = BALANCE.trade.tombstoneDays * DAY;
        expect(isExpiredTradeRow(row({ role: 'partner', phase: 'committed' }), NOW + keep - 1)).toBe(false);
        expect(isExpiredTradeRow(row({ role: 'partner', phase: 'committed' }), NOW + keep)).toBe(true);
        expect(isExpiredTradeRow(row({ role: 'partner', phase: 'committing' }), NOW + keep * 10)).toBe(false);
        expect(isExpiredTradeRow(row({}), NOW + keep * 10)).toBe(false);
        expect(isExpiredTradeRow(row({ phase: 'done', settledAt: NOW }), NOW + keep)).toBe(true);
    });
});

describe('deriveReplyKey', () => {
    it('is 11 base64url characters, stable per (secret, trade), different across either', async () => {
        const a = await deriveReplyKey('secret-a', ID);
        expect(a).toMatch(/^[A-Za-z0-9_-]{11}$/);
        expect(await deriveReplyKey('secret-a', ID)).toBe(a);
        expect(await deriveReplyKey('secret-b', ID)).not.toBe(a);
        expect(await deriveReplyKey('secret-a', mintTradeId(new Uint8Array(16)))).not.toBe(a);
        expect(mintTradeId()).toMatch(/^[A-Za-z0-9_-]{22}$/);
    });
});

// ─── the conservation property (doc 54 §4.3, last paragraph) ───

type Name = 'A' | 'B' | 'C';

interface Live {
    state: TradeState;
    /** The counterparty, or null for a machine rebuilt from a row. */
    peer: Name | null;
}

interface Client {
    name: Name;
    bag: Map<string, number>;
    /** Persisted: survives a reload. */
    ledger: Map<string, TradeLedgerRow>;
    grants: Set<string>;
    /** Live: a reload drops it. */
    live: Map<string, Live>;
    seen: Set<string>;
    epoch: number;
    online: boolean;
}

interface Packet {
    from: Name;
    fromEpoch: number;
    to: Name;
    toEpoch: number;
    msg: TradeMessage;
}

/** A deterministic 64-bit key per (client, trade), as `deriveReplyKey` would give. */
function keyOf(name: Name, id: string): string {
    const bytes = new Uint8Array(8);
    const view = new DataView(bytes.buffer);
    view.setUint32(0, hashString(`${name}:${id}`));
    view.setUint32(4, hashString(`${id}:${name}`));
    return toBase64Url(bytes);
}

const STOCK: Record<Exclude<Name, 'C'>, [string, number][]> = {
    A: [['oran_berry', 6], ['wood', 12], ['power_band', 2], ['apple_red', 4]],
    B: [['oran_berry', 3], ['clay', 9], ['sitrus_berry', 5], ['big_apple', 2]],
};

class World {
    readonly clients: Record<Name, Client>;
    readonly wire: Packet[] = [];
    readonly eaten = new Map<string, number>();
    readonly anomalies: string[] = [];
    readonly tradeIds = new Set<string>();
    /** Phase transitions taken, `role from → to`: what the schedule exercised. */
    readonly edges = new Map<string, number>();
    now = NOW;
    drop = 0;
    dup = 0;

    constructor(private readonly rng: () => number) {
        const client = (name: Name): Client => ({
            name, bag: new Map(name === 'C' ? [] : STOCK[name]), ledger: new Map(), grants: new Set(),
            live: new Map(), seen: new Set(), epoch: 0, online: true,
        });
        this.clients = { A: client('A'), B: client('B'), C: client('C') };
    }

    // ── the session around the machine ──

    step(c: Client, id: string, event: TradeEvent, sender: Packet | null): void {
        const live = c.live.get(id);
        if (!live) return;
        const next = stepTrade(live.state, event, this.now);
        if (next.state.phase !== live.state.phase) {
            const edge = `${live.state.role} ${live.state.phase} → ${next.state.phase}`;
            this.edges.set(edge, (this.edges.get(edge) ?? 0) + 1);
        }
        live.state = next.state;
        for (const cmd of next.commands) this.exec(c, live, cmd, sender);
    }

    exec(c: Client, live: Live, cmd: TradeCommand, sender: Packet | null): void {
        const id = live.state.id;
        switch (cmd.c) {
            case 'send':
                if (cmd.to === 'sender') {
                    if (!sender) throw new Error(`${c.name}: a reply with no sender (${cmd.msg.k})`);
                    this.post(c, sender.from, sender.fromEpoch, cmd.msg);
                } else if (cmd.to === 'peer') {
                    if (live.peer === null) throw new Error(`${c.name}: 'peer' from a restored machine (${cmd.msg.k})`);
                    this.post(c, live.peer, this.clients[live.peer].epoch, cmd.msg);
                } else {
                    for (const other of this.others(c)) this.post(c, other.name, other.epoch, cmd.msg);
                }
                return;
            case 'escrow': {
                const ok = this.has(c, cmd.row.out);
                if (ok) this.take(c, cmd.row.out);
                c.ledger.set(id, { ...cmd.row, phase: ok ? 'escrowed' : 'refunded', expectOut: {} });
                this.step(c, id, { e: ok ? 'escrowed' : 'escrowRefused' }, sender);
                return;
            }
            case 'commit': {
                const ok = this.has(c, cmd.row.out);
                if (ok) {
                    this.take(c, cmd.row.out);
                    this.grant(c, cmd.grants);
                }
                c.ledger.set(id, { ...cmd.row, phase: ok ? 'committed' : 'void', expectOut: {} });
                this.step(c, id, { e: ok ? 'committed' : 'commitRefused' }, sender);
                return;
            }
            case 'grant':
                this.grant(c, cmd.grants);
                return;
            case 'mark': {
                const row = c.ledger.get(cmd.id);
                if (!row) throw new Error(`${c.name}: mark with no row`);
                c.ledger.set(cmd.id, { ...row, phase: cmd.phase, settledAt: cmd.settledAt } as TradeLedgerRow);
                return;
            }
            case 'log':
                this.anomalies.push(`${c.name} ${cmd.id} ${cmd.note}`);
                return;
        }
    }

    deliver(p: Packet): void {
        const c = this.clients[p.to];
        const from = this.clients[p.from];
        // A reload is a new peer id and a new connection: what was in flight to or from the old one is gone.
        if (!c.online || c.epoch !== p.toEpoch || from.epoch !== p.fromEpoch) return;
        const { msg } = p;
        if (c.name === 'C') {
            // The third party hears every broadcast give and tries both forgeries with its own key.
            if (msg.k === 'give') {
                this.post(c, p.from, p.fromEpoch, { k: 'void', id: msg.id, rk: keyOf('C', msg.id) });
                this.post(c, p.from, p.fromEpoch, { k: 'take', id: msg.id, h: msg.h, rk: keyOf('C', msg.id) });
            }
            return;
        }
        if (!c.live.has(msg.id)) {
            const row = c.ledger.get(msg.id);
            if (row) {
                c.live.set(msg.id, { state: restoreTrade(row, keyOf(c.name, msg.id), this.now), peer: null });
            } else if (msg.k === 'ask') {
                if (c.seen.has(msg.id)) return;
                c.seen.add(msg.id);
                if (this.busy(c)) {
                    this.post(c, p.from, p.fromEpoch, { k: 'ans', id: msg.id, r: 'busy' });
                    return;
                }
                c.live.set(msg.id, {
                    state: receiveTrade({ id: msg.id, myKey: keyOf(c.name, msg.id), peer: R_PEER, room: ROOM, now: this.now }),
                    peer: p.from,
                });
                return;
            } else if (msg.k === 'give') {
                const reply = orphanGiveReply(msg, keyOf(c.name, msg.id));
                if (reply.c === 'send') this.post(c, p.from, p.fromEpoch, reply.msg);
                return;
            } else {
                return;
            }
        }
        this.step(c, msg.id, recv(msg), p);
    }

    post(from: Client, to: Name, toEpoch: number, msg: TradeMessage): void {
        if (this.rng() < this.drop) return;
        const packet = { from: from.name, fromEpoch: from.epoch, to, toEpoch, msg };
        this.wire.push(packet);
        if (this.rng() < this.dup) this.wire.push(packet);
    }

    // ── the players ──

    startTrade(c: Client): void {
        const peer = c.name === 'A' ? this.clients.B : this.clients.A;
        if (!c.online || !peer.online || this.busy(c) || !mayOpenTrade([...c.ledger.values()])) return;
        const bytes = new Uint8Array(16).map(() => Math.floor(this.rng() * 256));
        const id = mintTradeId(bytes);
        this.tradeIds.add(id);
        c.seen.add(id);
        const opened = openTrade({ id, myKey: keyOf(c.name, id), peer: P_PEER, room: ROOM, now: this.now });
        const live: Live = { state: opened.state, peer: peer.name };
        c.live.set(id, live);
        for (const cmd of opened.commands) this.exec(c, live, cmd, null);
    }

    play(c: Client): void {
        if (!c.online) return;
        const negotiating = [...c.live.values()].filter(l => ['asked', 'open'].includes(l.state.phase));
        if (negotiating.length === 0) {
            // Rarely both at once: two crossing asks each answer the other `busy`.
            if (this.rng() < 0.2) this.startTrade(c);
            return;
        }
        const { state } = negotiating[Math.floor(this.rng() * negotiating.length)];
        const roll = this.rng();
        // Mostly what a player does — put something down, then press Ready —
        // with enough second thoughts to cross every message with a change.
        let event: TradeEvent;
        if (state.phase === 'asked') event = roll < 0.9 ? { e: 'accept' } : { e: 'decline' };
        else if (state.neg?.myRev === 0 && roll < 0.8) event = { e: 'offer', rows: this.pickRows(c) };
        else if (roll < 0.12) event = { e: 'offer', rows: this.pickRows(c) };
        else if (roll < 0.88) event = { e: 'ready' };
        else if (roll < 0.96) event = { e: 'unready' };
        else event = { e: 'cancel' };
        this.step(c, state.id, event, null);
    }

    pickRows(c: Client): TradeRow[] {
        const stock = [...c.bag.entries()].filter(([, qty]) => qty > 0);
        const rows: TradeRow[] = [];
        for (const [itemId, qty] of stock) {
            if (this.rng() < 0.4) rows.push([itemId, 1 + Math.floor(this.rng() * Math.min(qty, 4))]);
        }
        return rows;
    }

    eat(c: Client): void {
        const stock = [...c.bag.entries()].filter(([, qty]) => qty > 0);
        if (stock.length === 0) return;
        const [itemId] = stock[Math.floor(this.rng() * stock.length)];
        c.bag.set(itemId, (c.bag.get(itemId) ?? 0) - 1);
        this.eaten.set(itemId, (this.eaten.get(itemId) ?? 0) + 1);
    }

    leave(c: Client): void {
        if (!c.online || c.name === 'C') return;
        c.online = false;
        c.live.clear();
        c.seen.clear();
        c.epoch++;
        for (const other of this.others(c)) {
            for (const [id, live] of other.live) if (live.peer === c.name) this.step(other, id, { e: 'peerLeft' }, null);
        }
    }

    join(c: Client): void {
        if (c.online) return;
        c.online = true;
        // Boot: every open escrow comes back from its row and resends.
        for (const row of c.ledger.values()) {
            if (row.role === 'requester' && row.phase === 'escrowed') {
                c.live.set(row.id, { state: restoreTrade(row, keyOf(c.name, row.id), this.now), peer: null });
            }
        }
        for (const client of Object.values(this.clients)) {
            if (!client.online) continue;
            for (const id of [...client.live.keys()]) this.step(client, id, { e: 'peerJoined' }, null);
        }
    }

    tick(ms: number): void {
        this.now += ms;
        for (const c of Object.values(this.clients)) {
            if (!c.online) continue;
            for (const id of [...c.live.keys()]) this.step(c, id, { e: 'tick' }, null);
        }
    }

    /** The session may forget a finished machine at any time; its row (or `orphanGiveReply`) answers instead. */
    forget(c: Client): void {
        for (const [id, live] of c.live) {
            if (TRADE_FINAL_PHASES.includes(live.state.phase) || live.state.phase === 'committed') c.live.delete(id);
        }
    }

    // ── bookkeeping ──

    negotiating(live: Live): boolean {
        return ['asking', 'asked', 'open'].includes(live.state.phase);
    }

    busy(c: Client): boolean {
        return [...c.live.values()].some(l => this.negotiating(l));
    }

    others(c: Client): Client[] {
        return Object.values(this.clients).filter(o => o !== c && o.online);
    }

    has(c: Client, rows: readonly TradeRow[]): boolean {
        return rows.every(([itemId, qty]) => (c.bag.get(itemId) ?? 0) >= qty);
    }

    take(c: Client, rows: readonly TradeRow[]): void {
        for (const [itemId, qty] of rows) c.bag.set(itemId, (c.bag.get(itemId) ?? 0) - qty);
    }

    grant(c: Client, grants: readonly { id: string; itemId: string; qty: number }[]): void {
        for (const g of grants) {
            if (c.grants.has(g.id)) continue;
            c.grants.add(g.id);
            c.bag.set(g.itemId, (c.bag.get(g.itemId) ?? 0) + g.qty);
        }
    }

    /** Requester row and partner row for every trade that wrote one. */
    pairs(): { id: string; req: TradeLedgerRow | undefined; par: TradeLedgerRow | undefined }[] {
        const ids = new Set([...this.clients.A.ledger.keys(), ...this.clients.B.ledger.keys()]);
        return [...ids].map(id => {
            const rows = [this.clients.A.ledger.get(id), this.clients.B.ledger.get(id)].filter(r => r !== undefined);
            return { id, req: rows.find(r => r.role === 'requester'), par: rows.find(r => r.role === 'partner') };
        });
    }

    /**
     * Every item, wherever it is: both bags, what was eaten, and what is in
     * flight. In flight is read off BOTH ledgers: an open escrow whose partner
     * has not committed holds the requester's side; once the partner has
     * committed, the requester's side is already in the partner's bag and it
     * is the PARTNER's side that is owed.
     */
    census(): Record<string, number> {
        const total = new Map<string, number>();
        const add = (itemId: string, qty: number): void => {
            total.set(itemId, (total.get(itemId) ?? 0) + qty);
        };
        for (const c of [this.clients.A, this.clients.B]) for (const [itemId, qty] of c.bag) add(itemId, qty);
        for (const [itemId, qty] of this.eaten) add(itemId, qty);
        for (const { id, req, par } of this.pairs()) {
            if (par && !req) throw new Error(`${id}: a partner row with no requester row`);
            if (req?.phase !== 'escrowed') continue;
            const partnerCommitted = par !== undefined && (par.phase === 'committed' || par.phase === 'done');
            for (const [itemId, qty] of partnerCommitted ? par.out : req.out) add(itemId, qty);
        }
        return Object.fromEntries([...total].filter(([, qty]) => qty !== 0).sort());
    }
}

function runSchedule(seed: number): { world: World; held: number } {
    const rng = mulberry32(seed);
    const world = new World(rng);
    const initial = world.census();
    // census() returns sorted entries, so its JSON is a canonical form: the
    // per-step check below compares that string and only builds a vitest
    // assertion on a mismatch. 150 seeds x 800 steps of `toEqual` cost ~2s,
    // over the 5s default on the slower CI runner (bump run 37270315547);
    // the check itself is unchanged and fails with the same message.
    const initialKey = JSON.stringify(initial);
    world.drop = 0.08;
    world.dup = 0.08;
    const players = [world.clients.A, world.clients.B];
    const pickPlayer = (): Client => players[Math.floor(rng() * 2)];

    for (let i = 0; i < 800; i++) {
        const roll = rng();
        if (roll < 0.4 && world.wire.length > 0) {
            // Reorder: any packet in flight may land next.
            const [packet] = world.wire.splice(Math.floor(rng() * world.wire.length), 1);
            world.deliver(packet);
        } else if (roll < 0.58) {
            world.tick(rng() < 0.05 ? 70_000 : Math.floor(rng() * 4_000));
        } else if (roll < 0.94) {
            world.play(pickPlayer());
        } else if (roll < 0.96) {
            world.eat(pickPlayer());
        } else if (roll < 0.975) {
            const c = pickPlayer();
            // A reload: gone and straight back with a new peer id.
            world.leave(c);
            world.join(c);
        } else if (roll < 0.985) {
            const c = pickPlayer();
            if (c.online) world.leave(c);
            else world.join(c);
        } else {
            world.forget(pickPlayer());
        }
        const census = world.census();
        if (JSON.stringify(census) !== initialKey) expect(census, `seed ${seed} step ${i}`).toEqual(initial);
    }

    // Mid-chaos, every trade that moved anything is settled or held: an open
    // escrow, which the heal below must resolve.
    let held = 0;
    for (const { id, req, par } of world.pairs()) {
        if (req?.phase === 'escrowed') held++;
        expect(['escrowed', 'done', 'refunded'], `${seed} ${id} requester`).toContain(req?.phase);
        if (par) expect(['committed', 'done', 'void'], `${seed} ${id} partner`).toContain(par.phase);
    }

    // Heal: everyone back, a clean (still reordering) wire, every open table
    // walked away from — including one a late `ask` opens mid-heal.
    world.drop = 0;
    world.dup = 0;
    for (const c of players) world.join(c);
    for (let round = 0; round < 400; round++) {
        for (const c of players) {
            for (const [id, live] of [...c.live]) {
                if (world.negotiating(live)) world.step(c, id, { e: 'cancel' }, null);
            }
        }
        while (world.wire.length > 0) {
            const [packet] = world.wire.splice(Math.floor(rng() * world.wire.length), 1);
            world.deliver(packet);
        }
        const unsettled = world.pairs().some(({ req }) => req?.phase === 'escrowed') ||
            players.some(c => [...c.live.values()].some(l => world.negotiating(l)));
        if (!unsettled) break;
        world.tick(INTENT_RESEND_INTERVAL_MS);
    }

    expect(world.census(), `seed ${seed} healed`).toEqual(initial);
    expect(world.anomalies, `seed ${seed}`).toEqual([]);
    for (const { id, req, par } of world.pairs()) {
        const at = `seed ${seed} trade ${id}`;
        if (req?.phase === 'done') {
            expect(['committed', 'done'], at).toContain(par?.phase);
        } else {
            expect(req?.phase, at).toBe('refunded');
            if (par) expect(par.phase, at).toBe('void');
        }
    }
    for (const c of players) {
        for (const live of c.live.values()) {
            expect([...TRADE_FINAL_PHASES, 'committed'], `seed ${seed} ${c.name} live`).toContain(live.state.phase);
        }
    }
    return { world, held };
}

describe('trade machine: conservation over a lossy wire', () => {
    // 150 seeded schedules, 25 to a test. Each seed's invariants are checked
    // inside `runSchedule` and do not depend on any other seed, so the split
    // changes nothing that is asserted. As ONE test the 150 shared one 5 s
    // budget and went over it whenever a full-suite run kept the box busy
    // (2026-10-05 on the CI runner, 2026-10-06 here); a sixth of the work
    // per test has room to spare, and no budget was raised.
    const SEEDS = 150;
    const PER_TEST = 25;
    // Each seed runs once, whichever test asks first: the census below reads
    // every seed's run, and must not depend on the seed tests having run
    // before it (`--sequence.shuffle` puts it first; 2026-10-13).
    const runs = new Map<number, ReturnType<typeof runSchedule>>();
    const scheduled = (seed: number) => {
        let run = runs.get(seed);
        if (!run) {
            run = runSchedule(seed);
            runs.set(seed, run);
        }
        return run;
    };

    for (let first = 1; first <= SEEDS; first += PER_TEST) {
        const last = Math.min(SEEDS, first + PER_TEST - 1);
        it(`seeds ${first}–${last}: no seed creates or destroys an item, and every trade resolves`, () => {
            for (let seed = first; seed <= last; seed++) scheduled(seed);
            // 25 lossy-wire schedules per test: over 20 s on a loaded gate
            // runner (bump 50440538412 timed out here), so a minute each.
        }, 60_000);
    }

    it('the schedules still reach every way a commit can end', () => {
        const edges = new Map<string, number>();
        let held = 0;
        for (let seed = 1; seed <= SEEDS; seed++) {
            const run = scheduled(seed);
            held += run.held;
            for (const [edge, n] of run.world.edges) edges.set(edge, (edges.get(edge) ?? 0) + n);
        }
        expect(runs.size).toBe(SEEDS);
        // The schedules are worth something only if they keep reaching every
        // way a commit can end. Measured 2026-10-05: 127 settles, 54 refunds
        // on void, 18 voids on a crossed give, 3 refused commits.
        expect(edges.get('requester escrowed → done')).toBeGreaterThan(50);
        expect(edges.get('requester escrowed → refunded')).toBeGreaterThan(20);
        expect(edges.get('partner open → void')).toBeGreaterThan(5);
        expect(edges.get('partner committing → void')).toBeGreaterThan(0);
        expect(edges.get('partner committed → done')).toBeGreaterThan(50);
        expect(held).toBeGreaterThan(0);
    });
});

describe('trade machine: the daily limit on goods from others (doc 100 §4.8)', () => {
    /** Both at the table, with this much room each; the partner may be a build that never says. */
    function table(rRoom: number, pRoom: number, partnerSays = true): { r: TradeState; p: TradeState } {
        const ask = openTrade({ id: ID, myKey: R_KEY, peer: P_PEER, room: rRoom, now: NOW });
        const heard = sends(ask)[0] as Extract<TradeMessage, { k: 'ask' }>;
        const asked = receiveTrade({ id: ID, myKey: P_KEY, peer: R_PEER, room: pRoom, now: NOW }, heard.room ?? null);
        const ans = stepTrade(asked, { e: 'accept' }, NOW);
        const msg = { ...sends(ans)[0] } as Extract<TradeMessage, { k: 'ans' }>;
        if (!partnerSays) delete msg.room;
        return { r: stepTrade(ask.state, recv(msg), NOW).state, p: ans.state };
    }
    /** The partner puts `rows` down; both sides after it. */
    function partnerOffers(t: { r: TradeState; p: TradeState }, rows: TradeRow[]): { r: TradeState; p: TradeState } {
        const offer = stepTrade(t.p, { e: 'offer', rows }, NOW);
        return { r: relay(offer, t.r).state, p: offer.state };
    }
    const readySent = (s: TradeState) => sends(stepTrade(s, { e: 'ready' }, NOW)).map(msg => msg.k);

    it('says why on both screens, and neither Ready goes out, while one side would take in too much', () => {
        const { r, p } = partnerOffers(table(4, ROOM), [['oran_berry', 3], ['apple_red', 2]]);
        expect(tradeView(r).overLimit).toEqual({ side: 'mine', items: 5, room: 4 });
        expect(tradeView(p).overLimit).toEqual({ side: 'theirs', items: 5, room: 4 });
        expect(readySent(r)).toEqual([]);
        expect(readySent(p)).toEqual([]);
    });

    it('lets both press Ready again once the offer fits, to the last item', () => {
        const over = partnerOffers(table(4, ROOM), [['oran_berry', 5]]);
        const { r, p } = partnerOffers(over, [['oran_berry', 4]]);
        expect(tradeView(r).overLimit).toBeNull();
        expect(tradeView(p).overLimit).toBeNull();
        expect(readySent(r)).toEqual(['ready']);
        expect(readySent(p)).toEqual(['ready']);
    });

    it('still lets a player with no room give things away', () => {
        const t = table(0, ROOM);
        const offer = stepTrade(t.r, { e: 'offer', rows: [['oran_berry', 9]] }, NOW);
        expect(tradeView(offer.state).overLimit).toBeNull();
        expect(readySent(offer.state)).toEqual(['ready']);
    });

    it('holds my own Ready whatever the other build says: no word from it changes my room', () => {
        const { r } = partnerOffers(table(2, ROOM, false), [['oran_berry', 3]]);
        expect(tradeView(r).overLimit).toEqual({ side: 'mine', items: 3, room: 2 });
        expect(readySent(r)).toEqual([]);
        const forged = stepTrade(r, recv({ k: 'offer', id: ID, rev: 9, rows: [['oran_berry', 3]], room: 50 }), NOW);
        expect(readySent(forged.state)).toEqual([]);
    });

    it('never commits on a give for terms I could not press Ready on', () => {
        const t = table(ROOM, 1);
        const offer = stepTrade(t.r, { e: 'offer', rows: [['oran_berry', 2]] }, NOW);
        const p = relay(offer, t.p).state;
        const give = stepTrade(p, recv({ k: 'give', id: ID, h: currentTermsHash(p)! }), NOW);
        expect(moves(give)).toEqual([]);
        expect(sends(give).map(msg => msg.k)).toEqual(['void']);
    });

    it('follows my room as it moves', () => {
        const { r } = partnerOffers(table(5, ROOM), [['oran_berry', 5]]);
        expect(tradeView(r).overLimit).toBeNull();
        expect(readySent(stepTrade(r, { e: 'room', room: 4 }, NOW).state)).toEqual([]);
    });
});

describe('furniture of the packs’ home on the table (doc 54 §12)', () => {
    beforeEach(() => usePacks());
    afterEach(() => usePacks(false));
    const CHAIR: TradeRow[] = [['pack:1/R1_Chair_1', 1]];

    /** Both sides open; `r` and `p`: whether each one's game trades furniture. */
    function pair(r: boolean, p: boolean): { r: TradeState; p: TradeState } {
        const ask = openTrade({ id: ID, myKey: R_KEY, peer: P_PEER, room: ROOM, now: NOW, furniture: r });
        const [msg] = sends(ask);
        const partner = receiveTrade({ id: ID, myKey: P_KEY, peer: R_PEER, room: ROOM, now: NOW, furniture: p }, ROOM, msg.k === 'ask' && msg.pf === 1);
        const ans = stepTrade(partner, { e: 'accept' }, NOW);
        return { r: relay(ans, ask.state).state, p: ans.state };
    }
    const offered = (state: TradeState): readonly TradeRow[] => tradeView(stepTrade(state, { e: 'offer', rows: CHAIR }, NOW).state).mine;

    it('goes on the table only when both games know it, and each side sees which does not', () => {
        const both = pair(true, true);
        expect([offered(both.r), offered(both.p)]).toEqual([CHAIR, CHAIR]);
        const old = pair(true, false);
        expect([offered(old.r), offered(old.p)]).toEqual([[], []]);
        expect([tradeView(old.r).furniture, tradeView(old.p).furniture]).toEqual(['theirs', 'mine']);
        const asker = pair(false, true);
        expect([tradeView(asker.r).furniture, tradeView(asker.p).furniture]).toEqual(['mine', 'theirs']);
        expect(offered(asker.p)).toEqual([]);
    });

    it('is not Ready for furniture that cannot come home, until the other side changes its offer', () => {
        const { r } = pair(true, true);
        const theirs = stepTrade(r, recv({ k: 'offer', id: ID, rev: 1, rows: CHAIR }), NOW).state;
        const stopped = stepTrade(theirs, { e: 'stop', stop: 'full' }, NOW).state;
        expect(tradeView(stopped).stop).toBe('full');
        expect(tradeView(stepTrade(stopped, { e: 'ready' }, NOW).state).myReady).toBe(false);
        const changed = stepTrade(stopped, recv({ k: 'offer', id: ID, rev: 2, rows: [['oran_berry', 1]] }), NOW).state;
        expect(tradeView(changed).stop).toBeNull();
        expect(tradeView(stepTrade(changed, { e: 'ready' }, NOW).state).myReady).toBe(true);
    });
});
