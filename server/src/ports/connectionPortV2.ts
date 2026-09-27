import { WebSocket } from "ws";
import type { ServerMessageV2 } from "@hero-rush/protocol";

export interface ConnectionBindingV2 {
  connectionId: string;
  generation: number;
}

export interface ConnectionPortV2 {
  attach?(connectionId: string, socket: WebSocket): void;
  detach?(connectionId: string, socket?: WebSocket): void;
  isOpen(binding: ConnectionBindingV2): boolean;
  send(binding: ConnectionBindingV2, message: ServerMessageV2): void;
  close(binding: ConnectionBindingV2, code: number, reason: string): void;
}

export class WebSocketConnectionPortV2 implements ConnectionPortV2 {
  private readonly sockets = new Map<string, WebSocket>();

  attach(connectionId: string, socket: WebSocket): void {
    this.sockets.set(connectionId, socket);
  }

  detach(connectionId: string, socket?: WebSocket): void {
    if (!socket || this.sockets.get(connectionId) === socket) this.sockets.delete(connectionId);
  }

  isOpen(binding: ConnectionBindingV2): boolean {
    return this.sockets.get(binding.connectionId)?.readyState === WebSocket.OPEN;
  }

  send(binding: ConnectionBindingV2, message: ServerMessageV2): void {
    const socket = this.sockets.get(binding.connectionId);
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  }

  close(binding: ConnectionBindingV2, code: number, reason: string): void {
    const socket = this.sockets.get(binding.connectionId);
    if (socket?.readyState === WebSocket.OPEN) socket.close(code, reason);
  }
}
