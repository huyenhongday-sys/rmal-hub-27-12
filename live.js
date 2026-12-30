/* Trình chiếu trực tiếp: nạp khi mở qua MO_TRINH_CHIEU.command, hoặc ở trang web trinh-chieu.html (RMAL_WEB: không có máy chủ, nên không có remote iPhone và Parakeet). */
(() => {
"use strict";
const WEB = !!window.RMAL_WEB;
const post = (u, b) => fetch(u, { method: "POST", body: b === undefined ? "" : b instanceof ArrayBuffer ? b : JSON.stringify(b) });
const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} } };

/* ===== Tai nghe ngoài Chrome: Apple (dự phòng) và Parakeet (phòng vang). Hub gọi y như bộ nghe của Chrome. ===== */
const Native = window.SpeechRecognition || window.webkitSpeechRecognition;
const ear = { ok: false, pk: false, tai: store.get("rmal_tai") || "chrome", cur: null, lvl: 0, hong: () => {} };
const useEar = local => ear.tai === "parakeet" && ear.pk ? "parakeet" : ear.ok && (ear.tai === "apple" || !local) ? "apple" : "";
function earMsg(m) {
  const c = ear.cur; if (!c || m.n !== c.n) return;
  const e = m.ear, rec = c.rec;
  if (e.end || e.error) { earOff(c); if (c.eng === "parakeet") ear.hong(); rec.onend && rec.onend(); return; }
  if (e.t === undefined) return;
  c.seg[e.id] = Object.assign([{ transcript: e.t, confidence: 1 }], { isFinal: e.f });
  if (e.t.trim()) rec.onspeechstart && rec.onspeechstart();
  rec.onresult && rec.onresult({ results: c.seg.filter(Boolean), resultIndex: Math.max(0, c.seg.length - 1) });
}
function earOff(c) {
  if (ear.cur === c) { ear.cur = null; ear.lvl = 0; }
  c.dead = true; if (c.own) c.stream.getTracks().forEach(t => t.stop());
  if (c.ctx) c.ctx.close().catch(() => {});
  if (c.n) post("/ear/stop?n=" + c.n).catch(() => {});
}
async function earOn(rec, track, eng) {
  if (ear.cur) earOff(ear.cur);
  const c = ear.cur = { rec, eng, seg: [], n: 0, own: !track }, fail = er => { earOff(c); rec.onerror && rec.onerror({ error: er }); rec.onend && rec.onend(); };
  try { c.stream = track ? new MediaStream([track]) : await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true } }); }
  catch (e) { fail(e.name === "NotFoundError" ? "audio-capture" : "not-allowed"); return; }
  if (c.dead) { c.own && c.stream.getTracks().forEach(t => t.stop()); return; }
  try { c.n = (await (await post("/ear/start" + (eng === "parakeet" ? "?e=parakeet" : ""))).json()).n; } catch (e) {}
  if (!c.n) { if (eng === "parakeet") ear.hong(); fail("network"); return; }
  if (c.dead) { post("/ear/stop?n=" + c.n); return; }
  c.ctx = new AudioContext({ sampleRate: 16000 }); c.ctx.resume();
  const pr = c.ctx.createScriptProcessor(2048, 1, 1); let line = Promise.resolve(), agcGain = 1, agcFloor = 0.003;
  if (ear.lai && eng === "parakeet") for (const o of ear.lai) line = line.then(() => c.dead || post("/ear/audio?n=" + c.n, o.buffer)).catch(() => {});   // nghe lại mấy giây Chrome bỏ lỡ
  ear.lai = null;
  pr.onaudioprocess = ev => {
    if (c.dead) return;
    const f = ev.inputBuffer.getChannelData(0), o = new Int16Array(f.length); let e = 0;
    for (let i = 0; i < f.length; i++) e += f[i] * f[i];
    const rms = Math.sqrt(e / f.length) + 1e-7;
    agcFloor = rms < agcFloor ? agcFloor * 0.88 + rms * 0.12 : agcFloor * 0.996 + rms * 0.004;
    const des = rms > Math.max(0.0006, agcFloor * 1.6) ? Math.max(1, Math.min(6, 0.065 / rms)) : 1;
    const al = des < agcGain ? 0.45 : 0.14;
    agcGain = (1 - al) * agcGain + al * des;
    let e2 = 0, peak = 0;
    for (let i = 0; i < f.length; i++) { const v = Math.abs(f[i] * agcGain); if (v > peak) peak = v; }
    const soft = peak > 0.85;
    for (let i = 0; i < f.length; i++) { let v = f[i] * agcGain; if (soft) v = Math.tanh(v); e2 += v * v; o[i] = Math.max(-1, Math.min(1, v)) * 32767; }
    ear.lvl = Math.min(100, Math.round(Math.sqrt(Math.sqrt(e2 / f.length)) * 115));
    line = line.then(() => c.dead || post("/ear/audio?n=" + c.n, o.buffer)).catch(() => {});
  };
  c.ctx.createMediaStreamSource(c.stream).connect(pr); pr.connect(c.ctx.destination); c.pr = pr;
  rec.onstart && rec.onstart();
}
/* ===== Mic iPhone: tiếng từ remote về đây thành một đường tiếng, đưa vào bộ nghe thay mic laptop. Mất tiếng thì tự về mic laptop. ===== */
const pm = { on: false, ctx: null, dest: null, t: 0, last: -1e5, mute: -1e5, doi: () => {} };
function pmPcm(b64) {
  const now = performance.now(); if (now - pm.mute < 1500) return;                 // vừa bấm tắt, bỏ mấy mẩu tiếng về trễ
  pm.last = now;
  if (!pm.ctx) {
    pm.ctx = new AudioContext({ sampleRate: 16000 }); pm.dest = pm.ctx.createMediaStreamDestination();
    const z = pm.ctx.createConstantSource(); z.offset.value = 0; z.connect(pm.dest); z.start();
  }
  if (pm.ctx.state !== "running") { pm.ctx.resume().catch(() => {}); return; }     // trang chưa được bấm lần nào: Chrome chưa cho chạy tiếng
  const raw = atob(b64), n = raw.length >> 1; if (!n) return;
  const bf = pm.ctx.createBuffer(1, n, 16000), f = bf.getChannelData(0), at = pm.ctx.currentTime;
  for (let i = 0; i < n; i++) { const v = raw.charCodeAt(2 * i) | raw.charCodeAt(2 * i + 1) << 8; f[i] = (v > 32767 ? v - 65536 : v) / 32768; }
  if (pm.t < at + .01) pm.t = at + .12;                                            // đệm nhỏ để mạng chập chờn không làm rớt chữ
  const s = pm.ctx.createBufferSource(); s.buffer = bf; s.connect(pm.dest); s.start(pm.t); pm.t += n / 16000;
  if (!pm.on) { pm.on = true; pm.doi(true); }
}
const pmOff = () => { if (pm.on) { pm.on = false; pm.t = 0; pm.doi(false); } };
const pmState = () => pm.on ? "on" : performance.now() - pm.last < 1500 && pm.ctx && pm.ctx.state !== "running" ? "ngu" : "";
setInterval(() => { if (pm.on && performance.now() - pm.last > 3000) { pmOff(); pm.mat && pm.mat(); } }, 500);
/* ===== Canh phòng vang (26/12): Chrome vẫn báo "đang nghe" mà gần như không ra chữ hoặc ra chữ rác không tiến được câu.
   Có tiếng nói mà chữ không về / không bám câu thì tự đổi sang Parakeet và cho nghe lại mấy giây vừa hụt. Chỉ trong lần mở này. ===== */
const canh = { rec: null, tat: false, st: null, src: null, ctx: null, buf: [], amb: [], win: [], chu: [], max: 0, last: 0, doi: () => {}, lac: () => false };
const CANH = { cua: 5000, tieng: 3400, chu: 2, nhip: 2.5 };                        // trong 5 giây có 3,4 giây tiếng nói mà thêm không quá 2 chữ. Tiếng nói lên xuống (to gấp 2,5 lần nhỏ); quạt, máy lạnh kêu đều thì không tính
function canhTat() {
  if (canh.st && canh.own) canh.st.getTracks().forEach(t => t.stop());
  if (canh.ctx) canh.ctx.close().catch(() => {});
  canh.st = canh.ctx = canh.src = null; canh.buf = []; canh.win = []; ear.lvl = 0;
}
async function canhBat(rec) {
  const now0 = performance.now();
  canh.rec = rec; canh.max = 0; canh.chu = []; canh.win = []; canh.last = now0;
  const src = pm.on ? "ip" : "lap"; if (canh.src === src) return;
  canhTat(); canh.src = src; canh.amb = [];
  let st; const own = src === "lap";
  try { st = own ? await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true } }) : pm.dest.stream; } catch (e) { if (canh.src === src) canh.src = null; return; }
  if (canh.src !== src || canh.st) { own && st.getTracks().forEach(t => t.stop()); return; }
  const cx = new AudioContext({ sampleRate: 16000 }), pr = cx.createScriptProcessor(2048, 1, 1);
  canh.st = st; canh.own = own; canh.ctx = cx; canh.pr = pr; cx.resume().catch(() => {});
  pr.onaudioprocess = ev => {
    if (canh.ctx !== cx) return;
    const f = ev.inputBuffer.getChannelData(0), o = new Int16Array(f.length), now = performance.now(), ms = f.length / 16; let e = 0;
    for (let i = 0; i < f.length; i++) { e += f[i] * f[i]; o[i] = Math.max(-1, Math.min(1, f[i])) * 32767; }
    e = Math.sqrt(e / f.length);
    ear.lvl = Math.min(100, Math.round(Math.sqrt(e) * 115));
    if (!WEB && e > 0.0035 && now - (canh.vpAt || 0) > 140) {
      canh.vpAt = now;
      post("/voice/audio", o.buffer).catch(() => {});
    }
    canh.buf.push([now, o]); while (canh.buf.length && now - canh.buf[0][0] > 9000) canh.buf.shift();
    canh.amb.push(e); if (canh.amb.length > 160) canh.amb.shift();
    const nen = canh.amb.length < 24 ? 1 : [...canh.amb].sort((a, b) => a - b)[canh.amb.length / 10 | 0];
    canh.win.push([now, e > Math.max(.004, Math.min(.03, nen * 3)) ? ms : 0, e]); while (canh.win.length && now - canh.win[0][0] > CANH.cua) canh.win.shift();
    canhXet(now);
  };
  cx.createMediaStreamSource(st).connect(pr); pr.connect(cx.destination);
}
function canhChu(ev) {
  let n = 0; for (const r of ev.results) n += r[0].transcript.split(/\s+/).filter(Boolean).length;
  if (n > canh.max) { const now = performance.now(); canh.chu.push([now, n - canh.max]); canh.max = n; if (canh.chu.length > 60) canh.chu.shift(); canh.last = now; }
}
function canhXet(now) {
  if (!canh.rec || canh.tat || !ear.pk || ear.tai !== "chrome") return;
  const tieng = canh.win.reduce((a, x) => a + x[1], 0), them = canh.chu.reduce((a, x) => a + (now - x[0] < CANH.cua ? x[1] : 0), 0);
  if (tieng < CANH.tieng || (them > CANH.chu && !canh.lac())) return;
  const to = canh.win.map(x => x[2]).sort((a, b) => a - b), n = to.length;
  if (to[n * .9 | 0] < to[n * .1 | 0] * CANH.nhip) return;                           // ồn đều, không phải người nói
  const rec = canh.rec, tu = Math.max(now - 8000, (canh.lac() ? now - 6000 : Math.min(canh.last, now - CANH.cua)) - 500);
  ear.lai = canh.buf.filter(x => x[0] >= tu).map(x => x[1]);
  canh.rec = null; canhTat(); ear.tai = "parakeet"; canh.doi();
  Native.prototype.abort.call(rec);                                                 // Hub thấy bộ nghe dừng thì tự nối lại, lần này bằng Parakeet
}
function guiNghePhong(ev) {
  if (WEB || !ev || !ev.results || !ev.results.length) return;
  if (this && this !== guiNghePhong.rec) { guiNghePhong.rec = this; guiNghePhong.done = 0; }
  if (ev.results.length < (guiNghePhong.done || 0)) guiNghePhong.done = 0;
  const start = Math.max(guiNghePhong.done || 0, typeof ev.resultIndex === "number" ? ev.resultIndex : ev.results.length - 1);
  for (let i = start; i < ev.results.length; i++) {
    const r = ev.results[i], t = r && r[0] && String(r[0].transcript || "").trim();
    const f = !!(r && r.isFinal);
    if (f && i >= (guiNghePhong.done || 0)) guiNghePhong.done = i + 1;
    if (!t) continue;
    const now = performance.now();
    if (!f && now - (guiNghePhong.t || 0) < 750) continue;
    if (f && guiNghePhong.cu === t && now - (guiNghePhong.ft || 0) < 1500) continue;
    guiNghePhong.t = now; if (f) { guiNghePhong.cu = t; guiNghePhong.ft = now; }
    post("/tro-ly/nghe", { t, f }).catch(() => {});
  }
}
if (Native) {
  class Tai extends Native {
    start(track) {
      if (!track && pm.on) track = pm.dest.stream.getAudioTracks()[0];
      const eng = this.lang === "en-US" ? useEar(this.processLocally) : "";
      if (eng) { this._ear = true; canh.rec = null; canhTat(); earOn(this, track, eng); return; }
      track ? super.start(track) : super.start();
      if (!WEB) {
        if (this.addEventListener) this.addEventListener("result", guiNghePhong);
        setTimeout(() => { const fn = this.onresult; if (fn && !fn._nghe) { const w = ev => { guiNghePhong.call(this, ev); return fn.call(this, ev); }; w._nghe = 1; this.onresult = w; } }, 0);
      }
      if (this.lang === "en-US" && ear.pk && !canh.tat && !WEB && this.addEventListener) {
        this.addEventListener("result", ev => { if (canh.rec === this) canhChu(ev); });
        this.addEventListener("end", () => setTimeout(() => { if (canh.rec === this) { canh.rec = null; canhTat(); } }, 1500));
        canhBat(this);
      } else { canh.rec = null; canhTat(); }
    }
    abort() { if (this._ear) { if (ear.cur && ear.cur.rec === this) earOff(ear.cur); } else { super.abort(); if (canh.rec === this) setTimeout(() => { if (canh.rec === this) { canh.rec = null; canhTat(); } }, 1500); } }
    stop() { if (this._ear) this.abort(); else super.stop(); }
  }
  window.SpeechRecognition = window.webkitSpeechRecognition = Tai;
}

