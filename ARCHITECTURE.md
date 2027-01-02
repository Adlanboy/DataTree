# Arquitetura

O DataTree roda como monólito modular. Um processo Node serve a API e, no piloto, também o build web. A interface Android é o mesmo cliente empacotado pelo Capacitor. O caminho de operação suportado continua sendo SQLite local, uma instância por volume.

## Fluxo de dados

1. A navegação em `client/src/main.jsx` coordena sessão, navegação e avisos. As páginas de conta, feed, descoberta, biblioteca, mensagens, perfil, configurações e notificações ficam em `client/src/pages`. Componentes comuns estão em `Shared.jsx`. `transport.ts` centraliza chamadas autenticadas e erros. `api.js` mantém os imports existentes. React tem um pacote reutilizável e módulos como Leaflet e OpenPGP são carregados sob demanda.
2. O Express instala políticas de transporte e cotas antes de interpretar JSON. A autenticação carrega sessão e conta vigentes. Credenciais e notificações têm módulos separados. Os arquivos `routes-profiles.js`, `routes-posts.js`, `routes-files.js` e `routes-messages.js` registram os demais grupos principais de rotas. Os módulos recebem por parâmetro banco, autorização, serializadores e serviços específicos. As regras de visibilidade são reavaliadas na leitura.
3. `migrations.js` aplica versões em transação imediata. A versão 1 instala segurança e sessões, a 2 registra uso de IA e recursos contra sanções e a 3 prepara a fila de exclusão antes dos gatilhos de arquivos. A versão 4 marca registros de dispositivo para cifragem em lotes de 256 na inicialização das contas. A versão 5 prepara a coluna cifrada de recursos. O módulo de denúncias prepara a coluna equivalente no chat. Ambos reutilizam a proteção de campos e a rotação offline. A versão 6 prepara a cifra de mensagens agendadas e a 7 converte filtros e nomes de coleções privadas com retomada por lote. A versão 8 vincula selos e desafios ao emissor. A versão 9 converte textos de mensagens diretas. A versão 10 protege mensagens, enquetes com opções, tarefas e posts exclusivos nos espaços. A data, o autor, o tipo e os IDs do espaço e do item autenticam o conteúdo. Um índice temporário delimita o trabalho restante e é descartado após a conversão. A versão 11 usa um envelope por cartão autenticado pelo identificador do titular, com conversão de até 64 cartões por transação. A versão 12 separa o currículo cifrado da política de idade e localização. Os dados do perfil só são abertos após filtrar as contas candidatas no mapa e nas recomendações profissionais. A versão 13 converte as decisões de moderação e as justificativas da conta em lotes de 64. O histórico associa o conteúdo cifrado ao autor, destino, ação, recursos e horário. A justificativa da conta usa um registro separado, removido ao retirar a punição. Outros módulos conservam inicialização idempotente. Bases de versão superior são recusadas.
4. A escrita de arquivos começa em armazenamento privado. A publicação exige validação, cota e transação. O banco mantém referências, concessões e histórico. Conteúdo efêmero e blocos incompletos ficam fora da cópia normal. Processamento de mídia, propostas e notificações possuem limites próprios.
5. Eventos WebSocket e SSE sinalizam mudanças. Os clientes consultam novamente as rotas autorizadas para obter o conteúdo. Chamadas e transmissões usam sinalização da API e mídia WebRTC. Não há armazenamento de chamadas no servidor.
6. O assistente monta o contexto no servidor. Provedores não recebem acesso ao banco nem executam ações. Uma proposta de organização é limitada a índices válidos e só pode ser aplicada em transação após seleção e confirmação.

## Responsabilidades

| Código | Contrato e limites |
|---|---|
| `server/src/security/`, `moderation.js` | Transporte, autenticação, chaves de acesso, eventos, repetição, exclusão e permissões administrativas. |
| Mensagens, sockets e presença | [Conversas](docs/CHAT.md) e [Redis opcional](docs/PRESENCE.md). Redis compartilha presença e não substitui a base de sessões. |
| Perfil, mapa e publicações | [Identidade](docs/IDENTITY.md) e [feed](docs/FEED.md). Um único usuário relaciona autores, permissões e descoberta. |
| Biblioteca, réplicas e mídia | [Entrega parcial](docs/MEDIA.md), [versões](docs/VERSIONS.md) e [documentos](docs/OFFICE.md). A réplica S3 é opcional. |
| Grupos e colaboração | [Espaços](docs/SPACES.md), [extensões declarativas](docs/EXTENSIONS.md) e permissões de recursos referenciados. |
| IA | [Provedores, dados e confirmação](docs/ROOT_AI.md). |
| Operações | [Infraestrutura](DEPLOYMENT.md), [Android](ANDROID_BUILD.md) e [exportação para PostgreSQL](docs/POSTGRES.md). |

## Evolução segura

Partes da navegação e da API ainda concentram várias responsabilidades. Para extrair um módulo, preserve rotas, contratos de erro, controles de sessão, restrições e testes de integração. Acrescente migrações numeradas para alterações dependentes de ordem. Antes de escalar horizontalmente, externalize limites, comprovantes temporários de streaming, uploads ativos, registro de tarefas e distribuição de eventos. Valide restauração e compatibilidade em uma cópia isolada. A exportação SQL atual não serve requisições da aplicação.

A migração gradual de TypeScript inclui o transporte HTTP e o cliente de uploads em partes. O cliente verifica tipos de entrada, formato do recibo e a posição confirmada antes de continuar. A resposta final precisa identificar o arquivo salvo. Os demais componentes React ainda usam JavaScript. Execute `npm --prefix client run typecheck` para os módulos incluídos no modo estrito.
