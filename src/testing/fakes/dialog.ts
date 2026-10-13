import { of, type Observable } from 'rxjs';
import { vi, type Mock } from 'vitest';

/** What `open` hands back: a ref that has already closed with nothing. */
export interface FakeDialogRef {
    closed: Observable<unknown>;
    close: Mock<(result?: unknown) => void>;
}

/**
 * A `DialogService` with no CDK behind it, for a spec whose subject only
 * OPENS dialogs or asks whether one is up. Provide it with
 * `{ provide: DialogService, useValue: fakeDialogService() }`.
 *
 * The defaults are "no dialog is open": nothing drives input, nothing was
 * handled, a confirm is declined and an opened dialog closes at once with no
 * result. Every method is a `vi.fn`, so a spec asserts on the calls and
 * overrides only what its case needs:
 * `fakeDialogService({ confirm: vi.fn(async () => true) })`.
 *
 * A spec that exercises the dialog layer itself (focus walking, input
 * claims, pad routing) wants the real service — this is not that.
 */
export interface FakeDialogService {
    open: Mock<(component: unknown, config?: unknown, options?: unknown) => FakeDialogRef>;
    confirm: Mock<(data: unknown, config?: unknown) => Promise<boolean>>;
    closeAll: Mock<() => void>;
    hasOpenDialogs: Mock<() => boolean>;
    holdModal: Mock<() => () => void>;
    claimInput: Mock<(claim: unknown) => () => void>;
    handledPadPress: Mock<(event: object) => boolean>;
    drivesInput: Mock<(element: Element | null) => boolean>;
    inputPane: Mock<() => HTMLElement | null>;
    walkFocus: Mock<(direction: 1 | -1) => void>;
}

export function fakeDialogService(overrides: Partial<FakeDialogService> = {}): FakeDialogService {
    return {
        open: vi.fn(() => ({ closed: of(undefined), close: vi.fn() })),
        confirm: vi.fn(async () => false),
        closeAll: vi.fn(),
        hasOpenDialogs: vi.fn(() => false),
        holdModal: vi.fn(() => () => undefined),
        claimInput: vi.fn(() => () => undefined),
        handledPadPress: vi.fn(() => false),
        drivesInput: vi.fn(() => false),
        inputPane: vi.fn(() => null),
        walkFocus: vi.fn(),
        ...overrides,
    };
}
