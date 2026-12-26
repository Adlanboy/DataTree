<p align="center"><img src="client/src/logo.jpeg" alt="DataTree" width="112"></p>

# DataTree

O DataTree reúne perfil público, publicações, conversas, biblioteca de arquivos e espaços de colaboração. Esta versão está em desenvolvimento na [branch de integração](https://github.com/Adlanboy/DataTree/tree/codex/datatree-integracao). O [PR 2](https://github.com/Adlanboy/DataTree/pull/2) parte do piloto. A [matriz das 300 funcionalidades](IMPLEMENTATION_STATUS.md) separa implementações parciais, testes realizados e dependências externas.

## Rodar o piloto no computador

Instale Git, Node.js 24 e npm. O servidor requer pelo menos Node 22.14. Se não houver binários prontos de SQLite ou Sharp para sua plataforma, use uma plataforma suportada ou instale as ferramentas locais de compilação indicadas pelo npm.

Em uma cópia nova, execute os comandos a seguir. Em uma cópia existente, preserve a branch e os arquivos locais e comece pela instalação das dependências. Para atualizar uma instalação com dados, leia primeiro a seção de recuperação.

```sh
git clone --branch codex/datatree-integracao https://github.com/Adlanboy/DataTree.git
cd DataTree
npm ci --prefix server
npm ci --prefix client
npm run build
npm run start:pilot
```

Abra [localhost na porta 3001](http://localhost:3001) e crie uma conta. Confira a [saúde da API](http://localhost:3001/api/health). O piloto escuta em loopback, ignora o arquivo de desenvolvimento, desativa demonstrações e mantém dados em `.pilot/data` e `.pilot/uploads`. Encerre com Ctrl+C. Para restringir cadastros, defina `PILOT_INVITE_ONLY=1` no ambiente e gere um convite com `npm run invite:pilot -- create --days 7` com o piloto parado. Trate o código como segredo.

## Desenvolvimento

Em dois terminais na raiz, use `npm run dev --prefix server` e `npm run dev --prefix client`. Abra [localhost na porta 5173](http://localhost:5173). A API usa a porta 3001. Pare o piloto primeiro se usar a mesma porta. Desenvolvimento usa `server/data` e `server/uploads`. Defina `SEED_DEMO=false` antes de criar a base para iniciar sem exemplos.

O servidor de desenvolvimento lê `server/.env`. Consulte [as variáveis de exemplo](server/.env.example) e mantenha valores reais fora do Git. O piloto recebe configuração pelo ambiente do processo. Use segredos aleatórios persistentes e distintos para JWT e campos privados em instalações novas. Sem configuração, a chave local é gerada no diretório de dados. Antes de trocar qualquer chave em instalação existente, planeje a migração dos campos cifrados.

Para criar um administrador **somente em desenvolvimento**, use `npm run create-dev --prefix server -- --email admin@example.org --username operador` com um endereço de teste próprio, em terminal privado. A saída contém uma senha de uso restrito. O cadastro comum não concede privilégios. Para homologação consulte [operação e HTTPS](DEPLOYMENT.md).

## O que usar

| Área | Fluxos e guias |
|---|---|
| [Conversas](docs/CHAT.md) | Gravação, câmera, arquivos, respostas, reações, uso único, notas, texto protegido opcional e chamadas. |
| [Feed](docs/FEED.md) | Publicações, enquetes, stories, comentários, privacidade e descoberta. |
| [Perfil e mapa](docs/IDENTITY.md) | Cartão digital, experiência profissional, QR, consentimento e localização aproximada. |
| [Arquivos e vídeos](docs/MEDIA.md) | Pastas, digitalização local com revisão, índice cifrado removível, áudio com velocidade ajustável, playlists, compartilhamento e cópias offline. |
| [Espaços](docs/SPACES.md) | Comunidades, grupos, tarefas, agenda iCalendar, vagas por cidade, transmissões, lojas e extensões. [Planos e checkout](docs/COMMERCE.md) ficam restritos a teste. |
| [Interface](docs/INTERFACE.md) | Temas, acessibilidade, idiomas, atalhos e gestos. |
| [ROOT AI](docs/ROOT_AI.md) | Opcional. Sem provedor configurado o assistente informa indisponibilidade. Conteúdo de conversas exige autorização bilateral. |

Uma conta suspensa pode recorrer e consultar a análise pela ajuda na entrada. Use a senha atual e, quando habilitado, um código novo do autenticador. Após recuperar acesso, consulte o resultado em **Segurança e dispositivos**. Contas Dev também encontram ali o [painel de operação](DEPLOYMENT.md).

## Testar e gerar pacotes

Agrupe alterações compatíveis antes de rodar os testes. Na raiz, escolha o comando conforme a etapa.

| Etapa | Comando | Cobertura |
|---|---|---|
| Conferir a seleção | `npm run test:changed -- --list` | Mostra os comandos sem executar testes. |
| Durante a edição | `npm run test:changed` | Compara com HEAD e inclui arquivos preparados, alterações locais e novos arquivos fora do Git que não estejam ignorados. |
| Conferir vários commits | `npm run test:changed -- --since HEAD~3` | Inclui as mudanças dos últimos três commits e os arquivos em edição. Troque a referência pelo checkpoint desejado. |
| Integração principal | `npm test` | Controle de requisitos, seletor, servidor, cliente, build e piloto. |
| Mudança crítica, fim de etapa ou entrega | `npm run test:full` | Tipos, integração principal, testes móveis, sincronização, navegador e carga. Instale as dependências dos três pacotes e o Chromium antes. |

O seletor agrupa testes de cada pacote em uma execução, remove repetições e reaproveita o mesmo build para o piloto e o navegador. Mudanças compartilhadas, arquivos executáveis desconhecidos ou removidos e alterações no próprio seletor acionam a regressão completa. Um projeto sem mudanças locais exige `--since` para testar commits já registrados. Alterações apenas em Markdown dispensam builds e a matriz de requisitos mantém sua conferência. A seleção é uma ajuda durante o desenvolvimento. A integração contínua continua executando as verificações obrigatórias.

Os comandos são alternativas para etapas diferentes. A suíte completa já inclui `npm test`, usa o build produzido por ele e chama o Playwright diretamente. Builds Android, ensaios com serviços opcionais e dispositivos físicos são verificações específicas de ambiente.

A suíte principal executa API, cliente, build e piloto. O teste de carga usa SQLite temporário. Playwright usa Chromium com pilotos locais separados nas portas 3197, 3198 e 3199. Cada grupo tem um banco temporário e os limites de produção. Se necessário instale Chromium com `npx playwright install chromium` dentro de client. Chamadas e transmissões dependem de conectividade WebRTC. Se o navegador exigir retransmissão, faça o build e rode `go -C test/turn run -mod=readonly .` com Go 1.23 ou superior para executar toda a suíte de navegador com o relay de loopback. Os cenários opcionais de FFmpeg, Redis, S3 e PostgreSQL estão no [relatório](TEST_REPORT.md).

Para Android use JDK 21, SDK 36 e [as instruções de build](ANDROID_BUILD.md). Com o cliente compilado, execute `npm ci --prefix mobile --ignore-scripts`, `npm test --prefix mobile` e `npm run debug --prefix mobile`. Configure o domínio HTTPS de homologação antes de testar o acesso à API. A automação produz APK e AAB de depuração.

### Ensaios adicionais

Use o build atualizado e Chromium. O ensaio `npm --prefix client run e2e:mail` precisa de OpenSSL e usa somente SMTPS local. Para inferência real isolada, siga o [teste da ROOT AI](docs/ROOT_AI.md). A extensão de projetos pode ser conferida com `npm --prefix client run e2e:github`. Esse ensaio faz uma consulta externa somente de leitura a `octocat/Hello-World`. Em redes com proxy, configure o proxy aprovado no Node, por exemplo com `NODE_USE_ENV_PROXY=1` nas versões compatíveis. Preserve a verificação TLS.

O documento OpenAPI da instância está em **Configurações → Segurança e dispositivos → Referência da API**. Para consultar o contrato padrão sem iniciar um servidor, veja [API_DOCUMENTATION.md](API_DOCUMENTATION.md).

## Backup, atualização e recuperação

**Antes de atualizar para a migração 13**, confirme que a chave de campos permanece a mesma e verifique um backup completo em uma pasta isolada. O servidor vincula a chave ao banco e protege o histórico de conversas diretas, mensagens de grupo, enquetes, tarefas, posts de assinantes, cartões, currículos de perfil e motivos de moderação em lotes. Se o piloto usava a chave de sessão como chave de campos, troque-a apenas pelo procedimento de [rotação em cópia](DEPLOYMENT.md). O [painel OpenPGP](docs/CHAT.md) oferece a opção separada de criptografia de ponta a ponta.

Para uma cópia automática no primeiro reinício de cada dia UTC, configure `PILOT_BACKUP_DIR` com uma pasta absoluta privada e cifrada, já existente fora do projeto, dos dados e dos uploads. Consulte [operação e retenção](DEPLOYMENT.md).

Pare a instância antes de copiar dados. Os dois destinos abaixo precisam ser diretórios novos fora do projeto. Para cifrar também o conteúdo e o inventário, defina `PILOT_BACKUP_REQUIRE_ENCRYPTION=1` e forneça `PILOT_BACKUP_KEY` pelo gerenciador de segredos, conforme o [guia de recuperação](DEPLOYMENT.md#cópias-cifradas). Sem essas variáveis o formato padrão verifica somente a integridade. Use um volume privado cifrado para restaurar.

```sh
npm run backup:pilot -- ../copia-datatree
npm run verify:backup:pilot -- ../copia-datatree
npm run restore:pilot -- ../copia-datatree ../teste-restaurado
npm run verify:backup:pilot -- ../teste-restaurado
```

Aponte `PILOT_DATA_DIR` e `PILOT_UPLOAD_DIR` para os subdiretórios data e uploads da restauração isolada. Use as chaves correspondentes. O processo de restauração revoga sessões e requer novo login. Ao iniciar, a aplicação aplica migrações. Conserve a versão anterior e a cópia original até concluir a verificação. Consulte [recuperação e reversão](DEPLOYMENT.md).

## Diagnóstico

- **Piloto ocupado** — Verifique se existe instância ou backup ativo. Evite processos concorrentes no mesmo volume.
- **Página ou build ausente** — Execute a instalação em client e server e depois `npm run build` na raiz.
- **Câmera, microfone ou GPS indisponíveis** — Confira HTTPS ou localhost, permissões da origem e disponibilidade do dispositivo.
- **Serviço opcional indisponível** — Confira [dependências externas](BLOCKERS.md) e [limitações](KNOWN_ISSUES.md). Não envie segredos em relatórios de erro.

Consulte [arquitetura](ARCHITECTURE.md), [API](API_DOCUMENTATION.md), [segurança](SECURITY.md), [mudanças](CHANGELOG.md), [roteiro](ROADMAP.md) e [licença](LICENSE). O [manual original do piloto](https://github.com/Adlanboy/DataTree/blob/bd4dce1/README.md) permanece disponível como referência histórica.

## Acompanhar a integração

Use `npm run status` para verificar a ordem, o módulo e os totais dos 300 requisitos. Depois de registrar no arquivo de controle as evidências de uma alteração, use `npm run status -- --write` para recalcular a linha de totais. Esse comando não muda a classificação de nenhuma funcionalidade. A verificação também faz parte de `npm test`.

Consulte o [relatório de testes](TEST_REPORT.md) para reproduzir os ensaios e distinguir equipamentos virtuais, serviços locais e integrações que ainda dependem de validação externa.
