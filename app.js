// TTC Astoria Kelmis - Application Logic

const GOOGLE_DRIVE_API_URL = 'https://script.google.com/macros/s/AKfycbxW4SFbmReN9ioJFV-Iq9OvuvCKPlA2YCKJaHICAaFzwHVCM5I_2szjA0-iO0CLaXDP/exec';

// --------------------------------------------------------------------------
// Letzte Live-Daten auf dem Gerät merken, damit beim Öffnen sofort der zuletzt
// geladene Stand erscheint (statt der mitgelieferten Daten vom Veröffentlichungstag).
// --------------------------------------------------------------------------
const LIVE_CACHE_PREFIX = 'astoria_live_';
const LIVE_CACHE_TARGETS = {
  tabellen: 'BUNDLED_INITIAL_DATA',
  weeks: 'BUNDLED_WEEKS_DATA',
  preview: 'BUNDLED_PREVIEW_DATA',
  interclub: 'BUNDLED_INTERCLUB_DATA',
  aftt: 'BUNDLED_AFTT_RATINGS_DATA',
  reports: 'BUNDLED_MATCH_REPORTS'
};

window.SHIPPED_PREVIEW_OPPONENTS = window.BUNDLED_PREVIEW_DATA?.opponents || {};

// Gegner-Kader: vollständige Auswertung bevorzugen, sonst die mit mehr Einsätzen
function chooseOpponentList(a, b) {
  if (!Array.isArray(a) || a.length === 0) return b;
  if (!Array.isArray(b) || b.length === 0) return a;
  const complete = l => l.some(x => x.teamMatchesPlayed && x.teamMatchesCovered >= x.teamMatchesPlayed);
  if (complete(b)) return b;
  if (complete(a)) return a;
  const sum = l => l.reduce((t, x) => t + (x.appearances || 0), 0);
  return sum(b) >= sum(a) ? b : a;
}

(function restoreLiveCache() {
  try {
    for (const [type, globalName] of Object.entries(LIVE_CACHE_TARGETS)) {
      const raw = localStorage.getItem(LIVE_CACHE_PREFIX + type);
      if (!raw) continue;
      const data = JSON.parse(raw);
      if (data && typeof data === 'object') window[globalName] = data;
    }
  } catch (e) {}
})();

(function installLiveCacheFetch() {
  if (!window.fetch) return;
  const origFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    const p = origFetch(input, init);
    if (!url.startsWith(GOOGLE_DRIVE_API_URL)) return p;
    const m = url.match(/[?&]type=([a-z-]+)/i);
    const type = m && m[1];
    if (!type || !LIVE_CACHE_TARGETS[type]) return p;
    return p.then(res => {
      if (res && res.ok) {
        res.clone().text().then(txt => {
          try {
            const data = JSON.parse(txt);
            if (!data || data.error) return;
            if (type === 'weeks' && data.players) return; // ältere Script-Antwort, nicht merken
            localStorage.setItem(LIVE_CACHE_PREFIX + type, txt);
          } catch (e) {
            // Speicher voll oder ungültige Daten: einfach ohne Zwischenspeicher weiterarbeiten
          }
        }).catch(() => {});
      }
      return res;
    });
  };
})();

let appState = {
  tabellenView: 'tabellen', // 'tabellen' | 'ergebnisse'
  currentMode: 'tabellen', // 'tabellen' | 'vorschau' | 'interclub' | 'afttratings' | 'berichte'
  interclubSubtab: 'matrix', // 'matrix' | 'ranking' | 'diffRanking'
  currentWeek: 7,
  detectedCurrentWeek: 7,
  nextWeek: 8,
  berichteSelectedWeek: 7,
  calcSelectedTeam: (() => {
    try {
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('astoria_calc_team') : null;
      if (saved && ['A', 'B', 'C', 'D', 'E', 'F', 'Damen'].includes(saved)) return saved;
    } catch(e) {}
    return 'A';
  })(),
  calcSelectedWeek: 8,
  calcUserManuallyChangedWeek: false,
  selectedTeamLetter: 'A',
  teamsData: null,
  previewData: null,
  interclubData: null,
  afttRatingsData: null,
  matchReports: null,
  interclubFilter: '',
  afttFilter: '',
  interclubSortMatrix: { column: 'totalPoints', direction: 'desc' },
  interclubSortRanking: { column: 'totalPoints', direction: 'desc' },
  interclubSortDiffRanking: { column: 'diffTotalPoints', direction: 'desc' },
  afttSort: { column: 'points', direction: 'desc' },
  cachedWeeks: {},
  isLoading: false
};

// DOM Elements
const elements = {
  herrenGrid: document.getElementById('herrenGrid'),
  damenGrid: document.getElementById('damenGrid'),
  refreshBtn: document.getElementById('refreshBtn'),
  statusText: document.getElementById('statusText'),
  dataStandText: document.getElementById('dataStandText'),
  currentWeekIndicator: document.getElementById('currentWeekIndicator'),
  sectionMainTitle: document.getElementById('sectionMainTitle'),
  sectionMainDesc: document.getElementById('sectionMainDesc'),
  modeTabellenBtn: document.getElementById('modeTabellenBtn'),
  modeVorschauBtn: document.getElementById('modeVorschauBtn'),
  modeInterclubBtn: document.getElementById('modeInterclubBtn'),
  modeAfttRatingsBtn: document.getElementById('modeAfttRatingsBtn'),
  modeBerichteBtn: document.getElementById('modeBerichteBtn'),
  modeCalculatorBtn: document.getElementById('modeCalculatorBtn'),
  teamsContainer: document.getElementById('teamsContainer'),
  interclubContainer: document.getElementById('interclubContainer'),
  afttRatingsContainer: document.getElementById('afttRatingsContainer'),
  berichteContainer: document.getElementById('berichteContainer'),
  berichteWeekSelect: document.getElementById('berichteWeekSelect'),
  berichteQuickStats: document.getElementById('berichteQuickStats'),
  berichteCardsList: document.getElementById('berichteCardsList'),
  copyAiPromptBtn: document.getElementById('copyAiPromptBtn'),
  aiCopyToast: document.getElementById('aiCopyToast'),

  // AFTT Calculator Elements
  calculatorContainer: document.getElementById('calculatorContainer'),
  calcWeekSelect: document.getElementById('calcWeekSelect'),
  calcFixtureBadge: document.getElementById('calcFixtureBadge'),
  calcDivisionTag: document.getElementById('calcDivisionTag'),
  calcMyPlayerSelect: document.getElementById('calcMyPlayerSelect'),
  calcPlayerInfoBar: document.getElementById('calcPlayerInfoBar'),
  calcMatchesSectionTitle: document.getElementById('calcMatchesSectionTitle'),
  calcMatchesList: document.getElementById('calcMatchesList'),
  calculatePointsBtn: document.getElementById('calculatePointsBtn'),
  resetCalculatorBtn: document.getElementById('resetCalculatorBtn'),
  calcResultBox: document.getElementById('calcResultBox'),
  calcTotalDelta: document.getElementById('calcTotalDelta'),
  calcSummaryStats: document.getElementById('calcSummaryStats'),
  calcBeforePts: document.getElementById('calcBeforePts'),
  calcAfterPts: document.getElementById('calcAfterPts'),
  calcBreakdownTbody: document.getElementById('calcBreakdownTbody'),

  // AFTT Ratings Elements
  afttSearchInput: document.getElementById('afttSearchInput'),
  afttHeaderRow: document.getElementById('afttHeaderRow'),
  afttTableBody: document.getElementById('afttTableBody'),
  afttTotalMembersCount: document.getElementById('afttTotalMembersCount'),

  // Interclub Elements
  subtabMatrixBtn: document.getElementById('subtabMatrixBtn'),
  subtabRankingBtn: document.getElementById('subtabRankingBtn'),
  subtabDiffRankingBtn: document.getElementById('subtabDiffRankingBtn'),
  interclubMatrixView: document.getElementById('interclubMatrixView'),
  interclubRankingView: document.getElementById('interclubRankingView'),
  interclubDiffRankingView: document.getElementById('interclubDiffRankingView'),
  matrixHeaderRow: document.getElementById('matrixHeaderRow'),
  matrixTableBody: document.getElementById('matrixTableBody'),
  rankingTableBody: document.getElementById('rankingTableBody'),
  rankingTotalPlayersBadge: document.getElementById('rankingTotalPlayersBadge'),
  diffRankingTableBody: document.getElementById('diffRankingTableBody'),
  diffRankingTotalPlayersBadge: document.getElementById('diffRankingTotalPlayersBadge'),
  interclubSearchInput: document.getElementById('interclubSearchInput'),
  
  // Table Modal
  modal: document.getElementById('tableModal'),
  closeModalBtn: document.getElementById('closeModalBtn'),
  modalCloseActionBtn: document.getElementById('modalCloseActionBtn'),
  modalBadge: document.getElementById('modalBadge'),
  modalTitle: document.getElementById('modalTitle'),
  modalDivision: document.getElementById('modalDivision'),
  weekSelect: document.getElementById('weekSelect'),
  prevWeekBtn: document.getElementById('prevWeekBtn'),
  nextWeekBtn: document.getElementById('nextWeekBtn'),
  modalLoading: document.getElementById('modalLoading'),
  modalContent: document.getElementById('modalContent'),
  standingsWeekLabel: document.getElementById('standingsWeekLabel'),
  matchesWeekLabel: document.getElementById('matchesWeekLabel'),
  standingsBody: document.getElementById('standingsBody'),
  matchesBody: document.getElementById('matchesBody'),

  // Preview Modal
  previewModal: document.getElementById('previewModal'),
  closePreviewBtn: document.getElementById('closePreviewBtn'),
  previewCloseActionBtn: document.getElementById('previewCloseActionBtn'),
  previewBadge: document.getElementById('previewBadge'),
  previewTitle: document.getElementById('previewTitle'),
  previewDivision: document.getElementById('previewDivision'),
  previewInfoStrip: document.getElementById('previewInfoStrip'),
  previewOpponentRank: document.getElementById('previewOpponentRank'),
  previewPlayersBody: document.getElementById('previewPlayersBody'),

  // Handicap Modal
  openHandicapModalBtn: document.getElementById('openHandicapModalBtn'),
  handicapModal: document.getElementById('handicapModal'),
  handicapModalCloseBtn: document.getElementById('handicapModalCloseBtn'),
  handicapModalCloseActionBtn: document.getElementById('handicapModalCloseActionBtn'),
  handicapModalBackdrop: document.getElementById('handicapModalBackdrop'),

  // AFTT Match Details Modal
  afttDetailModal: document.getElementById('afttMatchDetailsModal'),
  afttDetailCloseBtn: document.getElementById('afttDetailCloseBtn'),
  afttDetailCloseActionBtn: document.getElementById('afttDetailCloseActionBtn'),
  afttDetailBadge: document.getElementById('afttDetailBadge'),
  afttDetailTitle: document.getElementById('afttDetailTitle'),
  afttDetailSubtitle: document.getElementById('afttDetailSubtitle'),
  afttDetailTeamHeader: document.getElementById('afttDetailTeamHeader'),
  afttDetailMatchesTbody: document.getElementById('afttDetailMatchesTbody'),
  afttDetailMatchesTfoot: document.getElementById('afttDetailMatchesTfoot'),
  afttDetailFooterNote: document.getElementById('afttDetailFooterNote'),

  // Floating Scroll-to-Top Button
  scrollToTopBtn: document.getElementById('scrollToTopBtn')
};

// Detect the latest played matchday automatically from standings, matches, and match reports
// Datenstand (Zeitpunkt der letzten Datenabfrage bei der AFTT) im Kopfbereich anzeigen
function updateDataStand(isoString) {
  if (!elements.dataStandText || !isoString) return;
  const d = new Date(isoString);
  if (isNaN(d.getTime())) return;
  const opts = { timeZone: 'Europe/Brussels' };
  const datum = d.toLocaleDateString('de-DE', { ...opts, day: '2-digit', month: '2-digit', year: 'numeric' });
  const zeit = d.toLocaleTimeString('de-DE', { ...opts, hour: '2-digit', minute: '2-digit' });
  elements.dataStandText.textContent = `Datenstand ${datum} ${zeit} Uhr`;
  elements.dataStandText.title = 'Zeitpunkt, an dem die Daten zuletzt automatisch von der AFTT geholt wurden';
}

