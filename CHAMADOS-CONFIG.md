# Painel de Chamados TI: como ligar aos dados reais

O painel (menu **Chamados**: Dashboard, Solicitações, Reuniões) lê e grava a tabela de chamados do Dataverse **CSC Prod** (`crf9e_solicitacaochamado`), que é a mesma tabela onde o portal do CSC (página `/Chamados`) grava os pedidos.

Enquanto a conexão não estiver configurada, o painel abre em **modo demonstração**: são dados de exemplo e nada é gravado. Para forçar esse modo mesmo com tudo configurado, abra o site com `?demo=1` no fim do endereço.

## Como a conexão funciona

- O login do inventário (Firebase) continua igual.
- Para os chamados, a pessoa da TI clica uma vez em **Entrar com Microsoft** e usa a conta da empresa. O painel chama a Web API do Dataverse com essa conta (biblioteca MSAL), então cada um só vê e altera o que o perfil de segurança dele permite.
- Nenhuma senha ou segredo fica no site. O `clientId` e o `tenantId` são públicos por natureza.

## Situação (11/12/2026)

- Registro de app **criado**: "Inventário TI - Chamados", ID do app `d86ce8ff-59f7-4881-8053-a4acab666add`, locatário `a5d507d1-6149-4063-aa70-9107172d6f8b`. Permissão: Dynamics CRM → user_impersonation (delegada). URIs de retorno (SPA): GitHub Pages, `http://localhost:5501` e `http://127.0.0.1:5501`.
- `runtime-config.js` e `.env` já têm esses valores.
- Falta: dar acesso no Dataverse a quem da TI não for administrador do ambiente (item 2 abaixo) e conferir a licença (item 3).

## O que o admin do Microsoft 365 / Power Platform precisa fazer

1. **Registrar o aplicativo** no Entra ID (portal do Azure → Registros de aplicativo → Novo registro):
   - Nome: `Inventário TI - Chamados`
   - Tipo de conta: só deste diretório (single tenant).
   - Plataforma: **Aplicativo de página única (SPA)**, com estes URIs de redirecionamento:
     - `https://davidgd15.github.io/inventario/auth-redirect.html` (troque pelo endereço onde o site está publicado, se for outro)
     - `http://localhost:5501/auth-redirect.html` (para testar no computador com o Live Server)
   - Permissões de API: **Dynamics CRM → user_impersonation** (delegada). Se a empresa não deixar o usuário consentir sozinho, o admin precisa clicar em "Conceder consentimento do administrador".
   - Anote o **ID do aplicativo (cliente)** e o **ID do diretório (locatário)**.
2. **Dar acesso aos dados**: cada pessoa da TI precisa ser usuário do ambiente CSC Prod, com um perfil de segurança que tenha, na tabela *SolicitacoesChamado*, permissão de **Ler** e **Gravar** (nível Organização) e, na tabela *Contato*, permissão de **Ler**. O perfil "TI - Chamados" já existe no CSC Prod (criado em 17/12/2026, já atribuído ao Matheus): para uma pessoa nova da TI, basta atribuir esse perfil ao usuário dela.
3. **Licença**: para usar a Web API do Dataverse, a pessoa precisa de uma licença que dê acesso ao Dataverse (Power Apps ou Dynamics). Confirme com o admin quem da TI já tem.

## Depois do registro

1. No arquivo `.env`, preencha:
   ```
   DATAVERSE_URL=https://orga10912f2.crm2.dynamics.com
   ENTRA_TENANT_ID=<ID do diretório>
   ENTRA_CLIENT_ID=<ID do aplicativo>
   ```
2. Rode `node generate-config.mjs` para atualizar o `runtime-config.js`.
3. Publique o site. Ao abrir **Chamados**, clique em **Entrar com Microsoft**.

## O que o painel grava em cada chamado

| Ação no painel | Coluna no Dataverse |
| --- | --- |
| Status, prioridade, responsável | `crf9e_status`, `crf9e_prioridade`, `crf9e_responsavel` |
| Resolver | `crf9e_status` = Resolvido + `crf9e_dataresolucao` |
| Responder ao usuário (aparece no portal) | `crf9e_respostati`: cada resposta entra no topo, com data e autor |
| Resposta do usuário pelo portal (só quando o status é "Aguardando você"; volta o chamado para Em atendimento) | `crf9e_mensagensusuario` (criada em 17/12/2026, liberada no site setting `Webapi/crf9e_solicitacaochamado/fields`): mesmo formato, mais nova no topo. Coluna separada para o portal nunca regravar a da TI |
| Nota interna e histórico de alterações (só a TI vê) | `crf9e_observacaointerna`: cada linha entra no topo, com data e autor |
| Confirmar reunião | `crf9e_dataconversa`, `crf9e_dataconversafim` (30 min), `crf9e_formatoconversa`, `crf9e_status` = Conversa agendada |

O fluxo `ChamadoTI_Status` (quando for ligado) avisa o usuário no Teams sempre que o status muda.

## Prazos (SLA)

Contados em horas corridas a partir da abertura, por prioridade: Urgente 4 h, Alta 24 h, Média 72 h, Baixa 120 h. Sem prioridade conta como Média. Enquanto o chamado está "Aguardando usuário", o prazo aparece como pausado. Para mudar, edite `SLA_HORAS` em `chamados.js`.
