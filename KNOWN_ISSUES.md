# Limitações conhecidas

- Na execução de 7809606 a Activity principal recebeu foco no AOSP 35, mas o Android encerrou o processo instrumentado por falta de resposta. A abertura comum não verifica a navegação dentro do WebView.

- A proteção OpenPGP é optativa para texto e anexos TXT, PNG, JPEG e WAV PCM de 16 bits de até 256 KiB no painel de conversa direta e exige conferência de chaves. Anexos comuns, grupos e mensagens fora do painel não têm essa proteção. A captura de tela pelo interlocutor não pode ser impedida de forma absoluta.
- Testes de áudio e vídeo usam dispositivos virtuais. Não há validação física de eco, Bluetooth, compartilhamento da tela, acessibilidade por TalkBack, consumo de bateria ou redes móveis. A transmissão é direta, limitada a quatro espectadores.
- A tradução inglesa cobre a navegação e parte dos módulos. Ainda há diálogos e erros em português. A automação de acessibilidade cobre apenas fluxos selecionados.
- A prévia Office preserva o conteúdo suportado, sem garantir diagramação original. O histórico binário é manual. A retomada de envios requer a janela aberta e o mesmo processo. Uma falha de processo pode exigir novo envio.
- A escala atual é de um servidor por volume SQLite. O cache em borda, as cópias S3, a fila de processamento e o Redis não fornecem alta disponibilidade completa. O suporte PostgreSQL é de exportação para homologação.
- Eventos temporários de privacidade e quotas em memória têm limites por processo. A operação requer HTTPS, segredos protegidos e gerenciamento de backups cifrados. Parte da navegação, API e inicialização do esquema ainda é legada.
- Selo de identidade, serviços comerciais, notificações remotas e qualidade dos modelos de IA exigem validação externa. A política de idade depende de declaração ou de afirmação assinada por verificador autorizado. A confirmação externa ainda não foi homologada. Consulte [impedimentos](BLOCKERS.md).
- O fluxo de compras e assinaturas é uma simulação restrita a desenvolvimento e teste. Nenhuma assinatura, venda ou licença financeira real foi criada.
