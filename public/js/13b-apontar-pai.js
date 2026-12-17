// =====================================================================================================================
// 13b — 🧩 Hierarquia no ⏱ Apontar (2026-10-27, a pedido do usuário: "melhore a visualização dos tickets que possuem
// pai — inclusive quando possui mais de um nível fica difícil visualizar nessa tela —, e facilite a atribuição de um
// ticket a um épico ou história").
//
// Três peças, todas sobre o mesmo mapa de ancestrais que o /api/vencimentos devolve (`dados.pais`, até 4 níveis):
//  1. 🧭 o CAMINHO no cartão: uma linha por nível, recuada ("Épico › História › este"), cada chave abre a ficha 🔍;
//  2. 🧩 AGRUPAR POR ÉPICO/PAI (chip ao lado da Lista): dentro de cada projeto, um bloco por ticket-raiz, os filhos
//     recuados debaixo do pai; os soltos vão para "Sem épico/pai", com o vínculo em lote;
//  3. 🧩 o SELETOR DE PAI em cada cartão: só oferece o nível que o Jira aceita (tarefa/história → épico; sub-tarefa →
//     história ou tarefa do mesmo projeto), filtra em memória, aceita outra chave e grava com o token da pessoa.
// Regras: `aphCadeia` é a ÚNICA leitura da cadeia (cartão, grupo, seletor); nada aqui dispara leitura no render — os
// candidatos só são lidos quando a pessoa abre o seletor; o vínculo atualiza as cópias em memória (Apontar, 🕑
// recentes, Gestão) e o mapa de pais, para o caminho mudar na hora sem reler a lista.
//
// #276 (2026-12-17, GitHub #276 · R157, a pedido de Diego Gozer: "no Jira padrão eu não consigo atribuir uma tarefa a outra
// tarefa… preciso que esse processo seja feito de forma automática"): o painel de um ticket de nível 0 ganhou dois MODOS —
// "Épico" (o de sempre, + "✕ tirar de E") e "↳ Sub-tarefa de…" (lista as tarefas/histórias do mesmo projeto). Escolher no
// modo sub-tarefa NUNCA grava: abre o cartão de confirmação (`.aph-conf`) com o que muda (lido do servidor — `conferir`) e
// só o botão "↳ Transformar em sub-tarefa" faz o "Mover" do Jira (`converter`, depois `andamento`). Regras: a trava do envio
// é síncrona e por ticket (`_aphConv[k].emVoo`, antes de qualquer await); resposta ilegível/5xx/rede DEPOIS de enviar — e a
// dúvida dita pelo servidor (`rede`/`jira-fora`/`nao-confirmado`) — = incerto (o confirmar não volta; só "conferir", que é só
// LEITURA; fechar o painel ou trocar de aba não o largam); identidade trocada = a conversão da outra pessoa sai (`aphConvZera`,
// chamado pelo idTrocou); o estado vive no módulo (`_aphConv`), não no DOM — o
// painel fechado no meio não para a consulta e o resultado sai por toast + aphRedesenha(); a mudança de tipo/nível nas
// cópias em memória só por aphDepoisDeVincular(…, {conv}) (o _aphVinculos a reaplica em lista velha).
// =====================================================================================================================

const APH_AGRUPA_LS='jirainsight_ap_agrupa_pai_v1';   // só conveniência deste navegador
const APH_CAND_TTL_MS=2*60*1000;
const _aphCand={};                                    // `P|nivel` → {ts, itens, truncado, semTipo} | {p: Promise}
let _aphFiltro={};                                    // chave do ticket → texto do filtro do seletor aberto
let _aphForca=false;                                  // depois de um vínculo, os candidatos são relidos sem o cache do servidor
const _aphFichas={};                                  // R156: K → ficha mínima lida do ?detalhe= | {pend:true} | {erro:true,ts}
let _aphFichaSujaAte=0;                               // R156: até quando a leitura da ficha vai com nocache=1 (depois de um vínculo)
let _aphFichasP=null;                                 // R156: leitura em voo de aphGaranteFichas
const _aphIdxC=new WeakMap();                         // R156: lista de tickets → {n, mapa}
const _aphModo={};                                    // #276: K → 'epico' | 'sub' (modo do painel de um ticket de nível 0; só memória)
const _aphConv={};                                    // #276: K → estado da conversão em sub-tarefa (sobrevive ao painel fechado)
const _aphTiraT={};                                   // #276: K → timer que desarma o "Confirmar: tirar de E?"
const APH_CONV_POLL_MS=2000, APH_CONV_MAX_MS=90*1000; // #276: consulta o "Mover" a cada 2 s, até 90 s
const APH_CONV_VOO=['enviando','andamento','incerto','demorou'];   // fases em que o pedido JÁ saiu: o confirmar não volta
const APH_CONV_DUVIDA=['nao-confirmado','rede','jira-fora'];       // respostas em que o servidor não sabe se o Jira moveu: viram INCERTO (só "conferir")

function aphDados(){ const ap=estado.apontar; return (ap&&ap.porData&&ap.porData[chaveVenc()])||null; }
function aphAgrupaLigado(){
  const ap=estado.apontar;
  if(typeof ap.agrupaPai!=='boolean'){ let v=false; try{ v=localStorage.getItem(APH_AGRUPA_LS)==='1'; }catch(e){} ap.agrupaPai=v; }
  return ap.agrupaPai;
}
function aphAgrupaGrava(v){ estado.apontar.agrupaPai=!!v; try{ localStorage.setItem(APH_AGRUPA_LS, v?'1':'0'); }catch(e){} }

// Nível na hierarquia do Jira: -1 sub-tarefa · 0 tarefa/história · 1 épico · 2 iniciativa. O servidor manda `n`;
// dados antigos (cache de outra versão) caem no palpite pelo tipo.
function aphNivel(t){
  if(t && typeof t.n==='number') return t.n;
  if(t && t.sub) return -1;
  return /épico|epic/i.test((t&&t.t)||'')?1:0;
}
// R156 — FONTES. As cópias do que se sabe sobre os tickets vivem em vários lugares (a lista do Apontar, a da Gestão, a
// base da Início, as fichas dos 🕑 recentes, a ficha aberta no modal e as lidas por aphGaranteFichas). `aphFontes(extra)`
// as devolve numa ordem só — `extra` primeiro, depois a tela aberta — cada uma como {tickets:[…], pais:{…}}.
function aphFichaAtualFonte(){
  const d=(typeof gxFichaAtual==='function')?gxFichaAtual():null;
  return d?{tickets:[d], pais:d.pais||{}}:null;
}
function aphFontes(extra){
  const out=[]; const add=(f)=>{ if(f && typeof f==='object' && out.indexOf(f)<0) out.push(f); };
  const ap=estado.apontar||{}; const g=estado.gestao||{}; const ac=estado.acoes||{};
  add(extra);
  if(estado.vista==='gestao') add(g.dados); else if(estado.vista==='hoje'||estado.vista==='hojetime') add(ac.venc); else add(aphDados());
  add(aphDados());
  Object.values(ap.recDet||{}).forEach(f=>{ if(f) add({tickets:[f], pais:f.pais||{}}); });
  Object.values(ap.porData||{}).forEach(add);
  add(g.dados);
  add(ac.venc);
  add(aphFichaAtualFonte());
  Object.values(_aphFichas).forEach(f=>{ if(f && f.k) add({tickets:[f], pais:f.pais||{}}); });
  return out;
}
// Índice K → ticket de uma lista (reconstruído quando o tamanho muda).
function aphIdx(tickets){
  let c=_aphIdxC.get(tickets);
  if(!c || c.n!==tickets.length){ const mapa=new Map(); tickets.forEach(t=>{ if(t && t.k && !mapa.has(t.k)) mapa.set(t.k,t); }); c={n:tickets.length, mapa}; _aphIdxC.set(tickets,c); }
  return c.mapa;
}
function aphTicketDe(k, extra){
  if(!k) return null;
  for(const f of aphFontes(extra)){ if(f.tickets){ const x=aphIdx(f.tickets).get(k); if(x) return x; } }
  return null;
}
// Nó de um ancestral. Regra da revisão (2026-10-27): o TICKET manda no próprio `pai` — é a cópia que o vínculo atualiza na
// hora; o nó do mapa só completa resumo/tipo/ícone/nível. Senão, mover uma história que também é pai de uma sub-tarefa da
// lista deixava a sub-tarefa (e o agrupado) no épico antigo até reler a lista.
function aphNodo(k, extra){
  if(!k) return null;
  // A PRIMEIRA fonte que sabe do ticket OU do nó decide o `pai` (é a mais próxima da tela aberta); as seguintes só
  // completam resumo/tipo/ícone/nível. Assim uma cópia velha (a lista da Gestão de horas atrás) não passa por cima do mapa
  // fresco da tela aberta.
  let mp=null, tk=null, achou=false, pai='';
  for(const f of aphFontes(extra)){
    const x=f.tickets?aphIdx(f.tickets).get(k):null; const m=(f.pais&&f.pais[k])||null;
    if(!x && !m) continue;
    if(!achou){ achou=true; pai=x?(x.pai||''):(m.pai||''); }
    if(x && !tk) tk=x;
    if(m && !mp) mp=m;
    if(tk && mp) break;
  }
  if(!achou) return null;
  const m=mp||{};
  if(!tk) return Object.assign({k}, m, {pai});
  return {k, r:tk.resumo||m.r||'', t:tk.t||m.t||'', ic:tk.tIcon||m.ic||'', n:(typeof tk.n==='number')?tk.n:(typeof m.n==='number'?m.n:aphNivel(tk)),
    st:tk.status||m.st||'', pai};
}
// Grava/atualiza um nó nos mapas de pais (sem apagar o `pai` que já se sabia). Só cria `pais` na lista do Apontar.
function aphGuardaNodo(k, nodo){
  if(!k) return;
  const d=aphDados(); if(d) d.pais=d.pais||{};
  const velho=((d&&d.pais&&d.pais[k])||aphNodo(k)||{});   // parte do que já se sabe (mapa, ficha ou o ticket da lista)
  const novo=Object.assign({r:'', t:'', ic:'', n:null, st:'', pai:null}, velho); delete novo.k;
  Object.keys(nodo||{}).forEach(c=>{
    const v=nodo[c];
    if(v===null||v===undefined) return;                // vazio/desconhecido não apaga o que já se sabia
    if(c!=='pai' && v==='') return;
    novo[c]=v;
  });
  aphFontes().forEach(f=>{ if(f.pais && typeof f.pais==='object') f.pais[k]=Object.assign({}, novo); });
}
// A cadeia do ticket, da RAIZ até o pai imediato. Para no `pai` desconhecido (null), em ciclo ou no teto de 6.
function aphCadeia(t, extra){
  const out=[]; if(!t||!t.pai) return out;
  const vistos=new Set([t.k]); let k=t.pai;
  while(k && !vistos.has(k) && out.length<6){
    vistos.add(k);
    const n=aphNodo(k, extra);
    if(!n){ out.push({k, r:(out.length===0&&t.paiResumo)||'', t:'', ic:'', n:null, st:'', pai:null}); break; }
    out.push(n);
    k=n.pai||'';
  }
  return out.reverse();
}
function aphRotTipo(n){
  const tp=(n&&n.t)||'';
  if(tp) return tp;
  return n&&n.n===1?'Épico':n&&n.n===2?'Iniciativa':'Pai';
}
// 🧭 O caminho no cartão. `pula` = quantos níveis do topo não repetir (no agrupado, a raiz já é o cabeçalho do bloco).
function aphCadeiaHTML(t, pula, extra){
  const cad=aphCadeia(t, extra).slice(pula||0);
  if(!cad.length) return '';
  const linhas=cad.map((n,i)=>`<div class="aph-cad" style="--aph-i:${i}">
      ${i?'<span class="aph-ramo" aria-hidden="true">└</span>':''}
      ${n.ic?`<img class="ji-ic" src="${escA(n.ic)}" alt="" loading="lazy" onerror="this.remove()">`:''}
      <span class="aph-tipo">${esc(aphRotTipo(n))}</span>
      <button type="button" class="aph-k" data-aph-ver="${escA(n.k)}" data-tip="Ver a ficha de ${escA(n.k)}${n.st?` (${escA(n.st)})`:''}">${esc(n.k)}</button>
      <span class="aph-res" title="${escA(n.r||'')}">${esc(n.r||'')}</span></div>`).join('');
  return `<div class="aph-cadeia" aria-label="Caminho até este ticket: ${escA(cad.map(n=>n.k).join(' › '))} › ${escA(t.k)}">${linhas}
    <div class="aph-cad aph-este" style="--aph-i:${cad.length}"><span class="aph-ramo" aria-hidden="true">└</span><span class="aph-tipo">este ticket</span></div></div>`;
}
// Botão 🧩 do cartão: diz o que falta (sem épico) ou o que dá para trocar. Épico/iniciativa: sem botão (a troca de
// iniciativa é rara e o Jira só a tem no Premium).
function aphBotaoHTML(t){
  const n=aphNivel(t);
  if(n>=1) return '';
  if(n===-1) return `<button class="badge st-btn" data-aph-pai="${escA(t.k)}" data-tip="Sub-tarefa: trocar a história ou tarefa a que ela pertence (no mesmo projeto)">🧩 trocar o pai ▾</button>`;
  return t.pai
    ? `<button class="badge st-btn" data-aph-pai="${escA(t.k)}" data-tip="Trocar o épico deste ticket, tirá-lo do épico — ou transformá-lo em sub-tarefa de outra tarefa">🧩 trocar o épico ▾</button>`
    : `<button class="badge st-btn sem-venc" data-aph-pai="${escA(t.k)}" data-tip="Este ticket não está em nenhum épico — clique para escolher um épico ou transformá-lo em sub-tarefa de outra tarefa">🧩 sem épico · vincular ▾</button>`;
}

