/*
 * Private notes: unlock and render.
 * private.html has <body data-note="private"> and loads data/private.bin,
 * which tools/lock.py made from notes/private.md.
 *
 * File format: "PNB1" | iterations (uint32, big-endian) | salt (16) | iv (12) | AES-GCM ciphertext+tag
 * Key: PBKDF2-SHA256(password, salt, iterations) -> AES-256-GCM
 * Every locked file shares one salt, so one unlock covers any locked page you add later.
 */
(() => {
  'use strict';

  const MAGIC = 'PNB1';
  const STORE = 'private-notes-key';
  const $ = (id) => document.getElementById(id);
  // Quarto blog: private.qmd sets <div id="private-notes" data-src="private/data/private.bin">
  const root = $('private-notes');
  const src = (root && root.dataset.src) || `data/${document.body.dataset.note}.bin`;

  const gate = $('gate'), form = $('gateForm'), pw = $('pw'), remember = $('remember');
  const err = $('gateError'), status = $('status');
  const content = $('content'), lockBtn = $('lockBtn');

  const hex = (u) => Array.from(u, (x) => x.toString(16).padStart(2, '0')).join('');
  const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  function parse(buf) {
    const u = new Uint8Array(buf);
    if (u.length < 37 || new TextDecoder().decode(u.slice(0, 4)) !== MAGIC) throw new Error('format');
    return {
      iter: new DataView(buf).getUint32(4, false),
      salt: u.slice(8, 24),
      iv: u.slice(24, 36),
      ct: u.slice(36),
    };
  }

  // Key is kept for this tab (sessionStorage), and on this device too if asked (localStorage).
  function readStored() {
    for (const s of [() => sessionStorage, () => localStorage]) {
      try { const v = s().getItem(STORE); if (v) return JSON.parse(v); } catch (e) { /* ignore */ }
    }
    return null;
  }
  function writeStored(obj, persist) {
    const v = JSON.stringify(obj);
    try { sessionStorage.setItem(STORE, v); } catch (e) { /* ignore */ }
    if (persist) { try { localStorage.setItem(STORE, v); } catch (e) { /* ignore */ } }
  }
  function clearStored() {
    try { sessionStorage.removeItem(STORE); } catch (e) { /* ignore */ }
    try { localStorage.removeItem(STORE); } catch (e) { /* ignore */ }
  }

  async function derive(password, salt, iter) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter },
      base, { name: 'AES-GCM', length: 256 }, true, ['decrypt']);
  }
  async function decrypt(key, blob) {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: blob.iv }, key, blob.ct);
    return new TextDecoder().decode(pt);
  }

  function showStatus(msg) { status.textContent = msg; status.hidden = false; }

  function render(md) {
    window.Notes.render(md);
    gate.hidden = true;
    lockBtn.hidden = false;
  }

  let blob = null;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!blob || !pw.value) return;
    const btn = form.querySelector('button');
    btn.disabled = true; btn.textContent = 'Unlocking…'; err.textContent = '';
    try {
      const key = await derive(pw.value, blob.salt, blob.iter);
      const md = await decrypt(key, blob);
      writeStored({ salt: hex(blob.salt), iter: blob.iter, key: b64(await crypto.subtle.exportKey('raw', key)) }, remember.checked);
      pw.value = '';
      render(md);
    } catch (x) {
      err.textContent = 'That password didn’t unlock these notes. Check it and try again.';
      pw.select();
    } finally {
      btn.disabled = false; btn.textContent = 'Unlock';
    }
  });

  lockBtn.addEventListener('click', () => {
    clearStored();
    content.innerHTML = '';
    location.replace(location.pathname);
  });

  async function start() {
    if (!window.crypto || !crypto.subtle) {
      showStatus('This page has to be opened over https (or on localhost) to decrypt the notes.');
      return;
    }
    try {
      const r = await fetch(src,{ cache: 'no-cache' });
      if (!r.ok) throw new Error(String(r.status));
      blob = parse(await r.arrayBuffer());
    } catch (x) {
      showStatus(`Couldn’t load ${src}. Run _private-notes/lock.py to create it, then re-render and reload. (Opening the file directly from your disk won’t work; use a local server.)`);
      return;
    }

    const s = readStored();
    if (s && s.salt === hex(blob.salt) && s.iter === blob.iter) {
      try {
        const key = await crypto.subtle.importKey('raw', unb64(s.key), 'AES-GCM', true, ['decrypt']);
        render(await decrypt(key, blob));
        return;
      } catch (x) { clearStored(); }
    }
    status.hidden = true;
    gate.hidden = false;
    pw.focus();
  }

  start();
})();
