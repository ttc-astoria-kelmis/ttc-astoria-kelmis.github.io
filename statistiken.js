// TTC Astoria Kelmis - Statistiken
// Eigener Reiter mit mehreren Unterpunkten. Neue Statistiken werden einfach in STATS_VIEWS ergänzt.

const STATS_VIEWS = [
  { id: 'prognose', icon: '🔮', label: 'Punkteprognose', search: true, render: () => renderPrognoseView() },
  { id: 'spieler', icon: '👤', label: 'Spieler', search: true, render: () => renderPlayerStatsView() },
  { id: 'teams', icon: '🏓', label: 'Teams', search: false, render: () => renderTeamStatsView() },
  { id: 'tabelle', icon: '📊', label: 'Tabellenprognose', search: false, render: () => renderTablePrognosisView() },
  { id: 'rekorde', icon: '🏅', label: 'Rekorde', search: false, render: () => renderRecordsView() },
  { id: 'verlauf', icon: '📈', label: 'Punkteverlauf', search: false, render: () => renderPointsHistoryView() }
];

const statsState = {
  view: 'prognose',
  filter: '',
  gamma: (() => {
    try {
      const g = parseFloat(localStorage.getItem('astoria_stats_gamma'));
      if (!isNaN(g) && g >= 0 && g <= 2) return g;
    } catch (e) {}
    return 0.65;
  })(),
  prognoseSort: { column: 'model', direction: 'desc' },
  playerSort: { column: 'games', direction: 'desc' },
  openTeams: new Set(),
  verlaufTeam: null,
  verlaufHidden: new Set(),
  openDetails: new Set()
};

// Modell-Parameter (aus den bisherigen Einzeln der Saison geschätzt):
// Siegchance = 1 / (1 + e^-((eigene Punkte - Gegnerpunkte + Form) / STATS_LOGIT_SCALE))
const STATS_LOGIT_SCALE = 135;
const STATS_FORM_PRIOR = 80; // wie stark die persönliche Form höchstens abweicht (Glättung bei wenigen Spielen)

// --------------------------------------------------------------------------
// Formel von Marijan: Trend der bisherigen Saison, gedämpft mit gamma
// --------------------------------------------------------------------------
function schaetzeSaisonEndePunkte(pStart, pAkt, gespielt, gesamt, gamma = 0.65) {
  if (gespielt <= 0) return Math.max(0, Math.round(pAkt));
  const verbleibend = Math.max(0, gesamt - gespielt);
  const schnittProSpiel = (pAkt - pStart) / gespielt;
  const prognose = pAkt + verbleibend * schnittProSpiel * gamma;
  return Math.max(0, Math.round(prognose)); // weniger als 0 Punkte gibt es nicht
}

