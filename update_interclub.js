const fs = require('fs');

const RANKING_WEIGHT = {
  'A': 1,
  'B0': 2, 'B2': 3, 'B4': 4, 'B6': 5,
  'C0': 6, 'C2': 7, 'C4': 8, 'C6': 9,
  'D0': 10, 'D2': 11, 'D4': 12, 'D6': 13,
  'E0': 14, 'E2': 15, 'E4': 16, 'E6': 17,
  'NC': 18
};

function getWeight(rankStr) {
  if (!rankStr) return 18;
  const clean = rankStr.trim().toUpperCase();
  return RANKING_WEIGHT[clean] || 18;
}

async function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function getWeekHtml(week) {
  const filePath = `cache_astoria_week_${week}.html`;
  if (fs.existsSync(filePath)) {
    return fs.readFileSync(filePath, 'utf8');
  }

  console.log(`Fetching week ${week} from AFTT...`);
  const url = 'https://data.aftt.be/interclubs/rankings.php';
  const params = new URLSearchParams();
  params.append('indice', 'L296');
  params.append('semaine', week.toString());

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
    },
    body: params.toString()
  });

  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const html = await res.text();
  fs.writeFileSync(filePath, html);
  await sleep(1000);
  return html;
}

async function getMatchHtml(matchId) {
  const filePath = `astoria_match_${matchId}.html`;
  if (fs.existsSync(filePath)) {
    return fs.readFileSync(filePath, 'utf8');
  }

  const url = 'https://data.aftt.be/interclubs/match.php';
  const params = new URLSearchParams();
  params.append('match_id', matchId);

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
    },
    body: params.toString()
  });

  if (!res.ok) return null;
  const text = await res.text();
  if (text.includes('Une petite pause') || text.includes('Trop de consultations')) {
    console.warn(`Rate limit on ${matchId}, waiting 65s...`);
    await sleep(65000);
    return getMatchHtml(matchId);
  }
  fs.writeFileSync(filePath, text);
  await sleep(1100);
  return text;
}

function parseMatchEncounters(matchId, isAstoriaHome) {
  const filePath = `astoria_match_${matchId}.html`;
  if (!fs.existsSync(filePath)) return [];

  const html = fs.readFileSync(filePath, 'utf8');
  const tables = [...html.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/gi)].map(m => m[0]);
  if (tables.length < 3) return [];

  const encTable = tables[2];
  const rows = [...encTable.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map(m => m[1]);
  const results = [];

  for (const r of rows) {
    const cols = [...r.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(m => m[1].replace(/<[^>]*>/g, '').trim());
    if (cols.length >= 4) {
      const homeRaw = cols[1];
      const scoreRaw = cols[2];
      const awayRaw = cols[3];

      const homeMatch = homeRaw.match(/(.*?)\s*\(([^)]+)\)/);
      const awayMatch = awayRaw.match(/(.*?)\s*\(([^)]+)\)/);
      const scoreMatch = scoreRaw.match(/(\d+)\s*-\s*(\d+)/);

      if (homeMatch && awayMatch && scoreMatch) {
        const homeName = homeMatch[1].trim().toUpperCase();
        const homeRank = homeMatch[2].trim().toUpperCase();
        const homeSets = parseInt(scoreMatch[1], 10);

        const awayName = awayMatch[1].trim().toUpperCase();
        const awayRank = awayMatch[2].trim().toUpperCase();
        const awaySets = parseInt(scoreMatch[2], 10);

        const astoriaName = isAstoriaHome ? homeName : awayName;
        const astoriaRank = isAstoriaHome ? homeRank : awayRank;
        const astoriaSets = isAstoriaHome ? homeSets : awaySets;

        const oppRank = isAstoriaHome ? awayRank : homeRank;
        const oppSets = isAstoriaHome ? awaySets : homeSets;

        const astoriaWon = astoriaSets > oppSets;
        const wAst = getWeight(astoriaRank);
        const wOpp = getWeight(oppRank);

        // Scoring:
        // +2: win vs higher (wOpp < wAst)
        // +1: win vs equal/lower (wOpp >= wAst)
        // -1: loss vs lower (wOpp > wAst)
        //  0: loss vs equal/higher
        let points = 0;
        if (astoriaWon) {
          points = wOpp < wAst ? 2 : 1;
        } else {
          points = wOpp > wAst ? -1 : 0;
        }

        results.push({
          astoriaName,
          astoriaRank,
          astoriaWon,
          points
        });
      }
    }
  }

  return results;
}

