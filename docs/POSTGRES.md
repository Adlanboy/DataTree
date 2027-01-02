# PostgreSQL para homologação

O DataTree continua executando sobre SQLite. O utilitário `server/src/export-postgres.js` oferece uma migração unidirecional para homologação, análise de compatibilidade e conferência dos dados em um PostgreSQL isolado. Não há um adaptador PostgreSQL para servir o aplicativo. Não troque a configuração de produção.

## Procedimento com dados sintéticos

1. Inicialize o piloto em diretórios descartáveis com dados de teste e encerre-o.
2. Faça um backup v2 em um diretório privado fora do repositório. O exportador lê somente backups v2 verificados. Para partir de uma cópia cifrada v3, restaure-a em volume privado separado com o utilitário do piloto e use o inventário v2 da pasta restaurada antes de reabrir o banco.
3. Se a origem for antiga, conclua a proteção de campos numa restauração isolada com rotação ou no piloto de teste e gere novo backup após encerrar a instância. Gere o script em outro diretório protegido, também fora do Git. Exija um destino novo. Nunca publique o script ou o backup.

```sh
npm run backup:pilot -- /tmp/datatree-homologacao-backup
node server/src/export-postgres.js /tmp/datatree-homologacao-backup /tmp/datatree-homologacao.sql
```

4. Importe numa **base descartável e vazia** com PostgreSQL 12 ou superior e PL/pgSQL habilitado por uma conexão local de homologação com privilégios mínimos. O exemplo presume que essa base local já exista e que a autenticação esteja configurada fora do terminal.

```sh
psql -X --set ON_ERROR_STOP=on --dbname datatree_homologacao --file /tmp/datatree-homologacao.sql
psql -X --dbname datatree_homologacao -c 'SELECT count(*) FROM datatree_import.users'
```

A cópia SQL tem modo 0600 e deve ser tratada como dado sensível. Valores binários e textos são codificados em hexadecimal, o que não oferece proteção criptográfica. Use armazenamento cifrado, controle de acesso e política de retenção. Nenhum backup de usuário real foi usado nesta execução.

## Conferência de uma importação existente

Gere o verificador a partir do mesmo backup v2 e execute-o no destino de homologação antes de liberar escritas. Use a conta proprietária do esquema ou uma conta com acesso de leitura às tabelas e sequências. Reserve um arquivo novo com permissão restrita.

```sh
node server/src/export-postgres.js --verify-only /tmp/datatree-homologacao-backup /tmp/datatree-conferencia.sql
psql -X --set ON_ERROR_STOP=on --dbname datatree_homologacao --file /tmp/datatree-conferencia.sql
```

O script faz uma leitura consistente em transação `REPEATABLE READ READ ONLY`. Confere as tabelas, a ordem e os nomes das colunas, tipos, nulabilidade, marcadores de identidade e geração, contagens, resumos dos valores e posições das sequências. O arquivo guarda metadados e resumos sensíveis. Em caso de divergência, o processo termina com erro e preserva o destino. Uma segunda importação também recusa um esquema já existente.

Faça a conferência em uma cópia isolada, sem escritores. Sequências podem mudar fora da visão transacional até quando uma inserção é revertida. A conferência não cobre definições de índices, permissões, gatilhos, expressões calculadas ou todas as restrições. Havendo diferenças, preserve os dois lados para diagnóstico e teste uma nova importação em outro banco vazio.

## Contrato e reversão

A ferramenta valida o manifesto SHA-256, executa as verificações de consistência e chaves estrangeiras do SQLite e lê registros em uma transação. Não usa a rede. Gera um comando de criação de esquema novo chamado `datatree_import` e falha se o esquema já existir. Não há comandos de sobrescrita ou remoção do banco de origem. Uma falha de importação deve abortar a transação. Antes de reutilizar o destino, confirme que a transação foi revertida. O retorno operacional consiste em manter o piloto no SQLite original.

