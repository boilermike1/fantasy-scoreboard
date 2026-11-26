// Shouty: a yelling announcer for the Live tab's big plays ("TOUCHDOWN! CINCINNATI BENGALS! JOE BURROW!
// 41 YARD TOUCHDOWN PASS TO! JA'MARR CHASE!"). Inspired by the old MyFantasyLeague desktop app's announcer, with an original voice:
// recorded stingers from web/shouty/ (see docs/shouty-voice-script.md) when they exist, the browser's own
// speech for everything else, and sound effects made here with Web Audio. Settings live in this browser
// only. Loaded after app.js and uses its helpers (prefGet, prefSet, $, esc, api, myLeagues, myTeamFor).

const SH_KINDS = [["td", "Touchdowns"], ["to", "Turnovers (interceptions, lost fumbles)"], ["big", "20+ yard plays"]];
const SH_WHOSE = [["all", "Every game"], ["league", "Players rostered in my league"], ["mine", "Only my team"]];
const SH_HYPE = [null, { rate: 1.0, pitch: 1.0 }, { rate: 1.12, pitch: 1.3 }, { rate: 1.25, pitch: 1.6 }];
const SH_RECENT_MS = 20 * 60 * 1000;   // only plays this fresh are announced
const SH_FIRST_MS = 3 * 60 * 1000;     // a game seen for the first time announces only its last few minutes
const SH_QUEUE_MAX = 8;

const shoutyOn = () => !!prefGet("shouty.on", false);
const shPref = {
  kinds: () => ({ td: true, to: true, big: true, ...(prefGet("shouty.kinds", {}) || {}) }),
  whose: () => prefGet("shouty.whose", "all"),
  league: () => {
    const lid = prefGet("shouty.league", "");
    const all = myLeagues();
    return all.some((l) => l.league_id === lid) ? lid : (all[0] ? all[0].league_id : "");
  },
  volume: () => Number(prefGet("shouty.volume", 0.9)),
  hype: () => Math.min(3, Math.max(1, Number(prefGet("shouty.hype", 2)) || 2)),
  voice: () => prefGet("shouty.voice", ""),
};

// ------------------------------------------------------------------ audio ----
let shCtx = null, shOut = null, shUnlocked = false;
function shAudio() {
  if (!shCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    shCtx = new AC();
    shOut = shCtx.createGain();
    shOut.connect(shCtx.destination);
  }
  shOut.gain.value = shPref.volume();
  return shCtx;
}
// Browsers play nothing until the visitor clicks something on the page; any click does.
function shUnlock() {
  const ctx = shAudio();
  if (ctx && ctx.state === "suspended") ctx.resume();
  if (!shUnlocked && window.speechSynthesis) {
    const u = new SpeechSynthesisUtterance(" ");
    u.volume = 0;
    speechSynthesis.speak(u);
  }
  shUnlocked = true;
  shNote();
}
document.addEventListener("pointerdown", () => { if (shoutyOn() && !shUnlocked) shUnlock(); }, true);
document.addEventListener("keydown", () => { if (shoutyOn() && !shUnlocked) shUnlock(); }, true);

const shWait = (ms) => new Promise((r) => setTimeout(r, ms));

function shNoise(ctx, secs) {
  const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * secs), ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}
