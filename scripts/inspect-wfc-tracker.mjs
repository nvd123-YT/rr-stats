import fs from "node:fs";

const BASE = "https://compounds-power-temperature-monitors.trycloudflare.com";
const UID = "add765l";
const URLS = [
  [ "dashboardApi", BASE + "/api/dashboards/uid/" + UID ],
  [ "dashboardPage", BASE + "/d/" + UID + "/kart-game-tracker?from=now-24h&to=now&timezone=browser&refresh=30s" ],
  [ "datasourcesApi", BASE + "/api/datasources" ],
  [ "dashboardSearch", BASE + "/api/search?query=kart-game-tracker" ]
];

async function get(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(url, {
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent": "rr-stats-wfc-tracker-inspector/1.0 (+https://github.com/nvd123-YT/rr-stats)",
        "Accept": "application/json,text/html,*/*;q=0.8"
      }
    });
    const body = await response.text();
    return {
      ok: response.ok,
      status: response.status,
      finalUrl: response.url,
      contentType: response.headers.get("content-type") || "",
      body: response.ok ? body : "",
      error: response.ok ? null : "HTTP " + response.status + ": " + body.slice(0, 240)
    };
  } catch (error) {
    return { ok:false,status:null,finalUrl:url,contentType:"",body:"",error:String(error && error.message || error) };
  } finally {
    clearTimeout(timer);
  }
}


async function post(url, payload) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(url, {
      method:"POST",
      redirect:"follow",
      signal:controller.signal,
      headers:{
        "User-Agent":"rr-stats-wfc-tracker-inspector/1.0 (+https://github.com/nvd123-YT/rr-stats)",
        "Accept":"application/json",
        "Content-Type":"application/json"
      },
      body:JSON.stringify(payload)
    });
    const body=await response.text();
    return {ok:response.ok,status:response.status,contentType:response.headers.get("content-type")||"",body:response.ok?body:"",error:response.ok?null:"HTTP "+response.status+": "+body.slice(0,500)};
  } catch(error) {
    return {ok:false,status:null,contentType:"",body:"",error:String(error&&error.message||error)};
  } finally { clearTimeout(timer); }
}

function collectPanels(panels, output) {
  for (const panel of Array.isArray(panels) ? panels : []) {
    if (panel.type === "row" && Array.isArray(panel.panels)) {
      collectPanels(panel.panels, output);
      continue;
    }
    output.push({
      id: panel.id,
      title: panel.title || "",
      type: panel.type || "",
      description: panel.description || "",
      datasource: panel.datasource || null,
      targets: (panel.targets || []).map(target => ({
        refId: target.refId,
        datasource: target.datasource || null,
        expr: target.expr || null,
        query: target.query || null,
        rawSql: target.rawSql || null,
        rawQuery: target.rawQuery || null,
        measurement: target.measurement || null,
        tags: target.tags || null,
        groupBy: target.groupBy || null,
        alias: target.alias || null
      })),
      transformations: panel.transformations || [],
      fieldConfig: panel.fieldConfig && panel.fieldConfig.defaults ? {
        unit: panel.fieldConfig.defaults.unit,
        links: panel.fieldConfig.defaults.links
      } : null
    });
  }
}

