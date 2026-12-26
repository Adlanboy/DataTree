# Planos e armazenamento em teste

A instalação comum e o piloto usam o plano gratuito de 1 GiB. O modo local de simulação existente continua disponível em desenvolvimento e teste. O adaptador opcional de Stripe Checkout serve exclusivamente para ensaiar a confirmação de pagamentos de teste para cotas e passes avulsos de canal. Não oferece cobrança de produção, renovação, repasse a criadores ou reembolso.

## Configurar em ambiente isolado

1. Use um banco descartável, dados sintéticos e a aplicação web. No processo do servidor, defina `NODE_ENV=development` ou `NODE_ENV=test`, e `DATATREE_COMMERCE_SANDBOX=1`. Sem credencial Stripe, **Espaços → Meu painel** aplica diretamente a cota local sem serviço externo.
2. Somente se já houver um ambiente de teste autorizado do Stripe, configure `DATATREE_STRIPE_TEST_KEY` no processo do servidor com uma chave secreta de teste. Nunca inclua essa chave no cliente, no Git, nas URLs ou em relatórios. O adaptador aceita somente o prefixo `sk_test_`. A inicialização do sandbox rejeita chaves de produção e configurações incompletas.
3. Configure os preços simulados em centavos de real com `DATATREE_STRIPE_PLUS_CENTS`, `DATATREE_STRIPE_BUSINESS_CENTS` e `DATATREE_STRIPE_5GIB_CENTS`. Cada valor deve ser inteiro entre 500 e 1.000.000. Os adicionais de 5 ou 20 GiB custam uma ou quatro unidades no ensaio. O plano gratuito também admite adicionais.
4. Informe em `CLIENT_ORIGIN` a origem web de retorno. Use HTTPS ou HTTP em loopback. O padrão é `http://localhost:5173`. Reinicie o servidor após alterações. Não use os diretórios reais da implantação.

## Fluxo no painel

- Escolha plano e armazenamento e selecione **Revisar pedido de teste**. O servidor calcula o total. A revisão local vence em uma hora. O botão **Gerar link no Stripe de teste** envia ao Stripe apenas a referência aleatória do pedido, produto, valor, origem de retorno e parâmetros da sessão. A página externa poderá pedir dados próprios. Use somente dados de teste admitidos pelo provedor.
- Abra o link apenas se quiser prosseguir. Ao voltar ao painel, acione **Verificar pagamento de teste**. Um retorno de navegador não concede a cota. Se a sessão ainda estiver aberta, a verificação volta a oferecer o link. A validade do pedido inclui mais uma hora ao gerar o link.
- A concessão vale por 30 dias após confirmação e pode ser encerrada pelo titular. Cancelar remove a autorização local e impede aproveitamento posterior da sessão, mesmo se uma resposta estiver em andamento. Não encerra o site externo, que pode permanecer disponível até expirar. O limite retorna ao gratuito sem apagar arquivos. Se o uso exceder a nova cota, novos envios podem ser recusados.
- O pedido mais recente é mantido por conta e é substituído ao iniciar um novo teste depois da expiração. A exclusão de conta remove o pedido. Cotas da simulação local ficam separadas das concedidas pelo checkout. Ao desativar o adaptador, o sandbox volta à simulação local anterior. O piloto em produção ignora ambas.

## Contrato autenticado

| Rota sob `/api/spaces/account` | Comportamento |
|---|---|
| GET na raiz | Retorna `checkout` com preços e pedido vigente quando habilitado. Nunca envia a chave nem o identificador de sessão do provedor. |
| POST `/checkout` | Prepara um único pedido por conta com `plan` e `extraGiB`. A alteração direta via PUT `/plan` fica desabilitada nesse modo. |
| POST `/checkout/:id/verify` | Inicialmente cria a sessão externa com chave de idempotência. Depois consulta a sessão pelo identificador persistido. Verifica modo de teste, referência, valor, moeda, estado de pagamento, validade do pedido e sessão do usuário antes de conceder a cota. A repetição não prorroga a validade. |
| DELETE `/checkout/:id` | Cancela localmente o pedido pendente ou a concessão daquela conta. |

