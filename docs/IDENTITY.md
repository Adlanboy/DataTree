# Identidade e descoberta local

## Perfis

Em **Meu perfil → Editar perfil**, o titular pode escolher uma foto, um avatar GIF de até 256 KiB ou uma capa. O navegador recorta a capa em 3:1. O servidor decodifica a imagem, limita pixels e quadros, normaliza o GIF e a capa e remove metadados conhecidos de JPEG. O avatar legado ainda é uma imagem de interação acessível a quem conhece seu URL aleatório. Não use o avatar para fotos confidenciais. Capas exigem autorização em cada leitura.

A seção profissional permite escolher perfil pessoal, criador, empresa ou organização e publicar portfólio, experiência, educação, competências, interesses separados por vírgulas e status. Essas informações são autodeclaradas. Não alteram os privilégios de Usuário, Staff e Dev. A trajetória preenchida e dez publicações visíveis ao público do perfil geram distintivos. O selo de nome usa validação separada.

Perfis privados aceitam solicitações por nome de usuário exato em **Solicitações para seguir**. A resposta não revela a existência do destinatário. Somente o titular pode aprovar, recusar ou revogar um pedido. Uma aprovação permite acesso ao perfil e às publicações destinadas ao perfil. Restrições de publicação e arquivo continuam valendo. Uma relação anterior à privatização não concede acesso automaticamente. Mudar o nível de privacidade, deixar de seguir ou bloquear uma das partes remove as autorizações correspondentes. Amigos são duas contas que seguem uma à outra.

O link individual `/?profile=usuario` exige sessão. O nome escolhido no cadastro compõe o endereço. Em **Compartilhar perfil**, use o QR Code ou envie o perfil digitando um destinatário. O cartão `/?card=usuario` tem publicação independente e exige perfil público para entrar no ar. O editor permite arrastar os links ou movê-los por botões. Cliques são aproximados e agregados por endereço, sem guardar identidade de visitantes. A contagem é privada e some ao remover o último link com aquele endereço.

## API

| Método e rota | Finalidade |
| --- | --- |
| `PATCH /api/me/profile` | Persiste os dados básicos, `avatarImage`, `coverImage` e `identity` na mesma transação. `coverImage: null` remove a capa. |
| `GET /api/covers/:token` | Lê o JPEG após checar sessão e visibilidade. |
| `POST /api/me/follow-requests` | Recebe `username` e retorna 202. |
| `GET /api/me/follow-requests` | Lista solicitações e autorizações recebidas. |
| `PATCH /api/me/follow-requests/:viewer` | Aceita `action` com `approve`, `deny` ou `revoke`. |
| `PUT /api/me/card` | Salva links HTTPS e ícone opcional. |
| `POST /api/public/cards/:username/click` | Confere `index` e `url` no cartão publicado antes de incrementar. |
| `POST /api/map/discover` | Recebe `latitude` e `longitude` ou uma `city`. |
| `GET /api/spaces/local?city=…` | Lista espaços, eventos e vagas por cidade declarada. |
| `GET /api/spaces/:spaceId/entries/:id` | Abre os detalhes do evento com data e opção de salvar na agenda. |

## Verificação de nome

A opção de confirmar faixa etária começa desmarcada. Apenas com autorização adicional o pedido inclui `ageConsent=true` e o link recebe `age_band=under_18`. O provedor deve devolver `under_18` booleano no comprovante somente nesse fluxo. Não envie data de nascimento nem documento. Um valor verdadeiro aciona a mesma proteção da declaração de menoridade na transação de consumo. Um valor falso não promove a conta, não habilita GPS e não reverte restrições. A remoção do selo também não as reverte.

Os desafios e selos dependem da origem HTTPS e chave pública configuradas. Um comprovante tem validade máxima de dez minutos. Desafios e selos anteriores à migração 8 ou ligados a outro emissor exigem nova verificação. O uso de uma autoridade real depende de homologação de privacidade, identificação e revogação.

A implantação precisa de um verificador confiável com URL HTTPS em `IDENTITY_PROVIDER` e chave pública RSA PEM de pelo menos 2048 bits em `IDENTITY_PUBLIC_KEY`. Sem configuração válida, a solicitação responde 503. Nenhum verificador de produção foi contratado ou testado.

