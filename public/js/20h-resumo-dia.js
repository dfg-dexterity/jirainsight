// Jira Insights · 20h · 📰 RESUMO DO DIA (R317, 2026-12-26; sugestão de Jéssica Cavalheiro, GitHub #94) — prefixo rdg.
// Um modal: quem apontou e quem falta, os alertas abertos e os tickets que receberam horas e estão sem gestão, num texto para copiar ou publicar no Teams.
// O servidor calcula, monta e ASSINA o texto (POST /api/config?resumodia=1, api/_lib/resumoDia.js); aqui só se mostra, copia e pede a publicação.
// Regras: (a) o texto entra por textContent (tem título de ticket); (b) publicar = dois passos dentro do modal, com trava síncrona; (c) um pedido tem um
// `rid`: enquanto a pessoa não muda nada, repetir manda o MESMO `rid`, e o servidor garante que ele sai no máximo uma vez; (d) "publicar de novo" é outro
// pedido, com `denovo`, e só depois de a tela dizer que já saiu ou que ficou em dúvida; (e) nada na `cfg`; (f) quem quiser o resumo chama rdgAbre({projetos, dia});
// (g) recorte que não deu para entender nunca vira "o time inteiro": o modal abre sem ler nada e pede a escolha; (h) o foco do teclado não cai fora do modal:
// ↻ e Publicar, enquanto esperam, ficam com aria-disabled (o clique é ignorado aqui) em vez de `disabled`.
const RDG_DUPLO_MS=400, RDG_MAX_PROJ=12;
const RDG_DEST={ eu:{ ic:'📨', em:'em mensagem direta para você' }, gestores:{ ic:'👔', em:'no canal dos gestores' }, time:{ ic:'👥', em:'no canal do time' } };
const RDG_FALHA={ horas:'as horas', tickets:'os tickets abertos', bloqueios:'os bloqueios', semgestao:'os tickets que receberam horas' };
let _rdg=null;   // o modal aberto: {a, dia:'hoje'|'ant', projetos, inicial, ruins (chaves do link que não reconheci: falta escolher o recorte), r, erro, lendo, destino, passo:''|'confirma'|'enviando'|'ok'|'perdida', rid, rep, confEm, msg, seq}
let _rdgSeq=0;
const _rdgNoLog=new Set();   // os rids que já entraram no 🗒 Histórico: a publicação pode ser confirmada só na repetição, e conta uma vez

