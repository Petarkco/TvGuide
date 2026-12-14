(() => {
  'use strict';

  const TZ = 'Australia/Sydney';
  const EPG_URL = 'https://webepg.xyz/api/py/epg/channels/xmlepg_FTASYD/85459auepg-com-au?timezone=Australia%2FSydney';
  const STREAM_URL = 'https://i.mjh.nz/.r/10-nsw.m3u8';
  // alphabetical, as the original cycled them
  const CITIES = [
    ['Adelaide', -34.93, 138.60], ['Brisbane', -27.47, 153.03], ['Canberra', -35.28, 149.13],
    ['Darwin', -12.46, 130.84], ['Hobart', -42.88, 147.33], ['Melbourne', -37.81, 144.96],
    ['Perth', -31.95, 115.86], ['Sydney', -33.87, 151.21]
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
      timeZone: TZ, hourCycle: 'h23', weekday: 'long', month: 'short',
      year: 'numeric', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'
    }).formatToParts(d).forEach(x => { p[x.type] = x.value; });
    const mm = String(new Intl.DateTimeFormat('en-AU', { timeZone: TZ, month: '2-digit' }).format(d));
    p.date = `${p.year}-${mm}-${p.day}`;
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
  function weekdayOf(date) {
    return new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', weekday: 'long' }).format(new Date(date + 'T12:00:00Z'));
  }

  // Squeeze a line horizontally so long titles still fit; shorten with an ellipsis if that is not enough.
  const MIN_SQUEEZE = 0.72;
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
  function fit(container) {
    const inner = container.firstElementChild;
    if (!inner) return;
    inner.style.transform = '';
    const avail = container.clientWidth, need = inner.scrollWidth;
    if (need > avail && avail > 0) inner.style.transform = `scaleX(${Math.max(MIN_SQUEEZE, avail / need)})`;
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
        rating: p.rating && p.rating !== 'N/A' ? p.rating.replace(/\s*15\+$/, '') : ''
      }))
      .sort((a, b) => a.start < b.start ? -1 : a.start > b.start ? 1 : 0);
    // Back-to-back listings of the same show (split sessions, repeats, past-midnight halves) become one entry.
    const merged = [];
    for (const p of all) {
      const last = merged[merged.length - 1];
      const joins = last && last.title === p.title &&
        (p.start <= last.end || (last.end.endsWith('23:59:59') && p.start.endsWith('00:00:00')));
      if (joins) { if (p.end > last.end) last.end = p.end; }
      else if (!last || p.start !== last.start) merged.push({ ...p });
    }
    programs = merged;
  }

  const partOf = stamp => {
    const h = +stamp.slice(11, 13);
    return h < 5 ? 'OVERNIGHT' : h < 12 ? 'MORNING' : h < 18 ? 'AFTERNOON' : 'TONIGHT';
  };

  let listKey = '', nowP = null, nextP = null, laterP = null, tonight = [];

  function renderGuide() {
    const now = sydneyParts();
    $('date').textContent = `${now.weekday} ${now.day}. ${now.month}`.toUpperCase().replace(/\.$/, '');
    const h = +now.hour;
    $('clock').textContent = `${h % 12 || 12}:${now.minute} ${h < 12 ? 'AM' : 'PM'}`;
    if (!programs.length) return;

    const idx = programs.findIndex(p => p.start <= now.stamp && now.stamp < p.end);
    const from = idx >= 0 ? idx : Math.max(0, programs.findIndex(p => p.start > now.stamp));
    nowP = idx >= 0 ? programs[idx] : null;
    nextP = programs[idx >= 0 ? idx + 1 : from] || null;
    laterP = programs[idx >= 0 ? idx + 2 : from + 1] || null;

    // tonight's line-up feeds the promo tile
    tonight = programs.filter(p => p.start >= `${now.date} 18:00:00` && p.start <= `${now.date} 22:30:00` && p.start > now.stamp);

    // The scrolling list: 24 hours from the first programme shown, with a heading at each change of
    // daypart. Counted from that programme's start, not the clock, so tomorrow's showing in the same
    // slot is left off and the loop doesn't put the same programme either side of the join.
    const horizon = addHours((programs[from] || { start: now.stamp }).start, 24);
    const rows = [];
    let part = '';
    for (const p of programs.slice(from)) {
      if (p.start >= horizon) break;
      const here = p.start.slice(0, 10) === now.date ? partOf(p.start) : `${weekdayOf(p.start.slice(0, 10)).toUpperCase()} ${partOf(p.start)}`;
      if (here !== part && rows.length) rows.push({ head: here });
      part = here;
      rows.push({ p });
    }
    const key = JSON.stringify(rows);
    if (key === listKey) return;
    listKey = key;
    const track = $('list-track');
    track.textContent = '';
    const build = () => {
      const half = el('div');
      for (const r of rows) {
        if (r.head) { half.appendChild(el('div', 'lhead', r.head)); continue; }
        const row = el('div', 'lrow');
        row.append(el('span', 'tm', fmtTime(r.p.start)), el('span', 'ttl'), el('span', 'cls', r.p.rating));
        half.appendChild(row);
      }
      half.appendChild(el('div', 'lhead', ''));      // a blank line before the list comes round again
      return half;
    };
    track.append(build(), build());                  // two copies for a seamless loop
    const titles = track.querySelectorAll('.ttl');
    const flat = rows.filter(r => r.p);
    titles.forEach((t, i) => setFitted(t, flat[i % flat.length].p.title));
    paceList();
  }

  // Constant roll speed measured from the 2005 footage: about 2.7% of picture height per second.
  function paceList() {
    const stage = $('stage').getBoundingClientRect(), track = $('list-track');
    if (stage.height && track.scrollHeight) {
      track.style.animationDuration = Math.max(10, (track.scrollHeight / 2) / (stage.height * 0.027)) + 's';
    }
  }

  /* ---------- promo tile: tonight's programmes, one at a time ---------- */
  let promoIdx = -1;
  function stepPromo() {
    const box = $('promo-text');
    const list = tonight.length ? tonight : [nextP, laterP].filter(Boolean);
    if (!list.length) return;
    promoIdx = (promoIdx + 1) % list.length;
    const p = list[promoIdx];
    box.style.opacity = '0';
    setTimeout(() => {
      box.querySelector('b').textContent = p.title;
      // outside prime time the tile falls back to the next two programmes: label them NEXT and LATER
      const tag = tonight.length ? 'TONIGHT' : p === nextP ? 'NEXT' : 'LATER';
      box.querySelector('span').textContent = `${fmtTime(p.start).replace(':', '.')} ${tag}`;
      box.style.opacity = '1';
    }, 700);
  }

  /* ---------- bottom bar: date and city weather, then Now / Next / Later ---------- */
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

  let weather = [];
  async function loadWeather() {
    try {
      const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + CITIES.map(c => c[1]).join(',') +
        '&longitude=' + CITIES.map(c => c[2]).join(',') +
        '&daily=weather_code,temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=auto';
      const j = await (await fetch(url)).json();
      const first = !weather.length;
      weather = [].concat(j).map((w, i) => ({
        text: `${CITIES[i][0]}  ${Math.round(w.daily.temperature_2m_min[0])} - ${Math.round(w.daily.temperature_2m_max[0])}°C`,
        icon: `<svg viewBox="0 0 32 32" aria-hidden="true">${ICONS[wxKind(w.daily.weather_code[0])]}</svg>`
      }));
      if (first) showCity(0);
    } catch (e) { /* the bar shows the date alone */ }
  }
  function showCity(i) {
    const w = weather[i];
    if (!w) return;
    const text = $('wx-text');
    text.style.opacity = '0';
    setTimeout(() => {
      text.textContent = w.text;
      $('wx-icon').innerHTML = w.icon;   // built from the fixed drawings above, never from fetched text
      text.style.opacity = '1';
    }, i ? 350 : 0);
  }

  // One step every five seconds: each city in turn, then NOW, NEXT, LATER, then round again.
  let step = 0;
  function stepBar() {
    const cities = Math.max(weather.length, 1);
    step = (step + 1) % (cities + 3);
    const bar = $('bar');
    if (step < cities) {
      if (step === 0 && bar.classList.contains('show-nnl')) {   // back from Now / Next / Later: colour flash
        $('ident').classList.add('flash');
        setTimeout(() => $('ident').classList.remove('flash'), 5100);
        bar.classList.add('logo-in');                           // date and weather come back two seconds in
        setTimeout(() => bar.classList.remove('logo-in'), 2100);
      }
      bar.classList.remove('show-nnl');
      showCity(step);
      return;
    }
    const which = step - cities, p = [nowP, nextP, laterP][which];
    if (!p) { bar.classList.remove('show-nnl'); return; }
    const swap = () => {
      // big lettering; a longer word is narrowed so it still sits inside the disc
      const badge = $('badge'), word = el('span', null, ['NOW', 'NEXT', 'LATER'][which]);
      badge.textContent = '';
      badge.appendChild(word);
      const room = badge.clientWidth * 0.84;
      if (word.offsetWidth > room) word.style.transform = `scaleX(${room / word.offsetWidth})`;
      setFitted($('nnl-title'), p.title);
    };
    if (bar.classList.contains('show-nnl')) {
      swap();                                                   // a straight cut from one to the next
    } else {
      swap();
      bar.classList.add('show-nnl');
    }
  }

  /* ---------- left column: promo pictures ---------- */
  // As on the original: portraits for one promoted show at a time, each held eight seconds and cut to
  // the next, with the show's name in the grey box. Pictures come from promos/promos.json if the site
  // has one ([{ "title": "...", "images": ["promos/a.jpg", ...] }]); otherwise the hosts of Ten's
  // flagship shows are looked up on TVmaze, the ones in this week's guide first.
  const PROMO_HOLD = 8000, PROMO_SHOWS = 6, PROMO_PICS = 6;
  // Pinned to TVmaze show ids, since a title search finds the US and UK versions of the same format.
  // `hosts` (optional) names the people to show, for when TVmaze's cast list gets it wrong.
  const FLAGSHIPS = [
    { title: 'The Cheap Seats', tvmaze: 56463 },
    { title: 'Have You Been Paying Attention?', tvmaze: 6527 },
    { title: 'MasterChef Australia', tvmaze: 3160 },
    { title: 'Deal Or No Deal', tvmaze: 72146 },
    { title: 'Millionaire Hot Seat', tvmaze: 87431 },
    { title: 'Australian Survivor', tvmaze: 6796 },
    { title: 'The Amazing Race Australia', tvmaze: 71233 },
    { title: 'Taskmaster Australia', tvmaze: 64522 },
    { title: 'Sam Pang Tonight', tvmaze: 82669 },
    { title: "Shaun Micallef's Parents' Evening", tvmaze: 94603 },
    { title: 'Big Brother Australia', tvmaze: 87106 }
  ];
  let promos = [], promoShow = 0, promoPic = -1, promosAsked = false;
  const plain = s => String(s).toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
  const getJson = url => fetch(url).then(r => r.ok ? r.json() : Promise.reject(new Error(r.status)));

  // TVmaze lists everyone who has ever fronted a show (Entertainment Tonight still carries Mary Hart),
  // so the cast is narrowed to the current hosts: nobody who has died, no off-screen voices, and where
  // TVmaze's editors have given some cast members a picture in the role, only those people, which
  // marks the current line-up (MasterChef: Allen, Yeow, Novelli, Levin, not the 2009 judges).
  function currentHosts(cast, names) {
    const seen = new Set();
    let hosts = cast.filter(c => c.person && !seen.has(c.person.id) && seen.add(c.person.id));
    if (names) return hosts.filter(c => names.some(n => plain(n) === plain(c.person.name)));
    hosts = hosts.filter(c => !c.person.deathday && !c.voice &&
      !/narrat|voice/i.test((c.character && c.character.name) || ''));
    const inRole = hosts.filter(c => c.character && c.character.image);
    return inRole.length ? inRole : hosts;
  }

  async function hostPortraits(show) {
    const key = 'ten-hosts:' + show.tvmaze;
    try { const hit = sessionStorage.getItem(key); if (hit) return JSON.parse(hit); } catch (e) { /* no storage */ }
    const pics = [];
    const cast = await getJson(`https://api.tvmaze.com/shows/${show.tvmaze}/cast`);
    for (const c of currentHosts(cast, show.hosts)) {
      const img = (c.character && c.character.image) || c.person.image;
      const url = img && (img.original || img.medium);
      if (url && /^https:\/\/static\.tvmaze\.com\//.test(url) && !pics.includes(url)) pics.push(url);
      if (pics.length >= PROMO_PICS) break;
    }
    try { sessionStorage.setItem(key, JSON.stringify(pics)); } catch (e) { /* no storage */ }
    return pics;
  }

  async function loadPromos() {
    if (promosAsked || !programs.length) return;
    promosAsked = true;
    try {
      const own = await getJson('promos/promos.json');
      promos = own.filter(p => p && p.title && Array.isArray(p.images) && p.images.length)
        .map(p => ({ title: String(p.title), images: p.images.map(String) }));
    } catch (e) { /* no pictures supplied with the site */ }
    if (!promos.length) {
      // flagships in the guide come first, soonest first; the rest follow in list order
      const now = sydneyParts().stamp;
      const airs = f => (programs.find(p => p.end > now && plain(p.title) === plain(f.title)) || {}).start || '~';
      const order = FLAGSHIPS.map((f, i) => ({ f, i, at: airs(f) }))
        .sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : a.i - b.i);
      for (const { f } of order) {
        try {
          const images = await hostPortraits(f);
          if (images.length) promos.push({ title: f.title, images });
        } catch (e) { break; }                                  // the look-up is down: stop asking
        if (promos.length >= PROMO_SHOWS) break;
      }
    }
    if (promos.length) { stepPortrait(); setInterval(stepPortrait, PROMO_HOLD); }
  }

  function stepPortrait() {
    let show = promos[promoShow];
    if (++promoPic >= show.images.length) { promoPic = 0; promoShow = (promoShow + 1) % promos.length; show = promos[promoShow]; }
    const next = new Image();
    next.alt = '';
    next.onload = () => {                                       // a straight cut once the picture is ready
      $('portrait').replaceChildren(next);
      $('caption').firstElementChild.textContent = show.title;
    };
    next.src = show.images[promoPic];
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
  // The logo file supplied with the site goes in the bottom bar: in plain white, and in colour for the flash.
  fetch('NetworkTen.svg').then(r => r.ok ? r.text() : Promise.reject()).then(text => {
    const svg = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
    if (svg.nodeName !== 'svg') return;
    svg.querySelectorAll('script, foreignObject').forEach(n => n.remove());
    svg.removeAttribute('width'); svg.removeAttribute('height');
    const ident = $('ident');
    ident.textContent = '';
    for (const cls of ['logo-line', 'logo-full']) {
      const copy = document.importNode(svg, true);
      copy.setAttribute('class', cls);
      copy.setAttribute('aria-hidden', 'true');
      ident.appendChild(copy);
    }
    const seed = el('i', 'seed');                               // the ring and disc the colour logo grows from
    seed.appendChild(el('b'));
    ident.appendChild(seed);
    ident.setAttribute('aria-label', 'Ten');
    // The white version: the file's outer disc is painted white and the disc inside it black, which
    // leaves a solid white ring; the lettering is solid white.
    const box = svg.viewBox.baseVal;
    let outer = null;
    ident.querySelectorAll('.logo-line path').forEach(p => {
      const b = p.getBBox();
      if (box && box.height && b.height < box.height * 0.5) { p.setAttribute('class', 'word'); return; }
      if (!outer || b.width > outer.getBBox().width) outer = p;
    });
    if (outer) outer.setAttribute('class', 'rim');
    // For checking the transition: ?logo=2.5 freezes it 2.5 seconds in.
    const at = parseFloat(new URLSearchParams(location.search).get('logo'));
    if (!isNaN(at)) {
      ident.style.setProperty('--flash-at', `-${at}s`);
      ident.style.setProperty('--flash-run', 'paused');
      ident.classList.add('flash');
      clearInterval(barTimer);
    }
  }).catch(() => { /* the bar keeps its plain text */ });

  const refit = () => { document.querySelectorAll('.ttl, #nnl-title').forEach(fit); paceList(); };
  window.addEventListener('resize', refit);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { listKey = ''; renderGuide(); });

  renderGuide();
  startVideo();

  const refreshEpg = () => loadEpg().then(() => { renderGuide(); if (promoIdx < 0) stepPromo(); loadPromos(); })
    .catch(e => console.warn('Guide data unavailable:', e));
  refreshEpg();
  loadWeather();

  setInterval(renderGuide, 5000);            // clock, now/next roll-over
  const barTimer = setInterval(stepBar, 5000);
  setInterval(stepPromo, 9000);
  setInterval(refreshEpg, 30 * 60 * 1000);
  setInterval(loadWeather, 30 * 60 * 1000);
})();
