# NARA — notas do projeto (para o Claude Code)

O dono é leigo em programação: explique em português simples, faça tudo sozinho e só peça o que depender dele (logins, cliques).
Ele quer qualidade profissional (design de agência) e economia de tokens da assinatura Claude.

## Onde roda
- PC Windows 10 NOVO (dez/2026): i5-2500 4 núcleos, 16 GB, NVIDIA GTX 1050 Ti 4 GB (o Edge headless usa a GPU com --use-angle=d3d11), 24h. Pasta: `C:\NARA\naraAi` (branch `claude/nara-content-automation-vuhcas`, repo `gamificappt-source/naraAi`).
- Liga sozinha: atalho `Nara.vbs` na pasta Inicializar → `install\run-nara-windows.cmd` (loop que reinicia o node). Log: `server\data\console.log` e `server\data\nara.log`.
- Reiniciar: matar o `node.exe` com `src\index.js` na linha de comando — o loop religa em ~5 s.
- Página: http://localhost:8080 (senha em `server\data\config.json` → `settings.adminToken`). IP fixo do PC no Wi‑Fi: 192.168.5.14.
- Dados (NÃO versionar): `server\data\` (config.json com chaves, jobs, stats, topics, fontes, refs).
- Referências visuais por perfil: `C:\NARA\Referencias\<Perfil>\Video` e `\Carrossel` (rodízio; análise em cache `data\refcache.json`).
- Protótipos para o dono ver: `C:\NARA\Prototipo\`.

## Arquitetura (server/src)
- `index.js` rotas; `config.js` settings/perfis; `jobs.js` fila (tema→roteiro→voz→imagens→render→posta); `scheduler.js` agenda.
- `ai/llm.js`: cérebro DeepSeek (o dono acha caro/pesado; Claude local de reserva) · motor Claude pela ASSINATURA via Claude Code CLI local
  (`claude -p`, binário mais novo em `%LOCALAPPDATA%\Claude-Data\*\claude-code\*\*\claude.exe`, login `claude auth login`) · narração dos vídeos pelo Fish Audio (`settings.fishKey`, modelo s2.1-pro com reserva s2.1-pro-free; s1 morre em 31/12/2026). Vozes = catálogo pt do Fish filtrado (só narrador/locutor genérico; fora imitações de pessoas reais e personagens), cache `dataish-vozes.json`; perfil guarda o ID (32 hex). Google e Grok REMOVIDOS a pedido do dono.
- Modelos: escrita (engineJSON: temas, roteiros, textos) = `claudeWriterModel` (Sonnet, economia pedida pelo dono); design (claudeAsk direto: carrossel, capa, cenas) = `claudeModel` (Opus). Gasto de cada chamada em `dataaude-uso.jsonl`.
- `ai/writer.js` temas/roteiros/carrosséis (data de hoje, engajamento); `topics.js` banco de temas em LOTE (12 por pesquisa) + histórico anti-repetição.
- `media/design.js` **motor de design**: a Claude diagrama carrossel em HTML/CSS (vê as referências), Edge headless (puppeteer-core) renderiza 1080x1350; fotos reais da Wikipédia pt/en/de/es + Wikimedia sem repetição; 8 direções de arte em rodízio.
- `media/motion.js` **motor de vídeo animado** (LIGADO na produção; vídeo longo 16:9 ainda não suportado) (padrão do vídeo de referência do dono): tempos das palavras (Groq Whisper) → Claude cria cenas CSS @keyframes com `animation-delay: calc(var(--s)+Xs)` → camada da Nara (legenda palavra a palavra, chamada final) → render quadro a quadro (`window.__naraSeek(t)`) → ffmpeg. Render e entrega em 720x1280 (o dono pediu 720p, mais leve; Instagram tenta 3x em erro interno), 2 navegadores separados (~250–320 ms/quadro), seguro anti-trava. Capa-pôster (design.coverPoster) no 1º quadro e como capa do Reels.
- Motor antigo (render.js/images.js) REMOVIDO a pedido do dono: se o motor novo falhar 2x o post falha e NÃO é postado. `media/music.js` música; `media/fonts.js` (Google Fonts por código de incorporação), `media/refs.js`.
- `publish/instagram.js` aceita token IGAA (graph.instagram.com) ou EAA do login unificado (graph.facebook.com; precisou do ID da conta 1784…). YouTube ainda não conectado (app do Google Cloud não publicado).
- `xiaozhi.js` ponte MCP com xiaozhi.me: o Atom roda o xiaozhi original (rápido/grátis) e chama 11 ferramentas `nara_*` neste PC. Endpoint `wss://api.xiaozhi.me/mcp/?token=…` em Ajustes→Nara. Personalidade para colar no agente: `C:\NARA\xiaozhi-personalidade.txt`.
- `hotspot.js` + `install\nara-hotspot.ps1`: rede Wi‑Fi própria "Nara-Atom" (o roteador da operadora isola os aparelhos). Só era preciso para o firmware próprio.
- `ai/voice.js` + `ai/tts_worker.py`: voz da Nara (Edge TTS, worker sempre ligado), Groq para ouvir.

