"use strict";

const API = "https://rwfc.net/api";
const roomPlayerNameCache = new Map();
const roomPlayerNameLookups = new Map();
const roomPlayerNameLastAttempt = new Map();
const ROOM_PLAYER_NAME_RETRY_MS = 5 * 60 * 1000;
const state = {
  view: "overview",
  timeRange: "all",
  timeRangeRequestId: 0,
  initialLoadRequestId: 0,
  raceDateOverride: false,
  rooms: [],
  roomStatus: null,
  roomStats: null,
  roomAnalytics: [],
  globalStats: null,
  leaderboardStats: null,
  playerCount: null,
  vrMultipliers: { stable: null, beta: null },
  trackCatalog: [],
  trackCategoryFilter: "all",
  races: [],
  racePage: 1,
  raceTotal: 0,
  raceArchiveLoaded: false,
  racePages: 1,
  raceFilters: {},
  leaderboard: [],
  leaderboardPage: 1,
  leaderboardTotal: 0,
  leaderboardPages: 1,
  leaderboardFilters: { search: "", sortBy: "rank", ascending: true, activeDays: "", vehicleFilter: "" },
  playerListMode: "leaderboard",
  suspiciousPlayers: [],
  suspiciousNextPage: 1,
  suspiciousTotalPages: 1,
  suspiciousLoaded: false,
  suspiciousLoading: false,
  suspiciousComplete: false,
  suspiciousError: "",
  selectedPlayer: null,
  selectedRace: null,
  raceProfile: null,
  raceProfileRequestId: 0,
  trackProfile: null,
  trackProfileRequestId: 0,
  trackAnalyticsRequestId: 0,
  playerProfile: null,
  playerProfileRequestId: 0,
  favorites: loadFavorites(),
  detailedAnalytics: (() => { try { return localStorage.getItem("rrstats-detailed-analytics") === "true"; } catch (_) { return false; } })(),
  lastUpdated: null,
  errors: [],
  loading: false
};

const $ = (selector, root) => (root || document).querySelector(selector);
const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));
const esc = value => String(value == null ? "" : value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const fmt = value => Number.isFinite(Number(value)) ? Number(value).toLocaleString() : "—";
const signed = value => value == null || !Number.isFinite(Number(value)) ? "—" : (Number(value) > 0 ? "+" : "") + Number(value).toLocaleString();
function engineClassLabel(value) {
  const id = Number(value);
  if (id === 1) return "200cc";
  if (id === 2) return "150cc";
  return value == null || value === "" ? "—" : "Unknown (ID " + fmt(id) + ")";
}
const safeList = value => Array.isArray(value) ? value : [];
const TIME_RANGE_DAYS = Object.freeze({ "7d": 7, "30d": 30, "90d": 90 });
function selectedDays() {
  return TIME_RANGE_DAYS[state.timeRange] || null;
}
function selectedRangeLabel() {
  return ({ "7d": "LAST 7 DAYS", "30d": "LAST 30 DAYS", "90d": "LAST 90 DAYS", all: "ALL TIME" })[state.timeRange] || "ALL TIME";
}
function selectedDaysSuffix() {
  const days = selectedDays();
  return days ? "?days=" + days : "";
}
function buildRaceArchiveQuery(page, pageSize) {
  const query = new URLSearchParams(state.raceFilters || {});
  if (!state.raceDateOverride) {
    const days = selectedDays();
    if (days) {
      const to = new Date();
      const from = new Date(to.getTime() - days * 86400000);
      query.set("from", from.toISOString());
      query.set("to", to.toISOString());
    } else {
      query.delete("from");
      query.delete("to");
    }
  }
  query.set("page", String(page || 1));
  query.set("pageSize", String(pageSize || 25));
  return query.toString();
}
function buildPlayerRaceQuery(page, pageSize) {
  const query = new URLSearchParams();
  const days = selectedDays();
  if (days) query.set("days", String(days));
  query.set("page", String(page || 1));
  query.set("pageSize", String(pageSize || 50));
  return query.toString();
}
function updateTimeRangeControls() {
  $$(".time-range-button").forEach(button => {
    const active = button.dataset.range === state.timeRange;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", active ? "true" : "false");
  });
  const hint = $("#timeRangeHint");
  if (!hint) return;
  if (state.view === "networks" || state.view === "time-trials") {
    hint.textContent = "This source displays live or lifetime records; its feed does not support historical range filtering.";
  } else if (state.view === "player-profile") {
    hint.textContent = selectedRangeLabel() + " · player races, performance and VR history; online bests and badges remain lifetime.";
  } else if (state.view === "race-profile") {
    hint.textContent = "Full finishing order and participant details from the RWFC race archive.";
  } else if (state.view === "track-profile") {
    hint.textContent = selectedRangeLabel() + " · full-history track analytics and paginated race history.";
  } else if (state.view === "players") {
    hint.textContent = selectedRangeLabel() + " · profile history follows this range; leaderboard ratings are current.";
  } else {
    hint.textContent = selectedRangeLabel() + " · applies to RWFC race Meta, race archive and population history.";
  }
}

async function applySelectedTimeRange(nextRange) {
  const allowed = ["7d", "30d", "90d", "all"];
  if (!allowed.includes(nextRange) || nextRange === state.timeRange) return;

  state.timeRange = nextRange;
  const requestId = ++state.timeRangeRequestId;
  state.raceDateOverride = false;
  delete state.raceFilters.from;
  delete state.raceFilters.to;
  state.racePage = 1;

  const toolbar = $(".time-range-toolbar");
  if (toolbar) toolbar.setAttribute("aria-busy", "true");
  $$(".time-range-button").forEach(button => { button.disabled = false; });
  updateTimeRangeControls();
  const hint = $("#timeRangeHint");
  if (hint) hint.textContent = "Loading " + selectedRangeLabel().toLowerCase() + " statistics…";

  if (state.view === "player-profile" && state.playerProfile) {
    const profile = state.playerProfile;
    await openPlayer(profile.pid, profile.friendCode, profile.playerName);
    if (requestId !== state.timeRangeRequestId) return;
    if (toolbar) toolbar.setAttribute("aria-busy", "false");
    updateTimeRangeControls();
    return;
  }

  if (state.view === "track-profile" && state.trackProfile) {
    await loadTrackProfilePage(1, undefined, true);
    if (requestId !== state.timeRangeRequestId) return;
    if (toolbar) toolbar.setAttribute("aria-busy", "false");
    updateTimeRangeControls();
    return;
  }

  if (state.view === "players" || state.view === "race-profile" || state.view === "networks" || state.view === "time-trials") {
    if (toolbar) toolbar.setAttribute("aria-busy", "false");
    updateTimeRangeControls();
    return;
  }

  const failures = [];
  const loadFeed = async (label, load, apply) => {
    try {
      const value = await load();
      if (requestId !== state.timeRangeRequestId || nextRange !== state.timeRange) return;
      apply(value);
    } catch (error) {
      if (requestId !== state.timeRangeRequestId || nextRange !== state.timeRange) return;
      failures.push(label + (error && error.message ? " (" + error.message.slice(0, 90) + ")" : ""));
    }
    if (requestId === state.timeRangeRequestId && nextRange === state.timeRange) {
      updateMetrics();
      renderView();
    }
  };

  await Promise.all([
    loadFeed("global Meta", () => api("/racestats/global" + selectedDaysSuffix()), value => { state.globalStats = value; }),
    loadFeed("population history", () => api("/roomstatus/analytics" + selectedDaysSuffix()), value => { state.roomAnalytics = safeList(value); }),
    loadFeed("race archive", () => api("/racestats/races?" + buildRaceArchiveQuery(1, state.detailedAnalytics ? 50 : 25)), value => {
      const page = normalizePage(value);
      state.races = page.items;
      state.raceTotal = page.totalCount;
      state.raceArchiveLoaded = true;
      state.racePage = page.currentPage;
      state.racePages = page.totalPages;
    })
  ]);

  if (requestId !== state.timeRangeRequestId || nextRange !== state.timeRange) return;
  state.loading = false;
  if (toolbar) toolbar.setAttribute("aria-busy", "false");
  updateTimeRangeControls();
  if (hint) hint.textContent = failures.length
    ? selectedRangeLabel() + " selected; feeds still unavailable: " + failures.join("; ") + ". Other feeds can load independently."
    : selectedRangeLabel() + " loaded successfully.";
  updateTimestamp();
}


const MKW_TRACK_NAMES = Object.freeze({
  0:"Mario Circuit",1:"Moo Moo Meadows",2:"Mushroom Gorge",3:"Grumble Volcano",
  4:"Toad's Factory",5:"Coconut Mall",6:"DK Summit",7:"Wario's Gold Mine",
  8:"Luigi Circuit",9:"Daisy Circuit",10:"Moonview Highway",11:"Maple Treeway",
  12:"Bowser's Castle",13:"Rainbow Road",14:"Dry Dry Ruins",15:"Koopa Cape",
  16:"GCN Peach Beach",17:"GCN Mario Circuit",18:"GCN Waluigi Stadium",19:"GCN DK Mountain",
  20:"DS Yoshi Falls",21:"DS Desert Hills",22:"DS Peach Gardens",23:"DS Delfino Square",
  24:"SNES Mario Circuit 3",25:"SNES Ghost Valley 2",26:"N64 Mario Raceway",27:"N64 Sherbet Land",
  28:"N64 Bowser's Castle",29:"N64 DK's Jungle Parkway",30:"GBA Bowser Castle 3",31:"GBA Shy Guy Beach",
  32:"Delfino Pier",33:"Block Plaza",34:"Chain Chomp Wheel",35:"Funky Stadium",
  36:"Thwomp Desert",37:"GCN Cookie Land",38:"DS Twilight House",39:"SNES Battle Course 4",
  40:"GBA Battle Course 3",41:"N64 Skyscraper",54:"Galaxy Colosseum",
  55:"Winning Scene",56:"Losing Scene",57:"Unused Draw Scene",58:"Luigi Circuit (Credits)",
  67:"No Track Selected",255:"Random Track"
});
function courseDisplayName(trackName, courseId) {
  const label = trackName == null ? "" : String(trackName).trim();
  const genericMatch = label.match(/^(?:(?:course|track)\s*#?\s*|custom\s+track(?:\s*[·:#-]?\s*id)?\s*#?\s*)(0x[0-9a-f]+|[0-9]+)$/i);
  const isPlaceholder = !label || /^(?:—|-|n\/a|unknown(?:\s+track)?|none|null)$/i.test(label);
  const isNumericLabel = /^[0-9]+$/.test(label);

  // The feed's textual name is authoritative. In particular, do not replace
  // custom-track names with a generic label just because courseId is present.
  if (!isPlaceholder && !genericMatch && !isNumericLabel) return label;

  const idValue = genericMatch ? genericMatch[1] : (isNumericLabel ? label : courseId);
  if (idValue !== null && idValue !== undefined && idValue !== "") {
    const idText = String(idValue).trim();
    const id = /^0x[0-9a-f]+$/i.test(idText) ? parseInt(idText, 16) : Number(idText);
    if (Number.isInteger(id) && id >= 0) {
      if (Object.prototype.hasOwnProperty.call(MKW_TRACK_NAMES, id)) return MKW_TRACK_NAMES[id];
      if ((id >= 68 && id <= 254) || id >= 256) return "Custom Track · ID " + id;
      return "Track ID " + id;
    }
  }
  return label || "—";
}
function analyticsItems(items, defaultLimit) {
  const list = safeList(items);
  return state.detailedAnalytics ? list : list.slice(0, defaultLimit);
}
function updateAnalyticsModeButton() {
  const button = $("#detailModeToggle");
  if (!button) return;
  const enabled = !!state.detailedAnalytics;
  button.textContent = enabled ? "DETAIL: ALL" : "DETAIL: TOP";
  button.setAttribute("aria-pressed", enabled ? "true" : "false");
  button.classList.toggle("enabled", enabled);
  button.title = enabled
    ? "Showing every currently loaded record across stats, rankings, rooms and charts. Source pagination still applies."
    : "Showing compact top rankings and summary samples. Click to expand every currently available list.";
}

const getItems = value => Array.isArray(value) ? value : safeList(value && value.items);
const shortDate = value => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "2-digit" });
};
const dateTime = value => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
};
const ago = value => {
  if (!value) return "—";
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (!Number.isFinite(seconds)) return "—";
  if (seconds < 60) return seconds + "s ago";
  if (seconds < 3600) return Math.floor(seconds / 60) + "m ago";
  if (seconds < 86400) return Math.floor(seconds / 3600) + "h ago";
  return Math.floor(seconds / 86400) + "d ago";
};
const apiPath = path => API + path;
const apiResponseCache = new Map();
const apiInFlight = new Map();
const API_TIMEOUT_MS = 10000;
function apiCacheTtl(path) {
  if (path === "/roomstatus" || path === "/roomstatus/stats") return 8000;
  // RWFC caches global race aggregates for five minutes; mirror that locally
  // so returning to a previously selected range does not re-run heavy queries.
  if (path.startsWith("/racestats/global")) return 5 * 60 * 1000;
  if (path.startsWith("/racestats/races")) return 60 * 1000;
  if (path === "/roomstatus/analytics" || path.startsWith("/roomstatus/analytics?")) return 30 * 1000;
  if (path === "/timetrial/tracks") return 10 * 60 * 1000;
  if (path.startsWith("/multiplier")) return 60 * 1000;
  return 15000;
}
async function apiRequest(path, responseType) {
  const key = responseType + ":" + path;
  const now = Date.now();
  const cached = apiResponseCache.get(key);
  if (cached && now - cached.at < apiCacheTtl(path)) return cached.value;
  if (apiInFlight.has(key)) return apiInFlight.get(key);

  const request = (async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), API_TIMEOUT_MS);
    try {
      const response = await fetch(apiPath(path), {
        method: "GET",
        mode: "cors",
        cache: "default",
        headers: { "Accept": responseType === "text" ? "text/plain" : "application/json" },
        signal: controller.signal
      });
      if (!response.ok) {
        const message = await response.text().catch(() => "");
        throw new Error("RWFC API " + response.status + (message ? ": " + message.slice(0, 150) : ""));
      }
      const value = responseType === "text" ? await response.text() : await response.json();
      apiResponseCache.set(key, { value, at: Date.now() });
      return value;
    } catch (error) {
      if (error && error.name === "AbortError") {
        throw new Error("RWFC API request timed out after " + Math.round(API_TIMEOUT_MS / 1000) + " seconds: " + path);
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  })();

  apiInFlight.set(key, request);
  try {
    return await request;
  } finally {
    apiInFlight.delete(key);
  }
}
function api(path) {
  return apiRequest(path, "json");
}
function apiText(path) {
  return apiRequest(path, "text");
}
function loadFavorites() {
  try { return new Set(JSON.parse(localStorage.getItem("rrstats-favorites") || "[]")); }
  catch (_) { return new Set(); }
}
function saveFavorites() {
  try { localStorage.setItem("rrstats-favorites", JSON.stringify(Array.from(state.favorites))); }
  catch (_) {}
}
function roomPlayers(room) {
  if (Array.isArray(room && room.players)) return room.players;
  if (room && room.players && typeof room.players === "object") return Object.values(room.players);
  return [];
}
function cleanRoomPlayerName(value) {
  const name = String(value == null ? "" : value).trim();
  if (!name) return "";
  const normalized = name.toLowerCase().replace(/[._-]+/g, " ").replace(/\s+/g, " ").trim();
  if (["player", "no name", "noname", "unknown", "unknown racer", "unnamed", "null", "undefined", "n a"].includes(normalized)) return "";
  return name;
}
function roomPlayerFriendCode(player) {
  return String(player && (player.friendCode || player.fc || player.friend_code) || "").trim();
}
function roomPlayerDisplayName(player) {
  if (!player) return "Unknown racer";
  const miiName = cleanRoomPlayerName(player.mii && (player.mii.name || player.mii.Name) || player.Mii && player.Mii.Name);
  if (miiName) return miiName;
  const friendCode = roomPlayerFriendCode(player);
  const cachedName = friendCode ? cleanRoomPlayerName(roomPlayerNameCache.get(friendCode)) : "";
  if (cachedName) return cachedName;
  const sourceName = cleanRoomPlayerName(player.name || player.displayName || player.playerName || player.Name);
  if (sourceName) return sourceName;
  return friendCode ? "Player (" + friendCode.slice(-4) + ")" : "Unknown racer";
}
function cacheRoomPlayerNamesFromLeaderboard(players) {
  for (const player of safeList(players)) {
    const friendCode = roomPlayerFriendCode(player);
    const name = cleanRoomPlayerName(player && (player.name || player.displayName || player.playerName));
    if (friendCode && name) roomPlayerNameCache.set(friendCode, name);
  }
}
async function hydrateRoomPlayerNames(rooms) {
  const needed = new Map();
  for (const room of safeList(rooms)) {
    for (const player of roomPlayers(room)) {
      const friendCode = roomPlayerFriendCode(player);
      if (!friendCode || cleanRoomPlayerName(player.mii && (player.mii.name || player.mii.Name) || player.Mii && player.Mii.Name) ||
          cleanRoomPlayerName(roomPlayerNameCache.get(friendCode)) ||
          cleanRoomPlayerName(player.name || player.displayName || player.playerName || player.Name)) continue;
      const lastAttempt = roomPlayerNameLastAttempt.get(friendCode) || 0;
      if (Date.now() - lastAttempt < ROOM_PLAYER_NAME_RETRY_MS || roomPlayerNameLookups.has(friendCode)) continue;
      needed.set(friendCode, player);
    }
  }
  if (!needed.size) return;
  let changed = false;
  const entries = Array.from(needed.keys());
  let next = 0;
  const worker = async () => {
    while (next < entries.length) {
      const friendCode = entries[next++];
      roomPlayerNameLastAttempt.set(friendCode, Date.now());
      const request = api("/leaderboard/player/" + encodeURIComponent(friendCode))
        .then(profile => {
          const name = cleanRoomPlayerName(profile && (profile.name || profile.displayName || profile.playerName));
          if (name) {
            roomPlayerNameCache.set(friendCode, name);
            changed = true;
          }
        })
        .catch(() => {})
        .finally(() => roomPlayerNameLookups.delete(friendCode));
      roomPlayerNameLookups.set(friendCode, request);
      await request;
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, entries.length) }, () => worker()));
  if (changed && state.rooms === rooms && (state.view === "overview" || state.view === "rooms")) renderView();
}
function normalizePage(payload) {
  return {
    items: getItems(payload),
    totalCount: Number(payload && payload.totalCount) || getItems(payload).length,
    currentPage: Number(payload && payload.currentPage) || 1,
    totalPages: Number(payload && payload.totalPages) || 1
  };
}
function setApiStatus(status, label) {
  const badge = $("#apiStatus");
  badge.className = "api-status " + status;
  $("span", badge).textContent = label;
}
function setNotice(message) {
  const notice = $("#notice");
  notice.hidden = !message;
  notice.textContent = message || "";
}
function updateTimestamp() {
  state.lastUpdated = new Date();
  $("#lastUpdated").textContent = state.lastUpdated.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}
