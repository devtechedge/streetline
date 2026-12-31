import { BurstChimePack, ExhaustTune, RadioStationId, SurfaceKind, VehicleArchetype } from '../core/types';

function makeSoftClipCurve(amount = 1.6, samples = 256): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  const denom = Math.tanh(amount);
  for (let i = 0; i < samples; i++) {
    const x = (i / (samples - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * amount) / denom;
  }
  return curve;
}

function makeReverbImpulseResponse(ctx: AudioContext, durationSec = 1.15, decay = 2.8): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const env = Math.pow(1 - t, decay);
      // Early tunnel slap reflections + smooth diffuse tail
      const slap =
        i === Math.floor(ctx.sampleRate * (ch === 0 ? 0.042 : 0.051)) ? 0.55
          : i === Math.floor(ctx.sampleRate * (ch === 0 ? 0.089 : 0.098)) ? 0.32
            : 0;
      const white = Math.random() * 2 - 1;
      lp = lp * 0.68 + white * 0.32;
      data[i] = (lp * 0.55 + slap) * env;
    }
  }
  return buffer;
}

const MUSIC_TRACKS: Record<Exclude<RadioStationId, 'off'>, { label: string; stepSec: number; bass: number[]; leadMul: number[]; wave: OscillatorType }> = {
  synth: {
    label: 'BAYSHORE SYNTH',
    stepSec: 0.128,
    bass: [55, 55, 65.4, 55, 73.4, 55, 65.4, 49],
    leadMul: [4, 3, 4, 3.75],
    wave: 'square',
  },
  phonk: {
    label: 'MIDNIGHT PHONK',
    stepSec: 0.118,
    bass: [41.2, 41.2, 49, 41.2, 55, 55, 49, 36.7],
    leadMul: [3, 3.55, 3, 4],
    wave: 'sawtooth',
  },
  breakbeat: {
    label: 'DOCKYARD BREAKS',
    stepSec: 0.106,
    bass: [65.4, 65.4, 73.4, 82.4, 98, 82.4, 73.4, 65.4],
    leadMul: [2, 3, 4, 3],
    wave: 'triangle',
  },
};

export const RADIO_STATION_ORDER: RadioStationId[] = ['synth', 'phonk', 'breakbeat', 'off'];
export const RADIO_STATION_LABELS: Record<RadioStationId, string> = {
  synth: 'Bayshore Synth',
  phonk: 'Midnight Phonk',
  breakbeat: 'Dockyard Breaks',
  off: 'Radio Off',
};

const MUSIC_LOOKAHEAD_SEC = 0.12;
const MUSIC_TICK_MS = 25;

