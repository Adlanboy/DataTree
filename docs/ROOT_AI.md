# ROOT AI

O assistente executa uma solicitação explícita de cada vez. O servidor controla o destino e monta o contexto a partir da conta autenticada. Nenhum provedor vem habilitado por padrão. A interface indica indisponibilidade quando faltam configurações.

## Configuração do servidor

| Variável | Uso |
| --- | --- |
| `DATATREE_ASSISTANT` | Use `0` para desabilitar toda a API do assistente. |
| `ROOT_AI_URL` | Base do serviço confiável, inclusive prefixo, como `http://127.0.0.1:11434` para Ollama local. Fora de loopback exige HTTPS. Credenciais na URL e redirecionamentos são rejeitados. |
| `ROOT_AI_PROTOCOL` | `ollama` usa `api/chat`. O padrão OpenAI compatível usa `chat/completions` sob a base indicada, normalmente terminada em `/v1`. |
| `ROOT_AI_MODEL` | Nome real de um modelo já instalado ou autorizado. |
| `ROOT_AI_KEY` | Chave Bearer do provedor, somente no ambiente do servidor, quando exigida. |
| `ROOT_AI_IMAGE_MODEL` | Opcional. Requer `images/generations` com PNG, JPEG ou WebP estático em base64. |
| `ROOT_AI_IMAGE_MODE` | `geometry` seleciona ilustrações com o modelo de conversa e saída JSON estruturada. Tem prioridade sobre `ROOT_AI_IMAGE_MODEL`. |
| `ROOT_AI_AUDIO_MODEL` | Opcional. Requer `audio/transcriptions`. As legendas de vídeo também exigem segmentos com tempos e FFmpeg habilitado. |
| `ROOT_AI_DAILY` | Limite móvel por conta em 24 h, padrão 20, valores inteiros de 1 a 500. |
| `FIELD_SECRET` | Segredo persistente do cofre AES-256-GCM. Use uma chave separada do JWT em produção e preserve-a na restauração. |

As opções de imagem por modelo dedicado e de áudio usam o protocolo OpenAI compatível. Os limites são compartilhados com as legendas de vídeo. Cada chamada aceita reserva uma unidade em transação SQLite antes do acesso externo, inclusive em falha do provedor. O limite de solicitações do assistente é de seis por minuto por conta. Em cada processo, há uma chamada ativa por conta e até oito ao todo, com limite de 45 segundos na chamada ao provedor. Custos reais dependem dos modelos, do consumo e do contrato. Avalie a retenção e as condições do fornecedor antes de ativá-lo.

## Fluxo autenticado

- `GET /api/assistant` informa disponibilidade, origem, modelo, tarefas permitidas, cota, seletores e até 25 respostas salvas.
- `POST /api/assistant` recebe `operation`, `question` de até 3 mil caracteres, `consent: true` e `provider` igual à origem exibida. Os identificadores opcionais são `fileId` e `contactId`. Cada alteração de texto, fonte ou preferência de histórico exige nova confirmação na interface. Uma interrupção de rede não repete o envio.
- `PUT /api/assistant/contacts/:id` concede permissão por uma hora com `allow: true` e a origem, ou revoga com `allow: false`. Cada participante precisa consentir. O bloqueio elimina as duas permissões mesmo que o contato seja desbloqueado depois.
- `DELETE /api/assistant/history` apaga respostas salvas e cancela gravações em andamento na instância. A cota consumida permanece. O histórico omite resultados com 30 dias ou mais. A limpeza física das linhas expiradas roda na inicialização e de hora em hora. Backups têm política própria.
- `GET` e `POST /api/assistant/video-captions` consultam disponibilidade e processam um vídeo próprio com consentimento. Consulte [Mídia](MEDIA.md).

