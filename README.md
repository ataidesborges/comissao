# Painel de Comissões — Shopee Afiliados

Painel que busca suas vendas direto da **API Open de Afiliados da Shopee**
(`https://open-api.affiliate.shopee.com.br/graphql`), sem precisar baixar relatório todo dia.
Também aceita importar o CSV da Shopee, como antes.

## Como funciona

```
Navegador (index.html) ──senha do painel──▶ Vercel (api/shopee/sync) ──App ID + Secret assinados──▶ Shopee
```

- O **Secret da Shopee fica só na Vercel**, em variável de ambiente. Ele nunca aparece no site nem no GitHub.
- Uma **senha do painel** (que você escolhe) impede que outras pessoas com o link vejam suas comissões.
- Com "Lembrar neste aparelho" marcado, o painel **sincroniza sozinho** toda vez que você abre.

> O GitHub Pages só hospeda páginas estáticas e não roda o servidor. Por isso a sincronização
> só funciona pelo endereço da Vercel. No GitHub Pages continua dando para importar CSV.

## Publicar na Vercel (uma vez só)

1. Entre em <https://vercel.com> e clique em **Sign Up → Continue with GitHub**.
2. Clique em **Add New… → Project**, escolha o repositório **comissao** e clique em **Import**.
3. Antes de clicar em Deploy, abra **Environment Variables** e cadastre:

   | Nome | Valor |
   | --- | --- |
   | `SHOPEE_APP_ID` | o App ID do painel de afiliados da Shopee |
   | `SHOPEE_SECRET` | o Secret do painel de afiliados da Shopee |
   | `DASHBOARD_PASSWORD` | uma senha que você inventa para abrir o painel |

4. Clique em **Deploy**. Em cerca de um minuto aparece o endereço, algo como `https://comissao-xxxx.vercel.app`.
5. Abra o endereço, clique em **Conectar API Shopee Afiliados**, digite a senha do painel e sincronize.

A partir daí, todo `git push` no GitHub publica automaticamente uma nova versão na Vercel.
Se mudar alguma variável de ambiente, vá em **Deployments → ⋯ → Redeploy** para ela valer.

### Onde pegar o App ID e o Secret

No painel de afiliados da Shopee: **affiliate.shopee.com.br → Open API**. Se ainda não tiver acesso,
a própria página tem o botão para solicitar.

## Testar no computador (opcional)

```bash
cp .env.example .env     # preencha os três valores
npm run dev              # abre em http://localhost:3000
```

O arquivo `.env` está no `.gitignore` e nunca deve ir para o GitHub.

## Arquivos

| Arquivo | Função |
| --- | --- |
| `index.html` | O painel (gráficos, tabela, importação de CSV) |
| `api/shopee/status.js` | Diz se o servidor está configurado |
| `api/shopee/sync.js` | Confere a senha e busca as vendas na Shopee |
| `lib/shopee.js` | Assinatura SHA256, consulta `conversionReport` com paginação e conversão para o formato do painel |
| `lib/auth.js` | Senha do painel e leitura das credenciais |
| `dev-server.js` | Servidor só para teste local (não vai para a Vercel) |

## Erros comuns

| Mensagem | O que fazer |
| --- | --- |
| Assinatura inválida (10020) | App ID ou Secret errado na Vercel. Confira se não há espaço sobrando. |
| Limite de requisições (10030) | Espere alguns minutos. |
| Senha do painel incorreta | É a `DASHBOARD_PASSWORD`, não a senha da Shopee. |
| Servidor indisponível | Veja em **Vercel → Deployments** se o último deploy deu erro. |
