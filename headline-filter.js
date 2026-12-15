/* Ticker headlines from the raw 7NEWS feed, for when a page has to read it through a relay.
 * headlines.json is already filtered this way by tools/update_headlines.py; keep the two
 * in step. tickerHeadlines(items) takes newest-first { title, link, pubDate? } and returns
 * up to 12 as news, then sport, then weather, leaving out what a news ticker would not run.
 */
(function () {
  const LIMIT = 12, SPORT_PLACES = 3, WEATHER_PLACES = 2;
  const MAX_AGE = 2 * 24 * 3600 * 1000;

  const NOT_TICKER = new RegExp(
    String.raw`^\W*(\w+\s)?moment\b` +
    String.raw`|(^|:\s*)(inside|watch|revealed|what to know|how|why|here’s|here's|the \w+ for)\b` +
    String.raw`|\b(you|your|you’re|you're)\b` +
    String.raw`|\?` +
    String.raw`|\bguide\b|\bbest time\b|\bworst to best\b|\bfind of a lifetime\b` +
    String.raw`|\bper cent off\b|%\s*off\b|\$\d[\d,]*\s*off\b|\bsale\b|\bshoppers\b`,
    'i');
  const OPEN = `'"‘“`, CLOSE = `'"’”`;
  const LEADING_QUOTE = new RegExp(`^[${OPEN}].+?[${CLOSE}]\\s*:`);
  const TRAILING_QUOTE = new RegExp(`:\\s*[${OPEN}].*[${CLOSE}]$`);
  const SECTIONS = ['news', 'politics', 'business', 'weather', 'sport'];
  const DEATH = /\b(dies|died|dead|death)\b/i;
  const WEATHER = new RegExp(
    String.raw`\b(weather|forecast|heatwave|swelters?|scorching|temperatures?|degrees?|\d+C` +
    String.raw`|storms?|thunderstorms?|rain|rainfall|hail|cyclone|snow)\b`, 'i');

  // The headline as a ticker would run it, or null if a ticker would not run it at all.
  function tickerTitle(title) {
    title = String(title || '').split(/\s+/).filter(Boolean).join(' ');
    if (LEADING_QUOTE.test(title)) return null;   // "'Felt a zap': Moment medic realised…"
    title = title.replace(TRAILING_QUOTE, '').trim();   // "…surge: 'Don't drain…'"
    return title && !NOT_TICKER.test(title) ? title : null;
  }

  // RSS gives "Tue, 15 Dec 2026 00:55:12 GMT"; rss2json gives "2026-12-15 00:55:12", in UTC.
  function published(pubDate) {
    if (!pubDate) return NaN;
    const s = String(pubDate).trim();
    return Date.parse(/^\d{4}-\d\d-\d\d \d/.test(s) ? s.replace(' ', 'T') + 'Z' : s);
  }

  window.tickerHeadlines = function (items) {
    const kept = [];
    for (const item of items || []) {
      const title = tickerTitle(item && item.title);
      const link = String((item && item.link) || '').trim();
      if (!title || !link.startsWith('https://7news.com.au/')) continue;
      const section = link.slice('https://7news.com.au/'.length).split('/')[0];
      if (!SECTIONS.includes(section) && !(section === 'entertainment' && DEATH.test(title))) continue;
      const when = published(item.pubDate);
      if (Date.now() - when > MAX_AGE) continue;   // NaN (no date) passes
      const kind = section === 'sport' ? 'sport'
        : (section === 'weather' && !link.includes('/earthquakes/')) || WEATHER.test(title) ? 'weather'
        : 'news';   // earthquakes are filed under weather but are news
      kept.push({ title, link, kind });
    }
    const of = k => kept.filter(i => i.kind === k);
    const weather = of('weather').slice(0, WEATHER_PLACES);
    let sport = of('sport').slice(0, SPORT_PLACES);
    const news = of('news').slice(0, LIMIT - sport.length - weather.length);
    sport = of('sport').slice(0, LIMIT - news.length - weather.length);   // spare places go to sport
    return [...news, ...sport, ...weather].map(({ title, link }) => ({ title, link }));
  };
})();
