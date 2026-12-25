// All sound is generated in the browser, so there are no audio files.
export class Sound {
  constructor() {
    this.volumes = { effects: 0.6, music: 0.3 };
    this.battle = false;
  }

  // Browsers only allow sound after a click or key press.
  unlock() {
    if (this.context) {
      if (this.context.state === 'suspended') this.context.resume();
      return;
    }
    this.context = new AudioContext();
    this.effects = this.context.createGain();
    this.music = this.context.createGain();
    this.effects.connect(this.context.destination);
    this.music.connect(this.context.destination);
    const length = this.context.sampleRate;
    this.noise = this.context.createBuffer(1, length, length);
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < length; i += 1) samples[i] = Math.random() * 2 - 1;
    this.setVolumes(this.volumes);
    this.nextNote = this.context.currentTime + 0.2;
    this.step = 0;
    setInterval(() => this.playMusic(), 250);
  }

  setVolumes({ effects = this.volumes.effects, music = this.volumes.music }) {
    this.volumes = { effects, music };
    if (!this.context) return;
    this.effects.gain.value = effects;
    this.music.gain.value = music * 0.5;
  }

  tone(from, to, seconds, { type = 'sine', volume = 0.3, delay = 0, output = this.effects, attack = 0.005 } = {}) {
    if (!this.context) return;
    const start = this.context.currentTime + delay;
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(from, start);
    oscillator.frequency.exponentialRampToValueAtTime(to, start + seconds);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
    oscillator.connect(gain).connect(output);
    oscillator.start(start);
    oscillator.stop(start + seconds);
  }

  hiss(from, to, seconds, volume = 0.3, filterType = 'bandpass') {
    if (!this.context) return;
    const start = this.context.currentTime;
    const source = this.context.createBufferSource();
    const filter = this.context.createBiquadFilter();
    const gain = this.context.createGain();
    source.buffer = this.noise;
    source.loop = true;
    filter.type = filterType;
    filter.frequency.setValueAtTime(from, start);
    filter.frequency.exponentialRampToValueAtTime(to, start + seconds);
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
    source.connect(filter).connect(gain).connect(this.effects);
    source.start(start);
    source.stop(start + seconds);
  }

  melody(notes, spacing, options) {
    notes.forEach((note, i) => this.tone(note, note, 0.35, { type: 'triangle', delay: i * spacing, ...options }));
  }

  play(name) {
    const sounds = {
      swing: () => this.hiss(900, 3200, 0.16, 0.35),
      hit: () => { this.tone(170, 55, 0.2, { type: 'square', volume: 0.3 }); this.hiss(1800, 300, 0.14, 0.5); },
      critical: () => { this.tone(240, 45, 0.35, { type: 'sawtooth', volume: 0.35 }); this.hiss(3500, 300, 0.3, 0.6); },
      guard: () => this.tone(420, 640, 0.3, { type: 'triangle', volume: 0.3 }),
      heal: () => this.melody([523, 659, 784, 1047], 0.08),
      fire: () => this.hiss(300, 1100, 1, 0.8, 'lowpass'),
      slam: () => { this.tone(110, 30, 0.6, { volume: 0.7 }); this.hiss(400, 80, 0.45, 0.7, 'lowpass'); },
      bow: () => { this.tone(520, 130, 0.12, { type: 'triangle', volume: 0.35 }); this.hiss(2600, 900, 0.18, 0.3); },
      magic: () => { this.tone(300, 1300, 0.3, { type: 'sine', volume: 0.25 }); this.tone(450, 1900, 0.3, { type: 'triangle', volume: 0.12 }); },
      dodge: () => this.hiss(1500, 4200, 0.13, 0.25),
      key: () => this.tone(1400 + Math.random() * 500, 1200, 0.025, { type: 'square', volume: 0.05 }),
      query: () => this.melody([330, 311, 440, 415], 0.07, { type: 'square', volume: 0.14 }),
      rollback: () => { this.tone(1200, 180, 0.7, { type: 'sine', volume: 0.3 }); this.tone(900, 120, 0.7, { type: 'triangle', volume: 0.2 }); },
      forge: () => { this.melody([1760, 2093], 0.12, { type: 'square', volume: 0.16 }); this.hiss(5000, 2000, 0.12, 0.4); },
      win: () => this.melody([523, 659, 784, 1047, 1319], 0.11),
      level: () => this.melody([659, 784, 988, 1319, 1568], 0.1, { delay: 0.6 }),
      lose: () => this.melody([392, 349, 311, 262], 0.2),
      coin: () => this.melody([988, 1319], 0.07, { type: 'square', volume: 0.12 }),
      step: () => this.hiss(500, 250, 0.05, 0.07),
      click: () => this.tone(620, 480, 0.06, { type: 'triangle', volume: 0.15 }),
      encounter: () => this.melody([196, 233, 294, 392], 0.07, { type: 'sawtooth', volume: 0.14 }),
    };
    sounds[name]?.();
  }

  // Schedules soft chords a little ahead of time, with a pulse during battles.
  playMusic() {
    if (this.context.state !== 'running') return;
    if (this.nextNote < this.context.currentTime) this.nextNote = this.context.currentTime + 0.05;
    const calm = [[220, 262, 330], [175, 220, 262], [131, 196, 330], [196, 247, 294]];
    const tense = [[147, 175, 220], [139, 175, 208], [131, 156, 196], [147, 175, 233]];
    while (this.nextNote < this.context.currentTime + 0.6) {
      const beat = this.step % 8;
      const chord = (this.battle ? tense : calm)[Math.floor(this.step / 8) % 4];
      const delay = this.nextNote - this.context.currentTime;
      if (beat === 0) for (const note of chord) this.tone(note, note, 3.6, { volume: 0.1, delay, output: this.music, attack: 0.9 });
      if (this.battle) this.tone(chord[0] / 2, chord[0] / 2, 0.22, { type: 'triangle', volume: 0.3, delay, output: this.music });
      else if (Math.random() < 0.45) {
        const note = chord[Math.floor(Math.random() * 3)] * 2;
        this.tone(note, note, 1.2, { type: 'triangle', volume: 0.09, delay, output: this.music });
      }
      this.nextNote += this.battle ? 0.3 : 0.5;
      this.step += 1;
    }
  }
}
