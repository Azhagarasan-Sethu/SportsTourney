import { useState, useEffect, useMemo } from "react";

/* ------------------------------------------------------------------ */
/*  Reference data                                                      */
/* ------------------------------------------------------------------ */

const SPORTS = {
  tennis: {
    name: "Tennis",
    code: "TEN",
    modes: ["Singles", "Doubles", "Mixed Doubles"],
    formats: ["knockout", "league"],
    scoreHint: "6-4, 7-5",
  },
  badminton: {
    name: "Badminton",
    code: "BAD",
    modes: ["Singles", "Doubles", "Mixed Doubles"],
    formats: ["knockout", "league"],
    scoreHint: "21-18, 21-15",
  },
  tabletennis: {
    name: "Table Tennis",
    code: "TTE",
    modes: ["Singles", "Doubles", "Team"],
    formats: ["knockout", "league"],
    scoreHint: "11-8, 11-6, 11-9",
  },
  archery: {
    name: "Archery",
    code: "ARC",
    modes: ["Individual", "Team", "Mixed Team"],
    formats: ["rankingKnockout", "ranking", "knockout"],
    metric: { label: "Ranking score", unit: "pts", better: "high", placeholder: "672" },
    scoreHint: "6-4 (set points)",
  },
  swimming: {
    name: "Swimming",
    code: "SWM",
    modes: ["Individual", "Relay"],
    formats: ["ranking", "rankingKnockout"],
    metric: { label: "Time", unit: "", better: "low", placeholder: "1:02.45" },
    scoreHint: "",
  },
};

const FORMATS = {
  knockout: { name: "Knockout", note: "Single elimination. Winners advance." },
  league: { name: "Round robin", note: "Everyone plays everyone. League table decides." },
  ranking: { name: "Ranking round", note: "Record times or scores. Ranked automatically." },
  rankingKnockout: { name: "Ranking, then knockout", note: "Rank first, then seed the top finishers into a bracket." },
};

const AGE_GROUPS = ["U10", "U12", "U14", "U16", "U18", "U21", "Open", "35+", "45+", "55+"];
const CATEGORIES = ["Boys", "Girls", "Men", "Women", "Mixed", "Open"];

/* ------------------------------------------------------------------ */
/*  Helpers                                                             */
/* ------------------------------------------------------------------ */

const uid = () => Math.random().toString(36).slice(2, 10);

const nextPow2 = (n) => {
  let p = 1;
  while (p < n) p *= 2;
  return p;
};

// Standard tournament seeding order: 1 plays the lowest seed, halves stay apart.
function seedOrder(size) {
  let arr = [1];
  while (arr.length < size) {
    const round = arr.length * 2 + 1;
    const next = [];
    arr.forEach((s) => next.push(s, round - s));
    arr = next;
  }
  return arr;
}

function roundLabel(total, index) {
  const left = total - index;
  if (left === 1) return "Final";
  if (left === 2) return "Semi-finals";
  if (left === 3) return "Quarter-finals";
  return `Round of ${Math.pow(2, left)}`;
}

// Accepts 58.21, 1:02.45 or 1:02:03.4 and returns seconds. Plain numbers pass through.
function markValue(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === "") return null;
  const s = String(raw).trim();
  if (s.includes(":")) {
    const p = s.split(":").map(Number);
    if (p.some((x) => Number.isNaN(x))) return null;
    return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1];
  }
  const n = Number(s);
  return Number.isNaN(n) ? null : n;
}

function ageNote(group, age) {
  const a = Number(age);
  if (!group || !age || Number.isNaN(a)) return null;
  const under = /^U(\d+)$/.exec(group);
  if (under) return a < Number(under[1]) ? null : `Age ${a} is outside ${group}`;
  const over = /^(\d+)\+$/.exec(group);
  if (over) return a >= Number(over[1]) ? null : `Age ${a} is outside ${group}`;
  return null;
}

function entryName(e, mode) {
  if (!e) return null;
  const pairMode = /Doubles|Team|Relay/.test(mode || "");
  return pairMode && e.partner ? `${e.name} / ${e.partner}` : e.name;
}

/* ---- bracket engine ---- */

function buildBracket(ordered) {
  const n = ordered.length;
  if (n < 2) return [];
  const size = nextPow2(n);
  const order = seedOrder(size);
  const slots = order.map((seed) => (seed <= n ? ordered[seed - 1].id : null));

  const first = [];
  for (let i = 0; i < size / 2; i++) {
    const a = slots[2 * i];
    const b = slots[2 * i + 1];
    first.push({
      id: uid(),
      a,
      b,
      winner: a && !b ? a : b && !a ? b : null,
      score: "",
      bye: !a || !b,
    });
  }
  const rounds = [first];
  let count = size / 2;
  while (count > 1) {
    count /= 2;
    rounds.push(
      Array.from({ length: count }, () => ({ id: uid(), a: null, b: null, winner: null, score: "", bye: false }))
    );
  }
  return advance(rounds);
}

