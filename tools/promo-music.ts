/**
 * The promo trailer's music, synthesized from code so no one's recording is used, in four parts
 * that follow the trailer's beats at 120 beats a minute: a soft pad under the name, a tense,
 * sparse pulse under the problem with a riser into the fix, a full groove (drums, bass, pad and a
 * plucked arpeggio) from the fix to the close, and a hit and a held chord under the end card.
 * Noise comes from a seeded generator, so the track is the same on every run. The family's other
 * trailers are made the same way, each in its own key.
 */

const sampleRateInHertz = 44_100;

/** One beat at 120 beats a minute, in seconds; every cut of the trailer falls on one. */
export const beatSeconds = 0.5;

/** Where the music changes, in seconds from the start, and its chords as MIDI note numbers. */
export interface MusicPlan {
  readonly totalSeconds: number;
  /** The problem starts: the tense pulse. */
  readonly problemSeconds: number;
  /** The fix starts: a hit, and the full groove. */
  readonly fixSeconds: number;
  /** The end card: the last hit and the held chord. */
  readonly closeSeconds: number;
  /** The chords under the problem, one a bar (two seconds), as MIDI notes. */
  readonly problemChords: readonly (readonly number[])[];
  /** The chords of the groove, one a bar, the first note of each the bass's root. */
  readonly grooveChords: readonly (readonly number[])[];
  /** The chord the end card holds. */
  readonly closingChord: readonly number[];
  /** When the subtract stroke sweeps, if the cut has one: the family's sting plays on it. */
  readonly subtractSeconds?: number;
}

/** The two channels of the mix, the same length. */
interface StereoMix {
  readonly left: Float32Array;
  readonly right: Float32Array;
}

/** Returns a generator of numbers in [0, 1), the same sequence for the same seed (mulberry32). */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** A MIDI note's frequency, in hertz. */
function frequencyOf(midiNote: number): number {
  return 440 * 2 ** ((midiNote - 69) / 12);
}

/** Samples a voice of a length from a function of time. */
function voiceOf(lengthSeconds: number, sampleAt: (timeSeconds: number) => number): Float32Array {
  const sampleCount = Math.round(lengthSeconds * sampleRateInHertz);
  const voice = new Float32Array(sampleCount);
  for (let sampleIndex = 0; sampleIndex < sampleCount; sampleIndex += 1) {
    voice[sampleIndex] = sampleAt(sampleIndex / sampleRateInHertz);
  }
  return voice;
}

/** A one-pole low-pass filter at a cutoff, in hertz. */
function lowPassed(voice: Float32Array, cutoffInHertz: number): Float32Array {
  const smoothing = 1 - Math.exp((-2 * Math.PI * cutoffInHertz) / sampleRateInHertz);
  const filteredVoice = new Float32Array(voice.length);
  let previousSample = 0;
  for (let sampleIndex = 0; sampleIndex < voice.length; sampleIndex += 1) {
    previousSample += smoothing * ((voice[sampleIndex] ?? 0) - previousSample);
    filteredVoice[sampleIndex] = previousSample;
  }
  return filteredVoice;
}

/** The voice minus its low-passed self: a one-pole high-pass filter. */
function highPassed(voice: Float32Array, cutoffInHertz: number): Float32Array {
  const lowPart = lowPassed(voice, cutoffInHertz);
  return voice.map((sample, sampleIndex) => sample - (lowPart[sampleIndex] ?? 0));
}

/** A sawtooth from its harmonics below 8 kHz, so it never aliases. */
function sawtooth(frequencyInHertz: number, timeSeconds: number): number {
  const harmonicCount = Math.max(1, Math.floor(8000 / frequencyInHertz));
  let sum = 0;
  for (let harmonic = 1; harmonic <= Math.min(harmonicCount, 24); harmonic += 1) {
    sum += Math.sin(2 * Math.PI * frequencyInHertz * harmonic * timeSeconds) / harmonic;
  }
  return sum * 0.55;
}

/** Seeded white noise of a length. */
function noise(lengthSeconds: number, seed: number): Float32Array {
  const random = seededRandom(seed);
  return voiceOf(lengthSeconds, () => random() * 2 - 1);
}

