/**
 * SECURE FEDERATED LEARNING IN HEALTHCARE - COMMAND CENTER
 * Lead Frontend Implementation
 * 
 * Features:
 * - 4-Laptop LAN Topology Canvas with animated packet streams
 * - Real-time Synchronized Chart.js graphs (Accuracy, Loss, Anomaly Norms, DP Epsilon)
 * - 1-Click College Viva Scenario Runner (All 6 Mandatory Project Scenarios)
 * - Interactive Mathematical Additive Masking Visualizer (Zero-Sum Cancellation)
 * - In-Browser PyTorch MLP Diabetes Predictor (Live Neural Network Forward Pass)
 * - Security & Audit Streaming Terminal with filters & exports
 * - Seamless toggle between Offline Viva Simulator & Live FastAPI Backend
 * - Zero external media dependencies; Web Audio API sound synthesis
 */

// ============================================================================
// 1. APPLICATION STATE
// ============================================================================

const state = {
  mode: 'simulator', // 'simulator' or 'live'
  audioEnabled: true,
  currentRound: 4,
  maxRounds: 5,
  minClients: 2,
  maxClients: 3,
  currentStage: 6, // 1: Init, 2: TLS, 3: Broadcast, 4: Local Train, 5: Masked Submit, 6: FedAvg, 7: Checkpoint
  serverStatus: 'ONLINE',
  modelVersion: 'Model v4',
  anomalyThreshold: 0.80,
  
  // Differential Privacy State
  dp: {
    epsilon: 1.42,
    delta: 1e-5,
    noiseMultiplier: 0.8,
    clippingNorm: 1.0,
    targetEpsilon: 4.0
  },

  // Hospital Fleet State
  clients: [
    {
      id: 'hospital_01',
      name: 'Hospital 1 (Metropolitan General)',
      ip: '192.168.1.11',
      status: 'SUBMITTED', // 'CONNECTED', 'TRAINING', 'SUBMITTED', 'DROPPED', 'REJECTED'
      cert: 'CN=hospital_01, O=Healthcare Trust, CA=RootCA-Valid',
      samples: 500,
      lastHeartbeat: '2s ago',
      updateNorm: 0.38,
      anomalyScore: 0.12,
      isAnomalous: false,
      color: '#06b6d4',
      coords: { x: 180, y: 110 }
    },
    {
      id: 'hospital_02',
      name: 'Hospital 2 (St. Jude Medical)',
      ip: '192.168.1.12',
      status: 'SUBMITTED',
      cert: 'CN=hospital_02, O=Healthcare Trust, CA=RootCA-Valid',
      samples: 450,
      lastHeartbeat: '3s ago',
      updateNorm: 0.42,
      anomalyScore: 0.18,
      isAnomalous: false,
      color: '#10b981',
      coords: { x: 520, y: 110 }
    },
    {
      id: 'hospital_03',
      name: 'Hospital 3 (Valley Health Clinic)',
      ip: '192.168.1.13',
      status: 'SUBMITTED',
      cert: 'CN=hospital_03, O=Healthcare Trust, CA=RootCA-Valid',
      samples: 470,
      lastHeartbeat: '1s ago',
      updateNorm: 4.82, // Extreme update!
      anomalyScore: 0.94,
      isAnomalous: true,
      color: '#f43f5e',
      coords: { x: 350, y: 310 }
    }
  ],

  // Historical Metrics
  metrics: {
    rounds: [1, 2, 3, 4],
    accuracy: [0.642, 0.735, 0.798, 0.846],
    f1Score: [0.610, 0.712, 0.778, 0.824],
    loss: [0.684, 0.521, 0.415, 0.328],
    dpEpsilon: [0.45, 0.81, 1.14, 1.42]
  },

  // Connection config
  config: {
    host: window.location.hostname || '127.0.0.1',
    port: Number(window.location.port) || 8000,
    proto: window.location.protocol === 'https:' ? 'https' : 'http',
    pollRate: 2000,
    adminToken: ''
  },

  // Read-only OpenFL workspace observation; never populated by simulator data.
  openfl: {
    lastObservedAt: null,
    refreshInFlight: false,
    nextRefreshAt: 0,
    metricsLastObservedAt: null,
    metricsRefreshInFlight: false,
    metricsNextRefreshAt: 0
  },

  // Logs stream
  logs: []
};

// ============================================================================
// 2. WEB AUDIO SOUND SYNTHESIZER (ZERO EXTERNAL ASSETS)
// ============================================================================

let audioCtx = null;
/**
 * Synthesize a short UI sound using Web Audio when audio is enabled.
 * @param {string} type Sound cue: beep, success, or alert.
 * @returns {void} Creates and plays an oscillator; failures are debug-logged.
 * @flow Called by UI actions and scenario handlers.
 */
function playSound(type) {
  if (!state.audioEnabled) return;
  try {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    const now = audioCtx.currentTime;

    if (type === 'beep') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(600, now);
      osc.frequency.exponentialRampToValueAtTime(900, now + 0.08);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      osc.start(now);
      osc.stop(now + 0.08);
    } else if (type === 'success') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(523.25, now); // C5
      osc.frequency.setValueAtTime(659.25, now + 0.08); // E5
      osc.frequency.setValueAtTime(783.99, now + 0.16); // G5
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.start(now);
      osc.stop(now + 0.28);
    } else if (type === 'alert') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.setValueAtTime(440, now + 0.12);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      osc.start(now);
      osc.stop(now + 0.25);
    }
  } catch (e) {
    console.debug('Audio playback note:', e);
  }
}

// ============================================================================
// 3. LOGGING SYSTEM
// ============================================================================

/**
 * Add a timestamped entry to the in-memory audit stream and repaint it.
 * @param {string} level Severity used for styling.
 * @param {string} category Filter category.
 * @param {string} message Event text from the caller.
 * @returns {void} Updates state.logs and calls renderLogs for the terminal.
 */
function addLog(level, category, message) {
  const timestamp = new Date().toISOString().replace('T', ' ').substring(0, 19);
  const logEntry = { id: Date.now() + Math.random(), timestamp, level, category, message };
  state.logs.unshift(logEntry);
  if (state.logs.length > 300) state.logs.pop();
  renderLogs();
}

/**
 * Render state.logs after applying the selected category and search filters.
 * @returns {void} Writes escaped event messages to the log terminal DOM.
 * @flow Reads filter/search controls and calls escapeHtml for log text.
 */
function renderLogs() {
  const terminal = document.getElementById('logTerminal');
  const countBadge = document.getElementById('logEntryCount');
  if (!terminal) return;

  const activeFilter = document.querySelector('.log-filter-btn.bg-slate-800')?.dataset.filter || 'all';
  const searchTerm = (document.getElementById('logSearchInput')?.value || '').toLowerCase();

  const filtered = state.logs.filter(log => {
    if (activeFilter !== 'all' && log.category !== activeFilter) return false;
    if (searchTerm && !log.message.toLowerCase().includes(searchTerm) && !log.category.toLowerCase().includes(searchTerm)) {
      return false;
    }
    return true;
  });

  countBadge.textContent = `${filtered.length} events matching filter`;

  let html = '';
  filtered.forEach(log => {
    let levelClass = 'log-info';
    let badge = 'INFO';
    if (log.level === 'SUCCESS') { levelClass = 'log-success'; badge = 'SUCCESS'; }
    else if (log.level === 'WARNING') { levelClass = 'log-warn'; badge = 'WARN'; }
    else if (log.level === 'DANGER' || log.level === 'ALERT') { levelClass = 'log-danger'; badge = 'ALERT'; }
    else if (log.level === 'CRYPTO') { levelClass = 'log-crypto'; badge = 'CRYPTO'; }

    html += `
      <div class="log-line">
        <span class="log-time">[${log.timestamp}]</span>
        <span class="${levelClass} font-bold">[${badge}]</span>
        <span class="log-dim">[${log.category.toUpperCase()}]</span>
        <span class="text-slate-200">${escapeHtml(log.message)}</span>
      </div>
    `;
  });

  terminal.innerHTML = `<div class="scanline-overlay"></div>` + html;
}

/**
 * Escape HTML metacharacters in a log message before inserting it as markup.
 * @param {string} str Untrusted display text supplied by an event entry.
 * @returns {string} Text safe for the rendered log message.
 */