function rdgEu(){ return String((idApontar()||{}).accountId||''); }
function rdgAberto(){ const m=document.getElementById('modal'); return !!(_rdg&&m&&!m.hidden&&document.querySelector('#modal-body .rdg')); }
function rdgRid(){ return [...crypto.getRandomValues(new Uint8Array(16))].map(x=>'abcdefghijklmnopqrstuvwxyz234567'[x&31]).join(''); }
function rdgHora(iso){ const t=Date.parse(iso||''); return Number.isFinite(t)?new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit'}).format(new Date(t)):'—'; }
const RDG_RE_PROJ=/^[A-Z][A-Z0-9_]*$/;
function rdgCruas(l){ return [...new Set((Array.isArray(l)?l:[]).map(k=>String(k||'').trim().toUpperCase()).filter(Boolean))].sort(); }
function rdgChaves(l){ return rdgCruas(l).filter(k=>RDG_RE_PROJ.test(k)); }
// {status, j, offline}: j=null quando não veio JSON; offline = o embrulho do fetch (01) nem deixou sair. Nunca lança.
async function rdgApi(corpo){
  let status=0;
  try{ const r=await fetch('/api/config?resumodia=1',{ method:'POST', headers:mpHeaders(), body:JSON.stringify(corpo) }); status=r.status; return { status, j:await r.json() }; }
  catch(e){ return { status, j:null, offline:!!(e&&e.message===OFFLINE_FRASE) }; }
}

// ---- abrir / fechar ----
function rdgAbre(o){
  o=o||{}; const a=rdgEu();
  if(!a){ abreIdentidade('gerar o resumo do dia',{ leitura:true, depois:()=>rdgAbre(o) }); return; }
  const ruins=rdgCruas(o.projetos).filter(k=>!RDG_RE_PROJ.test(k)); const projetos=ruins.length?[]:rdgChaves(o.projetos);
  _rdg={ a, dia:o.dia==='ant'?'ant':'hoje', projetos, inicial:projetos, ruins, r:null, erro:'', lendo:false, destino:'eu', passo:'', rid:'', rep:null, confEm:0, msg:null, seq:0 };
  abreModal(`<div class="rdg"><h2>📰 Resumo do dia <span class="muted small">para copiar ou publicar no Teams — sem valores em R$</span></h2>
    <div class="rdg-filtros">
      <span class="rdg-dias" role="group" aria-label="Dia do resumo">
        <button type="button" class="chip" data-rdg-dia="hoje">Hoje</button>
        <button type="button" class="chip" data-rdg-dia="ant">Último dia útil</button></span>
      <select id="rdg-recorte" aria-label="De quem é o resumo: o time inteiro ou projetos"></select>
      <button type="button" class="btn" id="rdg-atualizar" title="Ler de novo as horas, os tickets e os bloqueios">↻ Atualizar</button>
      <span class="muted small" id="rdg-lido"></span></div>
    <div id="rdg-corpo" aria-live="polite"></div>
    <div class="rdg-acoes"><button type="button" class="btn primario" id="rdg-copiar"></button></div>
    <fieldset class="rdg-pub" id="rdg-pub" hidden><legend>Publicar no Teams</legend><div id="rdg-dests"></div><div id="rdg-passo"></div>
      <div id="rdg-fb" role="status" aria-live="polite"></div></fieldset></div>`);
  rdgPintaRecorte(); if(ruins.length) rdgPinta(); else rdgCarrega();
  if(typeof garanteProjetos==='function') garanteProjetos().then(()=>{ if(rdgAberto()) rdgPintaRecorte(); }).catch(()=>{});   // sem o catálogo ficam as opções que já existem
}
// Chamado pelo fechaModal (26). Envio no ar continua: a resposta vira aviso no canto (rdgPublica).
function rdgAoFecharModal(){ _rdg=null; }
// Trocou ou esqueceu a identidade (idTrocou, 13; ou noutra aba): o resumo é da pessoa anterior.
function rdgZera(aviso){ const aberto=rdgAberto(); _rdg=null; if(!aberto) return; fechaModal(); if(aviso) toast('📰 Fechei o resumo do dia: a sua identificação mudou em outra aba. Abra de novo.','warn'); }

// ---- prévia ----
// Nada do pedido anterior sobra quando muda o que vai sair (texto, recorte, dia ou destino).
function rdgSolta(R){ R.passo=''; R.rid=''; R.rep=null; R.msg=null; }
async function rdgCarrega(forca, aviso){
  const R=_rdg; if(!R||R.ruins.length) return; const s=R.seq=++_rdgSeq; const dentro=!!document.activeElement.closest('.rdg');
  rdgSolta(R); R.r=null; R.erro=''; R.lendo=true; rdgPinta();
  const x=await rdgApi({ acao:'previa', dia:R.dia==='ant'?'ant':undefined, projetos:R.projetos.length?R.projetos:undefined, nocache:(forca||tkNocache()||tkNocacheHoras())||undefined });
  if(_rdg!==R||R.seq!==s) return;   // outro pedido tomou a vez, ou o modal fechou
  if(rdgEu()!==R.a){ rdgZera(true); return; }
  R.lendo=false; const j=x.j;
  if(j&&j.ok&&j.resumo&&typeof j.texto==='string'){
    R.r=j; if(aviso) R.msg={ t:'warn', m:aviso };
    const pode=(id)=>(j.destinos||[]).some(d=>d.id===id&&d.pode);
    if(!pode(R.destino)) R.destino=pode('eu')?'eu':((j.destinos||[]).find(d=>d.pode)||{}).id||'';
  } else R.erro=x.offline?'sem conexão — tente quando a internet voltar.':(j&&j.erro)||'o servidor não respondeu a tempo.';
  if(rdgAberto()){ rdgPintaRecorte(); rdgPinta(); if(dentro) rdgFoco(aviso?'rdg-publicar':'rdg-atualizar'); }   // o recorte de novo: a config e o catálogo podem ter chegado no meio
}

// ---- pintar (só os pedaços: o foco e a rolagem ficam) ----
const rdg$=(id)=>document.getElementById(id);
// O elemento com foco saiu da tela no redesenho: o foco volta para dentro do modal (nunca é tirado de onde a pessoa está).
function rdgFoco(id){ const a=document.activeElement; if(a&&a!==document.body) return; const el2=rdg$(id)||rdg$('rdg-atualizar'); if(el2) el2.focus(); }
function rdgPintaRecorte(){
  const R=_rdg, sel=rdg$('rdg-recorte'); if(!R||!sel) return;
  const foco=typeof pfProj==='function'?pfProj():''; const meus=rdgChaves(typeof meusProjetos==='function'?meusProjetos(R.a):[]);
  const todos=typeof tkbProjetos==='function'?tkbProjetos():[]; const atual=R.projetos.join(',');
  const ops=[...(R.ruins.length?[['','Escolha o recorte…']]:[]),['*','👥 Time inteiro']];
  const poe=(ks,rot)=>{ const v=ks.join(','); if(v&&!ops.some(o=>o[0]===v)) ops.push([v,rot]); };
  if(meus.length) poe(meus,`🧭 Meus projetos (${meus.length})${meus.length>RDG_MAX_PROJ?` — até ${RDG_MAX_PROJ} por vez`:''}`);
  poe(R.inicial, R.inicial.length===1?`📁 ${projNomeCod(R.inicial[0])}`:`📁 ${R.inicial.join(', ')}`);
  if(foco) poe([foco],`📁 Projeto em foco — ${projNomeCod(foco)}`);
  todos.forEach(p=>poe([p.k], p.nome===p.k?p.k:`${p.nome} (${p.k})`));
  poe(R.projetos, R.projetos.join(', '));
  sel.innerHTML=ops.map(([v,rot])=>`<option value="${escA(v)}"${v.split(',').length>RDG_MAX_PROJ?' disabled':''}>${esc(rot)}</option>`).join('');
  sel.value=R.ruins.length?'':atual||'*';
}
function rdgPinta(){
  const R=_rdg; if(!R||!rdg$('rdg-corpo')) return; const r=R.r, corpo=rdg$('rdg-corpo'); const tinhaFoco=corpo.contains(document.activeElement);
  document.querySelectorAll('.rdg [data-rdg-dia]').forEach(b=>{ const d=b.getAttribute('data-rdg-dia'); b.setAttribute('aria-pressed',String(d===R.dia));
    if(d==='ant'&&r&&r.anterior) b.textContent=`Último dia útil (${r.anterior.slice(8,10)}/${r.anterior.slice(5,7)})`; });
  rdg$('rdg-lido').textContent=r?`lido às ${r.resumo.hora}`:'';
  if(r){
    if(!rdg$('rdg-texto')) corpo.innerHTML='<div class="rdg-texto" id="rdg-texto" tabindex="0" role="region" aria-label="Texto do resumo"></div><div class="aviso" id="rdg-parcial" hidden></div>';
    const p=rdg$('rdg-parcial'); p.hidden=!r.parcial;
    p.textContent=r.parcial?`⚠ Não consegui ler ${(r.resumo.falhas||[]).map(f=>RDG_FALHA[f]||f).join(', ')}. O texto diz o que faltou — use ↻ Atualizar antes de publicar.`:'';
  } else corpo.innerHTML=R.ruins.length?`<div class="aviso" role="alert">Não reconheci o projeto deste link (${esc(R.ruins.join(', ').slice(0,60))}). Escolha acima o time inteiro ou um projeto para gerar o resumo.</div>`:R.erro?`<div class="erro" role="alert">Não consegui montar o resumo: ${esc(R.erro)} <button type="button" class="btn" data-rdg-retry="1">Tentar de novo</button></div>`
    :'<div class="estado">Lendo as horas, os tickets e os bloqueios…</div>';
  rdgPintaPub(); if(tinhaFoco) rdgFoco(r?'rdg-texto':'rdg-atualizar');
}
const RDG_PORQUE={ 'sem-papel':'só gestores, ou o gerente de todos os projetos do recorte', 'sem-email':'a sua conta não tem e-mail no Jira', 'sem-segredo':'a publicação não está disponível neste ambiente',
  'sem-webhook':{ eu:'a mensagem direta do Teams ainda não foi configurada', gestores:'o canal dos gestores ainda não foi configurado', time:'o canal do time ainda não foi configurado' } };
function rdgPintaPub(){
  const R=_rdg; if(!R||!rdg$('rdg-pub')) return; const r=R.r, env=R.passo==='enviando';
  const ds=(r&&r.destinos)||[]; const d=ds.find(x=>x.id===R.destino);
  if(r) rdg$('rdg-texto').textContent=d&&!d.nomes?r.textoSemNomes:r.texto;   // o que está à vista é o que sai no destino escolhido
  const cp=rdg$('rdg-copiar'); cp.disabled=!r; cp.textContent=d&&!d.nomes?'📋 Copiar o texto com nomes e títulos':'📋 Copiar o texto';
  document.querySelectorAll('.rdg [data-rdg-dia],#rdg-recorte').forEach(x=>{ x.disabled=env; });
  rdg$('rdg-atualizar').setAttribute('aria-disabled',String(env||R.lendo||R.ruins.length>0));
  rdg$('rdg-pub').hidden=!r; if(!r) return;
  const box=rdg$('rdg-dests');
  if(box._r!==r){ box._r=r;   // os rádios só nascem de novo com uma prévia nova: o foco do teclado fica neles
    box.innerHTML=ds.map(x=>{ const pq=RDG_PORQUE[x.motivo]; const mot=x.pode?(x.nomes?'':'sem nomes e sem títulos de ticket'):`indisponível: ${(pq&&typeof pq==='object'?pq[x.id]:pq)||'não configurado'}`;
      return `<label class="rdg-dest${x.pode?'':' off'}"><input type="radio" name="rdg-dest" value="${escA(x.id)}"${x.pode?'':' disabled'}> <span>${(RDG_DEST[x.id]||{}).ic||''} ${esc(x.rot)}${mot?` <span class="muted small">— ${esc(mot)}</span>`:''}</span></label>`; }).join('')
      +'<div class="muted small" id="rdg-ja"></div>'; }
  box.querySelectorAll('input').forEach(i=>{ const x=ds.find(y=>y.id===i.value); i.checked=i.value===R.destino; i.disabled=env||!(x&&x.pode); });
  const ja=rdgJa(R); const noCanal=R.destino!=='eu'&&d;
  rdg$('rdg-ja').textContent=!noCanal||R.passo==='ok'?'':r.publicados===null?'Não consegui conferir se este resumo já foi publicado hoje.'
    :ja?`${ja.certo?'Já publicado hoje':'Já houve um envio hoje, sem confirmação do Teams,'} ${RDG_DEST[R.destino].em} às ${rdgHora(ja.em)}, por ${ja.por}.`:'';
  rdg$('rdg-passo').innerHTML=!d?'':R.passo==='confirma'?rdgConfHTML(R,d):R.passo==='perdida'?'<button type="button" class="btn" data-rdg-repete="1">Tentar de novo</button>'
    :`<button type="button" class="btn" id="rdg-publicar" aria-disabled="${env||R.passo==='ok'}">${env?'Publicando…':R.passo==='ok'?'✓ Publicado':R.rep?'Publicar de novo…':'Publicar…'}</button>`;
  const fb=rdg$('rdg-fb'); fb.className=R.msg?`rdg-msg ${R.msg.t}`:''; fb.textContent=R.msg?R.msg.m:'';
}
// O envio de hoje que a prévia já trouxe para o MESMO canal, recorte e dia.
function rdgJa(R){ const rk=R.r.resumo.recorte.projetos.join(',')||'*'; return R.destino==='eu'?null:(R.r.publicados||[]).filter(p=>p.destino===R.destino&&p.rk===rk&&p.ref===R.r.resumo.dia).pop()||null; }
function rdgConfHTML(R,d){
  const r=R.r.resumo, onde=RDG_DEST[R.destino].em; const oque=`o resumo ${r.recorte.tipo==='time'?'do time inteiro':`de ${esc(r.recorte.rot)}`}, lido às ${esc(r.hora)}${d.nomes?'':', sem nomes e sem títulos de ticket'}`;
  const txt=!R.rep?`Vai sair agora <b>${esc(onde)}</b> ${oque}.${R.destino==='eu'?'':' Depois de publicado não dá para desfazer por aqui.'}`
    :R.rep.certo?`Este resumo <b>já foi publicado</b> ${esc(onde)} às ${esc(rdgHora(R.rep.em))}, por ${esc(R.rep.por)}. Publicar outra vez?`
    :`Um envio ${esc(onde)} às ${esc(rdgHora(R.rep.em))} <b>ficou sem confirmação do Teams</b>. Confira ${R.destino==='eu'?'as suas mensagens':'o canal'} antes: publicar de novo pode repetir a mensagem.`;
  return `<div id="rdg-conf" class="rdg-conf" role="group" aria-label="Confirmar a publicação"><p>${txt}</p>
    <div class="rdg-conf-acoes"><button type="button" class="btn primario" data-rdg-pub-ok="1">${R.rep?'Publicar de novo':'Publicar agora'}</button><button type="button" class="btn" data-rdg-pub-nao="1">Cancelar</button></div></div>`;
}

// ---- publicar ----
function rdgConfirma(){
  const R=_rdg; if(!R||!R.r||R.passo) return;
  const ja=rdgJa(R); if(ja&&!R.rep) R.rep=ja;
  R.passo='confirma'; R.confEm=Date.now(); if(!R.rid) R.rid=rdgRid(); R.msg=null; rdgPintaPub();
  const n=document.querySelector('[data-rdg-pub-nao]'); if(n) n.focus();   // o foco vai no Cancelar: Enter segurado não publica
}
async function rdgPublica(){
  const R=_rdg; if(!R||!R.r||(R.passo!=='confirma'&&R.passo!=='perdida')) return;   // trava síncrona: o 2º clique encontra 'enviando'
  if(rdgEu()!==R.a){ rdgZera(true); return; }
  R.passo='enviando'; R.msg=null; rdgPintaPub(); rdgFoco('rdg-publicar'); const rid=R.rid;
  const onde=RDG_DEST[R.destino].em, d0=R.destino, rec=R.r.resumo.recorte.rot;
  const x=await rdgApi({ acao:'publicar', resumo:R.r.resumo, sel:R.r.sel, destino:R.destino, rid, denovo:R.rep?true:undefined }); const j=x.j||{};
  const saiu=x.status===200&&j.ok===true&&(j.publicado===true||j.ja===true);
  const hora=rdgHora(j.em);
  const msg=saiu?{ t:'ok', m:j.ja?`Este resumo já tinha saído ${onde} às ${hora} — nada foi enviado de novo.`:`✓ Publicado ${onde} às ${hora}.` }
    :j.incerto?{ t:'warn', m:`O Teams não confirmou o envio. Confira ${d0==='eu'?'as suas mensagens':'o canal'} antes de publicar de novo.` }
    :x.offline?{ t:'err', m:'📡 Sem conexão — nada foi publicado agora. Tente quando a internet voltar.' }
    :j.ok===false&&(j.codigo||(x.status>=400&&x.status<500))?{ t:'err', m:String(j.erro||'Não foi publicado.') }
    :{ t:'warn', m:'Não recebi a resposta do servidor. Tentar de novo é seguro: se o resumo já tiver saído, nada é enviado outra vez.' };
  if(saiu&&!_rdgNoLog.has(rid)&&rdgEu()===R.a){ _rdgNoLog.add(rid); logAcao({ acao:'resumo-dia', para:d0, motivo:rec },false); }
  if(_rdg!==R||!rdgAberto()){   // o modal fechou no meio: o resultado não se perde (o rid, sim — por isso a dúvida manda conferir)
    if(rdgEu()===R.a) toast(`📰 Resumo do dia: ${msg.t==='warn'?`não tive a confirmação do envio. Confira ${d0==='eu'?'as suas mensagens':'o canal'} antes de publicar de novo.`:msg.m}`,msg.t); return; }
  if(rdgEu()!==R.a){ rdgZera(true); return; }
  if(j.codigo==='vencido'||j.codigo==='assinatura'){ rdgCarrega(true,'A prévia vale 20 minutos e foi lida de novo. Confira o texto e publique outra vez.'); return; }
  if(j.codigo==='repetido'){ R.rep=j.repetido||{}; R.rid=''; R.passo=''; rdgConfirma(); return; }
  R.msg=msg;
  if(saiu) R.passo='ok';
  else if(j.incerto){ R.passo=''; R.rep={ em:j.em, por:j.por||'você', certo:false }; R.rid=''; }   // outro pedido, e só com a pessoa confirmando de novo
  else if(msg.t==='err') R.passo='';   // certeza de que não saiu: o botão volta e o mesmo rid serve
  else R.passo='perdida';
  rdgPintaPub();
  const b=document.querySelector('[data-rdg-repete]'); if(b) b.focus(); else rdgFoco('rdg-publicar');
}

document.addEventListener('click',(e)=>{
  const t=e.target.closest&&e.target.closest('[data-rdg-abre],[data-rdg-dia],[data-rdg-retry],[data-rdg-pub-ok],[data-rdg-pub-nao],[data-rdg-repete],#rdg-atualizar,#rdg-copiar,#rdg-publicar');
  if(!t||t.disabled||t.getAttribute('aria-disabled')==='true') return;
  if(t.hasAttribute('data-rdg-abre')){ rdgAbre({ projetos:(t.getAttribute('data-rdg-proj')||'').split(',') }); return; }
  const R=_rdg; if(!R||!rdgAberto()) return;
  if(t.hasAttribute('data-rdg-dia')){ const d=t.getAttribute('data-rdg-dia'); if(d!==R.dia){ R.dia=d; if(R.ruins.length) rdgPinta(); else rdgCarrega(); } return; }
  if(t.hasAttribute('data-rdg-retry')||t.id==='rdg-atualizar'){ rdgCarrega(true); return; }
  if(t.id==='rdg-copiar'){ if(R.r) gpCopia(R.r.texto,'📋 Resumo copiado.'); return; }
  if(t.id==='rdg-publicar'){ rdgConfirma(); return; }
  if(t.hasAttribute('data-rdg-pub-nao')){ R.passo=''; rdgPintaPub(); const b=rdg$('rdg-publicar'); if(b) b.focus(); return; }
  if(t.hasAttribute('data-rdg-pub-ok')){ if(e.detail>1||Date.now()-R.confEm<RDG_DUPLO_MS) return; rdgPublica(); return; }   // o 2º clique de um duplo clique não confirma
  if(t.hasAttribute('data-rdg-repete')) rdgPublica();
});
// Enter ou espaço SEGURADO não aperta botão nenhum da publicação.
document.addEventListener('keydown',(e)=>{ if(e.repeat&&(e.key==='Enter'||e.key===' ')&&e.target.closest&&e.target.closest('#rdg-pub button')) e.preventDefault(); },true);
document.addEventListener('change',(e)=>{
  const R=_rdg, t=e.target; if(!R||!rdgAberto()||!t) return;
  if(t.id==='rdg-recorte'){ if(!t.value) return; R.ruins=[]; R.projetos=t.value==='*'?[]:t.value.split(','); rdgCarrega(); return; }
  if(t.name==='rdg-dest'&&R.passo!=='enviando'){ R.destino=t.value; rdgSolta(R); rdgPintaPub(); }
});
// A identificação trocada em OUTRA aba (o evento só chega às outras): o resumo aberto era de outra pessoa.
window.addEventListener('storage',()=>{ if(_rdg&&rdgEu()!==_rdg.a) rdgZera(true); });
