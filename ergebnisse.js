// TTC Astoria Kelmis - Ergebnisse: Saisonübersicht je Mannschaft mit Spielbericht-Popup

function resultsReportsFor(letter) {
  const map = appState.matchReports?.reports || appState.matchReports || window.BUNDLED_MATCH_REPORTS || {};
  const out = {};
  for (const [wk, list] of Object.entries(map)) {
    if (!Array.isArray(list)) continue;
    const r = list.find(x => x && x.teamLetter === letter);
    if (r) out[parseInt(wk, 10)] = r;
  }
  return out;
}

function resultsParseScore(score) {
  const m = String(score || '').match(/^\s*(\d+)\s*-\s*(\d+)/);
  return m ? [parseInt(m[1], 10), parseInt(m[2], 10)] : null;
}

// Alle Spieltage einer Mannschaft: gespielt, offen oder spielfrei
function getTeamSeasonResults(letter) {
  const reports = resultsReportsFor(letter);
  const rows = [];
  for (let w = 1; w <= 22; w++) {
    const team = getWeekTeamsList(w).find(t => t.letter === letter);
    const m = team?.matches?.find(x => x.isAstoriaMatch);
    const rep = reports[w];
    if (!m && !rep) continue;
    const home = m?.home || rep?.homeTeam || '';
    const away = m?.away || rep?.awayTeam || '';
    const isHome = rep?.isHome !== undefined ? !!rep.isHome : home.toLowerCase().includes('astoria');
    const opp = (isHome ? away : home) || rep?.opponent || '';
    const bye = /bye|spielfrei|exempt/i.test(opp);
    const score = isScoredResult(m?.score) ? m.score : (rep?.score || '');
    const sc = resultsParseScore(score);
    let outcome = null;
    if (sc) {
      const own = isHome ? sc[0] : sc[1];
      const other = isHome ? sc[1] : sc[0];
      outcome = own > other ? 'win' : (own < other ? 'loss' : 'draw');
    }
    rows.push({ week: w, home, away, isHome, opp, bye, score: sc ? `${sc[0]}:${sc[1]}` : '', ownScore: sc ? (isHome ? sc[0] : sc[1]) : null, oppScore: sc ? (isHome ? sc[1] : sc[0]) : null, outcome, report: rep || null, date: rep?.date || '' });
  }
  return rows;
}

function teamResultsSummary(letter) {
  const rows = getTeamSeasonResults(letter);
  const played = rows.filter(r => r.outcome);
  return {
    played: played.length,
    w: played.filter(r => r.outcome === 'win').length,
    d: played.filter(r => r.outcome === 'draw').length,
    l: played.filter(r => r.outcome === 'loss').length
  };
}

function resultsOpenModal(id) {
  const m = document.getElementById(id);
  if (!m) return;
  m.classList.add('open');
  m.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
}

function resultsCloseModal(id) {
  const m = document.getElementById(id);
  if (!m) return;
  m.classList.remove('open');
  m.setAttribute('aria-hidden', 'true');
  const anyOpen = document.querySelector('.modal-backdrop.open');
  if (!anyOpen) document.body.style.overflow = '';
}