// --------------------------------------------------------------------------
// Hilfsfunktionen
// --------------------------------------------------------------------------
function statsReportsList() {
  const map = appState.matchReports?.reports || appState.matchReports || window.BUNDLED_MATCH_REPORTS || {};
  const seen = new Set();
  const out = [];
  for (const [wk, list] of Object.entries(map)) {
    if (!Array.isArray(list)) continue;
    for (const r of list) {
      if (!r) continue;
      const id = r.matchId || `${wk}_${r.teamLetter}_${r.opponent}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ ...r, week: r.week || parseInt(wk, 10) });
    }
  }
  return out;
}

function statsParsePts(v) {
  if (typeof v === 'number') return v;
  if (!v || v === '-') return 0;
  const n = parseFloat(String(v).replace(/\s/g, '').replace(/ /g, '').replace(',', '.'));
  return isNaN(n) ? 0 : n;
}

// Punkte aus der Klassierung schätzen (Mitte der Punktespanne), falls keine Punkte bekannt sind
function statsPtsFromRanking(rank) {
  const r = String(rank || '').split('/')[0].trim().toUpperCase();
  const t = AFTT_THEORETICAL_THRESHOLDS;
  const i = t.findIndex(x => x.rank === r);
  if (i < 0) return 0;
  const upper = i > 0 ? t[i - 1].minPts : t[i].minPts + 300;
  return Math.round((t[i].minPts + upper) / 2);
}

function statsRankFromPts(pts) {
  for (const t of AFTT_THEORETICAL_THRESHOLDS) {
    if (pts >= t.minPts) return t.rank;
  }
  return 'NC';
}

function statsRankClass(r) {
  const s = String(r || '');
  if (s.startsWith('A') || s.startsWith('B')) return 'rank-b';
  if (s.startsWith('D')) return 'rank-d';
  if (s.startsWith('E') || s.startsWith('N')) return 'rank-e';
  return 'rank-c';
}

function statsSigmoid(z) {
  return 1 / (1 + Math.exp(-z));
}

function statsFmt(n, digits = 0) {
  if (n === null || n === undefined || isNaN(n)) return '–';
  return n.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function statsSigned(n, digits = 0) {
  if (n === null || n === undefined || isNaN(n)) return '–';
  const r = Number(n.toFixed(digits));
  return (r > 0 ? '+' : r < 0 ? '−' : '±') + statsFmt(Math.abs(r), digits);
}

function statsMatchesFilter(name) {
  const f = (statsState.filter || '').trim().toLowerCase();
  if (!f) return true;
  return toDisplayName(name).toLowerCase().includes(f);
}

function statsIsRealPlayer(n) {
  if (!n) return false;
  const s = String(n).trim().toLowerCase();
  return s && s !== 'inconnu' && !s.includes('/') && s !== '-';
}

// Einsätze der Astoria-Spieler je Mannschaft aus den Spielberichten
function statsAppearances() {
  const reports = statsReportsList();
  const teamMatches = {}; // letter -> Set(matchId)
  const players = {}; // key -> { name, perTeam: {letter: n} }
  for (const r of reports) {
    const L = r.teamLetter;
    if (!L) continue;
    (teamMatches[L] = teamMatches[L] || new Set()).add(r.matchId || `${r.week}_${r.opponent}`);
    const side = r.isHome ? r.homePlayers : r.awayPlayers;
    for (const pl of side || []) {
      if (!statsIsRealPlayer(pl.name)) continue;
      const key = normalizeTokensKey(pl.name);
      const e = players[key] = players[key] || { name: pl.name, perTeam: {} };
      e.perTeam[L] = (e.perTeam[L] || 0) + 1;
      e.lastWeek = e.lastWeek || {};
      e.lastWeek[L] = Math.max(e.lastWeek[L] || 0, r.week || 0);
    }
  }
  const teamPlayed = {};
  for (const [L, set] of Object.entries(teamMatches)) teamPlayed[L] = set.size;
  return { players, teamPlayed };
}

// Noch ausstehende Begegnungen je Mannschaft (ab dem nächsten eigenen Spieltag)
function statsRemainingSchedule(letter) {
  const from = getTeamNextWeek(letter);
  const out = [];
  for (let w = from; w <= 22; w++) {
    const team = getWeekTeamsList(w).find(t => t.letter === letter);
    const m = team?.matches?.find(x => x.isAstoriaMatch);
    if (!m || isScoredResult(m.score)) continue;
    const isHome = (m.home || '').toLowerCase().includes('astoria');
    const opp = (isHome ? m.away : m.home) || '';
    if (!opp || opp.toLowerCase().includes('bye')) continue;
    out.push({ week: w, opp, isHome });
  }
  return out;
}

// Voraussichtliche Gegnerspieler: gewichtet nach Einsätzen im Gegnerteam
function statsExpectedOpponents(oppTeam, gamesPerMatch, fallbackPts) {
  const roster = findOpponentPlayers(oppTeam, appState.previewData) || [];
  const list = [];
  let maxApp = 0;
  for (const pl of roster) maxApp = Math.max(maxApp, pl.appearances || 0);
  for (const pl of roster) {
    const played = pl.teamMatchesPlayed || maxApp || 0;
    const a = played > 0 ? Math.min(1, (pl.appearances || 0) / played) : 0;
    if (a <= 0) continue;
    const pts = statsParsePts(pl.rankingPointsNum) || statsParsePts(pl.rankingPoints) || statsPtsFromRanking(pl.ranking);
    if (!pts) continue;
    list.push({ name: pl.name, pts, a });
  }
  const sumA = list.reduce((s, x) => s + x.a, 0);
  if (sumA <= 0) {
    return { estimated: true, opponents: [{ name: 'unbekannt', pts: fallbackPts, q: gamesPerMatch }] };
  }
  return {
    estimated: false,
    opponents: list.map(x => ({ name: x.name, pts: x.pts, q: gamesPerMatch * x.a / sumA }))
  };
}

// Persönliche Form: wie viel besser/schlechter ein Spieler bisher gespielt hat, als seine Punkte erwarten lassen
function statsFitForm(games) {
  let b = 0;
  const S = STATS_LOGIT_SCALE;
  const tau2 = STATS_FORM_PRIOR * STATS_FORM_PRIOR;
  for (let it = 0; it < 25; it++) {
    let g = -b / tau2;
    let h = -1 / tau2;
    for (const x of games) {
      const p = statsSigmoid((x.diff + b) / S);
      g += ((x.won ? 1 : 0) - p) / S;
      h -= p * (1 - p) / (S * S);
    }
    const step = g / h;
    b -= step;
    if (Math.abs(step) < 0.01) break;
  }
  return b;
}

function statsPastGames(p) {
  const start = p.startPoints ?? p.rankingPointsNum ?? 0;
  const events = [];
  for (const key of ['weeklyDetails', 'weeklyDamenDetails']) {
    for (const [w, d] of Object.entries(p[key] || {})) events.push({ w: parseInt(w, 10) || 0, d });
  }
  events.sort((a, b) => a.w - b.w);
  const games = [];
  let cur = start;
  for (const ev of events) {
    for (const m of ev.d?.matches || []) {
      if (m && m.oppPoints) games.push({ diff: cur - m.oppPoints, oppPts: m.oppPoints, won: !!m.won });
    }
    cur += ev.d?.totalDelta || 0;
  }
  for (const t of p.tournaments || []) {
    for (const m of t?.matches || []) {
      if (m && m.oppPoints) games.push({ diff: start - m.oppPoints, oppPts: m.oppPoints, won: !!m.won, tournament: true });
    }
  }
  return games;
}

// --------------------------------------------------------------------------
// Punkteprognose für alle Spieler berechnen
// --------------------------------------------------------------------------
function computePointForecasts(gamma) {
  const aftt = appState.afttRatingsData?.players || window.BUNDLED_AFTT_RATINGS_DATA?.players || [];
  const { players: appMap, teamPlayed } = statsAppearances();
  const scheduleCache = {};
  const oppCache = {};
  const out = [];

  for (const p of aftt) {
    const current = Math.max(0, p.rankingPointsNum || 0); // weniger als 0 Punkte gibt es nicht
    const start = Math.max(0, p.startPoints ?? current);
    const past = statsPastGames(p);
    const k = p.matches > 0 ? p.matches : past.length;
    if (p.rankingPointsNum === undefined || k <= 0) continue;

    const key = normalizeTokensKey(p.name);
    const perTeam = appMap[key]?.perTeam || {};
    const lastWeek = appMap[key]?.lastWeek || {};
    // Stammteam: Mannschaft mit den meisten Einsätzen (bei Gleichstand die zuletzt gespielte)
    const stammTeam = Object.keys(perTeam).sort((a, b) =>
      (perTeam[b] - perTeam[a]) || ((lastWeek[b] || 0) - (lastWeek[a] || 0)))[0] || null;
    const form = statsFitForm(past);
    const avgOpp = past.length ? past.reduce((s, x) => s + x.oppPts, 0) / past.length : current;

    // Alle noch ausstehenden Begegnungen der Teams, in denen der Spieler eingesetzt wurde
    const fixtures = [];
    for (const [L, apps] of Object.entries(perTeam).filter(([L]) => L === stammTeam)) {
      const played = teamPlayed[L] || 0;
      if (!played) continue;
      const rate = 1; // Stammspieler bestreitet alle restlichen Spiele seines Stammteams
      const gpm = L === 'Damen' ? 3 : 4;
      if (!scheduleCache[L]) scheduleCache[L] = statsRemainingSchedule(L);
      for (const fx of scheduleCache[L]) fixtures.push({ ...fx, team: L, rate, gpm });
    }
    fixtures.sort((a, b) => a.week - b.week);

    let pts = current;
    let restGames = 0;
    const details = [];
    for (const fx of fixtures) {
      const cacheKey = `${fx.opp}|${fx.gpm}`;
      if (!oppCache[cacheKey]) oppCache[cacheKey] = statsExpectedOpponents(fx.opp, fx.gpm, null);
      let exp = oppCache[cacheKey];
      if (exp.estimated) exp = { estimated: true, opponents: [{ name: 'unbekannt', pts: avgOpp, q: fx.gpm }] };
      let delta = 0;
      let winsExp = 0;
      for (const o of exp.opponents) {
        const pWin = statsSigmoid((pts - o.pts + form) / STATS_LOGIT_SCALE);
        const r = calculateAfttMatchPoints(pts, o.pts, true);
        delta += o.q * (pWin * r.winPoints + (1 - pWin) * r.lossPoints);
        winsExp += o.q * pWin;
      }
      const weighted = Math.max(-pts, delta * fx.rate); // nie unter 0 Punkte
      pts += weighted;
      restGames += fx.gpm * fx.rate;
      const avgPts = exp.opponents.reduce((s, o) => s + o.pts * o.q, 0) / fx.gpm;
      details.push({
        week: fx.week, team: fx.team, opp: fx.opp, isHome: fx.isHome, rate: fx.rate,
        winsExp: winsExp, games: fx.gpm, delta: weighted, avgOppPts: avgPts, estimated: exp.estimated
      });
    }

    const N = k + Math.round(restGames);
    const formula = schaetzeSaisonEndePunkte(start, current, k, N, gamma);
    const model = Math.round(pts);

    out.push({
      name: p.name,
      ranking: (p.ranking || '').split('/')[0].trim(),
      teams: stammTeam ? [stammTeam] : [],
      otherTeams: Object.keys(perTeam).filter(t => t !== stammTeam),
      start, current, k,
      rest: restGames,
      formula,
      model,
      modelRank: statsRankFromPts(model),
      form,
      wins: past.filter(g => g.won).length,
      games: past.length,
      details
    });
  }
  return out;
}

// --------------------------------------------------------------------------
// Ansicht: Punkteprognose
// --------------------------------------------------------------------------
function statsSortHeader(label, col, sortState, extraClass = '', title = '') {
  const active = sortState.column === col;
  const icon = active ? (sortState.direction === 'asc' ? '▲' : '▼') : '⇅';
  return `<th class="sortable ${extraClass}" data-sort="${col}"${title ? ` title="${escapeHtml(title)}"` : ''}>${label} <span class="sort-icon">${icon}</span></th>`;
}

function statsSortRows(rows, sortState, getters) {
  const g = getters[sortState.column] || (r => r[sortState.column]);
  const dir = sortState.direction === 'asc' ? 1 : -1;
  return rows.slice().sort((a, b) => {
    const va = g(a), vb = g(b);
    if (typeof va === 'string' || typeof vb === 'string') return String(va).localeCompare(String(vb), 'de') * dir;
    return ((va ?? -Infinity) - (vb ?? -Infinity)) * dir;
  });
}

function renderPrognoseView() {
  const view = document.getElementById('statsView');
  if (!view) return;
  const rows = computePointForecasts(statsState.gamma);
  const getters = {
    lastName: r => splitDisplayName(r.name).last,
    firstName: r => splitDisplayName(r.name).first,
    rankingW: r => -(RANKING_WEIGHT[r.ranking] || 99),
    model: r => r.model,
    modelDelta: r => r.model - r.current,
    formula: r => r.formula,
    current: r => r.current,
    start: r => r.start,
    k: r => r.k,
    rest: r => r.rest,
    form: r => r.form
  };
  const sorted = statsSortRows(rows, statsState.prognoseSort, getters).filter(r => statsMatchesFilter(r.name));
  const s = statsState.prognoseSort;

  let body = '';
  sorted.forEach((r, i) => {
    const { first, last } = splitDisplayName(r.name);
    const key = normalizeTokensKey(r.name);
    const open = statsState.openDetails.has(key);
    const dModel = r.model - r.current;
    const dFormula = r.formula - r.current;
    const teamLabel = r.teams.length ? teamLettersLabel(r.teams.map(t => t === 'Damen' ? 'Astoria Damen' : `Astoria ${t}`).join(', ')) : '–';
    const rankChange = r.modelRank !== statsRankFromPts(r.current)
      ? `<span class="stats-rank-arrow">→</span><span class="ranking-badge ${statsRankClass(r.modelRank)}">${r.modelRank}</span>` : '';
    body += `
      <tr class="stats-row${open ? ' open' : ''}" data-key="${key}">
        <td class="col-sticky-rank">${i + 1}</td>
        <td class="col-sticky-firstname" title="${escapeHtml(toDisplayName(r.name))}"><strong>${escapeHtml(first)}</strong></td>
        <td class="col-lastname"><strong>${escapeHtml(last)}</strong> <span class="stats-expand">${open ? '▾' : '▸'}</span></td>
        <td><span class="ranking-badge ${statsRankClass(r.ranking)}">${escapeHtml(r.ranking || '–')}</span></td>
        <td><span class="team-pill-item">${teamLabel}</span></td>
        <td class="stats-num">${statsFmt(r.start)}</td>
        <td class="stats-num"><strong>${statsFmt(r.current)}</strong></td>
        <td class="stats-num">${r.k}</td>
        <td class="stats-num">${statsFmt(r.rest)}</td>
        <td class="stats-num">${statsFmt(r.formula)} <span class="stats-delta ${dFormula >= 0 ? 'pos' : 'neg'}">${statsSigned(dFormula)}</span></td>
        <td class="stats-num stats-main"><span class="pts-total-pill">${statsFmt(r.model)}</span> <span class="stats-delta ${dModel >= 0 ? 'pos' : 'neg'}">${statsSigned(dModel)}</span></td>
        <td class="stats-num"><span class="ranking-badge ${statsRankClass(statsRankFromPts(r.current))}">${statsRankFromPts(r.current)}</span>${rankChange}</td>
      </tr>`;
    if (open) body += `<tr class="stats-detail-row"><td colspan="12">${renderPrognoseDetail(r)}</td></tr>`;
  });
  if (!body) body = `<tr><td colspan="12" class="stats-empty">Keine Spieler gefunden</td></tr>`;

  view.innerHTML = `
    <div class="ranking-card">
      <div class="ranking-card-header">
        <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
          <h4 class="ranking-card-title">Punkteprognose Saisonende</h4>
          <span class="ranking-count-badge">${sorted.length} Spieler</span>
        </div>
        <label class="stats-gamma" title="Dämpfung für die Formel: 1 = bisheriger Trend läuft unverändert weiter, 0,5 = nur halb so stark">
          γ Dämpfung
          <input type="number" id="statsGammaInput" min="0" max="1.5" step="0.05" value="${statsState.gamma}">
        </label>
      </div>
      <div class="stats-legend-note">
        <div><strong>Formel:</strong> bisheriger Punkteschnitt pro Spiel × Restspiele × γ</div>
        <div><strong>Prognose:</strong> bisherige Ergebnisse + Stärke der kommenden Gegner</div>
      </div>
      <div class="table-container">
        <table class="interclub-table ranking-table stats-table" id="statsPrognoseTable">
          <thead>
            <tr>
              <th class="col-sticky-rank">#</th>
              ${statsSortHeader('Vorname', 'firstName', s, 'col-sticky-firstname')}
              ${statsSortHeader('Nachname', 'lastName', s, 'col-lastname')}
              ${statsSortHeader('Klass.', 'rankingW', s)}
              <th title="Mannschaft mit den meisten Einsätzen. Die Prognose rechnet nur mit deren restlichen Spielen.">Stammteam</th>
              ${statsSortHeader('Start', 'start', s, '', 'Punkte zu Saisonbeginn')}
              ${statsSortHeader('Aktuell', 'current', s, '', 'Aktuelle Punkte')}
              ${statsSortHeader('Spiele', 'k', s, '', 'Bereits gespielte Einzel (k)')}
              ${statsSortHeader('Rest', 'rest', s, '', 'Noch zu spielende Einzel im Stammteam laut Spielplan')}
              ${statsSortHeader('Formel', 'formula', s, '', 'Deine Formel: Trend pro Spiel × Restspiele × γ')}
              ${statsSortHeader('Prognose', 'model', s, '', 'Mit Gegnerstärke der Restspiele')}
              ${statsSortHeader('Klass. jetzt → Ende', 'modelDelta', s)}
            </tr>
          </thead>
          <tbody>${body}</tbody>
        </table>
      </div>
      ${renderPrognoseExplanation()}
    </div>`;

  view.querySelectorAll('#statsPrognoseTable th.sortable').forEach(th => {
    th.addEventListener('click', () => {
      const col = th.dataset.sort;
      if (s.column === col) s.direction = s.direction === 'asc' ? 'desc' : 'asc';
      else { s.column = col; s.direction = ['firstName', 'lastName'].includes(col) ? 'asc' : 'desc'; }
      renderPrognoseView();
    });
  });
  view.querySelectorAll('#statsPrognoseTable tr.stats-row').forEach(tr => {
    tr.addEventListener('click', () => {
      const key = tr.dataset.key;
      if (statsState.openDetails.has(key)) statsState.openDetails.delete(key);
      else statsState.openDetails.add(key);
      renderPrognoseView();
    });
  });
  const gInput = document.getElementById('statsGammaInput');
  if (gInput) {
    gInput.addEventListener('change', () => {
      const g = parseFloat(String(gInput.value).replace(',', '.'));
      if (isNaN(g) || g < 0 || g > 2) return;
      statsState.gamma = g;
      try { localStorage.setItem('astoria_stats_gamma', String(g)); } catch (e) {}
      renderPrognoseView();
    });
  }
}

function renderPrognoseDetail(r) {
  const formTxt = Math.abs(r.form) < 5
    ? 'spielt bisher genau so stark, wie die Punkte erwarten lassen'
    : (r.form > 0
      ? `spielt bisher etwa <strong>${statsFmt(r.form)} Punkte stärker</strong>, als die eigenen Punkte erwarten lassen`
      : `spielt bisher etwa <strong>${statsFmt(-r.form)} Punkte schwächer</strong>, als die eigenen Punkte erwarten lassen`);
  let rows = '';
  for (const d of r.details) {
    const rateTxt = d.rate >= 0.995 ? '' : ` <span class="stats-muted">(Einsatz ${Math.round(d.rate * 100)}%)</span>`;
    rows += `
      <tr>
        <td>${d.week}</td>
        <td>${escapeHtml(d.opp)} <span class="stats-muted">${d.isHome ? 'H' : 'A'}</span>${rateTxt}</td>
        <td class="stats-num">${statsFmt(d.avgOppPts)}${d.estimated ? '*' : ''}</td>
        <td class="stats-num">${statsFmt(d.winsExp, 1)} / ${d.games}</td>
        <td class="stats-num"><span class="stats-delta ${d.delta >= 0 ? 'pos' : 'neg'}">${statsSigned(d.delta, 1)}</span></td>
      </tr>`;
  }
  const table = r.details.length
    ? `<table class="stats-detail-table">
        <thead><tr><th>Tag</th><th>Gegner</th><th>Ø Pkt</th><th title="Erwartete Siege an diesem Spieltag">Siege</th><th title="Erwartete Punkte an diesem Spieltag">Punkte</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      ${r.details.some(d => d.estimated) ? '<div class="stats-muted">* Gegnerkader noch unbekannt: Durchschnitt der bisherigen Gegner angenommen.</div>' : ''}`
    : '<div class="stats-muted">Keine weiteren Einsätze erwartet.</div>';
  return `
    <div class="stats-detail">
      <div>Bilanz bisher: <strong>${r.wins}/${r.games}</strong> Einzel gewonnen · ${formTxt}.</div>
      ${r.teams.length ? `<div>Prognose nur mit den Restspielen des Stammteams <strong>${r.teams[0] === 'Damen' ? 'Damen' : 'Astoria ' + r.teams[0]}</strong>${r.otherTeams.length ? ` (Einsätze in ${r.otherTeams.map(t => t === 'Damen' ? 'Damen' : t).join(', ')} werden nicht hochgerechnet)` : ''}.</div>` : ''}
      ${table}
    </div>`;
}

function renderPrognoseExplanation() {
  return `
    <details class="stats-explain">
      <summary>Wie wird gerechnet?</summary>
      <p><strong>Formel</strong> (deine Formel): P<sub>Ende</sub> = P<sub>akt</sub> + (N − k) · (P<sub>akt</sub> − P<sub>Start</sub>) / k · γ.
      k sind die bisher gespielten Einzel, N − k die voraussichtlich noch kommenden Einzel. γ ist oben einstellbar (Standard 0,65).</p>
      <p><strong>Prognose</strong> (mit Gegnerstärke): Für jedes noch ausstehende Spiel des Stammteams werden die voraussichtlichen
      Gegner aus deren Kader genommen, gewichtet danach, wie oft sie bisher eingesetzt wurden. Für jeden Gegner wird eine Siegchance aus dem
      Punkteabstand berechnet und mit der persönlichen Form aus den bisherigen Einzeln dieser Saison korrigiert. Daraus und aus der AFTT-Punktetabelle
      (Sieg/Niederlage, erwartet/unerwartet) ergeben sich die erwarteten Punkte. Die Punkte werden Spiel für Spiel fortgeschrieben, so dass
      ein Sieg bei steigenden Punkten weniger bringt und eine Niederlage mehr kostet.</p>
      <p><strong>Rest</strong>: nur Spiele des Stammteams (Mannschaft mit den meisten Einsätzen) bis Saisonende × 4 Einzel (Damen 3). Aushilfen in anderen Mannschaften und Turniere werden nicht hochgerechnet.</p>
    </details>`;
}

// --------------------------------------------------------------------------
// Ansicht: Teams (Siegquoten je Mannschaft)
// --------------------------------------------------------------------------
function statsParseSets(details, isHome) {
  const out = [];
  for (const part of String(details || '').split('/')) {
    const m = part.match(/(\d+)\s*-\s*(\d+)/);
    if (!m) continue;
    const h = parseInt(m[1], 10), a = parseInt(m[2], 10);
    out.push(isHome ? [h, a] : [a, h]);
  }
  return out;
}

function statsGameRows(r) {
  const out = [];
  const astSide = r.isHome ? 'home' : 'away';
  for (const g of r.games || []) {
    const astName = r.isHome ? g.homePlayer : g.awayPlayer;
    const oppName = r.isHome ? g.awayPlayer : g.homePlayer;
    if (!statsIsRealPlayer(astName) || !statsIsRealPlayer(oppName)) continue;
    const hs = parseInt(g.homeSets, 10) || 0;
    const as = parseInt(g.awaySets, 10) || 0;
    if (hs + as === 0) continue;
    const sets = statsParseSets(g.setDetails, r.isHome);
    out.push({
      name: astName,
      oppName,
      ownRank: (r.isHome ? g.homeRanking : g.awayRanking) || '',
      oppRank: (r.isHome ? g.awayRanking : g.homeRanking) || '',
      won: g.winner === astSide,
      setsWon: r.isHome ? hs : as,
      setsLost: r.isHome ? as : hs,
      fifth: hs + as === 5,
      sets,
      balls: sets.reduce((t, x) => t + x[0] + x[1], 0),
      isHome: !!r.isHome,
      week: r.week || 0,
      gameNum: g.gameNum || 0,
      team: r.teamLetter,
      opponent: r.opponent,
      matchId: r.matchId
    });
  }
  return out;
}

// Alle Einzel aller Spielberichte, chronologisch
function statsAllGames() {
  const all = [];
  for (const r of statsReportsList()) all.push(...statsGameRows(r));
  all.sort((a, b) => (a.week - b.week) || String(a.matchId).localeCompare(String(b.matchId)) || (a.gameNum - b.gameNum));
  return all;
}

function statsPill(v) {
  if (v === null || v === undefined || isNaN(v)) return '–';
  const p = Math.round(v * 100);
  const cls = p >= 60 ? 'win-rate-high' : (p < 40 ? 'win-rate-low' : 'win-rate-mid');
  return `<span class="win-rate-pill ${cls}">${p}%</span>`;
}

function statsRecord(w, l) {
  return (w + l) > 0 ? `${w}:${l}` : '–';
}

function renderTeamStatsView() {
  const view = document.getElementById('statsView');
  if (!view) return;
  const reports = statsReportsList();
  const teams = {};
  for (const L of ALL_TEAM_LETTERS) {
    teams[L] = { L, w: 0, d: 0, l: 0, homeW: 0, homeN: 0, awayW: 0, awayN: 0, gW: 0, gL: 0, sW: 0, sL: 0, fW: 0, fL: 0, cW: 0, cD: 0, cL: 0, reports: [] };
  }
  for (const r of reports) {
    const t = teams[r.teamLetter];
    if (!t) continue;
    t.reports.push(r);
    if (r.astoriaWon) t.w++; else if (r.isDraw) t.d++; else t.l++;
    const sm = String(r.score || '').match(/(\d+)\s*-\s*(\d+)/);
    if (sm && Math.abs(+sm[1] - +sm[2]) <= 2) { if (r.astoriaWon) t.cW++; else if (r.isDraw) t.cD++; else t.cL++; }
    if (r.isHome) { t.homeN++; if (r.astoriaWon) t.homeW++; } else { t.awayN++; if (r.astoriaWon) t.awayW++; }
    for (const g of statsGameRows(r)) {
      if (g.won) t.gW++; else t.gL++;
      t.sW += g.setsWon; t.sL += g.setsLost;
      if (g.fifth) { if (g.won) t.fW++; else t.fL++; }
    }
  }
  const pct = (a, b) => (a + b) > 0 ? Math.round(a / (a + b) * 100) : null;
  const pill = v => {
    if (v === null) return '–';
    const cls = v >= 60 ? 'win-rate-high' : (v < 40 ? 'win-rate-low' : 'win-rate-mid');
    return `<span class="win-rate-pill ${cls}">${v}%</span>`;
  };
  let body = '';
  for (const t of Object.values(teams)) {
    const n = t.w + t.d + t.l;
    if (!n) continue;
    const standing = appState.teamsData?.find(x => x.letter === t.L)?.astoriaStanding;
    const open = statsState.openTeams.has(t.L);
    body += `
      <tr class="stats-row${open ? ' open' : ''}" data-team="${t.L}">
        <td><strong>${t.L === 'Damen' ? 'Damen' : 'Astoria ' + t.L}</strong> <span class="stats-expand">${open ? '▾' : '▸'}</span>${standing ? ` <span class="stats-muted">#${escapeHtml(String(standing.rank))}</span>` : ''}</td>
        <td class="stats-num">${n}</td>
        <td class="stats-num">${t.w}–${t.d}–${t.l}</td>
        <td class="stats-num">${pill(pct(t.w + t.d / 2, t.l + t.d / 2))}</td>
        <td class="stats-num">${t.gW}:${t.gL} ${pill(pct(t.gW, t.gL))}</td>
        <td class="stats-num">${t.sW}:${t.sL} ${pill(pct(t.sW, t.sL))}</td>
        <td class="stats-num">${t.fW}:${t.fL} ${pill(pct(t.fW, t.fL))}</td>
        <td class="stats-num">${t.cW}–${t.cD}–${t.cL}</td>
        <td class="stats-num">${t.homeW}/${t.homeN} · ${t.awayW}/${t.awayN}</td>
      </tr>`;
    if (open) body += `<tr class="stats-detail-row"><td colspan="9">${renderTeamDetail(t.L, t.reports)}</td></tr>`;
  }
  if (!body) body = '<tr><td colspan="9" class="stats-empty">Noch keine Spielberichte geladen</td></tr>';
  view.innerHTML = `
    <div class="ranking-card">
      <div class="ranking-card-header">
        <h4 class="ranking-card-title">Siegquoten je Mannschaft</h4>
      </div>
      <div class="table-container">
        <table class="interclub-table stats-table stats-team-table" id="statsTeamTable">
          <thead>
            <tr>
              <th>Mannschaft</th><th>Spiele</th><th title="Siege–Unentschieden–Niederlagen">S–U–N</th><th>Begegnungen</th>
              <th>Einzel</th><th>Sätze</th><th>5. Satz</th><th title="Knappe Begegnungen (höchstens 2 Einzel Unterschied, z.B. 9:7, 8:8, 7:9): Siege–Unentschieden–Niederlagen">Knapp S–U–N</th><th title="Siege Heim / Auswärts">Siege Heim · Ausw.</th>
            </tr>
          </thead>
          <tbody>${body}</tbody>
        </table>
      </div>
      <div class="stats-muted stats-foot">Grundlage: alle ausgewerteten Spielberichte. Unentschieden zählen bei der Begegnungsquote halb. Mannschaft antippen zeigt Einsätze, stärkste Aufstellungen und Bilanz nach Position.</div>
    </div>
    ${renderOpponentClubsCard(reports)}`;
  view.querySelectorAll('#statsTeamTable tr.stats-row').forEach(tr => tr.addEventListener('click', () => {
    const L = tr.dataset.team;
    if (statsState.openTeams.has(L)) statsState.openTeams.delete(L); else statsState.openTeams.add(L);
    renderTeamStatsView();
  }));
}

// --------------------------------------------------------------------------
// Gemeinsam: Stammteam je Spieler (Mannschaft mit den meisten Einsätzen)
// --------------------------------------------------------------------------
function statsStammTeams() {
  const { players } = statsAppearances();
  const out = {};
  for (const [key, e] of Object.entries(players)) {
    const lw = e.lastWeek || {};
    const best = Object.keys(e.perTeam).sort((a, b) => (e.perTeam[b] - e.perTeam[a]) || ((lw[b] || 0) - (lw[a] || 0)))[0];
    if (best) out[key] = best;
  }
  return out;
}

function statsTeamLabel(L) {
  return L === 'Damen' ? 'Damen' : `Astoria ${L}`;
}

function statsBindSort(tableId, sortState, rerender) {
  document.querySelectorAll(`#${tableId} th.sortable`).forEach(th => {
    th.addEventListener('click', () => {
      const col = th.dataset.sort;
      if (sortState.column === col) sortState.direction = sortState.direction === 'asc' ? 'desc' : 'asc';
      else { sortState.column = col; sortState.direction = ['firstName', 'lastName'].includes(col) ? 'asc' : 'desc'; }
      rerender();
    });
  });
}

