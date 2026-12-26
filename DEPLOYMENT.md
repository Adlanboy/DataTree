# Operação do DataTree

## Atualização para as migrações 7 a 13

A atualização também exige a chave original de campos. Na ausência de `FIELD_SECRET`, preserve `JWT_SECRET` ou a chave local do piloto. Pare versões antigas, verifique o backup e reserve espaço para o diário SQLite e o histórico cifrado. O processo autentica um valor por coluna protegida em bases antigas antes de registrar o marcador da chave. Se a chave for recusada, restaure a configuração original. Não remova o marcador. A conversão das mensagens diretas (9), dos textos restritos dos espaços (10), dos cartões de perfil (11), dos currículos (12) e das justificativas administrativas (13) usa lotes de 64 e retoma na inicialização seguinte. Nunca volte a um binário antigo sobre a base convertida. Teste histórico, busca, exportação, reenvio, votação, leitura de tarefas, cartões públicos, rascunhos privados, exportação de currículo e filtro de interesses no mapa, leitura do histórico pela equipe e acesso do titular à justificativa antes da troca.

Se a versão de destino já contém a migração 8, a atualização também vincula verificações novas à origem e à chave do provedor. Teste em uma cópia antes de atualizar. Selos antigos ficam preservados na base sem atribuição retroativa de autoridade e deixam de ser exibidos até nova verificação. A troca de chave ou origem exige nova validação. Consulte [identidade](docs/IDENTITY.md).

Pare as instâncias antigas e verifique um backup completo antes da troca. Preserve a chave de campos. A primeira inicialização converte os filtros e nomes de coleções em lotes de 64. Se houver interrupção, reinicie a mesma versão com a mesma chave antes de rodar a rotação. Para reverter, restaure a cópia anterior em diretório isolado e reconcilie eventuais escritas posteriores. Mantenha backups legados protegidos.

O piloto serve o build React e a API no mesmo processo Node 24. Cada instância usa uma base SQLite, arquivos locais e um bloqueio de escrita no diretório de dados. Mantenha uma instância por volume. Não monte o diretório de outra instalação nem use armazenamento de rede sem validar a semântica de bloqueios SQLite.

## Ambientes

| Ambiente | Acesso | Dados |
| --- | --- | --- |
| Desenvolvimento | Vite em `localhost:5173` e API em `localhost:3001` | `server/data` e `server/uploads` |
| Piloto sem contêiner | `npm run build` e `npm run start:pilot` na raiz | `.pilot/data` e `.pilot/uploads` |
| Piloto Docker local | `http://localhost:3000` no computador do operador | Volumes de um projeto Compose exclusivo |
| Homologação | Caddy em HTTPS e cadastros por convite | Projeto, credenciais, domínio e volumes de homologação separados |
| Produção | Mesma imagem revisada com HTTPS, em infraestrutura autorizada | Volumes persistentes exclusivos, segredos separados e cópias externas |

Para desenvolvimento instale com `npm ci --prefix server` e `npm ci --prefix client`. Execute `npm run dev --prefix server` e `npm run dev --prefix client` em terminais distintos. O servidor de desenvolvimento lê `server/.env`. O piloto ignora esse arquivo, força `NODE_ENV=production`, desativa contas demonstrativas e requer o build do cliente. Faça toda migração primeiro numa base de teste. Cada inicialização pode aplicar migrações automaticamente.

## Docker local

Requer Docker Engine e Compose 2.30 ou mais recente. A partir da raiz execute

```sh
docker compose -p datatree-local config --quiet
docker compose -p datatree-local up -d --build --wait
curl --fail http://localhost:3000/api/health
docker compose -p datatree-local ps
```

O navegador deve usar `localhost`. Cookies seguros de mídia requerem HTTPS fora da exceção de loopback do navegador. O servidor roda como usuário `node`, com sistema de arquivos raiz somente leitura, sem capacidades Linux e com `/tmp` limitado. Os volumes separam `/data`, `/uploads` e `/backups`. O build usa os lockfiles e inclui FFmpeg, Poppler, unzip e Tesseract em português. Com `MEDIA_TOOLS=0`, reconstrua a imagem para omitir essas ferramentas. A compressão de vídeos e as extrações baseadas nesses binários ficam indisponíveis.

