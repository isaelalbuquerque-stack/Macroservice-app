const situacoesNota = {cobrar:"Cobrar", pago:"Já pago", informativo:"Somente informativo"};
const pixOficina = {chave:"69940143000180", nome:"MACROSERVICE", cidade:"JURUTI"};

function totaisNota(linhas) {
  const totais={pecas:0,servicos:0,geral:0,cobrar:0,pago:0,informativo:0,pendentes:0,semCobranca:0};
  for (const l of linhas) {
    if (l.centavos===null) {
      totais.pendentes++;
      if (l.situacao==="cobrar") totais.semCobranca++;
      continue;
    }
    const valor=Math.round(l.centavos*l.qtd);
    totais[l.tipo==="Peça"?"pecas":"servicos"]+=valor;
    totais[l.situacao]+=valor;
    totais.geral+=valor;
  }
  return totais;
}

function resumoNota(t) {
  const total=(label,v)=>`<div class="split"><span>${label}</span><strong>${money(v/100)}</strong></div>`;
  return `<div class="nota-totais">${total("Peças e materiais",t.pecas)}${total("Serviços e mão de obra",t.servicos)}
    ${total("Total de peças e serviços"+(t.pendentes?" com valor informado":""),t.geral)}
    ${t.informativo?total("Somente informativo",t.informativo):""}${t.pago?total("Já pago",t.pago):""}
    ${t.pendentes?`<small>${t.pendentes} item(ns) sem valor informado.</small>`:""}
    <div class="nota-saldo split"><b>${t.semCobranca?"A cobrar até agora":"Valor a cobrar"}</b><strong>${money(t.cobrar/100)}</strong></div></div>`;
}

function payloadPixNota(centavos) {
  if (!Number.isSafeInteger(centavos) || centavos<=0) return "";
  const campo=(id,valor)=>id+String(valor.length).padStart(2,"0")+valor;
  const recebedor=campo("00","br.gov.bcb.pix")+campo("01",pixOficina.chave);
  const valor=(centavos/100).toFixed(2);
  if (valor.length>13) throw Error("Valor excede o limite do campo Pix.");
  const base=campo("00","01")+campo("26",recebedor)+campo("52","0000")+campo("53","986")+campo("54",valor)+
    campo("58","BR")+campo("59",pixOficina.nome)+campo("60",pixOficina.cidade)+campo("62",campo("05","***"))+"6304";
  let crc=0xffff;
  for (const ch of base) {
    crc ^= ch.charCodeAt(0)<<8;
    for (let i=0;i<8;i++) crc=((crc<<1)^((crc&0x8000)?0x1021:0))&0xffff;
  }
  return base+crc.toString(16).toUpperCase().padStart(4,"0");
}

function imagemPixNota(payload) {
  const qr=new QRCodeMacro(0,0); // Correção de erro M
  qr.addData(payload);qr.make();
  const tamanho=qr.getModuleCount(), trilha=[];
  for (let y=0;y<tamanho;y++) {
    for (let x=0;x<tamanho;x++) {
      if (qr.isDark(y,x)) trilha.push("M"+(x+4)+" "+(y+4)+"h1v1h-1z");
    }
  }
  return `<svg class="nota-qr" role="img" aria-label="QR Code Pix da Macroservice" viewBox="0 0 ${tamanho+8} ${tamanho+8}" shape-rendering="crispEdges" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="white"/><path fill="black" d="${trilha.join("")}"/></svg>`;
}

function opcoesNota(obj,selecionado) {
  return Object.entries(obj).map(([v,n])=>`<option value="${esc(v)}" ${v===selecionado?"selected":""}>${esc(n)}</option>`).join("");
}

