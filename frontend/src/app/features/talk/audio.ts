/** The microphone in and the reply out. Levels are measured from the sound itself. */

export class Microphone {
  private constructor(
    private readonly stream: MediaStream,
    private readonly context: AudioContext,
  ) {}

  /** Rejects when there is no microphone or permission is refused. */
  static async open(heard: (pcm: ArrayBuffer, level: number) => void): Promise<Microphone> {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    });
    const context = new AudioContext();
    try {
      await context.audioWorklet.addModule('/mic-worklet.js');
      const node = new AudioWorkletNode(context, 'mic');
      node.port.onmessage = ({ data }) => heard(data.pcm, data.level);
      // A node only runs while it leads somewhere; the gain of 0 keeps it silent.
      const silent = new GainNode(context, { gain: 0 });
      context.createMediaStreamSource(stream).connect(node).connect(silent);
      silent.connect(context.destination);
    } catch (error) {
      stream.getTracks().forEach((track) => track.stop());
      void context.close();
      throw error;
    }
    return new Microphone(stream, context);
  }

  close(): void {
    this.stream.getTracks().forEach((track) => track.stop());
    void this.context.close();
  }
}

export class Speaker {
  private readonly context = new AudioContext({ sampleRate: 24000 });
  private readonly meter = new AnalyserNode(this.context, { fftSize: 512 });
  private readonly samples = new Float32Array(this.meter.fftSize);
  private readonly playing = new Set<AudioBufferSourceNode>();
  private next = 0;

  constructor() {
    this.meter.connect(this.context.destination);
  }

  get speaking(): boolean {
    return this.playing.size > 0;
  }

  get level(): number {
    this.meter.getFloatTimeDomainData(this.samples);
    const sum = this.samples.reduce((total, sample) => total + sample * sample, 0);
    return Math.sqrt(sum / this.samples.length);
  }

  play(pcm: ArrayBuffer, ended: () => void): void {
    const values = new Int16Array(pcm);
    if (!values.length) {
      return;
    }
    const buffer = this.context.createBuffer(1, values.length, 24000);
    buffer.getChannelData(0).set(Float32Array.from(values, (value) => value / 0x8000));
    const source = new AudioBufferSourceNode(this.context, { buffer });
    source.connect(this.meter);
    source.onended = () => {
      this.playing.delete(source);
      if (!this.playing.size) {
        ended();
      }
    };
    this.next = Math.max(this.next, this.context.currentTime + 0.05);
    source.start(this.next);
    this.next += buffer.duration;
    this.playing.add(source);
  }

  /** Talking over it: what was queued is dropped at once. */
  stop(): void {
    this.playing.forEach((source) => {
      source.onended = null;
      source.stop();
    });
    this.playing.clear();
    this.next = 0;
  }

  close(): void {
    this.stop();
    void this.context.close();
  }
}
