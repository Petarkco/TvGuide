(() => {
  'use strict';

  /* ABC News Sport & Weather, as carried on Digital 44 in Sydney in 2008.
     A fixed cycle of 20-second pages, measured from the footage:
       news (three stories a page) · capitals weather · sport · Sydney three day · interactive promo (12 s + 8 s)
     Stories come from headlines-abc.json (ABC NSW and sport feeds, kept by tools/update_headlines.py);
     weather from Open-Meteo. Positions are pixels on the footage's 854 x 480 picture. */

  const TZ = 'Australia/Sydney';
  const PAGE_HOLD = 20000, STRIP_HOLD = 10000;
  // Sydney first, as the home city, then alphabetical: the order of both the table and the strip
  const CITIES = [
    ['Sydney', -33.87, 151.21], ['Adelaide', -34.93, 138.60], ['Brisbane', -27.47, 153.03],
    ['Canberra', -35.28, 149.13], ['Darwin', -12.46, 130.84], ['Hobart', -42.88, 147.33],
    ['Melbourne', -37.81, 144.96], ['Perth', -31.95, 115.86]
  ];

  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const at = (node, left, top) => {
    if (left != null) node.style.left = left + 'px';
    if (top != null) node.style.top = top + 'px';
    return node;
  };

  /* ---------- scale the 854 x 480 picture to the window ---------- */
  function scale() {
    $('screen').style.setProperty('--k', Math.min(innerWidth / 854, innerHeight / 480));
  }

  /* ---------- background: blue with scattered pale squares ---------- */
  function background() {
    // a fixed seed, so the squares sit in the same places every time, as on air
    let s = 44;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    let rects = '';
    for (let i = 0; i < 110; i++) {
      // more towards the sides of the picture than the middle
      const u = rnd();
      const x = u < .5 ? Math.pow(u * 2, 1.6) * 430 : 854 - Math.pow((1 - u) * 2, 1.6) * 430;
      const y = rnd() * 480, w = 10 + rnd() * 26, h = w * (.75 + rnd() * .2);
      rects += `<rect x="${(x - w / 2).toFixed(1)}" y="${(y - h / 2).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="3" ` +
        `fill="#9cc6ff" opacity="${(.04 + rnd() * .12).toFixed(2)}"/>`;
    }
    $('bg').innerHTML = `<svg viewBox="0 0 854 480" preserveAspectRatio="none">
      <defs>
        <linearGradient id="g-bar" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stop-color="#ffc80a"/><stop offset=".5" stop-color="#f6b300"/><stop offset="1" stop-color="#e98f00"/></linearGradient>
        <linearGradient id="g-shine" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".35" stop-color="#fff" stop-opacity="0"/>
          <stop offset=".8" stop-color="#7a4a00" stop-opacity="0"/><stop offset="1" stop-color="#7a4a00" stop-opacity=".35"/></linearGradient>
        <linearGradient id="g-sq" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stop-color="#fff07a"/><stop offset=".5" stop-color="#ffcc0a"/><stop offset="1" stop-color="#c99300"/></linearGradient>
      </defs>${rects}</svg>`;
  }

  /* ---------- clock ---------- */
  function clock() {
    const p = {};
    new Intl.DateTimeFormat('en-AU', {
      timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true
    }).formatToParts(new Date()).forEach(x => { p[x.type] = x.value; });
    $('date').textContent = `${p.weekday} ${p.day} ${p.month}`.replace(/\./g, '');
    $('time').textContent = `${p.hour}:${p.minute} ${(p.dayPeriod || '').toLowerCase().replace(/\./g, '')}`;
  }

  /* ---------- left pillar: icon and name of the section ---------- */
  const ICONS = {
    news: `<svg viewBox="0 0 82 76" aria-hidden="true">
      <defs><radialGradient id="i-globe" cx=".38" cy=".32" r=".75">
        <stop offset="0" stop-color="#f4fbff"/><stop offset=".35" stop-color="#7fc0f0"/><stop offset=".75" stop-color="#1d5fb5"/><stop offset="1" stop-color="#0a2f78"/></radialGradient></defs>
      <circle cx="52" cy="44" r="24" fill="url(#i-globe)" stroke="#d6ecff" stroke-width="1.5"/>
      <path d="M38 34c4-3 9-2 11 1 2 2 0 5 3 7 3 1 6 0 7 3s-2 6-5 6c-3 1-4 4-7 4s-4-3-3-6c1-2-2-3-4-4s-5-3-4-6c0-2 1-4 2-5z" fill="#cfe6f7" opacity=".85"/>
      <path d="M60 28c3 0 6 2 7 4 1 3-2 4-4 3s-5-4-3-7z M64 52c2-1 5 0 5 2s-3 4-5 3-2-4 0-5z" fill="#cfe6f7" opacity=".7"/>
      <ellipse cx="45" cy="34" rx="9" ry="5" fill="#fff" opacity=".45"/>
      <g transform="rotate(-28 24 22)">
        <rect x="19" y="18" width="10" height="9" rx="1.5" fill="#d9a400" stroke="#8a6200" stroke-width=".8"/>
        <path d="M5 17l13 2v8l-15 2z" fill="#ffc90e" stroke="#b07a00" stroke-width=".8"/>
        <path d="M43 17l-13 2v8l15 2z" fill="#ffc90e" stroke="#b07a00" stroke-width=".8"/>
        <path d="M24 27v7" stroke="#b07a00" stroke-width="1.5"/>
      </g></svg>`,
    weather: `<svg viewBox="0 0 82 76" aria-hidden="true">
      <defs><radialGradient id="i-sun" cx=".4" cy=".35" r=".7"><stop offset="0" stop-color="#fff3a0"/><stop offset=".6" stop-color="#ffc31a"/><stop offset="1" stop-color="#ee8a00"/></radialGradient>
        <linearGradient id="i-cloud" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#9aa9b8"/></linearGradient></defs>
      <g stroke="#ffc31a" stroke-width="3" stroke-linecap="round">
        ${[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map(a => {
          const r = a * Math.PI / 180, x = Math.cos(r), y = Math.sin(r);
          return `<line x1="${(52 + x * 20).toFixed(1)}" y1="${(30 + y * 20).toFixed(1)}" x2="${(52 + x * 29).toFixed(1)}" y2="${(30 + y * 29).toFixed(1)}"/>`;
        }).join('')}</g>
      <circle cx="52" cy="30" r="16" fill="url(#i-sun)"/>
      <path d="M14 56a9 9 0 0 1 2-17 12 12 0 0 1 22-4 9 9 0 0 1 12 9 7 7 0 0 1-2 12z" fill="url(#i-cloud)" stroke="#6f8193" stroke-width="1"/>
      <g stroke="#b9d6f2" stroke-width="2" stroke-linecap="round"><line x1="20" y1="60" x2="17" y2="68"/><line x1="28" y1="60" x2="25" y2="68"/><line x1="36" y1="60" x2="33" y2="68"/></g></svg>`,
    sport: `<svg viewBox="0 0 82 76" aria-hidden="true">
      <defs><radialGradient id="i-ball" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#ffd28a"/><stop offset="1" stop-color="#e07a00"/></radialGradient>
        <linearGradient id="i-foot" x1="0" x2="1"><stop offset="0" stop-color="#ffb347"/><stop offset="1" stop-color="#c25a00"/></linearGradient></defs>
      <path d="M33 4v30" stroke="#e8e8e8" stroke-width="2.5"/><path d="M33 4l14 4-14 5z" fill="#ffa21a"/>
      <g transform="rotate(35 64 22)"><ellipse cx="64" cy="18" rx="10" ry="13" fill="#ffe680" fill-opacity=".35" stroke="#ffcc22" stroke-width="3.5"/>
        <rect x="62" y="31" width="4" height="15" rx="2" fill="#ffcc22"/></g>
      <g transform="rotate(-40 30 50)"><ellipse cx="30" cy="50" rx="18" ry="11" fill="url(#i-foot)" stroke="#8a3d00" stroke-width="1"/>
        <path d="M22 50h16" stroke="#fff" stroke-width="1.6"/><path d="M25 47v6M29 47v6M33 47v6" stroke="#fff" stroke-width="1.3"/></g>
      <circle cx="58" cy="53" r="14" fill="url(#i-ball)" stroke="#b55f00" stroke-width="1"/>
      <path d="M58 46l6 4-2 7h-8l-2-7z" fill="#d86a00"/></svg>`
  };
  const WORDS = { news: 'NEWS', weather: 'WEATHER', sport: 'SPORT' };

  let section = '';
  function setSection(s) {
    if (s === section) return;
    const first = !section;
    section = s;
    for (const [box, html] of [[$('icons'), ICONS[s]], [$('words'), null]]) {
      const old = [...box.children];
      const wrap = el('div');
      if (html) wrap.innerHTML = html;
      const fresh = html ? wrap.firstElementChild : el('div', null, WORDS[s]);
      if (!first) fresh.classList.add('out');
      box.appendChild(fresh);
      if (!first) {
        void fresh.offsetWidth;                       // let the browser see it hidden before it fades in
        fresh.classList.remove('out');
        old.forEach(o => { o.classList.add('out'); setTimeout(() => o.remove(), 1200); });
      } else {
        old.forEach(o => o.remove());
      }
    }
  }

  /* ---------- gold heading bar ---------- */
  // Box 580 x 22 at x 136; three yellow squares at the left end, two at the right, as on air.
  const sq = (x, y, w, h) => `<path d="M${x + 2} ${y}h${w - 2}l-2 ${h}h${-(w - 2)}z" fill="url(#g-sq)" stroke="#5a3e00" stroke-opacity=".7" stroke-width=".8"/>`;
  const BAR_SVG = `<svg viewBox="0 0 580 22" aria-hidden="true">
    <path d="M31 2H560l-4 19H25z" fill="url(#g-bar)"/><path d="M31 2H560l-4 19H25z" fill="url(#g-shine)"/>
    ${sq(14, 1, 10, 9)}${sq(0, 11, 10, 9)}${sq(10, 11, 10, 9)}${sq(561, 1, 13, 10)}${sq(567, 12, 13, 10)}</svg>`;
  function bar(top, text, center) {
    const b = el('div', 'bar' + (center ? ' center' : ''));
    b.style.top = top + 'px';
    b.innerHTML = BAR_SVG;
    b.appendChild(el('div', 'txt', text || ''));
    return b;
  }

  /* ---------- data ---------- */
  let news = [], sport = [];
  async function loadHeadlines() {
    try {
      const res = await fetch('headlines-abc.json', { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const items = ((await res.json()).items || []).filter(i => i && i.title)
        .map(i => ({ kind: String(i.kind), title: String(i.title), summary: String(i.summary || '') }));
      news = items.filter(i => i.kind === 'news');
      sport = items.filter(i => i.kind === 'sport');
    } catch (e) {
      console.warn('Headlines unavailable:', e);   // keep whatever was loaded last
    }
  }

  // Short forecast words in the Bureau's manner, from the WMO code, chance of rain and wind.
  function phrase(code, prob, wind) {
    const windy = wind >= 40;
    if (code >= 95) return prob < 40 ? 'Possible storm' : 'Storms';
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return prob < 40 ? 'Possible snow' : 'Snow';
    if (code >= 51) {
      if (prob < 30) return 'Possible shower';
      if (code >= 80) return windy ? 'Windy with showers' : 'Showers';
      if (code >= 61) return windy ? 'Windy with rain' : 'Rain';
      return 'Drizzle';
    }
    if (code >= 45) return 'Fog then sunny';
    if (windy) return 'Windy';
    return code === 3 ? 'Cloudy' : code === 2 ? 'Partly cloudy' : code === 1 ? 'Mostly sunny' : 'Sunny';
  }
  const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const point = deg => POINTS[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
  const WINDS = { N: 'Northerly', NE: 'North-easterly', E: 'Easterly', SE: 'South-easterly',
    S: 'Southerly', SW: 'South-westerly', W: 'Westerly', NW: 'North-westerly' };
  const weekday = date => new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', weekday: 'long' }).format(new Date(date + 'T12:00:00Z'));

  let capitals = [], threeDay = [];
  async function loadWeather() {
    try {
      const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + CITIES.map(c => c[1]).join(',') +
        '&longitude=' + CITIES.map(c => c[2]).join(',') +
        '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,' +
        'wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant' +
        '&hourly=relative_humidity_2m,wind_speed_10m,wind_direction_10m&forecast_days=3&timezone=auto';
      const res = await fetch(url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const all = [].concat(await res.json());
      const n = v => Math.round(Number(v) || 0);
      capitals = all.map((w, i) => {
        const d = w.daily;
        return { name: CITIES[i][0], min: n(d.temperature_2m_min[0]), max: n(d.temperature_2m_max[0]),
          text: phrase(d.weather_code[0], d.precipitation_probability_max[0] ?? 0, d.wind_speed_10m_max[0]) };
      });
      // Sydney's next three days, with humidity and wind at 9 am as on air
      const syd = all[0], d = syd.daily, h = syd.hourly;
      threeDay = d.time.slice(0, 3).map((date, i) => {
        const k = h.time.indexOf(date + 'T09:00');
        const words = phrase(d.weather_code[i], d.precipitation_probability_max[i] ?? 0, d.wind_speed_10m_max[i]);
        const dom = point(d.wind_direction_10m_dominant[i]);
        return {
          day: weekday(date), min: n(d.temperature_2m_min[i]), max: n(d.temperature_2m_max[i]),
          humidity: k >= 0 ? n(h.relative_humidity_2m[k]) : null,
          rain: n(d.precipitation_probability_max[i]),
          wind: k >= 0 ? n(h.wind_speed_10m[k]) : null, dir: k >= 0 ? point(h.wind_direction_10m[k]) : '',
          desc: `${words}. ${WINDS[dom]} winds up to ${n(d.wind_speed_10m_max[i])} km/h, gusting to ${n(d.wind_gusts_10m_max[i])} km/h.`
        };
      });
      showStrip();
    } catch (e) {
      console.warn('Weather unavailable:', e);
    }
  }

  /* ---------- bottom strip: four cities' maximums, swapping every ten seconds ---------- */
  const SLOTS = [[52, 129], [183, 129], [314, 120], [436, 140]];   // left edge and room, inside the box
  let stripGroup = 0;
  function showStrip() {
    const box = $('cities');
    box.textContent = '';
    if (!capitals.length) return;
    capitals.slice(stripGroup * 4, stripGroup * 4 + 4).forEach((c, i) => {
      const slot = el('div', 'city');
      slot.style.left = SLOTS[i][0] + 'px';
      slot.style.width = SLOTS[i][1] + 'px';
      const t = el('span', 't');
      t.appendChild(el('b', null, String(c.max)));
      slot.append(t, document.createTextNode(c.name));
      box.appendChild(slot);
    });
  }

  /* ---------- pages ---------- */
  const BAR_TOPS = [97, 190, 282];

  function storiesPage(stories) {
    const out = [];
    BAR_TOPS.forEach((top, i) => {
      const s = stories[i];
      out.push(bar(top, s ? s.title : ''));        // a page short of stories keeps its empty bars
      if (s) out.push(at(el('div', 'summary', s.summary), null, top + 22));
    });
    return out;
  }

  function tablePage() {
    const head = bar(97, '');
    head.classList.add('wx-head');
    [['City', 60], ['Min', 200], ['Max', 254], ['Forecast', 354]].forEach(([t, x]) => head.appendChild(at(el('span', null, t), x)));
    const rows = capitals.map((c, i) => {
      const row = at(el('div', 'wx-row'), null, i === 0 ? 128 : 172 + (i - 1) * 29.5);
      row.append(at(el('span', null, c.name), 195), at(el('span', 'n', String(c.min)), 332),
        at(el('span', 'n', String(c.max)), 390), at(el('span', null, c.text), 455));
      return row;
    });
    return [head, ...rows];
  }

  function threeDayPage() {
    const out = [bar(97, 'Sydney Three Day Weather', true)];
    threeDay.forEach((d, i) => {
      const col = at(el('div', 'day'), [172, 354, 533][i]);
      const line = (k, v, top) => {
        col.appendChild(at(el('span', 'k', k), null, top));
        if (v != null) col.appendChild(at(el('span', 'v', v), null, top));
      };
      col.appendChild(el('span', 'name', d.day));
      line('Min', String(d.min), 27);
      line('Max', String(d.max), 47);
      line('Humidity', d.humidity == null ? '' : d.humidity + '%', 68);
      line('Rain (prob.)', d.rain + '%', 89);
      line('Wind', d.wind == null ? '' : `${d.wind} Kph ${d.dir}`, 112);
      if (d.wind != null) col.appendChild(at(el('span', 'at', '@ 09:00'), null, 131));
      col.appendChild(el('div', 'desc', d.desc));
      out.push(col);
    });
    return out;
  }

  // The remote control and arrow of the interactive promo, drawn as on air.
  function remote() {
    const pad = [];
    [[632, 274, 1], [655, 274, 2], [678, 274, 3], [632, 292, 4], [655, 292, 5], [678, 292, 6],
      [632, 310, 7], [655, 310, 8], [678, 310, 9], [655, 328, 0]].forEach(([x, y, n]) => {
      pad.push(`<circle cx="${x}" cy="${y}" r="8" fill="#1b1b1b"/><text x="${x}" y="${y + 3.6}" font-size="10" fill="#fff" text-anchor="middle">${n}</text>`);
    });
    const svg = `<svg viewBox="0 0 854 480" aria-hidden="true">
      <defs><linearGradient id="r-body" x1="0" x2="1"><stop offset="0" stop-color="#c7ccd1"/><stop offset=".35" stop-color="#f1f3f5"/><stop offset="1" stop-color="#aab1b8"/></linearGradient>
        <linearGradient id="r-arrow" x1="0" x2="1"><stop offset="0" stop-color="#ffb000"/><stop offset="1" stop-color="#ff8a00"/></linearGradient></defs>
      <rect x="606" y="128" width="99" height="230" rx="16" fill="url(#r-body)" stroke="#7d858d"/>
      <circle cx="655" cy="176" r="31" fill="#222"/><circle cx="655" cy="176" r="13" fill="#3a3a3a" stroke="#999" stroke-width=".8"/>
      <text x="655" y="180" font-size="10" fill="#fff" text-anchor="middle">OK</text>
      <g fill="#ddd"><path d="M655 148l-5 6h10z"/><path d="M655 204l-5-6h10z"/><path d="M627 176l6-5v10z"/><path d="M683 176l-6-5v10z"/></g>
      <circle cx="627" cy="216" r="6" fill="#1b1b1b"/><circle cx="654" cy="222" r="6" fill="#1b1b1b"/><circle cx="681" cy="216" r="6" fill="#1b1b1b"/>
      <g font-size="6.5" fill="#222" text-anchor="middle"><text x="627" y="231">BACK</text><text x="654" y="237">TV</text><text x="681" y="231">TXT</text></g>
      <circle cx="626" cy="253" r="7" fill="#e3121b"/><circle cx="645" cy="253" r="7" fill="#2db92d"/>
      <circle cx="664" cy="253" r="7" fill="#f2d21b"/><circle cx="683" cy="253" r="7" fill="#2794e6"/>
      ${pad.join('')}
      <path d="M515.3 208.5L584.3 237.5L587.8 229.2L606 253L576.2 256.8L579.7 248.5L510.7 219.5z" fill="url(#r-arrow)" stroke="#b86400" stroke-width=".8"/></svg>`;
    const box = el('div', 'remote');
    box.innerHTML = svg;
    return box;
  }

  function promoPage(which) {
    const out = [bar(97, 'Interactive News Sport and Weather')];
    out[0].querySelector('.txt').style.fontWeight = '700';
    const para = (top, cls, parts) => {
      const p = at(el('div', 'promo ' + cls), null, top);
      for (const part of parts) {
        if (part === '\n') p.appendChild(el('br'));
        else if (part === 'MHP') p.appendChild(Object.assign(el('span', 'mhp'), { role: 'img', ariaLabel: 'MHP' }));
        else p.appendChild(document.createTextNode(part));
      }
      return p;
    };
    if (which === 1) {
      out.push(para(134, 'wide', ['A brand new Interactive version of this', '\n', 'channel is available NOW.']),
        para(194, '', ['If you have an Interactive set-', '\n', 'top box or TV press the red', '\n', 'button to access this exciting', '\n',
          'new service. Use the arrow and', '\n', 'OK/Enter buttons to select and', '\n', 'see just what you want.']),
        para(321, 'wide', ['Lots more stories in lots more detail -', '\n', 'you choose what you see']),
        remote());
    } else {
      out.push(para(156, 'wide', ['Any set-top box or TV capable of offering', '\n', 'Interactive Services', '\n', 'will have the ', 'MHP', ' logo on it']),
        para(240, 'wide', ['Contact your local television retailer for', '\n', 'information about getting an', '\n', 'Interactive ', 'MHP', ' set-top box or TV']));
      out.slice(1).forEach(p => { p.style.lineHeight = '21.5px'; });
    }
    return out;
  }

  // One time round the cycle, built afresh each time so new stories and forecasts are picked up.
  function cycle() {
    const pages = [];
    const chunk = list => { const c = []; for (let i = 0; i < list.length; i += 3) c.push(list.slice(i, i + 3)); return c; };
    chunk(news).forEach(s => pages.push({ section: 'news', hold: PAGE_HOLD, build: () => storiesPage(s) }));
    if (capitals.length) pages.push({ section: 'weather', hold: PAGE_HOLD, build: tablePage });
    chunk(sport).forEach(s => pages.push({ section: 'sport', hold: PAGE_HOLD, build: () => storiesPage(s) }));
    if (threeDay.length) pages.push({ section: 'weather', hold: PAGE_HOLD, build: threeDayPage });
    pages.push({ section: 'news', hold: 12000, build: () => promoPage(1) },
      { section: 'news', hold: 8000, build: () => promoPage(2) });
    return pages;
  }

  let queue = [], pageTimer = 0;
  function nextPage() {
    if (!queue.length) queue = cycle();
    const p = queue.shift();
    $('page').replaceChildren(...p.build());      // a straight cut, as on air
    setSection(p.section);
    pageTimer = setTimeout(nextPage, p.hold);
  }

  /* ---------- go ---------- */
  scale();
  addEventListener('resize', scale);
  background();
  clock();
  setInterval(clock, 1000);

  // For checking a page: ?page=3 holds the fourth page of the cycle.
  const hold = parseInt(new URLSearchParams(location.search).get('page'), 10);
  Promise.allSettled([loadHeadlines(), loadWeather()]).then(() => {
    if (!isNaN(hold)) {
      const pages = cycle(), p = pages[Math.min(Math.max(hold, 0), pages.length - 1)];
      $('page').replaceChildren(...p.build());
      setSection(p.section);
      return;
    }
    nextPage();
  });

  setInterval(() => { stripGroup = 1 - stripGroup; showStrip(); }, STRIP_HOLD);
  setInterval(loadHeadlines, 10 * 60 * 1000);
  setInterval(loadWeather, 30 * 60 * 1000);
})();