O Compose exige convites por padrão. Gere o código em terminal privado, sem copiar a saída para relatórios ou mensagens públicas. O utilitário exige o piloto parado.

```sh
docker compose -p datatree-local stop
docker compose -p datatree-local run --rm --no-deps datatree node server/src/invite-pilot.js create --days 7
docker compose -p datatree-local up -d --wait
```

Para cadastro aberto apenas em testes locais, defina `PILOT_INVITE_ONLY=0` no shell antes de iniciar o projeto local. O arquivo de HTTPS exige convites. Para parar preservando os volumes, use `docker compose -p datatree-local down` sem as opções de remoção de volumes.

## Homologação e HTTPS

O Compose de HTTPS compartilha o namespace de rede com Caddy. A API escuta exclusivamente em `127.0.0.1:3001` nesse namespace e só confia em cabeçalhos encaminhados pelo loopback. Caddy termina TLS, encaminha WebSocket e SSE e limita o corpo das requisições a 60 MB. As únicas portas publicadas pelo conjunto são 80 e 443. O endereço de publicação padrão é o loopback do host.

```sh
docker compose -p datatree-hml --env-file deploy/.env.example -f compose.yaml -f deploy/https.yaml config --quiet
docker compose -p datatree-hml --env-file deploy/.env.example -f compose.yaml -f deploy/https.yaml up -d --build --wait
```

O exemplo usa `localhost`. Confira o certificado com a raiz local do Caddy, mantendo a validação TLS. Exporte somente o certificado público para uma pasta temporária privada.

```sh
ca_dir=$(mktemp -d)
docker compose -p datatree-hml --env-file deploy/.env.example -f compose.yaml -f deploy/https.yaml cp proxy:/data/caddy/pki/authorities/local/root.crt "$ca_dir/root.crt"
curl --fail --cacert "$ca_dir/root.crt" https://localhost/api/health
```

Para homologação externa ou produção, use um arquivo próprio de parâmetros públicos baseado em `deploy/.env.example`. Substitua `DATATREE_HOST` por um domínio DNS controlado e `DATATREE_BIND` pelo IP da interface autorizada. Certificados públicos automáticos dependem de DNS, portas acessíveis e autorização do responsável pelo domínio. Use nomes de projeto distintos e hosts ou endereços diferentes para evitar conflitos de portas. Persista os volumes do Caddy. Não exponha o socket de administração, o banco ou o processo Node diretamente à internet. Configure o primeiro acesso em rede restrita, valide a proteção de origem e faça aprovação operacional antes da abertura pública.

Para o [Android](ANDROID_BUILD.md), coloque o arquivo público de associação do domínio em `deploy/app-links/assetlinks.json` antes de iniciar o proxy. A rota HTTPS `/.well-known/assetlinks.json` serve apenas esse arquivo, retorna 404 enquanto ausente e independe da sessão do usuário. A impressão SHA-256 deve corresponder ao certificado do aplicativo instalado.

## Configuração privada

Aponte `DATATREE_RUNTIME_ENV` para um arquivo externo ao repositório, protegido e legível apenas pelo operador. O caminho padrão opcional é `deploy/.env.runtime`, ignorado pelo Git. O formato `raw` do Compose lê uma variável por linha, sem expansão de valores. Use apenas configurações do servidor e prefira um gerenciador de segredos. Quem controla o Docker pode inspecionar o ambiente dos processos, portanto evite registrar `docker inspect` e `docker compose config` sem `--quiet`. Arquivos de credenciais exigem montagem separada, somente leitura, com permissão para o usuário do processo.