// R156 — linha COMPACTA do caminho (Gestão: Tabela e Quadro; 📆 Hoje): `🧩 ACME-1 › ACME-10 › ACME-20  resumo do pai` e, no
// fim, a ação que abre a ficha já com o seletor (`data-aph-pai-ficha`). '' quando não há o que dizer. `extra` = fontes
// extras (aphFontes); `opts.semAcao` = só o caminho (Quadro, ou sem identidade).
function aphLinhaHTML(t, extra, opts){
  const o=opts||{}; if(!t||!t.k) return '';
  const cad=aphCadeia(t, extra);
  const nivel=aphNivel(t);
  const acao=!o.semAcao && nivel<1;
  if(!cad.length && !(acao && nivel===0)) return '';
  const nos=cad.map(n=>`<button type="button" class="aph-k" data-aph-ver="${escA(n.k)}" title="Ver a ficha de ${escA(n.k)}${n.r?' — '+escA(n.r):''}">${esc(n.k)}</button>`).join('<span class="aph-sep">›</span>');
  const pai=cad.length?cad[cad.length-1]:null;
  let fim='';
  if(acao){
    const ouSub=nivel===0?' — ou transformá-lo em sub-tarefa de outra tarefa':'';
    fim=cad.length
      ? `<button type="button" class="aph-troca" data-aph-pai-ficha="${escA(t.k)}" title="Trocar o épico/pai${ouSub}">🧩 trocar</button>`
      : `<button type="button" class="aph-troca aph-sem" data-aph-pai-ficha="${escA(t.k)}" title="Este ticket não está em nenhum épico — clique para escolher${ouSub}">🧩 sem épico · vincular</button>`;
  }
  return `<div class="aph-linha" aria-label="Caminho: ${escA(cad.map(n=>n.k).concat([t.k]).join(' › '))}">${cad.length?'<span aria-hidden="true">🧩</span>':''}${nos}${pai&&pai.r?`<span class="aph-res" title="${escA(pai.r)}">${esc(pai.r)}</span>`:''}${fim}</div>`;
}

// ---- 🧩 Agrupar por épico/pai ----
// Dentro de UM projeto: bloco por raiz (o ancestral mais alto; ou o próprio ticket, se ele é pai de outros da lista).
// Os filhos aparecem logo depois do pai que está na lista, recuados; entre irmãos vale a ordem da lista (vencimento).
function aphGruposDe(grupo){
  const naLista=new Map(grupo.map(t=>[t.k,t]));
  const cad=new Map(grupo.map(t=>[t.k, aphCadeia(t)]));
  const ehPaiDeAlguem=new Set();
  grupo.forEach(t=>cad.get(t.k).forEach(n=>ehPaiDeAlguem.add(n.k)));
  const raizDe=(t)=>{ const c=cad.get(t.k); return c.length?c[0].k:(ehPaiDeAlguem.has(t.k)?t.k:''); };
  // pai mais próximo QUE ESTÁ NA LISTA (para a árvore); quem não tem fica no topo do bloco
  const paiNaLista=(t)=>{ const c=cad.get(t.k); for(let i=c.length-1;i>=0;i--){ if(naLista.has(c[i].k)) return c[i].k; } return ''; };
  const blocos=new Map();
  grupo.forEach(t=>{ const r=raizDe(t); if(!blocos.has(r)) blocos.set(r,[]); blocos.get(r).push(t); });
  const out=[];
  blocos.forEach((itens, raiz)=>{
    const filhos=new Map(); const topo=[];
    itens.forEach(t=>{ const p=paiNaLista(t); if(p&&p!==t.k&&itens.some(x=>x.k===p)){ if(!filhos.has(p)) filhos.set(p,[]); filhos.get(p).push(t); } else topo.push(t); });
    const ordem=[]; const vis=new Set();
    const anda=(t,prof)=>{ if(vis.has(t.k)) return; vis.add(t.k); ordem.push({t,prof}); (filhos.get(t.k)||[]).forEach(f=>anda(f,prof+1)); };
    // a raiz que está na lista vem primeiro
    topo.sort((a,b)=>(a.k===raiz?-1:b.k===raiz?1:0)).forEach(t=>anda(t,0));
    itens.forEach(t=>{ if(!vis.has(t.k)) anda(t,0); });
    out.push({raiz, itens:ordem});
  });
  // blocos com raiz na ordem em que aparecem; os soltos no fim
  out.sort((a,b)=>(a.raiz===''?1:0)-(b.raiz===''?1:0));
  return out;
}
function aphGrupoHTML(grupo, linhaTicket, pk){
  const id=idApontar();
  return aphGruposDe(grupo).map(b=>{
    const seg=b.itens.reduce((s,x)=>s+(x.t.seg||0),0);
    let cab;
    if(b.raiz){
      const n=aphNodo(b.raiz)||{k:b.raiz,r:'',t:'',ic:''};
      cab=`<div class="aph-grp-h">
        ${n.ic?`<img class="ji-ic" src="${escA(n.ic)}" alt="" loading="lazy" onerror="this.remove()">`:'<span aria-hidden="true">🧩</span>'}
        <span class="aph-tipo">${esc(aphRotTipo(n))}</span>
        <button type="button" class="aph-k" data-aph-ver="${escA(b.raiz)}" data-tip="Ver a ficha de ${escA(b.raiz)}">${esc(b.raiz)}</button>
        <span class="aph-res" title="${escA(n.r||'')}">${esc(n.r||'')}</span>
        <span class="spacer"></span><span class="aph-cont">${b.itens.length} chamado(s)${seg?` · ${fmtH(seg)}`:''}</span></div>`;
    } else {
      const soltos=b.itens.map(x=>x.t).filter(t=>aphNivel(t)===0&&!t.pai);
      cab=`<div class="aph-grp-h aph-sem">
        <span aria-hidden="true">🧩</span><span class="aph-tipo">Sem épico/pai</span>
        <span class="spacer"></span><span class="aph-cont">${b.itens.length} chamado(s)</span>
        ${id&&soltos.length?`<button class="chip" data-aph-lote="${escA(pk)}" data-aph-lote-ks="${escA(soltos.map(t=>t.k).join(','))}" data-tip="Escolher um épico para vários destes tickets de uma vez">🧩 vincular ${soltos.length} a um épico…</button>`:''}</div>`;
    }
    const corpo=b.itens.map(x=>`<div class="aph-niv" style="--aph-p:${Math.min(x.prof,3)}">${linhaTicket(x.t, '', b.raiz&&x.t.k!==b.raiz?1:0)}</div>`).join('');
    return `<div class="aph-grp${b.raiz?'':' aph-grp-sem'}">${cab}${corpo}</div>`;
  }).join('');
}

