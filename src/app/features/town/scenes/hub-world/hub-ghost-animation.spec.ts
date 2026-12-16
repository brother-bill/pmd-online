import { BALANCE } from '../../../../shared/config/balance.config';
import { playHubGhostMove, showHubGhostNow, updateHubGhostAnimation } from './hub-ghost-animation';
import type { HubGhostAnimation } from './hub-ghost-animation';

function ghost(): HubGhostAnimation {
    return {
        driver: {
            resolveAttackAnim: vi.fn(() => 'Attack'),
            playAttack: vi.fn(), playNamed: vi.fn(), playWalk: vi.fn(), setIdle: vi.fn(),
        },
        direction: 'left', walking: true, flourishUntil: 0,
    };
}

describe('hub ghost move animations', () => {
    it('plays while stale presence still says walking and survives subsequent idle/facing reports', () => {
        const peer = ghost();
        playHubGhostMove(peer, 'Tackle', 100);
        expect(peer.driver.playAttack).toHaveBeenCalledWith('left');
        updateHubGhostAnimation(peer, true, 'right', 101);
        updateHubGhostAnimation(peer, false, 'down', 102);
        expect(peer.driver.playWalk).not.toHaveBeenCalled();
        expect(peer.driver.setIdle).not.toHaveBeenCalled();
        updateHubGhostAnimation(peer, false, 'down', 100 + BALANCE.hubMoveFlourishHoldMs);
        expect(peer.driver.setIdle).toHaveBeenCalledWith('down');
        expect(peer.direction).toBe('down');
        expect(peer.walking).toBe(false);
    });

    it('resumes walking after the hold even when the old walking flag is still true', () => {
        const peer = ghost();
        playHubGhostMove(peer, 'Tackle', 100);
        updateHubGhostAnimation(peer, true, 'left', 100 + BALANCE.hubMoveFlourishHoldMs);
        expect(peer.driver.playWalk).toHaveBeenCalledExactlyOnceWith('left');
    });

    it('a second named move gets its full hold without an older timer cancelling it', () => {
        const peer = ghost();
        vi.mocked(peer.driver.resolveAttackAnim).mockReturnValue('SpAttack');
        playHubGhostMove(peer, 'Ember', 100);
        playHubGhostMove(peer, 'Ember', 200);
        expect(peer.driver.playNamed).toHaveBeenCalledWith('SpAttack', 'left');
        updateHubGhostAnimation(peer, false, 'left', 100 + BALANCE.hubMoveFlourishHoldMs);
        expect(peer.driver.setIdle).not.toHaveBeenCalled();
        updateHubGhostAnimation(peer, false, 'left', 200 + BALANCE.hubMoveFlourishHoldMs);
        expect(peer.driver.setIdle).toHaveBeenCalledExactlyOnceWith('left');
    });

    it('a ghost back in view replays its walk or idle even when nothing changed, and drops a stale flourish', () => {
        const peer = ghost();
        peer.flourishUntil = 10_000;
        showHubGhostNow(peer, true, 'left');
        expect(peer.driver.playWalk).toHaveBeenCalledExactlyOnceWith('left');
        expect(peer.flourishUntil).toBe(0);
        showHubGhostNow(peer, false, 'up');
        expect(peer.driver.setIdle).toHaveBeenCalledExactlyOnceWith('up');
        expect(peer).toMatchObject({ walking: false, direction: 'up' });
    });
});