function updateMetrics() {
  const totalPlayers = state.roomStats && state.roomStats.totalPlayers != null
    ? state.roomStats.totalPlayers
    : state.roomStatus && state.roomStatus.totalPlayers != null
      ? state.roomStatus.totalPlayers
      : state.rooms.reduce((sum, room) => sum + roomPlayers(room).length, 0);
  const totalRooms = state.roomStats && state.roomStats.totalRooms != null ? state.roomStats.totalRooms : state.rooms.length;
  const global = state.globalStats || {};
  const recordedRaceCount = global.totalRacesTracked != null
    ? global.totalRacesTracked
    : state.raceArchiveLoaded ? state.raceTotal : null;
  $("#metricPlayers").textContent = totalPlayers == null ? "—" : fmt(totalPlayers);
  $("#metricRooms").textContent = totalRooms == null ? "—" : fmt(totalRooms);
  $("#metricRaces").textContent = recordedRaceCount == null ? "—" : fmt(recordedRaceCount);
  // Match rwfc.net's homepage: use its WFC player-count proxy, not
  // /leaderboard/stats or a paginated leaderboard count.
  const totalPlayersRegistered = state.playerCount && state.playerCount.count != null
    ? state.playerCount.count
    : null;
  $("#metricPlayersTracked").textContent = totalPlayersRegistered == null ? "—" : fmt(totalPlayersRegistered);
  $("#metricPlayersFoot").textContent = state.roomStats && state.roomStats.lastUpdated ? "Snapshot " + ago(state.roomStats.lastUpdated) : "Live room snapshot";
  $("#metricRoomsFoot").textContent = state.roomStats ? fmt(state.roomStats.publicRooms || 0) + " public · " + fmt(state.roomStats.privateRooms || 0) + " private" : "Public + private rooms";
  $("#metricRacesFoot").textContent = global.trackedSince ? "Tracked since " + shortDate(global.trackedSince) : state.raceArchiveLoaded ? "Race archive · selected range" : "RWFC race-result archive";
  $("#metricPlayersTrackedFoot").textContent = "RWFC homepage player-count feed · refreshes periodically";
}
function barChart(items, labelKey, valueKey) {
  if (!items.length) return '<div class="empty-state">NO ACTIVITY DATA AVAILABLE</div>';
  const max = Math.max(1, ...items.map(item => Number(item[valueKey]) || 0));
  return '<div class="chart-bars">' + items.map(item => {
    const value = Number(item[valueKey]) || 0;
    const height = Math.max(3, Math.round(value / max * 100));
    return '<div class="chart-bar" title="' + esc(item[labelKey]) + ': ' + fmt(value) + '"><b>' + fmt(value) + '</b><i style="height:' + height + '%"></i><span>' + esc(String(item[labelKey]).slice(0, 3)) + '</span></div>';
  }).join("") + '</div>';
}
function rankList(items, nameKey, valueKey, suffix, playerRows) {
  items = analyticsItems(items, 7);
  if (!items.length) return '<div class="empty-state">NO AGGREGATES AVAILABLE</div>';
  return '<div class="rank-list">' + items.map((item, index) => {
    const pid = item.pid || item.playerId || "";
    const friendCode = item.fc || item.friendCode || "";
    const name = playerRows || pid || friendCode
      ? playerButton({ pid, friendCode, name: item[nameKey] })
      : esc(item[nameKey]);
    return '<div class="rank-row"><span class="rank-number">' + String(index + 1).padStart(2, "0") + '</span><span class="rank-name">' + name + '</span><span class="rank-value">' + fmt(item[valueKey]) + (suffix || "") + '</span></div>';
  }).join("") + '</div>';
}
function roomCard(room, index) {
  const players = roomPlayers(room);
  const race = room.race || {};
  const track = race.trackName || race.courseName ? courseDisplayName(race.trackName || race.courseName, race.courseId != null ? race.courseId : race.course) : (race.course != null || race.courseId != null ? courseDisplayName(null, race.courseId != null ? race.courseId : race.course) : "Waiting for race");
  const id = room.id || room.roomId || "ROOM";
  const tags = [];
  if (room.isPublic === false) tags.push('<span class="tag private">PRIVATE</span>');
  else if (room.isPublic === true) tags.push('<span class="tag good">PUBLIC</span>');
  if (room.isJoinable === false) tags.push('<span class="tag warn">NOT JOINABLE</span>');
  if (room.isJoinable === true) tags.push('<span class="tag good">JOINABLE</span>');
  if (room.roomType) tags.push('<span class="tag">' + esc(room.roomType) + '</span>');
  if (race.cc) tags.push('<span class="tag">' + fmt(race.cc) + ' CC</span>');
  const playerRows = players.slice().sort((a, b) => (Number(b.vr) || 0) - (Number(a.vr) || 0)).map(player => {
    const isHost = String(room.host || "") === String(player.pid || player.friendCode || player.name || "");
    const friendCode = player.friendCode || player.fc || "";
    const roomMiiUrl = friendCode ? apiPath("/roomstatus/mii/" + encodeURIComponent(friendCode)) : "";
    const playerMiiUrl = friendCode ? apiPath("/leaderboard/player/" + encodeURIComponent(friendCode) + "/mii/image") : "";
    const primaryMiiUrl = player.mii ? roomMiiUrl : playerMiiUrl;
    const fallbackMiiUrl = player.mii ? playerMiiUrl : roomMiiUrl;
    const mii = friendCode
      ? '<img class="room-player-mii" loading="lazy" alt="" data-mii-fallback-src="' + esc(fallbackMiiUrl) + '" src="' + esc(primaryMiiUrl) + '">'
      : "";
    const details = [
      player.friendCode || "",
      player.countryName || player.countryAlpha2 || "",
      player.slotId ? "SLOT " + player.slotId : "",
      Array.isArray(player.connectionMap) && player.connectionMap.length ? "LINK " + player.connectionMap.join("") : "",
      player.mii && player.mii.name ? "MII " + player.mii.name : "",
      player.isSuspended ? "SUSPENDED" : ""
    ].filter(Boolean).join(" · ");
    const name = playerButton({ pid: player.pid || player.playerId, friendCode: friendCode, name: roomPlayerDisplayName(player) });
    return '<div class="room-player"><span class="room-player-name">' + mii + name +
      (isHost || player.isOpenHost ? '<span class="room-host">' + (player.isOpenHost ? "OPEN HOST" : "HOST") + '</span>' : "") +
      (details ? '<div class="subnote room-player-details">' + esc(details) + '</div>' : '') +
      '</span><span class="room-player-vr">' + (player.vr == null ? "—" : fmt(player.vr) + " VR") +
      '</span><span class="room-player-br">' + (player.br == null ? "" : fmt(player.br) + " BR") + '</span></div>';
  }).join("");
  return '<article class="room-card"><div class="room-card-top"><div><div class="room-id">' + esc(id) + '</div><div class="room-type">' + esc(room.type || room.roomType || "ROOM") + ' · ' + (room.created ? "OPENED " + ago(room.created) : "ACTIVE") + '</div></div><div class="room-count">' + players.length + ' / 12</div></div><div class="room-track">' + esc(track) + '</div><div class="room-tags">' + tags.join("") + (room.averageVR != null ? '<span class="tag">' + fmt(Math.round(room.averageVR)) + ' AVG VR</span>' : "") + '</div><details class="room-players"><summary class="subnote">VIEW PLAYERS / ' + players.length + '</summary>' + (playerRows || '<div class="subnote">No player detail available.</div>') + '</details></article>';
}
function raceDetailButton(race, label) {
  const value = race || {};
  return '<button class="race-link" type="button" data-action="open-race-record"' +
    ' data-room-id="' + esc(value.roomId || "") + '"' +
    ' data-race-number="' + esc(value.raceNumber == null ? "" : value.raceNumber) + '"' +
    ' data-timestamp="' + esc(value.timestamp || "") + '"' +
    ' data-course-id="' + esc(value.courseId == null ? "" : value.courseId) + '"' +
    ' data-engine-class-id="' + esc(value.engineClassId == null ? "" : value.engineClassId) + '"' +
    ' data-track-name="' + esc(value.trackName || "") + '"' +
    ' data-game-mode="' + esc(value.gameMode || "") + '"' +
    ' data-is-public="' + esc(value.isPublic == null ? "" : value.isPublic) + '">' +
    esc(label) + '</button>';
}
function raceRow(race, index) {
  const participants = safeList(race.participants);
  return '<tr><td class="mono muted">' + dateTime(race.timestamp) + '</td><td>' + raceDetailButton(race, courseDisplayName(race.trackName, race.courseId)) + '</td><td class="mono">' + esc(race.roomId || "—") + ' · ' + raceDetailButton(race, "RACE #" + fmt(race.raceNumber)) + '</td><td class="mono">' + engineClassLabel(race.engineClassId) + '</td><td>' + participants.length + '</td><td class="muted">' + esc(race.gameMode || "—") + '</td></tr>';
}
function raceTable(items, emptyMessage) {
  if (!items.length) return '<div class="empty-state">' + esc(emptyMessage || "NO RACE RESULTS FOUND") + '</div>';
  return '<div class="table-wrap"><table class="data-table"><thead><tr><th>WHEN</th><th>TRACK</th><th>ROOM / RACE</th><th>ENGINE</th><th>RACERS</th><th>MODE</th></tr></thead><tbody>' + items.map((race, index) => raceRow(race, index)).join("") + '</tbody></table></div>';
}
function playerButton(player) {
  const pid = player && (player.pid || player.playerId || player.id) || "";
  const friendCode = player && (player.friendCode || player.fc || player.friend_code) || "";
  const name = player && (player.name || player.playerName || player.displayName) || "Unknown racer";
  return '<button class="player-link" type="button" data-action="open-player" data-pid="' + esc(pid) +
    '" data-fc="' + esc(friendCode) + '" data-name="' + esc(name) + '" aria-label="Open player profile for ' + esc(name) + '">' +
    esc(name) + '</button>';
}
function leaderboardRows(players) {
  if (!players.length) return '<tr><td colspan="7" class="muted">No players match this search.</td></tr>';
  return players.map(player => {
    const change = player.vrStats && player.vrStats.last24Hours != null ? Number(player.vrStats.last24Hours) : null;
    const favorite = state.favorites.has(String(player.friendCode));
    return '<tr' + (player.isSuspicious ? ' class="suspicious-player-row"' : '') + '><td class="mono muted">#' + fmt(player.rank) + '</td><td>' + playerButton(player) + (player.isSuspicious ? ' <span class="suspicious-player-tag" title="RWFC flagged abnormal VR activity">⚠ FLAGGED</span>' : '') + (player.countryAlpha2 ? ' <span class="muted">' + esc(player.countryAlpha2) + '</span>' : '') + '</td><td class="mono">' + esc(player.friendCode || "—") + '</td><td class="mono ' + (player.isSuspicious ? "negative" : "lime") + '">' + fmt(player.vr) + '</td><td class="mono ' + (change > 0 ? "positive" : change < 0 ? "negative" : "muted") + '">' + signed(change) + '</td><td class="muted">' + ago(player.lastSeen) + '</td><td><button class="quiet-button" data-action="favorite" data-fc="' + esc(player.friendCode) + '">' + (favorite ? "★ SAVED" : "☆ SAVE") + '</button></td></tr>';
  }).join("");
}
function renderOverview() {
  const global = state.globalStats || {};
  const rooms = analyticsItems(state.rooms, 4);
  const topPlayers = analyticsItems(state.leaderboard, 6);
  const recentRaces = analyticsItems(state.races, 8);
  return '<div class="dashboard-grid"><section class="panel"><div class="panel-head"><div class="panel-title"><strong>Race activity // ' + selectedRangeLabel() + '</strong><small>Recorded races across the Retro Rewind network · ' + selectedRangeLabel() + '</small></div><span class="panel-kicker">ACTIVITY</span></div><div class="panel-body">' + barChart(safeList(global.racesByDayOfWeek), "dayName", "raceCount") + '</div></section><section class="panel"><div class="panel-head"><div class="panel-title"><strong>Combo meta // all tracked</strong><small>Most-used character + vehicle combinations</small></div><span class="panel-kicker">SETUPS</span></div><div class="panel-body">' + rankList(global.topCombos, "name", "raceCount", " RACES") + '</div></section></div>' +
  '<div class="lower-grid"><section class="panel"><div class="panel-head"><div class="panel-title"><strong>Live rooms // sample</strong><small>Current room snapshot from RWFC</small></div><button class="quiet-button" data-action="goto" data-view="rooms">ALL ROOMS ↗</button></div><div class="panel-body">' + (rooms.length ? '<div class="room-grid">' + rooms.map(roomCard).join("") + '</div>' : '<div class="empty-state">NO LIVE ROOM DATA</div>') + '</div></section><section class="panel"><div class="panel-head"><div class="panel-title"><strong>VR leaders</strong><small>Highest current player ratings</small></div><button class="quiet-button" data-action="goto" data-view="players">FULL BOARD ↗</button></div><div class="panel-body">' + (topPlayers.length ? '<div class="rank-list">' + topPlayers.map((p, i) => '<div class="rank-row"><span class="rank-number">' + String(i + 1).padStart(2, "0") + '</span><span class="rank-name">' + playerButton(p) + '</span><span class="rank-value">' + fmt(p.vr) + ' VR</span></div>').join("") + '</div>' : '<div class="empty-state">LEADERBOARD UNAVAILABLE</div>') + '</div></section></div>' +
  '<section class="panel"><div class="panel-head"><div class="panel-title"><strong>Latest recorded races</strong><small>Each result expands to the full finishing order and player setups</small></div><button class="quiet-button" data-action="goto" data-view="races">OPEN RACE ARCHIVE ↗</button></div>' + raceTable(recentRaces, "NO RECENT RACES RETURNED") + '</section>';
}
function renderRooms() {
  const history = state.detailedAnalytics ? safeList(state.roomAnalytics) : safeList(state.roomAnalytics).slice(-14);
  const labels = history.map(point => ({ dayName: new Date(point.timestamp).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric" }), players: point.players, rooms: point.rooms }));
  return '<section class="panel"><div class="panel-head"><div class="panel-title"><strong>Live room browser</strong><small>' + fmt(state.rooms.length) + ' rooms in the latest captured snapshot · refreshes every 20 seconds</small></div><input id="roomSearch" class="searchbar room-search" placeholder="Filter by room, track or player…" autocomplete="off"></div><div class="panel-body"><div id="roomGrid" class="room-grid">' + (state.rooms.length ? state.rooms.map(roomCard).join("") : '<div class="empty-state">NO ACTIVE ROOMS REPORTED BY RWFC</div>') + '</div></div></section><div class="section-spacer"></div><div class="dashboard-grid"><section class="panel"><div class="panel-head"><div class="panel-title"><strong>Player population history</strong><small>' + fmt(history.length) + ' ' + selectedRangeLabel().toLowerCase() + ' history buckets · peak players per bucket</small></div><span class="panel-kicker">' + selectedRangeLabel() + '</span></div><div class="panel-body">' + barChart(labels.map(point => ({ bucket: point.dayName, count: point.players })), "bucket", "count") + '</div></section><section class="panel"><div class="panel-head"><div class="panel-title"><strong>Room population history</strong><small>Maximum recorded active rooms in each matching ' + (state.timeRange === "7d" ? "1-hour" : state.timeRange === "30d" ? "4-hour" : "12-hour") + ' bucket</small></div><span class="panel-kicker">' + selectedRangeLabel() + '</span></div><div class="panel-body">' + barChart(labels.map(point => ({ bucket: point.dayName, count: point.rooms })), "bucket", "count") + '</div></section></div>';
}
function renderRaces() {
  const f = state.raceFilters;
  const trackOptions = analyticsItems(state.globalStats && state.globalStats.allPlayedTracks, 100).map(track => '<option value="' + esc(track.courseId) + '"' + (String(f.courseId || "") === String(track.courseId) ? " selected" : "") + '>' + esc(courseDisplayName(track.name || track.trackName, track.courseId)) + '</option>').join("");
  return '<section class="panel"><div class="panel-head"><div class="panel-title"><strong>Race archive</strong><small>Search ' + selectedRangeLabel().toLowerCase() + ' race results · ' + (state.detailedAnalytics ? "50" : "25") + ' races per page</small></div><button class="quiet-button" data-action="export-races">EXPORT CURRENT PAGE ↓</button></div><div class="panel-body"><form id="raceFilterForm"><div class="filter-grid"><div class="filter-field"><label for="raceRoom">ROOM ID</label><input class="filter-control" id="raceRoom" name="roomId" placeholder="e.g. YRAVOQ" value="' + esc(f.roomId || "") + '"></div><div class="filter-field"><label for="raceFc">PLAYER FRIEND CODE</label><input class="filter-control" id="raceFc" name="friendCode" placeholder="0000-0000-0000" value="' + esc(f.friendCode || "") + '"></div><div class="filter-field"><label for="raceTrack">TRACK</label><select class="filter-control" id="raceTrack" name="courseId"><option value="">All tracks</option>' + trackOptions + '</select></div><div class="filter-field"><label for="raceCc">ENGINE CLASS</label><select class="filter-control" id="raceCc" name="engineClassId"><option value="">All classes</option><option value="2"' + (String(f.engineClassId || "") === "2" ? " selected" : "") + '>150cc</option><option value="1"' + (String(f.engineClassId || "") === "1" ? " selected" : "") + '>200cc</option></select></div><div class="filter-field"><label for="raceFrom">FROM DATE</label><input class="filter-control" type="date" id="raceFrom" name="from" value="' + esc(f.from || "") + '"></div><div class="filter-field"><label for="raceTo">TO DATE</label><input class="filter-control" type="date" id="raceTo" name="to" value="' + esc(f.to || "") + '"></div><div class="filter-actions"><button class="secondary-button" type="reset">CLEAR</button><button class="primary-button" type="submit">SEARCH RACES ↗</button></div></div></form></div><div id="raceResults">' + raceTable(state.races, "LOADING RACE RESULTS") + '</div><div class="table-actions"><span class="subnote">' + fmt(state.raceTotal) + ' matching race records</span><div class="pagination"><button data-action="race-page" data-page="' + Math.max(1, state.racePage - 1) + '"' + (state.racePage <= 1 ? " disabled" : "") + '>‹</button><span>PAGE ' + state.racePage + ' / ' + Math.max(1, state.racePages) + '</span><button data-action="race-page" data-page="' + Math.min(state.racePages, state.racePage + 1) + '"' + (state.racePage >= state.racePages ? " disabled" : "") + '>›</button></div></div></section>';
}
function renderPlayers() {
  const f = state.leaderboardFilters;
  const suspiciousMode = state.playerListMode === "suspicious";
  const activeCount = suspiciousMode ? state.suspiciousPlayers.length : state.leaderboardTotal;
  const tabs = '<div class="player-list-tabs" role="group" aria-label="Player list">' +
    '<button type="button" class="player-list-tab' + (!suspiciousMode ? ' active' : '') + '" data-action="player-list-view" data-list="leaderboard" aria-pressed="' + (!suspiciousMode ? 'true' : 'false') + '">ALL PLAYERS <span>' + fmt(state.leaderboardTotal) + '</span></button>' +
    '<button type="button" class="player-list-tab' + (suspiciousMode ? ' active' : '') + '" data-action="player-list-view" data-list="suspicious" aria-pressed="' + (suspiciousMode ? 'true' : 'false') + '">SUSPICIOUS <span>' + (state.suspiciousLoaded ? fmt(state.suspiciousPlayers.length) : 'VIEW') + '</span></button>' +
    '</div>';
  const heading = suspiciousMode ? "Suspicious profiles" : "VR leaderboard";
  const description = suspiciousMode
    ? "Profiles flagged by Retro WFC moderation for review. A flag is a moderation status, not proof of wrongdoing."
    : "Rank order puts RWFC-flagged profiles last. Their ratings are marked ⚠ and can still be inspected.";
  const head = '<div class="panel-head"><div class="panel-title"><strong>' + heading + '</strong><small>' + description + '</small></div><span class="panel-kicker">' + (suspiciousMode ? fmt(activeCount) + ' FLAGGED' : fmt(activeCount) + ' PLAYERS') + '</span></div>';
  if (suspiciousMode) {
    if (state.suspiciousLoading && !state.suspiciousPlayers.length) {
      return '<section class="panel">' + head + tabs + '<div class="empty-state"><span class="loader"></span> Loading flagged profiles…</div></section>';
    }
    if (state.suspiciousError && !state.suspiciousPlayers.length) {
      return '<section class="panel">' + head + tabs + '<div class="empty-state">SUSPICIOUS PROFILE LIST UNAVAILABLE · ' + esc(state.suspiciousError) + '<br><button class="quiet-button" type="button" data-action="suspicious-retry">RETRY</button></div></section>';
    }
    const body = state.suspiciousPlayers.length
      ? '<div class="table-wrap"><table class="data-table"><thead><tr><th>RANK</th><th>PLAYER</th><th>FRIEND CODE</th><th>VR</th><th>24H CHANGE</th><th>LAST SEEN</th><th>WATCHLIST</th></tr></thead><tbody>' + leaderboardRows(state.suspiciousPlayers) + '</tbody></table></div>'
      : '<div class="empty-state">NO FLAGGED PROFILES WERE RETURNED BY RETRO WFC.</div>';
    const more = !state.suspiciousComplete && state.suspiciousNextPage <= state.suspiciousTotalPages
      ? '<div class="table-actions"><span class="subnote">' + (state.suspiciousLoading ? 'Loading more flagged profiles…' : 'More flagged profiles may be available.') + '</span><button class="quiet-button" type="button" data-action="suspicious-load-more"' + (state.suspiciousLoading ? ' disabled' : '') + '>LOAD MORE ↗</button></div>'
      : '<div class="table-actions"><span class="subnote">All flagged profiles returned by the public leaderboard have been loaded.</span></div>';
    const warning = state.suspiciousError ? '<div class="notice">Some flagged-profile pages could not be loaded: ' + esc(state.suspiciousError) + '</div>' : '';
    return '<section class="panel">' + head + tabs + warning + body + (!state.suspiciousComplete && state.suspiciousPlayers.length ? more : '') + '</section>';
  }
  return '<section class="panel">' + head + tabs + '<div class="panel-body"><form id="playerFilterForm" class="toolbar"><input id="playerSearch" class="searchbar" placeholder="Search player name or friend code…" value="' + esc(f.search) + '"><select id="playerSort" class="filter-control"><option value="rank"' + (f.sortBy === "rank" ? " selected" : "") + '>Sort: rank (trusted first)</option><option value="vr"' + (f.sortBy === "vr" ? " selected" : "") + '>Sort: VR (includes flagged)</option><option value="name"' + (f.sortBy === "name" ? " selected" : "") + '>Sort: name</option><option value="vrgain24"' + (f.sortBy === "vrgain24" ? " selected" : "") + '>Sort: 24h VR gain</option><option value="vrgain7"' + (f.sortBy === "vrgain7" ? " selected" : "") + '>Sort: 7d VR gain</option><option value="lastSeen"' + (f.sortBy === "lastSeen" ? " selected" : "") + '>Sort: last seen</option></select><select id="playerVehicle" class="filter-control"><option value="">All vehicles</option><option value="kart"' + (f.vehicleFilter === "kart" ? " selected" : "") + '>Kart</option><option value="bike"' + (f.vehicleFilter === "bike" ? " selected" : "") + '>Bike</option></select><select id="playerActive" class="filter-control"><option value="">Any activity</option><option value="1">Active in 1 day</option><option value="7">Active in 7 days</option><option value="30">Active in 30 days</option></select><button class="primary-button" type="submit">FILTER ↗</button></form></div><div class="table-wrap"><table class="data-table"><thead><tr><th>RANK</th><th>PLAYER</th><th>FRIEND CODE</th><th>VR</th><th>24H CHANGE</th><th>LAST SEEN</th><th>WATCHLIST</th></tr></thead><tbody>' + leaderboardRows(state.leaderboard) + '</tbody></table></div><div class="table-actions"><span class="subnote">Your saved racers stay in this browser only.</span><div class="pagination"><button data-action="player-page" data-page="' + Math.max(1, state.leaderboardPage - 1) + '"' + (state.leaderboardPage <= 1 ? " disabled" : "") + '>‹</button><span>PAGE ' + state.leaderboardPage + ' / ' + Math.max(1, state.leaderboardPages) + '</span><button data-action="player-page" data-page="' + Math.min(state.leaderboardPages, state.leaderboardPage + 1) + '"' + (state.leaderboardPage >= state.leaderboardPages ? " disabled" : "") + '>›</button></div></div></section>';
}
function trackCategoryForCourse(courseId) {
  const found = safeList(state.trackCatalog).find(track => Number(track.courseId) === Number(courseId));
  const category = String(found && found.category || "").toLowerCase();
  if (category.includes("retro")) return "retro";
  if (category.includes("custom")) return "custom";
  return "other";
}
function trackCategoryFilterMarkup() {
  const options = [["all", "ALL"], ["retro", "RETRO"], ["custom", "CUSTOM"]];
  return '<div class="track-category-filter" role="group" aria-label="Filter most played tracks">' +
    options.map(([value, label]) => '<button type="button" class="track-category-button' +
      (state.trackCategoryFilter === value ? ' active' : '') +
      '" data-action="track-category" data-category="' + value + '" aria-pressed="' +
      (state.trackCategoryFilter === value ? 'true' : 'false') + '">' + label + '</button>').join("") +
    '</div>';
}
function metaList(items, mode) {
  const list = safeList(items);
  if (!list.length) return '<div class="empty-state">NO DATA</div>';
  const max = Math.max(1, ...list.map(item => Number(item.raceCount) || 0));
  return analyticsItems(list, 12).map((item, i) => {
    const name = item.name || item.trackName || "Unknown track";
    const title = mode === "track" && item.courseId != null
      ? '<button class="track-meta-link" type="button" data-action="open-track-record" data-course-id="' + esc(item.courseId) + '" data-track-name="' + esc(name) + '">' + esc(name) + '</button>'
      : esc(name);
    return '<div class="meta-item"><div class="meta-item-head"><b><span class="muted mono">' + String(i + 1).padStart(2, "0") + '</span> &nbsp;' + title + '</b><span>' + fmt(item.raceCount) + (mode === "track" ? " races" : "") + '</span></div><div class="bar-meter"><i style="width:' + Math.max(1, (Number(item.raceCount) || 0) / max * 100) + '%"></i></div></div>';
  }).join("");
}
function renderMeta() {
  const g = state.globalStats || {};
  const datasets = [g.topCharacters, g.topVehicles, g.topCombos, g.allPlayedTracks, g.topCombosByWinRate, g.mostActivePlayers, g.topCharactersByWinRate, g.topVehiclesByWinRate, g.topCharactersByWinCount, g.topVehiclesByWinCount, g.topCombosByWinCount];
  const availableRows = datasets.reduce((sum, items) => sum + safeList(items).length, 0);
  const availableDatasets = datasets.filter(items => safeList(items).length).length;
  const detailSummary = state.detailedAnalytics
    ? "Showing all " + fmt(availableRows) + " returned rows across " + availableDatasets + " stats datasets"
    : "Showing compact top rankings · " + fmt(availableRows) + " rows available across " + availableDatasets + " datasets";
  const trackRows = safeList(g.allPlayedTracks).map(t => ({
    name: courseDisplayName(t.name || t.trackName, t.courseId),
    raceCount: t.raceCount,
    courseId: t.courseId,
    category: trackCategoryForCourse(t.courseId)
  }));
  const categoryRows = trackRows.filter(t => state.trackCategoryFilter === "all" || t.category === state.trackCategoryFilter);
  const trackCounts = {
    all: trackRows.length,
    retro: trackRows.filter(t => t.category === "retro").length,
    custom: trackRows.filter(t => t.category === "custom").length,
    other: trackRows.filter(t => t.category === "other").length
  };
  const trackFilterNote = state.trackCategoryFilter === "all"
    ? fmt(trackCounts.other) + " tracks are not categorized in the official time-trial catalogue and remain included in All."
    : fmt(trackCounts.other) + " uncategorized tracks are excluded until the official catalogue identifies them.";
  const detailControl = '<div class="detail-mode-banner"><div><strong>ANALYTICS DISPLAY</strong><small>' + detailSummary + '</small></div><button class="detail-mode-toggle detail-mode-inline' + (state.detailedAnalytics ? " enabled" : "") + '" data-action="toggle-detail" type="button" aria-pressed="' + (state.detailedAnalytics ? "true" : "false") + '">' + (state.detailedAnalytics ? "DETAIL: ALL" : "DETAIL: TOP") + '</button></div>';
  return detailControl + '<div class="meta-grid"><section class="panel"><div class="panel-head"><div class="panel-title"><strong>Character usage</strong><small>Most selected racers</small></div><span class="panel-kicker">PICK RATE</span></div><div class="panel-body">' + metaList(g.topCharacters) + '</div></section><section class="panel"><div class="panel-head"><div class="panel-title"><strong>Vehicle usage</strong><small>Karts and bikes by exact vehicle</small></div><span class="panel-kicker">PICK RATE</span></div><div class="panel-body">' + metaList(g.topVehicles) + '</div></section><section class="panel"><div class="panel-head"><div class="panel-title"><strong>Character + vehicle meta</strong><small>Exact combo frequency</small></div><span class="panel-kicker">COMBOS</span></div><div class="panel-body">' + metaList(g.topCombos) + '</div></section><section class="panel track-meta-panel"><div class="panel-head"><div class="panel-title"><strong>Most played tracks</strong><small>' + fmt(categoryRows.length) + ' tracks · sorted by race count · ' + fmt(trackCounts.retro) + ' Retro / ' + fmt(trackCounts.custom) + ' Custom</small></div><span class="panel-kicker">TRACKS</span></div><div class="panel-body">' + trackCategoryFilterMarkup() + '<div class="track-category-note">' + esc(trackFilterNote) + '</div>' + metaList(categoryRows, "track") + '</div></section><section class="panel"><div class="panel-head"><div class="panel-title"><strong>Combo win rates</strong><small>Successful setups by wins per race</small></div><span class="panel-kicker">WIN RATE</span></div><div class="panel-body">' + rateList(g.topCombosByWinRate) + '</div></section><section class="panel"><div class="panel-head"><div class="panel-title"><strong>Player activity</strong><small>Most active racers in the archive</small></div><span class="panel-kicker">RACE COUNT</span></div><div class="panel-body">' + rankList(g.mostActivePlayers, "name", "raceCount", " RACES", true) + '</div></section></div><div class="section-spacer"></div><section class="panel"><div class="panel-head"><div class="panel-title"><strong>When the grid gets busy</strong><small>Recorded race results by time of day</small></div><span class="panel-kicker">HOURLY ACTIVITY · UTC</span></div><div class="panel-body">' + barChart(safeList(g.racesByHour).map(item => ({ hour: String(item.hour).padStart(2, "0") + ":00", count: item.raceCount })), "hour", "count") + '</div></section>';
}
function rateList(items) {
  if (!safeList(items).length) return '<div class="empty-state">NO WIN-RATE DATA</div>';
  return '<div class="rank-list">' + analyticsItems(items, 8).map((item, index) => '<div class="rank-row"><span class="rank-number">' + String(index + 1).padStart(2, "0") + '</span><span class="rank-name">' + esc(item.name) + '<div class="subnote">' + fmt(item.winCount) + ' wins / ' + fmt(item.raceCount) + ' races</div></span><span class="rank-value">' + (Number(item.winRate) || 0).toFixed(1) + '%</span></div>').join("") + '</div>';
}
function setView(view) {
  state.view = view;
  $$(".nav-tab").forEach(button => button.classList.toggle("active", button.dataset.view === (view === "player-profile" ? "players" : view === "race-profile" ? "races" : view === "track-profile" ? "meta" : view)));
  const headings = {
    overview: ["GLOBAL NETWORK // LIVE INTELLIGENCE", "The grid, <em>right now.</em>", "Combined live Mario Kart Wii population, plus deep Retro WFC race and player analytics."],
    "race-profile": ["RETRO WFC // RACE DOSSIER", "One race, <em>every result.</em>", "Full finishing order, player profiles, character and vehicle setups, and race metadata."],
    "track-profile": ["RETRO WFC // TRACK DOSSIER", "One track, <em>every race.</em>", "Track-specific race totals, participant and setup trends, and the paginated recorded race history."],
    rooms: ["RETRO WFC // ROOM SCANNER", "Find your <em>next room.</em>", "Live Retro WFC rooms, player VR / BR, room status and current course."],
    races: ["RETRO WFC // RACE LOGS", "Every race, <em>on record.</em>", "Search Retro WFC results by room, player, track, engine class or date."],
    players: ["RETRO WFC // VR RANKINGS", "Know the <em>competition.</em>", "Browse Retro WFC player VR, recent movement and full player histories."],
    "player-profile": ["RETRO WFC // PLAYER DOSSIER", "One racer, <em>every result.</em>", "Full recorded race history, VR progression, setups, win rates and online bests."],
    meta: ["RETRO WFC // COMBO LAB", "Read the <em>meta.</em>", "Retro WFC character, vehicle, combo, track and win-rate analytics from recorded races."],
    networks: ["MARIO KART WII // CROSS-SERVER TELEMETRY", "One grid, <em>every server.</em>", "Compare live Mario Kart Wii populations, active rooms and network-specific player details."]
  };
  const h = headings[view] || headings.overview;
  $("#viewEyebrow").textContent = h[0];
  $("#viewTitle").innerHTML = h[1];
  $("#viewSubtitle").textContent = h[2];
  updateTimeRangeControls();
  renderView();
}
function renderView() {
  const root = $("#viewContent");
  if (state.view === "overview") root.innerHTML = renderOverview();
  else if (state.view === "rooms") root.innerHTML = renderRooms();
  else if (state.view === "races") root.innerHTML = renderRaces();
  else if (state.view === "players") root.innerHTML = renderPlayers();
  else if (state.view === "player-profile") root.innerHTML = renderPlayerProfile();
  else if (state.view === "race-profile") root.innerHTML = renderRaceProfile();
  else if (state.view === "track-profile") root.innerHTML = renderTrackProfile();
  else if (state.view === "meta") root.innerHTML = renderMeta();
  else if (state.view === "networks") {
    root.innerHTML = window.rrNetworkStats && typeof window.rrNetworkStats.render === "function"
      ? window.rrNetworkStats.render()
      : '<div class="loading-state"><span class="loader"></span> Loading network feeds…</div>';
  }
}
async function initialLoad() {
  const requestedRange = state.timeRange;
  const requestId = ++state.initialLoadRequestId;
  state.loading = true;
  state.errors = [];
  setApiStatus("", "CONNECTING");
  setNotice("");

  // Keep the most useful feeds first. Apply each result as soon as it arrives
  // instead of making the entire dashboard wait for its slowest endpoint.
  const tasks = [
    { label: "live rooms", load: () => api("/roomstatus"), apply: value => { state.roomStatus = value; state.rooms = safeList(value && value.rooms); hydrateRoomPlayerNames(state.rooms); } },
    { label: "room statistics", load: () => api("/roomstatus/stats"), apply: value => { state.roomStats = value; } },
    { label: "population history", load: () => api("/roomstatus/analytics" + selectedDaysSuffix()), apply: value => { state.roomAnalytics = safeList(value); } },
    { label: "global race statistics", load: () => api("/racestats/global" + selectedDaysSuffix()), apply: value => { state.globalStats = value; } },
    { label: "race archive", load: () => api("/racestats/races?" + buildRaceArchiveQuery(1, 25)), apply: value => {
      const page = normalizePage(value);
      state.races = page.items;
      state.raceTotal = page.totalCount;
      state.raceArchiveLoaded = true;
      state.racePage = page.currentPage;
      state.racePages = page.totalPages;
    } },
    { label: "VR leaderboard", load: () => api("/leaderboard?page=1&pageSize=" + (state.detailedAnalytics ? 50 : 10) + "&sortBy=rank&ascending=true"), apply: value => {
      const page = normalizePage({ items: value && value.players, totalCount: value && value.totalCount, totalPages: value && value.totalPages, currentPage: value && value.currentPage });
      state.leaderboard = page.items;
      state.leaderboardTotal = page.totalCount;
      state.leaderboardPages = page.totalPages;
      cacheRoomPlayerNamesFromLeaderboard(state.leaderboard);
    } },
    { label: "track catalogue", load: () => api("/timetrial/tracks"), apply: value => { state.trackCatalog = safeList(value); } },
    { label: "RWFC homepage player count", load: () => api("/roomstatus/pcount"), apply: value => { state.playerCount = value; } },
    { label: "leaderboard statistics", load: () => api("/leaderboard/stats"), apply: value => { state.leaderboardStats = value; } },
    { label: "stable VR multiplier", load: () => apiText("/multiplier"), apply: value => { const parsed = Number.parseFloat(value); state.vrMultipliers.stable = Number.isFinite(parsed) ? parsed : null; } },
    { label: "beta VR multiplier", load: () => apiText("/multiplier?channel=beta"), apply: value => { const parsed = Number.parseFloat(value); state.vrMultipliers.beta = Number.isFinite(parsed) ? parsed : null; } }
  ];

  let nextTask = 0;
  let completed = 0;
  let succeeded = 0;
  const worker = async () => {
    while (nextTask < tasks.length && requestId === state.initialLoadRequestId && requestedRange === state.timeRange) {
      const task = tasks[nextTask++];
      try {
        const value = await task.load();
        if (requestId !== state.initialLoadRequestId || requestedRange !== state.timeRange) return;
        task.apply(value);
        succeeded++;
      } catch (error) {
        if (requestId !== state.initialLoadRequestId || requestedRange !== state.timeRange) return;
        const reason = error && error.message ? error.message : "connection failed";
        state.errors.push(task.label + " (" + reason.slice(0, 100) + ")");
      } finally {
        if (requestId === state.initialLoadRequestId && requestedRange === state.timeRange) {
          completed++;
          state.loading = completed < tasks.length;
          updateMetrics();
          renderView();
          updateTimestamp();
          setApiStatus(completed === tasks.length && succeeded === 0 ? "error" : "connected",
            completed < tasks.length ? "LOADING " + completed + "/" + tasks.length
              : state.errors.length ? "PARTIAL DATA" : "RWFC CONNECTED");
          if (completed === tasks.length) {
            setNotice(state.errors.length
              ? "Some RWFC feeds are unavailable: " + state.errors.join("; ") + ". Working feeds remain visible; use refresh to retry."
              : "");
          } else if (state.errors.length) {
            setNotice("Some feeds have failed; the remaining feeds are still loading. " + state.errors.join("; "));
          }
        }
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(6, tasks.length) }, () => worker()));
  if (requestId !== state.initialLoadRequestId || requestedRange !== state.timeRange) return;
  state.loading = false;
  if (succeeded === 0) setApiStatus("error", "API UNREACHABLE");
  else setApiStatus("connected", state.errors.length ? "PARTIAL DATA" : "RWFC CONNECTED");
  updateMetrics();
  renderView();
}
async function refreshOverviewCollections() {
  if (!state.detailedAnalytics) return;
  const requestedRange = state.timeRange;
  const results = await Promise.allSettled([
    api("/racestats/races?" + buildRaceArchiveQuery(1, 50)),
    api("/leaderboard?page=1&pageSize=50&sortBy=rank&ascending=true")
  ]);
  if (results[0].status === "fulfilled") {
    const page = normalizePage(results[0].value);
    state.races = page.items;
    state.raceTotal = page.totalCount;
    state.raceArchiveLoaded = true;
    state.racePage = page.currentPage;
    state.racePages = page.totalPages;
  }
  if (requestedRange !== state.timeRange) return;
  if (results[1].status === "fulfilled") {
    const payload = results[1].value || {};
    state.leaderboard = safeList(payload.players);
    state.leaderboardTotal = Number(payload.totalCount) || state.leaderboard.length;
    state.leaderboardPages = Number(payload.totalPages) || 1;
  }
  if (state.view === "overview") renderView();
}
async function refreshLive() {
  const results = await Promise.allSettled([api("/roomstatus"), api("/roomstatus/stats")]);
  if (results[0].status === "fulfilled") {
    state.roomStatus = results[0].value;
    state.rooms = safeList(results[0].value && results[0].value.rooms);
    hydrateRoomPlayerNames(state.rooms);
  }
  if (results[1].status === "fulfilled") state.roomStats = results[1].value;
  if (results.some(r => r.status === "fulfilled")) {
    updateMetrics();
    if (state.view === "overview" || state.view === "rooms") renderView();
  }
  updateTimestamp();
}
async function refreshSlow() {
  const requestedRange = state.timeRange;
  const results = await Promise.allSettled([
    api("/racestats/global" + selectedDaysSuffix()),
    api("/roomstatus/analytics" + selectedDaysSuffix()),
    api("/racestats/races?" + buildRaceArchiveQuery(state.racePage || 1, state.detailedAnalytics ? 50 : 25)),
    api("/leaderboard?page=1&pageSize=" + (state.detailedAnalytics ? 50 : 10) + "&sortBy=rank&ascending=true"),
    apiText("/multiplier"),
    apiText("/multiplier?channel=beta"),
    api("/leaderboard/stats"),
    api("/roomstatus/pcount")
  ]);
  if (requestedRange !== state.timeRange) return;
  if (results[0].status === "fulfilled") state.globalStats = results[0].value;
  if (results[1].status === "fulfilled") state.roomAnalytics = safeList(results[1].value);
  if (results[2].status === "fulfilled") {
    const page = normalizePage(results[2].value);
    state.races = page.items;
    state.raceTotal = page.totalCount;
    state.raceArchiveLoaded = true;
    state.racePage = page.currentPage;
    state.racePages = page.totalPages;
  }
  if (results[3].status === "fulfilled") { state.leaderboard = safeList(results[3].value && results[3].value.players); state.leaderboardTotal = Number(results[3].value && results[3].value.totalCount) || state.leaderboard.length; state.leaderboardPages = Number(results[3].value && results[3].value.totalPages) || 1; cacheRoomPlayerNamesFromLeaderboard(state.leaderboard); }
  if (results[4].status === "fulfilled") { const value = Number.parseFloat(results[4].value); state.vrMultipliers.stable = Number.isFinite(value) ? value : null; }
  if (results[5].status === "fulfilled") { const value = Number.parseFloat(results[5].value); state.vrMultipliers.beta = Number.isFinite(value) ? value : null; }
  if (results[6].status === "fulfilled") state.leaderboardStats = results[6].value;
  if (results[7].status === "fulfilled") state.playerCount = results[7].value;
  updateMetrics();
  if (state.view === "overview" || state.view === "meta" || state.view === "rooms" || state.view === "races") renderView();
  updateTimestamp();
}
function formQuery(form) {
  const data = new FormData(form);
  const query = new URLSearchParams();
  for (const [key, value] of data.entries()) {
    if (!String(value).trim()) continue;
    if ((key === "from" || key === "to") && /^\d{4}-\d{2}-\d{2}$/.test(String(value))) {
      query.set(key, String(value) + (key === "from" ? "T00:00:00Z" : "T23:59:59Z"));
    } else query.set(key, String(value).trim());
  }
  return query;
}
async function loadRaces(page) {
  state.racePage = page || 1;
  const query = new URLSearchParams(buildRaceArchiveQuery(state.racePage, state.detailedAnalytics ? 50 : 25));
  $("#raceResults").innerHTML = '<div class="loading-state"><span class="loader"></span> Querying race records…</div>';
  try {
    const payload = await api("/racestats/races?" + query.toString());
    const result = normalizePage(payload);
    state.races = result.items;
    state.raceTotal = result.totalCount;
    state.racePages = result.totalPages;
    state.racePage = result.currentPage;
    renderView();
  } catch (error) {
    if (state.view === "races") {
      const results = $("#raceResults");
      if (results) results.innerHTML = '<div class="empty-state">RACE QUERY FAILED · ' + esc(error.message) + '</div>';
    }
  }
}
async function loadLeaderboard(page) {
  state.leaderboardPage = page || 1;
  const f = state.leaderboardFilters;
  const query = new URLSearchParams({
    page: String(state.leaderboardPage),
    pageSize: state.detailedAnalytics ? "50" : "10",
    sortBy: f.sortBy || "vr",
    ascending: String(!!f.ascending)
  });
  if (f.search) query.set("search", f.search);
  if (f.activeDays) query.set("activeDays", f.activeDays);
  if (f.vehicleFilter) query.set("vehicleFilter", f.vehicleFilter);
  $("#viewContent").innerHTML = '<div class="loading-state"><span class="loader"></span> Loading player rankings…</div>';
  try {
    const payload = await api("/leaderboard?" + query.toString());
    state.leaderboard = safeList(payload && payload.players);
    state.leaderboardTotal = Number(payload && payload.totalCount) || 0;
    state.leaderboardPages = Number(payload && payload.totalPages) || 1;
    state.leaderboardPage = Number(payload && payload.currentPage) || state.leaderboardPage;
    renderView();
  } catch (error) {
    if (state.view === "players") {
      const root = $("#viewContent");
      if (root) root.innerHTML = '<div class="panel"><div class="empty-state">LEADERBOARD QUERY FAILED · ' + esc(error.message) + '</div></div>';
    }
  }
}
async function loadSuspiciousPlayers(startPage, reset) {
  if (state.suspiciousLoading) return;
  if (reset) {
    state.suspiciousPlayers = [];
    state.suspiciousNextPage = 1;
    state.suspiciousTotalPages = 1;
    state.suspiciousLoaded = false;
    state.suspiciousComplete = false;
    state.suspiciousError = "";
  }
  if (state.suspiciousLoaded && !reset && (!startPage || startPage === 1)) {
    renderView();
    return;
  }
  state.suspiciousLoading = true;
  state.suspiciousError = "";
  if (state.view === "players" && state.playerListMode === "suspicious") renderView();
  const pageSize = 50;
  const maxPagesPerBatch = 20;
  let page = Math.max(1, Number(startPage) || state.suspiciousNextPage || 1);
  let boundaryFound = false;
  let lastPayload = null;
  try {
    let fetched = 0;
    while (page <= state.suspiciousTotalPages && fetched < maxPagesPerBatch) {
      const query = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        sortBy: "rank",
        ascending: "false"
      });
      const payload = await api("/leaderboard?" + query.toString());
      lastPayload = payload || {};
      state.suspiciousTotalPages = Math.max(1, Number(payload && payload.totalPages) || 1);
      const records = safeList(payload && payload.players);
      if (!records.length) {
        boundaryFound = true;
        break;
      }
      const flagged = records.filter(player => player && player.isSuspicious === true);
      state.suspiciousPlayers.push(...flagged);
      if (records.some(player => !player || player.isSuspicious !== true)) {
        // The backend assigns all flagged profiles the final rank range, so descending
        // rank order reaches every flagged profile before the first normal player.
        boundaryFound = true;
        page++;
        break;
      }
      page++;
      fetched++;
    }
    state.suspiciousNextPage = page;
    state.suspiciousComplete = boundaryFound || page > state.suspiciousTotalPages;
    state.suspiciousLoaded = true;
    if (!state.suspiciousComplete && fetched >= maxPagesPerBatch) {
      state.suspiciousError = "Showing the first " + fmt(state.suspiciousPlayers.length) + " flagged profiles. Use LOAD MORE to continue.";
    }
    if (lastPayload && lastPayload.stats) state.suspiciousStats = lastPayload.stats;
  } catch (error) {
    state.suspiciousError = String(error && error.message || error);
  } finally {
    state.suspiciousLoading = false;
    if (state.view === "players" && state.playerListMode === "suspicious") renderView();
  }
}
async function openPlayer(pid, friendCode, playerName) {
  const requestId = ++state.playerProfileRequestId;
  const returnView = state.view === "player-profile"
    ? (state.playerProfile && state.playerProfile.returnView || "players")
    : state.view;
  state.playerProfile = {
    pid: pid || "",
    friendCode: friendCode || "",
    playerName: playerName || "",
    returnView,
    loading: true,
    player: null,
    fullStats: null,
    raceStats: null,
    analytics: null,
    vrHistory: null,
    onlineBests: [],
    badges: [],
    racePage: 1,
    racePages: 1,
    racesLoading: false,
    vrHistoryPage: 1,
    error: "",
    raceError: ""
  };
  const profile = state.playerProfile;
  const isCurrentProfile = () => state.playerProfile === profile && requestId === state.playerProfileRequestId;
  setView("player-profile");
  renderView();
  let player = null;
  if (!profile.pid && !profile.friendCode && profile.playerName) {
    try {
      const query = new URLSearchParams({ search: profile.playerName, page: "1", pageSize: "10", sortBy: "rank", ascending: "true" });
      const payload = await api("/leaderboard?" + query.toString());
      if (!isCurrentProfile()) return;
      const matches = safeList(payload && payload.players).filter(entry =>
        String(entry.name || "").trim().toLowerCase() === profile.playerName.trim().toLowerCase()
      );
      if (matches.length !== 1) {
        profile.loading = false;
        profile.error = matches.length
          ? "This name matches multiple RWFC players. Open the profile from the VR leaderboard so the correct player ID is used."
          : "The RWFC leaderboard could not resolve this name to a player profile.";
        renderView();
        return;
      }
      player = matches[0];
      profile.pid = player.pid || player.playerId || "";
      profile.friendCode = player.friendCode || player.fc || "";
    } catch (error) {
      if (!isCurrentProfile()) return;
      profile.loading = false;
      profile.error = "Could not resolve this player through RWFC: " + String(error && error.message || error);
      renderView();
      return;
    }
  }
  if (profile.friendCode) {
    try {
      player = await api("/leaderboard/player/" + encodeURIComponent(profile.friendCode));
      if (!isCurrentProfile()) return;
      profile.player = player;
      profile.pid = profile.pid || player.pid || "";
      profile.friendCode = profile.friendCode || player.friendCode || "";
    } catch (error) {
      if (!isCurrentProfile()) return;
      profile.playerError = String(error && error.message || error);
    }
  }

  const resolvedPid = profile.pid || (player && player.pid) || "";
  profile.pid = resolvedPid;
  if (!resolvedPid) {
    if (!isCurrentProfile()) return;
    profile.loading = false;
    profile.error = "This room roster entry does not include a player ID or a resolvable friend code, so RWFC race history cannot be loaded.";
    renderView();
    return;
  }

  const safePid = encodeURIComponent(resolvedPid);
  const safeFc = encodeURIComponent(profile.friendCode || "");
  const results = await Promise.allSettled([
    api("/racestats/player/" + safePid + "/full"),
    api("/racestats/player/" + safePid + "?" + buildPlayerRaceQuery(1, 50)),
    api("/racestats/player/" + safePid + "/analytics" + selectedDaysSuffix()),
    safeFc ? api("/leaderboard/player/" + safeFc + "/history" + selectedDaysSuffix()) : Promise.reject(new Error("Friend code unavailable")),
    api("/racestats/player/" + safePid + "/online-bests"),
    api("/badges/by-pid/" + safePid)
  ]);
  if (!isCurrentProfile()) return;

  if (results[0].status === "fulfilled") profile.fullStats = results[0].value;
  if (results[1].status === "fulfilled") profile.raceStats = results[1].value;
  if (results[2].status === "fulfilled") profile.analytics = results[2].value;
  if (results[3].status === "fulfilled") profile.vrHistory = results[3].value;
  if (results[4].status === "fulfilled") profile.onlineBests = safeList(results[4].value);
  if (results[5].status === "fulfilled") profile.badges = safeList(results[5].value && results[5].value.badges);

  const full = profile.fullStats || {};
  if (!profile.player && full.pid) profile.player = {
    pid: full.pid, name: full.name, friendCode: full.fc, vr: full.vr, rank: full.rank,
    lastSeen: full.lastSeen, isSuspicious: full.isSuspicious, vrStats: {
      last24Hours: full.vrGain24h, last7Days: full.vrGain7d, last30Days: full.vrGain30d
    }
  };
  if (!profile.friendCode) profile.friendCode = full.fc || (profile.player && profile.player.friendCode) || "";
  if (!profile.vrHistory && profile.friendCode) {
    try {
      profile.vrHistory = await api("/leaderboard/player/" + encodeURIComponent(profile.friendCode) + "/history");
      if (!isCurrentProfile()) return;
    } catch (_) { profile.vrHistory = null; }
  }
  if (!isCurrentProfile()) return;
  if (!profile.badges.length && Array.isArray(full.badges)) profile.badges = full.badges;
  if (!profile.raceStats && state.timeRange === "all" && full.raceStats) profile.raceStats = full.raceStats;

  // A player/profile response may omit its rendered Mii until the cache is warm.
  // RWFC exposes an on-demand Mii route; load it independently so the rest of the
  // profile renders immediately and the avatar appears when its image is ready.
  const existingMii = profile.player && profile.player.miiImageBase64 || full.miiImageBase64;
  if (!existingMii && profile.friendCode) {
    api("/leaderboard/player/" + encodeURIComponent(profile.friendCode) + "/mii")
      .then(response => {
        if (!isCurrentProfile() || !response || !response.miiImageBase64) return;
        profile.miiImageBase64 = response.miiImageBase64;
        if (state.view === "player-profile") renderView();
      })
      .catch(() => {});
  }

  const stats = profile.raceStats || (state.timeRange === "all" ? full.raceStats : null) || {};
  profile.racePage = Number(stats.currentPage) || 1;
  profile.racePages = Number(stats.totalPages) || 1;
  profile.loading = false;
  if (results.every(result => result.status === "rejected")) {
    profile.error = "RWFC returned no profile, race, analytics, VR-history, online-best or badge data for this player.";
  }
  if (isCurrentProfile()) renderView();
}

async function loadPlayerProfileRacePage(page) {
  const profile = state.playerProfile;
  if (!profile || !profile.pid || profile.loading || profile.racesLoading) return;
  const target = Math.max(1, Math.min(Number(page) || 1, profile.racePages || 1));
  const requestId = profile.racePageRequestId = (profile.racePageRequestId || 0) + 1;
  profile.racesLoading = true;
  profile.raceError = "";
  renderView();
  try {
    const data = await api("/racestats/player/" + encodeURIComponent(profile.pid) +
      "?" + buildPlayerRaceQuery(target, 50));
    if (state.playerProfile !== profile || profile.racePageRequestId !== requestId) return;
    profile.raceStats = data;
    profile.racePage = Number(data.currentPage) || target;
    profile.racePages = Number(data.totalPages) || 1;
  } catch (error) {
    if (state.playerProfile === profile && profile.racePageRequestId === requestId) {
      profile.raceError = String(error && error.message || error);
    }
  } finally {
    if (state.playerProfile === profile && profile.racePageRequestId === requestId) {
      profile.racesLoading = false;
      if (state.view === "player-profile") renderView();
    }
  }
}

function exportPlayerVRHistory() {
  const profile = state.playerProfile;
  if (!profile) return;
  const history = historyArray(profile.vrHistory);
  exportCsv(history.map(point => ({
    date: point.date, vrChange: point.vrChange, totalVR: point.totalVR
  })), [
    { key: "date", label: "date" }, { key: "vrChange", label: "vrChange" },
    { key: "totalVR", label: "totalVR" }
  ], "retro-wfc-player-" + (profile.friendCode || profile.pid) + "-all-vr-history.csv");
}

function exportPlayerRaceHistory() {
  const profile = state.playerProfile;
  if (!profile || !profile.pid) return;
  const firstStats = profile.raceStats || {};
  const totalPages = Math.max(1, Number(firstStats.totalPages) || profile.racePages || 1);
  const allRaces = [];
  const fetchAll = async () => {
    for (let page = 1; page <= totalPages; page++) {
      const data = page === profile.racePage ? firstStats
        : await api("/racestats/player/" + encodeURIComponent(profile.pid) +
          "?" + buildPlayerRaceQuery(page, 50));
      allRaces.push(...safeList(data.recentRaces));
    }
    exportCsv(allRaces.map(race => ({
      timestamp: race.timestamp, track: race.trackName, courseId: race.courseId,
      finishPosition: race.finishPos, finishTime: race.finishTimeDisplay,
      character: race.characterName, vehicle: race.vehicleName, roomId: race.roomId,
      raceNumber: race.raceNumber, playerCount: race.playerCount,
      gameMode: race.gameMode, isPublic: race.isPublic
    })), [
      { key: "timestamp", label: "timestamp" }, { key: "track", label: "track" },
      { key: "courseId", label: "courseId" }, { key: "finishPosition", label: "finishPosition" },
      { key: "finishTime", label: "finishTime" }, { key: "character", label: "character" },
      { key: "vehicle", label: "vehicle" }, { key: "roomId", label: "roomId" },
      { key: "raceNumber", label: "raceNumber" }, { key: "playerCount", label: "playerCount" },
      { key: "gameMode", label: "gameMode" }, { key: "isPublic", label: "isPublic" }
    ], "retro-wfc-player-" + (profile.friendCode || profile.pid) + "-all-races.csv");
  };
  fetchAll().catch(error => setNotice("Could not export every race page: " + String(error && error.message || error)));
}

function profileRankPanel(title, subtitle, items, valueKey, suffix) {
  const rows = safeList(items);
  const body = rows.length
    ? '<div class="rank-list">' + rows.map((item, index) =>
      '<div class="rank-row"><span class="rank-number">' + String(index + 1).padStart(2, "0") +
      '</span><span class="rank-name">' + esc(item.name || item.trackName || "—") +
      (item.winRate != null ? '<div class="subnote">' + Number(item.winRate).toFixed(1) + '% win rate</div>' : "") +
      '</span><span class="rank-value">' + fmt(item[valueKey]) + (suffix || "") + '</span></div>'
    ).join("") + '</div>'
    : '<div class="empty-state">NO DATA RETURNED</div>';
  return '<section class="panel"><div class="panel-head"><div class="panel-title"><strong>' + esc(title) +
    '</strong><small>' + esc(subtitle) + '</small></div></div><div class="panel-body">' + body + '</div></section>';
}

function renderPlayerProfile() {
  const profile = state.playerProfile;
  if (!profile) return '<div class="empty-state">Select a player to open their full profile.</div>';
  if (profile.loading) return '<section class="panel"><div class="loading-state"><span class="loader"></span> Loading the player dossier and all available RWFC history…</div></section>';

  const player = profile.player || {};
  const full = profile.fullStats || {};
  const stats = profile.raceStats || full.raceStats || {};
  const analytics = profile.analytics || {};
  const historyResponse = profile.vrHistory || {};
  const history = historyArray(historyResponse);
  const races = safeList(stats.recentRaces);
  const currentRoom = state.rooms.find(room => roomPlayers(room).some(p =>
    (profile.pid && String(p.pid || "") === String(profile.pid)) ||
    (profile.friendCode && String(p.friendCode || "") === String(profile.friendCode))
  ));
  const currentRoomPlayer = currentRoom ? roomPlayers(currentRoom).find(p =>
    (profile.pid && String(p.pid || "") === String(profile.pid)) ||
    (profile.friendCode && String(p.friendCode || "") === String(profile.friendCode))
  ) : null;

  const miiData = player.miiImageBase64 || full.miiImageBase64 || profile.miiImageBase64;
  const miiSrc = miiData
    ? (String(miiData).startsWith("data:image") ? miiData : "data:image/png;base64," + miiData)
    : "";
  const mii = miiSrc
    ? '<img class="player-profile-mii" alt="" src="' + esc(miiSrc) + '">'
    : '<div class="player-profile-mii player-profile-mii-empty">RR</div>';
  const vrStats = player.vrStats || {};
  const vr = player.vr != null ? player.vr : full.vr;
  const rank = player.rank != null ? player.rank : full.rank;
  const name = player.name || full.name || "Unknown racer";
  const fc = player.friendCode || profile.friendCode || full.fc || "—";
  const pid = player.pid || profile.pid || full.pid || "—";
  const lastSeen = player.lastSeen || full.lastSeen;
  const isSuspicious = player.isSuspicious != null ? player.isSuspicious : full.isSuspicious;
  const gain24 = vrStats.last24Hours != null ? vrStats.last24Hours : full.vrGain24h;
  const gain7 = vrStats.last7Days != null ? vrStats.last7Days : full.vrGain7d;
  const gain30 = vrStats.last30Days != null ? vrStats.last30Days : full.vrGain30d;
  const totalRaces = stats.totalRaces != null ? stats.totalRaces : "—";

  const visibleHistory = history.slice().reverse();
  const historyPageSize = 50;
  const historyPages = Math.max(1, Math.ceil(visibleHistory.length / historyPageSize));
  const historyPage = Math.max(1, Math.min(profile.vrHistoryPage || 1, historyPages));
  const historyStart = (historyPage - 1) * historyPageSize;
  const historyRows = visibleHistory.slice(historyStart, historyStart + historyPageSize).map(point =>
    '<tr><td>' + dateTime(point.date) + '</td><td class="mono">' + signed(point.vrChange) +
    '</td><td class="mono">' + fmt(point.totalVR) + '</td></tr>'
  ).join("");
  const chartValues = history.slice(-120);
  const maximumVR = Math.max(1, Number(vr) || 0, ...chartValues.map(point => Number(point.totalVR) || 0));
  const minimumVR = Math.min(maximumVR, ...chartValues.map(point => Number(point.totalVR) || maximumVR));
  const historyChart = chartValues.length
    ? '<div class="player-profile-vr-chart">' + chartValues.map(point => {
      const value = Number(point.totalVR) || 0;
      const height = Math.max(2, Math.round((value - minimumVR) / Math.max(1, maximumVR - minimumVR) * 100));
      return '<i title="' + esc(dateTime(point.date)) + ' · ' + fmt(value) + ' VR" style="height:' + height + '%"></i>';
    }).join("") + '</div>'
    : '<div class="empty-state">NO VR HISTORY RETURNED BY RWFC</div>';

  const raceRows = races.map(race =>
    '<tr><td>' + dateTime(race.timestamp) +
    '</td><td>' + raceDetailButton(race, courseDisplayName(race.trackName, race.courseId)) +
    '</td><td class="mono">' + (race.finishPos == null ? "—" : Number(race.finishPos) === 0 ? "DNF" : "#" + fmt(race.finishPos)) +
    '</td><td>' + esc(race.characterName || "—") +
    '</td><td>' + esc(race.vehicleName || "—") +
    '</td><td class="mono">' + esc(race.finishTimeDisplay || "—") +
    '</td><td class="mono">' + fmt(race.playerCount) +
    '</td><td>' + raceDetailButton(race, "RACE #" + fmt(race.raceNumber)) +
    '</td><td>' + esc(race.gameMode || "—") + '</td></tr>'
  ).join("");

  const onlineBestRows = profile.onlineBests.map(best =>
    '<tr><td>' + esc(courseDisplayName(best.trackName, best.courseId)) +
    '</td><td>' + engineClassLabel(best.engineClassId) + '</td><td class="mono">' + esc(best.finishTimeDisplay) +
    '</td><td>' + esc(best.gameMode || "—") +
    '</td><td>' + dateTime(best.achievedAt) + '</td></tr>'
  ).join("");

  const badges = profile.badges.length
    ? '<div class="badge-id-list">' + profile.badges.map(id => '<span class="badge-id">BADGE #' + fmt(id) + '</span>').join("") + '</div>'
    : '<div class="empty-state">NO BADGES RECORDED</div>';

  const trackRows = safeList(analytics.trackPerformance).map(track =>
    '<tr><td>' + esc(courseDisplayName(track.trackName, track.courseId)) +
    '</td><td>' + fmt(track.raceCount) +
    '</td><td>' + Number(track.winRate || 0).toFixed(1) + '%</td><td>' +
    (Number(track.avgFinishPos) || 0).toFixed(2) +
    '</td><td>' + (track.lowSample ? "LOW SAMPLE" : "—") + '</td></tr>'
  ).join("");
  const finishRows = safeList(analytics.finishPositionDistribution).map(item =>
    '<div class="rank-row"><span class="rank-name">Place #' + fmt(item.position) +
    '</span><span class="rank-value">' + fmt(item.count) + ' finishes</span></div>'
  ).join("");
  const weekdayChart = barChart(safeList(analytics.racesByDayOfWeek), "dayName", "raceCount");
  const hourChart = barChart(safeList(analytics.racesByHour), "hour", "raceCount");
  const totalHistoryChange = historyResponse.totalVRChange != null
    ? historyResponse.totalVRChange
    : (history.length ? Number(history[history.length - 1].totalVR) - Number(history[0].totalVR) : null);
  const racePage = Number(stats.currentPage) || profile.racePage || 1;
  const racePages = Number(stats.totalPages) || profile.racePages || 1;
  const raceCount = Number(stats.totalRecentRaces != null ? stats.totalRecentRaces : stats.totalRaces) || 0;
  const backLabel = profile.returnView === "track-profile" ? "TRACK PROFILE" :
    profile.returnView === "race-profile" ? "RACE PROFILE" :
    profile.returnView === "rooms" ? "ROOMS" :
    profile.returnView === "races" ? "RACES" :
    profile.returnView === "meta" ? "META" :
    profile.returnView === "overview" ? "OVERVIEW" : "PLAYER LIST";

  return '<div class="player-profile-toolbar"><button class="secondary-button" type="button" data-action="player-profile-back">← BACK TO ' + backLabel + '</button>' +
    '<button class="quiet-button" type="button" data-action="player-profile-refresh">REFRESH PROFILE ↻</button>' +
    '<button class="quiet-button" type="button" data-action="player-profile-export">EXPORT ALL RACES ↓</button>' +
    '<button class="quiet-button" type="button" data-action="player-profile-export-vr">EXPORT VR HISTORY ↓</button></div>' +
    '<section class="panel player-profile-hero"><div class="player-profile-identity">' + mii +
      '<div><div class="detail-kicker">RETRO WFC PLAYER DOSSIER</div><h2>' + esc(name) + '</h2>' +
      '<div class="player-profile-subline">FC ' + esc(fc) + ' · PID ' + esc(pid) +
      (player.countryName || player.countryAlpha2 ? ' · ' + esc(player.countryName || player.countryAlpha2) : "") +
      '</div><div class="player-profile-subline">LAST SEEN ' + esc(ago(lastSeen)) +
      (isSuspicious ? ' · <span class="negative">FLAGGED FOR REVIEW</span>' : "") +
      (player.vehiclePreference ? ' · ' + esc(player.vehiclePreference) + ' MAIN' : "") +
      '</div></div></div><div class="player-profile-hero-vr"><span>CURRENT VR</span><strong>' + fmt(vr) +
      '</strong><small>RANK ' + (rank == null ? "—" : "#" + fmt(rank)) + '</small></div></section>' +

    '<div class="player-profile-nav"><a href="#profile-overview">OVERVIEW</a><a href="#profile-races">RACES</a><a href="#profile-vr">VR HISTORY</a><a href="#profile-performance">PERFORMANCE</a><a href="#profile-bests">ONLINE BESTS</a></div>' +

    (profile.error ? '<div class="notice">' + esc(profile.error) + '</div>' : "") +
    '<section id="profile-overview" class="player-profile-section"><div class="stat-pills">' +
      '<div class="stat-pill"><b>' + fmt(totalRaces) + '</b><span>RECORDED RACES</span></div>' +
      '<div class="stat-pill"><b>' + signed(gain24) + '</b><span>24H VR CHANGE</span></div>' +
      '<div class="stat-pill"><b>' + signed(gain7) + '</b><span>7D VR CHANGE</span></div>' +
      '<div class="stat-pill"><b>' + signed(gain30) + '</b><span>30D VR CHANGE</span></div>' +
      '<div class="stat-pill"><b>' + (analytics.winRate == null ? "—" : Number(analytics.winRate).toFixed(1) + "%") + '</b><span>' + esc(selectedRangeLabel()) + ' WIN RATE</span></div>' +
      '<div class="stat-pill"><b>' + fmt(stats.totalFramesIn1st) + '</b><span>FRAMES IN 1ST</span></div>' +
      '<div class="stat-pill"><b>' + fmt(stats.kartRaces) + '</b><span>KART RACES</span></div>' +
      '<div class="stat-pill"><b>' + fmt(stats.bikeRaces) + '</b><span>BIKE RACES</span></div>' +
      '<div class="stat-pill"><b>' + (stats.avgFramesIn1stPerRace == null ? "—" : Number(stats.avgFramesIn1stPerRace).toFixed(2)) + '</b><span>AVG FRAMES IN 1ST / RACE</span></div>' +
      '</div>' +
      (currentRoom ? '<section class="panel"><div class="panel-head"><div class="panel-title"><strong>Currently online</strong><small>Player found in the latest RWFC room snapshot</small></div><span class="panel-kicker">LIVE</span></div><div class="panel-body"><b>' + esc(currentRoom.id || currentRoom.roomId || "Room") + '</b> · ' + esc(currentRoom.type || currentRoom.roomType || "ROOM") +
        ' · ' + (currentRoomPlayer && currentRoomPlayer.vr != null ? fmt(currentRoomPlayer.vr) + ' VR' : "VR unavailable") +
        ' · ' + (currentRoomPlayer && currentRoomPlayer.br != null ? fmt(currentRoomPlayer.br) + ' BR' : "BR unavailable") +
        ' · ' + esc(courseDisplayName(currentRoom.race && currentRoom.race.trackName, currentRoom.race && currentRoom.race.courseId)) +
        '</div></section>' : "") +
      '<section class="panel"><div class="panel-head"><div class="panel-title"><strong>Lifetime badges</strong><small>All badge IDs returned by the RWFC player record</small></div><span class="panel-kicker">' + fmt(profile.badges.length) + ' EARNED</span></div><div class="panel-body">' + badges + '</div></section>' +
    '</section>' +

    '<section id="profile-races" class="player-profile-section"><section class="panel"><div class="panel-head"><div class="panel-title"><strong>Recorded races · ' + selectedRangeLabel() + '</strong><small>' + fmt(raceCount) + ' race records · page ' + racePage + ' of ' + racePages + ' · 50 per page</small></div><span class="panel-kicker">RACE ARCHIVE</span></div>' +
      (profile.racesLoading ? '<div class="loading-state"><span class="loader"></span> Loading race page…</div>' : "") +
      (profile.raceError ? '<div class="notice">' + esc(profile.raceError) + '</div>' : "") +
      '<div class="table-wrap"><table class="data-table"><thead><tr><th>DATE</th><th>TRACK</th><th>PLACE</th><th>CHARACTER</th><th>VEHICLE</th><th>TIME</th><th>RACERS</th><th>ROOM / RACE</th><th>MODE</th></tr></thead><tbody>' +
      (raceRows || '<tr><td colspan="9" class="muted">No recorded races returned for this player.</td></tr>') +
      '</tbody></table></div><div class="table-actions"><span class="subnote">' + fmt(raceCount) + ' total recorded race results</span><div class="pagination">' +
      '<button type="button" data-action="player-race-page" data-page="' + Math.max(1, racePage - 1) + '"' + (racePage <= 1 || profile.racesLoading ? " disabled" : "") + '>‹</button>' +
      '<span>PAGE ' + racePage + ' / ' + racePages + '</span>' +
      '<button type="button" data-action="player-race-page" data-page="' + Math.min(racePages, racePage + 1) + '"' + (racePage >= racePages || profile.racesLoading ? " disabled" : "") + '>›</button>' +
      '</div></div></section></section>' +

    '<section id="profile-vr" class="player-profile-section"><section class="panel"><div class="panel-head"><div class="panel-title"><strong>VR progression · ' + selectedRangeLabel() + '</strong><small>' + fmt(history.length) + ' recorded rating changes · ' + shortDate(historyResponse.fromDate) + ' through ' + shortDate(historyResponse.toDate) + '</small></div><span class="panel-kicker">VR HISTORY</span></div>' +
      '<div class="panel-body"><div class="player-profile-vr-summary"><div><span>STARTING VR</span><b>' + fmt(historyResponse.startingVR) + '</b></div><div><span>CURRENT / ENDING VR</span><b>' + fmt(historyResponse.endingVR != null ? historyResponse.endingVR : vr) + '</b></div><div><span>NET CHANGE</span><b>' + signed(totalHistoryChange) + '</b></div></div>' +
      historyChart + '<div class="table-wrap"><table class="data-table"><thead><tr><th>DATE</th><th>VR CHANGE</th><th>TOTAL VR</th></tr></thead><tbody>' +
      (historyRows || '<tr><td colspan="3">No all-time VR history returned.</td></tr>') +
      '</tbody></table></div><div class="table-actions"><span class="subnote">Showing ' + (history.length ? historyStart + 1 : 0) + '–' + Math.min(historyStart + historyPageSize, history.length) + ' of ' + fmt(history.length) + ' VR events</span><div class="pagination">' +
      '<button type="button" data-action="player-vr-page" data-page="' + Math.max(1, historyPage - 1) + '"' + (historyPage <= 1 ? " disabled" : "") + '>‹</button>' +
      '<span>PAGE ' + historyPage + ' / ' + historyPages + '</span>' +
      '<button type="button" data-action="player-vr-page" data-page="' + Math.min(historyPages, historyPage + 1) + '"' + (historyPage >= historyPages ? " disabled" : "") + '>›</button>' +
      '</div></div></div></section></section>' +

    '<section id="profile-performance" class="player-profile-section"><div class="dashboard-grid">' +
      profileRankPanel("Most-used tracks", selectedRangeLabel() + " race frequency by course", stats.topTracks, "raceCount", " RACES") +
      profileRankPanel("Character picks", "Most selected characters", stats.topCharacters, "raceCount", " RACES") +
      profileRankPanel("Vehicle picks", "Most selected vehicles", stats.topVehicles, "raceCount", " RACES") +
      profileRankPanel("Character + vehicle combos", "Most-used exact setups", stats.topCombos, "raceCount", " RACES") +
      profileRankPanel("Character wins", "First-place finishes by character", stats.topCharactersByWinCount, "winCount", " WINS") +
      profileRankPanel("Vehicle wins", "First-place finishes by vehicle", stats.topVehiclesByWinCount, "winCount", " WINS") +
      profileRankPanel("Combo wins", "First-place finishes by exact setup", stats.topCombosByWinCount, "winCount", " WINS") +
      profileRankPanel("Combo win rate", "Win percentages by exact setup", stats.topCombosByWinRate, "winRate", "%") +
    '</div><div class="dashboard-grid">' +
      '<section class="panel"><div class="panel-head"><div class="panel-title"><strong>Finish distribution</strong><small>' + selectedRangeLabel() + ' finishes by position</small></div></div><div class="panel-body"><div class="rank-list">' +
        (finishRows || '<div class="empty-state">NO FINISH DISTRIBUTION</div>') + '</div></div></section>' +
      '<section class="panel"><div class="panel-head"><div class="panel-title"><strong>Races by weekday</strong><small>' + selectedRangeLabel() + ' recorded activity</small></div></div><div class="panel-body">' + weekdayChart + '</div></section>' +
      '<section class="panel"><div class="panel-head"><div class="panel-title"><strong>Races by hour</strong><small>UTC · ' + selectedRangeLabel().toLowerCase() + ' recorded activity</small></div></div><div class="panel-body">' + hourChart + '</div></section></div>' +
      '<section class="panel"><div class="panel-head"><div class="panel-title"><strong>Track performance</strong><small>Player win rate and average finish per track</small></div></div><div class="table-wrap"><table class="data-table"><thead><tr><th>TRACK</th><th>RACES</th><th>WIN RATE</th><th>AVG FINISH</th><th>SAMPLE</th></tr></thead><tbody>' +
        (trackRows || '<tr><td colspan="5">No track performance data.</td></tr>') + '</tbody></table></div></section>' +
    '</section>' +

    '<section id="profile-bests" class="player-profile-section"><section class="panel"><div class="panel-head"><div class="panel-title"><strong>Lifetime online personal bests</strong><small>Fastest recorded online finish per track and engine class · not time-filtered</small></div><span class="panel-kicker">' + fmt(profile.onlineBests.length) + ' BESTS</span></div><div class="table-wrap"><table class="data-table"><thead><tr><th>TRACK</th><th>ENGINE</th><th>BEST TIME</th><th>MODE</th><th>ACHIEVED</th></tr></thead><tbody>' +
      (onlineBestRows || '<tr><td colspan="5">No online best records returned.</td></tr>') +
      '</tbody></table></div></section></section>';
}

function renderRaceProfile() {
  const dossier = state.raceProfile;
  if (!dossier) return '<div class="empty-state">Select a race to open its full dossier.</div>';
  if (dossier.loading) return '<section class="panel"><div class="loading-state"><span class="loader"></span> Loading the complete race result and participant details…</div></section>';
  const race = dossier.race || {};
  const participants = safeList(race.participants).slice().sort((a, b) => {
    const ap = Number(a.finishPos) || 0, bp = Number(b.finishPos) || 0;
    if (ap === 0 && bp !== 0) return 1;
    if (bp === 0 && ap !== 0) return -1;
    return ap - bp;
  });
  const winner = participants.find(player => Number(player.finishPos) === 1);
  const winnerName = winner
    ? playerButton({ pid: winner.profileId, friendCode: winner.friendCode, name: winner.name || winner.friendCode || "Unknown racer" })
    : "—";
  const winnerTime = winner && winner.finishTimeDisplay ? winner.finishTimeDisplay : "—";
  const rows = participants.map(player => {
    const pid = player.profileId || player.pid || player.playerId || "";
    const friendCode = player.friendCode || player.fc || "";
    const name = player.name || player.displayName || friendCode || "Unknown racer";
    const playerName = pid || friendCode ? playerButton({ pid, friendCode, name }) : esc(name);
    const finish = Number(player.finishPos) === 0 ? '<span class="muted">DNF</span>' : "#" + fmt(player.finishPos);
    return '<tr><td class="mono lime">' + finish + '</td><td>' + playerName +
      '</td><td class="mono">' + esc(friendCode || "—") +
      '</td><td>' + esc(player.characterName || "—") +
      '</td><td>' + esc(player.vehicleName || "—") +
      '</td><td class="mono">' + esc(player.finishTimeDisplay || "—") +
      '</td><td class="mono">' + fmt(player.framesIn1st) + '</td></tr>';
  }).join("");
  const publicLabel = race.isPublic == null ? "NOT REPORTED" : race.isPublic ? "PUBLIC" : "PRIVATE";
  const mode = race.gameMode || "—";
  const backView = dossier.returnView || "races";
  const backLabel = backView === "player-profile" ? "PLAYER PROFILE" :
    backView === "track-profile" ? "TRACK PROFILE" :
    backView === "overview" ? "OVERVIEW" :
    backView === "meta" ? "META" :
    backView === "rooms" ? "ROOMS" : "RACES";
  const raceNumber = race.raceNumber == null ? "—" : fmt(race.raceNumber);
  const participantCount = participants.length || (race.playerCount == null ? 0 : Number(race.playerCount));
  return '<div class="player-profile-toolbar"><button class="secondary-button" type="button" data-action="race-profile-back">← BACK TO ' + backLabel + '</button><span class="subnote">RWFC HISTORICAL RACE RESULT</span></div>' +
    '<section class="panel race-profile-hero"><div class="race-profile-identity"><div class="detail-kicker">RACE DOSSIER // ROOM ' + esc(race.roomId || "—") + '</div>' +
      '<h2>' + esc(courseDisplayName(race.trackName, race.courseId)) + '</h2>' +
      '<div class="player-profile-subline">' + dateTime(race.timestamp) + ' · ROOM ' + esc(race.roomId || "—") + ' · RACE #' + raceNumber + '</div>' +
      '<div class="player-profile-subline">' + engineClassLabel(race.engineClassId) + ' · ' + esc(mode) + ' · ' + publicLabel + '</div>' +
    '</div><div class="race-profile-winner"><span>RACE WINNER</span><strong>' + winnerName + '</strong><small>' + esc(winnerTime) + '</small></div></section>' +
    '<nav class="player-profile-nav race-profile-nav"><a href="#race-overview">OVERVIEW</a><a href="#race-results">FINISHING ORDER</a><a href="#race-metadata">RACE DATA</a></nav>' +
    (dossier.error ? '<div class="notice">' + esc(dossier.error) + '</div>' : "") +
    '<section id="race-overview" class="player-profile-section"><div class="stat-pills">' +
      '<div class="stat-pill"><b>' + fmt(participantCount) + '</b><span>PARTICIPANTS</span></div>' +
      '<div class="stat-pill"><b>' + engineClassLabel(race.engineClassId) + '</b><span>ENGINE CLASS</span></div>' +
      '<div class="stat-pill"><b>#' + raceNumber + '</b><span>RACE NUMBER</span></div>' +
      '<div class="stat-pill"><b>' + publicLabel + '</b><span>ROOM VISIBILITY</span></div>' +
      '<div class="stat-pill"><b>' + fmt(race.courseId) + '</b><span>COURSE ID</span></div>' +
    '</div></section>' +
    '<section id="race-results" class="player-profile-section"><section class="panel"><div class="panel-head"><div class="panel-title"><strong>Complete finishing order</strong><small>' + fmt(participants.length) + ' returned participant records · finishers first, DNFs last</small></div><span class="panel-kicker">RACE RESULTS</span></div>' +
      '<div class="table-wrap"><table class="data-table"><thead><tr><th>PLACE</th><th>PLAYER PROFILE</th><th>FRIEND CODE</th><th>CHARACTER</th><th>VEHICLE</th><th>FINISH TIME</th><th>FRAMES IN 1ST</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="7" class="muted">No participant detail was returned for this race.</td></tr>') +
      '</tbody></table></div></section></section>' +
    '<section id="race-metadata" class="player-profile-section"><section class="panel"><div class="panel-head"><div class="panel-title"><strong>Race metadata</strong><small>Values shown only when supplied by the public RWFC result archive</small></div><span class="panel-kicker">SOURCE DATA</span></div><div class="panel-body"><div class="player-profile-vr-summary">' +
      '<div><span>DATE / TIME</span><b>' + dateTime(race.timestamp) + '</b></div>' +
      '<div><span>ROOM ID</span><b>' + esc(race.roomId || "—") + '</b></div>' +
      '<div><span>RACE NUMBER</span><b>' + raceNumber + '</b></div>' +
      '<div><span>TRACK</span><b>' + esc(courseDisplayName(race.trackName, race.courseId)) + '</b></div>' +
      '<div><span>ENGINE CLASS</span><b>' + engineClassLabel(race.engineClassId) + '</b></div>' +
      '<div><span>GAME MODE</span><b>' + esc(mode) + '</b></div>' +
      '<div><span>ROOM VISIBILITY</span><b>' + publicLabel + '</b></div>' +
      '<div><span>PARTICIPANT RECORDS</span><b>' + fmt(participants.length) + '</b></div>' +
    '</div></div></section></section>';
}

