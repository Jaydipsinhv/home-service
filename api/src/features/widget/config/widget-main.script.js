/**
 * Widget Main Script
 * The main voice widget JavaScript bundle
 */

/**
 * Generate the main widget script
 * @returns {string} - Widget JavaScript code
 */
export function getWidgetScript() {
  return `
window.VoiceWidget = (function() {
  var config = null;
  var baseUrl = null;
  var publicKey = null;
  var state = 'idle';
  var ws = null;
  var audioContext = null;
  var mediaStream = null;
  var workletNode = null;
  var playbackContext = null;
  var isAiSpeaking = false;
  var nextPlayTime = 0;

  var container = null;
  var button = null;
  var panel = null;

  function init(options) {
    publicKey = options.key;
    baseUrl = options.baseUrl;
    config = options.config;
    createUI();
  }

  function createUI() {
    container = document.getElementById('voice-widget-container');
    if (!container) return;

    var shadow = container.attachShadow({ mode: 'open' });

    var style = document.createElement('style');
    style.textContent = getStyles();
    shadow.appendChild(style);

    button = document.createElement('button');
    button.className = 'vw-button';
    button.innerHTML = getButtonIcon();
    button.onclick = togglePanel;

    var pos = config.button_position || 'bottom-right';
    if (pos === 'bottom-left') {
      button.style.left = '24px';
      button.style.right = 'auto';
    }

    shadow.appendChild(button);

    panel = document.createElement('div');
    panel.className = 'vw-panel vw-hidden';
    panel.innerHTML = getPanelHTML();

    if (pos === 'bottom-left') {
      panel.style.left = '24px';
      panel.style.right = 'auto';
    }

    shadow.appendChild(panel);
  }

  function getStyles() {
    var primaryColor = config.button_color || '#6366F1';
    var primaryRgb = hexToRgb(primaryColor);

    return \`
      * {
        box-sizing: border-box;
      }

      @keyframes vw-pulse {
        0%, 100% { transform: scale(1); opacity: 1; }
        50% { transform: scale(1.05); opacity: 0.8; }
      }

      @keyframes vw-ripple {
        0% { transform: scale(0.8); opacity: 1; }
        100% { transform: scale(2.5); opacity: 0; }
      }

      @keyframes vw-wave {
        0%, 100% { transform: scaleY(0.5); }
        50% { transform: scaleY(1); }
      }

      @keyframes vw-float {
        0%, 100% { transform: translateY(0); }
        50% { transform: translateY(-3px); }
      }

      @keyframes vw-spin {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
      }

      .vw-button {
        position: fixed;
        bottom: 24px;
        right: 24px;
        width: 64px;
        height: 64px;
        border-radius: 20px;
        border: none;
        cursor: pointer;
        background: linear-gradient(135deg, \${primaryColor} 0%, \${adjustColor(primaryColor, -30)} 100%);
        box-shadow:
          0 4px 24px rgba(\${primaryRgb}, 0.4),
          0 0 0 1px rgba(255,255,255,0.1) inset;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
        z-index: 999999;
        overflow: hidden;
      }

      .vw-button::before {
        content: '';
        position: absolute;
        inset: 0;
        background: linear-gradient(135deg, rgba(255,255,255,0.2) 0%, transparent 50%);
        border-radius: 20px;
      }

      .vw-button:hover {
        transform: translateY(-2px) scale(1.02);
        box-shadow:
          0 8px 32px rgba(\${primaryRgb}, 0.5),
          0 0 0 1px rgba(255,255,255,0.2) inset;
      }

      .vw-button:active {
        transform: translateY(0) scale(0.98);
      }

      .vw-button svg {
        width: 28px;
        height: 28px;
        fill: white;
        position: relative;
        z-index: 1;
        filter: drop-shadow(0 2px 4px rgba(0,0,0,0.2));
      }

      .vw-panel {
        position: fixed;
        bottom: 104px;
        right: 24px;
        width: 340px;
        background: rgba(255, 255, 255, 0.85);
        backdrop-filter: blur(20px);
        -webkit-backdrop-filter: blur(20px);
        border-radius: 24px;
        box-shadow:
          0 24px 48px rgba(0,0,0,0.15),
          0 0 0 1px rgba(255,255,255,0.5) inset,
          0 -1px 0 rgba(0,0,0,0.05) inset;
        z-index: 999998;
        overflow: hidden;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Inter', sans-serif;
        transform-origin: bottom right;
        animation: vw-panel-in 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
      }

      @keyframes vw-panel-in {
        from {
          opacity: 0;
          transform: scale(0.9) translateY(10px);
        }
        to {
          opacity: 1;
          transform: scale(1) translateY(0);
        }
      }

      .vw-hidden {
        display: none !important;
      }

      .vw-header {
        padding: 20px 24px;
        background: linear-gradient(135deg, \${primaryColor} 0%, \${adjustColor(primaryColor, -30)} 100%);
        position: relative;
        overflow: hidden;
      }

      .vw-header::before {
        content: '';
        position: absolute;
        top: -50%;
        left: -50%;
        width: 200%;
        height: 200%;
        background: radial-gradient(circle, rgba(255,255,255,0.1) 0%, transparent 60%);
        animation: vw-float 6s ease-in-out infinite;
      }

      .vw-header-content {
        position: relative;
        z-index: 1;
      }

      .vw-header h3 {
        margin: 0;
        font-size: 20px;
        font-weight: 700;
        color: white;
        letter-spacing: -0.3px;
        text-shadow: 0 1px 2px rgba(0,0,0,0.1);
      }

      .vw-header p {
        margin: 6px 0 0;
        font-size: 14px;
        color: rgba(255,255,255,0.85);
        font-weight: 400;
      }

      .vw-close {
        position: absolute;
        top: 16px;
        right: 16px;
        width: 32px;
        height: 32px;
        background: rgba(255,255,255,0.15);
        backdrop-filter: blur(8px);
        border: 1px solid rgba(255,255,255,0.2);
        border-radius: 10px;
        color: white;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: all 0.2s ease;
        z-index: 2;
      }

      .vw-close:hover {
        background: rgba(255,255,255,0.25);
        transform: scale(1.05);
      }

      .vw-close svg {
        width: 16px;
        height: 16px;
      }

      .vw-body {
        padding: 28px 24px 32px;
        text-align: center;
        background: linear-gradient(180deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.5) 100%);
      }

      .vw-status {
        font-size: 15px;
        font-weight: 500;
        color: #64748B;
        margin-bottom: 24px;
        letter-spacing: -0.2px;
      }

      .vw-duration {
        font-size: 36px;
        font-weight: 700;
        color: #1E293B;
        margin-bottom: 8px;
        letter-spacing: -1px;
        font-variant-numeric: tabular-nums;
      }

      .vw-call-btn {
        width: 88px;
        height: 88px;
        border-radius: 28px;
        border: none;
        background: linear-gradient(135deg, \${primaryColor} 0%, \${adjustColor(primaryColor, -30)} 100%);
        color: white;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        margin: 0 auto;
        transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
        position: relative;
        box-shadow:
          0 8px 24px rgba(\${primaryRgb}, 0.35),
          0 0 0 1px rgba(255,255,255,0.1) inset;
      }

      .vw-call-btn::before {
        content: '';
        position: absolute;
        inset: 0;
        background: linear-gradient(135deg, rgba(255,255,255,0.25) 0%, transparent 50%);
        border-radius: 28px;
      }

      .vw-call-btn:hover:not(:disabled) {
        transform: translateY(-2px) scale(1.02);
        box-shadow:
          0 12px 32px rgba(\${primaryRgb}, 0.45),
          0 0 0 1px rgba(255,255,255,0.2) inset;
      }

      .vw-call-btn:active:not(:disabled) {
        transform: translateY(0) scale(0.98);
      }

      .vw-call-btn:disabled {
        opacity: 0.7;
        cursor: not-allowed;
        transform: none;
      }

      .vw-call-btn.vw-end {
        background: linear-gradient(135deg, #EF4444 0%, #DC2626 100%);
        box-shadow:
          0 8px 24px rgba(239, 68, 68, 0.35),
          0 0 0 1px rgba(255,255,255,0.1) inset;
      }

      .vw-call-btn.vw-end:hover:not(:disabled) {
        box-shadow:
          0 12px 32px rgba(239, 68, 68, 0.45),
          0 0 0 1px rgba(255,255,255,0.2) inset;
      }

      .vw-call-btn.vw-connecting {
        animation: vw-pulse 1.5s ease-in-out infinite;
      }

      .vw-call-btn svg {
        width: 36px;
        height: 36px;
        fill: currentColor;
        position: relative;
        z-index: 1;
        filter: drop-shadow(0 2px 4px rgba(0,0,0,0.2));
      }

      .vw-ripple {
        position: absolute;
        width: 100%;
        height: 100%;
        border-radius: 28px;
        border: 2px solid \${primaryColor};
        animation: vw-ripple 1.5s cubic-bezier(0, 0.5, 0.5, 1) infinite;
        opacity: 0;
      }

      .vw-ripple:nth-child(2) { animation-delay: 0.5s; }
      .vw-ripple:nth-child(3) { animation-delay: 1s; }

      .vw-indicator {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 10px;
        margin-top: 20px;
        padding: 10px 18px;
        border-radius: 14px;
        font-size: 14px;
        font-weight: 600;
        letter-spacing: -0.2px;
        backdrop-filter: blur(8px);
        transition: all 0.3s ease;
      }

      .vw-indicator.vw-ai {
        background: rgba(\${primaryRgb}, 0.12);
        color: \${primaryColor};
        border: 1px solid rgba(\${primaryRgb}, 0.2);
      }

      .vw-indicator.vw-user {
        background: rgba(34, 197, 94, 0.12);
        color: #16A34A;
        border: 1px solid rgba(34, 197, 94, 0.2);
      }

      .vw-waves {
        display: flex;
        align-items: center;
        gap: 3px;
        height: 20px;
      }

      .vw-wave {
        width: 4px;
        height: 20px;
        background: currentColor;
        border-radius: 2px;
        animation: vw-wave 0.8s ease-in-out infinite;
      }

      .vw-wave:nth-child(1) { animation-delay: 0s; height: 12px; }
      .vw-wave:nth-child(2) { animation-delay: 0.1s; height: 20px; }
      .vw-wave:nth-child(3) { animation-delay: 0.2s; height: 16px; }
      .vw-wave:nth-child(4) { animation-delay: 0.3s; height: 20px; }
      .vw-wave:nth-child(5) { animation-delay: 0.4s; height: 12px; }

      .vw-mic-icon {
        width: 18px;
        height: 18px;
        fill: currentColor;
      }

      .vw-spinner {
        width: 20px;
        height: 20px;
        border: 2px solid currentColor;
        border-top-color: transparent;
        border-radius: 50%;
        animation: vw-spin 0.8s linear infinite;
      }
      
      .vw-retry-btn {
        background: rgba(\${primaryRgb}, 0.9);
        color: white;
        border: none;
        padding: 10px 20px;
        border-radius: 8px;
        cursor: pointer;
        font-size: 14px;
        font-weight: 500;
        margin-top: 12px;
        transition: background 0.2s ease;
      }
      
      .vw-retry-btn:hover {
        background: rgba(\${primaryRgb}, 1);
      }
    \`;
  }

  function hexToRgb(hex) {
    var result = /^#?([a-f\\d]{2})([a-f\\d]{2})([a-f\\d]{2})$/i.exec(hex);
    return result
      ? parseInt(result[1], 16) + ',' + parseInt(result[2], 16) + ',' + parseInt(result[3], 16)
      : '99,102,241';
  }

  function adjustColor(hex, amount) {
    var num = parseInt(hex.replace('#', ''), 16);
    var r = Math.max(0, Math.min(255, (num >> 16) + amount));
    var g = Math.max(0, Math.min(255, ((num >> 8) & 0x00FF) + amount));
    var b = Math.max(0, Math.min(255, (num & 0x0000FF) + amount));
    return '#' + (0x1000000 + r * 0x10000 + g * 0x100 + b).toString(16).slice(1);
  }

  function getButtonIcon() {
    var icon = config.button_icon || 'phone';
    if (icon === 'headset') {
      return '<svg viewBox="0 0 24 24"><path d="M12 1c-4.97 0-9 4.03-9 9v7c0 1.66 1.34 3 3 3h3v-8H5v-2c0-3.87 3.13-7 7-7s7 3.13 7 7v2h-4v8h3c1.66 0 3-1.34 3-3v-7c0-4.97-4.03-9-9-9z"/></svg>';
    } else if (icon === 'mic') {
      return '<svg viewBox="0 0 24 24"><path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm-1 1.93c-3.94-.49-7-3.85-7-7.93h2c0 2.76 2.24 5 5 5s5-2.24 5-5h2c0 4.08-3.06 7.44-7 7.93V22h-2v-6.07z"/></svg>';
    }
    return '<svg viewBox="0 0 24 24"><path d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z"/></svg>';
  }

  function getPanelHTML() {
    return \`
      <div class="vw-header">
        <button class="vw-close" onclick="VoiceWidget.closePanel()">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round">
            <path d="M18 6L6 18M6 6l12 12"/>
          </svg>
        </button>
        <div class="vw-header-content">
          <h3>\${config.widget_title || 'Talk to us'}</h3>
          \${config.widget_subtitle ? '<p>' + config.widget_subtitle + '</p>' : ''}
        </div>
      </div>
      <div class="vw-body">
        <div class="vw-status" id="vw-status">Tap to start a conversation</div>
        <div class="vw-duration vw-hidden" id="vw-duration">0:00</div>
        <button class="vw-call-btn" id="vw-call-btn" onclick="VoiceWidget.toggleCall()">
          <svg viewBox="0 0 24 24"><path d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z"/></svg>
        </button>
        <div class="vw-indicator vw-hidden" id="vw-indicator"></div>
      </div>
    \`;
  }

  function togglePanel() {
    if (panel.classList.contains('vw-hidden')) {
      panel.classList.remove('vw-hidden');
    } else {
      panel.classList.add('vw-hidden');
    }
  }

  function closePanel() {
    panel.classList.add('vw-hidden');
  }

  function toggleCall() {
    if (state === 'idle' || state === 'ended' || state === 'error') {
      startCall();
    } else if (state === 'connected') {
      endCall();
    }
  }

  async function startCall() {
    try {
      updateState('connecting');

      mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          sampleRate: 24000,
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });

      var response = await fetch(baseUrl + '/widget/session/' + publicKey, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      var session = await response.json();

      if (session.error) {
        throw new Error(session.error);
      }

      audioContext = new AudioContext({ sampleRate: 24000 });
      await audioContext.audioWorklet.addModule(baseUrl + '/widget/audio-processor.js');

      var source = audioContext.createMediaStreamSource(mediaStream);
      workletNode = new AudioWorkletNode(audioContext, 'pcm-processor');
      source.connect(workletNode);

      ws = new WebSocket(session.wsUrl);

      ws.onopen = function() {
        ws.send(JSON.stringify({ type: 'session.start', sessionId: session.sessionId }));
      };

      ws.onmessage = function(event) {
        handleMessage(JSON.parse(event.data));
      };

      ws.onerror = function() {
        updateState('error');
        cleanup();
      };

      ws.onclose = function() {
        if (state !== 'ended' && state !== 'error') {
          updateState('ended');
        }
        cleanup();
      };

      workletNode.port.onmessage = function(event) {
        if (event.data.type === 'audio' && ws && ws.readyState === WebSocket.OPEN && !isAiSpeaking) {
          var base64 = arrayBufferToBase64(event.data.buffer);
          ws.send(JSON.stringify({ type: 'audio.data', audio: base64 }));
        }
      };

    } catch (error) {
      updateState('error');
      cleanup();
    }
  }

  var pendingMarks = [];

  function handleMessage(message) {
    switch (message.type) {
      case 'session.ready':
        updateState('connected');
        startDurationTimer();
        break;
      case 'audio.data':
        if (message.audio) {
          playAudio(message.audio, message.sampleRate || 24000);
        }
        break;
      case 'mark':
        if (message.name) {
          pendingMarks.push(message.name);
        }
        break;
      case 'session.ended':
        updateState('ended');
        cleanup();
        break;
      case 'call.ending':
        updateState('ending');
        break;
      case 'error':
        updateState('error');
        cleanup();
        break;
      case 'status':
        // Handle status updates (e.g., 'connecting' during retries)
        if (message.status === 'connecting') {
          updateState('connecting');
        }
        break;
      case 'connection_issue':
        // Handle connection issues gracefully - show friendly message
        updateState('connection_issue');
        showConnectionIssueMessage(message.message, message.canRetry);
        break;
    }
  }
  
  function showConnectionIssueMessage(message, canRetry) {
    if (!panel) return;
    
    var shadow = container.shadowRoot;
    var statusEl = shadow.querySelector('.vw-status');
    var substatusEl = shadow.querySelector('.vw-substatus');
    
    if (statusEl) {
      statusEl.textContent = 'Connection Issue';
    }
    if (substatusEl) {
      substatusEl.textContent = message || 'Please try again in a moment.';
    }
    
    // Show retry button if available
    if (canRetry) {
      var actionsEl = shadow.querySelector('.vw-actions');
      if (actionsEl) {
        actionsEl.innerHTML = '<button class="vw-retry-btn" onclick="VoiceWidget.retryConnection()">Try Again</button>';
      }
    }
  }
  
  function retryConnection() {
    // Close current connection and reset everything
    cleanup();
    
    // Reset timer display immediately
    var shadow = container.shadowRoot;
    var durationEl = shadow.querySelector('#vw-duration');
    if (durationEl) {
      durationEl.textContent = '0:00';
      durationEl.classList.add('vw-hidden');
    }
    
    // Clear any retry button
    var actionsEl = shadow.querySelector('.vw-actions');
    if (actionsEl) {
      actionsEl.innerHTML = '';
    }
    
    // Reset state to idle
    updateState('idle');
    
    // Give a short delay then show ready state
    setTimeout(function() {
      if (container && container.shadowRoot) {
        var statusEl = container.shadowRoot.querySelector('#vw-status');
        if (statusEl) statusEl.textContent = 'Tap to start a conversation';
      }
    }, 300);
  }

  function sendPendingMarks() {
    while (pendingMarks.length > 0) {
      var markName = pendingMarks.shift();
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'mark', name: markName }));
      }
    }
  }

  var currentSampleRate = 24000;

  function playAudio(base64Audio, sampleRate) {
    if (sampleRate && sampleRate !== currentSampleRate) {
      currentSampleRate = sampleRate;
      if (playbackContext && playbackContext.state !== 'closed') {
        playbackContext.close();
      }
      playbackContext = null;
    }

    if (!playbackContext || playbackContext.state === 'closed') {
      playbackContext = new AudioContext({ sampleRate: currentSampleRate });
    }

    var audioData = base64ToArrayBuffer(base64Audio);
    var pcm16 = new Int16Array(audioData);
    var float32 = new Float32Array(pcm16.length);

    var maxAmplitude = 0;
    for (var i = 0; i < pcm16.length; i++) {
      float32[i] = pcm16[i] / (pcm16[i] < 0 ? 0x8000 : 0x7FFF);
      var amp = Math.abs(pcm16[i]);
      if (amp > maxAmplitude) maxAmplitude = amp;
    }

    if (maxAmplitude < 100) {
      if (nextPlayTime <= playbackContext.currentTime + 0.01) {
        isAiSpeaking = false;
        updateIndicator(false);
      }
      return;
    }

    isAiSpeaking = true;
    updateIndicator(true);

    var audioBuffer = playbackContext.createBuffer(1, float32.length, currentSampleRate);
    audioBuffer.getChannelData(0).set(float32);

    var source = playbackContext.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(playbackContext.destination);

    var startTime = Math.max(nextPlayTime, playbackContext.currentTime);
    nextPlayTime = startTime + audioBuffer.duration;

    source.onended = function() {
      if (nextPlayTime <= playbackContext.currentTime + 0.01) {
        isAiSpeaking = false;
        updateIndicator(false);
        sendPendingMarks();
      }
    };

    source.start(startTime);
  }

  function endCall() {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'session.end' }));
    }
    updateState('ended');
    cleanup();
  }

  function cleanup() {
    stopDurationTimer();

    if (mediaStream) {
      mediaStream.getTracks().forEach(function(track) { track.stop(); });
      mediaStream = null;
    }

    if (ws) {
      ws.close();
      ws = null;
    }

    if (audioContext && audioContext.state !== 'closed') {
      audioContext.close();
      audioContext = null;
    }

    if (playbackContext && playbackContext.state !== 'closed') {
      playbackContext.close();
      playbackContext = null;
    }

    if (workletNode) {
      workletNode.disconnect();
      workletNode = null;
    }

    isAiSpeaking = false;
    nextPlayTime = 0;
    pendingMarks = [];
    currentSampleRate = 24000;
  }

  var durationInterval = null;
  var durationSeconds = 0;

  function startDurationTimer() {
    durationSeconds = 0;
    durationInterval = setInterval(function() {
      durationSeconds++;
      updateDuration();
    }, 1000);
  }

  function stopDurationTimer() {
    if (durationInterval) {
      clearInterval(durationInterval);
      durationInterval = null;
    }
    durationSeconds = 0;
  }

  function updateDuration() {
    var durationEl = container.shadowRoot.getElementById('vw-duration');
    if (durationEl) {
      var mins = Math.floor(durationSeconds / 60);
      var secs = durationSeconds % 60;
      durationEl.textContent = mins + ':' + (secs < 10 ? '0' : '') + secs;
    }
  }

  function updateState(newState) {
    state = newState;

    var statusEl = container.shadowRoot.getElementById('vw-status');
    var durationEl = container.shadowRoot.getElementById('vw-duration');
    var callBtn = container.shadowRoot.getElementById('vw-call-btn');
    var indicatorEl = container.shadowRoot.getElementById('vw-indicator');

    var statusText = {
      idle: 'Tap to start a conversation',
      connecting: 'Connecting...',
      connected: 'Call in progress',
      ending: 'Ending call...',
      ended: 'Call ended',
      error: 'Connection failed',
      connection_issue: 'Please try again'
    };

    if (statusEl) statusEl.textContent = statusText[state] || '';

    if (durationEl) {
      if (state === 'connected' || state === 'ending') {
        durationEl.classList.remove('vw-hidden');
      } else {
        durationEl.classList.add('vw-hidden');
      }
    }

    if (callBtn) {
      callBtn.classList.remove('vw-connecting');

      if (state === 'connecting') {
        callBtn.classList.add('vw-connecting');
        callBtn.innerHTML = '<div class="vw-spinner"></div>';
      } else if (state === 'connected' || state === 'ending') {
        callBtn.classList.add('vw-end');
        callBtn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08c-.18-.17-.29-.42-.29-.7 0-.28.11-.53.29-.71C3.34 8.78 7.46 7 12 7s8.66 1.78 11.71 4.67c.18.18.29.43.29.71 0 .28-.11.53-.29.71l-2.48 2.48c-.18.18-.43.29-.71.29-.27 0-.52-.11-.7-.28-.79-.74-1.69-1.36-2.67-1.85-.33-.16-.56-.5-.56-.9v-3.1C15.15 9.25 13.6 9 12 9z"/></svg>';
      } else {
        callBtn.classList.remove('vw-end');
        callBtn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z"/></svg>';
      }
      callBtn.disabled = state === 'connecting' || state === 'ending';
    }

    if (indicatorEl) {
      if (state === 'connected' || state === 'ending') {
        indicatorEl.classList.remove('vw-hidden');
        if (state === 'ending') {
          indicatorEl.className = 'vw-indicator vw-ai';
          indicatorEl.innerHTML = '<div class="vw-spinner"></div><span>Ending...</span>';
        } else {
          updateIndicator(false);
        }
      } else {
        indicatorEl.className = 'vw-indicator vw-hidden';
        indicatorEl.innerHTML = '';
      }
    }
  }

  function updateIndicator(aiSpeaking) {
    var indicatorEl = container.shadowRoot.getElementById('vw-indicator');
    if (!indicatorEl || state !== 'connected') return;

    if (aiSpeaking) {
      indicatorEl.className = 'vw-indicator vw-ai';
      indicatorEl.innerHTML = '<div class="vw-waves"><span class="vw-wave"></span><span class="vw-wave"></span><span class="vw-wave"></span><span class="vw-wave"></span><span class="vw-wave"></span></div><span>AI speaking</span>';
    } else {
      indicatorEl.className = 'vw-indicator vw-user';
      indicatorEl.innerHTML = '<svg class="vw-mic-icon" viewBox="0 0 24 24"><path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z"/><path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z"/></svg><span>Listening...</span>';
    }
  }

  function arrayBufferToBase64(buffer) {
    var bytes = new Uint8Array(buffer);
    var binary = '';
    for (var i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }

  function base64ToArrayBuffer(base64) {
    var binary = atob(base64);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  }

  return {
    init: init,
    togglePanel: togglePanel,
    closePanel: closePanel,
    toggleCall: toggleCall,
    retryConnection: retryConnection
  };
})();
`.trim();
}