| Opção | Uso |
| --- | --- |
| `JWT_SECRET`, `FIELD_SECRET` | Segredos fortes e independentes por ambiente. Sem o primeiro o piloto cria `/data/.jwt-secret`. Sem o segundo o servidor deriva a chave de campos a partir do segredo de sessão. Preserve as chaves usadas na cifragem e planeje a rotação com migração. |
| `SMTP_URL`, `MAIL_FROM` | Correio autenticado por SMTPS para verificação e recuperação. |
| `GOOGLE_CLIENT_ID`, `WEBAUTHN_ORIGIN` | Login Google no navegador e origem HTTPS exata das passkeys. |
| `DATATREE_FCM_CREDENTIALS` | Caminho interno do arquivo de serviço FCM. Consulte [Android](ANDROID_BUILD.md). |
| `ROOT_AI_URL`, `ROOT_AI_PROTOCOL`, `ROOT_AI_MODEL`, `ROOT_AI_KEY`, `ROOT_AI_DAILY` | Provedor de IA e limite diário. Para recursos opcionais, configure `ROOT_AI_IMAGE_MODEL` e `ROOT_AI_AUDIO_MODEL`. O localhost do contêiner é o próprio contêiner. |
| `DATATREE_S3_ENABLED` | Só ative réplicas com bucket privado e provedor autorizado. O prefixo `DATATREE_S3_` também cobre `PROVIDER`, `BUCKET`, `REGION`, `ENDPOINT`, `ACCESS_KEY_ID`, `SECRET_ACCESS_KEY` e `SESSION_TOKEN`. |
| `DATATREE_CLAMSCAN` | Exige imagem com ClamAV instalado, assinaturas atualizadas e validação em homologação. A imagem padrão não instala ClamAV. |
| `REDIS_URL`, `REDIS_PRESENCE_SECRET` | Cache opcional de presença. Use `rediss://` para servidores externos e um segredo exclusivo de pelo menos 32 bytes. |
| `DATATREE_ASSISTANT`, `DATATREE_CALLS`, `DATATREE_REGISTRATION` | Valor `0` desativa respectivamente a IA, chamadas ou cadastro na API. |
| `IDENTITY_PROVIDER`, `IDENTITY_PUBLIC_KEY` | Identificador do provedor de verificação de identidade e chave pública correspondente. |

O arquivo de parâmetros públicos aceita `DATATREE_PORT`, `DATATREE_STUN_URL`, `DATATREE_OCR_LANGUAGE`, `ACCESS_LOG` e os parâmetros de domínio, ferramentas e convites. Os segredos não pertencem ao build do cliente, ao Dockerfile nem aos argumentos de construção.

## Cópia, recuperação e reversão

Antes de trocar a imagem, pare o processo, registre a revisão e guarde um snapshot verificado. Exemplo para o piloto local já inicializado

```sh
snapshot="piloto-$(date -u +%Y%m%dT%H%M%SZ)"
docker compose -p datatree-local stop
docker compose -p datatree-local run --rm --no-deps datatree node server/src/backup-pilot.js "/backups/$snapshot"
docker compose -p datatree-local run --rm --no-deps datatree node server/src/verify-backup-pilot.js "/backups/$snapshot"
docker compose -p datatree-local up -d --wait
```

Mantenha cópia cifrada fora do host e preserve os segredos correspondentes separadamente. A área de mídia de consumo único é excluída. A verificação de hash detecta divergências no conjunto copiado. Não há garantia de autenticidade sem um manifesto guardado separadamente.

### Backup automático antes de migrar

Defina `PILOT_BACKUP_DIR` no ambiente do piloto ou `PILOT_BACKUP_DIR=/backups` em `deploy/.env.runtime` no Compose. Use um volume privado, cifrado e gravável pelo serviço, separado do código e das origens. O diretório precisa existir. A cópia pode incluir o segredo JWT local. Guarde as chaves externas separadamente. A integridade por manifesto não cifra os dados.

Na primeira partida com banco existente em cada dia UTC, o piloto mantém a trava exclusiva e copia o banco e os uploads antes das migrações. Exclui a trava, arquivos em trânsito e mídias de uso único. Reinícios verificam a cópia desse dia para o mesmo par de caminhos. Se estiver danificada, o piloto preserva a anterior e cria outra. Falhas ao criar ou verificar a nova cópia impedem a partida. Verifique espaço e permissões. A verificação e a cópia aumentam o tempo de início.