// ---- 🧩 Seletor de pai (painel no cartão) ----
// #276: o modo do painel (só ticket de nível 0 tem dois). Conversão em voo = o painel volta sempre no modo sub-tarefa.
function aphModo(k){ return (_aphModo[k]==='sub'||aphConvEmVoo(k))?'sub':'epico'; }
// Nível que o seletor pede ao servidor: o que o Jira aceita como pai pela EDIÇÃO (modo épico: tarefa/história → épico;
// sub-tarefa → história/tarefa) ou, no modo "↳ Sub-tarefa de…" (#276), as tarefas/histórias do mesmo projeto (nível 0) — a
// conversão sai pelo "Mover" do Jira (api/_lib/subtarefa.js), não pela edição.
function aphNivelLista(t, modo){ const n=aphNivel(t); if(n===0 && modo==='sub') return 0; return n===-1?0:n+1; }
function aphModoDe(t, k){ return aphNivel(t)===0?aphModo(k):'epico'; }
function aphCandidatos(p, nivel, forca){
  if(_aphForca){ forca=true; _aphForca=false; }
  const ck=p+'|'+nivel; const c=_aphCand[ck];
  if(c && c.p) return c.p;
  if(c && c.itens && !forca && Date.now()-c.ts<APH_CAND_TTL_MS) return Promise.resolve(c);
  const pr=fetch(`/api/projetos?pais=${encodeURIComponent(p)}&nivel=${nivel}${forca?'&nocache=1':''}`).then(r=>r.json()).then(j=>{
    if(!j || j.erro || !Array.isArray(j.itens)) throw new Error((j&&j.erro)||'resposta inválida');
    const v={ts:Date.now(), itens:j.itens, truncado:!!j.truncado, semTipo:!!j.semTipo};
    _aphCand[ck]=v; return v;
  }).catch(e=>{ delete _aphCand[ck]; throw e; });
  _aphCand[ck]={p:pr};
  return pr;
}
function aphPainelTexto(t, modo){
  const n=aphNivel(t);
  if(n===0 && modo==='sub') return 'Vira <b>sub-tarefa</b> de uma tarefa ou história <b>do mesmo projeto</b> — o Jira muda o tipo do ticket.';
  return n===-1
    ? 'Sub-tarefa fica sob uma <b>história ou tarefa do mesmo projeto</b>.'
    : 'Tarefa e história ficam sob um <b>épico</b> — é o épico que agrupa o trabalho no Jira.';
}
// #276: as duas abas do painel (só nível 0). Desligadas enquanto uma conversão do ticket está em voo.
function aphModosHTML(k, modo){
  const trav=aphConvEmVoo(k)?' disabled':'';
  return `<div class="aph-modos" role="group" aria-label="O que fazer com ${escA(k)}">
    <button type="button" class="chip" data-aph-modo="epico" aria-pressed="${modo!=='sub'}"${trav} data-tip="Pôr, trocar ou tirar o épico do ticket">Épico</button>
    <button type="button" class="chip" data-aph-modo="sub" aria-pressed="${modo==='sub'}"${trav} data-tip="Transformar o ticket em sub-tarefa de outra tarefa ou história do mesmo projeto (o Jira muda o tipo)">↳ Sub-tarefa de…</button></div>`;
}
// #276: "✕ tirar de E" — 1º clique arma ("Confirmar: tirar de E?", 4 s), 2º clique grava.
function aphTiraHTML(k, E){
  return `<div class="aph-p-tira"><button type="button" class="chip aph-tira" data-aph-tira="${escA(k)}" data-aph-tira-de="${escA(E)}" title="O ticket fica sem épico (o vínculo com ${escA(E)} é desfeito no Jira)">✕ tirar de ${esc(E)}</button></div>`;
}
// R156 — o hospedeiro do painel: o cartão do Apontar/Gestão (`.ap-row`) ou o bloco da ficha (`[data-aph-host]`).
function aphHostDe(elm){ return elm&&elm.closest?elm.closest('[data-aph-host], .ap-row'):null; }
// Dentro da ficha aberta no modal, o ticket que o painel manda é o da ficha (ela pode ter saído de qualquer lista).
function aphExtraDe(elm){
  if(!elm||!elm.closest||!elm.closest('#modal-body')) return null;
  return aphFichaAtualFonte();
}
function aphTogglePainel(btn){
  const host=aphHostDe(btn); if(!host) return;
  const k=btn.getAttribute('data-aph-pai');
  const emModal=!!btn.closest('#modal-body');
  const id=idApontar();
  if(!id){
    if(emModal){ const dt=(typeof _gxDet!=='undefined'&&_gxDet&&_gxDet.k===k)?{volta:_gxDet.volta, pilha:(_gxDet.pilha||[]).slice()}:{volta:null, pilha:[]};   // a identidade não pode perder o "↩ Voltar"
      abreIdentidade('trocar o épico/pai do ticket', {depois:()=>abreModalTicket(k, dt.volta, {seletor:true, pilha:dt.pilha})}); }
    else abreIdentidade('trocar o épico/pai do ticket');
    return;
  }
  const aberto=host.querySelector('.aph-painel'); if(aberto){ aphConvLarga(k); aberto.remove(); return; }
  aphAbrePainel(host, k);
}
// Monta o painel (ancorado no hospedeiro) no modo do ticket. `foco` = 'epico'|'sub' (a aba que acabou de ser tocada) ou nada (o filtro).
// Devolve o painel (null se o ticket ou a âncora não existem).
function aphAbrePainel(host, k, foco){
  const emModal=!!host.closest('#modal-body');
  const t=aphTicketDe(k, aphExtraDe(host)); if(!t) return null;
  const n0=aphNivel(t)===0;
  const modo=aphModoDe(t, k); const sub=modo==='sub';
  const nivel=aphNivelLista(t, modo);
  const idCh='aph-ch-'+k+(emModal?'-m':'');   // o mesmo ticket no cartão e na ficha ao mesmo tempo: ids distintos
  const area=document.createElement('div'); area.className='ap-trans aph-painel'; area.dataset.k=k; area.dataset.modo=modo;
  area.innerHTML=`${n0?aphModosHTML(k, modo):''}
    <div class="aph-p-top"><span class="ap-trans-rot">${sub?`${esc(k)} vira sub-tarefa de…`:`${nivel===0?'História/tarefa':'Épico'} de ${esc(k)}`}</span>
      <span class="muted small">${aphPainelTexto(t, modo)}</span></div>
    ${n0&&!sub&&t.pai?aphTiraHTML(k, t.pai):''}
    ${sub?'<div class="aph-conf" role="group" aria-live="polite" aria-label="Confirmar a transformação em sub-tarefa" hidden></div>':''}
    <input type="search" class="aph-filtro" placeholder="filtrar por nome ou chave…" aria-label="Filtrar ${nivel===0?'histórias e tarefas':'épicos'}" value="${escA(_aphFiltro[k]||'')}">
    <div class="aph-lista" role="list"><div class="muted small">Carregando ${nivel===0?'histórias e tarefas':'épicos'} abertos de ${esc(projNome(t.p))}…</div></div>
    <div class="aph-p-outra"><label class="muted small" for="${escA(idCh)}">Outra chave${!sub&&nivel===1?' (épico de outro projeto)':(sub?' (tarefa ou história do mesmo projeto)':'')}:</label>
      <input type="text" class="aph-chave" id="${escA(idCh)}" placeholder="${escA(t.p)}-123" autocomplete="off" spellcheck="false">
      <button class="chip primario-chip" data-aph-chave-do="${escA(k)}">Usar →</button>
      ${!sub&&nivel===1&&!host.hasAttribute('data-aph-sem-lote')?`<button class="chip" data-aph-lote="${escA(t.p)}" data-tip="Escolher um épico para vários tickets soltos deste projeto de uma vez">🧩 vários soltos de uma vez…</button>`:''}</div>
    <div class="ap-fb" hidden></div>`;
  const ancora=host.querySelector('[data-aph-ancora]')||host.querySelector('.ap-l2'); if(!ancora) return null;
  ancora.after(area);
  aphCandidatos(t.p, nivel).then(()=>aphPintaLista(area)).catch(e=>{
    const l=area.querySelector('.aph-lista');
    if(l) l.innerHTML=`<div class="ap-fb err">Não consegui ler os candidatos: ${esc(e.message||e)} <button class="chip" data-aph-recarrega="${escA(k)}">↻ tentar de novo</button></div>`;
  });
  // #276: a conversão que já saiu volta a aparecer no painel reaberto (o confirmar só vem de uma conferência nova)
  if(sub && aphConvEmVoo(k)) aphConvPintaArea(area, _aphConv[k]);
  else if(_aphConv[k]) aphConvLarga(k);
  const toque=matchMedia('(pointer:coarse)').matches;
  if(foco){ const b=area.querySelector(`[data-aph-modo="${foco}"]`); if(b) b.focus(); }
  else { const f=area.querySelector('.aph-filtro'); if(f && !toque && !area.classList.contains('aph-conf-on')) f.focus(); }
  return area;
}
// #276: troca a aba do painel (Épico × ↳ Sub-tarefa de…) — o painel é remontado no lugar; a confirmação não enviada não passa adiante.
function aphTrocaModo(b){
  const area=b.closest('.aph-painel'); if(!area||b.disabled) return;
  const k=area.dataset.k; const modo=b.getAttribute('data-aph-modo')==='sub'?'sub':'epico';
  if(aphConvEmVoo(k) || (area.dataset.modo||'epico')===modo) return;
  const host=aphHostDe(area); if(!host) return;
  _aphModo[k]=modo; aphConvLarga(k);
  area.remove(); aphAbrePainel(host, k, modo);
}
function aphPintaLista(area){
  if(!area || !area.isConnected) return;
  const k=area.dataset.k; const t=aphTicketDe(k, aphExtraDe(area)); if(!t) return;
  const nivel=aphNivelLista(t, aphModoDe(t, k));
  const c=_aphCand[t.p+'|'+nivel]; const l=area.querySelector('.aph-lista');
  if(!c || !c.itens || !l) return;
  const q=String(_aphFiltro[k]||'').trim().toLowerCase();
  const sa=(s)=>String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
  const qa=sa(q);
  let itens=c.itens.filter(x=>x.k!==k);
  if(qa) itens=itens.filter(x=>sa(x.k+' '+x.r+' '+(x.pai?x.pai.k+' '+x.pai.r:'')).includes(qa));
  // o pai atual primeiro (marcado), depois a ordem do servidor (mais recentes)
  itens.sort((a,b)=>(a.k===t.pai?-1:b.k===t.pai?1:0));
  const MAX=40; const mostra=itens.slice(0,MAX);
  if(c.semTipo){ l.innerHTML=`<div class="muted small">O projeto ${esc(t.p)} não tem ${nivel===0?'histórias/tarefas':'tipo épico'} — use outra chave abaixo.</div>`; return; }
  if(!mostra.length){ l.innerHTML=`<div class="muted small">${q?'Nada com esse filtro.':`Nenhum ${nivel===0?'ticket aberto':'épico aberto'} em ${esc(projNome(t.p))}.`} Use outra chave abaixo${nivel===1&&!q?' ou crie o épico no 📝 Criar ticket':''}.</div>`; return; }
  l.innerHTML=mostra.map(x=>{
    const atual=x.k===t.pai;
    return `<button type="button" role="listitem" class="aph-cand${atual?' atual':''}" data-aph-esc="${escA(x.k)}" ${atual?'aria-current="true" disabled':''}>
      ${x.ic?`<img class="ji-ic" src="${escA(x.ic)}" alt="" loading="lazy" onerror="this.remove()">`:''}
      <b>${esc(x.k)}</b> <span class="aph-res">${esc(x.r||'')}</span>
      ${x.pai?`<span class="aph-cand-pai" title="${escA(x.pai.k+' '+(x.pai.r||''))}">em ${esc(x.pai.k)}</span>`:''}
      <span class="aph-cand-st">${atual?'✓ atual':esc(x.st||'')}</span></button>`;
  }).join('') + ((itens.length>MAX||c.truncado)?`<div class="muted small">Mostrando ${mostra.length} de ${itens.length}${c.truncado?'+':''} — filtre ou digite a chave.</div>`:'');
}
// Grava o novo pai no Jira (token da pessoa) e atualiza as cópias em memória. `info` = nó do pai {r,t,ic,n,st,pai?}.
async function aphAplica(k, paiKey, info, area){
  const id=idApontar(); if(!id){ abreIdentidade('trocar o épico/pai do ticket'); return; }
  const fb=area&&area.querySelector('.ap-fb');
  const diz=(cls,txt)=>{ if(fb){ fb.hidden=false; fb.className='ap-fb'+(cls?' '+cls:''); fb.textContent=txt; } };
  if(paiKey===k){ diz('err','Um ticket não pode ser pai de si mesmo.'); return; }
  const trava=(v)=>{ if(area) [...area.querySelectorAll('button,input')].forEach(b=>{ if(!b.classList.contains('atual')) b.disabled=v; }); };
  trava(true); diz('', `Colocando ${k} sob ${paiKey}…`);
  try{
    const j=await fetch('/api/transicao',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({epico:true, issues:[k], paiKey, email:id.email, token:id.token})}).then(r=>r.json());
    if(!j || !j.ajustados){
      const f=(j&&j.falhas&&j.falhas[0])||null;
      diz('err', (f&&f.erro)||(j&&j.erro)||'Falha ao gravar o pai.'); trava(false);
      // #276 — o caminho natural: o Jira recusou pôr uma tarefa/história sob outra tarefa (hierarquia) → oferecer a conversão
      const t=aphTicketDe(k, aphExtraDe(area));
      if(f && f.hierarquia && fb && t && aphNivel(t)===0){
        const ob=document.createElement('button'); ob.type='button'; ob.className='chip primario-chip aph-oferta';
        ob.setAttribute('data-aph-conv-oferta', paiKey); ob.textContent=`↳ Transformar em sub-tarefa de ${paiKey}`;
        fb.append(' ', ob);
      }
      return;
    }
    aphDepoisDeVincular([k], paiKey, info);
    logAcao({acao:'epico', t:k, para:paiKey, ok:true}, false);
    salvaCfg();
    toast(`✓ ${k} agora está sob ${paiKey}${info&&info.r?` — ${info.r}`:''}.`,'ok');
    aphRedesenha();
  }catch(e){ diz('err','Erro de rede: '+(e.message||e)); trava(false); }
}
function aphFichaSuja(){ return Date.now()<_aphFichaSujaAte; }
// Depois do vínculo (um ticket ou o lote): `pai` nas cópias do ticket de TODAS as fontes + o nó do pai (e o pai DELE, se
// veio) no mapa. R156: as fontes vêm de aphFontes (Apontar, Gestão, Início, recentes, ficha aberta e fichas lidas).
// R156 — registro curto dos vínculos feitos (4 min): uma leitura que já estava em voo, ou o índice do Jira atrasado, devolve
// o pai ANTIGO; toda lista/ficha que chega passa por aphReaplica e volta a ter o pai novo.
let _aphVinculos=[];
function aphReaplica(p){
  if(!p || typeof p!=='object') return p;
  const agora=Date.now(); _aphVinculos=_aphVinculos.filter(v=>agora-v.ts<4*60*1000);
  _aphVinculos.forEach(v=>{
    const set=new Set(v.ks); const res=v.res||'';
    const lista=Array.isArray(p.tickets)?p.tickets:(p.k?[p]:[]);
    let tocou=false;
    // #276: `conv` (virou sub-tarefa) só vale para a cópia que ainda diz o nível antigo — a que já diz sub-tarefa é do servidor e manda
    lista.forEach(t=>{ if(t && set.has(t.k)){ t.pai=v.paiKey; if('paiResumo' in t) t.paiResumo=res; if(v.conv && !(t.sub||t.n===-1)) aphConvAplica(t, v.conv); tocou=true; } });
    if(p.pais && typeof p.pais==='object'){
      v.ks.forEach(k=>{ if(p.pais[k]){ p.pais[k].pai=v.paiKey; if(v.conv && p.pais[k].n!==-1) aphConvAplicaNodo(p.pais[k], v.conv); tocou=true; } });
      if(tocou) Object.keys(v.nodos||{}).forEach(c=>{ if(!p.pais[c]) p.pais[c]=Object.assign({}, v.nodos[c]); else if(c===v.paiKey && v.nodos[c].pai) p.pais[c].pai=v.nodos[c].pai; });
    }
  });
  return p;
}
// #276: o ticket virou sub-tarefa — nível, tipo, ícone (e o status, quando o Jira o trocou) numa cópia do ticket / num nó do mapa.
function aphConvAplica(t, conv){ t.n=-1; t.sub=true; if(conv.t) t.t=conv.t; if(conv.ic) t.tIcon=conv.ic; if(conv.st) t.status=conv.st; }
function aphConvAplicaNodo(m, conv){ m.n=-1; if(conv.t) m.t=conv.t; if(conv.ic) m.ic=conv.ic; if(conv.st) m.st=conv.st; }
// `paiKey` '' = tirar do épico (#276): o ticket fica sem pai e nenhum nó vazio é criado. `opts.conv` = {n:-1, sub, t, ic, st}: o
// ticket virou sub-tarefa (#276) — é a ÚNICA porta da mudança de tipo/nível nas cópias em memória.
function aphDepoisDeVincular(ks, paiKey, info, opts){
  const set=new Set(ks);
  const conv=(opts&&opts.conv)||null;
  {
    const avo=info&&info.pai&&info.pai.k?info.pai:null; const nodos={};
    if(info && paiKey){ nodos[paiKey]={r:info.r||info.resumo||'', t:info.t||info.tipo||'', ic:info.ic||'', n:typeof info.n==='number'?info.n:0, st:info.st||info.status||'', pai:avo?avo.k:''};
      if(avo) nodos[avo.k]={r:avo.r||'', t:avo.t||'', ic:avo.ic||'', n:typeof avo.n==='number'?avo.n:1, st:avo.st||'', pai:''}; }
    _aphVinculos.push(Object.assign({ks:ks.slice(), paiKey, res:(info&&(info.r||info.resumo))||'', nodos, ts:Date.now()}, conv?{conv}:{}));
  }
  const resumoPai=(info&&(info.r||info.resumo))||'';
  aphFontes().forEach(f=>{
    (f.tickets||[]).forEach(t=>{ if(t && set.has(t.k)){ t.pai=paiKey; if('paiResumo' in t) t.paiResumo=resumoPai; if(conv) aphConvAplica(t, conv); } });
    // o ticket movido também pode ser NÓ de algum mapa (é pai de outro da lista ou de um 🕑 recente): o pai dele muda lá também
    if(f.pais && typeof f.pais==='object') ks.forEach(k=>{ if(f.pais[k]){ f.pais[k].pai=paiKey; if(conv) aphConvAplicaNodo(f.pais[k], conv); } });
  });
  // candidatos guardados trazem o pai de cada um (o movido pode estar entre eles) → relê; e a próxima leitura da lista vai
  // sem o cache do servidor (cada função da Vercel tem o seu: o /api/transicao não limpa o do /api/vencimentos)
  Object.keys(_aphCand).forEach(c=>{ delete _aphCand[c]; });
  _aphForca=true;
  ['apontar','gestao','acoes'].forEach(c=>{ if(estado[c]) estado[c].paiSujo=true; });
  _aphFichaSujaAte=Date.now()+4*60*1000;
  if(info){
    const avo=info.pai&&info.pai.k?info.pai:null;
    aphGuardaNodo(paiKey, {r:info.r||info.resumo||'', t:info.t||info.tipo||'', ic:info.ic||'', n:typeof info.n==='number'?info.n:null, st:info.st||info.status||'',
      pai: avo?avo.k:(info.pai===null&&info.pai!==undefined?'':(typeof info.epico==='string'?info.epico:null))});
    if(avo) aphGuardaNodo(avo.k, {r:avo.r||'', t:avo.t||'', ic:avo.ic||'', n:typeof avo.n==='number'?avo.n:null, st:avo.st||'', pai:null});
  } else aphGuardaNodo(paiKey, {pai:null});
}
async function aphUsaChave(btn){
  const area=btn.closest('.aph-painel'); if(!area) return;
  const k=btn.getAttribute('data-aph-chave-do');
  const inp=area.querySelector('.aph-chave'); const alvo=String((inp&&inp.value)||'').trim().toUpperCase();
  const fb=area.querySelector('.ap-fb');
  const diz=(cls,txt)=>{ fb.hidden=false; fb.className='ap-fb'+(cls?' '+cls:''); fb.textContent=txt; };
  if(!/^[A-Z][A-Z0-9_]*-\d+$/.test(alvo)){ diz('err','Digite a chave do ticket pai (ex.: ACME-12).'); if(inp) inp.focus(); return; }
  if(alvo===k){ diz('err','Um ticket não pode ser pai de si mesmo.'); return; }
  if((area.dataset.modo||'epico')==='sub'){ fb.hidden=true; aphConvAbre(k, alvo, area); return; }   // #276: quem confere é o servidor (conferir)
  btn.disabled=true; diz('',`Conferindo ${alvo}…`);
  let info=null;
  try{
    const j=await fetch(`/api/vencimentos?chaves=${encodeURIComponent(alvo)}`).then(r=>r.json());
    if(j && (j.naoEncontrados||[]).includes(alvo)){ diz('err',`${alvo} não existe (ou a conta do painel não o enxerga).`); btn.disabled=false; return; }
    const tk=j&&j.tickets&&j.tickets[alvo];
    if(tk) info={r:tk.resumo, t:tk.tipo, st:tk.status};
  }catch(e){ /* a conferência é só para o nome; o Jira confere de verdade ao gravar */ }
  btn.disabled=false;
  aphAplica(k, alvo, info, area);
}
// R156 — a lista da tela aberta (tickets inteiros + as chaves à vista) para o lote.
function aphListaTela(){
  if(estado.vista==='gestao'){
    const g=estado.gestao||{};
    return {tickets:((g.dados||{}).tickets)||[], visiveis:(typeof gxLista==='function'?gxLista():[]).map(t=>t.k)};
  }
  return {tickets:((aphDados()||{}).tickets)||[], visiveis:(estado.apontar.listaVisivel||[]).slice()};
}
function aphAbreLote(btn){
  const p=btn.getAttribute('data-aph-lote');
  let ks=String(btn.getAttribute('data-aph-lote-ks')||'').split(',').filter(Boolean);
  // sem lista no botão (o do seletor do cartão): os tickets À VISTA na tela — filtros e "Só os meus" valem aqui também
  if(!ks.length) ks=aphListaTela().visiveis;
  const so=new Set(ks);
  abreModalEpicos({
    lista:()=>aphListaTela().tickets.filter(t=>t.p===p && so.has(t.k)),
    depois:(oks, paiKey, ep)=>{ aphDepoisDeVincular(oks, paiKey, ep?{r:ep.resumo, t:ep.tipo, st:ep.status, n:1}:null);
      aphRedesenha(); },
  });
}
// R156 — redesenha o que a tela aberta mostra (e o bloco da ficha, se aberta) depois de um vínculo.
function aphRedesenha(){
  if(typeof gxFichaHierPinta==='function') gxFichaHierPinta();
  if(estado.vista==='apontar') renderApontar();
  else if(estado.vista==='gestao') renderGestao();
  else if(typeof hjVistaAberta==='function' && hjVistaAberta()) renderHoje();
}

