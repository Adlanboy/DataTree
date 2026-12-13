# Extensões de espaços

O DataTree oferece painéis de leitura definidos em JSON. Em **Espaços → Extensões do espaço**, o responsável escolhe o painel, revisa cada permissão e confirma a ativação. Cada participante passa a ver indicadores calculados sobre a página de atividades que pode consultar. Os filtros e a paginação alteram os números. Os valores podem diferir entre pessoas devido aos bloqueios e às permissões.

**Entregas do projeto** conta tarefas abertas, atrasadas e concluídas. Uma tarefa sem prazo não entra em atraso. **Participação da comunidade** conta eventos futuros, enquetes e votos. Os totais usam a representação da enquete já disponível ao participante. A extensão não recebe a identidade dos votantes.

O responsável pode desativar cada painel no mesmo local. A próxima leitura já reflete a revogação. A interface de outros dispositivos depende da atualização do espaço. A transferência de propriedade revoga os painéis na própria transação. Os recursos de GitHub e iCalendar continuam com seus controles específicos em [Espaços](SPACES.md).

## Contrato de contribuição

O catálogo fica em [space-extensions.json](../server/src/space-extensions.json), distribuído com o servidor. Uma contribuição pode combinar as métricas da tabela abaixo em um objeto como este.

```json
{
  "id": "prazos",
  "version": 1,
  "name": "Monitor de prazos",
  "metrics": ["tasks.overdue", "events.upcoming"]
}
```

| Métrica | Permissões de leitura exigidas |
| --- | --- |
| `tasks.open`, `tasks.completed` | `tasks.status` |
| `tasks.overdue` | `tasks.status`, `tasks.dates` |
| `events.upcoming` | `events.dates` |
| `polls.count` | `polls.total` |
| `polls.ballots` | `polls.results` |

O catálogo aceita até 16 objetos. Cada identificador começa com uma letra minúscula ASCII, tem de 2 a 32 caracteres e pode conter dígitos e hífens. Use um nome de 2 a 60 caracteres, versão inteira positiva e uma a seis métricas distintas. O servidor rejeita na inicialização chaves adicionais, identificadores duplicados e métricas desconhecidas. O contrato não aceita scripts, URLs, HTML, acesso a arquivos ou consultas SQL.

Revise a contribuição, execute os testes e distribua o catálogo com o servidor. Ao alterar a semântica de uma métrica no código, incremente a versão em todos os painéis afetados. O servidor deriva permissões e calcula a revisão SHA-256 sobre identificador, versão, nome, métricas e permissões. Remover ou alterar o manifesto invalida concessões anteriores na próxima inicialização. Uma reversão exige novas autorizações. Mantenha o mesmo catálogo em todas as instâncias.

## API autenticada

| Operação | Contrato |
| --- | --- |
| `GET /api/spaces/:spaceId` | O campo `extensions` traz o catálogo ao responsável, os painéis ativos aos membros e uma lista vazia aos visitantes autorizados. Cada objeto contém `id`, `name`, `version`, `revision`, `permissions`, `active`, `approvedAt` e `values`. Cada permissão tem `key` e `label`. Os indicadores ativos acrescentam `value` numérico. |
| `PUT /api/spaces/:spaceId/extensions/:extensionId` | Somente o responsável. Envie JSON com `revision` idêntica à recebida e `permissions` contendo exatamente as chaves autorizadas. Uma revisão obsoleta retorna 409 e permissões divergentes retornam 403. Uma nova tentativa idêntica preserva a data de aprovação. |
| `DELETE /api/spaces/:spaceId/extensions/:extensionId` | Somente o responsável. Revoga a extensão no espaço selecionado. A repetição é segura. |

As escritas bem-sucedidas retornam 204. O servidor aplica os mesmos controles de autenticação, visibilidade e limite de requisições dos espaços. A tabela SQLite `space_extensions` guarda somente espaço, responsável, identificador, revisão e data de aprovação. As métricas não são armazenadas em cache ou compartilhadas entre usuários.

## Testes

```sh
node --test server/test/space-extensions.test.js server/test/spaces.test.js
cd client
node --loader ./src/test/jsx-loader.js --test src/test/space-extensions.test.jsx src/test/spaces.test.jsx
```

Os testes de API usam SQLite temporário e HTTP local. Os testes de interface usam DOM simulado, incluindo o recarregamento da página de espaços após cada alteração. Os painéis são locais. Não há loja pública de extensões ou instalação remota de código.