// Namen einheitlich schreiben: "JULIAN NAGLIC" -> "Julian Naglic" (auch mit Bindestrich/Apostroph)
function toDisplayName(name) {
  if (!name) return '';
  const s = String(name).trim();
  if (s !== s.toUpperCase()) return s; // bereits gemischt geschrieben -> unverändert
  return s.toLowerCase().replace(/(^|[\s\-'’])([\p{L}])/gu, (m, sep, ch) => sep + ch.toUpperCase());
}

function splitDisplayName(name) {
  const parts = toDisplayName(name).split(/\s+/);
  return { first: parts[0] || '', last: parts.slice(1).join(' ') };
}

// Alle Spieltage (Tabellen + Ergebnisse 1-22) aus Google Drive laden, damit auch vergangene Spieltage aktuell sind
async function loadAllWeeksData() {
  if (!GOOGLE_DRIVE_API_URL) return;
  try {
    const res = await fetch(`${GOOGLE_DRIVE_API_URL}?type=weeks`);
    if (!res.ok) return;
    const wData = await res.json();
    if (!wData || typeof wData !== 'object' || wData.players) return; // ältere Script-Version liefert hier andere Daten
    let changed = false;
    for (const [k, teams] of Object.entries(wData)) {
      const w = parseInt(k, 10);
      if (isNaN(w) || w < 1 || w > 22 || !Array.isArray(teams) || teams.length === 0) continue;
      if (w === appState.detectedCurrentWeek && appState.teamsData) continue; // aktuelle Tabelle kommt bereits live
      appState.cachedWeeks[w] = syncTeamsStandings(teams);
      changed = true;
    }
    if (changed && appState.currentMode === 'vorschau') renderTeamsGrid();
  } catch (e) {}
}

function detectLatestMatchday(teams) {
  let maxPlayed = 1;
  if (teams && Array.isArray(teams)) {
    teams.forEach(t => {
      const astStand = (t.standings || []).find(s => s.isAstoria) || t.astoriaStanding;
      if (astStand && astStand.played) {
        const p = parseInt(astStand.played, 10);
        if (!isNaN(p) && p > maxPlayed) maxPlayed = p;
      }
      if (t.week && Array.isArray(t.matches)) {
        const hasFinished = t.matches.some(m => m.isAstoriaMatch && m.score && m.score !== '-');
        if (hasFinished && t.week > maxPlayed) maxPlayed = t.week;
      }
    });
  }
  const reportsMap = appState.matchReports || window.BUNDLED_MATCH_REPORTS || {};
  for (const [wKey, rList] of Object.entries(reportsMap)) {
    const wNum = parseInt(wKey, 10);
    if (!isNaN(wNum) && Array.isArray(rList) && rList.length > 0 && wNum > maxPlayed) {
      maxPlayed = wNum;
    }
  }
  return maxPlayed;
}

// Alle 7 Mannschaften (A–F + Damen) sicherstellen: Fehlt eine Mannschaft in den Daten eines Spieltags
// (z.B. die Damen an Spieltagen, an denen ihre Division nicht spielt), wird sie aus dem nächstgelegenen
// Spieltag übernommen, in dem sie vorkommt (Tabelle von dort, an diesem Spieltag ohne Begegnung).
const ALL_TEAM_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'Damen'];

function findTeamFallback(letter, week) {
  const sources = [];
  const weekNums = new Set();
  const addWeeks = obj => {
    if (!obj) return;
    for (const k of Object.keys(obj)) {
      const n = parseInt(k, 10);
      if (!isNaN(n)) weekNums.add(n);
    }
  };
  addWeeks(appState.cachedWeeks);
  addWeeks(window.BUNDLED_WEEKS_DATA);
  const w = parseInt(week, 10) || appState.detectedCurrentWeek || 22;
  // Zuerst frühere Spieltage (neueste zuerst), dann spätere
  const ordered = [...weekNums].sort((a, b) => {
    const da = a <= w ? (w - a) : (100 + a - w);
    const db = b <= w ? (w - b) : (100 + b - w);
    return da - db;
  });
  for (const n of ordered) {
    sources.push(appState.cachedWeeks?.[n], window.BUNDLED_WEEKS_DATA?.[n]);
  }
  sources.push(appState.teamsData, window.BUNDLED_INITIAL_DATA?.teams);
  for (const list of sources) {
    if (!Array.isArray(list)) continue;
    const t = list.find(x => x && x.letter === letter && Array.isArray(x.standings) && x.standings.length > 0);
    if (t) return t;
  }
  return null;
}

function ensureAllTeams(teams) {
  if (!Array.isArray(teams) || teams.length === 0) return teams;
  const week = teams.find(t => t && t.week)?.week;
  let added = false;
  for (const letter of ALL_TEAM_LETTERS) {
    if (teams.some(t => t && t.letter === letter)) continue;
    const fb = findTeamFallback(letter, week);
    if (!fb) continue;
    const schedule = (week && (window.BUNDLED_WEEKS_DATA?.[week] || []).find(t => t.letter === letter)) || null;
    teams.push({
      ...fb,
      week: week || fb.week,
      matches: schedule && Array.isArray(schedule.matches) ? schedule.matches : [],
      filledFromWeek: fb.week
    });
    added = true;
  }
  if (added) {
    const order = { A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, Damen: 7 };
    teams.sort((a, b) => (order[a.letter] || 99) - (order[b.letter] || 99));
  }
  return teams;
}

// Ensure each team's astoriaStanding matches its actual standings row
function syncTeamsStandings(teams) {
  if (!Array.isArray(teams)) return teams;
  ensureAllTeams(teams);
  teams.forEach(t => {
    if (Array.isArray(t.standings) && t.standings.length > 0) {
      const astRow = t.standings.find(s => s.isAstoria || (s.team && s.team.toLowerCase().includes('astoria')));
      if (astRow) {
        t.astoriaStanding = astRow;
      }
    }
  });
  return teams;
}

function isScoredResult(score) {
  return !!score && score !== '-' && /\d/.test(String(score));
}

function getWeekTeamsList(w) {
  const c = appState.cachedWeeks?.[w];
  if (Array.isArray(c) && c.length > 0) return c;
  return window.BUNDLED_WEEKS_DATA?.[w] || [];
}

// Letzter Spieltag, an dem irgendeine Astoria-Mannschaft schon ein Ergebnis hat
function getLatestPlayedWeekAnyTeam() {
  let latest = 0;
  for (let w = 1; w <= 22; w++) {
    const list = getWeekTeamsList(w);
    if (list.some(t => (t.matches || []).some(m => m.isAstoriaMatch && isScoredResult(m.score)))) latest = w;
  }
  return Math.max(latest, appState.detectedCurrentWeek || 0);
}

// Nächster Spieltag für EINE Mannschaft: erst wenn ihr Spiel des laufenden Spieltags ein Ergebnis hat,
// springt die Vorschau für diese Mannschaft weiter. Spielfreie Spieltage (Freilos) werden übersprungen,
// sobald sie vorbei sind; verlegte, ältere Spiele ebenfalls.
function getTeamNextWeek(letter) {
  const globalLatest = getLatestPlayedWeekAnyTeam();
  for (let w = 1; w <= 22; w++) {
    const team = getWeekTeamsList(w).find(t => t.letter === letter);
    const m = team?.matches?.find(x => x.isAstoriaMatch);
    if (!m) continue;
    if (isScoredResult(m.score)) continue;
    const isHome = (m.home || '').toLowerCase().includes('astoria');
    const opp = (isHome ? m.away : m.home) || '';
    const isBye = opp.toLowerCase().includes('bye');
    if (isBye ? w <= globalLatest : w < globalLatest) continue;
    return w;
  }
  return getUpcomingMatchday();
}

// Dynamically determine the current upcoming matchday
function getUpcomingMatchday() {
  if (appState.previewData?.previews) {
    const pWeeks = Object.values(appState.previewData.previews)
      .map(p => parseInt(p.nextWeek, 10))
      .filter(w => !isNaN(w) && w > 0);
    if (pWeeks.length > 0) {
      return Math.max(...pWeeks);
    }
  }
  if (appState.previewData?.nextWeek && appState.previewData.nextWeek > 1) {
    return appState.previewData.nextWeek;
  }
  if (appState.teamsData) {
    const latest = detectLatestMatchday(appState.teamsData);
    if (latest && latest > 0) return Math.min(22, latest + 1);
  }
  if (appState.detectedCurrentWeek) {
    return Math.min(22, appState.detectedCurrentWeek + 1);
  }
  if (appState.nextWeek) {
    return appState.nextWeek;
  }
  return 8;
}

// Initialize Week Select (1 to 22)
function initWeekSelector(teamLetter) {
  elements.weekSelect.innerHTML = '';
  const isDamen = teamLetter === 'Damen' || appState.selectedTeamLetter === 'Damen';

  for (let i = 1; i <= 22; i++) {
    const opt = document.createElement('option');
    opt.value = i;
    if (isDamen) {
      if (i < 4) {
        opt.textContent = `Spieltag ${i} (Spielfrei / vor Saisonstart)`;
      } else if (i <= 10) {
        const matchNum = i - 3;
        const currentTag = (i === 6) ? ' · Aktuell' : '';
        opt.textContent = `Spieltag ${i} (${matchNum}. Spiel der Damen${currentTag})`;
      } else if (i <= 14) {
        opt.textContent = `Spieltag ${i} (Winterpause / Spielfrei)`;
      } else if (i <= 21) {
        const matchNum = i - 7;
        opt.textContent = `Spieltag ${i} (${matchNum}. Spiel der Damen)`;
      } else {
        opt.textContent = `Spieltag ${i} (Spielfrei)`;
      }
    } else {
      opt.textContent = `Spieltag ${i} (Semaine ${i})`;
    }

    if (i === appState.currentWeek) opt.selected = true;
    elements.weekSelect.appendChild(opt);
  }
}

// Update Week Navigation Buttons (prev/next)
function updateWeekNavButtons() {
  elements.prevWeekBtn.disabled = appState.currentWeek <= 1;
  elements.nextWeekBtn.disabled = appState.currentWeek >= 22;
  elements.weekSelect.value = appState.currentWeek;

  const isDamen = appState.selectedTeamLetter === 'Damen';
  const curDetected = appState.detectedCurrentWeek || appState.currentWeek;
  const isFutureWeek = appState.currentWeek > curDetected;

  if (isDamen) {
    if (appState.currentWeek < 4 || (appState.currentWeek >= 11 && appState.currentWeek <= 14) || appState.currentWeek === 22) {
      elements.standingsWeekLabel.textContent = isFutureWeek
        ? `(Aktueller Stand · Spieltag ${curDetected})`
        : `(Spieltag ${appState.currentWeek} · Spielfrei)`;
      elements.matchesWeekLabel.textContent = `(Spieltag ${appState.currentWeek} · Spielfrei)`;
    } else {
      const matchNum = appState.currentWeek <= 10 ? (appState.currentWeek - 3) : (appState.currentWeek - 7);
      elements.standingsWeekLabel.textContent = isFutureWeek
        ? `(Aktueller Stand · Spieltag ${curDetected})`
        : `(Spieltag ${appState.currentWeek} · ${matchNum}. Spiel)`;
      elements.matchesWeekLabel.textContent = `(Spieltag ${appState.currentWeek} · ${matchNum}. Spiel)`;
    }
  } else {
    elements.standingsWeekLabel.textContent = isFutureWeek
      ? `(Aktueller Stand · Spieltag ${curDetected})`
      : `(Spieltag ${appState.currentWeek})`;
    elements.matchesWeekLabel.textContent = `(Spieltag ${appState.currentWeek})`;
  }
}

// HTML Parser for AFTT data
function parseAfttRankings(htmlText, week = 22) {
  const sections = htmlText.split(/<div class="col-12 col-xl-6">|<div class="col-12 col-lg-6">|<div class="col-md-6">/).slice(1);
  const teams = [];

  for (let i = 0; i < sections.length; i++) {
    const sec = sections[i];
    const headerMatch = sec.match(/<div class="card-header[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    if (!headerMatch) continue;
    
    const division = headerMatch[1].replace(/<i[^>]*><\/i>/gi, '').trim();

    // Table rows
    const tbodyMatch = sec.match(/<tbody>([\s\S]*?)<\/tbody>/i);
    const standings = [];
    if (tbodyMatch) {
      const rows = tbodyMatch[1].split('</tr>');
      for (const row of rows) {
        if (!row.trim()) continue;
        const isClub = row.includes('table-club');
        const cols = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(m => m[1].replace(/<[^>]*>/g, '').trim());
        if (cols.length >= 8) {
          standings.push({
            rank: cols[0],
            team: cols[1],
            played: cols[2],
            won: cols[3],
            lost: cols[4],
            drawn: cols[5],
            ff: cols[6],
            points: cols[7],
            isAstoria: isClub || cols[1].toLowerCase().includes('astoria')
          });
        }
      }
    }

    // Matches for the selected week
    const footerMatch = sec.match(/<div class="card-footer[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/i);
    const matches = [];
    if (footerMatch) {
      const matchTbody = footerMatch[1].match(/<tbody>([\s\S]*?)<\/tbody>/i);
      if (matchTbody) {
        const mRows = matchTbody[1].split('</tr>');
        for (const mRow of mRows) {
          if (!mRow.trim()) continue;
          const cols = [...mRow.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(m => m[1].replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, '').trim());
          if (cols.length >= 3) {
            matches.push({
              home: cols[0],
              score: cols[1],
              away: cols[2],
              isAstoriaMatch: cols[0].toLowerCase().includes('astoria') || cols[2].toLowerCase().includes('astoria')
            });
          }
        }
      }
    }

    const astoriaRow = standings.find(s => s.isAstoria);
    let teamLetter = '';
    let teamFullName = '';
    if (astoriaRow) {
      teamFullName = astoriaRow.team;
      const letterMatch = astoriaRow.team.match(/Astoria.*?\b([A-Z])\b/i);
      if (letterMatch) {
        teamLetter = letterMatch[1].toUpperCase();
      }
    }

    if (!teamLetter) {
      teamLetter = String.fromCharCode(65 + teams.length);
    }

    const isDames = division.toLowerCase().includes('dame') || division.toLowerCase().includes('femme');
    teams.push({
      letter: isDames ? 'Damen' : teamLetter,
      category: isDames ? 'damen' : 'herren',
      buttonTitle: isDames ? 'Tabelle Astoria Damen' : `Tabelle Astoria ${teamLetter}`,
      division,
      teamFullName: teamFullName || (isDames ? 'TTC Astoria - La Calamine (Damen)' : `TTC Astoria ${teamLetter}`),
      astoriaStanding: astoriaRow || null,
      week,
      standings,
      matches
    });
  }

  return teams;
}

// Fetch preview data (from bundled data, Google Drive API, or local API)
async function loadPreviewData() {
  try {
    if (window.BUNDLED_PREVIEW_DATA) {
      appState.previewData = window.BUNDLED_PREVIEW_DATA;
      appState.nextWeek = getUpcomingMatchday();
      if (!appState.calcUserManuallyChangedWeek) {
        appState.calcSelectedWeek = appState.nextWeek;
      }
    }

    // Try Google Drive API
    try {
      const gRes = await fetch(`${GOOGLE_DRIVE_API_URL}?type=preview`);
      if (gRes.ok) {
        const gpData = await gRes.json();
        if (gpData && gpData.previews) {
          // Merge opponents safely so complete bundled opponents and points are never lost
          const bundledOpp = window.SHIPPED_PREVIEW_OPPONENTS || window.BUNDLED_PREVIEW_DATA?.opponents || {};
          const gpOpp = gpData.opponents || {};
          const merged = { ...bundledOpp };
          for (const [team, list] of Object.entries(gpOpp)) merged[team] = chooseOpponentList(bundledOpp[team], list);
          gpData.opponents = merged;
          for (const pv of Object.values(gpData.previews || {})) {
            if (pv && pv.opponent && merged[pv.opponent]) pv.players = merged[pv.opponent];
          }
          // If any player in gpData is missing points but bundled has them, keep them
          for (const [tName, sList] of Object.entries(bundledOpp)) {
            const gList = gpData.opponents[tName];
            if (Array.isArray(gList) && Array.isArray(sList)) {
              for (const sPl of sList) {
                const gPl = gList.find(p => p.name.toUpperCase() === sPl.name.toUpperCase());
                if (gPl && (!gPl.rankingPoints || gPl.rankingPoints === '-') && sPl.rankingPoints && sPl.rankingPoints !== '-') {
                  gPl.rankingPoints = sPl.rankingPoints;
                }
              }
            }
          }
          appState.previewData = gpData;
          appState.nextWeek = getUpcomingMatchday();
          if (!appState.calcUserManuallyChangedWeek) {
            appState.calcSelectedWeek = appState.nextWeek;
          }
        }
      }
    } catch (e) {}

  } catch (err) {
    console.warn('Could not load preview data:', err);
  }
}

// Fetch latest current matchday tables (initial_data.json from Google Drive or local API)
async function loadLatestTabellenData() {
  setLoading(true);
  try {
    let latestJson = null;

    if (GOOGLE_DRIVE_API_URL) {
      try {
        const gRes = await fetch(`${GOOGLE_DRIVE_API_URL}?type=tabellen`);
        if (gRes.ok) {
          const gData = await gRes.json();
          if (gData && Array.isArray(gData.teams) && gData.teams.length >= 6) {
            latestJson = gData;
          }
        }
      } catch (e) {}
    }

    if (!latestJson) {
      try {
        const lRes = await fetch('initial_data.json');
        if (lRes.ok) {
          const lData = await lRes.json();
          if (lData && Array.isArray(lData.teams) && lData.teams.length >= 6) {
            latestJson = lData;
          }
        }
      } catch (e) {}
    }

    if (latestJson && Array.isArray(latestJson.teams)) {
      updateDataStand(latestJson.lastUpdated);
      const teams = syncTeamsStandings(latestJson.teams);
      const latestWeek = Math.max(latestJson.week || 1, detectLatestMatchday(teams));

      appState.detectedCurrentWeek = latestWeek;
      appState.currentWeek = latestWeek;
      appState.teamsData = teams;
      appState.cachedWeeks[latestWeek] = teams;

      // Ensure all future cached weeks (> latestWeek) always carry the current standings
      for (let fw = latestWeek + 1; fw <= 22; fw++) {
        if (Array.isArray(appState.cachedWeeks[fw])) {
          appState.cachedWeeks[fw].forEach(ft => {
            const curT = teams.find(ct => ct.letter === ft.letter);
            if (curT) {
              ft.standings = curT.standings;
              ft.astoriaStanding = curT.astoriaStanding;
            }
          });
        }
      }

      appState.nextWeek = getUpcomingMatchday();
      if (!appState.calcUserManuallyChangedWeek) {
        appState.calcSelectedWeek = appState.nextWeek;
        if (elements.calcWeekSelect) elements.calcWeekSelect.value = appState.calcSelectedWeek;
      }

      initWeekSelector();
      updateWeekNavButtons();
      renderTeamsGrid();
      if (elements.modal.classList.contains('open')) {
        renderModalContent();
      }
      if (elements.statusText) {
        elements.statusText.textContent = `AFTT Daten aktiv · Spieltag ${latestWeek} (Aktualisiert: ${new Date().toLocaleTimeString('de-DE')})`;
      }
      return;
    }
  } catch (err) {
    console.warn('Could not load latest tabellen data:', err);
  } finally {
    setLoading(false);
  }
}

// Fetch Data for a given week
async function loadWeekData(week, forceRefresh = false) {
  if (!forceRefresh && appState.cachedWeeks[week]) {
    if (elements.modal.classList.contains('open')) {
      renderModalContent();
    }
    return;
  }

  setLoading(true);

  try {
    let teams = null;

    // 1. Try Google Drive API (bypasses browser CORS on Netlify and mobile)
    if (GOOGLE_DRIVE_API_URL) {
      try {
        const gRes = await fetch(`${GOOGLE_DRIVE_API_URL}?week=${week}`);
        if (gRes.ok) {
          const gJson = await gRes.json();
          if (gJson && gJson.html) {
            const parsed = parseAfttRankings(gJson.html, week);
            if (parsed && parsed.length >= 6) teams = parsed;
          } else if (gJson && gJson.teams && gJson.teams.length >= 6) {
            const dataWeek = gJson.week || appState.detectedCurrentWeek;
            if (dataWeek) {
              appState.cachedWeeks[dataWeek] = syncTeamsStandings(gJson.teams);
            }
            if (dataWeek == week || (!gJson.week && week == appState.detectedCurrentWeek)) {
              teams = syncTeamsStandings(gJson.teams);
            }
          }
        }
      } catch (e) {}
    }

    // 3. Fallback to cached week
    if (!teams && appState.cachedWeeks[week]) {
      teams = appState.cachedWeeks[week];
    }

    if (teams && teams.length > 0) {
      // WICHTIG: Liegt der angeforderte Spieltag in der Zukunft (> detectedCurrentWeek),
      // immer die Tabelle (standings) des aktuellen Spieltags beibehalten!
      if (week > (appState.detectedCurrentWeek || 1) && Array.isArray(appState.teamsData)) {
        teams = teams.map(t => {
          const curT = appState.teamsData.find(ct => ct.letter === t.letter);
          if (curT && curT.standings && curT.standings.length > 0) {
            return { ...t, standings: curT.standings, astoriaStanding: curT.astoriaStanding };
          }
          return t;
        });
      }

      appState.cachedWeeks[week] = teams;

      // Auto-detect if new matchdays have been completed or updated (only from non-future weeks)
      if (week <= (appState.detectedCurrentWeek || 22)) {
        const latestWeek = detectLatestMatchday(teams);
        if (latestWeek > appState.detectedCurrentWeek) {
          appState.detectedCurrentWeek = latestWeek;
          appState.currentWeek = latestWeek;
          appState.nextWeek = getUpcomingMatchday();
          if (!appState.calcUserManuallyChangedWeek) {
            appState.calcSelectedWeek = appState.nextWeek;
            if (elements.calcWeekSelect) elements.calcWeekSelect.value = appState.calcSelectedWeek;
          }
          appState.cachedWeeks[latestWeek] = teams;
          appState.teamsData = teams;
          renderTeamsGrid();
        }
      }

      // Only update modal if open
      if (elements.modal.classList.contains('open')) {
        updateWeekNavButtons();
        renderModalContent();
      }
      if (elements.statusText) {
        elements.statusText.textContent = `AFTT Daten aktiv · Spieltag ${appState.detectedCurrentWeek} (Aktualisiert: ${new Date().toLocaleTimeString('de-DE')})`;
      }
    } else {
      if (elements.statusText) {
        elements.statusText.textContent = `Offline · Gespeicherte Daten werden angezeigt`;
      }
    }
  } catch (err) {
    console.error('Failed to load week data:', err);
    if (elements.statusText) {
      elements.statusText.textContent = 'Fehler beim Laden der Tabellen';
    }
  } finally {
    setLoading(false);
  }
}

function setLoading(isLoading) {
  appState.isLoading = isLoading;
  if (isLoading) {
    elements.refreshBtn.classList.add('spinning');
    elements.modalLoading.classList.remove('hidden');
    elements.modalContent.style.opacity = '0.35';
  } else {
    elements.refreshBtn.classList.remove('spinning');
    elements.modalLoading.classList.add('hidden');
    elements.modalContent.style.opacity = '1';
  }
}

// Render Main Screen Buttons (Tabellen vs. Vorschau)
function renderTeamsGrid() {
  if (!appState.teamsData) return;
  ensureAllTeams(appState.teamsData);

  if (elements.herrenGrid) elements.herrenGrid.innerHTML = '';
  if (elements.damenGrid) elements.damenGrid.innerHTML = '';

  const isVorschau = appState.currentMode === 'vorschau';
  const isErgebnisse = !isVorschau && appState.tabellenView === 'ergebnisse';
  const toggle = document.getElementById('tabellenViewToggle');
  if (toggle) {
    toggle.style.display = isVorschau ? 'none' : '';
    toggle.querySelectorAll('button').forEach(b => {
      const on = b.dataset.tview === (isErgebnisse ? 'ergebnisse' : 'tabellen');
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on);
    });
  }

  appState.teamsData.forEach(team => {
    const isDamen = team.category === 'damen' || team.letter === 'Damen' || team.division.toLowerCase().includes('dame');
    const targetGrid = isDamen ? elements.damenGrid : elements.herrenGrid;
    if (!targetGrid) return;

    const btn = document.createElement('button');
    btn.className = isDamen ? 'team-btn team-btn-damen' : 'team-btn';
    btn.dataset.team = team.letter;

    const badgeLabel = isDamen ? '♀' : team.letter;
    const badgeClass = isDamen ? 'team-btn-badge team-btn-badge-damen' : 'team-btn-badge';

    if (isVorschau) {
      // VORSCHAU MODE: Dynamischer nächster Spieltag (berücksichtigt Live-Stand aus initial_data.json)
      const pInfo = appState.previewData?.previews?.[team.letter];
      const targetWeek = getTeamNextWeek(team.letter);
      let opponentName = 'Nächster Gegner';
      let homeAway = 'Heimspiel';

      const weekSchedule = appState.cachedWeeks?.[targetWeek] || window.BUNDLED_WEEKS_DATA?.[targetWeek] || [];
      const wTeam = weekSchedule.find(t => t.letter === team.letter);
      const wMatch = wTeam?.matches?.find(m => m.isAstoriaMatch);

      if (wMatch) {
        const isHome = wMatch.home.toLowerCase().includes('astoria');
        const oppShort = isHome ? wMatch.away : wMatch.home;
        opponentName = oppShort.toLowerCase().includes('bye') ? 'Spielfrei' : oppShort;
        homeAway = isHome ? 'Heimspiel' : 'Auswärts';
      } else if (pInfo && pInfo.nextWeek === targetWeek) {
        opponentName = pInfo.shortOpponent || pInfo.opponent || 'Nächster Gegner';
        homeAway = pInfo.isAstoriaHome ? 'Heimspiel' : 'Auswärts';
      } else {
        opponentName = 'Spielfrei';
      }

      btn.innerHTML = `
        <div class="${badgeClass}">${badgeLabel}</div>
        <div class="team-btn-info">
          <div class="team-btn-title">Vorschau Astoria ${isDamen ? 'Damen' : team.letter}</div>
          <div class="team-btn-division">${opponentName === 'Spielfrei' ? '<strong>Spielfrei</strong>' : `Gegner: <strong>${opponentName}</strong> (${homeAway})`}</div>
          <span class="team-btn-meta">Spieltag ${targetWeek} · Gegner-Kader & Bilanzen →</span>
        </div>
        <div class="team-btn-arrow">🔍</div>
      `;

      btn.addEventListener('click', () => {
        openPreviewModal(team.letter, targetWeek);
      });
    } else if (isErgebnisse && typeof teamResultsSummary === 'function') {
      // ERGEBNISSE: Saisonübersicht je Mannschaft
      const sum = teamResultsSummary(team.letter);
      btn.innerHTML = `
        <div class="${badgeClass}">${badgeLabel}</div>
        <div class="team-btn-info">
          <div class="team-btn-title">Ergebnisse Astoria ${isDamen ? 'Damen' : team.letter}</div>
          <div class="team-btn-division">${team.division}</div>
          <span class="team-btn-meta">${sum.played} gespielt · ${sum.w} S · ${sum.d} U · ${sum.l} N</span>
        </div>
        <div class="team-btn-arrow">📅</div>
      `;
      btn.addEventListener('click', () => openResultsModal(team.letter));
    } else {
      // TABELLEN MODE
      let statsBadge = '';
      if (team.astoriaStanding) {
        statsBadge = `<span class="team-btn-meta">#${team.astoriaStanding.rank} · ${team.astoriaStanding.points} Pkt (${team.astoriaStanding.played} Spiele)</span>`;
      }
      const title = isDamen ? 'Tabelle Astoria Damen' : `Tabelle Astoria ${team.letter}`;

      btn.innerHTML = `
        <div class="${badgeClass}">${badgeLabel}</div>
        <div class="team-btn-info">
          <div class="team-btn-title">${title}</div>
          <div class="team-btn-division">${team.division}</div>
          ${statsBadge}
        </div>
        <div class="team-btn-arrow">→</div>
      `;

      btn.addEventListener('click', () => {
        openTableModal(team.letter);
      });
    }

    targetGrid.appendChild(btn);
  });
}

// Switch between Tabellen, Vorschau, Interclub, and Berichte modes
function setMode(mode) {
  appState.currentMode = mode;

  // Handy: aktiven Menüpunkt in der wischbaren Leiste sichtbar machen
  requestAnimationFrame(() => {
    const bar = document.querySelector('.view-mode-bar');
    const activeBtn = bar && bar.querySelector('.mode-tab-btn.active');
    if (activeBtn && window.innerWidth <= 680) {
      const target = activeBtn.offsetLeft - (bar.clientWidth - activeBtn.offsetWidth) / 2;
      bar.scrollTo({ left: Math.max(0, target), behavior: 'smooth' });
    }
  });
  
  elements.modeTabellenBtn.classList.toggle('active', mode === 'tabellen');
  elements.modeTabellenBtn.setAttribute('aria-selected', mode === 'tabellen');
  
  elements.modeVorschauBtn.classList.toggle('active', mode === 'vorschau');
  elements.modeVorschauBtn.setAttribute('aria-selected', mode === 'vorschau');

  if (elements.modeInterclubBtn) {
    elements.modeInterclubBtn.classList.toggle('active', mode === 'interclub');
    elements.modeInterclubBtn.setAttribute('aria-selected', mode === 'interclub');
  }

  if (elements.modeAfttRatingsBtn) {
    elements.modeAfttRatingsBtn.classList.toggle('active', mode === 'afttratings');
    elements.modeAfttRatingsBtn.setAttribute('aria-selected', mode === 'afttratings');
  }

  if (elements.modeBerichteBtn) {
    elements.modeBerichteBtn.classList.toggle('active', mode === 'berichte');
    elements.modeBerichteBtn.setAttribute('aria-selected', mode === 'berichte');
  }

  if (elements.modeCalculatorBtn) {
    elements.modeCalculatorBtn.classList.toggle('active', mode === 'calculator');
    elements.modeCalculatorBtn.setAttribute('aria-selected', mode === 'calculator');
  }

  const statsBtn = document.getElementById('modeStatistikenBtn');
  const statsContainer = document.getElementById('statsContainer');
  if (statsBtn) {
    statsBtn.classList.toggle('active', mode === 'statistiken');
    statsBtn.setAttribute('aria-selected', mode === 'statistiken');
  }
  if (statsContainer) statsContainer.style.display = mode === 'statistiken' ? 'flex' : 'none';

  if (mode === 'tabellen') {
    if (elements.teamsContainer) elements.teamsContainer.style.display = 'block';
    if (elements.interclubContainer) elements.interclubContainer.style.display = 'none';
    if (elements.afttRatingsContainer) elements.afttRatingsContainer.style.display = 'none';
    if (elements.berichteContainer) elements.berichteContainer.style.display = 'none';
    if (elements.calculatorContainer) elements.calculatorContainer.style.display = 'none';
    elements.sectionMainTitle.textContent = appState.tabellenView === 'ergebnisse' ? 'Mannschaften & Ergebnisse' : 'Mannschaften & Tabellen';
    if (elements.sectionMainDesc) elements.sectionMainDesc.style.display = 'none';
    renderTeamsGrid();
  } else if (mode === 'vorschau') {
    if (elements.teamsContainer) elements.teamsContainer.style.display = 'block';
    if (elements.interclubContainer) elements.interclubContainer.style.display = 'none';
    if (elements.afttRatingsContainer) elements.afttRatingsContainer.style.display = 'none';
    if (elements.berichteContainer) elements.berichteContainer.style.display = 'none';
    if (elements.calculatorContainer) elements.calculatorContainer.style.display = 'none';
    elements.sectionMainTitle.textContent = 'Vorschau Spieltage';
    if (elements.sectionMainDesc) elements.sectionMainDesc.style.display = 'none';
    renderTeamsGrid();
  } else if (mode === 'interclub') {
    if (elements.teamsContainer) elements.teamsContainer.style.display = 'none';
    if (elements.afttRatingsContainer) elements.afttRatingsContainer.style.display = 'none';
    if (elements.berichteContainer) elements.berichteContainer.style.display = 'none';
    if (elements.calculatorContainer) elements.calculatorContainer.style.display = 'none';
    if (elements.interclubContainer) elements.interclubContainer.style.display = 'flex';
    elements.sectionMainTitle.textContent = 'Interclub-Meisterschaft';
    if (elements.sectionMainDesc) elements.sectionMainDesc.style.display = 'none';
    loadInterclubData();
    setTimeout(updateMatrixScrollTracks, 50);
  } else if (mode === 'afttratings') {
    if (elements.teamsContainer) elements.teamsContainer.style.display = 'none';
    if (elements.interclubContainer) elements.interclubContainer.style.display = 'none';
    if (elements.berichteContainer) elements.berichteContainer.style.display = 'none';
    if (elements.calculatorContainer) elements.calculatorContainer.style.display = 'none';
    if (elements.afttRatingsContainer) elements.afttRatingsContainer.style.display = 'flex';
    elements.sectionMainTitle.textContent = 'AFTT Ranglistenpunkte';
    if (elements.sectionMainDesc) elements.sectionMainDesc.style.display = 'none';
    loadAfttRatingsData();
    setTimeout(updateMatrixScrollTracks, 50);
  } else if (mode === 'berichte') {
    if (elements.teamsContainer) elements.teamsContainer.style.display = 'none';
    if (elements.interclubContainer) elements.interclubContainer.style.display = 'none';
    if (elements.afttRatingsContainer) elements.afttRatingsContainer.style.display = 'none';
    if (elements.calculatorContainer) elements.calculatorContainer.style.display = 'none';
    if (elements.berichteContainer) elements.berichteContainer.style.display = 'flex';
    elements.sectionMainTitle.textContent = 'Detaillierte Spielberichte';
    if (elements.sectionMainDesc) elements.sectionMainDesc.style.display = 'none';
    if (elements.berichteWeekSelect && elements.berichteWeekSelect.options.length === 0) {
      initBerichteWeekSelector();
    }
    renderMatchReports();
  } else if (mode === 'statistiken') {
    if (elements.teamsContainer) elements.teamsContainer.style.display = 'none';
    if (elements.interclubContainer) elements.interclubContainer.style.display = 'none';
    if (elements.afttRatingsContainer) elements.afttRatingsContainer.style.display = 'none';
    if (elements.berichteContainer) elements.berichteContainer.style.display = 'none';
    if (elements.calculatorContainer) elements.calculatorContainer.style.display = 'none';
    elements.sectionMainTitle.textContent = 'Statistiken';
    if (elements.sectionMainDesc) elements.sectionMainDesc.style.display = 'none';
    if (typeof showStatistiken === 'function') showStatistiken();
  } else if (mode === 'calculator') {
    if (elements.teamsContainer) elements.teamsContainer.style.display = 'none';
    if (elements.interclubContainer) elements.interclubContainer.style.display = 'none';
    if (elements.afttRatingsContainer) elements.afttRatingsContainer.style.display = 'none';
    if (elements.berichteContainer) elements.berichteContainer.style.display = 'none';
    if (elements.calculatorContainer) elements.calculatorContainer.style.display = 'flex';
    elements.sectionMainTitle.textContent = 'AFTT Punkte-Rechner';
    if (elements.sectionMainDesc) elements.sectionMainDesc.style.display = 'none';
    if (!appState.calcUserManuallyChangedWeek) {
      appState.calcSelectedWeek = getTeamNextWeek(appState.calcSelectedTeam);
    }
    initCalculator();
  }
}

// Subtab switcher for Interclub (Matrix vs Rangliste vs Differenz-Wertung)
function setInterclubSubtab(subtab) {
  appState.interclubSubtab = subtab;
  const isMatrix = subtab === 'matrix';
  const isRanking = subtab === 'ranking';
  const isDiff = subtab === 'diffRanking';

  if (elements.subtabMatrixBtn) {
    elements.subtabMatrixBtn.classList.toggle('active', isMatrix);
    elements.subtabMatrixBtn.setAttribute('aria-selected', isMatrix);
  }
  if (elements.subtabRankingBtn) {
    elements.subtabRankingBtn.classList.toggle('active', isRanking);
    elements.subtabRankingBtn.setAttribute('aria-selected', isRanking);
  }
  if (elements.subtabDiffRankingBtn) {
    elements.subtabDiffRankingBtn.classList.toggle('active', isDiff);
    elements.subtabDiffRankingBtn.setAttribute('aria-selected', isDiff);
  }

  if (elements.interclubMatrixView) elements.interclubMatrixView.style.display = isMatrix ? 'block' : 'none';
  if (elements.interclubRankingView) elements.interclubRankingView.style.display = isRanking ? 'block' : 'none';
  if (elements.interclubDiffRankingView) elements.interclubDiffRankingView.style.display = isDiff ? 'block' : 'none';

  if (isMatrix) {
    renderInterclubMatrix();
  } else if (isRanking) {
    renderInterclubRanking();
  } else if (isDiff) {
    renderInterclubDiffRanking();
  }
}

// Initialize Matrix Headers with weeks 1 through 22
function initMatrixHeaders() {
  if (!elements.matrixHeaderRow) return;
  // Keep first 5 columns: #, Vorname, Nachname, Klass., Punkte
  while (elements.matrixHeaderRow.children.length > 5) {
    elements.matrixHeaderRow.removeChild(elements.matrixHeaderRow.lastChild);
  }
  for (let w = 1; w <= 22; w++) {
    const th = document.createElement('th');
    th.className = 'col-week-th sortable';
    th.dataset.sort = `week_${w}`;
    th.title = `Sortieren nach Spieltag ${w}`;
    th.innerHTML = `${w} <span class="sort-icon">⇅</span>`;
    th.addEventListener('click', () => {
      handleMatrixSort(`week_${w}`);
    });
    elements.matrixHeaderRow.appendChild(th);
  }
}

// Sorting handlers for Matrix & Ranking
function handleMatrixSort(col) {
  if (appState.interclubSortMatrix.column === col) {
    appState.interclubSortMatrix.direction = appState.interclubSortMatrix.direction === 'asc' ? 'desc' : 'asc';
  } else {
    appState.interclubSortMatrix.column = col;
    appState.interclubSortMatrix.direction = (col === 'name' || col === 'firstName' || col === 'lastName' || col === 'ranking' || col === 'rank') ? 'asc' : 'desc';
  }
  renderInterclubMatrix();
}

function handleRankingSort(col) {
  if (appState.interclubSortRanking.column === col) {
    appState.interclubSortRanking.direction = appState.interclubSortRanking.direction === 'asc' ? 'desc' : 'asc';
  } else {
    appState.interclubSortRanking.column = col;
    appState.interclubSortRanking.direction = (col === 'name' || col === 'firstName' || col === 'lastName' || col === 'ranking' || col === 'rank') ? 'asc' : 'desc';
  }
  renderInterclubRanking();
}

function handleDiffRankingSort(col) {
  if (appState.interclubSortDiffRanking.column === col) {
    appState.interclubSortDiffRanking.direction = appState.interclubSortDiffRanking.direction === 'asc' ? 'desc' : 'asc';
  } else {
    appState.interclubSortDiffRanking.column = col;
    appState.interclubSortDiffRanking.direction = (col === 'name' || col === 'firstName' || col === 'lastName' || col === 'ranking' || col === 'diffRank') ? 'asc' : 'desc';
  }
  renderInterclubDiffRanking();
}

// Helper: Filter & Sort Players
function filterAndSortPlayers(players, sortConfig, filterText) {
  let list = [...players];
  if (filterText && filterText.trim()) {
    const q = filterText.trim().toLowerCase();
    list = list.filter(p =>
      p.name.toLowerCase().includes(q) ||
      p.ranking.toLowerCase().includes(q) ||
      (p.teams && p.teams.toLowerCase().includes(q))
    );
  }

  const { column, direction } = sortConfig;
  const mult = direction === 'asc' ? 1 : -1;

  list.sort((a, b) => {
    if (column.startsWith('week_')) {
      const w = parseInt(column.replace('week_', ''), 10);
      const valA = a.weeklyPoints[w] !== undefined ? a.weeklyPoints[w] : -999;
      const valB = b.weeklyPoints[w] !== undefined ? b.weeklyPoints[w] : -999;
      if (valA !== valB) return (valA - valB) * mult;
    } else if (column === 'totalPoints') {
      if (b.totalPoints !== a.totalPoints) return (a.totalPoints - b.totalPoints) * mult;
      // Bei Punktgleichheit: Quote (Siegquote = Siege / Spiele) als Tiebreaker
      const qA = a.totalMatches > 0 ? (a.totalWins / a.totalMatches) : 0;
      const qB = b.totalMatches > 0 ? (b.totalWins / b.totalMatches) : 0;
      if (qA !== qB) return (qA - qB) * mult;
      if (b.totalWins !== a.totalWins) return (a.totalWins - b.totalWins) * mult;
    } else if (column === 'diffTotalPoints') {
      const pA = a.diffTotalPoints !== undefined ? a.diffTotalPoints : 0;
      const pB = b.diffTotalPoints !== undefined ? b.diffTotalPoints : 0;
      if (pB !== pA) return (pA - pB) * mult;
      const qA = a.totalMatches > 0 ? (a.totalWins / a.totalMatches) : 0;
      const qB = b.totalMatches > 0 ? (b.totalWins / b.totalMatches) : 0;
      if (qA !== qB) return (qA - qB) * mult;
      if (b.totalWins !== a.totalWins) return (a.totalWins - b.totalWins) * mult;
    } else if (column === 'rank') {
      if (a.rank !== b.rank) return (a.rank - b.rank) * mult;
    } else if (column === 'diffRank') {
      const rA = a.diffRank !== undefined ? a.diffRank : 999;
      const rB = b.diffRank !== undefined ? b.diffRank : 999;
      if (rA !== rB) return (rA - rB) * mult;
    } else if (column === 'firstName') {
      const fnA = (a.name || '').trim().split(/\s+/)[0] || '';
      const fnB = (b.name || '').trim().split(/\s+/)[0] || '';
      return fnA.localeCompare(fnB) * mult;
    } else if (column === 'lastName') {
      const lnA = (a.name || '').trim().split(/\s+/).slice(1).join(' ') || a.name;
      const lnB = (b.name || '').trim().split(/\s+/).slice(1).join(' ') || b.name;
      return lnA.localeCompare(lnB) * mult;
    } else if (column === 'name') {
      return a.name.localeCompare(b.name) * mult;
    } else if (column === 'ranking') {
      const wA = RANKING_WEIGHT[a.ranking] || 99;
      const wB = RANKING_WEIGHT[b.ranking] || 99;
      if (wA !== wB) return (wA - wB) * mult;
    } else if (column === 'wins') {
      if (a.totalWins !== b.totalWins) return (a.totalWins - b.totalWins) * mult;
    } else if (column === 'percentage') {
      const qA = a.totalMatches > 0 ? (a.totalWins / a.totalMatches) : 0;
      const qB = b.totalMatches > 0 ? (b.totalWins / b.totalMatches) : 0;
      if (qA !== qB) return (qA - qB) * mult;
    }
    return a.name.localeCompare(b.name);
  });

  return list;
}

// Render Interclub Matrix Table (Spieltage 1-22)
function renderInterclubMatrix() {
  if (!appState.interclubData?.players) return;
  const players = filterAndSortPlayers(appState.interclubData.players, appState.interclubSortMatrix, appState.interclubFilter);

  elements.matrixTableBody.innerHTML = '';
  if (players.length === 0) {
    elements.matrixTableBody.innerHTML = `<tr><td colspan="27" style="padding:20px; text-align:center; color:#64748b;">Keine Spieler gefunden</td></tr>`;
    return;
  }

  players.forEach((p) => {
    const tr = document.createElement('tr');

    let rankBadge = `${p.rank}`;
    if (p.rank === 1) rankBadge = '🥇';
    else if (p.rank === 2) rankBadge = '🥈';
    else if (p.rank === 3) rankBadge = '🥉';

    let rankClass = 'rank-c';
    if (p.ranking.startsWith('B')) rankClass = 'rank-b';
    else if (p.ranking.startsWith('D')) rankClass = 'rank-d';
    else if (p.ranking.startsWith('E')) rankClass = 'rank-e';

    const isTop3 = p.rank <= 3;
    const ptsPillClass = isTop3 ? 'pts-total-pill pts-total-top' : 'pts-total-pill';

    const { first: firstName, last: lastName } = splitDisplayName(p.name);

    let rowHtml = `
      <td class="col-sticky col-sticky-rank"><strong>${rankBadge}</strong></td>
      <td class="col-sticky col-sticky-firstname" title="${toDisplayName(p.name)}"><strong>${firstName}</strong></td>
      <td class="col-lastname"><strong>${lastName}</strong></td>
      <td class="col-klass"><span class="ranking-badge ${rankClass}">${p.ranking}</span></td>
      <td class="col-sticky col-sticky-pts"><span class="${ptsPillClass}">${p.totalPoints}</span></td>
    `;

    for (let w = 1; w <= 22; w++) {
      const val = p.weeklyPoints ? p.weeklyPoints[w] : undefined;
      let cellContent = '';
      if (val !== undefined) {
        if (val > 0) {
          const highClass = val >= 5 ? 'pts-high' : 'pts-pos';
          cellContent = `<span class="pts-badge ${highClass}">${val}</span>`;
        } else if (val === 0) {
          cellContent = `<span class="pts-badge pts-zero">0</span>`;
        } else {
          cellContent = `<span class="pts-badge pts-neg">${val}</span>`;
        }
      }
      rowHtml += `<td class="col-week-td">${cellContent}</td>`;
    }

    tr.innerHTML = rowHtml;
    elements.matrixTableBody.appendChild(tr);
  });

  setTimeout(updateMatrixScrollTracks, 50);
}

// Render Interclub Rangliste Table
function renderInterclubRanking() {
  if (!appState.interclubData?.players) return;
  const players = filterAndSortPlayers(appState.interclubData.players, appState.interclubSortRanking, appState.interclubFilter);

  if (elements.rankingTotalPlayersBadge) {
    elements.rankingTotalPlayersBadge.textContent = `${players.length} Spieler`;
  }

  elements.rankingTableBody.innerHTML = '';
  if (players.length === 0) {
    elements.rankingTableBody.innerHTML = `<tr><td colspan="8" style="padding:20px; text-align:center; color:#64748b;">Keine Spieler gefunden</td></tr>`;
    return;
  }

  players.forEach((p) => {
    const tr = document.createElement('tr');

    let podiumDisplay = `<span class="col-rank">${p.rank}</span>`;
    if (p.rank === 1) podiumDisplay = `<span class="podium-icon podium-1">🥇 1</span>`;
    else if (p.rank === 2) podiumDisplay = `<span class="podium-icon podium-2">🥈 2</span>`;
    else if (p.rank === 3) podiumDisplay = `<span class="podium-icon podium-3">🥉 3</span>`;

    let rankClass = 'rank-c';
    if (p.ranking.startsWith('B')) rankClass = 'rank-b';
    else if (p.ranking.startsWith('D')) rankClass = 'rank-d';
    else if (p.ranking.startsWith('E')) rankClass = 'rank-e';

    const winPct = p.totalMatches > 0 ? Math.round((p.totalWins / p.totalMatches) * 100) : 0;
    let winRateClass = 'win-rate-mid';
    if (winPct >= 65) winRateClass = 'win-rate-high';
    else if (winPct < 40) winRateClass = 'win-rate-low';

    // Teams pill list
    const teamPills = `<span class="team-pill-item" title="${escapeHtml(p.teams)}">${teamLettersLabel(p.teams)}</span>`;

    const isTop3 = p.rank <= 3;
    const ptsPillClass = isTop3 ? 'pts-total-pill pts-total-top' : 'pts-total-pill';

    tr.innerHTML = `
      <td class="col-sticky-rank">${podiumDisplay}</td>
      <td class="col-sticky-firstname" title="${toDisplayName(p.name)}"><strong>${splitDisplayName(p.name).first}</strong></td>
      <td class="col-lastname"><strong>${splitDisplayName(p.name).last}</strong></td>
      <td><span class="ranking-badge ${rankClass}">${p.ranking}</span></td>
      <td><div class="team-pill-list">${teamPills}</div></td>
      <td><strong>${p.totalWins}/${p.totalMatches}</strong></td>
      <td><span class="win-rate-pill ${winRateClass}">${winPct}%</span></td>
      <td class="col-pts"><span class="${ptsPillClass}">${p.totalPoints} Pkt</span></td>
    `;
    elements.rankingTableBody.appendChild(tr);
  });
}

// Render Differenz-Rangliste Table
function renderInterclubDiffRanking() {
  if (!appState.interclubData?.players) return;
  const players = filterAndSortPlayers(appState.interclubData.players, appState.interclubSortDiffRanking, appState.interclubFilter);

  if (elements.diffRankingTotalPlayersBadge) {
    elements.diffRankingTotalPlayersBadge.textContent = `${players.length} Spieler`;
  }

  // Update table header sort indicators
  document.querySelectorAll('#diffRankingTable th.sortable').forEach(th => {
    const field = th.dataset.sort;
    const icon = th.querySelector('.sort-icon');
    if (field === appState.interclubSortDiffRanking.column) {
      th.classList.add('active');
      if (icon) icon.textContent = appState.interclubSortDiffRanking.direction === 'asc' ? '▲' : '▼';
    } else {
      th.classList.remove('active');
      if (icon) icon.textContent = '⇅';
    }
  });

  if (!elements.diffRankingTableBody) return;
  elements.diffRankingTableBody.innerHTML = '';
  if (players.length === 0) {
    elements.diffRankingTableBody.innerHTML = `<tr><td colspan="9" style="padding:20px; text-align:center; color:#64748b;">Keine Spieler gefunden</td></tr>`;
    return;
  }

  players.forEach((p) => {
    const tr = document.createElement('tr');
    const dRank = p.diffRank || '-';

    let podiumDisplay = `<span class="col-rank">${dRank}</span>`;
    if (dRank === 1) podiumDisplay = `<span class="podium-icon podium-1">🥇 1</span>`;
    else if (dRank === 2) podiumDisplay = `<span class="podium-icon podium-2">🥈 2</span>`;
    else if (dRank === 3) podiumDisplay = `<span class="podium-icon podium-3">🥉 3</span>`;

    let rankClass = 'rank-c';
    if (p.ranking.startsWith('B')) rankClass = 'rank-b';
    else if (p.ranking.startsWith('D')) rankClass = 'rank-d';
    else if (p.ranking.startsWith('E')) rankClass = 'rank-e';

    const winPct = p.totalMatches > 0 ? Math.round((p.totalWins / p.totalMatches) * 100) : 0;
    let winRateClass = 'win-rate-mid';
    if (winPct >= 65) winRateClass = 'win-rate-high';
    else if (winPct < 40) winRateClass = 'win-rate-low';

    const teamPills = `<span class="team-pill-item" title="${escapeHtml(p.teams)}">${teamLettersLabel(p.teams)}</span>`;

    const isTop3 = typeof dRank === 'number' && dRank <= 3;
    const diffPts = p.diffTotalPoints !== undefined ? p.diffTotalPoints : 0;
    const ptsPillClass = isTop3 ? 'pts-total-pill pts-total-top' : 'pts-total-pill';

    tr.innerHTML = `
      <td class="col-sticky-rank">${podiumDisplay}</td>
      <td class="col-sticky-firstname" title="${toDisplayName(p.name)}"><strong>${splitDisplayName(p.name).first}</strong></td>
      <td class="col-lastname"><strong>${splitDisplayName(p.name).last}</strong></td>
      <td><span class="ranking-badge ${rankClass}">${p.ranking}</span></td>
      <td><div class="team-pill-list">${teamPills}</div></td>
      <td><strong>${p.totalWins}/${p.totalMatches}</strong></td>
      <td><span class="win-rate-pill ${winRateClass}">${winPct}%</span></td>
      <td class="col-pts"><span class="${ptsPillClass}" style="background:#ecfdf5; color:#047857; border: 1.5px solid #a7f3d0;">${diffPts > 0 ? '+' : ''}${diffPts} Pkt</span></td>
      <td class="col-pts"><span style="font-size:0.85rem; font-weight:700; color:#64748b;">${p.totalPoints} Pkt</span></td>
    `;
    elements.diffRankingTableBody.appendChild(tr);
  });
}

// Official AFTT Handicap Table (Art. G.2.1 Tableaux handicaps Messieurs) for client-side Interclub verification
const INTERCLUB_HANDICAP_TABLE = {
  'A':  { 'A': 0, 'B0': -1, 'B2': -2, 'B4': -2, 'B6': -3, 'C0': -3, 'C2': -4, 'C4': -4, 'C6': -5, 'D0': -5, 'D2': -6, 'D4': -6, 'D6': -7, 'E0': -7, 'E2': -8, 'E4': -8, 'E6': -8, 'NC': -8 },
  'B0': { 'A': 1, 'B0': 0,  'B2': -1, 'B4': -2, 'B6': -2, 'C0': -3, 'C2': -3, 'C4': -4, 'C6': -4, 'D0': -5, 'D2': -5, 'D4': -6, 'D6': -6, 'E0': -7, 'E2': -7, 'E4': -8, 'E6': -8, 'NC': -8 },
  'B2': { 'A': 2, 'B0': 1,  'B2': 0,  'B4': -1, 'B6': -2, 'C0': -2, 'C2': -3, 'C4': -3, 'C6': -4, 'D0': -4, 'D2': -5, 'D4': -5, 'D6': -6, 'E0': -6, 'E2': -7, 'E4': -7, 'E6': -8, 'NC': -8 },
  'B4': { 'A': 2, 'B0': 2,  'B2': 1,  'B4': 0,  'B6': -1, 'C0': -2, 'C2': -2, 'C4': -3, 'C6': -3, 'D0': -4, 'D2': -4, 'D4': -5, 'D6': -5, 'E0': -6, 'E2': -6, 'E4': -7, 'E6': -7, 'NC': -8 },
  'B6': { 'A': 3, 'B0': 2,  'B2': 2,  'B4': 1,  'B6': 0,  'C0': -1, 'C2': -2, 'C4': -2, 'C6': -3, 'D0': -3, 'D2': -4, 'D4': -4, 'D6': -5, 'E0': -5, 'E2': -6, 'E4': -6, 'E6': -7, 'NC': -7 },
  'C0': { 'A': 3, 'B0': 3,  'B2': 2,  'B4': 2,  'B6': 1,  'C0': 0,  'C2': -1, 'C4': -2, 'C6': -2, 'D0': -3, 'D2': -3, 'D4': -4, 'D6': -4, 'E0': -5, 'E2': -5, 'E4': -6, 'E6': -6, 'NC': -7 },
  'C2': { 'A': 4, 'B0': 3,  'B2': 3,  'B4': 2,  'B6': 2,  'C0': 1,  'C2': 0,  'C4': -1, 'C6': -2, 'D0': -2, 'D2': -3, 'D4': -3, 'D6': -4, 'E0': -4, 'E2': -5, 'E4': -5, 'E6': -6, 'NC': -6 },
  'C4': { 'A': 4, 'B0': 4,  'B2': 3,  'B4': 3,  'B6': 2,  'C0': 2,  'C2': 1,  'C4': 0,  'C6': -1, 'D0': -2, 'D2': -2, 'D4': -3, 'D6': -3, 'E0': -4, 'E2': -4, 'E4': -5, 'E6': -5, 'NC': -6 },
  'C6': { 'A': 5, 'B0': 4,  'B2': 4,  'B4': 3,  'B6': 3,  'C0': 2,  'C2': 2,  'C4': 1,  'C6': 0,  'D0': -1, 'D2': -2, 'D4': -2, 'D6': -3, 'E0': -3, 'E2': -4, 'E4': -4, 'E6': -5, 'NC': -5 },
  'D0': { 'A': 5, 'B0': 5,  'B2': 4,  'B4': 4,  'B6': 3,  'C0': 3,  'C2': 2,  'C4': 2,  'C6': 1,  'D0': 0,  'D2': -1, 'D4': -2, 'D6': -2, 'E0': -3, 'E2': -3, 'E4': -4, 'E6': -4, 'NC': -5 },
  'D2': { 'A': 6, 'B0': 5,  'B2': 5,  'B4': 4,  'B6': 4,  'C0': 3,  'C2': 3,  'C4': 2,  'C6': 2,  'D0': 1,  'D2': 0,  'D4': -1, 'D6': -2, 'E0': -2, 'E2': -3, 'E4': -3, 'E6': -4, 'NC': -4 },
  'D4': { 'A': 6, 'B0': 6,  'B2': 5,  'B4': 5,  'B6': 4,  'C0': 4,  'C2': 3,  'C4': 3,  'C6': 2,  'D0': 2,  'D2': 1,  'D4': 0,  'D6': -1, 'E0': -2, 'E2': -2, 'E4': -3, 'E6': -3, 'NC': -4 },
  'D6': { 'A': 7, 'B0': 6,  'B2': 6,  'B4': 5,  'B6': 5,  'C0': 4,  'C2': 4,  'C4': 3,  'C6': 3,  'D0': 2,  'D2': 2,  'D4': 1,  'D6': 0,  'E0': -1, 'E2': -2, 'E4': -2, 'E6': -3, 'NC': -3 },
  'E0': { 'A': 7, 'B0': 7,  'B2': 6,  'B4': 6,  'B6': 5,  'C0': 5,  'C2': 4,  'C4': 4,  'C6': 3,  'D0': 3,  'D2': 2,  'D4': 2,  'D6': 1,  'E0': 0,  'E2': -1, 'E4': -2, 'E6': -2, 'NC': -3 },
  'E2': { 'A': 8, 'B0': 7,  'B2': 7,  'B4': 6,  'B6': 6,  'C0': 5,  'C2': 5,  'C4': 4,  'C6': 4,  'D0': 3,  'D2': 3,  'D4': 2,  'D6': 2,  'E0': 1,  'E2': 0,  'E4': -1, 'E6': -2, 'NC': -2 },
  'E4': { 'A': 8, 'B0': 8,  'B2': 7,  'B4': 7,  'B6': 6,  'C0': 6,  'C2': 5,  'C4': 5,  'C6': 4,  'D0': 4,  'D2': 3,  'D4': 3,  'D6': 2,  'E0': 2,  'E2': 1,  'E4': 0,  'E6': -1, 'NC': -2 },
  'E6': { 'A': 8, 'B0': 8,  'B2': 8,  'B4': 7,  'B6': 7,  'C0': 6,  'C2': 6,  'C4': 5,  'C6': 5,  'D0': 4,  'D2': 4,  'D4': 3,  'D6': 3,  'E0': 2,  'E2': 2,  'E4': 1,  'E6': 0,  'NC': -1 },
  'NC': { 'A': 8, 'B0': 8,  'B2': 8,  'B4': 8,  'B6': 7,  'C0': 7,  'C2': 6,  'C4': 6,  'C6': 5,  'D0': 5,  'D2': 4,  'D4': 4,  'D6': 3,  'E0': 3,  'E2': 2,  'E4': 2,  'E6': 1,  'NC': 0 }
};

// Recompute clean Interclub players strictly from Herren matches (excluding Damen & unplayed 0-0 / — - — games)
function computeCleanInterclubPlayers(reportsMap) {
  if (!reportsMap || typeof reportsMap !== 'object' || Object.keys(reportsMap).length === 0) return null;

  const playersMap = new Map();

  for (const wStr of Object.keys(reportsMap)) {
    const w = parseInt(wStr, 10);
    const matches = reportsMap[wStr] || [];

    for (const m of matches) {
      // Strictly exclude Damen matches!
      const isDamenMatch = m.teamLetter === 'Damen' ||
                           (m.division && (m.division.toLowerCase().includes('dame') || m.division.toLowerCase().includes('femme'))) ||
                           (m.astoriaTeam && m.astoriaTeam.toLowerCase().includes('damen')) ||
                           (Array.isArray(m.games) && m.games.length === 10);
      if (isDamenMatch) continue;

      const isAstoriaHome = m.isHome;
      const teamName = m.astoriaTeam || `Astoria ${m.teamLetter}`;

      for (let i = 0; i < (m.games || []).length; i++) {
        const g = m.games[i];
        const hSets = g.homeSets || 0;
        const aSets = g.awaySets || 0;

        let diffH = 0, diffA = 0;
        if (g.evolution) {
          const prevParts = (i > 0 ? (m.games[i - 1].evolution || '0 - 0') : '0 - 0').split('-').map(x => parseInt(x.trim(), 10) || 0);
          const currParts = g.evolution.split('-').map(x => parseInt(x.trim(), 10) || 0);
          diffH = currParts[0] - prevParts[0];
          diffA = currParts[1] - prevParts[1];
        }

        const astoriaName = (isAstoriaHome ? g.homePlayer : g.awayPlayer || '').trim().toUpperCase();
        const oppName = (isAstoriaHome ? g.awayPlayer : g.homePlayer || '').trim().toUpperCase();
        const astoriaRank = (isAstoriaHome ? g.homeRanking : g.awayRanking || 'NC').trim().toUpperCase();
        const oppRank = (isAstoriaHome ? g.awayRanking : g.homeRanking || 'NC').trim().toUpperCase();

        if (!astoriaName || astoriaName === 'INCONNU') continue;

        const isUnplayed = (hSets === 0 && aSets === 0) || g.setsScore === '0 - 0' || g.setsScore === '— - —' || g.setsScore === 'W-O' || g.setsScore === 'FF';
        const isOppMissing = !oppName || /^(INCONNU|W\.?O\.?|WO|FORFAIT|ABSENT|BYE)$/i.test(oppName);

        let astoriaWon = false;
        let isWalkoverWin = false;

        if (isUnplayed || isOppMissing || g.isWalkover || g.winner === 'wo') {
          // Walkover / kampfloser Sieg (z. B. Gegner tritt mit nur 3 Spielern an oder gibt kampflos ab)
          const astoriaWonPoint = (diffH > 0 || diffA > 0) ? (isAstoriaHome ? diffH > 0 : diffA > 0) : (isAstoriaHome ? g.winner === 'home' : g.winner === 'away');
          if (astoriaWonPoint || isOppMissing) {
            astoriaWon = true;
            isWalkoverWin = true;
          } else {
            // Astoria hat kampflos abgegeben / nicht angetreten -> für abwesenden Spieler nicht werten
            continue;
          }
        } else {
          astoriaWon = isAstoriaHome ? (hSets > aSets) : (aSets > hSets);
        }

        if (!playersMap.has(astoriaName)) {
          playersMap.set(astoriaName, {
            name: astoriaName,
            ranking: astoriaRank,
            teams: new Set(),
            weeklyPoints: {},
            diffWeeklyPoints: {},
            totalPoints: 0,
            diffTotalPoints: 0,
            totalWins: 0,
            totalMatches: 0
          });
        }

        const pData = playersMap.get(astoriaName);
        if (astoriaRank && !pData.ranking) pData.ranking = astoriaRank;
        pData.teams.add(teamName);

        let classicPts = 0;
        let diffPts = 0;

        if (isWalkoverWin) {
          // Regel: Tritt ein Gegner z.B. mit nur 3 Spielern an, werden die Spiele als Sieg gewertet.
          // Für Interclubpunkte zählt dieser Sieg immer +1, unabhängig von der Stärke / Klassierung des fehlenden Spielers.
          classicPts = 1;
          diffPts = 1;
        } else {
          const pW = RANKING_WEIGHT[astoriaRank] || 18;
          const oW = RANKING_WEIGHT[oppRank] || 18;
          classicPts = astoriaWon ? (oW < pW ? 2 : 1) : (oW > pW ? -1 : 0);

          const hc = INTERCLUB_HANDICAP_TABLE[astoriaRank]?.[oppRank] ?? 0;
          if (astoriaWon) {
            if (hc > 0) diffPts = 1 + hc;
            else if (hc === 0) diffPts = 1;
            else diffPts = hc <= -4 ? 0 : 1;
          } else {
            diffPts = hc >= 0 ? 0 : hc;
          }
        }

        pData.weeklyPoints[w] = (pData.weeklyPoints[w] || 0) + classicPts;
        pData.diffWeeklyPoints[w] = (pData.diffWeeklyPoints[w] || 0) + diffPts;
        pData.totalPoints += classicPts;
        pData.diffTotalPoints += diffPts;
        pData.totalMatches++;
        if (astoriaWon) pData.totalWins++;
      }

      // Prüfen, ob gegnerische Mannschaft unvollständig war (< 4 Spieler) und Spiele evtl. nicht in m.games gelistet waren
      const astoriaTeamPlayers = isAstoriaHome ? (m.homePlayers || []) : (m.awayPlayers || []);
      const oppTeamPlayers = isAstoriaHome ? (m.awayPlayers || []) : (m.homePlayers || []);
      if (oppTeamPlayers.length > 0 && oppTeamPlayers.length < 4 && astoriaTeamPlayers.length > 0) {
        const missingOpponents = 4 - oppTeamPlayers.length;
        const playerGameCounts = {};
        for (const g of m.games || []) {
          const pName = (isAstoriaHome ? g.homePlayer : g.awayPlayer || '').trim().toUpperCase();
          if (pName && pName !== 'INCONNU') {
            playerGameCounts[pName] = (playerGameCounts[pName] || 0) + 1;
          }
        }
        for (const ap of astoriaTeamPlayers) {
          const apName = (ap.name || '').trim().toUpperCase();
          if (!apName || apName === 'INCONNU') continue;
          const gamesPlayedInMatch = playerGameCounts[apName] || 0;
          const neededWalkovers = Math.min(missingOpponents, Math.max(0, 4 - gamesPlayedInMatch));
          for (let k = 0; k < neededWalkovers; k++) {
            if (!playersMap.has(apName)) {
              playersMap.set(apName, {
                name: apName, ranking: ap.ranking || 'NC', teams: new Set(),
                weeklyPoints: {}, diffWeeklyPoints: {}, totalPoints: 0, diffTotalPoints: 0, totalWins: 0, totalMatches: 0
              });
            }
            const pData = playersMap.get(apName);
            pData.teams.add(teamName);
            pData.weeklyPoints[w] = (pData.weeklyPoints[w] || 0) + 1;
            pData.diffWeeklyPoints[w] = (pData.diffWeeklyPoints[w] || 0) + 1;
            pData.totalPoints += 1;
            pData.diffTotalPoints += 1;
            pData.totalMatches += 1;
            pData.totalWins += 1;
          }
        }
      }
    }
  }

  if (playersMap.size === 0) return null;

  const playersList = Array.from(playersMap.values()).map(p => ({
    name: p.name,
    ranking: p.ranking,
    teams: Array.from(p.teams).join(', '),
    weeklyPoints: p.weeklyPoints,
    totalPoints: p.totalPoints,
    diffWeeklyPoints: p.diffWeeklyPoints,
    diffTotalPoints: p.diffTotalPoints,
    totalWins: p.totalWins,
    totalMatches: p.totalMatches,
    quote: p.totalMatches > 0 ? (p.totalWins / p.totalMatches) : 0
  }));

  playersList.sort((a, b) => b.totalPoints - a.totalPoints || b.quote - a.quote || b.totalWins - a.totalWins || a.name.localeCompare(b.name));
  playersList.forEach((p, idx) => { p.rank = idx + 1; });

  const diffSorted = [...playersList].sort((a, b) => b.diffTotalPoints - a.diffTotalPoints || b.quote - a.quote || b.totalWins - a.totalWins || a.name.localeCompare(b.name));
  diffSorted.forEach((p, idx) => { p.diffRank = idx + 1; });

  return playersList;
}

// Load Interclub Data from Bundled Data, Google Drive Sync, or Server
async function loadInterclubData() {
  // 1. Instantly display bundled offline data
  if (window.BUNDLED_INTERCLUB_DATA && !appState.interclubData) {
    appState.interclubData = window.BUNDLED_INTERCLUB_DATA;
  }

  initMatrixHeaders();
  if (appState.interclubSubtab === 'matrix') {
    renderInterclubMatrix();
  } else if (appState.interclubSubtab === 'diffRanking') {
    renderInterclubDiffRanking();
  } else {
    renderInterclubRanking();
  }

  // 2. Fetch live data from Google Drive API
  try {
    const res = await fetch(`${GOOGLE_DRIVE_API_URL}?type=interclub`);
    if (res.ok) {
      const gData = await res.json();
      if (gData && gData.players && gData.players.length > 0) {
        // Recompute / sanitize from latest match reports so Damen matches & unplayed 0-0 games NEVER count!
        const reportsSource = appState.matchReports || gData.matchReports || window.BUNDLED_MATCH_REPORTS || window.BUNDLED_INTERCLUB_DATA?.matchReports;
        const cleanPlayers = computeCleanInterclubPlayers(reportsSource);
        if (cleanPlayers && cleanPlayers.length >= gData.players.length) {
          gData.players = cleanPlayers;
        }
        appState.interclubData = gData;
        if (appState.interclubSubtab === 'matrix') {
          renderInterclubMatrix();
        } else if (appState.interclubSubtab === 'diffRanking') {
          renderInterclubDiffRanking();
        } else {
          renderInterclubRanking();
        }
      }
    }
  } catch (err) {}
}

// ========================================================
// AFTT Ranglistenpunkte Matrix Functions
// ========================================================

function initAfttHeaders() {
  if (!elements.afttHeaderRow) return;
  // Keep first 8 static columns: #, Vorname, Nachname, Klass., Gesamt, Saison TD, Saison, 👑 Siege
  while (elements.afttHeaderRow.children.length > 8) {
    elements.afttHeaderRow.removeChild(elements.afttHeaderRow.lastChild);
  }
  for (let w = 1; w <= 22; w++) {
    const th = document.createElement('th');
    th.className = 'col-week-th sortable';
    th.dataset.sort = `week_${w}`;
    th.title = `Sortieren nach Spieltag ${w} (Astoria A-F)`;
    th.innerHTML = `${w} <span class="sort-icon">⇅</span>`;
    th.addEventListener('click', () => {
      handleAfttSort(`week_${w}`);
    });
    elements.afttHeaderRow.appendChild(th);
  }
}

async function loadAfttRatingsData() {
  if (window.BUNDLED_AFTT_RATINGS_DATA && !appState.afttRatingsData) {
    appState.afttRatingsData = window.BUNDLED_AFTT_RATINGS_DATA;
  }

  initAfttHeaders();
  renderAfttRatingsMatrix();

  // 1. Try Google Drive Live API
  if (GOOGLE_DRIVE_API_URL) {
    try {
      const gRes = await fetch(`${GOOGLE_DRIVE_API_URL}?type=aftt`);
      if (gRes.ok) {
        const aData = await gRes.json();
        if (aData && aData.players && aData.players.length > 0) {
          // Merge weeklyDetails / weeklyDamenDetails / tournaments / officialAfttPointsNum from bundled data & Drive data
          // Neue Drive-Daten (dataVersion >= 2) sind vollständig und werden NICHT mit alten eingebauten Daten vermischt
          if (!(aData.dataVersion >= 2) && window.BUNDLED_AFTT_RATINGS_DATA?.players) {
            for (const gp of aData.players) {
              // Preserve raw official monthly AFTT points from Drive if not explicitly set yet
              if (gp.officialAfttPointsNum === undefined && gp.rankingPointsNum !== undefined && gp.startPoints === undefined) {
                gp.officialAfttPointsNum = gp.rankingPointsNum;
                gp.officialAfttPoints = gp.rankingPoints;
              }
              const bp = window.BUNDLED_AFTT_RATINGS_DATA.players.find(
                x => (gp.licence && x.licence === gp.licence) || x.name === gp.name
              );
              if (bp) {
                gp.weeklyDetails = Object.assign({}, bp.weeklyDetails || {}, gp.weeklyDetails || {});
                gp.weeklyDamenDetails = Object.assign({}, bp.weeklyDamenDetails || {}, gp.weeklyDamenDetails || {});
                if (bp.tournaments && bp.tournaments.length > 0 && (!gp.tournaments || gp.tournaments.length === 0)) {
                  gp.tournaments = bp.tournaments;
                }
                if (bp.seasonTournamentsPointsNum !== undefined && (!gp.seasonTournamentsPointsNum || gp.seasonTournamentsPointsNum === 0)) {
                  gp.seasonTournamentsPointsNum = bp.seasonTournamentsPointsNum;
                }
                gp.weeklyPoints = Object.assign({}, bp.weeklyPoints || {}, gp.weeklyPoints || {});
                gp.weeklyDamenPoints = Object.assign({}, bp.weeklyDamenPoints || {}, gp.weeklyDamenPoints || {});
                if (bp.startPoints !== undefined && gp.startPoints === undefined) {
                  gp.startPoints = bp.startPoints;
                }
                if (bp.officialAfttPointsNum !== undefined && gp.officialAfttPointsNum === undefined) {
                  gp.officialAfttPointsNum = bp.officialAfttPointsNum;
                  gp.officialAfttPoints = bp.officialAfttPoints;
                }
              }
            }
          }
          appState.afttRatingsData = aData;
          renderAfttRatingsMatrix();
        }
      }
    } catch (e) {}
  }
}

// Official AFTT 2026-2027 Equivalence Thresholds (Tableau d'équivalence Messieurs)
const AFTT_THEORETICAL_THRESHOLDS = [
  { rank: 'A',  maxPos: 20,    minPts: 2500 },
  { rank: 'B0', maxPos: 75,    minPts: 2150 },
  { rank: 'B2', maxPos: 230,   minPts: 1950 },
  { rank: 'B4', maxPos: 460,   minPts: 1830 },
  { rank: 'B6', maxPos: 945,   minPts: 1640 },
  { rank: 'C0', maxPos: 1475,  minPts: 1490 },
  { rank: 'C2', maxPos: 2155,  minPts: 1360 },
  { rank: 'C4', maxPos: 2995,  minPts: 1220 },
  { rank: 'C6', maxPos: 3880,  minPts: 1095 },
  { rank: 'D0', maxPos: 4795,  minPts: 980 },
  { rank: 'D2', maxPos: 5740,  minPts: 892 },
  { rank: 'D4', maxPos: 6775,  minPts: 785 },
  { rank: 'D6', maxPos: 7865,  minPts: 650 },
  { rank: 'E0', maxPos: 9005,  minPts: 525 },
  { rank: 'E2', maxPos: 10200, minPts: 400 },
  { rank: 'E4', maxPos: 11755, minPts: 250 },
  { rank: 'E6', maxPos: 14000, minPts: 125 },
  { rank: 'NC', maxPos: 99999, minPts: 0 }
];

function getTheoreticalRanking(p) {
  const mainRank = (p.ranking || 'NC').split('/')[0].trim();
  const pts = p.rankingPointsNum || 0;
  if (p.matches === 0 && (!p.seasonPointsNum || p.seasonPointsNum === 0)) {
    return mainRank;
  }
  if (pts < 125) return 'NC';
  // Klassierung in Klammern immer aus den selbst berechneten aktuellen Punkten ableiten.
  // (Die AFTT-Ranglistenposition "pos" beruht auf den offiziellen Punkten vom Monatsanfang und wird hier bewusst nicht verwendet.)
  for (const t of AFTT_THEORETICAL_THRESHOLDS) {
    if (pts >= t.minPts) return t.rank;
  }
  return 'NC';
}

function normalizeTokensKey(name) {
  return (name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .sort()
    .join('_');
}

function closeAfttMatchDetailsModal() {
  if (elements.afttDetailModal) {
    elements.afttDetailModal.classList.remove('open');
    elements.afttDetailModal.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
  }
}

function openAfttMatchDetailsModal(player, week, isDamen = false) {
  if (!elements.afttDetailModal || !player) return;

  const w = parseInt(week, 10);
  let detail = isDamen ? player.weeklyDamenDetails?.[w] : player.weeklyDetails?.[w];

  // Fallback to bundled data if live player object lacked weeklyDetails
  if (!detail && window.BUNDLED_AFTT_RATINGS_DATA?.players) {
    const bp = window.BUNDLED_AFTT_RATINGS_DATA.players.find(
      x => (player.licence && x.licence === player.licence) || x.name === player.name
    );
    if (bp) {
      detail = isDamen ? bp.weeklyDamenDetails?.[w] : bp.weeklyDetails?.[w];
    }
  }

  // Cross-reference with match_reports for team match info (Gegner-Mannschaft, H/A, S-U-N)
  const reportsMap = appState.matchReports || window.BUNDLED_MATCH_REPORTS || window.BUNDLED_INTERCLUB_DATA?.matchReports || {};
  const weekReports = reportsMap[w] || [];
  const pKey = normalizeTokensKey(player.name);

  let matchedReport = null;
  for (const r of weekReports) {
    const rIsDamen = r.teamLetter === 'Damen';
    if (rIsDamen !== !!isDamen) continue;
    const isAstHome = r.isHome !== undefined ? r.isHome : ((r.homeTeam || '').toLowerCase().includes('astoria'));
    const astPlayers = isAstHome ? (r.homePlayers || []) : (r.awayPlayers || []);
    if (astPlayers.some(ap => normalizeTokensKey(ap.name) === pKey)) {
      matchedReport = r;
      break;
    }
  }

  let oppTeamName = detail?.oppClub || 'Gegner';
  let astoriaTeamLabel = isDamen ? 'Astoria Damen' : 'Astoria';
  let isHome = true;
  let haFound = false;
  let sunCode = '-';
  let sunClass = 'draw';
  let teamScore = '';

  if (matchedReport) {
    isHome = matchedReport.isHome !== undefined ? matchedReport.isHome : ((matchedReport.homeTeam || '').toLowerCase().includes('astoria'));
    haFound = true;
    oppTeamName = isHome ? matchedReport.awayTeam : matchedReport.homeTeam;
    astoriaTeamLabel = matchedReport.astoriaTeam || (matchedReport.teamLetter === 'Damen' ? 'Astoria Damen' : `Astoria ${matchedReport.teamLetter}`);
    teamScore = matchedReport.score || '';

    let isWin = !!matchedReport.astoriaWon;
    let isDraw = !!matchedReport.isDraw;
    if (!isWin && !isDraw && teamScore.includes('-')) {
      const sp = teamScore.split('-').map(n => parseInt(n.trim(), 10));
      if (sp.length === 2 && !isNaN(sp[0]) && !isNaN(sp[1])) {
        const astS = isHome ? sp[0] : sp[1];
        const oppS = isHome ? sp[1] : sp[0];
        if (astS > oppS) isWin = true;
        else if (astS === oppS) isDraw = true;
      }
    }
    if (isWin) {
      sunCode = 'S';
      sunClass = 'win';
    } else if (isDraw) {
      sunCode = 'U';
      sunClass = 'draw';
    } else {
      sunCode = 'N';
      sunClass = 'loss';
    }
  } else if (detail?.oppClub) {
    // Fallback: look up in cachedWeeks / BUNDLED_WEEKS_DATA for week w
    const weekSchedule = appState.cachedWeeks?.[w] || window.BUNDLED_WEEKS_DATA?.[w] || [];
    const oppClubLower = detail.oppClub.toLowerCase();
    for (const t of weekSchedule) {
      if ((t.letter === 'Damen') !== !!isDamen) continue;
      const m = (t.matches || []).find(x => x.isAstoriaMatch && (x.home.toLowerCase().includes(oppClubLower) || x.away.toLowerCase().includes(oppClubLower)));
      if (m) {
        isHome = m.home.toLowerCase().includes('astoria');
        haFound = true;
        oppTeamName = isHome ? m.away : m.home;
        astoriaTeamLabel = t.letter === 'Damen' ? 'Astoria Damen' : `Astoria ${t.letter}`;
        teamScore = (m.score && m.score !== '-') ? m.score : '';
        if (teamScore.includes('-')) {
          const sp = teamScore.split('-').map(n => parseInt(n.trim(), 10));
          if (sp.length === 2 && !isNaN(sp[0]) && !isNaN(sp[1])) {
            const astS = isHome ? sp[0] : sp[1];
            const oppS = isHome ? sp[1] : sp[0];
            if (astS > oppS) { sunCode = 'S'; sunClass = 'win'; }
            else if (astS === oppS) { sunCode = 'U'; sunClass = 'draw'; }
            else { sunCode = 'N'; sunClass = 'loss'; }
          }
        }
        break;
      }
    }
  }

  // Reconstruct individual matches from matchedReport if detail.matches is absent
  let matchesList = detail?.matches || [];
  if (matchesList.length === 0 && matchedReport && matchedReport.games) {
    const isAstHome = matchedReport.isHome !== undefined ? matchedReport.isHome : ((matchedReport.homeTeam || '').toLowerCase().includes('astoria'));
    const reconstructed = [];
    for (const g of matchedReport.games) {
      const myNameInG = isAstHome ? g.homePlayer : g.awayPlayer;
      if (normalizeTokensKey(myNameInG) === pKey) {
        const oppName = isAstHome ? g.awayPlayer : g.homePlayer;
        const oppRanking = (isAstHome ? g.awayRanking : g.homeRanking) || 'NC';
        const won = isAstHome ? (g.winner === 'home') : (g.winner === 'away');
        const setsScore = g.setsScore || (won ? '3-0' : '0-3');
        const oppPtsNum = getPlayerAfttPointsNum(oppName);
        const myOfficialPts = player.officialAfttPointsNum !== undefined ? player.officialAfttPointsNum : player.rankingPointsNum;
        let delta = 0;
        if (typeof calculateAfttMatchPoints === 'function' && myOfficialPts && oppPtsNum) {
          delta = calculateAfttMatchPoints(myOfficialPts, oppPtsNum, won).delta;
        }
        reconstructed.push({
          oppName,
          oppRanking,
          oppPoints: oppPtsNum,
          score: setsScore,
          won,
          delta
        });
      }
    }
    matchesList = reconstructed;
  }

  const totalVal = isDamen
    ? (player.weeklyDamenPoints?.[w] ?? detail?.totalDelta ?? 0)
    : (player.weeklyPoints?.[w] ?? detail?.totalDelta ?? 0);

  const theoRank = getTheoreticalRanking(player);
  elements.afttDetailBadge.textContent = `Spieltag ${w} · ${astoriaTeamLabel}${detail?.date ? ' · ' + detail.date : ''}`;
  elements.afttDetailTitle.textContent = player.name;
  elements.afttDetailSubtitle.textContent = `Klassierung: ${player.ranking} (${theoRank}) · ${player.rankingPoints} Pkt.`;

  const haBadgeHtml = haFound
    ? `<span class="aftt-ha-pill ${isHome ? 'ha-home' : 'ha-away'}" title="${isHome ? 'Heimspiel' : 'Auswärtsspiel'}">${isHome ? 'H' : 'A'} <small>(${isHome ? 'Heim' : 'Auswärts'})</small></span>`
    : `<span class="aftt-ha-pill ha-home">H/A</span>`;

  const sunBadgeHtml = sunCode !== '-'
    ? `<span class="aftt-sun-pill sun-${sunClass}">${sunCode}${teamScore ? ' (' + teamScore + ')' : ''}</span>`
    : `<span class="aftt-sun-pill sun-draw">-</span>`;

  elements.afttDetailTeamHeader.innerHTML = `
    <div class="aftt-detail-team-item">
      <span class="aftt-detail-label">Gegner:</span>
      <strong class="aftt-detail-opp-team">${oppTeamName}</strong>
    </div>
    <div class="aftt-detail-team-badges">
      ${haBadgeHtml}
      ${sunBadgeHtml}
    </div>
  `;

  let winsCount = 0;
  let lossesCount = 0;

  if (matchesList.length > 0) {
    elements.afttDetailMatchesTbody.innerHTML = matchesList.map(m => {
      if (m.won) winsCount++;
      else lossesCount++;

      let rClass = 'rank-c';
      const cleanR = (m.oppRanking || 'NC').toUpperCase();
      if (cleanR.startsWith('B')) rClass = 'rank-b';
      else if (cleanR.startsWith('D')) rClass = 'rank-d';
      else if (cleanR.startsWith('E') || cleanR.startsWith('N')) rClass = 'rank-e';

      const oppPtsFormatted = m.oppPoints
        ? m.oppPoints.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : '-';

      const snHtml = `<span class="aftt-sn-pill ${m.won ? 'sn-win' : 'sn-loss'}">${m.won ? 'S' : 'N'} <small>(${m.score || (m.won ? '3-0' : '0-3')})</small></span>`;

      const deltaSign = m.delta > 0 ? '+' : '';
      const deltaClass = m.delta > 0 ? 'pts-pos' : (m.delta < 0 ? 'pts-neg' : 'pts-zero');
      const deltaFormatted = `${deltaSign}${m.delta.toString().replace('.', ',')} Pkt`;

      return `
        <tr>
          <td style="text-align: left; font-weight: 600; color: #1e293b;">${m.oppName}</td>
          <td><span class="ranking-badge ${rClass}">${m.oppRanking || 'NC'}</span></td>
          <td style="font-variant-numeric: tabular-nums; color: #475569; font-weight: 600;">${oppPtsFormatted}</td>
          <td>${snHtml}</td>
          <td style="text-align: right;"><span class="pts-badge ${deltaClass}">${deltaFormatted}</span></td>
        </tr>
      `;
    }).join('');
  } else {
    elements.afttDetailMatchesTbody.innerHTML = `
      <tr>
        <td colspan="5" style="padding: 18px; text-align: center; color: #64748b;">
          Keine Einzel-Details für diesen Spieltag gefunden (Gesamt: ${totalVal > 0 ? '+' : ''}${totalVal.toString().replace('.', ',')} Pkt.)
        </td>
      </tr>
    `;
  }

  const totalSign = totalVal > 0 ? '+' : '';
  const totalClass = totalVal > 0 ? 'pts-pos' : (totalVal < 0 ? 'pts-neg' : 'pts-zero');
  elements.afttDetailMatchesTfoot.innerHTML = `
    <tr class="aftt-detail-tfoot-row">
      <td colspan="3" style="text-align: left; font-weight: 700; color: #1e293b;">Gesamt Spieltag ${w}</td>
      <td style="font-weight: 700; color: #475569;">${matchesList.length > 0 ? `${winsCount}S / ${lossesCount}N` : '-'}</td>
      <td style="text-align: right;"><span class="pts-badge ${totalClass}" style="font-size: 0.85rem; padding: 4px 9px;">${totalSign}${totalVal.toString().replace('.', ',')} Pkt</span></td>
    </tr>
  `;

  elements.afttDetailModal.classList.add('open');
  elements.afttDetailModal.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
}

function openAfttTournamentModal(player) {
  if (!elements.afttDetailModal || !player) return;

  const tournaments = player.tournaments || [];
  const theoRank = getTheoreticalRanking(player);

  elements.afttDetailBadge.textContent = `Turniere & Critérium · Saison 2026/2027`;
  elements.afttDetailTitle.textContent = player.name;
  elements.afttDetailSubtitle.textContent = `Klassierung: ${player.ranking} (${theoRank}) · ${player.rankingPoints} Pkt.`;

  const totalDelta = player.seasonTournamentsPointsNum || 0;
  const totalSign = totalDelta > 0 ? '+' : '';
  const totalClass = totalDelta > 0 ? 'pts-pos' : (totalDelta < 0 ? 'pts-neg' : 'pts-zero');

  elements.afttDetailTeamHeader.innerHTML = `
    <div class="aftt-detail-team-item">
      <span class="aftt-detail-label">Turnier-Teilnahmen:</span>
      <strong class="aftt-detail-opp-team">${tournaments.length} Veranstaltung${tournaments.length === 1 ? '' : 'en'}</strong>
    </div>
    <div class="aftt-detail-team-badges">
      <span class="pts-badge ${totalClass}" style="font-size:0.85rem; padding: 4px 10px;">Turnier-Saldo: ${totalSign}${totalDelta.toFixed(1).replace('.', ',')} Pkt</span>
    </div>
  `;

  let winsCount = 0;
  let lossesCount = 0;
  let allMatchesRows = '';

  tournaments.forEach(t => {
    const tDelta = t.totalDelta || 0;
    const tSign = tDelta > 0 ? '+' : '';
    const tClass = tDelta > 0 ? 'pts-pos' : (tDelta < 0 ? 'pts-neg' : 'pts-zero');

    allMatchesRows += `
      <tr style="background: #f8fafc; border-top: 2px solid #cbd5e1;">
        <td colspan="4" style="text-align: left; font-weight: 700; color: #1e293b; padding: 8px 10px;">
          🏆 ${t.oppClub || t.matchCode || 'Turnier'} <small style="color:#64748b; font-weight:normal;">(${t.date || ''})</small>
        </td>
        <td style="text-align: right; padding: 8px 10px;">
          <span class="pts-badge ${tClass}">${tSign}${tDelta.toFixed(1).replace('.', ',')} Pkt</span>
        </td>
      </tr>
    `;

    (t.matches || []).forEach(m => {
      if (m.won) winsCount++;
      else lossesCount++;

      let rClass = 'rank-c';
      const cleanR = (m.oppRanking || 'NC').toUpperCase();
      if (cleanR.startsWith('B')) rClass = 'rank-b';
      else if (cleanR.startsWith('D')) rClass = 'rank-d';
      else if (cleanR.startsWith('E') || cleanR.startsWith('N')) rClass = 'rank-e';

      const oppPtsFormatted = m.oppPoints
        ? m.oppPoints.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : '-';

      const snHtml = `<span class="aftt-sn-pill ${m.won ? 'sn-win' : 'sn-loss'}">${m.won ? 'S' : 'N'} <small>(${m.score || (m.won ? '3-0' : '0-3')})</small></span>`;
      const deltaSign = m.delta > 0 ? '+' : '';
      const deltaClass = m.delta > 0 ? 'pts-pos' : (m.delta < 0 ? 'pts-neg' : 'pts-zero');
      const deltaFormatted = `${deltaSign}${m.delta.toString().replace('.', ',')} Pkt`;

      allMatchesRows += `
        <tr>
          <td style="text-align: left; font-weight: 600; color: #1e293b; padding-left: 20px;">${m.oppName}</td>
          <td><span class="ranking-badge ${rClass}">${m.oppRanking || 'NC'}</span></td>
          <td style="font-variant-numeric: tabular-nums; color: #475569; font-weight: 600;">${oppPtsFormatted}</td>
          <td>${snHtml}</td>
          <td style="text-align: right;"><span class="pts-badge ${deltaClass}">${deltaFormatted}</span></td>
        </tr>
      `;
    });
  });

  elements.afttDetailMatchesTbody.innerHTML = allMatchesRows || `<tr><td colspan="5" style="text-align:center; padding:18px; color:#64748b;">Keine Turnier-Einzelspiele gefunden.</td></tr>`;

  elements.afttDetailMatchesTfoot.innerHTML = `
    <tr class="aftt-detail-tfoot-row">
      <td colspan="3" style="text-align: left; font-weight: 700; color: #1e293b;">Gesamt Turniere / Critérium</td>
      <td style="font-weight: 700; color: #475569;">${winsCount}S / ${lossesCount}N</td>
      <td style="text-align: right;"><span class="pts-badge ${totalClass}" style="font-size: 0.85rem; padding: 4px 9px;">${totalSign}${totalDelta.toFixed(1).replace('.', ',')} Pkt</span></td>
    </tr>
  `;

  elements.afttDetailModal.classList.add('open');
  elements.afttDetailModal.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
}

function handleAfttSort(col) {
  if (appState.afttSort.column === col) {
    appState.afttSort.direction = appState.afttSort.direction === 'asc' ? 'desc' : 'asc';
  } else {
    appState.afttSort.column = col;
    appState.afttSort.direction = (col === 'name' || col === 'firstName' || col === 'lastName' || col === 'ranking' || col === 'rank') ? 'asc' : 'desc';
  }
  renderAfttRatingsMatrix();
}

// Automatische Ergänzung noch fehlender Spieltagspunkte direkt aus den vorhandenen Spielberichten (matchReports)
// WICHTIG: Als Grundlage dienen immer die offiziellen Punkte zum Monatswechsel (officialAfttPointsNum)!
function enrichAfttPlayersWithMatchReports(players) {
  if (!Array.isArray(players) || players.length === 0) return;

  // 1. Ensure officialAfttPointsNum is preserved on every player BEFORE any live recalculation
  players.forEach(p => {
    if (p.officialAfttPointsNum === undefined) {
      const bp = window.BUNDLED_AFTT_RATINGS_DATA?.players?.find(
        x => (p.licence && x.licence === p.licence) || x.name === p.name
      );
      if (bp && bp.officialAfttPointsNum !== undefined) {
        p.officialAfttPointsNum = bp.officialAfttPointsNum;
        p.officialAfttPoints = bp.officialAfttPoints;
      } else if (p.rankingPointsNum !== undefined) {
        p.officialAfttPointsNum = p.rankingPointsNum;
        p.officialAfttPoints = p.rankingPoints;
      }
    }
    if (!p.weeklyPoints) p.weeklyPoints = {};
    if (!p.weeklyDamenPoints) p.weeklyDamenPoints = {};
    if (!p.weeklyDetails) p.weeklyDetails = {};
    if (!p.weeklyDamenDetails) p.weeklyDamenDetails = {};
  });

  const reportsRaw = appState.matchReports || window.BUNDLED_MATCH_REPORTS || window.BUNDLED_INTERCLUB_DATA?.matchReports;
  if (!reportsRaw || typeof reportsRaw !== 'object') return;
  const reportsMap = reportsRaw.reports || reportsRaw;

  const playerByKey = new Map();
  players.forEach(p => {
    playerByKey.set(normalizeTokensKey(p.name), p);
  });

  for (const [wKey, wReports] of Object.entries(reportsMap)) {
    const w = parseInt(wKey, 10);
    if (isNaN(w) || w < 1 || w > 22 || !Array.isArray(wReports)) continue;

    for (const r of wReports) {
      const isDamen = r.teamLetter === 'Damen';
      const isAstHome = r.isHome !== undefined ? r.isHome : ((r.homeTeam || '').toLowerCase().includes('astoria'));
      const oppClubName = isAstHome ? r.awayTeam : r.homeTeam;

      const gamesByAstoriaPlayer = new Map();
      for (const g of (r.games || [])) {
        const hSets = parseInt(g.homeSets, 10) || 0;
        const aSets = parseInt(g.awaySets, 10) || 0;
        if (hSets === 0 && aSets === 0) continue; // Skip unplayed / 0-0 games

        const myName = isAstHome ? g.homePlayer : g.awayPlayer;
        const oppName = isAstHome ? g.awayPlayer : g.homePlayer;
        const myRank = isAstHome ? g.homeRanking : g.awayRanking;
        const oppRank = isAstHome ? g.awayRanking : g.homeRanking;
        if (!myName || !oppName || myName.includes('/') || oppName.includes('/')) continue; // Skip doubles
        if (isDamen && !myRank && !oppRank) continue;

        const pKey = normalizeTokensKey(myName);
        if (!gamesByAstoriaPlayer.has(pKey)) gamesByAstoriaPlayer.set(pKey, []);
        gamesByAstoriaPlayer.get(pKey).push({
          oppName,
          oppRanking: oppRank || 'NC',
          mySets: isAstHome ? hSets : aSets,
          oppSets: isAstHome ? aSets : hSets,
          won: isAstHome ? (hSets > aSets) : (aSets > hSets)
        });
      }

      for (const [pKey, pGames] of gamesByAstoriaPlayer.entries()) {
        const p = playerByKey.get(pKey);
        if (!p || pGames.length === 0) continue;

        const targetPointsObj = isDamen ? p.weeklyDamenPoints : p.weeklyPoints;
        const targetDetailsObj = isDamen ? p.weeklyDamenDetails : p.weeklyDetails;

        // Falls die Punkte dieses Spieltags noch nicht von AFTT fiche.php eingetragen wurden,
        // direkt auf Basis der offiziellen Punkte zum Monatswechsel (officialAfttPointsNum) berechnen!
        if (targetPointsObj[w] === undefined) {
          const myOfficialPts = p.officialAfttPointsNum !== undefined ? p.officialAfttPointsNum : p.rankingPointsNum;
          const individualMatches = [];
          let totalDelta = 0;

          for (const gm of pGames) {
            const oppPts = getPlayerAfttPointsNum(gm.oppName);
            let delta = 0;
            if (typeof calculateAfttMatchPoints === 'function' && myOfficialPts > 0 && oppPts > 0) {
              delta = Math.round(calculateAfttMatchPoints(myOfficialPts, oppPts, gm.won, 1.0, 0.8).delta * 10) / 10;
            }
            totalDelta = Math.round((totalDelta + delta) * 10) / 10;
            individualMatches.push({
              oppName: gm.oppName,
              oppRanking: gm.oppRanking || 'NC',
              oppPoints: oppPts,
              score: `${gm.mySets}-${gm.oppSets}`,
              won: gm.won,
              delta
            });
          }

          targetPointsObj[w] = totalDelta;
          targetDetailsObj[w] = {
            date: r.date || '',
            matchCode: `Spieltag ${w}`,
            oppClub: oppClubName || r.opponent || '',
            totalDelta,
            matches: individualMatches
          };
        }
      }
    }
  }
}

function renderAfttRatingsMatrix() {
  if (!appState.afttRatingsData?.players) return;

  const data = appState.afttRatingsData;
  let players = [...data.players];

  // Ergänze bereits gespielte Begegnungen aus den Spielberichten (Basis: Punkte zum Monatswechsel!)
  enrichAfttPlayersWithMatchReports(players);

  // Recalculate seasonPointsNum dynamically from weeklyPoints, weeklyDamenPoints & tournaments to ensure 100% exact match
  players.forEach(p => {
    let sumH = 0;
    for (const v of Object.values(p.weeklyPoints || {})) sumH += v;
    let sumD = 0;
    for (const v of Object.values(p.weeklyDamenPoints || {})) sumD += v;

    // Ermittle Turnierpunkte sicher (aus Array, Property oder Bundled-Fallback)
    let sumT = 0;
    if (Array.isArray(p.tournaments) && p.tournaments.length > 0) {
      for (const t of p.tournaments) sumT += (t.totalDelta || 0);
    } else if (p.seasonTournamentsPointsNum) {
      sumT = p.seasonTournamentsPointsNum;
    } else if (!(data.dataVersion >= 2) && window.BUNDLED_AFTT_RATINGS_DATA?.players) {
      const bp = window.BUNDLED_AFTT_RATINGS_DATA.players.find(
        x => (p.licence && x.licence === p.licence) || x.name === p.name
      );
      if (bp) {
        if (bp.seasonTournamentsPointsNum) sumT = bp.seasonTournamentsPointsNum;
        if (!p.tournaments && bp.tournaments) p.tournaments = bp.tournaments;
      }
    }

    p.seasonHerrenPointsNum = Math.round(sumH * 10) / 10;
    p.seasonDamenPointsNum = Math.round(sumD * 10) / 10;
    p.seasonTournamentsPointsNum = Math.round(sumT * 10) / 10;

    // WICHTIG: SAISON TD ist die wirkliche Gesamtsumme der Saison (Herren + Damen + Turniere)!
    p.seasonPointsNum = Math.round((p.seasonHerrenPointsNum + p.seasonDamenPointsNum + p.seasonTournamentsPointsNum) * 10) / 10;
    p.seasonPoints = (p.seasonPointsNum > 0 ? '+' : '') + p.seasonPointsNum.toFixed(2).replace('.', ',');

    // WICHTIG: Echte Gesamtpunkte dynamisch berechnen (für die Ranglistenpunkte-Übersicht),
    // während officialAfttPointsNum unverändert als gültige Monatswechsel-Basis für den Rechner bleibt!
    if (p.startPoints !== undefined) {
      p.rankingPointsNum = Math.max(0, Math.round((p.startPoints + p.seasonPointsNum) * 100) / 100); // weniger als 0 Punkte gibt es nicht
      p.rankingPoints = p.rankingPointsNum.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
  });

  // Dynamisch Spieltagsgewinner (weekWinners) & dayWinsCount für alle Spieltage 1-22 aktualisieren
  const dynamicWeekWinners = {};
  for (let w = 1; w <= 22; w++) {
    let maxGain = -9999;
    const participants = [];
    for (const p of players) {
      if (p.weeklyPoints && p.weeklyPoints[w] !== undefined) {
        const val = p.weeklyPoints[w];
        participants.push({ name: p.name, val });
        if (val > maxGain) maxGain = val;
      }
    }
    if (maxGain > 0) {
      const winners = participants.filter(x => Math.abs(x.val - maxGain) < 0.01).map(x => x.name);
      dynamicWeekWinners[w] = { maxGain, winners };
    }
  }
  data.weekWinners = dynamicWeekWinners;

  players.forEach(p => {
    p.dayWinsCount = 0;
    p.wonWeeks = [];
    for (const [w, wData] of Object.entries(dynamicWeekWinners)) {
      if (wData.winners.includes(p.name)) {
        p.dayWinsCount++;
        p.wonWeeks.push(parseInt(w, 10));
      }
    }
  });

  // Re-Rank aller Spieler nach den echten aktuellen Gesamtpunkten
  const allRankSorted = [...players].sort((a, b) => (b.rankingPointsNum || 0) - (a.rankingPointsNum || 0));
  allRankSorted.forEach((p, idx) => {
    p.rank = idx + 1;
  });

  if (elements.afttTotalMembersCount) {
    elements.afttTotalMembersCount.textContent = `${players.length}`;
  }

  // Filter
  if (appState.afttFilter && appState.afttFilter.trim()) {
    const q = appState.afttFilter.trim().toLowerCase();
    players = players.filter(p =>
      p.name.toLowerCase().includes(q) ||
      p.ranking.toLowerCase().includes(q) ||
      getTheoreticalRanking(p).toLowerCase().includes(q) ||
      (p.rankingPoints && p.rankingPoints.toLowerCase().includes(q))
    );
  }

  // Sort
  const { column, direction } = appState.afttSort;
  const mult = direction === 'asc' ? 1 : -1;

  players.sort((a, b) => {
    if (column === 'rank') {
      return (a.rank - b.rank) * mult;
    } else if (column === 'firstName') {
      const fnA = (a.name || '').trim().split(/\s+/)[0] || '';
      const fnB = (b.name || '').trim().split(/\s+/)[0] || '';
      return fnA.localeCompare(fnB) * mult;
    } else if (column === 'lastName') {
      const lnA = (a.name || '').trim().split(/\s+/).slice(1).join(' ') || a.name;
      const lnB = (b.name || '').trim().split(/\s+/).slice(1).join(' ') || b.name;
      return lnA.localeCompare(lnB) * mult;
    } else if (column === 'name') {
      return a.name.localeCompare(b.name) * mult;
    } else if (column === 'ranking') {
      const wA = RANKING_WEIGHT[a.ranking.split('/')[0].trim()] || 99;
      const wB = RANKING_WEIGHT[b.ranking.split('/')[0].trim()] || 99;
      if (wA !== wB) return (wA - wB) * mult;
    } else if (column === 'points') {
      if (b.rankingPointsNum !== a.rankingPointsNum) {
        return (a.rankingPointsNum - b.rankingPointsNum) * mult;
      }
    } else if (column === 'seasonPoints' || column === 'seasonTd') {
      if (b.seasonPointsNum !== a.seasonPointsNum) {
        return (a.seasonPointsNum - b.seasonPointsNum) * mult;
      }
    } else if (column === 'season' || column === 'seasonHerrenPoints') {
      const hA = a.seasonHerrenPointsNum !== undefined ? a.seasonHerrenPointsNum : a.seasonPointsNum;
      const hB = b.seasonHerrenPointsNum !== undefined ? b.seasonHerrenPointsNum : b.seasonPointsNum;
      if (hB !== hA) {
        return (hA - hB) * mult;
      }
    } else if (column === 'dayWins') {
      if (b.dayWinsCount !== a.dayWinsCount) {
        return (a.dayWinsCount - b.dayWinsCount) * mult;
      }
    } else if (column.startsWith('week_')) {
      const w = parseInt(column.replace('week_', ''), 10);
      const valA = a.weeklyPoints && a.weeklyPoints[w] !== undefined ? a.weeklyPoints[w] : -9999;
      const valB = b.weeklyPoints && b.weeklyPoints[w] !== undefined ? b.weeklyPoints[w] : -9999;
      if (valA !== valB) return (valA - valB) * mult;
    }
    return (b.rankingPointsNum - a.rankingPointsNum);
  });

  // Update header indicators
  document.querySelectorAll('#afttHeaderRow th.sortable').forEach(th => {
    const field = th.dataset.sort;
    const icon = th.querySelector('.sort-icon');
    if (field === column) {
      th.classList.add('active');
      if (icon) icon.textContent = direction === 'asc' ? '▲' : '▼';
    } else {
      th.classList.remove('active');
      if (icon) icon.textContent = '⇅';
    }
  });

  if (!elements.afttTableBody) return;
  elements.afttTableBody.innerHTML = '';
  if (players.length === 0) {
    elements.afttTableBody.innerHTML = `<tr><td colspan="30" style="padding:24px; text-align:center; color:#64748b;">Keine Spieler gefunden</td></tr>`;
    return;
  }

  const weekWinners = data.weekWinners || {};

  players.forEach((p) => {
    const tr = document.createElement('tr');

    let podiumDisplay = `<span class="col-rank">${p.rank}</span>`;
    if (p.rank === 1) podiumDisplay = `<span class="podium-icon podium-1">🥇 1</span>`;
    else if (p.rank === 2) podiumDisplay = `<span class="podium-icon podium-2">🥈 2</span>`;
    else if (p.rank === 3) podiumDisplay = `<span class="podium-icon podium-3">🥉 3</span>`;

    const mainRank = p.ranking.split('/')[0].trim();
    let rankClass = 'rank-c';
    if (mainRank.startsWith('B')) rankClass = 'rank-b';
    else if (mainRank.startsWith('D')) rankClass = 'rank-d';
    else if (mainRank.startsWith('E')) rankClass = 'rank-e';
    else if (mainRank.startsWith('N')) rankClass = 'rank-e';

    const theoRank = getTheoreticalRanking(p);
    const curWeight = RANKING_WEIGHT[mainRank] || 99;
    const theoWeight = RANKING_WEIGHT[theoRank] || 99;
    let theoClass = 'theo-same';
    let theoTitle = `Theoretische Klassierung laut AFTT-Tabelle: ${theoRank}`;
    if (theoWeight < curWeight) {
      theoClass = 'theo-up';
      theoTitle = `Theoretisch höhere Klassierung erreicht: ${theoRank} (aktuell ${mainRank})`;
    } else if (theoWeight > curWeight) {
      theoClass = 'theo-down';
      theoTitle = `Theoretische Klassierung laut AFTT-Tabelle: ${theoRank} (aktuell ${mainRank})`;
    }

    const dayWinsDisplay = p.dayWinsCount > 0 
      ? `<span class="day-winner-count-badge" title="${p.dayWinsCount}× Spieltagsbester (Astoria A-F)">👑 ${p.dayWinsCount}×</span>` 
      : `<span style="color:#94a3b8; font-size:0.75rem;">-</span>`;

    // 1. Saison TD: Gesamtsumme inkl. Damenliga und Turniere
    let seasonTdDisplay = '';
    const tdVal = p.seasonPointsNum !== undefined ? p.seasonPointsNum : 0;
    if (tdVal > 0) {
      seasonTdDisplay = `<span class="season-pts-badge season-pos">+${tdVal.toFixed(1).replace('.', ',')}</span>`;
    } else if (tdVal < 0) {
      seasonTdDisplay = `<span class="season-pts-badge season-neg">${tdVal.toFixed(1).replace('.', ',')}</span>`;
    } else {
      seasonTdDisplay = `<span class="season-pts-badge season-zero">0,0</span>`;
    }
    if (p.seasonDamenPointsNum !== 0) {
      const dSign = p.seasonDamenPointsNum > 0 ? '+' : '';
      seasonTdDisplay += `<div class="damen-season-sub" title="Davon in Damenmannschaft erspielt">👩 ${dSign}${p.seasonDamenPointsNum.toFixed(1).replace('.', ',')}</div>`;
    }
    if (p.seasonTournamentsPointsNum !== 0) {
      const tSign = p.seasonTournamentsPointsNum > 0 ? '+' : '';
      const tTitles = (p.tournaments || []).map(t => `${t.oppClub || t.matchCode || 'Turnier'} (${t.totalDelta > 0 ? '+' : ''}${t.totalDelta})`).join(', ');
      seasonTdDisplay += `<div class="tournament-season-sub pts-clickable-tournament" title="Klicken für Turnier-Details · ${tTitles}">🏆 ${tSign}${p.seasonTournamentsPointsNum.toFixed(1).replace('.', ',')}</div>`;
    }

    // 2. Saison: Summe nur aus den regulären Einzelspieltagen der Herren-/Gemischtliga (Astoria A-F)
    let seasonHerrenDisplay = '';
    const hVal = p.seasonHerrenPointsNum !== undefined ? p.seasonHerrenPointsNum : p.seasonPointsNum;
    if (hVal > 0) {
      seasonHerrenDisplay = `<span class="season-pts-badge season-pos">+${hVal.toFixed(1).replace('.', ',')}</span>`;
    } else if (hVal < 0) {
      seasonHerrenDisplay = `<span class="season-pts-badge season-neg">${hVal.toFixed(1).replace('.', ',')}</span>`;
    } else {
      seasonHerrenDisplay = `<span class="season-pts-badge season-zero">0,0</span>`;
    }

    const nameParts = (p.name || '').trim().split(/\s+/);
    const firstName = nameParts[0] || '';
    const lastName = nameParts.slice(1).join(' ') || '';

    let rowHtml = `
      <td class="col-sticky col-sticky-rank">${podiumDisplay}</td>
      <td class="col-sticky col-sticky-firstname" title="${p.name}"><strong>${firstName}</strong></td>
      <td class="col-lastname" title="${p.name}"><strong>${lastName}</strong></td>
      <td class="col-klass"><span class="ranking-badge ${rankClass}">${p.ranking}</span> <span class="theo-rank-badge ${theoClass}" title="${theoTitle}">(${theoRank})</span></td>
      <td class="col-aftt-pts" title="Offiziell zum Monatswechsel: ${p.officialAfttPointsNum !== undefined ? p.officialAfttPointsNum.toFixed(2).replace('.', ',') : '-'} · Saisonstart: ${p.startPoints !== undefined ? p.startPoints.toFixed(2).replace('.', ',') : '-'} · Saison TD: ${p.seasonPoints || '0,00'}"><strong style="color:var(--primary-navy);">${p.rankingPoints}</strong></td>
      <td class="col-season" title="Saison TD: Alle Saisonpunkte inkl. Damenliga und Turniere">${seasonTdDisplay}</td>
      <td class="col-season" title="Saison: Summe nur aus den Einzelspieltagen der normalen Herren-/Gemischtliga (Astoria A-F)">${seasonHerrenDisplay}</td>
      <td class="col-crown">${dayWinsDisplay}</td>
    `;

    // Render Weeks 1 to 22
    for (let w = 1; w <= 22; w++) {
      const valHerren = p.weeklyPoints ? p.weeklyPoints[w] : undefined;
      const valDamen = p.weeklyDamenPoints ? p.weeklyDamenPoints[w] : undefined;
      const isWinner = weekWinners[w] && weekWinners[w].winners.includes(p.name);

      let cellHerren = '<span class="pts-empty">-</span>';
      if (valHerren !== undefined) {
        if (isWinner) {
          cellHerren = `<span class="pts-badge pts-day-winner pts-clickable" data-week="${w}" data-damen="0" title="Klicken für Einzel-Details · Spieltagsbester an Spieltag ${w} (+${valHerren} Pkt)">👑 +${valHerren}</span>`;
        } else if (valHerren > 0) {
          const highClass = valHerren >= 20 ? 'pts-high' : 'pts-pos';
          cellHerren = `<span class="pts-badge ${highClass} pts-clickable" data-week="${w}" data-damen="0" title="Klicken für Einzel-Details an Spieltag ${w}">+${valHerren}</span>`;
        } else if (valHerren === 0) {
          cellHerren = `<span class="pts-badge pts-zero pts-clickable" data-week="${w}" data-damen="0" title="Klicken für Einzel-Details an Spieltag ${w}">0</span>`;
        } else {
          cellHerren = `<span class="pts-badge pts-neg pts-clickable" data-week="${w}" data-damen="0" title="Klicken für Einzel-Details an Spieltag ${w}">${valHerren}</span>`;
        }
      }

      let cellDamenHtml = '';
      if (valDamen !== undefined) {
        const dSign = valDamen > 0 ? '+' : '';
        const dClass = valDamen > 0 ? 'damen-sub-pos' : (valDamen < 0 ? 'damen-sub-neg' : 'damen-sub-zero');
        cellDamenHtml = `<span class="damen-cell-sub ${dClass} pts-clickable" data-week="${w}" data-damen="1" title="Klicken für Damen-Einzel-Details an Spieltag ${w}: ${dSign}${valDamen} Pkt">👩 ${dSign}${valDamen}</span>`;
      }

      rowHtml += `<td class="col-week-td">${cellHerren}${cellDamenHtml}</td>`;
    }

    tr.innerHTML = rowHtml;

    // Attach click handler for weekly points badges in this row
    tr.querySelectorAll('.pts-clickable').forEach(badge => {
      badge.addEventListener('click', (e) => {
        e.stopPropagation();
        const wk = parseInt(badge.dataset.week, 10);
        const isD = badge.dataset.damen === '1';
        openAfttMatchDetailsModal(p, wk, isD);
      });
    });

    // Attach click handler for tournament points badges in this row
    tr.querySelectorAll('.pts-clickable-tournament').forEach(badge => {
      badge.addEventListener('click', (e) => {
        e.stopPropagation();
        openAfttTournamentModal(p);
      });
    });

    elements.afttTableBody.appendChild(tr);
  });

  setTimeout(updateMatrixScrollTracks, 50);
}

// Horizontal Scrolling & Dual Scrollbars for Desktop & Mobile
function scrollMatrixTo(type, target) {
  const wrapper = type === 'aftt'
    ? document.getElementById('afttMatrixWrapper')
    : document.getElementById('interclubMatrixWrapper');
  if (!wrapper) return;

  if (target === 'start') {
    wrapper.scrollTo({ left: 0, behavior: 'smooth' });
  } else if (target === 'end') {
    wrapper.scrollTo({ left: wrapper.scrollWidth, behavior: 'smooth' });
  } else if (target === 'current') {
    const curWeek = appState.currentWeek || 7;
    const targetTh = type === 'aftt'
      ? document.querySelector(`#afttHeaderRow th[data-sort="week_${curWeek}"]`)
      : document.querySelector(`#matrixHeaderRow th[data-week="${curWeek}"]`);
    if (targetTh) {
      const offset = targetTh.offsetLeft - 150;
      wrapper.scrollTo({ left: Math.max(0, offset), behavior: 'smooth' });
    } else {
      const approx = (curWeek - 1) * 55;
      wrapper.scrollTo({ left: approx, behavior: 'smooth' });
    }
  }
}
window.scrollMatrixTo = scrollMatrixTo;

function enableDragScroll(el) {
  if (!el) return;
  let isDown = false;
  let startX = 0;
  let scrollLeft = 0;
  let hasMoved = false;

  el.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || e.target.closest('input, button, select, a')) return;
    isDown = true;
    hasMoved = false;
    startX = e.pageX - el.offsetLeft;
    scrollLeft = el.scrollLeft;
    el.style.cursor = 'grabbing';
    el.style.userSelect = 'none';
  });

  window.addEventListener('mouseup', () => {
    if (isDown) {
      isDown = false;
      el.style.cursor = '';
      el.style.removeProperty('user-select');
    }
  });

  el.addEventListener('mousemove', (e) => {
    if (!isDown) return;
    const x = e.pageX - el.offsetLeft;
    const walk = (x - startX) * 1.5;
    if (Math.abs(walk) > 4) {
      hasMoved = true;
      el.scrollLeft = scrollLeft - walk;
    }
  });

  el.addEventListener('click', (e) => {
    if (hasMoved) {
      e.stopPropagation();
      hasMoved = false;
    }
  }, true);
}

function initMatrixScrollbar(wrapperId, topBarId, topInnerId, floatBarId, floatInnerId) {
  const wrapper = document.getElementById(wrapperId);
  const topBar = document.getElementById(topBarId);
  const topInner = document.getElementById(topInnerId);
  const floatBar = document.getElementById(floatBarId);
  const floatInner = document.getElementById(floatInnerId);

  if (!wrapper) return;

  function updateWidths() {
    const sw = wrapper.scrollWidth;
    if (topInner) topInner.style.width = `${sw}px`;
    if (floatInner) floatInner.style.width = `${sw}px`;
  }

  let isSyncing = false;
  function sync(source, ...targets) {
    if (isSyncing) return;
    isSyncing = true;
    const left = source.scrollLeft;
    targets.forEach(t => {
      if (t && Math.abs(t.scrollLeft - left) > 1) {
        t.scrollLeft = left;
      }
    });
    isSyncing = false;
  }

  wrapper.addEventListener('scroll', () => {
    sync(wrapper, topBar, floatBar);
  }, { passive: true });

  if (topBar) {
    topBar.addEventListener('scroll', () => {
      sync(topBar, wrapper, floatBar);
    }, { passive: true });
  }

  if (floatBar) {
    floatBar.addEventListener('scroll', () => {
      sync(floatBar, wrapper, topBar);
    }, { passive: true });
  }

  enableDragScroll(wrapper);

  if (window.ResizeObserver) {
    const ro = new ResizeObserver(() => {
      updateWidths();
    });
    ro.observe(wrapper);
    const table = wrapper.querySelector('table');
    if (table) ro.observe(table);
  }

  setTimeout(updateWidths, 150);
}

function updateMatrixScrollTracks() {
  const afttW = document.getElementById('afttMatrixWrapper');
  const afttTop = document.getElementById('afttTopScrollbarInner');
  const afttFloat = document.getElementById('afttFloatingScrollbarInner');
  if (afttW && afttTop) afttTop.style.width = `${afttW.scrollWidth}px`;
  if (afttW && afttFloat) afttFloat.style.width = `${afttW.scrollWidth}px`;

  const icW = document.getElementById('interclubMatrixWrapper');
  const icTop = document.getElementById('interclubTopScrollbarInner');
  const icFloat = document.getElementById('interclubFloatingScrollbarInner');
  if (icW && icTop) icTop.style.width = `${icW.scrollWidth}px`;
  if (icW && icFloat) icFloat.style.width = `${icW.scrollWidth}px`;
}

// Load Match Reports (Spielberichte aller Mannschaften)
async function loadMatchReports() {
  if (window.BUNDLED_MATCH_REPORTS && !appState.matchReports) {
    appState.matchReports = window.BUNDLED_MATCH_REPORTS;
  }
  if (!appState.matchReports && window.BUNDLED_INTERCLUB_DATA?.matchReports) {
    appState.matchReports = window.BUNDLED_INTERCLUB_DATA.matchReports;
  }
  if (!appState.matchReports && appState.interclubData?.matchReports) {
    appState.matchReports = appState.interclubData.matchReports;
  }

  // 1. Try Google Drive Live API
  if (GOOGLE_DRIVE_API_URL) {
    try {
      const gRes = await fetch(`${GOOGLE_DRIVE_API_URL}?type=reports`);
      if (gRes.ok) {
        const gRep = await gRes.json();
        if (gRep && typeof gRep === 'object' && Object.keys(gRep).length > 0) {
          appState.matchReports = gRep;
        }
      }
    } catch (e) {}
  }

  // 2. Live fallback to local server or match_reports.json
  if (!appState.matchReports) {
    try {
      const res2 = await fetch('match_reports.json');
      if (res2.ok) {
        appState.matchReports = await res2.json();
      }
    } catch (e) {}
  }

  // Determine latest available week with reports
  if (appState.matchReports) {
    const reportsObj = appState.matchReports.reports || appState.matchReports;
    const availableWeeks = Object.keys(reportsObj).map(k => parseInt(k, 10)).filter(n => !isNaN(n) && Array.isArray(reportsObj[n]) && reportsObj[n].length > 0);
    if (availableWeeks.length > 0) {
      const maxRepWeek = Math.max(...availableWeeks);
      appState.berichteSelectedWeek = maxRepWeek;
      if (maxRepWeek > (appState.detectedCurrentWeek || 1)) {
        appState.detectedCurrentWeek = maxRepWeek;
      }
    }
  }

  initBerichteWeekSelector();
  if (appState.currentMode === 'berichte') {
    renderMatchReports(appState.berichteSelectedWeek);
  }
  if (appState.afttRatingsData) {
    renderAfttRatingsMatrix();
  }
}

// Initialize Week Select for Spielberichte
function initBerichteWeekSelector() {
  if (!elements.berichteWeekSelect) return;
  elements.berichteWeekSelect.innerHTML = '';

  const reportsRaw = appState.matchReports || window.BUNDLED_MATCH_REPORTS || {};
  const reports = reportsRaw.reports || reportsRaw;
  const currentSelected = appState.berichteSelectedWeek || appState.detectedCurrentWeek || 8;
  const nextUpcoming = (appState.detectedCurrentWeek || 8) + 1;

  for (let w = 1; w <= 22; w++) {
    const opt = document.createElement('option');
    opt.value = w;
    const wReports = reports[w];
    if (wReports && wReports.length > 0) {
      opt.textContent = `Spieltag ${w} (${wReports.length} Berichte · Erfasst)`;
    } else if (w === nextUpcoming) {
      opt.textContent = `Spieltag ${w} (Nächster Spieltag · Anstehend)`;
    } else {
      opt.textContent = `Spieltag ${w}`;
    }
    if (w === currentSelected) opt.selected = true;
    elements.berichteWeekSelect.appendChild(opt);
  }
  if (elements.berichteWeekSelect.value !== String(currentSelected)) {
    elements.berichteWeekSelect.value = String(currentSelected);
  }
}

// Fast lookup cache for player AFTT points (Astoria + Opponents)
let _playerPointsCache = null;

function buildPlayerPointsCache() {
  const map = new Map();
  const addEntry = (name, ptsStr, ptsNum) => {
    if (!name || (!ptsStr && !ptsNum)) return;
    const formatted = ptsStr || (typeof ptsNum === 'number' ? ptsNum.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '');
    const num = typeof ptsNum === 'number' && !isNaN(ptsNum)
      ? ptsNum
      : (parseFloat(String(ptsStr || '0').replace(/\s+/g, '').replace(',', '.')) || 0);
    if (num <= 0) return;
    const k1 = (name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
    const k2 = normalizeTokensKey(name);
    if (k1) map.set(k1, { str: formatted, num });
    if (k2) map.set(k2, { str: formatted, num });
  };

  // 1. Club Rosters (all clubs in province)
  const rosters = window.BUNDLED_CLUB_ROSTERS?.clubRosters || {};
  for (const list of Object.values(rosters)) {
    for (const p of (list || [])) {
      addEntry(p.name, p.pointsStr, p.points);
    }
  }

  // 2. Preview Opponents
  const preview = appState.previewData || window.BUNDLED_PREVIEW_DATA || {};
  for (const list of Object.values(preview.opponents || {})) {
    for (const p of (list || [])) {
      if (p.rankingPoints && p.rankingPoints !== '0,00' && p.rankingPoints !== '-') {
        addEntry(p.name, p.rankingPoints, p.rankingPointsNum);
      }
    }
  }

  // 3. AFTT Ratings Data (Astoria players + all opponents from weeklyDetails)
  // WICHTIG: Für offizielle Punktberechnungen immer die gültigen Punkte zum Monatswechsel (officialAfttPointsNum) speichern!
  const aftt = appState.afttRatingsData || window.BUNDLED_AFTT_RATINGS_DATA || {};
  for (const p of (aftt.players || [])) {
    for (const d of [...Object.values(p.weeklyDetails || {}), ...Object.values(p.weeklyDamenDetails || {})]) {
      for (const m of (d.matches || [])) {
        if (m.oppPoints > 0) {
          addEntry(m.oppName, null, m.oppPoints);
        }
      }
    }
    const officialNum = p.officialAfttPointsNum !== undefined ? p.officialAfttPointsNum : p.rankingPointsNum;
    const officialStr = p.officialAfttPoints || (typeof officialNum === 'number' ? officialNum.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : p.rankingPoints);
    addEntry(p.name, officialStr, officialNum);
  }

  _playerPointsCache = map;
  return map;
}

function getPlayerAfttPointsDisplay(playerName) {
  if (!playerName) return '';
  const map = _playerPointsCache || buildPlayerPointsCache();
  const k1 = playerName.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
  const k2 = normalizeTokensKey(playerName);
  const hit = map.get(k1) || map.get(k2);
  return hit ? hit.str : '';
}

function getPlayerAfttPointsNum(playerName) {
  if (!playerName) return 0;
  const map = _playerPointsCache || buildPlayerPointsCache();
  const k1 = playerName.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
  const k2 = normalizeTokensKey(playerName);
  const hit = map.get(k1) || map.get(k2);
  return hit ? hit.num : 0;
}

// Jump directly from Tabellen Modal Astoria match result to the corresponding Spielbericht
function navigateToMatchReport(week, teamLetter) {
  const targetWeek = parseInt(week, 10) || appState.currentWeek || 7;
  closeTableModal();
  appState.berichteSelectedWeek = targetWeek;
  setMode('berichte');
  renderMatchReports(targetWeek);

  setTimeout(() => {
    const card = document.querySelector(`.match-report-card[data-team-letter="${teamLetter}"]`);
    if (card) {
      card.scrollIntoView({ behavior: 'smooth', block: 'start' });
      card.classList.remove('mrc-highlight-pulse');
      void card.offsetWidth;
      card.classList.add('mrc-highlight-pulse');
      setTimeout(() => card.classList.remove('mrc-highlight-pulse'), 2800);
    }
  }, 80);
}

// Render Match Reports for the selected week
// Einen Spielbericht als Karte aufbauen (Spielberichte und Ergebnis-Popup)
function buildMatchReportCard(report, tl = report.teamLetter) {
  const getRankClass = (rank) => {
    if (!rank) return 'rank-c';
    const clean = rank.trim().toUpperCase();
    if (clean.startsWith('B')) return 'rank-b';
    if (clean.startsWith('D')) return 'rank-d';
    if (clean.startsWith('E') || clean === 'NC') return 'rank-e';
    return 'rank-c';
  };
  const teamDivisions = {
    'A': 'Série D - RegionIWB - Hommes',
    'B': 'Division 3E - Prov. Liège - Hommes',
    'C': 'Division 4D - Prov. Liège - Hommes',
    'D': 'Division 5F - Prov. Liège - Hommes',
    'E': 'Division 6D - Prov. Liège - Hommes',
    'F': 'Division 6E - Prov. Liège - Hommes',
    'Damen': 'Division 2B - Prov. Liège - Dames'
  };
    const card = document.createElement('article');
    card.className = 'match-report-card';
    card.dataset.teamLetter = tl;

    const isAstoriaHome = report.isHome !== undefined ? report.isHome : ((report.homeTeam || '').toLowerCase().includes('astoria'));
    
    // Determine win/draw/loss defensively (works with or without precalculated fields)
    let isWin = !!report.astoriaWon;
    let isDraw = !!report.isDraw;
    if (!report.astoriaWon && !report.isDraw && report.score) {
      const parts = report.score.split('-').map(x => parseInt(x.trim(), 10));
      if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
        const astoriaScore = isAstoriaHome ? parts[0] : parts[1];
        const oppScore = isAstoriaHome ? parts[1] : parts[0];
        if (astoriaScore > oppScore) isWin = true;
        else if (astoriaScore === oppScore) isDraw = true;
      }
    }

    let outcomeLabel = 'Niederlage';
    let outcomeClass = 'loss';
    if (isWin) {
      outcomeLabel = 'Sieg für Astoria';
      outcomeClass = 'win';
    } else if (isDraw) {
      outcomeLabel = 'Unentschieden';
      outcomeClass = 'draw';
    }

    // Render Home Lineup (with player points next to name)
    const homeLineupHtml = (report.homePlayers || []).map(p => {
      const ptsStr = getPlayerAfttPointsDisplay(p.name);
      return `
      <li class="mrc-player-chip ${isAstoriaHome ? 'is-astoria-lineup' : ''}">
        <span class="chip-rank ranking-badge ${getRankClass(p.ranking)}">${p.ranking}</span>
        <span class="chip-name" title="${p.name}">${p.name}${ptsStr ? ` <span class="chip-pts">(${ptsStr})</span>` : ''}</span>
        <span class="chip-wins">${p.wins} ${p.wins === 1 ? 'Sieg' : 'Siege'}</span>
      </li>
    `;
    }).join('');

    // Render Away Lineup (with player points next to name)
    const awayLineupHtml = (report.awayPlayers || []).map(p => {
      const ptsStr = getPlayerAfttPointsDisplay(p.name);
      return `
      <li class="mrc-player-chip ${!isAstoriaHome ? 'is-astoria-lineup' : ''}">
        <span class="chip-rank ranking-badge ${getRankClass(p.ranking)}">${p.ranking}</span>
        <span class="chip-name" title="${p.name}">${p.name}${ptsStr ? ` <span class="chip-pts">(${ptsStr})</span>` : ''}</span>
        <span class="chip-wins">${p.wins} ${p.wins === 1 ? 'Sieg' : 'Siege'}</span>
      </li>
    `;
    }).join('');

    // Render Games
    const gamesRowsHtml = (report.games || []).map(g => {
      const homeWon = g.winner === 'home';
      const awayWon = g.winner === 'away';

      return `
        <tr>
          <td class="mrc-col-game">${g.gameNum}</td>
          <td class="mrc-col-home-p">
            <span class="mrc-player-line ${homeWon ? 'mrc-p-winner' : 'mrc-p-loser'}">
              <span>${homeWon ? '🏅 ' : ''}${g.homePlayer}</span>
              ${g.homeRanking ? `<span class="ranking-badge ${getRankClass(g.homeRanking)}" style="padding:1px 5px; font-size:0.7rem;">${g.homeRanking}</span>` : ''}
            </span>
          </td>
          <td class="mrc-col-score"><strong>${g.setsScore}</strong></td>
          <td class="mrc-col-away-p">
            <span class="mrc-player-line ${awayWon ? 'mrc-p-winner' : 'mrc-p-loser'}">
              <span>${awayWon ? '🏅 ' : ''}${g.awayPlayer}</span>
              ${g.awayRanking ? `<span class="ranking-badge ${getRankClass(g.awayRanking)}" style="padding:1px 5px; font-size:0.7rem;">${g.awayRanking}</span>` : ''}
            </span>
          </td>
          <td class="mrc-col-sets">
            <span class="sets-pill">${g.setDetails || '-'}</span>
          </td>
          <td class="mrc-col-evo">
            <span class="evo-pill">${g.evolution || '-'}</span>
          </td>
        </tr>
      `;
    }).join('');

    card.innerHTML = `
      <div class="mrc-header">
        <div class="mrc-badge-group">
          <span class="mrc-team-badge team-${report.teamLetter}">${report.astoriaTeam}</span>
          <span class="mrc-division">${report.division || teamDivisions[report.teamLetter] || ''}</span>
        </div>
        <div class="mrc-meta">
          ${report.date ? `<span>📅 ${report.date}</span> · ` : ''}
          <span class="mrc-location-pill ${isAstoriaHome ? 'home' : 'away'}">${isAstoriaHome ? 'Heimspiel' : 'Auswärtsspiel'}</span>
        </div>
      </div>

      <div class="mrc-scoreboard">
        <div class="mrc-team-block home">
          <span class="mrc-team-name ${isAstoriaHome ? 'mrc-astoria-highlight' : ''}">${report.homeTeam}</span>
        </div>
        <div class="mrc-score-center">
          <span class="mrc-score-number">${report.score}</span>
          <span class="mrc-outcome-badge ${outcomeClass}">${outcomeLabel}</span>
        </div>
        <div class="mrc-team-block away">
          <span class="mrc-team-name ${!isAstoriaHome ? 'mrc-astoria-highlight' : ''}">${report.awayTeam}</span>
        </div>
      </div>

      <div class="mrc-lineup-grid">
        <div>
          <div class="mrc-lineup-title">Aufstellung ${report.homeTeam}</div>
          <ul class="mrc-player-chips">${homeLineupHtml}</ul>
        </div>
        <div>
          <div class="mrc-lineup-title">Aufstellung ${report.awayTeam}</div>
          <ul class="mrc-player-chips">${awayLineupHtml}</ul>
        </div>
      </div>

      <div class="mrc-games-table-wrap">
        <table class="mrc-games-table">
          <thead>
            <tr>
              <th class="mrc-col-game">#</th>
              <th>Heimspieler</th>
              <th class="mrc-col-score">Sätze</th>
              <th>Gastspieler</th>
              <th>Satz-Ergebnisse</th>
              <th class="mrc-col-evo">Stand</th>
            </tr>
          </thead>
          <tbody>
            ${gamesRowsHtml}
          </tbody>
        </table>
      </div>
    `;


  return card;
}

function renderMatchReports(selectedWeek) {
  _playerPointsCache = null; // Rebuild fresh cache on render
  if (!appState.matchReports) {
    loadMatchReports();
  }
  if (elements.berichteWeekSelect && elements.berichteWeekSelect.options.length === 0) {
    initBerichteWeekSelector();
  }

  const reportsRaw = appState.matchReports || window.BUNDLED_MATCH_REPORTS || window.BUNDLED_INTERCLUB_DATA?.matchReports || {};
  const reportsMap = reportsRaw.reports || reportsRaw;
  const week = selectedWeek ? parseInt(selectedWeek, 10) : (appState.berichteSelectedWeek || appState.detectedCurrentWeek || 8);
  appState.berichteSelectedWeek = week;

  if (elements.berichteWeekSelect && elements.berichteWeekSelect.value !== String(week)) {
    elements.berichteWeekSelect.value = String(week);
  }

  const reports = reportsMap[week] || [];

  // Update quick stats
  if (elements.berichteQuickStats) {
    if (reports.length > 0) {
      let wins = 0;
      let draws = 0;
      let losses = 0;
      reports.forEach(r => {
        const isAstoriaHome = r.isHome !== undefined ? r.isHome : ((r.homeTeam || '').toLowerCase().includes('astoria'));
        let isW = !!r.astoriaWon;
        let isD = !!r.isDraw;
        if (!r.astoriaWon && !r.isDraw && r.score) {
          const parts = r.score.split('-').map(x => parseInt(x.trim(), 10));
          if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
            const astScore = isAstoriaHome ? parts[0] : parts[1];
            const oppScore = isAstoriaHome ? parts[1] : parts[0];
            if (astScore > oppScore) isW = true;
            else if (astScore === oppScore) isD = true;
          }
        }
        if (isW) wins++;
        else if (isD) draws++;
        else losses++;
      });

      elements.berichteQuickStats.innerHTML = `
        <span class="berichte-stat-pill total">${reports.length} Begegnungen</span>
        <span class="berichte-stat-pill wins">${wins} ${wins === 1 ? 'Sieg' : 'Siege'}</span>
        ${draws > 0 ? `<span class="berichte-stat-pill draws">${draws} Remis</span>` : ''}
        <span class="berichte-stat-pill losses">${losses} ${losses === 1 ? 'Niederlage' : 'Niederlagen'}</span>
      `;
    } else {
      elements.berichteQuickStats.innerHTML = `<span class="berichte-stat-pill total">Spieltag ${week}</span>`;
    }
  }

  if (!elements.berichteCardsList) return;
  elements.berichteCardsList.innerHTML = '';

  if (reports.length === 0) {
    // Show empty pending card
    const weekData = appState.cachedWeeks?.[week] || window.BUNDLED_WEEKS_DATA?.[week] || [];
    let fixturesHtml = '';
    const astoriaMatches = [];
    weekData.forEach(t => {
      const m = t.matches?.find(x => x.isAstoriaMatch);
      if (m) {
        astoriaMatches.push({
          letter: t.letter,
          division: t.division,
          home: m.home,
          away: m.away,
          score: m.score
        });
      }
    });

    if (astoriaMatches.length > 0) {
      fixturesHtml = `
        <div style="margin-top: 20px; text-align: left; max-width: 640px; margin-left: auto; margin-right: auto;">
          <h4 style="font-size:0.95rem; color:#1e293b; margin-bottom:10px;">Geplante Begegnungen für Spieltag ${week}:</h4>
          <ul style="list-style:none; padding:0; margin:0; display:flex; flex-direction:column; gap:8px;">
            ${astoriaMatches.map(m => `
              <li style="background:#f8fafc; border:1px solid #e2e8f0; padding:10px 14px; border-radius:8px; display:flex; justify-content:space-between; align-items:center;">
                <strong>Astoria ${m.letter === 'Damen' ? 'Damen' : m.letter}</strong>
                <span style="color:#64748b; font-size:0.88rem;">${m.home} vs. ${m.away}</span>
              </li>
            `).join('')}
          </ul>
        </div>
      `;
    }

    elements.berichteCardsList.innerHTML = `
      <div class="berichte-pending-card">
        <div class="berichte-pending-icon">⏳</div>
        <h3>Noch keine Spielberichte für Spieltag ${week} erfasst</h3>
        <p>Die detaillierten Spielberichtsbögen und Satzstände werden nach den Spielen an Samstagen und Sonntagen von AFTT geladen.</p>
        ${fixturesHtml}
      </div>
    `;
    return;
  }

  // Helper for rank badge classes
  const getRankClass = (rank) => {
    if (!rank) return 'rank-c';
    const clean = rank.trim().toUpperCase();
    if (clean.startsWith('B')) return 'rank-b';
    if (clean.startsWith('D')) return 'rank-d';
    if (clean.startsWith('E') || clean === 'NC') return 'rank-e';
    return 'rank-c';
  };

  // Fixed order for all 7 teams
  const allTeamLetters = ['A', 'B', 'C', 'D', 'E', 'F', 'Damen'];
  const teamDivisions = {
    'A': 'Série D - RegionIWB - Hommes',
    'B': 'Division 3E - Prov. Liège - Hommes',
    'C': 'Division 4D - Prov. Liège - Hommes',
    'D': 'Division 5F - Prov. Liège - Hommes',
    'E': 'Division 6D - Prov. Liège - Hommes',
    'F': 'Division 6E - Prov. Liège - Hommes',
    'Damen': 'Division 2B - Prov. Liège - Dames'
  };

  allTeamLetters.forEach(tl => {
    const report = reports.find(r => r.teamLetter === tl);

    if (report) {
      const card = buildMatchReportCard(report, tl);
      elements.berichteCardsList.appendChild(card);
    } else {
      // Check schedule for this team in this week
      const isDamen = tl === 'Damen';
      const teamTitle = isDamen ? 'Astoria Damen' : `Astoria ${tl}`;
      const weekSchedule = appState.cachedWeeks?.[week] || window.BUNDLED_WEEKS_DATA?.[week] || [];
      const scheduledTeam = weekSchedule.find(t => t.letter === tl);
      const scheduledMatch = scheduledTeam?.matches?.find(m => m.isAstoriaMatch);

      let isTrulySpielfrei = false;
      let scheduledFixture = '';
      let isAstoriaHome = false;

      if (isDamen && week < 4) {
        isTrulySpielfrei = true;
      } else if (!scheduledMatch) {
        isTrulySpielfrei = true;
      } else {
        const homeName = scheduledMatch.home || '';
        const awayName = scheduledMatch.away || '';
        isAstoriaHome = homeName.toLowerCase().includes('astoria');
        const oppName = isAstoriaHome ? awayName : homeName;
        if (oppName.toLowerCase().includes('bye') || oppName.toLowerCase().includes('spielfrei') || oppName.toLowerCase().includes('exempt')) {
          isTrulySpielfrei = true;
        } else {
          scheduledFixture = `${homeName} vs. ${awayName}`;
        }
      }

      const statusCard = document.createElement('article');
      statusCard.className = 'match-report-card';
      statusCard.dataset.teamLetter = tl;

      if (isTrulySpielfrei) {
        let noteText = 'Spielfrei (Freilos) laut Spielplan an diesem Spieltag.';
        if (isDamen && week < 4) {
          noteText = 'Spielfrei – Die Meisterschaft der Damenklasse (8er-Staffel) begann erst an Spieltag 4.';
        }

        statusCard.innerHTML = `
          <div class="mrc-header">
            <div class="mrc-badge-group">
              <span class="mrc-team-badge team-${tl}">${teamTitle}</span>
              <span class="mrc-division">${scheduledTeam?.division || teamDivisions[tl] || ''}</span>
            </div>
            <div class="mrc-meta">
              <span class="mrc-location-pill away">Spielfrei</span>
            </div>
          </div>
          <div style="padding: 24px 20px; text-align: center; color: #64748b; background: #fafafa;">
            <div style="font-size: 1.6rem; margin-bottom: 6px;">🏖️</div>
            <strong style="color: #1e293b; font-size: 0.96rem; display: block; margin-bottom: 4px;">${teamTitle} hat an Spieltag ${week} spielfrei</strong>
            <span style="font-size: 0.85rem; color: #64748b;">${noteText}</span>
          </div>
        `;
      } else {
        // Team has not played yet
        statusCard.innerHTML = `
          <div class="mrc-header">
            <div class="mrc-badge-group">
              <span class="mrc-team-badge team-${tl}">${teamTitle}</span>
              <span class="mrc-division">${scheduledTeam?.division || teamDivisions[tl] || ''}</span>
            </div>
            <div class="mrc-meta">
              <span class="mrc-location-pill ${isAstoriaHome ? 'home' : 'away'}">${isAstoriaHome ? 'Heimspiel' : 'Auswärtsspiel'}</span>
            </div>
          </div>
          <div style="padding: 24px 20px; text-align: center; color: #1e293b; background: #f8fafc; border-top: 1px solid #e2e8f0;">
            <div style="font-size: 1.6rem; margin-bottom: 6px;">⏳</div>
            <strong style="color: #1e293b; font-size: 1rem; display: block; margin-bottom: 6px;">${teamTitle} hat noch nicht gespielt</strong>
            <div style="font-size: 0.92rem; color: #334155; margin-bottom: 6px;">
              Geplante Begegnung: <strong>${scheduledFixture}</strong> (${isAstoriaHome ? 'Heimspiel für Astoria' : 'Auswärtsspiel'})
            </div>
            <span style="font-size: 0.82rem; color: #64748b;">Der offizielle Spielberichtsbogen wird nach Austragung und Eintragung des Ergebnisses automatisch geladen.</span>
          </div>
        `;
      }

      elements.berichteCardsList.appendChild(statusCard);
    }
  });
}

// Generate structured AI Prompt and copy to clipboard
function copyAiPrompt() {
  const reportsMap = appState.matchReports || window.BUNDLED_MATCH_REPORTS || window.BUNDLED_INTERCLUB_DATA?.matchReports || {};
  const week = appState.berichteSelectedWeek || 6;
  const reports = reportsMap[week] || [];

  if (reports.length === 0) {
    alert(`Für Spieltag ${week} liegen noch keine Spielberichte vor.`);
    return;
  }

  function getReportOutcome(r) {
    if (r.astoriaWon) return 'win';
    if (r.isDraw) return 'draw';
    const isAstoriaHome = r.isHome !== undefined ? r.isHome : ((r.homeTeam || '').toLowerCase().includes('astoria'));
    if (r.score) {
      const parts = r.score.split('-').map(x => parseInt(x.trim(), 10));
      if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
        const astoriaScore = isAstoriaHome ? parts[0] : parts[1];
        const oppScore = isAstoriaHome ? parts[1] : parts[0];
        if (astoriaScore > oppScore) return 'win';
        if (astoriaScore === oppScore) return 'draw';
      }
    }
    return 'loss';
  }

  let wins = 0;
  let draws = 0;
  let losses = 0;
  reports.forEach(r => {
    const outcome = getReportOutcome(r);
    if (outcome === 'win') wins++;
    else if (outcome === 'draw') draws++;
    else losses++;
  });

  const allTeamLetters = ['A', 'B', 'C', 'D', 'E', 'F', 'Damen'];
  const teamDivisions = {
    'A': 'Série D - RegionIWB - Hommes',
    'B': 'Division 3E - Prov. Liège - Hommes',
    'C': 'Division 4D - Prov. Liège - Hommes',
    'D': 'Division 5F - Prov. Liège - Hommes',
    'E': 'Division 6D - Prov. Liège - Hommes',
    'F': 'Division 6E - Prov. Liège - Hommes',
    'Damen': 'Division 2B - Prov. Liège - Dames'
  };

  let prompt = `# 🏓 Spieltagsbericht TTC Astoria Kelmis – Spieltag ${week} (Saison 2026/2027)\n\n`;
  prompt += `Du bist Pressesprecher und Sportjournalist des belgischen Tischtennisvereins TTC Astoria Kelmis.\n`;
  prompt += `Erstelle bitte auf Basis der folgenden offiziellen AFTT-Spielberichtsbögen einen spannenden, sportlich fundierten und mitreißenden Spieltagsbericht über Spieltag ${week}.\n\n`;
  prompt += `## Aufgabenstellung:\n`;
  prompt += `1. **Gesamtfazit:** Fasse den Spieltag zusammen (Gesamtbilanz der angetretenen Teams: ${wins} Siege, ${draws} Unentschieden, ${losses} Niederlagen aus ${reports.length} Spielen).\n`;
  prompt += `2. **Berichte der Mannschaften:** Gehe nacheinander auf alle Astoria-Teams ein (Astoria A bis Damen):\n`;
  prompt += `   - Endergebnis und Gegner\n`;
  prompt += `   - Starke Einzelleistungen (Spieler mit makelloser Bilanz z. B. 4/4 oder 3/3 Siege)\n`;
  prompt += `   - Enge Sätze und Krimis anhand der beigefügten exakten Satz-Ergebnisse (z. B. knappe 5-Satz-Krimis oder Verlängerungen wie 13:11)\n`;
  prompt += `   - Teams mit Spielfrei kurz erwähnen\n`;
  prompt += `3. **Schlusswort:** Positiver Ausblick auf den nächsten Spieltag für die Fans und Vereinsmitglieder.\n\n`;
  prompt += `---\n\n`;
  prompt += `## Offizielle Spielberichtsbögen & Einzelergebnisse:\n\n`;

  allTeamLetters.forEach(tl => {
    const r = reports.find(x => x.teamLetter === tl);
    if (r) {
      const isAstoriaHome = r.isHome;
      const outcomeType = getReportOutcome(r);
      const outcome = outcomeType === 'win' ? 'Sieg für Astoria' : (outcomeType === 'draw' ? 'Unentschieden' : 'Niederlage für Astoria');
      prompt += `### ${r.astoriaTeam} (${r.division || teamDivisions[tl]})\n`;
      prompt += `- Begegnung: ${r.homeTeam} vs. ${r.awayTeam} (${isAstoriaHome ? 'Heimspiel' : 'Auswärtsspiel'})\n`;
      prompt += `- Endstand: ${r.score} (${outcome})\n`;
      if (r.date) prompt += `- Datum/Zeit: ${r.date}\n`;

      const homeLineup = (r.homePlayers || []).map(p => `${p.name} (${p.ranking}) - ${p.wins} ${p.wins === 1 ? 'Sieg' : 'Siege'}`).join(', ');
      const awayLineup = (r.awayPlayers || []).map(p => `${p.name} (${p.ranking}) - ${p.wins} ${p.wins === 1 ? 'Sieg' : 'Siege'}`).join(', ');
      prompt += `- Aufstellung ${r.homeTeam}: ${homeLineup}\n`;
      prompt += `- Aufstellung ${r.awayTeam}: ${awayLineup}\n\n`;

      prompt += `Alle Einzelbegegnungen:\n`;
      (r.games || []).forEach(g => {
        prompt += `${g.gameNum}. ${g.homePlayer} (${g.homeRanking}) vs. ${g.awayPlayer} (${g.awayRanking}) ➔ ${g.setsScore} | Sätze: ${g.setDetails || '-'} | Stand: ${g.evolution || '-'}\n`;
      });
      prompt += `\n---\n\n`;
    } else {
      const isDamen = tl === 'Damen';
      const teamTitle = isDamen ? 'Astoria Damen' : `Astoria ${tl}`;
      prompt += `### ${teamTitle} (${teamDivisions[tl]})\n`;

      const weekSchedule = (appState.interclubData?.schedule || window.BUNDLED_INTERCLUB_DATA?.schedule || {})[week] || [];
      const scheduledMatch = weekSchedule.find(t => t.letter === tl)?.matches?.find(m => m.isAstoriaMatch);

      let isTrueSpielfrei = false;
      let plannedMatchInfo = null;

      if (isDamen && week < 4) {
        isTrueSpielfrei = true;
      } else if (!scheduledMatch) {
        isTrueSpielfrei = true;
      } else {
        const opp = (scheduledMatch.homeTeam?.includes('Astoria') ? scheduledMatch.awayTeam : scheduledMatch.homeTeam) || '';
        if (opp.toLowerCase().includes('bye') || opp.toLowerCase().includes('frei')) {
          isTrueSpielfrei = true;
        } else {
          plannedMatchInfo = `${scheduledMatch.homeTeam} vs. ${scheduledMatch.awayTeam} (${scheduledMatch.isHome ? 'Heimspiel' : 'Auswärtsspiel'})`;
        }
      }

      if (isTrueSpielfrei) {
        if (isDamen && week < 4) {
          prompt += `- Status: Spielfrei an Spieltag ${week} (Saisonstart der Damenklasse begann an Spieltag 4)\n\n---\n\n`;
        } else {
          prompt += `- Status: Spielfrei an diesem Spieltag\n\n---\n\n`;
        }
      } else {
        prompt += `- Status: Hat an diesem Spieltag noch nicht gespielt (Geplante Begegnung: ${plannedMatchInfo || 'noch ausstehend'})\n\n---\n\n`;
      }
    }
  });

  const showToast = () => {
    if (elements.aiCopyToast) {
      elements.aiCopyToast.style.display = 'flex';
      setTimeout(() => {
        elements.aiCopyToast.style.display = 'none';
      }, 4500);
    }
  };

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(prompt).then(showToast).catch(() => {
      const textarea = document.createElement('textarea');
      textarea.value = prompt;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      showToast();
    });
  } else {
    const textarea = document.createElement('textarea');
    textarea.value = prompt;
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand('copy');
    document.body.removeChild(textarea);
    showToast();
  }
}

