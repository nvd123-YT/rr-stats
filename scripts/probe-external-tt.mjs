import fs from "node:fs";

const TIMEOUT_MS = 20000;
const SOURCES = {
  mkwrs: "https://mkwrs.com/data/mkw_wrs.csv",
  mkwlbs: "https://mkwlbs.com/leaderboards",
  mkwlbsHome: "https://mkwlbs.com/",
  chadsoftJs: "https://chadsoft.co.uk/time-trials/script/time-trials.js",
  chadsoftSample: "https://chadsoft.co.uk/time-trials/leaderboard/08/1AE1A7D894960B38E09E7494373378D87305A163/00.html",
  chadsoftJson: "https://tt.chadsoft.co.uk/leaderboard/08/1AE1A7D894960B38E09E7494373378D87305A163/00.json",
  chadsoftOriginal: "https://chadsoft.co.uk/time-trials/original-track-leaderboards.html",
  chadsoftCtgp: "https://chadsoft.co.uk/time-trials/ctgp-leaderboards.html",
  mkwPlayers: "https://www.mariokart64.com/mkw/"
};

async function fetchText(url, accept = "text/plain, text/html, */*;q=0.8") {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent": "rr-stats-external-tt-collector/1.0 (+https://github.com/nvd123-YT/rr-stats)",
        Accept: accept
      }
    });
    const text = await response.text();
    return {
      ok: response.ok,
      status: response.status,
      finalUrl: response.url,
      contentType: response.headers.get("content-type") || "",
      body: response.ok ? text : "",
      error: response.ok ? null : `HTTP ${response.status}: ${text.slice(0, 200)}`
    };
  } catch (error) {
    return { ok:false, status:null, finalUrl:url, contentType:"", body:"", error:String(error?.message || error) };
  } finally {
    clearTimeout(timer);
  }
}

const results = Object.fromEntries(await Promise.all(
  Object.entries(SOURCES).map(async ([key,url]) => [key, await fetchText(url)])
));

const mkwlbsDiagnosticBody = results.mkwlbs.body || "";
const mkwlbsFirstTime = mkwlbsDiagnosticBody.indexOf("1:08.733");
const mkwlbsDiagnostic = {
  bytes: mkwlbsDiagnosticBody.length,
  leaderBoardFrameIndex: mkwlbsDiagnosticBody.indexOf("leaderboard_frame"),
  firstTimeIndex: mkwlbsFirstTime,
  firstTimeContext: mkwlbsFirstTime >= 0 ? mkwlbsDiagnosticBody.slice(Math.max(0,mkwlbsFirstTime-3500),mkwlbsFirstTime+5500) : null,
  trackLinks: [...mkwlbsDiagnosticBody.matchAll(/href=["']([^"']*\/tracks\/[^"']+)["']/gi)].slice(0,50).map(m=>m[1]),
  playerLinks: [...mkwlbsDiagnosticBody.matchAll(/href=["']([^"']*\/players\/[^"']+)["']/gi)].slice(0,20).map(m=>m[1]),
  scriptLinks: [...mkwlbsDiagnosticBody.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)].map(m=>m[1])
};
let chadsoftJsonDiagnostic = null;
try {
  const value = JSON.parse(results.chadsoftJson.body || "{}");
  chadsoftJsonDiagnostic = {
    keys:Object.keys(value),
    ghostCount:value.ghostCount,
    totalGhosts:Array.isArray(value.ghosts)?value.ghosts.length:null,
    firstGhosts:Array.isArray(value.ghosts)?value.ghosts.slice(0,5):[],
    jsonLinks:value._links || null
  };
} catch(error) {
  chadsoftJsonDiagnostic={parseError:String(error),preview:(results.chadsoftJson.body||"").slice(0,2500)};
}
console.log(JSON.stringify({source:"external-tt-payload-diagnostics",mkwlbs:mkwlbsDiagnostic,chadsoftJson:chadsoftJsonDiagnostic}));

for (const [key, result] of Object.entries(results)) {
  const body = result.body || "";
  const summary = {
    source:key, ok:result.ok, status:result.status, contentType:result.contentType,
    finalUrl:result.finalUrl, bytes:body.length, error:result.error
  };
  if (key === "mkwrs") {
    summary.firstLines = body.split(/\r?\n/).slice(0,8);
    summary.recordLines = body.split(/\r?\n/).filter(Boolean).length;
  } else {
    summary.preview = body.slice(0,10000);
    summary.interesting = [...body.matchAll(/.{0,140}(?:leaderboard|track|player|time|.json|api\/|world record).{0,220}/gi)]
      .slice(0,35).map(m => m[0].replace(/\s+/g," "));
  }
  console.log(JSON.stringify(summary));
}

const snapshot = {
  schemaVersion: 1,
  fetchedAt: new Date().toISOString(),
  collector: "GitHub Actions",
  discoveryOnly: true,
  sources: Object.fromEntries(Object.entries(results).map(([key,value]) => [key, {
    ok:value.ok,status:value.status,finalUrl:value.finalUrl,contentType:value.contentType,error:value.error,
    bytes:(value.body || "").length
  }]))
};
fs.writeFileSync("external-tt-snapshot.json", JSON.stringify(snapshot,null,2)+"\n");