/** The kick: a sine falling from 120 to 45 Hz, dying in a quarter second. */
function kick(): Float32Array {
  let phase = 0;
  return voiceOf(0.35, (timeSeconds) => {
    const frequency = 45 + 75 * Math.exp(-timeSeconds * 30);
    phase += (2 * Math.PI * frequency) / sampleRateInHertz;
    return Math.sin(phase) * Math.exp(-timeSeconds * 9);
  });
}

/** The closed hi-hat: high-passed noise, a twentieth of a second. */
function hiHat(seed: number): Float32Array {
  const hiss = highPassed(noise(0.08, seed), 7000);
  return hiss.map(
    (sample, sampleIndex) => sample * Math.exp((-sampleIndex / sampleRateInHertz) * 60),
  );
}

/** The clap on beats two and four: band-limited noise with a short tail. */
function clap(seed: number): Float32Array {
  const hiss = lowPassed(highPassed(noise(0.25, seed), 900), 3500);
  return hiss.map(
    (sample, sampleIndex) => sample * 1.6 * Math.exp((-sampleIndex / sampleRateInHertz) * 18),
  );
}

/** A bass note: a low-passed sawtooth with a short release. */
function bassNote(midiNote: number, lengthSeconds: number): Float32Array {
  const frequency = frequencyOf(midiNote);
  const tone = voiceOf(lengthSeconds, (timeSeconds) => {
    const release = Math.min(1, (lengthSeconds - timeSeconds) / 0.04);
    return sawtooth(frequency, timeSeconds) * Math.min(1, timeSeconds / 0.005) * release;
  });
  return lowPassed(tone, 420);
}

/** A pad chord: detuned sawtooths, soft at both ends, low-passed. */
function padChord(midiNotes: readonly number[], lengthSeconds: number): Float32Array {
  const tone = voiceOf(lengthSeconds, (timeSeconds) => {
    const envelope =
      Math.min(1, timeSeconds / 0.35) * Math.min(1, (lengthSeconds - timeSeconds) / 0.3);
    let sum = 0;
    for (const midiNote of midiNotes) {
      const frequency = frequencyOf(midiNote);
      sum += sawtooth(frequency * 1.003, timeSeconds) + sawtooth(frequency * 0.997, timeSeconds);
    }
    return (sum / midiNotes.length) * envelope;
  });
  return lowPassed(tone, 1400);
}

/** A plucked note: a sine and its octave, dying fast. */
function pluck(midiNote: number): Float32Array {
  const frequency = frequencyOf(midiNote);
  return voiceOf(0.45, (timeSeconds) => {
    const envelope = Math.min(1, timeSeconds / 0.003) * Math.exp(-timeSeconds * 9);
    return (
      (Math.sin(2 * Math.PI * frequency * timeSeconds) +
        0.35 * Math.sin(4 * Math.PI * frequency * timeSeconds)) *
      envelope
    );
  });
}

/** A riser: noise whose filter opens and whose level climbs over its length. */
function riser(lengthSeconds: number, seed: number): Float32Array {
  const hiss = highPassed(noise(lengthSeconds, seed), 1500);
  return hiss.map((sample, sampleIndex) => {
    const progress = sampleIndex / hiss.length;
    return sample * progress ** 2.2;
  });
}

/** The hit on the fix and the close: a kick, a noise burst and a low chord. */
function impact(seed: number, chord: readonly number[]): Float32Array {
  const burst = lowPassed(noise(1.2, seed), 2500).map(
    (sample, sampleIndex) => sample * Math.exp((-sampleIndex / sampleRateInHertz) * 5),
  );
  const low = padChord(
    chord.map((midiNote) => midiNote - 12),
    1.2,
  );
  const thump = kick();
  return burst.map(
    (sample, sampleIndex) =>
      sample * 0.5 + (low[sampleIndex] ?? 0) * 0.6 + (thump[sampleIndex] ?? 0) * 1.2,
  );
}

