// ==========================================================================
// TTC Astoria Kelmis - Vollautomatischer Cloud-Sync (AFTT zu Google Drive)
// Version 2026-12-12: fehlende Mannschaften (z.B. Damen) am aktuellen Spieltag ergänzen
// Version 2026-12-06: weeks_data.json, Gegner-Kader, Basispunkte + Turniere aus der AFTT-Fiche
// ==========================================================================

var CLUB_CODE = 'L296'; // TTC Astoria Kelmis

var RANKING_WEIGHT = {
  'A': 1,
  'B0': 2, 'B2': 3, 'B4': 4, 'B6': 5,
  'C0': 6, 'C2': 7, 'C4': 8, 'C6': 9,
  'D0': 10, 'D2': 11, 'D4': 12, 'D6': 13,
  'E0': 14, 'E2': 15, 'E4': 16, 'E6': 17,
  'NC': 18
};

function getWeight(rankStr) {
  if (!rankStr) return 18;
  var clean = rankStr.trim().toUpperCase();
  return RANKING_WEIGHT[clean] || 18;
}

// --------------------------------------------------------------------------
// 1. Web-App Schnittstelle (doGet): Liefert alle Daten an App & Netlify
// --------------------------------------------------------------------------
function doGet(e) {
  var type = (e && e.parameter && e.parameter.type) ? e.parameter.type : '';
  var weekParam = (e && e.parameter && e.parameter.week) ? e.parameter.week : '';

  var fileName = 'interclub_data.json';
  var isTextFormat = false;

  if (type === 'preview') {
    fileName = 'preview_data.json';
  } else if (type === 'tabellen' || (weekParam && !type)) {
    if (weekParam) {
      var wFiles = DriveApp.getFilesByName('weeks_data.json');
      if (wFiles.hasNext()) {
        try {
          var wJson = JSON.parse(wFiles.next().getBlob().getDataAsString());
          if (wJson && wJson[String(weekParam)]) {
            return ContentService.createTextOutput(JSON.stringify({
              club: "TTC Astoria Kelmis",
              clubCode: CLUB_CODE,
              week: parseInt(weekParam, 10),
              teams: wJson[String(weekParam)]
            })).setMimeType(ContentService.MimeType.JSON);
          }
        } catch (e) {}
      }
    }
    fileName = 'initial_data.json';
  } else if (type === 'weeks' || type === 'weeks_data') {
    fileName = 'weeks_data.json';
  } else if (type === 'reports' || type === 'match-reports') {
    fileName = 'match_reports.json';
  } else if (type === 'spielberichte' || type === 'text' || type === 'ai' || type === 'chatgpt') {
    fileName = 'spielberichte.txt';
    isTextFormat = true;
  } else if (type === 'aftt' || type === 'aftt-ratings') {
    fileName = 'aftt_ratings_data.json';
  } else if (type === 'interclub') {
    fileName = 'interclub_data.json';
  }

  var files = DriveApp.getFilesByName(fileName);
  if (files.hasNext()) {
    var content = files.next().getBlob().getDataAsString();
    return ContentService.createTextOutput(content)
      .setMimeType(isTextFormat ? ContentService.MimeType.TEXT : ContentService.MimeType.JSON);
  }

  // Fallback: Falls spielberichte.txt noch nicht existiert, aber match_reports.json da ist, on-the-fly generieren!
  if (isTextFormat) {
    var repFiles = DriveApp.getFilesByName('match_reports.json');
    if (repFiles.hasNext()) {
      try {
        var repJson = JSON.parse(repFiles.next().getBlob().getDataAsString());
        var genTxt = generateSpielberichteText(repJson);
        saveJsonFile('spielberichte.txt', genTxt);
        return ContentService.createTextOutput(genTxt).setMimeType(ContentService.MimeType.TEXT);
      } catch (e) {}
    }
  }

  return ContentService.createTextOutput(JSON.stringify({ error: 'Datei noch nicht in Drive: ' + fileName }))
    .setMimeType(ContentService.MimeType.JSON);
}