/* ===== Kênh nối ===== */
const bc = new BroadcastChannel("rmal"), MA = Math.random().toString(36).slice(2), src = WEB ? { close() {} } : new EventSource("/events/hub?ma=" + MA);
let nhuong = false, onNhuong = () => {}, phones = 0, onCmd = () => {}, onPhones = () => {};
src.onmessage = e => {
  const m = JSON.parse(e.data);
  if (nhuong) return;
  if (m.nhuong) { nhuong = true; src.close(); onNhuong(); } else if (m.pcm) pmPcm(m.pcm); else if (m.ear) earMsg(m); else if (m.cmd) onCmd(m.cmd); else if (m.phones !== undefined) { phones = m.phones; onPhones(); }
};

const CSS = `
.st-chieu{display:flex;width:100%;justify-content:center;min-height:48px;margin:0 0 10px;font-size:16px;background:#F5D77E;color:#231B06;border-color:#F5D77E}
.st-chieu[aria-pressed=true]{background:#A9D8B8;border-color:#A9D8B8;color:#0E2417}
.lv{display:flex;align-items:center;gap:5px;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;padding:4px 10px;background:#0F121A;border-bottom:1px solid var(--st-line);font-size:13px}
.lv>*{flex:none;white-space:nowrap}
.lv .st-btn{min-height:30px;padding:0 9px;font-size:12.5px;border-radius:9px}
.lv .st-btn[data-ok="1"]{background:#24402F;border-color:#3C7A55;color:#BDF0D0}
.lv-now{margin-left:auto;color:var(--st-mut);text-align:right;font-size:12.5px;padding-left:6px}
.lv-now b{color:var(--st-ink);font-weight:600}
.lv-now.wait b{color:var(--st-yellow)}
.lv-seg{display:flex;background:#0D0F15;border:1px solid var(--st-line);border-radius:9px;padding:2px}
.lv-seg button{min-height:26px;padding:0 9px;border:0;border-radius:7px;background:none;color:var(--st-mut);font:600 12.5px/1 var(--st-sans);cursor:pointer;white-space:nowrap}
.lv-seg button[aria-pressed="true"]{background:var(--st-yellow);color:#251A31}
.lv-lvl{display:inline-block;width:36px;height:8px;margin:0 4px 0 2px;border-radius:4px;align-self:center;background:linear-gradient(#53D687,#53D687) left/var(--l,0%) 100% no-repeat #232838}
.lv button:focus-visible{outline:3px solid var(--st-yellow);outline-offset:2px}
.lv-dlg{border:1px solid var(--st-line);border-radius:18px;background:#1B1F2B;color:#EFEBE1;padding:24px 28px;max-width:min(620px,92vw);font:400 16px/1.5 "Bricolage Grotesque",system-ui,sans-serif}
.lv-dlg::backdrop{background:rgba(8,9,13,.72)}
.lv-phim{max-height:86vh;overflow:auto}.lv-phim h3{font-size:15px;margin:12px 0 4px;color:#F5D77E}.lv-phim table{width:100%;border-collapse:collapse}.lv-phim th{text-align:left;white-space:nowrap;padding:3px 16px 3px 0;vertical-align:top}.lv-phim td{padding:3px 0}.lv-phim tr,.lv-phim th,.lv-phim td{background:transparent!important;border:0!important;border-bottom:1px solid #313748!important;color:#EFEBE1!important;font-size:15px;text-transform:none}.lv-phim th{color:#F5D77E!important;width:30%}.lv-phim p{font-size:14px;color:#c9c3b6;margin:8px 0 0}.lv-phim .st-btn{margin-top:14px}
.lv-dlg h2{font:600 26px/1.2 Fraunces,Georgia,serif;margin:0 0 12px;color:#EFEBE1}
.lv-qr{display:flex;gap:22px;align-items:flex-start}
.lv-qr svg{width:230px;height:230px;background:#fff;border-radius:12px;flex:none}
.lv-qr ol{margin:0;padding-left:20px}.lv-qr li{margin:0 0 8px}
.lv-net{display:flex;gap:8px;flex-wrap:wrap;margin:14px 0 0}
.lv-dlg .st-btn{border:1px solid #313748;background:#252A39;color:#EFEBE1;border-radius:12px;min-height:42px;padding:0 16px;font:600 15px/1 inherit;cursor:pointer}
.lv-dlg .st-btn[aria-pressed="true"]{background:#F5D77E;color:#251A31}
#lv-nhuong{position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;background:rgba(8,9,13,.9);color:#EFEBE1;font:400 18px/1.5 "Bricolage Grotesque",system-ui,sans-serif;text-align:center;padding:24px}
#lv-nhuong div{max-width:460px}#lv-nhuong h2{font:600 28px/1.2 Fraunces,Georgia,serif;margin:0 0 12px;color:#F5D77E}#lv-nhuong button{min-height:46px;padding:0 20px;border:0;border-radius:12px;background:#F5D77E;color:#251A31;font:600 16px/1 inherit;cursor:pointer}
.lv-chi{margin:0;padding:6px 12px;border-radius:9px;background:#F5D77E;color:#251A31;font:600 14px/1.35 var(--st-sans)}.lv-chi[hidden]{display:none}
.lv-evs{display:flex;gap:5px;align-items:center;flex-wrap:wrap;color:var(--st-mut);font-size:12.5px}.lv-evs button{flex:none}
.lv-evs button{min-height:28px;padding:0 9px 0 4px;border:1px solid #313748;border-radius:8px;background:#1B1F2B;color:#EFEBE1;font:500 12.5px/1 var(--st-sans);cursor:pointer}
.lv-evs b{display:inline-block;min-width:20px;padding:3px 0;margin-right:5px;border-radius:5px;background:#313748;text-align:center}
.lv-evs button[aria-pressed="true"]{background:#F5D77E;color:#251A31}.lv-evs button[aria-pressed="true"] b{background:#251A31;color:#F5D77E}
#st-slideimg{cursor:pointer}
.lv-dlg p{margin:12px 0 0;color:#AEB3C4}
.lv-tn[open]{display:grid;grid-template-columns:250px 1fr;grid-template-rows:1fr auto;gap:14px 22px;width:min(980px,95vw);max-width:none;height:min(720px,90vh);box-sizing:border-box;padding:20px 24px}
.lv-tn-list,.lv-tn-card{overflow:auto;min-height:0}.lv-tn-list h4{margin:14px 0 6px;color:#AEB3C4;font-size:13px;font-weight:600}
.lv-tn-list button{display:block;width:100%;text-align:left;padding:7px 10px;margin:0 0 4px;border:1px solid #313748;border-radius:9px;background:#252A39;color:#EFEBE1;font:500 14px/1.3 inherit;cursor:pointer}
.lv-tn-list b{display:inline-block;min-width:18px;margin-right:7px;border-radius:5px;background:#313748;text-align:center}
.lv-tn-list button[aria-pressed="true"]{background:#F5D77E;color:#251A31}.lv-tn-list button[aria-pressed="true"] b{background:#251A31;color:#F5D77E}
.lv-tn-card{padding-right:6px}
.lv-tn-head{border-bottom:1px solid #313748;padding-bottom:12px;margin-bottom:14px}
.lv-tn-title{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.lv-tn-card h2{margin:0;font:600 28px/1.15 Fraunces,Georgia,serif;color:#F5D77E}
.lv-tn-enfull{font-size:16px;color:#D6D2E4;font-weight:500}
.lv-tn-ipa{margin:5px 0 3px;font-size:14.5px;color:#C4B5FD;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;word-break:break-word}
.lv-tn-vihead{margin:0;font-size:16px;color:#EFEBE1;font-weight:600}
.lv-tn-card h4{display:inline-block;margin:16px 0 8px;padding:4px 12px;border-radius:999px;font-size:12px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;background:#2D2448;color:#DDD6FE}
.lv-tn-card h4.t-study{background:#1B362C;color:#A7F3D0}
.lv-tn-card h4.t-class{background:#1B2E45;color:#BAE6FD}
.lv-tn-en{margin:0 0 6px;font-size:18px;line-height:1.6;color:#FFF7E0}
.lv-tn-card[data-ipa="1"] .lv-tn-en{line-height:2.45}
.lv-tn-card[data-ipa="1"] ruby.ipa-ruby{display:inline-flex;flex-direction:column;text-align:center;line-height:1.25;vertical-align:baseline;white-space:nowrap;margin:0 1px}
.lv-tn-card[data-ipa="1"] ruby.ipa-ruby rt.ipa-rt{display:block!important;font-size:11.5px;line-height:1.25;color:#B8B0D0;padding:1px 2px 0;font-weight:400}
.lv-tn-card[data-ipa="0"] ruby.ipa-ruby{display:inline}
.lv-tn-card[data-ipa="0"] ruby.ipa-ruby rt.ipa-rt{display:none!important}
.lv-tn-vi{margin:0 0 8px;font-size:15.5px;line-height:1.58;color:#D5D9E6}
.lv-tn-note{margin:16px 0 4px;padding:10px 14px;border-radius:11px;background:#32281A;border:1px solid #6E5326;color:#FBE6B2;font-size:14.5px;line-height:1.55}
.lv-tn-note b{color:#F5D77E}
.lv-tn-card .spk{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;margin-left:6px;vertical-align:middle;border:1px solid #444B63;border-radius:999px;background:#252A39;color:#F5D77E;cursor:pointer;padding:0}
.lv-tn-card .spk:hover{background:#3A3155;border-color:#F5D77E}
.lv-tn-card .spk.playing{background:#F5D77E;color:#251A31;border-color:#F5D77E}
.lv-tn-card .spk svg{width:15px;height:15px}
.lv-tn-card .pr-k-c{color:#DDD6FE;font-weight:600}.lv-tn-card .pr-k-m{color:#BAE6FD}.lv-tn-card .pr-k-n{color:#FDE68A;font-weight:600}.lv-tn-card .pr-k-q{color:#FBCFE8}.lv-tn-card .pr-cite{color:#A7F3D0}.lv-tn-card .pr-w{border-bottom:1.5px dashed #F87171}
.lv-tn-card p,.lv-dlg.lv-tn .lv-tn-card p{margin:0 0 6px;color:#EFEBE1;font-size:16px;line-height:1.55}
.lv-pick[open]{width:min(1000px,94vw);max-width:none;max-height:92vh;box-sizing:border-box;padding:18px 20px;overflow:auto}
.lv-pick-g{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.lv-pick button{padding:5px;border:2px solid #313748;border-radius:11px;background:#252A39;color:#EFEBE1;text-align:left;cursor:pointer}
.lv-pick button[aria-current="true"]{border-color:#F5D77E}.lv-pick button:focus-visible{outline:3px solid #F5D77E}
.lv-pick-a{display:block;aspect-ratio:16/9;border-radius:6px;background:#0D0F15 center/cover}
.lv-pick small{display:block;margin-top:5px;font:500 12.5px/1.3 var(--st-sans);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lv-tn-x{grid-column:1/-1;justify-self:end;display:flex;gap:10px;align-items:center}.lv-tn-st{color:#F5D77E;font-size:14px}
`;

