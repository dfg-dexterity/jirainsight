// Jira Insights · 28 · ⚙️ CONFIGURAÇÃO — metas & ausências (abreMetas), tela Configurações (renderConfig), teste do Teams.

// ---- Metas e ausências ----
function abreMetas(){
  const pessoas=Object.entries(pessoasUnidas()).map(([a,o])=>[a,(o&&o.nome)||a])
    .sort((x,y)=>x[1].localeCompare(y[1],'pt'));
  const optP=pessoas.map(([a,n])=>`<option value="${esc(a)}">${esc(n)}</option>`).join('');
  const nomeDe=(a)=>{ const o=pessoasUnidas()[a]; return (o&&o.nome)||a; };
  const overrides=Object.entries(cfg.metasPessoa);
  const listaM=overrides.length ? overrides.map(([a,h])=>
    `<div class="mt-item"><span>${esc(nomeDe(a))} — <strong>${esc(String(h))}h/dia</strong></span>
       <button class="btn" data-del-meta="${esc(a)}">remover</button></div>`).join('')
    : '<div class="muted small">Nenhuma meta individual (todos usam a meta global).</div>';
  const listaA=(cfg.ausencias||[]).length ? cfg.ausencias.map((x,i)=>
    `<div class="mt-item"><span>${esc(nomeDe(x.a))} — ${esc(x.de)} → ${esc(x.ate)}</span>
       <button class="btn" data-del-aus="${i}">remover</button></div>`).join('')
    : '<div class="muted small">Nenhuma ausência cadastrada.</div>';
  const listaOc=(cfg.ocultos||[]).length ? cfg.ocultos.map((o,i)=>
    `<div class="mt-item"><span>${esc(o.nome||o.a)}</span>
       <button class="btn" data-del-oculto="${i}">reexibir</button></div>`).join('')
    : '<div class="muted small">Nenhum usuário externo ocultado.</div>';
  const listaV=Object.keys(cfg.vigencias||{}).length ? Object.entries(cfg.vigencias).map(([a,v])=>
    `<div class="mt-item"><span>${esc(nomeDe(a))} — ${v.ini?`admissão <strong>${esc(v.ini)}</strong>`:'admissão livre'}${v.fim?` · desligamento <strong>${esc(v.fim)}</strong>`:''}</span>
       <button class="btn" data-del-vig="${escA(a)}">remover</button></div>`).join('')
    : '<div class="muted small">Nenhuma vigência cadastrada (todo o histórico vale para todo mundo).</div>';

  // Feriados do(s) ano(s) abrangidos pelo período atual.
  const metaP=(estado.tempo&&estado.tempo.meta)||{};
  const anosF=new Set();
  if(metaP.startDate&&metaP.endDate){ for(let y=+metaP.startDate.slice(0,4); y<=+metaP.endDate.slice(0,4); y++) anosF.add(y); }
  if(!anosF.size) anosF.add(+hojeSP().slice(0,4));
  const semAbrev=['dom','seg','ter','qua','qui','sex','sáb'];
  const ferLista=[];
  [...anosF].sort().forEach(y=>{ const base=feriadosDoAno(y);
    Object.keys(base).forEach(iso=>{ if(!(cfg.feriadosRemovidos||[]).includes(iso)) ferLista.push([iso, base[iso], false]); }); });
  Object.entries(cfg.feriadosExtra||{}).forEach(([iso,nome])=>{ if(anosF.has(+iso.slice(0,4))) ferLista.push([iso, nome, true]); });
  ferLista.sort((a,b)=> a[0]<b[0]?-1:a[0]>b[0]?1:0);
  const listaF = ferLista.length ? ferLista.map(([iso,nome,extra])=>
    `<div class="mt-item"><span>${esc(iso)} <span class="muted small">(${semAbrev[diaSemana(iso)]})</span> — ${esc(nome)}${extra?' <span class="muted small">· personalizado</span>':''}</span>
       <button class="btn" data-del-fer="${esc(iso)}">remover</button></div>`).join('')
    : '<div class="muted small">Nenhum feriado para o período.</div>';
  const remF=(cfg.feriadosRemovidos||[]).filter(iso=>anosF.has(+iso.slice(0,4))).sort();
  const listaRem = remF.length ? '<div class="muted small" style="margin-top:8px">Removidos (não contam mais como feriado):</div>'+
    remF.map(iso=>`<div class="mt-item"><span class="muted">${esc(iso)}</span>
       <button class="btn" data-restore-fer="${esc(iso)}">restaurar</button></div>`).join('') : '';
  const anosTxt=[...anosF].sort().join(', ');

  abreModal(`
    <h2>Metas e ausências</h2>
    <div class="muted small">${cfgShared
      ? '✓ Configuração compartilhada com o time (salva no servidor).'
      : 'Salva só neste navegador. Para valer para o time, configure o servidor (Supabase) — veja instruções.'}</div>

    <div class="mt-sec">
      <h3>Meta global por dia útil</h3>
      <div class="mt-form">
        <div class="campo"><label>Horas/dia</label>
          <input type="number" id="mt-global" min="0" max="24" step="0.5" value="${esc(String(cfg.metaGlobalH))}"></div>
        <button class="btn" id="mt-save-global">Salvar meta global</button>
      </div>
    </div>

    <div class="mt-sec">
      <h3>Meta individual (sobrepõe a global)</h3>
      ${listaM}
      <div class="mt-form">
        <div class="campo"><label>Pessoa</label><select id="mt-meta-pessoa">${optP}</select></div>
        <div class="campo"><label>Horas/dia</label>
          <input type="number" id="mt-meta-h" min="0" max="24" step="0.5" value="6"></div>
        <button class="btn" id="mt-add-meta">Adicionar</button>
      </div>
    </div>

    <div class="mt-sec">
      <h3>Ausências (férias/folga — não contam como atraso)</h3>
      ${listaA}
      <div class="mt-form">
        <div class="campo"><label>Pessoa</label><select id="mt-aus-pessoa">${optP}</select></div>
        <div class="campo"><label>De</label><input type="date" id="mt-aus-de"></div>
        <div class="campo"><label>Até</label><input type="date" id="mt-aus-ate"></div>
        <button class="btn" id="mt-add-aus">Adicionar</button>
      </div>
    </div>

    <div class="mt-sec">
      <h3>🪪 Vigência na empresa (admissão/desligamento)</h3>
      <div class="muted small">Os relatórios passam a considerar o período em que a pessoa <strong>está na empresa</strong>:
        antes da admissão e depois do desligamento ela <strong>não é cobrada</strong> (meta, lacunas e scoreboard tratam como ausência)
        e <strong>some das visões</strong> de períodos em que não tem horas. O histórico anterior fica intacto — nada é apagado.
        Deixe um campo vazio quando não se aplica (ex.: só desligamento).</div>
      ${listaV}
      <div class="mt-form">
        <div class="campo"><label>Pessoa</label><select id="mt-vig-pessoa">${optP}</select></div>
        <div class="campo"><label>Admissão</label><input type="date" id="mt-vig-ini"></div>
        <div class="campo"><label>Desligamento</label><input type="date" id="mt-vig-fim"></div>
        <button class="btn" id="mt-add-vig">Salvar vigência</button>
      </div>
    </div>

    <div class="mt-sec">
      <h3>Usuários externos (ocultar do time)</h3>
      <div class="muted small">Pessoas marcadas aqui <strong>não aparecem em nenhuma visão</strong> (ranking, timesheet, resumo, seletores). Use para colaboradores/clientes externos. Vale para o time todo quando a config é compartilhada.</div>
      ${listaOc}
      <div class="mt-form">
        <div class="campo"><label>Pessoa</label><select id="mt-oc-pessoa">${optP}</select></div>
        <button class="btn" id="mt-add-oculto">Ocultar pessoa</button>
      </div>
    </div>

    <div class="mt-sec">
      <h3>Feriados nacionais — ${esc(anosTxt)}</h3>
      <div class="muted small">Não contam como dia útil no timesheet/ranking. Remova os facultativos (Carnaval/Corpus Christi) se o time trabalha nesses dias, ou adicione feriados municipais/estaduais.</div>
      ${listaF}
      ${listaRem}
      <div class="mt-form">
        <div class="campo"><label>Data</label><input type="date" id="mt-fer-data"></div>
        <div class="campo"><label>Nome (opcional)</label><input type="text" id="mt-fer-nome" placeholder="Feriado municipal"></div>
        <button class="btn" id="mt-add-fer">Adicionar feriado</button>
      </div>
    </div>

    <div class="mt-sec">
      <h3>📣 Ranking diário no Teams — horário do envio</h3>
      <div class="muted small">O robô verifica <strong>a cada 30 minutos</strong> nos dias úteis e envia o ranking
        ao canal <strong>a partir do horário escolhido</strong> (envia 1× por dia; sai em até ~30 min após a hora).
        Vale para o time (config compartilhada). Requer o webhook do Teams configurado na Vercel.</div>
      <div class="mt-form">
        <div class="campo" style="max-width:160px"><label>Enviar às</label>
          <select id="mt-teams-hora">${(()=>{ const cur=/^\d{2}:\d{2}$/.test(cfg.teamsHora||'')?cfg.teamsHora:'08:00'; const ops=[];
            for(let h=6;h<=20;h++) for(const m of ['00','30']){ const v=String(h).padStart(2,'0')+':'+m;
              ops.push(`<option value="${v}" ${v===cur?'selected':''}>${v}</option>`); }
            return ops.join(''); })()}</select></div>
      </div>
    </div>
  `);
}

