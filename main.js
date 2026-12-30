'use strict';

const { ItemView, Plugin, PluginSettingTab, Setting, Notice, TFile, requestUrl, setIcon } = require('obsidian');

const VIEW_TYPE = 'fg-library-view';

const DEFAULT_CATEGORIES = [
  { name: 'Манга', typeValue: 'Comic', folder: 'Библиотека/Manga', contentType: 'comic' },
  { name: 'Аниме', typeValue: 'Anime', folder: 'Библиотека/Anime', contentType: 'anime' },
  { name: 'Фильмы', typeValue: 'Movie', folder: 'Библиотека/Movies', contentType: 'movie' },
  { name: 'Сериалы', typeValue: 'Series', folder: 'Библиотека/Series', contentType: 'series' },
  { name: 'Игры', typeValue: 'Game', folder: 'Библиотека/Games', contentType: 'game' },
  { name: 'Книги', typeValue: 'Book', folder: 'Библиотека/Books', contentType: 'book' },
  { name: 'Остальное', typeValue: 'Material', folder: 'Библиотека/Materials', contentType: 'manual' },
];

const CONTENT_TYPE_OPTIONS = [
  ['anime', 'Аниме (Shikimori / AniList)'],
  ['comic', 'Манга (Shikimori / AniList)'],
  ['movie', 'Фильмы (Cinemeta / IMDb)'],
  ['series', 'Сериалы (Cinemeta / IMDb)'],
  ['game', 'Игры (Steam Store)'],
  ['book', 'Книги (OpenLibrary / LibriVox)'],
  ['manual', 'Остальное (URL / вручную)'],
];

const DEFAULT_SETTINGS = {
  libraryFolder: 'Библиотека',
  coverProperty: 'Cover',
  localCovers: true,
  autoEnrichLinks: true,
  categories: DEFAULT_CATEGORIES,
  customCollections: [],
  universes: [],
  gridCols: 6,
};

function cloneCategories(list) {
  return list.map((c) => ({
    name: String(c.name || '').trim(),
    typeValue: String(c.typeValue || '').trim(),
    folder: String(c.folder || '').trim().replace(/\/+$/, ''),
    contentType: String(c.contentType || 'manual').trim(),
  }));
}

const STATUS_GROUPS = {
  active: new Set(['Смотрю', 'Читаю', 'Онгоинги', 'Пересматриваю', 'Перечитываю', 'Перепрохожу', 'Играю']),
  completed: new Set(['Просмотрено', 'Пройдено', 'Прочитано']),
  planned: new Set(['Запланировано', 'Хочу прочитать']),
  paused: new Set(['Отложено', 'На паузе']),
  dropped: new Set(['Брошено']),
  online: new Set(['Онлайн', 'Онлайн (плохие)']),
};

const ALL_STATUSES_BY_CAT = {
  Anime: ['Смотрю', 'Онгоинги', 'Пересматриваю', 'Запланировано', 'Просмотрено', 'Отложено', 'Брошено'],
  Comic: ['Читаю', 'Перечитываю', 'Запланировано', 'Прочитано', 'Отложено', 'Брошено'],
  Movie: ['Смотрю', 'Пересматриваю', 'Запланировано', 'Просмотрено', 'Отложено', 'Брошено'],
  Series: ['Смотрю', 'Онгоинги', 'Пересматриваю', 'Запланировано', 'Просмотрено', 'Отложено', 'Брошено'],
  Game: ['Играю', 'Перепрохожу', 'Запланировано', 'Пройдено', 'Онлайн', 'Онлайн (плохие)', 'Отложено', 'Брошено'],
  Book: ['Читаю', 'Перечитываю', 'Хочу прочитать', 'Запланировано', 'Прочитано', 'Отложено', 'Брошено'],
  Material: ['Читаю', 'Хочу прочитать', 'Запланировано', 'Прочитано', 'Просмотрено', 'Отложено', 'Брошено'],
};

const DEFAULT_COMPLETED_STATUS = {
  Anime: 'Просмотрено',
  Movie: 'Просмотрено',
  Series: 'Просмотрено',
  Game: 'Пройдено',
  Book: 'Прочитано',
  Comic: 'Прочитано',
  Material: 'Прочитано',
};

const REWATCH_LABEL_BY_CAT = {
  Anime: 'Пересмотры',
  Movie: 'Пересмотры',
  Series: 'Пересмотры',
  Book: 'Перечтения',
  Comic: 'Перечтения',
  Game: 'Перепрохождения',
  Material: 'Повторы',
};

function getRewatchLabel(typeValue) {
  return REWATCH_LABEL_BY_CAT[typeValue] || 'Повторы';
}

const NO_PROGRESS_TYPES = new Set(['Game', 'Movie', 'Material']);
const NO_PROGRESS_CONTENT_TYPES = new Set(['game', 'movie', 'manual']);

function supportsProgress(category) {
  if (!category) return true;
  return !NO_PROGRESS_TYPES.has(category.typeValue) && !NO_PROGRESS_CONTENT_TYPES.has(category.contentType);
}

const ACTIVE_GROUP_LABEL = {
  active: 'В процессе',
  completed: 'Завершено',
  planned: 'В планах',
  paused: 'Отложено',
  dropped: 'Брошено',
  online: 'Онлайн',
};

const GROUP_COLOR = {
  active: '#ec4899',
  completed: '#38bdf8',
  planned: '#8b5cf6',
  paused: '#818cf8',
  dropped: '#64748b',
  online: '#3b82f6',
};

const MONTHS_RU = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const PAGE_SIZE_GRID = 60;
const PAGE_SIZE_TABLE = 80;
const GRID_COLS_MIN = 2;
const GRID_COLS_MAX = 14;
const NOTES_HEADING = '## Личные заметки';

const GENRE_CANONICAL_MAP = {
  action: 'Экшен',
  drama: 'Драма',
  adventure: 'Приключения',
  comedy: 'Комедия',
  horror: 'Ужасы',
  thriller: 'Триллер',
  mystery: 'Тайна',
  fantasy: 'Фэнтези',
  'sci-fi': 'Фантастика',
  'science fiction': 'Фантастика',
  romance: 'Романтика',
  crime: 'Криминал',
  psychological: 'Психологическое',
  supernatural: 'Сверхъестественное',
  animation: 'Мультфильм',
  historical: 'Исторический',
  history: 'Исторический',
  family: 'Семейный',
  documentary: 'Документальный',
  music: 'Музыка',
  sports: 'Спорт',
  sport: 'Спорт',
  war: 'Военное',
  military: 'Военное',
  biography: 'Биография',
  'slice of life': 'Повседневность',
  school: 'Школа',
  mecha: 'Меха',
};

function canonicalizeGenre(g) {
  const s = String(g || '').trim();
  const mapped = GENRE_CANONICAL_MAP[s.toLowerCase()];
  return mapped || s;
}

function toArray(val) {
  if (val === undefined || val === null || val === '') return [];
  if (Array.isArray(val)) return val.map((v) => String(v).trim()).filter(Boolean);
  return [String(val).trim()].filter(Boolean);
}

function getStatusGroup(status) {
  const s = String(status || '').trim();
  for (const [group, set] of Object.entries(STATUS_GROUPS)) {
    if (set.has(s)) return group;
  }
  if (/смотр|чита|игра|прохож|онгоинг|пересматр/i.test(s)) return 'active';
  if (/просмотр|пройден|прочитан/i.test(s)) return 'completed';
  if (/заплан|хочу|ранний|вдохнов/i.test(s)) return 'planned';
  if (/онлайн/i.test(s)) return 'online';
  if (/брошен/i.test(s)) return 'dropped';
  if (/отложен|пауз/i.test(s)) return 'paused';
  return 'dropped';
}

function parseProgress(val) {
  const raw = val === undefined || val === null ? '' : String(val).trim();
  if (!raw) return { current: null, total: null, raw: '', pct: null };
  const m = raw.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  if (m) {
    const current = Number(m[1]);
    const total = Number(m[2]);
    return { current, total, raw: `${current}/${total}`, pct: total > 0 ? Math.min(100, Math.round((current / total) * 100)) : null };
  }
  const single = raw.match(/^(\d+(?:\.\d+)?)$/);
  if (single) {
    return { current: Number(single[1]), total: null, raw, pct: null };
  }
  return { current: null, total: null, raw, pct: null };
}

function parseSeasons(rawList) {
  const arr = toArray(rawList);
  const byNum = new Map();
  for (const entry of arr) {
    const s = String(entry || '').trim();
    if (!s) continue;
    const m = s.match(/^(?:S|Сезон\s*)?(\d+)\s*[:\-–]\s*(\d+)\s*\/\s*(\d+)$/i);
    if (m) {
      const season = Number(m[1]);
      const total = Math.max(0, Number(m[3]));
      const watched = Math.max(0, Math.min(total > 0 ? total : Infinity, Number(m[2])));
      if (season > 0) byNum.set(season, { season, watched, total });
      continue;
    }
    const m2 = s.match(/^(?:S|Сезон\s*)?(\d+)\s*[:\-–]\s*(\d+)$/i);
    if (m2) {
      const season = Number(m2[1]);
      const total = Math.max(0, Number(m2[2]));
      if (season > 0) byNum.set(season, { season, watched: 0, total });
    }
  }
  return [...byNum.values()].sort((a, b) => a.season - b.season);
}

function formatSeasons(seasons) {
  if (!Array.isArray(seasons)) return [];
  return [...seasons]
    .filter((s) => s && Number(s.season) > 0)
    .sort((a, b) => Number(a.season) - Number(b.season))
    .map((s) => {
      const season = Number(s.season);
      const total = Math.max(0, Number(s.total) || 0);
      const watched = Math.max(0, total > 0 ? Math.min(total, Number(s.watched) || 0) : (Number(s.watched) || 0));
      return `S${season}: ${watched}/${total}`;
    });
}

function mergeSeasons(existingRaw, fetchedSeasons) {
  const existing = parseSeasons(existingRaw);
  const map = new Map(existing.map((s) => [s.season, { ...s }]));
  for (const fs of (Array.isArray(fetchedSeasons) ? fetchedSeasons : [])) {
    const season = Number(fs?.season);
    if (!Number.isFinite(season) || season <= 0) continue;
    const fTotal = Math.max(0, Number(fs.total) || 0);
    const prev = map.get(season);
    if (prev) {
      const nextTotal = fTotal > prev.total ? fTotal : prev.total;
      const nextWatched = nextTotal > 0 ? Math.min(prev.watched, nextTotal) : prev.watched;
      map.set(season, { season, watched: nextWatched, total: nextTotal });
    } else {
      map.set(season, { season, watched: 0, total: fTotal });
    }
  }
  return [...map.values()].sort((a, b) => a.season - b.season);
}

function sumSeasonsProgress(seasons) {
  const list = Array.isArray(seasons) ? seasons : [];
  let watched = 0;
  let total = 0;
  let completedSeasons = 0;
  for (const s of list) {
    const t = Math.max(0, Number(s.total) || 0);
    const w = Math.max(0, t > 0 ? Math.min(t, Number(s.watched) || 0) : (Number(s.watched) || 0));
    watched += w;
    total += t;
    if (t > 0 && w >= t) completedSeasons += 1;
  }
  return { watched, total, completedSeasons, totalSeasons: list.length };
}

function scoreSearchMatch(query, result) {
  const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}\s]+/gu, ' ').replace(/\s+/g, ' ').trim();
  const q = norm(query);
  if (!q) return 0;
  const titles = [norm(result?.title), norm(result?.subtitle)].filter(Boolean);
  let best = 0;
  const words = q.split(' ').filter(Boolean);
  for (const t of titles) {
    if (t === q) best = Math.max(best, 100);
    else if (t.startsWith(q)) best = Math.max(best, 80);
    else if (words.length > 0 && words.every((w) => t.includes(w))) best = Math.max(best, 60);
    else if (t.includes(q)) best = Math.max(best, 40);
    else best = Math.max(best, 15);
  }
  const rating = Number(result?.rating);
  const ratingBonus = Number.isFinite(rating) && rating > 0 ? Math.min(9.99, rating) * 0.5 : 0;
  return best + ratingBonus;
}

function normalizeUniverseTitle(rawTitle) {
  let s = String(rawTitle || '').trim();
  if (!s) return '';
  s = s.replace(/\s*[—–\-:.]\s*(?:Глава|Часть|Том|Сезон|Part|Season|Arc)(?=\s|$|[0-9.:—–\-]).*$/i, '');
  s = s.replace(/\s*\(\s*(?:TV|ТВ|OVA|ONA|Movie|Фильм|Спецвыпуск|\d{4})\s*\)\s*$/i, '');
  s = s.replace(/\s+(?:Часть|Сезон|Part|Season|TV|ТВ)\s*\d+(?:\.\d+)?$/i, '');
  s = s.replace(/\s+(?:[2-9]|\d{2}|II|III|IV|V|VI|VII|VIII|IX|X)(?:\s*[.:—–\-]\s*.*)?$/i, '');
  return s.replace(/[\s.:—–\-]+$/, '').trim() || String(rawTitle || '').trim();
}

function splitUniverseEntries(universeName, libraryItems, savedEntries) {
  const cleanName = String(universeName || '').trim();
  const savedList = Array.isArray(savedEntries) ? savedEntries : [];
  const savedSourceIds = new Set(savedList.map((e) => String(e?.sourceId || '').trim()).filter(Boolean));
  const trackedByPath = new Map();
  for (const it of (Array.isArray(libraryItems) ? libraryItems : [])) {
    if (!it || !it.path) continue;
    const matchByName = Boolean(cleanName && it.universe === cleanName);
    const matchBySource = Boolean(it.sourceId && savedSourceIds.has(it.sourceId));
    if (matchByName || matchBySource) {
      trackedByPath.set(it.path, it);
    }
  }
  const trackedItems = [...trackedByPath.values()];
  const trackedSourceIds = new Set(trackedItems.map((i) => String(i.sourceId || '').trim()).filter(Boolean));
  const unselectedEntries = savedList.filter((e) => {
    const sid = String(e?.sourceId || '').trim();
    return !sid || !trackedSourceIds.has(sid);
  });
  return { trackedItems, unselectedEntries };
}

function parseDateValue(val) {
  if (!val) return { ts: 0, iso: '', label: '' };
  const s = String(val).trim();
  let m = s.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (m) {
    const iso = `${m[3]}-${m[2]}-${m[1]}`;
    return { ts: Date.parse(iso) || 0, iso, label: s };
  }
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) {
    const iso = `${m[1]}-${m[2]}-${m[3]}`;
    return { ts: Date.parse(s) || Date.parse(iso) || 0, iso, label: `${m[3]}.${m[2]}.${m[1]}` };
  }
  const ts = Date.parse(s);
  if (Number.isFinite(ts)) {
    const d = new Date(ts);
    const iso = d.toISOString().slice(0, 10);
    return { ts, iso, label: formatRuDate(iso) };
  }
  return { ts: 0, iso: '', label: s };
}

function formatRuDate(iso) {
  if (!iso || iso.length < 10) return iso || '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}.${m}.${y}`;
}

function todayIso() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function localIsoTimestamp(isoDate = '') {
  const today = todayIso();
  const d = isoDate || today;
  if (isoDate && isoDate !== today) return d;
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  return `${d}T${hh}:${mm}:${ss}`;
}

function parseExternalRatings(fm) {
  const list = [];
  const addNum = (label, rawVal, scale100 = false) => {
    if (rawVal === undefined || rawVal === null || rawVal === '') return;
    const n = Number(String(rawVal).replace(',', '.'));
    if (!Number.isFinite(n) || n <= 0) return;
    const norm = scale100 ? n / 10 : n;
    if (norm <= 0 || norm > 10.5) return;
    list.push({
      label,
      value: Math.round(norm * 10) / 10,
      display: scale100 ? `${Math.round(n)}%` : norm.toFixed(norm >= 10 ? 0 : 1),
    });
  };
  addNum('IMDb', fm['Rating IMDB']);
  addNum('Shikimori', fm['Rating Shikimori']);
  addNum('AniList', fm['Rating AniList']);
  addNum('MAL', fm['Rating MAL']);
  addNum('Metacritic', fm['Rating MC']);
  addNum('MC Users', fm['Rating MC Users']);
  addNum('Rotten Tomatoes', fm['Rating RT'], true);
  addNum('Steam', fm['Steam Positive'], true);

  const priority = ['IMDb', 'Shikimori', 'Metacritic', 'AniList', 'MAL', 'Steam', 'MC Users', 'Rotten Tomatoes'];
  let best = null;
  for (const label of priority) {
    const found = list.find((r) => r.label === label);
    if (found) {
      best = found;
      break;
    }
  }
  return { best: best ? best.value : null, bestLabel: best ? best.label : '', bestDisplay: best ? best.display : '', list };
}

function parseMyRating(val) {
  if (val === undefined || val === null || val === '') return null;
  const n = Number(String(val).replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 10) / 10;
}

function parseRewatches(val) {
  if (val === undefined || val === null || val === '') return 0;
  const n = Number(String(val).replace(',', '.').trim());
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.floor(n);
}

function getItemCompletionDates(item) {
  const out = [];
  if (item.finishedDate && item.finishedDate.iso) out.push({ ...item.finishedDate, isRewatch: false });
  for (const d of (item.rewatchDates || [])) {
    if (d && d.iso) out.push({ ...d, isRewatch: true });
  }
  return out;
}

function getItemEffectiveFinishedTs(item, targetYear = '') {
  let best = 0;
  for (const d of getItemCompletionDates(item)) {
    if (targetYear && !d.iso.startsWith(`${targetYear}-`)) continue;
    if (d.ts > best) best = d.ts;
  }
  return best;
}

function parseRuntimeMinutes(val) {
  if (val === undefined || val === null || val === '') return null;
  const n = Number(String(val).replace(/[^\d.]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function parsePlaytimeHours(fm) {
  const raw = fm['Playtime Steam'] ?? fm['Playtime'] ?? fm['Playtime Epic'];
  if (raw === undefined || raw === null || raw === '') return null;
  const s = String(raw).trim();
  const num = Number(s.replace(/[^\d.,]/g, '').replace(',', '.'));
  if (!Number.isFinite(num) || num <= 0) return null;
  if (/мин|min|\bm\b/i.test(s) && !/ч|h/i.test(s)) return Math.round((num / 60) * 10) / 10;
  return Math.round(num * 10) / 10;
}

function extractYoutubeId(url) {
  if (!url) return null;
  const s = String(url);
  let m = s.match(/youtube\.com\/watch\?[^#]*v=([A-Za-z0-9_-]{6,})/);
  if (m) return m[1];
  m = s.match(/youtu\.be\/([A-Za-z0-9_-]{6,})/);
  if (m) return m[1];
  m = s.match(/youtube\.com\/embed\/([A-Za-z0-9_-]{6,})/);
  if (m) return m[1];
  m = s.match(/youtube\.com\/shorts\/([A-Za-z0-9_-]{6,})/);
  if (m) return m[1];
  return null;
}

function splitFrontmatterAndBody(text) {
  const m = text.match(/^(---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$))([\s\S]*)$/);
  if (!m) return { fmRaw: '', body: text };
  return { fmRaw: m[1], body: m[2] };
}

function extractDescriptionFromBody(body) {
  if (!body) return '';
  const lines = body.split(/\r?\n/);
  const collected = [];
  let inQuote = false;
  for (const line of lines) {
    if (!inQuote) {
      if (/^>\s*\[!quote\][+-]?\s*(?:Описание)?/i.test(line)) {
        inQuote = true;
      }
      continue;
    }
    if (line.startsWith('>')) {
      collected.push(line.replace(/^>\s?/, ''));
    } else {
      break;
    }
  }
  return collected.join('\n').trim();
}

function extractPersonalNotes(body) {
  if (!body) return '';
  const re = new RegExp(`^${NOTES_HEADING}\\s*$\\r?\\n([\\s\\S]*?)(?=^##\\s|$(?!\\n))`, 'm');
  const m = body.match(re);
  return m ? m[1].trim() : '';
}

function replacePersonalNotes(body, newNotes) {
  const cleanNotes = newNotes.trim();
  const re = new RegExp(`\\r?\\n*${NOTES_HEADING}\\s*$\\r?\\n[\\s\\S]*?(?=^##\\s|(?![\\s\\S]))`, 'm');
  if (re.test(body)) {
    if (!cleanNotes) {
      return body.replace(re, '').trimEnd() + '\n';
    }
    return body.replace(re, `\n\n${NOTES_HEADING}\n\n${cleanNotes}\n`).trimStart();
  }
  if (!cleanNotes) return body;
  const trimmed = body.trimEnd();
  return `${trimmed}${trimmed ? '\n\n' : ''}${NOTES_HEADING}\n\n${cleanNotes}\n`;
}

function getHostnameLabel(url) {
  try {
    const h = new URL(url).hostname.replace(/^www\./, '');
    if (h.includes('shikimori')) return 'Shikimori';
    if (h.includes('kinopoisk')) return 'Кинопоиск';
    if (h.includes('steampowered')) return 'Steam';
    if (h.includes('anilist')) return 'AniList';
    if (h.includes('openlibrary')) return 'OpenLibrary';
    if (h.includes('imdb')) return 'IMDb';
    if (h.includes('mangadex')) return 'MangaDex';
    if (h.includes('ted.com')) return 'TED';
    if (h.includes('habr.com')) return 'Habr';
    return h;
  } catch {
    return 'Ссылка';
  }
}

function formatTotalHours(hours) {
  if (!hours || hours <= 0) return '0 ч';
  if (hours < 24) return `${Math.round(hours)} ч`;
  const days = Math.floor(hours / 24);
  const rem = Math.round(hours % 24);
  return `${days} д ${rem} ч`;
}

const FULL_MONTHS_RU = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь',
];

function pluralRu(n, one, few, many) {
  const abs = Math.abs(Math.trunc(n)) % 100;
  const last = abs % 10;
  if (abs >= 11 && abs <= 19) return many;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
}

const WRAPPED_SUPPORTED_TYPES = ['Anime', 'Comic', 'Movie', 'Series', 'Game', 'Book'];

const WRAPPED_CATEGORY_CONFIG = {
  Anime: {
    name: 'Аниме',
    fileSlug: 'Аниме',
    heroTitle: 'Твой аниме-год',
    emptyNoun: 'завершённых аниме',
    itemPlural: ['завершённый тайтл', 'завершённых тайтла', 'завершённых тайтлов'],
    shortPlural: ['тайтл', 'тайтла', 'тайтлов'],
    unitMode: 'episodes_hours',
    unitPlural: ['серия', 'серии', 'серий'],
    unitShort: 'сер.',
    timeLabel: 'проведено у экрана',
    creatorLabel: 'Любимая студия года',
    creatorShort: 'ТОП-СТУДИЯ',
    creatorsHeading: 'Топ студий года',
    archetypeRole: 'Твой архетип зрителя',
    rewatchGenitive: 'ПЕРЕСМОТРОВ',
    rewatchPlural: ['пересмотр', 'пересмотра', 'пересмотров'],
    rewatchCardTitle: 'Пересмотры за год',
    longestLabel: 'Самый длинный марафон',
    shortestLabel: 'Самый короткий тайтл',
    tile1Label: 'ЗАВЕРШЕНО ТАЙТЛОВ',
    tile2Label: 'ВРЕМЕНИ / СЕРИЙ',
    fallbackArchetype: ['«Универсальный зритель»', 'Ни один жанр не смог запереть тебя в рамки'],
  },
  Comic: {
    name: 'Манга',
    fileSlug: 'Манга',
    heroTitle: 'Твой манга-год',
    emptyNoun: 'прочитанной манги',
    itemPlural: ['прочитанный тайтл', 'прочитанных тайтла', 'прочитанных тайтлов'],
    shortPlural: ['тайтл', 'тайтла', 'тайтлов'],
    unitMode: 'chapters',
    unitPlural: ['глава', 'главы', 'глав'],
    unitShort: 'гл.',
    timeLabel: '',
    creatorLabel: 'Любимый автор года',
    creatorShort: 'ТОП-АВТОР',
    creatorsHeading: 'Топ авторов года',
    archetypeRole: 'Твой архетип читателя',
    rewatchGenitive: 'ПЕРЕЧТЕНИЙ',
    rewatchPlural: ['перечтение', 'перечтения', 'перечтений'],
    rewatchCardTitle: 'Перечтения за год',
    longestLabel: 'Самая длинная манга',
    shortestLabel: 'Самая короткая манга',
    tile1Label: 'ПРОЧИТАНО ТАЙТЛОВ',
    tile2Label: 'ПРОЧИТАНО ГЛАВ',
    fallbackArchetype: ['«Универсальный читатель»', 'Ты читал всё подряд и находил жемчужины везде'],
  },
  Movie: {
    name: 'Фильмы',
    fileSlug: 'Фильмы',
    heroTitle: 'Твой кино-год',
    emptyNoun: 'просмотренных фильмов',
    itemPlural: ['просмотренный фильм', 'просмотренных фильма', 'просмотренных фильмов'],
    shortPlural: ['фильм', 'фильма', 'фильмов'],
    unitMode: 'movie_hours',
    unitPlural: ['фильм', 'фильма', 'фильмов'],
    unitShort: 'мин',
    timeLabel: 'проведено в кино',
    creatorLabel: 'Любимый режиссёр года',
    creatorShort: 'РЕЖИССЁР ГОДА',
    creatorsHeading: 'Топ режиссёров года',
    archetypeRole: 'Твой архетип киномана',
    rewatchGenitive: 'ПЕРЕСМОТРОВ',
    rewatchPlural: ['пересмотр', 'пересмотра', 'пересмотров'],
    rewatchCardTitle: 'Пересмотры за год',
    longestLabel: 'Самый длинный фильм',
    shortestLabel: 'Самый короткий фильм',
    tile1Label: 'ПРОСМОТРЕНО ФИЛЬМОВ',
    tile2Label: 'ВРЕМЕНИ В КИНО',
    fallbackArchetype: ['«Универсальный киноман»', 'От блокбастеров до камерных драм — без границ'],
  },
  Series: {
    name: 'Сериалы',
    fileSlug: 'Сериалы',
    heroTitle: 'Твой сериальный год',
    emptyNoun: 'завершённых сериалов',
    itemPlural: ['завершённый сериал', 'завершённых сериала', 'завершённых сериалов'],
    shortPlural: ['сериал', 'сериала', 'сериалов'],
    unitMode: 'episodes_hours',
    unitPlural: ['серия', 'серии', 'серий'],
    unitShort: 'сер.',
    timeLabel: 'проведено за сезонами',
    creatorLabel: 'Любимый шоураннер года',
    creatorShort: 'ШОУРАННЕР',
    creatorsHeading: 'Топ создателей года',
    archetypeRole: 'Твой архетип зрителя',
    rewatchGenitive: 'ПЕРЕСМОТРОВ',
    rewatchPlural: ['пересмотр', 'пересмотра', 'пересмотров'],
    rewatchCardTitle: 'Пересмотры за год',
    longestLabel: 'Самый длинный сериал',
    shortestLabel: 'Самый короткий сериал',
    tile1Label: 'ЗАВЕРШЕНО СЕРИАЛОВ',
    tile2Label: 'ВРЕМЕНИ / СЕРИЙ',
    fallbackArchetype: ['«Универсальный зритель»', 'Ещё одна серия перед сном — и так весь год'],
  },
  Game: {
    name: 'Игры',
    fileSlug: 'Игры',
    heroTitle: 'Твой игровой год',
    emptyNoun: 'пройденных игр',
    itemPlural: ['игра за год', 'игры за год', 'игр за год'],
    shortPlural: ['игра', 'игры', 'игр'],
    unitMode: 'playtime',
    unitPlural: ['час', 'часа', 'часов'],
    unitShort: 'ч',
    timeLabel: 'проведено в играх',
    creatorLabel: 'Любимый разработчик года',
    creatorShort: 'РАЗРАБОТЧИК',
    creatorsHeading: 'Топ разработчиков',
    archetypeRole: 'Твой архетип игрока',
    rewatchGenitive: 'ПЕРЕПРОХОЖДЕНИЙ',
    rewatchPlural: ['перепрохождение', 'перепрохождения', 'перепрохождений'],
    rewatchCardTitle: 'Перепрохождения за год',
    longestLabel: 'Самое долгое прохождение',
    shortestLabel: 'Самая короткая игра',
    tile1Label: 'ИГР ЗА ГОД',
    tile2Label: 'ЧАСОВ В ИГРАХ',
    fallbackArchetype: ['«Универсальный игрок»', 'Ни один жанр не устоял перед твоим геймпадом'],
  },
  Book: {
    name: 'Книги',
    fileSlug: 'Книги',
    heroTitle: 'Твой книжный год',
    emptyNoun: 'прочитанных книг',
    itemPlural: ['прочитанная книга', 'прочитанные книги', 'прочитанных книг'],
    shortPlural: ['книга', 'книги', 'книг'],
    unitMode: 'pages',
    unitPlural: ['страница', 'страницы', 'страниц'],
    unitShort: 'стр.',
    timeLabel: '',
    creatorLabel: 'Любимый автор года',
    creatorShort: 'АВТОР ГОДА',
    creatorsHeading: 'Топ авторов года',
    archetypeRole: 'Твой архетип читателя',
    rewatchGenitive: 'ПЕРЕЧТЕНИЙ',
    rewatchPlural: ['перечтение', 'перечтения', 'перечтений'],
    rewatchCardTitle: 'Перечтения за год',
    longestLabel: 'Самая объёмная книга',
    shortestLabel: 'Самая короткая книга',
    tile1Label: 'ПРОЧИТАНО КНИГ',
    tile2Label: 'ПРОЧИТАНО СТРАНИЦ',
    fallbackArchetype: ['«Универсальный читатель»', 'Хорошая история важнее любого ярлыка на обложке'],
  },
};

function formatMinutesLabel(mins) {
  const m = Math.round(mins || 0);
  if (!m) return '';
  if (m < 60) return `${m} мин`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem ? `${h} ч ${rem} мин` : `${h} ч`;
}

function buildWrappedSummaryTiles(d) {
  const cfg = d.cfg || WRAPPED_CATEGORY_CONFIG[d.categoryType] || WRAPPED_CATEGORY_CONFIG.Anime;
  const tile1Val = d.avgMyRating !== null ? `${d.totalTitles}  ·  ★ ${d.avgMyRating.toFixed(1)}` : String(d.totalTitles);
  let tile2Val = '—';
  if (cfg.unitMode === 'episodes_hours') {
    if (d.totalHours > 0 && d.totalEpisodes > 0) tile2Val = `${formatTotalHours(d.totalHours)} · ${d.totalEpisodes} ${cfg.unitShort}`;
    else if (d.totalHours > 0) tile2Val = formatTotalHours(d.totalHours);
    else if (d.totalEpisodes > 0) tile2Val = `${d.totalEpisodes} ${cfg.unitShort}`;
  } else if (cfg.unitMode === 'movie_hours' || cfg.unitMode === 'playtime') {
    tile2Val = d.totalHours > 0 ? formatTotalHours(d.totalHours) : '—';
  } else if (cfg.unitMode === 'chapters' || cfg.unitMode === 'pages') {
    tile2Val = d.totalEpisodes > 0 ? `${d.totalEpisodes} ${cfg.unitShort}` : '—';
  }
  let tile3Lbl = 'ГЛАВНЫЙ ЖАНР';
  let tile3Val = d.topGenres[0]?.name || '';
  if (!tile3Val) {
    if (d.tensCount > 0) {
      tile3Lbl = 'ДЕСЯТОК ЗА ГОД';
      tile3Val = String(d.tensCount);
    } else if (d.avgMyRating !== null) {
      tile3Lbl = 'СРЕДНЯЯ ОЦЕНКА';
      tile3Val = `★ ${d.avgMyRating.toFixed(1)}`;
    } else {
      tile3Val = '—';
    }
  }
  return [
    { lbl: cfg.tile1Label, val: tile1Val, accent: '#c084fc' },
    { lbl: cfg.tile2Label, val: tile2Val, accent: '#38bdf8' },
    { lbl: tile3Lbl, val: tile3Val, accent: '#f472b6' },
    { lbl: cfg.creatorShort, val: d.topStudios[0]?.name || '—', accent: '#7dd3fc' },
  ];
}

function pickWrappedArchetype(topGenres, categoryType = 'Anime') {
  const cfg = WRAPPED_CATEGORY_CONFIG[categoryType] || WRAPPED_CATEGORY_CONFIG.Anime;
  const names = (topGenres || []).slice(0, 3).map((g) => g.name.toLowerCase());
  const hasAny = (list) => names.slice(0, 2).some((n) => list.some((k) => n === k || n.includes(k)));

  if (categoryType === 'Game') {
    if (hasAny(['visual novel', 'визуальн']) && hasAny(['adventure', 'приключ', 'romance', 'роман'])) {
      return { title: '«Искатель историй»', subtitle: 'Выборы, персонажи и эмоции цепляли тебя сильнее гринда' };
    }
    if (hasAny(['rhythm', 'ритм'])) {
      return { title: '«Мастер ритма»', subtitle: 'Точные попадания и саундтреки не давали отложить геймпад' };
    }
    if (hasAny(['indie', 'инди']) && hasAny(['adventure', 'приключ', 'casual', 'казуал'])) {
      return { title: '«Охотник за инди»', subtitle: 'Камерные идеи и авторский стиль ценились выше бюджета' };
    }
    if (hasAny(['rpg', 'ролев'])) {
      return { title: '«Герой прокачки»', subtitle: 'Квесты, билды и долгие вечера в других мирах' };
    }
    if (hasAny(['simulation', 'симулят'])) {
      return { title: '«Архитектор систем»', subtitle: 'Ты строил, планировал и оптимизировал всё вокруг' };
    }
    if (hasAny(['strategy', 'стратег'])) {
      return { title: '«Гранд-стратег»', subtitle: 'Холодный расчёт и победа на три хода вперёд' };
    }
    if (hasAny(['puzzle', 'головолом'])) {
      return { title: '«Взломщик загадок»', subtitle: 'Свежие идеи и точные решения — твоя стихия' };
    }
    if (hasAny(['action', 'экшен'])) {
      return { title: '«Покоритель боссов»', subtitle: 'Реакция, тайминги и драйв на каждом уровне' };
    }
    if (hasAny(['horror', 'ужас'])) {
      return { title: '«Любитель адреналина»', subtitle: 'Темнота, шорохи и ещё один шаг вглубь коридора' };
    }
  }

  if (hasAny(['комеди', 'comedy']) && hasAny(['романт', 'romance'])) {
    return { title: '«Романтик-комедиант»', subtitle: 'Тёплые чувства и хороший юмор — твоя главная формула года' };
  }
  if (hasAny(['комеди', 'comedy']) && hasAny(['школ', 'school'])) {
    return { title: '«Школьный сэмпай»', subtitle: 'Перемены, клубы и лёгкое настроение весь год' };
  }
  if (hasAny(['экшен', 'action']) && hasAny(['фэнтез', 'fantasy'])) {
    return { title: '«Охотник за приключениями»', subtitle: 'Магия, битвы и большие ставки держали тебя в тонусе' };
  }
  if (hasAny(['драм', 'drama']) && hasAny(['психолог', 'psychological', 'триллер', 'thriller'])) {
    return { title: '«Ночной философ»', subtitle: 'Ты выбирал истории, после которых хочется помолчать' };
  }
  if (hasAny(['криминал', 'crime']) && hasAny(['драм', 'drama', 'триллер', 'thriller'])) {
    return { title: '«Знаток нуара»', subtitle: 'Интриги, серые герои и напряжение до самых титров' };
  }
  if (hasAny(['ужас', 'horror'])) {
    return { title: '«Охотник за мурашками»', subtitle: 'Острые ощущения и нервные финалы явно тебя бодрили' };
  }
  if (hasAny(['мультфильм', 'animation', 'анимац'])) {
    return { title: '«Ценитель анимации»', subtitle: 'Живая картинка и сильная постановка радовали весь год' };
  }

  const singleRules = [
    [['комеди', 'comedy'], ['«Коллекционер улыбок»', 'Лёгкие шутки и абсурд спасали любой вечер']],
    [['романт', 'romance'], ['«Безнадёжный романтик»', 'Недосказанности, взгляды и красивые финалы']],
    [['экшен', 'action'], ['«Фанатик драйва»', 'Скорость, постановка сцен и чистый адреналин']],
    [['приключ', 'adventure'], ['«Искатель горизонтов»', 'Путешествия, открытия и живые маршруты']],
    [['фэнтез', 'fantasy'], ['«Путник других миров»', 'Порталы, магия и далёкие горизонты']],
    [['драм', 'drama'], ['«Ценитель эмоций»', 'Сильные характеры и честные переживания']],
    [['фантаст', 'sci-fi', 'science fiction'], ['«Хроникёр будущего»', 'Технологии, звёзды и смелые гипотезы']],
    [['школ', 'school'], ['«Вечный одноклассник»', 'Сакура, фестивали и тёплая ностальгия']],
    [['сёнен', 'shonen'], ['«Герой арки турнира»', 'Вера в друзей, рост над собой и эпичные камбэки']],
    [['триллер', 'thriller'], ['«Детектив до утра»', 'Интриги, твисты и ещё одна серия перед сном']],
    [['тайн', 'mystery', 'детектив'], ['«Мастер расследований»', 'Улики, догадки и неожиданные развязки']],
    [['криминал', 'crime'], ['«Теневой наблюдатель»', 'Жесткие сделки, аферы и большие ставки']],
    [['повседнев', 'slice of life'], ['«Мастер уюта»', 'Спокойные истории без лишней суеты']],
  ];
  const top1 = names[0] || '';
  for (const [keys, val] of singleRules) {
    if (top1 && keys.some((k) => top1 === k || top1.includes(k))) {
      return { title: val[0], subtitle: val[1] };
    }
  }
  return { title: cfg.fallbackArchetype[0], subtitle: cfg.fallbackArchetype[1] };
}

function computeWrappedData(allItems, { year = '', categoryType = 'Anime' } = {}) {
  const cfg = WRAPPED_CATEGORY_CONFIG[categoryType] || WRAPPED_CATEGORY_CONFIG.Anime;
  const safeItems = Array.isArray(allItems) ? allItems : [];
  const catItems = safeItems.filter((i) => i?.category?.typeValue === categoryType);

  const getWrappedDates = (item) => {
    const out = getItemCompletionDates(item);
    if (categoryType === 'Game' && item.statusGroup === 'online' && item.lastPlayedDate?.iso) {
      const y = item.lastPlayedDate.iso.slice(0, 4);
      if (!out.some((d) => d.iso?.startsWith(`${y}-`))) {
        out.push({ ...item.lastPlayedDate, isRewatch: false, isOnline: true });
      }
    }
    return out;
  };

  const yearSet = new Set();
  for (const item of catItems) {
    for (const d of getWrappedDates(item)) {
      const y = d.iso?.slice(0, 4);
      if (y && /^\d{4}$/.test(y)) yearSet.add(y);
    }
  }
  const currentYear = String(new Date().getFullYear());
  if (!yearSet.size) yearSet.add(currentYear);
  const availableYears = [...yearSet].sort((a, b) => b.localeCompare(a));
  const targetYear = year && /^\d{4}$/.test(String(year)) ? String(year) : availableYears[0];
  if (!availableYears.includes(targetYear)) {
    availableYears.push(targetYear);
    availableYears.sort((a, b) => b.localeCompare(a));
  }

  const yearPrefix = `${targetYear}-`;
  const completed = [];
  const entries = [];
  const months = Array.from({ length: 12 }, (_, idx) => ({
    monthIndex: idx,
    label: MONTHS_RU[idx],
    fullLabel: FULL_MONTHS_RU[idx],
    count: 0,
  }));

  let totalRuns = 0;
  let rewatchCount = 0;
  let totalEpisodes = 0;
  let totalHours = 0;
  let itemsWithHoursCount = 0;
  let itemsWithUnitsCount = 0;

  for (const item of catItems) {
    const dates = getWrappedDates(item).filter((d) => d.iso?.startsWith(yearPrefix));
    if (!dates.length) continue;
    dates.sort((a, b) => a.iso.localeCompare(b.iso));
    const runsInYear = dates.length;
    const rewatchRunsInYear = dates.filter((d) => d.isRewatch).length;
    const earliestIso = dates[0].iso;
    const latestIso = dates[dates.length - 1].iso;

    const runtime = item.runtime && item.runtime > 0 ? item.runtime : 0;
    const playtime = item.playtime && item.playtime > 0 ? item.playtime : 0;
    let rawEps = 0;
    let episodes = 0;
    let hours = 0;
    let lengthMetric = 0;

    if (cfg.unitMode === 'episodes_hours') {
      rawEps = (item.progress?.current && item.progress.current > 0)
        ? item.progress.current
        : (item.progress?.total && item.progress.total > 0 ? item.progress.total : 0);
      episodes = rawEps * runsInYear;
      hours = (runtime && rawEps) ? ((rawEps * runtime) / 60) * runsInYear : 0;
      lengthMetric = rawEps > 0 ? rawEps * (runtime || 24) : 0;
    } else if (cfg.unitMode === 'movie_hours') {
      hours = runtime ? (runtime / 60) * runsInYear : 0;
      lengthMetric = runtime;
    } else if (cfg.unitMode === 'playtime') {
      hours = playtime;
      lengthMetric = playtime;
    } else if (cfg.unitMode === 'chapters' || cfg.unitMode === 'pages') {
      rawEps = (item.progress?.current && item.progress.current > 0)
        ? item.progress.current
        : (item.progress?.total && item.progress.total > 0 ? item.progress.total : 0);
      episodes = rawEps * runsInYear;
      lengthMetric = rawEps;
    }

    if (hours > 0) itemsWithHoursCount += 1;
    if (episodes > 0) itemsWithUnitsCount += 1;

    totalRuns += runsInYear;
    rewatchCount += rewatchRunsInYear;
    totalEpisodes += episodes;
    totalHours += hours;

    for (const d of dates) {
      const mm = Number(d.iso.slice(5, 7));
      if (mm >= 1 && mm <= 12) months[mm - 1].count += 1;
    }

    const isFirstTimeInYear = dates.some((d) => !d.isRewatch);

    completed.push(item);
    entries.push({ item, earliestIso, latestIso, runsInYear, rewatchRunsInYear, isFirstTimeInYear, eps: rawEps, runtime, playtime, lengthMetric });
  }

  const totalTitles = completed.length;
  const rated = completed.filter((i) => i.myRating !== null && Number.isFinite(i.myRating));
  const avgMyRating = rated.length
    ? rated.reduce((s, i) => s + i.myRating, 0) / rated.length
    : null;

  const firstTimeCompleted = entries.filter((e) => e.isFirstTimeInYear).map((e) => e.item);
  const topPool = firstTimeCompleted.length ? firstTimeCompleted : completed;
  const hasExcludedRewatchesFromTop = firstTimeCompleted.length > 0 && rewatchCount > 0;
  const tensCount = topPool.filter((i) => i.myRating !== null && Number.isFinite(i.myRating) && i.myRating >= 10).length;

  const entryByPath = new Map(entries.map((e) => [e.item.path, e]));
  const topItems = [...topPool]
    .sort((a, b) => {
      const rA = a.myRating ?? -1;
      const rB = b.myRating ?? -1;
      if (rB !== rA) return rB - rA;
      const fA = a.favorite ? 1 : 0;
      const fB = b.favorite ? 1 : 0;
      if (fB !== fA) return fB - fA;
      const eA = a.externalRating ?? -1;
      const eB = b.externalRating ?? -1;
      if (eB !== eA) return eB - eA;
      const lA = entryByPath.get(a.path)?.latestIso || '';
      const lB = entryByPath.get(b.path)?.latestIso || '';
      return lB.localeCompare(lA);
    })
    .slice(0, 5);
  const top3 = topItems.slice(0, 3);

  let firstOfYear = null;
  let lastOfYear = null;
  if (entries.length) {
    const byEarliest = [...entries].sort((a, b) => a.earliestIso.localeCompare(b.earliestIso));
    const byLatest = [...entries].sort((a, b) => b.latestIso.localeCompare(a.latestIso));
    firstOfYear = { item: byEarliest[0].item, iso: byEarliest[0].earliestIso };
    if (byLatest[0].item.path !== firstOfYear.item.path || entries.length === 1) {
      lastOfYear = { item: byLatest[0].item, iso: byLatest[0].latestIso };
    } else if (byLatest.length > 1) {
      lastOfYear = { item: byLatest[1].item, iso: byLatest[1].latestIso };
    }
  }

  const genreCounts = new Map();
  for (const item of completed) {
    const uniq = new Set((item.genres || []).map(canonicalizeGenre).filter(Boolean));
    for (const g of uniq) genreCounts.set(g, (genreCounts.get(g) || 0) + 1);
  }
  const topGenres = [...genreCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ru'))
    .slice(0, 5)
    .map(([name, count]) => ({
      name,
      count,
      pct: totalTitles ? Math.round((count / totalTitles) * 100) : 0,
    }));
  const archetype = pickWrappedArchetype(topGenres, categoryType);

  const studioMap = new Map();
  for (const item of completed) {
    const uniqStudios = new Set((item.creators || []).map((c) => String(c || '').trim()).filter(Boolean));
    for (const name of uniqStudios) {
      if (!studioMap.has(name)) studioMap.set(name, { count: 0, ratingSum: 0, ratingCount: 0 });
      const st = studioMap.get(name);
      st.count += 1;
      if (item.myRating !== null && Number.isFinite(item.myRating)) {
        st.ratingSum += item.myRating;
        st.ratingCount += 1;
      }
    }
  }
  const topStudios = [...studioMap.entries()]
    .map(([name, st]) => ({
      name,
      count: st.count,
      avgRating: st.ratingCount ? st.ratingSum / st.ratingCount : null,
    }))
    .sort((a, b) => b.count - a.count || (b.avgRating ?? -1) - (a.avgRating ?? -1) || a.name.localeCompare(b.name, 'ru'))
    .slice(0, 5);

  let peakMonth = null;
  let activeMonthsCount = 0;
  let curStreak = 0;
  let maxStreak = 0;
  for (const m of months) {
    if (m.count > 0) {
      activeMonthsCount += 1;
      curStreak += 1;
      if (curStreak > maxStreak) maxStreak = curStreak;
      if (!peakMonth || m.count > peakMonth.count) peakMonth = m;
    } else {
      curStreak = 0;
    }
  }
  const quietMonthsCount = 12 - activeMonthsCount;

  const withBoth = completed
    .filter((i) => i.myRating !== null && Number.isFinite(i.myRating) && i.externalRating !== null && Number.isFinite(i.externalRating))
    .map((item) => ({
      item,
      my: item.myRating,
      ext: item.externalRating,
      diff: Math.round((item.myRating - item.externalRating) * 10) / 10,
    }));
  let underratedGem = null;
  let overhypedMiss = null;
  let avgDiff = 0;
  if (withBoth.length) {
    const byDiffDesc = [...withBoth].sort((a, b) => b.diff - a.diff);
    if (byDiffDesc[0].diff >= 0.5) underratedGem = byDiffDesc[0];
    const lowest = byDiffDesc[byDiffDesc.length - 1];
    if (lowest.diff <= -0.5) overhypedMiss = lowest;
    avgDiff = Math.round((withBoth.reduce((s, x) => s + x.diff, 0) / withBoth.length) * 10) / 10;
  }

  const withYear = completed.filter((i) => Number.isFinite(i.year));
  let oldestItem = null;
  let minYear = null;
  let newestYear = null;
  let freshCount = 0;
  let freshPct = 0;
  if (withYear.length) {
    const byYearAsc = [...withYear].sort((a, b) => a.year - b.year);
    oldestItem = byYearAsc[0];
    minYear = byYearAsc[0].year;
    newestYear = byYearAsc[byYearAsc.length - 1].year;
    freshCount = withYear.filter((i) => i.year >= Number(targetYear) - 1).length;
    freshPct = Math.round((freshCount / withYear.length) * 100);
  }

  const formatRecordLabel = (e) => {
    if (cfg.unitMode === 'episodes_hours') {
      const epsTxt = `${e.eps} ${pluralRu(e.eps, ...cfg.unitPlural)}`;
      const mins = e.runtime ? e.eps * e.runtime : 0;
      if (!mins) return epsTxt;
      return mins < 60 ? `${epsTxt} · ${formatMinutesLabel(mins)}` : `${epsTxt} · ${formatTotalHours(mins / 60)}`;
    }
    if (cfg.unitMode === 'movie_hours') return formatMinutesLabel(e.runtime);
    if (cfg.unitMode === 'playtime') {
      const p = e.playtime;
      return `${p >= 10 ? Math.round(p) : p.toFixed(1)} ч`;
    }
    return `${e.eps} ${pluralRu(e.eps, ...cfg.unitPlural)}`;
  };
  const withLength = entries
    .filter((e) => e.lengthMetric > 0)
    .map((e) => ({
      item: e.item,
      eps: e.eps,
      runtime: e.runtime,
      playtime: e.playtime,
      minutes: cfg.unitMode === 'episodes_hours' ? e.eps * (e.runtime || 24) : (cfg.unitMode === 'movie_hours' ? e.runtime : 0),
      hours: cfg.unitMode === 'playtime' ? e.playtime : (cfg.unitMode === 'movie_hours' ? e.runtime / 60 : (e.eps * (e.runtime || 24)) / 60),
      metric: e.lengthMetric,
      label: formatRecordLabel(e),
    }))
    .sort((a, b) => b.metric - a.metric || b.eps - a.eps);
  const longestItem = withLength.length ? withLength[0] : null;
  const shortestItem = withLength.length > 1 ? withLength[withLength.length - 1] : null;

  const droppedInYear = catItems.filter((i) => i.statusGroup === 'dropped' && (
    (i.dateAdded?.iso || '').startsWith(yearPrefix) ||
    (i.history || []).some((h) => (h.iso || '').startsWith(yearPrefix))
  ));
  const plannedAddedInYear = catItems.filter((i) => i.statusGroup === 'planned' && (i.dateAdded?.iso || '').startsWith(yearPrefix));
  const activeNowCount = catItems.filter((i) => i.statusGroup === 'active').length;
  const antiTop = [...rated]
    .filter((i) => i.myRating <= 5)
    .sort((a, b) => a.myRating - b.myRating || (b.externalRating ?? -1) - (a.externalRating ?? -1))
    .slice(0, 3);

  const onlineInYearCount = completed.filter((i) => i.statusGroup === 'online').length;

  return {
    year: targetYear,
    categoryType,
    cfg,
    availableYears,
    completed,
    totalTitles,
    onlineInYearCount,
    totalRuns,
    rewatchCount,
    totalEpisodes,
    totalUnits: totalEpisodes,
    totalHours,
    itemsWithHoursCount,
    itemsWithUnitsCount,
    rated,
    avgMyRating,
    tensCount,
    hasExcludedRewatchesFromTop,
    topItems,
    top3,
    firstOfYear,
    lastOfYear,
    topGenres,
    archetype,
    topStudios,
    months,
    peakMonth,
    activeMonthsCount,
    quietMonthsCount,
    maxStreak,
    withBothCount: withBoth.length,
    underratedGem,
    overhypedMiss,
    avgDiff,
    minYear,
    newestYear,
    oldestItem,
    freshCount,
    freshPct,
    longestItem,
    shortestItem,
    droppedInYear,
    plannedAddedInYear,
    activeNowCount,
    antiTop,
  };
}

function classifyHistoryText(text) {
  const rwMatch = text.match(/^(?:Пересмотры|Перечтения|Перепрохождения|Повторы):\s*(\d+)\s*→\s*(\d+)/i);
  if (rwMatch) {
    return Number(rwMatch[2]) > Number(rwMatch[1]) ? 'completed' : 'status';
  }
  if (/Оценка:/i.test(text) || /Любимое:/i.test(text)) return 'rating';
  if (/^Завершено(?:\s|\(|$)/i.test(text) || /→[^→]*(?:Просмотрено|Пройдено|Прочитано)/i.test(text)) return 'completed';
  return 'status';
}

function parseHistoryEntries(rawList) {
  const out = [];
  for (const line of toArray(rawList)) {
    const m = line.match(/^(\d{4}-\d{2}-\d{2}[^\s·]*)\s*·\s*(.+)$/);
    if (!m) continue;
    const d = parseDateValue(m[1]);
    const text = m[2].trim();
    out.push({ ts: d.ts, iso: d.iso, text, kind: classifyHistoryText(text) });
  }
  return out;
}

function formatDdMmYyyy(date = new Date()) {
  const d = String(date.getDate()).padStart(2, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const y = date.getFullYear();
  return `${d}.${m}.${y}`;
}

function sanitizeFileName(name) {
  const cleaned = String(name || '')
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/[\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/g, '')
    .trim();
  return (cleaned || 'Без названия').slice(0, 140).replace(/[. ]+$/g, '') || 'Без названия';
}

function decodeHtmlEntities(str) {
  if (!str) return '';
  return String(str)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n > 0 ? String.fromCodePoint(n) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const n = parseInt(hex, 16);
      return Number.isFinite(n) && n > 0 ? String.fromCodePoint(n) : '';
    });
}

function stripBbcodeAndHtml(str) {
  if (!str) return '';
  let s = String(str);
  // Shikimori BBCode: [spoiler]...[/spoiler] removed or unwrapped? Unwrap text, keep tags clean
  s = s.replace(/\[spoiler[^\]]*\]([\s\S]*?)\[\/spoiler\]/gi, '$1');
  // [character=123]Name[/character], [url=...]text[/url], [anime=...]Title[/anime], etc.
  s = s.replace(/\[(?:character|person|anime|manga|ranobe|url|b|i|u|s|size|color|quote|list|center|right|left|code)[^\]]*\]([\s\S]*?)\[\/(?:character|person|anime|manga|ranobe|url|b|i|u|s|size|color|quote|list|center|right|left|code)\]/gi, '$1');
  // Nested second pass for tags like [i][url=...]x[/url][/i]
  s = s.replace(/\[(?:character|person|anime|manga|ranobe|url|b|i|u|s|size|color|quote|list|center|right|left|code)[^\]]*\]([\s\S]*?)\[\/(?:character|person|anime|manga|ranobe|url|b|i|u|s|size|color|quote|list|center|right|left|code)\]/gi, '$1');
  s = s.replace(/\[\*\]/g, '— ');
  s = s.replace(/\[\/?[a-z]+(?:=[^\]]*)?\]/gi, '');
  // HTML breaks and paragraphs -> newlines
  s = s.replace(/<\s*br\s*\/?>/gi, '\n');
  s = s.replace(/<\s*\/?(?:p|div|li|h[1-6]|tr)\b[^>]*>/gi, '\n');
  s = s.replace(/<[^>]+>/g, '');
  s = decodeHtmlEntities(s);
  s = s.replace(/\r\n?/g, '\n');
  s = s.replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n');
  s = s.replace(/\n{3,}/g, '\n\n');
  return s.trim();
}

function detectUrlTarget(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!/^https?:\/\//i.test(s)) return null;
  let u;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  const h = u.hostname.replace(/^www\./i, '').toLowerCase();
  const path = u.pathname;

  if (h === 'shikimori.io' || h === 'shikimori.one') {
    const mA = path.match(/^\/animes\/[a-z]*(\d+)/i);
    if (mA) return { kind: 'shikimori-anime', contentType: 'anime', id: mA[1], url: s };
    const mM = path.match(/^\/mangas\/[a-z]*(\d+)/i);
    if (mM) return { kind: 'shikimori-manga', contentType: 'comic', id: mM[1], url: s };
  }
  if (h === 'store.steampowered.com') {
    const m = path.match(/\/app\/(\d+)/i);
    if (m) return { kind: 'steam', contentType: 'game', id: m[1], url: s };
  }
  if (h === 'imdb.com' || h.endsWith('.imdb.com')) {
    const m = path.match(/\/title\/(tt\d+)/i);
    if (m) return { kind: 'imdb', contentType: 'movie', id: m[1], url: s };
  }
  if (h === 'openlibrary.org') {
    const m = path.match(/^(\/works\/OL\w+)/i);
    if (m) return { kind: 'openlibrary', contentType: 'book', id: m[1], url: s };
  }
  if (h === 'anilist.co') {
    const mA = path.match(/^\/anime\/(\d+)/i);
    if (mA) return { kind: 'anilist-anime', contentType: 'anime', id: mA[1], url: s };
    const mM = path.match(/^\/manga\/(\d+)/i);
    if (mM) return { kind: 'anilist-manga', contentType: 'comic', id: mM[1], url: s };
  }
  if (extractYoutubeId(s)) {
    return { kind: 'youtube', contentType: 'manual', id: extractYoutubeId(s), url: s };
  }
  return { kind: 'generic', contentType: 'manual', id: '', url: s };
}

function safeYear(val) {
  if (val === undefined || val === null || val === '') return null;
  const m = String(val).match(/(18|19|20)\d{2}/);
  if (!m) return null;
  const n = Number(m[0]);
  return n >= 1800 && n < 2100 ? n : null;
}

function pickDefaultStatus(typeValue) {
  if (typeValue === 'Book' || typeValue === 'Material') return 'Хочу прочитать';
  return 'Запланировано';
}

function hasCyrillic(str) {
  return /[а-яё]/i.test(String(str || ''));
}

function detectImageExtension(buffer, contentType = '') {
  const ct = String(contentType || '').toLowerCase();
  const bytes = buffer ? new Uint8Array(buffer) : new Uint8Array(0);
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'webp';
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'gif';
  if (ct.includes('png')) return 'png';
  if (ct.includes('webp')) return 'webp';
  if (ct.includes('gif')) return 'gif';
  if (ct.includes('jpeg') || ct.includes('jpg')) return 'jpg';
  return '';
}

function isValidImageBuffer(buffer, contentType = '') {
  if (!buffer || buffer.byteLength <= 200) return false;
  const ct = String(contentType || '').toLowerCase();
  const ext = detectImageExtension(buffer, ct);
  if (!ext) return false;
  if (ct && !ct.startsWith('image/') && !ct.includes('octet-stream')) {
    // Allow only when magic bytes strictly match a real image format
    const bytes = new Uint8Array(buffer);
    const magic =
      (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) ||
      (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) ||
      (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57) ||
      (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46);
    if (!magic) return false;
  }
  return true;
}

function formatDescriptionCallout(description) {
  const clean = String(description || '').trim();
  if (!clean) return '';
  const quoted = clean.split(/\r?\n/).map((line) => (line.trim() ? `> ${line}` : '>')).join('\n');
  return `> [!quote]- Описание\n${quoted}`;
}

function upsertDescriptionInBody(body, newDescription, { allowReplaceNonRussian = false } = {}) {
  const clean = String(newDescription || '').trim();
  if (!clean) return { body: body || '', changed: false };
  const callout = formatDescriptionCallout(clean);
  const src = String(body || '');
  const lines = src.split(/\r?\n/);

  let start = -1;
  let end = -1;
  const existingLines = [];
  for (let i = 0; i < lines.length; i++) {
    if (start === -1) {
      if (/^>\s*\[!quote\][+-]?\s*(?:Описание)?\s*$/i.test(lines[i])) {
        start = i;
        end = i + 1;
      }
      continue;
    }
    if (lines[i].startsWith('>')) {
      existingLines.push(lines[i].replace(/^>\s?/, ''));
      end = i + 1;
    } else {
      break;
    }
  }

  if (start !== -1) {
    const existingText = existingLines.join('\n').trim();
    const shouldReplace =
      !existingText ||
      (allowReplaceNonRussian && !hasCyrillic(existingText) && hasCyrillic(clean));
    if (!shouldReplace) return { body: src, changed: false };
    const before = lines.slice(0, start);
    const after = lines.slice(end);
    const next = [...before, ...callout.split('\n'), ...after].join('\n');
    return { body: next, changed: true };
  }

  // Insert before ## Личные заметки if present, otherwise append
  const notesRe = new RegExp(`^${NOTES_HEADING}\\s*$`, 'm');
  const notesMatch = src.match(notesRe);
  if (notesMatch && notesMatch.index !== undefined) {
    const before = src.slice(0, notesMatch.index).trimEnd();
    const after = src.slice(notesMatch.index);
    const prefix = before ? `${before}\n\n` : '';
    return { body: `${prefix}${callout}\n\n${after}`, changed: true };
  }
  const trimmed = src.trimEnd();
  return { body: trimmed ? `${trimmed}\n\n${callout}\n` : `${callout}\n`, changed: true };
}

function extractMetaContent(html, attrName, attrVal) {
  const escaped = attrVal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re1 = new RegExp(`<meta[^>]+${attrName}=["']${escaped}["'][^>]+content=["']([^"']+)["']`, 'i');
  const re2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+${attrName}=["']${escaped}["']`, 'i');
  const m = html.match(re1) || html.match(re2);
  return m ? decodeHtmlEntities(m[1]).trim() : '';
}

function isEmptyFmVal(v) {
  if (v === undefined || v === null || v === '') return true;
  if (Array.isArray(v)) return v.filter((x) => x !== undefined && x !== null && String(x).trim() !== '').length === 0;
  return false;
}

const MetadataProviders = {
  async requestJson(url, opts = {}) {
    try {
      const res = await requestUrl({ url, throw: false, ...opts });
      if (!res || res.status < 200 || res.status >= 300) return { ok: false, status: res?.status || 0, json: null };
      let data = res.json;
      if (data === undefined && res.text) {
        try { data = JSON.parse(res.text); } catch { data = null; }
      }
      return { ok: true, status: res.status, json: data };
    } catch (err) {
      console.warn('fg-library: request failed', url, err);
      return { ok: false, status: 0, json: null, error: err };
    }
  },

  async requestText(url, opts = {}) {
    try {
      const res = await requestUrl({ url, throw: false, ...opts });
      if (!res || res.status < 200 || res.status >= 300) return { ok: false, status: res?.status || 0, text: '' };
      return { ok: true, status: res.status, text: res.text || '' };
    } catch (err) {
      console.warn('fg-library: request text failed', url, err);
      return { ok: false, status: 0, text: '', error: err };
    }
  },

  async search(contentType, query) {
    const q = String(query || '').trim();
    if (!q) return { results: [], error: '' };
    if (contentType === 'anime' || contentType === 'comic') {
      return this.searchShikimoriOrAniList(q, contentType === 'comic');
    }
    if (contentType === 'game') {
      return this.searchSteam(q);
    }
    if (contentType === 'book') {
      return this.searchBooks(q);
    }
    if (contentType === 'movie' || contentType === 'series') {
      return this.searchMoviesOrSeries(q, contentType === 'series');
    }
    return { results: [], error: '' };
  },

  async searchShikimoriRanobe(query) {
    const shiki = await this.requestJson(
      `https://shikimori.io/api/ranobe?search=${encodeURIComponent(query)}&limit=8`,
      { headers: { 'User-Agent': 'FgLibrary/1.0' } }
    );
    if (shiki.ok && Array.isArray(shiki.json) && shiki.json.length > 0) {
      const results = shiki.json.map((it) => {
        const coverPath = it.image?.original || it.image?.preview || '';
        const cover = coverPath ? (coverPath.startsWith('http') ? coverPath : `https://shikimori.io${coverPath}`) : '';
        const chPart = it.chapters ? `${it.chapters} гл.` : (it.volumes ? `${it.volumes} т.` : '');
        return {
          provider: 'shikimori-ranobe',
          id: String(it.id),
          title: String(it.russian || it.name || '').trim(),
          subtitle: it.russian && it.name && it.russian !== it.name ? String(it.name) : '',
          year: safeYear(it.aired_on),
          rating: it.score && Number(it.score) > 0 ? String(it.score) : '',
          coverUrl: cover,
          extra: ['Ранобэ', chPart].filter(Boolean).join(' · '),
        };
      });
      return { results, error: '' };
    }
    return { results: [], error: shiki.ok ? '' : 'Shikimori (ранобэ) временно недоступен.' };
  },

  async searchAll(categories, query) {
    const q = String(query || '').trim();
    if (!q) return { results: [], errors: [] };
    const cats = Array.isArray(categories) ? categories : [];
    const byType = new Map();
    for (const c of cats) {
      if (c && c.contentType && c.contentType !== 'manual' && !byType.has(c.contentType)) {
        byType.set(c.contentType, c);
      }
    }
    const badgeByContentType = {
      anime: 'Аниме',
      comic: 'Манга',
      movie: 'Фильм',
      series: 'Сериал',
      game: 'Игра',
      book: 'Книга',
    };
    const tasks = [];
    for (const [ct, cat] of byType.entries()) {
      tasks.push({
        label: cat.name || badgeByContentType[ct] || ct,
        badge: badgeByContentType[ct] || cat.name || ct,
        cat,
        promise: this.search(ct, q),
      });
    }
    const ranobeCat = byType.get('book') || byType.get('comic') || null;
    if (ranobeCat) {
      tasks.push({
        label: 'Ранобэ',
        badge: 'Ранобэ',
        cat: ranobeCat,
        promise: this.searchShikimoriRanobe(q),
      });
    }
    const settled = await Promise.allSettled(tasks.map((t) => t.promise));
    const combined = [];
    const errors = [];
    const seen = new Set();
    settled.forEach((s, idx) => {
      const task = tasks[idx];
      if (s.status !== 'fulfilled') {
        errors.push(`${task.label}: ошибка сети`);
        return;
      }
      const { results = [], error = '' } = s.value || {};
      if (error && !results.length) errors.push(error);
      for (const r of results) {
        const key = `${r.provider}:${r.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        combined.push({
          ...r,
          catTypeValue: task.cat.typeValue,
          catName: task.cat.name,
          catFolder: task.cat.folder,
          contentType: task.cat.contentType,
          mediaBadge: r.provider === 'shikimori-ranobe' ? 'Ранобэ' : task.badge,
        });
      }
    });
    combined.sort((a, b) => scoreSearchMatch(q, b) - scoreSearchMatch(q, a));
    return { results: combined, errors };
  },

  async searchShikimoriOrAniList(query, isManga) {
    const segment = isManga ? 'mangas' : 'animes';
    const shiki = await this.requestJson(
      `https://shikimori.io/api/${segment}?search=${encodeURIComponent(query)}&limit=12`,
      { headers: { 'User-Agent': 'FgLibrary/1.0' } }
    );
    if (shiki.ok && Array.isArray(shiki.json) && shiki.json.length > 0) {
      const results = shiki.json.map((it) => {
        const coverPath = it.image?.original || it.image?.preview || '';
        const cover = coverPath ? (coverPath.startsWith('http') ? coverPath : `https://shikimori.io${coverPath}`) : '';
        return {
          provider: isManga ? 'shikimori-manga' : 'shikimori-anime',
          id: String(it.id),
          title: String(it.russian || it.name || '').trim(),
          subtitle: it.russian && it.name && it.russian !== it.name ? String(it.name) : '',
          year: safeYear(it.aired_on),
          rating: it.score && Number(it.score) > 0 ? String(it.score) : '',
          coverUrl: cover,
          extra: isManga ? (it.chapters ? `${it.chapters} гл.` : '') : (it.episodes ? `${it.episodes} эп.` : ''),
        };
      });
      return { results, error: '' };
    }

    // Fallback: AniList GraphQL
    const mediaType = isManga ? 'MANGA' : 'ANIME';
    const gql = 'query($s:String){Page(perPage:12){media(search:$s,type:' + mediaType + '){id idMal title{romaji english native} startDate{year} episodes chapters averageScore coverImage{large medium}}}}';
    const ani = await this.requestJson('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: gql, variables: { s: query } }),
    });
    const list = ani.json?.data?.Page?.media;
    if (ani.ok && Array.isArray(list)) {
      const results = list.map((it) => ({
        provider: isManga ? 'anilist-manga' : 'anilist-anime',
        id: String(it.id),
        malId: it.idMal ? String(it.idMal) : '',
        title: String(it.title?.english || it.title?.romaji || it.title?.native || '').trim(),
        subtitle: it.title?.romaji && it.title?.english && it.title.romaji !== it.title.english ? it.title.romaji : '',
        year: safeYear(it.startDate?.year),
        rating: it.averageScore ? String(Math.round(it.averageScore) / 10) : '',
        coverUrl: it.coverImage?.large || it.coverImage?.medium || '',
        extra: isManga ? (it.chapters ? `${it.chapters} гл.` : '') : (it.episodes ? `${it.episodes} эп.` : ''),
      }));
      return { results, error: '' };
    }
    return {
      results: [],
      error: shiki.ok ? '' : 'Shikimori и AniList временно недоступны. Можно заполнить карточку вручную.',
    };
  },

  async searchSteam(query) {
    const res = await this.requestJson(
      `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(query)}&l=russian&cc=ru`
    );
    if (!res.ok) {
      return { results: [], error: 'Steam Store временно недоступен. Можно заполнить карточку вручную.' };
    }
    const items = Array.isArray(res.json?.items) ? res.json.items : [];
    const results = items.slice(0, 12).map((it) => ({
      provider: 'steam',
      id: String(it.id),
      title: String(it.name || '').trim(),
      subtitle: '',
      year: null,
      rating: '',
      coverUrl: `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${it.id}/library_600x900.jpg`,
      extra: 'Steam',
    }));
    return { results, error: '' };
  },

  async searchBooks(query) {
    const res = await this.requestJson(
      `https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&limit=12&fields=key,title,author_name,first_publish_year,cover_i,number_of_pages_median,subject`
    );
    const docs = Array.isArray(res.json?.docs) ? res.json.docs : [];
    const results = docs.map((d) => ({
      provider: 'openlibrary',
      id: String(d.key || ''),
      title: String(d.title || '').trim(),
      subtitle: Array.isArray(d.author_name) ? d.author_name.slice(0, 2).join(', ') : '',
      year: safeYear(d.first_publish_year),
      rating: '',
      coverUrl: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : '',
      extra: d.number_of_pages_median ? `${d.number_of_pages_median} стр.` : '',
      raw: d,
    })).filter((r) => r.id && r.title);

    // Optional LibriVox supplement if OpenLibrary returned few results
    if (results.length < 4) {
      const lv = await this.requestJson(
        `https://librivox.org/api/feed/audiobooks/?title=${encodeURIComponent('^' + query)}&format=json`
      );
      const books = Array.isArray(lv.json?.books) ? lv.json.books : [];
      for (const b of books.slice(0, 6)) {
        const authors = Array.isArray(b.authors)
          ? b.authors.map((a) => [a.first_name, a.last_name].filter(Boolean).join(' ')).filter(Boolean)
          : [];
        results.push({
          provider: 'librivox',
          id: String(b.id || b.url_librivox || ''),
          title: String(b.title || '').trim(),
          subtitle: authors.slice(0, 2).join(', '),
          year: safeYear(b.copyright_year),
          rating: '',
          coverUrl: '',
          extra: 'LibriVox',
          raw: b,
        });
      }
    }

    if (!res.ok && !results.length) {
      return { results: [], error: 'OpenLibrary временно недоступен. Можно заполнить карточку вручную.' };
    }
    return { results, error: '' };
  },

  async searchMoviesOrSeries(query, isSeries) {
    const typeSeg = isSeries ? 'series' : 'movie';
    const [cinRes, imdbRes] = await Promise.all([
      this.requestJson(`https://v3-cinemeta.strem.io/catalog/${typeSeg}/top/search=${encodeURIComponent(query)}.json`),
      this.requestJson(`https://v3.sg.media-imdb.com/suggestion/x/${encodeURIComponent(query)}.json`),
    ]);

    const seen = new Set();
    const results = [];
    const addResult = (r) => {
      if (!r.id || !/^tt\d+$/.test(r.id) || seen.has(r.id)) return;
      seen.add(r.id);
      results.push(r);
    };

    if (cinRes.ok && Array.isArray(cinRes.json?.metas)) {
      for (const m of cinRes.json.metas.slice(0, 12)) {
        addResult({
          provider: isSeries ? 'imdb-series' : 'imdb-movie',
          id: String(m.imdb_id || m.id || ''),
          title: String(m.name || '').trim(),
          subtitle: '',
          year: safeYear(m.releaseInfo || m.year),
          rating: m.imdbRating ? String(m.imdbRating) : '',
          coverUrl: m.poster || '',
          extra: isSeries ? 'Сериал' : 'Фильм',
        });
      }
    }
    if (imdbRes.ok && Array.isArray(imdbRes.json?.d)) {
      for (const d of imdbRes.json.d) {
        const qid = String(d.qid || '').toLowerCase();
        if (isSeries) {
          if (qid && qid !== 'tvseries' && qid !== 'tvminiseries' && qid !== 'tvshort') continue;
        } else {
          if (qid && qid !== 'movie' && qid !== 'tvmovie' && qid !== 'short') continue;
        }
        addResult({
          provider: isSeries ? 'imdb-series' : 'imdb-movie',
          id: String(d.id || ''),
          title: String(d.l || '').trim(),
          subtitle: d.s ? String(d.s) : '',
          year: safeYear(d.y),
          rating: '',
          coverUrl: d.i?.imageUrl || '',
          extra: isSeries ? 'Сериал' : 'Фильм',
        });
      }
    }

    if (!cinRes.ok && !imdbRes.ok) {
      return {
        results: [],
        error: 'Источник фильмов/сериалов временно недоступен. Можно заполнить карточку вручную.',
      };
    }
    return { results: results.slice(0, 14), error: '' };
  },

  async fetchDetails(ref) {
    if (!ref) return null;
    if (ref.provider === 'shikimori-anime' || ref.provider === 'shikimori-manga') {
      return this.fetchShikimoriDetails(ref.id, ref.provider === 'shikimori-manga');
    }
    if (ref.provider === 'shikimori-ranobe') {
      return this.fetchShikimoriDetails(ref.id, true, { isRanobe: true });
    }
    if (ref.provider === 'anilist-anime' || ref.provider === 'anilist-manga') {
      return this.fetchAniListDetails(ref.id, ref.provider === 'anilist-manga', ref.malId);
    }
    if (ref.provider === 'steam') {
      return this.fetchSteamDetails(ref.id);
    }
    if (ref.provider === 'openlibrary') {
      return this.fetchOpenLibraryDetails(ref.id, ref.raw);
    }
    if (ref.provider === 'librivox') {
      return this.fetchLibriVoxDetails(ref.raw);
    }
    if (ref.provider === 'imdb-movie' || ref.provider === 'imdb-series') {
      return this.fetchMovieOrSeriesDetails(ref.id, ref.provider === 'imdb-series');
    }
    if (ref.provider === 'youtube') {
      return this.fetchYouTubeDetails(ref.url, ref.id);
    }
    if (ref.provider === 'generic') {
      return this.fetchGenericUrlDetails(ref.url);
    }
    return null;
  },

  async fetchShikimoriDetails(id, isManga, opts = {}) {
    const { skipAniList = false, isRanobe = false } = opts || {};
    const segment = isRanobe ? 'ranobe' : (isManga ? 'mangas' : 'animes');
    let res = await this.requestJson(`https://shikimori.io/api/${segment}/${id}`, {
      headers: { 'User-Agent': 'FgLibrary/1.0' },
    });
    if ((!res.ok || !res.json) && isRanobe) {
      res = await this.requestJson(`https://shikimori.io/api/mangas/${id}`, {
        headers: { 'User-Agent': 'FgLibrary/1.0' },
      });
    }
    if (!res.ok || !res.json) return null;
    const d = res.json;
    const ruTitle = String(d.russian || '').trim();
    const origTitle = String(d.name || '').trim();
    const title = ruTitle || origTitle;
    const aliases = ruTitle && origTitle && ruTitle !== origTitle ? [origTitle] : [];
    const genres = Array.isArray(d.genres)
      ? d.genres.map((g) => String(g.russian || g.name || '').trim()).filter(Boolean)
      : [];
    const creators = !isManga && Array.isArray(d.studios)
      ? d.studios.map((s) => String(s.name || '').trim()).filter(Boolean)
      : [];
    const imgPath = d.image?.original || d.image?.preview || '';
    const coverCandidates = imgPath
      ? [imgPath.startsWith('http') ? imgPath : `https://shikimori.io${imgPath}`]
      : [];
    const screenshots = Array.isArray(d.screenshots)
      ? d.screenshots.slice(0, 6).map((s) => {
          const p = s.original || s.preview || '';
          return p ? (p.startsWith('http') ? p : `https://shikimori.io${p}`) : '';
        }).filter(Boolean)
      : [];
    let trailer = '';
    if (Array.isArray(d.videos)) {
      const yt = d.videos.find((v) => /youtube|youtu\.be/i.test(String(v.url || '')) || /youtube|youtu\.be/i.test(String(v.player_url || '')));
      if (yt) trailer = String(yt.url || yt.player_url || '');
    }
    const ratings = {};
    const score = Number(d.score);
    if (Number.isFinite(score) && score > 0) ratings['Rating Shikimori'] = Math.round(score * 100) / 100;

    const totalProgress = isManga
      ? (Number(d.chapters) > 0 ? Number(d.chapters) : null)
      : (Number(d.episodes) > 0 ? Number(d.episodes) : null);

    const out = {
      title,
      aliases,
      year: safeYear(d.aired_on),
      genres,
      creators,
      cast: [],
      country: [],
      platforms: [],
      runtime: !isManga && Number(d.duration) > 0 ? Number(d.duration) : null,
      totalProgress,
      ratings,
      description: stripBbcodeAndHtml(d.description || ''),
      coverCandidates,
      url: d.url ? `https://shikimori.io${d.url}` : `https://shikimori.io/${segment}/${id}`,
      projectLinks: [d.url ? `https://shikimori.io${d.url}` : `https://shikimori.io/${segment}/${id}`],
      source: 'shikimori',
      sourceId: isManga ? `manga:${id}` : `mal:${id}`,
      gallery: screenshots,
      trailer,
    };

    // Best-effort AniList enrichment (AniList score, manga authors/chapters)
    if (!skipAniList) {
      try {
        const aniRes = await this.fetchAniListByMal(Number(id), isManga);
        if (aniRes) {
          if (aniRes.averageScore && Number(aniRes.averageScore) > 0) {
            out.ratings['Rating AniList'] = Math.round(Number(aniRes.averageScore)) / 10;
          }
          if (!out.creators.length && aniRes.creators.length) out.creators = aniRes.creators;
          if (!out.totalProgress && aniRes.totalProgress) out.totalProgress = aniRes.totalProgress;
          if (aniRes.coverUrl && !out.coverCandidates.includes(aniRes.coverUrl)) {
            out.coverCandidates.push(aniRes.coverUrl);
          }
        }
      } catch {
        // ignore optional AniList error
      }
    }
    return out;
  },

  async fetchUniverse(ref) {
    if (!ref) return { universeName: '', entries: [] };
    const isNoiseKind = (k) => /cm|pv|music|реклам|промо|клип/i.test(String(k || ''));
    const isNoiseRelation = (rel) => /^(character|other|общий персонаж|прочее)$/i.test(String(rel || '').trim());
    const relationRu = (rel, relRu) => {
      if (relRu) return String(relRu).trim();
      const map = {
        sequel: 'Продолжение',
        prequel: 'Предыстория',
        side_story: 'Ответвление',
        spin_off: 'Спин-офф',
        adaptation: 'Адаптация',
        alternative_version: 'Альт. версия',
        alternative_setting: 'Альт. сеттинг',
        summary: 'Рекап',
        parent_story: 'Основной сюжет',
        full_story: 'Полная история',
      };
      return map[String(rel || '').toLowerCase()] || '';
    };

    const entriesMap = new Map();
    const addEntry = (e) => {
      if (!e || !e.id) return;
      const key = `${e.entryType}:${e.id}`;
      if (entriesMap.has(key)) {
        const prev = entriesMap.get(key);
        if (!prev.coverUrl && e.coverUrl) prev.coverUrl = e.coverUrl;
        if (!prev.year && e.year) prev.year = e.year;
        if (!prev.relation && e.relation) prev.relation = e.relation;
        if (!prev.kind && e.kind) prev.kind = e.kind;
        return;
      }
      entriesMap.set(key, { ...e });
    };

    const toAbsShiki = (p) => {
      if (!p) return '';
      return String(p).startsWith('http') ? String(p) : `https://shikimori.io${p}`;
    };

    const provider = String(ref.provider || '');
    const startId = String(ref.id || '').trim();
    const malId = ref.malId ? String(ref.malId).trim() : (provider.startsWith('shikimori-') ? startId : '');
    const isShikiCapable = provider.startsWith('shikimori-') || Boolean(malId);
    const startIsRanobe = provider === 'shikimori-ranobe';
    const startIsManga = provider === 'shikimori-manga' || provider === 'anilist-manga' || startIsRanobe;

    const kindLabelForEntry = (entryType, rawKind) => {
      const k = String(rawKind || '').toLowerCase();
      if (entryType === 'ranobe') return 'Ранобэ';
      if (entryType === 'manga') {
        if (k === 'manhwa') return 'Манхва';
        if (k === 'manhua') return 'Маньхуа';
        if (k === 'one_shot') return 'Ваншот';
        return 'Манга';
      }
      if (/tv|сериал/i.test(k)) return 'TV Сериал';
      if (/movie|фильм/i.test(k)) return 'Фильм';
      if (/ova/i.test(k)) return 'OVA';
      if (/ona/i.test(k)) return 'ONA';
      if (/special|спец/i.test(k)) return 'Спецвыпуск';
      return rawKind ? String(rawKind) : 'Аниме';
    };

    let universeBaseTitle = normalizeUniverseTitle(ref.title || '');
    const hdrs = { headers: { 'User-Agent': 'FgLibrary/1.0' } };

    const collectAnimeFranchise = async (animeId) => {
      const fr = await this.requestJson(`https://shikimori.io/api/animes/${animeId}/franchise`, hdrs);
      const nodes = Array.isArray(fr.json?.nodes) ? fr.json.nodes : [];
      const linkRelMap = new Map();
      if (Array.isArray(fr.json?.links)) {
        for (const l of fr.json.links) {
          if (l.target_id && l.relation && !linkRelMap.has(String(l.target_id))) {
            linkRelMap.set(String(l.target_id), relationRu(l.relation));
          }
        }
      }
      let earliestTv = null;
      for (const n of nodes) {
        if (!n || !n.id || isNoiseKind(n.kind)) continue;
        const nid = String(n.id);
        const yr = safeYear(n.year);
        const title = String(n.name || '').trim();
        addEntry({
          entryType: 'anime',
          id: nid,
          title,
          year: yr,
          kind: String(n.kind || 'TV'),
          relation: nid === String(animeId) ? 'Основное' : (linkRelMap.get(nid) || kindLabelForEntry('anime', n.kind)),
          coverUrl: toAbsShiki(n.image_url),
          url: n.url ? (String(n.url).startsWith('http') ? n.url : `https://shikimori.io${n.url}`) : `https://shikimori.io/animes/${nid}`,
          source: 'shikimori',
          sourceId: `mal:${nid}`,
        });
        if (/tv|сериал/i.test(String(n.kind || '')) && !/спец|special/i.test(String(n.kind || ''))) {
          if (!earliestTv || (yr && (!earliestTv.year || yr < earliestTv.year))) {
            earliestTv = { id: nid, year: yr, title };
          }
        }
      }
      return earliestTv;
    };

    const collectRelated = async (kindSegment, itemId, { includeOther = false } = {}) => {
      const rel = await this.requestJson(`https://shikimori.io/api/${kindSegment}/${itemId}/related`, hdrs);
      const list = Array.isArray(rel.json) ? rel.json : [];
      const foundMangaIds = [];
      const foundAnimeIds = [];
      for (const r of list) {
        const relKey = String(r.relation || '');
        if (/^character$/i.test(relKey)) continue;
        if (!includeOther && isNoiseRelation(relKey)) continue;
        const rRu = relationRu(relKey, r.relation_russian);
        if (r.anime && r.anime.id && !isNoiseKind(r.anime.kind)) {
          const aid = String(r.anime.id);
          foundAnimeIds.push({ id: aid, kind: String(r.anime.kind || ''), year: safeYear(r.anime.aired_on) });
          addEntry({
            entryType: 'anime',
            id: aid,
            title: String(r.anime.russian || r.anime.name || '').trim(),
            year: safeYear(r.anime.aired_on),
            kind: String(r.anime.kind || ''),
            relation: rRu || kindLabelForEntry('anime', r.anime.kind),
            coverUrl: toAbsShiki(r.anime.image?.original || r.anime.image?.preview),
            url: r.anime.url ? toAbsShiki(r.anime.url) : `https://shikimori.io/animes/${aid}`,
            source: 'shikimori',
            sourceId: `mal:${aid}`,
          });
        } else if (r.manga && r.manga.id) {
          const mid = String(r.manga.id);
          const mk = String(r.manga.kind || '').toLowerCase();
          const isLn = mk === 'light_novel' || mk === 'novel';
          foundMangaIds.push({ id: mid, isLn, relKey, year: safeYear(r.manga.aired_on) });
          addEntry({
            entryType: isLn ? 'ranobe' : 'manga',
            id: mid,
            title: String(r.manga.russian || r.manga.name || '').trim(),
            year: safeYear(r.manga.aired_on),
            kind: mk || 'manga',
            relation: rRu || kindLabelForEntry(isLn ? 'ranobe' : 'manga', mk),
            coverUrl: toAbsShiki(r.manga.image?.original || r.manga.image?.preview),
            url: r.manga.url ? toAbsShiki(r.manga.url) : `https://shikimori.io/${isLn ? 'ranobe' : 'mangas'}/${mid}`,
            source: 'shikimori',
            sourceId: `manga:${mid}`,
          });
        }
      }
      return { foundMangaIds, foundAnimeIds };
    };

    if (isShikiCapable && malId) {
      // Seed starting entry so it is always included
      const startEntryType = startIsRanobe ? 'ranobe' : (startIsManga ? 'manga' : 'anime');
      addEntry({
        entryType: startEntryType,
        id: malId,
        title: String(ref.title || '').trim(),
        year: safeYear(ref.year),
        kind: startIsRanobe ? 'light_novel' : (startIsManga ? 'manga' : 'tv'),
        relation: 'Основное',
        coverUrl: ref.coverUrl || '',
        url: `https://shikimori.io/${startIsRanobe ? 'ranobe' : (startIsManga ? 'mangas' : 'animes')}/${malId}`,
        source: 'shikimori',
        sourceId: startIsManga ? `manga:${malId}` : `mal:${malId}`,
      });

      if (!startIsManga) {
        const earliestTv = await collectAnimeFranchise(malId);
        if (earliestTv?.title) universeBaseTitle = normalizeUniverseTitle(earliestTv.title);
        const rel1 = await collectRelated('animes', malId);
        const allMangaLinks = [...rel1.foundMangaIds];
        if (earliestTv && earliestTv.id !== malId) {
          const relRoot = await collectRelated('animes', earliestTv.id);
          allMangaLinks.push(...relRoot.foundMangaIds);
        }
        const primaryLn = allMangaLinks.find((m) => m.isLn && /^adaptation$/i.test(m.relKey))
          || allMangaLinks.find((m) => m.isLn)
          || allMangaLinks.find((m) => /^adaptation$/i.test(m.relKey))
          || allMangaLinks[0];
        if (primaryLn?.id) {
          await collectRelated('mangas', primaryLn.id);
        }
      } else {
        const rel1 = await collectRelated('mangas', malId);
        const tvAnime = rel1.foundAnimeIds
          .filter((a) => /^tv$/i.test(a.kind))
          .sort((a, b) => (a.year || 9999) - (b.year || 9999))[0]
          || rel1.foundAnimeIds[0];
        if (tvAnime?.id) {
          const earliestTv = await collectAnimeFranchise(tvAnime.id);
          if (earliestTv?.title) universeBaseTitle = normalizeUniverseTitle(earliestTv.title);
        }
      }
    }

    // Fallback to AniList GraphQL if Shikimori yielded <= 1 entry
    if (entriesMap.size <= 1 && (provider.startsWith('anilist-') || malId)) {
      const mediaType = startIsManga ? 'MANGA' : 'ANIME';
      const numId = provider.startsWith('anilist-') ? Number(startId) : Number(malId);
      const idArg = provider.startsWith('anilist-') ? 'id:$id' : 'idMal:$id';
      if (Number.isSafeInteger(numId) && numId > 0) {
        const gql = `query($id:Int){Media(${idArg},type:${mediaType}){id idMal format title{romaji english native} startDate{year} coverImage{large} siteUrl relations{edges{relationType node{id idMal type format title{romaji english native} startDate{year} coverImage{large} siteUrl}}}}}`;
        const ani = await this.requestJson('https://graphql.anilist.co', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: gql, variables: { id: numId } }),
        });
        const m = ani.json?.data?.Media;
        if (m) {
          const pickTitle = (t) => String(t?.english || t?.romaji || t?.native || '').trim();
          const baseT = pickTitle(m.title);
          if (baseT && !universeBaseTitle) universeBaseTitle = normalizeUniverseTitle(baseT);
          const edges = Array.isArray(m.relations?.edges) ? m.relations.edges : [];
          for (const e of edges) {
            const rt = String(e.relationType || '');
            const node = e.node;
            if (!node || /^(CHARACTER|OTHER)$/i.test(rt) || String(node.format || '').toUpperCase() === 'MUSIC') continue;
            const isM = node.type === 'MANGA';
            const isLn = isM && node.format === 'NOVEL';
            const entryType = isLn ? 'ranobe' : (isM ? 'manga' : 'anime');
            const nodeMal = node.idMal ? String(node.idMal) : '';
            const useId = nodeMal || String(node.id);
            addEntry({
              entryType,
              id: useId,
              title: pickTitle(node.title),
              year: safeYear(node.startDate?.year),
              kind: String(node.format || entryType),
              relation: relationRu(rt),
              coverUrl: node.coverImage?.large || '',
              url: node.siteUrl || '',
              source: nodeMal ? 'shikimori' : 'anilist',
              sourceId: isM ? `manga:${useId}` : (nodeMal ? `mal:${nodeMal}` : String(node.id)),
            });
          }
        }
      }
    }

    const typePriority = (e) => {
      if (e.entryType === 'anime') {
        const k = String(e.kind || '').toLowerCase();
        if (/tv|сериал/i.test(k) && !/спец|special/i.test(k)) return 1;
        if (/movie|фильм/i.test(k)) return 2;
        if (/ova|ona/i.test(k)) return 3;
        return 4;
      }
      if (e.entryType === 'manga') return 5;
      if (e.entryType === 'ranobe') return 6;
      return 7;
    };

    const clickedKey = `${startIsRanobe ? 'ranobe' : (startIsManga ? 'manga' : 'anime')}:${malId || startId}`;
    let entries = [...entriesMap.values()];
    if (entries.length > 30) {
      entries.sort((a, b) => {
        const aClicked = `${a.entryType}:${a.id}` === clickedKey ? -1 : 0;
        const bClicked = `${b.entryType}:${b.id}` === clickedKey ? -1 : 0;
        if (aClicked !== bClicked) return aClicked - bClicked;
        const pDiff = typePriority(a) - typePriority(b);
        if (pDiff !== 0) return pDiff;
        return (a.year || 9999) - (b.year || 9999);
      });
      entries = entries.slice(0, 30);
    }

    const groupSort = (e) => {
      if (e.entryType === 'anime') return 1;
      if (e.entryType === 'manga') return 2;
      if (e.entryType === 'ranobe') return 3;
      return 4;
    };
    entries.sort((a, b) => {
      const gDiff = groupSort(a) - groupSort(b);
      if (gDiff !== 0) return gDiff;
      const yDiff = (a.year || 9999) - (b.year || 9999);
      if (yDiff !== 0) return yDiff;
      return a.title.localeCompare(b.title, 'ru');
    });
    entries.forEach((e, idx) => {
      e.order = idx + 1;
      e.role = e.relation || kindLabelForEntry(e.entryType, e.kind);
    });

    return {
      universeName: universeBaseTitle || String(ref.title || 'Вселенная').trim(),
      entries,
    };
  },

  async fetchAniListByMal(malId, isManga) {
    if (!Number.isSafeInteger(malId) || malId <= 0) return null;
    const mediaType = isManga ? 'MANGA' : 'ANIME';
    const query = `query($id:Int){Media(idMal:$id,type:${mediaType}){id averageScore episodes chapters coverImage{extraLarge large} staff(perPage:8){edges{role node{name{full}}}}}}`;
    const res = await this.requestJson('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables: { id: malId } }),
    });
    const m = res.json?.data?.Media;
    if (!m) return null;
    const staffEdges = Array.isArray(m.staff?.edges) ? m.staff.edges : [];
    const creators = staffEdges
      .filter((e) => /story|art|original|director/i.test(String(e.role || '')))
      .map((e) => String(e.node?.name?.full || '').trim())
      .filter(Boolean)
      .slice(0, 3);
    return {
      averageScore: m.averageScore,
      creators,
      totalProgress: isManga ? (Number(m.chapters) > 0 ? Number(m.chapters) : null) : (Number(m.episodes) > 0 ? Number(m.episodes) : null),
      coverUrl: m.coverImage?.extraLarge || m.coverImage?.large || '',
    };
  },

  async fetchAniListDetails(id, isManga, malIdHint = '') {
    const numId = Number(id);
    if (!Number.isSafeInteger(numId) || numId <= 0) return null;
    const mediaType = isManga ? 'MANGA' : 'ANIME';
    const query = `query($id:Int){Media(id:$id,type:${mediaType}){id idMal title{romaji english native} startDate{year} episodes chapters duration averageScore genres description(asHtml:false) coverImage{extraLarge large} studios(isMain:true){nodes{name}} staff(perPage:8){edges{role node{name{full}}}} bannerImage siteUrl}}`;
    const res = await this.requestJson('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables: { id: numId } }),
    });
    const m = res.json?.data?.Media;
    if (!m) return null;

    const malId = Number(m.idMal || malIdHint || 0);
    if (Number.isSafeInteger(malId) && malId > 0) {
      const shiki = await this.fetchShikimoriDetails(String(malId), isManga);
      if (shiki) return shiki;
    }

    const title = String(m.title?.english || m.title?.romaji || m.title?.native || '').trim();
    const aliases = m.title?.romaji && m.title.romaji !== title ? [m.title.romaji] : [];
    const staffEdges = Array.isArray(m.staff?.edges) ? m.staff.edges : [];
    const creators = !isManga && m.studios?.nodes?.length
      ? m.studios.nodes.map((n) => n.name).filter(Boolean)
      : staffEdges.filter((e) => /story|art|original/i.test(String(e.role || ''))).map((e) => e.node?.name?.full).filter(Boolean).slice(0, 3);
    const ratings = {};
    if (m.averageScore > 0) ratings['Rating AniList'] = Math.round(Number(m.averageScore)) / 10;
    const coverCandidates = [m.coverImage?.extraLarge, m.coverImage?.large].filter(Boolean);
    return {
      title,
      aliases,
      year: safeYear(m.startDate?.year),
      genres: (m.genres || []).map(canonicalizeGenre),
      creators,
      cast: [],
      country: [],
      platforms: [],
      runtime: !isManga && Number(m.duration) > 0 ? Number(m.duration) : null,
      totalProgress: isManga ? (Number(m.chapters) > 0 ? Number(m.chapters) : null) : (Number(m.episodes) > 0 ? Number(m.episodes) : null),
      ratings,
      description: stripBbcodeAndHtml(m.description || ''),
      coverCandidates,
      url: m.siteUrl || `https://anilist.co/${isManga ? 'manga' : 'anime'}/${numId}`,
      projectLinks: [m.siteUrl || `https://anilist.co/${isManga ? 'manga' : 'anime'}/${numId}`],
      source: 'anilist',
      sourceId: isManga ? `manga:${numId}` : String(numId),
      gallery: m.bannerImage ? [m.bannerImage] : [],
      trailer: '',
    };
  },

  async fetchSteamDetails(appid) {
    const cleanId = String(appid || '').replace(/\D+/g, '');
    if (!cleanId) return null;
    const res = await this.requestJson(`https://store.steampowered.com/api/appdetails?appids=${cleanId}&l=russian`);
    const entry = res.json?.[cleanId];
    if (!res.ok || !entry?.success || !entry?.data) return null;
    const d = entry.data;
    const ratings = {};
    if (d.metacritic?.score && Number(d.metacritic.score) > 0) {
      ratings['Rating MC'] = Math.round((Number(d.metacritic.score) / 10) * 10) / 10;
    }

    // Best-effort Steam reviews
    try {
      const input = JSON.stringify({
        ids: [{ appid: Number(cleanId) }],
        context: { language: 'english', country_code: 'US' },
        data_request: { include_reviews: true },
      });
      const revRes = await this.requestJson(
        `https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(input)}`
      );
      const rev = revRes.json?.response?.store_items?.[0]?.reviews;
      const summary = rev?.summary_filtered || rev?.summary_unfiltered;
      const total = Number(summary?.review_count || 0);
      const pct = Number(summary?.percent_positive || 0);
      if (total > 0 && Number.isFinite(pct)) {
        ratings['Steam Positive'] = Math.round(pct);
        ratings['Steam Reviews'] = total;
      }
    } catch {
      // ignore optional reviews error
    }

    const coverCandidates = [
      `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${cleanId}/library_600x900_2x.jpg`,
      `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${cleanId}/library_600x900.jpg`,
      d.header_image,
    ].filter(Boolean);

    const gallery = Array.isArray(d.screenshots)
      ? d.screenshots.slice(0, 6).map((s) => s.path_full || s.path_thumbnail).filter(Boolean)
      : [];

    const firstMovie = Array.isArray(d.movies) ? d.movies[0] : null;
    const trailer = firstMovie
      ? String(firstMovie.hls_h264 || firstMovie.mp4?.max || firstMovie.webm?.max || firstMovie.mp4?.['480'] || '')
      : '';

    const steamUrl = `https://store.steampowered.com/app/${cleanId}/`;
    return {
      title: String(d.name || '').trim(),
      aliases: [],
      year: safeYear(d.release_date?.date),
      released: String(d.release_date?.date || '').trim(),
      genres: Array.isArray(d.genres) ? d.genres.map((g) => String(g.description || '').trim()).filter(Boolean) : [],
      creators: Array.isArray(d.developers) ? d.developers.filter(Boolean) : [],
      cast: [],
      country: [],
      platforms: ['Steam'],
      runtime: null,
      totalProgress: null,
      ratings,
      description: stripBbcodeAndHtml(d.short_description || d.about_the_game || ''),
      coverCandidates,
      url: steamUrl,
      projectLinks: [steamUrl],
      source: 'games',
      sourceId: `steam:${cleanId}`,
      gallery,
      trailer,
    };
  },

  async fetchOpenLibraryDetails(workKey, rawDoc = null) {
    const cleanKey = String(workKey || '').startsWith('/works/') ? workKey : `/works/${workKey}`;
    const res = await this.requestJson(`https://openlibrary.org${cleanKey}.json`);
    const d = res.ok && res.json ? res.json : {};
    let desc = '';
    if (typeof d.description === 'string') desc = d.description;
    else if (typeof d.description?.value === 'string') desc = d.description.value;
    desc = stripBbcodeAndHtml(desc);

    const title = String(d.title || rawDoc?.title || '').trim();
    const creators = Array.isArray(rawDoc?.author_name) ? rawDoc.author_name.slice(0, 3) : [];
    const genres = Array.isArray(d.subjects)
      ? d.subjects.slice(0, 5).map((s) => String(s).trim()).filter(Boolean)
      : (Array.isArray(rawDoc?.subject) ? rawDoc.subject.slice(0, 5) : []);
    const coverId = rawDoc?.cover_i || (Array.isArray(d.covers) ? d.covers.find((c) => c > 0) : null);
    const coverCandidates = coverId ? [`https://covers.openlibrary.org/b/id/${coverId}-L.jpg`] : [];

    // Best-effort Russian summary from ru.wikipedia.org if missing or English
    if ((!desc || !hasCyrillic(desc)) && title) {
      const ruDesc = await this.fetchRuWikiSummaryByTitle(title);
      if (ruDesc && hasCyrillic(ruDesc)) desc = ruDesc;
    }

    const url = `https://openlibrary.org${cleanKey}`;
    return {
      title,
      aliases: [],
      year: safeYear(rawDoc?.first_publish_year || d.first_publish_date),
      genres,
      creators,
      cast: [],
      country: [],
      platforms: [],
      runtime: null,
      totalProgress: Number(rawDoc?.number_of_pages_median) > 0 ? Number(rawDoc.number_of_pages_median) : null,
      ratings: {},
      description: desc,
      coverCandidates,
      url,
      projectLinks: [url],
      source: 'books',
      sourceId: cleanKey,
      gallery: [],
      trailer: '',
    };
  },

  async fetchLibriVoxDetails(raw) {
    if (!raw) return null;
    const creators = Array.isArray(raw.authors)
      ? raw.authors.map((a) => [a.first_name, a.last_name].filter(Boolean).join(' ')).filter(Boolean)
      : [];
    const url = String(raw.url_librivox || '').trim();
    return {
      title: String(raw.title || '').trim(),
      aliases: [],
      year: safeYear(raw.copyright_year),
      genres: raw.genres ? raw.genres.map((g) => g.name).filter(Boolean).slice(0, 5) : [],
      creators,
      cast: [],
      country: [],
      platforms: [],
      runtime: null,
      totalProgress: null,
      ratings: {},
      description: stripBbcodeAndHtml(raw.description || ''),
      coverCandidates: [],
      url,
      projectLinks: url ? [url] : [],
      source: 'librivox',
      sourceId: raw.id ? `librivox:${raw.id}` : '',
      gallery: [],
      trailer: '',
    };
  },

  async fetchRuWikiSummaryByTitle(title) {
    const search = await this.requestJson(
      `https://ru.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(title)}&format=json&srlimit=3&origin=*`,
      { headers: { 'Api-User-Agent': 'FgLibrary/1.0' } }
    );
    const hit = search.json?.query?.search?.[0];
    if (!hit?.title) return '';
    const normA = String(title).toLowerCase().replace(/[^a-zа-яё0-9]+/gi, '');
    const normB = String(hit.title).replace(/\s*\([^)]*\)\s*$/, '').toLowerCase().replace(/[^a-zа-яё0-9]+/gi, '');
    if (!normA || !normB || (!normB.includes(normA) && !normA.includes(normB))) return '';
    const sum = await this.requestJson(
      `https://ru.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(hit.title)}`,
      { headers: { 'Api-User-Agent': 'FgLibrary/1.0' } }
    );
    return sum.ok && typeof sum.json?.extract === 'string' ? sum.json.extract.trim() : '';
  },

  async fetchMovieOrSeriesDetails(imdbId, isSeries) {
    const cleanId = String(imdbId || '').trim();
    if (!/^tt\d+$/.test(cleanId)) return null;
    const typeSeg = isSeries ? 'series' : 'movie';
    const cin = await this.requestJson(`https://v3-cinemeta.strem.io/meta/${typeSeg}/${cleanId}.json`);
    const meta = cin.json?.meta;
    // Try the other segment if mismatched
    let m = meta;
    let actualSeries = isSeries;
    if (!m) {
      const altSeg = isSeries ? 'movie' : 'series';
      const alt = await this.requestJson(`https://v3-cinemeta.strem.io/meta/${altSeg}/${cleanId}.json`);
      if (alt.json?.meta) {
        m = alt.json.meta;
        actualSeries = !isSeries;
      }
    }
    if (!m) return null;

    const origTitle = String(m.name || '').trim();
    let title = origTitle;
    const aliases = [];
    let description = stripBbcodeAndHtml(m.description || '');
    const projectLinks = [];
    let url = `https://www.imdb.com/title/${cleanId}/`;

    // Wikidata + RuWiki enrichment
    try {
      const wdSearch = await this.requestJson(
        `https://www.wikidata.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent('haswbstatement:P345=' + cleanId)}&srlimit=2&srnamespace=0&format=json&origin=*`,
        { headers: { 'Api-User-Agent': 'FgLibrary/1.0' } }
      );
      const qid = wdSearch.json?.query?.search?.[0]?.title;
      if (qid && /^Q\d+$/.test(qid)) {
        const wdEnt = await this.requestJson(
          `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qid}&props=labels|sitelinks|claims&languages=ru|en&format=json&origin=*`,
          { headers: { 'Api-User-Agent': 'FgLibrary/1.0' } }
        );
        const ent = wdEnt.json?.entities?.[qid];
        const ruLabel = ent?.labels?.ru?.value;
        if (ruLabel && ruLabel.trim()) {
          title = ruLabel.trim();
          if (origTitle && origTitle !== title) aliases.push(origTitle);
        }
        const kpId = ent?.claims?.P2603?.[0]?.mainsnak?.datavalue?.value;
        if (kpId && /^\d+$/.test(String(kpId))) {
          const kpUrl = `https://www.kinopoisk.ru/${actualSeries ? 'series' : 'film'}/${kpId}/`;
          url = kpUrl;
          projectLinks.push(kpUrl);
        }
        const ruWikiTitle = ent?.sitelinks?.ruwiki?.title;
        if (ruWikiTitle) {
          const ruSum = await this.requestJson(
            `https://ru.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(ruWikiTitle)}`,
            { headers: { 'Api-User-Agent': 'FgLibrary/1.0' } }
          );
          if (ruSum.ok && typeof ruSum.json?.extract === 'string' && ruSum.json.extract.trim()) {
            description = ruSum.json.extract.trim();
          }
        }
      }
    } catch {
      // ignore optional Wikidata/RuWiki errors
    }
    if (!projectLinks.includes(url)) projectLinks.push(url);

    const coverCandidates = [];
    if (m.poster) {
      const med = String(m.poster).replace('/poster/small/', '/poster/medium/');
      if (med !== m.poster) coverCandidates.push(med);
      coverCandidates.push(String(m.poster));
    }
    const ratings = {};
    const imdbScore = Number(m.imdbRating);
    if (Number.isFinite(imdbScore) && imdbScore > 0) ratings['Rating IMDB'] = imdbScore;
    const runtimeMatch = String(m.runtime || '').match(/\d+/);
    let seasons = [];
    let totalProgress = null;
    if (actualSeries && Array.isArray(m.videos)) {
      const bySeason = new Map();
      for (const v of m.videos) {
        const sNum = Number(v?.season);
        if (!Number.isFinite(sNum) || sNum <= 0) continue;
        bySeason.set(sNum, (bySeason.get(sNum) || 0) + 1);
      }
      seasons = [...bySeason.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([season, count]) => ({ season, watched: 0, total: count }));
      const sum = seasons.reduce((acc, s) => acc + s.total, 0);
      totalProgress = sum > 0 ? sum : null;
    }
    const trailerSource = Array.isArray(m.trailers) && m.trailers[0]?.source
      ? `https://www.youtube.com/watch?v=${m.trailers[0].source}`
      : '';

    return {
      title,
      aliases,
      year: safeYear(m.year || m.releaseInfo),
      genres: (Array.isArray(m.genres) ? m.genres : (Array.isArray(m.genre) ? m.genre : [])).map(canonicalizeGenre),
      creators: Array.isArray(m.director) ? m.director.filter(Boolean) : [],
      cast: Array.isArray(m.cast) ? m.cast.slice(0, 5).filter(Boolean) : [],
      country: typeof m.country === 'string' ? m.country.split(',').map((s) => s.trim()).filter(Boolean) : [],
      platforms: [],
      runtime: runtimeMatch ? Number(runtimeMatch[0]) : null,
      totalProgress,
      seasons,
      ratings,
      description,
      coverCandidates,
      url,
      projectLinks,
      source: 'cinemeta',
      sourceId: cleanId,
      gallery: m.background ? [String(m.background)] : [],
      trailer: trailerSource,
    };
  },

  async fetchYouTubeDetails(rawUrl, ytId) {
    const oembed = await this.requestJson(`https://www.youtube.com/oembed?url=${encodeURIComponent(rawUrl)}&format=json`);
    return {
      title: String(oembed.json?.title || '').trim(),
      aliases: [],
      year: null,
      genres: [],
      creators: oembed.json?.author_name ? [String(oembed.json.author_name).trim()] : [],
      cast: [],
      country: [],
      platforms: [],
      runtime: null,
      totalProgress: null,
      ratings: {},
      description: '',
      coverCandidates: ytId ? [`https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`] : [],
      url: rawUrl,
      projectLinks: [rawUrl],
      source: 'manual',
      sourceId: '',
      gallery: [],
      trailer: rawUrl,
    };
  },

  async fetchGenericUrlDetails(rawUrl) {
    const res = await this.requestText(rawUrl, { headers: { 'User-Agent': 'FgLibrary/1.0' } });
    if (!res.ok || !res.text) {
      return {
        title: '',
        aliases: [],
        year: null,
        genres: [],
        creators: [],
        cast: [],
        country: [],
        platforms: [],
        runtime: null,
        totalProgress: null,
        ratings: {},
        description: '',
        coverCandidates: [],
        url: rawUrl,
        projectLinks: [rawUrl],
        source: 'manual',
        sourceId: '',
        gallery: [],
        trailer: '',
      };
    }
    const html = res.text;
    const ogTitle = extractMetaContent(html, 'property', 'og:title') || extractMetaContent(html, 'name', 'twitter:title');
    const titleTagMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = ogTitle || (titleTagMatch ? decodeHtmlEntities(titleTagMatch[1]).trim() : '');
    const description =
      extractMetaContent(html, 'property', 'og:description') ||
      extractMetaContent(html, 'name', 'description') ||
      extractMetaContent(html, 'name', 'twitter:description');
    const author = extractMetaContent(html, 'name', 'author') || extractMetaContent(html, 'property', 'article:author');
    let img = extractMetaContent(html, 'property', 'og:image') || extractMetaContent(html, 'name', 'twitter:image');
    if (img) {
      try { img = new URL(img, rawUrl).href; } catch { img = ''; }
    }
    return {
      title,
      aliases: [],
      year: null,
      genres: [],
      creators: author && !/^https?:/i.test(author) ? [author] : [],
      cast: [],
      country: [],
      platforms: [],
      runtime: null,
      totalProgress: null,
      ratings: {},
      description: stripBbcodeAndHtml(description),
      coverCandidates: img ? [img] : [],
      url: rawUrl,
      projectLinks: [rawUrl],
      source: 'manual',
      sourceId: '',
      gallery: [],
      trailer: '',
    };
  },

  resolveTargetForItem(item, fm) {
    const sid = String(fm?.['Source ID'] || item?.sourceId || '').trim();
    const src = String(fm?.Source || item?.source || '').trim();
    const ct = item?.category?.contentType || '';
    const tv = item?.category?.typeValue || '';

    const steamM = /^steam:(\d+)$/.exec(sid);
    if (steamM) return { provider: 'steam', id: steamM[1] };

    if (/^tt\d+$/.test(sid)) {
      return { provider: tv === 'Series' || ct === 'series' ? 'imdb-series' : 'imdb-movie', id: sid };
    }
    const mangaM = /^manga:(\d+)$/.exec(sid);
    if (mangaM) {
      return { provider: src === 'anilist' ? 'anilist-manga' : 'shikimori-manga', id: mangaM[1] };
    }
    const malM = /^mal:(\d+)$/.exec(sid);
    if (malM) {
      return { provider: tv === 'Comic' || ct === 'comic' ? 'shikimori-manga' : 'shikimori-anime', id: malM[1] };
    }
    if (src === 'anilist' && /^\d+$/.test(sid)) {
      return { provider: tv === 'Comic' || ct === 'comic' ? 'anilist-manga' : 'anilist-anime', id: sid };
    }
    if (sid.startsWith('/works/OL')) {
      return { provider: 'openlibrary', id: sid };
    }

    const urls = [fm?.URL, item?.url, ...(toArray(fm?.['Project Links']) || [])].filter(Boolean);
    for (const u of urls) {
      const det = detectUrlTarget(u);
      if (!det || det.kind === 'generic') continue;
      if (det.kind === 'imdb') {
        return { provider: tv === 'Series' || ct === 'series' ? 'imdb-series' : 'imdb-movie', id: det.id };
      }
      return { provider: det.kind, id: det.id, url: det.url };
    }
    return null;
  },
};

function applyStatusTransitionToFm(fm, targetStatus, { statusSet, finishedDate, isCreate = false } = {}) {
  const clean = String(targetStatus || '').trim();
  if (!clean) return { nextGroup: getStatusGroup(fm['Статус']), changed: false };
  const oldStatus = isCreate ? '' : String(fm['Статус'] || '').trim();
  fm['Статус'] = clean;
  if (isCreate) {
    fm['Подборки'] = [clean];
  } else {
    const pods = toArray(fm['Подборки']);
    const filtered = pods.filter((p) => p !== oldStatus && !(statusSet && statusSet.has(p)));
    fm['Подборки'] = [clean, ...filtered];
  }
  const nextGroup = getStatusGroup(clean);
  if (nextGroup === 'completed') {
    fm.Complete = true;
    if (finishedDate === undefined) {
      if (!fm['Завершено']) fm['Завершено'] = todayIso();
    } else if (finishedDate !== '') {
      const parsedIso = parseDateValue(finishedDate).iso;
      if (parsedIso) fm['Завершено'] = parsedIso;
    }
    if (supportsProgress({ typeValue: fm.Type })) {
      const p = parseProgress(fm.Progress);
      if (p.total !== null && p.total > 0 && (p.current === null || p.current < p.total)) {
        fm.Progress = `${p.total}/${p.total}`;
      }
    }
  }
  if (isCreate) {
    if (nextGroup === 'completed') {
      const arr = toArray(fm['История Library']);
      if (finishedDate === '') {
        arr.push(`${localIsoTimestamp()} · Добавлено: ${clean}`);
      } else {
        const stampDate = (finishedDate && parseDateValue(finishedDate).iso) || parseDateValue(fm['Завершено']).iso || todayIso();
        arr.push(`${localIsoTimestamp(stampDate)} · Статус: — → ${clean}`);
      }
      fm['История Library'] = arr;
    }
  } else if (oldStatus !== clean) {
    const arr = toArray(fm['История Library']);
    arr.push(`${localIsoTimestamp()} · Статус: ${oldStatus || '—'} → ${clean}`);
    fm['История Library'] = arr;
  }
  return { nextGroup, changed: oldStatus !== clean };
}

class LibraryIndex {
  constructor(app, plugin) {
    this.app = app;
    this.plugin = plugin;
    this.categories = cloneCategories(DEFAULT_CATEGORIES);
    this.items = [];
    this.byPath = new Map();
    this.statusSet = new Set();
    this.allGenres = [];
    this.allCustomCollections = [];
    this.allStatuses = [];
    this.onUpdate = null;
    this.rebuildTimer = null;
  }

  getCoversFolder() {
    const base = String(this.plugin.settings.libraryFolder || 'Библиотека').trim().replace(/\/+$/, '') || 'Библиотека';
    return `${base}/Covers`;
  }

  getCoverProp() {
    return String(this.plugin.settings.coverProperty || 'Cover').trim() || 'Cover';
  }

  async loadCategories() {
    const raw = this.plugin.settings?.categories;
    if (Array.isArray(raw) && raw.length > 0) {
      this.categories = cloneCategories(raw).filter((c) => c.name && c.folder && c.typeValue);
    } else {
      this.categories = cloneCategories(DEFAULT_CATEGORIES);
    }
  }

  getCategoryForPath(path) {
    for (const cat of this.categories) {
      if (path.startsWith(cat.folder + '/')) return cat;
    }
    return null;
  }

  resolveCoverUrl(coverRaw, sourcePath) {
    if (!coverRaw) return '';
    const s = String(coverRaw).trim();
    if (!s) return '';
    if (/^https?:\/\//i.test(s)) return s;
    const wiki = s.match(/^\[\[([\s\S]+?)(?:\|[^\]]*)?\]\]$/) || s.match(/\[\[(.+?)(?:\|[^\]]*)?\]\]/);
    const target = wiki ? wiki[1].trim() : s;
    const dest = this.app.metadataCache.getFirstLinkpathDest(target, sourcePath);
    if (dest) {
      return this.app.vault.getResourcePath(dest);
    }
    const direct = this.app.vault.getAbstractFileByPath(target);
    if (direct instanceof TFile) {
      return this.app.vault.getResourcePath(direct);
    }
    return '';
  }

  buildItem(file, fmOverride = null) {
    const cat = this.getCategoryForPath(file.path);
    if (!cat) return null;
    const fm = fmOverride || this.app.metadataCache.getFileCache(file)?.frontmatter || {};
    const title = String(fm.Name || file.basename).trim();
    const aliases = toArray(fm.aliases);
    const creators = toArray(fm.Creator);
    const cast = toArray(fm.Cast);
    const genres = toArray(fm.Genre);
    const platforms = toArray(fm.Platforms);
    const country = toArray(fm.Country);
    const status = String(fm['Статус'] || '').trim();
    const statusGroup = getStatusGroup(status);
    const progress = parseProgress(fm.Progress);
    const rewatches = parseRewatches(fm['Пересмотров']);
    const myRating = parseMyRating(fm['My Rating']);
    const ext = parseExternalRatings(fm);
    const yearNum = fm.Year !== undefined && fm.Year !== null && fm.Year !== '' ? Number(String(fm.Year).slice(0, 4)) : null;
    const year = Number.isFinite(yearNum) && yearNum > 1800 && yearNum < 2100 ? yearNum : null;
    const dateAdded = parseDateValue(fm.Date);
    const released = parseDateValue(fm.Released);
    const finishedDate = parseDateValue(fm['Завершено']);
    const rewatchDates = toArray(fm['Пересмотрено'])
      .map((d) => parseDateValue(d))
      .filter((d) => d.iso)
      .sort((a, b) => a.ts - b.ts);
    const startedDate = parseDateValue(fm['Начато']);
    const lastPlayedDate = parseDateValue(fm['Last Played']);
    const logDates = toArray(fm.Log).map((d) => parseDateValue(d)).filter((d) => d.iso);
    const collections = toArray(fm['Подборки']);
    const universe = String(fm['Вселенная'] || fm['Франшиза'] || '').trim();
    const universeRole = String(fm['Связь'] || '').trim();
    const universeOrder = fm['Порядок'] !== undefined && fm['Порядок'] !== null && fm['Порядок'] !== '' && Number.isFinite(Number(fm['Порядок']))
      ? Number(fm['Порядок'])
      : null;
    const seasons = parseSeasons(fm['Сезоны']);
    const favorite = fm['Любимое'] === true || fm['Любимое'] === 'true';
    const complete = fm.Complete === true || fm.Complete === 'true';
    const runtime = parseRuntimeMinutes(fm.Runtime);
    const playtime = parsePlaytimeHours(fm);
    const trailer = fm.Trailer ? String(fm.Trailer).trim() : '';
    const gallery = toArray(fm.Gallery).filter((u) => /^https?:\/\//i.test(u));
    const url = fm.URL ? String(fm.URL).trim() : '';
    const projectLinks = toArray(fm['Project Links']).filter((u) => /^https?:\/\//i.test(u));
    const coverProp = this.getCoverProp();
    const coverUrl = this.resolveCoverUrl(fm[coverProp] ?? fm.Cover, file.path);
    const source = fm.Source ? String(fm.Source).trim() : '';
    const sourceId = fm['Source ID'] !== undefined && fm['Source ID'] !== null ? String(fm['Source ID']).trim() : '';
    const coverFallbacks = [];
    const addFallback = (u) => {
      if (!u || typeof u !== 'string') return;
      const clean = u.trim();
      if (!clean || clean === coverUrl || coverFallbacks.includes(clean)) return;
      coverFallbacks.push(clean);
    };
    if (/\/library_600x900\.jpg(\?|$)/i.test(coverUrl)) {
      addFallback(coverUrl.replace(/\/library_600x900\.jpg/i, '/header.jpg'));
    }
    const coverSrc = fm['Источник обложки'] ? String(fm['Источник обложки']).trim() : '';
    if (/^https?:\/\//i.test(coverSrc)) addFallback(coverSrc);
    if (gallery[0]) addFallback(gallery[0]);
    const history = parseHistoryEntries(fm['История Library']);

    const searchText = [title, file.basename, ...aliases, ...creators, ...genres, ...collections, universe, universeRole].join(' ').toLowerCase();

    return {
      path: file.path,
      file,
      category: cat,
      title,
      aliases,
      creators,
      cast,
      genres,
      platforms,
      country,
      status,
      statusGroup,
      progress,
      seasons,
      rewatches,
      myRating,
      externalRating: ext.best,
      externalRatingLabel: ext.bestLabel,
      externalRatingDisplay: ext.bestDisplay,
      externalRatings: ext.list,
      year,
      dateAdded,
      released,
      finishedDate,
      rewatchDates,
      startedDate,
      lastPlayedDate,
      logDates,
      collections,
      customCollections: [],
      universe,
      universeRole,
      universeOrder,
      favorite,
      complete,
      runtime,
      playtime,
      trailer,
      gallery,
      url,
      projectLinks,
      source,
      sourceId,
      coverUrl,
      coverFallbacks,
      history,
      searchText,
    };
  }

  rebuildAll() {
    const files = this.app.vault.getMarkdownFiles();
    this.items = [];
    this.byPath.clear();
    this.statusSet = new Set(Object.values(STATUS_GROUPS).flatMap((s) => [...s]));
    const genreCounts = new Map();
    const statusCounts = new Map();

    for (const file of files) {
      const item = this.buildItem(file);
      if (!item) continue;
      this.items.push(item);
      this.byPath.set(item.path, item);
      if (item.status) {
        this.statusSet.add(item.status);
        statusCounts.set(item.status, (statusCounts.get(item.status) || 0) + 1);
      }
      for (const g of item.genres) {
        genreCounts.set(g, (genreCounts.get(g) || 0) + 1);
      }
    }

    this.recomputeDerived();
    this.allGenres = [...genreCounts.entries()].sort((a, b) => b[1] - a[1]).map(([g]) => g);
    this.allStatuses = [...statusCounts.entries()].sort((a, b) => b[1] - a[1]).map(([s]) => s);
  }

  recomputeDerived() {
    const collCounts = new Map();
    const savedCustom = this.plugin.settings.customCollections || [];
    for (const name of savedCustom) collCounts.set(name, 0);

    for (const item of this.items) {
      const custom = item.collections.filter((c) => !this.statusSet.has(c));
      item.customCollections = custom;
      for (const c of custom) {
        collCounts.set(c, (collCounts.get(c) || 0) + 1);
      }
    }
    this.allCustomCollections = [...collCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ru'))
      .map(([name, count]) => ({ name, count }));
  }

  scheduleRefreshFile(file) {
    if (!(file instanceof TFile) || file.extension !== 'md') return;
    if (!this.getCategoryForPath(file.path) && !this.byPath.has(file.path)) return;
    clearTimeout(this.rebuildTimer);
    this.rebuildTimer = setTimeout(() => {
      this.rebuildAll();
      if (this.onUpdate) this.onUpdate();
    }, 180);
  }

  getItem(path) {
    return this.byPath.get(path) || null;
  }

  getStatusesForCategory(typeValue, currentStatus = '') {
    const base = typeValue && ALL_STATUSES_BY_CAT[typeValue]
      ? [...ALL_STATUSES_BY_CAT[typeValue]]
      : [...new Set([...this.allStatuses, ...Object.values(STATUS_GROUPS).flatMap((s) => [...s])])];
    if (currentStatus && !base.includes(currentStatus)) {
      base.push(currentStatus);
    }
    return base;
  }

  findBySourceId(sourceId) {
    const clean = String(sourceId || '').trim();
    if (!clean) return null;
    return this.items.find((i) => i.sourceId === clean) || null;
  }

  getSavedUniverses() {
    if (!Array.isArray(this.plugin.settings.universes)) this.plugin.settings.universes = [];
    return this.plugin.settings.universes;
  }

  getSavedUniverse(name) {
    const clean = String(name || '').trim();
    if (!clean) return null;
    return this.getSavedUniverses().find((u) => u && String(u.name || '').trim() === clean) || null;
  }

  async saveUniverseRecord({ name, coverUrl = '', entries = [] }) {
    const clean = String(name || '').trim();
    if (!clean) return null;
    const list = this.getSavedUniverses();
    const existing = list.find((u) => u && String(u.name || '').trim() === clean);
    const normalizedEntries = (Array.isArray(entries) ? entries : []).map((e, idx) => ({
      entryType: e.entryType || 'anime',
      id: String(e.id || ''),
      title: String(e.title || '').trim(),
      year: e.year || null,
      kind: String(e.kind || ''),
      relation: String(e.relation || ''),
      role: String(e.role || e.relation || ''),
      order: e.order !== undefined ? e.order : (idx + 1),
      coverUrl: String(e.coverUrl || ''),
      url: String(e.url || ''),
      source: String(e.source || 'shikimori'),
      sourceId: String(e.sourceId || ''),
    })).filter((e) => e.id && e.title);

    if (existing) {
      if (coverUrl && !existing.coverUrl) existing.coverUrl = coverUrl;
      if (normalizedEntries.length) {
        const byKey = new Map((existing.entries || []).map((x) => [`${x.entryType}:${x.id}`, x]));
        for (const ne of normalizedEntries) {
          byKey.set(`${ne.entryType}:${ne.id}`, { ...(byKey.get(`${ne.entryType}:${ne.id}`) || {}), ...ne });
        }
        existing.entries = [...byKey.values()];
      }
      await this.plugin.saveSettings();
      return existing;
    }

    const record = {
      name: clean,
      coverUrl: String(coverUrl || normalizedEntries.find((e) => e.coverUrl && e.entryType === 'anime')?.coverUrl || normalizedEntries.find((e) => e.coverUrl)?.coverUrl || ''),
      addedAt: new Date().toISOString(),
      entries: normalizedEntries,
    };
    list.push(record);
    await this.plugin.saveSettings();
    return record;
  }

  async deleteUniverseRecord(name, clearFrontmatter = true) {
    const clean = String(name || '').trim();
    if (!clean) return;
    this.plugin.settings.universes = this.getSavedUniverses().filter((u) => String(u?.name || '').trim() !== clean);
    await this.plugin.saveSettings();
    if (clearFrontmatter) {
      const affected = this.items.filter((i) => i.universe === clean);
      for (const it of affected) {
        await this.app.fileManager.processFrontMatter(it.file, (fm) => {
          delete fm['Вселенная'];
          delete fm['Франшиза'];
          delete fm['Связь'];
          delete fm['Порядок'];
        });
      }
      this.rebuildAll();
    }
  }

  getAllUniverses() {
    const set = new Set();
    for (const u of this.getSavedUniverses()) {
      if (u?.name) set.add(String(u.name).trim());
    }
    for (const i of this.items) {
      if (i.universe) set.add(i.universe);
    }
    return [...set].sort((a, b) => a.localeCompare(b, 'ru'));
  }

  getUniverseItems(universeName) {
    const clean = String(universeName || '').trim();
    if (!clean) return [];
    const saved = this.getSavedUniverse(clean);
    const { trackedItems } = splitUniverseEntries(clean, this.items, saved?.entries || []);
    const catRank = (tv) => {
      if (tv === 'Anime') return 1;
      if (tv === 'Series') return 2;
      if (tv === 'Movie') return 3;
      if (tv === 'Comic') return 4;
      if (tv === 'Book') return 5;
      if (tv === 'Game') return 6;
      return 7;
    };
    return trackedItems.sort((a, b) => {
      const cDiff = catRank(a.category?.typeValue) - catRank(b.category?.typeValue);
      if (cDiff !== 0) return cDiff;
      if (a.universeOrder !== null && b.universeOrder !== null && a.universeOrder !== b.universeOrder) {
        return a.universeOrder - b.universeOrder;
      }
      const yDiff = (a.year || 9999) - (b.year || 9999);
      if (yDiff !== 0) return yDiff;
      return a.title.localeCompare(b.title, 'ru');
    });
  }

  resolveCategoryForUniverseEntry(entry) {
    const cats = this.categories;
    if (entry?.entryType === 'anime') return cats.find((c) => c.contentType === 'anime') || cats[0];
    if (entry?.entryType === 'ranobe') return cats.find((c) => c.contentType === 'book') || cats.find((c) => c.contentType === 'comic') || cats[0];
    return cats.find((c) => c.contentType === 'comic') || cats[0];
  }

  async addUniverseEntryToLibrary(universeName, entry, chosenStatus) {
    const cleanName = String(universeName || '').trim();
    const cat = this.resolveCategoryForUniverseEntry(entry);
    const existing = this.findBySourceId(entry.sourceId);
    if (existing) {
      await this.setItemUniverse(existing, cleanName, entry.role || entry.relation || '', entry.order ?? null);
      if (chosenStatus && chosenStatus !== existing.status) {
        return this.updateStatus(existing, chosenStatus);
      }
      return this.getItem(existing.path) || existing;
    }

    let details = null;
    try {
      if (entry.source === 'shikimori') {
        details = await MetadataProviders.fetchShikimoriDetails(entry.id, entry.entryType !== 'anime', {
          skipAniList: false,
          isRanobe: entry.entryType === 'ranobe',
        });
      } else if (entry.source === 'anilist') {
        details = await MetadataProviders.fetchAniListDetails(entry.id, entry.entryType !== 'anime');
      }
    } catch (err) {
      console.warn('fg-library: addUniverseEntryToLibrary fetch failed', entry, err);
    }

    const draft = {
      title: entry.title,
      aliases: [],
      status: chosenStatus || pickDefaultStatus(cat.typeValue),
      year: entry.year || '',
      creators: [],
      cast: [],
      country: [],
      platforms: [],
      genres: [],
      runtime: null,
      totalProgress: null,
      seasons: [],
      ratings: {},
      url: entry.url || '',
      projectLinks: entry.url ? [entry.url] : [],
      coverUrl: entry.coverUrl || '',
      coverCandidates: entry.coverUrl ? [entry.coverUrl] : [],
      gallery: [],
      trailer: '',
      source: entry.source || 'shikimori',
      sourceId: entry.sourceId || '',
      description: '',
      ...(details || {}),
      universe: cleanName,
      universeRole: entry.role || entry.relation || '',
      universeOrder: entry.order ?? null,
    };
    if (!draft.title) draft.title = entry.title;
    if (!draft.coverUrl && draft.coverCandidates?.length) draft.coverUrl = draft.coverCandidates[0];
    else if (!draft.coverUrl && entry.coverUrl) draft.coverUrl = entry.coverUrl;
    draft.status = chosenStatus || pickDefaultStatus(cat.typeValue);
    return this.createTitleNote(cat, draft);
  }

  async setItemUniverse(item, universeName, role = '', order = null) {
    const file = this.app.vault.getAbstractFileByPath(item.path);
    if (!(file instanceof TFile)) return null;
    const clean = String(universeName || '').trim();
    let nextFm = null;
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      if (clean) {
        fm['Вселенная'] = clean;
        if (role) fm['Связь'] = String(role).trim();
        if (order !== null && order !== undefined && Number.isFinite(Number(order))) {
          fm['Порядок'] = Number(order);
        }
      } else {
        delete fm['Вселенная'];
        delete fm['Франшиза'];
        delete fm['Связь'];
        delete fm['Порядок'];
      }
      nextFm = { ...fm };
    });
    this.refreshItemSync(file, nextFm);
    return this.getItem(file.path) || item;
  }

  async renameUniverse(oldName, newName) {
    const clean = String(newName || '').trim();
    if (!clean || clean === oldName) return;
    const saved = this.getSavedUniverse(oldName);
    if (saved) {
      saved.name = clean;
      await this.plugin.saveSettings();
    }
    const affected = this.items.filter((i) => i.universe === oldName);
    for (const it of affected) {
      await this.app.fileManager.processFrontMatter(it.file, (fm) => {
        fm['Вселенная'] = clean;
        if (fm['Франшиза']) delete fm['Франшиза'];
      });
    }
    this.rebuildAll();
  }

  async updateSeasons(item, nextSeasonsRaw) {
    const file = this.app.vault.getAbstractFileByPath(item.path);
    if (!(file instanceof TFile)) return null;
    const nextSeasons = (Array.isArray(nextSeasonsRaw) ? nextSeasonsRaw : [])
      .filter((s) => s && Number(s.season) > 0)
      .map((s) => {
        const season = Number(s.season);
        const total = Math.max(0, Number(s.total) || 0);
        const watched = Math.max(0, total > 0 ? Math.min(total, Number(s.watched) || 0) : (Number(s.watched) || 0));
        return { season, watched, total };
      })
      .sort((a, b) => a.season - b.season);

    const summary = sumSeasonsProgress(nextSeasons);
    let nextFm = null;
    let autoStatus = '';
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      if (nextSeasons.length) {
        fm['Сезоны'] = formatSeasons(nextSeasons);
        fm.Progress = summary.total > 0 ? `${summary.watched}/${summary.total}` : String(summary.watched);
        const curGroup = getStatusGroup(fm['Статус']);
        if (summary.total > 0 && summary.watched >= summary.total && curGroup !== 'completed') {
          const targetStatus = DEFAULT_COMPLETED_STATUS[item.category.typeValue] || 'Просмотрено';
          applyStatusTransitionToFm(fm, targetStatus, { statusSet: this.statusSet });
          autoStatus = targetStatus;
        } else if (summary.watched > 0 && curGroup === 'planned') {
          const targetStatus = item.category.typeValue === 'Comic' ? 'Читаю' : 'Смотрю';
          applyStatusTransitionToFm(fm, targetStatus, { statusSet: this.statusSet });
          autoStatus = targetStatus;
        }
      } else {
        delete fm['Сезоны'];
      }
      nextFm = { ...fm };
    });
    if (autoStatus) this.statusSet.add(autoStatus);
    this.refreshItemSync(file, nextFm);
    return this.getItem(file.path) || item;
  }

  // ---- Safe mutations via processFrontMatter ----

  async appendHistory(fm, entry) {
    const arr = toArray(fm['История Library']);
    arr.push(`${new Date().toISOString()} · ${entry}`);
    fm['История Library'] = arr;
  }

  async updateProgress(item, mode, value) {
    if (!supportsProgress(item?.category)) return item;
    const file = this.app.vault.getAbstractFileByPath(item.path);
    if (!(file instanceof TFile)) return null;
    let newProgressRaw = '';
    let nextFm = null;
    let autoCompletedStatus = '';
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      const p = parseProgress(fm.Progress);
      const cur = p.current ?? 0;
      const tot = p.total;
      let nextCur = cur;
      let nextTot = tot;
      if (mode === 'delta') {
        nextCur = Math.max(0, cur + Number(value));
        if (nextTot !== null && nextTot > 0 && nextCur > nextTot) nextCur = nextTot;
      } else if (mode === 'raw') {
        const parsed = parseProgress(value);
        if (parsed.current !== null) {
          nextCur = parsed.current;
          nextTot = parsed.total;
        } else {
          fm.Progress = String(value || '').trim();
          newProgressRaw = fm.Progress;
          nextFm = { ...fm };
          return;
        }
      } else if (mode === 'complete') {
        if (nextTot !== null && nextTot > 0) nextCur = nextTot;
      }
      newProgressRaw = nextTot !== null ? `${nextCur}/${nextTot}` : String(nextCur);
      fm.Progress = newProgressRaw;
      const shouldCheckComplete = mode === 'complete' || mode === 'raw' || (mode === 'delta' && Number(value) > 0);
      if (
        shouldCheckComplete &&
        nextTot !== null &&
        nextTot > 0 &&
        nextCur >= nextTot &&
        getStatusGroup(fm['Статус']) !== 'completed'
      ) {
        const targetStatus = DEFAULT_COMPLETED_STATUS[item.category.typeValue] || 'Просмотрено';
        applyStatusTransitionToFm(fm, targetStatus, { statusSet: this.statusSet });
        autoCompletedStatus = targetStatus;
      }
      nextFm = { ...fm };
    });
    if (autoCompletedStatus) this.statusSet.add(autoCompletedStatus);
    this.refreshItemSync(file, nextFm);
    return this.getItem(file.path) || item;
  }

  async updateRewatches(item, mode, value) {
    const file = this.app.vault.getAbstractFileByPath(item.path);
    if (!(file instanceof TFile)) return null;
    let nextVal = parseRewatches(item.rewatches);
    let changed = false;
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      const cur = parseRewatches(fm['Пересмотров']);
      const next = mode === 'delta'
        ? Math.max(0, cur + Number(value))
        : parseRewatches(value);
      nextVal = next;
      if (next === cur) return;
      changed = true;
      if (next > 0) fm['Пересмотров'] = next;
      else delete fm['Пересмотров'];
      const arr = toArray(fm['История Library']);
      arr.push(`${new Date().toISOString()} · ${getRewatchLabel(item.category.typeValue)}: ${cur} → ${next}`);
      fm['История Library'] = arr;
    });
    if (!changed) return item;
    this.refreshItemSync(file);
    const updated = this.getItem(file.path);
    if (updated) updated.rewatches = nextVal;
    return updated;
  }

  async updateRewatchDates(item, nextDatesRaw) {
    const file = this.app.vault.getAbstractFileByPath(item.path);
    if (!(file instanceof TFile)) return null;
    const clean = toArray(nextDatesRaw)
      .map((d) => parseDateValue(d).iso)
      .filter(Boolean)
      .sort();
    let nextFm = null;
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      if (clean.length) {
        fm['Пересмотрено'] = clean;
        if (clean.length > parseRewatches(fm['Пересмотров'])) fm['Пересмотров'] = clean.length;
      } else {
        delete fm['Пересмотрено'];
      }
      nextFm = { ...fm };
    });
    this.refreshItemSync(file, nextFm);
    return this.getItem(file.path) || item;
  }

  async updateStatus(item, newStatus) {
    const file = this.app.vault.getAbstractFileByPath(item.path);
    if (!(file instanceof TFile)) return null;
    const clean = String(newStatus || '').trim();
    if (!clean) return item;
    let nextFm = null;
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      applyStatusTransitionToFm(fm, clean, { statusSet: this.statusSet });
      nextFm = { ...fm };
    });
    this.statusSet.add(clean);
    this.refreshItemSync(file, nextFm);
    return this.getItem(file.path) || item;
  }

  async updateFinishedDate(item, newDateRaw) {
    const file = this.app.vault.getAbstractFileByPath(item.path);
    if (!(file instanceof TFile)) return null;
    const nextIso = newDateRaw ? parseDateValue(newDateRaw).iso : '';
    if (newDateRaw && !nextIso) return item;
    let nextFm = null;
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      const prevIso = parseDateValue(fm['Завершено']).iso;
      if (nextIso === prevIso) {
        nextFm = { ...fm };
        return;
      }
      const rawHist = toArray(fm['История Library']);
      if (nextIso) {
        fm['Завершено'] = nextIso;
        const stamp = localIsoTimestamp(nextIso);
        let matchIdx = -1;
        if (prevIso) {
          for (let i = rawHist.length - 1; i >= 0; i--) {
            const m = rawHist[i].match(/^(\d{4}-\d{2}-\d{2}[^\s·]*)\s*·\s*(.+)$/);
            if (!m) continue;
            if (parseDateValue(m[1]).iso === prevIso && classifyHistoryText(m[2].trim()) === 'completed') {
              matchIdx = i;
              break;
            }
          }
        }
        if (matchIdx === -1) {
          for (let i = rawHist.length - 1; i >= 0; i--) {
            const m = rawHist[i].match(/^(\d{4}-\d{2}-\d{2}[^\s·]*)\s*·\s*(.+)$/);
            if (!m) continue;
            if (classifyHistoryText(m[2].trim()) === 'completed') {
              matchIdx = i;
              break;
            }
          }
        }
        if (matchIdx >= 0) {
          const m = rawHist[matchIdx].match(/^(\d{4}-\d{2}-\d{2}[^\s·]*)\s*·\s*(.+)$/);
          rawHist[matchIdx] = `${stamp} · ${m[2].trim()}`;
        } else {
          const st = String(fm['Статус'] || '').trim();
          const label = getStatusGroup(st) === 'completed' && st ? `Завершено (${st})` : 'Завершено';
          rawHist.push(`${stamp} · ${label}`);
        }
        fm['История Library'] = rawHist;
      } else {
        delete fm['Завершено'];
        if (prevIso) {
          const filtered = rawHist.filter((line) => {
            const m = line.match(/^(\d{4}-\d{2}-\d{2}[^\s·]*)\s*·\s*(.+)$/);
            if (!m) return true;
            return !(parseDateValue(m[1]).iso === prevIso && classifyHistoryText(m[2].trim()) === 'completed');
          });
          if (filtered.length) fm['История Library'] = filtered;
          else delete fm['История Library'];
        }
      }
      nextFm = { ...fm };
    });
    this.refreshItemSync(file, nextFm);
    return this.getItem(file.path) || item;
  }

  async updateRating(item, rating) {
    const file = this.app.vault.getAbstractFileByPath(item.path);
    if (!(file instanceof TFile)) return null;
    let nextVal = null;
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      const oldVal = fm['My Rating'] !== undefined && fm['My Rating'] !== null && fm['My Rating'] !== '' ? String(fm['My Rating']) : '—';
      if (rating === null || rating === undefined || rating === '' || Number(rating) <= 0) {
        delete fm['My Rating'];
        nextVal = null;
        if (oldVal !== '—') {
          const arr = toArray(fm['История Library']);
          arr.push(`${new Date().toISOString()} · Оценка: ${oldVal} → —`);
          fm['История Library'] = arr;
        }
      } else {
        const n = Math.min(10, Math.max(1, Number(rating)));
        fm['My Rating'] = n;
        nextVal = n;
        if (oldVal !== String(n)) {
          const arr = toArray(fm['История Library']);
          arr.push(`${new Date().toISOString()} · Оценка: ${oldVal} → ${n}`);
          fm['История Library'] = arr;
        }
      }
    });
    this.refreshItemSync(file);
    const updated = this.getItem(file.path);
    if (updated) updated.myRating = nextVal;
    return updated;
  }

  async toggleFavorite(item) {
    const file = this.app.vault.getAbstractFileByPath(item.path);
    if (!(file instanceof TFile)) return null;
    let next = false;
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      next = !(fm['Любимое'] === true || fm['Любимое'] === 'true');
      if (next) fm['Любимое'] = true;
      else delete fm['Любимое'];
      const arr = toArray(fm['История Library']);
      arr.push(`${new Date().toISOString()} · Любимое: ${next ? 'добавлено' : 'убрано'}`);
      fm['История Library'] = arr;
    });
    this.refreshItemSync(file);
    const updated = this.getItem(file.path);
    if (updated) updated.favorite = next;
    return updated;
  }

  async toggleCollection(item, collName, add) {
    const clean = String(collName || '').trim();
    if (!clean) return item;
    const file = this.app.vault.getAbstractFileByPath(item.path);
    if (!(file instanceof TFile)) return null;
    let nextPods = [];
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      const pods = toArray(fm['Подборки']);
      if (add) {
        if (!pods.includes(clean)) pods.push(clean);
      } else {
        const i = pods.indexOf(clean);
        if (i >= 0) pods.splice(i, 1);
      }
      fm['Подборки'] = pods;
      nextPods = [...pods];
    });
    if (add && !this.statusSet.has(clean)) {
      await this.plugin.ensureCustomCollectionSaved(clean);
    }
    this.refreshItemSync(file);
    const updated = this.getItem(file.path);
    if (updated) {
      updated.collections = nextPods;
      updated.customCollections = nextPods.filter((p) => !this.statusSet.has(p));
    }
    return updated;
  }

  async renameCollection(oldName, newName) {
    const clean = String(newName || '').trim();
    if (!clean || clean === oldName) return;
    const affected = this.items.filter((i) => i.collections.includes(oldName));
    for (const item of affected) {
      await this.app.fileManager.processFrontMatter(item.file, (fm) => {
        const pods = toArray(fm['Подборки']).map((p) => (p === oldName ? clean : p));
        fm['Подборки'] = [...new Set(pods)];
      });
    }
    const list = (this.plugin.settings.customCollections || []).filter((n) => n !== oldName);
    if (!list.includes(clean)) list.push(clean);
    this.plugin.settings.customCollections = list;
    await this.plugin.saveSettings();
    this.rebuildAll();
  }

  async deleteCollection(name) {
    const affected = this.items.filter((i) => i.collections.includes(name));
    for (const item of affected) {
      await this.app.fileManager.processFrontMatter(item.file, (fm) => {
        fm['Подборки'] = toArray(fm['Подборки']).filter((p) => p !== name);
      });
    }
    this.plugin.settings.customCollections = (this.plugin.settings.customCollections || []).filter((n) => n !== name);
    await this.plugin.saveSettings();
    this.rebuildAll();
  }

  refreshItemSync(file, fmOverride = null) {
    const updated = this.buildItem(file, fmOverride);
    if (!updated) return;
    this.byPath.set(file.path, updated);
    const idx = this.items.findIndex((i) => i.path === file.path);
    if (idx >= 0) this.items[idx] = updated;
    else this.items.push(updated);
    this.recomputeDerived();
  }

  async readNoteParts(item) {
    const text = await this.app.vault.read(item.file);
    const { fmRaw, body } = splitFrontmatterAndBody(text);
    return {
      fmRaw,
      body,
      description: extractDescriptionFromBody(body),
      personalNotes: extractPersonalNotes(body),
    };
  }

  async savePersonalNotes(item, notes) {
    const text = await this.app.vault.read(item.file);
    const { fmRaw, body } = splitFrontmatterAndBody(text);
    const updatedBody = replacePersonalNotes(body, notes);
    await this.app.vault.modify(item.file, fmRaw + updatedBody);
  }

  async saveFullBody(item, newBody) {
    const text = await this.app.vault.read(item.file);
    const { fmRaw } = splitFrontmatterAndBody(text);
    await this.app.vault.modify(item.file, fmRaw + newBody);
  }

  async ensureFolderExists(folderPath) {
    const clean = String(folderPath || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (!clean) return;
    const parts = clean.split('/');
    let cur = '';
    for (const part of parts) {
      cur = cur ? `${cur}/${part}` : part;
      const existing = this.app.vault.getAbstractFileByPath(cur);
      if (!existing) {
        try {
          await this.app.vault.createFolder(cur);
        } catch (err) {
          if (!this.app.vault.getAbstractFileByPath(cur)) throw err;
        }
      }
    }
  }

  async allocateUniquePath(folder, baseName, ext) {
    await this.ensureFolderExists(folder);
    const cleanBase = sanitizeFileName(baseName);
    const cleanExt = String(ext || '').replace(/^\./, '');
    let candidate = `${folder}/${cleanBase}.${cleanExt}`;
    let counter = 2;
    while (this.app.vault.getAbstractFileByPath(candidate) && counter < 200) {
      candidate = `${folder}/${cleanBase} (${counter}).${cleanExt}`;
      counter += 1;
    }
    return candidate;
  }

  async downloadCoverToVault(urlOrCandidates, baseName, { overwrite = false } = {}) {
    const list = (Array.isArray(urlOrCandidates) ? urlOrCandidates : [urlOrCandidates])
      .map((u) => String(u || '').trim())
      .filter((u) => /^https?:\/\//i.test(u));
    const unique = [...new Set(list)];
    const coversFolder = this.getCoversFolder();
    await this.ensureFolderExists(coversFolder);

    for (const url of unique) {
      try {
        const res = await requestUrl({
          url,
          throw: false,
          headers: { 'User-Agent': 'FgLibrary/1.0' },
        });
        if (!res || res.status < 200 || res.status >= 300 || !res.arrayBuffer) continue;
        const ct = res.headers?.['content-type'] || res.headers?.['Content-Type'] || '';
        if (!isValidImageBuffer(res.arrayBuffer, ct)) continue;
        const ext = detectImageExtension(res.arrayBuffer, ct);
        if (!ext) continue;
        const cleanBase = sanitizeFileName(baseName);
        let filePath = `${coversFolder}/${cleanBase}.${ext}`;
        const existing = this.app.vault.getAbstractFileByPath(filePath);
        if (existing instanceof TFile && overwrite) {
          await this.app.vault.modifyBinary(existing, res.arrayBuffer);
        } else {
          if (existing) filePath = await this.allocateUniquePath(coversFolder, cleanBase, ext);
          await this.app.vault.createBinary(filePath, res.arrayBuffer);
        }
        return { wikiLink: `[[${filePath}]]`, filePath, sourceUrl: url };
      } catch (err) {
        console.warn('fg-library: cover download failed', url, err);
      }
    }
    return null;
  }

  async saveCoverBufferToVault(arrayBuffer, ext, baseName) {
    const coversFolder = this.getCoversFolder();
    const safeExt = ['jpg', 'png', 'webp', 'gif'].includes(String(ext || '').toLowerCase()) ? String(ext).toLowerCase() : 'png';
    const filePath = await this.allocateUniquePath(coversFolder, baseName, safeExt);
    await this.app.vault.createBinary(filePath, arrayBuffer);
    return { wikiLink: `[[${filePath}]]`, filePath };
  }

  hasValidLocalCover(fm, sourcePath) {
    const coverProp = this.getCoverProp();
    const raw = fm?.[coverProp] ?? fm?.Cover;
    if (!raw) return false;
    const s = String(raw).trim();
    if (!s || /^https?:\/\//i.test(s)) return false;
    const wiki = s.match(/\[\[(.+?)(?:\|[^\]]*)?\]\]/);
    const target = wiki ? wiki[1].trim() : s;
    const dest = this.app.metadataCache.getFirstLinkpathDest(target, sourcePath);
    if (dest instanceof TFile) return true;
    const direct = this.app.vault.getAbstractFileByPath(target);
    return direct instanceof TFile;
  }

  async createTitleNote(category, draft) {
    if (!category || !draft?.title?.trim()) throw new Error('Не указана категория или название');
    const title = draft.title.trim();
    const filePath = await this.allocateUniquePath(category.folder, title, 'md');
    const desc = String(draft.description || '').trim();
    const initialBody = desc ? `${formatDescriptionCallout(desc)}\n` : '';

    let coverValue = '';
    let coverSourceUrl = '';
    const candidates = [
      ...(draft.coverUrl ? [draft.coverUrl] : []),
      ...(Array.isArray(draft.coverCandidates) ? draft.coverCandidates : []),
    ].filter(Boolean);

    if (candidates.length) {
      if (this.plugin.settings.localCovers !== false) {
        const dl = await this.downloadCoverToVault(candidates, title);
        if (dl) {
          coverValue = dl.wikiLink;
          coverSourceUrl = dl.sourceUrl;
        } else {
          coverValue = candidates[0];
          coverSourceUrl = candidates[0];
        }
      } else {
        coverValue = candidates[0];
        coverSourceUrl = candidates[0];
      }
    }

    const file = await this.app.vault.create(filePath, initialBody);
    const coverProp = this.getCoverProp();
    const status = String(draft.status || pickDefaultStatus(category.typeValue)).trim();
    const aliases = toArray(draft.aliases).filter((a) => a !== title);
    const genres = toArray(draft.genres);
    const creators = toArray(draft.creators);
    const cast = toArray(draft.cast);
    const country = toArray(draft.country);
    const platforms = toArray(draft.platforms);
    const url = String(draft.url || '').trim();
    const projectLinks = [...new Set([url, ...toArray(draft.projectLinks)].filter(Boolean))];
    const hasMeta = Boolean(draft.year || genres.length || creators.length || desc || coverValue || (draft.ratings && Object.keys(draft.ratings).length));

    let nextFm = null;
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      fm.Type = category.typeValue;
      fm.Name = title;
      if (aliases.length) fm.aliases = aliases;
      fm.Date = formatDdMmYyyy();
      if (url) fm.URL = url;
      if (projectLinks.length) fm['Project Links'] = projectLinks;
      if (draft.year) fm.Year = Number(draft.year);
      if (creators.length) fm.Creator = creators;
      if (cast.length) fm.Cast = cast;
      if (genres.length) fm.Genre = genres;
      if (country.length) fm.Country = country;
      if (platforms.length) fm.Platforms = platforms;
      if (draft.runtime) fm.Runtime = Number(draft.runtime);
      if (supportsProgress(category) && draft.totalProgress && Number(draft.totalProgress) > 0) {
        fm.Progress = `0/${Number(draft.totalProgress)}`;
      }
      if (Array.isArray(draft.seasons) && draft.seasons.length) {
        fm['Сезоны'] = formatSeasons(draft.seasons);
        const sum = sumSeasonsProgress(draft.seasons);
        if (sum.total > 0) fm.Progress = `${sum.watched}/${sum.total}`;
      }
      if (draft.universe) fm['Вселенная'] = String(draft.universe).trim();
      if (draft.universeRole) fm['Связь'] = String(draft.universeRole).trim();
      if (draft.universeOrder !== undefined && draft.universeOrder !== null && Number.isFinite(Number(draft.universeOrder))) {
        fm['Порядок'] = Number(draft.universeOrder);
      }
      if (draft.source) fm.Source = String(draft.source);
      if (draft.sourceId) fm['Source ID'] = String(draft.sourceId);
      if (coverValue) fm[coverProp] = coverValue;
      if (coverSourceUrl) fm['Источник обложки'] = coverSourceUrl;
      if (draft.ratings && typeof draft.ratings === 'object') {
        for (const [k, v] of Object.entries(draft.ratings)) {
          if (v !== undefined && v !== null && v !== '') fm[k] = v;
        }
      }
      if (draft.trailer) fm.Trailer = String(draft.trailer);
      if (Array.isArray(draft.gallery) && draft.gallery.length) fm.Gallery = draft.gallery.slice(0, 8);
      fm['Без метаданных'] = !hasMeta;
      fm.tags = ['медиатека'];
      applyStatusTransitionToFm(fm, status, {
        statusSet: this.statusSet,
        finishedDate: draft.finishedDate,
        isCreate: true,
      });
      nextFm = { ...fm };
    });

    this.statusSet.add(status);
    this.refreshItemSync(file, nextFm);
    return this.getItem(file.path);
  }

  async mergeMetadataIntoItem(item, fetched) {
    const file = this.app.vault.getAbstractFileByPath(item.path);
    if (!(file instanceof TFile)) throw new Error('Файл карточки не найден');
    if (!fetched) throw new Error('Не удалось получить данные');

    const currentFm = this.app.metadataCache.getFileCache(file)?.frontmatter || {};
    const coverProp = this.getCoverProp();
    const hasLocal = this.hasValidLocalCover(currentFm, file.path);
    const currentCoverRaw = String(currentFm[coverProp] ?? currentFm.Cover ?? '').trim();
    const needCover = !hasLocal && (this.plugin.settings.localCovers !== false || !currentCoverRaw);

    let coverWikiLink = '';
    let coverSourceUrl = '';
    const coverCandidates = [
      ...(Array.isArray(fetched.coverCandidates) ? fetched.coverCandidates : []),
      ...(fetched.coverUrl ? [fetched.coverUrl] : []),
    ].filter(Boolean);

    if (needCover && coverCandidates.length) {
      if (this.plugin.settings.localCovers !== false) {
        const dl = await this.downloadCoverToVault(coverCandidates, item.title || file.basename);
        if (dl) {
          coverWikiLink = dl.wikiLink;
          coverSourceUrl = dl.sourceUrl;
        }
      } else if (!currentCoverRaw) {
        coverWikiLink = coverCandidates[0];
        coverSourceUrl = coverCandidates[0];
      }
    }

    let changedFields = [];
    let nextFm = null;
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      changedFields = applyMetadataMergeToFm(fm, fetched, {
        coverProp,
        coverWikiLink,
        coverSourceUrl,
        preferLocalCover: this.plugin.settings.localCovers !== false,
        allowProgress: supportsProgress(item.category),
      });
      nextFm = { ...fm };
    });

    // Safely update description in note body without touching ## Личные заметки
    if (fetched.description) {
      const text = await this.app.vault.read(file);
      const { fmRaw, body } = splitFrontmatterAndBody(text);
      const res = upsertDescriptionInBody(body, fetched.description, { allowReplaceNonRussian: true });
      if (res.changed) {
        await this.app.vault.modify(file, fmRaw + res.body);
        changedFields.push('описание');
      }
    }

    this.refreshItemSync(file, nextFm);
    return { item: this.getItem(file.path) || item, changedFields: [...new Set(changedFields)] };
  }

  async setItemCover(item, { mode, url, vaultPath, arrayBuffer, ext }) {
    const file = this.app.vault.getAbstractFileByPath(item.path);
    if (!(file instanceof TFile)) throw new Error('Файл карточки не найден');
    const coverProp = this.getCoverProp();
    let coverValue = '';
    let coverSourceUrl = '';

    if (mode === 'url') {
      const cleanUrl = String(url || '').trim();
      if (!/^https?:\/\//i.test(cleanUrl)) throw new Error('Укажите корректный URL (http:// или https://)');
      if (this.plugin.settings.localCovers !== false) {
        const dl = await this.downloadCoverToVault([cleanUrl], item.title || file.basename, { overwrite: false });
        if (!dl) throw new Error('Не удалось скачать изображение по этой ссылке');
        coverValue = dl.wikiLink;
        coverSourceUrl = dl.sourceUrl;
      } else {
        coverValue = cleanUrl;
        coverSourceUrl = cleanUrl;
      }
    } else if (mode === 'vault') {
      const cleanPath = String(vaultPath || '').trim();
      if (!cleanPath) throw new Error('Файл не выбран');
      coverValue = `[[${cleanPath}]]`;
    } else if (mode === 'buffer') {
      if (!arrayBuffer || arrayBuffer.byteLength <= 0) throw new Error('Буфер изображения пуст');
      const saved = await this.saveCoverBufferToVault(arrayBuffer, ext || 'png', item.title || file.basename);
      coverValue = saved.wikiLink;
    } else {
      throw new Error('Неизвестный способ загрузки обложки');
    }

    let nextFm = null;
    await this.app.fileManager.processFrontMatter(file, (fm) => {
      fm[coverProp] = coverValue;
      if (coverSourceUrl) fm['Источник обложки'] = coverSourceUrl;
      else if (mode === 'buffer' || mode === 'vault') delete fm['Источник обложки'];
      if (coverProp !== 'Cover' && fm.Cover !== undefined) delete fm.Cover;
      nextFm = { ...fm };
    });

    this.refreshItemSync(file, nextFm);
    return this.getItem(file.path) || item;
  }
}

// Pure merge helper: never overwrites user fields (status, my rating, shelves, dates, notes, unknown keys).
function applyMetadataMergeToFm(fm, fetched, { coverProp = 'Cover', coverWikiLink = '', coverSourceUrl = '', preferLocalCover = true, allowProgress = supportsProgress({ typeValue: fm.Type }) } = {}) {
  const changed = [];
  const fillIfEmpty = (key, val, label) => {
    if (isEmptyFmVal(val)) return;
    if (isEmptyFmVal(fm[key])) {
      fm[key] = Array.isArray(val) ? [...val] : val;
      changed.push(label || key);
    }
  };

  fillIfEmpty('Year', fetched.year ? Number(fetched.year) : null, 'год');
  fillIfEmpty('Genre', toArray(fetched.genres), 'жанры');
  fillIfEmpty('Creator', toArray(fetched.creators), 'автор/студия');
  fillIfEmpty('Cast', toArray(fetched.cast), 'актёры');
  fillIfEmpty('Country', toArray(fetched.country), 'страна');
  fillIfEmpty('Platforms', toArray(fetched.platforms), 'платформы');
  fillIfEmpty('Runtime', fetched.runtime ? Number(fetched.runtime) : null, 'хронометраж');
  fillIfEmpty('URL', fetched.url, 'URL');
  fillIfEmpty('Source', fetched.source, 'источник');
  fillIfEmpty('Source ID', fetched.sourceId, 'ID источника');
  fillIfEmpty('Trailer', fetched.trailer, 'трейлер');
  if (Array.isArray(fetched.gallery) && fetched.gallery.length && isEmptyFmVal(fm.Gallery)) {
    fm.Gallery = fetched.gallery.slice(0, 8);
    changed.push('галерея');
  }
  if (allowProgress && fetched.totalProgress && Number(fetched.totalProgress) > 0 && isEmptyFmVal(fm.Progress)) {
    fm.Progress = `0/${Number(fetched.totalProgress)}`;
    changed.push('прогресс');
  }
  if (Array.isArray(fetched.seasons) && fetched.seasons.length) {
    const prevRaw = formatSeasons(parseSeasons(fm['Сезоны']));
    const merged = mergeSeasons(fm['Сезоны'], fetched.seasons);
    const nextRaw = formatSeasons(merged);
    if (JSON.stringify(prevRaw) !== JSON.stringify(nextRaw)) {
      fm['Сезоны'] = nextRaw;
      changed.push('сезоны');
      const sum = sumSeasonsProgress(merged);
      if (allowProgress && sum.total > 0) {
        const curProg = parseProgress(fm.Progress);
        if (curProg.current === null || (curProg.total === null || sum.total > curProg.total)) {
          const curVal = curProg.current !== null && curProg.current > 0 ? curProg.current : sum.watched;
          fm.Progress = `${Math.min(curVal, sum.total)}/${sum.total}`;
        }
      }
    }
  }
  if (fetched.ratings && typeof fetched.ratings === 'object') {
    for (const [k, v] of Object.entries(fetched.ratings)) {
      if (v !== undefined && v !== null && v !== '' && isEmptyFmVal(fm[k])) {
        fm[k] = v;
        changed.push(k);
      }
    }
  }
  // Merge aliases without duplicates
  const fetchedAliases = toArray(fetched.aliases).filter((a) => a && a !== fm.Name);
  if (fetchedAliases.length) {
    const existing = toArray(fm.aliases);
    const merged = [...existing];
    let added = false;
    for (const a of fetchedAliases) {
      if (!merged.includes(a)) {
        merged.push(a);
        added = true;
      }
    }
    if (added) {
      fm.aliases = merged;
      changed.push('алиасы');
    }
  }
  // Merge Project Links without duplicates
  const fetchedLinks = toArray(fetched.projectLinks).filter(Boolean);
  if (fetchedLinks.length) {
    const existing = toArray(fm['Project Links']);
    const merged = [...existing];
    let added = false;
    for (const l of fetchedLinks) {
      if (!merged.includes(l)) {
        merged.push(l);
        added = true;
      }
    }
    if (added) {
      fm['Project Links'] = merged;
      changed.push('ссылки');
    }
  }
  // Cover: set only if provided by caller (caller checks whether local cover is missing)
  if (coverWikiLink) {
    const cur = String(fm[coverProp] ?? fm.Cover ?? '').trim();
    const isRemoteCur = /^https?:\/\//i.test(cur);
    if (!cur || (preferLocalCover && isRemoteCur) || (!coverWikiLink.startsWith('http') && cur !== coverWikiLink)) {
      fm[coverProp] = coverWikiLink;
      if (coverSourceUrl) fm['Источник обложки'] = coverSourceUrl;
      changed.push('обложка');
    }
  }
  if (changed.length && fm['Без метаданных'] === true) {
    fm['Без метаданных'] = false;
  }
  return changed;
}

function el(parent, tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined && text !== null) node.textContent = String(text);
  if (parent) parent.appendChild(node);
  return node;
}

function releaseDetachedModalScopes(app) {
  try {
    const km = app?.keymap;
    if (!km || typeof km.getWindowStack !== 'function' || typeof km.popScope !== 'function') return;
    const stack = km.getWindowStack(window);
    let guard = 0;
    while (stack?.scope && guard < 10) {
      const s = stack.scope;
      if (s.tabFocusContainerEl && s.tabFocusContainerEl.isConnected === false) {
        km.popScope(s);
        guard += 1;
      } else {
        break;
      }
    }
  } catch {
    // ignore Obsidian internal keymap differences
  }
}

function iconSpan(parent, iconName, cls) {
  const span = el(parent, 'span', cls);
  setIcon(span, iconName);
  return span;
}

function renderCoverBox(parent, item, extraCls = '') {
  const box = el(parent, 'div', `fgl-cover ${extraCls}`.trim());
  const isWideCat = item.category?.typeValue === 'Material';
  if (isWideCat) box.classList.add('is-wide-slot');

  const fallbackList = Array.isArray(item.coverFallbacks) ? item.coverFallbacks : [];
  let fallbackIdx = 0;

  if (!item.coverUrl && !fallbackList.length) {
    const fb = el(box, 'div', 'fgl-cover-fallback');
    el(fb, 'div', 'fgl-cover-fallback-cat', item.category?.name || '');
    el(fb, 'div', 'fgl-cover-fallback-title', item.title);
    return box;
  }

  const initialUrl = item.coverUrl || fallbackList[fallbackIdx++];

  const bg = el(box, 'img', 'fgl-cover-bg');
  bg.alt = '';
  bg.loading = 'lazy';
  bg.decoding = 'async';
  bg.src = initialUrl;

  const img = el(box, 'img', 'fgl-cover-img');
  img.alt = item.title;
  img.loading = 'lazy';
  img.decoding = 'async';
  img.src = initialUrl;

  img.addEventListener('load', () => {
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      const ratio = img.naturalWidth / img.naturalHeight;
      if (ratio > 1.15 && !isWideCat) {
        box.classList.add('is-landscape');
      } else {
        box.classList.remove('is-landscape');
      }
    }
  });
  img.addEventListener('error', () => {
    if (fallbackIdx < fallbackList.length) {
      const nextUrl = fallbackList[fallbackIdx++];
      bg.src = nextUrl;
      img.src = nextUrl;
      return;
    }
    bg.remove();
    img.remove();
    const fb = el(box, 'div', 'fgl-cover-fallback');
    el(fb, 'div', 'fgl-cover-fallback-cat', item.category?.name || '');
    el(fb, 'div', 'fgl-cover-fallback-title', item.title);
  });
  return box;
}

class FgLibraryView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.index = plugin.index;
    this.activeTab = 'now'; // now | catalog | collections | stats
    this.statsSubtab = 'stats'; // stats | diary
    this.recStrategy = 'genres'; // genres | rating | old
    this.recCat = '';
    this.recSeed = 0;

    this.filters = {
      cat: '', // '' = all, or typeValue
      query: '',
      status: '', // '' | 'group:active' | exact status
      genre: '',
      yearFrom: '',
      yearTo: '',
      minRating: '',
      myRatingMode: '', // '' | rated | unrated | fav
      collection: '',
      finishedYear: '',
      sortKey: 'dateAdded', // dateAdded | myRating | externalRating | year | title | progress
      sortAsc: false,
      viewMode: 'grid', // grid | table
      groupUniverses: true,
    };

    this.statsYear = ''; // '' = all time, or '2026', '2025', ...

    this.diaryFilters = {
      cat: '',
      period: 'all', // 7 | 30 | 365 | all
      kind: 'all', // all | completed | rating | status | added
    };

    this.selectedShelf = null; // { name, isSystem }
    this.showSystemShelves = false;
    this.renderedLimit = PAGE_SIZE_GRID;
    this.currentFiltered = [];
    this.observer = null;
    this.rootEl = null;
    this.mainEl = null;
    this.searchInput = null;
    this.overlayEl = null;
    this.overlayCleanup = null;
    this.openDetailItemPath = null;
    this.noteSaveTimer = null;
    this.searchTimer = null;
    this.yearTimer = null;
    this.keyHandler = null;
    this.wheelHandler = null;
    this.gridColsTimer = null;
    this.gridColsHudEl = null;
    this.gridColsHudTimer = null;
    this.openDropdownEl = null;
    this.openDropdownBtn = null;
    this.dropdownOutsideHandler = null;
    this.dropdownScrollHandler = null;
    this.pointerGuardHandler = null;
    this.catalogResultsEl = null;
    this.catalogMetaEl = null;
  }

  getViewType() {
    return VIEW_TYPE;
  }

  getDisplayText() {
    return 'Медиатека';
  }

  getIcon() {
    return 'clapperboard';
  }

  async onOpen() {
    this.contentEl.empty();
    this.contentEl.addClass('fgl-view-content');
    this.rootEl = el(this.contentEl, 'div', 'fgl-root');
    this.applyGridCols();
    releaseDetachedModalScopes(this.app);

    this.pointerGuardHandler = () => {
      releaseDetachedModalScopes(this.app);
    };
    this.rootEl.addEventListener('pointerdown', this.pointerGuardHandler, true);

    this.wheelHandler = (e) => {
      if (!(e.ctrlKey || e.metaKey) || !e.deltaY) return;
      if (this.overlayEl || this.openDropdownEl) return;
      const grid = e.target.closest?.('.fgl-grid') || this.mainEl?.querySelector('.fgl-grid');
      if (!grid) return;

      e.preventDefault();
      e.stopPropagation();

      const rawCurrent = Number.isInteger(this.plugin.settings.gridCols)
        ? this.plugin.settings.gridCols
        : (getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).filter(Boolean).length || 6);
      const next = Math.min(GRID_COLS_MAX, Math.max(GRID_COLS_MIN, rawCurrent + (e.deltaY > 0 ? 1 : -1)));
      this.showGridColsHud(next);
      if (next === this.plugin.settings.gridCols) return;

      this.plugin.settings.gridCols = next;
      this.applyGridCols();
      clearTimeout(this.gridColsTimer);
      this.gridColsTimer = setTimeout(() => {
        this.gridColsTimer = null;
        this.plugin.saveSettings();
      }, 250);
    };
    this.rootEl.addEventListener('wheel', this.wheelHandler, { passive: false, capture: true });

    this.index.onUpdate = () => {
      if (!this.openDetailItemPath) this.renderMain(true);
    };

    this.renderTopbar();
    this.mainEl = el(this.rootEl, 'div', 'fgl-main');
    this.renderMain();

    this.keyHandler = (e) => {
      if (!this.rootEl || !this.rootEl.isConnected) return;
      if (!this.containerEl.contains(document.activeElement) && this.app.workspace.activeLeaf !== this.leaf) return;

      if (e.key === 'Escape') {
        if (this.openDropdownEl) {
          e.preventDefault();
          e.stopPropagation();
          this.closeDropdown();
          return;
        }
        const activeRwCal = this.overlayEl?.querySelector('.fgl-rw-cal-btn.is-active');
        if (activeRwCal && e.target?.closest?.('.fgl-rw-date-pop')) {
          e.preventDefault();
          e.stopPropagation();
          activeRwCal.click();
          return;
        }
        if (this.overlayEl) {
          e.preventDefault();
          e.stopPropagation();
          const wasDetail = Boolean(this.openDetailItemPath);
          this.closeOverlay();
          if (wasDetail) this.renderMain(true);
        }
        return;
      }
      const isInputFocused = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName || '');
      if (e.key === '/' && !isInputFocused && !this.overlayEl) {
        e.preventDefault();
        this.focusSearch();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && !this.overlayEl) {
        e.preventDefault();
        this.focusSearch();
      }
    };
    window.addEventListener('keydown', this.keyHandler, true);
  }

  async onClose() {
    this.closeOverlay();
    this.closeDropdown();
    if (this.keyHandler) window.removeEventListener('keydown', this.keyHandler, true);
    if (this.rootEl && this.pointerGuardHandler) {
      this.rootEl.removeEventListener('pointerdown', this.pointerGuardHandler, true);
    }
    if (this.rootEl && this.wheelHandler) {
      this.rootEl.removeEventListener('wheel', this.wheelHandler, { capture: true });
    }
    if (this.gridColsTimer) {
      clearTimeout(this.gridColsTimer);
      this.gridColsTimer = null;
      this.plugin.saveSettings();
    }
    clearTimeout(this.gridColsHudTimer);
    if (this.observer) this.observer.disconnect();
    clearTimeout(this.noteSaveTimer);
    clearTimeout(this.searchTimer);
    clearTimeout(this.yearTimer);
    if (this.index.onUpdate) this.index.onUpdate = null;
  }

  applyGridCols() {
    if (!this.rootEl) return;
    const cols = this.plugin.settings.gridCols;
    if (Number.isInteger(cols) && cols >= GRID_COLS_MIN && cols <= GRID_COLS_MAX) {
      this.rootEl.classList.add('has-custom-grid-cols');
      this.rootEl.style.setProperty('--fgl-grid-cols', String(cols));
    } else {
      this.rootEl.classList.remove('has-custom-grid-cols');
      this.rootEl.style.removeProperty('--fgl-grid-cols');
    }
  }

  showGridColsHud(cols) {
    if (!this.rootEl) return;
    if (!this.gridColsHudEl || !this.gridColsHudEl.isConnected) {
      this.gridColsHudEl = el(this.rootEl, 'div', 'fgl-cols-hud');
    }
    this.gridColsHudEl.textContent = `${cols} в ряду`;
    this.gridColsHudEl.classList.add('is-visible');
    clearTimeout(this.gridColsHudTimer);
    this.gridColsHudTimer = setTimeout(() => {
      this.gridColsHudEl?.classList.remove('is-visible');
    }, 900);
  }

  closeDropdown() {
    if (this.openDropdownEl) {
      this.openDropdownEl.remove();
      this.openDropdownEl = null;
    }
    if (this.openDropdownBtn) {
      this.openDropdownBtn.classList.remove('is-open');
      this.openDropdownBtn = null;
    }
    if (this.dropdownOutsideHandler) {
      window.removeEventListener('pointerdown', this.dropdownOutsideHandler, true);
      this.dropdownOutsideHandler = null;
    }
    if (this.dropdownScrollHandler && this.rootEl) {
      this.rootEl.removeEventListener('scroll', this.dropdownScrollHandler, true);
      this.dropdownScrollHandler = null;
    }
  }

  createDropdown(parent, { value, items, placeholder = '', searchable = false, searchPlaceholder = 'Поиск…', allowCreate = false, highlightActive = true, className = '', onChange }) {
    let currentValue = value;
    const getSelected = () => items.find((it) => !it.isGroup && String(it.value) === String(currentValue));
    const selected = getSelected();
    const displayText = selected ? selected.label : placeholder;
    const isActive = highlightActive && currentValue !== '' && currentValue !== null && currentValue !== undefined && selected && String(selected.value) !== '';

    const btn = el(parent, 'button', `fgl-dd-btn ${className} ${isActive ? 'is-active' : ''}`.trim());
    btn.type = 'button';
    el(btn, 'span', 'fgl-dd-label', displayText);
    iconSpan(btn, 'chevron-down', 'fgl-dd-chev');

    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      releaseDetachedModalScopes(this.app);

      if (this.openDropdownBtn === btn) {
        this.closeDropdown();
        return;
      }
      this.closeDropdown();

      const menu = el(this.rootEl, 'div', 'fgl-dd-menu');
      let searchInp = null;
      if (searchable) {
        const sw = el(menu, 'div', 'fgl-dd-search-wrap');
        searchInp = el(sw, 'input', 'fgl-dd-search');
        searchInp.type = 'text';
        searchInp.placeholder = searchPlaceholder;
      }

      const listEl = el(menu, 'div', 'fgl-dd-list');
      const renderItems = (filterText = '') => {
        listEl.innerHTML = '';
        const rawQ = filterText.trim();
        const q = rawQ.toLowerCase();
        let lastGroupHeader = null;
        let shownCount = 0;

        for (const it of items) {
          if (it.isGroup) {
            lastGroupHeader = it.label;
            continue;
          }
          if (q && !String(it.label).toLowerCase().includes(q)) continue;
          if (lastGroupHeader) {
            el(listEl, 'div', 'fgl-dd-group', lastGroupHeader);
            lastGroupHeader = null;
          }
          const isSel = String(it.value) === String(currentValue);
          const row = el(listEl, 'button', `fgl-dd-item ${isSel ? 'is-selected' : ''}`);
          row.type = 'button';
          const main = el(row, 'span', 'fgl-dd-item-main');
          if (it.dot) el(main, 'span', `fgl-dd-dot is-${it.dot}`);
          el(main, 'span', 'fgl-dd-item-text', it.label);
          if (isSel) iconSpan(row, 'check', 'fgl-dd-check');
          row.addEventListener('click', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            currentValue = it.value;
            const lbl = btn.querySelector('.fgl-dd-label');
            if (lbl) lbl.textContent = it.label;
            this.closeDropdown();
            onChange(it.value);
          });
          shownCount += 1;
        }
        const hasExact = !!rawQ && items.some((it) => !it.isGroup && String(it.label).trim().toLowerCase() === q);
        if (allowCreate && rawQ && !hasExact) {
          const createRow = el(listEl, 'button', 'fgl-dd-item fgl-dd-create');
          createRow.type = 'button';
          const main = el(createRow, 'span', 'fgl-dd-item-main');
          iconSpan(main, 'plus', 'fgl-dd-create-ico');
          el(main, 'span', 'fgl-dd-item-text', `Создать «${rawQ}»`);
          createRow.addEventListener('click', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            this.closeDropdown();
            onChange(rawQ);
          });
          shownCount += 1;
        }
        if (!shownCount) {
          el(listEl, 'div', 'fgl-dd-empty', allowCreate && !rawQ ? 'Введите название новой подборки' : 'Ничего не найдено');
        }
      };

      renderItems('');
      if (searchInp) {
        searchInp.addEventListener('input', () => renderItems(searchInp.value));
        searchInp.addEventListener('pointerdown', (ev) => ev.stopPropagation());
        searchInp.addEventListener('keydown', (e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            this.closeDropdown();
            return;
          }
          if (e.key === 'Enter') {
            const rawQ = searchInp.value.trim();
            if (!rawQ) return;
            const q = rawQ.toLowerCase();
            const exact = items.find((it) => !it.isGroup && String(it.label).trim().toLowerCase() === q);
            if (exact) {
              e.preventDefault();
              this.closeDropdown();
              onChange(exact.value);
            } else if (allowCreate) {
              e.preventDefault();
              this.closeDropdown();
              onChange(rawQ);
            }
          }
        });
      }

      // Position menu relative to .fgl-root
      const rootRect = this.rootEl.getBoundingClientRect();
      const btnRect = btn.getBoundingClientRect();
      const minW = Math.max(btnRect.width, 200);
      menu.style.minWidth = `${Math.round(minW)}px`;

      let left = btnRect.left - rootRect.left;
      let top = btnRect.bottom - rootRect.top + 6;
      const maxW = Math.max(360, btnRect.width);
      menu.style.maxWidth = `${Math.round(maxW)}px`;
      const menuW = Math.min(Math.max(minW, menu.offsetWidth || minW), maxW);
      if (left + menuW > rootRect.width - 12) {
        left = Math.max(12, rootRect.width - menuW - 12);
      }
      const spaceBelow = rootRect.height - (btnRect.bottom - rootRect.top) - 16;
      const spaceAbove = btnRect.top - rootRect.top - 16;
      if (spaceBelow < 240 && spaceAbove > spaceBelow) {
        menu.style.maxHeight = `${Math.min(400, Math.max(160, spaceAbove))}px`;
        menu.style.top = 'auto';
        menu.style.bottom = `${Math.round(rootRect.bottom - btnRect.top + 6)}px`;
      } else {
        menu.style.maxHeight = `${Math.min(400, Math.max(160, spaceBelow))}px`;
        menu.style.top = `${Math.round(top)}px`;
      }
      menu.style.left = `${Math.round(left)}px`;

      const selRow = listEl.querySelector('.fgl-dd-item.is-selected');
      if (selRow) selRow.scrollIntoView({ block: 'nearest' });

      btn.classList.add('is-open');
      this.openDropdownEl = menu;
      this.openDropdownBtn = btn;

      this.dropdownOutsideHandler = (ev) => {
        if (!this.openDropdownEl) return;
        if (this.openDropdownEl.contains(ev.target) || btn.contains(ev.target)) return;
        this.closeDropdown();
      };
      window.addEventListener('pointerdown', this.dropdownOutsideHandler, true);
      this.dropdownScrollHandler = (ev) => {
        if (!this.openDropdownEl || this.openDropdownEl.contains(ev.target)) return;
        this.closeDropdown();
      };
      this.rootEl.addEventListener('scroll', this.dropdownScrollHandler, true);

      if (searchInp) setTimeout(() => searchInp.focus(), 10);
    });

    return btn;
  }

  focusSearch() {
    if (this.searchInput) {
      this.searchInput.focus();
      this.searchInput.select();
    }
  }

  renderTopbar() {
    const old = this.rootEl.querySelector('.fgl-topbar');
    if (old) old.remove();

    const bar = el(this.rootEl, 'header', 'fgl-topbar');
    const brand = el(bar, 'div', 'fgl-brand');
    const mark = el(brand, 'div', 'fgl-brand-mark');
    setIcon(mark, 'clapperboard');
    el(brand, 'span', '', 'Медиатека');
    brand.addEventListener('click', () => {
      this.activeTab = 'now';
      this.renderTopbar();
      this.renderMain();
    });

    const nav = el(bar, 'nav', 'fgl-nav');
    const tabs = [
      { id: 'now', label: 'Сейчас', icon: 'play-circle' },
      { id: 'catalog', label: 'Каталог', icon: 'layout-grid' },
      { id: 'collections', label: 'Коллекции', icon: 'folder-heart' },
      { id: 'stats', label: 'Дневник и статистика', icon: 'bar-chart-3' },
    ];
    for (const t of tabs) {
      const btn = el(nav, 'button', `fgl-nav-btn ${this.activeTab === t.id ? 'is-active' : ''}`);
      iconSpan(btn, t.icon);
      el(btn, 'span', '', t.label);
      btn.addEventListener('click', () => {
        this.activeTab = t.id;
        if (t.id !== 'collections') this.selectedShelf = null;
        this.renderTopbar();
        this.renderMain();
      });
    }

    el(bar, 'div', 'fgl-topbar-spacer');

    const sw = el(bar, 'div', 'fgl-search-wrap');
    iconSpan(sw, 'search', 'fgl-search-icon');
    const input = el(sw, 'input', 'fgl-search-input');
    input.type = 'text';
    input.placeholder = 'Поиск: название, алиас, автор…';
    input.value = this.filters.query;
    this.searchInput = input;

    const kbd = el(sw, 'span', 'fgl-search-kbd', '/');
    const clearBtn = el(sw, 'button', 'fgl-search-clear');
    setIcon(clearBtn, 'x');
    const syncSearchDecor = () => {
      const has = input.value.length > 0;
      clearBtn.style.display = has ? 'grid' : 'none';
      kbd.style.display = has ? 'none' : 'block';
    };
    syncSearchDecor();

    input.addEventListener('input', () => {
      syncSearchDecor();
      clearTimeout(this.searchTimer);
      this.searchTimer = setTimeout(() => {
        this.filters.query = input.value;
        this.renderedLimit = this.filters.viewMode === 'table' ? PAGE_SIZE_TABLE : PAGE_SIZE_GRID;
        if (this.activeTab !== 'catalog' && input.value.trim()) {
          this.activeTab = 'catalog';
          this.syncNavActive();
        }
        this.renderMain();
      }, 120);
    });
    clearBtn.addEventListener('click', () => {
      input.value = '';
      this.filters.query = '';
      syncSearchDecor();
      this.renderMain();
      input.focus();
    });

    const addBtn = el(bar, 'button', 'fgl-btn is-primary fgl-icon-btn');
    addBtn.title = 'Добавить';
    addBtn.setAttribute('aria-label', 'Добавить');
    setIcon(addBtn, 'plus');
    addBtn.addEventListener('click', () => this.openAddModal(this.filters.cat));

    const luckyBtn = el(bar, 'button', 'fgl-lucky-btn');
    luckyBtn.title = 'Мне повезёт';
    luckyBtn.setAttribute('aria-label', 'Мне повезёт');
    setIcon(luckyBtn, 'dices');
    luckyBtn.addEventListener('click', () => this.openLuckyModal());

    const refreshBtn = el(bar, 'button', 'fgl-icon-btn');
    refreshBtn.title = 'Обновить индекс медиатеки';
    setIcon(refreshBtn, 'refresh-cw');
    refreshBtn.addEventListener('click', () => {
      this.index.rebuildAll();
      this.renderMain(true);
      new Notice(`Медиатека обновлена: ${this.index.items.length} тайтлов`);
    });

    const settingsBtn = el(bar, 'button', 'fgl-icon-btn');
    settingsBtn.title = 'Настройки FgLibrary';
    setIcon(settingsBtn, 'settings');
    settingsBtn.addEventListener('click', () => {
      if (this.app.setting?.open) {
        this.app.setting.open();
        this.app.setting.openTabById?.(this.plugin.manifest.id);
      }
    });

    if (this.mainEl && bar.nextSibling !== this.mainEl) {
      this.rootEl.insertBefore(bar, this.mainEl);
    }
  }

  syncNavActive() {
    const btns = this.rootEl.querySelectorAll('.fgl-nav-btn');
    const order = ['now', 'catalog', 'collections', 'stats'];
    btns.forEach((b, i) => b.classList.toggle('is-active', order[i] === this.activeTab));
  }

  renderMain(preserveScroll = false) {
    if (!this.mainEl) return;
    this.closeDropdown();
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
    const prevScroll = preserveScroll ? this.mainEl.scrollTop : 0;
    this.mainEl.innerHTML = '';

    if (this.activeTab === 'now') this.renderNowTab();
    else if (this.activeTab === 'catalog') this.renderCatalogTab();
    else if (this.activeTab === 'collections') this.renderCollectionsTab();
    else if (this.activeTab === 'stats') this.renderStatsTab();

    if (preserveScroll) this.mainEl.scrollTop = prevScroll;
    else this.mainEl.scrollTop = 0;
  }

  // ==================== TAB 1: NOW ====================

  renderNowTab() {
    const all = this.index.items;
    const activeItems = all
      .filter((i) => i.statusGroup === 'active')
      .sort((a, b) => (b.dateAdded.ts || 0) - (a.dateAdded.ts || 0));
    const completedItems = all.filter((i) => i.statusGroup === 'completed');
    const ratedItems = all.filter((i) => i.myRating !== null);
    const avgRating = ratedItems.length
      ? (ratedItems.reduce((s, i) => s + i.myRating, 0) / ratedItems.length).toFixed(1)
      : '—';

    // Compact summary cards
    const strip = el(this.mainEl, 'div', 'fgl-summary-bar');
    const makeSummary = (label, value, sub, color, onClick) => {
      const card = el(strip, 'div', 'fgl-summary-card');
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');
      const head = el(card, 'div', 'fgl-summary-head');
      el(head, 'span', 'fgl-summary-label', label);
      const dot = el(head, 'span', 'fgl-summary-dot');
      dot.style.background = color;
      const foot = el(card, 'div', 'fgl-summary-foot');
      el(foot, 'span', 'fgl-summary-value', String(value));
      el(foot, 'span', 'fgl-summary-sub', sub);
      if (onClick) {
        card.addEventListener('click', onClick);
        card.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onClick();
          }
        });
      }
    };
    makeSummary('В процессе', activeItems.length, 'активных тайтлов', '#ec4899', () => {
      this.openCatalogWith({ status: 'group:active' });
    });
    makeSummary('Всего в базе', all.length, `${this.index.categories.length} категорий`, '#8b5cf6', () => {
      this.openCatalogWith({ status: '' });
    });
    makeSummary('Завершено', completedItems.length, `${all.length ? Math.round((completedItems.length / all.length) * 100) : 0}% библиотеки`, '#38bdf8', () => {
      this.openCatalogWith({ status: 'group:completed' });
    });
    makeSummary('Средняя оценка', avgRating, `оценено ${ratedItems.length}`, '#a78bfa', () => {
      this.activeTab = 'stats';
      this.statsSubtab = 'stats';
      this.syncNavActive();
      this.renderMain();
    });

    // Active section
    const activeSec = el(this.mainEl, 'section', 'fgl-section');
    const aHead = el(activeSec, 'div', 'fgl-section-head');
    const aTitle = el(aHead, 'div', 'fgl-section-title-wrap');
    el(aTitle, 'h2', 'fgl-section-title', 'В процессе сейчас');
    el(aTitle, 'span', 'fgl-section-count', `${activeItems.length}`);
    const aCtrls = el(aHead, 'div', 'fgl-section-controls');
    const viewAllActive = el(aCtrls, 'button', 'fgl-btn', 'Все в каталоге');
    viewAllActive.addEventListener('click', () => this.openCatalogWith({ status: 'group:active' }));

    if (!activeItems.length) {
      el(activeSec, 'div', 'fgl-empty', 'Сейчас нет активных тайтлов. Отметьте статус «Смотрю», «Читаю» или «Играю» у любого тайтла.');
    } else {
      const grid = el(activeSec, 'div', 'fgl-active-grid');
      for (const item of activeItems.slice(0, 18)) {
        this.renderActiveCard(grid, item);
      }
      if (activeItems.length > 18) {
        const more = el(aCtrls, 'button', 'fgl-btn', `Ещё ${activeItems.length - 18}`);
        more.addEventListener('click', () => this.openCatalogWith({ status: 'group:active' }));
      }
    }

    // Recommendations section
    const recSec = el(this.mainEl, 'section', 'fgl-section');
    const rHead = el(recSec, 'div', 'fgl-section-head');
    const rTitle = el(rHead, 'div', 'fgl-section-title-wrap');
    el(rTitle, 'h2', 'fgl-section-title', 'Что дальше');
    el(rTitle, 'span', 'fgl-section-count', 'из запланированного');

    const rCtrls = el(rHead, 'div', 'fgl-section-controls');
    const stratDefs = [
      { id: 'genres', label: 'По любимым жанрам' },
      { id: 'rating', label: 'Высокий рейтинг' },
      { id: 'old', label: 'Давно отложено' },
    ];
    for (const s of stratDefs) {
      const p = el(rCtrls, 'button', `fgl-pill ${this.recStrategy === s.id ? 'is-active' : ''}`, s.label);
      p.addEventListener('click', () => {
        this.recStrategy = s.id;
        this.renderMain(true);
      });
    }
    this.createDropdown(rCtrls, {
      value: this.recCat,
      placeholder: 'Все категории',
      items: [
        { value: '', label: 'Все категории' },
        ...this.index.categories.map((c) => ({ value: c.typeValue, label: c.name })),
      ],
      onChange: (val) => {
        this.recCat = val;
        this.renderMain(true);
      },
    });
    const shuffleBtn = el(rCtrls, 'button', 'fgl-btn');
    iconSpan(shuffleBtn, 'shuffle');
    el(shuffleBtn, 'span', '', 'Обновить');
    shuffleBtn.addEventListener('click', () => {
      this.recSeed += 1;
      this.renderMain(true);
    });

    const recs = this.getRecommendations();
    if (!recs.length) {
      el(recSec, 'div', 'fgl-empty', 'Нет запланированных тайтлов по выбранной категории.');
    } else {
      const rGrid = el(recSec, 'div', 'fgl-grid');
      for (const item of recs) {
        this.renderPosterCard(rGrid, item);
      }
    }

    // Recent completed / rated
    const recentSec = el(this.mainEl, 'section', 'fgl-section');
    const cHead = el(recentSec, 'div', 'fgl-section-head');
    const cTitle = el(cHead, 'div', 'fgl-section-title-wrap');
    el(cTitle, 'h2', 'fgl-section-title', 'Недавно завершённые и оценённые');
    const cCtrls = el(cHead, 'div', 'fgl-section-controls');
    const diaryBtn = el(cCtrls, 'button', 'fgl-btn', 'Открыть дневник');
    diaryBtn.addEventListener('click', () => {
      this.activeTab = 'stats';
      this.statsSubtab = 'diary';
      this.syncNavActive();
      this.renderMain();
    });

    const recent = this.getRecentCompletedOrRated(14);
    const cGrid = el(recentSec, 'div', 'fgl-grid');
    for (const item of recent) {
      this.renderPosterCard(cGrid, item);
    }
  }

  renderActiveCard(parent, item) {
    const card = el(parent, 'div', 'fgl-active-card');
    card.addEventListener('click', () => this.openDetail(item));

    if (item.coverUrl) {
      const bg = el(card, 'img', 'fgl-active-bg');
      bg.src = item.coverUrl;
      bg.alt = '';
      bg.loading = 'lazy';
      bg.addEventListener('error', () => bg.remove());
      el(card, 'div', 'fgl-active-bg-wash');
    }

    const coverWrap = el(card, 'div', 'fgl-active-cover');
    renderCoverBox(coverWrap, item);

    const body = el(card, 'div', 'fgl-active-body');
    const top = el(body, 'div');
    const meta = el(top, 'div', 'fgl-active-meta');
    el(meta, 'span', '', item.category.name);
    if (item.year) el(meta, 'span', '', `· ${item.year}`);
    if (item.externalRatingDisplay) el(meta, 'span', '', `· ★ ${item.externalRatingDisplay}`);
    el(top, 'div', 'fgl-active-title', item.title);

    const mid = el(body, 'div');
    const showProgress = supportsProgress(item.category);
    const hasProgressPct = showProgress && item.progress.pct !== null && item.progress.pct > 0;
    const pRow = el(mid, 'div', 'fgl-active-progress-row');
    const progText = showProgress && item.progress.raw ? item.progress.raw : item.status;
    el(pRow, 'span', '', progText);
    if (hasProgressPct) {
      el(pRow, 'span', '', `${item.progress.pct}%`);
      const bar = el(mid, 'div', 'fgl-bar');
      const fill = el(bar, 'div', 'fgl-bar-fill');
      fill.style.width = `${item.progress.pct}%`;
    }

    const actions = el(body, 'div', 'fgl-active-actions');
    if (showProgress) {
      const plusBtn = el(actions, 'button', 'fgl-plus1-lg', '+1');
      plusBtn.title = 'Увеличить прогресс на 1';
      plusBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const updated = await this.index.updateProgress(item, 'delta', 1);
        if (updated) {
          const msg = updated.statusGroup === 'completed'
            ? `${updated.title}: ${updated.progress.raw} — ${updated.status}`
            : `${updated.title}: ${updated.progress.raw}`;
          new Notice(msg);
          this.renderMain(true);
        }
      });
    }

    const statuses = this.index.getStatusesForCategory(item.category.typeValue, item.status);
    this.createDropdown(actions, {
      value: item.status,
      items: statuses.map((s) => ({ value: s, label: s, dot: getStatusGroup(s) })),
      highlightActive: false,
      className: 'fgl-dd-table',
      onChange: async (val) => {
        if (val === item.status) return;
        await this.index.updateStatus(item, val);
        new Notice(`Статус обновлён: ${val}`);
        this.renderMain(true);
      },
    });
  }

  getRecommendations() {
    let pool = this.index.items.filter((i) => i.statusGroup === 'planned');
    if (this.recCat) pool = pool.filter((i) => i.category.typeValue === this.recCat);

    // Preferred genres from high-rated items (7+)
    const genreScore = new Map();
    for (const item of this.index.items) {
      if (item.myRating !== null && item.myRating >= 7) {
        for (const g of item.genres) {
          genreScore.set(g, (genreScore.get(g) || 0) + (item.myRating - 6));
        }
      }
    }

    let sorted;
    if (this.recStrategy === 'rating') {
      sorted = [...pool].sort((a, b) => (b.externalRating || 0) - (a.externalRating || 0));
    } else if (this.recStrategy === 'old') {
      sorted = [...pool].sort((a, b) => (a.dateAdded.ts || Infinity) - (b.dateAdded.ts || Infinity));
    } else {
      sorted = [...pool].sort((a, b) => {
        const sa = a.genres.reduce((s, g) => s + (genreScore.get(g) || 0), 0) + (a.externalRating || 0) * 2;
        const sb = b.genres.reduce((s, g) => s + (genreScore.get(g) || 0), 0) + (b.externalRating || 0) * 2;
        return sb - sa;
      });
    }

    const windowSize = Math.min(sorted.length, 48);
    const slice = sorted.slice(0, windowSize);
    if (this.recSeed > 0 && slice.length > 1) {
      const shift = (this.recSeed * 7) % slice.length;
      return [...slice.slice(shift), ...slice.slice(0, shift)].slice(0, 14);
    }
    return slice.slice(0, 14);
  }

  getRecentCompletedOrRated(limit) {
    const scored = [];
    for (const item of this.index.items) {
      let bestTs = 0;
      if (item.finishedDate.ts) bestTs = Math.max(bestTs, item.finishedDate.ts);
      for (const h of item.history) {
        if (h.kind === 'completed' || h.kind === 'rating') bestTs = Math.max(bestTs, h.ts);
      }
      if (bestTs > 0 || (item.statusGroup === 'completed' && item.myRating !== null)) {
        scored.push({ item, ts: bestTs || item.dateAdded.ts || 0 });
      }
    }
    scored.sort((a, b) => b.ts - a.ts);
    return scored.slice(0, limit).map((x) => x.item);
  }

  openCatalogWith(overrides) {
    this.activeTab = 'catalog';
    this.filters = {
      ...this.filters,
      query: '',
      genre: '',
      yearFrom: '',
      yearTo: '',
      minRating: '',
      myRatingMode: '',
      collection: '',
      finishedYear: '',
      ...overrides,
    };
    if (this.filters.finishedYear && overrides.sortKey === undefined) {
      this.filters.sortKey = 'finishedDate';
      this.filters.sortAsc = false;
    } else if (!this.filters.finishedYear && overrides.sortKey === undefined && this.filters.sortKey === 'finishedDate') {
      this.filters.sortKey = 'dateAdded';
    }
    if (this.searchInput) this.searchInput.value = this.filters.query;
    this.renderedLimit = this.filters.viewMode === 'table' ? PAGE_SIZE_TABLE : PAGE_SIZE_GRID;
    this.syncNavActive();
    this.renderMain();
  }

  // ==================== TAB 2: CATALOG ====================

  getFilteredItems() {
    const f = this.filters;
    const q = f.query.trim().toLowerCase();
    const yFrom = f.yearFrom ? Number(f.yearFrom) : null;
    const yTo = f.yearTo ? Number(f.yearTo) : null;
    const minR = f.minRating ? Number(f.minRating) : null;

    const out = this.index.items.filter((item) => {
      if (f.cat && item.category.typeValue !== f.cat) return false;
      if (q && !item.searchText.includes(q)) return false;
      if (f.status) {
        if (f.status.startsWith('group:')) {
          if (item.statusGroup !== f.status.slice(6)) return false;
        } else if (item.status !== f.status) {
          return false;
        }
      }
      if (f.genre) {
        if (f.genre.startsWith('canon:')) {
          const target = f.genre.slice(6);
          if (!item.genres.some((g) => canonicalizeGenre(g) === target)) return false;
        } else if (!item.genres.includes(f.genre)) {
          return false;
        }
      }
      if (yFrom !== null && (!item.year || item.year < yFrom)) return false;
      if (yTo !== null && (!item.year || item.year > yTo)) return false;
      if (minR !== null) {
        const best = item.myRating !== null ? item.myRating : item.externalRating;
        if (best === null || best < minR) return false;
      }
      if (f.myRatingMode === 'rated' && item.myRating === null) return false;
      if (f.myRatingMode === 'unrated' && item.myRating !== null) return false;
      if (f.myRatingMode === 'fav' && !item.favorite) return false;
      if (f.myRatingMode === 'rewatched' && item.rewatches <= 0) return false;
      if (f.collection && !item.collections.includes(f.collection)) return false;
      if (f.finishedYear && !getItemCompletionDates(item).some((d) => d.iso.startsWith(`${f.finishedYear}-`))) return false;
      return true;
    });

    const dir = f.sortAsc ? 1 : -1;
    out.sort((a, b) => {
      let cmp = 0;
      if (f.sortKey === 'title') cmp = a.title.localeCompare(b.title, 'ru');
      else if (f.sortKey === 'year') cmp = (a.year || 0) - (b.year || 0);
      else if (f.sortKey === 'myRating') cmp = (a.myRating || -1) - (b.myRating || -1);
      else if (f.sortKey === 'externalRating') cmp = (a.externalRating || -1) - (b.externalRating || -1);
      else if (f.sortKey === 'rewatches') cmp = a.rewatches - b.rewatches;
      else if (f.sortKey === 'progress') {
        const pa = supportsProgress(a.category) ? (a.progress.pct ?? (a.progress.current ?? -1)) : -1;
        const pb = supportsProgress(b.category) ? (b.progress.pct ?? (b.progress.current ?? -1)) : -1;
        cmp = pa - pb;
      } else if (f.sortKey === 'finishedDate') {
        cmp = getItemEffectiveFinishedTs(a, f.finishedYear) - getItemEffectiveFinishedTs(b, f.finishedYear);
      } else {
        cmp = (a.dateAdded.ts || 0) - (b.dateAdded.ts || 0);
      }
      if (cmp !== 0) return cmp * dir;
      return a.title.localeCompare(b.title, 'ru') * dir;
    });
    return out;
  }

  renderCatalogTab() {
    // Category pills
    const catBar = el(this.mainEl, 'div', 'fgl-cat-bar');
    const makeCatPill = (label, val, count) => {
      const p = el(catBar, 'button', `fgl-pill ${this.filters.cat === val ? 'is-active' : ''}`);
      el(p, 'span', '', label);
      el(p, 'span', 'fgl-pill-count', String(count));
      p.addEventListener('click', () => {
        this.filters.cat = val;
        this.renderedLimit = this.filters.viewMode === 'table' ? PAGE_SIZE_TABLE : PAGE_SIZE_GRID;
        this.renderMain();
      });
    };
    makeCatPill('Все', '', this.index.items.length);
    for (const cat of this.index.categories) {
      const cnt = this.index.items.filter((i) => i.category.typeValue === cat.typeValue).length;
      makeCatPill(cat.name, cat.typeValue, cnt);
    }

    // Compute facets strictly from the currently selected category
    const scopeItems = this.filters.cat
      ? this.index.items.filter((i) => i.category.typeValue === this.filters.cat)
      : this.index.items;

    const statusCounts = new Map();
    const groupCounts = new Map();
    const genreCounts = new Map();
    const collCounts = new Map();
    const finishedYearCounts = new Map();
    let hasYears = false;
    let hasExtRating = false;
    let hasMyRating = false;
    let hasFavorites = false;
    let hasRewatches = false;
    let hasProgress = false;
    const ratingThresholdCounts = { '9': 0, '8': 0, '7': 0, '6': 0 };

    for (const item of scopeItems) {
      if (item.status) statusCounts.set(item.status, (statusCounts.get(item.status) || 0) + 1);
      if (item.statusGroup) groupCounts.set(item.statusGroup, (groupCounts.get(item.statusGroup) || 0) + 1);
      for (const g of item.genres) genreCounts.set(g, (genreCounts.get(g) || 0) + 1);
      for (const c of item.customCollections) collCounts.set(c, (collCounts.get(c) || 0) + 1);
      const itemYears = new Set(getItemCompletionDates(item).map((d) => d.iso.slice(0, 4)));
      for (const fy of itemYears) {
        finishedYearCounts.set(fy, (finishedYearCounts.get(fy) || 0) + 1);
      }
      if (item.year) hasYears = true;
      if (item.externalRating !== null) hasExtRating = true;
      if (item.myRating !== null) hasMyRating = true;
      if (item.favorite) hasFavorites = true;
      if (item.rewatches > 0) hasRewatches = true;
      if (supportsProgress(item.category) && (item.progress.pct !== null || item.progress.current !== null)) hasProgress = true;
      const bestR = item.myRating !== null ? item.myRating : item.externalRating;
      if (bestR !== null) {
        if (bestR >= 9) ratingThresholdCounts['9'] += 1;
        if (bestR >= 8) ratingThresholdCounts['8'] += 1;
        if (bestR >= 7) ratingThresholdCounts['7'] += 1;
        if (bestR >= 6) ratingThresholdCounts['6'] += 1;
      }
    }

    // Auto-reset filters/sort that do not exist in the selected category
    if (this.filters.status) {
      if (this.filters.status.startsWith('group:')) {
        if (!groupCounts.get(this.filters.status.slice(6))) this.filters.status = '';
      } else if (!statusCounts.has(this.filters.status)) {
        this.filters.status = '';
      }
    }
    if (this.filters.genre) {
      if (this.filters.genre.startsWith('canon:')) {
        const target = this.filters.genre.slice(6);
        const hasCanon = scopeItems.some((it) => it.genres.some((g) => canonicalizeGenre(g) === target));
        if (!hasCanon) this.filters.genre = '';
      } else if (!genreCounts.has(this.filters.genre)) {
        this.filters.genre = '';
      }
    }
    if (this.filters.collection && !collCounts.has(this.filters.collection)) this.filters.collection = '';
    if (this.filters.finishedYear && !finishedYearCounts.has(this.filters.finishedYear)) this.filters.finishedYear = '';
    if (this.filters.minRating && !ratingThresholdCounts[this.filters.minRating]) this.filters.minRating = '';
    if (this.filters.myRatingMode === 'rated' && !hasMyRating) this.filters.myRatingMode = '';
    if (this.filters.myRatingMode === 'unrated' && !hasMyRating) this.filters.myRatingMode = '';
    if (this.filters.myRatingMode === 'fav' && !hasFavorites) this.filters.myRatingMode = '';
    if (this.filters.myRatingMode === 'rewatched' && !hasRewatches) this.filters.myRatingMode = '';
    if (!hasYears) {
      this.filters.yearFrom = '';
      this.filters.yearTo = '';
    }
    if (
      (this.filters.sortKey === 'externalRating' && !hasExtRating) ||
      (this.filters.sortKey === 'myRating' && !hasMyRating) ||
      (this.filters.sortKey === 'year' && !hasYears) ||
      (this.filters.sortKey === 'progress' && !hasProgress) ||
      (this.filters.sortKey === 'rewatches' && !hasRewatches) ||
      (this.filters.sortKey === 'finishedDate' && finishedYearCounts.size === 0)
    ) {
      this.filters.sortKey = 'dateAdded';
    }

    // Filters bar
    const fbar = el(this.mainEl, 'div', 'fgl-filters');

    const sortedStatuses = [...statusCounts.entries()].sort((a, b) => b[1] - a[1]);
    if (sortedStatuses.length > 1) {
      const statusItems = [{ value: '', label: 'Все статусы' }];
      for (const [s, cnt] of sortedStatuses) {
        statusItems.push({ value: s, label: `${s} (${cnt})`, dot: getStatusGroup(s) });
      }
      this.createDropdown(fbar, {
        value: this.filters.status,
        placeholder: 'Все статусы',
        items: statusItems,
        onChange: (val) => {
          this.filters.status = val;
          this.renderedLimit = this.filters.viewMode === 'table' ? PAGE_SIZE_TABLE : PAGE_SIZE_GRID;
          this.renderMain();
        },
      });
    }

    const sortedGenres = [...genreCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ru'));
    if (sortedGenres.length > 0) {
      const genreItems = [{ value: '', label: 'Все жанры' }];
      if (this.filters.genre && this.filters.genre.startsWith('canon:')) {
        const target = this.filters.genre.slice(6);
        const matchCnt = scopeItems.filter((it) => it.genres.some((g) => canonicalizeGenre(g) === target)).length;
        genreItems.push({ value: this.filters.genre, label: `${target} (${matchCnt})` });
      }
      for (const [g, cnt] of sortedGenres) {
        genreItems.push({ value: g, label: `${g} (${cnt})` });
      }
      this.createDropdown(fbar, {
        value: this.filters.genre,
        placeholder: 'Все жанры',
        searchable: true,
        items: genreItems,
        onChange: (val) => {
          this.filters.genre = val;
          this.renderedLimit = this.filters.viewMode === 'table' ? PAGE_SIZE_TABLE : PAGE_SIZE_GRID;
          this.renderMain();
        },
      });
    }

    const onYearInput = (key, inp) => {
      clearTimeout(this.yearTimer);
      this.yearTimer = setTimeout(() => {
        this.filters[key] = inp.value.trim();
        this.renderedLimit = this.filters.viewMode === 'table' ? PAGE_SIZE_TABLE : PAGE_SIZE_GRID;
        this.renderCatalogResults();
      }, 220);
    };
    if (hasYears) {
      const yFrom = el(fbar, 'input', 'fgl-filter-input is-year');
      yFrom.type = 'number';
      yFrom.placeholder = 'Год от';
      yFrom.value = this.filters.yearFrom;
      yFrom.addEventListener('input', () => onYearInput('yearFrom', yFrom));
      yFrom.addEventListener('change', () => {
        clearTimeout(this.yearTimer);
        this.filters.yearFrom = yFrom.value.trim();
        this.renderedLimit = this.filters.viewMode === 'table' ? PAGE_SIZE_TABLE : PAGE_SIZE_GRID;
        this.renderCatalogResults();
      });

      const yTo = el(fbar, 'input', 'fgl-filter-input is-year');
      yTo.type = 'number';
      yTo.placeholder = 'до';
      yTo.value = this.filters.yearTo;
      yTo.addEventListener('input', () => onYearInput('yearTo', yTo));
      yTo.addEventListener('change', () => {
        clearTimeout(this.yearTimer);
        this.filters.yearTo = yTo.value.trim();
        this.renderedLimit = this.filters.viewMode === 'table' ? PAGE_SIZE_TABLE : PAGE_SIZE_GRID;
        this.renderCatalogResults();
      });
    }

    const ratingOpts = ['9', '8', '7', '6']
      .filter((thr) => ratingThresholdCounts[thr] > 0)
      .map((thr) => ({ value: thr, label: `Рейтинг ${thr}+ (${ratingThresholdCounts[thr]})` }));
    if (ratingOpts.length > 0) {
      this.createDropdown(fbar, {
        value: this.filters.minRating,
        placeholder: 'Любой рейтинг',
        items: [{ value: '', label: 'Любой рейтинг' }, ...ratingOpts],
        onChange: (val) => {
          this.filters.minRating = val;
          this.renderedLimit = this.filters.viewMode === 'table' ? PAGE_SIZE_TABLE : PAGE_SIZE_GRID;
          this.renderMain();
        },
      });
    }

    const myRatingOpts = [{ value: '', label: 'Моя оценка: все' }];
    if (hasMyRating) {
      const ratedCnt = scopeItems.filter((i) => i.myRating !== null).length;
      const unratedCnt = scopeItems.length - ratedCnt;
      myRatingOpts.push({ value: 'rated', label: `С моей оценкой (${ratedCnt})` });
      if (unratedCnt > 0) myRatingOpts.push({ value: 'unrated', label: `Без моей оценки (${unratedCnt})` });
    }
    if (hasFavorites) {
      const favCnt = scopeItems.filter((i) => i.favorite).length;
      myRatingOpts.push({ value: 'fav', label: `Только любимые (${favCnt})` });
    }
    if (hasRewatches) {
      const rewatchedCnt = scopeItems.filter((i) => i.rewatches > 0).length;
      myRatingOpts.push({ value: 'rewatched', label: `С повторами (${rewatchedCnt})` });
    }
    if (myRatingOpts.length > 1) {
      this.createDropdown(fbar, {
        value: this.filters.myRatingMode,
        placeholder: 'Моя оценка: все',
        items: myRatingOpts,
        onChange: (val) => {
          this.filters.myRatingMode = val;
          this.renderedLimit = this.filters.viewMode === 'table' ? PAGE_SIZE_TABLE : PAGE_SIZE_GRID;
          this.renderMain();
        },
      });
    }

    const sortedColls = [...collCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ru'));
    if (sortedColls.length > 0) {
      this.createDropdown(fbar, {
        value: this.filters.collection,
        placeholder: 'Все подборки',
        items: [
          { value: '', label: 'Все подборки' },
          ...sortedColls.map(([name, cnt]) => ({ value: name, label: `${name} (${cnt})` })),
        ],
        onChange: (val) => {
          this.filters.collection = val;
          this.renderedLimit = this.filters.viewMode === 'table' ? PAGE_SIZE_TABLE : PAGE_SIZE_GRID;
          this.renderMain();
        },
      });
    }

    const sortedFinishedYears = [...finishedYearCounts.entries()].sort((a, b) => b[0].localeCompare(a[0]));
    if (sortedFinishedYears.length > 0) {
      this.createDropdown(fbar, {
        value: this.filters.finishedYear,
        placeholder: 'Завершено: все',
        items: [
          { value: '', label: 'Завершено: все' },
          ...sortedFinishedYears.map(([y, cnt]) => ({ value: y, label: `${y} год (${cnt})` })),
        ],
        onChange: (val) => {
          this.filters.finishedYear = val;
          if (val && this.filters.sortKey === 'dateAdded') {
            this.filters.sortKey = 'finishedDate';
            this.filters.sortAsc = false;
          } else if (!val && this.filters.sortKey === 'finishedDate') {
            this.filters.sortKey = 'dateAdded';
          }
          this.renderedLimit = this.filters.viewMode === 'table' ? PAGE_SIZE_TABLE : PAGE_SIZE_GRID;
          this.renderMain();
        },
      });
    }

    const sortItems = [{ value: 'dateAdded', label: 'Сортировка: Дата' }];
    if (sortedFinishedYears.length > 0) sortItems.push({ value: 'finishedDate', label: 'Дата завершения' });
    if (hasExtRating) sortItems.push({ value: 'externalRating', label: 'Внешний рейтинг' });
    if (hasMyRating) sortItems.push({ value: 'myRating', label: 'Моя оценка' });
    if (hasYears) sortItems.push({ value: 'year', label: 'Год выхода' });
    sortItems.push({ value: 'title', label: 'Название' });
    if (hasProgress) sortItems.push({ value: 'progress', label: 'Прогресс' });
    if (hasRewatches) sortItems.push({ value: 'rewatches', label: 'Повторы' });

    this.createDropdown(fbar, {
      value: this.filters.sortKey,
      placeholder: 'Сортировка',
      highlightActive: false,
      items: sortItems,
      onChange: (val) => {
        this.filters.sortKey = val;
        this.renderedLimit = this.filters.viewMode === 'table' ? PAGE_SIZE_TABLE : PAGE_SIZE_GRID;
        this.renderMain();
      },
    });

    const dirBtn = el(fbar, 'button', 'fgl-btn');
    dirBtn.type = 'button';
    dirBtn.title = this.filters.sortAsc ? 'По возрастанию' : 'По убыванию';
    setIcon(dirBtn, this.filters.sortAsc ? 'arrow-up-narrow-wide' : 'arrow-down-wide-narrow');
    dirBtn.addEventListener('click', () => {
      this.filters.sortAsc = !this.filters.sortAsc;
      this.renderMain();
    });

    this.catalogMetaEl = el(fbar, 'div', 'fgl-filter-meta');
    this.catalogResultsEl = el(this.mainEl, 'div', 'fgl-catalog-results');
    this.renderCatalogResults();
  }

  getVisibleEmptyUniverses() {
    if (!this.filters.groupUniverses || this.filters.viewMode !== 'grid') return [];
    const f = this.filters;
    const hasTrackedOnlyFilter = Boolean(
      f.status || f.genre || f.yearFrom || f.yearTo ||
      f.minRating || f.myRatingMode || f.collection || f.finishedYear
    );
    if (hasTrackedOnlyFilter) return [];
    const q = f.query.trim().toLowerCase();
    const out = [];
    for (const u of this.index.getSavedUniverses()) {
      const name = String(u?.name || '').trim();
      if (!name) continue;
      const entries = Array.isArray(u.entries) ? u.entries : [];
      if (f.cat) {
        const matchesCat = entries.some((e) => this.index.resolveCategoryForUniverseEntry(e)?.typeValue === f.cat);
        if (!matchesCat) continue;
      }
      if (q) {
        const hay = [name, ...entries.map((e) => e.title)].join(' ').toLowerCase();
        if (!hay.includes(q)) continue;
      }
      const { trackedItems } = splitUniverseEntries(name, this.currentFiltered, entries);
      if (trackedItems.length === 0) out.push(u);
    }
    return out;
  }

  renderCatalogResults() {
    if (!this.catalogMetaEl || !this.catalogResultsEl) return;
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }

    this.currentFiltered = this.getFilteredItems();
    const emptyUniverses = this.getVisibleEmptyUniverses();

    this.catalogMetaEl.innerHTML = '';
    const foundTotal = this.currentFiltered.length + emptyUniverses.length;
    el(this.catalogMetaEl, 'span', '', `Найдено: ${foundTotal}`);

    const hasActiveFilter = Boolean(
      this.filters.status || this.filters.genre || this.filters.yearFrom || this.filters.yearTo ||
      this.filters.minRating || this.filters.myRatingMode || this.filters.collection || this.filters.finishedYear || this.filters.query
    );
    if (hasActiveFilter) {
      const reset = el(this.catalogMetaEl, 'button', 'fgl-btn', 'Сбросить');
      reset.type = 'button';
      reset.addEventListener('click', () => this.openCatalogWith({ cat: this.filters.cat, status: '' }));
    }

    const hasAnyUniverse = this.index.items.some((i) => i.universe) || this.index.getSavedUniverses().length > 0;
    if (hasAnyUniverse && this.filters.viewMode === 'grid') {
      const uniToggle = el(this.catalogMetaEl, 'button', `fgl-btn fgl-uni-toggle ${this.filters.groupUniverses ? 'is-active' : ''}`);
      uniToggle.type = 'button';
      uniToggle.title = this.filters.groupUniverses ? 'Показывать вселенные одной карточкой' : 'Показывать все части по отдельности';
      iconSpan(uniToggle, 'layers');
      el(uniToggle, 'span', '', 'Вселенные');
      uniToggle.addEventListener('click', () => {
        this.filters.groupUniverses = !this.filters.groupUniverses;
        this.renderedLimit = PAGE_SIZE_GRID;
        this.renderCatalogResults();
      });
    }

    const vt = el(this.catalogMetaEl, 'div', 'fgl-view-toggle');
    const gBtn = el(vt, 'button', this.filters.viewMode === 'grid' ? 'is-active' : '');
    gBtn.type = 'button';
    gBtn.title = 'Сетка постеров';
    setIcon(gBtn, 'layout-grid');
    gBtn.addEventListener('click', () => {
      this.filters.viewMode = 'grid';
      this.renderedLimit = PAGE_SIZE_GRID;
      this.renderCatalogResults();
    });
    const tBtn = el(vt, 'button', this.filters.viewMode === 'table' ? 'is-active' : '');
    tBtn.type = 'button';
    tBtn.title = 'Компактная таблица';
    setIcon(tBtn, 'list');
    tBtn.addEventListener('click', () => {
      this.filters.viewMode = 'table';
      this.renderedLimit = PAGE_SIZE_TABLE;
      this.renderCatalogResults();
    });

    this.catalogResultsEl.innerHTML = '';
    if (!this.currentFiltered.length && !emptyUniverses.length) {
      el(this.catalogResultsEl, 'div', 'fgl-empty', 'По выбранным фильтрам ничего не найдено.');
      return;
    }

    if (this.filters.viewMode === 'table') this.renderCatalogTable(this.catalogResultsEl);
    else this.renderCatalogGrid(this.catalogResultsEl, emptyUniverses);
  }

  renderCatalogGrid(container = this.mainEl, emptyUniverses = []) {
    const isWide = this.filters.cat === 'Material';
    const grid = el(container, 'div', `fgl-grid ${isWide ? 'is-wide' : ''}`);

    const displayEntries = [];
    if (this.filters.groupUniverses) {
      const savedByName = new Map();
      const sourceIdToUniverse = new Map();
      for (const u of this.index.getSavedUniverses()) {
        const uname = String(u?.name || '').trim();
        if (!uname) continue;
        savedByName.set(uname, u);
        for (const e of (Array.isArray(u.entries) ? u.entries : [])) {
          if (e?.sourceId) sourceIdToUniverse.set(String(e.sourceId).trim(), uname);
        }
      }
      const totalByUniverse = new Map();
      for (const it of this.index.items) {
        const uName = it.universe || (it.sourceId ? sourceIdToUniverse.get(it.sourceId) : '');
        if (uName) totalByUniverse.set(uName, (totalByUniverse.get(uName) || 0) + 1);
      }

      const resolveUniverseForItem = (it) => {
        if (it.universe && (savedByName.has(it.universe) || (totalByUniverse.get(it.universe) || 0) >= 2)) {
          return it.universe;
        }
        const bySrc = it.sourceId ? sourceIdToUniverse.get(it.sourceId) : '';
        if (bySrc && savedByName.has(bySrc)) return bySrc;
        return '';
      };

      const seenUniverses = new Set();
      const matchedByUniverse = new Map();
      for (const it of this.currentFiltered) {
        const uName = resolveUniverseForItem(it);
        if (uName) {
          if (!matchedByUniverse.has(uName)) matchedByUniverse.set(uName, []);
          matchedByUniverse.get(uName).push(it);
        }
      }

      for (const item of this.currentFiltered) {
        const uName = resolveUniverseForItem(item);
        if (uName) {
          if (seenUniverses.has(uName)) continue;
          seenUniverses.add(uName);
          const savedRecord = savedByName.get(uName) || null;
          const allItems = this.index.getUniverseItems(uName);
          const matchedItems = matchedByUniverse.get(uName) || [item];
          const leadItem = allItems.find((x) => x.coverUrl && x.category?.typeValue === 'Anime')
            || allItems.find((x) => x.coverUrl)
            || matchedItems[0]
            || allItems[0]
            || null;
          displayEntries.push({
            kind: 'universe',
            universe: uName,
            savedRecord,
            matchedItems,
            allItems,
            leadItem,
          });
        } else {
          displayEntries.push({ kind: 'item', item });
        }
      }

      // Include saved universes that currently have 0 tracked notes in the library
      for (const u of emptyUniverses) {
        const uName = String(u?.name || '').trim();
        if (!uName || seenUniverses.has(uName)) continue;
        seenUniverses.add(uName);
        displayEntries.push({
          kind: 'universe',
          universe: uName,
          savedRecord: u,
          matchedItems: [],
          allItems: this.index.getUniverseItems(uName),
          leadItem: null,
        });
      }
    } else {
      for (const item of this.currentFiltered) displayEntries.push({ kind: 'item', item });
    }

    const renderEntry = (entry) => {
      if (entry.kind === 'universe') this.renderUniverseCard(grid, entry);
      else this.renderPosterCard(grid, entry.item);
    };

    const slice = displayEntries.slice(0, this.renderedLimit);
    for (const entry of slice) renderEntry(entry);
    this.attachInfiniteScroll(() => {
      const next = displayEntries.slice(this.renderedLimit, this.renderedLimit + PAGE_SIZE_GRID);
      if (!next.length) return false;
      for (const entry of next) renderEntry(entry);
      this.renderedLimit += next.length;
      return this.renderedLimit < displayEntries.length;
    }, container);
  }

  renderUniverseCard(parent, entry) {
    const { universe, savedRecord, allItems, leadItem } = entry;
    const card = el(parent, 'div', 'fgl-card is-universe');
    card.addEventListener('click', () => this.openUniverseModal(universe));

    const poster = el(card, 'div', 'fgl-card-poster');
    if (leadItem) {
      renderCoverBox(poster, leadItem);
    } else if (savedRecord?.coverUrl) {
      const img = el(poster, 'img');
      img.src = savedRecord.coverUrl;
      img.alt = universe;
      img.loading = 'lazy';
      img.addEventListener('error', () => {
        img.remove();
        el(poster, 'div', 'fgl-cover-fallback', universe.slice(0, 2).toUpperCase());
      });
    } else {
      el(poster, 'div', 'fgl-cover-fallback', universe.slice(0, 2).toUpperCase());
    }

    const { trackedItems, unselectedEntries } = splitUniverseEntries(universe, allItems, savedRecord?.entries || []);
    const trackedCount = trackedItems.length;
    const totalInUniverse = trackedCount + unselectedEntries.length;
    const doneCount = trackedItems.filter((i) => i.statusGroup === 'completed').length;
    const activeCount = trackedItems.filter((i) => i.statusGroup === 'active').length;
    const hasFav = trackedItems.some((i) => i.favorite);
    const ratings = trackedItems.map((i) => i.myRating ?? i.externalRating).filter((v) => typeof v === 'number' && v > 0);
    const avgRating = ratings.length ? (Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10) : null;

    const top = el(poster, 'div', 'fgl-card-top-badges');
    const countBadge = el(top, 'div', 'fgl-uni-count-badge');
    iconSpan(countBadge, 'layers');
    el(countBadge, 'span', '', savedRecord ? `${trackedCount}/${totalInUniverse}` : `${totalInUniverse}`);

    if (avgRating !== null || hasFav) {
      const topRight = el(top, 'div', 'fgl-card-top-right');
      if (avgRating !== null) el(topRight, 'div', 'fgl-rating-badge is-ext', `★ ${avgRating}`);
      if (hasFav) el(topRight, 'div', 'fgl-fav-dot', '♥');
    }

    const bottom = el(poster, 'div', 'fgl-card-bottom-bar');
    if (trackedCount === 0) {
      el(bottom, 'span', 'fgl-status-chip is-planned', 'Вселенная');
      el(bottom, 'span', 'fgl-prog-chip', `0/${totalInUniverse}`);
    } else if (doneCount === totalInUniverse && totalInUniverse > 0) {
      el(bottom, 'span', 'fgl-status-chip is-completed', 'Завершено');
      el(bottom, 'span', 'fgl-prog-chip', `${doneCount}/${totalInUniverse}`);
    } else if (activeCount > 0) {
      el(bottom, 'span', 'fgl-status-chip is-active', 'Смотрю');
      el(bottom, 'span', 'fgl-prog-chip', `${doneCount}/${trackedCount}`);
    } else {
      el(bottom, 'span', 'fgl-status-chip is-planned', 'Вселенная');
      el(bottom, 'span', 'fgl-prog-chip', `${doneCount}/${trackedCount}`);
    }

    if (trackedCount > 0 && doneCount > 0 && doneCount < totalInUniverse) {
      const strip = el(poster, 'div', 'fgl-poster-prog');
      const fill = el(strip, 'div', 'fgl-poster-prog-fill');
      fill.style.width = `${Math.round((doneCount / totalInUniverse) * 100)}%`;
    }

    el(card, 'div', 'fgl-card-title', universe);
    return card;
  }

  openUniverseModal(universeName) {
    const cleanName = String(universeName || '').trim();
    if (!cleanName) return;
    this.closeOverlay();

    const overlay = el(this.rootEl, 'div', 'fgl-overlay');
    this.overlayEl = overlay;
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) {
        this.closeOverlay();
        this.renderMain(true);
      }
    });

    const modal = el(overlay, 'div', 'fgl-detail fgl-universe-modal');

    const catOrder = ['Anime', 'Series', 'Movie', 'Comic', 'Book', 'Game', 'Material'];
    const catRank = (tv) => {
      const idx = catOrder.indexOf(tv);
      return idx >= 0 ? idx : 99;
    };

    const renderContent = () => {
      modal.innerHTML = '';
      const savedRecord = this.index.getSavedUniverse(cleanName);
      const savedEntries = Array.isArray(savedRecord?.entries) ? savedRecord.entries : [];
      const { trackedItems, unselectedEntries } = splitUniverseEntries(cleanName, this.index.items, savedEntries);

      if (!savedRecord && !trackedItems.length) {
        this.closeOverlay();
        this.renderMain(true);
        return;
      }

      const closeBtn = el(modal, 'button', 'fgl-detail-close');
      setIcon(closeBtn, 'x');
      closeBtn.addEventListener('click', () => {
        this.closeOverlay();
        this.renderMain(true);
      });

      const leadItem = trackedItems.find((x) => x.coverUrl && x.category?.typeValue === 'Anime')
        || trackedItems.find((x) => x.coverUrl)
        || trackedItems[0]
        || null;
      const fallbackCover = savedRecord?.coverUrl
        || savedEntries.find((e) => e.coverUrl && e.entryType === 'anime')?.coverUrl
        || savedEntries.find((e) => e.coverUrl)?.coverUrl
        || '';

      const totalParts = trackedItems.length + unselectedEntries.length;
      const doneCount = trackedItems.filter((i) => i.statusGroup === 'completed').length;
      const myRatings = trackedItems.map((i) => i.myRating).filter((v) => v !== null);
      const extRatings = trackedItems.map((i) => i.externalRating).filter((v) => v !== null);
      const avgMy = myRatings.length ? (Math.round((myRatings.reduce((a, b) => a + b, 0) / myRatings.length) * 10) / 10) : null;
      const avgExt = extRatings.length ? (Math.round((extRatings.reduce((a, b) => a + b, 0) / extRatings.length) * 10) / 10) : null;

      // Header hero
      const hero = el(modal, 'div', 'fgl-detail-hero fgl-uni-hero');
      const bgSrc = leadItem?.gallery?.[0] || leadItem?.coverUrl || fallbackCover;
      if (bgSrc) {
        const bg = el(hero, 'img', 'fgl-detail-backdrop');
        bg.src = bgSrc;
        bg.alt = '';
        bg.addEventListener('error', () => bg.remove());
      }
      el(hero, 'div', 'fgl-detail-backdrop-grad');

      const inner = el(hero, 'div', 'fgl-detail-hero-inner');
      const posterWrap = el(inner, 'div', 'fgl-detail-poster fgl-uni-poster');
      if (leadItem) {
        renderCoverBox(posterWrap, leadItem);
      } else if (fallbackCover) {
        const pImg = el(posterWrap, 'img');
        pImg.src = fallbackCover;
        pImg.alt = cleanName;
        pImg.addEventListener('error', () => {
          pImg.remove();
          el(posterWrap, 'div', 'fgl-cover-fallback', cleanName.slice(0, 2).toUpperCase());
        });
      } else {
        el(posterWrap, 'div', 'fgl-cover-fallback', cleanName.slice(0, 2).toUpperCase());
      }

      const head = el(inner, 'div', 'fgl-detail-head');
      const kicker = el(head, 'div', 'fgl-detail-kicker');
      el(kicker, 'span', 'fgl-detail-cat', 'Вселенная');
      el(kicker, 'span', '', `В библиотеке: ${trackedItems.length} из ${totalParts}`);
      if (doneCount > 0) el(kicker, 'span', '', `· Завершено: ${doneCount}`);

      const titleRow = el(head, 'div', 'fgl-uni-title-row');
      el(titleRow, 'h1', 'fgl-detail-title', cleanName);
      const renBtn = el(titleRow, 'button', 'fgl-btn fgl-uni-rename-btn');
      renBtn.type = 'button';
      renBtn.title = 'Переименовать вселенную';
      setIcon(renBtn, 'pencil');
      renBtn.addEventListener('click', () => {
        this.openPromptModal('Переименовать вселенную', 'Новое название', cleanName, async (next) => {
          const nn = String(next || '').trim();
          if (!nn || nn === cleanName) return;
          await this.index.renameUniverse(cleanName, nn);
          this.renderMain(true);
          this.openUniverseModal(nn);
        });
      });
      const delUniBtn = el(titleRow, 'button', 'fgl-btn is-danger fgl-uni-rename-btn');
      delUniBtn.type = 'button';
      delUniBtn.title = 'Удалить карточку вселенной (заметки в библиотеке останутся)';
      setIcon(delUniBtn, 'trash-2');
      delUniBtn.addEventListener('click', async () => {
        if (!confirm(`Удалить карточку вселенной «${cleanName}»? Добавленные заметки в библиотеке НЕ удалятся.`)) return;
        await this.index.deleteUniverseRecord(cleanName, true);
        this.closeOverlay();
        this.renderMain(true);
        new Notice(`Вселенная «${cleanName}» удалена.`);
      });

      const statsRow = el(head, 'div', 'fgl-detail-ratings');
      if (avgMy !== null) {
        const c = el(statsRow, 'div', 'fgl-ext-chip');
        el(c, 'span', 'fgl-ext-chip-label', 'Моя ср.');
        el(c, 'span', 'fgl-ext-chip-val', `★ ${avgMy}/10`);
      }
      if (avgExt !== null) {
        const c = el(statsRow, 'div', 'fgl-ext-chip');
        el(c, 'span', 'fgl-ext-chip-label', 'Внешняя ср.');
        el(c, 'span', 'fgl-ext-chip-val', `★ ${avgExt}`);
      }

      const pct = totalParts > 0 ? Math.round((doneCount / totalParts) * 100) : 0;
      const pWrap = el(head, 'div', 'fgl-uni-progress-wrap');
      const pBar = el(pWrap, 'div', 'fgl-uni-progress-bar');
      const pFill = el(pBar, 'div', 'fgl-uni-progress-fill');
      pFill.style.width = `${pct}%`;
      el(pWrap, 'span', 'fgl-uni-progress-lbl', `${pct}% завершено (${doneCount}/${totalParts})`);

      // Body
      const body = el(modal, 'div', 'fgl-detail-body fgl-uni-body');

      // 1. Tracked / selected items grouped by category
      if (trackedItems.length === 0) {
        el(
          body,
          'div',
          'fgl-uni-empty-hint',
          'Пока ни один тайтл из этой вселенной не добавлен в библиотеку. Выберите статус на любой карточке в разделе «Связанное» ниже — она автоматически добавится в нужную категорию.'
        );
      } else {
        const groupsMap = new Map();
        for (const it of trackedItems) {
          const tv = it.category?.typeValue || 'Other';
          const label = tv === 'Book' ? 'Книги / Ранобэ' : (it.category?.name || tv);
          if (!groupsMap.has(tv)) groupsMap.set(tv, { typeValue: tv, label, items: [] });
          groupsMap.get(tv).items.push(it);
        }
        const sortedGroups = [...groupsMap.values()].sort((a, b) => catRank(a.typeValue) - catRank(b.typeValue));
        for (const g of sortedGroups) {
          g.items.sort((a, b) => {
            if (a.universeOrder !== null && b.universeOrder !== null && a.universeOrder !== b.universeOrder) {
              return a.universeOrder - b.universeOrder;
            }
            const yDiff = (a.year || 9999) - (b.year || 9999);
            if (yDiff !== 0) return yDiff;
            return a.title.localeCompare(b.title, 'ru');
          });

          const secHead = el(body, 'div', 'fgl-uni-sec-head');
          el(secHead, 'h3', 'fgl-panel-title', g.label).style.margin = '0';
          el(secHead, 'span', 'fgl-section-count', `${g.items.length}`);

          const grid = el(body, 'div', 'fgl-uni-grid');
          for (const it of g.items) {
            const card = el(grid, 'div', `fgl-uni-card ${it.statusGroup === 'completed' ? 'is-done' : ''}`);
            const poster = el(card, 'div', 'fgl-uni-card-poster');
            renderCoverBox(poster, it);
            poster.addEventListener('click', () => this.openDetail(it, { backToUniverse: cleanName }));

            const top = el(poster, 'div', 'fgl-card-top-badges');
            if (it.universeRole) {
              el(top, 'span', 'fgl-uni-role-badge', it.universeRole);
            } else {
              el(top, 'div');
            }
            if (it.myRating !== null) {
              el(top, 'div', 'fgl-rating-badge is-mine', `★ ${it.myRating}`);
            } else if (it.externalRatingDisplay) {
              el(top, 'div', 'fgl-rating-badge is-ext', `★ ${it.externalRatingDisplay}`);
            }

            if (supportsProgress(it.category) && it.progress.pct !== null && it.progress.pct > 0 && it.progress.pct < 100) {
              const strip = el(poster, 'div', 'fgl-poster-prog');
              const fill = el(strip, 'div', 'fgl-poster-prog-fill');
              fill.style.width = `${it.progress.pct}%`;
            }

            const cBody = el(card, 'div', 'fgl-uni-card-body');
            const titleEl = el(cBody, 'div', 'fgl-uni-card-title', it.title);
            titleEl.title = it.title;
            titleEl.addEventListener('click', () => this.openDetail(it, { backToUniverse: cleanName }));

            const metaRow = el(cBody, 'div', 'fgl-uni-card-meta');
            const metaText = [it.year ? String(it.year) : '', supportsProgress(it.category) && it.progress.raw ? it.progress.raw : ''].filter(Boolean).join(' · ');
            el(metaRow, 'span', '', metaText || it.category?.name || '');
            if (supportsProgress(it.category) && (it.progress.total === null || (it.progress.current ?? 0) < it.progress.total)) {
              const p1 = el(metaRow, 'button', 'fgl-plus1-sm', '+1');
              p1.type = 'button';
              p1.title = 'Увеличить прогресс на 1';
              p1.addEventListener('click', async (e) => {
                e.stopPropagation();
                await this.index.updateProgress(it, 'delta', 1);
                this.renderMain(true);
                renderContent();
              });
            }

            const footer = el(card, 'div', 'fgl-uni-card-footer');
            footer.addEventListener('click', (e) => e.stopPropagation());
            const statuses = this.index.getStatusesForCategory(it.category.typeValue, it.status);
            this.createDropdown(footer, {
              value: it.status,
              items: [
                ...statuses.map((s) => ({ value: s, label: s, dot: getStatusGroup(s) })),
                { value: '__remove__', label: '✕ Убрать из библиотеки' },
              ],
              highlightActive: false,
              className: 'fgl-dd-side fgl-uni-card-dd',
              onChange: async (val) => {
                if (val === '__remove__') {
                  if (!confirm(`Убрать «${it.title}» из библиотеки в корзину?`)) return;
                  await this.app.fileManager.trashFile(it.file);
                  this.index.rebuildAll();
                  this.renderMain(true);
                  renderContent();
                  return;
                }
                if (val === it.status) return;
                await this.index.updateStatus(it, val);
                this.renderMain(true);
                renderContent();
              },
            });
          }
        }
      }

      // 2. Bottom section: "Связанное" (unselected, not yet in library)
      if (unselectedEntries.length > 0) {
        el(body, 'div', 'fgl-uni-divider');
        const relHead = el(body, 'div', 'fgl-uni-sec-head');
        el(relHead, 'h3', 'fgl-panel-title', 'Связанное').style.margin = '0';
        el(relHead, 'span', 'fgl-section-count', `${unselectedEntries.length} не выбрано`);

        const typeOrder = ['anime', 'manga', 'ranobe'];
        const typeLabels = { anime: 'Аниме', manga: 'Манга', ranobe: 'Ранобэ' };
        const byType = new Map();
        for (const e of unselectedEntries) {
          const t = typeOrder.includes(e.entryType) ? e.entryType : 'anime';
          if (!byType.has(t)) byType.set(t, []);
          byType.get(t).push(e);
        }

        const renderUnselectedCards = (entries) => {
          const grid = el(body, 'div', 'fgl-uni-grid');
          for (const entry of entries) {
            const targetCat = this.index.resolveCategoryForUniverseEntry(entry);
            const card = el(grid, 'div', 'fgl-uni-card is-unselected');
            const poster = el(card, 'div', 'fgl-uni-card-poster');
            if (entry.coverUrl) {
              const img = el(poster, 'img');
              img.src = entry.coverUrl;
              img.alt = entry.title;
              img.loading = 'lazy';
              img.addEventListener('error', () => {
                img.remove();
                el(poster, 'div', 'fgl-cover-fallback', entry.title.slice(0, 2).toUpperCase());
              });
            } else {
              el(poster, 'div', 'fgl-cover-fallback', entry.title.slice(0, 2).toUpperCase());
            }

            const top = el(poster, 'div', 'fgl-card-top-badges');
            const badgeText = entry.role || entry.relation || typeLabels[entry.entryType] || '';
            if (badgeText) el(top, 'span', 'fgl-uni-role-badge', badgeText);
            else el(top, 'div');

            if (entry.url) {
              const extA = el(top, 'a', 'fgl-uni-ext-link');
              extA.href = entry.url;
              extA.target = '_blank';
              extA.rel = 'noopener noreferrer';
              extA.title = 'Открыть на Shikimori';
              setIcon(extA, 'external-link');
              extA.addEventListener('click', (ev) => ev.stopPropagation());
            }

            const cBody = el(card, 'div', 'fgl-uni-card-body');
            const titleEl = el(cBody, 'div', 'fgl-uni-card-title', entry.title);
            titleEl.title = entry.title;

            const metaRow = el(cBody, 'div', 'fgl-uni-card-meta');
            el(metaRow, 'span', '', [typeLabels[entry.entryType] || targetCat.name, entry.year ? String(entry.year) : ''].filter(Boolean).join(' · '));

            const footer = el(card, 'div', 'fgl-uni-card-footer');
            footer.addEventListener('click', (e) => e.stopPropagation());
            const statuses = this.index.getStatusesForCategory(targetCat.typeValue);
            this.createDropdown(footer, {
              value: '',
              placeholder: 'Не выбрано',
              items: statuses.map((s) => ({ value: s, label: s, dot: getStatusGroup(s) })),
              highlightActive: false,
              className: 'fgl-dd-side fgl-uni-card-dd',
              onChange: async (val) => {
                if (!val) return;
                const ddBtn = footer.querySelector('.fgl-dd-btn');
                if (ddBtn) {
                  ddBtn.disabled = true;
                  const lbl = ddBtn.querySelector('.fgl-dd-label');
                  if (lbl) lbl.textContent = 'Добавление…';
                }
                try {
                  await this.index.addUniverseEntryToLibrary(cleanName, entry, val);
                  new Notice(`Добавлено: ${entry.title} (${val})`);
                  this.renderMain(true);
                  renderContent();
                } catch (err) {
                  console.warn('fg-library: add from universe failed', err);
                  new Notice(`Ошибка добавления: ${err?.message || err}`);
                  renderContent();
                }
              },
            });
          }
        };

        const showSubheaders = byType.size > 1;
        for (const t of typeOrder) {
          const list = byType.get(t);
          if (!list || !list.length) continue;
          if (showSubheaders) {
            const sub = el(body, 'div', 'fgl-uni-subhead');
            el(sub, 'span', '', typeLabels[t] || t);
            el(sub, 'span', 'fgl-section-count', `${list.length}`);
          }
          renderUnselectedCards(list);
        }
      }
    };

    renderContent();
  }

  renderPosterCard(parent, item, extraHoverAction = null) {
    const card = el(parent, 'div', 'fgl-card');
    card.addEventListener('click', () => this.openDetail(item));

    const poster = el(card, 'div', 'fgl-card-poster');
    renderCoverBox(poster, item);

    // Top badges: rating + favorite
    const top = el(poster, 'div', 'fgl-card-top-badges');
    if (item.myRating !== null) {
      el(top, 'div', 'fgl-rating-badge is-mine', `★ ${item.myRating}`);
    } else if (item.externalRatingDisplay) {
      el(top, 'div', 'fgl-rating-badge is-ext', `★ ${item.externalRatingDisplay}`);
    } else {
      el(top, 'div');
    }
    if (item.rewatches > 0 || item.favorite) {
      const topRight = el(top, 'div', 'fgl-card-top-right');
      if (item.rewatches > 0) {
        const rw = el(topRight, 'div', 'fgl-rewatch-badge', `↻ ${item.rewatches}`);
        rw.title = `${getRewatchLabel(item.category.typeValue)}: ${item.rewatches}`;
      }
      if (item.favorite) {
        el(topRight, 'div', 'fgl-fav-dot', '♥');
      }
    }

    // Bottom status / progress bar
    const showProgress = supportsProgress(item.category);
    const bottom = el(poster, 'div', 'fgl-card-bottom-bar');
    if (item.status) {
      el(bottom, 'span', `fgl-status-chip is-${item.statusGroup}`, item.status);
    }
    if (showProgress && item.progress.raw) {
      el(bottom, 'span', 'fgl-prog-chip', item.progress.raw);
    }

    if (showProgress && item.progress.pct !== null && item.progress.pct > 0 && item.progress.pct < 100) {
      const strip = el(poster, 'div', 'fgl-poster-prog');
      const fill = el(strip, 'div', 'fgl-poster-prog-fill');
      fill.style.width = `${item.progress.pct}%`;
    }

    // Hover quick actions
    const hover = el(poster, 'div', 'fgl-card-hover');
    hover.addEventListener('click', (e) => e.stopPropagation());

    if (showProgress && (item.progress.total !== null || item.statusGroup === 'active')) {
      const plus = el(hover, 'button', 'fgl-hover-btn', '+1');
      plus.title = 'Увеличить прогресс на 1';
      plus.addEventListener('click', async () => {
        const updated = await this.index.updateProgress(item, 'delta', 1);
        if (updated) {
          const msg = updated.statusGroup === 'completed'
            ? `${updated.title}: ${updated.progress.raw} — ${updated.status}`
            : `${updated.title}: ${updated.progress.raw}`;
          new Notice(msg);
          this.renderMain(true);
        }
      });
    }

    if (extraHoverAction) {
      const xBtn = el(hover, 'button', 'fgl-hover-btn', extraHoverAction.label);
      xBtn.title = extraHoverAction.title || '';
      xBtn.addEventListener('click', () => extraHoverAction.onClick(item));
    } else {
      const statuses = this.index.getStatusesForCategory(item.category.typeValue, item.status);
      this.createDropdown(hover, {
        value: item.status,
        items: statuses.map((s) => ({ value: s, label: s, dot: getStatusGroup(s) })),
        highlightActive: false,
        className: 'fgl-dd-hover',
        onChange: async (val) => {
          if (val === item.status) return;
          await this.index.updateStatus(item, val);
          new Notice(`${item.title}: ${val}`);
          this.renderMain(true);
        },
      });
    }

    el(card, 'div', 'fgl-card-title', item.title);
    return card;
  }

  renderCatalogTable(container = this.mainEl) {
    const wrap = el(container, 'div', 'fgl-table-wrap');
    const table = el(wrap, 'table', 'fgl-table');
    const thead = el(table, 'thead');
    const hrow = el(thead, 'tr');

    const selectedCat = this.filters.cat
      ? this.index.categories.find((c) => c.typeValue === this.filters.cat)
      : null;
    const showProgressCol = !selectedCat || supportsProgress(selectedCat);

    const cols = [
      { label: 'Название', key: 'title' },
      { label: 'Категория', key: '' },
      { label: 'Год', key: 'year' },
      { label: 'Статус', key: '' },
      ...(showProgressCol ? [{ label: 'Прогресс', key: 'progress' }] : []),
      { label: 'Моя', key: 'myRating' },
      { label: 'Внешн.', key: 'externalRating' },
      { label: 'Подборки', key: '' },
    ];
    for (const c of cols) {
      const arrow = c.key && this.filters.sortKey === c.key ? (this.filters.sortAsc ? ' ↑' : ' ↓') : '';
      const th = el(hrow, 'th', '', c.label + arrow);
      if (c.key) {
        th.addEventListener('click', () => {
          if (this.filters.sortKey === c.key) this.filters.sortAsc = !this.filters.sortAsc;
          else {
            this.filters.sortKey = c.key;
            this.filters.sortAsc = c.key === 'title';
          }
          this.renderMain();
        });
      }
    }

    const tbody = el(table, 'tbody');
    const appendRow = (item) => {
      const tr = el(tbody, 'tr', 'fgl-row');
      tr.addEventListener('click', () => this.openDetail(item));

      const tdTitle = el(tr, 'td');
      const tc = el(tdTitle, 'div', 'fgl-table-title-cell');
      const th = el(tc, 'div', 'fgl-table-thumb');
      if (item.coverUrl) {
        const img = el(th, 'img');
        img.src = item.coverUrl;
        img.loading = 'lazy';
        img.addEventListener('error', () => img.remove());
      }
      const txt = el(tc, 'div');
      txt.style.minWidth = '0';
      el(txt, 'div', 'fgl-table-name', (item.favorite ? '♥ ' : '') + item.title);
      if (item.aliases[0]) el(txt, 'div', 'fgl-table-alias', item.aliases[0]);

      el(tr, 'td', '', item.category.name);
      el(tr, 'td', '', item.year ? String(item.year) : '—');

      const tdSt = el(tr, 'td');
      let curItem = item;
      const statuses = this.index.getStatusesForCategory(item.category.typeValue, item.status);
      this.createDropdown(tdSt, {
        value: item.status,
        items: statuses.map((s) => ({ value: s, label: s, dot: getStatusGroup(s) })),
        highlightActive: false,
        className: 'fgl-dd-table',
        onChange: async (val) => {
          if (val === curItem.status) return;
          const updated = await this.index.updateStatus(curItem, val);
          if (updated) curItem = updated;
          new Notice(`${curItem.title}: ${val}`);
        },
      });

      if (showProgressCol) {
        const tdProg = el(tr, 'td');
        const pi = el(tdProg, 'div', 'fgl-prog-inline');
        pi.addEventListener('click', (e) => e.stopPropagation());
        const showItemProgress = supportsProgress(item.category);
        const progRaw = showItemProgress ? item.progress.raw : '';
        const pLbl = el(pi, 'span', '', progRaw || (item.rewatches > 0 ? '' : '—'));
        if (!progRaw && item.rewatches > 0) pLbl.style.display = 'none';
        if (showItemProgress && (item.progress.total !== null || item.statusGroup === 'active')) {
          const pBtn = el(pi, 'button', 'fgl-plus1-sm', '+1');
          pBtn.addEventListener('click', async () => {
            const prevSt = curItem.status;
            const updated = await this.index.updateProgress(curItem, 'delta', 1);
            if (updated) {
              curItem = updated;
              if (updated.status !== prevSt) {
                new Notice(`${updated.title}: ${updated.progress.raw} — ${updated.status}`);
                this.renderMain(true);
              } else {
                pLbl.textContent = updated.progress.raw || (curItem.rewatches > 0 ? '' : '—');
                pLbl.style.display = updated.progress.raw || curItem.rewatches <= 0 ? '' : 'none';
              }
            }
          });
        }
        if (item.rewatches > 0) {
          const rwMini = el(pi, 'span', 'fgl-rewatch-mini', `↻ ${item.rewatches}`);
          rwMini.title = `${getRewatchLabel(item.category.typeValue)}: ${item.rewatches}`;
        }
      }

      const tdMy = el(tr, 'td', '', item.myRating !== null ? `★ ${item.myRating}` : '—');
      if (item.myRating !== null) tdMy.style.color = '#7dd3fc';
      el(tr, 'td', '', item.externalRatingDisplay ? `${item.externalRatingDisplay}` : '—');

      const tdCol = el(tr, 'td');
      for (const c of item.customCollections.slice(0, 3)) {
        el(tdCol, 'span', 'fgl-tag-mini', c);
      }
    };

    for (const item of this.currentFiltered.slice(0, this.renderedLimit)) appendRow(item);
    this.attachInfiniteScroll(() => {
      const next = this.currentFiltered.slice(this.renderedLimit, this.renderedLimit + PAGE_SIZE_TABLE);
      if (!next.length) return false;
      for (const item of next) appendRow(item);
      this.renderedLimit += next.length;
      return this.renderedLimit < this.currentFiltered.length;
    }, container);
  }

  attachInfiniteScroll(loadMore, container = this.mainEl) {
    if (this.renderedLimit >= this.currentFiltered.length) return;
    const sentinel = el(container, 'div', 'fgl-sentinel', `Показано ${this.renderedLimit} из ${this.currentFiltered.length} — прокрутите ниже…`);
    this.observer = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      const hasMore = loadMore();
      if (!hasMore) {
        this.observer.disconnect();
        sentinel.remove();
      } else {
        sentinel.textContent = `Показано ${this.renderedLimit} из ${this.currentFiltered.length} — прокрутите ниже…`;
      }
    }, { root: this.mainEl, rootMargin: '280px' });
    this.observer.observe(sentinel);
  }

  // ==================== TAB 3: COLLECTIONS ====================

  renderCollectionsTab() {
    if (this.selectedShelf) {
      this.renderShelfDetail(this.selectedShelf);
      return;
    }

    const head = el(this.mainEl, 'div', 'fgl-section-head');
    const tw = el(head, 'div', 'fgl-section-title-wrap');
    el(tw, 'h2', 'fgl-section-title', 'Коллекции и полки');
    el(tw, 'span', 'fgl-section-count', `${this.index.allCustomCollections.length} пользовательских`);

    const ctrls = el(head, 'div', 'fgl-section-controls');
    const sysToggle = el(ctrls, 'button', `fgl-pill ${this.showSystemShelves ? 'is-active' : ''}`, 'Системные полки (статусы)');
    sysToggle.addEventListener('click', () => {
      this.showSystemShelves = !this.showSystemShelves;
      this.renderMain();
    });

    const newBtn = el(ctrls, 'button', 'fgl-btn is-primary');
    iconSpan(newBtn, 'plus');
    el(newBtn, 'span', '', 'Новая коллекция');
    newBtn.addEventListener('click', () => {
      this.openPromptModal('Новая коллекция', 'Например: На выходные, Лучший сай-фай…', '', async (name) => {
        if (!name.trim()) return;
        await this.plugin.ensureCustomCollectionSaved(name.trim());
        this.index.recomputeDerived();
        new Notice(`Коллекция «${name.trim()}» создана`);
        this.renderMain();
      });
    });

    const grid = el(this.mainEl, 'div', 'fgl-shelves-grid');
    for (const c of this.index.allCustomCollections) {
      this.renderShelfCard(grid, c.name, false);
    }
    if (this.showSystemShelves) {
      for (const st of this.index.allStatuses) {
        this.renderShelfCard(grid, st, true);
      }
    }
    if (!this.index.allCustomCollections.length && !this.showSystemShelves) {
      el(this.mainEl, 'div', 'fgl-empty', 'Пользовательских коллекций пока нет. Нажмите «Новая коллекция».');
    }
  }

  renderShelfCard(parent, name, isSystem) {
    const items = this.index.items.filter((i) => i.collections.includes(name));
    const card = el(parent, 'div', 'fgl-shelf-card');
    card.addEventListener('click', () => {
      this.selectedShelf = { name, isSystem };
      this.renderMain();
    });

    const collage = el(card, 'div', 'fgl-shelf-collage');
    const covers = items.map((i) => i.coverUrl).filter(Boolean).slice(0, 4);
    if (!covers.length) {
      const empty = el(collage, 'div', 'fgl-shelf-collage-empty fgl-shelf-collage-single', 'Нет обложек');
      empty.style.gridColumn = 'span 2';
    } else if (covers.length === 1) {
      const img = el(collage, 'img', 'fgl-shelf-collage-single');
      img.src = covers[0];
      img.loading = 'lazy';
    } else {
      for (const url of covers) {
        const img = el(collage, 'img');
        img.src = url;
        img.loading = 'lazy';
        img.addEventListener('error', () => img.remove());
      }
      for (let i = covers.length; i < 4; i++) {
        el(collage, 'div', 'fgl-shelf-collage-empty');
      }
    }

    const info = el(card, 'div', 'fgl-shelf-info');
    const left = el(info, 'div');
    left.style.minWidth = '0';
    el(left, 'div', 'fgl-shelf-name', name);
    el(left, 'div', 'fgl-shelf-count', `${items.length} тайтл. ${isSystem ? '· статус' : ''}`);

    if (!isSystem) {
      const acts = el(info, 'div', 'fgl-shelf-actions');
      const ren = el(acts, 'button', 'fgl-shelf-mini-btn');
      ren.title = 'Переименовать';
      setIcon(ren, 'pencil');
      ren.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openPromptModal('Переименовать коллекцию', 'Новое название', name, async (next) => {
          if (!next.trim() || next.trim() === name) return;
          await this.index.renameCollection(name, next.trim());
          new Notice(`Переименовано в «${next.trim()}»`);
          this.renderMain();
        });
      });

      const del = el(acts, 'button', 'fgl-shelf-mini-btn');
      del.title = 'Удалить полку';
      setIcon(del, 'trash-2');
      del.addEventListener('click', async (e) => {
        e.stopPropagation();
        await this.index.deleteCollection(name);
        new Notice(`Коллекция «${name}» удалена`);
        this.renderMain();
      });
    }
  }

  renderShelfDetail(shelf) {
    const items = this.index.items.filter((i) => i.collections.includes(shelf.name));
    const head = el(this.mainEl, 'div', 'fgl-section-head');
    const left = el(head, 'div', 'fgl-section-title-wrap');
    const back = el(left, 'button', 'fgl-btn');
    iconSpan(back, 'arrow-left');
    el(back, 'span', '', 'Все коллекции');
    back.addEventListener('click', () => {
      this.selectedShelf = null;
      this.renderMain();
    });
    el(left, 'h2', 'fgl-section-title', shelf.name);
    el(left, 'span', 'fgl-section-count', `${items.length}`);

    if (!shelf.isSystem) {
      const ctrls = el(head, 'div', 'fgl-section-controls');
      const ren = el(ctrls, 'button', 'fgl-btn', 'Переименовать');
      ren.addEventListener('click', () => {
        this.openPromptModal('Переименовать коллекцию', 'Новое название', shelf.name, async (next) => {
          if (!next.trim() || next.trim() === shelf.name) return;
          await this.index.renameCollection(shelf.name, next.trim());
          this.selectedShelf = { name: next.trim(), isSystem: false };
          this.renderMain();
        });
      });
      const del = el(ctrls, 'button', 'fgl-btn is-danger', 'Удалить полку');
      del.addEventListener('click', async () => {
        await this.index.deleteCollection(shelf.name);
        this.selectedShelf = null;
        new Notice(`Коллекция «${shelf.name}» удалена`);
        this.renderMain();
      });

      // Quick add title picker
      const picker = el(this.mainEl, 'div', 'fgl-picker-panel');
      const inp = el(picker, 'input', 'fgl-filter-input');
      inp.style.width = '100%';
      inp.placeholder = `Добавить тайтл в «${shelf.name}» — начните вводить название…`;
      const res = el(picker, 'div', 'fgl-picker-results');
      inp.addEventListener('input', () => {
        res.innerHTML = '';
        const q = inp.value.trim().toLowerCase();
        if (q.length < 2) return;
        const found = this.index.items.filter((i) => i.searchText.includes(q) && !i.collections.includes(shelf.name)).slice(0, 12);
        for (const it of found) {
          const row = el(res, 'div', 'fgl-picker-row');
          el(row, 'span', '', `${it.title}`).style.fontWeight = '600';
          el(row, 'span', 'fgl-section-count', `${it.category.name}${it.year ? ' · ' + it.year : ''}`);
          const addBtn = el(row, 'button', 'fgl-btn is-primary', '+ Добавить');
          addBtn.style.marginLeft = 'auto';
          addBtn.addEventListener('click', async () => {
            await this.index.toggleCollection(it, shelf.name, true);
            new Notice(`Добавлено в «${shelf.name}»`);
            this.renderMain(true);
          });
        }
      });
    }

    if (!items.length) {
      el(this.mainEl, 'div', 'fgl-empty', 'Эта полка пока пуста.');
      return;
    }

    const grid = el(this.mainEl, 'div', 'fgl-grid');
    for (const item of items) {
      this.renderPosterCard(grid, item, shelf.isSystem ? null : {
        label: 'Убрать',
        title: `Убрать из «${shelf.name}»`,
        onClick: async (it) => {
          await this.index.toggleCollection(it, shelf.name, false);
          this.renderMain(true);
        },
      });
    }
  }

  // ==================== TAB 4: STATS & DIARY ====================

  getAvailableCompletionYears(includeHistory = false) {
    const years = new Set([String(new Date().getFullYear())]);
    for (const item of this.index.items) {
      for (const d of getItemCompletionDates(item)) {
        years.add(d.iso.slice(0, 4));
      }
      if (includeHistory) {
        for (const h of item.history) {
          if (h.iso) years.add(h.iso.slice(0, 4));
        }
      }
    }
    return [...years].filter((y) => /^\d{4}$/.test(y)).sort((a, b) => b.localeCompare(a));
  }

  renderStatsTab() {
    const head = el(this.mainEl, 'div', 'fgl-section-head');
    const sub = el(head, 'div', 'fgl-subtabs');
    sub.style.marginBottom = '0';
    for (const [id, label] of [['stats', 'Статистика'], ['diary', 'Личный дневник']]) {
      const btn = el(sub, 'button', `fgl-nav-btn ${this.statsSubtab === id ? 'is-active' : ''}`, label);
      btn.addEventListener('click', () => {
        this.statsSubtab = id;
        this.renderMain();
      });
    }

    if (this.statsSubtab === 'stats') {
      const ctrls = el(head, 'div', 'fgl-section-controls');
      const years = this.getAvailableCompletionYears(false);
      this.createDropdown(ctrls, {
        value: this.statsYear,
        placeholder: 'За всё время',
        highlightActive: Boolean(this.statsYear),
        items: [
          { value: '', label: 'За всё время' },
          ...years.map((y) => ({ value: y, label: `Итоги ${y} года` })),
        ],
        onChange: (val) => {
          this.statsYear = val;
          this.renderMain();
        },
      });
      if (this.statsYear) {
        const diaryBtn = el(ctrls, 'button', 'fgl-btn', `Дневник за ${this.statsYear}`);
        diaryBtn.addEventListener('click', () => {
          this.statsSubtab = 'diary';
          this.diaryFilters.period = `year:${this.statsYear}`;
          this.diaryFilters.kind = 'completed';
          this.renderMain();
        });
      }
      const wrapBtn = el(ctrls, 'button', 'fgl-btn is-primary fgl-wrapped-launch-btn');
      iconSpan(wrapBtn, 'sparkles');
      el(wrapBtn, 'span', '', 'Итоги года');
      wrapBtn.addEventListener('click', () => {
        this.openWrappedModal({ year: this.statsYear, categoryType: 'Anime' });
      });
    }

    if (this.statsSubtab === 'diary') this.renderDiarySubtab();
    else this.renderStatsSubtab();
  }

  renderStatsSubtab() {
    const all = this.index.items;
    const year = this.statsYear;
    const scope = year
      ? all.filter((i) => getItemCompletionDates(i).some((d) => d.iso.startsWith(`${year}-`)))
      : all;

    if (year && !scope.length) {
      el(this.mainEl, 'div', 'fgl-empty', `За ${year} год пока нет завершённых тайтлов с указанной датой завершения.`);
      return;
    }

    const completed = year ? scope : scope.filter((i) => i.statusGroup === 'completed');
    const active = scope.filter((i) => i.statusGroup === 'active');
    const rated = scope.filter((i) => i.myRating !== null);
    const avgAll = rated.length ? (rated.reduce((s, i) => s + i.myRating, 0) / rated.length).toFixed(2) : '—';

    // Total hours estimate (games playtime + movies/anime/series runtime)
    let totalHours = 0;
    for (const i of scope) {
      if (i.category.typeValue === 'Game' && i.playtime) {
        totalHours += i.playtime;
      } else if (i.category.typeValue === 'Movie' && i.statusGroup === 'completed' && i.runtime) {
        const runs = year
          ? Math.max(1, getItemCompletionDates(i).filter((d) => d.iso.startsWith(`${year}-`)).length)
          : 1 + Math.max(i.rewatches || 0, (i.rewatchDates || []).length);
        totalHours += (i.runtime / 60) * runs;
      } else if ((i.category.typeValue === 'Anime' || i.category.typeValue === 'Series') && i.runtime) {
        const eps = i.progress.current ?? (i.statusGroup === 'completed' ? i.progress.total : 0);
        if (eps && eps > 0) {
          const runs = year
            ? Math.max(1, getItemCompletionDates(i).filter((d) => d.iso.startsWith(`${year}-`)).length)
            : (i.statusGroup === 'completed' ? 1 + Math.max(i.rewatches || 0, (i.rewatchDates || []).length) : 1);
          totalHours += ((eps * i.runtime) / 60) * runs;
        }
      }
    }

    const kpi = el(this.mainEl, 'div', year ? 'fgl-kpi-strip' : 'fgl-kpi-strip is-6');
    const addK = (lbl, val, sub, color, onClick = null) => {
      const c = el(kpi, 'div', `fgl-kpi${onClick ? ' is-clickable' : ''}`);
      el(c, 'div', 'fgl-kpi-dot').style.background = color;
      el(c, 'div', 'fgl-kpi-label', lbl);
      el(c, 'div', 'fgl-kpi-value', String(val));
      el(c, 'div', 'fgl-kpi-sub', sub);
      if (onClick) c.addEventListener('click', onClick);
    };
    if (year) {
      addK(`Завершено за ${year}`, scope.length, 'по дате завершения', '#38bdf8', () => this.openCatalogWith({ finishedYear: year, cat: '', status: '' }));
      addK('Оценено', rated.length, `${scope.length - rated.length} без оценки`, '#7dd3fc');
      addK('Средняя оценка', avgAll, 'по шкале 1–10', '#c084fc');
      addK('Примерное время', formatTotalHours(totalHours), 'часы и просмотры', '#60a5fa');
    } else {
      addK('Всего тайтлов', scope.length, `${this.index.categories.length} категорий`, '#8b5cf6');
      addK('Завершено', completed.length, `${Math.round((completed.length / (scope.length || 1)) * 100)}%`, '#38bdf8');
      addK('В процессе', active.length, 'активно сейчас', '#ec4899');
      addK('Оценено', rated.length, `${scope.length - rated.length} без оценки`, '#7dd3fc');
      addK('Средняя оценка', avgAll, 'по шкале 1–10', '#c084fc');
      addK('Примерное время', formatTotalHours(totalHours), 'часы и просмотры', '#60a5fa');
    }

    const renderMonthsPanel = () => {
      const mPanel = el(this.mainEl, 'div', 'fgl-panel');
      if (year) mPanel.style.marginBottom = '18px';
      el(mPanel, 'h3', 'fgl-panel-title', year ? `Завершено по месяцам (${year})` : 'Завершено по месяцам');
      const mCounts = new Map();
      for (const i of scope) {
        for (const d of getItemCompletionDates(i)) {
          if (year && !d.iso.startsWith(`${year}-`)) continue;
          const ym = d.iso.slice(0, 7);
          mCounts.set(ym, (mCounts.get(ym) || 0) + 1);
        }
      }
      const months = year
        ? Array.from({ length: 12 }, (_, idx) => {
          const mm = String(idx + 1).padStart(2, '0');
          const ym = `${year}-${mm}`;
          return [ym, mCounts.get(ym) || 0];
        })
        : [...mCounts.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-12);

      if (!months.length) {
        el(mPanel, 'div', 'fgl-empty', 'Пока нет дат завершения. Когда вы завершаете тайтл, дата сохраняется автоматически.');
      } else {
        const mHist = el(mPanel, 'div', 'fgl-hist');
        const maxM = Math.max(1, ...months.map((x) => x[1]));
        for (const [ym, count] of months) {
          const [y, m] = ym.split('-');
          const col = el(mHist, 'div', 'fgl-hist-col');
          el(col, 'span', 'fgl-hist-num', year ? (count ? String(count) : '') : String(count));
          const bar = el(col, 'div', `fgl-hist-bar ${count ? 'is-green' : 'is-empty'}`);
          bar.style.height = count ? `${Math.max(4, Math.round((count / maxM) * 116))}px` : '2px';
          const lbl = year ? (MONTHS_RU[Number(m) - 1] || m) : `${MONTHS_RU[Number(m) - 1] || m} ${y.slice(2)}`;
          el(col, 'span', 'fgl-hist-label', lbl);
        }
      }
    };

    if (year) {
      renderMonthsPanel();
    } else {
      // Status segmented bar panel
      const stPanel = el(this.mainEl, 'div', 'fgl-panel');
      stPanel.style.marginBottom = '18px';
      el(stPanel, 'h3', 'fgl-panel-title', 'Распределение по статусам');
      const seg = el(stPanel, 'div', 'fgl-seg-bar');
      const leg = el(stPanel, 'div', 'fgl-legend');
      for (const [grp, lbl] of Object.entries(ACTIVE_GROUP_LABEL)) {
        const cnt = scope.filter((i) => i.statusGroup === grp).length;
        if (!cnt) continue;
        const pct = (cnt / scope.length) * 100;
        const part = el(seg, 'div');
        part.style.width = `${pct}%`;
        part.style.background = GROUP_COLOR[grp];
        part.title = `${lbl}: ${cnt}`;
        const li = el(leg, 'div', 'fgl-legend-item');
        el(li, 'span', 'fgl-legend-dot').style.background = GROUP_COLOR[grp];
        el(li, 'span', '', `${lbl}: ${cnt} (${Math.round(pct)}%)`);
      }
    }

    const grid = el(this.mainEl, 'div', 'fgl-stats-grid');

    // By Category
    const catPanel = el(grid, 'div', 'fgl-panel');
    el(catPanel, 'h3', 'fgl-panel-title', 'По категориям');
    const catList = el(catPanel, 'div', 'fgl-bar-list');
    let catCounts = this.index.categories.map((c) => ({
      cat: c,
      count: scope.filter((i) => i.category.typeValue === c.typeValue).length,
    }));
    if (year) catCounts = catCounts.filter((x) => x.count > 0);
    catCounts.sort((a, b) => b.count - a.count);
    const maxCat = Math.max(1, ...catCounts.map((x) => x.count));
    for (const { cat, count } of catCounts) {
      const row = el(catList, 'div', 'fgl-bar-item is-clickable');
      el(row, 'span', 'fgl-bar-item-label', cat.name);
      const track = el(row, 'div', 'fgl-bar-track');
      el(track, 'div', 'fgl-bar-val-fill is-blue').style.width = `${(count / maxCat) * 100}%`;
      el(row, 'span', 'fgl-bar-item-num', String(count));
      row.addEventListener('click', () => this.openCatalogWith({ cat: cat.typeValue, status: '', finishedYear: year }));
    }

    // Ratings Histogram
    const ratPanel = el(grid, 'div', 'fgl-panel');
    el(ratPanel, 'h3', 'fgl-panel-title', 'Распределение моих оценок');
    const hist = el(ratPanel, 'div', 'fgl-hist');
    const rBuckets = Array.from({ length: 10 }, (_, idx) => {
      const score = idx + 1;
      return { score, count: rated.filter((i) => Math.round(i.myRating) === score).length };
    });
    const maxR = Math.max(1, ...rBuckets.map((b) => b.count));
    for (const b of rBuckets) {
      const col = el(hist, 'div', 'fgl-hist-col');
      el(col, 'span', 'fgl-hist-num', b.count ? String(b.count) : '');
      const tone = b.score <= 3 ? 'is-score-low' : b.score <= 6 ? 'is-score-mid' : b.score <= 8 ? 'is-score-high' : 'is-score-top';
      const bar = el(col, 'div', `fgl-hist-bar ${tone}`);
      bar.style.height = `${Math.max(3, Math.round((b.count / maxR) * 116))}px`;
      el(col, 'span', 'fgl-hist-label', String(b.score));
    }

    // Top genres (merged EN/RU synonyms per item)
    const gPanel = el(grid, 'div', 'fgl-panel');
    el(gPanel, 'h3', 'fgl-panel-title', 'Топ-12 жанров');
    const gCounts = new Map();
    for (const i of scope) {
      const uniqueCanon = new Set(i.genres.map(canonicalizeGenre));
      for (const g of uniqueCanon) gCounts.set(g, (gCounts.get(g) || 0) + 1);
    }
    const topG = [...gCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
    const maxG = Math.max(1, ...topG.map((x) => x[1]));
    const gList = el(gPanel, 'div', 'fgl-bar-list');
    for (const [g, count] of topG) {
      const row = el(gList, 'div', 'fgl-bar-item is-clickable');
      el(row, 'span', 'fgl-bar-item-label', g);
      const track = el(row, 'div', 'fgl-bar-track');
      el(track, 'div', 'fgl-bar-val-fill is-purple').style.width = `${(count / maxG) * 100}%`;
      el(row, 'span', 'fgl-bar-item-num', String(count));
      row.addEventListener('click', () => this.openCatalogWith({ genre: `canon:${g}`, cat: '', status: '', finishedYear: year }));
    }

    // Average rating by category
    const avgPanel = el(grid, 'div', 'fgl-panel');
    el(avgPanel, 'h3', 'fgl-panel-title', 'Средняя оценка по категориям');
    const avgList = el(avgPanel, 'div', 'fgl-bar-list');
    for (const c of this.index.categories) {
      const rc = rated.filter((i) => i.category.typeValue === c.typeValue);
      if (!rc.length) continue;
      const avg = rc.reduce((s, i) => s + i.myRating, 0) / rc.length;
      const row = el(avgList, 'div', 'fgl-bar-item');
      el(row, 'span', 'fgl-bar-item-label', `${c.name} (${rc.length})`);
      const track = el(row, 'div', 'fgl-bar-track');
      const fill = el(track, 'div', 'fgl-bar-val-fill is-pink');
      fill.style.width = `${(avg / 10) * 100}%`;
      el(row, 'span', 'fgl-bar-item-num', avg.toFixed(1));
    }

    if (!year) renderMonthsPanel();
  }

  renderDiarySubtab() {
    const fbar = el(this.mainEl, 'div', 'fgl-filters');
    this.createDropdown(fbar, {
      value: this.diaryFilters.cat,
      placeholder: 'Все категории',
      items: [
        { value: '', label: 'Все категории' },
        ...this.index.categories.map((c) => ({ value: c.typeValue, label: c.name })),
      ],
      onChange: (val) => {
        this.diaryFilters.cat = val;
        this.renderMain();
      },
    });

    const availableYears = this.getAvailableCompletionYears(true);
    this.createDropdown(fbar, {
      value: this.diaryFilters.period,
      placeholder: 'За всё время',
      highlightActive: this.diaryFilters.period !== 'all',
      items: [
        { value: 'all', label: 'За всё время' },
        { value: '7', label: 'Последние 7 дней' },
        { value: '30', label: 'Последние 30 дней' },
        { value: '365', label: 'Последние 365 дней' },
        { isGroup: true, label: 'По годам' },
        ...availableYears.map((y) => ({ value: `year:${y}`, label: `${y} год` })),
      ],
      onChange: (val) => {
        this.diaryFilters.period = val;
        this.renderMain();
      },
    });

    this.createDropdown(fbar, {
      value: this.diaryFilters.kind,
      placeholder: 'Все события',
      highlightActive: this.diaryFilters.kind !== 'all',
      items: [
        { value: 'all', label: 'Все события' },
        { value: 'completed', label: 'Завершено' },
        { value: 'rating', label: 'Оценено' },
        { value: 'status', label: 'Смена статуса' },
        { value: 'added', label: 'Добавлено' },
      ],
      onChange: (val) => {
        this.diaryFilters.kind = val;
        this.renderMain();
      },
    });

    const period = this.diaryFilters.period;
    const isYearPeriod = period.startsWith('year:');
    const targetYear = isYearPeriod ? period.slice(5) : '';
    const cutoffTs = (!isYearPeriod && period !== 'all') ? Date.now() - Number(period) * 86400000 : 0;
    const matchesPeriod = (iso, ts) => {
      if (isYearPeriod) return Boolean(iso && iso.startsWith(`${targetYear}-`));
      if (cutoffTs) return ts >= cutoffTs;
      return true;
    };

    const events = [];
    for (const item of this.index.items) {
      if (this.diaryFilters.cat && item.category.typeValue !== this.diaryFilters.cat) continue;
      for (const h of item.history) {
        if (!matchesPeriod(h.iso, h.ts)) continue;
        events.push({ item, iso: h.iso, ts: h.ts, kind: h.kind, text: h.text });
      }
      if (item.finishedDate.iso && matchesPeriod(item.finishedDate.iso, item.finishedDate.ts)) {
        const dup = item.history.some((h) => h.iso === item.finishedDate.iso && h.kind === 'completed');
        if (!dup) {
          events.push({ item, iso: item.finishedDate.iso, ts: item.finishedDate.ts, kind: 'completed', text: 'Завершено' });
        }
      }
      const rwVerb = item.category.typeValue === 'Game'
        ? 'Перепройдено'
        : (item.category.typeValue === 'Book' || item.category.typeValue === 'Comic' ? 'Перечитано' : 'Пересмотрено');
      for (const rd of (item.rewatchDates || [])) {
        if (!matchesPeriod(rd.iso, rd.ts)) continue;
        const dup = item.history.some((h) => h.iso === rd.iso && h.kind === 'completed');
        if (!dup) {
          events.push({ item, iso: rd.iso, ts: rd.ts, kind: 'completed', text: rwVerb });
        }
      }
      if (item.dateAdded.iso && matchesPeriod(item.dateAdded.iso, item.dateAdded.ts)) {
        events.push({ item, iso: item.dateAdded.iso, ts: item.dateAdded.ts, kind: 'added', text: `Добавлено в «${item.status || 'библиотеку'}»` });
      }
    }

    const filtered = events
      .filter((e) => this.diaryFilters.kind === 'all' || e.kind === this.diaryFilters.kind)
      .sort((a, b) => b.ts - a.ts);

    const groups = new Map();
    for (const ev of filtered.slice(0, 260)) {
      if (!groups.has(ev.iso)) groups.set(ev.iso, []);
      groups.get(ev.iso).push(ev);
    }

    const meta = el(fbar, 'div', 'fgl-filter-meta');
    el(meta, 'span', '', `Событий: ${filtered.length}`);

    if (!groups.size) {
      el(this.mainEl, 'div', 'fgl-empty', 'Событий за выбранный период нет.');
      return;
    }

    const kindLabel = { completed: 'Завершено', rating: 'Оценка', status: 'Статус', added: 'Добавлено' };
    for (const [iso, list] of groups.entries()) {
      const grp = el(this.mainEl, 'div', 'fgl-diary-group');
      el(grp, 'div', 'fgl-diary-date', formatRuDate(iso));
      const ul = el(grp, 'div', 'fgl-diary-list');
      for (const ev of list) {
        const row = el(ul, 'div', 'fgl-diary-row');
        row.addEventListener('click', () => this.openDetail(ev.item));

        const thumb = el(row, 'div', 'fgl-diary-thumb');
        const fallbacks = Array.isArray(ev.item.coverFallbacks) ? ev.item.coverFallbacks : [];
        let fbIdx = 0;
        const firstSrc = ev.item.coverUrl || fallbacks[fbIdx++];
        if (firstSrc) {
          const img = el(thumb, 'img');
          img.src = firstSrc;
          img.alt = '';
          img.loading = 'lazy';
          img.addEventListener('error', () => {
            if (fbIdx < fallbacks.length) {
              img.src = fallbacks[fbIdx++];
              return;
            }
            img.remove();
            el(thumb, 'div', 'fgl-diary-thumb-empty', (ev.item.title || '?').slice(0, 1).toUpperCase());
          });
        } else {
          el(thumb, 'div', 'fgl-diary-thumb-empty', (ev.item.title || '?').slice(0, 1).toUpperCase());
        }

        el(row, 'span', `fgl-diary-kind is-${ev.kind}`, kindLabel[ev.kind] || ev.kind);

        const main = el(row, 'div', 'fgl-diary-main');
        el(main, 'span', 'fgl-diary-title', ev.item.title);
        el(main, 'span', 'fgl-section-count', ev.item.category.name);

        if (ev.item.myRating !== null) {
          el(row, 'span', 'fgl-diary-score', `★ ${ev.item.myRating}`);
        }
        el(row, 'span', 'fgl-diary-text', ev.text);
      }
    }
  }

  // ==================== OVERLAY: DETAIL CARD ====================

  closeOverlay() {
    this.closeDropdown();
    if (typeof this.overlayCleanup === 'function') {
      try { this.overlayCleanup(); } catch {}
      this.overlayCleanup = null;
    }
    if (this.overlayEl) {
      this.overlayEl.remove();
      this.overlayEl = null;
    }
    this.openDetailItemPath = null;
    clearTimeout(this.noteSaveTimer);
  }

  async openDetail(itemRef, opts = {}) {
    const item = this.index.getItem(itemRef.path) || itemRef;
    this.closeOverlay();
    this.openDetailItemPath = item.path;
    const backUniverse = opts?.backToUniverse || item.universe || '';

    const overlay = el(this.rootEl, 'div', 'fgl-overlay');
    this.overlayEl = overlay;
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) {
        this.closeOverlay();
        this.renderMain(true);
      }
    });

    const modal = el(overlay, 'div', 'fgl-detail');
    const closeBtn = el(modal, 'button', 'fgl-detail-close');
    setIcon(closeBtn, 'x');
    closeBtn.addEventListener('click', () => {
      this.closeOverlay();
      this.renderMain(true);
    });

    // Hero section
    const hero = el(modal, 'div', 'fgl-detail-hero');
    const bgSrc = item.gallery[0] || item.coverUrl;
    if (bgSrc) {
      const bg = el(hero, 'img', 'fgl-detail-backdrop');
      bg.src = bgSrc;
      bg.alt = '';
      bg.addEventListener('error', () => bg.remove());
    }
    el(hero, 'div', 'fgl-detail-backdrop-grad');

    const inner = el(hero, 'div', 'fgl-detail-hero-inner');
    const posterWrap = el(inner, 'div', 'fgl-detail-poster');
    renderCoverBox(posterWrap, item);

    const head = el(inner, 'div', 'fgl-detail-head');
    const kicker = el(head, 'div', 'fgl-detail-kicker');
    el(kicker, 'span', 'fgl-detail-cat', item.category.name);
    if (item.year) el(kicker, 'span', '', String(item.year));
    if (item.runtime) el(kicker, 'span', '', `· ${item.runtime} мин`);
    if (item.playtime) el(kicker, 'span', '', `· ${item.playtime} ч в игре`);
    if (item.country.length) el(kicker, 'span', '', `· ${item.country.join(', ')}`);

    el(head, 'h1', 'fgl-detail-title', item.title);
    if (item.aliases.length) el(head, 'div', 'fgl-detail-alias', item.aliases.join(' / '));

    if (item.externalRatings.length || item.myRating !== null) {
      const rats = el(head, 'div', 'fgl-detail-ratings');
      if (item.myRating !== null) {
        const mc = el(rats, 'div', 'fgl-ext-chip');
        el(mc, 'span', 'fgl-ext-chip-label', 'Моя');
        el(mc, 'span', 'fgl-ext-chip-val', `★ ${item.myRating}/10`);
      }
      for (const r of item.externalRatings) {
        const rc = el(rats, 'div', 'fgl-ext-chip');
        el(rc, 'span', 'fgl-ext-chip-label', r.label);
        el(rc, 'span', 'fgl-ext-chip-val', r.display);
      }
    }

    if (item.genres.length) {
      const gs = el(head, 'div', 'fgl-genres');
      for (const g of item.genres) el(gs, 'span', 'fgl-genre-chip', g);
    }

    const mlist = el(head, 'div', 'fgl-detail-meta-list');
    if (item.creators.length) {
      const row = el(mlist, 'div');
      el(row, 'span', 'is-lbl', 'Автор / студия: ');
      row.appendChild(document.createTextNode(item.creators.join(', ')));
    }
    if (item.cast.length) {
      const row = el(mlist, 'div');
      el(row, 'span', 'is-lbl', 'В ролях: ');
      row.appendChild(document.createTextNode(item.cast.join(', ')));
    }
    if (item.platforms.length) {
      const row = el(mlist, 'div');
      el(row, 'span', 'is-lbl', 'Платформы: ');
      row.appendChild(document.createTextNode(item.platforms.join(', ')));
    }

    const links = el(head, 'div', 'fgl-detail-links');
    const favBtn = el(links, 'button', `fgl-btn ${item.favorite ? 'is-primary' : ''}`);
    iconSpan(favBtn, 'heart');
    const favLbl = el(favBtn, 'span', '', item.favorite ? 'В любимом' : 'В любимое');
    favBtn.addEventListener('click', async () => {
      const prev = item.favorite;
      const next = !prev;
      item.favorite = next;
      favBtn.classList.toggle('is-primary', next);
      favLbl.textContent = next ? 'В любимом' : 'В любимое';
      try {
        const updated = await this.index.toggleFavorite(item);
        if (updated) {
          item.favorite = updated.favorite;
          favBtn.classList.toggle('is-primary', updated.favorite);
          favLbl.textContent = updated.favorite ? 'В любимом' : 'В любимое';
        }
        this.renderMain(true);
      } catch (err) {
        item.favorite = prev;
        favBtn.classList.toggle('is-primary', prev);
        favLbl.textContent = prev ? 'В любимом' : 'В любимое';
        new Notice(`Не удалось обновить любимое: ${err?.message || err}`);
      }
    });

    const openMdBtn = el(links, 'button', 'fgl-btn');
    iconSpan(openMdBtn, 'file-text');
    el(openMdBtn, 'span', '', 'Открыть .md');
    openMdBtn.addEventListener('click', async () => {
      this.closeOverlay();
      await this.app.workspace.getLeaf('tab').openFile(item.file);
    });

    const updateDataBtn = el(links, 'button', 'fgl-btn');
    iconSpan(updateDataBtn, 'refresh-cw');
    el(updateDataBtn, 'span', '', 'Обновить данные');
    updateDataBtn.addEventListener('click', () => this.handleRefreshItemMetadata(item, updateDataBtn));

    const coverBtn = el(links, 'button', 'fgl-btn');
    iconSpan(coverBtn, 'image');
    el(coverBtn, 'span', '', 'Обложка');
    coverBtn.addEventListener('click', () => this.openCoverModal(item));

    if (backUniverse) {
      const uniBtn = el(links, 'button', 'fgl-btn is-accent');
      iconSpan(uniBtn, 'layers');
      el(uniBtn, 'span', '', `Вселенная: ${backUniverse}`);
      uniBtn.addEventListener('click', () => this.openUniverseModal(backUniverse));
    }

    const allUrls = [...new Set([item.url, ...item.projectLinks].filter(Boolean))];
    for (const u of allUrls.slice(0, 3)) {
      const a = el(links, 'a', 'fgl-btn');
      a.href = u;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.style.textDecoration = 'none';
      iconSpan(a, 'external-link');
      el(a, 'span', '', getHostnameLabel(u));
    }

    const deleteBtn = el(links, 'button', 'fgl-btn is-danger');
    iconSpan(deleteBtn, 'trash-2');
    el(deleteBtn, 'span', '', 'Удалить');
    deleteBtn.addEventListener('click', async () => {
      if (!confirm(`Удалить «${item.title}» в корзину?`)) return;
      try {
        await this.app.fileManager.trashFile(item.file);
        this.closeOverlay();
        this.index.rebuildAll();
        this.renderMain(true);
        new Notice(`Удалено: ${item.title}`);
      } catch (err) {
        console.error('FgLibrary: delete failed', err);
        new Notice(`Не удалось удалить: ${err?.message || err}`);
      }
    });

    // Body (two-column layout: main reading column + sticky controls sidebar)
    const body = el(modal, 'div', 'fgl-detail-body');
    const layout = el(body, 'div', 'fgl-detail-layout');
    const mainCol = el(layout, 'div', 'fgl-detail-main');
    const sideCol = el(layout, 'aside', 'fgl-detail-side');
    const ctrl = el(sideCol, 'div', 'fgl-side-card');

    // Status
    const cStatus = el(ctrl, 'div', 'fgl-ctrl-group');
    el(cStatus, 'div', 'fgl-ctrl-label', 'Статус');
    const statusDdWrap = el(cStatus, 'div');
    let doneBtn = null;
    let progInput = null;
    let syncFinishedDateUI = () => {};
    let renderHistorySection = () => {};
    const renderStatusDropdown = () => {
      statusDdWrap.innerHTML = '';
      const statuses = this.index.getStatusesForCategory(item.category.typeValue, item.status);
      this.createDropdown(statusDdWrap, {
        value: item.status,
        items: statuses.map((s) => ({ value: s, label: s, dot: getStatusGroup(s) })),
        highlightActive: false,
        className: 'fgl-dd-side',
        onChange: async (val) => {
          if (val === item.status) return;
          await applyStatusUI(val, `Статус: ${val}`);
        },
      });
    };
    const syncDoneBtn = () => {
      if (doneBtn) doneBtn.style.display = item.statusGroup !== 'completed' ? '' : 'none';
    };
    let syncProgressUI = () => {};
    let progExpanded = false;
    const syncItemFromUpdated = (u, prevGroup = item.statusGroup, notifyAutoComplete = false) => {
      if (!u) return;
      item.progress = u.progress;
      item.status = u.status;
      item.statusGroup = u.statusGroup;
      item.finishedDate = u.finishedDate;
      item.complete = u.complete;
      item.history = u.history;
      if (prevGroup !== 'completed' && u.statusGroup === 'completed') progExpanded = false;
      if (progInput) progInput.value = u.progress.raw;
      syncProgressUI();
      renderStatusDropdown();
      syncDoneBtn();
      syncFinishedDateUI();
      renderHistorySection();
      if (notifyAutoComplete && prevGroup !== 'completed' && u.statusGroup === 'completed') {
        new Notice(`Завершено: ${u.status}`);
      }
    };
    const applyStatusUI = async (val, noticeText) => {
      const prevStatus = item.status;
      const prevGroup = item.statusGroup;
      item.status = val;
      item.statusGroup = getStatusGroup(val);
      if (item.statusGroup === 'completed') progExpanded = false;
      renderStatusDropdown();
      syncDoneBtn();
      syncProgressUI();
      try {
        const updated = await this.index.updateStatus(item, val);
        if (updated) {
          syncItemFromUpdated(updated, prevGroup, false);
        }
        new Notice(noticeText);
        this.renderMain(true);
      } catch (err) {
        item.status = prevStatus;
        item.statusGroup = prevGroup;
        renderStatusDropdown();
        syncDoneBtn();
        syncProgressUI();
        new Notice(`Не удалось обновить статус: ${err?.message || err}`);
      }
    };
    renderStatusDropdown();

    // Progress
    const showProgress = supportsProgress(item.category);
    let doneParent = cStatus;
    if (showProgress) {
      const cProg = el(ctrl, 'div', 'fgl-ctrl-group');
      doneParent = cProg;
      const progLblRow = el(cProg, 'div', 'fgl-ctrl-label-row');
      el(progLblRow, 'div', 'fgl-ctrl-label', 'Прогресс');
      const progSummaryBtn = el(progLblRow, 'button', 'fgl-prog-summary');
      progSummaryBtn.type = 'button';
      progSummaryBtn.title = 'Изменить прогресс';
      const progSummaryText = el(progSummaryBtn, 'span', '');
      iconSpan(progSummaryBtn, 'pencil', 'fgl-prog-summary-ico');
      const pr = el(cProg, 'div', 'fgl-prog-ctrl');
      const minusBtn = el(pr, 'button', 'fgl-btn', '−1');
      progInput = el(pr, 'input', 'fgl-prog-input');
      progInput.type = 'text';
      progInput.placeholder = '—';
      progInput.title = 'Например: 3/12 или 150/320';
      progInput.value = item.progress.raw;
      const plusBtn = el(pr, 'button', 'fgl-btn fgl-prog-plus', '+1');

      syncProgressUI = () => {
        const cur = item.progress.current ?? 0;
        const tot = item.progress.total;
        const isAtMax = tot !== null && tot > 0 && cur >= tot;
        const canCollapse = item.statusGroup === 'completed' && isAtMax && !progExpanded;
        progInput.value = item.progress.raw;
        progSummaryText.textContent = item.progress.raw || '—';
        progSummaryBtn.style.display = canCollapse ? '' : 'none';
        pr.style.display = canCollapse ? 'none' : '';
        minusBtn.disabled = cur <= 0;
        plusBtn.disabled = isAtMax;
      };
      progSummaryBtn.addEventListener('click', () => {
        progExpanded = true;
        syncProgressUI();
        progInput.focus();
        progInput.select();
      });

      minusBtn.addEventListener('click', async () => {
        const prevGroup = item.statusGroup;
        const u = await this.index.updateProgress(item, 'delta', -1);
        if (u) {
          syncItemFromUpdated(u, prevGroup, false);
          this.renderMain(true);
        }
      });
      plusBtn.addEventListener('click', async () => {
        const prevGroup = item.statusGroup;
        const u = await this.index.updateProgress(item, 'delta', 1);
        if (u) {
          syncItemFromUpdated(u, prevGroup, true);
          this.renderMain(true);
        }
      });
      progInput.addEventListener('change', async () => {
        const prevGroup = item.statusGroup;
        const u = await this.index.updateProgress(item, 'raw', progInput.value);
        if (u) {
          syncItemFromUpdated(u, prevGroup, true);
          this.renderMain(true);
        }
      });
      syncProgressUI();
    }

    doneBtn = el(doneParent, 'button', 'fgl-btn is-accent fgl-side-full-btn', 'Завершить');
    doneBtn.addEventListener('click', () => {
      const targetSt = DEFAULT_COMPLETED_STATUS[item.category.typeValue] || 'Просмотрено';
      applyStatusUI(targetSt, `Завершено: ${targetSt}`);
    });
    syncDoneBtn();

    // Finished date
    const cFin = el(ctrl, 'div', 'fgl-ctrl-group');
    const finLblRow = el(cFin, 'div', 'fgl-ctrl-label-row');
    el(finLblRow, 'div', 'fgl-ctrl-label', 'Завершено');
    const finTodayBtn = el(finLblRow, 'button', 'fgl-ctrl-link', 'Сегодня');
    finTodayBtn.type = 'button';
    const finClrBtn = el(finLblRow, 'button', 'fgl-ctrl-link', 'Сброс');
    finClrBtn.type = 'button';
    const finInp = el(cFin, 'input', 'fgl-filter-input fgl-side-input');
    finInp.type = 'date';
    syncFinishedDateUI = () => {
      const iso = item.finishedDate.iso || '';
      finInp.value = iso;
      finTodayBtn.style.display = iso ? 'none' : '';
      finClrBtn.style.display = iso ? '' : 'none';
    };
    const applyFinishedDate = async (nextIso) => {
      const prevDate = item.finishedDate;
      const prevHistory = item.history;
      try {
        const u = await this.index.updateFinishedDate(item, nextIso);
        if (u) {
          item.finishedDate = u.finishedDate;
          item.history = u.history;
        }
        syncFinishedDateUI();
        renderHistorySection();
        this.renderMain(true);
        new Notice(nextIso ? `Дата завершения: ${formatRuDate(nextIso)}` : 'Дата завершения очищена');
      } catch (err) {
        item.finishedDate = prevDate;
        item.history = prevHistory;
        syncFinishedDateUI();
        renderHistorySection();
        new Notice(`Не удалось обновить дату: ${err?.message || err}`);
      }
    };
    finInp.addEventListener('change', () => applyFinishedDate(finInp.value.trim()));
    finTodayBtn.addEventListener('click', () => applyFinishedDate(todayIso()));
    finClrBtn.addEventListener('click', () => applyFinishedDate(''));
    syncFinishedDateUI();

    // Rewatches / Rereads / Replays
    const cRewatch = el(ctrl, 'div', 'fgl-ctrl-group');
    const rwLblRow = el(cRewatch, 'div', 'fgl-ctrl-label-row');
    el(rwLblRow, 'div', 'fgl-ctrl-label', getRewatchLabel(item.category.typeValue));
    const rwStepper = el(rwLblRow, 'div', 'fgl-rw-stepper');
    const rwMinusBtn = el(rwStepper, 'button', 'fgl-rw-step-btn', '−');
    rwMinusBtn.type = 'button';
    rwMinusBtn.title = 'Уменьшить счётчик';
    const rwCountEl = el(rwStepper, 'span', 'fgl-rw-count');
    const rwPlusBtn = el(rwStepper, 'button', 'fgl-rw-step-btn', '+');
    rwPlusBtn.type = 'button';
    rwPlusBtn.title = 'Добавить повтор без даты';

    const syncRewatchUI = (val) => {
      const clean = parseRewatches(val);
      item.rewatches = clean;
      rwCountEl.textContent = String(clean);
      rwCountEl.classList.toggle('is-zero', clean === 0);
      rwMinusBtn.disabled = clean <= 0;
    };
    const applyRewatch = async (mode, value) => {
      const prev = parseRewatches(item.rewatches);
      const predicted = mode === 'delta' ? Math.max(0, prev + Number(value)) : parseRewatches(value);
      syncRewatchUI(predicted);
      if (predicted === prev) return;
      try {
        const u = await this.index.updateRewatches(item, mode, value);
        if (u) syncRewatchUI(u.rewatches);
        this.renderMain(true);
      } catch (err) {
        syncRewatchUI(prev);
        new Notice(`Не удалось обновить счётчик: ${err?.message || err}`);
      }
    };
    syncRewatchUI(item.rewatches);
    rwMinusBtn.addEventListener('click', () => applyRewatch('delta', -1));
    rwPlusBtn.addEventListener('click', () => applyRewatch('delta', 1));

    const rwDatesChips = el(cRewatch, 'div', 'fgl-coll-chips');
    const rwActRow = el(cRewatch, 'div', 'fgl-rw-actions');
    const rwTodayBtn = el(rwActRow, 'button', 'fgl-btn fgl-rw-today-btn', '+ Сегодня');
    rwTodayBtn.type = 'button';
    rwTodayBtn.title = 'Отметить повтор сегодняшней датой';
    const rwCalToggleBtn = el(rwActRow, 'button', 'fgl-btn fgl-rw-cal-btn');
    rwCalToggleBtn.type = 'button';
    rwCalToggleBtn.title = 'Добавить другую дату';
    iconSpan(rwCalToggleBtn, 'calendar');

    const rwDatePop = el(cRewatch, 'div', 'fgl-rw-date-pop');
    rwDatePop.style.display = 'none';
    const rwDateInp = el(rwDatePop, 'input', 'fgl-filter-input fgl-side-input fgl-rw-date-inp');
    rwDateInp.type = 'date';
    const rwDateConfirmBtn = el(rwDatePop, 'button', 'fgl-btn fgl-rw-date-ok', 'Добавить');
    rwDateConfirmBtn.type = 'button';

    const renderRewatchDatesUI = () => {
      rwDatesChips.innerHTML = '';
      const list = item.rewatchDates || [];
      rwDatesChips.style.display = list.length ? '' : 'none';
      list.forEach((d, idx) => {
        const chip = el(rwDatesChips, 'span', 'fgl-tag-mini fgl-rw-chip');
        el(chip, 'span', '', formatRuDate(d.iso));
        const rm = el(chip, 'button', 'fgl-rw-chip-rm', '×');
        rm.type = 'button';
        rm.title = 'Убрать дату';
        rm.addEventListener('click', () => {
          const next = list.filter((_, i) => i !== idx).map((x) => x.iso);
          applyRewatchDates(next);
        });
      });
    };
    const applyRewatchDates = async (nextIsos) => {
      const prevDates = item.rewatchDates || [];
      const prevCount = item.rewatches;
      try {
        const u = await this.index.updateRewatchDates(item, nextIsos);
        if (u) {
          item.rewatchDates = u.rewatchDates || [];
          syncRewatchUI(u.rewatches);
        }
        renderRewatchDatesUI();
        this.renderMain(true);
        return true;
      } catch (err) {
        item.rewatchDates = prevDates;
        syncRewatchUI(prevCount);
        renderRewatchDatesUI();
        new Notice(`Не удалось обновить даты повторов: ${err?.message || err}`);
        return false;
      }
    };
    const setRwDatePopOpen = (open) => {
      rwDatePop.style.display = open ? '' : 'none';
      rwCalToggleBtn.classList.toggle('is-active', open);
      if (open) rwDateInp.focus();
    };
    const submitCustomRewatchDate = async () => {
      const val = rwDateInp.value.trim() || todayIso();
      const iso = parseDateValue(val).iso;
      if (!iso) return;
      const next = [...(item.rewatchDates || []).map((x) => x.iso), iso];
      const ok = await applyRewatchDates(next);
      if (ok) {
        rwDateInp.value = '';
        setRwDatePopOpen(false);
      }
    };
    rwTodayBtn.addEventListener('click', async () => {
      const iso = todayIso();
      const next = [...(item.rewatchDates || []).map((x) => x.iso), iso];
      const ok = await applyRewatchDates(next);
      if (ok) new Notice(`Добавлен повтор: ${formatRuDate(iso)}`);
    });
    rwCalToggleBtn.addEventListener('click', () => {
      setRwDatePopOpen(rwDatePop.style.display === 'none');
    });
    rwDateConfirmBtn.addEventListener('click', submitCustomRewatchDate);
    rwDateInp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitCustomRewatchDate();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setRwDatePopOpen(false);
      }
    });
    renderRewatchDatesUI();

    // My Rating (segmented 1–10 bar)
    const cRate = el(ctrl, 'div', 'fgl-ctrl-group fgl-ctrl-divider');
    const rateLblRow = el(cRate, 'div', 'fgl-ctrl-label-row');
    el(rateLblRow, 'div', 'fgl-ctrl-label', 'Моя оценка');
    const clr = el(rateLblRow, 'button', 'fgl-ctrl-link', 'Сброс');
    clr.type = 'button';
    const rRow = el(cRate, 'div', 'fgl-rating-row');
    const rateBtns = [];
    const syncRatingUI = (val) => {
      item.myRating = val;
      clr.style.display = val !== null ? '' : 'none';
      const rounded = val !== null ? Math.round(val) : null;
      for (let i = 0; i < rateBtns.length; i++) {
        const n = i + 1;
        rateBtns[i].classList.toggle('is-active', rounded !== null && n === rounded);
        rateBtns[i].classList.toggle('is-filled', rounded !== null && n < rounded);
      }
    };
    const applyRating = async (next) => {
      const prev = item.myRating;
      syncRatingUI(next);
      try {
        const u = await this.index.updateRating(item, next);
        if (u) {
          item.history = u.history;
          renderHistorySection();
        }
        this.renderMain(true);
      } catch (err) {
        syncRatingUI(prev);
        new Notice(`Не удалось сохранить оценку: ${err?.message || err}`);
      }
    };
    clr.addEventListener('click', () => applyRating(null));
    for (let n = 1; n <= 10; n++) {
      const b = el(rRow, 'button', 'fgl-rate-btn', String(n));
      b.type = 'button';
      rateBtns.push(b);
      b.addEventListener('click', () => {
        const next = item.myRating !== null && Math.round(item.myRating) === n ? null : n;
        applyRating(next);
      });
    }
    syncRatingUI(item.myRating);

    // Collections
    const cColl = el(ctrl, 'div', 'fgl-ctrl-group');
    const renderCollectionsUI = () => {
      cColl.innerHTML = '';
      el(cColl, 'div', 'fgl-ctrl-label', 'Подборки');
      if (item.customCollections.length) {
        const chips = el(cColl, 'div', 'fgl-coll-chips');
        for (const c of item.customCollections) {
          const ch = el(chips, 'span', 'fgl-coll-chip', c);
          const x = el(ch, 'button', '', '×');
          x.title = 'Убрать из подборки';
          x.addEventListener('click', async () => {
            const u = await this.index.toggleCollection(item, c, false);
            if (u) {
              item.collections = u.collections;
              item.customCollections = u.customCollections;
              renderCollectionsUI();
              this.renderMain(true);
            }
          });
        }
      }
      const availColls = this.index.allCustomCollections.filter((c) => !item.customCollections.includes(c.name));
      this.createDropdown(cColl, {
        value: '',
        placeholder: '+ Добавить в подборку…',
        searchable: true,
        searchPlaceholder: 'Найти или создать…',
        allowCreate: true,
        items: availColls.map((c) => ({ value: c.name, label: c.name })),
        highlightActive: false,
        className: 'fgl-dd-side',
        onChange: async (val) => {
          if (!val) return;
          const u = await this.index.toggleCollection(item, val, true);
          if (u) {
            item.collections = u.collections;
            item.customCollections = u.customCollections;
            renderCollectionsUI();
            this.renderMain(true);
          }
        },
      });
    };
    renderCollectionsUI();

    // Universe assignment
    const cUni = el(ctrl, 'div', 'fgl-ctrl-group');
    const renderUniverseSideUI = () => {
      cUni.innerHTML = '';
      el(cUni, 'div', 'fgl-ctrl-label', 'Вселенная');
      const uniItems = [
        { value: '__none__', label: 'Без вселенной' },
        ...this.index.getAllUniverses().map((u) => ({ value: u, label: u })),
      ];
      this.createDropdown(cUni, {
        value: item.universe || '__none__',
        placeholder: 'Без вселенной',
        searchable: true,
        searchPlaceholder: 'Найти или создать…',
        allowCreate: true,
        items: uniItems,
        highlightActive: Boolean(item.universe),
        className: 'fgl-dd-side',
        onChange: async (val) => {
          const next = (!val || val === '__none__') ? '' : val;
          if (next === (item.universe || '')) return;
          const u = await this.index.setItemUniverse(item, next);
          if (u) {
            item.universe = u.universe;
            renderUniverseSideUI();
            this.renderMain(true);
            new Notice(next ? `Добавлено во вселенную «${next}»` : 'Убрано из вселенной');
          }
        },
      });
    };
    renderUniverseSideUI();

    // Read note body asynchronously
    const parts = await this.index.readNoteParts(item);
    if (this.openDetailItemPath !== item.path) return;

    // Description
    if (parts.description) {
      const sec = el(mainCol, 'div');
      el(sec, 'h3', 'fgl-panel-title', 'Описание');
      el(sec, 'div', 'fgl-desc-text', parts.description);
    }

    // Per-season episode tracker (for Series or any item with seasons)
    if (item.category?.typeValue === 'Series' || (Array.isArray(item.seasons) && item.seasons.length > 0)) {
      const sSec = el(mainCol, 'div', 'fgl-seasons-sec');
      const renderSeasonsUI = () => {
        sSec.innerHTML = '';
        const list = Array.isArray(item.seasons) ? item.seasons : [];
        const sum = sumSeasonsProgress(list);

        const sHead = el(sSec, 'div', 'fgl-section-head fgl-seasons-head');
        const left = el(sHead, 'div', 'fgl-section-title-wrap');
        el(left, 'h3', 'fgl-panel-title', 'Сезоны').style.margin = '0';
        if (list.length) {
          el(left, 'span', 'fgl-section-count', `${sum.completedSeasons} из ${sum.totalSeasons} сезонов · ${sum.watched}/${sum.total} эп.`);
        }

        const right = el(sHead, 'div', 'fgl-section-controls');
        if (!list.length) {
          const loadBtn = el(right, 'button', 'fgl-btn is-accent');
          loadBtn.type = 'button';
          iconSpan(loadBtn, 'download');
          el(loadBtn, 'span', '', 'Загрузить сезоны');
          loadBtn.addEventListener('click', () => this.handleRefreshItemMetadata(item, loadBtn));
        }
        const addSeasonBtn = el(right, 'button', 'fgl-btn', '+ Сезон');
        addSeasonBtn.type = 'button';
        addSeasonBtn.addEventListener('click', () => {
          const nextNum = list.length ? Math.max(...list.map((s) => s.season)) + 1 : 1;
          this.openPromptModal(`Добавить сезон ${nextNum}`, 'Количество серий', '10', async (rawTot) => {
            const tot = Math.max(1, parseInt(String(rawTot || '').trim(), 10) || 1);
            const nextList = [...list, { season: nextNum, watched: 0, total: tot }];
            const prevGroup = item.statusGroup;
            const u = await this.index.updateSeasons(item, nextList);
            if (u) {
              item.seasons = u.seasons;
              syncItemFromUpdated(u, prevGroup, true);
              renderSeasonsUI();
              this.renderMain(true);
            }
          });
        });

        if (!list.length) {
          const hint = el(sSec, 'div', 'fgl-seasons-empty', 'Список сезонов пока не загружен. Нажмите «Загрузить сезоны», чтобы подтянуть разбивку по сериям.');
          return;
        }

        const grid = el(sSec, 'div', 'fgl-seasons-grid');
        for (const s of list) {
          const isDone = s.total > 0 && s.watched >= s.total;
          const isWatching = s.watched > 0 && !isDone;
          const pct = s.total > 0 ? Math.min(100, Math.round((s.watched / s.total) * 100)) : 0;
          const card = el(grid, 'div', `fgl-season-card ${isDone ? 'is-done' : (isWatching ? 'is-watching' : '')}`);

          const top = el(card, 'div', 'fgl-season-top');
          const chkBtn = el(top, 'button', `fgl-btn fgl-season-check ${isDone ? 'is-done' : ''}`);
          chkBtn.type = 'button';
          chkBtn.title = isDone ? 'Снять отметку с сезона' : 'Отметить сезон полностью';
          if (isDone) setIcon(chkBtn, 'check');
          chkBtn.addEventListener('click', async () => {
            const nextWatched = isDone ? 0 : s.total;
            const nextList = list.map((x) => (x.season === s.season ? { ...x, watched: nextWatched } : x));
            const prevGroup = item.statusGroup;
            const u = await this.index.updateSeasons(item, nextList);
            if (u) {
              item.seasons = u.seasons;
              syncItemFromUpdated(u, prevGroup, true);
              renderSeasonsUI();
              this.renderMain(true);
            }
          });
          el(top, 'span', 'fgl-season-name', `Сезон ${s.season}`);

          const ctrlRow = el(card, 'div', 'fgl-season-ctrl');
          const minusB = el(ctrlRow, 'button', 'fgl-btn fgl-season-step', '−');
          minusB.type = 'button';
          minusB.disabled = s.watched <= 0;
          const inp = el(ctrlRow, 'input', 'fgl-season-inp');
          inp.type = 'number';
          inp.min = '0';
          if (s.total > 0) inp.max = String(s.total);
          inp.value = String(s.watched);
          const totLbl = el(ctrlRow, 'span', 'fgl-season-tot', s.total > 0 ? `/ ${s.total}` : '');
          const plusB = el(ctrlRow, 'button', 'fgl-btn fgl-season-step', '+');
          plusB.type = 'button';
          plusB.disabled = s.total > 0 && s.watched >= s.total;

          const applyVal = async (nextW) => {
            const clamped = Math.max(0, s.total > 0 ? Math.min(s.total, Number(nextW) || 0) : (Number(nextW) || 0));
            if (clamped === s.watched) { inp.value = String(s.watched); return; }
            const nextList = list.map((x) => (x.season === s.season ? { ...x, watched: clamped } : x));
            const prevGroup = item.statusGroup;
            const u = await this.index.updateSeasons(item, nextList);
            if (u) {
              item.seasons = u.seasons;
              syncItemFromUpdated(u, prevGroup, true);
              renderSeasonsUI();
              this.renderMain(true);
            }
          };
          minusB.addEventListener('click', () => applyVal(s.watched - 1));
          plusB.addEventListener('click', () => applyVal(s.watched + 1));
          inp.addEventListener('change', () => applyVal(parseInt(inp.value, 10) || 0));

          const bar = el(card, 'div', 'fgl-season-bar');
          const fill = el(bar, 'div', 'fgl-season-bar-fill');
          fill.style.width = `${pct}%`;
        }
      };
      renderSeasonsUI();
    }

    // Trailer
    if (item.trailer) {
      const tSec = el(mainCol, 'div');
      const tHead = el(tSec, 'div', 'fgl-section-head');
      el(tHead, 'h3', 'fgl-panel-title', 'Трейлер').style.margin = '0';
      const ytId = extractYoutubeId(item.trailer);
      const tBox = el(tSec, 'div', 'fgl-trailer-box');
      if (ytId) {
        const preview = el(tBox, 'div');
        preview.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:16px 20px;gap:12px;flex-wrap:wrap;';
        el(preview, 'span', '', 'YouTube-трейлер доступен для встроенного просмотра.');
        const pBtns = el(preview, 'div');
        pBtns.style.cssText = 'display:flex;gap:8px;';
        const playBtn = el(pBtns, 'button', 'fgl-btn is-primary', 'Смотреть здесь');
        playBtn.addEventListener('click', () => {
          tBox.innerHTML = '';
          const iframe = el(tBox, 'iframe', 'fgl-trailer-frame');
          iframe.src = `https://www.youtube-nocookie.com/embed/${ytId}?autoplay=1`;
          iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
          iframe.allowFullscreen = true;
        });
        const ext = el(pBtns, 'a', 'fgl-btn', 'Открыть на YouTube');
        ext.href = item.trailer;
        ext.target = '_blank';
        ext.rel = 'noopener noreferrer';
        ext.style.textDecoration = 'none';
      } else if (/\.(mp4|webm)(\?|$)/i.test(item.trailer)) {
        const video = el(tBox, 'video', 'fgl-trailer-frame');
        video.src = item.trailer;
        video.controls = true;
      } else {
        const bar = el(tBox, 'div');
        bar.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:14px 18px;gap:12px;';
        el(bar, 'span', 'fgl-section-count', 'Внешний видеопоток трейлера');
        const ext = el(bar, 'a', 'fgl-btn is-primary', 'Открыть трейлер');
        ext.href = item.trailer;
        ext.target = '_blank';
        ext.rel = 'noopener noreferrer';
        ext.style.textDecoration = 'none';
      }
    }

    // Gallery
    if (item.gallery.length) {
      const gSec = el(mainCol, 'div');
      el(gSec, 'h3', 'fgl-panel-title', 'Кадры и галерея');
      const gal = el(gSec, 'div', 'fgl-gallery');
      for (const u of item.gallery.slice(0, 10)) {
        const img = el(gal, 'img');
        img.src = u;
        img.loading = 'lazy';
        img.addEventListener('error', () => img.remove());
        img.addEventListener('click', () => this.openLightbox(u));
      }
    }

    // Personal notes & full text editor
    const nSec = el(mainCol, 'div');
    const nHead = el(nSec, 'div', 'fgl-section-head');
    const nTabs = el(nHead, 'div', 'fgl-subtabs');
    nTabs.style.marginBottom = '0';
    let editorMode = 'notes';
    const notesBtn = el(nTabs, 'button', 'fgl-nav-btn is-active', 'Личные заметки / отзыв');
    const fullBtn = el(nTabs, 'button', 'fgl-nav-btn', 'Текст заметки');
    const saveState = el(nHead, 'span', 'fgl-save-state', '');

    const textarea = el(nSec, 'textarea', 'fgl-editor-area');
    textarea.placeholder = 'Ваши мысли, отзыв, впечатления… (автосохранение прямо в .md-файл)';
    textarea.value = parts.personalNotes;

    notesBtn.addEventListener('click', async () => {
      editorMode = 'notes';
      notesBtn.classList.add('is-active');
      fullBtn.classList.remove('is-active');
      const fresh = await this.index.readNoteParts(item);
      textarea.value = fresh.personalNotes;
    });
    fullBtn.addEventListener('click', async () => {
      editorMode = 'full';
      fullBtn.classList.add('is-active');
      notesBtn.classList.remove('is-active');
      const fresh = await this.index.readNoteParts(item);
      textarea.value = fresh.body;
    });

    textarea.addEventListener('input', () => {
      saveState.textContent = 'Сохранение…';
      saveState.style.color = '#9aa4b8';
      clearTimeout(this.noteSaveTimer);
      this.noteSaveTimer = setTimeout(async () => {
        try {
          if (editorMode === 'notes') await this.index.savePersonalNotes(item, textarea.value);
          else await this.index.saveFullBody(item, textarea.value);
          saveState.textContent = 'Сохранено';
          saveState.style.color = '#38bdf8';
        } catch (err) {
          saveState.textContent = 'Ошибка сохранения';
          saveState.style.color = '#f472b6';
        }
      }, 600);
    });

    // History
    const hSec = el(mainCol, 'div');
    renderHistorySection = () => {
      const entries = [...item.history];
      if (item.finishedDate.iso && !entries.some((h) => h.iso === item.finishedDate.iso && h.kind === 'completed')) {
        entries.push({
          ts: item.finishedDate.ts,
          iso: item.finishedDate.iso,
          kind: 'completed',
          text: item.statusGroup === 'completed' && item.status ? `Завершено (${item.status})` : 'Завершено',
        });
      }
      entries.sort((a, b) => b.ts - a.ts);
      const shown = entries.slice(0, 12);
      hSec.innerHTML = '';
      if (!shown.length) {
        hSec.style.display = 'none';
        return;
      }
      hSec.style.display = '';
      el(hSec, 'h3', 'fgl-panel-title', 'История');
      const list = el(hSec, 'div', 'fgl-diary-list');
      for (const h of shown) {
        const row = el(list, 'div', 'fgl-diary-row');
        row.style.cursor = 'default';
        el(row, 'span', 'fgl-section-count', formatRuDate(h.iso));
        el(row, 'span', '', h.text);
      }
    };
    renderHistorySection();
  }

  // ==================== OVERLAY: ADD TITLE MODAL ====================

  openAddModal(defaultTypeValue = '') {
    this.closeOverlay();
    const cats = this.index.categories;
    if (!cats.length) {
      new Notice('В настройках FgLibrary не заданы категории.');
      return;
    }
    // Always start in unified "Все" search mode so user can just type any title
    let selectedCat = null; // null = Все
    let mode = 'search';
    let searchQuery = '';
    let searchSort = 'relevance'; // relevance | rating | year | title
    let allResults = [];
    let lastResults = [];
    let lastError = '';
    let lastSearchedAll = false;
    let lastSearchedQuery = '';
    let isBusy = false;

    const getManualCat = () => selectedCat || cats[0];

    const createEmptyDraft = (cat) => ({
      title: '',
      aliases: [],
      status: pickDefaultStatus(cat.typeValue),
      finishedDate: undefined,
      year: '',
      creators: [],
      cast: [],
      country: [],
      platforms: [],
      genres: [],
      runtime: null,
      totalProgress: null,
      seasons: [],
      ratings: {},
      url: '',
      projectLinks: [],
      coverUrl: '',
      coverCandidates: [],
      gallery: [],
      trailer: '',
      source: cat.contentType === 'manual' ? 'manual' : '',
      sourceId: '',
      description: '',
    });
    let draft = createEmptyDraft(getManualCat());

    const resolveCategoryForResult = (r) => {
      if (r?.catTypeValue) {
        const byTv = cats.find((c) => c.typeValue === r.catTypeValue && (!r.catFolder || c.folder === r.catFolder))
          || cats.find((c) => c.typeValue === r.catTypeValue);
        if (byTv) return byTv;
      }
      if (r?.provider === 'shikimori-anime' || r?.provider === 'anilist-anime') return cats.find((c) => c.contentType === 'anime') || cats[0];
      if (r?.provider === 'shikimori-manga' || r?.provider === 'anilist-manga') return cats.find((c) => c.contentType === 'comic') || cats[0];
      if (r?.provider === 'shikimori-ranobe') return cats.find((c) => c.contentType === 'book') || cats.find((c) => c.contentType === 'comic') || cats[0];
      if (r?.provider === 'steam') return cats.find((c) => c.contentType === 'game') || cats[0];
      if (r?.provider === 'openlibrary' || r?.provider === 'librivox') return cats.find((c) => c.contentType === 'book') || cats[0];
      if (r?.provider === 'imdb-series') return cats.find((c) => c.contentType === 'series') || cats[0];
      if (r?.provider === 'imdb-movie') return cats.find((c) => c.contentType === 'movie') || cats[0];
      return selectedCat || cats[0];
    };

    const isFranchiseCapable = (r) => Boolean(
      r && ['shikimori-anime', 'shikimori-manga', 'shikimori-ranobe', 'anilist-anime', 'anilist-manga'].includes(r.provider)
    );

    const overlay = el(this.rootEl, 'div', 'fgl-overlay');
    this.overlayEl = overlay;
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) {
        this.closeOverlay();
        this.renderMain(true);
      }
    });

    const modal = el(overlay, 'div', 'fgl-add-modal');
    const head = el(modal, 'div', 'fgl-add-head');
    const titleWrap = el(head, 'div');
    el(titleWrap, 'h2', 'fgl-add-title', 'Добавить тайтл');
    el(titleWrap, 'div', 'fgl-add-sub', 'Единый поиск по всем базам, добавление вселенной в 1 клик или ручная форма');
    const closeBtn = el(head, 'button', 'fgl-detail-close');
    closeBtn.style.position = 'static';
    setIcon(closeBtn, 'x');
    closeBtn.addEventListener('click', () => this.closeOverlay());

    const body = el(modal, 'div', 'fgl-add-body');

    const importUniverseFromRef = async (ref, statusLine) => {
      isBusy = true;
      try {
        if (statusLine) {
          statusLine.style.color = '';
          statusLine.textContent = `Ищу связанные части вселенной «${ref.title}»…`;
        }
        const { universeName, entries } = await MetadataProviders.fetchUniverse(ref);
        if (!entries || entries.length <= 1) {
          new Notice('Другие части вселенной не найдены — открываю карточку тайтла.');
          const targetCat = resolveCategoryForResult(ref);
          selectedCat = targetCat;
          const details = await MetadataProviders.fetchDetails(ref);
          draft = {
            ...createEmptyDraft(targetCat),
            ...(details || { title: ref.title, year: ref.year, coverUrl: ref.coverUrl }),
            status: pickDefaultStatus(targetCat.typeValue),
          };
          if (!draft.coverUrl && draft.coverCandidates?.length) draft.coverUrl = draft.coverCandidates[0];
          else if (!draft.coverUrl && ref.coverUrl) draft.coverUrl = ref.coverUrl;
          mode = 'manual';
          renderBody();
          return;
        }

        const coverUrl = entries.find((e) => e.coverUrl && e.entryType === 'anime')?.coverUrl
          || entries.find((e) => e.coverUrl)?.coverUrl
          || ref.coverUrl
          || '';
        await this.index.saveUniverseRecord({ name: universeName, coverUrl, entries });

        // Link any already-existing vault notes (without creating new ones!)
        let linkedCount = 0;
        for (const entry of entries) {
          if (!entry.sourceId) continue;
          const existing = this.index.findBySourceId(entry.sourceId);
          if (existing) {
            await this.index.setItemUniverse(existing, universeName, entry.role || entry.relation || '', entry.order);
            linkedCount += 1;
          }
        }

        const extraInfo = linkedCount > 0 ? ` · уже в библиотеке: ${linkedCount}` : '';
        new Notice(`Вселенная «${universeName}» добавлена (${entries.length} частей${extraInfo}) — выберите статусы нужных тайтлов`);
        this.closeOverlay();
        this.renderMain(true);
        this.openUniverseModal(universeName);
      } catch (err) {
        console.warn('fg-library: importUniverseFromRef failed', err);
        new Notice(`Ошибка добавления вселенной: ${err?.message || err}`);
        if (statusLine) {
          statusLine.style.color = '#f9a8d4';
          statusLine.textContent = `Ошибка: ${err?.message || err}`;
        }
      } finally {
        isBusy = false;
      }
    };

    const getVisibleSortedResults = () => {
      const source = lastSearchedAll
        ? (selectedCat
          ? allResults.filter((r) => r.catTypeValue === selectedCat.typeValue && (!r.catFolder || r.catFolder === selectedCat.folder))
          : allResults)
        : lastResults;
      const list = [...source];
      if (searchSort === 'rating') {
        list.sort((a, b) => (Number(b.rating) || -1) - (Number(a.rating) || -1));
      } else if (searchSort === 'year') {
        list.sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0));
      } else if (searchSort === 'title') {
        list.sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'ru'));
      } else {
        list.sort((a, b) => scoreSearchMatch(lastSearchedQuery || searchQuery, b) - scoreSearchMatch(lastSearchedQuery || searchQuery, a));
      }
      return list;
    };

    const renderBody = () => {
      body.innerHTML = '';

      // Category pills (Все + all categories)
      const catBar = el(body, 'div', 'fgl-cat-bar');
      catBar.style.marginBottom = '12px';

      const allPill = el(catBar, 'button', `fgl-pill ${!selectedCat ? 'is-active' : ''}`, 'Все');
      allPill.addEventListener('click', () => {
        selectedCat = null;
        mode = 'search';
        lastError = '';
        renderBody();
      });

      for (const c of cats) {
        const isActive = selectedCat && c.typeValue === selectedCat.typeValue && c.folder === selectedCat.folder;
        const pill = el(catBar, 'button', `fgl-pill ${isActive ? 'is-active' : ''}`, c.name);
        pill.addEventListener('click', async () => {
          selectedCat = c;
          draft.status = pickDefaultStatus(c.typeValue);
          draft.finishedDate = undefined;
          if (c.contentType === 'manual') {
            mode = 'manual';
            renderBody();
            return;
          }
          mode = 'search';
          lastError = '';
          const q = searchQuery.trim();
          if (lastSearchedAll && lastSearchedQuery.toLowerCase() === q.toLowerCase()) {
            const hasInCat = allResults.some((r) => r.catTypeValue === c.typeValue);
            renderBody();
            if (!hasInCat && q) {
              const { results, error } = await MetadataProviders.search(c.contentType, q);
              lastResults = (results || []).map((r) => ({ ...r, catTypeValue: c.typeValue, catName: c.name, catFolder: c.folder, contentType: c.contentType, mediaBadge: c.name }));
              lastError = error || '';
              lastSearchedAll = false;
              renderBody();
            }
          } else {
            renderBody();
          }
        });
      }

      // Mode switch
      const modeRow = el(body, 'div', 'fgl-subtabs');
      modeRow.style.marginBottom = '14px';
      const searchTab = el(modeRow, 'button', `fgl-nav-btn ${mode === 'search' ? 'is-active' : ''}`, 'Поиск / ссылка');
      const manualTab = el(modeRow, 'button', `fgl-nav-btn ${mode === 'manual' ? 'is-active' : ''}`, 'Ручная форма');
      searchTab.addEventListener('click', () => { mode = 'search'; renderBody(); });
      manualTab.addEventListener('click', () => {
        if (!selectedCat) selectedCat = cats[0];
        mode = 'manual';
        renderBody();
      });

      if (mode === 'search') {
        const sRow = el(body, 'div', 'fgl-add-search-row');
        const qInp = el(sRow, 'input', 'fgl-filter-input');
        qInp.style.flex = '1';
        qInp.value = searchQuery;
        qInp.placeholder = !selectedCat
          ? 'Введите название — поиск сразу по аниме, манге, ранобэ, фильмам, сериалам, играм и книгам…'
          : (selectedCat.contentType === 'manual'
            ? 'Вставьте ссылку (YouTube, статья, сайт)…'
            : `Поиск в «${selectedCat.name}» или прямая ссылка…`);
        qInp.addEventListener('input', () => { searchQuery = qInp.value; });

        const findBtn = el(sRow, 'button', 'fgl-btn is-primary', isBusy ? 'Поиск…' : 'Найти');
        findBtn.disabled = isBusy;

        const toolbar = el(body, 'div', 'fgl-add-toolbar');
        const statusLine = el(toolbar, 'div', 'fgl-add-status');
        const sortWrap = el(toolbar, 'div', 'fgl-add-sort-wrap');
        const resultsEl = el(body, 'div', 'fgl-add-results');

        const doSearch = async () => {
          const raw = qInp.value.trim();
          searchQuery = qInp.value;
          if (!raw) return;
          const urlTarget = detectUrlTarget(raw);
          if (urlTarget) {
            isBusy = true;
            findBtn.disabled = true;
            findBtn.textContent = 'Загрузка…';
            statusLine.textContent = 'Извлекаю данные по ссылке…';
            try {
              const details = await MetadataProviders.fetchDetails({
                provider: urlTarget.kind,
                id: urlTarget.id,
                url: urlTarget.url,
              });
              if (details) {
                const targetCat = getManualCat();
                selectedCat = targetCat;
                draft = { ...createEmptyDraft(targetCat), ...details, status: pickDefaultStatus(targetCat.typeValue) };
                if (!draft.url) draft.url = urlTarget.url;
                mode = 'manual';
                renderBody();
                return;
              }
              statusLine.textContent = 'Не удалось автоматически загрузить данные по ссылке — заполните вручную.';
            } finally {
              isBusy = false;
              findBtn.disabled = false;
              findBtn.textContent = 'Найти';
            }
            return;
          }

          if (selectedCat && selectedCat.contentType === 'manual') {
            draft = { ...createEmptyDraft(selectedCat), title: raw };
            mode = 'manual';
            renderBody();
            return;
          }

          isBusy = true;
          findBtn.disabled = true;
          findBtn.textContent = 'Поиск…';
          statusLine.textContent = selectedCat ? '' : 'Ищу во всех категориях…';
          resultsEl.innerHTML = '';
          try {
            if (!selectedCat) {
              const { results, errors } = await MetadataProviders.searchAll(cats, raw);
              allResults = results || [];
              lastResults = [];
              lastSearchedAll = true;
              lastSearchedQuery = raw;
              lastError = allResults.length ? '' : (errors?.[0] || '');
            } else {
              const { results, error } = await MetadataProviders.search(selectedCat.contentType, raw);
              const badge = selectedCat.name;
              lastResults = (results || []).map((r) => ({
                ...r,
                catTypeValue: selectedCat.typeValue,
                catName: selectedCat.name,
                catFolder: selectedCat.folder,
                contentType: selectedCat.contentType,
                mediaBadge: badge,
              }));
              lastSearchedAll = false;
              lastSearchedQuery = raw;
              lastError = error || '';
            }
          } finally {
            isBusy = false;
            findBtn.disabled = false;
            findBtn.textContent = 'Найти';
          }
          renderResults();
        };

        const renderResults = () => {
          resultsEl.innerHTML = '';
          sortWrap.innerHTML = '';
          const visible = getVisibleSortedResults();
          if (lastError) {
            statusLine.textContent = lastError;
            statusLine.style.color = '#f9a8d4';
          } else {
            statusLine.style.color = '';
            statusLine.textContent = visible.length
              ? `Найдено: ${visible.length}${selectedCat ? ` · ${selectedCat.name}` : ' · все категории'}`
              : '';
          }

          if (visible.length > 1) {
            this.createDropdown(sortWrap, {
              value: searchSort,
              highlightActive: false,
              items: [
                { value: 'relevance', label: 'По релевантности' },
                { value: 'rating', label: 'По рейтингу' },
                { value: 'year', label: 'По году' },
                { value: 'title', label: 'По названию' },
              ],
              onChange: (val) => {
                searchSort = val;
                renderResults();
              },
            });
          }

          for (const r of visible) {
            const row = el(resultsEl, 'div', 'fgl-add-row');
            const thumb = el(row, 'div', 'fgl-add-thumb');
            if (r.coverUrl) {
              const img = el(thumb, 'img');
              img.src = r.coverUrl;
              img.alt = '';
              img.addEventListener('error', () => img.remove());
            }
            const info = el(row, 'div', 'fgl-add-row-info');
            const titleLine = el(info, 'div', 'fgl-add-row-title-line');
            el(titleLine, 'div', 'fgl-add-row-title', r.title);
            if (r.mediaBadge) {
              el(titleLine, 'span', 'fgl-add-cat-badge', r.mediaBadge);
            }
            const metaParts = [r.subtitle, r.year, r.rating ? `★ ${r.rating}` : '', r.extra].filter(Boolean);
            if (metaParts.length) el(info, 'div', 'fgl-add-row-meta', metaParts.join(' · '));

            const actions = el(row, 'div', 'fgl-add-row-actions');
            if (isFranchiseCapable(r)) {
              const uniBtn = el(actions, 'button', 'fgl-btn is-accent', 'Вселенная');
              uniBtn.type = 'button';
              uniBtn.title = 'Добавить все сезоны, фильмы, OVA, мангу и ранобэ этой вселенной в 1 клик';
              uniBtn.addEventListener('click', async () => {
                if (isBusy) return;
                uniBtn.disabled = true;
                uniBtn.textContent = '…';
                await importUniverseFromRef(r, statusLine);
                uniBtn.disabled = false;
                uniBtn.textContent = 'Вселенная';
              });
            }

            const pickBtn = el(actions, 'button', 'fgl-btn is-primary', 'Выбрать');
            pickBtn.addEventListener('click', async () => {
              const targetCat = resolveCategoryForResult(r);
              selectedCat = targetCat;
              pickBtn.disabled = true;
              pickBtn.textContent = 'Загрузка…';
              try {
                const details = await MetadataProviders.fetchDetails(r);
                draft = {
                  ...createEmptyDraft(targetCat),
                  ...(details || { title: r.title, year: r.year, coverUrl: r.coverUrl }),
                  status: pickDefaultStatus(targetCat.typeValue),
                };
                if (!draft.coverUrl && draft.coverCandidates?.length) draft.coverUrl = draft.coverCandidates[0];
                else if (!draft.coverUrl && r.coverUrl) draft.coverUrl = r.coverUrl;
                mode = 'manual';
                renderBody();
              } catch (err) {
                console.warn('fg-library: fetchDetails failed', err);
                new Notice('Не удалось загрузить детали — открыта ручная форма.');
                draft = { ...createEmptyDraft(targetCat), title: r.title, year: r.year || '', coverUrl: r.coverUrl || '' };
                mode = 'manual';
                renderBody();
              }
            });
          }
          if (!visible.length && !lastError && (searchQuery.trim() || lastSearchedQuery)) {
            const empty = el(resultsEl, 'div', 'fgl-empty', 'Ничего не найдено. Попробуйте другой запрос или заполните карточку вручную.');
            empty.style.padding = '20px';
          }
        };

        findBtn.addEventListener('click', doSearch);
        qInp.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') doSearch();
        });
        renderResults();
        setTimeout(() => qInp.focus(), 20);
      } else {
        // Manual / Preview form
        const formCat = getManualCat();
        selectedCat = formCat;
        const form = el(body, 'div', 'fgl-add-form');

        const urlAssist = formCat.contentType === 'manual' ? el(form, 'div', 'fgl-add-search-row') : null;
        if (urlAssist) {
          const uInp = el(urlAssist, 'input', 'fgl-filter-input');
          uInp.style.flex = '1';
          uInp.placeholder = 'Вставьте URL для автозаполнения (YouTube, статья)…';
          uInp.value = draft.url || '';
          const uBtn = el(urlAssist, 'button', 'fgl-btn', 'Подтянуть');
          uBtn.addEventListener('click', async () => {
            const t = detectUrlTarget(uInp.value.trim());
            if (!t) {
              new Notice('Введите корректный URL (http:// или https://)');
              return;
            }
            uBtn.disabled = true;
            uBtn.textContent = '…';
            try {
              const det = await MetadataProviders.fetchDetails({ provider: t.kind, id: t.id, url: t.url });
              if (det) {
                draft = { ...draft, ...det, status: draft.status };
                if (!draft.coverUrl && draft.coverCandidates?.length) draft.coverUrl = draft.coverCandidates[0];
                renderBody();
              }
            } finally {
              uBtn.disabled = false;
              uBtn.textContent = 'Подтянуть';
            }
          });
        }

        const grid = el(form, 'div', 'fgl-add-form-grid');
        const previewCol = el(grid, 'div', 'fgl-add-preview-col');
        const prevBox = el(previewCol, 'div', 'fgl-add-cover-preview');
        const syncPreview = (url) => {
          prevBox.innerHTML = '';
          const clean = String(url || '').trim();
          if (clean) {
            const img = el(prevBox, 'img');
            img.src = clean;
            img.alt = '';
            img.addEventListener('error', () => {
              img.remove();
              el(prevBox, 'div', 'fgl-add-cover-empty', 'Нет превью');
            });
          } else {
            el(prevBox, 'div', 'fgl-add-cover-empty', 'Без обложки');
          }
        };
        syncPreview(draft.coverUrl || draft.coverCandidates?.[0] || '');

        const fieldsCol = el(grid, 'div', 'fgl-add-fields-col');
        const makeField = (label, value, placeholder, onInput) => {
          const wrap = el(fieldsCol, 'label', 'fgl-field');
          el(wrap, 'span', 'fgl-ctrl-label', label);
          const inp = el(wrap, 'input', 'fgl-filter-input');
          inp.style.width = '100%';
          inp.placeholder = placeholder || '';
          inp.value = value ?? '';
          inp.addEventListener('input', () => onInput(inp.value));
          return inp;
        };

        makeField('Название *', draft.title, 'Название тайтла', (v) => { draft.title = v; });
        const twoRow1 = el(fieldsCol, 'div', 'fgl-field-row');
        const aliasWrap = el(twoRow1, 'label', 'fgl-field');
        el(aliasWrap, 'span', 'fgl-ctrl-label', 'Оригинал / алиас');
        const aliasInp = el(aliasWrap, 'input', 'fgl-filter-input');
        aliasInp.style.width = '100%';
        aliasInp.value = toArray(draft.aliases).join(', ');
        aliasInp.addEventListener('input', () => {
          draft.aliases = aliasInp.value.split(',').map((s) => s.trim()).filter(Boolean);
        });

        const yearWrap = el(twoRow1, 'label', 'fgl-field');
        yearWrap.style.maxWidth = '110px';
        el(yearWrap, 'span', 'fgl-ctrl-label', 'Год');
        const yearInp = el(yearWrap, 'input', 'fgl-filter-input');
        yearInp.style.width = '100%';
        yearInp.type = 'number';
        yearInp.value = draft.year || '';
        yearInp.addEventListener('input', () => { draft.year = yearInp.value.trim(); });

        const twoRow2 = el(fieldsCol, 'div', 'fgl-field-row');
        const statusWrap = el(twoRow2, 'div', 'fgl-field');
        el(statusWrap, 'span', 'fgl-ctrl-label', 'Статус');
        const statuses = this.index.getStatusesForCategory(selectedCat.typeValue, draft.status);
        let syncFinishedRow = () => {};
        this.createDropdown(statusWrap, {
          value: draft.status,
          items: statuses.map((s) => ({ value: s, label: s, dot: getStatusGroup(s) })),
          highlightActive: false,
          className: 'fgl-dd-side',
          onChange: (v) => {
            draft.status = v;
            syncFinishedRow();
          },
        });

        const creatorWrap = el(twoRow2, 'label', 'fgl-field');
        el(creatorWrap, 'span', 'fgl-ctrl-label', 'Автор / студия');
        const creatorInp = el(creatorWrap, 'input', 'fgl-filter-input');
        creatorInp.style.width = '100%';
        creatorInp.value = toArray(draft.creators).join(', ');
        creatorInp.addEventListener('input', () => {
          draft.creators = creatorInp.value.split(',').map((s) => s.trim()).filter(Boolean);
        });

        const finRow = el(fieldsCol, 'div', 'fgl-field-row');
        const finField = el(finRow, 'div', 'fgl-field');
        const finLblRow = el(finField, 'div', 'fgl-ctrl-label-row');
        el(finLblRow, 'span', 'fgl-ctrl-label', 'Дата завершения');
        const finBtns = el(finLblRow, 'div');
        finBtns.style.cssText = 'display:flex;gap:6px;';
        const finTodayBtn = el(finBtns, 'button', 'fgl-btn fgl-ctrl-reset', 'Сегодня');
        finTodayBtn.type = 'button';
        const finClearBtn = el(finBtns, 'button', 'fgl-btn fgl-ctrl-reset', 'Без даты');
        finClearBtn.type = 'button';
        const finInp = el(finField, 'input', 'fgl-filter-input');
        finInp.style.width = '100%';
        finInp.type = 'date';
        syncFinishedRow = () => {
          const isCompleted = getStatusGroup(draft.status) === 'completed';
          finRow.style.display = isCompleted ? '' : 'none';
          if (isCompleted) {
            if (draft.finishedDate === undefined) draft.finishedDate = todayIso();
            finInp.value = draft.finishedDate || '';
            finTodayBtn.style.display = draft.finishedDate ? 'none' : '';
            finClearBtn.style.display = draft.finishedDate ? '' : 'none';
          }
        };
        finInp.addEventListener('change', () => {
          draft.finishedDate = finInp.value.trim();
          syncFinishedRow();
        });
        finTodayBtn.addEventListener('click', () => {
          draft.finishedDate = todayIso();
          syncFinishedRow();
        });
        finClearBtn.addEventListener('click', () => {
          draft.finishedDate = '';
          syncFinishedRow();
        });
        syncFinishedRow();

        makeField('Жанры (через запятую)', toArray(draft.genres).join(', '), 'Драма, Фантастика…', (v) => {
          draft.genres = v.split(',').map((s) => s.trim()).filter(Boolean);
        });
        makeField('Ссылка (URL)', draft.url, 'https://…', (v) => { draft.url = v.trim(); });
        makeField('URL обложки', draft.coverUrl || draft.coverCandidates?.[0] || '', 'https://…', (v) => {
          draft.coverUrl = v.trim();
          syncPreview(draft.coverUrl);
        });

        const descWrap = el(form, 'label', 'fgl-field');
        el(descWrap, 'span', 'fgl-ctrl-label', 'Описание');
        const descArea = el(descWrap, 'textarea', 'fgl-editor-area');
        descArea.style.minHeight = '100px';
        descArea.value = draft.description || '';
        descArea.addEventListener('input', () => { draft.description = descArea.value; });

        const foot = el(form, 'div', 'fgl-add-footer');
        const backBtn = el(foot, 'button', 'fgl-btn', 'К поиску');
        backBtn.addEventListener('click', () => { mode = 'search'; renderBody(); });
        const saveBtn = el(foot, 'button', 'fgl-btn is-primary', 'Создать карточку');
        saveBtn.addEventListener('click', async () => {
          if (!draft.title || !draft.title.trim()) {
            new Notice('Введите название тайтла.');
            return;
          }
          saveBtn.disabled = true;
          saveBtn.textContent = 'Создание…';
          try {
            const created = await this.index.createTitleNote(selectedCat, draft);
            new Notice(`Добавлено: ${created.title}`);
            this.closeOverlay();
            this.renderMain(true);
            await this.openDetail(created);
          } catch (err) {
            console.warn('fg-library: createTitleNote failed', err);
            new Notice(`Ошибка создания: ${err.message || err}`);
            saveBtn.disabled = false;
            saveBtn.textContent = 'Создать карточку';
          }
        });
      }
    };

    renderBody();
  }

  // ==================== OVERLAY: ENRICH / REFRESH METADATA ====================

  async handleRefreshItemMetadata(item, btn) {
    const file = this.app.vault.getAbstractFileByPath(item.path);
    const fm = file ? (this.app.metadataCache.getFileCache(file)?.frontmatter || {}) : {};
    const target = MetadataProviders.resolveTargetForItem(item, fm);
    const origText = btn?.querySelector('span:last-child')?.textContent || 'Обновить данные';
    const setBtnBusy = (busy) => {
      if (!btn) return;
      btn.disabled = busy;
      const lbl = btn.querySelector('span:last-child');
      if (lbl) lbl.textContent = busy ? 'Обновление…' : origText;
    };

    setBtnBusy(true);
    try {
      if (target) {
        const fetched = await MetadataProviders.fetchDetails(target);
        if (fetched) {
          const { item: updated, changedFields } = await this.index.mergeMetadataIntoItem(item, fetched);
          new Notice(changedFields.length ? `Обновлено: ${changedFields.join(', ')}` : 'Все доступные данные уже заполнены.');
          this.renderMain(true);
          await this.openDetail(updated);
          return;
        }
      }

      // No direct ID or direct fetch failed -> search by title and let user choose
      const ct = item.category?.contentType || 'manual';
      if (ct === 'manual') {
        new Notice('Для этой категории укажите URL в заметке или замените обложку вручную.');
        return;
      }
      const query = item.aliases?.[0] && !hasCyrillic(item.aliases[0]) && (ct === 'movie' || ct === 'series')
        ? item.aliases[0]
        : item.title;
      const { results, error } = await MetadataProviders.search(ct, query);
      if (error && !results.length) {
        new Notice(error);
        return;
      }
      if (!results.length) {
        new Notice(`Ничего не найдено по запросу «${query}».`);
        return;
      }
      this.openEnrichMatchModal(item, results);
    } catch (err) {
      console.warn('fg-library: refresh metadata failed', err);
      new Notice(`Ошибка обновления: ${err.message || err}`);
    } finally {
      setBtnBusy(false);
    }
  }

  openEnrichMatchModal(item, results) {
    const ov = el(this.rootEl, 'div', 'fgl-overlay');
    ov.style.zIndex = '78';
    ov.addEventListener('click', (e) => {
      if (e.target === ov) ov.remove();
    });
    const box = el(ov, 'div', 'fgl-add-modal');
    box.style.maxWidth = '640px';
    const head = el(box, 'div', 'fgl-add-head');
    const tw = el(head, 'div');
    el(tw, 'h2', 'fgl-add-title', 'Выберите совпадение');
    el(tw, 'div', 'fgl-add-sub', `Для «${item.title}» — пользовательские поля и заметки не затираются`);
    const closeBtn = el(head, 'button', 'fgl-detail-close');
    closeBtn.style.position = 'static';
    setIcon(closeBtn, 'x');
    closeBtn.addEventListener('click', () => ov.remove());

    const list = el(box, 'div', 'fgl-add-results');
    list.style.padding = '16px 20px 20px';
    for (const r of results) {
      const row = el(list, 'div', 'fgl-add-row');
      const thumb = el(row, 'div', 'fgl-add-thumb');
      if (r.coverUrl) {
        const img = el(thumb, 'img');
        img.src = r.coverUrl;
        img.alt = '';
        img.addEventListener('error', () => img.remove());
      }
      const info = el(row, 'div', 'fgl-add-row-info');
      el(info, 'div', 'fgl-add-row-title', r.title);
      const metaParts = [r.subtitle, r.year, r.rating ? `★ ${r.rating}` : '', r.extra].filter(Boolean);
      if (metaParts.length) el(info, 'div', 'fgl-add-row-meta', metaParts.join(' · '));

      const applyBtn = el(row, 'button', 'fgl-btn is-primary', 'Применить');
      applyBtn.addEventListener('click', async () => {
        applyBtn.disabled = true;
        applyBtn.textContent = 'Обновление…';
        try {
          const fetched = await MetadataProviders.fetchDetails(r);
          if (!fetched) throw new Error('Не удалось получить детали');
          const { item: updated, changedFields } = await this.index.mergeMetadataIntoItem(item, fetched);
          ov.remove();
          new Notice(changedFields.length ? `Обновлено: ${changedFields.join(', ')}` : 'Все доступные данные уже заполнены.');
          this.renderMain(true);
          await this.openDetail(updated);
        } catch (err) {
          console.warn('fg-library: enrich apply failed', err);
          new Notice(`Ошибка: ${err.message || err}`);
          applyBtn.disabled = false;
          applyBtn.textContent = 'Применить';
        }
      });
    }
  }

  // ==================== OVERLAY: COVER PICKER MODAL ====================

  openCoverModal(item) {
    const ov = el(this.rootEl, 'div', 'fgl-overlay');
    ov.style.zIndex = '79';

    const close = () => {
      window.removeEventListener('paste', onPaste, true);
      ov.remove();
    };
    ov.addEventListener('click', (e) => {
      if (e.target === ov) close();
    });

    const box = el(ov, 'div', 'fgl-cover-modal');
    const head = el(box, 'div', 'fgl-add-head');
    const tw = el(head, 'div');
    el(tw, 'h2', 'fgl-add-title', 'Заменить обложку');
    el(tw, 'div', 'fgl-add-sub', item.title);
    const closeBtn = el(head, 'button', 'fgl-detail-close');
    closeBtn.style.position = 'static';
    setIcon(closeBtn, 'x');
    closeBtn.addEventListener('click', close);

    const body = el(box, 'div', 'fgl-add-body');

    // 1. URL
    el(body, 'div', 'fgl-ctrl-label', '1. По ссылке (URL)');
    const urlRow = el(body, 'div', 'fgl-add-search-row');
    urlRow.style.marginBottom = '16px';
    const urlInp = el(urlRow, 'input', 'fgl-filter-input');
    urlInp.style.flex = '1';
    urlInp.placeholder = 'https://…/poster.jpg';
    const applyUrlBtn = el(urlRow, 'button', 'fgl-btn is-primary', 'Применить');
    const applyUrl = async (raw) => {
      applyUrlBtn.disabled = true;
      applyUrlBtn.textContent = 'Загрузка…';
      try {
        const updated = await this.index.setItemCover(item, { mode: 'url', url: raw });
        new Notice('Обложка обновлена');
        close();
        this.renderMain(true);
        await this.openDetail(updated);
      } catch (err) {
        new Notice(err.message || 'Не удалось обновить обложку');
        applyUrlBtn.disabled = false;
        applyUrlBtn.textContent = 'Применить';
      }
    };
    applyUrlBtn.addEventListener('click', () => applyUrl(urlInp.value));
    urlInp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') applyUrl(urlInp.value);
    });

    // 2. Paste Ctrl+V
    el(body, 'div', 'fgl-ctrl-label', '2. Вставка из буфера обмена (Ctrl+V)');
    const pasteZone = el(body, 'div', 'fgl-paste-zone');
    pasteZone.tabIndex = 0;
    pasteZone.textContent = 'Нажмите Ctrl+V прямо здесь, чтобы вставить скопированную картинку или URL обложки';

    const onPaste = async (e) => {
      if (!ov.isConnected) return;
      const items = e.clipboardData?.items;
      if (items) {
        for (const it of items) {
          if (it.type && it.type.startsWith('image/')) {
            e.preventDefault();
            e.stopPropagation();
            const blob = it.getAsFile();
            if (!blob) return;
            pasteZone.textContent = 'Сохраняю изображение…';
            try {
              const buf = await blob.arrayBuffer();
              const ext = detectImageExtension(buf, blob.type) || 'png';
              const updated = await this.index.setItemCover(item, { mode: 'buffer', arrayBuffer: buf, ext });
              new Notice('Обложка сохранена из буфера');
              close();
              this.renderMain(true);
              await this.openDetail(updated);
            } catch (err) {
              pasteZone.textContent = `Ошибка: ${err.message || err}`;
            }
            return;
          }
        }
      }
      const txt = e.clipboardData?.getData('text/plain')?.trim();
      if (txt && /^https?:\/\//i.test(txt) && document.activeElement !== urlInp) {
        e.preventDefault();
        urlInp.value = txt;
        pasteZone.textContent = 'URL вставлен в поле выше — нажмите «Применить» или Enter.';
      }
    };
    window.addEventListener('paste', onPaste, true);

    // 3. Vault file picker
    el(body, 'div', 'fgl-ctrl-label', '3. Выбрать файл из хранилища');
    const filterInp = el(body, 'input', 'fgl-filter-input');
    filterInp.style.width = '100%';
    filterInp.style.marginBottom = '8px';
    filterInp.placeholder = 'Поиск изображения по имени файла…';
    const listEl = el(body, 'div', 'fgl-vault-img-list');

    const imgExts = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif']);
    const coversPrefix = this.index.getCoversFolder() + '/';
    const allImages = this.app.vault.getFiles()
      .filter((f) => imgExts.has(f.extension.toLowerCase()))
      .sort((a, b) => {
        const ac = a.path.startsWith(coversPrefix) ? 0 : 1;
        const bc = b.path.startsWith(coversPrefix) ? 0 : 1;
        return ac - bc || a.name.localeCompare(b.name, 'ru');
      });

    const renderVaultImgs = (q = '') => {
      listEl.innerHTML = '';
      const needle = q.trim().toLowerCase();
      const shown = allImages.filter((f) => !needle || f.path.toLowerCase().includes(needle)).slice(0, 40);
      if (!shown.length) {
        el(listEl, 'div', 'fgl-dd-empty', 'Подходящих изображений не найдено');
        return;
      }
      for (const f of shown) {
        const row = el(listEl, 'button', 'fgl-vault-img-row');
        row.type = 'button';
        const img = el(row, 'img');
        img.src = this.app.vault.getResourcePath(f);
        img.loading = 'lazy';
        const txt = el(row, 'div', 'fgl-vault-img-meta');
        el(txt, 'div', 'fgl-add-row-title', f.name);
        el(txt, 'div', 'fgl-add-row-meta', f.path);
        row.addEventListener('click', async () => {
          try {
            const updated = await this.index.setItemCover(item, { mode: 'vault', vaultPath: f.path });
            new Notice(`Обложка: ${f.name}`);
            close();
            this.renderMain(true);
            await this.openDetail(updated);
          } catch (err) {
            new Notice(err.message || 'Не удалось назначить обложку');
          }
        });
      }
    };
    filterInp.addEventListener('input', () => renderVaultImgs(filterInp.value));
    renderVaultImgs('');
  }

  // ==================== OVERLAY: LUCKY MODAL ====================

  async openLuckyModal() {
    let pool = [];
    if (this.activeTab === 'catalog') {
      pool = this.getFilteredItems();
    } else {
      pool = this.index.items.filter((i) => i.statusGroup === 'planned');
      if (this.filters.cat) pool = pool.filter((i) => i.category.typeValue === this.filters.cat);
    }
    if (!pool.length) pool = this.index.items;
    if (!pool.length) {
      new Notice('В библиотеке нет тайтлов.');
      return;
    }

    const pick = pool[Math.floor(Math.random() * pool.length)];
    this.closeOverlay();

    const overlay = el(this.rootEl, 'div', 'fgl-overlay');
    this.overlayEl = overlay;
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) {
        this.closeOverlay();
        this.renderMain(true);
      }
    });

    const box = el(overlay, 'div', 'fgl-lucky-modal');
    if (pick.coverUrl) {
      const bg = el(box, 'img', 'fgl-detail-backdrop');
      bg.src = pick.coverUrl;
      bg.alt = '';
    }
    el(box, 'div', 'fgl-detail-backdrop-grad');

    const inner = el(box, 'div', 'fgl-lucky-inner');
    const poster = el(inner, 'div', 'fgl-lucky-poster');
    renderCoverBox(poster, pick);

    const info = el(inner, 'div', 'fgl-lucky-info');
    el(info, 'div', 'fgl-detail-cat', `${pick.category.name}${pick.year ? ' · ' + pick.year : ''}`).style.alignSelf = 'flex-start';
    el(info, 'h2', 'fgl-detail-title', pick.title).style.fontSize = '24px';
    if (pick.externalRatingDisplay) {
      el(info, 'div', 'fgl-ext-chip', `${pick.externalRatingLabel}: ★ ${pick.externalRatingDisplay}`).style.alignSelf = 'flex-start';
    }
    if (pick.genres.length) {
      const gs = el(info, 'div', 'fgl-genres');
      for (const g of pick.genres.slice(0, 5)) el(gs, 'span', 'fgl-genre-chip', g);
    }
    const descEl = el(info, 'div', 'fgl-desc-text', 'Загрузка описания…');
    descEl.style.cssText = 'font-size:13px;display:-webkit-box;-webkit-line-clamp:5;-webkit-box-orient:vertical;overflow:hidden;';

    const btns = el(info, 'div');
    btns.style.cssText = 'display:flex;gap:8px;margin-top:auto;padding-top:12px;flex-wrap:wrap;';
    const openBtn = el(btns, 'button', 'fgl-btn is-primary', 'Открыть тайтл');
    openBtn.addEventListener('click', () => this.openDetail(pick));
    const spinBtn = el(btns, 'button', 'fgl-btn', 'Крутануть ещё раз');
    spinBtn.addEventListener('click', () => this.openLuckyModal());
    const clsBtn = el(btns, 'button', 'fgl-btn', 'Закрыть');
    clsBtn.addEventListener('click', () => this.closeOverlay());

    const parts = await this.index.readNoteParts(pick);
    if (descEl.isConnected) {
      descEl.textContent = parts.description || 'Описание отсутствует.';
    }
  }

  // ==================== OVERLAY: WRAPPED CINEMA SHOWCASE ====================

  openWrappedModal({ year = '', categoryType = 'Anime' } = {}) {
    this.closeOverlay();

    const availableCats = this.index.categories.filter((c) => WRAPPED_SUPPORTED_TYPES.includes(c.typeValue));
    let currentCategory = availableCats.some((c) => c.typeValue === categoryType)
      ? categoryType
      : (availableCats[0]?.typeValue || 'Anime');
    const getCatName = (ct) => (WRAPPED_CATEGORY_CONFIG[ct]?.name || this.index.categories.find((c) => c.typeValue === ct)?.name || 'Аниме').toUpperCase();
    const AUTO_MS = 7500;
    const CHAPTER_META = {
      empty: 'ПУСТОЙ ГОД',
      intro: 'МАСШТАБ ГОДА',
      top: 'ПЬЕДЕСТАЛ',
      dna: 'ДНК ВКУСА',
      rhythm: 'РИТМ ГОДА',
      contrast: 'ПРОТИВ ВСЕХ',
      timemachine: 'ЭПОХИ И РЕКОРДЫ',
      backlog: 'ЗА КАДРОМ',
      summary: 'ФИНАЛЬНАЯ ОТКРЫТКА',
    };

    let currentYear = year;
    let slideIdx = 0;
    let data = null;
    let slides = [];
    let activeBgLayer = 'a';
    let lastBgSrc = '';
    let sceneEl = null;
    let sceneRemoveTimer = null;
    let wheelLock = false;
    let autoPlay = false;
    let autoTimer = null;
    let destroyed = false;
    let fxRafId = 0;
    const animRafIds = new Set();
    const animTimers = new Set();

    const overlay = el(document.body, 'div', 'fgl-root fgl-wrapped-portal');
    overlay.setAttribute('tabindex', '-1');
    overlay.dataset.theme = 'intro';
    this.overlayEl = overlay;

    // 1. Multi-layer atmospheric backdrop stack
    const bgLayerA = el(overlay, 'img', 'fgl-wr-bg-layer is-a');
    bgLayerA.alt = '';
    const bgLayerB = el(overlay, 'img', 'fgl-wr-bg-layer is-b');
    bgLayerB.alt = '';
    bgLayerA.addEventListener('error', () => { bgLayerA.classList.remove('is-visible'); });
    bgLayerB.addEventListener('error', () => { bgLayerB.classList.remove('is-visible'); });

    const aurora = el(overlay, 'div', 'fgl-wr-aurora');
    el(aurora, 'div', 'fgl-wr-orb is-1');
    el(aurora, 'div', 'fgl-wr-orb is-2');
    el(aurora, 'div', 'fgl-wr-orb is-3');

    el(overlay, 'div', 'fgl-wr-grid-bg');
    el(overlay, 'div', 'fgl-wr-grain');

    const fxCanvas = el(overlay, 'canvas', 'fgl-wr-fx');
    el(overlay, 'div', 'fgl-wr-vignette');

    // 2. Canvas ambient motion engine (bokeh, sweeping ribbons, celebration sparks)
    const fxState = {
      w: window.innerWidth,
      h: window.innerHeight,
      mx: 0,
      my: 0,
      tmx: 0,
      tmy: 0,
      burst: 0,
      burstDir: 1,
      time: 0,
      theme: 'intro',
    };
    const THEME_RGB = {
      intro: [[168, 85, 247], [56, 189, 248], [236, 72, 153]],
      top: [[250, 204, 21], [192, 132, 252], [251, 146, 60]],
      dna: [[236, 72, 153], [139, 92, 246], [56, 189, 248]],
      rhythm: [[56, 189, 248], [52, 211, 153], [129, 140, 248]],
      contrast: [[56, 189, 248], [244, 114, 182], [192, 132, 252]],
      timemachine: [[129, 140, 248], [56, 189, 248], [236, 72, 153]],
      backlog: [[244, 114, 182], [99, 102, 241], [192, 132, 252]],
      summary: [[168, 85, 247], [56, 189, 248], [250, 204, 21]],
    };
    const particles = Array.from({ length: 58 }, () => ({
      x: Math.random(),
      y: Math.random(),
      z: 0.25 + Math.random() * 0.75,
      r: 1.2 + Math.random() * 3.8,
      vx: (Math.random() - 0.5) * 0.008,
      vy: -(0.006 + Math.random() * 0.018),
      phase: Math.random() * Math.PI * 2,
      colorIdx: Math.floor(Math.random() * 3),
    }));
    const sparks = Array.from({ length: 24 }, () => ({
      x: Math.random(),
      y: Math.random(),
      s: 2 + Math.random() * 4,
      vy: -(0.018 + Math.random() * 0.032),
      vx: (Math.random() - 0.5) * 0.016,
      rot: Math.random() * Math.PI,
      vrot: (Math.random() - 0.5) * 2.2,
      phase: Math.random() * Math.PI * 2,
      gold: Math.random() > 0.4,
    }));

    const fxCtx = fxCanvas.getContext('2d');
    const resizeFx = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      fxState.w = window.innerWidth;
      fxState.h = window.innerHeight;
      fxCanvas.width = Math.round(fxState.w * dpr);
      fxCanvas.height = Math.round(fxState.h * dpr);
      if (fxCtx) fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resizeFx();

    const onMouseMove = (e) => {
      fxState.tmx = (e.clientX / (window.innerWidth || 1) - 0.5) * 2;
      fxState.tmy = (e.clientY / (window.innerHeight || 1) - 0.5) * 2;
    };
    window.addEventListener('resize', resizeFx);
    window.addEventListener('mousemove', onMouseMove, { passive: true });

    let prevFrameTs = performance.now();
    const renderFx = (now) => {
      if (destroyed || !fxCtx) return;
      const dt = Math.min(0.05, (now - prevFrameTs) / 1000);
      prevFrameTs = now;
      fxState.time += dt * (1 + fxState.burst * 3.8);
      fxState.burst *= Math.pow(0.08, dt);
      fxState.mx += (fxState.tmx - fxState.mx) * Math.min(1, dt * 4.5);
      fxState.my += (fxState.tmy - fxState.my) * Math.min(1, dt * 4.5);

      const { w, h, time } = fxState;
      const pal = THEME_RGB[fxState.theme] || THEME_RGB.intro;
      fxCtx.clearRect(0, 0, w, h);

      // Sweeping diagonal light ribbons
      for (let i = 0; i < 3; i++) {
        const rgb = pal[i % pal.length];
        const baseY = h * (0.22 + i * 0.28) + Math.sin(time * (0.35 + i * 0.12) + i * 2) * (42 + fxState.burst * 60);
        const shiftX = Math.cos(time * 0.24 + i) * 70 + fxState.mx * (18 + i * 10);
        fxCtx.save();
        fxCtx.beginPath();
        fxCtx.moveTo(-120 + shiftX, baseY + 120);
        fxCtx.bezierCurveTo(
          w * 0.28 + shiftX, baseY - 140 - i * 25,
          w * 0.68 - shiftX * 0.4, baseY + 160 + i * 18,
          w + 140, baseY - 90
        );
        const g = fxCtx.createLinearGradient(0, 0, w, 0);
        const alpha = 0.045 + fxState.burst * 0.075;
        g.addColorStop(0, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0)`);
        g.addColorStop(0.35, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})`);
        g.addColorStop(0.7, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha * 0.85})`);
        g.addColorStop(1, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0)`);
        fxCtx.strokeStyle = g;
        fxCtx.lineWidth = 54 + i * 24 + fxState.burst * 30;
        fxCtx.lineCap = 'round';
        fxCtx.stroke();
        fxCtx.restore();
      }

      // Depth-layered luminous bokeh particles
      for (const p of particles) {
        p.x += (p.vx + fxState.burst * fxState.burstDir * 0.14 * p.z) * dt;
        p.y += p.vy * p.z * dt;
        if (p.y < -0.04) { p.y = 1.04; p.x = Math.random(); }
        if (p.x < -0.04) p.x = 1.04;
        if (p.x > 1.04) p.x = -0.04;

        const px = p.x * w + fxState.mx * (p.z * 28);
        const py = p.y * h + fxState.my * (p.z * 18);
        const pulse = 0.45 + 0.55 * Math.sin(time * 1.4 + p.phase);
        const rgb = pal[p.colorIdx];
        const a = (0.14 + 0.34 * p.z) * pulse;
        const rad = p.r * (0.8 + p.z * 0.9);

        fxCtx.beginPath();
        fxCtx.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a.toFixed(3)})`;
        fxCtx.arc(px, py, rad, 0, Math.PI * 2);
        fxCtx.fill();
      }

      // Subtle celebration sparks on podium and finale
      if (fxState.theme === 'top' || fxState.theme === 'summary') {
        for (const sp of sparks) {
          sp.y += sp.vy * dt;
          sp.x += sp.vx * dt;
          sp.rot += sp.vrot * dt;
          if (sp.y < -0.05) { sp.y = 1.05; sp.x = Math.random(); }
          if (sp.x < -0.05) sp.x = 1.05;
          if (sp.x > 1.05) sp.x = -0.05;

          const sx = sp.x * w + fxState.mx * 16;
          const sy = sp.y * h + fxState.my * 12;
          const alpha = (0.25 + 0.45 * Math.abs(Math.sin(time * 2.2 + sp.phase)));
          fxCtx.save();
          fxCtx.translate(sx, sy);
          fxCtx.rotate(sp.rot);
          fxCtx.fillStyle = sp.gold
            ? `rgba(253, 230, 138, ${alpha.toFixed(3)})`
            : `rgba(125, 211, 252, ${alpha.toFixed(3)})`;
          fxCtx.beginPath();
          fxCtx.moveTo(0, -sp.s);
          fxCtx.lineTo(sp.s * 0.42, 0);
          fxCtx.lineTo(0, sp.s);
          fxCtx.lineTo(-sp.s * 0.42, 0);
          fxCtx.closePath();
          fxCtx.fill();
          fxCtx.restore();
        }
      }

      fxRafId = requestAnimationFrame(renderFx);
    };
    fxRafId = requestAnimationFrame(renderFx);

    // 3. Top Cinema Chrome
    const topbar = el(overlay, 'div', 'fgl-wr-topbar');
    const progressEl = el(topbar, 'div', 'fgl-wr-progress');

    const topRow = el(topbar, 'div', 'fgl-wr-top-row');
    const topLeft = el(topRow, 'div', 'fgl-wr-top-left');
    const brandPill = el(topLeft, 'div', 'fgl-wr-brand-pill');
    iconSpan(brandPill, 'sparkles', 'fgl-wr-brand-icon');
    const brandText = el(brandPill, 'span', '', `${getCatName(currentCategory)} · ${currentYear || new Date().getFullYear()}`);
    const chapterEl = el(topLeft, 'div', 'fgl-wr-chapter');

    const catTabsEl = el(topRow, 'div', 'fgl-wr-cat-tabs');
    const catSelect = el(topRow, 'select', 'fgl-wr-cat-select');
    catSelect.setAttribute('aria-label', 'Раздел итогов');
    const switchCategory = (nextCat) => {
      if (nextCat === currentCategory) return;
      currentCategory = nextCat;
      const probe = computeWrappedData(this.index.items, { year: '', categoryType: currentCategory });
      if (!probe.availableYears.includes(currentYear)) {
        currentYear = probe.availableYears[0] || String(new Date().getFullYear());
      }
      slideIdx = 0;
      stopAutoPlay();
      syncCategoryUi();
      rebuildDataAndRender(1);
    };
    const catTabBtns = availableCats.map((c) => {
      const btn = el(catTabsEl, 'button', 'fgl-wr-cat-btn', WRAPPED_CATEGORY_CONFIG[c.typeValue]?.name || c.name);
      btn.type = 'button';
      btn.dataset.cat = c.typeValue;
      btn.addEventListener('click', () => switchCategory(c.typeValue));
      const opt = el(catSelect, 'option', '', WRAPPED_CATEGORY_CONFIG[c.typeValue]?.name || c.name);
      opt.value = c.typeValue;
      return btn;
    });
    catSelect.addEventListener('change', () => switchCategory(catSelect.value));
    const syncCategoryUi = () => {
      for (const b of catTabBtns) b.classList.toggle('is-active', b.dataset.cat === currentCategory);
      catSelect.value = currentCategory;
    };
    syncCategoryUi();

    const topRight = el(topRow, 'div', 'fgl-wr-top-right');
    const playBtn = el(topRight, 'button', 'fgl-wr-ctrl-btn');
    playBtn.type = 'button';
    playBtn.title = 'Автопоказ (P)';
    const playIcon = iconSpan(playBtn, 'play', 'fgl-wr-ctrl-icon');
    const playLbl = el(playBtn, 'span', '', 'Автопоказ');

    const yearSelect = el(topRight, 'select', 'fgl-wr-year-select');
    yearSelect.setAttribute('aria-label', 'Год итогов');
    yearSelect.addEventListener('change', () => {
      currentYear = yearSelect.value;
      slideIdx = 0;
      stopAutoPlay();
      rebuildDataAndRender(1);
    });

    const closeBtn = el(topRight, 'button', 'fgl-wr-close');
    closeBtn.type = 'button';
    closeBtn.title = 'Закрыть (Esc)';
    setIcon(closeBtn, 'x');
    closeBtn.addEventListener('click', () => this.closeOverlay());

    // 4. Full-Viewport Scene Stage
    const stage = el(overlay, 'div', 'fgl-wr-stage');

    // 5. Bottom Floating Control Dock
    const dockWrap = el(overlay, 'div', 'fgl-wr-dock-wrap');
    const dock = el(dockWrap, 'div', 'fgl-wr-dock');
    const prevBtn = el(dock, 'button', 'fgl-wr-nav-btn is-prev');
    prevBtn.type = 'button';
    prevBtn.title = 'Предыдущий слайд (←)';
    setIcon(prevBtn, 'chevron-left');

    const dotsEl = el(dock, 'div', 'fgl-wr-dots');
    const counterEl = el(dock, 'span', 'fgl-wr-counter');

    const nextBtn = el(dock, 'button', 'fgl-wr-nav-btn is-next');
    nextBtn.type = 'button';
    nextBtn.title = 'Следующий слайд (→)';
    setIcon(nextBtn, 'chevron-right');

    el(dockWrap, 'div', 'fgl-wr-dock-hint', '← / → · Колесо · P автопоказ · Esc выход');

    // 6. Motion & Helper Utilities
    const cancelSceneAnims = () => {
      for (const id of animRafIds) cancelAnimationFrame(id);
      animRafIds.clear();
      for (const tid of animTimers) clearTimeout(tid);
      animTimers.clear();
    };

    const scheduleTimer = (fn, ms) => {
      const tid = setTimeout(() => {
        animTimers.delete(tid);
        if (!destroyed) fn();
      }, ms);
      animTimers.add(tid);
      return tid;
    };

    const animateCounter = (node, target, opts = {}) => {
      const { duration = 950, delay = 180, decimals = 0, prefix = '', suffix = '', formatFn = null } = opts;
      const to = Number(target) || 0;
      const startFrom = opts.from !== undefined ? Number(opts.from) : 0;
      const write = (val) => {
        if (!node.isConnected) return;
        if (formatFn) node.textContent = formatFn(val);
        else node.textContent = `${prefix}${decimals ? val.toFixed(decimals) : Math.round(val)}${suffix}`;
      };
      write(startFrom);
      scheduleTimer(() => {
        const t0 = performance.now();
        const step = (now) => {
          if (destroyed || !node.isConnected) {
            animRafIds.delete(id);
            return;
          }
          const t = Math.min(1, (now - t0) / duration);
          const eased = t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
          write(startFrom + (to - startFrom) * eased);
          if (t < 1) {
            const nextId = requestAnimationFrame(step);
            animRafIds.delete(id);
            animRafIds.add(nextId);
            id = nextId;
          } else {
            animRafIds.delete(id);
          }
        };
        let id = requestAnimationFrame(step);
        animRafIds.add(id);
      }, delay);
    };

    const attachTilt = (cardEl, maxDeg = 7) => {
      cardEl.classList.add('has-wr-tilt');
      cardEl.addEventListener('pointermove', (e) => {
        const rect = cardEl.getBoundingClientRect();
        const px = (e.clientX - rect.left) / (rect.width || 1);
        const py = (e.clientY - rect.top) / (rect.height || 1);
        const rx = (0.5 - py) * maxDeg * 2;
        const ry = (px - 0.5) * maxDeg * 2;
        cardEl.style.setProperty('--rx', `${rx.toFixed(2)}deg`);
        cardEl.style.setProperty('--ry', `${ry.toFixed(2)}deg`);
        cardEl.style.setProperty('--gx', `${(px * 100).toFixed(1)}%`);
        cardEl.style.setProperty('--gy', `${(py * 100).toFixed(1)}%`);
      });
      cardEl.addEventListener('pointerleave', () => {
        cardEl.style.setProperty('--rx', '0deg');
        cardEl.style.setProperty('--ry', '0deg');
      });
    };

    const setAmbientForItem = (item) => {
      const src = item?.gallery?.[0] || item?.coverUrl || '';
      if (!src) {
        bgLayerA.classList.remove('is-visible');
        bgLayerB.classList.remove('is-visible');
        lastBgSrc = '';
        return;
      }
      if (src === lastBgSrc) return;
      lastBgSrc = src;
      const incoming = activeBgLayer === 'a' ? bgLayerB : bgLayerA;
      const outgoing = activeBgLayer === 'a' ? bgLayerA : bgLayerB;
      activeBgLayer = activeBgLayer === 'a' ? 'b' : 'a';
      incoming.src = src;
      incoming.classList.remove('is-visible');
      void incoming.offsetWidth;
      incoming.classList.add('is-visible');
      outgoing.classList.remove('is-visible');
    };

    const fmtScore = (val) => (val !== null && Number.isFinite(val)
      ? (Number.isInteger(val) ? String(val) : val.toFixed(1))
      : '—');

    const fmtShortRuDate = (iso) => {
      if (!iso || iso.length < 10) return iso || '';
      const d = Number(iso.slice(8, 10));
      const m = Number(iso.slice(5, 7));
      return `${d} ${MONTHS_RU[m - 1] || iso.slice(5, 7)}`;
    };

    const openItemDetail = (item) => {
      this.closeOverlay();
      this.openDetail(item);
    };

    const makePosterBtn = (parent, item, extraCls = '') => {
      const card = el(parent, 'div', `fgl-wr-poster ${extraCls}`.trim());
      card.title = `${item.title} — открыть карточку`;
      renderCoverBox(card, item);
      card.addEventListener('click', (e) => {
        e.stopPropagation();
        openItemDetail(item);
      });
      return card;
    };

    // 7. Auto-Play Controller
    const syncAutoPlayUi = () => {
      playBtn.classList.toggle('is-active', autoPlay);
      playIcon.innerHTML = '';
      setIcon(playIcon, autoPlay ? 'pause' : 'play');
      playLbl.textContent = autoPlay ? 'Пауза' : 'Автопоказ';
      overlay.classList.toggle('is-autoplay', autoPlay);
    };

    const stopAutoPlay = () => {
      autoPlay = false;
      clearTimeout(autoTimer);
      autoTimer = null;
      syncAutoPlayUi();
    };

    const scheduleAutoNext = () => {
      clearTimeout(autoTimer);
      autoTimer = null;
      if (!autoPlay || destroyed || slides.length <= 1) return;
      if (slideIdx >= slides.length - 1) {
        stopAutoPlay();
        return;
      }
      autoTimer = setTimeout(() => {
        if (!autoPlay || destroyed) return;
        go(1, true);
      }, AUTO_MS);
    };

    const toggleAutoPlay = () => {
      if (slides.length <= 1) return;
      if (autoPlay) {
        stopAutoPlay();
      } else {
        if (slideIdx >= slides.length - 1) slideIdx = 0;
        autoPlay = true;
        syncAutoPlayUi();
        renderProgress();
        scheduleAutoNext();
      }
    };

    playBtn.addEventListener('click', () => toggleAutoPlay());

    // 8. Navigation
    const go = (delta, fromAuto = false) => {
      if (!slides.length) return;
      if (!fromAuto && autoPlay) stopAutoPlay();
      const next = Math.max(0, Math.min(slides.length - 1, slideIdx + delta));
      if (next === slideIdx) return;
      const dir = delta >= 0 ? 1 : -1;
      slideIdx = next;
      renderCurrentSlide(dir);
    };

    const goTo = (idx) => {
      if (!slides.length || idx === slideIdx || idx < 0 || idx >= slides.length) return;
      if (autoPlay) stopAutoPlay();
      const dir = idx > slideIdx ? 1 : -1;
      slideIdx = idx;
      renderCurrentSlide(dir);
    };

    prevBtn.addEventListener('click', () => go(-1));
    nextBtn.addEventListener('click', () => go(1));

    // 9. Build 8 Full-Viewport Widescreen Scenes
    const buildSlides = (d) => {
      if (!d.totalTitles) {
        const cn = d.cfg.name.toUpperCase();
        return [{
          id: 'empty',
          theme: 'intro',
          bgItem: null,
          render: (root) => {
            const box = el(root, 'div', 'fgl-wr-empty wr-anim');
            iconSpan(box, 'calendar-x', 'fgl-wr-empty-icon');
            el(box, 'div', 'fgl-wr-eyebrow', `${cn} · ${d.year}`);
            el(box, 'h2', 'fgl-wr-hero-h1', `Пока пусто в ${d.year}`);
            el(box, 'p', 'fgl-wr-lead', `За ${d.year} год нет ${d.cfg.emptyNoun} с датой завершения. Выбери другой год сверху или отметь дату завершения в карточках.`);
          },
        }];
      }

      const list = [];
      const cn = d.cfg.name.toUpperCase();

      // Scene 1: Scale of the Year + Dual-Column Infinite Poster Marquee
      list.push({
        id: 'intro',
        theme: 'intro',
        bgItem: d.topItems[0] || d.completed[0],
        render: (root) => {
          const grid = el(root, 'div', 'fgl-wr-spread is-intro');
          const left = el(grid, 'div', 'fgl-wr-intro-left');

          const ey = el(left, 'div', 'fgl-wr-eyebrow wr-anim', `${cn} · ИТОГИ ${d.year}`);
          ey.style.setProperty('--d', '40ms');
          const h1 = el(left, 'h1', 'fgl-wr-hero-h1 wr-mask', d.cfg.heroTitle);
          h1.style.setProperty('--d', '110ms');

          const heroStat = el(left, 'div', 'fgl-wr-big-stat wr-anim');
          heroStat.style.setProperty('--d', '190ms');
          const bigNum = el(heroStat, 'div', 'fgl-wr-big-num', '0');
          animateCounter(bigNum, d.totalTitles, { duration: 1050, delay: 220 });
          el(heroStat, 'div', 'fgl-wr-big-lbl', pluralRu(d.totalTitles, ...d.cfg.itemPlural));

          const kpis = el(left, 'div', 'fgl-wr-kpi-row wr-anim');
          kpis.style.setProperty('--d', '320ms');
          if ((d.cfg.unitMode === 'episodes_hours' || d.cfg.unitMode === 'chapters' || d.cfg.unitMode === 'pages') && d.totalEpisodes > 0) {
            const c = el(kpis, 'div', 'fgl-wr-kpi-card');
            const v = el(c, 'div', 'fgl-wr-kpi-val', '0');
            animateCounter(v, d.totalEpisodes, { duration: 1100, delay: 320 });
            el(c, 'div', 'fgl-wr-kpi-lbl', pluralRu(d.totalEpisodes, ...d.cfg.unitPlural));
          }
          if (d.totalHours > 0 && d.cfg.timeLabel) {
            const c = el(kpis, 'div', 'fgl-wr-kpi-card is-cyan');
            const v = el(c, 'div', 'fgl-wr-kpi-val', '0 ч');
            animateCounter(v, d.totalHours, { duration: 1150, delay: 400, formatFn: (x) => formatTotalHours(x) });
            el(c, 'div', 'fgl-wr-kpi-lbl', d.cfg.timeLabel);
          }
          if (d.avgMyRating !== null) {
            const c = el(kpis, 'div', 'fgl-wr-kpi-card is-pink');
            const v = el(c, 'div', 'fgl-wr-kpi-val', '★ 0.0');
            animateCounter(v, d.avgMyRating, { duration: 950, delay: 480, decimals: 1, prefix: '★ ' });
            el(c, 'div', 'fgl-wr-kpi-lbl', 'средняя оценка');
          }

          let capText = '';
          if (d.cfg.unitMode === 'episodes_hours' && d.totalHours >= 4) {
            const films = Math.round(d.totalHours / 2);
            capText = `Это примерно как посмотреть ${films} ${pluralRu(films, 'полнометражный фильм', 'полнометражных фильма', 'полнометражных фильмов')} подряд.`;
          } else if (d.cfg.unitMode === 'movie_hours' && d.totalHours > 0 && d.itemsWithHoursCount > 0) {
            const avgMin = Math.round((d.totalHours * 60) / d.itemsWithHoursCount);
            capText = `Средняя длительность фильма — ${avgMin} мин.`;
          } else if (d.cfg.unitMode === 'playtime' && d.totalHours > 0 && d.itemsWithHoursCount > 0) {
            const avgH = d.totalHours / d.itemsWithHoursCount;
            const avgHTxt = avgH >= 10 ? Math.round(avgH) : avgH.toFixed(1);
            capText = d.onlineInYearCount > 0
              ? `Включая ${d.onlineInYearCount} онлайн · в среднем по ${avgHTxt} ч на игру.`
              : `В среднем по ${avgHTxt} ч на пройденную игру.`;
          } else if ((d.cfg.unitMode === 'chapters' || d.cfg.unitMode === 'pages') && d.totalEpisodes > 0 && d.itemsWithUnitsCount > 0) {
            const avgU = Math.round(d.totalEpisodes / d.itemsWithUnitsCount);
            capText = `В среднем по ${avgU} ${pluralRu(avgU, ...d.cfg.unitPlural)} на ${d.cfg.shortPlural[0]}.`;
          }
          if (capText) {
            const cap = el(left, 'div', 'fgl-wr-lead wr-anim', capText);
            cap.style.setProperty('--d', '520ms');
          }

          // Right: Dual-column infinite poster marquee wall
          const right = el(grid, 'div', 'fgl-wr-marquee-wrap wr-anim');
          right.style.setProperty('--d', '240ms');
          const pool = [...d.topItems];
          for (const it of d.completed) {
            if (pool.length >= 16) break;
            if (!pool.some((x) => x.path === it.path)) pool.push(it);
          }
          const colA = [];
          const colB = [];
          pool.forEach((it, idx) => (idx % 2 === 0 ? colA : colB).push(it));
          const fillMin = (arr) => {
            if (!arr.length) return [];
            const out = [...arr];
            while (out.length < 4) out.push(...arr);
            return out.slice(0, 8);
          };
          const marquee = el(right, 'div', 'fgl-wr-marquee');
          const buildCol = (items, cls) => {
            const safe = fillMin(items);
            const col = el(marquee, 'div', `fgl-wr-marquee-col ${cls}`);
            const track = el(col, 'div', 'fgl-wr-marquee-track');
            [...safe, ...safe].forEach((it) => makePosterBtn(track, it, 'fgl-wr-marquee-item'));
          };
          buildCol(colA, 'is-up');
          buildCol(colB.length ? colB : colA, 'is-down');
        },
      });

      // Scene 2: 3-Column Elevated Podium + Bookends Bar
      if (d.topItems.length > 0) {
        list.push({
          id: 'top',
          theme: 'top',
          bgItem: d.topItems[0],
          render: (root) => {
            const wrap = el(root, 'div', 'fgl-wr-stack');
            const head = el(wrap, 'div', 'fgl-wr-center-head');
            const ey = el(head, 'div', 'fgl-wr-eyebrow wr-anim', d.hasExcludedRewatchesFromTop ? `ЛУЧШЕЕ ЗА ГОД · БЕЗ ${d.cfg.rewatchGenitive}` : 'ЛУЧШЕЕ ЗА ГОД');
            ey.style.setProperty('--d', '40ms');
            const h2 = el(head, 'h2', 'fgl-wr-section-h1 wr-mask', 'Твой пьедестал');
            h2.style.setProperty('--d', '110ms');
            if (d.tensCount > 0) {
              const badge = el(head, 'div', 'fgl-wr-gold-pill wr-anim');
              badge.style.setProperty('--d', '200ms');
              iconSpan(badge, 'trophy', 'fgl-wr-mini-icon');
              el(badge, 'span', '', `Десяток за год: ${d.tensCount}`);
            }

            const podium = el(wrap, 'div', 'fgl-wr-podium');
            const top3 = d.topItems.slice(0, 3);
            const slots = top3.length === 3
              ? [
                { item: top3[1], rank: 2, delay: '260ms' },
                { item: top3[0], rank: 1, delay: '140ms' },
                { item: top3[2], rank: 3, delay: '380ms' },
              ]
              : top3.map((item, idx) => ({ item, rank: idx + 1, delay: `${160 + idx * 120}ms` }));

            for (const slot of slots) {
              const card = el(podium, 'div', `fgl-wr-podium-card is-r${slot.rank} wr-anim`);
              card.style.setProperty('--d', slot.delay);
              attachTilt(card, slot.rank === 1 ? 8 : 6);
              card.addEventListener('click', () => openItemDetail(slot.item));

              const poster = el(card, 'div', 'fgl-wr-podium-poster');
              renderCoverBox(poster, slot.item);
              el(poster, 'span', `fgl-wr-rank-chip is-r${slot.rank}`, `#${slot.rank}`);
              if (slot.item.myRating !== null) {
                el(poster, 'span', 'fgl-wr-score-chip', `★ ${fmtScore(slot.item.myRating)}`);
              }
              const info = el(card, 'div', 'fgl-wr-podium-info');
              el(info, 'div', 'fgl-wr-podium-title', slot.item.title);
              const meta = [slot.item.year, slot.item.creators[0]].filter(Boolean).join(' · ');
              if (meta) el(info, 'div', 'fgl-wr-podium-meta', meta);
            }

            if (d.firstOfYear && d.lastOfYear && d.firstOfYear.item.path !== d.lastOfYear.item.path) {
              const book = el(wrap, 'div', 'fgl-wr-bookends wr-anim');
              book.style.setProperty('--d', '480ms');
              const mkBookItem = (entry, label, alignRight = false) => {
                const b = el(book, 'div', `fgl-wr-bookend-item${alignRight ? ' is-right' : ''}`);
                b.addEventListener('click', () => openItemDetail(entry.item));
                const th = el(b, 'div', 'fgl-wr-bookend-thumb');
                renderCoverBox(th, entry.item);
                const tx = el(b, 'div', 'fgl-wr-bookend-text');
                el(tx, 'div', 'fgl-wr-bookend-lbl', `${label} · ${fmtShortRuDate(entry.iso)}`);
                el(tx, 'div', 'fgl-wr-bookend-title', entry.item.title);
              };
              mkBookItem(d.firstOfYear, 'Открыл год', false);
              el(book, 'div', 'fgl-wr-bookend-line');
              mkBookItem(d.lastOfYear, 'Закрыл год', true);
            }
          },
        });
      }

      // Scene 3: Taste DNA + Top Studio Showcase
      if (d.topGenres.length > 0 || d.topStudios.length > 0) {
        list.push({
          id: 'dna',
          theme: 'dna',
          bgItem: d.topItems[1] || d.topItems[0],
          render: (root) => {
            const grid = el(root, 'div', 'fgl-wr-spread is-dna');
            const left = el(grid, 'div', 'fgl-wr-dna-left');

            const ey = el(left, 'div', 'fgl-wr-eyebrow wr-anim', 'ПРОФИЛЬ ВКУСА');
            ey.style.setProperty('--d', '40ms');
            const arch = el(left, 'div', 'fgl-wr-archetype-card wr-anim');
            arch.style.setProperty('--d', '120ms');
            attachTilt(arch, 6);
            el(arch, 'div', 'fgl-wr-arch-lbl', d.cfg.archetypeRole);
            el(arch, 'div', 'fgl-wr-arch-title', d.archetype.title);
            el(arch, 'div', 'fgl-wr-arch-sub', d.archetype.subtitle);

            if (d.topStudios.length) {
              const st = d.topStudios[0];
              const stCard = el(left, 'div', 'fgl-wr-studio-card wr-anim');
              stCard.style.setProperty('--d', '260ms');
              const stHead = el(stCard, 'div', 'fgl-wr-studio-head');
              const stMeta = el(stHead, 'div', 'fgl-wr-studio-meta');
              el(stMeta, 'div', 'fgl-wr-studio-lbl', d.cfg.creatorLabel);
              el(stMeta, 'div', 'fgl-wr-studio-name', st.name);
              const stStat = el(stHead, 'div', 'fgl-wr-studio-stat');
              const stNum = el(stStat, 'div', 'fgl-wr-studio-num', '0');
              animateCounter(stNum, st.count, { duration: 850, delay: 340 });
              el(stStat, 'div', 'fgl-wr-studio-unit', pluralRu(st.count, ...d.cfg.shortPlural));

              const stItems = d.completed.filter((i) => (i.creators || []).includes(st.name)).slice(0, 4);
              if (stItems.length) {
                const strip = el(stCard, 'div', 'fgl-wr-studio-strip');
                stItems.forEach((it) => makePosterBtn(strip, it, 'fgl-wr-studio-mini'));
              }
              if (d.topStudios.length > 1 || st.avgRating !== null) {
                const chips = el(stCard, 'div', 'fgl-wr-studio-chips');
                if (st.avgRating !== null) {
                  el(chips, 'span', 'fgl-wr-chip is-gold', `Средняя ★ ${st.avgRating.toFixed(1)}`);
                }
                d.topStudios.slice(1, 3).forEach((s) => el(chips, 'span', 'fgl-wr-chip', `${s.name} · ${s.count}`));
              }
            }

            const right = el(grid, 'div', 'fgl-wr-dna-right');
            const useGenres = d.topGenres.length > 0;
            const barItems = useGenres ? d.topGenres : d.topStudios;
            const h2 = el(right, 'h2', 'fgl-wr-section-h1 wr-mask is-left', useGenres ? 'ДНК твоего вкуса' : d.cfg.creatorsHeading);
            h2.style.setProperty('--d', '90ms');
            el(right, 'div', 'fgl-wr-lead wr-anim is-left', useGenres ? 'Топ-5 жанров, которые определяли твой год.' : 'Авторы, которые встречались чаще всего.').style.setProperty('--d', '180ms');

            const gList = el(right, 'div', 'fgl-wr-genre-list');
            const maxG = Math.max(1, barItems[0]?.count || 1);
            barItems.forEach((g, idx) => {
              const row = el(gList, 'div', 'fgl-wr-genre-row wr-anim');
              row.style.setProperty('--d', `${220 + idx * 85}ms`);
              const top = el(row, 'div', 'fgl-wr-genre-top');
              el(top, 'span', 'fgl-wr-genre-rank', `0${idx + 1}`);
              el(top, 'span', 'fgl-wr-genre-name', g.name);
              const valEl = el(top, 'span', 'fgl-wr-genre-val', '0 · 0%');
              animateCounter(valEl, g.count, {
                duration: 820,
                delay: 260 + idx * 85,
                formatFn: (x) => `${Math.round(x)} · ${Math.round((x / (d.totalTitles || 1)) * 100)}%`,
              });
              const track = el(row, 'div', 'fgl-wr-genre-track');
              const fill = el(track, 'div', `fgl-wr-genre-fill is-g${idx}`);
              fill.style.setProperty('--w', `${Math.max(8, Math.round((g.count / maxG) * 100))}%`);
              fill.style.setProperty('--d', `${260 + idx * 90}ms`);
            });
          },
        });
      }

      // Scene 4: Full-Width Panoramic Rhythm Chart + Animated SVG Bezier Trendline
      list.push({
        id: 'rhythm',
        theme: 'rhythm',
        bgItem: d.topItems[2] || d.topItems[0],
        render: (root) => {
          const wrap = el(root, 'div', 'fgl-wr-stack is-rhythm');
          const topSpread = el(wrap, 'div', 'fgl-wr-rhythm-head');
          const titleBox = el(topSpread, 'div', '');
          el(titleBox, 'div', 'fgl-wr-eyebrow wr-anim is-left', 'АКТИВНОСТЬ ПО МЕСЯЦАМ').style.setProperty('--d', '40ms');
          el(titleBox, 'h2', 'fgl-wr-section-h1 wr-mask is-left', 'Ритм года').style.setProperty('--d', '100ms');

          if (d.peakMonth) {
            const peak = el(topSpread, 'div', 'fgl-wr-peak-card wr-anim');
            peak.style.setProperty('--d', '200ms');
            el(peak, 'div', 'fgl-wr-peak-lbl', 'Пик-марафон года');
            el(peak, 'div', 'fgl-wr-peak-val', `${d.peakMonth.fullLabel} — ${d.peakMonth.count} ${pluralRu(d.peakMonth.count, ...d.cfg.shortPlural)}`);
          }

          const arena = el(wrap, 'div', 'fgl-wr-chart-arena wr-anim');
          arena.style.setProperty('--d', '240ms');
          const barsWrap = el(arena, 'div', 'fgl-wr-chart-bars');
          const maxM = Math.max(1, ...d.months.map((m) => m.count));
          const barNodes = [];

          d.months.forEach((m, idx) => {
            const isPeak = d.peakMonth && m.monthIndex === d.peakMonth.monthIndex && m.count > 0;
            const col = el(barsWrap, 'div', `fgl-wr-col${isPeak ? ' is-peak' : ''}`);
            col.style.setProperty('--d', `${280 + idx * 42}ms`);
            el(col, 'span', 'fgl-wr-col-num', m.count ? String(m.count) : '');
            const slot = el(col, 'div', 'fgl-wr-col-slot');
            const bar = el(slot, 'div', `fgl-wr-col-bar${m.count ? '' : ' is-empty'}`);
            bar.style.setProperty('--h', m.count ? `${Math.max(8, Math.round((m.count / maxM) * 100))}%` : '4px');
            bar.style.setProperty('--d', `${300 + idx * 45}ms`);
            barNodes.push({ bar, count: m.count, isPeak });
            el(col, 'span', 'fgl-wr-col-lbl', m.label);
          });

          // Animated SVG smooth trendline anchored to exact bar positions
          const svgNS = 'http://www.w3.org/2000/svg';
          const svg = document.createElementNS(svgNS, 'svg');
          svg.setAttribute('class', 'fgl-wr-trend-svg');
          arena.appendChild(svg);

          scheduleTimer(() => {
            if (!arena.isConnected) return;
            const aRect = arena.getBoundingClientRect();
            if (!aRect.width || !aRect.height) return;
            svg.setAttribute('viewBox', `0 0 ${aRect.width} ${aRect.height}`);
            const pts = barNodes.map(({ bar, count, isPeak }) => {
              const r = bar.getBoundingClientRect();
              const slotR = bar.parentElement.getBoundingClientRect();
              const targetH = count ? Math.max(8, (count / maxM) * slotR.height) : 4;
              return {
                x: r.left - aRect.left + r.width / 2,
                y: slotR.bottom - aRect.top - targetH,
                isPeak,
                count,
              };
            });
            if (pts.length < 2) return;
            let dPath = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
            for (let i = 1; i < pts.length; i++) {
              const p0 = pts[i - 1];
              const p1 = pts[i];
              const cx = (p0.x + p1.x) / 2;
              dPath += ` C ${cx.toFixed(1)} ${p0.y.toFixed(1)}, ${cx.toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
            }
            const defs = document.createElementNS(svgNS, 'defs');
            const grad = document.createElementNS(svgNS, 'linearGradient');
            grad.setAttribute('id', 'fglWrTrendGrad');
            grad.setAttribute('x1', '0%');
            grad.setAttribute('y1', '0%');
            grad.setAttribute('x2', '100%');
            grad.setAttribute('y2', '0%');
            const s1 = document.createElementNS(svgNS, 'stop');
            s1.setAttribute('offset', '0%');
            s1.setAttribute('stop-color', '#818cf8');
            const s2 = document.createElementNS(svgNS, 'stop');
            s2.setAttribute('offset', '50%');
            s2.setAttribute('stop-color', '#38bdf8');
            const s3 = document.createElementNS(svgNS, 'stop');
            s3.setAttribute('offset', '100%');
            s3.setAttribute('stop-color', '#34d399');
            grad.append(s1, s2, s3);
            defs.appendChild(grad);

            const pathEl = document.createElementNS(svgNS, 'path');
            pathEl.setAttribute('d', dPath);
            pathEl.setAttribute('class', 'fgl-wr-trend-path');
            pathEl.setAttribute('stroke', 'url(#fglWrTrendGrad)');
            svg.innerHTML = '';
            svg.append(defs, pathEl);

            const len = pathEl.getTotalLength();
            pathEl.style.strokeDasharray = String(len);
            pathEl.style.strokeDashoffset = String(len);
            requestAnimationFrame(() => {
              pathEl.classList.add('is-drawn');
              pathEl.style.strokeDashoffset = '0';
            });

            const peakPt = pts.find((p) => p.isPeak);
            if (peakPt) {
              const halo = document.createElementNS(svgNS, 'circle');
              halo.setAttribute('cx', peakPt.x.toFixed(1));
              halo.setAttribute('cy', peakPt.y.toFixed(1));
              halo.setAttribute('r', '10');
              halo.setAttribute('class', 'fgl-wr-trend-halo');
              const dot = document.createElementNS(svgNS, 'circle');
              dot.setAttribute('cx', peakPt.x.toFixed(1));
              dot.setAttribute('cy', peakPt.y.toFixed(1));
              dot.setAttribute('r', '5');
              dot.setAttribute('class', 'fgl-wr-trend-dot');
              svg.append(halo, dot);
            }
          }, 120);

          const footStats = el(wrap, 'div', 'fgl-wr-triple-cards wr-anim');
          footStats.style.setProperty('--d', '460ms');
          const addCell = (val, lbl, fn = null) => {
            const c = el(footStats, 'div', 'fgl-wr-stat-tile');
            const v = el(c, 'div', 'fgl-wr-stat-tile-val', fn ? fn(0) : String(val));
            if (fn) animateCounter(v, val, { duration: 900, delay: 460, formatFn: fn });
            else animateCounter(v, val, { duration: 900, delay: 460 });
            el(c, 'div', 'fgl-wr-stat-tile-lbl', lbl);
          };
          addCell(d.activeMonthsCount, 'активных месяцев', (x) => `${Math.round(x)}/12`);
          addCell(d.maxStreak, 'максимальная серия', (x) => `${Math.round(x)} мес.`);
          addCell(d.quietMonthsCount, 'месяцев передышки');
        },
      });

      // Scene 5: Split-Screen Versus Arena
      if (d.underratedGem || d.overhypedMiss) {
        list.push({
          id: 'contrast',
          theme: 'contrast',
          bgItem: d.underratedGem?.item || d.overhypedMiss?.item,
          render: (root) => {
            const wrap = el(root, 'div', 'fgl-wr-stack');
            const head = el(wrap, 'div', 'fgl-wr-center-head');
            el(head, 'div', 'fgl-wr-eyebrow wr-anim', 'ТЫ VS СООБЩЕСТВО').style.setProperty('--d', '40ms');
            el(head, 'h2', 'fgl-wr-section-h1 wr-mask', 'Против всех').style.setProperty('--d', '100ms');

            const arena = el(wrap, 'div', `fgl-wr-vs-arena${d.underratedGem && d.overhypedMiss ? '' : ' is-single'}`);
            const makeCard = (entry, tag, isHigh, delay) => {
              const card = el(arena, 'div', `fgl-wr-vs-card ${isHigh ? 'is-high' : 'is-low'} wr-anim`);
              card.style.setProperty('--d', delay);
              attachTilt(card, 7);
              card.addEventListener('click', () => openItemDetail(entry.item));

              const poster = el(card, 'div', 'fgl-wr-vs-poster');
              renderCoverBox(poster, entry.item);

              const body = el(card, 'div', 'fgl-wr-vs-body');
              el(body, 'div', 'fgl-wr-vs-tag', tag);
              el(body, 'div', 'fgl-wr-vs-title', entry.item.title);
              const delta = el(body, 'div', 'fgl-wr-vs-delta', `${entry.diff > 0 ? '+' : ''}${entry.diff.toFixed(1)}`);
              animateCounter(delta, entry.diff, {
                duration: 900,
                delay: 320,
                formatFn: (x) => `${x > 0 ? '+' : ''}${x.toFixed(1)}`,
              });

              const bars = el(body, 'div', 'fgl-wr-vs-bars');
              const addBar = (lbl, score, cls) => {
                const r = el(bars, 'div', 'fgl-wr-vs-bar-row');
                el(r, 'span', 'fgl-wr-vs-bar-lbl', lbl);
                const tr = el(r, 'div', 'fgl-wr-vs-bar-track');
                const fl = el(tr, 'div', `fgl-wr-vs-bar-fill ${cls}`);
                fl.style.setProperty('--w', `${Math.max(6, Math.round((score / 10) * 100))}%`);
                el(r, 'span', 'fgl-wr-vs-bar-num', fmtScore(score));
              };
              addBar('Твоя', entry.my, isHigh ? 'is-cyan' : 'is-pink');
              addBar('Мир', entry.ext, 'is-muted');
            };

            if (d.underratedGem) makeCard(d.underratedGem, 'Недооценённый алмаз', true, '200ms');
            if (d.underratedGem && d.overhypedMiss) {
              el(arena, 'div', 'fgl-wr-vs-badge wr-anim', 'VS').style.setProperty('--d', '320ms');
            }
            if (d.overhypedMiss) makeCard(d.overhypedMiss, 'Главный перехайп', false, '300ms');

            let verdict = 'Ты почти на одной волне с оценками зрителей.';
            if (d.avgDiff <= -0.4) verdict = `В среднем ты строже сообщества на ${Math.abs(d.avgDiff).toFixed(1)} балла.`;
            else if (d.avgDiff >= 0.4) verdict = `В среднем ты щедрее сообщества на ${d.avgDiff.toFixed(1)} балла.`;
            const cap = el(wrap, 'div', 'fgl-wr-verdict wr-anim', verdict);
            cap.style.setProperty('--d', '480ms');
          },
        });
      }

      // Scene 6: Time Machine & Records
      if (d.oldestItem || d.longestItem) {
        list.push({
          id: 'timemachine',
          theme: 'timemachine',
          bgItem: d.oldestItem || d.longestItem?.item,
          render: (root) => {
            const wrap = el(root, 'div', 'fgl-wr-stack');
            const head = el(wrap, 'div', 'fgl-wr-center-head');
            el(head, 'div', 'fgl-wr-eyebrow wr-anim', 'ЭПОХИ И РЕКОРДЫ').style.setProperty('--d', '40ms');
            el(head, 'h2', 'fgl-wr-section-h1 wr-mask', 'Машина времени').style.setProperty('--d', '100ms');

            if (d.minYear && d.newestYear) {
              const spanCard = el(wrap, 'div', 'fgl-wr-era-card wr-anim');
              spanCard.style.setProperty('--d', '180ms');
              const yearsEl = el(spanCard, 'div', 'fgl-wr-era-years');
              const yMin = el(yearsEl, 'span', '', String(d.minYear));
              animateCounter(yMin, d.minYear, { from: d.newestYear, duration: 1000, delay: 220 });
              if (d.minYear !== d.newestYear) {
                el(yearsEl, 'span', 'fgl-wr-era-dash', '—');
                el(yearsEl, 'span', '', String(d.newestYear));
              }
              const split = el(spanCard, 'div', 'fgl-wr-split');
              const freshBar = el(split, 'div', 'fgl-wr-split-fresh');
              freshBar.style.setProperty('--w', `${d.freshPct}%`);
              const classicBar = el(split, 'div', 'fgl-wr-split-classic');
              classicBar.style.setProperty('--w', `${100 - d.freshPct}%`);
              const leg = el(spanCard, 'div', 'fgl-wr-split-leg');
              el(leg, 'span', 'is-cyan', `Свежие (${Number(d.year) - 1}–${d.year}): ${d.freshPct}%`);
              el(leg, 'span', 'is-pink', `Прошлых лет: ${100 - d.freshPct}%`);
            }

            const recs = el(wrap, 'div', 'fgl-wr-records-grid');
            const makeRec = (item, lbl, val, delay) => {
              const card = el(recs, 'div', 'fgl-wr-rec-card wr-anim');
              card.style.setProperty('--d', delay);
              attachTilt(card, 7);
              if (item) card.addEventListener('click', () => openItemDetail(item));
              if (item) {
                const p = el(card, 'div', 'fgl-wr-rec-poster');
                renderCoverBox(p, item);
              }
              const b = el(card, 'div', 'fgl-wr-rec-body');
              el(b, 'div', 'fgl-wr-rec-lbl', lbl);
              el(b, 'div', 'fgl-wr-rec-title', item ? item.title : 'Повторные просмотры');
              el(b, 'div', 'fgl-wr-rec-val', val);
            };
            if (d.oldestItem) makeRec(d.oldestItem, 'Самый ранний релиз', `${d.oldestItem.year} год`, '280ms');
            if (d.longestItem) {
              makeRec(d.longestItem.item, d.cfg.longestLabel, d.longestItem.label, '360ms');
            }
            if (d.rewatchCount > 0) {
              const rwItem = d.completed.find((i) => (i.rewatchDates || []).some((rd) => rd.iso?.startsWith(`${d.year}-`))) || d.topItems[0];
              makeRec(rwItem, d.cfg.rewatchCardTitle, `${d.rewatchCount} ${pluralRu(d.rewatchCount, ...d.cfg.rewatchPlural)}`, '440ms');
            } else if (d.shortestItem) {
              makeRec(d.shortestItem.item, d.cfg.shortestLabel, d.shortestItem.label, '440ms');
            }
          },
        });
      }

      // Scene 7: Backlog & Honest Wrap
      if (d.droppedInYear.length || d.plannedAddedInYear.length || d.activeNowCount || d.antiTop.length) {
        list.push({
          id: 'backlog',
          theme: 'backlog',
          bgItem: d.droppedInYear[0] || d.antiTop[0] || d.topItems[0],
          render: (root) => {
            const grid = el(root, 'div', `fgl-wr-spread is-backlog${d.antiTop.length ? '' : ' is-single'}`);
            const left = el(grid, 'div', 'fgl-wr-backlog-left');
            el(left, 'div', 'fgl-wr-eyebrow wr-anim is-left', 'ЧЕСТНЫЙ ИТОГ').style.setProperty('--d', '40ms');
            el(left, 'h2', 'fgl-wr-hero-h1 wr-mask is-left', 'За кадром').style.setProperty('--d', '100ms');
            el(left, 'p', 'fgl-wr-lead wr-anim is-left', 'Не всё доходит до финала — и это абсолютно нормально.').style.setProperty('--d', '180ms');

            const tiles = el(left, 'div', 'fgl-wr-triple-cards wr-anim');
            tiles.style.setProperty('--d', '260ms');
            const addTile = (val, lbl, cls) => {
              const t = el(tiles, 'div', `fgl-wr-stat-tile ${cls}`);
              const v = el(t, 'div', 'fgl-wr-stat-tile-val is-huge', '0');
              animateCounter(v, val, { duration: 900, delay: 320 });
              el(t, 'div', 'fgl-wr-stat-tile-lbl', lbl);
            };
            addTile(d.droppedInYear.length, 'брошено за год', 'is-rose');
            addTile(d.activeNowCount, 'в процессе сейчас', 'is-cyan');
            addTile(d.plannedAddedInYear.length, 'добавлено в планы', 'is-violet');

            if (d.antiTop.length) {
              const right = el(grid, 'div', 'fgl-wr-anti-panel wr-anim');
              right.style.setProperty('--d', '320ms');
              el(right, 'div', 'fgl-wr-anti-lbl', 'Не зашло в этом году');
              d.antiTop.slice(0, 3).forEach((it, idx) => {
                const row = el(right, 'div', 'fgl-wr-anti-row wr-anim');
                row.style.setProperty('--d', `${380 + idx * 80}ms`);
                row.addEventListener('click', () => openItemDetail(it));
                const ap = el(row, 'div', 'fgl-wr-anti-poster');
                renderCoverBox(ap, it);
                el(row, 'div', 'fgl-wr-anti-title', it.title);
                el(row, 'div', 'fgl-wr-anti-score', `★ ${fmtScore(it.myRating)}`);
              });
              el(right, 'div', 'fgl-wr-anti-note', 'В открытку для друзей этот блок не попадёт.');
            }
          },
        });
      }

      // Scene 8: Grand Finale — 3D Postcard Showcase + Export CTA
      list.push({
        id: 'summary',
        theme: 'summary',
        bgItem: d.topItems[0],
        render: (root) => {
          const grid = el(root, 'div', 'fgl-wr-spread is-summary');

          // Left: interactive 3D postcard preview
          const left = el(grid, 'div', 'fgl-wr-summary-left wr-anim');
          left.style.setProperty('--d', '120ms');
          const card = el(left, 'div', 'fgl-wr-postcard');
          attachTilt(card, 9);

          const ch = el(card, 'div', 'fgl-wr-pc-head');
          el(ch, 'div', 'fgl-wr-pc-kicker', `${cn} · ИТОГИ ${d.year}`);
          el(ch, 'div', 'fgl-wr-pc-arch', d.archetype.title);

          if (d.top3.length) {
            const tri = el(card, 'div', 'fgl-wr-pc-triptych');
            const ordered = d.top3.length === 3
              ? [
                { item: d.top3[1], rank: 2 },
                { item: d.top3[0], rank: 1 },
                { item: d.top3[2], rank: 3 },
              ]
              : d.top3.map((item, idx) => ({ item, rank: idx + 1 }));
            for (const slot of ordered) {
              const sEl = el(tri, 'div', `fgl-wr-pc-tri is-r${slot.rank}`);
              sEl.addEventListener('click', (e) => {
                e.stopPropagation();
                openItemDetail(slot.item);
              });
              renderCoverBox(sEl, slot.item);
              el(sEl, 'span', `fgl-wr-rank-chip is-sm is-r${slot.rank}`, `#${slot.rank}`);
            }
          }

          const cg = el(card, 'div', 'fgl-wr-pc-grid');
          for (const st of buildWrappedSummaryTiles(d)) {
            const c = el(cg, 'div', 'fgl-wr-pc-cell');
            el(c, 'div', 'fgl-wr-pc-cell-lbl', st.lbl);
            el(c, 'div', 'fgl-wr-pc-cell-val', st.val);
          }

          if (d.topItems.length) {
            const tl = el(card, 'div', 'fgl-wr-pc-top5');
            el(tl, 'div', 'fgl-wr-pc-top5-lbl', 'ТОП-5 ГОДА');
            d.topItems.forEach((it, idx) => {
              const r = el(tl, 'div', 'fgl-wr-pc-top5-row');
              el(r, 'span', 'fgl-wr-pc-top5-num', String(idx + 1));
              el(r, 'span', 'fgl-wr-pc-top5-title', it.title);
              el(r, 'span', 'fgl-wr-pc-top5-score', it.myRating !== null ? `★ ${fmtScore(it.myRating)}` : '');
            });
          }

          // Right: finale headline & CTA
          const right = el(grid, 'div', 'fgl-wr-summary-right');
          el(right, 'div', 'fgl-wr-eyebrow wr-anim is-left', `ИТОГИ ${d.year} ГОТОВЫ`).style.setProperty('--d', '80ms');
          el(right, 'h2', 'fgl-wr-hero-h1 wr-mask is-left', 'Отличный получился год').style.setProperty('--d', '160ms');
          const partsTxt = [`${d.totalTitles} ${pluralRu(d.totalTitles, ...d.cfg.shortPlural)}`];
          if (d.totalHours > 0 && d.cfg.timeLabel) partsTxt.push(`${formatTotalHours(d.totalHours)} ${d.cfg.timeLabel.replace(/^проведено /, '')}`);
          else if (d.totalEpisodes > 0) partsTxt.push(`${d.totalEpisodes} ${pluralRu(d.totalEpisodes, ...d.cfg.unitPlural)}`);
          const genreTail = d.topGenres[0]?.name ? ` и твой главный жанр — ${d.topGenres[0].name}` : '';
          const summaryTxt = `${partsTxt.join(', ')}${genreTail}. Попробуй покрутить открытку мышкой!`;
          el(right, 'p', 'fgl-wr-lead wr-anim is-left', summaryTxt).style.setProperty('--d', '260ms');

          const actions = el(right, 'div', 'fgl-wr-finale-actions wr-anim');
          actions.style.setProperty('--d', '360ms');
          const saveBtn = el(actions, 'button', 'fgl-btn is-primary fgl-wr-save-btn');
          saveBtn.type = 'button';
          iconSpan(saveBtn, 'download');
          const saveLbl = el(saveBtn, 'span', '', 'Сохранить открытку (PNG)');
          saveBtn.addEventListener('click', async () => {
            if (saveBtn.disabled) return;
            saveBtn.disabled = true;
            saveLbl.textContent = 'Сохраняю…';
            try {
              await this.exportWrappedCardPng(d);
            } finally {
              if (saveBtn.isConnected) {
                saveBtn.disabled = false;
                saveLbl.textContent = 'Сохранить открытку (PNG)';
              }
            }
          });

          const restartBtn = el(actions, 'button', 'fgl-btn fgl-wr-restart-btn');
          restartBtn.type = 'button';
          iconSpan(restartBtn, 'rotate-ccw');
          el(restartBtn, 'span', '', 'Смотреть сначала');
          restartBtn.addEventListener('click', () => goTo(0));

          const hint = el(right, 'div', 'fgl-wr-path-hint wr-anim', `PNG сохраняется в files/library-share/Итоги-${d.cfg.fileSlug}-${d.year}.png и копируется в буфер.`);
          hint.style.setProperty('--d', '460ms');
        },
      });

      return list;
    };

    const renderProgress = () => {
      progressEl.innerHTML = '';
      dotsEl.innerHTML = '';
      slides.forEach((s, idx) => {
        const seg = el(progressEl, 'button', `fgl-wr-seg${idx < slideIdx ? ' is-done' : ''}${idx === slideIdx ? ' is-active' : ''}`);
        seg.type = 'button';
        seg.title = CHAPTER_META[s.id] || `Слайд ${idx + 1}`;
        const fill = el(seg, 'span', 'fgl-wr-seg-fill');
        if (idx === slideIdx && autoPlay && slides.length > 1 && idx < slides.length - 1) {
          fill.style.animationDuration = `${AUTO_MS}ms`;
          fill.classList.add('is-filling');
        }
        seg.addEventListener('click', () => goTo(idx));

        const dot = el(dotsEl, 'button', `fgl-wr-dot${idx === slideIdx ? ' is-active' : ''}`);
        dot.type = 'button';
        dot.title = CHAPTER_META[s.id] || `Слайд ${idx + 1}`;
        dot.addEventListener('click', () => goTo(idx));
      });
    };

    const renderCurrentSlide = (dir = 1) => {
      const slide = slides[slideIdx];
      if (!slide) return;
      cancelSceneAnims();
      renderProgress();

      overlay.dataset.theme = slide.theme;
      fxState.theme = slide.theme;
      fxState.burst = 1.0;
      fxState.burstDir = dir;
      setAmbientForItem(slide.bgItem);

      const num = String(slideIdx + 1).padStart(2, '0');
      chapterEl.textContent = `${num} / ${CHAPTER_META[slide.id] || ''}`;
      counterEl.textContent = `${slideIdx + 1} / ${slides.length}`;
      prevBtn.disabled = slideIdx <= 0;
      nextBtn.disabled = slideIdx >= slides.length - 1;
      playBtn.style.display = slides.length > 1 ? '' : 'none';
      dotsEl.style.display = slides.length > 1 ? '' : 'none';

      // Outgoing scene transition
      const prevScene = sceneEl;
      if (prevScene) {
        clearTimeout(sceneRemoveTimer);
        prevScene.classList.remove('is-active', 'is-entering-next', 'is-entering-prev');
        prevScene.classList.add(dir >= 0 ? 'is-leaving-next' : 'is-leaving-prev');
        sceneRemoveTimer = setTimeout(() => prevScene.remove(), 480);
      }

      // Incoming scene mount + choreographed activation
      const nextScene = el(stage, 'div', `fgl-wr-scene is-scene-${slide.id} ${dir >= 0 ? 'is-entering-next' : 'is-entering-prev'}`);
      sceneEl = nextScene;
      slide.render(nextScene);

      requestAnimationFrame(() => {
        if (nextScene.isConnected && !destroyed) {
          nextScene.classList.add('is-active');
        }
      });

      scheduleAutoNext();
    };

    const rebuildDataAndRender = (dir = 1) => {
      data = computeWrappedData(this.index.items, { year: currentYear, categoryType: currentCategory });
      currentYear = data.year;
      brandText.textContent = `${getCatName(currentCategory)} · ${currentYear}`;
      syncCategoryUi();

      yearSelect.innerHTML = '';
      for (const y of data.availableYears) {
        const opt = el(yearSelect, 'option', '', y);
        opt.value = y;
        if (y === currentYear) opt.selected = true;
      }

      slides = buildSlides(data);
      slideIdx = Math.min(slideIdx, Math.max(0, slides.length - 1));
      renderCurrentSlide(dir);
    };

    const wrappedKeyHandler = (e) => {
      if (destroyed || !overlay.isConnected) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.closeOverlay();
        return;
      }
      const tag = document.activeElement?.tagName || '';
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        go(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        go(-1);
      } else if (e.key === ' ' && tag !== 'BUTTON' && tag !== 'A') {
        e.preventDefault();
        e.stopPropagation();
        go(1);
      } else if (e.key.toLowerCase() === 'p' || e.key.toLowerCase() === 'з') {
        e.preventDefault();
        e.stopPropagation();
        toggleAutoPlay();
      } else if (/^[1-9]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        if (idx < slides.length) {
          e.preventDefault();
          e.stopPropagation();
          goTo(idx);
        }
      }
    };

    const onWheel = (e) => {
      if (destroyed || wheelLock || Math.abs(e.deltaY) < 28) return;
      const scroller = e.target.closest?.('.fgl-wr-scene');
      if (scroller && scroller.scrollHeight > scroller.clientHeight + 4) {
        if ((e.deltaY > 0 && scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 4) ||
            (e.deltaY < 0 && scroller.scrollTop > 4)) {
          return;
        }
      }
      wheelLock = true;
      go(e.deltaY > 0 ? 1 : -1);
      setTimeout(() => { wheelLock = false; }, 560);
    };

    window.addEventListener('keydown', wrappedKeyHandler, true);
    overlay.addEventListener('wheel', onWheel, { passive: true });
    overlay.focus?.({ preventScroll: true });

    this.overlayCleanup = () => {
      destroyed = true;
      cancelAnimationFrame(fxRafId);
      cancelSceneAnims();
      clearTimeout(autoTimer);
      clearTimeout(sceneRemoveTimer);
      window.removeEventListener('keydown', wrappedKeyHandler, true);
      window.removeEventListener('resize', resizeFx);
      window.removeEventListener('mousemove', onMouseMove);
      overlay.removeEventListener('wheel', onWheel);
    };

    rebuildDataAndRender(1);
  }

  async exportWrappedCardPng(data) {
    const W = 1080;
    const H = 1350;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D недоступен');

    const roundRectPath = (x, y, w, h, r) => {
      const rr = Math.min(r, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + rr, y);
      ctx.arcTo(x + w, y, x + w, y + h, rr);
      ctx.arcTo(x + w, y + h, x, y + h, rr);
      ctx.arcTo(x, y + h, x, y, rr);
      ctx.arcTo(x, y, x + w, y, rr);
      ctx.closePath();
    };

    const drawWrappedText = (text, x, y, maxWidth, lineHeight, maxLines, align = 'left') => {
      ctx.textAlign = align;
      const words = String(text || '').split(/\s+/).filter(Boolean);
      const lines = [];
      let cur = '';
      for (const word of words) {
        const test = cur ? `${cur} ${word}` : word;
        if (ctx.measureText(test).width <= maxWidth) {
          cur = test;
        } else {
          if (cur) lines.push(cur);
          cur = word;
          if (lines.length === maxLines - 1) break;
        }
      }
      if (cur && lines.length < maxLines) lines.push(cur);
      const usedWords = lines.join(' ').split(/\s+/).length;
      if (usedWords < words.length && lines.length) {
        let last = lines[lines.length - 1];
        while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
          last = last.slice(0, -1);
        }
        lines[lines.length - 1] = `${last}…`;
      }
      lines.forEach((line, idx) => {
        ctx.fillText(line, x, y + idx * lineHeight);
      });
    };

    const truncateText = (text, maxWidth) => {
      const s = String(text || '');
      if (ctx.measureText(s).width <= maxWidth) return s;
      let out = s;
      while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
        out = out.slice(0, -1);
      }
      return `${out}…`;
    };

    const loadCoverBitmap = async (item) => {
      if (!item?.coverUrl || !/^app:\/\//i.test(item.coverUrl)) return null;
      try {
        const res = await fetch(item.coverUrl);
        if (!res.ok) return null;
        const blob = await res.blob();
        return await createImageBitmap(blob);
      } catch {
        return null;
      }
    };

    // Background gradient
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#0b0e1a');
    bg.addColorStop(0.5, '#18122b');
    bg.addColorStop(1, '#0d1729');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Ambient glowing orbs
    const addOrb = (cx, cy, r, color) => {
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, color);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    };
    addOrb(200, 180, 480, 'rgba(168, 85, 247, 0.32)');
    addOrb(900, 340, 460, 'rgba(56, 189, 248, 0.24)');
    addOrb(540, 1180, 520, 'rgba(236, 72, 153, 0.16)');

    // Subtle inner frame
    roundRectPath(36, 36, W - 72, H - 72, 40);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
    ctx.lineWidth = 2;
    ctx.stroke();

    const fontFam = 'Inter, "Segoe UI", system-ui, sans-serif';
    const catObj = this.index.categories.find((c) => c.typeValue === data.categoryType);
    const catName = (catObj?.name || 'Аниме').toUpperCase();

    // Header pill
    ctx.font = `700 24px ${fontFam}`;
    const pillText = `${catName} · ИТОГИ ${data.year}`;
    const pillW = ctx.measureText(pillText).width + 56;
    roundRectPath((W - pillW) / 2, 78, pillW, 48, 24);
    ctx.fillStyle = 'rgba(168, 85, 247, 0.22)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(192, 132, 252, 0.45)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#e9d5ff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(pillText, W / 2, 103);

    // Archetype title & subtitle
    ctx.font = `800 54px ${fontFam}`;
    ctx.fillStyle = '#f8fafc';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(truncateText(data.archetype.title, W - 140), W / 2, 198);

    ctx.font = `500 24px ${fontFam}`;
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(truncateText(data.archetype.subtitle, W - 160), W / 2, 240);

    // Top 3 posters
    const tri = data.top3 || [];
    const bitmaps = await Promise.all(tri.map((it) => loadCoverBitmap(it)));
    const slots = tri.length === 3
      ? [
        { item: tri[1], bmp: bitmaps[1], rank: 2, x: 112, y: 316, w: 238, h: 344 },
        { item: tri[0], bmp: bitmaps[0], rank: 1, x: 386, y: 278, w: 308, h: 438 },
        { item: tri[2], bmp: bitmaps[2], rank: 3, x: 730, y: 316, w: 238, h: 344 },
      ]
      : tri.map((item, idx) => {
        const w = 264;
        const h = 380;
        const gap = 36;
        const totalW = tri.length * w + (tri.length - 1) * gap;
        const startX = (W - totalW) / 2;
        return { item, bmp: bitmaps[idx], rank: idx + 1, x: startX + idx * (w + gap), y: 298, w, h };
      });

    for (const s of slots) {
      ctx.save();
      ctx.shadowColor = s.rank === 1 ? 'rgba(56, 189, 248, 0.35)' : 'rgba(0, 0, 0, 0.5)';
      ctx.shadowBlur = s.rank === 1 ? 36 : 24;
      ctx.shadowOffsetY = 14;
      roundRectPath(s.x, s.y, s.w, s.h, 22);
      ctx.fillStyle = '#191f35';
      ctx.fill();
      ctx.restore();

      ctx.save();
      roundRectPath(s.x, s.y, s.w, s.h, 22);
      ctx.clip();
      if (s.bmp) {
        const scale = Math.max(s.w / s.bmp.width, s.h / s.bmp.height);
        const dw = s.bmp.width * scale;
        const dh = s.bmp.height * scale;
        ctx.drawImage(s.bmp, s.x + (s.w - dw) / 2, s.y + (s.h - dh) / 2, dw, dh);
        if (typeof s.bmp.close === 'function') s.bmp.close();
      } else {
        const fg = ctx.createLinearGradient(s.x, s.y, s.x + s.w, s.y + s.h);
        fg.addColorStop(0, '#312e81');
        fg.addColorStop(1, '#1e293b');
        ctx.fillStyle = fg;
        ctx.fillRect(s.x, s.y, s.w, s.h);
        ctx.font = `700 22px ${fontFam}`;
        ctx.fillStyle = '#e2e8f0';
        ctx.textBaseline = 'top';
        drawWrappedText(s.item.title, s.x + s.w / 2, s.y + s.h / 2 - 28, s.w - 32, 28, 3, 'center');
      }
      ctx.restore();

      roundRectPath(s.x, s.y, s.w, s.h, 22);
      ctx.strokeStyle = s.rank === 1 ? 'rgba(56, 189, 248, 0.8)' : 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = s.rank === 1 ? 4 : 2;
      ctx.stroke();

      // Rank pill
      roundRectPath(s.x + 14, s.y + 14, 58, 34, 17);
      ctx.fillStyle = s.rank === 1 ? '#38bdf8' : 'rgba(10, 12, 20, 0.82)';
      ctx.fill();
      ctx.font = `800 20px ${fontFam}`;
      ctx.fillStyle = s.rank === 1 ? '#07111f' : '#f8fafc';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`#${s.rank}`, s.x + 43, s.y + 32);

      // Score pill
      if (s.item.myRating !== null) {
        const scTxt = `★ ${Number.isInteger(s.item.myRating) ? s.item.myRating : s.item.myRating.toFixed(1)}`;
        ctx.font = `700 18px ${fontFam}`;
        const sw = ctx.measureText(scTxt).width + 24;
        roundRectPath(s.x + s.w - sw - 14, s.y + s.h - 46, sw, 32, 16);
        ctx.fillStyle = 'rgba(10, 12, 20, 0.82)';
        ctx.fill();
        ctx.fillStyle = '#fde68a';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(scTxt, s.x + s.w - sw / 2 - 14, s.y + s.h - 29);
      }
    }

    // 4 stat tiles (2x2)
    const tileY = 758;
    const tileW = 468;
    const tileH = 104;
    const tileGap = 24;
    const tileX0 = (W - (tileW * 2 + tileGap)) / 2;
    const stats = buildWrappedSummaryTiles(data);
    stats.forEach((st, idx) => {
      const tx = tileX0 + (idx % 2) * (tileW + tileGap);
      const ty = tileY + Math.floor(idx / 2) * (tileH + 18);
      roundRectPath(tx, ty, tileW, tileH, 22);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.055)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.font = `700 17px ${fontFam}`;
      ctx.fillStyle = st.accent;
      ctx.fillText(st.lbl, tx + 26, ty + 38);

      ctx.font = `800 30px ${fontFam}`;
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(truncateText(st.val, tileW - 52), tx + 26, ty + 78);
    });

    // Top-5 list
    const listX = tileX0;
    const listY = 1004;
    const listW = tileW * 2 + tileGap;
    roundRectPath(listX, listY, listW, 258, 24);
    ctx.fillStyle = 'rgba(10, 12, 20, 0.48)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `700 17px ${fontFam}`;
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('ТОП-5 ГОДА', listX + 28, listY + 38);

    data.topItems.slice(0, 5).forEach((it, idx) => {
      const ry = listY + 76 + idx * 38;
      ctx.font = `800 22px ${fontFam}`;
      ctx.fillStyle = idx === 0 ? '#38bdf8' : '#a855f7';
      ctx.textAlign = 'left';
      ctx.fillText(String(idx + 1), listX + 28, ry);

      ctx.font = `600 22px ${fontFam}`;
      ctx.fillStyle = '#f1f5f9';
      ctx.fillText(truncateText(it.title, listW - 170), listX + 64, ry);

      if (it.myRating !== null) {
        const sc = `★ ${Number.isInteger(it.myRating) ? it.myRating : it.myRating.toFixed(1)}`;
        ctx.font = `700 21px ${fontFam}`;
        ctx.fillStyle = '#fde68a';
        ctx.textAlign = 'right';
        ctx.fillText(sc, listX + listW - 28, ry);
      }
    });

    // Watermark
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `600 19px ${fontFam}`;
    ctx.fillStyle = 'rgba(203, 213, 225, 0.55)';
    ctx.fillText(`FgLibrary · ${data.year}`, W / 2, H - 56);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) {
      new Notice('Не удалось сформировать PNG-открытку.');
      return null;
    }

    const folder = 'files/library-share';
    try {
      await this.app.vault.createFolder(folder);
    } catch {
      // folder already exists
    }
    const fileSlug = data.cfg?.fileSlug || WRAPPED_CATEGORY_CONFIG[data.categoryType]?.fileSlug || 'Медиатека';
    const outPath = `${folder}/Итоги-${fileSlug}-${data.year}.png`;
    const buf = await blob.arrayBuffer();
    await this.app.vault.adapter.writeBinary(outPath, buf);

    let copied = false;
    try {
      if (navigator?.clipboard?.write && typeof ClipboardItem !== 'undefined') {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        copied = true;
      }
    } catch {
      // clipboard image copy may be unavailable in some environments
    }

    new Notice(copied
      ? `Открытка сохранена в ${outPath} и скопирована в буфер.`
      : `Открытка сохранена в ${outPath}.`);
    return outPath;
  }

  openLightbox(url) {
    const lb = el(this.rootEl, 'div', 'fgl-overlay');
    lb.style.zIndex = '80';
    const img = el(lb, 'img', 'fgl-lightbox-img');
    img.src = url;
    lb.addEventListener('click', () => lb.remove());
  }

  openPromptModal(title, placeholder, initial, onConfirm) {
    const ov = el(this.rootEl, 'div', 'fgl-overlay');
    ov.style.zIndex = '75';
    ov.addEventListener('click', (e) => {
      if (e.target === ov) ov.remove();
    });
    const box = el(ov, 'div', 'fgl-prompt-box');
    el(box, 'h3', 'fgl-panel-title', title).style.margin = '0';
    const inp = el(box, 'input', 'fgl-filter-input');
    inp.style.width = '100%';
    inp.placeholder = placeholder;
    inp.value = initial;
    const row = el(box, 'div');
    row.style.cssText = 'display:flex;justify-content:flex-end;gap:8px;';
    const cancel = el(row, 'button', 'fgl-btn', 'Отмена');
    const ok = el(row, 'button', 'fgl-btn is-primary', 'Сохранить');
    const submit = async () => {
      const val = inp.value;
      ov.remove();
      await onConfirm(val);
    };
    cancel.addEventListener('click', () => ov.remove());
    ok.addEventListener('click', submit);
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') submit();
      if (e.key === 'Escape') ov.remove();
    });
    setTimeout(() => inp.focus(), 20);
  }
}

class FgLibrarySettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl('h2', { text: 'FgLibrary — настройки медиатеки' });
    containerEl.createEl('p', {
      text: 'Плагин полностью автономен и хранит список категорий и пути в собственном data.json.',
      cls: 'setting-item-description',
    });

    new Setting(containerEl)
      .setName('Папка библиотеки')
      .setDesc('Базовая папка хранилища, где находятся разделы и папка обложек Covers.')
      .addText((text) =>
        text
          .setPlaceholder('Библиотека')
          .setValue(this.plugin.settings.libraryFolder || 'Библиотека')
          .onChange(async (value) => {
            this.plugin.settings.libraryFolder = value.trim().replace(/\/+$/, '') || 'Библиотека';
            await this.plugin.saveSettings();
            await this.plugin.reloadIndexAndViews();
          })
      );

    new Setting(containerEl)
      .setName('Свойство обложки')
      .setDesc('Имя поля frontmatter, куда записывается ссылка на обложку.')
      .addText((text) =>
        text
          .setPlaceholder('Cover')
          .setValue(this.plugin.settings.coverProperty || 'Cover')
          .onChange(async (value) => {
            this.plugin.settings.coverProperty = value.trim() || 'Cover';
            await this.plugin.saveSettings();
            await this.plugin.reloadIndexAndViews();
          })
      );

    new Setting(containerEl)
      .setName('Сохранять обложки локально')
      .setDesc('Скачивать постеры в папку Covers и записывать wiki-ссылку вместо внешнего URL.')
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.localCovers !== false)
          .onChange(async (value) => {
            this.plugin.settings.localCovers = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName('Автопоиск ссылок и рейтингов в фоне')
      .setDesc('Автоматически дописывать ссылки на Кинопоиск, Shikimori и Steam, а также подтягивать оценки MAL/Shikimori, Steam и Metacritic.')
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.autoEnrichLinks !== false)
          .onChange(async (value) => {
            this.plugin.settings.autoEnrichLinks = value;
            await this.plugin.saveSettings();
          })
      );

    containerEl.createEl('h3', { text: 'Категории' });
    const listWrap = containerEl.createDiv({ cls: 'fgl-settings-cats' });

    const header = listWrap.createDiv({ cls: 'fgl-settings-cat-row is-header' });
    header.createSpan({ text: 'Название' });
    header.createSpan({ text: 'Type' });
    header.createSpan({ text: 'Папка' });
    header.createSpan({ text: 'Источник' });
    header.createSpan({ text: '' });

    const cats = this.plugin.settings.categories;
    const persistCats = async () => {
      await this.plugin.saveSettings();
      await this.plugin.reloadIndexAndViews();
    };

    cats.forEach((cat, idx) => {
      const row = listWrap.createDiv({ cls: 'fgl-settings-cat-row' });

      const nameInp = row.createEl('input', { type: 'text', value: cat.name || '' });
      nameInp.placeholder = 'Название';
      nameInp.addEventListener('change', async () => {
        cat.name = nameInp.value.trim();
        await persistCats();
      });

      const typeInp = row.createEl('input', { type: 'text', value: cat.typeValue || '' });
      typeInp.placeholder = 'Movie';
      typeInp.addEventListener('change', async () => {
        cat.typeValue = typeInp.value.trim();
        await persistCats();
      });

      const folderInp = row.createEl('input', { type: 'text', value: cat.folder || '' });
      folderInp.placeholder = 'Библиотека/Movies';
      folderInp.addEventListener('change', async () => {
        cat.folder = folderInp.value.trim().replace(/\/+$/, '');
        await persistCats();
      });

      const srcSel = row.createEl('select');
      for (const [val, label] of CONTENT_TYPE_OPTIONS) {
        const opt = srcSel.createEl('option', { value: val, text: label });
        if ((cat.contentType || 'manual') === val) opt.selected = true;
      }
      srcSel.addEventListener('change', async () => {
        cat.contentType = srcSel.value;
        await persistCats();
      });

      const delBtn = row.createEl('button', { text: '✕', attr: { title: 'Удалить категорию' } });
      delBtn.addEventListener('click', async () => {
        this.plugin.settings.categories.splice(idx, 1);
        await persistCats();
        this.display();
      });
    });

    const actions = containerEl.createDiv({ cls: 'fgl-settings-actions' });
    const addBtn = actions.createEl('button', { text: '+ Добавить категорию', cls: 'mod-cta' });
    addBtn.addEventListener('click', async () => {
      const base = this.plugin.settings.libraryFolder || 'Библиотека';
      this.plugin.settings.categories.push({
        name: 'Новая категория',
        typeValue: 'Custom',
        folder: `${base}/Custom`,
        contentType: 'manual',
      });
      await persistCats();
      this.display();
    });

    const resetBtn = actions.createEl('button', { text: 'Сбросить по умолчанию' });
    resetBtn.addEventListener('click', async () => {
      this.plugin.settings.libraryFolder = 'Библиотека';
      this.plugin.settings.coverProperty = 'Cover';
      this.plugin.settings.localCovers = true;
      this.plugin.settings.categories = cloneCategories(DEFAULT_CATEGORIES);
      await persistCats();
      this.display();
      new Notice('Категории и пути сброшены по умолчанию');
    });
  }
}

const WIKIDATA_API = 'https://www.wikidata.org/w/api.php';

function urlHost(value) {
  try { return new URL(value).hostname.replace(/^www\./, ''); }
  catch { return ''; }
}

function linksOfFm(fm) {
  const value = fm?.['Project Links'];
  return value == null ? [] : typeof value === 'string' ? [value] : Array.isArray(value) ? value : null;
}

function hasLinkSite(links, site) {
  return links.some((url) => urlHost(url) === site || (site === 'shikimori.io' && urlHost(url) === 'shikimori.one'));
}

function claimValues(entity, property) {
  return [...new Set((entity?.claims?.[property] || [])
    .filter((c) => c.rank !== 'deprecated')
    .map((c) => c.mainsnak?.datavalue?.value)
    .filter((v) => typeof v === 'string'))];
}

function normGameTitle(value) {
  return String(value ?? '').toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/[^a-z0-9а-яё]+/g, ' ')
    .trim();
}

function formatReviewCount(n) {
  const num = Number(n);
  if (!Number.isFinite(num) || num <= 0) return '';
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (num >= 100_000) return `${Math.round(num / 1000)}K`;
  if (num >= 1000) return `${(num / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.round(num));
}

function autoLinkPlanFor(fm) {
  if (!fm || typeof fm !== 'object') return null;
  const source = String(fm.Source || '');
  const id = String(fm['Source ID'] || '');
  const url = String(fm.URL || '');
  const steam = /^steam:(\d+)$/.exec(id)?.[1]
    || (urlHost(url) === 'store.steampowered.com' && /\/app\/(\d+)(?:\/|$)/.exec(new URL(url).pathname)?.[1]);
  const game = ['games', 'steam', 'rawg'].includes(source) || /^Game( \d+)?$/.test(fm.Type);
  if (steam && game) return { kind: 'steam', id: steam, site: 'store.steampowered.com' };
  if (/^tt\d+$/.test(id) && (source === 'omdb' || source === 'cinemeta' || /^(Movie|Series)( \d+)?$/.test(fm.Type))) {
    return { kind: 'movie', id, site: 'kinopoisk.ru', series: /^Series( \d+)?$/.test(fm.Type) };
  }
  const mangaId = /^manga:(\d+)$/.exec(id)?.[1];
  if (mangaId && (source === 'comics' || source === 'anilist' || source === 'shikimori' || /^Comic( \d+)?$/.test(fm.Type))) {
    return { kind: source === 'shikimori' ? 'shiki-manga' : 'anilist-manga', id: mangaId, site: 'shikimori.io' };
  }
  if ((source === 'anilist' || source === 'shikimori') && /^(?:mal:)?\d+$/.test(id)) {
    return {
      kind: id.startsWith('mal:') || source === 'shikimori' ? 'mal' : 'anilist',
      id: id.replace(/^mal:/, ''),
      site: 'shikimori.io',
    };
  }
  if (source === 'games' && /^Q\d+$/.test(id)) return { kind: 'wikigame', id, site: 'store.steampowered.com' };
  return null;
}

function extractSteamIdFromFm(fm) {
  const sid = String(fm?.['Source ID'] || '');
  const m1 = /^steam:(\d+)$/.exec(sid);
  if (m1) return m1[1];
  const urls = [fm?.URL, ...(linksOfFm(fm) || [])].filter(Boolean);
  for (const u of urls) {
    const m2 = /store\.steampowered\.com\/app\/(\d+)/.exec(String(u));
    if (m2) return m2[1];
  }
  return null;
}

function extractMalRefFromFm(fm) {
  if (!fm || typeof fm !== 'object') return null;
  const urls = [fm.URL, ...(linksOfFm(fm) || [])].filter(Boolean);
  for (const u of urls) {
    const m = /shikimori\.(?:io|one)\/animes\/[a-z]*(\d+)/.exec(String(u));
    if (m) return { kind: 'mal', id: Number(m[1]) };
  }
  const id = String(fm['Source ID'] || '');
  if (/^mal:(\d+)$/.test(id)) return { kind: 'mal', id: Number(id.slice(4)) };
  if (fm.Source === 'shikimori' && /^\d+$/.test(id)) return { kind: 'mal', id: Number(id) };
  if (fm.Source === 'anilist' && /^\d+$/.test(id)) return { kind: 'anilist', id: Number(id) };
  return null;
}

class AutoLinksManager {
  constructor(app, plugin) {
    this.app = app;
    this.plugin = plugin;
    this.stopped = false;
    this.attempted = new Set();
    this.ratingAttempted = new Set();
    this.tail = Promise.resolve();
  }

  stop() {
    this.stopped = true;
  }

  isManagedFile(file) {
    return file instanceof TFile
      && file.extension === 'md'
      && Boolean(this.plugin.index?.getCategoryForPath(file.path));
  }

  async json(url, options = {}) {
    const response = await requestUrl({ url, ...options, throw: false });
    if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
    return response.json;
  }

  async wiki(params) {
    return this.json(WIKIDATA_API + '?' + new URLSearchParams({ ...params, format: 'json', origin: '*' }), {
      headers: { 'Api-User-Agent': 'FgLibrary/1.0 (Obsidian personal media library)' },
    });
  }

  async resolveLink(plan) {
    if (plan.kind === 'steam') return `https://store.steampowered.com/app/${plan.id}/`;
    if (plan.kind === 'movie' || plan.kind === 'wikigame') {
      let item = plan.id;
      if (plan.kind === 'movie') {
        const search = await this.wiki({ action: 'query', list: 'search', srsearch: `haswbstatement:P345=${plan.id}`, srlimit: '2', srnamespace: '0' });
        const hits = search.query?.search || [];
        if (hits.length !== 1 || !/^Q\d+$/.test(hits[0].title)) return null;
        item = hits[0].title;
      }
      const data = await this.wiki({ action: 'wbgetentities', ids: item, props: 'claims' });
      const entity = data.entities?.[item];
      if (plan.kind === 'movie' && !claimValues(entity, 'P345').includes(plan.id)) return null;
      const ids = claimValues(entity, plan.kind === 'movie' ? 'P2603' : 'P1733');
      if (ids.length !== 1 || !/^\d+$/.test(ids[0])) return null;
      return plan.kind === 'movie'
        ? `https://www.kinopoisk.ru/${plan.series ? 'series' : 'film'}/${ids[0]}/`
        : `https://store.steampowered.com/app/${ids[0]}/`;
    }
    const isManga = plan.kind === 'anilist-manga' || plan.kind === 'shiki-manga';
    let mal = Number(plan.id);
    if (plan.kind === 'anilist' || plan.kind === 'anilist-manga') {
      const mediaType = isManga ? 'MANGA' : 'ANIME';
      const data = await this.json('https://graphql.anilist.co', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: `query ($id: Int) { Media(id: $id, type: ${mediaType}) { id idMal } }`, variables: { id: mal } }),
      });
      if (data.data?.Media?.id !== mal) return null;
      mal = data.data.Media.idMal;
    }
    if (!Number.isSafeInteger(mal) || mal <= 0) return null;
    const segment = isManga ? 'mangas' : 'animes';
    const item = await this.json(`https://shikimori.io/api/${segment}/${mal}`, {
      headers: { 'User-Agent': 'FgLibrary/1.0' },
    });
    if (item.id !== mal || typeof item.url !== 'string'
      || !new RegExp(`^/${segment}/[a-z]*${mal}(?:-|$)`).test(item.url)) return null;
    const url = new URL(item.url, 'https://shikimori.io');
    return url.origin === 'https://shikimori.io' ? url.href : null;
  }

  async fetchAndSaveRating(file, fm) {
    if (fm.Type === 'Anime') {
      const ref = extractMalRefFromFm(fm);
      if (!ref) return null;
      let mal = ref.id;
      if (ref.kind === 'anilist') {
        const data = await this.json('https://graphql.anilist.co', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: 'query ($id: Int) { Media(id: $id, type: ANIME) { id idMal } }', variables: { id: mal } }),
        });
        mal = data.data?.Media?.idMal;
      }
      if (!Number.isSafeInteger(mal) || mal <= 0) return null;
      const anime = await this.json(`https://shikimori.io/api/animes/${mal}`, {
        headers: { 'User-Agent': 'FgLibrary/1.0' },
      });
      const score = Number(anime?.score);
      if (!Number.isFinite(score) || score <= 0) return null;
      const rounded = Math.round(score * 100) / 100;
      if (this.stopped || this.app.vault.getAbstractFileByPath(file.path) !== file) return null;
      await this.app.fileManager.processFrontMatter(file, (current) => {
        if (current['Rating MAL'] == null && current['Rating Shikimori'] == null) {
          current['Rating MAL'] = rounded;
        }
      });
      return `MAL ${rounded}`;
    }
    if (fm.Type === 'Game') {
      const steamId = extractSteamIdFromFm(fm);
      if (steamId) {
        try {
          const input = JSON.stringify({
            ids: [{ appid: Number(steamId) }],
            context: { language: 'english', country_code: 'US' },
            data_request: { include_reviews: true },
          });
          const res = await this.json(
            `https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(input)}`
          );
          const rev = res?.response?.store_items?.[0]?.reviews;
          const summary = rev?.summary_filtered || rev?.summary_unfiltered;
          const total = Number(summary?.review_count || 0);
          const pct = Number(summary?.percent_positive || 0);
          if (total > 0 && Number.isFinite(pct)) {
            if (this.stopped || this.app.vault.getAbstractFileByPath(file.path) !== file) return null;
            await this.app.fileManager.processFrontMatter(file, (current) => {
              current['Steam Positive'] = Math.round(pct);
              current['Steam Reviews'] = total;
            });
            return `Steam ${Math.round(pct)}% (${formatReviewCount(total)})`;
          }
        } catch (error) {
          console.warn('fg-library: Steam review fetch failed, falling back to Metacritic', file.path, error);
        }
      }
      const name = String(fm.Name || file.basename).trim();
      if (!name) return null;
      const search = await this.json(
        `https://backend.metacritic.com/finder/metacritic/search/${encodeURIComponent(name)}/web?offset=0&limit=6&mcoTypeId=13`
      );
      const items = search?.data?.items || [];
      const qn = normGameTitle(name);
      const year = fm.Year ? Number(fm.Year) : null;
      const exact = items.filter((it) => normGameTitle(it.title) === qn);
      const chosen = exact.length
        ? (exact.find((it) => year && String(it.releaseDate || '').startsWith(String(year))) || exact[0])
        : null;
      if (!chosen?.slug) return null;
      const stats = await this.json(`https://backend.metacritic.com/reviews/metacritic/user/games/${chosen.slug}/stats/web`);
      const item = stats?.data?.item;
      const score = Number(item?.score);
      const reviews = Number(item?.reviewCount || 0);
      if (!Number.isFinite(score) || score <= 0 || reviews <= 0) return null;
      const rounded = Math.round(score * 10) / 10;
      if (this.stopped || this.app.vault.getAbstractFileByPath(file.path) !== file) return null;
      await this.app.fileManager.processFrontMatter(file, (current) => {
        if (current['Rating MC Users'] == null) current['Rating MC Users'] = rounded;
      });
      return `MC Users ${rounded.toFixed(1)}`;
    }
    return null;
  }

  enqueue(file) {
    if (this.stopped || this.plugin.settings.autoEnrichLinks === false || !this.isManagedFile(file)) return;
    const fm = this.app.metadataCache.getFileCache(file)?.frontmatter;
    const plan = fm && autoLinkPlanFor(fm);
    const links = fm && linksOfFm(fm);
    if (!plan || !links || hasLinkSite(links, plan.site)) return;
    const key = JSON.stringify([file.path, plan]);
    if (this.attempted.has(key)) return;
    this.attempted.add(key);
    this.tail = this.tail.then(async () => {
      if (this.stopped || this.plugin.settings.autoEnrichLinks === false) return;
      try {
        const url = await this.resolveLink(plan);
        if (!url || this.stopped || this.app.vault.getAbstractFileByPath(file.path) !== file) return;
        await this.app.fileManager.processFrontMatter(file, (current) => {
          if (JSON.stringify(autoLinkPlanFor(current)) !== JSON.stringify(plan)) return;
          const now = linksOfFm(current);
          if (now && !hasLinkSite(now, plan.site)) current['Project Links'] = [...now, url];
        });
      } catch (error) {
        console.warn('fg-library: auto link search failed', file.path, error);
      }
      if (plan.kind !== 'steam') {
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
    });
  }

  enqueueRating(file) {
    if (this.stopped || this.plugin.settings.autoEnrichLinks === false || !this.isManagedFile(file)) return;
    const fm = this.app.metadataCache.getFileCache(file)?.frontmatter;
    if (!fm) return;
    const needAnime = fm.Type === 'Anime' && fm['Rating MAL'] == null && fm['Rating Shikimori'] == null && Boolean(extractMalRefFromFm(fm));
    const hasSteam = fm['Steam Positive'] != null && Number(fm['Steam Reviews']) > 0;
    const needGame = fm.Type === 'Game' && !hasSteam && fm['Rating MC Users'] == null && (Boolean(extractSteamIdFromFm(fm)) || Boolean(String(fm.Name || '').trim()));
    if (!needAnime && !needGame) return;
    if (this.ratingAttempted.has(file.path)) return;
    this.ratingAttempted.add(file.path);
    this.tail = this.tail.then(async () => {
      if (this.stopped || this.plugin.settings.autoEnrichLinks === false) return;
      try {
        await this.fetchAndSaveRating(file, fm);
      } catch (error) {
        console.warn('fg-library: auto rating fetch failed', file.path, error);
      }
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
  }

  async retryCurrentCard() {
    let file = this.app.workspace.getActiveFile();
    if (!file || file.extension !== 'md') {
      const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0];
      const openPath = leaf?.view instanceof FgLibraryView ? leaf.view.openDetailItemPath : null;
      const candidate = openPath ? this.app.vault.getAbstractFileByPath(openPath) : null;
      if (candidate instanceof TFile && candidate.extension === 'md') file = candidate;
    }
    if (!file || file.extension !== 'md') {
      new Notice('Открой карточку в медиатеке или заметку для поиска ссылки.');
      return;
    }
    const fm = this.app.metadataCache.getFileCache(file)?.frontmatter;
    if (!fm) {
      new Notice('Для этой карточки автоматический поиск не применим.');
      return;
    }
    const notices = [];
    const plan = autoLinkPlanFor(fm);
    const links = linksOfFm(fm);
    if (plan && links && !hasLinkSite(links, plan.site)) {
      this.attempted.delete(JSON.stringify([file.path, plan]));
      try {
        const url = await this.resolveLink(plan);
        if (url && !this.stopped && this.app.vault.getAbstractFileByPath(file.path) === file) {
          await this.app.fileManager.processFrontMatter(file, (current) => {
            if (JSON.stringify(autoLinkPlanFor(current)) !== JSON.stringify(plan)) return;
            const now = linksOfFm(current);
            if (now && !hasLinkSite(now, plan.site)) current['Project Links'] = [...now, url];
          });
          notices.push('ссылка добавлена');
        } else {
          notices.push('ссылка не найдена');
        }
      } catch (error) {
        console.warn('fg-library: manual link retry failed', file.path, error);
        notices.push('ошибка сети при поиске ссылки');
      }
    }
    const needGameRating = fm.Type === 'Game' && !(fm['Steam Positive'] != null && Number(fm['Steam Reviews']) > 0) && fm['Rating MC Users'] == null;
    if ((fm.Type === 'Anime' && fm['Rating MAL'] == null && fm['Rating Shikimori'] == null) || needGameRating) {
      this.ratingAttempted.delete(file.path);
      try {
        const added = await this.fetchAndSaveRating(file, fm);
        if (added) notices.push(`оценка ${added}`);
        else notices.push('оценка не найдена');
      } catch (error) {
        console.warn('fg-library: manual rating retry failed', file.path, error);
        notices.push('ошибка при поиске оценки');
      }
    }
    if (!notices.length) {
      new Notice('Ссылка и оценка для этой карточки уже заполнены.');
    } else {
      new Notice(`Готово: ${notices.join(', ')}.`);
    }
  }
}

class FgLibraryPlugin extends Plugin {
  async onload() {
    const loaded = (await this.loadData()) || {};
    let needsSave = false;
    this.settings = {
      libraryFolder: typeof loaded.libraryFolder === 'string' && loaded.libraryFolder.trim()
        ? loaded.libraryFolder.trim().replace(/\/+$/, '')
        : (needsSave = true, DEFAULT_SETTINGS.libraryFolder),
      coverProperty: typeof loaded.coverProperty === 'string' && loaded.coverProperty.trim()
        ? loaded.coverProperty.trim()
        : (needsSave = true, DEFAULT_SETTINGS.coverProperty),
      localCovers: typeof loaded.localCovers === 'boolean'
        ? loaded.localCovers
        : (needsSave = true, DEFAULT_SETTINGS.localCovers),
      autoEnrichLinks: typeof loaded.autoEnrichLinks === 'boolean'
        ? loaded.autoEnrichLinks
        : (needsSave = true, DEFAULT_SETTINGS.autoEnrichLinks),
      categories: Array.isArray(loaded.categories) && loaded.categories.length > 0
        ? cloneCategories(loaded.categories)
        : (needsSave = true, cloneCategories(DEFAULT_CATEGORIES)),
      customCollections: Array.isArray(loaded.customCollections) ? loaded.customCollections : [],
      universes: Array.isArray(loaded.universes) ? loaded.universes : [],
      gridCols: Number.isInteger(loaded.gridCols) ? loaded.gridCols : DEFAULT_SETTINGS.gridCols,
    };
    if (needsSave) {
      await this.saveSettings();
    }

    this.index = new LibraryIndex(this.app, this);
    this.autoLinks = new AutoLinksManager(this.app, this);
    await this.index.loadCategories();
    this.index.rebuildAll();

    this.registerView(VIEW_TYPE, (leaf) => new FgLibraryView(leaf, this));
    this.addSettingTab(new FgLibrarySettingTab(this.app, this));

    this.addRibbonIcon('clapperboard', 'Открыть FgLibrary', () => this.activateView());

    this.addCommand({
      id: 'open-fg-library',
      name: 'Открыть FgLibrary',
      callback: () => this.activateView(),
    });

    this.addCommand({
      id: 'fg-library-add',
      name: 'Добавить тайтл в медиатеку',
      callback: async () => {
        const view = await this.activateView();
        if (view) view.openAddModal(view.filters.cat);
      },
    });

    this.addCommand({
      id: 'fg-library-lucky',
      name: 'Мне повезёт (случайный тайтл)',
      callback: async () => {
        const view = await this.activateView();
        if (view) view.openLuckyModal();
      },
    });

    this.addCommand({
      id: 'fg-library-wrapped-anime',
      name: 'Итоги года (медиатека)',
      callback: async () => {
        const view = await this.activateView();
        if (view) view.openWrappedModal({ categoryType: 'Anime' });
      },
    });

    this.addCommand({
      id: 'fg-library-retry-links',
      name: 'Повторить поиск ссылок и рейтинга для текущей карточки',
      callback: () => void this.autoLinks.retryCurrentCard(),
    });

    this.registerEvent(this.app.metadataCache.on('changed', (file) => {
      this.index.scheduleRefreshFile(file);
      this.autoLinks.enqueue(file);
      this.autoLinks.enqueueRating(file);
    }));
    this.registerEvent(this.app.vault.on('create', (file) => this.index.scheduleRefreshFile(file)));
    this.registerEvent(this.app.vault.on('delete', (file) => this.index.scheduleRefreshFile(file)));
    this.registerEvent(this.app.vault.on('rename', (file) => this.index.scheduleRefreshFile(file)));

    this.app.workspace.onLayoutReady(() => {
      this.index.rebuildAll();
      const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE);
      if (leaves.length && leaves[0].view instanceof FgLibraryView) {
        leaves[0].view.renderMain(true);
      }
      for (const item of this.index.items) this.autoLinks.enqueue(item.file);
    });
  }

  async reloadIndexAndViews() {
    await this.index.loadCategories();
    this.index.rebuildAll();
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
      if (leaf.view instanceof FgLibraryView) {
        leaf.view.renderMain(true);
      }
    }
  }

  onunload() {
    if (this.autoLinks) this.autoLinks.stop();
    if (this.index) clearTimeout(this.index.rebuildTimer);
  }

  async ensureCustomCollectionSaved(name) {
    if (!this.settings.customCollections) this.settings.customCollections = [];
    if (!this.settings.customCollections.includes(name)) {
      this.settings.customCollections.push(name);
      await this.saveSettings();
    }
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  async activateView() {
    let leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0];
    if (!leaf) {
      leaf = this.app.workspace.getLeaf('tab');
      await leaf.setViewState({ type: VIEW_TYPE, active: true });
    }
    this.app.workspace.revealLeaf(leaf);
    return leaf.view instanceof FgLibraryView ? leaf.view : null;
  }
}

FgLibraryPlugin._helpers = {
  DEFAULT_CATEGORIES,
  DEFAULT_SETTINGS,
  supportsProgress,
  computeWrappedData,
  sanitizeFileName,
  formatDdMmYyyy,
  localIsoTimestamp,
  classifyHistoryText,
  applyStatusTransitionToFm,
  stripBbcodeAndHtml,
  detectUrlTarget,
  safeYear,
  pickDefaultStatus,
  detectImageExtension,
  isValidImageBuffer,
  formatDescriptionCallout,
  upsertDescriptionInBody,
  parseSeasons,
  formatSeasons,
  mergeSeasons,
  sumSeasonsProgress,
  scoreSearchMatch,
  normalizeUniverseTitle,
  splitUniverseEntries,
  applyMetadataMergeToFm,
  MetadataProviders,
  urlHost,
  linksOfFm,
  hasLinkSite,
  normGameTitle,
  autoLinkPlanFor,
  extractSteamIdFromFm,
  extractMalRefFromFm,
};

module.exports = FgLibraryPlugin;