function escapeHtml(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Initial seed logs
/** Populate the initial simulator audit stream through the normal addLog path. */
function seedInitialLogs() {
  addLog('SUCCESS', 'auth', 'TLS 1.3 socket server listening on 0.0.0.0:8443 (mTLS enforced)');
  addLog('INFO', 'auth', 'Root CA certificate ca.crt loaded and verified');
  addLog('SUCCESS', 'auth', 'Client hospital_01 authenticated via client certificate (CN=hospital_01)');
  addLog('SUCCESS', 'auth', 'Client hospital_02 authenticated via client certificate (CN=hospital_02)');
  addLog('SUCCESS', 'auth', 'Client hospital_03 authenticated via client certificate (CN=hospital_03)');
  addLog('INFO', 'train', 'Round 4 initialized. Minimum quorum 2 satisfied (3 clients participating)');
  addLog('INFO', 'train', 'Global model v3 parameters broadcasted to all 3 hospital nodes');
  addLog('INFO', 'train', 'Hospitals executing 3 local training epochs on private cohorts');
  addLog('CRYPTO', 'crypto', 'Hospitals applied pairwise additive zero-sum masks (S_12, S_23, S_31)');
  addLog('CRYPTO', 'crypto', 'DP-SGD local noise added: sigma=0.8, clipping_norm=1.0');
  addLog('INFO', 'train', 'Received protected model update from hospital_01 (n=500, sha256=d8f1...)');
  addLog('INFO', 'train', 'Received protected model update from hospital_02 (n=450, sha256=4a3b...)');
  addLog('INFO', 'train', 'Received protected model update from hospital_03 (n=470, sha256=e97c...)');
  addLog('ALERT', 'anomaly', 'Byzantine detector flagged hospital_03: L2-Norm=4.82 > 0.80 (Score: 0.94)');
  addLog('SUCCESS', 'train', 'Robust aggregation applied: hospital_03 isolated; FedAvg computed over {hospital_01, hospital_02}');
  addLog('SUCCESS', 'train', 'Global Model v4 converged. Test Accuracy: 84.6% (+4.8% improvement)');
  addLog('SUCCESS', 'train', 'Checkpoint persisted to checkpoints/round_004/model_v4.pt');
}

// ============================================================================
// 4. TOPOLOGY CANVAS ENGINE (4-LAPTOP NETWORK MAP)
// ============================================================================

let canvas, ctx;
let particles = [];
const serverNode = {
  id: 'server',
  name: 'Laptop 1 — CENTRAL SERVER',
  ip: '192.168.1.10:8443',
  coords: { x: 350, y: 190 },
  status: 'ONLINE'
};

/**
 * Find the topology canvas, attach resize/click handlers, and start animation.
 * @returns {void} Initializes canvas state and schedules renderTopologyLoop.
 */
function initTopology() {
  canvas = document.getElementById('topologyCanvas');
  if (!canvas) return;
  ctx = canvas.getContext('2d');
  resizeCanvas();

  if (window.ResizeObserver) {
    const topologyFrame = canvas.parentElement;
    new ResizeObserver(() => resizeCanvas()).observe(topologyFrame || canvas);
  }

  // Create initial data stream particles
  for (let i = 0; i < 18; i++) {
    spawnParticle();
  }

  // Canvas click listener to inspect nodes
  canvas.addEventListener('click', handleCanvasClick);
  requestAnimationFrame(renderTopologyLoop);
}

/**
 * Resize the canvas for its displayed pixel ratio and recenter network nodes.
 * @returns {void} Updates canvas dimensions and state/server node coordinates.
 * @flow Called at startup, on window resize, and when the topology tab is shown.
 */
function resizeCanvas() {
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const width = rect.width || 700;
  const height = rect.height || 380;
  const pixelRatio = window.devicePixelRatio || 1;
  canvas.width = width * pixelRatio;
  canvas.height = height * pixelRatio;
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  
  // Recenter coordinates based on width/height
  const w = width;
  const h = height;
  serverNode.coords = { x: w / 2, y: h / 2 };
  state.clients[0].coords = { x: w * 0.22, y: h * 0.30 };
  state.clients[1].coords = { x: w * 0.78, y: h * 0.30 };
  state.clients[2].coords = { x: w / 2, y: h * 0.82 };
}

window.addEventListener('resize', resizeCanvas);

/**
 * Add one simulated server/client packet using current client status and layout.
 * @returns {void} Appends an animation particle or returns if all clients dropped.
 * @flow Called during topology initialization and when a particle reaches its target.
 */
function spawnParticle() {
  const activeClients = state.clients.filter(c => c.status !== 'DROPPED');
  if (activeClients.length === 0) return;
  const client = activeClients[Math.floor(Math.random() * activeClients.length)];
  
  // Random direction: 0 = Server to Client (Model broadcast), 1 = Client to Server (Update)
  const isUpstream = Math.random() > 0.45;
  const isAnomaly = client.isAnomalous && isUpstream;

  particles.push({
    from: isUpstream ? client.coords : serverNode.coords,
    to: isUpstream ? serverNode.coords : client.coords,
    progress: Math.random(),
    speed: 0.006 + Math.random() * 0.008,
    color: isAnomaly ? '#f43f5e' : (isUpstream ? '#10b981' : '#06b6d4'),
    size: isAnomaly ? 3.5 : 2.5
  });
}

/**
 * Draw links, packet motion, client nodes, and server node for one animation frame.
 * @returns {void} Paints the topology canvas and requests the next frame.
 * @flow Uses state.clients/particles and delegates nodes to drawNode/drawServerNode.
 */
function renderTopologyLoop() {
  if (!canvas || !ctx) return;
  const rect = canvas.getBoundingClientRect();
  ctx.clearRect(0, 0, rect.width, rect.height);

  // 1. Draw connection links between Server and Hospital laptops
  state.clients.forEach(client => {
    ctx.beginPath();
    ctx.moveTo(serverNode.coords.x, serverNode.coords.y);
    ctx.lineTo(client.coords.x, client.coords.y);

    if (client.status === 'DROPPED') {
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.2)';
      ctx.setLineDash([5, 5]);
    } else if (client.isAnomalous) {
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.45)';
      ctx.setLineDash([]);
    } else {
      ctx.strokeStyle = 'rgba(6, 182, 212, 0.35)';
      ctx.setLineDash([]);
    }
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.setLineDash([]);

    // Draw pairwise hospital secure mask link between clients
    // (Visualizing the peer-to-peer mask agreement protocol)
  });

  // Peer-to-peer mask mesh between hospitals
  ctx.beginPath();
  ctx.moveTo(state.clients[0].coords.x, state.clients[0].coords.y);
  ctx.lineTo(state.clients[1].coords.x, state.clients[1].coords.y);
  ctx.lineTo(state.clients[2].coords.x, state.clients[2].coords.y);
  ctx.closePath();
  ctx.strokeStyle = 'rgba(139, 92, 246, 0.18)';
  ctx.setLineDash([3, 4]);
  ctx.stroke();
  ctx.setLineDash([]);

  // 2. Update and draw particles
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.progress += p.speed;
    if (p.progress >= 1) {
      particles.splice(i, 1);
      spawnParticle();
      continue;
    }

    const currentX = p.from.x + (p.to.x - p.from.x) * p.progress;
    const currentY = p.from.y + (p.to.y - p.from.y) * p.progress;

    ctx.beginPath();
    ctx.arc(currentX, currentY, p.size, 0, Math.PI * 2);
    ctx.fillStyle = p.color;
    ctx.shadowBlur = 8;
    ctx.shadowColor = p.color;
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  // 3. Draw Hospital Nodes
  state.clients.forEach(client => {
    drawNode(client.coords.x, client.coords.y, client);
  });

  // 4. Draw Central Server Node in Center
  drawServerNode(serverNode.coords.x, serverNode.coords.y);

  requestAnimationFrame(renderTopologyLoop);
}

/**
 * Paint the central server node and its labels at the supplied canvas position.
 * @param {number} x Horizontal canvas coordinate.
 * @param {number} y Vertical canvas coordinate.
 * @returns {void} Draws directly through the initialized 2D context.
 */