// ---------------- ⚙️ Central de configurações ----------------
// Reúne TODAS as configurações da ferramenta numa tela só: envios ao Teams
// (ranking + resumo IA), metas/ausências/feriados, pessoas, projetos, custos,
// travas, identidade, auditoria. Tudo salvo na config compartilhada (salvaCfg).
function cfgResumoTeams(){ return Object.assign({ ativo:false, freq:'semanal', dia:5, hora:'17:00' }, cfg.teamsResumo||{}); }
// 📊 Relatório semanal de sexta (cfg.relSemanal) — só LÊ; o objeto só nasce em cfg quando alguém salva.
function cfgRelSemanal(){ return Object.assign({ ativo:false, dia:5, hora:'16:00', parado:5 }, cfg.relSemanal||{}); }
function optsHora(cur){ const ops=[];
  for(let h=6;h<=20;h++) for(const m of ['00','30']){ const v=String(h).padStart(2,'0')+':'+m;
    ops.push(`<option value="${v}" ${v===cur?'selected':''}>${v}</option>`); }
  return ops.join(''); }
function renderConfig(){
  const cont=document.getElementById('conteudo');
  const id=idApontar();
  const r=cfgResumoTeams(); const s=cfgRelSemanal();
  const horaRank=/^\d{2}:\d{2}$/.test(cfg.teamsHora||'')?cfg.teamsHora:'08:00';
  const nMetas=Object.keys(cfg.metasPessoa||{}).length, nAus=(cfg.ausencias||[]).length,
    nOc=(cfg.ocultos||[]).length, nFer=Object.keys(cfg.feriadosExtra||{}).length+(cfg.feriadosRemovidos||[]).length,
    nCat=Object.keys(cfg.projTipos||{}).length, nCusto=Object.keys(cfg.custosPessoa||{}).length,
    nTravas=Object.keys(cfg.alocTravas||{}).length,
    nPlanejadas=(cfg.pessoasPlanejadas||[]).length, nTpl=(cfg.planTemplates||[]).length;
  const chip=(v,l)=>`<span class="cfgc-chip"><b>${esc(String(v))}</b> ${esc(l)}</span>`;
  const diasSem=[[1,'segunda-feira'],[2,'terça-feira'],[3,'quarta-feira'],[4,'quinta-feira'],[5,'sexta-feira']];

  cont.replaceChildren(el(`<div class="vw-config">
    <div class="card full">
      <h2>⚙️ Central de configurações <span>todas as configurações da ferramenta num só lugar</span></h2>
      <div class="pl-dica">${cfgShared
        ?'✓ Configuração <strong>compartilhada com o time</strong> — o que você mudar aqui vale para todos.'
        :'⚠ Sem servidor de config (Supabase): as mudanças valem <strong>só neste navegador</strong>.'}</div>
    </div>
    <div class="cfgc-grid">

      <div class="card cfgc">
        <h2>📣 Envios automáticos ao Teams</h2>
        <div class="cfgc-sec">
          <h3>📊 Ranking diário de apontamento</h3>
          <div class="muted small">Enviado <strong>1× por dia útil</strong> ao canal, a partir do horário escolhido (o robô confere a cada 30 min).</div>
          <div class="mt-form" style="margin-top:8px">
            <div class="campo" style="max-width:140px"><label>Enviar às</label><select id="cf-teams-hora">${optsHora(horaRank)}</select></div>
            <button class="btn" id="cf-teste-rank" data-tip="Gera o cartão do ranking sem enviar (prévia técnica)">🧪 Testar (sem enviar)</button>
          </div>
        </div>
        <div class="cfgc-sec">
          <h3>🧠 Resumo das atividades (IA)</h3>
          <div class="muted small">O mesmo resumo da aba <strong>Análise → Resumo</strong>, gerado por IA no servidor e enviado ao canal —
            geral do time + 1 parágrafo por pessoa. Requer <code>ANTHROPIC_API_KEY</code> e <code>TEAMS_WEBHOOK_URL</code> na Vercel.</div>
          <label class="cfgc-tog"><input type="checkbox" id="cf-res-ativo" ${r.ativo?'checked':''}> <strong>Enviar automaticamente</strong></label>
          <div class="mt-form">
            <div class="campo"><label>Frequência</label>
              <select id="cf-res-freq" ${r.ativo?'':'disabled'}>
                <option value="semanal" ${r.freq!=='diario'?'selected':''}>Semanal (últimos 7 dias)</option>
                <option value="diario" ${r.freq==='diario'?'selected':''}>Diária (último dia útil)</option>
              </select></div>
            <div class="campo" id="cf-res-dia-wrap" ${r.freq==='diario'?'hidden':''}><label>Dia do envio</label>
              <select id="cf-res-dia" ${r.ativo?'':'disabled'}>${diasSem.map(([v,l])=>`<option value="${v}" ${Number(r.dia||5)===v?'selected':''}>${l}</option>`).join('')}</select></div>
            <div class="campo" style="max-width:140px"><label>Enviar às</label>
              <select id="cf-res-hora" ${r.ativo?'':'disabled'}>${optsHora(/^\d{2}:\d{2}$/.test(r.hora||'')?r.hora:'17:00')}</select></div>
            <button class="btn" id="cf-teste-res" data-tip="Gera o resumo por IA sem enviar — pode levar ~1 min">🧪 Testar (sem enviar)</button>
          </div>
        </div>
        <div class="cfgc-sec">
          <h3>📊 Relatório semanal de sexta</h3>
          <div class="muted small">A <strong>foto da semana</strong> — planejado × orçado × realizado, reuniões, tickets criados/concluídos e qualidade da informação, com Δ vs a semana anterior — vai para <strong>3 lugares</strong>:
            o <strong>canal dos gestores</strong> (<code>TEAMS_GESTORES_WEBHOOK_URL</code>), uma <strong>mensagem direta a cada gerente de projeto</strong> com o que está vencido e parado por pessoa nos projetos dele
            (<code>TEAMS_DM_WEBHOOK_URL</code>, o mesmo caminho dos convites; os gerentes ficam na ficha do 📁 projeto) e a tela <strong>📊 Relatório semanal</strong> do app (cada um vê pelo seu papel).
            No Teams vão só horas e contagens — nunca valores em R$. O robô tira a foto no dia e hora marcados e envia no tique seguinte (~30 min); exige <code>CRON_SECRET</code> na Vercel.</div>
          <label class="cfgc-tog"><input type="checkbox" id="cf-sem-ativo" ${s.ativo?'checked':''}> <strong>Enviar automaticamente</strong></label>
          <div class="mt-form">
            <div class="campo"><label>Dia da foto</label>
              <select id="cf-sem-dia" ${s.ativo?'':'disabled'}>${diasSem.map(([v,l])=>`<option value="${v}" ${Number(s.dia||5)===v?'selected':''}>${l}</option>`).join('')}</select></div>
            <div class="campo" style="max-width:140px"><label>A partir das</label>
              <select id="cf-sem-hora" ${s.ativo?'':'disabled'}>${optsHora(/^\d{2}:\d{2}$/.test(s.hora||'')?s.hora:'16:00')}</select></div>
            <div class="campo" style="max-width:200px"><label>Parado = dias sem atualização</label>
              <input id="cf-sem-parado" type="number" min="1" max="60" step="1" value="${escA(String(s.parado||5))}" data-tip="Ticket em andamento sem nenhuma atualização há N dias conta como parado — na foto e na tela 🧭 Pendências do projeto"></div>
          </div>
        </div>
        ${typeof lmbTimeHTML==='function'?lmbTimeHTML():''}
        <div class="ap-fb" id="cf-fb" hidden style="margin-top:10px"></div>
      </div>

      <div class="card cfgc">
        <h2>📋 Meu Planejamento — gestores</h2>
        <div class="cfgc-sec">
          <h3>Quem aprova os planejamentos semanais</h3>
          <div class="muted small">Um por linha: <strong>e-mail do Jira</strong> ou <strong>accountId</strong>.
            Gestores veem as abas <strong>Aprovações</strong> e <strong>Relatórios</strong> no Meu Planejamento e decidem os envios do time.
            ${(cfg.gestores||[]).length?'':'<br>⚠ Sem ninguém configurado, vale a regra antiga (usuário com "diego" no nome/e-mail).'}</div>
          <textarea id="cf-gestores" class="pl-texto" style="min-height:90px;margin-top:8px" placeholder="ana@empresa.com.br&#10;712020:abcd-…">${esc((cfg.gestores||[]).map(g=>String((g&&(g.a||g.email))||g||'')).join('\n'))}</textarea>
          <div style="margin-top:8px"><button class="btn primario" id="cf-gestores-salvar">Salvar gestores</button></div>
        </div>
        <div class="cfgc-sec" id="cf-plan-gate-sec">
          <h3>🚧 Apontar horas em dia sem planejamento</h3>
          <div class="muted small">Vale para todo o time, em todos os lugares que gravam horas (⏱ Apontar, convites, 👥 em grupo, 🛠 Gestão,
            🧾 Preciso criar meus tickets, 📞 Ligações, ➗ Rateio, 🔁 Transformar, 📍 Meu dia, 🎫 criação rápida, 🔗 vincular).
            <strong>Dia planejado</strong> = o plano da semana da pessoa foi <strong>enviado ou aprovado</strong> e tem pelo menos uma atividade naquele dia.
            Fim de semana, feriado, ausência e semanas antes do início da apuração não contam. Só gestores e admin mudam.</div>
          <label class="cfgc-tog" style="align-items:flex-start;flex-direction:column;gap:4px"><strong>Comportamento</strong>
            <select id="cf-plan-gate">
              <option value="off" ${planGateCfg().modo==='off'?'selected':''}>Desligado — não conferir o planejamento ao apontar</option>
              <option value="aviso" ${planGateCfg().modo==='aviso'?'selected':''}>Avisar — mostra que o planejamento está pendente e deixa apontar mesmo assim (fica no 🗒 Histórico)</option>
              <option value="bloqueio" ${planGateCfg().modo==='bloqueio'?'selected':''}>Bloquear — só aponta depois de planejar o dia e enviar</option>
            </select></label>
          <label class="cfgc-tog"><input type="checkbox" id="cf-plan-gate-rasc" ${planGateCfg().rascunho?'checked':''}> <strong>Plano em elaboração ou devolvido vale como planejado</strong> <span class="muted small">(só exige a atividade no dia)</span></label>
        </div>
      </div>

      <div class="card cfgc cfgc-perfis">
        <h2>🧭 Perfis de navegação <span>Dexterity Hub · Entrega · Negócio · Insights</span></h2>
        <div class="cfgc-sec">
          <h3>Quem vê o quê na barra</h3>
          <div class="muted small">O <strong>Dexterity Hub</strong> (Início, Hoje, Apontar, Inbox, Prioridades, 👤 Meu trabalho, ➕ Criar ticket) é de todos. As áreas <strong>Dexterity Entrega</strong> (gestor), <strong>Dexterity Negócio</strong> (negócio) e <strong>Dexterity Insights</strong> (diretoria) aparecem pelo papel de cada pessoa — <strong>lente, não permissão</strong>: toda tela continua abrindo por link e pelo Ctrl+K. Admin vê tudo. Sem papel marcado: quem aprova planejamentos (card ao lado) é gestor; o resto é consultor. Diretoria abre na Visão Geral; os demais em Ações de hoje.
            ${id?`<br>Você (${esc(id.nome||id.email)}) está como <strong>${esc(papeisDe().map(p=>(PAPEIS.find(x=>x[0]===p)||[p,p])[1]).join(' + '))}</strong>.`:''}</div>
          ${cfgPerfisTabela()}
          <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;align-items:center"><button class="btn primario" id="cf-papeis-salvar">Salvar perfis</button><span class="muted small">Só gestores/admin salvam. Quem tem papel errado pode marcar "👓 Ver todas as áreas" em ⋯ Mais enquanto isso.</span></div>
        </div>
      </div>

      <div class="card cfgc">
        <h2>🎯 Prioridades do time</h2>
        <div class="cfgc-sec">
          <h3>Reunião semanal e painel</h3>
          <div class="muted small">Facilitador(a) — aparece no cabeçalho e conduz o Modo reunião.</div>
          <input id="cf-reu-facil" class="pl-texto" style="margin-top:6px" maxlength="80" value="${escA(prCfg().facilitador||'')}">
          <div class="muted small" style="margin-top:10px">Status que contam como <strong>aguardando decisão</strong> (um por linha) — além deles, a label <code>aguardando-decisao</code> sempre vale.</div>
          <textarea id="cf-reu-status" class="pl-texto" style="min-height:80px;margin-top:6px">${esc((prCfg().statusDecisao||[]).join('\n'))}</textarea>
          <div class="muted small" style="margin-top:10px">Natureza do trabalho por categoria do Jira — <code>PREFIXO=natureza</code> (naturezas: entrega, operacao, produtos, rotinas, outros).</div>
          <textarea id="cf-reu-nat" class="pl-texto" style="min-height:90px;margin-top:6px">${esc(Object.entries(prCfg().mapaNatureza||{}).map(([k,v])=>`${k}=${v}`).join('\n'))}</textarea>
          <div class="muted small" style="margin-top:10px">Página do projeto no Notion — <code>CHAVE=url</code> (ex.: <code>FDFR=https://…</code>).</div>
          <textarea id="cf-reu-notion" class="pl-texto" style="min-height:70px;margin-top:6px" placeholder="FDFR=https://www.notion.so/…">${esc(Object.entries(prCfg().notionPorProjeto||{}).map(([k,v])=>`${k}=${v}`).join('\n'))}</textarea>
          <div class="muted small" style="margin-top:10px"><strong>Resumo periódico no Teams</strong> — cartão "🎯 Prioridades da semana" no canal, pelo agendador que já existe.</div>
          <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-top:6px">
            <label class="check"><input type="checkbox" id="cf-reu-tativo" ${(prCfg().envioTeams||{}).ativo?'checked':''}> ativo</label>
            ${['seg','ter','qua','qui','sex'].map((d,i)=>`<label class="check"><input type="checkbox" data-cf-reu-dia="${i+1}" ${((prCfg().envioTeams||{}).dias||[]).map(Number).includes(i+1)?'checked':''}> ${d}</label>`).join('')}
            <label class="muted small">hora <input id="cf-reu-thora" type="time" value="${escA((prCfg().envioTeams||{}).hora||'09:00')}"></label>
          </div>
          <div style="margin-top:10px"><button class="btn primario" id="cf-reuniao-salvar">Salvar Prioridades do time</button></div>
        </div>
      </div>

      <div class="card cfgc">
        <h2>🎯 Metas, ausências &amp; feriados</h2>
        <div class="cfgc-chips">${chip(cfg.metaGlobalH+'h','meta global/dia')}${chip(nMetas,'metas individuais')}${chip(nAus,'ausências')}${chip(nFer,'feriados ajustados')}</div>
        <div class="muted small">Meta de horas por dia útil (global e por pessoa), férias/folgas e o calendário de feriados usados no Timesheet, Ranking e envios ao Teams.</div>
        <div style="margin-top:10px"><button class="btn primario" id="cf-abrir-metas">Abrir Metas &amp; ausências</button></div>
      </div>

      <div class="card cfgc">
        <h2>👥 Pessoas</h2>
        <div class="cfgc-chips">${chip(nOc,'ocultas (externas)')}${chip(nPlanejadas,'planejadas 🔮')}${chip(nCusto,'com custo/h')}${chip(nCat,'projetos com categoria')}${chip(nTravas,'travas antigas')}</div>
        <div class="muted small">Usuários externos ocultos das visões (em Metas &amp; ausências) e o custo/hora de cada pessoa — <b>sincronizado do Odoo</b> (ficha do funcionário) todo dia útil às 06:30 e pelo ↻ da ⚙️ da 🏦 Controladoria, onde também se vê quem ficou sem par e se digita uma exceção manual. Vagas planejadas 🔮, categorias por projeto e travas eram cadastros da Alocação (macro), aposentada em 2026-09-13 — voltam com a aba Capacidade (🗺️ Roadmap); os dados continuam guardados.</div>
        <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn" id="cf-abrir-metas-oc">Ocultar/reexibir pessoas</button>
          <button class="btn" data-goto="controladoria">Custos por pessoa (R$/h) →</button>
        </div>
      </div>

      ${typeof pshCardHTML==='function'?pshCardHTML():''}

      ${typeof lmbCardHTML==='function'?lmbCardHTML():''}

      <div class="card cfgc">
        <h2>🔑 Identidade no Jira (apontar/criar)</h2>
        <div class="muted small">${id
          ?`Identificado como <strong>${esc(id.nome||id.email)}</strong> <span class="muted">(${esc(id.email||'')})</span> — usado para apontar horas, criar tickets e transições, sempre <strong>no seu usuário</strong>. O token fica salvo só neste navegador.`
          :'Você ainda não se identificou neste navegador. A identificação (e-mail + token de API do Jira) é usada para apontar horas e criar tickets no seu usuário.'}</div>
        <div style="margin-top:10px"><button class="btn ${id?'':'primario'}" data-ap-act="${id?'trocar-id':'config-id'}">${id?'Trocar usuário':'Identificar-se'}</button></div>
      </div>

      <div class="card cfgc">
        <h2>🗒 Auditoria &amp; templates</h2>
        <div class="cfgc-chips">${chip('🗒','histórico de ações')}${chip(nTpl,'templates de planejamento')}</div>
        <div class="muted small">Histórico das ações feitas pelo painel (compartilhado, guardado por 180 dias) e os templates salvos da Criação de Ticket.</div>
        <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn" id="cf-abrir-log">Ver histórico de ações</button>
          <button class="btn" data-goto="planejar">Abrir Criação de Ticket</button>
        </div>
      </div>

      <div class="card cfgc">
        <h2>🤖 IA &amp; integrações (servidor)</h2>
        <div class="muted small">Configuradas por variáveis de ambiente na <strong>Vercel</strong> (um administrador):<br>
          · <code>ANTHROPIC_API_KEY</code> — resumo de atividades e Qualidade (IA)<br>
          · <code>TEAMS_WEBHOOK_URL</code> — envios ao canal do Teams<br>
          · <code>TEAMS_DM_WEBHOOK_URL</code> — aviso <strong>individual</strong> (chat privado) dos convites de reunião e das pendências de cada gerente no 📊 relatório semanal; fluxo do Power Automate que lê <code>email</code>/<code>texto</code> do corpo<br>
          · <code>TEAMS_GESTORES_WEBHOOK_URL</code> — canal dos gestores (cartão do 📊 relatório semanal de sexta; exige <code>CRON_SECRET</code>)<br>
          · <code>JIRA_EMAIL/JIRA_API_TOKEN</code> e <code>CLOCKWORK_API_TOKEN</code> — leituras (conta de serviço)<br>
          · <code>SUPABASE_URL/SUPABASE_ANON_KEY</code> — config compartilhada<br>
          · <code>ODOO_URL/ODOO_DB/ODOO_LOGIN/ODOO_API_KEY</code> — custos e folgas<br>
          · <code>QUALIDADE_URL</code> — página de boas práticas (padrão: <a href="https://dexterityitsolutions.notion.site/TI-04-006-Boas-Praticas-de-Cria-o-de-itens-do-Ticket-do-JIRA-2c7c69371e17803a9650c3e391599385" target="_blank" rel="noopener">TI-04-006 ↗</a>)</div>
      </div>

    </div>
  </div>`));
  if(typeof pshGarante==='function') pshGarante();   // 🔔 cartão de notificações: lê o estado do servidor uma vez
  if(typeof lmbGarante==='function') lmbGarante();   // ⏰ cartão dos lembretes: lê as preferências da pessoa uma vez (nada sem identidade)
}
// 🧭 Tabela pessoa × papel (gestor · negócio · diretoria · admin) para a Central de configurações.
// Consultor é o padrão implícito (não se marca). Chaves de cfg.papeis: accountId; o campo extra aceita
// e-mail=papeis para quem ainda não aparece na lista (ex.: diretoria que não aponta horas).
function cfgPerfisTabela(){
  const m=(cfg.papeis&&typeof cfg.papeis==='object')?cfg.papeis:{}; const u=pessoasUnidas(); const ocultos=new Set((cfg.ocultos||[]).map(o=>o&&o.a).filter(Boolean));
  const pessoas=Object.entries(u).filter(([a,p])=>!ocultos.has(a)&&!RE_EXCLUIR.test((p&&p.nome)||'')).map(([a,p])=>({a,nome:(p&&p.nome)||a,email:String((p&&p.email)||'').toLowerCase()})).sort((x,y)=>x.nome.localeCompare(y.nome,'pt'));
  const tem=(a,p)=>{ const v=m[a]; const arr=Array.isArray(v)?v:String(v||'').split(','); return arr.map(x=>String(x).trim().toLowerCase()).includes(p); };
  const aprovador=(x)=>(cfg.gestores||[]).some(g=>{ const s=String((g&&(g.a||g.email))||g||'').trim().toLowerCase(); return s&&(s===String(x.a).toLowerCase()||(x.email&&s===x.email)); });
  const cols=[['gestor','Gestor','Dexterity Entrega'],['negocio','Negócio','Dexterity Negócio'],['diretoria','Diretoria','Dexterity Insights'],['admin','Admin','tudo + Administração']];
  const extras=Object.keys(m).filter(k=>!u[k]).map(k=>`${k}=${(Array.isArray(m[k])?m[k]:[m[k]]).join(',')}`);
  return `<div class="scroll-x" style="margin-top:8px;max-height:360px;overflow:auto"><table class="mp-tab-mini cf-papeis"><thead><tr><th>Pessoa</th>${cols.map(c=>`<th class="num" data-tip="${escA(c[2])}">${esc(c[1])}</th>`).join('')}</tr></thead>
    <tbody>${pessoas.map(p=>`<tr><td>${esc(p.nome)}${aprovador(p)?' <span class="muted small" data-tip="Está na lista de aprovadores do planejamento (vale como gestor mesmo sem marcar)">· aprovador</span>':''}</td>
      ${cols.map(c=>`<td class="num"><label class="cf-pap-alvo"><input type="checkbox" data-cf-papel="${escA(p.a)}|${c[0]}" ${tem(p.a,c[0])?'checked':''} aria-label="${escA(p.nome+' · '+c[1])}"></label></td>`).join('')}</tr>`).join('')||'<tr><td colspan="5" class="mp-dim">Carregando as pessoas do Jira…</td></tr>'}</tbody></table></div>
    <div class="campo" style="margin-top:8px"><label>Outras pessoas (e-mail=papéis, um por linha) <span class="muted">ex.: socio@dexterityit.com.br=diretoria,negocio</span></label><textarea id="cf-papeis-extra" class="pl-texto" style="min-height:56px" placeholder="email@dexterityit.com.br=diretoria">${esc(extras.join('\n'))}</textarea></div>`;
}
// Prévia dos envios ao Teams (?dry=1 gera o cartão sem enviar).
async function testaTeams(resumo){
  const fb=document.getElementById('cf-fb');
  const mostra=(cls,msg)=>{ if(fb){ fb.hidden=false; fb.className='ap-fb'+(cls?' '+cls:''); fb.textContent=msg; } };
  mostra('', resumo?'Gerando o resumo por IA (prévia, sem enviar)… pode levar ~1 min.':'Gerando o cartão do ranking (prévia, sem enviar)…');
  try{
    const j=await fetch('/api/teams?dry=1'+(resumo?'&tipo=resumo':'')).then(x=>x.json());
    if(j&&j.dry) mostra('ok',`✓ Cartão gerado com sucesso ${resumo?`(período ${j.de} → ${j.ate})`:`(dia ${j.dia})`} — o envio real acontece no horário agendado.`);
    else mostra('err','Falha: '+((j&&j.erro)||'resposta inesperada do servidor')+
      (/utorizad/.test(String((j&&j.erro)||''))?' (CRON_SECRET ativo bloqueia o teste manual)':''));
  }catch(e){ mostra('err','Erro de rede: '+(e.message||e)); }
}
document.getElementById('conteudo').addEventListener('click',(e)=>{
  const t=e.target.closest&&e.target.closest('button'); if(!t) return;
  if(t.hasAttribute('data-rk-aba')){ estado.ranking=estado.ranking||{};
    estado.ranking.aba=t.getAttribute('data-rk-aba'); renderRanking(); }
  else if(t.hasAttribute('data-rk-faixa')){ estado.ranking.faixa=t.getAttribute('data-rk-faixa'); escondeTip(); renderRanking(); }
  else if(t.hasAttribute('data-rk-refaixa')){ const fx=t.getAttribute('data-rk-refaixa');
    delete estado.ranking.tempoPer[fx]; renderRanking(); }
  else if(t.hasAttribute('data-sc-gran')){ estado.ranking=estado.ranking||{};
    estado.ranking.scGran=t.getAttribute('data-sc-gran'); escondeTip(); renderRanking(); }
  else if(t.id==='cf-abrir-metas'||t.id==='cf-abrir-metas-oc'){ abreMetas(); }
  else if(t.id==='cf-abrir-log'){ abreLogAcoes(); }
  else if(t.id==='cf-teste-rank'){ testaTeams(false); }
  else if(t.id==='cf-papeis-salvar'){
    if(!souAprovador()&&!temPapel('admin')){ toast('Só gestores ou admin do painel salvam os perfis.','warn'); return; }
    const novo={}; document.querySelectorAll('[data-cf-papel]').forEach(cb=>{ if(!cb.checked) return; const [a,p]=cb.getAttribute('data-cf-papel').split('|'); (novo[a]=novo[a]||[]).push(p); });
    const extra=((document.getElementById('cf-papeis-extra')||{}).value||'').split('\n').map(x=>x.trim()).filter(Boolean).slice(0,40);
    extra.forEach(l=>{ const i2=l.indexOf('='); if(i2<=0) return; const k=l.slice(0,i2).trim().toLowerCase(); const ps=l.slice(i2+1).split(/[,\s]+/).map(x=>x.trim().toLowerCase()).filter(p=>PAPEIS.some(x=>x[0]===p)); if(k&&ps.length) novo[k]=[...new Set((novo[k]||[]).concat(ps))]; });
    cfg.papeis=novo; salvaCfg();
    const n=Object.keys(novo).length; toast(n?`✓ Perfis salvos para ${n} pessoa(s) — a barra de cada um muda no próximo carregamento.`:'Perfis esvaziados — vale a regra padrão (aprovadores = gestor; o resto = consultor).','ok');
    renderConfig(); try{ aplicaLente(); }catch(e){} }
  else if(t.id==='cf-gestores-salvar'){
    const linhas=((document.getElementById('cf-gestores')||{}).value||'').split('\n')
      .map(x=>x.trim()).filter(Boolean).slice(0,30);
    cfg.gestores=linhas; salvaCfg();
    toast(linhas.length?`✓ ${linhas.length} gestor(es) do planejamento salvos.`:'Lista de gestores esvaziada — vale a regra antiga (nome/e-mail com "diego").','ok');
    renderConfig(); }
  else if(t.id==='cf-reuniao-salvar'){
    const r2=prCfg();
    r2.facilitador=((document.getElementById('cf-reu-facil')||{}).value||'').trim().slice(0,80);
    r2.statusDecisao=((document.getElementById('cf-reu-status')||{}).value||'').split('\n').map(x=>x.trim()).filter(Boolean).slice(0,15);
    const nat={}; ((document.getElementById('cf-reu-nat')||{}).value||'').split('\n').forEach(l=>{
      const kv=l.split('='); if(kv[0]&&kv[1]&&['entrega','operacao','produtos','rotinas','outros'].includes(kv[1].trim())) nat[kv[0].trim()]=kv[1].trim(); });
    if(Object.keys(nat).length) r2.mapaNatureza=nat;
    const np={}; ((document.getElementById('cf-reu-notion')||{}).value||'').split('\n').forEach(l=>{
      const i2=l.indexOf('='); if(i2>0){ const k=l.slice(0,i2).trim().toUpperCase(); const v=l.slice(i2+1).trim();
        if(/^[A-Z][A-Z0-9_]*$/.test(k)&&/^https:\/\//.test(v)) np[k]=v.slice(0,300); } });
    r2.notionPorProjeto=np;
    r2.envioTeams={ ativo:!!((document.getElementById('cf-reu-tativo')||{}).checked),
      dias:[...document.querySelectorAll('[data-cf-reu-dia]')].filter(x=>x.checked).map(x=>Number(x.getAttribute('data-cf-reu-dia'))),
      hora:/^\d{2}:\d{2}$/.test(((document.getElementById('cf-reu-thora')||{}).value||''))?document.getElementById('cf-reu-thora').value:'09:00' };
    cfg.reuniao=r2; salvaCfg();
    toast('✓ Configuração do Prioridades do time salva.','ok'); renderConfig(); }
  else if(t.id==='cf-teste-res'){ testaTeams(true); }
});
document.getElementById('conteudo').addEventListener('change',(e)=>{
  const t=e.target; if(!t||!t.id||!t.id.startsWith('cf-')) return;
  if(t.id==='cf-teams-hora'){ if(/^\d{2}:\d{2}$/.test(t.value)){ cfg.teamsHora=t.value; salvaCfg();
    toast(`📣 Ranking no Teams: envio a partir das ${t.value}.`,'ok'); } }
  else if(t.id==='cf-res-ativo'){ const r=cfgResumoTeams(); r.ativo=!!t.checked; cfg.teamsResumo=r; salvaCfg();
    toast(r.ativo?'🧠 Resumo IA no Teams: ATIVADO.':'Resumo IA no Teams: desativado.','ok'); renderConfig(); }
  // 🚧 Trava do planejamento ao apontar (2026-10-20): chave de papel — só gestor/admin (o servidor também recusa).
  else if(t.id==='cf-plan-gate'||t.id==='cf-plan-gate-rasc'){
    if(!souAprovador()&&!temPapel('admin')){ toast('Só gestores ou admin do painel mudam a regra do planejamento.','warn'); renderConfig(); return; }
    const g=planGateCfg();
    if(t.id==='cf-plan-gate') g.modo=['off','aviso','bloqueio'].includes(t.value)?t.value:'off'; else g.rascunho=!!t.checked;
    cfg.planGate=g; salvaCfg();
    toast(g.modo==='off'?'🚧 Trava do planejamento: desligada.':g.modo==='aviso'?'🚧 Apontar em dia sem planejamento: AVISA e deixa seguir.':'🚧 Apontar em dia sem planejamento: BLOQUEADO.','ok'); }
  else if(t.id==='cf-res-freq'){ const r=cfgResumoTeams(); r.freq=(t.value==='diario'?'diario':'semanal'); cfg.teamsResumo=r; salvaCfg(); renderConfig(); }
  else if(t.id==='cf-res-dia'){ const r=cfgResumoTeams(); r.dia=Math.min(5,Math.max(1,Number(t.value)||5)); cfg.teamsResumo=r; salvaCfg(); }
  else if(t.id==='cf-res-hora'){ if(/^\d{2}:\d{2}$/.test(t.value)){ const r=cfgResumoTeams(); r.hora=t.value; cfg.teamsResumo=r; salvaCfg(); } }
  // 📊 Relatório semanal de sexta — grava só quando a pessoa mexe (cfgRelSemanal nunca cria o objeto no render).
  else if(t.id==='cf-sem-ativo'){ const s=cfgRelSemanal(); s.ativo=!!t.checked; cfg.relSemanal=s; salvaCfg();
    toast(s.ativo?`📊 Relatório semanal no Teams: ATIVADO — foto no dia ${s.dia} da semana a partir das ${s.hora}, envio no tique seguinte.`:'Relatório semanal no Teams: desativado.','ok'); renderConfig(); }
  else if(t.id==='cf-sem-dia'){ const s=cfgRelSemanal(); s.dia=Math.min(5,Math.max(1,Number(t.value)||5)); cfg.relSemanal=s; salvaCfg(); }
  else if(t.id==='cf-sem-hora'){ if(/^\d{2}:\d{2}$/.test(t.value)){ const s=cfgRelSemanal(); s.hora=t.value; cfg.relSemanal=s; salvaCfg(); } }
  else if(t.id==='cf-sem-parado'){ const n=Math.round(Number(t.value)); const s=cfgRelSemanal();
    if(n>=1&&n<=60){ s.parado=n; cfg.relSemanal=s; salvaCfg(); toast(`🧊 "Parado" = ${n} dia(s) sem atualização — vale para a próxima foto e para as Pendências do projeto.`,'ok'); }
    else { t.value=String(s.parado||5); toast('Informe de 1 a 60 dias.','warn'); } }
});

