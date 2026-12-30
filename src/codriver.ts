import { volume } from './volume';
import { NoteFocus } from './noteFocus';
import { CALL_RATE, speechSeconds, SAMPLE_CALL, type Lang, type PaceNote } from './physics/pacenotes';
import { lang } from './i18n';
import { settings } from './settings';

/** The voices the co-driver can read with: those speaking the UI language, else English ones; voices on this computer first. */
export function codriverVoices(): SpeechSynthesisVoice[] {
  if (!('speechSynthesis' in window)) return [];
  const voices = speechSynthesis.getVoices();
  const find = (l: Lang) =>
    voices.filter((v) => v.lang.toLowerCase().replace('_', '-').startsWith(l)).sort((a, b) => Number(b.localService) - Number(a.localService));
  // Without a voice in the UI language the notes are read in English, with an English voice.
  const own = find(lang);
  return own.length ? own : find('en');
}

/** The voice chosen in the settings, or the first one when it is gone or none was chosen. */
function chosenVoice() {
  const all = codriverVoices();
  return all.find((v) => v.voiceURI === settings.codriver) ?? all[0] ?? null;
}

function speak(voice: SpeechSynthesisVoice, text: Record<Lang, string>, focus?: NoteFocus) {
  const level = volume('master') * volume('voice');
  if (!settings.sound || level === 0) return;
  const u = new SpeechSynthesisUtterance(text[voice.lang.toLowerCase().startsWith('sv') ? 'sv' : 'en']);
  u.voice = voice;
  u.lang = voice.lang;
  u.rate = CALL_RATE;
  u.volume = level;
  focus?.track(u);
  speechSynthesis.speak(u);
  return u;
}

/** A call as on a stage, when the voice row is highlighted in the settings. */
export function previewVoice(voice: SpeechSynthesisVoice) {
  speechSynthesis.cancel();
  speak(voice, SAMPLE_CALL);
}

/** The co-driver's voice via the browser's built-in speech synthesis; no audio files. */
export class CoDriver {
  /** true when the browser has loaded its voices but none of them speaks the UI language or English. */
  missingVoice = false;

  private focus: NoteFocus;
  private busyUntil = 0;

  get queuedSeconds() {
    return Math.max(0, (this.busyUntil - performance.now()) / 1000);
  }
  private split?: SpeechSynthesisUtterance;

  constructor(change: (active: boolean) => void) {
    this.focus = new NoteFocus(change);
    if (!('speechSynthesis' in window)) {
      this.missingVoice = true;
      return;
    }
    // Voices load asynchronously; the list can be empty until voiceschanged has fired.
    const check = () => {
      if (speechSynthesis.getVoices().length) this.missingVoice = !chosenVoice();
    };
    check();
    speechSynthesis.addEventListener('voiceschanged', check);
  }

  say(notes: PaceNote[]) {
    if (this.split) this.stop(); // A safety call always preempts an optional update.
    if (!settings.voice || this.missingVoice) return;
    const voice = chosenVoice();
    // Without a voice the browser reads with its default voice in the wrong language. Better silent.
    if (!voice) return;
    const text = { sv: notes.map((n) => n.speech.sv).join(', '), en: notes.map((n) => n.speech.en).join(', ') };
    const call = speak(voice, text, this.focus);
    if (!call) return;
    // End events can be missing. Let the estimate expire even then.
    const until = Math.max(performance.now(), this.busyUntil) + speechSeconds(text) * 1000;
    this.busyUntil = until;
    const done = () => {
      if (this.busyUntil === until) this.busyUntil = 0;
    };
    call.addEventListener('end', done);
    call.addEventListener('error', done);
  }

  /** Never queue an outdated estimate, or interrupt a pace note or the voice preview. */
  reportSplit(text: Record<Lang, string>) {
    if (!settings.voice || this.missingVoice || this.queuedSeconds > 0 || speechSynthesis.speaking || speechSynthesis.pending || speechSynthesis.paused) return;
    const voice = chosenVoice();
    if (!voice || !voice.lang.toLowerCase().startsWith(lang)) return;
    const u = speak(voice, text, this.focus);
    if (!u) return;
    this.split = u;
    const clear = () => { if (this.split === u) this.split = undefined; };
    u.addEventListener('end', clear);
    u.addEventListener('error', clear);
    setTimeout(() => { if (this.split === u) this.stop(); }, 2500);
  }

  /** Silences anything queued, e.g. on restart. */
  stop() {
    this.busyUntil = 0;
    this.split = undefined;
    this.focus.stop();
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  }
}