// --------------------------------------------------------------------------
// Ansicht: Spieler-Bilanzen
// --------------------------------------------------------------------------
function computePlayerStats() {
  const map = {};
  const stamm = statsStammTeams();
  for (const g of statsAllGames()) {
    const key = normalizeTokensKey(g.name);
    const e = map[key] = map[key] || {
      name: g.name, key, list: [],
      games: 0, wins: 0, strW: 0, strL: 0, eqW: 0, eqL: 0, weakW: 0, weakL: 0,
      homeW: 0, homeL: 0, awayW: 0, awayL: 0, fW: 0, fL: 0, otW: 0, otL: 0,
      turned: 0, blown: 0, w30: 0, l03: 0
    };
    e.list.push(g);
    e.games++;
    if (g.won) e.wins++;
    const ow = RANKING_WEIGHT[String(g.ownRank).split('/')[0].trim().toUpperCase()] || 18;
    const vw = RANKING_WEIGHT[String(g.oppRank).split('/')[0].trim().toUpperCase()] || 18;
    if (vw < ow) { if (g.won) e.strW++; else e.strL++; }
    else if (vw > ow) { if (g.won) e.weakW++; else e.weakL++; }
    else { if (g.won) e.eqW++; else e.eqL++; }
    if (g.isHome) { if (g.won) e.homeW++; else e.homeL++; } else { if (g.won) e.awayW++; else e.awayL++; }
    if (g.fifth) { if (g.won) e.fW++; else e.fL++; }
    for (const [a, b] of g.sets) {
      if (Math.min(a, b) >= 10) { if (a > b) e.otW++; else e.otL++; }
    }
    if (g.sets.length >= 3) {
      const s1 = g.sets[0], s2 = g.sets[1];
      if (s1[0] < s1[1] && s2[0] < s2[1] && g.won) e.turned++;
      if (s1[0] > s1[1] && s2[0] > s2[1] && !g.won) e.blown++;
    }
    if (g.won && g.setsLost === 0) e.w30++;
    if (!g.won && g.setsWon === 0) e.l03++;
  }
  return Object.values(map).map(e => {
    // Serien
    let best = 0, cur = 0, curType = null, run = 0;
    for (const g of e.list) {
      if (g.won) { run = curType === 'W' ? run + 1 : 1; curType = 'W'; best = Math.max(best, run); }
      else { run = curType === 'L' ? run + 1 : 1; curType = 'L'; }
    }
    cur = curType ? (curType === 'W' ? run : -run) : 0;
    // Form: letzte 3 Begegnungen des Spielers
    const ids = [...new Set(e.list.map(g => g.matchId))].slice(-3);
    const last = e.list.filter(g => ids.includes(g.matchId));
    const lastPct = last.length ? last.filter(g => g.won).length / last.length : null;
    const pct = e.games ? e.wins / e.games : 0;
    return {
      ...e,
      team: stamm[e.key] || '',
      pct,
      lastW: last.filter(g => g.won).length, lastN: last.length, lastPct,
      formDiff: lastPct === null ? 0 : lastPct - pct,
      bestStreak: best, curStreak: cur
    };
  });
}

