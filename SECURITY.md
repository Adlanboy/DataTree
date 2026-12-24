# Segurança e privacidade

## Filtros e coleções privadas

A migração 7 usa o cofre AES-GCM com o identificador do titular como parte do contexto autenticado. Nomes de coleções também incluem o ID da coleção. O índice de nomes antigo recebe IDs opacos. A API compara os nomes em memória entre as coleções da conta. Os vínculos com publicações salvas, os textos publicados e os arquivos de mídia ainda exigem proteção do volume. Cópias antigas e páginas livres do SQLite podem conter dados anteriores à conversão.

Comunique problemas de forma privada aos mantenedores do projeto, com versão, área afetada e impacto observado em dados sintéticos. Não envie tokens, senhas, arquivos pessoais ou segredos do ambiente em issues ou comentários públicos.

## Backup do piloto

A opção v3 de [cópias cifradas](DEPLOYMENT.md#cópias-cifradas) autentica o inventário e os arquivos com uma chave externa independente. O formato v2 continua disponível para instalações antigas. O processo de restauração exige um destino privado, pois devolve arquivos legíveis. Proteja o diretório e o acesso ao ambiente do serviço e mantenha cópias imutáveis fora do host para evitar perda ou substituição por versões anteriores.

## Contas declaradas como menores

Com autorização adicional, o verificador de nome também pode informar se o titular é menor de 18 anos. A origem e a chave do emissor vinculam o desafio e o selo. O servidor aplica a proteção ao aceitar a afirmação positiva assinada. Selo e proteção são independentes após a ativação. Não há remoção automática dessas restrições.

O servidor restringe a cidade do perfil ao titular, rejeita novas marcações de lugar e oculta as anteriores no feed e na descoberta regional. Essa proteção trata campos estruturados. Texto livre, fotos e outros conteúdos publicados pelo usuário ainda podem revelar localização.

A declaração oculta o perfil da pesquisa pública, retira o cartão do ar e apaga a localização do mapa. A inicialização também aplica essas regras a declarações anteriores. A API exige aprovação de acesso ao perfil protegido além da amizade mútua para o envio de mensagens. Revogar o acesso interrompe novos envios. A idade declarada continua sem comprovação independente. O conteúdo já compartilhado, as interações em grupo e a foto de perfil podem continuar visíveis.

## Controles do piloto

- Senhas com bcrypt. O servidor verifica JWT HS256, validade máxima de sete dias e sessão revogável. Privilégios são lidos da conta atual. Usuários de demonstração ficam desabilitados em produção. Dev é criado por ferramenta local. Ações de Staff e Dev estão sujeitas às permissões e à auditoria do módulo.
- TOTP com prevenção de reutilização, códigos de email com resumo criptográfico, desafios WebAuthn descartáveis e alertas de acesso para endereços verificados quando houver SMTPS. Revise as sessões e encerre dispositivos desconhecidos.
- Campos como segredo TOTP, identificação de dispositivos em sessões e eventos, e histórico salvo de IA usam AES-256-GCM com contexto autenticado e chave derivada via HKDF. Arquivos, banco SQLite e cópias requerem criptografia e controle de acesso no armazenamento. Use chaves persistentes distintas em instalação nova. Rotacionar a chave sem migrar os campos pode torná-los ilegíveis.
- API com autenticação Bearer. Cookies de reprodução usam HttpOnly, SameSite Strict e caminho do arquivo, com Secure em produção. Nenhuma escrita deve depender do cookie de streaming. Mantenha mesma origem, HTTPS e CORS restrito. O navegador armazena dados de sessão e uma falha XSS ainda representa risco. Aplique a política de conteúdo, proíba HTML não confiável e não registre cabeçalhos, corpos ou URLs com segredos.
- As consultas usam parâmetros para valores externos. Autorização por titular, participação, visibilidade e bloqueio deve ocorrer na leitura e em cada alteração. URLs de provedores são configuradas pelo operador. GitHub usa destino fixo. Não ofereça proxy arbitrário a partir de links fornecidos pela conta.
- Limites por IP e conta cobrem login, cadastro, publicação e mensagens. Para textos longos ou links repetidos pelo mesmo autor, o filtro aplica uma janela de dois minutos após cinco tentativas iguais em publicações, comentários, mensagens diretas normais e mensagens de espaços. Armazena resumos HMAC temporários em memória, sem registrar o texto. Reenvios idempotentes reconhecidos não duplicam a mensagem. Não há análise do texto protegido.
- Uploads passam por regras de tipo, extensão e conteúdo. Imagens suportadas são recodificadas. Habilite ClamAV com assinaturas atualizadas e isole os processos de conversão. Não presuma remoção universal de metadados de documentos, áudio ou vídeo. Consulte [mídia](docs/MEDIA.md).
- A mídia de uso único é consumida atomicamente antes da transferência. Dispositivos podem copiar o conteúdo já recebido. A janela OpenPGP protege texto e anexos pequenos selecionados em conversa direta com conferência de chaves. O servidor não pode examinar a mídia cifrada. O restante da comunicação tem as limitações descritas em [conversas](docs/CHAT.md).
- O mapa exige consentimento, reduz precisão e admite revogação. O modo de menor é declaratório. Provedores de mapas, TURN, SMTP, S3 e IA podem tratar dados pessoais. Revise cada destino e minimize a informação enviada.

## Operação e LGPD

Restrinja logs, cópias, mídia temporária, banco e chaves aos operadores autorizados. Para restauração, confira revogações e pedidos de eliminação posteriores à cópia antes de reabrir o acesso. A fila local repete exclusões de arquivos interrompidas. A exclusão de conta exige prova do titular, confirmação e transferência de espaços pendentes. A exportação é autenticada.

Antes de abrir ao público, defina controlador, finalidade e base legal por operação, retenção de backups, transparência, resposta a incidentes, contratos com operadores, transferências internacionais e atendimento aos titulares e responsáveis. Os controles técnicos não comprovam conformidade jurídica. As suítes locais não substituem auditoria independente.

### Decisões administrativas

A versão 13 protege as justificativas de moderação e permite sua rotação na cópia restaurada. O histórico conserva IDs, ação, horário e autoria legíveis para auditoria. Um administrador com acesso à chave e ao banco ainda pode ler o conteúdo. Mantenha cópias anteriores, diário SQLite e volumes sob proteção e restrinja o acesso operacional.

### Rascunhos de publicação

A inicialização converte conteúdo, descrição de imagem e opções antigas em lotes transacionais de até 64 registros com AES-256-GCM. O titular e a revisão integram o contexto autenticado. A referência do arquivo, o horário, a revisão e o titular permanecem disponíveis para relacionamentos e concorrência. A exportação autenticada usa a mesma leitura que o editor. A migração não apaga cópias de segurança e vestígios anteriores em páginas livres ou no WAL. Preserve a chave junto ao plano de recuperação, separada do banco, e não execute uma versão anterior contra a base já convertida.

### Rotação de FIELD_SECRET em uma cópia

A partir da migração 9, a primeira abertura com uma base sem marcador verifica uma amostra por coluna cifrada existente e vincula a chave antes de converter o histórico. Essa verificação é parcial. A rotação autentica cada valor. Mensagens diretas comuns usam o cofre AES-GCM com ID da mensagem, participantes e data de criação como contexto. O servidor consegue abrir as mensagens para atender requisições autorizadas. A proteção de ponta a ponta é opcional e separada. O banco conserva metadados, vínculos e resumos de repetição. A exclusão lógica não elimina versões em WAL, páginas antigas ou backups.

Na versão 10, o mesmo cofre protege o corpo das mensagens, as perguntas e opções de enquetes, as tarefas e o conteúdo para assinantes dos espaços. O servidor continua capaz de abrir esses campos. Metadados de autoria, vínculos, votos, eventos, vagas e catálogos não estão cobertos. Use também criptografia do volume e dos backups.

O comando de restauração aceita `--rotate-fields` para converter, numa transação SQLite, os segredos de TOTP, os resultados privados da ROOT AI, as descrições cifradas de sessões e eventos, rascunhos, agenda, mensagens diretas comuns, conteúdo protegido dos espaços, preferências privadas do feed, coleções, denúncias, recursos e índice de documentos. Lê até 64 registros por vez e testa a abertura de cada valor antes de confirmar. A cópia rotacionada contém um marcador autenticado. Se a chave configurada não abrir o marcador, a inicialização é interrompida antes das migrações. Bases antigas sem marcador continuam compatíveis.

A rotação de campos não inclui a chave JWT, tokens de push, cache externo, arquivos, metadados de participação em espaços ou cópias anteriores. Use criptografia do volume e dos backups e mantenha os segredos fora deles. O piloto sem `JWT_SECRET` explícito grava uma chave local em `.jwt-secret`, copiada no backup. Se também faltar `FIELD_SECRET`, quem possuir esse backup poderá obter a chave dos campos. Configure segredos independentes antes de usar dados sensíveis. Consulte a [operação de rotação](DEPLOYMENT.md).

### Pesquisa na biblioteca

A primeira inicialização converte o índice de documentos legado em lotes de 16 registros. A transação cifra o texto e limpa o campo antigo em conjunto. AES-256-GCM autentica o titular, o arquivo e a revisão aleatória de cada indexação. A pesquisa só abre trechos de arquivos indexados pelo titular na memória do servidor. Há uma consulta simultânea por conta, quatro por processo e até 30 por minuto por conta. As buscas usam comparação literal e limitam a lista a 100 resultados. Esse modelo tem custo proporcional ao conteúdo indexado por conta.

Não há remoção garantida de versões anteriores de páginas SQLite, WAL ou backups. Mantenha a criptografia de volume. O texto de um índice legado já havia sido convertido para minúsculas. Indexar o original novamente recupera a capitalização. Versões anteriores do servidor não compreendem a nova tabela. Restaure uma cópia compatível antes de recuar.

### Recursos e denúncias de chat

A migração 5 e a inicialização do chat convertem os registros antigos em lotes de 64. A cifra de campos protege o recurso e sua decisão por conta e identificador, e o motivo e trecho autorizado da denúncia por mensagem e identificador. A conclusão da denúncia descarta sua cópia cifrada. A decisão e a entrada no histórico administrativo são atômicas. O histórico contém a referência do recurso, sem texto livre. Decisões antigas ficam restritas a Dev. A interface nova avisa que o titular lerá a resposta antes do envio.

Use armazenamento cifrado também para arquivos, SQLite, WAL e backups. A migração não elimina vestígios de páginas antigas. A proteção das denúncias não cifra as mensagens de origem. Valide a chave com uma restauração isolada antes de substituir a instalação.

### Denúncias do feed

A inicialização dos módulos de publicações e comentários protege o relato e a cópia do conteúdo denunciado com AES-256-GCM, inclusive em denúncias encerradas. A conversão é idempotente e transacional por lote de até 64 linhas. O contexto autentica o tipo, o alvo, o denunciante, a data e a categoria. A fila lê somente casos abertos e mantém as regras de visibilidade do trecho. A restauração com rotação também processa esses campos.

Preserve a chave de campos e um backup anterior à atualização. Uma versão antiga pode mostrar relatos em branco nas colunas legadas. Para reversão, use uma cópia verificada compatível com a versão de destino. Identificadores, categoria, datas, o conteúdo original das publicações e o registro de decisões administrativas não são protegidos por essa conversão.

### Fila de mensagens agendadas

A migração 6 adiciona o campo protegido à tabela da agenda. Na abertura do chat, o servidor migra registros antigos em lotes de 64, apagando o texto da coluna anterior na mesma transação de cada lote. O mecanismo de campos existente autentica o texto com o identificador da mensagem, o remetente, o destinatário, o horário e a chave de repetição. Uma falha de autenticação impede o envio. As consultas do remetente expõem somente o identificador, o horário, o indicador de falha e o texto que puder ser autenticado.

A rotação de campos abrange os agendamentos protegidos. A hora e os identificadores ficam disponíveis ao servidor. Após o envio normal, o histórico contém o texto da mensagem comum. A cifra da fila não fornece criptografia de ponta a ponta. Proteja o volume, o WAL e as cópias anteriores.

### Cartões digitais

A migração 11 aplica o cofre AES-256-GCM ao título, à descrição, ao tema e aos links de cada cartão. O titular vinculado ao envelope impede reutilizar o conteúdo cifrado em outra conta. A visibilidade continua separada para permitir a retirada imediata do ar. A publicação permite leitura pública enquanto perfil e cartão estiverem públicos e a conta estiver liberada. O servidor pode ler os dados autorizados. Os identificadores, a visibilidade, os totais de cliques e os resumos de URL continuam disponíveis ao banco. Links previsíveis podem ser reconhecidos pelo resumo. Restrinja o acesso ao banco, aos diários e a cópias antigas que ainda possam reter dados em aberto.

### Identidade profissional

A migração 12 protege formação, experiência, portfólio, habilidades, interesses, status, tema e tipo de perfil. A chave dos campos é necessária para exibir os dados, inclusive em perfis públicos. O mapa respeita as regras de visibilidade antes de ler os interesses. A ROOT AI usa localmente as competências de perfis adultos públicos elegíveis para comparar os termos sugeridos. As competências desses candidatos não são enviadas ao provedor na busca.

Nome, profissão principal, bio, mídias e a política de localização e idade permanecem fora desse envelope. A política é usada por consultas e gatilhos de autorização. Continue protegendo o volume, os backups e os registros de auditoria. Cópias anteriores à conversão podem conter os dados originais.
