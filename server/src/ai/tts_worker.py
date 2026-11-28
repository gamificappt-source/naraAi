# Motor de voz da Nara (Edge TTS) que fica sempre ligado.
# Recebe pedidos em JSON, um por linha:  {"id": 1, "text": "...", "voice": "...", "rate": "+0%", "pitch": "+0Hz", "out": "C:/.../fala.mp3"}
# Responde uma linha:                    {"id": 1, "ok": true}  ou  {"id": 1, "ok": false, "error": "..."}
# Abrir o Python e carregar a biblioteca leva ~1-2 s; ficando ligado, cada fala sai mais rápido.
import asyncio
import json
import sys

import edge_tts


async def synth(req):
    kwargs = {}
    if req.get("rate"):
        kwargs["rate"] = req["rate"]
    if req.get("pitch"):
        kwargs["pitch"] = req["pitch"]
    last = None
    # o serviço da Microsoft às vezes trava ou falha ("No audio was received"):
    # espera um tempo proporcional ao texto e, se passar disso, tenta de novo na hora
    limit = 4 + len(req["text"]) / 12
    for _ in range(4):
        try:
            com = edge_tts.Communicate(req["text"], req.get("voice") or "pt-BR-ThalitaMultilingualNeural", **kwargs)
            await asyncio.wait_for(com.save(req["out"]), timeout=limit)
            return
        except Exception as e:  # noqa: BLE001
            last = e if str(e) else Exception("demorou demais")
    raise last


async def handle(req):
    try:
        await synth(req)
        print(json.dumps({"id": req.get("id"), "ok": True}), flush=True)
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"id": req.get("id"), "ok": False, "error": str(e)[:300]}), flush=True)


async def main():
    loop = asyncio.get_running_loop()
    print(json.dumps({"ready": True}), flush=True)
    tasks = set()
    while True:
        line = await loop.run_in_executor(None, sys.stdin.readline)
        if not line:
            break
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except Exception as e:  # noqa: BLE001
            print(json.dumps({"ok": False, "error": "json: " + str(e)}), flush=True)
            continue
        # várias falas ao mesmo tempo (as frases de uma resposta ficam prontas juntas)
        t = asyncio.create_task(handle(req))
        tasks.add(t)
        t.add_done_callback(tasks.discard)


if __name__ == "__main__":
    asyncio.run(main())
