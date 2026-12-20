// Guillotine: the default league's last four teams side by side, weeks 15-17, total points.
// Loaded after app.js and uses its helpers ($, api, esc, refreshPlan, saveView, restore).
let guData = null, guTimer = null, guTicket = 0, guLeft = {};   // guLeft: NFL team -> share of game left
let guWant = restore.tab === "guillotine" ? restore.week : null;    // null = latest week

const guActive = () => $("guillotine").classList.contains("active");

async function loadGuillotine() {
  const ticket = ++guTicket;
  if (guTimer) { clearTimeout(guTimer); guTimer = null; }
  try {
    const r = await api(`/api/guillotine${guWant ? `?week=${encodeURIComponent(guWant)}` : ""}`);
    const left = await guClock(r);
    if (ticket !== guTicket) return;
    guData = r;
    guLeft = left;
    $("guError").innerHTML = "";
    renderGuillotine();
    if (guActive()) saveView();
  } catch (err) {
    if (ticket !== guTicket) return;
    $("guError").innerHTML = `<div class="warn err">${esc(err.message)}</div>`;
  }
  setGuTimer();
}

// ESPN's game clock, only needed while a starter's game is under way
async function guClock(d) {
  const out = {};
  if (!d.projections || !d.teams.some((t) => t.playing)) return out;
  try {
    (await espnScoreboard(d.season, d.week)).games.forEach((g) => { out[g.away] = out[g.home] = g.left; });
  } catch { /* guRemaining falls back to the projection less points so far */ }
  return out;
}

// what a starter is still expected to score
function guRemaining(p) {
  if (p.status === "pre_game") return p.proj;
  if (p.status !== "in_game") return 0;              // final, bye or empty slot
  const left = guLeft[p.team];
  return left === undefined ? Math.max(p.proj - p.pts, 0) : p.proj * left;
}

function setGuTimer() {
  if (guTimer) { clearTimeout(guTimer); guTimer = null; }
  if (!$("guAuto").checked) { $("guAutoNote").textContent = ""; return; }
  let { ms, note } = refreshPlan(guData);
  // lineups change between weeks, so an open page keeps checking until the last week is over
  if (!ms && !guWant && guData && guData.week < 17) { ms = SLOW_MS; note = "checking for lineup changes every 5 min"; }
  $("guAutoNote").textContent = note;
  if (ms) guTimer = setTimeout(() => { if (guActive()) loadGuillotine(); }, ms);
}

function guPlayer(p) {
  if (!p.name) return `<div class="guplay empty-slot"><span class="guslot">${esc(p.slot)}</span><span class="guface"></span>
    <span class="guwho muted">Empty</span><span class="gupts muted">0.00</span></div>`;
  const slot = p.slot === "FLEX" ? "FLX" : p.slot;
  const yet = p.status === "pre_game";
  const dot = p.status === "in_game" ? '<span class="gdot in_game"></span>' : p.status === "complete" ? '<span class="gdot complete"></span>' : "";
  const line = p.line || (yet ? "Yet to play" : p.status ? "" : "No game");
  // live projection while there's still something to come; a finished score speaks for itself
  const proj = guData.projections && (yet || p.status === "in_game")
    ? `<span class="guproj" title="Live projection">${(p.pts + guRemaining(p)).toFixed(1)}</span>` : "";
  return `<div class="guplay ${yet ? "yet" : ""}">
    <span class="guslot">${esc(slot)}</span>
    <img class="guface" src="${esc(p.img)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
    <span class="guwho">
      <span class="guname" title="${esc(p.name)}">${dot}${esc(p.name)} <span class="muted">${esc(p.team)}</span></span>
      <span class="line" title="${esc(line)}">${esc(line)}</span>
    </span>
    <span class="guscore"><span class="gupts ${yet ? "muted" : "pts"}">${yet ? "–" : p.pts.toFixed(2)}</span>${proj}</span>
  </div>`;
}

function renderGuillotine() {
  const d = guData;
  const sel = $("guWeek");
  sel.innerHTML = d.weeks.map((w) => `<option value="${w}">${w}</option>`).join("");
  sel.value = d.week;

  const games = d.live_games ? ` · <b>${d.live_games}</b> game${d.live_games > 1 ? "s" : ""} in progress` : "";
  $("guMeta").innerHTML = `<span class="live-dot ${d.live_games ? "" : "stale"}"></span>` +
    `${esc(d.league)} · ${esc(d.season)} Week ${d.week}${games} · updated ${esc(d.updated_at)}`;

  const lead = d.teams.length ? d.teams[0].total : 0;
  const mine = myTeamFor(d.league_id);
  $("guBoard").innerHTML = d.teams.map((t) => {
    const back = lead - t.total;
    const rank = 1 + d.teams.filter((x) => x.total > t.total).length;
    const left = [t.playing ? `${t.playing} playing` : "", t.to_play ? `${t.to_play} to play` : ""].filter(Boolean).join(" · ");
    const weeks = d.weeks.filter((w) => w <= d.week).map((w) => `W${w} <b>${t.by_week[w].toFixed(2)}</b>`).join(" · ");
    // projection: points so far plus what's left, shown until every starter is done
    const more = d.projections && (t.playing || t.to_play) ? t.players.reduce((sum, p) => sum + guRemaining(p), 0) : null;
    const proj = (n) => more === null ? "" : `<span class="guproj" title="Live projection">Proj ${(n + more).toFixed(2)}</span>`;
    return `<div class="card guteam ${mine && mine === t.owner_id ? "mine" : ""}">
      <div class="guhead">
        <div class="guteamname" title="${esc(t.team)}">${lead > 0 ? `<span class="gurank">${rank}</span>` : ""}${esc(t.team)}</div>
        <div class="gutotals">
          <div><span class="gulabel">Week ${d.week}</span><span class="gunum">${t.week_pts.toFixed(2)}</span>${proj(t.week_pts)}</div>
          <div><span class="gulabel">Total</span><span class="gunum pts">${t.total.toFixed(2)}</span>${proj(t.total)}</div>
        </div>
        <div class="gusub">${[lead > 0 ? (back > 0.005 ? `${back.toFixed(2)} back` : "Leader") : "", left].filter(Boolean).join(" · ") || "&nbsp;"}</div>
        <div class="gusub">${weeks}</div>
      </div>
      ${t.players.map(guPlayer).join("") || `<div class="empty" style="padding:18px">No lineup set</div>`}
    </div>`;
  }).join("") || `<div class="empty">The four teams are set after week ${d.field_week}.</div>`;
}

$("guWeek").addEventListener("change", () => {
  const sel = $("guWeek");
  guWant = sel.selectedIndex < sel.options.length - 1 ? sel.value : null;
  loadGuillotine();
});
$("guRefresh").addEventListener("click", loadGuillotine);
$("guAuto").addEventListener("change", setGuTimer);
document.querySelector('.tab[data-tab="guillotine"]').addEventListener("click", loadGuillotine);
// app.js opened the tab named in the address before this file was wired up
if (guActive()) loadGuillotine();
