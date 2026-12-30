/* ===== Chữ thường / Chữ to: hai chế độ đọc lời, dùng chung cho MỌI môn (chị Pinky yêu cầu 30/12/2026).
   Chị đứng xa máy khi nói: Chữ to phải giữ câu đang đọc thật to và khung slide nhỏ. Đừng bỏ, xem AGENTS.md. ===== */
(() => {
  const chay = () => {
    const root = document.getElementById('st-root'), now = document.getElementById('st-now'), hang = root && root.querySelector('.st-pace-row');
    if (!now || !hang || document.getElementById('st-co')) return;
    const doc = (k, d) => { try { return Object.assign(d, JSON.parse(localStorage.getItem(k) || '{}')); } catch (e) { return d; } };
    const luu = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
    const C = doc('bg_co_chu', { to: true, max: 84, ipa: false, vi: false });   // chung cho mọi môn
    const may = matchMedia('(min-width:821px)');
    const kieu = document.createElement('style');
    kieu.textContent = `
#st-co,#st-co-nho,#st-co-to,#st-co-ipa,#st-co-vi{display:none}
@media (min-width:821px){
#st-co{display:flex}
.st-pace-row{flex-wrap:wrap;row-gap:4px}
.st-root.xa #st-vi-btn,.st-root.xa .st-pace-row [data-ipa-btn]:not(#st-co-ipa){display:none}
.st-root.xa #st-co-nho,.st-root.xa #st-co-to,.st-root.xa #st-co-ipa,.st-root.xa #st-co-vi{display:inline-flex;align-items:center;justify-content:center}
.st-root.xa .st-script-grid{grid-template-columns:clamp(200px,15vw,300px) minmax(0,1fr) !important;gap:16px;padding:10px 16px}
.st-root.xa .st-anchors,.st-root.xa .st-conn,.st-root.xa .st-title,.st-root.xa .st-l-now,.st-root.xa .st-l-lines,.st-root.xa .st-lines,.st-root.xa .st-nx-row.nx2{display:none !important}
.st-root.xa .st-right{gap:8px}
.st-root.xa .st-right .st-now{flex:1 1 0 !important;min-height:0 !important;max-height:none !important;height:auto !important;overflow:hidden !important;font-size:var(--xa-fs,64px) !important;line-height:1.18 !important;padding:12px 22px !important;text-wrap:pretty}
.st-root.xa:not(.xa-ipa) .st-now .w::after{content:none !important}
.st-root.xa.xa-ipa .st-now .w[data-ip]::after{content:attr(data-ip) !important;display:block;font:500 .36em/1.15 "Noto Sans","Helvetica Neue",Arial,sans-serif !important;color:#C7B3F5;white-space:nowrap}
.st-root.xa.xa-ipa .st-now .w.cur::after,.st-root.xa.xa-ipa .st-now .w.on::after{color:#4A2C86}
.st-root.xa:not(.xa-vi) .st-right .st-vi-cue{display:none !important}
.st-root.xa.xa-vi .st-right .st-vi-cue.off:not(:empty){display:block}
.st-root.xa .st-right .st-now.xa-cuon{overflow-y:auto !important}
.st-root.xa .st-now .st-ck{font-size:.3em;padding:.3em .5em;vertical-align:.5em}
.st-root.xa .st-right .st-vi-cue{font-size:21px !important;padding:7px 16px !important}
.st-root.xa .st-right .st-nx-row{display:flex;align-items:baseline;gap:14px;white-space:nowrap;overflow:hidden;font-size:clamp(21px,2.05vw,30px) !important;line-height:1.25 !important;padding:9px 18px !important}
.st-root.xa .st-right .st-nx-row *{font-size:inherit;line-height:inherit;margin:0}
.st-root.xa .st-right .st-nx-row b{flex:none}
.st-root.xa .st-right .st-nx-row span{display:block;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:left}
.st-root.xa .st-bar .st-clock-t{font-size:32px}
.st-root.xa .st-left .st-num b{font-size:60px}
.st-root.xa .st-left .st-click{font-size:17px;line-height:1.35}
}`;
    document.head.append(kieu);
    hang.insertAdjacentHTML('beforeend', '<div class="st-seg" id="st-co" role="group" aria-label="Cỡ chữ lời nói"><button type="button" data-co="thuong" title="Bố cục đầy đủ, dùng khi ngồi gần">Chữ thường</button><button type="button" data-co="to" title="Câu đang đọc thật to, slide thu nhỏ, đứng xa vẫn đọc được">Chữ to</button></div>' +
      '<button type="button" class="st-btn st-small" id="st-co-nho" title="Chữ to: nhỏ bớt">A−</button><button type="button" class="st-btn st-small" id="st-co-to" title="Chữ to: to thêm">A+</button>');
    const nut = id => document.getElementById(id);
    const nutIpa = root.querySelector('[data-ipa-btn]'), nutVi = nut('st-vi-btn');
    // bản đầu của Chữ to (30/12) bấm hộ hai nút trên: trả lại một lần cho môn nào đã bị tắt
    (() => {
      let mon = 'rmal'; try { mon = JSON.parse(document.getElementById('st-data').textContent).course_id || mon; } catch (e) {}
      for (const k of ['bg_co_chu:' + mon, 'xa_el_v1']) {
        const cu = doc(k, {}); if (!cu.go) continue;
        if (cu.nho && cu.nho.ipa && !root.classList.contains('ipa-on') && nutIpa) nutIpa.click();
        if (cu.nho && cu.nho.vi && nutVi && nutVi.getAttribute('aria-pressed') !== 'true') nutVi.click();
        try { localStorage.removeItem(k); } catch (e) {}
      }
    })();
    nutVi.insertAdjacentHTML('beforebegin', '<button type="button" class="st-btn st-small st-vi-btn" id="st-co-vi" title="Gợi ý tiếng Việt khi Chữ to">Gợi ý VI</button><button type="button" class="st-btn st-small st-vi-btn" id="st-co-ipa" title="Phiên âm dưới chữ khi Chữ to">Phiên âm</button>');
    let hen = 0, coHienTai = C.max;
    const vua = () => {
      hen = 0;
      if (!may.matches || !now.clientHeight || !now.textContent.trim()) return;
      now.classList.remove('xa-cuon');
      if (!C.to) return;
      let lo = 24, hi = C.max;
      while (lo < hi) {   // cỡ lớn nhất mà cả câu vẫn nằm trọn trong khung
        const m = (lo + hi + 1) >> 1; now.style.setProperty('--xa-fs', m + 'px');
        if (now.scrollHeight <= now.clientHeight + 1 && now.scrollWidth <= now.clientWidth + 1) lo = m; else hi = m - 1;
      }
      now.style.setProperty('--xa-fs', lo + 'px'); coHienTai = lo;
      if (now.scrollHeight > now.clientHeight + 1) {
        now.classList.add('xa-cuon');
        const c = now.querySelector('.w.cur, .w.on');
        if (c) now.scrollTop += c.getBoundingClientRect().top - now.getBoundingClientRect().top - now.clientHeight / 3;
      }
    };
    const lai = () => { if (!hen) hen = requestAnimationFrame(vua); };
    const ap = () => {
      root.classList.toggle('xa', C.to);
      root.classList.toggle('xa-ipa', C.ipa); root.classList.toggle('xa-vi', C.vi);
      nut('st-co-ipa').classList.toggle('on', C.ipa); nut('st-co-ipa').setAttribute('aria-pressed', String(C.ipa));
      nut('st-co-vi').classList.toggle('on', C.vi); nut('st-co-vi').setAttribute('aria-pressed', String(C.vi));
      nut('st-co').querySelectorAll('button').forEach(b => { const on = (b.dataset.co === 'to') === C.to; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
      luu('bg_co_chu', C); lai();
    };
    nut('st-co').onclick = e => { const b = e.target.closest('button'); if (!b) return; C.to = b.dataset.co === 'to'; b.blur(); ap(); };
    nut('st-co-nho').onclick = e => { C.max = Math.max(40, Math.min(C.max, coHienTai) - 8); e.currentTarget.blur(); ap(); };
    nut('st-co-to').onclick = e => { if (C.max < 84) C.max = Math.min(84, C.max + 8); else if (coHienTai >= C.max) C.max = Math.min(120, C.max + 8); e.currentTarget.blur(); ap(); };
    nut('st-co-ipa').onclick = e => { C.ipa = !C.ipa; e.currentTarget.blur(); ap(); };
    nut('st-co-vi').onclick = e => { C.vi = !C.vi; e.currentTarget.blur(); ap(); };
    new MutationObserver(lai).observe(now, { childList: true, subtree: true });
    new MutationObserver(() => { if (root.classList.contains('xa') !== C.to) root.classList.toggle('xa', C.to); lai(); }).observe(root, { attributes: true, attributeFilter: ['class', 'hidden'] });
    new ResizeObserver(lai).observe(now);
    document.fonts.ready.then(lai);
    ap();
  };
  document.readyState === 'loading' ? addEventListener('DOMContentLoaded', chay) : chay();
})();
