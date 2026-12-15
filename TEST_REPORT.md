# Ensaios de integração do DataTree

Base do piloto `bd4dce1`, interface de referência em `83c8f3f`, cobertura adicional de biblioteca em `892681f` e rotação de campos no servidor após `17f6fef`. Execução local com Node 24.22.3 e npm 11.19.1. Bancos, contas e uploads descartáveis. Sem escrita em dados reais, contato com clientes ou cobrança.

## Evidências

| Ensaio | Resultado observado | Escopo |
|---|---|---|
| `npm --prefix client run typecheck` | passou | Migração gradual para TypeScript. Arquivos legados ainda são JavaScript |
| `npm test` em 83c8f3f | 164 servidor, 184 cliente e 4 piloto, sem falhas ou testes ignorados | API, componentes, integração, build de produção e recuperação |
| Reexecução com os novos testes de biblioteca e a verificação da matriz | 165 servidor, 186 cliente e 4 piloto, sem falhas ou testes ignorados | Build de produção e sincronização do Capacitor concluídos |
| Reexecução após a rotação de campos | 167 servidor e 4 piloto, sem falhas ou testes ignorados | Troca de chave em cópia, reversão após dado inválido, proteção de segredos, novo login e recuperação do rascunho |
| Playwright com relay TURN local | 19 passaram em 1,4 min | Chromium, piloto real, sessões independentes, WebRTC, acessibilidade, modo offline e recuperação após falhas |
| Vite | 4,54 s em um build isolado | Pacote de entrada de 386,67 kB, 123,16 kB gzip. Leaflet e OpenPGP em módulos separados |
| `npm --prefix mobile test` e `npm --prefix mobile run sync` | 5 passaram e sincronização concluída | Host e links, política de armazenamento, integração de arquivos e Gradle |
| [GitHub Actions Node 22](https://github.com/Adlanboy/DataTree/actions/runs/49669029825) | Ubuntu e Windows passaram em 83c8f3f | Dependências limpas, tipos e suíte principal |
| [GitHub Actions Android](https://github.com/Adlanboy/DataTree/actions/runs/49669029776) | lint e build de depuração passaram em 83c8f3f | [APK e AAB temporários](https://github.com/Adlanboy/DataTree/actions/runs/49669029776/artifacts/16940012360), sem assinatura comercial |
| FFmpeg, OCR e legendas | 11 passaram | Vídeo sintético, redução de tamanho, resposta parcial, edição, capa, WebVTT, OCR local, gzip e regras de compartilhamento. Provedor de legendas controlado |
| ClamAV 1.4.6 | 2 passaram | Base temporária com assinatura inofensiva, amostra aceita, recusa com verificador ou base indisponível |
| Redis 7.4.12 e mensagens | 14 passaram no ensaio opcional | Presença entre instâncias, expiração, cifragem e revogação em loopback |
| PostgreSQL via PGlite | 3 passaram | Exportação do esquema integrado e cópia de homologação em transação. A aplicação continua operando em SQLite |
| Réplicas S3 | 3 passaram | SDK com endpoint local controlado, integridade, leitura concorrente, consentimento, recusa e revogação durante a recuperação |
| `npm audit` | zero vulnerabilidades conhecidas reportadas nos três conjuntos de dependências | Servidor, cliente e mobile. Não equivale a uma auditoria independente |
| Contêiner | prontidão HTTP 200 com `MEDIA_TOOLS=0` | Build anterior do piloto em ambiente isolado. Faltou espaço para a variante completa. Ferramentas de mídia testadas separadamente no host |

O [CI Node 22](https://github.com/Adlanboy/DataTree/actions/runs/49669861539) e o [build Android](https://github.com/Adlanboy/DataTree/actions/runs/49669861503) também passaram na referência `17f6fef`. A rotação subsequente mudou o servidor e o teste do piloto. O cliente e o projeto Android foram preservados.

Os ensaios opcionais se sobrepõem à suíte principal. Não some as linhas para obter uma contagem de funcionalidades. A [matriz](IMPLEMENTATION_STATUS.md) distingue a validação no escopo dos testes de validação para produção.

## Desempenho observado

Em uma execução local de `npm run test:load`, 200 requisições autenticadas em 8 fluxos concorrentes terminaram em 565 ms, com zero falhas. Foram 354 requisições por segundo, mediana de 8 ms e percentil 95 de 94 ms. O ensaio alterna feed, conta, notificações, conversas e arquivos usando uma conta e cem posts em SQLite. Rede externa, tráfego prolongado e uploads concorrentes não estão representados.

No Chromium em 320 × 640, toque ativo, movimento reduzido e CPU com desaceleração de 4 vezes, o marcador do feed ocorreu em 660 ms e o cenário instrumentado marcou 1.243 ms. Um cenário de desconexão conservou o rascunho das notas. São observações locais de uma execução, sem equivalência com um aparelho de entrada.

## Revisões e integrações

1. **Funcional.** Chamadas, câmera e microfone usam fontes virtuais. O compartilhamento de tela usa quadros sintéticos entre dois clientes, com recusa, parada e volta à câmera. O chat foi exercitado com bloqueios, edição, encaminhamento entre três contas, denúncia, consumo único concorrente e proteção OpenPGP. A leitura de anexos protegidos foi ajustada para a quebra de linha final. O navegador também cobriu a troca de contas, envio retomável, reprodução por intervalos, grupos, votação, loja de teste e transmissão.
2. **Técnica.** Foram revistos a ordem de criação de tabelas e gatilhos, autorização após esperas de rede, limites antes do processamento de JSON, revogação de sessões e concessões, verificação de conteúdo, privacidade das notificações, isolamento dos rascunhos e restauração de backup. O teste de migração provocou uma interrupção em 130 rascunhos e verificou retomada e rejeição de troca de cifras. O teste de mídia recusou o acesso após revogação de uma variante já gerada. Um filtro parcial sem casos correspondentes deixou o processo do teste de feed aberto. O processo foi encerrado e o arquivo completo passou na reexecução.
3. **Experiência.** Foram examinados contraste, foco, nomes acessíveis, teclado, largura e estados de falha. O axe-core percorreu seis áreas em três temas, em 360 × 780. Em acesso e configurações, o ensaio verificou problemas graves e críticos e larguras de 320 a 1.280 pixels. A navegação foi testada com ajuste de fonte, modo compacto e atalho móvel. A janela flutuante foi exercitada com API controlada. Leitores de tela físicos e o seletor nativo de tela continuam pendentes.

## Reprodução

Instale as dependências conforme o [README](README.md), use diretórios descartáveis e mantenha o piloto pessoal parado durante os ensaios.

```sh
npm run status
npm --prefix client run typecheck
npm test
npm run test:load
npm --prefix mobile test
npm --prefix mobile run sync
go -C test/turn run -mod=readonly .
DATATREE_TEST_OCR=1 DATATREE_FFMPEG=1 node --test server/test/media.test.js server/test/video-captions.test.js
DATATREE_TEST_CLAMAV=1 node --test server/test/antivirus.test.js
npm audit --prefix server
npm audit --prefix client
npm audit --prefix mobile
```

O relay temporário do teste usa somente loopback e credenciais descartáveis. Requer Chromium, Go e a porta 3197 disponível. O teste opcional de mídia precisa de FFmpeg com libx264, Tesseract, idioma inglês e fonte compatível. Consulte [presença](docs/PRESENCE.md), [PostgreSQL](docs/POSTGRES.md), [testes de tela](docs/CHAT_SCREEN.md), [Android](ANDROID_BUILD.md) e [limitações](KNOWN_ISSUES.md).

Não houve uso de pagamentos reais ou serviços comerciais de IA. Os testes de contrato não avaliam a qualidade de modelos, entregas reais de email ou notificações push. [Impedimentos](BLOCKERS.md) detalha os recursos externos e revisões para o lançamento. Não há dados de volume ou preços suficientes para uma estimativa de custo.
