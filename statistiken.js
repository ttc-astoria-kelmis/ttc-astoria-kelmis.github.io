// TTC Astoria Kelmis - Statistiken
// Eigener Reiter mit mehreren Unterpunkten. Neue Statistiken werden einfach in STATS_VIEWS ergänzt.

const STATS_VIEWS = [
  { id: 'prognose', icon: '🔮', label: 'Punkteprognose', search: true, render: () => renderPrognoseView() },
  { id: 'teams', icon: '🏓', label: 'Teams', search: false, render: () => renderTeamStatsView() },
  { id: 'fuenfsatz', icon: '🔥', label: '5. Satz', search: true, render: () => renderFifthSetView() }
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
  fifthSort: { column: 'fifthGames', direction: 'desc' },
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
    const current = p.rankingPointsNum || 0;
    const start = p.startPoints ?? current;
    const past = statsPastGames(p);
    const k = p.matches > 0 ? p.matches : past.length;
    if (!current || k <= 0) continue;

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
        <label class="stats-gamma" title="Dämpfung für die Formel: 1 = Trend läuft unverändert weiter, 0,5 = nur halb so stark">
          γ (Formel)
          <input type="number" id="statsGammaInput" min="0" max="1.5" step="0.05" value="${statsState.gamma}">
        </label>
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
        <td>${d.team === 'Damen' ? 'Damen' : d.team}</td>
        <td>${escapeHtml(d.opp)} <span class="stats-muted">${d.isHome ? 'H' : 'A'}</span>${rateTxt}</td>
        <td class="stats-num">${statsFmt(d.avgOppPts)}${d.estimated ? '*' : ''}</td>
        <td class="stats-num">${statsFmt(d.winsExp, 1)} / ${d.games}</td>
        <td class="stats-num"><span class="stats-delta ${d.delta >= 0 ? 'pos' : 'neg'}">${statsSigned(d.delta, 1)}</span></td>
      </tr>`;
  }
  const table = r.details.length
    ? `<table class="stats-detail-table">
        <thead><tr><th>Spieltag</th><th>Team</th><th>Gegner</th><th>Ø Gegnerpunkte</th><th title="Wenn er/sie an diesem Spieltag spielt">Erw. Siege bei Einsatz</th><th>Erw. Punkte</th></tr></thead>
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
    out.push({
      name: astName,
      won: g.winner === astSide,
      setsWon: r.isHome ? hs : as,
      setsLost: r.isHome ? as : hs,
      fifth: hs + as === 5
    });
  }
  return out;
}

