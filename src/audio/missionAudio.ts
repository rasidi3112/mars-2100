// Web Audio soundtrack. No downloaded files: everything is synthesised in the browser.
// Silent until the first gesture; the mute choice is stored apart from language, reading level
// and run history.
//
// The palette is the same as the promo video's soundtrack: a slow chord pad that moves with the
// story (D minor at the pad, B♭ as the rocket climbs, F after booster separation, C in space,
// B♭ again for entry and landing, D major at the outpost), sea wind at the pad, a countdown
// pulse, an engine rumble that follows the rocket's thrust, and a low thump at each staging event.
// The landing is heard from inside the craft: nothing in space, then the air.

import { edlLive } from '../mission/edl';
import { MET, launchLive } from '../mission/launch';
import { MET as FLIGHT, POWERED } from '../mission/marsFlight';

const STORAGE_KEY = 'mars2100.audio.v1';

export type AudioBed = 'pad' | 'launch' | 'transit' | 'approach' | 'entry' | 'descent' | 'surface' | 'storm' | 'silent';

type ChordId = 'dmin' | 'bb' | 'f' | 'c' | 'bbLow' | 'dmaj';
type LayerId = 'wind' | 'rumble' | 'roar' | 'rush' | 'hiss' | 'storm';

// Notes in Hz, low to high, and a loudness for each chord.
const CHORDS: Record<ChordId, { notes: number[]; level: number }> = {
  dmin: { notes: [73.42, 146.83, 220.0, 349.23], level: 1 }, // D2 D3 A3 F4
  bb: { notes: [116.54, 146.83, 174.61, 466.16], level: 1 }, // B♭2 D3 F3 B♭4
  f: { notes: [87.31, 110.0, 130.81, 261.63], level: 1 }, // F2 A2 C3 C4
  c: { notes: [65.41, 130.81, 196.0, 329.63], level: 1.2 }, // C2 C3 G3 E4
  bbLow: { notes: [58.27, 116.54, 174.61, 293.66], level: 0.9 }, // B♭1 B♭2 F3 D4
  dmaj: { notes: [73.42, 146.83, 220.0, 369.99, 587.33], level: 0.9 }, // D2 D3 A3 F♯4 D5
};

// What each bed plays, apart from the launch and the landing, which follow the flight itself.
type Followed = 'pad' | 'launch' | 'entry' | 'descent';
const BEDS: Record<Exclude<AudioBed, Followed>, { chord: ChordId | null; chordLevel: number; layers: Partial<Record<LayerId, number>> }> = {
  transit: { chord: 'c', chordLevel: 1, layers: {} },
  approach: { chord: 'c', chordLevel: 1, layers: {} },
  surface: { chord: 'dmaj', chordLevel: 0.75, layers: { wind: 0.025 } },
  storm: { chord: 'dmin', chordLevel: 0.55, layers: { storm: 1 } },
  silent: { chord: null, chordLevel: 0, layers: {} },
};

const VOICE = 0.042; // gain of one oscillator of one chord note
const CHORD_FADE = 0.9; // time constant (s) of a chord change

function readMuted() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'off';
  } catch {
    return false;
  }
}

function writeMuted(muted: boolean) {
  try {
    window.localStorage.setItem(STORAGE_KEY, muted ? 'off' : 'on');
  } catch {
    // The choice still applies for this session.
  }
}