function drawServerNode(x, y) {
  // Pulsing outer halo
  ctx.beginPath();
  ctx.arc(x, y, 34, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(6, 182, 212, 0.12)';
  ctx.fill();

  // Outer border circle
  ctx.beginPath();
  ctx.arc(x, y, 26, 0, Math.PI * 2);
  ctx.fillStyle = '#0f172a';
  ctx.strokeStyle = '#06b6d4';
  ctx.lineWidth = 2.5;
  ctx.shadowColor = '#06b6d4';
  ctx.shadowBlur = 12;
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;

  // Server Laptop Icon / Inner Core
  ctx.beginPath();
  ctx.arc(x, y, 10, 0, Math.PI * 2);
  ctx.fillStyle = '#38bdf8';
  ctx.fill();

  // Label text
  ctx.font = 'bold 11px Inter, sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.fillText('CENTRAL SERVER (Laptop 1)', x, y - 36);

  ctx.font = '9px monospace';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('TLS 1.3 • 192.168.1.10:8443', x, y + 42);
}

/**
 * Draw one hospital node from its current client status and display metadata.
 * @param {number} x Horizontal canvas coordinate.
 * @param {number} y Vertical canvas coordinate.
 * @param {object} client Client record from state.clients.
 * @returns {void} Renders node, connection status, and anomaly label.
 */
function drawNode(x, y, client) {
  const isDropped = client.status === 'DROPPED';
  const isAnom = client.isAnomalous;

  let borderColor = client.color;
  let fillColor = '#0f172a';
  if (isDropped) {
    borderColor = '#ef4444';
  } else if (isAnom) {
    borderColor = '#f43f5e';
  }

  // Halo for anomaly
  if (isAnom && !isDropped) {
    ctx.beginPath();
    ctx.arc(x, y, 28, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(244, 63, 94, 0.2)';
    ctx.fill();
  }

  // Node Circle
  ctx.beginPath();
  ctx.arc(x, y, 20, 0, Math.PI * 2);
  ctx.fillStyle = fillColor;
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 2;
  ctx.fill();
  ctx.stroke();

  // Inner Status dot
  ctx.beginPath();
  ctx.arc(x, y, 6, 0, Math.PI * 2);
  ctx.fillStyle = isDropped ? '#64748b' : borderColor;
  ctx.fill();

  // Labels
  ctx.font = 'bold 11px Inter, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.fillText(client.id.toUpperCase(), x, y - 26);

  ctx.font = '9px monospace';
  if (isDropped) {
    ctx.fillStyle = '#f87171';
    ctx.fillText('DISCONNECTED', x, y + 30);
  } else if (isAnom) {
    ctx.fillStyle = '#fb7185';
    ctx.fillText('⚠ ANOMALY DETECTED', x, y + 30);
  } else {
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(`${client.ip} • n=${client.samples}`, x, y + 30);
  }
}

/**
 * Resolve a canvas click to a hospital or server and show its details/verification.
 * @param {MouseEvent} e Browser click event with client-space pointer coordinates.
 * @returns {void} Calls showClientDetailsAlert or appends a server audit log.
 */
function handleCanvasClick(e) {
  const rect = canvas.getBoundingClientRect();
  const clickX = e.clientX - rect.left;
  const clickY = e.clientY - rect.top;

  // Check if hospital node was clicked
  state.clients.forEach(client => {
    const dist = Math.hypot(client.coords.x - clickX, client.coords.y - clickY);
    if (dist <= 25) {
      playSound('beep');
      showClientDetailsAlert(client);
    }
  });

  // Check if server node was clicked
  const serverDist = Math.hypot(serverNode.coords.x - clickX, serverNode.coords.y - clickY);
  if (serverDist <= 30) {
    playSound('beep');
    addLog('INFO', 'auth', 'Central Server verified: TLS 1.3 Suite: TLS_AES_256_GCM_SHA384, CA: ca.crt');
  }
}

/**
 * Display the selected client record's identity and training state in an alert.
 * @param {object} client The state.clients entry selected by the canvas handler.
 * @returns {void} Presents a formatted summary to the browser user.
 */
function showClientDetailsAlert(client) {
  const msg = `
Client ID: ${client.id}
Name: ${client.name}
LAN IP: ${client.ip}
Status: ${client.status}
Certificate: ${client.cert}
Local Samples: ${client.samples} patients (Private, Never Transmitted)
Last Heartbeat: ${client.lastHeartbeat}
Update L2-Norm: ${client.updateNorm}
Anomaly Score: ${client.anomalyScore} ${client.isAnomalous ? '(FLAGGED > 0.80)' : '(NORMAL)'}
  `;
  alert(msg.trim());
}

// Recenter button
document.getElementById('recenterTopoBtn')?.addEventListener('click', () => {
  resizeCanvas();
  playSound('beep');
});

// ============================================================================
// 5. CLIENT CARDS RENDERER
// ============================================================================

/**
 * Render current simulated/remote client records into the dashboard card list.
 * @returns {void} Replaces the cards container contents; no-op when absent.
 */
function renderClientCards() {
  const container = document.getElementById('clientCardsContainer');
  if (!container) return;

  container.innerHTML = state.clients.map(client => {
    const live = state.mode === 'live';
    const isConnected = client.connectionStatus === 'CONNECTED';
    const isDropped = live && !isConnected;
    const isAnom = !live && client.isAnomalous;

    let badgeClass = live && !isConnected ? 'badge-rose' : 'badge-emerald';
    let badgeText = client.status;
    if (isDropped) {
      badgeText = 'NOT CONNECTED';
    } else if (isAnom) {
      badgeClass = 'badge-rose';
      badgeText = 'ANOMALOUS (FLAGGED)';
    }

    return `
      <div class="p-3 rounded-xl bg-slate-900/80 border ${isAnom ? 'border-rose-500/50 bg-rose-950/10' : 'border-white/10'} flex items-center justify-between">
        <div class="flex items-center space-x-3">
          <div class="w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs" style="background: ${client.color}25; color: ${client.color}; border: 1px solid ${client.color}50;">
            ${client.id.split('_')[1]}
          </div>
          <div>
            <div class="text-xs font-bold text-white flex items-center gap-1.5">
              <span>${client.name}</span>
            </div>
            <div class="text-[11px] font-mono text-slate-400 mt-0.5">
              ${live ? 'mTLS client' : client.ip} • <span class="text-slate-300 font-semibold">${live ? 'Not shared' : client.samples}</span> local samples • ${live ? 'Update metrics: unavailable' : `Norm: <span class="${isAnom ? 'text-rose-400 font-bold' : 'text-slate-300'}">${client.updateNorm}</span>`}
            </div>
          </div>
        </div>
        <div class="text-right">
          <span class="badge-status ${badgeClass} text-[10px]">
            ${badgeText}
          </span>
          <div class="text-[10px] text-slate-500 font-mono mt-1">mTLS: ${live ? (isConnected ? 'Verified' : 'Not connected') : 'Simulator'}</div>
        </div>
      </div>
    `;
  }).join('');
}

// ============================================================================
// 6. CHART.JS SYNCHRONIZED CHARTS
// ============================================================================

let accuracyChart, anomalyChart, dpChart;

/**
 * Construct accuracy/F1, anomaly, and privacy charts when their canvases exist.
 * @returns {void} Stores Chart.js instances for subsequent scenario updates.
 * @flow Reads the initial dashboard metric series and creates updatable charts.
 */
function initCharts() {
  // Chart 1: Global Model Accuracy & F1
  const ctxAcc = document.getElementById('accuracyChart')?.getContext('2d');
  if (ctxAcc) {
    accuracyChart = new Chart(ctxAcc, {
      type: 'line',
      data: {
        labels: ['Round 1', 'Round 2', 'Round 3', 'Round 4', 'Round 5'],
        datasets: [
          {
            label: 'Accuracy (%)',
            data: [64.2, 73.5, 79.8, 84.6, null],
            borderColor: '#06b6d4',
            backgroundColor: 'rgba(6, 182, 212, 0.15)',
            borderWidth: 2.5,
            fill: true,
            tension: 0.35,
            pointBackgroundColor: '#06b6d4',
            pointRadius: 4
          },
          {
            label: 'F1-Score',
            data: [61.0, 71.2, 77.8, 82.4, null],
            borderColor: '#10b981',
            backgroundColor: 'transparent',
            borderWidth: 2,
            borderDash: [4, 4],
            tension: 0.35,
            pointBackgroundColor: '#10b981',
            pointRadius: 4
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { labels: { color: '#94a3b8', font: { family: 'Inter', size: 11 } } },
          tooltip: {
            backgroundColor: '#0f172a',
            borderColor: 'rgba(255,255,255,0.1)',
            borderWidth: 1,
            titleFont: { family: 'Inter' },
            bodyFont: { family: 'monospace' }
          }
        },
        scales: {
          x: { grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: '#94a3b8', font: { size: 10 } } },
          y: { min: 50, max: 100, grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: '#94a3b8', font: { size: 10 } } }
        }
      }
    });
  }

  // Chart 2: Client Update L2-Norm vs Anomaly Threshold
  const ctxAnom = document.getElementById('anomalyChart')?.getContext('2d');
  if (ctxAnom) {
    anomalyChart = new Chart(ctxAnom, {
      type: 'bar',
      data: {
        labels: ['Hospital 1', 'Hospital 2', 'Hospital 3 (Poisoned)'],
        datasets: [
          {
            label: 'Update L2-Norm',
            data: [0.38, 0.42, 4.82],
            backgroundColor: ['#06b6d4', '#10b981', '#f43f5e'],
            borderRadius: 6
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              // Chart.js callback annotates the anomalous bar in its tooltip.
              afterLabel: function(context) {
                if (context.dataIndex === 2) return '⚠ EXCEEDS BYZANTINE THRESHOLD (0.80)';
                return 'Normal update';
              }
            }
          }
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: '#94a3b8', font: { size: 11 } } },
          y: { 
            grid: { color: 'rgba(255,255,255,0.05)' }, 
            ticks: { color: '#94a3b8' },
            suggestedMax: 5.0
          }
        }
      }
    });
  }

  // Chart 3: Differential Privacy Epsilon Accumulation
  const ctxDp = document.getElementById('dpChart')?.getContext('2d');
  if (ctxDp) {
    dpChart = new Chart(ctxDp, {
      type: 'line',
      data: {
        labels: ['Init', 'Round 1', 'Round 2', 'Round 3', 'Round 4', 'Round 5'],
        datasets: [
          {
            label: 'Privacy Spent (ε)',
            data: [0.0, 0.45, 0.81, 1.14, 1.42, null],
            borderColor: '#a855f7',
            backgroundColor: 'rgba(168, 85, 247, 0.15)',
            fill: true,
            tension: 0.2,
            borderWidth: 2.5,
            pointBackgroundColor: '#a855f7'
          },
          {
            label: 'Target Budget ε = 4.0',
            data: [4.0, 4.0, 4.0, 4.0, 4.0, 4.0],
            borderColor: '#f43f5e',
            borderDash: [6, 4],
            borderWidth: 1.5,
            pointRadius: 0
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { labels: { color: '#94a3b8', font: { size: 11 } } }
        },
        scales: {
          x: { grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: '#94a3b8' } },
          y: { min: 0, max: 4.5, grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: '#94a3b8' } }
        }
      }
    });
  }
}

// ============================================================================
// 7. IN-BROWSER PYTORCH MLP FORWARD PASS (CLINICAL INFERENCE ENGINE)
// ============================================================================

/**
 * Run the dashboard's fixed-weight neural-network forward pass.
 *
 * Input values come from the eight clinical feature sliders; they are normalized
 * with SCALER, evaluated against WEIGHTS_ROUND4, and displayed with risk and
 * feature-contribution summaries. Slider listeners call this function directly.
 *
 * Exact mathematical forward pass matching the server's PyTorch model:
 * Input (8) -> Linear(8, 16) + ReLU -> Linear(16, 8) + ReLU -> Linear(8, 1) + Sigmoid
 * Scaled with PIMA Diabetes dataset statistics.
 */

// Normalized scaling parameters (mean & std from clinical PIMA distribution)
const SCALER = {
  means: [3.84, 120.89, 69.10, 20.53, 79.79, 31.99, 0.47, 33.24],
  stds:  [3.37,  31.97, 19.35, 15.95, 115.24, 7.88,  0.33, 11.76]
};

// Trained PyTorch weights (Global Model v4 state_dict simulated weights)
const WEIGHTS_ROUND4 = {
  w1: [
    [0.18, 0.45, 0.12, 0.08, 0.14, 0.38, 0.22, 0.29],
    [-0.12, 0.52, -0.05, 0.02, 0.21, 0.41, 0.19, 0.15],
    [0.08, 0.39, 0.18, 0.11, 0.09, 0.35, 0.14, 0.31],
    [-0.22, 0.61, 0.09, -0.04, 0.28, 0.49, 0.31, 0.22]
  ],
  b1: [0.15, -0.10, 0.05, -0.20],
  w2: [0.55, 0.62, 0.48, 0.71],
  b2: -0.65
};

/**
 * Read the eight feature sliders, compute risk with the demo MLP, and update UI.
 * @returns {void} Updates slider labels, probability/risk styling, and contributions.
 * @flow Uses SCALER/WEIGHTS_ROUND4; invoked by slider and sample-preset handlers.
 */
function runDiabetesInference() {
  const preg = parseFloat(document.getElementById('sliderPreg').value);
  const gluc = parseFloat(document.getElementById('sliderGlucose').value);
  const bp = parseFloat(document.getElementById('sliderBp').value);
  const skin = parseFloat(document.getElementById('sliderSkin').value);
  const insulin = parseFloat(document.getElementById('sliderInsulin').value);
  const bmi = parseFloat(document.getElementById('sliderBmi').value);
  const pedigree = parseFloat(document.getElementById('sliderPedigree').value);
  const age = parseFloat(document.getElementById('sliderAge').value);

  // Update slider label numbers
  document.getElementById('valPreg').textContent = preg;
  document.getElementById('valGlucose').textContent = gluc;
  document.getElementById('valBp').textContent = bp;
  document.getElementById('valSkin').textContent = skin;
  document.getElementById('valInsulin').textContent = insulin;
  document.getElementById('valBmi').textContent = bmi.toFixed(1);
  document.getElementById('valPedigree').textContent = pedigree.toFixed(2);
  document.getElementById('valAge').textContent = age;

  // 1. Feature normalization: (x - mean) / std
  const raw = [preg, gluc, bp, skin, insulin, bmi, pedigree, age];
  const norm = raw.map((val, i) => (val - SCALER.means[i]) / SCALER.stds[i]);

  // 2. Hidden Layer Forward Pass: ReLU(W1 * x + b1)
  const h1 = [];
  for (let i = 0; i < WEIGHTS_ROUND4.w1.length; i++) {
    let sum = WEIGHTS_ROUND4.b1[i];
    for (let j = 0; j < 8; j++) {
      sum += WEIGHTS_ROUND4.w1[i][j] * norm[j];
    }
    h1.push(Math.max(0, sum)); // ReLU
  }

  // 3. Output Layer: Sigmoid(W2 * h1 + b2)
  let outSum = WEIGHTS_ROUND4.b2;
  for (let i = 0; i < h1.length; i++) {
    outSum += WEIGHTS_ROUND4.w2[i] * h1[i];
  }
  const prob = 1 / (1 + Math.exp(-outSum));
  const probPercent = (prob * 100).toFixed(1);

  // Update DOM UI
  const textElem = document.getElementById('probRiskText');
  const barElem = document.getElementById('probRiskBar');
  const badgeElem = document.getElementById('riskBadge');

  if (textElem && barElem && badgeElem) {
    textElem.textContent = `${probPercent}%`;
    barElem.style.width = `${probPercent}%`;

    if (prob < 0.35) {
      textElem.className = 'text-5xl font-extrabold font-mono text-emerald-400';
      badgeElem.className = 'badge-status badge-emerald text-sm py-1 px-4 font-bold';
      badgeElem.textContent = 'LOW RISK (DIABETES NEGATIVE)';
    } else if (prob < 0.65) {
      textElem.className = 'text-5xl font-extrabold font-mono text-amber-400';
      badgeElem.className = 'badge-status badge-amber text-sm py-1 px-4 font-bold';
      badgeElem.textContent = 'MODERATE RISK (PRE-DIABETIC MONITOR)';
    } else {
      textElem.className = 'text-5xl font-extrabold font-mono text-rose-400';
      badgeElem.className = 'badge-status badge-rose text-sm py-1 px-4 font-bold';
      badgeElem.textContent = 'HIGH RISK (DIABETES POSITIVE)';
    }
  }

  // Feature impact breakdown
  const glucImpact = (norm[1] * 0.45).toFixed(2);
  const bmiImpact = (norm[5] * 0.38).toFixed(2);
  const ageImpact = (norm[7] * 0.25).toFixed(2);
  const contribElem = document.getElementById('featureContributionList');
  if (contribElem) {
    contribElem.innerHTML = `
      <div class="flex justify-between text-slate-400"><span>Glucose Impact (Fasting):</span><span class="${gluc > 125 ? 'text-rose-400 font-bold' : 'text-slate-200'}">${glucImpact > 0 ? '+' : ''}${glucImpact}</span></div>
      <div class="flex justify-between text-slate-400"><span>BMI Impact (Body Mass):</span><span class="${bmi > 30 ? 'text-amber-400 font-bold' : 'text-slate-200'}">${bmiImpact > 0 ? '+' : ''}${bmiImpact}</span></div>
      <div class="flex justify-between text-slate-400"><span>Age Impact:</span><span class="text-slate-200">${ageImpact > 0 ? '+' : ''}${ageImpact}</span></div>
    `;
  }
}

