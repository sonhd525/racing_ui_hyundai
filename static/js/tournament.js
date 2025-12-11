let appData = {
  teams: [],
  config: { totalLaps: 3, wpPerLap: 8, penaltySeconds: 2 }, // Default Config
  tournament: { matches: {}, rankings: {} },
};

const MATCHES = {
  // Center
  winner_slot: { name: "CHAMPION", grid: "1 / 3 / 2 / 4" },
  f1: {
    name: "FINAL MATCH",
    next: null,
    nextSlot: null,
    grid: "2 / 3 / 3 / 4",
  },
  // Left
  q1: {
    name: "QF #1 (2v7)",
    next: "s1",
    nextSlot: "t1",
    grid: "4 / 1 / 5 / 2",
  },
  q2: {
    name: "QF #2 (3v6)",
    next: "s1",
    nextSlot: "t2",
    grid: "6 / 1 / 7 / 2",
  },
  s1: { name: "SEMI #1", next: "f1", nextSlot: "t1", grid: "5 / 2 / 6 / 3" },
  // Right
  q3: {
    name: "QF #3 (4v5)",
    next: "s2",
    nextSlot: "t1",
    grid: "4 / 5 / 5 / 6",
  },
  q4: {
    name: "QF #4 (1vP)",
    next: "s2",
    nextSlot: "t2",
    grid: "6 / 5 / 7 / 6",
  },
  s2: { name: "SEMI #2", next: "f1", nextSlot: "t2", grid: "5 / 4 / 6 / 5" },
  // Prelim (8v9)
  p1: {
    name: "PRELIM (8v9)",
    next: "q4",
    nextSlot: "t2",
    grid: "7 / 5 / 8 / 6",
  },
};

const INPUT_GROUPS = [
  { title: "PRELIMINARY", ids: ["p1"] },
  { title: "QUARTER-FINALS", ids: ["q1", "q2", "q3", "q4"] },
  { title: "SEMI-FINALS", ids: ["s1", "s2"] },
  { title: "FINAL", ids: ["f1"] },
];

let debounceTimer;

// --- DATA FETCHING & SYNC ---

async function fetchTournamentData() {
  try {
    const [tourRes, dataRes] = await Promise.all([fetch("/tournament/data"), fetch("/data")]);

    const tourData = await tourRes.json();
    const baseData = await dataRes.json();

    appData.teams = tourData.teams || [];
    appData.tournament = tourData.tournament || {};
    appData.config = baseData.config || appData.config;

    // 데이터 구조 초기화 (details 필드가 없으면 생성)
    Object.keys(appData.tournament.matches).forEach((mid) => {
      if (!appData.tournament.matches[mid].details) {
        appData.tournament.matches[mid].details = {
          r1: {},
          r2: {},
          r3: {},
        };
      }
    });

    renderAll();
  } catch (e) {
    console.error("Fetch Error:", e);
  }
}

async function pushToServer() {
  const el = document.getElementById("statusBox");
  el.innerText = "SAVING...";
  el.className = "status-fixed sync";

  try {
    await fetch("/tournament/data", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(appData.tournament),
    });
    setTimeout(() => {
      el.innerText = "CONNECTED";
      el.className = "status-fixed ok";
    }, 500);
  } catch (e) {
    el.innerText = "ERROR";
    el.className = "status-fixed error";
    console.error("Save Error:", e);
  }
}

function getTeamName(id) {
  if (!id) return "-";
  const t = appData.teams.find((x) => x.id == id);
  return t ? t.name : "-";
}

// --- LOGIC: RULE & SCORING ---