function trackProfileQuery(profile, page) {
  const query = new URLSearchParams();
  query.set("courseId", String(profile.courseId));
  if (profile.from) query.set("from", profile.from);
  if (profile.to) query.set("to", profile.to);
  query.set("page", String(page || 1));
  query.set("pageSize", "50");
  return query.toString();
}
function resetTrackProfileRange(profile) {
  profile.range = state.timeRange;
  const days = selectedDays();
  const to = new Date();
  const from = days ? new Date(to.getTime() - days * 86400000) : null;
  profile.from = from ? from.toISOString() : "";
  // Freeze the upper boundary for every range, including All Time, so new
  // race inserts cannot shift offset-based pages midway through the scan.
  profile.to = to.toISOString();
}
function createTrackAnalytics(totalPages, totalCount) {
  return {
    status: "loading",
    totalPages: Math.max(1, Number(totalPages) || 1),
    totalCount: Math.max(0, Number(totalCount) || 0),
    pagesLoaded: 0,
    racesProcessed: 0,
    participantRows: 0,
    namedCharacterRows: 0,
    namedVehicleRows: 0,
    racers: new Set(),
    characters: new Map(),
    vehicles: new Map(),
    winners: new Map(),
    daily: new Map(),
    cc150: 0,
    cc200: 0,
    failedPages: [],
    startedAt: Date.now(),
    completedAt: null
  };
}
function addTrackAnalyticsRaces(analytics, races) {
  safeList(races).forEach(race => {
    analytics.racesProcessed++;
    const participants = safeList(race.participants);
    analytics.participantRows += participants.length;
    participants.forEach(player => {
      const identity = player.profileId || player.friendCode || player.name;
      if (identity) analytics.racers.add(String(identity).toLowerCase());
      if (player.characterName) {
        analytics.namedCharacterRows++;
        analytics.characters.set(player.characterName, (analytics.characters.get(player.characterName) || 0) + 1);
      }
      if (player.vehicleName) {
        analytics.namedVehicleRows++;
        analytics.vehicles.set(player.vehicleName, (analytics.vehicles.get(player.vehicleName) || 0) + 1);
      }
    });
    if (Number(race.engineClassId) === 2) analytics.cc150++;
    if (Number(race.engineClassId) === 1) analytics.cc200++;
    const winner = participants.find(player => Number(player.finishPos) === 1);
    if (winner) {
      const winnerKey = String(winner.profileId || winner.friendCode || winner.name || "unknown").toLowerCase();
      let winnerEntry = analytics.winners.get(winnerKey);
      if (!winnerEntry) {
        winnerEntry = {
          name: winner.name || winner.friendCode || "Unknown racer",
          pid: winner.profileId || "",
          friendCode: winner.friendCode || "",
          count: 0
        };
        analytics.winners.set(winnerKey, winnerEntry);
      }
      winnerEntry.count++;
    }
    if (race.timestamp) {
      const date = new Date(race.timestamp);
      if (!Number.isNaN(date.getTime())) {
        const day = date.toISOString().slice(0, 10);
        analytics.daily.set(day, (analytics.daily.get(day) || 0) + 1);
      }
    }
  });
}
function trackAnalyticsIsCurrent(profile, requestId) {
  return state.trackProfile === profile && state.trackAnalyticsRequestId === requestId;
}
function renderTrackAnalyticsProgress(profile) {
  if (state.view === "track-profile" && state.trackProfile === profile) renderView();
}
async function fetchTrackAnalyticsPage(profile, page) {
  const path = "/racestats/races?" + trackProfileQuery(profile, page);
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await api(path);
        return normalizePage(response);
      } catch (error) {
        if (attempt === 1) throw error;
        await new Promise(resolve => setTimeout(resolve, 350));
      }
    }
    throw new Error("Unable to load race archive page " + page);
  } finally {
    // The full scan can touch hundreds of pages. Do not retain every response
    // in the short-lived API cache after its aggregates have been calculated.
    apiResponseCache.delete("json:" + path);
  }
}
async function scanTrackProfileHistory(profile, requestId, firstPage) {
  if (!trackAnalyticsIsCurrent(profile, requestId)) return;
  const analytics = profile.analytics = createTrackAnalytics(profile.totalPages, profile.totalCount);
  addTrackAnalyticsRaces(analytics, firstPage);
  analytics.pagesLoaded = 1;
  renderTrackAnalyticsProgress(profile);

  const concurrency = 4;
  for (let first = 2; first <= analytics.totalPages; first += concurrency) {
    if (!trackAnalyticsIsCurrent(profile, requestId)) return;
    const pageNumbers = [];
    for (let page = first; page < first + concurrency && page <= analytics.totalPages; page++) {
      pageNumbers.push(page);
    }
    const results = await Promise.all(pageNumbers.map(async page => {
      try {
        return { page, result: await fetchTrackAnalyticsPage(profile, page), error: null };
      } catch (error) {
        return { page, result: null, error: String(error && error.message || error) };
      }
    }));
    if (!trackAnalyticsIsCurrent(profile, requestId)) return;
    results.sort((a, b) => a.page - b.page).forEach(item => {
      if (item.result) {
        addTrackAnalyticsRaces(analytics, item.result.items);
        analytics.pagesLoaded++;
      } else {
        analytics.failedPages.push({ page: item.page, error: item.error });
      }
    });
    renderTrackAnalyticsProgress(profile);
  }

  if (!trackAnalyticsIsCurrent(profile, requestId)) return;
  if (analytics.failedPages.length) {
    await retryTrackAnalyticsPages(profile, requestId);
    if (!trackAnalyticsIsCurrent(profile, requestId)) return;
  }
  analytics.completedAt = Date.now();
  analytics.status = analytics.failedPages.length === 0 && analytics.pagesLoaded === analytics.totalPages &&
    analytics.racesProcessed === analytics.totalCount ? "complete" : "partial";
  renderTrackAnalyticsProgress(profile);
}
async function retryTrackAnalyticsPages(profile, requestId) {
  const analytics = profile.analytics;
  if (!analytics || !analytics.failedPages.length || !trackAnalyticsIsCurrent(profile, requestId)) return;
  const pending = analytics.failedPages.slice().map(item => item.page);
  analytics.failedPages = [];
  const concurrency = 4;
  for (let first = 0; first < pending.length; first += concurrency) {
    if (!trackAnalyticsIsCurrent(profile, requestId)) return;
    const batch = pending.slice(first, first + concurrency);
    const results = await Promise.all(batch.map(async page => {
      try {
        return { page, result: await fetchTrackAnalyticsPage(profile, page), error: null };
      } catch (error) {
        return { page, result: null, error: String(error && error.message || error) };
      }
    }));
    if (!trackAnalyticsIsCurrent(profile, requestId)) return;
    results.sort((a, b) => a.page - b.page).forEach(item => {
      if (item.result) {
        addTrackAnalyticsRaces(analytics, item.result.items);
        analytics.pagesLoaded++;
      } else {
        analytics.failedPages.push({ page: item.page, error: item.error });
      }
    });
    renderTrackAnalyticsProgress(profile);
  }
}
async function retryTrackProfileAnalytics() {
  const profile = state.trackProfile;
  if (!profile || !profile.analytics) return;
  if (!profile.analytics.failedPages.length) {
    await loadTrackProfilePage(1, undefined, true);
    return;
  }
  const requestId = ++state.trackAnalyticsRequestId;
  profile.analyticsRequestId = requestId;
  profile.analytics.status = "loading";
  renderTrackAnalyticsProgress(profile);
  await retryTrackAnalyticsPages(profile, requestId);
  if (!trackAnalyticsIsCurrent(profile, requestId)) return;
  const analytics = profile.analytics;
  analytics.completedAt = Date.now();
  analytics.status = analytics.failedPages.length === 0 && analytics.pagesLoaded === analytics.totalPages &&
    analytics.racesProcessed === analytics.totalCount ? "complete" : "partial";
  renderTrackAnalyticsProgress(profile);
}

