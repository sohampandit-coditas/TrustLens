import { DestroyRef, Injectable, inject, signal } from '@angular/core';

import { Api } from './api/api';
import { readCheck } from './api/fn/checks/read-check';
import { CheckOut } from './api/models/check-out';
import { isOver } from './check-words';
import { problemText } from './problem';

/** The server pings every 10 seconds, so silence this long means the line is dead. */
const SILENCE_MS = 25_000;
const RETRY_MS = 2000;

/**
 * One check, kept current. The stream only says that something happened; the check itself is
 * then read again, so a reconnect or a reload shows exactly what is stored.
 */
@Injectable()
export class CheckFeed {
  private readonly api = inject(Api);

  readonly check = signal<CheckOut | null>(null);
  readonly lost = signal(false);
  readonly error = signal<string | null>(null);

  private id: string | null = null;
  private socket: WebSocket | null = null;
  private retry?: ReturnType<typeof setTimeout>;
  private silence?: ReturnType<typeof setTimeout>;

  constructor() {
    const offline = () => {
      if (this.socket) {
        this.drop();
      }
    };
    const online = () => {
      if (this.lost()) {
        this.hangUp();
        void this.refresh();
      }
    };
    window.addEventListener('offline', offline);
    window.addEventListener('online', online);
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', online);
      this.close();
    });
  }

  open(id: string): void {
    this.close();
    this.id = id;
    void this.refresh();
  }

  close(): void {
    this.id = null;
    this.hangUp();
    this.check.set(null);
    this.lost.set(false);
    this.error.set(null);
  }

  /** Reads the check, then listens for what comes after it. */
  async refresh(): Promise<void> {
    const id = this.id;
    if (!id) {
      return;
    }
    try {
      const check = await this.api.invoke(readCheck, { investigation_id: id });
      if (this.id !== id) {
        return;
      }
      this.check.set(check);
      this.error.set(null);
      if (isOver(check.status)) {
        this.hangUp();
        this.lost.set(false);
      } else if (!this.socket && !this.retry) {
        this.listen(id, check.last_seq);
      }
    } catch (error) {
      if (this.id !== id) {
        return;
      }
      if (this.check()) {
        this.drop();
      } else {
        this.error.set(problemText(error));
      }
    }
  }

  private listen(id: string, after: number): void {
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
    const socket = new WebSocket(
      `${scheme}://${location.host}/api/v1/investigations/${id}/stream?after=${after}`,
    );
    this.socket = socket;
    const alive = () => {
      clearTimeout(this.silence);
      this.silence = setTimeout(() => this.drop(), SILENCE_MS);
    };
    socket.onopen = () => {
      alive();
      if (this.lost()) {
        // A line that opens and closes again at once was never back.
        void this.refresh().then(() => {
          if (this.socket === socket) {
            this.lost.set(false);
          }
        });
      }
    };
    socket.onmessage = (message: MessageEvent<string>) => {
      alive();
      if (JSON.parse(message.data).type !== 'ping') {
        void this.refresh();
      }
    };
    socket.onclose = () => this.drop();
  }

  private drop(): void {
    this.hangUp();
    this.lost.set(true);
    this.retry = setTimeout(() => {
      this.retry = undefined;
      void this.refresh();
    }, RETRY_MS);
  }

  private hangUp(): void {
    clearTimeout(this.retry);
    this.retry = undefined;
    clearTimeout(this.silence);
    if (this.socket) {
      this.socket.onclose = this.socket.onmessage = this.socket.onopen = null;
      this.socket.close();
      this.socket = null;
    }
  }
}
