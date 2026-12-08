import { useEffect, useState } from 'react';

const api = window.cinema;

export default function DetailPage({ item, close }) {
  const [animeSeason, setAnimeSeason] = useState(item);
  const [detailReady, setDetailReady] = useState(false);
  const [seasonOptions, setSeasonOptions] = useState(null);
  const [seasonError, setSeasonError] = useState('');
  const [request, retry] = useState(0);

  useEffect(() => {
    if (item.type !== 'anime' || !detailReady) return;
    let active = true;
    api.animeSeasons(item.id).then(
      list => { if (active) setSeasonOptions(list); },
      error => { if (active) setSeasonError(error.message); }
    );
    return () => { active = false; };
  }, [item, detailReady, request]);

  return <TitleDetail key={animeSeason.id} item={animeSeason} close={close} onReady={setDetailReady}
    animeSeasons={seasonOptions} selectSeason={setAnimeSeason} seasonError={seasonError}
    retryAnimeSeasons={() => { setSeasonError(''); retry(value => value + 1); }} />;
}

function TitleDetail({ item, close, onReady, animeSeasons, selectSeason, seasonError, retryAnimeSeasons }) {
  const [detail, setDetail] = useState(null);
  const [detailError, setDetailError] = useState('');
  const [detailRequest, retryDetail] = useState(0);
  const [season, setSeason] = useState(null);
  const [seasonResult, setSeasonResult] = useState(null);
  const [seasonRequest, retrySeason] = useState(0);
  const [audio, setAudio] = useState('sub');
  const [playing, setPlaying] = useState(null);
  const [playError, setPlayError] = useState('');
  const [animeResult, setAnimeResult] = useState(null);
  const [titleRequest, retryTitles] = useState(0);
  const { type, id } = item;

  useEffect(() => {
    let active = true;
    api.details(type, id).then(data => {
      if (!active) return;
      setDetail(data);
      onReady(true);
      const initial = data.seasons?.find(entry => entry.number > 0) ?? data.seasons?.[0];
      setSeason(initial?.number ?? null);
    }, error => {
      if (active) setDetailError(error.message);
    });
    return () => { active = false; };
  }, [type, id, detailRequest, onReady]);

  useEffect(() => {
    if (season === null) return;
    let active = true;
    api.episodes(id, season).then(
      list => { if (active) setSeasonResult({ list }); },
      error => { if (active) setSeasonResult({ error: error.message }); }
    );
    return () => { active = false; };
  }, [id, season, seasonRequest]);

  useEffect(() => {
    if (type !== 'anime' || !detail || detail.aired === 0) return;
    const entries = new Map(detail.episodeList.map(entry => [entry.number, entry]));
    const needsTitles = () => detail.aired === null || [...entries.values()].some(entry => !entry.title);
    if (!needsTitles()) return;

    let active = true;
    const episodeList = () => [...entries.values()].sort((a, b) => a.number - b.number);

    async function loadPages(fetchPage) {
      for (let page = 1; active; page++) {
        const result = await fetchPage(page);
        if (!active) return;
        for (const entry of result.items) {
          if (detail.aired !== null && entry.number > detail.aired) continue;
          if (!entries.get(entry.number)?.title) entries.set(entry.number, entry);
        }
        setAnimeResult({ list: episodeList(), loading: true });
        if (!result.more || !needsTitles()) return;
        await new Promise(resolve => setTimeout(resolve, 400));
      }
    }

    async function loadTitles() {
      const failures = [];
      setAnimeResult({ list: episodeList(), loading: true });
      try {
        await loadPages(() => api.animeEpisodeTitles(id, detail.malId));
      } catch (error) {
        failures.push(error.message);
      }
      if (active && detail.malId && needsTitles()) {
        try {
          const kitsuId = await api.kitsuAnimeId(detail.malId);
          if (kitsuId && active) await loadPages(page => api.kitsuEpisodeTitles(kitsuId, page));
        } catch (error) {
          failures.push(error.message);
        }
      }
      if (active) setAnimeResult({ list: episodeList(), failures: needsTitles() ? failures : [] });
    }

    loadTitles();
    return () => { active = false; };
  }, [detail, id, type, titleRequest]);

  async function play(episode) {
    setPlayError('');
    setPlaying(episode ?? 0);
    try {
      await api.play({ type, id, title: detail?.title || item.title, season, episode, audio });
    } catch (error) {
      setPlayError(error.message);
    } finally {
      setPlaying(null);
    }
  }

  const media = { ...item, ...detail };
  const episodes = type === 'tv' ? seasonResult?.list : animeResult?.list ?? detail?.episodeList;
  const unavailable = type === 'tv' ? detail?.seasons.length === 0 || episodes?.length === 0 : episodes?.length === 0;
  const metadata = [media.date?.slice(0, 4), ...(media.genres || []), media.runtime && media.runtime + ' min']
    .filter(Boolean).join(' · ');

  return <article className="detail-page">
    <button className="back" onClick={close}>← Voltar</button>
    <header className="detail-header">
      {media.poster && <img className="detail-poster" src={media.poster} alt="" />}
      <div>
        <h1>{media.title || item.title || 'Sem título'}</h1>
        {metadata && <p className="category">{metadata}</p>}
        {media.overview && <p className="synopsis">{media.overview}</p>}
        {type === 'movie' && <button className="primary" disabled={playing !== null} onClick={() => play()}>
          {playing !== null ? 'A abrir…' : 'Reproduzir filme'}
        </button>}
      </div>
    </header>
    {!detail && !detailError && <p role="status">A carregar detalhes…</p>}
    {detailError && <div className="notice">
      <p role="alert">{detailError}</p>
      <button onClick={() => { setDetailError(''); retryDetail(count => count + 1); }}>Tentar novamente</button>
    </div>}
    {playError && <p role="alert" className="notice">{playError}</p>}
    {!!detail?.cast.length && <section className="detail-cast" aria-labelledby="cast-heading">
      <h2 id="cast-heading">{type === 'anime' ? 'Vozes originais' : 'Elenco'}</h2>
      <ul className="cast-list">
        {detail.cast.map(actor => <li key={actor.id}>
          <div className="cast-portrait" aria-hidden="true">
            {actor.image && <img src={actor.image} alt="" loading="lazy" decoding="async"
              onError={event => { event.currentTarget.hidden = true; }} />}
          </div>
          <strong>{actor.name}</strong>
          {actor.role && <small>{actor.role}</small>}
        </li>)}
      </ul>
    </section>}
    {detail && type !== 'movie' && <section aria-labelledby="episodes-heading">
      <div className="section-head episode-heading">
        <h2 id="episodes-heading">Episódios</h2>
        {type === 'tv' && detail.seasons.length > 0 && <select aria-label="Temporada" value={season ?? ''} onChange={event => {
          setSeasonResult(null);
          setPlayError('');
          setSeason(Number(event.target.value));
        }}>
          {detail.seasons.map(entry => <option key={entry.number} value={entry.number}>
            {'Temporada ' + entry.number}
          </option>)}
        </select>}
        {type === 'anime' && animeSeasons?.length > 1 && <select aria-label="Temporada do anime" value={id} onChange={event => {
          const entry = animeSeasons.find(option => option.id === Number(event.target.value));
          if (entry) selectSeason(entry);
        }}>
          {animeSeasons.map((entry, index) => <option key={entry.id} value={entry.id}>
            {'Temporada ' + (index + 1)}
          </option>)}
        </select>}
        {type === 'anime' && !!episodes?.length && <select aria-label="Áudio" value={audio} onChange={event => setAudio(event.target.value)}>
          <option value="sub">Legendado</option><option value="dub">Dobrado</option>
        </select>}
      </div>
      {type === 'anime' && !animeSeasons && !seasonError && <p role="status">A procurar temporadas…</p>}
      {seasonError && <div className="notice">
        <p role="alert">{seasonError}</p>
        <button onClick={retryAnimeSeasons}>Voltar a procurar temporadas</button>
      </div>}
      {type === 'tv' && season !== null && !seasonResult && <p role="status">A carregar episódios…</p>}
      {seasonResult?.error && <div className="notice">
        <p role="alert">{seasonResult.error}</p>
        <button onClick={() => { setSeasonResult(null); retrySeason(count => count + 1); }}>Tentar novamente</button>
      </div>}
      {unavailable && <p role="status">O catálogo ainda não lista episódios para este título.</p>}
      {animeResult?.loading && <p role="status">A procurar os títulos em falta…</p>}
      {!!animeResult?.failures?.length && <div className="notice">
        <p role="status">{animeResult.failures.join(' ')}</p>
        <button onClick={() => retryTitles(count => count + 1)}>Voltar a procurar títulos</button>
      </div>}
      {!!episodes?.length && <ul className="episode-list">
        {episodes.map(episode => <li key={episode.number}>
          <div>
            <h3>{episode.number} - {episode.title || 'Título indisponível'}</h3>
            {(episode.date || episode.runtime) && <small>
              {[episode.date, episode.runtime && episode.runtime + ' min'].filter(Boolean).join(' · ')}
            </small>}
            {episode.overview && <p>{episode.overview}</p>}
          </div>
          <button className="primary" disabled={playing !== null} onClick={() => play(episode.number)}
            aria-label={'Reproduzir episódio ' + episode.number}>
            {playing === episode.number ? 'A abrir…' : '▶ Reproduzir'}
          </button>
        </li>)}
      </ul>}
    </section>}
  </article>;
}
