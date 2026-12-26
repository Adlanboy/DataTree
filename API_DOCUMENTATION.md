# API DataTree

O piloto expõe a origem local `http://localhost:3001`. Use HTTPS fora de loopback. O contrato OpenAPI 3.1 autenticado de cada instância está em `GET /api/openapi.json`. O documento enumera rotas registradas por caminho textual e inclui os corpos principais. A documentação de payloads e respostas ainda é parcial. O contrato deve ser lido em conjunto com os controles de permissão dos módulos.

Em **Configurações → Segurança e dispositivos → Referência da API**, busque por método e rota. A tela exibe até 12 resultados de cada vez e permite baixar o contrato inteiro da instância. Cada operação possui um `operationId` único. A resposta do endpoint reflete as opções de cadastro, chamadas e assistente. As permissões são verificadas em cada operação.

Para obter uma referência da configuração padrão sem abrir um servidor, rode `npm --prefix server run --silent openapi > /tmp/datatree-openapi.json` em Linux. O comando usa armazenamento temporário e não acessa o banco do piloto. Rotas condicionadas à configuração de Google ou passkeys podem aparecer apenas no documento da instância configurada.

## Idioma de erros

O cliente envia o idioma da interface em `Accept-Language`. A API atende português brasileiro e inglês, com português como padrão. Respostas de erro traduzíveis incluem `Content-Language` e `Vary: Accept-Language`. As traduções abrangem mensagens fixas e modelos de campos conhecidos. Mensagens não catalogadas permanecem no idioma original. Para decisões programáticas use o status HTTP e `code` quando disponível. O texto de `error` pode variar. O motivo de moderação em `reason` é preservado.

## Sessão

Envie JSON com `Content-Type: application/json` e, para operações privadas, `Authorization: Bearer <token>`. Nunca inclua o token na URL. O limite JSON é 2 MiB. Arquivos usam multipart ou blocos binários. Em uma resposta 204 não há corpo para interpretar.

| Chamada | Uso |
|---|---|
| GET /api/health e GET /api/ready | Saúde do processo e disponibilidade da base migrada. |
| GET /api/auth/options e GET /api/auth/methods | Cadastro por convite, email, Google e passkeys configurados. |
| POST /api/auth/register | `name`, `username`, `email`, `password` e eventual `inviteCode`. Cria conta comum. |
| POST /api/auth/login | Email e senha. Se o servidor devolver `OTP_REQUIRED`, exija um novo código e envie no campo `otp`. A resposta de sucesso inclui token e usuário. |
| POST, PUT e DELETE /api/me/identity-proof | Com `consent=true`, gere o desafio. `ageConsent` é opcional e separado. Use PUT com `proof` assinado e DELETE para remover o selo. [Contrato do verificador](docs/IDENTITY.md). |
| GET /api/me e GET /api/me/security | Identidade autenticada, sessões e eventos. |
| DELETE /api/me/security/sessions/:id | Revoga uma sessão da própria conta. |
| GET /api/me/export | Exporta dados do titular. Proteja o arquivo baixado. |
| GET /api/operations | Métricas do processo e disponibilidade de opções. Somente Dev. |

## Conteúdo e sincronização

| Chamada | Contrato |
|---|---|
| GET /api/feed e POST /api/posts | Consultar feed ou publicar com `content`, arquivo próprio opcional em `fileId` e descrição `imageAlt`. Veja [feed](docs/FEED.md). |
| GET /api/public/cards/:username | Cartão público conforme regras de visibilidade. [Perfil e localização](docs/IDENTITY.md). |
| PUT /api/me/chat-key e GET /api/messages/:contact/keys | Cadastre apenas a chave pública em `publicKey`. Confira as impressões por um canal independente. Só ofereça prazo protegido com `supportsExpiry=true`. |
| POST /api/messages/:contact/sealed | `nonce` hexadecimal de 32 caracteres, `ciphertext` e `attachment` opcional em ASCII armor. `expiresAt` opcional em UTC ISO com milissegundos, futuro de até 24 h, também no conteúdo assinado. Repetir o mesmo envelope não renova o prazo. |
| GET /api/messages/:contact/sealed/:id/attachment | Anexo protegido do participante autorizado. A API nega acesso se houver remoção ou expiração. |
| GET /api/conversations e POST /api/messages | A prévia mantém `lastText` e indica em `lastKind` se é texto pessoal (`text`) ou aviso (`attachment`, `sealed`, `removed`). Envie `to`, `text`, `replyToId` ou `attachmentFileId` conforme o caso. `ttl` em segundos admite 60, 3600 ou 86400 para texto simples. Preserve a mesma chave hexadecimal de 32 caracteres em `X-Message-Key` ao repetir uma tentativa. |
| POST /api/messages/upload | Multipart com `file`, `to`, legenda em `text` e `once=1` para mídia de uso único. |
| POST /api/messages/once/:id/consume | Só o destinatário, após confirmação. Consumo irreversível mesmo se a rede cair. Não repetir automaticamente. |
| GET /api/notifications e PUT /api/notifications/:id/read | Lista da sessão e leitura individual. Os destinos internos mantêm a autorização do recurso. |
| GET /api/spaces | Participações e convites. Veja [rotas dos espaços](docs/SPACES.md) e [extensões](docs/EXTENSIONS.md). |
| GET /api/spaces/:id?kind=event | Agenda por data de início UTC e ID crescentes. Passe `next` em `before` para avançar. A exportação iCalendar cobre os eventos visíveis da página atual. |
| GET /api/v1/spaces | Diretório público optativo com até 50 espaços por página. Use `next` como parâmetro `before` na página seguinte. |
| GET e POST /api/assistant | Disponibilidade e tarefa consentida. Consulte [ROOT AI](docs/ROOT_AI.md) antes de implementar um consumidor. |

