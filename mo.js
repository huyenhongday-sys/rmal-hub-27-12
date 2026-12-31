const kho = (che, lam) => new Promise((ok, loi) => { const o = indexedDB.open("pnk-khoa", 1); o.onupgradeneeded = () => o.result.createObjectStore("k"); o.onerror = () => loi(o.error);
  o.onsuccess = () => { const db = o.result, t = db.transaction("k", che), r = lam(t.objectStore("k")); t.oncomplete = () => { db.close(); ok(r.result); }; t.onerror = () => loi(t.error); }; });
const nhapKhoa = byte => crypto.subtle.importKey("raw", byte, { name: "AES-GCM" }, false, ["decrypt"]);
// cất 32 byte khoá, không cất CryptoKey: Safari không đọc được CryptoKey trong service worker (bugs.webkit.org 183167)
// ô "byte" là kiểu cất mới; ô "khoa" là CryptoKey của bản đăng đầu, còn đọc được thì vẫn dùng
const layKhoa = async () => { const b = await kho("readonly", s => s.get("byte")); if (b) return nhapKhoa(b); const cu = await kho("readonly", s => s.get("khoa")); return cu instanceof CryptoKey ? cu : null; };
const catKhoa = byte => kho("readwrite", s => s.put(byte, "byte")), boKhoa = async () => { await kho("readwrite", s => s.delete("byte")); await kho("readwrite", s => s.delete("khoa")); };
const giai = (k, buf) => crypto.subtle.decrypt({ name: "AES-GCM", iv: buf.slice(0, 12) }, k, buf.slice(12));
const f = document.getElementById("f"), s = document.getElementById("s"), nhan = t => { s.textContent = t; };
const thongSo = async () => (await fetch(GOC + "khoa.json", { cache: "no-store" })).json();
const b64 = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));
async function thu(k, ts) { try { await giai(k, b64(ts.thu).buffer); return true; } catch (e) { return false; } }
async function vao() {
  const sw = navigator.serviceWorker, doi = new Promise(ok => { sw.addEventListener("controllerchange", ok, { once: true }); setTimeout(ok, 4000); });
  const r = await sw.register(GOC + "sw.js", { scope: GOC || "./" }); await r.update().catch(() => {}); await sw.ready;
  if (!sw.controller || r.installing || r.waiting) await doi;
  sessionStorage.setItem("pnk-vao", Date.now()); location.reload();
}
f.onsubmit = async e => {
  e.preventDefault(); nhan("Đang mở…");
  if (!navigator.serviceWorker) return nhan("Chỗ đang mở link không chạy được trang này. Hãy mở bằng Safari, không mở trong Zalo, không dùng tab riêng tư.");
  try {
    const ts = await thongSo(), goc = await crypto.subtle.importKey("raw", new TextEncoder().encode(document.getElementById("m").value.normalize("NFC")), "PBKDF2", false, ["deriveBits"]);
    const byte = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: b64(ts.muoi), iterations: ts.vong, hash: "SHA-256" }, goc, 256);
    if (!await thu(await nhapKhoa(byte), ts)) return nhan("Sai mật mã.");
    await catKhoa(byte); await vao();
  } catch (er) { nhan("Chưa mở được. Hãy mở link bằng Safari (không mở trong Zalo, không dùng tab riêng tư). Mã lỗi: " + (er && (er.name + " " + er.message))); }
};
(async () => {   // máy đã nhập mật mã rồi thì vào thẳng; vừa vào mà vẫn thấy trang hỏi thì báo, không lặp
  try {
    const k = await layKhoa(); if (!k || !await thu(k, await thongSo())) return;
    if (Date.now() - (+sessionStorage.getItem("pnk-vao") || 0) < 20000) { sessionStorage.removeItem("pnk-vao"); return nhan("Mật mã đúng nhưng máy chưa mở được trang. Chụp màn hình này gửi em. (" + (navigator.serviceWorker.controller ? "B" : "A") + " · " + (navigator.userAgent.match(/(OS [\d_]+|Version\/[\d.]+|CriOS\/\d+)/g) || []).join(" ") + ")"); }
    nhan("Đang mở…"); await vao();
  } catch (e) {}
})();