// ---- 🧩 #276 — tarefa vira SUB-TAREFA de outra tarefa (conferir → confirmar → "Mover" do Jira → acompanhar) ----
// Estado por ticket em `_aphConv[k]` = {k, pai, a, fase, tipoId, conf, seq, emVoo, taskId, t0, msg, erroSrv, codigo, timer, consultando, podeFechar}.
// Fases: conferindo · conf · erro-leitura (nada saiu; dá para refazer) → enviando · andamento · incerto · demorou (o pedido JÁ saiu:
// o confirmar nunca volta, só "conferir") → erro (o servidor disse o que recusou — recusa CERTA) | sucesso (o estado some).
// Revisão de 2026-12-17: (1) `rede`/`jira-fora`/`nao-confirmado` (APH_CONV_DUVIDA, HTTP 200) também são INCERTO — antes viravam `erro`, que
// o painel fechado/reaberto ou a troca de aba largavam, e o confirmar voltava (2º Mover); o incerto só sai pelo "Fechar", que aparece depois
// de um "conferir" que prova o estado final (`podeFechar`), ou pelo sucesso. (2) `a` = quem pediu (accountId): identidade trocada (aqui ou
// noutra aba) para a consulta e ignora resposta atrasada — nada de logAcao/salvaCfg nem redesenho em nome de outra pessoa (`aphConvZera`).
function aphConvEmVoo(k){ const st=_aphConv[k]; return !!(st && APH_CONV_VOO.includes(st.fase)); }
// Larga uma confirmação que ainda não saiu (painel fechado, troca de aba, outro candidato). O que já saiu continua.
function aphConvLarga(k){ const st=_aphConv[k]; if(!st || aphConvEmVoo(k)) return; clearTimeout(st.timer); delete _aphConv[k]; }
// Quem está identificado agora (accountId; sem ele, o e-mail). '' = ninguém.
function aphConvQuem(){ const id=idApontar(); return id?String(id.accountId||String(id.email||'').trim().toLowerCase()):''; }
// A conversão é de outra identidade (trocou aqui ou noutra aba): descarta o estado e limpa o cartão. true = descartou.
function aphConvOutraPessoa(k, st){
  if(!st || st.a===aphConvQuem()) return false;
  clearTimeout(st.timer); if(_aphConv[k]===st) delete _aphConv[k];
  aphConvAreas(k).forEach(a=>aphConvPintaArea(a, null));
  return true;
}
// Chamada pelo idTrocou (13): toda conversão de outra pessoa sai (trocar só o token da mesma pessoa não muda o accountId: segue).
function aphConvZera(){ Object.keys(_aphConv).forEach(k=>{ aphConvOutraPessoa(k, _aphConv[k]); }); }
function aphConvAreas(k){ return [...document.querySelectorAll('.aph-painel')].filter(a=>a.isConnected && a.dataset.k===k && a.querySelector('.aph-conf')); }
function aphConvPinta(k, foco){ const st=_aphConv[k]; const as=aphConvAreas(k); as.forEach(a=>aphConvPintaArea(a, st, foco)); return as.length; }
function aphConvPintaArea(area, st, foco){
  const box=area.querySelector('.aph-conf'); if(!box) return;
  const k=area.dataset.k;
  if(!st){ box.hidden=true; box.innerHTML=''; area.classList.remove('aph-conf-on'); area.querySelectorAll('[data-aph-modo]').forEach(b=>{ b.disabled=false; }); return; }
  box.hidden=false; area.classList.add('aph-conf-on');
  box.innerHTML=aphConvCardHTML(st, k);
  const voo=APH_CONV_VOO.includes(st.fase);
  area.querySelectorAll('[data-aph-modo]').forEach(b=>{ b.disabled=voo; });
  if(foco && !matchMedia('(pointer:coarse)').matches){
    const alvo=foco==='tipo'?box.querySelector('[data-aph-conv-tipo]'):(box.querySelector('[data-aph-conv-ok]:not([disabled])')||box.querySelector('[data-aph-conv-conferir]')||box.querySelector('[data-aph-conv-cancela]'));
    if(alvo) alvo.focus();
  }
}
// O cartão de confirmação. Tudo que vem do Jira/servidor sai por esc/escA.
function aphConvCardHTML(st, k){
  const c=st.conf||null; const P=st.pai;
  const link=`${jiraBase()}/browse/${encodeURIComponent(k)}`;
  const paiR=c&&c.para&&c.para.r?` — ${esc(c.para.r)}`:'';
  const tit=`<div class="aph-conf-tit">↳ Transformar <b>${esc(k)}</b> em sub-tarefa de <b>${esc(P)}</b>${paiR}</div>`;
  const cancela=(rot)=>`<button type="button" class="btn" data-aph-conv-cancela="${escA(k)}">${rot||'Cancelar'}</button>`;
  const abreJira=`<a class="btn" href="${escA(link)}" target="_blank" rel="noopener">↗ Abrir no Jira</a>`;
  const conferir=`<button type="button" class="btn" data-aph-conv-conferir="${escA(k)}"${st.consultando?' disabled':''}>↻ Conferir no Jira</button>`;
  if(st.fase==='conferindo') return `${tit}<div class="aph-conf-st muted small">Conferindo no Jira o que muda…</div><div class="aph-conf-acoes">${cancela()}</div>`;
  if(st.fase==='erro-leitura') return `${tit}<div class="ap-fb err">${esc(st.msg||'Não consegui conferir agora.')}</div>
    <div class="aph-conf-acoes"><button type="button" class="btn" data-aph-conv-de-novo="${escA(k)}">↻ Conferir de novo</button>${cancela()}</div>`;
  if(!c) return tit;
  const bl=Array.isArray(c.bloqueios)?c.bloqueios:[];
  if(st.fase==='conf' && bl.length){
    return `${tit}<div class="aph-conf-bloq" role="alert"><b>O Jira não aceita esta mudança:</b><ul>${bl.map(b=>`<li>${esc(b.msg||'')}${Array.isArray(b.chaves)&&b.chaves.length
      ?`<div class="aph-conf-ks">${b.chaves.map(x=>`<button type="button" class="aph-k" data-aph-ver="${escA(x)}" title="Ver a ficha de ${escA(x)}">${esc(x)}</button>`).join('')}</div>`:''}</li>`).join('')}</ul></div>
      <div class="aph-conf-acoes">${cancela('Voltar à lista')}</div>`;
  }
  const de=c.de||{}; const tipos=Array.isArray(c.tipos)?c.tipos:[]; const tipo=c.tipo||null; const stt=c.status||{};
  const avisos=Array.isArray(c.avisos)?c.avisos:[];
  const sai=avisos.find(a=>a&&a.codigo==='sai-do-epico');
  const selTipo=tipos.length>1
    ? `<select class="aph-conf-tipo" data-aph-conv-tipo="${escA(k)}" aria-label="Tipo de sub-tarefa"${st.fase!=='conf'?' disabled':''}>${tipos.map(x=>`<option value="${escA(x.id)}"${tipo&&String(tipo.id)===String(x.id)?' selected':''}>${esc(x.nome||'')}${x.sugerido?' (sugerido)':''}</option>`).join('')}</select>`
    : `<b>${esc((tipo&&tipo.nome)||'Sub-tarefa')}</b>`;
  const muda=`<div class="aph-conf-sub muted small">O que muda:</div><ul class="aph-conf-muda">
      <li><span class="aph-conf-rot">Tipo</span> ${esc(de.t||'—')} → ${selTipo}</li>
      <li><span class="aph-conf-rot">Pai</span> ${de.pai&&de.pai.k?esc(de.pai.k):'nenhum'} → <b>${esc(P)}</b>${sai?`<div class="muted small">${esc(sai.msg||'')}</div>`:''}</li>
      ${stt.muda&&stt.para?`<li><span class="aph-conf-rot">Status</span> ${esc((stt.de&&stt.de.nome)||'')} → <b>${esc(stt.para.nome||'')}</b></li>`:''}
      <li class="aph-conf-fica">✓ A chave, os comentários, anexos, vínculos e apontamentos continuam.</li></ul>`;
  const outros=avisos.filter(a=>a&&a.codigo!=='sai-do-epico'&&a.codigo!=='status-muda');
  const avHTML=outros.length?`<ul class="aph-conf-av">${outros.map(a=>`<li data-aph-conv-av="${escA(a.codigo||'')}">${esc(a.msg||'')}</li>`).join('')}</ul>`:'';
  let fim='';
  if(st.fase==='conf') fim=`<div class="aph-conf-acoes"><button type="button" class="btn primario" data-aph-conv-ok="${escA(k)}">↳ Transformar em sub-tarefa</button>${cancela()}</div>`;
  else if(st.fase==='enviando') fim=`<div class="aph-conf-st small" role="status">Transformando… pedindo ao Jira para mover ${esc(k)}.</div>
    <div class="aph-conf-acoes"><button type="button" class="btn primario" data-aph-conv-ok="${escA(k)}" disabled aria-busy="true">↳ Transformando…</button></div>`;
  else if(st.fase==='andamento') fim=`<div class="aph-conf-st small" role="status">⏳ O Jira está movendo o ticket… pode levar alguns segundos.</div>`;
  else if(st.fase==='demorou') fim=`<div class="aph-conf-st small aph-conf-aviso" role="status">O Jira ainda não terminou. <b>Não repita</b>: confira em instantes pelo ↻.${st.msg?` ${esc(st.msg)}`:''}</div>
    <div class="aph-conf-acoes">${conferir}${abreJira}</div>`;
  else if(st.fase==='incerto'){
    // o servidor respondeu em dúvida (rede/jira-fora/nao-confirmado): o texto dele vem primeiro; sem resposta legível, o aviso genérico
    const srv=st.erroSrv?`<div class="ap-fb err" role="alert">${esc(st.erroSrv)}</div>`:'';
    const linha=st.podeFechar
      ? (st.msg?esc(st.msg):`O pedido terminou e ${esc(k)} não aparece como sub-tarefa de ${esc(P)} — confira no Jira; se continuar assim, feche e tente de novo.`)
      : `${st.erroSrv?`Não sei se ${esc(k)} já foi movido.`:`Não tive a resposta do Jira — não sei se ${esc(k)} já foi movido.`} <b>Não repita</b>: confira.${st.msg?` ${esc(st.msg)}`:''}`;
    fim=`${srv}<div class="aph-conf-st small aph-conf-aviso" role="status">${linha}</div>
    <div class="aph-conf-acoes">${conferir}${abreJira}${st.podeFechar?cancela('Fechar'):''}</div>`;
  }
  else if(st.fase==='erro'){   // só recusa CERTA chega aqui (a dúvida é `incerto`)
    fim=`<div class="ap-fb err" role="alert">${esc(st.msg||'O Jira não transformou o ticket.')} Nada mudou.</div>
    <div class="aph-conf-acoes">${abreJira}${cancela('Fechar')}</div>`;
  }
  return `${tit}${muda}${avHTML}${fim}`;
}
function aphConvCorpo(k, sub){ const id=idApontar()||{}; return JSON.stringify({subtarefa:sub, issue:k, email:id.email, token:id.token}); }
async function aphConvPost(k, sub){
  let j=null, http=0, rede=false;
  try{
    const r=await fetch('/api/transicao',{method:'POST',headers:{'Content-Type':'application/json'}, body:aphConvCorpo(k, sub)});
    http=r.status; j=await r.json().catch(()=>null);
  }catch(e){ rede=true; }
  return {j, http, rede};
}
// Escolher um candidato no modo sub-tarefa (lista, Enter com um só, "Usar →" ou a oferta da recusa de hierarquia): NUNCA grava —
// abre o cartão e pede ao servidor o que muda (`conferir`).
function aphConvAbre(k, paiKey, area){
  const P=String(paiKey||'').trim().toUpperCase(); if(!P) return;
  if(aphConvEmVoo(k)){ aphConvPinta(k); return; }   // já saiu um pedido: mostra o andamento, nunca começa outro
  const fb=area&&area.querySelector('.ap-fb');
  if(P===k){ if(fb){ fb.hidden=false; fb.className='ap-fb err'; fb.textContent='Um ticket não pode ser sub-tarefa de si mesmo.'; } return; }
  if(fb){ fb.hidden=true; fb.textContent=''; }
  aphConvLarga(k);
  _aphConv[k]={k, pai:P, a:aphConvQuem(), fase:'conferindo', tipoId:'', conf:null, seq:0};
  aphConvConfere(k);
}
async function aphConvConfere(k, foco){
  const st=_aphConv[k]; if(!st || aphConvEmVoo(k)) return;
  const seq=st.seq=(st.seq||0)+1; st.fase='conferindo'; st.msg='';
  aphConvPinta(k);
  if(!idApontar()){ delete _aphConv[k]; aphConvPinta(k); abreIdentidade('transformar o ticket em sub-tarefa'); return; }
  const {j, http, rede}=await aphConvPost(k, Object.assign({acao:'conferir', pai:st.pai}, st.tipoId?{tipoId:st.tipoId}:{}));
  if(_aphConv[k]!==st || st.seq!==seq || st.fase!=='conferindo') return;   // largada, trocada ou outra conferência mais nova
  if(aphConvOutraPessoa(k, st)) return;   // trocou a identidade no meio
  if(j && j.ok===true && j.acao==='conferir'){ st.conf=j; st.fase='conf'; if(j.tipo&&j.tipo.id) st.tipoId=String(j.tipo.id); }
  else { st.fase='erro-leitura'; st.msg=(j&&j.erro)||(rede?'Erro de rede ao conferir no Jira.':`Não consegui conferir agora${http?` (HTTP ${http})`:''}.`); }
  aphConvPinta(k, foco||'ok');
}
// Confirmar: a trava é SÍNCRONA (antes de qualquer await) — duplo clique ou Enter duplo = um `converter`.
function aphConvExecuta(k){
  const st=_aphConv[k];
  if(!st){ aphConvPinta(k); return; }   // a confirmação foi largada (outro painel do mesmo ticket): o cartão sai
  if(st.emVoo || st.fase!=='conf' || !st.conf || !st.conf.pode) return;
  if(!idApontar()){ abreIdentidade('transformar o ticket em sub-tarefa'); return; }
  if(aphConvOutraPessoa(k, st)) return;   // conferido por outra identidade (troca noutra aba): a pessoa escolhe de novo
  st.emVoo=true; st.fase='enviando'; st.t0=Date.now(); st.msg=''; st.codigo=''; st.erroSrv='';
  aphConvPinta(k);
  aphConvEnvia(k, st);
}
async function aphConvEnvia(k, st){
  const tipoId=st.tipoId||(st.conf&&st.conf.tipo&&st.conf.tipo.id)||'';
  const {j, http, rede}=await aphConvPost(k, Object.assign({acao:'converter', pai:st.pai}, tipoId?{tipoId:String(tipoId)}:{}));
  if(_aphConv[k]!==st) return;
  if(aphConvOutraPessoa(k, st)) return;   // resposta que chegou depois de trocar a identidade: ignorada (nada em nome da outra pessoa)
  if(j && j.ok===true && j.feito) return aphConvSucesso(k, st, j);
  if(j && j.ok===true && j.pendente && j.taskId){ st.taskId=String(j.taskId); st.fase='andamento'; aphConvPinta(k); aphConvAgenda(k, st); return; }
  // recusa CERTA (o servidor respondeu e disse o que houve: nada foi gravado, ou o Jira recusou o Mover) × incerto (5xx, ilegível, rede) —
  // e a DÚVIDA dita pelo servidor (rede/jira-fora/nao-confirmado: o Jira pode ter movido) também é incerto (revisão de 2026-12-17)
  const certo=!rede && http>0 && http<500 && j && (j.ok===false || j.erro);
  if(certo && APH_CONV_DUVIDA.includes(String(j.codigo||''))){
    st.fase='incerto'; st.codigo=String(j.codigo); st.erroSrv=String(j.erro||''); st.msg='';
    if(!aphConvPinta(k, 'ok')) toast(`Não sei se ${k} virou sub-tarefa: ${st.erroSrv||'o Jira não confirmou'}. Não repita: abra o 🧩 do ticket e confira.`,'warn');
    return;
  }
  if(certo){
    st.fase='erro'; st.codigo=String(j.codigo||''); st.msg=j.erro||'O Jira recusou.';
    if(j.codigo==='bloqueado' && Array.isArray(j.bloqueios) && j.bloqueios.length){ st.conf=Object.assign({}, st.conf, {bloqueios:j.bloqueios, pode:false}); st.fase='conf'; st.emVoo=false; }
    if(!aphConvPinta(k)) toast(`Não transformei ${k} em sub-tarefa: ${st.msg}`,'err');
    return;
  }
  st.fase='incerto'; st.msg='';
  if(!aphConvPinta(k, 'ok')) toast(`Não sei se ${k} virou sub-tarefa (o Jira não respondeu direito). Não repita: abra o 🧩 do ticket e confira.`,'warn');
}
function aphConvAgenda(k, st){
  clearTimeout(st.timer);
  if(Date.now()-(st.t0||0)>APH_CONV_MAX_MS){
    st.fase='demorou'; st.msg='';
    if(!aphConvPinta(k)) toast(`O Jira ainda não terminou de mover ${k}. Não repita: confira em instantes pelo 🧩 do ticket.`,'warn');
    return;
  }
  st.timer=setTimeout(()=>{ aphConvAndamento(k, st, false); }, APH_CONV_POLL_MS);
}
// Uma consulta ao "Mover" (só leitura: repetir é seguro). `manual` = o "↻ Conferir" — não reagenda.
async function aphConvAndamento(k, st, manual){
  if(_aphConv[k]!==st || st.consultando || !st.taskId) return;
  if(aphConvOutraPessoa(k, st)) return;   // trocou a identidade: para de consultar (nunca com o token de outra pessoa)
  st.consultando=true; if(manual){ st.msg='Conferindo…'; aphConvPinta(k); }
  const {j, http}=await aphConvPost(k, {acao:'andamento', pai:st.pai, taskId:st.taskId});
  st.consultando=false;
  if(_aphConv[k]!==st) return;
  if(aphConvOutraPessoa(k, st)) return;   // resposta atrasada de outra identidade: ignorada
  if(j && j.ok===true && j.feito) return aphConvSucesso(k, st, j);
  if(j && j.ok===false && http===200 && APH_CONV_DUVIDA.includes(String(j.codigo||''))){
    // o Mover terminou (ou sumiu) e a releitura não achou a sub-tarefa: é a conferência que PROVA o estado final — continua incerto (o painel
    // fechado não o larga), com o texto do servidor e o "Fechar" para voltar ao normal
    clearTimeout(st.timer); st.fase='incerto'; st.codigo=String(j.codigo); st.erroSrv=String(j.erro||''); st.msg=''; st.podeFechar=true;
    if(!aphConvPinta(k)) toast(`Não sei se ${k} virou sub-tarefa: ${st.erroSrv||'o Jira não confirmou'}. Abra o 🧩 do ticket e confira.`,'warn');
    return;
  }
  if(j && j.ok===false && http===200){   // o servidor leu o fim do Mover e a releitura decidiu
    clearTimeout(st.timer); st.fase='erro'; st.codigo=String(j.codigo||''); st.msg=j.erro||'O Jira não moveu o ticket.';
    if(!aphConvPinta(k)) toast(`Não transformei ${k} em sub-tarefa: ${st.msg}`,'err');
    return;
  }
  if(http===401){ clearTimeout(st.timer); st.fase='demorou'; st.msg='Sem o seu token do Jira não consigo acompanhar.'; aphConvPinta(k); return; }
  if(manual || st.fase==='demorou'){ st.fase='demorou'; st.msg=(j&&j.ok===true&&j.pendente)?'Ainda não terminou — confira de novo em instantes.':'Não consegui consultar agora — tente de novo em instantes.'; aphConvPinta(k); return; }
  aphConvAgenda(k, st);   // pendente, rede, 5xx: segue consultando até o teto
}
// "↻ Conferir no Jira": com o número da tarefa, consulta o Mover; sem ele (resposta perdida), só LÊ o ticket (`conferir`) — nunca
// manda outro Mover. Já é sub-tarefa do pai pedido = sucesso; ainda não é = diz e libera o "Fechar".
async function aphConvConferir(k){
  const st=_aphConv[k]; if(!st || st.consultando) return;
  if(aphConvOutraPessoa(k, st)) return;
  if(st.taskId) return aphConvAndamento(k, st, true);
  st.consultando=true; st.msg='Conferindo…'; aphConvPinta(k);
  const {j}=await aphConvPost(k, Object.assign({acao:'conferir', pai:st.pai}, st.tipoId?{tipoId:st.tipoId}:{}));
  st.consultando=false;
  if(_aphConv[k]!==st) return;
  if(aphConvOutraPessoa(k, st)) return;
  if(j && j.ok===true && j.acao==='conferir'){
    const ja=(j.bloqueios||[]).some(b=>b&&b.codigo==='ja-filho');
    if(ja){ const de=j.de||{}; return aphConvSucesso(k, st, {ok:true, feito:true, ja:true, issue:k, pai:st.pai, tipo:{nome:de.t||'', ic:de.ic||''}, status:{nome:de.st||''}}, j.para); }
    st.msg=`${k} ainda não aparece como sub-tarefa de ${st.pai} no Jira — se o pedido chegou, o Jira pode estar movendo: confira de novo em instantes. Se continuar assim, feche e tente de novo.`;
    st.podeFechar=true;
  } else st.msg='Não consegui conferir agora — tente de novo em instantes.';
  aphConvPinta(k);
}
function aphConvCancela(k){
  const st=_aphConv[k]; if(!st) return;
  if(APH_CONV_VOO.includes(st.fase) && !(st.fase==='incerto' && st.podeFechar)) return;   // o pedido já saiu: só "conferir"
  clearTimeout(st.timer); delete _aphConv[k];
  aphConvAreas(k).forEach(a=>{ aphConvPintaArea(a, null); const f=a.querySelector('.aph-filtro'); if(f && !matchMedia('(pointer:coarse)').matches) f.focus(); });
}
function aphConvSucesso(k, st, j, para){
  clearTimeout(st.timer); delete _aphConv[k]; delete _aphModo[k];
  const tipoAnt=(st.conf&&st.conf.de&&st.conf.de.t)||'';
  const info=para||(st.conf&&st.conf.para)||null;
  const tp=j.tipo||{}; const sx=j.status||{};
  aphDepoisDeVincular([k], st.pai, info, {conv:{n:-1, sub:true, t:tp.nome||'', ic:tp.ic||'', st:sx.nome||''}});
  logAcao({acao:'subtarefa', t:k, de:tipoAnt, para:st.pai, ok:true}, false);
  salvaCfg();
  toast(`${k} agora é sub-tarefa de ${st.pai}${info&&info.r?` — ${info.r}`:''}.`,'ok');
  invalidaCacheDados();
  // No ⏱ Apontar o painel desta conversão terminou o trabalho e sai (só ele: as outras linhas não são tocadas). Com a pessoa digitando/
  // mexendo noutra linha (apEditando, já sem este painel — com ele aberto o apEditando é sempre verdadeiro) a lista NÃO é redesenhada por
  // baixo dela, com o cartão visto ou não (revisão de 2026-12-17): a memória já tem o novo e o próximo desenho mostra; a ficha aberta
  // repinta só o bloco 🧩.
  if(estado.vista==='apontar' && typeof apEditando==='function'){
    document.querySelectorAll('#conteudo .aph-painel').forEach(a=>{ if(a.dataset.k===k) a.remove(); });
    if(apEditando()){ if(typeof gxFichaHierPinta==='function') gxFichaHierPinta(); return; }
  }
  aphRedesenha();
}

