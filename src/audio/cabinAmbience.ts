/**
 * Zero-dependency Web Audio soothing cabin ambience engine:
 *  - Warm low-pass filtered Dmaj9 <-> Bm7 breathing ambient pad (< 1% CPU, 0 copyright issues)
 *  - Scroll-reactive environment bed: filtered pine wind outdoors <-> warm fireplace crackle indoors
 *  - Optional override: prefers ./audio/cabin-ambient.mp3 if dropped into public/audio/ later
 *  - Clean ducking handoff when the 3D Phonograph YouTube player starts playing
 */
export class CabinAmbience {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private padGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private hearthGain: GainNode | null = null;
  private customAudio: HTMLAudioElement | null = null;

  private unlocked = false;
  private userMuted = false;
  private youtubeActive = false;
  private zone: 'exterior' | 'interior' = 'exterior';
  private chordTimer = 0;
  private crackleTimer = 0;
  private chordStep = 0;
  private disposed = false;

  // Dmaj9 <-> Bm7 warm open voicings (Hz)
  private readonly chords: readonly number[][] = [
    [146.83, 220.0, 277.18, 329.63, 369.99], // D3 A3 C#4 E4 F#4 (Dmaj9)
    [123.47, 185.0, 220.0, 293.66, 369.99], // B2 F#3 A3 D4 F#4 (Bm7)
  ];
  private padOscs: OscillatorNode[] = [];

  public isMuted(): boolean {
    return this.userMuted;
  }

  public isActive(): boolean {
    return this.unlocked && !this.userMuted;
  }

