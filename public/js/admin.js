(() => {
  const list = document.getElementById('list');
  const H = { 'X-Requested-With': 'fetch' };

  async function del(url) {
    const r = await fetch(url, { method: 'DELETE', headers: H });
    if (!r.ok) alert('Delete failed');
    load();
  }

  function el(tag, text, cls) {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;   // textContent everywhere: no XSS from visitor names
    if (cls) e.className = cls;
    return e;
  }

  async function load() {
    const r = await fetch('/admin/api/visitors');
    const { visitors } = await r.json();
    list.replaceChildren();
    if (!visitors.length) list.append(el('p', 'No visitors yet.'));
    for (const v of visitors) {
      const row = el('div', undefined, 'row');
      const head = el('div', undefined, 'head');
      const info = el('div');
      info.append(el('strong', v.name), el('div', `${v.phone} - ${v.visitCount} visit(s) - last: ${v.lastVisitAt || '-'}`, 'meta'));
      const b = el('button', 'Delete visitor & all photos');
      b.onclick = () => confirm(`Delete ${v.name} and all their photos?`) && del(`/admin/api/visitors/${v.id}`);
      head.append(info, b);
      const thumbs = el('div', undefined, 'thumbs');
      for (const p of v.photos) {
        const t = el('div', undefined, 'thumb');
        const img = document.createElement('img'); img.src = p.url; img.loading = 'lazy'; img.alt = '';
        const x = el('button', '✕'); x.onclick = () => del(`/admin/api/photos/${p.id}`);
        t.append(img, x); thumbs.append(t);
      }
      row.append(head, thumbs); list.append(row);
    }
  }
  load();
})();