## Atom S3R (AtomS3R-CAM + base de voz, sem tela, COM5)
- Hoje: xiaozhi 2.2.2 (gravado pelo M5Burner), Wi‑Fi de casa. Código de ativação: POST `https://api.tenclass.net/xiaozhi/ota/` com `Device-Id: ac:27:6e:d3:2c:40` → `activation.code`.
- Alternativa (firmware próprio em `firmware/nara-atom`, PlatformIO instalado): comandos pela serial SHOW/SET/TEST/MIC/BEEP/PLAY/RESTART.

## Regras de design (pedidas pelo dono — valem para TODOS os perfis e estilos)
- Qualidade de agência/streaming, nada amador. O visual vem do NICHO e das REFERÊNCIAS de cada perfil (true crime é só um exemplo).
- Todo vídeo começa com CAPA-PÔSTER: foto principal do assunto em destaque + chamada curta (2–5 palavras) enorme, palavra-chave na cor de destaque.
  É o 1º quadro do vídeo e a capa do Reels.
- Letras LIMPAS: cor sólida, sem textura/ruído/efeito gasto (textura só no fundo).
- Área segura: na capa 1080x1920, foto principal e chamada dentro de y=300..1600 (o perfil do Instagram mostra 1080x1350 do meio).
- Tipografia grande; nunca ampliar foto além do tamanho natural; cada foto no máximo 1 vez por post; layout/direção de arte diferente a cada post.
- Fotos de notícias liberadas; crédito SÓ na legenda do post ("Fotos: g1, UOL."), nunca escrito na foto.
- Legenda do vídeo sincronizada palavra a palavra, palavra atual na cor de destaque; nenhuma tela preta.

- Carrossel: títulos grandes + texto em fonte editorial (Source Serif 4/Newsreader/Libre Franklin), mistura de normal e **negrito**,
  história FECHADA (penúltimo slide = desfecho, último = só chamada; nunca pergunta sem resposta), layout variado entre slides.
- Fotos de ator/documentário/série SÃO permitidas (o dono pediu para retirar esse filtro).

## Perfis de outros nichos
- Temas/roteiros seguem nicho + público + "Evitar" do perfil (o prompt de vídeo/carrossel é só VISUAL; a IA de temas não o lê).
- Público infantil (niche/audience com "criança/infantil/kids") ganha regra de linguagem simples; nichos que não são crime/mistério/história
  usam direções de arte educativas (DIRECTIONS_EDU em design.js). Perfil "Ciência em Lego" = ciência para crianças.

## Imagens por IA (fal.ai)
- `media/aiimages.js`: fal.ai, modelo `settings.falModel` = `fal-ai/z-image/turbo` (~2 s, < 1 centavo/imagem), chave `settings.falKey`.
- Perfil: `imageSource` web (só fotos reais) | ai (só IA) | mix; `imagePrompt` = estilo das imagens (inglês); `aiImages` (0 = auto).
  O roteiro/carrossel pede `ai_images` [{scene|slide, prompt}] e o designer usa as imagens IA em tela cheia; textos vão por cima (IA nunca escreve texto).
