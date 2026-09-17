import { vi, type Mock } from 'vitest';

// A single object across setup-file re-evaluations in Angular's shared worker.
// Both an already-loaded PartySession chunk and the next spec must configure
// and call the SAME joinRoom function.
export const trysteroModuleMock: { joinRoom: Mock; selfId: string } = {
    joinRoom: vi.fn(),
    selfId: 'self',
};
