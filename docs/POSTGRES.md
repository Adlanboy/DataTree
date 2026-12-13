# PostgreSQL para homologação

O DataTree continua executando sobre SQLite. O utilitário `server/src/export-postgres.js` oferece uma migração unidirecional para homologação, análise de compatibilidade e conferência dos dados em um PostgreSQL isolado. Não há um adaptador PostgreSQL para servir o aplicativo. Não troque a configuração de produção.

## Procedimento com dados sintéticos

1. Inicialize o piloto em diretórios descartáveis com dados de teste e encerre-o.
2. Faça um backup v2 em um diretório privado fora do repositório. O exportador lê somente backups verificados.
3. Gere o script em outro diretório protegido, também fora do Git. Exija um destino novo. Nunca publique o script ou o backup.

```sh
npm run backup:pilot -- /tmp/datatree-homologacao-backup
node server/src/export-postgres.js /tmp/datatree-homologacao-backup /tmp/datatree-homologacao.sql
```

4. Importe numa **base descartável e vazia** por uma conexão local de homologação com privilégios mínimos. O exemplo presume que essa base local já exista e que a autenticação esteja configurada fora do terminal.

```sh
psql -X --set ON_ERROR_STOP=on --dbname datatree_homologacao --file /tmp/datatree-homologacao.sql
psql -X --dbname datatree_homologacao -c 'SELECT count(*) FROM datatree_import.users'
```

A cópia SQL tem modo 0600 e deve ser tratada como dado sensível. Valores binários e textos são codificados em hexadecimal, o que não oferece proteção criptográfica. Use armazenamento cifrado, controle de acesso e política de retenção. Nenhum backup de usuário real foi usado nesta execução.

## Contrato e reversão

A ferramenta valida o manifesto SHA-256, executa as verificações de consistência e chaves estrangeiras do SQLite e lê registros em uma transação. Não usa a rede. Gera um comando de criação de esquema novo chamado `datatree_import` e falha se o esquema já existir. Não há comandos de sobrescrita ou remoção do banco de origem. Uma falha de importação deve abortar a transação. Antes de reutilizar o destino, confirme que a transação foi revertida. O retorno operacional consiste em manter o piloto no SQLite original.

- Tipos migrados abrangem TEXT, INTEGER de 64 bits, REAL e BLOB. A coluna de ordenação interna rowid é materializada em tabelas que a utilizam.
- Chaves primárias, índices únicos simples e compostos, referências, ações de integridade e a unicidade condicional das contestações abertas são traduzidas. O relatório indica outros índices únicos parciais ou de expressão omitidos.
- Índices derivados FTS5, tabelas internas de pesquisa, índices de desempenho, gatilhos, valores padrão e CHECKs não são reproduzidos. O importador rejeita identificadores e tipos desconhecidos. Não executa DDL SQLite fornecida pelo backup.
- Arquivos em disco permanecem no backup. O banco contém suas referências. Não execute tarefas de entrega ou processamento a partir dessa cópia.

Antes de adotar PostgreSQL no servidor, será necessário migrar os repositórios síncronos, as transações imediatas, a paginação por rowid, a pesquisa FTS5, o uso de PRAGMA, os gatilhos e a semântica de conflito. Defina uma estratégia de transação para consumo único, convites e atualização de cotas. Teste migrações e restauração em instalação PostgreSQL real, com carga concorrente, isolamento de usuários e comparação de registros.

## Testes

`node --test server/test/postgres.test.js` verifica uma cópia sintética, integridade do backup, tratamento de valores inválidos e o esquema integrado. É possível validar também o SQL dentro de PostgreSQL embarcado usando o pacote PGlite em diretório temporário. Configure a variável de teste apenas com um módulo local confiável.

```sh
npm install --prefix /tmp/datatree-pglite --ignore-scripts @electric-sql/pglite@0.6.3
DATATREE_PGLITE_MODULE=/tmp/datatree-pglite/node_modules/@electric-sql/pglite/dist/index.js node --test server/test/postgres.test.js
```

O ensaio local executou três testes com PGlite, incluindo importação de dados com Unicode, bytes, inteiros maiores que a precisão de Number e rejeição de referência inválida. O esquema integrado tinha 93 tabelas na revisão ensaiada. Não houve teste de replicação ou conexão com um serviço PostgreSQL externo.