A integração usa chamadas HTTPS à API de sessões do Stripe e recusa redirecionamentos. A confirmação é manual, sem webhook. O link abre em nova aba, sem acesso à janela de origem. O ensaio não transfere credenciais para a página externa.

## Validação sem provedor

Execute na raiz `node --test server/test/channel-checkout.test.js server/test/stripe-checkout.test.js server/test/spaces.test.js`. No diretório client, execute `node --loader ./src/test/jsx-loader.js --test src/test/stripe-checkout.test.jsx src/test/spaces.test.jsx`. A API usa SQLite temporário e um substituto de rede para o provedor. Os testes cobrem configuração, isolamento, expiração, repetição, preço, resposta atrasada, retorno ao plano gratuito e decisão explícita de abrir o checkout. A homologação no serviço Stripe real de teste continua pendente.

## Assinaturas simuladas de canais

No sandbox local, entre no programa em **Espaços → Meu painel**, crie um canal e defina o **Preço de teste por 30 dias**. Publique conteúdo exclusivo. Outro participante pode conferir o valor, assinar sem cobrança e cancelar pelo canal. O painel do criador soma os preços contratados nas assinaturas ainda vigentes. Essa soma é simulada e não representa receita recebida. Não há transferência, renovação automática ou conexão ao Stripe no fluxo padrão.

- O responsável pelo canal pode usar `PUT /api/spaces/:id/subscription/price` com `cents` de 0 a 1.000.000. Alterações preservam os valores já aceitos. O preço inicial é zero.
- O detalhe do canal informa aos membros `subscriptionCents`. O assinante também recebe `subscribedUntil` e `subscribedCents`. Para aderir, `PUT /api/spaces/:id/subscription` envia `creatorId` e `cents`. Ofertas divergentes retornam 409. Clientes anteriores ainda podem aceitar uma oferta gratuita sem corpo.
- O prazo conta a partir da ativação. Repetir o aceite dentro da vigência preserva a data e o valor. Após expirar é preciso assinar novamente. `DELETE /api/spaces/:id/subscription`, saída, remoção ou bloqueio entre assinante e criador revogam o acesso. Transferir o canal ou sair do programa também limpa o preço e as assinaturas. O servidor revalida o acesso nas leituras. Não há recolhimento de cópias já recebidas.

### Checkout opcional para canais

Ative a configuração de planos acima e acrescente `DATATREE_STRIPE_CREATOR_PASSES=1` no servidor de teste. Sem configuração válida do Stripe o servidor recusa esse modo. Canais gratuitos continuam locais. Para canais pagos use ao menos R$ 5 por período. Ajuste preços anteriores abaixo desse limite antes de aceitar novos pedidos.

Na revisão do canal, confira o preço e gere o link de teste. O servidor usa a mesma origem de retorno dos planos, uma referência aleatória e o nome genérico do produto. Volte ao canal e selecione **Verificar pagamento de teste**. Recarregar a página preserva o pedido. A confirmação de um pagamento único de teste libera 30 dias a partir da concessão. Um pedido cancelado ou vencido não pode conceder acesso, mesmo se a sessão hospedada ainda estiver aberta. Mudança de preço, bloqueio, transferência ou saída invalidam pedidos pendentes. Não há assinatura recorrente nem repasse ao criador.

Execute `npm run build` e `npm --prefix client run e2e -- commerce.spec.js` para testar com o provedor isolado do laboratório. O ensaio não usa uma conta Stripe.


### Consulta pelo participante e pelo criador

Em **Espaços → Meu painel**, cada participante vê as assinaturas de teste ativas com a data final, o criador e o valor aceito. Selecione uma para abrir o canal ou escolha **Cancelar assinatura de teste** e revise a confirmação no painel. Se a vigência ou o valor mudaram em outro dispositivo, o servidor pede nova conferência. Cancelar remove o acesso pago simulado e mantém a participação no canal. A pessoa responsável pelo canal recebe apenas o total simulado e a quantidade de assinaturas em vigor por canal. Verifique os números em duas contas separadas após cancelar ou alterar a oferta. Não há renovação automática ou repasse.

`GET /api/spaces/account?passes=1` usa a sessão atual e retorna `passes.subscriptions` e `passes.channels`. Não aceita um parâmetro para consultar outro titular. Fora do ambiente de teste ou sem a opção, a resposta omite `passes`.