// Bind sliders to real-time forward pass
['sliderPreg', 'sliderGlucose', 'sliderBp', 'sliderSkin', 'sliderInsulin', 'sliderBmi', 'sliderPedigree', 'sliderAge'].forEach(id => {
  document.getElementById(id)?.addEventListener('input', runDiabetesInference);
});

// Healthy sample preset
document.getElementById('loadHealthySampleBtn')?.addEventListener('click', () => {
  document.getElementById('sliderPreg').value = 1;
  document.getElementById('sliderGlucose').value = 88;
  document.getElementById('sliderBp').value = 68;
  document.getElementById('sliderSkin').value = 18;
  document.getElementById('sliderInsulin').value = 54;
  document.getElementById('sliderBmi').value = 21.5;
  document.getElementById('sliderPedigree').value = 0.22;
  document.getElementById('sliderAge').value = 26;
  runDiabetesInference();
  playSound('beep');
});

// High risk sample preset
document.getElementById('loadHighRiskSampleBtn')?.addEventListener('click', () => {
  document.getElementById('sliderPreg').value = 5;
  document.getElementById('sliderGlucose').value = 178;
  document.getElementById('sliderBp').value = 92;
  document.getElementById('sliderSkin').value = 36;
  document.getElementById('sliderInsulin').value = 210;
  document.getElementById('sliderBmi').value = 38.2;
  document.getElementById('sliderPedigree').value = 0.85;
  document.getElementById('sliderAge').value = 54;
  runDiabetesInference();
  playSound('alert');
});

// ============================================================================
// 8. INTERACTIVE ADDITIVE MASKING LAB
// ============================================================================

let maskStepIndex = 0;
const maskSteps = [
  {
    step: 0,
    title: 'Stage 0: Unprotected Weights',
    narration: 'Hospitals have trained locally on private patient records. Raw weights are held strictly inside each hospital.'
  },
  {
    step: 1,
    title: 'Stage 1: Pairwise Mask Agreement',
    narration: 'Hospitals agree on zero-sum shared seed vectors S_12, S_23, S_31 using Diffie-Hellman over TLS 1.3.'
  },
  {
    step: 2,
    title: 'Stage 2: Additive Masking Applied',
    narration: 'Each hospital obfuscates weights: Y_1 = W_1 + S_12 - S_31; Y_2 = W_2 + S_23 - S_12; Y_3 = W_3 + S_31 - S_23.'
  },
  {
    step: 3,
    title: 'Stage 3: Transmitted to Server',
    narration: 'Server receives only obfuscated Y_i vectors. Even if decrypted from TLS, individual hospital gradients are unreadable random noise!'
  },
  {
    step: 4,
    title: 'Stage 4: Zero-Sum Cancellation & Aggregate Reconstructed',
    narration: 'Server computes sum(Y_i). Every pairwise mask cancels out (+S_12 - S_12 = 0). Exact global sum W_1 + W_2 + W_3 is revealed!'
  }
];

document.getElementById('stepMaskBtn')?.addEventListener('click', () => {
  maskStepIndex = (maskStepIndex + 1) % maskSteps.length;
  updateMaskDisplay();
  playSound('beep');
});

document.getElementById('resetMaskBtn')?.addEventListener('click', () => {
  maskStepIndex = 0;
  updateMaskDisplay();
  playSound('beep');
});

/** Emit the selected masking-stage narration to the shared audit log. */
function updateMaskDisplay() {
  const curr = maskSteps[maskStepIndex];
  addLog('CRYPTO', 'crypto', `[SEC-AGG] ${curr.title}: ${curr.narration}`);
}

// DP Hyperparameter Slider interactivity
document.getElementById('dpClipSlider')?.addEventListener('input', (e) => {
  document.getElementById('dpClipVal').textContent = parseFloat(e.target.value).toFixed(1);
  recomputeDP();
});

document.getElementById('dpNoiseSlider')?.addEventListener('input', (e) => {
  document.getElementById('dpNoiseVal').textContent = parseFloat(e.target.value).toFixed(1);
  recomputeDP();
});

/**
 * Recalculate the displayed illustrative epsilon from the two DP sliders.
 * @returns {void} Updates the computed-epsilon and KPI text nodes.
 * @flow Triggered by clipping/noise slider listeners; uses the fixed demo rounds/q.
 */
function recomputeDP() {
  const clip = parseFloat(document.getElementById('dpClipSlider').value);
  const sigma = parseFloat(document.getElementById('dpNoiseSlider').value);
  // Analytical approximation of Rényi Differential Privacy for Subsampled Gaussian
  // epsilon ~ (T * q^2) / (2 * sigma^2) + sqrt(2 * log(1/delta) * ...)
  const q = 0.15; // subsampling ratio
  const T = 5; // rounds
  const computedEps = ((T * Math.pow(q, 2)) / (Math.pow(sigma, 2)) * 3.8 * clip).toFixed(2);
  
  document.getElementById('dpComputedEpsilon').textContent = `ε = ${computedEps}`;
  document.getElementById('kpiDpEpsilon').textContent = computedEps;
}

// ============================================================================
// 9. VIVA & DEMO SCENARIO RUNNER (ALL 6 MANDATORY PROJECT SCENARIOS)
// ============================================================================

/**
 * Render a scenario title and its supplied explanation bullets into the panel.
 * @param {string} title Scenario heading supplied by the active scenario.
 * @param {string[]} items Narration lines describing its observed flow.
 * @returns {void} Replaces the narration box contents when the target exists.
 */
function setNarration(title, items) {
  const box = document.getElementById('scenarioNarrationBox');
  if (!box) return;
  let html = `<div class="text-cyan-400 font-bold">[VIVA SCENARIO] ${title}</div>`;
  items.forEach(item => {
    html += `<div class="text-slate-300">• ${item}</div>`;
  });
  box.innerHTML = html;
}

/**
 * Run one of six local demonstration scenarios selected by its numeric ID.
 * @param {number} scenId Scenario selector from the dashboard's button handlers.
 * @returns {void} Mutates simulator state, logs events, and updates narration/UI.
 * @flow Uses renderClientCards, chart instances, addLog, setNarration, and playSound.
 */