Com consentimento, `POST /api/me/identity-proof` recebe `{"consent":true}` e emite um link com desafio aleatório válido por dez minutos. O titular valida o nome no serviço escolhido pela implantação e retorna um JWT assinado ao campo de comprovante. O provedor deve emitir JWT RS256 com `iss` igual à origem do provedor, `aud=datatree-profile`, `nonce` recebido, `iat`, `exp`, `name` igual ao nome da conta e `identity_verified=true`. O endpoint `PUT` consome o desafio uma única vez. `DELETE` cancela o selo. Alterar o nome cancela a verificação e o selo expira em 90 dias. O banco guarda o prazo, o vínculo com o emissor e a política de proteção aplicável. Não arquiva o comprovante nem documentos. Antes de ativar, revise a identificação do titular pelo provedor, riscos de compartilhamento de desafio, revogação e base legal.

## Localização

Quando o titular declara ser menor, só ele recebe a cidade cadastrada nas respostas de perfil. A busca por região deixa de listar seus lugares marcados, inclusive para seguidores aprovados.

Apenas uma ação do usuário inicia a busca por GPS. A tela permite consultar a região salva ou digitar uma cidade. Coordenadas novas são arredondadas em células de 0,05° antes de serem enviadas pelo navegador e na gravação pelo servidor. Nas APIs legadas de mapa só aparecem faixas de distância. A região de terceiros exige autorização separada para marcador em perfil público adulto. É uma área aproximada e ainda pode indicar uma vizinhança. A política admite somente amigos mútuos, uma janela diária em UTC e um prazo de validade configurado na hora local. Sair do mapa desativa marcadores. Limpar a localização também remove as coordenadas.

O modo de menor de idade bloqueia descoberta e retenção de coordenadas. É uma declaração voluntária e não comprova idade. A desativação dessa proteção pelo usuário é vedada no servidor. A revisão responsável e a confirmação de idade exigem um processo antes do lançamento. São permitidas até 15 consultas por conta por minuto e até 36 perfis por resposta. Filtros de profissão, distância e interesses se aplicam aos resultados carregados. A ordenação privilegia faixas de distância e interesses comuns. Bloqueios são avaliados nos dois sentidos. A lista local expira após um minuto. Revogar a visibilidade impede novas consultas e não apaga informações previamente vistas ou copiadas.

O Leaflet só solicita imagens de mapa após consentimento separado. O provedor recebe o IP, a origem e a área visível. Para desenvolvimento são usados mapas do OpenStreetMap com atribuição. Em produção configure `VITE_MAP_TILES` durante o build com o modelo HTTPS de um serviço compatível, revise atribuição e respeite os [limites de uso](https://operations.osmfoundation.org/policies/tiles/). O mapa não pré-carrega blocos offline. Consultas por cidade usam os locais declarados no DataTree e independem de geocodificação comercial.

## Validação

- A suíte `server/test/identity.test.js` testa imagens, consentimento, horários, dados privados, concorrência de aceite, uso único de desafio e contagem por URL com dados sintéticos.
- `client/src/test/identity.test.jsx` testa Leaflet no JSDOM, GPS simulado, filtros, mensagens, QR, arraste, verificação, falha de conexão e detalhes de eventos.
- Pendem validação de GPS físico, leitura óptica, carga real de mapas externos e integração com verificador contratado.

### Contas de menores

A declaração de menor continua irreversível pelo aplicativo. Ao salvar o perfil, duas regras SQLite cobrem tanto a criação como a edição. Elas desativam presença, confirmações de leitura e pedidos de conversa e revogam os consentimentos de IA sobre conversas nos dois sentidos. A inicialização aplica as mesmas restrições a registros antigos. A condição de menor não é um atributo público do contato. A declaração não comprova idade e não substitui supervisão ou governança de privacidade.

A consulta por localização pode ser cancelada enquanto o navegador aguarda a posição. Fechar a página, encerrar a busca ou ativar as restrições de menor invalida as respostas pendentes. O teste de navegador em `client/e2e/geo.spec.js` verifica a abertura explícita da camada cartográfica, deslocamento, zoom, avatar local e revogação da exibição pelo titular. Usa coordenadas sintéticas e substitui as imagens dos blocos no próprio navegador. GPS físico e qualidade dos mapas do provedor exigem homologação separada.
