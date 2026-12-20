// ESPN refuses requests from datacenter IPs, so the server can't fetch it once hosted.
// Browsers are fine (ESPN sends CORS headers), so the scoreboard, slates, live game
// situation and play-by-play are fetched here instead. Mirrors core/scoreboard.py.
const ESPN_SB = "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard";
const ESPN_SUM = "https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary";
const TEAM_FIX = { WSH: "WAS" };
const STATE_ORDER = { in: 0, pre: 1, post: 2 };
const LOGO = (t) => `https://sleepercdn.com/images/team_logos/nfl/${t.toLowerCase()}.png`;

const fixTeam = (t) => { const a = String(t || "").toUpperCase(); return TEAM_FIX[a] || a; };

// every team, in the scoreboard's abbreviations (after TEAM_FIX); mirrors core/scoreboard.py NFL_TEAMS
const NFL_TEAMS = ["ARI", "ATL", "BAL", "BUF", "CAR", "CHI", "CIN", "CLE", "DAL", "DEN", "DET", "GB",
  "HOU", "IND", "JAX", "KC", "LAC", "LAR", "LV", "MIA", "MIN", "NE", "NO", "NYG", "NYJ", "PHI", "PIT",
  "SEA", "SF", "TB", "TEN", "WAS"];

// Teams on bye: ESPN lists them under week.teamsOnBye. If that's missing, they're the teams
// without a game — but only when every abbreviation in the games is a known one, so a renamed
// abbreviation can't put a playing team on bye. Mirrors core/scoreboard.py _byes.
function byesOf(raw, games) {
  let teams = ((raw.week || {}).teamsOnBye || []).map((t) => fixTeam(t.abbreviation)).filter(Boolean);
  if (!teams.length && games.length) {
    const playing = new Set(games.flatMap((g) => [g.away, g.home]));
    if ([...playing].every((t) => NFL_TEAMS.includes(t))) teams = NFL_TEAMS.filter((t) => !playing.has(t));
  }
  return [...new Set(teams)].sort().map((t) => ({ team: t, logo: LOGO(t) }));
}

// mirrors core/scoreboard.py: CHANNEL_FIX, _channel, parse_spread
const CHANNEL_FIX = { "Fox": "FOX", "NFL Net": "NFLN", "Prime Video": "Prime" };
function channelOf(comp) {
  // the first network listed: simulcasts like ESPN/ABC/Disney+ would crowd the card
  const first = (comp.broadcasts || []).flatMap((b) => b.names || [])[0];
  return first ? (CHANNEL_FIX[first] || first) : "";
}
// overall W-L(-T) record, e.g. "4-2"; mirrors core/scoreboard.py _record
const recordOf = (side) => ((side.records || []).find((r) => r.type === "total") || {}).summary || "";

function parseSpread(details, home, overUnder) {
  const d = String(details || "").trim();
  if (!d) return null;
  const total = overUnder === undefined || overUnder === null || overUnder === "" || Number.isNaN(Number(overUnder))
    ? null : Number(overUnder);
  if (["EVEN", "PK", "PICK"].includes(d.toUpperCase())) return { team: home, line: "PK", total };
  const cut = d.lastIndexOf(" ");
  const team = d.slice(0, cut), line = d.slice(cut + 1);
  if (cut < 1 || !line.startsWith("-")) return null;
  return { team: fixTeam(team), line, total };
}

// Kickoffs show in the visitor's own time zone, without a zone label to save space.
function kickoffTime(iso) {
  try {
    const d = new Date(iso);
    return d.toLocaleString("en-US", { month: "numeric", day: "numeric" }) + " " +
      d.toLocaleString("en-US", { hour: "numeric", minute: "2-digit" });
  } catch { return ""; }
}

async function espnJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`ESPN returned ${r.status}`);
  return r.json();
}

