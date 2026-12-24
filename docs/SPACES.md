# Espaços, colaboração e comércio

Abra **Espaços** ou `/?space=new`. A criação é privada por padrão. Escolha grupo, comunidade, equipe, projeto, canal ou loja. O link `/?space=<uuid>` abre o espaço após autenticação. Cada participante precisa aceitar seu convite. Em espaços públicos, qualquer conta elegível pode entrar. Quem criou o espaço pode remover participantes. Somente o responsável publica em canais e lojas.

## Uso

- Em **Participantes**, convide por nome de usuário. A aplicação verifica a política de mensagens e os bloqueios inclusive ao aceitar um convite pendente. Quando há uma conta protegida, convites, atribuições de tarefas a terceiros e propostas de transferência exigem vínculo mútuo e aprovação da conta protegida. A revogação não remove participantes existentes. Um convite privado mostra o resumo do espaço antes do aceite. Não libera participantes nem publicações.
- Publique uma mensagem, enquete de duas a oito opções, atividade, evento ou vaga. Vincule arquivos e vídeos da biblioteca ou cole o link de uma publicação. O acesso original é reavaliado na leitura. Nenhuma permissão da biblioteca é ampliada pela simples referência.
- Escolha **Criar tarefa** em uma mensagem para preservar a referência no mesmo espaço. Responsável, autor e proprietário podem concluir e reabrir a tarefa. Ao criar um projeto a partir de um grupo, o servidor envia convites individuais e mantém o histórico no grupo original.
- Filtre por evento para ver a agenda em ordem de data na página atual. O arquivo iCalendar usa UTC e pode ser importado em outro calendário. O mapa usa o campo de cidade, sem coordenadas individuais. A busca local exclui perfis marcados como menores.
- Consulte **Catálogo** para encontrar vagas, eventos futuros, serviços e produtos de espaços públicos. A publicação no catálogo exige confirmação explícita. Em cada loja, o responsável configura nome, descrição, cidade e ofertas. Uma conta participante pode avaliar um serviço com uma a cinco estrelas ou retirar a avaliação. A opinião de um participante não comprova contratação.
- **Meu painel** apresenta estatísticas da própria conta e permite registrar ou retirar uma indicação. A adesão ao programa de criadores identifica os canais da conta.
- Na extensão GitHub, o responsável vincula um repositório público no formato `organização/projeto`. A consulta manual envia o caminho para a API de repositórios do GitHub. O destino é fixo, redirecionamentos são recusados e o servidor revalida a participação após a resposta. A extensão não recebe credenciais GitHub.

## Transferir propriedade

O proprietário escolhe um membro em **Transferir propriedade** e confirma senha e segundo fator, quando ativo. A proposta vale 24 horas. O destinatário também confirma suas credenciais para aceitar. Ambos podem cancelar. Remover o destinatário, sair ou bloquear a outra pessoa invalida a proposta. O servidor verifica novamente a propriedade, a participação e a validade da proposta dentro de uma transação.

O novo responsável assume a administração e o anterior continua como participante. Convites pendentes, adesão ao diretório, vínculo GitHub, assinaturas e licenças de teste são revogados. Os arquivos particulares continuam com seus proprietários. A transferência aprovada fica registrada. A exclusão definitiva da conta anterior remove os itens de autoria dessa conta. Se ela ainda possuir espaços, precisa transferir cada um para um membro que concorde antes da exclusão.

## Transmissões e chat temporário

O proprietário de uma comunidade, canal, equipe, projeto ou grupo pode ativar câmera e microfone em HTTPS ou localhost. Até quatro participantes podem assistir por conexão direta WebRTC. Há consentimento explícito nos dois lados. A conexão pode revelar os endereços de rede entre anfitrião e espectadores. Fechar ou ocultar a aba encerra a sessão local.

O servidor guarda em memória as descrições de mídia e as últimas 50 mensagens da transmissão. As permissões são reavaliadas nas consultas. Uma sessão sem renovação expira em 20 segundos. A transmissão requer uma instância única do processo e largura de banda de envio proporcional ao número de espectadores. `DATATREE_STUN_URL` permite configurar a descoberta de endereços. Redes que exigem TURN, grandes audiências, gravação e transmissão adaptativa em escala ainda exigem outra infraestrutura.

## Contratos de acesso

Todos os recursos em `/api/spaces` exigem o token de sessão. Os identificadores abaixo são UUIDs. O conteúdo de espaços privados não é incluído no diretório público.

