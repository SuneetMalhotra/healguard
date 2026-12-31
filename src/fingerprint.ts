/**
 * An element fingerprint describes WHAT an element is to a user,
 * independently of the selector that found it: its role, accessible
 * name, visible text, form label, and where it sits on the page.
 * Selectors, ids, test ids and class names are deliberately NOT part
 * of identity, because those are exactly what breaks and gets healed.
 */
export interface Fingerprint {
  tag: string;
  role: string;
  name: string;          // accessible name (aria-label, labelledby, label, alt, title, text)
  text: string;          // own visible text, normalised
  type: string;          // input/button type
  nameAttr: string;      // form field name="" (stable in most apps)
  hrefPath: string;      // link path without host/query
  label: string;         // associated <label> text
  heading: string;       // nearest preceding heading text
  container: string;     // nearest landmark/dialog/form/row accessible label
  /**
   * How many different containers with this same label hold an element with this role and name. Above 1, the
   * label does not tell them apart ("form" around every button). Missing in baselines recorded before 1.2.
   */
  containerCount?: number;
  dupIndex: number;      // index among elements on the page with the same role+name
  dupCount: number;      // how many elements share role+name
  icon: string;          // icon hint for icon-only controls (svg title, use href, data-icon)
  nearLabel: string;     // text of an adjacent <label> even if it is no longer associated
  altNames: string[];    // every user-facing name source: aria-label, labelledby, <label>, placeholder, title, alt, value, text
  slot: { index: number; count: number }; // position among same-role elements inside its container (row, list item, form...)
  peerNames: string[];   // names of the other same-role elements in its container at record time
  box: { x: number; y: number; w: number; h: number }; // relative to viewport size (0..1)
  /** DOM-level hints. NOT used for identity (compare ignores them); used by the similarity healer. */
  dom?: { id: string; classes: string[]; attrs: Record<string, string>; depth: number; siblingIndex: number; parentTag: string };
}

/**
 * Page facts that several captures can share. Valid only while the page does not change,
 * so it must not outlive one synchronous pass over the elements.
 */
export interface CaptureMemo {
  roles?: Map<Element, string>;
  names?: Map<Element, string>;
  containers?: Map<Element, string>;
  /** Elements in document order, by role and then by accessible name. */
  byRole?: Map<string, Map<string, Element[]>>;
}

/**
 * Runs inside the browser. Must be self-contained (it is serialised by Playwright).
 *
 * Pass the same `memo` object when capturing many elements of an unchanged page: without it,
 * every capture works out the name of every element with the same role again.
 */