// --------------------------------------------------------------------------
// 2. Automatischer Update-Lauf (wird durch Zeit-Trigger ausgeführt)
// --------------------------------------------------------------------------
function updateAstoriaData() {
  Logger.log('Starte vollautomatische Aktualisierung für TTC Astoria Kelmis...');

  // 0. Vorab AFTT Ranglistenpunkte synchronisieren, damit diese garantiert sofort aktuell sind
  try {
    updateAfttRatingsGAS();
  } catch (afttErr) {
    Logger.log('Fehler beim vorzeitigen AFTT-Update: ' + afttErr.message);
  }

  // 1. Gespielte Spieltage und aktuelle Woche ermitteln
  var detectedCurrentWeek = 1;
  var weekRawSections = {};
  var matchReportIds = [];

  // Bereits gespeicherte Spieltage: künftige Spieltage (Spielplan) müssen nicht bei jedem Lauf neu geladen werden
  var existingWeekKeys = {};
  try {
    var ewFiles = DriveApp.getFilesByName('weeks_data.json');
    if (ewFiles.hasNext()) existingWeekKeys = JSON.parse(ewFiles.next().getBlob().getDataAsString()) || {};
  } catch (ewErr) { existingWeekKeys = {}; }

  for (var w = 1; w <= 22; w++) {
    if (w > detectedCurrentWeek + 2 && existingWeekKeys[String(w)]) continue;
    var payload = { 'indice': CLUB_CODE, 'semaine': w.toString() };
    var options = { 'method': 'post', 'payload': payload, 'muteHttpExceptions': true };

    try {
      var res = UrlFetchApp.fetch('https://data.aftt.be/interclubs/rankings.php', options);
      if (res.getResponseCode() !== 200) continue;
      var html = res.getContentText();
      if (!html || html.indexOf('Astoria') === -1) continue;

      var sections = html.split(/<div class="col-12 col-xl-6">|<div class="col-12 col-lg-6">|<div class="col-md-6">/).slice(1);
      if (sections.length > 0) {
        weekRawSections[w] = sections;
      }

      var hasFinishedMatch = false;
      for (var s = 0; s < sections.length; s++) {
        var sec = sections[s];
        var isDamenSec = sec.toLowerCase().indexOf('dame') !== -1 || sec.toLowerCase().indexOf('femme') !== -1;
        var footer = sec.match(/<div class="card-footer[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/i);
        if (footer) {
          var rows = footer[1].match(/<tr>([\s\S]*?)<\/tr>/gi) || [];
          for (var r = 0; r < rows.length; r++) {
            var rowHtml = rows[r];
            if (rowHtml.toLowerCase().indexOf('astoria') !== -1) {
              var scoreM = rowHtml.match(/<td class="fw-bold">([\s\S]*?)(?:<!--|<\/td>)/i);
              var score = scoreM ? scoreM[1].replace(/<[^>]*>/g, '').trim() : '-';
              var idM = rowHtml.match(/name="match_id"\s*value="(\d+)"/i);
              var matchId = idM ? idM[1] : null;

              if (score && score !== '-') {
                hasFinishedMatch = true;
                if (matchId) {
                  matchReportIds.push({ week: w, matchId: matchId, isDamen: isDamenSec, score: score });
                }
              }
            }
          }
        }
      }

      if (hasFinishedMatch && w > detectedCurrentWeek) {
        detectedCurrentWeek = w;
      }
      // Kein vorzeitiger Abbruch mehr: fehlende Spieltage werden geladen, damit weeks_data.json
      // (Ergebnisse vergangener Spieltage + Spielplan der kommenden) vollständig ist.

      Utilities.sleep(300);
    } catch (e) {
      Logger.log('Fehler bei Spieltag ' + w + ': ' + e.message);
    }
  }

  Logger.log('Aktueller Spieltag erkannt: ' + detectedCurrentWeek);

  // 2. Tabellen & Ergebnisse für aktuellen Spieltag parsen (initial_data.json)
  var parsedTeams = parseWeekSectionsGAS(weekRawSections[detectedCurrentWeek] || [], detectedCurrentWeek);
  fillMissingTeamsGAS(parsedTeams, weekRawSections, detectedCurrentWeek, existingWeekKeys);

  var initialData = {
    club: "TTC Astoria Kelmis",
    clubCode: CLUB_CODE,
    week: detectedCurrentWeek,
    lastUpdated: new Date().toISOString(),
    teams: parsedTeams
  };
  saveJsonFile('initial_data.json', JSON.stringify(initialData, null, 2));
  Logger.log('initial_data.json erfolgreich gespeichert!');

  // 2b. Alle Spieltage (Tabelle + Begegnungen) in weeks_data.json speichern
  var weeksMap = {};
  try {
    weeksMap = saveWeeksDataGAS(weekRawSections, detectedCurrentWeek, parsedTeams);
  } catch (wErr) {
    Logger.log('Fehler beim Speichern von weeks_data.json: ' + wErr.message);
  }

  // 3. Spielberichte auswerten (match_reports.json) - mit Cache für bereits geladene Berichte
  var existingReportsMap = {};
  var existingRepFiles = DriveApp.getFilesByName('match_reports.json');
  if (existingRepFiles.hasNext()) {
    try {
      var exJson = JSON.parse(existingRepFiles.next().getBlob().getDataAsString());
      for (var ew in exJson) {
        var ewList = exJson[ew] || [];
        for (var er = 0; er < ewList.length; er++) {
          var repItem = ewList[er];
          // Nur cachen, wenn Spiele und Satzdetails bereits vollständig enthalten sind
          if (repItem && repItem.matchId && repItem.games && repItem.games.length > 0 && repItem.games[0].setDetails) {
            existingReportsMap[repItem.matchId] = repItem;
          }
        }
      }
    } catch (e) {}
  }

  var allMatchReports = {};
  var playersMapClassic = {};
  var playersMapDiff = {};

  for (var i = 0; i < matchReportIds.length; i++) {
    var mrItem = matchReportIds[i];
    var cachedRep = existingReportsMap[mrItem.matchId];

    // Wenn Bericht aus einer früheren Woche bereits komplett im Drive liegt, direkt wiederverwenden (spart enorm Zeit!)
    if (cachedRep && mrItem.week < detectedCurrentWeek) {
      var isCachedDamen = mrItem.isDamen ||
                          cachedRep.teamLetter === 'Damen' ||
                          (cachedRep.division && (cachedRep.division.toLowerCase().indexOf('dame') !== -1 || cachedRep.division.toLowerCase().indexOf('femme') !== -1)) ||
                          (cachedRep.astoriaTeam && cachedRep.astoriaTeam.toLowerCase().indexOf('damen') !== -1) ||
                          (cachedRep.games && cachedRep.games.length === 10);
      if (isCachedDamen) {
        cachedRep.teamLetter = 'Damen';
        cachedRep.astoriaTeam = 'Astoria Damen';
      }
      if (!allMatchReports[mrItem.week]) allMatchReports[mrItem.week] = [];
      allMatchReports[mrItem.week].push(cachedRep);
      if (!isCachedDamen && cachedRep.games) {
        for (var cg = 0; cg < cachedRep.games.length; cg++) {
          var gObj = cachedRep.games[cg];
          var hS = gObj.homeSets || 0;
          var aS = gObj.awaySets || 0;
          // Kampflose / nicht gespielte Einzel (0-0 / — - —) und Doppel ("INCONNU") nicht für Interclubpunkte werten!
          if ((hS === 0 && aS === 0) || gObj.setsScore === '0 - 0' || gObj.setsScore === '— - —' || gObj.winner === 'draw' || gObj.winner === 'unplayed') continue;
          var isAstHome = cachedRep.isHome;
          var astP = isAstHome ? gObj.homePlayer : gObj.awayPlayer;
          var astR = isAstHome ? gObj.homeRanking : gObj.awayRanking;
          var oppR = isAstHome ? gObj.awayRanking : gObj.homeRanking;
          if (!astP || astP === 'INCONNU') continue;
          var aWon = isAstHome ? (hS > aS) : (aS > hS);
          recordInterclubMatch(playersMapClassic, playersMapDiff, astP, astR, cachedRep.astoriaTeam, oppR, aWon, mrItem.week);
        }
      }
      continue;
    }

    try {
      var mOptions = {
        'method': 'post',
        'payload': { 'match_id': mrItem.matchId },
        'muteHttpExceptions': true
      };
      var mRes = UrlFetchApp.fetch('https://data.aftt.be/interclubs/match.php', mOptions);
      if (mRes.getResponseCode() !== 200) continue;
      var mHtml = mRes.getContentText();

      parseSingleMatchReport(mHtml, mrItem.week, mrItem.matchId, mrItem.isDamen, mrItem.score, allMatchReports, playersMapClassic, playersMapDiff);
      Utilities.sleep(400);
    } catch (err) {
      Logger.log('Fehler bei Match ' + mrItem.matchId + ': ' + err.message);
    }
  }

  saveJsonFile('match_reports.json', JSON.stringify(allMatchReports, null, 2));
  Logger.log('match_reports.json erfolgreich gespeichert!');

  // Erstelle auch formatierte spielberichte.txt für ChatGPT / KI direkt in Google Drive
  var txtContent = generateSpielberichteText(allMatchReports);
  saveJsonFile('spielberichte.txt', txtContent);
  Logger.log('spielberichte.txt erfolgreich in Google Drive generiert!');

  // 4. Interclub-Punkte (Klassisch & Differenz) speichern
  saveInterclubData(playersMapClassic, playersMapDiff, detectedCurrentWeek);

  // 5. Vorschau-Daten (preview_data.json) automatisch auf nächsten Spieltag aktualisieren
  try {
    updatePreviewDataGAS(detectedCurrentWeek, parsedTeams, weekRawSections, weeksMap);
  } catch (prevErr) {
    Logger.log('Fehler beim Vorschau-Update: ' + prevErr.message);
  }

  // 6. AFTT Ranglistenpunkte & Spieltagsbester aktualisieren (aftt_ratings_data.json)
  try {
    updateAfttRatingsGAS();
  } catch (afttErr) {
    Logger.log('Fehler beim AFTT-Ranglisten-Update: ' + afttErr.message);
  }

  Logger.log('🎉 Vollautomatische Aktualisierung erfolgreich beendet!');
}

function parseWeekSectionsGAS(sections, week) {
  var currentSections = sections || [];
  var parsedTeams = [];

  for (var idx = 0; idx < currentSections.length; idx++) {
    var cSec = currentSections[idx];
    var hMatch = cSec.match(/<div class="card-header[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    var divName = hMatch ? hMatch[1].replace(/<[^>]*>/g, '').trim() : '';
    var isDamenDiv = divName.toLowerCase().indexOf('dame') !== -1 || divName.toLowerCase().indexOf('femme') !== -1;

    // Standings parsen
    var tbodyM = cSec.match(/<tbody>([\s\S]*?)<\/tbody>/i);
    var standings = [];
    if (tbodyM) {
      var sRows = tbodyM[1].split('</tr>');
      for (var sr = 0; sr < sRows.length; sr++) {
        var sRow = sRows[sr];
        if (!sRow.trim()) continue;
        var cols = [];
        var colMatches = sRow.match(/<td[^>]*>([\s\S]*?)<\/td>/gi) || [];
        for (var c = 0; c < colMatches.length; c++) {
          cols.push(colMatches[c].replace(/<[^>]*>/g, '').trim());
        }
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
            isAstoria: cols[1].toLowerCase().indexOf('astoria') !== -1
          });
        }
      }
    }

    // Matches parsen
    var fMatch = cSec.match(/<div class="card-footer[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/i);
    var matches = [];
    if (fMatch) {
      var mRows = fMatch[1].match(/<tr>([\s\S]*?)<\/tr>/gi) || [];
      for (var mr = 0; mr < mRows.length; mr++) {
        var mRow = mRows[mr];
        if (!mRow.trim()) continue;
        var mCols = [];
        var mcMatches = mRow.match(/<td[^>]*>([\s\S]*?)<\/td>/gi) || [];
        for (var mc = 0; mc < mcMatches.length; mc++) {
          mCols.push(mcMatches[mc].replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, '').trim());
        }
        var midM = mRow.match(/name="match_id"\s*value="(\d+)"/i);
        if (mCols.length >= 3) {
          matches.push({
            home: mCols[0],
            score: mCols[1],
            away: mCols[2],
            isAstoriaMatch: mCols[0].toLowerCase().indexOf('astoria') !== -1 || mCols[2].toLowerCase().indexOf('astoria') !== -1,
            matchId: midM ? midM[1] : undefined
          });
        }
      }
    }

    var letter = '';
    var astoriaStand = null;
    for (var st = 0; st < standings.length; st++) {
      if (standings[st].isAstoria) {
        astoriaStand = standings[st];
        var lm = astoriaStand.team.match(/Astoria.*?\b([A-F])\b/i);
        if (lm) letter = lm[1].toUpperCase();
        break;
      }
    }
    if (isDamenDiv) letter = 'Damen';

    parsedTeams.push({
      letter: letter,
      category: isDamenDiv ? 'damen' : 'herren',
      buttonTitle: isDamenDiv ? 'Tabelle Astoria Damen' : ('Tabelle Astoria ' + letter),
      division: divName,
      teamFullName: isDamenDiv ? 'TTC Astoria Damen' : ('TTC Astoria ' + letter),
      astoriaStanding: astoriaStand,
      week: week,
      standings: standings,
      matches: matches
    });
  }

  var letterOrder = { 'A': 1, 'B': 2, 'C': 3, 'D': 4, 'E': 5, 'F': 6, 'Damen': 7 };
  parsedTeams.sort(function(a, b) {
    return (letterOrder[a.letter] || 99) - (letterOrder[b.letter] || 99);
  });
  return parsedTeams;
}

// Fehlt eine Mannschaft am aktuellen Spieltag (z.B. Damen, deren Division an diesem Spieltag nicht spielt),
// wird sie aus dem nächstgelegenen Spieltag übernommen, damit sie in Tabellen und Vorschau nicht verschwindet.
function fillMissingTeamsGAS(teams, weekRawSections, week, existingWeeks) {
  var letters = ['A', 'B', 'C', 'D', 'E', 'F', 'Damen'];
  var order = { 'A': 1, 'B': 2, 'C': 3, 'D': 4, 'E': 5, 'F': 6, 'Damen': 7 };
  var changed = false;
  for (var li = 0; li < letters.length; li++) {
    var letter = letters[li];
    var present = false;
    for (var t = 0; t < teams.length; t++) if (teams[t].letter === letter) present = true;
    if (present) continue;
    var found = null;
    for (var d = 1; d <= 21 && !found; d++) {
      var cands = [week - d, week + d];
      for (var c = 0; c < cands.length && !found; c++) {
        var w = cands[c];
        if (w < 1 || w > 22) continue;
        var list = weekRawSections[w] ? parseWeekSectionsGAS(weekRawSections[w], w) : (existingWeeks && existingWeeks[String(w)]) || [];
        for (var k = 0; k < list.length; k++) {
          if (list[k].letter === letter && list[k].standings && list[k].standings.length > 0) { found = list[k]; break; }
        }
      }
    }
    if (found) {
      var copy = JSON.parse(JSON.stringify(found));
      copy.filledFromWeek = copy.week;
      copy.week = week;
      copy.matches = [];
      teams.push(copy);
      changed = true;
    }
  }
  if (changed) teams.sort(function(a, b) { return (order[a.letter] || 99) - (order[b.letter] || 99); });
  return teams;
}

