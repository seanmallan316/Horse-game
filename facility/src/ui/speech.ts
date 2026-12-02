/**
 * Read-aloud with the Web Speech API. Picks a friendly English voice, speaks slightly slowly and
 * strips HTML. Everything is a no-op where speechSynthesis isn't available.
 */
let voice: SpeechSynthesisVoice | null = null;
let picked = false;

export const canSpeak = (): boolean => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';

function pickVoice(): void {
  if (!canSpeak()) return;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return;
  picked = true;
  const prefs = ['Samantha', 'Google UK English Female', 'Google US English', 'Karen', 'Moira', 'Tessa', 'Microsoft Aria', 'Microsoft Jenny', 'Serena', 'Daniel'];
  for (const p of prefs) {
    const v = voices.find((x) => x.name.includes(p));
    if (v) {
      voice = v;
      return;
    }
  }
  voice = voices.find((x) => /^en(-|_)?(GB|US|AU)?/i.test(x.lang)) ?? voices.find((x) => x.lang.startsWith('en')) ?? null;
}

if (canSpeak()) {
  pickVoice();
  window.speechSynthesis.addEventListener?.('voiceschanged', pickVoice);
}

export function plainText(html: string): string {
  const d = document.createElement('div');
  d.innerHTML = html;
  return (d.textContent ?? '').replace(/\s+/g, ' ').trim();
}

export function speak(textOrHtml: string): void {
  if (!canSpeak()) return;
  const text = plainText(textOrHtml);
  if (!text) return;
  if (!picked) pickVoice();
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    if (voice) u.voice = voice;
    u.lang = voice?.lang ?? 'en-GB';
    u.rate = 0.95;
    u.pitch = 1.08;
    window.speechSynthesis.speak(u);
  } catch {
    /* ignore */
  }
}