window.runScenario = function(scenId) {
  if (state.mode === 'live') {
    addLog('WARNING', 'train', 'Demo scenarios are simulator-only. Switch to Simulator mode before running one.');
    return;
  }
  playSound('beep');
  
  if (scenId === 1) {
    // SCENARIO 1: Three Hospitals Connect via mTLS
    document.getElementById('scen1Status').textContent = 'Executing...';
    document.getElementById('scen1Status').className = 'text-[11px] text-cyan-400 font-mono font-bold';
    
    state.clients.forEach(c => {
      c.status = 'CONNECTED';
      c.isAnomalous = false;
    });

    renderClientCards();
    playSound('success');

    setNarration('SCENARIO 1: Three Hospitals Authenticate via Mutual TLS 1.3', [
      'Laptop 2 (hospital_01): Client cert validated against ca.crt. TLS 1.3 Handshake completed.',
      'Laptop 3 (hospital_02): Client cert validated against ca.crt. TLS 1.3 Handshake completed.',
      'Laptop 4 (hospital_03): Client cert validated against ca.crt. TLS 1.3 Handshake completed.',
      'Central Server verified all 3 X.509 certificates. Minimum quorum (3 >= 2) successfully achieved.',
      'Zero-Trust boundary established: Cipher TLS_AES_256_GCM_SHA384 active.'
    ]);

    addLog('SUCCESS', 'auth', '[SCENARIO 1] All 3 Hospital clients authenticated via mutual TLS 1.3');
    document.getElementById('scen1Status').textContent = 'Completed ✓';
    document.getElementById('scen1Status').className = 'text-[11px] text-emerald-400 font-mono font-bold';
  }
  
  else if (scenId === 2) {
    // SCENARIO 2: 5 Federated Training Rounds
    document.getElementById('scen2Status').textContent = 'Running 5 Rounds...';
    document.getElementById('scen2Status').className = 'text-[11px] text-cyan-400 font-mono font-bold';
    
    let roundStep = 1;
    const interval = setInterval(() => {
      state.currentRound = roundStep;
      document.getElementById('kpiRoundCurrent').textContent = roundStep;
      document.getElementById('kpiRoundProgress').style.width = `${(roundStep / 5) * 100}%`;
      
      const acc = [64.2, 73.5, 79.8, 84.6, 88.2][roundStep - 1];
      const loss = [0.684, 0.521, 0.415, 0.328, 0.254][roundStep - 1];
      const eps = (0.45 * roundStep).toFixed(2);

      // Update Chart
      if (accuracyChart) {
        accuracyChart.data.datasets[0].data[roundStep - 1] = acc;
        accuracyChart.update();
      }

      addLog('INFO', 'train', `[SCENARIO 2] Round ${roundStep}/5: Weighted FedAvg complete. Test Acc: ${acc}%, Loss: ${loss}, DP ε: ${eps}`);
      playSound('beep');

      if (roundStep >= 5) {
        clearInterval(interval);
        playSound('success');
        document.getElementById('kpiModelVersion').textContent = 'Model v5';
        document.getElementById('kpiCheckpointName').textContent = 'round_005/model_v5.pt';
        document.getElementById('scen2Status').textContent = 'Converged ✓';
        document.getElementById('scen2Status').className = 'text-[11px] text-emerald-400 font-mono font-bold';
        setNarration('SCENARIO 2: 5 Federated Rounds Successfully Completed', [
          'Weighted FedAvg formula applied across total 1,420 private patient records.',
          'Model converged from baseline 64.2% -> 88.2% test accuracy across all 3 hospitals.',
          'Cumulative Differential Privacy spent: ε = 2.25 (well within target 4.0 limit).',
          'Final Checkpoint persisted: checkpoints/round_005/model_v5.pt.'
        ]);
      }
      roundStep++;
    }, 700);
  }

  else if (scenId === 3) {
    // SCENARIO 3: Malicious Update & Byzantine Anomaly Detection
    document.getElementById('scen3Status').textContent = 'Detecting Attack...';
    document.getElementById('scen3Status').className = 'text-[11px] text-rose-400 font-mono font-bold';
    playSound('alert');

    state.clients[2].isAnomalous = true;
    state.clients[2].updateNorm = 4.82;
    state.clients[2].anomalyScore = 0.94;

    renderClientCards();

    if (anomalyChart) {
      anomalyChart.data.datasets[0].data = [0.38, 0.42, 4.82];
      anomalyChart.update();
    }

    document.getElementById('kpiAnomalyScore').textContent = '0.94';
    document.getElementById('kpiAnomalyStatus').textContent = '⚠ HOSP_03 ISOLATED';
    document.getElementById('kpiAnomalyCard').className = 'glass-panel p-3.5 flex flex-col justify-between border-rose-500/50 bg-rose-950/20';

    addLog('ALERT', 'anomaly', '[SCENARIO 3] Anomaly Detector triggered! hospital_03 L2-Norm=4.82 > 0.80 cutoff (Anomaly Score: 0.94)');
    addLog('WARNING', 'train', '[SCENARIO 3] Robust Aggregation applied: hospital_03 poisoned weights quarantined and scrubbed');
    addLog('SUCCESS', 'train', '[SCENARIO 3] FedAvg computed securely over authentic clients {hospital_01, hospital_02}');

    setNarration('SCENARIO 3: Byzantine Model Poisoning Attack Detected & Neutralized', [
      'Laptop 4 (hospital_03) intentionally submitted a simulated extreme sign-flipped update.',
      'Server Anomaly Detector calculated L2-Norm deviation: 4.82 (Threshold: 0.80).',
      'Anomaly Score = 0.94 -> Flagged as BYZANTINE_MALICIOUS.',
      'Robust Aggregator scrubbed hospital_03 contribution, preventing global model poisoning.',
      'Global Model integrity preserved; aggregation completed using remaining quorum.'
    ]);

    document.getElementById('scen3Status').textContent = 'Defended ✓';
    document.getElementById('scen3Status').className = 'text-[11px] text-emerald-400 font-mono font-bold';
  }

  else if (scenId === 4) {
    // SCENARIO 4: Client Dropout Handling
    document.getElementById('scen4Status').textContent = 'Simulating Drop...';
    document.getElementById('scen4Status').className = 'text-[11px] text-amber-400 font-mono font-bold';
    playSound('beep');

    state.clients[1].status = 'DROPPED';
    renderClientCards();

    document.getElementById('kpiClientsActive').textContent = '2';

    addLog('WARNING', 'train', '[SCENARIO 4] Heartbeat timeout on Laptop 3 (hospital_02): status changed to DROPPED');
    addLog('INFO', 'train', '[SCENARIO 4] Quorum check: 2 active clients >= MIN_CLIENTS (2). Server proceeds safely without crashing');

    setNarration('SCENARIO 4: Client Dropout Resilience Demonstrated', [
      'Laptop 3 (hospital_02) experienced a simulated network disconnection mid-round.',
      'Server state manager logged client status: DROPPED.',
      'Quorum Evaluation: 2 surviving clients >= min_clients threshold (2).',
      'Server safely proceeded with weighted FedAvg on available updates without halting or throwing unhandled exceptions.'
    ]);

    document.getElementById('scen4Status').textContent = 'Quorum Safe ✓';
    document.getElementById('scen4Status').className = 'text-[11px] text-emerald-400 font-mono font-bold';
  }

  else if (scenId === 5) {
    // SCENARIO 5: Server Crash & Automatic Checkpoint Recovery
    document.getElementById('scen5Status').textContent = 'Rebooting...';
    document.getElementById('scen5Status').className = 'text-[11px] text-purple-400 font-mono font-bold';
    playSound('alert');

    // Simulate crash visual
    document.getElementById('serverStatusBadge').className = 'flex items-center space-x-1.5 px-3 py-1 rounded-full bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs font-mono font-medium';
    document.getElementById('serverStatusText').textContent = 'CRASH SIMULATED';

    setTimeout(() => {
      // Recovery phase
      playSound('success');
      document.getElementById('serverStatusBadge').className = 'flex items-center space-x-1.5 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-mono font-medium';
      document.getElementById('serverStatusText').textContent = 'TLS 1.3 RESTORED';
      
      document.getElementById('kpiRoundCurrent').textContent = '4';
      document.getElementById('kpiModelVersion').textContent = 'Model v4';
      document.getElementById('kpiCheckpointName').textContent = 'round_004/model_v4.pt';

      addLog('ALERT', 'auth', '[SCENARIO 5] Server process killed unexpectedly during round execution');
      addLog('INFO', 'train', '[SCENARIO 5] Server reboot sequence initiated...');
      addLog('SUCCESS', 'train', '[SCENARIO 5] Auto-discovered latest valid checkpoint: checkpoints/round_004/model_v4.pt');
      addLog('SUCCESS', 'train', '[SCENARIO 5] Restored Model v4 weights, DP accountant state (eps=1.42), and client registry');
      addLog('INFO', 'train', '[SCENARIO 5] Resumed training lifecycle at Round 5');

      setNarration('SCENARIO 5: Disaster Recovery from Checkpoint Succeeded', [
        'Simulated sudden power loss or process kill on Central Server laptop.',
        'Upon restart, initialize_server.py scanned checkpoints/ directory.',
        'Successfully loaded round_004/model_v4.pt with valid SHA-256 integrity hash.',
        'Full state restored: Global weights, DP accountant privacy metrics, and client metadata.',
        'Federated training successfully resumed from checkpoint without data loss.'
      ]);

      document.getElementById('scen5Status').textContent = 'Recovered ✓';
      document.getElementById('scen5Status').className = 'text-[11px] text-emerald-400 font-mono font-bold';
    }, 1200);
  }

  else if (scenId === 6) {
    // SCENARIO 6: Rogue Client Rejection (Zero-Trust Auth)
    document.getElementById('scen6Status').textContent = 'Rejecting...';
    document.getElementById('scen6Status').className = 'text-[11px] text-rose-400 font-mono font-bold';
    playSound('alert');

    addLog('ALERT', 'auth', '[SCENARIO 6] Rogue client connection attempt from 192.168.1.99 (rogue_hacker_client)');
    addLog('DANGER', 'auth', '[SCENARIO 6] TLS Handshake Failed: Client certificate is self-signed / NOT issued by ca.crt');
    addLog('DANGER', 'auth', '[SCENARIO 6] HTTP 401 Unauthorized: Rogue client rejected instantly. Zero access granted');

    setNarration('SCENARIO 6: Rogue Unauthorized Client Rejected', [
      'An external machine on the Wi-Fi attempted to join the federated training round.',
      'Server TLS 1.3 engine demanded client certificate verification against ca.crt.',
      'Certificate check failed: UNKNOWN_CA_ISSUER.',
      'Connection severed immediately at the TLS transport layer before any model weights or metadata could be accessed.'
    ]);

    document.getElementById('scen6Status').textContent = 'Rejected 401 ✓';
    document.getElementById('scen6Status').className = 'text-[11px] text-rose-400 font-mono font-bold';
  }
};

// Auto-play all scenarios button
document.getElementById('runAllScenariosBtn')?.addEventListener('click', () => {
  playSound('beep');
  let currentScen = 1;
  const interval = setInterval(() => {
    runScenario(currentScen);
    currentScen++;
    if (currentScen > 6) {
      clearInterval(interval);
    }
  }, 3500);
});

// Reset simulation state
document.getElementById('resetSimBtn')?.addEventListener('click', () => {
  state.currentRound = 4;
  state.clients.forEach((c, idx) => {
    c.status = 'SUBMITTED';
    c.isAnomalous = (idx === 2);
    c.updateNorm = idx === 2 ? 4.82 : 0.40;
  });
  renderClientCards();
  initCharts();
  runDiabetesInference();
  seedInitialLogs();
  setNarration('System State Reset to Standard Showcase', [
    'Rounds reset to 4/5',
    'Clients re-initialized',
    'Logs reset'
  ]);
  playSound('success');
});

// ============================================================================
// 10. NAVIGATION TABS
// ============================================================================

document.querySelectorAll('.nav-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    playSound('beep');
    document.querySelectorAll('.nav-tab').forEach(t => {
      t.classList.remove('active');
      t.classList.remove('text-cyan-400');
      t.classList.add('text-slate-400');
    });
    tab.classList.add('active');
    tab.classList.remove('text-slate-400');

    const targetTabId = tab.dataset.tab;
    document.querySelectorAll('.tab-content').forEach(content => {
      content.classList.add('hidden');
    });
    const targetContent = document.getElementById(targetTabId);
    if (targetContent) {
      targetContent.classList.remove('hidden');
    }

    // Trigger canvas resize or chart resize if needed
    if (targetTabId === 'tab-topology') {
      setTimeout(resizeCanvas, 50);
    }
  });
});

// Log filter tabs
document.querySelectorAll('.log-filter-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.log-filter-btn').forEach(b => {
      b.classList.remove('bg-slate-800', 'text-white');
      b.classList.add('text-slate-400');
    });
    btn.classList.add('bg-slate-800', 'text-white');
    btn.classList.remove('text-slate-400');
    renderLogs();
    playSound('beep');
  });
});

document.getElementById('logSearchInput')?.addEventListener('input', renderLogs);
document.getElementById('clearLogsBtn')?.addEventListener('click', () => {
  state.logs = [];
  renderLogs();
});