function renderPlayerStatsView() {
  const view = document.getElementById('statsView');
  if (!view) return;
  const rows = computePlayerStats();
  const s = statsState.playerSort;
  const q = (w, l) => (w + l) > 0 ? w / (w + l) : -1;
  const getters = {
    firstName: r => splitDisplayName(r.name).first,
    lastName: r => splitDisplayName(r.name).last,
    team: r => ALL_TEAM_LETTERS.indexOf(r.team),
    form: r => r.formDiff,
    str: r => q(r.strW, r.strL), eq: r => q(r.eqW, r.eqL), weak: r => q(r.weakW, r.weakL),
    home: r => q(r.homeW, r.homeL), away: r => q(r.awayW, r.awayL),
    fifth: r => q(r.fW, r.fL), ot: r => q(r.otW, r.otL)
  };
  const sorted = statsSortRows(rows, s, getters).filter(r => statsMatchesFilter(r.name));
  const cell = (w, l) => (w + l) > 0
    ? `<span class="stats-rec">${w}:${l}</span> ${statsPill(w / (w + l))}` : '<span class="stats-muted">–</span>';
  let body = '';
  sorted.forEach((r, i) => {
    const { first, last } = splitDisplayName(r.name);
    const arrow = r.lastN === 0 ? '' : (r.formDiff >= 0.1 ? '<span class="stats-up">▲</span>' : (r.formDiff <= -0.1 ? '<span class="stats-down">▼</span>' : '<span class="stats-muted">►</span>'));
    const streak = r.curStreak > 0 ? `<span class="stats-delta pos">${r.curStreak} S</span>` : (r.curStreak < 0 ? `<span class="stats-delta neg">${-r.curStreak} N</span>` : '–');
    body += `
      <tr>
        <td class="col-sticky-rank">${i + 1}</td>
        <td class="col-sticky-firstname" title="${escapeHtml(toDisplayName(r.name))}"><strong>${escapeHtml(first)}</strong></td>
        <td class="col-lastname"><strong>${escapeHtml(last)}</strong></td>
        <td>${r.team ? `<span class="team-pill-item">${r.team}</span>` : '–'}</td>
        <td class="stats-num"><strong>${r.wins}/${r.games}</strong> ${statsPill(r.pct)}</td>
        <td class="stats-num">${arrow} ${r.lastN ? `${r.lastW}/${r.lastN}` : '–'}</td>
        <td class="stats-num">${cell(r.strW, r.strL)}</td>
        <td class="stats-num">${cell(r.eqW, r.eqL)}</td>
        <td class="stats-num">${cell(r.weakW, r.weakL)}</td>
        <td class="stats-num">${cell(r.homeW, r.homeL)}</td>
        <td class="stats-num">${cell(r.awayW, r.awayL)}</td>
        <td class="stats-num">${cell(r.fW, r.fL)}</td>
        <td class="stats-num">${cell(r.otW, r.otL)}</td>
        <td class="stats-num">${r.turned}</td>
        <td class="stats-num">${r.blown}</td>
        <td class="stats-num">${streak}</td>
        <td class="stats-num">${r.bestStreak}</td>
        <td class="stats-num">${r.w30}</td>
        <td class="stats-num">${r.l03}</td>
      </tr>`;
  });
  if (!body) body = '<tr><td colspan="19" class="stats-empty">Keine Spieler gefunden</td></tr>';
  view.innerHTML = `
    <div class="ranking-card">
      <div class="ranking-card-header">
        <div style="display:flex; align-items:center; gap:10px;">
          <h4 class="ranking-card-title">Spieler-Bilanzen</h4>
          <span class="ranking-count-badge">${sorted.length} Spieler</span>
        </div>
        <span class="matrix-scroll-hint">👉 Horizontal wischen</span>
      </div>
      <div class="table-container">
        <table class="interclub-table ranking-table stats-table" id="statsPlayerTable">
          <thead>
            <tr>
              <th class="col-sticky-rank">#</th>
              ${statsSortHeader('Vorname', 'firstName', s, 'col-sticky-firstname')}
              ${statsSortHeader('Nachname', 'lastName', s, 'col-lastname')}
              ${statsSortHeader('Team', 'team', s, '', 'Stammteam')}
              ${statsSortHeader('Einzel', 'games', s)}
              ${statsSortHeader('Form', 'form', s, '', 'Siege in den letzten 3 Begegnungen; Pfeil: besser oder schlechter als der Saisonschnitt')}
              ${statsSortHeader('vs. stärker', 'str', s, '', 'Gegen besser klassierte Gegner')}
              ${statsSortHeader('vs. gleich', 'eq', s, '', 'Gegen gleich klassierte Gegner')}
              ${statsSortHeader('vs. schwächer', 'weak', s, '', 'Gegen schlechter klassierte Gegner')}
              ${statsSortHeader('Heim', 'home', s)}
              ${statsSortHeader('Auswärts', 'away', s)}
              ${statsSortHeader('5. Satz', 'fifth', s, '', 'Spiele, die im 5. Satz entschieden wurden')}
              ${statsSortHeader('Verlängerung', 'ot', s, '', 'Sätze, die in die Verlängerung gingen (ab 10:10)')}
              ${statsSortHeader('0:2 gedreht', 'turned', s, '', 'Nach 0:2 in Sätzen noch gewonnen')}
              ${statsSortHeader('2:0 verspielt', 'blown', s, '', 'Nach 2:0 in Sätzen noch verloren')}
              ${statsSortHeader('Serie', 'curStreak', s, '', 'Aktuelle Serie: Siege (S) oder Niederlagen (N) in Folge')}
              ${statsSortHeader('Beste Serie', 'bestStreak', s, '', 'Längste Siegesserie der Saison')}
              ${statsSortHeader('3:0', 'w30', s, '', 'Siege ohne Satzverlust')}
              ${statsSortHeader('0:3', 'l03', s, '', 'Niederlagen ohne Satzgewinn')}
            </tr>
          </thead>
          <tbody>${body}</tbody>
        </table>
      </div>
      <div class="stats-muted stats-foot">Grundlage: alle ausgewerteten Spielberichte (nur Einzel). Stärker/schwächer nach der Klassierung im Spielbericht.</div>
    </div>`;
  statsBindSort('statsPlayerTable', s, renderPlayerStatsView);
}

