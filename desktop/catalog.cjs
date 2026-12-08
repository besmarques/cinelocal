const { parseEnv } = require('node:util');
const { readFile, mkdir, writeFile, rename, rm } = require('node:fs/promises');
const { dirname } = require('node:path');
const { randomUUID } = require('node:crypto');

const TYPES = ['movie', 'tv', 'anime'];
const MEDIA_FIELDS = 'id format status episodes averageScore title { english romaji native } coverImage { large } startDate { year month day }';

function checkType(type) {
  if (!TYPES.includes(type)) throw new Error('Categoria inválida.');
}

async function credentials(paths) {
  for (const filename of paths) {
    let source;
    try {
      source = await readFile(filename, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw new Error('Não foi possível ler o ficheiro .env.');
    }
    const env = parseEnv(source.replace(/^\uFEFF/, ''));
    const token = env.TMDB_READ_ACCESS_TOKEN?.trim();
    const key = env.TMDB_API_KEY?.trim();
    if (token || key) return { token, key };
  }
  throw new Error('Introduz a chave de API do TMDB em Configuração.');
}

async function config(paths) {
  try {
    await credentials(paths);
    return { configured: true };
  } catch (error) {
    return { configured: false, error: error.message };
  }
}

async function saveKey(value, filename) {
  const key = typeof value === 'string' ? value.trim() : '';
  if (!/^[a-f0-9]{32}$/i.test(key)) throw new Error('Introduz uma chave de API v3 válida do TMDB.');
  await tmdbRequest('configuration', {}, { key });
  const temporary = filename + '.' + randomUUID() + '.tmp';
  try {
    await mkdir(dirname(filename), { recursive: true });
    await writeFile(temporary, 'TMDB_API_KEY=' + key + '\n', { mode: 0o600 });
    await rename(temporary, filename);
  } catch {
    throw new Error('Não foi possível guardar a chave do TMDB.');
  } finally {
    await rm(temporary, { force: true }).catch(() => {});
  }
  return { configured: true };
}

async function json(url, source, options = {}) {
  let response;
  try {
    response = await fetch(url, { redirect: 'error', ...options, signal: AbortSignal.timeout(15000) });
  } catch (error) {
    if (error.name === 'TimeoutError') throw new Error(source + ' demorou demasiado a responder.');
    throw new Error('Não foi possível contactar ' + source + '.');
  }
  if (response.status === 401) throw new Error(source + ' recusou as credenciais.');
  if (response.status === 429) throw new Error(source + ' atingiu o limite de pedidos. Tenta novamente mais tarde.');
  if (!response.ok) throw new Error(source + ' devolveu HTTP ' + response.status + '.');
  return response.json();
}

async function tmdb(path, parameters, paths) {
  return tmdbRequest(path, parameters, await credentials(paths));
}

function tmdbRequest(path, parameters, { token, key }) {
  const url = new URL(path, 'https://api.themoviedb.org/3/');
  url.search = new URLSearchParams({ language: 'pt-PT', ...parameters });
  if (!token) url.searchParams.set('api_key', key);
  return json(url, 'TMDB', token ? { headers: { Authorization: 'Bearer ' + token } } : {});
}

async function anilist(query, variables, field = 'Page') {
  const response = await json('https://graphql.anilist.co', 'AniList', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables })
  });
  if (response.errors?.length || !response.data?.[field]) throw new Error('O AniList não conseguiu concluir o pedido.');
  return response.data[field];
}

function fromTmdb(type, item) {
  return {
    type, id: item.id, title: item.title || item.name,
    date: item.release_date || item.first_air_date || '',
    poster: item.poster_path ? 'https://image.tmdb.org/t/p/w342' + item.poster_path : null,
    score: item.vote_count > 0 ? item.vote_average : null
  };
}

