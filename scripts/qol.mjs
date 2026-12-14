const {Dialog, FormApplication} = foundry.appv1.api;
import {parseEnemyLayout} from './enemy-layout.mjs';
const M='ronin-pergaminho-e-tinta';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const get=(o,p)=>p.split('.').reduce((v,k)=>v?.[k],o);
const busy=new Set();
const enabled=k=>game.settings.get(M,k);
const actorFor=()=>globalThis.canvas?.tokens?.controlled?.[0]?.actor??game.user.character;
const notice=e=>ui.notifications.warn(e.message??String(e));
function ask(title,content){return new Promise(resolve=>{let done=false;new Dialog({title,content:`<form class="rp-qol-form">${content}</form>`,buttons:{ok:{label:'Confirmar',callback:html=>{done=true;const root=html?.querySelector?html:html[0];resolve(Object.fromEntries(new FormData(root.querySelector('form'))));}},cancel:{label:'Cancelar',callback:()=>{done=true;resolve(null);}}},default:'cancel',close:()=>{if(!done)resolve(null);}},{width:470}).render(true);});}
function select(name,choices,value){return `<select name="${name}">${Object.entries(choices).map(([k,v])=>`<option value="${esc(k)}" ${k===String(value)?'selected':''}>${esc(v)}</option>`).join('')}</select>`;}
export function protections(actor){
 if(!actor)return [];
 const equipped=Array.from(actor.items??[]).filter(i=>i.type==='armor'&&i.system.equipped);
 if(equipped.length)return equipped.map(i=>({name:i.name,formula:String(i.system.protection||['0','1d2','1d4','1d6'][Number(i.system.currentCategory)]||'0')}));
 if(actor.type==='enemy'){
  const parsed=parseEnemyLayout(actor).defenses.filter(d=>d.formula||/^\d+$/.test(d.value));
  if(parsed.length)return parsed.map(d=>({name:d.name,formula:d.formula??d.value}));
  // Support simple numerical/dice defenses entered without parentheses.
  const raw=String(actor.system.defenses??'').trim().replace(/^-/,'');
  if(/^\d*d\d+(?:\s*[+-]\s*\d+)?$|^\d+$/.test(raw))return [{name:'Proteção',formula:raw}];
  if(raw&&!/^(nenhuma|nenhum|—|-|0)$/i.test(raw))throw Error('A defesa do alvo não possui fórmula numérica. Informe a proteção manualmente no ataque.');
  return [];
 }
 return Array.from(actor.items??[]).filter(i=>i.type==='armor'&&i.system.equipped).map(i=>({name:i.name,formula:String(i.system.protection??['0','1d2','1d4','1d6'][Number(i.system.currentCategory)]??'0')}));
}
export function defaultLimit(item){
 // Only recognize explicit usage limits, never infer resource costs from prose.
 if(item.type!=='feat')return null;
 const description=String(item.system.description??'').replace(/<[^>]*>/g,' ').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const variable=description.match(/utilizacoes por dia:\s*(rapidez|espirito)\s*\+\s*(\d+)/);
 if(variable)return {period:'day',max:`@abilities.${variable[1]==='rapidez'?'swiftness':'spirit'}.value + ${variable[2]}`};
 if(/uma vez por (encontro de combate|encontro|combate)/.test(description))return {period:'combat',max:'1'};
 if(/uma vez por sessao/.test(description))return {period:'session',max:'1'};
 if(/uma vez por dia/.test(description))return {period:'day',max:'1'};
 return null;
}
export async function evaluateAmount(formula,actor,{dice=true}={}){
 const value=String(formula??'0').trim();
 if(!/^[\d\s+dD\-*/().@a-zA-Z_]+$/.test(value)||(!dice&&/\d*d\d/i.test(value)))throw Error('Use um número ou uma fórmula válida. Limites de uso não aceitam dados.');
 const roll=new Roll(value,actor.getRollData?.()??actor.system);await roll.evaluate();
 if(!Number.isFinite(roll.total)||!Number.isInteger(roll.total))throw Error('O custo deve produzir um inteiro.');
 if(roll.total<0){if(!dice)return 0;throw Error('O custo não pode ser negativo.');}
 return roll.total;
}
function cycle(item,period){
 const resets=item.getFlag(M,'qolReset')??{};
 return period==='combat'&&game.combat?.started?`combat:${game.combat.id}:${resets.combat??0}`:`${period}:${resets[period]??0}`;
}
export async function prepareUse(item,actor){
 if(!actor?.isOwner||!item?.isOwner)throw Error('Você precisa ser proprietário da ficha e do item.');
 const config=item.getFlag(M,'qol')??{};
 const limit=config.limit===null?null:config.limit??defaultLimit(item);
 let state=null;
 if(enabled('abilityLimits')&&limit&&limit.period!=='none'){
  const maximum=await evaluateAmount(limit.max,actor,{dice:false}),key=cycle(item,limit.period),previous=item.getFlag(M,'qolUsage');
  const spent=previous?.key===key?Number(previous.spent??0):0;
  if(spent>=maximum)throw Error(`${item.name}: não há usos disponíveis (${spent}/${maximum}). Renove os usos quando começar um novo ${limit.period==='day'?'dia':limit.period==='session'?'sessão':'combate'}.`);
  state={key,spent:spent+1,max:maximum};
 }
 let cost=config.cost;
 if(!cost&&['consumable','ammo'].includes(item.type))cost={resource:item.type==='consumable'?'uses':'quantity',formula:'1'};
 const consume=item.type==='feat'?enabled('autoAbilityCosts'):enabled('autoConsumables');
 let debit=null;
 if(consume&&cost&&cost.resource!=='none'){
  const amount=await evaluateAmount(cost.formula,actor);
  const isItem=['uses','quantity'].includes(cost.resource),doc=isItem?item:actor;
  if(!['uses','quantity','hp','texts','virtues','ryo'].includes(cost.resource))throw Error('Recurso de custo inválido.');
  const path=isItem?(cost.resource==='uses'?'system.uses.value':'system.quantity'):`system.resources.${cost.resource}.value`;
  const before=Number(get(doc,path));
  if(!Number.isFinite(before))throw Error('O recurso escolhido não existe nesta ficha/item.');
  if(before<amount)throw Error(`${item.name}: recurso insuficiente (${before}, custo ${amount}).`);
  debit={doc,path,before,amount,after:before-amount};
 }
 return {debit,state};
}
export async function guardedUse(item,actor,action){
 const key=actor?.uuid??actor?.id;if(busy.has(key))return notice('Aguarde a utilização em andamento.');
 busy.add(key);let debit,oldState=item?.getFlag?.(M,'qolUsage'),changed=false,stateChanged=false;
 try{
  const prepared=await prepareUse(item,actor);debit=prepared.debit;
  oldState=item.getFlag(M,'qolUsage');
  if(debit){await debit.doc.update({[debit.path]:debit.after});changed=true;}
  if(prepared.state){await item.setFlag(M,'qolUsage',prepared.state);stateChanged=true;}
  await action();
  const summary=[debit?`Custo: ${debit.amount}; restante: ${debit.after}.`:'',prepared.state?`Usos: ${prepared.state.spent}/${prepared.state.max}.`:''].filter(Boolean).join(' ');
  if(summary)ui.notifications.info(`${item.name} — ${summary}`);
 }catch(error){
  // Restore only the debit made by this invocation when the action itself fails.
  if(changed&&Number(get(debit.doc,debit.path))===debit.after)await debit.doc.update({[debit.path]:debit.before});
  if(stateChanged&&oldState!==undefined)await item.setFlag(M,'qolUsage',oldState);
  else if(stateChanged&&item?.getFlag?.(M,'qolUsage'))await item.unsetFlag(M,'qolUsage');
  notice(error);
 }finally{busy.delete(key);}
}
export async function configureItem(item){
 if(!item.isOwner)return notice('Sem permissão para editar este item.');
 const c=item.getFlag(M,'qol')??{},limit=c.limit===null?{period:'none',max:'1'}:c.limit??defaultLimit(item)??{period:'none',max:'1'};
 const resources={none:'Sem custo',uses:'Usos do consumível',quantity:'Quantidade do item',hp:'PV (custo voluntário)',texts:'Usos de Textos',virtues:'Virtudes',ryo:'Ryo'};
 const result=await ask(`QOL — ${item.name}`,`<p>Custos são debitados ao usar. Limites contam ativações; os efeitos descritos continuam sob controle da mesa. Textos e munição de ataques já são consumidos pelo sistema.</p><label>Recurso ${select('resource',resources,c.cost?.resource??(item.type==='consumable'?'uses':item.type==='ammo'?'quantity':'none'))}</label><label>Custo por utilização <input name="formula" value="${esc(c.cost?.formula??'1')}"></label><label>Limite ${select('period',{none:'Sem limite',day:'Por dia de jogo',combat:'Por combate',session:'Por sessão'},limit.period)}</label><label>Máximo de usos <input name="max" value="${esc(limit.max)}"></label><p>Fórmulas de custo podem usar dados (ex.: 1d4). Máximo: número ou @abilities.spirit.value + 1. Renovação de dia/sessão é manual nas configurações do módulo.</p>`);
 if(!result)return;
 if(!resources[result.resource]||!['none','day','combat','session'].includes(result.period))throw Error('Configuração inválida.');
 // Custom costs apply to feats and use() items, not native text/weapon rolls.
 if(['weapon','text','armor','class'].includes(item.type)&&result.resource!=='none')throw Error('Custos personalizados estão disponíveis para habilidades e itens utilizáveis. Armas/Textos usam os custos nativos.');
 await evaluateAmount(result.max,item.parent,{dice:false});
 if(!/^[\d\s+dD\-*/().@a-zA-Z_]+$/.test(result.formula))throw Error('Fórmula de custo inválida.');
 await item.setFlag(M,'qol',{cost:{resource:result.resource,formula:result.formula},limit:result.period==='none'?null:{period:result.period,max:result.max}});
 await item.unsetFlag(M,'qolUsage');
}
export async function usageLabel(item,actor){
 if(!enabled('abilityLimits'))return null;
 const c=item.getFlag(M,'qol')??{},limit=c.limit===null?null:c.limit??defaultLimit(item);if(!limit||limit.period==='none')return null;
 try{const max=await evaluateAmount(limit.max,actor,{dice:false}),state=item.getFlag(M,'qolUsage'),spent=state?.key===cycle(item,limit.period)?Number(state.spent??0):0;return `${Math.max(0,max-spent)}/${max} usos — ${{day:'dia',combat:'combate',session:'sessão'}[limit.period]}`;}catch{return 'Confira o limite QOL';}
}
async function resetUses(){
 const actor=actorFor();if(!actor?.isOwner)return notice('Selecione um token de sua ficha, ou vincule um personagem ao usuário.');
 const result=await ask('Renovar usos de habilidades',`<p>Ficha: ${esc(actor.name)}. Use quando iniciar um novo dia, combate fora do rastreador ou sessão.</p><label>Período ${select('period',{day:'Dia',combat:'Combate',session:'Sessão'},'day')}</label>`);if(!result)return;
 if(!['day','combat','session'].includes(result.period))return;
 for(const item of actor.items){const reset=item.getFlag(M,'qolReset')??{};await item.setFlag(M,'qolReset',{...reset,[result.period]:Number(reset[result.period]??0)+1});}
 ui.notifications.info(`Usos renovados — ${actor.name}.`);
}
async function selectedItem(){const actor=actorFor();if(!actor?.isOwner)return notice('Selecione um token de sua ficha ou vincule um personagem ao usuário.');const choices=Object.fromEntries(Array.from(actor.items).filter(i=>['feat','consumable','gear','ammo'].includes(i.type)).map(i=>[i.id,i.name]));if(!Object.keys(choices).length)return notice('Nenhum item utilizável nesta ficha.');const r=await ask('Configurar custo de item/habilidade',`<label>Item ${select('item',choices,Object.keys(choices)[0])}</label>`);if(r)await configureItem(actor.items.get(r.item));}
export function attackTargets(attacker){
 const marked=Array.from(game.user.targets??[]).filter(t=>t.actor);
 if(marked.length)return marked;
 // Selecting an enemy token is also accepted when no token has been marked as a target.
 return Array.from(globalThis.canvas?.tokens?.controlled??[]).filter(t=>t.actor&&t.actor.uuid!==attacker?.uuid);
}
function patch(object,key,wrapper){const original=object?.[key];if(typeof original!=='function'||original.rpQol)return;const fn=wrapper(original);fn.rpQol=true;object[key]=fn;}
export function installQol(){
 if(game.system.id!=='ronin')return;
 patch(RONIN.AttackRoll,'_onRollAttack',original=>async function(html,weapon,abilityKey,abilityName,abilityAbbrev,actor){
  const key=actor?.uuid??actor?.id;if(busy.has(key))return notice('Aguarde o ataque em andamento.');busy.add(key);
  try{
   if(enabled('targetArmor')){
    const targets=attackTargets(actor);
    let target=targets[0];
    if(targets.length>1){const r=await ask('Escolher alvo do ataque',`<label>Alvo ${select('target',Object.fromEntries(targets.map(t=>[t.id,t.name])),target.id)}</label>`);if(!r)return;target=targets.find(t=>t.id===r.target);if(!target)return;}
    if(target){
     const options=protections(target.actor);let armor=options[0]??{formula:'0',name:'Sem proteção'};
     if(options.length>1){const r=await ask('Proteção do alvo',`<p>Selecione a proteção aplicável. Defesas alternativas não são somadas.</p>${select('armor',Object.fromEntries(options.map((v,i)=>[String(i),`${v.name} (${v.formula})`])),'0')}`);if(!r)return;armor=options[Number(r.armor)];if(!armor)return;}
     const form=(html?.querySelector?html:html[0]).querySelector('form');form.querySelector('[name="enemyArmor"]').value=armor.formula;
     ui.notifications.info(`${target.name}: ${armor.name} (${armor.formula}). Dano será calculado; PV devem ser alterados manualmente.`);
    }
   }
   return await original.call(this,html,weapon,abilityKey,abilityName,abilityAbbrev,actor);
  }catch(e){notice(e);}finally{busy.delete(key);}
 });
 patch(RONIN.FeatRoll,'roll',original=>async function(item,actor){return guardedUse(item,actor,()=>original.call(this,item,actor));});
 patch(RONIN.Item?.prototype,'use',original=>async function(...args){
  if(!['consumable','ammo','gear'].includes(this.type))return original.apply(this,args);
  if(!this.parent)return notice('Importe o item para uma ficha antes de utilizá-lo.');
  return guardedUse(this,this.parent,async()=>{
   const content=await foundry.applications.ux.TextEditor.enrichHTML(`<article class="ronin-item-card"><h3>${esc(this.name)}</h3>${this.system.description??''}</article>`,{async:true,secrets:false,rollData:this.parent.getRollData()});
   const data={speaker:ChatMessage.getSpeaker({actor:this.parent}),content};
   if (typeof ChatMessage.applyMode === "function") ChatMessage.applyMode(data);
   else ChatMessage.applyRollMode(data,game.settings.get('core','rollMode'));
   await ChatMessage.create(data);
  });
 });
 const mod=game.modules.get(M);mod.api={...mod.api,qol:{configureItem,resetUses,selectedItem}};
}
Hooks.once('init',()=>{
 for(const [key,name,hint,scope] of [
 ['targetArmor','QOL — Proteção do alvo','Usa a armadura/defesa numérica do alvo no cálculo do ataque. Não aplica dano nem altera o alvo.','world'],
 ['autoConsumables','QOL — Consumir itens','Desconta o custo configurado ou 1 uso/quantidade ao utilizar um consumível ou item. Munição de ataques e Textos continuam com o consumo nativo.','world'],
 ['autoAbilityCosts','QOL — Custos de habilidades','Desconta custos explicitamente configurados nas habilidades. Não inventa custos pela descrição.','world'],
 ['abilityLimits','QOL — Limites de habilidades','Conta utilizações por dia, combate ou sessão. Dia e sessão são renovados manualmente; cada combate iniciado possui seu próprio contador.','world'],
 ['interfaceTheme','Interface — Ícones Pergaminho & Tinta','Estiliza controles de ícones e botões de configurações com pergaminho e tinta. Preserva o fundo e o contraste dos textos das janelas. Preferência deste usuário.','client']])game.settings.register(M,key,{name,hint,scope,config:true,type:Boolean,default:true,onChange:key==='interfaceTheme'?applyTheme:undefined});
 class QolMenu extends FormApplication {render(){new Dialog({title:'QOL — Custos e usos',content:'<div class="rp-qol-menu"><p>Selecione um token ou vincule sua ficha ao usuário. Custos são configurados por item; renovar usos não recupera recursos gastos.</p></div>',buttons:{item:{label:'Configurar item/habilidade',callback:()=>selectedItem().catch(notice)},reset:{label:'Renovar usos',callback:()=>resetUses().catch(notice)},cancel:{label:'Fechar'}},default:'cancel'},{width:520}).render(true);return this;}}
 game.settings.registerMenu(M,'qolMenu',{name:'QOL — Custos e usos',label:'Configurar custos / renovar usos',hint:'Configura custos por item e renova limites no início de um dia ou sessão.',icon:'fas fa-sliders',type:QolMenu,restricted:false});
});
function applyTheme(value=enabled('interfaceTheme')){document.body.classList.toggle('rp-interface-theme',game.system.id==='ronin'&&value);}
Hooks.once('ready',()=>{installQol();applyTheme();});
Hooks.on('renderItemSheet',(app,html)=>{
 if(game.system.id!=='ronin'||!app.object?.isOwner||!app.object.parent||!['feat','consumable','gear','ammo'].includes(app.object.type))return;
 const root=html?.querySelector?html:html?.[0];const header=root?.closest('.window-app')?.querySelector('.window-header');if(!header||header.querySelector('.rp-qol-item-config'))return;
 const button=document.createElement('a');button.className='rp-qol-item-config header-button';button.textContent='QOL: custo/usos';button.addEventListener('click',e=>{e.preventDefault();configureItem(app.object).catch(notice);});header.insertBefore(button,header.querySelector('.close'));
});