| Operação | Dados e limites |
| --- | --- |
| `ask`, `spelling`, `caption`, `profile`, `service`, `spam`, `moderation`, `image` | Somente texto digitado. Moderação reservada a Staff e Dev. Não há punição automática. |
| `find` | Nomes, pastas e etiquetas de até 80 arquivos próprios recentes. |
| `organize` | Metadados dos arquivos próprios e nomes de até 40 pastas existentes. O provedor sugere movimentações por índice. Confira o fluxo de aprovação abaixo. |
| `document`, `transcribe` | Até 12 mil caracteres do texto indexado ou de texto simples de até 512 KB, ou áudio de até 8 MB. Apenas arquivos próprios. |
| `conversation`, `reply`, `translate` | Até 20 mensagens diretas, 500 caracteres por texto. Exclui mensagens ocultas por qualquer participante, apagadas, temporárias, de uso único e criptografadas de ponta a ponta. Tradução sem contato usa o texto digitado. |
| `network` | Apenas a solicitação vai ao provedor. O modelo retorna JSON com `advice` e até seis competências em `terms`. A busca local classifica até 1.500 perfis públicos adultos por profissão e competências e mostra até cinco perfis. Exclui seguidos, suspensos, banidos, bloqueios e restrições. Menores ou usuários sem idade declarada recebem só a orientação textual. |
| `feed` | Busca no feed por expansão semântica. Só a consulta vai ao modelo. O aplicativo exibe até dez resultados clicáveis autorizados. |
| `posts` | Busca guiada pelo modelo nos 30 posts próprios recentes, até 400 caracteres por publicação. Exclui stories, agendamentos futuros e removidos. |

Com `save: true` o servidor salva apenas o texto da resposta, exceto em moderação, conversas, buscas no feed, nos arquivos e nas próprias publicações, propostas de organização, resumos de arquivo e transcrições. A lista de pessoas sugeridas fica fora do histórico. O contexto é tratado como dado não confiável. O modelo não recebe ferramentas para executar ações. A interface mostra texto simples e imagens PNG recodificadas. Revogar acesso pode invalidar a resposta local, mas não desfaz dados já enviados. Evite inserir segredos e dados de terceiros na solicitação.

## Organização com revisão

Crie pelo menos uma pasta de destino na biblioteca. Em **ROOT AI → Organizar biblioteca**, confira os dados que serão enviados e autorize a solicitação. O servidor considera até 80 arquivos recentes e seleciona até 40 destinos dentre as 80 primeiras pastas em ordem de nome. Pastas compartilhadas e subpastas ficam de fora. O provedor recebe os nomes, pastas e etiquetas numerados, sem conteúdo ou identificadores internos.

A resposta esperada do modelo é JSON com a lista `moves` de até 20 pares de índices inteiros de arquivo e destino. O servidor rejeita índices inexistentes e arquivos repetidos. Os nomes exibidos na revisão vêm da biblioteca do titular. A proposta não executa nenhuma mudança. A tela começa sem itens marcados e permite descartar a proposta ou confirmar só os selecionados.

A confirmação usa `POST /api/assistant/organize` com `planId`, `confirm: true` e `selected`, uma lista de posições distintas na proposta, numeradas a partir de zero. O servidor recupera os arquivos e destinos pelo plano daquela conta, revalida titularidade, metadados, pasta e compartilhamentos e aplica a seleção em uma transação SQLite. Qualquer conflito impede todo o lote. A confirmação não consome outra unidade da cota de IA. Em caso de desconexão, confira a biblioteca antes de solicitar uma nova proposta.

A proposta é de uso único e fica em memória por até dez minutos. Uma instância mantém até 512 propostas, uma por conta. Reinício ou troca de instância pode invalidar uma revisão aberta. A movimentação preserva a visibilidade e permissões diretas de cada arquivo.

## Pesquisar publicações do feed

Escolha **Pesquisar publicações do feed** e descreva o assunto. Ao confirmar, a API envia a solicitação ao provedor sem anexar publicações, perfis ou identificadores. O modelo retorna um objeto JSON com `terms`, de uma a oito frases curtas com até 48 caracteres cada. O servidor rejeita formatos inválidos e usa os termos validados como frases literais no índice local SQLite FTS5. A classificação usa BM25 e desempata por data. É uma busca lexical com expansão semântica de termos, sem índice vetorial. A cobertura depende dos termos sugeridos, do idioma e do texto indexado.