// --------------------------------------------------------------------------
// Teams: Detailbereich (Einsätze, stärkste Aufstellung, Positionen) und Gegnervereine
// --------------------------------------------------------------------------
function renderTeamDetail(L, reports) {
  const apps = {};
  const lineups = {};
  const pos = {};
  for (const r of reports) {
    const side = (r.isHome ? r.homePlayers : r.awayPlayers) || [];
    const names = side.filter(p => statsIsRealPlayer(p.name)).map(p => p.name);
    const sm = String(r.score || '').match(/(\d+)\s*-\s*(\d+)/);
    const astScore = sm ? (r.isHome ? +sm[1] : +sm[2]) : null;
    for (const p of side) {
      if (!statsIsRealPlayer(p.name)) continue;
      const k = normalizeTokensKey(p.name);
      const a = apps[k] = apps[k] || { name: p.name, n: 0, w: 0, g: 0 };
      a.n++;
    }
    for (const g of statsGameRows(r)) {
      const k = normalizeTokensKey(g.name);
      if (apps[k]) { apps[k].g++; if (g.won) apps[k].w++; }
      const sp = side.find(p => normalizeTokensKey(p.name) === k);
      const pn = sp ? parseInt(sp.pos, 10) : 0;
      if (pn) { const e = pos[pn] = pos[pn] || { w: 0, g: 0 }; e.g++; if (g.won) e.w++; }
    }
    if (names.length >= 3) {
      const key = names.map(n => toDisplayName(n)).sort().join(' · ');
      const lu = lineups[key] = lineups[key] || { key, n: 0, pts: 0, w: 0, d: 0, l: 0 };
      lu.n++;
      if (astScore !== null) lu.pts += astScore;
      if (r.astoriaWon) lu.w++; else if (r.isDraw) lu.d++; else lu.l++;
    }
  }
  const appRows = Object.values(apps).sort((a, b) => b.n - a.n || b.w - a.w)
    .map(a => `<tr><td>${escapeHtml(toDisplayName(a.name))}</td><td class="stats-num">${a.n}</td><td class="stats-num">${a.w}/${a.g}</td><td class="stats-num">${statsPill(a.g ? a.w / a.g : null)}</td></tr>`).join('');
  const luRows = Object.values(lineups).sort((a, b) => (b.pts / b.n) - (a.pts / a.n) || b.n - a.n).slice(0, 5)
    .map(lu => `<tr><td>${escapeHtml(lu.key)}</td><td class="stats-num">${lu.n}</td><td class="stats-num">${statsFmt(lu.pts / lu.n, 1)}</td><td class="stats-num">${lu.w}–${lu.d}–${lu.l}</td></tr>`).join('');
  const posRows = Object.keys(pos).map(Number).sort((a, b) => a - b)
    .map(p => `<tr><td>Position ${p}</td><td class="stats-num">${pos[p].w}/${pos[p].g}</td><td class="stats-num">${statsPill(pos[p].g ? pos[p].w / pos[p].g : null)}</td></tr>`).join('');
  return `
    <div class="stats-detail stats-team-detail">
      <div class="stats-detail-block">
        <h5>Einsätze</h5>
        <table class="stats-detail-table"><thead><tr><th>Spieler</th><th>Spiele</th><th>Einzel</th><th>Quote</th></tr></thead><tbody>${appRows}</tbody></table>
      </div>
      <div class="stats-detail-block">
        <h5>Stärkste Aufstellungen</h5>
        <table class="stats-detail-table"><thead><tr><th>Aufstellung</th><th>Spiele</th><th title="Durchschnittlich gewonnene Einzel pro Begegnung">Ø Einzel</th><th>S–U–N</th></tr></thead><tbody>${luRows || '<tr><td colspan="4">–</td></tr>'}</tbody></table>
      </div>
      <div class="stats-detail-block">
        <h5>Bilanz nach Position im Spielbericht</h5>
        <table class="stats-detail-table"><thead><tr><th>Position</th><th>Einzel</th><th>Quote</th></tr></thead><tbody>${posRows || '<tr><td colspan="3">–</td></tr>'}</tbody></table>
      </div>
    </div>`;
}

