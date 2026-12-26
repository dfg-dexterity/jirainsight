// Jira Insights · 20i · 🧟 FILA DE TRIAGEM DOS TICKETS PARADOS (R319, GitHub #98, #99 e #104): os tickets abertos que já receberam horas e estão sem
// responsável, sem descrição, sem mudar de status ou com a revisão vencida, do que tem mais horas para o que tem menos. Um a um ou em lote, a pessoa
// diz o MOTIVO (👻 Fantasma · 💤 Esquecido · ⏸ Despriorizado · 📦 Backlog puro) com a data de revisão, ou ENCERRA o ticket. O motivo mora NO TICKET DO JIRA (rótulo +
// comentário com marcador): quem monta e interpreta é o servidor (api/_lib/triagem.js, formato e regras no cabeçalho) — esta tela nunca escreve
// rótulo nem marcador. Classificado sai da fila e volta sozinho na data. Prefixo `trg`.
//
// Regras desta tela:
//   • leitura que falha NUNCA aparece como fila vazia; lista cortada é dita; administrativo fica de fora com a contagem à vista;
//   • nada é gravado antes do botão do modal; a trava do envio é síncrona (antes de qualquer await); no máximo TRG_LOTE_MAX por vez, 3 em paralelo;
//   • encerrar pede o porquê e, em lote, a caixa "Entendo que N tickets serão encerrados"; em lote só gestor, admin ou gerente do projeto (o
//     servidor confere de novo: `lote:true`); encerrar UM é de qualquer pessoa, como já era pela mudança de status;
//   • o que já foi feito não é reenviado; resposta sem confirmação (5xx, rede, corpo ilegível, `nao-confirmado`) vira ❓ e só se CONFERE, nunca se repete;
//   • para as outras telas: `trgSeloHTML(t)`, `trgForaCobranca(t)` e `trgVai({proj})`, sempre com guarda `typeof`.

// <trg-puras> (sem DOM nem estado: tests/triagem.test.mjs roda este bloco e o compara com a lib do servidor)
const TRG_MOT=[
  { m:'fantasma', ic:'👻', rot:'Fantasma', rev:30, def:'Recebeu horas e nunca teve descrição do que é para entregar.' },
  { m:'esquecido', ic:'💤', rot:'Esquecido', rev:30, def:'Tinha gestão e parou; ninguém decidiu parar.' },
  { m:'despriorizado', ic:'⏸', rot:'Despriorizado', rev:30, def:'Posto de lado de propósito. Diga por quê e quando revisar.' },
  { m:'backlog', ic:'📦', rot:'Backlog puro', rev:90, def:'Nunca teve intenção de execução imediata.' } ];
