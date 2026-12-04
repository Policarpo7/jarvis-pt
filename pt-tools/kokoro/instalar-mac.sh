#!/bin/bash
# Instala a voz local Kokoro (português, grátis e sem limite) no Mac, em ~/Jarvis/kokoro, do mesmo jeito que no
# Windows: um venv com o kokoro-onnx, os dois arquivos do modelo e o servidor.py que fala o protocolo do VoiceStudio.
# No Mac não há placa NVIDIA: o servidor usa o processador (ainda rápido, menos de 1 s por frase).
# Uso (no Terminal, dentro da pasta do repositório):  bash pt-tools/kokoro/instalar-mac.sh
set -euo pipefail

AQUI="$(cd "$(dirname "$0")" && pwd)"
DEST="$HOME/Jarvis/kokoro"
MODELOS="https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0"

if ! command -v python3 >/dev/null 2>&1; then
  echo "Falta o Python 3. Rode:  xcode-select --install   (ou instale pelo python.org) e tente de novo." >&2
  exit 1
fi

mkdir -p "$DEST/models"
cp "$AQUI/servidor.py" "$DEST/servidor.py"

if [ ! -x "$DEST/venv/bin/python" ]; then
  echo "Criando o ambiente Python em $DEST/venv ..."
  python3 -m venv "$DEST/venv"
fi
"$DEST/venv/bin/python" -m pip install --upgrade pip >/dev/null
echo "Instalando o kokoro-onnx (alguns minutos na primeira vez) ..."
"$DEST/venv/bin/python" -m pip install "kokoro-onnx==0.6.1" aiohttp numpy

for f in kokoro-v1.0.onnx voices-v1.0.bin; do
  if [ ! -s "$DEST/models/$f" ]; then
    echo "Baixando $f ..."
    curl -fL --retry 3 -o "$DEST/models/$f.part" "$MODELOS/$f"
    mv "$DEST/models/$f.part" "$DEST/models/$f"
  fi
done

echo "Testando o servidor ..."
"$DEST/venv/bin/python" "$DEST/servidor.py" >/dev/null 2>&1 &
PID=$!
OK=0
for _ in $(seq 1 60); do
  if curl -fs http://127.0.0.1:3900/health >/dev/null 2>&1; then OK=1; break; fi
  sleep 1
done
kill "$PID" 2>/dev/null || true

if [ "$OK" = 1 ]; then
  echo "Pronto. No Jarvis: Configurações > Voz > VoiceStudio. Ele abre a voz sozinho quando precisar."
else
  echo "O servidor não respondeu. Veja $DEST/servidor.log" >&2
  exit 1
fi