function renderOpponentClubsCard(reports) {
  const clubs = {};
  for (const r of reports) {
    const club = String(r.opponent || '').replace(/\s+[A-Z]$/i, '').trim();
    if (!club) continue;
    const c = clubs[club] = clubs[club] || { club, n: 0, w: 0, d: 0, l: 0, gW: 0, gL: 0 };
    c.n++;
    if (r.astoriaWon) c.w++; else if (r.isDraw) c.d++; else c.l++;
    for (const g of statsGameRows(r)) { if (g.won) c.gW++; else c.gL++; }
  }
  const rows = Object.values(clubs).sort((a, b) => b.n - a.n || (b.gW / Math.max(1, b.gW + b.gL)) - (a.gW / Math.max(1, a.gW + a.gL)))
    .map(c => `<tr><td><strong>${escapeHtml(c.club)}</strong></td><td class="stats-num">${c.n}</td><td class="stats-num">${c.w}–${c.d}–${c.l}</td><td class="stats-num">${c.gW}:${c.gL} ${statsPill(c.gW + c.gL ? c.gW / (c.gW + c.gL) : null)}</td></tr>`).join('');
  return `
    <div class="ranking-card">
      <div class="ranking-card-header"><h4 class="ranking-card-title">Bilanz gegen Gegnervereine</h4></div>
      <div class="table-container">
        <table class="interclub-table stats-table stats-team-table">
          <thead><tr><th>Verein</th><th>Begegnungen</th><th>S–U–N</th><th>Einzel</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="4" class="stats-empty">Noch keine Spielberichte</td></tr>'}</tbody>
        </table>
      </div>
      <div class="stats-muted stats-foot">Alle Mannschaften zusammen, gegen alle Teams eines Vereins.</div>
    </div>`;
}

// --------------------------------------------------------------------------
// Ansicht: Tabellenprognose (Monte-Carlo-Simulation der restlichen Begegnungen)
// --------------------------------------------------------------------------
function statsBinom(n, p) {
  const out = new Array(n + 1).fill(0);
  let c = 1;
  for (let k = 0; k <= n; k++) {
    out[k] = c * Math.pow(p, k) * Math.pow(1 - p, n - k);
    c = c * (n - k) / (k + 1);
  }
  return out;
}

function computeTablePrognosis(L) {
  const team = (appState.teamsData || []).find(t => t.letter === L);
  const standings = team?.standings || [];
  if (!standings.length) return null;
  const games = computeDivisionGameStats(L, 99, standings);
  const n = L === 'Damen' ? 10 : 16;
  const winAt = Math.floor(n / 2) + 1;
  const rows = standings.map(row => {
    const gs = games.get(row) || { won: 0, lost: 0 };
    return { row, name: row.team, isAstoria: !!row.isAstoria, pts: parseInt(row.points, 10) || 0, gW: gs.won, gL: gs.lost, strength: (gs.won + n / 2) / (gs.lost + n / 2) };
  });
  // Offene Begegnungen der Division
  const seen = new Set();
  const fixtures = [];
  for (let w = 1; w <= 22; w++) {
    const t = getWeekTeamsList(w).find(x => x.letter === L);
    for (const m of t?.matches || []) {
      if (!m.home || !m.away || isScoredResult(m.score)) continue;
      if (/bye/i.test(m.home) || /bye/i.test(m.away)) continue;
      const key = `${m.home}|${m.away}`;
      if (seen.has(key)) continue;
      const h = findOpponentStanding(m.home, standings);
      const a = findOpponentStanding(m.away, standings);
      if (!h || !a || h === a) continue;
      seen.add(key);
      const hi = rows.findIndex(r => r.row === h), ai = rows.findIndex(r => r.row === a);
      const p = rows[hi].strength / (rows[hi].strength + rows[ai].strength);
      const dist = statsBinom(n, p);
      const pW = dist.slice(winAt).reduce((x, y) => x + y, 0);
      const pD = n % 2 === 0 ? dist[n / 2] : 0;
      fixtures.push({ hi, ai, pW, pD, expH: p * n });
    }
  }
  const SIMS = 2000;
  const rankCount = rows.map(() => new Array(rows.length).fill(0));
  const ptsSum = rows.map(() => 0);
  for (let s = 0; s < SIMS; s++) {
    const pts = rows.map(r => r.pts);
    const gd = rows.map(r => r.gW - r.gL);
    for (const f of fixtures) {
      const x = Math.random();
      if (x < f.pW) { pts[f.hi] += 3; pts[f.ai] += 1; }
      else if (x < f.pW + f.pD) { pts[f.hi] += 2; pts[f.ai] += 2; }
      else { pts[f.hi] += 1; pts[f.ai] += 3; }
      gd[f.hi] += 2 * f.expH - n; gd[f.ai] -= 2 * f.expH - n;
    }
    const order = rows.map((_, i) => i).sort((a, b) => (pts[b] - pts[a]) || (gd[b] - gd[a]) || (Math.random() - 0.5));
    order.forEach((idx, rank) => { rankCount[idx][rank]++; });
    pts.forEach((v, i) => { ptsSum[i] += v; });
  }
  const res = rows.map((r, i) => {
    const expPts = ptsSum[i] / SIMS;
    const avgRank = rankCount[i].reduce((t, c, k) => t + c * (k + 1), 0) / SIMS;
    return { ...r, expPts, avgRank, p1: rankCount[i][0] / SIMS, pLast: rankCount[i][rows.length - 1] / SIMS, curRank: parseInt(r.row.rank, 10) || i + 1 };
  });
  res.sort((a, b) => b.expPts - a.expPts || a.avgRank - b.avgRank);
  return { rows: res, open: fixtures.length };
}

function renderTablePrognosisView() {
  const view = document.getElementById('statsView');
  if (!view) return;
  const cards = [];
  for (const L of ALL_TEAM_LETTERS) {
    const team = (appState.teamsData || []).find(t => t.letter === L);
    const prog = computeTablePrognosis(L);
    if (!prog) continue;
    const body = prog.rows.map((r, i) => {
      const move = r.curRank - (i + 1);
      const mv = move > 0 ? `<span class="stats-up">▲${move}</span>` : (move < 0 ? `<span class="stats-down">▼${-move}</span>` : '');
      return `
        <tr class="${r.isAstoria ? 'row-astoria' : ''}">
          <td class="stats-num"><strong>${i + 1}</strong> ${mv}</td>
          <td class="stats-team-name">${escapeHtml(r.name)}</td>
          <td class="stats-num">${r.curRank}.</td>
          <td class="stats-num">${r.pts}</td>
          <td class="stats-num"><strong>${statsFmt(r.expPts)}</strong></td>
          <td class="stats-num">${r.p1 >= 0.005 ? Math.round(r.p1 * 100) + '%' : '–'}</td>
          <td class="stats-num">${r.pLast >= 0.005 ? Math.round(r.pLast * 100) + '%' : '–'}</td>
        </tr>`;
    }).join('');
    cards.push(`
      <div class="ranking-card">
        <div class="ranking-card-header">
          <div><h4 class="ranking-card-title">${statsTeamLabel(L)}</h4><div class="stats-muted">${escapeHtml(team?.division || '')} · ${prog.open} Begegnungen offen</div></div>
        </div>
        <div class="table-container">
          <table class="interclub-table stats-table stats-prog-table">
            <thead><tr><th>Platz Ende</th><th>Mannschaft</th><th>Jetzt</th><th>Pkt jetzt</th><th>Pkt Ende</th><th title="Wahrscheinlichkeit für Platz 1">Platz 1</th><th title="Wahrscheinlichkeit für den letzten Platz">Letzter</th></tr></thead>
            <tbody>${body}</tbody>
          </table>
        </div>
      </div>`);
  }
  view.innerHTML = (cards.join('') || '<div class="ranking-card"><div class="stats-empty">Noch keine Tabellen geladen</div></div>') + `
    <div class="ranking-card">
      <details class="stats-explain">
        <summary>Wie wird gerechnet?</summary>
        <p>Die Stärke jeder Mannschaft ergibt sich aus ihrem Spielverhältnis (gewonnene zu verlorenen Einzeln) in dieser Saison.
        Für jede noch offene Begegnung der Division wird daraus die Chance auf Sieg, Unentschieden und Niederlage berechnet
        (3, 2 bzw. 1 Punkt). Der Rest der Saison wird 2000-mal durchgespielt. „Pkt Ende“ ist der Durchschnitt, „Platz 1“ und „Letzter“
        zeigen, in wie vielen Durchläufen die Mannschaft dort gelandet ist. Aufstellungen und Forfaits sind nicht berücksichtigt.</p>
      </details>
    </div>`;
}

