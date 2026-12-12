/* ==========================================================================
   Sprachauswahl Deutsch / Français
   --------------------------------------------------------------------------
   Die App erzeugt alle Texte auf Deutsch. Ist Französisch gewählt, übersetzt
   dieses Skript jeden sichtbaren Text (und title/placeholder/aria-label)
   direkt im DOM, auch alles, was später neu gerendert wird (MutationObserver).
   Beim Zurückschalten werden die deutschen Originale wiederhergestellt.
   Zahlen werden beim Nachschlagen durch {#} ersetzt und danach wieder
   eingesetzt, Namen von Spielern und Vereinen bleiben unverändert.
   ========================================================================== */
(function () {
  'use strict';

  const STORAGE_KEY = 'astoria_lang';
  const NUM_RE = /[+\-−]?\d+(?:[.,]\d+)*/g;

  /* ---------- Exakte Übersetzungen (Zahlen als {#}, {1}.. = n-te Zahl) ---------- */
  const FR = {
    // Kopf, Menü, allgemeine Begriffe
    'TTC Astoria Kelmis - Tabellen': 'TTC Astoria La Calamine - Classements',
    'TTC Astoria Kelmis - Vorschau neue Version': 'TTC Astoria La Calamine - Aperçu nouvelle version',
    'Interclubs · Offizielle Tabellen & Spieltage': 'Interclubs · Classements officiels & semaines',
    'Datenstand {#}:{#} Uhr': 'Données du {#}:{#}',
    'Datenstand {#} {#}:{#} Uhr': 'Données du {#} à {#}:{#}',
    'Zeitpunkt, an dem die Daten zuletzt automatisch von der AFTT geholt wurden': 'Moment de la dernière récupération automatique des données AFTT',
    'Daten aktualisieren': 'Actualiser les données',
    'Aktualisieren': 'Actualiser',
    'TTC Astoria Kelmis Logo': 'Logo TTC Astoria La Calamine',
    'TTC Astoria Kelmis (Club-Code: L{#})': 'TTC Astoria La Calamine (code club : L{#})',
    'Mannschaften & Tabellen': 'Équipes & classements',
    'Mannschaften & Ergebnisse': 'Équipes & résultats',
    'Tabellen/': 'Classements/',
    'Tabellen': 'Classements',
    'Ergebnisse': 'Résultats',
    'Vorschau Spieltage': 'Aperçu semaines',
    'Punkte-Rechner': 'Calculateur de points',
    'AFTT Punkte-Rechner': 'Calculateur de points AFTT',
    'Ranglisten­punkte': 'Points de classement',
    'Ranglistenpunkte': 'Points de classement',
    'Spiel­berichte': 'Feuilles de match',
    'Spielberichte': 'Feuilles de match',
    'Detail': 'Détail',
    'Interclub': 'Interclub',
    'Verein': 'Club',
    'Statistiken': 'Statistiques',
    'Neu': 'Nouveau',
    'Nach oben': 'Haut de page',
    'Nach ganz oben scrollen': 'Remonter tout en haut',
    'Schließen': 'Fermer',
    'Spieler': 'Joueur',
    'Spielerin': 'Joueuse',
    'Mannschaft': 'Équipe',
    'Mannschaften': 'Équipes',
    '{#} Mannschaften': '{#} équipes',
    '{#} Mannschaft': '{#} équipe',
    'Team': 'Équipe',
    'Teams': 'Équipes',
    'Spieltag': 'Semaine',
    'Spieltag:': 'Semaine :',
    '📅 Spieltag:': '📅 Semaine :',
    'Spieltag {#}': 'Semaine {#}',
    '(Spieltag {#})': '(semaine {#})',
    '· Spieltag {#}': '· semaine {#}',
    'Spieltage {#}–{#}': 'Semaines {#}–{#}',
    'Spieltag auswählen': 'Choisir la semaine',
    'Spieltag {#} (Semaine {#})': 'Semaine {1}',
    'Vorherige Woche': 'Semaine précédente',
    'Nächste Woche': 'Semaine suivante',
    '‹ Vorherige': '‹ Précédente',
    'Nächste ›': 'Suivante ›',
    '⏮ Spieltag {#}': '⏮ Semaine {#}',
    'Spieltag {#} ⏭': 'Semaine {#} ⏭',
    '⚡ Aktuell': '⚡ Actuel',
    'Aktuell': 'Actuel',
    'Heim': 'Domicile',
    'Gast': 'Visiteurs',
    'Auswärts': 'Déplacement',
    'Heimspiel': 'À domicile',
    'Auswärtsspiel': 'En déplacement',
    'Heimspiel für Astoria': 'Match à domicile pour Astoria',
    'Sieg': 'Victoire',
    'Siege': 'Victoires',
    'Niederlage': 'Défaite',
    'Niederlagen': 'Défaites',
    'Unentschieden': 'Nul',
    'Remis': 'Nul',
    'Forfait': 'Forfait',
    'Spielfrei': 'Exempt',
    'noch offen': 'à jouer',
    'Ausstehend': 'À venir',
    'Ergebnis': 'Résultat',
    'Match': 'Match',
    'Einzel': 'Simples',
    'Einzel {#}': 'Simple {#}',
    'Einzel {#}:{#}': 'Simples {#}:{#}',
    'Sätze': 'Sets',
    'Satz-Ergebnisse': 'Scores des sets',
    'Begegnung:': 'Rencontre :',
    'Begegnungen': 'Rencontres',
    '{#} Begegnungen': '{#} rencontres',
    'Gegner': 'Adversaire',
    'Gegner:': 'Adversaire :',
    'Gegner-Vorschau': 'Aperçu de l’adversaire',
    'Gegner-Tabelle': 'Classement de l’adversaire',
    'Gegner-Tabelle: Platz {#} · {#} Pkt ({#}S / {#}N / {#}U)': 'Classement adverse : place {#} · {#} pts ({#}V / {#}D / {#}N)',
    'Gegner-Tabelle: Spielfrei (Kein Ligaspiel)': 'Classement adverse : exempt (pas de match de championnat)',
    'Platz': 'Place',
    'Platz {#}': 'Place {#}',
    'Klassierung': 'Classement',
    'Klass.': 'Clt',
    'Klasse / Punkte': 'Classement / points',
    'Einstufung': 'Évaluation',
    'Vorname': 'Prénom',
    'Nachname': 'Nom',
    'Pkt': 'Pts',
    'Pkt.': 'pts',
    '{#} Pkt': '{#} pts',
    '{#} Pkt.': '{#} pts',
    '+/- Pkt.': '+/- pts',
    'Sp.': 'J.',
    'Bilanz': 'Bilan',
    'Bilanz (S/G)': 'Bilan (V/J)',
    'Quote': 'Taux',
    'Einsätze': 'Sélections',
    'Gesamt': 'Total',
    'Saison': 'Saison',
    'Saison TD': 'Saison TD',
    'Saison TD:': 'Saison TD :',
    '(NC)': '(NC)',
    'Spieler Details': 'Détails du joueur',
    'Sortieren': 'Trier',
    '👉 Horizontal scrollen': '👉 Défiler horizontalement',
    '👉 Horizontal wischen': '👉 Balayer horizontalement',
    'Astoria ist farblich hervorgehoben': 'Astoria est mis en évidence en couleur',
    '⚡ Lokaler Daten-Cache aktiv (schont AFTT vor Rate-Limits)': '⚡ Cache local actif (ménage les serveurs AFTT)',
    'AFTT Data Quelle': 'Source AFTT Data',
    'Lade Tabelle von AFTT Data...': 'Chargement du classement depuis AFTT Data...',
    'Offline · Gespeicherte Daten werden angezeigt': 'Hors ligne · données enregistrées affichées',
    'Fehler beim Laden der Tabellen': 'Erreur lors du chargement des classements',
    'Keine Tabellendaten verfügbar': 'Aucune donnée de classement disponible',
    'Nächster Gegner': 'Prochain adversaire',
    'Keine Spieler gefunden': 'Aucun joueur trouvé',
    '🔍 Spieler suchen...': '🔍 Rechercher un joueur...',
    'Spieler suchen...': 'Rechercher un joueur...',
    'Interclub-Meisterschaft': 'Championnat interclubs',
    'Stand': 'Score',
    'Herren': 'Messieurs',
    'Damen': 'Dames',
    'AFTT Ranglistenpunkte': 'Points de classement AFTT',
    'Kein Spieler (entfällt)': 'Pas de joueur (annulé)',
    'Noch keine Spielberichte geladen': 'Aucune feuille de match chargée',
    'Keine Spieler mit Stammteam': 'Aucun joueur avec équipe de base',
    '* Gegnerkader noch unbekannt: Durchschnitt der bisherigen Gegner angenommen.': '* Effectif adverse encore inconnu : moyenne des adversaires précédents utilisée.',
    'spielt bisher genau so stark, wie die Punkte erwarten lassen': 'joue jusqu’ici exactement au niveau de ses points',
    'Einzel gewonnen · spielt bisher etwa': 'simples gagnés · joue jusqu’ici environ',
    '{#} Punkte stärker': '{#} points au-dessus',
    '{#} Punkte schwächer': '{#} points en dessous',
    '{#} Punkt': '{#} point',
    '{#}S / {#}N': '{#}V / {#}D',
    'N ({#})': 'D ({#})',
    'S ({#})': 'V ({#})',
    'Punkte': 'Points',
    '{#} Punkte': '{#} points',
    'Spiele': 'Matchs',
    '(Heim)': '(domicile)',
    '(Auswärts)': '(déplacement)',

    // Tabellen-Ansicht
    '#{#} · {#} Pkt ({#} Spiele)': '#{#} · {#} pts ({#} matchs)',
    '🏆 Rangliste': '🏆 Classement',
    '🏓 Begegnungen': '🏓 Rencontres',
    'Gespielte Spiele': 'Matchs joués',
    'Spielverhältnis (gewonnene : verlorene Einzelspiele)': 'Rapport des simples (gagnés : perdus)',
    'Differenz gewonnene minus verlorene Einzelspiele': 'Différence simples gagnés moins perdus',

    // Ergebnisse
    'Ergebnis antippen zeigt den Spielbericht': 'Touchez un résultat pour voir la feuille de match',
    'Spielbericht': 'Feuille de match',
    '{#} gespielt · {#} S · {#} U · {#} N': '{#} joués · {#} V · {#} N · {#} D',
    '{#} gespielt': '{#} joués',
    '{#} Siege': '{#} victoires',
    '{#} Sieg': '{#} victoire',
    '{#} Remis': '{#} nuls',
    '{#} Niederlagen': '{#} défaites',
    'Der Spielbericht für diese Begegnung ist noch nicht geladen. Er wird nach der Eintragung bei der AFTT automatisch nachgeladen.': 'La feuille de match de cette rencontre n’est pas encore chargée. Elle sera chargée automatiquement après son encodage à l’AFTT.',

    // Interclub-Rangliste / Matrix
    'Klassische Rangliste': 'Classement classique',
    'Differenz-Wertung': 'Classement différentiel',
    'Punkte-Matrix (Spieltage {#}–{#})': 'Matrice des points (semaines {#}–{#})',
    'Interclub-Rangliste': 'Classement interclubs',
    '{#} Spieler': '{#} joueurs',
    'Offizielle AFTT-Handicap-Wertung (Art. G.{#}):': 'Barème officiel AFTT avec handicap (art. G.{#}) :',
    'Handicap-Tabelle anzeigen': 'Afficher le tableau des handicaps',
    'Sieg vs. Höher': 'Victoire vs mieux classé',
    '{#} Pkt + Handicap': '{#} pt + handicap',
    'z. B. E{#} vs. D{#} = {#} + {#} = {#} Pkt, E{#} vs. D{#} = {#} Pkt': 'p. ex. E{#} vs D{#} = {#} + {#} = {#} pts, E{#} vs D{#} = {#} pts',
    'Sieg vs. Gleich/Niedriger': 'Victoire vs égal/moins bien classé',
    'ab {#} Handicap schwächer = {#} Pkt': 'à partir de {#} de handicap en dessous = {#} pt',
    'Niederlage vs. Höher/Gleich': 'Défaite vs mieux classé/égal',
    'kein Punktabzug': 'pas de retrait de points',
    'Niederlage vs. Niedriger': 'Défaite vs moins bien classé',
    '-Handicap Punkte': '-handicap points',
    'z. B. E{#} verliert gegen E{#} = {#} Pkt, E{#} = {#} Pkt': 'p. ex. E{#} perd contre E{#} = {#} pts, E{#} = {#} pts',
    'Differenz-Rangliste (Klassen-Wertung)': 'Classement différentiel (par classement)',
    'Diff-Pkt': 'Pts diff.',
    'Klassisch': 'Classique',
    'Zum Anfang scrollen': 'Aller au début',
    'Zu den aktuellen Spieltagen scrollen': 'Aller aux semaines actuelles',
    'Zum Ende scrollen': 'Aller à la fin',
    'Nach Vorname sortieren': 'Trier par prénom',
    'Nach Nachname sortieren': 'Trier par nom',
    'Nach Klassierung sortieren': 'Trier par classement',
    'Nach Gesamtpunkten sortieren': 'Trier par total des points',
    'Sortieren nach Spieltag {#}': 'Trier par semaine {#}',
    'Sortieren nach Spieltag {#} (Astoria A-F)': 'Trier par semaine {#} (Astoria A-F)',
    'Nach Spielername sortieren': 'Trier par nom du joueur',
    'Nach AFTT-Ranglistenpunkten sortieren': 'Trier par points de classement AFTT',
    'Nach Spieltagen im Einsatz sortieren': 'Trier par semaines jouées',
    'Nach gespielten Einzeln sortieren': 'Trier par simples joués',
    'Nach Einzelsiegen sortieren': 'Trier par victoires en simple',
    'Nach Bilanz sortieren': 'Trier par bilan',
    'Nach Quote sortieren': 'Trier par taux',
    'Vergleich: Punkte nach klassischer Zählweise': 'Comparaison : points selon le décompte classique',
    'Offizielle AFTT-Handicap-Tabelle (Art. G.{#})': 'Tableau officiel des handicaps AFTT (art. G.{#})',
    'Offizielle AFTT Handicap Tabelle (Art. G.{#})': 'Tableau officiel des handicaps AFTT (art. G.{#})',

    // Ranglistenpunkte
    'AFTT Ranglistenpunkte & Spieltags-Entwicklung': 'Points de classement AFTT & évolution par semaine',
    'Alle Saisonpunkte inkl. Damenliga und Turniere': 'Tous les points de la saison, championnat dames et tournois compris',
    'Saison TD: Alle Saisonpunkte inkl. Damenliga und Turniere': 'Saison TD : tous les points de la saison, championnat dames et tournois compris',
    'Offizielle Gesamtranglistenpunkte (AFTT)': 'Total officiel des points de classement (AFTT)',
    'Saison: Summe nur aus den Einzelspieltagen der normalen Herren-/Gemischtliga (Astoria A-F)': 'Saison : somme des seules semaines du championnat messieurs/mixte (Astoria A-F)',
    'Anzahl der Spieltage als punkthöchster Spieler in Astoria A-F': 'Nombre de semaines comme meilleur marqueur de points dans Astoria A-F',
    '👑 Siege': '👑 Victoires',
    '{#}× Spieltagsbester (Astoria A-F)': '{#}× meilleur de la semaine (Astoria A-F)',
    'Klicken für Einzel-Details an Spieltag {#}': 'Cliquer pour le détail des simples de la semaine {#}',
    'Klicken für Einzel-Details · Spieltagsbester an Spieltag {#} ({#} Pkt)': 'Cliquer pour le détail des simples · meilleur de la semaine {#} ({#} pts)',
    'Klicken für Damen-Einzel-Details an Spieltag {#}: {#} Pkt': 'Cliquer pour le détail des simples dames de la semaine {#} : {#} pts',
    'Davon in Damenmannschaft erspielt': 'Dont obtenus en équipe dames',
    'Turniere & Critérium · Saison {#}/{#}': 'Tournois & critérium · saison {#}/{#}',
    'Turnier-Teilnahmen:': 'Participations aux tournois :',
    '{#} Veranstaltung': '{#} épreuve',
    '{#} Veranstaltungen': '{#} épreuves',
    'Turnier-Saldo: {#} Pkt': 'Solde tournois : {#} pts',
    'Gesamt Turniere / Critérium': 'Total tournois / critérium',
    'Gesamt Spieltag {#}': 'Total semaine {#}',
    'Offizielle AFTT-Einzelauswertung': 'Évaluation officielle AFTT des simples',
    'Keine Turnier-Einzelspiele gefunden.': 'Aucun simple de tournoi trouvé.',

    // Spielberichte
    'Spieltag {#} ({#} Berichte · Erfasst)': 'Semaine {#} ({#} feuilles · encodées)',
    'Spieltag {#} (Nächster Spieltag · Anstehend)': 'Semaine {#} (prochaine semaine · à venir)',
    'Spieltag {#} (Spielfrei / vor Saisonstart)': 'Semaine {#} (exempt / avant le début de saison)',
    'Spieltag {#} ({#}. Spiel der Damen)': 'Semaine {#} ({#}e match des dames)',
    'Spieltag {#} ({#}. Spiel der Damen · Aktuell)': 'Semaine {#} ({#}e match des dames · actuel)',
    'Spieltag {#} (Winterpause / Spielfrei)': 'Semaine {#} (trêve hivernale / exempt)',
    'Spieltag {#} (Spielfrei)': 'Semaine {#} (exempt)',
    '(Spieltag {#} · {#}. Spiel)': '(semaine {#} · {#}e match)',
    'Spielberichte in Zwischenablage kopieren': 'Copier les feuilles de match',
    'Spielberichte in die Zwischenablage kopiert!': 'Feuilles de match copiées dans le presse-papiers !',
    'Bereit zum Einfügen in Textdokumente oder eine KI.': 'Prêtes à être collées dans un document ou une IA.',
    'Vollständige Spielberichte aller Mannschaften mit allen Einzelergebnissen und Sätzen in die Zwischenablage kopieren': 'Copier dans le presse-papiers les feuilles complètes de toutes les équipes avec tous les simples et sets',
    'Detaillierte Spielberichte': 'Feuilles de match détaillées',
    'Heimspieler': 'Joueurs à domicile',
    'Gastspieler': 'Joueurs visiteurs',
    'Sieg für Astoria': 'Victoire pour Astoria',
    'Niederlage für Astoria': 'Défaite pour Astoria',
    'Unentschieden für Astoria': 'Nul pour Astoria',
    'Spielfrei (Freilos) laut Spielplan an diesem Spieltag.': 'Exempt (bye) selon le calendrier cette semaine.',
    'Spielfrei – Die Meisterschaft der Damenklasse ({#}er-Staffel) begann erst an Spieltag {#}.': 'Exempt – le championnat dames (série de {#}) n’a commencé qu’en semaine {#}.',
    'Noch keine Spielberichte für Spieltag {#} erfasst': 'Aucune feuille de match encodée pour la semaine {#}',
    'Die detaillierten Spielberichtsbögen und Satzstände werden nach den Spielen an Samstagen und Sonntagen von AFTT geladen.': 'Les feuilles de match détaillées et les scores des sets sont chargés depuis l’AFTT après les matchs du samedi et du dimanche.',
    'Geplante Begegnungen für Spieltag {#}:': 'Rencontres prévues en semaine {#} :',
    'Geplante Begegnung:': 'Rencontre prévue :',
    'Der offizielle Spielberichtsbogen wird nach Austragung und Eintragung des Ergebnisses automatisch geladen.': 'La feuille de match officielle sera chargée automatiquement une fois le match joué et le résultat encodé.',
    'Noch keine Spielberichte': 'Pas encore de feuilles de match',
    'Keine Spiele für diesen Spieltag eingetragen (Spielfrei)': 'Aucun match encodé pour cette semaine (exempt)',
    'Kein Ligaspiel an diesem Spieltag (Spielfrei)': 'Pas de match de championnat cette semaine (exempt)',
    '🏖️ Spielfrei – Für diesen Spieltag ist kein Ligaspiel angesetzt.': '🏖️ Exempt – aucun match de championnat n’est prévu cette semaine.',

    // Punkte-Rechner
    'Eigener Spieler (TTC Astoria Kelmis)': 'Votre joueur (TTC Astoria La Calamine)',
    'Spieler auswählen:': 'Choisir le joueur :',
    'Die {#} Einzelbegegnungen gegen [Gegner]': 'Les {#} simples contre [adversaire]',
    '🧮 Punkte berechnen': '🧮 Calculer les points',
    '🔄 Zurücksetzen': '🔄 Réinitialiser',
    'Ergebnis dieses Spieltags': 'Résultat de cette semaine',
    '{#} Matches · {#} Siege · {#} Niederlagen': '{#} matchs · {#} victoires · {#} défaites',
    'Ausgangspunkte:': 'Points de départ :',
    'Neue geschätzte Punkte:': 'Nouveaux points estimés :',
    'Detailübersicht der {#} Einzel': 'Détail des {#} simples',
    'Offizielle AFTT-Berechnung:': 'Calcul officiel AFTT :',
    'Entspricht exakt der Formel von': 'Correspond exactement à la formule de',
    '. Bei Interclubs gilt Koeffizient {#} und ein Verlustfaktor von {#} (bei Niederlagen wird nur {#}% des gegnerischen Gewinnwerts abgezogen).': '. En interclubs, le coefficient est de {#} et le facteur de perte de {#} (en cas de défaite, seuls {#} % de la valeur de gain adverse sont retirés).',
    'Gegner auswählen:': 'Choisir l’adversaire :',
    'Noch kein Gegner ausgewählt': 'Aucun adversaire choisi',
    '— Gegenspieler auswählen —': '— Choisir l’adversaire —',
    '🚫 Kein Spieler (entfällt)': '🚫 Pas de joueur (annulé)',
    '🏆 Sieg': '🏆 Victoire',
    '❌ Niederlage': '❌ Défaite',
    'Wähle einen Gegenspieler im Dropdown': 'Choisissez un adversaire dans la liste',
    'Wähle deine Gegenspieler oben in den Feldern aus.': 'Choisissez vos adversaires dans les champs ci-dessus.',
    '— Noch nicht ausgewählt —': '— Pas encore choisi —',
    'Unsere Spieler': 'Nos joueurs',
    'Ausgewählt:': 'Sélectionné :',
    'Offizielle AFTT-Punkte:': 'Points AFTT officiels :',
    '⭐ Stammspieler': '⭐ Joueurs de base',
    'Match entfällt (Kein Spieler)': 'Match annulé (pas de joueur)',
    'Keine Wertung ({#} Pkt.)': 'Non comptabilisé ({#} pts)',
    'Keine Wertung': 'Non comptabilisé',
    'Normaler Sieg erwartet': 'Victoire normale attendue',
    'Möglicher Exploit / Außenseiter': 'Exploit possible / outsider',
    'Ausgeglichen ({#}–{#} Pkt.)': 'Équilibré ({#}–{#} pts)',
    'Ausgeglichen': 'Équilibré',

    // Vorschau
    'Hinweis zur Bilanz:': 'Remarque sur le bilan :',
    'Jeder Spieler absolviert pro Spieltag genau {#} Einzel. Die Bilanz (z. B. {#}/{#}) zeigt alle Siege aus den bisherigen Spielberichten der laufenden Saison.': 'Chaque joueur dispute exactement {#} simples par semaine. Le bilan (p. ex. {#}/{#}) reprend toutes les victoires des feuilles de match de la saison en cours.',
    'Bei den Damen absolviert jede Spielerin pro Spieltag genau {#} Einzel (sowie {#} Doppel). Die Bilanz zeigt alle Siege aus den bisherigen Spielberichten der laufenden Damen-Saison.': 'Chez les dames, chaque joueuse dispute exactement {#} simples (et {#} double) par semaine. Le bilan reprend toutes les victoires des feuilles de match de la saison dames en cours.',
    'Spieltag {#} · Gegner-Kader & Bilanzen →': 'Semaine {#} · effectif adverse & bilans →',
    '📍 Navigation': '📍 Itinéraire',
    'Keine Spieler für diesen Gegner erfasst': 'Aucun joueur encodé pour cet adversaire',
    'Regelwerk Art. G.{#}': 'Règlement art. G.{#}',
    '📊 AFTT-Handicap-Tabelle': '📊 Tableau des handicaps AFTT',
    'Offizielle Vorgabetabelle für Herren-Wettkämpfe': 'Tableau officiel des handicaps pour les compétitions messieurs',
    'In dieser Tabelle liest man in der linken Spalte (': 'Dans ce tableau, on lit dans la colonne de gauche (',
    'Cl.': 'Clt',
    ') die eigene Klassierung und in der oberen Zeile die Klassierung des Gegners ab. Der Schnittpunkt zeigt die Vorgabe (Handicap-Punkte). Bei einem Sieg erhält man': ') son propre classement et dans la ligne du haut celui de l’adversaire. L’intersection donne le handicap. En cas de victoire, on reçoit',
    '{#} Punkt + Handicap': '{#} point + handicap',
    '(z. B. E{#} gegen D{#}: {#} + {#} = {#} Punkte).': '(p. ex. E{#} contre D{#} : {#} + {#} = {#} points).',

    // Statistiken
    'Punkteprognose': 'Prévision des points',
    'Tabellenprognose': 'Prévision du classement',
    'Rekorde': 'Records',
    'Punkteverlauf': 'Évolution des points',
    'Punkteprognose Saisonende': 'Prévision des points en fin de saison',
    'γ Dämpfung': 'γ amortissement',
    'Formel:': 'Formule :',
    'bisheriger Punkteschnitt pro Spiel × Restspiele × γ': 'moyenne de points par match jusqu’ici × matchs restants × γ',
    'Prognose:': 'Prévision :',
    'bisherige Ergebnisse + Stärke der kommenden Gegner': 'résultats jusqu’ici + force des prochains adversaires',
    'Stammteam': 'Équipe de base',
    'Start': 'Début',
    'Rest': 'Reste',
    'Formel': 'Formule',
    'Prognose': 'Prévision',
    'Klass. jetzt → Ende': 'Clt actuel → fin',
    'Wie wird gerechnet?': 'Comment est-ce calculé ?',
    '(deine Formel): P': '(ta formule) : P',
    'Ende': 'fin',
    'akt': 'act',
    ') / k · γ. k sind die bisher gespielten Einzel, N − k die voraussichtlich noch kommenden Einzel. γ ist oben einstellbar (Standard {#}).': ') / k · γ. k = simples déjà joués, N − k = simples encore attendus. γ est réglable en haut (par défaut {#}).',
    '(mit Gegnerstärke): Für jedes noch ausstehende Spiel des Stammteams werden die voraussichtlichen Gegner aus deren Kader genommen, gewichtet danach, wie oft sie bisher eingesetzt wurden. Für jeden Gegner wird eine Siegchance aus dem Punkteabstand berechnet und mit der persönlichen Form aus den bisherigen Einzeln dieser Saison korrigiert. Daraus und aus der AFTT-Punktetabelle (Sieg/Niederlage, erwartet/unerwartet) ergeben sich die erwarteten Punkte. Die Punkte werden Spiel für Spiel fortgeschrieben, so dass ein Sieg bei steigenden Punkten weniger bringt und eine Niederlage mehr kostet.': '(avec force des adversaires) : pour chaque match restant de l’équipe de base, les adversaires probables sont tirés de leur effectif, pondérés selon leur nombre de sélections. Pour chaque adversaire, une chance de victoire est calculée à partir de l’écart de points, puis corrigée par la forme personnelle des simples de cette saison. Avec le barème AFTT (victoire/défaite, attendue/inattendue), on obtient les points attendus. Les points sont mis à jour match par match : une victoire rapporte moins quand les points montent et une défaite coûte plus.',
    ': nur Spiele des Stammteams (Mannschaft mit den meisten Einsätzen) bis Saisonende × {#} Einzel (Damen {#}). Aushilfen in anderen Mannschaften und Turniere werden nicht hochgerechnet.': ' : uniquement les matchs de l’équipe de base (l’équipe avec le plus de sélections) jusqu’à la fin de saison × {#} simples (dames {#}). Les remplacements dans d’autres équipes et les tournois ne sont pas extrapolés.',
    'Dämpfung für die Formel: {#} = bisheriger Trend läuft unverändert weiter, {#} = nur halb so stark': 'Amortissement de la formule : {#} = la tendance continue telle quelle, {#} = moitié moins forte',
    'Mannschaft mit den meisten Einsätzen. Die Prognose rechnet nur mit deren restlichen Spielen.': 'Équipe avec le plus de sélections. La prévision ne compte que ses matchs restants.',
    'Punkte zu Saisonbeginn': 'Points en début de saison',
    'Aktuelle Punkte': 'Points actuels',
    'Bereits gespielte Einzel (k)': 'Simples déjà joués (k)',
    'Noch zu spielende Einzel im Stammteam laut Spielplan': 'Simples restant à jouer dans l’équipe de base selon le calendrier',
    'Deine Formel: Trend pro Spiel × Restspiele × γ': 'Ta formule : tendance par match × matchs restants × γ',
    'Mit Gegnerstärke der Restspiele': 'Avec la force des adversaires restants',
    'Bilanz bisher:': 'Bilan jusqu’ici :',
    'Einzel gewonnen · spielt bisher genau so stark, wie die Punkte erwarten lassen.': 'simples gagnés · joue jusqu’ici exactement au niveau de ses points.',
    'Einzel gewonnen ·': 'simples gagnés ·',
    'spielt bisher etwa': 'joue jusqu’ici environ',
    'Punkte stärker': 'points au-dessus',
    'Punkte schwächer': 'points en dessous',
    ', als die eigenen Punkte erwarten lassen.': ' de ce que laissent attendre ses points.',
    ', als die eigenen Punkte erwarten lassen': ' de ce que laissent attendre ses points',
    'Prognose nur mit den Restspielen des Stammteams': 'Prévision uniquement avec les matchs restants de l’équipe de base',
    'Keine weiteren Einsätze erwartet.': 'Plus aucune sélection attendue.',
    'Tag': 'Sem.',
    'Ø Pkt': 'Ø pts',
    'Erwartete Siege an diesem Spieltag': 'Victoires attendues cette semaine',
    'Erwartete Punkte an diesem Spieltag': 'Points attendus cette semaine',
    '* Gegnerkader noch unbekannt, geschätzt aus der Klassierung der Gegnermannschaft.': '* Effectif adverse encore inconnu, estimé à partir du classement de l’équipe adverse.',
    'Spieler-Bilanzen': 'Bilans des joueurs',
    'Form': 'Forme',
    'vs. stärker': 'vs plus fort',
    'vs. gleich': 'vs égal',
    'vs. schwächer': 'vs plus faible',
    '{#}. Satz': '{#}e set',
    'Verlängerung': 'Prolongation',
    '{#}:{#} gedreht': '{#}:{#} renversé',
    '{#}:{#} verspielt': '{#}:{#} gâché',
    'Serie': 'Série',
    'Beste Serie': 'Meilleure série',
    'Grundlage: alle ausgewerteten Spielberichte (nur Einzel). Stärker/schwächer nach der Klassierung im Spielbericht.': 'Base : toutes les feuilles de match analysées (simples uniquement). Plus fort/plus faible selon le classement sur la feuille de match.',
    'Siege in den letzten {#} Begegnungen; Pfeil: besser oder schlechter als der Saisonschnitt': 'Victoires lors des {#} derniers matchs ; flèche : mieux ou moins bien que la moyenne de la saison',
    'Gegen besser klassierte Gegner': 'Contre des adversaires mieux classés',
    'Gegen gleich klassierte Gegner': 'Contre des adversaires de même classement',
    'Gegen schlechter klassierte Gegner': 'Contre des adversaires moins bien classés',
    'Spiele, die im {#}. Satz entschieden wurden': 'Matchs décidés au {#}e set',
    'Sätze, die in die Verlängerung gingen (ab {#}:{#})': 'Sets allés en prolongation (à partir de {#}:{#})',
    'Nach {#}:{#} in Sätzen noch gewonnen': 'Gagnés après avoir été menés {#}:{#} en sets',
    'Nach {#}:{#} in Sätzen noch verloren': 'Perdus après avoir mené {#}:{#} en sets',
    'Aktuelle Serie: Siege (S) oder Niederlagen (N) in Folge': 'Série en cours : victoires (V) ou défaites (D) d’affilée',
    'Längste Siegesserie der Saison': 'Plus longue série de victoires de la saison',
    'Siege ohne Satzverlust': 'Victoires sans perdre de set',
    'Niederlagen ohne Satzgewinn': 'Défaites sans gagner de set',
    'Siegquoten je Mannschaft': 'Taux de victoires par équipe',
    'Knapp S–U–N': 'Serrés V–N–D',
    'Siege Heim · Ausw.': 'Victoires dom. · dépl.',
    'Grundlage: alle ausgewerteten Spielberichte. Unentschieden zählen bei der Begegnungsquote halb. Mannschaft antippen zeigt Einsätze, stärkste Aufstellungen und Bilanz nach Position.': 'Base : toutes les feuilles de match analysées. Les nuls comptent pour moitié dans le taux des rencontres. Touchez une équipe pour voir les sélections, les meilleures compositions et le bilan par position.',
    'Bilanz gegen Gegnervereine': 'Bilan contre les clubs adverses',
    'Alle Mannschaften zusammen, gegen alle Teams eines Vereins.': 'Toutes les équipes ensemble, contre toutes les équipes d’un club.',
    'Siege–Unentschieden–Niederlagen': 'Victoires–nuls–défaites',
    'Knappe Begegnungen (höchstens {#} Einzel Unterschied, z.B. {#}:{#}, {#}:{#}, {#}:{#}): Siege–Unentschieden–Niederlagen': 'Rencontres serrées (au plus {#} simples d’écart, p. ex. {#}:{#}, {#}:{#}, {#}:{#}) : victoires–nuls–défaites',
    'Siege Heim / Auswärts': 'Victoires à domicile / en déplacement',
    'Platz Ende': 'Place finale',
    'Jetzt': 'Actuel',
    'Pkt jetzt': 'Pts actuels',
    'Pkt Ende': 'Pts fin',
    'Letzter': 'Dernier',
    'Die Stärke jeder Mannschaft ergibt sich aus ihrem Spielverhältnis (gewonnene zu verlorenen Einzeln) in dieser Saison. Für jede noch offene Begegnung der Division wird daraus die Chance auf Sieg, Unentschieden und Niederlage berechnet ({#}, {#} bzw. {#} Punkt). Der Rest der Saison wird {#}-mal durchgespielt. „Pkt Ende“ ist der Durchschnitt, „Platz {#}“ und „Letzter“ zeigen, in wie vielen Durchläufen die Mannschaft dort gelandet ist. Aufstellungen und Forfaits sind nicht berücksichtigt.': 'La force de chaque équipe découle de son rapport de simples (gagnés/perdus) cette saison. Pour chaque rencontre restante de la division, on en déduit les chances de victoire, de nul et de défaite ({#}, {#} ou {#} point). Le reste de la saison est simulé {#} fois. « Pts fin » est la moyenne, « Place {#} » et « Dernier » indiquent dans combien de simulations l’équipe y termine. Les compositions et les forfaits ne sont pas pris en compte.',
    'Wahrscheinlichkeit für Platz {#}': 'Probabilité de terminer {#}er',
    'Wahrscheinlichkeit für den letzten Platz': 'Probabilité de terminer dernier',
    'Größte Überraschungen (meiste Punkte für einen Sieg)': 'Plus grandes surprises (le plus de points pour une victoire)',
    'Teuerste Niederlagen': 'Défaites les plus coûteuses',
    'Beste Spieltage (Punkte)': 'Meilleures semaines (points)',
    'Spieltag {#} · {#}/{#} Siege': 'Semaine {#} · {#}/{#} victoires',
    'Perfekte Spieltage': 'Semaines parfaites',
    'alle Einzel gewonnen': 'tous les simples gagnés',
    'Höchste Siege der Mannschaften': 'Plus larges victoires des équipes',
    'Längste Spiele (meiste Bälle)': 'Matchs les plus longs (le plus de balles)',
    '{#} Bälle': '{#} balles',
    'Punkte zu Saisonbeginn (Spieltag {#}) und nach jedem Spieltag, nur Interclub. Namen antippen blendet Linien ein oder aus.': 'Points en début de saison (semaine {#}) et après chaque semaine, interclubs uniquement. Touchez un nom pour afficher ou masquer sa ligne.',
    'Punkteverlauf je Spieler': 'Évolution des points par joueur',
    'Stärkste Aufstellungen': 'Meilleures compositions',
    'Aufstellung': 'Composition',
    'Ø Einzel': 'Ø simples',
    'Bilanz nach Position im Spielbericht': 'Bilan par position sur la feuille de match',
    'Position': 'Position',
    'Position {#}': 'Position {#}',
    'Durchschnittlich gewonnene Einzel pro Begegnung': 'Simples gagnés en moyenne par rencontre',
    'Noch keine Tabellen geladen': 'Aucun classement chargé',
    'Noch keine Daten': 'Pas encore de données',
    'Noch kein Spielplan geladen': 'Aucun calendrier chargé',
    'spielfrei': 'exempt',
    'Statistik konnte nicht berechnet werden:': 'Impossible de calculer la statistique :',
    'Diese Statistik konnte nicht berechnet werden.': 'Cette statistique n’a pas pu être calculée.',
    'Noch unvollständig:': 'Encore incomplet :',
  };

  /* Kürzel S/U/N nur in Tabellenköpfen und Statistik-Zellen */
  const SHORT = {
    'S': 'V', 'N': 'D', 'U': 'N', 'S/N': 'V/D', 'S/U/N': 'V/N/D', 'S–U–N': 'V–N–D',
    '{#} S': '{#} V', '{#} N': '{#} D', '{#} U': '{#} N', '{#}S / {#}N': '{#}V / {#}D',
  };
  const SHORT_CTX = 'th, thead, .stats-delta, .stats-num, .col-stat, .aftt-sn-pill';
  /* H/A = Heim/Auswärts → D/E (domicile/extérieur), nur in diesen Kennzeichnungen */
  const HA_CTX = '.aftt-ha-pill, .stats-muted';
  const HA = { 'H': 'D', 'A': 'E' };

  /* ---------- Muster für Texte mit Namen ---------- */
  const team = (s) => s.replace(/\bDamen\b/g, 'Dames');
  const ha = (s) => (s === 'Heim' ? 'Domicile' : s === 'Auswärts' ? 'Déplacement' : s);
  const RULES = [
    [/^Vorschau Astoria (.+)$/, (m) => `Aperçu Astoria ${team(m[1])}`],
    [/^Ergebnisse Astoria (.+)$/, (m) => `Résultats Astoria ${team(m[1])}`],
    [/^Punkteverlauf Astoria (.+)$/, (m) => `Évolution des points Astoria ${team(m[1])}`],
    [/^Tabelle Astoria (.+)$/, (m) => `Classement Astoria ${team(m[1])}`],
    [/^Aufstellung (.+)$/, (m) => `Composition ${team(m[1])}`],
    [/^Gegner: (.+)$/, (m) => `Adversaire : ${m[1]}`],
    [/^Spieltag (\d+) \((.+) · (Heim|Auswärts)\)$/, (m) => `Semaine ${m[1]} (${m[2]} · ${ha(m[3])})`],
    [/^(.+) vs\. (.+) \((Heimspiel|Auswärtsspiel)\)$/, (m) => `${team(m[1])} vs ${team(m[2])} (${m[3] === 'Heimspiel' ? 'à domicile' : 'en déplacement'})`],
    [/^(.+) vs\. (.+) \((Heim|Auswärts)\)$/, (m) => `${team(m[1])} vs ${team(m[2])} (${m[3] === 'Heim' ? 'domicile' : 'déplacement'})`],
    [/^schlägt (.+)$/, (m) => `bat ${m[1]}`],
    [/^verliert gegen (.+)$/, (m) => `perd contre ${m[1]}`],
    [/^(\d+):(\d+) gegen (.+)$/, (m) => `${m[1]}:${m[2]} contre ${m[3]}`],
    [/^gegen (.+)$/, (m) => `contre ${m[1]}`],
    [/^Klicken für Turnier-Details · (.+)$/, (m) => `Cliquer pour le détail des tournois · ${m[1]}`],
    [/^Astoria (.+) hat an Spieltag (\d+) spielfrei$/, (m) => `Astoria ${team(m[1])} est exempt en semaine ${m[2]}`],
    [/^(.+) hat noch nicht gespielt$/, (m) => `${team(m[1])} n’a pas encore joué`],
    [/^Die (\d+) Einzelbegegnungen gegen (.+)$/, (m) => `Les ${m[1]} simples contre ${m[2]}`],
    [/^Theoretische Klassierung laut AFTT-Tabelle: (.+)$/, (m) => `Classement théorique selon le tableau AFTT : ${m[1].replace('aktuell', 'actuel')}`],
    [/^Theoretisch höhere Klassierung erreicht: (.+)$/, (m) => `Classement théorique supérieur atteint : ${m[1].replace('aktuell', 'actuel')}`],
    [/^Offiziell zum Monatswechsel: (.+) · Saisonstart: (.+) · Saison TD: (.+)$/, (m) => `Officiel au changement de mois : ${m[1]} · début de saison : ${m[2]} · saison TD : ${m[3]}`],
    [/^Klicken, um zum Spielbericht \((.+), Spieltag (\d+)\) zu wechseln$/, (m) => `Cliquer pour aller à la feuille de match (${team(m[1])}, semaine ${m[2]})`],
    [/^Direkt zum Spielbericht von (.+) \(Spieltag (\d+)\) springen$/, (m) => `Aller directement à la feuille de match de ${team(m[1])} (semaine ${m[2]})`],
    [/^\((.+), ([\d.,]+) Pkt\) · Spieltag (\d+)$/, (m) => `(${m[1]}, ${m[2]} pts) · semaine ${m[3]}`],
    [/^Klassierung: (.+) · ([\d.,]+) Pkt\.$/, (m) => `Classement : ${m[1]} · ${m[2]} pts`],
    [/^(.+) \((.+) · ([\d.,]+) Pkt\.\)$/, (m) => `${m[1]} (${m[2]} · ${m[3]} pts)`],
    [/^(.+) · (\d+) Begegnungen offen$/, (m) => `${m[1]} · ${m[2]} rencontres à jouer`],
    [/^(.+) · (\d+) Begegnung offen$/, (m) => `${m[1]} · ${m[2]} rencontre à jouer`],
    [/^Spieltag (\d+) · (.+) · (.+)$/, (m) => `Semaine ${m[1]} · ${team(m[2])} · ${m[3]}`],
    [/^(.*) · Spieltag (\d+)$/, (m) => `${m[1]} · semaine ${m[2]}`],
    [/^\(Aktueller Stand · Spieltag (\d+)\)$/, (m) => `(état actuel · semaine ${m[1]})`],
    [/^AFTT Daten aktiv · Spieltag (\d+) \(Aktualisiert: (.+)\)$/, (m) => `Données AFTT actives · semaine ${m[1]} (actualisé : ${m[2]})`],
    [/^Keine Einzel-Details für diesen Spieltag gefunden \(Gesamt: (.+) Pkt\.\)$/, (m) => `Aucun détail des simples trouvé pour cette semaine (total : ${m[1]} pts)`],
    [/^Für Spieltag (\d+) liegen noch keine Spielberichte vor\.$/, (m) => `Pas encore de feuilles de match pour la semaine ${m[1]}.`],
    [/^📋 Spieleraufstellung für$/, () => '📋 La composition de'],
    [/^wird vor Spieltag (\d+) aktualisiert$/, (m) => `sera mise à jour avant la semaine ${m[1]}`],
    [/^Ausgewertet sind (\d+) von (\d+) gespielten Begegnungen dieses Gegners\. Die übrigen werden automatisch nachgeladen\.$/, (m) => `${m[1]} des ${m[2]} rencontres jouées par cet adversaire sont analysées. Les autres seront chargées automatiquement.`],
    [/^⭐ Bereits für Astoria (.+) gespielt \((\d+)\)$/, (m) => `⭐ A déjà joué pour Astoria ${team(m[1])} (${m[2]})`],
    [/^👥 Alle weiteren Astoria-Spieler \((\d+)\)$/, (m) => `👥 Tous les autres joueurs d’Astoria (${m[1]})`],
    [/^👥 Weitere Spieler des Vereins \((\d+)\)$/, (m) => `👥 Autres joueurs du club (${m[1]})`],
    [/^Diff: (.+) Pkt\. \((Du bist stärker|Gegner ist stärker)\)$/, (m) => `Diff : ${m[1]} pts (${m[2] === 'Du bist stärker' ? 'tu es plus fort' : 'l’adversaire est plus fort'})`],
    [/^Sieg: \+(.+) Pkt\. · Niederlage: (.+) Pkt\.$/, (m) => `Victoire : +${m[1]} pts · défaite : ${m[2]} pts`],
    [/^\(Einsatz (\d+)%\)$/, (m) => `(sélection ${m[1]} %)`],
    [/^\(Einsätze in (.+)\)$/, (m) => `(sélections en ${team(m[1])})`],
    [/^([+−-]?\d[\d.,]*) Pkt\.?$/, (m) => `${m[1]} pts`],
    [/^Spieltag (\d+) \((.+)\)$/, (m) => `Semaine ${m[1]} (${m[2]})`],
  ];

  /* ---------- Übersetzung eines Textes ---------- */
  function fill(tpl, nums) {
    let i = 0;
    return tpl.replace(/\{(#|\d+)\}/g, (all, k) => (k === '#' ? (nums[i++] ?? '') : (nums[+k - 1] ?? '')));
  }

  function translateCore(core) {
    if (Object.prototype.hasOwnProperty.call(FR, core)) return FR[core];
    const nums = core.match(NUM_RE) || [];
    if (nums.length) {
      const key = core.replace(NUM_RE, '{#}');
      if (Object.prototype.hasOwnProperty.call(FR, key)) return fill(FR[key], nums);
    }
    for (const [re, fn] of RULES) {
      const m = core.match(re);
      if (m) return fn(m);
    }
    if (/\bAstoria Damen\b/.test(core)) return core.replace(/\bAstoria Damen\b/g, 'Astoria Dames');
    return null;
  }

  const HAS_LETTER = /[A-Za-zÄÖÜäöüß]/;
  function translateShort(core) {
    if (Object.prototype.hasOwnProperty.call(SHORT, core)) return SHORT[core];
    const nums = core.match(NUM_RE) || [];
    const key = core.replace(NUM_RE, '{#}');
    return Object.prototype.hasOwnProperty.call(SHORT, key) ? fill(SHORT[key], nums) : null;
  }

  function translateText(text, parentEl) {
    if (!text || !HAS_LETTER.test(text)) return null;
    const m = text.match(/^(\s*)([\s\S]*?)(\s*)$/);
    const core = m[2].replace(/\s+/g, ' ');
    if (!core) return null;
    let out = null;
    if (core.length <= 12 && parentEl && parentEl.closest && parentEl.closest(SHORT_CTX)) out = translateShort(core);
    if (out === null && core.length === 1 && parentEl && parentEl.closest && parentEl.closest(HA_CTX)) out = HA[core] || null;
    if (out === null) out = translateCore(core);
    if (out === null || out === core) return null;
    return m[1] + out + m[3];
  }

  /* ---------- DOM ---------- */
  let lang = 'de';
  let busy = false;
  const textOrig = new WeakMap();   // Text-Knoten → { de, fr }
  const attrOrig = new WeakMap();   // Element → { attr: { de, fr } }
  const ATTRS = ['title', 'placeholder', 'aria-label', 'alt', 'label'];
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'CODE']);

  function handleText(node) {
    const p = node.parentNode;
    if (!p || SKIP.has(p.nodeName) || (p.closest && p.closest('[data-no-i18n]'))) return;
    const rec = textOrig.get(node);
    const cur = node.nodeValue;
    if (rec && cur === rec.fr) {
      if (lang === 'de') node.nodeValue = rec.de;
      return;
    }
    // neuer deutscher Text (oder noch nie gesehen)
    const de = cur;
    const fr = translateText(de, p);
    if (fr === null) { textOrig.delete(node); return; }
    textOrig.set(node, { de, fr });
    if (lang === 'fr') node.nodeValue = fr;
  }

  function handleAttrs(el) {
    if (!el.getAttribute) return;
    let recs = attrOrig.get(el);
    for (const a of ATTRS) {
      if (!el.hasAttribute(a)) continue;
      const cur = el.getAttribute(a);
      const rec = recs && recs[a];
      if (rec && cur === rec.fr) {
        if (lang === 'de') el.setAttribute(a, rec.de);
        continue;
      }
      if (rec && lang === 'de' && cur === rec.de) continue;
      const fr = translateText(cur);
      if (fr === null) { if (rec) delete recs[a]; continue; }
      if (!recs) { recs = {}; attrOrig.set(el, recs); }
      recs[a] = { de: cur, fr };
      if (lang === 'fr') el.setAttribute(a, fr);
    }
  }

  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) { handleText(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    if (root.nodeType === 1) {
      if (SKIP.has(root.nodeName)) return;
      handleAttrs(root);
    }
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.nodeType === 1 && SKIP.has(n.nodeName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    let n;
    while ((n = tw.nextNode())) {
      if (n.nodeType === 3) handleText(n);
      else handleAttrs(n);
    }
  }

  function run(fn) {
    busy = true;
    try { fn(); } finally { observer.takeRecords(); busy = false; }
  }

  const observer = new MutationObserver((muts) => {
    if (busy) return;
    run(() => {
      for (const m of muts) {
        if (m.type === 'characterData') handleText(m.target);
        else if (m.type === 'attributes') handleAttrs(m.target);
        else m.addedNodes.forEach(walk);
      }
    });
  });

  function startObserver() {
    observer.observe(document.documentElement, {
      subtree: true, childList: true, characterData: true,
      attributes: true, attributeFilter: ATTRS,
    });
  }

  /* ---------- alert() und Zwischenablage-Hinweise ---------- */
  const origAlert = window.alert ? window.alert.bind(window) : null;
  if (origAlert) {
    window.alert = function (msg) {
      if (lang === 'fr' && typeof msg === 'string') {
        msg = msg.split('\n').map((l) => translateText(l) || l).join('\n');
      }
      return origAlert(msg);
    };
  }

  /* ---------- Umschalter ---------- */
  function setLang(next, save) {
    lang = next === 'fr' ? 'fr' : 'de';
    if (save) { try { localStorage.setItem(STORAGE_KEY, lang); } catch (e) { /* ignore */ } }
    document.documentElement.lang = lang;
    run(() => walk(document.documentElement));
    document.querySelectorAll('.lang-switch button').forEach((b) => {
      const on = b.dataset.lang === lang;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    document.dispatchEvent(new CustomEvent('astoria:langchange', { detail: { lang } }));
  }

  function buildSwitch() {
    const wrap = document.querySelector('.intro-title-wrap') || document.querySelector('.intro-section');
    if (!wrap || document.querySelector('.lang-switch')) return;
    const box = document.createElement('div');
    box.className = 'lang-switch';
    box.setAttribute('role', 'group');
    box.setAttribute('data-no-i18n', '');
    box.setAttribute('aria-label', 'Sprache / Langue');
    box.innerHTML = '<button type="button" data-lang="de" title="Deutsch">DE</button><button type="button" data-lang="fr" title="Français">FR</button>';
    box.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-lang]');
      if (b && b.dataset.lang !== lang) setLang(b.dataset.lang, true);
    });
    wrap.appendChild(box);
  }

  function initialLang() {
    try {
      const s = localStorage.getItem(STORAGE_KEY);
      if (s === 'de' || s === 'fr') return s;
    } catch (e) { /* ignore */ }
    const nav = (navigator.languages && navigator.languages[0]) || navigator.language || '';
    return /^fr/i.test(nav) ? 'fr' : 'de';
  }

  function init() {
    buildSwitch();
    startObserver();
    setLang(initialLang(), false);
  }

  window.AstoriaI18n = { translate: translateText, setLang, get lang() { return lang; } };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
