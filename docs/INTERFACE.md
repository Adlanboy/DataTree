# Interface DataTree

## Idioma

O seletor em Entrar e em Configurações → Aparência alterna entre português do Brasil e inglês sem recarregar a página ou perder o formulário atual. A preferência `datatree_language` pertence ao navegador. Outras abas da mesma origem recebem a atualização. Quando o armazenamento está indisponível, a troca vale para a página atual.

`client/src/Locale.jsx` fornece `useLanguage()`, `t`, `locale` e o seletor. O catálogo inglês está em `client/src/english.js`. A chave original em português é usada como fallback. Apenas textos conhecidos da interface podem passar por `t`. Preserve o conteúdo de pessoas, mensagens, nomes e anexos no idioma de origem.

O requisito **190** está em desenvolvimento. Entrar, cadastro, guia inicial, navegação, busca, aparência, notificações, edição e compartilhamento de perfil, rede de seguidores, cartões, ROOT AI e controles frequentes do feed, chamadas, captura, figurinhas, anexos, denúncias e agendamentos do chat têm cobertura em inglês. As telas especializadas, mensagens da API, partes do editor e alguns diálogos ainda usam português. Há atualização do atributo `lang` para leitores de tela e formatação de datas conforme o idioma.

## Gestos e acesso sem toque

- **173.** Deslize um dedo pelo menos 50 pixels na barra inferior para avançar (esquerda) ou voltar (direita) entre as abas visíveis. O atalho personalizado participa da ordem. O gesto fica desativado com Mais aberto. Toques, teclado e ampliação com dois dedos continuam disponíveis.
- **174.** No topo do feed, de Arquivos ou de Notificações, arraste um dedo para baixo e solte após aparecer o aviso. O limite de disparo é de 84 pixels CSS. A operação recarrega os dados do módulo. O editor do feed permanece montado. O gesto não é acionado sobre campos de edição, botões, outros controles, listas horizontais e diálogos. Múltiplos toques, perda de conexão e arrastes laterais cancelam a ação. O botão Atualizar Feed segue disponível.
- **187.** Mantenha pressionada por 550 ms uma área livre da publicação, clique com o botão direito ou use Shift + F10 ao focar o artigo. O diálogo reúne perfil, salvar, compartilhar, editar ou denunciar conforme o autor. As ações reutilizam os controles e as permissões já existentes. Escape, Voltar no aplicativo e o botão Fechar dispensam o painel. Um movimento superior a 10 pixels cancela o toque demorado. O player vertical mantém seus gestos próprios.

`client/src/Gestures.jsx` contém os componentes e a limpeza de ouvintes. `client/src/interaction.css` usa as variáveis de cor do sistema e respeita a preferência por movimento reduzido.

## Verificação

Em `client`, execute `node --loader ./src/test/jsx-loader.js --test src/test/interaction.test.jsx src/test/ui.test.jsx`. Os três testes de interação cobrem troca e restauração de idioma, preservação de dados digitados, requisição de atualização, cancelamento, abertura e fechamento do menu e acionamento de Salvos. A suíte anterior passou em 112 testes no mesmo ambiente. As verificações de interface usam JSDOM com requisições controladas. A autorização e persistência de Salvos e do feed são verificadas na suíte HTTP do servidor. A experiência de toque nativa ainda requer validação em aparelhos Android físicos.

## Idiomas em módulos carregados sob demanda

Os catálogos `space-english.js` e `media-english.js` complementam a navegação em espaços, transmissões, catálogo, biblioteca, prévias de documentos, envios e vídeo. A troca mantém o rascunho do espaço e preserva nomes de arquivos. `module-language.test.jsx` verifica inclusive nomes iguais aos de botões traduzíveis. Diálogos de revisão de texto e parte das respostas especializadas ainda exigem tradução.

O catálogo principal também cobre a ajuda de acesso, recuperação por email, segundo fator, passkeys, sessões, perfil profissional, solicitações de seguidores, declarações de idade, visibilidade no mapa e privacidade do chat. Os campos de perfil, nomes de conta, mensagens de erro vindas do servidor e textos de recursos continuam na forma original. Para excluir uma conta, a palavra exigida pela API é sempre `EXCLUIR`, inclusive quando o restante da instrução está em inglês.

Em `client`, execute `node --loader ./src/test/jsx-loader.js src/test/module-language.test.jsx`. Os testes verificam a mudança de idioma com um código de recuperação já preenchido, a preservação das restrições de menores e do texto de confirmação de exclusão. O teste do botão Google usa um substituto local do SDK e verifica que alternar o idioma mantém uma única inicialização. A integração com o provedor real depende da configuração OAuth.

Ao trocar o tema, as cores do texto e do fundo mudam juntas para manter o contraste. A transformação de botões ainda pode ser animada. O teste de câmera espera um quadro com dimensões válidas antes de permitir fotografar.

## Acessibilidade das áreas principais

Com as dependências instaladas e o Chromium disponível, execute `npm run build` e `npm --prefix client run e2e -- navigation.spec.js` na raiz. O piloto usa dados descartáveis. O teste cria uma publicação, envia um arquivo de texto, abre Minhas notas e cria um grupo privado. Em cada mudança de página por teclado, verifica o foco no título ou no conteúdo e a largura da página.

O Chromium percorreu Feed, Mensagens, Arquivos, Espaços, Mapa e Meu perfil a 360 × 780 pixels CSS nos temas claro, escuro e AMOLED. O axe-core verificou as regras automatizáveis marcadas WCAG 2.0 e 2.1 nos níveis A e AA. Foram corrigidos o contraste do texto secundário, os nomes dos contadores de rede e a leitura das ações de curtir e comentar. A contagem de curtidas também é exposta como descrição acessível.

Esses testes cobrem 18 combinações de tela e tema. Ainda é preciso avaliar a leitura com TalkBack e leitores de desktop, a ordem de navegação por gestos, a ampliação de fontes e a compreensão das indicações sonoras com usuários reais.

## Instalação e carregamento

O service worker guarda uma lista fixa de sete recursos públicos, incluindo manifesto, ícones e leitor offline. Os downloads privados para uso offline são voluntários e cifrados em armazenamento separado. A instalação depende das opções do navegador. Espaços e ROOT AI carregam sob demanda. Se o navegador perder um pacote de código, as outras áreas permanecem acessíveis. Salve rascunhos antes de usar Recarregar o DataTree.

Os controles da região e os detalhes de vaga e evento usam o idioma escolhido. Nomes de comunidades, cidades e anúncios são reproduzidos como escritos. A data usa o formato da localidade selecionada. A tradução do restante da plataforma permanece parcial.

Com redução de movimento, os botões preservam a escala e os indicadores de espera e painéis ficam estáticos. O carregamento informa ao leitor de tela quando a espera supera três segundos. O aviso desaparece quando o conteúdo chega.

## Navegação com leitor de tela

Os títulos das abas usam apenas o nome da seção e a marca. A área de conteúdo tem nome acessível mesmo enquanto um módulo carrega. A tecla Tab permite pular ao conteúdo e o teclado move o foco ao destino ao trocar de seção. Os avisos usam uma região persistente.

No chat, percorra **Histórico da conversa** para ouvir o autor e o conteúdo de cada mensagem. O aviso automático de chegada diz somente “Nova mensagem nesta conversa.” Ele respeita **Silenciar avisos**. A abertura inicial, a busca de mensagens antigas e os próprios envios não disparam o aviso. Verifique ainda o comportamento de fala, gestos e foco em TalkBack antes da distribuição.
