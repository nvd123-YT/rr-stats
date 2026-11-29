# MKWii Network Stats

A static GitHub Pages dashboard for Mario Kart Wii online activity across public community servers. It combines compatible live player/room counts while preserving separate server views and deep per-network statistics wherever those networks publish them.

## Dashboard

- **Cross-server overview:** live Mario Kart Wii players and active rooms across feeds that return a verified, game-specific count. The sum is explicitly labelled as reported clients and may count the same person twice if they are signed in on multiple networks simultaneously.
- **Network comparison:** independent cards for Retro WFC / Retro Rewind, Wiimmfi, WiiLink WFC, Cosmos WFC, AltWFC / WFZwei, NewWFC and Dawnofthed WFC, with each feed's status, data coverage, last update and official source link.
- **Network-specific sections:** Rooms, Players, Races, Meta and Time Trials each have dropdown pages for Retro WFC, Wiimmfi, WiiLink WFC and every added server feed. Unsupported archive types stay visible as unavailable rather than borrowing data from another server.
- **Player counts:** the homepage TOTAL PLAYERS metric uses the same `/roomstatus/pcount` proxy as rwfc.net's own homepage. This is intentionally separate from leaderboard page totals and race-archive unique-player counts.
- **Analytics display mode:** a persistent `DETAIL: TOP` / `DETAIL: ALL` switch controls compact versus expanded rankings. In all mode, the full lists returned by each source are shown, including every recorded Retro WFC track, character / vehicle / combo ranking, win-rate list, player track breakdown, time-trial ranking and current WiiLink ELO leaderboard. This expands source-returned data; it cannot retrieve records the API itself does not send.
- **Retro WFC live rooms:** room IDs, public/private and joinable state, room type, current course, engine class, average VR, open-host details, and each room's player list with VR / BR.
- **Retro WFC population:** live room snapshot, history and all-time / daily peaks. The all-time peak is a historical room-population metric, never added to the current player count.
- **Race archive and race dossiers:** paginated Retro WFC race results with room, race number, timestamp, track, engine class, mode, and the full returned participant order. Open any race from the archive or a player's race history to view its full finishing order, clickable participant profiles, character / vehicle setups, and race metadata on a dedicated page.
- **VR players:** searchable Retro WFC VR leaderboard, rank, 24-hour movement, last seen, and individual player dossiers.
- **VR history:** player history chart and 30-day change feed where public history is available.
- **Race performance:** tracked races, character and vehicle selections, exact combos, win rate, track performance, finish distribution, and kart / bike split.
- **Global meta:** character pick rates, vehicle usage, character + vehicle combo usage, character / vehicle / combo win rates, track frequency, most active players, day-of-week and hourly activity. Click any listed track to open a track dossier with filtered race totals and paginated race history. The dossier scans every 50-race API page for the selected track and date range, aggregating full-history character, vehicle, winner, unique-racer, engine-class and daily-activity totals. Scan progress is shown while it loads; failed pages are retried, and totals are labelled incomplete until every matching race has been processed. The visible race-history table remains separately paginated.
- **Time trials:** per-track world records and ranked ghost submissions, 3-lap and fastest-lap boards, 150cc / 200cc, retro / custom, glitch, shroomless, kart and bike filters, record-history timelines, TT player profiles, ghost-file downloads when available, and CSV export.
- **Wiimmfi live activity:** online slots, player names, room IDs, region, race / battle / searching / connecting states, active status, public/private room state, worldwide/continental scope, and host/guest/viewer roles when its status-text feed is readable.

## Network coverage

