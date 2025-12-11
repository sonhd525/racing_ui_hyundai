const DEFAULT_DATA = {
  config: { totalLaps: 2, wpPerLap: 8, numTrials: 2 },
  teams: [
    {
      id: 1,
      name: "DEFAULT_DUMMY",
      t1_wp: 0,
      t1_time: 0,
      t2_wp: 0,
      t2_time: 0,
    },
  ],
};

let appData = JSON.parse(JSON.stringify(DEFAULT_DATA));
let debounceTimer;

function setStatus(state, msg) {
  const el = document.getElementById("statusBox");
  el.className = "status-indicator";
  el.innerText = msg;
  if (state === "ok") el.classList.add("status-connected");
  else if (state === "sync") el.classList.add("status-syncing");
  else if (state === "error") el.classList.add("status-error");
}

async function fetchFromServer() {
  if (document.activeElement && document.activeElement.tagName === "INPUT") {
    return;
  }
  try {
    const response = await fetch("/data");
    if (!response.ok) throw new Error("Server Error");
    const data = await response.json();
    appData = data;
    renderTable();
    setStatus("ok", "CONNECTED");
  } catch (err) {
    console.error(err);
    setStatus("error", "DISCONNECTED");
  }
}

async function pushToServer() {
  setStatus("sync", "SAVING...");
  try {
    const response = await fetch("/data", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(appData),
    });
    if (!response.ok) throw new Error("Save Failed");
    setTimeout(() => setStatus("ok", "SAVED"), 500);
  } catch (err) {
    console.error(err);
    setStatus("error", "SAVE FAILED");
  }
}

function updateConfig(field, value) {
  const num = parseInt(value);
  if (!isNaN(num) && num > 0) {
    appData.config[field] = num;
    renderTable();
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      pushToServer();
    }, 500);
  }
}