  public unlockAndFadeIn(): void {
    if (this.disposed || this.userMuted) return;
    if (this.unlocked) {
      void this.ctx?.resume();
      this.applyMixGains(1.0);
      return;
    }
    this.unlocked = true;

    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      void this.ctx.resume();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(0.0001, this.ctx.currentTime);
      this.masterGain.connect(this.ctx.destination);

      this.buildPad();
      this.buildNoiseBeds();
      this.applyMixGains(1.8);
      this.startLoops();
      void this.tryOptionalMp3Override();
    } catch {
      this.unlocked = false;
    }
  }

  private async tryOptionalMp3Override(): Promise<void> {
    try {
      const res = await fetch('./audio/cabin-ambient.mp3', { method: 'HEAD' });
      if (!res.ok || this.disposed) return;
      const audio = new Audio('./audio/cabin-ambient.mp3');
      audio.loop = true;
      audio.volume = this.userMuted || this.youtubeActive ? 0 : 0.22;
      await audio.play();
      this.customAudio = audio;
      // Quiet synthesized pad cleanly when an owner-supplied ambient MP3 plays
      if (this.padGain && this.ctx) {
        this.padGain.gain.setTargetAtTime(0.0, this.ctx.currentTime, 0.35);
      }
    } catch {
      // Built-in procedural Web Audio soundscape remains active
    }
  }

  private buildPad(): void {
    if (!this.ctx || !this.masterGain) return;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(650, this.ctx.currentTime);
    lp.Q.setValueAtTime(0.65, this.ctx.currentTime);

    // Slow breathing LFO swelling the low-pass warmth gently
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    lfo.frequency.setValueAtTime(0.085, this.ctx.currentTime);
    lfoGain.gain.setValueAtTime(140, this.ctx.currentTime);
    lfo.connect(lfoGain);
    lfoGain.connect(lp.frequency);
    lfo.start();

    this.padGain = this.ctx.createGain();
    this.padGain.gain.setValueAtTime(0.0, this.ctx.currentTime);
    lp.connect(this.padGain);
    this.padGain.connect(this.masterGain);

    const freqs = this.chords[0]!;
    this.padOscs = freqs.map((f, i) => {
      const osc = this.ctx!.createOscillator();
      const vGain = this.ctx!.createGain();
      osc.type = i % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(f, this.ctx!.currentTime);
      osc.detune.setValueAtTime((i - 2) * 3.2, this.ctx!.currentTime);
      vGain.gain.setValueAtTime(0.16 / freqs.length, this.ctx!.currentTime);
      osc.connect(vGain);
      vGain.connect(lp);
      osc.start();
      return osc;
    });
  }

  private buildNoiseBeds(): void {
    if (!this.ctx || !this.masterGain) return;
    const sr = this.ctx.sampleRate;
    const len = sr * 3;
    const buf = this.ctx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    // Warm brown/pink-ish noise
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.025 * white) / 1.025;
      data[i] = Math.max(-1, Math.min(1, last * 2.8));
    }

    // Exterior pine wind bed
    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = buf;
    windSrc.loop = true;
    const windBp = this.ctx.createBiquadFilter();
    windBp.type = 'bandpass';
    windBp.frequency.setValueAtTime(340, this.ctx.currentTime);
    windBp.Q.setValueAtTime(0.75, this.ctx.currentTime);
    this.windGain = this.ctx.createGain();
    this.windGain.gain.setValueAtTime(0.0, this.ctx.currentTime);
    windSrc.connect(windBp);
    windBp.connect(this.windGain);
    this.windGain.connect(this.masterGain);
    windSrc.start();

    // Interior low hearth rumble bed
    const hearthSrc = this.ctx.createBufferSource();
    hearthSrc.buffer = buf;
    hearthSrc.loop = true;
    const hearthLp = this.ctx.createBiquadFilter();
    hearthLp.type = 'lowpass';
    hearthLp.frequency.setValueAtTime(160, this.ctx.currentTime);
    this.hearthGain = this.ctx.createGain();
    this.hearthGain.gain.setValueAtTime(0.0, this.ctx.currentTime);
    hearthSrc.connect(hearthLp);
    hearthLp.connect(this.hearthGain);
    this.hearthGain.connect(this.masterGain);
    hearthSrc.start();
  }

  private startLoops(): void {
    // Slowly glide Dmaj9 <-> Bm7 every 9.5 seconds
    this.chordTimer = window.setInterval(() => {
      if (!this.ctx || this.padOscs.length === 0) return;
      this.chordStep = (this.chordStep + 1) % this.chords.length;
      const next = this.chords[this.chordStep]!;
      const now = this.ctx.currentTime;
      for (let i = 0; i < this.padOscs.length; i++) {
        this.padOscs[i]!.frequency.setTargetAtTime(next[i]!, now, 1.8);
      }
    }, 9500);

    // Subtle randomized fireplace crackle micro-pops while inside
    this.crackleTimer = window.setInterval(() => {
      if (!this.ctx || !this.hearthGain || !this.unlocked || this.userMuted) return;
      if (this.zone !== 'interior') return;
      if (Math.random() > 0.42) return;
      this.emitCracklePop(0.06 + Math.random() * 0.08);
    }, 680);
  }

  private emitCracklePop(amp: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const sr = this.ctx.sampleRate;
    const len = Math.floor(sr * 0.045);
    const popBuf = this.ctx.createBuffer(1, len, sr);
    const d = popBuf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sr * 0.008));
    }
    const src = this.ctx.createBufferSource();
    src.buffer = popBuf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1400 + Math.random() * 1900, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(amp, now);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now);
  }

  public playStokePop(): void {
    if (!this.unlocked) this.unlockAndFadeIn();
    if (this.userMuted || !this.ctx) return;
    this.emitCracklePop(0.24);
    window.setTimeout(() => this.emitCracklePop(0.16), 75);
    window.setTimeout(() => this.emitCracklePop(0.11), 165);
  }

  public setZone(zone: 'exterior' | 'interior'): void {
    if (this.zone === zone) return;
    this.zone = zone;
    this.applyMixGains(0.65);
  }

  public setYouTubeActive(active: boolean): void {
    if (this.youtubeActive === active) return;
    this.youtubeActive = active;
    if (this.customAudio) {
      this.customAudio.volume = this.userMuted || active ? 0 : 0.22;
    }
    this.applyMixGains(0.55);
  }

  public setUserMuted(muted: boolean): void {
    this.userMuted = muted;
    if (!muted && !this.unlocked) {
      this.unlockAndFadeIn();
      return;
    }
    if (this.customAudio) {
      this.customAudio.volume = muted || this.youtubeActive ? 0 : 0.22;
    }
    this.applyMixGains(0.28);
  }

  private applyMixGains(timeConstSec: number): void {
    if (!this.ctx || !this.masterGain || !this.padGain || !this.windGain || !this.hearthGain) return;
    const now = this.ctx.currentTime;
    const masterTarget = this.userMuted ? 0.0001 : 0.18;
    const padTarget = this.customAudio || this.youtubeActive ? 0.0 : 0.88;
    const windTarget = this.zone === 'exterior' ? (this.youtubeActive ? 0.08 : 0.34) : 0.0;
    const hearthTarget = this.zone === 'interior' ? (this.youtubeActive ? 0.12 : 0.36) : 0.0;

    this.masterGain.gain.setTargetAtTime(masterTarget, now, timeConstSec);
    this.padGain.gain.setTargetAtTime(padTarget, now, timeConstSec);
    this.windGain.gain.setTargetAtTime(windTarget, now, timeConstSec);
    this.hearthGain.gain.setTargetAtTime(hearthTarget, now, timeConstSec);
  }

  public dispose(): void {
    this.disposed = true;
    window.clearInterval(this.chordTimer);
    window.clearInterval(this.crackleTimer);
    this.customAudio?.pause();
    this.customAudio = null;
    void this.ctx?.close();
    this.ctx = null;
  }
}
