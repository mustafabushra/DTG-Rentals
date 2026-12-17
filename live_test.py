import asyncio, json, os, time, websockets, base64, subprocess
K=os.environ['K']
pcm=subprocess.run(['ffmpeg','-v','error','-i','public/sanad/x/notund_4.mp3','-f','s16le','-ac','1','-ar','16000','-'],capture_output=True).stdout
pcm+= b'\x00\x00'*16000*2  # 2s silence so VAD ends the turn
async def run(model):
    url=f"wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key={K}"
    try:
        async with websockets.connect(url, max_size=None, open_timeout=15) as ws:
            await ws.send(json.dumps({"setup":{"model":f"models/{model}","generationConfig":{"responseModalities":["AUDIO"],"speechConfig":{"voiceConfig":{"prebuiltVoiceConfig":{"voiceName":"Orus"}}}},
              "systemInstruction":{"parts":[{"text":"أنت سند، مساعد عقارات. رد بلهجة سعودية بجملة قصيرة."}]},
              "inputAudioTranscription":{}, "outputAudioTranscription":{}}}))
            print("SETUP", (await asyncio.wait_for(ws.recv(),15))[:80])
            t0=time.time()
            for i in range(0,len(pcm),3200):
                await ws.send(json.dumps({"realtimeInput":{"audio":{"data":base64.b64encode(pcm[i:i+3200]).decode(),"mimeType":"audio/pcm;rate=16000"}}}))
                await asyncio.sleep(0.1)
            tend=time.time(); first=None; inp=''; out=''
            while True:
                m=json.loads(await asyncio.wait_for(ws.recv(),20))
                sc=m.get('serverContent',{})
                if 'inputTranscription' in sc: inp+=sc['inputTranscription'].get('text','')
                if 'outputTranscription' in sc: out+=sc['outputTranscription'].get('text','')
                for p in sc.get('modelTurn',{}).get('parts',[]):
                    if 'inlineData' in p and first is None: first=time.time()
                if sc.get('turnComplete'): break
            print(f"LIVEA {model} first_audio_after_send_end={(first-tend) if first else None} in_len={len(inp)} out_len={len(out)} keys_ok")
    except Exception as e:
        print(f"LIVEA {model} ERR {type(e).__name__} {str(e)[:200]}")
async def main():
    for m in ["gemini-3.8-live","gemini-3.1-flash-live-preview"]:
        await run(m)
asyncio.run(main())