async function run() {
  console.log('1. Collecting matches for weeks 1-22...');
  const herrenMatches = [];
  const allAstoriaMatches = [];
  let emptyWeekCount = 0;

  for (let w = 1; w <= 22; w++) {
    const html = await getWeekHtml(w);
    const sections = html.split(/<div class="col-12 col-xl-6">|<div class="col-12 col-lg-6">|<div class="col-md-6">/).slice(1);
    let foundPlayedInWeek = false;

    for (const sec of sections) {
      const headerMatch = sec.match(/<div class="card-header[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
      const divName = headerMatch ? headerMatch[1].replace(/<[^>]*>/g, '').trim() : '';
      const isDamen = divName.toLowerCase().includes('dame');

      const footerMatch = sec.match(/<div class="card-footer[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/i);
      if (footerMatch) {
        const matchRows = [...footerMatch[1].matchAll(/<tr>([\s\S]*?)<\/tr>/gi)].map(m => m[1]);
        for (const r of matchRows) {
          if (r.toLowerCase().includes('astoria')) {
            const home = r.match(/<td class="text-start[^"]*"[^>]*>([\s\S]*?)<\/td>/i)?.[1]?.replace(/<[^>]*>/g, '').trim();
            const away = r.match(/<td class="text-end[^"]*"[^>]*>([\s\S]*?)<\/td>/i)?.[1]?.replace(/<[^>]*>/g, '').trim();
            const score = r.match(/<td class="fw-bold">([\s\S]*?)(?:<!--|<\/td>)/i)?.[1]?.replace(/<[^>]*>/g, '').trim();
            const matchId = r.match(/name="match_id" value="(\d+)"/i)?.[1];

            const isHome = home.toLowerCase().includes('astoria');
            const oppName = isHome ? away : home;
            const teamName = isHome ? home : away;

            if (score && score !== '-') {
              foundPlayedInWeek = true;
            }

            allAstoriaMatches.push({
              week: w,
              team: teamName,
              opponent: oppName,
              isHome,
              score: score || '-',
              matchId
            });

            // Herren Interclub ranking excludes Damen
            if (!isDamen) {
              herrenMatches.push({
                week: w,
                team: teamName,
                isHome,
                score,
                matchId
              });
            }
          }
        }
      }
    }

    if (!foundPlayedInWeek && w > 6) {
      emptyWeekCount++;
      if (emptyWeekCount >= 2) {
        console.log(`Keine weiteren gespielten Spiele ab Spieltag ${w}. Stoppe Suche.`);
        break;
      }
    } else {
      emptyWeekCount = 0;
    }
  }

  // Update astoria_matches.json for sync_match_reports
  if (allAstoriaMatches.length > 0) {
    fs.writeFileSync('astoria_matches.json', JSON.stringify(allAstoriaMatches, null, 2));
  }

  console.log(`Found ${herrenMatches.length} Herren matches.`);

  console.log('2. Downloading match reports...');
  for (const m of herrenMatches) {
    if (m.matchId && m.score !== '-') {
      await getMatchHtml(m.matchId);
    }
  }

  console.log('3. Calculating points and quotes...');
  const playersMap = new Map();

  for (const m of herrenMatches) {
    if (!m.matchId || m.score === '-') continue;

    const encounters = parseMatchEncounters(m.matchId, m.isHome);
    const matchdayPlayerEncounters = new Map();
    for (const enc of encounters) {
      if (!matchdayPlayerEncounters.has(enc.astoriaName)) {
        matchdayPlayerEncounters.set(enc.astoriaName, []);
      }
      matchdayPlayerEncounters.get(enc.astoriaName).push(enc);
    }

    for (const [pName, encList] of matchdayPlayerEncounters.entries()) {
      if (!playersMap.has(pName)) {
        playersMap.set(pName, {
          name: pName,
          ranking: encList[0].astoriaRank,
          teams: new Set(),
          weeklyPoints: {},
          totalPoints: 0,
          totalWins: 0,
          totalMatches: 0
        });
      }

      const pData = playersMap.get(pName);
      pData.teams.add(m.team);
      pData.ranking = encList[0].astoriaRank;

      let weekPts = 0;
      for (const e of encList) {
        weekPts += e.points;
        if (e.astoriaWon) pData.totalWins += 1;
        pData.totalMatches += 1;
      }
      pData.weeklyPoints[m.week] = (pData.weeklyPoints[m.week] || 0) + weekPts;
    }
  }

  const playersList = Array.from(playersMap.values()).map(p => {
    let sum = 0;
    for (let w = 1; w <= 22; w++) {
      if (p.weeklyPoints[w] !== undefined) sum += p.weeklyPoints[w];
    }
    p.totalPoints = sum;
    p.teams = Array.from(p.teams).join(', ');
    p.quote = p.totalMatches > 0 ? (p.totalWins / p.totalMatches) : 0;
    return p;
  });

  // TIEBREAKER RULE:
  // 1. totalPoints descending
  // 2. quote (Siegquote) descending
  // 3. totalWins descending
  // 4. name alphabetical
  playersList.sort((a, b) => {
    if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
    if (b.quote !== a.quote) return b.quote - a.quote;
    if (b.totalWins !== a.totalWins) return b.totalWins - a.totalWins;
    return a.name.localeCompare(b.name);
  });

  playersList.forEach((p, idx) => {
    p.rank = idx + 1;
  });

  console.log(`Total Astoria players: ${playersList.length}`);
  console.log('\nTop 15 Interclub Ranking with Quote Tiebreaker:');
  console.table(playersList.slice(0, 15).map(p => ({
    Rank: p.rank,
    Name: p.name,
    Klass: p.ranking,
    Punkte: p.totalPoints,
    Wins: `${p.totalWins}/${p.totalMatches}`,
    Quote: (p.quote * 100).toFixed(1) + '%'
  })));

  let existingReports = {};
  if (fs.existsSync('match_reports.json')) {
    try { existingReports = JSON.parse(fs.readFileSync('match_reports.json', 'utf8')); } catch (e) {}
  } else if (fs.existsSync('interclub_data.json')) {
    try { existingReports = JSON.parse(fs.readFileSync('interclub_data.json', 'utf8')).matchReports || {}; } catch (e) {}
  }

  const out = {
    title: "Interne Clubmeisterschaft TTC Astoria Kelmis",
    season: "2026/2027",
    currentWeek: 6,
    maxWeeks: 22,
    rules: {
      winAgainstHigher: "+2 Punkte",
      winAgainstEqualOrLower: "+1 Punkt",
      lossAgainstLower: "-1 Punkt",
      lossAgainstEqualOrHigher: "0 Punkte",
      tiebreaker: "Bei Punktgleichheit entscheidet die Siegquote (gewonnene Spiele / gespielte Spiele)"
    },
    players: playersList,
    matchReports: existingReports
  };

  fs.writeFileSync('interclub_data.json', JSON.stringify(out, null, 2));
  fs.writeFileSync('interclub_data.js', `window.BUNDLED_INTERCLUB_DATA = ${JSON.stringify(out)};\n`);
  fs.writeFileSync('dist_web/interclub_data.json', JSON.stringify(out, null, 2));
  fs.writeFileSync('dist_web/interclub_data.js', `window.BUNDLED_INTERCLUB_DATA = ${JSON.stringify(out)};\n`);
  if (fs.existsSync('android/app/src/main/assets')) {
    fs.writeFileSync('android/app/src/main/assets/interclub_data.json', JSON.stringify(out, null, 2));
    fs.writeFileSync('android/app/src/main/assets/interclub_data.js', `window.BUNDLED_INTERCLUB_DATA = ${JSON.stringify(out)};\n`);
  }
  console.log('Saved interclub_data.json & interclub_data.js successfully with matchReports!');

  // Trigger sync of all match sheets & set scores
  try {
    const syncReports = require('./sync_match_reports.js');
    if (syncReports && typeof syncReports.run === 'function') {
      console.log('\nStarte automatische Synchronisation aller Spielberichte mit Satz-Ergebnissen...');
      await syncReports.run();
    }
  } catch (err) {
    console.warn('Hinweis zur Spielberichte-Aktualisierung:', err.message);
  }

  // Trigger recalculation of both Classic and Difference Ratings
  try {
    const syncRankings = require('./update_interclub_rankings.js');
    if (syncRankings && typeof syncRankings.run === 'function') {
      console.log('\nBerechne Klassische und Differenz-Rangliste...');
      syncRankings.run();
    }
  } catch (err) {
    console.warn('Hinweis zur Ranglisten-Aktualisierung:', err.message);
  }

  // Trigger sync of official AFTT player rating points (AFTT-Ranglistenpunkte)
  try {
    const syncAftt = require('./sync_aftt_ratings.js');
    if (syncAftt && typeof syncAftt.run === 'function') {
      console.log('\nSynchronisiere offizielle AFTT-Ranglistenpunkte und Spieltagsbester...');
      await syncAftt.run();
    }
  } catch (err) {
    console.warn('Hinweis zur AFTT-Ranglisten-Aktualisierung:', err.message);
  }
}

run().catch(console.error);
