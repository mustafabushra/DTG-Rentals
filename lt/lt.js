(() => {
  // lib/voiceTalk.ts
  function openMic() {
    const p = navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    const w = window;
    const AC = w.AudioContext || w.webkitAudioContext;
    let ac = null;
    try {
      ac = new AC();
      ac.resume?.();
    } catch {
    }
    return Promise.race([p, new Promise((_, rj) => setTimeout(() => rj(new Error("mic-timeout")), 8e3))]).then((stream) => {
      let an = null;
      try {
        const src = ac.createMediaStreamSource(stream);
        an = ac.createAnalyser();
        an.fftSize = 1024;
        src.connect(an);
      } catch {
      }
      return { stream, ac, an };
    });
  }

  // lib/geminiLive.ts
  var MODELS = ["gemini-3.8-live", "gemini-3.1-flash-live-preview", "gemini-4-live"];
  function startLive(key, system, mic, voice, h, greet) {
    const ac = mic.ac;
    let ws = null;
    let closed = false, ready = false, mi = 0;
    let nextT = 0;
    const sources = /* @__PURE__ */ new Set();
    let userT = "", modelT = "", turnOpen = false, speakingUntil = 0;
    const td = new TextDecoder();
    const src = ac.createMediaStreamSource(mic.stream);
    const proc = ac.createScriptProcessor(4096, 1, 1);
    const ratio = ac.sampleRate / 16e3;
    proc.onaudioprocess = (e) => {
      if (!ready || !ws || ws.readyState !== 1) return;
      if (ac.currentTime < speakingUntil + 0.25) return;
      const inp = e.inputBuffer.getChannelData(0);
      const n = Math.floor(inp.length / ratio);
      const out = new Int16Array(n);
      for (let i = 0; i < n; i++) {
        const v = inp[Math.floor(i * ratio)];
        out[i] = Math.max(-1, Math.min(1, v)) * 32767;
      }
      const b = new Uint8Array(out.buffer);
      let s = "";
      for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768));
      try {
        ws.send(JSON.stringify({ realtimeInput: { audio: { data: btoa(s), mimeType: "audio/pcm;rate=16000" } } }));
      } catch {
      }
    };
    src.connect(proc);
    const mute = ac.createGain();
    mute.gain.value = 0;
    proc.connect(mute);
    mute.connect(ac.destination);
    const play = (b64, rate) => {
      const bin = atob(b64);
      const n = bin.length >> 1;
      const f = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        let v = bin.charCodeAt(2 * i) | bin.charCodeAt(2 * i + 1) << 8;
        if (v >= 32768) v -= 65536;
        f[i] = v / 32768;
      }
      const buf = ac.createBuffer(1, n, rate);
      buf.copyToChannel(f, 0);
      const node = ac.createBufferSource();
      node.buffer = buf;
      node.connect(ac.destination);
      const t = Math.max(ac.currentTime + 0.03, nextT);
      node.start(t);
      nextT = t + buf.duration;
      speakingUntil = nextT;
      sources.add(node);
      node.onended = () => {
        sources.delete(node);
        if (!sources.size && !turnOpen) h.onState("listening");
      };
      h.onState("speaking");
    };
    const stopAudio = () => {
      sources.forEach((s) => {
        try {
          s.stop();
        } catch {
        }
      });
      sources.clear();
      nextT = 0;
      speakingUntil = 0;
    };
    const connect = () => {
      const model = MODELS[mi];
      h.onState("connecting");
      ws = new WebSocket(`wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(key)}`);
      ws.binaryType = "arraybuffer";
      ws.onopen = () => ws.send(JSON.stringify({ setup: {
        model: `models/${model}`,
        generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
        systemInstruction: { parts: [{ text: system }] },
        inputAudioTranscription: {},
        outputAudioTranscription: {}
      } }));
      ws.onmessage = (ev) => {
        let m;
        try {
          m = JSON.parse(typeof ev.data === "string" ? ev.data : td.decode(ev.data));
        } catch {
          return;
        }
        if (m.setupComplete) {
          ready = true;
          try {
            ac.resume();
          } catch {
          }
          if (greet) {
            turnOpen = true;
            h.onState("thinking");
            try {
              ws.send(JSON.stringify({ clientContent: { turns: [{ role: "user", parts: [{ text: greet }] }], turnComplete: true } }));
            } catch {
            }
          } else h.onState("listening");
          return;
        }
        const sc = m.serverContent;
        if (!sc) {
          if (m.goAway) h.onClose("goaway");
          return;
        }
        if (sc.inputTranscription?.text) {
          if (!turnOpen) {
            turnOpen = true;
            userT = "";
            modelT = "";
            h.onState("thinking");
          }
          userT += sc.inputTranscription.text;
          h.onUserText(userT);
        }
        if (sc.outputTranscription?.text) {
          turnOpen = true;
          modelT += sc.outputTranscription.text;
          h.onModelText(modelT);
        }
        for (const p of sc.modelTurn?.parts ?? []) {
          if (p.inlineData?.data) {
            turnOpen = true;
            play(p.inlineData.data, Number(/rate=(\d+)/.exec(p.inlineData.mimeType || "")?.[1] || 24e3));
          }
        }
        if (sc.interrupted) stopAudio();
        if (sc.turnComplete) {
          turnOpen = false;
          h.onTurnDone?.(userT, modelT);
          if (!sources.size) h.onState("listening");
        }
      };
      ws.onclose = (ev) => {
        if (closed) return;
        if (!ready && mi < MODELS.length - 1) {
          mi++;
          connect();
          return;
        }
        closed = true;
        cleanup();
        h.onClose(`closed ${ev.code} ${String(ev.reason || "").slice(0, 60)}`);
      };
    };
    const cleanup = () => {
      stopAudio();
      try {
        proc.disconnect();
        src.disconnect();
        mute.disconnect();
      } catch {
      }
    };
    connect();
    return {
      stop() {
        closed = true;
        cleanup();
        try {
          ws?.close();
        } catch {
        }
      },
      /** ضغطة الكرة وهو يتكلم: يسكت ويسمعك */
      interrupt() {
        stopAudio();
        turnOpen = false;
        h.onState("listening");
      },
      get open() {
        return ready && !closed;
      }
    };
  }

  // ../../../tmp/claude-0/-home-claude/d11c36c1-0376-502b-828b-5b524b3f01ef/scratchpad/lt/entry.ts
  window.LT = { openMic, startLive };
})();
