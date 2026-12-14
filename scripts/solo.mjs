const {Dialog} = foundry.appv1.api;
import {SOLO_TABLES, BASE_TABLES} from './solo-index.mjs';
const M='ronin-pergaminho-e-tinta';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const root=html=>html?.querySelector?html:html?.[0];
const lastMoves=new Map();
export const classify=(values,modifier,cd)=>{const successes=values.filter(v=>v+modifier>=cd).length;return {successes,key:successes===2?'decisive':successes===1?'partial':'failure',label:successes===2?'Sucesso Decisivo':successes===1?'Sucesso Parcial':'Falha'};};
const getActor=()=>globalThis.canvas?.tokens?.controlled?.[0]?.actor??game.user.character??null;
const attributes={vigor:'Vigor',swiftness:'Rapidez',spirit:'Espírito',resilience:'Resiliência',virtues:'Virtudes',none:'Sem atributo'};
const valueOf=(actor,key)=>key==='virtues'?Number(actor?.system.resources?.virtues?.value??0):Number(actor?.system.abilities?.[key]?.value??0);
async function post(title,body,rolls=[],actor=null){
 const content=await foundry.applications.ux.TextEditor.enrichHTML(`<article class="rs-solo-card"><h2>${esc(title)}</h2>${body}</article>`,{async:true,secrets:false});
 const data={speaker:ChatMessage.getSpeaker({actor}),content,rolls};
 if (typeof ChatMessage.applyMode === "function") ChatMessage.applyMode(data);
 else ChatMessage.applyRollMode(data,game.settings.get('core','rollMode'));
 return ChatMessage.create(data);
}
async function die(formula,label,actor=null){const roll=await new Roll(formula).evaluate();await post(label,`<p>${esc(formula)} → <strong>${roll.total}</strong></p>`,[roll],actor);return roll;}
function ask(title,content){return new Promise(resolve=>{let answered=false;new Dialog({title,content:`<form class="rs-solo-form">${content}</form>`,buttons:{ok:{label:'Rolar',callback:html=>{answered=true;const form=root(html).querySelector('form');resolve(Object.fromEntries(new FormData(form)));}},cancel:{label:'Cancelar',callback:()=>{answered=true;resolve(null);}}},default:'cancel',close:()=>{if(!answered)resolve(null);}},{width:520,classes:['ronin','rs-solo-dialog']}).render(true);});}
const field=(label,content)=>`<label>${esc(label)}${content}</label>`;
const num=(name,value,min=0,max=100)=>`<input type="number" name="${name}" value="${value}" min="${min}" max="${max}" required>`;
const select=(name,options,current)=>`<select name="${name}">${Object.entries(options).map(([key,label])=>`<option value="${key}" ${key===current?'selected':''}>${esc(label)}</option>`).join('')}</select>`;
const check=(name,label)=>`<label class="rs-check"><input type="checkbox" name="${name}"> ${esc(label)}</label>`;
const integer=(value,min,max)=>{const n=Number(value);if(!Number.isInteger(n)||n<min||n>max)throw Error(`Informe um inteiro entre ${min} e ${max}.`);return n;};
export async function rollTable(key,{formula=null,depth=0}={}){
 if(depth>5)throw Error('Encadeamento de oráculos excessivo.');
 const base=key.startsWith('base:'),lookup=base?BASE_TABLES[key.slice(5)]:SOLO_TABLES[key]?.id;
 if(!lookup)throw Error(`Tabela não encontrada: ${key}`);
 const pack=game.packs.get(`${M}.${base?'tabelas':'solo-tabelas'}`),table=await pack?.getDocument(lookup);
 if(!table)throw Error(`Compêndio indisponível para ${key}.`);
 const custom=formula?await new Roll(formula).evaluate():undefined;
 const draw=await table.roll(custom?{roll:custom}:{});
 if(!draw.results?.length)throw Error(`Sem resultado em ${table.name}; confira a fórmula ${formula??table.formula}.`);
 await post(table.name,draw.results.map(r=>`<p>${r.description??r.text??''}</p>`).join(''),draw.roll?[draw.roll]:[]);
 for(const result of draw.results){
  const flags=result.flags?.[M]??{};
  if(flags.editorial)ui.notifications.warn('Esta posição da tabela está incompleta na fonte. Consulte a nota no chat e escolha ou role novamente.');
  for(const next of flags.next??[])await rollTable(next.table,{formula:next.formula,depth:depth+1});
  for(const extra of flags.dice??[])await die(extra.formula,extra.label);
 }
 return draw;
}
async function bundle(title,keys){await post(title,'<p>Oráculos combinados; interprete os resultados abaixo em conjunto.</p>');const draws=[];for(const key of keys)draws.push(await rollTable(key));return draws;}
const presets={
 move:{name:'Movimento geral',attr:'spirit',cd:12},
 flee:{name:'Fugir',attr:'swiftness',cd:12,decisive:'Você escapa.',partial:'Defenda/apare um ataque de oportunidade e depois fuja, mesmo ferido.',failure:'Defenda/apare um ataque de oportunidade e continue o combate.'},
 search:{name:'Procurar',attr:'virtues',cd:12,decisive:'Consulte Pilhagem de Cadáveres.',partial:'Consulte Itens Úteis.',failure:'Nada encontrado; um perigo, armadilha ou inimigo surge.'},
 rest:{name:'Descanso Curto',attr:'spirit',cd:10},
 meditate:{name:'Meditar',attr:'spirit',cd:12,decisive:'Ganhe 1 Honra e +1 em um atributo escolhido até o fim do dia.',partial:'Ganhe 1 Honra.',failure:'Algo ruim impede sua concentração.'},
 sensei:{name:'Sensei',attr:'spirit',cd:12,decisive:'Aprimore o atributo em 2.',partial:'Aprimore o atributo em 1.',failure:'Não aprende; o sensei está irritado.'},
 'seppuku-prep':{name:'Seppuku — preparação',attr:'spirit',cd:12,decisive:'Ritual e mente preparados.',partial:'Ritual preparado, mas a dúvida aumenta a CD da execução em 2.',failure:'Não realiza o ritual. Perde 2 Honra.'},
 'seppuku-body':{name:'Seppuku — execução',attr:'resilience',cd:14,decisive:'Morre; ganha 2d6+2 Honra. Consulte Ressurreição.',partial:'Morre lentamente e recebe metade da Honra. Consulte Ressurreição.',failure:'Não morre; role Lesões Debilitantes.'}
};
async function showMoveResult(record){
 const result=classify(record.values,record.modifier,record.cd);record.result=result;
 let consequence=record.preset[result.key]??'Interprete o resultado: objetivo cumprido, custo/complicação no parcial, consequência negativa na falha.';
 if(record.action==='rest'){
  if(result.key==='failure')consequence='Um perigo impede o descanso. Resolva-o; a próxima tentativa tem 50% de sucesso decisivo e 50% parcial.';
  else {const formula=record.camp?(result.key==='decisive'?'1d6':'1d4'):(result.key==='decisive'?'1d4':'1d2');consequence=`Cure ${formula} PV. Consuma 1 comida e 1 água.`;
   if(record.camp)consequence+=result.key==='decisive'?' Rerrole Virtudes e usos de Texto para o dia.':' Restaure 1 Virtude e 1 uso de Texto.';
   if(result.key==='partial')consequence+=' Introduza uma inquietude ou consulte Eventos de Acampamento.';
  }
 }
 const rows=record.values.map((v,i)=>`<li>Dado ${i+1}: ${v} + (${record.modifier}) = ${v+record.modifier} — ${v+record.modifier>=record.cd?'sucesso':'falha'}</li>`).join('');
 await post(record.preset.name,`<p>CD ${record.cd} — <strong>${result.label}</strong></p><ul>${rows}</ul><p>${esc(consequence)}</p><small>Aplique consequências e recursos manualmente. Combate permanece nas regras normais.</small>`,record.rolls,record.actor);
 return result;
}
export async function rollMove(action='move'){
 const actor=getActor(),preset={...(presets[action]??presets.move)};
 let fields=actor?`<p>Ator: <strong>${esc(actor.name)}</strong>. O atributo será lido da ficha.</p>`:'<p>Sem ator selecionado: o modificador de atributo será informado manualmente.</p>';
 fields+=field('Atributo',select('attribute',attributes,preset.attr))+field('Modificador extra (ou atributo manual, sem ator)',num('bonus',0,-100,100));
 if(action==='flee')fields+=field('Número de inimigos',num('enemies',1,1,100));
 else if(action==='rest')fields+=field('Tipo de descanso',select('rest',{short:'Descanso Curto — CD10',camp:'Montar Acampamento — CD12'},'short'))+check('retry','Nova tentativa após resolver o perigo de uma falha (50% / 50%)');
 else fields+=field('CD',num('cd',preset.cd,1,100));
 if(action==='seppuku-body')fields+=check('doubt','Preparação teve Sucesso Parcial (+2 CD)');
 const input=await ask('SOLO — '+preset.name,fields);if(!input)return;
 const attr=input.attribute,bonus=integer(input.bonus,-100,100),modifier=(attr==='none'?0:valueOf(actor,attr))+bonus;
 let cd=action==='flee'?11+integer(input.enemies,1,100):action==='rest'?(input.rest==='camp'?12:10):integer(input.cd,1,100);
 if(input.doubt)cd+=2;
 if(action==='sensei'){
  await die('2d6','Dias de treinamento com Sensei',actor);
  await post('Planejar o treinamento','<p>Para cada dia de treinamento, avance o calendário. Alimento e abrigo são fornecidos? Consulte o oráculo abaixo; aplique o resultado à preparação do treino.</p>');
  await rollTable('yes-no');
 }
 const record={action,preset,actor,modifier,cd,camp:input.rest==='camp',values:[],rolls:[]};
 if(record.camp)preset.name='Montar Acampamento';
 if(action==='rest'&&input.retry){
  const roll=await new Roll('1d2').evaluate();
  const key=roll.total===1?'decisive':'partial';
  await post(preset.name+' — nova tentativa',`<p><strong>${key==='decisive'?'Sucesso Decisivo':'Sucesso Parcial'}</strong> (chance igual de cada resultado).</p><p>Após resolver o perigo, cure ${record.camp?(key==='decisive'?'d6':'d4'):(key==='decisive'?'d4':'d2')} PV; consuma comida e água. ${record.camp?(key==='decisive'?'Rerrole Virtudes e usos de Texto.':'Restaure 1 Virtude e 1 uso de Texto.') : ''}</p>`,[roll],actor);
  lastMoves.delete(game.user.id);return;
 }
 for(let i=0;i<2;i++){const roll=await new Roll('1d20').evaluate();record.values.push(roll.total);record.rolls.push(roll);}
 const result=await showMoveResult(record);lastMoves.set(game.user.id,record);
 // Narrated side effects are intentionally not applied before a possible reroll.
 return result;
}
export async function rerollVirtue(){
 const record=lastMoves.get(game.user.id),actor=record?.actor;
 if(!record)throw Error('Role primeiro um Movimento Solo nesta sessão.');
 if(!actor?.isOwner)throw Error('Selecione um ator que você possa editar antes do Movimento.');
 if(record.busy)return;
 if(valueOf(actor,'virtues')<1)throw Error('O ator não tem uma Virtude disponível.');
 record.busy=true;
 try{
  const input=await ask('SOLO — usar 1 Virtude',`<p>Último Movimento: ${esc(record.preset.name)}. Escolha um ou ambos os dados para repetir. Os outros serão mantidos. Desconta 1 Virtude.</p>`+check('first',`Dado 1 (${record.values[0]})`)+check('second',`Dado 2 (${record.values[1]})`));
  if(!input)return;const indices=[...(input.first?[0]:[]),...(input.second?[1]:[])];
  if(!indices.length)throw Error('Escolha pelo menos um dado.');
  const current=valueOf(actor,'virtues');if(current<1)throw Error('A Virtude não está mais disponível.');
  const updates=[];for(const i of indices){const roll=await new Roll('1d20').evaluate();updates.push({i,roll});}
  await actor.update({'system.resources.virtues.value':current-1});
  for(const {i,roll} of updates){record.values[i]=roll.total;record.rolls[i]=roll;}
  return await showMoveResult(record);
 }finally{record.busy=false;}
}
async function distance(){
 const input=await ask('SOLO — distância de viagem',field('Distância',select('distance',{near:'Não muito longe — d4',far:'Considerável — d6+4',expedition:'Expedição — d8+6'},'near')));if(!input)return;
 const formula={near:'1d4',far:'1d6+4',expedition:'1d8+6'}[input.distance];if(!formula)throw Error('Distância inválida.');
 const roll=await die(formula,'Dias de percurso');await post('Registrar viagem',`<p>Anote ${roll.total} dias de percurso. Chegada no dia seguinte ao completar esse progresso. Caça/coleta/pesca e desvios não avançam o percurso.</p>`);
}
const calendarOwner=()=>{const actor=getActor();return actor?.isOwner?actor:game.user;};
const calendarOptions={'20':'d20','10':'d10','6':'d6','2':'d2'};
async function calendarWithDie(sides){
 const owner=calendarOwner(),history=structuredClone(owner.getFlag(M,'soloCalendar')??{revealed:[],ended:false});
 if(history.ended){await post('Calendário Sombrio','<p>A sétima Desolação já ocorreu neste registro: 7:7, o fim do mundo. Não role uma oitava. Para uma nova campanha, reinicie o registro na macro Calendário Sombrio.</p>');return true;}
 const check=await die(`1d${sides}`,'Calendário Sombrio — verificação matinal');
 if(check.total!==1){await post('Calendário Sombrio','<p>Nenhuma nova Desolação nesta manhã. O dado atual é mantido até você ajustá-lo conforme o calendário.</p>');return false;}
 if(history.revealed.length>=6){
  history.ended=true;await owner.setFlag(M,'soloCalendar',history);
  await post('Sétima Desolação — 7:7','<p>O fim do mundo. Esta é sempre a sétima Desolação; não sorteie outra e não role uma oitava. Consulte o Calendário Sombrio do Livro Básico.</p>');return true;
 }
 const table=await game.packs.get(`${M}.tabelas`).getDocument(BASE_TABLES['Desolações – Calendário Sombrio']);
 // Reject already revealed entries locally; never mark or unlock a compendium.
 let draw,result;
 for(let i=0;i<100;i++){draw=await table.roll();result=draw.results?.find(r=>!history.revealed.includes(r.id??r._id));if(result)break;}
 if(!result)throw Error('Não foi possível sortear uma Desolação inédita. Tente novamente ou consulte o Livro Básico.');
 history.revealed.push(result.id??result._id);await owner.setFlag(M,'soloCalendar',history);
 await post(`Desolação ${history.revealed.length} — Calendário Sombrio`,`<p>${result.description??result.text??''}</p><p>Registrada como revelada para ${esc(owner.name)}. Ajuste o dado das próximas manhãs conforme as Desolações do Livro Básico.</p>`,[draw.roll]);
 return false;
}
async function calendarPrompt(){
 const owner=calendarOwner(),history=owner.getFlag(M,'soloCalendar')??{revealed:[]};
 const input=await ask('SOLO — Calendário Sombrio',`<p>Registro de ${esc(owner.name)}: ${history.revealed.length} Desolações sorteadas${history.ended?' e a sétima já revelada':''}. Só o resultado 1 na verificação matinal gera uma Desolação.</p>`+field('Dado atual',select('calendar',calendarOptions,'20'))+check('reset','Reiniciar o histórico deste ator/jogador para uma nova campanha'));if(!input)return;
 if(input.reset)await owner.setFlag(M,'soloCalendar',{revealed:[],ended:false});
 return calendarWithDie(integer(input.calendar,2,20));
}
async function day(){
 const input=await ask('SOLO — novo dia',field('Dado atual do Calendário Sombrio',select('calendar',calendarOptions,'20'))+field('Atividade',select('activity',{travel:'Viajar',hunt:'Caçar',forage:'Coletar',fish:'Pescar'},'travel')));if(!input)return;
 const sides=integer(input.calendar,2,20);if(await calendarWithDie(sides))return;await rollTable('base:Clima');
 if(input.activity==='travel'){
  const trail=await rollTable('trail');
  if(trail.roll.total<=3){
   const actor=getActor(),modifier=valueOf(actor,'spirit');
   const roll=await new Roll('1d20').evaluate();const success=roll.total+modifier>=10;
   await post('Manter o rumo — Espírito CD10',`<p>${roll.total} + (${modifier}) = ${roll.total+modifier}: ${success?'permanece na trilha':'perde-se; não avance o percurso'}. ${actor?'':'Sem ator selecionado: aplicado modificador 0; ajuste manualmente se necessário.'}</p>`,[roll],actor);
   if(!success){await rollTable('off-trail');await post('Retorno à trilha','<p>Resolva o encontro e retorne. O desvio não conta como um dia de percurso. Monte acampamento após resolver os eventos.</p>');return;}
  }
  await rollTable('trail-events');
 }else if(['hunt','forage','fish'].includes(input.activity))await rollTable(input.activity);else throw Error('Atividade inválida.');
 await post('Fim do dia','<p>Resolva os eventos, use a macro de Acampamento e controle comida/água. Atualize o registro de dias; sustento não avança o percurso. A diminuição do dado do calendário deve seguir as Desolações do Livro Básico.</p>');
}
async function room(){
 const input=await ask('SOLO — sala de masmorra',check('final','Esta sala é a Sala Final'));if(!input)return;
 await bundle(input.final?'Sala Final':'Sala comum',['room-descriptor','room-type',input.final?'final-content':'room-content']);
 if(!input.final)await die('1d4','Saídas da sala');
 await post('Explorar e mapear',`<p>${input.final?'Explore completamente esta sala para concluir a masmorra. Sem objetivo definido, consulte Tesouros do Livro Básico.':'Explore, registre as saídas no mapa, escolha uma delas e verifique a próxima sala pela macro correspondente.'}</p>`);
}
async function nextRoom(){
 const input=await ask('SOLO — verificar próxima sala',field('Tamanho/CD',select('size',{'6':'Micro — CD6 / d6','8':'Pequena — CD8 / d8','10':'Média — CD10 / d10','12':'Grande — CD12 / d12'},'8'))+field('Número de salas exploradas',num('rooms',1,0,10000))+check('gigantic','Gigantesca: não somar número de salas exploradas'));if(!input)return;
 const cd=integer(input.size,6,12);if(![6,8,10,12].includes(cd))throw Error('Tamanho inválido.');
 const rolls=[await new Roll('1d20').evaluate(),await new Roll('1d20').evaluate()],result=classify(rolls.map(r=>r.total),0,cd);
 let text='Próxima sala comum.';
 if(result.key==='decisive'){
  const count=input.gigantic?0:integer(input.rooms,0,10000),roll=await new Roll(`1d${cd}+${count}`).evaluate();rolls.push(roll);
  text=roll.total>=cd?'A próxima sala é a Sala Final. Gere descritor, tipo e Conteúdo da Sala Final.':'O dado de extensão não alcançou a CD: próxima sala comum.';
 }else if(result.key==='failure')text='Próxima sala comum com armadilha ou inimigo hostil. Escolha um perigo apropriado ou consulte Conteúdo da Sala, Armadilhas ou Yōkai.';
 await post('Próxima sala',`<p>CD${cd}: <strong>${result.label}</strong>.</p><p>${esc(text)}</p>`,rolls);
}
async function panel(){
 const choices={move:'Movimento geral',reroll:'Rerrolar com Virtude',day:'Novo dia',calendar:'Calendário Sombrio',distance:'Duração da viagem',rest:'Descansar / acampar',flee:'Fugir',search:'Procurar',meditate:'Meditar',sensei:'Treinamento',npc:'Gerar PNJ',creed:'Gerar organização',duelist:'Gerar duelista',structure:'Construção',settlement:'Assentamento',senses:'Pistas sensoriais',room:'Gerar sala', 'next-room':'Próxima sala',yesno:'Sim/Não',oracle:'Escolher qualquer tabela'};
 const input=await ask('SOLO — Contos Sem Mestre',field('Procedimento',select('action',choices,'move'))+'<p>Macros de consulta não alteram a ficha. A rerrolagem com Virtude consome 1 Virtude. Inimigos só entram no mundo por importação manual.</p>');if(!input)return;
 if(input.action==='oracle'){
  const choice=await ask('SOLO — escolher oráculo',field('Tabela',select('key',Object.fromEntries(Object.entries(SOLO_TABLES).map(([k,v])=>[k,v.name])), 'motivation')));if(choice)return rollTable(choice.key);
 }else return run(input.action==='yesno'?'yes-no':input.action);
}
export async function run(action){
 try{
  if(action==='panel')return await panel();if(action==='reroll')return await rerollVirtue();if(presets[action])return await rollMove(action);
  if(action==='calendar')return await calendarPrompt();if(action==='distance')return await distance();if(action==='day')return await day();if(action==='room')return await room();if(action==='next-room')return await nextRoom();
  if(action==='structure')return await bundle('Construção',['structure-material','structure-size','structure-shape']);
  if(action==='settlement')return await bundle('Assentamento',['settlement','population']);
  if(action==='npc')return await bundle('PNJ',['base:Nome','base:Sobrenome','npc-disposition','npc-profession']);
  if(action==='creed')return await bundle('Organização',['creed-form','creed-theme','creed-focus']);
  if(action==='senses')return await bundle('Pistas sensoriais',['sound-quality','sound-type','odors']);
  if(action==='duelist'){await bundle('Duelista',['duelist-weapon','duelist-attitude']);await die('1d4','Armadura do duelista');return await die('1d12','PV do duelista');}
  if(SOLO_TABLES[action])return await rollTable(action);throw Error(`Procedimento desconhecido: ${action}`);
 }catch(error){console.error('RONIN | Solo',error);ui.notifications.error(error.message);}
}
Hooks.once('ready',()=>{if(game.system.id!=='ronin')return;const mod=game.modules.get(M);mod.api??={};mod.api.solo={run,rollTable,rollMove,rerollVirtue};});