async function openTrackProfile(courseId, trackName, returnView) {
  const numericCourseId = Number(courseId);
  if (!Number.isFinite(numericCourseId)) return;
  ++state.trackAnalyticsRequestId;
  const profile = state.trackProfile = {
    courseId: numericCourseId, trackName: trackName || courseDisplayName(null, numericCourseId),
    returnView: returnView || state.view || "meta", loading: true, error: "",
    races: [], totalCount: 0, currentPage: 1, totalPages: 1, currentPageSize: 50,
    from: "", to: "", range: state.timeRange, analytics: null, analyticsRequestId: 0
  };
  resetTrackProfileRange(profile);
  setView("track-profile");
  await loadTrackProfilePage(1, ++state.trackProfileRequestId, true);
}
async function loadTrackProfilePage(page, suppliedRequestId, restartAnalytics) {
  const profile = state.trackProfile;
  if (!profile) return;
  const requestId = suppliedRequestId || ++state.trackProfileRequestId;
  const targetPage = Math.max(1, Number(page) || 1);
  let analyticsRequestId = 0;
  if (restartAnalytics) {
    resetTrackProfileRange(profile);
    analyticsRequestId = ++state.trackAnalyticsRequestId;
    profile.analyticsRequestId = analyticsRequestId;
    profile.analytics = {
      status: "loading", totalPages: 1, totalCount: 0, pagesLoaded: 0,
      racesProcessed: 0, participantRows: 0, namedCharacterRows: 0, namedVehicleRows: 0,
      racers: new Set(), characters: new Map(), vehicles: new Map(), winners: new Map(),
      daily: new Map(), cc150: 0, cc200: 0, failedPages: [], startedAt: Date.now(), completedAt: null
    };
  }
  profile.loading = true;
  profile.error = "";
  if (state.view === "track-profile") renderView();
  try {
    const response = await api("/racestats/races?" + trackProfileQuery(profile, targetPage));
    if (state.trackProfile !== profile || state.trackProfileRequestId !== requestId) return;
    const result = normalizePage(response);
    profile.races = result.items; profile.totalCount = result.totalCount;
    profile.currentPage = result.currentPage; profile.totalPages = result.totalPages;
    profile.currentPageSize = 50;
    if (restartAnalytics && trackAnalyticsIsCurrent(profile, analyticsRequestId)) {
      profile.analytics = createTrackAnalytics(result.totalPages, result.totalCount);
      void scanTrackProfileHistory(profile, analyticsRequestId, result.items);
    }
  } catch (error) {
    if (state.trackProfile !== profile || state.trackProfileRequestId !== requestId) return;
    profile.error = String(error && error.message || error);
    if (restartAnalytics && trackAnalyticsIsCurrent(profile, analyticsRequestId)) {
      profile.analytics.status = "error";
      profile.analytics.completedAt = Date.now();
      profile.analytics.error = profile.error;
    }
  } finally {
    if (state.trackProfile === profile && state.trackProfileRequestId === requestId) {
      profile.loading = false;
      if (state.view === "track-profile") renderView();
    }
  }
}
function renderTrackProfile() {
  const profile = state.trackProfile;
  if (!profile) return '<div class="empty-state">Select a track from Meta to open its track dossier.</div>';
  const sample = safeList(profile.races);
  const analytics = profile.analytics || createTrackAnalytics(profile.totalPages, profile.totalCount);
  const complete = analytics.status === "complete";
  const finished = analytics.status === "partial";
  const loadingScan = analytics.status === "loading";
  const statsScope = complete ? "FULL TRACK HISTORY" : finished ? "INCOMPLETE FULL-HISTORY SCAN" : "SCAN IN PROGRESS";
  const statsRaces = analytics.racesProcessed || 0;
  const pagePercent = analytics.totalPages > 0 ? Math.min(100, Math.round(analytics.pagesLoaded / analytics.totalPages * 100)) : 0;
  const rangeDenomLabel = complete ? "full-history named character records" : "named character records scanned so far";
  const vehicleDenomLabel = complete ? "full-history named vehicle records" : "named vehicle records scanned so far";
  const winsDenomLabel = complete ? "all races in this track history" : "races scanned so far";
  const ranked = map => Array.from(map.entries()).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const winnerEntries = Array.from(analytics.winners.values())
    .sort((a, b) => b.count - a.count).slice(0, 8)
    .map(winner => [winner.name, winner.count, winner]);
  const rankPanel = (title, subtitle, entries, suffix, denominator, denominatorLabel, linkEntries) =>
    '<section class="panel"><div class="panel-head"><div class="panel-title"><strong>' + esc(title) + '</strong><small>' + esc(subtitle) + '</small></div></div><div class="panel-body">' +
    (entries.length ? '<div class="rank-list">' + entries.map((entry, index) => {
      const name = entry[0], count = entry[1], extra = entry[2];
      const share = Number(denominator) > 0 ? (Number(count) / Number(denominator) * 100).toFixed(1) + '% of ' + denominatorLabel : "";
      const nameMarkup = linkEntries && extra
        ? playerButton({ pid: extra.pid, friendCode: extra.friendCode, name })
        : esc(name);
      return '<div class="rank-row"><span class="rank-number">' + String(index + 1).padStart(2, "0") + '</span><span class="rank-name">' + nameMarkup + '</span><span class="rank-value">' + fmt(count) + (suffix || "") + (share ? '<div class="subnote">' + esc(share) + '</div>' : "") + '</span></div>';
    }).join("") + '</div>' : '<div class="empty-state">NO HISTORY DATA RETURNED</div>') + '</div></section>';
  const activity = Array.from(analytics.daily.entries()).sort((a, b) => a[0].localeCompare(b[0]))
    .map(([day, raceCount]) => ({ dayName: day, raceCount }));
  const historyRows = sample.map(race => {
    const winner = safeList(race.participants).find(player => Number(player.finishPos) === 1);
    const winnerLink = winner ? playerButton({ pid: winner.profileId, friendCode: winner.friendCode, name: winner.name || winner.friendCode || "Unknown racer" }) : "—";
    return '<tr><td class="mono muted">' + dateTime(race.timestamp) + '</td><td>' + raceDetailButton(race, "RACE #" + fmt(race.raceNumber)) +
      '</td><td class="mono">' + engineClassLabel(race.engineClassId) + '</td><td>' + safeList(race.participants).length +
      '</td><td>' + winnerLink + '</td><td>' + esc(race.gameMode || "—") + '</td><td class="mono">' + esc(race.roomId || "—") + '</td></tr>';
  }).join("");
  const backLabel = profile.returnView === "player-profile" ? "PLAYER PROFILE" : profile.returnView === "race-profile" ? "RACE PROFILE" : "META";
  const subtitle = selectedRangeLabel() + " · " + fmt(profile.totalCount) + " matching races";
  const scanDetail = analytics.status === "error"
    ? "The first archive page could not be loaded. " + (analytics.error || profile.error || "")
    : fmt(analytics.pagesLoaded) + " / " + fmt(analytics.totalPages) + " pages · " + fmt(analytics.racesProcessed) + " / " + fmt(profile.totalCount) + " races processed";
  const scanStatus = analytics.status === "loading"
    ? '<section class="track-profile-scan-status"><div class="track-profile-scan-head"><strong>SCANNING EVERY TRACK RACE</strong><span>' + pagePercent + '%</span></div><div class="track-profile-scan-meter"><i style="width:' + pagePercent + '%"></i></div><span>' + esc(scanDetail) + ' · Four requests at a time; this can take a little while for large archives.</span></section>'
    : analytics.status === "complete"
      ? '<section class="track-profile-scan-status complete"><div class="track-profile-scan-head"><strong>FULL-HISTORY SCAN COMPLETE</strong><span>100%</span></div><div class="track-profile-scan-meter"><i style="width:100%"></i></div><span>' + esc(scanDetail) + ' · All character, vehicle, racer, winner, engine-class and activity totals below use the complete matching history.</span></section>'
      : analytics.status === "partial"
        ? '<section class="track-profile-scan-status partial"><div class="track-profile-scan-head"><strong>FULL-HISTORY SCAN INCOMPLETE</strong><span>' + pagePercent + '%</span></div><div class="track-profile-scan-meter"><i style="width:' + pagePercent + '%"></i></div><span>' + esc(scanDetail) + ' · ' + fmt(analytics.failedPages.length) + ' pages failed or the returned race count did not match. These totals are partial, not final.</span>' + '<button class="secondary-button track-scan-retry" type="button" data-action="track-scan-retry">' + (analytics.failedPages.length ? "RETRY MISSING PAGES" : "RESCAN FULL HISTORY") + '</button>' + '</section>'
        : analytics.status === "error"
          ? '<section class="track-profile-scan-status partial"><strong>TRACK ANALYTICS COULD NOT LOAD</strong><span>' + esc(scanDetail) + '</span><button class="secondary-button track-scan-retry" type="button" data-action="track-scan-retry">RETRY TRACK SCAN</button></section>'
          : "";
  const scanFailureNote = analytics.failedPages && analytics.failedPages.length
    ? '<div class="track-profile-scan-failures">Failed pages: ' + esc(analytics.failedPages.map(item => item.page).join(", ")) + '</div>'
    : "";
  const rankScope = complete ? "full history" : "scanned records so far";
  return '<div class="player-profile-toolbar"><button class="secondary-button" type="button" data-action="track-profile-back">← BACK TO ' + backLabel + '</button><span class="subnote">TRACK DOSSIER · COURSE ID ' + fmt(profile.courseId) + '</span></div>' +
    '<section class="panel track-profile-hero"><div><div class="detail-kicker">RETRO WFC TRACK HISTORY</div><h2>' + esc(courseDisplayName(profile.trackName, profile.courseId)) + '</h2><div class="player-profile-subline">' + esc(subtitle) + '</div></div><div class="track-profile-total"><span>RACES RECORDED</span><strong>' + fmt(profile.totalCount) + '</strong><small>' + selectedRangeLabel() + '</small></div></section>' +
    (profile.error ? '<div class="notice">' + esc(profile.error) + '</div>' : "") +
    (profile.loading ? '<section class="panel"><div class="loading-state"><span class="loader"></span> Loading track race history…</div></section>' : "") +
    scanStatus + scanFailureNote +
    '<section class="player-profile-section"><div class="stat-pills">' +
      '<div class="stat-pill"><b>' + fmt(analytics.racers.size) + '</b><span>UNIQUE RACERS · ' + esc(complete ? "FULL HISTORY" : "SCANNED SO FAR") + '</span></div>' +
      '<div class="stat-pill"><b>' + fmt(analytics.participantRows) + '</b><span>PARTICIPANT RECORDS · ' + esc(complete ? "FULL HISTORY" : "SCANNED SO FAR") + '</span></div>' +
      '<div class="stat-pill"><b>' + fmt(analytics.cc150) + '</b><span>150CC RACES · ' + esc(complete ? "FULL HISTORY" : "SCANNED SO FAR") + '</span></div>' +
      '<div class="stat-pill"><b>' + fmt(analytics.cc200) + '</b><span>200CC RACES · ' + esc(complete ? "FULL HISTORY" : "SCANNED SO FAR") + '</span></div>' +
    '</div><div class="track-profile-scan-caption"><strong>' + statsScope + '</strong><span>' + fmt(statsRaces) + ' race records processed out of ' + fmt(profile.totalCount) + ' matching races. Counts below are ' + esc(complete ? "computed across the full archive." : "provisional until the scan completes.") + '</span></div></section>' +
    '<section class="player-profile-section"><div class="dashboard-grid">' +
      '<section class="panel"><div class="panel-head"><div class="panel-title"><strong>Race activity by day · ' + esc(complete ? "full archive" : "scan so far") + '</strong><small>' + fmt(statsRaces) + ' loaded race records · UTC dates</small></div></div><div class="panel-body">' + barChart(activity, "dayName", "raceCount") + '</div></section>' +
      rankPanel("Character usage · " + (complete ? "full history" : "scan so far"), fmt(analytics.namedCharacterRows) + ' named character rows; share is of ' + rankScope, ranked(analytics.characters), "", analytics.namedCharacterRows, rangeDenomLabel) +
      rankPanel("Vehicle usage · " + (complete ? "full history" : "scan so far"), fmt(analytics.namedVehicleRows) + ' named vehicle rows; share is of ' + rankScope, ranked(analytics.vehicles), "", analytics.namedVehicleRows, vehicleDenomLabel) +
      rankPanel("Race wins · " + (complete ? "full history" : "scan so far"), 'First-place finishes in ' + fmt(statsRaces) + ' processed races', winnerEntries, " WINS", statsRaces, winsDenomLabel, true) +
    '</div></section>' +
    '<section class="player-profile-section"><section class="panel"><div class="panel-head"><div class="panel-title"><strong>Recorded race history</strong><small>' + subtitle + ' · page ' + profile.currentPage + ' of ' + Math.max(1, profile.totalPages) + ' · 50 per page</small></div><span class="panel-kicker">RACE ARCHIVE</span></div>' +
      '<div class="table-wrap"><table class="data-table"><thead><tr><th>DATE</th><th>RACE</th><th>ENGINE</th><th>RACERS</th><th>WINNER</th><th>MODE</th><th>ROOM</th></tr></thead><tbody>' +
      (historyRows || '<tr><td colspan="7" class="muted">No races were returned for this track and time range.</td></tr>') +
      '</tbody></table></div><div class="table-actions"><span class="subnote">Showing ' + fmt(sample.length) + ' of ' + fmt(profile.totalCount) + ' matching races on this history page</span><div class="pagination">' +
      '<button type="button" data-action="track-race-page" data-page="' + Math.max(1, profile.currentPage - 1) + '"' + (profile.currentPage <= 1 || profile.loading ? " disabled" : "") + '>‹</button>' +
      '<span>PAGE ' + profile.currentPage + ' / ' + Math.max(1, profile.totalPages) + '</span>' +
      '<button type="button" data-action="track-race-page" data-page="' + Math.min(profile.totalPages, profile.currentPage + 1) + '"' + (profile.currentPage >= profile.totalPages || profile.loading ? " disabled" : "") + '>›</button>' +
    '</div></div></section></section>';
}

