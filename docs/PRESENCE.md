# Cache de presença

A presença em mensagens é opcional. Só o titular ativa o compartilhamento. O servidor exige conversa anterior e permissão de envio nos dois sentidos. Os estados indicam digitação, gravação ou inatividade recente naquela conversa. O horário indica a última atualização observada. Não é um registro de todas as sessões abertas.

Sem configuração externa o cache usa memória local com limite de 5.000 registros e validade lógica de 24 horas. Para que processos autorizados compartilhem o cache, configure as duas variáveis a seguir no servidor.

| Variável | Uso |
| --- | --- |
| `REDIS_URL` | Redis com TLS via `rediss://`. O esquema `redis://` é permitido apenas em loopback. |
| `REDIS_PRESENCE_SECRET` | Segredo aleatório de pelo menos 32 bytes. Compartilhe somente entre as instâncias do mesmo ambiente. |

O cache Redis mantém chaves derivadas com HMAC-SHA256, conteúdo cifrado pelo cofre do servidor e expiração de 24 horas. A proteção usa os identificadores de revisão das duas contas. Alterações de preferência ou bloqueios invalidam os estados anteriores, mesmo em caso de falha na rede. A aplicação revalida sessão, consentimento e permissões após aguardar o Redis. Se a conexão falhar, a instância atende com seu cache local e tenta novamente após 30 segundos. A contingência pode produzir indicação defasada ou ausente em outra instância. O Redis não transporta mensagens ou tokens, nem distribui eventos WebSocket entre processos.

Restrinja a conta Redis ao prefixo `datatree:presence:*` e aos comandos de conexão, leitura, escrita e remoção necessários. Prefira cache de memória sem persistência e sem cópias prolongadas. Não exponha a porta publicamente. Segredos devem vir de um gerenciador externo à árvore de código.

## Testes

`node --test server/test/presence.test.js` testa expiração local, remoção, configuração e rejeição de conexões remotas em texto claro. Para testar a comunicação entre instâncias, inicie um Redis descartável em loopback com persistência desativada. A variável `DATATREE_TEST_REDIS_PORT` deve apontar exclusivamente para essa instância.

```sh
DATATREE_TEST_REDIS_PORT=6379 node --test server/test/presence.test.js
```

O ensaio foi executado em Redis 7.4.12 local e verificou compartilhamento, expiração, separação por chave, cifragem e revogação. Não cobre failover de cluster nem infraestrutura externa.
