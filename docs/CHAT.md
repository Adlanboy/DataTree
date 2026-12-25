# Conversas DataTree

A aba **Mensagens** reúne conversas diretas. Abra um perfil e escolha **Enviar mensagem** para iniciar uma. Use **Minhas notas** para conversar consigo. **Criar grupo** abre [Espaços](SPACES.md), com chat e enquetes sujeitos às regras de participação do grupo.

## Uso e privacidade

O servidor cifra o texto comum e as legendas das conversas diretas ao gravar no banco. A API abre o conteúdo para operações autorizadas, inclusive pesquisa, respostas, prévia e exportação do titular. A ROOT AI exige consentimento bilateral para o contexto da conversa. Para impedir que o servidor leia o conteúdo, use o painel OpenPGP descrito abaixo. Desde a migração 10, o servidor também cifra as mensagens, perguntas e opções de enquetes, tarefas e conteúdo para assinantes dos espaços. Essa proteção não cobre os arquivos nem oculta autoria ou participação.

- Toque no microfone para iniciar. É possível pausar, retomar, interromper, ouvir, mudar a velocidade, cancelar e enviar. A câmera captura imagem ou vídeo com som. Permite alternar o dispositivo, usar a galeria e aplicar recorte quadrado central em uma foto. A captura exige HTTPS ou localhost e autorização do dispositivo. O limite do estúdio é 10 MB e o cronômetro de gravação encerra em cinco minutos.
- O botão **+** anexa documentos, imagens e GIFs do dispositivo, arquivos da biblioteca ou figurinhas personalizadas. Mídias comuns enviadas do aparelho ficam na biblioteca privada do remetente. A autorização do anexo na conversa pode ser revogada separadamente. Uma cópia já baixada não é apagada.
- **Visualização única** vale para a mídia. A legenda permanece no histórico. O servidor grava em `.chat-once`, fora da biblioteca e da cópia de segurança dos uploads. São permitidos 100 MB pendentes por conta. Só o destinatário autenticado pode consumir, uma única vez, em até 24 horas. Uma atualização condicional do SQLite reserva a leitura antes de abrir o fluxo. A transferência não admite retomada após interrupção. O arquivo é desvinculado após abrir o descritor ou removido pela limpeza periódica. Capturas de tela, gravações externas e cópias num dispositivo modificado continuam possíveis.
- O menu da mensagem permite editar o próprio texto, encaminhar texto, reagir, organizar favoritos e fixadas particulares, excluir e denunciar. Uma denúncia só inclui um trecho se o destinatário autorizar. A equipe nunca recebe o arquivo, uma conversa inteira ou conteúdo criptografado por esse fluxo. A revisão exige permissão, proíbe autorrevisão e registra o motivo no histórico administrativo.
- Nas opções da conversa, altere a aparência, agende um texto simples ou escolha uma expiração de 1 minuto, 1 hora ou 1 dia. O agendador local verifica vencimentos a cada 5 segundos, revalida as contas e guarda falhas para revisão do remetente. Limite de 100 agendamentos por conta e prazo de 90 dias. A localização insere um link aproximado no rascunho para revisão. Compartilhar usa a posição arredondada a duas casas decimais. Não há acompanhamento contínuo.
- Em **Configurações**, escolha a política de mensagens, confirme se deseja compartilhar leituras e ative presença opcional. Digitação, gravação e presença são restritas à conversa em foco com histórico entre contas autorizadas. O último acesso fica disponível por até 24 h. No modo de pedidos, pessoas que você não segue precisam de aceite antes de enviar. O limite é de dez solicitações ao dia. A recusa não é revelada ao solicitante. O bloqueio revoga a autorização.

## Texto protegido

Para mudar a frase da cópia local, abra **Escrever texto protegido**, desbloqueie e selecione **Alterar frase neste dispositivo**. Confirme a frase atual e informe a nova duas vezes. O OpenPGP.js cifra a mesma chave privada e confere a impressão da chave pública antes de gravar. A frase fica no cliente.