function historyArray(data) {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== "object") return [];
  return safeList(data.history || data.items || data.entries || data.points || data.data);
}
function buildRaceProfileQuery(race, includeTime) {
  const query = new URLSearchParams();
  if (race.roomId) query.set("roomId", String(race.roomId));
  if (race.raceNumber != null && race.raceNumber !== "") query.set("raceNumber", String(race.raceNumber));
  if (race.courseId != null && race.courseId !== "") query.set("courseId", String(race.courseId));
  if (race.engineClassId != null && race.engineClassId !== "") query.set("engineClassId", String(race.engineClassId));
  const timestamp = race.timestamp ? new Date(race.timestamp).getTime() : NaN;
  if (includeTime && Number.isFinite(timestamp)) {
    query.set("from", new Date(timestamp - 10 * 60 * 1000).toISOString());
    query.set("to", new Date(timestamp + 10 * 60 * 1000).toISOString());
  }
  query.set("page", "1");
  query.set("pageSize", "50");
  return query.toString();
}

function closestRaceMatch(items, seed) {
  const candidates = safeList(items).filter(item =>
    String(item.roomId || "") === String(seed.roomId || "") &&
    Number(item.raceNumber) === Number(seed.raceNumber) &&
    (seed.courseId == null || Number(item.courseId) === Number(seed.courseId)) &&
    (seed.engineClassId == null || Number(item.engineClassId) === Number(seed.engineClassId))
  );
  const targetTime = seed.timestamp ? new Date(seed.timestamp).getTime() : NaN;
  candidates.sort((a, b) => {
    const at = a.timestamp ? new Date(a.timestamp).getTime() : NaN;
    const bt = b.timestamp ? new Date(b.timestamp).getTime() : NaN;
    const ad = Number.isFinite(targetTime) && Number.isFinite(at) ? Math.abs(at - targetTime) : 0;
    const bd = Number.isFinite(targetTime) && Number.isFinite(bt) ? Math.abs(bt - targetTime) : 0;
    return ad - bd;
  });
  return candidates[0] || null;
}

