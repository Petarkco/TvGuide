(() => {
  'use strict';

  const TZ = 'Australia/Sydney';
  const OWN_GUIDE_URL = 'guide-seven.json';
  const EPG_URL = 'https://webepg.xyz/api/py/epg/channels/xmlepg_FTASYD/18891auepg-com-au?timezone=Australia%2FSydney';
  const STREAM_URL = 'https://i.mjh.nz/.r/seven-syd.m3u8';
  const NEWS_RSS = 'https://7news.com.au/rss';
  const CITIES = [
    ['Brisbane', -27.47, 153.03], ['Sydney', -33.87, 151.21], ['Canberra', -35.28, 149.13],
    ['Melbourne', -37.81, 144.96], ['Hobart', -42.88, 147.33], ['Adelaide', -34.93, 138.60],
    ['Perth', -31.95, 115.86], ['Darwin', -12.46, 130.84]
  ];

  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };

  /* ---------- Sydney wall-clock helpers ----------
     The EPG gives Sydney local times as "YYYY-MM-DD HH:MM:SS". We keep everything as
     strings in that same form, so comparisons work for viewers in any timezone. */
  function sydneyParts(d = new Date()) {
    const p = {};
    new Intl.DateTimeFormat('en-AU', {
      timeZone: TZ, hourCycle: 'h23', weekday: 'long', month: 'long',
      year: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit'
    }).formatToParts(d).forEach(x => { p[x.type] = x.value; });
    const mm = String(new Intl.DateTimeFormat('en-AU', { timeZone: TZ, month: '2-digit' }).format(d));
    p.date = `${p.year}-${mm}-${String(p.day).padStart(2, '0')}`;
    p.stamp = `${p.date} ${p.hour}:${p.minute}:${p.second}`;
    return p;
  }
  // "2026-12-13 14:05:00" -> "2.05"
  function fmtTime(stamp) {
    const h = +stamp.slice(11, 13), m = stamp.slice(14, 16);
    return `${h % 12 || 12}.${m}`;
  }
  function nextDate(date) {
    const d = new Date(date + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString().slice(0, 10);
  }
  function weekdayOf(date) {
    return new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', weekday: 'long' }).format(new Date(date + 'T12:00:00Z'));
  }

  // Squeeze a line horizontally (down to 62%) so long titles still fit, like a TV caption generator would.
  function fit(container) {
    const inner = container.firstElementChild;
    if (!inner) return;
    inner.style.transform = '';
    const avail = container.clientWidth - parseFloat(getComputedStyle(container).paddingRight || 0);
    const need = inner.scrollWidth;
    if (need > avail && avail > 0) inner.style.transform = `scaleX(${Math.max(MIN_SQUEEZE, avail / need)})`;
  }
  const MIN_SQUEEZE = 0.62;
  function setFitted(container, text) {
    container.textContent = '';
    container.title = text;
    const inner = el('span', 'fit', text);
    container.appendChild(inner);
    // Still too long even fully squeezed: shorten with an ellipsis.
    const avail = container.clientWidth - parseFloat(getComputedStyle(container).paddingRight || 0);
    let t = text;
    while (avail > 0 && t.length > 4 && inner.scrollWidth * MIN_SQUEEZE > avail) {
      t = t.slice(0, -1).trimEnd();
      inner.textContent = t + '…';
    }
    fit(container);
  }

  /* ---------- programme guide ---------- */
  let programs = [];   // merged, sorted: {start, end, title}

  // Seven's own schedule, copied from tvguidetonight.com.au by the "Update headlines" GitHub
  // Action. It is used while it covers the time now; otherwise the page reads the XMLTV feed.
  async function ownGuide() {
    try {
      const res = await fetch(OWN_GUIDE_URL, { cache: 'no-store' });
      if (!res.ok) return null;
      const list = ((await res.json()).items || [])
        .filter(p => p && p.title && p.start && p.end)
        .map(p => ({ start: p.start, end: p.end, title: String(p.title).trim() }));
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
        start: p.start_time, end: p.end_time,
        // the feed lists Test match cricket simply as "Test"
        title: p.title.trim() === 'Test' && (p.categories || []).includes('Sports') ? 'Test Cricket' : p.title.trim()
      }));
  }

  async function loadEpg() {
    const all = ((await ownGuide()) || (await feedGuide()))
      .sort((a, b) => a.start < b.start ? -1 : a.start > b.start ? 1 : 0);
    // Back-to-back listings of the same show (split sessions, repeats) become one entry.
    const merged = [];
    for (const p of all) {
      const last = merged[merged.length - 1];
      if (last && last.title === p.title && p.start <= last.end.replace(/59:59$/, '59:60')) {
        if (p.end > last.end) last.end = p.end;
      } else if (!last || p.start !== last.start) {
        merged.push({ ...p });
      }
    }
    programs = merged;
  }

  const PARTS = [
    ['Morning', '05:00:00', '12:00:00'],   // from 5am so the breakfast shows are included
    ['Afternoon', '12:00:00', '18:00:00'],
    ['Evening', '18:00:00', '24:00:00']
  ];
  let schedKey = '', tonightKey = '', hi = 0;

  function renderGuide() {
    const now = sydneyParts();
    $('day').textContent = now.weekday;
    $('date').textContent = `${now.month} ${+now.day}`;
    $('clock').textContent = fmtTime(now.stamp);
    if (!programs.length) return;

    // Now / Next
    const idx = programs.findIndex(p => p.start <= now.stamp && now.stamp < p.end);
    const cur = idx >= 0 ? programs[idx] : null;
    const nxt = idx >= 0 ? programs[idx + 1] : programs.find(p => p.start > now.stamp);
    for (const [rowId, p] of [['now-row', cur], ['next-row', nxt]]) {
      const row = $(rowId);
      row.querySelector('.tm').textContent = p ? fmtTime(p.start) : '';
      const ttl = row.querySelector('.ttl');
      const text = p ? p.title : '';
      if (ttl.title !== text || !ttl.firstElementChild) setFitted(ttl, text);
    }

    // Scrolling schedule: the rest of today by daypart, then tomorrow.
    const today = now.date, tomorrow = nextDate(today);
    const blocks = [];
    for (const [date, isToday] of [[today, true], [tomorrow, false]]) {
      let dayHeaded = isToday;
      for (const [name, from, to] of PARTS) {
        if (isToday && now.stamp >= `${date} ${to}`) continue;   // that part of the day is over
        const list = programs.filter(p => p.start >= `${date} ${from}` && p.start < `${date} ${to}`);
        if (!list.length) continue;
        if (!dayHeaded) { blocks.push({ day: weekdayOf(date) }); dayHeaded = true; }
        blocks.push({ sec: name, list });
      }
    }
    const key = JSON.stringify(blocks);
    if (key !== schedKey) {
      schedKey = key;
      const track = $('sched-track');
      track.textContent = '';
      const build = () => {
        const half = el('div');
        for (const b of blocks) {
          if (b.day) { half.appendChild(el('div', 'sec dayname', b.day)); continue; }
          half.appendChild(el('div', 'sec', b.sec));
          for (const p of b.list) half.appendChild(el('div', 'prog', `${fmtTime(p.start)} ${p.title}`));
        }
        return half;
      };
      track.append(build(), build());       // two copies for a seamless loop
      paceTracks();
    }

    // TONIGHT: prime time, six rows like the original.
    const tonight = programs
      .filter(p => p.start >= `${today} 18:00:00` && p.start < `${today} 23:30:00`)
      .slice(0, 6);
    const tKey = JSON.stringify(tonight);
    if (tKey !== tonightKey) {
      tonightKey = tKey;
      const box = $('tonight');
      box.textContent = '';
      for (const p of tonight) {
        const row = el('div', 'trow');
        row.appendChild(el('span', 'tm', fmtTime(p.start)));
        const ttl = el('span', 'ttl');
        row.appendChild(ttl);
        box.appendChild(row);
        setFitted(ttl, p.title);
      }
      hi = Math.min(3, Math.max(0, tonight.length - 1));
      moveHighlight(0);
    }
  }

  function moveHighlight(step) {
    const rows = $('tonight').children;
    if (!rows.length) return;
    hi = (hi + step) % rows.length;
    for (let i = 0; i < rows.length; i++) rows[i].classList.toggle('on', i === hi);
  }

  /* ---------- ticker: 7NEWS headlines, then capital city weather ---------- */
  let headlines = [], weather = [], tickerKey = '';

  function parseRss(xml) {
    const doc = new DOMParser().parseFromString(xml, 'text/xml');
    return [...doc.querySelectorAll('item')].map(i => ({
      title: (i.querySelector('title')?.textContent || '').trim(),
      link: (i.querySelector('link')?.textContent || '').trim(),
      pubDate: (i.querySelector('pubDate')?.textContent || '').trim()
    }));
  }
  // 7news.com.au does not send CORS headers, so a browser cannot read it directly.
  // The relays below are only a fallback for when headlines.json is missing or out of date;
  // they read the raw feed, so their items go through tickerHeadlines (headline-filter.js).
  const NEWS_SOURCES = [
    async () => {   // headlines.json is refreshed by the "Update headlines" GitHub Action
      const j = await (await fetch('headlines.json', { cache: 'no-store' })).json();
      if (Date.now() - Date.parse(j.updated) > 6 * 3600 * 1000) throw new Error('stale');
      return j.items;
    },
    async () => {
      const r = await fetch('https://api.rss2json.com/v1/api.json?rss_url=' + encodeURIComponent(NEWS_RSS));
      const j = await r.json();
      if (j.status !== 'ok') throw new Error('rss2json');
      return tickerHeadlines(j.items.map(i => ({ title: i.title, link: i.link, pubDate: i.pubDate })));
    },
    async () => tickerHeadlines(parseRss(await (await fetch('https://api.allorigins.win/raw?url=' + encodeURIComponent(NEWS_RSS))).text())),
    async () => tickerHeadlines(parseRss(await (await fetch('https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(NEWS_RSS))).text())),
    async () => tickerHeadlines(parseRss(await (await fetch(NEWS_RSS)).text()))
  ];
  async function loadHeadlines() {
    for (const source of NEWS_SOURCES) {
      try {
        const items = (await source()).filter(i => i.title).slice(0, 12);
        if (items.length) { headlines = items; return; }
      } catch (e) { /* try the next relay */ }
    }
  }

  // Small drawn icons (emoji clouds vanish on the white crawl and differ per device).
  const CLOUD = '<path d="M10 21a6 6 0 0 1-.6-12A8.5 8.5 0 0 1 25.6 11 5.2 5.2 0 0 1 25 21z" fill="#d9dee4" stroke="#7b8794" stroke-width="1.4" stroke-linejoin="round"/>';
  const SUN = (cx, cy, r) => {
    let rays = '';
    for (let a = 0; a < 360; a += 45) {
      const x = Math.cos(a * Math.PI / 180), y = Math.sin(a * Math.PI / 180);
      rays += `<line x1="${cx + x * (r + 2)}" y1="${cy + y * (r + 2)}" x2="${cx + x * (r + 5.5)}" y2="${cy + y * (r + 5.5)}"/>`;
    }
    return `<g stroke="#f59a0c" stroke-width="2.2" stroke-linecap="round">${rays}</g><circle cx="${cx}" cy="${cy}" r="${r}" fill="#ffc81e" stroke="#f08a00" stroke-width="1.4"/>`;
  };
  const DROPS = (color, dash) => `<g stroke="${color}" stroke-width="2.2" stroke-linecap="round"${dash ? ' stroke-dasharray="0.1 4"' : ''}><line x1="11" y1="24" x2="9.5" y2="29"/><line x1="17" y1="24" x2="15.5" y2="29"/><line x1="23" y1="24" x2="21.5" y2="29"/></g>`;
  const ICONS = {
    sun: SUN(16, 15, 7),
    partly: SUN(22, 10, 5.5) + '<g transform="translate(-2 3)">' + CLOUD + '</g>',
    cloud: CLOUD,
    fog: CLOUD + '<g stroke="#7b8794" stroke-width="2" stroke-linecap="round"><line x1="7" y1="25" x2="27" y2="25"/><line x1="10" y1="29" x2="24" y2="29"/></g>',
    rain: CLOUD + DROPS('#2f7fd6'),
    snow: CLOUD + DROPS('#6aa9e6', true),
    storm: CLOUD + '<path d="M17 20l-4 6h4l-2 5 6-7h-4l2-4z" fill="#ffc81e" stroke="#f08a00" stroke-width="1" stroke-linejoin="round"/>'
  };
  const wxKind = c => c <= 1 ? 'sun' : c === 2 ? 'partly' : c === 3 ? 'cloud' : c <= 48 ? 'fog'
    : c <= 67 ? 'rain' : c <= 77 ? 'snow' : c <= 82 ? 'rain' : c <= 86 ? 'snow' : 'storm';
  const wxIcon = c => `<svg viewBox="0 0 32 32" aria-hidden="true">${ICONS[wxKind(c)]}</svg>`;
  async function loadWeather() {
    try {
      const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + CITIES.map(c => c[1]).join(',') +
        '&longitude=' + CITIES.map(c => c[2]).join(',') +
        '&daily=weather_code,temperature_2m_max&forecast_days=1&timezone=auto';
      const j = await (await fetch(url)).json();
      weather = [].concat(j).map((w, i) => ({
        city: CITIES[i][0],
        icon: wxIcon(w.daily.weather_code[0]),
        max: Math.round(w.daily.temperature_2m_max[0])
      }));
    } catch (e) { /* ticker simply runs without weather */ }
  }

  function renderTicker() {
    const key = JSON.stringify([headlines, weather]);
    if (key === tickerKey) return;
    tickerKey = key;
    const track = $('ticker-track');
    track.textContent = '';
    const build = () => {
      const frag = document.createDocumentFragment();
      if (!headlines.length && !weather.length) {
        const a = el('a', null, 'Headlines are unavailable right now.');
        frag.appendChild(a);
      }
      const news = el('span', 'part'), wx = el('span', 'part');
      news.dataset.label = 'headlines'; wx.dataset.label = 'weather';
      for (const h of headlines) {
        const a = el('a', null, /[.!?]$/.test(h.title) ? h.title : h.title + '.');
        if (/^https:\/\/7news\.com\.au\//.test(h.link)) { a.href = h.link; a.target = '_blank'; a.rel = 'noopener'; }
        news.appendChild(a);
      }
      for (const w of weather) {
        const s = el('span', 'wx');
        const ico = el('span', 'ico');
        ico.innerHTML = w.icon;   // built from the fixed drawings above, never from fetched text
        s.append(el('span', null, w.city), ico, el('span', null, String(w.max)));
        wx.appendChild(s);
      }
      if (headlines.length) frag.appendChild(news);
      if (weather.length) frag.appendChild(wx);
      return frag;
    };
    track.append(build(), build());
    paceTracks();
  }

  // The tab above the crawl names whichever part is arriving on screen.
  function labelTab() {
    const stage = $('stage').getBoundingClientRect();
    const x = stage.left + stage.width * 0.8;
    for (const part of document.querySelectorAll('#ticker-track .part')) {
      const r = part.getBoundingClientRect();
      if (r.left <= x && x < r.right) {
        if ($('tab').textContent !== part.dataset.label) $('tab').textContent = part.dataset.label;
        return;
      }
    }
  }

  // Constant on-screen speeds measured from the 2002 footage: crawl ≈ 8.6% of picture width per second,
  // schedule roll ≈ 6.2% of picture height per second.
  function paceTracks() {
    const stage = $('stage').getBoundingClientRect();
    if (!stage.width) return;
    const t = $('ticker-track'), s = $('sched-track');
    if (t.scrollWidth) t.style.animationDuration = Math.max(5, (t.scrollWidth / 2) / (stage.width * 0.086)) + 's';
    // Add ?crawl=weather to the address to start the crawl at the weather, for checking it.
    const wx = t.querySelector('.part[data-label="weather"]');
    if (wx && new URLSearchParams(location.search).get('crawl') === 'weather') {
      t.style.animationDelay = -Math.max(0, wx.offsetLeft - stage.width * 0.55) / (stage.width * 0.086) + 's';
    }
    if (s.scrollHeight) s.style.animationDuration = Math.max(5, (s.scrollHeight / 2) / (stage.height * 0.062)) + 's';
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
  const refitAll = () => { document.querySelectorAll('.ttl').forEach(fit); paceTracks(); };
  window.addEventListener('resize', refitAll);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(refitAll);

  renderGuide();
  renderTicker();
  startVideo();

  const refreshEpg = () => loadEpg().then(renderGuide).catch(e => console.warn('Guide data unavailable:', e));
  const refreshTicker = () => Promise.all([loadHeadlines(), loadWeather()]).then(renderTicker);
  refreshEpg();
  refreshTicker();

  setInterval(labelTab, 250);
  setInterval(renderGuide, 5000);               // clock, now/next, daypart roll-over
  setInterval(() => moveHighlight(1), 5000);    // the yellow bar steps down the TONIGHT list
  setInterval(refreshEpg, 30 * 60 * 1000);
  setInterval(refreshTicker, 10 * 60 * 1000);
})();
