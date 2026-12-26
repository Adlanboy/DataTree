# Compartilhamento de tela em videochamadas

Durante uma [videochamada](CHAT.md) conectada, o botão **Compartilhar tela** aparece se o navegador disponibilizar `getDisplayMedia`. Escolha apenas a superfície que pretende mostrar. A outra pessoa verá tudo que aparecer nessa superfície, inclusive notificações. O áudio continua vindo do microfone. Use **Parar compartilhamento** para restaurar a câmera ou **Desligar** para encerrar a chamada.

## Teste de integração do requisito 41

Na raiz, após instalar as dependências e preparar Chromium e Go conforme [o guia de chamadas](CHAT.md), execute

```sh
npm run build
go -C test/turn run -mod=readonly . chat-capture.spec.js
```

O teste em `client/e2e/chat-capture.spec.js` abre duas contas descartáveis em contextos isolados. No emissor, uma função de teste substitui o seletor de superfície exclusivamente naquela página. Ela simula primeiro uma recusa e depois fornece um fluxo de vídeo de um canvas de 320 × 240 pixels com tons de magenta gerados em memória. Não há acesso ao monitor ou às janelas do computador.

O teste verifica que uma recusa preserva a câmera e permite nova tentativa. O receptor amostra a cor do vídeo decodificado por WebRTC e confere se a faixa de áudio segue ativa. A parada pelo botão e o evento externo de término simulado precisam restaurar a câmera original e retirar a imagem magenta do receptor. Desligar enquanto a tela está compartilhada deve finalizar a faixa e encerrar a chamada do outro participante.

Essa verificação não cobre a interface de permissão nativa, captura física, compatibilidade de cada WebView ou qualidade entre redes móveis. O navegador pode não oferecer a API no Android.