// --------------------------------------------------------------------------
// Ansicht: Rekorde & Highlights
// --------------------------------------------------------------------------
function renderRecordsView() {
  const view = document.getElementById('statsView');
  if (!view) return;
  const aftt = appState.afttRatingsData?.players || window.BUNDLED_AFTT_RATINGS_DATA?.players || [];
  const singles = [];
  const days = [];
  for (const p of aftt) {
    for (const [key, isD] of [['weeklyDetails', false], ['weeklyDamenDetails', true]]) {
      for (const [w, d] of Object.entries(p[key] || {})) {
        const ms = d?.matches || [];
        if (ms.length) days.push({ name: p.name, week: +w, delta: d.totalDelta || 0, wins: ms.filter(m => m.won).length, n: ms.length, isD });
        for (const m of ms) singles.push({ name: p.name, week: +w, gap: (m.oppPoints || 0) - (p.startPoints ?? p.rankingPointsNum ?? 0), ...m });
      }
    }
  }
  const all = statsAllGames();
  const reports = statsReportsList();
  const nm = n => escapeHtml(toDisplayName(n));
  const list = (title, rows, empty = 'Noch keine Daten') => `
    <div class="ranking-card stats-record-card">
      <div class="ranking-card-header"><h4 class="ranking-card-title">${title}</h4></div>
      <ol class="stats-record-list">${rows.length ? rows.join('') : `<li class="stats-muted">${empty}</li>`}</ol>
    </div>`;
  const upsets = singles.filter(m => m.won && m.delta > 0).sort((a, b) => (b.delta - a.delta) || (b.gap - a.gap)).slice(0, 8)
    .map(m => `<li><strong>${nm(m.name)}</strong> schlägt ${nm(m.oppName)} <span class="stats-muted">(${escapeHtml(m.oppRanking || '')}, ${statsFmt(m.oppPoints)} Pkt) · Spieltag ${m.week}</span> <span class="stats-delta pos">${statsSigned(m.delta, 1)}</span></li>`);
  const costly = singles.filter(m => !m.won && m.delta < 0).sort((a, b) => (a.delta - b.delta) || (a.gap - b.gap)).slice(0, 8)
    .map(m => `<li><strong>${nm(m.name)}</strong> verliert gegen ${nm(m.oppName)} <span class="stats-muted">(${escapeHtml(m.oppRanking || '')}, ${statsFmt(m.oppPoints)} Pkt) · Spieltag ${m.week}</span> <span class="stats-delta neg">${statsSigned(m.delta, 1)}</span></li>`);
  const bestDays = days.slice().sort((a, b) => b.delta - a.delta).slice(0, 6)
    .map(d => `<li><strong>${nm(d.name)}</strong> <span class="stats-muted">Spieltag ${d.week}${d.isD ? ' (Damen)' : ''} · ${d.wins}/${d.n} Siege</span> <span class="stats-delta pos">${statsSigned(d.delta, 1)}</span></li>`);
  const perfect = {};
  for (const d of days) if (d.n >= 3 && d.wins === d.n) perfect[d.name] = (perfect[d.name] || 0) + 1;
  const perfectRows = Object.entries(perfect).sort((a, b) => b[1] - a[1]).slice(0, 6)
    .map(([n, c]) => `<li><strong>${nm(n)}</strong> <span class="stats-muted">alle Einzel gewonnen</span> <span class="stats-rec">${c}×</span></li>`);
  const bigWins = reports.map(r => {
    const sm = String(r.score || '').match(/(\d+)\s*-\s*(\d+)/);
    if (!sm) return null;
    const a = r.isHome ? +sm[1] : +sm[2], b = r.isHome ? +sm[2] : +sm[1];
    return { r, a, b, diff: a - b };
  }).filter(x => x && x.diff > 0).sort((x, y) => y.diff - x.diff || y.a - x.a).slice(0, 6)
    .map(x => `<li><strong>${statsTeamLabel(x.r.teamLetter)}</strong> ${x.a}:${x.b} gegen ${escapeHtml(x.r.opponent || '')} <span class="stats-muted">· Spieltag ${x.r.week}</span></li>`);
  const longest = all.slice().sort((a, b) => b.balls - a.balls).slice(0, 6)
    .map(g => `<li><strong>${nm(g.name)}</strong> gegen ${nm(g.oppName)} <span class="stats-muted">· ${g.sets.map(s => s.join(':')).join(', ')} · Spieltag ${g.week}</span> <span class="stats-rec">${g.balls} Bälle</span> ${g.won ? '<span class="stats-delta pos">S</span>' : '<span class="stats-delta neg">N</span>'}</li>`);
  view.innerHTML = `<div class="stats-record-grid">
    ${list('Größte Überraschungen (meiste Punkte für einen Sieg)', upsets)}
    ${list('Teuerste Niederlagen', costly)}
    ${list('Beste Spieltage (Punkte)', bestDays)}
    ${list('Perfekte Spieltage', perfectRows)}
    ${list('Höchste Siege der Mannschaften', bigWins)}
    ${list('Längste Spiele (meiste Bälle)', longest)}
  </div>`;
}

// --------------------------------------------------------------------------
// Ansicht: Punkteverlauf (Linien je Spieler eines Stammteams)
// --------------------------------------------------------------------------
const STATS_SERIES_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];

function computePointsHistory(L) {
  const aftt = appState.afttRatingsData?.players || window.BUNDLED_AFTT_RATINGS_DATA?.players || [];
  const stamm = statsStammTeams();
  let maxWeek = 0;
  const series = [];
  for (const p of aftt) {
    if (stamm[normalizeTokensKey(p.name)] !== L) continue;
    const start = p.startPoints ?? p.rankingPointsNum;
    if (!start) continue;
    const perWeek = {};
    for (const key of ['weeklyDetails', 'weeklyDamenDetails']) {
      for (const [w, d] of Object.entries(p[key] || {})) {
        const n = parseInt(w, 10);
        if (!n) continue;
        perWeek[n] = (perWeek[n] || 0) + (d?.totalDelta || 0);
        maxWeek = Math.max(maxWeek, n);
      }
    }
    series.push({ name: p.name, start, perWeek, current: p.rankingPointsNum });
  }
  for (const s of series) {
    let v = s.start;
    s.points = [{ w: 0, v }];
    for (let w = 1; w <= maxWeek; w++) { v += s.perWeek[w] || 0; s.points.push({ w, v: Math.round(v * 10) / 10 }); }
  }
  series.sort((a, b) => b.points[b.points.length - 1].v - a.points[a.points.length - 1].v);
  return { series: series.slice(0, 8), maxWeek };
}