const TRG_SINAIS=['sem-resp','sem-desc','st-parado','revisao'];
const trgMotDe=(m)=>TRG_MOT.find(x=>x.m===m)||null;
const trgMais=(iso,n)=>new Date(Date.parse(iso+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
// Posto de lado de propósito e a revisão ainda não chegou = fora da contagem e da cobrança dos parados (o espelho de trgForaDaCobranca do servidor).
function trgForaCobrancaEm(tg, hoje){ return !!(tg&&(tg.m==='despriorizado'||tg.m==='backlog')&&tg.rev&&tg.rev>hoje); }
// Refaz sinais, sugestão e "está na fila" de um item depois de mudar a classificação ou o responsável dele aqui na tela.
function trgRecalcula(t){
  const s=[]; if(!t.respId) s.push('sem-resp'); if(Number(t.descLen||0)<40) s.push('sem-desc'); if(Number(t.stFaixa)>0) s.push('st-parado'); if(t.tg&&t.tg.vencida) s.push('revisao');
  t.sinais=s; t.naFila=t.tg?!!t.tg.vencida:s.length>0;
  t.sug=t.tg?'':(s.includes('sem-desc')?'fantasma':(s.includes('st-parado')?(t.statCat==='new'?'backlog':'esquecido'):''));
  return t;
}
const trgSemAcento=(s)=>String(s==null?'':s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
// Recorte de projeto, responsável e administrativo (é sobre ele que os números do topo contam).
function trgRecorte(itens, F){ return (itens||[]).filter(t=>(F.admin||!t.admin)&&(!F.proj||t.p===F.proj)&&(!F.resp||(F.resp==='__none__'?!t.respId:t.respId===F.resp))); }
function trgNumeros(rec){
  const soma=(l)=>({ n:l.length, seg:l.reduce((a,t)=>a+Number(t.seg||0),0) });
  const fila=rec.filter(t=>t.naFila); const cls=rec.filter(t=>t.tg&&!t.naFila); const mot={}; const sin={};
  TRG_MOT.forEach(m=>{ mot[m.m]=cls.filter(t=>t.tg.m===m.m).length; }); TRG_SINAIS.forEach(s=>{ sin[s]=fila.filter(t=>t.sinais.includes(s)).length; });
  return { fila:soma(fila), semResp:soma(fila.filter(t=>t.sinais.includes('sem-resp')&&t.seg>0)), cls:cls.length, mot, sin };
}
// A lista da aba aberta: sinal (A triar) ou motivo (Classificados) + busca.
function trgLista(rec, F){
  const q=trgSemAcento(F.busca).trim();
  return rec.filter(t=>(F.aba==='class'?(t.tg&&!t.naFila&&(!F.motivo||t.tg.m===F.motivo)):(t.naFila&&(!F.sinal||t.sinais.includes(F.sinal))))
    &&(!q||trgSemAcento([t.k,t.resumo,t.resp,t.t,t.status].join(' ')).includes(q)));
}
// </trg-puras>

const TRG_TTL_MS=5*60*1000, TRG_LOTE_MAX=50, TRG_PARALELO=3, TRG_PAG=100, TRG_TXT_MAX=500;
const TRG_DIAS=[30,90,180];
estado.triagem={ dados:null, chave:'', lidoEm:0, carregando:'', erro:'', sujo:false, seq:0, cortou:false, projs:null,
  aba:'fila', proj:'', resp:'', sinal:'', motivo:'', dias:30, admin:false, busca:'', sel:{}, mostra:TRG_PAG, arma:'', gravando:{} };
let _trgM=null;   // o modal: {modo, ks, itens, lote, motivo, rev, revTocada, txt, dest, ciente, tr:{K:id}, st:{K:{s,…}}, rodando, rodou, eu}
const trgHojeBR=(iso)=>iso?`${iso.slice(8,10)}/${iso.slice(5,7)}/${iso.slice(0,4)}`:'';
const trgItem=(k)=>((estado.triagem.dados&&estado.triagem.dados.itens)||[]).find(t=>t.k===k)||null;
const trgEu=()=>{ const id=idApontar(); return id?String(id.accountId||id.email||''):''; };
const trgProjNome=(p)=>{ const x=(estado.triagem.projs||{})[p]||(_projetosCache||[]).find(y=>y&&y.key===p); return x&&x.nome&&x.nome!==p?`${p} — ${x.nome}`:p; };

// ---------------------------------------------------------------- contrato público (15, 20, 20b, 20f)
function trgForaCobranca(t, hoje){ return trgForaCobrancaEm(t&&t.tg, hoje||hojeSP()); }
function trgSeloHTML(t){
  const g=t&&t.tg; const m=g&&trgMotDe(g.m); if(!m) return '';
  const venc=!!(g.rev&&g.rev<=hojeSP()); const quando=g.rev?(venc?` · ⏰ revisão venceu em ${fmtBR(g.rev)}`:` · revisar em ${fmtBR(g.rev)}`):'';
  const tip=`🧟 Triagem: ${m.rot} — ${m.def} `+(venc?'A data de revisão passou: o ticket voltou para a Fila de triagem.'
    :(trgForaCobranca(t)?`Fora da contagem e da cobrança dos parados até ${trgHojeBR(g.rev)}, quando volta para a Fila de triagem.`:(g.rev?`Volta para a Fila de triagem em ${trgHojeBR(g.rev)}.`:'Sem data de revisão.')));
  return `<span class="trg-selo trg-s-${escA(m.m)}${venc?' venc':''}" title="${escA(tip)}">${m.ic} ${esc(m.rot.toLowerCase())}${esc(quando)}</span>`;
}
function trgVai(o){ const s=estado.triagem; o=o||{}; Object.assign(s,{ aba:'fila', proj:o.proj||'', resp:'', sinal:o.sinal||'', motivo:'', busca:'', sel:{}, mostra:TRG_PAG }); vaiPara('triagem'); }
// Encerrar em LOTE tickets deste projeto: gestor, admin ou gerente dele (o mesmo que o servidor confere).
function trgPodeLote(p){
  const ps=papeisDe(); if(ps.includes('gestor')||ps.includes('admin')) return true;
  const id=idApontar()||{}; const eu=[id.accountId,id.email].filter(Boolean).map(x=>String(x).toLowerCase()); const g=(cfg.projGerentes&&typeof cfg.projGerentes==='object')?cfg.projGerentes[p]:null;
  return Array.isArray(g)&&g.some(x=>eu.includes(String(x||'').trim().toLowerCase()));
}
const trgLoteFora=(ts)=>[...new Set(ts.map(t=>t.p).filter(p=>!trgPodeLote(p)))].sort();
// Tickets na fila (aba e menu): só com a lista já lida; null = não sei.
function trgFilaN(){ const d=estado.triagem.dados; return d?trgNumeros(trgRecorte(d.itens,{})).fila.n:null; }

// ---------------------------------------------------------------- leitura
// O projeto só vai ao servidor quando a lista de todos veio cortada (senão o filtro é em memória).
const trgChave=()=>{ const s=estado.triagem; return `${s.dias}|${s.cortou&&s.proj?s.proj:''}`; };
function trgGarante(forca){
  const s=estado.triagem; const ch=trgChave();
  if(s.carregando===ch) return;
  if(!forca){
    if(_trgM) return;                                                       // nunca por baixo do modal aberto
    if(s.erro&&s.erroCh===ch) return;                                       // falhou: espera o "Tentar de novo" (ou outro recorte)
    if(s.dados&&s.chave===ch&&Date.now()-s.lidoEm<TRG_TTL_MS) return;       // `sujo` só faz a PRÓXIMA leitura ir sem cache: o índice do Jira atrasa alguns segundos
  }
  const [dias,proj]=ch.split('|'); const seq=++s.seq; const nc=!!forca||s.sujo||tkNocache();
  s.carregando=ch; s.erro='';
  fetch(`/api/vencimentos?triagem=1&dias=${dias}${proj?`&projetos=${encodeURIComponent(proj)}`:''}${nc?'&nocache=1':''}`).then(jsonOuErro).then(j=>{
    if(seq!==s.seq) return; s.carregando='';
    if(!j||j.erro||!j.meta||!Array.isArray(j.itens)) throw new Error((j&&j.erro)||'o servidor não devolveu a fila (recarregue a página)');
    s.dados=j; s.chave=ch; s.lidoEm=Date.now(); if(nc) s.sujo=false;
    const cortou=!!(j.meta.truncado&&(j.meta.truncado.cand||j.meta.truncado.class));
    if(!proj){ s.cortou=cortou; s.projs=j.projetos||{}; if(cortou) garanteProjetos().then(()=>{ if(estado.vista==='triagem'&&!_trgM) renderTriagem(); }).catch(()=>{}); }
    trgRedesenha();
  }).catch(e=>{ if(seq!==s.seq) return; s.carregando=''; s.erro=humanizaErro(e); s.erroCh=ch; trgRedesenha(); });
}
function trgRedesenha(){ if(estado.vista==='triagem') renderTriagem(); if(typeof renderAbas==='function'){ try{ renderAbas(); }catch(e){} } }
// Uma escrita desta tela terminou: a leitura que estava no ar é anterior a ela e não vale; a próxima vai sem cache.
function trgEscreveu(){ const s=estado.triagem; s.sujo=true; s.seq++; s.carregando=''; invalidaCacheDados(); if(estado.gp) estado.gp.cache={}; }

// ---------------------------------------------------------------- tela
function trgChipSinal(t,x){
  const dias=(estado.triagem.dados.meta||{}).dias||30;
  if(x==='sem-resp') return '<span class="trg-chip err" title="Ninguém responde por este ticket">👤 sem responsável</span>';
  if(x==='sem-desc') return '<span class="trg-chip" title="Descrição vazia ou só com os títulos do modelo (menos de 40 caracteres úteis)">📄 sem descrição</span>';
  if(x==='st-parado') return `<span class="trg-chip" title="${escA(`O status não muda há ${t.stFaixa||dias} dias ou mais${t.catDesde?` — na mesma categoria desde ${trgHojeBR(t.catDesde)}`:''}`)}">🧊 status há ${t.stFaixa||dias}+ dias</span>`;
  return `<span class="trg-chip warn" title="${escA('A data marcada na classificação chegou: decida de novo')}">⏰ revisão venceu em ${esc(fmtBR(t.tg&&t.tg.rev))}</span>`;
}
function trgAcoesHTML(t){
  const k=escA(t.k); const cl=estado.triagem.aba==='class'; const g=!!estado.triagem.gravando[t.k];
  return `<button type="button" class="btn" data-trg-cl="${k}"${g?' disabled':''}>${cl?'🏷 Reclassificar':'🏷 Classificar'}</button><button type="button" class="btn" data-trg-enc="${k}"${g?' disabled':''} title="Encerra o ticket no Jira (pede o porquê antes)">✅ Encerrar</button>`
    +(t.tg?`<button type="button" class="btn${estado.triagem.arma===t.k?' trg-arma':''}" data-trg-limpa="${k}"${g?' disabled':''} title="Tira o rótulo da triagem do ticket no Jira; ele volta para a fila se ainda tiver algum sinal">${g?'tirando…':(estado.triagem.arma===t.k?'Confirmar: tirar?':'✕ tirar a classificação')}</button>`:'');
}
function trgLinhaHTML(t){
  const s=estado.triagem; const k=escA(t.k); const m=t.tg&&trgMotDe(t.tg.m);
  const sinais=(m?trgSeloHTML(t):'')+t.sinais.filter(x=>!(x==='revisao'&&m)).map(x=>trgChipSinal(t,x)).join('')
    +(t.sug&&trgMotDe(t.sug)?`<button type="button" class="trg-sug" data-trg-sug="${k}" title="Só uma sugestão, pelos sinais do ticket — clique para abrir com este motivo marcado">sugestão: ${trgMotDe(t.sug).ic} ${esc(trgMotDe(t.sug).rot)}</button>`:'');
  return `<tr data-trg-k="${k}"${s.sel[t.k]?' class="sel"':''}>
    <td class="trg-c-sel"><label class="trg-chk"><input type="checkbox" data-trg-sel="${k}"${s.sel[t.k]?' checked':''} aria-label="Marcar ${k}"></label></td>
    <td class="trg-c-tk"><button type="button" class="trg-key" data-trg-ficha="${k}" title="Abrir a ficha do ticket">${esc(t.k)}</button> <span class="trg-res">${esc(t.resumo||'(sem título)')}</span>
      <div class="trg-meta">${esc(trgProjNome(t.p))} · ${esc(t.t||'—')}${t.admin?' · administrativo':''}</div></td>
    <td class="trg-c-st">${esc(t.status||'—')}</td>
    <td class="trg-c-resp">${t.resp?esc(t.resp):'<span class="muted">sem responsável</span>'}</td>
    <td class="trg-c-h"><b>${t.seg?fmtH(t.seg):'0h'}</b></td>
    <td class="trg-c-sin"><div class="trg-chips">${sinais||'<span class="muted">—</span>'}</div></td>
    <td class="trg-c-ac"><div class="trg-acs">${trgAcoesHTML(t)}</div></td></tr>`;
}
function trgKpiHTML(id, rot, n, sub, on, tip, cls){
  return `<button type="button" class="trg-kpi ${cls||''}" data-trg-f="${id}" aria-pressed="${on}" title="${escA(tip)}"><span class="l">${rot}</span><span class="v">${n}</span>${sub?`<span class="s">${sub}</span>`:''}</button>`;
}
function trgOpcoes(){
  const s=estado.triagem; const itens=(s.dados&&s.dados.itens)||[];
  // lista cortada: um projeto pode ter ficado inteiro de fora — oferece todos os que o painel conhece
  const todos=s.cortou?Object.keys(projetosUnidos()).concat((_projetosCache||[]).map(p=>p&&p.key)).filter(Boolean):[];
  const ps=[...new Set(Object.keys(s.projs||{}).concat(todos))].sort((a,b)=>trgProjNome(a).localeCompare(trgProjNome(b),'pt'));
  const rs={}; itens.forEach(t=>{ if(t.respId) rs[t.respId]=t.resp||t.respId; });
  return { proj:`<option value="">Projeto: todos</option>`+(s.proj&&!ps.includes(s.proj)?[s.proj,...ps]:ps).map(p=>`<option value="${escA(p)}"${s.proj===p?' selected':''}>${esc(trgProjNome(p))}</option>`).join(''),
    resp:`<option value="">Responsável: todos</option><option value="__none__"${s.resp==='__none__'?' selected':''}>— sem responsável —</option>`
      +Object.keys(rs).sort((a,b)=>rs[a].localeCompare(rs[b],'pt')).map(a=>`<option value="${escA(a)}"${s.resp===a?' selected':''}>${esc(rs[a])}</option>`).join('') };
}
function renderTriagem(){
  const cont=document.getElementById('conteudo'); const s=estado.triagem;
  trgGarante();
  const foco=trgFocoGuarda(cont);
  const lendo=!!s.carregando;
  const hora=s.lidoEm?new Date(s.dados&&s.dados.meta&&Date.parse(s.dados.meta.geradoEm)||s.lidoEm).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',timeZone:'America/Sao_Paulo'}):'';
  const cab=(extra)=>`<div class="card full trg-cab"><div class="trg-tit"><h2>🧟 Fila de triagem</h2>
      <span class="muted small" id="trg-lido">${lendo?'Lendo os tickets no Jira…':(hora?`lido às ${esc(hora)}`:'')}</span>
      <button type="button" class="btn" id="trg-refresh"${lendo?' disabled':''} title="Lê de novo direto do Jira">↻ Atualizar</button></div>${extra||''}</div>`;
  if(!s.dados){
    cont.replaceChildren(el(`<div id="trg">${s.erro?cab(`<div class="erro" id="trg-erro"><b>Não consegui ler a fila de triagem.</b> ${esc(s.erro)}<div style="margin-top:8px"><button type="button" class="btn" id="trg-retry">↻ Tentar de novo</button></div></div>`)
      :cab('<div class="estado">Procurando os tickets parados com horas…</div>')}</div>`));
    return trgFocoVolta(cont,foco);
  }
  const M=s.dados.meta||{}; const rec=trgRecorte(s.dados.itens,s); const N=trgNumeros(rec); const lista=trgLista(rec,s); const cl=s.aba==='class';
  // só o que está na lista continua marcado: ninguém decide sobre ticket que não está vendo
  const naLista=new Set(lista.map(t=>t.k)); Object.keys(s.sel).forEach(k=>{ if(!naLista.has(k)) delete s.sel[k]; });
  const nAdm=s.dados.itens.filter(t=>t.admin).length; const op=trgOpcoes(); const T=M.truncado||{}; const dias=M.dias||s.dias;
  const kpis=`<div class="trg-kpis" id="trg-kpis" role="group" aria-label="Números da triagem — cada um filtra a lista">
    ${trgKpiHTML('fila','🧟 A triar',N.fila.n,fmtH(N.fila.seg),!cl&&!s.sinal,'Abertos com horas e ao menos um sinal, ainda sem decisão (ou com a revisão vencida)')}
    ${trgKpiHTML('sem-resp','🚨 Sem responsável, com horas',N.semResp.n,fmtH(N.semResp.seg),!cl&&s.sinal==='sem-resp','O caso mais grave: alguém trabalhou e ninguém responde pelo ticket',N.semResp.n?'grave':'')}
    ${TRG_MOT.map(m=>trgKpiHTML(m.m,`${m.ic} ${m.rot}`,N.mot[m.m],'',cl&&s.motivo===m.m,m.def+' Já classificados, com a revisão no futuro.')).join('')}</div>`;
  const graves=rec.filter(t=>t.naFila&&t.sinais.includes('sem-resp')&&t.seg>0);
  const grave=!cl&&!s.sinal&&graves.length?`<div class="card full trg-grave" id="trg-grave"><h3>🚨 ${graves.length===1?'1 ticket sem responsável já recebeu':`${graves.length} tickets sem responsável já receberam`} ${fmtH(N.semResp.seg)}</h3>
    ${graves.slice(0,5).map(t=>`<div class="trg-g-l"><button type="button" class="trg-key" data-trg-ficha="${escA(t.k)}" title="Abrir a ficha do ticket">${esc(t.k)}</button><span class="trg-res">${esc(t.resumo||'(sem título)')}</span><b>${fmtH(t.seg)}</b><button type="button" class="btn" data-trg-atr="${escA(t.k)}">👤 Atribuir…</button></div>`).join('')}
    ${graves.length>5?`<button type="button" class="trg-lnk" data-trg-f="sem-resp">ver todos os ${graves.length}</button>`:''}</div>`:'';
  const avisos=(s.erro?`<div class="aviso" id="trg-erro">⚠ Não consegui atualizar: ${esc(s.erro)} Os dados abaixo são de ${esc(hora)}. <button type="button" class="btn" id="trg-retry">↻ Tentar de novo</button></div>`:'')
    +(T.cand||T.class?`<div class="aviso" id="trg-corte">⚠ Lista cortada em ${s.dados.itens.length} tickets — os de menos horas ficaram de fora${s.chave.endsWith('|')?'; filtre por projeto para ver o resto':''}.</div>`:'')
    +(_trgM&&(_trgM.rodando||trgPend(_trgM).length)&&!trgMAberto()?`<div class="aviso" id="trg-volta">${_trgM.rodando?'⏳ A gravação da triagem ainda está em andamento.':`⚠ A última gravação deixou ${trgPend(_trgM).length} ticket(s) sem resultado.`} <button type="button" class="btn" data-trg-ver="1">Ver</button></div>`:'');
  const chips=cl?TRG_MOT.map(m=>[m.m,`${m.ic} ${m.rot} (${N.mot[m.m]})`,s.motivo===m.m]):[['sem-resp','👤 sem responsável'],['sem-desc','📄 sem descrição'],['st-parado',`🧊 status há ${dias}+ dias`],['revisao','⏰ revisão vencida']].map(([x,r])=>[x,`${r} (${N.sin[x]})`,s.sinal===x]);
  const filtros=`<div class="trg-fil">
    <select id="trg-proj" aria-label="Projeto">${op.proj}</select><select id="trg-resp" aria-label="Responsável">${op.resp}</select>
    <input type="search" id="trg-busca" placeholder="Buscar chave, título, pessoa…" value="${escA(s.busca)}" aria-label="Buscar na lista">
    <span class="trg-dias" role="group" aria-label="Status sem mudar há">🧊 sem mudar há ${TRG_DIAS.map(d=>`<button type="button" class="chip" data-trg-dias="${d}" aria-pressed="${s.dias===d}">${d} dias</button>`).join('')}</span>
    <label class="trg-adm"><input type="checkbox" id="trg-adm"${s.admin?' checked':''}> incluir administrativos (${nAdm})</label></div>
    <div class="trg-fil trg-sin" role="group" aria-label="${cl?'Motivo':'Sinal'}">${chips.map(([x,r,on])=>`<button type="button" class="chip" data-trg-x="${x}" aria-pressed="${on}">${esc(r)}</button>`).join('')}</div>`;
  const vis=lista.slice(0,s.mostra); const nMarca=Math.min(lista.length,TRG_LOTE_MAX); const nSel=Object.keys(s.sel).length;
  const vazio=cl?(N.cls?'Nenhum classificado com estes filtros.':'Nenhum ticket classificado com revisão no futuro.')
    :(N.fila.n?'Nenhum ticket da fila com estes filtros.':(rec.length||!s.proj&&!s.resp?'✓ Nada a triar: nenhum ticket aberto com horas está parado, sem responsável ou sem descrição.':'Nada a triar neste recorte.'));
  const tab=lista.length?`<div class="scroll-x"><table class="trg-tab"><thead><tr><th class="trg-c-sel"><label class="trg-chk"><input type="checkbox" id="trg-todos"${nSel&&nSel===nMarca?' checked':''} aria-label="Marcar os ${nMarca} primeiros da lista"></label></th><th>Ticket</th><th>Status</th><th>Responsável</th><th class="trg-c-h">Horas</th><th>${cl?'Motivo e sinais':'Sinais'}</th><th>Decisão</th></tr></thead>
    <tbody>${vis.map(trgLinhaHTML).join('')}</tbody></table></div>${lista.length>vis.length?`<button type="button" class="btn" id="trg-mais">Mostrar mais ${Math.min(TRG_PAG,lista.length-vis.length)} (de ${lista.length})</button>`:''}`
    :`<div class="estado" id="trg-vazio">${esc(vazio)}</div>`;
  cont.replaceChildren(el(`<div id="trg"${lendo?' aria-busy="true"':''}>
    ${cab(`<details id="trg-como"><summary>📖 Como a fila é montada</summary><p>Entram os tickets <b>abertos</b> que <b>já receberam horas</b> e têm pelo menos um sinal: 👤 sem responsável · 📄 sem descrição · 🧊 status sem mudar há ${dias} dias ou mais · ⏰ revisão marcada que já venceu. Uma descrição só com os títulos do modelo também ganha o sinal 📄 quando o ticket entra na fila por outro motivo.${(M.ignora||[]).length?` A mudança de status em massa de ${M.ignora.map(d=>esc(trgHojeBR(d))).join(', ')} (migração do fluxo no Jira) não conta como movimento.`:''}</p>
      <p>Reunião, rotina, ausência e tipos não faturáveis ficam de fora (${nAdm} agora). A ordem é pelas horas já apontadas.</p>
      <p>Classificar <b>não muda o status</b> do ticket: grava um rótulo no Jira e, quando há texto, um comentário. Na data de revisão ele volta sozinho para a fila. ⏸ Despriorizado e 📦 Backlog saem da cobrança de parados até essa data.</p></details>`)}
    ${avisos}${kpis}${grave}
    <div class="card full"><div class="trg-abas" role="group" aria-label="Lista"><button type="button" class="chip" data-trg-aba="fila" aria-pressed="${!cl}">🧟 A triar (${N.fila.n})</button><button type="button" class="chip" data-trg-aba="class" aria-pressed="${cl}">🗂 Classificados (${N.cls})</button></div>
      ${filtros}${tab}</div>
    ${nSel?trgLoteHTML(lista.filter(t=>s.sel[t.k]),lista.length):''}</div>`));
  const como=document.getElementById('trg-como'); if(como) como.open=!!s.como;
  trgFocoVolta(cont,foco);
}
function trgLoteHTML(ts, total){
  const seg=ts.reduce((a,t)=>a+Number(t.seg||0),0); const fora=ts.length>1?trgLoteFora(ts):[];
  const pq=fora.length?`Encerrar em lote é para gestor, admin ou gerente do projeto — há marcados de ${fora.join(', ')}. Você pode encerrar um por vez.`:'';
  return `<div class="trg-lote" id="trg-lote" role="region" aria-label="Ações para os marcados"><span class="n"><b>${ts.length}</b> marcado${ts.length>1?'s':''} · ${fmtH(seg)}</span>
    <button type="button" class="btn primario" data-trg-lcl="1">🏷 Classificar ${ts.length>1?`os ${ts.length}`:'este'}…</button>
    <button type="button" class="btn" data-trg-lenc="1"${pq?` disabled title="${escA(pq)}"`:''}>✅ Encerrar ${ts.length>1?`os ${ts.length}`:'este'}…</button>
    <button type="button" class="btn" data-trg-lx="1">desmarcar</button>
    ${pq?`<span class="muted small" id="trg-lote-pq">${esc(pq)}</span>`:''}
    ${ts.length>=TRG_LOTE_MAX&&total>TRG_LOTE_MAX?`<span class="muted small">No máximo ${TRG_LOTE_MAX} por vez.</span>`:''}</div>`;
}
// O redesenho troca os nós: devolve o foco (e o cursor) ao mesmo controle.
const TRG_ATRS=['data-trg-mot','data-trg-f','data-trg-aba','data-trg-x','data-trg-dias','data-trg-sel','data-trg-cl','data-trg-limpa','data-trg-atr','data-trg-ficha','data-trg-sug','data-trg-lx','data-trg-lcl','data-trg-lenc','data-trg-enc','data-trg-dest','data-trg-tr'];
function trgFocoGuarda(raiz){
  const a=document.activeElement; if(!a||!raiz.contains(a)) return null;
  const at=TRG_ATRS.find(x=>a.hasAttribute(x)); const sel=a.id?`#${a.id}`:(at?`[${at}="${CSS.escape(a.getAttribute(at))}"]`:''); if(!sel) return null;
  let c=null; try{ c=a.selectionStart!=null?[a.selectionStart,a.selectionEnd]:null; }catch(e){}
  return { sel, c };
}
function trgFocoVolta(raiz,f){ if(!f) return; const n=raiz.querySelector(f.sel); if(!n) return; n.focus({preventScroll:true}); if(f.c){ try{ n.setSelectionRange(f.c[0],f.c[1]); }catch(e){} } }

// ---------------------------------------------------------------- envio (uma ação, um ticket)
const TRG_AVISO={ 'sem-categoria':'o comentário NÃO foi publicado: não consegui ler a categoria do projeto e ele poderia sair público', 'sem-comentario':'o Jira não aceitou o comentário',
  'comentario-incerto':'o Jira não confirmou o comentário — confira no ticket', 'ja-sem-comentario':'já estava com esta classificação e esta data; o texto não foi publicado', 'sem-tirar-rotulo':'o rótulo da triagem continuou no ticket' };
// → {s:'ok'|'erro'|'duvida', j, msg, codigo}. "erro" = o servidor GARANTE que nada foi gravado; todo o resto sem um "ok" é dúvida.
async function trgPede(k, triagem){
  const id=idApontar()||{}; let r=null; let j=null;
  try{ r=await fetch('/api/transicao',{ method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ issue:k, triagem, email:id.email, token:id.token }) }); }
  catch(e){ return String(e&&e.message)===OFFLINE_FRASE?{ s:'erro', codigo:'offline', msg:'sem conexão — nada foi enviado' }:{ s:'duvida', msg:'a conexão caiu antes da resposta' }; }
  try{ j=await r.json(); }catch(e){ j=null; }
  if(j&&j.ok===true) return { s:'ok', j };
  if(j&&j.codigo&&j.codigo!=='nao-confirmado') return { s:'erro', j, codigo:j.codigo, msg:j.erro||'o Jira recusou' };
  if(j&&(r.status===400||r.status===401||r.status===403)) return { s:'erro', j, codigo:j.precisaToken?'token':'recusa', msg:j.erro||'pedido recusado' };
  return { s:'duvida', j, msg:(j&&j.codigo==='nao-confirmado'&&j.erro)||`o servidor não confirmou (HTTP ${r.status})` };
}
// O que o servidor confirmou entra na lista na hora.
function trgAplica(k, tg){
  const g=tg?{ m:tg.m, rev:tg.rev||'', vencida:!!(tg.rev&&tg.rev<=hojeSP()) }:null; delete estado.triagem.sel[k];
  const t=trgItem(k); if(t){ t.tg=g; trgRecalcula(t); }
  // o selo e a conta dos parados das outras telas mudam junto, sem esperar a releitura delas
  const poe=(l)=>(Array.isArray(l)?l:[]).forEach(x=>{ if(x&&x.k===k){ if(g) x.tg=g; else delete x.tg; } });
  const e=estado; const an=(e.cockpit&&e.cockpit.an&&e.cockpit.an.m)||{};
  [e.gestao&&e.gestao.dados,e.alertas&&e.alertas.dados,e.acoes&&e.acoes.venc,...Object.values((e.apontar&&e.apontar.porData)||{})].forEach(d=>poe(d&&d.tickets));
  [e.gp&&e.gp.dados,e.analytics&&e.analytics.dados,...Object.values(an).map(x=>x&&x.dados)].forEach(d=>poe(d&&d.abertos));
}

async function trgLimpa(k){
  const s=estado.triagem; const t=trgItem(k); if(!t||!t.tg||s.gravando[k]) return;
  if(!idApontar()){ abreIdentidade('tirar a classificação de um ticket',{ depois:()=>trgLimpa(k) }); return; }
  s.gravando[k]=true; s.arma=''; const eu=trgEu(); const de=t.tg; renderTriagem();
  let r=await trgPede(k,{ acao:'limpar', base:{ m:de.m, rev:de.rev } });
  if(r.s==='duvida'){ const c=await trgPede(k,{ acao:'conferir' }); if(c.s==='ok') r=c.j.tg?{ s:'erro', msg:'conferi no Jira: a classificação continua no ticket' }:c; }   // conferir só lê
  delete s.gravando[k];
  if(r.s==='ok'){ trgAplica(k,null); trgEscreveu(); if(trgEu()===eu){ logAcao({ acao:'triagem-limpar', t:k, de:de.m, ok:true },false); salvaCfg(); } toast(`✓ ${k}: classificação retirada.`,'ok'); }
  else { if(r.codigo==='mudou') trgAplica(k,r.j&&r.j.atual); toast(r.s==='duvida'?`❓ ${k}: ${r.msg}. Confira no Jira antes de repetir.`:`${k}: ${r.msg}`,'err'); }
  trgRedesenha();
}

// ---------------------------------------------------------------- modal (classificar · atribuir), um ticket ou vários
const trgMAberto=()=>{ const m=document.getElementById('modal'); return !!(m&&!m.hidden&&document.getElementById('trg-m')); };
const trgPend=(M)=>M&&M.rodou?M.ks.filter(k=>['erro','duvida'].includes((M.st[k]||{}).s)):[];
function trgAoFecharModal(){ if(_trgM&&!_trgM.rodando){ _trgM=null; if(estado.vista==='triagem') renderTriagem(); } }   // chamado pelo fechaModal (26)
function trgMostra(){ if(!_trgM) return; abreModal('<div id="trg-m" class="trg-m"></div>'); trgMPinta(); }
function trgAbre(o){
  if(_trgM&&_trgM.rodando){ trgMostra(); toast('Aguarde: a gravação anterior ainda está em andamento.','warn'); return; }
  const itens={}; const ks=[...new Set(o.ks||[])].filter(k=>{ const t=trgItem(k); if(t) itens[k]=Object.assign({},t); return !!t; }).slice(0,TRG_LOTE_MAX); if(!ks.length) return;
  const verbo={ classificar:'classificar um ticket na triagem', encerrar:'encerrar um ticket', atribuir:'atribuir um responsável' }[o.modo];
  if(!idApontar()){ abreIdentidade(verbo,{ depois:()=>trgAbre(o) }); return; }
  if(o.modo==='encerrar'&&ks.length>1){ const fora=trgLoteFora(ks.map(k=>itens[k])); if(fora.length){ toast(`Encerrar em lote é para gestor, admin ou gerente do projeto (${fora.join(', ')}).`,'warn'); return; } }
  const mot=trgMotDe(o.motivo)?o.motivo:(ks.length===1&&itens[ks[0]].tg?itens[ks[0]].tg.m:'');
  _trgM={ modo:o.modo, ks, itens, lote:ks.length>1, motivo:mot, rev:mot?trgMais(hojeSP(),trgMotDe(mot).rev):'', revTocada:false, txt:'', dest:'concluir', ciente:false, tr:{}, pessoa:'', st:{}, rodando:false, rodou:false, eu:trgEu() };
  trgMostra();
  const f=document.querySelector('#trg-m [data-trg-mot]:checked, #trg-m [data-trg-mot], #trg-m select, #trg-m textarea'); if(f) f.focus({preventScroll:true});
}
// O que falta para poder confirmar ('' = pode).
function trgFalta(M){
  if(M.modo==='atribuir') return M.pessoa?'':'Escolha a pessoa.';
  if(M.modo==='encerrar') return M.txt.trim().length<5?'Diga por que está encerrando (mínimo de 5 letras).':(M.lote&&!M.ciente?'Marque a caixa para confirmar.':'');
  if(!M.motivo) return 'Escolha o motivo.';
  const h=hojeSP(); const t=M.txt.trim();
  if(!M.rev) return M.motivo==='despriorizado'?'Diga quando revisar.':'';
  if(!/^\d{4}-\d{2}-\d{2}$/.test(M.rev)||M.rev<=h) return 'A revisão precisa ser depois de hoje.';
  if(M.rev>trgMais(h,180)) return 'A revisão pode ser no máximo daqui a 180 dias.';
  if(M.motivo==='despriorizado'&&t.length<5) return 'Diga por que foi despriorizado (mínimo de 5 letras).';
  return '';
}
function trgMTitulo(M){
  const n=M.ks.length; const t=M.itens[M.ks[0]]; const um=`${esc(t.k)}`;
  return M.modo==='atribuir'?`👤 Atribuir ${um}`:M.modo==='encerrar'?`✅ Encerrar ${n>1?`${n} tickets`:um}`:(n>1?`🏷 Classificar ${n} tickets`:`🏷 Classificar ${um}`);
}
function trgMSobreHTML(M){
  const seg=M.ks.reduce((a,k)=>a+Number(M.itens[k].seg||0),0); const t=M.itens[M.ks[0]];
  return M.lote?`<details class="trg-m-l"${M.modo==='encerrar'&&!M.rodou?' open':''}><summary>${M.ks.length} tickets · ${fmtH(seg)} apontadas</summary><ul>${M.ks.map(k=>`<li><b>${esc(k)}</b> ${esc(M.itens[k].resumo||'')} <span class="muted">(${esc(M.itens[k].p)} · ${fmtH(M.itens[k].seg)})</span></li>`).join('')}</ul></details>`
    :`<p class="trg-m-s">${esc(t.resumo||'')} <span class="muted">— ${esc(trgProjNome(t.p))} · ${esc(t.status||'')} · ${fmtH(t.seg)} apontadas</span></p>`;
}
function trgFormHTML(M){
  if(M.modo==='atribuir'){
    const id=idApontar()||{}; const ps=Object.entries(pessoasUnidas()).filter(([a,p])=>p&&p.nome&&a!==id.accountId&&!RE_EXCLUIR.test(p.nome)).sort((x,y)=>x[1].nome.localeCompare(y[1].nome,'pt'));
    return `<div class="alx-campo"><label for="trg-pessoa">Responsável</label><select id="trg-pessoa" class="alx-motivo"><option value="">— escolha a pessoa —</option>${id.accountId?`<option value="${escA(id.accountId)}"${M.pessoa===id.accountId?' selected':''}>para mim (${esc(id.nome||id.email)})</option>`:''}
      ${ps.map(([a,p])=>`<option value="${escA(a)}"${M.pessoa===a?' selected':''}>${esc(p.nome)}</option>`).join('')}</select></div>`;
  }
  if(M.modo==='encerrar'){ const n=M.ks.length; const seg=M.ks.reduce((a,k)=>a+Number(M.itens[k].seg||0),0);
    const op=(v,ic,rot,tx)=>`<label class="trg-mot${M.dest===v?' on':''}"><input type="radio" name="trg-dest" data-trg-dest="${v}" value="${v}"${M.dest===v?' checked':''}><span><b>${ic} ${rot}</b><small>${tx}</small></span></label>`;
    return `<div class="alx-campo"><label for="trg-txt">Por que está encerrando? <span class="req">*</span></label><textarea id="trg-txt" class="alx-coment" maxlength="${TRG_TXT_MAX}">${esc(M.txt)}</textarea><div class="muted small" id="trg-cont">${M.txt.length}/${TRG_TXT_MAX}</div></div>
    <fieldset class="trg-mots"><legend>Encerrar como</legend>${op('concluir','✅','Concluído','O trabalho existiu e terminou, ou não precisa continuar.')}${op('cancelar','🚫','Cancelado','Não vai ser feito. Pode sair dos relatórios de horas e de faturamento.')}</fieldset>
    <p class="muted small">As horas apontadas continuam no ticket. O texto vai como comentário no Jira, com o seu nome — em projeto AMS, como 🔒 nota interna.</p>
    ${M.lote?`<label class="trg-ciente"><input type="checkbox" id="trg-ciente"${M.ciente?' checked':''}> <span>Entendo que <b>${n} tickets</b> serão encerrados no Jira (${fmtH(seg)} apontadas).</span></label>`:''}`; }
  const h=hojeSP(); const desp=M.motivo==='despriorizado';
  return `<fieldset class="trg-mots"><legend>Por que está parado?</legend>${TRG_MOT.map(m=>`<label class="trg-mot${M.motivo===m.m?' on':''}"><input type="radio" name="trg-mot" data-trg-mot="${m.m}" value="${m.m}"${M.motivo===m.m?' checked':''}><span><b>${m.ic} ${m.rot}</b><small>${esc(m.def)}</small></span></label>`).join('')}</fieldset>
    <div class="alx-campo"><label for="trg-rev">Revisar em${desp?' <span class="req">*</span>':''}</label><div class="trg-rev"><input type="date" id="trg-rev" class="alx-motivo" value="${escA(M.rev)}" min="${trgMais(h,1)}" max="${trgMais(h,180)}">
      ${[30,60,90].map(n=>`<button type="button" class="chip" data-trg-mais="${n}">+${n} dias</button>`).join('')}</div><div class="muted small">Nesse dia o ticket volta sozinho para a fila.</div></div>
    <div class="alx-campo"><label for="trg-txt">${desp?'Motivo <span class="req">*</span>':'Observação <span class="muted small">(opcional — só com texto o ticket ganha um comentário)</span>'}</label>
      <textarea id="trg-txt" class="alx-coment" maxlength="${TRG_TXT_MAX}">${esc(M.txt)}</textarea><div class="muted small" id="trg-cont">${M.txt.length}/${TRG_TXT_MAX}</div></div>
    <p class="muted small">O Jira registra o seu nome e a data. Em projeto AMS o comentário sai como 🔒 nota interna.</p>`;
}
const TRG_ST={ espera:'⏳ na fila', indo:'… enviando', conferindo:'… conferindo' };
function trgItHTML(M,k){
  const x=M.st[k]||{ s:'espera' }; let t=TRG_ST[x.s]||'';
  if(x.s==='ok') t=`✓ ${esc(x.msg||'feito')}${(x.avisos||[]).map(a=>`<br><span class="trg-av">⚠ ${esc(TRG_AVISO[a]||a)}</span>`).join('')}`;
  if(x.s==='erro') t=`✕ ${esc(x.msg)}`;
  if(x.s==='erro'&&x.trans&&!M.rodando){ const kk=escA(k); t+=x.trans.length?`<br><span class="trg-tr"><select data-trg-tr="${kk}" aria-label="Transição para ${kk}">${x.trans.map(y=>`<option value="${escA(y.id)}"${M.tr[k]===y.id?' selected':''}>${esc(y.nome)} → ${esc(y.para)}</option>`).join('')}</select> <button type="button" class="btn" data-trg-tent="${kk}">tentar com esta</button></span>`:'<br>Nenhuma transição disponível leva a um status encerrado — veja o ticket no Jira.'; }
  if(x.s==='duvida') t=`❓ sem confirmação — ${esc(x.msg)}`;
  return `<div class="trg-it s-${x.s}" data-trg-it="${escA(k)}"><b>${esc(k)}</b><span>${t}</span></div>`;
}
// Repetir sem mudar nada só faz sentido para falha passageira; estas pedem outra decisão.
const TRG_SEM_REPETIR=['mudou','concluido','papel','nao-encontrado','identidade','sem-transicao','transicao'];
const trgRepete=(M)=>M.ks.filter(k=>{ const x=M.st[k]; return x&&x.s==='erro'&&!TRG_SEM_REPETIR.includes(x.codigo); });
const trgDuvidas=(M)=>M.ks.filter(k=>(M.st[k]||{}).s==='duvida');
function trgMPinta(){
  const raiz=document.getElementById('trg-m'); const M=_trgM; if(!raiz||!M) return;
  const foco=trgFocoGuarda(raiz);
  if(!M.rodando&&!M.rodou){
    raiz.innerHTML=`<h2>${trgMTitulo(M)}</h2>${trgMSobreHTML(M)}${trgFormHTML(M)}<div class="trg-m-fb" id="trg-fb" role="status"></div>
      <div class="alx-modal-acoes"><button type="button" class="btn primario" id="trg-ok"></button><button type="button" class="btn" id="trg-cancela">Cancelar</button></div>`;
    trgMBotao();
  } else {
    const c={ ok:0, erro:0, duvida:0 }; M.ks.forEach(k=>{ const x=(M.st[k]||{}).s; if(x in c) c[x]++; }); const rep=trgRepete(M).length; const duv=trgDuvidas(M).length;
    raiz.innerHTML=`<h2>${trgMTitulo(M)}</h2><p class="trg-m-r" id="trg-resumo" role="status">${M.rodando?`Gravando no Jira… ${c.ok+c.erro+c.duvida} de ${M.ks.length}. Não feche esta janela.`
        :`<b>${c.ok}</b> feito${c.ok===1?'':'s'} · <b>${c.erro}</b> falh${c.erro===1?'ou':'aram'} · <b>${c.duvida}</b> sem confirmação`}</p>
      <div class="trg-its">${M.ks.map(k=>trgItHTML(M,k)).join('')}</div>
      ${!M.rodando&&duv?'<p class="muted small">Os ❓ podem ter sido gravados. Confira antes de decidir de novo — conferir só lê o ticket.</p>':''}
      ${M.rodando?'':`<div class="alx-modal-acoes">${duv?`<button type="button" class="btn primario" id="trg-confere">↻ Conferir ${duv===1?'o ❓':`os ${duv} ❓`}</button>`:''}${rep?`<button type="button" class="btn${duv?'':' primario'}" id="trg-denovo">↻ Tentar de novo ${rep===1?'o que falhou':`os ${rep} que falharam`}</button>`:''}<button type="button" class="btn" id="trg-cancela">Fechar</button></div>`}`;
  }
  trgFocoVolta(raiz,foco);
}
// O botão e o que falta mudam a cada tecla, sem redesenhar o formulário.
function trgMBotao(){
  const M=_trgM; const b=document.getElementById('trg-ok'); if(!M||!b) return; const falta=trgFalta(M); const n=M.ks.length;
  b.disabled=!!falta; b.textContent=M.modo==='atribuir'?'👤 Atribuir':M.modo==='encerrar'?(n>1?`✅ Encerrar os ${n}`:'✅ Encerrar'):(n>1?`Classificar os ${n}`:'Classificar');
  const fb=document.getElementById('trg-fb'); if(fb) fb.textContent=falta;
  const c=document.getElementById('trg-cont'); if(c) c.textContent=`${M.txt.length}/${TRG_TXT_MAX}`;
}
function trgCorpo(M,k){
  const t=M.itens[k];
  if(M.modo==='encerrar') return { acao:'encerrar', destino:M.dest, texto:M.txt.trim(), ...(M.tr[k]?{ transitionId:M.tr[k] }:{}), ...(M.lote?{ lote:true }:{}) };
  return { acao:'classificar', motivo:M.motivo, ...(M.rev?{ revisar:M.rev }:{}), ...(M.txt.trim()?{ texto:M.txt.trim() }:{}), base:t.tg?{ m:t.tg.m, rev:t.tg.rev }:null };
}
function trgRegistra(M,k,j){ if(M.modo==='encerrar'){ logAcao({ acao:'triagem-encerrar', t:k, de:M.itens[k].status, para:(j.status&&j.status.nome)||M.dest, motivo:M.txt.trim(), ok:true },false); return; }
  logAcao({ acao:'triagem-classificar', t:k, para:M.motivo, motivo:M.txt.trim(), ok:true },false); }
// Guarda o resultado de UM ticket. `mesma` = a identidade ainda é a de quem pediu (o histórico é dela).
function trgGuarda(M,k,r,mesma){
  if(r.s==='ok'&&M.modo==='encerrar'){   // a 🪦 lápide do 01 já tirou o ticket das listas ao ler a resposta
    const j=r.j; M.st[k]={ s:'ok', msg:`${j.ja?'já estava encerrado':'encerrado'} (${(j.status&&j.status.nome)||'—'})`, avisos:j.avisos||[] };
    delete estado.triagem.sel[k]; M.gravou=true; if(mesma&&!j.ja) trgRegistra(M,k,j);
    return;
  }
  if(r.s==='ok'){
    const j=r.j; const m=trgMotDe(M.motivo);
    M.st[k]={ s:'ok', msg:`${j.ja?'já estava':'feito'}: ${m.ic} ${m.rot}${j.tg&&j.tg.rev?`, revisar em ${trgHojeBR(j.tg.rev)}`:''}`, avisos:j.avisos||[] };
    trgAplica(k,j.tg); M.gravou=true; if(mesma&&!j.ja) trgRegistra(M,k,j);
    return;
  }
  if(r.codigo==='concluido') tkSaiu(k);
  if(r.codigo==='mudou'){ const a=r.j&&r.j.atual; const m=a&&trgMotDe(a.m); trgAplica(k,a); r.msg=m?`já foi classificado por outra pessoa como ${m.ic} ${m.rot} — reabra para decidir`:'outra pessoa tirou a classificação — reabra para decidir'; }
  M.st[k]={ s:r.s, msg:(r.codigo==='recusa'?'o Jira recusou: ':'')+r.msg, codigo:r.codigo||'' };
  if(r.codigo==='sem-transicao'){ M.st[k].trans=((r.j&&r.j.transicoes)||[]).filter(x=>x.categoria==='done'); M.st[k].msg='o fluxo deste ticket não tem esse destino a partir do status atual'; }
}
async function trgRoda(M, ks, faz, st0){
  M.rodando=true; M.gravou=false; ks.forEach(k=>{ M.st[k]={ s:'espera' }; }); trgMPinta();
  const fila=ks.slice(); let para='';
  const pinta=(k)=>{ if(!trgMAberto()||_trgM!==M) return; const n=document.querySelector(`#trg-m [data-trg-it="${CSS.escape(k)}"]`); if(n) n.replaceWith(el(trgItHTML(M,k)));
    const f=M.ks.filter(x=>['ok','erro','duvida'].includes((M.st[x]||{}).s)).length; const p=document.getElementById('trg-resumo'); if(p&&M.rodando) p.textContent=`Gravando no Jira… ${f} de ${M.ks.length}. Não feche esta janela.`; };
  const um=async()=>{ while(fila.length&&!para){
    if(trgEu()!==M.eu){ para='identidade'; break; }
    const k=fila.shift(); M.st[k]={ s:st0||'indo' }; pinta(k);
    let r; try{ r=await faz(k); }catch(e){ r={ s:'duvida', msg:'falha inesperada ao gravar' }; }
    trgGuarda(M,k,r,trgEu()===M.eu); if(r.codigo==='token') para='token'; pinta(k); } };
  try{ await Promise.all(Array.from({ length:Math.min(TRG_PARALELO,ks.length) },um)); }
  finally{
    fila.forEach(k=>{ M.st[k]={ s:'erro', codigo:para, msg:para==='identidade'?'não enviado: a identificação mudou no meio — feche e abra de novo':'não enviado: falta o seu token do Jira' }; });
    M.rodando=false; M.rodou=true;
    if(M.gravou){ trgEscreveu(); salvaCfg(); }
    trgFim(M);
  }
}
function trgFim(M){
  const pend=trgPend(M); const comAviso=M.ks.some(k=>((M.st[k]||{}).avisos||[]).length);
  if(trgMAberto()&&_trgM===M){
    if(!M.lote&&!pend.length&&!comAviso){ toast(`✓ ${M.ks[0]} — ${M.st[M.ks[0]].msg}`,'ok'); fechaModal(); trgRedesenha(); return; }
    trgMPinta(); const b=document.querySelector('#trg-m .alx-modal-acoes .btn'); if(b) b.focus({preventScroll:true});
  } else { toast(pend.length?`⚠ Triagem: ${pend.length} ticket(s) sem resultado — abra a 🧟 Fila de triagem para ver.`:'✓ Triagem gravada.',pend.length?'warn':'ok'); if(!pend.length&&_trgM===M) _trgM=null; }
  trgRedesenha();
}
const trgMandaUm=(M)=>(k)=>trgPede(k,trgCorpo(M,k));
function trgConfirma(){
  const M=_trgM; if(!M||M.rodando||M.rodou||trgFalta(M)) return;
  if(M.modo==='atribuir'){ trgAtribui(M); return; }
  trgRoda(M,M.ks,trgMandaUm(M));
}
function trgDeNovo(){ const M=_trgM; if(!M||M.rodando) return; const ks=trgRepete(M); if(!ks.length) return;
  if(trgEu()!==M.eu){ toast('A identificação mudou — feche e abra de novo.','warn'); return; } trgRoda(M,ks,trgMandaUm(M)); }
// ❓ → lê o ticket: já está como pedido = feito; não está = falha certa (aí sim pode tentar de novo); não deu para ler = continua ❓.
async function trgConfereUm(M,k){
  const c=await trgPede(k,{ acao:'conferir' }); if(c.s!=='ok') return { s:'duvida', msg:'não consegui conferir agora' };
  if(M.modo==='encerrar') return (c.j.status||{}).categoria==='done'?{ s:'ok', j:{ status:c.j.status, avisos:['comentario-incerto'] } }:{ s:'erro', codigo:'conferido', msg:'conferi no Jira: o ticket continua aberto' };
  const g=c.j.tg; const feito=!!(g&&g.m===M.motivo&&(!M.rev||g.rev===M.rev));
  return feito?{ s:'ok', j:{ tg:g, avisos:M.txt.trim()?['comentario-incerto']:[] } }:{ s:'erro', codigo:'conferido', msg:'conferi no Jira: não foi gravado' };
}
function trgConfere(){ const M=_trgM; if(!M||M.rodando) return; const ks=trgDuvidas(M); if(ks.length) trgRoda(M,ks,(k)=>trgConfereUm(M,k),'conferindo'); }
function trgTenta(k){ const M=_trgM; if(!M||M.rodando) return; const n=document.querySelector(`#trg-m [data-trg-tr="${CSS.escape(k)}"]`); if(!n||!n.value) return;
  if(trgEu()!==M.eu){ toast('A identificação mudou — feche e abra de novo.','warn'); return; } M.tr[k]=n.value; trgRoda(M,[k],trgMandaUm(M)); }
async function trgAtribui(M){
  const k=M.ks[0]; const a=M.pessoa; const id=idApontar()||{}; const nome=a===id.accountId?(id.nome||id.email):nomePessoaDe(a); const b=document.getElementById('trg-ok'); const fb=document.getElementById('trg-fb');
  M.rodando=true; ocupado(b,true); let j=null;
  try{ j=await fetch('/api/transicao',{ method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ atribuir:true, issue:k, accountId:a, email:id.email, token:id.token }) }).then(r=>r.json()); }catch(e){ j=null; }
  M.rodando=false; ocupado(b,false);
  if(j&&j.ok){ const t=trgItem(k); if(t){ t.respId=a; t.resp=nome; trgRecalcula(t); } trgEscreveu(); if(trgEu()===M.eu){ logAcao({ acao:'atribuir', t:k, para:nome, ok:true },false); salvaCfg(); }
    toast(`✓ ${k} atribuído a ${nome}.`,'ok'); if(trgMAberto()&&_trgM===M) fechaModal(); else if(_trgM===M) _trgM=null; trgRedesenha(); return; }
  if(fb) fb.textContent=j&&j.erro?`Não foi atribuído: ${j.erro}`:'O Jira não confirmou. Veja no ticket se o responsável mudou antes de tentar de novo.';
}