async function espnScoreboard(season, week) {
  const raw = await espnJson(`${ESPN_SB}?dates=${season}&seasontype=2&week=${week}`);
  const games = (raw.events || []).map((e) => {
    const comp = (e.competitions || [{}])[0];
    const sides = {};
    (comp.competitors || []).forEach((c) => { sides[c.homeAway] = c; });
    const home = sides.home, away = sides.away;
    if (!home || !away) return null;
    const st = (comp.status || {}).type || {};
    const h = fixTeam(home.team?.abbreviation), a = fixTeam(away.team?.abbreviation);

    let situation = null;
    const sit = comp.situation;
    if (sit) {
      const byId = {};
      (comp.competitors || []).forEach((c) => { if (c.team?.id) byId[String(c.team.id)] = fixTeam(c.team.abbreviation); });
      situation = {
        possession: byId[String(sit.possession)] || "",
        down_distance: sit.downDistanceText || sit.shortDownDistanceText || "",
        ball_on: sit.possessionText || "",
        red_zone: !!sit.isRedZone,
        last_play: sit.lastPlay?.text || "",
      };
    }
    // share of the game still to be played (overtime counts only its own clock)
    const clock = comp.status || {};
    const left = st.state === "post" ? 0 : st.state !== "in" ? 1
      : Math.max(0, (4 - Math.min(clock.period || 1, 4)) * 900 + (Number(clock.clock) || 0)) / 3600;
    return {
      id: e.id, home: h, away: a, left,
      home_logo: LOGO(h), away_logo: LOGO(a),
      home_score: Number(home.score || 0), away_score: Number(away.score || 0),
      home_record: recordOf(home), away_record: recordOf(away),
      state: st.state || "pre",
      detail: st.state === "pre" ? "" : (st.shortDetail || ""),   // pre-game line is built in app.js
      channel: channelOf(comp),
      time_tbd: comp.timeValid === false,
      spread: parseSpread(((comp.odds || [{}])[0] || {}).details, h, ((comp.odds || [{}])[0] || {}).overUnder),
      start: comp.date || "",
      situation,
    };
  }).filter(Boolean);

  games.sort((x, y) => (STATE_ORDER[x.state] ?? 3) - (STATE_ORDER[y.state] ?? 3) || x.start.localeCompare(y.start));
  return {
    season: String(season), week: Number(week), games, byes: byesOf(raw, games),
    live_games: games.filter((g) => g.state === "in").length,
    upcoming_games: games.filter((g) => g.state === "pre").length,
  };
}

// Which DFS slate a kickoff belongs to, from its Eastern start time
function slateOf(iso) {
  const d = new Date(iso);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", weekday: "short", hour: "numeric", hour12: false,
  }).formatToParts(d);
  const day = parts.find((p) => p.type === "weekday")?.value;
  const hour = Number(parts.find((p) => p.type === "hour")?.value);
  if (day === "Sun") {
    if (hour >= 12 && hour <= 15) return "early";
    if (hour >= 16 && hour <= 18) return "late";
  }
  return "island";
}

function espnSlates(games) {
  const early = new Set(), late = new Set(), islands = [];
  games.forEach((g) => {
    if (!g.start) return;
    const kind = slateOf(g.start);
    if (kind === "early") { early.add(g.away); early.add(g.home); }
    else if (kind === "late") { late.add(g.away); late.add(g.home); }
    else {
      const when = new Date(g.start).toLocaleString("en-US", {
        weekday: "short", hour: "numeric", minute: "2-digit" });
      islands.push({ key: `game:${g.away}-${g.home}`, label: `${when} · ${g.away} @ ${g.home}`,
                     teams: [g.away, g.home].sort(), start: g.start });
    }
  });
  islands.sort((a, b) => a.start.localeCompare(b.start));
  const out = [{ key: "all", label: "All games", teams: null }];
  const main = [...new Set([...early, ...late])].sort();
  if (main.length) out.push({ key: "main", label: "Main slate", teams: main });
  if (early.size) out.push({ key: "early", label: "Early only", teams: [...early].sort() });
  if (late.size) out.push({ key: "late", label: "Late only", teams: [...late].sort() });
  islands.forEach(({ start, ...rest }) => out.push(rest));
  return out;
}

const IN_GAME = new Set(["questionable", "doubtful", "out"]);

