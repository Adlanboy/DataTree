# Vídeos e biblioteca do DataTree

## Reprodução e privacidade

A aplicação utiliza o mesmo domínio para a interface e a API. A abertura de um vídeo ou áudio da biblioteca chama `POST /api/files/:id/stream` com o Bearer da sessão. Um cookie HttpOnly de referência opaca, limitado ao caminho do arquivo, autoriza o elemento nativo a solicitar intervalos de bytes. Cada GET verifica a sessão, as restrições da conta e a permissão atual do arquivo. A resposta usa `private, no-store`. O JWT permanece fora do endereço e do cookie. Em produção o cookie exige HTTPS. Cada instância mantém até 2.048 referências temporárias, com vida de dez minutos e renovação a cada cinco na página ativa. Use afinidade de sessão no balanceador. Reiniciar o processo invalida referências e pode exigir reabrir o vídeo.

No menu **Reprodução**, altere a velocidade, adicione a uma playlist e, quando o navegador suportar, use a janela flutuante. O modo de economia reduz o carregamento prévio, evita reprodução automática e usa a variante reduzida quando disponível. A área **Vídeos** permite recuperar o histórico recente, limpar posições salvas, abrir playlists pessoais e ver recomendações por interesse e perfis seguidos. A contagem representa contas distintas no histórico atual. Limpar o histórico altera a contagem. Este indicador não comprova audiência comercial.

**Arquivos → Mais opções → Legendas WebVTT** aceita legendas sem marcação até 100 mil caracteres. O servidor verifica o proprietário. Apenas quem puder reproduzir o vídeo consegue abrir a faixa. Para a geração opcional de legendas, configure o provedor ROOT AI compatível com OpenAI, incluindo ROOT_AI_AUDIO_MODEL com suporte a verbose_json e segmentos temporais. Também é necessário FFmpeg ativo com libmp3lame. A pessoa proprietária deve marcar a autorização para enviar somente o áudio dos primeiros dez minutos ao provedor indicado. A operação consome a cota diária e as legendas só ficam visíveis após revisão e confirmação na biblioteca.

Com o processamento FFmpeg ativo, escolha um vídeo na biblioteca e abra **Mais opções → Recortar e juntar vídeos**. Selecione o início e a duração de um ou dois trechos, até 180 segundos por trecho. O resultado é uma cópia MP4 privada em 720p. Mantenha a janela aberta durante a renderização.

## Biblioteca

- **Enviar arquivos** permite arrastar arquivos, usar o seletor, capturar um documento pela câmera do dispositivo ou selecionar até dez itens. O paralelismo opcional envia até três de cada vez. Acima de 1 MiB, **Pausar envio** interrompe o arquivo após confirmar a parte atual. Mantenha a janela aberta e use **Continuar envio**. Arquivos menores usam uma parte única. Cada tentativa usa a mesma chave do item, evitando duplicação após perda de resposta.
- **Organizar** exibe cota e lixeira, favoritos, duplicatas, pastas e compartilhamentos. Use `Projeto/Design` para criar uma subpasta. Uma concessão de pasta vale para arquivos atuais e futuros no nível escolhido. Não se estende às subpastas. Colocar um arquivo em uma pasta compartilhada pode dar acesso à pessoa autorizada mesmo se a visibilidade no perfil for privada.
- **Mais opções** permite copiar, compactar em gzip, editar metadados e recuperar as últimas 20 edições de nome, descrição e tags. Em **Histórico de versões**, guarde e recupere até 20 versões privadas do conteúdo por arquivo. Veja [Versões de arquivos](VERSIONS.md). A detecção de duplicatas utiliza SHA-256 dos novos envios e cópias, com escopo por titular.
- A lixeira conta na cota. A restauração cria um arquivo privado sem pasta, links ou vínculos anteriores. A remoção pelo proprietário exige confirmação na interface. Cópias já baixadas ficam fora do controle do aplicativo.
- O compartilhamento individual permite baixar ou baixar e editar a descrição. O proprietário pode revogar. A senha opcional do link temporário protege o download externo. A visibilidade pública para usuários autenticados continua em vigor. Proteja o proxy para não registrar caminhos de `/api/shared-files/`.
- **Ler e indexar texto** indexa até 64 Ki caracteres sob demanda, somente para o proprietário. O resultado admite pesquisa literal sem distinção entre maiúsculas e minúsculas. Use **Ver documento** para ver texto e tabelas de DOCX, PPTX ou XLSX. **Ver PDF** mostra cada página ou seu texto, até a página 1.000. Consulte [formatos e limites de prévia](OFFICE.md).