const smooth = (x: number, a: number, b: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

interface ChordVoice { id: ChordId; gain: GainNode; sources: OscillatorNode[] }

class MissionAudio {
  muted = false;
  private unlocked = false;
  private reduced = false;
  private bed: AudioBed = 'silent';
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private mix: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private brown: AudioBuffer | null = null;
  private wave: PeriodicWave | null = null;
  private layers: Partial<Record<LayerId, GainNode>> = {};
  private chord: ChordVoice | null = null;
  private follow = 0;
  private following: 'launch' | 'landing' | null = null;
  private landingMet = Number.NaN;
  private launchState = { clock: Number.NEGATIVE_INFINITY, met: -1, beat: '' };

  constructor() {
    this.muted = readMuted();
  }

  setReduced(reduced: boolean) {
    this.reduced = reduced;
    this.applyGain();
  }

  unlock() {
    const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!this.ctx) this.build(new AudioCtx());
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
    const first = !this.unlocked;
    this.unlocked = true;
    this.applyGain();
    if (first) this.applyBed();
  }

  toggleMuted() {
    this.muted = !this.muted;
    writeMuted(this.muted);
    this.unlock();
    this.applyGain();
    return this.muted;
  }

  setBed(bed: AudioBed) {
    if (this.bed === bed) return;
    this.bed = bed;
    if (this.unlocked) this.applyBed();
  }

  // ---------- graph ----------

  private build(ctx: AudioContext) {
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    // A gentle compressor, then a limiter, so liftoff can be loud without clipping on any speaker.
    const glue = ctx.createDynamicsCompressor();
    glue.threshold.value = -12; glue.knee.value = 10; glue.ratio.value = 2.5; glue.attack.value = 0.02; glue.release.value = 0.3;
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -4; limit.knee.value = 2; limit.ratio.value = 20; limit.attack.value = 0.003; limit.release.value = 0.15;
    this.mix = ctx.createGain();
    this.mix.gain.value = 1;
    this.mix.connect(glue);
    glue.connect(limit);
    limit.connect(this.master);
    this.master.connect(ctx.destination);

    const rate = ctx.sampleRate;
    this.noise = ctx.createBuffer(1, rate * 2, rate);
    const white = this.noise.getChannelData(0);
    for (let i = 0; i < white.length; i += 1) white[i] = Math.random() * 2 - 1;
    // Brown noise for the rumble: leaky-integrated white noise, normalised.
    this.brown = ctx.createBuffer(1, rate * 4, rate);
    const brown = this.brown.getChannelData(0);
    let acc = 0;
    let peak = 0;
    for (let i = 0; i < brown.length; i += 1) { acc = acc * 0.985 + (Math.random() * 2 - 1) * 0.15; brown[i] = acc; peak = Math.max(peak, Math.abs(acc)); }
    for (let i = 0; i < brown.length; i += 1) brown[i] /= peak;
    // Organ-like tone of the pad: the fundamental, a soft octave and a faint fifth above it.
    this.wave = ctx.createPeriodicWave(new Float32Array([0, 0, 0, 0]), new Float32Array([0, 1, 0.32, 0.12]));

    this.layers.wind = this.layer(this.filtered(this.noise, [['lowpass', 700]]));
    this.layers.rumble = this.layer(this.filtered(this.brown, [['lowpass', 160], ['highpass', 18]]), 1.3);
    // The roar crackles: its loudness is shaken by very slow noise, clipped.
    const crackle = ctx.createGain();
    crackle.gain.value = 0.55;
    const shake = ctx.createGain();
    shake.gain.value = 9;
    const clip = ctx.createWaveShaper();
    clip.curve = new Float32Array([-1, -1, 0, 1, 1]);
    const shakeLevel = ctx.createGain();
    shakeLevel.gain.value = 0.45;
    this.filtered(this.noise, [['lowpass', 38]]).connect(shake);
    shake.connect(clip);
    clip.connect(shakeLevel);
    shakeLevel.connect(crackle.gain);
    this.filtered(this.noise, [['highpass', 60], ['lowpass', 900]]).connect(crackle);
    this.layers.roar = this.layer(crackle, 0.56);
    // Entry: a rushing band of noise with a fast flutter.
    const flutter = ctx.createGain();
    flutter.gain.value = 0.75;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 7;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0.25;
    lfo.connect(lfoDepth);
    lfoDepth.connect(flutter.gain);
    lfo.start();
    this.filtered(this.noise, [['highpass', 180], ['lowpass', 2400]]).connect(flutter);
    this.layers.rush = this.layer(flutter);
    this.layers.hiss = this.layer(this.filtered(this.noise, [['highpass', 120], ['lowpass', 1400]]));
    // Dust storm: a deep tone under low, rolling wind.
    const storm = ctx.createGain();
    storm.gain.value = 1;
    this.filtered(this.noise, [['lowpass', 380]]).connect(storm);
    const stormTone = ctx.createOscillator();
    stormTone.frequency.value = 49;
    const stormToneLevel = ctx.createGain();
    stormToneLevel.gain.value = 0.35;
    stormTone.connect(stormToneLevel);
    stormToneLevel.connect(storm);
    stormTone.start();
    this.layers.storm = this.layer(storm, 0.2);
  }

  // A looping noise source through a chain of filters.
  private filtered(buffer: AudioBuffer, chain: [BiquadFilterType, number][]) {
    const ctx = this.ctx!;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    // Start each source at a different point so the layers do not share one noise pattern.
    source.start(0, Math.random() * buffer.duration);
    let node: AudioNode = source;
    for (const [type, frequency] of chain) {
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = frequency;
      filter.Q.value = 0.6;
      node.connect(filter);
      node = filter;
    }
    return node;
  }

  // A layer is silent until its level is raised; `scale` is its full loudness.
  private layer(input: AudioNode, scale = 1) {
    const ctx = this.ctx!;
    const trim = ctx.createGain();
    trim.gain.value = scale;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    input.connect(trim);
    trim.connect(gain);
    gain.connect(this.mix!);
    return gain;
  }

  private level(id: LayerId, value: number, timeConstant = 0.6) {
    const gain = this.layers[id];
    if (gain && this.ctx) gain.gain.setTargetAtTime(value, this.ctx.currentTime, timeConstant);
  }

  // Cross-fades to another chord. Each note is two slightly detuned voices, left and right,
  // with a slow swell of its own.
  private setChord(id: ChordId | null, level = 1) {
    const ctx = this.ctx;
    if (!ctx || !this.mix || !this.wave) return;
    const now = ctx.currentTime;
    if (this.chord && this.chord.id === id) {
      this.chord.gain.gain.setTargetAtTime(level * CHORDS[id].level, now, CHORD_FADE);
      return;
    }
    if (this.chord) {
      const old = this.chord;
      old.gain.gain.setTargetAtTime(0, now, CHORD_FADE);
      for (const source of old.sources) source.stop(now + CHORD_FADE * 6);
      window.setTimeout(() => old.gain.disconnect(), CHORD_FADE * 6000 + 200);
      this.chord = null;
    }
    if (!id) return;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(level * CHORDS[id].level, now, CHORD_FADE);
    gain.connect(this.mix);
    const sources: OscillatorNode[] = [];
    const notes = CHORDS[id].notes;
    notes.forEach((frequency, index) => {
      const note = ctx.createGain();
      note.gain.value = VOICE * (4 / notes.length);
      const swell = ctx.createOscillator();
      swell.frequency.value = 0.11 + 0.03 * index;
      const depth = ctx.createGain();
      depth.gain.value = VOICE * (4 / notes.length) * 0.18;
      swell.connect(depth);
      depth.connect(note.gain);
      swell.start(now + index * 0.7);
      sources.push(swell);
      for (const [detune, pan] of [[-5.2, -0.5], [5.2, 0.5]] as const) {
        const voice = ctx.createOscillator();
        voice.setPeriodicWave(this.wave!);
        voice.frequency.value = frequency;
        voice.detune.value = detune;
        const panner = ctx.createStereoPanner();
        panner.pan.value = pan;
        voice.connect(panner);
        panner.connect(note);
        voice.start(now);
        sources.push(voice);
      }
      note.connect(gain);
    });
    this.chord = { id, gain, sources };
  }

  // A low hit whose pitch falls, like a distant boom.
  private thump(frequency: number, seconds: number, peak: number, delay = 0) {
    const ctx = this.ctx;
    if (!ctx || !this.mix) return;
    const time = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(frequency, time);
    osc.frequency.exponentialRampToValueAtTime(frequency * 0.4, time + seconds);
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0, time);
    amp.gain.linearRampToValueAtTime(peak, time + 0.008);
    amp.gain.setTargetAtTime(0, time + 0.01, seconds / 4);
    osc.connect(amp);
    amp.connect(this.mix);
    osc.start(time);
    osc.stop(time + seconds * 1.6);
  }

  // A swell of filtered noise.
  private burst(attack: number, low: number, high: number, peak: number, seconds: number, delay = 0) {
    const ctx = this.ctx;
    if (!ctx || !this.mix || !this.noise) return;
    const time = ctx.currentTime + delay;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = low;
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = high;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0, time);
    amp.gain.linearRampToValueAtTime(peak, time + attack);
    amp.gain.setTargetAtTime(0, time + attack, seconds / 3);
    source.connect(highpass);
    highpass.connect(lowpass);
    lowpass.connect(amp);
    amp.connect(this.mix);
    source.start(time, Math.random() * this.noise.duration);
    source.stop(time + attack + seconds * 2);
  }

  private applyGain() {
    if (!this.ctx || !this.master) return;
    const target = !this.unlocked || this.muted ? 0 : this.reduced ? 0.22 : 1;
    const gain = this.master.gain;
    gain.cancelScheduledValues(this.ctx.currentTime);
    gain.setValueAtTime(gain.value, this.ctx.currentTime);
    gain.linearRampToValueAtTime(target, this.ctx.currentTime + 0.08);
  }

  private applyBed() {
    if (!this.ctx) return;
    // Boarding and the climb are one piece of music, entry and descent another: switching between
    // the two halves keeps following.
    if (this.bed === 'pad' || this.bed === 'launch') {
      if (this.following !== 'launch') this.launchState = { clock: Number.NEGATIVE_INFINITY, met: -1, beat: '' };
      this.keepUp('launch', () => this.followLaunch());
      return;
    }
    if (this.bed === 'entry' || this.bed === 'descent') {
      if (this.following !== 'landing') this.landingMet = Number.NaN;
      this.keepUp('landing', () => this.followLanding());
      return;
    }
    window.clearInterval(this.follow);
    this.following = null;
    const bed = BEDS[this.bed];
    this.setChord(bed.chord, bed.chordLevel);
    for (const id of Object.keys(this.layers) as LayerId[]) this.level(id, bed.layers[id] ?? 0, 0.5);
  }

  private keepUp(what: 'launch' | 'landing', step: () => void) {
    if (this.following === what) return;
    window.clearInterval(this.follow);
    this.following = what;
    step();
    this.follow = window.setInterval(step, 50);
  }

  // The landing: silence above the air, a rush that swells with the braking, the parachute's double
  // bang, wind in the lines, then the engines until the legs touch.
  private followLanding() {
    if (!this.ctx) return;
    const { met, load } = edlLive;
    const falling = met > 0 && met < FLIGHT.parachute;
    const hanging = met >= FLIGHT.parachute && met < FLIGHT.backshell;
    const burning = met >= POWERED.ignition && met < POWERED.touchdown;
    const power = burning ? (met < POWERED.final ? 0.5 : 0.34) : 0;
    const air = falling ? Math.min(1, load / 9) ** 0.7 : 0;
    this.setChord(met >= POWERED.touchdown ? 'dmaj' : 'bbLow', met >= POWERED.touchdown ? 0.75 : 1);
    this.level('rush', 0.4 * air, 0.12);
    this.level('hiss', hanging ? 0.1 : 0, 0.3);
    this.level('rumble', Math.max(power, 0.22 * air), 0.1);
    this.level('roar', power * 0.8, 0.1);
    this.level('storm', 0, 0.5);
    this.level('wind', met >= POWERED.touchdown ? 0.025 : 0, 0.8);
    // Moments, unless the film has just cut past them.
    const last = this.landingMet;
    this.landingMet = met;
    if (!(met - last < 3)) return;
    const crossed = (at: number) => last < at && met >= at;
    if (crossed(FLIGHT.cruiseSeparation)) { this.thump(70, 0.5, 0.35); this.burst(0.03, 500, 2600, 0.08, 0.5); }
    if (crossed(FLIGHT.parachute)) this.thump(90, 0.3, 0.4);
    if (crossed(FLIGHT.inflated)) { this.thump(58, 0.6, 0.55); this.burst(0.05, 300, 1800, 0.12, 1.2); }
    if (crossed(FLIGHT.heatShield)) this.thump(80, 0.4, 0.35);
    if (crossed(FLIGHT.legs)) { this.thump(120, 0.2, 0.22); this.thump(105, 0.25, 0.26, 0.9); }
    if (crossed(FLIGHT.backshell)) this.thump(62, 0.5, 0.45);
    if (crossed(POWERED.ignition)) this.burst(0.25, 60, 900, 0.16, 1.2);
    if (crossed(POWERED.touchdown)) this.thump(44, 0.9, 0.6);
  }

  // During the launch film the music follows the rocket itself: the chord moves on at liftoff,
  // booster separation and engine cutoff, and the rumble follows the thrust.
  private followLaunch() {
    if (!this.ctx) return;
    const { beat, clock, met } = launchLive;
    const last = this.launchState;
    // The film restarted, or jumped backwards (a skipped or reduced-motion film): start over.
    if (clock < last.clock - 2) { last.clock = Number.NEGATIVE_INFINITY; last.met = -1; }
    const ascent = beat === 'ascent';
    this.setChord(!ascent || met < MET.towerClear ? 'dmin' : met < MET.boosterSep ? 'bb' : met < MET.meco ? 'f' : 'c');
    this.level('wind', 0.05 * (ascent ? 0 : 1 - smooth(clock, -6.5, -4)), 0.25);
    // Thrust: engines idle up from T−6.36 s, full power at liftoff, easing off as the boosters
    // burn down, much quieter after they separate, and silent at main engine cutoff.
    let power = 0;
    if (beat === 'countdown') power = 0.35 * smooth(clock, -6.36, -5.5);
    if (ascent) {
      power = 0.35 + 0.65 * smooth(met, 0, 1.5);
      power *= 1 - 0.72 * smooth(met, 3, MET.boosterSep);
      power *= 1 - 0.8 * smooth(met, MET.boosterSep, MET.boosterSep + 6);
      power *= 1 - smooth(met, MET.meco - 2, MET.meco + 2);
    }
    this.level('rumble', power, 0.08);
    this.level('roar', power, 0.08);
    for (const id of ['rush', 'hiss', 'storm'] as const) this.level(id, 0, 0.5);

    // One-off sounds when the story crosses a moment. The first sample after a start or a jump
    // only records where the film is, so nothing already past is played all at once.
    const fresh = last.clock === Number.NEGATIVE_INFINITY;
    if (fresh) { last.clock = clock; last.met = ascent ? met : -1; last.beat = beat; return; }
    if (beat === 'countdown') {
      for (const at of [-4, -3, -2, -1]) if (last.clock < at && clock >= at) this.thump(78, 0.35, 0.16);
    }
    if (ascent) {
      const crossed = (at: number) => last.met < at && met >= at;
      if (crossed(0)) this.thump(40, 1.4, 0.55);
      if (crossed(MET.boosterSep)) { this.thump(62, 0.5, 0.5); this.thump(70, 0.5, 0.4, 0.12); }
      if (crossed(MET.abortJettison)) { this.thump(90, 0.4, 0.4); this.burst(0.03, 500, 3000, 0.16, 0.5); }
      if (crossed(MET.stageSep)) { this.thump(55, 0.6, 0.5); this.burst(0.25, 20, 240, 0.09, 1.2, 0.5); }
    }
    last.clock = clock;
    last.met = ascent ? met : -1;
    last.beat = beat;
  }
}

let singleton: MissionAudio | null = null;

export function missionAudio() {
  if (!singleton) singleton = new MissionAudio();
  return singleton;
}

export function bedFor(stage: string, storm: boolean, segment: 'earth' | 'transit' | 'mars' = 'mars', quietPad = false): AudioBed {
  if (storm && stage === 'SETTLEMENT') return 'storm';
  if (stage === 'LAUNCH_SELECT') return 'transit';
  if (stage === 'APPROACH') return segment === 'earth' ? (quietPad ? 'pad' : 'launch') : segment === 'transit' ? 'transit' : 'approach';
  if (stage === 'SITE_SELECT') return 'approach';
  if (stage === 'ENTRY') return 'entry';
  if (stage === 'DESCENT' || stage === 'TOUCHDOWN') return 'descent';
  if (stage === 'POST_LANDING' || stage === 'SETTLEMENT') return 'surface';
  return 'silent';
}

if (typeof window !== 'undefined') {
  const unlock = () => {
    missionAudio().unlock();
    window.removeEventListener('pointerdown', unlock, true);
    window.removeEventListener('keydown', unlock, true);
  };
  window.addEventListener('pointerdown', unlock, true);
  window.addEventListener('keydown', unlock, true);
}
