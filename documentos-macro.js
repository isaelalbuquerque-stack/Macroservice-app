// Nota e orçamento compartilham a mesma folha, com dados do documento aberto.
function identificacaoMacro(campos) {
  return '<dl class="doc-ident">'+campos.filter(([,v])=>v!==undefined&&v!==null&&v!=="").map(([k,v])=>
    `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")+'</dl>';
}
function tabelaMacro(titulo,rotulo,linhas){
  if(!linhas.length)return "";
  return `<table class="doc-tabela"><thead><tr><th scope="col">${esc(titulo)}</th><th scope="col">${esc(rotulo)}</th></tr></thead><tbody>
    ${linhas.map(l=>`<tr><td><b>${esc(l.nome)}</b>${l.detalhe?`<small>${esc(l.detalhe)}</small>`:""}</td><td>${esc(l.valor)}</td></tr>`).join("")}</tbody></table>`;
}
function resumoMacro(linhas,rotulo,valor){
  return `<div class="doc-resumo">${linhas.map(([k,v])=>`<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join("")}
    <div class="doc-total"><strong>${esc(rotulo)}</strong><b>${esc(valor)}</b></div></div>`;
}
function observacaoMacro(titulo,obs){
  return obs?`<section class="doc-obs"><h3>${esc(titulo)}</h3><p>${esc(obs)}</p></section>`:"";
}
function folhaMacro(titulo,numero,data,campos,corpo){
  return `<article class="macro-doc" id="macroDocumento"><img class="doc-cabecalho" width="1024" height="386" src="cabecalho-macroservice.webp" alt="MACROSERVICE – Inteligência Automotiva | Serviços da oficina e contato em Juruti, PA">
  <div class="doc-miolo"><header class="doc-titulo"><h2>${esc(titulo)}</h2><div><b>${esc(numero)}</b><span>Emissão: ${esc(data)}</span></div></header>
  ${identificacaoMacro(campos)}${corpo}</div><footer class="doc-rodape"><b>MACROSERVICE <span>/ Inteligência Automotiva</span></b><span>Juruti - PA</span></footer></article>`;
}
function abrirFolhaMacro({titulo,numero,data,campos,corpo,pix,voltar}) {
  moduleTitle.textContent=titulo;moduleSubtitle.textContent="Visualização do documento";
  $("#backBtn").onclick=voltar;
  moduleContent.innerHTML=folhaMacro(titulo,numero,data,campos,corpo)+
    `<div class="actions doc-acoes"><button type="button" class="primary-btn" id="imprimirDocumento">Imprimir / Salvar PDF</button>${pix?'<button class="secondary-btn" id="copiarPixNota">Copiar Pix</button>':""}</div><div id="retornoDocumento" role="status"></div>`;
  $("#imprimirDocumento").onclick=async e=>{
    const botao=e.currentTarget, img=moduleContent.querySelector(".doc-cabecalho");botao.disabled=true;
    try{
      await img.decode();if(!img.isConnected)return;
      const original=document.title;
      document.title="MACROSERVICE - "+titulo+" - "+numero;
      window.addEventListener("afterprint",()=>{document.title=original;},{once:true});
      window.print();
    }catch{if(img.isConnected)$("#retornoDocumento").textContent="Não foi possível abrir o cabeçalho. Reabra o app e tente novamente.";}
    finally{botao.disabled=false;}
  };
  if(pix)$("#copiarPixNota").onclick=async()=>{
    const retorno=$("#retornoDocumento");
    try{await navigator.clipboard.writeText(pix);retorno.textContent="Pix copiado.";}
    catch{retorno.innerHTML='<label>Selecione e copie o código Pix<textarea readonly></textarea></label>';const campo=retorno.querySelector("textarea");campo.value=pix;campo.focus();campo.select();}
  };
  window.scrollTo(0,0);
}
function mostrarOrcamentoMacro(doc) {
  const usuario=getSession();if(!usuario||(usuario.role!=="admin"&&usuario.id!==doc.clienteId))return renderHome();
  let corpo="", subtotais=[];
  for(const peca of [false,true]){
    const itens=(doc.itens||[]).filter(i=>(i.tipo==="Peça")===peca);
    if(!itens.length)continue;
    let subtotal=0;
    const linhas=itens.map(i=>{
      const qtd=Number(i.qtd??1),centavos=i.valor==null?null:Math.round(Number(i.valor)*100);
      const total=centavos==null?null:Math.round(centavos*qtd);subtotal+=total??0;
      return {nome:i.nome,detalhe:[quantidadePreco(qtd)+(i.unidade?" "+i.unidade:"")+" × "+(centavos==null?"a cotar":money(centavos/100)),i.ofertaWeb?.produto].filter(Boolean).join(" · "),valor:total==null?"A cotar":money(total/100)};
    });
    corpo+=tabelaMacro(peca?"Peças e materiais":"Serviços orçados",peca?"Valor das peças":"Mão de obra",linhas);
    subtotais.push([peca?"Subtotal de peças":"Subtotal de serviços",money(subtotal/100)]);
  }
  corpo+=resumoMacro(subtotais,"Total do orçamento",money(doc.total))+observacaoMacro("Observações do orçamento",doc.obs);
  abrirFolhaMacro({titulo:"Orçamento",numero:"ORÇ "+String(doc.id),data:doc.data||"—",
    campos:[["Cliente",doc.cliente],["Veículo",[doc.veiculo,doc.motor].filter(Boolean).join(" ")],["Placa",doc.placa],
      ["Ano / combustível",[doc.anoFipe,doc.combustivel].filter(Boolean).join(" / ")],["Telefone",doc.telefone],
      ["FIPE",[doc.fipe,doc.fipeValorTexto].filter(Boolean).join(" · ")]],corpo,
    voltar:()=>showModule(usuario.role==="admin"?"historico":"meusOrcamentos")});
}
function verNota(nota){
  if(!nota||getSession()?.role!=="admin")return renderHome();
  const t=totaisNota(nota.linhas),rs=n=>money(n/100);
  let corpo="";
  for(const tipo of ["Serviço","Peça"]){
    const itens=nota.linhas.filter(l=>l.tipo===tipo);
    corpo+=tabelaMacro(tipo==="Peça"?"Peças e materiais":"Serviços realizados",tipo==="Peça"?"Valor das peças":"Mão de obra",itens.map(l=>({
      nome:l.nome,detalhe:[quantidadePreco(l.qtd)+(l.unidade?" "+l.unidade:""),l.centavos===null?"Sem valor informado":rs(l.centavos)].join(" × ")+" · "+(situacoesNota[l.situacao]||""),
      valor:l.centavos===null?"A informar":rs(Math.round(l.qtd*l.centavos))})));
  }
  const linhas=[["Subtotal de peças e materiais",rs(t.pecas)],["Subtotal de serviços e mão de obra",rs(t.servicos)],["Total de peças e serviços"+(t.pendentes?" com valor informado":""),rs(t.geral)]];
  if(t.informativo)linhas.push(["Somente informativo",rs(t.informativo)]);
  if(t.pago)linhas.push(["Já pago",rs(t.pago)]);
  if(t.pendentes)linhas.push(["Itens sem valor informado",String(t.pendentes)]);
  corpo+=resumoMacro(linhas,"Valor a cobrar",rs(t.cobrar));
  if(nota.pix)corpo+=`<section class="doc-pix"><div><h3>Pagamento via Pix</h3><p>Escaneie o QR Code pelo aplicativo do seu banco.</p><small>Chave Pix (CNPJ): 69.940.143/0001-80</small></div>${imagemPixNota(nota.pix)}</section>`;
  corpo+=observacaoMacro("Diagnóstico, observações e recomendações",nota.obs);
  abrirFolhaMacro({titulo:"Nota de serviço",numero:"NS "+String(nota.id).slice(0,8).toUpperCase(),data:new Date(nota.data).toLocaleDateString("pt-BR"),
    campos:[["Cliente",nota.cliente],["Veículo",nota.veiculo],["Ano / cor",nota.anoCor],["Placa",nota.placa],["Quilometragem",nota.km!==""&&nota.km!=null?Number(nota.km).toLocaleString("pt-BR")+" km":""]],
    corpo,pix:nota.pix,voltar:()=>showModule("historico")});
}