// Open Table Modal
function openTableModal(teamLetter) {
  appState.selectedTeamLetter = teamLetter;
  // Always default to the latest matchday with results!
  appState.currentWeek = appState.detectedCurrentWeek || 8;
  initWeekSelector(teamLetter);
  updateWeekNavButtons();
  renderModalContent();

  elements.modal.classList.add('open');
  elements.modal.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
}

function closeTableModal() {
  elements.modal.classList.remove('open');
  elements.modal.setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
}

// Spielverhältnis (gewonnene:verlorene Einzelspiele) je Mannschaft aus allen
// gespielten Begegnungen der Division bis maxWeek aufsummieren.
// Liefert eine Map: Tabellenzeile -> { won, lost }
function computeDivisionGameStats(letter, maxWeek, standings) {
  const byShort = new Map();
  const weekNums = Object.keys(appState.cachedWeeks || {}).map(Number).filter(w => w <= maxWeek);
  const seen = new Set();
  const addWeek = (teams) => {
    const t = Array.isArray(teams) ? teams.find(x => x.letter === letter) : null;
    if (!t || !Array.isArray(t.matches)) return;
    for (const m of t.matches) {
      const sm = String(m.score || '').match(/^\s*(\d+)\s*-\s*(\d+)/);
      if (!sm || !m.home || !m.away) continue;
      const key = `${m.home}|${m.away}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const h = parseInt(sm[1], 10), a = parseInt(sm[2], 10);
      if (h + a === 0) continue;
      for (const [name, w, l] of [[m.home, h, a], [m.away, a, h]]) {
        const cur = byShort.get(name) || { won: 0, lost: 0 };
        cur.won += w; cur.lost += l;
        byShort.set(name, cur);
      }
    }
  };
  // Aktuelle Live-Daten zuerst (enthalten ggf. die neuesten Ergebnisse)
  const curDetected = appState.detectedCurrentWeek || 1;
  if (curDetected <= maxWeek && appState.teamsData) addWeek(appState.teamsData);
  weekNums.sort((a, b) => b - a).forEach(w => addWeek(appState.cachedWeeks[w]));

  const result = new Map();
  for (const [shortName, stats] of byShort) {
    const row = findOpponentStanding(shortName, standings);
    if (row && !result.has(row)) result.set(row, stats);
  }
  return result;
}

function renderGameStatCells(stats) {
  if (!stats) return `<td class="col-games">–</td><td class="col-gamediff">–</td>`;
  const diff = stats.won - stats.lost;
  const cls = diff > 0 ? 'pos' : (diff < 0 ? 'neg' : '');
  const diffTxt = diff > 0 ? `+${diff}` : `${diff}`;
  return `<td class="col-games">${stats.won}:${stats.lost}</td><td class="col-gamediff ${cls}">${diffTxt}</td>`;
}

// "Patrick Fassbaender" -> "Patrick Fas." (für schmale Namensspalte am Handy)
function shortPlayerName(name) {
  const { first, last } = splitDisplayName(name);
  if (!last) return escapeHtml(first);
  const lastShort = last.length > 4 ? `${last.slice(0, 3)}.` : last;
  return escapeHtml(`${first} ${lastShort}`);
}

// "Astoria C, Astoria B, Astoria E" -> "B, C, E" (Damen bleibt "Damen")
function teamLettersLabel(teams) {
  const order = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'Damen'];
  const parts = String(teams || '').split(',')
    .map(t => t.trim().replace(/^(TTC\s+)?Astoria\s*/i, '').trim())
    .filter(Boolean);
  const uniq = [...new Set(parts)];
  uniq.sort((a, b) => {
    const ia = order.indexOf(a), ib = order.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
  });
  return escapeHtml(uniq.join(', '));
}

// Render Table Modal Content
function renderModalContent() {
  const weekTeams = appState.cachedWeeks[appState.currentWeek] || appState.teamsData;
  if (!weekTeams) return;

  const team = weekTeams.find(t => t.letter === appState.selectedTeamLetter);
  if (!team) return;

  // WICHTIG: Geht man auf den aktuellen oder einen späteren Spieltag (>= detectedCurrentWeek),
  // wird in der Tabelle immer der Stand des aktuellen Spieltags angezeigt!
  // Geht man auf einen vergangenen Spieltag (< detectedCurrentWeek), wird die Tabelle zu diesem Zeitpunkt angezeigt.
  const curDetected = appState.detectedCurrentWeek || 1;
  const isCurrentOrFuture = appState.currentWeek >= curDetected;
  const currentMatchdayTeams = appState.teamsData || appState.cachedWeeks[curDetected];
  const currentTeamObj = currentMatchdayTeams ? currentMatchdayTeams.find(t => t.letter === appState.selectedTeamLetter) : null;
  const standingsToRender = (isCurrentOrFuture && currentTeamObj && Array.isArray(currentTeamObj.standings) && currentTeamObj.standings.length > 0)
    ? currentTeamObj.standings
    : team.standings;

  const isDamen = team.category === 'damen' || team.letter === 'Damen' || team.division.toLowerCase().includes('dame');
  elements.modalBadge.textContent = isDamen ? 'Astoria Damen' : `Astoria ${team.letter}`;
  elements.modalTitle.textContent = isDamen ? 'Tabelle Astoria Damen' : `Tabelle Astoria ${team.letter}`;
  elements.modalDivision.textContent = team.division;

  // Standings Table
  elements.standingsBody.innerHTML = '';
  if (standingsToRender && standingsToRender.length > 0) {
    const gameStats = computeDivisionGameStats(team.letter, isCurrentOrFuture ? 99 : appState.currentWeek, standingsToRender);
    standingsToRender.forEach(row => {
      const tr = document.createElement('tr');
      if (row.isAstoria) tr.className = 'row-astoria';

      tr.innerHTML = `
        <td class="col-rank">${row.rank}</td>
        <td class="col-team">${row.team}</td>
        <td class="col-stat">${row.played}</td>
        <td class="col-stat">${row.won}</td>
        <td class="col-stat">${row.lost}</td>
        <td class="col-stat">${row.drawn}</td>
        <td class="col-stat">${row.ff}</td>
        ${renderGameStatCells(gameStats.get(row))}
        <td class="col-pts">${row.points}</td>
      `;
      elements.standingsBody.appendChild(tr);
    });
  } else {
    elements.standingsBody.innerHTML = `<tr><td colspan="10" style="padding:20px; color:#64748b;">Keine Tabellendaten verfügbar</td></tr>`;
  }

  // Matches Table
  elements.matchesBody.innerHTML = '';
  if (team.matches && team.matches.length > 0) {
    team.matches.forEach(m => {
      const tr = document.createElement('tr');
      if (m.isAstoriaMatch) tr.className = 'row-astoria-match';

      const homeDisplay = m.home.toLowerCase().includes('astoria') 
        ? `<span class="astoria-team-name">⭐ ${m.home}</span>` 
        : m.home;

      const awayDisplay = m.away.toLowerCase().includes('astoria') 
        ? `<span class="astoria-team-name">⭐ ${m.away}</span>` 
        : m.away;

      const isBye = m.home.toLowerCase().includes('bye') || m.away.toLowerCase().includes('bye');
      const isClickableAstoria = m.isAstoriaMatch && !isBye;
      const scoreText = m.score || '-';

      const scoreCellHtml = isClickableAstoria
        ? `<button type="button" class="astoria-score-link-btn" title="Direkt zum Spielbericht von ${isDamen ? 'Astoria Damen' : 'Astoria ' + team.letter} (Spieltag ${appState.currentWeek}) springen">${scoreText} <span class="score-link-icon">📋</span></button>`
        : scoreText;

      tr.innerHTML = `
        <td class="col-home">${homeDisplay}</td>
        <td class="col-score">${scoreCellHtml}</td>
        <td class="col-away">${awayDisplay}</td>
      `;

      if (isClickableAstoria) {
        tr.classList.add('row-astoria-clickable');
        tr.title = `Klicken, um zum Spielbericht (${isDamen ? 'Astoria Damen' : 'Astoria ' + team.letter}, Spieltag ${appState.currentWeek}) zu wechseln`;
        tr.addEventListener('click', () => {
          navigateToMatchReport(appState.currentWeek, team.letter);
        });
      }

      elements.matchesBody.appendChild(tr);
    });
  } else {
    const emptyMsg = team.note || 'Keine Spiele für diesen Spieltag eingetragen (Spielfrei)';
    elements.matchesBody.innerHTML = `<tr><td colspan="3" style="padding:20px; color:#64748b;">${emptyMsg}</td></tr>`;
  }
}

// Ranking Weight for sorting table tennis classifications (Best to Lowest)
const RANKING_WEIGHT = {
  'A': 1,
  'B0': 2, 'B2': 3, 'B4': 4, 'B6': 5,
  'C0': 6, 'C2': 7, 'C4': 8, 'C6': 9,
  'D0': 10, 'D2': 11, 'D4': 12, 'D6': 13,
  'E0': 14, 'E2': 15, 'E4': 16, 'E6': 17,
  'NC': 99
};

let previewSortState = {
  column: 'appearances', // default sort by Einsätze
  direction: 'desc',
  activePlayers: []
};

// Render sorted player list inside preview modal
// Vorschau am Handy: anfangs volle Namen, beim seitlichen Wischen gekürzt
function setupPreviewNameNarrowing() {
  const table = document.querySelector('.preview-players-table');
  const container = table && table.closest('.table-container');
  if (!container || container.dataset.pvNarrow) return;
  container.dataset.pvNarrow = '1';
  const update = () => {
    const scrolled = container.scrollLeft > 8;
    if (scrolled && !container.classList.contains('pv-scrolled')) {
      container.classList.add('pv-scrolled');
      // Namensspalte genau so breit wie der längste gekürzte Name
      let w = 0;
      container.querySelectorAll('.pv-name-short').forEach(el => { w = Math.max(w, el.getBoundingClientRect().width); });
      const nameW = Math.min(Math.max(Math.ceil(w) + 8, 60), 120);
      container.style.setProperty('--pv-name-w', `${nameW}px`);
      container.style.setProperty('--pv-class-left', `${26 + nameW}px`);
    } else if (!scrolled) {
      container.classList.remove('pv-scrolled');
    }
  };
  container.addEventListener('scroll', update, { passive: true });
  update();
}

function renderPreviewPlayersTable() {
  if (!previewSortState.activePlayers || previewSortState.activePlayers.length === 0) {
    elements.previewPlayersBody.innerHTML = `<tr><td colspan="9" style="padding:20px; color:#64748b;">Keine Spieler für diesen Gegner erfasst</td></tr>`;
    return;
  }

  // Clone players array
  const players = [...previewSortState.activePlayers];
  const { column, direction } = previewSortState;
  const multiplier = direction === 'asc' ? 1 : -1;

  players.sort((a, b) => {
    let comp = 0;
    if (column === 'name') {
      comp = a.name.localeCompare(b.name);
    } else if (column === 'ranking') {
      const wA = RANKING_WEIGHT[a.ranking] || 50;
      const wB = RANKING_WEIGHT[b.ranking] || 50;
      // For ranking, 'asc' = higher classification (B4 before C0)
      comp = wA - wB;
    } else if (column === 'rankingPoints') {
      const ptsA = a.rankingPointsNum || parseFloat((a.rankingPoints || '0').replace(/\s+/g, '').replace(',', '.')) || 0;
      const ptsB = b.rankingPointsNum || parseFloat((b.rankingPoints || '0').replace(/\s+/g, '').replace(',', '.')) || 0;
      comp = ptsA - ptsB;
    } else if (column === 'appearances') {
      comp = a.appearances - b.appearances;
    } else if (column === 'totalMatches') {
      comp = a.totalMatches - b.totalMatches;
    } else if (column === 'wins') {
      comp = a.wins - b.wins;
    } else if (column === 'winRate' || column === 'percentage') {
      const pctA = parseInt(a.percentage, 10) || 0;
      const pctB = parseInt(b.percentage, 10) || 0;
      comp = pctA - pctB;
    }

    if (comp === 0) {
      // Secondary sort: wins descending
      if (b.wins !== a.wins) return b.wins - a.wins;
      // Tertiary sort: percentage descending
      const pctA = parseInt(a.percentage, 10) || 0;
      const pctB = parseInt(b.percentage, 10) || 0;
      if (pctA !== pctB) return pctB - pctA;
      return a.name.localeCompare(b.name);
    }
    return comp * multiplier;
  });

  // Update header indicators
  document.querySelectorAll('.preview-players-table th.sortable').forEach(th => {
    const field = th.dataset.sort;
    const icon = th.querySelector('.sort-icon');
    if (field === column) {
      th.classList.add('active');
      if (icon) icon.textContent = direction === 'asc' ? '▲' : '▼';
    } else {
      th.classList.remove('active');
      if (icon) icon.textContent = '⇅';
    }
  });

  // Render rows
  elements.previewPlayersBody.innerHTML = '';
  players.forEach((player, idx) => {
    const tr = document.createElement('tr');

    let rankClass = 'rank-c';
    if (player.ranking.startsWith('B')) rankClass = 'rank-b';
    else if (player.ranking.startsWith('D')) rankClass = 'rank-d';
    else if (player.ranking.startsWith('E')) rankClass = 'rank-e';

    const pctNum = parseInt(player.percentage, 10) || 0;
    let winRateClass = 'win-rate-mid';
    if (pctNum >= 65) winRateClass = 'win-rate-high';
    else if (pctNum < 40) winRateClass = 'win-rate-low';

    const displayPts = (player.rankingPoints && player.rankingPoints !== '0,00' && player.rankingPoints !== '-') ? `${player.rankingPoints}` : '-';

    tr.innerHTML = `
      <td class="col-rank">${idx + 1}</td>
      <td class="col-team" title="${escapeHtml(toDisplayName(player.name))}"><strong><span class="pv-name-full">${toDisplayName(player.name)}</span><span class="pv-name-short">${shortPlayerName(player.name)}</span></strong></td>
      <td class="col-pv-class"><span class="ranking-badge ${rankClass}">${player.ranking}</span></td>
      <td class="col-ranking-pts"><strong class="ranking-pts-badge">${displayPts}</strong></td>
      <td>${player.appearances}</td>
      <td>${player.totalMatches}</td>
      <td>${player.wins}</td>
      <td class="col-pts"><strong class="${winRateClass}">${player.winRate}</strong></td>
      <td><span class="win-rate-pill ${winRateClass}">${player.percentage}</span></td>
    `;
    elements.previewPlayersBody.appendChild(tr);
  });
  setupPreviewNameNarrowing();
}

// Robust lookup of opponent standing in division standings
function findOpponentStanding(opp, standings) {
  if (!standings || !opp) return null;
  const oppTrim = opp.trim();
  const oppLetterMatch = oppTrim.match(/\s+([A-Z])$/i);
  const oppLetter = oppLetterMatch ? oppLetterMatch[1].toUpperCase() : null;
  const oppBase = oppTrim.replace(/\s+[A-Z]$/i, '').toLowerCase().replace(/[^a-z0-9]/g, '');

  let best = null;
  let bestScore = 0;

  for (const s of standings) {
    const sName = s.team.trim();
    const sLetterMatch = sName.match(/\s+([A-Z])$/i);
    const sLetter = sLetterMatch ? sLetterMatch[1].toUpperCase() : null;

    if (oppLetter && sLetter && oppLetter !== sLetter) continue;

    const sClean = sName.toLowerCase().replace(/[^a-z0-9]/g, '');
    let score = 0;
    if (sClean === oppBase) score = 100;
    else if (sClean.includes(oppBase)) score = 50 + oppBase.length;
    else {
      const words = oppTrim.replace(/[^a-zA-Z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length > 2 && !['ttc','ctt','royal','five','pal','rtt'].includes(w.toLowerCase()));
      for (const w of words) {
        if (sClean.includes(w.toLowerCase())) score += w.length * 5;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = s;
    }
  }
  return bestScore >= 10 ? best : null;
}

// Robust lookup of opponent players from pre-aggregated opponents map
function findOpponentPlayers(opp, previewData) {
  const oppMap = previewData?.opponents || window.BUNDLED_PREVIEW_DATA?.opponents;
  if (!opp || !oppMap) return [];
  if (opp.toLowerCase().includes('bye') || opp.toLowerCase().includes('spielfrei')) return [];

  if (Array.isArray(oppMap[opp])) return oppMap[opp];

  const oppTrim = opp.trim();
  const oppLetterMatch = oppTrim.match(/\s+([A-Z])$/i);
  const oppLetter = oppLetterMatch ? oppLetterMatch[1].toUpperCase() : null;

  const stopWords = new Set(['ttc', 'ctt', 'tt', 'royal', 'kttc', 'rtt', 'rcs', 'pal', 'jeunes', 'jeunesse', 'sporting', 'amicale', 'five']);

  const getTokens = s => s.toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length > 1 && !stopWords.has(w) && w.toUpperCase() !== oppLetter);

  const oppTokens = getTokens(oppTrim);

  let best = null;
  let bestScore = 0;

  for (const [key, pList] of Object.entries(oppMap)) {
    const kLetterMatch = key.trim().match(/\s+([A-Z])$/i);
    const kLetter = kLetterMatch ? kLetterMatch[1].toUpperCase() : null;

    if (oppLetter && kLetter && oppLetter !== kLetter) continue;

    const kTokens = getTokens(key);
    
    let matchScore = 0;
    for (const t of oppTokens) {
      if (kTokens.some(kt => kt === t || kt.includes(t) || t.includes(kt))) {
        matchScore += 50 + t.length * 5;
      }
    }

    if (oppLetter && kLetter && oppLetter === kLetter) {
      matchScore += 40;
    }

    if (matchScore > bestScore) {
      bestScore = matchScore;
      best = pList;
    }
  }

  return bestScore >= 50 ? best : [];
}

function escapeHtml(str) {
  return String(str || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Spiellokal eines Gegners finden (Teamname z. B. "Sarolay B" oder "TT Montzen Jeunes D")
function findVenueForTeam(teamName) {
  const data = window.CLUB_VENUES;
  if (!data || !teamName) return null;
  const norm = x => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
  const t = norm(String(teamName).replace(/\s+[A-Z]$/i, ''));
  let bestCode = null;
  let bestLen = 0;
  for (const [base, code] of Object.entries(data.codes || {})) {
    const b = norm(base);
    if (b && (t.includes(b) || b.includes(t)) && b.length > bestLen) { bestCode = code; bestLen = b.length; }
  }
  if (!bestCode) {
    // Fallback: längstes Wort des Vereinsnamens (z. B. "Membach" in "TT Daltons Membach A")
    for (const [base, code] of Object.entries(data.codes || {})) {
      const words = base.split(/[\s.\-]+/).map(norm).filter(w => w.length >= 5);
      if (words.some(w => t.includes(w))) { bestCode = code; break; }
    }
  }
  return bestCode ? (data.venues || {})[bestCode] || null : null;
}

function venueDestination(v) {
  return `${v.address.replace(/\s+-\s+/g, ', ')}, Belgique`;
}

// Open Preview Modal (Vorschau auf Spieltage)
function openPreviewModal(teamLetter, selectedWeek) {
  const p = appState.previewData?.previews?.[teamLetter] || { teamLetter, nextWeek: 0, players: [] };

  const defaultWeek = getTeamNextWeek(teamLetter);
  const keepWeek = appState.previewSelectedTeam === teamLetter ? appState.previewSelectedWeek : null;
  const activeWeek = selectedWeek ? parseInt(selectedWeek, 10) : (keepWeek || defaultWeek);
  appState.previewSelectedTeam = teamLetter;
  appState.previewSelectedWeek = activeWeek;

  const isDamen = teamLetter === 'Damen';
  const currentTeam = appState.teamsData?.find(t => t.letter === teamLetter);
  const standings = currentTeam?.standings || [];

  // Build list of all matchdays (1 to 22), pre-selecting activeWeek (upcoming matchday by default)
  let optionsHtml = '';
  for (let w = 1; w <= 22; w++) {
    const weekData = appState.cachedWeeks?.[w] || window.BUNDLED_WEEKS_DATA?.[w] || [];
    const wTeam = weekData.find(t => t.letter === teamLetter);
    const wMatch = wTeam?.matches?.find(m => m.isAstoriaMatch);

    let optLabel = `Spieltag ${w}`;
    if (wMatch) {
      const isHome = wMatch.home.toLowerCase().includes('astoria');
      const oppShort = isHome ? wMatch.away : wMatch.home;
      const isBye = oppShort.toLowerCase().includes('bye');
      if (isBye) {
        optLabel = `Spieltag ${w} (Spielfrei)`;
      } else {
        optLabel = `Spieltag ${w} (${oppShort} · ${isHome ? 'Heim' : 'Auswärts'})`;
      }
    } else {
      optLabel = `Spieltag ${w} (Spielfrei)`;
    }

    optionsHtml += `<option value="${w}" ${w === activeWeek ? 'selected' : ''}>${optLabel}</option>`;
  }

  // Determine opponent, fixture & players for activeWeek
  let opponentName = '';
  let fixtureText = '';
  let isAstoriaHome = false;
  let oppStanding = null;
  let players = [];
  let venueTeam = '';

  if (activeWeek === p.nextWeek && p.opponent) {
    opponentName = p.opponent;
    venueTeam = p.shortOpponent || p.opponent || '';
    fixtureText = p.fixtureText;
    isAstoriaHome = p.isAstoriaHome;
    oppStanding = p.opponentStanding || findOpponentStanding(p.opponent, standings);
    players = (p.players && p.players.length > 0) ? p.players : findOpponentPlayers(opponentName, appState.previewData);
  } else {
    const weekData = appState.cachedWeeks?.[activeWeek] || window.BUNDLED_WEEKS_DATA?.[activeWeek] || [];
    const wTeam = weekData.find(t => t.letter === teamLetter);
    const wMatch = wTeam?.matches?.find(m => m.isAstoriaMatch);

    if (wMatch) {
      isAstoriaHome = wMatch.home.toLowerCase().includes('astoria');
      const oppShort = isAstoriaHome ? wMatch.away : wMatch.home;
      const isBye = oppShort.toLowerCase().includes('bye');

      oppStanding = findOpponentStanding(oppShort, standings);
      venueTeam = oppShort;
      opponentName = oppStanding ? oppStanding.team : (isBye ? 'Spielfrei (Freilos)' : oppShort);
      fixtureText = `${wMatch.home} vs. ${wMatch.away} (${isAstoriaHome ? 'Heimspiel' : 'Auswärts'})`;
      
      // Look up players from matchdays or opponents map
      players = p.matchdays?.[activeWeek]?.players || 
                findOpponentPlayers(opponentName, appState.previewData) || 
                findOpponentPlayers(oppShort, appState.previewData) || 
                [];
    } else {
      isAstoriaHome = false;
      oppStanding = null;
      opponentName = 'Spielfrei';
      fixtureText = 'Kein Ligaspiel an diesem Spieltag (Spielfrei)';
      players = [];
    }
  }

  // Set Modal Header Infos
  elements.previewBadge.textContent = `Vorschau Astoria ${isDamen ? 'Damen' : teamLetter}`;
  elements.previewTitle.textContent = opponentName.toLowerCase().includes('spielfrei') ? 'Spielfrei' : `Gegner: ${opponentName}`;
  elements.previewDivision.textContent = currentTeam?.division || p.division || '';

  const homeBadge = opponentName.toLowerCase().includes('spielfrei')
    ? `<span class="preview-badge-away" style="background:#64748b;">Spielfrei</span>`
    : (isAstoriaHome 
        ? `<span class="preview-badge-home">Heimspiel für Astoria</span>` 
        : `<span class="preview-badge-away">Auswärtsspiel</span>`);

  // Auswärtsspiel: Navigation zur Halle des Gegners (Adressen aus dem AFTT-Vereinsverzeichnis)
  let navHtml = '';
  let venueHtml = '';
  const isByeMatch = opponentName.toLowerCase().includes('spielfrei');
  if (!isAstoriaHome && !isByeMatch) {
    const venue = findVenueForTeam(venueTeam || opponentName);
    if (venue && venue.address) {
      const url = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(venueDestination(venue))}`;
      navHtml = `<a class="preview-nav-btn" href="${url}" target="_blank" rel="noopener">📍 Navigation</a>`;
      venueHtml = `<div class="preview-venue-info">🏓 <strong>${escapeHtml(venue.name || 'Spiellokal')}</strong> · ${escapeHtml(venue.address)}${venue.notes ? `<br><span class="preview-venue-note">ℹ️ ${escapeHtml(venue.notes)}</span>` : ''}</div>`;
    }
  }

  elements.previewInfoStrip.innerHTML = `
    <div class="preview-week-picker-wrap">
      <label for="previewMatchdaySelect" class="preview-week-label">📅 Spieltag:</label>
      <select id="previewMatchdaySelect" class="preview-matchday-select" aria-label="Spieltag auswählen">
        ${optionsHtml}
      </select>
    </div>
    <span class="preview-strip-divider">·</span>
    ${homeBadge}
    ${navHtml}
    <span class="preview-strip-divider">·</span>
    <span>Begegnung: <strong>${fixtureText}</strong></span>
    ${venueHtml}
  `;

  // Bind change handler to select dropdown
  const selectEl = document.getElementById('previewMatchdaySelect');
  if (selectEl) {
    selectEl.addEventListener('change', (e) => {
      openPreviewModal(teamLetter, parseInt(e.target.value, 10));
    });
  }

  // Display dynamic opponent standing
  if (oppStanding) {
    elements.previewOpponentRank.textContent = `Gegner-Tabelle: Platz ${oppStanding.rank} · ${oppStanding.points} Pkt (${oppStanding.won}S / ${oppStanding.lost}N / ${oppStanding.drawn}U)`;
  } else if (opponentName.toLowerCase().includes('spielfrei')) {
    elements.previewOpponentRank.textContent = 'Gegner-Tabelle: Spielfrei (Kein Ligaspiel)';
  } else {
    elements.previewOpponentRank.textContent = `Gegner: ${opponentName}`;
  }

  // Set active players or placeholder
  if (players && players.length > 0) {
    if (isDamen) {
      // Damen-Ligabetrieb: genau 3 Einzel pro Spielerin je Spieltag (3er-Mannschaften)
      players = players.map(pl => {
        const apps = pl.appearances || 0;
        const tot = apps * 3;
        const wins = pl.wins || 0;
        const pct = tot > 0 ? Math.round((wins / tot) * 100) : 0;
        return {
          ...pl,
          appearances: apps,
          totalMatches: tot,
          wins: wins,
          winRate: `${wins}/${tot}`,
          percentage: `${pct}%`
        };
      });
    }
    previewSortState.activePlayers = players;
    previewSortState.column = 'appearances';
    previewSortState.direction = 'desc';
    renderPreviewPlayersTable();
  } else if (opponentName.toLowerCase().includes('spielfrei')) {
    previewSortState.activePlayers = [];
    elements.previewPlayersBody.innerHTML = `<tr><td colspan="9" style="padding:28px 20px; color:#64748b; text-align:center;">🏖️ Spielfrei – Für diesen Spieltag ist kein Ligaspiel angesetzt.</td></tr>`;
  } else {
    previewSortState.activePlayers = [];
    elements.previewPlayersBody.innerHTML = `<tr><td colspan="9" style="padding:28px 20px; color:#64748b; text-align:center;">📋 Spieleraufstellung für <strong>${opponentName}</strong> wird vor Spieltag ${activeWeek} aktualisiert</td></tr>`;
  }

  const noteBox = document.querySelector('.preview-note-box');
  if (noteBox) {
    if (isDamen) {
      noteBox.innerHTML = `💡 <strong>Hinweis zur Bilanz:</strong> Bei den Damen absolviert jede Spielerin pro Spieltag genau 3 Einzel (sowie 1 Doppel). Die Bilanz zeigt alle Siege aus den bisherigen Spielberichten der laufenden Damen-Saison.`;
    } else {
      noteBox.innerHTML = `💡 <strong>Hinweis zur Bilanz:</strong> Jeder Spieler absolviert pro Spieltag genau 4 Einzel. Die Bilanz (z.&thinsp;B. 15/24) zeigt alle Siege aus den bisherigen Spielberichten der laufenden Saison.`;
    }
  }

  // Hinweis, falls für diesen Gegner noch nicht alle Spielberichte ausgewertet sind
  if (noteBox && players && players.length > 0) {
    const cov = players.find(pl => pl.teamMatchesPlayed);
    if (cov && cov.teamMatchesCovered < cov.teamMatchesPlayed) {
      noteBox.innerHTML += `<br>⏳ <strong>Noch unvollständig:</strong> Ausgewertet sind ${cov.teamMatchesCovered} von ${cov.teamMatchesPlayed} gespielten Begegnungen dieses Gegners. Die übrigen werden automatisch nachgeladen.`;
    }
  }

  elements.previewModal.classList.add('open');
  elements.previewModal.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
}

