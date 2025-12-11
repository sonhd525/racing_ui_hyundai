let appData = {
  teams: [],
  config: { totalLaps: 3, wpPerLap: 8 }, // Default
  tournament: { matches: {}, rankings: {} },
};

// [수정 3] 승패 판정을 위한 상세 데이터 구조가 필요함.
// 기존 matches 구조: { r1: winnerId, r2: winnerId ... }
// 확장: matches.details = { r1: { t1: {wp, time, warn}, t2: {...} }, ... }
// 이를 위해 fetch 후 데이터 마이그레이션 혹은 체크 로직 필요.

const MATCHES = {
  // Center
  winner_slot: { name: "CHAMPION", grid: "1 / 3 / 2 / 4" },
  f1: { name: "FINAL MATCH", next: null, nextSlot: null, grid: "2 / 3 / 3 / 4" },
  // Left
  q1: { name: "QF #1 (2v7)", next: "s1", nextSlot: "t1", grid: "3 / 1 / 4 / 2" },
  q2: { name: "QF #2 (3v6)", next: "s1", nextSlot: "t2", grid: "5 / 1 / 6 / 2" },
  s1: { name: "SEMI #1", next: "f1", nextSlot: "t1", grid: "4 / 2 / 5 / 3" },
  // Right
  q3: { name: "QF #3 (4v5)", next: "s2", nextSlot: "t1", grid: "3 / 5 / 4 / 6" },
  q4: { name: "QF #4 (1vP)", next: "s2", nextSlot: "t2", grid: "5 / 5 / 6 / 6" },
  s2: { name: "SEMI #2", next: "f1", nextSlot: "t2", grid: "4 / 4 / 5 / 5" },
  // Prelim
  p1: { name: "PRELIM (8v9)", next: "q4", nextSlot: "t2", grid: "6 / 5 / 7 / 6" },
};

const INPUT_GROUPS = [
  { title: "PRELIMINARY", ids: ["p1"] },
  { title: "QUARTER-FINALS", ids: ["q1", "q2", "q3", "q4"] },
  { title: "SEMI-FINALS", ids: ["s1", "s2"] },
  { title: "FINAL", ids: ["f1"] },
];

let debounceTimer;

async function fetchTournamentData() {
  try {
    // [중요] Config도 가져와야 MaxWP 계산 가능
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
    console.error(e);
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
    el.className = "status-fixed";
    el.style.borderColor = "var(--red)";
    el.style.color = "var(--red)";
  }
}

function getTeamName(id) {
  if (!id) return "-";
  const t = appData.teams.find((x) => x.id == id);
  return t ? t.name : "UNKNOWN";
}

