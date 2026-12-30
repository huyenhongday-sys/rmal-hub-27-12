const kho = (che, lam) => new Promise((ok, loi) => { const o = indexedDB.open("pnk-khoa", 1); o.onupgradeneeded = () => o.result.createObjectStore("k"); o.onerror = () => loi(o.error);
  o.onsuccess = () => { const db = o.result, t = db.transaction("k", che), r = lam(t.objectStore("k")); t.oncomplete = () => { db.close(); ok(r.result); }; t.onerror = () => loi(t.error); }; });
const layKhoa = () => kho("readonly", s => s.get("khoa")), catKhoa = k => kho("readwrite", s => s.put(k, "khoa")), boKhoa = () => kho("readwrite", s => s.delete("khoa"));
const giai = (k, buf) => crypto.subtle.decrypt({ name: "AES-GCM", iv: buf.slice(0, 12) }, k, buf.slice(12));
const f = document.getElementById("f"), s = document.getElementById("s"), nhan = t => { s.textContent = t; };
const thongSo = async () => (await fetch(GOC + "khoa.json", { cache: "no-store" })).json();
const b64 = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));
async function thu(k, ts) { try { await giai(k, b64(ts.thu).buffer); return true; } catch (e) { return false; } }
async function vao() {
  await navigator.serviceWorker.register(GOC + "sw.js", { scope: GOC || "./" }); await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) await new Promise(ok => { navigator.serviceWorker.addEventListener("controllerchange", ok, { once: true }); setTimeout(ok, 3000); });
  location.reload();
}
f.onsubmit = async e => {
  e.preventDefault(); nhan("Đang mở…");
  try {
    const ts = await thongSo(), goc = await crypto.subtle.importKey("raw", new TextEncoder().encode(document.getElementById("m").value.normalize("NFC")), "PBKDF2", false, ["deriveKey"]);
    const k = await crypto.subtle.deriveKey({ name: "PBKDF2", salt: b64(ts.muoi), iterations: ts.vong, hash: "SHA-256" }, goc, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    if (!await thu(k, ts)) return nhan("Sai mật mã.");
    await catKhoa(k); sessionStorage.removeItem("pnk-vao"); await vao();
  } catch (er) { nhan("Trình duyệt này chưa mở được (cần Safari hoặc Chrome, không ở chế độ riêng tư)."); }
};
(async () => {   // máy đã nhập mật mã rồi thì vào thẳng, chỉ thử một lần để khỏi lặp
  try { const k = await layKhoa(); if (k && !sessionStorage.getItem("pnk-vao") && await thu(k, await thongSo())) { sessionStorage.setItem("pnk-vao", "1"); nhan("Đang mở…"); await vao(); } else sessionStorage.removeItem("pnk-vao"); } catch (e) {}
})();
