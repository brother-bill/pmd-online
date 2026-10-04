import { describe, expect, it } from 'vitest';
import { appliedCandidateType } from './observed-peer-connection';

/** A remote candidate line as a browser writes it, the address and port in it. */
const line = (address: string, type: string, tail = ''): RTCIceCandidateInit => ({
    candidate: `candidate:842163049 1 udp 2122260223 ${address} 54321 typ ${type}${tail}`,
    sdpMid: '0',
    sdpMLineIndex: 0,
    usernameFragment: 'SNTLufrag',
});

describe('appliedCandidateType', () => {
    it('reads the type after `typ`, whatever follows it', () => {
        expect(appliedCandidateType(line('198.51.100.9', 'host'))).toBe('host');
        expect(appliedCandidateType(line('203.0.113.77', 'srflx', ' raddr 198.51.100.9 rport 3478 generation 0'))).toBe('srflx');
        expect(appliedCandidateType(line('203.0.113.77', 'prflx'))).toBe('prflx');
        expect(appliedCandidateType(line('203.0.113.77', 'relay', ' raddr 0.0.0.0 rport 0'))).toBe('relay');
        expect(appliedCandidateType({ candidate: 'candidate:1 1 tcp 1518280447 2001:db8::1 9 typ host tcptype active' })).toBe('host');
    });

    it('names a host behind an mDNS `.local` name `mdns`, in either case', () => {
        expect(appliedCandidateType(line('6f1c2a4e-5b3d-4c1e-9a7f-0123456789ab.local', 'host'))).toBe('mdns');
        expect(appliedCandidateType(line('6F1C2A4E-5B3D-4C1E-9A7F-0123456789AB.LOCAL', 'host'))).toBe('mdns');
        // Only a host is an mDNS host: a reflexive candidate's `.local` is its related address, never its own.
        expect(appliedCandidateType(line('203.0.113.77', 'srflx', ' raddr x.local rport 0'))).toBe('srflx');
    });

    it('counts nothing for an end-of-candidates marker or a line with no known type', () => {
        expect(appliedCandidateType(null)).toBeNull();
        expect(appliedCandidateType(undefined)).toBeNull();
        expect(appliedCandidateType({})).toBeNull();
        expect(appliedCandidateType({ candidate: '', sdpMid: '0' })).toBeNull();
        expect(appliedCandidateType({ candidate: 'candidate:1 1 udp 1 203.0.113.77 54321' })).toBeNull();
        expect(appliedCandidateType({ candidate: 'candidate:1 1 udp 1 203.0.113.77 54321 typ' })).toBeNull();
        expect(appliedCandidateType(line('203.0.113.77', 'bogus'))).toBeNull();
    });
});