function fromAniList(item) {
  const { year, month, day } = item.startDate || {};
  const date = year ? [year, month, day].filter(Boolean).map(value => String(value).padStart(2, '0')).join('-') : '';
  return {
    type: 'anime', id: item.id, title: item.title.english || item.title.romaji || item.title.native,
    date, poster: item.coverImage?.large, episodes: item.episodes,
    score: item.averageScore == null ? null : item.averageScore / 10
  };
}

async function popular(type, paths) {
  checkType(type);
  if (type === 'anime') {
    const page = await anilist(
      'query { Page(perPage: 10) { media(type: ANIME, isAdult: false, status_in: [RELEASING, FINISHED], sort: [TRENDING_DESC, ID_DESC]) { ' + MEDIA_FIELDS + ' } } }',
      {}
    );
    return page.media.slice(0, 10).map(fromAniList);
  }

  const { items } = await discover(type, {}, 1, paths);
  return items.slice(0, 10);
}

async function search(type, query, page, paths) {
  checkType(type);
  if (typeof query !== 'string' || !query.trim() || query.length > 200 ||
      !Number.isInteger(page) || page < 1 || page > 500) throw new Error('Pesquisa inválida.');
  if (type === 'anime') {
    const data = await anilist(
      'query ($title: String!, $page: Int!) { Page(page: $page, perPage: 20) { pageInfo { hasNextPage } media(type: ANIME, isAdult: false, search: $title) { ' + MEDIA_FIELDS + ' } } }',
      { title: query.trim(), page }
    );
    return { items: data.media.map(fromAniList), more: page < 500 && data.pageInfo.hasNextPage };
  }
  const data = await tmdb('search/' + type, { query: query.trim(), page, include_adult: 'false' }, paths);
  return { items: data.results.map(item => fromTmdb(type, item)), more: page < Math.min(data.total_pages, 500) };
}

async function genres(type, paths) {
  checkType(type);
  if (type === 'anime') {
    const list = await anilist('query { GenreCollection }', {}, 'GenreCollection');
    return list.filter(name => name !== 'Hentai').map(name => ({ id: name, name }));
  }
  const data = await tmdb('genre/' + type + '/list', {}, paths);
  return data.genres;
}

async function discover(type, { genre = '', year = null, score = null }, page, paths) {
  checkType(type);
  if (!Number.isInteger(page) || page < 1 || page > 500 ||
      typeof genre !== 'string' || genre.length > 60 || (type !== 'anime' && genre && !/^\d+$/.test(genre)) ||
      (year !== null && (!Number.isInteger(year) || year < 1800 || year > 2200)) ||
      (score !== null && (!Number.isInteger(score) || score < 1 || score > 10))) {
    throw new Error('Filtros de catálogo inválidos.');
  }
  if (type === 'anime') {
    const data = await anilist(
      'query ($page: Int!, $genre: String, $from: FuzzyDateInt, $until: FuzzyDateInt, $score: Int) {' +
      ' Page(page: $page, perPage: 20) { pageInfo { hasNextPage } media(type: ANIME, isAdult: false,' +
      ' genre: $genre, startDate_greater: $from, startDate_lesser: $until, averageScore_greater: $score,' +
      ' sort: [TRENDING_DESC, ID_DESC]) { ' + MEDIA_FIELDS + ' } } }',
      {
        page, genre: genre || undefined, from: year ? (year - 1) * 10000 + 1231 : undefined,
        until: year ? (year + 1) * 10000 + 101 : undefined, score: score === null ? undefined : score * 10 - 1
      }
    );
    return { items: data.media.map(fromAniList), more: page < 500 && data.pageInfo.hasNextPage };
  }

  const data = await tmdb('trending/' + type + '/week', { page }, paths);
  const items = data.results.filter(item =>
    !item.adult && (!genre || item.genre_ids?.includes(Number(genre)))
  ).map(item => fromTmdb(type, item)).filter(item =>
    (year === null || item.date.slice(0, 4) === String(year)) &&
    (score === null || (item.score !== null && item.score >= score))
  );
  return { items, more: page < Math.min(data.total_pages, 500) };
}

