"""The Guillotine tab: the last four teams of the default league, weeks 15-17, total points.

The field is the four highest week 14 scorers. It is read from that week's matchups rather than
from current rosters, so it doesn't change when the commissioner empties a chopped roster.
Points are Sleeper's own, so they match the league's official scores. Projections are Sleeper's
pregame ones; the browser turns them into a live projection using ESPN's game clock.
"""
import time

from . import live, sleeper

FIELD_WEEK = 14
FIELD_SIZE = 4
WEEKS = (15, 16, 17)
SEASON_DONE = 18          # "current week" once the regular season is over
PROJ_TTL = 600            # pregame projections move slowly

_matchups = {}            # (league_id, week) -> (fetched_at, rows)
_projections = {}         # (season, week) -> (fetched_at, pid -> projected stats)


def _rows(league_id, week, current):
    ttl = live.STATS_TTL if week >= current else live.PAST_WEEK_TTL
    hit = _matchups.get((league_id, week))
    if hit and time.time() - hit[0] < ttl:
        return hit[1]
    try:
        rows = live._get(f"{live.BASE}/league/{league_id}/matchups/{week}") or []
    except Exception:
        if hit:
            return hit[1]
        raise
    _matchups[(league_id, week)] = (time.time(), rows)
    return rows


def _score(row):
    custom = row.get("custom_points")          # a commissioner override wins
    return float(custom if custom is not None else row.get("points") or 0)


def _projected_stats(season, week):
    hit = _projections.get((season, week))
    if hit and time.time() - hit[0] < PROJ_TTL:
        return hit[1]
    try:
        data = live._get(f"{live.BASE}/projections/nfl/regular/{season}/{week}") or {}
    except Exception:
        return hit[1] if hit else {}           # projections are a nicety
    _projections[(season, week)] = (time.time(), data)
    return data


def _projected_points(stats, settings):
    """A projected stat line under the league's own scoring settings."""
    return round(sum(float(mult) * float(stats.get(k) or 0) for k, mult in settings.items()), 2)


def _current_week(season):
    """The NFL week as seen from the league's season, which may be over."""
    st = live.get_state()
    if st["season"] != season:
        return SEASON_DONE if st["season"] > season else 0
    if st["season_type"] == "pre":
        return 0
    return st["week"] if st["season_type"] == "regular" else SEASON_DONE


def _player(pid, slot, pts, players, stats, status, projected, settings):
    if pid in ("", "0"):
        return {"slot": slot, "name": "", "pos": "", "team": "", "img": "", "pts": 0.0,
                "line": "", "status": "", "proj": 0.0}
    meta = players.get(pid) or {"name": pid, "pos": "", "team": ""}
    team = meta["team"] or (pid if meta["pos"] == "DST" else "")
    return {
        "slot": slot, "name": meta["name"], "pos": meta["pos"], "team": team,
        "img": (live.CDN_TEAM.format(team=pid.lower()) if meta["pos"] == "DST"
                else live.CDN_PLAYER.format(pid=pid)),
        "pts": round(float(pts or 0), 2),
        "line": live._statline(stats.get(pid) or {}, meta["pos"]),
        "status": status.get(team.upper(), ""),
        "proj": _projected_points(projected.get(pid) or {}, settings),
    }


def board(week=None):
    league_id = sleeper.default_ids()[0]
    if not league_id:
        raise ValueError("No league is configured.")
    lg = sleeper.league(league_id)
    if not lg:
        raise RuntimeError("Could not load the league")
    season = str(lg["season"])
    current = _current_week(season)
    latest = max(WEEKS[0], min(current, WEEKS[-1]))
    weeks = [w for w in WEEKS if w <= latest]
    week = week if week in weeks else latest

    out = {"league": lg.get("name") or "League", "league_id": league_id, "season": season,
           "weeks": weeks, "week": week, "field_week": FIELD_WEEK, "teams": [],
           "live_games": 0, "upcoming_games": 0, "started": False, "field_final": False,
           "updated_at": live.now_str()}

    scored = [r for r in _rows(league_id, FIELD_WEEK, current) if _score(r) > 0]
    field = [r["roster_id"] for r in sorted(scored, key=_score, reverse=True)[:FIELD_SIZE]]
    if current < FIELD_WEEK or not field:
        return out

    field_games = live.week_games(season, FIELD_WEEK)
    out["field_final"] = current > FIELD_WEEK or (
        bool(field_games) and all(g.get("status") == "complete" for g in field_games))

    games = live.week_games(season, week)
    status = live.team_game_status(games)
    out["live_games"] = sum(1 for g in games if g.get("status") == "in_game")
    out["upcoming_games"] = sum(1 for g in games if g.get("status") == "pre_game")
    out["started"] = any(g.get("status") in ("in_game", "complete") for g in games)

    players = live.get_players()
    try:
        stats = live.get_stats(season, week)
    except Exception:
        stats = {}                              # stat lines are a nicety
    projected = _projected_stats(season, week)
    settings = lg.get("scoring_settings") or {}
    out["projections"] = bool(projected)
    slots = [s for s in lg.get("roster_positions") or [] if s not in ("BN", "IR", "TAXI")]
    info = sleeper.roster_owners(league_id)
    by_week = {w: {r["roster_id"]: r for r in _rows(league_id, w, current)} for w in weeks}

    for rid in field:
        scores = {w: round(_score(by_week[w].get(rid, {})), 2) for w in weeks}
        row = by_week[week].get(rid, {})
        starters = row.get("starters") or []
        points = row.get("starters_points") or []
        lineup = [_player(str(pid), slots[i] if i < len(slots) else "", points[i] if i < len(points) else 0,
                          players, stats, status, projected, settings)
                  for i, pid in enumerate(starters)]
        owner_id, name = info.get(rid, ("", f"Team {rid}"))
        out["teams"].append({
            "owner_id": owner_id, "team": name, "players": lineup,
            "week_pts": scores[week], "by_week": scores,
            "total": round(sum(v for w, v in scores.items() if w <= week), 2),
            "to_play": sum(1 for p in lineup if p["status"] == "pre_game"),
            "playing": sum(1 for p in lineup if p["status"] == "in_game"),
        })
    out["teams"].sort(key=lambda t: (-t["total"], -t["week_pts"], t["team"].lower()))
    return out
