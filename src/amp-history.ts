import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  ListSessionsRequest,
  ListSessionsResponse,
  SessionInfo,
} from '@agentclientprotocol/sdk';

const PAGE_SIZE = 100;
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;
const COMMAND_TIMEOUT_MS = 120_000;

export interface AmpHistoryMessage {
  type: 'assistant' | 'user';
  message: {
    content: unknown;
  };
}

export interface AmpHistoryThread {
  messages: AmpHistoryMessage[];
}

export interface AmpHistory {
  listSessions(params: ListSessionsRequest): Promise<ListSessionsResponse>;
  loadThread(sessionId: string): Promise<AmpHistoryThread>;
}

export type AmpHistoryCommand = (args: string[]) => Promise<unknown>;

interface AmpThreadListItem {
  id: string;
  tree: string;
  title?: string;
  updated?: string;
}

export function createAmpHistory(
  command = process.env.AMP_CLI_PATH ?? 'amp',
  runCommand: AmpHistoryCommand = (args) => runAmpJson(command, args),
): AmpHistory {
  return {
    async listSessions(params) {
      const offset = parseCursor(params.cursor);
      const output = await runCommand([
        'threads',
        'list',
        '--json',
        '--limit',
        String(PAGE_SIZE),
        '--offset',
        String(offset),
      ]);
      const items = parseThreadList(output);
      const sessions = items
        .map(toSessionInfo)
        .filter((session): session is SessionInfo => session !== null)
        .filter((session) => !params.cwd || samePath(session.cwd, params.cwd));

      return {
        sessions,
        nextCursor: items.length === PAGE_SIZE ? String(offset + PAGE_SIZE) : undefined,
      };
    },

    async loadThread(sessionId) {
      const output = await runCommand(['threads', 'export', sessionId]);
      return parseExportedThread(output);
    },
  };
}

function parseCursor(cursor: string | null | undefined): number {
  if (!cursor) return 0;
  if (!/^\d+$/.test(cursor)) throw new Error('Invalid session list cursor');
  const offset = Number(cursor);
  if (!Number.isSafeInteger(offset)) throw new Error('Invalid session list cursor');
  return offset;
}

function parseThreadList(value: unknown): AmpThreadListItem[] {
  if (!Array.isArray(value)) throw new Error('Amp thread list returned invalid JSON');

  return value.filter((item): item is AmpThreadListItem => {
    if (!isRecord(item)) return false;
    return typeof item.id === 'string' && typeof item.tree === 'string';
  });
}

function toSessionInfo(item: AmpThreadListItem): SessionInfo | null {
  const cwd = treeToCwd(item.tree);
  if (!cwd) return null;

  return {
    sessionId: item.id,
    cwd,
    title: typeof item.title === 'string' ? item.title : undefined,
    updatedAt: typeof item.updated === 'string' ? item.updated : undefined,
  };
}

function treeToCwd(tree: string): string | null {
  try {
    const cwd = tree.startsWith('file:') ? fileURLToPath(tree) : tree;
    return path.isAbsolute(cwd) ? path.normalize(cwd) : null;
  } catch {
    return null;
  }
}

function samePath(left: string, right: string): boolean {
  const normalizedLeft = path.resolve(left);
  const normalizedRight = path.resolve(right);
  if (process.platform === 'win32') {
    return normalizedLeft.toLowerCase() === normalizedRight.toLowerCase();
  }
  return normalizedLeft === normalizedRight;
}

function parseExportedThread(value: unknown): AmpHistoryThread {
  if (!isRecord(value) || !Array.isArray(value.messages)) {
    throw new Error('Amp thread export returned invalid JSON');
  }

  const messages: AmpHistoryMessage[] = [];
  for (const item of value.messages) {
    if (!isRecord(item) || !Array.isArray(item.content)) continue;
    if (item.role !== 'assistant' && item.role !== 'user') continue;
    messages.push({
      type: item.role,
      message: { content: item.content },
    });
  }
  return { messages };
}

async function runAmpJson(command: string, args: string[]): Promise<unknown> {
  const stdout = await new Promise<string>((resolve, reject) => {
    execFile(
      command,
      args,
      {
        encoding: 'utf8',
        maxBuffer: MAX_OUTPUT_BYTES,
        timeout: COMMAND_TIMEOUT_MS,
        windowsHide: true,
      },
      (error, commandStdout, commandStderr) => {
        if (error) {
          const details = commandStderr.trim() || error.message;
          reject(new Error(`Amp CLI history command failed${details ? `: ${details}` : ''}`));
          return;
        }
        resolve(commandStdout);
      },
    );
  });

  try {
    return JSON.parse(stdout) as unknown;
  } catch {
    throw new Error('Amp CLI history command returned invalid JSON');
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
