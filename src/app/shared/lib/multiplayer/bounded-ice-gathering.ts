/**
 * A cap on how long a party offer or answer waits for its candidates.
 *
 * The party room does not trickle ICE (`trickleIce: false` in
 * `PartySessionService`'s join config; e2e/network/README.md, "Why rtt-150
 * could end on two pairs"): each offer and answer carries the candidates
 * gathered for it. Trystero 0.26 sends one once a relay candidate is in and
 * 150 ms pass without another, or once gathering ends, or after 15 s
 * (`iceTimeout` in its `peer.ts`, not configurable). Production's TURN is
 * `turn:...:3478` over UDP and TCP and nothing on 443, so on a network that
 * blocks 3478 no relay candidate ever comes, gathering runs on until the
 * browser gives up on the allocation, and every offer and answer would wait
 * the whole 15 s.
 *
 * So `joinRoom` is handed this subclass (inside its `rtcPolyfill`): on each
 * `setLocalDescription` it starts a timer, and if gathering has not ended
 * when the timer fires it dispatches the end-of-candidates event, an
 * `icecandidate` with a null candidate, which is what Trystero's wait
 * listens for. Trystero then sends the description with what has been
 * gathered (host and srflx, typically). A gathering that ends sooner, or a
 * relay candidate that settles sooner, sends sooner, as before.
 */
export function boundIceGathering(base: typeof RTCPeerConnection, capMs: number): typeof RTCPeerConnection {
    return class BoundedGatheringPeerConnection extends base {
        private gatheringCap: ReturnType<typeof setTimeout> | undefined;

        constructor(configuration?: RTCConfiguration) {
            super(configuration);
            this.addEventListener('icegatheringstatechange', () => {
                if (this.iceGatheringState === 'complete') this.clearGatheringCap();
            });
        }

        override setLocalDescription(description?: RTCLocalSessionDescriptionInit): Promise<void> {
            const set = description === undefined ? super.setLocalDescription() : super.setLocalDescription(description);
            if (description?.type !== 'rollback') this.startGatheringCap();
            return set;
        }

        override close(): void {
            this.clearGatheringCap();
            super.close();
        }

        private startGatheringCap(): void {
            this.clearGatheringCap();
            this.gatheringCap = setTimeout(() => {
                this.gatheringCap = undefined;
                if (this.iceGatheringState === 'complete' || this.signalingState === 'closed') return;
                this.dispatchEvent(endOfCandidates());
            }, capMs);
        }

        private clearGatheringCap(): void {
            if (this.gatheringCap !== undefined) clearTimeout(this.gatheringCap);
            this.gatheringCap = undefined;
        }
    };
}

/** `icecandidate` with a null candidate: the browser's own "gathering is over". */
function endOfCandidates(): Event {
    if (typeof RTCPeerConnectionIceEvent === 'function') return new RTCPeerConnectionIceEvent('icecandidate', { candidate: null });
    return Object.assign(new Event('icecandidate'), { candidate: null });
}