export class ProceduralAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterCompressor: DynamicsCompressorNode | null = null;
  private masterClipper: WaveShaperNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;

  // Tunnel / overpass reverb IR send + slapback echo
  private reverbConvolver: ConvolverNode | null = null;
  private reverbWet: GainNode | null = null;
  private echoDelay: DelayNode | null = null;
  private echoFeedback: GainNode | null = null;
  private echoWet: GainNode | null = null;

  // Engine dual-oscillator synth + load saturation + intake rush + turbo spool
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineDriveShaper: WaveShaperNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private intakeSource: AudioBufferSourceNode | null = null;
  private intakeFilter: BiquadFilterNode | null = null;
  private intakeGain: GainNode | null = null;
  private turboOsc: OscillatorNode | null = null;
  private turboGain: GainNode | null = null;

  // Tire screech & surface rolling noise
  private screechSource: AudioBufferSourceNode | null = null;
  private screechFilter: BiquadFilterNode | null = null;
  private screechGain: GainNode | null = null;

  private surfaceSource: AudioBufferSourceNode | null = null;
  private surfaceFilter: BiquadFilterNode | null = null;
  private surfaceGain: GainNode | null = null;

  // Continuous rain/storm noise bed & wet tire-hiss spray loop
  private rainSource: AudioBufferSourceNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private spraySource: AudioBufferSourceNode | null = null;
  private sprayFilter: BiquadFilterNode | null = null;
  private sprayGain: GainNode | null = null;

  // Spatial Doppler police siren with StereoPannerNode
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private sirenPanner: StereoPannerNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private musicTimer: number | null = null;
  private musicNextNoteTime = 0;
  private musicStep = 0;
  private musicTrackIndex = 0;
  private radioStation: RadioStationId = 'synth';
  private musicIntensity = 0.25;
  private musicPursuit = false;
  private cabinFilter: BiquadFilterNode | null = null;
  private cabinMuffled = false;
  private archetype: VehicleArchetype = 'coupe';
  private unlocked = false;
  private userGestureSeen = false;
  private pendingUnlock = false;
  private muted = false;
  private masterVol = 0.72;
  private sfxVol = 0.85;
  private musicVol = 0.42;
  private lastExhaustPopTime = 0;
  private lastBovTime = 0;
  private prevRpm = 0;
  private revTimers: number[] = [];

  public registerUserGesture(): void {
    this.userGestureSeen = true;
    if (this.pendingUnlock || !this.unlocked) {
      this.pendingUnlock = false;
      this.unlock(true);
    } else if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public unlock(fromGesture = false): void {
    if (fromGesture) this.userGestureSeen = true;
    if (!this.userGestureSeen) {
      // Defer AudioContext creation until a real user gesture to avoid Chromium autoplay warnings
      this.pendingUnlock = true;
      return;
    }
    if (this.unlocked || typeof window === 'undefined') {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;

    try {
      const ctx = new AC();
      this.ctx = ctx;

      // Mastering bus: sfx + music -> masterGain -> cabinFilter -> soft-clipper -> compressor -> destination
      this.masterGain = ctx.createGain();
      this.cabinFilter = ctx.createBiquadFilter();
      this.cabinFilter.type = 'lowpass';
      this.cabinFilter.frequency.value = this.cabinMuffled ? 2600 : 19000;
      this.cabinFilter.Q.value = 0.7;

      this.masterClipper = ctx.createWaveShaper();
      this.masterClipper.curve = makeSoftClipCurve(1.45, 256);
      this.masterClipper.oversample = '2x';

      this.masterCompressor = ctx.createDynamicsCompressor();
      this.masterCompressor.threshold.value = -14;
      this.masterCompressor.knee.value = 18;
      this.masterCompressor.ratio.value = 4.5;
      this.masterCompressor.attack.value = 0.008;
      this.masterCompressor.release.value = 0.14;

      this.sfxGain = ctx.createGain();
      this.musicGain = ctx.createGain();

      this.sfxGain.connect(this.masterGain);
      this.musicGain.connect(this.masterGain);
      this.masterGain.connect(this.cabinFilter);
      this.cabinFilter.connect(this.masterClipper);
      this.masterClipper.connect(this.masterCompressor);
      this.masterCompressor.connect(ctx.destination);

      // Tunnel / overpass canyon echo + stereo convolution reverb send bus
      this.echoDelay = ctx.createDelay(0.45);
      this.echoDelay.delayTime.value = 0.135;
      this.echoFeedback = ctx.createGain();
      this.echoFeedback.gain.value = 0.24;
      this.echoWet = ctx.createGain();
      this.echoWet.gain.value = 0.0;
      this.sfxGain.connect(this.echoDelay);
      this.echoDelay.connect(this.echoFeedback);
      this.echoFeedback.connect(this.echoDelay);
      this.echoDelay.connect(this.echoWet);
      this.echoWet.connect(this.masterGain);

      this.reverbConvolver = ctx.createConvolver();
      this.reverbConvolver.buffer = makeReverbImpulseResponse(ctx, 1.15, 2.75);
      this.reverbWet = ctx.createGain();
      this.reverbWet.gain.value = 0.02;
      this.sfxGain.connect(this.reverbConvolver);
      this.reverbConvolver.connect(this.reverbWet);
      this.reverbWet.connect(this.masterGain);

      this.applyVolumes();

      // Pre-build reusable noise buffer for screech, intake rush, road texture, crashes, exhaust pops
      const bufSize = ctx.sampleRate * 1.5;
      const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buf;

      // Engine continuous dual-oscillator harmonic synth with gentle load saturation
      this.engineOsc1 = ctx.createOscillator();
      this.engineOsc2 = ctx.createOscillator();
      this.engineDriveShaper = ctx.createWaveShaper();
      this.engineDriveShaper.curve = makeSoftClipCurve(2.2, 256);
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

      this.engineOsc1.connect(this.engineDriveShaper);
      this.engineOsc2.connect(this.engineDriveShaper);
      this.engineDriveShaper.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.sfxGain);
      this.engineOsc1.start();
      this.engineOsc2.start();

      // Intake rush noise loop scaling with RPM
      this.intakeSource = ctx.createBufferSource();
      this.intakeSource.buffer = this.noiseBuffer;
      this.intakeSource.loop = true;
      this.intakeFilter = ctx.createBiquadFilter();
      this.intakeFilter.type = 'bandpass';
      this.intakeFilter.frequency.value = 950;
      this.intakeFilter.Q.value = 0.9;
      this.intakeGain = ctx.createGain();
      this.intakeGain.gain.value = 0;
      this.intakeSource.connect(this.intakeFilter);
      this.intakeFilter.connect(this.intakeGain);
      this.intakeGain.connect(this.sfxGain);
      this.intakeSource.start();

      // Turbo spool whine oscillator
      this.turboOsc = ctx.createOscillator();
      this.turboOsc.type = 'sine';
      this.turboOsc.frequency.value = 900;
      this.turboGain = ctx.createGain();
      this.turboGain.gain.value = 0.0;
      this.turboOsc.connect(this.turboGain);
      this.turboGain.connect(this.sfxGain);
      this.turboOsc.start();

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

      // Surface road rolling noise loop (tarmac/wet sizzle/dust gravel/cobble rumble)
      this.surfaceSource = ctx.createBufferSource();
      this.surfaceSource.buffer = this.noiseBuffer;
      this.surfaceSource.loop = true;
      this.surfaceFilter = ctx.createBiquadFilter();
      this.surfaceFilter.type = 'bandpass';
      this.surfaceFilter.frequency.value = 420;
      this.surfaceFilter.Q.value = 1.4;
      this.surfaceGain = ctx.createGain();
      this.surfaceGain.gain.value = 0;
      this.surfaceSource.connect(this.surfaceFilter);
      this.surfaceFilter.connect(this.surfaceGain);
      this.surfaceGain.connect(this.sfxGain);
      this.surfaceSource.start();

      // Continuous rain / wind ambience bed muffled under bridges/overpasses
      this.rainSource = ctx.createBufferSource();
      this.rainSource.buffer = this.noiseBuffer;
      this.rainSource.loop = true;
      this.rainFilter = ctx.createBiquadFilter();
      this.rainFilter.type = 'bandpass';
      this.rainFilter.frequency.value = 1850;
      this.rainFilter.Q.value = 0.55;
      this.rainGain = ctx.createGain();
      this.rainGain.gain.value = 0;
      this.rainSource.connect(this.rainFilter);
      this.rainFilter.connect(this.rainGain);
      this.rainGain.connect(this.sfxGain);
      this.rainSource.start();

      // Wet tire-hiss road spray loop scaled by surface wetness and speed
      this.spraySource = ctx.createBufferSource();
      this.spraySource.buffer = this.noiseBuffer;
      this.spraySource.loop = true;
      this.sprayFilter = ctx.createBiquadFilter();
      this.sprayFilter.type = 'highpass';
      this.sprayFilter.frequency.value = 2600;
      this.sprayGain = ctx.createGain();
      this.sprayGain.gain.value = 0;
      this.spraySource.connect(this.sprayFilter);
      this.sprayFilter.connect(this.sprayGain);
      this.sprayGain.connect(this.sfxGain);
      this.spraySource.start();

      // Spatial Doppler police siren synth with StereoPannerNode
      this.sirenOsc = ctx.createOscillator();
      this.sirenOsc.type = 'sine';
      this.sirenOsc.frequency.value = 680;
      this.sirenGain = ctx.createGain();
      this.sirenGain.gain.value = 0;
      this.sirenOsc.connect(this.sirenGain);
      if (typeof ctx.createStereoPanner === 'function') {
        this.sirenPanner = ctx.createStereoPanner();
        this.sirenPanner.pan.value = 0;
        this.sirenGain.connect(this.sirenPanner);
        this.sirenPanner.connect(this.sfxGain);
      } else {
        this.sirenGain.connect(this.sfxGain);
      }
      this.sirenOsc.start();

      this.unlocked = true;
      this.applyArchetypeRecipe();
      this.startMusicLoop();
    } catch {
      // Audio unavailable in headless / restricted browser
    }
  }

  public setVehicleArchetype(archetype: VehicleArchetype): void {
    this.archetype = archetype;
    this.applyArchetypeRecipe();
  }

  private getArchetypeRecipe(): { osc1: OscillatorType; osc2: OscillatorType; ratio2: number; pitchScale: number; q: number } {
    switch (this.archetype) {
      case 'muscle':
        return { osc1: 'sawtooth', osc2: 'square', ratio2: 1.01, pitchScale: 0.72, q: 4.0 };
      case 'jdm':
        return { osc1: 'sawtooth', osc2: 'triangle', ratio2: 1.5, pitchScale: 1.08, q: 3.4 };
      case 'rally':
        return { osc1: 'square', osc2: 'sawtooth', ratio2: 1.25, pitchScale: 0.92, q: 2.8 };
      case 'hypercar':
        return { osc1: 'sawtooth', osc2: 'sawtooth', ratio2: 2.0, pitchScale: 1.28, q: 3.6 };
      case 'bike':
        return { osc1: 'sawtooth', osc2: 'triangle', ratio2: 2.5, pitchScale: 1.72, q: 4.2 };
      default:
        return { osc1: 'sawtooth', osc2: 'triangle', ratio2: 1.5, pitchScale: 1.0, q: 3.2 };
    }
  }

  private applyArchetypeRecipe(): void {
    if (!this.engineOsc1 || !this.engineOsc2 || !this.engineFilter) return;
    const r = this.getArchetypeRecipe();
    this.engineOsc1.type = r.osc1;
    this.engineOsc2.type = r.osc2;
    this.engineFilter.Q.value = r.q;
  }

  public setMusicContext(intensity: number, pursuitActive: boolean): void {
    this.musicIntensity = Math.max(0, Math.min(1, intensity));
    this.musicPursuit = pursuitActive;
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

  public setRadioStation(station: RadioStationId): void {
    this.radioStation = station;
    const idx = RADIO_STATION_ORDER.indexOf(station);
    if (idx >= 0 && idx < 3) this.musicTrackIndex = idx;
  }

  public getRadioStation(): RadioStationId {
    return this.radioStation;
  }

  public cycleRadioStation(): RadioStationId {
    const idx = RADIO_STATION_ORDER.indexOf(this.radioStation);
    const next = RADIO_STATION_ORDER[(idx + 1) % RADIO_STATION_ORDER.length];
    this.setRadioStation(next);
    return next;
  }

  public setCabinMuffled(muffled: boolean): void {
    this.cabinMuffled = muffled;
    if (this.cabinFilter && this.ctx) {
      this.cabinFilter.frequency.setTargetAtTime(muffled ? 2500 : 19000, this.ctx.currentTime, 0.09);
    }
  }

  public nextTrack(): number {
    this.cycleRadioStation();
    return this.musicTrackIndex;
  }

  private scheduleMusicStep(noteTime: number, stepIdx: number): void {
    if (!this.ctx || !this.musicGain || this.radioStation === 'off') return;
    const track = MUSIC_TRACKS[this.radioStation];
    const bass = track.bass[stepIdx % 8];
    const step = stepIdx % 16;

    // Kick (syncopated breakbeat pattern for Dockyard Breaks)
    const kickHit = this.radioStation === 'breakbeat'
      ? (step === 0 || step === 6 || step === 10)
      : (step % 4 === 0);
    if (kickHit) {
      const kick = this.ctx.createOscillator();
      const kg = this.ctx.createGain();
      kick.frequency.setValueAtTime(this.radioStation === 'phonk' ? 150 : 135, noteTime);
      kick.frequency.exponentialRampToValueAtTime(42, noteTime + 0.14);
      kg.gain.setValueAtTime(this.musicPursuit ? 0.36 : 0.3, noteTime);
      kg.gain.exponentialRampToValueAtTime(0.001, noteTime + 0.18);
      kick.connect(kg);
      kg.connect(this.musicGain);
      kick.start(noteTime);
      kick.stop(noteTime + 0.2);
    }

    // Snappy offbeat hat (+ extra 16th hats during Heat 3+ pursuits)
    if ((step % 2 === 1 || (this.musicPursuit && step % 4 === 2)) && this.noiseBuffer) {
      const hat = this.ctx.createBufferSource();
      hat.buffer = this.noiseBuffer;
      const hf = this.ctx.createBiquadFilter();
      hf.type = 'highpass';
      hf.frequency.value = this.radioStation === 'phonk' ? 5200 : 6800;
      const hg = this.ctx.createGain();
      hg.gain.setValueAtTime(this.musicPursuit ? 0.085 : 0.055, noteTime);
      hg.gain.exponentialRampToValueAtTime(0.001, noteTime + 0.045);
      hat.connect(hf);
      hf.connect(hg);
      hg.connect(this.musicGain);
      hat.start(noteTime);
      hat.stop(noteTime + 0.05);
    }

    // Driving bassline
    const osc = this.ctx.createOscillator();
    const bf = this.ctx.createBiquadFilter();
    const bg = this.ctx.createGain();
    osc.type = track.wave;
    osc.frequency.setValueAtTime(bass * (step % 2 === 0 ? 1 : 2), noteTime);
    bf.type = 'lowpass';
    bf.frequency.setValueAtTime((step % 4 === 0 ? 680 : 380) + (this.musicPursuit ? 280 : 0), noteTime);
    bg.gain.setValueAtTime(0.11, noteTime);
    bg.gain.exponentialRampToValueAtTime(0.001, noteTime + 0.15);
    osc.connect(bf);
    bf.connect(bg);
    bg.connect(this.musicGain);
    osc.start(noteTime);
    osc.stop(noteTime + 0.16);

    // Adaptive multi-stem arp/lead fading in at high speed, Burst, Heat or Lockdown
    if ((this.musicIntensity > 0.45 || this.musicPursuit) && step % 2 === 0) {
      const arp = this.ctx.createOscillator();
      const ag = this.ctx.createGain();
      const mul = track.leadMul[(step >> 1) % track.leadMul.length];
      arp.type = this.musicPursuit ? 'sawtooth' : 'triangle';
      arp.frequency.setValueAtTime(bass * mul, noteTime);
      const leadVol = (this.musicPursuit ? 0.065 : 0.042) * Math.max(0.35, this.musicIntensity);
      ag.gain.setValueAtTime(leadVol, noteTime);
      ag.gain.exponentialRampToValueAtTime(0.001, noteTime + 0.11);
      arp.connect(ag);
      ag.connect(this.musicGain);
      arp.start(noteTime);
      arp.stop(noteTime + 0.12);
    }
  }

  private startMusicLoop(): void {
    if (this.musicTimer !== null || !this.ctx) return;
    this.musicNextNoteTime = this.ctx.currentTime + 0.05;

    const tick = () => {
      if (!this.ctx || !this.unlocked) {
        this.musicTimer = null;
        return;
      }
      if (!this.muted && this.ctx.state === 'running') {
        const now = this.ctx.currentTime;
        // Re-sync cleanly if tab was backgrounded
        if (this.musicNextNoteTime < now - 0.1) {
          this.musicNextNoteTime = now + 0.04;
        }
        const stepSec = this.radioStation === 'off' ? 0.25 : MUSIC_TRACKS[this.radioStation].stepSec;
        while (this.musicNextNoteTime < now + MUSIC_LOOKAHEAD_SEC) {
          this.scheduleMusicStep(this.musicNextNoteTime, this.musicStep);
          this.musicNextNoteTime += stepSec;
          this.musicStep++;
        }
      }
      this.musicTimer = window.setTimeout(tick, MUSIC_TICK_MS);
    };

    this.musicTimer = window.setTimeout(tick, MUSIC_TICK_MS);
  }

  public updateDriving(
    rpm: number,
    speed: number,
    drifting: boolean,
    exhaust: ExhaustTune,
    exhaustPop: boolean,
    pursuitActive: boolean,
    activeGame: boolean,
    nowSec: number,
    surfaceKind: SurfaceKind = 'tarmac',
    underCover = false,
    nearestCopDist = 80,
    nearestCopRelVel = 0,
    nearestCopPan = 0
  ): void {
    if (!this.ctx || !this.engineOsc1 || !this.engineOsc2 || !this.engineFilter || !this.engineGain) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const recipe = this.getArchetypeRecipe();
    const baseHz = (42 + exhaust.basePitch * 68) * recipe.pitchScale;
    const targetHz = baseHz + rpm * (155 + exhaust.basePitch * 90) * recipe.pitchScale + Math.abs(speed) * 0.55;
    this.engineOsc1.frequency.setTargetAtTime(targetHz, now, 0.04);
    this.engineOsc2.frequency.setTargetAtTime(targetHz * (recipe.ratio2 + exhaust.harmonicRasp * 0.25), now, 0.04);
    this.engineFilter.frequency.setTargetAtTime(
      260 + rpm * 1280 + exhaust.harmonicRasp * 850,
      now,
      0.05
    );
    const vol = activeGame ? 0.075 + rpm * 0.095 : 0.0;
    this.engineGain.gain.setTargetAtTime(vol, now, 0.06);

    // RPM-linked intake rush air noise
    if (this.intakeGain && this.intakeFilter) {
      const intakeVol = activeGame ? Math.max(0, (rpm - 0.25) * 0.045) : 0;
      this.intakeFilter.frequency.setTargetAtTime(620 + rpm * 2100, now, 0.06);
      this.intakeGain.gain.setTargetAtTime(intakeVol, now, 0.07);
    }

    // Turbo spool whine scaling with RPM & exhaust turboFlutter tune
    if (this.turboOsc && this.turboGain) {
      const turboVol = activeGame && rpm > 0.52 ? (rpm - 0.52) * 0.055 * (0.4 + exhaust.turboFlutter) : 0;
      this.turboOsc.frequency.setTargetAtTime(880 + rpm * 2400, now, 0.06);
      this.turboGain.gain.setTargetAtTime(turboVol, now, 0.08);
    }

    // Turbo blow-off valve flutter on rapid throttle lift-off from boost
    if (
      activeGame &&
      this.prevRpm > 0.72 &&
      rpm < this.prevRpm - 0.14 &&
      exhaust.turboFlutter > 0.2 &&
      now - this.lastBovTime > 0.45
    ) {
      this.lastBovTime = now;
      this.playTurboBlowOff(exhaust.turboFlutter);
    }
    this.prevRpm = rpm;

    // Tunnel / overpass echo + convolution reverb wet blend
    if (this.echoWet) {
      this.echoWet.gain.setTargetAtTime(activeGame && underCover ? 0.18 : 0.015, now, 0.12);
    }
    if (this.reverbWet) {
      this.reverbWet.gain.setTargetAtTime(activeGame && underCover ? 0.34 : 0.035, now, 0.16);
    }

    // Adaptive music intensity stem
    this.musicIntensity = Math.min(1, Math.abs(speed) / 82);
    this.musicPursuit = pursuitActive;

    // Exhaust overrun pop/crackle
    if (exhaustPop && exhaust.overrunPop > 0.15 && now - this.lastExhaustPopTime > 0.08) {
      this.lastExhaustPopTime = now;
      this.playExhaustPop(exhaust.overrunPop, exhaust.turboFlutter);
    }

    // Tire screech
    if (this.screechGain && this.screechFilter) {
      const surfMul = surfaceKind === 'dust' ? 0.35 : surfaceKind === 'wet' ? 0.6 : 1.0;
      const targetScreech = activeGame && drifting ? Math.min(0.14, Math.abs(speed) * 0.0035 * surfMul) : 0;
      this.screechGain.gain.setTargetAtTime(targetScreech, now, 0.05);
      this.screechFilter.frequency.setTargetAtTime(
        (surfaceKind === 'dust' ? 680 : 1150) + Math.abs(speed) * 14,
        now,
        0.06
      );
    }

    // Surface rolling road noise foley
    if (this.surfaceGain && this.surfaceFilter) {
      const absS = Math.abs(speed);
      const targetRoadVol = activeGame && absS > 4 ? Math.min(0.065, absS * 0.00085) * (surfaceKind === 'wet' ? 1.35 : surfaceKind === 'dust' ? 1.2 : 0.85) : 0;
      const freq =
        surfaceKind === 'wet' ? 1650
          : surfaceKind === 'dust' ? 780
            : surfaceKind === 'cobble' ? 210
              : surfaceKind === 'concrete' ? 520
                : 390;
      this.surfaceFilter.frequency.setTargetAtTime(freq + absS * 4.5, now, 0.08);
      this.surfaceGain.gain.setTargetAtTime(targetRoadVol, now, 0.08);
    }

    // Spatial Doppler + stereo-panned police siren sweep
    if (this.sirenOsc && this.sirenGain) {
      if (activeGame && pursuitActive) {
        const wail = Math.sin(nowSec * 4.2) * 240;
        const doppler = Math.max(-130, Math.min(130, nearestCopRelVel * 2.2));
        const atten = Math.max(0.15, Math.min(1, 1 - nearestCopDist / 220));
        this.sirenOsc.frequency.setTargetAtTime(790 + wail + doppler, now, 0.05);
        this.sirenGain.gain.setTargetAtTime(0.065 * atten, now, 0.1);
        if (this.sirenPanner) {
          this.sirenPanner.pan.setTargetAtTime(Math.max(-1, Math.min(1, nearestCopPan)), now, 0.08);
        }
      } else {
        this.sirenGain.gain.setTargetAtTime(0, now, 0.12);
      }
    }
  }

  public playTurboBlowOff(intensity = 0.7): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const t = now + i * 0.052;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'bandpass';
      flt.frequency.setValueAtTime(2200 - i * 320, t);
      flt.Q.value = 3.2;
      const g = this.ctx.createGain();
      const peak = (0.075 - i * 0.018) * Math.min(1, intensity);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(peak, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.048);
      src.connect(flt);
      flt.connect(g);
      g.connect(this.sfxGain);
      src.start(t);
      src.stop(t + 0.052);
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
    this.unlock(true);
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
    this.revTimers.push(window.setTimeout(() => this.playExhaustPop(exhaust.overrunPop, exhaust.turboFlutter), 390));
    this.revTimers.push(window.setTimeout(() => this.playExhaustPop(exhaust.overrunPop * 0.8, 0), 500));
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

  public playTelegraphChirp(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'square';
    o.frequency.setValueAtTime(1240, now);
    o.frequency.setValueAtTime(1680, now + 0.05);
    g.gain.setValueAtTime(0.055, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    o.connect(g);
    g.connect(this.sfxGain);
    o.start(now);
    o.stop(now + 0.12);
  }

  /** Synthesized police dispatch squelch + radio chirp (zero downloads/TTS). */
  public playDispatchChatter(kind: 'heat' | 'roadblock' | 'chopper' = 'heat'): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const squelch = this.ctx.createBufferSource();
    squelch.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = kind === 'chopper' ? 1950 : kind === 'roadblock' ? 1320 : 1620;
    bp.Q.value = 3.6;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(0.075, now + 0.015);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    squelch.connect(bp);
    bp.connect(ng);
    ng.connect(this.sfxGain);
    squelch.start(now);
    squelch.stop(now + 0.18);

    // Double short-wave tone chirp
    const freqs = kind === 'roadblock' ? [980, 740] : kind === 'chopper' ? [1560, 1280] : [1180, 1480];
    freqs.forEach((f, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const o = this.ctx.createOscillator();
      const og = this.ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(f, now + 0.02 + i * 0.055);
      og.gain.setValueAtTime(0.05, now + 0.02 + i * 0.055);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.07 + i * 0.055);
      o.connect(og);
      og.connect(this.sfxGain);
      o.start(now + 0.02 + i * 0.055);
      o.stop(now + 0.08 + i * 0.055);
    });
  }

  public playCrash(intensity = 0.7): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.value = 340 + intensity * 520;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(Math.min(0.36, 0.14 + intensity * 0.24), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    src.connect(flt);
    flt.connect(g);
    g.connect(this.sfxGain);
    src.start(now);
    src.stop(now + 0.28);

    // Metallic low sub-thump scaled by impact force
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(110 + intensity * 40, now);
    sub.frequency.exponentialRampToValueAtTime(32, now + 0.18);
    sg.gain.setValueAtTime(Math.min(0.28, 0.08 + intensity * 0.2), now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    sub.connect(sg);
    sg.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + 0.22);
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

  public playThunderclap(intensity = 0.85): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * 1.9);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const env = Math.pow(1 - i / len, 1.45) * (0.7 + 0.3 * Math.sin(i * 0.0021));
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(290, now);
    flt.frequency.exponentialRampToValueAtTime(68, now + 1.65);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(Math.min(0.42, 0.24 * intensity), now + 0.06);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.85);
    src.connect(flt);
    flt.connect(g);
    g.connect(this.sfxGain);
    src.start(now);
    src.stop(now + 1.9);
  }

  public playPassByWhoosh(speedNorm = 0.7): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * 0.34);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.Q.value = 1.6;
    flt.frequency.setValueAtTime(980 + speedNorm * 650, now);
    flt.frequency.exponentialRampToValueAtTime(240, now + 0.32);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(Math.min(0.16, 0.06 + speedNorm * 0.09), now + 0.09);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.33);
    src.connect(flt);
    flt.connect(g);
    g.connect(this.sfxGain);
    src.start(now);
    src.stop(now + 0.34);
  }

  public playFinishAirhorn(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    for (const detune of [-7, 0, 7]) {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(261.63, now);
      o.detune.value = detune;
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.value = 1400;
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.055, now + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.62);
      o.connect(flt);
      flt.connect(g);
      g.connect(this.sfxGain);
      o.start(now);
      o.stop(now + 0.65);
    }
  }

  public setWeatherAudio(rainDensity: number, wetness: number, speedMps: number, underCover: boolean): void {
    if (!this.ctx || !this.rainGain || !this.rainFilter || !this.sprayGain || !this.sprayFilter) return;
    const now = this.ctx.currentTime;
    const rd = this.muted ? 0 : Math.max(0, Math.min(1, rainDensity));
    const wn = this.muted ? 0 : Math.max(0, Math.min(1, wetness));
    const spdNorm = Math.max(0, Math.min(1, Math.abs(speedMps) / 55));

    const rainTarget = rd * (underCover ? 0.025 : 0.095);
    const rainCutoff = underCover ? 480 : 1650 + rd * 1200;
    this.rainGain.gain.setTargetAtTime(rainTarget, now, 0.14);
    this.rainFilter.frequency.setTargetAtTime(rainCutoff, now, 0.14);

    const sprayTarget = wn * spdNorm * 0.075;
    this.sprayGain.gain.setTargetAtTime(sprayTarget, now, 0.09);
    this.sprayFilter.frequency.setTargetAtTime(2100 + spdNorm * 1900, now, 0.09);
  }

  public playStarChime(stars: 1 | 2 | 3): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = stars === 3 ? [523.25, 659.25, 783.99, 1046.5] : stars === 2 ? [523.25, 659.25, 783.99] : [523.25, 659.25];
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = i === notes.length - 1 ? 'triangle' : 'sine';
      const t0 = now + i * 0.07;
      o.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.11, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.38);
      o.connect(g);
      g.connect(this.sfxGain);
      o.start(t0);
      o.stop(t0 + 0.4);
    });
  }

  public playShiftClunk(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    // Short mechanical gate thump on upshift
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(165, now);
    o.frequency.exponentialRampToValueAtTime(52, now + 0.065);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    o.connect(g);
    g.connect(this.sfxGain);
    o.start(now);
    o.stop(now + 0.085);
    if (this.noiseBuffer) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 1100;
      f.Q.value = 2.0;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.07, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      n.connect(f);
      f.connect(ng);
      ng.connect(this.sfxGain);
      n.start(now);
      n.stop(now + 0.05);
    }
  }

  public playRadioDispatchBeep(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const freqs = [1480, 1180];
    freqs.forEach((hz, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'square';
      o.frequency.value = hz;
      const t0 = now + i * 0.065;
      g.gain.setValueAtTime(0.055, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.055);
      o.connect(g);
      g.connect(this.sfxGain);
      o.start(t0);
      o.stop(t0 + 0.06);
    });
  }

  public playCarHorn(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    [349, 440].forEach((hz) => {
      if (!this.ctx || !this.sfxGain) return;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sawtooth';
      o.frequency.value = hz;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1250;
      g.gain.setValueAtTime(0.045, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      o.connect(lp);
      lp.connect(g);
      g.connect(this.sfxGain);
      o.start(now);
      o.stop(now + 0.3);
    });
  }

  public setAcousticZone(zone: 'open' | 'canyon' | 'tunnel'): void {
    if (!this.ctx || !this.reverbWet) return;
    const target = zone === 'tunnel' ? 0.62 : zone === 'canyon' ? 0.24 : 0.06;
    this.reverbWet.gain.setTargetAtTime(target, this.ctx.currentTime, 0.22);
  }

  public getAudioEnergy(simTime: number): number {
    if (this.muted || this.radioStation === 'off') return 0;
    const bpm = this.radioStation === 'phonk' ? 128 : this.radioStation === 'breakbeat' ? 142 : 112;
    const phase = (simTime * (bpm / 60)) % 1;
    return Math.max(0, Math.pow(1 - phase, 2.8)) * Math.max(0.2, this.musicVol);
  }

  public dispose(): void {
    if (this.musicTimer !== null) {
      window.clearTimeout(this.musicTimer);
      this.musicTimer = null;
    }
    for (const tid of this.revTimers) window.clearTimeout(tid);
    this.revTimers = [];
    try {
      this.engineOsc1?.stop();
      this.engineOsc2?.stop();
      this.intakeSource?.stop();
      this.turboOsc?.stop();
      this.screechSource?.stop();
      this.surfaceSource?.stop();
      this.rainSource?.stop();
      this.spraySource?.stop();
      this.sirenOsc?.stop();
      this.ctx?.close();
    } catch {
      // Ignore already-closed audio context
    }
    this.ctx = null;
    this.unlocked = false;
  }
}
