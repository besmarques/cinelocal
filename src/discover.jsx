import { useEffect, useRef, useState } from 'react';

const api = window.cinema;
const defaultFilters = { genre: '', year: '', score: '' };
const scores = [5, 6, 7, 8, 9];
const currentYear = new Date().getFullYear();

export default function CatalogPage({ category, close, renderItem }) {
  const [filters, setFilters] = useState(defaultFilters);
  const [applied, setApplied] = useState(defaultFilters);
  const [genres, setGenres] = useState([]);
  const [genreError, setGenreError] = useState('');
  const [result, setResult] = useState({ items: [], page: 0, more: false });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const request = useRef(0);

  async function load(values, page) {
    const id = ++request.current;
    setLoading(true);
    setError('');
    if (page === 1) setResult({ items: [], page: 0, more: false });
    try {
      const data = await api.discover(category.type, {
        genre: values.genre, year: values.year ? Number(values.year) : null,
        score: values.score ? Number(values.score) : null
      }, page);
      if (id !== request.current) return;
      setResult(previous => ({
        items: page === 1 ? data.items : [...previous.items, ...data.items],
        page, more: data.more
      }));
    } catch (failure) {
      if (id === request.current) setError(failure.message);
    } finally {
      if (id === request.current) setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    async function initialLoad() {
      await load(defaultFilters, 1);
      if (!active) return;
      try {
        const options = await api.genres(category.type);
        if (active) setGenres(options.sort((a, b) => a.name.localeCompare(b.name, 'pt-PT')));
      } catch {
        if (active) setGenreError('Não foi possível carregar os géneros.');
      }
    }
    initialLoad();
    return () => { active = false; request.current++; };
  }, [category.type]);

  function apply(values) {
    setFilters(values);
    setApplied(values);
    load(values, 1);
  }

  return <section aria-labelledby="catalog-heading">
    <button className="back" onClick={close}>← Tendências</button>
    <h1 id="catalog-heading" className="catalog-heading">{category.name}</h1>
    <form className="catalog-filters" onSubmit={event => {
      event.preventDefault();
      apply(filters);
    }}>
      <label>Género
        <select value={filters.genre} disabled={genres.length === 0}
          onChange={event => setFilters({ ...filters, genre: event.target.value })}>
          <option value="">Todos os géneros</option>
          {genres.map(genre => <option key={genre.id} value={genre.id}>{genre.name}</option>)}
        </select>
      </label>
      <label>Ano de estreia
        <input type="number" min="1800" max={currentYear + 5} placeholder="Todos os anos"
          value={filters.year} onChange={event => setFilters({ ...filters, year: event.target.value })} />
      </label>
      <label>Classificação mínima
        <select value={filters.score} onChange={event => setFilters({ ...filters, score: event.target.value })}>
          <option value="">Qualquer classificação</option>
          {scores.map(score => <option key={score} value={score}>{score}/10 ou mais</option>)}
        </select>
      </label>
      <button className="primary">Aplicar filtros</button>
      {Object.values(filters).some(Boolean) && <button type="button" onClick={() => apply(defaultFilters)}>Limpar</button>}
    </form>
    {genreError && <p role="status">{genreError}</p>}
    {!!result.items.length && <div className="grid">{result.items.map(renderItem)}</div>}
    {loading && <p className="catalog-status" role="status">A carregar títulos…</p>}
    {!loading && !error && !result.items.length && <p role="status">
      {result.more ? 'Ainda não há resultados nas páginas consultadas.' : 'Nenhum título corresponde aos filtros.'}
    </p>}
    {error && <div className="notice catalog-status">
      <p role="alert">{error}</p>
      <button onClick={() => load(applied, result.page + 1)}>Tentar novamente</button>
    </div>}
    {!loading && !error && result.more && <button className="more"
      onClick={() => load(applied, result.page + 1)}>Ver mais títulos</button>}
  </section>;
}
