(() => {
  'use strict';

  const TZ = 'Australia/Sydney';
  const OWN_GUIDE_URL = 'guide-seven.json';
  const EPG_URL = 'https://webepg.xyz/api/py/epg/channels/xmlepg_FTASYD/18891auepg-com-au?timezone=Australia%2FSydney';
  const STREAM_URL = 'https://i.mjh.nz/.r/seven-syd.m3u8';
  const NEWS_RSS = 'https://7news.com.au/rss';
  // The weather bar names one capital at a time, alphabetically: first TODAY for each, then
  // FORECAST TOMORROW for each, as in the August 2003 footage.
  const PLACES = [
    ['Adelaide', -34.93, 138.60], ['Brisbane', -27.47, 153.03], ['Canberra', -35.28, 149.13],
    ['Hobart', -42.88, 147.33], ['Melbourne', -37.81, 144.96], ['Perth', -31.95, 115.86],
    ['Sydney', -33.87, 151.21]
  ];
  // The world clocks strip, screen by screen as in the 2003 footage: four screens, each held
  // about nine seconds.
  const CLOCKS = [
    [['Adelaide', 'Australia/Adelaide'], ['Beijing', 'Asia/Shanghai'], ['Brisbane', 'Australia/Brisbane']],
    [['London', 'Europe/London'], ['Los Angeles', 'America/Los_Angeles']],
    [['Melbourne', 'Australia/Melbourne'], ['New York', 'America/New_York']],
    [['Perth', 'Australia/Perth'], ['Sydney', 'Australia/Sydney'], ['Wellington', 'Pacific/Auckland']]
  ];
  // Seven's people for the black-and-white portrait, left. TVmaze show ids are pinned, since a title
  // search finds other countries' versions; `hosts` names the current line-up where TVmaze's cast
  // list still carries people who have moved on.
  const PEOPLE = [
    { title: 'The Morning Show', tvmaze: 17332, hosts: ['Larry Emdur'] },
    { title: 'Better Homes and Gardens', tvmaze: 17338, hosts: ['Johanna Griggs'] },
    { title: 'Australian Idol', tvmaze: 7236 },
    { title: 'The Chase Australia', tvmaze: 17336, hosts: ['Larry Emdur', 'Brydon Coverdale', 'Matt Parkinson', 'Issa Schultz'] },
    { title: 'The 1% Club', tvmaze: 68221 },
    { title: 'The Front Bar', tvmaze: 17352, hosts: ['Mick Molloy', 'Sam Pang'] }
  ];
  const TONIGHT_MAX = 6;

  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const plain = s => String(s).toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
  const getJson = url => fetch(url).then(r => r.ok ? r.json() : Promise.reject(new Error(r.status)));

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
  // "2026-12-13 14:05:00" -> "2.05"
  const fmtTime = stamp => `${+stamp.slice(11, 13) % 12 || 12}.${stamp.slice(14, 16)}`;
  const ampm = stamp => (+stamp.slice(11, 13) < 12 ? 'am' : 'pm');
  function addDays(date, n) {
    const d = new Date(date + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }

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
          movie: !!p.movie, starring: Array.isArray(p.starring) ? p.starring.map(String) : []
        }));
      const now = sydneyParts().stamp;
      return list.some(p => p.start <= now && now < p.end) ? list : null;
    } catch (e) { return null; }
  }

  async function feedGuide() {
    const data = await getJson(EPG_URL);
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

  // The Classification Board's symbols (classification/*.svg), drawn in the text colour.
  const SYMBOLS = { 'G': 1.182, 'PG': 1.362, 'M': 1, 'MA15+': 2.011, 'R18+': 1.652, 'X18+': 1.965 };
  function badge(p) {
    if (!p || !p.rating) return null;
    const key = p.rating.replace(/\s+/g, '').toUpperCase();
    if (!SYMBOLS[key]) return el('span', 'badge', p.rating);
    const s = el('span', 'cls');
    s.setAttribute('role', 'img');
    s.setAttribute('aria-label', p.rating);
    s.style.setProperty('--sym', `url("classification/${encodeURIComponent(key)}.svg")`);
    s.style.aspectRatio = String(SYMBOLS[key]);
    return s;
  }
  const titled = (cls, p) => {
    const t = el('span', cls, p.title);
    const b = badge(p);
    if (b) t.appendChild(b);
    return t;
  };

  // A film takes two rows, as on air: MOVIE at its time, then the film's name under it.
  function listRows(p) {
    const rows = [];
    const a = el('div', 'lrow');
    if (p.movie) {
      a.append(el('span', 'tm', fmtTime(p.start)), el('span', 'ttl', 'Movie'));
      const b = el('div', 'lrow');
      b.append(el('span', 'tm'), titled('ttl', p));
      rows.push(a, b);
    } else {
      a.append(el('span', 'tm', fmtTime(p.start)), titled('ttl', p));
      rows.push(a);
    }
    rows.forEach(r => { r.dataset.start = p.start; });
    return rows;
  }

  /* ---------- date, time, NOW ON! / COMING UP... ---------- */
  let onAirKey = '';
  function renderClock() {
    const now = sydneyParts();
    $('day').textContent = now.weekday.toUpperCase();
    $('month').textContent = now.month.toUpperCase();
    $('date').textContent = String(+now.day);
    $('clock').textContent = `${fmtTime(now.stamp)} ${ampm(now.stamp)}`;
    const { now: cur, next } = onAir(now.stamp);
    const key = JSON.stringify([cur, next]);
    if (key === onAirKey) return;
    onAirKey = key;
    for (const [tm, ttl, p] of [['now-tm', 'now-ttl', cur], ['next-tm', 'next-ttl', next]]) {
      $(tm).textContent = p ? fmtTime(p.start) : '';
      const box = $(ttl);
      box.textContent = p ? p.title : '';
      const b = badge(p);
      if (b) box.appendChild(b);
    }
  }

  /* ---------- the day's guide, rolling up ---------- */
  const partOf = stamp => {
    const h = +stamp.slice(11, 13);
    return h < 5 ? 'LATE NIGHT' : h < 12 ? 'MORNING' : h < 18 ? 'AFTERNOON' : 'EVENING';
  };
  // As on air the whole broadcast day is listed, morning to late night, whatever the hour.
  function buildGuide() {
    const now = sydneyParts();
    const day = +now.hour < 5 ? addDays(now.date, -1) : now.date;
    const from = `${day} 05:00:00`, until = `${addDays(day, 1)} 05:00:00`;
    const track = $('pg-track');
    track.textContent = '';
    let head = '';
    for (const p of programs.filter(p => p.start >= from && p.start < until)) {
      const name = partOf(p.start);
      if (name !== head) { track.appendChild(el('div', 'part', name)); head = name; }
      listRows(p).forEach(r => track.appendChild(r));
    }
  }

  // Roll speed measured from the 2003 footage: about 4.2% of picture height per second.
  async function rollGuide() {
    const track = $('pg-track'), view = $('pg'), stage = $('stage').getBoundingClientRect();
    track.getAnimations().forEach(a => a.cancel());
    const from = view.clientHeight, to = -track.scrollHeight;
    const ms = (from - to) / (stage.height * 0.042) * 1000;
    if (!isFinite(ms) || ms <= 0) return wait(8000);
    const anim = track.animate([{ transform: `translateY(${from}px)` }, { transform: `translateY(${to}px)` }],
      { duration: reduce() ? ms * 3 : ms, easing: 'linear', fill: 'forwards' });
    await anim.finished.catch(() => {});
  }

  /* ---------- TONIGHT ---------- */
  // Tonight's programmes from six o'clock; once tonight is over, tomorrow night's.
  function tonightList() {
    const now = sydneyParts();
    for (const [date, label] of [[now.date, 'TONIGHT'], [addDays(now.date, 1), 'TOMORROW']]) {
      const list = programs.filter(p => p.start >= `${date} 18:00:00` && p.start < `${addDays(date, 1)} 00:00:00` && p.end > now.stamp);
      if (list.length) return { label, list };
    }
    return { label: 'TONIGHT', list: [] };
  }

  // The heading's letters each turn a full circle about their upright axis, one after another from
  // the left, so for a moment some show their backs (a mirrored N) or stand edge-on. As in the 2003
  // footage: a letter starts every 0.12 s and turns in 0.5 s, the word taking about 1.2 s. On its
  // first appearance the word also fades in and the rule under it wipes in from the right.
  const SPIN_STAGGER = 120, SPIN_TURN = 500;
  function spinHeading(text) {
    const h = $('tn-h'), first = h.getAttribute('aria-label') !== text || !h.children.length;
    if (first) {
      h.setAttribute('aria-label', text);
      h.textContent = '';
      for (const ch of text) h.appendChild(el('span', null, ch));
      // the sheen runs across the whole word: each letter shows its own stretch of it
      h.style.setProperty('--ww', h.scrollWidth + 'px');
      for (const s of h.children) s.style.setProperty('--x', -s.offsetLeft + 'px');
    }
    if (reduce()) return;
    if (first) {
      h.animate([{ opacity: 0, filter: 'blur(.15cqw)' }, { opacity: 1, filter: 'blur(0)' }], { duration: 250, easing: 'ease-out' });
      $('tn-rule').animate([{ clipPath: 'inset(0 0 0 100%)' }, { clipPath: 'inset(0 0 0 0)' }],
        { delay: 900, duration: 300, easing: 'linear', fill: 'backwards' });
    }
    [...h.children].forEach((s, i) => s.animate(
      [{ transform: 'rotateY(0)' }, { transform: 'rotateY(360deg)' }],
      { delay: 80 + i * SPIN_STAGGER, duration: SPIN_TURN, easing: 'ease-in-out' }));
  }

  function buildTonight(list) {
    const track = $('tonight-track');
    track.textContent = '';
    track.style.transform = '';
    for (const p of list) listRows(p).forEach(r => track.appendChild(r));
  }
  // Light up one programme, moving the list up if it would sit below the box.
  function highlight(p) {
    const track = $('tonight-track'), box = $('tonight');
    let first = null, last = null;
    for (const r of track.children) {
      const on = !!p && r.dataset.start === p.start;
      r.classList.toggle('hi', on);
      if (on) { first = first || r; last = r; }
    }
    if (!first) return;
    const pad = parseFloat(getComputedStyle(box).paddingTop) || 0;
    const room = box.clientHeight - pad;
    const shift = Math.max(0, last.offsetTop + last.offsetHeight - room);
    track.style.transform = `translateY(${-Math.min(shift, first.offsetTop)}px)`;
  }

  function showDetail(p) {
    const pane = $('detail');
    const ttl = pane.querySelector('.d-ttl'), syn = pane.querySelector('.d-syn');
    ttl.textContent = p.movie ? 'Movie' : p.title;
    squeeze(ttl, pane.clientWidth * 0.9);
    syn.textContent = '';
    if (p.movie) {
      syn.appendChild(el('b', null, p.title));
      if (p.starring.length) syn.appendChild(document.createTextNode(` (${p.starring.join(', ')})`));
      syn.appendChild(document.createTextNode('. '));
    }
    const words = document.createTextNode(p.synopsis || p.episode || p.genre || '');
    syn.appendChild(words);
    fitSynopsis(syn, words);
  }

  // Up to four lines, as on air; a longer write-up is cut at a sentence end where one fits.
  function fitSynopsis(syn, words) {
    const over = () => syn.scrollHeight > syn.clientHeight + 1;
    if (!over()) return;
    const text = words.data;
    const ends = [...text.matchAll(/[.!?](?=\s|$)/g)].map(m => m.index + 1).reverse();
    for (const end of ends) {
      words.data = text.slice(0, end);
      if (!over()) return;
    }
    const cut = text.split(/\s+/);
    while (cut.length > 3) {
      cut.pop();
      words.data = cut.join(' ').replace(/[,;:\-–]$/, '') + '…';
      if (!over()) return;
    }
  }

  // The list and a write-up push each other sideways in about 0.3 s: going to a write-up, the list
  // leaves to the left and the write-up comes in from the right; coming back, the other way round.
  async function pushTo(id) {
    const to = $(id), from = document.querySelector('.sub.on');
    if (from === to) return;
    to.classList.add('on');
    if (reduce()) { if (from) from.classList.remove('on'); return; }
    const w = $('tn-body').clientWidth, dir = id === 'detail' ? 1 : -1;
    const opts = { duration: 300, easing: 'ease-in-out' };
    if (from) from.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${-dir * w}px)` }], opts);
    await to.animate([{ transform: `translateX(${dir * w}px)` }, { transform: 'translateX(0)' }], opts).finished.catch(() => {});
    if (from) from.classList.remove('on');
  }

  function showPane(id) {
    for (const p of document.querySelectorAll('.pane')) p.classList.toggle('on', p.id === id);
  }

  // Timings from the 2003 footage, which repeats every 10.8 s: the list with one programme lit up
  // holds 4.5 s, then its write-up 5.7 s; the heading starts turning, and 0.35 s later the list
  // comes back with the next programme lit up.
  async function tonightCycle() {
    const { label, list } = tonightList();
    if (!list.length) return;
    const shown = list.slice(0, TONIGHT_MAX);
    buildTonight(shown);
    for (const s of document.querySelectorAll('.sub')) s.classList.remove('on');
    highlight(shown[0]);
    showPane('tn');
    spinHeading(label);
    await wait(250);
    await pushTo('tonight');                 // the first time, the list slides in from the left
    for (let i = 0; i < shown.length; i++) {
      const p = shown[i];
      faceFor(p);
      await wait(4500);
      if (p.synopsis || p.movie) {
        showDetail(p);
        await pushTo('detail');
        await wait(5700);
      }
      if (i === shown.length - 1) break;
      spinHeading(label);
      await wait(350);
      highlight(shown[i + 1]);
      await pushTo('tonight');
    }
    spinHeading(label);
    await wait(350);
    highlight(null);
    await pushTo('tonight');
    await wait(3000);
  }

  let startTonight = new URLSearchParams(location.search).get('start') === 'tonight';
  async function mainCycle() {
    for (;;) {
      if (!programs.length) { await wait(2000); continue; }
      generalFace();
      // add ?start=tonight to the address to begin at TONIGHT, for checking it
      if (startTonight) { startTonight = false; await tonightCycle(); continue; }
      $('pg-track').getAnimations().forEach(a => a.cancel());
      $('pg-track').style.transform = 'translateY(100vh)';   // start below the box: it rolls in from the bottom
      buildGuide();
      showPane('pg');
      await rollGuide();
      await tonightCycle();
    }
  }

  /* ---------- the portrait ---------- */
  // Through the day's guide the picture is one of Seven's people; through TONIGHT it follows the
  // programme lit up, when its presenters can be found, as on air.
  function currentHosts(cast, names) {
    const seen = new Set();
    let hosts = cast.filter(c => c.person && !seen.has(c.person.id) && seen.add(c.person.id));
    if (names) return hosts.filter(c => names.some(n => plain(n) === plain(c.person.name)));
    hosts = hosts.filter(c => !c.person.deathday && !c.voice &&
      !/narrat|voice/i.test((c.character && c.character.name) || ''));
    const inRole = hosts.filter(c => c.character && c.character.image);
    return inRole.length ? inRole : hosts;
  }
  async function castPictures(id, names) {
    const key = 'seven2003-cast:' + id;
    try { const hit = sessionStorage.getItem(key); if (hit) return JSON.parse(hit); } catch (e) { /* no storage */ }
    const pics = [];
    const cast = await getJson(`https://api.tvmaze.com/shows/${id}/cast`);
    for (const c of currentHosts(cast, names)) {
      const img = (c.character && c.character.image) || c.person.image;
      const url = img && (img.original || img.medium);
      if (url && /^https:\/\/static\.tvmaze\.com\//.test(url) && !pics.includes(url)) pics.push(url);
    }
    try { sessionStorage.setItem(key, JSON.stringify(pics)); } catch (e) { /* no storage */ }
    return pics;
  }

  let people = [], personIdx = -1, peopleAsked = false;
  async function loadPeople() {
    if (peopleAsked) return;
    peopleAsked = true;
    const lists = [];
    for (const s of PEOPLE) {
      try { lists.push(await castPictures(s.tvmaze, s.hosts)); } catch (e) { break; }   // the look-up is down
    }
    // one from each show in turn, so the same programme's people are not seen back to back
    for (let i = 0; lists.some(l => l.length > i); i++) {
      for (const l of lists) if (l[i] && !people.includes(l[i])) people.push(l[i]);
    }
  }

  // A programme's own presenters: a pinned show first, else an Australian show of the same name.
  async function programmeFace(p) {
    if (p.movie || /news/i.test(p.genre)) return '';
    const key = 'seven2003-show:' + plain(p.title);
    try { const hit = sessionStorage.getItem(key); if (hit !== null) return hit; } catch (e) { /* no storage */ }
    let url = '';
    try {
      const pinned = PEOPLE.find(s => plain(s.title) === plain(p.title));
      let id = pinned && pinned.tvmaze, names = pinned && pinned.hosts;
      if (!id) {
        const found = await getJson('https://api.tvmaze.com/search/shows?q=' + encodeURIComponent(p.title));
        const au = s => (((s.network || s.webChannel || {}).country) || {}).code === 'AU';
        const show = found.map(f => f.show).find(s => s && au(s) && plain(s.name) === plain(p.title));
        id = show && show.id;
      }
      if (id) url = (await castPictures(id, names))[0] || '';
    } catch (e) { return ''; }
    try { sessionStorage.setItem(key, url); } catch (e) { /* no storage */ }
    return url;
  }

  function showFace(url) {
    const box = $('face');
    const cur = box.querySelector('img.on');
    if (!url || (cur && cur.dataset.src === url)) return;
    const img = new Image();
    img.alt = '';
    img.dataset.src = url;
    img.onload = () => {
      box.appendChild(img);
      void img.offsetWidth;
      img.classList.add('on');
      for (const old of box.querySelectorAll('img')) {
        if (old === img) continue;
        old.classList.remove('on');
        setTimeout(() => old.remove(), 1300);
      }
    };
    img.src = url;
  }
  async function generalFace() {
    await loadPeople();
    if (!people.length) return;
    personIdx = (personIdx + 1) % people.length;
    showFace(people[personIdx]);
  }
  async function faceFor(p) {
    const url = await programmeFace(p);
    if (url) showFace(url);
  }

  /* ---------- seven news crawl ---------- */
  let headlines = [], tickerKey = '';
  // 7news.com.au does not let other sites read its feed; headlines.json is refreshed by the
  // "Update headlines" GitHub Action, and a relay is the fallback when it is missing or old.
  const NEWS_SOURCES = [
    async () => {
      const j = await (await fetch('headlines.json', { cache: 'no-store' })).json();
      if (Date.now() - Date.parse(j.updated) > 6 * 3600 * 1000) throw new Error('stale');
      return j.items;
    },
    async () => {
      const j = await getJson('https://api.rss2json.com/v1/api.json?rss_url=' + encodeURIComponent(NEWS_RSS));
      if (j.status !== 'ok') throw new Error('rss2json');
      return tickerHeadlines(j.items.map(i => ({ title: i.title, link: i.link, pubDate: i.pubDate })));
    }
  ];
  async function loadHeadlines() {
    for (const source of NEWS_SOURCES) {
      try {
        const items = (await source()).filter(i => i && i.title).slice(0, 12);
        if (items.length) { headlines = items; renderTicker(); return; }
      } catch (e) { /* try the next source */ }
    }
    if (!headlines.length) renderTicker();
  }
  function renderTicker() {
    const key = JSON.stringify(headlines.map(h => h.title));
    if (key === tickerKey) return;
    tickerKey = key;
    const track = $('ticker-track');
    track.textContent = '';
    const lines = headlines.length ? headlines.map(h => /[.!?]$/.test(h.title) ? h.title : h.title + '.')
      : ['Headlines are unavailable right now.'];
    for (let copy = 0; copy < 2; copy++) for (const t of lines) track.appendChild(el('span', null, t));
    paceTicker();
  }
  // Crawl speed measured from the 2003 footage: about 14.3% of picture width per second.
  function paceTicker() {
    const t = $('ticker-track'), w = $('stage').clientWidth;
    if (t.scrollWidth && w) t.style.animationDuration = Math.max(5, (t.scrollWidth / 2) / (w * 0.143)) + 's';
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
    setTimeout(() => { clockIdx = (clockIdx + 1) % CLOCKS.length; showClocks(); box.classList.remove('out'); }, 250);
  }

  /* ---------- weather ---------- */
  const CLOUD = '<path d="M10 21a6 6 0 0 1-.6-12A8.5 8.5 0 0 1 25.6 11 5.2 5.2 0 0 1 25 21z" fill="#fbfbfb" stroke="#8a96a3" stroke-width="1.2" stroke-linejoin="round"/>';
  const DARK = '<path d="M10 21a6 6 0 0 1-.6-12A8.5 8.5 0 0 1 25.6 11 5.2 5.2 0 0 1 25 21z" fill="#5d6670" stroke="#3a4048" stroke-width="1.2" stroke-linejoin="round"/>';
  const SUN = (cx, cy, r) => {
    let rays = '';
    for (let a = 0; a < 360; a += 30) {
      const x = Math.cos(a * Math.PI / 180), y = Math.sin(a * Math.PI / 180);
      rays += `<line x1="${cx + x * (r + 1.5)}" y1="${cy + y * (r + 1.5)}" x2="${cx + x * (r + 5)}" y2="${cy + y * (r + 5)}"/>`;
    }
    return `<g stroke="#ffc400" stroke-width="2" stroke-linecap="round">${rays}</g><circle cx="${cx}" cy="${cy}" r="${r}" fill="#ffd21e" stroke="#f0a000" stroke-width="1"/>`;
  };
  const DROPS = '<g stroke="#9fd0ff" stroke-width="2.2" stroke-linecap="round"><line x1="11" y1="24" x2="9.5" y2="29"/><line x1="17" y1="24" x2="15.5" y2="29"/><line x1="23" y1="24" x2="21.5" y2="29"/></g>';
  const BOLT = '<path d="M17 19l-4 6h4l-2 6 6-8h-4l2-4z" fill="#fff" stroke="#9fb8d8" stroke-width=".8" stroke-linejoin="round"/>';
  const ICONS = {
    sun: SUN(16, 16, 7.5),
    partly: SUN(21, 10, 5.5) + '<g transform="translate(-2 4)">' + CLOUD + '</g>',
    cloud: CLOUD,
    fog: CLOUD + '<g stroke="#e8e8e8" stroke-width="2" stroke-linecap="round"><line x1="7" y1="25" x2="27" y2="25"/><line x1="10" y1="29" x2="24" y2="29"/></g>',
    rain: CLOUD + DROPS,
    showers: SUN(21, 9, 5) + '<g transform="translate(-2 3)">' + CLOUD + '</g>' + DROPS,
    snow: CLOUD + '<g fill="#fff"><circle cx="11" cy="26" r="1.6"/><circle cx="17" cy="28" r="1.6"/><circle cx="23" cy="26" r="1.6"/></g>',
    storm: SUN(21, 9, 5) + '<g transform="translate(-2 3)">' + DARK + '</g>' + BOLT
  };
  const wxKind = c => c <= 1 ? 'sun' : c === 2 ? 'partly' : c === 3 ? 'cloud' : c <= 48 ? 'fog'
    : c <= 67 ? 'rain' : c <= 77 ? 'snow' : c <= 82 ? 'showers' : c <= 86 ? 'snow' : 'storm';
  const WX_WORDS = c => c === 0 ? 'Sunny' : c === 1 ? 'Mostly Sunny' : c === 2 ? 'Partly Cloudy' : c === 3 ? 'Cloudy'
    : c <= 48 ? 'Fog' : c <= 57 ? 'Drizzle' : c === 61 ? 'Light Rain' : c <= 67 ? 'Rain' : c <= 77 ? 'Snow'
    : c === 80 ? 'Scattered Showers' : c <= 82 ? 'Showers' : c <= 86 ? 'Snow Showers' : 'Storms';

  let forecasts = [], wxStep = -1;
  async function loadWeather() {
    try {
      const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + PLACES.map(c => c[1]).join(',') +
        '&longitude=' + PLACES.map(c => c[2]).join(',') +
        '&daily=weather_code,temperature_2m_max&forecast_days=2&timezone=auto';
      const j = await getJson(url);
      forecasts = [].concat(j).map((w, i) => ({
        place: PLACES[i][0],
        days: w.daily.time.map((_, k) => ({ code: w.daily.weather_code[k], max: Math.round(w.daily.temperature_2m_max[k]) }))
      }));
      if (wxStep < 0) nextWeather();
    } catch (e) { /* the bar stays empty */ }
  }
  function nextWeather() {
    if (!forecasts.length) return;
    wxStep = (wxStep + 1) % (forecasts.length * 2);
    const tomorrow = wxStep >= forecasts.length;
    const f = forecasts[wxStep % forecasts.length], d = f.days[tomorrow ? 1 : 0];
    const box = $('wx-text');
    box.classList.add('out');
    setTimeout(() => {
      const lbl = $('wx-lbl');
      lbl.className = tomorrow ? 'lbl' : 'lbl today';
      lbl.textContent = '';
      lbl.appendChild(el('b', null, tomorrow ? 'FORECAST' : 'TODAY'));
      if (tomorrow) lbl.appendChild(el('span', null, 'TOMORROW'));
      box.textContent = '';
      const ico = el('span', 'ico');
      ico.innerHTML = `<svg viewBox="0 0 32 32" aria-hidden="true">${ICONS[wxKind(d.code)]}</svg>`;   // fixed drawings only
      box.append(el('span', null, f.place), ico, el('span', null, `${d.max}, ${WX_WORDS(d.code)}`));
      box.classList.remove('out');
    }, 350);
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
  // shooting stars round a globe over the label end of both bars (streaks.js), measured as 320 x 88 in the footage
  if (window.startStreaks) startStreaks($('stars'), { w: 320, h: 88, globe: [120, 100, 135], alpha: .65, width: [1.4, 2.4], tail: .9, every: [450, 1100], life: [2400, 3600] });
  startVideo();

  const refreshEpg = () => loadEpg().then(renderClock).catch(e => console.warn('Guide data unavailable:', e));
  const ready = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
  ready.then(() => { loadHeadlines(); return refreshEpg(); }).then(mainCycle);
  loadWeather();
  addEventListener('resize', paceTicker);

  setInterval(renderClock, 5000);
  setInterval(nextClocks, 9000);
  setInterval(nextWeather, 3500);
  setInterval(refreshEpg, 30 * 60 * 1000);
  setInterval(loadHeadlines, 10 * 60 * 1000);
  setInterval(loadWeather, 30 * 60 * 1000);
})();
