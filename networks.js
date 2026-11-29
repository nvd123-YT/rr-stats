"use strict";

(() => {
  const WIIMMFI_JSON_URL = "https://wiimmfi.de/stats/mkwx?m=json";
  const WIIMMFI_URL = "https://wiimmfi.de/stats/game/mariokartwii/text";
  const WIIMMFI_PAGE = "https://wiimmfi.de/stats/mkw";
  const WIILINK_URL = "https://wfc.wiilink.ca/online/";
  const WIILINK_API = "https://api.wfc.wiilink24.com/api";
  const IKWFC_STATUS_URL = "http://thf-mods.com:91/status/";
  const NINJAWFC_API = "https://nas.ninjawfc.com/api";
  const REFRESH_MS = 60000;
  const INSTANCE_SNAPSHOT_MAX_AGE_MS = 15 * 60 * 1000;
  const networkState = {
    wiimmfi: { name: "Wiimmfi", onlinePlayers: null, rooms: null, players: [], roomGroups: [], status: "waiting", detail: "Waiting for the public Mario Kart Wii status feed", updatedAt: null },
    wiilink: { name: "WiiLink WFC", onlinePlayers: null, activePlayers: null, rooms: null, roomGroups: [], status: "waiting", detail: "Checking the public Mario Kart Wii API", updatedAt: null },
    ikwfc: { name: "IKWFC", onlinePlayers: null, activePlayers: null, onlineSessions: null, activeSessions: null, rooms: null, roomGroups: [], status: "linked", detail: "Official IKWFC status portal linked. A structured public room/stats API has not been verified, so player and room totals are not guessed.", updatedAt: null, url: IKWFC_STATUS_URL },
    ninjawfc: { name: "NinjaWFC", onlinePlayers: null, activePlayers: null, onlineSessions: null, activeSessions: null, rooms: null, roomGroups: [], status: "waiting", detail: "Checking public NinjaWFC groups and stats", updatedAt: null, url: "http://www.ninjawfc.com/stats.html" },
    dawnofthed: { name: "Dawnofthed WFC", onlinePlayers: null, activePlayers: null, onlineSessions: null, activeSessions: null, rooms: null, roomGroups: [], status: "waiting", detail: "Checking the public Dawnofthed WFC API snapshot", updatedAt: null, url: "https://dawnofthednetwork.wordpress.com/" },
    newwfc: { name: "NewWFC", onlinePlayers: null, activePlayers: null, onlineSessions: null, activeSessions: null, rooms: null, roomGroups: [], status: "waiting", detail: "Checking the NewWFC public MKWii API", updatedAt: null, url: "https://newwfc.xyz/mkw/" },
    cosmoswfc: { name: "Cosmos WFC", onlinePlayers: null, activePlayers: null, onlineSessions: null, activeSessions: null, rooms: null, roomGroups: [], status: "waiting", detail: "Checking the Cosmos WFC public API snapshot", updatedAt: null, url: "https://cosmos-wfc.com/" },
    altwfc: { name: "AltWFC / WFZwei", onlinePlayers: null, activePlayers: null, onlineSessions: null, activeSessions: null, rooms: null, roomGroups: [], status: "waiting", detail: "Checking the public WFZwei per-game session table", updatedAt: null, url: "http://zwei.moe:9001/" },
    lastAttempt: null,
    busy: false
  };
  let instanceSnapshotPromise = null;
  let instanceSnapshotValue = null;
  let instanceSnapshotAt = 0;

  const appState = () => typeof state !== "undefined" ? state : {};
  const visibleRecords = (items, compactLimit) => {
    const list = Array.isArray(items) ? items : [];
    return appState().detailedAnalytics ? list : list.slice(0, compactLimit);
  };
  const finite = value => value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value));
  const number = value => finite(value) ? Number(value) : null;
  const fmt = value => finite(value) ? Number(value).toLocaleString() : "—";
  const esc = value => String(value == null ? "" : value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const localTime = value => value ? new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "—";

  async function fetchText(url, timeoutMs) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs || 12000);
    try {
      const response = await fetch(url, {
        method: "GET",
        mode: "cors",
        cache: "no-store",
        headers: { "Accept": "text/plain, text/html, application/json;q=0.9, */*;q=0.8" },
        signal: controller.signal
      });
      if (!response.ok) throw new Error("HTTP " + response.status);
      return await response.text();
    } finally {
      clearTimeout(timeout);
    }
  }

  function decodeBase64(value) {
    if (!value) return "";
    try {
      let encoded = value.trim().replace(/\*/g, "=").replace(/\./g, "+").replace(/-/g, "/");
      encoded += "=".repeat((4 - encoded.length % 4) % 4);
      const binary = atob(encoded);
      const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
      return new TextDecoder().decode(bytes).replace(/\0/g, "").trim();
    } catch (_) {
      return "";
    }
  }

  function parseWiimmfiText(raw) {
    const text = String(raw || "");
    const blocks = text.split(/(?:^|\r?\n)\s*wiimmfi\s*=\s*status\s*/i).slice(1);
    const playersByPid = new Map();
    const roomGroups = new Map();

    const roleName = value => ({
      "0": "Offline", "1": "Online", "2": "Connecting",
      "3": "Viewer", "4": "Guest", "5": "Host"
    }[String(value)] || "Unknown");

    for (const block of blocks) {
      const fields = {};
      for (const line of block.split(/\r?\n/)) {
        const match = line.match(/^\s*([a-z0-9_]+)\s*=\s*(.*?)\s*$/i);
        if (match) fields[match[1].toLowerCase()] = match[2].trim();
      }
      const pid = fields.pid || "unknown-" + playersByPid.size;
      const statusBits = number(fields.ol_status != null ? fields.ol_status : fields.ol_stat);
      if (statusBits === null || (statusBits & 1) !== 1 || playersByPid.has(pid)) continue;

      const requestedSlots = Math.max(1, Math.min(2, number(fields.np) || 1));
      const names = [decodeBase64(fields.name1), decodeBase64(fields.name2)];
      const roomId = fields.room || "";
      const region = fields.region || "";
      const changedAt = number(fields.time);
      const statusAt = changedAt === null ? null : new Date(changedAt * 1000).toISOString();
      const flags = {
        online: !!(statusBits & 0x0001),
        privateRoom: !!(statusBits & 0x0002),
        global: !!(statusBits & 0x0004),
        continental: !!(statusBits & 0x0008),
        worldwide: !!(statusBits & 0x0010),
        active: !!(statusBits & 0x0020),
        race: !!(statusBits & 0x0040),
        battle: !!(statusBits & 0x0080),
        host: !!(statusBits & 0x0100),
        guest: !!(statusBits & 0x0200),
        viewer: !!(statusBits & 0x0400),
        searching: !!(statusBits & 0x1000),
        connecting: !!(statusBits & 0x2000)
      };
      const mode = flags.battle ? "Battle" : flags.race ? "Race"
        : flags.searching ? "Searching" : flags.connecting ? "Connecting" : "Online";
      const role = roleName(fields.ol_role);
      const onlinePlayers = [];

      for (let slot = 0; slot < requestedSlots; slot++) {
        const name = names[slot] || (slot === 1 && names[0] ? names[0] + " (2P)" : "Player " + pid);
        onlinePlayers.push(Object.assign({
          name, pid, room: roomId, region, slot: slot + 1,
          consolePlayerCount: requestedSlots,
          statusBits, mode, role, statusAt,
          statusCode: fields.status == null ? null : fields.status,
          onlineScope: flags.worldwide ? "Worldwide" : flags.continental ? "Continental" : flags.global ? "Global" : "—",
          feedFields: Object.assign({}, fields, { name1: names[0] || "", name2: names[1] || "" })
        }, flags));
      }
      playersByPid.set(pid, onlinePlayers);

      if (roomId && roomId !== "0") {
        if (!roomGroups.has(roomId)) {
          roomGroups.set(roomId, {
            id: roomId, region, privateRoom: flags.privateRoom,
            onlineScope: onlinePlayers[0].onlineScope, modes: new Set(), roster: []
          });
        }
        const room = roomGroups.get(roomId);
        onlinePlayers.forEach(player => {
          room.modes.add(player.mode);
          room.roster.push(player);
        });
      }
    }

    const players = Array.from(playersByPid.values()).flat();
    const rooms = Array.from(roomGroups.values()).map(room => ({
      id: room.id, region: room.region, privateRoom: room.privateRoom,
      onlineScope: room.onlineScope, mode: Array.from(room.modes).join(" / "),
      playerCount: room.roster.length, roster: room.roster
    }));
    const hasStatusFeed = blocks.length > 0;
    const explicitEmpty = /no\s+(?:players|racers|users)\s+online|nobody\s+online/i.test(text);
    const breakdown = {
      race: 0, battle: 0, searching: 0, connecting: 0, online: 0,
      active: 0, private: 0, public: 0, worldwide: 0, continental: 0,
      global: 0, hosts: 0, guests: 0, viewers: 0, consoles: playersByPid.size
    };
    const byRegion = new Map();
    for (const player of players) {
      breakdown.race += player.race ? 1 : 0;
      breakdown.battle += player.battle ? 1 : 0;
      breakdown.searching += player.searching ? 1 : 0;
      breakdown.connecting += player.connecting ? 1 : 0;
      breakdown.online += player.online ? 1 : 0;
      breakdown.active += player.active ? 1 : 0;
      breakdown.private += player.privateRoom ? 1 : 0;
      breakdown.public += player.privateRoom ? 0 : 1;
      breakdown.worldwide += player.worldwide ? 1 : 0;
      breakdown.continental += player.continental ? 1 : 0;
      breakdown.global += player.global ? 1 : 0;
      breakdown.hosts += player.host ? 1 : 0;
      breakdown.guests += player.guest ? 1 : 0;
      breakdown.viewers += player.viewer ? 1 : 0;
      if (player.region) byRegion.set(player.region, (byRegion.get(player.region) || 0) + 1);
    }
    const regions = Array.from(byRegion.entries())
      .map(([id, playerCount]) => ({ id, players: playerCount }))
      .sort((a, b) => b.players - a.players);

    return {
      onlinePlayers: hasStatusFeed || explicitEmpty ? players.length : null,
      rooms: hasStatusFeed ? rooms.length : explicitEmpty ? 0 : null,
      players, roomGroups: rooms, regions, breakdown,
      method: "Mario Kart Wii online-status records"
    };
  }

    function parseWiimmfiJson(payload) {
    if (!Array.isArray(payload)) return null;
    const rooms = payload.filter(record => record && String(record.type || "").toLowerCase() === "room");
    if (!rooms.length && payload.length) return null;
    const get = (record, keys) => {
      for (const key of keys) if (record[key] !== undefined && record[key] !== null && record[key] !== "") return record[key];
      return null;
    };
    const byRegion = new Map();
    const roomRows = rooms.map(record => {
      const rawPlayers = get(record, ["n_players", "player_count", "players_count", "count", "players"]);
      const roster = Array.isArray(rawPlayers) ? rawPlayers : Array.isArray(record.roster) ? record.roster : [];
      const players = roster.length ? roster.length : number(rawPlayers);
      const regionValue = get(record, ["region", "region_id", "rk"]);
      const region = regionValue == null ? "" : String(regionValue);
      const roomId = get(record, ["room_id", "rid", "room", "id"]);
      const privateValue = get(record, ["private", "is_private", "private_room"]);
      const privateRoom = privateValue == null ? null : typeof privateValue === "boolean" ? privateValue : /^(1|true|yes|private)$/i.test(String(privateValue));
      const details = Object.entries(record).filter(([key, value]) =>
        !["type","id","room","room_id","rid","region","region_id","rk","n_players","player_count","players_count","count","players","roster"].includes(key.toLowerCase()) &&
        value != null && value !== ""
      ).map(([key, value]) => ({ label: key.replace(/[_-]+/g, " "), value: typeof value === "object" ? JSON.stringify(value) : String(value) }));
      if (players !== null) byRegion.set(region || "Unknown", (byRegion.get(region || "Unknown") || 0) + players);
      return {
        id: roomId == null ? "" : String(roomId), region, players, playerCount: players,
        privateRoom, mode: get(record, ["mode", "room_type", "game_mode"]) || "",
        onlineScope: get(record, ["scope", "online_scope"]) || "",
        track: get(record, ["track_name", "course_name", "track", "track_id", "course"]) || "",
        created: get(record, ["created_at", "created", "start"]) || null,
        raceNumber: get(record, ["race_number", "nrace"]) || null,
        host: get(record, ["host", "host_name"]) || "",
        roster, details
      };
    });
    const totalPlayers = roomRows.reduce((sum, room) => sum + (room.players == null ? 0 : room.players), 0);
    const regions = Array.from(byRegion.entries()).map(([id, players]) => ({ id, players })).sort((a, b) => b.players - a.players);
    const breakdown = {
      rooms: roomRows.length, playerSlots: totalPlayers, regions: regions.length,
      roomsWithKnownAccess: roomRows.filter(room => room.privateRoom !== null).length,
      privateRooms: roomRows.filter(room => room.privateRoom === true).length,
      publicRooms: roomRows.filter(room => room.privateRoom === false).length,
      roomsWithTrack: roomRows.filter(room => !!room.track).length,
      roomsWithHost: roomRows.filter(room => !!room.host).length,
      roomsWithRaceNumber: roomRows.filter(room => room.raceNumber !== null).length,
      roomsWithRoster: roomRows.filter(room => Array.isArray(room.roster) && room.roster.length > 0).length,
      roomsWithExtraFields: roomRows.filter(room => Array.isArray(room.details) && room.details.length > 0).length
    };
    return {
      onlinePlayers: totalPlayers, rooms: roomRows.length,
      players: roomRows.flatMap(room => room.roster || []), roomGroups: roomRows, regions, breakdown,
      method: "Wiimmfi legacy mkwx JSON room records", source: "legacy-json"
    };
  }

  function explainFeedError(error) {
    const message = String(error && error.message || error || "Unknown fetch error");
    if (/load failed|failed to fetch|networkerror|fetch failed/i.test(message)) {
      return "browser request failed (possible CORS, Cloudflare protection or network filtering; the exact cause is not exposed)";
    }
    return message;
  }

  async function refreshWiimmfi() {
    // Prefer a same-origin snapshot collected by GitHub Actions to avoid browser CORS.
    let snapshot = null;
    let snapshotError = null;
    try {
      const response = await fetch("./wiimmfi-snapshot.json?t=" + Date.now(), {
        cache: "no-store", headers: { "Accept": "application/json" }
      });
      if (!response.ok) throw new Error("snapshot HTTP " + response.status);
      snapshot = await response.json();
    } catch (error) { snapshotError = explainFeedError(error); }

    const ageMs = snapshot && snapshot.fetchedAt ? Date.now() - Date.parse(snapshot.fetchedAt) : Infinity;
    const fresh = Number.isFinite(ageMs) && ageMs >= -60000 && ageMs <= 15 * 60 * 1000;
    if (snapshot && fresh) {
      let jsonParsed = null, textParsed = null;
      let jsonError = snapshot.json && snapshot.json.error || null;
      let textError = snapshot.text && snapshot.text.error || null;
      if (snapshot.json && snapshot.json.ok && snapshot.json.body) {
        try {
          jsonParsed = parseWiimmfiJson(JSON.parse(snapshot.json.body));
          if (!jsonParsed) jsonError = "JSON response did not match the recognized room schema";
        } catch (error) { jsonError = "JSON parse failed: " + String(error && error.message || error); }
      }
      if (snapshot.text && snapshot.text.ok && snapshot.text.body) {
        textParsed = parseWiimmfiText(snapshot.text.body);
        if (textParsed.onlinePlayers === null) textError = "Text response contained no readable online-status records";
      }
      if (jsonParsed || (textParsed && textParsed.onlinePlayers !== null)) {
        const hasJson = !!jsonParsed, hasText = !!(textParsed && textParsed.onlinePlayers !== null);
        const details = ["server-collected snapshot", "captured " + localTime(snapshot.fetchedAt)];
        if (hasJson) details.push("room-count feed readable");
        if (hasText) details.push("player/status feed readable");
        if (!hasJson && jsonError) details.push("JSON feed: " + jsonError);
        if (!hasText && textError) details.push("text feed: " + textError);
        networkState.wiimmfi = {
          name: "Wiimmfi",
          onlinePlayers: hasText ? textParsed.onlinePlayers : jsonParsed.onlinePlayers,
          rooms: hasJson ? jsonParsed.rooms : textParsed.rooms,
          players: hasText ? textParsed.players : [],
          roomGroups: hasText && textParsed.roomGroups.length ? textParsed.roomGroups : (jsonParsed ? jsonParsed.roomGroups : []),
          regions: hasText && textParsed.regions.length ? textParsed.regions : (jsonParsed ? jsonParsed.regions : []),
          breakdown: hasText ? textParsed.breakdown : (jsonParsed ? jsonParsed.breakdown : null),
          coverage: jsonParsed ? jsonParsed.breakdown : null,
          status: "live", detail: details.join(" · "),
          source: [hasJson ? "legacy-json" : null, hasText ? "status-text" : null].filter(Boolean).join("+"),
          error: details.filter(part => part.includes("feed:")).join(" · "),
          updatedAt: snapshot.fetchedAt
        };
        return;
      }
      networkState.wiimmfi = {
        name: "Wiimmfi", onlinePlayers: null, rooms: null, players: [],
        roomGroups: [], regions: [], breakdown: null, status: "unavailable",
        detail: "The server-side collector ran, but neither upstream feed returned a verified Mario Kart Wii snapshot",
        error: "JSON: " + (jsonError || "no valid data") + " · Text: " + (textError || "no valid data"),
        updatedAt: snapshot.fetchedAt
      };
      return;
    }

    // Direct-fetch fallback is useful before the first scheduled snapshot is published.
    const [jsonResult, textResult] = await Promise.allSettled([
      fetchText(WIIMMFI_JSON_URL, 12000), fetchText(WIIMMFI_URL, 12000)
    ]);
    let jsonParsed = null, textParsed = null;
    let jsonError = jsonResult.status === "rejected" ? explainFeedError(jsonResult.reason) : null;
    let textError = textResult.status === "rejected" ? explainFeedError(textResult.reason) : null;
    if (jsonResult.status === "fulfilled") {
      try { jsonParsed = parseWiimmfiJson(JSON.parse(jsonResult.value)); if (!jsonParsed) jsonError = "JSON response did not match the recognized room schema"; }
      catch (error) { jsonError = "JSON parse failed: " + String(error && error.message || error); }
    }
    if (textResult.status === "fulfilled") {
      textParsed = parseWiimmfiText(textResult.value);
      if (textParsed.onlinePlayers === null) textError = "Text response contained no readable online-status records";
    }
    if (jsonParsed || (textParsed && textParsed.onlinePlayers !== null)) {
      const hasJson = !!jsonParsed, hasText = !!(textParsed && textParsed.onlinePlayers !== null);
      networkState.wiimmfi = {
        name: "Wiimmfi",
        onlinePlayers: hasText ? textParsed.onlinePlayers : jsonParsed.onlinePlayers,
        rooms: hasJson ? jsonParsed.rooms : textParsed.rooms,
        players: hasText ? textParsed.players : [],
        roomGroups: hasText && textParsed.roomGroups.length ? textParsed.roomGroups : (jsonParsed ? jsonParsed.roomGroups : []),
        regions: hasText && textParsed.regions.length ? textParsed.regions : (jsonParsed ? jsonParsed.regions : []),
        breakdown: hasText ? textParsed.breakdown : (jsonParsed ? jsonParsed.breakdown : null),
        coverage: jsonParsed ? jsonParsed.breakdown : null,
        status: "live", detail: "Direct browser feed fallback",
        source: [hasJson ? "legacy-json" : null, hasText ? "status-text" : null].filter(Boolean).join("+"),
        error: null, updatedAt: new Date().toISOString()
      };
      return;
    }
    networkState.wiimmfi = {
      name: "Wiimmfi", onlinePlayers: null, rooms: null, players: [],
      roomGroups: [], regions: [], breakdown: null, status: "unavailable",
      detail: "Neither the server-side snapshot nor direct public feeds returned a verified Mario Kart Wii snapshot",
      error: "Snapshot: " + (snapshotError || "missing or older than 15 minutes") +
        " · JSON: " + (jsonError || "no valid data") + " · Text: " + (textError || "no valid data"),
      updatedAt: new Date().toISOString()
    };
  }

    function parseWiiLinkSnapshot(statsPayload, groupPayload, groupDetailsAvailable) {
    if (!statsPayload || typeof statsPayload !== "object" || Array.isArray(statsPayload) || !Array.isArray(groupPayload)) return null;

    const gameKey = Object.keys(statsPayload).find(key => key.toLowerCase() === "mariokartwii");
    const gameStats = gameKey ? statsPayload[gameKey] : {};
    const globalStats = statsPayload.global;
    if (!gameStats || typeof gameStats !== "object" || !globalStats || typeof globalStats !== "object") return null;
    const gameBreakdown = Object.entries(statsPayload)
      .filter(([key, value]) => key !== "global" && value && typeof value === "object" && !Array.isArray(value))
      .map(([game, value]) => ({
        game,
        online: number(value.online),
        active: number(value.active),
        groups: number(value.groups),
        extra: Object.fromEntries(Object.entries(value).filter(([key]) => !["online", "active", "groups"].includes(key)))
      }));

    const rooms = groupPayload
      .filter(group => group && (!group.game || String(group.game).toLowerCase() === "mariokartwii"))
      .map((group, index) => {
        const playerMap = group.players && typeof group.players === "object" && !Array.isArray(group.players)
          ? group.players : {};
        const players = Object.values(playerMap).map(player => ({
          name: player.name || "Unknown player",
          pid: player.pid || "",
          friendCode: player.fc || "",
          versusElo: number(player.ev),
          battleElo: number(player.eb),
          consolePlayers: Math.max(1, number(player.count) || 1),
          suspended: String(player.suspend || "0") !== "0",
          connectionMap: String(player.conn_map || ""),
          connectionFailures: number(player.conn_fail) || 0,
          miis: Array.isArray(player.mii) ? player.mii.map(mii => ({
            name: mii && mii.name ? String(mii.name) : "",
            hasData: !!(mii && (mii.data || mii.mii))
          })) : [],
          rawFields: Object.assign({}, player)
        }));
        return {
          id: String(group.id || "Room " + (index + 1)),
          type: group.type || "unknown",
          region: group.rk || "",
          host: group.host == null ? "" : String(group.host),
          created: group.created || null,
          suspended: !!group.suspend,
          joinable: !group.suspend,
          race: group.race || null,
          players,
          playerSlots: players.reduce((sum, player) => sum + player.consolePlayers, 0),
          rawFields: Object.fromEntries(Object.entries(group).filter(([key]) => !["players"].includes(key)))
        };
      });

    const roomPlayerSlots = rooms.reduce((sum, room) => sum + room.playerSlots, 0);
    const roomConsoleSessions = rooms.reduce((sum, room) => sum + room.players.length, 0);
    // /api/stats counts GameSpy sessions (consoles). Room player records also expose
    // local-player slots, so only split-screen extras are added to the console count.
    const extraLocalSlots = Math.max(0, roomPlayerSlots - roomConsoleSessions);
    const onlineSessions = gameKey ? number(gameStats.online) : 0;
    const activeSessions = gameKey ? number(gameStats.active) : 0;
    const onlinePlayers = (onlineSessions === null ? 0 : onlineSessions) + extraLocalSlots;
    const activePlayers = (activeSessions === null ? 0 : activeSessions) + extraLocalSlots;
    const roomCount = number(gameStats.groups) !== null ? Number(gameStats.groups) : rooms.length;

    return {
      onlinePlayers: groupDetailsAvailable === false ? null : onlinePlayers,
      onlineSessions,
      activePlayers: groupDetailsAvailable === false ? null : activePlayers,
      activeSessions,
      rooms: roomCount, roomGroups: rooms,
      globalOnline: number(globalStats.online),
      globalActive: number(globalStats.active),
      globalGroups: number(globalStats.groups),
      gameBreakdown,
      gamePayload: gameStats,
      globalPayload: globalStats,
      status: "live",
      detail: "Live Mario Kart Wii stats and WiiLink all-game totals from its public API",
      updatedAt: new Date().toISOString()
    };
  }

    async function fetchWiiLinkJson(endpoint) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(WIILINK_API + endpoint, {
        method: "GET",
        mode: "cors",
        credentials: "omit",
        cache: "no-store",
        redirect: "follow",
        headers: { "Accept": "application/json" },
        signal: controller.signal
      });
      const body = await response.text();
      if (!response.ok) throw new Error(endpoint + " returned HTTP " + response.status + (body ? ": " + body.slice(0, 180) : ""));
      try {
        return JSON.parse(body);
      } catch (error) {
        throw new Error(endpoint + " returned invalid JSON: " + String(error && error.message || error) + (body ? " · " + body.slice(0, 120) : ""));
      }
    } finally {
      clearTimeout(timeout);
    }
  }

  async function refreshWiiLink() {
    // The official WiiLink web client reads the complete public stats and group feeds,
    // then filters Mario Kart Wii from the returned group list.
    const statsPath = "/stats";
    const groupsPath = "/groups";
    const [statsResult, groupsResult] = await Promise.allSettled([
      fetchWiiLinkJson(statsPath),
      fetchWiiLinkJson(groupsPath)
    ]);

    if (statsResult.status === "rejected") {
      const statsError = explainFeedError(statsResult.reason);
      const groupsError = groupsResult.status === "rejected"
        ? explainFeedError(groupsResult.reason) : null;
      networkState.wiilink = {
        name: "WiiLink WFC", onlinePlayers: null, activePlayers: null,
        onlineSessions: null, activeSessions: null, rooms: null,
        roomGroups: [], regions: [], status: "unavailable",
        detail: "The WiiLink stats endpoint could not be read",
        error: statsError + (groupsError ? " · " + groupsPath + ": " + groupsError : ""),
        updatedAt: new Date().toISOString()
      };
      return;
    }

    const groupsPayload = groupsResult.status === "fulfilled" ? groupsResult.value : [];
    const parsed = parseWiiLinkSnapshot(statsResult.value, groupsPayload, groupsResult.status === "fulfilled");
    if (!parsed) {
      networkState.wiilink = {
        name: "WiiLink WFC", onlinePlayers: null, activePlayers: null,
        onlineSessions: null, activeSessions: null, rooms: null,
        roomGroups: [], regions: [], status: "unavailable",
        detail: "WiiLink stats endpoint responded, but its JSON shape was not recognized",
        error: "Stats payload keys: " + Object.keys(statsResult.value || {}).join(", "),
        updatedAt: new Date().toISOString()
      };
      return;
    }

    const groupError = groupsResult.status === "rejected"
      ? explainFeedError(groupsResult.reason) : null;
    const rooms = parsed.roomGroups || [];
    const players = rooms.flatMap(room => room.players || []);
    parsed.roomBreakdown = {
      public: rooms.filter(room => room.type === "anybody").length,
      private: rooms.filter(room => room.type === "private").length,
      joinable: rooms.filter(room => room.joinable).length,
      suspended: rooms.filter(room => room.suspended).length,
      withRace: rooms.filter(room => room.race && Number(room.race.num || 0) > 0).length,
      withHost: rooms.filter(room => !!room.host).length,
      versus: rooms.filter(room => String(room.region || "").toLowerCase().startsWith("vs")).length,
      battle: rooms.filter(room => String(room.region || "").toLowerCase().startsWith("bt")).length
    };
    parsed.playerBreakdown = {
      rosterEntries: players.length,
      localSlots: players.reduce((sum, player) => sum + (number(player.consolePlayers) || 0), 0),
      withFriendCode: players.filter(player => !!player.friendCode).length,
      withVersusElo: players.filter(player => number(player.versusElo) !== null).length,
      withBattleElo: players.filter(player => number(player.battleElo) !== null).length,
      suspended: players.filter(player => player.suspended).length,
      connectionFailures: players.reduce((sum, player) => sum + (number(player.connectionFailures) || 0), 0),
      miiSlots: players.reduce((sum, player) => sum + (player.miis || []).length, 0)
    };
    networkState.wiilink = Object.assign({
      name: "WiiLink WFC",
      regions: [],
      error: groupError,
      detail: groupError
        ? "Console/session and room totals are live; player-slot and room details are incomplete because the group feed failed"
        : "Live Mario Kart Wii group/player telemetry plus WiiLink all-game totals"
    }, parsed, {
      status: groupError ? "partial" : "live"
    });
  }

  async function fetchInstanceSnapshot() {
    if (instanceSnapshotValue && Date.now() - instanceSnapshotAt < 30000) return instanceSnapshotValue;
    if (instanceSnapshotPromise) return instanceSnapshotPromise;
    instanceSnapshotPromise = (async () => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      try {
        const response = await fetch("./wfc-instances-snapshot.json?ts=" + Date.now(), {
          method: "GET", mode: "same-origin", cache: "no-store",
          headers: { "Accept": "application/json" }, signal: controller.signal
        });
        if (!response.ok) throw new Error("WFC snapshot HTTP " + response.status);
        const payload = await response.json();
        instanceSnapshotValue = payload;
        instanceSnapshotAt = Date.now();
        return payload;
      } finally {
        clearTimeout(timeout);
      }
    })();
    try {
      return await instanceSnapshotPromise;
    } finally {
      instanceSnapshotPromise = null;
    }
  }

  async function fetchInstanceJson(url) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);
    try {
      const response = await fetch(url, {
        method: "GET", mode: "cors", credentials: "omit", cache: "no-store",
        headers: { "Accept": "application/json" }, signal: controller.signal
      });
      const body = await response.text();
      if (!response.ok) throw new Error("HTTP " + response.status + (body ? ": " + body.slice(0, 140) : ""));
      try { return JSON.parse(body); }
      catch (error) { throw new Error("Invalid JSON: " + String(error && error.message || error)); }
    } finally {
      clearTimeout(timeout);
    }
  }

  function addWfcBreakdowns(parsed, name, groupError) {
    const rooms = parsed.roomGroups || [];
    const players = rooms.flatMap(room => room.players || []);
    parsed.name = name;
    parsed.roomBreakdown = {
      public: rooms.filter(room => room.type === "anybody").length,
      private: rooms.filter(room => room.type === "private").length,
      joinable: rooms.filter(room => room.joinable).length,
      suspended: rooms.filter(room => room.suspended).length,
      withRace: rooms.filter(room => room.race && Number(room.race.num || 0) > 0).length,
      withHost: rooms.filter(room => !!room.host).length,
      versus: rooms.filter(room => String(room.region || "").toLowerCase().startsWith("vs")).length,
      battle: rooms.filter(room => String(room.region || "").toLowerCase().startsWith("bt")).length
    };
    parsed.playerBreakdown = {
      rosterEntries: players.length,
      localSlots: players.reduce((sum, player) => sum + (number(player.consolePlayers) || 0), 0),
      withFriendCode: players.filter(player => !!player.friendCode).length,
      withVersusElo: players.filter(player => number(player.versusElo) !== null).length,
      withBattleElo: players.filter(player => number(player.battleElo) !== null).length,
      suspended: players.filter(player => player.suspended).length,
      connectionFailures: players.reduce((sum, player) => sum + (number(player.connectionFailures) || 0), 0),
      miiSlots: players.reduce((sum, player) => sum + (player.miis || []).length, 0)
    };
    parsed.status = groupError ? "partial" : "live";
    parsed.error = groupError || null;
    return parsed;
  }

  function parseGroupOnlySnapshot(groupPayload, name, diagnostic, updatedAt) {
    if (!Array.isArray(groupPayload)) return null;
    const syntheticStats = {
      global: {},
      mariokartwii: { online: null, active: null, groups: groupPayload.length }
    };
    const parsed = parseWiiLinkSnapshot(syntheticStats, groupPayload, true);
    if (!parsed) return null;
    // A room roster is not the same as the network's complete online-session
    // count. Keep aggregate population figures blank when /stats is unavailable.
    parsed.onlinePlayers = null;
    parsed.activePlayers = null;
    parsed.onlineSessions = null;
    parsed.activeSessions = null;
    parsed.rooms = groupPayload.length;
    addWfcBreakdowns(parsed, name, diagnostic || "Only the public group roster feed was readable; network-wide stats were unavailable.");
    parsed.status = "partial";
    parsed.detail = "Live public rooms and in-room player records are readable; complete network population counters are not available.";
    parsed.updatedAt = updatedAt || new Date().toISOString();
    return parsed;
  }

  function parseInstanceSnapshot(snapshot, key, name) {
    const item = snapshot && snapshot.instances && snapshot.instances[key];
    if (!item) return null;
    const stats = item.stats || {};
    const groups = item.groups || {};
    const fetchedAt = snapshot.fetchedAt || item.fetchedAt || null;
    let statsPayload = null, groupPayload = [], groupOk = false;
    if (stats.ok && stats.body) {
      try { statsPayload = JSON.parse(stats.body); } catch (_) {}
    }
    if (groups.ok && groups.body) {
      try {
        const parsedGroups = JSON.parse(groups.body);
        if (Array.isArray(parsedGroups)) { groupPayload = parsedGroups; groupOk = true; }
      } catch (_) {}
    }
    if (!statsPayload && groupOk) {
      const parsed = parseGroupOnlySnapshot(groupPayload, name, stats.error || "The public /stats endpoint did not return data.", fetchedAt);
      if (!parsed) return null;
      parsed.url = key === "ikwfc" ? IKWFC_STATUS_URL : key === "newwfc" ? "https://newwfc.xyz/mkw/" : "http://www.ninjawfc.com/stats.html";
      const age = fetchedAt ? Date.now() - new Date(fetchedAt).getTime() : Infinity;
      if (age > INSTANCE_SNAPSHOT_MAX_AGE_MS) {
        parsed.status = "partial";
        parsed.error = (parsed.error ? parsed.error + " · " : "") + "Last collector snapshot is stale (" + Math.round(age / 60000) + " minutes old).";
      }
      return parsed;
    }
    if (!statsPayload) {
      return {
        name, status: "unavailable", onlinePlayers: null, activePlayers: null,
        onlineSessions: null, activeSessions: null, rooms: null, roomGroups: [],
        error: stats.error || "The public stats feed is unavailable.",
        detail: name + " public stats could not be read.",
        updatedAt: fetchedAt
      };
    }
    const parsed = parseWiiLinkSnapshot(statsPayload, groupOk ? groupPayload : [], groupOk);
    if (!parsed) {
      return {
        name, status: "unavailable", onlinePlayers: null, activePlayers: null,
        onlineSessions: null, activeSessions: null, rooms: null, roomGroups: [],
        error: "Unrecognized /api/stats or /api/groups JSON shape.",
        detail: name + " responded, but its public JSON format was not recognized.",
        updatedAt: fetchedAt
      };
    }
    addWfcBreakdowns(parsed, name, groupOk ? null : (groups.error || "The public group roster feed is unavailable."));
    const age = fetchedAt ? Date.now() - new Date(fetchedAt).getTime() : Infinity;
    if (age > INSTANCE_SNAPSHOT_MAX_AGE_MS) {
      parsed.status = "partial";
      parsed.error = (parsed.error ? parsed.error + " · " : "") + "Last collector snapshot is stale (" + Math.round(age / 60000) + " minutes old).";
    }
    parsed.detail = "Public live Mario Kart Wii stats, active room rosters and visible player ELO from " + name + ".";
    parsed.updatedAt = fetchedAt;
    parsed.sourceUpdatedAt = fetchedAt;
    return parsed;
  }

  function parseDawnofthedSnapshot(snapshot) {
    const item = snapshot && snapshot.dawnofthed && snapshot.dawnofthed.api;
    if (!item) return null;
    const stats = item.stats || {};
    const groups = item.groups || {};
    const fetchedAt = snapshot.fetchedAt || null;
    let statsPayload = null, groupPayload = [], groupOk = false;
    if (stats.ok && stats.body) {
      try { statsPayload = JSON.parse(stats.body); } catch (_) {}
    }
    if (groups.ok && groups.body) {
      try {
        const value = JSON.parse(groups.body);
        if (Array.isArray(value)) { groupPayload = value; groupOk = true; }
      } catch (_) {}
    }
    if (!statsPayload && groupOk) {
      const parsed = parseGroupOnlySnapshot(
        groupPayload, "Dawnofthed WFC",
        stats.error || "The public /api/stats endpoint did not return data.", fetchedAt
      );
      if (!parsed) return null;
      parsed.url = "https://dawnofthednetwork.wordpress.com/";
      parsed.detail = "Public Dawnofthed WFC groups and live player roster; complete network stats are unavailable.";
      return parsed;
    }
    if (!statsPayload) {
      return {
        name: "Dawnofthed WFC", status: "unavailable",
        onlinePlayers: null, activePlayers: null,
        onlineSessions: null, activeSessions: null, rooms: null, roomGroups: [],
        error: stats.error || "The public Dawnofthed /api/stats feed is unavailable.",
        detail: "The server-collected Dawnofthed WFC status snapshot has no readable stats response.",
        updatedAt: fetchedAt,
        url: "https://dawnofthednetwork.wordpress.com/"
      };
    }
    const parsed = parseWiiLinkSnapshot(statsPayload, groupOk ? groupPayload : [], groupOk);
    if (!parsed) {
      return {
        name: "Dawnofthed WFC", status: "unavailable",
        onlinePlayers: null, activePlayers: null,
        onlineSessions: null, activeSessions: null, rooms: null, roomGroups: [],
        error: "Dawnofthed returned an unrecognized /api/stats or /api/groups JSON shape.",
        detail: "The server responded, but RR Stats could not validate the public feed schema.",
        updatedAt: fetchedAt,
        url: "https://dawnofthednetwork.wordpress.com/"
      };
    }
    addWfcBreakdowns(
      parsed, "Dawnofthed WFC",
      groupOk ? null : (groups.error || "The public /api/groups feed is unavailable.")
    );
    parsed.detail = "Server-collected live Mario Kart Wii counts, active groups, player roster, friend codes, VS / Battle ELO and connection telemetry from Dawnofthed WFC.";
    parsed.updatedAt = fetchedAt;
    parsed.sourceUpdatedAt = fetchedAt;
    parsed.url = "https://dawnofthednetwork.wordpress.com/";
    const age = fetchedAt ? Date.now() - new Date(fetchedAt).getTime() : Infinity;
    if (!Number.isFinite(age) || age > INSTANCE_SNAPSHOT_MAX_AGE_MS) {
      parsed.status = "partial";
      parsed.error = [parsed.error, "Last server-collected snapshot is stale (" +
        (Number.isFinite(age) ? Math.round(age / 60000) + " minutes old" : "timestamp missing") + ")."].filter(Boolean).join(" · ");
    }
    return parsed;
  }

  function parseCosmosWfcSnapshot(snapshot) {
    const item = snapshot && snapshot.instances && snapshot.instances.cosmoswfc;
    if (!item) return null;
    const stats = item.stats || {};
    const groups = item.groups || {};
    const fetchedAt = snapshot.fetchedAt || null;
    let statsPayload = null, groupPayload = [], groupOk = false;
    if (stats.ok && stats.body) {
      try { statsPayload = JSON.parse(stats.body); } catch (_) {}
    }
    if (groups.ok && groups.body) {
      try {
        const value = JSON.parse(groups.body);
        if (Array.isArray(value)) { groupPayload = value; groupOk = true; }
      } catch (_) {}
    }
    if (!statsPayload || !statsPayload.global || typeof statsPayload.global !== "object") {
      return {
        name: "Cosmos WFC", status: "unavailable",
        onlinePlayers: null, activePlayers: null,
        onlineSessions: null, activeSessions: null, rooms: null, roomGroups: [],
        error: stats.error || "Cosmos WFC did not return a valid public global stats object.",
        detail: "The Cosmos WFC public stats response could not be validated.",
        updatedAt: fetchedAt, url: "https://cosmos-wfc.com/"
      };
    }

    const gameKey = Object.keys(statsPayload).find(key => key.toLowerCase() === "mariokartwii");
    let parsed = gameKey
      ? parseWiiLinkSnapshot(statsPayload, groupOk ? groupPayload : [], groupOk)
      : null;

    if (!parsed && !gameKey && groupOk && groupPayload.length > 0) {
      parsed = parseGroupOnlySnapshot(
        groupPayload, "Cosmos WFC",
        "The API returned no MKWii-specific stats bucket; displaying only its game-filtered room roster.",
        fetchedAt
      );
      if (parsed) parsed.rooms = groupPayload.length;
    }

    if (!parsed && !gameKey && groupOk && groupPayload.length === 0) {
      const global = statsPayload.global;
      const globalOnline = number(global.online);
      const globalActive = number(global.active);
      const globalGroups = number(global.groups);
      if (globalOnline === 0 && globalActive === 0 && globalGroups === 0) {
        parsed = parseGroupOnlySnapshot([], "Cosmos WFC", null, fetchedAt);
        if (parsed) {
          parsed.onlinePlayers = 0;
          parsed.activePlayers = 0;
          parsed.onlineSessions = 0;
          parsed.activeSessions = 0;
          parsed.rooms = 0;
          parsed.status = "live";
          parsed.error = null;
          parsed.detail = "Cosmos WFC's public API returned zero global sessions and no Mario Kart Wii groups. Its current MKWii population is therefore safely reported as zero.";
        }
      }
    }

    if (!parsed) {
      return {
        name: "Cosmos WFC", status: "unavailable",
        onlinePlayers: null, activePlayers: null,
        onlineSessions: null, activeSessions: null,
        rooms: groupOk ? groupPayload.length : null,
        roomGroups: [],
        error: !gameKey
          ? "Cosmos WFC returned only all-game totals, so nonzero global activity cannot be attributed to Mario Kart Wii."
          : "Cosmos WFC returned an unrecognized Mario Kart Wii stats schema.",
        detail: "Cosmos WFC is reachable, but the API did not provide a count that can safely be attributed to Mario Kart Wii.",
        updatedAt: fetchedAt, url: "https://cosmos-wfc.com/"
      };
    }

    if (gameKey) {
      addWfcBreakdowns(
        parsed, "Cosmos WFC",
        groupOk ? null : (groups.error || "The public Cosmos group roster feed is unavailable.")
      );
      parsed.detail = "Public Cosmos WFC Mario Kart Wii stats and active room/player records.";
    } else {
      addWfcBreakdowns(parsed, "Cosmos WFC", parsed.error || null);
    }

    parsed.name = "Cosmos WFC";
    parsed.url = "https://cosmos-wfc.com/";
    parsed.updatedAt = fetchedAt;
    parsed.sourceUpdatedAt = fetchedAt;
    const age = fetchedAt ? Date.now() - new Date(fetchedAt).getTime() : Infinity;
    if (!Number.isFinite(age) || age > INSTANCE_SNAPSHOT_MAX_AGE_MS) {
      parsed.status = "partial";
      parsed.error = [parsed.error, "Last server-collected snapshot is stale (" +
        (Number.isFinite(age) ? Math.round(age / 60000) + " minutes old" : "timestamp missing") + ")."].filter(Boolean).join(" · ");
    }
    return parsed;
  }

  async function refreshCosmosWfc() {
    try {
      const snapshot = await fetchInstanceSnapshot();
      const parsed = parseCosmosWfcSnapshot(snapshot);
      if (parsed) {
        networkState.cosmoswfc = parsed;
        return;
      }
      const item = snapshot && snapshot.instances && snapshot.instances.cosmoswfc;
      const statsError = item && item.stats && item.stats.error;
      const groupsError = item && item.groups && item.groups.error;
      networkState.cosmoswfc = Object.assign({}, networkState.cosmoswfc, {
        status: "unavailable",
        onlinePlayers: null, activePlayers: null,
        onlineSessions: null, activeSessions: null,
        rooms: null, roomGroups: [],
        error: [statsError, groupsError].filter(Boolean).join(" · ") || "No valid Cosmos WFC snapshot has been published yet.",
        detail: "Waiting for the collector to read https://api.cosmos-wfc.com/api.",
        updatedAt: snapshot && snapshot.fetchedAt || null
      });
    } catch (error) {
      networkState.cosmoswfc = Object.assign({}, networkState.cosmoswfc, {
        status: "unavailable",
        error: String(error && error.message || error),
        detail: "The same-origin Cosmos WFC server snapshot could not be loaded.",
        updatedAt: new Date().toISOString()
      });
    }
  }

  function parseAltWfcSnapshot(snapshot) {
    const page = snapshot && snapshot.altwfc && snapshot.altwfc.statsPage;
    if (!page) return null;
    const fetchedAt = snapshot.fetchedAt || null;
    const unavailable = (error, detail) => ({
      name: "AltWFC / WFZwei", status: "unavailable",
      onlinePlayers: null, activePlayers: null,
      onlineSessions: null, activeSessions: null,
      rooms: null, roomGroups: [], gameRows: [],
      error: error || "The public WFZwei stats page could not be read.",
      detail: detail || "The server-collected AltWFC/WFZwei session table is unavailable.",
      updatedAt: fetchedAt, url: "http://zwei.moe:9001/"
    });
    if (!page.ok || Number(page.status) !== 200 || !page.body) {
      return unavailable(
        page.error || "WFZwei stats endpoint returned HTTP " + (page.status || "error") + ".",
        "Waiting for the public AltWFC/WFZwei per-game session page to respond."
      );
    }

    const tableRows = [...String(page.body).matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)];
    if (!tableRows.length) {
      return unavailable(
        "WFZwei returned HTML without the expected Game ID / # Players table.",
        "The public page responded, but its format could not be validated."
      );
    }
    const cellsFor = row => [...row.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(match =>
      match[1]
        .replace(/<[^>]*>/g, " ")
        .replace(/&nbsp;/gi, " ")
        .replace(/&amp;/gi, "&")
        .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
        .replace(/\s+/g, " ")
        .trim()
    );
    const header = cellsFor(tableRows[0][1]).map(value => value.toLowerCase());
    if (!header.some(value => value.includes("game id")) ||
        !header.some(value => value.includes("# players") || value.includes("players"))) {
      return unavailable(
        "WFZwei stats table header did not contain Game ID and # Players.",
        "The public page responded, but RR Stats could not verify its per-game population fields."
      );
    }

    const knownMkwiiIds = new Set(["rmce01", "rmcj01", "rmck01", "rmcp01"]);
    const gameRows = [];
    for (const row of tableRows.slice(1)) {
      const cells = cellsFor(row[1]);
      if (cells.length < 2 || !cells[0]) continue;
      const gameId = cells[0];
      const normalizedId = gameId.toLowerCase().replace(/[\s_-]/g, "");
      const playersText = cells[1].replace(/,/g, "");
      const players = Number.parseInt(playersText, 10);
      if (!Number.isFinite(players) || players < 0) continue;
      const isMarioKartWii = knownMkwiiIds.has(normalizedId) ||
        ["mariokartwii", "mariokart", "mkwii"].includes(normalizedId) ||
        /^mariokartwii(?:usa|pal|eur|jpn|japan|korea)$/.test(normalizedId);
      gameRows.push({ gameId, players, isMarioKartWii });
    }

    const mkwiiRows = gameRows.filter(row => row.isMarioKartWii);
    const onlinePlayers = mkwiiRows.reduce((sum, row) => sum + row.players, 0);
    const parsed = {
      name: "AltWFC / WFZwei",
      status: "live",
      onlinePlayers,
      activePlayers: null,
      onlineSessions: null,
      activeSessions: null,
      rooms: null,
      roomGroups: [],
      gameRows: mkwiiRows,
      totalGameRows: gameRows.length,
      error: null,
      detail: "Live per-game player counts from the public WFZwei stats page. Mario Kart Wii rows are matched by known RMC game IDs; room lists, player names and race history are not published by this page.",
      updatedAt: fetchedAt,
      sourceUpdatedAt: fetchedAt,
      url: "http://zwei.moe:9001/"
    };
    const age = fetchedAt ? Date.now() - new Date(fetchedAt).getTime() : Infinity;
    if (!Number.isFinite(age) || age > INSTANCE_SNAPSHOT_MAX_AGE_MS) {
      parsed.status = "partial";
      parsed.error = "Last server-collected WFZwei snapshot is stale (" +
        (Number.isFinite(age) ? Math.round(age / 60000) + " minutes old" : "timestamp missing") + ").";
    }
    return parsed;
  }

  async function refreshAltWfc() {
    try {
      const snapshot = await fetchInstanceSnapshot();
      const parsed = parseAltWfcSnapshot(snapshot);
      if (parsed) {
        networkState.altwfc = parsed;
        return;
      }
      const page = snapshot && snapshot.altwfc && snapshot.altwfc.statsPage;
      networkState.altwfc = Object.assign({}, networkState.altwfc, {
        status: "unavailable",
        onlinePlayers: null, activePlayers: null,
        onlineSessions: null, activeSessions: null,
        rooms: null, roomGroups: [], gameRows: [],
        error: page && page.error || "No valid AltWFC/WFZwei stats snapshot has been published yet.",
        detail: "Waiting for the scheduled collector to read the public WFZwei stats page.",
        updatedAt: snapshot && snapshot.fetchedAt || null
      });
    } catch (error) {
      networkState.altwfc = Object.assign({}, networkState.altwfc, {
        status: "unavailable",
        onlinePlayers: null, rooms: null, roomGroups: [],
        error: String(error && error.message || error),
        detail: "The same-origin AltWFC/WFZwei stats snapshot could not be loaded.",
        updatedAt: new Date().toISOString()
      });
    }
  }

  async function refreshDawnofthed() {
    try {
      const snapshot = await fetchInstanceSnapshot();
      const parsed = parseDawnofthedSnapshot(snapshot);
      if (parsed) {
        networkState.dawnofthed = parsed;
        return;
      }
      const api = snapshot && snapshot.dawnofthed && snapshot.dawnofthed.api;
      const statsError = api && api.stats && api.stats.error;
      const groupsError = api && api.groups && api.groups.error;
      networkState.dawnofthed = Object.assign({}, networkState.dawnofthed, {
        status: "unavailable",
        onlinePlayers: null, activePlayers: null,
        onlineSessions: null, activeSessions: null, rooms: null, roomGroups: [],
        error: [statsError, groupsError].filter(Boolean).join(" · ") || "No valid Dawnofthed stats snapshot has been published yet.",
        detail: "Waiting for the collector to read the public API at http://172.8.199.18/api.",
        updatedAt: snapshot && snapshot.fetchedAt || null
      });
    } catch (error) {
      networkState.dawnofthed = Object.assign({}, networkState.dawnofthed, {
        status: "unavailable",
        error: String(error && error.message || error),
        detail: "The same-origin Dawnofthed server snapshot could not be loaded.",
        updatedAt: new Date().toISOString()
      });
    }
  }

  async function refreshWfcInstance(key, name, baseUrl) {
    let snapshotParsed = null;
    let snapshotError = null;
    try {
      const snapshot = await fetchInstanceSnapshot();
      snapshotParsed = parseInstanceSnapshot(snapshot, key, name);
      if (snapshotParsed && snapshotParsed.status === "unavailable") {
        snapshotError = snapshotParsed.error || "The stored snapshot has no readable source data.";
        snapshotParsed = null;
      }
    } catch (error) {
      snapshotError = String(error && error.message || error);
    }

    // The documented NinjaWFC host currently presents a Netgear router TLS
    // certificate (CN www.routerlogin.net), not a NinjaWFC certificate. Never
    // fetch player data from that unrelated device or downgrade to HTTP.
    // Continue showing a valid server-collected snapshot if one exists.
    if (key === "ninjawfc") {
      if (snapshotParsed) {
        networkState[key] = Object.assign({}, snapshotParsed, {
          url: "http://www.ninjawfc.com/stats.html",
          detail: snapshotParsed.detail + " · Live endpoint currently fails certificate identity validation; displaying the last verified collector snapshot."
        });
      } else {
        networkState[key] = Object.assign({}, networkState[key], {
          status: "unavailable",
          onlinePlayers: null, activePlayers: null,
          onlineSessions: null, activeSessions: null,
          rooms: null, roomGroups: [],
          error: "The public stats page at www.ninjawfc.com still requests nas.ninjawfc.com. The NAS host currently presents a Netgear router certificate (www.routerlogin.net), not a NinjaWFC certificate, and its HTTP port refuses connections. The official website is reachable over HTTP, but its HTTPS certificate is also misconfigured. Waiting for the operator to restore the API hostname/certificate.",
          detail: "The official NinjaWFC stats page is linked, but its underlying room API is unavailable; no data is fetched from an unverified router endpoint.",
          updatedAt: new Date().toISOString(),
          url: "http://www.ninjawfc.com/stats.html"
        });
      }
      return;
    }

    // Query compatible stats/groups APIs directly on each one-minute page refresh.
    // IKWFC is handled separately because its supplied status URL is an HTML portal,
    // not a verified JSON /stats + /groups API.
    let directError = null;
    try {
      const suffix = "?game=mariokartwii";
      const [statsResult, groupsResult] = await Promise.allSettled([
        fetchInstanceJson(baseUrl + "/stats" + suffix),
        fetchInstanceJson(baseUrl + "/groups" + suffix)
      ]);
      const groupOk = groupsResult.status === "fulfilled" && Array.isArray(groupsResult.value);
      let parsed = null;
      if (statsResult.status === "fulfilled") {
        parsed = parseWiiLinkSnapshot(statsResult.value, groupOk ? groupsResult.value : [], groupOk);
        if (parsed) {
          addWfcBreakdowns(parsed, name, groupOk ? null : String(groupsResult.reason || "Group feed unavailable"));
          parsed.detail = "Direct live stats and active player rosters from " + name + ".";
        }
      } else if (groupOk) {
        parsed = parseGroupOnlySnapshot(groupsResult.value, name, String(statsResult.reason || "Stats endpoint unavailable"));
      }
      if (!parsed) {
        directError = [
          statsResult.status === "rejected" ? "stats: " + String(statsResult.reason && statsResult.reason.message || statsResult.reason) : "",
          groupsResult.status === "rejected" ? "groups: " + String(groupsResult.reason && groupsResult.reason.message || groupsResult.reason) : ""
        ].filter(Boolean).join(" · ") || "Unrecognized public stats/groups JSON shape.";
        throw new Error(directError);
      }
      parsed.updatedAt = new Date().toISOString();
      parsed.url = key === "ikwfc" ? IKWFC_STATUS_URL : key === "newwfc" ? "https://newwfc.xyz/mkw/" : "http://www.ninjawfc.com/stats.html";
      networkState[key] = parsed;
      return;
    } catch (error) {
      directError = directError || String(error && error.message || error);
    }

    if (snapshotParsed) {
      const priorError = [snapshotParsed.error, directError].filter(Boolean).join(" · ");
      networkState[key] = Object.assign({}, snapshotParsed, {
        status: snapshotParsed.status === "live" ? "partial" : snapshotParsed.status,
        error: priorError || null,
        detail: snapshotParsed.detail + " · Using the last server-collected snapshot because the direct one-minute request failed."
      });
      return;
    }

    const prior = networkState[key];
    networkState[key] = Object.assign({}, prior, {
      status: "unavailable",
      error: [snapshotError, directError].filter(Boolean).join(" · ") || "No verifiable public data was returned.",
      detail: "The " + name + " live endpoint could not be read in this session.",
      updatedAt: new Date().toISOString()
    });
  }

  function allInstancePlayers(key) {
    const provider = networkState[key] || {};
    return (provider.roomGroups || []).flatMap(room =>
      (room.players || []).map(player => Object.assign({
        roomId: room.id, roomType: room.type, region: room.region, roomHost: room.host
      }, player)));
  }

  function renderInstanceRoomsPage(key) {
    const provider = networkState[key];
    const rooms = provider.roomGroups || [];
    const rows = rooms.map(room => {
      const race = room.race || {};
      const roster = (room.players || []).map(player =>
        '<div class="network-player-line"><b>' + esc(player.name) + '</b><span>' +
        (player.friendCode ? esc(player.friendCode) + ' · ' : '') +
        'VS ' + fmt(player.versusElo) + ' / BT ' + fmt(player.battleElo) +
        ' · ' + fmt(player.consolePlayers) + 'P · LINK ' + esc(player.connectionMap || "—") +
        (player.connectionFailures ? ' · ' + fmt(player.connectionFailures) + ' failed links' : '') +
        (player.suspended ? ' · SUSPENDED' : '') + '</span></div>'
      ).join("");
      return '<tr><td class="mono"><b>' + esc(room.id) + '</b><div class="subnote">' + fmt(room.playerSlots) + ' PLAYER SLOTS</div></td>' +
        '<td>' + esc(room.type) + '<div class="subnote">' + (room.joinable ? "JOINABLE" : "NOT JOINABLE") + (room.suspended ? " · SUSPENDED" : "") + '</div></td>' +
        '<td>' + esc(room.region || "—") + '</td><td>' + esc(room.created ? localTime(room.created) : "—") +
        '<div class="subnote">HOST ' + esc(room.host || "—") + '</div></td><td>' +
        (race.num == null ? "—" : "Race " + fmt(race.num)) +
        (race.course == null ? "" : ' · ' + esc(courseDisplayName(race.trackName || race.courseName, race.course))) +
        (race.cc == null ? "" : ' · ' + fmt(race.cc) + " CC") + '</td>' +
        '<td><div class="network-room-players">' + (roster || '<span class="subnote">No player details</span>') + '</div></td></tr>';
    }).join("");
    const roomSummary = provider.roomBreakdown || {};
    return '<div class="network-section-grid">' +
      networkStat("PLAYERS ONLINE", provider.onlinePlayers) +
      networkStat("ACTIVE PLAYER SLOTS", provider.activePlayers) +
      networkStat("ONLINE CONSOLES", provider.onlineSessions) +
      networkStat("ACTIVE GROUPS", provider.rooms) +
      networkStat("PUBLIC GROUPS", roomSummary.public) +
      networkStat("PRIVATE GROUPS", roomSummary.private) +
      networkStat("GROUPS WITH RACE DATA", roomSummary.withRace) +
      '</div>' + networkPanel(provider.name + " active rooms", "Public room/player records from the server's live group feed",
        '<div class="table-wrap"><table class="data-table"><thead><tr><th>ROOM</th><th>TYPE</th><th>MATCH TYPE</th><th>CREATED / HOST</th><th>ACTIVE RACE</th><th>LIVE PLAYER ROSTER · VS / BT ELO</th></tr></thead><tbody>' +
        (rows || '<tr><td colspan="6">No active Mario Kart Wii room groups are currently returned.</td></tr>') +
        '</tbody></table></div>' +
        (provider.error ? '<p class="network-error" style="margin-top:12px">' + esc(provider.error) + '</p>' : ''));
  }

  function renderInstancePlayersPage(key) {
    const provider = networkState[key];
    const players = allInstancePlayers(key);
    const rows = players.map(player =>
      '<tr><td><b>' + esc(player.name) + '</b></td><td class="mono">' + esc(player.pid || "—") +
      '</td><td class="mono">' + esc(player.friendCode || "—") + '</td><td>' + fmt(player.versusElo) +
      '</td><td>' + fmt(player.battleElo) + '</td><td>' + fmt(player.consolePlayers) +
      '</td><td>' + (player.suspended ? "Suspended" : "Normal") + '</td><td class="mono">' +
      esc(player.roomId || "—") + '<div class="subnote">' + esc(player.region || "—") + '</div></td><td>' +
      esc(player.connectionMap || "—") + '</td><td>' + fmt(player.connectionFailures) + '</td></tr>'
    ).join("");
    const summary = provider.playerBreakdown || {};
    return '<div class="network-section-grid">' +
      networkStat("VISIBLE CONSOLES", provider.onlineSessions) +
      networkStat("PLAYER SLOTS", provider.onlinePlayers) +
      networkStat("ACTIVE SLOTS", provider.activePlayers) +
      networkStat("ROOM ROSTERS", players.length) +
      networkStat("FRIEND CODES", summary.withFriendCode) +
      networkStat("PLAYERS WITH VS ELO", summary.withVersusElo) +
      networkStat("PLAYERS WITH BATTLE ELO", summary.withBattleElo) +
      networkStat("CONNECTION FAILURES", summary.connectionFailures) +
      '</div>' + networkPanel(provider.name + " live player directory", "Current public MKWii player records from active rooms",
        '<div class="table-wrap"><table class="data-table"><thead><tr><th>PLAYER</th><th>PROFILE ID</th><th>FRIEND CODE</th><th>VS ELO</th><th>BATTLE ELO</th><th>LOCAL SLOTS</th><th>STATUS</th><th>ROOM / REGION</th><th>CONNECTION MAP</th><th>FAILURES</th></tr></thead><tbody>' +
        (rows || '<tr><td colspan="10">No player roster returned in the current group feed.</td></tr>') +
        '</tbody></table></div>' +
        (provider.error ? '<p class="network-error" style="margin-top:12px">' + esc(provider.error) + '</p>' : ''));
  }

  function renderInstanceRacesPage(key) {
    const provider = networkState[key];
    const races = (provider.roomGroups || []).filter(room => room.race && Number(room.race.num || 0) > 0);
    const rows = races.map(room => {
      const race = room.race || {};
      return '<tr><td class="mono">' + esc(room.id) + '</td><td>' + esc(room.type) +
        '</td><td>' + fmt(race.num) + '</td><td>' + esc(courseDisplayName(race.trackName || race.courseName, race.course)) +
        '</td><td>' + (race.cc == null ? "—" : fmt(race.cc) + " CC") +
        '</td><td>' + fmt(room.playerSlots) + '</td></tr>';
    }).join("");
    return '<div class="network-section-grid">' +
      networkStat("ACTIVE ROOMS", provider.rooms) +
      networkStat("ROOMS WITH RACE DATA", races.length) +
      networkStat("ONLINE PLAYER SLOTS", provider.onlinePlayers) +
      networkStat("ACTIVE PLAYER SLOTS", provider.activePlayers) +
      '</div>' + networkPanel(provider.name + " active race telemetry", "Current race numbers and course data from active groups",
        '<div class="table-wrap"><table class="data-table"><thead><tr><th>ROOM</th><th>TYPE</th><th>RACE #</th><th>COURSE</th><th>ENGINE CLASS</th><th>PLAYER SLOTS</th></tr></thead><tbody>' +
        (rows || '<tr><td colspan="6">No active room currently exposes race metadata. This is live room telemetry, not a historical race archive.</td></tr>') +
        '</tbody></table></div>');
  }

  function renderInstanceMetaPage(key) {
    const provider = networkState[key];
    const players = allInstancePlayers(key);
    const vs = players.filter(player => number(player.versusElo) !== null).slice().sort((a, b) => b.versusElo - a.versusElo).slice(0, 10);
    const battle = players.filter(player => number(player.battleElo) !== null).slice().sort((a, b) => b.battleElo - a.battleElo).slice(0, 10);
    const ranks = (items, field, label) => '<div class="rank-list">' + (items.length ? items.map((player, index) =>
      '<div class="rank-row"><span class="rank-number">' + String(index + 1).padStart(2, "0") +
      '</span><span class="rank-name">' + esc(player.name) + '<div class="subnote">' + esc(player.roomId || "—") +
      '</div></span><span class="rank-value">' + fmt(player[field]) + ' ' + label + '</span></div>').join("") :
      '<div class="empty-state">NO LIVE PLAYER RATING RECORDS</div>') + '</div>';
    const roomSummary = provider.roomBreakdown || {}, playerSummary = provider.playerBreakdown || {};
    return '<div class="network-section-grid">' +
      networkStat("ONLINE PLAYERS", provider.onlinePlayers) +
      networkStat("ACTIVE PLAYER SLOTS", provider.activePlayers) +
      networkStat("ONLINE CONSOLES", provider.onlineSessions) +
      networkStat("ACTIVE CONSOLES", provider.activeSessions) +
      networkStat("ACTIVE GROUPS", provider.rooms) +
      networkStat("PUBLIC GROUPS", roomSummary.public) +
      networkStat("PRIVATE GROUPS", roomSummary.private) +
      networkStat("JOINABLE GROUPS", roomSummary.joinable) +
      networkStat("SUSPENDED GROUPS", roomSummary.suspended) +
      networkStat("GROUPS WITH ACTIVE RACE", roomSummary.withRace) +
      networkStat("PLAYERS WITH FRIEND CODES", playerSummary.withFriendCode) +
      networkStat("PLAYERS WITH VS ELO", playerSummary.withVersusElo) +
      networkStat("PLAYERS WITH BATTLE ELO", playerSummary.withBattleElo) +
      networkStat("CONNECTION FAILURES", playerSummary.connectionFailures) +
      '</div><div class="lower-grid">' +
      '<section class="panel"><div class="panel-head"><div class="panel-title"><strong>Live VS ELO leaders</strong><small>Visible active players only</small></div></div><div class="panel-body">' + ranks(vs, "versusElo", "VS ELO") + '</div></section>' +
      '<section class="panel"><div class="panel-head"><div class="panel-title"><strong>Live Battle ELO leaders</strong><small>Visible active players only</small></div></div><div class="panel-body">' + ranks(battle, "battleElo", "BATTLE ELO") + '</div></section></div>' +
      networkPanel(provider.name + " data limits", "Public feed coverage",
        '<p class="network-section-note">The public API exposes current counters, room rosters, player profile IDs, friend codes, VS / Battle ELO, local-player counts, connection diagnostics and active race metadata. These are live snapshots, not a persistent historical race-results database or permanent player archive.</p>' +
        '<p class="network-section-note">Collector snapshot: ' + esc(localTime(provider.updatedAt)) + '.</p>' +
        (provider.error ? '<p class="network-error">' + esc(provider.error) + '</p>' : ''));
  }

  function renderAltWfcPage(section) {
    const provider = networkState.altwfc;
    const rows = (provider.gameRows || []).map(row =>
      '<tr><td class="mono">' + esc(row.gameId) + '</td><td>' + fmt(row.players) + '</td></tr>'
    ).join("");
    const summary = '<div class="network-section-grid">' +
      networkStat("MKWII PLAYERS ONLINE", provider.onlinePlayers) +
      networkStat("ROOM / GROUP COUNT", null) +
      networkStat("PUBLIC PLAYER RECORDS", null) +
      networkStat("HISTORICAL RACE DATA", null) +
      '</div>';
    if (section === "meta") {
      return summary + networkPanel("AltWFC / WFZwei per-game population",
        "The public port-9001 page reports Game ID and # Players only. This table includes only Mario Kart Wii identifiers.",
        '<div class="table-wrap"><table class="data-table"><thead><tr><th>MKWII GAME ID</th><th>PLAYERS ONLINE</th></tr></thead><tbody>' +
        (rows || '<tr><td colspan="2">' + (provider.onlinePlayers === null ? 'No verified Mario Kart Wii game count is available in the current snapshot.' : 'No Mario Kart Wii game-ID rows are currently listed; the valid live table reports zero MKWii sessions.') + '</td></tr>') +
        '</tbody></table></div>' +
        '<p class="network-section-note">Snapshot checked ' + esc(localTime(provider.updatedAt)) + '. Known Wii disc IDs: RMCE01, RMCJ01, RMCK01 and RMCP01. The source page does not expose rooms or individual players.</p>' +
        (provider.error ? '<p class="network-error">' + esc(provider.error) + '</p>' : ''));
    }
    const messages = {
      rooms: ["No public room roster", "WFZwei exposes a per-game player-count table only. It does not publish room IDs, room types, hosts, course information or lobby rosters through this stats page."],
      players: ["No public player directory", "The WFZwei stats page reports player totals by game ID; it does not expose individual player names, profile IDs or friend codes."],
      races: ["No public race telemetry", "No current room race numbers, courses, finishing orders or historical race archive are exposed by the WFZwei stats page."]
    };
    const message = messages[section] || ["No public time-trial feed", "No Mario Kart Wii ghost or time-trial leaderboard endpoint has been verified for AltWFC/WFZwei."];
    return summary + networkUnavailable(message[0], message[1], provider.error);
  }

  function renderWfcInstanceSection(section, key) {
    if (section === "rooms") return renderInstanceRoomsPage(key);
    if (section === "players") return renderInstancePlayersPage(key);
    if (section === "races") return renderInstanceRacesPage(key);
    if (section === "meta") return renderInstanceMetaPage(key);
    return networkUnavailable(networkState[key].name + " time trials",
      "No public time-trial or ghost leaderboard endpoint has been verified for this network. Active race metadata is available under Races.");
  }

    function retroSnapshot() {
    const s = appState();
    const status = s.roomStatus || {};
    const stats = s.roomStats || {};
    const rooms = Array.isArray(s.rooms) ? s.rooms : Array.isArray(status.rooms) ? status.rooms : [];
    const fromRoomList = rooms.reduce((sum, room) => {
      const p = room && room.players;
      return sum + (Array.isArray(p) ? p.length : p && typeof p === "object" ? Object.keys(p).length : 0);
    }, 0);
    const hasSnapshot = !!s.roomStatus || !!s.roomStats;
    const players = number(status.totalPlayers) !== null ? Number(status.totalPlayers)
      : number(stats.totalPlayers) !== null ? Number(stats.totalPlayers)
      : hasSnapshot ? fromRoomList : null;
    const roomCount = number(stats.totalRooms) !== null ? Number(stats.totalRooms)
      : number(status.totalRooms) !== null ? Number(status.totalRooms)
      : hasSnapshot ? rooms.length : null;
    return {
      name: "Retro WFC",
      onlinePlayers: players,
      rooms: roomCount,
      peakToday: number(stats.peakPlayersToday),
      peakAllTime: number(stats.peakPlayersAllTime),
      status: players === null ? "waiting" : "live",
      detail: "Current Mario Kart Wii room snapshot from Retro WFC; historical peak is tracked separately",
      updatedAt: stats.lastUpdated || status.timestamp || null,
      races: number(s.globalStats && s.globalStats.totalRacesTracked) !== null
        ? number(s.globalStats && s.globalStats.totalRacesTracked)
        : s.raceArchiveLoaded && number(s.raceTotal) !== null ? number(s.raceTotal) : null,
      raceCountLabel: number(s.globalStats && s.globalStats.totalRacesTracked) !== null
        ? "RECORDED RACES"
        : s.raceArchiveLoaded ? "RACES IN SELECTED RANGE" : "RECORDED RACES",
      trackedPlayers: number(s.globalStats && s.globalStats.uniquePlayersCount),
      url: "https://rwfc.net"
    };
  }

  function providers() {
    return [
      Object.assign(retroSnapshot(), { key: "retro" }),
      Object.assign({}, networkState.wiimmfi, { key: "wiimmfi", url: WIIMMFI_PAGE }),
      Object.assign({}, networkState.wiilink, { key: "wiilink", url: WIILINK_URL }),
      Object.assign({}, networkState.ikwfc, { key: "ikwfc", url: IKWFC_STATUS_URL }),
      Object.assign({}, networkState.ninjawfc, { key: "ninjawfc", url: "http://www.ninjawfc.com/stats.html" }),
      Object.assign({}, networkState.dawnofthed, { key: "dawnofthed", url: "https://dawnofthednetwork.wordpress.com/" }),
      Object.assign({}, networkState.newwfc, { key: "newwfc", url: "https://newwfc.xyz/mkw/" }),
      Object.assign({}, networkState.cosmoswfc, { key: "cosmoswfc", url: "https://cosmos-wfc.com/" }),
      Object.assign({}, networkState.altwfc, { key: "altwfc", url: "http://zwei.moe:9001/" })
    ];
  }

  function combined(field) {
    const values = providers()
      .filter(provider => (provider.status === "live" || provider.status === "partial") && number(provider[field]) !== null)
      .map(provider => number(provider[field]))
      .filter(value => value !== null);
    return values.length ? values.reduce((sum, value) => sum + value, 0) : null;
  }

  function statusLabel(provider) {
    if (provider.status === "live") return '<span class="network-status live"><i></i> LIVE DATA</span>';
    if (provider.status === "partial") return '<span class="network-status partial"><i></i> PARTIAL</span>';
    if (provider.status === "unavailable") return '<span class="network-status down"><i></i> UNAVAILABLE</span>';
    if (provider.status === "linked") return '<span class="network-status linked"><i></i> SOURCE LINK</span>';
    return '<span class="network-status pending"><i></i> WAITING</span>';
  }

  function capability(label, value, good) {
    return '<span class="network-capability ' + (good ? "good" : "limited") + '">' + esc(label) + ': ' + esc(value) + '</span>';
  }

  function providerCard(provider) {
    let features = "";
    let substats = "";
    if (provider.key === "retro") {
      features = capability("Live rooms", "yes", true) +
        capability("VR leaderboard", "yes", true) +
        capability("Race archive", "yes", true) +
        capability("Combo analytics", "yes", true);
      substats = '<div class="network-substats"><div><b>' + fmt(provider.races) + '</b><span>' + esc(provider.raceCountLabel || "RECORDED RACES") + '</span></div><div><b>' + fmt(provider.trackedPlayers) + '</b><span>TRACKED PLAYERS</span></div><div><b>' + fmt(provider.peakAllTime) + '</b><span>ALL-TIME ROOM PEAK</span></div><div><b>' + fmt(provider.peakToday) + '</b><span>TODAY\'S ROOM PEAK</span></div></div>';
    } else if (provider.key === "wiimmfi") {
      const telemetry = provider.breakdown || {};
      features = capability("Live MKWii status", provider.onlinePlayers === null ? "not readable" : "yes", provider.onlinePlayers !== null) +
        capability("Race / battle state", provider.breakdown ? "yes" : "not in feed", !!provider.breakdown) +
        capability("Public / private rooms", provider.breakdown ? "yes" : "not in feed", !!provider.breakdown) +
        capability("Historical race archive", "not in public status feed", false);
      if (provider.breakdown) {
        substats = '<div class="network-substats"><div><b>' + fmt(telemetry.race) + '</b><span>RACING SLOTS</span></div><div><b>' + fmt(telemetry.battle) + '</b><span>IN BATTLES</span></div><div><b>' + fmt(telemetry.searching) + '</b><span>SEARCHING</span></div><div><b>' + fmt(telemetry.private) + '</b><span>PRIVATE-ROOM SLOTS</span></div></div>';
      }
    } else if (provider.key === "altwfc") {
      features = capability("Live MKWii population", provider.onlinePlayers === null ? "unavailable" : "yes", provider.onlinePlayers !== null) +
        capability("Per-game status table", "yes", true) +
        capability("Room / player roster", "not published", false) +
        capability("Historical race archive", "not published", false);
      substats = '<div class="network-substats"><div><b>' + fmt(provider.totalGameRows) + '</b><span>GAME ROWS IN SOURCE</span></div><div><b>—</b><span>ROOMS NOT EXPOSED</span></div></div>';
    } else if (provider.key === "ikwfc") {
      features = capability("Official status portal", "linked", true) +
        capability("Structured player / room feed", "not verified", false) +
        capability("Historical race archive", "not verified", false);
    } else {
      const hasRoomData = Array.isArray(provider.roomGroups) && provider.roomGroups.length > 0;
      const hasPlayerData = !!(provider.playerBreakdown && provider.playerBreakdown.rosterEntries);
      features = capability("Live rooms / players", hasRoomData ? "yes" : provider.onlinePlayers === null ? "unavailable" : "yes", hasRoomData || provider.onlinePlayers !== null) +
        capability("Friend codes", provider.playerBreakdown && provider.playerBreakdown.withFriendCode ? "yes" : "not in current rosters", !!(provider.playerBreakdown && provider.playerBreakdown.withFriendCode)) +
        capability("VS / Battle ELO", provider.playerBreakdown && provider.playerBreakdown.withVersusElo ? "yes" : "not in current rosters", !!(provider.playerBreakdown && (provider.playerBreakdown.withVersusElo || provider.playerBreakdown.withBattleElo))) +
        capability("Active race metadata", provider.roomBreakdown && provider.roomBreakdown.withRace ? "yes" : "none currently", !!(provider.roomBreakdown && provider.roomBreakdown.withRace));
      substats = '<div class="network-substats"><div><b>' + fmt(provider.activePlayers) + '</b><span>ACTIVE PLAYER SLOTS</span></div><div><b>' + fmt(provider.onlineSessions) + '</b><span>ONLINE CONSOLES</span></div></div>';
    }
    return '<article class="network-card">' +
      '<div class="network-card-head"><div><div class="network-name">' + esc(provider.name) + '</div><div class="network-source">' + esc(provider.key === "retro" ? "RETRO REWIND / RETRO WFC" : provider.key === "wiimmfi" ? "WIIMMFI PROJECT" : provider.key === "wiilink" ? "WIILINK TEAM" : provider.key === "ikwfc" ? "INSANE KART WFC" : provider.key === "ninjawfc" ? "NINJAWFC" : provider.key === "dawnofthed" ? "DAWNOFTHED WFC" : provider.key === "newwfc" ? "NEWWFC" : provider.key === "cosmoswfc" ? "COSMOS WFC" : "ALTWFC / WFZWEI") + '</div></div>' + statusLabel(provider) + '</div>' +
      '<div class="network-numbers"><div><span>MKWII PLAYERS ONLINE</span><b>' + fmt(provider.onlinePlayers) + '</b></div><div><span>ACTIVE ROOMS</span><b>' + fmt(provider.rooms) + '</b></div></div>' +
      substats +
      '<p class="network-detail">' + esc(provider.detail || "") + '</p>' +
      (provider.error ? '<p class="network-detail network-error">FEED DIAGNOSTIC · ' + esc(provider.error) + '</p>' : '') +
      '<p class="network-checked">LAST SOURCE UPDATE · ' + esc(localTime(provider.updatedAt)) + '</p>' +
      '<div class="network-capabilities">' + features + '</div>' +
      '<a class="network-external" href="' + esc(provider.url) + '" target="_blank" rel="noopener noreferrer">OPEN OFFICIAL SOURCE ↗</a>' +
      '</article>';
  }

  function renderNetworkActivity() {
    const wiimmfi = networkState.wiimmfi;
    const wiilink = networkState.wiilink;
    const wiimmfiRegions = visibleRecords(wiimmfi.regions, 30).map(region =>
      '<tr><td class="mono">' + esc(region.id) + '</td><td class="mono lime">' + fmt(region.players) + '</td></tr>'
    ).join("");
    const wiimmfiRooms = visibleRecords(wiimmfi.roomGroups, 60).map(room => {
      const count = number(room.playerCount) !== null ? room.playerCount
        : Array.isArray(room.roster) ? room.roster.length
        : number(room.players);
      return '<tr><td class="mono">' + esc(room.id || "—") + '</td><td class="mono">' + esc(room.region || "—") + '</td><td>' +
        esc(room.privateRoom == null ? "—" : room.privateRoom ? "Private" : "Public") + '</td><td>' +
        esc(room.onlineScope || room.mode || "—") + '</td><td>' + fmt(count) + '</td></tr>';
    }).join("");
    const wiimmfiPlayers = visibleRecords(wiimmfi.players, 100).map(player =>
      '<tr><td><b>' + esc(player.name) + '</b></td><td>' + esc(player.mode) + '</td><td>' +
      esc(player.role || "—") + '</td><td class="mono">' + esc(player.room || "—") + '</td><td class="mono">' +
      esc(player.region || "—") + '</td><td>' + esc(player.privateRoom ? "Private" : "Public") + ' · ' +
      esc(player.onlineScope || "—") + '</td></tr>'
    ).join("");
    const wiimmfiTelemetry = wiimmfi.breakdown
      ? '<div class="network-substats">' +
        '<div><b>' + fmt(wiimmfi.breakdown.active) + '</b><span>ACTIVE SLOTS</span></div>' +
        '<div><b>' + fmt(wiimmfi.breakdown.worldwide) + '</b><span>WORLDWIDE</span></div>' +
        '<div><b>' + fmt(wiimmfi.breakdown.continental) + '</b><span>CONTINENTAL</span></div>' +
        '<div><b>' + fmt(wiimmfi.breakdown.hosts) + '</b><span>HOST SLOTS</span></div>' +
        '</div>' : '';
    const wiimmfiSection = (wiimmfi.regions || []).length || (wiimmfi.roomGroups || []).length || (wiimmfi.players || []).length
      ? '<section><div class="panel-title"><strong>Wiimmfi</strong><small>Live status, room classification and player states</small></div>' +
        wiimmfiTelemetry +
        '<div class="table-wrap"><table class="data-table"><thead><tr><th>REGION</th><th>PLAYER SLOTS</th></tr></thead><tbody>' +
        (wiimmfiRegions || '<tr><td colspan="2">Regional breakdown not exposed</td></tr>') +
        '</tbody></table></div>' +
        '<div class="table-wrap"><table class="data-table"><thead><tr><th>ROOM</th><th>REGION</th><th>ACCESS</th><th>SCOPE / MODE</th><th>PLAYERS</th></tr></thead><tbody>' +
        (wiimmfiRooms || '<tr><td colspan="5">No room rows in the readable feed</td></tr>') +
        '</tbody></table></div>' +
        '<div class="table-wrap"><table class="data-table"><thead><tr><th>PLAYER</th><th>STATE</th><th>ROLE</th><th>ROOM</th><th>REGION</th><th>ROOM TYPE / SCOPE</th></tr></thead><tbody>' +
        (wiimmfiPlayers || '<tr><td colspan="6">Player-level status text feed unavailable; counts may still come from the room JSON feed</td></tr>') +
        '</tbody></table></div></section>'
      : '<section><div class="panel-title"><strong>Wiimmfi</strong><small>Live activity detail</small></div><div class="empty-state">Room and player details unavailable from the current Wiimmfi feeds.</div></section>';

    const wiilinkRooms = visibleRecords(wiilink.roomGroups, 60).map(room => {
      const race = room.race || {};
      const course = race.course == null ? "—" : courseDisplayName(race.trackName || race.courseName, race.course);
      const players = room.players.map(player =>
        '<div class="network-player-line"><b>' + esc(player.name) + '</b><span>' +
        (player.friendCode ? esc(player.friendCode) + " · " : "") +
        'VS ' + fmt(player.versusElo) + ' / BT ' + fmt(player.battleElo) +
        (player.consolePlayers > 1 ? " · " + player.consolePlayers + "P" : "") +
        (player.connectionMap ? " · LINK " + player.connectionMap : "") +
        (player.connectionFailures ? " · " + player.connectionFailures + " failed links" : "") +
        (player.miis && player.miis.length && player.miis[0].name ? " · Mii " + esc(player.miis[0].name) : "") +
        '</span></div>'
      ).join("");
      return '<tr><td class="mono">' + esc(room.id) + '</td><td>' + esc(room.type) +
        (room.suspended ? ' · SUSPENDED' : '') + '</td><td>' + esc(room.region || "—") +
        '</td><td>' + esc(room.created ? localTime(room.created) : "—") + (room.host ? " · HOST " + esc(room.host) : "") +
        '</td><td>' + esc(course) + (race.num == null ? "" : " · Race " + esc(race.num)) +
        (race.cc == null ? "" : " · " + esc(race.cc) + " CC") + '</td><td>' +
        fmt(room.playerSlots) + '<div class="network-room-players">' + players + '</div></td></tr>';
    }).join("");

    const wiilinkSection = wiilink.status === "live" || wiilink.status === "partial"
      ? '<section><div class="panel-title"><strong>WiiLink WFC</strong><small>Live rooms, player ELO and connection telemetry</small></div>' +
        '<div class="table-wrap"><table class="data-table"><thead><tr><th>ROOM</th><th>TYPE</th><th>REGION</th><th>CREATED / HOST</th><th>RACE / COURSE</th><th>PLAYERS · VS / BATTLE ELO</th></tr></thead><tbody>' +
        (wiilinkRooms || '<tr><td colspan="6">No active room records</td></tr>') +
        '</tbody></table></div></section>'
      : '<section><div class="panel-title"><strong>WiiLink WFC</strong><small>Live activity detail</small></div><div class="empty-state">WiiLink live room details are currently unavailable. ' + esc(wiilink.error || "") + '</div></section>';

    const instanceSections = ["ikwfc", "ninjawfc", "dawnofthed", "newwfc", "cosmoswfc"].map(key => {
      const provider = networkState[key];
      const rows = (provider.roomGroups || []).map(room => {
        const race = room.race || {};
        const roster = (room.players || []).map(player => '<div class="network-player-line"><b>' + esc(player.name) + '</b><span>' +
          (player.friendCode ? esc(player.friendCode) + " · " : "") + "VS " + fmt(player.versusElo) + " / BT " + fmt(player.battleElo) + '</span></div>').join("");
        return '<tr><td class="mono">' + esc(room.id) + '</td><td>' + esc(room.type) + '</td><td>' + esc(room.region || "—") +
          '</td><td>' + esc(room.created ? localTime(room.created) : "—") + '</td><td>' +
          (race.num == null ? "—" : fmt(race.num)) + (race.course == null ? "" : " · " + esc(courseDisplayName(race.trackName || race.courseName, race.course))) +
          '</td><td>' + fmt(room.playerSlots) + '<div class="network-room-players">' + roster + '</div></td></tr>';
      }).join("");
      return '<section><div class="panel-title"><strong>' + esc(provider.name) + '</strong><small>Public rooms, live player roster and VS / Battle ELO</small></div>' +
        '<div class="table-wrap"><table class="data-table"><thead><tr><th>ROOM</th><th>TYPE</th><th>REGION</th><th>CREATED</th><th>ACTIVE RACE</th><th>PLAYER ROSTER</th></tr></thead><tbody>' +
        (rows || '<tr><td colspan="6">' + esc(provider.key === "ikwfc" && provider.status === "linked" ? "The official status portal is linked; no structured room roster feed has been verified." : provider.status === "unavailable" ? provider.error || "Live source unavailable." : "No active rooms currently returned.") + '</td></tr>') +
        '</tbody></table></div></section>';
    }).join("");
    return '<div class="network-live-grid">' + wiimmfiSection + wiilinkSection + instanceSections + '</div>';
  }

  const networkSectionTitles = {
    rooms: ["ROOM SCANNER", "Browse active rooms and their current player rosters."],
    players: ["PLAYER DIRECTORY", "Inspect currently visible players and network-specific ratings."],
    races: ["RACE ACTIVITY", "Live race state and race-history coverage for this network."],
    meta: ["NETWORK META", "Live population, activity and network-specific performance metrics."],
    "time-trials": ["TIME TRIALS", "Time-trial and ghost-record coverage for this network."]
  };
  let activeSectionPage = null;

  function networkPageShell(section, network, body) {
    const names = { retro: "RETRO WFC", wiimmfi: "WIIMMFI", wiilink: "WIILINK WFC", ikwfc: "IKWFC", ninjawfc: "NINJAWFC", dawnofthed: "DAWNOFTHED WFC", newwfc: "NEWWFC", cosmoswfc: "COSMOS WFC" };
    const heading = networkSectionTitles[section] || ["NETWORK DATA", "Live network telemetry."];
    return '<div class="network-section-heading"><div><div class="network-eyebrow">' +
      esc(names[network] || network.toUpperCase()) + ' // ' + esc(heading[0]) +
      '</div><p class="network-detail">' + esc(heading[1]) +
      '</p></div><span class="network-section-tag">' + esc(names[network] || network.toUpperCase()) + '</span></div>' + body;
  }

  function networkStat(label, value) {
    return '<div class="network-section-stat"><b>' + fmt(value) + '</b><span>' + esc(label) + '</span></div>';
  }

  function networkPanel(title, subtitle, body) {
    return '<section class="panel network-notes"><div class="panel-head"><div class="panel-title"><strong>' +
      esc(title) + '</strong><small>' + esc(subtitle) +
      '</small></div></div><div class="panel-body">' + body + '</div></section>';
  }

  function networkUnavailable(title, message, diagnostic) {
    return networkPanel(title, "SOURCE COVERAGE", '<div class="network-unsupported"><strong>' + esc(title) +
      '</strong><p>' + esc(message) + '</p>' +
      (diagnostic ? '<p class="network-error" style="margin-top:10px">' + esc(diagnostic) + '</p>' : '') +
      '</div>');
  }

  function wiimmfiRoomCount(room) {
    if (number(room.playerCount) !== null) return Number(room.playerCount);
    if (Array.isArray(room.roster)) return room.roster.length;
    return number(room.players) === null ? 0 : Number(room.players);
  }

  function renderWiimmfiRoomsPage() {
    const w = networkState.wiimmfi;
    const rooms = Array.isArray(w.roomGroups) ? w.roomGroups : [];
    const b = w.breakdown || {};
    const cards = rooms.map((room, index) => {
      const count = room.playerCount == null ? room.players : room.playerCount;
      const facts = [
        ["PLAYER SLOTS", count == null ? "—" : fmt(count)],
        ["REGION CODE", room.region || null],
        ["ACCESS", room.privateRoom == null ? null : room.privateRoom ? "Private" : "Public"],
        ["MATCH TYPE", room.mode || null],
        ["SCOPE", room.onlineScope || null],
        ["TRACK / COURSE", room.track || null],
        ["RACE #", room.raceNumber == null ? null : room.raceNumber],
        ["CREATED", room.created == null ? null : room.created],
        ["HOST", room.host || null]
      ].filter(([, value]) => value !== null && value !== undefined && value !== "");
      const factsHtml = facts.length
        ? '<div class="wiimmfi-room-facts">' + facts.map(([label, value]) => '<div><span>' + esc(label) + '</span><b>' + esc(value) + '</b></div>').join("") + '</div>'
        : '<p class="network-section-note">No descriptive fields were included for this room in the current response.</p>';
      const roster = Array.isArray(room.roster) ? room.roster : [];
      const rosterHtml = roster.length ? '<div class="wiimmfi-room-roster"><strong>ROSTER</strong>' +
        roster.map(player => '<span>' + esc(player.name || player.nick || "Unknown player") + '</span>').join("") + '</div>' : "";
      const extra = Array.isArray(room.details) && room.details.length
        ? '<details class="wiimmfi-room-extra"><summary>Additional feed fields (' + room.details.length + ')</summary>' +
          room.details.map(item => '<div><span>' + esc(item.label) + '</span><b>' + esc(item.value) + '</b></div>').join("") + '</details>' : "";
      return '<article class="wiimmfi-room-card"><header><div><small>ROOM ' + (index + 1) + '</small><strong>' + esc(room.id || "ID unavailable") +
        '</strong></div><b>' + (count == null ? "—" : fmt(count) + " PLAYERS") + '</b></header>' + factsHtml + rosterHtml + extra + '</article>';
    }).join("");
    const hasDetails = rooms.some(room => (room.roster && room.roster.length) || (room.details && room.details.length) ||
      room.privateRoom != null || room.mode || room.onlineScope || room.track || room.created || room.raceNumber != null || room.host);
    const explanation = !hasDetails
      ? '<div class="network-important"><strong>Why you only see basic room information:</strong> the readable Wiimmfi JSON feed supplies room identifiers and a small amount of count/region metadata. It does not provide player names, room membership, track, host, room age or race history. Those fields are not being hidden by the dashboard; they are absent from this response.</div>'
      : '<div class="network-important"><strong>Room detail coverage:</strong> cards display the fields Wiimmfi returned. Missing fields are not available in this snapshot.</div>';
    const body = '<div class="network-section-grid">' +
      networkStat("ONLINE PLAYER SLOTS", w.onlinePlayers) +
      networkStat("ACTIVE ROOMS", w.rooms) +
      networkStat("RACING", b.race) +
      networkStat("BATTLE", b.battle) +
      '</div>' + explanation +
      networkPanel("Current Wiimmfi rooms", "Room-by-room information returned by the public feed",
        cards ? '<div class="wiimmfi-room-grid">' + cards + '</div>' :
          '<p class="network-section-note">The current snapshot returned no individual room records.</p>') +
      (w.players && w.players.length
        ? networkPanel("Player and room status", "Names, status, roles and room assignments", renderWiimmfiPlayerRows(w.players))
        : networkPanel("Player and room roster coverage", "Separate Wiimmfi online-status text feed",
          '<p class="network-section-note">The separate player-status feed is currently failing in this browser session. It is the source that can expose names, room assignments, public/private state, matchmaking scope and race/battle/search state. The JSON room-count feed does not contain that roster.</p>' +
          '<p style="margin-top:10px"><a class="network-external" href="' + esc(WIIMMFI_URL) + '" target="_blank" rel="noopener noreferrer">OPEN RAW PLAYER-STATUS FEED ↗</a></p>' +
          (w.error ? '<p class="network-error" style="margin-top:10px">' + esc(w.error) + '</p>' : ''))) +
      networkPanel("Official Wiimmfi room statistics", "Open the canonical room page",
        '<p class="network-section-note">Wiimmfi’s own room statistics page is the official place to inspect room links and available history. The dashboard will not invent room/player details missing from its machine-readable feed.</p>' +
        '<p><a class="network-external" href="' + esc(WIIMMFI_PAGE) + '" target="_blank" rel="noopener noreferrer">OPEN OFFICIAL WIIMMFI ROOM PAGE ↗</a></p>');
    return body;
  }

  function renderWiimmfiPlayerRows(players) {
    const rows = (players || []).map(player => {
      const fields = Object.entries(player.feedFields || {})
        .filter(([key]) => !["name1", "name2"].includes(key.toLowerCase()));
      const raw = fields.length
        ? '<details class="network-raw-fields"><summary>ALL STATUS FIELDS · ' + fields.length + '</summary><div>' +
          fields.map(([key, value]) => '<span><b>' + esc(key) + '</b><i>' + esc(value) + '</i></span>').join("") +
          '</div></details>' : "";
      return '<tr><td><b>' + esc(player.name) + '</b><div class="subnote mono">PID ' + esc(player.pid || "—") + ' · SLOT ' + fmt(player.slot) + '/' + fmt(player.consolePlayerCount) + '</div>' +
        raw + '</td><td>' + esc(player.mode || "—") + '</td><td>' + esc(player.role || "—") +
        '</td><td class="mono">' + esc(player.room || "—") + '</td><td class="mono">' + esc(player.region || "—") +
        '</td><td>' + esc(player.privateRoom ? "Private" : "Public") + ' · ' + esc(player.onlineScope || "—") +
        '</td><td>' + (player.statusAt ? esc(localTime(player.statusAt)) : "—") +
        '</td><td class="mono">' + fmt(player.statusBits) + '</td></tr>';
    }).join("");
    return '<div class="table-wrap"><table class="data-table"><thead><tr><th>PLAYER / RAW FEED</th><th>STATE</th><th>ROLE</th><th>ROOM</th><th>REGION</th><th>ACCESS / SCOPE</th><th>STATUS CHANGED</th><th>STATUS BITS</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="8">No player records are present in the current feed.</td></tr>') +
      '</tbody></table></div>';
  }

  function renderWiimmfiPlayersPage() {
    const w = networkState.wiimmfi;
    const b = w.breakdown || {};
    return '<div class="network-section-grid">' +
      networkStat("ONLINE SLOTS", w.onlinePlayers) +
      networkStat("RACING", b.race) +
      networkStat("BATTLE", b.battle) +
      networkStat("SEARCHING", b.searching) +
      '</div>' +
      networkPanel("Wiimmfi live player list", "Player identity and online state from public status records",
        w.players && w.players.length
          ? renderWiimmfiPlayerRows(w.players)
          : '<p class="network-section-note">The room-count feed can be read, but the separate Wiimmfi player-status text feed failed. Player names, roles and per-player room state will appear here when that feed is accessible.</p>' +
            '<p style="margin-top:10px"><a class="network-external" href="' + esc(WIIMMFI_URL) + '" target="_blank" rel="noopener noreferrer">OPEN RAW PLAYER-STATUS FEED ↗</a></p>' +
            (w.error ? '<p class="network-error" style="margin-top:10px">' + esc(w.error) + '</p>' : ''));
  }

  function renderWiimmfiRacesPage() {
    const w = networkState.wiimmfi;
    const b = w.breakdown || {};
    return '<div class="network-section-grid">' +
      networkStat("PLAYERS RACING", b.race) +
      networkStat("PLAYERS IN BATTLES", b.battle) +
      networkStat("ACTIVE MATCHES", b.active) +
      networkStat("SEARCHING", b.searching) +
      '</div>' +
      networkUnavailable("No public historical race archive",
        "Wiimmfi’s public HTTP status feed reports whether players are in a race or battle, but it does not publish a persistent finishing-order archive, track history or race-by-race results. The richer wiimmfi=race and wiimmfi=room protocol records are sent to game clients; they are not present in the public room-count JSON feed. This page therefore reports live race state only, without inventing race results.",
        w.error);
  }

  function renderWiimmfiMetaPage() {
    const w = networkState.wiimmfi;
    const b = w.breakdown || {};
    const metrics = [
      ["ONLINE SLOTS", w.onlinePlayers], ["ACTIVE", b.active], ["RACING", b.race],
      ["BATTLE", b.battle], ["SEARCHING", b.searching], ["CONNECTING", b.connecting],
      ["PRIVATE-ROOM SLOTS", b.private], ["PUBLIC-ROOM SLOTS", b.public],
      ["WORLDWIDE", b.worldwide], ["CONTINENTAL", b.continental],
      ["HOST SLOTS", b.hosts], ["GUEST SLOTS", b.guests], ["VIEWER SLOTS", b.viewers],
      ["CONSOLES", b.consoles]
    ];
    const regions = (w.regions || []).map(r => '<tr><td class="mono">' + esc(r.id) +
      '</td><td>' + fmt(r.players) + '</td></tr>').join("");
    const rooms = w.coverage || w.breakdown || {};
    const roomMetrics = [
      ["ROOM RECORDS", rooms.rooms == null ? w.rooms : rooms.rooms],
      ["REGION CODES", rooms.regions == null ? (w.regions || []).length : rooms.regions],
      ["ROOMS WITH KNOWN ACCESS", rooms.roomsWithKnownAccess],
      ["PUBLIC ROOMS", rooms.publicRooms], ["PRIVATE ROOMS", rooms.privateRooms],
      ["ROOMS WITH TRACK", rooms.roomsWithTrack], ["ROOMS WITH HOST", rooms.roomsWithHost],
      ["ROOMS WITH RACE NUMBER", rooms.roomsWithRaceNumber],
      ["ROOMS WITH ROSTER", rooms.roomsWithRoster],
      ["ROOMS WITH EXTRA FEED FIELDS", rooms.roomsWithExtraFields]
    ];
    return '<div class="network-section-grid">' + metrics.map(item => networkStat(item[0], item[1])).join("") +
      roomMetrics.map(item => networkStat(item[0], item[1])).join("") +
      '</div>' + networkPanel("Wiimmfi regional population", "Current Mario Kart Wii player slots by Wiimmfi region",
        '<div class="table-wrap"><table class="data-table"><thead><tr><th>REGION</th><th>PLAYER SLOTS</th></tr></thead><tbody>' +
        (regions || '<tr><td colspan="2">Regional detail is not available in the current readable feed.</td></tr>') +
        '</tbody></table></div>') +
      networkPanel("Wiimmfi official statistics", "Official regional and global statistics pages",
        '<p class="network-section-note">These official pages may expose additional regional or historical views that are not part of the machine-readable feeds currently integrated here.</p>' +
        '<p><a class="network-external" href="https://wiimmfi.de/stats/mkw" target="_blank" rel="noopener noreferrer">MARIO KART WII STATUS ↗</a> · ' +
        '<a class="network-external" href="https://wiimmfi.de/reg-stat" target="_blank" rel="noopener noreferrer">REGIONAL STATISTICS ↗</a> · ' +
        '<a class="network-external" href="https://wiimmfi.de/reg-list" target="_blank" rel="noopener noreferrer">REGIONAL LIST ↗</a></p>') +
      (w.error ? networkPanel("Feed availability", "Current source diagnostics", '<p class="network-error">' + esc(w.error) + '</p>') : '');
  }

  function allWiiLinkPlayers() {
    return (networkState.wiilink.roomGroups || []).flatMap(room =>
      (room.players || []).map(player => Object.assign({ roomId: room.id, roomType: room.type, region: room.region }, player)));
  }

  function renderWiiLinkRoomsPage() {
    const w = networkState.wiilink;
    const rooms = w.roomGroups || [];
    const rows = rooms.map(room => {
      const race = room.race || {};
      const roster = (room.players || []).map(player => {
        const miiNames = (player.miis || []).map(mii => mii.name).filter(Boolean).join(", ");
        return '<div class="network-player-line"><b>' + esc(player.name) + '</b><span>' +
          (player.friendCode ? esc(player.friendCode) + ' · ' : '') +
          'VS ' + fmt(player.versusElo) + ' / BT ' + fmt(player.battleElo) +
          ' · ' + fmt(player.consolePlayers) + 'P' +
          ' · LINK ' + esc(player.connectionMap || "—") +
          ' · ' + fmt(player.connectionFailures) + ' failed links' +
          (miiNames ? ' · Mii: ' + esc(miiNames) : '') +
          (player.suspended ? ' · SUSPENDED' : '') +
          '</span></div>';
      }).join("");
      const known = ["id", "game", "type", "created", "suspend", "host", "rk", "race", "players"];
      const extra = Object.entries(room.rawFields || {}).filter(([key]) => !known.includes(key));
      const raw = extra.length ? '<details class="network-raw-fields"><summary>ROOM SOURCE FIELDS · ' + extra.length + '</summary><div>' +
        extra.map(([key, value]) => '<span><b>' + esc(key) + '</b><i>' + esc(typeof value === "object" ? JSON.stringify(value) : value) + '</i></span>').join("") +
        '</div></details>' : "";
      return '<tr><td class="mono"><b>' + esc(room.id) + '</b><div class="subnote">' + fmt(room.playerSlots) + ' PLAYER SLOTS</div>' + raw + '</td>' +
        '<td>' + esc(room.type) + '<div class="subnote">' + (room.joinable ? "JOINABLE" : "NOT JOINABLE") + (room.suspended ? " · SUSPENDED" : "") + '</div></td>' +
        '<td>' + esc(room.region || "—") + '</td>' +
        '<td>' + esc(room.created ? localTime(room.created) : "—") + '<div class="subnote">HOST ' + esc(room.host || "—") + '</div></td>' +
        '<td>' + (race.num == null ? "—" : 'Race ' + fmt(race.num)) +
        (race.course == null ? "" : ' · ' + esc(courseDisplayName(race.trackName || race.courseName, race.course))) +
        (race.cc == null ? "" : ' · ' + fmt(race.cc) + ' CC') + '</td>' +
        '<td><div class="network-room-players">' + (roster || '<span class="subnote">No player details</span>') + '</div></td></tr>';
    }).join("");
    const summary = w.roomBreakdown || {};
    return '<div class="network-section-grid">' +
      networkStat("PLAYERS ONLINE", w.onlinePlayers) +
      networkStat("ACTIVE PLAYER SLOTS", w.activePlayers) +
      networkStat("ONLINE CONSOLES", w.onlineSessions) +
      networkStat("ACTIVE GROUPS", w.rooms) +
      networkStat("PUBLIC GROUPS", summary.public) +
      networkStat("PRIVATE GROUPS", summary.private) +
      networkStat("JOINABLE GROUPS", summary.joinable) +
      networkStat("GROUPS WITH RACE DATA", summary.withRace) +
      '</div>' + networkPanel("WiiLink active rooms", "All Mario Kart Wii groups with status, host, race information and full available player telemetry",
        '<div class="table-wrap"><table class="data-table"><thead><tr><th>ROOM / SOURCE</th><th>TYPE / JOINABILITY</th><th>MATCH TYPE</th><th>CREATED / HOST</th><th>RACE / COURSE / CC</th><th>PLAYER TELEMETRY</th></tr></thead><tbody>' +
        (rows || '<tr><td colspan="6">No active Mario Kart Wii room groups are currently returned.</td></tr>') +
        '</tbody></table></div>' +
        (w.error ? '<p class="network-error" style="margin-top:12px">ROOM DETAIL FEED · ' + esc(w.error) + '</p>' : ''));
  }

  function renderWiiLinkPlayersPage() {
    const w = networkState.wiilink;
    const players = allWiiLinkPlayers();
    const rows = players.map(player => {
      const miiNames = (player.miis || []).map(mii => mii.name || "Unnamed Mii").join(", ");
      return '<tr><td><b>' + esc(player.name) + '</b><div class="subnote">' + (miiNames ? 'Mii: ' + esc(miiNames) : "No Mii name supplied") + '</div></td>' +
        '<td class="mono">' + esc(player.pid || "—") + '</td><td class="mono">' + esc(player.friendCode || "—") +
        '</td><td>' + fmt(player.versusElo) + '</td><td>' + fmt(player.battleElo) +
        '</td><td>' + fmt(player.consolePlayers) + '</td><td>' +
        (player.suspended ? "Suspended" : "Normal") + '</td><td class="mono">' + esc(player.roomId) +
        '<div class="subnote">' + esc(player.roomType || "—") + ' · ' + esc(player.region || "—") + '</div></td>' +
        '<td class="mono">' + esc(player.connectionMap || "—") + '</td><td>' + fmt(player.connectionFailures) + '</td></tr>';
    }).join("");
    const summary = w.playerBreakdown || {};
    return '<div class="network-section-grid">' +
      networkStat("VISIBLE CONSOLES", w.onlineSessions) +
      networkStat("PLAYER SLOTS", w.onlinePlayers) +
      networkStat("ACTIVE SLOTS", w.activePlayers) +
      networkStat("ROOM ROSTERS", players.length) +
      networkStat("FRIEND CODES", summary.withFriendCode) +
      networkStat("PLAYERS WITH VS ELO", summary.withVersusElo) +
      networkStat("PLAYERS WITH BATTLE ELO", summary.withBattleElo) +
      networkStat("CONNECTION FAILURES", summary.connectionFailures) +
      '</div>' + networkPanel("WiiLink live player directory", "All returned MKWii online group members and their public profile / connection fields",
        '<div class="table-wrap"><table class="data-table"><thead><tr><th>PLAYER / MII</th><th>PROFILE ID</th><th>FRIEND CODE</th><th>VS ELO</th><th>BATTLE ELO</th><th>LOCAL SLOTS</th><th>STATUS</th><th>ROOM / MATCH</th><th>CONNECTION MAP</th><th>FAILURES</th></tr></thead><tbody>' +
        (rows || '<tr><td colspan="10">No player roster returned. If the group endpoint is unavailable, console/session totals remain separate and player-slot totals are withheld.</td></tr>') +
        '</tbody></table></div>' +
        (w.error ? '<p class="network-error" style="margin-top:12px">ROOM DETAIL FEED · ' + esc(w.error) + '</p>' : ''));
  }

  function renderWiiLinkRacesPage() {
    const w = networkState.wiilink;
    const races = (w.roomGroups || []).filter(room => room.race && Number(room.race.num || 0) > 0);
    const rows = races.map(room => {
      const race = room.race || {};
      return '<tr><td class="mono">' + esc(room.id) + '</td><td>' + esc(room.type) +
        '</td><td>' + fmt(race.num) + '</td><td>' + esc(courseDisplayName(race.trackName || race.courseName, race.course)) +
        '</td><td>' + (race.cc == null ? "—" : fmt(race.cc) + " CC") +
        '</td><td>' + fmt(room.playerSlots) + '</td></tr>';
    }).join("");
    return '<div class="network-section-grid">' +
      networkStat("ACTIVE ROOMS", w.rooms) +
      networkStat("ROOMS WITH RACE DATA", races.length) +
      networkStat("ONLINE PLAYER SLOTS", w.onlinePlayers) +
      networkStat("ACTIVE PLAYER SLOTS", w.activePlayers) +
      '</div>' + networkPanel("Current WiiLink race metadata", "Live race number, course and engine class from active MKWii groups",
        '<div class="table-wrap"><table class="data-table"><thead><tr><th>ROOM</th><th>TYPE</th><th>RACE #</th><th>COURSE</th><th>ENGINE CLASS</th><th>PLAYER SLOTS</th></tr></thead><tbody>' +
        (rows || '<tr><td colspan="6">No active room currently exposes race metadata. WiiLink does not provide a persistent race-results archive through these public endpoints.</td></tr>') +
        '</tbody></table></div>');
  }

  function renderWiiLinkMetaPage() {
    const w = networkState.wiilink;
    const players = allWiiLinkPlayers();
    const byVs = visibleRecords(players.filter(p => number(p.versusElo) !== null).slice().sort((a, b) => b.versusElo - a.versusElo), 8);
    const byBattle = visibleRecords(players.filter(p => number(p.battleElo) !== null).slice().sort((a, b) => b.battleElo - a.battleElo), 8);
    const games = w.gameBreakdown || [];
    const gameRows = games.map(item => '<tr><td><b>' + esc(item.game) + '</b></td><td>' + fmt(item.online) +
      '</td><td>' + fmt(item.active) + '</td><td>' + fmt(item.groups) +
      '</td><td>' + (Object.keys(item.extra || {}).length ? esc(JSON.stringify(item.extra)) : "—") + '</td></tr>').join("");
    const playerSummary = w.playerBreakdown || {};
    const roomSummary = w.roomBreakdown || {};
    const rankRows = (items, field, suffix) => '<div class="rank-list">' + (items.length ? items.map((p, i) =>
      '<div class="rank-row"><span class="rank-number">' + String(i + 1).padStart(2, "0") +
      '</span><span class="rank-name">' + esc(p.name) + '<div class="subnote">' + esc(p.roomId) +
      '</div></span><span class="rank-value">' + fmt(p[field]) + suffix + '</span></div>').join("")
      : '<div class="empty-state">NO LIVE ELO ROWS</div>') + '</div>';
    const allGameStats = networkPanel("WiiLink network-wide totals", "All-game counters from the official /stats feed; these are not Mario Kart Wii-only totals",
      '<div class="network-section-grid">' +
      networkStat("ALL-GAME ONLINE", w.globalOnline) +
      networkStat("ALL-GAME ACTIVE", w.globalActive) +
      networkStat("ALL-GAME GROUPS", w.globalGroups) +
      '</div><div class="network-raw-grid">' +
      Object.entries(w.globalPayload || {}).map(([key, value]) => '<div><span>' + esc(key) + '</span><b>' + esc(value) + '</b></div>').join("") +
      '</div>');
    return '<div class="network-section-grid">' +
      networkStat("MKWII PLAYERS ONLINE", w.onlinePlayers) +
      networkStat("ACTIVE PLAYER SLOTS", w.activePlayers) +
      networkStat("ONLINE CONSOLES", w.onlineSessions) +
      networkStat("ACTIVE CONSOLES", w.activeSessions) +
      networkStat("ACTIVE GROUPS", w.rooms) +
      networkStat("VISIBLE PLAYER RECORDS", playerSummary.rosterEntries) +
      networkStat("LOCAL PLAYER SLOTS", playerSummary.localSlots) +
      networkStat("CONNECTION FAILURES", playerSummary.connectionFailures) +
      networkStat("PUBLIC GROUPS", roomSummary.public) +
      networkStat("PRIVATE GROUPS", roomSummary.private) +
      networkStat("JOINABLE GROUPS", roomSummary.joinable) +
      networkStat("SUSPENDED GROUPS", roomSummary.suspended) +
      networkStat("GROUPS WITH RACE DATA", roomSummary.withRace) +
      networkStat("VERSUS GROUPS", roomSummary.versus) +
      networkStat("BATTLE GROUPS", roomSummary.battle) +
      networkStat("PLAYERS WITH FRIEND CODES", playerSummary.withFriendCode) +
      networkStat("PLAYERS WITH VS ELO", playerSummary.withVersusElo) +
      networkStat("PLAYERS WITH BATTLE ELO", playerSummary.withBattleElo) +
      networkStat("SUSPENDED PLAYERS", playerSummary.suspended) +
      networkStat("MII RECORDS", playerSummary.miiSlots) +
      '</div>' + allGameStats +
      networkPanel("WiiLink per-game online statistics", "Every game counter returned by the public /stats feed",
        '<div class="table-wrap"><table class="data-table"><thead><tr><th>GAME KEY</th><th>ONLINE</th><th>ACTIVE</th><th>GROUPS</th><th>OTHER FIELDS</th></tr></thead><tbody>' +
        (gameRows || '<tr><td colspan="5">No per-game counters were returned.</td></tr>') + '</tbody></table></div>') +
      '<div class="lower-grid">' +
      '<section class="panel"><div class="panel-head"><div class="panel-title"><strong>Live VS ELO leaders</strong><small>Only currently visible WiiLink players</small></div></div><div class="panel-body">' + rankRows(byVs, "versusElo", " ELO") + '</div></section>' +
      '<section class="panel"><div class="panel-head"><div class="panel-title"><strong>Live Battle ELO leaders</strong><small>Kept separate from VS ELO</small></div></div><div class="panel-body">' + rankRows(byBattle, "battleElo", " ELO") + '</div></section></div>' +
      networkPanel("WiiLink data coverage", "Fields made available by the live room and player endpoints",
        '<p class="network-section-note">Group metadata includes ID, game, match type, creation time, joinability, host, MKWii matchmaking type and active race number, course and engine class. Player metadata includes name, profile ID, friend code, VS / Battle ELO, local-player count, connection map, connection failures, suspension state and Mii names where present.</p>' +
        (w.error ? '<p class="network-error" style="margin-top:10px">' + esc(w.error) + '</p>' : ''));
  }

  function renderNetworkSection(section, network) {
    if (network === "retro") {
      if (section === "time-trials") return networkUnavailable("Retro WFC time trials loading", "The existing Retro WFC time-trial view is opened through its original loader.");
      const renderers = { rooms: "renderRooms", races: "renderRaces", players: "renderPlayers", meta: "renderMeta" };
      const fn = renderers[section] && window[renderers[section]];
      return typeof fn === "function" ? fn() : networkUnavailable("Retro WFC page unavailable", "The original Retro WFC renderer was not found.");
    }
    if (network === "wiimmfi") {
      if (section === "rooms") return renderWiimmfiRoomsPage();
      if (section === "players") return renderWiimmfiPlayersPage();
      if (section === "races") return renderWiimmfiRacesPage();
      if (section === "meta") return renderWiimmfiMetaPage();
    }
    if (network === "wiilink") {
      if (section === "rooms") return renderWiiLinkRoomsPage();
      if (section === "players") return renderWiiLinkPlayersPage();
      if (section === "races") return renderWiiLinkRacesPage();
      if (section === "meta") return renderWiiLinkMetaPage();
    }
    if (network === "altwfc") return renderAltWfcPage(section);
    if (network === "ikwfc" || network === "ninjawfc" || network === "dawnofthed" || network === "newwfc" || network === "cosmoswfc") {
      return renderWfcInstanceSection(section, network);
    }
    return networkUnavailable("No public " + (network === "wiimmfi" ? "Wiimmfi" : "WiiLink") + " time-trial feed",
      "This network does not publish a public MKWii ghost or time-trial leaderboard through the endpoints currently available to the dashboard. The submenu is retained for consistency, but no results are fabricated.");
  }

  function updateNetworkNavState() {
    document.querySelectorAll(".nav-menu").forEach(menu => {
      const section = menu.dataset.navSection;
      const selected = !!activeSectionPage && activeSectionPage.section === section;
      const summary = menu.querySelector("summary");
      if (summary) summary.classList.toggle("active", selected);
      menu.querySelectorAll(".nav-subtab").forEach(button => {
        button.classList.toggle("active", !!activeSectionPage &&
          button.dataset.page === activeSectionPage.section &&
          button.dataset.network === activeSectionPage.network);
      });
      if (!selected) menu.open = false;
    });
    document.querySelectorAll(".nav-tab[data-view]").forEach(button => {
      button.classList.toggle("active", !activeSectionPage && button.dataset.view === (appState().view === "networks" ? "networks" : "overview"));
    });
  }

  function setNetworkSectionPage(section, network) {
    activeSectionPage = { section, network };
    updateNetworkNavState();
    const s = appState();
    if (s && typeof s === "object") s.view = section;
    const titles = {
      rooms: ["MARIO KART WII // " + network.toUpperCase() + " ROOMS", "Find your <em>next room.</em>", "Current " + network.toUpperCase() + " room information and player rosters."],
      players: ["MARIO KART WII // " + network.toUpperCase() + " PLAYERS", "Who's on the <em>grid?</em>", "Live player records, ratings and connection information published by " + network.toUpperCase() + "."],
      races: ["MARIO KART WII // " + network.toUpperCase() + " RACES", "Race by <em>race.</em>", "Live race telemetry and historical result coverage for " + network.toUpperCase() + "."],
      meta: ["MARIO KART WII // " + network.toUpperCase() + " META", "Read the <em>meta.</em>", "Current activity and network-specific performance data for " + network.toUpperCase() + "."],
      "time-trials": ["MARIO KART WII // " + network.toUpperCase() + " TIME TRIALS", "Chase the <em>record.</em>", "Ghost and time-trial coverage published by " + network.toUpperCase() + "."]
    };
    const h = titles[section] || titles.rooms;
    const eyebrow = document.querySelector("#viewEyebrow");
    const title = document.querySelector("#viewTitle");
    const subtitle = document.querySelector("#viewSubtitle");
    if (eyebrow) eyebrow.textContent = h[0];
    if (title) title.innerHTML = h[1];
    if (subtitle) subtitle.textContent = h[2];

    if (section === "time-trials" && network === "retro") {
      if (typeof originalSetViewForNetwork === "function") originalSetViewForNetwork("time-trials");
      return;
    }
    const root = document.querySelector("#viewContent");
    if (root) {
      try { root.innerHTML = renderNetworkSection(section, network); }
      catch (error) {
        console.error("Network section render failed:", error);
        root.innerHTML = '<section class="panel"><div class="panel-body"><div class="empty-state">PAGE RENDER ERROR · ' + esc(error && error.message || error) + '</div></div></section>';
      }
    }
    if (network === "retro" && section === "players" && typeof window.loadLeaderboard === "function" && appState().leaderboard.length <= 10) window.loadLeaderboard(1);
    if (network === "retro" && section === "races" && typeof window.loadRaces === "function" && appState().races.length <= 12) window.loadRaces(1);
  }

  const originalRenderViewForNetwork = window.renderView;
  const originalSetViewForNetwork = window.setView;
  if (typeof originalRenderViewForNetwork === "function") {
    window.renderView = function renderNetworkSubpageRouter() {
      if (activeSectionPage && activeSectionPage.network !== "retro") {
        const root = document.querySelector("#viewContent");
        if (root) root.innerHTML = renderNetworkSection(activeSectionPage.section, activeSectionPage.network);
        return;
      }
      if (typeof originalRenderViewForNetwork === "function") originalRenderViewForNetwork();
    };
  }
  if (typeof originalSetViewForNetwork === "function") {
    window.setView = function setNetworkSubpageDefault(view) {
      if (["rooms", "races", "players", "meta"].includes(view)) {
        setNetworkSectionPage(view, "retro");
        return;
      }
      if (view === "time-trials") {
        setNetworkSectionPage("time-trials", "retro");
        return;
      }
      activeSectionPage = null;
      updateNetworkNavState();
      originalSetViewForNetwork(view);
    };
  }

  function navigateNetworkSubpage(section, network) {
    const menu = document.querySelector('.nav-menu[data-nav-section="' + section + '"]');
    if (menu) menu.open = false;
    setNetworkSectionPage(section, network);
  }

  function renderNetworks() {
    const list = providers();
    const countable = list.filter(provider => (provider.status === "live" || provider.status === "partial") && number(provider.onlinePlayers) !== null).length;
    const totalPlayers = combined("onlinePlayers");
    const totalRooms = combined("rooms");
    const retro = list[0];
    const lastUpdate = networkState.lastAttempt ? localTime(networkState.lastAttempt) : "—";
    const liveNote = countable
      ? countable + " of " + list.length + " networks currently return a readable Mario Kart Wii player count."
      : "No server has returned a verified count yet. Check the individual source cards for current feed availability.";
    return '<div class="network-summary">' +
      '<div class="network-summary-main"><div class="network-eyebrow">CROSS-SERVER POPULATION</div><div class="network-total">' + fmt(totalPlayers) + '</div><div class="network-summary-caption">REPORTED MARIO KART WII PLAYERS · ALL COUNTABLE NETWORKS</div><p>' + esc(liveNote) + '</p></div>' +
      '<div class="network-summary-side"><div><span>REPORTED ACTIVE ROOMS</span><b>' + fmt(totalRooms) + '</b></div><div><span>RWFC ALL-TIME ROOM PEAK</span><b>' + fmt(retro.peakAllTime) + '</b></div><div><span>COUNTABLE NETWORKS</span><b>' + countable + ' / ' + list.length + '</b></div><div><span>LAST CHECK</span><b>' + esc(lastUpdate) + '</b></div></div>' +
      '</div>' +
      '<div class="network-important"><strong>Counting rule:</strong> only verified, current Mario Kart Wii player counts are added. The result is a reported cross-server total, not a guaranteed unique-person count; the same person could appear on multiple networks. A dash means no verified count was available, not zero. Historical peaks are never added to live totals.</div>' +
      '<div class="network-card-grid">' + list.map(providerCard).join("") + '</div>' +
      '<section class="panel network-notes"><div class="panel-head"><div class="panel-title"><strong>Wiimmfi live activity</strong><small>Player names, status and room IDs where the public feed provides them</small></div><span class="panel-kicker">LIVE FEED</span></div><div class="panel-body">' + renderNetworkActivity() + '</div></section>' +
      '<section class="panel network-notes"><div class="panel-head"><div class="panel-title"><strong>Coverage and data boundaries</strong><small>Each online service publishes a different amount of public telemetry</small></div><span class="panel-kicker">DATA NOTES</span></div><div class="panel-body">' +
      '<div class="coverage-row"><b>Retro WFC / Retro Rewind</b><p>Full integration: active rooms and players, VR / BR, public VR leaderboard, player history, recorded races, finish positions, character and vehicle selections, combo analytics, and the server-reported all-time room-population peak.</p></div>' +
      '<div class="coverage-row"><b>Wiimmfi</b><p>Mario Kart Wii-specific machine-readable status feed. It reports online status, player names, room IDs, region and whether a player is in a race, battle, searching or connecting. Its public status feed does not supply a compatible historical race-result archive or the Retro WFC VR scale, so those stats are not invented or mixed.</p></div>' +
      '<div class="coverage-row"><b>WiiLink WFC</b><p>Full live MKWii integration through the public WFC API: game-specific online and active player counts, room counts, room IDs, public/private type, current course and engine class, player names, friend codes, versus ELO and battle ELO. Its public API does not provide a persistent historical race-result archive, so no historical race totals or finish records are fabricated.</p></div>' +
      '<div class="coverage-row"><b>IKWFC / Insane Kart WFC</b><p>The official community status portal is linked at <a href="' + esc(IKWFC_STATUS_URL) + '" target="_blank" rel="noopener noreferrer">thf-mods.com:91/status</a>. This is a status page, not a confirmed JSON room/stats API; RR Stats therefore does not display guessed player or room totals. No historical race archive has been verified.</p></div>' +
      '<div class="coverage-row"><b>NinjaWFC</b><p>Public room-list endpoint identified in the source repository, but its configured host currently presents an unrelated Netgear router TLS certificate. RR Stats will not bypass certificate verification or send requests to that router.</p></div>' +
      '<div class="coverage-row"><b>Dawnofthed WFC</b><p>Live public MKWii stats and groups are now collected from its status API at the operator-published server address. The feed provides current counts, active room IDs, room types, creation times, player names, friend codes, VS / Battle ELO and connection diagnostics. It does not provide a persistent historical race archive.</p></div>' +
      '<div class="coverage-row"><b>AltWFC / WFZwei</b><p>Integrated through its live per-game stats page on port 9001. Only known Mario Kart Wii game IDs are counted; the page exposes no room IDs, player names, ratings or historical race results.</p></div>' +
      '<div class="coverage-row"><b>NewWFC</b><p>Integrated from its working HTTPS public API at newwfc.xyz. The collector reads MKWii-specific stats and active groups, while the dashboard shows current rooms, visible player rosters and available VS / Battle ELO. Its public API has no verified historical race-result archive.</p></div>' +
      '<div class="coverage-row"><b>Cosmos WFC</b><p>Separate Cosmos instance confirmed by the Aurora source domain setting. Its public API is reachable at api.cosmos-wfc.com; when a Mario Kart Wii stats bucket is present, its counts and room/player records are shown. If only all-game totals are returned, RR Stats does not attribute nonzero activity to MKWii. With all-game totals and the MKWii group feed both at zero, the dashboard reports zero safely.</p></div>' +

      '<div class="coverage-row"><b>ForgeNet WFC</b><p>A public Mario Kart Wii statistics or room-feed endpoint has not yet been verified. It remains unintegrated rather than guessed from unrelated ForgeNet projects.</p></div>' +
      '<div class="coverage-row"><b>Other/private WFC services</b><p>Private servers and other revival projects can be added when they provide a verifiable Mario Kart Wii-specific status feed. Generic all-game counts and unverified mirrors are intentionally excluded.</p></div>' +
      '<p class="network-footnote">Browser-only deployment: upstream CORS and anti-bot rules may prevent the dashboard from reading a feed. The site reports unavailable data rather than substituting stale or fabricated values. Last network check: ' + esc(lastUpdate) + '.</p>' +
      '</div></section>';
  }

  function setNetworkView() {
    activeSectionPage = null;
    const s = appState();
    if (s && typeof s === "object") s.view = "networks";
    updateNetworkNavState();
    const eyebrow = document.querySelector("#viewEyebrow");
    const title = document.querySelector("#viewTitle");
    const subtitle = document.querySelector("#viewSubtitle");
    if (eyebrow) eyebrow.textContent = "MARIO KART WII // CROSS-SERVER TELEMETRY";
    if (title) title.innerHTML = "One grid, <em>every server.</em>";
    if (subtitle) subtitle.textContent = "Compare live populations across Retro WFC, Wiimmfi, WiiLink WFC, AltWFC / WFZwei and other supported networks.";
    const root = document.querySelector("#viewContent");
    if (!root) return;
    try {
      root.innerHTML = renderNetworks();
    } catch (error) {
      console.error("Networks dashboard render failed:", error);
      root.innerHTML = '<section class="panel"><div class="panel-head"><div class="panel-title"><strong>NETWORK DASHBOARD ERROR</strong><small>The Networks view failed while building its content</small></div></div><div class="panel-body"><div class="empty-state">' + esc(error && error.message ? error.message : error) + '</div></div></section>';
    }
  }

  const originalUpdateMetrics = window.updateMetrics;
  if (typeof originalUpdateMetrics === "function") {
    window.updateMetrics = function () {
      originalUpdateMetrics();
      const player = document.querySelector("#metricPlayers");
      const rooms = document.querySelector("#metricRooms");
      const playerFoot = document.querySelector("#metricPlayersFoot");
      const roomsFoot = document.querySelector("#metricRoomsFoot");
      const allTimePeak = retroSnapshot().peakAllTime;
      if (player) player.textContent = fmt(combined("onlinePlayers"));
      if (rooms) rooms.textContent = fmt(combined("rooms"));
      if (playerFoot) playerFoot.textContent = "Verified cross-server sum · RWFC all-time peak " + fmt(allTimePeak);
      if (roomsFoot) roomsFoot.textContent = "Countable Mario Kart Wii network room totals";
      const labels = document.querySelectorAll(".metric-label");
      if (labels[0]) labels[0].firstChild.textContent = "PLAYERS ONLINE · COMBINED ";
      if (labels[1]) labels[1].firstChild.textContent = "ACTIVE ROOMS · COMBINED ";
      if (labels[2]) labels[2].firstChild.textContent = "RWFC RACES TRACKED ";
      if (labels[3]) labels[3].firstChild.textContent = "RWFC PLAYERS TRACKED ";
    };
  }

  function refreshIkwfcStatusPortal() {
    networkState.ikwfc = Object.assign({}, networkState.ikwfc, {
      name: "IKWFC",
      status: "linked",
      onlinePlayers: null,
      activePlayers: null,
      onlineSessions: null,
      activeSessions: null,
      rooms: null,
      roomGroups: [],
      error: null,
      detail: "Official IKWFC status portal linked. Its HTML status page is not a verified JSON room/stats feed, so player and room totals are intentionally left blank.",
      updatedAt: new Date().toISOString(),
      url: IKWFC_STATUS_URL
    });
  }

  async function refreshNetworks() {
    if (networkState.busy) return;
    networkState.busy = true;
    networkState.lastAttempt = new Date();
    await Promise.allSettled([
      refreshWiimmfi(),
      refreshWiiLink(),
      refreshIkwfcStatusPortal(),
      refreshWfcInstance("ninjawfc", "NinjaWFC", NINJAWFC_API),
      refreshDawnofthed(),
      refreshWfcInstance("newwfc", "NewWFC", "https://newwfc.xyz/api"),
      refreshCosmosWfc(),
      refreshAltWfc()
    ]);
    networkState.busy = false;
    if (typeof window.updateMetrics === "function") window.updateMetrics();
    if (activeSectionPage && activeSectionPage.network !== "retro") window.renderView();
    else if (appState().view === "networks") setNetworkView();
  }

  window.rrNetworkStats = {
    refresh: refreshNetworks,
    render: renderNetworks,
    renderSection: renderNetworkSection,
    getSnapshot: () => ({
      combinedPlayers: combined("onlinePlayers"),
      combinedRooms: combined("rooms"),
      providers: providers()
    })
  };

  const refreshButton = document.querySelector("#refreshButton");
  if (refreshButton) refreshButton.addEventListener("click", refreshNetworks);
  // Handle Networks in the capture phase so legacy page handlers cannot leave
  // the previous view mounted or overwrite this route during the same click.
  document.addEventListener("click", event => {
    const target = event.target;
    if (!target || typeof target.closest !== "function") return;
    const subtab = target.closest(".nav-subtab[data-page][data-network]");
    if (subtab) {
      event.preventDefault();
      event.stopImmediatePropagation();
      navigateNetworkSubpage(subtab.dataset.page, subtab.dataset.network);
      return;
    }
    const tab = target.closest('.nav-tab[data-view="networks"]');
    if (tab) {
      event.preventDefault();
      event.stopImmediatePropagation();
      setNetworkView();
    }
  }, true);

  refreshNetworks();
  setInterval(refreshNetworks, REFRESH_MS);
  setInterval(() => {
    if (activeSectionPage && activeSectionPage.network !== "retro") window.renderView();
    else if (appState().view === "networks") setNetworkView();
    if (typeof window.updateMetrics === "function") window.updateMetrics();
  }, 5000);
})();