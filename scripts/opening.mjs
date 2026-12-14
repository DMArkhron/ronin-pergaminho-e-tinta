const M = 'ronin-pergaminho-e-tinta';
const IMAGE = `modules/${M}/assets/cover/ronin-sol-vermelho.png`;
export async function ensureOpening() {
  if (game.system.id !== 'ronin' || !game.user.isGM) return;
  const primaryGM = game.users.activeGM ?? game.users.find(u => u.active && u.isGM);
  if (primaryGM && primaryGM.id !== game.user.id) return;
  if (game.settings.get(M, 'openingCreated')) return;
  let playlist = game.playlists.find(p => p.getFlag(M, 'key') === 'opening-theme');
  if (!playlist) playlist = await Playlist.create({
    name: 'RONIN — Tema da abertura', mode: 0, channel: 'music',
    flags: {[M]: {key: 'opening-theme'}},
    sounds: [{name: 'Eclipse Ronin', path: `modules/${M}/assets/audio/eclipse-ronin.mp3`,
      repeat: true, volume: 0.5, fade: 2000, playing: false}]
  });
  const sound = playlist.sounds.contents[0];
  let scene = game.scenes.find(s => s.getFlag(M, 'key') === 'opening-scene');
  const fog = CONST.FOG_EXPLORATION_MODES
    ? {mode: CONST.FOG_EXPLORATION_MODES.DISABLED}
    : {exploration: false};
  if (!scene) scene = await Scene.create({
    name: 'RONIN — Abertura', background: {src: IMAGE}, width: 1673, height: 940,
    padding: 0, grid: {type: 0, size: 100}, backgroundColor: '#211d18',
    tokenVision: false, fog, navigation: true,
    active: !game.scenes.active, playlist: playlist.id, playlistSound: sound.id,
    ownership: {default: 2}, flags: {[M]: {key: 'opening-scene'}}
  });
  await game.settings.set(M, 'openingCreated', true);
  ui.notifications.info('RONIN: cena de Abertura criada com Eclipse Ronin em loop. Ative a cena para exibir a capa e tocar a música.');
  return scene;
}
Hooks.once('init', () => game.settings.register(M, 'openingCreated', {scope: 'world', config: false, type: Boolean, default: false}));
const createOpening = () => ensureOpening().catch(error => {
  console.error('RONIN — cena de abertura', error);
  ui.notifications.error(`RONIN: não foi possível criar a abertura: ${error.message}`);
});
Hooks.once('ready', () => { if(game.settings.get(M, 'renamedFromPuroOsso'))createOpening(); });
Hooks.on('roninPergaminhoMigrated', createOpening);
