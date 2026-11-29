"use strict";

(() => {
  // Preserve the first-pass app functions before extending them.
  const baseUpdateMetrics = window.updateMetrics;
  window.updateMetrics = function updateMetricsWithVerifiedRoomCount() {
    if (typeof baseUpdateMetrics === "function") baseUpdateMetrics();

    // Never use /roomstatus/pcount for the live MKWii room total: that upstream
    // counter is not the same thing as the current room snapshot / peak metric.
    const snapshotCount = state.roomStatus && Number.isFinite(Number(state.roomStatus.totalPlayers))
      ? Number(state.roomStatus.totalPlayers)
      : state.rooms.reduce((sum, room) => sum + roomPlayers(room).length, 0);
    const peak = state.roomStats && state.roomStats.peakPlayersAllTime;
    const todayPeak = state.roomStats && state.roomStats.peakPlayersToday;

    $("#metricPlayers").textContent = fmt(snapshotCount);
    $("#metricPlayersFoot").textContent =
      "Current room snapshot · all-time peak " + fmt(peak) +
      (todayPeak == null ? "" : " · today " + fmt(todayPeak));
  };

  function winCountList(items) {
    const list = analyticsItems(items, 8);
    if (!list.length) return '<div class="empty-state">NO WIN-COUNT DATA</div>';
    return '<div class="rank-list">' + list.map((item, index) =>
      '<div class="rank-row"><span class="rank-number">' + String(index + 1).padStart(2, "0") +
      '</span><span class="rank-name">' + esc(item.name) +
      '<div class="subnote">' + fmt(item.raceCount) + ' races · ' + (Number(item.winRate) || 0).toFixed(1) + '% win rate</div></span>' +
      '<span class="rank-value">' + fmt(item.winCount) + ' WINS</span></div>'
    ).join("") + '</div>';
  }

  const baseRenderMeta = window.renderMeta;
  window.renderMeta = function renderMetaWithCompleteArchiveStats() {
    const html = typeof baseRenderMeta === "function" ? baseRenderMeta() : "";
    const g = state.globalStats || {};
    const rooms = state.roomStats || {};
    const players = state.leaderboardStats || {};
    const summary = [
      [selectedRangeLabel() + " RACES", g.totalRacesTracked],
      [selectedRangeLabel() + " RACERS", g.uniquePlayersCount],
      ["ARCHIVE TRACKED SINCE", g.trackedSince ? shortDate(g.trackedSince) : "—"],
      ["CURRENT PLAYERS", rooms.totalPlayers],
      ["CURRENT ROOMS", rooms.totalRooms],
      ["LEADERBOARD PROFILES", players.totalPlayers],
      ["LEADERBOARD UPDATED", players.lastUpdated ? ago(players.lastUpdated) : null],
      ["ROOM SNAPSHOT UPDATED", rooms.lastUpdated ? ago(rooms.lastUpdated) : null],
      ["SUSPICIOUS PROFILES", players.suspiciousPlayers],
      ["ALL-TIME POPULATION PEAK", rooms.peakPlayersAllTime],
      ["TODAY'S POPULATION PEAK", rooms.peakPlayersToday],
      ["PUBLIC ROOMS NOW", rooms.publicRooms],
      ["PRIVATE ROOMS NOW", rooms.privateRooms],
      ["STABLE VR MULTIPLIER", state.vrMultipliers && state.vrMultipliers.stable == null ? null : state.vrMultipliers.stable + "×"],
      ["BETA VR MULTIPLIER", state.vrMultipliers && state.vrMultipliers.beta == null ? null : state.vrMultipliers.beta + "×"]
    ];
    const summaryHtml = '<section class="panel meta-archive-panel"><div class="panel-head"><div class="panel-title"><strong>RWFC archive and live snapshot</strong><small>Lifetime race archive alongside current room statistics and leaderboard coverage</small></div><span class="panel-kicker">SOURCE DATA</span></div><div class="panel-body"><div class="meta-archive-grid">' +
      summary.map(([label, value]) => '<div class="meta-archive-stat"><span>' + esc(label) + '</span><b>' + (value == null ? "—" : label === "TRACKED SINCE" || label.includes("UPDATED") || label.includes("MULTIPLIER") ? esc(value) : fmt(value)) + '</b></div>').join("") +
      '</div></div></section>';
    const counts = '<div class="section-spacer"></div><div class="lower-grid">' +
      '<section class="panel"><div class="panel-head"><div class="panel-title"><strong>Character wins</strong><small>Sorted by total first-place finishes</small></div><span class="panel-kicker">WIN COUNT</span></div><div class="panel-body">' + winCountList(g.topCharactersByWinCount) + '</div></section>' +
      '<section class="panel"><div class="panel-head"><div class="panel-title"><strong>Vehicle wins</strong><small>Sorted by total first-place finishes</small></div><span class="panel-kicker">WIN COUNT</span></div><div class="panel-body">' + winCountList(g.topVehiclesByWinCount) + '</div></section>' +
      '<section class="panel"><div class="panel-head"><div class="panel-title"><strong>Combo wins</strong><small>Sorted by total first-place finishes</small></div><span class="panel-kicker">WIN COUNT</span></div><div class="panel-body">' + winCountList(g.topCombosByWinCount) + '</div></section>' +
      '<section class="panel"><div class="panel-head"><div class="panel-title"><strong>Character win rates</strong><small>Win percentage by character</small></div><span class="panel-kicker">WIN RATE</span></div><div class="panel-body">' + rateList(g.topCharactersByWinRate) + '</div></section>' +
      '<section class="panel"><div class="panel-head"><div class="panel-title"><strong>Vehicle win rates</strong><small>Win percentage by vehicle</small></div><span class="panel-kicker">WIN RATE</span></div><div class="panel-body">' + rateList(g.topVehiclesByWinRate) + '</div></section>' +
      '<section class="panel"><div class="panel-head"><div class="panel-title"><strong>Combo win rates</strong><small>Win percentage by exact setup</small></div><span class="panel-kicker">WIN RATE</span></div><div class="panel-body">' + rateList(g.topCombosByWinRate) + '</div></section></div>';
    const days = safeList(g.racesByDayOfWeek);
    const activity = days.length
      ? '<section class="panel"><div class="panel-head"><div class="panel-title"><strong>Race totals by weekday</strong><small>All-time recorded races grouped by UTC weekday</small></div><span class="panel-kicker">ALL-TIME</span></div><div class="panel-body">' + barChart(days, "dayName", "raceCount") + '</div></section>'
      : "";
    return summaryHtml + html + counts + '<div class="section-spacer"></div>' + activity;
  };

  const basePlayerDetail = window.playerDetail;
  window.playerDetail = function playerDetailWithTrackBreakdown(player, stats, analytics, history, results) {
    const html = typeof basePlayerDetail === "function"
      ? basePlayerDetail(player, stats, analytics, history, results)
      : "";
    const tracks = analyticsItems(analytics && analytics.trackPerformance, 8);
    const positions = safeList(analytics && analytics.finishPositionDistribution);
    const trackRows = tracks.map(track =>
      '<div class="rank-row"><span class="rank-name">' + esc(courseDisplayName(track.trackName, track.courseId != null ? track.courseId : track.trackId)) + '<div class="subnote">' + fmt(track.raceCount) + ' races · avg finish ' + (Number(track.avgFinishPos) || 0).toFixed(2) + '</div></span><span class="rank-value">' + (Number(track.winRate) || 0).toFixed(1) + '% wins</span></div>'
    ).join("");
    const positionRows = positions.map(item =>
      '<div class="rank-row"><span class="rank-name">Place #' + fmt(item.position) + '</span><span class="rank-value">' + fmt(item.count) + ' finishes</span></div>'
    ).join("");
    const badgeResult = results && results[4];
    const badgeList = badgeResult && badgeResult.status === "fulfilled"
      ? safeList(badgeResult.value && badgeResult.value.badges)
      : [];
    const badgeBlock = '<section class="detail-section"><h3>Player badges</h3>' +
      (badgeResult && badgeResult.status === "fulfilled"
        ? badgeList.length
          ? '<div class="badge-id-list">' + badgeList.map(id => '<span class="badge-id">BADGE #' + fmt(id) + '</span>').join("") + '</div>'
          : '<div class="empty-state">NO BADGES RECORDED</div>'
        : '<div class="empty-state">BADGE DATA UNAVAILABLE</div>') + '</section>';
    return html +
      '<section class="detail-section"><h3>Track-by-track performance</h3>' + (trackRows ? '<div class="rank-list">' + trackRows + '</div>' : '<div class="empty-state">NO TRACK BREAKDOWN AVAILABLE</div>') + '</section>' +
      '<section class="detail-section"><h3>Finish position distribution</h3>' + (positionRows ? '<div class="rank-list">' + positionRows + '</div>' : '<div class="empty-state">NO FINISH DISTRIBUTION AVAILABLE</div>') + '</section>' +
      badgeBlock;
  };

  // Time-trial data uses its own profile IDs and categories, separate from online VR.
  state.ttTracks = [];
  state.ttWorldRecords = [];
  state.ttLeaderboard = null;
  state.ttRankings = [];
  state.ttSelectedTrack = null;
  state.ttPage = 1;
  state.ttPages = 1;
  state.ttLoaded = false;
  state.ttFilters = {
    cc: "150",
    glitchAllowed: "true",
    shroomless: "all",
    vehicle: "all",
    category: "all",
    mode: "regular"
  };

  function ttQuery(includeCategory) {
    const query = new URLSearchParams({
      cc: state.ttFilters.cc,
      glitchAllowed: state.ttFilters.glitchAllowed
    });
    if (state.ttFilters.shroomless !== "all") query.set("shroomless", state.ttFilters.shroomless);
    if (state.ttFilters.vehicle !== "all") query.set("vehicle", state.ttFilters.vehicle);
    if (includeCategory && state.ttFilters.category !== "all") query.set("trackCategory", state.ttFilters.category);
    return query;
  }

  function ttVisibleTracks() {
    return safeList(state.ttTracks)
      .filter(track => !track.isHidden && (state.ttFilters.category === "all" || track.category === state.ttFilters.category))
      .sort((a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0));
  }

  function ttTime(value) {
    return value == null ? "—" : esc(value);
  }

  function ttRecordRows() {
    const records = new Map(safeList(state.ttWorldRecords).map(record => [Number(record.trackId), record.activeWorldRecord || null]));
    const tracks = ttVisibleTracks();
    if (!tracks.length) return '<tr><td colspan="7" class="muted">No tracks were returned for this category.</td></tr>';
    return tracks.map(track => {
      const record = records.get(Number(track.id));
      return '<tr>' +
        '<td><button class="player-link" data-action="tt-track" data-id="' + fmt(track.id) + '">' + esc(track.name) + '</button> <span class="tag">' + esc(track.category) + '</span></td>' +
        '<td class="mono">' + fmt(track.courseId) + '</td>' +
        '<td class="mono">' + fmt(track.laps) + '</td>' +
        '<td>' + (track.supportsGlitch ? '<span class="tag">SUPPORTED</span>' : '<span class="muted">NO</span>') + '</td>' +
        '<td class="mono lime">' + (record ? ttTime(record.finishTimeDisplay) : '<span class="muted">NO RECORD</span>') + '</td>' +
        '<td>' + (record ? esc(record.playerName) : "—") + '</td>' +
        '<td class="mono muted">' + (record ? shortDate(record.dateSet) : "—") + '</td>' +
      '</tr>';
    }).join("");
  }

  function ttSubmissionRows() {
    const submissions = safeList(state.ttLeaderboard && state.ttLeaderboard.submissions);
    if (!submissions.length) return '<tr><td colspan="8" class="muted">No submissions returned for this track and filter combination.</td></tr>';
    return submissions.map((entry, index) => {
      const rank = entry.rank == null ? index + 1 : entry.rank;
      const flags = [entry.glitch ? "GLITCH" : "NO GLITCH", entry.shroomless ? "SHROOMLESS" : "MUSHROOMS", entry.isFlap ? "FLAP" : "3-LAP"];
      return '<tr>' +
        '<td class="mono lime">#' + fmt(rank) + '</td>' +
        '<td><button class="player-link" data-action="tt-player" data-id="' + fmt(entry.ttProfileId) + '">' + esc(entry.playerName || entry.miiName || "Unknown") + '</button>' + (entry.countryAlpha2 ? ' <span class="muted">' + esc(entry.countryAlpha2) + '</span>' : '') + '</td>' +
        '<td class="mono">' + ttTime(entry.finishTimeDisplay) + '</td>' +
        '<td class="mono">' + fmt(entry.characterId) + '</td>' +
        '<td class="mono">' + fmt(entry.vehicleId) + '</td>' +
        '<td class="mono">' + ttTime(entry.fastestLapDisplay) + '</td>' +
        '<td class="mono muted">' + shortDate(entry.dateSet) + '</td>' +
        '<td>' + flags.map(flag => '<span class="tag">' + esc(flag) + '</span>').join(" ") +
          (entry.hasGhostFile ? ' <button class="quiet-button" data-action="download-ghost" data-id="' + fmt(entry.id) + '">GHOST ↓</button>' : '') +
        '</td>' +
      '</tr>';
    }).join("");
  }

  function ttRankingRows() {
    const players = analyticsItems(state.ttRankings, 10);
    if (!players.length) return '<div class="empty-state">NO TIME-TRIAL PLAYER RANKINGS AVAILABLE</div>';
    return '<div class="rank-list">' + players.map(player =>
      '<div class="rank-row"><span class="rank-number">#' + fmt(player.rank) + '</span><span class="rank-name"><button class="player-link" data-action="tt-player" data-id="' + fmt(player.ttProfileId) + '">' + esc(player.displayName) + '</button></span><span class="rank-value">' + fmt(player.worldRecordCount) + ' WR</span></div>'
    ).join("") + '</div>';
  }


  let externalTTData = null;
  let externalTTLoading = false;
  let externalTTError = "";
  let externalTTLoadPromise = null;
  let externalTTSource = "mkwleaderboards";
  let externalTTTrackId = "1";

  function externalTTTracks() {
    return safeList(externalTTData && externalTTData.sources && externalTTData.sources.mkwleaderboards && externalTTData.sources.mkwleaderboards.tracks)
      .filter(track => track && Array.isArray(track.records))
      .sort((a, b) => Number(a.id) - Number(b.id));
  }

  function externalTTSelectedRecords() {
    const sources = externalTTData && externalTTData.sources || {};
    if (externalTTSource === "mkwleaderboards") {
      const track = externalTTTracks().find(item => String(item.id) === String(externalTTTrackId));
      return safeList(track && track.records);
    }
    if (externalTTSource === "mkwrs") return safeList(sources.mkwrs && sources.mkwrs.records);
    if (externalTTSource === "chadsoft-original") return safeList(sources.chadsoft && sources.chadsoft.original && sources.chadsoft.original.tracks);
    if (externalTTSource === "chadsoft-custom") return safeList(sources.chadsoft && sources.chadsoft.custom && sources.chadsoft.custom.tracks);
    return [];
  }

  function externalTTRows(records, source) {
    if (!records.length) return '<tr><td colspan="8" class="muted">No imported records are available for this source yet.</td></tr>';
    if (source === "mkwleaderboards") {
      return records.map(record => '<tr><td class="mono lime">#' + fmt(record.rank) + '</td>' +
        '<td>' + esc(record.player || "Unknown") + (record.country ? ' <span class="muted">' + esc(record.country) + '</span>' : '') + '</td>' +
        '<td class="mono lime">' + esc(record.time || "—") + '</td>' +
        '<td class="mono muted">' + esc(record.splits || "—") + '</td>' +
        '<td class="mono muted">' + esc(record.date || "—") + '</td></tr>').join("");
    }
    if (source === "mkwrs") {
      return records.map(record => '<tr><td>' + esc(record.track || "—") + '</td>' +
        '<td class="mono lime">' + esc(record.time || "—") + '</td>' +
        '<td>' + esc(record.player || "—") + '</td>' +
        '<td>' + esc(record.miiName || "—") + '</td>' +
        '<td>' + esc(record.country || "—") + '</td>' +
        '<td class="mono muted">' + esc(record.date || "—") + '</td>' +
        '<td>' + esc(record.character || "—") + '</td>' +
        '<td>' + esc(record.vehicle || "—") + '</td></tr>').join("");
    }
    return records.map(record => '<tr><td>' + esc(record.name || "—") + '</td>' +
      '<td class="mono">' + fmt(record.ghosts) + '</td>' +
      '<td class="mono">' + fmt(record.players) + '</td>' +
      '<td class="mono lime">' + esc(record.fastestTime || "—") + '</td>' +
      '<td class="mono muted">' + esc(record.lastChanged || "—").slice(0, 10) + '</td>' +
      '<td class="mono muted">' + esc(record.recordSet || "—").slice(0, 10) + '</td></tr>').join("");
  }

  function externalTTTableHead(source) {
    if (source === "mkwleaderboards") return '<tr><th>RANK</th><th>PLAYER</th><th>TIME</th><th>LAP SPLITS</th><th>DATE</th></tr>';
    if (source === "mkwrs") return '<tr><th>TRACK</th><th>WORLD RECORD</th><th>PLAYER</th><th>MII NAME</th><th>COUNTRY</th><th>SET</th><th>CHARACTER</th><th>VEHICLE</th></tr>';
    return '<tr><th>TRACK / CATEGORY</th><th>GHOSTS</th><th>UNIQUE PLAYERS</th><th>FASTEST TIME</th><th>LAST UPDATED</th><th>RECORD SET</th></tr>';
  }

  function renderExternalTTPanel() {
    const tracks = externalTTTracks();
    const records = externalTTSelectedRecords();
    const selectedTrack = tracks.find(track => String(track.id) === String(externalTTTrackId));
    const updated = externalTTData && externalTTData.fetchedAt ? shortDate(externalTTData.fetchedAt) : "—";
    const sourceSelect = '<select id="ttExternalSource" class="filter-control" aria-label="External leaderboard source">' +
      '<option value="mkwleaderboards"' + (externalTTSource === "mkwleaderboards" ? " selected" : "") + '>MKWLeaderboards · No Shortcut</option>' +
      '<option value="mkwrs"' + (externalTTSource === "mkwrs" ? " selected" : "") + '>MKWRS · Current World Records</option>' +
      '<option value="chadsoft-original"' + (externalTTSource === "chadsoft-original" ? " selected" : "") + '>CTGP-R · Original Tracks</option>' +
      '<option value="chadsoft-custom"' + (externalTTSource === "chadsoft-custom" ? " selected" : "") + '>CTGP-R · Custom Tracks</option></select>';
    const trackSelect = externalTTSource === "mkwleaderboards"
      ? '<select id="ttExternalTrack" class="filter-control" aria-label="MKWLeaderboards track">' +
        tracks.map(track => '<option value="' + fmt(track.id) + '"' + (String(track.id) === String(externalTTTrackId) ? " selected" : "") + '>' + esc(track.name) + '</option>').join("") + '</select>'
      : "";
    let note = "Independent community rankings are shown separately from Retro WFC submissions.";
    if (externalTTSource === "mkwleaderboards") note = "No Shortcut rankings · up to 100 ranked players for each original Mario Kart Wii track.";
    else if (externalTTSource === "mkwrs") note = "Current community-verified 3-lap world records · separate from full submission rankings.";
    else if (externalTTSource === "chadsoft-original") note = "CTGP-R original-track summary · ghost volume, unique players and fastest submitted times.";
    else if (externalTTSource === "chadsoft-custom") note = "CTGP-R custom-track summary · source categories and record counts remain intact.";
    let content = "";
    if (externalTTLoading && !externalTTData) content = '<div class="empty-state"><span class="loader"></span> Fetching imported community leaderboards…</div>';
    else if (externalTTError && !externalTTData) content = '<div class="empty-state">EXTERNAL TT DATA UNAVAILABLE · ' + esc(externalTTError) + '</div>';
    else if (!records.length) content = '<div class="empty-state">NO IMPORTED ROWS FOR THIS SOURCE.</div>';
    else content = '<div class="table-wrap"><table id="ttExternalTable" class="data-table"><thead>' + externalTTTableHead(externalTTSource) + '</thead><tbody>' + externalTTRows(records, externalTTSource) + '</tbody></table></div>';
    const sourceMeta = externalTTData && externalTTData.sources && externalTTData.sources.mkwleaderboards;
    const status = sourceMeta ? fmt(sourceMeta.trackCount) + '/32 TRACKS · ' + fmt(sourceMeta.totalImportedRecords) + ' TIMES' : "COMMUNITY FEEDS";
    const summary = externalTTSource === "mkwleaderboards" && selectedTrack
      ? selectedTrack.name + " · " + fmt(selectedTrack.totalEntries) + " source entries · " + records.length + " imported"
      : records.length + " rows";
    return '<section class="panel tt-external-panel"><div class="panel-head"><div class="panel-title"><strong>Community time-trial leaderboards</strong><small>' + esc(note) + '</small></div><span class="panel-kicker">' + status + '</span></div>' +
      '<div class="panel-body"><div class="tt-external-toolbar">' + sourceSelect + trackSelect +
      '<input id="ttExternalSearch" class="searchbar" type="search" placeholder="Search this leaderboard…" aria-label="Search external TT leaderboard">' +
      '<button type="button" class="quiet-button" data-action="tt-external-export"' + (!records.length ? ' disabled' : '') + '>EXPORT CSV ↓</button></div>' +
      '<div class="tt-external-summary"><span>' + esc(summary) + '</span><span>UPDATED ' + esc(updated) + '</span></div>' +
      content + '<div class="table-actions"><span class="subnote">Imported independently; rankings and categories are never merged across sources.</span></div></div></section>';
  }

  async function loadExternalTTData() {
    if (externalTTData || externalTTLoading) return externalTTLoadPromise;
    externalTTLoading = true;
    externalTTError = "";
    if (state.view === "time-trials") window.renderView();
    externalTTLoadPromise = (async () => {
      try {
        const response = await fetch("external-tt-data.json?v=embedded-community-tt-boards-20261129", { cache: "no-store" });
        if (!response.ok) throw new Error("HTTP " + response.status);
        externalTTData = await response.json();
        const firstTrack = externalTTTracks().find(track => track.records && track.records.length);
        if (firstTrack) externalTTTrackId = String(firstTrack.id);
      } catch (error) {
        externalTTError = String(error && error.message || error);
      } finally {
        externalTTLoading = false;
        if (state.view === "time-trials") window.renderView();
      }
    })();
    return externalTTLoadPromise;
  }

  window.renderCommunityTTBoards = function renderCommunityTTBoards() {
    return renderExternalTTPanel();
  };
  window.loadCommunityTTBoards = function loadCommunityTTBoards() {
    return loadExternalTTData();
  };

  function renderTimeTrials() {
    const tracks = ttVisibleTracks();
    const selected = tracks.find(track => Number(track.id) === Number(state.ttSelectedTrack)) || tracks[0] || null;
    const leaderboard = state.ttLeaderboard;
    const filters = state.ttFilters;
    const recordsCount = safeList(state.ttWorldRecords).filter(record => !!record.activeWorldRecord).length;
    const recordCountLabel = state.ttWorldRecords.length ? fmt(recordsCount) : "—";
    const trackTitle = selected ? selected.name : "Select a track";
    const ttModeLabel = filters.mode === "flap" ? "FASTEST LAP" : "3-LAP TIMES";
    const loading = !state.ttLoaded ? '<div class="loading-state"><span class="loader"></span> Connecting to time-trial records…</div>' : '';
    return loading +
      '<div class="metric-grid">' +
        '<div class="metric-card"><div class="metric-label">TT TRACKS <span class="metric-symbol">◈</span></div><div class="metric-value">' + fmt(tracks.length) + '</div><div class="metric-foot">Visible retro + custom tracks</div></div>' +
        '<div class="metric-card"><div class="metric-label">ACTIVE WORLD RECORDS <span class="metric-symbol">♛</span></div><div class="metric-value">' + recordCountLabel + '</div><div class="metric-foot">' + esc(filters.cc) + 'cc · selected filters</div></div>' +
        '<div class="metric-card"><div class="metric-label">TRACK SUBMISSIONS <span class="metric-symbol">⌁</span></div><div class="metric-value">' + (leaderboard ? fmt(leaderboard.totalSubmissions) : "—") + '</div><div class="metric-foot">' + esc(trackTitle) + '</div></div>' +
        '<div class="metric-card"><div class="metric-label">CURRENT BEST <span class="metric-symbol">◷</span></div><div class="metric-value">' + (leaderboard && leaderboard.fastestLapDisplay ? ttTime(leaderboard.fastestLapDisplay) : "—") + '</div><div class="metric-foot">' + ttModeLabel + '</div></div>' +
      '</div>' +
      '<section class="panel"><div class="panel-head"><div class="panel-title"><strong>Time trial filters</strong><small>Filter world records and per-track submissions. TT supports 150cc and 200cc categories.</small></div><span class="panel-kicker">RECORD LAB</span></div><div class="panel-body">' +
        '<form id="ttFilterForm" class="toolbar">' +
          '<select id="ttCc" class="filter-control" aria-label="Engine class"><option value="150"' + (filters.cc === "150" ? " selected" : "") + '>150 CC</option><option value="200"' + (filters.cc === "200" ? " selected" : "") + '>200 CC</option></select>' +
          '<select id="ttMode" class="filter-control" aria-label="Leaderboard mode"><option value="regular"' + (filters.mode === "regular" ? " selected" : "") + '>3-LAP TIMES</option><option value="flap"' + (filters.mode === "flap" ? " selected" : "") + '>FASTEST LAPS</option></select>' +
          '<select id="ttGlitch" class="filter-control" aria-label="Glitch category"><option value="true"' + (filters.glitchAllowed === "true" ? " selected" : "") + '>GLITCHES ALLOWED</option><option value="false"' + (filters.glitchAllowed === "false" ? " selected" : "") + '>NO GLITCH</option></select>' +
          '<select id="ttShroomless" class="filter-control" aria-label="Shroomless filter"><option value="all"' + (filters.shroomless === "all" ? " selected" : "") + '>ALL MUSHROOM</option><option value="only"' + (filters.shroomless === "only" ? " selected" : "") + '>SHROOMLESS ONLY</option><option value="exclude"' + (filters.shroomless === "exclude" ? " selected" : "") + '>EXCLUDE SHROOMLESS</option></select>' +
          '<select id="ttVehicle" class="filter-control" aria-label="Vehicle type"><option value="all"' + (filters.vehicle === "all" ? " selected" : "") + '>ALL VEHICLES</option><option value="karts"' + (filters.vehicle === "karts" ? " selected" : "") + '>KARTS</option><option value="bikes"' + (filters.vehicle === "bikes" ? " selected" : "") + '>BIKES</option></select>' +
          '<select id="ttCategory" class="filter-control" aria-label="Track category"><option value="all"' + (filters.category === "all" ? " selected" : "") + '>ALL TRACKS</option><option value="retro"' + (filters.category === "retro" ? " selected" : "") + '>RETRO</option><option value="custom"' + (filters.category === "custom" ? " selected" : "") + '>CUSTOM</option></select>' +
          '<button class="primary-button" type="submit">APPLY FILTERS ↗</button>' +
        '</form>' +
      '</div></section>' +
      '<div class="section-spacer"></div>' +
      '<section class="panel"><div class="panel-head"><div class="panel-title"><strong>Track world records</strong><small>Current fastest recorded submissions for every track in the selected category</small></div><span class="panel-kicker">' + esc(filters.cc) + 'CC</span></div><div class="table-wrap"><table class="data-table"><thead><tr><th>TRACK / CATEGORY</th><th>COURSE ID</th><th>LAPS</th><th>GLITCH SUPPORT</th><th>WORLD RECORD</th><th>PLAYER</th><th>SET</th></tr></thead><tbody>' + ttRecordRows() + '</tbody></table></div></section>' +
      '<div class="section-spacer"></div>' +
      '<div class="dashboard-grid">' +
        '<section class="panel"><div class="panel-head"><div class="panel-title"><strong>' + esc(trackTitle) + ' // ' + ttModeLabel + '</strong><small>' + (leaderboard ? fmt(leaderboard.totalSubmissions) + ' submitted times' : 'Choose a track above to load the leaderboard') + '</small></div><div class="toolbar">' + (selected ? '<button class="quiet-button" data-action="tt-history" data-id="' + fmt(selected.id) + '">WR HISTORY ↗</button>' : '') + '<button class="quiet-button" data-action="tt-export">EXPORT CSV ↓</button></div></div>' +
          '<div class="table-wrap"><table class="data-table"><thead><tr><th>RANK</th><th>PLAYER</th><th>TIME</th><th>CHAR ID</th><th>VEH ID</th><th>FAST LAP</th><th>DATE</th><th>FLAGS / GHOST</th></tr></thead><tbody>' + (leaderboard ? ttSubmissionRows() : '<tr><td colspan="8" class="muted">Select a track to inspect ranked submissions.</td></tr>') + '</tbody></table></div>' +
          '<div class="table-actions"><span class="subnote">Character and vehicle IDs are the exact identifiers from RWFC submission records.</span><div class="pagination"><button data-action="tt-page" data-page="' + Math.max(1, state.ttPage - 1) + '"' + (state.ttPage <= 1 ? " disabled" : "") + '>‹</button><span>PAGE ' + state.ttPage + ' / ' + Math.max(1, state.ttPages) + '</span><button data-action="tt-page" data-page="' + Math.min(state.ttPages, state.ttPage + 1) + '"' + (state.ttPage >= state.ttPages ? " disabled" : "") + '>›</button></div></div>' +
        '</section>' +
        '<section class="panel"><div class="panel-head"><div class="panel-title"><strong>Time-trial record holders</strong><small>Players with the most active world records</small></div><span class="panel-kicker">TT PLAYERS</span></div><div class="panel-body">' + ttRankingRows() + '</div></section>' +
      '</div>';
  }

  async function loadTTLeaderboard(page) {
    if (!state.ttSelectedTrack) return;
    state.ttPage = page || 1;
    state.ttLeaderboard = null;
    window.renderView();
    const query = ttQuery(false);
    query.set("trackId", String(state.ttSelectedTrack));
    query.set("page", String(state.ttPage));
    query.set("pageSize", state.detailedAnalytics ? "100" : "25");
    const endpoint = state.ttFilters.mode === "flap" ? "/timetrial/leaderboard/flap?" : "/timetrial/leaderboard?";
    try {
      const result = await api(endpoint + query.toString());
      state.ttLeaderboard = result;
      state.ttPage = Number(result.currentPage) || state.ttPage;
      state.ttPages = Number(result.totalPages) || 1;
      window.renderView();
    } catch (error) {
      state.ttLeaderboard = { error: error.message, submissions: [], totalSubmissions: 0, currentPage: 1, totalPages: 1 };
      window.renderView();
      setNotice("Time-trial leaderboard unavailable: " + error.message);
    }
  }

  async function loadTTData() {
    if (state.ttLoading) return;
    state.ttLoading = true;
    state.ttLoaded = false;
    window.renderView();
    const query = ttQuery(false);
    const rankingQuery = ttQuery(true);
    rankingQuery.set("page", "1");
    rankingQuery.set("pageSize", state.detailedAnalytics ? "100" : "10");
    const results = await Promise.allSettled([
      state.ttTracks.length ? Promise.resolve(state.ttTracks) : api("/timetrial/tracks"),
      api("/timetrial/worldrecords/all?" + query.toString()),
      api("/timetrial/rankings?" + rankingQuery.toString())
    ]);
    if (results[0].status === "fulfilled") state.ttTracks = safeList(results[0].value);
    if (results[1].status === "fulfilled") state.ttWorldRecords = safeList(results[1].value);
    if (results[2].status === "fulfilled") state.ttRankings = safeList(results[2].value && results[2].value.players);
    state.ttLoaded = true;
    state.ttLoading = false;
    const visible = ttVisibleTracks();
    if (!visible.some(track => Number(track.id) === Number(state.ttSelectedTrack))) {
      const firstRecord = state.ttWorldRecords.find(record => record.activeWorldRecord);
      state.ttSelectedTrack = firstRecord ? firstRecord.trackId : visible[0] ? visible[0].id : null;
    }
    window.renderView();
    if (state.ttSelectedTrack) await loadTTLeaderboard(1);
    if (results.every(result => result.status === "rejected")) {
      setNotice("Time-trial API feeds could not be reached. No sample results are displayed.");
    } else {
      setNotice("");
    }
  }

  function showTTDetail(title, kicker, html) {
    $("#detailOverlay").hidden = false;
    document.body.style.overflow = "hidden";
    $("#detailContent").innerHTML = '<div class="detail-head"><div class="detail-kicker">' + esc(kicker) + '</div><div class="detail-name" id="detailTitle">' + esc(title) + '</div></div>' + html;
  }

  async function openTTPlayer(profileId) {
    showTTDetail("Loading TT profile", "TIME-TRIAL PLAYER DOSSIER", '<div class="loading-state"><span class="loader"></span> Loading profile and submissions…</div>');
    const results = await Promise.allSettled([
      api("/timetrial/profile/" + encodeURIComponent(profileId)),
      api("/timetrial/profile/" + encodeURIComponent(profileId) + "/stats"),
      api("/timetrial/profile/" + encodeURIComponent(profileId) + "/submissions?page=1&pageSize=" + (state.detailedAnalytics ? 100 : 25))
    ]);
    const profile = results[0].status === "fulfilled" ? results[0].value : {};
    const stats = results[1].status === "fulfilled" ? results[1].value : {};
    const page = results[2].status === "fulfilled" ? results[2].value : {};
    const submissions = safeList(page.submissions);
    const rows = submissions.map((entry, index) => '<tr><td class="mono lime">#' + fmt(entry.rank || index + 1) + '</td><td>' + esc(entry.trackName) + '</td><td class="mono">' + ttTime(entry.cc) + '</td><td class="mono">' + ttTime(entry.finishTimeDisplay) + '</td><td>' + (entry.isFlap ? "FLAP" : "3-LAP") + '</td><td class="mono">' + shortDate(entry.dateSet) + '</td>' + '<td>' + (entry.hasGhostFile ? '<button class="quiet-button" data-action="download-ghost" data-id="' + fmt(entry.id) + '">GHOST ↓</button>' : "—") + '</td></tr>').join("");
    showTTDetail(profile.displayName || "Time-trial player", "TT PROFILE #" + fmt(profile.id), 
      '<div class="stat-pills"><div class="stat-pill"><b>' + fmt(profile.totalSubmissions) + '</b><span>SUBMISSIONS</span></div><div class="stat-pill"><b>' + fmt(profile.currentWorldRecords) + '</b><span>ACTIVE WRS</span></div><div class="stat-pill"><b>' + fmt(stats.tracks150cc) + '</b><span>150CC TRACKS</span></div><div class="stat-pill"><b>' + fmt(stats.tracks200cc) + '</b><span>200CC TRACKS</span></div></div>' +
      '<section class="detail-section"><h3>Recent time-trial submissions</h3><div class="table-wrap"><table class="data-table"><thead><tr><th>RANK</th><th>TRACK</th><th>CC</th><th>TIME</th><th>MODE</th><th>DATE</th><th>GHOST</th></tr></thead><tbody>' + (rows || '<tr><td colspan="7">No submissions returned.</td></tr>') + '</tbody></table></div></section>'
    );
  }

  async function openTTWorldRecordHistory(trackId) {
    const query = ttQuery(false);
    query.set("trackId", String(trackId));
    const endpoint = state.ttFilters.mode === "flap" ? "/timetrial/worldrecord/history/flap?" : "/timetrial/worldrecord/history?";
    showTTDetail("Record history", "WORLD RECORD TIMELINE", '<div class="loading-state"><span class="loader"></span> Loading record progression…</div>');
    try {
      const history = safeList(await api(endpoint + query.toString()));
      const rows = history.map((entry, index) => '<tr><td class="mono">#' + (index + 1) + '</td><td>' + esc(entry.playerName) + '</td><td class="mono lime">' + ttTime(entry.finishTimeDisplay) + '</td><td class="mono">' + fmt(entry.characterId) + ' / ' + fmt(entry.vehicleId) + '</td><td>' + shortDate(entry.dateSet) + '</td></tr>').join("");
      $("#detailContent").innerHTML = '<div class="detail-head"><div class="detail-kicker">WORLD RECORD TIMELINE</div><div class="detail-name" id="detailTitle">' + esc((state.ttTracks.find(track => Number(track.id) === Number(trackId)) || {}).name || "Track") + '</div><div class="detail-sub">' + esc(state.ttFilters.cc) + 'cc · ' + (state.ttFilters.mode === "flap" ? "fastest lap" : "3-lap") + '</div></div><section class="detail-section"><h3>Record progression</h3><div class="table-wrap"><table class="data-table"><thead><tr><th>ORDER</th><th>PLAYER</th><th>TIME</th><th>CHAR / VEH IDs</th><th>DATE</th></tr></thead><tbody>' + (rows || '<tr><td colspan="5">No record history returned.</td></tr>') + '</tbody></table></div></section>';
    } catch (error) {
      $("#detailContent").innerHTML = '<div class="empty-state">WORLD RECORD HISTORY UNAVAILABLE · ' + esc(error.message) + '</div>';
    }
  }

  async function downloadTTGhost(id) {
    try {
      const response = await fetch(apiPath("/timetrial/ghost/" + encodeURIComponent(id) + "/download"), { mode: "cors" });
      if (!response.ok) throw new Error("Ghost download failed (" + response.status + ")");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "retro-rewind-ghost-" + id + ".rkg";
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setNotice(error.message);
    }
  }

  window.refreshTimeTrialDetailMode = function refreshTimeTrialDetailMode() {
    if (!state.ttLoaded) {
      if (!state.ttLoading) loadTTData();
      return;
    }
    const rankingQuery = ttQuery(true);
    rankingQuery.set("page", "1");
    rankingQuery.set("pageSize", state.detailedAnalytics ? "100" : "10");
    api("/timetrial/rankings?" + rankingQuery.toString()).then(result => {
      state.ttRankings = safeList(result && result.players);
      if (state.view === "time-trials") window.renderView();
    }).catch(error => {
      setNotice("Time-trial rankings unavailable: " + error.message);
    });
    if (state.ttSelectedTrack) loadTTLeaderboard(state.ttPage || 1);
  };

  const baseRenderView = window.renderView;
  window.renderView = function renderViewWithTimeTrials() {
    if (state.view === "time-trials") {
      $("#viewContent").innerHTML = renderTimeTrials();
      return;
    }
    if (typeof baseRenderView === "function") baseRenderView();
  };

  const baseSetView = window.setView;
  window.setView = function setViewWithTimeTrials(view) {
    if (view !== "time-trials") {
      if (typeof baseSetView === "function") baseSetView(view);
      return;
    }
    state.view = view;
    $$(".nav-tab").forEach(button => button.classList.toggle("active", button.dataset.view === view));
    $("#viewEyebrow").textContent = "TIME TRIALS // GHOST RECORD DATABASE";
    $("#viewTitle").innerHTML = "Chase the <em>world record.</em>";
    $("#viewSubtitle").textContent = "Track-by-track 150cc / 200cc leaderboards, ghost submissions, record history and TT player rankings.";
    window.renderView();
    if (!state.ttLoaded) loadTTData();
  };

  document.addEventListener("click", event => {
    const tab = event.target.closest(".nav-tab[data-view]");
    if (tab && tab.dataset.view === "players" && state.leaderboard.length <= 10) loadLeaderboard(1);
    if (tab && tab.dataset.view === "races" && state.races.length <= 12) loadRaces(1);

    const actionButton = event.target.closest("[data-action]");
    if (!actionButton) return;
    const action = actionButton.dataset.action;
    if (action === "tt-track") {
      state.ttSelectedTrack = Number(actionButton.dataset.id);
      loadTTLeaderboard(1);
    } else if (action === "tt-page") {
      loadTTLeaderboard(Number(actionButton.dataset.page));
    } else if (action === "tt-player") {
      openTTPlayer(Number(actionButton.dataset.id));
    } else if (action === "tt-history") {
      openTTWorldRecordHistory(Number(actionButton.dataset.id));
    } else if (action === "download-ghost") {
      downloadTTGhost(Number(actionButton.dataset.id));
    } else if (action === "tt-external-export") {
      const rows = externalTTSelectedRecords();
      const source = externalTTSource;
      if (source === "mkwleaderboards") {
        exportCsv(rows, [
          { key: "rank", label: "rank" }, { key: "player", label: "player" },
          { key: "country", label: "country" }, { key: "time", label: "time" },
          { key: "splits", label: "lapSplits" }, { key: "date", label: "date" }
        ], "mkwleaderboards-" + externalTTTrackId + ".csv");
      } else if (source === "mkwrs") {
        exportCsv(rows, [
          { key: "track", label: "track" }, { key: "time", label: "worldRecord" },
          { key: "player", label: "player" }, { key: "miiName", label: "miiName" },
          { key: "country", label: "country" }, { key: "date", label: "date" },
          { key: "character", label: "character" }, { key: "vehicle", label: "vehicle" }
        ], "mkwrs-current-world-records.csv");
      } else {
        exportCsv(rows, [
          { key: "name", label: "track" }, { key: "ghosts", label: "ghosts" },
          { key: "players", label: "uniquePlayers" }, { key: "fastestTime", label: "fastestTime" },
          { key: "lastChanged", label: "lastChanged" }, { key: "recordSet", label: "recordSet" }
        ], "ctgp-r-track-summary.csv");
      }
    } else if (action === "tt-export") {
      const entries = safeList(state.ttLeaderboard && state.ttLeaderboard.submissions);
      exportCsv(entries.map(entry => ({
        rank: entry.rank, playerName: entry.playerName, finishTime: entry.finishTimeDisplay,
        fastestLap: entry.fastestLapDisplay, characterId: entry.characterId, vehicleId: entry.vehicleId,
        cc: entry.cc, trackName: entry.trackName, dateSet: entry.dateSet,
        glitch: entry.glitch, shroomless: entry.shroomless, isFlap: entry.isFlap
      })), [
        { key: "rank", label: "rank" }, { key: "playerName", label: "player" },
        { key: "finishTime", label: "time" }, { key: "fastestLap", label: "fastestLap" },
        { key: "characterId", label: "characterId" }, { key: "vehicleId", label: "vehicleId" },
        { key: "cc", label: "cc" }, { key: "trackName", label: "track" },
        { key: "dateSet", label: "date" }, { key: "glitch", label: "glitch" },
        { key: "shroomless", label: "shroomless" }, { key: "isFlap", label: "isFlap" }
      ], "retro-rewind-time-trial-submissions.csv");
    }
  });


  document.addEventListener("change", event => {
    if (event.target.id === "ttExternalSource") {
      externalTTSource = event.target.value;
      const firstTrack = externalTTTracks().find(track => track.records && track.records.length);
      if (firstTrack) externalTTTrackId = String(firstTrack.id);
      window.renderView();
    } else if (event.target.id === "ttExternalTrack") {
      externalTTTrackId = event.target.value;
      window.renderView();
    }
  });

  document.addEventListener("submit", event => {
    if (event.target.id !== "ttFilterForm") return;
    event.preventDefault();
    state.ttFilters.cc = $("#ttCc").value;
    state.ttFilters.mode = $("#ttMode").value;
    state.ttFilters.glitchAllowed = $("#ttGlitch").value;
    state.ttFilters.shroomless = $("#ttShroomless").value;
    state.ttFilters.vehicle = $("#ttVehicle").value;
    state.ttFilters.category = $("#ttCategory").value;
    state.ttWorldRecords = [];
    state.ttLeaderboard = null;
    state.ttLoaded = false;
    loadTTData();
  });

  document.addEventListener("input", event => {
    if (event.target.id === "ttTrackSearch") {
      const value = event.target.value.toLowerCase();
      $("#ttRecordTable tbody tr").forEach(row => {
        row.hidden = !row.textContent.toLowerCase().includes(value);
      });
    }
    if (event.target.id === "ttExternalSearch") {
      const value = event.target.value.toLowerCase();
      $("#ttExternalTable tbody tr").forEach(row => {
        row.hidden = !row.textContent.toLowerCase().includes(value);
      });
    }
  });

  document.addEventListener("reset", event => {
    if (event.target && event.target.id === "raceFilterForm") {
      setTimeout(() => {
        state.raceFilters = {};
        state.raceDateOverride = false;
        loadRaces(1);
      }, 0);
    }
  }, true);

})();
