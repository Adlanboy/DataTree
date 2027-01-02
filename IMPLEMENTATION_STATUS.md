# Controle de implementação

Base 86538dc com atualização do piloto bd4dce1 · branch codex/datatree-integracao. Inclui os recursos herdados do piloto. Em desenvolvimento inclui entregas parciais. Implementada indica código disponível com validação incompleta. Validada exige evidência de teste no escopo indicado no relatório. Evidências em [TEST_REPORT.md](TEST_REPORT.md) e dependências externas em [BLOCKERS.md](BLOCKERS.md). A janela OpenPGP bloqueia após cinco minutos sem interação e descarta o rascunho local. O item 42 permite alterar a frase local da chave OpenPGP, exportar a cópia pelo seletor Android e carregar o painel sob demanda. Também grava e reproduz WAV PCM curto, captura fotos, recodifica JPEG e PNG e aceita validade assinada para texto e anexo na conversa direta. Revalida o acesso antes de exibir o texto e fecha a leitura quando a remoção é sincronizada. No item 85 o player registra a transição para a janela flutuante antes da primeira interação e pausa ao sair com a página oculta. O item 119 descarta coordenadas inválidas, canceladas ou recebidas após 30 segundos. O Chromium confirmou que só a região arredondada da consulta vigente chega à API. Falta conferir o sensor físico. O item 161 inclui downloads integrais opcionais e parciais sem materializar o original, reprodução por intervalos verificados e fila S3 em lotes com prioridade para remoções e retomada da restauração no último bloco íntegro. Ao restaurar o piloto, a cópia isolada exige nova autorização e usa objetos separados. O ensaio fecha as conexões SQLite antes de remover a pasta temporária. Ainda requer disco local. Os itens 178 e 179 têm testes da árvore de acessibilidade no Chromium, inclusive nos diálogos do perfil em 320 px, com TalkBack pendente. O item 170 permite testar ou desativar a vibração no aparelho e respeita a redução de movimento. O item 190 trata mudanças de idioma durante o acesso, a retomada de sessão e a edição do perfil. Também inclui os eventos de segurança e avisos da recuperação, do segundo fator e da ROOT AI. Ele verifica textos estáticos nos catálogos por módulo e traduz falhas locais de WebRTC e o compartilhamento nativo. Inclui avisos de vídeo, biblioteca, versões, propostas e envio de arquivos, avisos de câmera, figurinhas, anexos e leitura protegida, selos e confirmações no perfil e no cartão, feed, rascunhos, enquetes, comentários, coleções, moderação, avisos de notificação, prévias de conversa, preferências, biblioteca, versões e compartilhamento, mapa interativo com prazo fixo de consulta, perfis, cartões, painel OpenPGP, histórico, captura, chamadas, anexos, denúncias, agenda e busca do chat e controles da ROOT AI em inglês. A API negocia 355 avisos de erro fixos e modelos de validação de campos. O item 196 usa o verificador oficial com assinaturas locais nos testes e requer homologação OAuth externa. O item 217 cobre os motivos das punições e o histórico de decisões administrativas. Também abrange a cifra dos currículos e interesses, dos cartões de perfil, do histórico de mensagens diretas, de conversas, tarefas, enquetes e posts de assinantes nos espaços, da fila agendada, de filtros do feed, nomes de coleções, índices, recursos e denúncias, a rotação de campos com conversão de cópias antigas e as cópias cifradas opcionais. Outros dados em repouso ainda exigem proteção. O item 221 mantém o perfil privado, exige vínculo mútuo e aprovação de cada conta protegida no chat, no conteúdo para amigos, nos convites de colaboração e de espaços, nas atribuições de tarefas e transferências de propriedade, nos avisos de mensagem, inclusive ao paginar e marcar como lido, nos compartilhamentos diretos e por pasta da biblioteca e em avisos sociais e oculta a cidade e os lugares marcados nas publicações. Impede informar cidade e divulgar vagas ou eventos em espaços públicos para contas protegidas. Aceita declaração ou confirmação opcional por provedor assinado. O item 109 foi exercitado com emissor de teste e depende de uma autoridade externa para validação real. O item 238 foi validado para ilustrações geométricas via modelo local. O item 255 inclui homologação no PostgreSQL 17 com lotes, conferência de conteúdo e contagens, índices, conferência separada em modo somente leitura de chaves, referências, índices e valores padrão literais, preservação do último identificador autoincrementado após exclusão, geração concorrente de identidades, restrições contra texto em aberto e reversão de transações. O item 270 passou em testes locais de autorização e novas tentativas, com entrega real FCM pendente. O item 272 cancela a leitura de downloads Android mesmo sem resposta do fluxo e evita abrir o seletor após cancelamento. O item 274 inclui ensaio instrumentado de abertura offline e recriação da Activity em emulador. O Android 35 iniciou por software e instalou os dois APKs. Com o perfil de CPU atualizado, o Android 35 abriu a Activity principal e confirmou o foco. A segunda abertura durante a instrumentação foi encerrada por falta de resposta. A instrumentação e o teste em hardware exigem validação. O item 273 inclui verificação de compatibilidade da CLI, cache Gradle e espera limitada se o Maven Central devolver HTTP 429. Nos itens 297 e 298 há painel privado de assinaturas ativas, pedidos de teste pendentes do titular, cancelamento confirmado no painel com validação de preço e prazo, totais por canal e checkout opcional de teste, sem renovação ou repasse.

