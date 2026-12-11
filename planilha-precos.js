// Lê somente as duas abas do modelo da oficina. O arquivo permanece neste aparelho.
async function lerAbasPrecos(arquivo) {
  const invalida = () => Error("Escolha a planilha .xlsx da Macroservice com as abas Serviços e Peças e materiais.");
  if (!/\.xlsx$/i.test(arquivo.name) || arquivo.size > 5 * 1024 * 1024) throw invalida();
  const bytes = new Uint8Array(await arquivo.arrayBuffer()), dados = new DataView(bytes.buffer);
  const u16 = p => dados.getUint16(p,true), u32 = p => dados.getUint32(p,true);
  const decoder = new TextDecoder();
  let fim = bytes.length - 22;
  while (fim >= Math.max(0,bytes.length-65557) && u32(fim) !== 0x06054b50) fim--;
  if (fim < Math.max(0,bytes.length-65557)) throw invalida();
  const entradas = new Map(), total = u16(fim+10);
  let pos = u32(fim+16);
  if (total > 2000) throw invalida();
  for (let i=0;i<total;i++) {
    if (pos+46 > fim || u32(pos)!==0x02014b50) throw invalida();
    const tamanho = u16(pos+28);
    const nome = decoder.decode(bytes.subarray(pos+46,pos+46+tamanho));
    entradas.set(nome,{pos:u32(pos+42),metodo:u16(pos+10),comprimido:u32(pos+20),tamanho:u32(pos+24)});
    pos += 46+tamanho+u16(pos+30)+u16(pos+32);
  }
  async function xml(caminho) {
    const arq = entradas.get(caminho);
    if (!arq || arq.tamanho > 5*1024*1024 || u32(arq.pos)!==0x04034b50) throw invalida();
    const inicio = arq.pos+30+u16(arq.pos+26)+u16(arq.pos+28);
    if (inicio+arq.comprimido>fim || ![0,8].includes(arq.metodo)) throw invalida();
    let fluxo = new Blob([bytes.subarray(inicio,inicio+arq.comprimido)]).stream();
    if (arq.metodo===8) fluxo = fluxo.pipeThrough(new DecompressionStream("deflate-raw"));
    const reader=fluxo.getReader(), pedacos=[];
    let soma=0;
    while (true) {
      const {done,value}=await reader.read();
      if (done) break;
      soma+=value.length;
      if (soma>arq.tamanho) { await reader.cancel(); throw invalida(); }
      pedacos.push(value);
    }
    if (soma!==arq.tamanho) throw invalida();
    const doc=new DOMParser().parseFromString(await new Blob(pedacos).text(),"application/xml");
    if (doc.getElementsByTagName("parsererror").length) throw invalida();
    return doc;
  }
  const elementos = (el,nome) => [...el.getElementsByTagNameNS("*",nome)];
  const livro=await xml("xl/workbook.xml"), rels=await xml("xl/_rels/workbook.xml.rels");
  const destinos=new Map(elementos(rels,"Relationship").filter(el=>el.getAttribute("TargetMode")!=="External")
    .map(el=>[el.getAttribute("Id"),new URL(el.getAttribute("Target"),"https://arquivo.invalid/xl/").pathname.slice(1)]));
  const textos = el => elementos(el,"t").map(t=>t.textContent).join("");
  const strings=entradas.has("xl/sharedStrings.xml") ? elementos(await xml("xl/sharedStrings.xml"),"si").map(textos) : [];
  const rows=[];
  for (const [aba,tipo] of [["Serviços","servico"],["Peças e materiais","peca"]]) {
    const sheet=elementos(livro,"sheet").find(el=>el.getAttribute("name")===aba);
    if (!sheet) throw invalida();
    const id=sheet.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships","id");
    const plan=await xml(destinos.get(id));
    let colunas=null;
    for (const row of elementos(plan,"row")) {
      const valores={};
      for (const cell of elementos(row,"c")) {
        const col=cell.getAttribute("r")?.match(/^[A-Z]+/)?.[0];
        const raw=elementos(cell,"v")[0]?.textContent ?? "";
        const ct=cell.getAttribute("t");
        valores[col]=ct==="s" ? strings[Number(raw)] ?? "" : ct==="inlineStr" ? textos(cell) : raw;
      }
      if (!colunas) {
        const cab=Object.fromEntries(Object.entries(valores).map(([col,v])=>[v.trim(),col]));
        if (cab.Item && cab["Preço aprovado (R$)"] && cab["Referência (R$)"] && cab.Unidade && cab["Veículo de referência"]) colunas=cab;
        continue;
      }
      const campo = n => (valores[colunas[n]] || "").trim();
      const nome=campo("Item");
      if (!nome) continue;
      const lerValor = n => {
        const v=campo(n);
        if (!v) return null;
        const numero=numeroPreco(v,2);
        if (!Number.isFinite(numero) || numero>999999.99) throw Error("Confira o valor de "+n+" em “"+nome+"” na aba "+aba+".");
        return Math.round(numero*100);
      };
      const observacao=campo("Observação");
      rows.push({tipo,nome,unidade:campo("Unidade") || "unidade",aplicacao:campo("Veículo de referência"),
        categoria:campo("Categoria"),origem:campo("Origem do valor"),observacao,referencia:lerValor("Referência (R$)"),
        aprovado:lerValor("Preço aprovado (R$)"),historico:/não usar como preço de venda/i.test(observacao)});
      if (rows.length>2000) throw Error("A planilha comporta até 2.000 itens por importação.");
    }
    if (!colunas) throw invalida();
  }
  if (!rows.length) throw invalida();
  return rows;
}