Para eventos, abra WebSocket em `/api/live` e envie o token puro no primeiro quadro de texto dentro de cinco segundos. A conexão recebe sinais de atualização. Recarregue os recursos com autorização e revalide a sessão após reconectar. SSE está disponível em `GET /api/events` com cabeçalho Bearer. A sinalização de voz, vídeo e tela está descrita em [conversas](docs/CHAT.md).

## Arquivos e mídia

1. Envie `POST /api/files/upload` com multipart, campo `file` de até 50 MiB e visibilidade explícita. A chave opcional `X-Upload-Key` é hexadecimal de 32 caracteres e tem escopo por conta.
2. Para retomada, abra `POST /api/upload-parts/:key` com nome, tipo e tamanho em `name`, `type` e `size`. Use `PUT /api/upload-parts/:key/:offset` com `application/octet-stream` e blocos de 1 MiB, exceto o último. Confirme a posição com o servidor. Finalize com `POST /api/files/upload/:key/finish` ou cancele com `DELETE /api/upload-parts/:key`.
3. Para reprodução, solicite `POST /api/files/:id/stream` com Bearer. Use a URL relativa devolvida e o cookie HttpOnly restrito àquele caminho em requisições GET com Range. O servidor verifica o acesso a cada trecho.
4. Consulte `GET /api/library` para cotas, concessões e recebidos. O editor de TXT obtém a revisão base em `GET /api/library/received/:id/text` e envia texto e base por POST. O titular revisa a proposta por `GET /api/library/:id/edits/:proposal`. [Versões](docs/VERSIONS.md) e [documentos](docs/OFFICE.md) detalham os limites.

## Erros e recuperação

Trate 400 como entrada inválida, 401 como sessão ausente ou expirada, 403 como permissão negada, 404 como recurso indisponível, 409 como conflito de revisão, 413 como excesso de tamanho e 416 como intervalo inválido. Em 429 respeite `Retry-After` quando presente. Em 503 preserve o rascunho e mostre indisponibilidade. Não repita automaticamente chamadas de IA, ações destrutivas ou envios sem chave de idempotência. Use `X-Request-ID` para correlacionar falhas sem registrar dados privados.

Para encaminhar uma mensagem comum, envie a `POST /api/messages` o destinatário `to`, o texto exibido em `text`, a referência `forwardId` e a escolha booleana `forwardFile`. Reutilize o mesmo `X-Message-Key` em tentativas do mesmo envio. O servidor resolve o arquivo autorizado pela referência e recusa combinações com resposta, anexo avulso ou expiração. Um conflito na origem exige recarregar a conversa. O envio de uma cópia não altera a permissão do original.

### Índice de documentos

`GET /api/library` inclui `indexed`, uma lista de IDs do titular. `POST /api/library/:id/extract` processa o documento, protege o texto e devolve a prévia. `POST /api/library/search` recebe `query` e devolve até cem nomes e identificadores do titular. `DELETE /api/library/:id/index` requer a mesma sessão autenticada do titular, responde 204 inclusive se não houver texto e 404 para arquivo indisponível ou de terceiros. Remove o índice, preserva o arquivo e impede a conclusão de uma extração concorrente.

## Recursos de punições

