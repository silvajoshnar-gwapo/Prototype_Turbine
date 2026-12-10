/* ==========================================================================
   HYDROMONITOR — Interactive IoT Micro-Hydropower Simulation Engine
   --------------------------------------------------------------------------
   ARCHITECTURE NOTE (Hardware Integration Ready):
   All telemetry values in this prototype are generated client-side by
   `SimulatedESP32Provider` to demonstrate an irrigation-based recyclable
   micro-hydropower system without physical hardware attached.
   To integrate a real ESP32 in the future, swap `telemetryProvider` with
   `LiveESP32Provider` pointing at your ESP32 HTTP/WebSocket endpoint.
   ========================================================================== */

(() => {
  'use strict';

  /* ------------------------------------------------------------------------
     1. DEMO CREDENTIALS, CONSTANTS & HARDWARE-READY TELEMETRY ADAPTER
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

  // Realistic irrigation-channel micro-hydropower operating targets
  const SCENARIO_TARGETS = {
    normal:      { label: 'Normal Irrigation Flow (Good)', rpm: 144, volt: 12.6, batt: 12.8, espOnline: true,  netOnline: true  },
    slow:        { label: 'Low Irrigation Flow (Moderate)', rpm: 84,  volt: 10.2, batt: 11.9, espOnline: true,  netOnline: true  },
    low_battery: { label: 'Low Battery Reserve (Warning)',  rpm: 112, volt: 11.4, batt: 11.2, espOnline: true,  netOnline: true  },
    stopped:     { label: 'Turbine Stopped (Poor)',         rpm: 0,   volt: 0.0,  batt: 11.5, espOnline: true,  netOnline: true  },
    offline:     { label: 'ESP32 Disconnected',             rpm: 0,   volt: 0.0,  batt: 12.4, espOnline: false, netOnline: false }
  };

  const SHELTER_LOAD_MODES = [
    { key: 'full', lamps: 3, watts: 18.0, label: '3 LED Lamps Active', short: '3/3 LEDs', status: 'Powered (3 LED Bulbs)' },
    { key: 'eco',  lamps: 1, watts: 6.0,  label: 'Eco Mode (1 Lamp)',  short: '1/3 LED',  status: 'Eco Mode (1 LED Bulb)' },
    { key: 'off',  lamps: 0, watts: 0.0,  label: 'Lighting Standby',   short: 'Standby',  status: 'Standby (Lights Off)' }
  ];

  const state = {
    isAuthenticated: false,
    activePage: 'dashboard',
    user: {
      name: 'Alex Rivera',
      email: 'admin@hydromonitor.demo',
      site: 'Riverside Shelter #1'
    },

    // Simulation & connectivity controls
    scenario: 'normal',
    autoUpdate: true,
    updateIntervalMs: 3000,
    timerId: null,
    packetSeq: 1040,
    shelterLoadIdx: 0, // 0 = full (3 LEDs), 1 = eco (1 LED), 2 = off
    espOverride: null, // null = follow scenario, boolean = manual live override
    netOverride: null,
    thresholds: { ...DEFAULT_THRESHOLDS },

    // Current simulated live sensor readings (from SimulatedESP32Provider)
    telemetry: {
      rpm: 142,
      voltage: 12.6,
      current: 2.8,
      power: 35.3,
      battery: 12.8,
      totalEnergyKwh: 1.24,
      rssi: -58,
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

    // Anomaly tracker to fire realistic non-spammy alerts on threshold crossings
    activeFaults: {
      espOffline: false,
      netOffline: false,
      turbineStopped: false,
      lowRpm: false,
      lowVolt: false,
      lowBatt: false,
      poorPerf: false
    },

    liveStream: {
      labels: [],
      rpm: [],
      voltage: [],
      current: [],
      power: [],
      battery: []
    },
    packetLogs: [],
    fuzzyManualMode: false,

    histPeriod: 'daily',
    histFilter: { startDate: '', endDate: '', perf: 'all' },
    alertFilter: 'all',
    alerts: []
  };

  const charts = {
    dashPowerTrend: null,
    dashStability: null,
    monLive: null,
    histPower: null,
    histBattery: null
  };

  /* ------------------------------------------------------------------------
     HARDWARE-READY PROVIDER ABSTRACTION
     Swap `telemetryProvider` with `createLiveESP32Provider('http://192.168.4.1/api/telemetry')`
     when connecting to a physical ESP32 microcontroller in the future.
  ------------------------------------------------------------------------ */
  const SimulatedESP32Provider = {
    mode: 'SIMULATED_DEMO',
    readPacket(currentState) {
      const target = SCENARIO_TARGETS[currentState.scenario] || SCENARIO_TARGETS.normal;
      const espOnline = currentState.espOverride !== null ? currentState.espOverride : target.espOnline;
      const netOnline = currentState.netOverride !== null ? currentState.netOverride : target.netOnline;
      const loadMode = SHELTER_LOAD_MODES[currentState.shelterLoadIdx] || SHELTER_LOAD_MODES[0];

      // If ESP32 link is down, report disconnected packet while preserving last known local battery
      if (!espOnline) {
        return {
          seq: ++currentState.packetSeq,
          rpm: 0,
          voltage: 0.0,
          current: 0.0,
          power: 0.0,
          battery: currentState.telemetry.battery,
          rssi: 0,
          espOnline: false,
          netOnline
        };
      }

      // Smooth mean-reverting irrigation waterwheel dynamics
      const prev = currentState.telemetry;
      const rpmNoise = target.rpm === 0 ? 0 : randomInRange(-5, 5);
      const nextRpm = target.rpm === 0
        ? Math.max(0, Math.round(prev.rpm * 0.25))
        : Math.round(clamp(prev.rpm + (target.rpm - prev.rpm) * 0.55 + rpmNoise, 0, 195));

      // Generator DC voltage proportional to wheel RPM (12V buck-boost regulated plateau)
      let rawVolt = nextRpm <= 5 ? 0 : (nextRpm / 142) * 12.6 + randomInRange(-0.18, 0.18);
      if (target.volt > 0) {
        rawVolt = rawVolt * 0.65 + target.volt * 0.35;
      }
      const nextVolt = Number(clamp(rawVolt, 0, 14.4).toFixed(1));

      // Realistic output current based on generator voltage + irrigation torque + shelter load demand
      const loadFactor = loadMode.watts > 0 ? 0.22 * (loadMode.watts / 18) : 0;
      const baseCurr = nextVolt <= 0.6 ? 0 : (nextRpm / 142) * (2.6 + loadFactor) + randomInRange(-0.14, 0.14);
      const nextCurr = Number(clamp(baseCurr, 0, 4.4).toFixed(1));

      // Exact electrical power P = V * I
      const nextPower = Number((nextVolt * nextCurr).toFixed(1));

      // Realistic battery voltage drift toward target influenced by net power vs shelter LED load
      const netWatts = nextPower - loadMode.watts;
      const chargeBias = netWatts > 4 ? 0.04 : netWatts < -4 ? -0.05 : 0;
      const nextBatt = Number(
        clamp(
          prev.battery + (target.batt - prev.battery) * 0.35 + chargeBias + randomInRange(-0.04, 0.04),
          10.4,
          13.8
        ).toFixed(1)
      );

      const nextRssi = Math.round(clamp(-58 + randomInRange(-5, 4), -78, -46));

      return {
        seq: ++currentState.packetSeq,
        rpm: nextRpm,
        voltage: nextVolt,
        current: nextCurr,
        power: nextPower,
        battery: nextBatt,
        rssi: nextRssi,
        espOnline: true,
        netOnline
      };
    }
  };

  /* ------------------------------------------------------------------------
     2. SAMPLE HISTORICAL DATASETS (FUZZY CLASSIFICATIONS COMPUTED DYNAMICALLY)
        Note: No hardcoded `perf` strings — every record is evaluated by
        `evaluateSimulatedFuzzyLogic(rpm, voltage, battery)` on read.
  ------------------------------------------------------------------------ */
  function getLocalIsoDate(d = new Date()) {
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }

  function createInitialHistoricalData() {
    const todayIso = getLocalIsoDate();
    return {
      daily: [
        { date: '2026-11-28', label: 'Nov 28', rpm: 122, voltage: 12.1, current: 2.4, power: 29.0, battery: 12.5 },
        { date: '2026-11-29', label: 'Nov 29', rpm: 149, voltage: 12.8, current: 3.0, power: 38.4, battery: 12.8 },
        { date: '2026-11-30', label: 'Nov 30', rpm: 154, voltage: 12.9, current: 3.1, power: 40.0, battery: 13.0 },
        { date: '2026-12-01', label: 'Dec 01', rpm: 141, voltage: 12.5, current: 2.8, power: 35.0, battery: 12.8 },
        { date: '2026-12-02', label: 'Dec 02', rpm: 96,  voltage: 10.8, current: 1.9, power: 20.5, battery: 12.0 },
        { date: '2026-12-03', label: 'Dec 03', rpm: 136, voltage: 12.4, current: 2.7, power: 33.5, battery: 12.6 },
        { date: '2026-12-04', label: 'Dec 04', rpm: 48,  voltage: 6.4,  current: 0.9, power: 5.8,  battery: 11.4 },
        { date: '2026-12-05', label: 'Dec 05', rpm: 90,  voltage: 10.4, current: 1.7, power: 17.7, battery: 11.9 },
        { date: '2026-12-06', label: 'Dec 06', rpm: 38,  voltage: 5.4,  current: 0.8, power: 4.3,  battery: 11.2 },
        { date: '2026-12-07', label: 'Dec 07', rpm: 132, voltage: 12.3, current: 2.6, power: 32.0, battery: 12.5 },
        { date: '2026-12-08', label: 'Dec 08', rpm: 102, voltage: 11.0, current: 2.0, power: 22.0, battery: 12.1 },
        { date: '2026-12-09', label: 'Dec 09', rpm: 146, voltage: 12.7, current: 2.9, power: 36.8, battery: 12.8 },
        { date: todayIso,     label: 'Today (Live)', rpm: 142, voltage: 12.6, current: 2.8, power: 35.3, battery: 12.8, isLive: true }
      ],
      weekly: [
        { date: '2026-10-18', label: 'Wk 42 (Oct 18)', rpm: 128, voltage: 12.2, current: 2.5, power: 30.5, battery: 12.6 },
        { date: '2026-10-25', label: 'Wk 43 (Oct 25)', rpm: 135, voltage: 12.4, current: 2.7, power: 33.5, battery: 12.7 },
        { date: '2026-11-01', label: 'Wk 44 (Nov 01)', rpm: 94,  voltage: 10.6, current: 1.8, power: 19.1, battery: 12.0 },
        { date: '2026-11-08', label: 'Wk 45 (Nov 08)', rpm: 141, voltage: 12.6, current: 2.8, power: 35.3, battery: 12.8 },
        { date: '2026-11-15', label: 'Wk 46 (Nov 15)', rpm: 46,  voltage: 6.2,  current: 0.9, power: 5.6,  battery: 11.3 },
        { date: '2026-11-22', label: 'Wk 47 (Nov 22)', rpm: 132, voltage: 12.3, current: 2.6, power: 32.0, battery: 12.6 },
        { date: '2026-11-29', label: 'Wk 48 (Nov 29)', rpm: 100, voltage: 10.9, current: 2.0, power: 21.8, battery: 12.1 },
        { date: '2026-12-06', label: 'Wk 49 (Dec 06)', rpm: 54,  voltage: 7.0,  current: 1.0, power: 7.0,  battery: 11.4 },
        { date: todayIso,     label: 'This Week (Live)', rpm: 142, voltage: 12.6, current: 2.8, power: 35.3, battery: 12.8, isLive: true }
      ],
      monthly: [
        { date: '2026-06-01', label: 'Jun 2026', rpm: 50,  voltage: 6.8,  current: 1.0, power: 6.8,  battery: 11.3 },
        { date: '2026-07-01', label: 'Jul 2026', rpm: 126, voltage: 12.1, current: 2.4, power: 29.0, battery: 12.5 },
        { date: '2026-08-01', label: 'Aug 2026', rpm: 148, voltage: 12.8, current: 3.0, power: 38.4, battery: 12.9 },
        { date: '2026-09-01', label: 'Sep 2026', rpm: 152, voltage: 12.9, current: 3.1, power: 40.0, battery: 13.0 },
        { date: '2026-10-01', label: 'Oct 2026', rpm: 96,  voltage: 10.7, current: 1.9, power: 20.3, battery: 12.0 },
        { date: '2026-11-01', label: 'Nov 2026', rpm: 104, voltage: 11.1, current: 2.0, power: 22.2, battery: 12.1 },
        { date: '2026-12-01', label: 'Dec 2026 (Live)', rpm: 142, voltage: 12.6, current: 2.8, power: 35.3, battery: 12.8, isLive: true }
      ]
    };
  }

  let HISTORICAL_DATA = createInitialHistoricalData();

  function createInitialAlerts() {
    return [
      {
        id: 'al-1',
        type: 'normal',
        title: 'System Operating Normally',
        message: 'Irrigation canal flow is steady: 142 RPM, 12.6 V DC, and 12.8 V shelter battery reserve.',
        tip: 'No action needed — shelter LED lighting is fully supported.',
        time: 'Just now',
        unread: false
      },
      {
        id: 'al-2',
        type: 'warning',
        title: 'Low Turbine RPM',
        message: 'Wheel speed briefly slowed to 82 RPM during lighter irrigation flow; grade shifted to Moderate.',
        tip: 'Suggested: Check the intake chute screen for leaves or small twigs.',
        time: '18m ago',
        unread: true
      },
      {
        id: 'al-3',
        type: 'warning',
        title: 'Low Battery Voltage',
        message: 'Shelter battery bank dipped to 11.7 V during evening lighting before recharging.',
        tip: 'Suggested: Switch shelter LEDs to Eco Mode until voltage exceeds 12.2 V.',
        time: '1h ago',
        unread: true
      },
      {
        id: 'al-4',
        type: 'critical',
        title: 'Poor Performance',
        message: 'Simulated Fuzzy Logic score fell below 45 pts during a low-flow canal test.',
        tip: 'Suggested: Verify sluice gate alignment and generator belt tension.',
        time: '3h ago',
        unread: true
      },
      {
        id: 'al-5',
        type: 'critical',
        title: 'Turbine Stopped',
        message: 'Zero wheel rotation (0 RPM) recorded during scheduled blade inspection.',
        tip: 'Suggested: Confirm irrigation channel gate is reopened after maintenance.',
        time: 'Yesterday',
        unread: false
      },
      {
        id: 'al-6',
        type: 'critical',
        title: 'ESP32 Disconnected',
        message: 'Simulated ESP32 Wi-Fi heartbeat paused briefly before link recovered.',
        tip: 'Suggested: Check enclosure weather seal and Wi-Fi repeater power.',
        time: 'Yesterday',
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

  function getTimeGreeting() {
    const hr = new Date().getHours();
    if (hr < 12) return 'Good morning';
    if (hr < 18) return 'Good afternoon';
    return 'Good evening';
  }

  function getFirstName(fullName) {
    const cleaned = (fullName || 'Operator').replace(/^(Engr\.|Dr\.|Mr\.|Ms\.)\s+/i, '').trim();
    return cleaned.split(' ')[0] || 'Operator';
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

  function pulseElement(el) {
    if (!el) return;
    el.classList.remove('sensor-pulse-highlight');
    void el.offsetWidth; // trigger reflow
    el.classList.add('sensor-pulse-highlight');
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  /* ------------------------------------------------------------------------
     4. SIMULATED FUZZY LOGIC ENGINE (JAVASCRIPT DEMO ONLY)
  ------------------------------------------------------------------------ */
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

    const rpmLow = trapmf(rpm, -1, 0, Math.max(30, minRpm * 0.42), Math.max(65, minRpm * 0.72));
    const rpmMed = trimf(rpm, Math.max(40, minRpm * 0.45), minRpm * 0.82, minRpm * 1.08);
    const rpmHigh = trapmf(rpm, minRpm * 0.88, minRpm * 1.05, 250, 260);

    const voltLow = trapmf(volt, -1, 0, Math.max(4.5, minVolt * 0.6), Math.max(8.5, minVolt * 0.8));
    const voltMed = trimf(volt, Math.max(6.5, minVolt * 0.62), minVolt * 0.88, minVolt * 1.04);
    const voltHigh = trapmf(volt, minVolt * 0.92, minVolt * 1.02, 18, 20);

    const battCrit = trapmf(batt, 0, 9.0, critBatt, critBatt + 0.45);
    const battLow = trimf(batt, critBatt + 0.1, (critBatt + lowBatt) / 2 + 0.15, lowBatt + 0.35);
    const battNorm = trapmf(batt, lowBatt - 0.05, lowBatt + 0.35, 15.0, 16.0);

    const rules = [
      { text: 'IF RPM is Normal AND Voltage is Normal AND Battery is Normal → Good Performance', strength: Math.min(rpmHigh, voltHigh, battNorm), output: 92 },
      { text: 'IF RPM is Normal AND Voltage is Normal AND Battery is Low → Moderate-High Performance', strength: Math.min(rpmHigh, voltHigh, battLow), output: 72 },
      { text: 'IF RPM is Moderate AND Voltage is Moderate → Moderate Performance', strength: Math.min(rpmMed, voltMed), output: 60 },
      { text: 'IF RPM is Normal AND Voltage is Moderate → Moderate Performance', strength: Math.min(rpmHigh, voltMed), output: 68 },
      { text: 'IF RPM is Moderate AND Battery is Normal → Moderate Performance', strength: Math.min(rpmMed, battNorm), output: 64 },
      { text: 'IF Battery is Critical → Poor Performance (Shelter Backup At Risk)', strength: battCrit, output: 28 },
      { text: 'IF RPM is Low OR Voltage is Low → Poor Performance', strength: Math.max(rpmLow, voltLow), output: 22 }
    ];

    let weightedSum = 0;
    let totalWeight = 0;
    rules.forEach((r) => {
      if (r.strength > 0) {
        weightedSum += r.strength * r.output;
        totalWeight += r.strength;
      }
    });

    let score = totalWeight > 0
      ? weightedSum / totalWeight
      : clamp((rpm / 150) * 40 + (volt / 13) * 35 + ((batt - 10.5) / 2.5) * 25, 0, 100);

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
    let subtitle = 'Low hydro generation or critical battery reserve — check soon.';
    let explanation = '';

    if (score >= 75) {
      classification = 'Good Performance';
      shortLabel = 'Good';
      level = 'good';
      subtitle = 'Optimal hydro generation & healthy shelter battery reserve.';
      explanation = `Irrigation turbine speed (${rpm} RPM), generator voltage (${volt.toFixed(1)} V), and battery reserve (${batt.toFixed(1)} V) are comfortably within nominal operating range. Shelter LED lamps stay brightly lit while surplus energy charges the battery.`;
    } else if (score >= 45) {
      classification = 'Moderate Performance';
      shortLabel = 'Moderate';
      level = 'moderate';
      subtitle = 'Reduced irrigation flow or softer battery margin — monitor closely.';
      explanation = `Current readings (${rpm} RPM, ${volt.toFixed(1)} V, Battery ${batt.toFixed(1)} V) indicate moderate output. Shelter lighting stays steady via battery buffering, though inspecting the irrigation intake screen will help recover full speed.`;
    } else {
      classification = 'Poor Performance';
      shortLabel = 'Poor';
      level = 'poor';
      subtitle = 'Insufficient turbine output or critical battery level detected.';
      explanation = `Simulated inputs dropped into critical range (${rpm} RPM, ${volt.toFixed(1)} V, Battery ${batt.toFixed(1)} V). Recommend inspecting the recyclable wheel for blockage, verifying generator leads, and switching shelter LEDs to Eco Mode.`;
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
     5. DERIVED STATUS HELPERS & LIVE ANOMALY DETECTOR
  ------------------------------------------------------------------------ */
  function getTurbineStatus(rpm, espOnline) {
    if (!espOnline) return { text: 'Stopped', key: 'stopped', sub: 'Waiting for ESP32 link' };
    if (rpm <= 12) return { text: 'Stopped', key: 'stopped', sub: 'Wheel paused or stalled' };
    if (rpm < state.thresholds.minNormalRpm) return { text: 'Slow', key: 'slow', sub: 'Lighter irrigation flow' };
    return { text: 'Running', key: 'running', sub: 'Smooth, steady rotation' };
  }

  function getBatteryStatus(battVolt) {
    const pct = clamp(Math.round(((battVolt - 10.4) / 2.7) * 100), 8, 98);
    const loadMode = SHELTER_LOAD_MODES[state.shelterLoadIdx] || SHELTER_LOAD_MODES[0];
    const wattsDraw = Math.max(loadMode.watts, 3.0);
    const estHours = clamp(((pct / 100) * 180) / wattsDraw, 0.8, 36.0).toFixed(1);

    if (battVolt <= state.thresholds.critBatteryVolt) {
      return { text: 'Critical', cls: 'poor', barCls: 'coral', pct, estHours };
    }
    if (battVolt <= state.thresholds.lowBatteryVolt) {
      return { text: 'Low', cls: 'moderate', barCls: 'warm', pct, estHours };
    }
    return { text: 'Normal', cls: 'good', barCls: 'mint', pct, estHours };
  }

  // Automatically monitors live simulated telemetry against thresholds and fires alerts on state transitions
  function evaluateLiveAnomalies(t, turb, batt, fuzzy) {
    const f = state.activeFaults;

    // 1. ESP32 Link
    if (!t.espOnline && !f.espOffline) {
      f.espOffline = true;
      addAlert('critical', 'ESP32 Disconnected', 'Simulated ESP32 telemetry heartbeat timed out.', 'Suggested: Click the ESP32 tile or check enclosure power.');
    } else if (t.espOnline && f.espOffline) {
      f.espOffline = false;
      addAlert('normal', 'ESP32 Reconnected', `Simulated ESP32 node restored (RSSI: ${t.rssi} dBm).`, 'Live telemetry packets are flowing again.');
    }

    // 2. Internet Link
    if (!t.netOnline && !f.netOffline) {
      f.netOffline = true;
      addAlert('warning', 'Internet Link Offline', 'Simulated cloud uplink interrupted; ESP32 buffering packets locally.', 'Suggested: Check Wi-Fi gateway connection.');
    } else if (t.netOnline && f.netOffline) {
      f.netOffline = false;
      addAlert('normal', 'Internet Sync Restored', 'Simulated cloud synchronization resumed cleanly.', 'Buffered readings synchronized.');
    }

    if (!t.espOnline) return;

    // 3. Turbine Stopped
    const isStopped = turb.key === 'stopped';
    if (isStopped && !f.turbineStopped) {
      f.turbineStopped = true;
      addAlert('critical', 'Turbine Stopped', `Zero/stalled rotation detected (${t.rpm} RPM). Generator output dropped to ${t.voltage.toFixed(1)} V.`, 'Suggested: Inspect irrigation wheel for blockage or click Start Turbine.');
    } else if (!isStopped && f.turbineStopped) {
      f.turbineStopped = false;
    }

    // 4. Low Turbine RPM
    const isLowRpm = !isStopped && t.rpm < state.thresholds.minNormalRpm;
    if (isLowRpm && !f.lowRpm) {
      f.lowRpm = true;
      addAlert('warning', 'Low Turbine RPM', `Turbine speed (${t.rpm} RPM) fell below the ${state.thresholds.minNormalRpm} RPM threshold.`, 'Suggested: Check irrigation intake mesh for leaves or debris.');
    } else if (!isLowRpm && f.lowRpm) {
      f.lowRpm = false;
    }

    // 5. Low Battery Voltage
    const isLowBatt = t.battery <= state.thresholds.lowBatteryVolt;
    if (isLowBatt && !f.lowBatt) {
      f.lowBatt = true;
      const sev = t.battery <= state.thresholds.critBatteryVolt ? 'critical' : 'warning';
      addAlert(sev, 'Low Battery Voltage', `Shelter battery bank reached ${t.battery.toFixed(1)} V (${batt.text}).`, 'Suggested: Switch Shelter LEDs to Eco Mode to extend runtime.');
    } else if (!isLowBatt && f.lowBatt) {
      f.lowBatt = false;
    }

    // 6. Poor Fuzzy Performance
    const isPoor = fuzzy.level === 'poor';
    if (isPoor && !f.poorPerf) {
      f.poorPerf = true;
      addAlert('critical', 'Poor Performance', `Simulated Fuzzy Logic evaluated performance at ${fuzzy.score.toFixed(1)} pts (${fuzzy.classification}).`, 'Suggested: Review RPM, DC voltage, and battery inputs in Fuzzy Logic Lab.');
    } else if (!isPoor && f.poorPerf) {
      f.poorPerf = false;
      if (fuzzy.level === 'good') {
        addAlert('normal', 'System Operating Normally', `Performance recovered to ${fuzzy.score.toFixed(1)} pts (${t.rpm} RPM, ${t.voltage.toFixed(1)} V).`, 'Full shelter lighting supported.');
      }
    }
  }

  /* ------------------------------------------------------------------------
     6. LIVE SIMULATION ENGINE & DYNAMIC HISTORICAL SYNC
  ------------------------------------------------------------------------ */
  function seedLiveStream() {
    state.liveStream = { labels: [], rpm: [], voltage: [], current: [], power: [], battery: [] };
    const now = Date.now();
    for (let i = 11; i >= 0; i--) {
      const t = new Date(now - i * state.updateIntervalMs);
      const rpm = Math.round(randomInRange(136, 148));
      const voltage = Number(randomInRange(12.3, 12.8).toFixed(1));
      const current = Number(randomInRange(2.6, 3.0).toFixed(1));
      const power = Number((voltage * current).toFixed(1));
      const battery = Number(randomInRange(12.6, 12.9).toFixed(1));
      state.liveStream.labels.push(formatTimeShort(t));
      state.liveStream.rpm.push(rpm);
      state.liveStream.voltage.push(voltage);
      state.liveStream.current.push(current);
      state.liveStream.power.push(power);
      state.liveStream.battery.push(battery);
    }
    state.packetLogs = [
      {
        time: formatTimeShort(),
        offline: false,
        text: '{"seq":1040,"node":"ESP32-IRRIG-01","rpm":142,"v":12.6,"i":2.8,"p":35.3,"batt":12.8,"rssi":-58,"sim":true}'
      }
    ];
  }

  function syncLiveDataIntoHistory(t) {
    // Keep the latest "Live" row in Daily, Weekly, and Monthly datasets dynamically updated.
    // Its Performance Class is always derived from evaluateSimulatedFuzzyLogic() when read.
    ['daily', 'weekly', 'monthly'].forEach((period) => {
      const list = HISTORICAL_DATA[period];
      const liveRow = list && list.find((r) => r.isLive);
      if (liveRow) {
        liveRow.rpm = t.rpm;
        liveRow.voltage = t.voltage;
        liveRow.current = t.current;
        liveRow.power = t.power;
        liveRow.battery = t.battery;
      }
    });
    if (state.activePage === 'history') {
      renderHistoricalPage(false);
    }
  }

  function logSnapshotToHistory() {
    const t = state.telemetry;
    const fuzzy = evaluateSimulatedFuzzyLogic(t.rpm, t.voltage, t.battery);
    const now = new Date();
    const todayIso = getLocalIsoDate(now);
    const timeTag = formatTimeShort(now);

    HISTORICAL_DATA.daily.push({
      date: todayIso,
      label: `Snap ${timeTag}`,
      rpm: t.rpm,
      voltage: t.voltage,
      current: t.current,
      power: t.power,
      battery: t.battery
    });

    if (HISTORICAL_DATA.daily.length > 24) {
      HISTORICAL_DATA.daily.shift();
    }

    renderHistoricalPage(true);
    showToast(`Logged snapshot (${t.rpm} RPM, ${t.power.toFixed(1)} W • ${fuzzy.classification}) to Historical Records.`, 'success');
  }

  function stepSimulation() {
    state.prevTelemetry = { ...state.telemetry };

    const packet = SimulatedESP32Provider.readPacket(state);
    const energyDeltaKwh = (packet.power * (state.updateIntervalMs / 3600000)) * 20;

    state.telemetry = {
      rpm: packet.rpm,
      voltage: packet.voltage,
      current: packet.current,
      power: packet.power,
      battery: packet.battery,
      totalEnergyKwh: Number((state.telemetry.totalEnergyKwh + energyDeltaKwh).toFixed(3)),
      rssi: packet.rssi,
      espOnline: packet.espOnline,
      netOnline: packet.netOnline
    };

    const timeLabel = formatTimeShort();
    state.liveStream.labels.push(timeLabel);
    state.liveStream.rpm.push(packet.rpm);
    state.liveStream.voltage.push(packet.voltage);
    state.liveStream.current.push(packet.current);
    state.liveStream.power.push(packet.power);
    state.liveStream.battery.push(packet.battery);

    if (state.liveStream.labels.length > 14) {
      state.liveStream.labels.shift();
      state.liveStream.rpm.shift();
      state.liveStream.voltage.shift();
      state.liveStream.current.shift();
      state.liveStream.power.shift();
      state.liveStream.battery.shift();
    }

    state.packetLogs.unshift({
      time: timeLabel,
      offline: !packet.espOnline,
      text: packet.espOnline
        ? `{"seq":${packet.seq},"node":"ESP32-IRRIG-01","rpm":${packet.rpm},"v":${packet.voltage},"i":${packet.current},"p":${packet.power},"batt":${packet.battery},"rssi":${packet.rssi},"sim":true}`
        : `{"seq":${packet.seq},"error":"ESP32_HEARTBEAT_TIMEOUT","status":"DISCONNECTED","sim":true}`
    });
    if (state.packetLogs.length > 14) state.packetLogs.pop();

    const turb = getTurbineStatus(state.telemetry.rpm, state.telemetry.espOnline);
    const batt = getBatteryStatus(state.telemetry.battery);
    const fuzzy = evaluateSimulatedFuzzyLogic(state.telemetry.rpm, state.telemetry.voltage, state.telemetry.battery);

    evaluateLiveAnomalies(state.telemetry, turb, batt, fuzzy);
    syncLiveDataIntoHistory(state.telemetry);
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
    state.espOverride = null;
    state.netOverride = null;

    // Smoothly snap telemetry close to new target for immediate responsive demo feedback
    const target = SCENARIO_TARGETS[newScenario] || SCENARIO_TARGETS.normal;
    state.telemetry.rpm = target.rpm;
    state.telemetry.voltage = target.volt;
    state.telemetry.battery = target.batt;

    ['dash-scenario-select', 'mon-scenario-select', 'set-scenario'].forEach((id) => {
      const el = $(id);
      if (el) el.value = newScenario;
    });

    stepSimulation();

    if (notify) {
      const toastType = newScenario === 'stopped' || newScenario === 'offline' ? 'error'
        : newScenario === 'slow' || newScenario === 'low_battery' ? 'warning' : 'success';
      showToast(`Simulation Mode: ${target.label}`, toastType);
    }
  }

  function cycleTurbineState() {
    if (state.scenario === 'normal') setScenario('slow', true);
    else if (state.scenario === 'slow') setScenario('stopped', true);
    else setScenario('normal', true);
  }

  function toggleTurbineStartStop() {
    const isStopped = state.scenario === 'stopped' || state.telemetry.rpm <= 12;
    setScenario(isStopped ? 'normal' : 'stopped', true);
  }

  function toggleShelterLoad() {
    state.shelterLoadIdx = (state.shelterLoadIdx + 1) % SHELTER_LOAD_MODES.length;
    const mode = SHELTER_LOAD_MODES[state.shelterLoadIdx];
    renderAllLiveViews();
    showToast(`Shelter Lighting switched to: ${mode.label} (${mode.watts.toFixed(0)} W)`, 'info');
  }

  function toggleEsp32Connection() {
    const nextOnline = !state.telemetry.espOnline;
    state.espOverride = nextOnline;
    if (nextOnline && state.scenario === 'offline') {
      state.scenario = 'normal';
      ['dash-scenario-select', 'mon-scenario-select', 'set-scenario'].forEach((id) => {
        const el = $(id);
        if (el) el.value = 'normal';
      });
    }
    stepSimulation();
    showToast(nextOnline ? 'Simulated ESP32 reconnected.' : 'Simulated ESP32 disconnected.', nextOnline ? 'success' : 'error');
  }

  function toggleInternetConnection() {
    const nextOnline = !state.telemetry.netOnline;
    state.netOverride = nextOnline;
    stepSimulation();
    showToast(nextOnline ? 'Simulated Internet connection restored.' : 'Simulated Internet offline (local buffering).', nextOnline ? 'success' : 'warning');
  }

  /* ------------------------------------------------------------------------
     7. RENDERING ALL LIVE VIEWS
  ------------------------------------------------------------------------ */
  function renderAllLiveViews() {
    const t = state.telemetry;
    const p = state.prevTelemetry;
    const turb = getTurbineStatus(t.rpm, t.espOnline);
    const batt = getBatteryStatus(t.battery);
    const fuzzy = evaluateSimulatedFuzzyLogic(t.rpm, t.voltage, t.battery);
    const loadMode = SHELTER_LOAD_MODES[state.shelterLoadIdx] || SHELTER_LOAD_MODES[0];
    const shelterLit = loadMode.lamps > 0 && t.battery > 10.6;

    // Footer Online / Offline
    $('footer-net-dot').className = `footer-dot ${t.netOnline ? 'good' : 'poor'}`;
    $('footer-net-text').textContent = t.netOnline ? 'Connected' : 'Offline (Simulated)';
    $('footer-esp-dot').className = `footer-dot ${t.espOnline ? 'good' : 'poor'}`;
    $('footer-esp-text').textContent = t.espOnline ? 'Online (Simulated)' : 'Disconnected';

    // --- Dashboard Hero Banner ---
    $('hero-turbine-card').className = `turbine-status-card status-${turb.key} clickable-card`;
    $('dash-turbine-status').textContent = turb.text;
    $('impact-runtime').textContent = `~${batt.estHours} hrs`;

    $('hero-bulb-dot').classList.toggle('dim', !shelterLit);
    $('hero-shelter-status').textContent = `Shelter Lighting: ${loadMode.label}`;

    const summaryEl = $('hero-human-summary');
    if (!t.espOnline) {
      summaryEl.textContent = 'Simulated ESP32 link is offline. Shelter lighting continues safely on local battery reserve.';
    } else if (turb.key === 'stopped') {
      summaryEl.textContent = `The irrigation waterwheel is stopped (${t.rpm} RPM). Shelter lighting runs on battery backup (~${batt.estHours} hrs left).`;
    } else if (turb.key === 'slow') {
      summaryEl.textContent = `Irrigation flow is lighter right now (${t.rpm} RPM). Battery reserve is smoothly buffering ${loadMode.label.toLowerCase()} (~${batt.estHours} hrs).`;
    } else if (batt.cls !== 'good') {
      summaryEl.textContent = `Turbine is running (${t.rpm} RPM) while recharging the shelter battery bank (${t.battery.toFixed(1)} V).`;
    } else {
      summaryEl.textContent = `Irrigation flow is steady (${t.rpm} RPM) and cleanly powering ${loadMode.label.toLowerCase()} with ~${batt.estHours} hrs of battery reserve.`;
    }

    const rotor = $('rpm-rotor-icon');
    rotor.classList.remove('spin-slow', 'spin-medium', 'spin-stopped');
    rotor.classList.add(turb.key === 'running' ? 'spin-slow' : turb.key === 'slow' ? 'spin-medium' : 'spin-stopped');

    // --- 6 KPI Cards ---
    $('dash-rpm-val').textContent = t.rpm;
    $('dash-rpm-hint').textContent = turb.key === 'running' ? 'steady rotation' : turb.key === 'slow' ? 'lighter flow' : 'wheel paused';
    renderDelta($('dash-rpm-delta'), t.rpm - p.rpm, '', 0);

    $('dash-voltage-val').textContent = t.voltage.toFixed(1);
    $('dash-volt-hint').textContent = t.voltage >= state.thresholds.minNormalVolt ? 'regulated 12V bus' : t.voltage > 1 ? 'below 12V nominal' : 'no output';
    renderDelta($('dash-voltage-delta'), t.voltage - p.voltage, 'V', 1);

    $('dash-current-val').textContent = t.current.toFixed(1);
    $('dash-curr-hint').textContent = t.current >= 2.0 ? 'smooth charge draw' : t.current > 0.2 ? 'trickle charge' : 'standby';
    renderDelta($('dash-current-delta'), t.current - p.current, 'A', 1);

    $('dash-power-val').textContent = t.power.toFixed(1);
    $('dash-power-hint').textContent = t.power >= 25 ? 'powers shelter LEDs' : t.power > 2 ? 'partial output' : 'battery backup';
    renderDelta($('dash-power-delta'), t.power - p.power, 'W', 1);

    $('dash-battery-val').textContent = t.battery.toFixed(1);
    const dashBattPill = $('dash-battery-pill');
    dashBattPill.textContent = batt.text;
    dashBattPill.className = `status-badge ${batt.cls}`;
    $('dash-battery-pct').textContent = `${batt.pct}% reserve • demo`;

    $('dash-energy-val').textContent = t.totalEnergyKwh.toFixed(2);
    $('dash-energy-wh').textContent = `${Math.round(t.totalEnergyKwh * 1000).toLocaleString()} Wh generated today`;

    // --- Subsystem Health Table ---
    const rpmPct = Math.round(clamp((t.rpm / 200) * 100, 0, 100));
    const voltPct = Math.round(clamp((t.voltage / 15) * 100, 0, 100));
    const powerPct = Math.round(clamp((t.power / 50) * 100, 0, 100));
    const lightPct = loadMode.lamps === 3 ? 100 : loadMode.lamps === 1 ? 35 : 0;

    updateSubRow('rpm', turb.key === 'running' ? 'good' : turb.key === 'slow' ? 'moderate' : 'poor', turb.key === 'running' ? 'Optimal' : turb.key === 'slow' ? 'Slow' : 'Stopped', rpmPct, `${rpmPct}%`, `${t.rpm} RPM`);
    updateSubRow('volt', t.voltage >= state.thresholds.minNormalVolt ? 'good' : t.voltage >= 8 ? 'moderate' : 'poor', t.voltage >= state.thresholds.minNormalVolt ? 'Stable' : t.voltage >= 8 ? 'Reduced' : 'Low', voltPct, `${voltPct}%`, `${t.voltage.toFixed(1)} V`);
    updateSubRow('power', t.power >= 25 ? 'good' : t.power >= 10 ? 'moderate' : 'poor', t.power >= 25 ? 'Active' : t.power >= 10 ? 'Partial' : 'Standby', powerPct, `${powerPct}%`, `${t.power.toFixed(1)} W`);
    updateSubRow('batt', batt.cls, batt.text, batt.pct, `${batt.pct}%`, `${t.battery.toFixed(1)} V`, batt.barCls);
    updateSubRow('light', loadMode.lamps === 3 ? 'good' : loadMode.lamps === 1 ? 'moderate' : 'poor', loadMode.lamps === 3 ? 'Illuminated' : loadMode.lamps === 1 ? 'Eco Mode' : 'Off', lightPct, loadMode.short, `${loadMode.watts.toFixed(1)} W`, 'warm');

    // --- Dashboard MAIN HIGHLIGHT: Fuzzy Logic Performance Spotlight ---
    const spotlightCard = $('dash-fuzzy-spotlight');
    if (spotlightCard) {
      spotlightCard.classList.remove('level-good', 'level-moderate', 'level-poor');
      spotlightCard.classList.add(`level-${fuzzy.level}`);
    }

    const circumferenceSpotlight = 2 * Math.PI * 72;
    const dashArc = $('dash-fuzzy-arc');
    dashArc.style.strokeDasharray = circumferenceSpotlight.toFixed(2);
    dashArc.style.strokeDashoffset = (circumferenceSpotlight * (1 - fuzzy.score / 100)).toFixed(2);
    dashArc.style.stroke = fuzzy.level === 'good' ? '#10b981' : fuzzy.level === 'moderate' ? '#f59e0b' : '#ef4444';

    $('dash-fuzzy-score').textContent = fuzzy.score.toFixed(1);
    const dashFuzzyLabel = $('dash-fuzzy-label');
    dashFuzzyLabel.textContent = fuzzy.shortLabel;
    dashFuzzyLabel.className = `gauge-sub-center ${fuzzy.level}`;

    const dashFuzzyBadge = $('dash-fuzzy-badge');
    dashFuzzyBadge.className = `spotlight-verdict-pill ${fuzzy.level}`;
    const badgeText = dashFuzzyBadge.querySelector('span:last-child');
    if (badgeText) badgeText.textContent = fuzzy.classification;

    $('dash-fuzzy-rpm').textContent = `${t.rpm} RPM`;
    $('dash-fuzzy-volt').textContent = `${t.voltage.toFixed(1)} V`;
    $('dash-fuzzy-batt').textContent = `${t.battery.toFixed(1)} V`;
    $('dash-fuzzy-desc').textContent = fuzzy.subtitle;

    setDominantTag($('dash-fuzzy-rpm-tag'), fuzzy.memberships.rpm, ['Low', 'Moderate', 'Normal']);
    setDominantTag($('dash-fuzzy-volt-tag'), fuzzy.memberships.volt, ['Low', 'Moderate', 'Normal']);
    setDominantTag($('dash-fuzzy-batt-tag'), fuzzy.memberships.batt, ['Critical', 'Low', 'Normal']);

    $('dash-fuzzy-rpm-bar').style.width = `${rpmPct}%`;
    $('dash-fuzzy-volt-bar').style.width = `${voltPct}%`;
    const dashFuzzyBattBar = $('dash-fuzzy-batt-bar');
    dashFuzzyBattBar.style.width = `${batt.pct}%`;
    dashFuzzyBattBar.className = `soft-bar-fill ${batt.barCls}`;

    const topRule = fuzzy.activeRules[0];
    if (topRule) {
      $('dash-fuzzy-top-rule').textContent = topRule.text;
      $('dash-fuzzy-top-mu').textContent = `μ = ${topRule.strength.toFixed(2)}`;
    } else {
      $('dash-fuzzy-top-rule').textContent = 'Weighted fuzzy centroid blend active across boundary sets';
      $('dash-fuzzy-top-mu').textContent = 'μ = 0.50';
    }

    ['good', 'moderate', 'poor'].forEach((lvl) => {
      const tierEl = $(`dash-tier-${lvl}`);
      if (tierEl) tierEl.classList.toggle('active', lvl === fuzzy.level);
    });

    document.querySelectorAll('.quick-state-btn').forEach((btn) => {
      const matchGood = fuzzy.level === 'good' && btn.classList.contains('good');
      const matchMod = fuzzy.level === 'moderate' && btn.classList.contains('moderate');
      const matchPoor = fuzzy.level === 'poor' && btn.classList.contains('poor');
      btn.classList.toggle('active', matchGood || matchMod || matchPoor);
    });

    // --- Horizontal Micro-Hydro Energy Flow Pipeline ---
    const pipeCard = $('dash-energy-flow');
    pipeCard.classList.remove('flow-running', 'flow-slow', 'flow-stopped');
    pipeCard.classList.add(`flow-${turb.key}`);

    const flowBadge = $('dash-flow-badge');
    flowBadge.className = `healthy-pill ${fuzzy.level}`;
    flowBadge.innerHTML = `<span class="pill-dot"></span> ${fuzzy.level === 'good' ? 'Healthy' : fuzzy.level === 'moderate' ? 'Moderate Flow' : 'Needs Attention'}`;

    $('pipe-intake-txt').textContent = turb.key === 'running' ? 'Steady Flow' : turb.key === 'slow' ? 'Light Flow' : 'Blocked / Off';
    $('pipe-rpm-txt').textContent = `${t.rpm} RPM`;
    $('pipe-power-txt').textContent = `${t.power.toFixed(1)} W Output`;
    $('pipe-batt-txt').textContent = `${t.battery.toFixed(1)} V ${batt.text}`;
    $('pipe-bulb-circle').classList.toggle('lit', shelterLit);
    $('pipe-light-txt').textContent = loadMode.label;

    // --- Real-Time Monitoring Page ---
    const turbBtnText = $('mon-turbine-power-text');
    if (turbBtnText) turbBtnText.textContent = turb.key === 'stopped' ? 'Start Turbine' : 'Stop Turbine';

    const turbDotCls = turb.key === 'running' ? 'good' : turb.key === 'slow' ? 'moderate' : 'poor';
    $('mon-turbine-dot').className = `live-dot ${turbDotCls}`;
    $('mon-turbine-status').textContent = turb.text;
    $('mon-turbine-sub').textContent = `${turb.sub} • click to cycle`;

    $('mon-esp-dot').className = `live-dot ${t.espOnline ? 'good' : 'poor'}`;
    $('mon-esp-status').textContent = t.espOnline ? 'Connected' : 'Disconnected';
    $('mon-esp-sub').textContent = t.espOnline ? `Simulated Wi-Fi RSSI: ${t.rssi} dBm` : 'Link down • click to reconnect';

    $('mon-net-dot').className = `live-dot ${t.netOnline ? 'good' : 'poor'}`;
    $('mon-net-status').textContent = t.netOnline ? 'Connected' : 'Offline';
    $('mon-net-sub').textContent = t.netOnline ? 'Simulated Cloud Sync Active' : 'Local buffer • click to reconnect';

    $('mon-light-dot').className = `live-dot ${loadMode.lamps === 3 ? 'good' : loadMode.lamps === 1 ? 'moderate' : 'poor'}`;
    $('mon-light-status').textContent = loadMode.status;
    $('mon-light-sub').textContent = `${loadMode.watts.toFixed(0)} W load • click to switch`;

    $('mon-rpm-val').textContent = t.rpm;
    $('mon-rpm-meter').style.width = `${rpmPct}%`;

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
    monBattMeter.className = `soft-bar-fill ${batt.barCls}`;
    monBattMeter.style.width = `${batt.pct}%`;

    $('mon-last-updated').textContent = state.autoUpdate ? `Updated ${formatTimeShort()}` : 'Stream Paused';
    renderPacketLogs();

    if (!state.fuzzyManualMode) {
      $('fuzzy-rpm-slider').value = t.rpm;
      $('fuzzy-volt-slider').value = t.voltage;
      $('fuzzy-batt-slider').value = clamp(t.battery, 10.0, 14.2);
      renderFuzzyAssessmentPage(t.rpm, t.voltage, t.battery);
    }

    updateLiveCharts();
  }

  function updateSubRow(key, level, stateLabel, pct, pctLabel, valText, barColorOverride) {
    const dot = $(`sub-dot-${key}`);
    const st = $(`sub-state-${key}`);
    const bar = $(`sub-bar-${key}`);
    const pctEl = $(`sub-pct-${key}`);
    const valEl = $(`sub-val-${key}`);
    if (dot) dot.className = `inline-dot ${level === 'good' ? '' : level}`;
    if (st) st.textContent = stateLabel;
    if (bar) {
      bar.style.width = `${pct}%`;
      if (barColorOverride) bar.className = `soft-bar-fill ${barColorOverride}`;
    }
    if (pctEl) pctEl.textContent = pctLabel;
    if (valEl) valEl.textContent = valText;
  }

  function renderDelta(el, diff, unit, decimals) {
    if (!el) return;
    const rounded = Number(diff.toFixed(decimals));
    if (rounded > 0) {
      el.className = 'kpi-delta up';
      el.innerHTML = `&#8599; +${rounded.toFixed(decimals)}${unit}`;
    } else if (rounded < 0) {
      el.className = 'kpi-delta down';
      el.innerHTML = `&#8600; ${rounded.toFixed(decimals)}${unit}`;
    } else {
      el.className = 'kpi-delta flat';
      el.innerHTML = `&bull; 0${unit}`;
    }
  }

  function renderPacketLogs() {
    const list = $('mon-packet-log');
    if (!list) return;
    if (state.packetLogs.length === 0) {
      list.innerHTML = '<div class="packet-entry">Packet log cleared. Waiting for next simulated ESP32 payload...</div>';
      return;
    }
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

    const circumferenceLarge = 2 * Math.PI * 74;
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

    $('fuzzy-rpm-readout').textContent = `${Math.round(rpm)} RPM`;
    setDominantTag($('fuzzy-rpm-set'), res.memberships.rpm, ['Low', 'Moderate', 'Normal']);

    $('fuzzy-volt-readout').textContent = `${Number(volt).toFixed(1)} V`;
    setDominantTag($('fuzzy-volt-set'), res.memberships.volt, ['Low', 'Moderate', 'Normal']);

    $('fuzzy-batt-readout').textContent = `${Number(batt).toFixed(1)} V`;
    setDominantTag($('fuzzy-batt-set'), res.memberships.batt, ['Critical', 'Low', 'Normal']);

    updateMembershipBars('rpm', res.memberships.rpm);
    updateMembershipBars('volt', res.memberships.volt);
    updateMembershipBars('batt', res.memberships.batt);

    const rulesList = $('fuzzy-active-rules');
    if (res.activeRules.length === 0) {
      rulesList.innerHTML = '<li><span>Boundary transition blend active</span><span class="rule-weight">&mu; = 0.50</span></li>';
    } else {
      rulesList.innerHTML = res.activeRules
        .map((r) => `<li><span>${r.text}</span><span class="rule-weight">&mu; = ${r.strength.toFixed(2)}</span></li>`)
        .join('');
    }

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
    ['low', 'med', 'high'].forEach((k) => {
      const bar = $(`mem-${prefix}-${k}`);
      const val = $(`mem-${prefix}-${k}-val`);
      if (bar) bar.style.width = `${Math.round(mem[k] * 100)}%`;
      if (val) val.textContent = mem[k].toFixed(2);
    });
  }

  /* ------------------------------------------------------------------------
     9. ALERTS & NOTIFICATIONS
  ------------------------------------------------------------------------ */
  function addAlert(type, title, message, tip = '') {
    state.alerts.unshift({
      id: `al-${Date.now()}-${Math.floor(Math.random() * 999)}`,
      type,
      title,
      message,
      tip,
      time: formatTimeShort(),
      unread: true
    });
    if (state.alerts.length > 25) state.alerts.pop();
    renderAlerts();
  }

  function setAlertFilter(filterKey) {
    state.alertFilter = filterKey;
    document.querySelectorAll('.filter-pill[data-alert-filter]').forEach((b) => {
      b.classList.toggle('active', b.dataset.alertFilter === filterKey);
    });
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

    const sidebarBadge = $('sidebar-alert-badge');
    sidebarBadge.textContent = unreadCount;
    sidebarBadge.classList.toggle('hidden', unreadCount === 0);

    // Dashboard clickable recent alert rows
    const dashAlerts = $('dash-recent-alerts');
    if (state.alerts.length === 0) {
      dashAlerts.innerHTML = '<div class="recent-alert-item"><div class="recent-alert-body"><strong>No recent alerts</strong><span>All simulated sensors are quiet.</span></div></div>';
    } else {
      dashAlerts.innerHTML = state.alerts
        .slice(0, 4)
        .map((a) => {
          const symbol = a.type === 'critical' ? '!' : a.type === 'warning' ? '▲' : '✓';
          const pillText = a.type === 'critical' ? 'Critical' : a.type === 'warning' ? 'Warning' : 'Normal';
          return `
            <div class="recent-alert-item tint-${a.type}" data-nav-alert="${a.type}" role="button" tabindex="0" title="Open ${pillText} alerts">
              <span class="alert-dot-icon ${a.type}">${symbol}</span>
              <div class="recent-alert-body">
                <strong>${a.title}</strong>
                <span>${a.message}</span>
              </div>
              <span class="alert-pill-right ${a.type}">${pillText}</span>
            </div>
          `;
        })
        .join('');
    }

    const filtered = state.alertFilter === 'all'
      ? state.alerts
      : state.alerts.filter((a) => a.type === state.alertFilter);

    const fullList = $('alerts-full-list');
    if (filtered.length === 0) {
      fullList.innerHTML = '<div class="glass-card"><p style="color:var(--text-muted)">All clear — no alerts match this severity filter.</p></div>';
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
                ${a.unread ? '<span class="kpi-demo-chip">Unread</span>' : ''}
              </div>
              <p>${a.message}</p>
              ${a.tip ? `<div class="alert-action-tip">${a.tip}</div>` : ''}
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
     10. HISTORICAL RECORDS FILTERING, FUZZY EVALUATION, TABLE & CSV EXPORT
  ------------------------------------------------------------------------ */
  function evaluateHistoricalRecord(row) {
    const fuzzy = evaluateSimulatedFuzzyLogic(row.rpm, row.voltage, row.battery);
    return {
      ...row,
      fuzzyScore: fuzzy.score,
      perf: fuzzy.classification,
      perfLevel: fuzzy.level
    };
  }

  function getDateFilteredHistory(period = state.histPeriod) {
    const raw = HISTORICAL_DATA[period] || HISTORICAL_DATA.daily;
    const evaluated = raw.map(evaluateHistoricalRecord);
    return evaluated.filter((row) => {
      if (state.histFilter.startDate && row.date < state.histFilter.startDate) return false;
      if (state.histFilter.endDate && row.date > state.histFilter.endDate) return false;
      return true;
    });
  }

  function getFilteredHistory(period = state.histPeriod) {
    const dateScoped = getDateFilteredHistory(period);
    if (!state.histFilter.perf || state.histFilter.perf === 'all') {
      return dateScoped;
    }
    return dateScoped.filter((row) => row.perf === state.histFilter.perf);
  }

  function applyHistoricalFilters(showNotification = true) {
    const startVal = $('hist-start-date').value;
    const endVal = $('hist-end-date').value;
    const perfVal = $('hist-perf-filter').value || 'all';

    if (startVal && endVal && startVal > endVal) {
      showToast('From Date cannot be later than To Date.', 'warning');
      return;
    }

    state.histFilter.startDate = startVal;
    state.histFilter.endDate = endVal;
    state.histFilter.perf = perfVal;

    const filtered = renderHistoricalPage(true);
    if (showNotification) {
      const perfLabel = perfVal === 'all' ? 'All Classifications' : perfVal;
      showToast(
        `Filter applied (${perfLabel}): ${filtered.length} matching ${state.histPeriod} record${filtered.length === 1 ? '' : 's'}.`,
        filtered.length > 0 ? 'info' : 'warning'
      );
    }
  }

  function renderHistoricalPage(animateCharts = true) {
    const period = state.histPeriod;
    const totalPeriodCount = (HISTORICAL_DATA[period] || HISTORICAL_DATA.daily).length;
    const dateScopedRows = getDateFilteredHistory(period);
    const rows = getFilteredHistory(period);
    const periodCap = period.charAt(0).toUpperCase() + period.slice(1);
    const activePerf = state.histFilter.perf || 'all';
    const filterTag = activePerf === 'all' ? 'All Classifications' : activePerf;

    $('hist-chart1-sub').textContent = `${periodCap} • ${filterTag} (${rows.length} record${rows.length === 1 ? '' : 's'})`;
    $('hist-chart2-sub').textContent = `${periodCap} electrical profile • ${filterTag}`;
    $('hist-table-count').textContent = activePerf === 'all' && !state.histFilter.startDate && !state.histFilter.endDate
      ? `Showing all ${rows.length} ${period} record${rows.length === 1 ? '' : 's'} (Fuzzy-classified)`
      : `Showing ${rows.length} of ${totalPeriodCount} ${period} records • Filter: ${filterTag}`;

    const rateLabelEl = $('hist-rate-label');
    const rateNoteEl = $('hist-rate-note');

    if (rows.length > 0) {
      const avgRpm = Math.round(rows.reduce((s, r) => s + r.rpm, 0) / rows.length);
      const avgVolt = (rows.reduce((s, r) => s + r.voltage, 0) / rows.length).toFixed(1);
      const peakPower = Math.max(...rows.map((r) => r.power)).toFixed(1);
      const avgFuzzyScore = (rows.reduce((s, r) => s + r.fuzzyScore, 0) / rows.length).toFixed(1);

      $('hist-avg-rpm').textContent = `${avgRpm} RPM`;
      $('hist-avg-volt').textContent = `${avgVolt} V`;
      $('hist-peak-power').textContent = `${peakPower} W`;

      if (activePerf === 'all') {
        const goodCount = rows.filter((r) => r.perf === 'Good Performance').length;
        const goodRate = Math.round((goodCount / rows.length) * 100);
        if (rateLabelEl) rateLabelEl.textContent = 'Good Performance Rate';
        $('hist-good-rate').textContent = `${goodRate}%`;
        if (rateNoteEl) rateNoteEl.textContent = `${goodCount} of ${rows.length} optimal • Avg ${avgFuzzyScore} pts`;
      } else {
        const classRate = dateScopedRows.length > 0 ? Math.round((rows.length / dateScopedRows.length) * 100) : 0;
        const shortClass = activePerf.replace(' Performance', '');
        if (rateLabelEl) rateLabelEl.textContent = `${shortClass} Performance Rate`;
        $('hist-good-rate').textContent = `${classRate}%`;
        if (rateNoteEl) rateNoteEl.textContent = `${rows.length} of ${dateScopedRows.length} in range • Avg ${avgFuzzyScore} pts`;
      }
    } else {
      $('hist-avg-rpm').textContent = '-- RPM';
      $('hist-avg-volt').textContent = '-- V';
      $('hist-peak-power').textContent = '-- W';
      if (rateLabelEl) {
        rateLabelEl.textContent = activePerf === 'all'
          ? 'Good Performance Rate'
          : `${activePerf.replace(' Performance', '')} Performance Rate`;
      }
      $('hist-good-rate').textContent = '0%';
      if (rateNoteEl) rateNoteEl.textContent = '0 matching records';
    }

    const tbody = $('hist-table-body');
    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:24px;">No historical records match the active Date &amp; Performance Class filters. Click Reset to view all records.</td></tr>';
    } else {
      tbody.innerHTML = rows
        .map((r) => {
          return `
            <tr>
              <td><strong>${r.label}</strong> <span style="color:var(--text-muted);font-size:0.76rem;">(${r.date})</span></td>
              <td class="mono">${r.rpm} RPM</td>
              <td class="mono">${r.voltage.toFixed(1)} V</td>
              <td class="mono">${r.current.toFixed(1)} A</td>
              <td class="mono">${r.power.toFixed(1)} W</td>
              <td class="mono">${r.battery.toFixed(1)} V</td>
              <td><span class="status-badge ${r.perfLevel}" title="Evaluated by Fuzzy Logic: ${r.fuzzyScore.toFixed(1)} / 100">${r.perf} &middot; ${r.fuzzyScore.toFixed(0)}</span></td>
            </tr>
          `;
        })
        .join('');
    }

    updateHistoricalCharts(rows, animateCharts);
    return rows;
  }

  function exportHistoryCsv() {
    const rows = getFilteredHistory();
    if (rows.length === 0) {
      showToast('No filtered records available to export.', 'warning');
      return;
    }
    const header = ['Date', 'Label', 'RPM', 'Voltage (V)', 'Current (A)', 'Power (W)', 'Battery (V)', 'Fuzzy Score', 'Performance Classification'];
    const csvLines = [
      header.join(','),
      ...rows.map((r) => [
        r.date,
        `"${r.label}"`,
        r.rpm,
        r.voltage.toFixed(1),
        r.current.toFixed(1),
        r.power.toFixed(1),
        r.battery.toFixed(1),
        r.fuzzyScore.toFixed(1),
        `"${r.perf}"`
      ].join(','))
    ];
    const filterSlug = state.histFilter.perf === 'all'
      ? 'all'
      : state.histFilter.perf.toLowerCase().replace(/\s+/g, '-');
    const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `hydromonitor-demo-${state.histPeriod}-${filterSlug}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${rows.length} filtered ${state.histPeriod} record${rows.length === 1 ? '' : 's'} to CSV.`, 'success');
  }

  /* ------------------------------------------------------------------------
     11. CHART.JS CONFIGURATION (OBSIDIAN, CHAMPAGNE-GOLD & TEAL PALETTE)
  ------------------------------------------------------------------------ */
  function initCharts() {
    if (typeof Chart === 'undefined') return;

    Chart.defaults.font.family = "'Plus Jakarta Sans', sans-serif";
    Chart.defaults.color = '#8e97a6';

    const darkTooltip = {
      backgroundColor: 'rgba(15, 17, 22, 0.96)',
      titleColor: '#f4f6fa',
      bodyColor: '#cfd6e2',
      borderColor: 'rgba(229, 198, 154, 0.28)',
      borderWidth: 1,
      padding: 11,
      cornerRadius: 10
    };
    const darkGrid = 'rgba(255, 255, 255, 0.06)';

    // 1. Dashboard Power & RPM Trend
    const ctxDashTrend = $('dashPowerTrendChart').getContext('2d');
    const powerGrad = ctxDashTrend.createLinearGradient(0, 0, 0, 230);
    powerGrad.addColorStop(0, 'rgba(223, 185, 138, 0.24)');
    powerGrad.addColorStop(1, 'rgba(223, 185, 138, 0.01)');

    const rpmGrad = ctxDashTrend.createLinearGradient(0, 0, 0, 230);
    rpmGrad.addColorStop(0, 'rgba(45, 212, 191, 0.16)');
    rpmGrad.addColorStop(1, 'rgba(45, 212, 191, 0.01)');

    charts.dashPowerTrend = new Chart(ctxDashTrend, {
      type: 'line',
      data: {
        labels: ['12AM', '3AM', '6AM', '9AM', '12PM', '3PM', '6PM', '9PM', 'Now'],
        datasets: [
          {
            label: 'Power (W)',
            data: [24, 29, 26, 34, 37, 42, 38, 34, 35.3],
            borderColor: '#dfb98a',
            backgroundColor: powerGrad,
            fill: true,
            tension: 0.4,
            borderWidth: 2.5,
            pointRadius: 3,
            pointHoverRadius: 5,
            pointBackgroundColor: '#14161b',
            pointBorderColor: '#e6c699',
            pointBorderWidth: 2,
            yAxisID: 'y'
          },
          {
            label: 'RPM',
            data: [108, 124, 114, 138, 148, 162, 152, 139, 142],
            borderColor: '#2dd4bf',
            backgroundColor: rpmGrad,
            fill: true,
            tension: 0.4,
            borderWidth: 2.2,
            pointRadius: 3,
            pointHoverRadius: 5,
            pointBackgroundColor: '#14161b',
            pointBorderColor: '#2dd4bf',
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
          tooltip: darkTooltip,
          legend: {
            position: 'top',
            align: 'start',
            labels: { color: '#a8b0be', usePointStyle: true, boxWidth: 8, padding: 14, font: { size: 11, weight: '600' } }
          }
        },
        scales: {
          x: { grid: { display: false }, border: { display: false } },
          y: { type: 'linear', position: 'left', min: 0, suggestedMax: 55, border: { display: false }, grid: { color: darkGrid }, title: { display: true, text: 'Watts', color: '#767f8f', font: { size: 10 } } },
          y1: { type: 'linear', position: 'right', min: 0, suggestedMax: 200, border: { display: false }, grid: { drawOnChartArea: false }, title: { display: true, text: 'RPM', color: '#767f8f', font: { size: 10 } } }
        }
      }
    });

    // 2. Dashboard Voltage & Battery Stability
    const ctxDashStab = $('dashStabilityChart').getContext('2d');
    const voltGrad = ctxDashStab.createLinearGradient(0, 0, 0, 200);
    voltGrad.addColorStop(0, 'rgba(223, 185, 138, 0.20)');
    voltGrad.addColorStop(1, 'rgba(223, 185, 138, 0.01)');

    charts.dashStability = new Chart(ctxDashStab, {
      type: 'line',
      data: {
        labels: [...state.liveStream.labels],
        datasets: [
          { label: 'Generator (V)', data: [...state.liveStream.voltage], borderColor: '#dfb98a', backgroundColor: voltGrad, fill: true, tension: 0.38, borderWidth: 2.3, pointRadius: 2.5 },
          { label: 'Battery (V)', data: [...state.liveStream.battery], borderColor: '#2dd4bf', fill: false, tension: 0.38, borderWidth: 2.3, borderDash: [5, 4], pointRadius: 2.5 }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          tooltip: darkTooltip,
          legend: { position: 'top', align: 'start', labels: { color: '#a8b0be', usePointStyle: true, boxWidth: 8, padding: 12, font: { size: 11, weight: '600' } } }
        },
        scales: {
          x: { grid: { display: false }, border: { display: false }, ticks: { maxTicksLimit: 5 } },
          y: { min: 0, max: 15, border: { display: false }, grid: { color: darkGrid } }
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
          { label: 'Power (W)', data: [...state.liveStream.power], borderColor: '#dfb98a', backgroundColor: 'rgba(223, 185, 138, 0.14)', fill: true, tension: 0.38, borderWidth: 2.5, yAxisID: 'y' },
          { label: 'Voltage (V)', data: [...state.liveStream.voltage], borderColor: '#2dd4bf', tension: 0.38, borderWidth: 2.2, yAxisID: 'y' },
          { label: 'Turbine RPM', data: [...state.liveStream.rpm], borderColor: '#94a3b8', tension: 0.38, borderWidth: 2.1, borderDash: [4, 4], yAxisID: 'y1' }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 280 },
        interaction: { mode: 'index', intersect: false },
        plugins: {
          tooltip: darkTooltip,
          legend: { position: 'top', align: 'start', labels: { color: '#a8b0be', usePointStyle: true, boxWidth: 8, font: { size: 11, weight: '600' } } }
        },
        scales: {
          x: { grid: { display: false }, border: { display: false } },
          y: { position: 'left', min: 0, suggestedMax: 55, border: { display: false }, grid: { color: darkGrid }, title: { display: true, text: 'Power (W) / Voltage (V)', color: '#767f8f' } },
          y1: { position: 'right', min: 0, suggestedMax: 200, border: { display: false }, grid: { drawOnChartArea: false }, title: { display: true, text: 'RPM', color: '#767f8f' } }
        }
      }
    });

    // 4. Historical Power & RPM
    const ctxHistPower = $('histPowerChart').getContext('2d');
    charts.histPower = new Chart(ctxHistPower, {
      type: 'bar',
      data: {
        labels: [],
        datasets: [
          { label: 'Power Generated (W)', data: [], backgroundColor: 'rgba(223, 185, 138, 0.72)', borderColor: '#e6c699', borderWidth: 1, borderRadius: 7, maxBarThickness: 52, yAxisID: 'y' },
          { type: 'line', label: 'Turbine RPM', data: [], borderColor: '#2dd4bf', backgroundColor: '#2dd4bf', tension: 0.38, borderWidth: 2.4, pointRadius: 3.5, yAxisID: 'y1' }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: { tooltip: darkTooltip, legend: { position: 'top', align: 'start', labels: { color: '#a8b0be', usePointStyle: true, boxWidth: 8 } } },
        scales: {
          x: { grid: { display: false }, border: { display: false } },
          y: { position: 'left', min: 0, suggestedMax: 50, border: { display: false }, grid: { color: darkGrid }, title: { display: true, text: 'Power (W)', color: '#767f8f' } },
          y1: { position: 'right', min: 0, suggestedMax: 200, border: { display: false }, grid: { drawOnChartArea: false }, title: { display: true, text: 'RPM', color: '#767f8f' } }
        }
      }
    });

    // 5. Historical Voltage, Current & Battery
    const ctxHistBatt = $('histBatteryChart').getContext('2d');
    charts.histBattery = new Chart(ctxHistBatt, {
      type: 'line',
      data: {
        labels: [],
        datasets: [
          { label: 'Generator Voltage (V)', data: [], borderColor: '#dfb98a', backgroundColor: 'rgba(223, 185, 138, 0.12)', fill: true, tension: 0.38, borderWidth: 2.4 },
          { label: 'Battery Voltage (V)', data: [], borderColor: '#34d399', tension: 0.38, borderWidth: 2.4 },
          { label: 'Current (A)', data: [], borderColor: '#94a3b8', borderDash: [5, 4], tension: 0.38, borderWidth: 2.2 }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: { tooltip: darkTooltip, legend: { position: 'top', align: 'start', labels: { color: '#a8b0be', usePointStyle: true, boxWidth: 8 } } },
        scales: {
          x: { grid: { display: false }, border: { display: false } },
          y: { min: 0, suggestedMax: 15, border: { display: false }, grid: { color: darkGrid } }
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
    if (charts.dashPowerTrend) updateDashTrendRange();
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

  function updateHistoricalCharts(rows, animate = true) {
    const mode = animate ? undefined : 'none';
    if (charts.histPower) {
      charts.histPower.data.labels = rows.map((r) => r.label);
      charts.histPower.data.datasets[0].data = rows.map((r) => r.power);
      charts.histPower.data.datasets[1].data = rows.map((r) => r.rpm);
      charts.histPower.update(mode);
    }
    if (charts.histBattery) {
      charts.histBattery.data.labels = rows.map((r) => r.label);
      charts.histBattery.data.datasets[0].data = rows.map((r) => r.voltage);
      charts.histBattery.data.datasets[1].data = rows.map((r) => r.battery);
      charts.histBattery.data.datasets[2].data = rows.map((r) => r.current);
      charts.histBattery.update(mode);
    }
  }

  /* ------------------------------------------------------------------------
     12. NAVIGATION, THEME CONTROLLER, LOGIN & LOGOUT
  ------------------------------------------------------------------------ */
  function navigateTo(pageKey, focusSensor = null) {
    state.activePage = pageKey;

    document.querySelectorAll('.page-section').forEach((sec) => {
      sec.classList.toggle('active', sec.id === `page-${pageKey}`);
    });

    document.querySelectorAll('.sidebar-nav .nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.nav === pageKey);
    });

    closeMobileSidebar();
    $('profile-dropdown').classList.add('hidden');

    if (pageKey === 'history') renderHistoricalPage();

    setTimeout(() => {
      Object.values(charts).forEach((c) => {
        if (c) c.resize();
      });
      if (focusSensor && pageKey === 'monitoring') {
        pulseElement($(`mon-card-${focusSensor}`));
      }
    }, 80);

    if (!focusSensor) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function openAppShell() {
    state.isAuthenticated = true;
    $('login-view').classList.add('hidden');
    $('app-shell').classList.remove('hidden');

    if (!charts.dashPowerTrend) {
      initCharts();
      applyChartsTheme(document.documentElement.getAttribute('data-theme') === 'light');
    }
    updateUserProfileUI();
    renderAllLiveViews();
    renderHistoricalPage();
    renderAlerts();
    startSimulationTimer();
    navigateTo('dashboard');
  }

  function applyChartsTheme(isLight) {
    if (typeof Chart === 'undefined') return;
    const textColor = isLight ? '#4e5665' : '#8e97a6';
    const legendColor = isLight ? '#374151' : '#a8b0be';
    const gridColor = isLight ? 'rgba(20, 24, 34, 0.07)' : 'rgba(255, 255, 255, 0.06)';
    const pointBg = isLight ? '#ffffff' : '#14161b';
    const tooltipCfg = isLight
      ? { backgroundColor: 'rgba(255, 255, 255, 0.97)', titleColor: '#14171f', bodyColor: '#4e5665', borderColor: 'rgba(180, 134, 72, 0.35)' }
      : { backgroundColor: 'rgba(15, 17, 22, 0.96)', titleColor: '#f4f6fa', bodyColor: '#cfd6e2', borderColor: 'rgba(229, 198, 154, 0.28)' };

    Chart.defaults.color = textColor;

    Object.values(charts).forEach((chart) => {
      if (!chart) return;
      if (chart.options.plugins && chart.options.plugins.legend && chart.options.plugins.legend.labels) {
        chart.options.plugins.legend.labels.color = legendColor;
      }
      if (chart.options.plugins && chart.options.plugins.tooltip) {
        Object.assign(chart.options.plugins.tooltip, tooltipCfg);
      }
      if (chart.options.scales) {
        Object.values(chart.options.scales).forEach((scale) => {
          if (scale.ticks) scale.ticks.color = textColor;
          else scale.ticks = { color: textColor };
          if (scale.title) scale.title.color = textColor;
          if (scale.grid && scale.grid.display !== false && scale.grid.drawOnChartArea !== false) {
            scale.grid.color = gridColor;
          }
        });
      }
      chart.data.datasets.forEach((ds) => {
        if (ds.pointBackgroundColor) ds.pointBackgroundColor = pointBg;
      });
      chart.update('none');
    });
  }

  function applyTheme(theme, persist = true) {
    const isLight = theme === 'light';
    document.documentElement.setAttribute('data-theme', isLight ? 'light' : 'dark');
    if (persist) localStorage.setItem('hydromonitor_theme', isLight ? 'light' : 'dark');

    const loginCard = $('login-glass-card');
    if (loginCard) loginCard.classList.toggle('light-mode', isLight);

    const loginSun = $('login-sun-icon');
    const loginMoon = $('login-moon-icon');
    if (loginSun && loginMoon) {
      loginSun.classList.toggle('hidden', isLight);
      loginMoon.classList.toggle('hidden', !isLight);
    }

    const sbSun = $('sidebar-sun-icon');
    const sbMoon = $('sidebar-moon-icon');
    const sbLabel = $('sidebar-theme-label');
    if (sbSun && sbMoon) {
      sbSun.classList.toggle('hidden', isLight);
      sbMoon.classList.toggle('hidden', !isLight);
    }
    if (sbLabel) sbLabel.textContent = isLight ? 'Dark Mode' : 'Light Mode';

    const setLightToggle = $('set-light-mode');
    if (setLightToggle) setLightToggle.checked = isLight;

    applyChartsTheme(isLight);
  }

  function toggleTheme(notify = false) {
    const currentlyLight = document.documentElement.getAttribute('data-theme') === 'light';
    const next = currentlyLight ? 'dark' : 'light';
    applyTheme(next, true);
    if (notify) {
      showToast(next === 'light' ? 'Switched to Warm Light Mode.' : 'Switched to Obsidian Dark Mode.', 'info');
    }
  }

  function logoutToLogin() {
    state.isAuthenticated = false;
    stopSimulationTimer();
    $('app-shell').classList.add('hidden');
    $('login-view').classList.remove('hidden');
    $('login-password').value = '';
    $('login-error').classList.add('hidden');
    showToast('Signed out cleanly.', 'info');
  }

  function closeMobileSidebar() {
    $('sidebar').classList.remove('mobile-open');
    $('sidebar-backdrop').classList.add('hidden');
  }

  function updateClock() {
    const el = $('live-datetime');
    const now = new Date();
    if (el) {
      const datePart = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      const timePart = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      el.textContent = `${datePart} • ${timePart}`;
    }

    const greeting = getTimeGreeting();
    const heroGreetingLine = $('hero-greeting-line');
    if (heroGreetingLine) {
      heroGreetingLine.textContent = `${greeting}, ${getFirstName(state.user.name)} — live simulated irrigation turbine insights for shelter lighting.`;
    }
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
    updateClock();
  }

  /* ------------------------------------------------------------------------
     13. EVENT BINDINGS — EVERY BUTTON, CARD, TILE, FILTER & KEYBOARD ACTION
  ------------------------------------------------------------------------ */
  function bindEvents() {
    const loginForm = $('login-form');
    const userInput = $('login-username');
    const passInput = $('login-password');
    const rememberCheck = $('remember-me');
    const errorBox = $('login-error');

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

    $('login-theme-toggle').addEventListener('click', () => toggleTheme(false));
    $('sidebar-theme-btn').addEventListener('click', () => toggleTheme(true));
    $('set-light-mode').addEventListener('change', (e) => {
      applyTheme(e.target.checked ? 'light' : 'dark', true);
      showToast(e.target.checked ? 'Switched to Warm Light Mode.' : 'Switched to Obsidian Dark Mode.', 'info');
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
        errorBox.textContent = 'Please enter both username/email and demo password.';
        errorBox.classList.remove('hidden');
        return;
      }

      if (!DEMO_CREDENTIALS.usernames.includes(uname) || pwd !== DEMO_CREDENTIALS.password) {
        errorBox.textContent = 'Invalid demo credentials. Use "admin" with password "hydro2026".';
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
      showToast(`${getTimeGreeting()}, ${getFirstName(state.user.name)} — Live IoT Simulation Active.`, 'success');
    });

    // Global delegated navigation & interactive card actions
    document.querySelectorAll('[data-nav]').forEach((el) => {
      el.addEventListener('click', () => {
        navigateTo(el.dataset.nav, el.dataset.focusSensor || null);
      });
    });

    // Subsystem table rows clickable to inspect live sensors
    const subTableRows = document.querySelectorAll('.subsystem-table tbody tr');
    const subSensors = ['rpm', 'voltage', 'power', 'battery', null];
    subTableRows.forEach((row, idx) => {
      row.addEventListener('click', () => {
        if (idx === 4) toggleShelterLoad();
        else navigateTo('monitoring', subSensors[idx]);
      });
    });

    // Dashboard Recent Alerts click -> open Alerts page filtered by that severity
    $('dash-recent-alerts').addEventListener('click', (e) => {
      const item = e.target.closest('[data-nav-alert]');
      if (!item) return;
      setAlertFilter(item.dataset.navAlert);
      navigateTo('alerts');
    });

    // Interactive hardware simulation actions (Hero, Energy Flow, Monitoring tiles)
    document.querySelectorAll('[data-action]').forEach((el) => {
      el.addEventListener('click', () => {
        const act = el.dataset.action;
        if (act === 'cycle-turbine') cycleTurbineState();
        else if (act === 'toggle-shelter-load') toggleShelterLoad();
        else if (act === 'toggle-esp32') toggleEsp32Connection();
        else if (act === 'toggle-internet') toggleInternetConnection();
      });
    });

    // Keyboard accessibility (Enter / Space) on role="button" elements
    document.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.getAttribute('role') === 'button') {
        e.preventDefault();
        e.target.click();
      }
    });

    $('sidebar-logout-btn').addEventListener('click', logoutToLogin);
    $('dropdown-logout-btn').addEventListener('click', logoutToLogin);

    $('sidebar-collapse-btn').addEventListener('click', () => {
      $('sidebar').classList.toggle('collapsed');
      setTimeout(() => Object.values(charts).forEach((c) => c && c.resize()), 300);
    });

    $('mobile-menu-btn').addEventListener('click', () => {
      $('sidebar').classList.toggle('mobile-open');
      $('sidebar-backdrop').classList.toggle('hidden');
    });

    $('sidebar-backdrop').addEventListener('click', closeMobileSidebar);

    $('header-profile-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      $('profile-dropdown').classList.toggle('hidden');
    });

    document.addEventListener('click', () => {
      $('profile-dropdown').classList.add('hidden');
    });

    // Scenarios & Quick Fuzzy Spotlight Buttons
    ['dash-scenario-select', 'mon-scenario-select', 'set-scenario'].forEach((id) => {
      const el = $(id);
      if (el) el.addEventListener('change', (e) => setScenario(e.target.value, true));
    });

    document.querySelectorAll('[data-quick-scenario]').forEach((btn) => {
      btn.addEventListener('click', () => setScenario(btn.dataset.quickScenario, true));
    });

    $('dash-trend-range').addEventListener('change', updateDashTrendRange);

    // Real-Time Monitoring controls
    $('mon-turbine-power-btn').addEventListener('click', toggleTurbineStartStop);
    $('mon-log-snapshot-btn').addEventListener('click', logSnapshotToHistory);
    $('mon-clear-packets-btn').addEventListener('click', () => {
      state.packetLogs = [];
      renderPacketLogs();
      showToast('Simulated ESP32 packet log cleared.', 'info');
    });

    $('mon-toggle-stream-btn').addEventListener('click', () => {
      state.autoUpdate = !state.autoUpdate;
      $('set-auto-update').checked = state.autoUpdate;
      $('mon-stream-btn-text').textContent = state.autoUpdate ? 'Pause Stream' : 'Resume Stream';
      if (state.autoUpdate) {
        startSimulationTimer();
        stepSimulation();
        showToast('Live telemetry stream resumed.', 'info');
      } else {
        stopSimulationTimer();
        renderAllLiveViews();
        showToast('Live telemetry stream paused.', 'warning');
      }
    });

    // Historical Records controls (Daily/Weekly/Monthly, Date Range, Performance Class, Reset, CSV)
    document.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.histPeriod = btn.dataset.period;
        // Clear date range when switching timeframe, while keeping the selected Performance Class synced
        $('hist-start-date').value = '';
        $('hist-end-date').value = '';
        state.histFilter.startDate = '';
        state.histFilter.endDate = '';
        state.histFilter.perf = $('hist-perf-filter').value || 'all';
        renderHistoricalPage(true);
      });
    });

    $('hist-apply-filter').addEventListener('click', () => {
      applyHistoricalFilters(true);
    });

    $('hist-perf-filter').addEventListener('change', () => {
      applyHistoricalFilters(false);
    });

    ['hist-start-date', 'hist-end-date'].forEach((id) => {
      const el = $(id);
      if (el) {
        el.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            applyHistoricalFilters(true);
          }
        });
      }
    });

    $('hist-reset-filter').addEventListener('click', () => {
      $('hist-start-date').value = '';
      $('hist-end-date').value = '';
      $('hist-perf-filter').value = 'all';
      state.histFilter = { startDate: '', endDate: '', perf: 'all' };
      renderHistoricalPage(true);
      showToast('All historical filters cleared — showing all records.', 'info');
    });

    $('hist-export-btn').addEventListener('click', exportHistoryCsv);

    // Fuzzy Logic Page What-If Sliders & Tier Presets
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

    function setFuzzyManualState(enabled) {
      state.fuzzyManualMode = enabled;
      manualToggle.checked = enabled;
      rpmSlider.disabled = !enabled;
      voltSlider.disabled = !enabled;
      battSlider.disabled = !enabled;
      resetSlidersBtn.classList.toggle('hidden', !enabled);
      $('fuzzy-mode-tag').textContent = enabled ? 'What-If Mode' : 'Synced Live';
    }

    manualToggle.addEventListener('change', () => {
      setFuzzyManualState(manualToggle.checked);
      if (!state.fuzzyManualMode) {
        const t = state.telemetry;
        rpmSlider.value = t.rpm;
        voltSlider.value = t.voltage;
        battSlider.value = clamp(t.battery, 10.0, 14.2);
        renderFuzzyAssessmentPage(t.rpm, t.voltage, t.battery);
      } else {
        showToast('What-If sliders unlocked — drag any input to test Fuzzy Logic rules.', 'info');
      }
    });

    [rpmSlider, voltSlider, battSlider].forEach((sl) => sl.addEventListener('input', handleSliderChange));

    resetSlidersBtn.addEventListener('click', () => {
      const t = state.telemetry;
      rpmSlider.value = t.rpm;
      voltSlider.value = t.voltage;
      battSlider.value = clamp(t.battery, 10.0, 14.2);
      handleSliderChange();
      showToast('Fuzzy inputs synced back to live readings.', 'info');
    });

    const fuzzyPresets = {
      good:     { rpm: 148, volt: 12.7, batt: 12.9, label: 'Good Performance' },
      moderate: { rpm: 86,  volt: 10.4, batt: 11.9, label: 'Moderate Performance' },
      poor:     { rpm: 28,  volt: 4.6,  batt: 11.1, label: 'Poor Performance' }
    };

    document.querySelectorAll('[data-fuzzy-preset]').forEach((card) => {
      card.addEventListener('click', () => {
        const preset = fuzzyPresets[card.dataset.fuzzyPreset];
        if (!preset) return;
        setFuzzyManualState(true);
        rpmSlider.value = preset.rpm;
        voltSlider.value = preset.volt;
        battSlider.value = preset.batt;
        handleSliderChange();
        showToast(`Loaded ${preset.label} preset in What-If Mode.`, 'info');
      });
    });

    // Alerts page filter pills, summary cards, acknowledge, mark all read, clear read & simulate
    document.querySelectorAll('[data-alert-filter]').forEach((el) => {
      el.addEventListener('click', () => setAlertFilter(el.dataset.alertFilter));
    });

    $('alerts-full-list').addEventListener('click', (e) => {
      const ackBtn = e.target.closest('[data-ack-id]');
      if (!ackBtn) return;
      const target = state.alerts.find((a) => a.id === ackBtn.dataset.ackId);
      if (target) {
        target.unread = false;
        renderAlerts();
        showToast(`Acknowledged: ${target.title}`, 'info');
      }
    });

    $('alerts-mark-read-btn').addEventListener('click', () => {
      state.alerts.forEach((a) => { a.unread = false; });
      renderAlerts();
      showToast('All alerts marked as read.', 'success');
    });

    $('alerts-clear-read-btn').addEventListener('click', () => {
      const before = state.alerts.length;
      state.alerts = state.alerts.filter((a) => a.unread);
      const removed = before - state.alerts.length;
      renderAlerts();
      showToast(removed > 0 ? `Cleared ${removed} read alert(s).` : 'No read alerts to clear.', 'info');
    });

    const sampleAlertPool = [
      { type: 'warning',  title: 'Low Turbine RPM',          message: 'Irrigation waterwheel rotation slowed to 74 RPM in simulated stream.', tip: 'Suggested: Check the intake chute screen for leaves.' },
      { type: 'warning',  title: 'Low Battery Voltage',      message: 'Shelter battery bank measured 11.6 V during simulated evening load.', tip: 'Suggested: Switch shelter lamps to Eco Mode while recharging.' },
      { type: 'critical', title: 'Poor Performance',         message: 'Simulated Fuzzy Logic performance score fell to 34 pts.', tip: 'Suggested: Inspect wheel clearance and generator leads.' },
      { type: 'critical', title: 'Turbine Stopped',          message: 'Simulated rotor speed dropped to 0 RPM.', tip: 'Suggested: Verify irrigation channel is unobstructed.' },
      { type: 'critical', title: 'ESP32 Disconnected',       message: 'Simulated Wi-Fi node stopped sending telemetry packets.', tip: 'Suggested: Check ESP32 enclosure power and signal.' },
      { type: 'normal',   title: 'System Operating Normally', message: 'All simulated turbine, voltage, and battery values recovered.', tip: 'No action required — shelter lighting is steady.' }
    ];
    let sampleAlertIdx = 0;

    $('alerts-test-btn').addEventListener('click', () => {
      const item = sampleAlertPool[sampleAlertIdx % sampleAlertPool.length];
      sampleAlertIdx += 1;
      addAlert(item.type, item.title, item.message, item.tip);
      showToast(`Simulated alert: ${item.title}`, item.type === 'critical' ? 'error' : item.type === 'warning' ? 'warning' : 'success');
    });

    // Settings Forms & Controls
    $('profile-settings-form').addEventListener('submit', (e) => {
      e.preventDefault();
      state.user.name = $('set-fullname').value.trim() || 'Alex Rivera';
      state.user.email = $('set-email').value.trim() || 'admin@hydromonitor.demo';
      state.user.site = $('set-site').value.trim() || 'Riverside Shelter #1';
      updateUserProfileUI();
      showToast('Operator profile saved for this session.', 'success');
    });

    $('password-settings-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const curr = $('set-curr-pass').value;
      const next = $('set-new-pass').value;
      const conf = $('set-confirm-pass').value;

      if (!curr || !next || !conf) {
        showToast('Please complete all three password fields.', 'warning');
        return;
      }
      if (next.length < 6) {
        showToast('New password should be at least 6 characters.', 'warning');
        return;
      }
      if (next !== conf) {
        showToast('New password and confirmation do not match.', 'error');
        return;
      }
      e.target.reset();
      showToast('Password updated (visual prototype only — not stored).', 'success');
    });

    $('threshold-settings-form').addEventListener('submit', (e) => {
      e.preventDefault();
      state.thresholds.minNormalRpm = Number($('thresh-min-rpm').value) || DEFAULT_THRESHOLDS.minNormalRpm;
      state.thresholds.minNormalVolt = Number($('thresh-min-volt').value) || DEFAULT_THRESHOLDS.minNormalVolt;
      state.thresholds.lowBatteryVolt = Number($('thresh-low-batt').value) || DEFAULT_THRESHOLDS.lowBatteryVolt;
      state.thresholds.critBatteryVolt = Number($('thresh-crit-batt').value) || DEFAULT_THRESHOLDS.critBatteryVolt;
      stepSimulation();
      renderHistoricalPage(false);
      showToast('Updated thresholds applied to Fuzzy Logic, alerts & historical classifications.', 'success');
    });

    $('reset-thresholds-btn').addEventListener('click', () => {
      state.thresholds = { ...DEFAULT_THRESHOLDS };
      $('thresh-min-rpm').value = DEFAULT_THRESHOLDS.minNormalRpm;
      $('thresh-min-volt').value = DEFAULT_THRESHOLDS.minNormalVolt;
      $('thresh-low-batt').value = DEFAULT_THRESHOLDS.lowBatteryVolt;
      $('thresh-crit-batt').value = DEFAULT_THRESHOLDS.critBatteryVolt;
      stepSimulation();
      renderHistoricalPage(false);
      showToast('Thresholds restored to defaults.', 'info');
    });

    $('set-auto-update').addEventListener('change', (e) => {
      state.autoUpdate = e.target.checked;
      $('mon-stream-btn-text').textContent = state.autoUpdate ? 'Pause Stream' : 'Resume Stream';
      if (state.autoUpdate) startSimulationTimer();
      else stopSimulationTimer();
      renderAllLiveViews();
      showToast(state.autoUpdate ? 'Auto-update resumed.' : 'Auto-update paused.', 'info');
    });

    $('set-update-interval').addEventListener('change', (e) => {
      state.updateIntervalMs = Number(e.target.value) || 3000;
      if (state.autoUpdate) startSimulationTimer();
      showToast(`Simulation pace set to ${state.updateIntervalMs / 1000}s.`, 'info');
    });

    $('reset-demo-btn').addEventListener('click', () => {
      state.thresholds = { ...DEFAULT_THRESHOLDS };
      $('thresh-min-rpm').value = DEFAULT_THRESHOLDS.minNormalRpm;
      $('thresh-min-volt').value = DEFAULT_THRESHOLDS.minNormalVolt;
      $('thresh-low-batt').value = DEFAULT_THRESHOLDS.lowBatteryVolt;
      $('thresh-crit-batt').value = DEFAULT_THRESHOLDS.critBatteryVolt;
      state.telemetry.totalEnergyKwh = 1.24;
      state.shelterLoadIdx = 0;
      state.espOverride = null;
      state.netOverride = null;
      state.activeFaults = { espOffline: false, netOffline: false, turbineStopped: false, lowRpm: false, lowVolt: false, lowBatt: false, poorPerf: false };
      HISTORICAL_DATA = createInitialHistoricalData();
      $('hist-start-date').value = '';
      $('hist-end-date').value = '';
      $('hist-perf-filter').value = 'all';
      state.histFilter = { startDate: '', endDate: '', perf: 'all' };
      state.alerts = createInitialAlerts();
      state.autoUpdate = true;
      $('set-auto-update').checked = true;
      $('mon-stream-btn-text').textContent = 'Pause Stream';
      setFuzzyManualState(false);
      seedLiveStream();
      setScenario('normal', false);
      renderAlerts();
      renderHistoricalPage();
      startSimulationTimer();
      showToast('Full IoT demo simulation reset to baseline.', 'success');
    });
  }

  /* ------------------------------------------------------------------------
     14. BOOTSTRAP (ALWAYS OPENS DIRECTLY TO LOGIN PAGE)
  ------------------------------------------------------------------------ */
  function init() {
    const savedTheme = localStorage.getItem('hydromonitor_theme') || 'dark';
    applyTheme(savedTheme, false);
    state.alerts = createInitialAlerts();
    seedLiveStream();
    updateUserProfileUI();
    updateClock();
    setInterval(updateClock, 1000);
    bindEvents();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
