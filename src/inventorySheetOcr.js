import { createWorker } from "tesseract.js";

function normalizar(texto) {
  return String(texto || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9/.,]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokens(texto) {
  const ignorar = new Set(["de","da","do","das","dos","kg","kgs","quilo","quilos","un","uni","unid","unidade","unidades","cx","caixa","caixas"]);
  return normalizar(texto)
    .split(" ")
    .filter(t => t.length >= 2 && !ignorar.has(t) && !/^\d/.test(t));
}

function distancia(a,b) {
  const m=a.length,n=b.length;
  const dp=Array.from({length:m+1},()=>Array(n+1).fill(0));
  for(let i=0;i<=m;i++) dp[i][0]=i;
  for(let j=0;j<=n;j++) dp[0][j]=j;
  for(let i=1;i<=m;i++) for(let j=1;j<=n;j++) {
    dp[i][j]=Math.min(
      dp[i-1][j]+1,
      dp[i][j-1]+1,
      dp[i-1][j-1]+(a[i-1]===b[j-1]?0:1)
    );
  }
  return dp[m][n];
}

function semelhanca(a,b) {
  if(a===b) return 1;
  const max=Math.max(a.length,b.length);
  if(!max) return 0;
  return 1-distancia(a,b)/max;
}

function pontuarProduto(linha, produto) {
  const lt=tokens(linha);
  const pt=tokens(produto.nome);
  if(!lt.length || !pt.length) return 0;

  const scorePalavras=pt.map(p=>Math.max(...lt.map(l=>semelhanca(p,l))));
  const media=scorePalavras.reduce((a,b)=>a+b,0)/scorePalavras.length;
  const exatos=pt.filter(p=>lt.includes(p)).length/pt.length;
  const nome=normalizar(produto.nome);
  const texto=normalizar(linha);
  const bonus=texto.includes(nome)?0.35:0;
  return Math.min(1,media*0.65+exatos*0.35+bonus);
}

function encontrarProduto(linha, produtos) {
  const candidatos=(produtos||[])
    .map(produto=>({produto,score:pontuarProduto(linha,produto)}))
    .filter(x=>x.score>=0.38)
    .sort((a,b)=>b.score-a.score);

  if(!candidatos.length) return {produto:null,confianca:0};
  const primeiro=candidatos[0];
  const segundo=candidatos[1];
  const margem=segundo?primeiro.score-segundo.score:primeiro.score;
  const seguro=primeiro.score>=0.72 || (primeiro.score>=0.55 && margem>=0.08);
  return {
    produto: seguro ? primeiro.produto : primeiro.produto,
    confianca: primeiro.score,
    sugestoes: candidatos.slice(0,3).map(x=>x.produto.nome)
  };
}

function numeroQuantidade(texto) {
  const bruto=String(texto||"").replace(/,/g,".");
  const fracao=bruto.match(/\b(\d+)\s*\/\s*(\d+)\b/);
  if(fracao && Number(fracao[2])!==0) return Number(fracao[1])/Number(fracao[2]);

  const numeros=[...bruto.matchAll(/-?\d+(?:\.\d+)?/g)]
    .map(m=>Number(m[0]))
    .filter(Number.isFinite);

  if(!numeros.length) return "";
  return numeros.at(-1);
}

function quantidadeDepoisProduto(linha, produto) {
  const texto=normalizar(linha);
  const nome=normalizar(produto?.nome);
  if(!nome) return numeroQuantidade(linha);

  const palavrasNome=tokens(nome);
  let fim=-1;
  for(const p of palavrasNome) {
    const idx=texto.lastIndexOf(p);
    if(idx>=0) fim=Math.max(fim,idx+p.length);
  }
  if(fim>=0) {
    const depois=texto.slice(fim);
    const q=numeroQuantidade(depois);
    if(q!=="") return q;
  }
  return numeroQuantidade(linha);
}

function interpretar(texto, produtos) {
  const linhas=String(texto||"")
    .split(/\r?\n/)
    .map(l=>l.replace(/\s+/g," ").trim())
    .filter(l=>l.length>=3);

  const resultado=[];
  const usados=new Set();

  linhas.forEach((linha,indice)=>{
    const assoc=encontrarProduto(linha,produtos);
    if(!assoc.produto) return;
    if(usados.has(assoc.produto.nome)) return;

    const quantidade=quantidadeDepoisProduto(linha,assoc.produto);
    if(quantidade==="") return;

    usados.add(assoc.produto.nome);
    resultado.push({
      id:`${Date.now()}-${indice}-${Math.random().toString(36).slice(2)}`,
      produto:assoc.produto.nome,
      unidade:assoc.produto.unidade||"",
      quantidade:String(quantidade).replace(".",","),
      descricao:linha,
      confianca:assoc.confianca,
      sugestoes:assoc.sugestoes||[]
    });
  });

  return resultado;
}

async function prepararImagem(ficheiro) {
  const imagem=await createImageBitmap(ficheiro);
  try {
    const escala=Math.min(2.2,Math.max(1,3200/Math.max(imagem.width,imagem.height)));
    const canvas=document.createElement("canvas");
    canvas.width=Math.round(imagem.width*escala);
    canvas.height=Math.round(imagem.height*escala);
    const ctx=canvas.getContext("2d");
    ctx.fillStyle="white";
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(imagem,0,0,canvas.width,canvas.height);
    return canvas;
  } finally {
    imagem.close?.();
  }
}

export async function lerFolhaInventario(ficheiro,produtos,onProgress) {
  const worker=await createWorker("por",undefined,{
    logger:m=>{
      if(m.status==="recognizing text") onProgress?.(Number(m.progress||0));
    }
  });

  try {
    const imagem=await prepararImagem(ficheiro);
    const resultados=[];
    const vistos=new Set();

    // A folha semanal está organizada em 4 blocos verticais independentes.
    // Lemos cada bloco separadamente para evitar que o OCR misture linhas entre colunas.
    const margens = [
      [0.02, 0.255],
      [0.245, 0.505],
      [0.495, 0.755],
      [0.745, 0.985]
    ];

    for(let i=0;i<margens.length;i+=1){
      const [inicio,fim]=margens[i];
      const recorte=document.createElement("canvas");
      const x=Math.round(imagem.width*inicio);
      const y=Math.round(imagem.height*0.055);
      const largura=Math.round(imagem.width*(fim-inicio));
      const altura=Math.round(imagem.height*0.88);

      recorte.width=Math.max(1,Math.round(largura*2));
      recorte.height=Math.max(1,Math.round(altura*2));

      const ctx=recorte.getContext("2d");
      ctx.fillStyle="white";
      ctx.fillRect(0,0,recorte.width,recorte.height);
      ctx.drawImage(imagem,x,y,largura,altura,0,0,recorte.width,recorte.height);

      await worker.setParameters({tessedit_pageseg_mode:"6"});
      const {data}=await worker.recognize(recorte);
      const linhas=interpretar(data.text,produtos);

      linhas.forEach(linha=>{
        if(vistos.has(linha.produto)) return;
        vistos.add(linha.produto);
        resultados.push({
          ...linha,
          id:`${linha.id}-c${i+1}`,
          coluna:i+1
        });
      });

      onProgress?.((i+1)/margens.length);
    }

    return resultados.sort((a,b)=>a.coluna-b.coluna || String(a.produto).localeCompare(String(b.produto),"pt-PT"));
  } finally {
    await worker.terminate();
  }
}
