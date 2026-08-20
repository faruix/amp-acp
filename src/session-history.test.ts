import { describe, expect, it } from 'bun:test';
import type {
  AgentSideConnection,
  SessionNotification,
} from '@agentclientprotocol/sdk';
import type { AmpHistory } from './amp-history.js';
import type {
  AmpExecutionRequest,
  AmpTransport,
} from './amp-transport.js';
import { AmpAcpAgent } from './server.js';

describe('AmpAcpAgent session history', () => {
  it('replays a loaded thread and continues it on the next prompt', async () => {
    const notifications: SessionNotification[] = [];
    const requests: AmpExecutionRequest[] = [];
    const client = {
      sessionUpdate: async (notification: SessionNotification) => {
        notifications.push(notification);
      },
    } as unknown as AgentSideConnection;
    const history: AmpHistory = {
      async listSessions() {
        return { sessions: [] };
      },
      async loadThread(sessionId) {
        expect(sessionId).toBe('T-existing');
        return {
          messages: [
            { type: 'user', message: { content: [{ type: 'text', text: 'Question' }] } },
            { type: 'assistant', message: { content: [{ type: 'text', text: 'Answer' }] } },
          ],
        };
      },
    };
    const transport: AmpTransport = {
      name: 'cli',
      async *execute(request) {
        requests.push(request);
        yield { type: 'result', subtype: 'success', is_error: false };
      },
    };
    const agent = new AmpAcpAgent(client, transport, history);

    const response = await agent.loadSession({
      sessionId: 'T-existing',
      cwd: '/tmp/project',
      mcpServers: [],
    });

    expect(response.configOptions).toHaveLength(2);
    expect(notifications.map((notification) => notification.update)).toEqual([
      {
        sessionUpdate: 'user_message_chunk',
        content: { type: 'text', text: 'Question' },
      },
      {
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: 'Answer' },
      },
    ]);

    await agent.prompt({
      sessionId: 'T-existing',
      prompt: [{ type: 'text', text: 'Follow up' }],
    });

    expect(requests).toHaveLength(1);
    expect(requests[0]?.options).toMatchObject({
      cwd: '/tmp/project',
      continue: 'T-existing',
    });
  });

  it('delegates ACP session listing to Amp history', async () => {
    const history: AmpHistory = {
      async listSessions(params) {
        expect(params).toEqual({ cwd: '/tmp/project', cursor: '100' });
        return {
          sessions: [
            {
              sessionId: 'T-existing',
              cwd: '/tmp/project',
              title: 'Existing thread',
            },
          ],
        };
      },
      async loadThread() {
        return { messages: [] };
      },
    };
    const transport: AmpTransport = {
      name: 'cli',
      async *execute() {},
    };
    const agent = new AmpAcpAgent({} as AgentSideConnection, transport, history);

    const response = await agent.listSessions({ cwd: '/tmp/project', cursor: '100' });

    expect(response.sessions[0]).toMatchObject({
      sessionId: 'T-existing',
      title: 'Existing thread',
    });
  });
});