function fromSeasons(seasons) {
  return (seasons || []).filter(season => season.episode_count > 0).map(season => ({
    number: season.season_number, name: season.name, count: season.episode_count
  })).sort((a, b) => a.number - b.number);
}

function seasonLinks(item) {
  return (item.relations?.edges || []).filter(({ relationType, node }) =>
    ['PREQUEL', 'SEQUEL'].includes(relationType) && node.type === 'ANIME' &&
    ['TV', 'TV_SHORT', 'ONA'].includes(node.format)
  ).map(({ node }) => fromAniList(node));
}

async function animeSeasons(id) {
  positiveInteger(id);
  const seen = new Set([id]);
  const titles = new Map();
  const pending = [id];
  while (pending.length) {
    const { media } = await anilist(
      'query ($ids: [Int!]!) { Page(perPage: 50) { media(id_in: $ids, type: ANIME) { ' +
      MEDIA_FIELDS + ' relations { edges { relationType node { id type format title { english romaji native } startDate { year month day } } } } } } }',
      { ids: pending.splice(0, 50) }
    );
    for (const item of media) {
      titles.set(item.id, fromAniList(item));
      for (const linked of seasonLinks(item)) {
        if (seen.has(linked.id)) continue;
        seen.add(linked.id);
        titles.set(linked.id, linked);
        pending.push(linked.id);
      }
    }
  }
  return [...titles.values()].sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || a.id - b.id);
}

async function animeEpisodeTitles(id, malId) {
  positiveInteger(id);
  const result = await json('https://api.ani.zip/mappings?anilist_id=' + id, 'AniZip');
  const { anilist_id: mappedId, mal_id: mappedMalId } = result.mappings ?? {};
  if ((mappedId != null && Number(mappedId) !== id) ||
      (malId != null && mappedMalId != null && Number(mappedMalId) !== malId)) {
    throw new Error('O AniZip devolveu episódios de outra temporada.');
  }
  return {
    items: Object.entries(result.episodes ?? {}).filter(([key]) => /^[1-9]\d*$/.test(key))
      .map(([key, episode]) => ({
        number: Number(key),
        title: episode.title?.pt || episode.title?.en || episode.title?.['x-jat'] || episode.title?.ja
      })).filter(episode => Number.isSafeInteger(episode.number) && episode.title),
    more: false
  };
}