function renderTeamStatsView() {
  const view = document.getElementById('statsView');
  if (!view) return;
  const reports = statsReportsList();
  const teams = {};
  for (const L of ALL_TEAM_LETTERS) {
    teams[L] = { L, w: 0, d: 0, l: 0, homeW: 0, homeN: 0, awayW: 0, awayN: 0, gW: 0, gL: 0, sW: 0, sL: 0, fW: 0, fL: 0 };
  }
  for (const r of reports) {
    const t = teams[r.teamLetter];
    if (!t) continue;
    if (r.astoriaWon) t.w++; else if (r.isDraw) t.d++; else t.l++;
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
    body += `
      <tr>
        <td><strong>${t.L === 'Damen' ? 'Damen' : 'Astoria ' + t.L}</strong>${standing ? ` <span class="stats-muted">#${escapeHtml(String(standing.rank))}</span>` : ''}</td>
        <td class="stats-num">${n}</td>
        <td class="stats-num">${t.w}–${t.d}–${t.l}</td>
        <td class="stats-num">${pill(pct(t.w + t.d / 2, t.l + t.d / 2))}</td>
        <td class="stats-num">${t.gW}:${t.gL} ${pill(pct(t.gW, t.gL))}</td>
        <td class="stats-num">${t.sW}:${t.sL} ${pill(pct(t.sW, t.sL))}</td>
        <td class="stats-num">${t.fW}:${t.fL} ${pill(pct(t.fW, t.fL))}</td>
        <td class="stats-num">${t.homeW}/${t.homeN} · ${t.awayW}/${t.awayN}</td>
      </tr>`;
  }
  if (!body) body = '<tr><td colspan="8" class="stats-empty">Noch keine Spielberichte geladen</td></tr>';
  view.innerHTML = `
    <div class="ranking-card">
      <div class="ranking-card-header">
        <h4 class="ranking-card-title">Siegquoten je Mannschaft</h4>
      </div>
      <div class="table-container">
        <table class="interclub-table stats-table stats-team-table">
          <thead>
            <tr>
              <th>Mannschaft</th><th>Spiele</th><th title="Siege–Unentschieden–Niederlagen">S–U–N</th><th>Begegnungen</th>
              <th>Einzel</th><th>Sätze</th><th>5. Satz</th><th title="Siege Heim / Auswärts">Siege Heim · Ausw.</th>
            </tr>
          </thead>
          <tbody>${body}</tbody>
        </table>
      </div>
      <div class="stats-muted stats-foot">Grundlage: alle ausgewerteten Spielberichte. Unentschieden zählen bei der Begegnungsquote halb.</div>
    </div>`;
}

// --------------------------------------------------------------------------
// Ansicht: 5. Satz (Entscheidungssätze je Spieler)
// --------------------------------------------------------------------------
function renderFifthSetView() {
  const view = document.getElementById('statsView');
  if (!view) return;
  const map = {};
  for (const r of statsReportsList()) {
    for (const g of statsGameRows(r)) {
      const key = normalizeTokensKey(g.name);
      const e = map[key] = map[key] || { name: g.name, games: 0, wins: 0, fW: 0, fL: 0, w30: 0, l03: 0 };
      e.games++;
      if (g.won) e.wins++;
      if (g.fifth) { if (g.won) e.fW++; else e.fL++; }
      if (g.won && g.setsLost === 0) e.w30++;
      if (!g.won && g.setsWon === 0) e.l03++;
    }
  }
  const rows = Object.values(map).map(e => ({
    ...e,
    fifthGames: e.fW + e.fL,
    fifthPct: (e.fW + e.fL) > 0 ? e.fW / (e.fW + e.fL) : null,
    winPct: e.games ? e.wins / e.games : 0
  }));
  const s = statsState.fifthSort;
  const getters = {
    firstName: r => splitDisplayName(r.name).first,
    lastName: r => splitDisplayName(r.name).last,
    fifthPct: r => r.fifthPct === null ? -1 : r.fifthPct + r.fifthGames / 1000
  };
  const sorted = statsSortRows(rows, s, getters).filter(r => statsMatchesFilter(r.name));
  const pill = v => {
    if (v === null) return '–';
    const p = Math.round(v * 100);
    const cls = p >= 60 ? 'win-rate-high' : (p < 40 ? 'win-rate-low' : 'win-rate-mid');
    return `<span class="win-rate-pill ${cls}">${p}%</span>`;
  };
  let body = '';
  sorted.forEach((r, i) => {
    const { first, last } = splitDisplayName(r.name);
    body += `
      <tr>
        <td class="col-sticky-rank">${i + 1}</td>
        <td class="col-sticky-firstname" title="${escapeHtml(toDisplayName(r.name))}"><strong>${escapeHtml(first)}</strong></td>
        <td class="col-lastname"><strong>${escapeHtml(last)}</strong></td>
        <td class="stats-num"><strong>${r.fW}:${r.fL}</strong></td>
        <td class="stats-num">${pill(r.fifthPct)}</td>
        <td class="stats-num">${r.wins}/${r.games}</td>
        <td class="stats-num">${pill(r.winPct)}</td>
        <td class="stats-num">${r.w30}</td>
        <td class="stats-num">${r.l03}</td>
      </tr>`;
  });
  if (!body) body = '<tr><td colspan="9" class="stats-empty">Keine Spieler gefunden</td></tr>';
  view.innerHTML = `
    <div class="ranking-card">
      <div class="ranking-card-header">
        <div style="display:flex; align-items:center; gap:10px;">
          <h4 class="ranking-card-title">Entscheidungssätze (5. Satz)</h4>
          <span class="ranking-count-badge">${sorted.length} Spieler</span>
        </div>
      </div>
      <div class="table-container">
        <table class="interclub-table ranking-table stats-table" id="statsFifthTable">
          <thead>
            <tr>
              <th class="col-sticky-rank">#</th>
              ${statsSortHeader('Vorname', 'firstName', s, 'col-sticky-firstname')}
              ${statsSortHeader('Nachname', 'lastName', s, 'col-lastname')}
              ${statsSortHeader('5. Satz S:N', 'fifthGames', s, '', 'Gewonnene : verlorene Spiele im 5. Satz')}
              ${statsSortHeader('Quote 5. Satz', 'fifthPct', s)}
              ${statsSortHeader('Einzel', 'games', s, '', 'Gewonnene / gespielte Einzel (Spielberichte)')}
              ${statsSortHeader('Quote', 'winPct', s)}
              ${statsSortHeader('3:0-Siege', 'w30', s)}
              ${statsSortHeader('0:3-Niederl.', 'l03', s)}
            </tr>
          </thead>
          <tbody>${body}</tbody>
        </table>
      </div>
      <div class="stats-muted stats-foot">Grundlage: alle ausgewerteten Spielberichte (nur Einzel, Interclub Herren und Damen).</div>
    </div>`;
  view.querySelectorAll('#statsFifthTable th.sortable').forEach(th => {
    th.addEventListener('click', () => {
      const col = th.dataset.sort;
      if (s.column === col) s.direction = s.direction === 'asc' ? 'desc' : 'asc';
      else { s.column = col; s.direction = ['firstName', 'lastName'].includes(col) ? 'asc' : 'desc'; }
      renderFifthSetView();
    });
  });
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
