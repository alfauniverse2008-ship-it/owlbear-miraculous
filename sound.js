// Som da transformação. Se existir "transformacao.mp3" na pasta, toca ele;
// se não, gera um som mágico (brilho subindo + impacto) com WebAudio.
const NS = "com.miraculous.transform";
const VOL_KEY = `${NS}/volume`;

export function getVolume() {
  try { const v = parseFloat(localStorage.getItem(VOL_KEY)); return isNaN(v) ? 0.6 : v; } catch { return 0.6; }
}
export function setVolume(v) {
  try { localStorage.setItem(VOL_KEY, String(v)); } catch {}
}

let actx;
export function synth(kind, swap = 2.3) {
  const vol = getVolume();
  if (vol <= 0) return;
  actx = actx || new (window.AudioContext || window.webkitAudioContext)();
  const ctx = actx;
  if (ctx.state === "suspended") ctx.resume();
  const t0 = ctx.currentTime + 0.05;
  const master = ctx.createGain();
  master.gain.value = vol * 0.5;
  master.connect(ctx.destination);

  const ping = (f, t, d, g = 0.3, type = "sine") => {
    const o = ctx.createOscillator(), e = ctx.createGain();
    o.type = type; o.frequency.value = f;
    e.gain.setValueAtTime(0.0001, t0 + t);
    e.gain.linearRampToValueAtTime(g, t0 + t + 0.01);
    e.gain.exponentialRampToValueAtTime(0.001, t0 + t + d);
    o.connect(e); e.connect(master);
    o.start(t0 + t); o.stop(t0 + t + d + 0.05);
  };
  const scale = [0, 2, 4, 7, 9];
  const note = (i) => 523.25 * Math.pow(2, (scale[((i % 5) + 5) % 5] + 12 * Math.floor(i / 5)) / 12);
  const thump = (t) => {
    const o = ctx.createOscillator(), e = ctx.createGain();
    o.frequency.setValueAtTime(110, t0 + t);
    o.frequency.exponentialRampToValueAtTime(40, t0 + t + 0.4);
    e.gain.setValueAtTime(0.7, t0 + t);
    e.gain.exponentialRampToValueAtTime(0.001, t0 + t + 0.5);
    o.connect(e); e.connect(master); o.start(t0 + t); o.stop(t0 + t + 0.6);
  };

  if (kind === "transform") {
    // vento mágico subindo
    const len = Math.floor(ctx.sampleRate * swap);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource(); src.buffer = buf;
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 2;
    bp.frequency.setValueAtTime(300, t0);
    bp.frequency.exponentialRampToValueAtTime(3500, t0 + swap);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t0);
    ng.gain.linearRampToValueAtTime(0.5, t0 + swap);
    src.connect(bp); bp.connect(ng); ng.connect(master); src.start(t0);
    // sininhos subindo
    const n = Math.floor(swap / 0.11);
    for (let i = 0; i < n; i++) ping(note(Math.floor(i * 0.6)), i * 0.11, 0.5, 0.1 + 0.12 * (i / n), "triangle");
    // impacto na hora da troca
    [1046.5, 1318.5, 1568, 2093].forEach((f) => ping(f, swap, 1.6, 0.22));
    thump(swap);
    for (let i = 0; i < 10; i++) ping(2000 + Math.random() * 2500, swap + 0.1 + i * 0.08, 0.35, 0.07);
  } else {
    for (let i = 0; i < 6; i++) ping(note(10 - i), i * 0.09, 0.4, 0.14, "triangle");
    ping(784, swap, 0.9, 0.18); ping(1046.5, swap, 1.0, 0.18);
  }
}

export function playSound(kind, swap) {
  if (getVolume() <= 0) return;
  if (kind === "transform") {
    const a = new Audio(new URL("transformacao.mp3", location.href).href);
    a.volume = getVolume();
    a.addEventListener("error", () => synth(kind, swap), { once: true });
    a.play().catch(() => {});
  } else {
    synth(kind, swap);
  }
}