function openResultsModal(letter) {
  const team = (appState.teamsData || []).find(t => t.letter === letter);
  const rows = getTeamSeasonResults(letter);
  const label = letter === 'Damen' ? 'Astoria Damen' : `Astoria ${letter}`;
  document.getElementById('resultsBadge').textContent = label;
  document.getElementById('resultsTitle').textContent = `Ergebnisse ${label}`;
  document.getElementById('resultsDivision').textContent = team?.division || '';

  const sum = teamResultsSummary(letter);
  let gW = 0, gL = 0;
  for (const r of rows) if (r.ownScore !== null) { gW += r.ownScore; gL += r.oppScore; }
  const outcomeTxt = { win: 'Sieg', draw: 'Unentschieden', loss: 'Niederlage' };

  const list = rows.map((r, i) => {
    const venue = r.bye ? '' : `<span class="res-venue ${r.isHome ? 'home' : 'away'}">${r.isHome ? 'Heim' : 'Auswärts'}</span>`;
    let right;
    if (r.bye) right = '<span class="res-status">spielfrei</span>';
    else if (r.outcome) right = `<span class="res-score ${r.outcome}">${escapeHtml(r.score)}</span><span class="res-outcome ${r.outcome}">${outcomeTxt[r.outcome]}</span>`;
    else right = '<span class="res-status">noch offen</span>';
    const clickable = !!r.outcome;
    const cls = `res-row${r.outcome ? ' ' + r.outcome : ''}${r.bye ? ' bye' : ''}${!r.outcome && !r.bye ? ' open' : ''}`;
    const inner = `
      <span class="res-week">${r.week}</span>
      <span class="res-main">
        <span class="res-opp">${r.bye ? 'Spielfrei' : escapeHtml(r.opp)}</span>
        <span class="res-meta">${venue}${r.date ? `<span>${escapeHtml(r.date.split(' ')[0])}</span>` : ''}</span>
      </span>
      <span class="res-right">${right}</span>
      ${clickable ? '<span class="res-arrow">›</span>' : ''}`;
    return clickable
      ? `<button type="button" class="${cls}" data-idx="${i}">${inner}</button>`
      : `<div class="${cls}">${inner}</div>`;
  }).join('');

  const body = document.getElementById('resultsBody');
  body.innerHTML = `
    <div class="res-summary">
      <span class="berichte-stat-pill total">${sum.played} gespielt</span>
      <span class="berichte-stat-pill wins">${sum.w} ${sum.w === 1 ? 'Sieg' : 'Siege'}</span>
      ${sum.d ? `<span class="berichte-stat-pill draws">${sum.d} Remis</span>` : ''}
      <span class="berichte-stat-pill losses">${sum.l} ${sum.l === 1 ? 'Niederlage' : 'Niederlagen'}</span>
      ${sum.played ? `<span class="berichte-stat-pill total">Einzel ${gW}:${gL}</span>` : ''}
    </div>
    <div class="res-list">${list || '<div class="stats-empty">Noch kein Spielplan geladen</div>'}</div>`;
  body.querySelectorAll('button.res-row').forEach(b => {
    b.addEventListener('click', () => openResultDetail(rows[parseInt(b.dataset.idx, 10)], label));
  });
  body.scrollTop = 0;
  resultsOpenModal('resultsModal');
}

function openResultDetail(row, label) {
  if (!row) return;
  document.getElementById('resultDetailBadge').textContent = `Spieltag ${row.week}`;
  document.getElementById('resultDetailTitle').textContent = `${label} – ${row.opp}`;
  const body = document.getElementById('resultDetailBody');
  body.innerHTML = '';
  if (row.report && typeof buildMatchReportCard === 'function') {
    body.appendChild(buildMatchReportCard(row.report, row.report.teamLetter));
  } else {
    body.innerHTML = `
      <div class="berichte-pending-card">
        <div class="berichte-pending-icon">⏳</div>
        <h3>${escapeHtml(row.home)} ${escapeHtml(row.score)} ${escapeHtml(row.away)}</h3>
        <p>Der Spielbericht für diese Begegnung ist noch nicht geladen. Er wird nach der Eintragung bei der AFTT automatisch nachgeladen.</p>
      </div>`;
  }
  body.scrollTop = 0;
  resultsOpenModal('resultDetailModal');
}

document.addEventListener('DOMContentLoaded', () => {
  const toggle = document.getElementById('tabellenViewToggle');
  if (toggle) {
    toggle.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
      appState.tabellenView = b.dataset.tview;
      setMode('tabellen');
    }));
  }
  document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => resultsCloseModal(b.dataset.close)));
  for (const id of ['resultsModal', 'resultDetailModal']) {
    const m = document.getElementById(id);
    if (m) m.addEventListener('click', e => { if (e.target === m) resultsCloseModal(id); });
  }
  window.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const detail = document.getElementById('resultDetailModal');
    if (detail?.classList.contains('open')) { resultsCloseModal('resultDetailModal'); return; }
    const res = document.getElementById('resultsModal');
    if (res?.classList.contains('open')) resultsCloseModal('resultsModal');
  });
});
