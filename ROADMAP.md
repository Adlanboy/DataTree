# Execução e recuperação

Base auditada em 12/12/2026. O piloto avança sobre main e contém os recursos mais recentes no início desta execução. PR incremental sobre o piloto, sem merge automático.

| Fases | Trabalho e dependências |
|---|---|
| 1–3 | Inventário dos 32 arquivos da main e mudanças no piloto, baseline, migrações, autenticação e permissões |
| 4–5 | Eventos, mensagens e mídia temporária, controles de acesso |
| 6–10 | Identidade, feed, vídeo, armazenamento e mapa |
| 11–13 | Grupos, tarefas, IA autorizada e comercialização em teste |
| 14–15 | Navegação, acessibilidade, PWA e empacotamento Android |
| 16–18 | Revisões funcional, técnica e de experiência, testes com dados descartáveis e correções |
| 19–20 | Guias, matriz de requisitos, versão e PR |

## Recuperação

Antes de migrar, parar o piloto e copiar os dois diretórios com npm run backup:pilot para armazenamento privado externo. Testar em cópia isolada. Se necessário, voltar ao commit da versão anterior em outra árvore de trabalho e apontar para uma restauração íntegra correspondente, sem sobrescrever o estado mais recente. Conciliar escritas posteriores antes da reabertura. Não reaplicar versões antigas a uma base migrada sem verificar compatibilidade. Em desenvolvimento, consultar o histórico da branch e IMPLEMENTATION_STATUS.md para retomar.

## Retomada da integração

O checkpoint `255674e` passou em Linux e Windows. Desde então, a branch recebeu a migração 13, as verificações de valores padrão, o bloqueio por inatividade do painel OpenPGP e o cancelamento de passes no ambiente de teste. Confira a ponta da branch e o relatório antes de retomar. A contagem vem das linhas individuais de `IMPLEMENTATION_STATUS.md`.

Durante uma edição, use `npm run test:changed -- --list` para conferir a seleção. Agrupe mudanças compatíveis, execute os testes selecionados e corrija falhas no menor conjunto que as reproduza. Em uma mudança crítica, conclusão de etapa ou entrega, faça uma regressão completa. Evite repetir builds do mesmo cliente e mantenha as verificações de ambiente no [relatório](TEST_REPORT.md).

- Concluir o escopo interno dos itens 42, 161, 190, 217 e 255. Manter interoperabilidade de chaves, autorização dos objetos, localização de erros, proteção dos demais dados em repouso e testes de equivalência transacional na troca de banco.
- Para 221, manter a opção de menor restritiva e definir junto à governança a comprovação de idade e o atendimento a responsáveis. Para 297 e 298, validar ciclo de assinatura em provedor de teste autorizado antes de oferecer integração comercial.
- Retomar 109, 270 e 274 somente com autoridade de identidade, configuração Firebase e aparelho de baixo desempenho, respectivamente. As demais verificações podem continuar em paralelo.
- Nos itens implementados, registrar evidências da interface, serviço, autorização, persistência, recuperação e compatibilidade antes de promovê-los. Os ambientes de teste não autorizam a publicação.


### Próxima validação Android

- A execução [Android 52304460567](https://github.com/Adlanboy/DataTree/actions/runs/52304460567), em 29/12/2026, passou com KVM: geração e inspeção dos pacotes, instalação, abertura offline e recriação da Activity no Android 35 acelerado. A validação cobre o cenário automatizado existente; não substitui aparelho físico, outras versões ou TalkBack.
- Ampliar o teste instrumentado para cobrir a transição RESUMED → CREATED → RESUMED sem credenciais ou dados reais. A alteração do teste deve ser considerada pendente até a próxima execução Android confirmar o novo cenário.
- Depois, avaliar Android 36 e TalkBack em ambiente dedicado. Não alterar target SDK nem permissões de produção só para satisfazer o emulador.
- Manter a ressalva de TCG: se um runner não expuser KVM, o fallback por software permanece útil para build e diagnóstico, mas não deve ser tratado como validação equivalente.


## Atualização de validação em 31 de dezembro de 2026

A transição Android ampliada não está mais pendente. A execução de pull request [Android 52761774875](https://github.com/Adlanboy/DataTree/actions/runs/52761774875), no HEAD `c8290d684812803b45226928e5237073d93a3882`, passou integralmente em 30/12/2026. O job `android` confirmou KVM habilitado, inicialização do Android 35, instalação do APK e do pacote instrumentado, abertura da Activity e execução de `LaunchTest.offlineLoginAndRecreation` com `OK (1 test)`. O log registrou 4,562 s no teste instrumentado. A etapa de build verificou SDK Android 36 instalado, mas o emulador executado continua sendo Android 35; isso não conta como validação Android 36.

A CI de pull request [52761774750](https://github.com/Adlanboy/DataTree/actions/runs/52761774750) passou nos jobs Linux e Windows. O job Linux concluiu instalação, typecheck, `npm test`, conferência da importação PostgreSQL local e recuperação/alertas SMTPS local. O push [52761768619](https://github.com/Adlanboy/DataTree/actions/runs/52761768619) também passou nos dois sistemas Node. A validação cobre somente os cenários automatizados executados; aparelhos físicos, TalkBack, desempenho de baixo custo e execução do emulador Android 36 permanecem pendentes.


## Matriz Android 35/36 — 1º de janeiro de 2027

O HEAD anterior `e5095ec4d07e1e766027b453a2ccd0413fa936fd` passou na CI [52974365698](https://github.com/Adlanboy/DataTree/actions/runs/52974365698) (Android 35) e [52974365742](https://github.com/Adlanboy/DataTree/actions/runs/52974365742) (Node Linux/Windows). A execução Android confirmou KVM e o teste instrumentado de abertura offline, pausa/retomada e recriação.

A próxima execução preserva Android 35 e adiciona Android 36 em etapa separada, usando o mesmo script e teste. O script recebe `DATATREE_ANDROID_API_LEVEL` (padrão 35), escolhe imagem `google_apis` ou `default` disponível e instala a imagem via SDK Manager. A matriz só será considerada validada após a CI concluir as duas etapas com `OK (1 test)`. Não mudar target SDK nem permissões de produção para acomodar o teste. Aparelho físico e TalkBack permanecem pendentes.
