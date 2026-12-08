import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import DetailPage from './detail.jsx';
import CatalogPage from './discover.jsx';
import './style.css';

const categories = [
  { type: 'movie', name: 'Filmes', heading: 'Filmes em alta esta semana' },
  { type: 'tv', name: 'Séries', heading: 'Séries em alta esta semana' },
  { type: 'anime', name: 'Anime', heading: 'Animes em alta' }
];
const api = window.cinema;
const dateFormat = new Intl.DateTimeFormat('pt-PT', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

function label(type) {
  return categories.find(category => category.type === type).name;
}

function Poster({ item, select, showScore = false }) {
  const [unavailable, setUnavailable] = useState(false);
  return (
    <button className="card" onClick={() => select(item)}>
      <span className="poster">
        <span className="placeholder" aria-hidden="true">CL</span>
        {item.poster && !unavailable &&
          <img src={item.poster} alt="" loading="lazy" decoding="async" onError={() => setUnavailable(true)} />}
        <span className="play-indicator" aria-hidden="true">▶</span>
      </span>
      <span className="card-title">{item.title || 'Sem título'}</span>
      <small>
        {item.date?.length === 10 ? dateFormat.format(new Date(item.date + 'T00:00:00Z')) : item.date?.slice(0, 4) || label(item.type)}
        {showScore && Number.isFinite(item.score) && ' · ' + item.score.toLocaleString('pt-PT', { maximumFractionDigits: 1 }) + '/10'}
      </small>
    </button>
  );
}

function Shelf({ category, data, select, openCatalog }) {
  return (
    <section className="shelf" aria-labelledby={'shelf-' + category.type}>
      <div className="section-head">
        <h2 id={'shelf-' + category.type}>{category.heading}</h2>
        <button onClick={() => openCatalog(category)}>Ver catálogo de {category.name.toLocaleLowerCase('pt-PT')}</button>
      </div>
      {!data && <p role="status">A carregar…</p>}
      {data?.error && <p className="notice" role="status">{data.error}</p>}
      {data?.items?.length === 0 && <p role="status">Nenhum título encontrado.</p>}
      {!!data?.items?.length && <div className="shelf-grid">
        {data.items.map(item => <Poster key={item.id} item={item} select={select} />)}
      </div>}
    </section>
  );
}

function TmdbSettings({ config, onSaved }) {
  const [key, setKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const state = await api.saveKey(key);
      setKey('');
      onSaved(state);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setSaving(false);
    }
  }

  return <section className="config" aria-labelledby="tmdb-heading">
    <h2 id="tmdb-heading">Configuração TMDB</h2>
    <p role="status">{config.configured ? 'Já tens uma credencial configurada.' : config.error}</p>
    <form onSubmit={save}>
      <label htmlFor="tmdb-key">Chave de API v3 do TMDB</label>
      <input id="tmdb-key" type="password" autoComplete="off" spellCheck={false} required
        value={key} onChange={event => setKey(event.target.value)} disabled={saving} />
      <button className="primary" disabled={saving}>{saving ? 'A validar…' : 'Guardar chave'}</button>
    </form>
    {error && <p role="alert">{error}</p>}
  </section>;
}