- `imageRules` (por perfil) = regras do dono para ESCREVER cada prompt de imagem (ambientação, luz, câmera, 4K); vai só para a IA que escreve.
- `videoMode`: misto (animação em código + imagens IA animadas em camadas, MIX_RULES em motion.js, nunca slideshow) | animacao (sem imagens IA no vídeo).
  A animação é sempre da Nara (HTML/CSS); a fal.ai é SÓ para imagens (o dono não quer vídeo por IA).
- NUNCA usar IA para retratar pessoas reais de casos reais (true crime fica em `web`). Ciência em Lego = `ai`.
- Página: lateral do perfil tem "Pedir imagem por IA" (rota /api/ai-image, salva em data/ia-imagens).

## Agenda, cancelar, organizar
- Horário da agenda = HORA DE POSTAR; a produção começa antes (LEAD em scheduler.js: vídeo 60 min, carrossel 25). Post pronto espera `job.publishAt`
  e sai pelo `jobs.publishDue()` (separado da produção). Horários fixos: `customTimes` (vídeos) e `carouselTimes`.
- Mudar só hoje: `scheduler.editSlot(key,{time|skip})` (state.overrides). Cancelar: `jobs.cancel` (em produção para na próxima etapa).
- Botão "Organizar com IA" (aba ✨ do perfil, `profileSetup.js`): o dono descreve em palavras simples e a IA preenche nicho, público, tom,
  evitar, imageSource/imagePrompt e prompts; guarda `ownerBrief`. Prompt do dono tem PRIORIDADE MÁXIMA sobre as regras gerais nos designers.
- Nara (página/Atom) tem ações cancel_post, set_time, skip_post, organize_profile, ai_image (xiaozhi: nara_cancelar, nara_mudar_horario,
  nara_organizar_perfil, nara_imagem_ia).
- Página do perfil: 3 colunas (abas | configuração | lateral com agenda de hoje, produção e imagem IA); estatísticas na aba Resultados.

## Produto para clientes (dez/2026)
- O dono vai VENDER a Nara: instalar em PCs de clientes. Instalador `install/instalar.ps1` (1 comando: `irm …/install/instalar.ps1 | iex`;
  `.bat` chama o mesmo). Nenhuma chave vai no repositório (repo PÚBLICO; `server/data` no .gitignore). Cliente cola as chaves no painel.
- Guia PDF do passo a passo (Meta com usuário do sistema, TikTok, YouTube, perfis): `docs/Guia-KatCod-Instalacao.pdf` (fonte `docs/guia/guia-katcod.html`,
  gerado pelo Edge com puppeteer). Páginas públicas para Meta/TikTok em `docs/` (privacidade, termos, tiktok-retorno) → GitHub Pages da pasta /docs.
- Painel novo (dez/2026): `web/index.html` + `web/app.css` + `web/app.js` (SPA vanilla, ícones SVG de traço, sem emojis, responsivo).
  Rotas: #/painel #/conteudos #/perfis #/perfil/<id>/<aba> #/gravacoes #/anuncios #/assistente #/ajustes/<aba>. Números do painel: `server/src/dashboard.js` (em state.dash).
- TikTok: `publish/tiktok.js` (Content Posting API, FILE_UPLOAD em partes, creator_info, privacidade escolhida pelo dono, carrossel → vídeo de slides).
  Redirect https = página-ponte `docs/tiktok-retorno.html` que repassa para `http://localhost:8080/oauth/tiktok/callback`. App não auditado = posts "Só eu".
- Anúncios Meta: `ads.js` (campanha ODAX → conjunto com público da IA → criativo do post do IG → anúncio). Só com aprovação na página (confirm:true),
  teto mensal `settings.ads.monthlyCap` (0 = desligado). Registro em `data/ads.json`, números 07:00 e 22:00.
