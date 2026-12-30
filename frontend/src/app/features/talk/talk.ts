import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  afterRenderEffect,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';

import { Api } from '../../core/api/api';
import { askAll } from '../../core/api/fn/talk/ask-all';
import { askReport } from '../../core/api/fn/talk/ask-report';
import { readTalk } from '../../core/api/fn/talk/read-talk';
import { readTalkAll } from '../../core/api/fn/talk/read-talk-all';
import { Turn } from '../../core/api/models/turn';
import { Motion } from '../../core/motion';
import { problemText } from '../../core/problem';
import { BenchStore } from '../../scene/bench-store';
import { Microphone, Speaker } from './audio';
import { Ball, Mood } from './ball';

const AGREED = 'tl-voice-ok';
const HISTORY = 8;

type State = 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking' | 'still';

/** A conversation about one report, or about all of them, by voice or by typing. */
@Component({
  selector: 'app-talk',
  templateUrl: './talk.html',
})
export class Talk {
  private readonly api = inject(Api);
  private readonly motion = inject(Motion);

  /** The report to talk about. Without one, all of this person's reports. */
  readonly id = input<string | null>(null);
  readonly closed = output<void>();

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly captions = viewChild.required<ElementRef<HTMLElement>>('captions');
  private readonly ball = viewChild.required<ElementRef<HTMLElement>>('ball');

  protected readonly questions = computed(() =>
    this.id()
      ? [
          'What should I fix first?',
          'Why is it a problem?',
          'How do I fix that?',
          'What would make it faster?',
        ]
      : [
          'Which repository needs work first?',
          'What is the worst problem I have?',
          'How do I fix that?',
          'What did I check last?',
        ],
  );
  protected readonly state = signal<State>('idle');
  protected readonly note = signal('');
  protected readonly asked = signal('');
  protected readonly said = signal('');
  /** Voice is offered and not yet started: the notice about Google is shown first. */
  protected readonly offer = signal(false);
  protected readonly busy = signal(false);
  protected readonly word = computed(
    () =>
      ({
        idle: '',
        connecting: 'Connecting',
        listening: 'Listening',
        thinking: 'Thinking',
        speaking: 'Speaking',
        still: '',
      })[this.state()],
  );

  private socket: WebSocket | null = null;
  private microphone: Microphone | null = null;
  private speaker: Speaker | null = null;
  private heard = 0;
  private turnOver = true;
  private history: Turn[] = [];
  private frame = 0;
  private gone = false;

  constructor() {
    const bench = inject(BenchStore);
    bench.covered.set(true);
    afterNextRender(() => {
      this.dialog().nativeElement.showModal();
      this.animate();
      void this.begin();
    });
    // A spoken reply is followed as it grows; a written one is read from its start.
    afterRenderEffect(() => {
      this.asked();
      this.said();
      const captions = this.captions().nativeElement;
      captions.scrollTop = this.socket ? captions.scrollHeight : 0;
    });
    inject(DestroyRef).onDestroy(() => {
      this.gone = true;
      bench.covered.set(false);
      cancelAnimationFrame(this.frame);
      this.hangUp();
    });
  }

  protected agree(): void {
    localStorage.setItem(AGREED, 'yes');
    void this.startVoice();
  }

  protected end(): void {
    this.dialog().nativeElement.close();
  }

  protected interrupt(): void {
    this.speaker?.stop();
    if (this.socket) {
      this.state.set('listening');
    }
  }

  protected submit(event: Event, field: HTMLInputElement): void {
    event.preventDefault();
    const question = field.value.trim();
    if (question) {
      field.value = '';
      void this.ask(question);
    }
  }

