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
| `ROOT_AI_IMAGE_MODEL` | Opcional. Requer `images/generations` com resposta base64. |
| `ROOT_AI_AUDIO_MODEL` | Opcional. Requer `audio/transcriptions`. As legendas de vídeo também exigem segmentos com tempos e FFmpeg habilitado. |
| `ROOT_AI_DAILY` | Limite móvel por conta em 24 h, padrão 20, valores inteiros de 1 a 500. |
| `FIELD_SECRET` | Segredo persistente do cofre AES-256-GCM. Use uma chave separada do JWT em produção e preserve-a na restauração. |

As opções de imagem e áudio usam o protocolo OpenAI compatível. Os limites são compartilhados com as legendas de vídeo. Cada chamada aceita reserva uma unidade em transação SQLite antes do acesso externo, inclusive em falha do provedor. O limite de solicitações do assistente é de seis por minuto por conta. Em cada processo, há uma chamada ativa por conta e até oito ao todo, com limite de 45 segundos na chamada ao provedor. Custos reais dependem dos modelos, do consumo e do contrato. Avalie a retenção e as condições do fornecedor antes de ativá-lo.

## Fluxo autenticado

- `GET /api/assistant` informa disponibilidade, origem, modelo, tarefas permitidas, cota, seletores e até 25 respostas salvas.
- `POST /api/assistant` recebe `operation`, `question` de até 3 mil caracteres, `consent: true` e `provider` igual à origem exibida. Os identificadores opcionais são `fileId` e `contactId`. Cada alteração de texto, fonte ou preferência de histórico exige nova confirmação na interface. Uma interrupção de rede não repete o envio.
- `PUT /api/assistant/contacts/:id` concede permissão por uma hora com `allow: true` e a origem, ou revoga com `allow: false`. Cada participante precisa consentir. O bloqueio elimina as duas permissões mesmo que o contato seja desbloqueado depois.
- `DELETE /api/assistant/history` apaga respostas salvas e cancela gravações em andamento na instância. A cota consumida permanece. O histórico omite resultados com 30 dias ou mais. A limpeza física das linhas expiradas roda na inicialização e de hora em hora. Backups têm política própria.
- `GET` e `POST /api/assistant/video-captions` consultam disponibilidade e processam um vídeo próprio com consentimento. Consulte [Mídia](MEDIA.md).

| Operação | Dados e limites |
| --- | --- |
| `ask`, `spelling`, `caption`, `profile`, `service`, `spam`, `moderation`, `image` | Somente texto digitado. Moderação reservada a Staff e Dev. Não há punição automática. |
| `find`, `organize` | Nomes, pastas e etiquetas de até 80 arquivos próprios recentes. Organização é uma sugestão, sem movimentação automática. |
| `document`, `transcribe` | Até 12 mil caracteres do texto indexado ou de texto simples de até 512 KB, ou áudio de até 8 MB. Apenas arquivos próprios. |
| `conversation`, `reply`, `translate` | Até 20 mensagens diretas, 500 caracteres por texto. Exclui mensagens ocultas por qualquer participante, apagadas, temporárias, de uso único e criptografadas de ponta a ponta. Tradução sem contato usa o texto digitado. |
| `network` | Apenas a solicitação vai ao provedor. O modelo retorna JSON com `advice` e até seis competências em `terms`. A busca local classifica até 1.500 perfis públicos adultos por profissão e competências e mostra até cinco perfis. Exclui seguidos, suspensos, banidos, bloqueios e restrições. Menores ou usuários sem idade declarada recebem só a orientação textual. |
| `posts` | Busca guiada pelo modelo nos 30 posts próprios recentes, até 400 caracteres por publicação. Exclui stories, agendamentos futuros e removidos. |

Com `save: true` o servidor salva apenas o texto da resposta, exceto em conversas, resumos de arquivo e transcrições. A lista de pessoas sugeridas fica fora do histórico. O contexto é tratado como dado não confiável. O modelo não recebe ferramentas para executar ações. A interface mostra texto simples e imagens PNG recodificadas. Revogar acesso pode invalidar a resposta local, mas não desfaz dados já enviados. Evite inserir segredos e dados de terceiros na solicitação.

## Verificação

Na raiz, execute os comandos a seguir.

```sh
node --test server/test/assistant.test.js server/test/security.test.js
(cd client && node --loader ./src/test/jsx-loader.js src/test/assistant.test.jsx)
```

Os testes usam contas temporárias, SQLite, provedores HTTP controlados em loopback e DOM simulado. Exercitam autorização, cotas, isolamento, revogação, histórico, indisponibilidade, imagens e despacho de tarefas. A qualidade linguística, a compatibilidade de modelos reais e os termos comerciais de provedores externos precisam de validação específica.
