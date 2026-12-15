(() => {
  'use strict';

  const TZ = 'Australia/Sydney';
  const EPG_URL = 'https://webepg.xyz/api/py/epg/channels/xmlepg_FTASYD/18671auepg-com-au?timezone=Australia%2FSydney';
  const STREAM_URL = 'https://9now-livestreams-fhd-t.akamaized.net/u/prod/simulcast/syd/ch9/hls/r1/index.m3u8';
  // the 2007 footage runs through Australian cities and a few in New Zealand
  const CITIES = [
    ['Sydney', -33.87, 151.21], ['Melbourne', -37.81, 144.96], ['Brisbane', -27.47, 153.03],
    ['Adelaide', -34.93, 138.60], ['Perth', -31.95, 115.86], ['Hobart', -42.88, 147.33],
    ['Canberra', -35.28, 149.13], ['Darwin', -12.46, 130.84], ['Cairns', -16.92, 145.77],
    ['Townsville', -19.26, 146.82], ['Auckland', -36.85, 174.76], ['Christchurch', -43.53, 172.64],
    ['Dunedin', -45.87, 170.50]
  ];
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };

  /* ---------- Sydney wall-clock helpers (EPG times are Sydney "YYYY-MM-DD HH:MM:SS" strings) ---------- */
  function sydneyParts(d = new Date()) {
    const p = {};
    new Intl.DateTimeFormat('en-AU', {
      timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit'
    }).formatToParts(d).forEach(x => { p[x.type] = x.value; });
    p.date = `${p.year}-${p.month}-${p.day}`;
    p.stamp = `${p.date} ${p.hour}:${p.minute}:${p.second}`;
    return p;
  }
  // the guide's times use a raised dot: "8·30"
  const fmtTime = (stamp, sep = '·') => `${+stamp.slice(11, 13) % 12 || 12}${sep}${stamp.slice(14, 16)}`;
  function addHours(stamp, hours) {
    const d = new Date(stamp.replace(' ', 'T') + 'Z');
    d.setUTCHours(d.getUTCHours() + hours);
    return d.toISOString().slice(0, 19).replace('T', ' ');
  }
  const weekday = stamp => DAYS[new Date(stamp.slice(0, 10) + 'T12:00:00Z').getUTCDay()];

  // Squeeze a line so long titles still fit; shorten with an ellipsis if that is not enough.
  const MIN_SQUEEZE = 0.72;
  function fit(container) {
    const inner = container.firstElementChild;
    if (!inner) return;
    inner.style.transform = '';
    const avail = container.clientWidth, need = inner.scrollWidth;
    if (need > avail && avail > 0) inner.style.transform = `scaleX(${Math.max(MIN_SQUEEZE, avail / need)})`;
  }
  function setFitted(container, text) {
    container.textContent = '';
    container.title = text;
    const inner = el('span', 'fit', text);
    container.appendChild(inner);
    const avail = container.clientWidth;
    let t = text;
    while (avail > 0 && t.length > 4 && inner.scrollWidth * MIN_SQUEEZE > avail) {
      t = t.slice(0, -1).trimEnd();
      inner.textContent = t + '…';
    }
    fit(container);
  }

  /* ---------- programme guide ---------- */
  let programs = [];

  async function loadEpg() {
    const res = await fetch(EPG_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error('EPG HTTP ' + res.status);
    const data = await res.json();
    const all = Object.values(data.programs || {}).flat()
      .filter(p => p && p.title && p.title !== 'No Data Available' && p.start_time && p.end_time)
      .map(p => ({
        start: p.start_time, end: p.end_time,
        title: p.title.trim().replace(/\s*\(cont\)$/i, ''),
        rating: p.rating && p.rating !== 'N/A' ? p.rating.trim() : '',
        desc: p.description && p.description !== 'N/A' ? p.description.trim() : ''
      }))
      .sort((a, b) => a.start < b.start ? -1 : a.start > b.start ? 1 : 0);
    const merged = [];
    for (const p of all) {
      const last = merged[merged.length - 1];
      if (last && last.title === p.title && (p.start <= last.end ||
          last.end.endsWith('23:59:59') && p.start.endsWith('00:00:00'))) {
        if (p.end > last.end) last.end = p.end;
        if (!last.desc) last.desc = p.desc;
      } else if (!last || p.start !== last.start) {
        merged.push({ ...p });
      }
    }
    programs = merged;
  }

  // captions-nine.json is refreshed from Nine's TV guide by the "Update headlines" GitHub Action.
  let captions = new Map();
  async function loadCaptions() {
    try {
      const j = await (await fetch('captions-nine.json', { cache: 'no-store' })).json();
      captions = new Map((j.items || []).map(i => [i.start.slice(0, 16), !!i.captions]));
      guideKey = nowKey = '';
      renderGuide();
    } catch (e) { /* rows simply show no captions tile */ }
  }
  function isCaptioned(p) {
    const t = new Date(p.start.replace(' ', 'T') + 'Z');
    for (const off of [0, -1, 1, -2, 2, -3, 3]) {
      const key = new Date(t.getTime() + off * 60000).toISOString().slice(0, 16).replace('T', ' ');
      if (captions.has(key)) return captions.get(key);
    }
    return false;
  }

  // The Classification Board's symbols (classification/*.svg) on coloured tiles, as on air in 2007.
  const SYMBOL = { G: 'G', PG: 'PG', M: 'M', MA: 'MA15+', 'MA15+': 'MA15+', R: 'R18+', 'R18+': 'R18+', X: 'X18+', 'X18+': 'X18+' };
  function tile(p) {
    if (!p || !p.rating) return null;
    const key = SYMBOL[p.rating.replace(/\s+/g, '').toUpperCase()];
    const t = el('span', 'cls ' + (key || 'txt'), key ? null : p.rating);
    t.setAttribute('role', 'img');
    t.setAttribute('aria-label', p.rating);
    if (key) t.style.setProperty('--sym', `url("classification/${encodeURIComponent(key)}.svg")`);
    return t;
  }
  function ccTile() {
    const t = el('span', 'cc', 'S');
    t.setAttribute('role', 'img');
    t.setAttribute('aria-label', 'captioned');
    return t;
  }

  function fillTitle(box, p) {
    box.textContent = '';
    if (!p) return;
    const t = el('span', 't');
    box.appendChild(t);
    const c = tile(p);
    if (c) box.appendChild(c);
    setFitted(t, p.title);
  }

  // Part of the day a programme falls in, for the orange headings in the list.
  function partOfDay(p) {
    const h = +p.start.slice(11, 13);
    return h < 6 ? 'EARLY MORNING' : h < 12 ? 'MORNING' : h < 18 ? 'AFTERNOON' : 'TONIGHT';
  }

  let guideKey = '', nowKey = '', promoKey = '';
  let promoList = [], promoIdx = 0;

  function renderGuide() {
    const now = sydneyParts();
    const h = +now.hour;
    $('clock').textContent = `${h % 12 || 12}:${now.minute} ${h < 12 ? 'AM' : 'PM'} ${weekday(now.stamp)} ${MONTHS[+now.month - 1]} ${+now.day}`;
    if (!programs.length) return;

    const idx = programs.findIndex(p => p.start <= now.stamp && now.stamp < p.end);
    const nextIdx = idx >= 0 ? idx + 1 : programs.findIndex(p => p.start > now.stamp);
    const cur = idx >= 0 ? programs[idx] : null, next = nextIdx >= 0 ? programs[nextIdx] : null;
    const nk = JSON.stringify([cur, next]);
    if (nk !== nowKey) {
      nowKey = nk;
      fillTitle($('now-ttl'), cur);
      $('now-arrow').style.visibility = cur ? '' : 'hidden';
      $('next-tm').textContent = next ? fmtTime(next.start) : '';
      fillTitle($('next-ttl'), next);
    }

    // From the next programme through the coming day, with a heading where the part of the day changes.
    const horizon = addHours(now.stamp, 20);
    const list = next ? programs.slice(nextIdx).filter(p => p.start < horizon) : [];
    const key = JSON.stringify(list.map(p => [p.start, p.title, p.rating, isCaptioned(p)]));
    if (key !== guideKey) {
      guideKey = key;
      buildList(list);
    }

    const promos = flagships(now);
    const pKey = JSON.stringify(promos.map(p => [p.start, p.image]));
    if (pKey !== promoKey) {
      promoKey = pKey;
      promoList = promos;
      promoIdx = 0;
      showPromo(0);
    }
  }

  function buildList(list) {
    const track = $('list-track');
    track.textContent = '';
    const block = el('div', 'lblock');
    let part = '';
    const titles = [];
    for (const p of list) {
      const pp = partOfDay(p);
      if (pp !== part) {
        block.appendChild(el('div', 'lhead', pp));
        part = pp;
      }
      const row = el('div', 'lrow');
      const ttl = el('span', 'ttl'), mk = el('span', 'mk');
      if (isCaptioned(p)) mk.appendChild(ccTile());
      const c = tile(p);
      if (c) mk.appendChild(c);
      row.append(el('span', 'tm', fmtTime(p.start)), ttl, mk);
      block.appendChild(row);
      titles.push([ttl, p.title.toUpperCase()]);
    }
    track.appendChild(block);
    titles.forEach(([t, s]) => setFitted(t, s));
    loop = 0;
    rollPos = 0;
    if (block.offsetHeight > $('list').clientHeight) {
      const copy = block.cloneNode(true);
      copy.setAttribute('aria-hidden', 'true');
      track.appendChild(copy);
      loop = block.offsetHeight;
    }
    track.style.transform = 'translateY(0)';
  }

  // The list rolls up continuously, about one row every two seconds, as in the footage.
  let loop = 0, rollPos = 0, lastT = 0;
  function roll(t) {
    const dt = lastT ? Math.min(100, t - lastT) / 1000 : 0;
    lastT = t;
    if (loop && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const rowPx = $('stage').clientHeight * 0.057;
      rollPos = (rollPos + dt * rowPx / 2) % loop;
      $('list-track').style.transform = `translateY(${-rollPos}px)`;
    }
    requestAnimationFrame(roll);
  }
  function remeasureList() {
    const blocks = $('list-track').children;
    if (blocks.length < 2) return;
    const frac = loop ? rollPos / loop : 0;
    loop = blocks[0].offsetHeight;
    rollPos = frac * loop;
  }

  /* ---------- promo: Nine's flagship shows on the coming nights ----------
     shows-nine.json is 9now's shows and their key art, refreshed by the "Update headlines" GitHub
     Action. A flagship fills prime time this week; each is promoted at its next airing after tonight. */
  const PRIME = ['19:00', '21:30'];
  const NOT_PROMOTED = /news|^today|a current affair|^movie/i;
  let art = new Map();
  const norm = t => t.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim().replace(/^the /, '');
  async function loadShows() {
    try {
      const j = await (await fetch('shows-nine.json', { cache: 'no-store' })).json();
      art = new Map((j.items || []).map(i => [norm(i.title), i.image]));
      promoKey = '';
      renderGuide();
    } catch (e) { /* the panel shows titles on black */ }
  }
  function flagships(now) {
    const shows = new Map();
    for (const p of programs) {
      const hm = p.start.slice(11, 16);
      if (hm < PRIME[0] || hm > PRIME[1] || NOT_PROMOTED.test(p.title)) continue;
      const s = shows.get(p.title) || { slots: 0, next: null };
      s.slots++;
      if (!s.next && p.start.slice(0, 10) > now.date) s.next = p;
      shows.set(p.title, s);
    }
    let list = [...shows.values()].filter(s => s.next)
      .map(s => ({ ...s.next, slots: s.slots, image: art.get(norm(s.next.title)) || '' }));
    if (list.some(p => p.image)) list = list.filter(p => p.image);
    return list.sort((a, b) => b.slots - a.slots || (a.start < b.start ? -1 : 1))
      .slice(0, 6)
      .sort((a, b) => a.start < b.start ? -1 : 1);
  }

  function showPromo(step) {
    const box = $('promo');
    const put = () => {
      const p = promoList[promoIdx];
      box.style.visibility = p ? '' : 'hidden';
      if (!p) return;
      const img = box.querySelector('img');
      img.style.visibility = p.image ? '' : 'hidden';
      box.classList.toggle('has-art', !!p.image);
      box.querySelector('.pic').style.setProperty('--art', p.image ? `url("${p.image}")` : 'none');
      if (p.image) { img.src = p.image; img.alt = p.title; } else img.removeAttribute('src');
      box.querySelector('.p-ttl').textContent = p.title;
      const tomorrow = addHours(sydneyParts().date + ' 12:00:00', 24).slice(0, 10);
      box.querySelector('.p-tag').textContent = p.start.slice(0, 10) === tomorrow ? 'TOMORROW' : 'THIS WEEK';
      box.querySelector('.p-when').textContent = `${weekday(p.start).toUpperCase()} ${fmtTime(p.start, '.')}`;
    };
    if (!step) return put();
    if (promoList.length < 2) return;
    promoIdx = (promoIdx + step) % promoList.length;
    box.style.opacity = '0';
    setTimeout(() => { put(); box.style.opacity = '1'; }, 500);
  }

  /* ---------- weather in the bar: today's low and high, one city at a time ---------- */
  let weather = [], wxIdx = 0;
  const wxKind = c => c <= 1 ? 'sun' : c === 2 ? 'part' : c === 3 ? 'cloud' : c <= 48 ? 'fog'
    : c <= 67 || (c >= 80 && c <= 82) ? 'rain' : c <= 86 ? 'snow' : 'storm';
  const CLOUD = (dx = 0, dy = 0, fill = '#f4f6f8') =>
    `<path transform="translate(${dx} ${dy})" fill="${fill}" d="M12 30a7 7 0 0 1 1-13.9A9 9 0 0 1 30 13a7 7 0 0 1 6 11 6 6 0 0 1-2 6z"/>`;
  const SUN = (cx, cy, r) => {
    let rays = '';
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      rays += `<line x1="${cx + Math.cos(a) * (r + 2.5)}" y1="${cy + Math.sin(a) * (r + 2.5)}" x2="${cx + Math.cos(a) * (r + 6)}" y2="${cy + Math.sin(a) * (r + 6)}"/>`;
    }
    return `<g stroke="#fff" stroke-width="2.4" stroke-linecap="round">${rays}</g><circle cx="${cx}" cy="${cy}" r="${r}" fill="#fff"/>`;
  };
  // white symbols, as in the footage
  function wxIcon(kind) {
    const marks = draw => [13, 20, 27].map(draw).join('');
    const body = {
      sun: SUN(22, 22, 7.5),
      part: SUN(28, 15, 6) + CLOUD(-3, 6, '#dfe3e6'),
      cloud: CLOUD(3, -3, '#aeb4b8') + CLOUD(-2, 3),
      fog: CLOUD(0, -3) + '<g stroke="#fff" stroke-width="2.2" stroke-linecap="round"><line x1="8" y1="34" x2="36" y2="34"/><line x1="11" y1="39" x2="33" y2="39"/></g>',
      rain: CLOUD(0, -3) + marks(x => `<line x1="${x}" y1="33" x2="${x - 2}" y2="38" stroke="#fff" stroke-width="2" stroke-linecap="round"/>`),
      snow: CLOUD(0, -3) + marks(x => `<circle cx="${x}" cy="36" r="1.8" fill="#fff"/>`),
      storm: CLOUD(0, -3) + '<path d="M22 28l-5 8h5l-3 7 9-10h-5l3-5z" fill="#ffd21a"/>'
    }[kind];
    return `<svg viewBox="0 0 44 44" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
  }

  async function loadWeather() {
    try {
      const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + CITIES.map(c => c[1]).join(',') +
        '&longitude=' + CITIES.map(c => c[2]).join(',') +
        '&daily=weather_code,temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=auto';
      const j = await (await fetch(url)).json();
      weather = [].concat(j).map((w, i) => ({
        city: CITIES[i][0].toUpperCase(),
        min: Math.round(w.daily.temperature_2m_min[0]),
        max: Math.round(w.daily.temperature_2m_max[0]),
        icon: wxIcon(wxKind(w.daily.weather_code[0]))
      }));
      showWeather(0);
    } catch (e) { /* the bar keeps what it had */ }
  }
  function showWeather(step) {
    if (!weather.length) return;
    wxIdx = (wxIdx + step) % weather.length;
    const box = $('wx');
    const put = () => {
      const w = weather[wxIdx];
      $('wx-city').textContent = w.city;
      $('wx-min').textContent = w.min;
      $('wx-max').textContent = w.max;
      $('wx-icon').innerHTML = w.icon;
      box.style.opacity = '1';
    };
    if (!step) return put();
    box.style.opacity = '0';
    setTimeout(put, 350);
  }

  /* ---------- live picture ---------- */
  function startVideo() {
    const video = $('video'), tv = $('tv'), hint = tv.querySelector('.hint');
    const fail = () => { tv.classList.add('msg'); hint.textContent = 'LIVE PICTURE UNAVAILABLE'; };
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
      if (tv.contains(e.target)) return;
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
      hls.subtitleDisplay = false;
      hls.loadSource(STREAM_URL);
      hls.attachMedia(video);
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = STREAM_URL;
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
  window.addEventListener('resize', () => {
    document.querySelectorAll('.ttl, .t').forEach(fit);
    remeasureList();
  });
  if (document.fonts) document.fonts.ready.then(() => { guideKey = nowKey = ''; renderGuide(); });

  renderGuide();
  startVideo();
  requestAnimationFrame(roll);

  const refreshEpg = () => loadEpg().then(renderGuide).catch(e => console.warn('Guide data unavailable:', e));
  refreshEpg();
  loadWeather();
  loadCaptions();
  loadShows();

  setInterval(renderGuide, 5000);
  setInterval(() => showPromo(1), 7000);
  setInterval(() => showWeather(1), 4000);
  setInterval(refreshEpg, 30 * 60 * 1000);
  setInterval(loadWeather, 30 * 60 * 1000);
  setInterval(loadCaptions, 30 * 60 * 1000);
  setInterval(loadShows, 6 * 60 * 60 * 1000);
})();