async function openRaceRecord(race, returnView) {
  if (!race) return;
  const seed = Object.assign({}, race, { participants: safeList(race.participants) });
  const backTo = returnView || state.view || "races";
  const requestId = ++state.raceProfileRequestId;
  const dossier = state.raceProfile = { race: seed, loading: true, error: "", returnView: backTo };
  state.selectedRace = seed;
  setView("race-profile");
  if (!seed.roomId || seed.raceNumber == null || seed.raceNumber === "") {
    dossier.loading = false;
    dossier.error = "This race row is missing its room ID or race number, so the full participant record cannot be looked up.";
    renderView();
    return;
  }
  try {
    let response = await api("/racestats/races?" + buildRaceProfileQuery(seed, true));
    let match = closestRaceMatch(getItems(response), seed);
    if (!match) {
      response = await api("/racestats/races?" + buildRaceProfileQuery(seed, false));
      match = closestRaceMatch(getItems(response), seed);
    }
    if (requestId !== state.raceProfileRequestId) return;
    if (match) {
      dossier.race = match;
      state.selectedRace = match;
    } else if (!seed.participants.length) {
      dossier.error = "The RWFC archive did not return a matching full race record. The player-only summary is shown where available.";
    } else {
      dossier.error = "The full archive lookup did not match this row; showing the participant data already included in the race list.";
    }
  } catch (error) {
    if (requestId !== state.raceProfileRequestId) return;
    dossier.error = seed.participants.length
      ? "The full archive lookup failed; showing the participant data already included in this race result."
      : "Could not load the full race record: " + String(error && error.message || error);
  }
  if (requestId !== state.raceProfileRequestId) return;
  dossier.loading = false;
  renderView();
}

