const {Dialog} = foundry.appv1.api;
/** Shared portrait menu; contextmenu is entirely reserved for Foundry and other modules. */
const listeners = new WeakMap();
export function bindPortrait(sheet, html) {
  const portraits = html.find(".profile-img[data-rp-portrait]");
  const canEdit = () => sheet.actor.isOwner && sheet.isEditable !== false && sheet.options.editable !== false;
  const report = error => {
    console.error("RONIN — retrato", error);
    ui.notifications.error(`RONIN: ${error.message}`);
  };
  const show = async () => new foundry.applications.apps.ImagePopout({
    src: sheet.actor.img, uuid: sheet.actor.uuid, window: {title: sheet.actor.name}
  }).render(true);
  const change = async () => {
    if (!canEdit()) return;
    const tokenizer = game.modules.get("vtta-tokenizer");
    if (tokenizer?.active) {
      const api = tokenizer.api ?? globalThis.Tokenizer;
      if (sheet.actor.isToken && api?.tokenizeSceneToken) {
        return api.tokenizeSceneToken({actor: sheet.actor, token: sheet.actor.token});
      }
      if (api?.tokenizeActor) return api.tokenizeActor(sheet.actor);
      throw new Error("Tokenizer ativo, mas sua API não está disponível. Recarregue o Foundry.");
    }
    const Picker = foundry.applications.apps.FilePicker.implementation;
    return new Picker({type: "image", current: sheet.actor.img, callback: async path => {
      if (!path || !canEdit()) return;
      try { await sheet.actor.update({img: path}); } catch (error) { report(error); }
    }}).browse();
  };
  portraits.each((_, image) => {
    const previous = listeners.get(image);
    if (previous) image.removeEventListener("click", previous, true);
    const handler = event => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const run = action => async () => {try {await action();} catch (error) {report(error);}};
      const buttons = {show: {icon: '<i class="fas fa-image"></i>', label: "Mostrar imagem", callback: run(show)}};
      if (canEdit()) buttons.change = {icon: '<i class="fas fa-pen"></i>', label: "Trocar imagem", callback: run(change)};
      buttons.cancel = {label: "Cancelar"};
      new Dialog({title: "Retrato da ficha", content: '<div class="rp-qol-menu"><p>Escolha como deseja usar o retrato. Para mostrar aos jogadores, use o comando de compartilhar do visualizador.</p></div>', buttons, default: "show"}, {width: 460}).render(true);
    };
    image.addEventListener("click", handler, true);
    listeners.set(image, handler);
  });
  portraits.attr("title", "Clique esquerdo: mostrar ou trocar imagem");
  portraits.css("cursor", "pointer");
}