Use **Baixar cópia protegida da chave privada** e guarde a nova cópia separada da frase. No Android, escolha o destino no seletor do sistema. Outros aparelhos e arquivos anteriores continuam usando a frase anterior. Essa operação não revoga a chave nem protege cópias já obtidas por terceiros.

No painel, **Validade da mensagem protegida** permite manter a mensagem ou definir um minuto, uma hora ou um dia. O prazo inclui o anexo. A assinatura protege a data de expiração calculada ao enviar. O servidor vê essa data para aplicar o limite de acesso. Confira a hora dos dois aparelhos. A janela aberta é bloqueada quando o prazo termina. Uma cópia já salva ou capturada e backups anteriores podem persistir. Use clientes atualizados para conferir o prazo na assinatura.

Após cinco minutos sem interação no painel protegido, a janela fecha, descarta o rascunho local e exige novo desbloqueio. Interações fora do painel não prorrogam esse intervalo. A validade da mensagem permanece independente.

Em **Opções da conversa**, escolha **Escrever texto protegido**. Use uma frase exclusiva de pelo menos 14 caracteres para gerar as chaves via OpenPGP.js. Guarde uma cópia da chave privada protegida e da frase em locais seguros. Cada participante deve conferir com o outro a impressão digital completa por um segundo canal confiável. O cliente guarda a chave privada cifrada e a identificação verificada do contato por conta e origem no navegador. Para outro dispositivo, importe a cópia protegida e confira as impressões novamente. Não há recuperação de uma frase perdida nem troca automática de chave. Ao sair da página ou alterar a chave ou a verificação do contato em outra aba, o painel fecha. O leitor desbloqueado fecha se a aba ficar oculta ou a conversa receber a remoção da mensagem. Antes de exibir o texto, o aplicativo consulta a API para revalidar o acesso. Em caso de falha de rede, a abertura exige nova tentativa. Essas medidas não revogam cópias, capturas ou chaves já obtidas por outro dispositivo. A troca de idioma mantém o rascunho aberto somente em memória. Fechar o painel descarta a frase, o rascunho e o desbloqueio.

A janela assina e cifra o texto e um anexo opcional, incluindo remetente, destinatário e um nonce aleatório do envio no texto assinado. O ID definitivo da mensagem é criado pelo servidor depois da cifragem e não faz parte do conteúdo assinado. A verificação da assinatura é obrigatória antes de exibir o texto. O servidor vê metadados e armazena o envelope. O compositor comum, anexos fora desta janela, grupos e textos agendados não usam essa proteção. Não há sigilo futuro por mensagem, rotação automática nem auditoria criptográfica independente da integração. Um navegador comprometido pode expor dados em uso. ROOT AI exclui os envelopes, as mídias de uso único e textos ocultados. Tradução de conversa exige consentimento bilateral. A transcrição usa um arquivo autorizado da biblioteca e depende do provedor.

### Gravação protegida

No painel OpenPGP com ambas as chaves conferidas, selecione **Gravar áudio protegido**. A captura tem limite de nove segundos e pausa, retomada, cancelamento e revisão. O navegador prepara WAV PCM mono de 16 bits a 12 kHz no aparelho. **Usar esta gravação** só anexa o áudio ao rascunho. Confira o texto e pressione **Assinar, criptografar e enviar**. Se o navegador não conseguir converter o formato, use um WAV compatível. A gravação nunca é reenviada pelo canal comum como alternativa.

Na outra conta, abra o texto protegido e confirme a assinatura. **Verificar e ouvir aqui** busca o anexo, verifica o vínculo com a mensagem, a assinatura e o formato do áudio antes de reproduzir. É possível mudar de velocidade. Fechar o painel interrompe a reprodução e revoga o endereço temporário. **Verificar e salvar anexo** continua disponível como opção separada. O áudio salvo no aparelho fica fora da proteção do painel.

### Foto protegida

