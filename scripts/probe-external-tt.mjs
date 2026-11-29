import fs from "node:fs";

const TIMEOUT_MS = 45000;
const BASE = "https://mkwleaderboards.com";
const TRACK_IDS = Array.from({ length: 32 }, (_, index) => index + 1);
const ORIGINAL_TRACK_NAMES = {
  1: "Luigi Circuit",
  2: "Moo Moo Meadows",
  3: "Mushroom Gorge",
  4: "Toad's Factory",
  5: "Mario Circuit",
  6: "Coconut Mall",
  7: "DK Summit",
  8: "Wario's Gold Mine",
  9: "Daisy Circuit",
  10: "Koopa Cape",
  11: "Maple Treeway",
  12: "Grumble Volcano",
  13: "Dry Dry Ruins",
  14: "Moonview Highway",
  15: "Bowser's Castle",
  16: "Rainbow Road",
  17: "GCN Peach Beach",
  18: "DS Yoshi Falls",
  19: "SNES Ghost Valley 2",
  20: "N64 Mario Raceway",
  21: "N64 Sherbet Land",
  22: "GBA Shy Guy Beach",
  23: "DS Delfino Square",
  24: "GCN Waluigi Stadium",
  25: "DS Desert Hills",
  26: "GBA Bowser Castle 3",
  27: "N64 DK's Jungle Parkway",
  28: "GCN Mario Circuit",
  29: "SNES Mario Circuit 3",
  30: "DS Peach Gardens",
  31: "GCN DK Mountain",
  32: "N64 Bowser's Castle"
};
const USER_AGENT = "rr-stats-external-tt-collector/1.0 (+https://github.com/nvd123-YT/rr-stats)";

async function fetchText(url, accept) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent": USER_AGENT,
        Accept: accept || "text/html,application/json,text/plain,*/*;q=0.8"
      }
    });
    const body = await response.text();
    return {
      ok: response.ok,
      status: response.status,
      finalUrl: response.url,
      contentType: response.headers.get("content-type") || "",
      body: response.ok ? body : "",
      error: response.ok ? null : "HTTP " + response.status + ": " + body.slice(0, 160)
    };
  } catch (error) {
    return {
      ok: false,
      status: null,
      finalUrl: url,
      contentType: "",
      body: "",
      error: String(error && error.message || error)
    };
  } finally {
    clearTimeout(timer);
  }
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (true) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await fn(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}

function decodeEntities(value) {
  return String(value || "")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, number) => String.fromCodePoint(Number(number)))
    .replace(/&#x([0-9a-f]+);/gi, (_, number) => String.fromCodePoint(parseInt(number, 16)));
}

function htmlText(value) {
  return decodeEntities(String(value || "")
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim());
}

function attr(html, name) {
  const match = String(html || "").match(new RegExp("\\b" + name + "\\s*=\\s*['\"]([^'\"]*)['\"]", "i"));
  return match ? decodeEntities(match[1]) : null;
}