// Rebuilds every round after the first from the winners below it.
function advance(rounds) {
  const r = rounds.map((rd) => rd.map((m) => ({ ...m })));
  for (let i = 1; i < r.length; i++) {
    for (let j = 0; j < r[i].length; j++) {
      const m = r[i][j];
      m.a = r[i - 1][2 * j].winner || null;
      m.b = r[i - 1][2 * j + 1].winner || null;
      if (m.winner && m.winner !== m.a && m.winner !== m.b) {
        m.winner = null;
        m.score = "";
      }
    }
  }
  return r;
}

function buildLeague(entries) {
  const ms = [];
  for (let i = 0; i < entries.length; i++)
    for (let j = i + 1; j < entries.length; j++)
      ms.push({ id: uid(), a: entries[i].id, b: entries[j].id, winner: null, score: "" });
  return ms;
}

function leagueTable(entries, matches) {
  const rows = entries.map((e) => ({ id: e.id, name: e.name, played: 0, won: 0, lost: 0 }));
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
  matches.forEach((m) => {
    if (!m.winner) return;
    const loser = m.winner === m.a ? m.b : m.a;
    if (byId[m.winner]) {
      byId[m.winner].played++;
      byId[m.winner].won++;
    }
    if (byId[loser]) {
      byId[loser].played++;
      byId[loser].lost++;
    }
  });
  return rows
    .map((r) => ({ ...r, points: r.won * 2 }))
    .sort((x, y) => y.points - x.points || y.won - x.won || x.name.localeCompare(y.name));
}

function rankedEntries(entries, sportKey) {
  const better = SPORTS[sportKey]?.metric?.better || "high";
  const withMark = entries.filter((e) => markValue(e.mark) !== null);
  const without = entries.filter((e) => markValue(e.mark) === null);
  withMark.sort((a, b) => {
    const x = markValue(a.mark);
    const y = markValue(b.mark);
    return better === "low" ? x - y : y - x;
  });
  return [...withMark, ...without];
}

/* ------------------------------------------------------------------ */
/*  Styles                                                              */
/* ------------------------------------------------------------------ */

const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@500;600;700&family=IBM+Plex+Mono:wght@400;500;600&family=Inter:wght@400;500;600&display=swap');

.td{
  --ink:#0E1428; --panel:#161E3A; --raise:#1E2848; --line:#2E3A62;
  --chalk:#EDF0F8; --dim:#8492BC; --gold:#F2B441; --aqua:#3FD0C9; --out:#5A6690;
  --disp:'Barlow Condensed','Arial Narrow',Impact,sans-serif;
  --mono:'IBM Plex Mono','SF Mono',ui-monospace,Menlo,Consolas,monospace;
  --body:'Inter',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;
  background:var(--ink); color:var(--chalk); font-family:var(--body);
  min-height:100vh; font-size:14px; -webkit-font-smoothing:antialiased;
}
.td *{box-sizing:border-box;}
.td button{font-family:inherit; cursor:pointer;}
.td :focus-visible{outline:2px solid var(--aqua); outline-offset:2px;}

.td .eyebrow{font-family:var(--mono); font-size:10px; letter-spacing:.18em; text-transform:uppercase; color:var(--dim);}
.td .disp{font-family:var(--disp); text-transform:uppercase; letter-spacing:.03em; line-height:1;}
.td .mono{font-family:var(--mono); font-variant-numeric:tabular-nums;}

.td .shell{display:flex; flex-direction:column; min-height:100vh;}
@media(min-width:860px){ .td .shell{flex-direction:row;} }

.td .rail{border-bottom:1px solid var(--line); background:var(--panel); padding:14px;}
@media(min-width:860px){
  .td .rail{width:250px; flex:0 0 250px; border-bottom:none; border-right:1px solid var(--line);
    height:100vh; position:sticky; top:0; overflow-y:auto;}
}
.td .brand{font-family:var(--disp); font-size:26px; letter-spacing:.02em; text-transform:uppercase; line-height:.95;}
.td .brand span{color:var(--gold);}
.td .raillist{display:flex; gap:8px; overflow-x:auto; padding-bottom:4px; margin-top:14px;}
@media(min-width:860px){ .td .raillist{flex-direction:column; overflow:visible;} }
.td .railitem{min-width:190px; text-align:left; background:transparent; border:1px solid var(--line);
  border-radius:2px; padding:9px 10px; color:var(--chalk); display:block;}
.td .railitem:hover{border-color:var(--out);}
.td .railitem.on{border-color:var(--gold); background:var(--raise);}
.td .railitem .t{font-family:var(--disp); font-size:17px; text-transform:uppercase;}
.td .railitem .s{font-family:var(--mono); font-size:10px; color:var(--dim); letter-spacing:.08em; margin-top:3px;}

.td .main{flex:1; padding:20px 16px 60px; min-width:0;}
@media(min-width:860px){ .td .main{padding:26px 30px 70px;} }

