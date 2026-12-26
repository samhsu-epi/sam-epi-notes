/*
 * Renders a page's Markdown into the page.
 * Public pages: <body data-page="NAME"> loads content/NAME.md (anyone can read it).
 * The private page uses lock.js, which decrypts first and then calls Notes.render().
 */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);

  function slug(text, used) {
    const s = text.toLowerCase().trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'section';
    let out = s, i = 2;
    while (used.has(out)) out = `${s}-${i++}`;
    used.add(out);
    return out;
  }

  function render(md) {
    const content = $('content'), toc = $('toc'), page = $('page');
    content.innerHTML = window.marked
      ? window.marked.parse(md, { gfm: true, breaks: true })
      : `<pre>${md.replace(/[&<]/g, (c) => (c === '&' ? '&amp;' : '&lt;'))}</pre>`;

    content.querySelectorAll('table').forEach((t) => {
      const w = document.createElement('div');
      w.className = 'table-wrap';
      t.replaceWith(w); w.appendChild(t);
    });

    const used = new Set();
    const heads = [...content.querySelectorAll('h2')];
    heads.forEach((h) => { if (!h.id) h.id = slug(h.textContent, used); });
    if (toc && heads.length >= 3) {
      toc.innerHTML = '<h2>On this page</h2><ul></ul>';
      const ul = toc.querySelector('ul');
      heads.forEach((h) => {
        const li = document.createElement('li');
        const a = document.createElement('a');
        a.href = `#${h.id}`; a.textContent = h.textContent;
        li.appendChild(a); ul.appendChild(li);
      });
      toc.hidden = false;
      page.classList.add('has-toc');
    }

    $('status').hidden = true;
    page.hidden = false;
    document.querySelectorAll('[data-after-load]').forEach((el) => { el.hidden = false; });
    if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
  }

  window.Notes = { render };

  const name = document.body.dataset.page;
  if (name) {
    fetch(`content/${name}.md`, { cache: 'no-cache' })
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.text(); })
      .then(render)
      .catch(() => {
        const s = $('status');
        s.textContent = `Couldn’t load content/${name}.md. Check the file exists. (Opening the page straight from your disk won’t work; use a local server.)`;
        s.hidden = false;
      });
  }
})();