// --------------------------------------------------------------------------
// Spieltage 1-22 komplett speichern (weeks_data.json)
// --------------------------------------------------------------------------
function saveWeeksDataGAS(weekRawSections, currentWeek, currentTeams) {
  var weeksMap = {};
  var exFiles = DriveApp.getFilesByName('weeks_data.json');
  if (exFiles.hasNext()) {
    try { weeksMap = JSON.parse(exFiles.next().getBlob().getDataAsString()) || {}; } catch (e) { weeksMap = {}; }
  }
  for (var w = 1; w <= 22; w++) {
    var secs = weekRawSections[w];
    if (!secs || secs.length === 0) continue;
    var teams = (w === currentWeek && currentTeams && currentTeams.length) ? currentTeams : parseWeekSectionsGAS(secs, w);
    if (teams && teams.length > 0) weeksMap[String(w)] = teams;
  }
  saveJsonFile('weeks_data.json', JSON.stringify(weeksMap));
  Logger.log('weeks_data.json erfolgreich gespeichert!');
  return weeksMap;
}

// --------------------------------------------------------------------------
// Gegner-Kader: Einsätze, Einzel und Siege jedes gegnerischen Spielers für sein Team
// --------------------------------------------------------------------------
// Vereinskürzel der Gegner (für die aktuellen AFTT-Punkte). Neue Vereine hier ergänzen.
var TEAM_CLUB_CODES = {"Angleur": "L401", "Ans": "L098", "Astrid": "L119", "Aubel": "L344", "Beyne": "L384", "Borlez": "L205", "CTT A.h.v": "L266", "D. Membach": "L368", "Dinez": "Lx076", "Dolhain": "L002", "Don Bosco": "H307", "Donald": "L170", "Elsenborn": "L348", "Emael": "L377", "Ermitage": "L355", "Eupen": "L272", "Ferrieres": "L404", "Herve": "L066", "Hyon - Cuesmes": "H254", "Jalhay": "L326", "Kttc Recht-St.vith": "L318", "Logis Auderghem": "BBW165", "Malmedy": "L337", "Malonne": "N104", "Mickey": "N025", "Minerois": "L323", "Montzen": "L284", "Morlanwelz": "H451", "Ninane": "L351", "Oupeye": "L316", "Ozanam": "L125", "Pingouin": "L389", "Piranha": "BBW319", "Plein Vent": "L179", "R. Montegnee": "L370", "Robertville": "L313", "Sarolay": "L338", "Stavelot": "L328", "Theux": "L184", "Tiege": "L264", "Ts Retinne": "L396", "Vedrinamur": "N051", "Vise": "L043", "Welkenraedt": "L274"};

// AFTT sperrt zu viele schnelle Abrufe. Deshalb pro Lauf nur begrenzt neue Spielberichte laden (mit Pause);
// bereits gelesene Berichte liegen im Cache. Beim ersten Mal ist der Gegner-Kader nach 2-3 Läufen komplett.
var OPP_MAX_NEW_SHEETS_PER_RUN = 40;
var OPP_FETCH_PAUSE_MS = 1500;
var OPP_MAX_CLUB_REFRESH_PER_RUN = 8;

// Eigener, kurzer Lauf nur für die Gegner-Kader (stündlicher Trigger, siehe setupOpponentTrigger).
// Lädt jeweils bis zu 40 weitere Spielberichte nach, bis alle Gegner vollständig sind.
function updateOpponentDataGAS() {
  var weeksMap = {};
  var wf = DriveApp.getFilesByName('weeks_data.json');
  if (wf.hasNext()) {
    try { weeksMap = JSON.parse(wf.next().getBlob().getDataAsString()) || {}; } catch (e) { weeksMap = {}; }
  }
  var pf = DriveApp.getFilesByName('preview_data.json');
  if (!pf.hasNext() || Object.keys(weeksMap).length === 0) {
    Logger.log('Noch keine weeks_data.json/preview_data.json - bitte zuerst updateAstoriaData ausführen.');
    return;
  }
  var pData = JSON.parse(pf.next().getBlob().getDataAsString());
  var currentWeek = pData.currentWeek || 1;
  var nextWeek = pData.nextWeek || (currentWeek + 1);
  var freshOpp = updateOpponentRostersGAS(weeksMap, currentWeek, nextWeek);
  if (!pData.opponents) pData.opponents = {};
  for (var k in freshOpp) pData.opponents[k] = chooseOpponentListGAS(pData.opponents[k], freshOpp[k]);
  for (var letter in (pData.previews || {})) {
    var pv = pData.previews[letter];
    if (pv && pv.opponent && pData.opponents[pv.opponent]) pv.players = pData.opponents[pv.opponent];
  }
  pData.opponentsUpdated = new Date().toISOString();
  saveJsonFile('preview_data.json', JSON.stringify(pData, null, 2));
  Logger.log('Gegner-Kader aktualisiert.');
}

// Neue (noch unvollständige) Auswertung nur übernehmen, wenn sie mindestens so viele Einsätze umfasst wie die bisherige
function chooseOpponentListGAS(oldList, newList) {
  if (!oldList || oldList.length === 0) return newList;
  if (!newList || newList.length === 0) return oldList;
  var sum = function(l) { var t = 0; for (var i = 0; i < l.length; i++) t += l[i].appearances || 0; return t; };
  var complete = newList[0] && newList[0].teamMatchesPlayed && newList[0].teamMatchesCovered >= newList[0].teamMatchesPlayed;
  return (complete || sum(newList) >= sum(oldList)) ? newList : oldList;
}

// Einmal von Hand ausführen: legt den stündlichen Trigger für updateOpponentDataGAS an.
function setupOpponentTrigger() {
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'updateOpponentDataGAS') {
      Logger.log('Trigger existiert bereits.');
      return;
    }
  }
  ScriptApp.newTrigger('updateOpponentDataGAS').timeBased().everyHours(1).create();
  Logger.log('Stündlicher Trigger für updateOpponentDataGAS angelegt.');
}

function normNameKeyGAS(name) {
  return String(name || '').toUpperCase()
    .replace(/[ÀÁÂÃÄÅ]/g, 'A').replace(/[ÈÉÊË]/g, 'E').replace(/[ÌÍÎÏ]/g, 'I').replace(/[ÒÓÔÕÖ]/g, 'O').replace(/[ÙÚÛÜ]/g, 'U').replace(/Ç/g, 'C')
    .replace(/[^A-Z0-9\s]/g, ' ').split(/\s+/).filter(function(x) { return x; }).sort().join(' ');
}

function clubBaseNameGAS(teamName) {
  return String(teamName || '').trim().replace(/\s+[A-Z]$/i, '');
}