// ---- 🧩 #276 — ✕ tirar do épico (o ticket fica sem pai) ----
function aphTiraClique(b){
  const area=b.closest('.aph-painel'); if(!area||b.disabled) return;
  const k=b.getAttribute('data-aph-tira'); const E=b.getAttribute('data-aph-tira-de')||'';
  if(b.dataset.conf!=='1'){
    b.dataset.conf='1'; b.classList.add('aph-tira-conf'); b.textContent=`Confirmar: tirar de ${E}?`;
    clearTimeout(_aphTiraT[k]);
    _aphTiraT[k]=setTimeout(()=>{ if(b.isConnected && b.dataset.conf==='1' && !b.disabled){ b.dataset.conf=''; b.classList.remove('aph-tira-conf'); b.textContent=`✕ tirar de ${E}`; } }, 4000);
    return;
  }
  clearTimeout(_aphTiraT[k]);
  aphTira(k, E, area, b);
}
async function aphTira(k, E, area, b){
  const id=idApontar(); if(!id){ abreIdentidade('tirar o ticket do épico'); return; }
  const fb=area.querySelector('.ap-fb');
  const diz=(cls,txt)=>{ if(fb){ fb.hidden=false; fb.className='ap-fb'+(cls?' '+cls:''); fb.textContent=txt; } };
  const trava=(v)=>{ [...area.querySelectorAll('button,input')].forEach(x=>{ if(!x.classList.contains('atual')) x.disabled=v; }); };
  const volta=()=>{ trava(false); b.dataset.conf=''; b.classList.remove('aph-tira-conf'); b.textContent=`✕ tirar de ${E}`; };
  trava(true); diz('', `Tirando ${k} de ${E}…`);
  let j=null;
  try{
    j=await fetch('/api/transicao',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({epico:true, semPai:true, issues:[k], email:id.email, token:id.token})}).then(r=>r.json());
  }catch(e){ diz('err','Erro de rede: '+(e.message||e)+' — nada foi confirmado; tente de novo.'); volta(); return; }
  if(!j || !j.ajustados){
    const f=(j&&j.falhas&&j.falhas[0])||null;
    diz('err', (f&&f.erro)||(j&&j.erro)||`Não consegui tirar ${k} de ${E}.`); volta(); return;
  }
  aphDepoisDeVincular([k], '', null);
  logAcao({acao:'epico-tirar', t:k, de:E, ok:true}, false);
  salvaCfg();
  toast(`${k} saiu de ${E} — agora está sem épico.`,'ok');
  aphRedesenha();
}