function renderTable() {
  const conf = appData.config || {};
  const totalLaps = conf.totalLaps || 2;
  const wpPerLap = conf.wpPerLap || 8;
  const totalTrials = conf.numTrials || 2;
  const penaltySec = conf.penaltySeconds || 2;

  document.getElementById("totalLaps").value = totalLaps;
  document.getElementById("wpPerLap").value = wpPerLap;
  document.getElementById("numTrials").value = totalTrials;

  const penaltyInput = document.getElementById("penaltySeconds");
  if (penaltyInput) penaltyInput.value = penaltySec;

  const maxWP = totalLaps * wpPerLap;
  document.getElementById("maxWpDisplay").innerText = maxWP;

  // --- Header Generation ---
  const thead = document.querySelector("#scoreTable thead");
  let headerHTML = `
      <tr>
          <th rowspan="2" width="50">RANK</th>
          <th rowspan="2" width="200">TEAM_NAME</th>
  `;

  let subHeaderHTML = "<tr>";

  for (let i = 1; i <= totalTrials; i++) {
    const trialColorClass = i % 2 !== 0 ? "th-t1" : "th-t2";
    headerHTML += `<th colspan="3" class="${trialColorClass}">TRIAL #${i}</th>`;

    subHeaderHTML += `<th class="${trialColorClass}" width="60">WP</th>`;
    subHeaderHTML += `<th class="${trialColorClass}" width="90">TIME</th>`;
    subHeaderHTML += `<th class="${trialColorClass}" width="60">PEN</th>`;
  }

  // Final Score Header
  headerHTML += `
      <th rowspan="2" class="th-best" width="180">FINAL BEST<br><span style="font-size:0.6em;">WP > TIME(+PEN)</span></th>
      <th rowspan="2" class="th-speed" width="120">SPEED</th>
  </tr>`;
  subHeaderHTML += "</tr>";

  thead.innerHTML = headerHTML + subHeaderHTML;

  // --- Data Calculation ---
  const teams = appData.teams || [];
  let minBestTime = 999999;

  teams.forEach((team) => {
    let bestScore = {
      wp: -1,
      finalTime: 999999,
      trialIndex: -1,
      penaltyAdded: 0,
    };

    for (let i = 1; i <= totalTrials; i++) {
      const wpKey = `t${i}_wp`;
      const timeKey = `t${i}_time`;
      const penaltyKey = `t${i}_penalty`;

      const currentWP = parseFloat(team[wpKey] || 0) || 0;
      const rawTime = parseFloat(team[timeKey] || 0) || 0;
      const currentPenaltyCount = parseInt(team[penaltyKey] || 0);

      const penaltyTime = currentPenaltyCount * penaltySec;
      const trialFinalTime = rawTime + penaltyTime;

      if (currentWP > 0 || rawTime > 0) {
        if (currentWP > bestScore.wp) {
          bestScore = {
            wp: currentWP,
            finalTime: trialFinalTime,
            trialIndex: i,
            penaltyAdded: penaltyTime,
          };
        } else if (currentWP === bestScore.wp) {
          if (trialFinalTime < bestScore.finalTime) {
            bestScore = {
              wp: currentWP,
              finalTime: trialFinalTime,
              trialIndex: i,
              penaltyAdded: penaltyTime,
            };
          }
        }
      }
    }

    team.calculatedBest = bestScore;

    if (team.calculatedBest.wp >= maxWP && team.calculatedBest.finalTime > 0) {
      if (team.calculatedBest.finalTime < minBestTime) {
        minBestTime = team.calculatedBest.finalTime;
      }
    }
  });

  // --- Sorting ---
  const sortedTeams = [...teams].sort((a, b) => {
    const aWP = a.calculatedBest.wp === -1 ? -1 : a.calculatedBest.wp;
    const bWP = b.calculatedBest.wp === -1 ? -1 : b.calculatedBest.wp;

    if (bWP !== aWP) {
      return bWP - aWP;
    }
    return a.calculatedBest.finalTime - b.calculatedBest.finalTime;
  });

  // --- Body Generation ---
  const tbody = document.getElementById("tableBody");
  tbody.innerHTML = "";

  let currentRank = 0;

  sortedTeams.forEach((team) => {
    const tr = document.createElement("tr");

    // Rank & Best Display Logic
    let bestDisplayHTML = "";
    let speedBarHTML = "";
    let rankDisplay = "-";

    if (team.calculatedBest.wp !== -1) {
      currentRank++;
      rankDisplay = currentRank;

      const isFinished = team.calculatedBest.wp >= maxWP;
      const penaltyText =
        team.calculatedBest.penaltyAdded > 0
          ? `<small class="penalty-diff">(+${team.calculatedBest.penaltyAdded})</small>`
          : "";

      if (isFinished) {
        const avgTime = team.calculatedBest.finalTime / totalLaps;
        bestDisplayHTML = `
                <span class="final-time-text">${team.calculatedBest.finalTime.toFixed(
                  2
                )}</span>
                ${penaltyText}
                <div style="margin-top:2px;">
                    <span class="finished-badge">DONE</span>
                </div>
            `;
        // Speed Bar
        let barWidth = 0;
        if (minBestTime !== 999999 && team.calculatedBest.finalTime > 0) {
          barWidth = (minBestTime / team.calculatedBest.finalTime) * 100;
        }
        speedBarHTML = `
                <div class="speed-bar-container">
                    <div class="speed-bar" style="width: ${barWidth}%;"></div>
                </div>`;
      } else {
        bestDisplayHTML = `
                WP:${team.calculatedBest.wp} 
                <br>
                <span style="color:#aaa; font-size:0.9em;">
                    ${team.calculatedBest.finalTime.toFixed(2)}
                </span>
                ${penaltyText}
            `;
        speedBarHTML = `<span style="color:#333;">...</span>`;
      }
    } else {
      bestDisplayHTML = '<span style="color:#444">-</span>';
      speedBarHTML = "";
    }

    // Trial Columns Generation
    let trialCellsHTML = "";
    for (let i = 1; i <= totalTrials; i++) {
      const trialClass = i % 2 !== 0 ? "td-t1" : "td-t2";
      const wpKey = `t${i}_wp`;
      const timeKey = `t${i}_time`;
      const penaltyKey = `t${i}_penalty`;

      const currentWP = team[wpKey] || 0;
      const currentTime = team[timeKey] || 0;
      const currentPenalty = team[penaltyKey] || 0; // 0, 1, 2, 3

      let levelClass = "";
      if (currentPenalty === 1) levelClass = "penalty-level-1";
      else if (currentPenalty === 2) levelClass = "penalty-level-2";
      else if (currentPenalty >= 3) levelClass = "penalty-level-3";

      let squaresHTML = "";
      for (let p = 1; p <= 3; p++) {
        const activeClass = p <= currentPenalty ? "active" : "";
        squaresHTML += `<div class="penalty-dot ${activeClass}"></div>`;
      }

      trialCellsHTML += `
            <td class="${trialClass}">
                <input type="number" class="num-input" value="${currentWP}" 
                        onchange="updateData(${team.id}, '${wpKey}', this.value)">
            </td>
            <td class="${trialClass}">
                <input type="number" class="num-input" value="${currentTime}" 
                        onchange="updateData(${team.id}, '${timeKey}', this.value)">
            </td>
            <td class="${trialClass}" style="vertical-align:middle;">
                <div class="penalty-container ${levelClass}" 
                     onclick="togglePenalty(${team.id}, '${penaltyKey}', ${currentPenalty})">
                    ${squaresHTML}
                </div>
            </td>
        `;
    }

    tr.innerHTML = `
            <td class="rank-cell">${rankDisplay}</td>
            <td>
                <input type="text" class="data-input" value="${team.name}" 
                       onchange="updateData(${team.id}, 'name', this.value)">
            </td>
            ${trialCellsHTML}
            <td class="result-cell">${bestDisplayHTML}</td>
            <td class="speed-cell">${speedBarHTML}</td>
        `;
    tbody.appendChild(tr);
  });
}

function togglePenalty(teamId, key, currentVal) {
  let nextVal = currentVal + 1;
  if (nextVal > 3) nextVal = 0;
  updateData(teamId, key, nextVal);
}

function updateData(id, field, value) {
  const team = appData.teams.find((t) => t.id === id);
  if (team) {
    if (field === "name") {
      team[field] = value;
    } else {
      team[field] = parseFloat(value) || 0;
    }
  }
  renderTable();
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    pushToServer();
  }, 500);
}

fetchFromServer();
setInterval(fetchFromServer, 3000);
