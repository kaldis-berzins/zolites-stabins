// Savieno lapu ar šo serveri. Nodrošina to pašu datubāzes saskarni, ko lapa lietoja Claude vidē.
{
  const call = async (method, path, body) => {
    const r = await fetch('api/games/' + path, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw { code: 'unavailable', message: 'HTTP ' + r.status };
    return r.json();
  };
  const snap = (id, data) => ({ id, exists: !!data, data: () => data ?? undefined, metadata: { fromCache: false } });
  const holders = {};
  const games = {
    doc: (id) => ({
      acquire: (o) => { holders[id] = o.holder; return call('POST', id + '/lease', o); },
      get: async () => snap(id, (await call('GET', id)).data),
      set: (data) => call('PUT', id, { holder: holders[id], data }),
    }),
    onSnapshot(next) {
      let known = {};
      const emit = () => next({ docs: Object.entries(known).map(([id, d]) => snap(id, d)), metadata: { fromCache: false } });
      const es = new EventSource('api/events'); // pēc pārtraukuma pieslēdzas pats
      es.addEventListener('all', (e) => { known = JSON.parse(e.data); emit(); });
      es.addEventListener('game', (e) => { const g = JSON.parse(e.data); known[g.id] = g.data; emit(); });
      return () => es.close();
    },
  };
  window.claude = { use: async (name) => (name === 'db' ? { collection: () => games } : null) };
}
