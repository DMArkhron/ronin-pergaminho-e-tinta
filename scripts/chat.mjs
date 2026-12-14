/** Presentation only: never changes a Roll, document, result or chat visibility. */
import {iconFor} from './icons.mjs';
const M='ronin-pergaminho-e-tinta';
const text=node=>node?.textContent?.replace(/\s+/g,' ').trim()??'';
function element(doc,tag,classes,label){const n=doc.createElement(tag);n.className=classes;if(label!==undefined)n.textContent=label;return n;}
export function decorateChat(message,html){
 if(game.system.id!=='ronin'||message.isContentVisible===false)return;
 const root=html?.querySelector?html:html?.[0];if(!root)return;
 const cards=[...root.querySelectorAll('.ronin-chat-card,.ronin-item-card,.rs-solo-card,.rp-enemy-chat')];
 const enemy=message.getFlag?.(M,'enemyRoll');
 if(enemy){const content=root.querySelector('.message-content');if(content&&!cards.length)cards.push(content);}
 // Native dice rolls (including /roll) use no RONIN-specific card wrapper.
 // Style the existing DOM only: keep totals, tooltips and click listeners intact.
 if(!cards.length){
  const rolls=[...root.querySelectorAll('.dice-roll')];
  if(!rolls.length)return;
  root.classList.add('rp-chat-message','rp-chat-simple-roll');
  const actor=globalThis.ChatMessage?.getSpeakerActor?.(message.speaker);
  if(actor?.testUserPermission?.(game.user,'OBSERVER')&&String(actor.getFlag?.('core','sheetClass')??'').includes('Monochrome'))root.classList.add('rp-chat-monochrome');
  for(const roll of rolls)roll.classList.add('rp-native-roll');
  return;
 }
 root.classList.add('rp-chat-message');
 for(const card of cards){
  if(card.classList.contains('rp-chat-card'))continue;
  card.classList.add('rp-chat-card');
  const doc=card.ownerDocument;
  const actor=globalThis.ChatMessage?.getSpeakerActor?.(message.speaker);
  // Sheet metadata is visible only to users who may consult that actor.
  const readable=actor?.testUserPermission?.(game.user,'OBSERVER');
  if(readable&&String(actor.getFlag?.('core','sheetClass')??'').includes('Monochrome'))root.classList.add('rp-chat-monochrome');
  const header=card.querySelector('.card-header');
  if(header){
   const label=card.matches('.attack-roll-card')?'Ataque':card.matches('.defense-roll-card')?'Defesa':card.matches('.parry-roll-card')?'Aparar':card.matches('.ability-roll-card')?'Teste de atributo':card.matches('.text-use-card')?'Texto':card.matches('.feat-use-card')?'Habilidade':'Rōnin';
   header.prepend(element(doc,'span','rp-chat-eyebrow',label));
   if(readable&&card.matches('.attack-roll-card')){
    const title=text(header.querySelector('h3'));
    const item=Array.from(actor.items??[]).find(i=>i.type==='weapon'&&i.name===title);
    if(item){
     const image=element(doc,'img','rp-chat-icon');image.src=iconFor(item.toObject());image.alt='';header.prepend(image);
     const tags=element(doc,'div','rp-chat-tags');
     for(const tag of [item.system.weaponType==='ranged'?'À distância':'Corpo a corpo',item.system.hand==='two'?'Duas mãos':'Uma mão'])tags.append(element(doc,'span','',tag));
     header.append(tags);
    }
   }
  }
  // Reorganize existing nodes, preserving any system/module event listeners.
  const body=card.querySelector('.card-roll-result') ?? (card.matches('.text-use-card') ? card.querySelector('.card-content') : null);
  const formula=body?.querySelector('.roll-formula');
  const calc=body?.querySelector(':scope > .roll-calculation');
  const outcome=body?.querySelector(':scope > .roll-outcome');
  if(calc&&outcome){const strip=element(doc,'div','rp-chat-test');body.insertBefore(strip,calc);strip.append(calc,outcome);}
  if(formula)formula.classList.add('rp-chat-formula');
  for(const damage of card.querySelectorAll('.damage-section')){
   const grid=element(doc,'div','rp-chat-damage-grid');
   const blocks=[...damage.children].filter(n=>!n.matches('.final-damage'));
   if(blocks.length){damage.prepend(grid);grid.append(...blocks);}
  }
  for(const final of card.querySelectorAll('.final-damage h4')){
   const match=text(final).match(/^(.*?):\s*(-?\d+(?:[.,]\d+)?)$/);
   if(match){final.replaceChildren(element(doc,'span','rp-chat-damage-label',match[1]),element(doc,'strong','rp-chat-damage-value',match[2]));}
  }
  // An optional disclosure shows the original calculation, without replacing it.
  if(calc){
   const original=text(calc),match=original.match(/=\s*(-?\d+)(?:\s+vs\s+DR\s+\d+)?\s*$/i);
   if(match){
    const total=element(doc,'strong','rp-chat-total',match[1]);
    const dr=original.match(/vs\s+DR\s+(\d+)/i);
    if(dr)outcome?.append(element(doc,'span','rp-chat-eyebrow',`DR ${dr[1]}`));
    const detail=element(doc,'details','rp-chat-calculation');
    detail.append(element(doc,'summary','','Cálculo'),element(doc,'span','',original));
    calc.replaceChildren(element(doc,'span','rp-chat-eyebrow','Resultado'),total,detail);
   }
  }
  if(enemy){card.classList.add('rp-chat-enemy-roll');const h=element(doc,'header','rp-chat-enemy-header');h.append(element(doc,'span','rp-chat-eyebrow',enemy.kind==='defense'?'Proteção':'Ataque de inimigo'),element(doc,'h3','',enemy.name));card.prepend(h);}
 }
}
Hooks.on('renderChatMessageHTML',decorateChat);