// a stadium crowd: noise through two vocal-range bands, swelling and fading, with a little waver
function shCrowd(secs = 3.2, level = 0.35) {
  const ctx = shAudio(); if (!ctx) return;
  const t = ctx.currentTime, src = ctx.createBufferSource();
  src.buffer = shNoise(ctx, secs);
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t);
  env.gain.exponentialRampToValueAtTime(level, t + 0.5);
  env.gain.setValueAtTime(level, t + secs * 0.55);
  env.gain.exponentialRampToValueAtTime(0.0001, t + secs);
  const lfo = ctx.createOscillator(), lfoAmt = ctx.createGain();
  lfo.frequency.value = 3.1; lfoAmt.gain.value = level * 0.25;
  lfo.connect(lfoAmt); lfoAmt.connect(env.gain);
  [[520, 0.8], [1250, 1.1]].forEach(([f, q]) => {
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass"; bp.frequency.value = f; bp.Q.value = q;
    src.connect(bp); bp.connect(env);
  });
  env.connect(shOut);
  src.start(t); lfo.start(t); src.stop(t + secs); lfo.stop(t + secs);
}
// an air horn: two blasts of detuned sawtooths, a touch of pitch droop
function shHorn() {
  const ctx = shAudio(); if (!ctx) return Promise.resolve();
  const t0 = ctx.currentTime + 0.02;
  [[0, 0.32], [0.42, 0.75]].forEach(([s, len]) => {
    const env = ctx.createGain(), lp = ctx.createBiquadFilter();
    lp.type = "lowpass"; lp.frequency.value = 2600;
    env.gain.setValueAtTime(0.0001, t0 + s);
    env.gain.exponentialRampToValueAtTime(0.22, t0 + s + 0.03);
    env.gain.setValueAtTime(0.22, t0 + s + len - 0.06);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + s + len);
    [466, 470, 587, 933].forEach((f) => {
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(f, t0 + s);
      o.frequency.linearRampToValueAtTime(f * 0.97, t0 + s + len);
      o.connect(lp); o.start(t0 + s); o.stop(t0 + s + len);
    });
    lp.connect(env); env.connect(shOut);
  });
  return shWait(1250);
}
// the sad trombone, for when it's your guy who coughed it up
function shTrombone() {
  const ctx = shAudio(); if (!ctx) return Promise.resolve();
  const t0 = ctx.currentTime + 0.02;
  const notes = [[293.7, 0.45], [277.2, 0.45], [261.6, 0.45], [246.9, 1.3]];
  let s = 0;
  notes.forEach(([f, len], i) => {
    const o = ctx.createOscillator(), env = ctx.createGain(), lp = ctx.createBiquadFilter();
    o.type = "sawtooth"; o.frequency.value = f;
    lp.type = "lowpass"; lp.frequency.value = 900;
    if (i === notes.length - 1) {
      const vib = ctx.createOscillator(), amt = ctx.createGain();
      vib.frequency.value = 5.5; amt.gain.value = 6;
      vib.connect(amt); amt.connect(o.frequency); vib.start(t0 + s); vib.stop(t0 + s + len);
    }
    env.gain.setValueAtTime(0.0001, t0 + s);
    env.gain.exponentialRampToValueAtTime(0.2, t0 + s + 0.05);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + s + len);
    o.connect(lp); lp.connect(env); env.connect(shOut);
    o.start(t0 + s); o.stop(t0 + s + len);
    s += len + 0.05;
  });
  return shWait(s * 1000);
}

// ------------------------------------------------------------------ clips ----
// /api/shouty/clips lists every line in web/shouty/clips.json, with `file` set only when that
// recording is in web/shouty/. A line with no recording is shouted by the browser's voice instead.
let shClips = null, shClipsAt = 0;
async function shLoadClips() {
  if (shClips && Date.now() - shClipsAt < 10 * 60 * 1000) return shClips;
  let man = {};
  try { man = (await api("/api/shouty/clips")).clips || {}; } catch { /* no manifest: speech only */ }
  const ctx = shAudio(), out = {};
  await Promise.all(Object.entries(man).map(async ([cat, lines]) => {
    out[cat] = await Promise.all(lines.map(async (x) => {
      if (!x.file || !ctx) return { line: x.line };
      try {
        const r = await fetch(`/static/shouty/${encodeURIComponent(x.file)}`);
        const buf = await ctx.decodeAudioData(await r.arrayBuffer());
        return { line: x.line, buf };
      } catch { return { line: x.line }; }
    }));
  }));
  shClips = out; shClipsAt = Date.now();
  return out;
}
const shLast = {};
function shPick(cat) {
  const list = (shClips && shClips[cat]) || [];
  if (!list.length) return null;
  // never the same line twice running
  let i = Math.floor(Math.random() * list.length);
  if (list.length > 1 && i === shLast[cat]) i = (i + 1) % list.length;
  shLast[cat] = i;
  return list[i];
}
function shPlayBuf(buf) {
  const ctx = shAudio();
  if (!ctx || !buf) return Promise.resolve();
  return new Promise((res) => {
    const src = ctx.createBufferSource();
    src.buffer = buf; src.connect(shOut);
    src.onended = res;
    src.start();
    setTimeout(res, buf.duration * 1000 + 500);
  });
}