/** Adds a voice into both channels at a time, at a gain and a pan (-1 left to 1 right). */
function place(
  mix: StereoMix,
  voice: Float32Array,
  startSeconds: number,
  gain: number,
  pan = 0,
): void {
  const startSample = Math.round(startSeconds * sampleRateInHertz);
  const leftGain = gain * Math.min(1, 1 - pan);
  const rightGain = gain * Math.min(1, 1 + pan);
  for (let sampleIndex = 0; sampleIndex < voice.length; sampleIndex += 1) {
    const mixIndex = startSample + sampleIndex;
    if (mixIndex >= mix.left.length) return;
    const sample = voice[sampleIndex] ?? 0;
    mix.left[mixIndex] = (mix.left[mixIndex] ?? 0) + sample * leftGain;
    mix.right[mixIndex] = (mix.right[mixIndex] ?? 0) + sample * rightGain;
  }
}

/** The times from a start up to (not including) an end, a step apart. */
function stepsBetween(startSeconds: number, endSeconds: number, stepSeconds: number): number[] {
  const stepCount = Math.round((endSeconds - startSeconds) / stepSeconds);
  return Array.from(
    { length: stepCount },
    (_unused, stepIndex) => startSeconds + stepIndex * stepSeconds,
  );
}

/**
 * The family's sting, the same shape in every trailer: a soft swish, then three bright plucks
 * rising root, fifth, octave, two octaves above a root. It plays on the subtract stroke and again
 * on the end card, so the family is known by ear too.
 */
function placeFamilySting(mix: StereoMix, rootMidi: number, atSeconds: number): void {
  const swish = lowPassed(noise(0.35, 4242), 2400).map(
    (sample, sampleIndex) =>
      sample * Math.sin((Math.PI * sampleIndex) / (0.35 * sampleRateInHertz)),
  );
  place(mix, swish, atSeconds, 0.22);
  [0, 7, 12].forEach((interval, noteIndex) => {
    place(
      mix,
      pluck(rootMidi + 24 + interval),
      atSeconds + 0.18 + noteIndex * 0.09,
      0.2,
      -0.3 + noteIndex * 0.3,
    );
  });
}