// ---------------------------------------------------------------- listeners
document.getElementById('conteudo').addEventListener('click',(e)=>{
  if(estado.vista!=='triagem') return; const s=estado.triagem; const b=e.target.closest&&e.target.closest('button'); if(!b||b.disabled) return;
  const at=(n)=>b.getAttribute(n); const muda=(o)=>{ Object.assign(s,{ mostra:TRG_PAG },o); renderTriagem(); estadoParaURL(); };
  if(s.arma&&at('data-trg-limpa')!==s.arma) s.arma='';
  if(b.id==='trg-refresh'||b.id==='trg-retry'){ s.erro=''; trgGarante(true); renderTriagem(); }
  else if(b.id==='trg-mais'){ s.mostra+=TRG_PAG; renderTriagem(); }
  else if(b.hasAttribute('data-trg-f')){ const f=at('data-trg-f'); muda(f==='fila'?{ aba:'fila', sinal:'' }:(f==='sem-resp'?{ aba:'fila', sinal:'sem-resp' }:{ aba:'class', motivo:s.aba==='class'&&s.motivo===f?'':f })); }
  else if(b.hasAttribute('data-trg-aba')) muda({ aba:at('data-trg-aba') });
  else if(b.hasAttribute('data-trg-x')){ const x=at('data-trg-x'); muda(s.aba==='class'?{ motivo:s.motivo===x?'':x }:{ sinal:s.sinal===x?'':x }); }
  else if(b.hasAttribute('data-trg-dias')) muda({ dias:Number(at('data-trg-dias')), erro:'' });
  else if(b.hasAttribute('data-trg-ficha')) abreModalTicket(at('data-trg-ficha'));
  else if(b.hasAttribute('data-trg-cl')) trgAbre({ ks:[at('data-trg-cl')], modo:'classificar' });
  else if(b.hasAttribute('data-trg-sug')){ const t=trgItem(at('data-trg-sug')); if(t) trgAbre({ ks:[t.k], modo:'classificar', motivo:t.sug }); }
  else if(b.hasAttribute('data-trg-atr')) trgAbre({ ks:[at('data-trg-atr')], modo:'atribuir' });
  else if(b.hasAttribute('data-trg-lcl')) trgAbre({ ks:Object.keys(s.sel), modo:'classificar' });
  else if(b.hasAttribute('data-trg-enc')) trgAbre({ ks:[at('data-trg-enc')], modo:'encerrar' });
  else if(b.hasAttribute('data-trg-lenc')) trgAbre({ ks:Object.keys(s.sel), modo:'encerrar' });
  else if(b.hasAttribute('data-trg-lx')){ s.sel={}; renderTriagem(); }
  else if(b.hasAttribute('data-trg-ver')) trgMostra();
  else if(b.hasAttribute('data-trg-limpa')){ const k=at('data-trg-limpa');
    if(s.arma!==k){ s.arma=k; clearTimeout(s._armaT); s._armaT=setTimeout(()=>{ if(s.arma===k){ s.arma=''; if(estado.vista==='triagem') renderTriagem(); } },4000); renderTriagem(); }
    else if(e.detail<=1) trgLimpa(k); }   // clique duplo não arma e confirma de uma vez
});
// 🧟 triar: entrada das outras telas, já no projeto
document.addEventListener('click',(e)=>{ const b=e.target.closest&&e.target.closest('[data-trg-ir]'); if(b) trgVai({ proj:b.getAttribute('data-trg-ir') }); });
document.getElementById('conteudo').addEventListener('change',(e)=>{
  if(estado.vista!=='triagem') return; const s=estado.triagem; const t=e.target; const muda=(o)=>{ Object.assign(s,{ mostra:TRG_PAG },o); renderTriagem(); estadoParaURL(); };
  if(t.id==='trg-proj') muda({ proj:t.value }); else if(t.id==='trg-resp') muda({ resp:t.value }); else if(t.id==='trg-adm') muda({ admin:t.checked });
  else if(t.hasAttribute('data-trg-sel')){ const k=t.getAttribute('data-trg-sel');
    if(!t.checked) delete s.sel[k]; else if(Object.keys(s.sel).length>=TRG_LOTE_MAX){ toast(`No máximo ${TRG_LOTE_MAX} tickets por vez.`,'warn'); } else s.sel[k]=true;
    renderTriagem(); }
  else if(t.id==='trg-todos'){ s.sel={}; if(t.checked){ const l=trgLista(trgRecorte(s.dados.itens,s),s); l.slice(0,TRG_LOTE_MAX).forEach(x=>{ s.sel[x.k]=true; }); if(l.length>TRG_LOTE_MAX) toast(`Marquei os ${TRG_LOTE_MAX} primeiros — é o máximo por vez.`,'info'); } renderTriagem(); }
});
document.getElementById('conteudo').addEventListener('input',(e)=>{ if(estado.vista==='triagem'&&e.target.id==='trg-busca'){ estado.triagem.busca=e.target.value; estado.triagem.mostra=TRG_PAG; renderTriagem(); } });
document.getElementById('conteudo').addEventListener('toggle',(e)=>{ if(e.target&&e.target.id==='trg-como') estado.triagem.como=!!e.target.open; },true);
document.getElementById('modal-body').addEventListener('click',(e)=>{
  const M=_trgM; const b=e.target.closest&&e.target.closest('#trg-m button'); if(!M||!b||b.disabled) return;
  if(b.id==='trg-ok') trgConfirma(); else if(b.id==='trg-cancela'){ if(!M.rodando) fechaModal(); } else if(b.id==='trg-denovo') trgDeNovo(); else if(b.id==='trg-confere') trgConfere(); else if(b.hasAttribute('data-trg-tent')) trgTenta(b.getAttribute('data-trg-tent'));
  else if(b.hasAttribute('data-trg-mais')){ M.rev=trgMais(hojeSP(),Number(b.getAttribute('data-trg-mais'))); M.revTocada=true; trgMPinta(); }
});
['input','change'].forEach(ev=>document.getElementById('modal-body').addEventListener(ev,(e)=>{
  const M=_trgM; const t=e.target; if(!M||M.rodando||M.rodou||!(t.closest&&t.closest('#trg-m'))) return;
  if(t.hasAttribute('data-trg-mot')){ if(ev==='change'){ M.motivo=t.value; if(!M.revTocada) M.rev=trgMais(hojeSP(),trgMotDe(M.motivo).rev); trgMPinta(); } return; }
  if(t.id==='trg-rev'){ M.rev=t.value; M.revTocada=!!t.value; } else if(t.id==='trg-txt') M.txt=t.value; else if(t.id==='trg-pessoa') M.pessoa=t.value; else if(t.id==='trg-ciente') M.ciente=t.checked;
  else if(t.hasAttribute('data-trg-dest')){ if(ev==='change'){ M.dest=t.value; trgMPinta(); } return; } else return;
  trgMBotao();
}));
// Tecla segurada não confirma nada; durante a gravação o modal não fecha (Esc, ×, clique fora) — antes dos fechamentos globais do 30.
document.addEventListener('keydown',(e)=>{
  if(e.repeat&&(e.key==='Enter'||e.key===' ')&&e.target.closest&&e.target.closest('#trg-m button,[data-trg-limpa]')){ e.preventDefault(); return; }
  if(e.key==='Escape'&&_trgM&&_trgM.rodando&&trgMAberto()&&!document.querySelector('.lg-bg')){   // o pedido do token (13c) por cima continua fechando com Esc
    e.preventDefault(); e.stopImmediatePropagation(); toast('Aguarde: gravando no Jira.','warn'); }
},true);
document.addEventListener('click',(e)=>{ const id=e.target&&e.target.id; if((id==='modal-x'||id==='modal')&&_trgM&&_trgM.rodando&&trgMAberto()){ e.preventDefault(); e.stopImmediatePropagation(); toast('Aguarde: gravando no Jira.','warn'); } },true);
