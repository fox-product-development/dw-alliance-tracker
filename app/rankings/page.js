import Link from "next/link";
import { query } from "../../lib/db";
import { windowBounds, iso, pretty } from "../../lib/window";
import PlayerName from "./PlayerName";

export const dynamic = "force-dynamic";

const PRESETS = [28, 56, 84];

function convertVs(avg, settings) {
  const floor = settings.vs_floor;
  const cap = settings.vs_cap;
  const exp = settings.vs_curve_exponent;

  if (avg >= floor) {
    return 0.5 + (0.5 * (Math.min(avg, cap) - floor)) / (cap - floor);
  }
  return 0.5 * Math.pow(avg / floor, exp);
}

function convert(measure, entry, settings) {
  const avg = entry.avg;

  if (measure === "vs") return convertVs(avg, settings);
  if (measure === "contribution")
    return Math.min(avg, settings.contribution_cap) / settings.contribution_cap;
  return avg;
}

function bandColour(score) {
  if (score >= 9) return "#80ff90";
  if (score >= 7) return "#30d4a0";
  if (score >= 5) return "#ffd060";
  if (score >= 3) return "#ff9060";
  return "#ff7060";
}

const WEIGHT_KEYS = {
  vs: "weight_vs",
  poll_response: "weight_poll",
  frankie: "weight_frankie",
  zombies: "weight_zombies",
  war: "weight_war",
  black_gold: "weight_black_gold",
  kill_event: "weight_kill_event",
  contribution: "weight_contribution",
};