const results = Object.fromEntries(await Promise.all(URLS.map(async ([key,url]) => [key,await get(url)])));
let summary = {
  fetchedAt:new Date().toISOString(),
  dashboardUrl:BASE + "/d/" + UID + "/kart-game-tracker",
  responses:Object.fromEntries(Object.entries(results).map(([key,value]) => [key,{
    ok:value.ok,status:value.status,finalUrl:value.finalUrl,contentType:value.contentType,
    bytes:value.body.length,error:value.error
  }])),
  dashboard:null,
  pageHints:[]
};
if (results.dashboardApi.ok) {
  try {
    const response=JSON.parse(results.dashboardApi.body);
    const dashboard=response.dashboard || response;
    const panels=[];
    collectPanels(dashboard.panels,panels);
    summary.dashboard={
      title:dashboard.title || null,
      uid:dashboard.uid || UID,
      description:dashboard.description || null,
      tags:dashboard.tags || [],
      timezone:dashboard.timezone || null,
      refresh:dashboard.refresh || null,
      templating:(dashboard.templating && dashboard.templating.list || []).map(item=>({
        name:item.name,label:item.label,type:item.type,query:item.query,current:item.current
      })),
      panels
    };
  } catch(error) {
    summary.dashboard={parseError:String(error),preview:results.dashboardApi.body.slice(0,2500)};
  }
}
if (results.dashboardPage.ok) {
  const html=results.dashboardPage.body;
  const patterns=[/__grafana_[^=]+/gi,/grafanaBootData/gi,/api\/dashboards\/uid\/[^"']+/gi,/api\/ds\/query/gi,/datasource[^"']{0,120}/gi];
  for(const pattern of patterns){
    const found=[...html.matchAll(pattern)].slice(0,25).map(m=>m[0]);
    if(found.length) summary.pageHints.push({pattern:String(pattern),matches:found});
  }
}

const datasourceDescriptors = results.datasourcesApi.ok ? (() => {
  try {
    return JSON.parse(results.datasourcesApi.body).map(source => ({
      id:source.id,name:source.name,uid:source.uid,type:source.type,url:source.url,
      access:source.access,database:source.database,isDefault:source.isDefault,
      jsonData:source.jsonData || {}
    }));
  } catch (_) { return []; }
})() : [];
const influx = datasourceDescriptors.find(source => source.uid === "bg3tavknki9dsb");
const monitoredMeasurements = [
  ["WolfLink","gaywfc_players"],
  ["LimitLink WFC","limitlinkwfc_players"],
  ["VanzaWFC","vanzawfc_players"],
  ["OBLITERATE WFC","obliteratewfc_players"],
  ["MushroomWFC / IKWFC","ikwfc_players"]
];
const wfcApiCandidates = [
  ["wolfLinkStats", "http://jensen-whose.tun.ply.gg:2161/api/stats?game=mariokartwii"],
  ["wolfLinkGroups", "http://jensen-whose.tun.ply.gg:2161/api/groups?game=mariokartwii"],
  ["limitLinkStats", "http://wfc.blazico.nl/api/stats?game=mariokartwii"],
  ["limitLinkGroups", "http://wfc.blazico.nl/api/groups?game=mariokartwii"],
  ["vanzaWfcStats", "https://api.vanzakart.net/api/stats?game=mariokartwii"],
  ["vanzaWfcGroups", "https://api.vanzakart.net/api/groups?game=mariokartwii"],
  ["obliterateWfcStats", "http://a45c44cd.nip.io/api/stats?game=mariokartwii"],
  ["obliterateWfcGroups", "http://a45c44cd.nip.io/api/groups?game=mariokartwii"],
  ["ikwfcGrafanaStats", "http://mk.thf-mods.com/api/stats?game=mariokartwii"],
  ["ikwfcGrafanaGroups", "http://mk.thf-mods.com/api/groups?game=mariokartwii"]
];
const wfcApiProbeResults = await Promise.all(wfcApiCandidates.map(async ([key,url]) => [key, await get(url)]));
const wfcApiProbes = Object.fromEntries(wfcApiProbeResults.map(([key,result]) => {
  let parsed = null;
  let parseError = null;
  if (result.ok) {
    try { parsed = JSON.parse(result.body); }
    catch (error) { parseError = String(error && error.message || error); }
  }
  const isArray = Array.isArray(parsed);
  const data = parsed && typeof parsed === "object"
    ? (parsed.mariokartwii || parsed.stats || parsed.data || parsed)
    : parsed;
  return [key, {
    ok: result.ok,
    status: result.status,
    finalUrl: result.finalUrl,
    contentType: result.contentType,
    bytes: result.body.length,
    error: result.error,
    parseError,
    topLevelKeys: parsed && !isArray && typeof parsed === "object" ? Object.keys(parsed).slice(0,60) : [],
    arrayCount: isArray ? parsed.length : null,
    dataPreview: isArray ? parsed.slice(0,3) : data,
    rawPreview: result.ok && parseError ? result.body.slice(0,900) : undefined
  }];
}));
let liveMeasurementData = {ok:false,error:"InfluxDB datasource was not returned by the public Grafana API.",series:{}};
if (influx) {
  const queries = monitoredMeasurements.map(([label,measurement],index) => ({
    refId:String.fromCharCode(65+index),
    datasource:{type:"influxdb",uid:influx.uid},
    format:"time_series",
    intervalMs:30000,
    maxDataPoints:1000,
    query:'from(bucket: "rwfc_server") |> range(start: -24h) |> filter(fn: (r) => r._measurement == "'+measurement+'") |> filter(fn: (r) => r._field == "online" or r._field == "active" or r._field == "fc_count") |> last()'
  }));
  const queried = await post(BASE+"/api/ds/query",{
    from:"now-24h",to:"now",queries
  });
  liveMeasurementData = {
    ok:queried.ok,status:queried.status,error:queried.error,
    series:{}
  };
  if (queried.ok) {
    try {
      const result=JSON.parse(queried.body).results || {};
      for (let i=0;i<monitoredMeasurements.length;i++) {
        const [label,measurement]=monitoredMeasurements[i];
        const target=result[String.fromCharCode(65+i)] || {};
        const frames=target.frames || [];
        liveMeasurementData.series[measurement]={
          label,state:target.error ? "error" : frames.length ? "populated" : "empty",
          error:target.error || null,
          frames:frames.map(frame=>({
            name:frame.schema && frame.schema.name,
            fields:(frame.schema && frame.schema.fields || []).map((field,index)=>({
              name:field.name,labels:field.labels || null,
              values:frame.data && frame.data.values ? frame.data.values[index] : []
            }))
          }))
        };
      }
    } catch(error) {
      liveMeasurementData.parseError=String(error);
      liveMeasurementData.preview=queried.body.slice(0,2500);
    }
  }
}

summary.datasourceDescriptors=datasourceDescriptors;
summary.liveMeasurementData=liveMeasurementData;
summary.wfcApiProbes=wfcApiProbes;
summary.responses.dashboardApiPreview=results.dashboardApi.body.slice(0,2000);
fs.writeFileSync("wfc-tracker-dashboard.json",JSON.stringify(summary,null,2)+"\n");
console.log(JSON.stringify({
  responses:summary.responses,
  dashboard:summary.dashboard,
  pageHints:summary.pageHints
},null,2));
