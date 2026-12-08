const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const {
  popular, search, genres, discover, details, episodes, animeSeasons, animeEpisodeTitles, kitsuAnimeId, kitsuEpisodeTitles,
  playbackUrl, config, saveKey
} = require('../desktop/catalog.cjs');

test('constrói as três rotas públicas e valida os parâmetros', () => {
  assert.equal(playbackUrl({type:'movie', id:42}), 'https://vidnest.fun/movie/42');
  assert.equal(playbackUrl({type:'tv', id:42, season:0, episode:1}), 'https://vidnest.fun/tv/42/0/1');
  assert.equal(playbackUrl({type:'anime', id:42, episode:2, audio:'dub'}), 'https://vidnest.fun/anime/42/2/dub');
  assert.throws(() => playbackUrl({type:'movie', id:'42/1'}));
  assert.throws(() => playbackUrl({type:'anime', id:42, episode:1, audio:'x'}));
});

test('carrega populares, pesquisa e temporadas e preserva a chave validada', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'cinema-test-'));
  t.after(() => rm(folder, {recursive:true, force:true}));
  const env = join(folder, '.env');
  await writeFile(env, 'TMDB_READ_ACCESS_TOKEN=teste\n');
  const requests = [];
  let aniZipUnavailable = false;
  const originalFetch = global.fetch;
  t.after(() => { global.fetch = originalFetch; });
  global.fetch = async (target, options) => {
    const url = new URL(target);
    requests.push({url, options});
    if (url.hostname === 'kitsu.io' && url.pathname === '/api/edge/mappings') {
      assert.equal(url.searchParams.get('filter[externalId]'), '31964');
      return Response.json({data:[{
        attributes:{externalSite:'myanimelist/anime', externalId:'31964'},
        relationships:{item:{data:{type:'anime', id:'900'}}}
      }]});
    }
    if (url.hostname === 'kitsu.io' && url.pathname === '/api/edge/episodes') {
      assert.equal(url.searchParams.get('filter[mediaType]'), 'Anime');
      assert.equal(url.searchParams.get('filter[mediaId]'), '900');
      assert.equal(url.searchParams.get('sort'), 'number');
      const offset = Number(url.searchParams.get('page[offset]'));
      return Response.json({data:[
        {attributes:{number:offset + 1, canonicalTitle:'Título alternativo', titles:{en_us:'Título em inglês'}}}
      ], links:{next:'next'}});
    }
    if (url.pathname === '/3/configuration') {
      return url.searchParams.get('api_key') === 'a'.repeat(32)
        ? Response.json({images:{}})
        : Response.json({}, {status:401});
    }
    if (url.hostname === 'graphql.anilist.co' && JSON.parse(options.body).query.includes('Media(id:')) {
      return Response.json({data:{Media:{
        id:1, idMal:42, title:{romaji:'Anime'}, episodes:12, nextAiringEpisode:{episode:3},
        description:'Sinopse<br>\n<i>Nota</i>',
        characters:{edges:[{
          node:{id:5, name:{full:'Personagem'}},
          voiceActors:[{id:7, name:{full:'Voz original'}, image:{large:'https://s4.anilist.co/voz.jpg'}}]
        }]}
      }}});
    }
    if (url.hostname === 'graphql.anilist.co' && JSON.parse(options.body).query.includes('GenreCollection')) {
      return Response.json({data:{GenreCollection:['Action', 'Hentai']}});
    }
    if (url.hostname === 'graphql.anilist.co' && JSON.parse(options.body).variables.ids) {
      const { ids } = JSON.parse(options.body).variables;
      const node = id => ({id, type:'ANIME', format:'TV', title:{romaji:'Anime ' + id}, startDate:{year:2010 + id}});
      return Response.json({data:{Page:{media:ids.map(id => ({
        ...node(id),
        relations:{edges:[
          ...(id > 1 ? [{relationType:'PREQUEL', node:node(id - 1)}] : []),
          ...(id < 4 ? [{relationType:'SEQUEL', node:node(id + 1)}] : []),
          {relationType:'SIDE_STORY', node:node(99)}
        ]}
      }))}}});
    }
    if (url.hostname === 'api.ani.zip') {
      const requestedId = Number(url.searchParams.get('anilist_id'));
      if (aniZipUnavailable) throw new Error('Rede indisponível');
      if (requestedId === 22) return Response.json({
        mappings:{anilist_id:22, mal_id:202},
        episodes:{'1':{title:{en:'New Surge'}}}
      });
      return Response.json({mappings:{anilist_id:21, mal_id:201}, episodes:{
        '1': { title:{en:'First episode'} },
        '62': { episodeNumber:1, title:{en:'Episode 62'} },
        'S1': { title:{en:'Special'} }
      }});
    }
    if (url.hostname === 'graphql.anilist.co') return Response.json({data:{Page:{
      pageInfo:{hasNextPage:false},
      media:Array.from({length:12}, (_, id) => ({id:id+1, title:{romaji:'Anime'}, episodes:12}))
    }}});
    if (url.pathname === '/3/movie/1') return Response.json({
      id:1, title:'Filme', overview:'Sinopse', genres:[{name:'Drama'}], runtime:100,
      credits:{cast:[{id:4, name:'Atriz de cinema', character:'Protagonista', profile_path:'/cast.jpg'}]}
    });
    if (url.pathname === '/3/tv/1/season/0') return Response.json({episodes:[
      {episode_number:4, name:'Mais tarde'}, {episode_number:2, name:'Especial'}
    ]});
    if (url.pathname === '/3/tv/1') return Response.json({id:1, name:'Série',
      aggregate_credits:{cast:[{id:3, name:'Ator de série', roles:[{character:'Detetive'}]}]}, seasons:[
      {season_number:2, name:'Temporada 2', episode_count:3},
      {season_number:1, episode_count:0},
      {season_number:0, name:'Especiais', episode_count:1}
    ]});
    return Response.json({
      results:Array.from({length:14}, (_, id) => ({
        id:id+1, title:'Filme', name:'Série', genre_ids:[18],
        release_date:'2020-05-01', first_air_date:'2020-05-01', vote_count:10, vote_average:id === 0 ? 8 : 7
      })),
      total_pages:2
    });
  };
  assert.equal((await popular('movie', [env])).length, 10);
  assert.equal(requests[0].url.pathname, '/3/trending/movie/week');
  assert.equal(requests[0].options.headers.Authorization, 'Bearer teste');
  assert.equal((await popular('tv', [env])).length, 10);
  assert.equal(requests[1].url.pathname, '/3/trending/tv/week');
  assert.equal((await popular('anime', [])).length, 10);
  assert.match(JSON.parse(requests[2].options.body).query, /RELEASING, FINISHED.*TRENDING_DESC/);
  assert.equal((await search('anime', 'Anime', 1, [])).items[0].id, 1);
  assert.equal((await search('movie', 'Filme', 1, [env])).more, true);
  const filters = {genre:'18', year:2020, score:8};
  const filtered = await discover('movie', filters, 1, [env]);
  assert.equal(filtered.more, true);
  assert.deepEqual(filtered.items.map(item => item.id), [1]);
  assert.equal(requests.at(-1).url.pathname, '/3/trending/movie/week');
  assert.equal((await discover('tv', filters, 2, [env])).more, false);
  assert.equal(requests.at(-1).url.pathname, '/3/trending/tv/week');
  assert.equal(requests.at(-1).url.searchParams.get('page'), '2');
  assert.deepEqual(await genres('anime', []), [{id:'Action', name:'Action'}]);
  await discover('anime', {...filters, genre:'Action'}, 1, []);
  assert.match(JSON.parse(requests.at(-1).options.body).query, /TRENDING_DESC/);
  assert.deepEqual(JSON.parse(requests.at(-1).options.body).variables,
    {page:1, genre:'Action', from:20191231, until:20210101, score:79});
  const series = await details('tv', 1, [env]);
  assert.equal(requests.at(-1).url.searchParams.get('append_to_response'), 'aggregate_credits');
  assert.equal(series.cast[0].role, 'Detetive');
  assert.deepEqual(series.seasons, [
    {number:0, name:'Especiais', count:1},
    {number:2, name:'Temporada 2', count:3}
  ]);
  assert.deepEqual((await episodes(1, 0, [env])).map(episode => [episode.number, episode.title]), [
    [2, 'Especial'], [4, 'Mais tarde']
  ]);
  const movie = await details('movie', 1, [env]);
  assert.equal(requests.at(-1).url.searchParams.get('append_to_response'), 'credits');
  assert.deepEqual(movie.genres, ['Drama']);
  assert.equal(movie.cast[0].image, 'https://image.tmdb.org/t/p/w185/cast.jpg');
  const anime = await details('anime', 1, []);
  assert.equal(anime.overview, 'Sinopse\nNota');
  assert.match(JSON.parse(requests.at(-1).options.body).query, /voiceActors\(language: JAPANESE\)/);
  assert.equal(anime.cast[0].name, 'Voz original');
  assert.equal(anime.cast[0].role, 'Personagem');
  assert.deepEqual(anime.episodeList, [{number:1}, {number:2}]);
  assert.equal(requests.some(({url}) => url.hostname === 'api.ani.zip'), false);
  assert.deepEqual((await animeSeasons(2)).map(item => item.id), [1, 2, 3, 4]);
  assert.deepEqual((await animeEpisodeTitles(21)).items, [
    {number:1, title:'First episode'}, {number:62, title:'Episode 62'}
  ]);
  assert.deepEqual((await animeEpisodeTitles(22, 202)).items, [{number:1, title:'New Surge'}]);
  await assert.rejects(animeEpisodeTitles(22, 201), /outra temporada/);
  await assert.rejects(animeEpisodeTitles(23), /outra temporada/);
  aniZipUnavailable = true;
  await assert.rejects(animeEpisodeTitles(21), /AniZip/);
  assert.equal(await kitsuAnimeId(31964), 900);
  assert.deepEqual((await kitsuEpisodeTitles(900, 1)).items, [{number:1, title:'Título em inglês'}]);
  assert.deepEqual(await kitsuEpisodeTitles(900, 2), {
    items:[{number:21, title:'Título em inglês'}], more:true
  });
  assert.deepEqual((await details('anime', 1, [])).episodeList, anime.episodeList);
  await writeFile(env, 'TMDB_API_KEY=chave\n');
  await popular('movie', [env]);
  assert.equal(requests.at(-1).url.searchParams.get('api_key'), 'chave');
  await assert.rejects(popular('movie', []), /Configuração/);
  const saved = join(folder, 'profile', 'tmdb.env');
  assert.equal((await config([saved])).configured, false);
  assert.deepEqual(await saveKey('a'.repeat(32), saved), {configured:true});
  await assert.rejects(saveKey('b'.repeat(32), saved), /recusou/);
  assert.deepEqual(await config([saved, env]), {configured:true});
  await popular('movie', [saved, env]);
  assert.equal(requests.at(-1).url.searchParams.get('api_key'), 'a'.repeat(32));
});
