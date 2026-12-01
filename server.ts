import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { RoomManager } from './src/server/RoomManager.ts';
import type { ClientToServerMessage, ServerToClientMessage } from './src/shared/protocol.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface ArenaServerHandle {
  server: http.Server;
  wss: WebSocketServer;
  roomManager: RoomManager;
  port: number;
  close: () => Promise<void>;
}

export async function startArenaServer(options?: {
  port?: number;
  attachVite?: boolean;
  disconnectGraceMs?: number;
}): Promise<ArenaServerHandle> {
  const port = options?.port ?? (Number(process.env.PORT) || 3000);
  const attachVite =
    options?.attachVite ?? process.env.NODE_ENV !== 'production';

  const app = express();
  app.use(express.json({ limit: '64kb' }));

  const roomManager = new RoomManager(options?.disconnectGraceMs ?? 20000);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, status: 'ready' });
  });

  app.get('/api/rooms', (_req, res) => {
    res.json({ rooms: roomManager.getPublicRoomSummaries() });
  });

  if (attachVite) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 256 * 1024,
  });

  wss.on('connection', (ws: WebSocket) => {
    let boundPeerId: string | null = null;

    const transport = {
      send(msg: ServerToClientMessage) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(msg));
        }
      },
    };

    ws.on('message', (raw) => {
      let parsed: ClientToServerMessage | null = null;
      try {
        parsed = JSON.parse(raw.toString()) as ClientToServerMessage;
      } catch {
        transport.send({
          type: 'error',
          code: 'BAD_JSON',
          message: 'Invalid message payload.',
        });
        return;
      }
      if (!parsed || typeof parsed.type !== 'string') return;

      if (parsed.type === 'auth_guest') {
        boundPeerId = roomManager.authenticateGuest(
          transport,
          parsed.name,
          parsed.reconnectToken,
        );
        return;
      }

      if (!boundPeerId) {
        transport.send({
          type: 'error',
          code: 'UNAUTHENTICATED',
          message: 'Please authenticate as a guest first.',
        });
        return;
      }

      roomManager.handleMessage(boundPeerId, parsed);
    });

    ws.on('close', () => {
      if (boundPeerId) {
        roomManager.handleDisconnect(boundPeerId);
      }
    });

    ws.on('error', () => {
      if (boundPeerId) {
        roomManager.handleDisconnect(boundPeerId);
      }
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(port, '0.0.0.0', () => resolve());
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;

  return {
    server,
    wss,
    roomManager,
    port: actualPort,
    async close() {
      roomManager.dispose();
      await new Promise<void>((resolve) => {
        wss.close(() => {
          server.close(() => resolve());
        });
      });
    },
  };
}

const isEntrypoint =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isEntrypoint) {
  startArenaServer()
    .then((handle) => {
      console.log(`Medieval Blood Arena server listening on http://0.0.0.0:${handle.port}`);
    })
    .catch((err) => {
      console.error('Failed to start server:', err);
      process.exit(1);
    });
}