// [Rule: Race 1,2: 8 Laps/4 min, Race 3: 4 Laps/2 min]
function calcSetWinner(t1Rec, t2Rec, rid) {
  let baseLaps = 8;
  if (rid === 3) baseLaps = 4; // Race 3는 4랩

  const wpPerLap = appData.config.wpPerLap || 8;

  // 값 파싱
  const w1 = parseFloat(t1Rec?.wp || 0);
  const time1 = parseFloat(t1Rec?.time || 0);
  const warn1 = parseInt(t1Rec?.warn || 0);

  const w2 = parseFloat(t2Rec?.wp || 0);
  const time2 = parseFloat(t2Rec?.time || 0);
  const warn2 = parseInt(t2Rec?.warn || 0);

  // [규칙] 경고가 3개일 때만 1랩(8WP) 추가 페널티
  const penaltyLaps1 = warn1 >= 3 ? 1 : 0;
  const penaltyLaps2 = warn2 >= 3 ? 1 : 0;

  const target1 = (baseLaps + penaltyLaps1) * wpPerLap;
  const target2 = (baseLaps + penaltyLaps2) * wpPerLap;

  // 1. 완주 여부 확인 (WP 기준)
  const f1 = w1 >= target1;
  const f2 = w2 >= target2;

  // 2. 승패 로직
  // 둘 다 완주 시: 시간 비교 (적은 쪽 승리)
  if (f1 && f2) {
    if (time1 < time2) return 1;
    if (time2 < time1) return 2;
    // 시간 동률 시 경고 적은 쪽
    if (warn1 < warn2) return 1;
    if (warn2 < warn1) return 2;
    return 0;
  }

  // 둘 중 하나만 완주
  if (f1 && !f2) return 1;
  if (!f1 && f2) return 2;

  // 둘 다 미완주: WP 비교 (많은 쪽 승리)
  if (w1 > w2) return 1;
  if (w2 > w1) return 2;

  // // WP 동률: 경고 비교 (적은 쪽 승리)
  // if (warn1 < warn2) return 1;
  // if (warn2 < warn1) return 2;
  
  // 경고도 동률 (시간 적은 쪽 승리)
  if (time1 < time2) return 1;
  if (time2 < time1) return 2;

  return 0; // 무승부
}

function getMatchScore(m) {
  let s1 = 0,
    s2 = 0;
  if (!m) return { s1, s2 };
  [1, 2, 3].forEach((rid) => {
    const winner = m[`r${rid}`];
    if (winner && winner == m.t1) s1++;
    if (winner && winner == m.t2) s2++;
  });
  return { s1, s2 };
}

// --- LOGIC: UI UPDATE & DATA CHANGE ---

function formatTime(seconds) {
  if (seconds === undefined || seconds === null || seconds === "") return "";
  seconds = parseFloat(seconds);
  if (isNaN(seconds)) return "";

  const m = Math.floor(seconds / 60);
  const s = seconds % 60;

  // 초 부분이 10보다 작으면 앞에 0 붙이기 (예: 1:05.2)
  const sStr = s < 10 ? "0" + s.toFixed(1) : s.toFixed(1);

  // 분이 0이어도 "0:xx.x" 형태로 표시할지, 아니면 그냥 초만 표시할지 결정
  // 요청하신 "분:초.밀리초" 형식을 따름
  return `${m}:${sStr}`;
}

function parseTime(inputStr) {
  if (!inputStr) return 0;
  inputStr = String(inputStr).trim();

  if (inputStr.includes(":")) {
    const parts = inputStr.split(":");
    const m = parseInt(parts[0]) || 0;
    const s = parseFloat(parts[1]) || 0;
    return m * 60 + s;
  } else {
    return parseFloat(inputStr) || 0;
  }
}

function updateTimeDetail(mid, rid, tid, valStr) {
  const seconds = parseTime(valStr);
  updateDetail(mid, rid, tid, "time", seconds);
}