// [수정 3] 승패 판정 로직 (Rules Implementation)
function calcSetWinner(t1Rec, t2Rec) {
  // Rec: { wp, time, warn }
  const maxWP = appData.config.totalLaps * appData.config.wpPerLap;

  // Default values
  const w1 = parseFloat(t1Rec?.wp || 0);
  const time1 = parseFloat(t1Rec?.time || 0);
  const warn1 = parseInt(t1Rec?.warn || 0);

  const w2 = parseFloat(t2Rec?.wp || 0);
  const time2 = parseFloat(t2Rec?.time || 0);
  const warn2 = parseInt(t2Rec?.warn || 0);

  // Check Finished
  // 완주 조건: WP >= MaxWP.
  // 실제 입력 편의를 위해 WP가 MaxWP 이상이면 완주로 간주.
  const f1 = w1 >= maxWP;
  const f2 = w2 >= maxWP;

  // Logic:
  // 1. Both Finished -> Compare Time (Lower wins)
  // 2. Else -> Compare WP (Higher wins)
  // 3. WP Tied -> Compare Warning (Lower wins)

  if (f1 && f2) {
    if (time1 < time2) return 1; // T1 Wins
    if (time2 < time1) return 2; // T2 Wins
    return 0; // Draw (Warning check? Rule says Time priority for finishers)
  }

  // Not both finished
  if (w1 > w2) return 1;
  if (w2 > w1) return 2;

  // WP Tied
  if (warn1 < warn2) return 1;
  if (warn2 < warn1) return 2;

  return 0; // Absolute Draw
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

// [수정 3] 입력값 변경 핸들러
function updateDetail(mid, rid, tid, field, val) {
  const m = appData.tournament.matches[mid];
  if (!m || !tid) return;

  if (!m.details) m.details = { r1: {}, r2: {}, r3: {} };
  if (!m.details[`r${rid}`]) m.details[`r${rid}`] = {};
  if (!m.details[`r${rid}`][tid]) m.details[`r${rid}`][tid] = {};

  m.details[`r${rid}`][tid][field] = val;

  // Recalculate Set Winner
  const t1Id = m.t1;
  const t2Id = m.t2;
  const rec1 = m.details[`r${rid}`][t1Id];
  const rec2 = m.details[`r${rid}`][t2Id];

  const winCode = calcSetWinner(rec1, rec2); // 1, 2, or 0
  let winnerId = null;
  if (winCode === 1) winnerId = t1Id;
  if (winCode === 2) winnerId = t2Id;

  m[`r${rid}`] = winnerId; // Update set winner

  // Recalculate Match Winner (Best of 3)
  const { s1, s2 } = getMatchScore(m);
  let matchWinner = null;
  if (s1 >= 2) matchWinner = t1Id;
  else if (s2 >= 2) matchWinner = t2Id;

  m.winner = matchWinner;

  // Propagate
  const meta = MATCHES[mid];
  if (meta.next) {
    const nextM = appData.tournament.matches[meta.next];
    if (nextM) {
      nextM[meta.nextSlot] = matchWinner;
      // Validate next match winner consistency
      if (nextM.winner && nextM.winner != nextM.t1 && nextM.winner != nextM.t2) {
        nextM.winner = null;
      }
    }
  }

  renderAll();
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(pushToServer, 800);
}

// --- RENDER ---

function renderAll() {
  renderInputs();
  renderBracket();
  setTimeout(drawConnectors, 50);
  // window.onresize = drawConnectors;
}

function renderInputs() {
  const map = {
    PRELIMINARY: "input-prelim",
    "QUARTER-FINALS": "input-qf",
    "SEMI-FINALS": "input-sf",
    FINAL: "input-final",
  };

  INPUT_GROUPS.forEach((group) => {
    const container = document.getElementById(map[group.title]);
    container.innerHTML = "";

    group.ids.forEach((mid) => {
      const m = appData.tournament.matches[mid];
      const meta = MATCHES[mid];
      const { s1, s2 } = getMatchScore(m);

      const div = document.createElement("div");
      div.className = "match-input-box";

      // Header
      div.innerHTML = `
                <div class="match-header-row">
                    <span style="color:var(--cyan); font-weight:bold;">${meta.name}</span>
                    <span style="color:var(--magenta); font-weight:bold; font-size:1.2rem;">${s1} : ${s2}</span>
                </div>
            `;

      // Race Rows
      [1, 2, 3].forEach((rid) => {
        const w = m[`r${rid}`];
        const t1 = m.t1;
        const t2 = m.t2;

        // Get values
        const d1 = m.details?.[`r${rid}`]?.[t1] || {};
        const d2 = m.details?.[`r${rid}`]?.[t2] || {};

        // Helper for inputs
        const inp = (pid, f, v) => `
                    <input type="number" class="record-input" 
                        value="${v || ""}" 
                        onchange="updateDetail('${mid}', ${rid}, ${pid}, '${f}', this.value)"
                        placeholder="${f.toUpperCase()}">
                `;

        // Badge Logic
        const b1 = w && w == t1 ? "active" : "";
        const b2 = w && w == t2 ? "active" : "";

        const rowHtml = `
                    <div style="background:#111; padding:5px; border:1px solid #333;">
                        <div style="font-size:0.75rem; color:#666; margin-bottom:4px; font-weight:bold;">RACE ${rid}</div>
                        <table class="race-table">
                            <thead>
                                <tr>
                                    <th width="35%">TEAM</th>
                                    <th>WP</th>
                                    <th>TIME</th>
                                    <th>WARN</th>
                                    <th>RES</th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr>
                                    <td class="team-name-cell" style="color:${
                                      b1 ? "var(--cyan)" : "white"
                                    }">${getTeamName(t1)}</td>
                                    <td>${inp(t1, "wp", d1.wp)}</td>
                                    <td>${inp(t1, "time", d1.time)}</td>
                                    <td>${inp(t1, "warn", d1.warn)}</td>
                                    <td><span class="win-badge ${b1}">WIN</span></td>
                                </tr>
                                <tr>
                                    <td class="team-name-cell" style="color:${
                                      b2 ? "var(--cyan)" : "white"
                                    }">${getTeamName(t2)}</td>
                                    <td>${inp(t2, "wp", d2.wp)}</td>
                                    <td>${inp(t2, "time", d2.time)}</td>
                                    <td>${inp(t2, "warn", d2.warn)}</td>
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
                    <div class="match-title" style="color:#fff;">WINNER</div>
                    <div style="font-size:1.8rem; color:var(--yellow); font-weight:bold; text-shadow:0 0 10px var(--yellow);">
                        ${champName}
                    </div>
                </div>
            `;
      grid.appendChild(cell);
      return;
    }

    const m = appData.tournament.matches[mid];
    const { s1, s2 } = getMatchScore(m);

    const cell = document.createElement("div");
    cell.className = "grid-cell";
    cell.style.gridArea = meta.grid;

    cell.innerHTML = `
            <div class="match-card ${m.winner ? "finished" : ""}" id="card-${mid}">
                <div class="match-title">${meta.name}</div>
                <div class="team-row ${m.winner == m.t1 && m.winner ? "winner" : m.winner ? "loser" : ""}">
                    <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:80%;">${getTeamName(
                      m.t1
                    )}</span>
                    <span style="font-weight:bold">${s1}</span>
                </div>
                <div class="team-row ${m.winner == m.t2 && m.winner ? "winner" : m.winner ? "loser" : ""}">
                    <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:80%;">${getTeamName(
                      m.t2
                    )}</span>
                    <span style="font-weight:bold">${s2}</span>
                </div>
            </div>
        `;
    grid.appendChild(cell);
  });
}

function drawConnectors() {
  const svg = document.getElementById("connectorLayer");
  svg.innerHTML = "";

  // 기준이 되는 컨테이너 (스케일링 되는 내부 박스)
  const content = document.getElementById("bracketContent");
  const cRect = content.getBoundingClientRect();

  // 현재 적용된 scale 값 역산 (좌표 보정용)
  // transform: scale(...)이 적용되어 있으므로 getBoundingClientRect는 스케일된 값을 반환함.
  // 내부 좌표계(1400x800)로 변환하기 위해 scale 비율을 나눌 필요가 있을 수 있으나,
  // SVG도 같이 scale되므로 내부 상대 좌표만 잘 구하면 됨.

  const getP = (mid, side) => {
    // winner_slot은 ID가 없어서 찾기 힘들 수 있음. bracketGrid 내의 div 순서나 class로 찾아야 함.
    // 여기서는 기존 로직 보완:
    let el;
    if (mid === "winner_slot") {
      el = document.querySelector(".match-card.winner-box");
    } else {
      el = document.getElementById(`card-${mid}`);
    }

    if (!el) return { x: 0, y: 0 };

    const r = el.getBoundingClientRect();

    // 컨테이너(content) 기준 상대 좌표 계산 (스케일링된 상태 그대로 계산 후 SVG 내부 좌표로 사용)
    // SVG가 bracketContent 안에 있고 크기가 100%이므로,
    // (요소 left - 컨테이너 left) / scale 같은 복잡한 식 대신,
    // offsetLeft/Top을 사용하는 것이 훨씬 안전함 (DOM 구조상 같은 부모 내부에 있다면).

    // 하지만 Grid Cell 안에 들어있으므로 offsetParent 계산이 복잡할 수 있음.
    // 가장 확실한 방법: getBoundingClientRect 차이를 구하고, 현재 scale로 나누기.

    // 현재 scale 값 구하기
    const style = window.getComputedStyle(content);
    const matrix = new WebKitCSSMatrix(style.transform);
    const scale = matrix.a || 1; // scaleX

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

  const draw = (p1, p2, active) => {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    // 선 긋기 로직 (꺾이는 선)
    const midX = (p1.x + p2.x) / 2;
    // P1 -> Mid -> Mid -> P2
    const d = `M ${p1.x} ${p1.y} L ${midX} ${p1.y} L ${midX} ${p2.y} L ${p2.x} ${p2.y}`;

    path.setAttribute("d", d);
    path.setAttribute("class", `path-line ${active ? "active" : ""}`);
    svg.appendChild(path);
  };

  const m = appData.tournament.matches;

  // 연결선 그리기 (동일)
  draw(getP("q1", "right"), getP("s1", "left"), !!m.q1.winner);
  draw(getP("q2", "right"), getP("s1", "left"), !!m.q2.winner);
  draw(getP("s1", "right"), getP("f1", "left"), !!m.s1.winner);

  draw(getP("q3", "left"), getP("s2", "right"), !!m.q3.winner);
  draw(getP("q4", "left"), getP("s2", "right"), !!m.q4.winner);
  draw(getP("s2", "left"), getP("f1", "right"), !!m.s2.winner);

  // P1 -> Q4 Bottom
  draw(getP("p1", "top"), getP("q4", "bottom"), !!m.p1.winner);

  // F1 Top -> Winner Box Bottom (Winner Box is usually above F1)
  const pF = getP("f1", "top");
  const pW = getP("winner_slot", "bottom");

  // 만약 winner_slot을 못 찾으면 그냥 위로 긋기
  if (document.querySelector(".match-card.winner-box")) {
    draw(pF, pW, !!m.f1.winner);
  } else {
    draw(pF, { x: pF.x, y: pF.y - 50 }, !!m.f1.winner);
  }
}

function fitBracketToScreen() {
  const container = document.getElementById("bracketContainer");
  const content = document.getElementById("bracketContent");

  if (!container || !content) return;

  // 패딩을 고려하여 가용 너비/높이 계산
  const availWidth = container.clientWidth - 40;
  const availHeight = container.clientHeight - 40;

  // 원본 크기 (CSS에서 설정한 값)
  const baseWidth = 1400;
  const baseHeight = 800;

  // 가로/세로 비율 중 더 작은 쪽으로 맞춤 (contain 방식)
  const scaleX = availWidth / baseWidth;
  const scaleY = availHeight / baseHeight;
  const scale = Math.min(scaleX, scaleY);

  // 스케일 적용
  content.style.transform = `scale(${scale})`;

  // SVG 커넥터 다시 그리기 (위치 좌표가 바뀔 수 있으므로)
  setTimeout(drawConnectors, 0);
}

function renderAll() {
  renderInputs();
  renderBracket();
  // 렌더링 후 스케일링 및 커넥터 그리기 실행
  setTimeout(() => {
    fitBracketToScreen();
    drawConnectors();
  }, 50);
}

// 창 크기 변경 시 자동 조절
window.addEventListener("resize", () => {
  fitBracketToScreen();
  // drawConnectors는 fitBracketToScreen 내부에서 호출됨
});

// ... (기존 drawConnectors 함수 등 하단 코드) ...

fetchTournamentData();