// R156 — ficha mínima dos tickets que nenhuma fonte conhece (o 📆 Hoje lê só o `?dia=1`, que não traz o pai). Até 24 por
// voo, 4 leituras de cada vez, cada chave no máximo UMA vez por sessão (erro não insiste). true = alguma ficha chegou.
function aphGaranteFichas(ks){
  if(_aphFichasP) return _aphFichasP;
  const vistos=new Set(); const falt=[];   // ficha com erro de leitura: tenta de novo depois de ~60 s
  (ks||[]).forEach(k=>{ if(!k||vistos.has(k)) return; vistos.add(k); if(aphTicketDe(k)) return; const f=_aphFichas[k]; if(f && !(f.erro && Date.now()-(f.ts||0)>60000)) return; falt.push(k); });
  if(!falt.length) return Promise.resolve(false);
  const lote=falt.slice(0,24);
  lote.forEach(k=>{ _aphFichas[k]={pend:true}; });
  _aphFichasP=(async()=>{
    let mudou=false;
    for(let i=0;i<lote.length;i+=4){
      await Promise.all(lote.slice(i,i+4).map(async k=>{
        try{
          const r=await fetch(`/api/vencimentos?detalhe=${encodeURIComponent(k)}${aphFichaSuja()?'&nocache=1':''}`);
          const j=await r.json();
          if(!j || j.erro || !j.k) throw new Error((j&&j.erro)||'ficha inválida');
          _aphFichas[k]={k:j.k, resumo:j.resumo||'', p:j.p||'', t:j.t||'', tIcon:j.tIcon||'', status:j.status||'', n:(typeof j.n==='number')?j.n:undefined,
            sub:!!j.sub, pai:j.pai||'', paiResumo:j.paiResumo||'', pais:j.pais||{}};
          aphReaplica(_aphFichas[k]);
          mudou=true;
        }catch(e){ _aphFichas[k]={erro:true, ts:Date.now()}; }
      }));
    }
    return mudou;
  })().finally(()=>{ _aphFichasP=null; });
  return _aphFichasP;
}