No painel OpenPGP com as chaves conferidas, escolha **Tirar foto protegida**. É possível alternar a câmera, fotografar, revisar, recortar o centro da imagem ou tentar de novo. O lado maior terá no máximo 720 pixels. O limite do anexo é 256 KiB. Para usar a galeria, selecione o arquivo estático no campo de anexo do painel. **Usar esta foto** preserva o texto digitado e inclui a foto no rascunho. Confirme em **Assinar, criptografar e enviar**. A câmera não grava uma cópia na biblioteca.

No destino, abra a mensagem, confira a assinatura e use **Verificar e ver aqui**. O cliente confere o vínculo com a mensagem e a assinatura, valida dimensões e formato e só então prepara a imagem para exibição. Fechar revoga a URL temporária. O destinatário ainda pode salvar uma cópia ou capturar a tela. Este modo não tem visualização única.

### Anexos protegidos

Depois de confirmar as chaves, selecione **Anexo protegido opcional** na janela de texto protegido. É possível enviar um TXT UTF-8, PNG, JPEG ou WAV PCM de 16 bits de até 256 KiB, com ou sem texto. No envio de uma imagem estática PNG ou JPEG, o navegador recodifica os pixels antes da assinatura para retirar EXIF, GPS e miniaturas da origem. O JPEG pode perder qualidade. O limite é de quatro megapixels e 8.192 pixels por dimensão. O tamanho máximo vale antes e depois da conversão. Remova informações sensíveis visíveis na imagem e no nome do arquivo. Clientes anteriores podem manter metadados ao enviar. O arquivo não passa pelo processamento da biblioteca ou varredura de antivírus no servidor. Só salve anexos esperados de contatos confiáveis. A cópia que você salvar no dispositivo já estará decifrada.

Cada arquivo é assinado e cifrado com OpenPGP.js. O nome, o tamanho e o SHA-256 do envelope cifrado ficam dentro da mensagem assinada e cifrada que identifica a dupla e o envio. A API conhece os participantes, o horário, a existência de um anexo e o tamanho do envelope. O histórico não inclui os bytes do anexo. Após abrir o texto, use **Verificar e salvar anexo** para solicitar o envelope, verificar o vínculo e a assinatura e baixar o conteúdo sem prévia ativa.

O campo opcional `attachment` de `POST /api/messages/:contact/sealed` aceita uma mensagem OpenPGP ASCII de até 384 KiB. As cotas próprias são de 8 MiB de anexos cifrados e 100 anexos por remetente. A gravação e o controle de repetição compartilham a transação da mensagem. `GET /api/messages/:contact/sealed/:id/attachment` verifica sessão, participantes, permissão atual de conversa e ocultação. Um bloqueio impede a leitura pelos dois lados. Ocultar a mensagem restringe o acesso de quem a ocultou. Excluir para todos remove o envelope do banco ativo. Cópias salvas anteriormente ou backups protegidos pelo operador têm retenção independente.

## Chamadas

As chamadas WebRTC tentam estabelecer uma conexão direta, com ambas as pessoas na aba **Mensagens**, e requerem uma conversa existente. Ambas aceitam compartilhar seus endereços de rede na chamada. O servidor troca oferta e resposta só após o aceite e preserva a sinalização em memória por até uma hora. Configure `DATATREE_STUN_URL` para um endereço STUN confiável, se necessário. Para redes com NAT restritivo, configure `DATATREE_TURN_URL` e `DATATREE_TURN_SECRET` (mínimo de 32 bytes) em um coturn com autenticação TURN REST e cotas. Credenciais efêmeras são emitidas no aceite e valem por 65 minutos. Se o serviço ficar sem configuração, o navegador tenta uma conexão direta. Redes restritas podem impedir a conexão. Compartilhar tela depende de `getDisplayMedia` durante a videochamada. Navegadores móveis podem não oferecer essa API.

### TURN e testes em rede local