| Rota | Operações |
| --- | --- |
| `/api/spaces` | GET de espaços próprios, convites e sugestões por `q`. POST com `kind`, `name`, `description`, `city`, `public`, `directory` e `parent` opcional. |
| `/api/spaces/local?city=...` | GET por cidade, limitado a 50 itens. |
| `/api/spaces/catalog` | GET por `q`, `kind` e `before`. Retorna `items` e `next`. |
| `/api/spaces/account` | GET de estatísticas e plano. Com `?passes=1`, inclui a lista particular de assinaturas e totais por canal no ambiente de teste. PUT de `/plan` em testes. PUT ou DELETE de `/creator` e `/referral`. |
| `/api/spaces/:id` | GET de metadados, membros autorizados e até 60 atividades. Use `kind` e `before` para filtrar e paginar. PATCH do perfil pelo proprietário. |
| `/:id/invite`, `/:id/membership`, `/:id/people/:userId` | A partir de `/api/spaces`, POST de convite, PUT ou DELETE de participação, DELETE de membro. |
| `/:id/entries` | POST com `kind`, `text` e `requestKey` opcional para repetir um envio interrompido. Alterar o conteúdo de um envio confirmado com a mesma chave retorna 409. |
| `/:id/entries/:item` | GET de detalhe e DELETE do item próprio ou sob administração. PUT em `/vote` com índice `choice` ou em `/task` com booleano `done`. |
| `/:id/transfer` | POST de proposta com destinatário e confirmação de credenciais. PUT ou DELETE em `/:id/transfer/:proposal` para aceitar ou cancelar. |
| `/:id/broadcast` | POST para iniciar. POST em `/:id/broadcast/:live/join` para ingressar e em `/:id/broadcast/:live/sync` para sinalização WebRTC, chat e encerramento. |
| `/:id/github` | PUT do vínculo e GET dos dados públicos do repositório. |
| `/:id/subscription`, `/:id/entries/:item/order` | Somente em teste. PUT ou DELETE da assinatura, PUT do pedido. O arquivo licenciado exige GET em `/:id/entries/:item/download`. |
| `/:id/entries/:item/rating` | PUT com `rating` de 1 a 5 ou DELETE. |

**API pública** · GET `/api/v1/spaces` lista somente nome, identificador, tipo e descrição de espaços públicos com adesão explícita ao diretório. Até 50 itens por página. Use o valor de `next` em `?before=`. A rota não exige token. Tornar o perfil do proprietário privado retira seus espaços do diretório e torna os espaços privados. Para voltar a divulgar conteúdo, crie um novo espaço público. Isso evita expor o histórico privado.

As notificações usam a preferência de mensagens e o destino `space`. A aplicação reage aos avisos em primeiro plano e consulta o histórico periodicamente quando ativa. O servidor limita alterações por conta, 100 participações por usuário e 200 participantes ou convites por espaço. O histórico usa SQLite, restrições relacionais e paginação por data e identificador. A chave única da votação permite trocar a opção sem contar dois votos.

## Ambiente de testes comerciais

Produção e piloto usam o plano gratuito de 1 GiB. Para testar em uma instalação de desenvolvimento com banco e arquivos descartáveis, defina `NODE_ENV=development` e `DATATREE_COMMERCE_SANDBOX=1` no servidor. O modo `test` também aceita a mesma flag. O piloto força produção. O [checkout Stripe de teste](COMMERCE.md) é opcional para planos e cotas. Quando habilitado, substitui a aplicação direta de plano, sem afetar as demais simulações locais.

- O painel aplica cotas de 10 GiB para Plus e de 50 GiB para empresas. O adicional pode ser de 5 ou 20 GiB. O servidor reavalia a cota da biblioteca em cada envio. Reduzir a cota preserva os arquivos existentes.
- O [checkout opcional de teste](COMMERCE.md) requer confirmação do provedor para ofertas pagas. A assinatura de teste libera conteúdo exclusivo de um canal por 30 dias. Cancelar a assinatura ou retirar o criador do programa revoga o acesso do assinante.
- Produtos digitais exigem arquivo privado próprio e autorização explícita de entrega a compradores de teste. A rota de entrega revalida a sessão, o espaço, a participação, a licença e o arquivo. Mudar o conteúdo ou a visibilidade, remover o produto ou desativar o modo de teste invalida a entrega. A revogação não apaga cópias já baixadas.
- Avaliações e pedidos de teste ficam separados das opiniões da comunidade. As operações não enviam dinheiro. Faltam provedor financeiro, reconciliação, contratos, análise fiscal e revisão jurídica.
- O [catálogo de extensões](EXTENSIONS.md) usa painéis declarativos com autorização por versão e revogação. Não carrega código de terceiros.

