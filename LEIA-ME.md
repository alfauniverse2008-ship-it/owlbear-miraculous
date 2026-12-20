# Miraculous - Transformações (extensão do Owlbear Rodeo)

## Como colocar no ar
O Owlbear precisa de um link público para a pasta. O jeito mais fácil e grátis:
1. Crie um repositório no GitHub e suba todos estes arquivos na raiz.
2. Settings > Pages > Deploy from branch (main). Seu link vira https://SEU-USUARIO.github.io/NOME-DO-REPO/
   (alternativa: arrastar a pasta em app.netlify.com/drop)
3. No Owlbear Rodeo: perfil > Extensions > Add Extension, e cole
   https://SEU-USUARIO.github.io/NOME-DO-REPO/manifest.json

## Como usar (mestre)
1. Suba as imagens (herói normal, transformado, Kwami, ícones) na sua biblioteca do Owlbear (Assets).
2. Dê nomes diferentes aos tokens dos Kwamis no mapa.
3. Painel Miraculous > aba Miraculous: crie cada Miraculous (nome, cor do brilho, ícone).
4. Selecione o token do herói > aba Herói selecionado: escolha o Miraculous, a imagem transformada e o token do Kwami.
   Com 2 Miraculous no mesmo herói, aparece a Fusão.
5. Clique com o botão direito no herói > Miraculous: transformar.

Regras: sem o Kwami visível no mapa, não transforma. Fusão exige os dois Kwamis no mapa.
O mestre precisa estar online (é a conta dele que aplica a mudança, assim os jogadores também podem transformar).

## Som
Toca para todos junto com a animação. Por padrão é um som mágico gerado pela própria extensão.
Para usar um som seu (por exemplo, o da série), coloque um arquivo chamado transformacao.mp3 na mesma pasta do manifest.json.
Cada pessoa ajusta o próprio volume no painel Miraculous (o botão Testar toca o som).

Frase: cada Miraculous (e a fusão) pode ter uma frase, ex.: "Tikki, transformar!". Ela aparece no menu do clique direito, no botão de escolha e como aviso na tela de todos durante a transformação.

Som: assets/transformacao.mp3 toca na transformação e na destransformação. Para trocar, substitua o arquivo mantendo o nome.

Novo formato (Kwami fixo): na aba Miraculous, cada Miraculous tem o seu Kwami (um token do mapa). No herói, o mestre só liga "Tem" e escolhe a imagem transformada de cada Miraculous. Os jogadores veem todos os Miraculous criados na aba deles e quais o herói tem.

Outros tipos de transformação: ao criar um Miraculous, marque "Sem Kwami". Ele transforma sem precisar de token no mapa.
Kwami recolocado: se você apagar o token do Kwami e colocar de novo com o mesmo nome, o mapa reconhece como o mesmo.
Revele-se: clicando no token do Kwami aparece "<Kwami>, revele-se" (frase editável, forma revelada opcional).
Gimmi (só os Kwamis Tikki + Plagg): configure na aba Miraculous. No herói que tem os dois Miraculous aparece "Gimmi, revele-se": os Kwamis se fundem, o grande símbolo (assets/simbolo.png) aparece embaixo e o mapa vira espaço até você encerrar.
Fusão dos Miraculous (joaninha + gato): outra transformação, que une os poderes dos dois. Escolha a imagem da fusão no herói; ela aparece ao clicar nele. Gimmi e fusão não podem estar ativas ao mesmo tempo.

Brilhos: os sprites de brilho, estrelas, espirais e nebulosa em assets/fx vêm do Kenney Particle Pack (licença CC0, uso livre), tingidos em 8 cores + branco.
IMPORTANTE ao subir no GitHub: o upload pelo navegador aceita no máximo 100 arquivos por vez. Suba primeiro só a pasta "assets" (87 arquivos) e depois os outros arquivos soltos.