// Show automatic protection in the attack form before the player confirms the roll.
Hooks.on('renderDialog',(app,html)=>{
 if(game.system.id!=='ronin'||!enabled('targetArmor'))return;
 const root=html?.querySelector?html:html?.[0];
 const form=root?.querySelector('form');
 if(!form?.querySelector('[name="damageFormula"]')||!form.querySelector('[name="abilityValue"]'))return;
 const field=form.querySelector('[name="enemyArmor"]');if(!field)return;
 const marked=Array.from(game.user.targets??[]).filter(t=>t.actor);
 const selected=Array.from(globalThis.canvas?.tokens?.controlled??[]).filter(t=>t.actor?.type==='enemy');
 const targets=marked.length?marked:selected;if(targets.length!==1)return;
 try{
  const options=protections(targets[0].actor);if(options.length>1)return;
  const armor=options[0]??{name:'Sem proteção',formula:'0'};field.value=armor.formula;
  let hint=form.querySelector('.rp-target-armor-hint');
  if(!hint){hint=document.createElement('p');hint.className='rp-target-armor-hint';field.closest('.form-group')?.after(hint);}
  hint.textContent=`Alvo: ${targets[0].name} — ${armor.name} (${armor.formula}). A redução será rolada ao acertar; desconte os PV manualmente.`;
 }catch(error){notice(error);}
});