## Retomada de envios da biblioteca

O cliente abre ou retoma a sessão com `POST /api/upload-parts/:key`, enviando nome, tipo e tamanho nos campos `name`, `type` e `size`. A chave aleatória de 32 caracteres hexadecimais pertence à conta. O servidor devolve a posição confirmada em bytes ou indica que o arquivo foi gravado. `PUT /api/upload-parts/:key/:offset` aceita o próximo bloco binário de 1 MiB, ou o restante do último bloco. `POST /api/files/upload/:key/finish` aplica os metadados de destino, verifica o conteúdo e confirma a gravação pela mesma transação dos envios simples. `DELETE /api/upload-parts/:key` descarta o envio incompleto. Todos os pedidos exigem sessão válida.

Os blocos ficam em `.incoming`, fora dos backups do piloto e da lista de arquivos. A reserva considera o tamanho total, com até dez envios por conta, 64 por processo e 512 MiB temporários por instância. A cota pessoal é verificada novamente ao concluir. A sessão expira após uma hora de inatividade. O processo remove resíduos periodicamente. O estado de retomada é local ao processo e à janela. Em caso de reinício do servidor, a próxima tentativa reenvia o arquivo desde o início. Use afinidade de sessão caso haja mais de uma instância.

## Cópias offline no navegador

Em produção sobre HTTPS, abra o aplicativo e recarregue a página após a ativação do service worker. Em **Arquivos → Mais opções → Salvar neste dispositivo**, escolha uma frase offline de pelo menos 12 caracteres, diferente da senha da conta. A cópia de até 10 MiB fica no IndexedDB local. Acesse **Arquivos offline** ou abra o DataTree sem conexão. Use o nome de usuário original e a frase para desbloquear os arquivos salvos. Não há recuperação da frase.

O navegador usa PBKDF2 com SHA-256, 600 mil iterações e salt aleatório por instalação, e AES-GCM de 256 bits com vetores aleatórios separados para nome e conteúdo. O cache do service worker armazena apenas a página estática e seus scripts. Os arquivos salvos são cópias locais, podem ser descartados pelo navegador e permanecem após logout ou exclusão de conta. Não use em dispositivos compartilhados. Para apagar uma cópia, desbloqueie-a e escolha **Remover cópia local**. Uma cópia baixada fora do aplicativo é responsabilidade do titular.

A biblioteca aberta recebe avisos sem conteúdo pelo WebSocket ou SSE para atualizar a lista em outros dispositivos. A sincronização não disponibiliza cópias offline em outro aparelho.

## Configuração de processamento

O serviço continua local sem provedores de armazenamento. Recursos opcionais dependem das ferramentas no PATH do processo do servidor.

| Configuração | Finalidade |
| --- | --- |
| `DATATREE_FFMPEG=1` | Habilita FFmpeg e FFprobe para MP4, WebM e QuickTime. A fila em memória prioriza processamento limitado a um trabalho de cada vez, até 32 pendentes. O original permanece disponível enquanto a capa JPEG e a variante MP4 de até 360p são produzidas. A variante só fica disponível quando menor que o original. |
| `DATATREE_CLAMSCAN=1` | Requer clamscan com assinaturas atualizadas. Falha, ausência ou timeout interrompem o envio. Sem essa configuração, somente as verificações locais de nome, assinatura e formato se aplicam. |
| `DATATREE_OCR_LANGUAGE=por` | OCR via Tesseract com dados de idioma instalados. O padrão é eng. |
| Poppler | pdfinfo conta as páginas. pdftoppm e pdftotext entregam imagens ou texto. A indexação usa as primeiras 20 páginas. |
| yauzl e saxes | Dependências npm do servidor para prévia e extração de DOCX, PPTX e XLSX. |

Sharp recodifica imagens JPEG, PNG, WebP, TIFF, AVIF e GIF aceitas para descartar metadados como EXIF. Animações e formatos especiais podem sofrer alteração na recodificação. A limpeza não cobre todos os contêineres de vídeo e documentos. SVG não recebe prévia direta pela biblioteca. O limite por arquivo é 50 MiB. Para serviços públicos, mantenha os conversores e as assinaturas de antivírus atualizados e execute o servidor sem privilégios, em contêiner com limites de memória, disco e CPU. A fila de conversão não sobrevive a reinícios.

## Cópias privadas opcionais em S3

A adesão insere a biblioteca em uma única transação e contabiliza o progresso no SQLite. A cada dois segundos o processo tenta até 16 operações em sequência, uma transferência por vez. Remoções elegíveis têm prioridade. Falhas de transferência encerram o lote e o item volta à fila com espera crescente até uma hora. A fila pressupõe um único processo por volume.