function updateDetail(mid, rid, tid, field, val) {
  const m = appData.tournament.matches[mid];
  if (!m || !tid) return;

  // Ensure details structure exists
  if (!m.details) m.details = { r1: {}, r2: {}, r3: {} };
  if (!m.details[`r${rid}`]) m.details[`r${rid}`] = {};
  if (!m.details[`r${rid}`][tid]) m.details[`r${rid}`][tid] = {};

  m.details[`r${rid}`][tid][field] = parseFloat(val) || val;

  // Recalculate Set Winner
  const t1Id = m.t1;
  const t2Id = m.t2;
  const rec1 = m.details[`r${rid}`][t1Id];
  const rec2 = m.details[`r${rid}`][t2Id];

  const winCode = calcSetWinner(rec1, rec2, rid);

  let winnerId = null;
  if (winCode === 1) winnerId = t1Id;
  if (winCode === 2) winnerId = t2Id;

  m[`r${rid}`] = winnerId; // Update set winner

  // Match Winner (Best of 3)
  const { s1, s2 } = getMatchScore(m);
  let matchWinner = null;
  if (s1 >= 2) matchWinner = t1Id;
  else if (s2 >= 2) matchWinner = t2Id;

  m.winner = matchWinner;

  // Seeding next match
  const meta = MATCHES[mid];
  if (meta.next) {
    const nextM = appData.tournament.matches[meta.next];
    if (nextM) {
      nextM[meta.nextSlot] = matchWinner;

      // If winner changes, reset next match winner if inconsistent
      if (nextM.winner && nextM.winner !== nextM.t1 && nextM.winner !== nextM.t2) {
        nextM.winner = null;
      }
    }
  }

  renderAll();
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(pushToServer, 800);
}

// Warning Dot Toggle Logic (0 -> 1 -> 2 -> 3 -> 0)
function toggleWarn(mid, rid, tid, currentVal) {
  let nextVal = (parseInt(currentVal) + 1) % 4;
  updateDetail(mid, rid, tid, "warn", nextVal);
}

// --- RENDER ---

function renderAll() {
  renderInputs();
  renderBracket();
  setTimeout(() => {
    fitBracketToScreen();
    drawConnectors();
  }, 50);
}