// ----------------------------------------------------------------- speech ----
function shVoices() {
  if (!window.speechSynthesis) return [];
  return speechSynthesis.getVoices().filter((v) => /^en/i.test(v.lang));
}
const SH_VOICE_ORDER = [/Google US English/, /^Fred\b/, /^Daniel\b/, /^Alex\b/, /^Aaron\b/, /Microsoft (Guy|Davis|David)/, /^Samantha\b/];
function shVoice() {
  const all = shVoices(), want = shPref.voice();
  if (want) { const v = all.find((x) => x.name === want); if (v) return v; }
  for (const re of SH_VOICE_ORDER) { const v = all.find((x) => re.test(x.name)); if (v) return v; }
  return all.find((x) => /en-US/i.test(x.lang)) || all[0] || null;
}
// One burst of the call. Each segment is its own utterance so the gaps between them land
// where the cadence wants them; a name gets a little extra lift.
function shSay(text, lift = 0) {
  if (!window.speechSynthesis || !text) return Promise.resolve();
  return new Promise((res) => {
    const h = SH_HYPE[shPref.hype()];
    const u = new SpeechSynthesisUtterance(text);
    const v = shVoice();
    if (v) { u.voice = v; u.lang = v.lang; }
    u.rate = h.rate; u.pitch = Math.min(2, h.pitch + lift); u.volume = Math.min(1, shPref.volume());
    let done = false;
    const fin = () => { if (!done) { done = true; res(); } };
    u.onend = fin; u.onerror = fin;
    setTimeout(fin, 1800 + text.length * 110);    // some browsers never fire onend
    speechSynthesis.speak(u);
  });
}

// ------------------------------------------------------------------ calls ----
const SH_TEAMS = {
  ARI: "Arizona Cardinals", ATL: "Atlanta Falcons", BAL: "Baltimore Ravens", BUF: "Buffalo Bills",
  CAR: "Carolina Panthers", CHI: "Chicago Bears", CIN: "Cincinnati Bengals", CLE: "Cleveland Browns",
  DAL: "Dallas Cowboys", DEN: "Denver Broncos", DET: "Detroit Lions", GB: "Green Bay Packers",
  HOU: "Houston Texans", IND: "Indianapolis Colts", JAX: "Jacksonville Jaguars", KC: "Kansas City Chiefs",
  LAC: "Los Angeles Chargers", LAR: "Los Angeles Rams", LV: "Las Vegas Raiders", MIA: "Miami Dolphins",
  MIN: "Minnesota Vikings", NE: "New England Patriots", NO: "New Orleans Saints", NYG: "New York Giants",
  NYJ: "New York Jets", PHI: "Philadelphia Eagles", PIT: "Pittsburgh Steelers", SEA: "Seattle Seahawks",
  SF: "San Francisco 49ers", TB: "Tampa Bay Buccaneers", TEN: "Tennessee Titans", WAS: "Washington Commanders",
  WSH: "Washington Commanders", JAC: "Jacksonville Jaguars", LA: "Los Angeles Rams",
};
const shTeam = (ab) => SH_TEAMS[String(ab || "").toUpperCase()] || ab || "";
const shName = (p) => (p && p.name) || "";
const shYds = (y, what) => (y > 0 ? `${y} yard ${what}` : what);