Sem reinício não há nova cópia. Para periodicidade garantida, agende externamente o procedimento com parada acima. Monitore espaço e retenção, transfira as cópias verificadas para local seguro e teste a recuperação. O aplicativo não remove cópias antigas automaticamente.

Para testar uma restauração local sem sobrescrever a instalação, execute `npm run restore:pilot -- /caminho/copia /caminho/restauracao-nova` na raiz com as dependências instaladas. O diretório de destino deve ser novo e externo ao projeto. O utilitário confere o inventário antes da restauração, verifica o SQLite e os arquivos, invalida sessões e remove autorizações temporárias da cópia. Conserva o inventário original em source-manifest.json e recalcula backup.json após a recuperação. Confira este último antes de iniciar a cópia. O primeiro acesso de escrita modifica o SQLite.

Para reverter, restaure `data` e `uploads` da mesma cópia validada em volumes novos e exclusivos, com acesso para o usuário `node`. Use a imagem da revisão correspondente e as chaves originais. Verifique integridade, login de uma conta de teste e acesso autorizado aos arquivos antes de apontar tráfego para a cópia. Conserve os volumes anteriores durante a investigação. Se o piloto detectar diretório ocupado, identifique o processo detentor antes de intervir. Não abra a mesma base com um servidor anterior às migrações.

## Cópias cifradas

1. Gere no gerenciador de segredos 32 bytes aleatórios e independentes, codificados em 64 caracteres hexadecimais. Injete o valor em `PILOT_BACKUP_KEY` no ambiente do processo. Mantenha `PILOT_BACKUP_REQUIRE_ENCRYPTION=1` na configuração para impedir a gravação de uma cópia aberta se a chave faltar. Para desativar essa exigência remova a variável. Não coloque o segredo em argumentos, histórico, repositório ou volume de cópia.
2. Com a chave, `npm run backup:pilot -- /volume/copia-nova` e o backup automático usam o formato v3. Os arquivos são lidos em fluxo, com AES-256-GCM por arquivo e inventário cifrado. Não há estágio intermediário em claro no destino do backup. O tamanho dos arquivos e a quantidade permanecem observáveis. O inventário cifrado admite até 32 MiB. A cópia automática só reutiliza uma cópia verificável com a configuração atual.
3. Use a mesma chave em `npm run verify:backup:pilot -- /volume/copia-nova` e `npm run restore:pilot -- /volume/copia-nova /volume-privado/restaurada`. Antes de criar o destino, o utilitário autentica o inventário e todos os arquivos. A restauração revalida os dados e produz **arquivos abertos** para uso do piloto. Use uma pasta nova em volume privado cifrado. Descarte qualquer restauração interrompida após a criação do destino. O argumento opcional `--rotate-fields` usa chaves independentes para os campos do banco.
4. Para conferir o inventário v2 do diretório restaurado ou ler cópias antigas em aberto, use um processo de verificação sem as duas variáveis de backup. Não substitua a chave anterior antes de testar o novo arquivo e preserve cada chave enquanto houver cópias que dependam dela. Não há recuperação de uma cópia v3 sem a chave correspondente.

## Monitoramento

Execute `node deploy/check.mjs http://localhost:3000` após o build local ou informe a origem HTTPS de uma implantação administrada por você. A verificação registra JSON com status e latência de cada rota e sai com código diferente de zero se a página inicial, a saúde da API ou o bloqueio de sessão ausente falharem. Pode ser executada por um monitor externo autorizado.


O healthcheck verifica `/api/health` a cada 30 segundos. Verifique também `/api/ready` para a disponibilidade das migrações e `/api/operations` com uma sessão Dev para métricas. Valide separadamente leitura, escrita, espaço em disco, estado dos backups, jobs de mídia e entrega de notificações. Use `ACCESS_LOG=1` para diagnóstico de rotas sem corpos ou credenciais. A CPU de transcodificação, armazenamento, transferência, SMTP e serviços externos dependem da carga e dos contratos. Não há custo operacional medido.

## Verificações e limites