export default async function RankingsPage({ searchParams }) {
  const params = await searchParams;
  const days = PRESETS.includes(Number(params?.days))
    ? Number(params.days)
    : 28;

  const { start, end } = windowBounds(days);

  const settingRows = await query(
    "SELECT key, value, text_value FROM settings",
  );
  const settings = {};
  for (const r of settingRows) {
    settings[r.key] = Number(r.value);
  }

  const players = await query(
    "SELECT id, name FROM players WHERE status = 'active' ORDER BY name ASC",
  );
  const rows = await query(
    `SELECT s.player_id, s.measure, s.value, e.event_date
     FROM scores s
     JOIN events e ON e.id = s.event_id
     WHERE e.event_date >= $1 AND e.event_date <= $2
     ORDER BY e.event_date ASC, e.id ASC`,
    [iso(start), iso(end)],
  );

  // Car CP is a property of the player rather than activity in the
  // period, so it is the last known entry from any date, not the window.
  const carRows = await query(
    `SELECT DISTINCT ON (s.player_id) s.player_id, s.value
     FROM scores s
     JOIN events e ON e.id = s.event_id
     WHERE s.measure = 'car_cp'
     ORDER BY s.player_id, e.event_date DESC, e.id DESC`,
  );

  const latestCar = new Map();
  for (const r of carRows) latestCar.set(r.player_id, Number(r.value));

  const byPlayer = new Map();
  for (const r of rows) {
    if (!byPlayer.has(r.player_id)) byPlayer.set(r.player_id, {});
    const m = byPlayer.get(r.player_id);
    if (!m[r.measure]) m[r.measure] = [];
    m[r.measure].push(Number(r.value));
  }

  const ranked = players.map((p) => {
    const measures = byPlayer.get(p.id) || {};
    const car = latestCar.has(p.id) ? latestCar.get(p.id) : null;

    let weighted = 0;
    let activeWeight = 0;
    const detail = {};

    for (const [measure, values] of Object.entries(measures)) {
      if (measure === "car_cp") continue;

      const sum = values.reduce((a, b) => a + b, 0);
      const entry = {
        avg: sum / values.length,
        latest: values[values.length - 1],
        count: values.length,
        sum,
      };

      // Every measure is shown. Only weighted measures count to the score.
      detail[measure] = entry;

      const weight = settings[WEIGHT_KEYS[measure]];
      if (!weight) continue;

      weighted += convert(measure, entry, settings) * weight;
      activeWeight += weight;
    }

    const score = activeWeight > 0 ? (weighted / activeWeight) * 10 : null;
    const hasData = Object.keys(detail).length > 0 || car !== null;

    return { ...p, score, detail, car, hasData };
  });

  ranked.sort((a, b) => {
    if (a.score === null && b.score === null) return 0;
    if (a.score === null) return 1;
    if (b.score === null) return -1;
    return b.score - a.score;
  });

  const scored = ranked.filter((p) => p.score !== null);
  const average =
    scored.length > 0
      ? scored.reduce((s, p) => s + p.score, 0) / scored.length
      : null;

  function rate(d) {
    if (!d) return "—";
    return `${Math.round(d.sum)}/${d.count}`;
  }

  function halves(d) {
    if (!d) return "—";
    const shown = Number.isInteger(d.sum) ? d.sum : d.sum.toFixed(1);
    return `${shown}/${d.count}`;
  }

  return (
    <>
      <div className="page-title">Rankings</div>
      <div className="page-sub">
        {pretty(start)} — {pretty(end)}
        {average !== null && ` · alliance average ${average.toFixed(1)}`}
      </div>

      <div
        style={{
          display: "flex",
          gap: "16px",
          marginBottom: "20px",
          flexWrap: "wrap",
          alignItems: "flex-start",
          justifyContent: "space-between",
        }}
      >
        <div style={{ display: "flex", gap: "6px" }}>
          {PRESETS.map((d) => (
            <Link
              key={d}
              href={`/rankings?days=${d}`}
              className="mono"
              style={{
                padding: "8px 16px",
                borderRadius: "5px",
                border:
                  d === days
                    ? "1px solid rgba(232,160,32,0.35)"
                    : "1px solid var(--border)",
                background:
                  d === days ? "rgba(232,160,32,0.1)" : "rgba(96,112,160,0.05)",
                color: d === days ? "var(--accent)" : "var(--text-dim)",
              }}
            >
              {d / 7} weeks
            </Link>
          ))}
        </div>
      </div>

      <div className="panel scroll-x lock-header">
        <table className="data">
          <thead>
            <tr>
              <th className="lock-1">#</th>
              <th className="lock-2">Player</th>
              <th className="num">VS avg</th>
              <th className="num">Poll</th>
              <th className="num">Frankie</th>
              <th className="num">Zombies</th>
              <th className="num">War</th>
              <th className="num">BgB</th>
              <th className="num">Shield</th>
              <th className="num">Car</th>
              <th className="num">Score</th>
            </tr>
          </thead>
          <tbody>
            {ranked.map((p, i) => (
              <tr key={p.id}>
                <td
                  className="lock-1 num dim"
                  style={{ textAlign: "left", paddingRight: 0 }}
                >
                  {p.score === null ? "" : i + 1}
                </td>
                <td className="lock-2">
                  <PlayerName playerId={p.id} name={p.name} />
                </td>

                {!p.hasData ? (
                  <td
                    colSpan={9}
                    className="mono"
                    style={{ textAlign: "right" }}
                  >
                    No records
                  </td>
                ) : (
                  <>
                    <td className="num">
                      {p.detail.vs ? p.detail.vs.avg.toFixed(1) : "—"}
                    </td>
                    <td className="num">{rate(p.detail.poll_response)}</td>
                    <td className="num">{rate(p.detail.frankie)}</td>
                    <td className="num">{rate(p.detail.zombies)}</td>
                    <td className="num">{rate(p.detail.war)}</td>
                    <td className="num">{halves(p.detail.black_gold)}</td>
                    <td className="num">{rate(p.detail.kill_event)}</td>
                    <td className="num">{p.car === null ? "—" : p.car}</td>
                    {p.score === null ? (
                      <td className="num dim">—</td>
                    ) : (
                      <td
                        className="num"
                        style={{
                          fontWeight: 700,
                          fontSize: "16px",
                          color: bandColour(p.score),
                          textShadow: `0 0 10px ${bandColour(p.score)}55`,
                        }}
                      >
                        {p.score.toFixed(1)}
                      </td>
                    )}
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mrfox-sig">
        <div className="mrfox-crafted">Crafted by</div>
        <div className="mrfox-name">Mr Fox</div>
        <div className="mrfox-title">Dark War · Community Tools</div>
      </div>
    </>
  );
}