As transmissões de espaços e as chamadas usam as mesmas configurações ICE. Uma URL de produção possível é `turns:relay.example.org:5349?transport=tcp`. Use um nome com certificado válido, segredo aleatório compartilhado exclusivamente pelo backend e pelo relay, e restrições de endereços de destino, largura de banda e alocações no relay. Sincronize os relógios. O servidor emite uma identidade aleatória por participante. A consulta de estado da chamada preserva a expiração. A credencial emitida pode continuar válida no TURN até expirar mesmo após o encerramento da sessão na aplicação. A configuração de TURN mantém a possibilidade de conexão direta e não oferece anonimato.

O teste opcional abaixo usa Chromium, dispositivos virtuais, dois contextos isolados e o piloto temporário na porta 3197. Requer Go 1.23 ou superior apenas para o teste e acesso às dependências do módulo na primeira compilação. Execute na raiz após instalar as dependências do aplicativo.

```sh
npm run build
go -C test/turn run -mod=readonly . chat-capture.spec.js space-live.spec.js
```

Para a suíte completa, omita os dois nomes de arquivo. O processo cria um segredo descartável e um relay Pion TURN REST em porta TCP aleatória restrita a 127.0.0.1. Os pares também ficam limitados ao loopback. O processo encerra o relay ao sair do Playwright. Esta configuração não deve ser exposta em rede. O piloto de teste descarta as variáveis reais de TURN. O uso de câmera e microfone físicos, a captura de tela e a comunicação entre redes móveis precisam de validação separada.

## API e armazenamento

Todas as rotas abaixo usam o prefixo `/api` e exigem sessão. A inicialização aplica tabelas e colunas aditivas de forma idempotente. Preserve banco e uploads juntos antes de atualizar. Consulte as rotas do piloto para histórico, busca, permissões e anexos comuns.

| Método e caminho | Operação |
| --- | --- |
| POST /messages/upload | Multipart com file, to, text e opcionalmente once=1 e replyToId. Use X-Upload-Key com 32 dígitos hexadecimais. |
| POST /messages/once/:id/consume | Fluxo privado sem cache. Novas tentativas recebem 404. |
| PATCH /messages/item/:id | action e value para edit, delete, favorite, pinned, reaction e hide. |
| POST /messages/:contact/refresh | Atualiza até 100 ids da dupla quando X-Chat-Revision muda. |
| GET /messages/:contact/marked | Até 100 mensagens fixadas ou favoritas da conta. |
| PATCH /conversations/:id/view | archived e wallpaper. |
| GET e POST /messages/:contact/schedule | Agenda texto com sendAt e X-Message-Key. |
| DELETE /messages/schedule/:id | Cancela agendamento próprio. |
| PUT /messages/activity/:id | Modo typing, recording ou idle sob autorização. |
| PUT /messages/requests/:id | Pede permissão para conversar sem enviar conteúdo. |
| GET /me/chat-requests e PATCH /me/chat-requests/:id | Lista pedidos e decide por accepted ou denied. |
| POST /messages/item/:id/report | Motivo em details e consentimento em includeText. |
| GET /moderation/chat-reports e POST /moderation/chat-reports/:id | Fila restrita e revisão com action e reason. |
| PUT /me/chat-key e GET /messages/:contact/keys | Publicação e consulta de chaves públicas. O parâmetro opcional `messageId` devolve o identificador aleatório assinado (`nonce`) após verificar a dupla, a política de contato, a visibilidade e o prazo. Em versões anteriores, o cliente consulta a mensagem original. |
| POST /messages/:contact/sealed | Envelope OpenPGP em ciphertext com nonce. |
| GET e POST /calls e POST /calls/:id/:action | Chamada atual, convite, accept, offer, answer e end. |

## Evidência por requisito

