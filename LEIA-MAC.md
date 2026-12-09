# Jarvis no Mac (pt-BR) e sincronizado com o Windows

Esta é a mesma versão em português do Windows (voz Kokoro, Google Agenda, Mapa 3D, abertura com música e agenda),
compilada para macOS pelo GitHub Actions.

## 1. Baixar e instalar

1. No GitHub do repositório: **Actions → Release → Run workflow** (deixe `plataformas = mac`). Leva uns 20–30 minutos.
   Quando terminar, os arquivos ficam em **Releases** (rascunho `Jarvis v…`):
   - `Jarvis-macos-arm64.dmg` → Mac com chip Apple (M1, M2, M3, M4…)
   - `Jarvis-macos-x64.dmg` → Mac com processador Intel
   (Menu  → Sobre Este Mac mostra qual é o seu.)
2. Abra o `.dmg` e arraste o Jarvis para **Aplicativos**.
3. O app não é assinado pela Apple (isso custa 99 dólares por ano), então o macOS bloqueia na primeira vez. No Terminal:

   ```bash
   xattr -cr /Applications/Jarvis.app
   ```

   Depois abra normalmente. O macOS vai pedir Microfone, Gravação de Tela e Acessibilidade: permita.

## 2. Sincronizar com o Windows (pelo Google Drive)

Instale o **Google Drive para computador** no Mac e entre com a mesma conta do Windows. No Windows tudo fica em
`G:\Meu Drive\gusta OS` (o segundo cérebro, com a pasta cifrada `Jarvis Sync` dentro).

- **Memória e lembretes**: no menu do Jarvis, **Configurar a sincronização da memória**, e escolha a mesma pasta
  (no Mac: `~/Library/CloudStorage/GoogleDrive-<sua conta>/Meu Drive/gusta OS`). Use **a mesma frase-senha da sincronização** nas duas
  máquinas. Tudo vai cifrado (AES-256) para a pasta `Jarvis Sync`, e cada computador grava só o próprio arquivo, então
  os dois podem estar abertos ao mesmo tempo sem um apagar o outro.
- **Segundo cérebro (gusta OS)**: é a mesma pasta. No Mac, na página **Segundo Cérebro**, escolha
  `~/Library/CloudStorage/GoogleDrive-<sua conta>/Meu Drive/gusta OS`.
- **Não sincronizam (de propósito)**: conversas, configurações (têm caminhos de cada sistema), chaves e senhas.
  Chaves ficam no Chaveiro do Mac e no cofre do Windows.

## 3. Voz em português (Kokoro, grátis e sem limite)

No Terminal, dentro da pasta do repositório clonado:

```bash
bash pt-tools/kokoro/instalar-mac.sh
```

Depois, nas opções de voz do Jarvis, escolha **VoiceStudio** (é por ele que a Kokoro fala). No Mac a voz roda no processador (não há placa NVIDIA).

## 4. Google Agenda

O segredo do Google não vai para o GitHub: cada máquina guarda o seu. Com o JSON do cliente OAuth do Google Cloud
(o mesmo que você usou no Windows), rode no Terminal, na pasta `showcase/tauri/sidecar` do repositório:

```bash
npm ci
node ../../../pt-tools/conectar-google-agenda.mjs ~/Downloads/client_secret_XXXX.json
```

Depois, no Jarvis, conecte a **google-agenda** e entre com sua conta Google.

## 5. Abertura com música

Coloque o seu arquivo de música em `~/Jarvis/inicio` (mp3, wav, m4a…). Quando o Mac liga e o Jarvis abre junto, ele
toca a música baixinho enquanto lê a agenda do dia, uma vez por dia. No Mac a música para de uma vez quando a fala
acaba (o `afplay` do macOS não abaixa o volume aos poucos).

## 6. Builder sem censura (Ollama)

O modelo `huihui_ai/qwen3.5-abliterated:9b-OmniCoder` tem 6,4 GB: precisa de um Mac com **16 GB de memória ou mais**.
Com Ollama instalado (ollama.com): `ollama pull huihui_ai/qwen3.5-abliterated:9b-OmniCoder`, depois, nos
subagentes do Jarvis, escolha esse modelo local para o **Builder**.

## Atualizações

As atualizações automáticas estão desligadas: nenhuma versão do projeto original (em inglês) substitui esta.
Para uma versão nova, rode o workflow **Release** de novo e instale o `.dmg` novo por cima.