| Network | Live MKWii population | Rooms / players | VR + race history |
|---|---|---|---|
| Retro WFC / Retro Rewind | Yes, current room snapshot | Yes | Yes, full public dataset available from RWFC |
| Wiimmfi | Yes, from the public room-count JSON feed when available | JSON snapshot: room ID, region and player count where supplied. Names, roles and richer room detail require the separate status feed, which may be blocked by Cloudflare | No compatible public historical VR / race-results archive; richer room/race protocol records need an authorized export or client capture |
| WiiLink WFC | Yes, from its public game-specific API | Yes: live room IDs, type, course, engine class, player names, friend codes, VS ELO and Battle ELO | No persistent historical race-result archive in the public API; ELO is not relabelled as VR |
| Cosmos WFC | Public JSON API reachable; current feed reports global zero and no MKWii groups | Public game-filtered group endpoint; currently empty | No historical race archive verified |
| AltWFC / WFZwei | Yes, from the live per-game stats table on port 9001; currently zero listed MKWii sessions | Game ID and player count only; no room IDs or player roster | No public VR or historical race archive verified |
| AltWFC / WFZwei | Yes, from the live per-game stats table on port 9001; currently zero listed MKWii sessions | Game ID and player count only; no room IDs or player roster | No public VR or historical race archive verified |
| NewWFC | Yes, from its public `newwfc.xyz` game-specific API | Yes: active room records, player names, friend codes, VS / Battle ELO and connection data when supplied | Live snapshots only; no historical race archive verified |
| Dawnofthed WFC | Yes, from its public MKWii-specific `/api/stats` snapshot | Yes: active room IDs, type, creation time, player names, friend codes, VS / Battle ELO and connection diagnostics | Live snapshots only; no persistent historical race-results archive verified |
| IKWFC | Official status portal linked at `http://thf-mods.com:91/status/` | The Discord-supplied status page responds HTTP 200 and identifies its frontend as Room Browser – MWFC / MushroomWFC. Its JavaScript bundle is being checked for the actual room-data API before RR Stats attributes rooms to IKWFC; no `/stats` or `/groups` JSON API is assumed | No historical archive verified |
| NinjaWFC | Endpoint identified in its public room viewer; currently unreachable from collector (self-signed HTTPS certificate, HTTP refused) | Public `/api/groups?game=mariokartwii` URL identified in the project's own room viewer. The hostname currently presents a Netgear router certificate for `www.routerlogin.net`, not a NinjaWFC identity, and its HTTP port refuses connections. RR Stats refuses to bypass TLS verification or query the unrelated router | No historical archive verified |
| ForgeNet WFC | Not verified | No official public Mario Kart Wii room/stats endpoint located yet | Not verified |