// A play's call: what kind it is, the opener ("Touchdown!"), the team it's good news for, then the
// segments shouted in order: "TOUCHDOWN! CINCINNATI BENGALS! JOE BURROW! 41 YARD TOUCHDOWN PASS TO! JA'MARR CHASE!"
function shCall(play) {
  const c = play.call || {};
  const kind = play.td ? "td" : play.turnover ? "to" : "big";
  const y = c.yds || 0;
  // defensive scores, takeaways and returns are the defense's team; everything else the offense's
  const defense = play.turnover || ["int", "fumble", "kr", "pr"].includes(c.kind);
  const team = shTeam(defense ? (c.dt || (c.def && c.def.team)) : (c.off || play.team)) || shTeam(play.atm);
  let segs = [], before = "big", fx = "crowd";
  if (kind === "td") {
    fx = "horn";
    before = "td";
    if (c.kind === "pass" && c.qb && c.to) segs = [`${shName(c.qb)}!`, `${shYds(y, "touchdown pass")} to!`, `${shName(c.to)}!`];
    else if (c.kind === "pass" && c.to) segs = [`${shName(c.to)}!`, `${shYds(y, "touchdown catch")}!`];
    else if (c.kind === "rush" && c.run) segs = [`${shName(c.run)}!`, `${shYds(y, "touchdown run")}!`];
    else if (c.kind === "scramble" && c.run) segs = [`${shName(c.run)}!`, `${shYds(y, "touchdown scramble")}!`];
    else if (c.kind === "int" && c.def) {
      segs = [`${shName(c.def)}!`, `${shYds(y, "pick six")}!`, ...(c.qb ? ["off of!", `${shName(c.qb)}!`] : [])];
    } else if (c.kind === "fumble" && c.def) segs = [`${shName(c.def)}!`, y > 0 ? `${y} yard fumble return touchdown!` : "scoops it up! touchdown!"];
    else if ((c.kind === "kr" || c.kind === "pr") && c.def) segs = [`${shName(c.def)}!`, `${shYds(y, c.kind === "kr" ? "kickoff return" : "punt return")} touchdown!`];
    else segs = [];
  } else if (kind === "to") {
    if (c.kind === "int") {
      before = "int";
      segs = c.def ? [`${shName(c.def)}!`, ...(c.qb ? ["picks off!", `${shName(c.qb)}!`] : [])] : [];
    } else {
      before = "fumble";
      segs = c.def && c.lost ? [`${shName(c.def)}!`, "takes it away from!", `${shName(c.lost)}!`]
        : c.lost ? [`${shName(c.lost)}!`, "coughs it up!"] : [];
    }
  } else {
    if (c.kind === "pass" && c.qb && c.to) segs = [`${shName(c.qb)}!`, `${shYds(y, "pass")} to!`, `${shName(c.to)}!`];
    else if (c.kind === "scramble" && c.run) segs = [`${shName(c.run)}!`, `${shYds(y, "scramble")}!`];
    else if (c.run) segs = [`${shName(c.run)}!`, `${shYds(y, "run")}!`];
    else segs = [`${y} yards!`];
  }
  if (team) segs.unshift(`${team}!`);
  return { kind, segs, before, fx, team };
}

