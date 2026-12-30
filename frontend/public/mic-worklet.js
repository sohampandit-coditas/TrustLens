/* The microphone as 16 kHz, 16-bit mono, in tenths of a second, with how loud each was. */
class Mic extends AudioWorkletProcessor {
  constructor() {
    super();
    this.pending = [];
    this.at = 0;
  }

  process(inputs) {
    const channel = inputs[0][0];
    if (!channel) {
      return true;
    }
    const step = sampleRate / 16000;
    for (; this.at < channel.length; this.at += step) {
      this.pending.push(channel[Math.floor(this.at)]);
    }
    this.at -= channel.length;
    if (this.pending.length >= 1600) {
      const pcm = new Int16Array(this.pending.length);
      let sum = 0;
      this.pending.forEach((sample, index) => {
        pcm[index] = Math.max(-1, Math.min(1, sample)) * 0x7fff;
        sum += sample * sample;
      });
      const level = Math.sqrt(sum / this.pending.length);
      this.port.postMessage({ pcm: pcm.buffer, level }, [pcm.buffer]);
      this.pending = [];
    }
    return true;
  }
}

registerProcessor('mic', Mic);