## Evidências por requisito

| ID | Estado | Evidência ou limite |
| --- | --- | --- |
| 37 | Validada | Grupo privado com duas sessões, aceite e mensagem em Chromium. |
| 38 | Validada | Votação concorrente na API, troca de voto e persistência no navegador. |
| 275 | Validada | Cota gratuita e isolamento de produção na API. |
| 276 | Implementada | Plus com cota de teste. |
| 277 | Implementada | Empresarial com cota de teste. |
| 278 | Implementada | Adicional de teste integrado à cota. |
| 279 | Validada | Alcance distinto, agendamentos e remoção de visitas no painel do autor. |
| 280 | Validada | Participação, bloqueios e comunidades públicas ou privadas. |
| 281 | Validada | Canal de transmissão controlado pelo proprietário. |
| 282 | Validada | Evento, cidade, detalhe e exportação. |
| 283 | Validada | Vagas publicadas com confirmação, busca e contato. |
| 284 | Validada | Busca de profissionais descrita no módulo de identidade e mapa. |
| 285 | Validada | Notas dos participantes com escopo de teste separado. |
| 286 | Validada | Produtos e serviços por loja e no catálogo. |
| 287 | Implementada | Busca, licença e entrega digital de teste. Sem liquidação financeira. |
| 288 | Validada | Perfil de equipe ou projeto com membros, descrição e repositório. |
| 289 | Validada | Colaboração em duas sessões e controle de acesso na API. |
| 290 | Validada | Criação a partir de mensagens, atribuição na API, conclusão e recarga no navegador. |
| 291 | Validada | Agenda compartilhada e exportação iCalendar. |
| 292 | Implementada | Consulta de repositório público com teste de resposta externa controlada. Sem validação contra o serviço real. |
| 293 | Validada | Diretório versionado, optativo e paginado. |
| 294 | Implementada | GitHub e exportação para agendas externas. |
| 295 | Validada | Indicação única e revogável. |
| 296 | Validada | Adesão, identificação do canal e cancelamento. |
| 297 | Em desenvolvimento | Conteúdo exclusivo com autorizações de teste. |
| 298 | Em desenvolvimento | Assinaturas de teste com prazo e cancelamento. |
| 299 | Implementada | Identidade da loja e personalização de ofertas. |
| 300 | Validada | Extensões declarativas com permissões do espaço, agenda e GitHub. |

## Verificação

Na raiz do repositório, execute os comandos abaixo. O último depende do Chromium disponível e da porta local 3197 livre.

```sh
node --test server/test/spaces.test.js
(cd client && node --loader ./src/test/jsx-loader.js src/test/spaces.test.jsx)
npm run build
npm --prefix client run e2e -- spaces.spec.js commerce.spec.js geo.spec.js
```

O teste de comércio inicia, em loopback, um processo separado com dados descartáveis e sem credenciais de pagamentos. Os testes de espaços e região usam o piloto com as restrições de produção. Os resultados atuais estão em [TEST_REPORT.md](../TEST_REPORT.md).

A busca por cidade mostra a comunidade e os anúncios locais. A abertura da vaga ou do evento recarrega o conteúdo mediante autorização. Em Ver no espaço, escolha Evento para ordenar toda a agenda pela data de início. Use Exportar eventos desta página para obter um arquivo iCalendar em UTC. Ao abrir um evento pelo mapa também é possível salvar apenas aquela data. Arquivos já baixados não são revogados remotamente.

O painel distingue posts publicados e agendados. Contas alcançadas inclui uma vez cada visitante nos registros de visualização das publicações do titular, excluindo a própria conta e itens removidos ou ainda agendados. O número pode diminuir ao apagar históricos. O painel não divulga uma lista de visitantes.


### Proteção de localização

Com a proteção de menores ativa, o servidor recusa o cadastro de cidade e a divulgação de vagas e eventos em espaços públicos. O formulário de criação mantém a opção privada e não solicita região. Uma edição sem a cidade preserva o campo antigo oculto. Em espaços públicos, anúncios locais anteriores do autor protegido deixam de aparecer para terceiros, inclusive na agenda dos participantes e por link. O autor conserva o acesso pela lista do espaço. A agenda privada continua disponível. Pessoas com acesso podem copiar o que viram antes da mudança. A proteção não interpreta endereços digitados como texto livre.