Os itens 261–263 mantêm a regressão de carga, interface e segurança. A seleção por arquivos alterados está descrita no [README](README.md#testar-e-gerar-pacotes).

pendente 0 · em desenvolvimento 8 · implementada 13 · validada 276 · bloqueada 3

|ID|Módulo|Requisito|Estado|
|---:|:---:|---|---|
|1|A|Gravar áudio|validada|
|2|A|Ondas sonoras|validada|
|3|A|Velocidades de áudio|validada|
|4|A|Pausa da gravação|validada|
|5|A|Revisão do áudio|validada|
|6|A|Cancelar gravação|validada|
|7|A|Câmera no chat|validada|
|8|A|Galeria|validada|
|9|A|Foto única|validada|
|10|A|Vídeo único|validada|
|11|A|Áudio único|validada|
|12|A|Documentos|validada|
|13|A|Biblioteca no chat|validada|
|14|A|Respostas|validada|
|15|A|Encaminhar|validada|
|16|A|Editar mensagem|validada|
|17|A|Excluir para todos|validada|
|18|A|Excluir para mim|validada|
|19|A|Reações|validada|
|20|A|Fixar mensagem|validada|
|21|A|Favoritos de mensagens|validada|
|22|A|Busca na conversa|validada|
|23|A|Digitando|validada|
|24|A|Gravando|validada|
|25|A|Online e visto por último|validada|
|26|A|Confirmações|validada|
|27|A|Tempo real|validada|
|28|A|Figurinhas|validada|
|29|A|GIF|validada|
|30|A|Localização no chat|validada|
|31|A|Arquivar|validada|
|32|A|Silenciar|validada|
|33|A|Fixar conversa|validada|
|34|A|Mensagens temporárias|validada|
|35|A|Chat próprio|validada|
|36|A|Agendar mensagem|validada|
|37|A|Grupos|validada|
|38|A|Enquetes em grupos|validada|
|39|A|Voz|validada|
|40|A|Videochamada|validada|
|41|A|Compartilhar tela|validada|
|42|A|Criptografia ponta a ponta|em desenvolvimento|
|43|A|Transcrever|validada|
|44|A|Traduzir mensagens|validada|
|45|A|Papel de parede|validada|
|46|B|Carrossel|validada|
|47|B|Editar post|validada|
|48|B|Hashtags|validada|
|49|B|Menções|validada|
|50|B|Stories|validada|
|51|B|Destaques|validada|
|52|B|Melhores amigos|validada|
|53|B|Posts para amigos|validada|
|54|B|Coleções|validada|
|55|B|Enquetes públicas|validada|
|56|B|Agendar publicação|validada|
|57|B|Rascunho automático|validada|
|58|B|Respostas|validada|
|59|B|Curtir comentário|validada|
|60|B|Fixar comentário|validada|
|61|B|Imagens e GIF nos comentários|validada|
|62|B|Repost com comentário|validada|
|63|B|Ordem cronológica|validada|
|64|B|Interesses|validada|
|65|B|Seguindo|validada|
|66|B|Tendências|validada|
|67|B|Ocultar posts|validada|
|68|B|Conteúdo sensível|validada|
|69|B|Coautoria|validada|
|70|B|Alcance|validada|
|71|B|Texto alternativo|validada|
|72|B|Histórico de posts|validada|
|73|C|Streaming progressivo|validada|
|74|C|Compressão de vídeo|validada|
|75|C|Qualidade|validada|
|76|C|Legendas automáticas|validada|
|77|C|Legendas próprias|validada|
|78|C|Editor|validada|
|79|C|Cortar e juntar|validada|
|80|C|Capa|validada|
|81|C|Velocidade|validada|
|82|C|Economizar dados|validada|
|83|C|Histórico|validada|
|84|C|Retomar|validada|
|85|C|Picture-in-picture|validada|
|86|C|Playlists|validada|
|87|C|Visualizações|validada|
|88|C|Recomendação|validada|
|89|C|Ao vivo|validada|
|90|C|Chat ao vivo|validada|
|91|C|Pré-carregamento|validada|
|92|D|Foto de perfil|validada|
|93|D|Capa de perfil|validada|
|94|D|Avatar animado|validada|
|95|D|Links|validada|
|96|D|Reordenar|validada|
|97|D|Ícones de links|validada|
|98|D|Cliques|validada|
|99|D|QR|validada|
|100|D|Cartão digital|validada|
|101|D|Empresa|validada|
|102|D|Criador|validada|
|103|D|Organização|validada|
|104|D|Portfólio|validada|
|105|D|Formação|validada|
|106|D|Experiência|validada|
|107|D|Competências|validada|
|108|D|Conquistas|validada|
|109|D|Verificar identidade|bloqueada|
|110|D|Solicitações de seguimento|validada|
|111|D|Amizade|validada|
|112|D|Post fixado|validada|
|113|D|Temas de perfil|validada|
|114|D|Status|validada|
|115|D|Alternar contas|validada|
|116|D|Página pública|validada|
|117|D|URL personalizada|validada|
|118|E|Cartografia|validada|
|119|E|GPS|implementada|
|120|E|Zoom e pan|validada|
|121|E|Avatares|validada|
|122|E|Distância|validada|
|123|E|Profissão|validada|
|124|E|Interesses|validada|
|125|E|Estabelecimentos|validada|
|126|E|Eventos próximos|validada|
|127|E|Comunidades|validada|
|128|E|Agrupar marcadores|validada|
|129|E|Localização aproximada|validada|
|130|E|Invisível|validada|
|131|E|Só amigos|validada|
|132|E|Localização temporária|validada|
|133|E|Conexões locais|validada|
|134|E|Lugares em posts|validada|
|135|E|Página de evento|validada|
|136|E|Cidade ou região|validada|
|137|E|Horários|validada|
|138|F|Pastas hierárquicas|validada|
|139|F|Upload simultâneo|validada|
|140|F|Arrastar e soltar|validada|
|141|F|Progresso|validada|
|142|F|Pausar e retomar uploads|validada|
|143|F|Renomear pastas|validada|
|144|F|Mover e copiar|validada|
|145|F|Favoritos|validada|
|146|F|Lixeira|validada|
|147|F|PDF|validada|
|148|F|Office|validada|
|149|F|Áudio|validada|
|150|F|Miniaturas|validada|
|151|F|Compartilhar com pessoas|validada|
|152|F|Senha no link|validada|
|153|F|Expiração|validada|
|154|F|Leitura e edição|validada|
|155|F|Pastas compartilhadas|validada|
|156|F|Versões|validada|
|157|F|Pesquisa em documentos|validada|
|158|F|Digitalizar|validada|
|159|F|OCR|validada|
|160|F|Sincronização|validada|
|161|F|Nuvem escalável|em desenvolvimento|
|162|F|Consumo|validada|
|163|F|Duplicados|validada|
|164|F|Compactar|validada|
|165|F|Backup automático|validada|
|166|F|Offline|validada|
|167|G|Ícones|validada|
|168|G|Transições|validada|
|169|G|Microanimações|validada|
|170|G|Háptica|implementada|
|171|G|Skeleton|validada|
|172|G|Barra Android|implementada|
|173|G|Gestos|validada|
|174|G|Puxar para atualizar|validada|
|175|G|AMOLED|validada|
|176|G|Tema automático|validada|
|177|G|Fonte|validada|
|178|G|Acessibilidade|implementada|
|179|G|Leitores de tela|implementada|
|180|G|Atalhos|validada|
|181|G|Tablets|validada|
|182|G|Desktop compacto|validada|
|183|G|Tutorial|validada|
|184|G|Splash|implementada|
|185|G|Perda de conexão|validada|
|186|G|Recuperar sessão|validada|
|187|G|Toque prolongado|validada|
|188|G|Busca global|validada|
|189|G|Buscas recentes|validada|
|190|G|Internacionalização|em desenvolvimento|
|191|G|Personalizar navegação|validada|
|192|H|Verificar email|validada|
|193|H|Recuperar senha|validada|
|194|H|Dois fatores|validada|
|195|H|Passkeys|validada|
|196|H|Google|implementada|
|197|H|Dispositivos|validada|
|198|H|Encerrar sessões|validada|
|199|H|Alertas de acesso|validada|
|200|H|Bloquear|validada|
|201|H|Restringir|validada|
|202|H|Permissão de mensagens|validada|
|203|H|Pedidos de mensagem|validada|
|204|H|Recibos de leitura|validada|
|205|H|Denunciar perfil|validada|
|206|H|Denunciar mensagem|validada|
|207|H|Denunciar publicação|validada|
|208|H|Fila Staff|validada|
|209|H|Recursos|validada|
|210|H|Filtro de palavras|validada|
|211|H|Antispam|validada|
|212|H|Taxa de requisições|validada|
|213|H|Tentativas de login|validada|
|214|H|Antimalware|validada|
|215|H|Validar conteúdo|validada|
|216|H|Remover metadados|validada|
|217|H|Criptografia de dados|em desenvolvimento|
|218|H|Histórico de conta|validada|
|219|H|Exportar dados|validada|
|220|H|Excluir conta|validada|
|221|H|Proteção de menores|em desenvolvimento|
|222|H|Permissões administrativas|validada|
|223|H|Revogar tokens|validada|
|224|H|Sem demos em produção|validada|
|225|I|ROOT AI|validada|
|226|I|Busca em arquivos|validada|
|227|I|Resumir documentos|validada|
|228|I|Resumir conversas|validada|
|229|I|Sugerir respostas|validada|
|230|I|Ortografia|validada|
|231|I|Tradução|validada|
|232|I|Legendas|validada|
|233|I|Organizar arquivos|validada|
|234|I|Conexões profissionais|validada|
|235|I|Pesquisa natural|validada|
|236|I|Spam|validada|
|237|I|Moderação assistida|validada|
|238|I|Gerar imagens|validada|
|239|I|Perfil profissional|validada|
|240|I|Atendimento empresarial|validada|
|241|I|Busca semântica de posts|validada|
|242|J|Componentes React|validada|
|243|J|Rotas e serviços|validada|
|244|J|WebSockets|validada|
|245|J|Paginação de mensagens|validada|
|246|J|Migrações|validada|
|247|J|HTTPS|validada|
|248|J|GitHub Actions|validada|
|249|J|Desenvolvimento e produção|validada|
|250|J|Homologação|validada|
|251|J|Logs|validada|
|252|J|Monitorar erros|validada|
|253|J|OpenAPI|validada|
|254|J|TypeScript|validada|
|255|J|PostgreSQL|em desenvolvimento|
|256|J|Redis|validada|
|257|J|S3|validada|
|258|J|CDN|validada|
|259|J|Filas|validada|
|260|J|Docker|validada|
|261|J|Carga|validada|
|262|J|Ponta a ponta|validada|
|263|J|Segurança automatizada|validada|
|264|J|Backup e restauração|validada|
|265|J|Cache|validada|
|266|J|Compressão|validada|
|267|J|Lazy loading|validada|
|268|J|Disponibilidade|validada|
|269|J|Feature flags|validada|
|270|J|Push|bloqueada|
|271|J|PWA|validada|
|272|J|Android|implementada|
|273|J|Pipeline Android|validada|
|274|J|Baixo desempenho|bloqueada|
|275|K|Gratuito|validada|
|276|K|Plus|implementada|
|277|K|Empresarial|implementada|
|278|K|Armazenamento adicional|implementada|
|279|K|Estatísticas|validada|
|280|K|Comunidades|validada|
|281|K|Canais|validada|
|282|K|Eventos|validada|
|283|K|Empregos|validada|
|284|K|Profissionais próximos|validada|
|285|K|Avaliações|validada|
|286|K|Catálogo|validada|
|287|K|Marketplace|implementada|
|288|K|Equipes|validada|
|289|K|Colaboração|validada|
|290|K|Tarefas|validada|
|291|K|Calendário|validada|
|292|K|GitHub|validada|
|293|K|API pública|validada|
|294|K|Serviços externos|validada|
|295|K|Indicações|validada|
|296|K|Programa de criadores|validada|
|297|K|Monetização|em desenvolvimento|
|298|K|Assinaturas|em desenvolvimento|
|299|K|Lojas|implementada|
|300|K|Extensões|validada|