function identidadePreco(item) {
  return [item.tipo,item.nome,item.aplicacao,item.unidade].map(v=>textoOrc(v)).join("|");
}

function revisarPlanilha() {
  if (getSession()?.role!=="admin") return renderHome();
  moduleTitle.textContent="Preços da planilha";
  moduleSubtitle.textContent="Revisão da oficina";
  $("#backBtn").onclick=()=>showModule("tabelaPrecos");
  moduleContent.innerHTML=`<div class="form-grid"><label>Planilha de preços (.xlsx)
    <input id="arquivoPrecos" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></label>
    <p class="notice">Confira as referências e preencha os preços de venda que deseja levar à tabela da oficina.</p>
    <div id="arquivoEstado" role="status"></div><form class="form-grid" id="revisaoPlanilha"></form></div>`;
  const form=$("#revisaoPlanilha"), aviso=$("#arquivoEstado"), arquivo=$("#arquivoPrecos");
  const chave=chavePreco("planilha");
  let linhas=store.get(chave,[]);
  function desenhar() {
    form.innerHTML="";
    if (!linhas.length) return;
    const itens=tabelaOficina();
    const existentes=new Map(itens.map(i=>[identidadePreco(i),i]));
    const html=linhas.map((l,i)=>{
      const item=existentes.get(identidadePreco(l));
      const atual=item && item.centavos!==null ? " · Na tabela: "+money(item.centavos/100) : "";
      return `<div class="list-card form-grid"><strong>${esc(l.nome)}</strong>
        <small>${esc([l.categoria,l.aplicacao,l.unidade].filter(Boolean).join(" · "))}</small>
        <span>Referência: ${l.referencia===null?"A cotar":money(l.referencia/100)}${esc(atual)}</span>
        <small>${esc([l.origem,l.observacao].filter(Boolean).join(" · "))}</small>
        ${l.historico?"<strong>Somente histórico</strong>":`<label>Preço aprovado (R$)
        <input data-preco-plan="${i}" inputmode="decimal" placeholder="Sem aprovação" value="${l.aprovado===null?"":(l.aprovado/100).toFixed(2).replace(".",",")}"></label>`}</div>`;
    }).join("");
    form.innerHTML=`<p>${linhas.length} itens na planilha</p><button class="primary-btn">Aplicar preços preenchidos</button>${html}<button class="primary-btn">Aplicar preços preenchidos</button>`;
  }
  arquivo.onchange=async()=>{
    if (!arquivo.files.length) return;
    arquivo.disabled=true;
    try {
      const novas=await lerAbasPrecos(arquivo.files[0]);
      if (!form.isConnected) return;
      store.set(chave,novas); linhas=novas; desenhar(); aviso.textContent="Planilha carregada. Confira os valores antes de aplicar.";
    } catch(e) { aviso.textContent=e instanceof RangeError?"Arquivo .xlsx inválido.":e.message; }
    finally { arquivo.disabled=false; arquivo.value=""; }
  };
  form.onsubmit=e=>{
    e.preventDefault();
    const rascunho=lerRascunho() || {base:tabelaPublicada(),itens:tabelaPublicada().itens};
    const itens=rascunho.itens.slice();
    const porChave=new Map();
    itens.forEach((item,index)=>{const k=identidadePreco(item);porChave.set(k,porChave.has(k)?-1:index);});
    const vistos=new Set();
    let inseridos=0,atualizados=0;
    try {
      for (const input of form.querySelectorAll("[data-preco-plan]")) {
        if (!input.value.trim()) continue;
        const l=linhas[Number(input.dataset.precoPlan)],valor=numeroPreco(input.value,2);
        if (!Number.isFinite(valor)||valor>999999.99) {input.focus();throw Error("Confira o preço de "+l.nome+".");}
        const centavos=Math.round(valor*100), k=identidadePreco(l), indice=porChave.get(k);
        if (vistos.has(k)||indice===-1) throw Error("Há itens repetidos para "+l.nome+" nesta aplicação. Revise a planilha e a tabela.");
        vistos.add(k);
        if (indice===undefined) {
          itens.push({id:crypto.randomUUID(),nome:l.nome,tipo:l.tipo,unidade:l.unidade,aplicacao:l.aplicacao,centavos,componentes:[]});
          inseridos++;
        } else if (itens[indice].centavos!==centavos) {
          itens[indice]={...itens[indice],centavos}; atualizados++;
        }
      }
      if (!vistos.size) throw Error("Preencha pelo menos um preço aprovado.");
      if (inseridos+atualizados===0) {aviso.textContent="Os preços preenchidos já estão na tabela.";aviso.scrollIntoView();return;}
      if (atualizados && !confirm("Atualizar "+atualizados+" preço(s) existente(s) e incluir "+inseridos+" novo(s)?")) return;
      store.set(chavePreco("rascunho"),{base:rascunho.base,itens});
      showModule("tabelaPrecos");
      $("#estadoPrecos").textContent=inseridos+" item(ns) incluído(s), "+atualizados+" atualizado(s). Publique quando quiser liberar os preços para os clientes.";
    } catch(err) {aviso.textContent=err.message;aviso.scrollIntoView();}
  };
  desenhar();
}