// ----------------------------------------------------- league rosters ----
// player name + NFL team -> fantasy team, from /api/sleeper/rostered (kept 10 minutes)
let shRoster = { key: "", at: 0, byKey: {}, byName: {}, dst: {} };
async function shLoadRoster() {
  const lid = shPref.league();
  if (!lid) return null;
  const team = myTeamFor(lid);
  const key = `${lid}|${team}`;
  if (shRoster.key === key && Date.now() - shRoster.at < 10 * 60 * 1000) return shRoster;
  try {
    const r = await api(`/api/sleeper/rostered?league_id=${encodeURIComponent(lid)}&my_team=${encodeURIComponent(team)}`);
    const byKey = {}, byName = {}, dst = {};
    (r.players || []).forEach((p) => {
      const o = { owner: p.owner, mine: !!p.mine };
      if (p.pos === "DST") { dst[p.team] = o; return; }
      const n = normName(p.name);
      byKey[`${n}|${p.team}`] = o;
      byName[n] = byName[n] === undefined ? o : null;     // null when two players share the name
    });
    shRoster = { key, at: Date.now(), byKey, byName, dst };
  } catch { /* Sleeper unreachable: keep what we had */ }
  return shRoster.key === key ? shRoster : null;
}
function shOwner(person, roster) {
  if (!person || !roster) return null;
  const n = normName(person.name);
  return roster.byKey[`${n}|${person.team}`] || roster.byName[n] || null;
}
// who in the league this play is good news for, and bad news for
function shStakes(play, roster) {
  const c = play.call || {}, good = [], bad = [];
  if (!roster) return { good, bad };
  const add = (list, o) => { if (o && !list.some((x) => x.owner === o.owner)) list.push(o); };
  const defense = play.turnover || ["int", "fumble", "kr", "pr"].includes(c.kind);
  if (defense) {
    add(good, shOwner(c.def, roster));
    add(good, c.dt ? roster.dst[c.dt] : null);
    if (play.turnover) { add(bad, shOwner(c.kind === "int" ? c.qb : c.lost, roster)); }
  } else {
    add(good, shOwner(c.to || c.run, roster));
    add(good, shOwner(c.qb, roster));
  }
  return { good, bad: bad.filter((b) => !good.some((g) => g.owner === b.owner)) };
}
function shWanted(play, stakes) {
  const kinds = shPref.kinds(), kind = play.td ? "td" : play.turnover ? "to" : "big";
  if (!kinds[kind]) return false;
  const whose = shPref.whose();
  if (whose === "all") return true;
  const all = [...stakes.good, ...stakes.bad];
  return whose === "mine" ? all.some((o) => o.mine) : all.length > 0;
}

// ------------------------------------------------------------------ queue ----
const shQueue = [];
let shBusy = false;
function shEnqueue(play, stakes) {
  if (shQueue.length >= SH_QUEUE_MAX) shQueue.shift();
  shQueue.push({ play, stakes });
  shRun();
}
async function shRun() {
  if (shBusy) return;
  shBusy = true;
  try {
    while (shQueue.length) {
      const { play, stakes } = shQueue.shift();
      await shAnnounce(play, stakes);
      await shWait(700);
    }
  } finally { shBusy = false; shToast(null); }
}
async function shStinger(cat) {
  const clip = shPick(cat);
  if (!clip) return;
  if (clip.buf) await shPlayBuf(clip.buf);
  else await shSay(clip.line, 0.15);
}
async function shAnnounce(play, stakes = { good: [], bad: [] }) {
  await shLoadClips();
  const call = shCall(play);
  const opener = shPick(call.before);
  shToast([opener ? opener.line : "", ...call.segs].join(" ").trim(), call.kind);
  if (call.fx === "horn") { shCrowd(4.2, 0.3); await shHorn(); }
  else shCrowd(3.2, 0.28);
  if (opener) { if (opener.buf) await shPlayBuf(opener.buf); else await shSay(opener.line, 0.15); await shWait(70); }
  for (let i = 0; i < call.segs.length; i++) {
    const s = call.segs[i];
    const isName = !/^(\d+ yard|touchdown|picks off|off of|takes it|coughs|scoops|pick six)/i.test(s);
    await shSay(s, isName ? 0.12 : 0);
    await shWait(70);
  }
  // your own fantasy player: a cheer when he scores, a groan and a sad trombone when he gives it away
  if (stakes.good.some((o) => o.mine)) await shStinger("yours");
  if (stakes.bad.some((o) => o.mine)) { await shStinger("ouch"); await shTrombone(); }
}

