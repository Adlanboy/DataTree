# DataTree no Android

O diretório `mobile/` contém um projeto Capacitor 8.7.1 com código Java, Gradle Wrapper 8.14.3 e dependências próprias. A interface é o build do React da mesma revisão usada pelo servidor. O pacote de teste usa o identificador provisório `com.datatree.app`, API mínima 24 e SDK de compilação e destino 36. Confirme a titularidade do identificador, a compatibilidade do WebView e o SDK exigido pela Play Store antes de distribuir.

O [build 50364652110](https://github.com/Adlanboy/DataTree/actions/runs/50364652110) de `5765750` passou no GitHub Actions. O [arquivo com APK e AAB de depuração](https://github.com/Adlanboy/DataTree/actions/runs/50364652110/artifacts/17257596236) tem 10.938.564 bytes e retenção de sete dias. Ainda falta verificar em hardware o acesso ao servidor, as permissões e o desempenho.

O [build 50365656152](https://github.com/Adlanboy/DataTree/actions/runs/50365656152) em `3690676` também inclui a navegação por gestos na barra inferior. O [pacote de depuração](https://github.com/Adlanboy/DataTree/actions/runs/50365656152/artifacts/17257616613) tem 10.939.738 bytes.

Em `c32c37e`, o [build 50368084390](https://github.com/Adlanboy/DataTree/actions/runs/50368084390) inclui o modo geométrico da ROOT AI e as alterações de privacidade de menores. [Pacote de depuração com 10.940.380 bytes](https://github.com/Adlanboy/DataTree/actions/runs/50368084390/artifacts/17258781333).

O [build 50368846542](https://github.com/Adlanboy/DataTree/actions/runs/50368846542) de `104cbf6` inclui o editor de perfil e cartões em inglês. [APK e AAB de depuração](https://github.com/Adlanboy/DataTree/actions/runs/50368846542/artifacts/17258193157) em arquivo de 10.945.606 bytes.

## Preparar e verificar

O workflow de depuração gera e inspeciona o APK, o AAB e o APK de instrumentação. Os dois primeiros são disponibilizados por sete dias. Com o host padrão `datatree.invalid`, ele cria um emulador Android 35 descartável, verifica a origem HTTPS local, a restrição de arquivos e conteúdo misto, a largura da página e a navegação entre login e cadastro e recria a Activity. Nenhuma conta real é usada.

O [artefato de 255674e](https://github.com/Adlanboy/DataTree/actions/runs/51491530096/artifacts/17729431824) reúne APK e AAB offline. A geração passou e o WebView 124 do emulador AOSP encerrou na primeira abertura. No modo sem KVM, a configuração seguinte usa o perfil de CPU max do QEMU. A queda antes da instrumentação reprova a execução.

Para repetir com um único emulador local descartável, sincronize o build offline, abra o emulador e execute `cd mobile/android && ./gradlew :app:connectedDebugAndroidTest` na raiz. O script `mobile/scripts/emulator-ci.sh` é exclusivo do executor hospedado do GitHub. Sem acesso direto ao KVM, usa emulação por software. O ensaio prioriza a imagem AOSP da API 35 e usa a imagem Google APIs quando a primeira não consta no catálogo. O visor virtual de 540 × 960 e 240 dpi preserva a largura de 360 dp. A abertura normal deve passar antes da instrumentação. O prazo de inicialização é de 18 minutos e a etapa completa tem limite de 30 minutos. Consulte o resultado da instrumentação separadamente da geração dos pacotes.

Use Node.js 24 ou, no mínimo, 22.14. O pacote fixa `plist` em 5.0.1 para corrigir a dependência transitiva da CLI 8.7.1. Ao atualizar o Capacitor, revise o override e rode o teste de leitura e gravação antes de removê-lo.

Use Node 24, JDK 21, Android SDK Platform 36, Build Tools compatíveis com o Android Gradle Plugin 8.13, Android Platform Tools e o Android System WebView atualizado. Configure `JAVA_HOME`, `ANDROID_HOME` e `PATH` para essas instalações. O responsável pela conta deve revisar as licenças do SDK.

Na raiz do projeto, em um terminal POSIX, execute

```sh
npm ci --prefix client
npm ci --prefix mobile --ignore-scripts
npm run build
npm test --prefix mobile
npm run sync --prefix mobile
```

O último comando gera os arquivos da instalação, copia o ícone oficial e empacota o build local. Sem domínio, o endereço reservado `datatree.invalid` permite testar a abertura sem enviar credenciais a um servidor real. Para testar autenticação, streaming e mensagens, defina `DATATREE_HOST` como o domínio HTTPS de homologação do DataTree, em minúsculas, sem esquema, porta ou caminho. O domínio deve servir a API em `/api/` e WebSockets em `/api/live`. O WebView mantém a interface embutida, usa a rede para a API e conserva a mesma origem para cookies de mídia.

```sh
export DATATREE_HOST=homologacao.seu-dominio.example
npm run debug --prefix mobile
```

Troque o domínio reservado pelo endereço que controla. No Windows PowerShell, defina `$env:DATATREE_HOST`, rode a sincronização e execute `.\gradlew.bat assembleDebug bundleDebug` em `mobile/android`. Para abrir o projeto no Android Studio, sincronize antes de importar essa pasta.

- APK de teste em `mobile/android/app/build/outputs/apk/debug/app-debug.apk`.
- AAB de teste em `mobile/android/app/build/outputs/bundle/debug/app-debug.aab`.
- A integração em `.github/workflows/android.yml` verifica o pacote, executa o lint Android e guarda artefatos de depuração por sete dias nos PRs relevantes ou no disparo manual. A variável pública do repositório `DATATREE_HOST` é opcional. A rotina não publica na loja.

## Permissões e integrações

Em Configurações, a opção de vibração vale para todas as contas no aparelho. Teste com a redução de movimento desligada e confirme que ativá-la suspende a vibração. Se a preferência não puder ser salva, a sessão ainda respeita a escolha.

O seletor de documentos grava o download em partes. Cancelar a transferência interrompe a leitura dos dados. Se a interrupção ocorrer após a escolha do destino, o provedor de documentos poderá manter um arquivo parcial. Verifique o tamanho antes de usar o arquivo.

A câmera e o microfone são usados pelo chat via `getUserMedia` e `MediaRecorder`, com solicitações do WebView na origem confiável. A galeria e a biblioteca usam seletores de arquivos. Downloads usam o seletor de destino Android e gravação em blocos de 16 KiB, sem acesso geral ao armazenamento. Uma interrupção ao gravar pode deixar um arquivo parcial no destino escolhido. A localização é solicitada pelo mapa somente durante o uso. O app usa o compartilhamento do sistema, retorno por botão, vibração discreta e eventos de visibilidade para suspender sincronizações em segundo plano. As notificações remotas dependem do Firebase.

### App Links

A verificação Android só funciona após hospedar `https://DOMINIO/.well-known/assetlinks.json` com HTTPS válido e conteúdo JSON. Declare a relação `delegate_permission/common.handle_all_urls`, o namespace `android_app`, o identificador do aplicativo e a impressão SHA-256 do certificado de assinatura do aplicativo correspondente. Use a impressão do Play App Signing se essa for a assinatura instalada. O verificador aceita apenas links na raiz da origem configurada com `profile`, `card`, `post` e comentário opcional, ou `space` com UUID. O servidor continua responsável pela autorização.

### Notificações opcionais

O servidor envia apenas um aviso genérico. Antes do envio e após obter autorização do provedor, verifica se a notificação ainda existe, está pendente e é permitida. Para HTTP 429, 500 ou 503, o processo mantém até 128 novas tentativas agendadas na memória, sem guardar o token em claro na fila. Há no máximo duas repetições por registro, com espera de pelo menos 60 s no caso de limite de cota. A janela total é de cinco minutos. Reiniciar o processo descarta as tentativas pendentes. O histórico no aplicativo permanece disponível.

1. Cadastre o pacote do ambiente no projeto Firebase correspondente. Coloque a configuração do cliente em `mobile/android/app/google-services.json`, ignorada pelo Git, e repita o build. A configuração do cliente será incorporada ao aplicativo, portanto não use credenciais de servidor nesse arquivo.
2. No servidor, defina `DATATREE_FCM_CREDENTIALS` como o caminho absoluto para o JSON privado de uma conta de serviço dedicada com permissão mínima de envio FCM. Monte o arquivo somente para leitura fora do repositório. A API Firebase Cloud Messaging HTTP v1 deve estar habilitada.
3. Na conta de teste, abra as configurações e ative as notificações. Valide a recusa e a concessão do Android, a entrega com a tela bloqueada, o toque para abrir as notificações, a desativação e a revogação da sessão.

A API autenticada `GET /api/me/android-push` informa disponibilidade e adesão. `PUT` recebe o token do dispositivo. `DELETE` remove a adesão da sessão. O servidor guarda o registro cifrado, o associa à sessão, respeita as preferências existentes e envia um aviso genérico. O Firebase recebe o identificador de entrega. A inscrição não é ativada automaticamente. O envio é oportunista e pode agrupar ou descartar avisos em sobrecarga. O histórico no aplicativo continua disponível. Se o aparelho trocar o token, reative as notificações. Sem as duas configurações, use os avisos internos.

## Assinatura e lançamento

Injete por um gerenciador de segredos as variáveis `DATATREE_KEYSTORE` (caminho absoluto fora do projeto), `DATATREE_KEYSTORE_PASSWORD`, `DATATREE_KEY_ALIAS` e `DATATREE_KEY_PASSWORD`. Defina um `DATATREE_VERSION_CODE` positivo, crescente e exclusivo para cada lançamento. No terminal POSIX rode `npm run release --prefix mobile`. O Gradle exige as quatro variáveis e recusa o domínio de teste inválido. O comando gera um bundle e não envia conteúdo à Play Store.

Antes de lançar, revise a assinatura, os termos de uso, o formulário de segurança de dados, as permissões, a página de exclusão de conta e os requisitos atuais da Google Play. Teste em dispositivo de pouca memória e tablet com contas descartáveis. Verifique orientação, escala de fonte, botão Voltar, desconexão durante gravação e download, retorno do segundo plano, seletor de arquivos, câmera frontal e traseira, GPS, áudio, ligação e vídeo protegido. Use Android Studio Profiler ou `adb shell dumpsys meminfo com.datatree.app` para medir o consumo em uso e após sair do chat.

## Estado verificado

A sincronização do Capacitor, cinco testes do módulo móvel, quatro testes de interface da ponte e três testes de servidor com provedor substituído passaram localmente. O build chegou ao Gradle com JDK 21 e parou pela ausência do SDK Android. O runner remoto concluiu o lint e a geração de APK e AAB. Assinatura de distribuição, teste em dispositivo, App Links verificados pelo sistema e entrega FCM real ainda exigem validação. A configuração reproduzível e o fluxo de CI foram preparados sem publicação.

## Evidência de integração

A [execução 49113570500](https://github.com/Adlanboy/DataTree/actions/runs/49113570500) do PR 2 passou no lint, na montagem e na inspeção dos dois pacotes de teste da revisão 99886c8. O [artefato temporário](https://github.com/Adlanboy/DataTree/actions/runs/49113570500/artifacts/16675843478) tem 10.873.597 bytes e retenção de sete dias. Após a expiração, gere novos pacotes pelo workflow. A confirmação do build não cobre instalação, acesso ao servidor, consumo de bateria ou distribuição.

A revisão `83c8f3f` também passou no [build Android 49669029776](https://github.com/Adlanboy/DataTree/actions/runs/49669029776). O [artefato de depuração](https://github.com/Adlanboy/DataTree/actions/runs/49669029776/artifacts/16940012360) contém APK e AAB e tem retenção limitada. Esses pacotes servem para instalação de teste. A conexão com um ambiente real depende do domínio escolhido no build. Não houve assinatura comercial ou envio à Play Store.

A [execução 49669861503](https://github.com/Adlanboy/DataTree/actions/runs/49669861503) sobre `17f6fef` confirmou o empacotamento com a matriz de requisitos e os testes adicionais. [Baixar artefato de depuração dessa revisão](https://github.com/Adlanboy/DataTree/actions/runs/49669861503/artifacts/16940993171).

## Limitação temporária de downloads

O workflow usa o cache Gradle do setup-java. O script de CI repete o mesmo comando apenas quando o log acusa HTTP 429 no Maven Central, com pausas de 60 e 120 segundos. Se as três tentativas falharem, a execução termina com erro. A validação de lint, APK e AAB continua obrigatória. Não troque a origem dos pacotes nem desative validações para resolver esse limite.

Em [7809606](https://github.com/Adlanboy/DataTree/actions/runs/51493989363), o Android 35 inicializou em 276 segundos. O aplicativo abriu e recebeu foco, e a instrumentação encerrou com ANR. O script agora solicita ao Android a pré-compilação local dos dois APKs de teste quando não há aceleração de CPU. O prazo e as verificações do teste permanecem os mesmos.
