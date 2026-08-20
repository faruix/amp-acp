import { describe, expect, it } from 'bun:test';
import { createAmpHistory } from './amp-history.js';

describe('Amp history', () => {
  it('lists Amp threads as ACP sessions and filters by cwd', async () => {
    const calls: string[][] = [];
    const history = createAmpHistory('amp', async (args) => {
      calls.push(args);
      return [
        {
          id: 'T-one',
          tree: 'file:///tmp/project%20one',
          title: 'First thread',
          updated: '2026-08-20T01:02:03.000Z',
        },
        {
          id: 'T-two',
          tree: 'file:///tmp/project-two',
          title: 'Second thread',
          updated: '2026-08-19T01:02:03.000Z',
        },
      ];
    });

    const response = await history.listSessions({ cwd: '/tmp/project one' });

    expect(calls).toEqual([[
      'threads',
      'list',
      '--json',
      '--limit',
      '100',
      '--offset',
      '0',
    ]]);
    expect(response).toEqual({
      sessions: [
        {
          sessionId: 'T-one',
          cwd: '/tmp/project one',
          title: 'First thread',
          updatedAt: '2026-08-20T01:02:03.000Z',
        },
      ],
      nextCursor: undefined,
    });
  });

  it('uses the ACP cursor as an Amp list offset', async () => {
    const calls: string[][] = [];
    const history = createAmpHistory('amp', async (args) => {
      calls.push(args);
      return [];
    });

    await history.listSessions({ cursor: '100' });

    expect(calls[0]).toContain('100');
    expect(calls[0]?.slice(-2)).toEqual(['--offset', '100']);
  });

  it('rejects malformed cursors before running Amp', async () => {
    let called = false;
    const history = createAmpHistory('amp', async () => {
      called = true;
      return [];
    });

    await expect(history.listSessions({ cursor: 'not-an-offset' })).rejects.toThrow(
      'Invalid session list cursor',
    );
    expect(called).toBe(false);
  });

  it('loads only replayable user and assistant messages', async () => {
    const calls: string[][] = [];
    const history = createAmpHistory('amp', async (args) => {
      calls.push(args);
      return {
        messages: [
          { role: 'user', content: [{ type: 'text', text: 'Question' }] },
          { role: 'assistant', content: [{ type: 'text', text: 'Answer' }] },
          { role: 'system', content: [{ type: 'text', text: 'Ignored' }] },
          { role: 'assistant', content: 'invalid shape' },
        ],
      };
    });

    const thread = await history.loadThread('T-history');

    expect(calls).toEqual([['threads', 'export', 'T-history']]);
    expect(thread.messages).toEqual([
      {
        type: 'user',
        message: { content: [{ type: 'text', text: 'Question' }] },
      },
      {
        type: 'assistant',
        message: { content: [{ type: 'text', text: 'Answer' }] },
      },
    ]);
  });
});