function renderPointsHistoryView() {
  const view = document.getElementById('statsView');
  if (!view) return;
  const stamm = statsStammTeams();
  const teams = ALL_TEAM_LETTERS.filter(L => Object.values(stamm).includes(L));
  if (!statsState.verlaufTeam || !teams.includes(statsState.verlaufTeam)) statsState.verlaufTeam = teams[0] || 'A';
  const L = statsState.verlaufTeam;
  const { series, maxWeek } = computePointsHistory(L);
  series.forEach((s, i) => { s.color = STATS_SERIES_COLORS[i]; });
  const chips = teams.map(t => `<button type="button" class="stats-chip${t === L ? ' active' : ''}" data-team="${t}">${t === 'Damen' ? 'Damen' : t}</button>`).join('');
  const legend = series.map(s => {
    const off = statsState.verlaufHidden.has(s.name);
    const last = s.points[s.points.length - 1].v;
    return `<button type="button" class="stats-legend-item${off ? ' off' : ''}" data-name="${escapeHtml(s.name)}">
      <span class="stats-swatch" style="background:${s.color}"></span>${escapeHtml(toDisplayName(s.name))} <span class="stats-muted">${statsFmt(last)} (${statsSigned(last - s.start)})</span></button>`;
  }).join('');
  view.innerHTML = `
    <div class="ranking-card">
      <div class="ranking-card-header">
        <h4 class="ranking-card-title">Punkteverlauf ${statsTeamLabel(L)}</h4>
        <div class="stats-chips">${chips}</div>
      </div>
      <div class="stats-chart-wrap"><svg id="statsHistoryChart" class="stats-chart" role="img" aria-label="Punkteverlauf je Spieler"></svg><div id="statsChartTip" class="stats-chart-tip" hidden></div></div>
      <div class="stats-legend">${legend || '<span class="stats-muted">Keine Spieler mit Stammteam ' + escapeHtml(L) + '</span>'}</div>
      <div class="stats-muted stats-foot">Punkte zu Saisonbeginn (Spieltag 0) und nach jedem Spieltag, nur Interclub. Namen antippen blendet Linien ein oder aus.</div>
    </div>`;
  view.querySelectorAll('.stats-chip').forEach(b => b.addEventListener('click', () => { statsState.verlaufTeam = b.dataset.team; renderPointsHistoryView(); }));
  view.querySelectorAll('.stats-legend-item').forEach(b => b.addEventListener('click', () => {
    const n = b.dataset.name;
    if (statsState.verlaufHidden.has(n)) statsState.verlaufHidden.delete(n); else statsState.verlaufHidden.add(n);
    renderPointsHistoryView();
  }));
  const svg = document.getElementById('statsHistoryChart');
  const visible = series.filter(s => !statsState.verlaufHidden.has(s.name));
  const draw = () => drawPointsHistory(svg, visible, maxWeek);
  draw();
  if (window.ResizeObserver) {
    if (window._statsChartRO) window._statsChartRO.disconnect();
    window._statsChartRO = new ResizeObserver(draw);
    window._statsChartRO.observe(svg);
  }
}

function drawPointsHistory(svg, series, maxWeek) {
  if (!svg) return;
  const W = svg.clientWidth || 600;
  const H = Math.max(240, Math.min(380, Math.round(W * 0.5)));
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('height', H);
  if (!series.length || maxWeek === 0) { svg.innerHTML = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" class="stats-axis">Noch keine Daten</text>`; return; }
  const labelW = W < 500 ? 0 : 120;
  const m = { l: 44, r: 12 + labelW, t: 12, b: 28 };
  let min = Infinity, max = -Infinity;
  for (const s of series) for (const p of s.points) { min = Math.min(min, p.v); max = Math.max(max, p.v); }
  const pad = Math.max(10, (max - min) * 0.08);
  min -= pad; max += pad;
  const x = w => m.l + (W - m.l - m.r) * w / maxWeek;
  const y = v => m.t + (H - m.t - m.b) * (1 - (v - min) / (max - min));
  const step = [10, 20, 25, 50, 100, 200, 250, 500].find(st => (max - min) / st <= 6) || 1000;
  let grid = '';
  for (let v = Math.ceil(min / step) * step; v <= max; v += step) {
    grid += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" class="stats-grid"/><text x="${m.l - 6}" y="${y(v) + 4}" text-anchor="end" class="stats-axis">${statsFmt(v)}</text>`;
  }
  const xStep = maxWeek > 12 && W < 500 ? 2 : 1;
  for (let w = 0; w <= maxWeek; w += xStep) grid += `<text x="${x(w)}" y="${H - 8}" text-anchor="middle" class="stats-axis">${w}</text>`;
  const lines = series.map(s => `<polyline fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" points="${s.points.map(p => `${x(p.w)},${y(p.v)}`).join(' ')}"/>`).join('');
  // Namen am Linienende, ohne Überlappung
  let labels = '';
  if (labelW) {
    const ends = series.map(s => ({ s, yy: y(s.points[s.points.length - 1].v) })).sort((a, b) => a.yy - b.yy);
    for (let i = 1; i < ends.length; i++) if (ends[i].yy - ends[i - 1].yy < 13) ends[i].yy = ends[i - 1].yy + 13;
    labels = ends.map(e => `<text x="${W - m.r + 6}" y="${e.yy + 4}" class="stats-end-label">${escapeHtml(splitDisplayName(e.s.name).first)} ${escapeHtml((splitDisplayName(e.s.name).last || '').slice(0, 1))}.</text>`).join('');
  }
  svg.innerHTML = `${grid}${lines}${labels}<line id="statsCross" class="stats-cross" y1="${m.t}" y2="${H - m.b}" x1="-10" x2="-10"/><g id="statsDots"></g><rect x="${m.l}" y="${m.t}" width="${W - m.l - m.r}" height="${H - m.t - m.b}" fill="transparent" id="statsHit"/>`;
  const tip = document.getElementById('statsChartTip');
  const hit = svg.querySelector('#statsHit');
  const cross = svg.querySelector('#statsCross');
  const dots = svg.querySelector('#statsDots');
  const move = ev => {
    const rect = svg.getBoundingClientRect();
    const px = (ev.touches ? ev.touches[0].clientX : ev.clientX) - rect.left;
    const w = Math.max(0, Math.min(maxWeek, Math.round((px - m.l) / (W - m.l - m.r) * maxWeek)));
    cross.setAttribute('x1', x(w)); cross.setAttribute('x2', x(w));
    const vals = series.map(s => ({ s, v: s.points[w]?.v })).filter(o => o.v !== undefined).sort((a, b) => b.v - a.v);
    dots.innerHTML = vals.map(o => `<circle cx="${x(w)}" cy="${y(o.v)}" r="4" fill="${o.s.color}" stroke="#fff" stroke-width="2"/>`).join('');
    tip.hidden = false;
    tip.innerHTML = `<strong>${w === 0 ? 'Saisonbeginn' : 'nach Spieltag ' + w}</strong>` + vals.map(o => {
      const prev = w > 0 ? o.s.points[w - 1].v : null;
      const d = prev === null ? '' : ` <span class="stats-delta ${o.v - prev >= 0 ? 'pos' : 'neg'}">${statsSigned(o.v - prev, 1)}</span>`;
      return `<div><span class="stats-swatch" style="background:${o.s.color}"></span>${escapeHtml(toDisplayName(o.s.name))}: ${statsFmt(o.v, 1)}${d}</div>`;
    }).join('');
    const left = x(w) > W / 2 ? x(w) - tip.offsetWidth - 12 : x(w) + 12;
    tip.style.left = `${Math.max(0, left)}px`;
  };
  const leave = () => { tip.hidden = true; cross.setAttribute('x1', -10); cross.setAttribute('x2', -10); dots.innerHTML = ''; };
  hit.addEventListener('mousemove', move);
  hit.addEventListener('touchstart', move, { passive: true });
  hit.addEventListener('touchmove', move, { passive: true });
  hit.addEventListener('mouseleave', leave);
}

// --------------------------------------------------------------------------
// Reiter-Steuerung
// --------------------------------------------------------------------------
function renderStatsSubtabs() {
  const bar = document.getElementById('statsSubtabs');
  if (!bar) return;
  bar.innerHTML = STATS_VIEWS.map(v => `
    <button type="button" class="interclub-subtab-btn${v.id === statsState.view ? ' active' : ''}" role="tab"
      aria-selected="${v.id === statsState.view}" data-view="${v.id}">
      <span class="subtab-icon">${v.icon}</span><span>${v.label}</span>
    </button>`).join('');
  bar.querySelectorAll('button').forEach(btn => {
    btn.addEventListener('click', () => {
      statsState.view = btn.dataset.view;
      renderStatistiken();
    });
  });
}

function renderStatistiken() {
  renderStatsSubtabs();
  const v = STATS_VIEWS.find(x => x.id === statsState.view) || STATS_VIEWS[0];
  const search = document.getElementById('statsSearchInput');
  if (search) search.parentElement.style.display = v.search ? '' : 'none';
  try {
    v.render();
  } catch (e) {
    console.error('Statistik konnte nicht berechnet werden:', e);
    const view = document.getElementById('statsView');
    if (view) view.innerHTML = '<div class="ranking-card"><div class="stats-empty">Diese Statistik konnte nicht berechnet werden.</div></div>';
  }
}

function showStatistiken() {
  if (!appState.afttRatingsData && window.BUNDLED_AFTT_RATINGS_DATA) appState.afttRatingsData = window.BUNDLED_AFTT_RATINGS_DATA;
  if (!appState.matchReports && window.BUNDLED_MATCH_REPORTS) appState.matchReports = window.BUNDLED_MATCH_REPORTS;
  renderStatistiken();
}

// Wenn neue Live-Daten ankommen, offene Statistik neu berechnen
(function hookStatsRefresh() {
  let pending = null;
  const refresh = () => {
    if (appState.currentMode !== 'statistiken') return;
    clearTimeout(pending);
    pending = setTimeout(renderStatistiken, 50);
  };
  const origAftt = renderAfttRatingsMatrix;
  renderAfttRatingsMatrix = function () { const r = origAftt.apply(this, arguments); refresh(); return r; };
  const origGrid = renderTeamsGrid;
  renderTeamsGrid = function () { const r = origGrid.apply(this, arguments); refresh(); return r; };
})();

document.addEventListener('DOMContentLoaded', () => {
  const btn = document.getElementById('modeStatistikenBtn');
  if (btn) btn.addEventListener('click', () => setMode('statistiken'));
  const search = document.getElementById('statsSearchInput');
  if (search) {
    search.addEventListener('input', e => {
      statsState.filter = e.target.value;
      renderStatistiken();
    });
  }
});