function parseOpponentSheetGAS(html) {
  var tables = html.match(/<table[^>]*>([\s\S]*?)<\/table>/gi) || [];
  if (tables.length < 3) return null;
  var hp = parseRosterTable(tables[0]);
  var ap = parseRosterTable(tables[1]);
  var hGames = {}, aGames = {};
  var rows = tables[2].match(/<tr[^>]*>([\s\S]*?)<\/tr>/gi) || [];
  for (var r = 0; r < rows.length; r++) {
    var cols = rows[r].match(/<td[^>]*>([\s\S]*?)<\/td>/gi) || [];
    if (cols.length < 4) continue;
    var hRaw = cols[1].replace(/<[^>]*>/g, '').trim();
    var sRaw = cols[2].replace(/<[^>]*>/g, '').trim();
    var aRaw = cols[3].replace(/<[^>]*>/g, '').trim();
    if (hRaw.indexOf('/') !== -1 || aRaw.indexOf('/') !== -1) continue; // Doppel
    var sm = sRaw.match(/(\d+)\s*-\s*(\d+)/);
    if (!sm || (parseInt(sm[1], 10) === 0 && parseInt(sm[2], 10) === 0)) continue; // nicht gespielt
    var hn = (hRaw.match(/^(.*?)\s*\(/) || [null, hRaw])[1].trim().toUpperCase();
    var an = (aRaw.match(/^(.*?)\s*\(/) || [null, aRaw])[1].trim().toUpperCase();
    if (hn && hn !== 'INCONNU') hGames[hn] = (hGames[hn] || 0) + 1;
    if (an && an !== 'INCONNU') aGames[an] = (aGames[an] || 0) + 1;
  }
  return { hp: hp, ap: ap, hg: hGames, ag: aGames };
}

function fetchClubPointsGAS(clubCode) {
  var map = {};
  try {
    var res = UrlFetchApp.fetch('https://data.aftt.be/ranking/clubs.php?indice=' + encodeURIComponent(clubCode), { 'muteHttpExceptions': true });
    if (res.getResponseCode() !== 200) return map;
    var rows = res.getContentText().match(/<tr data-listing-row[\s\S]*?<\/tr>/gi) || [];
    for (var i = 0; i < rows.length; i++) {
      var cm = rows[i].match(/<td[^>]*>([\s\S]*?)<\/td>/gi) || [];
      var cols = [];
      for (var c = 0; c < cm.length; c++) cols.push(cm[c].replace(/<[^>]*>/g, '').trim());
      if (cols.length < 6) continue;
      var nm = cols[1].replace(/Licence\s*\d+/i, '').trim();
      map[normNameKeyGAS(nm)] = { pts: cols[5], ptsNum: parseFloat(cols[5].replace(/\s+/g, '').replace(',', '.')) || 0, ranking: cleanRankingGAS(cols[2]) };
    }
  } catch (e) {
    Logger.log('Club-Punkte ' + clubCode + ' nicht lesbar: ' + e.message);
  }
  return map;
}

function updateOpponentRostersGAS(weeksMap, currentWeek, nextWeek) {
  // 1. Alle gespielten Begegnungen in den Astoria-Divisionen sammeln
  var allMatches = []; // {week, matchId, home, away, isDamen}
  var nextOpps = {};
  for (var wk in weeksMap) {
    var w = parseInt(wk, 10);
    var teams = weeksMap[wk] || [];
    for (var t = 0; t < teams.length; t++) {
      var tm = teams[t];
      var isDamen = tm.letter === 'Damen';
      var ms = tm.matches || [];
      for (var m = 0; m < ms.length; m++) {
        var mt = ms[m];
        if (w === nextWeek && mt.isAstoriaMatch) {
          var isH = mt.home.toLowerCase().indexOf('astoria') !== -1;
          nextOpps[isH ? mt.away : mt.home] = true;
        }
        if (w > currentWeek || !mt.matchId || !mt.score || mt.score === '-') continue;
        allMatches.push({ week: w, matchId: mt.matchId, home: mt.home, away: mt.away, isDamen: isDamen });
      }
    }
  }

  // 2. Cache der bereits gelesenen Spielberichte laden
  var cache = {};
  var cFiles = DriveApp.getFilesByName('opponent_match_cache.json');
  if (cFiles.hasNext()) {
    try { cache = JSON.parse(cFiles.next().getBlob().getDataAsString()) || {}; } catch (e) { cache = {}; }
  }
  // Eigene Spielberichte (Astoria-Begegnungen) liegen schon in match_reports.json: direkt mitverwenden
  try {
    var mrFiles = DriveApp.getFilesByName('match_reports.json');
    if (mrFiles.hasNext()) {
      var mrJson = JSON.parse(mrFiles.next().getBlob().getDataAsString()) || {};
      for (var mrw in mrJson) {
        var mrList = mrJson[mrw] || [];
        for (var mri = 0; mri < mrList.length; mri++) {
          var rep0 = mrList[mri];
          if (!rep0 || !rep0.matchId || cache[rep0.matchId] || !rep0.homePlayers || !rep0.awayPlayers) continue;
          var hg0 = {}, ag0 = {};
          var gms = rep0.games || [];
          for (var gi = 0; gi < gms.length; gi++) {
            var gg = gms[gi];
            if (!gg || (!gg.homeSets && !gg.awaySets)) continue;
            if ((gg.homePlayer || '').indexOf('/') !== -1 || (gg.awayPlayer || '').indexOf('/') !== -1) continue;
            if (gg.homePlayer && gg.homePlayer !== 'INCONNU') hg0[gg.homePlayer] = (hg0[gg.homePlayer] || 0) + 1;
            if (gg.awayPlayer && gg.awayPlayer !== 'INCONNU') ag0[gg.awayPlayer] = (ag0[gg.awayPlayer] || 0) + 1;
          }
          cache[rep0.matchId] = { hp: rep0.homePlayers, ap: rep0.awayPlayers, hg: hg0, ag: ag0 };
        }
      }
    }
  } catch (mrErr) {}

  // 3. Fehlende Spielberichte nachladen (zuerst die der nächsten Gegner)
  allMatches.sort(function(a, b) {
    var pa = (nextOpps[a.home] || nextOpps[a.away]) ? 0 : 1;
    var pb = (nextOpps[b.home] || nextOpps[b.away]) ? 0 : 1;
    return pa - pb || b.week - a.week;
  });
  var fetched = 0;
  for (var i = 0; i < allMatches.length && fetched < OPP_MAX_NEW_SHEETS_PER_RUN; i++) {
    var am = allMatches[i];
    if (cache[am.matchId]) continue;
    try {
      var res = UrlFetchApp.fetch('https://data.aftt.be/interclubs/match.php', { 'method': 'post', 'payload': { 'match_id': am.matchId }, 'muteHttpExceptions': true });
      fetched++;
      if (res.getResponseCode() !== 200) continue;
      var sheetHtml = res.getContentText();
      if (/t[ée]l[ée]chargements automatiques/i.test(sheetHtml)) {
        Logger.log('AFTT hat weitere Abrufe vorübergehend gesperrt - Rest beim nächsten Lauf.');
        break;
      }
      var parsed = parseOpponentSheetGAS(sheetHtml);
      if (parsed && (parsed.hp.length > 0 || parsed.ap.length > 0)) cache[am.matchId] = parsed;
      Utilities.sleep(OPP_FETCH_PAUSE_MS);
    } catch (e) {
      Logger.log('Gegner-Spielbericht ' + am.matchId + ' nicht lesbar: ' + e.message);
    }
  }
  saveJsonFile('opponent_match_cache.json', JSON.stringify(cache));
  Logger.log('Gegner-Spielberichte: ' + fetched + ' neu geladen, ' + Object.keys(cache).length + ' im Cache');

  // 4. Pro Team aggregieren
  var coverage = {}; // teamName -> {covered, played}
  for (var cv = 0; cv < allMatches.length; cv++) {
    var cm0 = allMatches[cv];
    var sides0 = [cm0.home, cm0.away];
    for (var s0 = 0; s0 < 2; s0++) {
      if (!coverage[sides0[s0]]) coverage[sides0[s0]] = { covered: 0, played: 0 };
      coverage[sides0[s0]].played++;
      if (cache[cm0.matchId]) coverage[sides0[s0]].covered++;
    }
  }
  var agg = {}; // teamName -> playerName -> stats
  var lastWeekSeen = {};
  for (var j = 0; j < allMatches.length; j++) {
    var mm = allMatches[j];
    var sheet = cache[mm.matchId];
    if (!sheet) continue;
    var sides = [[mm.home, sheet.hp, sheet.hg], [mm.away, sheet.ap, sheet.ag]];
    for (var sd = 0; sd < 2; sd++) {
      var teamName = sides[sd][0];
      if (teamName.toLowerCase().indexOf('astoria') !== -1) continue;
      if (!agg[teamName]) agg[teamName] = {};
      var roster = sides[sd][1] || [];
      var gamesMap = sides[sd][2] || {};
      for (var rp = 0; rp < roster.length; rp++) {
        var pl = roster[rp];
        if (!pl.name || pl.name === 'INCONNU' || pl.name.indexOf('/') !== -1) continue;
        var st = agg[teamName][pl.name] || { name: pl.name, ranking: pl.ranking, appearances: 0, totalMatches: 0, wins: 0 };
        st.appearances++;
        st.totalMatches += gamesMap[pl.name] !== undefined ? gamesMap[pl.name] : (mm.isDamen ? 3 : 4);
        st.wins += pl.wins || 0;
        var key = teamName + '|' + pl.name;
        if (!lastWeekSeen[key] || mm.week >= lastWeekSeen[key]) { st.ranking = pl.ranking || st.ranking; lastWeekSeen[key] = mm.week; }
        agg[teamName][pl.name] = st;
      }
    }
  }

  // 5. Aktuelle AFTT-Punkte für die nächsten Gegner holen
  // AFTT-Punkte aller Gegnervereine (Zwischenspeicher in Drive): nächste Gegner immer frisch,
  // dazu pro Lauf einige der am längsten nicht aktualisierten Vereine
  var clubCache = {};
  var ccFiles = DriveApp.getFilesByName('club_points_cache.json');
  if (ccFiles.hasNext()) {
    try { clubCache = JSON.parse(ccFiles.next().getBlob().getDataAsString()) || {}; } catch (e) { clubCache = {}; }
  }
  var nowMs = new Date().getTime();
  var neededCodes = {};
  for (var tn in agg) {
    var tc = TEAM_CLUB_CODES[clubBaseNameGAS(tn)];
    if (tc) neededCodes[tc] = true;
  }
  var refreshList = [];
  for (var opp in nextOpps) {
    var code = TEAM_CLUB_CODES[clubBaseNameGAS(opp)];
    if (code && refreshList.indexOf(code) === -1) refreshList.push(code);
  }
  var stale = [];
  for (var nc in neededCodes) {
    if (refreshList.indexOf(nc) !== -1) continue;
    var age = clubCache[nc] ? nowMs - (clubCache[nc].updated || 0) : Infinity;
    if (age > 3 * 24 * 3600 * 1000) stale.push({ code: nc, age: age });
  }
  stale.sort(function(a, b) { return b.age - a.age; });
  for (var si = 0; si < stale.length && si < OPP_MAX_CLUB_REFRESH_PER_RUN; si++) refreshList.push(stale[si].code);
  for (var ri = 0; ri < refreshList.length; ri++) {
    var fresh = fetchClubPointsGAS(refreshList[ri]);
    if (Object.keys(fresh).length > 0) clubCache[refreshList[ri]] = { updated: nowMs, map: fresh };
    Utilities.sleep(OPP_FETCH_PAUSE_MS);
  }
  saveJsonFile('club_points_cache.json', JSON.stringify(clubCache));
  var clubPts = {};
  for (var cc in clubCache) clubPts[cc] = clubCache[cc].map || {};

  var out = {};
  for (var team in agg) {
    var code2 = TEAM_CLUB_CODES[clubBaseNameGAS(team)];
    var ptsMap = code2 ? clubPts[code2] : null;
    var list = [];
    for (var pn in agg[team]) {
      var s = agg[team][pn];
      var pInfo = ptsMap ? ptsMap[normNameKeyGAS(pn)] : null;
      var pct = s.totalMatches > 0 ? Math.round(s.wins / s.totalMatches * 100) : 0;
      list.push({
        name: s.name,
        ranking: (pInfo && pInfo.ranking) || s.ranking || 'NC',
        rankingPoints: pInfo ? pInfo.pts : '-',
        rankingPointsNum: pInfo ? pInfo.ptsNum : 0,
        appearances: s.appearances,
        totalMatches: s.totalMatches,
        wins: s.wins,
        winRate: s.wins + '/' + s.totalMatches,
        percentage: pct + '%'
      });
    }
    list.sort(function(a, b) { return b.appearances - a.appearances || b.wins - a.wins; });
    if (list.length > 0 && coverage[team]) {
      list[0].teamMatchesCovered = coverage[team].covered;
      list[0].teamMatchesPlayed = coverage[team].played;
    }
    out[team] = list;
  }
  return out;
}

function findStandingGAS(currentTeams, letter, oppShort) {
  if (!currentTeams || !oppShort) return null;
  var team = null;
  for (var i = 0; i < currentTeams.length; i++) if (currentTeams[i].letter === letter) team = currentTeams[i];
  if (!team || !team.standings) return null;
  var lm = oppShort.trim().match(/\s+([A-Z])$/i);
  var oLetter = lm ? lm[1].toUpperCase() : '';
  var base = clubBaseNameGAS(oppShort).toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!base) return null;
  for (var s = 0; s < team.standings.length; s++) {
    var st = team.standings[s];
    var sName = st.team.trim();
    var sl = sName.match(/\s+([A-Z])$/i);
    if (oLetter && sl && sl[1].toUpperCase() !== oLetter) continue;
    if (sName.toLowerCase().replace(/[^a-z0-9]/g, '').indexOf(base) !== -1) return st;
  }
  return null;
}
function updatePreviewDataGAS(currentWeek, currentTeams, weekRawSections, weeksMap) {
  var nextWeek = currentWeek + 1;
  var prevFiles = DriveApp.getFilesByName('preview_data.json');
  var pData = { currentWeek: currentWeek, nextWeek: nextWeek, previews: {}, opponents: {} };
  if (prevFiles.hasNext()) {
    try {
      pData = JSON.parse(prevFiles.next().getBlob().getDataAsString());
    } catch (e) {}
  }

  pData.currentWeek = currentWeek;
  pData.nextWeek = nextWeek;
  pData.lastUpdated = new Date().toISOString();
  if (!pData.previews) pData.previews = {};
  if (!pData.opponents) pData.opponents = {};

  // Gegner-Kader aus den Spielberichten aller Gegner neu berechnen (Einsätze & Siege für ihr Team)
  try {
    var freshOpp = updateOpponentRostersGAS(weeksMap || {}, currentWeek, nextWeek);
    for (var oKey in freshOpp) {
      var oldList = pData.opponents[oKey] || [];
      var newList = freshOpp[oKey];
      // Bekannte Punkte behalten, falls für diesen Gegner diesmal keine Vereinsliste geladen wurde
      for (var nl = 0; nl < newList.length; nl++) {
        if (newList[nl].rankingPoints !== '-') continue;
        for (var ol = 0; ol < oldList.length; ol++) {
          if (oldList[ol].name === newList[nl].name && oldList[ol].rankingPoints && oldList[ol].rankingPoints !== '-') {
            newList[nl].rankingPoints = oldList[ol].rankingPoints;
            newList[nl].rankingPointsNum = oldList[ol].rankingPointsNum || 0;
          }
        }
      }
      pData.opponents[oKey] = chooseOpponentListGAS(oldList, newList);
    }
  } catch (oppErr) {
    Logger.log('Fehler beim Gegner-Kader-Update: ' + oppErr.message);
  }

  var nextSections = weekRawSections[nextWeek] || [];
  if (nextSections.length === 0 && nextWeek <= 22) {
    try {
      var res = UrlFetchApp.fetch('https://data.aftt.be/interclubs/rankings.php', {
        'method': 'post',
        'payload': { 'indice': CLUB_CODE, 'semaine': nextWeek.toString() },
        'muteHttpExceptions': true
      });
      if (res.getResponseCode() === 200) {
        var html = res.getContentText();
        nextSections = html.split(/<div class="col-12 col-xl-6">|<div class="col-12 col-lg-6">|<div class="col-md-6">/).slice(1);
      }
    } catch (e) {}
  }

  for (var i = 0; i < nextSections.length; i++) {
    var sec = nextSections[i];
    var hMatch = sec.match(/<div class="card-header[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    var divName = hMatch ? hMatch[1].replace(/<[^>]*>/g, '').trim() : '';
    var isDamenDiv = divName.toLowerCase().indexOf('dame') !== -1 || divName.toLowerCase().indexOf('femme') !== -1;

    var fMatch = sec.match(/<div class="card-footer[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/i);
    if (!fMatch) continue;
    var mRows = fMatch[1].match(/<tr>([\s\S]*?)<\/tr>/gi) || [];

    for (var mr = 0; mr < mRows.length; mr++) {
      var mRow = mRows[mr];
      if (mRow.toLowerCase().indexOf('astoria') === -1) continue;
      var mcMatches = mRow.match(/<td[^>]*>([\s\S]*?)<\/td>/gi) || [];
      if (mcMatches.length < 3) continue;
      var home = mcMatches[0].replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, '').trim();
      var away = mcMatches[2].replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, '').trim();
      var isHome = home.toLowerCase().indexOf('astoria') !== -1;
      var astTeam = isHome ? home : away;
      var oppShort = isHome ? away : home;

      var letter = '';
      if (isDamenDiv) {
        letter = 'Damen';
      } else {
        var lm = astTeam.match(/Astoria.*?\b([A-F])\b/i);
        if (lm) letter = lm[1].toUpperCase();
      }
      if (!letter) continue;

      var existingP = pData.previews[letter] || {};
      var oppPlayers = (pData.opponents && pData.opponents[oppShort]) ? pData.opponents[oppShort] : (existingP.players || []);

      pData.previews[letter] = {
        teamLetter: letter,
        astoriaTeam: letter === 'Damen' ? 'Astoria Damen' : ('Astoria ' + letter),
        division: divName,
        nextWeek: nextWeek,
        opponent: oppShort,
        shortOpponent: oppShort,
        isAstoriaHome: isHome,
        fixtureText: home + ' vs. ' + away + ' (' + (isHome ? 'Heimspiel' : 'Auswärts') + ')',
        opponentStanding: findStandingGAS(currentTeams, letter, oppShort),
        players: oppPlayers
      };
    }
  }

  saveJsonFile('preview_data.json', JSON.stringify(pData, null, 2));
  Logger.log('preview_data.json erfolgreich auf Spieltag ' + nextWeek + ' aktualisiert!');
}

function generateSpielberichteText(reports) {
  var md = '# TTC Astoria Kelmis – Offizielle Spielberichte (Alle Spieltage)\n\n';
  md += 'Diese Datei enthält alle offiziellen AFTT-Spielberichtsbögen aller Mannschaften des TTC Astoria Kelmis für die Saison 2026/2027.\n\n';

  var weeks = Object.keys(reports).map(function(n) { return parseInt(n, 10); }).sort(function(a, b) { return a - b; });

  for (var i = 0; i < weeks.length; i++) {
    var w = weeks[i];
    var wReports = reports[w] || [];
    if (wReports.length === 0) continue;

    md += '======================================================================\n';
    md += '# SPIELTAG ' + w + '\n';
    md += '======================================================================\n\n';

    for (var rIdx = 0; rIdx < wReports.length; rIdx++) {
      var r = wReports[rIdx];
      var outcome = r.astoriaWon ? 'Sieg für Astoria' : (r.isDraw ? 'Unentschieden' : 'Niederlage für Astoria');
      md += '## ' + r.astoriaTeam + ' (' + (r.division || '') + ')\n';
      md += '- Spieltag: ' + r.week + '\n';
      md += '- Begegnung: ' + r.homeTeam + ' vs. ' + r.awayTeam + ' (' + (r.isHome ? 'Heimspiel' : 'Auswärtsspiel') + ')\n';
      md += '- Endstand: ' + r.score + ' (' + outcome + ')\n';
      if (r.date) md += '- Datum/Zeit: ' + r.date + '\n';

      var hLineup = (r.homePlayers || []).map(function(p) { return p.name + ' [' + p.ranking + '] (' + p.wins + ' S)'; }).join(', ');
      var aLineup = (r.awayPlayers || []).map(function(p) { return p.name + ' [' + p.ranking + '] (' + p.wins + ' S)'; }).join(', ');
      md += '- Aufstellung Heim (' + r.homeTeam + '): ' + (hLineup || '-') + '\n';
      md += '- Aufstellung Gast (' + r.awayTeam + '): ' + (aLineup || '-') + '\n\n';

      md += '### Einzelbegegnungen (' + r.astoriaTeam + '):\n';
      var games = r.games || [];
      for (var gIdx = 0; gIdx < games.length; gIdx++) {
        var g = games[gIdx];
        var winner = g.winner === 'home' ? r.homeTeam : (g.winner === 'away' ? r.awayTeam : 'Unentschieden');
        md += g.gameNum + '. ' + g.homePlayer + ' [' + (g.homeRanking || '') + '] vs. ' + g.awayPlayer + ' [' + (g.awayRanking || '') + '] ➔ ' + g.setsScore + ' (Sätze: ' + (g.setDetails || '-') + ') ➔ Sieger: ' + winner + '\n';
      }
      md += '\n---\n\n';
    }
  }
  return md;
}

// --------------------------------------------------------------------------
// Hilfsfunktionen für Berichte, Interclub & Drive
// --------------------------------------------------------------------------
function parseSingleMatchReport(html, week, matchId, isDamen, metaScore, reportsMap, classicMap, diffMap) {
  var h5Home = html.match(/<h5[^>]*><i class="fas fa-house[^"]*"[^>]*><\/i>([\s\S]*?)<\/h5>/i);
  var h5Away = html.match(/<h5[^>]*><i class="fas fa-bus[^"]*"[^>]*><\/i>([\s\S]*?)<\/h5>/i);
  var homeTeam = h5Home ? h5Home[1].replace(/<[^>]*>/g, '').trim() : '';
  var awayTeam = h5Away ? h5Away[1].replace(/<[^>]*>/g, '').trim() : '';

  var isAstoriaHome = homeTeam.toLowerCase().indexOf('astoria') !== -1;
  var astoriaTeam = isAstoriaHome ? homeTeam : awayTeam;
  var opponent = isAstoriaHome ? awayTeam : homeTeam;

  // Score ermitteln
  var scoreMatch = html.match(/Score final\s*<\/span>\s*<strong>([\d\s-]+)<\/strong>/i) ||
                   html.match(/Score final\s*<\/span>\s*<span[^>]*>([\d\s-]+)<\/span>/i) ||
                   html.match(/<strong>(\d+\s*-\s*\d+)<\/strong>/i);
  var score = metaScore || '';
  if (scoreMatch) {
    score = scoreMatch[1].trim().replace(/\s+/g, '');
  }

  var tables = html.match(/<table[^>]*>([\s\S]*?)<\/table>/gi) || [];
  if (tables.length < 3) return;

  var homePlayers = parseRosterTable(tables[0]);
  var awayPlayers = parseRosterTable(tables[1]);

  var encRows = tables[2].match(/<tr[^>]*>([\s\S]*?)<\/tr>/gi) || [];
  var isDamenSheet = isDamen || (homePlayers.length > 0 && homePlayers.length <= 3 && awayPlayers.length > 0 && awayPlayers.length <= 3);
  if (isDamenSheet) {
    astoriaTeam = 'Astoria Damen';
    if (isAstoriaHome) homeTeam = 'Astoria Damen';
    else awayTeam = 'Astoria Damen';
  }

  var games = [];
  for (var r = 0; r < encRows.length; r++) {
    var cols = encRows[r].match(/<td[^>]*>([\s\S]*?)<\/td>/gi) || [];
    if (cols.length >= 4) {
      var gameNum = parseInt(cols[0].replace(/<[^>]*>/g, '').trim(), 10) || (games.length + 1);
      var hRaw = cols[1].replace(/<[^>]*>/g, '').trim();
      var sRaw = cols[2].replace(/<[^>]*>/g, '').trim();
      var aRaw = cols[3].replace(/<[^>]*>/g, '').trim();
      var setDetails = cols[4] ? cols[4].replace(/<[^>]*>/g, '').trim() : '';
      var evolution = cols[5] ? cols[5].replace(/<[^>]*>/g, '').trim() : '';

      var hm = hRaw.match(/^(.*?)\s*\(([^)]+)\)$/);
      var am = aRaw.match(/^(.*?)\s*\(([^)]+)\)$/);
      var hName = hm ? hm[1].trim().toUpperCase() : hRaw.trim().toUpperCase();
      var hRank = hm ? hm[2].trim().toUpperCase() : '';
      var aName = am ? am[1].trim().toUpperCase() : aRaw.trim().toUpperCase();
      var aRank = am ? am[2].trim().toUpperCase() : '';

      var sm = sRaw.match(/(\d+)\s*-\s*(\d+)/);
      var hSets = sm ? parseInt(sm[1], 10) : 0;
      var aSets = sm ? parseInt(sm[2], 10) : 0;
      var isPlayed = sm && (hSets > 0 || aSets > 0);

      var astoriaPlayer = isAstoriaHome ? hName : aName;
      var astoriaRank = isAstoriaHome ? hRank : aRank;
      var oppRank = isAstoriaHome ? aRank : hRank;
      var astWon = (isAstoriaHome ? hSets : aSets) > (isAstoriaHome ? aSets : hSets);

      if (!isDamenSheet && isPlayed && astoriaPlayer && astoriaPlayer !== 'INCONNU') {
        recordInterclubMatch(classicMap, diffMap, astoriaPlayer, astoriaRank, astoriaTeam, oppRank, astWon, week);
      }

      games.push({
        gameNum: gameNum,
        homePlayer: hName,
        homeRanking: hRank,
        awayPlayer: aName,
        awayRanking: aRank,
        homeSets: hSets,
        awaySets: aSets,
        setsScore: hSets + ' - ' + aSets,
        setDetails: setDetails,
        evolution: evolution,
        winner: !isPlayed ? 'draw' : (hSets > aSets ? 'home' : 'away')
      });
    }
  }

  var teamLetter = '';
  if (isDamenSheet || games.length === 10) {
    teamLetter = 'Damen';
    astoriaTeam = 'Astoria Damen';
  } else {
    var lm = astoriaTeam.match(/Astoria.*?\b([A-F])\b/i);
    if (lm) teamLetter = lm[1].toUpperCase();
  }

  // Determine outcome
  var astoriaWon = false;
  var isDraw = false;
  var scoreParts = (score || '').split('-').map(function(x) { return parseInt(x.trim(), 10); });
  if (scoreParts.length === 2 && !isNaN(scoreParts[0]) && !isNaN(scoreParts[1])) {
    var astoriaScore = isAstoriaHome ? scoreParts[0] : scoreParts[1];
    var oppScore = isAstoriaHome ? scoreParts[1] : scoreParts[0];
    if (astoriaScore > oppScore) astoriaWon = true;
    else if (astoriaScore === oppScore) isDraw = true;
  }

  var reportObj = {
    matchId: matchId,
    week: week,
    astoriaTeam: astoriaTeam,
    teamLetter: teamLetter,
    opponent: opponent,
    homeTeam: homeTeam,
    awayTeam: awayTeam,
    isHome: isAstoriaHome,
    score: score,
    astoriaWon: astoriaWon,
    isDraw: isDraw,
    homePlayers: homePlayers,
    awayPlayers: awayPlayers,
    games: games
  };

  if (!reportsMap[week]) reportsMap[week] = [];
  reportsMap[week].push(reportObj);
}