function boot() {
  const R = window.RMAL_STAGE, $ = s => document.querySelector(s), D = JSON.parse($("#st-data").textContent), SL = D.slides, N = SL.length;
  const first = []; SL.reduce((a, s, i) => (first[i] = a, a + s.lines.length), 0);
  const max = s => SL[s].clicks.length;
  document.head.append(Object.assign(document.createElement("style"), { textContent: CSS }));

  const bar = document.createElement("div"); bar.className = "lv"; bar.innerHTML =
    '<button type="button" class="st-btn st-small" id="lv-proj">Mở màn chiếu</button><button type="button" class="st-btn st-small" id="lv-phone">Ghép điện thoại</button><button type="button" class="st-btn st-small" id="lv-ai" title="Cửa sổ riêng gợi ý trả lời câu lạ. Chỉ mở khi máy chiếu là màn mở rộng.">Trợ lý AI</button>'
    + '<div class="lv-seg" role="group" aria-label="Slide trên màn chiếu đi theo"><button type="button" data-m="ban" title="Nói tới đâu ý hiện tới đó. Sang slide mới thì chị bấm.">Giọng + tay</button><button type="button" data-m="auto" title="Cả ý lẫn slide đều tự đi theo lời chị">Theo giọng</button><button type="button" data-m="tay" title="Chỉ đi khi chị bấm">Chỉ bấm tay</button></div>'
    + '<button type="button" class="st-btn st-small" id="lv-chon" title="Nhảy tới slide bất kỳ (phím G)">Chọn slide · G</button><button type="button" class="st-btn st-small" id="lv-start" title="Về slide 1, đặt lại đồng hồ, bật mic">Bắt đầu từ đầu</button><button type="button" class="st-btn st-small" id="lv-tn" title="Giải nghĩa số và từ học thuật, chỉ hiện trên máy tính (phím T)">Thuật ngữ · T</button><button type="button" class="st-btn st-small" id="lv-phim" title="Xem lại các phím tắt, chỉ hiện trên máy tính (phím ?)">Phím tắt · ?</button><button type="button" class="st-btn st-small" id="lv-noi" title="Nói tới nguồn chính thì thẻ nguồn tự hiện trên màn chiếu, hết câu tự đóng"></button>'
    + '<div class="lv-seg" role="group" aria-label="Bộ nghe giọng chị"><button type="button" data-tai="chrome" title="Mặc định: chữ về nhanh nhất">Nghe: Chrome</button><button type="button" data-tai="parakeet" title="Khuyên dùng khi phòng vang: lọc ồn, nghe giọng Việt và thuật ngữ đúng hơn">Parakeet · Phòng vang</button><i id="lv-lvl" class="lv-lvl" aria-hidden="true" title="Mức tiếng vào mic"></i></div><span class="lv-now" id="lv-now" role="status"></span>';
  $("#st-root .st-bar").after(bar);
  $("#st-root").addEventListener("click", e => { if (e.target.closest("[data-next],#st-nextq")) chieuVe(); }, true);
  $("#st-root").addEventListener("click", e => { const b = e.target.closest(".st-chieu"); if (!b) return; e.stopPropagation(); const [s, l] = b.dataset.chieu.split(":").map(Number); handAt = -1e5; chieuSlide(s, l); }, true);
  const chiBox = document.createElement("p"); chiBox.className = "lv-chi"; chiBox.id = "lv-chi"; chiBox.hidden = true;   // lời nhắc chỉ tay theo câu đang nói, không lên màn chiếu
  const evBox = document.createElement("div"); evBox.className = "lv-evs"; evBox.id = "lv-evs"; evBox.setAttribute("aria-label", "Nguồn của slide này, bấm phím số để mở");
  const scEl = $("#st-slideimg"); if (scEl) scEl.after(chiBox, evBox); else bar.append(chiBox, evBox);
  const dlg = document.createElement("dialog"); dlg.className = "lv-dlg"; $("#st-root").append(dlg);
  const toast = t => { const el = $("#st-toast"); el.textContent = t; el.classList.add("on", "show"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("on", "show"), 4200); };

  /* ----- vị trí trên màn chiếu ----- */
  let P = [0, 0], mode = store.get("rmal_che_do2") === "tay" ? "tay" : "auto", black = false, evs = [], evOpen = false, evKey = null, evCan = null, projAt = -1e5, win = null, handAt = -1e5, lastV = "", ahead = null;
  const tayXong = new Set(); let tayS = -1;   // nguồn đã mở bằng nút bấm trên slide hiện tại
  const voice = () => { const b = R._beat(); return b.length < 4 || Number.isNaN(b[2]) ? null : [b[0], b[2]]; };
  const listening = () => R.state().mic === "listening" && R.state().tab === "script";
  const demo = () => R._md().on || $("#st-auto-btn").getAttribute("aria-pressed") === "true";   // Nghe mẫu, Tự chạy: slide luôn đi theo lời, chế độ nào cũng vậy
  function follow() {
    const v = voice(); if (!v) return;
    const k = v.join(); if (k === lastV) return;
    lastV = k; ahead = null;
    const moving = (R.state().mic !== "off" && R.state().tab === "script") || $("#st-auto-btn").getAttribute("aria-pressed") === "true" || R._md().on;   // mic đang nối lại vẫn tính là đang nói
    if (performance.now() - handAt < 500 || !moving || demo()) P = v;                         // chị tự bấm câu hoặc slide trên máy tính
    else if (mode === "tay") ahead = v[0] > P[0] ? v[0] : null;
    else if (v[0] < P[0] && R.state().pos === 0) P = v;                       // chào lại từ đầu: màn chiếu về slide 1
    else if (v[0] === P[0]) P = [P[0], Math.max(P[1], v[1])];                // nghe nhầm lùi lại thì không giấu ý đã hiện
    else if (v[0] > P[0]) { if (mode === "auto") P = v;
      else { ahead = v[0]; if (v[0] === P[0] + 1 && max(P[0]) - P[1] <= 2) P = [P[0], max(P[0])]; } }   // đã nói sang slide sau: hiện nốt ý cuối, để chỉ phải bấm Tiếp một lần
  }
  /* kéo kịch bản theo cú bấm, không cho cú kéo đó đẩy ngược lại màn chiếu */
  function pull() {
    if (R.state().tab !== "script") return;
    const st = R.state(), ln = P[1] ? SL[P[0]].clicks[P[1] - 1][0] : 0;
    if (st.slide - 1 !== P[0]) R.setPos(first[P[0]] + ln, "remote");
    else if (ln > st.line) R.setPos(first[P[0]] + ln, "remote");
    const v = voice(); lastV = v ? v.join() : "";
  }
  /* thẻ thuật ngữ và phụ lục đang chiếu: một mã hoặc null */
  let term = null, termS = 0, appxKey = null;
  function termSet(k) { k = typeof k === "string" && k ? k : null; if (k === term) return; term = k; termS = P[0]; if (k) { appxKey = null; bc.postMessage({ appx: null }); noiTat(); if (evOpen) bc.postMessage({ evClose: 1 }); } bc.postMessage({ term }); drawTermSt(); push(); }
  function appxSet(k) { k = typeof k === "string" && k ? k : null; if (k === appxKey) k = null; appxKey = k; if (k) { chieu = null; black = false; term = null; bc.postMessage({ term: null }); noiTat(); if (evOpen) bc.postMessage({ evClose: 1 }); } bc.postMessage({ appx: appxKey }); drawTermSt(); push(); }
  function drawTermSt() { const e = document.querySelector(".lv-tn-st"); if (e) e.textContent = !term ? "" : projOn() ? "Đang chiếu trên máy chiếu" : "Chưa mở màn chiếu"; }
  /* ----- chiếu đúng slide khi trả lời hỏi đáp: nhớ chỗ cũ, bấm lại thì quay về. Chỉ gửi số slide và chỗ sáng, không gửi chữ ----- */
  let chieu = null;
  const chieuHl = (s, l) => { const L = SL[s].hl.filter(x => x[0] === l && x[3].length); if (!L.length) return null;
    const g = L[L.length - 1][2]; return { s, g, i: [...new Set(L.filter(x => String(x[2]) === String(g)).flatMap(x => x[3]))] }; };
  function chieuVe() { if (appxKey) { appxSet(null); return; } if (!chieu) return; P = chieu.ve; chieu = null; if (evOpen) bc.postMessage({ evClose: 1 }); push(); }
  function chieuSlide(s, l) {
    s--; if (!(Number.isInteger(s) && s >= 0 && s < N)) return;
    if (chieu && chieu.s === s && chieu.l === l) return chieuVe();
    if (appxKey) { appxKey = null; bc.postMessage({ appx: null }); }
    const ve = chieu ? chieu.ve : P.slice(); black = false; termSet(null); noiTat(); if (evOpen) bc.postMessage({ evClose: 1 });
    chieu = { s, l, hl: chieuHl(s, l - 1), ve }; P = [s, max(s)]; push();
  }
  /* ----- bấm tay: nguồn cũng tự mở theo từng lần bấm, như khi nói. Mic đang bật mà nghe lỗi cũng vậy; nguồn giọng đã mở rồi thì không mở lại ----- */
  const bamTay = () => noiOn && R.state().tab === "script" && !demo();
  const theoGiong = () => R.state().mic !== "off" && mode !== "tay";
  const daQua = (s, x) => { if (!theoGiong()) return false; const st = R.state(); return noiXong.has(s + "|" + x.l + "|" + x.kw) || (st.slide - 1 === s && x.l < st.line); };
  const tayDiem = s => {   // chỗ bấm của slide theo thứ tự lời: ý hiện (c) và nguồn (k); nguồn cùng câu với một ý thì gộp một lần bấm
    const D = (SL[s].clicks || []).map((x, i) => ({ l: x[0], w: x[1], c: i + 1 }));
    for (const [l, w, k] of SL[s].src || []) {
      const cung = D.filter(x => x.c && x.l === l), x = cung.filter(y => y.w <= w).pop() || cung[0];
      if (x && !x.k) { x.k = k; x.kw = w; } else D.push({ l, w, k, kw: w });
    }
    return D.sort((a, b) => a.l - b.l || a.w - b.w);
  };
  const tayKe = () => { const [s, n] = P, D = tayDiem(s); let at = -1; D.forEach((x, i) => { if (x.c && x.c <= n) at = i; });
    return D.slice(at + 1).find(x => x.c || (!tayXong.has(s + "|" + x.l + "|" + x.kw) && !daQua(s, x))) || null; };
  function tayLam(x) {
    const s = P[0], cu = x.k && daQua(s, x);
    if (x.c) P = [s, x.c];
    ahead = null; pull();
    if (!x.c && !listening() && R.state().line < x.l) { R.setPos(first[s] + x.l, "remote"); const v = voice(); lastV = v ? v.join() : ""; }
    if (x.k && !cu) { tayXong.add(s + "|" + x.l + "|" + x.kw); noiXong.add(s + "|" + x.l + "|" + x.kw); noi = { k: x.k, s, l: x.l, t: performance.now(), tay: true }; bc.postMessage({ noi: x.k, tay: 1 }); hinhNoi(x.k); }
  }
  function step(d) {
    if (appxKey) { appxSet(null); return; }
    if (term) { termSet(null); return; }
    if (noi && noi.tay) {   // nguồn mở bằng lần bấm trước: đóng; câu ngay sau có hình mới thì hiện luôn
      const l = noi.l; noiTat(); evOpen = false;
      if (d > 0 && !black) { const x = tayKe(); if (x && x.l <= l + 1) tayLam(x); }
      return;
    }
    if (evOpen) {
      if (noi) { noiTat(); }
      else if (evCan && evCan.t) { bc.postMessage({ evKey: d > 0 ? "ArrowRight" : "ArrowLeft" }); return; }
      else { evHand = false; bc.postMessage({ evClose: 1 }); return; }
    } else noiTat();
    if (black) { black = false; return; }
    if (chieu && P[0] === chieu.s) return chieuVe();
    const [s, n] = P;
    if (d > 0 && bamTay()) { const x = tayKe(); if (x) { tayLam(x); return; } }
    if (d < 0) tayXong.clear();
    if (d > 0) {
      if (n < max(s)) P = [s, n + 1];
      else if (s < N - 1) { const v = voice(); P = [s + 1, listening() && mode !== "tay" && v && v[0] === s + 1 ? v[1] : 0]; }
      else { toast("Đây là slide cuối"); return; }
    } else if (n > 0) P = [s, n - 1]; else if (s > 0) P = [s - 1, max(s - 1)]; else return;
    ahead = null; pull();
  }
  /* ----- nguồn tự mở theo lời: mở đúng cửa sổ dẫn chứng có sẵn (như phím 1, 2, 3), hết câu thì tự đóng. Chị tự mở nguồn bằng tay thì nhường ----- */
  const hinhNoi = k => {
    const fr = $("#st-slideimg iframe"); if (!fr || !fr.classList.contains("on")) return;
    try {
      const d = fr.contentDocument, w = fr.contentWindow, m = d.getElementById("evModal");
      if (!k) { if (m && !m.hidden) d.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); return; }
      if (m && !m.hidden) d.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      if (w.openEvidence) w.openEvidence(k);
      if (document.activeElement === fr) { fr.blur(); window.focus(); }   // thẻ tự giữ con trỏ: trả bàn phím về Hub để Esc, mũi tên, phím 1-9 vẫn ăn
    } catch (e) {}
  };
  let noi = null, evHand = false, noiOn = store.get("rmal_nguon_tu_mo") !== "0"; const noiXong = new Set();
  const noiTat = () => { if (noi) { noi = null; bc.postMessage({ noi: null }); hinhNoi(null); } };
  function nguonTheoLoi() {
    const st = R.state(), s = st.slide - 1, l = st.pos - first[s], now = performance.now(), nw = [...document.querySelectorAll("#st-now .w")];
    let said = nw.length - 1; while (said >= 0 && !nw[said].classList.contains("said") && !nw[said].classList.contains("on")) said--;
    for (const k of noiXong) { const [a, b, c] = k.split("|"); if (+a !== s || (!tayXong.has(k) && (l < +b || (l === +b && said < +c)))) noiXong.delete(k); }   // quay lại đọc từ đầu thì lần sau vẫn mở
    const dm = demo(), nghe = st.tab === "script" && (dm || (st.mic !== "off" && mode !== "tay"));
    if (!evOpen) evHand = false;
    if (noi && noi.tay) { if (!noiOn || evHand || black || P[0] !== noi.s || (theoGiong() && (s !== noi.s || (l > noi.l && (said >= 0 || now - noi.t > 3000)))) || (projOn() && !evOpen && now - noi.t > 1500)) noiTat(); return; }   // giọng nghe lại được và đã sang câu sau thì tự đóng
    if (noi) {
      if (s === noi.s && l === noi.l && said > noi.lastSaid) { noi.lastSaid = said; noi.saidAt = now; }
      if (l !== noi.l && !noi.het) noi.het = now;
      const cauMoiCoNguon = s === noi.s && l !== noi.l && (SL[s].src || []).some(x => x[0] === l);
      const xongCau = s === noi.s && l === noi.l && nw.length > 0 && said >= nw.length - 3 && now - noi.saidAt > 1500 && now - noi.t > (noi.tre ? 2200 : 1600);
      if (!nghe || !noiOn || evHand || black || P[0] !== noi.s || s !== noi.s || l < noi.l || l > noi.l + 1 || cauMoiCoNguon || xongCau || (l > noi.l && (said >= 0 || now - noi.het > 1200) && (!noi.tre || now - noi.t > 2200)) || now - noi.t > 7500) noiTat();
    }
    if (noi || term || !nghe || !noiOn || evHand || (evOpen && !noi) || black || P[0] !== s) return;
    const e = (SL[s].src || []).find(x => x[0] === l && said >= x[1] && said <= Math.max(x[1] + 6, nw.length - 2) && !noiXong.has(s + "|" + x[0] + "|" + x[1]));   // câu ngắn vẫn mở khi chữ về cả cụm
    if (e) { noiXong.add(s + "|" + e[0] + "|" + e[1]); noi = { k: e[2], s, l, t: now, het: 0, lastSaid: said, saidAt: now, tre: said > nw.length - 5 };   /* câu ngắn, mở sát cuối câu: giữ ít nhất 3 giây cho kịp nhìn */ if (projOn()) bc.postMessage({ noi: e[2] }); hinhNoi(e[2]); }
  }
  const click = s => { const b = $(s); if (b) b.click(); };
  function run(m) {
    switch (m.c) {
      case "chieu": chieuSlide(+m.s, +m.l || 0); return;
      case "chieuVe": chieuVe(); return;
      case "appx": appxSet(m.k); return;
      case "appxClose": appxSet(null); return;
      case "next": step(1); break;
      case "prev": step(-1); break;
      case "goto": { const s = +m.s; if (Number.isInteger(s) && s >= 0 && s < N) { chieu = null; black = false; if (appxKey) { appxKey = null; bc.postMessage({ appx: null }); } termSet(null); if (evOpen) bc.postMessage({ evClose: 1 }); P = [s, R.state().tab === "script" ? 0 : max(s)]; ahead = null; pull(); } break; }
      case "black": black = !black; break;
      case "laser": bc.postMessage({ laser: typeof m.x === "number" && typeof m.y === "number" ? [m.x, m.y] : null }); return;
      case "mode": if (["ban", "auto", "tay"].includes(m.m)) { mode = m.m; store.set("rmal_che_do2", mode); } break;
      case "mic": click("#st-mic"); break;
      case "clock": click("#st-clock-toggle"); break;
      case "clockReset": click("#st-clock-reset"); break;
      case "tab": if (m.t === "qa" || m.t === "script") { const on = R.state().mic === "listening"; click('[data-stab="' + m.t + '"]'); if (on) setTimeout(() => click(m.t === "qa" ? "#st-q-mic" : "#st-mic"), 250); } break;
      case "turn": {
        if (m.stay) {
          if (!WEB && !tlOn) troly(true);
          if (R.state().tab === "script") {
            const st = R.state().mic;
            if (st !== "listening" && st !== "starting") click("#st-mic");
            push();
            break;
          }
        }
        if (R.state().tab !== "qa") {
          click('[data-stab="qa"]');
          if (m.who !== "toi") setTimeout(() => { click("#st-q-mic"); push(); }, 220);
          break;
        }
        const cl = $("#st-root").classList;
        if (m.who === "thay") click("#st-q-mic");
        else if (m.who === "toi") { if (cl.contains("qa-live")) click("#st-q-me"); }
        else click(cl.contains("qa-live") && !cl.contains("qa-me") ? "#st-q-me" : "#st-q-mic");
        break;
      }
      case "nextQ": chieuVe();  click("#st-result [data-next]"); break;
      case "term": termSet(m.k); return;
      case "troly": if (!WEB) troly(m.on); return;
      case "ev": termSet(null); evHand = true; noi = null; hinhNoi(null); bc.postMessage({ ev: String(m.k) }); break;
      case "evClose": evHand = false; noiTat(); bc.postMessage({ evClose: 1 }); break;
      case "restart": restart(); break;
      case "pmic": if (m.on === false) { pm.mute = performance.now(); pmOff(); } break;
      case "line": { const s = R.state().slide - 1, i = +m.i; if (Number.isInteger(i) && i >= 0 && i < SL[s].lines.length) { R.setPos(first[s] + i, "remote"); const v = voice(); if (v) { lastV = v.join(); if (v[0] === P[0]) P = [P[0], Math.max(P[1], v[1])]; else P = v; ahead = null; } } break; }
      case "evKey": if (["h", "s", "z", "o", "ArrowLeft", "ArrowRight"].includes(m.k)) bc.postMessage({ evKey: m.k }); return;
      case "ink": if (["pen", "hl"].includes(m.t) && Array.isArray(m.pts) && m.pts.length <= 200) bc.postMessage({ ink: { t: m.t, c: String(m.col || ""), id: m.id, pts: m.pts } }); return;
      case "inkClear": bc.postMessage({ inkClear: 1 }); return;
    }
    push();
  }
  function restart() {
    chieu = null;
    if (appxKey) { appxKey = null; bc.postMessage({ appx: null }); }
    if (R.state().tab !== "script") click('[data-stab="script"]');
    black = false; termSet(null); if (evOpen) bc.postMessage({ evClose: 1 });
    R.setPos(0, "force"); click("#st-clock-reset"); P = [0, 0]; const v = voice(); lastV = v ? v.join() : "";
    if (R.state().mic !== "listening" && R.state().mic !== "starting") click("#st-mic");
  }
  onCmd = run;

  /* ----- màn chiếu ----- */
  bc.onmessage = e => {
    const m = e.data; if (nhuong) return;
    if (WEB && m.lai && m.lai !== MA) { nhuong = true; onNhuong(); return; }
    if (m.here) { projAt = performance.now(); if (m.evs) evs = m.evs; evOpen = !!m.evOpen; evKey = m.evKey || null; evCan = m.evCan || null; if (m.hello) { sentP = ""; if (term) bc.postMessage({ term }); if (appxKey) bc.postMessage({ appx: appxKey }); } push(); }
    if (m.bye) { projAt = -1e5; push(); }
    if (m.cmd) run(m.cmd);
  };
  const projOn = () => performance.now() - projAt < 4500;
  async function openProj() {
    let feat = "popup,width=1280,height=720", two = false;
    try {
      if (window.getScreenDetails && screen.isExtended) {
        const d = await getScreenDetails(), o = d.screens.find(x => x !== d.currentScreen);
        if (o) { two = true; feat = "popup,fullscreen,left=" + o.availLeft + ",top=" + o.availTop + ",width=" + o.availWidth + ",height=" + o.availHeight; }
      }
    } catch (e) {}
    win = window.open(WEB ? "man_chieu.html" : "/man-chieu", "rmal_chieu", feat);
    if (!win) toast("Chrome chặn cửa sổ mới. Bấm Mở màn chiếu thêm lần nữa.");
    else if (!two) toast("Chưa thấy màn hình thứ hai. Cắm máy chiếu, chọn Mở rộng màn hình (không chọn Phản chiếu) rồi bấm lại.");
  }
  $("#lv-proj").onclick = openProj;
  /* trợ lý AI trên laptop: cột bên phải trang trình chiếu, bật tắt bằng nút, phím A hoặc từ điện thoại. Không bao giờ lên màn chiếu */
  let tlBox = null, tlOn = false, tlFr = null, tlCho = null;
  function goiTl(fn) {
    if (!tlOn) troly(true);
    try { const w = tlFr && tlFr.contentWindow; if (w && w.RMAL_TL) { fn(w.RMAL_TL); return; } } catch (e) {}
    tlCho = fn;
  }
  function troly(on) {
    tlOn = !!on;
    if (tlOn && !tlBox) {
      tlBox = document.createElement("aside"); tlBox.id = "lv-troly"; tlBox.setAttribute("aria-label", "Trợ lý AI");
      tlBox.style.cssText = "position:fixed;top:0;right:0;bottom:0;width:min(430px,42vw);z-index:2000;display:flex;flex-direction:column;background:#FCFAFF;border-left:1px solid #d9d3e8";
      const x = document.createElement("button"); x.type = "button"; x.className = "st-btn st-small"; x.textContent = "Ẩn trợ lý (A)"; x.style.cssText = "flex:none;align-self:flex-end;margin:6px"; x.onclick = () => troly(false);
      const fr = tlFr = document.createElement("iframe"); fr.title = "Trợ lý hỏi đáp"; fr.style.cssText = "flex:1;border:0;width:100%"; fr.src = "/tro-ly";
      fr.onload = () => { const d = fr.contentDocument, go = () => { if (!d.activeElement || !d.activeElement.matches("input,textarea,select")) { fr.blur(); window.focus(); $("#st-root").focus(); } };
        if (tlCho) { const f = tlCho; tlCho = null; setTimeout(() => { try { if (fr.contentWindow.RMAL_TL) f(fr.contentWindow.RMAL_TL); } catch (e) {} }, 260); }
        d.addEventListener("click", () => setTimeout(go, 0));   // bấm trong cột xong, bàn phím và bút bấm slide vẫn ăn
        d.addEventListener("keydown", e => {   // bút bấm và phím slide vẫn ăn khi con trỏ đang ở trong cột
          if (e.metaKey || e.ctrlKey || e.altKey) return;
          const slide = e.key === "PageDown" || e.key === "PageUp";
          if (!slide && (e.target.matches("input,textarea,select") || !(e.key.startsWith("Arrow") || ["KeyA", "KeyT", "KeyG", "KeyQ", "KeyW", "KeyE", "KeyR", "KeyS", "KeyC"].includes(e.code)))) return;
          e.preventDefault(); $("#st-root").dispatchEvent(new KeyboardEvent("keydown", { key: e.key, code: e.code, bubbles: true, cancelable: true }));
        }); };
      tlBox.append(x, fr); document.body.append(tlBox);
    }
    if (tlBox) tlBox.style.display = tlOn ? "flex" : "none";
    $("#st-root").style.right = tlOn ? "min(430px,42vw)" : "";
    $("#lv-ai")?.setAttribute("aria-pressed", String(tlOn));
    if (!tlOn) $("#st-root").focus();
    push();
  }
  if (WEB) $("#lv-ai").remove(); else {
    $("#lv-ai").onclick = () => troly(!tlOn);
    /* Enter ở Hỏi–đáp: mở trợ lý và hỏi AI luôn câu đang hiện (ô gõ còn trống cũng tính) */
    addEventListener("keydown", e => {
      if (e.key !== "Enter" || e.repeat || nhuong || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || R.state().tab !== "qa" || !$("#st-root").getClientRects().length || document.querySelector("dialog[open]")) return;
      if (e.target.matches("input,textarea,select") && !(e.target.id === "st-q-input" && !e.target.value.trim())) return;
      e.preventDefault(); e.stopImmediatePropagation(); troly(true);
      const q = txt("#st-result .st-asked");
      if (!q) return toast("Chưa có câu hỏi: nghe thầy hoặc gõ vài từ khóa trước.");
      toast("Đang hỏi AI, câu trả lời hiện ở cột bên phải.");
      post("/tro-ly/hoi", { q }).then(r => r.json()).then(r => { if (r.ok === false && r.msg) toast(r.msg); }).catch(() => toast("Chưa hỏi được AI, chị đọc thẻ."));
    }, true);
    addEventListener("keydown", e => {
      if (e.repeat || nhuong || e.metaKey || e.ctrlKey || e.altKey || !$("#st-root").getClientRects().length || document.querySelector("dialog[open]") || e.target.matches("input,textarea,select")) return;
      if (e.code === "KeyA") { e.preventDefault(); e.stopImmediatePropagation(); troly(!tlOn); return; }
      if (e.code === "KeyQ" || e.code === "KeyW" || e.code === "KeyE") {
        e.preventDefault(); e.stopImmediatePropagation();
        const id = e.code === "KeyQ" ? "q1" : e.code === "KeyW" ? "q2" : "q3";
        goiTl(tl => tl.san(id)); return;
      }
      if (e.code === "KeyR" && tlOn) { e.preventDefault(); e.stopImmediatePropagation(); goiTl(tl => tl.xong()); return; }
      if (e.code === "KeyS" && tlOn) { e.preventDefault(); e.stopImmediatePropagation(); goiTl(tl => tl.khoa()); return; }
      if (e.code === "KeyC" && tlOn) {
        try { if (tlFr && tlFr.contentWindow && tlFr.contentWindow.RMAL_TL && tlFr.contentWindow.RMAL_TL.chieu()) { e.preventDefault(); e.stopImmediatePropagation(); return; } } catch (err) {}
      }
    }, true);
  }
  /* cắm máy chiếu hay TV (chế độ mở rộng): cú bấm đầu tiên tự mở màn chiếu sang đó */
  let autoProj = false;
  addEventListener("click", e => { if (!e.isTrusted || autoProj || projOn() || !screen.isExtended || e.target.closest("#lv-proj")) return; autoProj = true; openProj(); }, true);
  if (screen.addEventListener) screen.addEventListener("change", () => { if (screen.isExtended && !projOn()) { autoProj = false; toast("Đã thấy màn hình thứ hai. Bấm vào đâu trên trang này là slide tự chiếu sang đó."); } });

  /* ----- thuật ngữ trên máy tính: phím T hoặc nút, từ của slide đang chiếu nằm trên cùng. Đồng bộ đầy đủ song ngữ + IPA + ví dụ + loa như bên Hồ sơ nộp ----- */
  const tdlg = document.createElement("dialog"); tdlg.className = "lv-dlg lv-tn"; tdlg.setAttribute("aria-label", "Thuật ngữ"); $("#st-root").append(tdlg);
  const tsc = document.createElement("script"); tsc.src = "thuat_ngu.js"; document.head.append(tsc);
  let tHere = [], tChieu = store.get("rmal_tn_chieu") !== "0", tIpa = store.get("rmal_tn_ipa") !== "0", prTermsCache = null;
  const getPrTerms = () => {
    if (prTermsCache) return prTermsCache;
    try { const el = document.getElementById("pr-terms"); if (el) prTermsCache = JSON.parse(el.textContent); } catch (e) {}
    return prTermsCache || {};
  };
  const escT = s => String(s || "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const spkT = (k, say) => say ? `<button type="button" class="spk" data-ak="${escT(k || "")}" data-say="${escT(say)}" title="Nghe phát âm" aria-label="Nghe phát âm"><svg class="ico"><use href="#i-volume"></use></svg></button>` : "";
  addEventListener("keydown", e => { if ((term || appxKey) && !tdlg.open && e.key === "Escape" && !nhuong) { e.preventDefault(); e.stopImmediatePropagation(); if (appxKey) appxSet(null); else termSet(null); } }, true);
  const tEl = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  function showTerm(t) {
    const C = tdlg.querySelector(".lv-tn-card"); C.textContent = ""; C.scrollTop = 0; C.dataset.ipa = tIpa ? "1" : "0";
    const pr = getPrTerms()[t[0]] || (window.TERMS_RICH || {})[t[0]];
    if (pr) {
      const sym = t[1] || pr.en, showSub = pr.en && pr.en.toLowerCase() !== sym.toLowerCase();
      const deh = pr.deh || escT(pr.de || t[5] || ""), dvh = pr.dvh || escT(pr.dv || t[4] || "");
      const xeh = pr.xeh || escT(pr.xe || ""), xvh = pr.xvh || escT(pr.xv || t[6] || "");
      const leh = pr.leh || escT(pr.le || ""), lvh = pr.lvh || escT(pr.lv || "");
      const note = pr.n !== undefined ? pr.n : (t[7] || "");
      C.innerHTML =
        `<div class="lv-tn-head"><div class="lv-tn-title"><h2>${escT(sym)}</h2>${showSub ? `<span class="lv-tn-enfull">${escT(pr.en)}</span>` : ""}${spkT(pr.k1, pr.en)}</div>` +
        (pr.ipa ? `<div class="lv-tn-ipa">/${escT(pr.ipa)}/</div>` : "") +
        `<div class="lv-tn-vihead">${escT(pr.vi || t[2] || "")}</div></div>` +
        `<h4>Giải thích · Nói với thầy (Say this)</h4>` +
        `<div class="lv-tn-en"><span class="tn-ipa-t">${deh}</span>${spkT(pr.k2, pr.de || t[5])}</div>` +
        `<div class="lv-tn-vi">${dvh}</div>` +
        `<h4 class="t-study">Trong bài của tôi · In my study</h4>` +
        (xeh ? `<div class="lv-tn-en"><span class="tn-ipa-t">${xeh}</span>${spkT(pr.k3, pr.xe)}</div>` : "") +
        `<div class="lv-tn-vi">${xvh}</div>` +
        (leh || lvh ? `<h4 class="t-class">Ví dụ thực tế lớp 6 · In class</h4>` +
          (leh ? `<div class="lv-tn-en"><span class="tn-ipa-t">${leh}</span>${spkT(pr.k4, pr.le)}</div>` : "") +
          (lvh ? `<div class="lv-tn-vi">${lvh}</div>` : "") : "") +
        (note ? `<div class="lv-tn-note"><b>Lưu ý · Cẩn thận:</b> ${escT(note)}</div>` : "");
      if (window.rmalIpa) C.querySelectorAll(".tn-ipa-t").forEach(window.rmalIpa);
    } else {
      C.append(tEl("h2", "", t[1]), tEl("p", "full", t[2]), tEl("p", "", t[4]), tEl("h4", "", "Nói với thầy"), tEl("p", "say", t[5]), tEl("h4", "", "Trong bài"), tEl("p", "", t[6]));
      if (t[7]) C.append(tEl("h4", "", "Cẩn thận"), tEl("p", "", t[7]));
    }
    tdlg.querySelectorAll("[data-term]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.term === t[0])));
  }
  function openTerms() {
    const G = window.TERMS || []; if (!G.length) { toast("Chưa nạp được thuật ngữ. Tải lại trang."); return; }
    const s = (projOn() ? P[0] : R.state().slide - 1) + 1, all = G.flatMap(x => x[1]), coreSet = new Set(all.map(t => t[0]));
    const rich = window.TERMS_RICH || getPrTerms();
    const extra = Object.keys(rich).filter(k => !coreSet.has(k) && !k.startsWith("x_")).map(k => [k, rich[k].en, rich[k].vi, [], rich[k].dv || "", rich[k].de || "", rich[k].xv || "", rich[k].n || ""]);
    const L = tEl("nav", "lv-tn-list"), C = tEl("div", "lv-tn-card");
    tHere = all.filter(t => t[3].includes(s));
    const add = (h, items, num) => { if (!items.length) return; L.append(tEl("h4", "", h)); items.forEach((t, i) => { const b = tEl("button"); b.type = "button"; b.dataset.term = t[0]; if (num && i < 9) b.append(tEl("b", "", String(i + 1))); b.append(t[1]); b.onclick = () => pick(t); L.append(b); }); };
    add("Ở slide " + s, tHere, true); G.forEach(([h, items]) => add(h, items));
    if (extra.length) add("Thuật ngữ đề cương thêm (" + extra.length + ")", extra);
    const x = tEl("button", "st-btn lv-tn-x", "Đóng (T hoặc Esc)"); x.type = "button"; x.onclick = () => tdlg.close();
    const ipaBtn = tEl("button", "st-btn"), sw = tEl("button", "st-btn"), stt = tEl("span", "lv-tn-st"), foot = tEl("div", "lv-tn-x");
    ipaBtn.type = "button"; sw.type = "button";
    const drawIpa = () => { ipaBtn.textContent = "Phiên âm IPA: " + (tIpa ? "bật" : "tắt"); ipaBtn.setAttribute("aria-pressed", String(tIpa)); C.dataset.ipa = tIpa ? "1" : "0"; };
    ipaBtn.onclick = () => { tIpa = !tIpa; store.set("rmal_tn_ipa", tIpa ? "1" : "0"); drawIpa(); };
    const drawSw = () => { sw.textContent = "Chiếu lên máy chiếu: " + (tChieu ? "bật" : "tắt"); sw.setAttribute("aria-pressed", String(tChieu)); };
    sw.onclick = () => { tChieu = !tChieu; store.set("rmal_tn_chieu", tChieu ? "1" : "0"); drawSw(); const on = tdlg.querySelector("[data-term][aria-pressed=true]"); termSet(tChieu && on ? on.dataset.term : null); };
    drawIpa(); drawSw(); foot.append(stt, ipaBtn, sw, x);
    tdlg.textContent = ""; tdlg.append(L, C, foot); tdlg.showModal(); showTerm(tHere[0] || all[0]); L.scrollTop = 0; drawTermSt();
  }
  const pick = t => { showTerm(t); if (tChieu) termSet(t[0]); };   // chọn (bấm số hoặc bấm tên) mới chiếu; mở bảng thì chưa
  tdlg.addEventListener("close", () => termSet(null));
  tdlg.onclick = e => { if (e.target === tdlg) tdlg.close(); };
  $("#lv-tn").onclick = openTerms;
  addEventListener("keydown", e => {
    if (nhuong || e.metaKey || e.ctrlKey || e.altKey) return;
    if (tdlg.open) {   // đang xem thuật ngữ: phím không được đẩy slide hay mở nguồn
      e.stopImmediatePropagation();
      const so = /^(?:Digit|Numpad)([1-9])$/.exec(e.code || "");
      if (e.code === "KeyT" || e.key === "Escape") { e.preventDefault(); tdlg.close(); }
      else if (so && tHere[so[1] - 1]) { e.preventDefault(); pick(tHere[so[1] - 1]); }
      return;
    }
    if (e.code !== "KeyT" || e.repeat || dlg.open || e.target.matches("input,textarea,select")) return;
    e.preventDefault(); e.stopImmediatePropagation(); openTerms();
  }, true);
  /* ----- bảng phím tắt: nút hoặc phím ?, chỉ ở máy tính ----- */
  const PHIM = [["Lúc thuyết trình", [["Space hoặc →", "Sang bước kế"], ["←", "Lùi một bước"], ["↑ ↓", "Lùi hoặc tới một câu trong lời nói"], ["1 đến 9", "Mở, đóng nguồn của slide đang chiếu"], ["H", "Gợi ý"], ["M", "Bật, tắt mic"]]], ["Lúc hỏi đáp — 1 bàn tay trái (không cần chuột)", [["Q / W / E", "Mở ngay câu gửi lớp Q1 (S2) · Q2 (S9) · Q3 (S8) + khóa đọc"], ["S", "Khóa / mở khóa khung đang đọc (chống nhảy màn hình)"], ["R", "Trả lời xong ✓ (dọn màn + đưa máy chiếu về Slide 14)"], ["C", "Chiếu slide gợi ý của AI / bấm lại để quay về"], ["Space", "Nghe thầy / đổi lượt Tôi trả lời"], ["Enter", "Hỏi AI ngay câu đang hiện"], ["1 đến 9", "Mở nguồn của slide đang chiếu (vd S9 phím 1 = 10 câu test)"]]], ["Lúc nào cũng được", [["G", "Chọn slide, rồi gõ số slide"], ["T", "Thuật ngữ, rồi bấm số để chiếu thẻ"], ["A", "Ẩn, hiện cột Trợ lý AI"], ["Esc", "Đóng cái đang mở"], ["?", "Mở bảng này"]]]];
  const PHIM_NHO = ["Esc khi không mở gì sẽ đóng trang bục giảng. Lỡ tay thì bấm Lên bục lại.", "Con trỏ đang trong ô gõ thì phím chỉ ra chữ. Bấm chuột ra ngoài trước.", "Ở cửa sổ máy chiếu: F toàn màn hình, B tắt đen màn."];
  const pdlg = document.createElement("dialog"); pdlg.className = "lv-dlg lv-phim"; pdlg.setAttribute("aria-label", "Phím tắt"); $("#st-root").append(pdlg);
  const openPhim = () => {
    pdlg.innerHTML = "<h2>Phím tắt</h2>" + PHIM.map(([h, r]) => "<h3>" + h + "</h3><table>" + r.map(([k, v]) => "<tr><th>" + k + "</th><td>" + v + "</td></tr>").join("") + "</table>").join("") + PHIM_NHO.map(x => "<p>" + x + "</p>").join("") + '<button type="button" class="st-btn">Đóng (Esc)</button>';
    pdlg.querySelector("button").onclick = () => pdlg.close(); pdlg.tabIndex = -1; pdlg.showModal(); pdlg.focus(); pdlg.scrollTop = 0;   // không để con trỏ ở nút Đóng
  };
  pdlg.addEventListener("close", () => setTimeout(() => $("#st-root").focus(), 0));   // để Space sau đó vẫn sang slide, không mở lại bảng
  pdlg.onclick = e => { if (e.target === pdlg) pdlg.close(); };
  $("#lv-phim").onclick = openPhim;
  addEventListener("keydown", e => {
    if (nhuong || e.metaKey || e.ctrlKey || e.altKey) return;
    if (pdlg.open) { e.stopImmediatePropagation(); if (e.key === " " && e.target.tagName !== "BUTTON") e.preventDefault(); if (e.key === "Escape" || e.key === "?") { e.preventDefault(); pdlg.close(); } return; }
    if (e.key !== "?" || e.repeat || !$("#st-root").getClientRects().length || document.querySelector("dialog[open]") || e.target.matches("input,textarea,select")) return;
    e.preventDefault(); e.stopImmediatePropagation(); openPhim();
  }, true);
  /* ----- chọn slide: phím G hoặc nút; bấm ảnh, hoặc gõ số slide ----- */
  const cdlg = document.createElement("dialog"); cdlg.className = "lv-dlg lv-pick"; cdlg.setAttribute("aria-label", "Chọn slide"); $("#st-root").append(cdlg);
  let soGo = "", soTm = 0;
  const den = i => { clearTimeout(soTm); soGo = ""; cdlg.close(); run({ c: "goto", s: i }); };
  function openPick() {
    cdlg.textContent = ""; soGo = "";
    const here = projOn() ? P[0] : R.state().slide - 1, anh = document.querySelectorAll(".sl-thumb-grid[data-deck-idx]"), G = document.createElement("div"); G.className = "lv-pick-g";
    SL.forEach((sl, i) => {
      const b = document.createElement("button"), h = document.createElement("span"), t = document.createElement("small"); b.type = "button"; b.dataset.i = i; if (i === here) b.setAttribute("aria-current", "true");
      h.className = "lv-pick-a"; if (anh[i]) h.style.backgroundImage = anh[i].style.backgroundImage;
      t.textContent = (i + 1) + ". " + sl.title; b.append(h, t); b.onclick = () => den(i); G.append(b);
    });
    const c = document.createElement("p"); c.textContent = "Bấm vào slide, hoặc gõ số rồi Enter. Esc hay G để đóng."; cdlg.append(G, c); cdlg.showModal(); G.children[here].focus();
  }
  cdlg.onclick = e => { if (e.target === cdlg) cdlg.close(); };
  $("#lv-chon").onclick = openPick;
  addEventListener("keydown", e => {
    if (nhuong || e.metaKey || e.ctrlKey || e.altKey) return;
    if (!cdlg.open) {
      if (e.code !== "KeyG" || e.repeat || document.querySelector("dialog[open]") || e.target.matches("input,textarea,select")) return;
      e.preventDefault(); e.stopImmediatePropagation(); openPick(); return;
    }
    e.stopImmediatePropagation();   // đang chọn slide: phím không đẩy slide hay mở nguồn
    const so = /^(?:Digit|Numpad)([0-9])$/.exec(e.code || ""), B = [...cdlg.querySelectorAll("[data-i]")], at = Math.max(0, B.indexOf(document.activeElement));
    const di = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 4, ArrowUp: -4 }[e.key];
    if (e.code === "KeyG" || e.key === "Escape") { e.preventDefault(); clearTimeout(soTm); cdlg.close(); }
    else if (so) {
      e.preventDefault(); clearTimeout(soTm); soGo = (soGo + so[1]).slice(-2); if (+soGo > N) soGo = so[1];
      if (+soGo >= 1) { B[+soGo - 1].focus(); if (+soGo * 10 > N) den(+soGo - 1); else soTm = setTimeout(() => den(+soGo - 1), 1200); }   // "1" còn chờ số thứ hai (10–14)
    }
    else if (di) { e.preventDefault(); clearTimeout(soTm); soGo = ""; B[Math.max(0, Math.min(B.length - 1, at + di))].focus(); }
    else if (e.key === "Enter") { e.preventDefault(); den(at); }
  }, true);
  cdlg.addEventListener("close", () => { clearTimeout(soTm); soGo = ""; });
  /* ----- ghép điện thoại ----- */
  $("#lv-phone").onclick = async () => {
    const inf = await (await fetch("/info")).json(), L = inf.links;
    const draw = i => {
      dlg.innerHTML = "<h2>Ghép điện thoại</h2>" + (L.length ? '<div class="lv-qr">' + L[i].qr + "<ol><li>Cho máy tính và điện thoại dùng chung một mạng.</li><li>Mở Camera của iPhone, quét mã này.</li><li>Ghép một lần là nhớ hai tuần, miễn máy tính giữ nguyên địa chỉ mạng.</li></ol></div>"
        + (L.length > 1 ? '<div class="lv-net">' + L.map((x, j) => '<button type="button" class="st-btn" data-i="' + j + '" aria-pressed="' + (i === j) + '">' + (x.ip.startsWith("100.") ? "Qua Tailscale" : "Mạng " + x.ip) + "</button>").join("") + "</div>" : "")
        + "<p>Wi-Fi trường chặn hai máy thấy nhau? Bật Điểm truy cập cá nhân trên iPhone, cho máy tính bắt vào đó, rồi mở lại bảng này để lấy mã mới.</p>"
        : "<p>Máy tính chưa vào mạng nào. Bật Điểm truy cập cá nhân trên iPhone, cho máy tính bắt vào, rồi mở lại bảng này.</p>")
        + '<p><button type="button" class="st-btn" data-x>Đóng</button></p>';
    };
    draw(0); dlg.onclick = e => { const b = e.target.closest("button"); if (e.target === dlg || (b && "x" in b.dataset)) dlg.close(); else if (b && b.dataset.i) draw(+b.dataset.i); };
    dlg.showModal();
  };
  /* ----- chọn bộ nghe ----- */
  const tais = bar.querySelectorAll("[data-tai]"), drawTai = () => tais.forEach(b => b.setAttribute("aria-pressed", String((b.dataset.tai === "parakeet") === (ear.tai === "parakeet"))));
  /* #st-mic tắt hoặc bật thật ở cả hai tab; #st-q-mic khi đang nghe chỉ đổi lượt nên không dùng để nối lại mic được */
  const micBtn = () => "#st-mic";
  const dangToi = () => R.state().tab === "qa" && $("#st-root").classList.contains("qa-me");
  async function setTai(t, keep) {
    if (t === "parakeet") {
      if (!ear.pk) { toast("Máy này chưa có Parakeet. Vẫn nghe bằng Chrome."); return; }
      tais.forEach(b => b.disabled = true); toast("Đang nạp Parakeet. Lần đầu sau khi mở máy có thể mất nửa phút.");
      let ok = false; try { ok = (await (await post("/ear/nap")).json()).ok; } catch (e) {}
      tais.forEach(b => b.disabled = false);
      if (!ok) { ear.tai = "chrome"; drawTai(); toast("Parakeet không chạy được. Vẫn nghe bằng Chrome."); return; }
    }
    const on = R.state().mic === "listening" && !keep, me = dangToi(); if (on) click(micBtn());
    ear.tai = t; store.set("rmal_tai", t); drawTai();
    if (on) setTimeout(() => { click(micBtn()); if (me) click("#st-q-me"); }, 300);
    toast(t === "parakeet" ? "Đang dùng Parakeet. Bấm Nghe: Chrome để quay lại bất cứ lúc nào." : "Đã về bộ nghe của Chrome.");
  }
  /* ----- đổi giữa mic laptop và mic iPhone ----- */
  let doiTm = 0, meGiu = false;
  pm.doi = on => {
    clearTimeout(doiTm); const st = R.state().mic, run = st === "listening" || st === "starting";
    if (run) { meGiu = meGiu || dangToi(); click(micBtn()); }
    if (run || on || meGiu) doiTm = setTimeout(() => { if (R.state().mic !== "listening" && R.state().mic !== "starting") click(micBtn()); if (meGiu) click("#st-q-me"); meGiu = false; }, run || meGiu ? 300 : 0);
    toast(on ? "Đang nghe bằng mic iPhone." : "Đang nghe bằng mic laptop."); push();
  };
  pm.mat = () => toast("Mất tiếng từ iPhone. Đã tự về mic laptop.");
  canh.doi = () => { drawTai(); toast("Phòng vang, Chrome nghe hụt chữ. Đã tự đổi sang Parakeet, chị cứ đọc tiếp."); };
  canh.lac = () => R.state().tab !== "qa" && $("#st-micbar").dataset.lost === "1";
  ear.hong = () => { canh.tat = true; ear.tai = "chrome"; drawTai(); toast("Parakeet dừng giữa chừng. Đã tự về Chrome."); };   // chỉ trong lần mở này
  tais.forEach(b => b.onclick = () => { if (b.getAttribute("aria-pressed") !== "true") { if (b.dataset.tai === "chrome") canh.tat = true; setTai(b.dataset.tai); } });
  drawTai();
  const drawNoi = () => { const b = $("#lv-noi"); b.textContent = "Nguồn tự mở: " + (noiOn ? "bật" : "tắt"); b.setAttribute("aria-pressed", String(noiOn)); b.dataset.ok = noiOn ? 1 : 0; };
  $("#lv-noi").onclick = () => { noiOn = !noiOn; store.set("rmal_nguon_tu_mo", noiOn ? "1" : "0"); if (!noiOn) noiTat(); drawNoi(); }; drawNoi();
  $("#lv-start").onclick = () => { restart(); push(); };
  bar.querySelectorAll("[data-m]").forEach(b => b.onclick = () => run({ c: "mode", m: b.dataset.m }));

  /* bấm nút trên thanh công cụ bằng chuột xong thì nhả tiêu điểm ngay để phím Space luôn sang slide, không bật/tắt nhầm đồng hồ hay mic */
  $("#st-root").addEventListener("click", e => { if (e.detail > 0) { const b = e.target.closest("button"); if (b && !b.closest("dialog")) b.blur(); } });
  /* bấm trên máy tính, và bút trình chiếu USB/Bluetooth (PageDown/PageUp) */
  const hand = e => { if (e.isTrusted && !e.target.closest(".lv")) handAt = performance.now(); };
  addEventListener("pointerdown", hand, true); addEventListener("click", hand, true);
  /* hình slide trên laptop: khi màn chiếu đang mở thì hiện đúng như màn chiếu */
  let hinhW = null, hinhP = "", hinhGui = null;
  function hinhSlide() {
    const fr = $("#st-slideimg iframe"); if (!fr || !fr.classList.contains("on")) return;
    const w = fr.contentWindow;
    if (w !== hinhW) {
      hinhW = w; hinhP = ""; const goc = w.postMessage.bind(w);
      // gửi thẳng sự kiện vào khung: Safari/iPad không coi tin nhắn gửi hộ là của trang này, nên khung bỏ qua và đứng ở slide cũ
      hinhGui = m => w.dispatchEvent(new w.MessageEvent("message", { data: m, source: window }));
      w.postMessage = (m, o) => { if (m && m.rmalStep) { if (!projOn()) hinhGui(m); } else goc(m, o); };
    }
    const hl = chiSang(), k = projOn() ? P.join() + JSON.stringify(hl) : ""; if (k !== hinhP) { hinhP = k; if (k) hinhGui({ rmalStep: P, rmalHl: hl }); }
  }
  const NAMES = { wood1976: "Wood et al. 1976", swain1985: "Swain 1985", dekeyser2007: "DeKeyser 2007", rahayu2026: "Rahayu et al. 2026", pankeaw2026: "Pankeaw & Roungda", nguyen2023: "Nguyen & AlSaqqaf", purba2021: "Purba & Zaki", extra_studies: "Saienko · Hussein", macalister2025: "Macalister & Thao", nguyen2020: "Nguyen 2020", proposal_gap: "Đề cương 2.3: khoảng trống", sgk6: "SGK Global Success 6", foster2000: "AS-unit: Foster 2000", rubric03: "Thang chấm 0–3", proposal_blind: "Đề cương 3.3: chấm mù", kooli2016: "ICC: Koo & Li 2016" };
  /* nguồn của slide: phím 1, 2, 3… hoặc bấm nút; bấm lại thì đóng */
  const moNguon = k => { if (!projOn()) { toast("Mở màn chiếu trước, rồi bấm lại để hiện nguồn."); return; } run(evOpen && evKey === k ? { c: "evClose" } : { c: "ev", k }); };
  const nguonSo = n => { const e = (evs[P[0]] || [])[n - 1]; if (e) moNguon(e.k); else toast(!projOn() ? "Mở màn chiếu trước, rồi bấm lại để hiện nguồn." : (evs[P[0]] || []).length ? "Slide này chỉ có " + evs[P[0]].length + " nguồn." : "Slide này không có nguồn."); };
  $("#lv-evs").onclick = e => { const b = e.target.closest("[data-k]"); if (b) moNguon(b.dataset.k); };
  let evsKey = ""; const drawEvs = () => {
    const L = evs[P[0]] || [], k = P[0] + "|" + L.length + projOn(); if (k !== evsKey) { evsKey = k; $("#lv-evs").textContent = L.length ? "" : projOn() ? "Slide này không có nguồn." : "Mở màn chiếu để hiện nút nguồn (phím 1, 2, 3…)."; L.forEach((x, i) => { const b = document.createElement("button"), n = document.createElement("b"); b.type = "button"; b.dataset.k = x.k; n.textContent = i + 1; b.append(n, NAMES[x.k] || x.k); $("#lv-evs").append(b); }); }
    $("#lv-evs").querySelectorAll("button").forEach(b => { const v = String(evOpen && b.dataset.k === evKey); if (b.getAttribute("aria-pressed") !== v) b.setAttribute("aria-pressed", v); });
  };
  /* bấm vào hình slide: trúng nút nguồn thì mở nguồn, còn lại là hiện ý kế; bấm mép trái là lùi */
  $("#st-slideimg").addEventListener("click", e => {
    const box = $("#st-slideimg").getBoundingClientRect(), x = e.clientX - box.left, y = e.clientY - box.top, fr = $("#st-slideimg iframe"); let k = null;
    try { const t = fr.contentDocument.elementsFromPoint(x * fr.clientWidth / box.width, y * fr.clientHeight / box.height).map(o => o.closest(".ev-btn[data-ev]")).find(Boolean); k = t && t.dataset.ev; } catch (er) {}
    e.stopImmediatePropagation(); handAt = -1e5; if (k) moNguon(k); else run({ c: x < box.width * .2 ? "prev" : "next" });
  }, true);
  /* đang trình chiếu thì chạm chỗ trống không được đổi slide */
  $("#st-pane-script").addEventListener("click", e => { if (!e.target.closest("button,a,input,textarea,select,li,.st-sheet,.st-pace-row,.st-model,.st-now,.st-next-cue,.st-inline-cues,#st-slideimg")) e.stopImmediatePropagation(); }, true);
  addEventListener("keydown", e => {
    if (nhuong) return;
    if (e.isTrusted) handAt = performance.now();
    if (dlg.open || e.target.matches("input,textarea,select")) return;
    /* Hỏi–đáp: số mở hoặc đóng nguồn của slide đang chiếu cho thầy xem, mũi tên đổi thẻ, Esc đóng */
    if (R.state().tab === "qa" && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const so = /^(?:Digit|Numpad)([1-9])$/.exec(e.code || ""), ten = evOpen && e.key === "Escape" ? { c: "evClose" } : evOpen && evCan && evCan.t && (e.key === "ArrowRight" || e.key === "ArrowLeft") ? { c: "evKey", k: e.key } : null;
      if (so || ten) { e.preventDefault(); e.stopImmediatePropagation(); if (e.repeat) return; handAt = -1e5; so ? nguonSo(+so[1]) : run(ten); return; }
    }
    if (chieu && R.state().tab === "qa" && (e.key === "ArrowRight" || e.key === "ArrowDown") && !document.querySelector("#st-cardview:not([hidden])")) chieuVe();
    if ((e.code === "KeyC") && !e.metaKey && !e.ctrlKey && !e.altKey && R.state().tab === "qa") { const b = document.querySelector("#st-result:not([hidden]) .st-chieu"); if (b || chieu) { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) b ? b.click() : chieuVe(); } return; }
    if (e.key === "PageDown" || e.key === "PageUp") { e.preventDefault(); e.stopImmediatePropagation(); handAt = -1e5; run({ c: e.key === "PageDown" ? "next" : "prev" }); return; }
    if (e.metaKey || e.ctrlKey || e.altKey || R.state().tab !== "script" || (e.key === " " && (R._md().on || e.target.closest("button,a")))) return;
    const di = { ArrowRight: "next", " ": "next", ArrowLeft: "prev" }[e.key], so = /^(?:Digit|Numpad)([1-9])$/.exec(e.code || "");
    const xong = f => { e.preventDefault(); e.stopImmediatePropagation(); handAt = -1e5; f(); };
    if (evOpen && e.key === "Escape") xong(() => run({ c: "evClose" }));
    else if (noi && e.key === "Escape") xong(noiTat);
    else if (so) xong(() => { if (!e.repeat) nguonSo(+so[1]); });
    else if (evOpen && ["s", "z", "o", "h"].includes(e.key.toLowerCase())) xong(() => run({ c: "evKey", k: e.key.toLowerCase() }));
    else if (evOpen && evCan && evCan.t && !(noi && noi.tay) && (di === "next" || di === "prev") && e.key !== " ") xong(() => run({ c: "evKey", k: e.key }));
    else if (di) xong(() => run({ c: di }));
  }, true);

  /* ----- gửi trạng thái ----- */
  const txt = s => { const e = $(s); return e && !e.hidden ? e.textContent.trim() : ""; };
  let sentP = "", sentS = "", busy = false;
  function qa() {
    const box = $("#st-result"); if (!box || box.hidden) return null;
    const a = box.querySelector(".st-ans"); if (!a) return { q: txt("#st-result .st-asked"), lead: txt("#st-result .st-conf"), a: [] };
    const en = [...a.children].filter(x => x.matches(".st-al")), next = box.querySelector("[data-next]");
    const lines = en.map(x => [...x.querySelectorAll(".w")].map(w => w.textContent)), ws = en.flatMap(x => [...x.querySelectorAll(".w")]);
    let i = ws.findIndex(w => w.classList.contains("cur"));                       // chữ sắp nói; hết lượt thì lấy chữ sau chữ đã nói
    if (i < 0) { i = ws.length; while (i && !ws[i - 1].classList.contains("said")) i--; }
    let s = 0; while (s < lines.length - 1 && i >= lines[s].length) i -= lines[s++].length;
    const nut = box.querySelector(".st-chieu"), r = nut && nut.dataset.chieu.split(":").map(Number);
    return { k: R._qk ? R._qk() : "", chieu: r && [r[0], r[1], SL[r[0] - 1].title], q: txt("#st-result .st-asked"), lead: txt("#st-result .st-conf"), a: en.map((x, k) => [lines[k], x.nextElementSibling && x.nextElementSibling.matches(".st-av") ? x.nextElementSibling.textContent : ""]), at: [s, i], next: next ? next.textContent : "" };
  }
  // mục đang nói trên slide đang chiếu; "Chỉ bấm tay" thì sáng theo lần bấm, không theo giọng
  const chiSang = () => chieu ? chieu.hl : R._hl(P[0], P[1], mode !== "tay" || demo());
  function push() {
    if (term && P[0] !== termS) termSet(null);   // sang slide khác thì gỡ thẻ
    if (P[0] !== tayS) { tayS = P[0]; tayXong.clear(); }
    if (chieu && P[0] !== chieu.s) chieu = null;   // slide đã đổi bằng cách khác
    document.querySelectorAll("#st-root .st-chieu").forEach(b => { const [s, l] = b.dataset.chieu.split(":").map(Number), on = !!chieu && chieu.s === s - 1 && chieu.l === l;
      const t = on ? "Đang chiếu slide " + s + " · bấm để quay về" : "Chiếu slide " + s + " · " + SL[s - 1].title + " (phím C)";
      if (b.textContent !== t) b.textContent = t; b.setAttribute("aria-pressed", on); });
    const hl = chiSang(), pk = JSON.stringify([P, black, hl]);
    if (pk !== sentP) { sentP = pk; bc.postMessage({ p: P, black, hl }); }
    const st = R.state(), pos = st.pos - first[st.slide - 1], s = SL[st.slide - 1], c = SL[P[0]].clicks[P[1]], root = $("#st-root").classList;
    const chu = (l, w) => (SL[P[0]].lines[l] || "").split(/\s+/).slice(w, w + 5).join(" ").replace(/[“”,.:;]/g, "");
    let cue = c ? chu(c[0], c[1]) : "";
    if (bamTay()) { const x = tayKe(), mo = noi && noi.tay;   // chỗ cần bấm kế tiếp, tính cả lúc mở hoặc đóng nguồn
      cue = mo && !(x && x.l <= noi.l + 1) ? chu(noi.l + 1, 0) : x ? chu(x.l, x.c ? x.w : 0) : ""; }
    const nw = [...document.querySelectorAll("#st-now .w")];                    // chữ sắp nói trong câu đang đọc
    let w = nw.findIndex(x => x.classList.contains("cur")); if (w < 0) { w = nw.length; while (w && !nw[w - 1].classList.contains("said")) w--; }
    const lvlEl = $("#lv-lvl"); if (lvlEl) lvlEl.style.setProperty("--l", (st.mic === "listening" ? ear.lvl : 0) + "%");
    if (st.mic === "listening" && ear.cur && ear.cur.eng === "parakeet") { const ms = $("#st-mic-state"); if (ms && ms.textContent !== "Đang nghe · Parakeet") ms.textContent = "Đang nghe · Parakeet"; }
    const meTxt = st.tab === "qa" && root.contains("qa-me") && R._me ? R._me().slice(-1500) : "";   // lời của riêng lượt đang trả lời
    const S = { p: P, max: max(P[0]), n: N, title: SL[P[0]].title, en: s.lines[pos], vi: s.line_vis[pos] || "", nx: s.lines[pos + 1] || (SL[st.slide] ? SL[st.slide].lines[0] : ""), cue, ahead: ahead === null ? null : ahead + 1,
      sc: { s: st.slide, lines: s.lines, vis: s.line_vis, at: [pos, w] }, evKey, evCan, term, appxKey,
      clock: txt("#st-clock-t"), ck: $("#st-clock").dataset.c, cl: txt("#st-clock-l"), pace: txt("#st-pace"), pk: $("#st-pace").dataset.k, mic: st.mic, pm: pmState(), tab: st.tab, chieu: chieu ? [chieu.s + 1, chieu.l] : null, mode, black, troly: tlOn, proj: projOn(), evs: evs[P[0]] || [], evOpen,
      qa: st.tab === "qa" ? { live: root.contains("qa-live"), me: root.contains("qa-me"), meTxt, cur: qa() } : null };
    const chi = (s.chi && s.chi[pos]) || ""; S.chi = chi;
    const cb = $("#lv-chi"); if (cb) { const t = chi ? "☞ " + chi : ""; if (cb.textContent !== t) cb.textContent = t; cb.hidden = !t || st.tab !== "script"; }
    const k = JSON.stringify(S);
    if (!WEB && k !== sentS && !busy) { busy = true; sentS = k; post("/state", S).catch(() => { sentS = ""; }).finally(() => { busy = false; }); }
    const pj = $("#lv-proj"), ph = $("#lv-phone"), set = (e, t) => { if (e.textContent !== t) e.textContent = t; };
    pj.dataset.ok = projOn() ? 1 : 0; set(pj, projOn() ? "Màn chiếu đang mở" : "Mở màn chiếu");
    ph.dataset.ok = phones ? 1 : 0; set(ph, phones ? pm.on ? "Đã nối · mic iPhone" : "Điện thoại đã nối" : "Ghép điện thoại");
    bar.querySelectorAll("[data-m]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.m === mode)));
    drawEvs(); hinhSlide(); const now = $("#lv-now"); now.classList.toggle("wait", ahead !== null);
    const h = black ? "<b>Màn chiếu đang tối</b>" : ahead !== null ? "<b>Lời đã sang slide " + (ahead + 1) + ", bấm Tiếp</b>" : "Đang chiếu <b>slide " + (P[0] + 1) + "</b> · ý " + P[1] + "/" + max(P[0]);
    if (now._h !== h) { now._h = h; now.innerHTML = h; }
  }
  onPhones = push;
  onNhuong = () => {                                      // trang mới hơn đã cầm lái: trang này thôi nghe, thôi gửi
    pmOff(); clearTimeout(doiTm); if (["listening", "starting"].includes(R.state().mic)) click(micBtn());
    const c = document.createElement("div"); c.id = "lv-nhuong"; c.setAttribute("role", "alertdialog"); c.innerHTML = "<div><h2>Trang này đang nghỉ</h2><p>Chị vừa mở một trang trình chiếu khác. Chỉ một trang được điều khiển để màn chiếu không nhảy qua lại.</p><p>Đóng tab này, hoặc:</p><button type=\"button\" class=\"st-btn\">Dùng trang này</button></div>";
    c.querySelector("button").onclick = () => location.reload(); document.body.append(c);
  };
  if (WEB) { $("#lv-phone").style.display = bar.querySelector("[data-tai]").parentNode.style.display = "none"; bc.postMessage({ lai: MA }); }   // trang mở sau cầm lái
  else fetch("/info").then(r => r.json()).then(i => { ear.ok = i.ear; ear.pk = i.pk; if (ear.tai === "parakeet") setTai("parakeet", true); else if (ear.pk) post("/ear/nap").catch(() => {}); });
  R.open(); const v0 = voice(); if (v0) { P = v0; lastV = v0.join(); }
  bc.postMessage({ who: 1 });
  setInterval(() => { if (!nhuong) { follow(); nguonTheoLoi(); push(); } }, 60);
  addEventListener("beforeunload", e => { if (projOn() && !nhuong) e.preventDefault(); });
  window.RMAL_LIVE = { state: () => ({ P, mode, ahead, black, phones, proj: projOn(), evOpen, noi: noi && noi.k, appxKey, ear: !!ear.cur, tai: ear.cur ? ear.cur.eng : "", pm: pmState() }), run, tai: t => { ear.tai = t === true ? "apple" : t || "chrome"; store.set("rmal_tai", ear.tai); drawTai(); } };
}
const wait = () => window.RMAL_STAGE ? boot() : setTimeout(wait, 40);
document.readyState === "loading" ? addEventListener("DOMContentLoaded", wait) : wait();
})();