  protected async ask(question: string): Promise<void> {
    this.asked.set(question);
    this.said.set('');
    this.note.set('');
    this.speaker?.stop();
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.turnOver = true;
      this.state.set('thinking');
      this.socket.send(JSON.stringify({ type: 'text', text: question }));
      return;
    }
    this.busy.set(true);
    this.state.set('thinking');
    try {
      const id = this.id();
      const body = { question, history: this.history };
      const reply = id
        ? await this.api.invoke(askReport, { investigation_id: id, body })
        : await this.api.invoke(askAll, { body });
      this.said.set(reply.answer);
      this.remember('you', question);
      this.remember('trustlens', reply.answer);
    } catch (error) {
      this.note.set(problemText(error));
    } finally {
      this.busy.set(false);
      this.state.set('idle');
    }
  }

  private async begin(): Promise<void> {
    try {
      const id = this.id();
      const can = id
        ? await this.api.invoke(readTalk, { investigation_id: id })
        : await this.api.invoke(readTalkAll, {});
      if (!can.typed) {
        this.note.set('No AI service is set up here, so questions cannot be answered.');
        this.state.set('still');
      } else if (!can.voice) {
        this.note.set('Voice is off here. Type or tap a question.');
      } else if (localStorage.getItem(AGREED)) {
        await this.startVoice();
      } else {
        this.offer.set(true);
      }
    } catch (error) {
      this.note.set(problemText(error));
      this.state.set('still');
    }
  }

  private async startVoice(): Promise<void> {
    this.offer.set(false);
    this.note.set('');
    this.state.set('connecting');
    // Made during the press, so the browser lets it play.
    this.speaker = new Speaker();
    try {
      this.microphone = await Microphone.open((pcm, level) => {
        this.heard = level;
        if (this.socket?.readyState === WebSocket.OPEN && this.state() !== 'connecting') {
          this.socket.send(pcm);
        }
      });
    } catch {
      this.fail('No microphone. You can type or tap a question.');
      return;
    }
    if (this.gone) {
      this.hangUp();
      return;
    }
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
    const about = this.id() ? `investigations/${this.id()}/` : '';
    const socket = new WebSocket(`${scheme}://${location.host}/api/v1/${about}talk`);
    socket.binaryType = 'arraybuffer';
    socket.onmessage = (message) => this.receive(message.data);
    socket.onclose = () => this.fail('The connection was lost. You can type or tap a question.');
    this.socket = socket;
  }

  private receive(data: string | ArrayBuffer): void {
    if (typeof data !== 'string') {
      this.state.set('speaking');
      this.speaker?.play(data, () => {
        if (this.turnOver) {
          this.state.set('listening');
        }
      });
      return;
    }
    const message: { type: string; text?: string; reason?: string } = JSON.parse(data);
    switch (message.type) {
      case 'ready':
        this.state.set('listening');
        break;
      case 'you':
        if (this.turnOver) {
          this.turnOver = false;
          this.asked.set('');
          this.said.set('');
        }
        this.asked.update((text) => text + message.text);
        break;
      case 'said':
        this.turnOver = false;
        this.said.update((text) => text + message.text);
        break;
      case 'interrupted':
        this.speaker?.stop();
        this.state.set('listening');
        break;
      case 'done':
        this.turnOver = true;
        this.remember('you', this.asked());
        this.remember('trustlens', this.said());
        if (!this.speaker?.speaking) {
          this.state.set('listening');
        }
        break;
      case 'over':
        this.fail(message.reason ?? 'The conversation has ended.');
        break;
    }
  }

  private remember(who: Turn['who'], text: string): void {
    if (text) {
      this.history = [...this.history, { who, text: text.slice(0, 1200) }].slice(-HISTORY);
    }
  }

  /** Voice stops; typing still works. */
  private fail(reason: string): void {
    this.hangUp();
    this.note.set(reason);
    this.state.set('still');
  }

  private hangUp(): void {
    if (this.socket) {
      this.socket.onclose = this.socket.onmessage = null;
      this.socket.close();
      this.socket = null;
    }
    this.microphone?.close();
    this.speaker?.close();
    this.microphone = this.speaker = null;
    this.heard = 0;
  }

  private animate(): void {
    let ball: Ball;
    try {
      ball = new Ball(this.canvas().nativeElement, this.ball().nativeElement);
    } catch {
      return;
    }
    const paint = (now: number) => {
      const state = this.state();
      const mood: Mood =
        state === 'thinking' || state === 'connecting'
          ? 'thinking'
          : state === 'speaking'
            ? 'speaking'
            : state === 'still'
              ? 'still'
              : 'listening';
      const sound = mood === 'speaking' ? (this.speaker?.level ?? 0) : this.heard;
      ball.paint(now, mood, sound, this.motion.moving());
      this.frame = requestAnimationFrame(paint);
    };
    this.frame = requestAnimationFrame(paint);
  }
}