/** Renders the whole track, as two channels at 44.1 kHz. */
function renderMix(plan: MusicPlan): StereoMix {
  const sampleCount = Math.round(plan.totalSeconds * sampleRateInHertz);
  const mix: StereoMix = {
    left: new Float32Array(sampleCount),
    right: new Float32Array(sampleCount),
  };
  const barSeconds = 4 * beatSeconds;
  const firstGrooveChord = plan.grooveChords[0] ?? [];

  // The name: a soft pad of the groove's first chord, swelling in.
  place(mix, padChord(firstGrooveChord, plan.problemSeconds + 0.3), 0, 0.22);

  // The problem: its chords a bar each, a pulse of bass eighths, a ticking hat, and a riser.
  stepsBetween(plan.problemSeconds, plan.fixSeconds, barSeconds).forEach((barStart, barIndex) => {
    const chord = plan.problemChords[barIndex % plan.problemChords.length] ?? [];
    const barLength = Math.min(barSeconds, plan.fixSeconds - barStart);
    place(mix, padChord(chord, barLength + 0.1), barStart, 0.2);
    const root = (chord[0] ?? 48) - 12;
    for (const eighth of stepsBetween(barStart, barStart + barLength, beatSeconds / 2)) {
      place(mix, bassNote(root, beatSeconds / 2 - 0.02), eighth, 0.22);
    }
  });
  stepsBetween(plan.problemSeconds, plan.fixSeconds, beatSeconds).forEach((beat, beatIndex) => {
    place(mix, hiHat(100 + beatIndex), beat, 0.18, 0.3);
  });
  const riserSeconds = 2 * beatSeconds * 2;
  place(mix, riser(riserSeconds, 9), plan.fixSeconds - riserSeconds, 0.3);

  // The groove: from the fix to the close.
  place(mix, impact(11, firstGrooveChord), plan.fixSeconds, 0.7);
  stepsBetween(plan.fixSeconds, plan.closeSeconds, barSeconds).forEach((barStart, barIndex) => {
    const chord = plan.grooveChords[barIndex % plan.grooveChords.length] ?? [];
    const barLength = Math.min(barSeconds, plan.closeSeconds - barStart);
    place(mix, padChord(chord, barLength + 0.05), barStart, 0.17);
    const root = (chord[0] ?? 48) - 24;
    const arpeggio = [chord[0], chord[1], chord[2], chord[1]].map((note) => (note ?? 60) + 12);
    stepsBetween(barStart, barStart + barLength, beatSeconds / 2).forEach((eighth, eighthIndex) => {
      const bassMidi = eighthIndex % 2 === 0 ? root : root + 12;
      place(mix, bassNote(bassMidi, beatSeconds / 2 - 0.03), eighth, 0.3);
      const arpeggioNote = arpeggio[eighthIndex % arpeggio.length] ?? 72;
      place(mix, pluck(arpeggioNote), eighth, 0.1, eighthIndex % 2 === 0 ? -0.4 : 0.4);
      // A soft echo of the pluck, three eighths later, on the other side.
      place(mix, pluck(arpeggioNote), eighth + 0.375, 0.035, eighthIndex % 2 === 0 ? 0.6 : -0.6);
      place(
        mix,
        hiHat(500 + barIndex * 8 + eighthIndex),
        eighth,
        eighthIndex % 2 === 0 ? 0.12 : 0.2,
        0.25,
      );
    });
    stepsBetween(barStart, barStart + barLength, beatSeconds).forEach((beat, beatIndex) => {
      place(mix, kick(), beat, 0.55);
      if (beatIndex % 2 === 1) place(mix, clap(900 + barIndex * 4 + beatIndex), beat, 0.22, -0.1);
    });
  });

  // The close: the last hit and the held chord, fading out.
  place(mix, impact(21, plan.closingChord), plan.closeSeconds, 0.7);
  const closingLength = plan.totalSeconds - plan.closeSeconds;
  const closingPad = padChord(
    [...plan.closingChord, (plan.closingChord[0] ?? 60) + 12],
    closingLength,
  ).map(
    (sample, sampleIndex) =>
      sample *
      Math.min(1, (closingLength - sampleIndex / sampleRateInHertz) / (closingLength * 0.6)),
  );
  place(mix, closingPad, plan.closeSeconds, 0.24);
  const stingRoot = ((plan.closingChord[0] ?? 60) % 12) + 48;
  if (plan.subtractSeconds !== undefined) placeFamilySting(mix, stingRoot, plan.subtractSeconds);
  placeFamilySting(mix, stingRoot, plan.closeSeconds + 0.6);
  for (const [noteIndex, midiNote] of plan.closingChord.entries()) {
    place(
      mix,
      pluck(midiNote + 12),
      plan.closeSeconds + noteIndex * 0.12,
      0.12,
      noteIndex % 2 === 0 ? -0.3 : 0.3,
    );
  }
  return mix;
}

/** Renders the track for a plan as a 16-bit stereo WAV file, its peak at -1 dBFS, softly limited. */
export function promoMusicWav(plan: MusicPlan): Buffer {
  const mix = renderMix(plan);
  let peak = 0;
  for (const channel of [mix.left, mix.right]) {
    for (const sample of channel) peak = Math.max(peak, Math.abs(Math.tanh(sample)));
  }
  const gain = peak > 0 ? 0.89 / peak : 1;
  const sampleCount = mix.left.length;
  const dataBytes = sampleCount * 4;
  const wav = Buffer.alloc(44 + dataBytes);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + dataBytes, 4);
  wav.write("WAVE", 8);
  wav.write("fmt ", 12);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(2, 22);
  wav.writeUInt32LE(sampleRateInHertz, 24);
  wav.writeUInt32LE(sampleRateInHertz * 4, 28);
  wav.writeUInt16LE(4, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(dataBytes, 40);
  for (let sampleIndex = 0; sampleIndex < sampleCount; sampleIndex += 1) {
    const left = Math.tanh(mix.left[sampleIndex] ?? 0) * gain;
    const right = Math.tanh(mix.right[sampleIndex] ?? 0) * gain;
    wav.writeInt16LE(Math.round(left * 32767), 44 + sampleIndex * 4);
    wav.writeInt16LE(Math.round(right * 32767), 46 + sampleIndex * 4);
  }
  return wav;
}
