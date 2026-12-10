# Minhas Notas

App para Windows e Android que pega suas **menções, faltas e horário do NSA** (nsaetec.com.br), guarda tudo no seu aparelho e faz as contas que o NSA não faz:

- **Quanto falta para passar.** Usa I=1, R=2, B=3, MB=4 e média = soma dos 4 bimestres ÷ 4. Para cada matéria mostra se você já passou, qual menção precisa no próximo bimestre e o resultado com cada menção possível.
- **Quantas vezes ainda dá para faltar em cada dia da semana**, cruzando o horário com o limite de faltas de cada matéria. Exemplo: "Segunda: pode faltar mais 2". O app também mostra qual matéria é o limite.
- **Simulador:** "e se eu faltar 1 quarta e 2 sextas?"
- **Todas as séries**, incluindo a próxima (matérias, carga horária e limite de faltas antes de começar).
- **Funciona com o NSA fora do ar:** mostra os últimos dados salvos.
- **Notificações** quando sai menção nova, aparece falta nova ou a sessão expira.

---

## Como funciona o login

O NSA pede o "Não sou um robô", então **o app não loga sozinho**. Funciona assim:

1. Você clica em **Entrar no NSA**. Abre a página normal do NSA dentro do app.
2. Você faz o login como sempre (código da Etec, RM, senha e captcha).
3. O app percebe que você entrou, fecha a janela e baixa boletim, faltas e horário.
4. Enquanto a sessão estiver ativa, ele atualiza sozinho. Quando o NSA derrubar a sessão, ele avisa e você entra de novo.

**A senha nunca é salva pelo app.** O login é feito direto no site do NSA.

### Diferenças entre Windows e Android

| | Windows | Android |
|---|---|---|
| Atualização automática | Sim, a cada 1 h (configurável). Fica na bandeja do sistema | Quando você abre ou volta para o app |
| Iniciar com o computador | Sim (opção em Ajustes) | — |
| Sessão | Dura enquanto o NSA deixar | Fechar o app de vez apaga a sessão, aí precisa entrar de novo |
| Dados salvos | Sempre disponíveis | Sempre disponíveis |

---

## Gerar os instaladores (grátis, pelo GitHub)

Você não precisa instalar nada no PC. O GitHub compila o `.exe` e o `.apk` para você.

1. Crie uma conta em <https://github.com> (grátis).
2. Crie um repositório novo (**New repository**), por exemplo `minhas-notas`. **Marque como Private.**
3. Envie os arquivos desta pasta para o repositório:
   - mais fácil: instale o **GitHub Desktop**, escolha *Add existing repository*, aponte para esta pasta e clique em *Publish*;
   - ou no site: *Add file → Upload files* e arraste **todo o conteúdo** da pasta. A pasta `.github` precisa ir junto, é ela que tem o build.
4. No repositório, abra a aba **Actions**. O build **Gerar instaladores** começa sozinho. Se não começar, clique nele e depois em **Run workflow**.
5. Em uns 10 minutos, abra o build terminado e baixe em **Artifacts**:
   - `MinhasNotas-Windows` traz o instalador (`Minhas Notas Setup 1.0.0.exe`) e a versão portátil (`MinhasNotas-portatil-1.0.0.exe`);
   - `MinhasNotas-Android` traz o `MinhasNotas.apk`.

### Instalar

- **Windows:** como o app não tem assinatura paga, o Windows pode mostrar "O Windows protegeu o computador". Clique em *Mais informações → Executar assim mesmo*.
- **Android:** passe o `.apk` para o celular e abra. O Android vai pedir para permitir "instalar apps desta fonte". Permita só para o app que você usou para abrir o arquivo.

> Dica: para baixar direto no celular sem fazer login no GitHub, crie uma *tag* (por exemplo `v1.0.0`) em **Releases → Draft a new release**. O build também anexa o `.apk` e o `.exe` na Release.

---

## Rodar no seu PC (opcional, para mexer no código)

Precisa do [Node.js](https://nodejs.org) 20 ou mais novo.

```bash
npm install
npm start               # abre o app de Windows em modo desenvolvimento
npm run build:win       # gera o instalador em dist/ (no Windows)
```

Android (precisa do Android Studio):

```bash
npx cap add android     # só na primeira vez
npx cap sync android
npx cap open android    # abre no Android Studio para rodar no celular/emulador
```

Testes (leem as páginas salvas em `test/fixtures`):

```bash
npm i -D playwright && npx playwright install chromium
node test/run-tests.mjs                          # leitura das páginas + cálculos
npx electron test/electron-e2e.js                # app de Windows contra um "NSA de mentira"
node test/screens.mjs                            # prints da interface em test/shots
```

---

## Estrutura

```
www/                 interface (HTML/CSS/JS puro), igual no Windows e no Android
  js/parser.js       lê as tabelas do NSA (Boletim, Aulas e Faltas, Horário)
  js/calc.js         médias, quanto precisa, faltas por dia, simulador, novidades
  js/nsa-client.js   baixa as páginas usando a sessão do login (inclui os "postbacks" do ASP.NET)
  js/bridge-android.js  login, HTTP, armazenamento e notificações no Android (Capacitor)
  js/app.js          telas
electron/            app de Windows: janela, login, bandeja, notificações
capacitor.config.json  app de Android
.github/workflows/   build automático do .exe e .apk
test/                testes e páginas de exemplo (com nome trocado)
```

### Páginas do NSA usadas

| Dado | Página |
|---|---|
| Menções (todas as séries) | `/alunos/alunos_mencoes.aspx` (+ "EXIBIR BOLETIM" e troca de série no combo) |
| Faltas, limite e frequência | `/alunos/alunos_faltas.aspx` |
| Horário | `/alunos/alunos_horario.aspx` |

São 3 páginas por atualização, mais as outras séries uma vez por dia. Isso dá menos acessos do que você mesmo abrindo o NSA no navegador.

Se o NSA mudar o layout, o lugar para ajustar é o `www/js/parser.js`.

---

## Regras usadas (dá para mudar em Ajustes)

- **Média mínima: 2,0 (R).** Se a escola arredonda a média, use 1,5.
- **Faltas:** o padrão é **por matéria** (até 25% da carga horária de cada uma, igual à coluna "Faltas permitidas" do NSA). Também dá para ver pelo **total da série**.
- Matérias que já deram toda a carga horária aparecem como "encerrada" e não contam para "quantas vezes posso faltar".
- A menção final de verdade é decidida no Conselho de Classe. O app só faz a conta.

## Plano B

Se o login dentro do app der problema, salve as páginas **Boletim**, **Aulas e Faltas** e **Horário** no navegador e use **Ajustes → Importar páginas salvas**. Para salvar, use **Ctrl+S → "Página da Web, completa"**: a opção "somente HTML" pode salvar a série padrão em vez da que está na tela.
