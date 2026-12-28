import { BurstChimePack, ExhaustTune } from '../core/types';

export class ProceduralAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;

  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  private screechSource: AudioBufferSourceNode | null = null;
  private screechFilter: BiquadFilterNode | null = null;
  private screechGain: GainNode | null = null;

  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private musicTimer: number | null = null;
  private musicStep = 0;
  private musicTrackIndex = 0;
  private unlocked = false;
  private muted = false;
  private masterVol = 0.72;
  private sfxVol = 0.85;
  private musicVol = 0.42;
  private lastExhaustPopTime = 0;

  public unlock(): void {
    if (this.unlocked || typeof window === 'undefined') return;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;

    try {
      const ctx = new AC();
      this.ctx = ctx;

      this.masterGain = ctx.createGain();
      this.sfxGain = ctx.createGain();
      this.musicGain = ctx.createGain();

      this.sfxGain.connect(this.masterGain);
      this.musicGain.connect(this.masterGain);
      this.masterGain.connect(ctx.destination);
      this.applyVolumes();

      // Pre-build reusable noise buffer for screech, crashes, exhaust pops
      const bufSize = ctx.sampleRate * 1.5;
      const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buf;

      // Engine continuous dual-oscillator harmonic synth
      this.engineOsc1 = ctx.createOscillator();
      this.engineOsc2 = ctx.createOscillator();
      this.engineFilter = ctx.createBiquadFilter();
      this.engineGain = ctx.createGain();

      this.engineOsc1.type = 'sawtooth';
      this.engineOsc2.type = 'triangle';
      this.engineOsc1.frequency.value = 65;
      this.engineOsc2.frequency.value = 130;

      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 420;
      this.engineFilter.Q.value = 3.2;

      this.engineGain.gain.value = 0.0;

      this.engineOsc1.connect(this.engineFilter);
      this.engineOsc2.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.sfxGain);
      this.engineOsc1.start();
      this.engineOsc2.start();

      // Tire screech bandpass noise loop
      this.screechSource = ctx.createBufferSource();
      this.screechSource.buffer = this.noiseBuffer;
      this.screechSource.loop = true;
      this.screechFilter = ctx.createBiquadFilter();
      this.screechFilter.type = 'bandpass';
      this.screechFilter.frequency.value = 1350;
      this.screechFilter.Q.value = 5.0;
      this.screechGain = ctx.createGain();
      this.screechGain.gain.value = 0;

      this.screechSource.connect(this.screechFilter);
      this.screechFilter.connect(this.screechGain);
      this.screechGain.connect(this.sfxGain);
      this.screechSource.start();

      // Distant police siren synth
      this.sirenOsc = ctx.createOscillator();
      this.sirenOsc.type = 'sine';
      this.sirenOsc.frequency.value = 680;
      this.sirenGain = ctx.createGain();
      this.sirenGain.gain.value = 0;
      this.sirenOsc.connect(this.sirenGain);
      this.sirenGain.connect(this.sfxGain);
      this.sirenOsc.start();

      this.unlocked = true;
      this.startMusicLoop();
    } catch {
      // Audio unavailable in headless / restricted browser
    }
  }

  public setVolumes(master: number, sfx: number, music: number, muted: boolean): void {
    this.masterVol = master;
    this.sfxVol = sfx;
    this.musicVol = music;
    this.muted = muted;
    this.applyVolumes();
  }

  private applyVolumes(): void {
    if (!this.ctx || !this.masterGain || !this.sfxGain || !this.musicGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.masterVol, now, 0.04);
    this.sfxGain.gain.setTargetAtTime(this.sfxVol, now, 0.04);
    this.musicGain.gain.setTargetAtTime(this.musicVol * 0.28, now, 0.05);
  }

  public nextTrack(): number {
    this.musicTrackIndex = (this.musicTrackIndex + 1) % 3;
    return this.musicTrackIndex;
  }

  private startMusicLoop(): void {
    if (this.musicTimer !== null) return;
    const tracks = [
      // Synthwave drive
      [55, 55, 65.4, 55, 73.4, 55, 65.4, 49],
      // Phonk drift bass
      [41.2, 41.2, 49, 41.2, 55, 55, 49, 36.7],
      // Midnight overdrive
      [65.4, 65.4, 73.4, 82.4, 98, 82.4, 73.4, 65.4],
    ];
    this.musicTimer = window.setInterval(() => {
      if (!this.ctx || !this.musicGain || this.muted || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      const bass = tracks[this.musicTrackIndex][this.musicStep % 8];
      const step = this.musicStep % 16;

      // Kick on 0, 4, 8, 12
      if (step % 4 === 0) {
        const kick = this.ctx.createOscillator();
        const kg = this.ctx.createGain();
        kick.frequency.setValueAtTime(135, now);
        kick.frequency.exponentialRampToValueAtTime(42, now + 0.14);
        kg.gain.setValueAtTime(0.32, now);
        kg.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        kick.connect(kg);
        kg.connect(this.musicGain);
        kick.start(now);
        kick.stop(now + 0.2);
      }

      // Snappy offbeat hat
      if (step % 2 === 1 && this.noiseBuffer) {
        const hat = this.ctx.createBufferSource();
        hat.buffer = this.noiseBuffer;
        const hf = this.ctx.createBiquadFilter();
        hf.type = 'highpass';
        hf.frequency.value = 6500;
        const hg = this.ctx.createGain();
        hg.gain.setValueAtTime(0.06, now);
        hg.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
        hat.connect(hf);
        hf.connect(hg);
        hg.connect(this.musicGain);
        hat.start(now);
        hat.stop(now + 0.05);
      }

      // Driving bassline
      const osc = this.ctx.createOscillator();
      const bf = this.ctx.createBiquadFilter();
      const bg = this.ctx.createGain();
      osc.type = this.musicTrackIndex === 1 ? 'sawtooth' : 'square';
      osc.frequency.setValueAtTime(bass * (step % 2 === 0 ? 1 : 2), now);
      bf.type = 'lowpass';
      bf.frequency.setValueAtTime(step % 4 === 0 ? 680 : 380, now);
      bg.gain.setValueAtTime(0.11, now);
      bg.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.connect(bf);
      bf.connect(bg);
      bg.connect(this.musicGain);
      osc.start(now);
      osc.stop(now + 0.16);

      this.musicStep++;
    }, 128);
  }

  public updateDriving(
    rpm: number,
    speed: number,
    drifting: boolean,
    exhaust: ExhaustTune,
    exhaustPop: boolean,
    pursuitActive: boolean,
    activeGame: boolean,
    nowSec: number
  ): void {
    if (!this.ctx || !this.engineOsc1 || !this.engineOsc2 || !this.engineFilter || !this.engineGain) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const baseHz = 42 + exhaust.basePitch * 68;
    const targetHz = baseHz + rpm * (155 + exhaust.basePitch * 90) + Math.abs(speed) * 0.6;
    this.engineOsc1.frequency.setTargetAtTime(targetHz, now, 0.04);
    this.engineOsc2.frequency.setTargetAtTime(targetHz * (1.5 + exhaust.harmonicRasp * 0.5), now, 0.04);
    this.engineFilter.frequency.setTargetAtTime(
      260 + rpm * 1200 + exhaust.harmonicRasp * 850,
      now,
      0.05
    );
    const vol = activeGame ? 0.08 + rpm * 0.1 : 0.0;
    this.engineGain.gain.setTargetAtTime(vol, now, 0.06);

    // Exhaust overrun pop/crackle
    if (exhaustPop && exhaust.overrunPop > 0.15 && now - this.lastExhaustPopTime > 0.08) {
      this.lastExhaustPopTime = now;
      this.playExhaustPop(exhaust.overrunPop, exhaust.turboFlutter);
    }

    // Tire screech
    if (this.screechGain && this.screechFilter) {
      const targetScreech = activeGame && drifting ? Math.min(0.14, Math.abs(speed) * 0.0035) : 0;
      this.screechGain.gain.setTargetAtTime(targetScreech, now, 0.05);
      this.screechFilter.frequency.setTargetAtTime(1150 + Math.abs(speed) * 14, now, 0.06);
    }

    // Police siren Doppler sweep
    if (this.sirenOsc && this.sirenGain) {
      if (activeGame && pursuitActive) {
        const wail = Math.sin(nowSec * 4.2) * 240;
        this.sirenOsc.frequency.setTargetAtTime(790 + wail, now, 0.05);
        this.sirenGain.gain.setTargetAtTime(0.055, now, 0.1);
      } else {
        this.sirenGain.gain.setTargetAtTime(0, now, 0.12);
      }
    }
  }

  public playExhaustPop(popIntensity = 0.7, flutterIntensity = 0.5): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 320 + Math.random() * 280;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18 * popIntensity, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    src.connect(f);
    f.connect(g);
    g.connect(this.sfxGain);
    src.start(now);
    src.stop(now + 0.08);

    if (flutterIntensity > 0.4) {
      const fl = this.ctx.createOscillator();
      const fg = this.ctx.createGain();
      fl.type = 'sine';
      fl.frequency.setValueAtTime(1400, now);
      fl.frequency.exponentialRampToValueAtTime(620, now + 0.11);
      fg.gain.setValueAtTime(0.04 * flutterIntensity, now);
      fg.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      fl.connect(fg);
      fg.connect(this.sfxGain);
      fl.start(now);
      fl.stop(now + 0.13);
    }
  }

  public previewRev(exhaust: ExhaustTune): void {
    this.unlock();
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const baseHz = 45 + exhaust.basePitch * 75;
    const osc = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const flt = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc2.type = 'triangle';
    osc.frequency.setValueAtTime(baseHz, now);
    osc.frequency.exponentialRampToValueAtTime(baseHz * 3.8, now + 0.35);
    osc.frequency.exponentialRampToValueAtTime(baseHz * 1.1, now + 0.85);
    osc2.frequency.setValueAtTime(baseHz * 1.5, now);
    osc2.frequency.exponentialRampToValueAtTime(baseHz * (5.2 + exhaust.harmonicRasp), now + 0.35);
    osc2.frequency.exponentialRampToValueAtTime(baseHz * 1.5, now + 0.85);
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(600 + exhaust.harmonicRasp * 1500, now);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.18, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
    osc.connect(flt);
    osc2.connect(flt);
    flt.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc2.start(now);
    osc.stop(now + 0.92);
    osc2.stop(now + 0.92);
    window.setTimeout(() => this.playExhaustPop(exhaust.overrunPop, exhaust.turboFlutter), 390);
    window.setTimeout(() => this.playExhaustPop(exhaust.overrunPop * 0.8, 0), 500);
  }

  public playBurstChime(tier: 1 | 2 | 3, pack: BurstChimePack): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const base = pack === 'phonk' ? 220 : pack === 'turbine' ? 440 : pack === 'synth' ? 330 : 392;
    const freqs =
      tier === 3 ? [base, base * 1.25, base * 1.5, base * 2] : tier === 2 ? [base, base * 1.25, base * 1.5] : [base, base * 1.5];
    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = pack === 'turbine' ? 'sawtooth' : pack === 'phonk' ? 'square' : 'triangle';
      o.frequency.setValueAtTime(f, now + idx * 0.045);
      o.frequency.exponentialRampToValueAtTime(f * 1.08, now + idx * 0.045 + 0.25);
      g.gain.setValueAtTime(0.11, now + idx * 0.045);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.045 + 0.28);
      o.connect(g);
      g.connect(this.sfxGain);
      o.start(now + idx * 0.045);
      o.stop(now + idx * 0.045 + 0.3);
    });
  }

  public playCrash(intensity = 0.7): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.value = 320 + intensity * 380;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(Math.min(0.32, 0.14 + intensity * 0.22), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    src.connect(flt);
    flt.connect(g);
    g.connect(this.sfxGain);
    src.start(now);
    src.stop(now + 0.25);
  }

  public playEmpPulse(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(980, now);
    o.frequency.exponentialRampToValueAtTime(55, now + 0.42);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    o.connect(g);
    g.connect(this.sfxGain);
    o.start(now);
    o.stop(now + 0.46);
  }

  public playBeep(pitch = 660, duration = 0.11): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.value = pitch;
    g.gain.setValueAtTime(0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);
    o.connect(g);
    g.connect(this.sfxGain);
    o.start(now);
    o.stop(now + duration + 0.02);
  }

  public dispose(): void {
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    try {
      this.engineOsc1?.stop();
      this.engineOsc2?.stop();
      this.screechSource?.stop();
      this.sirenOsc?.stop();
      this.ctx?.close();
    } catch {
      // Ignore already-closed audio context
    }
    this.ctx = null;
    this.unlocked = false;
  }
}
