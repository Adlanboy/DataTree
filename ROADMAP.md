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
