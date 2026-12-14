const {Dialog} = foundry.appv1.api;
const MODULE = "ronin-pergaminho-e-tinta";
const escape = value => String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function choose(items, title) {
  if (!items.length) { ui.notifications.warn(`Nenhuma opção disponível: ${title}.`); return null; }
  if (items.length === 1) return items[0];
  return new Promise(resolve => new Dialog({title, content:`<form><label>Escolha <select name="selection">${items.map(item => `<option value="${escape(item.id)}">${escape(item.name)}</option>`).join("")}</select></label></form>`, buttons: {
    confirm: {label:"Selecionar", callback:html => resolve(items.find(item => item.id === html.find('[name="selection"]').val()))},
    cancel: {label:"Cancelar", callback:() => resolve(null)}
  }, close:() => resolve(null), default:"confirm"}).render(true));
}
export async function run(action, suppliedActor) {
  let actor = suppliedActor;
  if (!actor) {
    const actors = [...new Map(canvas.tokens.controlled.filter(token => token.actor).map(token => [token.actor.id,token.actor])).values()];
    actor = actors.length ? await choose(actors,"Personagem") : game.user.character;
  }
  if (!actor || actor.type !== "character") return ui.notifications.warn("Selecione um personagem RONIN ou atribua um personagem ao usuário.");
  if (!actor.isOwner) return ui.notifications.warn("Você precisa controlar esse personagem para executar a ação.");
  if (["vigor","swiftness","spirit","resilience"].includes(action)) return actor.rollAbility(action);
  if (["feat","text","consumable"].includes(action)) {
    const item = await choose(actor.items.filter(item => item.type === action), {feat:"Habilidade",text:"Texto",consumable:"Consumível"}[action]);
    if (!item) return;
    if (action === "consumable") return item.use();
    return RONIN[action === "feat" ? "FeatRoll" : "TextRoll"].roll(item,actor);
  }
  if (action === "attack") {
    const weapon = await choose(actor.items.filter(item => item.type === "weapon" && item.system.equipped), "Arma equipada");
    return weapon && RONIN.AttackRoll.roll(weapon,actor);
  }
  if (action === "rest") return new RONIN.ActorSheet(actor)._onRestButtonClick({preventDefault(){}});
  if (action === "meditation") return new Dialog({title:"Meditação", content:"<p>Você compôs um haiku para esta meditação?</p>", buttons:{
    withHaiku:{label:"Com haiku",callback:()=>RONIN.MeditationRoll.roll(actor,true)},
    withoutHaiku:{label:"Sem haiku",callback:()=>RONIN.MeditationRoll.roll(actor,false)}
  }}).render(true);
  const rolls = {defend:"DefenseRoll",parry:"ParryRoll",improve:"GetBetterRoll",broken:"BrokenRoll",seppuku:"SeppukuRoll"};
  if (!rolls[action]) throw new Error(`Ação desconhecida: ${action}`);
  return RONIN[rolls[action]].roll(actor);
}
export async function importMacros() {
  if (!game.user.isGM) return;
  const pack = game.packs.get(`${MODULE}.macros`);
  const docs = await pack.getDocuments();
  const existing = new Set(game.macros.map(macro => macro.getFlag(MODULE,"key")));
  const missing = docs.filter(doc => !existing.has(doc.getFlag(MODULE,"key")) && !game.macros.some(macro => macro.name === doc.name));
  if (!missing.length) return {created:0};
  let folder = game.folders.find(folder => folder.type === "Macro" && folder.getFlag(MODULE,"root"));
  if (!folder) folder = await Folder.create({name:"RONIN — Ações",type:"Macro",flags:{[MODULE]:{root:true}}});
  const data = missing.map(doc => {const source=doc.toObject();delete source._id;delete source._stats;source.folder=folder.id;source.ownership={default:CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER};return source;});
  await Macro.createDocuments(data);
  ui.notifications.info(`RONIN: ${data.length} macros adicionados à pasta RONIN — Ações.`);
  return {created:data.length};
}