O perfil local foi testado com Node 24, Docker 29 e Compose 2.40.3, em portas altas de loopback. A imagem de teste usou `MEDIA_TOOLS=0`. O Dockerfile aceita `docker build --secret id=npm_ca,src=/caminho/ca-publica.crt --build-arg MEDIA_TOOLS=0 -t datatree:local .` em redes com certificado próprio. O BuildKit montou o certificado público da rede Cloud como segredo apenas nos comandos de instalação do npm. O certificado não integra a imagem. A compilação com todos os binários de mídia na imagem e a emissão de certificados públicos permanecem sem validação. Ambientes com proxy próprio podem precisar do mesmo mecanismo de confiança na etapa de instalação.

As duas configurações passaram por `docker compose config --quiet`. O Caddy aceitou a configuração final e a conexão HTTPS com sua autoridade local verificada retornou HTTP/2 e HSTS. Em HTTP e HTTPS, o monitor confirmou resposta 200 para a página e para a saúde da API, e 401 para `/api/me` sem sessão. O serviço rodou como `node`, com cadastro restrito a convites. Esses testes avaliaram o empacotamento durante o desenvolvimento. Repita-os na revisão escolhida para uma implantação, especialmente após alterações no servidor ou nas migrações.

Se o proxy registrar erro de leitura do Caddyfile em uma instalação com permissões restritivas, confira se o contêiner consegue ler o arquivo público `deploy/Caddyfile` e atravessar o diretório `deploy/app-links`. Use permissões 0644 e 0755, respectivamente, apenas para esses recursos públicos. Use portas altas no host se o Docker sem privilégios não puder publicar 80 ou 443. A ativação de um domínio público, DNS e a assinatura de App Links exigem domínio e certificado próprios.

O Android usa a mesma API HTTPS. A sincronização local e os testes de ponte passaram. O runner do GitHub com SDK 36 produziu e verificou APK e AAB de depuração. Assinatura de distribuição, testes físicos e notificações FCM reais continuam pendentes. Consulte [ANDROID_BUILD.md](ANDROID_BUILD.md).

Para arquivos com réplica privada e consentimento ativo, a prévia e o download integral autenticados pelo titular tentam recuperar o original local ausente. Com índice de blocos, HEAD e a retomada por Range na rota de download utilizam a réplica diretamente, sem preencher o disco. Com `DATATREE_S3_STREAM_DOWNLOADS=1`, GET integral também transmite diretamente da réplica indexada. Isso pode aumentar leituras cobradas pelo provedor em downloads repetidos. A restauração integral permanece disponível na biblioteca. Leituras concorrentes do mesmo objeto compartilham a operação. Há um limite de quatro restaurações simultâneas por processo. Com o índice de blocos de 512 KiB, uma interrupção de transporte permite até duas novas tentativas a partir do último bloco verificado, usando Range quando há progresso. Réplicas antigas sem índice exigem leitura integral. O servidor verifica tamanho, SHA-256, vínculo e consentimento antes de vincular a cópia local e volta a verificar a sessão e o acesso ao servir o arquivo. O serviço pode retornar 503 se estiver ocupado ou se a integridade falhar. Esta recuperação exige os metadados SQLite e não substitui backup nem serve como armazenamento primário distribuído.

### Troca da chave de campos em restauração isolada

A restauração com ou sem rotação desativa a réplica privada na cópia. O destino descarta as referências derivadas aos objetos e a fila S3, inclusive remoções pendentes. O backup, a origem e os objetos remotos permanecem intactos. Mantenha o S3 desligado em ensaios. Em uma recuperação definitiva, reconcilie no provedor os objetos e pedidos de remoção da origem, respeitando a retenção acordada. Cada titular deve autorizar novamente a réplica. Isso cria novos objetos e pode aumentar o consumo do bucket.

