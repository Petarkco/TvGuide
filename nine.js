(() => {
  'use strict';

  const TZ = 'Australia/Sydney';
  const EPG_URL = 'https://webepg.xyz/api/py/epg/channels/xmlepg_FTASYD/18671auepg-com-au?timezone=Australia%2FSydney';
  const STREAM_URL = 'https://9now-livestreams-fhd-t.akamaized.net/u/prod/simulcast/syd/ch9/hls/r1/index.m3u8';
  const CITIES = [
    ['Sydney', -33.87, 151.21], ['Melbourne', -37.81, 144.96], ['Brisbane', -27.47, 153.03],
    ['Adelaide', -34.93, 138.60], ['Perth', -31.95, 115.86], ['Hobart', -42.88, 147.33],
    ['Canberra', -35.28, 149.13], ['Darwin', -12.46, 130.84]
  ];

  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };

  /* ---------- Sydney wall-clock helpers ----------
     The EPG gives Sydney local times as "YYYY-MM-DD HH:MM:SS". Everything is kept as
     strings in that form, so comparisons work for viewers in any timezone. */
  function sydneyParts(d = new Date()) {
    const p = {};
    new Intl.DateTimeFormat('en-AU', {
      timeZone: TZ, hourCycle: 'h23', weekday: 'short', month: 'long',
      year: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit'
    }).formatToParts(d).forEach(x => { p[x.type] = x.value; });
    const mm = String(new Intl.DateTimeFormat('en-AU', { timeZone: TZ, month: '2-digit' }).format(d));
    p.date = `${p.year}-${mm}-${String(p.day).padStart(2, '0')}`;
    p.stamp = `${p.date} ${p.hour}:${p.minute}:${p.second}`;
    return p;
  }
  // "2026-12-13 14:05:00" -> "2:05"
  function fmtTime(stamp) {
    const h = +stamp.slice(11, 13), m = stamp.slice(14, 16);
    return `${h % 12 || 12}:${m}`;
  }
  // stamp + hours, as a stamp (plain wall-clock arithmetic)
  function addHours(stamp, hours) {
    const d = new Date(stamp.replace(' ', 'T') + 'Z');
    d.setUTCHours(d.getUTCHours() + hours);
    return d.toISOString().slice(0, 19).replace('T', ' ');
  }

  // Squeeze a line horizontally so long titles still fit; shorten with an ellipsis if that is not enough.
  const MIN_SQUEEZE = 0.7;
  function fit(container) {
    const inner = container.firstElementChild;
    if (!inner) return;
    inner.style.transform = '';
    const cs = getComputedStyle(container);
    const avail = container.clientWidth - parseFloat(cs.paddingLeft || 0) - parseFloat(cs.paddingRight || 0);
    const need = inner.scrollWidth;
    if (need > avail && avail > 0) inner.style.transform = `scaleX(${Math.max(MIN_SQUEEZE, avail / need)})`;
  }
  function setFitted(container, text) {
    container.textContent = '';
    container.title = text;
    const inner = el('span', 'fit', text);
    container.appendChild(inner);
    const cs = getComputedStyle(container);
    const avail = container.clientWidth - parseFloat(cs.paddingLeft || 0) - parseFloat(cs.paddingRight || 0);
    let t = text;
    while (avail > 0 && t.length > 4 && inner.scrollWidth * MIN_SQUEEZE > avail) {
      t = t.slice(0, -1).trimEnd();
      inner.textContent = t + '…';
    }
    fit(container);
  }

  /* ---------- programme guide ---------- */
  let programs = [];   // merged, sorted: {start, end, title, rating}

  async function loadEpg() {
    const res = await fetch(EPG_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error('EPG HTTP ' + res.status);
    const data = await res.json();
    const all = Object.values(data.programs || {}).flat()
      .filter(p => p && p.title && p.title !== 'No Data Available' && p.start_time && p.end_time)
      .map(p => ({
        start: p.start_time, end: p.end_time,
        title: p.title.trim().replace(/\s*\(cont\)$/i, ''),
        rating: p.rating && p.rating !== 'N/A' ? p.rating : ''
      }))
      .sort((a, b) => a.start < b.start ? -1 : a.start > b.start ? 1 : 0);
    // Back-to-back listings of the same show (split sessions, repeats, past-midnight halves) become one entry.
    const merged = [];
    for (const p of all) {
      const last = merged[merged.length - 1];
      if (last && last.title === p.title && p.start <= addHours(last.end, 0).replace(/59:59$/, '59:60') ||
          last && last.title === p.title && last.end.endsWith('23:59:59') && p.start.endsWith('00:00:00')) {
        if (p.end > last.end) last.end = p.end;
      } else if (!last || p.start !== last.start) {
        merged.push({ ...p });
      }
    }
    programs = merged;
  }

  let laterKey = '', tonightKey = '', hi = 0, laterIdx = 0, laterCount = 0;
  const LATER_VISIBLE = 4;

  function fillRow(row, p) {
    row.querySelector('.tm').textContent = p ? fmtTime(p.start) : '';
    row.querySelector('.rt').textContent = p ? p.rating : '';
    const ttl = row.querySelector('.ttl'), text = p ? p.title : '';
    if (ttl.title !== text || !ttl.firstElementChild) setFitted(ttl, text);
  }

  function renderGuide() {
    const now = sydneyParts();
    $('date').textContent = `${now.weekday} ${+now.day} ${now.month}`.toUpperCase();
    const h = +now.hour;
    $('clock').textContent = `${h % 12 || 12}:${now.minute} ${h < 12 ? 'am' : 'pm'}`;
    if (!programs.length) return;

    const idx = programs.findIndex(p => p.start <= now.stamp && now.stamp < p.end);
    const nextIdx = idx >= 0 ? idx + 1 : programs.findIndex(p => p.start > now.stamp);
    fillRow($('now-row'), idx >= 0 ? programs[idx] : null);
    fillRow($('next-row'), nextIdx >= 0 ? programs[nextIdx] : null);

    // Later: the following twelve hours, after whatever is "next".
    const horizon = addHours(now.stamp, 12);
    const later = nextIdx >= 0 ? programs.slice(nextIdx + 1).filter(p => p.start < horizon) : [];
    const key = JSON.stringify(later);
    if (key !== laterKey) {
      laterKey = key;
      const track = $('later-track');
      track.textContent = '';
      for (const p of later) {
        const row = el('div', 'lrow');
        row.append(el('span', 'tm', fmtTime(p.start)), el('span', 'ttl'), el('span', 'rt', p.rating));
        track.appendChild(row);
        setFitted(row.querySelector('.ttl'), p.title);
      }
      laterCount = later.length;
      laterIdx = 0;
      track.style.transform = 'translateY(0)';
    }

    // TONIGHT: prime time, six rows like the original.
    const today = now.date;
    const tonight = programs
      .filter(p => p.start >= `${today} 18:00:00` && p.start <= `${today} 23:59:59`)
      .slice(0, 6);
    const tKey = JSON.stringify(tonight);
    if (tKey !== tonightKey) {
      tonightKey = tKey;
      const box = $('tonight');
      box.textContent = '';
      for (const p of tonight) {
        const row = el('div', 'trow');
        row.append(el('span', 'tm', fmtTime(p.start)), el('span', 'ttl'));
        box.appendChild(row);
        setFitted(row.querySelector('.ttl'), p.title);
      }
      hi = Math.min(1, Math.max(0, tonight.length - 1));
      moveHighlight(0);
    }
  }

  function moveHighlight(step) {
    const rows = $('tonight').children;
    if (!rows.length) return;
    hi = (hi + step) % rows.length;
    for (let i = 0; i < rows.length; i++) rows[i].classList.toggle('on', i === hi);
  }

  // The lower list steps up one row, rests, steps again; at the end it fades back to the top.
  function stepLater() {
    const track = $('later-track');
    if (laterCount <= LATER_VISIBLE) return;
    if (laterIdx >= laterCount - LATER_VISIBLE) {
      track.style.opacity = '0';
      setTimeout(() => {
        track.style.transition = 'none';
        laterIdx = 0;
        track.style.transform = 'translateY(0)';
        void track.offsetHeight;
        track.style.transition = '';
        track.style.opacity = '1';
      }, 400);
      return;
    }
    laterIdx++;
    track.style.transform = `translateY(${-laterIdx * 4.27}cqw)`;
  }

  /* ---------- weather line: one city at a time ---------- */
  let weather = [], wxIdx = 0;
  const wxWord = c => c <= 1 ? 'Fine' : c === 2 ? 'Mostly fine' : c === 3 ? 'Cloudy' : c <= 48 ? 'Fog'
    : c <= 57 ? 'Drizzle' : c <= 67 ? 'Rain' : c <= 77 ? 'Snow' : c <= 82 ? 'Showers' : c <= 86 ? 'Snow' : 'Storms';
  async function loadWeather() {
    try {
      const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + CITIES.map(c => c[1]).join(',') +
        '&longitude=' + CITIES.map(c => c[2]).join(',') +
        '&daily=weather_code,temperature_2m_max&forecast_days=1&timezone=auto';
      const j = await (await fetch(url)).json();
      weather = [].concat(j).map((w, i) =>
        `${CITIES[i][0]}... ${wxWord(w.daily.weather_code[0])} ${Math.round(w.daily.temperature_2m_max[0])}`);
      showWeather(0);
    } catch (e) { /* the line stays as it was */ }
  }
  function showWeather(step) {
    if (!weather.length) return;
    wxIdx = (wxIdx + step) % weather.length;
    const line = $('wx');
    if (!step) { line.textContent = weather[wxIdx]; return; }
    line.style.opacity = '0';
    setTimeout(() => { line.textContent = weather[wxIdx]; line.style.opacity = '1'; }, 400);
  }

  /* ---------- headlines box: one headline at a time ----------
     headlines-nine.json is refreshed from the nine.com.au front page by the "Update headlines" GitHub Action. */
  let headlines = [], newsIdx = 0;
  async function loadHeadlines() {
    try {
      const j = await (await fetch('headlines-nine.json', { cache: 'no-store' })).json();
      const items = (j.items || []).filter(i => i.title);
      if (items.length) {
        const first = !headlines.length;
        headlines = items;
        if (first) showHeadline(0);
      }
    } catch (e) { /* keep whatever is showing */ }
    if (!headlines.length) $('news-text').textContent = 'Headlines are unavailable right now.';
  }
  function showHeadline(step) {
    if (!headlines.length) return;
    newsIdx = (newsIdx + step) % headlines.length;
    const a = $('news-text'), h = headlines[newsIdx];
    const put = () => {
      a.textContent = h.title;
      if (/^https:\/\/www\.nine\.com\.au\//.test(h.link)) a.href = h.link; else a.removeAttribute('href');
      a.style.opacity = '1';
    };
    if (!step) return put();
    a.style.opacity = '0';
    setTimeout(put, 500);
  }

  /* ---------- live picture ---------- */
  function startVideo() {
    const video = $('video'), tv = $('tv'), hint = tv.querySelector('.hint');
    const fail = () => { tv.classList.add('msg'); hint.textContent = 'LIVE PICTURE UNAVAILABLE'; };
    // Play with the stream's sound. Browsers refuse sound before the visitor has touched the page,
    // so if that happens start silently and switch the sound on at their first click or key press.
    let wantSound = true;
    const label = () => {
      if (tv.classList.contains('msg')) return;
      hint.textContent = video.muted ? 'CLICK FOR SOUND' : 'CLICK TO MUTE';
      tv.classList.toggle('quiet', video.muted && wantSound);
    };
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
      const hls = new Hls({ liveSyncDurationCount: 3, capLevelToPlayerSize: true });
      let retries = 0;
      hls.on(Hls.Events.ERROR, (_, d) => {
        if (!d.fatal) return;
        if (d.type === Hls.ErrorTypes.MEDIA_ERROR) return hls.recoverMediaError();
        if (retries++ < 5) return setTimeout(() => hls.loadSource(STREAM_URL), 4000);
        fail();
      });
      hls.on(Hls.Events.MANIFEST_PARSED, () => { tv.classList.remove('msg'); start(); });
      hls.subtitleDisplay = false;            // the stream carries captions; the 2002 window showed none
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

  /* ---------- fill the window when the broadcast itself is letterboxed ----------
     Films are often sent with black bars above and below inside the 16:9 picture. Every couple of
     seconds a tiny copy of the frame is checked for solid black rows at the top and bottom; when the
     same bars are seen several times running, the picture is enlarged just enough to push them out of
     the window (trimming the sides to match), and it goes back when full-height pictures return. */
  function watchLetterbox() {
    const video = $('video');
    const W = 96, H = 54, DARK = 22, NEEDED = 3;
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let applied = 0, candidate = 0, seen = 0;

    const measure = () => {
      ctx.drawImage(video, 0, 0, W, H);
      const px = ctx.getImageData(0, 0, W, H).data;
      const rowDark = y => {
        for (let x = 4; x < W - 4; x++) {
          const i = (y * W + x) * 4;
          if (px[i] > DARK || px[i + 1] > DARK || px[i + 2] > DARK) return false;
        }
        return true;
      };
      let top = 0, bottom = 0;
      while (top < H / 2 && rowDark(top)) top++;
      if (top >= H / 2) return null;                 // whole frame is dark: says nothing either way
      while (bottom < H / 2 && rowDark(H - 1 - bottom)) bottom++;
      if (Math.abs(top - bottom) > 1) return 0;      // not a matched pair of bars
      const rows = Math.min(top, bottom) * 2;
      return rows >= 2 && rows <= H * 0.3 ? rows : 0;
    };

    const timer = setInterval(() => {
      if (video.readyState < 2 || video.paused) return;
      let rows;
      try { rows = measure(); } catch (e) { clearInterval(timer); return; }   // frame not readable in this browser
      if (rows === null) return;
      if (rows === candidate) seen++; else { candidate = rows; seen = 1; }
      if (seen >= NEEDED && candidate !== applied) {
        applied = candidate;
        // one extra row of margin covers the soft edge where bar meets picture
        video.style.transform = applied ? `scale(${(H / (H - applied - 1)).toFixed(4)})` : '';
      }
    }, 2000);
  }

  /* ---------- go ---------- */
  window.addEventListener('resize', () => document.querySelectorAll('.ttl').forEach(fit));

  renderGuide();
  startVideo();
  watchLetterbox();

  const refreshEpg = () => loadEpg().then(renderGuide).catch(e => console.warn('Guide data unavailable:', e));
  refreshEpg();
  loadWeather();
  loadHeadlines();

  setInterval(renderGuide, 5000);                 // clock, now/next roll-over
  setInterval(() => moveHighlight(1), 5000);      // the orange bar steps down the TONIGHT list
  setInterval(stepLater, 3200);
  setInterval(() => showWeather(1), 6000);
  setInterval(() => showHeadline(1), 9000);
  setInterval(refreshEpg, 30 * 60 * 1000);
  setInterval(loadWeather, 30 * 60 * 1000);
  setInterval(loadHeadlines, 10 * 60 * 1000);
})();