// Team colors for the play log. Several primaries (navy, black) vanish on the dark
// background, so a too-dark primary falls back to the team's alternate color, and
// whatever is chosen is lifted toward white until it reads.
function luminance(hex) {
  const n = parseInt(String(hex || "").replace("#", ""), 16);
  if (Number.isNaN(n)) return 0;
  return (0.2126 * (n >> 16 & 255) + 0.7152 * (n >> 8 & 255) + 0.0722 * (n & 255)) / 255;
}
function playColor(team) {
  const main = team?.color, alt = team?.alternateColor;
  const pick = luminance(main) < 0.22 && luminance(alt) > luminance(main) ? alt : main;
  if (!pick) return "";
  const lum = luminance(pick), MIN = 0.4;
  if (lum >= MIN) return `#${pick}`;
  const t = (MIN - lum) / (1 - lum), n = parseInt(pick, 16);
  const lift = (c) => Math.round(c + (255 - c) * t);
  return `rgb(${lift(n >> 16 & 255)},${lift(n >> 8 & 255)},${lift(n & 255)})`;
}

const BIG_PLAY_YDS = 20;
const NOT_FROM_SCRIMMAGE = /kickoff|punt|penalty|timeout|end |field goal|extra point/i;
// Interceptions are typed as such. A lost fumble is "RECOVERED by" in capitals — the
// play-by-play writes an own-team recovery in lower case. Text before a replay reversal
// describes the overturned call, so only what follows it counts.
function isTurnover(p) {
  const type = p.type?.text || "";
  if (/interception/i.test(type) || type === "Fumble Recovery (Opponent)") return true;
  const text = String(p.text || "").split("REVERSED.").pop();
  return /\bRECOVERED by\b/.test(text);
}

// Who made a TD / takeaway play, from ESPN's play text ("J.Allen pass ... to S.Diggs ... TOUCHDOWN",
// "INTERCEPTED by B.Washington", "RECOVERED by BUF-K.Elarms-Orr"): the first or second "I.Last" token by play kind
// "St." is part of a last name ("A.St. Brown"), not the end of a sentence
const NAME_TOK = "([A-Z][a-z]{0,3}\\.(?:St\\. )?[A-Za-z'’\\-]+)";
// "X reported in as eligible." / "X and Y reported in as eligible." name players who aren't in the play,
// and text before a replay reversal describes the overturned call
const ELIGIBLE = new RegExp(`(?:${NAME_TOK}(?:,\\s*|\\s+and\\s+)?)+\\s*reported in as eligible\\.`, "g");
const playText = (p) => String(p.text || "").split("REVERSED.").pop().replace(ELIGIBLE, "").trim();
function actorToken(p, turnover) {
  const text = playText(p);
  let m;
  if (turnover) {
    m = text.match(new RegExp("INTERCEPTED by " + NAME_TOK)) || text.match(new RegExp("RECOVERED by [A-Z]{2,3}-" + NAME_TOK));
  } else if (/\bpass\b/i.test(text)) {
    m = text.match(new RegExp(" to " + NAME_TOK));
  }
  m = m || text.match(new RegExp("^\\s*(?:\\([^)]*\\)\\s*)*" + NAME_TOK));
  return m ? m[1] : "";
}
const rosterKey = (first, last) => normName(`${String(first || "")[0] || ""}.${last || ""}`).replace(/\./g, "") ;