async function kitsuAnimeId(malId) {
  positiveInteger(malId);
  const url = new URL('https://kitsu.io/api/edge/mappings');
  url.search = new URLSearchParams({
    'filter[externalSite]': 'myanimelist/anime',
    'filter[externalId]': String(malId)
  });
  const { data } = await json(url, 'Kitsu', { redirect: 'follow', headers: { Accept: 'application/vnd.api+json' } });
  const match = data.find(entry => entry.attributes?.externalSite === 'myanimelist/anime' &&
    String(entry.attributes.externalId) === String(malId) && entry.relationships?.item?.data?.type === 'anime');
  const id = Number(match?.relationships.item.data.id);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

async function kitsuEpisodeTitles(id, page) {
  positiveInteger(id);
  positiveInteger(page);
  const url = new URL('https://kitsu.io/api/edge/episodes');
  url.search = new URLSearchParams({
    'filter[mediaType]': 'Anime', 'filter[mediaId]': String(id),
    sort: 'number', 'page[limit]': '20', 'page[offset]': String((page - 1) * 20)
  });
  const result = await json(url, 'Kitsu', { redirect: 'follow', headers: { Accept: 'application/vnd.api+json' } });
  return {
    items: result.data.map(({ attributes }) => ({
      number: attributes.number,
      title: attributes.titles?.en_us || attributes.titles?.en || attributes.canonicalTitle || attributes.titles?.en_jp
    })).filter(episode => Number.isSafeInteger(episode.number) && episode.number > 0 && episode.title),
    more: !!result.links?.next
  };
}

async function details(type, id, paths) {
  checkType(type);
  positiveInteger(id);
  if (type === 'anime') {
    const item = await anilist(
      'query ($id: Int!) { Media(id: $id, type: ANIME) { ' + MEDIA_FIELDS +
      ' idMal description(asHtml: false) genres duration nextAiringEpisode { episode }' +
      ' characters(page: 1, perPage: 12, sort: [ROLE, RELEVANCE]) { edges { node { id name { full } }' +
      ' voiceActors(language: JAPANESE) { id name { full } image { large } } } } } }',
      { id }, 'Media'
    );
    let aired = item.episodes ?? null;
    if (item.status === 'NOT_YET_RELEASED') aired = 0;
    else if (item.nextAiringEpisode) {
      aired = Math.min(item.episodes ?? Infinity, Math.max(0, item.nextAiringEpisode.episode - 1));
    }
    return {
      ...fromAniList(item),
      overview: item.description?.replace(/<br\s*\/?\s*>[ \t]*(?:\r?\n)?/gi, '\n')
        .replace(/<\/?[a-z][^>]*>/gi, '').trim(),
      genres: item.genres, runtime: item.duration,
      malId: item.idMal, aired,
      cast: (item.characters?.edges ?? []).flatMap(({ node, voiceActors }) =>
        (voiceActors ?? []).filter(actor => actor.name?.full).map(actor => ({
          id: actor.id + ':' + node.id, name: actor.name.full,
          role: node.name?.full, image: actor.image?.large
        }))
      ).slice(0, 12),
      episodeList: Array.from({ length: aired ?? 0 }, (_, index) => ({ number: index + 1 }))
    };
  }
  const credits = type === 'tv' ? 'aggregate_credits' : 'credits';
  const item = await tmdb(type + '/' + id, { append_to_response: credits }, paths);
  return {
    ...fromTmdb(type, item), overview: item.overview,
    genres: (item.genres || []).map(genre => genre.name), runtime: item.runtime,
    cast: (item[credits]?.cast ?? []).filter(actor => actor.name).slice(0, 12).map(actor => ({
      id: actor.credit_id || actor.id, name: actor.name,
      role: actor.character || actor.roles?.map(role => role.character).filter(Boolean).slice(0, 2).join(', '),
      image: actor.profile_path ? 'https://image.tmdb.org/t/p/w185' + actor.profile_path : null
    })),
    seasons: fromSeasons(item.seasons)
  };
}

async function episodes(id, season, paths) {
  positiveInteger(id);
  positiveInteger(season, 0);
  const data = await tmdb('tv/' + id + '/season/' + season, {}, paths);
  return (data.episodes || []).filter(episode => episode.episode_number > 0).map(episode => ({
    number: episode.episode_number, title: episode.name, overview: episode.overview,
    date: episode.air_date, runtime: episode.runtime
  })).sort((a, b) => a.number - b.number);
}

function positiveInteger(value, minimum = 1) {
  if (!Number.isSafeInteger(value) || value < minimum) throw new Error('ID, temporada ou episódio inválido.');
  return value;
}

function playbackUrl({ type, id, season, episode, audio }) {
  checkType(type);
  const parts = [type, positiveInteger(id)];
  if (type === 'tv') parts.push(positiveInteger(season, 0), positiveInteger(episode));
  if (type === 'anime') {
    if (!['sub', 'dub'].includes(audio)) throw new Error('Opção de áudio inválida.');
    parts.push(positiveInteger(episode), audio);
  }
  return new URL(parts.join('/'), 'https://vidnest.fun/').href;
}

module.exports = {
  popular, search, genres, discover, details, episodes, animeSeasons, animeEpisodeTitles, kitsuAnimeId, kitsuEpisodeTitles,
  playbackUrl, config, saveKey
};