.td .head{border-bottom:1px solid var(--line); padding-bottom:14px; margin-bottom:18px;}
.td .title{font-family:var(--disp); font-size:34px; text-transform:uppercase; line-height:1;}
@media(min-width:860px){ .td .title{font-size:44px;} }
.td .meta{display:flex; flex-wrap:wrap; gap:6px; margin-top:10px;}
.td .chip{font-family:var(--mono); font-size:10px; letter-spacing:.1em; text-transform:uppercase;
  border:1px solid var(--line); padding:3px 7px; color:var(--dim);}
.td .chip.gold{border-color:var(--gold); color:var(--gold);}

.td .tabs{display:flex; gap:22px; border-bottom:1px solid var(--line); margin-bottom:20px; overflow-x:auto;}
.td .tab{background:none; border:none; padding:0 0 9px; font-family:var(--disp); font-size:16px;
  text-transform:uppercase; letter-spacing:.06em; color:var(--dim); border-bottom:2px solid transparent; white-space:nowrap;}
.td .tab.on{color:var(--chalk); border-bottom-color:var(--gold);}

.td .btn{font-family:var(--disp); text-transform:uppercase; letter-spacing:.06em; font-size:14px;
  background:transparent; border:1px solid var(--line); color:var(--chalk); padding:7px 13px; border-radius:2px;}