- Token da Meta do dono NÃO tem instagram_manage_insights (por isso views = 0) nem pages_show_list (anúncios precisam). Gerar de novo com as permissões do guia.
- Edição de vídeo gravado: `media/editor.js` (job type `edit`). Pasta `C:\NARA\Gravacoes\<perfil>` (vigiada a cada 2 min) ou upload na página;
  referência de edição em `C:\NARA\Referencias\<perfil>\Edicao` (analisada 1x, cache `refcache-edicao.json`). Groq transcreve → corta silêncios →
  base 1080p → Claude cria camada TRANSPARENTE (vê só texto + 4 fotos de 270 px) → PNGs com alpha → ffmpeg sobrepõe (+ zoom punch-in). ~7 min por 40 s.
  `compose()` refaz só a montagem a partir de `edicao.html`/`edicao.json` sem chamar a Claude.
- A Nara NÃO depende do app Claude aberto: roda pelo atalho Nara.vbs e o Claude Code usa o login salvo em ~/.claude (verificado).

## Pausas
- Pausa geral: Ajustes (settings.paused). Pausa de UM perfil: botão "Pausar perfil" na página do perfil → `enabled:false` +
  `pausedUntil` (AAAA-MM-DD opcional); o scheduler religa sozinho quando a data chega.

## Estado atual / pendências (atualizar sempre)
- Funcionando: Instagram (Reels + carrossel), motor de design e de vídeo animado, xiaozhi conectado (MCP), página com senha.
- Próximos, nesta ordem: página de privacidade/termos → publicar app do Google (YouTube) → TikTok.
- Sugestão em aberto: vídeos de 45–60 s gastam bem menos da assinatura que 170 s.
- Acesso de outro computador (MacBook): o dono usa AnyDesk/TeamViewer para controlar o PC (não quer Tailscale) → abre http://localhost:8080 no próprio PC.
- O dono vazou uma chave Groq no chat: recomendar trocar.

## Cuidados
- Bash do Claude Code colapsa `\\` em heredoc: para editar arquivos com barras invertidas use Write/Edit ou script Python salvo em arquivo.
- O navegador Edge autopreenche a senha da página nos campos de chave — o servidor recusa chave igual ao adminToken.
- Commits terminam com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Marca KatCod (dez/2026)
- O produto agora se chama **KatCod** (antes Nara). Textos do painel, mensagens do servidor, páginas em `docs/` e instalador já usam KatCod. Nomes internos ficaram (pasta `C:\NARA`, `nara.js`, `x-nara-token`, `Nara.vbs`, regra de firewall `Nara 8080`, rede `Nara-Atom`, palavra de ativação do Atom "nara") para não quebrar instalações.
- Painel (`web/`): tema escuro com vidro, paleta #FEFFFC / #D0FF00 / #8116E0, menu central flutuante (embaixo no celular). Logo em `web/logo.svg`, ícone (gatinho) em `web/icon.svg`. Rodapé: © KatCod™ · by @carlosjuniioh.
- Menu: Visão geral, Perfis, Anúncios, Esteira (antiga "Conteúdos", rota `#/esteira`), Assistente, Ajustes. Edição de vídeo fica só dentro do perfil (`#/gravacoes` redireciona).
- Visão geral (`dashboard.js`): seguidores por perfil (com rótulos), curtidas por dia por perfil, "o que faz sucesso" (curtidas médias por post de vídeo x carrossel x imagem, 30 dias), mais e menos curtidos. Visualizações por dia saiu (a Meta não entrega sem instagram_manage_insights).
- Vozes: além das recomendadas, `GET /api/voices/search?q=&lang=&page=` busca no catálogo inteiro do Fish (filtra imitações de pessoas reais e personagens).

