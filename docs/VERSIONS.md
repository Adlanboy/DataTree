# Versões de arquivos

Abra **Organizar biblioteca**, escolha o arquivo e selecione **Histórico de versões**. Guarde o conteúdo atual ou associe uma revisão já enviada à sua biblioteca com o mesmo tipo de arquivo. A data, a pasta, o tamanho e o nome ajudam a distinguir os arquivos. Cada registro representa uma cópia completa privada. Somente o titular tem acesso, inclusive quando o arquivo principal está público ou o destinatário tem acesso de edição.

**Restaurar versão** cria um arquivo privado na raiz, com identificador novo, sem permissões, links, conversas ou publicações herdados. Os destinatários do original continuam vendo o mesmo conteúdo. A restauração verifica o tamanho e o SHA-256 da cópia antes de confirmar a gravação. Esta versão do DataTree mantém o histórico binário por solicitação do titular. As edições de nome, tags e descrição têm histórico automático separado.

## Limites e retenção

- Cada arquivo aceita até 20 versões de conteúdo distinto. Cada cópia e cada restauração consomem a cota do titular. A cota é verificada novamente na transação final.
- A lixeira conserva o histórico privado e o consumo. Recuperar o arquivo religa as versões ao novo identificador. Apagar definitivamente o arquivo também remove suas versões. A remoção de uma versão avulsa requer confirmação na interface.
- A retirada do índice ocorre na transação de exclusão. A fila local de exclusões tenta liberar os bytes a cada 30 segundos e ao reiniciar. Cópias de segurança anteriores podem conservar os dados conforme o prazo de retenção da instalação.
- O backup do piloto inclui as versões. A restauração do piloto confere a presença de cada arquivo indexado. O envio opcional de réplicas S3 cobre os arquivos ativos, inclusive os restaurados, e não inclui o histórico privado.
- As versões preservam o conteúdo e metadados básicos. Legendas adicionais, permissões, miniaturas e estatísticas de exibição pertencem ao arquivo de origem.

## API autenticada

As rotas abaixo são relativas a `/api/library/:id/versions`. O identificador inicial é o arquivo de referência do titular.

| Método | Caminho | Ação |
| --- | --- | --- |
| GET | raiz | Listar versões por ordem de criação decrescente |
| POST | raiz | Guardar o conteúdo atual com `{}` ou enviar `{"sourceId":"identificador"}` para associar outra versão |
| POST | `/:version/restore` | Criar uma cópia privada e retornar o arquivo |
| DELETE | `/:version` | Remover a versão indicada |

A API responde com 404 para arquivos indisponíveis ou de outra conta, 400 para cota insuficiente ou formato diferente, 409 para conflitos e 429 quando a fila está ocupada. O cliente deve consultar novamente o histórico após uma interrupção de rede.

## Testes

Na raiz, execute os comandos abaixo com dados temporários e porta local disponível para o servidor de teste.

```sh
node --test server/test/file-snapshots.test.js server/test/restore.test.js
(cd client && node --loader ./src/test/jsx-loader.js src/test/file-versions.test.jsx)
```

As verificações cobrem autorização, concorrência, tamanho e integridade, retenção na lixeira, remoção por conta, inventário incompleto na restauração e comportamento do painel após erro de rede. A interface foi exercitada em DOM simulado.

## Edição compartilhada

Com permissão de edição em um TXT UTF-8 de até 64 KiB, use **Sugerir edição de TXT** nos recebidos. O autor pode retirar a sugestão. O titular abre **Comparar textos**, confere original e proposta, e escolhe se quer aceitar. Aceitar guarda uma versão privada no histórico, sem trocar o conteúdo de links já compartilhados. É possível restaurá-la separadamente.

A proposta ocupa a cota do editor até o aceite. O servidor confere a concessão, o conteúdo base e a cota do titular novamente no aceite. Revogar a concessão invalida as propostas associadas. Documentos Office têm visualização local, sem edição colaborativa. A edição de descrição continua disponível nos arquivos com essa permissão.