1. Pare a instância e gere uma cópia com `npm run backup:pilot -- ../copia-antes`. Verifique a cópia e preserve os segredos originais em cofre separado.
2. Injete no processo restaurador a chave anterior em `FIELD_SECRET` e a nova em `NEXT_FIELD_SECRET`. Use segredo aleatório forte, distinto, com pelo menos 32 caracteres. Para instalação antiga sem chave de campos independente, mantenha as mesmas definições antigas de `JWT_SECRET` ou o arquivo interno de segredo do piloto. Não passe segredos na linha de comando.
3. Execute `npm run restore:pilot -- ../copia-antes ../copia-nova --rotate-fields`. O destino deve ser novo. Após a rotação dos campos já cifrados, o processo converte textos antigos de conversas e espaços restritos, rascunhos, denúncias, agenda, preferências e dispositivos antes de gravar o manifesto do destino. Reserve espaço para o processamento. A cópia de origem é somente leitura. Em caso de erro, preserve a origem e não use a pasta incompleta. Um destino que não passou pela verificação não serve como backup.
4. Execute `npm run verify:backup:pilot -- ../copia-nova`. Inicie uma instância isolada com a nova chave em `FIELD_SECRET`, sem `NEXT_FIELD_SECRET`, e com as pastas `data` e `uploads` dessa nova cópia. Verifique login, TOTP, rascunhos, histórico e arquivos. A restauração invalida sessões e autorizações temporárias. A opção de rotação não muda a chave JWT.
5. Para reverter antes de novas escritas, use outra restauração do backup anterior com a chave antiga. Se já houver escritas, concilie-as antes de qualquer troca. Proteja também as cópias antigas e siga a política local de retenção.

### Métricas e triagem

Em Segurança e dispositivos, a opção Operação do servidor consulta as métricas com uma conta Dev. O processo mantém os 20 erros HTTP 5xx ou encerramentos antecipados mais recentes a partir do middleware de operações. O histórico zera no reinício. Atraso p99 se refere ao loop do Node, em milissegundos. Memória residente inclui buffers e código nativo. Interrupções também podem ocorrer por cancelamento voluntário de um download.

Correlacione o identificador de uma falha com `X-Request-ID` e a linha JSON `api_request` na saída do serviço. `ACCESS_LOG=1` também habilita registros para requisições concluídas com êxito. Use retenção restrita no coletor externo. As rotas são modelos sem valores dos parâmetros. A presença de uma opção habilitada no painel indica a configuração do servidor, sem atestar disponibilidade do provedor.

## Cache de mídia em borda

A opção `DATATREE_PUBLIC_MEDIA_EDGE=1` permite usar [media-edge.mjs](deploy/media-edge.mjs) em um Worker compatível, somente na rota do mesmo domínio `/api/files/*`. Ative apenas após revisar a região de processamento e as políticas de retenção. A origem deve estar protegida por HTTPS e continuar conferindo credenciais, sessão e visibilidade em cada HEAD e GET. Desative o cache automático de respostas autenticadas do provedor. O Worker conserva apenas originais públicos elegíveis, por até 60 segundos, sem cookies ou autorização na chave. Exige nova autorização na origem a cada leitura. Parâmetros de consulta, condicionais, mídias privadas, variantes e uso único ficam fora desse cache. A chave de revisão muda com o objeto físico. A revogação impede o próximo acesso pelo serviço, sem recolher cópias já entregues.

Para testar em Linux com o backend e dependências já instalados, instale o runtime de desenvolvimento numa pasta temporária. Nenhuma conta em nuvem é necessária.

```sh
edge_dir=$(mktemp -d)
npm install --prefix "$edge_dir" --no-save --ignore-scripts miniflare@4.20260730.0
NODE_PATH="$edge_dir/node_modules" npm --prefix client run e2e:edge
```

### Atualização da agenda de mensagens

Antes da migração 6 pare os processos antigos e verifique uma cópia completa. Use a mesma chave de campos no primeiro arranque e aguarde a conversão por lotes. Evite executar versões diferentes sobre o mesmo SQLite. Para voltar, recupere a cópia anterior em diretório separado e concilie escritas posteriores antes de trocar o serviço.

O comando de restauração marca como impedidos os agendamentos na cópia recuperada. Isso evita repetir um envio ou desfazer um cancelamento realizado após a cópia. O autor pode rever o texto autenticado, copiar para um novo horário e cancelar o registro anterior. A restauração não altera a fila do servidor de origem.