## Estilos de animação, economia e instalação por prompt (dez/2026)
- REFERÊNCIA MANDA (pedido do dono, dez/2026): os estilos prontos (`media/animstyles.js`) viraram só NOMES (chips na aba Vídeo, item 4) e só valem quando o perfil NÃO tem referência. Prévias/GIFs dos estilos foram APAGADOS (o dono não gostou). Referências de vídeo/imagem: `refs.js` analisa 1x (folha de 9 quadros em `data/refs-quadros`) e gera uma FICHA DE ESTILO (`bible`, is3d, paleta) que vai para as cenas (`refs.bibleText`) e para o Organizar com IA. Subir referência (painel) ou referência nova sem análise (pasta) chama `profileSetup.reorganizeWithRefs`, que refaz os prompts do perfil com a ficha (automático no máx. 1x a cada 30 min; botão "Refazer prompts" força).
- Bonequinho (`stick`, bgOnly) continua como técnica (KIT `media/stick.js`): IA faz só o cenário + personagens SVG animados por cima. Perfil Capitão de Cristo usa.
- MOTOR 3D (`settings.motor3d`, chave na aba Vídeo item 2; `GET /api/system` detecta a placa): libera Three.js + GSAP locais (node_modules, import map em `libsHead()`), RULES_3D, esforço `claudeScene3dEffort`='medium' e as SKILLS instaladas (`claude -p` com Skill+Read). Cena 3D expõe `window.renderFrame(t)`; GSAP em `window.__tl` (seek). Render com GPU quando o HTML usa WebGL (testado ~144 ms/quadro). Skills: `install/instalar-skills.ps1` (hyperframes, reverse-any-video, threejs-*, gsap-*, frontend-design…) em ~/.claude/skills; o instalador chama.
- Chaves na aba Vídeo: "Mesclar com IA" = `videoMode:'misto'` (liga imageSource mix se estava web; imagens IA recebem a dica do estilo em inglês) e "Só IA" = `videoMode:'ia'` (todas as cenas com imagem IA em tela cheia + textos, sem estilo; IA_RULES em motion.js; `aiimages.enabledFor`).
- ECONOMIA: a etapa das cenas gastava ~70–80 mil tokens de saída (só ~22 mil eram o HTML; o resto era raciocínio). Agora usa `settings.claudeSceneEffort` = 'low' e um KIT de animação pronto (KIT_CSS/KIT_DOC em motion.js: classes `k k-drop`, `k-cam`, `k-type`, `k-draw`… com `--t`/`--d`; o KatCod define `--s` e `--dur` por cena). Conferir gasto em `data/claude-uso.jsonl` (linha "motion designer").
- Instalação em 1 prompt: `docs/prompt-instalacao.txt` (no ar em github.io/naraAi/prompt-instalacao.txt) → o Claude Code do cliente roda o instalador e usa `install/configurar.ps1` (-Senha, -Chave campo -Valor, -Verificar) para salvar senha/chaves via POST /api/settings (`newAdminToken`).
- Modelo de contas: os apps do Google (YouTube) e do TikTok são do DONO (revendedor), verificados uma vez no site dele (arquivos em `docs/`); o cliente só clica Conectar e posta na conta dele. Pendências do dono: publicar/verificar o app do Google + auditoria/cota do YouTube (cota ~6 envios/dia para TODOS os clientes juntos); análise do app do TikTok.
- VERIFICADOR AUTOMÁTICO (`server/src/health.js`, dez/2026): roda ao ligar e a cada 3 h, confere Claude, ffmpeg, Edge, chaves, bibliotecas 3D e CADA perfil ativo (rede conectada, nicho, agenda, chave fal.ai se usa IA, 3 falhas seguidas, referências novas). Problemas viram alertas na Visão geral; corrige sozinho o que dá (ex.: desliga o hotspot do Atom se o PC não suporta). Rota `GET /api/health`.
- Teste sem postar: `POST /api/jobs` com `test:true` (o job termina em "aguardando aprovação" mesmo com autoPost). Referências antigas de imagem já analisadas NÃO são reanalisadas (só vídeo novo/imagem nova gasta Claude).