function raceFromButton(button) {
  const data = button.dataset;
  return {
    roomId: data.roomId || "",
    raceNumber: data.raceNumber === "" ? null : Number(data.raceNumber),
    timestamp: data.timestamp || "",
    courseId: data.courseId === "" ? null : Number(data.courseId),
    engineClassId: data.engineClassId === "" ? null : Number(data.engineClassId),
    trackName: data.trackName || "",
    gameMode: data.gameMode || "",
    isPublic: data.isPublic === "" ? null : data.isPublic === "true",
    participants: []
  };
}

function openRace(index) {
  const race = state.races[index];
  if (race) openRaceRecord(race, state.view);
}
function closeOverlay() {
  $("#detailOverlay").hidden = true;
  document.body.style.overflow = "";
}
function exportCsv(rows, columns, filename) {
  if (!rows.length) { setNotice("There are no rows on this page to export."); return; }
  const cell = value => '"' + String(value == null ? "" : value).replace(/"/g, '""') + '"';
  const csv = [columns.map(column => cell(column.label)).join(",")].concat(rows.map(row => columns.map(column => cell(row[column.key])).join(","))).join("\r\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url; link.download = filename; link.click();
  URL.revokeObjectURL(url);
}
document.addEventListener("click", event => {
  const target = event.target instanceof Element ? event.target : event.target && event.target.parentElement;
  if (!target || typeof target.closest !== "function") return;
  const tab = target.closest("[data-view]");
  if (tab && tab.classList.contains("nav-tab")) {
    setView(tab.dataset.view);
    if (tab.dataset.view === "players" && !state.leaderboard.length) loadLeaderboard(1);
    if (tab.dataset.view === "races" && !state.races.length) loadRaces(1);
    return;
  }
  const button = target.closest("[data-action]");
  if (!button) return;
  const action = button.dataset.action;
  if (action === "set-time-range") {
    applySelectedTimeRange(button.dataset.range);
    return;
  }
  if (action === "track-category") {
    state.trackCategoryFilter = ["all", "retro", "custom"].includes(button.dataset.category) ? button.dataset.category : "all";
    if (state.view === "meta") renderView();
    return;
  }
  if (action === "toggle-detail") {
    state.detailedAnalytics = !state.detailedAnalytics;
    try { localStorage.setItem("rrstats-detailed-analytics", state.detailedAnalytics ? "true" : "false"); } catch (_) {}
    updateAnalyticsModeButton();
    if (typeof window.renderView === "function") window.renderView();
    else renderView();
    if (state.detailedAnalytics) refreshOverviewCollections();
    if (state.view === "players") loadLeaderboard(1);
    if (state.view === "races") loadRaces(1);
    if (state.view === "time-trials" && typeof window.refreshTimeTrialDetailMode === "function") window.refreshTimeTrialDetailMode();
    return;
  }
  if (action === "goto") {
    setView(button.dataset.view);
    if (button.dataset.view === "players") loadLeaderboard(1);
    if (button.dataset.view === "races") loadRaces(1);
  } else if (action === "refresh") initialLoad();
  else if (action === "close-overlay") closeOverlay();
  else if (action === "open-player") openPlayer(button.dataset.pid, button.dataset.fc, button.dataset.name);
  else if (action === "player-profile-back") {
    const target = state.playerProfile && state.playerProfile.returnView || "players";
    setView(target);
  } else if (action === "player-profile-refresh") {
    const profile = state.playerProfile;
    if (profile) openPlayer(profile.pid, profile.friendCode, profile.playerName);
  } else if (action === "player-profile-export") exportPlayerRaceHistory();
  else if (action === "player-profile-export-vr") exportPlayerVRHistory();
  else if (action === "player-race-page") loadPlayerProfileRacePage(Number(button.dataset.page));
  else if (action === "open-race-record") openRaceRecord(raceFromButton(button), state.view);
  else if (action === "open-track-record") openTrackProfile(button.dataset.courseId, button.dataset.trackName, state.view);
  else if (action === "track-race-page") loadTrackProfilePage(Number(button.dataset.page));
  else if (action === "track-scan-retry") retryTrackProfileAnalytics();
  else if (action === "track-profile-back") {
    const target = state.trackProfile && state.trackProfile.returnView || "meta";
    setView(target);
  } else if (action === "race-profile-back") {
    const target = state.raceProfile && state.raceProfile.returnView || "races";
    setView(target);
  } else if (action === "player-vr-page") {
    if (state.playerProfile) {
      state.playerProfile.vrHistoryPage = Number(button.dataset.page) || 1;
      renderView();
    }
  } else if (action === "open-race") openRace(Number(button.dataset.index));
  else if (action === "race-page") loadRaces(Number(button.dataset.page));
  else if (action === "player-page") loadLeaderboard(Number(button.dataset.page));
  else if (action === "player-list-view") {
    state.playerListMode = button.dataset.list === "suspicious" ? "suspicious" : "leaderboard";
    if (state.playerListMode === "suspicious") {
      if (!state.suspiciousLoaded) loadSuspiciousPlayers(1, true);
      else renderView();
    } else renderView();
  }
  else if (action === "suspicious-load-more") loadSuspiciousPlayers(state.suspiciousNextPage, false);
  else if (action === "suspicious-retry") loadSuspiciousPlayers(1, true);
  else if (action === "favorite") {
    const fc = String(button.dataset.fc || "");
    if (state.favorites.has(fc)) state.favorites.delete(fc); else state.favorites.add(fc);
    saveFavorites(); renderView();
  } else if (action === "export-races") {
    exportCsv(state.races.map(race => ({ timestamp: race.timestamp, trackName: race.trackName, roomId: race.roomId, raceNumber: race.raceNumber, engineClassId: race.engineClassId, engineClass: engineClassLabel(race.engineClassId), participants: safeList(race.participants).length })), [
      { key: "timestamp", label: "timestamp" }, { key: "trackName", label: "track" }, { key: "roomId", label: "roomId" }, { key: "raceNumber", label: "raceNumber" }, { key: "engineClassId", label: "engineClassId (raw)" }, { key: "engineClass", label: "engineClass" }, { key: "participants", label: "participants" }
    ], "retro-rewind-races.csv");
  }
});
// If a room-snapshot Mii is missing or its renderer returns 404, try the
// player's persisted leaderboard Mii. If both are unavailable, remove only
// that avatar image; the player row itself remains usable.
document.addEventListener("error", event => {
  const image = event.target;
  if (!(image instanceof HTMLImageElement) || !image.classList.contains("room-player-mii")) return;
  const fallback = image.dataset.miiFallbackSrc;
  if (fallback && !image.dataset.miiFallbackTried) {
    image.dataset.miiFallbackTried = "true";
    image.src = fallback;
    return;
  }
  image.remove();
}, true);
document.addEventListener("submit", event => {
  if (event.target.id === "raceFilterForm") {
    event.preventDefault();
    state.raceFilters = Object.fromEntries(formQuery(event.target).entries());
    state.raceDateOverride = !!(state.raceFilters.from || state.raceFilters.to);
    loadRaces(1);
  } else if (event.target.id === "playerFilterForm") {
    event.preventDefault();
    state.leaderboardFilters.search = $("#playerSearch").value.trim();
    state.leaderboardFilters.sortBy = $("#playerSort").value;
    state.leaderboardFilters.vehicleFilter = $("#playerVehicle").value;
    state.leaderboardFilters.activeDays = $("#playerActive").value;
    state.leaderboardFilters.ascending = ["rank", "name"].includes(state.leaderboardFilters.sortBy);
    loadLeaderboard(1);
  }
});
document.addEventListener("input", event => {
  if (event.target.id === "roomSearch") {
    const value = event.target.value.toLowerCase();
    const filtered = state.rooms.filter(room => {
      const playerNames = roomPlayers(room).map(player => roomPlayerDisplayName(player) + " " + roomPlayerFriendCode(player)).join(" ");
      return [room.id, room.roomId, room.type, room.roomType, room.race && room.race.trackName, playerNames].join(" ").toLowerCase().includes(value);
    });
    $("#roomGrid").innerHTML = filtered.length ? filtered.map(roomCard).join("") : '<div class="empty-state">NO ROOMS MATCH THAT FILTER</div>';
  }
});
$("#refreshButton").addEventListener("click", () => initialLoad());
$("#detailOverlay").addEventListener("keydown", event => { if (event.key === "Escape") closeOverlay(); });
document.addEventListener("keydown", event => { if (event.key === "Escape") closeOverlay(); });

updateAnalyticsModeButton();
initialLoad();
setInterval(refreshLive, 20000);
setInterval(refreshSlow, 60000);