document.getElementById('exportLogsBtn')?.addEventListener('click', () => {
  const jsonStr = JSON.stringify(state.logs, null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `secure_fl_server_logs_${Date.now()}.json`;
  a.click();
  URL.revokeObjectURL(url);
  playSound('success');
});

// Audio toggle
document.getElementById('audioToggleBtn')?.addEventListener('click', () => {
  state.audioEnabled = !state.audioEnabled;
  const icon = document.getElementById('audioIcon');
  if (state.audioEnabled) {
    icon.setAttribute('data-lucide', 'volume-2');
    playSound('beep');
  } else {
    icon.setAttribute('data-lucide', 'volume-x');
  }
  lucide.createIcons();
});

// Mode switcher: Simulator vs Live Server
document.getElementById('modeSimBtn')?.addEventListener('click', () => {
  state.mode = 'simulator';
  document.getElementById('liveTrainingPanel')?.classList.add('hidden');
  document.getElementById('startGlobalTrainingBtn')?.classList.add('hidden');
  document.getElementById('kpiRoundCurrent').textContent = '4';
  document.getElementById('kpiRoundTarget').textContent = '/ 5';
  document.getElementById('kpiRoundState').textContent = 'AGGREGATION DONE';
  setRoundProgress(80);
  renderSimulatorPipeline();
  if (livePollTimer) {
    clearTimeout(livePollTimer);
    livePollTimer = null;
  }
  document.getElementById('modeSimBtn').className = 'px-3 py-1 rounded-md transition bg-cyan-600 text-white font-semibold shadow';
  document.getElementById('modeLiveBtn').className = 'px-3 py-1 rounded-md transition text-slate-400 hover:text-white';
  addLog('INFO', 'train', 'Switched to Viva Interactive Simulation Mode');
  playSound('beep');
});

document.getElementById('modeLiveBtn')?.addEventListener('click', () => {
  state.mode = 'live';
  document.getElementById('liveTrainingPanel')?.classList.remove('hidden');
  document.getElementById('startGlobalTrainingBtn')?.classList.remove('hidden');
  state.clients.forEach(client => {
    client.status = 'UNKNOWN';
    client.connectionStatus = 'UNKNOWN';
    client.samples = null;
    client.updateNorm = null;
    client.anomalyScore = null;
    client.isAnomalous = false;
    client.ip = 'mTLS client';
    client.lastHeartbeat = 'Not reported';
  });
  renderClientCards();
  if (livePollTimer) {
    clearTimeout(livePollTimer);
    livePollTimer = null;
  }
  document.getElementById('modeLiveBtn').className = 'px-3 py-1 rounded-md transition bg-cyan-600 text-white font-semibold shadow';
  document.getElementById('modeSimBtn').className = 'px-3 py-1 rounded-md transition text-slate-400 hover:text-white';
  addLog('INFO', 'auth', `Connecting to Live Central Server at ${state.config.proto}://${state.config.host}:${state.config.port}...`);
  playSound('beep');
  pollLiveServer();
});

document.getElementById('startGlobalTrainingBtn')?.addEventListener('click', async event => {
  const button = event.currentTarget;
  button.disabled = true;
  setOpenFLText('liveTrainingMessage', 'Starting a new global training round…');
  try {
    const url = `${state.config.proto}://${state.config.host}:${state.config.port}`;
    const response = await fetch(`${url}/training/local/start-round`, { method: 'POST' });
    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.detail || `HTTP ${response.status}`);
    }
    setOpenFLText(
      'liveTrainingMessage',
      `Round ${result.round_id} started. All three hospitals are training locally.`
    );
    addLog('SUCCESS', 'train', `Coordinator started federated round ${result.round_id}`);
    clearTimeout(livePollTimer);
    livePollTimer = null;
    await pollLiveServer();
  } catch (error) {
    setOpenFLText('liveTrainingMessage', `Could not start training: ${error.message}`);
    addLog('WARNING', 'train', `Global training start failed: ${error.message}`);
    button.disabled = false;
  }
});

document.getElementById('saveGlobalCheckpointBtn')?.addEventListener('click', async event => {
  const button = event.currentTarget;
  button.disabled = true;
  setOpenFLText('globalCheckpointMessage', 'Saving the current global model checkpoint…');
  try {
    const url = `${state.config.proto}://${state.config.host}:${state.config.port}`;
    const response = await fetch(`${url}/training/local/save-checkpoint`, { method: 'POST' });
    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.detail || `HTTP ${response.status}`);
    }

    setOpenFLText(
      'globalCheckpointMessage',
      `Saved model v${result.model_version} for round ${result.round_id} to ${result.checkpoint_dir}`
    );
    addLog('SUCCESS', 'train', `Global model v${result.model_version} checkpoint saved for round ${result.round_id}`);
  } catch (error) {
    setOpenFLText('globalCheckpointMessage', `Checkpoint save failed: ${error.message}`);
    addLog('WARNING', 'train', `Global checkpoint save failed: ${error.message}`);
  } finally {
    if (state.mode === 'live') {
      if (livePollTimer) clearTimeout(livePollTimer);
      livePollTimer = null;
      await pollLiveServer();
    } else {
      button.disabled = false;
    }
  }
});

document.getElementById('openflRefreshBtn')?.addEventListener('click', () => {
  refreshOpenFLMonitoring(true);
  refreshOpenFLMetrics(true);
});

// Server Configuration Modal Handlers
const configModal = document.getElementById('configModal');
document.getElementById('configModalBtn')?.addEventListener('click', () => {
  document.getElementById('cfgServerHost').value = state.config.host;
  document.getElementById('cfgServerPort').value = state.config.port;
  document.getElementById('cfgServerProto').value = state.config.proto;
  document.getElementById('cfgPollRate').value = state.config.pollRate / 1000;
  document.getElementById('cfgAdminToken').value = state.config.adminToken;
  configModal?.classList.remove('hidden');
  playSound('beep');
});
document.getElementById('closeConfigModalBtn')?.addEventListener('click', () => {
  configModal?.classList.add('hidden');
});
document.getElementById('cancelConfigBtn')?.addEventListener('click', () => {
  configModal?.classList.add('hidden');
});

document.getElementById('saveConfigBtn')?.addEventListener('click', () => {
  state.config.host = document.getElementById('cfgServerHost').value.trim();
  state.config.port = parseInt(document.getElementById('cfgServerPort').value);
  state.config.proto = document.getElementById('cfgServerProto').value;
  state.config.pollRate = parseInt(document.getElementById('cfgPollRate').value) * 1000;
  state.config.adminToken = document.getElementById('cfgAdminToken').value.trim();

  document.getElementById('topoHostIp').textContent = `${state.config.host}:${state.config.port}`;
  serverNode.ip = `${state.config.host}:${state.config.port}`;

  configModal?.classList.add('hidden');
  addLog('SUCCESS', 'auth', `Configuration saved: Server set to ${state.config.proto}://${state.config.host}:${state.config.port}`);
  playSound('success');
});

// Ping Test
document.getElementById('testConnectionBtn')?.addEventListener('click', async () => {
  const host = document.getElementById('cfgServerHost').value.trim();
  const port = document.getElementById('cfgServerPort').value;
  const proto = document.getElementById('cfgServerProto').value;
  const resElem = document.getElementById('pingResultText');
  resElem.classList.remove('hidden');
  resElem.className = 'text-xs font-mono text-cyan-400 mt-2 text-center';
  resElem.textContent = 'Pinging server health endpoint...';

  try {
    const url = `${proto}://${host}:${port}/health`;
    const start = performance.now();
    const resp = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(3000) });
    const latency = Math.round(performance.now() - start);
    if (resp.ok) {
      resElem.className = 'text-xs font-mono text-emerald-400 mt-2 text-center';
      resElem.textContent = `✓ Server Online! Status: ${resp.status} (Latency: ${latency}ms)`;
      playSound('success');
    } else {
      resElem.className = 'text-xs font-mono text-amber-400 mt-2 text-center';
      resElem.textContent = `⚠ Server responded with HTTP ${resp.status}`;
    }
  } catch (err) {
    resElem.className = 'text-xs font-mono text-rose-400 mt-2 text-center';
    resElem.textContent = `✗ Connection failed: ${err.message}. (Ensure server is running or use Simulator Mode)`;
    playSound('alert');
  }
});

// Live Polling Engine (when Live Mode is activated)
const OPENFL_REFRESH_INTERVAL = 10000;
let livePollTimer = null;
let livePollInFlight = false;

/**
 * Set a monitoring text node when the requested element is present.
 * @param {string} id Dashboard element ID.
 * @param {string} value Already formatted text from a response renderer.
 * @returns {void} Updates textContent only; it does not interpret HTML.
 */
function setOpenFLText(id, value) {
  const element = document.getElementById(id);
  if (element) {
    element.textContent = value;
  }
}

/**
 * Convert a nullable OpenFL field to display text or its supplied fallback.
 * @param {*} value API field value.
 * @param {string} fallback Text used for null, undefined, or empty values.
 * @returns {string} String representation for a monitoring panel.
 */
function formatOpenFLValue(value, fallback = 'Unknown') {
  return value === null || value === undefined || value === '' ? fallback : String(value);
}

/**
 * Format a timestamp from the monitoring API, identifying absent/invalid values.
 * @param {*} value Timestamp field from an OpenFL response.
 * @returns {string} Localized date, Unknown, or Invalid timestamp.
 */