A consulta ocorre após o retorno do provedor. Aplica a visibilidade do feed, bloqueios, filtros, silenciamentos e restrições. Exclui publicações ocultadas, removidas, sensíveis, stories e agendamentos futuros. As correspondências aparecem entre « » no trecho da publicação. O link abre o endereço interno da publicação em nova aba e a API exige de novo acesso à publicação. Alterar a consulta remove a lista exibida. Os resultados não entram no histórico de respostas, mesmo com `save: true`. O contador de uso continua ativo.

A opção **Pesquisar meus posts** permanece disponível em separado. Ela requer consentimento para envio de trechos das próprias publicações.

## Verificação

Na raiz, execute os comandos a seguir.

```sh
node --test server/test/assistant.test.js server/test/security.test.js
(cd client && node --loader ./src/test/jsx-loader.js src/test/assistant.test.jsx)
```

Os testes usam contas temporárias, SQLite, provedores HTTP controlados em loopback e DOM simulado. Exercitam autorização, cotas, isolamento, revogação, histórico, indisponibilidade, imagens e despacho de tarefas. A qualidade linguística, a compatibilidade de modelos reais e os termos comerciais de provedores externos precisam de validação específica.

Para documentos que dependem da indexação, a API abre o texto do titular somente na operação autorizada e confere a revisão após o retorno do provedor. Remover ou refazer o índice enquanto o pedido estiver em trânsito invalida a resposta. Isso não recupera conteúdo já enviado com consentimento. O titular ainda pode autorizar o uso direto do original de texto simples de até 512 KB sem indexação.

Em `find` e `posts`, o servidor confere novamente os identificadores e os dados selecionados após a inferência. Uma alteração na seleção invalida a resposta com HTTP 403, inclusive em caso de remoção ou renomeação. Uma seleção vazia falha antes de consumir a cota. Os identificadores usados nessa verificação ficam no servidor.

## Segurança de sugestões

Para spam e revisão por Staff, o modelo escolhe uma categoria em JSON. A API valida a categoria e fornece o alerta correspondente, sem renderizar instruções livres do modelo, tomar decisões disciplinares nem gravar a resposta bruta. `ROOT_AI_STRUCTURED=1` ativa a restrição por esquema no provedor quando compatível com JSON Schema no protocolo OpenAI ou Ollama. A mesma opção restringe a estrutura de termos do feed, sugestões profissionais e propostas de organização. A validação no servidor permanece obrigatória em ambos os modos. A perda do papel de Staff ou Dev durante a revisão invalida a resposta. Provedores sem suporte ao formato solicitado podem devolver erro.

Rascunhos de resposta e atendimento passam por um filtro de pedidos de senha, endereços web e números de três ou mais dígitos ausentes na entrada. Para conversas em português com destino explícito em inglês, um glossário de dias da semana ajuda a evitar a conversão indevida de um dia em um número. O servidor recusa uma resposta que omita um desses dias. Os filtros podem rejeitar texto legítimo e não cobrem toda fraude, erro de tradução ou informação inventada. Confira o texto antes de utilizá-lo.

## Teste opcional de inferência local

O ensaio usa a distribuição oficial de llama.cpp b13418 e Qwen2.5-0.5B-Instruct Q4_K_M. Os arquivos ficam fora do repositório. Confira a integridade antes de executar. O SHA-256 do modelo usado foi `74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db`.

```sh
llama-server --model qwen2.5-0.5b-instruct-q4_k_m.gguf --alias qwen-local --host 127.0.0.1 --port 18887 --ctx-size 4096 --threads 3 --parallel 1 --temp 0 --seed 42 --no-webui
```

Com o servidor em execução e o Chromium disponível para Playwright, use outro terminal na raiz.

```sh
npm run build
npm --prefix client run e2e:root-local
```

