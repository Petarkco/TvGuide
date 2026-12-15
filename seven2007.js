(() => {
  'use strict';

  const TZ = 'Australia/Sydney';
  const OWN_GUIDE_URL = 'guide-seven.json';
  const EPG_URL = 'https://webepg.xyz/api/py/epg/channels/xmlepg_FTASYD/18891auepg-com-au?timezone=Australia%2FSydney';
  const STREAM_URL = 'https://i.mjh.nz/.r/seven-syd.m3u8';
  const NEWS_RSS = 'https://7news.com.au/rss';
  // The weather box works through these in alphabetical order. The 2007 footage (Melbourne's
  // feed) shows Adelaide, Bairnsdale, Brisbane, Canberra, Darwin, Frankston and Geelong in turn:
  // the capitals with Victorian towns among them. After Geelong the footage stops, so the rest
  // are the other capitals.
  const PLACES = [
    ['Adelaide', -34.93, 138.60], ['Bairnsdale', -37.83, 147.63], ['Brisbane', -27.47, 153.03], ['Canberra', -35.28, 149.13],
    ['Darwin', -12.46, 130.84], ['Frankston', -38.14, 145.12], ['Geelong', -38.15, 144.36],
    ['Hobart', -42.88, 147.33], ['Melbourne', -37.81, 144.96], ['Perth', -31.95, 115.86],
    ['Sydney', -33.87, 151.21]
  ];
  // The world clocks strip, screen by screen as in the 2007 footage: the whole loop, alphabetical,
  // two at a time, with Los Angeles on its own. (November 2007 shows Baghdad to Tokyo; June 2007
  // shows Tehran, Toronto, Adelaide and on round to Baghdad.)
  const CLOCKS = [
    [['Adelaide', 'Australia/Adelaide'], ['Auckland', 'Pacific/Auckland']],
    [['Baghdad', 'Asia/Baghdad'], ['Beijing', 'Asia/Shanghai']],
    [['Brisbane', 'Australia/Brisbane'], ['Chicago', 'America/Chicago']],
    [['Kabul', 'Asia/Kabul'], ['London', 'Europe/London']],
    [['Los Angeles', 'America/Los_Angeles']],
    [['Melbourne', 'Australia/Melbourne'], ['Moscow', 'Europe/Moscow']],
    [['Mumbai', 'Asia/Kolkata'], ['New Delhi', 'Asia/Kolkata']],
    [['New York', 'America/New_York'], ['Paris', 'Europe/Paris']],
    [['Perth', 'Australia/Perth'], ['Rome', 'Europe/Rome']],
    [['Singapore', 'Asia/Singapore'], ['Sydney', 'Australia/Sydney']],
    [['Tehran', 'Asia/Tehran'], ['Tokyo', 'Asia/Tokyo']],
    [['Toronto', 'America/Toronto'], ['Wellington', 'Pacific/Auckland']]
  ];
  const NOT_PROMOTED = /^(news|newsmagazine|current affairs|public affairs|shopping|infomercial|religious|talk)$/i;

  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const wait = ms => new Promise(r => setTimeout(r, ms));

  /* ---------- Sydney wall-clock helpers ----------
     The guide gives Sydney local times as "YYYY-MM-DD HH:MM:SS". Everything is kept as strings
     in that form, so comparisons work for viewers in any timezone. */
  function zoneParts(tz, d = new Date()) {
    const p = {};
    new Intl.DateTimeFormat('en-AU', {
      timeZone: tz, hourCycle: 'h23', weekday: 'long', month: 'long',
      year: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit'
    }).formatToParts(d).forEach(x => { p[x.type] = x.value; });
    const mm = String(new Intl.DateTimeFormat('en-AU', { timeZone: tz, month: '2-digit' }).format(d));
    p.date = `${p.year}-${mm}-${String(p.day).padStart(2, '0')}`;
    p.stamp = `${p.date} ${p.hour}:${p.minute}:${p.second}`;
    return p;
  }
  const sydneyParts = d => zoneParts(TZ, d);
  // "2026-12-13 14:05:00" -> "2.05"; with ampm -> "2.05pm"
  const fmtTime = stamp => `${+stamp.slice(11, 13) % 12 || 12}.${stamp.slice(14, 16)}`;
  const ampm = stamp => (+stamp.slice(11, 13) < 12 ? 'am' : 'pm');
  function addDays(date, n) {
    const d = new Date(date + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  const weekdayOf = date => new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', weekday: 'long' }).format(new Date(date + 'T12:00:00Z'));

  // Squeeze a line sideways (down to 60%) so it fits its box, like a caption generator would.
  function squeeze(inner, avail) {
    inner.style.transform = '';
    const need = inner.scrollWidth;
    if (avail > 0 && need > avail) inner.style.transform = `scaleX(${Math.max(0.6, avail / need)})`;
  }

  /* ---------- programme guide ---------- */
  let programs = [];   // merged, sorted: {start, end, title, rating, genre, episode, synopsis, movie, starring}

  // Seven's own schedule, copied from tvguidetonight.com.au by the "Update headlines" GitHub
  // Action. It is used while it covers the time now; otherwise the page reads the XMLTV feed.
  async function ownGuide() {
    try {
      const res = await fetch(OWN_GUIDE_URL, { cache: 'no-store' });
      if (!res.ok) return null;
      const list = ((await res.json()).items || [])
        .filter(p => p && p.title && p.start && p.end)
        .map(p => ({
          start: p.start, end: p.end, title: String(p.title).trim(), rating: String(p.rating || ''),
          genre: String(p.genre || ''), episode: String(p.episode || ''), synopsis: String(p.synopsis || ''),
          movie: !!p.movie, starring: Array.isArray(p.starring) ? p.starring.map(String) : [], cc: !!p.cc
        }));
      const now = sydneyParts().stamp;
      return list.some(p => p.start <= now && now < p.end) ? list : null;
    } catch (e) { return null; }
  }

  async function feedGuide() {
    const res = await fetch(EPG_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error('EPG HTTP ' + res.status);
    const data = await res.json();
    return Object.values(data.programs || {}).flat()
      .filter(p => p && p.title && p.title !== 'No Data Available' && p.start_time && p.end_time)
      .map(p => ({
        start: p.start_time, end: p.end_time, title: p.title.trim(), rating: '',
        genre: (p.categories || [])[0] || '', episode: '', synopsis: p.description || '', movie: false, starring: []
      }));
  }

  async function loadEpg() {
    const all = ((await ownGuide()) || (await feedGuide()))
      .sort((a, b) => a.start < b.start ? -1 : a.start > b.start ? 1 : 0);
    // Back-to-back listings of the same show (split sessions, double episodes) become one entry.
    const merged = [];
    for (const p of all) {
      const last = merged[merged.length - 1];
      if (last && last.title === p.title && p.start <= last.end) {
        if (p.end > last.end) last.end = p.end;
      } else if (!last || p.start !== last.start) {
        merged.push({ ...p });
      }
    }
    programs = merged;
  }

  const onAir = stamp => {
    const i = programs.findIndex(p => p.start <= stamp && stamp < p.end);
    return { now: i >= 0 ? programs[i] : null, next: i >= 0 ? programs[i + 1] : programs.find(p => p.start > stamp) };
  };

  // The Classification Board's symbols (classification/*.svg, made from its EPS files by
  // tools/eps_to_svg.py), drawn in the text colour; width to height of each symbol.
  const SYMBOLS = { 'G': 1.182, 'PG': 1.362, 'M': 1, 'MA15+': 2.011, 'R18+': 1.652, 'X18+': 1.965 };
  function badge(p) {
    if (!p || !p.rating) return null;
    const key = p.rating.replace(/\s+/g, '').toUpperCase();
    if (!SYMBOLS[key]) return el('span', 'badge', p.rating);   // no symbol for it: a plain box
    const s = el('span', 'cls');
    s.setAttribute('role', 'img');
    s.setAttribute('aria-label', p.rating);
    s.style.setProperty('--sym', `url("classification/${encodeURIComponent(key)}.svg")`);
    s.style.aspectRatio = String(SYMBOLS[key]);
    return s;
  }

  /* ---------- date, time, Now On / Coming Up ---------- */
  let onAirKey = '';
  function renderClock() {
    const now = sydneyParts();
    $('day').textContent = now.weekday.toUpperCase();
    $('date').textContent = `${now.month} ${+now.day}`.toUpperCase();
    $('clock').textContent = `${fmtTime(now.stamp)} ${ampm(now.stamp)}`;
    const { now: cur, next } = onAir(now.stamp);
    const key = JSON.stringify([cur, next]);
    if (key === onAirKey) return;
    onAirKey = key;
    for (const [tm, ttl, p] of [['now-tm', 'now-ttl', cur], ['next-tm', 'next-ttl', next]]) {
      $(tm).textContent = p ? fmtTime(p.start) : '';
      const box = $(ttl);
      box.textContent = p ? p.title : '';
      if (p) box.append(...marks(p));
    }
  }

  /* ---------- left column: TONIGHT, a closer look at two of its programmes, then the PROGRAM GUIDE ---------- */
  // Seven's guide can mark captioned programmes ("CC"), and when any are marked that is used.
  // Until then the law sets it: a network's main channel captions everything from 6am to
  // midnight, and news and current affairs at any hour. Infomercials are left out.
  function captioned(p) {
    if (programs.some(q => q.cc)) return !!p.cc;
    if (/shopping|infomercial/i.test(p.genre) || /home shopping|to be advised/i.test(p.title)) return false;
    const h = +p.start.slice(11, 13);
    return h >= 6 || /news|current affairs/i.test(p.genre);
  }
  function marks(p) {
    const out = [];
    const b = badge(p);
    if (b) out.push(b);
    if (p && captioned(p)) {
      const cc = el('span', 'cls cc');
      cc.setAttribute('role', 'img');
      cc.setAttribute('aria-label', 'captioned');
      out.push(cc);
    }
    return out;
  }

  function listRows(p) {
    const rows = [];
    if (p.movie) {
      const a = el('div', 'lrow');
      a.append(el('span', 'tm', fmtTime(p.start)), el('span', 'ttl', 'Movie'));
      const b = el('div', 'lrow sub');
      const t = el('span', 'ttl', p.title);
      t.append(...marks(p));
      b.append(el('span', 'tm'), t);
      rows.push(a, b);
    } else {
      const a = el('div', 'lrow');
      const t = el('span', 'ttl', p.title);
      t.append(...marks(p));
      a.append(el('span', 'tm', fmtTime(p.start)), t);
      rows.push(a);
    }
    rows.forEach(r => { r.dataset.start = p.start; });
    return rows;
  }

  // Tonight's programmes from six o'clock; once tonight is over, tomorrow night's.
  function tonightList() {
    const now = sydneyParts();
    for (const [date, label] of [[now.date, 'TONIGHT'], [addDays(now.date, 1), 'TOMORROW']]) {
      const list = programs.filter(p => p.start >= `${date} 18:00:00` && p.start < `${addDays(date, 1)} 00:00:00` && p.end > now.stamp);
      if (list.length) return { label, list };
    }
    return { label: 'TONIGHT', list: [] };
  }

  function buildTonight(list) {
    const box = $('tonight');
    box.textContent = '';
    for (const p of list) listRows(p).forEach(r => box.appendChild(r));
    // drop programmes from the end until the list fits above the world clocks
    while (box.scrollHeight > box.clientHeight + 1 && box.lastElementChild) {
      const last = box.lastElementChild.dataset.start;
      box.querySelectorAll(`[data-start="${last}"]`).forEach(r => r.remove());
    }
    return list.filter(p => box.querySelector(`[data-start="${p.start}"]`));
  }

  function highlight(p) {
    for (const r of $('tonight').children) r.classList.toggle('hi', !!p && r.dataset.start === p.start);
  }

  function showDetail(p) {
    const pane = $('detail');
    pane.querySelector('.d-tm').textContent = fmtTime(p.start) + ampm(p.start);
    const ttl = pane.querySelector('.d-ttl');
    ttl.textContent = '';
    const syn = pane.querySelector('.d-syn');
    syn.textContent = '';
    if (p.movie) {
      // as on the original: the word MOVIE, with the film named in the write-up below
      ttl.appendChild(el('span', 'movie', 'MOVIE'));
      syn.appendChild(el('b', null, p.title));
      if (p.starring.length) syn.appendChild(document.createTextNode(` (${p.starring.join(', ')})`));
      syn.appendChild(document.createTextNode('. '));
    } else {
      const big = el('span', 'big', p.title);
      ttl.appendChild(big);
      // a title too long for one line puts its first word or two on a smaller line above
      if (big.scrollWidth > ttl.clientWidth) {
        const words = p.title.split(/\s+/);
        let cut = 1;
        while (cut < words.length - 1 && words.slice(0, cut + 1).join(' ').length <= p.title.length * 0.4) cut++;
        if (words.length > 1) {
          ttl.textContent = '';
          const small = el('span', 'small', words.slice(0, cut).join(' '));
          big.textContent = words.slice(cut).join(' ');
          ttl.append(small, big);
          squeeze(small, ttl.clientWidth - parseFloat(getComputedStyle(small).marginLeft));
        }
      }
      squeeze(big, ttl.clientWidth);
    }
    const words = document.createTextNode(p.synopsis || p.episode || p.genre || '');
    syn.appendChild(words);
    fitSynopsis(syn, words);
  }

  // On air the write-up was always shown whole. Here it gets up to five lines; if it needs more,
  // the type comes down a little, and only then is it cut, at a sentence end where one fits.
  function fitSynopsis(syn, words) {
    syn.style.fontSize = '';
    const over = () => syn.scrollHeight > syn.clientHeight + 1;
    const base = parseFloat(getComputedStyle(syn).fontSize);
    for (let size = base; over() && size > base * 0.86; size -= base * 0.035) syn.style.fontSize = size + 'px';
    if (!over()) return;
    const text = words.data;
    const ends = [...text.matchAll(/[.!?](?=\s|$)/g)].map(m => m.index + 1).reverse();
    for (const end of ends) {
      words.data = text.slice(0, end);
      if (!over()) return;
    }
    let cut = text.split(/\s+/);
    while (cut.length > 3) {
      cut.pop();
      words.data = cut.join(' ').replace(/[,;:\-–]$/, '') + '…';
      if (!over()) return;
    }
  }

  function partOf(stamp) {
    const h = +stamp.slice(11, 13);
    return h < 5 ? 'LATE NIGHT' : h < 12 ? 'MORNING' : h < 18 ? 'AFTERNOON' : 'EVENING';
  }

  // The rest of today by daypart; late in the evening, tomorrow's guide follows on.
  function buildGuide() {
    const now = sydneyParts();
    const { now: cur } = onAir(now.stamp);
    const from = cur ? cur.start : now.stamp;
    // a broadcast day runs to 5am, so the small hours still count as the night before
    const dayOf = stamp => (+stamp.slice(11, 13) < 5 ? addDays(stamp.slice(0, 10), -1) : stamp.slice(0, 10));
    const thisDay = dayOf(now.stamp);
    let until = `${addDays(thisDay, 1)} 05:00:00`;
    if (programs.filter(p => p.start >= from && p.start < until).length < 4) until = `${addDays(thisDay, 2)} 05:00:00`;
    const track = $('pg-track');
    track.textContent = '';
    let head = '';
    for (const p of programs.filter(p => p.start >= from && p.start < until)) {
      const ownDay = dayOf(p.start);
      const name = (ownDay === thisDay ? '' : weekdayOf(ownDay).toUpperCase() + ' ') + partOf(p.start);
      if (name !== head) { track.appendChild(el('div', 'part', name)); head = name; }
      listRows(p).forEach(r => track.appendChild(r));
    }
  }

  // The heading is redrawn the way the 2007 footage shows it: a red arrow pointing right sweeps
  // along it, each new letter arriving behind it as a large hollow outline that shrinks into
  // place, while old letters ahead of the arrow stay until it passes. Over TONIGHT the arrow then
  // stops past the word, turns to point down at the list, holds and fades; past PROGRAM GUIDE it
  // simply fades. Speeds and pauses are measured from the footage.
  let heading = '';
  function setHeading(text, again) {
    if (text === heading && !again) return;
    heading = text;
    const h = $('left-h'), arrow = h.querySelector('i'), stage = $('stage').clientWidth;
    const old = h.querySelector('.hd');
    h.querySelectorAll('.ghost').forEach(g => g.remove());
    const span = el('span', 'hd');
    span.setAttribute('aria-label', text);
    for (const ch of text) span.appendChild(el('span', 'ch', ch === ' ' ? '\u00a0' : ch));
    h.insertBefore(span, arrow);
    // no wider than PROGRAM GUIDE was in the 2007 footage, about a quarter of the picture
    squeeze(span, stage * 0.245);
    const fx = span.getBoundingClientRect().width / (span.offsetWidth || 1);   // the squeeze
    const box = h.getBoundingClientRect(), width = span.getBoundingClientRect().width;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { if (old) old.remove(); return; }

    const speed = stage * 0.33 / 1000;                 // px per ms: TONIGHT in about 0.55 s
    const sweep = width / speed;
    const aw = arrow.offsetWidth || stage * 0.0145;

    // old letters give way as the arrow passes
    if (old) {
      old.getAnimations().forEach(a => a.cancel());
      old.animate([{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(0 0 0 100%)' }], { duration: sweep, easing: 'linear', fill: 'forwards' })
        .finished.then(() => old.remove(), () => {});
    }
    // new letters arrive behind it
    for (const ch of span.children) {
      const r = ch.getBoundingClientRect();
      const at = (r.left + r.width / 2 - box.left) / speed;
      ch.animate([{ opacity: 0 }, { opacity: 1 }], { delay: at + 150, duration: 120, fill: 'backwards' });
      if (ch.textContent.trim() === '') continue;
      const g = el('span', 'ghost', ch.textContent);
      g.style.left = (r.left - box.left) + 'px';
      g.style.top = (r.top - box.top) + 'px';
      g.style.width = (r.width / fx) + 'px';
      h.appendChild(g);
      g.animate([
        { opacity: 0, transform: `scale(${1.7 * fx}, 1.7)` },
        { opacity: 1, transform: `scale(${1.5 * fx}, 1.5)`, offset: 0.2 },
        { opacity: 0, transform: `scale(${fx}, 1)` }
      ], { delay: Math.max(0, at - 40), duration: 360, easing: 'ease-out', fill: 'both' })
        .finished.then(() => g.remove(), () => {});
    }
    // the arrow
    arrow.getAnimations().forEach(a => a.cancel());
    const restX = width + stage * 0.045;
    const at = (x, deg = 0) => `translateX(${x}px) rotate(${deg}deg)`;
    const turnsDown = text !== 'PROGRAM GUIDE';
    const run = sweep + 250;
    const frames = turnsDown ? [
      { opacity: 1, transform: at(-aw), offset: 0 },
      { opacity: 1, transform: at(width), offset: sweep / (run + 1450) },
      { opacity: 1, transform: at(restX), offset: run / (run + 1450) },
      { opacity: 1, transform: at(restX), offset: (run + 150) / (run + 1450) },
      { opacity: 1, transform: at(restX, 90), offset: (run + 350) / (run + 1450) },
      { opacity: 1, transform: at(restX, 90), offset: (run + 1050) / (run + 1450) },
      { opacity: 0, transform: at(restX, 90), offset: 1 }
    ] : [
      { opacity: 1, transform: at(-aw), offset: 0 },
      { opacity: 1, transform: at(width), offset: sweep / (run + 200) },
      { opacity: 0, transform: at(restX), offset: 1 }
    ];
    arrow.animate(frames, { duration: turnsDown ? run + 1450 : run + 200, easing: 'linear', fill: 'both' });
    // add ?sweep=600 to the address to hold the first sweep at 600 ms, for checking it
    const hold = +new URLSearchParams(location.search).get('sweep');
    if (hold && !old) h.getAnimations({ subtree: true }).forEach(a => { a.pause(); a.currentTime = hold; });
  }
  function showPane(id) {
    for (const p of document.querySelectorAll('.pane')) p.classList.toggle('on', p.id === id);
  }

  // Roll speed measured from the 2007 footage: about 3.2% of picture height per second.
  async function rollGuide() {
    const track = $('pg-track'), view = $('pg'), stage = $('stage').getBoundingClientRect();
    track.getAnimations().forEach(a => a.cancel());
    const from = view.clientHeight, to = -track.scrollHeight;
    const ms = (from - to) / (stage.height * 0.032) * 1000;
    if (!isFinite(ms) || ms <= 0) return wait(8000);
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const anim = track.animate([{ transform: `translateY(${from}px)` }, { transform: `translateY(${to}px)` }],
      { duration: reduce ? ms * 3 : ms, easing: 'linear', fill: 'forwards' });
    await anim.finished.catch(() => {});
  }

  async function leftCycle() {
    for (;;) {
      if (!programs.length) { await wait(2000); continue; }
      const { label, list } = tonightList();
      if (list.length) {
        setHeading(label);
        const shown = buildTonight(list);
        highlight(null);
        showPane('tonight');
        await wait(4000);
        const featured = shown.filter(p => !NOT_PROMOTED.test(p.genre) && (p.synopsis || p.movie)).slice(0, 2);
        for (const p of featured) {
          highlight(p);
          await wait(3000);
          showDetail(p);
          showPane('detail');
          await wait(9000);
          highlight(null);
          showPane('tonight');
          setHeading(label, true);   // as on air, the arrow sweeps TONIGHT again
          await wait(1500);
        }
        await wait(6000);
      }
      setHeading('PROGRAM GUIDE');
      $('pg-track').getAnimations().forEach(a => a.cancel());
      $('pg-track').style.transform = 'translateY(100vh)';   // start below the box: it rolls in from the bottom
      buildGuide();
      showPane('pg');
      await rollGuide();
    }
  }

  /* ---------- SEVEN NEWS headlines ---------- */
  let headlines = [], headIdx = -1;
  // 7news.com.au does not let other sites read its feed; headlines.json is refreshed by the
  // "Update headlines" GitHub Action, and a relay is the fallback when it is missing or old.
  const NEWS_SOURCES = [
    async () => {
      const j = await (await fetch('headlines.json', { cache: 'no-store' })).json();
      if (Date.now() - Date.parse(j.updated) > 6 * 3600 * 1000) throw new Error('stale');
      return j.items;
    },
    async () => {
      const j = await (await fetch('https://api.rss2json.com/v1/api.json?rss_url=' + encodeURIComponent(NEWS_RSS))).json();
      if (j.status !== 'ok') throw new Error('rss2json');
      return tickerHeadlines(j.items.map(i => ({ title: i.title, link: i.link, pubDate: i.pubDate })));
    }
  ];
  async function loadHeadlines() {
    for (const source of NEWS_SOURCES) {
      try {
        const items = (await source()).filter(i => i && i.title).slice(0, 12);
        if (items.length) { headlines = items; if (headIdx < 0) nextHeadline(); return; }
      } catch (e) { /* try the next source */ }
    }
  }
  function nextHeadline() {
    if (!headlines.length) return;
    headIdx = (headIdx + 1) % headlines.length;
    const box = $('news-text'), h = headlines[headIdx];
    box.classList.add('out');
    setTimeout(() => {
      box.textContent = /[.!?]$/.test(h.title) ? h.title : h.title + '.';
      box.classList.remove('out');
    }, 400);
  }

  /* ---------- world clocks ---------- */
  let clockIdx = 0;
  function zoneTime(tz) {
    const p = zoneParts(tz);
    return `${+p.hour % 12 || 12}.${p.minute}${+p.hour < 12 ? 'am' : 'pm'}`;
  }
  function showClocks() {
    const box = $('cities');
    box.textContent = '';
    for (const [name, tz] of CLOCKS[clockIdx % CLOCKS.length]) {
      const s = el('span', null, name);
      s.appendChild(el('b', null, zoneTime(tz)));
      box.appendChild(s);
    }
  }
  function nextClocks() {
    const box = $('cities');
    box.classList.add('out');
    setTimeout(() => { clockIdx = (clockIdx + 1) % CLOCKS.length; showClocks(); box.classList.remove('out'); }, 300);
  }

  /* ---------- weather: each place's today, tomorrow and three days ---------- */
  const CLOUD = '<path d="M10 21a6 6 0 0 1-.6-12A8.5 8.5 0 0 1 25.6 11 5.2 5.2 0 0 1 25 21z" fill="#fbfbfb" stroke="#8a96a3" stroke-width="1.2" stroke-linejoin="round"/>';
  const DARK = '<path d="M10 21a6 6 0 0 1-.6-12A8.5 8.5 0 0 1 25.6 11 5.2 5.2 0 0 1 25 21z" fill="#5d6670" stroke="#3a4048" stroke-width="1.2" stroke-linejoin="round"/>';
  const SUN = (cx, cy, r) => {
    let rays = '';
    for (let a = 0; a < 360; a += 45) {
      const x = Math.cos(a * Math.PI / 180), y = Math.sin(a * Math.PI / 180);
      rays += `<line x1="${cx + x * (r + 2)}" y1="${cy + y * (r + 2)}" x2="${cx + x * (r + 5.5)}" y2="${cy + y * (r + 5.5)}"/>`;
    }
    return `<g stroke="#f7a10e" stroke-width="2.2" stroke-linecap="round">${rays}</g><circle cx="${cx}" cy="${cy}" r="${r}" fill="#ffd01e" stroke="#f08a00" stroke-width="1.2"/>`;
  };
  const DROPS = color => `<g stroke="${color}" stroke-width="2.2" stroke-linecap="round"><line x1="11" y1="24" x2="9.5" y2="29"/><line x1="17" y1="24" x2="15.5" y2="29"/><line x1="23" y1="24" x2="21.5" y2="29"/></g>`;
  const BOLT = '<path d="M17 19l-4 6h4l-2 6 6-8h-4l2-4z" fill="#fff" stroke="#9fb8d8" stroke-width=".8" stroke-linejoin="round"/>';
  const ICONS = {
    sun: SUN(16, 16, 7),
    partly: SUN(21, 10, 5.5) + '<g transform="translate(-2 4)">' + CLOUD + '</g>',
    cloud: CLOUD,
    fog: CLOUD + '<g stroke="#e8e8e8" stroke-width="2" stroke-linecap="round"><line x1="7" y1="25" x2="27" y2="25"/><line x1="10" y1="29" x2="24" y2="29"/></g>',
    rain: CLOUD + DROPS('#7fc0ff'),
    showers: SUN(21, 9, 5) + '<g transform="translate(-2 3)">' + CLOUD + '</g>' + DROPS('#7fc0ff'),
    snow: CLOUD + '<g fill="#fff"><circle cx="11" cy="26" r="1.6"/><circle cx="17" cy="28" r="1.6"/><circle cx="23" cy="26" r="1.6"/></g>',
    storm: SUN(21, 9, 5) + '<g transform="translate(-2 3)">' + DARK + '</g>' + BOLT
  };
  const wxKind = c => c <= 1 ? 'sun' : c === 2 ? 'partly' : c === 3 ? 'cloud' : c <= 48 ? 'fog'
    : c <= 57 ? 'rain' : c <= 67 ? 'rain' : c <= 77 ? 'snow' : c <= 82 ? 'showers' : c <= 86 ? 'snow' : 'storm';
  const WX_WORDS = c => c === 0 ? 'Sunny' : c === 1 ? 'Mostly sunny' : c === 2 ? 'Partly cloudy' : c === 3 ? 'Cloudy'
    : c <= 48 ? 'Fog' : c <= 57 ? 'Drizzle' : c <= 65 ? 'Rain' : c <= 67 ? 'Freezing rain' : c <= 77 ? 'Snow'
    : c <= 82 ? 'Showers' : c <= 86 ? 'Snow showers' : 'Showers/thunderstorm';
  const UV_WORDS = u => u < 3 ? 'Low' : u < 6 ? 'Moderate' : u < 8 ? 'High' : u < 11 ? 'Very High' : 'Extreme';
  const icon = code => {
    const s = el('span', 'ico');
    s.innerHTML = `<svg viewBox="0 0 32 32" aria-hidden="true">${ICONS[wxKind(code)]}</svg>`;   // fixed drawings only
    return s;
  };
  const clockOf = iso => { const h = +iso.slice(11, 13); return `${h % 12 || 12}.${iso.slice(14, 16)} ${h < 12 ? 'am' : 'pm'}`; };

  let forecasts = [], wxStep = -1;
  async function loadWeather() {
    try {
      const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + PLACES.map(c => c[1]).join(',') +
        '&longitude=' + PLACES.map(c => c[2]).join(',') +
        '&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max&forecast_days=3&timezone=auto';
      const j = await (await fetch(url)).json();
      forecasts = [].concat(j).map((w, i) => ({
        place: PLACES[i][0],
        days: w.daily.time.map((date, k) => ({
          name: weekdayOf(date), code: w.daily.weather_code[k],
          max: Math.round(w.daily.temperature_2m_max[k]), min: Math.round(w.daily.temperature_2m_min[k]),
          sunrise: w.daily.sunrise[k], sunset: w.daily.sunset[k], uv: w.daily.uv_index_max[k] || 0
        }))
      }));
      if (wxStep < 0) nextWeather();
    } catch (e) { /* the box stays empty */ }
  }

  function tile(d, solo) {
    const t = el('div', solo ? 'tile solo' : 'tile');
    const mm = el('div', 'mm');
    mm.append(el('div', null, `max.${d.max}`), el('div', null, `min. ${d.min}`));
    t.append(el('div', 'dname', d.name), icon(d.code), mm);
    return t;
  }

  function nextWeather() {
    if (!forecasts.length) return;
    wxStep = (wxStep + 1) % (forecasts.length * 3);
    const f = forecasts[Math.floor(wxStep / 3)], view = wxStep % 3;
    const box = $('wx');
    box.classList.add('out');
    setTimeout(() => {
      const h = $('wx-h'), body = $('wx-body');
      h.textContent = f.place.toUpperCase() + ' - ';
      h.appendChild(el('em', null, ['Today', 'Tomorrow', '3 Day Forecast'][view]));
      body.textContent = '';
      if (view === 2) {
        f.days.slice(0, 3).forEach(d => body.appendChild(tile(d)));
      } else {
        const d = f.days[view];
        body.appendChild(tile(d, true));
        const note = el('div', 'wx-note');
        if (view === 0) {
          note.textContent = `${WX_WORDS(d.code)}. UV ${UV_WORDS(d.uv)}.`;
        } else {
          const table = el('table');
          for (const [k, v] of [['Sunrise', d.sunrise], ['Sunset', d.sunset]]) {
            const tr = el('tr');
            tr.append(el('td', null, k), el('td', null, clockOf(v)));
            table.appendChild(tr);
          }
          note.appendChild(table);
        }
        body.appendChild(note);
      }
      box.classList.remove('out');
    }, 300);
  }

  /* ---------- promo tile: coming highlights ---------- */
  // Prime-time programmes over the next few days. A film gets the green 7HD card; a series
  // shows a picture from TVmaze with its day and time, or the green card if none is found.
  const SWOOSH = '<svg class="swoosh" viewBox="0 0 370 190" preserveAspectRatio="none" aria-hidden="true">' +
    '<defs><filter id="sb"><feGaussianBlur stdDeviation="2.2"/></filter></defs>' +
    '<g fill="none" stroke-linecap="round" filter="url(#sb)">' +
    '<path d="M-10 150C80 120 160 170 250 110S360 20 380 30" stroke="#d6ff4a" stroke-opacity=".55" stroke-width="7"/>' +
    '<path d="M-10 175C90 150 190 195 280 140S350 90 385 100" stroke="#b6f03a" stroke-opacity=".35" stroke-width="10"/>' +
    '<path d="M240 -10C230 60 300 110 380 120" stroke="#e8ff7a" stroke-opacity=".4" stroke-width="5"/>' +
    '<path d="M-10 60C60 70 120 40 170 10" stroke="#9fe03a" stroke-opacity=".25" stroke-width="12"/>' +
    '</g></svg>';

  async function tvmazePicture(title) {
    const key = 'seven2007-pic:' + title.toLowerCase();
    try { const hit = sessionStorage.getItem(key); if (hit !== null) return hit; } catch (e) { /* no storage */ }
    let url = '';
    try {
      const found = await (await fetch('https://api.tvmaze.com/search/shows?q=' + encodeURIComponent(title))).json();
      const plain = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
      const same = found.map(f => f.show).filter(s => s && plain(s.name) === plain(title));
      const au = s => (((s.network || s.webChannel || {}).country) || {}).code === 'AU';
      const show = same.find(au) || same[0];
      if (show) {
        const imgs = await (await fetch(`https://api.tvmaze.com/shows/${show.id}/images`)).json();
        const bg = imgs.find(i => i.type === 'background') || imgs.find(i => i.type === 'banner');
        const u = bg && bg.resolutions && (bg.resolutions.original || bg.resolutions.medium);
        if (u && /^https:\/\/static\.tvmaze\.com\//.test(u.url)) url = u.url;
      }
    } catch (e) { return ''; }   // try again on a later visit
    try { sessionStorage.setItem(key, url); } catch (e) { /* no storage */ }
    return url;
  }

  function hdCard(p) {
    const c = el('div', 'card hd');
    c.innerHTML = SWOOSH;   // fixed decoration only
    // Seven's glossy 7HD logo of the time, as on the card in the 2007 footage
    const mark = el('img', 'mark');
    mark.src = '7HD_Glossy.webp';
    mark.alt = '7HD';
    const row = el('div', 'row');
    const t = el('div', 't');
    t.append(el('b', null, fmtTime(p.start)), el('small', null, ampm(p.start).toUpperCase()));
    const what = el('div', 'what');
    const name = el('b', null, p.title);
    const sub = el('span');
    if (p.movie && p.starring.length) {
      sub.appendChild(el('em', null, 'STARRING'));
      sub.appendChild(document.createTextNode(p.starring.join(' & ')));
    } else {
      sub.textContent = p.episode || p.genre || '';
    }
    what.append(name, sub);
    row.append(t, what);
    c.append(el('div', 'day', dayWord(p.start)), mark, row);
    return c;
  }
  function picCard(p, url) {
    const c = el('div', 'card pic');
    c.style.backgroundImage = `url("${url}")`;
    // the pictures often carry the show's own title, so the name is a small line under the time
    const when = el('div', 'when', `${dayWord(p.start)} ${fmtTime(p.start)}`);
    when.appendChild(el('small', null, p.title));
    c.appendChild(when);
    return c;
  }
  function dayWord(stamp) {
    const today = sydneyParts().date, date = stamp.slice(0, 10);
    return date === today ? (+stamp.slice(11, 13) >= 17 ? 'TONIGHT' : 'TODAY') : weekdayOf(date).toUpperCase();
  }

  const FORCE_HD = new URLSearchParams(location.search).get('promo') === 'hd';
  let promoKey = '', promoIdx = -1;
  async function buildPromos() {
    const now = sydneyParts();
    const until = `${addDays(now.date, 4)} 00:00:00`, seen = new Set();
    const picks = programs.filter(p => {
      const h = +p.start.slice(11, 13);
      if (p.start <= now.stamp || p.start >= until || h < 19 || h > 21 || NOT_PROMOTED.test(p.genre)) return false;
      if (seen.has(p.title)) return false;
      seen.add(p.title);
      return true;
    }).slice(0, 8);
    const key = JSON.stringify(picks.map(p => [p.title, p.start]));
    if (key === promoKey) return;
    promoKey = key;
    const cards = [];
    for (const p of picks) {
      // add ?promo=hd to the address to see every promo as the green HD card, for checking it
      const url = p.movie || FORCE_HD ? '' : await tvmazePicture(p.title);
      cards.push(url ? picCard(p, url) : hdCard(p));
    }
    const box = $('promo');
    box.textContent = '';
    cards.forEach(c => box.appendChild(c));
    promoIdx = -1;
    nextPromo();
  }
  function nextPromo() {
    const cards = $('promo').children;
    if (!cards.length) return;
    promoIdx = (promoIdx + 1) % cards.length;
    for (let i = 0; i < cards.length; i++) cards[i].classList.toggle('on', i === promoIdx);
    const name = cards[promoIdx].querySelector('.what b');
    if (name) squeeze(name, name.parentElement.clientWidth);
  }

  /* ---------- live picture ---------- */
  function startVideo() {
    const video = $('video'), tv = $('tv'), hint = tv.querySelector('.hint');
    const fail = () => { tv.classList.add('msg'); hint.textContent = 'LIVE PICTURE UNAVAILABLE'; };
    const label = () => {
      if (tv.classList.contains('msg')) return;
      hint.textContent = video.muted ? 'CLICK FOR SOUND' : 'CLICK TO MUTE';
      tv.classList.toggle('quiet', video.muted && wantSound);   // keep the hint up while sound is held back
    };
    // Play with the stream's sound. Browsers refuse sound before the visitor has touched the page,
    // so if that happens start silently and switch the sound on at their first click or key press.
    let wantSound = true;
    const start = () => {
      video.muted = !wantSound;
      const p = video.play();
      if (p) p.then(label).catch(() => {
        video.muted = true;
        video.play().catch(() => {});
        label();
      });
    };
    const firstTouch = e => {
      document.removeEventListener('pointerdown', firstTouch);
      document.removeEventListener('keydown', firstTouch);
      if (tv.contains(e.target)) return;          // the picture's own click handler deals with it
      if (wantSound && video.muted) { video.muted = false; video.play().catch(() => {}); label(); }
    };
    document.addEventListener('pointerdown', firstTouch);
    document.addEventListener('keydown', firstTouch);
    if (window.Hls && Hls.isSupported()) {
      const hls = new Hls({ liveSyncDurationCount: 3 });
      let retries = 0;
      hls.on(Hls.Events.ERROR, (_, d) => {
        if (!d.fatal) return;
        if (d.type === Hls.ErrorTypes.MEDIA_ERROR) return hls.recoverMediaError();
        if (retries++ < 5) return setTimeout(() => hls.loadSource(STREAM_URL), 4000);
        fail();
      });
      hls.on(Hls.Events.MANIFEST_PARSED, () => { tv.classList.remove('msg'); start(); });
      hls.loadSource(STREAM_URL);
      hls.attachMedia(video);
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = STREAM_URL;                 // Safari / iOS play HLS natively
      video.addEventListener('error', fail);
      start();
    } else {
      fail();
    }
    tv.addEventListener('click', () => {
      video.muted = !video.muted;
      wantSound = !video.muted;
      label();
      video.play().catch(() => {});
    });
  }

  /* ---------- go ---------- */
  renderClock();
  showClocks();
  // shooting stars through the news box (streaks.js), the box and panel measured as 434 x 85 in the footage
  if (window.startStreaks) startStreaks($('stars'), { w: 434, h: 85, globe: [230, 120, 240], rgb: '255,140,100', alpha: .6, width: [1.6, 2.6], every: [600, 1500], tail: .25 });
  startVideo();

  const refreshEpg = () => loadEpg().then(() => { renderClock(); return buildPromos(); })
    .catch(e => console.warn('Guide data unavailable:', e));
  const ready = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
  ready.then(refreshEpg).then(leftCycle);
  loadHeadlines();
  loadWeather();

  setInterval(renderClock, 5000);
  setInterval(nextHeadline, 8000);
  setInterval(nextClocks, 6000);
  setInterval(nextWeather, 5000);
  setInterval(nextPromo, 10000);
  setInterval(refreshEpg, 30 * 60 * 1000);
  setInterval(loadHeadlines, 10 * 60 * 1000);
  setInterval(loadWeather, 30 * 60 * 1000);
})();
