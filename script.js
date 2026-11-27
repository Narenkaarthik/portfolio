(() => {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

  /* Quote scene. The reveal is a timed animation, not scrubbed by the scroll wheel: the first scroll
     (or a few idle seconds) plays it in full, and scrolling back to the top plays it in reverse.
     Every moving part is a CSS transition on transform or opacity, so it runs on the compositor. */
  const quote = document.getElementById('quote');
  const stageEl = quote.querySelector('.stage');
  const q2 = quote.querySelector('.q2');
  const words = [...quote.querySelectorAll('.w')];
  const header = document.querySelector('.site-header');
  const contact = document.getElementById('contact');
  const bar = document.getElementById('progress-bar');
  const m = { max: 0, qTop: 0, qEnd: 0, cTop: Infinity };
  const IDLE_REVEAL_MS = 4500;
  let ticking = false;
  let sceneT = 0;
  let idleTimer = 0;

  words.forEach((w, i) => w.style.setProperty('--i', i));

  function measure() {
    const y = window.scrollY;
    const q = quote.getBoundingClientRect();
    const gap = parseFloat(getComputedStyle(stageEl).rowGap) || 0;
    quote.style.setProperty('--shift', `${((q2.offsetHeight + gap) / 2).toFixed(1)}px`);
    m.max = document.documentElement.scrollHeight - window.innerHeight;
    m.qTop = q.top + y;
    m.qEnd = q.bottom + y;
    m.cTop = contact.getBoundingClientRect().top + y;
  }

  function setRevealed(on) {
    if (quote.classList.contains('revealed') === on) return;
    quote.classList.toggle('revealed', on);
    sceneT = on ? 1 : 0;
    clearTimeout(idleTimer);
  }

  function update() {
    ticking = false;
    const y = window.scrollY;
    bar.style.transform = `scaleX(${m.max > 0 ? clamp(y / m.max) : 0})`;
    if (y > m.qTop + 24) setRevealed(true);
    else if (y <= m.qTop + 2 && quote.dataset.auto !== '1') setRevealed(false);
    if (y > m.qTop + 24) quote.dataset.auto = '';
    const overContact = y + 32 >= m.cTop;
    header.classList.toggle('on-dark', overContact || (!reduced.matches && sceneT < 0.5 && y < m.qEnd - 32));
  }

  function requestUpdate() {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(update);
    }
  }

  function remeasure() {
    measure();
    requestUpdate();
  }

  measure();
  if (reduced.matches) setRevealed(true);
  update();
  /* Someone who lands and doesn't scroll still sees the second half of the line */
  idleTimer = setTimeout(() => {
    if (window.scrollY <= m.qTop + 2) { quote.dataset.auto = '1'; setRevealed(true); requestUpdate(); }
  }, IDLE_REVEAL_MS);
  window.addEventListener('scroll', requestUpdate, { passive: true });
  window.addEventListener('resize', remeasure);
  window.addEventListener('load', remeasure);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(remeasure);
  if ('ResizeObserver' in window) new ResizeObserver(remeasure).observe(document.body);
  reduced.addEventListener('change', () => { if (reduced.matches) setRevealed(true); remeasure(); });

  /* Rolling ending of the "I build" sentence */
  const track = document.getElementById('roller');
  const items = track.children.length;
  track.appendChild(track.children[0].cloneNode(true));
  let index = 0;
  let rollerVisible = true;
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([e]) => { rollerVisible = e.isIntersecting; }).observe(track);
  }
  setInterval(() => {
    if (reduced.matches || document.hidden || !rollerVisible) return;
    index += 1;
    track.style.transition = '';
    track.style.transform = `translateY(-${index * 1.4}em)`;
    if (index === items) {
      setTimeout(() => {
        index = 0;
        track.style.transition = 'none';
        track.style.transform = 'translateY(0)';
      }, 700);
    }
  }, 2200);

  /* Reveal on scroll, with a small stagger between siblings */
  const reveals = document.querySelectorAll('.reveal');
  document.querySelectorAll('.card').forEach((card, i) => card.style.setProperty('--i', i));
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      entries.filter((e) => e.isIntersecting).forEach((e, i) => {
        e.target.style.setProperty('--d', `${i * 80}ms`);
        e.target.classList.add('in');
        io.unobserve(e.target);
      });
    }, { threshold: 0.15, rootMargin: '0px 0px -8% 0px' });
    reveals.forEach((el) => io.observe(el));
  } else {
    reveals.forEach((el) => el.classList.add('in'));
  }

  /* Cards: tilt toward the pointer, then turn over into a full-screen detail page */
  const canHover = window.matchMedia('(hover: hover) and (pointer: fine)');
  const dialog = document.getElementById('detail');
  const panel = document.getElementById('panel');
  const content = document.getElementById('panel-content');
  const mark = document.getElementById('detail-mark');
  const backButton = document.getElementById('detail-back');
  const cover = document.getElementById('panel-cover');
  const cursor = document.getElementById('cursor');
  const pages = [...dialog.querySelectorAll('.detail-page')];
  const cardFor = (id) => document.querySelector(`.front[data-trade="${id}"]`).parentElement;
  const hashId = () => {
    const m = location.hash.match(/^#d-([a-z]+)$/);
    return m && pages.some((pg) => pg.id === `d-${m[1]}`) ? m[1] : null;
  };
  const EASE = 'cubic-bezier(0.6, 0, 0.2, 1)';
  let current = null;
  let busy = false;

  /* Resolves when the animation ends, or shortly after it should have: a throttled
     background tab must never leave the page stuck mid-flip. */
  const settled = (anim, ms) => Promise.race([
    anim.finished.catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, ms + 200)),
  ]);

  /* Headline numbers count up from zero each time their page is shown */
  function countUp(page, delay) {
    page.querySelectorAll('.stats b').forEach((b) => {
      const final = b.dataset.v || (b.dataset.v = b.textContent);
      if (reduced.matches) { b.textContent = final; return; }
      const target = parseFloat(final.replace(/,/g, ''));
      const decimals = (final.split('.')[1] || '').length;
      const format = (v) => (decimals ? v.toFixed(decimals) : Math.round(v).toLocaleString('en-US'));
      const start = performance.now() + delay;
      b.textContent = format(0);
      const step = (now) => {
        const k = clamp((now - start) / 1000);
        if (k >= 1 || page.hidden) { b.textContent = final; return; }
        b.textContent = format(target * (1 - (1 - k) ** 3));
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
      setTimeout(() => { b.textContent = final; }, delay + 1300);
    });
  }

  function showPage(id) {
    pages.forEach((pg) => { pg.hidden = pg.id !== `d-${id}`; });
    const suit = document.getElementById(`d-${id}`).dataset.suit;
    mark.replaceChildren('J', Object.assign(document.createElement('small'), { textContent: suit }));
    dialog.dataset.trade = id;
    countUp(document.getElementById(`d-${id}`), dialog.classList.contains('opening') ? 600 : 150);
    current = id;
    panel.scrollTop = 0;
  }

  /* The panel starts as the card (same place, same size, face down) and turns over as it grows.
     Only transform and opacity are animated, so the colours cannot drift out of step with the motion:
     the card-face cover is opaque until the panel is edge-on, then gone. */
  function flip(card, reverse) {
    const r = card.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const sx = r.width / vw;
    const sy = r.height / vh;
    const from = `translate(${r.left + r.width / 2 - vw / 2}px, ${r.top + r.height / 2 - vh / 2}px) scale(${sx}, ${sy}) rotateY(180deg)`;
    const radius = `${(12 / sx).toFixed(1)}px / ${(12 / sy).toFixed(1)}px`;
    const opts = { duration: 850, easing: EASE, direction: reverse ? 'reverse' : 'normal', fill: 'both' };
    const move = [{ transform: from, borderRadius: radius }, { transform: 'none', borderRadius: '0px' }];
    settled(cover.animate(move, opts), opts.duration);
    settled(cover.animate([{ opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0, offset: 0.5 }, { opacity: 0 }], opts), opts.duration);
    return settled(panel.animate(move, opts), opts.duration);
  }

  function clearAnimations() {
    [panel, cover, content].forEach((el) => el.getAnimations().forEach((a) => a.cancel()));
  }

  async function openDetail(id, animate) {
    if (busy || dialog.open) return;
    const card = cardFor(id);
    dialog.classList.toggle('opening', Boolean(animate) && !reduced.matches);
    showPage(id);
    document.documentElement.classList.add('locked');
    dialog.showModal();
    dialog.append(cursor);
    if (animate && !reduced.matches) {
      busy = true;
      card.classList.add('away');
      await flip(card, false);
      clearAnimations();
      busy = false;
    }
  }

  async function closeDetail() {
    if (busy || !dialog.open) return;
    const card = cardFor(current);
    document.querySelectorAll('.card.away').forEach((c) => c.classList.remove('away'));
    if (!reduced.matches) {
      busy = true;
      card.classList.add('away');
      card.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'instant' });
      await flip(card, true);
      card.classList.remove('away');
      busy = false;
    }
    if (lightbox && lightbox.open) lightbox.close();
    dialog.close();
    document.body.append(cursor);
    clearAnimations();
    document.documentElement.classList.remove('locked');
  }

  function requestClose() {
    if (busy) return;
    if (history.state && history.state.detail) history.back();
    else {
      history.replaceState(null, '', location.pathname + location.search);
      closeDetail();
    }
  }

  function sync(animate) {
    const id = hashId();
    if (id && !dialog.open) openDetail(id, animate);
    else if (id && dialog.open && id !== current) showPage(id);
    else if (!id && dialog.open) closeDetail();
  }

  document.querySelectorAll('.front').forEach((front) => {
    const card = front.parentElement;
    front.addEventListener('click', (e) => {
      e.preventDefault();
      if (busy) return;
      history.pushState({ detail: true }, '', front.getAttribute('href'));
      openDetail(front.dataset.trade, true);
    });
    let r = null;
    card.addEventListener('pointerenter', () => { r = card.getBoundingClientRect(); });
    card.addEventListener('pointermove', (e) => {
      if (!canHover.matches || reduced.matches) return;
      if (!r) r = card.getBoundingClientRect();
      card.classList.add('tilting');
      card.style.setProperty('--ry', `${(((e.clientX - r.left) / r.width - 0.5) * 12).toFixed(2)}deg`);
      card.style.setProperty('--rx', `${(((e.clientY - r.top) / r.height - 0.5) * -10).toFixed(2)}deg`);
      card.style.setProperty('--mx', `${(((e.clientX - r.left) / r.width) * 100).toFixed(1)}%`);
      card.style.setProperty('--my', `${(((e.clientY - r.top) / r.height) * 100).toFixed(1)}%`);
      card.style.setProperty('--sx', `${(((e.clientX - r.left) / r.width - 0.5) * -18).toFixed(1)}px`);
    });
    card.addEventListener('pointerleave', () => {
      r = null;
      card.classList.remove('tilting');
      card.style.setProperty('--ry', '0deg');
      card.style.setProperty('--rx', '0deg');
      card.style.setProperty('--sx', '0px');
    });
  });

  pages.forEach((page) => {
    const toc = page.querySelector('.dp-toc');
    if (!toc) return;
    const items = [...page.querySelectorAll('.dp-main > section')].map((sec) => {
      const h = sec.querySelector('h3');
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = h ? h.textContent.replace(/\s+/g, ' ').trim() : '';
      b.addEventListener('click', () => sec.scrollIntoView({ behavior: reduced.matches ? 'auto' : 'smooth', block: 'start' }));
      toc.appendChild(b);
      return [sec, b];
    });
    if (items.length < 2) { toc.remove(); return; }
    if ('IntersectionObserver' in window) {
      const visible = new Map();
      const io = new IntersectionObserver((entries) => {
        entries.forEach((e) => visible.set(e.target, e.isIntersecting));
        const first = items.find(([sec]) => visible.get(sec));
        items.forEach(([sec, b]) => b.classList.toggle('on', Boolean(first) && sec === first[0]));
      }, { root: panel, rootMargin: '-15% 0px -55% 0px' });
      items.forEach(([sec]) => io.observe(sec));
    }
  });

  /* Photo viewer: a print opens full size; Esc, the close button or a click outside puts it back */
  const lightbox = document.getElementById('lightbox');
  if (lightbox) {
    const lbImg = document.getElementById('lightbox-img');
    const lbCap = document.getElementById('lightbox-cap');
    let opener = null;
    document.querySelectorAll('.print button').forEach((b) => b.addEventListener('click', () => {
      const img = b.querySelector('img');
      opener = b;
      lbImg.src = b.dataset.full;
      lbImg.alt = img.alt;
      lbCap.textContent = b.closest('.print').querySelector('figcaption').textContent;
      lightbox.showModal();
      lightbox.append(cursor);
    }));
    const closeLb = () => { if (lightbox.open) lightbox.close(); };
    document.getElementById('lightbox-close').addEventListener('click', closeLb);
    lightbox.addEventListener('click', (e) => { if (e.target === lightbox) closeLb(); });
    lightbox.addEventListener('close', () => {
      (dialog.open ? dialog : document.body).append(cursor);
      if (opener) opener.focus({ preventScroll: true });
    });
    /* Esc closes only the photo, not the card page underneath */
    lightbox.addEventListener('cancel', (e) => { e.stopPropagation(); });
  }

  if ('IntersectionObserver' in window) {
    const looping = document.querySelectorAll('.sensor-lab, .pipeline-wrap');
    const pauser = new IntersectionObserver((entries) => {
      entries.forEach((e) => e.target.classList.toggle('offscreen', !e.isIntersecting));
    }, { root: panel });
    looping.forEach((el) => pauser.observe(el));
  }

  backButton.addEventListener('click', requestClose);
  dialog.addEventListener('cancel', (e) => {
    if (e.target !== dialog) return;
    e.preventDefault();
    requestClose();
  });
  dialog.querySelectorAll('.next').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.next;
      history.replaceState(history.state, '', `#d-${id}`);
      const fade = reduced.matches
        ? Promise.resolve()
        : settled(content.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: 'forwards' }), 180);
      fade.then(() => {
        dialog.classList.remove('opening');
        showPage(id);
        clearAnimations();
        backButton.focus({ preventScroll: true });
      });
    });
  });
  window.addEventListener('popstate', () => sync(true));
  sync(false);

  /* Custom cursor: a small suit pip. It leans into the direction of travel, takes the suit and colour
     of the card under it, turns upside down over links like a card's mirrored corner, and every click
     deals the next suit and leaves a pip behind. Mouse only; touch, pen and reduced-motion users keep
     the native cursor. */
  const root = document.documentElement;
  const stage = stageEl;
  const pip = cursor.firstElementChild;
  const SUITS = ['♠', '♥', '♦', '♣'];
  let suitIndex = 0;
  let lastX = 0;
  let tilt = 0;
  let tiltFrame = 0;

  function relax() {
    tilt *= 0.86;
    cursor.style.setProperty('--tilt', `${tilt.toFixed(1)}deg`);
    tiltFrame = Math.abs(tilt) > 0.3 ? requestAnimationFrame(relax) : 0;
  }

  function setCursorTarget(el) {
    const target = el && el.closest ? el.closest('a, button') : null;
    const card = target && target.classList.contains('front') ? target : null;
    cursor.classList.toggle('is-card', Boolean(card));
    cursor.classList.toggle('is-link', Boolean(target) && !card);
    if (card) {
      pip.textContent = card.querySelector('.pip').textContent;
      if (!card.dataset.suitColor) card.dataset.suitColor = getComputedStyle(card).getPropertyValue('--suit').trim();
      cursor.style.setProperty('--cc', card.dataset.suitColor);
    } else {
      const onLight = el && el.closest && el.closest('#detail, .skip');
      pip.textContent = SUITS[suitIndex];
      cursor.style.removeProperty('--cc');
      cursor.style.setProperty('--cur', onLight ? '#17140f' : '#f1ede2');
    }
  }

  function dropChip(x, y) {
    const chip = document.createElement('span');
    chip.className = 'cursor-chip';
    chip.textContent = pip.textContent;
    chip.style.cssText = cursor.style.cssText;
    cursor.parentElement.append(chip);
    const spin = (Math.random() - 0.5) * 120;
    const drift = (Math.random() - 0.5) * 40;
    const at = (dx, dy, rot, sc) => `translate3d(calc(${x + dx}px - 50%), calc(${y + dy}px - 50%), 0) rotate(${rot}deg) scale(${sc})`;
    const anim = chip.animate(
      [{ transform: at(0, 0, 0, 1), opacity: 0.9 }, { transform: at(drift, -46, spin, 0.6), opacity: 0 }],
      { duration: 700, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)', fill: 'forwards' },
    );
    settled(anim, 700).then(() => chip.remove());
  }

  window.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || !canHover.matches || reduced.matches) {
      root.classList.remove('has-cursor');
      return;
    }
    if (!root.classList.contains('has-cursor')) {
      root.classList.add('has-cursor');
      lastX = e.clientX;
    }
    tilt = Math.max(-28, Math.min(28, tilt + (e.clientX - lastX) * 0.9));
    lastX = e.clientX;
    cursor.style.setProperty('--x', `${e.clientX}px`);
    cursor.style.setProperty('--y', `${e.clientY}px`);
    cursor.style.setProperty('--co', 1);
    cursor.style.setProperty('--tilt', `${tilt.toFixed(1)}deg`);
    setCursorTarget(e.target);
    if (!tiltFrame) tiltFrame = requestAnimationFrame(relax);

    /* The stage is pinned to the viewport while the quote is on screen, so the pointer position is enough */
    if (!sceneT && window.scrollY < m.qEnd) {
      stage.style.setProperty('--cx', `${e.clientX}px`);
      stage.style.setProperty('--cy', `${e.clientY}px`);
    }
  }, { passive: true });
  window.addEventListener('pointerdown', (e) => {
    if (!root.classList.contains('has-cursor')) return;
    cursor.classList.add('is-down');
    dropChip(e.clientX, e.clientY);
    suitIndex = (suitIndex + 1) % SUITS.length;
    if (!cursor.classList.contains('is-card')) pip.textContent = SUITS[suitIndex];
  });
  window.addEventListener('pointerup', () => cursor.classList.remove('is-down'));
  root.addEventListener('pointerleave', () => cursor.style.setProperty('--co', 0));

  /* Sensor lab: every one of the 127 subsets, scored from the study's stored predictions */
  const labEl = document.querySelector('.sensor-lab');
  const dataEl = document.getElementById('sensor-data');
  if (labEl && dataEl) {
    const DATA = JSON.parse(dataEl.textContent).subsets;
    const chips = [...labEl.querySelectorAll('.chip')];
    const nodes = [...labEl.querySelectorAll('.rig-sensors > *')];
    const strip = document.getElementById('lab-strip');
    const out = {
      f1: document.getElementById('lab-f1'), k: document.getElementById('lab-k'),
      fa: document.getElementById('lab-fa'), md: document.getElementById('lab-md'),
      rank: document.getElementById('lab-rank'), empty: document.getElementById('lab-empty'),
    };
    const bits = (m) => { let n = 0; for (let v = m; v; v >>= 1) n += v & 1; return n; };
    const masks = Object.keys(DATA).map(Number);
    const byK = {};
    masks.forEach((m) => { (byK[bits(m)] = byK[bits(m)] || []).push(m); });
    Object.values(byK).forEach((list) => list.sort((a, b) => DATA[b][0] - DATA[a][0]));
    const best4 = byK[4][0];

    /* The strip: one row per sensor count, one dot per subset at its macro-F1.
       It is drawn at its real on-screen width, so labels and dots stay the same size on a phone
       instead of shrinking with the chart; it redraws when that width changes. */
    const NS = 'http://www.w3.org/2000/svg';
    const LO = 0.6;
    const ROW = 24;
    const geo = { x0: 70, x1: 586 };
    const x = (v) => geo.x0 + ((v - LO) / (1 - LO)) * (geo.x1 - geo.x0);
    const y = (k) => 12 + (7 - k) * ROW;
    const el = (tag, attrs, parent) => {
      const e = document.createElementNS(NS, tag);
      Object.entries(attrs).forEach(([a, v]) => e.setAttribute(a, v));
      parent.appendChild(e);
      return e;
    };
    let rows = {};
    let me = null;
    let drawnWidth = 0;

    function drawStrip() {
      const w = strip.clientWidth || 600;
      if (w === drawnWidth) return;
      drawnWidth = w;
      const narrow = w < 420;
      geo.x0 = narrow ? 30 : 70;
      geo.x1 = w - 10;
      strip.setAttribute('viewBox', `0 0 ${w} 196`);
      strip.replaceChildren();
      rows = {};
      for (let k = 7; k >= 1; k -= 1) {
        const g = el('g', {}, strip);
        rows[k] = g;
        el('text', { x: 0, y: y(k) + 4 }, g).textContent = narrow ? `k=${k}` : `${k} sensor${k > 1 ? 's' : ''}`;
        byK[k].forEach((m) => el('circle', { class: 'dot', cx: x(DATA[m][0]).toFixed(1), cy: y(k), r: narrow ? 3.5 : 4 }, g));
      }
      el('line', { class: 'axis', x1: geo.x0, x2: geo.x1, y1: 180, y2: 180 }, strip);
      (narrow ? [0.6, 0.8, 1] : [0.6, 0.7, 0.8, 0.9, 1]).forEach((v) => {
        el('text', { x: x(v), y: 194, 'text-anchor': v === 1 ? 'end' : 'middle' }, strip).textContent = v.toFixed(1);
      });
      me = el('circle', { class: 'me', cx: x(DATA[127][0]), cy: y(7), r: narrow ? 6 : 6.5 }, strip);
      if (typeof render === 'function' && typeof mask === 'number') render();
    }

    let mask = 127;
    let shownF1 = DATA[127][0];
    let f1Frame = 0;
    const pct = (v) => `${(v * 100).toFixed(1)}%`;

    function tweenF1(to) {
      cancelAnimationFrame(f1Frame);
      if (reduced.matches) { shownF1 = to; out.f1.textContent = to.toFixed(4); return; }
      const from = shownF1;
      const start = performance.now();
      const step = (now) => {
        const t = clamp((now - start) / 450);
        shownF1 = from + (to - from) * (1 - (1 - t) ** 3);
        out.f1.textContent = shownF1.toFixed(4);
        if (t < 1) f1Frame = requestAnimationFrame(step);
      };
      f1Frame = requestAnimationFrame(step);
    }

    function render() {
      const k = bits(mask);
      chips.forEach((c) => c.setAttribute('aria-pressed', String(Boolean(mask & (1 << c.dataset.s)))));
      nodes.forEach((n) => n.classList.toggle('on', Boolean(mask & (1 << n.dataset.s))));
      labEl.classList.toggle('is-empty', k === 0);
      out.empty.hidden = k !== 0;
      Object.entries(rows).forEach(([rk, g]) => g.classList.toggle('row-k', Number(rk) === k));
      if (k === 0) { me.setAttribute('opacity', 0); return; }
      const [f1, , fa, md] = DATA[mask];
      tweenF1(f1);
      out.k.textContent = `${k} sensor${k > 1 ? 's' : ''}`;
      out.fa.textContent = pct(fa);
      out.md.textContent = pct(md);
      const list = byK[k];
      out.rank.textContent = list.length === 1 ? 'the only 7-sensor set'
        : `#${list.indexOf(mask) + 1} of ${list.length} sets with ${k} sensor${k > 1 ? 's' : ''}`;
      me.setAttribute('opacity', 1);
      me.setAttribute('cx', x(f1).toFixed(1));
      me.setAttribute('cy', y(k));
    }

    drawStrip();
    if ('ResizeObserver' in window) new ResizeObserver(drawStrip).observe(strip);
    else window.addEventListener('resize', drawStrip);
    chips.forEach((c) => c.addEventListener('click', () => { mask ^= 1 << c.dataset.s; render(); }));
    nodes.forEach((n) => {
      n.style.cursor = 'pointer';
      n.addEventListener('click', () => { mask ^= 1 << n.dataset.s; render(); });
    });
    labEl.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => {
      mask = b.dataset.preset === 'best4' ? best4 : Number(b.dataset.preset);
      render();
    }));
    render();
  }

  /* Engine replay: the shipped model's predictions, cycle by cycle, with the alerts the service opened */
  const replayEl = document.querySelector('.replay');
  const engineEl = document.getElementById('engine-data');
  if (replayEl && engineEl) {
    const ED = JSON.parse(engineEl.textContent);
    const NS = 'http://www.w3.org/2000/svg';
    const chart = document.getElementById('replay-chart');
    const scrub = document.getElementById('replay-scrub');
    const playBtn = document.getElementById('replay-play');
    const picker = document.getElementById('engine-picker');
    const log = document.getElementById('replay-log');
    const statusEl = document.getElementById('replay-status');
    const ro = {
      pred: document.getElementById('replay-pred'), truth: document.getElementById('replay-true'),
      cycle: document.getElementById('replay-cycle'), life: document.getElementById('replay-life'),
    };
    const NAME = { W: 'WARNING', C: 'CRITICAL', H: 'HEALTHY' };
    const el = (tag, attrs, parent) => {
      const e = document.createElementNS(NS, tag);
      Object.entries(attrs).forEach(([a, v]) => e.setAttribute(a, v));
      parent.appendChild(e);
      return e;
    };
    let eng = ED.engines.find((e) => e.unit === 71) || ED.engines[0];
    let cyc = 1;
    let playing = false;
    let frame = 0;
    let last = 0;
    let carry = 0;
    let lastStatus = 'H';
    let g = null;

    ED.engines.forEach((e) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = String(e.unit).padStart(3, '0');
      b.setAttribute('aria-label', `Engine ${e.unit}, ${e.life} cycles`);
      b.addEventListener('click', () => { eng = e; setup(); if (!reduced.matches) play(true); });
      picker.appendChild(b);
    });

    const statusAt = (c) => {
      let st = 'H';
      eng.alerts.forEach(([sev, open]) => { if (c >= open && (sev === 'C' || st !== 'C')) st = sev; });
      return st;
    };

    function draw() {
      const w = chart.clientWidth || 600;
      const h = chart.clientHeight || 230;
      const L = 34;
      const R = w - 8;
      const T = 8;
      const B = h - 22;
      const x = (c) => L + ((c - 1) / Math.max(1, eng.life - 1)) * (R - L);
      const y = (v) => B - (v / ED.cap) * (B - T);
      chart.setAttribute('viewBox', `0 0 ${w} ${h}`);
      chart.replaceChildren();
      el('rect', { class: 'band-w', x: L, y: y(ED.warning), width: R - L, height: y(ED.critical) - y(ED.warning) }, chart);
      el('rect', { class: 'band-c', x: L, y: y(ED.critical), width: R - L, height: B - y(ED.critical) }, chart);
      [0, 30, 60, 125].forEach((v) => {
        el('line', { class: 'grid', x1: L, x2: R, y1: y(v), y2: y(v) }, chart);
        el('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }, chart).textContent = v;
      });
      const step = Math.ceil(eng.life / 5 / 50) * 50;
      for (let c = step; c < eng.life; c += step) {
        el('text', { x: x(c), y: h - 4, 'text-anchor': 'middle' }, chart).textContent = c;
      }
      const truth = [];
      for (let c = 1; c <= eng.life; c += 1) truth.push(`${x(c).toFixed(1)},${y(Math.min(ED.cap, eng.life - c)).toFixed(1)}`);
      el('polyline', { class: 'truth', points: truth.join(' ') }, chart);
      eng.alerts.forEach(([sev, open]) => el('line', { class: `mark mark-${sev}`, x1: x(open), x2: x(open), y1: T, y2: B, opacity: 0 }, chart));
      g = {
        x, y,
        pred: el('polyline', { class: 'pred', points: '' }, chart),
        head: el('circle', { class: 'head', r: 4.5 }, chart),
        marks: [...chart.querySelectorAll('.mark')],
      };
      render(true);
    }

    function render(full) {
      if (!g) return;
      const pts = [];
      for (let c = 1; c <= cyc; c += 1) pts.push(`${g.x(c).toFixed(1)},${g.y(eng.pred[c - 1]).toFixed(1)}`);
      g.pred.setAttribute('points', pts.join(' '));
      const p = eng.pred[cyc - 1];
      g.head.setAttribute('cx', g.x(cyc).toFixed(1));
      g.head.setAttribute('cy', g.y(p).toFixed(1));
      g.marks.forEach((m, i) => m.setAttribute('opacity', cyc >= eng.alerts[i][1] ? 1 : 0));
      ro.pred.textContent = p.toFixed(1);
      ro.truth.textContent = `true ${eng.life - cyc}`;
      ro.cycle.textContent = cyc;
      scrub.value = cyc;
      const st = statusAt(cyc);
      statusEl.dataset.status = st;
      statusEl.textContent = NAME[st];
      if (st !== lastStatus && !full && !reduced.matches) {
        statusEl.classList.remove('flash');
        void statusEl.offsetWidth;
        statusEl.classList.add('flash');
      }
      lastStatus = st;
      const items = eng.alerts.filter(([, open]) => cyc >= open);
      if (items.length !== log.children.length) {
        log.replaceChildren(...items.map(([sev, open]) => {
          const li = document.createElement('li');
          const t = document.createElement('time');
          t.textContent = `cycle ${open}`;
          li.append(t, `${NAME[sev]} opened, ${eng.life - open} cycles before failure`);
          return li;
        }));
      }
    }

    function setup() {
      pause();
      cyc = 1;
      lastStatus = 'H';
      log.replaceChildren();
      scrub.max = eng.life;
      ro.life.textContent = eng.life;
      picker.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.textContent === String(eng.unit).padStart(3, '0'))));
      draw();
    }

    function tick(now) {
      carry += ((now - last) / 1000) * 55;
      last = now;
      const n = Math.floor(carry);
      if (n > 0) {
        carry -= n;
        cyc = Math.min(eng.life, cyc + n);
        render(false);
      }
      if (cyc >= eng.life) { pause(); return; }
      frame = requestAnimationFrame(tick);
    }

    function play(fromStart) {
      if (fromStart || cyc >= eng.life) { cyc = 1; lastStatus = 'H'; log.replaceChildren(); render(true); }
      playing = true;
      playBtn.setAttribute('aria-pressed', 'true');
      playBtn.textContent = 'Pause';
      last = performance.now();
      carry = 0;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(tick);
    }

    function pause() {
      playing = false;
      cancelAnimationFrame(frame);
      playBtn.setAttribute('aria-pressed', 'false');
      playBtn.textContent = cyc >= eng.life ? 'Replay' : 'Play';
    }

    playBtn.addEventListener('click', () => (playing ? pause() : play(false)));
    document.getElementById('replay-restart').addEventListener('click', () => play(true));
    scrub.addEventListener('input', () => { pause(); cyc = Number(scrub.value); render(false); });
    if ('ResizeObserver' in window) new ResizeObserver(draw).observe(chart);

    /* Start playing the first time the Systems page is opened, and stop when it is left */
    new MutationObserver(() => {
      const page = document.getElementById('d-systems');
      const visible = dialog.open && !page.hidden;
      if (!visible) pause();
      else if (!replayEl.dataset.played && !reduced.matches) {
        replayEl.dataset.played = '1';
        setTimeout(() => { if (dialog.open && !page.hidden) play(true); }, 1100);
      }
    }).observe(dialog, { attributes: true, subtree: true, attributeFilter: ['open', 'hidden'] });
    setup();
    cyc = eng.life;
    render(true);
    pause();
  }

  /* Shuffle: the deck is gathered back to the first card, reordered, and dealt out again ("D" does the same) */
  const deckEl = document.getElementById('deck');
  const shuffleBtn = document.getElementById('shuffle');
  let dealing = false;
  function shuffleDeck() {
    if (dealing || dialog.open) return;
    dealing = true;
    const cards = [...deckEl.children];
    if (reduced.matches) {
      cards.sort(() => Math.random() - 0.5).forEach((c) => deckEl.appendChild(c));
      dealing = false;
      return;
    }
    cards.forEach((c) => { c.style.setProperty('--d', '0ms'); c.classList.remove('in'); });
    setTimeout(() => {
      for (let i = cards.length - 1; i > 0; i -= 1) {
        const k = Math.floor(Math.random() * (i + 1));
        [cards[i], cards[k]] = [cards[k], cards[i]];
      }
      cards.forEach((c, i) => { deckEl.appendChild(c); c.style.setProperty('--i', i); });
      void deckEl.offsetWidth;
      cards.forEach((c, i) => { c.style.setProperty('--d', `${i * 90}ms`); c.classList.add('in'); });
      setTimeout(() => { dealing = false; }, 1400);
    }, 520);
  }
  if (shuffleBtn) shuffleBtn.addEventListener('click', shuffleDeck);
  document.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() !== 'd' || e.ctrlKey || e.metaKey || e.altKey || dialog.open) return;
    if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')) return;
    const r = deckEl.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight) return;
    shuffleDeck();
  });

  /* Contact buttons lean toward the pointer */
  document.querySelectorAll('.links a').forEach((link) => {
    link.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || reduced.matches) return;
      const r = link.getBoundingClientRect();
      link.classList.add('pulling');
      link.style.setProperty('--tx', `${((e.clientX - r.left - r.width / 2) * 0.25).toFixed(1)}px`);
      link.style.setProperty('--ty', `${((e.clientY - r.top - r.height / 2) * 0.35).toFixed(1)}px`);
    });
    link.addEventListener('pointerleave', () => {
      link.classList.remove('pulling');
      link.style.setProperty('--tx', '0px');
      link.style.setProperty('--ty', '0px');
    });
  });
})();
