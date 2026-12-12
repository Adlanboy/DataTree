<div align="center">
  <img src="client/src/logo.jpeg" alt="Logo DataTree" width="140" />
  <h1>DataTree</h1>
  <p><strong>Conecte pessoas. Compartilhe ideias. Organize seus arquivos.</strong></p>
  <p>Uma plataforma social que integra comunicação, conteúdo, armazenamento digital e descoberta de pessoas em um único ambiente.</p>
  <p>
    <img src="https://img.shields.io/badge/vers%C3%A3o-2.0.0-202020" alt="Versão 2.0.0" />
    <img src="https://img.shields.io/badge/status-em%20desenvolvimento-555555" alt="Em desenvolvimento" />
    <img src="https://img.shields.io/badge/licen%C3%A7a-MIT-202020" alt="Licença MIT" />
  </p>
  <p>
    <a href="#funcionalidades">Funcionalidades</a> ·
    <a href="#tecnologias">Tecnologias</a> ·
    <a href="#instalação-e-execução">Instalação</a> ·
    <a href="#testes">Testes</a> ·
    <a href="#roadmap">Roadmap</a>
  </p>
</div>

---

## Sobre o projeto

> **Versão piloto:** as melhorias deste guia estão na branch `dot/datatree-base-piloto`, reunidas no [PR em rascunho #1](https://github.com/Adlanboy/DataTree/pull/1). A branch `main` preserva a versão acadêmica. Este piloto roda no navegador; não é uma publicação na Play Store.

O **DataTree** é uma aplicação web full-stack desenvolvida para centralizar a experiência de interação social e organização digital. A proposta é reduzir a necessidade de alternar entre plataformas diferentes para compartilhar conteúdos, conversar, organizar arquivos e descobrir pessoas.

O projeto combina recursos de rede social, perfis personalizados, mensagens privadas, biblioteca de arquivos e descoberta de usuários por localização. A versão atual funciona pelo navegador, com uma interface adaptada a diferentes tamanhos de tela, e serve como base para a evolução da plataforma.

## Funcionalidades

| Módulo | Recursos disponíveis |
| --- | --- |
| Autenticação | Cadastro, login, sessões JWT e encerramento de sessão. |
| Perfis | Edição de informações, foto do dispositivo ou por URL, perfis públicos e privados e busca de usuários. |
| Rede social | Feed da comunidade ou de contas seguidas, publicações, curtidas, comentários, compartilhamento por link e repostagens. |
| Vídeos | Feed vertical, publicação com legenda, reprodução, navegação por gestos, teclado e botões. |
| Mensagens | Conversas privadas, citações que abrem a mensagem original, busca no histórico, rascunhos por conversa, anexos e prévia de fotos e áudios. |
| Notificações | Avisos ao vivo enquanto o app está em primeiro plano, filtros, preferências por tipo e opção de silenciar uma conversa. |
| Arquivos | Envio em lote com retomada, filtros por tipo, pasta e acesso, prévias de imagem, áudio, vídeo e texto simples, e organização em lote. |
| Mapa | Descoberta de perfis participantes por faixas de distância, sem exibir coordenadas. |
| Busca | Encontra perfis, publicações e legendas de vídeos com filtros por categoria. |
| Salvos | Coleções privadas e busca em posts e vídeos salvos. |
| Cartão de links | Página pública opcional, com título, descrição, tema e até oito links escolhidos. |
| Personalização | Perfis, temas claro e escuro ou seguindo o sistema, e até cinco conversas fixadas. |
| Moderação | Fila de denúncias, controle de títulos, suspensões, banimentos, remoção de publicações e registro de ações. |

### Vídeos e arquivos

A aba **Vídeos** apresenta publicações com arquivos de vídeo em um player vertical. É possível curtir, comentar, compartilhar e repostar o conteúdo. A lista carrega mais itens conforme a navegação e respeita as permissões de acesso.

- Limite de upload: **50 MB por arquivo**.
- Formatos de vídeo recomendados: MP4 e WebM, conforme a compatibilidade do navegador.
- Vídeos enviados somente à biblioteca não aparecem na aba Vídeos até serem vinculados a uma publicação.
- Arquivos podem ser públicos, privados ou exclusivos para seguidores.
- O servidor não realiza conversão ou transcodificação de vídeos.

### Níveis de acesso e moderação

| Permissão | Usuário | Staff | Dev |
| --- | :---: | :---: | :---: |
| Utilizar os recursos sociais | ✓ | ✓ | ✓ |
| Suspender e restaurar usuários comuns | — | ✓ | ✓ |
| Remover publicações de contas que pode moderar | — | ✓ | ✓ |
| Banir e remover banimentos | — | — | ✓ |
| Conceder ou retirar o título Staff | — | — | ✓ |
| Consultar o histórico de moderação | — | ✓ | ✓ |

Os títulos de acesso são independentes da profissão informada no perfil. Novos cadastros recebem o título `usuario`. As suspensões têm duração de 1 a 365 dias; as ações de moderação exigem motivo e são registradas no histórico. Contas Dev são protegidas contra ações de moderação e Staff não pode moderar outros integrantes da equipe.

## Tecnologias

| Camada | Tecnologia |
| --- | --- |
| Interface | React 18, JavaScript (JSX), CSS |
| Ferramenta de desenvolvimento e build | Vite 6 |
| Backend | Node.js, Express 5 |
| Banco de dados | SQLite, better-sqlite3 11 |
| Autenticação | JSON Web Token (JWT), bcryptjs |
| Upload de arquivos | Multer |
| Configuração | dotenv, CORS |
| Testes | Node Test Runner, Testing Library, jsdom |
| Versionamento | Git e GitHub |

## Arquitetura

O frontend consome a API REST por meio de requisições HTTP. No ambiente de desenvolvimento, o Vite encaminha as chamadas `/api` ao Express, que gerencia autenticação, regras de negócio, persistência e arquivos.

```mermaid
flowchart LR
    A["Navegador / React"] <-->|HTTP| B["Vite / proxy de desenvolvimento"]
    B <-->|/api| C["Node.js / Express"]
    C <--> D[(SQLite)]
    C <--> E["Arquivos locais"]
```

O armazenamento atual é local ao servidor; não depende de um serviço externo de nuvem. Mensagens e notificações usam um canal de eventos HTTP (SSE) com autenticação. O canal avisa o cliente para buscar os dados pela API; não inclui texto de conversas, IDs ou credenciais nas respostas. Consultas periódicas mantêm a atualização se o canal cair.

### Estrutura do repositório

```text
DataTree/
├── client/
│   ├── src/
│   │   ├── main.jsx          # Interface e módulos sociais
│   │   ├── Videos.jsx        # Feed de vídeos
│   │   ├── Moderation.jsx    # Painel de moderação
│   │   ├── api.js            # Cliente HTTP e autenticação
│   │   ├── style.css         # Estilos
│   │   └── test/             # Testes do frontend
│   ├── package.json
│   └── vite.config.js
├── server/
│   ├── src/
│   │   ├── server.js         # API e banco de dados
│   │   ├── moderation.js     # Regras de moderação
│   │   └── create-dev.js     # Criação local de conta Dev
│   ├── test/                 # Testes da API
│   ├── .env.example
│   └── package.json
├── package.json             # Testes integrados e build
├── TUTORIAL-VSCODE.md
├── COMECE-AQUI.txt
├── LICENSE
└── README.md
```

As pastas `server/data/` e `server/uploads/` são utilizadas durante a execução e não são versionadas.

## Instalação e execução

### 1. Pré-requisitos

- [Node.js](https://nodejs.org/) com npm. Recomenda-se **Node.js 22 LTS**, para reduzir problemas de compatibilidade com as dependências nativas do SQLite. O backend declara Node.js >= 18.18, mas o funcionamento também depende das versões das bibliotecas instaladas.
- [Git](https://git-scm.com/) para clonar o repositório, ou download do ZIP pelo GitHub.
- [Visual Studio Code](https://code.visualstudio.com/) (opcional).

Confira a instalação:

```bash
node -v
npm -v
```

No PowerShell, se o npm for bloqueado pela política de execução de scripts, substitua `npm` por `npm.cmd` nos comandos deste guia.

### 2. Obter o código

```bash
git clone --branch dot/datatree-base-piloto https://github.com/Adlanboy/DataTree.git DataTree-piloto
cd DataTree-piloto
```

Alternativamente, abra a [branch do piloto](https://github.com/Adlanboy/DataTree/tree/dot/datatree-base-piloto), use **Code → Download ZIP** e extraia em uma pasta nova. Assim, a cópia usada na faculdade continua intacta.

### 3. Iniciar o backend

No primeiro terminal, a partir da raiz do projeto:

```bash
cd server
npm ci
npm run dev
```

O banco de dados é inicializado automaticamente. Mantenha o terminal aberto.

### 4. Iniciar o frontend

Abra um segundo terminal na raiz do projeto:

```bash
cd client
npm ci
npm run dev
```

Mantenha os dois terminais abertos.

### 5. Acessar a aplicação

| Serviço | Endereço padrão |
| --- | --- |
| Interface web | http://localhost:5173 |
| API | http://localhost:3001 |
| Verificação de saúde | http://localhost:3001/api/health |

### Comandos adicionais

```bash
# Na raiz: testes do backend, do frontend e build
npm test

# Na raiz: executar o backend sem modo watch
npm --prefix server start

# Na raiz: gerar o build de produção do frontend
npm --prefix client run build
```

O build gera `client/dist/`. A hospedagem pública desse build e o encaminhamento da API precisam ser configurados separadamente; o build por si só não publica a aplicação na internet.

## Configuração

A configuração padrão permite executar o projeto localmente sem criar um `.env`. Para personalizar o ambiente, copie `server/.env.example` para `server/.env` e ajuste as variáveis necessárias.

| Variável | Padrão / comportamento |
| --- | --- |
| `PORT` | `3001` |
| `CLIENT_ORIGIN` | `http://localhost:5173` |
| `JWT_SECRET` | Opcional; quando ausente, uma chave aleatória persistente é salva em `server/data/.jwt-secret`. |
| `DATA_DIR` | Diretório de dados do servidor (`server/data` por padrão). |
| `UPLOAD_DIR` | Diretório de uploads (`server/uploads` por padrão). |

Se alterar a porta da API, ajuste também o destino do proxy em `client/vite.config.js`. Nunca publique o arquivo `.env`, a chave JWT, o banco de dados com informações reais ou as pastas de uploads.

### Contas de demonstração

Em um banco de dados vazio, o sistema cria automaticamente as seguintes contas de teste:

| Conta | E-mail | Senha de demonstração |
| --- | --- | --- |
| Ana Clara | `ana@datatree.local` | `123456` |
| Lucas | `lucas@datatree.local` | `123456` |

> **Atenção:** essas credenciais são públicas e destinam-se exclusivamente ao ambiente local de demonstração. Antes de expor a aplicação na internet, elimine ou desative as credenciais padrão e utilize um ambiente isolado com dados fictícios.

### Criar uma conta Dev

Após instalar as dependências do servidor, execute na raiz:

```bash
npm --prefix server run create-dev -- --email dev@example.com --username dev --name Dev
```

Substitua os dados de exemplo por dados próprios. O comando gera uma senha aleatória e a exibe uma única vez. Guarde-a em local seguro. O cadastro público não permite adquirir o título Dev, e o comando não altera contas já existentes.

## API REST

Alguns dos principais grupos de rotas disponíveis:

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/api/health` | Verificação de saúde do servidor |
| POST | `/api/auth/register` | Cadastro |
| POST | `/api/auth/login` | Login |
| GET | `/api/me` | Usuário autenticado |
| PATCH | `/api/me/profile` | Atualizar perfil |
| GET | `/api/users` | Buscar usuários |
| POST | `/api/users/:id/follow` | Seguir ou deixar de seguir |
| GET / POST | `/api/feed` / `/api/posts` | Consultar feed e publicar, respectivamente |
| GET | `/api/videos` | Consultar feed de vídeos |
| POST | `/api/posts/:id/like` | Alternar curtida |
| POST | `/api/posts/:id/repost` | Alternar repostagem |
| GET / POST | `/api/posts/:id/comments` | Consultar e criar comentários |
| GET | `/api/files` | Consultar arquivos |
| POST | `/api/files/upload` | Enviar arquivo |
| GET | `/api/conversations` | Consultar conversas |
| GET | `/api/messages/:userId` | Consultar mensagens |
| POST | `/api/messages` | Enviar mensagem |
| GET | `/api/notifications` | Consultar notificações |
| GET | `/api/map` | Consultar usuários com localização pública |
| GET | `/api/moderation/log` | Histórico de moderação |

As rotas protegidas exigem `Authorization: Bearer <token>`; as rotas administrativas também verificam o título e as permissões no banco de dados.

## Testes

Com as dependências de `server` e `client` instaladas, execute na raiz:

```bash
npm test
```

O comando reúne quatro verificações:

1. Testes da API, utilizando SQLite e uploads temporários.
2. Testes automatizados da interface e do cliente HTTP.
3. Compilação de produção do frontend.
4. Inicialização do piloto integrado com dados temporários e verificações de permissões, convites e restauração.

É possível testar cada camada separadamente:

```bash
npm --prefix server test
npm --prefix client test
npm --prefix client run build
```

A cobertura funcional inclui validação de dados, autenticação, privacidade, permissões de arquivos, mensagens, notificações, navegação, moderação e vídeos. Consulte `server/test/` e `client/src/test/` para os cenários implementados.

## Solução de problemas

| Problema | Orientação |
| --- | --- |
| `npm` não reconhecido | Instale o Node.js e reabra o terminal/VS Code. |
| PowerShell bloqueia `npm.ps1` | Use `npm.cmd` em vez de `npm`. |
| `npm ci` exige um lockfile | Execute o comando em `server` ou `client`, não na raiz. |
| Erro de ABI, `libnode.so` ou `better-sqlite3` | Utilize Node.js 22 LTS e reinstale as dependências na pasta `server` com `npm ci`. Não copie `node_modules` entre máquinas. |
| `EPERM` ao remover dependências no Windows | Encerre os processos do projeto que estejam utilizando os arquivos e tente novamente. |
| Interface não conecta à API | Se o app estiver aberto, use **Configurações → Ajuda → Testar conexão**. No desenvolvimento, confira também se os dois terminais estão ativos; no piloto, confira o processo de `start:pilot`. |

Ao atualizar uma instalação existente, preserve `server/data/` e `server/uploads/`. Não apague o banco de dados para corrigir problemas de dependências.

## Segurança e privacidade

A versão atual inclui autenticação JWT, senhas armazenadas com hash bcrypt, validação de entradas, controle de acesso a perfis e arquivos, verificação de permissões de moderação por requisição e proteção das coordenadas quando a localização pública está desativada.

Para uma publicação pública, ainda é necessário planejar e validar HTTPS, limites de requisições, proteção contra abusos, backups, tratamento de dados pessoais, monitoramento e infraestrutura adequada. O ambiente de desenvolvimento não deve ser tratado como hospedagem de produção.

## Piloto local em uma porta

O modo piloto serve a interface compilada e a API juntas, sem o processo de desenvolvimento do Vite. Depois de instalar as dependências de `server` e `client` com `npm ci`, rode na **raiz**:

```bash
npm run build
npm run start:pilot
```

Abra `http://127.0.0.1:3001`. Cadastre uma conta nova: o piloto não cria as contas de demonstração e não lê `server/.env`. Ele usa `.pilot/data` e `.pilot/uploads` por padrão, separados do ambiente de desenvolvimento. O build precisa ser refeito após mudanças no frontend.

- `PORT` e `PILOT_HOST` definem onde o processo escuta. Por padrão, fica acessível apenas no próprio computador. A verificação de funcionamento é em `/api/health`.
- Para experimentar com dados persistentes, configure `PILOT_DATA_DIR` e `PILOT_UPLOAD_DIR` com caminhos absolutos dedicados ao piloto. Não aponte para o banco da faculdade ou para cópias antigas com contas demo.
- O SQLite, os uploads e a chave de sessão precisam sobreviver a reinicializações. O procedimento abaixo testa a restauração antes de usar dados reais.
- Isso não publica o site nem configura HTTPS. Antes de abrir acesso externo, use HTTPS via proxy reverso, mantenha o piloto restrito a convidados, e valide proteção contra abuso e restauração de backup. Não exponha diretamente esta porta à internet.

`npm test` executa os testes da API e da interface, compila o frontend e verifica o piloto real. Se o build já estiver pronto, rode somente `npm run test:pilot`.

### Roteiro rápido com duas contas

Use duas contas fictícias em navegadores ou perfis separados, no mesmo piloto:

1. Na conta A, publique uma foto com descrição. Na conta B, procure a publicação pela busca do topo, salve e abra pela aba **Salvos**.
2. Envie uma mensagem com uma foto ou áudio no chat. Na conta B, abra a prévia ou procure o arquivo em **Anexos**. Na conta A, retire o acesso ao anexo e confirme que a conta B não consegue abrir de novo.
3. Em **⋯ Opções da conversa**, fixe a conversa ou silencie os avisos. Confira se a conversa continua entregando mensagens e se a marcação só aparece na conta que a ativou.
4. Em **Arquivos**, combine os filtros **Pasta**, **Acesso** e **Tipo de arquivo**. Selecione somente os arquivos visíveis e revise a lista antes de confirmar uma mudança de pasta.

Se configurar pastas personalizadas, use diretórios exclusivos para o piloto. Ele bloqueia `server/data`, `server/uploads` e caminhos que se sobrepõem a essas pastas, inclusive por links. Se o seu ambiente de desenvolvimento usa outros diretórios personalizados, mantenha-os separados também.

### Backup e restauração do piloto

1. Pare o piloto com **Ctrl+C** no terminal em que ele está rodando. Use os mesmos valores de `PILOT_DATA_DIR` e `PILOT_UPLOAD_DIR` da execução que você quer copiar.
2. Na raiz do projeto execute `npm run backup:pilot -- "caminho-para-uma-pasta-nova"`. A pasta pai precisa existir e o destino deve ficar fora do repositório. O comando não sobrescreve backups.
3. Guarde a pasta em local privado. O backup contém o SQLite, os arquivos enviados e a chave de sessão gerada localmente. Se você fornece `JWT_SECRET` pelo ambiente, guarde esse segredo separadamente; ele não aparece no backup.
4. Antes de restaurar, execute `npm run verify:backup:pilot -- "caminho-da-copia"`. O comando só lê o backup e detecta arquivos ausentes, extras ou alterados em `data` e `uploads`. Backups antigos não têm essa verificação; teste a restauração em uma cópia separada. A verificação encontra danos na cópia, mas não substitui o teste de restauração.
5. Para testar a recuperação sem tocar nos dados atuais, copie um backup concluído (com `backup.json`) para outro local e verifique essa cópia. Aponte `PILOT_DATA_DIR` para a subpasta `data` e `PILOT_UPLOAD_DIR` para a subpasta `uploads` da **cópia**. Rode `npm run start:pilot` e confira cadastro/login e downloads. Se o ambiente usava `JWT_SECRET`, forneça a mesma chave para manter as sessões.
6. Se uma interrupção deixar a pasta sem `backup.json`, não use essa cópia. Se ficar um arquivo `.pilot-lock` após um encerramento forçado, remova-o somente depois de confirmar que nenhum piloto ou backup está usando aquele banco.

## Roadmap

Os itens abaixo representam possibilidades de evolução, não funcionalidades já entregues:

- [x] Rede social, perfis, feed e autenticação.
- [x] Mensagens, notificações, arquivos e mapa.
- [x] Vídeos verticais, repostagens e moderação.
- [x] Preparar piloto local isolado, em uma porta.
- [ ] Hospedar um piloto com acesso restrito e HTTPS.
- [x] Permitir foto de perfil direto do dispositivo, com prévia antes de salvar.
- [x] Atualizar mensagens e notificações ao vivo enquanto o app está aberto.
- [x] Validar backup e restauração do piloto local.
- [ ] Planejar backups automatizados, monitoramento e infraestrutura de produção.
- [ ] Avaliar armazenamento escalável de arquivos e processamento de vídeos.
- [x] Preparar a instalação da versão web e navegação compacta no celular.
- [ ] Desenvolver e preparar uma versão comercial para Android.

## Contribuições

Sugestões, relatos de problemas e melhorias podem ser enviados por [Issues](https://github.com/Adlanboy/DataTree/issues) ou pull requests. Para contribuir, crie uma branch, mantenha as alterações focadas, execute os testes e descreva o que foi modificado. Não inclua dependências instaladas, segredos nem dados de usuários nos commits.

## Licença

O DataTree está licenciado sob a [MIT License](LICENSE), conforme o arquivo de licença do repositório.

---

<div align="center">
  <strong>DataTree</strong><br />
  Projeto em desenvolvimento · <a href="https://github.com/Adlanboy/DataTree">Repositório oficial no GitHub</a>
</div>

## DataTree no celular

A barra inferior prioriza Feed, Vídeos, Explorar e Mensagens. Em **Mais** ficam Arquivos, Mapa, Perfil, Configurações e, para quem tem permissão, Moderação. Em Mensagens, abra uma conversa para usar a tela inteira; voltar à lista não apaga o rascunho daquela conversa.

Para escolher uma foto, vá em **Meu perfil → Editar perfil → Escolher foto do dispositivo**. A prévia é recortada ao centro e só é enviada ao salvar.

### Adicionar à tela inicial

O build web inclui o manifesto de instalação e ícones do DataTree. Depois de hospedar o piloto com **HTTPS**, abra o endereço no navegador do celular e use **Configurações → Aplicativo → Instalar DataTree**, quando disponível, ou a opção equivalente do navegador. Isso instala a versão web, não uma versão nativa da Play Store.

Sem conexão, a reabertura pode mostrar uma tela de reconexão. O modo offline guarda somente essa página estática: mensagens, arquivos e demais dados continuam dependendo da conexão.

## Cartão público de links

Abra **Meu perfil → Editar meu cartão de links** (ou **Meu cartão** no menu), coloque título e links HTTPS, e escolha o tema. Por padrão, fica em rascunho. Ao selecionar **Publicar cartão ao salvar**, o editor libera um endereço que abre sem login. As conversas, a localização, os arquivos, os posts e seu e-mail não entram nesse cartão.

É possível tirar o cartão do ar sem apagar os links. Se o perfil virar privado, o cartão sai do ar e não volta automaticamente quando o perfil fica público de novo. O link de um piloto local só funciona em dispositivos que já conseguem acessar o servidor.


## Salvar para depois

Toque no marcador de um post ou vídeo e abra **Salvos** (no menu **Mais** em telas pequenas). O autor não recebe notificação e só você vê a sua lista. Salvar não dá acesso a anexos privados nem permite continuar vendo um post depois que ele some ou o perfil do autor fecha.


## Atualização ao vivo

Mensagens e alertas aparecem enquanto o aplicativo está visível e conectado. O DataTree pausa as atualizações em segundo plano e busca o que chegou ao voltar, sem enviar rascunhos. Isso não envia notificações do sistema enquanto o aplicativo está fechado. Em um piloto por trás de proxy, não acumule a resposta de `/api/events`: ela precisa ser entregue aos poucos. Os avisos ficam no processo do backend, por isso use uma única instância para o piloto; uma implantação com várias instâncias precisa de um canal compartilhado.


## Busca geral

Use a barra no topo para pesquisar nomes, @usuários, profissões, cidades, textos de posts e legendas de vídeos. A busca reconhece prefixos e aceita termos em português sem precisar digitar os acentos. Alterne entre **Tudo**, **Pessoas**, **Publicações** e **Vídeos**. São mostrados até 12 resultados por categoria; refine o termo para encontrar algo específico. Só aparecem perfis e publicações que você pode abrir, e a busca não mostra anexos privados.

O SQLite mantém o índice de busca com FTS5 (já incluído na dependência usada pelo projeto). No primeiro início após a atualização, o servidor monta o índice para os registros existentes.


## Pessoas por perto

Em **Mais → Mapa**, você pode usar a localização do aparelho uma vez ou consultar a partir da região já salva no seu perfil. A localização temporária é arredondada no aparelho antes de ser enviada e não altera seu cadastro nem ativa sua visibilidade. A troca de posição usa apenas faixas aproximadas: **até 5 km**, **de 5 a 15 km** e **de 15 a 50 km**. O aplicativo não mostra pinos, coordenadas de outras pessoas, endereços ou distâncias exatas.

Para aparecer, mantenha seu perfil público e ative **Mostrar no mapa** depois de escolher a região em **Editar perfil**. Ocultar o perfil desativa a participação; torná-lo público novamente não reativa essa opção. Você pode limpar a localização no editor. O navegador só oferece a localização do aparelho em HTTPS ou localhost.


## Biblioteca de arquivos

Em **Arquivos**, busque por nome, pasta, descrição ou tag, e use o filtro **Pasta** para restringir a lista. **Enviar arquivos** coloca até 10 itens na fila, com até 50 MB cada; nome de pasta, tags, descrição e regra de acesso são compartilhados pelo lote. A opção inicial é **Somente eu**. Se um item falhar, a janela mantém só os itens pendentes. Repetir um envio pela mesma janela não cria uma segunda cópia de um item cuja resposta se perdeu.

Combine **Tipo de arquivo**, **Acesso** e **Ordenar por** com a busca. O botão **Visualizar** abre fotos, vídeos, áudios e textos simples em formatos compatíveis, sem criar outra cópia no aparelho. Para organizar arquivos em lote, use **Selecionar arquivos → Selecionar visíveis** (até 50), confira se há seleções fora do filtro e revise os nomes em **Mover selecionados**. Mover ou renomear uma pasta não altera quem pode ver seus arquivos.


## Filtros do feed

Em **Feed**, alterne **Comunidade** e **Seguindo**. Comunidade mostra publicações disponíveis na rede, incluindo a circulação por repostagens. Seguindo mostra somente seus próprios posts e posts de contas que você segue, em ordem de publicação, sem incluir publicações de terceiros por causa de repostagens. Perfis privados de outras pessoas e conteúdos removidos não entram em nenhuma lista. Use **Carregar mais** para continuar sem reiniciar o feed.


## Denunciar publicações e vídeos

Use **Denunciar** em uma publicação ou o ícone de bandeira em um vídeo. Escolha o motivo e descreva o problema se necessário, sem colocar dados pessoais. O autor não recebe aviso sobre a denúncia. Só a moderação vê a fila, sem o nome de quem denunciou. Enviar não derruba o conteúdo sozinho: a equipe de moderação registra o motivo e decide se mantém ou remove a publicação.

## Piloto por convite

A opção é local à instância e não muda o cadastro de desenvolvimento. Com o piloto parado e usando os mesmos diretórios de dados do ambiente, rode na raiz:

```bash
npm run invite:pilot -- create --days 7
npm run invite:pilot -- list
npm run invite:pilot -- revoke --id ID_DO_CONVITE
```

O comando de criação imprime um código uma vez: envie-o em privado a uma pessoa. Cada código pode criar **uma conta**, tem validade de 1 a 30 dias e pode ser revogado antes de ser usado. A listagem mostra o identificador e o estado, não o código. Se perdeu o código, revogue o convite e crie outro. Uma falha no cadastro não gasta o convite.

Para iniciar com cadastro restrito, use o build de sempre e defina o modo no terminal que inicia o piloto:

```bash
PILOT_INVITE_ONLY=1 npm run start:pilot
```

No PowerShell:

```powershell
$env:PILOT_INVITE_ONLY = "1"
npm.cmd run start:pilot
```

Com `1`, novas contas precisam colar um código em **Criar uma conta**. Contas existentes continuam entrando normalmente. Sem a opção (ou com `0`), o cadastro do piloto fica aberto e não consome convites. Cartões de links que seus donos publicaram continuam acessíveis sem login para quem tiver o endereço. Convites não configuram HTTPS nem substituem proteção de acesso ao host.

## Privacidade do chat

Em **Configurações → Privacidade das mensagens**, escolha entre aceitar novas mensagens de **qualquer conta**, de **só quem você segue** ou de **ninguém**. Isso controla o que chega até você, não o que você pode enviar. Bloquear uma conta dentro da conversa impede novos envios nos **dois sentidos**, mantém o histórico e não envia aviso. Desbloqueie na própria conversa ou na lista de bloqueios em Configurações.

No chat, **⋯ Opções da conversa** reúne **Fixar conversa**, **Silenciar avisos** e **Bloquear mensagens**. Fixar e silenciar valem só na sua conta. Silenciar impede novos avisos na central, mas não impede a entrega nem altera o contador de mensagens não lidas.

## Links de download

Em **Arquivos**, use a seta de compartilhar de um arquivo público. Com perfil público, você pode criar um link de **1 hora**, **24 horas** ou **7 dias**. A pessoa com o link consegue baixar sem login se tiver acesso ao endereço do servidor. O endereço só aparece ao gerar; criar outro invalida o anterior. Arquivos privados ou de seguidores não têm link externo.

Você pode revogar o link quando quiser. Tornar o arquivo ou o perfil privado também cancela o link sem reativá-lo depois. Isso não recupera cópias já baixadas. Antes de recolocar uma restauração de backup na rede, verifique se há links antigos que precisam ser revogados. Em proxy reverso, não registre o código de `/api/shared-files/` nos logs de acesso.

## Editar uma publicação

Use **Editar** numa publicação sua para corrigir o texto ou a legenda. O link, a data original, os anexos, as curtidas e os comentários continuam iguais, e o app passa a mostrar **Editada**. Se o texto mudar em outra aba, o app bloqueia a gravação até você conferir a versão atual; o rascunho fica na janela de edição. Uma denúncia preserva um trecho da versão que foi denunciada para a moderação, respeitando a privacidade atual do perfil.

## Rascunho do feed

Em **Feed**, use **Salvar rascunho** para guardar o texto e o anexo escolhido sem publicar. Há um rascunho por conta; ele só aparece para você. Em outro dispositivo, entre na mesma conta e toque em **Retomar rascunho**. Publicar a versão retomada retira o rascunho da conta; publicar outro post sem retomá-lo não apaga o que estava guardado. Se o rascunho mudar em outra aba, o app protege a versão mais recente.

## Baixar meus dados

Em **Configurações → Seus dados**, o botão **Baixar meus dados** gera um JSON privado da conta. Inclui perfil (com e-mail e localização se preenchida), cartão de links, publicações, rascunho, mensagens enviadas, comentários feitos, curtidas, salvos, contas seguidas, bloqueios, conversas fixadas e silenciadas e a lista de arquivos próprios. Não inclui mensagens recebidas, conteúdo salvo de outros perfis, anexos, senhas, sessões nem links secretos de download. Os anexos continuam disponíveis para baixar em **Arquivos**. Guarde o JSON em local seguro: ele pode conter dados que não aparecem no perfil público. A exportação não apaga nada e não é um backup para importar uma conta.

## Primeiros passos

Na primeira semana da conta, o Feed mostra um convite para abrir o guia de perfil, descoberta de pessoas, primeira publicação e cartão de links. O guia não publica nada nem muda a privacidade da conta. **Ocultar guia** vale para essa conta neste navegador. Quem já ocultou ou tem uma conta mais antiga pode abrir de novo em **Configurações → Ajuda**.

## Preferências de notificação

Em **Notificações → Preferências** ou **Configurações**, escolha se quer receber avisos de curtidas, comentários, reposts, novos seguidores e mensagens. As preferências ficam na conta, valem nos outros dispositivos e afetam os próximos avisos da central, sem apagar os anteriores. Desligar o aviso de mensagens não bloqueia mensagens nem tira as conversas do chat. As preferências também entram na exportação da conta.

## Abrir uma notificação

Na central, **Ver publicação**, **Ver comentários**, **Abrir conversa** e **Ver perfil** levam ao destino do aviso e marcam apenas aquele item como lido. Também dá para tocar em **Marcar como lida** sem sair da lista. Se uma publicação foi removida ou deixou de estar disponível, o aviso não dá acesso ao conteúdo antigo.

## Publicação fixada no perfil

Em **Meu perfil → Minhas publicações**, use **Fixar no perfil** para deixar um post seu no topo. O perfil tem um destaque por vez; fixar outro troca o destaque anterior. Você pode desafixar sem excluir o post. A ordem no Feed e as permissões do perfil ou dos anexos não mudam. Se o post for removido ou excluído, o destaque acaba.

## Histórico do chat

Uma conversa abre com as 40 mensagens mais recentes. Use **Carregar mensagens anteriores** no topo para buscar outro trecho sem pular para o fim da conversa. As mensagens novas continuam chegando enquanto você lê o histórico, e uma reconexão recupera as que chegaram nesse intervalo. O histórico continua reservado aos participantes.

## Responder a uma mensagem

No chat, use **Responder** numa mensagem para abrir uma prévia no campo de envio. Ao enviar, a resposta leva um trecho da mensagem original junto, mesmo se ela estiver em uma página antiga do histórico. Use **Cancelar resposta** para retirar a referência sem apagar o texto que você já digitou. Só dá para citar mensagens da própria conversa, e as regras de bloqueio continuam valendo.

## Buscar no chat

Na conversa, use a lupa **Buscar na conversa**. A busca considera todo o histórico desse chat, ignora diferenças de acento e maiúsculas, e destaca o trecho encontrado. Você pode ler a mensagem inteira ou responder direto pelo resultado, mesmo quando a original não está na página atual. A busca não abre conversas de terceiros nem marca mensagens como lidas.

## Anexos em conversas

Use **Anexar arquivo** junto ao campo de mensagem e selecione um item dos seus arquivos. Dá para enviar só o anexo ou incluir uma mensagem. O acesso pelo chat é reservado às duas contas da conversa e não muda a visibilidade em **Arquivos**. O remetente pode usar **Retirar acesso ao anexo**; excluir o arquivo original também impede novos downloads. Nenhuma dessas ações apaga cópias já baixadas ou muda o acesso que o arquivo tenha fora desse chat.

### Arquivo direto do aparelho

No mesmo seletor do chat, use **Escolher arquivo do aparelho** para anexar um arquivo menor que 50 MB. Nada é enviado antes de tocar em **Enviar**. Ao enviar, o DataTree salva uma cópia privada em **Arquivos** e entrega o anexo à conversa na mesma operação. Se a conversa estiver bloqueada ou o envio for rejeitado, não sobra cópia no servidor.

### Anexos da conversa

Abra **Anexos** no cabeçalho do chat para achar os arquivos que vocês trocaram, inclusive os de páginas antigas. Combine nome, direção (**Enviados** e **Recebidos**) e tipo (**Somente imagens** ou **Somente áudios**). Fotos e áudios em formatos compatíveis com o navegador têm prévia de até 10 MiB; os demais continuam com a opção de baixar. A lista mostra só anexos ainda disponíveis nessa conversa, não os arquivos pessoais da outra conta.

## Link do perfil

Use **Compartilhar perfil → Copiar link** em um perfil público. O link leva a pessoa direto ao perfil depois de entrar no DataTree, desde que ela consiga acessar a mesma instância. Tornar o perfil privado impede que outras contas abram o link. O cartão de links continua sendo a opção pública para pessoas sem conta, quando publicado.

## Coleções em Salvos

Em **Salvos → Nova coleção**, crie uma coleção privada e use **Mover para coleção** em uma publicação já salva. O filtro **Ver coleção** mostra todos os salvos, apenas os itens sem coleção ou os itens da coleção escolhida. Cada salvo fica em uma coleção por vez. Use **Gerenciar coleção** para renomear ou excluir uma coleção; excluir não apaga nem deixa de salvar os posts que estavam nela.

### Buscar publicações salvas

Use **Buscar nos salvos** para encontrar texto da publicação ou o nome e @ de quem publicou. A busca ignora acentos e maiúsculas, respeita o filtro **Ver coleção** e só retorna publicações que continuam visíveis para você. O texto buscado não vai no endereço da página.

## Descrição de imagens nos posts

Ao anexar uma imagem no Feed, use **Descrição da imagem (opcional)** para contar o que aparece nela. Leitores de tela anunciam essa descrição como texto alternativo. Dá para preencher antes de publicar, guardar com o rascunho ou mudar depois em **Editar publicação**. Se a pessoa não tem acesso à imagem, também não recebe essa descrição.

## Seguidores e seguindo

No perfil, toque no número de **seguidores** ou **seguindo** para abrir a lista e entrar no perfil de alguém. Você pode alternar entre as duas listas no mesmo lugar. Perfis privados não aparecem para outras contas, então o total pode ser maior que a lista de nomes. As listas de um perfil privado só abrem para o titular da conta.

## Silenciar no Feed

Abra o perfil de outra pessoa e use **Silenciar no Feed**. Os posts dela somem das abas **Comunidade** e **Seguindo**, e os reposts dela deixam de trazer posts de terceiros de volta ao topo. A pessoa não é avisada. Isso não altera quem você segue, os salvos, as mensagens, as notificações ou o acesso ao perfil. Para desfazer, use o próprio perfil ou **Configurações → Perfis silenciados no Feed**.

## Respostas nos comentários

Abra os comentários de um post e use **Responder** em um comentário principal. A resposta fica abaixo dele, em um nível, e quem escreveu o comentário recebe um aviso se estiver com as notificações de comentários ligadas. **Cancelar resposta** volta ao comentário normal sem apagar o que você digitou.

### Editar um comentário

Use **Editar meu comentário** para corrigir um comentário ou uma resposta que você enviou. O item fica marcado como **Editado**, sem mover a conversa nem enviar outro aviso. Se o texto tiver sido alterado em outra aba, confira a versão atual antes de salvar.

### Ampliar fotos

Em um post com imagem, use **Ampliar imagem** para abrir uma visualização maior. **Ajustar à tela** cabe no aparelho; **Tamanho original** permite rolar a foto maior que a tela. A descrição para leitores de tela acompanha a imagem e o download continua usando o acesso autorizado ao anexo.

### Apagar um comentário

Use **Apagar meu comentário** e confirme. O texto deixa de ser mostrado e as respostas de outras pessoas ficam no lugar. Se houver respostas, aparece apenas **Comentário apagado** como referência, sem exibir o nome ou o texto original.

## Atualizar o Feed sem interromper a leitura

Enquanto o Feed está visível, o DataTree confere se mudou a publicação no topo da aba atual. O botão **Atualizar Feed** carrega as mudanças quando você quiser, sem apagar o texto que já começou a digitar. A conferência usa as mesmas regras de visibilidade de perfis, silenciados e abas do Feed.

### Voltar ao post que você estava escrevendo

Trocar de tela na mesma sessão não apaga o texto, o anexo ou a descrição da imagem que estão no compositor do Feed. Nada é enviado só por navegar. Para fechar o aplicativo, recarregar a página ou continuar em outro aparelho, use **Salvar rascunho**: o que ainda não foi salvo fica apenas na sessão atual.

### Rascunhos por conversa

Trocar de contato ou sair da tela de Mensagens não apaga o que você ainda não enviou. Cada conversa mantém na sessão atual seu texto, resposta selecionada e arquivo anexado. A lista indica **Rascunho**, sem mostrar o texto. Nada é enviado ou salvo no aparelho ao navegar; os rascunhos se perdem quando você fecha ou recarrega o DataTree.
