const {Dialog} = foundry.appv1.api;
import {attributeModifier,rollTotal} from './character-generator.mjs';
const attributes=[['vigor','Vigor'],['swiftness','Rapidez'],['spirit','Espírito'],['resilience','Resiliência']];
const resources=[['hp','PV'],['honor','Honra'],['virtues','Virtudes'],['ryo','Ryo'],['texts','Textos']];
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function resourceFormulas(stats={},attrs={},honorAdjustment=0){
  const die=(v,f)=>String(v??'').match(/\d*d\d+/)?.[0]??f;
  const formula=(v,f)=>String(v??f).match(/\d*d\d+(?:\s*\*\s*\d+)?/)?.[0]??String(Number.isNaN(parseInt(v))?f:parseInt(v));
  const signed=n=>Number(n)>=0?`+ ${Number(n)}`:`− ${Math.abs(Number(n))}`;
  return {hp:`${die(stats.hp,'1d6')} ${signed(attrs.resilience??0)}`,honor:`3d6 ${signed(parseInt(stats.honor)||0)} ${signed(honorAdjustment)}`,virtues:die(stats.virtues,formula(stats.virtues,'1')),ryo:formula(stats.ryo,'2d6'),texts:`1d4 ${signed(attrs.spirit??0)}`};
}
export function setupWizard(root,getClass,catalog,getAbility){
  const q=s=>root.querySelector(s); let rolls=null,shop=[],locked=false,shopReady=false,step=0;
  const mode=()=>q('[name="attributeMode"]').value;
  const alignment=()=>q('[name="alignment"]:checked')?.value==='honored'?1:q('[name="alignment"]:checked')?.value==='dishonored'?-1:0;
  const notify=fn=>async event=>{event.preventDefault();if(locked)return;const button=event.currentTarget;locked=true;button.disabled=true;try{await fn();}catch(e){ui.notifications.warn(e.message);}finally{button.disabled=false;locked=false;refresh();}};
  const integer=(input,label,min=-999)=>{if(!input||input.value.trim()==='')throw new Error(`Preencha ${label}.`);const n=Number(input.value);if(!Number.isInteger(n)||n<min||n>99999)throw new Error(`Valor inválido: ${label}.`);return n;};
  function readAttributes(){
    const cls=getClass();if(!cls)throw new Error('Escolha uma classe.');const out={},used=new Set();
    for(const [key,label] of attributes){
      if(mode()==='manual'){out[key]=integer(q(`[name="attr-${key}"]`),label,-3);if(out[key]>6)throw new Error(`Modificador inválido: ${label}.`);}
      else {if(!rolls)throw new Error('Role os atributos antes de continuar.');const index=mode()==='free'?integer(q(`[name="assign-${key}"]`),label,0):attributes.findIndex(a=>a[0]===key);if(index>3||used.has(index))throw new Error('Distribua cada resultado apenas uma vez.');used.add(index);out[key]=attributeModifier(rolls[index]+(parseInt(cls.system.baseStats?.[key])||0)+alignment());}
    }return out;
  }
  function preview(){
    const cls=getClass(),signed=n=>n>=0?`+${n}`:String(n);
    for(const [key] of attributes){
      const badge=q(`[data-class-adjustment="${key}"]`);if(!badge)continue;
      const adjustment=parseInt(cls?.system.baseStats?.[key])||0;
      badge.textContent=cls?`Classe: ${signed(adjustment)}`:'Classe: —';
      badge.title=cls?`${cls.name}: ${signed(adjustment)} na rolagem de 3d6`:'Escolha uma classe';
      const detail=q(`[data-attribute-detail="${key}"]`);
      if(mode()==='manual')detail.textContent='Valor final manual; considere os ajustes ao preencher.';
      else {const index=mode()==='free'?Number(q(`[name="assign-${key}"]`)?.value):attributes.findIndex(a=>a[0]===key);const raw=rolls?.[index];detail.textContent=raw===undefined?`Honra inicial: ${signed(alignment())}`:`${raw} (dados) ${signed(adjustment)} (classe) ${signed(alignment())} (honra) = ${raw+adjustment+alignment()}`;}
    }
    try{const out=readAttributes();q('.rg-attribute-status').textContent=attributes.map(([k,l])=>`${l}: ${out[k]>=0?'+':''}${out[k]}`).join(' · ');}catch(e){q('.rg-attribute-status').textContent=e.message;}}
  function drawAttributes(){q('.rg-attribute-fields').innerHTML=attributes.map(([k,l],i)=>`<label class="rg-field"><span class="rg-attribute-label">${l}<small class="rg-class-adjustment" data-class-adjustment="${k}"></small></span>${mode()==='manual'?`<input type="number" name="attr-${k}" min="-3" max="6" value="0">`:mode()==='free'?`<select name="assign-${k}">${[0,1,2,3].map(n=>`<option value="${n}" ${n===i?'selected':''}>Resultado ${n+1}: ${rolls?.[n]??'—'}</option>`).join('')}</select>`:`<output>${rolls?.[i]??'—'}</output>`}<small class="rg-attribute-detail" data-attribute-detail="${k}"></small></label>`).join('');preview();}
  q('.rg-resource-fields').innerHTML=resources.map(([k,l])=>`<label class="rg-field">${l}<input type="number" name="resource-${k}" min="${k==='hp'?1:0}" placeholder="Valor final"><small class="rg-resource-formula" data-resource-formula="${k}"></small></label>`).join('');
  q('[name="attributeMode"]').addEventListener('change',drawAttributes);drawAttributes();
  q('[data-action="roll-attributes"]').addEventListener('click',notify(async()=>{if(!getClass())throw new Error('Escolha uma classe primeiro.');if(mode()==='manual')q('[name="attributeMode"]').value='rolled';rolls=await Promise.all(attributes.map(()=>rollTotal('3d6')));drawAttributes();invalidate();}));
  const invalidate=()=>{q('.rg-resource-status').textContent='Atributos ou classe alterados: revise ou role novamente os recursos.';resources.forEach(([k])=>q(`[name="resource-${k}"]`).value='');balance();};
  root.addEventListener('change',event=>{if(event.target.matches('[name="selectedClass"],[name="alignment"],[name^="assign-"],[name^="attr-"],[name="attributeMode"]')){preview();invalidate();}balance();});
  q('[data-action="roll-resources"]').addEventListener('click',notify(async()=>{
    const attrs=readAttributes(),formulas=resourceFormulas(getClass().system.baseStats,attrs,alignment());
    const values={};for(const [key] of resources)values[key]=await rollTotal(formulas[key].replace(/−/g,'-'));
    values.hp=Math.max(1,values.hp);values.texts=Math.max(0,values.texts);
    resources.forEach(([k])=>q(`[name="resource-${k}"]`).value=values[k]);q('.rg-resource-status').textContent=`Recursos de ${getClass().name}. Você pode ajustar os valores antes de criar.`;balance();
  }));
  function purchases(){if(q('[name="equipmentChoice"]:checked')?.value!=='buy')return [];if(!shopReady)throw new Error('Aguarde os equipamentos carregarem.');return shop.flatMap((doc,i)=>{const quantity=integer(q(`[name="purchase-${i}"]`),doc.name,0);if(quantity>99)throw new Error('Quantidade máxima por item: 99.');return quantity?[{doc,quantity}]:[];});}
  function balance(){try{const money=Number(q('[name="resource-ryo"]').value||0),cost=purchases().reduce((sum,p)=>sum+Number(p.doc.system.price)*p.quantity,0);q('.rg-balance').textContent=`Ryo disponível: ${money} · Compras: ${cost} · Saldo: ${money-cost}`;q('.rg-shop').classList.toggle('disabled',q('[name="equipmentChoice"]:checked')?.value!=='buy');}catch(e){q('.rg-balance').textContent=e.message;}}
  root.addEventListener('input',event=>{if(event.target.matches('[name^="purchase-"],[name="resource-ryo"]'))balance();});
  (async()=>{const seen=new Set();for(const pack of game.packs){if(!pack.collection.startsWith('ronin-pergaminho-e-tinta.')||pack.visible===false||(pack.documentName??pack.metadata.type)!=='Item')continue;for(const doc of await pack.getDocuments()){const price=doc.system.price;if(!['weapon','armor','gear','ammo','consumable'].includes(doc.type)||price===null||price===''||!Number.isFinite(Number(price))||Number(price)<0||seen.has(doc.name))continue;seen.add(doc.name);shop.push(doc);}}shopReady=true;shop.sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));q('.rg-shop').innerHTML=shop.map((doc,i)=>`<div class="rg-shop-row"><button type="button" class="rg-item-preview" data-item-preview="${i}" aria-label="Ver descrição de ${escape(doc.name)}"><img src="${escape(doc.img)}" alt=""><span>${escape(doc.name)}</span></button><span>${Number(doc.system.price)} Ryo</span><input aria-label="Quantidade de ${escape(doc.name)}" type="number" min="0" max="99" name="purchase-${i}" value="0"></div>`).join('')||'<p>Nenhum equipamento com preço definido.</p>';balance();})().catch(e=>{q('.rg-shop').textContent='Não foi possível carregar os equipamentos.';console.error(e);});
  q('.rg-shop').addEventListener('click',async event=>{
    const button=event.target.closest('[data-item-preview]');if(!button)return;
    event.preventDefault();event.stopPropagation();
    const doc=shop[Number(button.dataset.itemPreview)];if(!doc)return;
    button.disabled=true;
    try{
      const description=await foundry.applications.ux.TextEditor.enrichHTML(doc.system.description||'<p>Este equipamento não possui descrição cadastrada.</p>',{async:true,secrets:false,relativeTo:doc});
      new Dialog({title:doc.name,content:`<article class="rg-equipment-detail"><header><img src="${escape(doc.img)}" alt=""><div><h2>${escape(doc.name)}</h2><p>${Number(doc.system.price)} Ryo</p></div></header><div class="rg-equipment-description">${description}</div></article>`,buttons:{}},{width:520,height:'auto',resizable:true,classes:['ronin','rg-generator','rg-item-dialog']}).render(true);
    }catch(error){console.error('RONIN | Descrição do equipamento',error);ui.notifications.warn('Não foi possível abrir a descrição deste item.');}
    finally{button.disabled=false;}
  });
  q('[data-action="roll-name"]').addEventListener('click',notify(async()=>{const draw=async(key,names)=>{for(const name of [game.i18n.localize(`RONIN.CharacterGenerator.${key}`),...names]){const table=await catalog.find(name,'RollTable');if(table){const result=(await table.roll()).results?.[0];return String(result?.description??result?.text??'').replace(/<[^>]*>/g,'').trim();}}return '';};const first=await draw('NameTable',['Nome','Name']),last=await draw('LastNameTable',['Sobrenome','Last Name']),nick=await draw('NicknameTable',['Apelido','Alcunha','Nickname']);q('[name="personalName"]').value=[first,last].filter(Boolean).join(' ');q('[name="personalNickname"]').value=nick;if(!first&&!last)throw new Error('Tabela de nomes indisponível. Preencha o nome manualmente.');}));
  const stages=['class','attributes','resources','equipment','personal'];
  const back=q('[data-action="previous-step"]'),next=q('[data-action="next-step"]'),create=q('[data-button="create"]');
  function validate(index){
    if(locked)throw new Error('Aguarde a rolagem terminar.');
    if(!getClass()||!getAbility())throw new Error('Escolha uma classe e uma habilidade antes de avançar.');
    if(index>=1)readAttributes();
    if(index>=2)resources.forEach(([k,l])=>integer(q(`[name="resource-${k}"]`),l,k==='hp'?1:0));
    if(index>=3){if(!q('[name="equipmentChoice"]:checked'))throw new Error('Escolha se deseja comprar equipamentos agora.');const cost=purchases().reduce((sum,p)=>sum+Number(p.doc.system.price)*p.quantity,0);if(cost>Number(q('[name="resource-ryo"]').value))throw new Error('Ryo insuficiente para as compras.');}
    if(index>=4&&!q('[name="personalName"]').value.trim())throw new Error('Preencha ou gere o nome do personagem.');
  }
  function refresh(){
    const cls=getClass();let attrs={};try{attrs=readAttributes();}catch{}
    const formulas=resourceFormulas(cls?.system.baseStats,attrs,alignment());
    for(const [key] of resources){const element=q(`[data-resource-formula="${key}"]`);element.textContent=cls?`Rolagem: ${formulas[key]}${key==='hp'?' · mínimo 1':key==='texts'?' · mínimo 0':''}`:'Escolha uma classe para ver os dados.';}

    root.querySelectorAll('[data-pane]').forEach(p=>p.hidden=p.dataset.pane!==stages[step]);
    back.hidden=step===0;next.hidden=step===4;
    let valid=true;try{validate(step);}catch(e){valid=false;}
    next.disabled=!valid;next.textContent=`Próxima etapa: ${['Classe','Atributos','Recursos','Equipamentos','Informações pessoais'][Math.min(step+1,4)]}`;
    if(create){create.hidden=step!==4;create.disabled=step!==4||!valid;}
    q('.rg-step-status').textContent=`Etapa ${step+1} de 5`;
  }
  back.addEventListener('click',()=>{if(step>0){step--;refresh();}});
  next.addEventListener('click',()=>{try{validate(step);if(step<4)step++;refresh();}catch(e){ui.notifications.warn(e.message);}});
  root.addEventListener('change',refresh);root.addEventListener('input',refresh);refresh();
  return {refresh,read(){if(step!==4)throw new Error('Conclua as cinco etapas antes de criar.');validate(4);if(locked)throw new Error('Aguarde a rolagem terminar.');const attrs=readAttributes(),res={};resources.forEach(([k,l])=>res[k]=integer(q(`[name="resource-${k}"]`),l,k==='hp'?1:0));const bought=purchases();if(bought.reduce((sum,p)=>sum+Number(p.doc.system.price)*p.quantity,0)>res.ryo)throw new Error('Ryo insuficiente para as compras.');const name=q('[name="personalName"]').value.trim();if(!name)throw new Error('Preencha ou gere o nome em Informações pessoais.');return {values:{attributes:attrs,resources:res},purchases:bought,personal:{name,nickname:q('[name="personalNickname"]').value.trim()}};}};
}
