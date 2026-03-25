/**
 * Test Console HTML
 * Serves a standalone voice agent test page at /test
 * Used for local development and demo testing only.
 */

export function getTestPageHtml(apiHost: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Loqua Voice Agent - Test Call</title>
  <style>
    :root {
      --bg: #0f1117;
      --surface: #1a1d27;
      --surface2: #232733;
      --border: #2e3345;
      --text: #e4e6ef;
      --text-dim: #8b8fa3;
      --accent: #6366f1;
      --green: #22c55e;
      --red: #ef4444;
      --yellow: #eab308;
      --orange: #f97316;
    }
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
      background: var(--bg);
      color: var(--text);
      height: 100vh;
      display: flex;
      flex-direction: column;
    }

    /* Header */
    .header {
      padding: 12px 24px;
      border-bottom: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-shrink: 0;
    }
    .header-left { display: flex; align-items: center; gap: 12px; }
    .header h1 { font-size: 16px; font-weight: 600; }
    .badge {
      font-size: 10px;
      padding: 2px 8px;
      border-radius: 10px;
      background: var(--surface2);
      color: var(--text-dim);
      border: 1px solid var(--border);
    }
    .header-right { display: flex; align-items: center; gap: 12px; }
    .debug-toggle {
      font-size: 11px;
      color: var(--text-dim);
      cursor: pointer;
      padding: 4px 10px;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: transparent;
      transition: all 0.2s;
    }
    .debug-toggle:hover { border-color: var(--accent); color: var(--text); }
    .debug-toggle.active { border-color: var(--accent); color: var(--accent); background: rgba(99,102,241,0.1); }

    /* Main Layout */
    .main { display: flex; flex: 1; overflow: hidden; }

    /* Conversation Panel */
    .conversation {
      flex: 1;
      display: flex;
      flex-direction: column;
      max-width: 720px;
      margin: 0 auto;
      width: 100%;
    }

    /* Messages */
    .messages {
      flex: 1;
      overflow-y: auto;
      padding: 24px 24px 12px;
      scroll-behavior: smooth;
    }
    .msg {
      margin-bottom: 16px;
      display: flex;
      flex-direction: column;
      animation: fadeIn 0.2s ease;
    }
    @keyframes fadeIn { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }
    .msg.ai { align-items: flex-start; }
    .msg.user { align-items: flex-end; }
    .msg-speaker {
      font-size: 10px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      margin-bottom: 4px;
      padding: 0 4px;
    }
    .msg.ai .msg-speaker { color: var(--green); }
    .msg.user .msg-speaker { color: var(--accent); }
    .msg-bubble {
      padding: 10px 16px;
      border-radius: 16px;
      font-size: 14px;
      line-height: 1.5;
      max-width: 85%;
      word-wrap: break-word;
    }
    .msg.ai .msg-bubble {
      background: var(--surface2);
      border-bottom-left-radius: 4px;
    }
    .msg.user .msg-bubble {
      background: var(--accent);
      color: #fff;
      border-bottom-right-radius: 4px;
    }
    .msg-time {
      font-size: 10px;
      color: var(--text-dim);
      margin-top: 3px;
      padding: 0 4px;
    }
    .msg-system {
      text-align: center;
      font-size: 12px;
      color: var(--text-dim);
      padding: 8px 0;
      font-style: italic;
    }

    /* Bottom Bar */
    .bottom-bar {
      padding: 16px 24px;
      border-top: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 20px;
      flex-shrink: 0;
      background: var(--surface);
    }

    /* Call Button */
    .call-btn {
      width: 56px;
      height: 56px;
      border: none;
      border-radius: 50%;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: all 0.2s;
    }
    .call-btn.start { background: var(--green); }
    .call-btn.start:hover { background: #16a34a; transform: scale(1.05); }
    .call-btn.end { background: var(--red); }
    .call-btn.end:hover { background: #dc2626; transform: scale(1.05); }
    .call-btn:disabled { opacity: 0.4; cursor: not-allowed; transform: none; }
    .call-btn svg { color: #fff; }

    /* Status */
    .status-area {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      min-width: 140px;
    }
    .status-row {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 13px;
    }
    .dot {
      width: 8px; height: 8px;
      border-radius: 50%;
      background: var(--text-dim);
    }
    .dot.idle { background: var(--text-dim); }
    .dot.connecting { background: var(--yellow); animation: pulse 1s infinite; }
    .dot.connected { background: var(--green); }
    .dot.speaking { background: var(--orange); animation: pulse 0.5s infinite; }
    .dot.error { background: var(--red); }
    @keyframes pulse { 0%,100% { opacity:1; } 50% { opacity:0.3; } }

    .timer {
      font-family: 'SF Mono', monospace;
      font-size: 22px;
      font-weight: 300;
      color: var(--text-dim);
    }
    .timer.active { color: var(--text); }

    /* Audio Levels */
    .levels {
      display: flex;
      gap: 10px;
      align-items: center;
    }
    .level-item { display: flex; align-items: center; gap: 5px; }
    .level-label { font-size: 10px; color: var(--text-dim); }
    .level-track { width: 60px; height: 3px; border-radius: 2px; background: var(--surface2); overflow: hidden; }
    .level-fill { height: 100%; border-radius: 2px; transition: width 0.1s; width: 0%; }
    .level-fill.mic { background: var(--green); }
    .level-fill.ai { background: var(--accent); }

    /* Debug Panel (hidden by default) */
    .debug-panel {
      width: 0;
      overflow: hidden;
      border-left: 1px solid var(--border);
      transition: width 0.3s;
      flex-shrink: 0;
    }
    .debug-panel.open { width: 380px; }
    .debug-inner {
      width: 380px;
      height: 100%;
      display: flex;
      flex-direction: column;
    }
    .debug-title {
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      color: var(--text-dim);
      padding: 12px 16px;
      border-bottom: 1px solid var(--border);
    }
    .debug-log {
      flex: 1;
      overflow-y: auto;
      padding: 8px 12px;
      font-family: 'SF Mono', monospace;
      font-size: 11px;
    }
    .debug-entry { padding: 3px 0; color: var(--text-dim); word-break: break-all; }
    .debug-entry.err { color: var(--red); }
    .debug-entry .dt { color: #555; margin-right: 6px; }

    /* Config (collapsed under header) */
    .config-bar {
      padding: 8px 24px;
      border-bottom: 1px solid var(--border);
      display: flex;
      align-items: center;
      gap: 12px;
      flex-shrink: 0;
      background: var(--surface);
    }
    .config-bar label { font-size: 11px; color: var(--text-dim); }
    .config-bar input {
      background: var(--surface2);
      border: 1px solid var(--border);
      border-radius: 4px;
      padding: 4px 8px;
      color: var(--text);
      font-size: 12px;
      outline: none;
      width: 200px;
    }
    .config-bar input:focus { border-color: var(--accent); }
  </style>
</head>
<body>

<div class="header">
  <div class="header-left">
    <h1>Loqua Voice Agent</h1>
    <span class="badge">Demo</span>
  </div>
  <div class="header-right">
    <button class="debug-toggle" id="debugToggle" onclick="toggleDebug()">Debug Log</button>
  </div>
</div>

<div class="config-bar">
  <label>Server</label>
  <input type="text" id="apiUrl" value="${apiHost}">
  <label>Key</label>
  <input type="text" id="publicKey" value="pk_acme_web_test" style="width:150px">
</div>

<div class="main">
  <div class="conversation">
    <div class="messages" id="messages">
      <div class="msg-system">Press the call button to start a conversation</div>
    </div>
  </div>
  <div class="debug-panel" id="debugPanel">
    <div class="debug-inner">
      <div class="debug-title">Debug Log</div>
      <div class="debug-log" id="debugLog"></div>
    </div>
  </div>
</div>

<div class="bottom-bar">
  <div class="levels">
    <div class="level-item">
      <span class="level-label">MIC</span>
      <div class="level-track"><div class="level-fill mic" id="micLevel"></div></div>
    </div>
    <div class="level-item">
      <span class="level-label">AI</span>
      <div class="level-track"><div class="level-fill ai" id="aiLevel"></div></div>
    </div>
  </div>

  <div class="status-area">
    <div class="timer" id="timer">00:00</div>
    <div class="status-row">
      <div class="dot" id="statusDot"></div>
      <span id="statusText" style="font-size:12px">Ready</span>
    </div>
  </div>

  <button class="call-btn start" id="callBtn" onclick="toggleCall()">
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72c.127.96.361 1.903.7 2.81a2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0122 16.92z"/></svg>
  </button>
</div>

<script>
var state = 'idle';
var ws = null;
var sessionId = null;
var audioContext = null;
var micStream = null;
var micSource = null;
var pcmWorker = null;
var timerInterval = null;
var callStartTime = null;
var audioChunksSent = 0;
var audioChunksRecv = 0;
var isAiSpeaking = false;
var nextPlayTime = 0;
var pendingMarks = [];
var analyser = null;
var micAnalyser = null;
var levelInterval = null;

function $(id) { return document.getElementById(id); }

function formatTime() {
  return new Date().toLocaleTimeString('en-US', { hour12: false, hour:'2-digit', minute:'2-digit', second:'2-digit' });
}

function setStatus(s, text) {
  state = s;
  $('statusDot').className = 'dot ' + s;
  $('statusText').textContent = text;
  var btn = $('callBtn');
  if (s === 'idle' || s === 'ended' || s === 'error') {
    btn.className = 'call-btn start';
    btn.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72c.127.96.361 1.903.7 2.81a2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0122 16.92z"/></svg>';
    btn.disabled = false;
  } else if (s === 'connecting') {
    btn.disabled = true;
  } else if (s === 'connected' || s === 'speaking') {
    btn.className = 'call-btn end';
    btn.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
    btn.disabled = false;
  } else if (s === 'ending') {
    btn.disabled = true;
  }
}

function addMessage(role, text) {
  var container = $('messages');
  // Remove placeholder
  var placeholder = container.querySelector('.msg-system');
  if (placeholder && placeholder.textContent.indexOf('Press') >= 0) placeholder.remove();

  var msg = document.createElement('div');
  msg.className = 'msg ' + role;
  var time = formatTime();
  msg.innerHTML =
    '<div class="msg-speaker">' + (role === 'user' ? 'You' : 'Alex') + '</div>' +
    '<div class="msg-bubble">' + escapeHtml(text) + '</div>' +
    '<div class="msg-time">' + time + '</div>';
  container.appendChild(msg);
  container.scrollTop = container.scrollHeight;
}

function addSystemMessage(text) {
  var container = $('messages');
  var msg = document.createElement('div');
  msg.className = 'msg-system';
  msg.textContent = text;
  container.appendChild(msg);
  container.scrollTop = container.scrollHeight;
}

function escapeHtml(str) {
  var div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function debugLog(text) {
  var container = $('debugLog');
  if (!container) return;
  var entry = document.createElement('div');
  entry.className = 'debug-entry';
  var time = new Date().toLocaleTimeString('en-US', { hour12:false, hour:'2-digit', minute:'2-digit', second:'2-digit', fractionalSecondDigits:1 });
  entry.innerHTML = '<span class="dt">' + time + '</span>' + text;
  container.appendChild(entry);
  container.scrollTop = container.scrollHeight;
}

function toggleDebug() {
  var panel = $('debugPanel');
  var btn = $('debugToggle');
  if (panel.classList.contains('open')) {
    panel.classList.remove('open');
    btn.classList.remove('active');
  } else {
    panel.classList.add('open');
    btn.classList.add('active');
  }
}

function updateTimer() {
  if (!callStartTime) return;
  var elapsed = Math.floor((Date.now() - callStartTime) / 1000);
  var min = String(Math.floor(elapsed / 60)).padStart(2, '0');
  var sec = String(elapsed % 60).padStart(2, '0');
  $('timer').textContent = min + ':' + sec;
}

function arrayBufferToBase64(buffer) {
  var bytes = new Uint8Array(buffer);
  var binary = '';
  for (var i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function base64ToArrayBuffer(base64) {
  var binary = atob(base64);
  var bytes = new Uint8Array(binary.length);
  for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

function playAudioChunk(base64Audio, sampleRate) {
  if (!audioContext) return;
  var arrayBuffer = base64ToArrayBuffer(base64Audio);
  var int16 = new Int16Array(arrayBuffer);
  var float32 = new Float32Array(int16.length);
  for (var i = 0; i < int16.length; i++) float32[i] = int16[i] / 32768;

  var audioBuffer = audioContext.createBuffer(1, float32.length, sampleRate || 24000);
  audioBuffer.getChannelData(0).set(float32);
  var source = audioContext.createBufferSource();
  source.buffer = audioBuffer;

  if (analyser) {
    source.connect(analyser);
    analyser.connect(audioContext.destination);
  } else {
    source.connect(audioContext.destination);
  }

  var now = audioContext.currentTime;
  if (nextPlayTime < now) nextPlayTime = now;
  source.start(nextPlayTime);
  nextPlayTime += audioBuffer.duration;

  if (!isAiSpeaking) {
    isAiSpeaking = true;
    $('statusDot').className = 'dot speaking';
    $('statusText').textContent = 'AI Speaking';
  }

  source.onended = function() {
    if (audioContext && audioContext.currentTime >= nextPlayTime - 0.05) {
      isAiSpeaking = false;
      if (state === 'connected') {
        $('statusDot').className = 'dot connected';
        $('statusText').textContent = 'Listening';
      }
      for (var m = 0; m < pendingMarks.length; m++) {
        sendWs({ type: 'mark', name: pendingMarks[m] });
      }
      pendingMarks = [];
    }
  };
}

function sendWs(msg) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function handleWsMessage(event) {
  var msg;
  try { msg = JSON.parse(event.data); } catch(e) { return; }

  switch (msg.type) {
    case 'session.ready':
      setStatus('connected', 'Connected');
      $('timer').classList.add('active');
      callStartTime = Date.now();
      timerInterval = setInterval(updateTimer, 1000);
      addSystemMessage('Connected - listening...');
      debugLog('Session ready');
      break;
    case 'audio.data':
      audioChunksRecv++;
      playAudioChunk(msg.audio, msg.sampleRate);
      break;
    case 'mark':
      pendingMarks.push(msg.name);
      debugLog('Mark: ' + msg.name);
      break;
    case 'transcript':
      if (msg.role === 'user' && msg.text) {
        addMessage('user', msg.text);
        debugLog('User: ' + msg.text);
      } else if (msg.role === 'assistant' && msg.text) {
        addMessage('ai', msg.text);
        debugLog('AI: ' + msg.text);
      }
      break;
    case 'response.text':
    case 'ai.text':
      if (msg.text || msg.content) addMessage('ai', msg.text || msg.content);
      break;
    case 'user.transcript':
      if (msg.text || msg.transcript) addMessage('user', msg.text || msg.transcript);
      break;
    case 'call.ending':
      setStatus('ending', 'Ending...');
      addSystemMessage('Call ending...');
      break;
    case 'session.ended':
      setStatus('ended', 'Ended');
      addSystemMessage('Call ended');
      cleanup();
      break;
    case 'error':
      addSystemMessage('Error: ' + (msg.message || 'Unknown'));
      debugLog('ERROR: ' + (msg.code || '') + ' ' + (msg.message || ''));
      break;
    default:
      debugLog(msg.type + ': ' + JSON.stringify(msg).substring(0, 100));
  }
}

async function setupMicrophone() {
  try {
    micStream = await navigator.mediaDevices.getUserMedia({
      audio: { sampleRate: 24000, channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    });
    audioContext = new AudioContext({ sampleRate: 24000 });
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 256;
    micAnalyser = audioContext.createAnalyser();
    micAnalyser.fftSize = 256;
    micSource = audioContext.createMediaStreamSource(micStream);
    micSource.connect(micAnalyser);

    var processorCode = 'class PCMProcessor extends AudioWorkletProcessor {' +
      'constructor() { super(); this.buffer = new Float32Array(0); }' +
      'process(inputs, outputs, parameters) {' +
        'var input = inputs[0];' +
        'if (input.length > 0) {' +
          'var channelData = input[0];' +
          'var newBuffer = new Float32Array(this.buffer.length + channelData.length);' +
          'newBuffer.set(this.buffer);' +
          'newBuffer.set(channelData, this.buffer.length);' +
          'this.buffer = newBuffer;' +
          'var chunkSize = 480;' +
          'while (this.buffer.length >= chunkSize) {' +
            'var chunk = this.buffer.slice(0, chunkSize);' +
            'this.buffer = this.buffer.slice(chunkSize);' +
            'var pcm16 = new Int16Array(chunk.length);' +
            'for (var i = 0; i < chunk.length; i++) {' +
              'var s = Math.max(-1, Math.min(1, chunk[i]));' +
              'pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;' +
            '}' +
            'this.port.postMessage({ type: "audio", buffer: pcm16.buffer }, [pcm16.buffer]);' +
          '}' +
        '}' +
        'return true;' +
      '}' +
    '}' +
    'registerProcessor("pcm-processor", PCMProcessor);';

    var blob = new Blob([processorCode], { type: 'application/javascript' });
    var url = URL.createObjectURL(blob);
    await audioContext.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);

    pcmWorker = new AudioWorkletNode(audioContext, 'pcm-processor');
    micSource.connect(pcmWorker);

    pcmWorker.port.onmessage = function(e) {
      if (e.data.type === 'audio' && !isAiSpeaking && ws && ws.readyState === WebSocket.OPEN) {
        var base64 = arrayBufferToBase64(e.data.buffer);
        sendWs({ type: 'audio.data', audio: base64 });
        audioChunksSent++;
      }
    };

    var micData = new Uint8Array(micAnalyser.frequencyBinCount);
    var aiData = new Uint8Array(analyser.frequencyBinCount);
    levelInterval = setInterval(function() {
      micAnalyser.getByteFrequencyData(micData);
      var micSum = 0;
      for (var i = 0; i < micData.length; i++) micSum += micData[i];
      $('micLevel').style.width = Math.min(100, (micSum / micData.length) * 1.5) + '%';
      if (isAiSpeaking) {
        analyser.getByteFrequencyData(aiData);
        var aiSum = 0;
        for (var i = 0; i < aiData.length; i++) aiSum += aiData[i];
        $('aiLevel').style.width = Math.min(100, (aiSum / aiData.length) * 1.5) + '%';
      } else {
        $('aiLevel').style.width = '0%';
      }
    }, 50);

    return true;
  } catch (err) {
    addSystemMessage('Microphone error: ' + err.message);
    return false;
  }
}

async function startCall() {
  var apiUrl = $('apiUrl').value.replace(/\\/$/, '');
  var publicKey = $('publicKey').value;
  if (!publicKey) { addSystemMessage('Enter a public key'); return; }

  // Clear previous messages
  $('messages').innerHTML = '';
  setStatus('connecting', 'Connecting...');
  audioChunksSent = 0;
  audioChunksRecv = 0;
  addSystemMessage('Connecting...');

  var micOk = await setupMicrophone();
  if (!micOk) { setStatus('error', 'Mic denied'); return; }

  try {
    var res = await fetch(apiUrl + '/widget/session/' + publicKey, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    });
    if (!res.ok) {
      var errData = await res.json().catch(function() { return { error: res.statusText }; });
      throw new Error(errData.error || 'HTTP ' + res.status);
    }
    var data = await res.json();
    sessionId = data.sessionId;
    debugLog('Session: ' + sessionId);
    debugLog('WS: ' + data.wsUrl);

    ws = new WebSocket(data.wsUrl);
    ws.onopen = function() {
      sendWs({ type: 'session.start', sessionId: sessionId });
      debugLog('WS open, sent session.start');
    };
    ws.onmessage = handleWsMessage;
    ws.onerror = function() { debugLog('WS error'); };
    ws.onclose = function(e) {
      debugLog('WS closed (' + e.code + ')');
      if (state === 'connected' || state === 'connecting') {
        setStatus('error', 'Disconnected');
        addSystemMessage('Connection lost');
        cleanup();
      }
    };
  } catch (err) {
    addSystemMessage('Failed: ' + err.message);
    setStatus('error', 'Failed');
    cleanup();
  }
}

function endCall() {
  setStatus('ending', 'Ending...');
  sendWs({ type: 'session.end' });
  setTimeout(function() {
    if (state === 'ending') { setStatus('ended', 'Ended'); addSystemMessage('Call ended'); cleanup(); }
  }, 5000);
}

function toggleCall() {
  if (state === 'idle' || state === 'ended' || state === 'error') startCall();
  else if (state === 'connected') endCall();
}

function cleanup() {
  if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
  if (levelInterval) { clearInterval(levelInterval); levelInterval = null; }
  if (micStream) { micStream.getTracks().forEach(function(t) { t.stop(); }); micStream = null; }
  if (pcmWorker) { pcmWorker.disconnect(); pcmWorker = null; }
  if (micSource) { micSource.disconnect(); micSource = null; }
  if (audioContext) { audioContext.close().catch(function(){}); audioContext = null; }
  analyser = null; micAnalyser = null;
  if (ws) { ws.onclose = null; ws.close(); ws = null; }
  isAiSpeaking = false; nextPlayTime = 0; pendingMarks = []; callStartTime = null;
  $('micLevel').style.width = '0%';
  $('aiLevel').style.width = '0%';
  $('timer').classList.remove('active');
}

document.addEventListener('keydown', function(e) {
  if (e.code === 'Space' && e.target === document.body) { e.preventDefault(); toggleCall(); }
});
</script>
</body>
</html>`;
}