function parseRosterTable(tableHtml) {
  var rows = tableHtml.match(/<tr[^>]*>([\s\S]*?)<\/tr>/gi) || [];
  var players = [];
  for (var i = 0; i < rows.length; i++) {
    var cols = rows[i].match(/<td[^>]*>([\s\S]*?)<\/td>/gi) || [];
    if (cols.length >= 4) {
      players.push({
        pos: cols[0].replace(/<[^>]*>/g, '').trim(),
        name: cols[1].replace(/<[^>]*>/g, '').trim().toUpperCase(),
        ranking: cols[2].replace(/<[^>]*>/g, '').trim().toUpperCase(),
        wins: parseInt(cols[3].replace(/<[^>]*>/g, '').trim(), 10) || 0
      });
    }
  }
  return players;
}

var HANDICAP_TABLE = {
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

function getHandicapGAS(pRank, oRank) {
  var pClean = (pRank || 'NC').trim().toUpperCase();
  var oClean = (oRank || 'NC').trim().toUpperCase();
  if (HANDICAP_TABLE[pClean] && HANDICAP_TABLE[pClean][oClean] !== undefined) {
    return HANDICAP_TABLE[pClean][oClean];
  }
  return 0;
}

function calcClassicPointsGAS(playerRank, oppRank, won) {
  var pLvl = getWeight(playerRank); // A=1, B0=2... NC=18
  var oLvl = getWeight(oppRank);
  if (won) {
    return oLvl < pLvl ? 2 : 1;
  } else {
    return oLvl > pLvl ? -1 : 0;
  }
}

function calcDiffPointsGAS(playerRank, oppRank, won) {
  var hc = getHandicapGAS(playerRank, oppRank);

  if (won) {
    if (hc > 0) {
      // Sieg gegen Höheren: 1 Pkt + Handicap-Punkte (z.B. E2 vs D2: 1 + 3 = 4 Pkt)
      return 1 + hc;
    } else if (hc === 0) {
      return 1;
    } else {
      // Sieg gegen Niedrigeren (hc < 0): ab -4 Handicap = 0 Pkt, sonst 1 Pkt
      return hc <= -4 ? 0 : 1;
    }
  } else {
    if (hc >= 0) {
      // Niederlage gegen Höheren oder Gleichen: 0 Pkt
      return 0;
    } else {
      // Niederlage gegen Niedrigeren: Punktabzug in Höhe des Handicaps (z.B. -2 Pkt)
      return hc;
    }
  }
}

function recordInterclubMatch(cMap, dMap, pName, rank, team, oppRank, won, week) {
  var pts = calcClassicPointsGAS(rank, oppRank, won);
  var diffPts = calcDiffPointsGAS(rank, oppRank, won);

  if (!cMap[pName]) {
    cMap[pName] = { name: pName, ranking: rank, teams: team, weeklyPoints: {}, totalPoints: 0, totalWins: 0, totalMatches: 0 };
  }
  var cp = cMap[pName];
  if (cp.teams.indexOf(team) === -1) cp.teams += ', ' + team;
  if (won) cp.totalWins += 1;
  cp.totalMatches += 1;
  cp.weeklyPoints[week] = (cp.weeklyPoints[week] || 0) + pts;

  if (!dMap[pName]) {
    dMap[pName] = { name: pName, ranking: rank, teams: team, diffWeeklyPoints: {}, diffTotalPoints: 0, totalWins: 0, totalMatches: 0 };
  }
  var dp = dMap[pName];
  if (dp.teams.indexOf(team) === -1) dp.teams += ', ' + team;
  if (won) dp.totalWins += 1;
  dp.totalMatches += 1;
  dp.diffWeeklyPoints[week] = (dp.diffWeeklyPoints[week] || 0) + diffPts;
}

function saveInterclubData(cMap, dMap, currentWeek) {
  var players = [];
  for (var name in cMap) {
    var cp = cMap[name];
    var dp = dMap[name] || {};

    var cSum = 0;
    for (var w = 1; w <= 22; w++) {
      if (cp.weeklyPoints[w] !== undefined) cSum += cp.weeklyPoints[w];
    }
    cp.totalPoints = cSum;
    cp.quote = cp.totalMatches > 0 ? (cp.totalWins / cp.totalMatches) : 0;

    var dSum = 0;
    for (var dw = 1; dw <= 22; dw++) {
      if (dp.diffWeeklyPoints && dp.diffWeeklyPoints[dw] !== undefined) dSum += dp.diffWeeklyPoints[dw];
    }
    cp.diffTotalPoints = dSum;
    cp.diffWeeklyPoints = dp.diffWeeklyPoints || {};

    players.push(cp);
  }

  players.sort(function(a, b) {
    if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
    if (b.quote !== a.quote) return b.quote - a.quote;
    if (b.totalWins !== a.totalWins) return b.totalWins - a.totalWins;
    return a.name.localeCompare(b.name);
  });
  for (var i = 0; i < players.length; i++) players[i].rank = i + 1;

  var diffSorted = players.slice().sort(function(a, b) {
    if (b.diffTotalPoints !== a.diffTotalPoints) return b.diffTotalPoints - a.diffTotalPoints;
    if (b.quote !== a.quote) return b.quote - a.quote;
    return b.totalWins - a.totalWins;
  });
  for (var d = 0; d < diffSorted.length; d++) {
    diffSorted[d].diffRank = d + 1;
  }

  var interclubData = {
    title: "Interne Clubmeisterschaft TTC Astoria Kelmis",
    season: "2026/2027",
    currentWeek: currentWeek,
    maxWeeks: 22,
    players: players
  };

  saveJsonFile('interclub_data.json', JSON.stringify(interclubData, null, 2));
  Logger.log('interclub_data.json erfolgreich gespeichert!');
}

function doPost(e) {
  try {
    var type = (e && e.parameter && e.parameter.type) ? e.parameter.type : '';
    var content = (e && e.postData && e.postData.contents) ? e.postData.contents : '';
    if (!content) {
      return ContentService.createTextOutput(JSON.stringify({ error: 'Kein Inhalt empfangen' })).setMimeType(ContentService.MimeType.JSON);
    }
    var fileName = 'aftt_ratings_data.json';
    if (type === 'aftt' || type === 'aftt-ratings') fileName = 'aftt_ratings_data.json';
    else if (type === 'interclub') fileName = 'interclub_data.json';
    else if (type === 'preview') fileName = 'preview_data.json';
    else if (type === 'reports') fileName = 'match_reports.json';

    saveJsonFile(fileName, content);
    return ContentService.createTextOutput(JSON.stringify({ success: true, file: fileName, updated: new Date().toISOString() })).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ error: err.message })).setMimeType(ContentService.MimeType.JSON);
  }
}