Use um bucket privado, sem acesso anônimo e com criptografia em repouso. Restrinja as credenciais ao prefixo `datatree/` e operações PutObject, GetObject e DeleteObject. O padrão mantém cópias remotas desativadas. A configuração exige todas as variáveis abaixo, exceto as indicadas como opcionais.

- `DATATREE_S3_ENABLED=1`
- `DATATREE_S3_PROVIDER` com o nome do operador exibido ao titular
- `DATATREE_S3_BUCKET` e `DATATREE_S3_REGION`
- `DATATREE_S3_ACCESS_KEY_ID` e `DATATREE_S3_SECRET_ACCESS_KEY` no gerenciador de segredos do servidor
- `DATATREE_S3_SESSION_TOKEN` opcional para credenciais temporárias
- `DATATREE_S3_ENDPOINT` opcional para serviço compatível. Use HTTPS. HTTP só é aceito em loopback fora de produção.

Depois de configurar, cada titular deve autorizar **Organizar → Cópias automáticas privadas**. Isso inclui os arquivos existentes e futuros da biblioteca, inclusive anexos comuns. As mídias de consumo único seguem outro armazenamento. O banco local conserva a fila de envio e remoção com novas tentativas. A revogação e a retirada de arquivos da biblioteca enfileiram exclusão no destino. A política de retenção e o versionamento do bucket podem preservar cópias. A recuperação a pedido só restaura um original local ausente, após conferir tamanho e SHA-256. As réplicas não substituem backup de banco, metadados e chave de sessão.

As novas réplicas incluem no SQLite um SHA-256 por bloco de 512 KiB. Se o original local estiver ausente, o titular pode reproduzir áudio ou vídeo privado diretamente pela rota autenticada de streaming. A aplicação pede ao armazenamento apenas blocos completos que cobrem o intervalo solicitado, confere os bytes antes da entrega e respeita a velocidade de leitura do cliente. A sessão, o acesso ao arquivo e a autorização da réplica são revalidados a cada bloco. A API aceita um intervalo por requisição. Não há URL externa no player nem cópia temporária completa. O limite local é de quatro transmissões remotas simultâneas por processo e 120 solicitações por titular por minuto. Cada leitura do provedor tem limite de 60 segundos.

O modo de reprodução pela réplica exige suporte a `Range` e `Content-Range`. Réplicas anteriores sem os resumos por bloco preservam a recuperação integral pela biblioteca. O envio inicial ainda usa disco local. Não apague originais para economizar espaço. As verificações de restauração do piloto pressupõem uma biblioteca local completa.

Mantenha o destino e as credenciais válidos até a fila de remoção terminar. Mudanças de endpoint, bucket, região ou operador requerem revogação prévia, esvaziamento da fila e novo consentimento. Monitore as tentativas na biblioteca. Operações e armazenamento do provedor podem gerar custo. Os testes locais usam um servidor HTTP temporário de loopback, sem acessar serviços pagos.

## Testes

Execute na pasta server `node --test test/media.test.js test/file-replicas.test.js`. Na pasta client execute `node --loader ./src/test/jsx-loader.js --test src/test/media.test.jsx`. Os testes cobrem intervalos e revogação, propriedade de legendas, histórico, cota, metadados, verificação de tipos, pastas, cópia, lixeira, concessões e links com senha, réplicas em loopback e controles em DOM simulado. A validação em dispositivos físicos, serviços reais e navegadores com codecs diferentes permanece necessária.

Para incluir o teste com processamento real, rode na pasta server `DATATREE_FFMPEG=1 node --test test/media.test.js` com FFmpeg, FFprobe, libx264 e codec AAC disponíveis.

### Cobertura e limites

