const { contextBridge, ipcRenderer } = require('electron');

async function call(channel, ...args) {
  const result = await ipcRenderer.invoke('cinema:' + channel, ...args);
  if (result.error) throw new Error(result.error);
  return result.data;
}

contextBridge.exposeInMainWorld('cinema', {
  popular: type => call('popular', type),
  search: (type, query, page) => call('search', type, query, page),
  genres: type => call('genres', type),
  discover: (type, filters, page) => call('discover', type, filters, page),
  details: (type, id) => call('details', type, id),
  episodes: (id, season) => call('episodes', id, season),
  animeSeasons: id => call('animeSeasons', id),
  animeEpisodeTitles: (id, malId) => call('animeEpisodeTitles', id, malId),
  kitsuAnimeId: id => call('kitsuAnimeId', id),
  kitsuEpisodeTitles: (id, page) => call('kitsuEpisodeTitles', id, page),
  play: selection => call('play', selection),
  config: () => call('config'),
  saveKey: key => call('saveKey', key)
});
