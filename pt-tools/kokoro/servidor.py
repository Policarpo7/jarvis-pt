# (adicionado) Voz local do Jarvis com o Kokoro (82M, Apache 2.0), de graça e sem limite.
# Fala o mesmo protocolo do VoiceStudio (o app de voz local que o Jarvis já sabe usar), então o Jarvis o usa como
# a voz "VoiceStudio": GET /health, GET /engines/tts, GET /v1/audio/voices e o socket /ws/tts, onde cada pedido
# { text, voice } recebe { type: 'start', sample_rate }, pedaços de PCM 16-bit mono e { type: 'done' }.
# Só escuta em 127.0.0.1. Usa a placa de vídeo (CUDA) se o onnxruntime-gpu estiver instalado; senão, o processador.
# Uso: pythonw servidor.py   (modelos em ./models; porta em JARVIS_KOKORO_PORT, padrão 3900)
import asyncio
import json
import os
import sys
import threading
import time
from pathlib import Path

import numpy as np
from aiohttp import WSMsgType, web

HERE = Path(__file__).resolve().parent
MODEL = HERE / 'models' / 'kokoro-v1.0.onnx'
VOICES = HERE / 'models' / 'voices-v1.0.bin'
PORT = int(os.environ.get('JARVIS_KOKORO_PORT', '3900'))
RATE = 24000
DEFAULT_VOICE = os.environ.get('JARVIS_KOKORO_VOICE', 'pm_alex')
SPEED = float(os.environ.get('JARVIS_KOKORO_SPEED', '1.05'))
LANG = 'pt-br'
NAMES = {'pm_alex': 'Alex (masculina)', 'pm_santa': 'Santa (masculina)', 'pf_dora': 'Dora (feminina)'}
HEADERS = {'x-omnivoice-backend': 'kokoro'}
LOG = HERE / 'servidor.log'

state = {'kokoro': None, 'error': None, 'providers': [], 'lock': threading.Lock()}


def log(msg):
    try:
        with LOG.open('a', encoding='utf-8') as f:
            f.write(f'{time.strftime("%Y-%m-%d %H:%M:%S")} {msg}\n')
    except OSError:
        pass


def load():
    try:
        import onnxruntime as rt
        from kokoro_onnx import Kokoro
        # As DLLs da NVIDIA que vêm pelo pip (nvidia-*) precisam ser achadas antes de abrir a sessão.
        try:
            rt.preload_dlls()
        except Exception:
            pass
        avail = rt.get_available_providers()
        providers = [p for p in ('CUDAExecutionProvider',) if p in avail] + ['CPUExecutionProvider']
        sess = rt.InferenceSession(str(MODEL), providers=providers)
        k = Kokoro.from_session(sess, str(VOICES))
        k.create('Oi.', voice=DEFAULT_VOICE, speed=SPEED, lang=LANG)  # aquece
        state['providers'] = sess.get_providers()
        state['kokoro'] = k
        log(f'pronto: {state["providers"]}')
    except Exception as e:  # noqa: BLE001
        state['error'] = f'{type(e).__name__}: {e}'[:300]
        log(f'falhou: {state["error"]}')


def voices():
    k = state['kokoro']
    names = k.get_voices() if k else list(NAMES)
    return [v for v in names if v.startswith(('pm_', 'pf_'))]


def synth(text, voice):
    with state['lock']:  # uma frase por vez: a placa/CPU não ganha nada rodando duas juntas
        samples, sr = state['kokoro'].create(text, voice=voice, speed=SPEED, lang=LANG)
    return (np.clip(samples, -1, 1) * 32767).astype('<i2').tobytes(), sr


async def health(_):
    if state['kokoro']:
        return web.json_response({'status': 'ok', 'version': 'kokoro-v1.0', 'providers': state['providers']}, headers=HEADERS)
    if state['error']:
        return web.json_response({'status': 'error', 'detail': state['error']}, status=500, headers=HEADERS)
    return web.json_response({'status': 'starting'}, status=503, headers=HEADERS)


async def engines(_):
    gpu = 'CUDAExecutionProvider' in state['providers']
    row = {'id': 'kokoro', 'display_name': f'Kokoro ({"placa de vídeo" if gpu else "processador"})',
           'available': bool(state['kokoro']), **({'reason': state['error']} if state['error'] else {})}
    return web.json_response({'active': 'kokoro', 'active_model': 'Kokoro-82M', 'backends': [row]}, headers=HEADERS)


async def voice_list(_):
    return web.json_response({'voices': [{'type': 'profile', 'voice_id': v, 'name': NAMES.get(v, v)} for v in voices()]}, headers=HEADERS)


async def ws_tts(request):
    ws = web.WebSocketResponse(max_msg_size=1 << 20)
    await ws.prepare(request)
    if not state['kokoro']:
        await ws.close(code=1008, message=b'starting')
        return ws
    loop = asyncio.get_running_loop()
    async for msg in ws:
        if msg.type != WSMsgType.TEXT:
            continue
        try:
            m = json.loads(msg.data)
            text = str(m.get('text') or '').strip()
            voice = m.get('voice') or DEFAULT_VOICE
            if voice not in voices():
                await ws.send_str(json.dumps({'type': 'error', 'detail': f'voice {voice} not found'}))
                continue
            await ws.send_str(json.dumps({'type': 'start', 'sample_rate': RATE}))
            if text:
                pcm, _sr = await loop.run_in_executor(None, synth, text, voice)
                step = RATE // 4 * 2  # pedaços de 0,25 s
                for i in range(0, len(pcm), step):
                    await ws.send_bytes(pcm[i:i + step])
            await ws.send_str(json.dumps({'type': 'done'}))
        except Exception as e:  # noqa: BLE001
            log(f'erro numa frase: {type(e).__name__}: {e}')
            if not ws.closed:
                await ws.send_str(json.dumps({'type': 'error', 'detail': f'{type(e).__name__}: {e}'[:200]}))
    return ws


def parent_alive(pid):
    if sys.platform != 'win32':
        try:
            os.kill(pid, 0)
            return True
        except OSError:
            return False
    import ctypes
    k32 = ctypes.windll.kernel32
    h = k32.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
    if not h:
        return False
    code = ctypes.c_ulong()
    ok = k32.GetExitCodeProcess(h, ctypes.byref(code))
    k32.CloseHandle(h)
    return bool(ok) and code.value == 259  # STILL_ACTIVE


def watch_parent():
    # Aberto pelo Jarvis: fecha junto com ele, mesmo se ele for encerrado à força.
    pid = int(os.environ.get('JARVIS_PARENT_PID') or 0)
    if not pid:
        return
    while True:
        time.sleep(5)
        if not parent_alive(pid):
            log('o Jarvis fechou; saindo')
            os._exit(0)


def main():
    app = web.Application()
    app.add_routes([web.get('/health', health), web.get('/engines/tts', engines), web.get('/v1/audio/voices', voice_list), web.get('/ws/tts', ws_tts)])
    threading.Thread(target=load, daemon=True).start()
    threading.Thread(target=watch_parent, daemon=True).start()
    log(f'ouvindo em 127.0.0.1:{PORT}')
    web.run_app(app, host='127.0.0.1', port=PORT, print=None, access_log=None)


if __name__ == '__main__':
    if sys.stdout is None:  # pythonw: sem console
        sys.stdout = sys.stderr = open(os.devnull, 'w')
    main()