function App() {
  const [shelves, setShelves] = useState({});
  const [revision, refresh] = useState(0);
  const [query, setQuery] = useState('');
  const [type, setType] = useState('movie');
  const [search, setSearch] = useState(null);
  const [chosen, setChosen] = useState(null);
  const [catalog, setCatalog] = useState(null);
  const [config, setConfig] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const queryRef = useRef(0);
  const catalogScroll = useRef(0);

  function openTitle(item) {
    catalogScroll.current = window.scrollY;
    setChosen(item);
  }

  function closeTitle() {
    setChosen(null);
    requestAnimationFrame(() => window.scrollTo(0, catalogScroll.current));
  }

  useEffect(() => {
    if (chosen) window.scrollTo(0, 0);
  }, [chosen]);

  useEffect(() => {
    let active = true;
    api.config().then(state => {
      if (!active) return;
      setConfig(state);
      if (!state.configured) setSettingsOpen(true);
    }, () => {
      if (!active) return;
      setConfig({ configured: false, error: 'Não foi possível verificar a configuração do TMDB.' });
      setSettingsOpen(true);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    setShelves({});
    async function loadShelves() {
      for (const { type } of categories) {
        if (!active) return;
        const data = await api.popular(type).then(items => ({ items }), error => ({ error: error.message }));
        if (active) setShelves(current => ({ ...current, [type]: data }));
      }
    }
    loadShelves();
    return () => { active = false; };
  }, [revision]);

  async function find(term, kind, page) {
    setChosen(null);
    setCatalog(null);
    const id = ++queryRef.current;
    setSearch(previous => ({
      term, kind, page, loading: true, items: page === 1 ? [] : previous.items, more: false
    }));
    try {
      const result = await api.search(kind, term, page);
      if (id !== queryRef.current) return;
      setSearch(previous => ({
        ...previous, loading: false, items: [...previous.items, ...result.items], more: result.more
      }));
    } catch (error) {
      if (id !== queryRef.current) return;
      setSearch(previous => ({
        ...previous, loading: false, error: error.message, more: page > 1, page: page - 1
      }));
    }
  }

  function goHome() {
    queryRef.current++;
    setChosen(null);
    setSearch(null);
    setCatalog(null);
    setQuery('');
  }

  return <>
    <header className="topbar">
      <button className="brand" onClick={goHome}><img src="./icon.png" alt="" />cinelocal</button>
      <form className="search" role="search" onSubmit={event => {
        event.preventDefault();
        if (query.trim()) find(query.trim(), type, 1);
      }}>
        <select aria-label="Categoria" value={type} onChange={event => setType(event.target.value)}>
          {categories.map(category => <option key={category.type} value={category.type}>{category.name}</option>)}
        </select>
        <input aria-label="Título" type="search" placeholder="Pesquisar por título…" value={query} onChange={event => setQuery(event.target.value)} maxLength={200} required />
        <button className="primary">Pesquisar</button>
      </form>
      <button className="settings" disabled={!config} onClick={() => setSettingsOpen(open => !open)}
        aria-expanded={settingsOpen}>Configuração</button>
    </header>
    <main>
      {settingsOpen && config && <TmdbSettings config={config} onSaved={state => {
        setConfig(state);
        goHome();
        refresh(value => value + 1);
      }} />}
      {catalog && <div hidden={!!chosen}>
        <CatalogPage key={catalog.type} category={catalog} close={goHome}
          renderItem={item => <Poster key={item.id} item={item} select={openTitle} showScore />} />
      </div>}
      {chosen ? <DetailPage key={chosen.type + chosen.id} item={chosen} close={closeTitle} /> : catalog ? null : search ? <section className="search-results">
        <button className="back" onClick={goHome}>← Tendências</button>
        <h1>{search.term}</h1>
        <p className="category">{label(search.kind)}</p>
        {search.loading && <p role="status">A pesquisar…</p>}
        {search.error && <p role="alert" className="notice">{search.error}</p>}
        {!search.loading && !search.error && !search.items.length && <p>Nenhum resultado.</p>}
        <div className="grid">
          {search.items.map(item => <Poster key={item.id} item={item} select={openTitle} />)}
        </div>
        {search.more && <button className="more" onClick={() => find(search.term, search.kind, search.page + 1)}>Mais resultados</button>}
      </section> : <>
        <div className="section-head page-head">
          <h1>Tendências</h1>
          <button onClick={() => refresh(value => value + 1)}>Atualizar</button>
        </div>
        {categories.map(category => <Shelf key={category.type} category={category} data={shelves[category.type]} select={openTitle}
          openCatalog={entry => { setCatalog(entry); window.scrollTo(0, 0); }} />)}
      </>}
      <footer>Metadados de TMDB e AniList. Este produto utiliza a API do TMDB e não é endossado nem certificado pelo TMDB.</footer>
    </main>
  </>;
}

createRoot(document.getElementById('root')).render(<App />);