| IDs | Escopo e limites |
| --- | --- |
| 1–7 | Componentes de captura e reprodução. Testes de interface com dispositivos simulados. Precisa de validação física Android e iOS. |
| 8, 9, 16, 27, 28, 203 | Playwright em Chromium, dois usuários e tela de 360 × 800. Galeria, foto única, edição, entrega de atualização, figurinha, pedido e aceite. |
| 9–11 | API com três consumos simultâneos por tipo, usuário indevido, bloqueio, expiração e revogação. |
| 12–14, 22, 32, 33 | Suíte de regressão do piloto para anexos, biblioteca, respostas, busca, silenciamento e fixação. |
| 15, 29, 30 | Encaminhamento de texto, GIFs locais e localização aproximada. Falta teste integrado em aparelho. |
| 17–21, 23–26, 31, 34–36, 45, 204, 206 | API de privacidade, personalização, ações e moderação. Parte dos controles ainda sem teste de navegador dedicado. |
| 37, 38 | Testes específicos de Espaços. |
| 39–41 | Sinalização, consentimento e revogação no backend. Pendente homologação em redes diferentes e compartilhamento de tela real. |
| 42 | Teste criptográfico e troca assinada entre duas sessões no navegador. Anexos exercitados em testes de API, criptografia e interface com DOM simulado. Modo opcional e parcial. |
| 43, 44 | Integração configurável com ROOT AI. Provedor externo real não avaliado. |

Execute `npm --prefix server test`, `npm --prefix client test`, `npm run build` e, em `client/`, `npx playwright test chat.spec.js`. Os testes usam dados temporários.

### Contato de menores

Uma conta identificada como menor fica com perfil privado e cartão fora do ar, preservando o rascunho. Só inicia ou recebe mensagem direta de amigos mútuos com acesso aprovado ao perfil protegido. Um vínculo de seguidor anterior à mudança de perfil público para privado não concede esse acesso. O titular pode aceitar ou revogar solicitações pelo perfil. “Ninguém” mantém a recusa de novos contatos recebidos. A conversa consigo segue disponível. O servidor verifica a relação novamente no envio, rejeita a reativação de presença e leitura e impede solicitações e uso da conversa pela ROOT AI. O atalho de GPS deixa de aparecer. Isso não impede o envio manual de texto ou imagens com informações pessoais. As restrições são de mensagens diretas e não constituem filtragem de todo conteúdo público ou de grupos.

### Encaminhar

Em **Opções da mensagem**, escolha uma conversa existente. Um texto comum pode ser encaminhado sem revelar a identificação do autor original. Se o documento for seu e tiver legenda, marque explicitamente a opção de incluí-lo. Se não tiver legenda, o arquivo é o conteúdo do envio. O destinatário de um arquivo não pode repassar a autorização dessa forma. Cada envio tem acesso próprio e pode ser revogado na conversa de destino. O servidor revalida o conteúdo, os participantes, o bloqueio, o direito sobre o arquivo e as preferências de destino. Não há encaminhamento direto de mensagens temporárias, protegidas, removidas ou de uso único.

A localização só entra no rascunho após ação explícita, arredondada a duas casas decimais. Cancelar, fechar, mudar de conversa ou perder a permissão de envio invalida a solicitação pendente. A pessoa pode revisar o link antes de enviar. A aproximação ainda pode identificar uma área pequena. Para compartilhar GIF animado, mantenha o arquivo original na galeria. O recorte produz uma imagem estática.


O WAV protegido requer que remetente e destinatário usem uma versão compatível. A codificação aceita PCM de 16 bits, um ou dois canais, de 8 a 96 kHz, com cabeçalho RIFF canônico de 44 bytes. Arquivos com blocos extras, metadados, comprimentos divergentes ou quadros incompletos são recusados antes da cifragem e após a verificação no destino. A cópia salva no aparelho sai sem criptografia do DataTree. A gravação comum do chat continua seguindo o fluxo normal e não se torna protegida automaticamente.

### Agenda após recuperação

O servidor protege a mensagem na fila, revalida o acesso antes do envio e recusa alterações de destino ou horário que invalidem a proteção. O texto entregue segue as regras das mensagens comuns. Um agendamento restaurado não dispara sozinho. Abra **Opções da conversa → Agendar mensagem**. Use **Copiar para novo agendamento** em um registro impedido, confira o texto, informe uma nova data e confirme. A cópia só está disponível com texto recuperável e formulário vazio. Cancelar o item anterior remove apenas o registro selecionado.
