# Sincronização da Ordem e Separação de Serviços e Produtos nos Modais de Fila

Este plano detalha a harmonização visual e funcional entre o Painel de Serviços do Administrador e os pop-ups de atendimento: o modal do cliente ao entrar na fila (`JoinQueueModal`) e o modal do barbeiro/administrador ao adicionar um cliente manualmente (`AddClientModal`). Ambos passarão a exibir abas superiores distintas para **Serviços** e **Produtos**, preservando rigorosamente a ordenação personalizada definida pelo administrador no painel de serviços.

---

### User Review & Critical Decisions

> [!IMPORTANT]
> Decisões confirmadas com o usuário na Etapa 1 de alinhamento:
> - **Separacão Visual**: Abas superiores alternando entre **Serviços** e **Produtos**, idêntico à experiência do painel de administração.
> - **Seleção Livre no Modal do Cliente**: O cliente poderá selecionar serviços e/ou produtos adicionais (como pomadas, bebidas ou cosméticos) diretamente no pop-up de entrada na fila.
> - **Controle de Quantidade**: Botões intuitivos de ajuste de quantidade (`+` e `-`) para produtos selecionados em ambos os modais, calculando o valor total em tempo real com transparência.
> - **Ordem Fiel do Administrador**: Itens ordenados pelo campo numérico `order` configurado no painel (`order asc`, com fallback por data de criação / ordem alfabética).

---

### 1. Overview & Core Concept

- **Problema Atual**: O painel de serviços do administrador permite reordenar itens manualmente e dividi-los em abas ("Serviços" e "Produtos"). Porém, os modais de entrada na fila (`JoinQueueModal` do cliente e `AddClientModal` do barbeiro) mostravam apenas uma lista desordenada ou filtravam produtos, não refletindo a hierarquia e prioridade definidas pelo administrador.
- **Solução**:
  1. Centralizar a lógica de ordenação e categorização de itens em uma rotina padronizada (`useServices` ou helper compartilhado).
  2. Implementar abas superiores de navegação em formato de controle segmentado (`Serviços` | `Produtos`) dentro de `JoinQueueModal` e `AddClientModal`.
  3. No `JoinQueueModal` (cliente), carregar tanto serviços quanto produtos ativos, preservando a ordenação do admin e permitindo a seleção múltipla com controle de quantidade para produtos.
  4. No `AddClientModal` (admin), substituir a lista mesclada por abas com a ordenação exata do painel e seletores de quantidade fluídos.

---

### 2. User Experience & Visual Design

#### A. Modal de Entrada na Fila do Cliente (`JoinQueueModal`)
1. **Navegador de Abas Segmentado**:
   - Acima do catálogo de itens, um seletor com duas abas com acabamento premium escuro e dourado:
     - `✂️ Serviços (X selecionados)`
     - `📦 Produtos (Y selecionados)`
   - Indicador visual ativo dourado (`bg-gold/20 text-gold border-gold/40`) e contador de itens selecionados em cada categoria para que o cliente não perca a visibilidade do que escolheu ao alternar de aba.
2. **Grade de Cards Ordenados**:
   - Cards com visual tátil, exibindo nome, preço promocional/regular em `font-mono tabular-nums`, duração (para serviços) e badge de confirmação de seleção.
   - Ordem estritamente correspondente à posição definida pelo admin no painel (campo `order`).
3. **Seletor de Quantidade para Produtos**:
   - Ao selecionar um produto, exibe controles de `+` e `-` com tipografia mono para quantidade, atualizando o total estimado (`totalExpectedPrice`) instantaneamente.
4. **Resumo do Pedido**:
   - Rodapé com valor total discriminado em tempo real (Serviços + Produtos + Taxa de Agendamento, se aplicável).

#### B. Modal de Adição Manual pelo Barbeiro (`AddClientModal`)
1. **Abas Segmentadas**:
   - No bloco de seleção de serviços, substituir o container único por abas `Serviços` e `Produtos`, seguindo o mesmo padrão do `ServicesManager`.
2. **Apresentação Consistente**:
   - Exibição de cards/chips ordenados pelo `order` do Firestore.
   - Seção de ajuste de quantidade para produtos acoplada de forma limpa abaixo dos botões ou diretamente no card do produto.

---

### 3. Key Product Decisions & Trade-Offs

- **Tratamento da String de Serviços / Formato de Dados**:
  - *Abordagem Escolhida*: O sistema utiliza a convenção utilitária `parseServiceString` e `stringifyServices` (ex: `"Corte Social + 2x Pomada Modeladora"`). O cliente no `JoinQueueModal` gerará uma lista compatível com essa notação para que os barbeiros, histórico, fila e faturamento continuem recebendo os itens com suas respectivas quantidades sem quebra de compatibilidade.
  - *Benefício*: Nenhuma migração destrutiva no Firestore; compatibilidade total com `BillingView`, `QueueLogView` e rotinas de gamificação.
- **Ordenação em Tempo Real**:
  - *Abordagem Escolhida*: Aplicar a ordenação `items.sort((a, b) => (a.order ?? 999999) - (b.order ?? 999999))` no momento da consulta dos serviços nos modais.
  - *Benefício*: Qualquer reordenação que o barbeiro fizer no painel com as setas para cima/para baixo reflete imediatamente no pop-up de todos os clientes sem necessidade de recarregar a página.

---

### 4. Technical Architecture & Data Strategy

```
┌─────────────────────────────────────────────────────────────┐
│                 Firestore ('services' coll)                 │
│  { id, name, price, isProduct, order, isActive, ... }       │
└──────────────────────────────┬──────────────────────────────┘
                               │ Real-time onSnapshot
                               ▼
┌─────────────────────────────────────────────────────────────┐
│                 Services Data Sorting Layer                 │
│  - Filter: isActive !== false                               │
│  - Sort: (a.order ?? 999999) - (b.order ?? 999999)          │
│  - Split: servicesList (!isProduct) & productsList (isProduct)
└──────────────┬──────────────────────────────┬───────────────┘
               │                              │
               ▼                              ▼
┌──────────────────────────────┐┌──────────────────────────────┐
│       JoinQueueModal         ││       AddClientModal         │
│ - Abas: Serviços / Produtos  ││ - Abas: Serviços / Produtos  │
│ - Multi-seleção de serviços  ││ - Multi-seleção de serviços  │
│ - Quantidades de produtos    ││ - Quantidades de produtos    │
│ - Totalizador em tempo real  ││ - Totalizador em tempo real  │
└──────────────────────────────┘└──────────────────────────────┘
```

#### Componentes Afetados
1. `src/components/modals/JoinQueueModal.tsx`:
   - Adicionar estado interno `activeTab: 'services' | 'products'`.
   - Separar lista recebida de `services` em serviços e produtos, ordenados por `order`.
   - Adicionar suporte a múltiplos produtos com quantidades (integrado ao `serviceIds` ou estrutura de serviços solicitados).
   - Renderizar abas superiores estilizadas e contadores de seleção.
2. `src/pages/ClientPanel.tsx`:
   - Atualizar a consulta de serviços para não filtrar `!s.isProduct` logo no fetch, permitindo que o `JoinQueueModal` receba todos os itens ativos (serviços e produtos) devidamente ordenados por `order`.
3. `src/components/modals/AddClientModal.tsx`:
   - Adicionar abas `activeCategoryTab: 'services' | 'products'`.
   - Ordenar itens estritamente pelo campo `order` salvo no Firestore.
   - Refinar a interface para seleção e ajuste de quantidades com badges elegantes e sem sobreposições.