- `POST /api/auth/appeal` recebe email, password, otp quando habilitado e message de até 1500 caracteres. Só uma conta restrita com credenciais válidas pode abrir seu próprio recurso. Há um recurso aberto por conta.
- `POST /api/auth/appeal/status` exige nova prova da conta restrita, sem o campo message. Retorna appeal nulo ou o último registro com createdAt, reviewedAt e decision. Após a liberação, o titular consulta o mesmo resultado em `GET /api/me/security`. Os horários são em milissegundos desde a época Unix.
- `GET /api/appeals` lista até 100 recursos para Dev com prioridade aos abertos. `PATCH /api/appeals/:id` registra uma única decisão de até 500 caracteres. Apenas `shareDecision: true` autoriza exibir o texto ao titular. A interface atual envia esse sinal e avisa o revisor. A medida aplicada continua sob controle da Moderação.

O contrato omite rotas de cadastro, chamadas e assistente desativadas pelo operador. Em `/api/operations`, `serverErrors` conta respostas 5xx e `interrupted` conta interrupções. Por compatibilidade, `errors` e `apiErrors` mantêm a soma dos dois. `recent` traz até 20 amostras em ordem decrescente com data, identificador, método, modelo da rota, duração e status HTTP. Uma interrupção tem status nulo.

## Passes de teste por canal

Sob `/api/spaces/{spaceId}/subscription`, o PUT aceita `creatorId` e `cents`. Com o [checkout de canais](docs/COMMERCE.md) habilitado, o aceite de uma oferta paga cria somente o pedido. O membro encontra o próprio `channelCheckout.order` no detalhe do canal.

- GET `/api/spaces/account?passes=1` pode incluir `passes.pending` com os pedidos de canal do próprio usuário ainda acessíveis no ambiente de teste. Cada item traz `id` do canal, `name`, `owner`, `cents`, `expiresAt` e `started`. Ao abrir o canal, confira novamente a oferta. A listagem não fornece identificadores de sessão, pedidos ou links do provedor.
- POST `/checkout/{order}/verify` cria ou consulta a sessão de teste. Retorna 200 com `id` e `url` enquanto aberta, 204 ao conceder o passe, 409 para pedido obsoleto e 503 se a confirmação não puder ser verificada. Releia o canal se a resposta se perder.
- DELETE `/checkout/{order}` cancela somente o pedido indicado. DELETE na raiz da assinatura encerra o acesso e o pedido pendente.

## Mensagens agendadas

POST `/api/messages/{contact}/schedule` exige `X-Message-Key` com 32 caracteres hexadecimais minúsculos, `text` de até 5.000 caracteres e `sendAt` em data e hora ISO, entre cinco segundos e 90 dias no futuro. Um mesmo pedido pendente pode ser repetido com a mesma chave e os mesmos parâmetros. O envio de outros dados para a chave retorna 409. GET lista somente os agendamentos do remetente autenticado para aquele contato. Um item impedido tem `failed=1`. Falha de autenticação do texto devolve o texto vazio. DELETE `/api/messages/schedule/{id}` cancela o item do titular.

### Réplicas após restaurar o piloto

Em GET `/api/library`, o indicador opcional `replicas.restored` sinaliza que a preferência anterior está suspensa. Tanto `enabled` quanto `accepted` ficam falsos. Somente após escolha explícita do titular e com destino configurado, PUT `/api/library/replicas` com `{"enabled":true}` cria uma fila nova para a biblioteca local. A operação não gerencia objetos da instalação anterior.

### Intervalos da réplica privada

GET `/api/files/{id}/download` aceita um intervalo de bytes, por exemplo `Range: bytes=0-1023`, com o mesmo token Bearer do download comum. Se faltar o original local e houver uma réplica indexada e autorizada, somente o titular pode usar essa origem. HEAD consulta os metadados sem transferir o objeto. Ao habilitar `DATATREE_S3_STREAM_DOWNLOADS=1`, GET sem Range também pode usar a réplica indexada, com status 200, Content-Length e validação a cada 512 KiB. A resposta 206 inclui Content-Range. A réplica rejeita intervalos múltiplos ou inválidos com 416. Sem validador para If-Range, o servidor pode retornar o objeto inteiro. Recomece pelo último byte recebido somente com uma versão conhecida. Uma falha de integridade ou a revogação no meio da leitura interrompe a resposta.

### Cancelamento de passe em ambiente de teste

`DELETE /api/spaces/{spaceId}/subscription` aceita o objeto JSON com `cents` e `expiresAt` obtidos de `GET /api/spaces/account?passes=1`. Use a sessão do participante. A confirmação retorna 204. Se o preço aceito ou a validade da assinatura divergirem, a resposta é 409 e nada é cancelado. Clientes anteriores ainda podem enviar a requisição sem corpo. O endpoint só atua no ambiente de teste.