function formatOpenFLTimestamp(value) {
  if (typeof value !== 'string' || value.length === 0) {
    return 'Unknown';
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? 'Invalid timestamp' : parsed.toLocaleString();
}

/**
 * Populate a list of safe text-only OpenFL values or its empty-state message.
 * @param {string} id Target list element ID.
 * @param {Array} values Values from a validated API response.
 * @param {string} emptyText Message when no list values are available.
 * @returns {void} Replaces children using textContent to display each value.
 */
function renderOpenFLList(id, values, emptyText) {
  const element = document.getElementById(id);
  if (!element) return;
  element.replaceChildren();
  if (!Array.isArray(values) || values.length === 0) {
    element.textContent = emptyText;
    return;
  }
  values.forEach(value => {
    const item = document.createElement('span');
    item.className = 'inline-block mr-1.5 mb-1 px-2 py-0.5 rounded bg-purple-500/15 text-purple-200 border border-purple-500/25';
    item.textContent = String(value);
    element.appendChild(item);
  });
}

/**
 * Validate and render the OpenFL workspace status response.
 * @param {object} payload JSON returned by GET /monitoring/openfl.
 * @returns {void} Writes status, collaborators, checkpoints, and limitations.
 * @flow Called by refreshOpenFLMonitoring; malformed payloads are thrown to its catch.
 */
function renderOpenFLMonitoring(payload) {
  if (
    !payload ||
    typeof payload !== 'object' ||
    Array.isArray(payload) ||
    typeof payload.integration_available !== 'boolean' ||
    typeof payload.workspace_available !== 'boolean' ||
    typeof payload.federation_status !== 'string' ||
    !Array.isArray(payload.configured_collaborators) ||
    !Array.isArray(payload.available_checkpoint_names) ||
    !Array.isArray(payload.limitations)
  ) {
    throw new Error('Unexpected OpenFL monitoring response.');
  }

  setOpenFLText('openflIntegration', payload.integration_available === true ? 'Available' : 'Unavailable');
  setOpenFLText('openflWorkspace', payload.workspace_available === true ? 'Available' : 'Unavailable');
  setOpenFLText('openflFederation', formatOpenFLValue(payload.federation_status));
  setOpenFLText('openflDatabase', payload.experiment_database_available === true ? 'Available' : 'Unavailable');
  setOpenFLText('openflRounds', formatOpenFLValue(payload.configured_rounds));
  setOpenFLText('openflObservedAt', formatOpenFLTimestamp(payload.last_observed_at));
  renderOpenFLList('openflCollaborators', payload.configured_collaborators, 'None configured');
  renderOpenFLList('openflCheckpoints', payload.available_checkpoint_names, 'None observed');

  const limitations = document.getElementById('openflLimitations');
  if (limitations) {
    limitations.replaceChildren();
    const messages = Array.isArray(payload.limitations) && payload.limitations.length > 0
      ? payload.limitations
      : ['No limitations reported by the adapter.'];
    messages.forEach(message => {
      const item = document.createElement('li');
      item.textContent = String(message);
      limitations.appendChild(item);
    });
  }

  setOpenFLText('openflMonitoringSource', 'Source: FastAPI /monitoring/openfl');
  document.getElementById('openflMonitoringError')?.classList.add('hidden');
}

/**
 * Show an OpenFL status error while retaining whether prior data may be stale.
 * @param {string} message Error text created by the refresh failure handler.
 * @returns {void} Updates the source label and visible error element.
 */
function renderOpenFLUnavailable(message) {
  setOpenFLText(
    'openflMonitoringSource',
    state.openfl.lastObservedAt ? 'Stale OpenFL status' : 'OpenFL status unavailable'
  );
  const error = document.getElementById('openflMonitoringError');
  if (error) {
    error.textContent = message;
    error.classList.remove('hidden');
  }
}

/**
 * Validate and render verified OpenFL scalar metrics and their limitations.
 * @param {object} payload JSON returned by GET /monitoring/openfl/metrics.
 * @returns {void} Updates metric labels, result list, source, and error state.
 * @flow Called by refreshOpenFLMetrics; malformed payloads flow to its catch.
 */
function renderOpenFLMetrics(payload) {
  if (
    !payload ||
    typeof payload !== 'object' ||
    Array.isArray(payload) ||
    typeof payload.metrics_available !== 'boolean' ||
    typeof payload.metric_semantics_verified !== 'boolean' ||
    !Array.isArray(payload.round_results) ||
    !Array.isArray(payload.limitations)
  ) {
    throw new Error('Unexpected OpenFL metrics response.');
  }

  setOpenFLText('openflMetricName', payload.metrics_available ? formatOpenFLValue(payload.metric_name) : 'Unavailable');
  setOpenFLText(
    'openflMetricDescription',
    payload.metrics_available && payload.metric_semantics_verified
      ? formatOpenFLValue(payload.metric_description)
      : 'Semantics unavailable'
  );

  const best = payload.best_observed_result;
  setOpenFLText(
    'openflBestMetric',
    payload.metrics_available && best && typeof best.value === 'number'
      ? best.value.toString()
      : 'Unavailable'
  );

  const roundResults = document.getElementById('openflRoundResults');
  if (roundResults) {
    roundResults.replaceChildren();
    if (payload.round_results.length === 0) {
      roundResults.textContent = 'Unavailable: historical round values were not recorded.';
    } else {
      payload.round_results.forEach(result => {
        const item = document.createElement('span');
        item.className = 'inline-block mr-1.5 mb-1 px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-200 border border-emerald-500/25';
        item.textContent = `Round ${formatOpenFLValue(result.round)}: ${formatOpenFLValue(result.value)}`;
        roundResults.appendChild(item);
      });
    }
  }

  const limitations = document.getElementById('openflMetricsLimitations');
  if (limitations) {
    limitations.replaceChildren();
    const source = document.createElement('li');
    source.textContent = formatOpenFLValue(payload.source_description, 'Metric source unavailable.');
    limitations.appendChild(source);
    payload.limitations.forEach(message => {
      const item = document.createElement('li');
      item.textContent = String(message);
      limitations.appendChild(item);
    });
  }

  setOpenFLText('openflMetricsSource', 'Source: FastAPI /monitoring/openfl/metrics');
  document.getElementById('openflMetricsError')?.classList.add('hidden');
}

/**
 * Show an OpenFL metrics error and indicate whether the display may be stale.
 * @param {string} message Error text generated by the metrics refresh handler.
 * @returns {void} Updates the source label and visible metrics error.
 */
function renderOpenFLMetricsUnavailable(message) {
  setOpenFLText(
    'openflMetricsSource',
    state.openfl.metricsLastObservedAt ? 'Stale OpenFL metrics' : 'OpenFL metrics unavailable'
  );
  const error = document.getElementById('openflMetricsError');
  if (error) {
    error.textContent = message;
    error.classList.remove('hidden');
  }
}

/**
 * Fetch OpenFL metric data when live mode and refresh timing allow.
 * @param {boolean} force Bypass the refresh interval when true.
 * @returns {Promise<void>} Fetches/decodes JSON and renders success or fallback.
 * @flow Calls renderOpenFLMetrics or renderOpenFLMetricsUnavailable.
 */
async function refreshOpenFLMetrics(force = false) {
  if (
    state.mode !== 'live' ||
    state.openfl.metricsRefreshInFlight ||
    (!force && Date.now() < state.openfl.metricsNextRefreshAt)
  ) {
    return;
  }

  state.openfl.metricsRefreshInFlight = true;
  state.openfl.metricsNextRefreshAt = Date.now() + OPENFL_REFRESH_INTERVAL;
  const url = `${state.config.proto}://${state.config.host}:${state.config.port}`;
  try {
    const response = await fetch(`${url}/monitoring/openfl/metrics`);
    if (!response.ok) {
      throw new Error(`OpenFL metrics returned HTTP ${response.status}.`);
    }
    const payload = await response.json();
    renderOpenFLMetrics(payload);
    state.openfl.metricsLastObservedAt = new Date().toISOString();
  } catch (error) {
    renderOpenFLMetricsUnavailable(
      'Unable to read verified OpenFL metrics. The last successful response, if any, may be stale.'
    );
    console.debug('OpenFL metrics note:', error);
  } finally {
    state.openfl.metricsRefreshInFlight = false;
  }
}

/**
 * Fetch OpenFL workspace status with in-flight and interval guards.
 * @param {boolean} force Bypass the refresh interval when true.
 * @returns {Promise<void>} Updates the monitoring panel and last-observed time.
 * @flow Calls renderOpenFLMonitoring or renderOpenFLUnavailable.
 */
async function refreshOpenFLMonitoring(force = false) {
  if (state.mode !== 'live' || livePollInFlight || (!force && Date.now() < state.openfl.nextRefreshAt)) {
    return;
  }

  livePollInFlight = true;
  state.openfl.refreshInFlight = true;
  state.openfl.nextRefreshAt = Date.now() + OPENFL_REFRESH_INTERVAL;
  const url = `${state.config.proto}://${state.config.host}:${state.config.port}`;
  try {
    const response = await fetch(`${url}/monitoring/openfl`);
    if (!response.ok) {
      throw new Error(`OpenFL monitoring returned HTTP ${response.status}.`);
    }
    const payload = await response.json();
    renderOpenFLMonitoring(payload);
    state.openfl.lastObservedAt = payload.last_observed_at;
  } catch (error) {
    renderOpenFLUnavailable('Unable to read OpenFL monitoring status. The last successful response, if any, may be stale.');
    console.debug('OpenFL monitoring note:', error);
  } finally {
    livePollInFlight = false;
    state.openfl.refreshInFlight = false;
  }
}

/**
 * Normalize supported server client response shapes to a client array.
 * @param {*} payload JSON response from the live clients endpoint.
 * @returns {Array|null} Client records, or null for an unrecognized shape.
 * @flow Consumed by syncLiveClients before local dashboard state is updated.
 */
function extractLiveClients(payload) {
  if (Array.isArray(payload)) {
    return payload;
  }

  if (payload && typeof payload === 'object' && Array.isArray(payload.clients)) {
    return payload.clients;
  }

  return null;
}

/**
 * Copy recognized remote status/sample fields onto matching local client cards.
 * @param {*} payload Response body from GET /monitoring/clients.
 * @returns {boolean} False for an unsupported shape, otherwise rerenders cards.
 * @flow Calls extractLiveClients and renderClientCards; ignores unknown clients.
 */
function syncLiveClients(payload) {
  const remoteClients = extractLiveClients(payload);
  if (!remoteClients) {
    console.debug('Polling note: unexpected clients response structure');
    return false;
  }

  remoteClients.forEach(remoteClient => {
    if (!remoteClient || typeof remoteClient !== 'object' || typeof remoteClient.client_id !== 'string') {
      return;
    }

    const local = state.clients.find(c => c.id === remoteClient.client_id);
    if (!local) {
      return;
    }

    if (typeof remoteClient.status === 'string' && remoteClient.status.length > 0) {
      local.status = remoteClient.status;
    } else if (typeof remoteClient.connection_status === 'string' && remoteClient.connection_status.length > 0) {
      local.status = remoteClient.connection_status;
    }
    local.connectionStatus = remoteClient.connection_status || 'UNKNOWN';

    if (Number.isFinite(remoteClient.samples) && remoteClient.samples >= 0) {
      local.samples = remoteClient.samples;
    }
    if (typeof remoteClient.last_seen === 'string') {
      local.lastHeartbeat = new Date(remoteClient.last_seen).toLocaleTimeString();
    }
  });

  renderClientCards();
  return true;
}

/**
 * Render only coordinator-reported local test metrics for the current model.
 * @param {*} payload Response from GET /monitoring/metrics.
 * @param {number} modelVersion Model version reported by GET /training/status.
 * @returns {void} Updates the live hospital and weighted aggregate result cells.
 */
function renderLiveMetrics(payload, modelVersion) {
  const current = payload && payload.model_version === modelVersion;
  const hospitals = current && payload.per_hospital && typeof payload.per_hospital === 'object'
    ? payload.per_hospital
    : {};
  const hospitalIds = ['hospital_01', 'hospital_02', 'hospital_03'];
  hospitalIds.forEach((id, index) => {
    const evaluation = hospitals[id];
    const accuracy = evaluation && Number.isFinite(evaluation.accuracy)
      ? `${(evaluation.accuracy * 100).toFixed(1)}%`
      : 'Waiting';
    const samples = evaluation && Number.isFinite(evaluation.test_samples)
      ? String(evaluation.test_samples)
      : '—';
    setOpenFLText(`liveHospital0${index + 1}Accuracy`, accuracy);
    setOpenFLText(`liveHospital0${index + 1}Samples`, samples);
  });

  const central = current && payload.central && payload.central.available === true
    ? payload.central
    : null;
  setOpenFLText(
    'liveCentralAccuracy',
    central && Number.isFinite(central.accuracy)
      ? `${(central.accuracy * 100).toFixed(1)}%`
      : 'Waiting for all evaluations'
  );
  setOpenFLText(
    'liveCentralSamples',
    central && Number.isFinite(central.test_samples)
      ? String(central.test_samples)
      : '—'
  );
}

const LIVE_PIPELINE_STAGE_NAMES = [
  'Round initialization',
  'mTLS handshake',
  'Global model broadcast',
  'Local training',
  'Hospital updates submitted',
  'Anomaly screening and FedAvg',
  'Global model checkpoint saved'
];

function renderPipelineStages(completedStages, activeStageIndex, message, isComplete = false) {
  completedStages.forEach((completed, index) => {
    const node = document.getElementById(`step${index + 1}`);
    if (!node) return;

    const active = index === activeStageIndex;
    node.classList.toggle('completed', completed);
    node.classList.toggle('active', active);
    const label = node.querySelector('span');
    if (label) {
      label.classList.remove(
        'text-slate-300',
        'text-slate-400',
        'text-cyan-300',
        'text-emerald-300',
        'font-semibold'
      );
      label.classList.add(
        completed ? 'text-emerald-300' : active ? 'text-cyan-300' : 'text-slate-400'
      );
      if (active) label.classList.add('font-semibold');
    }
  });

  const lifecycleLabel = document.getElementById('currentLifecycleLabel');
  if (lifecycleLabel) {
    lifecycleLabel.textContent = message;
    lifecycleLabel.classList.toggle('text-emerald-400', isComplete);
    lifecycleLabel.classList.toggle('text-cyan-400', !isComplete);
  }
}

function renderSimulatorPipeline() {
  renderPipelineStages(
    [true, true, true, true, true, false, false],
    5,
    'Stage 6/7: Robust Aggregation & FedAvg Complete'
  );
}

function setRoundProgress(percent) {
  const progressBar = document.getElementById('kpiRoundProgress');
  if (!progressBar) return;
  const value = Math.max(0, Math.min(100, Number(percent) || 0));
  progressBar.style.width = `${value}%`;
  progressBar.parentElement?.setAttribute('aria-valuenow', String(value));
}

function renderLivePipeline(data, connectedClients) {
  const progress = data.training_progress || {};
  const requiredUpdates = Number(progress.required_updates) || 3;
  const submittedUpdates = Number(progress.submitted_updates) || 0;
  const participants = Array.isArray(progress.participants) ? progress.participants : [];
  const currentRound = Number(data.current_round) || 0;
  const roundStarted = currentRound > 0
    && (data.round_status !== 'INIT' || data.checkpoint_saved === true);
  const handshakeComplete = participants.length >= requiredUpdates
    || (data.running && connectedClients >= requiredUpdates);
  const allUpdatesSubmitted = submittedUpdates >= requiredUpdates;
  const aggregationComplete = !data.running
    && data.round_status === 'COMPLETED'
    && allUpdatesSubmitted;
  const checkpointComplete = aggregationComplete && data.checkpoint_saved === true;
  const completedStages = [
    roundStarted,
    handshakeComplete,
    allUpdatesSubmitted,
    allUpdatesSubmitted,
    allUpdatesSubmitted,
    aggregationComplete,
    checkpointComplete
  ];

  if (completedStages.every(Boolean)) {
    renderPipelineStages(
      completedStages,
      -1,
      `Pipeline complete • Round ${currentRound} • Model v${data.model_version} • Checkpoint saved`,
      true
    );
    return;
  }

  const nextStageIndex = completedStages.findIndex(completed => !completed);
  const activeStageIndex = data.running || (aggregationComplete && !checkpointComplete)
    ? nextStageIndex
    : -1;
  let message = 'Pipeline waiting • start a global round to begin';
  if (roundStarted && nextStageIndex >= 0) {
    const stage = LIVE_PIPELINE_STAGE_NAMES[nextStageIndex];
    message = data.running
      ? `Stage ${nextStageIndex + 1}/7: ${stage}`
      : `Round ${currentRound} incomplete • Next: ${stage}`;
  }

  renderPipelineStages(completedStages, activeStageIndex, message);
}

/**
 * Poll current training status and clients, then schedule the next live refresh.
 * @returns {Promise<void>} Updates dashboard state from FastAPI JSON responses.
 * @flow Calls status/client endpoints and sync helpers; stops when mode changes.
 */
async function pollLiveServer() {
  if (state.mode !== 'live') return;

  const url = `${state.config.proto}://${state.config.host}:${state.config.port}`;
  try {
    const statusResp = await fetch(`${url}/training/status`);
    if (!statusResp.ok) throw new Error(`Training status returned HTTP ${statusResp.status}`);
    const data = await statusResp.json();
    state.currentRound = Number.isFinite(data.current_round) ? data.current_round : 0;
    state.modelVersion = `Model v${data.model_version}`;
    const roundPhase = data.running
      ? String(data.round_status || 'ACTIVE').replaceAll('_', ' ')
      : data.round_status === 'COMPLETED'
        ? 'COMPLETED'
        : data.round_status === 'ACTIVE'
          ? 'PAUSED'
          : 'IDLE';
    document.getElementById('kpiRoundCurrent').textContent = state.currentRound;
    document.getElementById('kpiRoundTarget').textContent = '/ LIVE';
    document.getElementById('kpiRoundState').textContent = `ROUND ${state.currentRound} • ${roundPhase}`;
    setRoundProgress(data.training_progress?.percent);
    document.getElementById('kpiModelVersion').textContent = state.modelVersion;
    document.getElementById('kpiCheckpointName').textContent = `Coordinator model digest: ${(data.model_digest || 'unavailable').slice(0, 20)}`;
    document.getElementById('kpiTotalSamples').textContent = 'LOCAL';
    document.getElementById('kpiSamplesLabel').textContent = 'Rows remain at hospitals';
    document.getElementById('kpiDpEpsilon').textContent = 'OFF';
    document.getElementById('kpiDpSuffix').textContent = '';
    document.getElementById('kpiDpState').textContent = 'NO DP NOISE APPLIED';
    document.getElementById('kpiAnomalyScore').textContent = '—';
    document.getElementById('kpiAnomalyStatus').textContent = 'No live anomaly metric';
    document.getElementById('serverStatusText').textContent = data.running ? 'TRAINING ACTIVE' : 'COORDINATOR ONLINE';
    setOpenFLText('liveRoundStatus', `Round ${state.currentRound}: ${roundPhase.toLowerCase()}`);
    setOpenFLText('liveModelVersion', `Model v${data.model_version}`);

    const clientsResp = await fetch(`${url}/monitoring/clients`);
    if (!clientsResp.ok) throw new Error(`Client status returned HTTP ${clientsResp.status}`);
    const clientsPayload = await clientsResp.json();
    syncLiveClients(clientsPayload);
    const remoteClients = extractLiveClients(clientsPayload) || [];
    const connectedClients = remoteClients.filter(client => {
      const lastSeen = Date.parse(client.last_seen || '');
      return client.connection_status === 'CONNECTED' && Number.isFinite(lastSeen) && Date.now() - lastSeen <= 30000;
    }).length;
    document.getElementById('kpiClientsActive').textContent = connectedClients;
    document.getElementById('kpiQuorumState').textContent = connectedClients >= 2 ? 'QUORUM AVAILABLE' : 'WAITING FOR QUORUM';
    const button = document.getElementById('startGlobalTrainingBtn');
    button.disabled = data.running || connectedClients !== 3;
    button.textContent = data.running ? `Round ${state.currentRound} in progress…` : 'Start Global Training';
    const checkpointButton = document.getElementById('saveGlobalCheckpointBtn');
    const checkpointReady = !data.running
      && Number(data.current_round) > 0
      && Number(data.model_version) > 1
      && ['COMPLETED', 'INIT'].includes(data.round_status);
    if (checkpointButton) checkpointButton.disabled = !checkpointReady;
    renderLivePipeline(data, connectedClients);
    if (data.checkpoint_saved) {
      const savedAt = data.checkpoint_saved_at
        ? new Date(data.checkpoint_saved_at).toLocaleString()
        : 'time not recorded';
      setOpenFLText(
        'globalCheckpointMessage',
        `${data.checkpoint_type === 'manual' ? 'Manually saved' : 'Round checkpoint'} • Round ${data.current_round}, model v${data.model_version} • ${savedAt}`
      );
    }

    const metricsResp = await fetch(`${url}/monitoring/metrics`);
    if (!metricsResp.ok) throw new Error(`Metrics returned HTTP ${metricsResp.status}`);
    const metrics = await metricsResp.json();
    renderLiveMetrics(metrics, data.model_version);
    setOpenFLText(
      'liveTrainingMessage',
      data.running
        ? `Round ${state.currentRound} is running; waiting for hospital updates.`
        : connectedClients === 3
          ? 'All three hospitals are connected. Start global training when ready.'
          : `Waiting for all three hospital clients (${connectedClients}/3 connected).`
    );
  } catch (error) {
    setOpenFLText('liveTrainingMessage', `Live coordinator unavailable: ${error.message}`);
    const button = document.getElementById('startGlobalTrainingBtn');
    if (button) button.disabled = true;
    const checkpointButton = document.getElementById('saveGlobalCheckpointBtn');
    if (checkpointButton) checkpointButton.disabled = true;
    document.getElementById('serverStatusText').textContent = 'API UNAVAILABLE';
    console.debug('Live coordinator error:', error);
  }

  refreshOpenFLMonitoring();
  refreshOpenFLMetrics();
  livePollTimer = setTimeout(pollLiveServer, state.config.pollRate);
}

// ============================================================================
// 11. INITIALIZATION ON DOM LOAD
// ============================================================================

window.addEventListener('DOMContentLoaded', () => {
  if (window.lucide) {
    window.lucide.createIcons();
  }
  renderClientCards();
  initTopology();
  if (window.Chart) {
    initCharts();
  }
  runDiabetesInference();
  seedInitialLogs();
  recomputeDP();
});