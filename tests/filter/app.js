const scenario = location.pathname.slice(1);
const h = React.createElement;
const root = ReactDOM.createRoot(document.getElementById('root'));
const status = scenario === 'F01' ? null : scenario === 'F03' ? 'abc' : '0';
const query = status === null || scenario === 'drop-zero' ? '' : '?status=' + status;

function Filter({ rows, field }) {
  const label = scenario === 'selector' ? 'Renamed' : 'Results';
  return h('main', {
    'data-build': scenario === 'old-build' ? 'demo-v0' : 'demo-v1',
    'data-role': 'guest', 'data-dataset': 'AB',
  }, h('h1', null, 'Status: ' + (status ?? 'all')),
  h('section', { 'data-ready': true }, field ? h('p', { role: 'alert' }, field)
    : rows.length ? h('ul', { 'aria-label': label }, rows.map(name => h('li', { key: name }, name)))
      : h('p', null, 'No matches')));
}

root.render(h('p', { role: 'status' }, 'Loading'));
fetch((scenario === 'wrong-api' ? '/wrong' : '/api') + query)
  .then(response => response.json())
  .then(payload => root.render(h(Filter, payload)))
  .catch(() => root.render(h('p', { role: 'alert' }, 'Request failed')));
