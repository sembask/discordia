# Discordia

Chat de voz e compartilhamento de tela com os amigos: simples como o Discord,
sem cadastro e sem anúncio. A voz e a tela vão **direto de um PC pro outro**
(WebRTC), criptografadas, com a menor latência possível.

- **Voz**: Opus a 48 kHz, até 96 kbps (voz) ou **256 kbps em estéreo** no modo
  alta fidelidade (música/instrumento). Supressão de ruído, cancelamento de eco,
  volume individual por amigo e indicador de quem está falando.
- **Ruído sob controle**: supressão do navegador ou por **IA no próprio PC**
  (RNNoise ou GTCRN), mais um **portão de ruído em dB** com medidor ao vivo:
  limite manual ou automático, quanto abaixar (até silenciar) e quanto tempo
  esperar antes de fechar.
- **Tela**: 720p, 1080p, 1440p, **4K** ou resolução original, a 15/30/**60 fps**.
  Modo "Movimento" (jogo/vídeo) ou "Texto" (código/documento nítido). Escolhe
  sozinho o codec que sua placa de vídeo faz em hardware (AV1, VP9 ou H.264).
  No Windows, transmite também o **áudio do computador**.
  Como no Discord, a tela de quem transmite **começa oculta**: cada um clica
  em "Assistir" (ou "Parar de assistir" pra esconder de novo), e quem não
  assiste nem recebe o vídeo, o que poupa a internet de quem transmite.
- **Chat de texto com imagens** (botão, Ctrl+V ou arrastar), histórico curto e
  links clicáveis.
- **Mandar arquivos** de qualquer tipo pelo chat (clipe, arrastar ou colar,
  vários de uma vez), com barra de progresso. Imagem, vídeo e áudio dá pra ver
  e ouvir ali mesmo. Os arquivos **somem sozinhos do servidor depois de 30 min**.
- **Perfil**: foto e nome editáveis a qualquer momento (clique no seu avatar).
- **Volumes**: da sua voz (com limitador que evita estourar/distorcer) e de tudo
  que você ouve, direto no painel de baixo (botão de ajustes ao lado do mudo).
- **Música da sala, sincronizada** ("ouvir juntos"): cole um link do YouTube
  (vídeo ou playlist inteira) ou use `/play` no chat. Fila compartilhada,
  pular, voltar, pausar, embaralhar, repetir, arrastar pra reordenar,
  volume próprio da música e **abaixa sozinha quando alguém fala**. Mini-player
  no canto ou "assistir junto" em tela grande.
- **Bot de voz com IA** (opcional): aperte uma tecla ou clique nele e fale.
  Ele responde em voz alta pra sala, lembra do papo e **mexe na música**.
- **Teclas de atalho configuráveis**, inclusive **apertar pra falar** e
  "segurar pra mutar", funcionando com o jogo em primeiro plano (app instalado).
- **Tema claro, escuro ou do sistema.**
- **Apps para Windows, macOS e Linux**, e uma versão web (entra pelo navegador
  sem instalar).

## Como funciona

```
  App (Electron)  ──── WebSocket ────▶  Servidor  ◀──── WebSocket ────  App
        │            (só "sinalização":  (Node, leve)                    │
        │             quem está na sala,                                 │
        │             ofertas WebRTC, chat)                              │
        └──────────────── voz + tela (WebRTC, P2P, criptografado) ───────┘
```

O servidor não recebe o áudio nem o vídeo da conversa (a única exceção é o que
você fala com o [bot de voz](#bot-de-voz), só enquanto ele está te ouvindo), então uma máquina simples aguenta muita
gente. Cada sala aceita até 12 pessoas (malha ponto a ponto: quem transmite a
tela manda uma cópia pra cada amigo).

```
discordia/
├── app/        App desktop (Electron + React + TypeScript + Tailwind)
│   ├── electron/   processo principal (janela, captura de tela, permissões)
│   └── src/        interface e o motor de chamada (src/lib/call.ts)
└── server/     Servidor de sinalização (Node + ws)
```

## Versão web (sem instalar nada)

O mesmo servidor entrega o app pelo navegador. Com ele no ar em
`https://seu.dominio`:

- Qualquer amigo entra pelo navegador (Chrome, Edge, Firefox, Safari).
- **Link de convite**: na sala, clique em *Copiar link de convite* e mande
  (`https://seu.dominio/?sala=lobo-azul-42`). Quem clica já cai na sala certa,
  só digita o nome.
- **Instala como app**: no Chrome/Edge, o ícone de instalar na barra de
  endereço cria um atalho com cara de programa.
- **Celular**: dá pra conversar e assistir a tela dos amigos. Transmitir a
  própria tela pelo celular não é suportado pelos navegadores de celular.

Web × app de baixar: os dois conversam entre si na mesma sala. O app instalado
tem o seletor de tela com miniaturas e, no Windows, o áudio do computador sem
precisar marcar nada no navegador; o resto é igual.

## Música da sala

Cada pessoa toca no player oficial do YouTube na própria tela, e o servidor
mantém todo mundo no mesmo segundo (nada é baixado do YouTube, então não viola
os termos dele e o IP do servidor não corre risco de bloqueio).

Comandos no chat:

| Comando | O que faz |
| --- | --- |
| `/play link` | adiciona vídeo ou playlist no fim da fila (`/p`, `/tocar`) |
| `/next link` | adiciona pra tocar a seguir |
| `/play` · `/pause` | continua · pausa |
| `/skip` | pula (`/s`, `/pular`) |
| `/shuffle` · `/loop` | embaralha o que falta · alterna repetir (desligado → fila → só esta) |
| `/stop` | limpa a fila |
| `/volume 40` | volume da música (só pra você) |

**Buscar pelo nome (opcional):** crie uma chave grátis da *YouTube Data API v3*
no [Google Cloud Console](https://console.cloud.google.com/apis/library/youtube.googleapis.com)
e coloque no servidor a variável de ambiente `YOUTUBE_API_KEY`. Aí dá pra digitar
`/play nome da música` ou buscar pelo painel. Sem a chave, funciona colando links.

Vídeos que o dono bloqueou pra tocar fora do YouTube são marcados com ⚠ e
pulados sozinhos.

## Bot de voz

Clique no bot (na sala ou na barra de baixo) ou aperte o atalho **Falar com o
bot** (padrão `Ctrl+Shift+B`, muda em Configurações → Atalhos), fale e pronto:
ele percebe quando você terminou, ou aperte de novo pra mandar na hora. Exemplos:
"toca Evidências", "pula essa", "quem ganhou a Copa de 2002?".

- **Não fica escutando.** Só ouve quem chamou, só durante a pergunta, e a sala
  toda vê quando ele está ouvindo e quem. Ele não ouve o resto da conversa.
- Funciona mutado: os amigos não te ouvem, só o bot. A resposta todo mundo ouve.
- A pergunta (transcrita) e a resposta aparecem no chat da sala.
- Chamar de novo enquanto ele fala interrompe a resposta.

**Pra ligar:** crie uma chave em [platform.claude.com](https://platform.claude.com)
e coloque no servidor a variável `ANTHROPIC_API_KEY`. É a única chave que precisa:
ouvir e falar rodam no próprio servidor. Pra Anthropic vai só texto: a pergunta
transcrita, o papo recente com o bot, os nomes de quem está na sala, a música e as
últimas mensagens do chat da sala. O áudio não é guardado.

| Variável | Padrão | O que é |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | | liga o bot |
| `BOT_NAME` | `Discordinho` | nome do bot |
| `BOT_PERSONA` | zoeira e gente boa | o jeito dele, em texto livre ("Você é um pirata ranzinza…") |
| `BOT_DAILY_LIMIT` | `300` | perguntas por dia, no servidor todo |
| `BOT_DAILY_SEARCHES` | `60` | buscas de música por dia pelo Claude (cerca de US$ 0,01 cada) |
| `BOT_GUESTS` | | `1` deixa quem entrou sem conta chamar o bot também |
| `BOT_THREADS` | `2` | núcleos do processador que a voz pode usar |
| `BOT_MODEL` | `claude-haiku-5-5` | modelo do Claude |

Os limites diários zeram à meia-noite de Brasília e também quando o servidor
reinicia; pra um teto garantido, defina um limite de gasto na conta da Anthropic.
Com `YOUTUBE_API_KEY` configurada, a busca de música usa ela e sai de graça.

A voz usa cerca de 1,5 GB de memória. No Docker os modelos (~1 GB) já vêm na
imagem; fora dele, baixe uma vez com `cd server && sh get-models.sh ./models`.
Ouvir: [Parakeet TDT 0.6b v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3),
da NVIDIA (CC BY 4.0), convertido pelo [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx).
Falar: voz feminina "Dora" do [Kokoro 82M](https://huggingface.co/hexgrad/Kokoro-82M)
(Apache 2.0).

## Arquivos no chat

Quem envia sobe o arquivo **uma vez** pro servidor e cada amigo baixa de lá
(o link é aleatório, impossível de adivinhar). Depois do prazo o arquivo é
apagado do disco e o cartão no chat vira "o arquivo expirou" pra todo mundo.
Nada fica guardado: reiniciar o servidor também apaga tudo.

Variáveis de ambiente (opcionais):

| Variável | Padrão | O que é |
| --- | --- | --- |
| `FILE_TTL_MIN` | `30` | minutos até o arquivo sumir |
| `MAX_FILE_MB` | `2048` | tamanho máximo de cada arquivo |
| `MAX_FILES_TOTAL_MB` | `10240` | espaço total que os arquivos podem ocupar |
| `FILE_CHUNK_MB` | `8` | tamanho de cada parte do envio |
| `FILES_DIR` | pasta temporária | onde os arquivos ficam enquanto valem |

O envio vai em **partes de 8 MB**. Assim o limite do Cloudflare (100 MB por
requisição e 100 s por requisição) não atrapalha, mesmo com internet lenta.
Se a conexão cair no meio, o app pergunta ao servidor onde parou e continua
dali sozinho. Cuide pra VPS ter disco livre pro `MAX_FILES_TOTAL_MB`.

Por segurança, só imagem, vídeo, áudio, PDF e texto puro abrem no navegador;
qualquer outro arquivo (inclusive `.html`) é sempre baixado, nunca executado.

## Rodar no seu PC (desenvolvimento)

Requisito: Node.js 20 ou mais novo.

```bash
# 1. Servidor
cd server
npm install
npm start                # escuta em ws://localhost:8787

# 2. App (em outro terminal)
cd app
npm install
npm run dev              # abre o app desktop com recarga instantânea
```

Pra simular um amigo, abra uma segunda janela com `npm run web` (versão
navegador em http://localhost:5173) ou rode o app em outro PC da mesma rede
apontando pro IP da sua máquina (Configurações → Servidor).

Testes do servidor: `cd server && npm test`.
Checagem de tipos do app: `cd app && npm run typecheck`.

## Colocar o servidor no ar

Pra jogar com amigos de fora da sua casa, o servidor precisa estar num lugar
que todos alcancem (uma VPS, por exemplo).

### Com Docker

```bash
docker compose up -d     # sobe na porta 8787
```

Ou sem compose: `docker build -t discordia . && docker run -d -p 8787:8787 discordia`.

Abrindo `http://SEU_IP:8787` no navegador você já entra numa sala pela versão web.

### Com HTTPS (recomendado)

Coloque o container atrás de um proxy com certificado (EasyPanel, Caddy,
Nginx, Traefik…) apontando um domínio pra porta **8787**. Aí o endereço do
servidor no app fica `wss://seu.dominio.com`. O proxy precisa permitir
WebSocket (EasyPanel e Caddy já permitem por padrão).

> Navegadores exigem HTTPS pra liberar o microfone fora do `localhost`. O app
> desktop não tem essa restrição, mas a versão web sim.

### Deploy automático (EasyPanel)

O workflow `.github/workflows/deploy.yml` roda os testes a cada push e, se
passarem, chama o gatilho de deploy do EasyPanel. Pra ligar, crie o secret
**`EASYPANEL_DEPLOY_URL`** (Settings → Secrets and variables → Actions → New
repository secret) com o link de deploy da aba Deployments do EasyPanel.
Não coloque esse link no código: o repositório é público.

### Contas, servidores, e-mail e login com Google

Os dados (contas, servidores, canais, mensagens e DMs) ficam num **SQLite embutido**
em `DATA_DIR` (padrão `/srv/data/discordia.sqlite` no Docker). No EasyPanel, monte
um **Volume** em `/srv/data` pra não perder nada nos deploys.

Variáveis de ambiente opcionais:

| Variável | O que faz |
| --- | --- |
| `DATA_DIR` | Pasta do banco SQLite (padrão `/srv/data` no Docker) |
| `APP_URL` | Endereço público do site (ex.: `https://discordia.seudominio.com`) |
| `GOOGLE_CLIENT_ID` · `GOOGLE_CLIENT_SECRET` | Ativa **Continuar com Google** (callback: `https://SEU_DOMINIO/api/auth/google/callback`) |
| `RESEND_API_KEY` | Envio de e-mails (recuperação de senha e verificação) via [Resend](https://resend.com) |
| `SMTP_HOST` · `SMTP_PORT` · `SMTP_USER` · `SMTP_PASS` | Alternativa via SMTP (Gmail App Password, Brevo, Mailgun, etc.) |
| `MAIL_FROM` | Remetente dos e-mails (ex.: `Discordia <noreply@seudominio.com>`) |

### TURN (quando alguém não consegue conectar)

Na maioria das casas a conexão direta funciona. Em redes muito fechadas (NAT de
operadora 4G/5G, rede de empresa ou faculdade) os PCs não conseguem se ligar e
precisam de um **servidor TURN** que retransmite a mídia. O `docker-compose.yml`
já traz um (coturn):

```bash
# arquivo .env ao lado do docker-compose.yml
TURN_SECRET=coloque-aqui-uma-senha-longa-e-aleatoria
PUBLIC_IP=203.0.113.10
TURN_URLS=turn:203.0.113.10:3478,turn:203.0.113.10:3478?transport=tcp
```

```bash
docker compose --profile turn up -d
```

Libere no firewall: `3478/udp`, `3478/tcp` e `49160-49200/udp`. O servidor do
Discordia gera credenciais temporárias pro TURN sozinho, ninguém precisa digitar
senha.

## Gerar os instaladores (pra mandar pros amigos)

O GitHub Actions gera tudo automaticamente:

1. (Opcional) Em **Settings → Secrets and variables → Actions → Variables**, crie
   `DISCORDIA_SERVER` com o endereço do seu servidor (ex.:
   `wss://discordia.seudominio.com`). Ele vem preenchido no app.
2. Crie uma tag de versão:
   ```bash
   git tag v0.1.0
   git push origin v0.1.0
   ```
3. Em alguns minutos aparece uma **Release** com:
   - `Discordia-0.1.0-win-x64.exe` (Windows)
   - `Discordia-0.1.0-mac-arm64.dmg` (macOS Apple Silicon)
   - `Discordia-0.1.0-linux-x86_64.AppImage` (Linux)

Pra gerar localmente: `cd app && npm run dist:win` (ou `dist:mac`, `dist:linux`).

**Primeira abertura**: os instaladores não são assinados (certificado de
assinatura é pago), então o sistema avisa uma vez:

- **Windows**: "O Windows protegeu o computador" → *Mais informações* →
  *Executar assim mesmo*.
- **macOS**: clique com o botão direito no app → *Abrir*. Na primeira
  transmissão, libere "Gravação de Tela" pro Discordia em *Ajustes do Sistema →
  Privacidade e Segurança*.

## Usando

1. Digite seu nome, clique em **Criar e entrar** e mande o **link de convite**
   (botão na barra lateral) ou só o código da sala.
2. Quem recebe o link clica e entra; quem recebe o código escolhe **Tenho um
   código** e cola.
3. **Compartilhar tela** → escolha a tela ou janela, a resolução e o fps →
   **Transmitir**. Duplo clique no vídeo de um amigo abre em tela cheia; passe o
   mouse por cima pra ver resolução, fps, bitrate e codec ao vivo.

### Teclas de atalho

Em **Configurações → Atalhos** cada um escolhe as suas: clique no atalho e
aperte a tecla (vale combinação, uma tecla sozinha como o Ctrl da direita, ou o
botão lateral do mouse). Esc cancela. Dá pra configurar:

- ligar/desligar microfone (padrão `Ctrl+Shift+M`) e ensurdecer (padrão `Ctrl+Shift+D`);
- **apertar pra falar**: com esse modo ligado (também no painel de voz), o
  microfone só abre enquanto a tecla está apertada, com um atraso ao soltar
  pra não cortar o fim da palavra;
- **segurar pra mutar**: fica mudo só enquanto segura;
- compartilhar/parar tela, abrir/fechar chat, tocar/pausar e pular música;
- **falar com o bot** (padrão `Ctrl+Shift+B`).

No **app instalado** os atalhos funcionam com qualquer janela em foco
(inclusive jogos em tela cheia), sem "roubar" a tecla do jogo. No navegador só
funcionam com a aba do Discordia em foco. Tecla sem Ctrl/Alt (ex.: `K`) não
dispara enquanto você digita no chat.

> **macOS**: pra "apertar pra falar" funcionar com outro app em foco, libere o
> Discordia em *Ajustes do Sistema → Privacidade e Segurança → Acessibilidade*.
> Sem isso, fora da janela só funcionam os atalhos de apertar uma vez.

### Quanto de internet precisa

Quem transmite manda uma cópia da tela pra cada amigo. Valores aproximados de
**upload** por amigo assistindo:

| Qualidade      | Movimento | Texto  |
| -------------- | --------- | ------ |
| 720p 30 fps    | 1,9 Mb/s  | 2,5 Mb/s |
| 1080p 60 fps   | 8,7 Mb/s  | 11 Mb/s |
| 1440p 60 fps   | 15 Mb/s   | 20 Mb/s |
| 4K 60 fps      | 35 Mb/s   | 40 Mb/s |

Se a internet não der conta, o WebRTC baixa a qualidade sozinho (no modo
Movimento ele mantém o fps e reduz a resolução; no modo Texto, o contrário).
A voz usa ~0,1 Mb/s por amigo (0,25 no modo alta fidelidade).

### Áudio do computador

Disponível no Windows. Ele captura **tudo** que toca no PC, inclusive a voz dos
amigos na chamada. Use fone de ouvido e, se alguém reclamar de eco da própria
voz, desligue a opção ao transmitir.