function montarNota(base) {
  if (getSession()?.role!=="admin") return renderHome();
  const disponiveis=tabelaOficina();
  moduleTitle.textContent="Nova nota de serviço";
  moduleSubtitle.textContent=base?"A partir do documento do histórico":"Peças, serviços e pagamento";
  $("#backBtn").onclick=base?()=>showModule("historico"):renderHome;
  const linhas=(base?.itens || []).map(i=>({tipo:i.tipo==="Peça"?"Peça":"Serviço",nome:i.nome,
    qtd:i.qtd??1,centavos:i.valor==null?null:Math.round(i.valor*100),situacao:"cobrar",unidade:i.unidade||""}));
  moduleContent.innerHTML=`<form class="form-grid" id="formNota">
    <div class="two-cols"><label>Cliente<input id="notaCliente" list="notaClientes" maxlength="200" required></label>
    <datalist id="notaClientes">${store.get("macro_clientes").map(c=>`<option value="${esc(c.nome)}"></option>`).join("")}</datalist>
    <label>Veículo<input id="notaVeiculo" maxlength="200" required placeholder="Modelo, motor e ano"></label></div>
    <div class="two-cols"><label>Placa<input id="notaPlaca" maxlength="8"></label><label>Quilometragem (km)<input id="notaKm" type="number" min="0" step="1"></label></div>
    ${disponiveis.length?`<label>Item da tabela da oficina<select id="notaTabela"><option value="">Selecione</option>${opcoesDosItens(disponiveis)}</select></label>
    <button type="button" class="secondary-btn" id="incluirTabelaNota">Incluir item da tabela</button>`:""}
    <div class="section-list" id="linhasNota"></div>
    <div class="actions"><button type="button" class="secondary-btn" id="addNotaServico">Adicionar serviço</button>
    <button type="button" class="secondary-btn" id="addNotaPeca">Adicionar peça</button></div>
    <section id="previaNota" aria-live="polite"></section>
    <label>Diagnóstico, observações e recomendações<textarea id="notaObs" rows="4"></textarea></label>
    <p id="notaErro" role="status"></p><button class="primary-btn" id="salvarNota">Salvar nota de serviço</button></form>`;
  $("#notaCliente").value=base?.cliente||"";
  $("#notaVeiculo").value=[base?.veiculo,base?.motor,base?.anoFipe].filter(Boolean).join(" ");
  $("#notaPlaca").value=base?.placa||"";
  $("#notaObs").value=[base?.obs,base?.resumoCliente || [base?.diagnostico,base?.execucao,base?.recomendacoes].filter(Boolean).join("\n")].filter(Boolean).join("\n");
  const lista=$("#linhasNota"), erro=$("#notaErro");
  function desenharLinhas() {
    lista.innerHTML=linhas.map((l,i)=>`<fieldset class="list-card form-grid"><legend>${esc(l.tipo)} ${i+1}</legend>
      <label>Descrição<input data-nome="${i}" maxlength="250" required value="${esc(l.nome)}"></label>
      <div class="two-cols"><label>Quantidade${l.unidade?" · "+esc(l.unidade):""}<input data-qnota="${i}" inputmode="decimal" required value="${esc(String(l.qtd??"").replace(".",","))}"></label>
      <label>Valor unitário (R$)<input data-vnota="${i}" inputmode="decimal" placeholder="Sem valor informado" value="${l.centavos===null?"":(l.centavos/100).toFixed(2).replace(".",",")}"></label></div>
      <label>Situação<select data-situacao="${i}">${opcoesNota(situacoesNota,l.situacao)}</select></label>
      <div class="split"><b data-subnota="${i}"></b><button type="button" class="link-btn" data-tirar="${i}">Retirar</button></div></fieldset>`).join("");
    recalcular();
  }
  function recalcular() {
    const validas=linhas.filter(l=>Number.isFinite(l.qtd)&&l.qtd>0 && (l.centavos===null||Number.isSafeInteger(l.centavos)));
    lista.querySelectorAll("[data-subnota]").forEach((el,i)=>{
      const l=linhas[i], valor=l.centavos===null?NaN:Math.round(l.centavos*l.qtd);
      el.textContent=Number.isFinite(valor)&&l.qtd>0?money(valor/100):"Sem valor informado";
    });
    $("#previaNota").innerHTML=resumoNota(totaisNota(validas));
  }
  function adicionar(tipo) {
    linhas.push({tipo,nome:"",unidade:"",qtd:1,centavos:null,situacao:"cobrar"});desenharLinhas();
    lista.querySelector(`[data-nome="${linhas.length-1}"]`).focus();
  }
  $("#addNotaServico").onclick=()=>adicionar("Serviço"); $("#addNotaPeca").onclick=()=>adicionar("Peça");
  if ($("#incluirTabelaNota")) $("#incluirTabelaNota").onclick=()=>{
    const id=$("#notaTabela").value;
    if (!id) return;
    for (const l of linhasEstimativa(disponiveis,[[id,1]])) {
      linhas.push({tipo:l.tipo==="peca"?"Peça":"Serviço",nome:l.nome,unidade:l.unidade,qtd:l.qtd,centavos:l.centavos,situacao:"cobrar"});
    }
    desenharLinhas();
  };
  lista.oninput=e=>{
    const el=e.target, d=el.dataset;
    if (d.nome!==undefined) linhas[d.nome].nome=el.value;
    if (d.qnota!==undefined) {
      const n=numeroPreco(el.value,3), ok=n>0&&n<=999999;
      el.setCustomValidity(ok?"":"Informe uma quantidade positiva com até três casas decimais.");
      linhas[d.qnota].qtd=ok?n:NaN;
    }
    if (d.vnota!==undefined) {
      const n=el.value.trim()?numeroPreco(el.value,2):null, ok=n===null||(Number.isFinite(n)&&n<=999999.99);
      el.setCustomValidity(ok?"":"Informe um valor de até R$ 999.999,99 com até duas casas decimais.");
      linhas[d.vnota].centavos=n===null?null:ok?Math.round(n*100):NaN;
    }
    if (d.situacao!==undefined) linhas[d.situacao].situacao=el.value;
    erro.textContent="";recalcular();
  };
  lista.onclick=e=>{
    const i=e.target.dataset.tirar;
    if (i!==undefined) {linhas.splice(Number(i),1);desenharLinhas();}
  };
  const form=$("#formNota");
  form.onsubmit=e=>{
    e.preventDefault();
    if (!linhas.length) {erro.textContent="Adicione ao menos um serviço ou peça.";return;}
    const cliente=$("#notaCliente").value.trim(),veiculo=$("#notaVeiculo").value.trim();
    if (!cliente||!veiculo||linhas.some(l=>!l.nome.trim() || !Number.isFinite(l.qtd)||l.qtd<=0 ||
          (l.centavos!==null&&!Number.isSafeInteger(l.centavos)))) {
      erro.textContent="Confira o cliente, o veículo, a descrição, a quantidade e o valor de cada item.";return;
    }
    const totais=totaisNota(linhas);
    if (!Number.isSafeInteger(totais.geral)) {erro.textContent="Total da nota fora do limite.";return;}
    if (totais.semCobranca) {erro.textContent="Informe o preço de cada item marcado para cobrar.";return;}
    try {
      const agora=new Date(), nota={id:crypto.randomUUID(),data:agora.toISOString(),cliente,veiculo,
        placa:normalizePlate($("#notaPlaca").value),km:$("#notaKm").value,obs:$("#notaObs").value.trim(),
        linhas:linhas.map(l=>({...l,nome:l.nome.trim()})),pix:payloadPixNota(totais.cobrar)};
      const notas=store.get("macro_notas_servico",[]);
      notas.unshift(nota);store.set("macro_notas_servico",notas);
      verNota(nota);
    } catch(err) {erro.textContent="Não foi possível concluir a nota. "+err.message;}
  };
  desenharLinhas();
}

