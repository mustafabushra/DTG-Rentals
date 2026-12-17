import asyncio, json, os, time, websockets, base64, subprocess
K=os.environ['K']
pcm=b''
pcm+= b'\x00\x00'*16000*2  # 2s silence so VAD ends the turn
async def run(model, LANG):
    url=f"wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key={K}"
    try:
        async with websockets.connect(url, max_size=None, open_timeout=15) as ws:
            await ws.send(json.dumps({"setup":{"model":f"models/{model}","generationConfig":{"responseModalities":["AUDIO"],"speechConfig":{"voiceConfig":{"prebuiltVoiceConfig":{"voiceName":"Orus"}}}},
              "systemInstruction":{"parts":[{"text":"أنت سند، مساعد عقارات. أي سؤال عن المتأخرين نادِ show_details بالموضوع overdue وبعدها جاوب بجملة."}]},
              "inputAudioTranscription":{}, "outputAudioTranscription":{}, "tools":[{"functionDeclarations":[{"name":"show_details","description":"يعرض تفاصيل","parameters":{"type":"OBJECT","properties":{"topic":{"type":"STRING","enum":["overdue","cheques"]}},"required":["topic"]}}]}]}}))
            print("SETUP", (await asyncio.wait_for(ws.recv(),15))[:80])
            t0=time.time()
            await ws.send(json.dumps({"clientContent":{"turns":[{"role":"user","parts":[{"text":"مين المتأخرين؟"}]}],"turnComplete":True}}))
            for i in range(0,len(pcm),3200):
                await ws.send(json.dumps({"realtimeInput":{"audio":{"data":base64.b64encode(pcm[i:i+3200]).decode(),"mimeType":"audio/pcm;rate=16000"}}}))
                await asyncio.sleep(0.1)
            tend=time.time(); first=None; inp=''; out=''
            while True:
                m=json.loads(await asyncio.wait_for(ws.recv(),20))
                sc=m.get('serverContent',{})
                if 'toolCall' in m:
                    fc=m['toolCall']['functionCalls'][0]; print('TOOLCALL',fc['name'],fc.get('args'))
                    await ws.send(json.dumps({'toolResponse':{'functionResponses':[{'id':fc['id'],'name':fc['name'],'response':{'result':'انعرضت. عندك متأخر واحد أحمد عليه 5000 ريال'}}]}}))
                    continue
                if 'inputTranscription' in sc: inp+=sc['inputTranscription'].get('text','')
                if 'outputTranscription' in sc: out+=sc['outputTranscription'].get('text','')
                for p in sc.get('modelTurn',{}).get('parts',[]):
                    if 'inlineData' in p and first is None: first=time.time()
                if sc.get('turnComplete'): break
            print(f"LIVEA {model} {LANG} in={inp!r} first_audio_after_send_end={(first-tend) if first else None} in_len={len(inp)} out_len={len(out)} keys_ok")
    except Exception as e:
        print(f"LIVEA {model} {LANG} ERR {type(e).__name__} {str(e)[:200]}")
async def main():
    await run("gemini-3.8-live","ar")
    await run("gemini-3.1-flash-live-preview","ar")
asyncio.run(main())
