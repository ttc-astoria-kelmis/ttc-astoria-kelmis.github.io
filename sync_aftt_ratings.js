const fs = require('fs');
const path = require('path');

const CACHE_DIR = path.join(__dirname, 'player_fiches_cache');
if (!fs.existsSync(CACHE_DIR)) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function fetchClubMembers() {
  const cacheFile = 'astoria_ranking_clubs.html';
  let html = '';
  if (fs.existsSync(cacheFile)) {
    html = fs.readFileSync(cacheFile, 'utf8');
  } else {
    console.log('Lade Mitgliederliste von AFTT (L296)...');
    const res = await fetch('https://data.aftt.be/ranking/clubs.php?indice=L296', {
      headers: { 'User-Agent': 'Mozilla/5.0' }
    });
    html = await res.text();
    fs.writeFileSync(cacheFile, html);
    await sleep(1000);
  }

  const rows = [...html.matchAll(/<tr data-listing-row[\s\S]*?<\/tr>/gi)].map(m => m[0]);
  const players = [];

  for (const r of rows) {
    const cols = [...r.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(m => m[1].replace(/<[^>]*>/g, '').trim());
    const licence = r.match(/licenceID=(\d+)/i)?.[1];
    const nameClean = cols[1].replace(/Licence\s*\d+/i, '').trim();
    const ptsNum = parseFloat(cols[5].replace(/\s+/g, '').replace(',', '.')) || 0;
    const matchesNum = parseInt(cols[4], 10) || 0;

    players.push({
      pos: cols[0],
      name: nameClean,
      ranking: cols[2],
      club: cols[3],
      matches: matchesNum,
      rankingPoints: cols[5],
      rankingPointsNum: ptsNum,
      licence
    });
  }

  return players;
}

async function fetchPlayerFiche(licence) {
  if (!licence) return null;
  const cachePath = path.join(CACHE_DIR, `${licence}.html`);
  if (fs.existsSync(cachePath)) {
    return fs.readFileSync(cachePath, 'utf8');
  }

  let attempts = 0;
  while (attempts < 3) {
    attempts++;
    try {
      const res = await fetch(`https://data.aftt.be/tools/fiche.php?licenceID=${licence}`, {
        headers: { 'User-Agent': 'Mozilla/5.0' }
      });
      if (res.status === 429) {
        console.warn(`Rate limit bei Lizenz ${licence}. Warte 30s...`);
        await sleep(30000);
        continue;
      }
      if (!res.ok) {
        console.warn(`Fehler HTTP ${res.status} bei Lizenz ${licence}`);
        return null;
      }
      const text = await res.text();
      fs.writeFileSync(cachePath, text);
      await sleep(1200);
      return text;
    } catch (e) {
      console.error(`Fehler bei Lizenz ${licence}:`, e.message);
      await sleep(2000);
    }
  }
  return null;
}

function parseFicheWeeklyPoints(html) {
  if (!html) return { herren: {}, damen: {}, total: {}, seasonPointsNum: 0, seasonHerrenPointsNum: 0, seasonDamenPointsNum: 0 };
  const herren = {};
  const damen = {};
  const total = {};

  const days = html.split(/<div class="day-result-header/i).slice(1);
  let seasonPointsNum = 0;
  let seasonHerrenPointsNum = 0;
  let seasonDamenPointsNum = 0;

  for (const d of days) {
    const header = d.substring(0, d.indexOf('</div>')).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    const dayBadge = d.match(/class="day-points-badge[^"]*"[^>]*>([\s\S]*?)<\/span>/i)?.[1]?.replace(/<[^>]*>/g, '').trim();

    let ptsVal = 0;
    const ptsMatch = dayBadge ? dayBadge.match(/Total\s*:\s*([+-]?\d+(?:[.,]\d+)?)/i) : null;
    if (ptsMatch) {
      ptsVal = parseFloat(ptsMatch[1].replace(',', '.'));
    } else {
      const deltas = [...d.matchAll(/class="match-delta[^"]*"[^>]*>([+-]?\d+(?:[.,]\d+)?)/gi)].map(m => parseFloat(m[1].replace(',', '.')));
      ptsVal = deltas.reduce((acc, curr) => acc + curr, 0);
    }
    ptsVal = Math.round(ptsVal * 10) / 10;
    seasonPointsNum += ptsVal;

    const isDamen = /LgD|RD|Dames/i.test(header);

    // Extract week number
    let weekNum = null;
    const codeMatch = header.match(/[A-Za-z]{2,6}0?(\d{1,2})\/\d+/i);
    if (codeMatch) {
      weekNum = parseInt(codeMatch[1], 10);
    } else {
      const semMatch = header.match(/(?:semaine|journée|spieltag)\s*0?(\d{1,2})/i);
      if (semMatch) {
        weekNum = parseInt(semMatch[1], 10);
      }
    }

    if (isDamen) {
      seasonDamenPointsNum += ptsVal;
      if (weekNum && weekNum >= 1 && weekNum <= 22) {
        damen[weekNum] = Math.round(((damen[weekNum] || 0) + ptsVal) * 10) / 10;
        total[weekNum] = Math.round(((total[weekNum] || 0) + ptsVal) * 10) / 10;
      }
    } else {
      seasonHerrenPointsNum += ptsVal;
      if (weekNum && weekNum >= 1 && weekNum <= 22) {
        herren[weekNum] = Math.round(((herren[weekNum] || 0) + ptsVal) * 10) / 10;
        total[weekNum] = Math.round(((total[weekNum] || 0) + ptsVal) * 10) / 10;
      }
    }
  }

  return {
    herren,
    damen,
    total,
    seasonPointsNum: Math.round(seasonPointsNum * 10) / 10,
    seasonHerrenPointsNum: Math.round(seasonHerrenPointsNum * 10) / 10,
    seasonDamenPointsNum: Math.round(seasonDamenPointsNum * 10) / 10
  };
}

function cleanRanking(rankStr) {
  if (!rankStr) return 'NC';
  if (rankStr === 'NCNC') return 'NC';
  const match = rankStr.match(/^([A-E]\d|NC)([A-E]\d|NC)$/i);
  if (match) {
    if (match[1] === match[2]) return match[1];
    return `${match[1]} / ${match[2]}`;
  }
  return rankStr;
}

async function run() {
  console.log('=== Lade AFTT Ranglistenpunkte aller Astoria-Mitglieder ===');
  const allPlayersRaw = await fetchClubMembers();

  // Deduplicate by licence
  const seenLicences = new Set();
  const players = [];
  for (const p of allPlayersRaw) {
    const key = p.licence || p.name.toUpperCase();
    if (!seenLicences.has(key)) {
      seenLicences.add(key);
      p.ranking = cleanRanking(p.ranking);
      players.push(p);
    }
  }

  console.log(`Gefunden: ${players.length} einzigartige Vereinsmitglieder in L296.`);

  const activePlayers = players.filter(p => p.matches > 0 && p.licence);
  console.log(`Davon ${activePlayers.length} aktive Spieler mit Matches. Lade Fiches...`);

  for (let i = 0; i < activePlayers.length; i++) {
    const p = activePlayers[i];
    console.log(`[${i+1}/${activePlayers.length}] Lade Fiche für ${p.name} (Lizenz ${p.licence})...`);
    const fHtml = await fetchPlayerFiche(p.licence);
    const parsed = parseFicheWeeklyPoints(fHtml);
    p.weeklyPoints = parsed.herren; // Herren Astoria A-F only
    p.weeklyDamenPoints = parsed.damen; // Damen only
    p.weeklyTotalPoints = parsed.total; // Combined
    p.seasonPointsNum = parsed.seasonPointsNum;
    p.seasonPoints = (p.seasonPointsNum > 0 ? '+' : '') + p.seasonPointsNum.toFixed(2).replace('.', ',');
    p.seasonHerrenPointsNum = parsed.seasonHerrenPointsNum;
    p.seasonDamenPointsNum = parsed.seasonDamenPointsNum;
  }

  // Non-active players have empty weekly points and 0 season points
  players.forEach(p => {
    if (!p.weeklyPoints) p.weeklyPoints = {};
    if (!p.weeklyDamenPoints) p.weeklyDamenPoints = {};
    if (!p.weeklyTotalPoints) p.weeklyTotalPoints = {};
    if (p.seasonPointsNum === undefined) {
      p.seasonPointsNum = 0;
      p.seasonPoints = '0,00';
      p.seasonHerrenPointsNum = 0;
      p.seasonDamenPointsNum = 0;
    }
  });

  // Calculate "Gewinner des Spieltags" for each week 1 to 22
  const weekWinners = {}; // week -> { maxGain: number, winnerNames: string[] }
  for (let w = 1; w <= 22; w++) {
    let maxGain = -9999;
    const participants = [];

    for (const p of players) {
      if (p.weeklyPoints && p.weeklyPoints[w] !== undefined) {
        const val = p.weeklyPoints[w];
        participants.push({ name: p.name, val });
        if (val > maxGain) {
          maxGain = val;
        }
      }
    }

    if (maxGain > 0) { // Only award winner if positive gain was achieved!
      const winners = participants.filter(x => Math.abs(x.val - maxGain) < 0.01).map(x => x.name);
      weekWinners[w] = { maxGain, winners };
    }
  }

  // Count day wins per player
  players.forEach(p => {
    p.dayWinsCount = 0;
    p.wonWeeks = [];
    for (const [w, wData] of Object.entries(weekWinners)) {
      if (wData.winners.includes(p.name)) {
        p.dayWinsCount++;
        p.wonWeeks.push(parseInt(w, 10));
      }
    }
  });

  // Sort players primarily by rankingPointsNum descending
  players.sort((a, b) => b.rankingPointsNum - a.rankingPointsNum);

  // Assign ranks
  players.forEach((p, idx) => {
    p.rank = idx + 1;
  });

  const outputData = {
    title: "AFTT Ranglistenpunkte TTC Astoria Kelmis",
    clubCode: "L296",
    season: "2026/2027",
    lastUpdated: new Date().toISOString(),
    totalMembers: players.length,
    activeMembers: activePlayers.length,
    weekWinners,
    players
  };

  fs.writeFileSync('aftt_ratings_data.json', JSON.stringify(outputData, null, 2));
  fs.writeFileSync('aftt_ratings_data.js', `window.BUNDLED_AFTT_RATINGS_DATA = ${JSON.stringify(outputData)};\n`);
  fs.writeFileSync('dist_web/aftt_ratings_data.json', JSON.stringify(outputData, null, 2));
  fs.writeFileSync('dist_web/aftt_ratings_data.js', `window.BUNDLED_AFTT_RATINGS_DATA = ${JSON.stringify(outputData)};\n`);
  if (fs.existsSync('android/app/src/main/assets')) {
    fs.writeFileSync('android/app/src/main/assets/aftt_ratings_data.json', JSON.stringify(outputData, null, 2));
    fs.writeFileSync('android/app/src/main/assets/aftt_ratings_data.js', `window.BUNDLED_AFTT_RATINGS_DATA = ${JSON.stringify(outputData)};\n`);
  }

  console.log('\n======================================================');
  console.log('✅ AFTT Ranglistenpunkte erfolgreich generiert!');
  console.log('======================================================');
  console.log('\nTop 10 Spieltagsgewinner-Übersicht:');
  for (const [w, winInfo] of Object.entries(weekWinners)) {
    console.log(`Spieltag ${w}: Gewinner: ${winInfo.winners.join(', ')} mit +${winInfo.maxGain} Pkt`);
  }
}

module.exports = { run };

if (require.main === module) {
  run().catch(console.error);
}
