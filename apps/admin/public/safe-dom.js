// Shared Trusted-Types-ready DOM helpers for Safqa Hub (zero innerHTML).
// Usage: import { h, clear, safeUrl, copyText, escHtml } from './safe-dom.js';
export function escHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

export function safeUrl(u, fallback = '#') {
  const s = String(u ?? '').trim();
  if (!s) return fallback;
  if (/^(https?:\/\/|\/(?!\/)|#)/.test(s)) return s;
  if (/^blob:/.test(s)) return s;
  return fallback;
}

export function clear(node) {
  if (node) node.replaceChildren();
  return node;
}

export function h(tag, props = null, ...children) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class' || k === 'className') el.className = String(v);
      else if (k === 'text') el.textContent = String(v);
      else if (k === 'dataset' && typeof v === 'object') Object.assign(el.dataset, v);
      else if (k === 'style' && typeof v === 'string') el.style.cssText = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'href' || k === 'src') el.setAttribute(k, safeUrl(v, ''));
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, String(v));
    }
  }
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

export async function copyText(text, toast) {
  const s = String(text ?? '');
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(s);
      toast?.('تم النسخ ✓');
      return true;
    }
  } catch { /* fall through to legacy textarea copy */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = s;
    ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    toast?.(ok ? 'تم النسخ ✓' : '⚠️ تعذّر النسخ');
    return ok;
  } catch {
    toast?.('⚠️ تعذّر النسخ');
    return false;
  }
}