function renderInputs() {
  const map = {
    PRELIMINARY: "input-prelim",
    "QUARTER-FINALS": "input-qf",
    "SEMI-FINALS": "input-sf",
    FINAL: "input-final",
  };

  const renderWarnDots = (mid, rid, tid, warnCount) => {
    warnCount = parseInt(warnCount) || 0;

    const levelClass =
      warnCount === 1 ? "warn-level-1" : warnCount === 2 ? "warn-level-2" : warnCount >= 3 ? "warn-level-3" : "";
    let dots = "";
    for (let i = 0; i < 3; i++) {
      dots += `<div class="warn-dot"></div>`;
    }

    return `
          <div class="warn-display-container ${levelClass}" 
               onclick="toggleWarn('${mid}', ${rid}, ${tid}, ${warnCount})">
              ${dots}
          </div>
      `;
  };

  INPUT_GROUPS.forEach((group) => {
    const container = document.getElementById(map[group.title]);
    container.innerHTML = "";

    group.ids.forEach((mid) => {
      // ... (기존 m, meta 체크 로직 유지) ...
      const m = appData.tournament.matches[mid];
      if (!m) return;
      const meta = MATCHES[mid];
      const { s1, s2 } = getMatchScore(m);

      const div = document.createElement("div");
      div.className = "match-input-box";
      div.innerHTML = `
                <div class="match-header-row">
                    <span>${meta.name}</span>
                    <span style="font-size:1.2rem; background:var(--accent-gold); color:#fff; padding:2px 8px; border-radius:10px;">${s1} : ${s2}</span>
                </div>
            `;

      [1, 2, 3].forEach((rid) => {
        // ... (기존 변수 할당 로직 유지) ...
        const w = m[`r${rid}`];
        const t1 = m.t1;
        const t2 = m.t2;
        const d1 = m.details?.[`r${rid}`]?.[t1] || {};
        const d2 = m.details?.[`r${rid}`]?.[t2] || {};

        // Target Logic (기존 유지)
        const baseLaps = rid === 3 ? 4 : 8;
        const wpPerLap = appData.config.wpPerLap || 8;
        const warn1 = parseInt(d1.warn || 0);
        const penalty1 = warn1 >= 3 ? 1 : 0;
        const target1 = (baseLaps + penalty1) * wpPerLap;
        const isPenalty1 = penalty1 > 0;

        const warn2 = parseInt(d2.warn || 0);
        const penalty2 = warn2 >= 3 ? 1 : 0;
        const target2 = (baseLaps + penalty2) * wpPerLap;
        const isPenalty2 = penalty2 > 0;

        // [수정] 일반 숫자 입력(WP)과 시간 입력(TIME) 분리
        const inpNum = (pid, f, v) => `
            <input type="number" class="record-input" 
                value="${v || ""}" 
                onchange="updateDetail('${mid}', ${rid}, ${pid}, '${f}', this.value)"
                placeholder="-">
        `;

        // [추가] 시간 입력용 (text 타입, time-input 클래스, formatTime 적용)
        const inpTime = (pid, v) => `
            <input type="text" class="record-input time-input" 
                value="${formatTime(v)}" 
                onchange="updateTimeDetail('${mid}', ${rid}, ${pid}, this.value)"
                placeholder="0:00.0">
        `;

        const b1 = w && w == t1 ? "active" : "";
        const b2 = w && w == t2 ? "active" : "";

        const rowHtml = `
                    <div class="race-input-card">
                        <div class="race-header-text">RACE ${rid}</div>
                        <table class="race-table">
                            <thead>
                                <tr>
                                    <th width="30%">TEAM</th>
                                    <th>WP <span style="font-size:0.7em; font-weight:normal;">(TARGET)</span></th>
                                    <th>TIME</th>
                                    <th>WARN</th>
                                    <th>RES</th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr>
                                    <td class="team-name-cell" style="color:${b1 ? "var(--accent-orange)" : "inherit"}">
                                        ${getTeamName(t1)}
                                    </td>
                                    <td>
                                        <div style="display:flex; align-items:center; justify-content:center;">
                                            ${inpNum(t1, "wp", d1.wp)}
                                            <span class="target-wp-label ${
                                              isPenalty1 ? "penalty" : ""
                                            }">/${target1}</span>
                                        </div>
                                    </td>
                                    <td>${inpTime(t1, d1.time)}</td> <td>${renderWarnDots(mid, rid, t1, d1.warn)}</td>
                                    <td><span class="win-badge ${b1}">WIN</span></td>
                                </tr>
                                <tr>
                                    <td class="team-name-cell" style="color:${b2 ? "var(--accent-orange)" : "inherit"}">
                                        ${getTeamName(t2)}
                                    </td>
                                    <td>
                                        <div style="display:flex; align-items:center; justify-content:center;">
                                            ${inpNum(t2, "wp", d2.wp)}
                                            <span class="target-wp-label ${
                                              isPenalty2 ? "penalty" : ""
                                            }">/${target2}</span>
                                        </div>
                                    </td>
                                    <td>${inpTime(t2, d2.time)}</td> <td>${renderWarnDots(mid, rid, t2, d2.warn)}</td>
                                    <td><span class="win-badge ${b2}">WIN</span></td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                `;
        div.insertAdjacentHTML("beforeend", rowHtml);
      });
      container.appendChild(div);
    });
  });
}

function renderBracket() {
  const grid = document.getElementById("bracketGrid");
  grid.innerHTML = "";

  Object.keys(MATCHES).forEach((mid) => {
    const meta = MATCHES[mid];

    if (mid === "winner_slot") {
      const finalM = appData.tournament.matches.f1;
      const champName = finalM && finalM.winner ? getTeamName(finalM.winner) : "?";
      const cell = document.createElement("div");
      cell.className = "grid-cell";
      cell.style.gridArea = meta.grid;
      cell.innerHTML = `
                <div class="match-card winner-box">
                    <div class="match-title">WINNER</div>
                    <div style="font-size:3rem; font-weight:900;">
                        ${champName}
                    </div>
                </div>
            `;
      grid.appendChild(cell);
      return;
    }

    const m = appData.tournament.matches[mid];
    if (!m) return;

    const { s1, s2 } = getMatchScore(m);

    const cell = document.createElement("div");
    cell.className = "grid-cell";
    cell.style.gridArea = meta.grid;

    cell.innerHTML = `
            <div class="match-card ${m.winner ? "finished" : ""}" id="card-${mid}">
                <div class="match-title">${meta.name}</div>
                <div class="team-row ${m.winner == m.t1 && m.winner ? "winner" : m.winner && m.t1 ? "loser" : ""}">
                    <span>${getTeamName(m.t1)}</span>
                    <span style="font-weight:bold">${s1}</span>
                </div>
                <div class="team-row ${m.winner == m.t2 && m.winner ? "winner" : m.winner && m.t2 ? "loser" : ""}">
                    <span>${getTeamName(m.t2)}</span>
                    <span style="font-weight:bold">${s2}</span>
                </div>
            </div>
        `;
    grid.appendChild(cell);
  });
}

