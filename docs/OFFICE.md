# Documentos na biblioteca

Em **Arquivos → Mais opções**, selecione um arquivo seu. **Ver documento** abre DOCX, XLSX ou PPTX. **Ver PDF** abre a primeira página. Use **Anterior** e **Próxima** para percorrer as seções ou páginas. Em PDF, **Modo texto** oferece texto selecionável e legível por tecnologia assistiva quando houver uma camada de texto. O leitor de PDF não realiza OCR.

A prévia usa o servidor DataTree da própria instalação, sem enviar documentos para visualizadores externos ou para a IA. Abrir a prévia não indexa o documento. **Ler e indexar texto** é uma ação separada, guarda até 65.536 caracteres em minúsculas no índice da conta e, em PDF, considera as primeiras 20 páginas.

## Formatos

| Formato | Conteúdo apresentado |
| --- | --- |
| DOCX | Texto, títulos com estilos Heading ou Title, parágrafos e tabelas no corpo do documento |
| XLSX | Uma seção por aba visível, com linhas numeradas, colunas identificadas, textos e valores salvos. O leitor preserva lacunas nas colunas usadas e omite linhas ocultas. |
| PPTX | Uma seção por slide na ordem da apresentação, com texto e tabelas |
| PDF | Uma imagem JPEG por página com lado maior de até 1.280 pixels, ou a camada textual |

A prévia do Office prioriza leitura. Pode omitir imagens, notas, formatação, estilos e elementos de diagramação. Os valores de fórmulas são os gravados pela última aplicação que salvou a planilha. Podem estar desatualizados ou ausentes. Datas numéricas podem aparecer como números. Ocultar partes de um documento não garante confidencialidade. O titular deve remover informações sensíveis antes de compartilhar o original. Arquivos binários antigos DOC, XLS e PPT, documentos protegidos por senha e formatos habilitados para macro estão fora do escopo do leitor.

## API e limites

- `GET /api/library/:id/document` entrega JSON com `sections`, cada uma contendo `title` e `blocks`. Cada bloco contém texto ou tabela com `rows` e cabeçalhos opcionais em `columns`.
- `GET /api/library/:id/page/:page` entrega JPEG. Com `?text=1`, devolve JSON com `text`. O cabeçalho `X-Page-Count` informa o número de páginas. Prévia disponível até a página 1.000.
- `POST /api/library/:id/extract` realiza a indexação solicitada pelo titular.
- As três rotas exigem autenticação, conferem a propriedade e verificam novamente o nome interno do arquivo ao terminar. Não há URL pública da prévia. As respostas são privadas com `no-store`. Arquivos de terceiros resultam em 404. Conversões inválidas ou fora dos limites geram 422, saturação gera 429 e a ausência de binário para prévia gera 503.
- São permitidas duas conversões ou extrações simultâneas por processo da aplicação. O leitor OOXML abre somente partes XML específicas no ZIP, sem extraí-las em disco. Usa `yauzl` e `saxes` em um processo Node com ambiente reduzido, limite de 96 MiB para a geração antiga do heap e prazo de oito segundos. Rejeita DTD, nomes duplicados, entradas criptografadas, arquivos vbaProject.bin e inconsistências de tamanho ou CRC das partes lidas. Não resolve endereços externos nem interpreta fórmulas, macros ou HTML.
- Até 2.000 entradas, 4 MiB por XML, 10 MiB de XML acumulado, 100 seções, 5.000 blocos e resposta de até 1 MiB por documento. Em planilhas, até 10 mil células por aba e até 20 mil posições na grade resultante. Documentos complexos podem atingir outros limites de análise de nós ou texto.
- Para PDF instale `pdfinfo`, `pdftoppm` e `pdftotext` do Poppler no PATH do servidor. Cada comando da prévia tem prazo de oito segundos. Mantenha Poppler e Node atualizados. Use conta sem privilégios e limites de recursos do contêiner. Os prazos de execução e os limites de resposta não são uma sandbox do sistema operacional.

## Verificação

Na raiz do projeto, com dependências instaladas e Poppler disponível, execute em shell POSIX

```sh
DATATREE_TEST_POPPLER=1 node --test server/test/document-preview.test.js
(cd client && node --loader ./src/test/jsx-loader.js --test src/test/document-preview.test.jsx)
```

A suíte padrão cobre os formatos Office e os controles de acesso e limites de página do PDF. A opção de Poppler acrescenta renderização, texto e fim do documento. Os testes da interface usam DOM simulado e cobrem exibição segura de marcação, navegação e recuperação após falha de conexão.