function closePreviewModal() {
  elements.previewModal.classList.remove('open');
  elements.previewModal.setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
}

// Event Listeners
function setupEventListeners() {
  // Mode tabs
  elements.modeTabellenBtn.addEventListener('click', () => setMode('tabellen'));
  elements.modeVorschauBtn.addEventListener('click', () => setMode('vorschau'));
  if (elements.modeInterclubBtn) {
    elements.modeInterclubBtn.addEventListener('click', () => setMode('interclub'));
  }
  if (elements.modeAfttRatingsBtn) {
    elements.modeAfttRatingsBtn.addEventListener('click', () => setMode('afttratings'));
  }
  if (elements.modeBerichteBtn) {
    elements.modeBerichteBtn.addEventListener('click', () => setMode('berichte'));
  }
  if (elements.modeCalculatorBtn) {
    elements.modeCalculatorBtn.addEventListener('click', () => setMode('calculator'));
  }

  // AFTT Search & Sort
  if (elements.afttSearchInput) {
    elements.afttSearchInput.addEventListener('input', (e) => {
      appState.afttFilter = e.target.value;
      renderAfttRatingsMatrix();
    });
  }
  document.querySelectorAll('#afttHeaderRow th.sortable').forEach(th => {
    th.addEventListener('click', () => {
      const field = th.dataset.sort;
      if (field) handleAfttSort(field);
    });
  });

  // Berichte Select & Copy AI Prompt
  if (elements.berichteWeekSelect) {
    elements.berichteWeekSelect.addEventListener('change', (e) => {
      renderMatchReports(parseInt(e.target.value, 10));
    });
  }
  if (elements.copyAiPromptBtn) {
    elements.copyAiPromptBtn.addEventListener('click', copyAiPrompt);
  }

  // Interclub Subtab buttons
  if (elements.subtabMatrixBtn) {
    elements.subtabMatrixBtn.addEventListener('click', () => setInterclubSubtab('matrix'));
  }
  if (elements.subtabRankingBtn) {
    elements.subtabRankingBtn.addEventListener('click', () => setInterclubSubtab('ranking'));
  }
  if (elements.subtabDiffRankingBtn) {
    elements.subtabDiffRankingBtn.addEventListener('click', () => setInterclubSubtab('diffRanking'));
  }

  // Interclub Search
  if (elements.interclubSearchInput) {
    elements.interclubSearchInput.addEventListener('input', (e) => {
      appState.interclubFilter = e.target.value;
      if (appState.interclubSubtab === 'matrix') {
        renderInterclubMatrix();
      } else if (appState.interclubSubtab === 'diffRanking') {
        renderInterclubDiffRanking();
      } else {
        renderInterclubRanking();
      }
    });
  }

  // Interclub Matrix sticky headers sort (#, Spieler, Klass., Punkte)
  document.querySelectorAll('#matrixHeaderRow th.sortable').forEach(th => {
    th.addEventListener('click', () => {
      const field = th.dataset.sort;
      if (field) handleMatrixSort(field);
    });
  });

  // Interclub Ranking table headers sort
  document.querySelectorAll('#rankingTable th.sortable').forEach(th => {
    th.addEventListener('click', () => {
      const field = th.dataset.sort;
      if (field) handleRankingSort(field);
    });
  });

  // Interclub Differenz-Ranking table headers sort
  document.querySelectorAll('#diffRankingTable th.sortable').forEach(th => {
    th.addEventListener('click', () => {
      const field = th.dataset.sort;
      if (field) handleDiffRankingSort(field);
    });
  });

  // Table Modal close
  elements.closeModalBtn.addEventListener('click', closeTableModal);
  elements.modalCloseActionBtn.addEventListener('click', closeTableModal);
  elements.modal.addEventListener('click', (e) => {
    if (e.target === elements.modal) closeTableModal();
  });

  // Preview Modal close
  elements.closePreviewBtn.addEventListener('click', closePreviewModal);
  elements.previewCloseActionBtn.addEventListener('click', closePreviewModal);
  elements.previewModal.addEventListener('click', (e) => {
    if (e.target === elements.previewModal) closePreviewModal();
  });

  // Handicap Modal open & close
  const openHandicapModal = () => {
    if (elements.handicapModal) {
      elements.handicapModal.classList.add('open');
      elements.handicapModal.setAttribute('aria-hidden', 'false');
      document.body.style.overflow = 'hidden';
    }
  };
  const closeHandicapModal = () => {
    if (elements.handicapModal) {
      elements.handicapModal.classList.remove('open');
      elements.handicapModal.setAttribute('aria-hidden', 'true');
      document.body.style.overflow = '';
    }
  };
  if (elements.openHandicapModalBtn) {
    elements.openHandicapModalBtn.addEventListener('click', (e) => {
      e.preventDefault();
      openHandicapModal();
    });
  }
  if (elements.handicapModalCloseBtn) {
    elements.handicapModalCloseBtn.addEventListener('click', closeHandicapModal);
  }
  if (elements.handicapModalCloseActionBtn) {
    elements.handicapModalCloseActionBtn.addEventListener('click', closeHandicapModal);
  }
  if (elements.handicapModal) {
    elements.handicapModal.addEventListener('click', (e) => {
      if (e.target === elements.handicapModal) closeHandicapModal();
    });
  }

  // AFTT Match Details Modal close
  if (elements.afttDetailCloseBtn) {
    elements.afttDetailCloseBtn.addEventListener('click', closeAfttMatchDetailsModal);
  }
  if (elements.afttDetailCloseActionBtn) {
    elements.afttDetailCloseActionBtn.addEventListener('click', closeAfttMatchDetailsModal);
  }
  if (elements.afttDetailModal) {
    elements.afttDetailModal.addEventListener('click', (e) => {
      if (e.target === elements.afttDetailModal) closeAfttMatchDetailsModal();
    });
  }

  // Table header sorting in preview modal
  document.querySelectorAll('.preview-players-table th.sortable').forEach(th => {
    th.addEventListener('click', () => {
      const field = th.dataset.sort;
      if (!field) return;

      if (previewSortState.column === field) {
        // Toggle direction
        previewSortState.direction = previewSortState.direction === 'asc' ? 'desc' : 'asc';
      } else {
        previewSortState.column = field;
        // Default direction for name is asc (A-Z), for ranking is asc (best rank first), others desc
        if (field === 'name' || field === 'ranking') {
          previewSortState.direction = 'asc';
        } else {
          previewSortState.direction = 'desc';
        }
      }

      renderPreviewPlayersTable();
    });
  });

  // ESC key
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (elements.modal.classList.contains('open')) closeTableModal();
      if (elements.previewModal.classList.contains('open')) closePreviewModal();
      if (elements.afttDetailModal && elements.afttDetailModal.classList.contains('open')) closeAfttMatchDetailsModal();
    }
  });

  // Week selection in table modal
  elements.weekSelect.addEventListener('change', (e) => {
    const selected = parseInt(e.target.value, 10);
    if (selected && selected !== appState.currentWeek) {
      appState.currentWeek = selected;
      updateWeekNavButtons();
      loadWeekData(appState.currentWeek);
    }
  });

  elements.prevWeekBtn.addEventListener('click', () => {
    if (appState.currentWeek > 1) {
      appState.currentWeek--;
      updateWeekNavButtons();
      loadWeekData(appState.currentWeek);
    }
  });

  elements.nextWeekBtn.addEventListener('click', () => {
    if (appState.currentWeek < 22) {
      appState.currentWeek++;
      updateWeekNavButtons();
      loadWeekData(appState.currentWeek);
    }
  });

  // Header Refresh
  elements.refreshBtn.addEventListener('click', () => {
    loadLatestTabellenData();
    loadWeekData(appState.currentWeek, true);
    loadPreviewData();
    loadInterclubData();
    loadAfttRatingsData();
    loadMatchReports().then(() => {
      if (appState.currentMode === 'berichte') {
        renderMatchReports(appState.berichteSelectedWeek);
      }
    });
    if (appState.currentMode === 'calculator') {
      renderCalculator();
    }
  });

  // Floating Scroll-to-Top Button ("Nach oben")
  if (elements.scrollToTopBtn) {
    window.addEventListener('scroll', () => {
      const scrollY = window.scrollY || document.documentElement.scrollTop || 0;
      elements.scrollToTopBtn.classList.toggle('visible', scrollY > 300);
    }, { passive: true });

    elements.scrollToTopBtn.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }
}