// --- DRAW CONNECTORS ---

function drawConnectors() {
  const svg = document.getElementById("connectorLayer");
  svg.innerHTML = "";
  const content = document.getElementById("bracketContent");
  const cRect = content.getBoundingClientRect();

  const getP = (mid, side) => {
    let el;
    if (mid === "winner_slot") {
      el = document.querySelector(".match-card.winner-box");
    } else {
      el = document.getElementById(`card-${mid}`);
    }
    if (!el) return { x: 0, y: 0 };

    const r = el.getBoundingClientRect();
    const style = window.getComputedStyle(content);
    const matrix = new WebKitCSSMatrix(style.transform);
    const scale = matrix.a || 1;

    const relX = (r.left - cRect.left) / scale;
    const relY = (r.top - cRect.top) / scale;
    const w = r.width / scale;
    const h = r.height / scale;

    if (side === "left") return { x: relX, y: relY + h / 2 };
    if (side === "right") return { x: relX + w, y: relY + h / 2 };
    if (side === "top") return { x: relX + w / 2, y: relY };
    if (side === "bottom") return { x: relX + w / 2, y: relY + h };
    return { x: relX + w / 2, y: relY + h / 2 };
  };

  // [수정] 꺾은선 그리기 (S자 곡선 -> 각진 선으로 롤백)
  const draw = (p1, p2, active) => {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    const midX = (p1.x + p2.x) / 2;
    const d = `M ${p1.x} ${p1.y} L ${midX} ${p1.y} L ${midX} ${p2.y} L ${p2.x} ${p2.y}`;
    path.setAttribute("d", d);
    path.setAttribute("class", `path-line ${active ? "active" : ""}`);
    svg.appendChild(path);
  };

  const m = appData.tournament.matches;

  // QF -> Semi
  draw(getP("q1", "right"), getP("s1", "left"), !!m.q1?.winner);
  draw(getP("q2", "right"), getP("s1", "left"), !!m.q2?.winner);
  draw(getP("q3", "left"), getP("s2", "right"), !!m.q3?.winner);
  draw(getP("q4", "left"), getP("s2", "right"), !!m.q4?.winner);

  // Semi -> Final (각진 선으로 롤백)
  draw(getP("s1", "right"), getP("f1", "left"), !!m.s1?.winner);
  draw(getP("s2", "left"), getP("f1", "right"), !!m.s2?.winner);

  // Prelim -> QF4
  draw(getP("p1", "top"), getP("q4", "bottom"), !!m.p1?.winner);

  // Final -> Winner
  const pF = getP("f1", "top");
  if (document.querySelector(".match-card.winner-box")) {
    const pW = getP("winner_slot", "bottom");
    draw(pF, pW, !!m.f1?.winner);
  }
}

// --- SCALING ---

function fitBracketToScreen() {
  const container = document.getElementById("bracketContainer");
  const content = document.getElementById("bracketContent");

  if (!container || !content) return;

  const availWidth = container.clientWidth - 40;
  const availHeight = container.clientHeight - 40;

  const baseWidth = 1400;
  const baseHeight = 800;

  const scaleX = availWidth / baseWidth;
  const scaleY = availHeight / baseHeight;
  const scale = Math.min(scaleX, scaleY);

  content.style.transform = `translate(-50%, -50%) scale(${scale})`;

  setTimeout(drawConnectors, 0);
}

// --- INITIALIZATION ---

window.addEventListener("resize", () => {
  fitBracketToScreen();
});

fetchTournamentData();
// setInterval(fetchTournamentData, 3000);