// Who did what on a play, for the Shouty announcer: passer and target, runner, the defender who took it
// away (or the returner), the player who lost a fumble, and the yards that matter (a TD's own distance,
// a pick-six's return). Names are tokens here; espnGameDetail turns them into full names.
const TOK = new RegExp(NAME_TOK);
const firstTok = (t) => (t.match(new RegExp("^\\s*(?:\\([^)]*\\)\\s*)*" + NAME_TOK)) || [])[1] || "";
function describePlay(p) {
  const text = playText(p);
  const type = p.type?.text || "";
  const yardsBefore = (s) => { const m = s.match(/for (-?\d+) yards?[^.]*$/); return m ? Number(m[1]) : null; };
  const tdAt = text.search(/TOUCHDOWN/);
  const tdYds = tdAt > 0 ? yardsBefore(text.slice(0, tdAt)) : null;
  const out = { kind: "other", qb: "", to: "", run: "", def: "", lost: "", yds: Number(p.statYardage) || 0 };
  // ESPN's scoring-summary wording turns up now and then: "Jaden Dugger 35 Yd Interception Return (Kick)"
  const sum = text.match(/^([A-Z][\w'’.\- ]+?) (\d+) Yd (Pass From|Run|Interception Return|Fumble Return|Kickoff Return|Punt Return)(?: ([A-Z][\w'’.\- ]+?))?(?: \(|$)/i);
  if (sum) {
    const how = sum[3].toLowerCase();
    out.yds = Number(sum[2]); out.full = true;
    if (how === "pass from") Object.assign(out, { kind: "pass", to: sum[1], qb: sum[4] || "" });
    else if (how === "run") Object.assign(out, { kind: "rush", run: sum[1] });
    else Object.assign(out, { kind: { "interception return": "int", "fumble return": "fumble", "kickoff return": "kr", "punt return": "pr" }[how], def: sum[1] });
    return out;
  }
  const intc = text.match(new RegExp("INTERCEPTED by " + NAME_TOK));
  const rec = text.match(new RegExp("RECOVERED by [A-Z]{2,3}-" + NAME_TOK));
  const toM = text.match(new RegExp("\\bpass\\b[^.]*? (?:to|intended for) " + NAME_TOK));
  if (intc) {
    Object.assign(out, { kind: "int", qb: firstTok(text), def: intc[1] });
  } else if (rec && /FUMBLES/.test(text)) {
    const before = text.slice(0, text.search(/FUMBLES/));
    const named = before.match(new RegExp(NAME_TOK + "\\s+$"));         // "J.Taylor FUMBLES (Aborted)"
    // on a kick the returner loses it, not the kicker the text starts with
    const back = /\bkicks\b|\bpunts\b/.test(before) && before.match(new RegExp("\\.\\s+" + NAME_TOK + " (?:for|to|pushed|ran|MUFFS)"));
    const lost = named ? named[1] : back ? back[1] : (toM && toM.index < before.length ? toM[1] : firstTok(text));
    Object.assign(out, { kind: "fumble", lost, def: rec[1], qb: /\bsacked\b|\bpass\b/.test(before) ? firstTok(text) : "" });
  } else if (/\bkicks\b|\bpunts\b/.test(text)) {
    const back = text.match(new RegExp("\\.\\s+" + NAME_TOK + " (?:for|to|pushed|ran)"));
    Object.assign(out, { kind: /\bpunts\b/.test(text) ? "pr" : "kr", def: back ? back[1] : "" });
  } else if (/\bpass\b/.test(text) && toM) {
    Object.assign(out, { kind: "pass", qb: firstTok(text), to: toM[1] });
  } else if (!NOT_FROM_SCRIMMAGE.test(type) && firstTok(text) && !/\bsacked\b|\bkneels\b|\bspiked\b|pass incomplete/.test(text)) {
    Object.assign(out, { kind: /\bscrambles\b/.test(text) ? "scramble" : "rush", run: firstTok(text) });
  }
  if (tdYds !== null) out.yds = tdYds;
  else if (out.kind === "int" && /TOUCHDOWN/.test(text)) out.yds = Number(p.statYardage) || 0;
  return out;
}

