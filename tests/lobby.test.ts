import { describe, expect, it } from 'vitest';
import { Lobby, MemoryStore, eloDelta, type Conn } from '../server/lobby';

function conn(id: string) {
  const inbox: any[] = [];
  const c: Conn = { id, send: (m) => inbox.push(JSON.parse(m)) };
  return { c, inbox };
}

describe('lobby', () => {
  it('pairs two players, relays messages and applies Elo', async () => {
    const lobby = new Lobby(new MemoryStore(), 50);
    const a = conn('a');
    const b = conn('b');
    await lobby.onMessage(a.c, JSON.stringify({ t: 'join', id: 'player-aaaaaa', name: 'Ann' }));
    expect(a.inbox[0].t).toBe('queued');
    await lobby.onMessage(b.c, JSON.stringify({ t: 'join', id: 'player-bbbbbb', name: 'Bob' }));
    expect(a.inbox[1]).toMatchObject({ t: 'matched', role: 'host' });
    expect(b.inbox[0]).toMatchObject({ t: 'matched', role: 'guest', opp: { name: 'Ann' } });
    await lobby.onMessage(a.c, JSON.stringify({ t: 'relay', d: { hello: 1 } }));
    expect(b.inbox[1]).toEqual({ t: 'relay', d: { hello: 1 } });
    // host wins: host reports winner 0, guest reports winner 1 (from their own perspective the opponent won)
    await lobby.onMessage(a.c, JSON.stringify({ t: 'result', winner: 0 }));
    await lobby.onMessage(b.c, JSON.stringify({ t: 'result', winner: 1 }));
    const ra = a.inbox.find((m) => m.t === 'rating');
    const rb = b.inbox.find((m) => m.t === 'rating');
    expect(ra.delta).toBe(16);
    expect(rb.delta).toBe(-16);
    expect((await lobby.top())[0]!.name).toBe('Ann');
  });

  it('notifies the partner when someone leaves', async () => {
    const lobby = new Lobby(new MemoryStore());
    const a = conn('a');
    const b = conn('b');
    await lobby.onMessage(a.c, JSON.stringify({ t: 'join', id: 'player-aaaaaa', name: 'A' }));
    await lobby.onMessage(b.c, JSON.stringify({ t: 'join', id: 'player-bbbbbb', name: 'B' }));
    lobby.onClose(b.c);
    expect(a.inbox.some((m) => m.t === 'peer-left')).toBe(true);
  });

  it('elo is symmetric and rewards upsets', () => {
    expect(eloDelta(1000, 1000, 1)).toBe(16);
    expect(eloDelta(800, 1200, 1)).toBeGreaterThan(24);
    expect(eloDelta(1200, 800, 1)).toBeLessThan(8);
  });
});