function verNota(nota) {
  if (getSession()?.role!=="admin") return renderHome();
  moduleTitle.textContent="Nota de serviço";moduleSubtitle.textContent=nota.cliente;
  $("#backBtn").onclick=()=>showModule("historico");
  const t=totaisNota(nota.linhas), data=new Date(nota.data).toLocaleDateString("pt-BR");
  moduleContent.innerHTML=`<article class="nota-folha" id="notaEmitida">
    <header><b>MACROSERVICE</b><span>Inteligência Automotiva · Juruti, PA</span>
    <h2>Nota de serviço</h2><span>NS ${esc(nota.id.slice(0,8).toUpperCase())} · ${esc(data)}</span></header>
    <p><strong>${esc(nota.cliente)}</strong><br>${esc(nota.veiculo)}${nota.placa?" · "+esc(nota.placa):""}${nota.km?" · "+esc(Number(nota.km).toLocaleString("pt-BR"))+" km":""}</p>
    ${["Serviço","Peça"].map(tipo=>{
      const itens=nota.linhas.filter(l=>l.tipo===tipo);
      if (!itens.length) return "";
      return `<section><h3>${tipo==="Peça"?"Peças e materiais":"Serviços realizados"}</h3>${itens.map(l=>`<div class="nota-item"><div><b>${esc(l.nome)}</b>
        <small>${quantidadePreco(l.qtd)} ${esc(l.unidade||"")} × ${l.centavos===null?"sem valor informado":money(l.centavos/100)} · ${situacoesNota[l.situacao]}</small></div>
        <strong>${l.centavos===null?"A informar":money(Math.round(l.qtd*l.centavos)/100)}</strong></div>`).join("")}</section>`;
    }).join("")}${resumoNota(t)}
    ${nota.obs?`<section><h3>Observações e diagnóstico</h3><p class="nota-obs">${esc(nota.obs)}</p></section>`:""}
    ${nota.pix?`<section class="nota-pix">${imagemPixNota(nota.pix)}<div><h3>Pagamento via Pix</h3>
      <b>${money(t.cobrar/100)}</b><p>Chave CNPJ<br>69.940.143/0001-80</p></div></section>`:""}</article>
    <div class="actions nota-acoes"><button class="primary-btn" id="imprimirNota">Imprimir / Salvar PDF</button>
    ${nota.pix?'<button class="secondary-btn" id="copiarPixNota">Copiar Pix</button>':""}</div>
    <div id="retornoNota" role="status"></div>`;
  $("#imprimirNota").onclick=()=>window.print();
  if (nota.pix) $("#copiarPixNota").onclick=async()=>{
    const retorno=$("#retornoNota");
    try {await navigator.clipboard.writeText(nota.pix); retorno.textContent="Pix copiado.";}
    catch {retorno.innerHTML='<label>Selecione e copie o código Pix<textarea readonly></textarea></label>';const campo=retorno.querySelector("textarea");campo.value=nota.pix;campo.focus();campo.select();}
  };
}
