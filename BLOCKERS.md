# Dependências de validação

Cada linha descreve o que falta para operar o recurso fora do ambiente de teste. A classificação individual fica em [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md).

| Área | Evidência disponível | Dependência para operação ou validação |
|---|---|---|
| 109, 221 | Desafio de uso único com emissor de teste, escopo por chave e confirmação opcional de faixa etária em Chromium | Autoridade de identidade e política de comprovação de idade, revogação e supervisão. Sem verificador, a proteção depende da declaração. |
| 192, 193, 196, 199 | SMTPS verificado em loopback e navegador, verificador oficial Google com chaves efêmeras e certificados locais | Remetente e serviço SMTPS, cliente OAuth com origens verificadas e teste real de entrega e vínculo. |
| 170, 172, 178, 179, 184 | Navegação em Chromium com toque e testes automatizados de acessibilidade | Conferir vibração, barras do sistema, abertura e leitura com TalkBack em aparelho Android físico. |

| 214 | ClamAV 1.4.6 testado com assinatura local inofensiva, recusa se o verificador falhar | Binário ClamAV e base de assinaturas atualizada pelo operador. O piloto básico não garante varredura. |
| 39–41, 89, 90 | Sinalização, WebRTC e emissão de credenciais temporárias | Validar áudio, tela, NAT e interrupções entre redes físicas com TURN autorizado. |
| 43, 44, 76, 225–241 | Qwen para texto e ilustrações geométricas, Whisper em inglês para áudio e legendas no Chromium, consentimento e isolamento | Avaliação de qualidade e privacidade, modelos de áudio em português e provedor dedicado de imagens e configuração operacional. As sugestões e a seleção de intenção do modelo pequeno variam conforme a formulação. Sem credenciais de produção. |
| 118–137 | Leaflet, posição aproximada e controles locais | Testes em GPS físico e provedor de blocos cartográficos adequado ao volume e à atribuição. |
| 161, 255–259 | SQLite, exportação PostgreSQL, Redis local, réplica S3 e cache de borda testáveis isoladamente | Validar recuperação externa, infraestrutura de produção e revogação. O servidor ainda requer SQLite e uma réplica de aplicação por volume. |
| 270, 272–274 | CI Android gerou APK e AAB debug, transporte FCM testado localmente com falhas e revogação | Configuração FCM, domínio HTTPS, App Links, assinatura de distribuição e dispositivo físico de baixa memória. Não há SDK 36 local. |
| 276–278, 287, 297–299 | Planos e passes de canal testados com respostas controladas, loja local | Governança comercial, faturamento e provedor de pagamentos em sandbox. Sem transações reais. |
| Lançamento | PR em revisão | Revisões independente de segurança, acessibilidade, retenção e LGPD, autorização e infraestrutura operacional. Não foi feita publicação. |

Os bloqueios externos não impedem o piloto local. As limitações técnicas internas estão em [KNOWN_ISSUES.md](KNOWN_ISSUES.md). Não há base de tráfego, região de implantação, preço de provedores ou volume de mídia suficiente para calcular custo operacional.

## Verificações recentes

A instalação dos pacotes opcionais de mídia na imagem Docker completa esgotou o armazenamento temporário do executor. A variante com `MEDIA_TOOLS=0` foi construída e inicializada em ambiente isolado, com resposta 200 na rota de prontidão. A conversão de vídeo, OCR e PDF podem ser testados separadamente no host. O checkout opcional de planos e armazenamento foi verificado com respostas controladas, sem comunicação com o Stripe. O teste de CPU limitada no Chromium complementa a validação em hardware, ainda pendente.

Durante a retomada, o limite de execução de um agente auxiliar e reinícios do ambiente interromperam verificações em andamento. As alterações persistiram na branch. Os testes interrompidos foram reiniciados localmente. Os ensaios de câmera usam arquivos ou dispositivos virtuais. A comprovação de captura física, consumo e permissões do fabricante depende do aparelho.

O limite temporário de aprovação para envio ao GitHub foi resolvido na retomada da sessão. Na execução Android 51180951427 a emulação por software iniciou o sistema, mas a etapa expirou durante a instalação. O ajuste de prazo e o teste em hardware exigem confirmação independente.

A execução 51184399785 superou a etapa de instalação, mas o processo de instrumentação Android encerrou antes de informar o resultado. A nova verificação separa a abertura pela Activity da execução do AndroidJUnitRunner. É necessário confirmar ambas.

Na [execução 51381933120](https://github.com/Adlanboy/DataTree/actions/runs/51381933120), o emulador Android 35 sem KVM instalou os dois APKs. A primeira abertura falhou com encerramento nativo e SIGTRAP antes da instrumentação. O log também registra DeadSystemException. A causa exata permanece incerta. O teste agora prefere a imagem AOSP disponível no SDK e usa renderização OpenGL por software, com resolução menor e a mesma largura lógica.

A [execução 51491530096](https://github.com/Adlanboy/DataTree/actions/runs/51491530096) reproduziu a queda no WebView 124 da imagem AOSP por software. A pilha indica a biblioteca nativa de renderização. O script passou a solicitar o conjunto de instruções disponível no emulador por software e detectar o encerramento antes de esperar o prazo completo.

Em [7809606](https://github.com/Adlanboy/DataTree/actions/runs/51493989363), o Android 35 inicializou em 276 segundos. O aplicativo abriu e recebeu foco, e a instrumentação encerrou com ANR. O script agora solicita ao Android a pré-compilação local dos dois APKs de teste quando não há aceleração de CPU. O prazo e as verificações do teste permanecem os mesmos.