// ==========================================================================
// AFTT Punkte-Rechner (calculette.php Integration)
// ==========================================================================

// Official AFTT Points Calculation Algorithm
function calculateAfttMatchPoints(playerPts, oppPts, isWin, coeff = 1.0, lossFactor = 0.8) {
  const diff = playerPts - oppPts;
  const absDiff = Math.abs(diff);

  let winExpected = 0;
  let winUnexpected = 0;

  if (absDiff <= 25) {
    winExpected = 9; winUnexpected = 10;
  } else if (absDiff <= 50) {
    winExpected = 8; winUnexpected = 12;
  } else if (absDiff <= 75) {
    winExpected = 7; winUnexpected = 14;
  } else if (absDiff <= 100) {
    winExpected = 6; winUnexpected = 16;
  } else if (absDiff <= 150) {
    winExpected = 5; winUnexpected = 18;
  } else if (absDiff <= 200) {
    winExpected = 4; winUnexpected = 20;
  } else if (absDiff <= 250) {
    winExpected = 3; winUnexpected = 24;
  } else if (absDiff <= 300) {
    winExpected = 2; winUnexpected = 28;
  } else if (absDiff <= 400) {
    winExpected = 1; winUnexpected = 32;
  } else {
    winExpected = 0; winUnexpected = 40;
  }

  let winPoints = 0;
  let lossPoints = 0;

  if (diff >= 0) {
    winPoints = winExpected * coeff;
    lossPoints = -(winUnexpected * coeff * lossFactor);
  } else {
    winPoints = winUnexpected * coeff;
    lossPoints = -(winExpected * coeff * lossFactor);
  }

  const delta = isWin ? winPoints : lossPoints;

  return {
    diff,
    absDiff,
    winPoints,
    lossPoints,
    delta,
    isExpectedWin: diff >= 0
  };
}