function parseMkwTrack(html, trackId, result) {
  if (!result.ok) {
    return { id: trackId, name: "Track " + trackId, category: "No Shortcut", records: [], totalEntries: 0, error: result.error };
  }
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const heading = htmlText(h1Match ? h1Match[1] : titleMatch ? titleMatch[1] : "Track " + trackId)
    .replace(/\s+Leaderboard.*$/i, "")
    .trim();
  const tableRows = [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)];
  const records = [];
  for (const rowMatch of tableRows) {
    const rowHtml = rowMatch[1];
    const cells = [...rowHtml.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(match => match[1]);
    if (cells.length < 4) continue;
    const rankText = htmlText(cells[0]);
    const rank = Number(rankText);
    const playerLink = rowHtml.match(/<a\b[^>]*href=['"]([^'"]*\/players\/\d+[^'"]*)['"][^>]*>([\s\S]*?)<\/a>/i);
    const player = htmlText(playerLink ? playerLink[2] : cells[2] || "");
    const timeMatch = rowHtml.match(/\b\d{1,2}:\d{2}\.\d{3}\b/);
    if (!Number.isFinite(rank) || rank < 1 || !player || !timeMatch) continue;
    const flagMatch = rowHtml.match(/flagcdn\.com\/w\d+\/([a-z]{2})\.(?:webp|png)/i);
    const splitMatch = rowHtml.match(/\b\d{1,2}\.\d{3}\s*~\s*\d{1,2}\.\d{3}\s*~\s*\d{1,2}\.\d{3}\b/);
    const dateMatch = rowHtml.match(/\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+\d{4}\b/i);
    const playerIdMatch = playerLink && playerLink[1].match(/\/players\/(\d+)/);
    records.push({
      rank,
      player,
      playerId: playerIdMatch ? Number(playerIdMatch[1]) : null,
      country: flagMatch ? flagMatch[1].toUpperCase() : null,
      time: timeMatch[0],
      splits: splitMatch ? splitMatch[0].replace(/\s+/g, " ") : null,
      date: dateMatch ? dateMatch[0] : null
    });
  }
  const totalTextMatch = html.match(/(?:Showing|Displaying)\s+\d+\s*(?:-|to)\s*\d+\s+of\s+(\d[\d,]*)/i);
  return {
    id: trackId,
    name: ORIGINAL_TRACK_NAMES[trackId] || (heading && heading !== "MKWLeaderboards" ? heading : "Track " + trackId),
    category: "No Shortcut",
    url: BASE + "/tracks/" + trackId + "/nonsc",
    records,
    totalEntries: totalTextMatch ? Number(totalTextMatch[1].replace(/,/g, "")) : records.length,
    error: records.length ? null : "No ranked records could be parsed from the source page."
  };
}

function parseMkwrs(html, result) {
  if (!result.ok) return { status: "unavailable", error: result.error, records: [] };
  const tables = [...html.matchAll(/<table\\b[^>]*>([\\s\\S]*?)<\\/table>/gi)];
  const target = tables.find(candidate =>
    /3lap/i.test(candidate[1]) && /Flap/i.test(candidate[1]) && /Character/i.test(candidate[1])
  );
  if (!target) return { status: "unavailable", error: "Could not locate the current 3-lap / fastest-lap world-record table.", records: [] };
  const records = [];
  let currentTrack = "";
  for (const rowMatch of target[1].matchAll(/<tr\\b[^>]*>([\\s\\S]*?)<\\/tr>/gi)) {
    const cells = [...rowMatch[1].matchAll(/<t[dh]\\b[^>]*>([\\s\\S]*?)<\\/t[dh]>/gi)].map(match => match[1]);
    if (cells.length < 10) continue;
    const candidateTrack = htmlText(cells[0]);
    if (candidateTrack && !/^track$/i.test(candidateTrack) && !/^image:/i.test(candidateTrack)) currentTrack = candidateTrack;
    if (!currentTrack) continue;
    const threeLapTime = htmlText(cells[2]);
    const flapTime = htmlText(cells[3]);
    const player = htmlText(cells[4]);
    if (!player) continue;
    const nationCell = cells[5] || "";
    const nation = attr(nationCell, "alt") || attr(nationCell, "title") || htmlText(nationCell);
    const common = {
      track: currentTrack,
      player,
      country: nation,
      date: htmlText(cells[6]),
      character: htmlText(cells[7]),
      vehicle: htmlText(cells[8]),
      controller: htmlText(cells[9]),
      duration: htmlText(cells[10] || "")
    };
    if (threeLapTime) {
      const video = cells[2].match(/href=['"]([^'"]+)['"]/i);
      records.push(Object.assign({}, common, { recordType: "3-lap", time: threeLapTime, videoUrl: video ? video[1] : null }));
    }
    if (flapTime) {
      const video = cells[3].match(/href=['"]([^'"]+)['"]/i);
      records.push(Object.assign({}, common, { recordType: "Fastest lap", time: flapTime, videoUrl: video ? video[1] : null }));
    }
  }
  return { status: records.length ? "live" : "unavailable", records, error: records.length ? null : "No current WR rows were parsed." };
}

function parseCtgpSummary(html, result, label) {
  if (!result.ok) return { status: "unavailable", error: result.error, tracks: [] };
  const tracks = [];
  for (const rowMatch of html.matchAll(/<tr\b([^>]*)>([\s\S]*?)<\/tr>/gi)) {
    const rowHtml = rowMatch[2];
    const cells = [...rowHtml.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(match => match[1]);
    if (cells.length < 7) continue;
    const link = cells[0].match(/<a\b[^>]*href=['"]([^'"]+)['"][^>]*>([\s\S]*?)<\/a>/i);
    if (!link) continue;
    const name = htmlText(link[2]);
    const ghosts = Number(htmlText(cells[1]).replace(/,/g, ""));
    const players = Number(htmlText(cells[2]).replace(/,/g, ""));
    const fastestCell = cells[5];
    const fastest = attr(fastestCell, "title") || htmlText(fastestCell);
    tracks.push({
      name,
      ghosts: Number.isFinite(ghosts) ? ghosts : null,
      players: Number.isFinite(players) ? players : null,
      lastChanged: attr(cells[4], "data-sort-key") || htmlText(cells[4]),
      fastestTime: fastest,
      recordSet: attr(cells[6], "data-sort-key") || htmlText(cells[6]),
      category: label,
      sourceUrl: new URL(link[1], result.finalUrl).toString()
    });
  }
  return { status: tracks.length ? "live" : "unavailable", tracks, error: tracks.length ? null : "No track summary rows were parsed." };
}

function statusOf(result, records) {
  return {
    status: records && records.length ? "live" : result && result.ok ? "empty" : "unavailable",
    httpStatus: result && result.status,
    url: result && result.finalUrl,
    error: result && result.error || null
  };
}

const [mkwrsPage, mkwlbsIndex, chadsoftOriginal, chadsoftCustom] = await Promise.all([
  fetchText("https://www.mkwrs.com/mkwii/wrtable.php"),
  fetchText(BASE + "/leaderboards"),
  fetchText("https://chadsoft.co.uk/time-trials/original-track-leaderboards.html"),
  fetchText("https://chadsoft.co.uk/time-trials/ctgp-leaderboards.html")
]);

const mkwTrackResults = await mapLimit(TRACK_IDS, 4, async trackId => ({
  id: trackId,
  result: await fetchText(BASE + "/tracks/" + trackId + "/nonsc")
}));

const mkwTrackNames = new Map();
for (const match of (mkwlbsIndex.body || "").matchAll(/<a\\b[^>]*href=['"]\\/tracks\\/(\\d+)\\/nonsc['"][^>]*>([\\s\\S]*?)<\\/a>/gi)) {
  const name = htmlText(match[2]);
  if (name) mkwTrackNames.set(Number(match[1]), name);
}
const mkwTracks = mkwTrackResults.map(item => {
  const track = parseMkwTrack(item.result.body, item.id, item.result);
  track.name = mkwTrackNames.get(item.id) || track.name;
  return track;
});
const mkwTotalRecords = mkwTracks.reduce((sum, track) => sum + track.records.length, 0);
const mkwFailedTracks = mkwTracks.filter(track => track.error).map(track => track.id);
const mkwrs = parseMkwrs(mkwrsPage.body, mkwrsPage);
const chadsoft = {
  original: parseCtgpSummary(chadsoftOriginal.body, chadsoftOriginal, "Original Tracks"),
  custom: parseCtgpSummary(chadsoftCustom.body, chadsoftCustom, "Custom Tracks")
};

const data = {
  schemaVersion: 2,
  fetchedAt: new Date().toISOString(),
  collector: "GitHub Actions",
  sources: {
    mkwleaderboards: {
      name: "MKWLeaderboards",
      description: "No Shortcut track rankings; up to 100 entries per original Mario Kart Wii track.",
      mode: "No Shortcut",
      status: mkwTotalRecords ? "live" : "unavailable",
      trackCount: mkwTracks.filter(track => track.records.length).length,
      totalImportedRecords: mkwTotalRecords,
      failedTrackIds: mkwFailedTracks,
      tracks: mkwTracks
    },
    mkwrs: Object.assign({ name: "MKWRS · Current World Records", description: "Current 3-lap world records, maintained separately from submitted TT rankings." }, mkwrs),
    chadsoft: {
      name: "CTGP-R / ChadSoft",
      description: "Track-level ghost and player counts plus fastest submitted times; the full ghost JSON is not used because it times out.",
      original: chadsoft.original,
      custom: chadsoft.custom
    }
  },
  sourceHealth: {
    mkwrs: statusOf(mkwrsPage, mkwrs.records),
    mkwlbsIndex: statusOf(mkwlbsIndex, mkwlbsIndex.ok ? ["ok"] : []),
    chadsoftOriginal: statusOf(chadsoftOriginal, chadsoft.original.tracks),
    chadsoftCustom: statusOf(chadsoftCustom, chadsoft.custom.tracks)
  }
};
fs.writeFileSync("external-tt-data.json", JSON.stringify(data, null, 2) + "\n");
fs.writeFileSync("external-tt-snapshot.json", JSON.stringify({
  schemaVersion: 2,
  fetchedAt: data.fetchedAt,
  sourceHealth: data.sourceHealth,
  mkwleaderboards: {
    trackCount: data.sources.mkwleaderboards.trackCount,
    totalImportedRecords: mkwTotalRecords,
    failedTrackIds: mkwFailedTracks
  },
  mkwrs: { status: data.sources.mkwrs.status, count: data.sources.mkwrs.records.length, error: data.sources.mkwrs.error },
  chadsoft: {
    originalTracks: data.sources.chadsoft.original.tracks.length,
    customTracks: data.sources.chadsoft.custom.tracks.length
  }
}, null, 2) + "\n");

console.log(JSON.stringify({
  mkwleaderboards: { trackCount: data.sources.mkwleaderboards.trackCount, totalRecords: mkwTotalRecords, failedTrackIds: mkwFailedTracks, samples: mkwTracks.filter(track => track.records.length).slice(0, 2).map(track => ({ id: track.id, name: track.name, count: track.records.length, sample: track.records.slice(0, 3) })) },
  mkwrs: { count: mkwrs.records.length, sample: mkwrs.records.slice(0, 4), error: mkwrs.error },
  chadsoft: { original: chadsoft.original.tracks.length, custom: chadsoft.custom.tracks.length }
}));
