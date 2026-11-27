# DataTree 2.0 — pacote completo

Aplicação full-stack com React + Vite, Node.js + Express e SQLite. Este pacote é independente: contém frontend, backend, assets e instruções; não depende de arquivos de uma versão anterior.

## Funcionalidades incluídas
- Cadastro e login com autenticação JWT.
- Feed, publicações, curtidas e comentários.
- Busca e visualização de perfis públicos, seguir/deixar de seguir.
- Conversas privadas e envio de mensagens.
- Notificações de interações, com atualização periódica.
- Upload e compartilhamento de arquivos com visibilidade.
- Mapa com usuários que optaram por aparecer nele.
- Títulos de acesso: `dev`, `staff` e `usuário`, separados da profissão do perfil.
- Moderação com suspensões por dias, banimentos, remoção de publicações e histórico de ações.
- Aba **Vídeos** com publicação, player vertical, gestos, navegação por teclado/mouse, curtidas, comentários, compartilhamento e repostagens.

## Títulos e moderação

Toda conta cadastrada recebe o título `usuário` (identificado como `usuario` na API). Ela pode usar a rede, publicar e interagir respeitando a privacidade dos perfis e arquivos.

`staff` pode suspender usuários comuns por 1 a 365 dias, restaurar esse acesso e derrubar suas publicações. `dev` também pode banir, remover banimentos e dar ou retirar o título `staff`. Staff não pode moderar outros membros da equipe; contas dev são protegidas contra essas ações. Cada ação exige um motivo e fica no histórico da aba **Moderação**.

Banimentos e suspensões bloqueiam login e acesso à aplicação, inclusive com sessões que já estavam abertas. Suspensões expiram automaticamente. As permissões são consultadas no banco a cada requisição; editar a profissão não altera o título. Publicações derrubadas deixam de aparecer no feed, vídeos, perfis e links diretos.

Para criar uma conta dev em outra instalação, execute localmente no servidor:

```bash
npm --prefix server run create-dev -- --email seu-email@exemplo.com --username dev --name Dev
```

O comando cria uma senha aleatória e a mostra uma única vez. Guarde-a. Não há senha padrão de administrador nem cadastro público de dev; o comando recusa emails e nomes de usuário existentes sem alterar essas contas. O banco existente é atualizado automaticamente ao iniciar, preservando os perfis e separando seus títulos da profissão.

## Vídeos

Abra **Vídeos → Publicar vídeo**, selecione o arquivo (até 50 MB), a legenda e a visibilidade. Também é possível anexar um vídeo dos seus arquivos a uma publicação do feed. Apenas arquivos de vídeo vinculados a publicações aparecem na aba; arquivos apenas enviados à biblioteca não aparecem ali.

Deslize verticalmente, use a roda do mouse sobre o player, os botões Anterior/Próximo ou as setas do teclado com a área de navegação focada. O player começa sem som para permitir reprodução automática; ative o áudio nos controles. A lista carrega mais vídeos conforme você avança e respeita perfis privados e arquivos exclusivos para seguidores. O navegador precisa suportar o formato enviado (prefira MP4 ou WebM); não há conversão de formatos no servidor. O vídeo atual é baixado com autenticação antes de tocar, sem expor o token em links.

Curtidas, comentários e repostagens são salvos no banco e compartilhados com o feed. Repostar destaca a publicação original novamente no feed; clicar de novo desfaz a repostagem. Compartilhar abre o compartilhamento do dispositivo quando disponível, com cópia do link como alternativa.

## Início rápido
Leia `COMECE-AQUI.txt` para o passo a passo completo. Resumo:

Terminal 1:
```bash
cd server
npm install
npm run dev
```

Terminal 2:
```bash
cd client
npm install
npm run dev
```

Acesse `http://localhost:5173`. A API fica em `http://localhost:3001` e o teste de saúde é `http://localhost:3001/api/health`.

## Correções e verificações
- Mensagens abrem sem erro e descartam respostas de conversas anteriores. Envios pendentes preservam novos rascunhos.
- Perfis privados protegem publicações e comentários, inclusive por acesso direto. Anexos só expõem metadados a quem tem permissão.
- Cadastro, perfil, publicações, comentários, mensagens e arquivos validam os dados e retornam erros JSON apropriados.
- Coordenadas podem ser apagadas e só são divulgadas com a localização pública ativa. O mapa posiciona usuários pelas coordenadas.
- Perfis carregam suas próprias publicações, independentemente dos 50 itens recentes do feed.
- Edição de arquivos apresenta falhas; uploads preservam nomes em UTF-8. Excluir arquivos limpa referências e publicações que ficariam vazias.
- Contadores de comentários e de pessoas seguidas acompanham as ações. Respostas antigas não sobrescrevem comentários, arquivos, conversas ou notificações mais recentes.
- Compartilhamento gera links para publicações; a exclusão de publicações próprias e a saída da conta pelo celular funcionam.
- Sessões expiradas voltam ao login. Falhas temporárias do servidor permitem tentar novamente sem apagar a sessão.

Instale as dependências com `npm ci` dentro de `server` e `client`. Na raiz, execute:

```bash
npm test
```

Esse comando executa testes da API com SQLite e uploads temporários, testes da interface e a compilação de produção. Também é possível executar `npm test` separadamente em cada pasta.

## Configuração local

As opções do servidor estão em `server/.env.example`; o arquivo `server/.env` é lido mesmo ao iniciar pela raiz. Sem `JWT_SECRET`, uma chave aleatória persistente é criada em `server/data/.jwt-secret`. Instalações que usavam a antiga chave padrão precisarão fazer login novamente após a atualização.

Banco, uploads, chave local e dependências são ignorados pelo Git. Preserve `server/data` e `server/uploads` ao atualizar uma instalação existente. As variáveis opcionais `DATA_DIR` e `UPLOAD_DIR` permitem usar outras pastas.

## Contas de demonstração
- Ana: `ana@datatree.local` — `123456`
- Lucas: `lucas@datatree.local` — `123456`

As contas são criadas automaticamente apenas quando o banco SQLite ainda não possui usuários.