- Tipos migrados abrangem TEXT, INTEGER de 64 bits, REAL e BLOB. A origem deve usar a codificação UTF-8 padrão do DataTree. A exportação rejeita texto com bytes nulos, UTF-8 malformado ou valores binários em colunas de texto.
- Cada comando de inserção agrupa até 128 registros e até 256 KiB de valores SQL. Registros maiores seguem individualmente. Antes do COMMIT, uma verificação compara a quantidade de linhas de cada tabela com o total lido na origem. A conferência também percorre as linhas por chave e compara um resumo SHA-256 incremental dos valores em ordem determinística, distinguindo nulo, vazio, texto e bytes conforme o tipo da coluna. Isso detecta falhas de cópia, inclusive quando a contagem coincide. Verifique a procedência do arquivo antes da execução, pois o resumo contido no SQL não autentica o próprio script. Se houver divergência, a transação é abortada.
- A coluna de ordenação interna rowid é materializada em tabelas que a utilizam. A sequência de identidade considera o maior identificador positivo importado. Para chaves `AUTOINCREMENT`, preserva também o último valor maior guardado em `sqlite_sequence`, inclusive quando a tabela foi esvaziada. Uma sequência ambígua, negativa ou com tipo incompatível interrompe a exportação. Nas tabelas em que a chave INTEGER PRIMARY KEY é um alias, ela gera a identidade e a coluna rowid é calculada a partir da chave. Para inserir registros novos, omita a coluna de identidade. A sequência pode deixar lacunas após reversões e não representa a ordem dos commits.
- Chaves primárias, índices únicos simples e compostos, referências, ações de integridade e a unicidade condicional das contestações abertas são traduzidas. O relatório indica outros índices únicos parciais ou de expressão omitidos.
- O relatório informa quantos índices adicionais foram criados e lista índices e padrões omitidos. O exportador traduz as direções das colunas, a ordenação de valores nulos e filtros simples por presença, ausência e sinalizadores 0 ou 1 combinados com AND. Literais inteiros de 64 bits, decimais e de texto passam pela validação do tipo. Expressões e ordenações específicas do SQLite ficam de fora. O script monta novas definições a partir de metadados validados.
- Índices derivados FTS5, tabelas internas de pesquisa, gatilhos, padrões calculados e CHECKs da origem não são reproduzidos. O exportador aplica regras próprias fixas para as colunas protegidas. O importador rejeita identificadores e tipos desconhecidos. Não executa DDL SQLite fornecida pelo backup.
- Arquivos em disco permanecem no backup. O banco contém suas referências. Não execute tarefas de entrega ou processamento a partir dessa cópia.

Antes de adotar PostgreSQL no servidor, será necessário migrar os repositórios síncronos, as transações imediatas, a paginação por rowid, a pesquisa FTS5, o uso de PRAGMA, os gatilhos e a semântica de conflito. Defina uma estratégia de transação para consumo único, convites e atualização de cotas. Teste migrações e restauração em instalação PostgreSQL real, com carga concorrente, isolamento de usuários e comparação de registros.

## Testes

`node --test server/test/postgres.test.js` verifica uma cópia sintética, integridade do backup, tratamento de valores inválidos e o esquema integrado. É possível validar também o SQL dentro de PostgreSQL embarcado usando o pacote PGlite em diretório temporário. Configure a variável de teste apenas com um módulo local confiável.

```sh
npm install --prefix /tmp/datatree-pglite --ignore-scripts @electric-sql/pglite@0.6.3
DATATREE_PGLITE_MODULE=/tmp/datatree-pglite/node_modules/@electric-sql/pglite/dist/index.js node --test server/test/postgres.test.js
```

A suíte de nove testes inclui a execução do SQL com PGlite. A cobertura abrange Unicode, bytes inválidos, inteiros acima da precisão de Number, referências inválidas, omissões explícitas, índices parciais, valores padrão, geração de identidades, tamanho dos lotes e reversão de transação.