AltWFC / WFZwei is read from its live per-game session page at `http://zwei.moe:9001/`. The collector validates the `Game ID` / `# Players` table and counts only Mario Kart Wii game identifiers (`RMCE01`, `RMCJ01`, `RMCK01`, `RMCP01`, or the explicit `mariokartwii` name). The page returned HTTP 200 with a current timestamp on November 29, 2026, but the table was empty at the time of the probe, so the dashboard safely reports zero MKWii sessions. It does not publish rooms, player names, VR or race history. AltWFC is confirmed as a Mario Kart Wii connection option by the [MKWii ALTWFC setup guide](https://mariokartwii.com/showthread.php?tid=1183); the current public DNS and online-player-list reference is also documented by the [DS-Homebrew Wi-Fi guide](https://wiki.ds-homebrew.com/ds-index/wifi.html).

AltWFC / WFZwei is read from its live per-game session page at `http://zwei.moe:9001/`. The collector validates the `Game ID` / `# Players` table and counts only Mario Kart Wii game identifiers (`RMCE01`, `RMCJ01`, `RMCK01`, `RMCP01`, or the explicit `mariokartwii` name). The page returned HTTP 200 with a current timestamp on November 29, 2026, but the table was empty at the time of the probe, so the dashboard safely reports zero MKWii sessions. It does not publish rooms, player names, VR or race history. AltWFC is confirmed as a Mario Kart Wii connection option by the [MKWii ALTWFC setup guide](https://mariokartwii.com/showthread.php?tid=1183); the [current DNS and online-player-list guide](https://wiki.ds-homebrew.com/ds-index/wifi.html) also documents the public status service.

NewWFC is queried through its active public HTTPS API at `https://newwfc.xyz/api/stats?game=mariokartwii` and `https://newwfc.xyz/api/groups?game=mariokartwii`. The endpoints were verified to return JSON and a Mario Kart Wii-specific stats object. The alternative `newwfc.net` API endpoint currently reports only zero global online activity, while the `.xyz` instance returned live game-specific counts, so the dashboard uses `.xyz` rather than combining both domains as one network.

Dawnofthed WFC is queried by the scheduled server-side collector at the operator-published address `http://172.8.199.18/api`, using `/stats?game=mariokartwii` and `/groups?game=mariokartwii`. The API was verified to return JSON for both endpoints. Its live status portal serves on port 80; the old stats page linked by the operator at port 9001 currently refuses connections, and the `dawnofthedwfc.de` hostname currently fails DNS. RR Stats therefore collects the verified API from its numeric address through GitHub Actions and publishes a same-origin snapshot. It does not make insecure HTTP requests from the browser.

Cosmos WFC is a distinct public server instance, not the regular WiiLink endpoint. Aurora's source defines its WWFC domain as `cosmos-wfc.com`, and the Aurora documentation describes Cosmos WFC as the replacement used by that distribution. RR Stats reads its separate API at `https://api.cosmos-wfc.com/api/stats?game=mariokartwii` and `https://api.cosmos-wfc.com/api/groups?game=mariokartwii`. In the current probe both endpoints returned valid JSON, but the stats response contained only global counters (zero online/active/groups) and the game-filtered group list was empty. RR Stats reports zero only when both those conditions hold. If Cosmos later returns nonzero all-game totals without an MKWii stats bucket, the dashboard withholds the MKWii population rather than assigning activity from other games to Mario Kart Wii.

WiiLink WFC is queried through the official public API host `api.wfc.wiilink24.com` and its game-filtered GET endpoints: `https://api.wfc.wiilink24.com/api/stats?game=mariokartwii` and `https://api.wfc.wiilink24.com/api/groups?game=mariokartwii`. These endpoints expose game-specific counts, active groups, live rosters and the fields listed above. The backend explicitly enables cross-origin reads for GET requests. Its ELO fields remain labelled VS / Battle ELO and are not merged with Retro WFC VR / BR.

IKWFC and NinjaWFC are listed as separate providers. IKWFC now links to the community-supplied status portal at `http://thf-mods.com:91/status/`; that HTML page is probed by the scheduled collector, but it is not treated as a JSON API unless a documented data feed can be verified. NinjaWFC's documented API hostname currently presents a Netgear router certificate for `www.routerlogin.net` and refuses HTTP connections. The dashboard keeps unverified values as dashes; it does not substitute zeros or room/player counts from another network.

Cosmos WFC is counted separately from WiiLink because Aurora's source config identifies `cosmos-wfc.com` as its distinct WWFC domain and its public API is served from `api.cosmos-wfc.com`. ForgeNet WFC is not yet linked to a verifiable public Mario Kart Wii status endpoint; a name-only provider would not produce trustworthy statistics.

While the dashboard is open, network snapshots are re-read every 60 seconds. WiiLink and NewWFC are queried directly where browser access is permitted; IKWFC links to its supplied HTML status portal, while AltWFC / WFZwei, Cosmos WFC, Dawnofthed WFC and NinjaWFC use the same-origin collector snapshot, and direct requests can fall back to the last collector result. The server-side collector runs automatically every 5 minutes because GitHub Actions does not support a shorter scheduled interval. When the page is closed, that five-minute collector continues.

## Data sources

- [Retro WFC](https://rwfc.net/) public API: room status, leaderboard, VR history, race results, player statistics, time-trial records and population peaks.
- [Wiimmfi Mario Kart Wii statistics](https://wiimmfi.de/stats/mkw): official room statistics page.
- [Wiimmfi legacy JSON feed](https://wiimmfi.de/stats/mkwx?m=json): room records with `type=room`, `region`, and `n_players`; this feed may be deprecated and is used as the first machine-readable source when it remains available.
- [Wiimmfi online-status text](https://wiimmfi.de/stats/game/mariokartwii/text): fallback machine-readable status records. The parser uses documented `ol_status` flags and `np` console-player count to classify race/battle/search/connect state, active state, private/public rooms, worldwide/continental scope and host/guest/viewer roles. Automated access may be blocked by Cloudflare.
- [WiiLink WFC online browser](https://wfc.wiilink.ca/online): official online browser.
- [WiiLink WFC public API](https://api.wfc.wiilink24.com/api/stats?game=mariokartwii) and [live rooms](https://api.wfc.wiilink24.com/api/groups?game=mariokartwii): public game-specific JSON feeds.
- NewWFC [public MKWii stats](https://newwfc.xyz/mkw/) and JSON endpoints at `https://newwfc.xyz/api/stats?game=mariokartwii` / `https://newwfc.xyz/api/groups?game=mariokartwii`. The current `newwfc.net` landing site describes the newer domain, but its API returned no MKWii game object in the probe; the active `.xyz` instance returned valid MKWii stats.
- Dawnofthed WFC [official community site](https://dawnofthednetwork.wordpress.com/) and public MKWii API at `http://172.8.199.18/api/stats?game=mariokartwii` / `http://172.8.199.18/api/groups?game=mariokartwii`. The operator's support list marks Mario Kart Wii fully working; RR Stats collects these endpoints server-side because the public site hostname currently does not resolve and the browser API is HTTP-only.
- IKWFC [official community status portal](http://thf-mods.com:91/status/): URL supplied by the IKWFC community. RR Stats links and probes the page but does not assume an undocumented JSON API.
- NinjaWFC [room API](http://nas.ninjawfc.com/api/groups?game=mariokartwii): endpoint referenced by the [NinjaWFC room viewer source](https://github.com/ImZeraora/NinjaWFC/blob/main/script.js). The source uses plain HTTP; the collector currently also finds a self-signed TLS certificate on the HTTPS host.
- [AltWFC / WFZwei live per-game session table](http://zwei.moe:9001/): HTML columns `Game ID` and `# Players`; Mario Kart Wii IDs are filtered before the player count enters the cross-server total. The [MKWii ALTWFC setup guide](https://mariokartwii.com/showthread.php?tid=1183) confirms Wii compatibility, and the [current AltWFC DNS/player-list guide](https://wiki.ds-homebrew.com/ds-index/wifi.html) documents the public status service.
- [AltWFC / WFZwei live per-game session table](http://zwei.moe:9001/): HTML columns `Game ID` and `# Players`; Mario Kart Wii IDs are filtered before the player count enters the cross-server total. The [MKWii ALTWFC setup guide](https://mariokartwii.com/showthread.php?tid=1183) confirms Wii compatibility, and the [current AltWFC DNS/player-list guide](https://wiki.ds-homebrew.com/ds-index/wifi.html) documents the public status service.
- [Aurora / Cosmos WFC](https://mkwiiki.org/wiki/Aurora): the Aurora source sets the distinct WWFC domain to `cosmos-wfc.com` in [WiiLinkTypes.hpp](https://github.com/Gabriela-Orzechowska/MKW-Aurora/blob/aurora/code/Network/WiiLinkTypes.hpp). Its public game stats and group feeds are at `https://api.cosmos-wfc.com/api/stats?game=mariokartwii` and `https://api.cosmos-wfc.com/api/groups?game=mariokartwii`.


The existing Retro WFC feeds include:
- `/api/roomstatus`, `/api/roomstatus/stats`, `/api/roomstatus/analytics`
- `/api/leaderboard`, `/api/leaderboard/player/{friendCode}`, `/api/leaderboard/player/{friendCode}/history`
- `/api/racestats/global`, `/api/racestats/races`, `/api/racestats/player/{pid}`, and player analytics
- `/api/timetrial/*` public leaderboard, world-record, history and profile feeds

## Accuracy rules

- **Current players** means players in a current room snapshot or a verified current MKWii status feed. It does not mean registered accounts, total historical players or database row counts.
- **All-time peak** is a historical maximum from the network's room snapshots. It is shown separately from current players.
- A dash means no verified value is available; it does not mean zero.
- The combined number sums the current MKWii counts that are available. It is a sum of network-reported player slots, not a deduplicated count of unique humans.
- Race history, VR, finish positions and character/vehicle analytics are only shown where the source publishes those fields. Data from one server is never attributed to another.
- WiiLink VS ELO / Battle ELO and Retro WFC VR / BR are different rating systems and remain separately labelled.
- WiiLink active room records also expose region, room creation time, host slot, race number, course, engine class, console-local player count, connection map, failed connection count and (where present) Mii display names. If the groups endpoint fails, console/session and room counts remain visible but player-slot totals are withheld because split-screen counts cannot be reconstructed.
- **Wiimmfi room snapshots are intentionally sparse.** The legacy `mkwx?m=json` endpoint supplies room IDs and the count/region fields returned in its room records. The dashboard renders extra fields opportunistically when supplied, but does not infer missing tracks, hosts, member lists, room age or race counters from an ID. The separate `/stats/game/mariokartwii/text` status feed can expose names, room IDs, region, local-player slots, matchmaking scope, race/battle/search state and roles, but browser access may fail when Cloudflare blocks the request.
- **Wiimmfi client protocol telemetry is richer than its public web feed.** `wiimmfi=room` records can contain room start time, game ID, member/slot IDs, connection timings, race counts and track IDs; `wiimmfi=race` records can contain room ID, race number and track details. Those records are sent to game clients, not published as a public HTTP room-details API. Full tracking therefore needs an authorized export or an opt-in client/network-capture collector. Item usage is not exposed by Wiimmfi's server-side telemetry.
- WiiLink connection-map / failed-link fields are shown only for live groups. If the stats endpoint works but the groups endpoint fails, the site preserves session counts but withholds the total player-slot count rather than guessing split-screen slots.
- Browser CORS rules, anti-bot protection or upstream outages can make a feed temporarily unavailable. The dashboard reports endpoint-specific diagnostics rather than inventing a value.
- The site does not query console credentials, private profile data or player devices.

## Publish with GitHub Pages

Publish the repository root from `main` using GitHub Pages (**Settings → Pages → Deploy from a branch → main → /(root)**).

Expected URL: [https://nvd123-YT.github.io/rr-stats/](https://nvd123-YT.github.io/rr-stats/).

No user API key, login or account is required. Browser-side rendering is local; the dashboard reads public feeds directly where permitted and uses same-origin collector snapshots for feeds such as AltWFC / WFZwei, Cosmos and Dawnofthed WFC.

## Attribution

Independent community project. Retro Rewind, Retro WFC, Wiimmfi and WiiLink are third-party services; this repository is not affiliated with Nintendo or any of those teams. Each service retains ownership of its data and branding.

The site also bundles the **CTMKF** web font by Chadderz so Mario Kart Wii extended symbols can render in player and Mii names. See the [CTMKF project page](https://wiki.tockdom.com/wiki/CTMKF) for the font’s author and source. The self-hosted WOFF stylesheet is adapted from the modified CTMKF web-font build used by [Bitte-ein-Git/rr_app](https://github.com/Bitte-ein-Git/rr_app/blob/main/assets/ctmkf.css); CTMKF is a separate third-party font, not part of this project’s own code.