// Smart Name Splitter & Formatter (Nachname Vorname)
function formatNameLastFirst(name) {
  if (!name) return { lastName: '', firstName: '', display: '' };
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) {
    const single = parts[0].charAt(0).toUpperCase() + parts[0].slice(1).toLowerCase();
    return { lastName: single, firstName: '', display: single };
  }

  const particles = ['van', 'van de', 'van den', 'van der', 'vander', 'de', 'du', 'des', 'le', 'la', 'von', 'd\''];
  let particleIndex = -1;
  for (let i = 1; i < parts.length; i++) {
    const rem = parts.slice(i).join(' ').toLowerCase();
    for (const p of particles) {
      if (rem.startsWith(p + ' ')) {
        particleIndex = i;
        break;
      }
    }
    if (particleIndex !== -1) break;
  }

  let firstName = '';
  let lastName = '';
  if (particleIndex > 0) {
    firstName = parts.slice(0, particleIndex).join(' ');
    lastName = parts.slice(particleIndex).join(' ');
  } else {
    lastName = parts[parts.length - 1];
    firstName = parts.slice(0, -1).join(' ');
  }

  const capitalize = (str) => {
    return str.split(/(\s+|-)/).map(segment => {
      if (/^\s+$/.test(segment) || segment === '-') return segment;
      return segment.charAt(0).toUpperCase() + segment.slice(1).toLowerCase();
    }).join('');
  };

  const l = capitalize(lastName);
  const f = capitalize(firstName);
  return {
    lastName: l,
    firstName: f,
    display: `${l} ${f}`.trim()
  };
}