.td .btn:hover{border-color:var(--out);}
.td .btn.gold{background:var(--gold); border-color:var(--gold); color:#161200; font-weight:600;}
.td .btn.gold:hover{filter:brightness(1.08);}
.td .btn.danger{color:#F08A8A; border-color:#4A2A38;}
.td .btn.sm{font-size:12px; padding:4px 9px;}

.td input, .td select{background:var(--ink); border:1px solid var(--line); color:var(--chalk);
  padding:8px 9px; border-radius:2px; font-family:var(--body); font-size:13px; width:100%;}
.td input::placeholder{color:#5A6690;}
.td input:focus, .td select:focus{border-color:var(--aqua); outline:none;}
.td label{display:block;}
.td label .eyebrow{margin-bottom:5px;}

.td .grid{display:grid; gap:10px;}
.td .panel{border:1px solid var(--line); background:var(--panel); padding:16px; border-radius:2px;}
.td .empty{border:1px dashed var(--line); padding:26px; text-align:center; color:var(--dim); border-radius:2px;}

.td table{width:100%; border-collapse:collapse;}
.td th{font-family:var(--mono); font-size:10px; letter-spacing:.12em; text-transform:uppercase;
  color:var(--dim); text-align:left; padding:8px 9px; border-bottom:1px solid var(--line); font-weight:500;}
.td td{padding:9px; border-bottom:1px solid var(--line); vertical-align:middle;}
.td tr:last-child td{border-bottom:none;}
.td .num{font-family:var(--mono); font-variant-numeric:tabular-nums;}

/* ---- draw sheet ---- */
.td .sheet{overflow-x:auto; padding:6px 0 14px;}
.td .bracket{display:flex; align-items:stretch; gap:36px; min-width:min-content;}
.td .col{display:flex; flex-direction:column; justify-content:space-around; min-width:210px; flex:0 0 210px;}
.td .colhead{font-family:var(--mono); font-size:10px; letter-spacing:.14em; text-transform:uppercase;
  color:var(--dim); padding-bottom:10px; border-bottom:1px solid var(--line); margin-bottom:10px;}
.td .mwrap{position:relative; flex:1 1 0; display:flex; align-items:center; padding:9px 0;}
.td .col:not(:last-child) .mwrap::after{content:''; position:absolute; right:-18px; top:50%;
  width:18px; height:1px; background:var(--line);}
.td .col:not(:first-child) .mwrap::before{content:''; position:absolute; left:-18px; top:50%;
  width:18px; height:1px; background:var(--line);}
.td .spine{position:absolute; right:-18px; width:1px; background:var(--line);}
.td .mwrap.up .spine{top:50%; height:50%;}
.td .mwrap.down .spine{bottom:50%; height:50%;}

.td .match{width:100%; border:1px solid var(--line); background:var(--panel); border-radius:2px;}
.td .match.live{border-color:var(--aqua);}
.td .match.done{border-color:var(--out);}
.td .slot{display:flex; align-items:center; gap:8px; width:100%; text-align:left; background:none;
  border:none; border-left:2px solid transparent; color:var(--chalk); padding:7px 9px; font-size:13px;}
.td .slot + .slot{border-top:1px solid var(--line);}
.td .slot:hover:not(:disabled){background:var(--raise);}
.td .slot:disabled{cursor:default;}
.td .slot .sd{font-family:var(--mono); font-size:10px; color:var(--dim); width:16px; flex:0 0 16px;}
.td .slot .nm{flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;}
.td .slot.win{border-left-color:var(--gold); background:rgba(242,180,65,.07);}
.td .slot.win .nm{font-weight:600;}
.td .slot.lose .nm{color:var(--out); text-decoration:line-through;}
.td .slot.tbd .nm{color:var(--out); font-style:italic;}
.td .mfoot{border-top:1px solid var(--line); padding:5px 7px;}
.td .mfoot input{border:none; background:none; padding:2px 2px; font-family:var(--mono); font-size:11px;}
.td .byetag{font-family:var(--mono); font-size:9px; letter-spacing:.1em; color:var(--out);}

.td .podium{display:grid; gap:12px;}
@media(min-width:700px){ .td .podium{grid-template-columns:repeat(3,1fr);} }
.td .place{border:1px solid var(--line); padding:18px; border-radius:2px;}
.td .place.first{border-color:var(--gold);}
.td .place .pos{font-family:var(--disp); font-size:13px; letter-spacing:.14em; color:var(--dim);}
.td .place .who{font-family:var(--disp); font-size:26px; margin-top:6px; line-height:1.05;}
.td .place.first .who{color:var(--gold);}

.td .modal{position:fixed; inset:0; background:rgba(6,9,20,.82); display:flex; align-items:flex-start;
  justify-content:center; padding:22px; overflow-y:auto; z-index:50;}
.td .sheetbox{background:var(--panel); border:1px solid var(--line); width:100%; max-width:540px;
  padding:22px; border-radius:2px;}
`;

/* ------------------------------------------------------------------ */
/*  Small pieces                                                        */
/* ------------------------------------------------------------------ */

function Field({ label, children }) {
  return (
    <label>
      <div className="eyebrow">{label}</div>
      {children}
    </label>
  );
}

function MatchBox({ match, nameOf, onPick, onScore, hint, readOnly }) {
  const decided = !!match.winner;
  const ready = match.a && match.b && !decided;
  const cls = `match ${ready ? "live" : decided ? "done" : ""}`;
  const slot = (side) => {
    const id = match[side];
    const nm = nameOf(id);
    const state = !id ? "tbd" : match.winner === id ? "win" : decided ? "lose" : "";
    return (
      <button
        className={`slot ${state}`}
        disabled={!id || readOnly}
        onClick={() => onPick(match.winner === id ? null : id)}
        title={id && !readOnly ? "Mark as winner" : undefined}
      >
        <span className="sd">{id ? "" : "—"}</span>
        <span className="nm">{nm || (match.bye ? "Bye" : "To be decided")}</span>
        {match.winner === id && <span className="byetag">WON</span>}
      </button>
    );
  };
  return (
    <div className={cls}>
      {slot("a")}
      {slot("b")}
      {match.a && match.b && !readOnly && (
        <div className="mfoot">
          <input
            className="mono"
            value={match.score}
            placeholder={hint ? `Score  ${hint}` : "Score"}
            onChange={(e) => onScore(e.target.value)}
          />
        </div>
      )}
      {match.score && readOnly && <div className="mfoot mono">{match.score}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Panels                                                              */
/* ------------------------------------------------------------------ */

function EntriesPanel({ t, update }) {
  const [form, setForm] = useState({ name: "", partner: "", club: "", age: "" });
  const [confirm, setConfirm] = useState(null);
  const pairMode = /Doubles|Team|Relay/.test(t.mode);
  const locked = t.rounds.length > 0 || t.league.length > 0;

  const add = () => {
    if (!form.name.trim()) return;
    update({
      entries: [
        ...t.entries,
        { id: uid(), name: form.name.trim(), partner: form.partner.trim(), club: form.club.trim(), age: form.age, mark: "" },
      ],
    });
    setForm({ name: "", partner: "", club: "", age: "" });
  };

  const move = (i, dir) => {
    const list = [...t.entries];
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    update({ entries: list });
  };

  return (
    <div className="grid" style={{ gap: 20 }}>
      <div className="panel">
        <div className="eyebrow" style={{ marginBottom: 12 }}>Add an entry</div>
        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))" }}>
          <Field label={pairMode ? "Player / team name" : "Player name"}>
            <input value={form.name} placeholder="Full name" onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          {pairMode && (
            <Field label="Partner">
              <input value={form.partner} placeholder="Partner name" onChange={(e) => setForm({ ...form, partner: e.target.value })} />
            </Field>
          )}
          <Field label="Club or school">
            <input value={form.club} placeholder="Optional" onChange={(e) => setForm({ ...form, club: e.target.value })} />
          </Field>
          <Field label="Age">
            <input value={form.age} placeholder="Years" inputMode="numeric" onChange={(e) => setForm({ ...form, age: e.target.value })} />
          </Field>
        </div>
        <div style={{ marginTop: 12, display: "flex", gap: 8, alignItems: "center" }}>
          <button className="btn gold" onClick={add}>Add entry</button>
          <span className="eyebrow">Entry order sets the seeding — seed 1 at the top</span>
        </div>
      </div>

      {t.entries.length === 0 ? (
        <div className="empty">No entries yet. Add the first player to open the draw.</div>
      ) : (
        <div className="panel" style={{ padding: 0 }}>
          <table>
            <thead>
              <tr>
                <th style={{ width: 44 }}>Seed</th>
                <th>Entry</th>
                <th>Club</th>
                <th style={{ width: 60 }}>Age</th>
                <th style={{ width: 120 }}></th>
              </tr>
            </thead>
            <tbody>
              {t.entries.map((e, i) => {
                const warn = ageNote(t.ageGroup, e.age);
                return (
                  <tr key={e.id}>
                    <td className="num" style={{ color: "var(--gold)" }}>{i + 1}</td>
                    <td>
                      <div>{entryName(e, t.mode)}</div>
                      {warn && <div className="eyebrow" style={{ color: "#F08A8A", marginTop: 3 }}>{warn}</div>}
                    </td>
                    <td style={{ color: "var(--dim)" }}>{e.club || "—"}</td>
                    <td className="num">{e.age || "—"}</td>
                    <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                      {!locked && (
                        <>
                          <button className="btn sm" onClick={() => move(i, -1)} title="Move up">↑</button>{" "}
                          <button className="btn sm" onClick={() => move(i, 1)} title="Move down">↓</button>{" "}
                        </>
                      )}
                      {confirm === e.id ? (
                        <button className="btn sm danger" onClick={() => { update({ entries: t.entries.filter((x) => x.id !== e.id) }); setConfirm(null); }}>
                          Confirm
                        </button>
                      ) : (
                        <button className="btn sm" onClick={() => setConfirm(e.id)}>×</button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {t.entries.length > 1 && !locked && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            className="btn"
            onClick={() => update({ entries: [...t.entries].sort(() => Math.random() - 0.5) })}
          >
            Shuffle seeding
          </button>
        </div>
      )}
    </div>
  );
}

function RankingPanel({ t, update }) {
  const metric = SPORTS[t.sport].metric || { label: "Result", unit: "", better: "high", placeholder: "" };
  const ranked = rankedEntries(t.entries, t.sport);
  const scored = ranked.filter((e) => markValue(e.mark) !== null);
  const [cut, setCut] = useState(8);

  const setMark = (id, mark) =>
    update({ entries: t.entries.map((e) => (e.id === id ? { ...e, mark } : e)) });

  const cutToBracket = () => {
    const qualifiers = scored.slice(0, Math.min(cut, scored.length));
    if (qualifiers.length < 2) return;
    update({ rounds: buildBracket(qualifiers), qualifiers: qualifiers.map((q) => q.id) });
  };

  if (t.entries.length === 0)
    return <div className="empty">Add entries first, then record {metric.label.toLowerCase()}s here.</div>;

  return (
    <div className="grid" style={{ gap: 20 }}>
      <div className="panel" style={{ padding: 0 }}>
        <table>
          <thead>
            <tr>
              <th style={{ width: 50 }}>Rank</th>
              <th>Entry</th>
              <th style={{ width: 150 }}>{metric.label} {metric.unit && `(${metric.unit})`}</th>
            </tr>
          </thead>
          <tbody>
            {ranked.map((e, i) => {
              const has = markValue(e.mark) !== null;
              return (
                <tr key={e.id}>
                  <td className="num" style={{ color: has && i < 3 ? "var(--gold)" : "var(--dim)" }}>
                    {has ? i + 1 : "—"}
                  </td>
                  <td>
                    {entryName(e, t.mode)}
                    {e.club && <span className="eyebrow" style={{ marginLeft: 8 }}>{e.club}</span>}
                  </td>
                  <td>
                    <input
                      className="mono"
                      value={e.mark || ""}
                      placeholder={metric.placeholder}
                      onChange={(ev) => setMark(e.id, ev.target.value)}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="eyebrow">
        {metric.better === "low" ? "Fastest time ranks first. Enter times as 1:02.45 or 58.21." : "Highest score ranks first."}
      </div>

      {t.format === "rankingKnockout" && (
        <div className="panel">
          <div className="eyebrow" style={{ marginBottom: 10 }}>Cut to the knockout stage</div>
          <div style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
            <div style={{ width: 150 }}>
              <Field label="Qualifiers">
                <select value={cut} onChange={(e) => setCut(Number(e.target.value))}>
                  {[4, 8, 16, 32].map((n) => (
                    <option key={n} value={n}>Top {n}</option>
                  ))}
                </select>
              </Field>
            </div>
            <button className="btn gold" onClick={cutToBracket} disabled={scored.length < 2}>
              {t.rounds.length ? "Rebuild bracket" : "Build bracket"}
            </button>
            <span className="eyebrow">{scored.length} of {t.entries.length} entries have a result</span>
          </div>
        </div>
      )}
    </div>
  );
}

function DrawPanel({ t, update }) {
  const nameOf = (id) => entryName(t.entries.find((e) => e.id === id), t.mode);
  const hint = SPORTS[t.sport].scoreHint;
  const total = t.rounds.length;

  const setMatch = (ri, mi, patch) => {
    const rounds = t.rounds.map((rd, i) => rd.map((m, j) => (i === ri && j === mi ? { ...m, ...patch } : m)));
    update({ rounds: advance(rounds) });
  };

  if (t.rounds.length === 0) {
    const ready = t.entries.length >= 2;
    return (
      <div className="empty">
        {t.format === "rankingKnockout" ? (
          <>Record the ranking round first, then cut the top finishers into a bracket.</>
        ) : ready ? (
          <>
            <div style={{ marginBottom: 14 }}>{t.entries.length} entries are ready. Byes go to the top seeds.</div>
            <button className="btn gold" onClick={() => update({ rounds: buildBracket(t.entries) })}>
              Generate the draw
            </button>
          </>
        ) : (
          <>Add at least two entries to generate a draw.</>
        )}
      </div>
    );
  }

  return (
    <div className="grid" style={{ gap: 16 }}>
      <div className="sheet">
        <div className="bracket">
          {t.rounds.map((rd, ri) => (
            <div className="col" key={ri}>
              <div className="colhead">{roundLabel(total, ri)}</div>
              {rd.map((m, mi) => (
                <div className={`mwrap ${mi % 2 === 0 ? "up" : "down"}`} key={m.id}>
                  {ri < total - 1 && <span className="spine" />}
                  <MatchBox
                    match={m}
                    nameOf={nameOf}
                    hint={hint}
                    onPick={(w) => setMatch(ri, mi, { winner: w, score: w ? m.score : "" })}
                    onScore={(s) => setMatch(ri, mi, { score: s })}
                  />
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <button className="btn danger" onClick={() => update({ rounds: [], qualifiers: [] })}>
          Clear the draw
        </button>
        <span className="eyebrow">Tap a name to advance them. Tap again to undo.</span>
      </div>
    </div>
  );
}

function LeaguePanel({ t, update }) {
  const nameOf = (id) => entryName(t.entries.find((e) => e.id === id), t.mode);
  const hint = SPORTS[t.sport].scoreHint;
  const table = useMemo(() => leagueTable(t.entries, t.league), [t.entries, t.league]);

  if (t.league.length === 0)
    return (
      <div className="empty">
        {t.entries.length >= 2 ? (
          <>
            <div style={{ marginBottom: 14 }}>
              {t.entries.length} entries means {(t.entries.length * (t.entries.length - 1)) / 2} matches.
            </div>
            <button className="btn gold" onClick={() => update({ league: buildLeague(t.entries) })}>
              Generate the fixtures
            </button>
          </>
        ) : (
          <>Add at least two entries to generate fixtures.</>
        )}
      </div>
    );

  const setMatch = (id, patch) =>
    update({ league: t.league.map((m) => (m.id === id ? { ...m, ...patch } : m)) });

  return (
    <div className="grid" style={{ gap: 22 }}>
      <div>
        <div className="eyebrow" style={{ marginBottom: 10 }}>League table</div>
        <div className="panel" style={{ padding: 0 }}>
          <table>
            <thead>
              <tr>
                <th style={{ width: 44 }}>Pos</th>
                <th>Entry</th>
                <th style={{ width: 50 }}>P</th>
                <th style={{ width: 50 }}>W</th>
                <th style={{ width: 50 }}>L</th>
                <th style={{ width: 60 }}>Pts</th>
              </tr>
            </thead>
            <tbody>
              {table.map((r, i) => (
                <tr key={r.id}>
                  <td className="num" style={{ color: i === 0 ? "var(--gold)" : "var(--dim)" }}>{i + 1}</td>
                  <td>{r.name}</td>
                  <td className="num">{r.played}</td>
                  <td className="num">{r.won}</td>
                  <td className="num">{r.lost}</td>
                  <td className="num" style={{ fontWeight: 600 }}>{r.points}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <div className="eyebrow" style={{ marginBottom: 10 }}>Fixtures — tap a name to record the winner</div>
        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(230px,1fr))" }}>
          {t.league.map((m) => (
            <MatchBox
              key={m.id}
              match={m}
              nameOf={nameOf}
              hint={hint}
              onPick={(w) => setMatch(m.id, { winner: w, score: w ? m.score : "" })}
              onScore={(s) => setMatch(m.id, { score: s })}
            />
          ))}
        </div>
      </div>
      <div>
        <button className="btn danger" onClick={() => update({ league: [] })}>Clear the fixtures</button>
      </div>
    </div>
  );
}

function PodiumPanel({ t }) {
  const nameOf = (id) => entryName(t.entries.find((e) => e.id === id), t.mode);
  let first = null, second = null, third = [];

  if (t.rounds.length) {
    const final = t.rounds[t.rounds.length - 1][0];
    if (final.winner) {
      first = nameOf(final.winner);
      second = nameOf(final.winner === final.a ? final.b : final.a);
    }
    if (t.rounds.length > 1)
      third = t.rounds[t.rounds.length - 2]
        .filter((m) => m.winner)
        .map((m) => nameOf(m.winner === m.a ? m.b : m.a))
        .filter(Boolean);
  } else if (t.league.length) {
    const table = leagueTable(t.entries, t.league);
    if (table.some((r) => r.played > 0)) {
      first = table[0]?.name;
      second = table[1]?.name;
      third = table[2] ? [table[2].name] : [];
    }
  } else if (t.format === "ranking") {
    const r = rankedEntries(t.entries, t.sport).filter((e) => markValue(e.mark) !== null);
    first = r[0] ? `${entryName(r[0], t.mode)} — ${r[0].mark}` : null;
    second = r[1] ? `${entryName(r[1], t.mode)} — ${r[1].mark}` : null;
    third = r[2] ? [`${entryName(r[2], t.mode)} — ${r[2].mark}`] : [];
  }

  if (!first) return <div className="empty">Results appear here once the final places are decided.</div>;

  return (
    <div className="podium">
      <div className="place first">
        <div className="pos">Gold</div>
        <div className="who">{first}</div>
      </div>
      <div className="place">
        <div className="pos">Silver</div>
        <div className="who">{second || "—"}</div>
      </div>
      <div className="place">
        <div className="pos">Bronze</div>
        <div className="who">{third.length ? third.join(" · ") : "—"}</div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  New tournament sheet                                                */
/* ------------------------------------------------------------------ */

function NewMeet({ onCreate, onClose }) {
  const [sport, setSport] = useState("tennis");
  const s = SPORTS[sport];
  const [f, setF] = useState({
    name: "",
    mode: SPORTS.tennis.modes[0],
    ageGroup: "U16",
    category: "Open",
    format: SPORTS.tennis.formats[0],
    venue: "",
    date: "",
  });

  const pickSport = (key) => {
    setSport(key);
    setF((prev) => ({ ...prev, mode: SPORTS[key].modes[0], format: SPORTS[key].formats[0] }));
  };

  const create = () => {
    const name = f.name.trim() || `${s.name} ${f.ageGroup} ${f.category}`;
    onCreate({
      id: uid(),
      name,
      sport,
      mode: f.mode,
      ageGroup: f.ageGroup,
      category: f.category,
      format: f.format,
      venue: f.venue.trim(),
      date: f.date,
      entries: [],
      rounds: [],
      league: [],
      qualifiers: [],
    });
  };

  return (
    <div className="modal" onClick={onClose}>
      <div className="sheetbox" onClick={(e) => e.stopPropagation()}>
        <div className="disp" style={{ fontSize: 26, marginBottom: 16 }}>New tournament</div>

        <div className="eyebrow" style={{ marginBottom: 7 }}>Sport</div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 16 }}>
          {Object.entries(SPORTS).map(([k, v]) => (
            <button
              key={k}
              className="btn sm"
              style={k === sport ? { borderColor: "var(--gold)", color: "var(--gold)" } : undefined}
              onClick={() => pickSport(k)}
            >
              {v.name}
            </button>
          ))}
        </div>

        <div className="grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
          <Field label="Event name">
            <input
              value={f.name}
              placeholder={`${s.name} ${f.ageGroup} ${f.category}`}
              onChange={(e) => setF({ ...f, name: e.target.value })}
            />
          </Field>
          <Field label="Event type">
            <select value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}>
              {s.modes.map((m) => <option key={m}>{m}</option>)}
            </select>
          </Field>
          <Field label="Age group">
            <select value={f.ageGroup} onChange={(e) => setF({ ...f, ageGroup: e.target.value })}>
              {AGE_GROUPS.map((a) => <option key={a}>{a}</option>)}
            </select>
          </Field>
          <Field label="Category">
            <select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
              {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Venue">
            <input value={f.venue} placeholder="Optional" onChange={(e) => setF({ ...f, venue: e.target.value })} />
          </Field>
          <Field label="Date">
            <input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          </Field>
        </div>

        <div className="eyebrow" style={{ margin: "16px 0 7px" }}>Competition format</div>
        <div className="grid">
          {s.formats.map((key) => (
            <button
              key={key}
              className="railitem"
              style={f.format === key ? { borderColor: "var(--gold)", background: "var(--raise)" } : undefined}
              onClick={() => setF({ ...f, format: key })}
            >
              <div className="t">{FORMATS[key].name}</div>
              <div className="s" style={{ letterSpacing: 0, textTransform: "none", fontFamily: "var(--body)" }}>
                {FORMATS[key].note}
              </div>
            </button>
          ))}
        </div>

        <div style={{ display: "flex", gap: 8, marginTop: 20 }}>
          <button className="btn gold" onClick={create}>Create tournament</button>
          <button className="btn" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  App                                                                 */
/* ------------------------------------------------------------------ */

const KEY = "tournament_desk_v1";

export default function TournamentDesk() {
  const [meets, setMeets] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [tab, setTab] = useState("entries");
  const [showNew, setShowNew] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await window.storage?.get(KEY);
        if (res?.value) {
          const saved = JSON.parse(res.value);
          setMeets(saved.meets || []);
          setActiveId(saved.activeId || null);
        }
      } catch (err) {
        /* first run — nothing saved yet */
      } finally {
        setLoaded(true);
      }
    })();
  }, []);

  useEffect(() => {
    if (!loaded) return;
    window.storage?.set(KEY, JSON.stringify({ meets, activeId })).catch(() => {});
  }, [meets, activeId, loaded]);

  const t = meets.find((m) => m.id === activeId) || null;
  const update = (patch) => setMeets((list) => list.map((m) => (m.id === activeId ? { ...m, ...patch } : m)));

  const tabs = useMemo(() => {
    if (!t) return [];
    const list = [["entries", "Entries"]];
    if (t.format === "ranking" || t.format === "rankingKnockout") list.push(["ranking", "Ranking round"]);
    if (t.format === "knockout" || t.format === "rankingKnockout") list.push(["draw", "Draw sheet"]);
    if (t.format === "league") list.push(["league", "Fixtures & table"]);
    list.push(["podium", "Results"]);
    return list;
  }, [t]);

  useEffect(() => {
    if (t && !tabs.some(([k]) => k === tab)) setTab("entries");
  }, [t, tabs, tab]);

  const created = (meet) => {
    setMeets((l) => [...l, meet]);
    setActiveId(meet.id);
    setTab("entries");
    setShowNew(false);
  };

  return (
    <div className="td">
      <style>{CSS}</style>
      <div className="shell">
        <aside className="rail">
          <div className="brand">Tournament<br /><span>Desk</span></div>
          <div className="eyebrow" style={{ marginTop: 6 }}>Multi-sport meet control</div>
          <button className="btn gold" style={{ width: "100%", marginTop: 14 }} onClick={() => setShowNew(true)}>
            + New tournament
          </button>
          <div className="raillist">
            {meets.map((m) => (
              <button
                key={m.id}
                className={`railitem ${m.id === activeId ? "on" : ""}`}
                onClick={() => { setActiveId(m.id); setConfirmDel(false); }}
              >
                <div className="t">{m.name}</div>
                <div className="s">
                  {SPORTS[m.sport].code} · {m.ageGroup} · {m.entries.length} entries
                </div>
              </button>
            ))}
          </div>
        </aside>

        <main className="main">
          {!t ? (
            <div style={{ maxWidth: 620 }}>
              <div className="title">Run the whole meet<br />from one sheet</div>
              <p style={{ color: "var(--dim)", marginTop: 16, lineHeight: 1.7 }}>
                Set up an event for tennis, badminton, table tennis, archery or swimming. Add the entries,
                generate the draw, then tap a name to advance them. Everything you record is kept between visits.
              </p>
              <div style={{ marginTop: 22 }}>
                <button className="btn gold" onClick={() => setShowNew(true)}>Create your first tournament</button>
              </div>
              <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", marginTop: 34 }}>
                {Object.values(SPORTS).map((s) => (
                  <div key={s.code} className="panel">
                    <div className="mono" style={{ color: "var(--gold)", fontSize: 11, letterSpacing: ".14em" }}>{s.code}</div>
                    <div className="disp" style={{ fontSize: 21, marginTop: 6 }}>{s.name}</div>
                    <div className="eyebrow" style={{ marginTop: 8, letterSpacing: 0, textTransform: "none", fontFamily: "var(--body)" }}>
                      {s.modes.join(" · ")}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <>
              <div className="head">
                <div className="title">{t.name}</div>
                <div className="meta">
                  <span className="chip gold">{SPORTS[t.sport].code} {SPORTS[t.sport].name}</span>
                  <span className="chip">{t.mode}</span>
                  <span className="chip">{t.ageGroup}</span>
                  <span className="chip">{t.category}</span>
                  <span className="chip">{FORMATS[t.format].name}</span>
                  {t.venue && <span className="chip">{t.venue}</span>}
                  {t.date && <span className="chip">{t.date}</span>}
                  <span className="chip">{t.entries.length} entries</span>
                </div>
              </div>

              <div className="tabs">
                {tabs.map(([k, label]) => (
                  <button key={k} className={`tab ${tab === k ? "on" : ""}`} onClick={() => setTab(k)}>
                    {label}
                  </button>
                ))}
              </div>

              {tab === "entries" && <EntriesPanel t={t} update={update} />}
              {tab === "ranking" && <RankingPanel t={t} update={update} />}
              {tab === "draw" && <DrawPanel t={t} update={update} />}
              {tab === "league" && <LeaguePanel t={t} update={update} />}
              {tab === "podium" && <PodiumPanel t={t} />}

              <div style={{ marginTop: 40, borderTop: "1px solid var(--line)", paddingTop: 16 }}>
                {confirmDel ? (
                  <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
                    <span className="eyebrow">Delete {t.name} and all its results?</span>
                    <button
                      className="btn sm danger"
                      onClick={() => { setMeets((l) => l.filter((m) => m.id !== t.id)); setActiveId(null); setConfirmDel(false); }}
                    >
                      Delete
                    </button>
                    <button className="btn sm" onClick={() => setConfirmDel(false)}>Keep</button>
                  </span>
                ) : (
                  <button className="btn sm danger" onClick={() => setConfirmDel(true)}>Delete this tournament</button>
                )}
              </div>
            </>
          )}
        </main>
      </div>

      {showNew && <NewMeet onCreate={created} onClose={() => setShowNew(false)} />}
    </div>
  );
}