// a banner on the Live tab with the call in capitals while it's being shouted
function shToast(text, kind) {
  let el = $("shoutyToast");
  if (!text) { if (el) el.classList.remove("show"); return; }
  if (!el) {
    el = document.createElement("div");
    el.id = "shoutyToast";
    el.setAttribute("role", "status");
    document.body.appendChild(el);
  }
  el.className = `show ${kind || ""}`;
  el.textContent = `📣 ${text.toUpperCase()}`;
}

// --------------------------------------------------- hearing new plays ----
// Called with the Big plays list after every Live refresh. Plays already heard are skipped; so is
// anything older than SH_RECENT_MS (a past week, a slate just switched to), and a game seen for the
// first time only gets its last few minutes, so opening the page mid-Sunday doesn't replay the day.
const shHeard = new Map();   // game id -> Set of play ids
async function shoutyHear(plays) {
  if (!shoutyOn() || !plays) return;
  const now = Date.now(), fresh = [];
  [...plays].reverse().forEach((p) => {          // the list is newest first
    const gid = p.gid || p.game, id = p.id || `${p.period}|${p.clock}|${p.text}`;
    const when = Date.parse(p.wall) || 0;
    let set = shHeard.get(gid);
    if (!set) {
      set = new Set();
      shHeard.set(gid, set);
      plays.filter((x) => (x.gid || x.game) === gid && now - (Date.parse(x.wall) || 0) > SH_FIRST_MS)
        .forEach((x) => set.add(x.id || `${x.period}|${x.clock}|${x.text}`));
    }
    if (set.has(id)) return;
    set.add(id);
    if (when && now - when <= SH_RECENT_MS) fresh.push(p);
  });
  if (!fresh.length) return;
  const roster = await shLoadRoster();
  fresh.forEach((p) => {
    const stakes = shStakes(p, roster);
    if (shWanted(p, stakes)) shEnqueue(p, stakes);
  });
}
// replay one play from the Big plays card, whatever the filters say
async function shoutyReplay(play) {
  shUnlock();
  const roster = await shLoadRoster();
  shEnqueue(play, shStakes(play, roster));
}

const SH_SAMPLES = [
  { td: true, call: { kind: "pass", yds: 41, off: "CIN", qb: { name: "Joe Burrow", team: "CIN" }, to: { name: "Ja'Marr Chase", team: "CIN" } } },
  { turnover: true, call: { kind: "int", yds: 0, qb: { name: "Patrick Mahomes", team: "KC" }, def: { name: "Kyle Hamilton", team: "BAL" }, dt: "BAL" } },
  { big: true, call: { kind: "rush", yds: 35, off: "BAL", run: { name: "Derrick Henry", team: "BAL" } } },
  { td: true, call: { kind: "int", yds: 67, qb: { name: "Baker Mayfield", team: "TB" }, def: { name: "Jaylon Johnson", team: "CHI" }, dt: "CHI" } },
];
let shSample = 0;
function shoutyTest() {
  shUnlock();
  const play = SH_SAMPLES[shSample++ % SH_SAMPLES.length];
  shEnqueue(play, { good: [], bad: [] });
}

// ------------------------------------------------------------- settings ----
function shNote() {
  const el = $("shoutyNote");
  if (!el) return;
  if (!shoutyOn()) { el.textContent = "Off."; el.className = "status muted"; return; }
  const n = Object.values(shClips || {}).flat();
  const rec = n.filter((x) => x.buf).length;
  const clips = n.length ? `${rec} of ${n.length} voice clips recorded${rec < n.length ? "; the browser's voice yells the rest" : ""}.` : "";
  const unlock = shUnlocked ? "" : " Click anywhere on the page once so the browser lets it play sound.";
  el.textContent = `On. It calls new plays while the Live tab is open. ${clips}${unlock}`;
  el.className = "status ok";
}

