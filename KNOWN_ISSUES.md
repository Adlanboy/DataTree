# Limitações conhecidas

- Em runners Android sem KVM, a execução TCG permanece inconclusiva: os runs [51495367262](https://github.com/Adlanboy/DataTree/actions/runs/51495367262) e [51810632115](https://github.com/Adlanboy/DataTree/actions/runs/51810632115) falharam antes da instrumentação com `SIGTRAP` em `libwebviewchromium.so`. Com KVM habilitado, o run [52114744386](https://github.com/Adlanboy/DataTree/actions/runs/52114744386) passou a abertura offline e recriação no Android 35. O run mais recente [52304460567](https://github.com/Adlanboy/DataTree/actions/runs/52304460567) também passou. Isso valida apenas o emulador acelerado e os cenários executados; aparelhos físicos, outras versões e TalkBack continuam pendentes. Consulte [TEST_REPORT.md](TEST_REPORT.md).

- A proteção OpenPGP é optativa para texto e anexos TXT, PNG, JPEG e WAV PCM de 16 bits de até 256 KiB no painel de conversa direta e exige conferência de chaves. Anexos comuns, grupos e mensagens fora do painel não têm essa proteção. A captura de tela pelo interlocutor não pode ser impedida de forma absoluta.
- Testes de áudio e vídeo usam dispositivos virtuais. Não há validação física de eco, Bluetooth, compartilhamento da tela, acessibilidade por TalkBack, consumo de bateria ou redes móveis. A transmissão é direta, limitada a quatro espectadores.
- A tradução inglesa cobre a navegação e parte dos módulos. Ainda há diálogos e erros em português. A automação de acessibilidade cobre apenas fluxos selecionados.
- A prévia Office preserva o conteúdo suportado, sem garantir diagramação original. O histórico binário é manual. A retomada de envios requer a janela aberta e o mesmo processo. Uma falha de processo pode exigir novo envio.
- A escala atual é de um servidor por volume SQLite. O cache em borda, as cópias S3, a fila de processamento e o Redis não fornecem alta disponibilidade completa. O suporte PostgreSQL é de exportação para homologação.
- Eventos temporários de privacidade e quotas em memória têm limites por processo. A operação requer HTTPS, segredos protegidos e gerenciamento de backups cifrados. Parte da navegação, API e inicialização do esquema ainda é legada.
- Selo de identidade, serviços comerciais, notificações remotas e qualidade dos modelos de IA exigem validação externa. A política de idade depende de declaração ou de afirmação assinada por verificador autorizado. A confirmação externa ainda não foi homologada. Consulte [impedimentos](BLOCKERS.md).
- O fluxo de compras e assinaturas é uma simulação restrita a desenvolvimento e teste. Nenhuma assinatura, venda ou licença financeira real foi criada.

- Em 27/12/2026, foi adicionada configuração condicional de KVM ao workflow. A execução acelerada confirmou a eficácia operacional da mudança; o fallback TCG continua sem equivalência de validação.


- Atualização em 29/12/2026: a execução [Android 52304460567](https://github.com/Adlanboy/DataTree/actions/runs/52304460567) também passou com KVM. Foi acrescentado ao teste instrumentado um ciclo de pausa/retomada (`RESUMED → CREATED → RESUMED`), aprovado na execução Android 52529165629 em 30/12/2026. Aparelhos físicos, Android 36 e TalkBack permanecem pendentes.

- Atualização em 30/12/2026: a [execução Android 52529165629](https://github.com/Adlanboy/DataTree/actions/runs/52529165629) passou com KVM e Android 35. O teste instrumentado agora cobre também `RESUMED → CREATED → RESUMED`, revalida a tela offline e recria a Activity; resultado `OK (1 test)`. Isso não cobre aparelhos físicos, Android 36, TalkBack ou desempenho em dispositivos de baixo custo.


- Atualização em 31/12/2026: a validação ampliada de ciclo de vida foi novamente confirmada no run [Android 52761774875](https://github.com/Adlanboy/DataTree/actions/runs/52761774875). Com KVM ativo e Android 35, `LaunchTest.offlineLoginAndRecreation` passou com `OK (1 test)`, incluindo navegação offline, pausa/retomada e recriação da Activity (4,562 s). A CI Node/Linux + Windows [52761774750](https://github.com/Adlanboy/DataTree/actions/runs/52761774750) e o push [52761768619](https://github.com/Adlanboy/DataTree/actions/runs/52761768619) também passaram. O SDK Android 36 estava instalado no runner, mas não foi executado como emulador. Permanecem pendentes aparelhos físicos, Android 36 instrumentado, TalkBack e hardware de baixo desempenho.


- Atualização em 01/01/2027: no HEAD anterior `e5095ec`, Android 35 passou novamente no run [52974365698](https://github.com/Adlanboy/DataTree/actions/runs/52974365698), com KVM e teste instrumentado completo. O workflow foi ampliado para executar também o mesmo cenário no Android 36. A nova etapa está pendente de CI; não representa aprovação Android 36. Aparelhos físicos e TalkBack seguem sem validação.


- Atualização em 02/01/2027: a execução [53148013800](https://github.com/Adlanboy/DataTree/actions/runs/53148013800) confirmou Android 35 integralmente. No Android 36, KVM, boot e abertura inicial passaram, e o teste instrumentado também registrou `OK (1 test)`; contudo, o script falhou antes de invocar o teste porque as duas APIs compartilhavam `$RUNNER_TEMP/datatree-avd` e a segunda tentativa de `mkdir` encontrou o diretório existente. Android 36 instrumentado ainda não está validado. O script agora separa o AVD home por API e cria o diretório com `mkdir -p`; aguarda nova CI.