export function captureInPage(el: Element, memo?: CaptureMemo): Fingerprint {
  // `elements.map(captureInPage)` passes an index here.
  const shared: CaptureMemo = memo && typeof memo === 'object' ? memo : {};
  const roles = (shared.roles ??= new Map<Element, string>());
  const names = (shared.names ??= new Map<Element, string>());
  const containers = (shared.containers ??= new Map<Element, string>());
  const remember = (known: Map<Element, string>, e: Element, find: (e: Element) => string): string => {
    let v = known.get(e);
    if (v === undefined) known.set(e, v = find(e));
    return v;
  };

  const norm = (s: string | null | undefined) =>
    (s || '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 200);

  const findRole = (e: Element): string => {
    const explicit = e.getAttribute('role');
    if (explicit) return explicit.split(' ')[0];
    const tag = e.tagName.toLowerCase();
    const type = (e.getAttribute('type') || '').toLowerCase();
    if (tag === 'button') return 'button';
    if (tag === 'a' && e.hasAttribute('href')) return 'link';
    if (tag === 'input') {
      if (['button', 'submit', 'reset', 'image'].includes(type)) return 'button';
      if (type === 'checkbox') return 'checkbox';
      if (type === 'radio') return 'radio';
      if (type === 'range') return 'slider';
      if (type === 'search') return 'searchbox';
      return 'textbox';
    }
    if (tag === 'textarea') return 'textbox';
    if (tag === 'select') return 'combobox';
    if (/^h[1-6]$/.test(tag)) return 'heading';
    if (tag === 'img') return 'img';
    if (tag === 'li') return 'listitem';
    if (tag === 'tr') return 'row';
    if (tag === 'td') return 'cell';
    if (tag === 'nav') return 'navigation';
    if (tag === 'dialog') return 'dialog';
    if (tag === 'form') return 'form';
    return '';
  };
  const implicitRole = (e: Element): string => remember(roles, e, findRole);

  const labelFor = (e: Element): string => {
    const id = e.getAttribute('id');
    let t = '';
    if (id) {
      const l = e.ownerDocument.querySelector(`label[for="${CSS.escape(id)}"]`);
      if (l) t = l.textContent || '';
    }
    if (!t) {
      const wrap = e.closest('label');
      if (wrap) t = wrap.textContent || '';
    }
    return norm(t);
  };

  const findName = (e: Element): string => {
    const lb = e.getAttribute('aria-labelledby');
    if (lb) {
      const t = lb.split(/\s+/).map(id => e.ownerDocument.getElementById(id)?.textContent || '').join(' ');
      if (norm(t)) return norm(t);
    }
    const al = e.getAttribute('aria-label');
    if (norm(al)) return norm(al);
    const tag = e.tagName.toLowerCase();
    if (['input', 'textarea', 'select'].includes(tag)) {
      const type = (e.getAttribute('type') || '').toLowerCase();
      if (['button', 'submit', 'reset'].includes(type)) return norm((e as HTMLInputElement).value || type);
      const l = labelFor(e);
      if (l) return l;
      if (norm(e.getAttribute('placeholder'))) return norm(e.getAttribute('placeholder'));
    }
    if (tag === 'img') return norm(e.getAttribute('alt'));
    const txt = norm((e as HTMLElement).innerText ?? e.textContent);
    if (txt) return txt;
    const imgAlt = e.querySelector('img[alt]')?.getAttribute('alt');
    if (norm(imgAlt)) return norm(imgAlt);
    return norm(e.getAttribute('title'));
  };
  const accName = (e: Element): string => remember(names, e, findName);

  const iconHint = (e: Element): string => {
    const parts: string[] = [];
    const svgTitle = e.querySelector('svg title');
    if (svgTitle) parts.push(svgTitle.textContent || '');
    const use = e.querySelector('use');
    if (use) parts.push((use.getAttribute('href') || use.getAttribute('xlink:href') || '').replace(/^.*#/, ''));
    for (const a of ['data-icon', 'data-testid-icon', 'icon', 'name']) {
      const v = e.querySelector(`[${a}]`)?.getAttribute(a);
      if (v) parts.push(v);
    }
    const ic = e.querySelector('i[class], span[class*="icon"]');
    if (ic) {
      const m = (ic.getAttribute('class') || '').match(/(?:fa|icon|bi|mdi|lucide)-([a-z0-9-]+)/i);
      if (m) parts.push(m[1]);
    }
    return norm(parts.join(' '));
  };

  const nearestHeading = (e: Element): string => {
    const all = Array.from(e.ownerDocument.querySelectorAll('h1,h2,h3,h4,h5,h6,[role="heading"]'));
    let best = '';
    for (const h of all) {
      // DOCUMENT_POSITION_FOLLOWING (4): e comes after h
      if (h.compareDocumentPosition(e) & 4) best = h.textContent || '';
    }
    return norm(best);
  };

  const containerOf = (e: Element): Element | null | undefined => e.parentElement?.closest('[role="dialog"],dialog,form,nav,[role="navigation"],section[aria-label],[role="region"],aside,tr,[role="row"],li,fieldset');
  const findContainer = (e: Element): string => {
    const c = containerOf(e);
    if (!c) return '';
    const al = c.getAttribute('aria-label');
    if (al) return norm(c.tagName + ':' + al);
    const lb = c.getAttribute('aria-labelledby');
    if (lb) return norm(c.tagName + ':' + lb.split(/\s+/).map(id => c.ownerDocument.getElementById(id)?.textContent || '').join(' '));
    const legend = c.querySelector('legend');
    if (legend) return norm(c.tagName + ':' + legend.textContent);
    const tag = c.tagName.toLowerCase();
    if (tag === 'tr' || c.getAttribute('role') === 'row' || tag === 'li') {
      // The row is identified by the text of its other cells (not the cell holding the element).
      const cells = Array.from(c.querySelectorAll('td,th,[role="cell"],[role="gridcell"]')).filter(x => !x.contains(e));
      const txt = cells.length
        ? cells.map(x => (x as HTMLElement).innerText || x.textContent || '').join(' | ')
        : ((c as HTMLElement).innerText || c.textContent || '').replace((e as HTMLElement).innerText || e.textContent || '', '');
      return norm(tag + ':' + txt).slice(0, 120);
    }
    return norm(tag);
  };
  const containerLabel = (e: Element): string => remember(containers, e, findContainer);

  const ownText = (e: Element): string => {
    let t = '';
    e.childNodes.forEach(n => { if (n.nodeType === 3) t += n.textContent; });
    return norm(t) || norm((e as HTMLElement).innerText ?? e.textContent);
  };

  const nearLabel = (e: Element): string => {
    for (const s of [e.previousElementSibling, e.parentElement?.previousElementSibling]) {
      if (s && s.tagName === 'LABEL') return norm(s.textContent);
    }
    return '';
  };

  const role = implicitRole(el);
  const name = accName(el);
  const altNames = Array.from(new Set([
    el.getAttribute('aria-label'), labelFor(el), el.getAttribute('placeholder'), el.getAttribute('title'),
    el.getAttribute('alt'), (el as HTMLInputElement).value && ['button', 'submit', 'reset'].includes((el.getAttribute('type') || '').toLowerCase()) ? (el as HTMLInputElement).value : '',
    (el as HTMLElement).innerText ?? el.textContent, name,
  ].map(x => norm(x).replace(/\s*\(\d+\)$/, '')).filter(x => x.length >= 2)));
  const containerEl = containerOf(el);
  const sameRoleInContainer = containerEl ? Array.from(containerEl.querySelectorAll('*')).filter(c => implicitRole(c) === role) : [el];
  const slot = { index: Math.max(0, sameRoleInContainer.indexOf(el)), count: sameRoleInContainer.length };
  const peerScope = containerEl || el.parentElement?.parentElement || el.ownerDocument.body;
  const peerNames = Array.from(new Set(Array.from(peerScope.querySelectorAll('*'))
    .filter(c => c !== el && implicitRole(c) === role).map(c => accName(c)).filter(Boolean))).slice(0, 20);
  const doc = el.ownerDocument;
  const byRole = (shared.byRole ??= new Map<string, Map<string, Element[]>>());
  let sameRole = byRole.get(role);
  if (!sameRole) {
    byRole.set(role, sameRole = new Map<string, Element[]>());
    for (const c of Array.from(doc.querySelectorAll('*'))) {
      if (implicitRole(c) !== role) continue;
      const n = accName(c), group = sameRole.get(n);
      if (group) group.push(c); else sameRole.set(n, [c]);
    }
  }
  const candidates = sameRole.get(name) || [];
  const container = containerLabel(el);
  const r = (el as HTMLElement).getBoundingClientRect();
  const vw = doc.defaultView?.innerWidth || 1, vh = doc.defaultView?.innerHeight || 1;
  const href = el.getAttribute('href') || '';
  let hrefPath = '';
  try {
    if (href) {
      const u = new URL(href, doc.baseURI);
      const here = new URL(doc.baseURI);
      // In-page hash routes (#/active, #!/active) are compared by route, not by where the app is hosted.
      hrefPath = u.hash && u.origin + u.pathname === here.origin + here.pathname
        ? '#' + u.hash.replace(/^#!?\/?/, '/')
        : u.pathname;
    }
  } catch { hrefPath = href; }

  return {
    tag: el.tagName.toLowerCase(),
    role,
    name,
    text: ownText(el),
    type: norm(el.getAttribute('type')),
    nameAttr: norm(el.getAttribute('name')),
    hrefPath,
    label: labelFor(el),
    heading: nearestHeading(el),
    container,
    ...(container ? { containerCount: Math.max(1, new Set(candidates.filter(c => containerLabel(c) === container).map(containerOf)).size) } : {}),
    dupIndex: Math.max(0, candidates.indexOf(el)),
    dupCount: candidates.length,
    icon: iconHint(el),
    nearLabel: nearLabel(el),
    altNames,
    slot,
    peerNames,
    box: { x: r.x / vw, y: r.y / vh, w: r.width / vw, h: r.height / vh },
    dom: (() => {
      const attrs: Record<string, string> = {};
      for (const a of Array.from(el.attributes)) {
        if (a.name === 'id' || a.name === 'class' || a.name.startsWith('data-hg')) continue;
        attrs[a.name] = (a.value || '').slice(0, 80);
      }
      let depth = 0; for (let p = el.parentElement; p; p = p.parentElement) depth++;
      const sibs = el.parentElement ? Array.from(el.parentElement.children).filter(c => c.tagName === el.tagName) : [el];
      return { id: el.id || '', classes: Array.from(el.classList).slice(0, 12), attrs, depth, siblingIndex: sibs.indexOf(el), parentTag: (el.parentElement?.tagName || '').toLowerCase() };
    })(),
  };
}