async function espnGameDetail(gameId, startIso) {
  const data = await espnJson(`${ESPN_SUM}?event=${gameId}`);
  const drives = data.drives || {};
  const all = [...(drives.previous || [])];
  if (drives.current) all.push(drives.current);

  const byId = {};
  all.forEach((d) => { if (d.team?.id && d.team?.abbreviation) byId[String(d.team.id)] = fixTeam(d.team.abbreviation); });
  const colors = {};
  ((data.header?.competitions || [{}])[0].competitors || []).forEach((c) => {
    if (c.team?.id && c.team?.abbreviation && !byId[String(c.team.id)]) byId[String(c.team.id)] = fixTeam(c.team.abbreviation);
    if (c.team?.id) colors[String(c.team.id)] = playColor(c.team);
  });

  // players in the box score, by team and "initial + last name" (the play text's form), with ESPN's headshot
  const roster = {};
  (data.boxscore?.players || []).forEach((t) => {
    const ab = fixTeam(t.team?.abbreviation);
    (t.statistics || []).forEach((st) => (st.athletes || []).forEach((x) => {
      const a = x.athlete || {};
      if (!a.id) return;
      roster[`${ab}|${rosterKey(a.firstName, a.lastName)}`] = { name: a.displayName, img: a.headshot?.href || "" };
    }));
  });
  const seen = new Set(), plays = [];
  all.forEach((d) => (d.plays || []).forEach((p) => {
    const id = p.id || JSON.stringify(p).slice(0, 40);
    if (seen.has(id)) return;
    seen.add(id); plays.push(p);
  }));
  const teamIds = ((data.header?.competitions || [{}])[0].competitors || []).map((c) => String(c.team?.id || ""));
  const lookup = (tok, team) => tok ? roster[`${team}|${rosterKey(tok[0], tok.slice(tok.indexOf(".") + 1))}`] : null;
  const log = plays.map((p) => {
    const offense = String(p.start?.team?.id || "");
    const turnover = isTurnover(p);
    const big = !turnover && Number(p.statYardage) >= BIG_PLAY_YDS && !NOT_FROM_SCRIMMAGE.test(p.type?.text || "");
    const desc = describePlay(p);
    // kick returns belong to the receiving team, like takeaways
    const ret = desc.kind === "kr" || desc.kind === "pr";
    const other = teamIds.find((t) => t && t !== offense) || "";
    const takeId = String(p.end?.team?.id && String(p.end.team.id) !== offense ? p.end.team.id : other);
    // a turnover belongs to the team that took the ball away
    const colorOf = turnover || ret ? takeId : offense;
    const td = !!p.scoringPlay && /touchdown/i.test(String(p.text || "").split("REVERSED.").pop());
    const actorTeam = turnover || (ret && td) ? (byId[takeId] || byId[offense] || "") : (byId[offense] || "");
    const tok = (td || turnover) ? (ret ? desc.def : actorToken(p, turnover)) : "";
    const who = lookup(tok, actorTeam);
    // the announcer's version, in full names where the box score has them
    const off = byId[offense] || "", dt = byId[takeId] || "";
    const person = (tok, team) => {
      if (!tok) return null;
      if (desc.full) return { name: tok, team };
      const hit = lookup(tok, team);
      return { name: hit ? hit.name : tok.slice(tok.indexOf(".") + 1), team };
    };
    const call = {
      kind: desc.kind, yds: desc.yds, off, dt: ret ? dt : (turnover ? dt : (byId[other] || "")),
      qb: person(desc.qb, off), to: person(desc.to, off), run: person(desc.run, off),
      lost: person(desc.lost, off), def: person(desc.def, dt),
    };
    return {
      id: String(p.id || ""), call,
      actor: who || null, atm: actorTeam,
      clock: p.clock?.displayValue || "", period: p.period?.number,
      text: p.text || "", team: byId[offense] || "",
      down: p.start?.shortDownDistanceText || "", spot: p.start?.possessionText || "",
      scoring: !!p.scoringPlay, turnover, big,
      td,
      wall: p.wallclock || "",
      color: colors[colorOf] || colors[offense] || "",
    };
  }).reverse();

  // only designations made after kickoff count as in-game injuries
  const kickoff = startIso ? new Date(startIso).getTime() : null;
  const injuries = {};
  (data.injuries || []).forEach((block) => (block.injuries || []).forEach((item) => {
    const status = String(item.status || "").toLowerCase();
    if (!IN_GAME.has(status)) return;
    if (String(item.details?.fantasyStatus?.description || "").toUpperCase() === "INACTIVE") return;
    if (!item.date || !kickoff || new Date(item.date).getTime() < kickoff) return;
    const name = item.athlete?.displayName;
    if (name) injuries[normName(name)] = { status: item.status, detail: (item.details?.type || "").trim() };
  }));
  return { plays: log, injuries };
}

// ESPN drops the line from the scoreboard at kickoff; the game summary keeps the closing one
async function espnSpread(gameId, home) {
  const data = await espnJson(`${ESPN_SUM}?event=${gameId}`);
  const pick = (data.pickcenter || [])[0] || {};
  return parseSpread(pick.details, home, pick.overUnder);
}

// must match core/loader.py _norm so names line up with the server's rows
function normName(n) {
  return String(n).toLowerCase().replace(/[.'\-]/g, "")
    .replace(/\b(jr|sr|ii|iii|iv)\b/g, "").replace(/\s+/g, " ").trim();
}
