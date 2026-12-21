# Publicações, stories e controles do feed

O editor do feed permite selecionar um arquivo próprio, descrever uma imagem e abrir as opções de publicação. Nesse painel ficam público, lugar, prazo do story, aviso de conteúdo sensível, agendamento, fotos extras e enquete. O salvamento automático exige adesão e pausa ao perder conexão. A revisão do rascunho é conferida na mesma transação que publica o conteúdo.

## Regras de acesso

Para menores declarados, a API recusa marcações de lugar em publicações comuns, agendadas e stories. O editor preserva o texto de rascunhos antigos e omite o lugar no envio. O servidor suprime a marcação de publicações anteriores na leitura, sem alterar o registro original.

- O público padrão respeita o perfil. Amigos mútuos exigem que as duas contas se sigam. Melhores amigos também precisam estar na lista privada do autor. Alterar uma relação afeta próximas consultas, inclusive de citações, salvos e comentários.
- O servidor verifica o acesso antes da paginação. Posts agendados ficam disponíveis na data definida, sem um processo de envio em segundo plano. Um story permanece visível por 24 horas a partir da publicação. O autor pode rever o arquivo e manter ou remover um destaque. Consumir o conteúdo antes da expiração não impede cópias.
- A visibilidade de cada arquivo é independente. Um arquivo público continua público mesmo ao ser anexado a um story ou post restrito. Uma imagem privada fica de fora das consultas de terceiros. A interface avisa sobre a diferença.
- O proprietário pode convidar um amigo mútuo com acesso. Depois de aceitar, o coautor pode revisar o texto e a descrição de uma imagem acessível. Só o proprietário pode apagar a publicação. É possível retirar o convite ou sair da coautoria.
- Uma citação conserva o comentário novo e busca o texto original conforme o acesso atual de cada leitor. O aviso de conteúdo sensível é uma classificação manual, com revelação voluntária. A busca omite esse conteúdo.
- Em Configurações, a seção de perfis silenciados permite definir até 30 termos de 2 a 80 caracteres e restringir perfis. A comparação de texto normaliza caixa e acentos, inclusive para trechos de palavras. Restrições ocultam os comentários desse perfil nas publicações do titular para terceiros e para o titular, preservando a visão do próprio comentarista. Novos avisos de interações dele no feed são suprimidos. A remoção da restrição restaura as consultas.
- O histórico usa o último registro por par de conta e publicação. No navegador, a leitura é registrada após 1,2 s com pelo menos 25% do artigo visível na aba ativa. O histórico, o arquivo e as listas de ocultas e agendadas não geram leituras automáticas. O proprietário vê o total agregado de leitores distintos, excluindo a própria conta. Limpar o histórico remove a contribuição anterior ao alcance. Essa métrica é informativa e pode ser afetada por chamadas diretas ou por falhas de conexão.

## API autenticada

Todos os caminhos abaixo começam por `/api`. Envie o token de sessão em `Authorization` pelo cliente do DataTree.

| Operação | Contrato |
| --- | --- |
| GET /feed e /feed/head | `scope` aceita community, following, interests, stories, archive, highlights, scheduled, hidden, history ou uma hashtag codificada. A paginação usa `before` com o valor de X-Next-Cursor. |
| GET /feed/preferences | Interesses, melhores amigos e dez assuntos de maior frequência nos últimos sete dias que o leitor pode consultar. |
| PUT /feed/interests | `topics` contém até 20 assuntos. |
| PUT /feed/friends e DELETE /feed/friends/{id} | Inclusão por `username` e remoção pelo identificador. |
| POST /posts | Além do texto ou arquivo principal, aceita `audience` (profile, friends ou close), `story`, `sensitive`, `place`, `publishAt` (ISO UTC até 365 dias), `quoteId`, `poll` (2 a 6 opções) e `images` (até nove pares id e alt adicionais). |
| PUT /posts/{id}/vote | `position` começa em zero. Novo voto da mesma conta substitui a escolha anterior. |
| PUT /posts/{id}/highlight | `enabled` fixa ou retira o story dos destaques. |
| PUT ou DELETE /posts/{id}/hidden | Oculta um item ou desfaz a ocultação no feed. |
| PUT ou DELETE /posts/{id}/collaboration | Convite por `username`, aceite por `accept` verdadeiro ou remoção. |
| PUT /posts/{id}/view e DELETE /me/post-history | Registra uma leitura ou limpa o histórico do titular. |
| POST /posts/{id}/comments | O texto é obrigatório. `fileId` indica uma imagem ou GIF próprio e `parentId` identifica o comentário respondido. |
| PUT ou DELETE /posts/{id}/comments/{commentId}/like e /pin | Curtidas e fixação de um comentário principal pelo autor do post. |
| GET ou PUT /me/feed-filters | Consulta preferências ou substitui a lista `terms`. |
| PUT /me/feed-restrictions e DELETE /me/feed-restrictions/{id} | Restrição privada por `username` e remoção pelo identificador. |

## Cobertura e limites

Os testes de API cobrem SQLite temporário, autorização, revogação, confirmações concorrentes, rejeição atômica e reexecução da migração. Os testes da interface usam JSDOM e respostas controladas. O roteiro Playwright usa navegador, API e banco reais de teste. Validação local não equivale a homologação comercial.

| IDs | Escopo testado |
| --- | --- |
| 46, 47, 54, 58, 59, 60, 61, 71 | Galeria de imagens e descrições, edição com versão, coleções, respostas, curtidas, fixação e mídia em comentários. |
| 48, 49, 52, 53, 62, 63, 64, 65, 66 | Índice de assuntos atualizado na edição, links e menções, relações mútuas, citações, ordem temporal e filtros de interesse. |
| 50, 51, 56, 57 | Prazos testados com relógio do servidor e registros datados, destaques, salvamento automático opcional e conflitos de versão. |
| 55, 67, 68, 69, 70, 72 | Votos concorrentes, ocultação individual, aviso de sensibilidade, aceite e revogação de edição, leitura e total agregado. |
| 201, 210 | Controles pessoais para interações e texto no feed. A regra não inspeciona imagens, áudio ou conversas. |

As menções de posts agendados ficam navegáveis ao publicar, sem disparo diferido de notificações. O feed Comunidade considera a data da repostagem mais recente. Seguindo usa exclusivamente a criação e inclui o próprio titular. A retenção do histórico exige revisão de privacidade antes do lançamento.

Comandos a partir da raiz, depois da instalação das dependências e do build do cliente.

```sh
cd server && node --test test/feed.test.js test/api.test.js
cd ../client && node --loader ./src/test/jsx-loader.js --test src/test/feed.test.jsx src/test/ui.test.jsx
npx --no-install playwright test feed.spec.js
```
