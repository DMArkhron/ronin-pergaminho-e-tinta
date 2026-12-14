const {Dialog} = foundry.appv1.api;
import {bindPortrait} from "./portrait.mjs";
import {parseEnemyLayout} from "./enemy-layout.mjs";
const MODULE="ronin-pergaminho-e-tinta";
const escape=text=>String(text??"").replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
Hooks.once("init",()=>{
 if(game.system.id!=="ronin"||!globalThis.RONIN?.ActorSheet)return;
 class PergaminhoEnemySheet extends RONIN.ActorSheet {
  constructor(actor,options={}){super(actor,{width:860,height:780,...options});}
  static get defaultOptions(){return foundry.utils.mergeObject(super.defaultOptions,{classes:["ronin","sheet","actor","rp-enemy"],tabs:[{navSelector:".re-tabs",contentSelector:".re-body",initial:"combat"}],scrollY:[".re-body"],resizable:true});}
  get template(){return `modules/${MODULE}/templates/enemy.html`;}
  get canEdit(){return this.actor.isOwner&&this.options.editable!==false;}
  async getData(options){
   const data=await super.getData(options);data.editable=this.canEdit;data.layout=parseEnemyLayout(this.actor);
   data.hpPercent=Math.max(0,Math.min(100,100*Number(data.system.hp.value)/Math.max(1,Number(data.system.hp.max))));
   data.icon=`modules/${MODULE}/assets/icons/inimigos/${(this.actor.getFlag(MODULE,"key")||'enemy-oni').replace(/^enemy-/,"")}.svg`;
   return data;
  }
  _fixScrollingLayout(){} _fixHonorSelection(){}
  activateListeners(html){
   super.activateListeners(html);
      bindPortrait(this, html);
   const bind=(selector,fn)=>html.find(selector).off("click").on("click.roninEnemy",async event=>{
    event.preventDefault();event.stopPropagation();if(!this.canEdit)return;
    try{await fn.call(this,event);}catch(error){console.error("RONIN ficha de inimigo",error);ui.notifications.error(`RONIN: ${error.message}`);}
   });
   bind(".re-roll",async event=>{
    const layout=parseEnemyLayout(this.actor),kind=event.currentTarget.dataset.kind,index=Number(event.currentTarget.dataset.index);
    const entry=(kind==="attack"?layout.attacks:layout.defenses)[index];if(!entry?.formula)return;
    const roll=await new Roll(entry.formula).evaluate();
    const visibility = typeof ChatMessage.applyMode === "function"
    ? {messageMode: game.settings.get("core", "messageMode")}
    : {rollMode: game.settings.get("core", "rollMode")};
   await roll.toMessage({speaker:ChatMessage.getSpeaker({actor:this.actor}),flags:{[MODULE]:{enemyRoll:{kind,name:entry.name}}},flavor:`${escape(this.actor.name)} — ${escape(entry.name)}${kind==="defense"?" (redução de dano)":""}`},visibility);
   });
   bind(".moral-button",()=>{
    if(this.actor.getFlag(MODULE,"moralImmune"))return ui.notifications.info("Esta criatura não faz testes de Moral.");
    return RONIN.MoralRoll.roll(this.actor);
   });
   bind(".re-chat",event=>this._sendCard(event.currentTarget.dataset.kind,event.currentTarget.dataset.index));
   bind(".re-edit",()=>this._editFields());
   html.find("img[data-fallback]").on("error",event=>{const img=event.currentTarget;if(img.src!==new URL(img.dataset.fallback,document.baseURI).href)img.src=img.dataset.fallback;});
   if(!this.canEdit)html.find("input,textarea,select,button").prop("disabled",true);
  }
  async _sendCard(kind,index){
   const layout=parseEnemyLayout(this.actor);let title=this.actor.name,text=layout.description;
   if(kind==="special"){const entry=layout.specials[Number(index)];if(!entry)return;title=entry.name;text=entry.text;}
   else if(kind==="attack"||kind==="defense"){const entry=(kind==="attack"?layout.attacks:layout.defenses)[Number(index)];if(!entry)return;title=entry.name;text=entry.text;}
   await ChatMessage.create({user:game.user.id,speaker:ChatMessage.getSpeaker({actor:this.actor}),content:`<article class="rp-enemy-chat"><h3>${escape(title)}</h3><p>${escape(text).replace(/\n/g,"<br>")}</p></article>`});
  }
  async _editFields(){
   const system=this.actor.system;
   const fields=[['attacks','Ataques'],['defenses','Defesas'],['special','Habilidades especiais'],['description','Descrição']];
   const content=`<form class="re-editor"><p>Separe ataques e defesas por ponto e vírgula. Use Nome (1d8) ou Nome (-1d4). Para habilidades, escreva Nome: descrição em uma nova linha.</p>${fields.map(([key,label])=>`<label>${label}<textarea name="${key}" rows="${key==='special'?8:3}" style="width:100%">${escape(system[key])}</textarea></label>`).join('')}</form>`;
   new Dialog({title:`Editar ${this.actor.name}`,content,buttons:{save:{label:"Salvar",callback:async html=>{
    const updates={};for(const [key]of fields)updates[`system.${key}`]=html.find(`[name="${key}"]`).val();
    await this.actor.update(updates);this.render(false);
   }},cancel:{label:"Cancelar"}},default:"save"},{width:600,height:700}).render(true);
  }
 }
 foundry.applications.apps.DocumentSheetConfig.registerSheet(Actor,MODULE,PergaminhoEnemySheet,{types:["enemy"],makeDefault:true,label:"Inimigos — Pergaminho & Tinta"});
  class PergaminhoEnemyMonochromeSheet extends PergaminhoEnemySheet {
    static get defaultOptions() {
      const options = super.defaultOptions;
      return foundry.utils.mergeObject(options, {classes: [...options.classes, "ronin-monochrome"]});
    }
  }
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Actor, "ronin-pergaminho-e-tinta", PergaminhoEnemyMonochromeSheet, {
    types: ["enemy"], makeDefault: false, label: "Inimigos — Pergaminho & Tinta — Preto e Branco"
  });
});