// ---- Listeners delegados (R156: no document — valem na tela (#conteudo) e na ficha (#modal-body)) ----
function aphAlvoValido(e){ const a=e.target; return !!(a && a.closest && a.closest('#conteudo, #modal-body')); }
document.addEventListener('click',(e)=>{
  if(!aphAlvoValido(e)) return;
  const b=e.target.closest('button'); if(!b) return;
  const emModal=!!b.closest('#modal-body');
  if(b.hasAttribute('data-aph-pai')){ escondeTip(); aphTogglePainel(b); }
  else if(b.hasAttribute('data-aph-ver')){ escondeTip(); const k=b.getAttribute('data-aph-ver');
    if(emModal && typeof gxFichaVai==='function') gxFichaVai(k); else abreModalTicket(k); }
  else if(b.hasAttribute('data-aph-pai-ficha')){ escondeTip(); abreModalTicket(b.getAttribute('data-aph-pai-ficha'), null, {seletor:true}); }
  else if(b.hasAttribute('data-aph-esc')){ const area=b.closest('.aph-painel'); if(!area) return;
    const k=area.dataset.k; const t=aphTicketDe(k, aphExtraDe(area)); if(!t) return;
    const modo=aphModoDe(t, k); const nivel=aphNivelLista(t, modo);
    if(modo==='sub'){ aphConvAbre(k, b.getAttribute('data-aph-esc'), area); return; }   // #276: escolher NÃO grava — abre a confirmação
    const c=_aphCand[t.p+'|'+nivel]; const x=c&&c.itens&&c.itens.find(i=>i.k===b.getAttribute('data-aph-esc'));
    aphAplica(k, b.getAttribute('data-aph-esc'), x?{r:x.r, t:x.t, ic:x.ic, st:x.st, n:nivel, pai:x.pai||null}:null, area); }
  else if(b.hasAttribute('data-aph-chave-do')){ aphUsaChave(b); }
  else if(b.hasAttribute('data-aph-lote')){ escondeTip(); aphAbreLote(b); }
  else if(b.hasAttribute('data-aph-agrupa')){ if(estado.vista!=='apontar') return; escondeTip(); aphAgrupaGrava(!aphAgrupaLigado()); renderApontar(); }
  else if(b.hasAttribute('data-aph-recarrega')){ const area=b.closest('.aph-painel'); const k=b.getAttribute('data-aph-recarrega');
    const t=aphTicketDe(k, aphExtraDe(b)); if(!area||!t) return; const l=area.querySelector('.aph-lista'); if(l) l.innerHTML='<div class="muted small">Carregando…</div>';
    aphCandidatos(t.p, aphNivelLista(t, aphModoDe(t, k)), true).then(()=>aphPintaLista(area)).catch(err=>{ if(l) l.innerHTML=`<div class="ap-fb err">Não consegui ler os candidatos: ${esc(err.message||err)}</div>`; }); }
  // ---- #276: modos, ✕ tirar do épico e o cartão de confirmação da conversão em sub-tarefa ----
  else if(b.hasAttribute('data-aph-modo')){ escondeTip(); aphTrocaModo(b); }
  else if(b.hasAttribute('data-aph-tira')){ escondeTip(); aphTiraClique(b); }
  else if(b.hasAttribute('data-aph-conv-ok')){ aphConvExecuta(b.getAttribute('data-aph-conv-ok')); }
  else if(b.hasAttribute('data-aph-conv-cancela')){ aphConvCancela(b.getAttribute('data-aph-conv-cancela')); }
  else if(b.hasAttribute('data-aph-conv-de-novo')){ const k=b.getAttribute('data-aph-conv-de-novo'); if(_aphConv[k] && _aphConv[k].fase==='erro-leitura') aphConvConfere(k); }
  else if(b.hasAttribute('data-aph-conv-conferir')){ aphConvConferir(b.getAttribute('data-aph-conv-conferir')); }
  else if(b.hasAttribute('data-aph-conv-oferta')){ const area=b.closest('.aph-painel'); if(!area) return;
    const k=area.dataset.k; const P=b.getAttribute('data-aph-conv-oferta'); const host=aphHostDe(area); if(!host) return;
    _aphModo[k]='sub'; aphConvLarga(k); area.remove();
    const nova=aphAbrePainel(host, k, 'sub'); if(nova) aphConvAbre(k, P, nova); }
});
// #276: trocar o tipo de sub-tarefa (só quando o projeto tem mais de um) refaz a conferência — o status de destino depende do tipo.
document.addEventListener('change',(e)=>{
  if(!aphAlvoValido(e)) return;
  const s=e.target; if(!s||!s.matches||!s.matches('[data-aph-conv-tipo]')) return;
  const k=s.getAttribute('data-aph-conv-tipo'); const st=_aphConv[k]; if(!st||st.fase!=='conf') return;
  st.tipoId=String(s.value||''); aphConvConfere(k, 'tipo');
});
document.addEventListener('input',(e)=>{
  if(!aphAlvoValido(e)) return;
  const f=e.target; if(!f||!f.classList||!f.classList.contains('aph-filtro')) return;
  const area=f.closest('.aph-painel'); if(!area) return;
  _aphFiltro[area.dataset.k]=f.value; aphPintaLista(area);
});
document.addEventListener('keydown',(e)=>{
  if(!aphAlvoValido(e)) return;
  const f=e.target; if(e.key!=='Enter'||!f||!f.classList) return;
  const area=f.closest&&f.closest('.aph-painel'); if(!area) return;
  if(f.classList.contains('aph-chave')){ e.preventDefault(); e.stopPropagation(); const b=area.querySelector('[data-aph-chave-do]'); if(b) aphUsaChave(b); }
  else if(f.classList.contains('aph-filtro')){ e.preventDefault(); e.stopPropagation();
    // Enter só escolhe quando o filtro deixou UM candidato — Enter "de reflexo" com a lista inteira gravaria um épico qualquer
    const cs=[...area.querySelectorAll('.aph-cand:not(.atual)')];
    if(String(f.value||'').trim() && cs.length===1) cs[0].click();
    else if(cs.length) cs[0].focus(); }
});
