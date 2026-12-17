import asyncio, json, os, time, websockets, base64
K=os.environ['K']
async def run(model, voice):
    url=f"wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key={K}"
    t0=time.time()
    try:
        async with websockets.connect(url, max_size=None, open_timeout=15) as ws:
            await ws.send(json.dumps({"setup":{"model":f"models/{model}","generationConfig":{"responseModalities":["AUDIO"],"speechConfig":{"voiceConfig":{"prebuiltVoiceConfig":{"voiceName":voice}}}},"systemInstruction":{"parts":[{"text":"أنت سند، مساعد عقارات. رد بلهجة سعودية بجملة قصيرة. البيانات: عندك متأخر واحد اسمه أحمد عليه 5000 ريال."}]}}}))
            r=json.loads(await asyncio.wait_for(ws.recv(),15)); t1=time.time()
            await ws.send(json.dumps({"clientContent":{"turns":[{"role":"user","parts":[{"text":"مين المتأخرين؟"}]}],"turnComplete":True}}))
            ts=time.time(); first=None; nbytes=0
            while True:
                m=json.loads(await asyncio.wait_for(ws.recv(),20))
                sc=m.get('serverContent',{})
                for p in sc.get('modelTurn',{}).get('parts',[]):
                    if 'inlineData' in p:
                        if first is None: first=time.time()-ts
                        nbytes+=len(base64.b64decode(p['inlineData']['data']))
                if sc.get('turnComplete'): break
            print(f"LIVE {model} {voice} setup={t1-t0:.2f}s first_audio={first:.2f}s total={time.time()-ts:.2f}s bytes={nbytes}")
    except Exception as e:
        print(f"LIVE {model} ERR {type(e).__name__} {str(e)[:160]}")
async def main():
    for m in ["gemini-3.8-live","gemini-4-live","gemini-3.1-flash-live-preview","gemini-2.5-flash-native-audio-latest"]:
        await run(m,"Orus")
asyncio.run(main())