O comando cria um piloto descartável em porta aleatória e usa dados sintéticos. Não requer credenciais nem acessa a base do operador. O teste imprime trechos para revisão qualitativa. A aprovação dos casos especificados não mede acurácia geral.

## Ilustrações no modelo local

Com `ROOT_AI_IMAGE_MODE=geometry`, escolha **Criar ilustração geométrica**. Descreva as formas, cores e posições. Autorize a solicitação e confira a imagem antes de baixá-la. O modelo define a composição em JSON. O servidor permite até 12 formas (círculo, quadrado, triângulo ou losango), 12 cores e coordenadas inteiras de 0 a 100. O renderizador só aceita esses valores e devolve PNG de 512 × 512. Uma resposta inválida ou vazia resulta em indisponibilidade. Imagens não entram no histórico. O provedor recebe a solicitação e o uso consome uma unidade da cota.

O teste `e2e:root-local` habilita esse modo no piloto de teste. Confere a cor, a forma pelos pixels e a integridade dos downloads em dois pedidos. O modelo pequeno pode interpretar mal a disposição e a cor. O modo geométrico é adequado para ícones e desenhos simples. A opção de modelo de imagem dedicado continua independente e requer validação com o fornecedor escolhido.

## Voz e legendas em loopback

No chat, **Transcrever meu áudio** permite ao remetente enviar um áudio próprio de até 8 MiB para o provedor exibido. Ao abrir, a interface consulta apenas a disponibilidade em `GET /api/assistant/audio`. O envio exige uma segunda ação. Em `POST /api/assistant`, use `operation=transcribe` e um único identificador, `messageId` para o anexo enviado ou `fileId` para a biblioteca própria. O servidor recusa por mensagem áudios recebidos de terceiros, temporários, de uso único, protegidos, ocultos e revogados. Os controles de leitura são repetidos antes e depois da inferência. A transcrição não fica no histórico. Fechar o painel cancela a espera local e não recolhe dados já enviados.

O ensaio de voz usa [whisper.cpp v1.8.3](https://github.com/ggml-org/whisper.cpp/tree/v1.8.3), FFmpeg, Chromium e o modelo inglês `ggml-tiny.en.bin` de ggerganov/whisper.cpp, SHA-256 `921e4cf8686fdd993dcd081a5da5b6c365bfde1162e72b08d75ac75289920b1f`. Na pasta do whisper.cpp com o modelo em models, execute em ambiente de teste isolado.

```sh
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release -DWHISPER_BUILD_TESTS=OFF
cmake --build build --target whisper-server -j 3
build/bin/whisper-server -m models/ggml-tiny.en.bin --host 127.0.0.1 --port 18888 --inference-path /v1/audio/transcriptions --no-gpu --no-language-probabilities -t 3
```

Em outro terminal no DataTree, após o build, rode `npm --prefix client run e2e:speech -- /caminho/whisper.cpp/samples/jfk.wav`. O teste verifica o hash da amostra pública, cria um vídeo de fundo preto com a mesma fala e inicia um piloto temporário. Encerre o servidor de teste após o uso. Não o exponha publicamente. O modelo utilizado só processa inglês. Em operação, configure um provedor multilíngue compatível, com suporte aos formatos gravados pelos dispositivos e controle de acesso. O ensaio não atesta a qualidade em português.

### Rascunhos de conversa e atendimento

`reply` exige dois textos distintos, em `direta` e `cordial`. A resposta para a interface continua em `answer`, com uma linha em branco entre as sugestões. `service` classifica a solicitação em `pedido`, `troca`, `pagamento`, `suporte` ou `outro`. Para as quatro primeiras categorias, o servidor descarta o texto livre do modelo e retorna uma mensagem revisada, indicada por `template`. Para outra intenção, o rascunho gerado passa pela validação textual. Nenhuma dessas operações envia mensagens automaticamente. Confira o sentido e a adequação ao contexto antes de usar. O provedor precisa retornar JSON mesmo quando não oferece decodificação restrita.
