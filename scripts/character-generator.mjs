const {Dialog} = foundry.appv1.api;
const {renderTemplate} = foundry.applications.handlebars;
import {setupWizard} from "./generator-wizard.mjs";
/** Module-owned generator using the RONIN 1.3.1 generation formulas. */
const MODULE = "ronin-pergaminho-e-tinta";
const rootOf = html => html?.querySelector ? html : html?.[0];
const plain = value => String(value ?? "").replace(/<[^>]*>/g, "").trim();
const normalized = value => plain(value).normalize("NFC").toLocaleLowerCase();
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const array = collection => Array.from(collection ?? []);
export const attributeModifier = n => n <= 4 ? -3 : n <= 6 ? -2 : n <= 8 ? -1 : n <= 12 ? 0 : n <= 14 ? 1 : n <= 16 ? 2 : 3;
export function parseReferences(text) {
  const direct = [], tables = [];
  for (const part of String(text ?? "").split(",").map(s => s.trim()).filter(Boolean)) {
    const match = part.match(/^\[(.+)\]$/);
    (match ? tables : direct).push(match ? match[1] : part);
  }
  return {direct, tables};
}
export function parseStartingItems(text) {
  return String(text ?? "").split(",").map(s => s.trim()).filter(Boolean).map(part => {
    const match = part.match(/^(\d+d\d+(?:\s*\*\s*\d+)?|\d+)\s+(.+)$/i);
    const quantity = match ? match[1].replace(/\s/g, "") : "1";
    const name = match ? match[2] : part;
    const table = name.match(/^\[(.+)\]$/);
    return {quantity, name: table ? table[1] : name, table: Boolean(table)};
  });
}
export class GeneratorCatalog {
  constructor() { this.cache = new Map(); }
  async find(name, documentType, itemType = null) {
    const key = `${documentType}:${itemType}:${normalized(name)}`;
    if (this.cache.has(key)) return this.cache.get(key);
    // Prefer this module's authored documents, avoiding duplicate world imports.
    const packs = array(game.packs).filter(p => (p.documentName ?? p.metadata.type) === documentType && p.visible !== false)
      .sort((a,b) => Number(b.collection.startsWith(`${MODULE}.`)) - Number(a.collection.startsWith(`${MODULE}.`)));
    for (const pack of packs) {
      const index = await pack.getIndex();
      const entry = index.find(i => normalized(i.name) === normalized(name) && (!itemType || i.type === itemType));
      if (entry) { const doc = await pack.getDocument(entry._id); this.cache.set(key, doc); return doc; }
    }
    const world = documentType === "Item" ? game.items : game.tables;
    const doc = world.find(i => normalized(i.name) === normalized(name) && (!itemType || i.type === itemType));
    if (doc) this.cache.set(key, doc);
    return doc ?? null;
  }
  async classes() {
    const classes = new Map();
    const add = doc => {if (!classes.has(normalized(doc.name))) classes.set(normalized(doc.name),doc);};
    const packs = array(game.packs).filter(p => (p.documentName ?? p.metadata.type) === "Item" && p.visible !== false)
      .sort((a,b) => Number(b.collection.startsWith(`${MODULE}.`)) - Number(a.collection.startsWith(`${MODULE}.`)));
    for (const pack of packs) {
      const index = await pack.getIndex();
      for (const entry of index.filter(i => i.type === "class")) add(await pack.getDocument(entry._id));
    }
    game.items.filter(i => i.type === "class").forEach(add);
    return [...classes.values()].sort((a,b) => a.name.localeCompare(b.name,"pt-BR"));
  }
}
export async function resolveResult(result, catalog, itemType = null) {
  if (result.documentUuid) {
    const doc = await fromUuid(result.documentUuid);
    if (doc?.documentName === "Item" && (!itemType || doc.type === itemType)) return doc;
  } else if (!("documentUuid" in result) && result.documentCollection && result.documentId) {
    const collection = result.documentCollection;
    const doc = collection === "Item" ? game.items.get(result.documentId)
      : await game.packs.get(collection.replace(/^Compendium\./,""))?.getDocument(result.documentId);
    if (doc && (!itemType || doc.type === itemType)) return doc;
  }
  const labels = [result.description ?? result.text, result.name];
  for (const label of new Set(labels.map(plain).filter(Boolean))) {
    const item = await catalog.find(label, "Item", itemType);
    if (item) return item;
  }
  return null;
}
export async function classAbilities(classItem, catalog) {
  const refs = parseReferences(classItem.system.featsTable), options = new Map(), tables = [];
  const add = doc => {if (doc) options.set(doc.uuid ?? doc.id,doc);};
  for (const name of refs.direct) add(await catalog.find(name,"Item","feat"));
  for (const name of refs.tables) {
    const table = await catalog.find(name,"RollTable");
    if (!table) throw new Error(`Tabela de habilidades não encontrada: ${name}`);
    tables.push(table);
    for (const result of array(table.results)) {
      const doc = await resolveResult(result,catalog,"feat");
      if (!doc) throw new Error(`Habilidade não encontrada: ${plain(result.description ?? result.text)}`);
      add(doc);
    }
  }
  return {options:[...options.values()],tables};
}
export async function rollClassAbility(abilities,catalog) {
  if (!abilities.tables.length) throw new Error("Esta classe não possui uma tabela de habilidades.");
  // roll() is non-mutating: previews never exhaust a compendium or world table.
  const draw = await abilities.tables[0].roll();
  const doc = draw.results?.[0] && await resolveResult(draw.results[0],catalog,"feat");
  if (!doc || !abilities.options.some(i => (i.uuid ?? i.id) === (doc.uuid ?? doc.id))) throw new Error("A tabela não retornou uma habilidade válida desta classe.");
  return {doc,roll:draw.roll};
}
const optionalTables = [
  ["broken-bodies","BrokenBodies","Corpos Quebrados"],
  ["grim-chronicles","GrimChronicles","Crônicas Sombrias"],
  ["bad-habits","BadHabits","Maus Hábitos"],
  ["awful-afflictions","AwfulAfflictions","Aflições Terríveis"]
];
export async function rollTotal(formula) {const roll = await new Roll(String(formula)).evaluate();return roll.total;}
const dice = (formula,fallback) => String(formula ?? "").match(/\d*d\d+/)?.[0] ?? fallback;
export async function createCharacter({classItem,ability,alignment,optional=[],catalog,values=null,purchases=[],personal=null}) {
  if (!classItem || !ability) throw new Error("Escolha uma classe e uma habilidade antes de gerar.");
  const stats = classItem.system.baseStats ?? {}, mod = alignment === "honored" ? 1 : alignment === "dishonored" ? -1 : 0;
  const abilities = {};
  for (const name of ["vigor","swiftness","spirit","resilience"]) abilities[name] = {value:values ? values.attributes[name] : attributeModifier(await rollTotal(`3d6 + ${parseInt(stats[name]) || 0} + ${mod}`))};
  const honor = values ? values.resources.honor : await rollTotal(`3d6 + ${parseInt(stats.honor) || 0} + ${mod}`);
  const hp = values ? values.resources.hp : Math.max(1,abilities.resilience.value + await rollTotal(dice(stats.hp,"1d6")));
  const texts = values ? values.resources.texts : abilities.spirit.value + await rollTotal("1d4");
  const virtuesBase = parseInt(stats.virtues), ryoBase = parseInt(stats.ryo);
  const virtuesFormula = dice(stats.virtues,String(Number.isNaN(virtuesBase) ? 1 : virtuesBase));
  const ryoFormula = String(stats.ryo ?? "2d6").match(/\d*d\d+(?:\s*\*\s*\d+)?/)?.[0] ?? String(Number.isNaN(ryoBase) ? "2d6" : ryoBase);
  const virtues = values ? values.resources.virtues : await rollTotal(virtuesFormula), ryo = values ? values.resources.ryo : await rollTotal(ryoFormula);
  const spent=purchases.reduce((sum,p)=>sum+Number(p.doc.system.price)*p.quantity,0);
  if(!Number.isFinite(spent)||spent<0||spent>ryo) throw new Error("Ryo insuficiente para os equipamentos escolhidos.");
  const drawText = async names => {
    for (const name of names) {
      const table = await catalog.find(name,"RollTable");
      if (table) {const draw = await table.roll();return plain(draw.results?.[0]?.description ?? draw.results?.[0]?.text);}
    }
    return "";
  };
  const local = key => game.i18n.localize(`RONIN.CharacterGenerator.${key}`);
  const first = personal ? personal.name : await drawText([local("NameTable"),"Nome","Name"]);
  const last = personal ? "" : await drawText([local("LastNameTable"),"Sobrenome","Last Name"]);
  const nickname = personal ? personal.nickname : await drawText([local("NicknameTable"),"Apelido","Nickname"]);
  const background = [];
  for (const key of optional) {
    const entry = optionalTables.find(t=>t[0]===key);
    if (entry) {const text = await drawText([local(entry[1]),entry[2]]);if (text) background.push(`[${entry[2]}] ${text}`);}
  }
  const items = [classItem.toObject(),ability.toObject()], missing = [];
  for (const entry of parseStartingItems(classItem.system.startingItems)) {
    const quantity = await rollTotal(entry.quantity);
    if (entry.table) {
      const table = await catalog.find(entry.name,"RollTable");
      if (!table) {missing.push(entry.name);continue;}
      for (let i=0;i<quantity;i++) {
        const draw = await table.roll();
        const doc = draw.results?.[0] && await resolveResult(draw.results[0],catalog);
        if (doc) items.push(doc.toObject());else missing.push(entry.name);
      }
    } else {
      const doc = await catalog.find(entry.name,"Item");
      if (!doc) {missing.push(entry.name);continue;}
      const data = doc.toObject();
      if (["gear","ammo","consumable"].includes(doc.type)) data.system.quantity=quantity;
      items.push(data);
    }
  }
  for(const purchase of purchases) {
    if(!Number.isInteger(purchase.quantity)||purchase.quantity<1) throw new Error("Quantidade inválida.");
    const data=purchase.doc.toObject();
    if(["gear","ammo","consumable"].includes(purchase.doc.type)){data.system.quantity=purchase.quantity;items.push(data);}
    else for(let i=0;i<purchase.quantity;i++) items.push(purchase.doc.toObject());
  }
  // Resolve all choices before creating a single actor; owned items keep SVGs/effects.
  for (const data of items) {delete data._id;delete data._key;}
  const actor = await Actor.create({
    name:[first,last].filter(Boolean).join(" ") || `Novo ${classItem.name}`,type:"character",img:classItem.img,
    ownership:{default:0,[game.user.id]:3},
    flags:{core:{sheetClass:`${MODULE}.PergaminhoSheet`},[MODULE]:{generation:{alignment,class:classItem.name,ability:ability.name}}},
    system:{abilities,resources:{hp:{value:hp,max:hp},honor:{value:honor},virtues:{value:virtues},ryo:{value:ryo-spent},texts:{value:texts}},class:classItem.name,nickname,background:background.join("\n")},
    items
  });
  if (missing.length) ui.notifications.warn(`Personagem criado. Itens/tabelas não encontrados: ${[...new Set(missing)].join(", ")}`);
  else ui.notifications.info(`Personagem criado: ${classItem.name} — ${ability.name}.`);
  actor.sheet.render(true);
  return actor;
}
export async function showParchmentGenerator() {
  if (!game.user?.can?.("ACTOR_CREATE")) return;
  const catalog = new GeneratorCatalog(), classes = await catalog.classes();
  const content = await renderTemplate(`modules/${MODULE}/templates/generator.html`,{
    classes:classes.map((doc,index)=>({index,name:doc.name,img:doc.img})),
    optionalTables:optionalTables.map(([value,,label])=>({value,label}))
  });
  let wizard;
  let chosen = null, list = {options:[],tables:[]}, selected = null, revision = 0, busy = false, loading = false;
  const dialog = new Dialog({title:"Gerar Personagem — Pergaminho & Tinta",content,
    buttons:{},
    render:html=>{
      const root=rootOf(html), panel=root.querySelector(".rg-abilities"), status=root.querySelector(".rg-status");
      wizard=setupWizard(root,()=>chosen,catalog,()=>selected);
      const createButton=root.querySelector('[data-button="create"]');
      createButton.addEventListener("click",event=>{event.preventDefault();void generate(root);});
      const setReady=()=>{wizard?.refresh();if(createButton&&(busy||loading||!chosen||!selected))createButton.disabled=true;};
      const displaySelection=()=>{
        panel.querySelectorAll('input[name="ability"]').forEach(input=>{input.checked=list.options[Number(input.value)]===selected;});setReady();
      };
      const displayAbilities=async()=>{
        const cards=await Promise.all(list.options.map(async(doc,index)=>{
          const description=await foundry.applications.ux.TextEditor.enrichHTML(doc.system.description ?? "",{async:true,secrets:false});
          return `<article class="rg-ability"><label><input type="radio" name="ability" value="${index}"><img src="${esc(doc.img)}" alt=""><strong>${esc(doc.name)}</strong></label><div class="rg-description">${description}</div></article>`;
        }));
        return cards.join("") || '<p class="rg-empty">Nenhuma habilidade encontrada para esta classe.</p>';
      };
      root.querySelectorAll('input[name="selectedClass"]').forEach(input=>input.addEventListener("change",async()=>{
        const version=++revision; chosen=classes[Number(input.value)];selected=null;list={options:[],tables:[]};loading=true;setReady();
        root.querySelector(".rg-class-name").textContent=chosen.name;panel.innerHTML='<p class="rg-empty">Carregando habilidades…</p>';status.textContent="";
        root.querySelector('[data-action="roll-ability"]').disabled=true;
        try{
          const loaded=await classAbilities(chosen,catalog);if(version!==revision)return;
          list=loaded;const cards=await displayAbilities();if(version!==revision)return;
          panel.innerHTML=cards;
          panel.querySelectorAll('input[name="ability"]').forEach(radio=>radio.addEventListener("change",()=>{selected=list.options[Number(radio.value)];status.textContent=`Escolhida: ${selected.name}`;displaySelection();}));
          root.querySelector('[data-action="roll-ability"]').disabled=!list.tables.length;
        }catch(error){if(version===revision)panel.textContent=error.message;console.error(`${MODULE} | Habilidades`,error);}
        finally{if(version===revision){loading=false;setReady();}}
      }));
      root.querySelector('[data-action="roll-ability"]').addEventListener("click",async event=>{
        event.preventDefault();if(loading||busy||!chosen)return;const version=revision;loading=true;setReady();event.currentTarget.disabled=true;
        try{const result=await rollClassAbility(list,catalog);if(version!==revision)return;selected=result.doc;status.textContent=`${result.roll?.formula ?? "Tabela"}: ${result.roll?.total ?? ""} — ${selected.name}`;displaySelection();}
        catch(error){ui.notifications.error(error.message);}
        finally{if(version===revision){loading=false;root.querySelector('[data-action="roll-ability"]').disabled=!list.tables.length;setReady();}}
      });
      setReady();
    }
  },{width:850,height:760,resizable:true,classes:["ronin","rg-generator"]});
  async function generate(root){
    if(busy||loading)return;
    if(!chosen||!selected){ui.notifications.warn("Escolha uma classe e uma habilidade, ou role na tabela.");return;}
    busy=true;root.querySelector('[data-button="create"]')?.setAttribute("disabled","");
    try{const extra=wizard.read();await createCharacter({...extra,classItem:chosen,ability:selected,alignment:root.querySelector('input[name="alignment"]:checked')?.value ?? "normal",optional:[...root.querySelectorAll('input[name="optionalTable"]:checked')].map(i=>i.value),catalog});await dialog.close();}
    catch(error){console.error(`${MODULE} | Gerador`,error);ui.notifications.error(`Não foi possível gerar o personagem: ${error.message}`);busy=false;root.querySelector('[data-button="create"]')?.removeAttribute("disabled");}
  }
  dialog.render(true);
  return dialog;
}
Hooks.on("renderActorDirectory",(_app,html)=>{
  if(game.system.id!=="ronin"||!game.user?.can?.("ACTOR_CREATE"))return;
  const button=rootOf(html)?.querySelector(".character-generator-button");
  if(!button||button.dataset.roninParchmentGenerator)return;
  button.dataset.roninParchmentGenerator="true";
  button.addEventListener("click",event=>{
    event.preventDefault();event.stopImmediatePropagation();
    void showParchmentGenerator().catch(error=>{console.error(`${MODULE} | Gerador`,error);ui.notifications.error(`Não foi possível abrir o gerador: ${error.message}`);});
  },{capture:true});
});