| Requisitos | Evidência e alcance |
| --- | --- |
| 73, 81–85, 87, 91 | O teste de navegador em `client/e2e/offline.spec.js` recebe um vídeo por atualização remota e verifica HTTP 206 e metadados do WebM em Chromium. Os testes de API exercitam a revogação e o histórico, e o DOM simulado verifica velocidade e economia. O funcionamento do picture-in-picture depende da plataforma. |
| 74, 75, 78–80 | A suíte opcional FFmpeg exercita a geração de capa e a exportação em MP4 de dois trechos. O teste de interface verifica a escolha de uma variante de qualidade. Vídeos pequenos podem continuar disponíveis somente no original. |
| 76, 77 | Em server, rode `DATATREE_FFMPEG=1 node --test test/video-captions.test.js`. A integração usa um provedor HTTP local controlado, confere autorização e cota e valida segmentos WebVTT. A qualidade linguística depende do provedor real. |
| 86, 88 | O teste de API verifica que playlists pertencem à conta e que vídeos vistos ou inacessíveis deixam de aparecer nas sugestões. |
| 89, 90 | As transmissões e o chat correspondente pertencem aos espaços colaborativos. |
| 138–146, 149–155 | Há testes de isolamento, renomeação, cópia, restauração, compartilhamento, senha, expiração, arrastar e soltar, paralelismo e repetição do envio. O progresso conta bytes recebidos. Os testes de upload em partes cobrem pausa no mesmo arquivo, resposta perdida, cota, concorrência, isolamento, cancelamento e verificação final. A concessão de edição cobre a descrição do arquivo. |
| 147, 148, 156–159, 164 | A prévia PDF e o OCR precisam de utilitários locais. A extração de texto em Office é parcial. Há histórico automático de metadados e versões de conteúdo sob demanda. A digitalização usa captura nativa de imagem, conforme a plataforma. A compactação cria uma cópia gzip. |
| 160–166, 257, 259 | A suíte de navegador testa sincronização e cópia offline com tentativa incorreta e remoção. `client/src/test/offline-store.test.js` verifica integridade criptográfica e isolamento. A réplica S3 foi testada contra um serviço local de teste. A cota é verificada na gravação. O processamento local não oferece escalonamento distribuído. |
| 214–216 | O teste de API rejeita mídia inválida, assinatura executável e nome proibido e confirma remoção de EXIF em JPEG. O teste opcional de varredura usa ClamAV com assinatura local de controle. |

### Varredura de uploads

Com `DATATREE_CLAMSCAN=1`, tanto o chat quanto a biblioteca exigem uma resposta de aceitação do ClamAV antes de publicar um upload. Há no máximo duas varreduras simultâneas por processo, limite de 30 s e alerta quando o analisador atinge limites de extração. `DATATREE_CLAM_DATABASE` é opcional e aponta para o diretório privado de assinaturas administrado pelo operador. Se omitido, vale o padrão do ClamAV. Mantenha a atualização oficial das assinaturas fora do processo da API. Não habilite a opção no contêiner básico sem instalar o binário e montar a base.

O comando `DATATREE_TEST_CLAMAV=1 node --test server/test/antivirus.test.js` executa o binário real com uma assinatura temporária calculada sobre um texto inofensivo. Verifica o bloqueio desse texto, a aceitação de outro e a recusa quando a base ou o binário faltam. Esse teste não mede a taxa de detecção de ameaças em produção.

A troca de arquivo reinicializa a posição, o aviso e a velocidade locais, e usa a posição autorizada para o próximo vídeo. A troca de qualidade do mesmo arquivo conserva o ponto da reprodução. A página em segundo plano pausa o vídeo, exceto quando ele ocupa a janela flutuante do navegador. A disponibilidade do recurso depende da implementação do dispositivo.

Em uma instalação com Tesseract e dados de idioma instalados, a indexação de imagem é solicitada pelo titular. Para português, configure `DATATREE_OCR_LANGUAGE=por` após instalar o respectivo pacote. O ensaio opcional `DATATREE_TEST_OCR=1` usa uma imagem sintética de alto contraste e o pacote inglês. A cópia gzip cria um arquivo privado separado e conta na cota. Revise as permissões da pasta de destino antes de copiar.

Em **Organizar biblioteca**, o titular pode escolher **Remover do índice** para descartar o texto extraído sem excluir o documento. O texto deixa de aparecer nas próximas pesquisas. A indexação é cifrada por arquivo e versão. Uma nova leitura pode ser solicitada enquanto o arquivo original estiver acessível.

## Digitalização e áudio

Abra **Arquivos → Enviar arquivos → Digitalizar com a câmera**. O navegador solicita a câmera traseira ou abre o seletor do sistema. A revisão aceita fotos JPG, PNG ou WebP de até 20 MB e 50 megapixels. Gire a imagem, ajuste o corte simétrico e, nos navegadores compatíveis, realce texto em preto e branco. Adicionar ao envio cria uma cópia JPEG local de até 2000 pixels no lado maior. Descartar abandona a revisão. Confira a visibilidade do lote antes de enviar. O servidor verifica o conteúdo recebido. Para manter o original, use o seletor de arquivos comum.

A prévia de áudio usa o fluxo autenticado da biblioteca, sem reprodução automática. É possível alterar a velocidade entre 0,5× e 2× e fechar para interromper a leitura. Em vídeo, abra Reprodução para salvar numa playlist privada ou usar a janela flutuante quando o navegador oferecer suporte.