## Motor nativo

Em Linux, use PostgreSQL com os programas `initdb`, `pg_ctl`, `psql` e `pg_config` disponíveis. Execute com um usuário comum, depois de instalar as dependências do servidor.

```sh
DATATREE_PG_BIN="$(pg_config --bindir)" node server/scripts/check-postgres.mjs
```

O ensaio automatizado cria uma base SQLite sintética e um cluster descartável de PostgreSQL. O banco aceita autenticação local por identidade do sistema operacional e fica restrito a um socket dentro da pasta de teste. Nenhuma conexão TCP é aberta. O teste confere o número de tabelas, uma relação com exclusão em cascata, a restauração dos vínculos via rollback e a unicidade de um recurso aberto por usuário. A primeira tentativa omite deliberadamente um lote e verifica a ausência do esquema após a falha. Outra tentativa troca dois valores mantendo contagem e soma e exige a reversão. Com a importação íntegra, o ensaio repete a conferência e detecta isoladamente a alteração de uma coluna, o conteúdo divergente de uma linha e o avanço indevido de uma sequência. Oito conexões paralelas solicitam novos identificadores e tentam abrir contestações para a mesma conta. Ao final, o script encerra apenas o cluster de teste.

Na execução local com PostgreSQL 17.12, o exportador produziu 102 tabelas, 2.058 linhas de teste e 65 índices adicionais, sem omissões de índices ou valores padrão no esquema carregado. Os 2.048 registros de uso da IA foram agrupados em 16 lotes. A importação incompleta foi revertida. As oito gravações simultâneas obtiveram identificadores distintos acima do máximo importado e houve apenas uma contestação aberta. O resultado se limita ao caminho de homologação. O servidor da aplicação ainda executa sobre SQLite.

Após a introdução do marcador de chave e da migração 9, a nova execução com PostgreSQL 17.12 importou 103 tabelas, 2.061 linhas e 65 índices adicionais, sem omissões de índices ou valores padrão e com reversão verificada. A coluna de mensagens permanece cifrada no destino. As funções de leitura e os gatilhos de escrita do servidor SQLite não são portados pelo exportador.


### Colunas protegidas

Antes de escrever SQL, a exportação confere campos de mensagens diretas, itens dos espaços, agenda, coleções, rascunhos, recursos, denúncias, sessões e histórico de segurança. Também recusa filtros não migrados. O destino aplica CHECKs específicos a 11 tabelas. As verificações detectam texto em colunas que deveriam estar vazias ou marcadores ausentes. Não usam as chaves, não verificam a autenticidade dos envelopes e não substituem a autorização da API. Eventos, produtos, vagas e serviços do catálogo mantêm suas colunas de busca.

O ensaio local após a migração 10 carregou 103 tabelas, 2.063 registros e 65 índices adicionais no PostgreSQL 17.12. Conferiu a igualdade de um envelope de mensagem, rejeitou uma atualização de texto direto e uma inserção de grupo em aberto e manteve a reversão e os 8 escritores concorrentes.

Na migração 11, a execução com PostgreSQL 17.12 importou 103 tabelas, 2.065 linhas e 66 índices adicionais, com 8 escritores. O teste confirmou a preservação do cartão cifrado, recusou uma atualização com título aberto e exigiu reversão da carga incompleta ou com valores trocados.

O ensaio de conferência separada com PostgreSQL 17.12 carregou 103 tabelas, 2.065 linhas e 67 índices adicionais, com oito escritores após a verificação. No PGlite, o próximo identificador após excluir 9.007.199.254.740.993 foi 9.007.199.254.740.994. A tabela de teste esvaziada após o identificador 7 recebeu 8.

Após a migração 12, o ensaio importou 103 tabelas, 2.067 linhas e 67 índices adicionais. Conferiu a igualdade do envelope do currículo e a recusa de escrita em aberto na coluna legada, além de repetir a conferência separada em modo de leitura.
