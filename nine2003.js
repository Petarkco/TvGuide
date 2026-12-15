(() => {
  'use strict';

  const TZ = 'Australia/Sydney';
  const EPG_URL = 'https://webepg.xyz/api/py/epg/channels/xmlepg_FTASYD/18671auepg-com-au?timezone=Australia%2FSydney';
  const STREAM_URL = 'https://9now-livestreams-fhd-t.akamaized.net/u/prod/simulcast/syd/ch9/hls/r1/index.m3u8';
  const CITIES = [
    ['Sydney', -33.87, 151.21], ['Melbourne', -37.81, 144.96], ['Brisbane', -27.47, 153.03],
    ['Adelaide', -34.93, 138.60], ['Perth', -31.95, 115.86], ['Hobart', -42.88, 147.33],
    ['Canberra', -35.28, 149.13], ['Darwin', -12.46, 130.84], ['Cairns', -16.92, 145.77],
    ['Townsville', -19.26, 146.82]
  ];
  const DAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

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
      timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit'
    }).formatToParts(d).forEach(x => { p[x.type] = x.value; });
    p.date = `${p.year}-${p.month}-${p.day}`;
    p.stamp = `${p.date} ${p.hour}:${p.minute}:${p.second}`;
    return p;
  }
  // the on-air guide separates hours and minutes with a raised dot: "8·30"
  function fmtTime(stamp) {
    const h = +stamp.slice(11, 13), m = stamp.slice(14, 16);
    return `${h % 12 || 12}·${m}`;
  }
  function addHours(stamp, hours) {
    const d = new Date(stamp.replace(' ', 'T') + 'Z');
    d.setUTCHours(d.getUTCHours() + hours);
    return d.toISOString().slice(0, 19).replace('T', ' ');
  }
  const weekday = stamp => DAYS[new Date(stamp.slice(0, 10) + 'T12:00:00Z').getUTCDay()];

  // Squeeze a line horizontally so long titles still fit; shorten with an ellipsis if that is not enough.
  const MIN_SQUEEZE = 0.72;
  function fit(container) {
    const inner = container.firstElementChild;
    if (!inner) return;
    inner.style.transform = '';
    const avail = container.clientWidth;
    const need = inner.scrollWidth;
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
  let programs = [];   // merged, sorted: {start, end, title, rating, desc}

  async function loadEpg() {
    const res = await fetch(EPG_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error('EPG HTTP ' + res.status);
    const data = await res.json();
    const all = Object.values(data.programs || {}).flat()
      .filter(p => p && p.title && p.title !== 'No Data Available' && p.start_time && p.end_time)
      .map(p => ({
        start: p.start_time, end: p.end_time,
        title: p.title.trim().replace(/\s*\(cont\)$/i, ''),
        rating: p.rating && p.rating !== 'N/A' ? p.rating.replace(/\s*15\+$/, '') : '',   // "MA 15+" shown as "MA"
        desc: p.description && p.description !== 'N/A' ? p.description.trim() : ''
      }))
      .sort((a, b) => a.start < b.start ? -1 : a.start > b.start ? 1 : 0);
    // Back-to-back listings of the same show (split sessions, past-midnight halves) become one entry.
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

  /* Captioned programmes get an "(S)" before the classification, as on the original.
     captions-nine.json is refreshed from Nine's TV guide by the "Update headlines" GitHub Action. */
  let captions = new Map();   // "YYYY-MM-DD HH:MM" -> true/false
  async function loadCaptions() {
    try {
      const j = await (await fetch('captions-nine.json', { cache: 'no-store' })).json();
      captions = new Map((j.items || []).map(i => [i.start.slice(0, 16), !!i.captions]));
      renderGuide();
    } catch (e) { /* rows simply show no marker */ }
  }
  // The two guides can disagree by a minute or two on start times, so look either side.
  function isCaptioned(p) {
    const t = new Date(p.start.replace(' ', 'T') + 'Z');
    for (const off of [0, -1, 1, -2, 2, -3, 3]) {
      const key = new Date(t.getTime() + off * 60000).toISOString().slice(0, 16).replace('T', ' ');
      if (captions.has(key)) return captions.get(key);
    }
    return false;
  }
  const flags = p => [isCaptioned(p) ? '(S)' : '', p.rating].filter(Boolean).join(' ');

  function fillRow(row, p) {
    row.querySelector('.tm').textContent = p ? fmtTime(p.start) : '';
    row.querySelector('.rt').textContent = p ? flags(p) : '';
    const ttl = row.querySelector('.ttl'), text = p ? p.title : '';
    if (ttl.title !== text || !ttl.firstElementChild) setFitted(ttl, text);
  }

  // Part of the day a programme falls in, for the headings in the rolling list.
  function partOfDay(p, today) {
    const h = +p.start.slice(11, 13), d = p.start.slice(0, 10);
    if (d === today) return h < 12 ? 'MORNING' : h < 18 ? 'AFTERNOON' : 'TONIGHT';
    if (h < 6) return 'TOMORROW';
    return h < 12 ? 'MORNING' : h < 18 ? 'AFTERNOON' : 'TOMORROW NIGHT';
  }

  let laterKey = '', tonightKey = '', promoKey = '';
  let tonightList = [], tonightIdx = 0, promoList = [], promoIdx = 0;

  function renderGuide() {
    const now = sydneyParts();
    const h = +now.hour;
    $('day').textContent = weekday(now.stamp);
    $('date').textContent = `${+now.day} ${MONTHS[+now.month - 1]}`;
    $('clock').textContent = `${h % 12 || 12}·${now.minute}${h < 12 ? 'am' : 'pm'}`;
    if (!programs.length) return;

    const idx = programs.findIndex(p => p.start <= now.stamp && now.stamp < p.end);
    const nextIdx = idx >= 0 ? idx + 1 : programs.findIndex(p => p.start > now.stamp);
    const next = nextIdx >= 0 ? programs[nextIdx] : null;
    fillRow($('now-row'), idx >= 0 ? programs[idx] : null);
    fillRow($('next-row'), next);

    // The rest of the coming eighteen hours, with a heading where the part of the day changes.
    const horizon = addHours(now.stamp, 18);
    const later = next ? programs.slice(nextIdx + 1).filter(p => p.start < horizon) : [];
    const key = JSON.stringify(later.map(p => [p.start, p.title, flags(p)]));
    if (key !== laterKey) {
      laterKey = key;
      buildLater(later, next, now.date);
    }

    // TONIGHT: what is still to come this evening, one programme at a time with its write-up.
    const tonight = programs.filter(p => p.start > now.stamp &&
      p.start >= `${now.date} 18:00:00` && p.start < `${addHours(now.date + ' 00:00:00', 27)}`);
    const tKey = JSON.stringify(tonight.map(p => p.start));
    if (tKey !== tonightKey) {
      tonightKey = tKey;
      tonightList = tonight;
      tonightIdx = 0;
      showTonight(0);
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

  function buildLater(later, next, today) {
    const track = $('later-track');
    track.textContent = '';
    const block = el('div', 'lblock');
    let part = next ? partOfDay(next, today) : '';
    for (const p of later) {
      const pp = partOfDay(p, today);
      if (pp !== part) {
        const head = el('div', 'lhead');
        head.appendChild(el('span', null, pp));
        block.appendChild(head);
        part = pp;
      }
      const row = el('div', 'lrow');
      row.append(el('span', 'tm', fmtTime(p.start)), el('span', 'ttl'), el('span', 'rt', flags(p)));
      block.appendChild(row);
    }
    track.appendChild(block);
    block.querySelectorAll('.lrow .ttl').forEach((t, i) => setFitted(t, later[i].title));
    // a second copy after a gap, so the roll can loop without a jump
    loop = 0;
    rollPos = 0;
    if (block.offsetHeight > $('later').clientHeight) {
      block.style.paddingBottom = $('later').clientHeight * 0.35 + 'px';
      const copy = block.cloneNode(true);
      copy.setAttribute('aria-hidden', 'true');
      track.appendChild(copy);
      loop = block.offsetHeight;
    }
    track.style.transform = 'translateY(0)';
  }

  // Roll the list up continuously: about one row every two and a half seconds.
  let loop = 0, rollPos = 0, lastT = 0;
  function roll(t) {
    const dt = lastT ? Math.min(100, t - lastT) / 1000 : 0;
    lastT = t;
    if (loop) {
      const rowPx = $('stage').clientHeight * 0.049;
      rollPos = (rollPos + dt * rowPx / 2.5) % loop;
      $('later-track').style.transform = `translateY(${-rollPos}px)`;
    }
    requestAnimationFrame(roll);
  }
  // keep the loop length right when the page is resized
  function remeasureLater() {
    const blocks = $('later-track').children;
    if (blocks.length < 2) return;
    const frac = loop ? rollPos / loop : 0;
    blocks[0].style.paddingBottom = blocks[1].style.paddingBottom = $('later').clientHeight * 0.35 + 'px';
    loop = blocks[0].offsetHeight;
    rollPos = frac * loop;
  }

  function fade(node, put) {
    node.style.opacity = '0';
    setTimeout(() => { put(); node.style.opacity = '1'; }, 500);
  }

  function showTonight(step) {
    const box = $('tonight');
    const put = () => {
      const p = tonightList[tonightIdx];
      box.style.visibility = p ? '' : 'hidden';
      if (!p) return;
      box.querySelector('.tm').textContent = fmtTime(p.start);
      setFitted(box.querySelector('.ttl'), p.title);
      box.querySelector('.syn').textContent = p.desc;
    };
    if (!step) return put();
    if (tonightList.length < 2) return;
    tonightIdx = (tonightIdx + step) % tonightList.length;
    fade(box, put);
  }

  /* ---------- the promo panel: Nine's flagship shows on the coming nights ----------
     shows-nine.json is 9now's shows and their 16:9 key art, refreshed by the "Update headlines"
     GitHub Action. A flagship here is a show that fills prime time this week and has key art on
     9now; each is promoted at its next airing after tonight. With no key art at all the panel
     falls back to titles and write-ups, as the original did for a show without a picture. */
  const PRIME = ['19:00', '21:30'];
  const NOT_PROMOTED = /news|^today|a current affair|^movie/i;
  let art = new Map();   // normalised title -> image URL
  const norm = t => t.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim().replace(/^the /, '');
  async function loadShows() {
    try {
      const j = await (await fetch('shows-nine.json', { cache: 'no-store' })).json();
      art = new Map((j.items || []).map(i => [norm(i.title), i.image]));
      promoKey = '';
      renderGuide();
    } catch (e) { /* the panel keeps to titles */ }
  }
  function flagships(now) {
    const prime = programs.filter(p => {
      const hm = p.start.slice(11, 16);
      return hm >= PRIME[0] && hm <= PRIME[1] && !NOT_PROMOTED.test(p.title);
    });
    const shows = new Map();   // title -> {slots, next}
    for (const p of prime) {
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
    const box = $('promo'), head = $('promo-h');
    const put = () => {
      const p = promoList[promoIdx];
      box.style.visibility = p ? '' : 'hidden';
      head.textContent = p ? `${fmtTime(p.start)} ${weekday(p.start)}` : '\u00a0';
      if (!p) return;
      const img = box.querySelector('img');
      box.classList.toggle('pic', !!p.image);
      if (p.image) { img.src = p.image; img.alt = p.title; } else img.removeAttribute('src');
      box.querySelector('.p-ttl').textContent = p.title;
      box.querySelector('.p-syn').textContent = p.desc;
    };
    if (!step) return put();
    if (promoList.length < 2) return;
    promoIdx = (promoIdx + step) % promoList.length;
    head.style.opacity = '0';
    setTimeout(() => { head.style.opacity = '1'; }, 500);
    fade(box, put);
  }

  /* ---------- tomorrow's weather: one city at a time, with a symbol ---------- */
  let weather = [], wxIdx = 0;
  const wxKind = c => c <= 1 ? 'sun' : c === 2 ? 'part' : c === 3 ? 'cloud' : c <= 48 ? 'fog'
    : c <= 67 || (c >= 80 && c <= 82) ? 'rain' : c <= 86 ? 'snow' : 'storm';
  const CLOUD = (fill, dx = 0, dy = 0) =>
    `<path transform="translate(${dx} ${dy})" fill="${fill}" d="M12 30a7 7 0 0 1 1-13.9A9 9 0 0 1 30 13a7 7 0 0 1 6 11 6 6 0 0 1-2 6z"/>`;
  // the sun's rays on air are small pale triangles pointing outward
  const SUN = (cx, cy, r) => {
    let rays = '';
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6, c = Math.cos(a), s = Math.sin(a), w = 0.17;
      const p = (rad, ang) => `${(cx + Math.cos(ang) * rad).toFixed(2)},${(cy + Math.sin(ang) * rad).toFixed(2)}`;
      rays += `<polygon points="${p(r + 2, a - w)} ${p(r + 2, a + w)} ${p(r + 6.5, a)}"/>`;
    }
    return `<g fill="#fff4c8">${rays}</g><circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#wxsun)"/>`;
  };
  function wxIcon(kind) {
    const defs = '<defs><radialGradient id="wxsun" cx=".4" cy=".35" r=".7"><stop offset="0" stop-color="#fff3a0"/>' +
      '<stop offset=".6" stop-color="#ffd21a"/><stop offset="1" stop-color="#f0a000"/></radialGradient></defs>';
    const drops = col => [12, 20, 28].map(x => `<line x1="${x}" y1="33" x2="${x - 3}" y2="40" stroke="${col}" stroke-width="2.2" stroke-linecap="round"/>`).join('');
    const body = {
      sun: SUN(22, 22, 9),
      part: SUN(27, 16, 7) + CLOUD('#e9e9e9', -2, 6),
      cloud: CLOUD('#9a9a9a', 3, -3) + CLOUD('#e6e6e6', -2, 4),
      fog: CLOUD('#bdbdbd', 0, -2) + '<g stroke="#d6d6d6" stroke-width="2.2" stroke-linecap="round"><line x1="8" y1="34" x2="36" y2="34"/><line x1="11" y1="39" x2="33" y2="39"/></g>',
      rain: CLOUD('#b8b8b8', 0, -3) + drops('#7fc4ff'),
      snow: CLOUD('#c8c8c8', 0, -3) + [12, 20, 28].map(x => `<circle cx="${x - 1}" cy="37" r="1.9" fill="#fff"/>`).join(''),
      storm: CLOUD('#8f8f8f', 0, -3) + '<path d="M22 28l-5 8h5l-3 7 9-10h-5l3-5z" fill="#ffd21a"/>'
    }[kind];
    return `<svg viewBox="0 0 44 44" xmlns="http://www.w3.org/2000/svg">${defs}${body}</svg>`;
  }

  async function loadWeather() {
    try {
      const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + CITIES.map(c => c[1]).join(',') +
        '&longitude=' + CITIES.map(c => c[2]).join(',') +
        '&daily=weather_code,temperature_2m_max,temperature_2m_min&forecast_days=2&timezone=auto';
      const j = await (await fetch(url)).json();
      weather = [].concat(j).map((w, i) => ({
        text: `${CITIES[i][0].toUpperCase()} ${Math.round(w.daily.temperature_2m_min[1])}-${Math.round(w.daily.temperature_2m_max[1])}`,
        icon: wxIcon(wxKind(w.daily.weather_code[1]))
      }));
      showWeather(0);
    } catch (e) { /* the line stays as it was */ }
  }
  function showWeather(step) {
    if (!weather.length) return;
    wxIdx = (wxIdx + step) % weather.length;
    const text = $('wx-text'), icon = $('wx-icon');
    const put = () => {
      text.textContent = weather[wxIdx].text;
      icon.innerHTML = weather[wxIdx].icon;
      text.style.opacity = icon.style.opacity = '1';
    };
    if (!step) return put();
    text.style.opacity = icon.style.opacity = '0';
    setTimeout(put, 400);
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
      hls.subtitleDisplay = false;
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
  window.addEventListener('resize', () => {
    document.querySelectorAll('.ttl, #news').forEach(fit);
    remeasureLater();
  });
  // the fallback web font can arrive after the first layout
  if (document.fonts) document.fonts.ready.then(() => { laterKey = ''; renderGuide(); fit($('news')); });

  renderGuide();
  startVideo();
  requestAnimationFrame(roll);

  const refreshEpg = () => loadEpg().then(renderGuide).catch(e => console.warn('Guide data unavailable:', e));
  refreshEpg();
  loadWeather();
  loadCaptions();
  loadShows();

  setInterval(renderGuide, 5000);                 // clock, now/next roll-over
  setInterval(() => showTonight(1), 8000);
  setInterval(() => showPromo(1), 10000);
  setInterval(() => showWeather(1), 6000);
  setInterval(refreshEpg, 30 * 60 * 1000);
  setInterval(loadWeather, 30 * 60 * 1000);
  setInterval(loadCaptions, 30 * 60 * 1000);
  setInterval(loadShows, 6 * 60 * 60 * 1000);
})();