let calcState = {
  currentRoster: [], // Current Astoria options
  oppRoster: [],    // Current Opponent options
  selectedMyPlayer: null,
  matches: [
    { oppIndex: -2, isWin: true },
    { oppIndex: -2, isWin: true },
    { oppIndex: -2, isWin: true },
    { oppIndex: -2, isWin: true }
  ]
};

function initCalculator() {
  const maxWeeks = 22;

  // Initialize Week Select options if empty
  if (elements.calcWeekSelect && elements.calcWeekSelect.options.length === 0) {
    for (let w = 1; w <= maxWeeks; w++) {
      const opt = document.createElement('option');
      opt.value = w;
      opt.textContent = `Spieltag ${w}`;
      elements.calcWeekSelect.appendChild(opt);
    }

    elements.calcWeekSelect.addEventListener('change', (e) => {
      appState.calcSelectedWeek = parseInt(e.target.value, 10);
      appState.calcUserManuallyChangedWeek = true;
      resetMatchChoices();
      renderCalculator();
    });
  }

  // Pre-select upcoming matchday unless manually chosen by user
  const defWeek = getTeamNextWeek(appState.calcSelectedTeam);
  if (!appState.calcUserManuallyChangedWeek || !appState.calcSelectedWeek) {
    appState.calcSelectedWeek = defWeek;
  }
  if (elements.calcWeekSelect) {
    elements.calcWeekSelect.value = appState.calcSelectedWeek;
  }

  // Team pills click handling
  const pillBar = document.querySelector('.calc-team-pills-bar');
  if (pillBar && !pillBar.dataset.init) {
    pillBar.dataset.init = 'true';
    pillBar.addEventListener('click', (e) => {
      const btn = e.target.closest('.calc-team-pill');
      if (!btn) return;
      const team = btn.dataset.team;
      appState.calcSelectedTeam = team;
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem('astoria_calc_team', team);
        }
      } catch(e) {}
      if (!appState.calcUserManuallyChangedWeek) {
        appState.calcSelectedWeek = getTeamNextWeek(team);
        if (elements.calcWeekSelect) elements.calcWeekSelect.value = appState.calcSelectedWeek;
      }
      resetMatchChoices();
      renderCalculator();
    });
  }

  // Calculate & Reset button listeners
  if (elements.calculatePointsBtn && !elements.calculatePointsBtn.dataset.init) {
    elements.calculatePointsBtn.dataset.init = 'true';
    elements.calculatePointsBtn.addEventListener('click', () => {
      executeCalculator();
      if (elements.calcResultBox) {
        elements.calcResultBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    });
  }

  if (elements.resetCalculatorBtn && !elements.resetCalculatorBtn.dataset.init) {
    elements.resetCalculatorBtn.dataset.init = 'true';
    elements.resetCalculatorBtn.addEventListener('click', () => {
      resetCalculator();
    });
  }

  resetMatchChoices();
  renderCalculator();
}

function resetMatchChoices() {
  const teamLetter = appState.calcSelectedTeam || 'A';
  calcState.matches = [
    { oppIndex: -2, isWin: true },
    { oppIndex: -2, isWin: true },
    { oppIndex: -2, isWin: true },
    { oppIndex: (teamLetter === 'Damen' ? -1 : -2), isWin: true }
  ];
}

// Team -> Player selection persistence in localStorage
function getSavedPlayerForTeam(teamLetter) {
  try {
    if (typeof localStorage !== 'undefined') {
      const key = localStorage.getItem(`astoria_calc_my_player_${teamLetter}`);
      if (key) return key;
      const mapStr = localStorage.getItem('astoria_calc_team_players');
      if (mapStr) {
        const map = JSON.parse(mapStr);
        if (map && map[teamLetter]) return map[teamLetter];
      }
    }
  } catch(e) {}
  return null;
}

function savePlayerForTeam(teamLetter, player) {
  if (!player || !teamLetter) return;
  const saveKey = player.licence || player.name;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(`astoria_calc_my_player_${teamLetter}`, saveKey);
      let map = {};
      const mapStr = localStorage.getItem('astoria_calc_team_players');
      if (mapStr) {
        try { map = JSON.parse(mapStr) || {}; } catch(e) {}
      }
      map[teamLetter] = saveKey;
      localStorage.setItem('astoria_calc_team_players', JSON.stringify(map));
    }
  } catch(e) {}
}

