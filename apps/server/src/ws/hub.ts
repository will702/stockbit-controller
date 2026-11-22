import type { WebSocket } from '@fastify/websocket';
import type { WsServerEvent } from '@stockbit-controller/shared';

export class WsHub {
  private readonly clients = new Set<WebSocket>();

  addClient(socket: WebSocket, initialSnapshot: WsServerEvent): void {
    this.clients.add(socket);

    socket.on('close', () => {
      this.clients.delete(socket);
    });
    socket.on('error', () => {
      this.clients.delete(socket);
    });

    if (socket.readyState === 1) {
      socket.send(JSON.stringify(initialSnapshot));
    }
  }

  broadcast(event: WsServerEvent): void {
    const serialized = JSON.stringify(event);
    for (const client of this.clients) {
      if (client.readyState === 1) {
        client.send(serialized);
      } else {
        this.clients.delete(client);
      }
    }
  }

  closeAll(): void {
    for (const client of this.clients) {
      try {
        client.close(1001, 'Server shutting down');
      } catch {
        // Ignore close errors
      }
    }
    this.clients.clear();
  }
}