function saveJsonFile(name, content) {
  var files = DriveApp.getFilesByName(name);
  if (files.hasNext()) {
    var f = files.next();
    f.setContent(content);
    // Bereinige eventuelle Dateiduplikate in Drive
    while (files.hasNext()) {
      try { files.next().setTrashed(true); } catch (e) {}
    }
  } else {
    DriveApp.createFile(name, content, MimeType.PLAIN_TEXT);
  }
}

// --------------------------------------------------------------------------
// 4. AFTT Ranglistenpunkte & Spieltagsbester (aftt_ratings_data.json)
// --------------------------------------------------------------------------
function cleanRankingGAS(rankStr) {
  if (!rankStr) return 'NC';
  if (rankStr === 'NCNC') return 'NC';
  var match = rankStr.match(/^([A-E]\d|NC)([A-E]\d|NC)$/i);
  if (match) {
    if (match[1] === match[2]) return match[1];
    return match[1] + ' / ' + match[2];
  }
  return rankStr;
}

function parseFicheWeeklyPointsGAS(html) {
  var empty = { herren: {}, damen: {}, total: {}, herrenDetails: {}, damenDetails: {}, seasonPointsNum: 0, seasonHerrenPointsNum: 0, seasonDamenPointsNum: 0, seasonTournamentsPointsNum: 0, tournaments: [] };
  if (!html) return empty;

  var herren = {};
  var damen = {};
  var total = {};
  var herrenDetails = {};
  var damenDetails = {};
  var tournamentDetails = [];

  // Offizielle Basispunkte der Saison + Bonuspunkte direkt von der Spielerfiche lesen
  var basePointsNum = null;
  var bonusPointsNum = 0;
  var baseM = html.match(/Points de base<\/span>\s*<span class="profile-metric-value">([\d\s.,-]+)<\/span>/i);
  if (baseM) basePointsNum = parseFloat(baseM[1].replace(/\s+/g, '').replace(',', '.'));
  var bonusM = html.match(/Points bonus<\/span>\s*<span class="profile-metric-value">([\d\s.,-]+)<\/span>/i);
  if (bonusM) bonusPointsNum = parseFloat(bonusM[1].replace(/\s+/g, '').replace(',', '.')) || 0;
  if (basePointsNum !== null && isNaN(basePointsNum)) basePointsNum = null;

  var days = html.split(/<div class="day-result-header/i).slice(1);
  var seasonPointsNum = 0;
  var seasonHerrenPointsNum = 0;
  var seasonDamenPointsNum = 0;
  var seasonTournamentPointsNum = 0;

  for (var i = 0; i < days.length; i++) {
    var d = days[i];
    var h6M = d.match(/<h6[^>]*>([\s\S]*?)<\/h6>/i);
    var header = (h6M ? h6M[1] : d.substring(0, d.indexOf('</div>'))).replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    var badgeM = d.match(/class="day-points-badge[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
    var dayBadge = badgeM ? badgeM[1].replace(/<[^>]*>/g, '').trim() : '';

    var ptsVal = 0;
    var ptsMatch = dayBadge ? dayBadge.match(/Total\s*:\s*([+-]?\d+(?:[.,]\d+)?)/i) : null;
    if (ptsMatch) {
      ptsVal = parseFloat(ptsMatch[1].replace(',', '.')) || 0;
    } else {
      var deltaMatches = d.match(/class="match-delta[^"]*"[^>]*>\s*[+-]?\d+(?:[.,]\d+)?/gi) || [];
      for (var dm = 0; dm < deltaMatches.length; dm++) {
        var valM = deltaMatches[dm].match(/([+-]?\d+(?:[.,]\d+)?)$/);
        if (valM) ptsVal += parseFloat(valM[1].replace(',', '.')) || 0;
      }
    }
    ptsVal = Math.round(ptsVal * 10) / 10;

    var isHerrenInterclub = /\b(?:LgH|RH)0?(\d{1,2})\/\d+/i.test(header);
    // Nur echte Damen-Interclub-Codes (LgD07/… bzw. RD07/…), damit Vereinsnamen mit "rd" nicht falsch erkannt werden
    var isDamen = !isHerrenInterclub && (/\b(?:LgD|RD)0?\d{1,2}\/\d+/i.test(header) || /\bDames\b.*\bInterclub/i.test(header));

    var weekNum = null;
    var codeMatch = header.match(/\b(?:LgH|RH|LgD|RD)0?(\d{1,2})\/\d+/i);
    if (codeMatch) {
      weekNum = parseInt(codeMatch[1], 10);
    } else if (isDamen || isHerrenInterclub) {
      var semMatch = header.match(/(?:semaine|journée|spieltag)\s*0?(\d{1,2})/i);
      if (semMatch) {
        weekNum = parseInt(semMatch[1], 10);
      }
    }

    var headerParts = header.split(/\s+-\s+/);
    var matchDate = headerParts[0] || '';
    var matchCode = headerParts[1] || '';
    var oppClub = headerParts.slice(2).join(' - ').trim() || '';

    var matchCards = d.split(/<div class="match-card-modern/i).slice(1);
    var individualMatches = [];
    for (var mcIdx = 0; mcIdx < matchCards.length; mcIdx++) {
      var mc = matchCards[mcIdx];
      var oppNameM = mc.match(/class="opponent-link"[^>]*>([\s\S]*?)<\/button>/i);
      var oppName = oppNameM ? oppNameM[1].replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim() : '';
      var oppRankM = mc.match(/fa-trophy[^>]*><\/i>\s*([^<]+)<\/small>/i);
      var oppRanking = oppRankM ? oppRankM[1].trim() : 'NC';
      var scoreM = mc.match(/<div class="match-score[^>]*>[\s\S]*?<h5>([^<]+)<\/h5>/i);
      var score = scoreM ? scoreM[1].trim() : '';
      var oppPtsM = mc.match(/<div class="match-score[^>]*>[\s\S]*?<small[^>]*>([\d.,\s]+)\s*pts<\/small>/i);
      var oppPtsRaw = oppPtsM ? oppPtsM[1].replace(/\s+/g, '').replace(',', '.') : '';
      var oppPoints = oppPtsRaw ? Math.round((parseFloat(oppPtsRaw) || 0) * 100) / 100 : 0;
      var deltaM = mc.match(/class="match-delta[^"]*"[^>]*>\s*([+-]?\d+(?:[.,]\d+)?)/i);
      var deltaRaw = deltaM ? deltaM[1].replace(',', '.') : '0';
      var delta = Math.round((parseFloat(deltaRaw) || 0) * 10) / 10;

      var won = delta > 0;
      if (score && score.indexOf('-') !== -1) {
        var sp = score.split('-');
        var sA = parseInt(sp[0].trim(), 10);
        var sB = parseInt(sp[1].trim(), 10);
        if (!isNaN(sA) && !isNaN(sB)) won = sA > sB;
      }

      if (oppName) {
        individualMatches.push({
          oppName: oppName,
          oppRanking: oppRanking,
          oppPoints: oppPoints,
          score: score || (won ? '3-0' : '0-3'),
          won: won,
          delta: delta
        });
      }
    }

    var dayDetailObj = {
      date: matchDate,
      matchCode: matchCode,
      oppClub: oppClub,
      totalDelta: ptsVal,
      matches: individualMatches
    };

    if (isDamen) {
      seasonDamenPointsNum += ptsVal;
      if (weekNum && weekNum >= 1 && weekNum <= 22) {
        damen[weekNum] = Math.round(((damen[weekNum] || 0) + ptsVal) * 10) / 10;
        total[weekNum] = Math.round(((total[weekNum] || 0) + ptsVal) * 10) / 10;
        damenDetails[weekNum] = dayDetailObj;
      }
    } else if (isHerrenInterclub) {
      seasonHerrenPointsNum += ptsVal;
      if (weekNum && weekNum >= 1 && weekNum <= 22) {
        herren[weekNum] = Math.round(((herren[weekNum] || 0) + ptsVal) * 10) / 10;
        total[weekNum] = Math.round(((total[weekNum] || 0) + ptsVal) * 10) / 10;
        herrenDetails[weekNum] = dayDetailObj;
      }
    } else {
      seasonTournamentPointsNum += ptsVal;
      tournamentDetails.push(dayDetailObj);
    }
  }

  return {
    herren: herren,
    damen: damen,
    total: total,
    herrenDetails: herrenDetails,
    damenDetails: damenDetails,
    seasonPointsNum: Math.round((seasonHerrenPointsNum + seasonDamenPointsNum + seasonTournamentPointsNum) * 10) / 10,
    seasonHerrenPointsNum: Math.round(seasonHerrenPointsNum * 10) / 10,
    seasonDamenPointsNum: Math.round(seasonDamenPointsNum * 10) / 10,
    seasonTournamentsPointsNum: Math.round(seasonTournamentPointsNum * 10) / 10,
    tournaments: tournamentDetails,
    basePointsNum: basePointsNum,
    bonusPointsNum: bonusPointsNum
  };
}

function updateAfttRatingsGAS() {
  Logger.log('Starte Synchronisierung der AFTT Ranglistenpunkte (L296)...');
  var res = UrlFetchApp.fetch('https://data.aftt.be/ranking/clubs.php?indice=' + CLUB_CODE, {
    'muteHttpExceptions': true
  });
  if (res.getResponseCode() !== 200) {
    Logger.log('AFTT Club-Liste nicht erreichbar: HTTP ' + res.getResponseCode());
    return;
  }

  var html = res.getContentText();
  var rowMatches = html.match(/<tr data-listing-row[\s\S]*?<\/tr>/gi) || [];
  var seenLicences = {};
  var players = [];

  for (var i = 0; i < rowMatches.length; i++) {
    var r = rowMatches[i];
    var colMatches = r.match(/<td[^>]*>([\s\S]*?)<\/td>/gi) || [];
    var cols = [];
    for (var c = 0; c < colMatches.length; c++) {
      cols.push(colMatches[c].replace(/<[^>]*>/g, '').trim());
    }
    if (cols.length < 6) continue;

    var licM = r.match(/licenceID=(\d+)/i);
    var licence = licM ? licM[1] : '';
    var nameClean = cols[1].replace(/Licence\s*\d+/i, '').trim();
    var ptsNum = parseFloat(cols[5].replace(/\s+/g, '').replace(',', '.')) || 0;
    var matchesNum = parseInt(cols[4], 10) || 0;

    var key = licence || nameClean.toUpperCase();
    if (!seenLicences[key]) {
      seenLicences[key] = true;
      players.push({
        pos: cols[0],
        name: nameClean,
        ranking: cleanRankingGAS(cols[2]),
        club: cols[3],
        matches: matchesNum,
        rankingPoints: cols[5],
        rankingPointsNum: ptsNum,
        licence: licence
      });
    }
  }

  // Vorherige Daten laden: falls eine Fiche einmal nicht lesbar ist (z. B. AFTT-Sperre), bleiben die alten Werte erhalten
  var prevByLicence = {};
  try {
    var prevFiles = DriveApp.getFilesByName('aftt_ratings_data.json');
    if (prevFiles.hasNext()) {
      var prevJson = JSON.parse(prevFiles.next().getBlob().getDataAsString());
      var prevPlayers = (prevJson && prevJson.players) || [];
      for (var pp = 0; pp < prevPlayers.length; pp++) {
        if (prevPlayers[pp].licence) prevByLicence[prevPlayers[pp].licence] = prevPlayers[pp];
      }
    }
  } catch (prevErr) {}
  var ficheKeys = ['weeklyPoints', 'weeklyDamenPoints', 'weeklyTotalPoints', 'weeklyDetails', 'weeklyDamenDetails', 'seasonPointsNum', 'seasonPoints', 'seasonHerrenPointsNum', 'seasonDamenPointsNum', 'seasonTournamentsPointsNum', 'tournaments', 'basePointsNum', 'bonusPointsNum'];

  var activeCount = 0;
  for (var pIdx = 0; pIdx < players.length; pIdx++) {
    var p = players[pIdx];
    if (p.matches > 0 && p.licence) {
      activeCount++;
      try {
        var fRes = UrlFetchApp.fetch('https://data.aftt.be/tools/fiche.php?licenceID=' + p.licence, {
          'muteHttpExceptions': true
        });
        var fHtmlRaw = fRes.getResponseCode() === 200 ? fRes.getContentText() : '';
        var ficheOk = fHtmlRaw && fHtmlRaw.indexOf('day-result-header') !== -1 && !/t[ée]l[ée]chargements automatiques/i.test(fHtmlRaw);
        if (!ficheOk && prevByLicence[p.licence]) {
          var prevP = prevByLicence[p.licence];
          for (var fk = 0; fk < ficheKeys.length; fk++) {
            if (prevP[ficheKeys[fk]] !== undefined) p[ficheKeys[fk]] = prevP[ficheKeys[fk]];
          }
          Logger.log('Fiche ' + p.licence + ' nicht lesbar - vorherige Werte behalten');
        }
        if (ficheOk) {
          var fHtml = fHtmlRaw;
          var parsed = parseFicheWeeklyPointsGAS(fHtml);
          p.weeklyPoints = parsed.herren;
          p.weeklyDamenPoints = parsed.damen;
          p.weeklyTotalPoints = parsed.total;
          p.weeklyDetails = parsed.herrenDetails;
          p.weeklyDamenDetails = parsed.damenDetails;
          p.seasonPointsNum = parsed.seasonPointsNum;
          p.seasonPoints = (p.seasonPointsNum > 0 ? '+' : '') + p.seasonPointsNum.toFixed(2).replace('.', ',');
          p.seasonHerrenPointsNum = parsed.seasonHerrenPointsNum;
          p.seasonDamenPointsNum = parsed.seasonDamenPointsNum;
          p.seasonTournamentsPointsNum = parsed.seasonTournamentsPointsNum || 0;
          p.tournaments = parsed.tournaments || [];
          if (parsed.basePointsNum !== null && parsed.basePointsNum !== undefined) {
            p.basePointsNum = parsed.basePointsNum;
            p.bonusPointsNum = parsed.bonusPointsNum || 0;
          }
        }
        Utilities.sleep(800);
      } catch (e) {
        Logger.log('Fehler bei Fiche ' + p.licence + ': ' + e.message);
      }
    }

    if (!p.weeklyPoints) p.weeklyPoints = {};
    if (!p.weeklyDamenPoints) p.weeklyDamenPoints = {};
    if (!p.weeklyTotalPoints) p.weeklyTotalPoints = {};
    if (!p.weeklyDetails) p.weeklyDetails = {};
    if (!p.weeklyDamenDetails) p.weeklyDamenDetails = {};
    if (!p.tournaments) p.tournaments = [];
    if (p.seasonTournamentsPointsNum === undefined) p.seasonTournamentsPointsNum = 0;
    if (p.seasonPointsNum === undefined) {
      p.seasonPointsNum = 0;
      p.seasonPoints = '0,00';
      p.seasonHerrenPointsNum = 0;
      p.seasonDamenPointsNum = 0;
    }
  }

  // Spieltagsbester (weekWinners) für Woche 1 bis 22 berechnen
  var weekWinners = {};
  for (var w = 1; w <= 22; w++) {
    var maxGain = -9999;
    var participants = [];
    for (var j = 0; j < players.length; j++) {
      var pl = players[j];
      if (pl.weeklyPoints && pl.weeklyPoints[w] !== undefined) {
        var val = pl.weeklyPoints[w];
        participants.push({ name: pl.name, val: val });
        if (val > maxGain) maxGain = val;
      }
    }
    if (maxGain > 0) {
      var winners = [];
      for (var k = 0; k < participants.length; k++) {
        if (Math.abs(participants[k].val - maxGain) < 0.01) {
          winners.push(participants[k].name);
        }
      }
      weekWinners[w] = { maxGain: maxGain, winners: winners };
    }
  }

  for (var m = 0; m < players.length; m++) {
    var pm = players[m];
    pm.dayWinsCount = 0;
    pm.wonWeeks = [];
    for (var wk in weekWinners) {
      if (weekWinners[wk].winners.indexOf(pm.name) !== -1) {
        pm.dayWinsCount++;
        pm.wonWeeks.push(parseInt(wk, 10));
      }
    }

    // Berechne Startpunkte & echte Gesamtpunkte (Startpunkte + Saison TD)
    var sum1to6 = 0;
    for (var w1 = 1; w1 <= 6; w1++) {
      if (pm.weeklyPoints && pm.weeklyPoints[String(w1)] !== undefined) sum1to6 += pm.weeklyPoints[String(w1)];
      if (pm.weeklyDamenPoints && pm.weeklyDamenPoints[String(w1)] !== undefined) sum1to6 += pm.weeklyDamenPoints[String(w1)];
    }
    var tPts = pm.seasonTournamentsPointsNum || 0;
    var official = pm.rankingPointsNum || 0;
    var start;
    if (pm.basePointsNum !== undefined && pm.basePointsNum !== null) {
      // Exakt: Basispunkte laut AFTT-Fiche + Bonus. Gesamt = Basis + alle Spieltage + alle Turniere.
      start = Math.round((pm.basePointsNum + (pm.bonusPointsNum || 0)) * 100) / 100;
    } else {
      // Fallback (Fiche nicht lesbar): Schätzung über die offiziellen Monatspunkte
      start = Math.round((official - sum1to6 - tPts) * 100) / 100;
    }
    pm.startPoints = start;
    pm.officialAfttPointsNum = official;
    pm.officialAfttPoints = pm.rankingPoints;
    var trueTotal = Math.round((start + pm.seasonPointsNum) * 100) / 100;
    pm.rankingPointsNum = trueTotal;
    pm.rankingPoints = trueTotal.toFixed(2).replace('.', ',');
  }

  players.sort(function(a, b) {
    return b.rankingPointsNum - a.rankingPointsNum;
  });
  for (var rIdx = 0; rIdx < players.length; rIdx++) {
    players[rIdx].rank = rIdx + 1;
  }

  var outputData = {
    title: "AFTT Ranglistenpunkte TTC Astoria Kelmis",
    dataVersion: 2,
    clubCode: CLUB_CODE,
    season: "2026/2027",
    lastUpdated: new Date().toISOString(),
    totalMembers: players.length,
    activeMembers: activeCount,
    weekWinners: weekWinners,
    players: players
  };

  saveJsonFile('aftt_ratings_data.json', JSON.stringify(outputData, null, 2));
  Logger.log('aftt_ratings_data.json erfolgreich aktualisiert (' + players.length + ' Spieler)!');
}
