/* ==========================================================================
   HYDROMONITOR — Frontend Prototype Logic (Vanilla JS + Chart.js)
   NOTE: All sensor telemetry, alerts, historical records, and Fuzzy Logic
   outputs are simulated client-side DEMO DATA for capstone presentation.
   ========================================================================== */

(() => {
  'use strict';

  /* ------------------------------------------------------------------------
     1. DEMO CREDENTIALS & APPLICATION STATE
  ------------------------------------------------------------------------ */
  const DEMO_CREDENTIALS = {
    usernames: ['admin', 'admin@hydromonitor.demo'],
    password: 'hydro2026'
  };

  const DEFAULT_THRESHOLDS = {
    minNormalRpm: 115,
    minNormalVolt: 11.8,
    lowBatteryVolt: 12.1,
    critBatteryVolt: 11.4
  };

  const SCENARIO_PROFILES = {
    normal: {
      label: 'Normal Flow (Good)',
      rpm: [134, 152],
      volt: [12.3, 13.0],
      curr: [2.5, 3.1],
      batt: [12.6, 13.1],
      espOnline: true,
      netOnline: true
    },
    slow: {
      label: 'Low Water Flow (Moderate)',
      rpm: [72, 96],
      volt: [9.4, 10.9],
      curr: [1.3, 1.9],
      batt: [11.8, 12.1],
      espOnline: true,
      netOnline: true
    },
    low_battery: {
      label: 'Low Battery (Warning)',
      rpm: [102, 118],
      volt: [11.0, 11.7],
      curr: [1.8, 2.2],
      batt: [11.0, 11.4],
      espOnline: true,
      netOnline: true
    },
    stopped: {
      label: 'Turbine Stopped (Poor)',
      rpm: [0, 4],
      volt: [0.0, 0.4],
      curr: [0.0, 0.1],
      batt: [11.2, 11.5],
      espOnline: true,
      netOnline: true
    },
    offline: {
      label: 'ESP32 Disconnected',
      rpm: [0, 0],
      volt: [0.0, 0.0],
      curr: [0.0, 0.0],
      batt: [12.4, 12.4],
      espOnline: false,
      netOnline: false
    }
  };

  const state = {
    isAuthenticated: false,
    activePage: 'dashboard',
    user: {
      name: 'Engr. Alex Rivera',
      email: 'admin@hydromonitor.demo',
      site: 'Barangay Riverside Emergency Shelter #1'
    },
    scenario: 'normal',
    autoUpdate: true,
    updateIntervalMs: 3000,
    timerId: null,
    thresholds: { ...DEFAULT_THRESHOLDS },

    // Current simulated live sensor readings (DEMO DATA)
    telemetry: {
      rpm: 142,
      voltage: 12.6,
      current: 2.8,
      power: 35.3,
      battery: 12.8,
      totalEnergyKwh: 1.24,
      espOnline: true,
      netOnline: true
    },
    prevTelemetry: {
      rpm: 140,
      voltage: 12.4,
      current: 2.7,
      power: 33.8,
      battery: 12.7
    },

    // Rolling live series for charts & packet log
    liveStream: {
      labels: [],
      rpm: [],
      voltage: [],
      power: [],
      battery: []
    },
    packetLogs: [],

    // Fuzzy Logic page interactive toggle
    fuzzyManualMode: false,

    // Historical records view state
    histPeriod: 'daily',
    histFilter: {
      startDate: '',
      endDate: '',
      perf: 'all'
    },

    // Alerts state
    alertFilter: 'all',
    alerts: []
  };

  // Chart.js instances registry
  const charts = {
    dashPowerTrend: null,
    dashStability: null,
    monLive: null,
    histPower: null,
    histBattery: null
  };

  /* ------------------------------------------------------------------------
     2. SAMPLE HISTORICAL DATASETS (CLIENT-SIDE DEMO DATA ONLY)
  ------------------------------------------------------------------------ */
  const HISTORICAL_DATA = {
    daily: [
      { date: '2026-11-22', label: 'Nov 22', rpm: 138, voltage: 12.4, current: 2.6, power: 32.2, battery: 12.7, perf: 'Good Performance' },
      { date: '2026-11-23', label: 'Nov 23', rpm: 145, voltage: 12.7, current: 2.9, power: 36.8, battery: 12.9, perf: 'Good Performance' },
      { date: '2026-11-24', label: 'Nov 24', rpm: 126, voltage: 12.1, current: 2.4, power: 29.0, battery: 12.5, perf: 'Good Performance' },
      { date: '2026-11-25', label: 'Nov 25', rpm: 92,  voltage: 10.6, current: 1.7, power: 18.0, battery: 12.0, perf: 'Moderate Performance' },
      { date: '2026-11-26', label: 'Nov 26', rpm: 84,  voltage: 10.1, current: 1.5, power: 15.2, battery: 11.8, perf: 'Moderate Performance' },
      { date: '2026-11-27', label: 'Nov 27', rpm: 38,  voltage: 5.4,  current: 0.7, power: 3.8,  battery: 11.3, perf: 'Poor Performance' },
      { date: '2026-11-28', label: 'Nov 28', rpm: 118, voltage: 11.9, current: 2.3, power: 27.4, battery: 12.2, perf: 'Good Performance' },
      { date: '2026-11-29', label: 'Nov 29', rpm: 149, voltage: 12.8, current: 3.0, power: 38.4, battery: 12.8, perf: 'Good Performance' },
      { date: '2026-11-30', label: 'Nov 30', rpm: 154, voltage: 12.9, current: 3.1, power: 40.0, battery: 13.0, perf: 'Good Performance' },
      { date: '2026-12-01', label: 'Dec 01', rpm: 141, voltage: 12.5, current: 2.8, power: 35.0, battery: 12.8, perf: 'Good Performance' },
      { date: '2026-12-02', label: 'Dec 02', rpm: 98,  voltage: 10.9, current: 1.9, power: 20.7, battery: 12.1, perf: 'Moderate Performance' },
      { date: '2026-12-03', label: 'Dec 03', rpm: 136, voltage: 12.4, current: 2.7, power: 33.5, battery: 12.6, perf: 'Good Performance' },
      { date: '2026-12-04', label: 'Dec 04', rpm: 147, voltage: 12.7, current: 2.9, power: 36.8, battery: 12.9, perf: 'Good Performance' },
      { date: '2026-12-05', label: 'Dec 05', rpm: 142, voltage: 12.6, current: 2.8, power: 35.3, battery: 12.8, perf: 'Good Performance' }
    ],
    weekly: [
      { date: '2026-10-18', label: 'Wk 42 (Oct 18)', rpm: 128, voltage: 12.2, current: 2.5, power: 30.5, battery: 12.6, perf: 'Good Performance' },
      { date: '2026-10-25', label: 'Wk 43 (Oct 25)', rpm: 135, voltage: 12.4, current: 2.7, power: 33.5, battery: 12.7, perf: 'Good Performance' },
      { date: '2026-11-01', label: 'Wk 44 (Nov 01)', rpm: 94,  voltage: 10.8, current: 1.8, power: 19.4, battery: 12.0, perf: 'Moderate Performance' },
      { date: '2026-11-08', label: 'Wk 45 (Nov 08)', rpm: 141, voltage: 12.6, current: 2.8, power: 35.3, battery: 12.8, perf: 'Good Performance' },
      { date: '2026-11-15', label: 'Wk 46 (Nov 15)', rpm: 52,  voltage: 7.2,  current: 1.0, power: 7.2,  battery: 11.4, perf: 'Poor Performance' },
      { date: '2026-11-22', label: 'Wk 47 (Nov 22)', rpm: 132, voltage: 12.3, current: 2.6, power: 32.0, battery: 12.6, perf: 'Good Performance' },
      { date: '2026-11-29', label: 'Wk 48 (Nov 29)', rpm: 119, voltage: 11.8, current: 2.3, power: 27.1, battery: 12.3, perf: 'Moderate Performance' },
      { date: '2026-12-05', label: 'Wk 49 (Dec 05)', rpm: 143, voltage: 12.6, current: 2.8, power: 35.3, battery: 12.8, perf: 'Good Performance' }
    ],
    monthly: [
      { date: '2026-07-01', label: 'Jul 2026', rpm: 124, voltage: 12.0, current: 2.4, power: 28.8, battery: 12.5, perf: 'Good Performance' },
      { date: '2026-08-01', label: 'Aug 2026', rpm: 148, voltage: 12.8, current: 3.0, power: 38.4, battery: 12.9, perf: 'Good Performance' },
      { date: '2026-09-01', label: 'Sep 2026', rpm: 152, voltage: 12.9, current: 3.1, power: 40.0, battery: 13.0, perf: 'Good Performance' },
      { date: '2026-10-01', label: 'Oct 2026', rpm: 104, voltage: 11.1, current: 2.0, power: 22.2, battery: 12.1, perf: 'Moderate Performance' },
      { date: '2026-11-01', label: 'Nov 2026', rpm: 117, voltage: 11.7, current: 2.2, power: 25.7, battery: 12.3, perf: 'Moderate Performance' },
      { date: '2026-12-01', label: 'Dec 2026', rpm: 140, voltage: 12.5, current: 2.8, power: 35.0, battery: 12.8, perf: 'Good Performance' }
    ]
  };

  function createInitialAlerts() {
    return [
      {
        id: 'al-1',
        type: 'normal',
        title: 'System Operating Normally',
        message: 'Turbine RPM (142 RPM), DC voltage (12.6 V), and shelter battery reserve (12.8 V) are within nominal parameters.',
        time: 'Just now',
        unread: false
      },
      {
        id: 'al-2',
        type: 'warning',
        title: 'Low Turbine RPM',
        message: 'Water intake speed briefly dipped to 82 RPM due to channel debris; performance shifted to Moderate.',
        time: '18 mins ago',
        unread: true
      },
      {
        id: 'al-3',
        type: 'warning',
        title: 'Low Battery Voltage',
        message: 'Shelter battery bank reached 11.7 V during evening peak LED lighting load before recharging.',
        time: '1 hour ago',
        unread: true
      },
      {
        id: 'al-4',
        type: 'critical',
        title: 'Poor Performance',
        message: 'Simulated Fuzzy Logic score fell below 45 pts during low-flow stress test. Check intake channel.',
        time: '3 hours ago',
        unread: true
      },
      {
        id: 'al-5',
        type: 'critical',
        title: 'Turbine Stopped',
        message: 'Zero rotation (0 RPM) recorded during scheduled blade maintenance check.',
        time: 'Yesterday, 06:15 PM',
        unread: false
      },
      {
        id: 'al-6',
        type: 'critical',
        title: 'ESP32 Disconnected',
        message: 'Simulated telemetry heartbeat lost for 45 seconds before Wi-Fi reconnection succeeded.',
        time: 'Yesterday, 02:40 PM',
        unread: false
      }
    ];
  }

  /* ------------------------------------------------------------------------
     3. UTILITY HELPERS
  ------------------------------------------------------------------------ */
  const $ = (id) => document.getElementById(id);

  function clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  function randomInRange(min, max) {
    return min + Math.random() * (max - min);
  }

  function formatTimeShort(date = new Date()) {
    return date.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
  }

  function showToast(message, type = 'info') {
    const container = $('toast-container');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(-8px)';
      toast.style.transition = 'all 0.25s ease';
      setTimeout(() => toast.remove(), 260);
    }, 3200);
  }

  /* ------------------------------------------------------------------------
     4. SIMULATED FUZZY LOGIC ENGINE (JAVASCRIPT DEMO ONLY)
  ------------------------------------------------------------------------ */
  // Trapezoidal / triangular membership helper
  function trapmf(x, a, b, c, d) {
    if (x <= a || x >= d) return 0;
    if (x >= b && x <= c) return 1;
    if (x > a && x < b) return (x - a) / (b - a);
    return (d - x) / (d - c);
  }

  function trimf(x, a, b, c) {
    if (x <= a || x >= c) return 0;
    if (x === b) return 1;
    return x < b ? (x - a) / (b - a) : (c - x) / (c - b);
  }

  function evaluateSimulatedFuzzyLogic(rpm, volt, batt) {
    const t = state.thresholds;
    const minRpm = t.minNormalRpm;
    const minVolt = t.minNormalVolt;
    const lowBatt = t.lowBatteryVolt;
    const critBatt = t.critBatteryVolt;

    // 1. Fuzzification — Membership degrees [0..1]
    const rpmLow = trapmf(rpm, -1, 0, Math.max(30, minRpm * 0.42), Math.max(65, minRpm * 0.72));
    const rpmMed = trimf(rpm, Math.max(40, minRpm * 0.45), minRpm * 0.82, minRpm * 1.08);
    const rpmHigh = trapmf(rpm, minRpm * 0.88, minRpm * 1.05, 250, 260);

    const voltLow = trapmf(volt, -1, 0, Math.max(4.5, minVolt * 0.6), Math.max(8.5, minVolt * 0.8));
    const voltMed = trimf(volt, Math.max(6.5, minVolt * 0.62), minVolt * 0.88, minVolt * 1.04);
    const voltHigh = trapmf(volt, minVolt * 0.92, minVolt * 1.02, 18, 20);

    const battCrit = trapmf(batt, 0, 9.0, critBatt, critBatt + 0.45);
    const battLow = trimf(batt, critBatt + 0.1, (critBatt + lowBatt) / 2 + 0.15, lowBatt + 0.35);
    const battNorm = trapmf(batt, lowBatt - 0.05, lowBatt + 0.35, 15.0, 16.0);

    // 2. Rule Evaluation (Mamdani-inspired simplified JS rules)
    const rules = [
      {
        text: 'IF RPM is Normal AND Voltage is Normal AND Battery is Normal → Good Performance',
        strength: Math.min(rpmHigh, voltHigh, battNorm),
        output: 92
      },
      {
        text: 'IF RPM is Normal AND Voltage is Normal AND Battery is Low → Moderate-High Performance',
        strength: Math.min(rpmHigh, voltHigh, battLow),
        output: 72
      },
      {
        text: 'IF RPM is Moderate AND Voltage is Moderate → Moderate Performance',
        strength: Math.min(rpmMed, voltMed),
        output: 60
      },
      {
        text: 'IF RPM is Normal AND Voltage is Moderate → Moderate Performance',
        strength: Math.min(rpmHigh, voltMed),
        output: 68
      },
      {
        text: 'IF RPM is Moderate AND Battery is Normal → Moderate Performance',
        strength: Math.min(rpmMed, battNorm),
        output: 64
      },
      {
        text: 'IF Battery is Critical → Poor Performance (Shelter Backup At Risk)',
        strength: battCrit,
        output: 28
      },
      {
        text: 'IF RPM is Low OR Voltage is Low → Poor Performance',
        strength: Math.max(rpmLow, voltLow),
        output: 22
      }
    ];

    // 3. Defuzzification (Weighted average centroid approximation)
    let weightedSum = 0;
    let totalWeight = 0;
    rules.forEach((r) => {
      if (r.strength > 0) {
        weightedSum += r.strength * r.output;
        totalWeight += r.strength;
      }
    });

    // Fallback linear blend if edge values sit between sets
    let score = totalWeight > 0
      ? weightedSum / totalWeight
      : clamp((rpm / 150) * 40 + (volt / 13) * 35 + ((batt - 10.5) / 2.5) * 25, 0, 100);

    // Bonus polish for strong nominal readings so score feels responsive
    if (rpm >= minRpm && volt >= minVolt && batt >= lowBatt + 0.2) {
      score = clamp(score + clamp((rpm - minRpm) * 0.08, 0, 5), 76, 97);
    }
    if (rpm <= 5 && volt <= 0.6) {
      score = clamp(batt >= 12.2 ? 18 : 8, 5, 22);
    }

    score = Number(clamp(score, 0, 100).toFixed(1));

    let classification = 'Poor Performance';
    let shortLabel = 'Poor';
    let level = 'poor';
    let subtitle = 'Low hydro generation or critical battery reserve — action required';
    let explanation = '';

    if (score >= 75) {
      classification = 'Good Performance';
      shortLabel = 'Good';
      level = 'good';
      subtitle = 'Optimal hydro generation & healthy shelter battery reserve';
      explanation = `Simulated Fuzzy Logic evaluated RPM (${rpm} RPM), DC voltage (${volt.toFixed(1)} V), and battery (${batt.toFixed(1)} V) as nominal. The micro-hydropower unit reliably powers shelter LED lighting while maintaining battery charge.`;
    } else if (score >= 45) {
      classification = 'Moderate Performance';
      shortLabel = 'Moderate';
      level = 'moderate';
      subtitle = 'Reduced water flow or lowered battery margin — monitor closely';
      explanation = `Simulated inputs indicate moderate output (${rpm} RPM, ${volt.toFixed(1)} V, Battery ${batt.toFixed(1)} V). Shelter lighting remains operational via battery buffering, though water intake flow or charge level should be monitored.`;
    } else {
      classification = 'Poor Performance';
      shortLabel = 'Poor';
      level = 'poor';
      subtitle = 'Insufficient turbine output or critical battery voltage detected';
      explanation = `Simulated inputs dropped into critical ranges (${rpm} RPM, ${volt.toFixed(1)} V, Battery ${batt.toFixed(1)} V). Check the recyclable waterwheel for blockage, inspect generator leads, and conserve shelter lighting power.`;
    }

    const activeRules = rules
      .filter((r) => r.strength > 0.02)
      .sort((a, b) => b.strength - a.strength)
      .slice(0, 4);

    return {
      score,
      classification,
      shortLabel,
      level,
      subtitle,
      explanation,
      memberships: {
        rpm: { low: rpmLow, med: rpmMed, high: rpmHigh },
        volt: { low: voltLow, med: voltMed, high: voltHigh },
        batt: { low: battCrit, med: battLow, high: battNorm }
      },
      activeRules
    };
  }

  /* ------------------------------------------------------------------------
     5. DERIVED STATUS HELPERS
  ------------------------------------------------------------------------ */
  function getTurbineStatus(rpm, espOnline) {
    if (!espOnline) return { text: 'Stopped', key: 'stopped', sub: 'No ESP32 telemetry link' };
    if (rpm <= 12) return { text: 'Stopped', key: 'stopped', sub: 'Zero or stalled rotation' };
    if (rpm < state.thresholds.minNormalRpm) return { text: 'Slow', key: 'slow', sub: 'Below nominal flow speed' };
    return { text: 'Running', key: 'running', sub: 'Optimal hydro rotation' };
  }

  function getBatteryStatus(battVolt) {
    if (battVolt <= state.thresholds.critBatteryVolt) {
      return { text: 'Critical', cls: 'poor', barCls: 'coral', pct: clamp(Math.round(((battVolt - 10.2) / 3.0) * 100), 8, 28) };
    }
    if (battVolt <= state.thresholds.lowBatteryVolt) {
      return { text: 'Low', cls: 'moderate', barCls: 'amber', pct: clamp(Math.round(((battVolt - 10.2) / 3.0) * 100), 30, 58) };
    }
    return { text: 'Normal', cls: 'good', barCls: 'emerald', pct: clamp(Math.round(((battVolt - 10.2) / 3.0) * 100), 62, 98) };
  }

  /* ------------------------------------------------------------------------
     6. LIVE SIMULATION STEP
  ------------------------------------------------------------------------ */
  function seedLiveStream() {
    state.liveStream = { labels: [], rpm: [], voltage: [], power: [], battery: [] };
    const now = Date.now();
    for (let i = 11; i >= 0; i--) {
      const t = new Date(now - i * state.updateIntervalMs);
      const rpm = Math.round(randomInRange(132, 150));
      const voltage = Number(randomInRange(12.2, 12.9).toFixed(1));
      const current = Number(randomInRange(2.5, 3.0).toFixed(1));
      const power = Number((voltage * current).toFixed(1));
      const battery = Number(randomInRange(12.6, 12.9).toFixed(1));
      state.liveStream.labels.push(formatTimeShort(t));
      state.liveStream.rpm.push(rpm);
      state.liveStream.voltage.push(voltage);
      state.liveStream.power.push(power);
      state.liveStream.battery.push(battery);
    }
    state.packetLogs = [
      {
        time: formatTimeShort(),
        offline: false,
        text: '{"device":"ESP32-HYDRO-01","rpm":142,"v":12.6,"i":2.8,"p":35.3,"batt":12.8,"mode":"DEMO"}'
      }
    ];
  }

  function stepSimulation() {
    const profile = SCENARIO_PROFILES[state.scenario] || SCENARIO_PROFILES.normal;

    state.prevTelemetry = {
      rpm: state.telemetry.rpm,
      voltage: state.telemetry.voltage,
      current: state.telemetry.current,
      power: state.telemetry.power,
      battery: state.telemetry.battery
    };

    const nextRpm = Math.round(randomInRange(profile.rpm[0], profile.rpm[1]));
    const nextVolt = Number(randomInRange(profile.volt[0], profile.volt[1]).toFixed(1));
    const nextCurr = Number(randomInRange(profile.curr[0], profile.curr[1]).toFixed(1));
    const nextPower = Number((nextVolt * nextCurr).toFixed(1));
    const nextBatt = Number(randomInRange(profile.batt[0], profile.batt[1]).toFixed(1));

    // Accumulate realistic tiny energy increment (Wh -> kWh)
    const energyDeltaKwh = (nextPower * (state.updateIntervalMs / 3600000)) * 20; // slightly accelerated for visual demo feedback
    state.telemetry = {
      rpm: nextRpm,
      voltage: nextVolt,
      current: nextCurr,
      power: nextPower,
      battery: nextBatt,
      totalEnergyKwh: Number((state.telemetry.totalEnergyKwh + energyDeltaKwh).toFixed(3)),
      espOnline: profile.espOnline,
      netOnline: profile.netOnline
    };

    // Push into rolling live buffers (keep last 14 points)
    const timeLabel = formatTimeShort();
    state.liveStream.labels.push(timeLabel);
    state.liveStream.rpm.push(nextRpm);
    state.liveStream.voltage.push(nextVolt);
    state.liveStream.power.push(nextPower);
    state.liveStream.battery.push(nextBatt);

    if (state.liveStream.labels.length > 14) {
      state.liveStream.labels.shift();
      state.liveStream.rpm.shift();
      state.liveStream.voltage.shift();
      state.liveStream.power.shift();
      state.liveStream.battery.shift();
    }

    // Add simulated packet log entry
    state.packetLogs.unshift({
      time: timeLabel,
      offline: !profile.espOnline,
      text: profile.espOnline
        ? `{"device":"ESP32-HYDRO-01","rpm":${nextRpm},"v":${nextVolt},"i":${nextCurr},"p":${nextPower},"batt":${nextBatt},"mode":"DEMO"}`
        : '{"error":"ESP32_HEARTBEAT_TIMEOUT","status":"DISCONNECTED","mode":"DEMO"}'
    });
    if (state.packetLogs.length > 12) {
      state.packetLogs.pop();
    }

    renderAllLiveViews();
  }

  function startSimulationTimer() {
    stopSimulationTimer();
    if (!state.autoUpdate) return;
    state.timerId = setInterval(stepSimulation, state.updateIntervalMs);
  }

  function stopSimulationTimer() {
    if (state.timerId) {
      clearInterval(state.timerId);
      state.timerId = null;
    }
  }

  function setScenario(newScenario, notify = true) {
    state.scenario = newScenario;
    // Sync all scenario selects
    ['dash-scenario-select', 'mon-scenario-select', 'set-scenario'].forEach((id) => {
      const el = $(id);
      if (el) el.value = newScenario;
    });

    stepSimulation();

    // Generate corresponding simulated alert so the user sees immediate cross-page reactivity
    if (notify) {
      const alertMap = {
        normal: {
          type: 'normal',
          title: 'System Operating Normally',
          message: 'Switched demo scenario to Normal Flow. All simulated micro-hydro readings are healthy.'
        },
        slow: {
          type: 'warning',
          title: 'Low Turbine RPM',
          message: 'Simulated low water flow reduced turbine RPM below nominal threshold.'
        },
        low_battery: {
          type: 'warning',
          title: 'Low Battery Voltage',
          message: 'Simulated battery bank voltage dropped into Low/Critical warning range.'
        },
        stopped: {
          type: 'critical',
          title: 'Turbine Stopped',
          message: 'Simulated turbine stall detected (0–4 RPM). Fuzzy Logic flagged Poor Performance.'
        },
        offline: {
          type: 'critical',
          title: 'ESP32 Disconnected',
          message: 'Simulated ESP32 microcontroller connection lost. Dashboard switched to Offline status.'
        }
      };

      const info = alertMap[newScenario];
      if (info) {
        addAlert(info.type, info.title, info.message);
        showToast(`Demo Scenario: ${SCENARIO_PROFILES[newScenario].label}`, info.type === 'critical' ? 'error' : info.type === 'warning' ? 'warning' : 'success');
      }
    }
  }

  /* ------------------------------------------------------------------------
     7. RENDERING FUNCTIONS
  ------------------------------------------------------------------------ */
  function renderAllLiveViews() {
    const t = state.telemetry;
    const p = state.prevTelemetry;
    const turb = getTurbineStatus(t.rpm, t.espOnline);
    const batt = getBatteryStatus(t.battery);
    const fuzzy = evaluateSimulatedFuzzyLogic(t.rpm, t.voltage, t.battery);

    // Header & Footer Online / Offline Status
    const headerStatus = $('header-system-status');
    const headerStatusText = $('header-system-status-text');
    if (headerStatus && headerStatusText) {
      headerStatus.classList.toggle('status-online', t.espOnline);
      headerStatus.classList.toggle('status-offline', !t.espOnline);
      headerStatusText.textContent = t.espOnline ? 'System Online' : 'System Offline';
    }

    $('footer-net-dot').className = `footer-dot ${t.netOnline ? 'good' : 'poor'}`;
    $('footer-net-text').textContent = t.netOnline ? 'Connected' : 'Offline (Simulated)';
    $('footer-esp-dot').className = `footer-dot ${t.espOnline ? 'good' : 'poor'}`;
    $('footer-esp-text').textContent = t.espOnline ? 'Online (Simulated)' : 'Disconnected';

    // --- Dashboard Hero ---
    const heroCard = $('hero-turbine-card');
    heroCard.className = `turbine-status-card status-${turb.key}`;
    $('dash-turbine-status').textContent = turb.text;

    const shelterActive = t.battery > state.thresholds.critBatteryVolt;
    $('hero-shelter-status').textContent = shelterActive
      ? 'Shelter Lighting: Active'
      : 'Shelter Lighting: Conservation Mode';

    // Rotor icon spin speed
    const rotor = $('rpm-rotor-icon');
    if (rotor) {
      rotor.classList.remove('spin-slow', 'spin-medium', 'spin-stopped');
      rotor.classList.add(turb.key === 'running' ? 'spin-slow' : turb.key === 'slow' ? 'spin-medium' : 'spin-stopped');
    }

    // --- Dashboard 6 Metric Cards ---
    $('dash-rpm-val').textContent = t.rpm;
    renderDelta($('dash-rpm-delta'), t.rpm - p.rpm, '', 0);
    $('dash-rpm-bar').style.width = `${clamp((t.rpm / 200) * 100, 0, 100)}%`;

    $('dash-voltage-val').textContent = t.voltage.toFixed(1);
    renderDelta($('dash-voltage-delta'), t.voltage - p.voltage, ' V', 1);
    $('dash-voltage-bar').style.width = `${clamp((t.voltage / 15) * 100, 0, 100)}%`;

    $('dash-current-val').textContent = t.current.toFixed(1);
    renderDelta($('dash-current-delta'), t.current - p.current, ' A', 1);
    $('dash-current-bar').style.width = `${clamp((t.current / 4.5) * 100, 0, 100)}%`;

    $('dash-power-val').textContent = t.power.toFixed(1);
    renderDelta($('dash-power-delta'), t.power - p.power, ' W', 1);
    $('dash-power-bar').style.width = `${clamp((t.power / 50) * 100, 0, 100)}%`;

    $('dash-battery-val').textContent = t.battery.toFixed(1);
    const dashBattPill = $('dash-battery-pill');
    dashBattPill.textContent = batt.text;
    dashBattPill.className = `status-badge ${batt.cls}`;
    $('dash-battery-pct').textContent = `${batt.pct}% Charge • DEMO`;
    const dashBattBar = $('dash-battery-bar');
    dashBattBar.className = `mini-bar-fill ${batt.barCls}`;
    dashBattBar.style.width = `${batt.pct}%`;

    $('dash-energy-val').textContent = t.totalEnergyKwh.toFixed(2);
    $('dash-energy-wh').textContent = `${Math.round(t.totalEnergyKwh * 1000).toLocaleString()} Wh Today`;
    $('dash-energy-bar').style.width = `${clamp((t.totalEnergyKwh / 2.0) * 100, 10, 100)}%`;

    // --- Dashboard Fuzzy Summary Card ---
    const circumferenceMini = 2 * Math.PI * 56; // 351.86
    const dashArc = $('dash-fuzzy-arc');
    dashArc.style.strokeDasharray = circumferenceMini.toFixed(2);
    dashArc.style.strokeDashoffset = (circumferenceMini * (1 - fuzzy.score / 100)).toFixed(2);
    dashArc.style.stroke = fuzzy.level === 'good' ? '#10b981' : fuzzy.level === 'moderate' ? '#f59e0b' : '#ef4444';

    const dashFuzzyLabel = $('dash-fuzzy-label');
    dashFuzzyLabel.textContent = fuzzy.shortLabel;
    dashFuzzyLabel.className = `gauge-grade ${fuzzy.level}`;
    $('dash-fuzzy-score').textContent = `${Math.round(fuzzy.score)}%`;

    const dashFuzzyBadge = $('dash-fuzzy-badge');
    dashFuzzyBadge.className = `fuzzy-status-pill ${fuzzy.level}`;
    dashFuzzyBadge.querySelector('span').textContent = fuzzy.classification;

    $('dash-fuzzy-rpm').textContent = `${t.rpm} RPM`;
    $('dash-fuzzy-volt').textContent = `${t.voltage.toFixed(1)} V`;
    $('dash-fuzzy-batt').textContent = `${t.battery.toFixed(1)} V`;
    $('dash-fuzzy-desc').textContent = fuzzy.subtitle;

    // --- Real-Time Monitoring Page ---
    const turbDotCls = turb.key === 'running' ? 'good' : turb.key === 'slow' ? 'moderate' : 'poor';
    $('mon-turbine-dot').className = `live-dot ${turbDotCls}`;
    $('mon-turbine-status').textContent = turb.text;
    $('mon-turbine-sub').textContent = turb.sub;

    $('mon-esp-dot').className = `live-dot ${t.espOnline ? 'good' : 'poor'}`;
    $('mon-esp-status').textContent = t.espOnline ? 'Connected' : 'Disconnected';
    $('mon-esp-sub').textContent = t.espOnline ? 'Simulated Wi-Fi RSSI: -58 dBm' : 'Simulated link interrupted';

    $('mon-net-dot').className = `live-dot ${t.netOnline ? 'good' : 'poor'}`;
    $('mon-net-status').textContent = t.netOnline ? 'Connected' : 'Offline';
    $('mon-net-sub').textContent = t.netOnline ? 'Simulated Cloud Sync Active' : 'Local buffer mode';

    $('mon-light-dot').className = `live-dot ${shelterActive ? 'good' : 'moderate'}`;
    $('mon-light-status').textContent = shelterActive ? 'Powered (3 LED Bulbs)' : 'Low-Power Standby';
    $('mon-light-sub').textContent = shelterActive ? '12V DC Battery-Buffered Bus' : 'Protecting battery longevity';

    $('mon-rpm-val').textContent = t.rpm;
    $('mon-rpm-meter').style.width = `${clamp((t.rpm / 200) * 100, 0, 100)}%`;

    $('mon-voltage-val').textContent = t.voltage.toFixed(1);
    $('mon-voltage-meter').style.width = `${clamp((t.voltage / 16) * 100, 0, 100)}%`;

    $('mon-current-val').textContent = t.current.toFixed(1);
    $('mon-current-meter').style.width = `${clamp((t.current / 5) * 100, 0, 100)}%`;

    $('mon-power-val').textContent = t.power.toFixed(1);
    $('mon-power-meter').style.width = `${clamp((t.power / 60) * 100, 0, 100)}%`;

    $('mon-battery-val').textContent = t.battery.toFixed(1);
    const monBattPill = $('mon-battery-pill');
    monBattPill.textContent = batt.text;
    monBattPill.className = `status-badge ${batt.cls}`;
    const monBattMeter = $('mon-battery-meter');
    monBattMeter.className = `sensor-meter-fill ${batt.barCls}`;
    monBattMeter.style.width = `${batt.pct}%`;

    $('mon-last-updated').textContent = `Updated ${formatTimeShort()}`;
    renderPacketLogs();

    // --- Fuzzy Logic Page (sync if not in manual What-If mode) ---
    if (!state.fuzzyManualMode) {
      $('fuzzy-rpm-slider').value = t.rpm;
      $('fuzzy-volt-slider').value = t.voltage;
      $('fuzzy-batt-slider').value = clamp(t.battery, 10.0, 14.2);
      renderFuzzyAssessmentPage(t.rpm, t.voltage, t.battery);
    }

    // Update live charts
    updateLiveCharts();
  }

  function renderDelta(el, diff, unit, decimals) {
    if (!el) return;
    const rounded = Number(diff.toFixed(decimals));
    if (rounded > 0) {
      el.className = 'metric-delta up';
      el.innerHTML = `&#9650; +${rounded.toFixed(decimals)}${unit}`;
    } else if (rounded < 0) {
      el.className = 'metric-delta down';
      el.innerHTML = `&#9660; ${rounded.toFixed(decimals)}${unit}`;
    } else {
      el.className = 'metric-delta flat';
      el.innerHTML = `&bull; 0${unit}`;
    }
  }

  function renderPacketLogs() {
    const list = $('mon-packet-log');
    if (!list) return;
    list.innerHTML = state.packetLogs
      .map(
        (entry) => `
          <div class="packet-entry ${entry.offline ? 'offline' : ''}">
            <span class="packet-time">[${entry.time}]</span>${entry.text}
          </div>
        `
      )
      .join('');
  }

  /* ------------------------------------------------------------------------
     8. FUZZY LOGIC PAGE RENDERING
  ------------------------------------------------------------------------ */
  function renderFuzzyAssessmentPage(rpm, volt, batt) {
    const res = evaluateSimulatedFuzzyLogic(rpm, volt, batt);

    const circumferenceLarge = 2 * Math.PI * 74; // 464.96
    const arc = $('fuzzy-page-arc');
    arc.style.strokeDasharray = circumferenceLarge.toFixed(2);
    arc.style.strokeDashoffset = (circumferenceLarge * (1 - res.score / 100)).toFixed(2);
    arc.style.stroke = res.level === 'good' ? '#10b981' : res.level === 'moderate' ? '#f59e0b' : '#ef4444';

    $('fuzzy-page-score').textContent = res.score.toFixed(1);

    const banner = $('fuzzy-classification-banner');
    banner.className = `classification-banner ${res.level}`;
    $('fuzzy-classification-title').textContent = res.classification;
    $('fuzzy-classification-sub').textContent = res.subtitle;
    $('fuzzy-explanation-text').textContent = res.explanation;

    // Input readouts & dominant membership tags
    $('fuzzy-rpm-readout').textContent = `${Math.round(rpm)} RPM`;
    setDominantTag($('fuzzy-rpm-set'), res.memberships.rpm, ['Low', 'Moderate', 'Normal']);

    $('fuzzy-volt-readout').textContent = `${Number(volt).toFixed(1)} V`;
    setDominantTag($('fuzzy-volt-set'), res.memberships.volt, ['Low', 'Moderate', 'Normal']);

    $('fuzzy-batt-readout').textContent = `${Number(batt).toFixed(1)} V`;
    setDominantTag($('fuzzy-batt-set'), res.memberships.batt, ['Critical', 'Low', 'Normal']);

    // Membership bars
    updateMembershipBars('rpm', res.memberships.rpm);
    updateMembershipBars('volt', res.memberships.volt);
    updateMembershipBars('batt', res.memberships.batt);

    // Active rules list
    const rulesList = $('fuzzy-active-rules');
    if (res.activeRules.length === 0) {
      rulesList.innerHTML = '<li><span>Boundary transition blend active</span><span class="rule-weight">&mu; = 0.50</span></li>';
    } else {
      rulesList.innerHTML = res.activeRules
        .map(
          (r) => `
            <li>
              <span>${r.text}</span>
              <span class="rule-weight">&mu; = ${r.strength.toFixed(2)}</span>
            </li>
          `
        )
        .join('');
    }

    // Highlight active tier reference card
    ['good', 'moderate', 'poor'].forEach((tier) => {
      const card = $(`tier-${tier}`);
      if (card) card.classList.toggle('active-tier', tier === res.level);
    });
  }

  function setDominantTag(el, mem, labels) {
    if (!el) return;
    if (mem.high >= mem.med && mem.high >= mem.low) {
      el.textContent = labels[2];
      el.className = 'fuzzy-set-tag good';
    } else if (mem.med >= mem.low) {
      el.textContent = labels[1];
      el.className = 'fuzzy-set-tag moderate';
    } else {
      el.textContent = labels[0];
      el.className = 'fuzzy-set-tag poor';
    }
  }

  function updateMembershipBars(prefix, mem) {
    const keys = ['low', 'med', 'high'];
    keys.forEach((k) => {
      const bar = $(`mem-${prefix}-${k}`);
      const val = $(`mem-${prefix}-${k}-val`);
      if (bar) bar.style.width = `${Math.round(mem[k] * 100)}%`;
      if (val) val.textContent = mem[k].toFixed(2);
    });
  }

  /* ------------------------------------------------------------------------
     9. ALERTS & NOTIFICATIONS
  ------------------------------------------------------------------------ */
  function addAlert(type, title, message) {
    state.alerts.unshift({
      id: `al-${Date.now()}`,
      type,
      title,
      message,
      time: formatTimeShort(),
      unread: true
    });
    if (state.alerts.length > 20) state.alerts.pop();
    renderAlerts();
  }

  function renderAlerts() {
    const criticalCount = state.alerts.filter((a) => a.type === 'critical').length;
    const warningCount = state.alerts.filter((a) => a.type === 'warning').length;
    const normalCount = state.alerts.filter((a) => a.type === 'normal').length;
    const unreadCount = state.alerts.filter((a) => a.unread).length;

    $('alert-count-critical').textContent = criticalCount;
    $('alert-count-warning').textContent = warningCount;
    $('alert-count-normal').textContent = normalCount;

    const headerBadge = $('header-notif-badge');
    const sidebarBadge = $('sidebar-alert-badge');
    headerBadge.textContent = unreadCount;
    sidebarBadge.textContent = unreadCount;
    headerBadge.classList.toggle('hidden', unreadCount === 0);
    sidebarBadge.classList.toggle('hidden', unreadCount === 0);

    // Dashboard recent alerts (top 4)
    const dashList = $('dash-recent-alerts');
    dashList.innerHTML = state.alerts
      .slice(0, 4)
      .map((a) => {
        const symbol = a.type === 'critical' ? '!' : a.type === 'warning' ? '▲' : '✓';
        return `
          <div class="recent-alert-item">
            <span class="alert-dot-icon ${a.type}">${symbol}</span>
            <div class="recent-alert-body">
              <strong>${a.title}</strong>
              <span>${a.message}</span>
            </div>
            <span class="recent-alert-time">${a.time}</span>
          </div>
        `;
      })
      .join('');

    // Header notification dropdown
    const dropList = $('notif-dropdown-list');
    dropList.innerHTML = state.alerts
      .slice(0, 5)
      .map((a) => {
        const symbol = a.type === 'critical' ? '!' : a.type === 'warning' ? '▲' : '✓';
        return `
          <div class="notif-mini-item">
            <span class="alert-dot-icon ${a.type}">${symbol}</span>
            <div>
              <strong>${a.title}</strong>
              <span>${a.time}</span>
            </div>
          </div>
        `;
      })
      .join('');

    // Full Alerts page list
    const filtered = state.alertFilter === 'all'
      ? state.alerts
      : state.alerts.filter((a) => a.type === state.alertFilter);

    const fullList = $('alerts-full-list');
    if (filtered.length === 0) {
      fullList.innerHTML = '<div class="glass-card"><p style="color:var(--text-muted)">No alerts matching this severity filter.</p></div>';
      return;
    }

    fullList.innerHTML = filtered
      .map((a) => {
        const symbol = a.type === 'critical' ? '!' : a.type === 'warning' ? '▲' : '✓';
        const pillCls = a.type === 'critical' ? 'poor' : a.type === 'warning' ? 'moderate' : 'good';
        const pillTxt = a.type === 'critical' ? 'Critical' : a.type === 'warning' ? 'Warning' : 'Normal';
        return `
          <article class="glass-card alert-card ${a.type} ${a.unread ? 'unread' : ''}">
            <span class="alert-dot-icon ${a.type}">${symbol}</span>
            <div class="alert-card-content">
              <div class="alert-card-top">
                <strong>${a.title}</strong>
                <span class="status-badge ${pillCls}">${pillTxt}</span>
                ${a.unread ? '<span class="demo-tag">NEW</span>' : ''}
              </div>
              <p>${a.message}</p>
            </div>
            <div class="alert-card-meta">
              <span class="alert-time">${a.time}</span>
              ${a.unread ? `<button type="button" class="ack-btn" data-ack-id="${a.id}">Acknowledge</button>` : '<span style="font-size:0.74rem;color:var(--text-muted)">Read</span>'}
            </div>
          </article>
        `;
      })
      .join('');
  }

  /* ------------------------------------------------------------------------
     10. HISTORICAL RECORDS FILTERING, TABLE & CHARTS
  ------------------------------------------------------------------------ */
  function getFilteredHistory() {
    const raw = HISTORICAL_DATA[state.histPeriod] || HISTORICAL_DATA.daily;
    return raw.filter((row) => {
      if (state.histFilter.startDate && row.date < state.histFilter.startDate) return false;
      if (state.histFilter.endDate && row.date > state.histFilter.endDate) return false;
      if (state.histFilter.perf !== 'all' && row.perf !== state.histFilter.perf) return false;
      return true;
    });
  }

  function renderHistoricalPage() {
    const rows = getFilteredHistory();
    const periodCap = state.histPeriod.charAt(0).toUpperCase() + state.histPeriod.slice(1);

    $('hist-chart1-sub').textContent = `${periodCap} Sample Records (DEMO DATA)`;
    $('hist-chart2-sub').textContent = `${periodCap} Electrical Profile (DEMO DATA)`;
    $('hist-table-count').textContent = `Showing ${rows.length} ${state.histPeriod} sample record(s)`;

    if (rows.length > 0) {
      const avgRpm = Math.round(rows.reduce((s, r) => s + r.rpm, 0) / rows.length);
      const avgVolt = (rows.reduce((s, r) => s + r.voltage, 0) / rows.length).toFixed(1);
      const peakPower = Math.max(...rows.map((r) => r.power)).toFixed(1);
      const goodRate = Math.round((rows.filter((r) => r.perf === 'Good Performance').length / rows.length) * 100);

      $('hist-avg-rpm').textContent = `${avgRpm} RPM`;
      $('hist-avg-volt').textContent = `${avgVolt} V`;
      $('hist-peak-power').textContent = `${peakPower} W`;
      $('hist-good-rate').textContent = `${goodRate}%`;
    } else {
      $('hist-avg-rpm').textContent = '-- RPM';
      $('hist-avg-volt').textContent = '-- V';
      $('hist-peak-power').textContent = '-- W';
      $('hist-good-rate').textContent = '0%';
    }

    // Table body
    const tbody = $('hist-table-body');
    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:24px;">No sample records match the selected date or performance filter.</td></tr>';
    } else {
      tbody.innerHTML = rows
        .map((r) => {
          const badgeCls = r.perf.startsWith('Good') ? 'good' : r.perf.startsWith('Moderate') ? 'moderate' : 'poor';
          return `
            <tr>
              <td><strong>${r.label}</strong> <span style="color:var(--text-muted);font-size:0.76rem;">(${r.date})</span></td>
              <td class="mono">${r.rpm} RPM</td>
              <td class="mono">${r.voltage.toFixed(1)} V</td>
              <td class="mono">${r.current.toFixed(1)} A</td>
              <td class="mono">${r.power.toFixed(1)} W</td>
              <td class="mono">${r.battery.toFixed(1)} V</td>
              <td><span class="status-badge ${badgeCls}">${r.perf}</span></td>
            </tr>
          `;
        })
        .join('');
    }

    // Update Historical Charts
    updateHistoricalCharts(rows);
  }

  function exportHistoryCsv() {
    const rows = getFilteredHistory();
    if (rows.length === 0) {
      showToast('No filtered records available to export.', 'warning');
      return;
    }
    const header = ['Date', 'Label', 'RPM', 'Voltage (V)', 'Current (A)', 'Power (W)', 'Battery (V)', 'Performance Classification'];
    const csvLines = [
      header.join(','),
      ...rows.map((r) => [r.date, `"${r.label}"`, r.rpm, r.voltage, r.current, r.power, r.battery, `"${r.perf}"`].join(','))
    ];
    const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `hydromonitor-demo-${state.histPeriod}-records.csv`;
    link.click();
    URL.revokeObjectURL(url);
    showToast('Exported sample historical CSV (DEMO DATA).', 'success');
  }

  /* ------------------------------------------------------------------------
     11. CHART.JS INITIALIZATION & UPDATES
  ------------------------------------------------------------------------ */
  function initCharts() {
    if (typeof Chart === 'undefined') {
      console.warn('Chart.js did not load; charts will be skipped.');
      return;
    }

    Chart.defaults.font.family = "'Plus Jakarta Sans', sans-serif";
    Chart.defaults.color = '#3a596a';

    // 1. Dashboard Hero Power & RPM Trend Chart
    const ctxDashTrend = $('dashPowerTrendChart').getContext('2d');
    const powerGrad = ctxDashTrend.createLinearGradient(0, 0, 0, 190);
    powerGrad.addColorStop(0, 'rgba(2, 132, 199, 0.28)');
    powerGrad.addColorStop(1, 'rgba(2, 132, 199, 0.01)');

    charts.dashPowerTrend = new Chart(ctxDashTrend, {
      type: 'line',
      data: {
        labels: ['12AM', '3AM', '6AM', '9AM', '12PM', '3PM', '6PM', '9PM', 'Now'],
        datasets: [
          {
            label: 'Power (W)',
            data: [24, 29, 26, 34, 37, 42, 38, 34, 35.3],
            borderColor: '#0284c7',
            backgroundColor: powerGrad,
            fill: true,
            tension: 0.4,
            borderWidth: 2.5,
            pointRadius: 3,
            pointBackgroundColor: '#fff',
            pointBorderColor: '#0284c7',
            pointBorderWidth: 2,
            yAxisID: 'y'
          },
          {
            label: 'RPM',
            data: [108, 124, 114, 138, 148, 162, 152, 139, 142],
            borderColor: '#10b981',
            backgroundColor: 'transparent',
            tension: 0.4,
            borderWidth: 2.3,
            pointRadius: 3,
            pointBackgroundColor: '#fff',
            pointBorderColor: '#10b981',
            pointBorderWidth: 2,
            yAxisID: 'y1'
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            position: 'top',
            labels: { usePointStyle: true, boxWidth: 8, font: { size: 11, weight: '600' } }
          }
        },
        scales: {
          x: { grid: { display: false } },
          y: {
            type: 'linear',
            position: 'left',
            min: 0,
            suggestedMax: 55,
            grid: { color: 'rgba(14, 65, 89, 0.08)' },
            title: { display: true, text: 'Watts', font: { size: 10 } }
          },
          y1: {
            type: 'linear',
            position: 'right',
            min: 0,
            suggestedMax: 200,
            grid: { drawOnChartArea: false },
            title: { display: true, text: 'RPM', font: { size: 10 } }
          }
        }
      }
    });

    // 2. Dashboard Bottom Voltage & Battery Stability Chart
    const ctxDashStab = $('dashStabilityChart').getContext('2d');
    charts.dashStability = new Chart(ctxDashStab, {
      type: 'line',
      data: {
        labels: [...state.liveStream.labels],
        datasets: [
          {
            label: 'Generator Voltage (V)',
            data: [...state.liveStream.voltage],
            borderColor: '#0ea5e9',
            backgroundColor: 'rgba(14, 165, 233, 0.14)',
            fill: true,
            tension: 0.35,
            borderWidth: 2.4,
            pointRadius: 2.5
          },
          {
            label: 'Battery Voltage (V)',
            data: [...state.liveStream.battery],
            borderColor: '#059669',
            backgroundColor: 'rgba(16, 185, 129, 0.08)',
            fill: false,
            tension: 0.35,
            borderWidth: 2.4,
            borderDash: [5, 4],
            pointRadius: 2.5
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            position: 'top',
            labels: { usePointStyle: true, boxWidth: 8, font: { size: 11, weight: '600' } }
          }
        },
        scales: {
          x: { grid: { display: false }, ticks: { maxTicksLimit: 6 } },
          y: {
            min: 0,
            max: 15,
            grid: { color: 'rgba(14, 65, 89, 0.08)' }
          }
        }
      }
    });

    // 3. Real-Time Monitoring Live Stream Chart
    const ctxMonLive = $('monLiveChart').getContext('2d');
    charts.monLive = new Chart(ctxMonLive, {
      type: 'line',
      data: {
        labels: [...state.liveStream.labels],
        datasets: [
          {
            label: 'Power (W)',
            data: [...state.liveStream.power],
            borderColor: '#10b981',
            backgroundColor: 'rgba(16, 185, 129, 0.14)',
            fill: true,
            tension: 0.35,
            borderWidth: 2.5,
            yAxisID: 'y'
          },
          {
            label: 'Voltage (V)',
            data: [...state.liveStream.voltage],
            borderColor: '#0284c7',
            tension: 0.35,
            borderWidth: 2.2,
            yAxisID: 'y'
          },
          {
            label: 'Turbine RPM',
            data: [...state.liveStream.rpm],
            borderColor: '#6366f1',
            tension: 0.35,
            borderWidth: 2.2,
            borderDash: [4, 4],
            yAxisID: 'y1'
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 300 },
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            position: 'top',
            labels: { usePointStyle: true, boxWidth: 8, font: { size: 11, weight: '600' } }
          }
        },
        scales: {
          x: { grid: { display: false } },
          y: {
            position: 'left',
            min: 0,
            suggestedMax: 55,
            grid: { color: 'rgba(14, 65, 89, 0.08)' },
            title: { display: true, text: 'Power (W) / Voltage (V)' }
          },
          y1: {
            position: 'right',
            min: 0,
            suggestedMax: 200,
            grid: { drawOnChartArea: false },
            title: { display: true, text: 'RPM' }
          }
        }
      }
    });

    // 4. Historical Power & RPM Chart
    const ctxHistPower = $('histPowerChart').getContext('2d');
    charts.histPower = new Chart(ctxHistPower, {
      type: 'bar',
      data: {
        labels: [],
        datasets: [
          {
            label: 'Power Generated (W)',
            data: [],
            backgroundColor: 'rgba(2, 132, 199, 0.72)',
            borderRadius: 7,
            yAxisID: 'y'
          },
          {
            type: 'line',
            label: 'Turbine RPM',
            data: [],
            borderColor: '#059669',
            backgroundColor: '#059669',
            tension: 0.35,
            borderWidth: 2.5,
            pointRadius: 3.5,
            yAxisID: 'y1'
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { position: 'top', labels: { usePointStyle: true, boxWidth: 8 } }
        },
        scales: {
          x: { grid: { display: false } },
          y: { position: 'left', min: 0, suggestedMax: 50, title: { display: true, text: 'Power (W)' } },
          y1: { position: 'right', min: 0, suggestedMax: 200, grid: { drawOnChartArea: false }, title: { display: true, text: 'RPM' } }
        }
      }
    });

    // 5. Historical Voltage, Current & Battery Chart
    const ctxHistBatt = $('histBatteryChart').getContext('2d');
    charts.histBattery = new Chart(ctxHistBatt, {
      type: 'line',
      data: {
        labels: [],
        datasets: [
          {
            label: 'Generator Voltage (V)',
            data: [],
            borderColor: '#0284c7',
            backgroundColor: 'rgba(2, 132, 199, 0.10)',
            fill: true,
            tension: 0.35,
            borderWidth: 2.4
          },
          {
            label: 'Battery Voltage (V)',
            data: [],
            borderColor: '#10b981',
            tension: 0.35,
            borderWidth: 2.4
          },
          {
            label: 'Current (A)',
            data: [],
            borderColor: '#6366f1',
            borderDash: [5, 4],
            tension: 0.35,
            borderWidth: 2.2
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { position: 'top', labels: { usePointStyle: true, boxWidth: 8 } }
        },
        scales: {
          x: { grid: { display: false } },
          y: { min: 0, suggestedMax: 15, grid: { color: 'rgba(14, 65, 89, 0.08)' } }
        }
      }
    });
  }

  function updateDashTrendRange() {
    if (!charts.dashPowerTrend) return;
    const range = $('dash-trend-range').value;
    const chart = charts.dashPowerTrend;

    if (range === '24h') {
      chart.data.labels = ['12AM', '3AM', '6AM', '9AM', '12PM', '3PM', '6PM', '9PM', 'Now'];
      chart.data.datasets[0].data = [24, 29, 26, 34, 37, 42, 38, 34, state.telemetry.power];
      chart.data.datasets[1].data = [108, 124, 114, 138, 148, 162, 152, 139, state.telemetry.rpm];
    } else if (range === '12h') {
      chart.data.labels = ['10AM', '12PM', '2PM', '4PM', '6PM', '8PM', 'Now'];
      chart.data.datasets[0].data = [33, 37, 40, 42, 39, 35, state.telemetry.power];
      chart.data.datasets[1].data = [135, 148, 156, 162, 151, 140, state.telemetry.rpm];
    } else {
      chart.data.labels = [...state.liveStream.labels];
      chart.data.datasets[0].data = [...state.liveStream.power];
      chart.data.datasets[1].data = [...state.liveStream.rpm];
    }
    chart.update('none');
  }

  function updateLiveCharts() {
    if (charts.dashPowerTrend) {
      updateDashTrendRange();
    }
    if (charts.dashStability) {
      charts.dashStability.data.labels = [...state.liveStream.labels];
      charts.dashStability.data.datasets[0].data = [...state.liveStream.voltage];
      charts.dashStability.data.datasets[1].data = [...state.liveStream.battery];
      charts.dashStability.update('none');
    }
    if (charts.monLive) {
      charts.monLive.data.labels = [...state.liveStream.labels];
      charts.monLive.data.datasets[0].data = [...state.liveStream.power];
      charts.monLive.data.datasets[1].data = [...state.liveStream.voltage];
      charts.monLive.data.datasets[2].data = [...state.liveStream.rpm];
      charts.monLive.update('none');
    }
  }

  function updateHistoricalCharts(rows) {
    if (charts.histPower) {
      charts.histPower.data.labels = rows.map((r) => r.label);
      charts.histPower.data.datasets[0].data = rows.map((r) => r.power);
      charts.histPower.data.datasets[1].data = rows.map((r) => r.rpm);
      charts.histPower.update();
    }
    if (charts.histBattery) {
      charts.histBattery.data.labels = rows.map((r) => r.label);
      charts.histBattery.data.datasets[0].data = rows.map((r) => r.voltage);
      charts.histBattery.data.datasets[1].data = rows.map((r) => r.battery);
      charts.histBattery.data.datasets[2].data = rows.map((r) => r.current);
      charts.histBattery.update();
    }
  }

  /* ------------------------------------------------------------------------
     12. NAVIGATION, LOGIN & LOGOUT
  ------------------------------------------------------------------------ */
  function navigateTo(pageKey) {
    state.activePage = pageKey;

    document.querySelectorAll('.page-section').forEach((sec) => {
      sec.classList.toggle('active', sec.id === `page-${pageKey}`);
    });

    document.querySelectorAll('.sidebar-nav .nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.nav === pageKey);
    });

    // Close mobile sidebar & header dropdowns
    closeMobileSidebar();
    $('notif-dropdown').classList.add('hidden');
    $('profile-dropdown').classList.add('hidden');

    // Trigger chart resize on newly visible canvas
    setTimeout(() => {
      Object.values(charts).forEach((c) => {
        if (c) c.resize();
      });
    }, 60);

    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openAppShell() {
    state.isAuthenticated = true;
    $('login-view').classList.add('hidden');
    $('app-shell').classList.remove('hidden');

    if (!charts.dashPowerTrend) {
      initCharts();
    }
    renderAllLiveViews();
    renderHistoricalPage();
    renderAlerts();
    startSimulationTimer();
    navigateTo('dashboard');
  }

  function logoutToLogin() {
    state.isAuthenticated = false;
    stopSimulationTimer();
    sessionStorage.removeItem('hydromonitor_logged_in');
    localStorage.removeItem('hydromonitor_auto_login');

    $('app-shell').classList.add('hidden');
    $('login-view').classList.remove('hidden');
    $('login-password').value = '';
    $('login-error').classList.add('hidden');
    showToast('You have been logged out.', 'info');
  }

  function closeMobileSidebar() {
    $('sidebar').classList.remove('mobile-open');
    $('sidebar-backdrop').classList.add('hidden');
  }

  function updateClock() {
    const el = $('live-datetime');
    if (!el) return;
    const now = new Date();
    const datePart = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const timePart = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    el.textContent = `${datePart} • ${timePart}`;
  }

  function updateUserProfileUI() {
    const initials = state.user.name
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join('') || 'HM';

    $('header-avatar').textContent = initials;
    $('header-user-name').textContent = state.user.name;
    $('dropdown-user-name').textContent = state.user.name;
    $('dropdown-user-email').textContent = state.user.email;
  }

  /* ------------------------------------------------------------------------
     13. EVENT BINDINGS
  ------------------------------------------------------------------------ */
  function bindEvents() {
    // --- Login Form ---
    const loginForm = $('login-form');
    const userInput = $('login-username');
    const passInput = $('login-password');
    const rememberCheck = $('remember-me');
    const errorBox = $('login-error');

    // Prefill remembered username
    const savedUser = localStorage.getItem('hydromonitor_saved_user');
    if (savedUser) {
      userInput.value = savedUser;
      rememberCheck.checked = true;
    }

    $('toggle-password-btn').addEventListener('click', () => {
      const isHidden = passInput.type === 'password';
      passInput.type = isHidden ? 'text' : 'password';
      $('eye-open-icon').classList.toggle('hidden', isHidden);
      $('eye-closed-icon').classList.toggle('hidden', !isHidden);
    });

    $('fill-demo-btn').addEventListener('click', () => {
      userInput.value = 'admin@hydromonitor.demo';
      passInput.value = DEMO_CREDENTIALS.password;
      errorBox.classList.add('hidden');
    });

    loginForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const uname = userInput.value.trim().toLowerCase();
      const pwd = passInput.value;

      if (!uname || !pwd) {
        errorBox.textContent = 'Please enter both username/email and password.';
        errorBox.classList.remove('hidden');
        return;
      }

      if (!DEMO_CREDENTIALS.usernames.includes(uname) || pwd !== DEMO_CREDENTIALS.password) {
        errorBox.textContent = 'Invalid demo credentials. Use "admin" and "hydro2026".';
        errorBox.classList.remove('hidden');
        return;
      }

      errorBox.classList.add('hidden');
      if (rememberCheck.checked) {
        localStorage.setItem('hydromonitor_saved_user', userInput.value.trim());
      } else {
        localStorage.removeItem('hydromonitor_saved_user');
      }

      openAppShell();
      showToast('Welcome to HydroMonitor Dashboard (Demo Mode)', 'success');
    });

    // --- Navigation Buttons ---
    document.querySelectorAll('[data-nav]').forEach((el) => {
      el.addEventListener('click', () => navigateTo(el.dataset.nav));
    });

    $('sidebar-logout-btn').addEventListener('click', logoutToLogin);
    $('dropdown-logout-btn').addEventListener('click', logoutToLogin);

    // Sidebar collapse (desktop) & slide-over (mobile)
    $('sidebar-collapse-btn').addEventListener('click', () => {
      $('sidebar').classList.toggle('collapsed');
      setTimeout(() => Object.values(charts).forEach((c) => c && c.resize()), 300);
    });

    $('mobile-menu-btn').addEventListener('click', () => {
      $('sidebar').classList.toggle('mobile-open');
      $('sidebar-backdrop').classList.toggle('hidden');
    });

    $('sidebar-backdrop').addEventListener('click', closeMobileSidebar);

    // Header Dropdowns
    $('header-notif-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      $('profile-dropdown').classList.add('hidden');
      $('notif-dropdown').classList.toggle('hidden');
    });

    $('header-profile-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      $('notif-dropdown').classList.add('hidden');
      $('profile-dropdown').classList.toggle('hidden');
    });

    document.addEventListener('click', () => {
      $('notif-dropdown').classList.add('hidden');
      $('profile-dropdown').classList.add('hidden');
    });

    // --- Dashboard & Monitoring Scenario Controls ---
    ['dash-scenario-select', 'mon-scenario-select', 'set-scenario'].forEach((id) => {
      const el = $(id);
      if (el) {
        el.addEventListener('change', (e) => setScenario(e.target.value, true));
      }
    });

    $('dash-trend-range').addEventListener('change', updateDashTrendRange);

    $('mon-toggle-stream-btn').addEventListener('click', () => {
      state.autoUpdate = !state.autoUpdate;
      $('set-auto-update').checked = state.autoUpdate;
      $('mon-stream-btn-text').textContent = state.autoUpdate ? 'Pause Simulation' : 'Resume Simulation';
      if (state.autoUpdate) {
        startSimulationTimer();
        showToast('Live telemetry simulation resumed.', 'info');
      } else {
        stopSimulationTimer();
        showToast('Live telemetry simulation paused.', 'warning');
      }
    });

    // --- Historical Records Controls ---
    document.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.histPeriod = btn.dataset.period;
        // Clear date bounds when switching timeframes so full period renders cleanly
        $('hist-start-date').value = '';
        $('hist-end-date').value = '';
        state.histFilter.startDate = '';
        state.histFilter.endDate = '';
        renderHistoricalPage();
      });
    });

    $('hist-apply-filter').addEventListener('click', () => {
      state.histFilter.startDate = $('hist-start-date').value;
      state.histFilter.endDate = $('hist-end-date').value;
      state.histFilter.perf = $('hist-perf-filter').value;
      renderHistoricalPage();
      showToast('Historical filters applied.', 'info');
    });

    $('hist-reset-filter').addEventListener('click', () => {
      $('hist-start-date').value = '';
      $('hist-end-date').value = '';
      $('hist-perf-filter').value = 'all';
      state.histFilter = { startDate: '', endDate: '', perf: 'all' };
      renderHistoricalPage();
    });

    $('hist-export-btn').addEventListener('click', exportHistoryCsv);

    // --- Fuzzy Logic Interactive What-If Mode ---
    const manualToggle = $('fuzzy-manual-toggle');
    const rpmSlider = $('fuzzy-rpm-slider');
    const voltSlider = $('fuzzy-volt-slider');
    const battSlider = $('fuzzy-batt-slider');
    const resetSlidersBtn = $('fuzzy-reset-sliders');

    function handleSliderChange() {
      renderFuzzyAssessmentPage(
        Number(rpmSlider.value),
        Number(voltSlider.value),
        Number(battSlider.value)
      );
    }

    manualToggle.addEventListener('change', () => {
      state.fuzzyManualMode = manualToggle.checked;
      rpmSlider.disabled = !state.fuzzyManualMode;
      voltSlider.disabled = !state.fuzzyManualMode;
      battSlider.disabled = !state.fuzzyManualMode;
      resetSlidersBtn.classList.toggle('hidden', !state.fuzzyManualMode);
      $('fuzzy-mode-tag').textContent = state.fuzzyManualMode ? 'MANUAL WHAT-IF' : 'SYNCED LIVE';

      if (!state.fuzzyManualMode) {
        const t = state.telemetry;
        rpmSlider.value = t.rpm;
        voltSlider.value = t.voltage;
        battSlider.value = clamp(t.battery, 10.0, 14.2);
        renderFuzzyAssessmentPage(t.rpm, t.voltage, t.battery);
      } else {
        showToast('What-If Mode enabled: drag sliders to test Fuzzy Logic rules!', 'info');
      }
    });

    [rpmSlider, voltSlider, battSlider].forEach((sl) => sl.addEventListener('input', handleSliderChange));

    resetSlidersBtn.addEventListener('click', () => {
      const t = state.telemetry;
      rpmSlider.value = t.rpm;
      voltSlider.value = t.voltage;
      battSlider.value = clamp(t.battery, 10.0, 14.2);
      handleSliderChange();
    });

    // --- Alerts Controls ---
    document.querySelectorAll('[data-alert-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-alert-filter]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.alertFilter = btn.dataset.alertFilter;
        renderAlerts();
      });
    });

    $('alerts-full-list').addEventListener('click', (e) => {
      const ackBtn = e.target.closest('[data-ack-id]');
      if (!ackBtn) return;
      const target = state.alerts.find((a) => a.id === ackBtn.dataset.ackId);
      if (target) {
        target.unread = false;
        renderAlerts();
      }
    });

    $('alerts-mark-read-btn').addEventListener('click', () => {
      state.alerts.forEach((a) => { a.unread = false; });
      renderAlerts();
      showToast('All alerts marked as read.', 'success');
    });

    const sampleAlertPool = [
      { type: 'warning', title: 'Low Turbine RPM', message: 'Simulated demo alert: water wheel rotation dropped to 74 RPM.' },
      { type: 'warning', title: 'Low Battery Voltage', message: 'Simulated demo alert: shelter battery bank measured 11.6 V.' },
      { type: 'critical', title: 'Poor Performance', message: 'Simulated demo alert: Fuzzy Logic performance dropped to 34 pts.' },
      { type: 'critical', title: 'Turbine Stopped', message: 'Simulated demo alert: rotor speed reached 0 RPM.' },
      { type: 'critical', title: 'ESP32 Disconnected', message: 'Simulated demo alert: Wi-Fi node failed to report telemetry.' },
      { type: 'normal', title: 'System Operating Normally', message: 'Simulated demo alert: all turbine and battery readings recovered.' }
    ];
    let sampleAlertIdx = 0;

    $('alerts-test-btn').addEventListener('click', () => {
      const item = sampleAlertPool[sampleAlertIdx % sampleAlertPool.length];
      sampleAlertIdx += 1;
      addAlert(item.type, item.title, item.message);
      showToast(`Simulated alert: ${item.title}`, item.type === 'critical' ? 'error' : item.type === 'warning' ? 'warning' : 'success');
    });

    // --- Settings Forms & Demo Controls ---
    $('profile-settings-form').addEventListener('submit', (e) => {
      e.preventDefault();
      state.user.name = $('set-fullname').value.trim() || 'Engr. Alex Rivera';
      state.user.email = $('set-email').value.trim() || 'admin@hydromonitor.demo';
      state.user.site = $('set-site').value.trim();
      updateUserProfileUI();
      showToast('Profile updated for this prototype session.', 'success');
    });

    $('password-settings-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const curr = $('set-curr-pass').value;
      const next = $('set-new-pass').value;
      const conf = $('set-confirm-pass').value;

      if (!curr || !next || !conf) {
        showToast('Please fill out all password fields.', 'warning');
        return;
      }
      if (next.length < 6) {
        showToast('New password must be at least 6 characters.', 'warning');
        return;
      }
      if (next !== conf) {
        showToast('New password and confirmation do not match.', 'error');
        return;
      }
      e.target.reset();
      showToast('Password updated (Visual Prototype Only — not stored).', 'success');
    });

    $('threshold-settings-form').addEventListener('submit', (e) => {
      e.preventDefault();
      state.thresholds.minNormalRpm = Number($('thresh-min-rpm').value) || DEFAULT_THRESHOLDS.minNormalRpm;
      state.thresholds.minNormalVolt = Number($('thresh-min-volt').value) || DEFAULT_THRESHOLDS.minNormalVolt;
      state.thresholds.lowBatteryVolt = Number($('thresh-low-batt').value) || DEFAULT_THRESHOLDS.lowBatteryVolt;
      state.thresholds.critBatteryVolt = Number($('thresh-crit-batt').value) || DEFAULT_THRESHOLDS.critBatteryVolt;
      renderAllLiveViews();
      showToast('Monitoring thresholds applied to Fuzzy Logic & alerts.', 'success');
    });

    $('reset-thresholds-btn').addEventListener('click', () => {
      state.thresholds = { ...DEFAULT_THRESHOLDS };
      $('thresh-min-rpm').value = DEFAULT_THRESHOLDS.minNormalRpm;
      $('thresh-min-volt').value = DEFAULT_THRESHOLDS.minNormalVolt;
      $('thresh-low-batt').value = DEFAULT_THRESHOLDS.lowBatteryVolt;
      $('thresh-crit-batt').value = DEFAULT_THRESHOLDS.critBatteryVolt;
      renderAllLiveViews();
      showToast('Monitoring thresholds restored to defaults.', 'info');
    });

    $('set-auto-update').addEventListener('change', (e) => {
      state.autoUpdate = e.target.checked;
      $('mon-stream-btn-text').textContent = state.autoUpdate ? 'Pause Simulation' : 'Resume Simulation';
      if (state.autoUpdate) startSimulationTimer();
      else stopSimulationTimer();
      showToast(state.autoUpdate ? 'Auto-update enabled.' : 'Auto-update paused.', 'info');
    });

    $('set-update-interval').addEventListener('change', (e) => {
      state.updateIntervalMs = Number(e.target.value) || 3000;
      if (state.autoUpdate) startSimulationTimer();
      showToast(`Simulation interval set to ${state.updateIntervalMs / 1000}s.`, 'info');
    });

    $('reset-demo-btn').addEventListener('click', () => {
      state.thresholds = { ...DEFAULT_THRESHOLDS };
      state.telemetry.totalEnergyKwh = 1.24;
      state.alerts = createInitialAlerts();
      state.autoUpdate = true;
      $('set-auto-update').checked = true;
      $('mon-stream-btn-text').textContent = 'Pause Simulation';
      seedLiveStream();
      setScenario('normal', false);
      renderAlerts();
      startSimulationTimer();
      showToast('All demo readings and alerts reset to defaults.', 'success');
    });
  }

  /* ------------------------------------------------------------------------
     14. BOOTSTRAP
  ------------------------------------------------------------------------ */
  function init() {
    state.alerts = createInitialAlerts();
    seedLiveStream();
    updateUserProfileUI();
    updateClock();
    setInterval(updateClock, 1000);
    bindEvents();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