function renderCalculator() {
  const teamLetter = appState.calcSelectedTeam || 'A';
  const week = appState.calcSelectedWeek || getUpcomingMatchday();

  // Update Active Team Pill
  document.querySelectorAll('.calc-team-pill').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.team === teamLetter);
  });

  // Division mapping
  const teamDivisions = {
    'A': 'Série D - RegionIWB - Hommes',
    'B': 'Division 3E - Prov. Liège - Hommes',
    'C': 'Division 4D - Prov. Liège - Hommes',
    'D': 'Division 5F - Prov. Liège - Hommes',
    'E': 'Division 6D - Prov. Liège - Hommes',
    'F': 'Division 6E - Prov. Liège - Hommes',
    'Damen': 'Division 2B - Prov. Liège - Dames'
  };

  if (elements.calcDivisionTag) {
    elements.calcDivisionTag.textContent = teamDivisions[teamLetter] || 'Prov. Liège';
  }

  // Find fixture for this team in this week
  const weekSchedule = (appState.interclubData?.schedule || window.BUNDLED_INTERCLUB_DATA?.schedule || window.BUNDLED_WEEKS_DATA || {})[week] || [];
  const scheduledMatch = weekSchedule.find(t => t.letter === teamLetter)?.matches?.find(m => m.isAstoriaMatch);

  let oppTeamName = '';
  let isHome = true;
  let fixtureText = '';

  if (scheduledMatch) {
    isHome = scheduledMatch.home?.includes('Astoria') ?? (scheduledMatch.isHome ?? true);
    oppTeamName = (isHome ? scheduledMatch.away : scheduledMatch.home) || '';
    fixtureText = `${isHome ? (teamLetter === 'Damen' ? 'Astoria Damen' : 'Astoria ' + teamLetter) : oppTeamName} vs. ${isHome ? oppTeamName : (teamLetter === 'Damen' ? 'Astoria Damen' : 'Astoria ' + teamLetter)} (${isHome ? 'Heimspiel' : 'Auswärtsspiel'})`;
  } else {
    oppTeamName = 'Gegner';
    fixtureText = `Spieltag ${week} · ${teamLetter === 'Damen' ? 'Astoria Damen' : 'Astoria ' + teamLetter}`;
  }

  if (elements.calcFixtureBadge) {
    elements.calcFixtureBadge.textContent = fixtureText;
  }

  if (elements.calcMatchesSectionTitle) {
    elements.calcMatchesSectionTitle.textContent = `Die 4 Einzelbegegnungen gegen ${oppTeamName || 'den Gegner'}`;
  }

  // 1. Build Astoria Player Options (alphabetisch nach Nachnamen)
  const reportsMap = appState.matchReports || window.BUNDLED_MATCH_REPORTS || window.BUNDLED_INTERCLUB_DATA?.matchReports || {};
  const playedNamesSet = new Set();

  Object.values(reportsMap).forEach(reportsList => {
    (reportsList || []).filter(r => r.teamLetter === teamLetter).forEach(r => {
      const pList = r.isHome ? r.homePlayers : r.awayPlayers;
      (pList || []).forEach(p => {
        if (p.name) playedNamesSet.add(p.name.toUpperCase().trim());
      });
    });
  });

  const afttData = appState.afttRatingsData || window.BUNDLED_AFTT_RATINGS_DATA || window.BUNDLED_AFTT_RATINGS || {};
  const clubRostersBundle = window.BUNDLED_CLUB_ROSTERS || {};
  // WICHTIG: Nur echte Spieler des TTC Astoria Kelmis (Club-ID L296) für "Unsere Spieler" verwenden!
  const astoriaClubRoster = clubRostersBundle.clubRosters?.['L296'] || [];

  const officialAstoriaSet = new Set();
  (afttData.players || []).forEach(p => {
    if (p.licence) officialAstoriaSet.add(p.licence.trim());
    if (p.name) officialAstoriaSet.add(p.name.trim().toLowerCase());
  });

  const allAstoriaMap = new Map();

  (afttData.players || []).forEach(p => {
    const norm = formatNameLastFirst(p.name);
    const key = norm.display.toLowerCase();
    if (!allAstoriaMap.has(key)) {
      // WICHTIG: Der AFTT Punkte-Rechner darf als Grundlage nur die zum Monatswechsel gültigen offiziellen
      // AFTT-Punkte (officialAfttPointsNum) verwenden, NICHT die unter dem Monat hochgerechneten Live-Punkte!
      const officialPts = p.officialAfttPointsNum !== undefined
        ? p.officialAfttPointsNum
        : (p.rankingPointsNum || (p.rankingPoints ? parseFloat(p.rankingPoints.replace(/\s+/g, '').replace(',', '.')) : 0));
      allAstoriaMap.set(key, {
        name: p.name,
        ranking: p.ranking,
        points: officialPts,
        licence: p.licence || '',
        lastName: norm.lastName,
        firstName: norm.firstName,
        display: norm.display
      });
    }
  });

  astoriaClubRoster.forEach(p => {
    // Strikter Schutz: Nur hinzufügen, wenn der Spieler nachweislich zu Astoria Kelmis gehört!
    const isAstoria = (p.licence && officialAstoriaSet.has(p.licence.trim())) ||
                      (p.name && officialAstoriaSet.has(p.name.trim().toLowerCase())) ||
                      (p.club && (p.club === 'L296' || p.club.toLowerCase().includes('astoria')));
    if (officialAstoriaSet.size > 0 && !isAstoria) return;

    const norm = formatNameLastFirst(p.name);
    const key = norm.display.toLowerCase();
    if (!allAstoriaMap.has(key)) {
      allAstoriaMap.set(key, {
        name: p.name,
        ranking: p.ranking,
        points: p.points || 0,
        licence: p.licence || '',
        lastName: norm.lastName,
        firstName: norm.firstName,
        display: norm.display
      });
    }
  });

  const allAstoriaList = Array.from(allAstoriaMap.values());

  const regularPlayers = allAstoriaList.filter(p => playedNamesSet.has(p.name.toUpperCase().trim()) || playedNamesSet.has(p.display.toUpperCase().trim()));
  const otherPlayers = allAstoriaList.filter(p => !playedNamesSet.has(p.name.toUpperCase().trim()) && !playedNamesSet.has(p.display.toUpperCase().trim()));

  // Sort both groups alphabetically by Nachname, then Vorname
  const sortAlpha = (a, b) => a.lastName.localeCompare(b.lastName, 'de', { sensitivity: 'base' }) || a.firstName.localeCompare(b.firstName, 'de', { sensitivity: 'base' });
  regularPlayers.sort(sortAlpha);
  otherPlayers.sort(sortAlpha);

  calcState.currentRoster = [...regularPlayers, ...otherPlayers];

  // Populate #calcMyPlayerSelect
  if (elements.calcMyPlayerSelect) {
    elements.calcMyPlayerSelect.innerHTML = '';

    if (regularPlayers.length > 0) {
      const grpRegulars = document.createElement('optgroup');
      grpRegulars.label = `⭐ Bereits für Astoria ${teamLetter} gespielt (${regularPlayers.length})`;
      regularPlayers.forEach(p => {
        const idx = calcState.currentRoster.indexOf(p);
        const opt = document.createElement('option');
        opt.value = idx;
        opt.textContent = `${p.display} (${p.ranking} · ${p.points.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Pkt.)`;
        grpRegulars.appendChild(opt);
      });
      elements.calcMyPlayerSelect.appendChild(grpRegulars);

      const sep = document.createElement('option');
      sep.disabled = true;
      sep.textContent = '┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄';
      elements.calcMyPlayerSelect.appendChild(sep);

      const grpOthers = document.createElement('optgroup');
      grpOthers.label = `👥 Alle weiteren Astoria-Spieler (${otherPlayers.length})`;
      otherPlayers.forEach(p => {
        const idx = calcState.currentRoster.indexOf(p);
        const opt = document.createElement('option');
        opt.value = idx;
        opt.textContent = `${p.display} (${p.ranking} · ${p.points.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Pkt.)`;
        grpOthers.appendChild(opt);
      });
      elements.calcMyPlayerSelect.appendChild(grpOthers);
    } else {
      allAstoriaList.sort(sortAlpha).forEach(p => {
        const idx = calcState.currentRoster.indexOf(p);
        const opt = document.createElement('option');
        opt.value = idx;
        opt.textContent = `${p.display} (${p.ranking} · ${p.points.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Pkt.)`;
        elements.calcMyPlayerSelect.appendChild(opt);
      });
    }

    elements.calcMyPlayerSelect.onchange = () => {
      const idx = parseInt(elements.calcMyPlayerSelect.value, 10);
      calcState.selectedMyPlayer = calcState.currentRoster[idx] || calcState.currentRoster[0];
      savePlayerForTeam(teamLetter, calcState.selectedMyPlayer);
      updateCalcPlayerInfo();
      executeCalculator();
    };

    // Determine initial selection: look up saved player for THIS team, or default to first regular (Stammspieler)
    const savedPlayerKey = getSavedPlayerForTeam(teamLetter);

    let defaultIdx = 0;
    if (savedPlayerKey) {
      const sKey = savedPlayerKey.trim().toLowerCase();
      const foundIdx = calcState.currentRoster.findIndex(p =>
        (p.licence && p.licence.trim().toLowerCase() === sKey) ||
        (p.name && p.name.trim().toLowerCase() === sKey) ||
        (p.display && p.display.trim().toLowerCase() === sKey)
      );
      if (foundIdx >= 0) {
        defaultIdx = foundIdx;
      }
    }

    elements.calcMyPlayerSelect.value = defaultIdx;
    elements.calcMyPlayerSelect.selectedIndex = defaultIdx;
    calcState.selectedMyPlayer = calcState.currentRoster[defaultIdx] || calcState.currentRoster[0];
    updateCalcPlayerInfo();
  }

  // 2. Build Opponent Player Options (Dedupliziert & Alphabetisch nach Nachnamen)
  const previewData = appState.previewData || window.BUNDLED_PREVIEW_DATA || {};
  const oppLineup = (previewData.opponents && previewData.opponents[oppTeamName]) || [];

  const oppClubCode = (clubRostersBundle.teamToClubCode && clubRostersBundle.teamToClubCode[oppTeamName]) || '';
  const oppClubAll = (oppClubCode && clubRostersBundle.clubRosters && clubRostersBundle.clubRosters[oppClubCode]) || [];

  const oppRegulars = [];
  const oppRegularKeys = new Set();

  oppLineup.forEach(p => {
    const norm = formatNameLastFirst(p.name);
    const key = norm.display.toLowerCase();
    if (!oppRegularKeys.has(key)) {
      oppRegularKeys.add(key);
      let pts = p.rankingPoints ? parseFloat(p.rankingPoints.replace(/\s+/g, '').replace(',', '.')) : 0;
      if (isNaN(pts) || pts <= 0) {
        // Fallback: check oppClubAll
        const clubHit = oppClubAll.find(x => x.name.trim().toLowerCase() === p.name.trim().toLowerCase() || formatNameLastFirst(x.name).display.toLowerCase() === key);
        if (clubHit && clubHit.points > 0) {
          pts = clubHit.points;
        } else {
          // Check previewData.previews
          Object.values(previewData.previews || {}).forEach(prev => {
            const hit = (prev.players || []).find(x => x.name.trim().toLowerCase() === p.name.trim().toLowerCase() || formatNameLastFirst(x.name).display.toLowerCase() === key);
            if (hit && hit.rankingPoints) {
              const prevPts = parseFloat(hit.rankingPoints.replace(/\s+/g, '').replace(',', '.'));
              if (prevPts > 0) pts = prevPts;
            }
          });
        }
      }
      oppRegulars.push({
        name: p.name,
        ranking: p.ranking,
        points: isNaN(pts) ? 0 : pts,
        lastName: norm.lastName,
        firstName: norm.firstName,
        display: norm.display
      });
    }
  });

  const oppOthers = [];
  const oppOtherKeys = new Set();

  oppClubAll.forEach(p => {
    const norm = formatNameLastFirst(p.name);
    const key = norm.display.toLowerCase();
    // Exclude if already in regulars or already added to others
    if (!oppRegularKeys.has(key) && !oppOtherKeys.has(key)) {
      oppOtherKeys.add(key);
      oppOthers.push({
        name: p.name,
        ranking: p.ranking,
        points: p.points || 0,
        lastName: norm.lastName,
        firstName: norm.firstName,
        display: norm.display
      });
    }
  });

  // Sort both groups alphabetically by Nachname, then Vorname
  oppRegulars.sort(sortAlpha);
  oppOthers.sort(sortAlpha);

  calcState.oppRoster = [...oppRegulars, ...oppOthers];
  if (calcState.oppRoster.length === 0) {
    for (let d = 1; d <= 4; d++) {
      calcState.oppRoster.push({
        name: `Gegner ${d}`,
        ranking: 'NC',
        points: 0,
        lastName: `Gegner ${d}`,
        firstName: '',
        display: `Gegner ${d}`
      });
    }
  }

  // 3. Render 4 Match Rows
  renderMatchRows(oppTeamName, oppRegulars, oppOthers, teamLetter);

  // Execute initial calculation
  executeCalculator();
}

function updateCalcPlayerInfo() {
  const p = calcState.selectedMyPlayer;
  if (!elements.calcPlayerInfoBar || !p) return;
  elements.calcPlayerInfoBar.innerHTML = `
    <div class="calc-player-badge">
      <span>Ausgewählt:</span> <strong>${p.display || p.name}</strong>
      <span class="ranking-badge ranking-${p.ranking.toLowerCase()}">${p.ranking}</span>
    </div>
    <div class="calc-player-badge">
      <span>Offizielle AFTT-Punkte:</span>
      <span class="calc-pts-badge">${p.points.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Pkt.</span>
    </div>
  `;
}

function renderMatchRows(oppTeamName, oppRegulars, oppOthers, teamLetter) {
  if (!elements.calcMatchesList) return;
  elements.calcMatchesList.innerHTML = '';

  for (let mIdx = 0; mIdx < 4; mIdx++) {
    const matchRow = document.createElement('div');
    matchRow.className = 'calc-match-row';
    matchRow.dataset.matchIdx = mIdx;

    const rowHeader = document.createElement('div');
    rowHeader.className = 'calc-match-header';
    rowHeader.innerHTML = `
      <div class="calc-match-title">
        <span class="calc-match-number-badge">Einzel ${mIdx + 1}</span>
        <span>Gegner auswählen:</span>
      </div>
      <div class="calc-match-preview-pill" id="calcMatchPossibilities_${mIdx}">
        Noch kein Gegner ausgewählt
      </div>
    `;
    matchRow.appendChild(rowHeader);

    const rowBody = document.createElement('div');
    rowBody.className = 'calc-match-body';

    // Dropdown
    const select = document.createElement('select');
    select.className = 'calc-select calc-opp-select';
    select.dataset.matchIdx = mIdx;

    // Option 1: Placeholder empty option
    const optPlaceholder = document.createElement('option');
    optPlaceholder.value = '';
    optPlaceholder.disabled = true;
    optPlaceholder.textContent = '— Gegenspieler auswählen —';
    select.appendChild(optPlaceholder);

    // Option 2: Kein Spieler (entfällt)
    const optNone = document.createElement('option');
    optNone.value = '-1';
    optNone.textContent = '🚫 Kein Spieler (entfällt)';
    select.appendChild(optNone);

    if (oppRegulars.length > 0) {
      const grpReg = document.createElement('optgroup');
      grpReg.label = `⭐ Stammspieler ${oppTeamName || 'dieses Teams'} (${oppRegulars.length})`;
      oppRegulars.forEach(op => {
        const idx = calcState.oppRoster.indexOf(op);
        const opt = document.createElement('option');
        opt.value = idx;
        opt.textContent = `${op.display} (${op.ranking} · ${op.points.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Pkt.)`;
        grpReg.appendChild(opt);
      });
      select.appendChild(grpReg);

      if (oppOthers.length > 0) {
        const sep = document.createElement('option');
        sep.disabled = true;
        sep.textContent = '┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄';
        select.appendChild(sep);

        const grpOth = document.createElement('optgroup');
        grpOth.label = `👥 Weitere Spieler des Vereins (${oppOthers.length})`;
        oppOthers.forEach(op => {
          const idx = calcState.oppRoster.indexOf(op);
          const opt = document.createElement('option');
          opt.value = idx;
          opt.textContent = `${op.display} (${op.ranking} · ${op.points.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Pkt.)`;
          grpOth.appendChild(opt);
        });
        select.appendChild(grpOth);
      }
    } else {
      calcState.oppRoster.forEach((op, idx) => {
        const opt = document.createElement('option');
        opt.value = idx;
        opt.textContent = `${op.display} (${op.ranking} · ${op.points.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Pkt.)`;
        select.appendChild(opt);
      });
    }

    // Default select index:
    // If Damen match 4: defaults to -1 (Kein Spieler entfällt)
    // Otherwise: defaults to empty ("") so no opponent is pre-selected!
    let defaultVal = '';
    let currentIdx = calcState.matches[mIdx]?.oppIndex;

    if (currentIdx !== undefined && currentIdx !== -2) {
      defaultVal = currentIdx.toString();
    } else if (teamLetter === 'Damen' && mIdx === 3) {
      defaultVal = '-1';
      calcState.matches[3].oppIndex = -1;
    } else {
      defaultVal = '';
      calcState.matches[mIdx].oppIndex = -2;
    }

    select.value = defaultVal;

    select.addEventListener('change', (e) => {
      const val = e.target.value;
      calcState.matches[mIdx].oppIndex = val === '' ? -2 : parseInt(val, 10);
      executeCalculator();
    });

    rowBody.appendChild(select);

    // Toggle Buttons (Sieg vs Niederlage)
    const toggleGroup = document.createElement('div');
    toggleGroup.className = 'calc-result-toggle-group';

    const winBtn = document.createElement('button');
    winBtn.type = 'button';
    winBtn.className = `calc-result-btn win ${calcState.matches[mIdx].isWin ? 'active' : ''}`;
    winBtn.innerHTML = `🏆 Sieg`;
    winBtn.addEventListener('click', () => {
      calcState.matches[mIdx].isWin = true;
      winBtn.classList.add('active');
      lossBtn.classList.remove('active');
      executeCalculator();
    });

    const lossBtn = document.createElement('button');
    lossBtn.type = 'button';
    lossBtn.className = `calc-result-btn loss ${!calcState.matches[mIdx].isWin ? 'active' : ''}`;
    lossBtn.innerHTML = `❌ Niederlage`;
    lossBtn.addEventListener('click', () => {
      calcState.matches[mIdx].isWin = false;
      lossBtn.classList.add('active');
      winBtn.classList.remove('active');
      executeCalculator();
    });

    toggleGroup.appendChild(winBtn);
    toggleGroup.appendChild(lossBtn);
    rowBody.appendChild(toggleGroup);

    matchRow.appendChild(rowBody);

    // Match Footer with Delta
    const rowFooter = document.createElement('div');
    rowFooter.className = 'calc-match-footer';
    rowFooter.innerHTML = `
      <span class="calc-possibilities-text" id="calcMatchPossText_${mIdx}">-</span>
      <span class="calc-match-delta neutral" id="calcMatchDelta_${mIdx}">—</span>
    `;
    matchRow.appendChild(rowFooter);

    elements.calcMatchesList.appendChild(matchRow);
  }
}

function executeCalculator() {
  const myPlayer = calcState.selectedMyPlayer;
  if (!myPlayer) return;

  let totalDelta = 0;
  let totalWins = 0;
  let totalLosses = 0;
  let activeMatchesCount = 0;

  const breakdownRows = [];

  calcState.matches.forEach((m, idx) => {
    const possPill = document.getElementById(`calcMatchPossibilities_${idx}`);
    const possText = document.getElementById(`calcMatchPossText_${idx}`);
    const deltaBadge = document.getElementById(`calcMatchDelta_${idx}`);
    const toggleGroup = document.querySelector(`.calc-match-row[data-match-idx="${idx}"] .calc-result-toggle-group`);

    // State 1: Noch kein Gegner ausgewählt (leer)
    if (m.oppIndex === -2 || m.oppIndex === undefined) {
      if (toggleGroup) {
        toggleGroup.style.opacity = '0.4';
        toggleGroup.style.pointerEvents = 'auto';
      }
      if (possPill) possPill.textContent = 'Noch kein Gegner ausgewählt';
      if (possText) possText.textContent = 'Wähle einen Gegenspieler im Dropdown';
      if (deltaBadge) {
        deltaBadge.className = 'calc-match-delta neutral';
        deltaBadge.textContent = '—';
      }
      breakdownRows.push({
        matchNum: idx + 1,
        isPending: true,
        isSkipped: false,
        oppName: '— Noch nicht ausgewählt —',
        oppRanking: '—',
        oppPts: 0,
        diff: 0,
        isWin: false,
        delta: 0
      });
      return;
    }

    // State 2: Match entfällt / Kein Spieler
    if (m.oppIndex === -1) {
      if (toggleGroup) {
        toggleGroup.style.opacity = '0.35';
        toggleGroup.style.pointerEvents = 'none';
      }
      if (possPill) possPill.textContent = 'Match entfällt (Kein Spieler)';
      if (possText) possText.textContent = 'Keine Wertung (0,00 Pkt.)';
      if (deltaBadge) {
        deltaBadge.className = 'calc-match-delta neutral';
        deltaBadge.textContent = '0,00 Pkt.';
      }
      breakdownRows.push({
        matchNum: idx + 1,
        isPending: false,
        isSkipped: true,
        oppName: 'Kein Spieler (entfällt)',
        oppRanking: '—',
        oppPts: 0,
        diff: 0,
        isWin: false,
        delta: 0
      });
      return;
    }

    // State 3: Normal ausgewählter Spieler
    if (toggleGroup) {
      toggleGroup.style.opacity = '1';
      toggleGroup.style.pointerEvents = 'auto';
    }

    const opp = calcState.oppRoster[m.oppIndex] || calcState.oppRoster[0] || { name: 'Unbekannt', display: 'Unbekannt', ranking: 'NC', points: 0 };
    const res = calculateAfttMatchPoints(myPlayer.points, opp.points, m.isWin, 1.0, 0.8);

    totalDelta += res.delta;
    activeMatchesCount++;
    if (m.isWin) totalWins++;
    else totalLosses++;

    if (possPill) {
      possPill.textContent = `Diff: ${res.diff >= 0 ? '+' : ''}${res.diff.toFixed(1)} Pkt. (${res.diff >= 0 ? 'Du bist stärker' : 'Gegner ist stärker'})`;
    }

    if (possText) {
      possText.textContent = `Sieg: +${res.winPoints.toFixed(2)} Pkt. · Niederlage: ${res.lossPoints.toFixed(2)} Pkt.`;
    }

    if (deltaBadge) {
      const isPos = res.delta >= 0;
      deltaBadge.className = `calc-match-delta ${isPos ? 'positive' : 'negative'}`;
      deltaBadge.textContent = `${isPos ? '+' : ''}${res.delta.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Pkt.`;
    }

    breakdownRows.push({
      matchNum: idx + 1,
      isPending: false,
      isSkipped: false,
      oppName: opp.display || opp.name,
      oppRanking: opp.ranking,
      oppPts: opp.points,
      diff: res.diff,
      isWin: m.isWin,
      delta: res.delta
    });
  });

  // Display Result Box
  if (elements.calcResultBox) {
    elements.calcResultBox.style.display = 'flex';
  }

  // Total Delta
  if (elements.calcTotalDelta) {
    if (activeMatchesCount === 0) {
      elements.calcTotalDelta.className = 'calc-total-delta';
      elements.calcTotalDelta.style.color = 'var(--text-muted)';
      elements.calcTotalDelta.textContent = '0,00 Pkt.';
    } else {
      elements.calcTotalDelta.style.color = '';
      const isTotalPos = totalDelta >= 0;
      elements.calcTotalDelta.className = `calc-total-delta ${isTotalPos ? 'positive' : 'negative'}`;
      elements.calcTotalDelta.textContent = `${isTotalPos ? '+' : ''}${totalDelta.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Pkt.`;
    }
  }

  // Summary Stats
  if (elements.calcSummaryStats) {
    if (activeMatchesCount === 0) {
      elements.calcSummaryStats.textContent = 'Wähle deine Gegenspieler oben in den Feldern aus.';
    } else {
      const skippedCount = calcState.matches.filter(m => m.oppIndex === -1).length;
      let summaryStr = `${activeMatchesCount} ${activeMatchesCount === 1 ? 'Einzel gewertet' : 'Einzel gewertet'} · ${totalWins} ${totalWins === 1 ? 'Sieg' : 'Siege'} · ${totalLosses} ${totalLosses === 1 ? 'Niederlage' : 'Niederlagen'}`;
      if (skippedCount > 0) {
        summaryStr += ` (${skippedCount} entfallen)`;
      }
      elements.calcSummaryStats.textContent = summaryStr;
    }
  }

  // Points Progression
  const newPts = Math.max(0, myPlayer.points + totalDelta);
  if (elements.calcBeforePts) {
    elements.calcBeforePts.textContent = `${myPlayer.points.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Pkt.`;
  }
  if (elements.calcAfterPts) {
    elements.calcAfterPts.textContent = `${newPts.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Pkt.`;
  }

  // Table Breakdown
  if (elements.calcBreakdownTbody) {
    elements.calcBreakdownTbody.innerHTML = '';
    breakdownRows.forEach(r => {
      const tr = document.createElement('tr');
      if (r.isPending) {
        tr.innerHTML = `
          <td><strong>Einzel ${r.matchNum}</strong></td>
          <td><em style="color: var(--text-muted); font-size: 0.88rem;">— Noch nicht ausgewählt —</em></td>
          <td><span style="color: var(--text-muted);">—</span></td>
          <td><span style="color: var(--text-muted); font-size: 0.82rem;">Ausstehend</span></td>
          <td><span style="color: var(--text-muted); font-size: 0.85rem;">—</span></td>
          <td class="text-end"><strong style="color: var(--text-muted);">—</strong></td>
        `;
      } else if (r.isSkipped) {
        tr.innerHTML = `
          <td><strong>Einzel ${r.matchNum}</strong></td>
          <td><em style="color: var(--text-muted);">🚫 Kein Spieler (entfällt)</em></td>
          <td><span style="color: var(--text-muted);">—</span></td>
          <td><span style="color: var(--text-muted); font-size: 0.82rem;">Keine Wertung</span></td>
          <td><span style="color: var(--text-muted); font-size: 0.85rem;">—</span></td>
          <td class="text-end"><strong style="color: var(--text-muted);">0,00 Pkt.</strong></td>
        `;
      } else {
        const isPos = r.delta >= 0;
        const diffFormatted = `${r.diff >= 0 ? '+' : ''}${r.diff.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} Pkt.`;
        const diffLabel = r.diff > 25 ? 'Normaler Sieg erwartet' : (r.diff < -25 ? 'Möglicher Exploit / Außenseiter' : 'Ausgeglichen (0–25 Pkt.)');

        tr.innerHTML = `
          <td><strong>Einzel ${r.matchNum}</strong></td>
          <td><strong>${r.oppName}</strong></td>
          <td>
            <span class="ranking-badge ranking-${r.oppRanking.toLowerCase()}">${r.oppRanking}</span>
            <span style="color: var(--text-muted); font-size: 0.82rem; margin-left: 4px;">${r.oppPts.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Pkt.</span>
          </td>
          <td>
            <div style="font-weight: 600;">${diffFormatted}</div>
            <div style="font-size: 0.75rem; color: var(--text-muted);">${diffLabel}</div>
          </td>
          <td>
            <span style="font-weight: 700; color: ${r.isWin ? '#059669' : '#dc2626'};">
              ${r.isWin ? '🏆 Sieg' : '❌ Niederlage'}
            </span>
          </td>
          <td class="text-end">
            <strong style="color: ${isPos ? '#059669' : '#dc2626'}; font-size: 0.95rem;">
              ${isPos ? '+' : ''}${r.delta.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Pkt.
            </strong>
          </td>
        `;
      }
      elements.calcBreakdownTbody.appendChild(tr);
    });
  }
}

function resetCalculator() {
  appState.calcUserManuallyChangedWeek = false;
  appState.calcSelectedWeek = getTeamNextWeek(appState.calcSelectedTeam);
  if (elements.calcWeekSelect) {
    elements.calcWeekSelect.value = appState.calcSelectedWeek;
  }
  resetMatchChoices();
  renderCalculator();
}

// Bootstrap
async function initApp() {
  // Pre-load all bundled weeks into memory cache (Spieltage 1 to 6)
  if (window.BUNDLED_WEEKS_DATA) {
    Object.assign(appState.cachedWeeks, window.BUNDLED_WEEKS_DATA);
  }

  initWeekSelector();
  initBerichteWeekSelector();
  setupEventListeners();

  // 1. Immediately initialize with bundled data if available (100% offline & instant in Android APK)
  if (window.BUNDLED_INITIAL_DATA && window.BUNDLED_INITIAL_DATA.teams) {
    appState.teamsData = window.BUNDLED_INITIAL_DATA.teams;
    updateDataStand(window.BUNDLED_INITIAL_DATA.lastUpdated);
    const autoWeek = detectLatestMatchday(appState.teamsData);
    appState.detectedCurrentWeek = autoWeek;
    appState.currentWeek = autoWeek;
    appState.nextWeek = getUpcomingMatchday();
    if (!appState.calcUserManuallyChangedWeek) {
      appState.calcSelectedWeek = appState.nextWeek;
    }
    initWeekSelector();
    updateWeekNavButtons();
    appState.cachedWeeks[autoWeek] = appState.teamsData;
    renderTeamsGrid();
  }

  // 2. Load preview data, interclub data, match reports & AFTT ratings
  loadPreviewData();
  loadInterclubData();
  loadMatchReports();
  loadAfttRatingsData();

  // Initialize synchronized desktop/mobile matrix scrollbars
  initMatrixScrollbar('interclubMatrixWrapper', 'interclubTopScrollbar', 'interclubTopScrollbarInner', 'interclubFloatingScrollbar', 'interclubFloatingScrollbarInner');
  initMatrixScrollbar('afttMatrixWrapper', 'afttTopScrollbar', 'afttTopScrollbarInner', 'afttFloatingScrollbar', 'afttFloatingScrollbarInner');

  // 3. In background: attempt live update if online (loads latest initial_data.json / current matchday from Google Drive)
  try {
    await loadLatestTabellenData();
    await loadAllWeeksData();
    await loadWeekData(appState.detectedCurrentWeek || 8, true);
  } catch(e) {}
}

document.addEventListener('DOMContentLoaded', initApp);


// --------------------------------------------------------------------------
// Kopfzeilen aller Tabellen beim Scrollen sichtbar halten: Ist der Tabellenkopf
// oben aus dem Bild gescrollt, wird er so weit nach unten verschoben, dass er
// direkt unter der fixierten Kopf-/Menüleiste (bzw. dem Fensterrand) steht.
// --------------------------------------------------------------------------
(function floatingTableHeads() {
  let ticking = false;
  const stickyTop = () => {
    let top = 0;
    for (const sel of ['.app-header', '.view-mode-bar']) {
      const el = document.querySelector(sel);
      if (!el || el.offsetParent === null) continue;
      const pos = getComputedStyle(el).position;
      if (pos !== 'sticky' && pos !== 'fixed') continue;
      const r = el.getBoundingClientRect();
      if (r.top <= 1 && r.bottom > top) top = r.bottom;
    }
    return top;
  };
  const reset = thead => {
    if (!thead.classList.contains('head-floating')) return;
    thead.classList.remove('head-floating');
    for (const th of thead.querySelectorAll('th')) th.style.transform = '';
  };
  const update = () => {
    ticking = false;
    const pageTop = stickyTop();
    for (const thead of document.querySelectorAll('table thead')) {
      const table = thead.closest('table');
      if (!table || table.offsetParent === null || table.classList.contains('stats-detail-table')) { if (table) reset(thead); continue; }
      const modalBody = table.closest('.modal-body');
      const limit = modalBody ? modalBody.getBoundingClientRect().top : pageTop;
      const tr = table.getBoundingClientRect();
      const hh = thead.getBoundingClientRect().height;
      const offset = Math.min(limit - tr.top, tr.height - hh * 2);
      if (offset <= 0) { reset(thead); continue; }
      thead.classList.add('head-floating');
      for (const th of thead.querySelectorAll('th')) {
        if (getComputedStyle(th).position === 'static') th.style.position = 'relative';
        th.style.transform = `translateY(${offset}px)`;
      }
    }
  };
  const request = () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } };
  document.addEventListener('scroll', request, { passive: true, capture: true });
  window.addEventListener('resize', request);
  document.addEventListener('click', () => setTimeout(request, 50), true);
})();
