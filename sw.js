const kho = (che, lam) => new Promise((ok, loi) => { const o = indexedDB.open("pnk-khoa", 1); o.onupgradeneeded = () => o.result.createObjectStore("k"); o.onerror = () => loi(o.error);
  o.onsuccess = () => { const db = o.result, t = db.transaction("k", che), r = lam(t.objectStore("k")); t.oncomplete = () => { db.close(); ok(r.result); }; t.onerror = () => loi(t.error); }; });
const nhapKhoa = byte => crypto.subtle.importKey("raw", byte, { name: "AES-GCM" }, false, ["decrypt"]);
// cất 32 byte khoá, không cất CryptoKey: Safari không đọc được CryptoKey trong service worker (bugs.webkit.org 183167)
// ô "byte" là kiểu cất mới; ô "khoa" là CryptoKey của bản đăng đầu, còn đọc được thì vẫn dùng
const layKhoa = async () => { const b = await kho("readonly", s => s.get("byte")); if (b) return nhapKhoa(b); const cu = await kho("readonly", s => s.get("khoa")); return cu instanceof CryptoKey ? cu : null; };
const catKhoa = byte => kho("readwrite", s => s.put(byte, "byte")), boKhoa = async () => { await kho("readwrite", s => s.delete("byte")); await kho("readwrite", s => s.delete("khoa")); };
const giai = (k, buf) => crypto.subtle.decrypt({ name: "AES-GCM", iv: buf.slice(0, 12) }, k, buf.slice(12));
const PHAM = new URL(self.registration.scope).pathname;
const KIEU = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", json: "application/json", pdf: "application/pdf", mp3: "audio/mpeg", mp4: "video/mp4", png: "image/png", webp: "image/webp", jpg: "image/jpeg", svg: "image/svg+xml", txt: "text/plain; charset=utf-8" };
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(clients.claim()));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || !u.pathname.startsWith(PHAM)) return;
  let ten = u.pathname.slice(PHAM.length); if (!ten || ten.endsWith("/")) ten += "index.html";
  if (["sw.js", "mo.js", "khoa.json", "robots.txt"].includes(ten)) return;
  e.respondWith(moFile(e.request, ten));
});
async function moFile(req, ten) {
  const k = await layKhoa().catch(() => null); if (!k) return fetch(req);
  const r = await fetch(PHAM + ten + ".enc", { cache: "no-cache" }); if (!r.ok) return fetch(req);
  let ro; try { ro = await giai(k, await r.arrayBuffer()); } catch (er) { await boKhoa(); return fetch(req); }   // mật mã đã đổi: hỏi lại
  const h = { "Content-Type": KIEU[ten.split(".").pop().toLowerCase()] || "application/octet-stream", "Accept-Ranges": "bytes", "Cache-Control": "no-store" };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") || "");
  if (m && (m[1] || m[2])) {   // trình phát tiếng trên iPhone xin từng đoạn
    const n = ro.byteLength, a = m[1] ? +m[1] : Math.max(0, n - +m[2]), b = m[1] && m[2] ? Math.min(+m[2], n - 1) : n - 1;
    return new Response(ro.slice(a, b + 1), { status: 206, headers: { ...h, "Content-Range": "bytes " + a + "-" + b + "/" + n, "Content-Length": String(b - a + 1) } });
  }
  return new Response(ro, { headers: { ...h, "Content-Length": String(ro.byteLength) } });
}