function renderShoutySettings() {
  const box = $("setShouty");
  if (!box) return;
  const kinds = shPref.kinds(), whose = shPref.whose(), leagues = myLeagues(), lid = shPref.league();
  const voices = shVoices(), cur = shVoice();
  box.innerHTML = `
    <div class="inline">
      <label class="check"><input type="checkbox" id="shOn" ${shoutyOn() ? "checked" : ""}> Turn on Shouty</label>
      <button id="shTest" class="small">Test</button>
    </div>
    <div id="shoutyNote" class="status muted"></div>
    <div class="shgrid">
      <div><div class="shlabel">Announce</div>
        ${SH_KINDS.map(([k, label]) => `<label class="check"><input type="checkbox" data-shkind="${k}" ${kinds[k] ? "checked" : ""}> ${label}</label>`).join("")}
      </div>
      <div><div class="shlabel">Whose plays</div>
        ${SH_WHOSE.map(([k, label]) => `<label class="check"><input type="radio" name="shWhose" value="${k}" ${whose === k ? "checked" : ""} ${k !== "all" && !leagues.length ? "disabled" : ""}> ${label}</label>`).join("")}
        ${leagues.length ? `<label class="inlinelabel">League
            <select id="shLeague">${leagues.map((l) => `<option value="${esc(l.league_id)}" ${l.league_id === lid ? "selected" : ""}>${esc(l.name)}</option>`).join("")}</select></label>`
          : `<p class="hint2">Add a Sleeper league above to announce only your league's players or your own team.</p>`}
      </div>
      <div><div class="shlabel">Voice</div>
        <label class="inlinelabel">Voice
          <select id="shVoice">${voices.length ? voices.map((v) => `<option value="${esc(v.name)}" ${cur && v.name === cur.name ? "selected" : ""}>${esc(v.name)} (${esc(v.lang)})</option>`).join("") : `<option value="">Browser default</option>`}</select></label>
        <label class="inlinelabel">Hype <input type="range" id="shHype" min="1" max="3" step="1" value="${shPref.hype()}"></label>
        <label class="inlinelabel">Volume <input type="range" id="shVol" min="0" max="1" step="0.05" value="${shPref.volume()}"></label>
      </div>
    </div>`;

  $("shOn").addEventListener("change", (e) => shoutySet(e.target.checked));
  $("shTest").addEventListener("click", shoutyTest);
  box.querySelectorAll("[data-shkind]").forEach((cb) => cb.addEventListener("change", () => {
    const k = shPref.kinds(); k[cb.dataset.shkind] = cb.checked; prefSet("shouty.kinds", k);
  }));
  box.querySelectorAll('input[name="shWhose"]').forEach((r) => r.addEventListener("change", () => prefSet("shouty.whose", r.value)));
  if ($("shLeague")) $("shLeague").addEventListener("change", (e) => prefSet("shouty.league", e.target.value));
  $("shVoice").addEventListener("change", (e) => prefSet("shouty.voice", e.target.value));
  $("shHype").addEventListener("change", (e) => prefSet("shouty.hype", Number(e.target.value)));
  $("shVol").addEventListener("input", (e) => { prefSet("shouty.volume", Number(e.target.value)); shAudio(); });
  if (shoutyOn()) shLoadClips().then(shNote); else shNote();
}
if (window.speechSynthesis) speechSynthesis.addEventListener?.("voiceschanged", () => { if ($("setShouty")) renderShoutySettings(); });

// turned on or off, from Settings or the Live tab's pill
async function shoutySet(on) {
  prefSet("shouty.on", !!on);
  if (on) { shUnlock(); shLoadClips().then(shNote); }
  else { shQueue.length = 0; if (window.speechSynthesis) speechSynthesis.cancel(); shToast(null); }
  if ($("shOn")) $("shOn").checked = !!on;
  shNote();
  if (typeof onShoutyChange === "function") await onShoutyChange();
}
