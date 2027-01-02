# Ensaios de integração do DataTree

Base do piloto `bd4dce1`, interface de referência em `83c8f3f`, cobertura adicional de biblioteca em `892681f` e rotação de campos no servidor após `17f6fef`. Execução local com Node 24.22.3 e npm 11.19.1. Bancos, contas e uploads descartáveis. Sem escrita em dados reais, contato com clientes ou cobrança.

## Regressão confirmada nos dois sistemas e abertura no Android

Em [7809606](https://github.com/Adlanboy/DataTree/actions/runs/51493989366), o Node 22 passou em Linux e Windows com 4 testes do seletor, 226 de servidor, 264 de cliente e 6 do piloto por sistema. O Linux também validou SMTPS local e a importação no PostgreSQL 18.7, com 104 tabelas, 2.070 linhas, 67 índices adicionais e 8 escritores. No [Android](https://github.com/Adlanboy/DataTree/actions/runs/51493989363) passaram os sete testes da ponte, a geração, inspeção, instalação e primeira abertura. A execução instrumentada encerrou com ANR. A versão seguinte do script passou na análise de sintaxe.

## Regressão agrupada de 24 de dezembro de 2026

Na revisão funcional, o cenário de duas contas verificou a vigência e o cancelamento de passes pelo canal e pelo painel, com retirada do acesso ao conteúdo. O navegador também confirmou desbloqueio, troca de frase e envio de conteúdo protegido. A restauração de campos preservou o histórico e as políticas de acesso. O processo de validação usou apenas contas e bases descartáveis.

Na revisão técnica, o PostgreSQL 17.12 recusou mudanças de conteúdo, índice e valor padrão, e as restrições para colunas privadas foram exercitadas após a migração 13. A primeira regressão teve uma falha por cota compartilhada em espaços. Após a correção, o arquivo inteiro passou sem relaxar os limites. A preparação de testes considera exclusões, arquivos novos, mudanças críticas e um único build do cliente.

Na revisão de experiência, o teste do perfil em 320 px foi ajustado para usar o botão disponível no cabeçalho móvel. Os quatro diálogos passaram na análise automatizada de acessibilidade e a tecla Escape devolveu o foco ao botão de origem. O Android físico e o TalkBack ainda exigem ensaio.

| Ensaio | Resultado local |
|---|---|
| Servidor | 225 de 226 na execução conjunta. O arquivo com a falha passou em nova execução com todos os 13 testes. Não se somam os testes repetidos. |
| Cliente, piloto, móvel e seletor | 264, 6, 7 e 4 testes passaram, respectivamente. |
| Chromium com TURN local | 45 de 45 em 4,5 minutos. |
| Build, tipos e sync | Passaram. Build em 4,98 s. Módulo inicial de 484,75 kB, com 154,21 kB em gzip. |
| Carga autenticada local | 200 requisições com concorrência 8, 0 falhas, 279 req/s, mediana 9 ms e p95 de 114 ms. |
| Navegador limitado artificialmente | 320 × 640 e desaceleração de CPU de 4×, feed em 2.300 ms e cenário em 5.892 ms. Não equivale a um aparelho físico. |
| Contrato da API | 213 caminhos, 264 operações, 29 corpos documentados, sem erros de esquema ou duplicação de operationId. |

Os resultados de carga são observações locais. O relatório da integração contínua permanece separado da execução local. A validação Android em dispositivo, a confirmação de provedores externos e as oito funcionalidades parciais permanecem em aberto.

## Diagnóstico do WebView em emulação por software

Em 255674e, Linux e Windows passaram na execução 51491530114. A execução Android 51491530096 gerou os artefatos, inicializou a imagem AOSP em 345 s, instalou os dois APKs e falhou na abertura. As pilhas apontam para libwebviewchromium.so. Não foi identificada a causa exata. A nova configuração do script passou na verificação de sintaxe Bash.

## Seleção de testes durante o desenvolvimento

Passaram quatro testes do seletor com diretório temporário, histórico Git isolado, alterações preparadas, arquivo novo, renomeação, remoção, deduplicação e seleção conservadora. Na regressão do servidor, o teste de assinatura retornou 429 apenas ao compartilhar a cota com testes anteriores. Dos 226 testes, 225 passaram nessa execução. Com uma conta separada, os 13 testes do arquivo de espaços passaram juntos. A limitação de requisições e as asserções de acesso permanecem ativas.

## Cancelamento pelo painel do assinante

Passaram 11 testes do componente de espaços e cinco testes selecionados no servidor. Foram verificados confirmação, desistência, recusa, atualização interrompida e conflito entre a oferta vista e o passe ativo. OpenAPI validado com 213 caminhos, 264 operações, 29 corpos e nenhum identificador duplicado.

## Bloqueio do painel protegido após inatividade

Passaram os arquivos de teste do painel OpenPGP e dos catálogos. O teste de relógio controlado exercita renovação por digitação, atividade fora do painel e o bloqueio antes do clique após uma suspensão.

## Avisos de acesso e perfil em inglês

Passaram 12 testes direcionados à conta, perfil, interações e catálogo de idioma.

## Verificação dos valores padrão em homologação

Os 10 testes com PGlite passaram. O ensaio em PostgreSQL 17.12 rejeitou o valor adulterado e aceitou a restauração do literal original na expressão gerada. Expressões diferentes, mesmo para texto equivalente, exigem revisão.

## Leitura de alertas após revogação

Passaram 14 testes focados. A revogação tornou indisponível o aviso já conhecido, invalidou seu cursor e preservou o estado de leitura do alerta oculto na ação em lote. A leitura pelos demais usuários continuou privada.

## Migração 13 para motivos de moderação

Passaram 120 testes dirigidos de API, segurança, mensagens, migrações e exportação. O teste interrompeu dois lotes de 129 decisões e 129 contas, girou a chave numa cópia e verificou o texto recuperado, o vínculo com o autor e a recusa de gravações abertas. PostgreSQL 17.12 importou 104 tabelas e 2.070 linhas com 67 índices adicionais, recusou justificativas em texto aberto e concluiu reversão e concorrência com oito escritores.

## Primeira abertura em Android 35

A execução 51381933120 gerou e inspecionou APK e AAB em 23534f2. O Android 35 levou 696 s para iniciar, instalou os APKs e registrou falha nativa na primeira abertura. O teste de recriação não chegou a rodar. O script atualizado passou na verificação de sintaxe do Bash.

## Conferência do esquema PostgreSQL

Passaram os 10 testes com PGlite. O PostgreSQL 17.12 descartável recebeu 103 tabelas, 2.067 linhas e 67 índices adicionais, detectou a retirada de índice e conferiu a reversão, a proteção das colunas e a escrita por oito clientes. O verificador não prova equivalência de todas as expressões de valor padrão.

## Idioma da segurança e acessibilidade do perfil

Passaram 20 testes de idioma e assistente. Em Chromium a 320 × 640, o perfil em inglês preservou conteúdo em português na API. O axe não encontrou violações nas quatro verificações WCAG A e AA selecionadas. O teste também verificou a largura e o retorno do foco após Escape. TalkBack e aparelhos reais continuam pendentes.

## Downloads completos diretamente da réplica

Passaram os 20 testes direcionados de réplica e segurança com provedor local. Incluem o tamanho da resposta sem transformação, restauração padrão, compatibilidade com réplicas antigas e revogação de sessão após o primeiro bloco de 512 KiB.

## Revogação nos espaços e nas notificações

Passaram 105 testes de API, identidade, espaços e push local. Uma conta protegida perdeu o acesso ao convite e à proposta após revogar a aprovação. Continuou podendo atribuir uma tarefa a si mesma e sair do grupo. O ensaio de entrega interrompe o envio antes da tentativa quando o vínculo deixa de valer.

## Cobertura dos catálogos de idioma e WebRTC

Passaram 24 testes focados em idioma e WebRTC. Os oito testes da ponte na interface e a verificação estática passaram após os ajustes de compartilhamento. O teste de catálogo não avalia todas as expressões dinâmicas nem garante cobertura de todos os diálogos.

## Migração 12 do perfil profissional

Passaram 43 testes de identidade, cartões, recuperação, segurança e assistente. A migração de 129 registros foi interrompida no segundo lote, retomada com rotação de chave e conferida quanto a conteúdo, isolamento e preservação das políticas. O PostgreSQL 17.12 importou 103 tabelas, 2.067 linhas e 67 índices adicionais, rejeitou o texto aberto e conferiu a carga em modo de leitura. Passaram os nove testes com PGlite.

## Permissões da biblioteca para contatos protegidos

Passaram 36 testes de edição de textos, mídia, identidade e assistente com API temporária. A cobertura inclui permissões anteriores, recusa de novos acessos e revogação sem divulgar a faixa etária do destinatário.

## Retomada de download pela réplica privada

Os 20 testes de réplica S3, operações e segurança passaram. O ensaio com provedor local verificou HEAD sem leitura remota, retorno 206, negativa a terceiros, recusa de múltiplos intervalos, integridade, revogação durante a transferência e ausência de arquivo local. A primeira execução precisou ser interrompida por espera circular entre subtestes. A correção vinculou o cenário interno ao pai imediato.

## Pausa ao fechar a janela flutuante

A regressão local encontrou 250 testes de cliente aprovados e uma falha intermitente na pausa. O caso isolado passou antes da correção. O novo teste cobre também a ordem inversa da atualização do elemento. As oito verificações de mídia passaram em três execuções seguidas após o ajuste.

## Diagnóstico de abertura do aplicativo Android

Na [execução 51184399785](https://github.com/Adlanboy/DataTree/actions/runs/51184399785), o Android 35 ficou pronto após 572 segundos de execução do script e instalou o aplicativo e o teste. O processo de instrumentação encerrou com Process crashed. Não houve resultado do teste de interface. O [APK e AAB](https://github.com/Adlanboy/DataTree/actions/runs/51184399785/artifacts/17601075962) já haviam sido gerados e inspecionados.

## Cópias OpenPGP e carregamento do painel

Três cenários do painel passaram, inclusive troca bem-sucedida, recusa de frase incorreta e exportação pela ponte simulada. A conversa em duas sessões no Chromium confirmou nova abertura, mesma identidade e manutenção do estado de confiança. A separação do painel reduziu o arquivo principal de 500,57 kB para 482,01 kB no build local.

## Idioma de vídeo e biblioteca

Passaram 33 testes focados, incluindo cinco novos cenários, e a verificação de tipos. O aviso global temporário mantém o idioma da emissão. A revisão de idioma permanece parcial.

## Preferência de vibração no Android

Passaram sete testes da interface nativa com ponte simulada, três testes de idioma e sete testes móveis. Mudanças de movimento reduzido, armazenamento indisponível e desativação foram exercitados. A vibração física continua pendente.

## Conferência independente da importação

Passaram 9 testes com PGlite. A sequência permaneceu correta após esvaziar a tabela e após remover um ID acima do limite de precisão do Number. O PostgreSQL 17.12 local recebeu 103 tabelas, 2.065 linhas e 67 índices adicionais. A conferência recusou divergência de coluna, valores e sequência. Confira o destino isolado, sem escritas. A API permanece em SQLite.

## Compatibilidade do ensaio de recuperação com Windows

Na execução 51184395708, o Ubuntu passou. No Windows a limpeza do diretório no teste 175 falhou com EBUSY porque o banco ainda estava aberto. Os oito testes focados passaram localmente após corrigir a ordem de fechamento. A confirmação no Windows depende de nova execução.

## Regressão da migração 11 e execução Android

Na revisão 2583e28 passaram 218 testes do servidor, 242 do cliente, 6 do piloto, 6 móveis e 45 cenários do Chromium com TURN local em 4,5 min. Tipos, build e sincronização Android passaram. Após o ajuste de cancelamento da ponte passaram os 7 testes móveis e 119 testes selecionados do cliente, o TypeScript, o build em 4,99 s e a sincronização. O PostgreSQL 17.12 recebeu 103 tabelas, 2.065 linhas e 67 índices adicionais após o novo índice de pedidos. O validador do OpenAPI encontrou 213 caminhos, 264 operações, 28 corpos documentados e nenhum erro de esquema ou identificador duplicado.

Na carga local em 2583e28 foram 200 requisições autenticadas com concorrência 8, 262 req/s, mediana 16 ms, p95 121 ms e zero falhas em 764 ms. Houve variação entre execuções. Em 3b11e1d o mesmo ensaio registrou 59 req/s com p95 472 ms. Três repetições após a migração 11 ficaram entre 209 e 298 req/s e p95 entre 103 e 170 ms. O navegador em 320 × 640 com CPU desacelerada quatro vezes registrou 4.022 ms até o feed e 8.122 ms no cenário de desconexão. São ensaios sintéticos em máquina compartilhada.

Em 5fad3b9 [Linux e Windows](https://github.com/Adlanboy/DataTree/actions/runs/51180951372) passaram. A [execução Android](https://github.com/Adlanboy/DataTree/actions/runs/51180951427) gerou e inspecionou os dois pacotes. O emulador sem aceleração chegou ao Android 35 com 720 × 1280, densidade 320 e MemTotal de 2.532.416 kB. O prazo anterior de 14 minutos esgotou durante a instalação, sem resultado do teste instrumentado.

## Verificação de localização em duas leituras

Passaram os três testes de geolocalização no Chromium com API local. Depois de cancelar uma leitura, o cenário obteve outra posição pelo navegador, entregou a primeira resposta com atraso e confirmou a região arredondada e invisível no PATCH e em uma nova consulta autenticada.

## Cancelamento de downloads na ponte Android

Sete testes móveis passaram no Node. O novo cenário verifica uma fonte sem resposta e confirma uma abertura e um fechamento sem escrita, inclusive ao tentar iniciar outra transferência já cancelada. Falta verificar o comportamento do provedor de documentos em aparelho real.

## Revisão de pedidos de canal no ambiente de teste

Passaram 13 testes do servidor e 10 da interface de espaços e checkout. Os cenários usam o modo de teste, com revalidação da participação, validade e cancelamento. Não houve cobrança ou repasse.

## Idioma de avisos em conversas

Passaram 25 testes de interface, incluindo quatro novos casos de troca de idioma em avisos de mídia e mensagens.

## Cancelamento de localização no perfil

Sete testes de identidade passaram com coordenadas arredondadas, inválidas, cancelamento e prazo excedido. O cenário do editor confirma que uma resposta depois do cancelamento mantém o campo vazio. A verificação em telefone continua pendente.

## Migração 11 dos cartões de perfil

Passaram 109 testes de API, cartões, identidade, restauração, segurança e PostgreSQL com PGlite. O ensaio interrompeu a conversão de 130 cartões no segundo lote, rotacionou os 64 já cifrados e validou o restante na recuperação. O PostgreSQL 17.12 importou 103 tabelas, 2.065 linhas e 66 índices adicionais com oito escritores, preservou o envelope e recusou texto aberto no cartão.

## Proteção de contatos após alteração de faixa etária

Passaram os 25 testes de identidade, feed e push Android com API local. A cobertura inclui conteúdo e convites anteriores, aceitação, nova tentativa de entrega e retirada da aprovação. A garantia depende da declaração ou da validação de idade.

## Conferência do conteúdo na importação PostgreSQL

Passaram oito testes com PGlite e o ensaio isolado em PostgreSQL 17.12 com 103 tabelas, 2.063 linhas, 66 índices adicionais e 8 escritores. Lote ausente e alteração de conteúdo com a mesma contagem causaram reversão. A aplicação permanece em SQLite.

## Troca de idioma no perfil

Passaram 19 testes do perfil, identidade e idioma de módulos. Quatro novos casos verificam a troca de idioma durante solicitações e a preservação de mensagens externas e dados pessoais.

## Restauração isolada e réplicas privadas

Passaram 8 testes de restauração e réplicas com S3 local e 6 da interface da biblioteca. A cópia foi reaberta com o mesmo destino da origem. Os testes verificam a ausência de operações herdadas, a emissão de novos identificadores após autorização e a preservação da fila na origem e no backup. O teste antigo de cópia incompleta ficou sem saída de erro ao chamar o arquivo diretamente e passou com o executor node --test.

## Idioma da API e do login

Os dois cenários sociais em Chromium passaram com a API e o SQLite do piloto. O login alternou a resposta entre os dois idiomas e a troca em outra aba preservou comentários e coleções. Os testes de transporte e API cobriram respostas sem JSON, validação da sessão, dados privados e idiomas de preferência e alternativos.

Antes dessa mudança, a regressão de 873b52b teve 211 testes do servidor, 230 da interface, 6 do piloto, 6 móveis e 44 cenários do Chromium em 4 min. Na carga local de 200 requisições e 8 simultâneas foram 325 req/s, mediana 9 ms e p95 95 ms sem falhas.

## Revalidação do painel de leitura OpenPGP

Os 16 testes da API de mensagens e 5 de chaves e painel passaram. Foram cobertos expiração, bloqueio, ocultação, identificador divergente e fechamento ao ocultar a aba. O teste de dois dispositivos no Chromium com TURN local passou em 44,7 s, incluindo remoção para todos de uma foto já aberta pelo destinatário. OpenAPI validada com 213 caminhos, 264 operações e 28 corpos de requisição. As três consultas ao npm audit não registraram vulnerabilidades conhecidas.

Na revisão 6207cfd, passaram 211 testes do servidor, 230 do cliente, 6 do piloto, 6 móveis e 44 cenários Chromium com TURN local em 3,8 min. TypeScript, build web, sincronização móvel, [CI Linux e Windows](https://github.com/Adlanboy/DataTree/actions/runs/51070966298) e [build Android](https://github.com/Adlanboy/DataTree/actions/runs/51070966401) passaram. A carga local de 200 requisições em concorrência 8 teve 332 req/s, mediana 8 ms e p95 98 ms sem falhas. O feed levou 3.009 ms em Chromium com tela 320 × 640 e CPU limitada em 4×.

## Proteção de localização nos espaços

Os 23 testes focados de identidade e espaços, os 9 de interface dos espaços e a criação de espaço privado no Chromium passaram. Foram conferidos paginação, link, busca, leitura pelo autor e bloqueio de novas divulgações. O teste do checkout passou após corrigir a URL esperada da consulta do painel. A limpeza do banco no teste de restauração foi ajustada para fechar o arquivo antes da remoção no Windows.

## Assinaturas no painel de espaços

Passaram 14 testes de API, 8 de interface e os 4 cenários Chromium de comércio. As verificações incluem preço alterado, expiração, bloqueio, acesso em produção e cancelamento em duas sessões. A homologação do PostgreSQL importou o índice adicional por titular e validade, totalizando 66 índices e 2.063 linhas em 103 tabelas. Não houve compra ou uso de credenciais externas.

## Restrições da homologação PostgreSQL

Passaram os 7 testes do exportador. No PostgreSQL 17.12, 103 tabelas, 2.063 linhas e 65 índices adicionais foram importados sem omissões registradas. O texto cifrado foi preservado. O banco recusou gravar texto aberto em conversa direta e mensagem de grupo. A reversão de importação incompleta e os 8 escritores concorrentes passaram.

## Proteção do destino na restauração offline

Passaram 14 testes de recuperação, rotação e piloto. A cópia de origem continuou verificável. No destino, a leitura das notas e opções da enquete com a chave nova e a verificação dos filtros e rascunhos dispensaram iniciar a API. Os 7 testes de rotação passaram novamente com rascunho no menor rowid de 64 bits.

## Migração 10 para conteúdo dos espaços

Passaram 14 testes de espaços e 6 de rotação. A conversão de 130 enquetes retomou após interrupção no segundo lote. Foram verificados troca de contexto, proteção das opções, reenvio, citações e restauração de tarefa com nova chave. A base do teste de recuperação passou a incluir as chaves referenciadas pelo esquema real. PostgreSQL 17.12 recebeu 103 tabelas, 2.062 registros e 65 índices adicionais em homologação, com 8 escritores, rejeição de lote ausente e reversão verificadas.

## Retomada da restauração de arquivos

Os 6 testes locais de réplica passaram, incluindo retomada, intervalo incorreto, corrupção, interrupções repetidas, consentimento revogado e descarte de temporários. A validação com fornecedor externo continua pendente.

## Avisos traduzidos sem alterar conteúdo pessoal

Passaram os 16 testes focados da API de mensagens, os de prévias e notificações do cliente e o fluxo social em Chromium com duas abas, troca de idioma, recarga e persistência de comentário e coleção. Os testes de mídia verificam a legenda original e o aviso para anexos sem legenda. Clientes antigos continuam recebendo lastText.

## Idioma do feed, das configurações e da moderação

Quinze novos testes de interface cobrem os quatro conjuntos de traduções e a preservação de dados. Passaram 225 testes do cliente, 205 da API, 6 do piloto, 6 móveis e 43 cenários de Chromium com TURN local. Build e verificação de tipos passaram. A carga local de 200 requisições com concorrência 8 registrou 234 req/s, mediana 8 ms, p95 83 ms e zero falhas. O feed em Chromium a 320 × 640 com CPU limitada em 4× levou 2.562 ms. O ensaio não mede hardware Android.

## Entrega de notificações no Android

Os 6 testes de push passaram com transporte controlado, cobrindo prazos, HTTP 429, 500 e 503, erro definitivo, remoção pelo provedor, leitura, silêncio, restrição, bloqueio, troca de conta e revogação. A suíte de servidor de 204 testes passou antes do cenário adicional de revalidação da transação. Entrega física por FCM segue pendente.

Na revisão 3b31833, passaram 202 testes do servidor, 210 do cliente, 6 do piloto, 6 móveis, TypeScript, build web em 4,20 s, sincronização Android e 43 cenários Chromium em 3,4 min. A carga local teve 200 requisições com concorrência 8, sem falhas, mediana de 10 ms e p95 de 112 ms. GitHub Actions aprovou Linux, Windows e [pacotes de depuração](https://github.com/Adlanboy/DataTree/actions/runs/50988249994/artifacts/17517377042).

## Dependências de teste e empacotamento

A auditoria identificou GHSA-wp8c-jm64-5g84 e GHSA-rwwr-mcmf-whxp nas ferramentas do cliente e da CLI móvel. Após as atualizações, npm audit informou zero vulnerabilidades conhecidas nas três árvores. A troca de jsdom revelou duas falhas de leitura dos rótulos das enquetes. Os testes focados do feed e dos grupos passaram depois da correção, mantendo as asserções originais. Confirmados o uso de plist pelo Capacitor e simple-plist e a sincronização offline.

## Proteção do histórico direto no SQLite

A regressão local passou em 210 testes do cliente, 202 do servidor, 6 do piloto, 5 móveis e 43 cenários Chromium em 3,4 min com TURN local. A execução de servidor e piloto foi repetida após vincular a chave na inicialização. Passaram análise TypeScript, build de produção em 4,38 s e sincronização Capacitor offline. A carga local registrou 200 requisições, concorrência 8, zero falhas, mediana de 9 ms e p95 de 116 ms. A máquina também executava testes em paralelo. Esta medida não caracteriza capacidade de produção.

Os testes simularam interrupção na 65ª mensagem de um histórico de 130 e retomada sem perda. Trocar remetente, destinatário, horário ou ID impede a leitura. Uma falha na última linha reverteu a rotação e a segunda tentativa íntegra recifrou os 130 textos. Abertura com chave diferente foi recusada sem marcar a base antiga. Os 202 testes do servidor passaram. A rodada no PostgreSQL 17.12 incluiu 103 tabelas, 2.061 linhas sintéticas e 65 índices, com reversão e 8 conexões concorrentes.

O GitHub concluiu o build de depuração Android em 26ed8a8 após a falha do Maven Central na execução anterior. [Pacotes de teste](https://github.com/Adlanboy/DataTree/actions/runs/50986850146/artifacts/17517312166), retenção de sete dias.

## Resiliência do build Android

A execução 50922742961 do GitHub falhou ao obter dependências com HTTP 429. Ensaios isolados com respostas simuladas confirmaram recuperação na segunda tentativa, três tentativas no limite persistente e interrupção imediata em falha de lint.

## Biblioteca em inglês

Os 5 cenários de idioma da biblioteca passaram com a API simulada. Incluem troca de idioma durante uma edição, prévia, senha e validade de links, revogação e versões. Testes focados de interface, retomada de uploads e versões passaram.

## Comprovante de nome e faixa etária

Passaram 11 testes de identidade e um teste de migração legada idempotente. Chromium verificou o fluxo de duas autorizações, selo, privacidade, retirada do cartão e permanência da proteção após remover o selo em 5,5 s. O emissor usou uma chave efêmera local. Não houve verificação de documento ou acesso a uma autoridade real. OpenAPI 3.1 passou com 213 caminhos, 264 operações e 28 corpos documentados.

Antes da migração 8, a regressão passou com 197 testes do servidor, 205 do cliente, 6 do piloto, 5 móveis e 42 cenários em Chromium com TURN, incluindo a foto protegida com prazo assinado. TypeScript, build e sincronização offline passaram. Em 200 requisições sintéticas com concorrência 8, houve zero falhas, mediana de 12 ms e p95 de 69 ms.

## Validade assinada no painel OpenPGP

Os 197 testes do servidor e 205 do cliente passaram. A cobertura inclui validade inválida, recusa do anexo após expiração, repetição sem prorrogação, conferência do prazo com assinaturas OpenPGP reais e bloqueio ao retomar o aparelho. OpenAPI 3.1 validado com 213 caminhos, 264 operações e 26 corpos documentados.

## Prazo da busca local

A regressão completa expôs uma renovação do temporizador entre o carregamento e o resultado. Após o ajuste, os 4 testes de idioma e privacidade do mapa passaram, incluindo resposta após 61 segundos simulados e troca de idioma durante a mesma consulta.

## Importação no PostgreSQL de homologação

Os 6 testes do exportador passaram com e sem PGlite. No PostgreSQL 17.12 o ensaio local importou 102 tabelas com 2.058 linhas e 65 índices adicionais. Um lote omitido provocou reversão. Oito conexões paralelas obtiveram oito identificadores distintos e só uma contestação aberta foi aceita. Procedimento em [docs/POSTGRES.md](docs/POSTGRES.md).

## Preferências privadas do feed

Passaram 103 testes de API, feed, IA e rotação. A migração foi interrompida no 65º titular e retomada em uma base sintética de 130 usuários e 131 coleções. A troca de chave recifrou os 261 registros. Os testes incluem autenticação de valores alterados e uma única abertura da lista de filtros na consulta de 100 comentários.

## Idioma e privacidade do mapa

Passaram 11 testes focados do cliente e 3 cenários Chromium em 10,2 s com imagens cartográficas locais de teste. O navegador preservou o mapa durante a troca de idioma. O teste do limite de 60 s usa relógio controlado.

## Fila de réplicas S3

Os 5 testes de réplica passaram em cópia isolada de c976f70 com as alterações da fila. SQLite em memória com 10 mil arquivos confirmou reversão da adesão interrompida e isolamento de titulares. O endpoint local registrou 19 remoções antes dos novos envios em lotes de até 16. O ensaio não mede a vazão de um provedor externo.

Na regressão de proteção de menores passaram 191 testes do servidor, 200 do cliente, 6 do piloto, 5 móveis, análise TypeScript, build, sincronização Android offline e 42 cenários Chromium com TURN local em 3 min. A carga sintética de 200 requisições com concorrência 8 teve zero falhas, mediana de 8 ms, p95 de 89 ms e 363 req/s. O feed em 320 × 640 com CPU desacelerada 4 vezes levou 960 ms. Linux, Windows e os pacotes Android de depuração passaram no GitHub em c976f70.

## Proteção de localização de menores

Os 16 testes de feed e identidade passaram. A suíte de identidade passou novamente nos 9 casos após restringir a cidade no perfil. A API preservou o dado no SQLite e ocultou lugares antigos e a cidade para um seguidor aprovado. Os 5 cenários Chromium de menores, mapa e feed passaram em 14,6 s, incluindo a publicação do texto de um rascunho sem a marcação de lugar. A idade é autodeclarada.

## Câmera e visualização no painel OpenPGP

O cenário em duas contas passou no Chromium com câmera virtual (45,3 s incluindo inicialização). Cobriu troca de câmera, encerramento da captura, recorte quadrado, texto preservado e ausência de envio antes da confirmação. O único envio observado entre os destinos de mídia monitorados foi para a rota de mensagem cifrada. O nome e a legenda não constaram em claro no corpo. O destinatário conferiu a assinatura e viu a foto com as mesmas dimensões. A prévia dos anexos JPEG e PNG também passou. Nos seis testes específicos do estúdio, ocultar a página durante a solicitação de câmera descartou a resposta tardia, liberou o dispositivo e não enviou dados.

## Voz protegida e regressão

No conjunto integrado anterior à captura de voz protegida passaram 191 testes de servidor, 198 de cliente, seis do piloto e cinco da ponte móvel. Os 42 cenários do Chromium com TURN local passaram em 3,0 min. Em 320 × 640 com CPU desacelerada quatro vezes, o feed levou 963 ms e o cenário 1.772 ms. A carga de 200 requisições com oito simultâneas registrou zero falhas, mediana de 8 ms, p95 de 81 ms e 386 req/s em 518 ms. O commit `469d7fb` passou nos fluxos de CI de Linux, Windows e Android.

Com o novo gravador passaram 199 testes do cliente, verificação de tipos, build de produção (4,19 s), sincronização do Capacitor e cinco cenários de chamadas e conversa com duas contas (1,3 min). Cancelamos, pausamos, retomamos, ouvimos e conferimos o WAV mono de 12 kHz antes e depois da assinatura. A comparação SHA-256 dos blobs em memória confirmou os mesmos bytes, sem envio à biblioteca privada. O primeiro ensaio tentou ler a URL local com fetch e foi recusado. A medição passou a usar os blobs no instante de criação sem alterar a política de conteúdo. A reprodução em 2× parou ao bloquear a janela e a URL local foi revogada. Dispositivos virtuais no Chromium, sem validação física.

## Identidade federada

O teste usa `OAuth2Client.verifyIdToken` da biblioteca oficial com um par RSA efêmero. O teste substitui somente a consulta de certificados do provedor. Verificamos associação, login, remoção, segundo vínculo recusado, assinatura sem chave correspondente, público e emissor divergentes, expiração, tipo incorreto, identificador vazio, email sem confirmação booleana e limite de tamanho. A coincidência do email não dá acesso a uma conta com outro identificador. Os 20 testes específicos de login, agenda, chat e rotação passaram. A configuração de um cliente Google real com origem autorizada continua pendente.

## Migração 6 e agenda

Os 23 testes de ações, rotação e PostgreSQL emulado passaram. A migração conservou 130 registros legados em três lotes. Os testes cobriram alteração de destino, remetente, ID, horário e chave, reversão de rotação, autorização no vencimento e duas solicitações concorrentes com a mesma chave. A entrega válida ocorreu mesmo com um registro adulterado na fila. Os cinco testes de rotação passaram novamente com a suspensão automática de agendamentos na cópia restaurada. O teste da interface exigiu nova data e preservou o rascunho existente.

O PostgreSQL nativo 17.12 importou 102 tabelas, nove linhas e 64 índices adicionais, sem omissões no inventário, com reversão confirmada. O OpenAPI local passou na validação do esquema com 213 caminhos, 264 operações e 24 corpos documentados.

## Busca, anexos e agenda em inglês

O cliente passou em 197 testes. O novo ensaio de idioma conferiu os textos literais da busca, nome de arquivo, filtro da biblioteca, figurinha e consentimento desmarcado da denúncia. No Chromium a pesquisa em inglês recuperou o texto original e o rascunho agendado continuou intacto ao voltar para português. O primeiro teste da agenda procurou o conteúdo pelo texto completo do rótulo que já incluía o valor digitado. A busca por função e nome acessível confirmou o valor no campo (35,6 s para o cenário completo).

## Conversas em dois idiomas

No checkpoint `1b71a22`, passaram 196 testes do cliente, 190 do servidor, seis do piloto e cinco da ponte móvel. O TypeScript, o build web e a sincronização offline passaram. As três auditorias npm retornaram zero vulnerabilidades conhecidas. Os 42 testes de navegador com TURN local passaram em 2,4 min. Em 320 × 640 com CPU quatro vezes mais lenta, o feed levou 811 ms e o cenário 1.571 ms. Na carga local de 200 requisições com concorrência oito houve zero falhas, mediana 9 ms, p95 76 ms e 401 req/s em 499 ms. A carga sintética não determina a capacidade de produção.

Após traduzir o estúdio e as chamadas, os quatro testes de captura e WebRTC passaram em 27,7 s com dispositivos virtuais. Durante a revisão da gravação, o Chromium manteve a URL local do áudio, a velocidade 1,5×, a legenda literal e a opção de uso único ao trocar o idioma. Durante a chamada, o microfone pôde ser reativado em inglês sem perder o vídeo recebido. O contador de segundos usa a função de temporizador fora da região que anuncia mudanças de estado.

## Navegação assistida

No Chromium, o protocolo de acessibilidade confirmou uma região de aviso educado e atômico no chat. Verificamos o autor no histórico, a manutenção do foco, o silêncio no aparelho do remetente e a supressão do aviso enquanto a conversa está silenciada. Os três testes de navegação nas seis áreas passaram com título e nome de região nos temas claro, escuro e AMOLED. O login e as configurações também passaram em todas as severidades dos grupos WCAG 2.0 e 2.1 A e AA cobertos pelo axe-core. A árvore do Chromium não mede a fala ou os gestos no TalkBack.

## Checkout opcional por canal

Passaram os 14 casos de servidor em `channel-checkout`, `spaces` e `stripe-checkout`, os testes de interface de espaços e os quatro cenários de comércio no Chromium (15,6 s). Uma sessão isolada aguardou confirmação mesmo após recarga. O teste conferiu preço, acesso ao conteúdo e estatísticas do criador antes e depois do cancelamento. O servidor rejeitou respostas com indicador `livemode` ativo, total ou referência divergentes e alterações de oferta durante a verificação. Sem contato com o Stripe.

O PostgreSQL 17.12 importou 102 tabelas, oito linhas e 64 índices adicionais sem omitir padrões ou índices e reverteu a transação de teste. O contrato local sem credencial Stripe contém 213 caminhos, 264 operações e 23 corpos descritos. O validador do esquema OpenAPI 3.1 não encontrou erros ou identificadores repetidos.

## Idioma e confiança no chat

O Chromium trocou o idioma pela segunda aba e preservou o rascunho protegido sem traduzi-lo. A reabertura após o bloqueio exigiu novamente a frase. A remoção da confirmação da chave pela outra aba fechou o painel, e o próximo desbloqueio não habilitou envio antes de nova conferência da impressão digital.

## Fotos no painel OpenPGP

O Chromium enviou PNG e JPEG com EXIF sintético entre duas contas. Após a verificação da assinatura e o download, os arquivos mantiveram o nome, formato, dimensões de 48 × 24 e a cor verde dentro da tolerância do JPEG. O leitor Sharp confirmou a ausência do EXIF. A mesma sessão conferiu TXT, WAV e mídia de uso único. Os testes do cliente cobriram dimensões excessivas, PNG animado e cabeçalhos truncados antes de decodificar a foto.

A suíte do servidor com o exportador atualizado passou em 189 testes. As três consultas npm audit retornaram zero avisos conhecidos. O [CI](https://github.com/Adlanboy/DataTree/actions/runs/50369614552) de `76bf7e4` passou com a nova etapa de PostgreSQL no Linux.

## Perfil em inglês e PostgreSQL

Passaram os 41 cenários em Chromium com TURN local em 2,7 min, incluindo o novo fluxo de perfil e cartão em inglês, os 194 testes de cliente, 6 de piloto e 5 móveis. TypeScript, Vite (4,31 s) e sincronização do Capacitor passaram. O teste com CPU limitada em 4× mediu 971 ms até o feed e 1.778 ms no cenário. A carga de 200 requisições locais, com 8 em paralelo, teve zero falhas, mediana de 7 ms, p95 de 85 ms e 397 requisições por segundo em 503 ms. [CI da interface](https://github.com/Adlanboy/DataTree/actions/runs/50368846247) e [Android](https://github.com/Adlanboy/DataTree/actions/runs/50368846542) passaram.

O ensaio específico com PGlite passou nos quatro casos. No PostgreSQL 17.12 nativo, 101 tabelas, oito linhas sintéticas e 64 índices foram importados. A restrição de recurso em aberto impediu duplicação e permitiu outro recurso após a decisão. A exclusão em cascata e o rollback foram verificados. O cluster isolado foi encerrado. A migração ainda não permite trocar o banco do servidor em execução.

## Regressão em c32c37e

O build Vite durou 4,38 s. Passaram a conferência dos 300 itens, TypeScript, 188 testes do servidor, 194 do cliente, 6 do piloto e 5 do pacote Android. A sincronização do Capacitor usou o destino de instalação offline. Em Chromium com TURN local passaram 40 cenários em 2,4 min. O feed em 320 × 640 com CPU desacelerada em 4× apareceu em 850 ms. O cenário levou 1.608 ms. Na carga local houve 200 respostas em 530 ms, 8 requisições simultâneas, nenhuma falha, mediana de 8 ms e p95 de 87 ms. [CI](https://github.com/Adlanboy/DataTree/actions/runs/50368084397) e [Android](https://github.com/Adlanboy/DataTree/actions/runs/50368084390) passaram.

O cenário adicional do perfil em inglês verificou edição, gravação na API, rede de contatos, link de perfil e cartão em rascunho. Os dados sintéticos incluíram textos iguais a nomes de controles traduzidos.

## Reprodução com réplica privada

Passaram os dez testes de mídia e de réplicas em loopback. Uma conta autorizada reproduziu um WAV de mais de 1 MiB depois da retirada do original de teste. Foram conferidos os seis bytes na fronteira entre dois blocos, os três últimos bytes, a resposta completa, HEAD, erros 416, ausência de cookie, outra conta, servidor sem suporte a intervalo, corrupção em byte vizinho, revogação de sessão e retirada da permissão durante a leitura. O arquivo não foi rematerializado no disco. O servidor de objetos local implementa o subconjunto necessário da API S3. Não houve contato com serviço comercial.

## Proteção de menores

Os nove testes de identidade e o cenário do Chromium passaram. Foram conferidos o perfil e o cartão antes e depois da declaração, a recarga, os controles de publicação no editor e nas configurações, o bloqueio pela API, a preservação do rascunho, a aprovação, o envio, a revogação de contato e dois reinícios da proteção em dados legados. A validação usa uma declaração de teste e não atesta a idade de uma pessoa.

## Ilustrações da ROOT AI

O ensaio com Qwen em loopback passou no Chromium. A quinta conta de teste pediu um círculo vermelho e um quadrado azul. O cenário conferiu pixels de centro, fundo e canto interno dos dois PNGs de 512 × 512, os bytes de cada download, o consentimento, a ausência de histórico, a política de cache e o consumo separado de cota. Na primeira versão a forma quadrada cobria todo o fundo. O renderizador agora mantém uma margem. A execução repetida verificou também as tarefas textuais. Os 16 testes específicos do assistente passaram, incluindo a recusa de formas inválidas, coordenadas externas, SVG de provedor e pedido sem autorização. O teste do endpoint de modelo dedicado usou resposta controlada.

## Barra inferior e recuperação de dados

Em `3690676`, passaram 39 cenários Chromium em 2,3 min, 183 testes de servidor, 194 do cliente, 5 do piloto e 5 móveis, TypeScript, build (4,28 s), sincronização Android e [CI](https://github.com/Adlanboy/DataTree/actions/runs/50365656376). O cenário 173 usa eventos de toque em 360 × 720. Verifica o atalho Arquivos, a direção, o limite da primeira aba, cancelamento, dois dedos, deslocamentos curtos e verticais e o retorno por toque. Um arraste vertical seguido de outro horizontal inicialmente falhou por causa da rolagem nativa. A barra passou a reservar o gesto sem impedir zoom. Com CPU limitada em 4× o feed abriu em 726 ms e o cenário terminou em 1.474 ms. A carga local teve 200 respostas em 710 ms, 8 em paralelo, nenhuma falha, mediana de 11 ms e p95 de 73 ms.

O sexto teste do piloto exercita backup cifrado, reinício, restauração e login após a rotação de campos. Cobriu arquivo vazio, arquivo com mais de 1 MiB, diretório aninhado, mídia de uso único excluída do backup, segredo ausente, inválido ou compartilhado com os campos, chave incorreta, bloco e inventário adulterados.

## Regressão em 5765750

- Passaram a conferência da matriz, a verificação TypeScript, o build Vite (3,42 s), 183 testes do servidor, 194 do cliente, 5 do piloto e 5 do projeto móvel. A sincronização do Capacitor usou o destino de teste sem domínio de produção. As auditorias npm dos três pacotes não apontaram vulnerabilidades conhecidas na consulta. O [CI de Linux e Windows](https://github.com/Adlanboy/DataTree/actions/runs/50364652112) e o [build Android](https://github.com/Adlanboy/DataTree/actions/runs/50364652110) passaram.
- O primeiro ensaio com 38 cenários atingiu o limite de cadastros por minuto em três casos (HTTP 429). O Playwright agora separa interface, social e biblioteca em três pilotos com bancos temporários próprios. A cota de produção foi preservada. Na repetição com Chromium e TURN local passaram os 38 cenários em 2,4 min. Na tela de 320 × 640 com CPU desacelerada em 4×, o feed apareceu em 611 ms e o cenário levou 1.395 ms.
- Carga local em sessão autenticada com oito requisições simultâneas. As 200 respostas levaram 613 ms no total, sem falhas, com mediana de 7 ms, p95 de 86 ms e 326 requisições por segundo. O resultado é específico do ambiente de teste.
- Duas contas verificaram o envio e a recuperação de WAV assinado pelo painel OpenPGP. O teste da migração de denúncias do feed usou 130 registros e cobriu lotes, relatos encerrados, dados legados, rotação e adulteração. O servidor passou novamente após a inclusão das verificações de armazenamento.
- Os ensaios opcionais de SMTPS, GitHub, Workers, Qwen e Whisper descritos abaixo foram executados separadamente com suas dependências. Eles não integram a contagem dos 38 cenários.

## Retomada após dd8a3bb

- **Funcional.** Duas contas no Chromium confirmaram consentimento e revogação do mapa com coordenadas simuladas e blocos locais, detalhes de vagas e eventos por cidade e exportação de agenda em UTC. A API percorreu 65 eventos com horários repetidos e negou a página seguinte depois que o espaço se tornou privado. A câmera recebeu uma foto sintética com EXIF. O teste verificou os pixels, as dimensões, a ausência de EXIF no download e a biblioteca vazia antes da confirmação.
- **Técnica.** Os testes de restauração e segurança cobriram conversão de dados legados, rotação de chaves, troca indevida de contexto, revogação do índice durante a análise pela IA e duas decisões concorrentes sobre o mesmo recurso. No piloto, a primeira partida com dados, o reinício, a corrupção da cópia e um destino inseguro foram exercitados. A API de operações limitou o histórico a 20 falhas, não expôs os valores da URL, omitiu rotas desativadas no contrato e comprimiu uma resposta grande sem comprimir a de autenticação.
- **Experiência.** O navegador reproduziu um tom de 440 Hz, desenhou as ondas e respeitou a redução de movimento. Confirmou áudio a 1,5× e liberação ao fechar, lista privada e janela flutuante. O teste da interface de recursos ignorou um resultado tardio após a troca de conta. O painel Dev se recuperou de falha de rede.
- **Comércio isolado.** Três testes em Chromium verificaram cotas de 1, 15 e 70 GiB com isolamento entre contas, assinatura de teste sem cobrança, retirada do acesso e entrega do arquivo privado após um pedido simulado. A loja manteve o original ao remover a oferta. A execução não usou Stripe, cartão, conta de recebimento nem pagamento real.
- **Regressões encontradas.** O Windows reteve um GIF aberto durante a troca do arquivo. O decodificador passou a usar uma entrada em memória para esse formato no Windows. A preparação do feed em 53 gravações passou a usar uma transação. A [execução em Linux e Windows](https://github.com/Adlanboy/DataTree/actions/runs/49921688629) confirmou as duas correções. Depois da inclusão do scanner, um teste de upload selecionava a primeira entrada de arquivo do formulário. A correção identifica o seletor de arquivos pelo nome acessível.
- **Suíte local antes das métricas de alcance.** Com Node 24.22.3 passaram 174 testes no servidor, 191 na interface, 5 no piloto e 5 no módulo móvel. Tipos, build Vite em 3,51 s e sincronização Capacitor passaram. A carga local executou 200 consultas com concorrência 8, zero falhas, mediana de 7 ms, p95 de 75 ms e 408 requisições/s em 491 ms. A amostra curta não estima capacidade em produção. O teste adicional do alcance e a suíte de espaços passaram em 18 casos, incluindo exclusão do histórico, agendamento e deduplicação de visitantes.

## ROOT AI em loopback

- O ensaio opcional [com llama.cpp e Qwen](docs/ROOT_AI.md) usou quatro contas de teste no Chromium. O fluxo confirmou a resposta de uma soma, cota, exclusão e isolamento de histórico (225), consulta por linguagem natural aos nomes de arquivos próprios (226 e 235), leitura e resumo de TXT com cidade e data (227), resumo autorizado de conversa (228), correção de acento (230), tradução de texto (231) e de diálogo (44), legenda para descrição textual (232), classificação de solicitação de senha (236) e perfil com os fatos fornecidos (239).
- O teste recusou inferência sem consentimento, acesso cruzado a documento e análise de conversa após revogação. No servidor foram testados descarte de buscas alteradas, recusa de identificadores inventados e de ordens do provedor no lugar de classificação e ausência de histórico em caso de recusa.
- O modelo inicialmente traduziu sexta-feira como sexto dia, inventou um número de pedido e repetiu a solicitação de senha. Após os controles, retornou Friday e a interface mostrou o alerta de credenciais. Atendimento genérico e uma única sugestão de resposta continuam insuficientes. Amostras curtas não demonstram precisão geral, conformidade jurídica nem desempenho em produção.

A rodada com esquemas estruturados verificou uma proposta de pasta sem alteração até a confirmação e conferiu a pasta final por API (233). A consulta por Python encontrou a conta adulta esperada (234). Uma conta comum teve acesso recusado à moderação e a conta de teste Staff recebeu um alerta de credenciais, sem sanção automática (237). A perda de papel durante a análise teve cobertura no servidor. A busca por frutas encontrou um post que só citava banana e uva (241). Em sondagens adicionais o modelo não expandiu corretamente transporte coletivo para ônibus. Este teste valida a integração em uma amostra e não um índice de precisão. A avaliação de sugestões e de atendimento foi repetida após alterações no formato da resposta.

A rodada seguinte no Chromium confirmou duas alternativas diferentes de resposta ao diálogo consentido e uma sugestão de atendimento pedindo o número do pedido (229 e 240). O teste também confirmou o aviso de seleção de modelo de atendimento. A classificação de intenções ainda varia em perguntas semelhantes e as alternativas podem ser genéricas. A validação refere-se à sugestão revisável, sem envio automático, sem consulta a pedidos reais e sem garantia de acurácia comercial. Os testes de servidor rejeitam duplicatas e identificadores inventados e conferem a substituição de texto não confiável por uma mensagem revisada.

## Verificação e recuperação por e-mail

Para 192, 193 e 199, `npm --prefix client run e2e:mail` passou com o build de produção, Chromium e Nodemailer sobre TLS em loopback. O ensaio gera um certificado temporário com OpenSSL, restringe a confiança adicional ao processo isolado e recebe mensagens em memória. Exercita recusa SMTP, reenvio, confirmação, uso único, troca de senha, revogação do token anterior, login e alerta sem senha ou código. Entrega em domínio público, reputação do remetente e filtros antispam ficam fora desse escopo.

## Contrato da API

O documento exportado na configuração padrão passou pelo [esquema oficial OpenAPI 3.1 de 15/09/2025](https://spec.openapis.org/oas/3.1/schema/2025-09-15) com Draft202012Validator, zero erros, 210 caminhos, 261 operações e 21 corpos descritos. O teste do servidor confere identificadores únicos, parâmetros de caminho, esquemas de autenticação e upload, e exclusão de rotas desativadas. O Chromium em 360 px confirmou acesso autenticado, recuperação de queda, consulta por método, download sem token e leitura do JSON (253). Os detalhes de corpos e respostas continuam parciais.

## Evidências anteriores

| Ensaio | Resultado observado | Escopo |
|---|---|---|
| `npm --prefix client run typecheck` | passou | Migração gradual para TypeScript. Arquivos legados ainda são JavaScript |
| `npm test` em 83c8f3f | 164 servidor, 184 cliente e 4 piloto, sem falhas ou testes ignorados | API, componentes, integração, build de produção e recuperação |
| Reexecução com os novos testes de biblioteca e a verificação da matriz | 165 servidor, 186 cliente e 4 piloto, sem falhas ou testes ignorados | Build de produção e sincronização do Capacitor concluídos |
| Reexecução após a rotação de campos | 167 servidor e 4 piloto, sem falhas ou testes ignorados | Troca de chave em cópia, reversão após dado inválido, proteção de segredos, novo login e recuperação do rascunho |
| Playwright com relay TURN local | 19 passaram em 1,4 min | Chromium, piloto real, sessões independentes, WebRTC, acessibilidade, modo offline e recuperação após falhas |
| Vite | 4,54 s em um build isolado | Pacote de entrada de 386,67 kB, 123,16 kB gzip. Leaflet e OpenPGP em módulos separados |
| `npm --prefix mobile test` e `npm --prefix mobile run sync` | 5 passaram e sincronização concluída | Host e links, política de armazenamento, integração de arquivos e Gradle |
| [GitHub Actions Node 22](https://github.com/Adlanboy/DataTree/actions/runs/49669029825) | Ubuntu e Windows passaram em 83c8f3f | Dependências limpas, tipos e suíte principal |
| [GitHub Actions Android](https://github.com/Adlanboy/DataTree/actions/runs/49669029776) | lint e build de depuração passaram em 83c8f3f | [APK e AAB temporários](https://github.com/Adlanboy/DataTree/actions/runs/49669029776/artifacts/16940012360), sem assinatura comercial |
| FFmpeg, OCR e legendas | 11 passaram | Vídeo sintético, redução de tamanho, resposta parcial, edição, capa, WebVTT, OCR local, gzip e regras de compartilhamento. Provedor de legendas controlado |
| ClamAV 1.4.6 | 2 passaram | Base temporária com assinatura inofensiva, amostra aceita, recusa com verificador ou base indisponível |
| Redis 7.4.12 e mensagens | 14 passaram no ensaio opcional | Presença entre instâncias, expiração, cifragem e revogação em loopback |
| PostgreSQL via PGlite | 3 passaram | Exportação do esquema integrado e cópia de homologação em transação. A aplicação continua operando em SQLite |
| Réplicas S3 | 3 passaram | SDK com endpoint local controlado, integridade, leitura concorrente, consentimento, recusa e revogação durante a recuperação |
| `npm audit` | zero vulnerabilidades conhecidas reportadas nos três conjuntos de dependências | Servidor, cliente e mobile. Não equivale a uma auditoria independente |
| Contêiner | prontidão HTTP 200 com `MEDIA_TOOLS=0` | Build anterior do piloto em ambiente isolado. Faltou espaço para a variante completa. Ferramentas de mídia testadas separadamente no host |

O [CI Node 22](https://github.com/Adlanboy/DataTree/actions/runs/49669861539) e o [build Android](https://github.com/Adlanboy/DataTree/actions/runs/49669861503) também passaram na referência `17f6fef`. A rotação subsequente mudou o servidor e o teste do piloto. O cliente e o projeto Android foram preservados.

Os ensaios opcionais se sobrepõem à suíte principal. Não some as linhas para obter uma contagem de funcionalidades. A [matriz](IMPLEMENTATION_STATUS.md) distingue a validação no escopo dos testes de validação para produção.

## Desempenho observado

Em uma execução local de `npm run test:load`, 200 requisições autenticadas em 8 fluxos concorrentes terminaram em 565 ms, com zero falhas. Foram 354 requisições por segundo, mediana de 8 ms e percentil 95 de 94 ms. O ensaio alterna feed, conta, notificações, conversas e arquivos usando uma conta e cem posts em SQLite. Rede externa, tráfego prolongado e uploads concorrentes não estão representados.

No Chromium em 320 × 640, toque ativo, movimento reduzido e CPU com desaceleração de 4 vezes, o marcador do feed ocorreu em 660 ms e o cenário instrumentado marcou 1.243 ms. Um cenário de desconexão conservou o rascunho das notas. São observações locais de uma execução, sem equivalência com um aparelho de entrada.

## Revisões e integrações

1. **Funcional.** Chamadas, câmera e microfone usam fontes virtuais. O compartilhamento de tela usa quadros sintéticos entre dois clientes, com recusa, parada e volta à câmera. O chat foi exercitado com bloqueios, edição, encaminhamento entre três contas, denúncia, consumo único concorrente e proteção OpenPGP. A leitura de anexos protegidos foi ajustada para a quebra de linha final. O navegador também cobriu a troca de contas, envio retomável, reprodução por intervalos, grupos, votação, loja de teste e transmissão.
2. **Técnica.** Foram revistos a ordem de criação de tabelas e gatilhos, autorização após esperas de rede, limites antes do processamento de JSON, revogação de sessões e concessões, verificação de conteúdo, privacidade das notificações, isolamento dos rascunhos e restauração de backup. O teste de migração provocou uma interrupção em 130 rascunhos e verificou retomada e rejeição de troca de cifras. O teste de mídia recusou o acesso após revogação de uma variante já gerada. Um filtro parcial sem casos correspondentes deixou o processo do teste de feed aberto. O processo foi encerrado e o arquivo completo passou na reexecução.
3. **Experiência.** Foram examinados contraste, foco, nomes acessíveis, teclado, largura e estados de falha. O axe-core percorreu seis áreas em três temas, em 360 × 780. Em acesso e configurações, o ensaio verificou problemas graves e críticos e larguras de 320 a 1.280 pixels. A navegação foi testada com ajuste de fonte, modo compacto e atalho móvel. A janela flutuante foi exercitada com API controlada. Leitores de tela físicos e o seletor nativo de tela continuam pendentes.

## Reprodução

Instale as dependências conforme o [README](README.md), use diretórios descartáveis e mantenha o piloto pessoal parado durante os ensaios.

```sh
npm run status
npm --prefix client run typecheck
npm test
npm run test:load
npm --prefix mobile test
npm --prefix mobile run sync
go -C test/turn run -mod=readonly .
DATATREE_TEST_OCR=1 DATATREE_FFMPEG=1 node --test server/test/media.test.js server/test/video-captions.test.js
DATATREE_TEST_CLAMAV=1 node --test server/test/antivirus.test.js
npm audit --prefix server
npm audit --prefix client
npm audit --prefix mobile
```

O relay temporário do teste usa somente loopback e credenciais descartáveis. Requer Chromium, Go e a porta 3197 disponível. O teste opcional de mídia precisa de FFmpeg com libx264, Tesseract, idioma inglês e fonte compatível. Consulte [presença](docs/PRESENCE.md), [PostgreSQL](docs/POSTGRES.md), [testes de tela](docs/CHAT_SCREEN.md), [Android](ANDROID_BUILD.md) e [limitações](KNOWN_ISSUES.md).

Não houve uso de pagamentos reais ou serviços comerciais de IA. Os testes de contrato não avaliam a qualidade de modelos, entregas reais de email ou notificações push. [Impedimentos](BLOCKERS.md) detalha os recursos externos e revisões para o lançamento. Não há dados de volume ou preços suficientes para uma estimativa de custo.

## Evidências complementares

- Na revisão `df3b977` passaram o TypeScript, o build Vite em 4,14 s, 175 testes de servidor, 192 de interface, 5 do piloto, 5 móveis e 35 cenários Playwright com relay local. A sincronização Capacitor foi feita sem host configurado. O [CI Node 22](https://github.com/Adlanboy/DataTree/actions/runs/49924944618) e o [Android de teste](https://github.com/Adlanboy/DataTree/actions/runs/49924944773) passaram. No ensaio local com 200 consultas e concorrência de 8, houve zero falhas, mediana de 8 ms, p95 de 95 ms e 366 requisições/s em 546 ms. No Chromium com CPU limitada em 4× e tela de 320 × 640, o feed apareceu em 1074 ms. Não é um ensaio físico.
- No Chromium o manifesto e os ícones continuaram disponíveis sem rede. O teste inspecionou os sete recursos públicos em Cache Storage, verificou o retorno online e interrompeu o download do módulo Espaços para conferir a navegação e a recuperação. Também verificou a edição do perfil de equipe por seu dono, recusa de outro membro, alcance após apagar histórico e retomada de upload com posição confirmada. O teste do perfil passou ao localizar a caixa de edição e o parágrafo salvo separadamente.
- Nos quatro testes direcionados seguintes, o mapa manteve os nomes e anúncios originais em interface inglesa. A navegação exibiu ícones vetoriais com nomes acessíveis e aviso de espera lenta. O navegador mediu o estado do botão pressionado e conferiu ausência de movimento dos controles, da transição de seção e do indicador de espera com redução de movimento ativa.

## Integração externa de projetos

Em um projeto privado temporário, o Chromium vinculou `octocat/Hello-World`, recarregou o projeto, leu branch e itens abertos pela API pública do GitHub e removeu o vínculo (292 e 294). A consulta sem participação foi recusada. A primeira execução devolveu 503 porque o Node não usava o proxy exigido pelo ambiente. Com `NODE_USE_ENV_PROXY=1` no Node 24.22.3, o fluxo passou em 6,1 s. Os 11 testes do módulo de espaços incluíram payload inválido e remoção do participante durante a consulta. O ensaio não utiliza token do GitHub nem publica dados no repositório.

## Cache de mídia em borda

O módulo real de distribuição de mídia rodou em Miniflare 4.20260730.0 com origem Express local, duas contas e uploads temporários (258). Para PNG e WebM, a primeira leitura usou HEAD e GET. O acerto de cache repetiu apenas HEAD, com os mesmos bytes e resposta privada. A requisição parcial retornou 206 com os cinco bytes pedidos. Acesso anônimo e leitura após a mudança para privado foram recusados. O teste cobre a lógica do Worker no runtime local. Não houve publicação em CDN externa nem medição de latência entre regiões.

## Voz com inferência local

Em Chromium, FFmpeg e whisper.cpp v1.8.3 com tiny.en, o ensaio de voz passou em chat e biblioteca (43 e 76). O destinatário não conseguiu enviar o áudio do remetente para análise. O remetente autorizou, obteve o trecho esperado sem gravá-lo no histórico e revogou o anexo. A última marca temporária da primeira tentativa extrapolava a amostra de aproximadamente 11 segundos. A correção limita o fim à duração de áudio reportada pelo FFmpeg. A segunda execução conferiu a frase entre blocos, a cota comum de duas operações, o rascunho, a confirmação pelo usuário e a leitura autenticada do WebVTT salvo. Os 15 testes dirigidos de assistente e legendas com FFmpeg habilitado passaram. Veja [instruções e limites](docs/ROOT_AI.md).


## Retomada independente do Android em 25 de dezembro de 2026

A [execução Android 51495367262](https://github.com/Adlanboy/DataTree/actions/runs/51495367262) concluiu a geração, inspeção e instalação dos APKs, mas falhou antes de iniciar o teste instrumentado. O runner não tinha acesso a KVM e o script iniciou o AVD Android 35 com aceleração por software (TCG), dois núcleos virtuais e 1.536 MiB configurados. O sistema informou 2.532.900 kB de memória total. O provedor WebView instalado era `com.android.webview 124.0.6367.219`.

A primeira abertura de `com.datatree.app/.MainActivity` terminou com `APP CRASH (NATIVE)`. Os registros apontaram `SIGTRAP` em `libwebviewchromium.so`, além de encerramentos dos processos sandbox do WebView. Não apareceu uma exceção Java/Kotlin da aplicação que permita atribuir a causa ao código do DataTree. A etapa de instrumentação `offlineLoginAndRecreation` não foi executada; portanto, esse run não valida navegação offline nem recriação da Activity.

Interpretação: é uma falha reproduzida no caminho WebView + emulação por software, ainda sem causa raiz confirmada. Não se deve transformar esse resultado em aprovação, nem relaxar o teste. Próxima investigação: repetir em runner com aceleração de hardware ou aparelho físico, registrar versão do WebView e comparar com uma imagem Android suportada mais recente. Só depois de obter um ambiente estável investigar diferenças específicas do aplicativo.


## Regressão CI em 25 de dezembro de 2026

A execução [51810118423](https://github.com/Adlanboy/DataTree/actions/runs/51810118423), associada à correção de expiração do chat protegido em `232b1e6`, concluiu com sucesso em Linux e Windows usando Node 22. Em cada sistema passaram o typecheck e `npm test`: 4 testes do seletor, 226 do servidor, 264 do cliente e 6 do piloto, totalizando 500 testes por sistema, sem falhas. No Linux também passaram a importação de homologação PostgreSQL e a verificação local de recuperação e alertas via SMTPS. No Windows, essas duas etapas específicas foram corretamente ignoradas pela condição Linux-only do workflow.

A execução confirma a correção do teste que anteriormente tentava criptografar uma mensagem já expirada: agora `seal()` deve recusá-la antes da criptografia. Não representa validação Android nem teste em aparelho físico. A execução Android 51810118489 ainda estava em andamento quando este relatório foi atualizado.


## Regressão CI e nova reprodução Android em 26 de dezembro de 2026

A execução [51810632101](https://github.com/Adlanboy/DataTree/actions/runs/51810632101), no commit `ef3db3678a1c48d4efbc4a9d86c7bb2edb70e4b4`, passou nos jobs Linux e Windows com Node 22. Em ambos foram concluídos `npm ci` do servidor e cliente, typecheck e `npm test`, sem falhas. No Linux também passaram as verificações de importação/homologação PostgreSQL e de recuperação/alertas SMTPS locais. No Windows, essas etapas exclusivas de Linux foram ignoradas conforme o workflow. O resultado completo permanece no [run de CI](https://github.com/Adlanboy/DataTree/actions/runs/51810632101).

A execução [Android 51810632115](https://github.com/Adlanboy/DataTree/actions/runs/51810632115) repetiu o bloqueio. A instalação do SDK, sincronização Capacitor, geração/inspeção do APK e AAB e upload dos artefatos passaram. O AVD Android 35 iniciou com aceleração desativada, sem KVM; o WebView reportado continuou em `com.android.webview 124.0.6367.219`. A primeira abertura de `com.datatree.app/.MainActivity` voltou a terminar em `APP CRASH (NATIVE)`, com `SIGTRAP` em `libwebviewchromium.so` e falhas de inicialização de processos do sistema/sandbox. A etapa instrumentada não chegou a executar. A repetição reforça a associação com o ambiente WebView + emulação por software, mas não determina a causa raiz nem prova que o aplicativo esteja livre de defeitos. Não contar como validação Android.

O workflow atual só dispõe do runner hospedado sem `/dev/kvm` e o script seleciona TCG. Não foi alterado para ocultar a falha nem para reduzir as verificações. Próximo passo: obter um runner com aceleração de hardware ou um aparelho físico autorizado e repetir o mesmo APK/teste; em paralelo, avaliar uma imagem Android/WebView suportada mais recente sem mudar a plataforma de produção.


## Diagnóstico de aceleração Android em 27 de dezembro de 2026

A execução [Android 51953215913](https://github.com/Adlanboy/DataTree/actions/runs/51953215913), no HEAD anterior desta rodada, repetiu a falha na primeira abertura. O log confirma explicitamente `Aceleração do AVD = off`, porque o runner não tinha acesso de leitura/escrita a `/dev/kvm`. O Android 35 iniciou em TCG; a WebView permaneceu em `com.android.webview 124.0.6367.219` e terminou com `SIGTRAP` em `libwebviewchromium.so`. APK/AAB, instalação e compilação DEX passaram; a instrumentação de navegação offline/recriação não foi iniciada.

A revisão do workflow encontrou uma omissão concreta: não havia etapa para habilitar permissões KVM antes de executar o emulador. A documentação oficial do GitHub informa que runners Linux hospedados de 2 vCPU podem usar aceleração Android após habilitar as permissões KVM. Foi adicionada uma etapa condicional que aplica a regra udev e permissões somente quando `/dev/kvm` existe; se o runner não disponibilizar o dispositivo, o workflow registra aviso e preserva o fallback atual. Isso não presume que o próximo teste passará: a validação depende da execução CI disparada pelo commit desta correção.

A [CI geral 51953215931](https://github.com/Adlanboy/DataTree/actions/runs/51953215931) passou em Linux e Windows. A execução Android acima falhou apenas na etapa de abertura. A correção de KVM ainda não foi executada quando este relatório foi escrito.


## Regressão Android com KVM em 28 de dezembro de 2026

A execução [Android 52114744386](https://github.com/Adlanboy/DataTree/actions/runs/52114744386), no HEAD `b6de470772bf8cb10c0ed479996ff832723ed6c6`, passou integralmente. A etapa de habilitação encontrou e configurou o dispositivo KVM; o log registrou `Aceleração do AVD = on`. O emulador Android 35 inicializou em 52 segundos, instalou o APK e o APK instrumentado e abriu `com.datatree.app/.MainActivity`. O foco da janela foi confirmado. Em seguida, `LaunchTest.offlineLoginAndRecreation` foi executado e terminou com `OK (1 test)` em 4,304 segundos. A WebView continuou sendo `com.android.webview 124.0.6367.219`, indicando que a diferença relevante desta execução foi a aceleração de hardware, não a troca do provedor WebView.

A CI geral [52114744362](https://github.com/Adlanboy/DataTree/actions/runs/52114744362) e o push [52114739192](https://github.com/Adlanboy/DataTree/actions/runs/52114739192) também concluíram com sucesso em Linux e Windows. A aprovação Android cobre o teste instrumentado existente de abertura offline e recriação da Activity no emulador Android 35 acelerado. Não equivale a validação em aparelhos físicos, versões adicionais do Android, TalkBack, desempenho de rede móvel ou publicação. A causa operacional do bloqueio anterior foi identificada: sem acesso a KVM, o emulador usava TCG e falhava na inicialização do WebView; com KVM habilitado, o mesmo fluxo passou.

## Revalidação Android e ampliação do ciclo de vida em 29 de dezembro de 2026

A ponta anterior do PR, `77787a778a9b9dfe422cadba81aa2cb36be8c631`, teve CI de pull request concluída com sucesso: [Node/Linux e Windows 52304460470](https://github.com/Adlanboy/DataTree/actions/runs/52304460470) e [Android 52304460567](https://github.com/Adlanboy/DataTree/actions/runs/52304460567). No Android, todas as etapas passaram, incluindo habilitação KVM e o teste instrumentado de abertura offline e recriação da Activity no Android 35. A aprovação geral anterior não foi inferida apenas pelo estado do PR: os jobs foram consultados individualmente e ambos os sistemas Node concluíram com sucesso.

Após essa confirmação, o teste instrumentado foi ampliado para colocar a Activity em `Lifecycle.State.CREATED` e retorná-la a `RESUMED`, verificando novamente a tela de cadastro offline antes de executar `recreate()`. O cenário não preenche credenciais nem envia formulários. Essa alteração foi commitada em `bb5e60a47f3ee08ebbc2c880ba3a26a4f9522fff`; ainda não há resultado de CI para a nova transição de ciclo de vida no momento desta atualização.

A alteração é somente de teste. Não modifica permissões, política de segurança, target SDK ou dados do aplicativo. A próxima execução do workflow Android deve confirmar se a Activity e a WebView preservam a tela nesse ciclo de pausa/retomada. Aparelhos físicos, versões Android adicionais e TalkBack continuam sem validação.

## Retomada de ciclo de vida Android em 30 de dezembro de 2026

A validação do HEAD `a67156d2124094a95997fc14c07fd198878ed1f5` concluiu com sucesso na CI de pull request. A execução [Node/Linux e Windows 52529165690](https://github.com/Adlanboy/DataTree/actions/runs/52529165690) passou nos dois jobs; o push [52529153921](https://github.com/Adlanboy/DataTree/actions/runs/52529153921) também passou nos dois sistemas. No Linux, o log confirma instalação das dependências, typecheck, `npm test`, importação PostgreSQL local e recuperação/alertas SMTPS locais.

A execução [Android 52529165629](https://github.com/Adlanboy/DataTree/actions/runs/52529165629), job `162517862997`, passou integralmente. O runner encontrou KVM e registrou `Aceleração do AVD = on`; o Android 35 inicializou em 54 segundos, instalou o APK e o APK instrumentado, abriu `com.datatree.app/.MainActivity` e confirmou o foco. O teste `LaunchTest.offlineLoginAndRecreation` executou a transição `RESUMED → CREATED → RESUMED`, verificou novamente o formulário offline e recriou a Activity. O resultado instrumentado foi `OK (1 test)`, em 4,756 segundos. A WebView registrada foi `com.android.webview 124.0.6367.219`.

Essa execução valida o novo cenário de ciclo de vida no emulador Android 35 acelerado e o teste de abertura offline. Não valida aparelhos físicos, Android 36, TalkBack, redes móveis ou publicação. A limitação de desempenho em hardware de baixo custo permanece separada e não deve ser considerada resolvida por este teste de emulador.


## Revalidação do HEAD em 31 de dezembro de 2026

No HEAD `c8290d684812803b45226928e5237073d93a3882`, a CI de pull request [52761774750](https://github.com/Adlanboy/DataTree/actions/runs/52761774750) passou em Linux e Windows. O job Linux confirmou `npm ci` para servidor e cliente, typecheck, `npm test`, importação PostgreSQL local e recuperação/alertas SMTPS local; o job Windows também concluiu com sucesso. A execução push [52761768619](https://github.com/Adlanboy/DataTree/actions/runs/52761768619) passou nos dois sistemas Node.

A execução Android [52761774875](https://github.com/Adlanboy/DataTree/actions/runs/52761774875) passou integralmente. O job confirmou KVM habilitado (`Aceleração do AVD = on`), Android 35 inicializado, APK e APK instrumentado instalados e foco da Activity principal. `LaunchTest.offlineLoginAndRecreation` executou a navegação offline, a transição `RESUMED → CREATED → RESUMED`, a verificação da tela após retomada e `ActivityScenario.recreate()`; resultado `OK (1 test)` em 4,562 segundos. O workflow também confirmou a presença do SDK Android 36, mas não executou o emulador nessa versão.

Não considerar esses resultados como validação em aparelho físico, Android 36 em execução, TalkBack ou desempenho em dispositivos de baixo custo. Nenhum dado real foi utilizado e nenhuma publicação foi realizada.


## Matriz Android 35 e 36 — 1º de janeiro de 2027

A ponta verificada antes desta alteração foi o HEAD `e5095ec4d07e1e766027b453a2ccd0413fa936fd`. As execuções [Android 52974365698](https://github.com/Adlanboy/DataTree/actions/runs/52974365698) e [CI Node 52974365742](https://github.com/Adlanboy/DataTree/actions/runs/52974365742) concluíram com sucesso. No Android, todas as etapas passaram, incluindo KVM e `LaunchTest.offlineLoginAndRecreation` no Android 35. Linux e Windows passaram instalação, typecheck e `npm test`; o Linux também concluiu PostgreSQL local e SMTPS local.

Para ampliar a cobertura sem substituir o baseline, o script `mobile/scripts/emulator-ci.sh` agora aceita `DATATREE_ANDROID_API_LEVEL`, mantendo 35 como padrão. O workflow executa o mesmo APK e o mesmo teste instrumentado primeiro no Android 35 e depois no Android 36, cada um em AVD descartável e com KVM quando disponível. A imagem do sistema é instalada pelo SDK Manager durante a execução. Esta alteração foi commitada, mas a matriz Android 36 ainda depende da CI subsequente; não contar como aprovada até haver resultado instrumentado confirmado. Não altera target SDK, permissões do app ou dados reais.


## Diagnóstico da matriz Android 35/36 — 2 de janeiro de 2027

A execução Android [53148013800](https://github.com/Adlanboy/DataTree/actions/runs/53148013800) concluiu a etapa Android 35 com sucesso: KVM ativo, APK e teste instrumentado instalados, Activity aberta e `LaunchTest.offlineLoginAndRecreation` aprovado (`OK (1 test)`). A etapa Android 36 instalou a imagem, iniciou o emulador acelerado, abriu a Activity e também aprovou o mesmo teste (`OK (1 test)`, 7,243 s). Porém, o script terminou antes de executar o teste Android 36: a segunda invocação tentou criar novamente `$RUNNER_TEMP/datatree-avd` e falhou com `mkdir: ... File exists`. Portanto, este run **não valida Android 36 instrumentado**; confirma apenas a inicialização e abertura inicial nessa imagem. A CI Node/Linux e Windows [53148013855](https://github.com/Adlanboy/DataTree/actions/runs/53148013855) passou, assim como o push [53148009399](https://github.com/Adlanboy/DataTree/actions/runs/53148009399).

Correção aplicada em `mobile/scripts/emulator-ci.sh`: cada API usa agora um diretório AVD isolado (`datatree-avd-35` / `datatree-avd-36`) e a criação é idempotente. A nova execução precisa confirmar o ciclo completo antes de marcar Android 36 como aprovado.
