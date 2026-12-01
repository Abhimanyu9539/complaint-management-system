// Graph explorer: draws both LangGraph agents from the node tables in #architecture and shows what a
// selected node does. The tables stay the source of truth and the no-JS fallback.

const SVG_NS = 'http://www.w3.org/2000/svg';

// Node centres, mirroring the LangGraph drawings (graph.png, ticket_graph.png).
const LAYOUT = {
  chat: {
    width: 960, height: 620,
    lanes: [
      { label: 'Complaint lane', x: 6, y: 150, w: 330, h: 320 },
      { label: 'Lookup lane', x: 348, y: 150, w: 456, h: 320 },
    ],
    nodes: {
      input_guard: [470, 34], analyze_query: [470, 104], blocked_input: [890, 104],
      retrieve_policies: [92, 200], retrieve_cases: [256, 200], join_retrieval: [170, 270],
      generate: [100, 340], no_match: [262, 340], output_guard: [100, 410], add_caveat: [262, 410],
      lookup_retrieve_policies: [462, 200], lookup_retrieve_cases: [692, 200], lookup_join_retrieval: [576, 270],
      lookup_generate: [470, 340], lookup_no_match: [692, 340], lookup_guard: [470, 410], lookup_caveat: [692, 410],
      smalltalk: [890, 270],
      record_turn: [470, 520], compact_history: [470, 586],
    },
  },
  ticket: {
    width: 700, height: 540,
    lanes: [],
    nodes: {
      input_guard: [350, 34], classify_ticket: [150, 104], analyze_ticket: [470, 104],
      retrieve_policies: [380, 180], retrieve_cases: [580, 180], join_retrieval: [480, 254],
      find_precedents: [480, 326], draft_reply: [380, 400], ticket_no_match: [590, 400],
      ticket_output_guard: [380, 480],
    },
  },
};

// Edges from the graph code (graph.py, subgraphs/*.py, ticket_graph.py). Lanes are entered from
// analyze_query; every lane exit and the other branches end at record_turn.
const EDGES = {
  chat: [
    ['input_guard', 'analyze_query'], ['input_guard', 'blocked_input'],
    ['analyze_query', 'retrieve_policies'], ['analyze_query', 'retrieve_cases'],
    ['analyze_query', 'lookup_retrieve_policies'], ['analyze_query', 'lookup_retrieve_cases'],
    ['analyze_query', 'smalltalk'],
    ['retrieve_policies', 'join_retrieval'], ['retrieve_cases', 'join_retrieval'],
    ['join_retrieval', 'generate'], ['join_retrieval', 'no_match'],
    ['generate', 'output_guard'], ['output_guard', 'generate'], ['output_guard', 'add_caveat'],
    ['lookup_retrieve_policies', 'lookup_join_retrieval'], ['lookup_retrieve_cases', 'lookup_join_retrieval'],
    ['lookup_join_retrieval', 'lookup_generate'], ['lookup_join_retrieval', 'lookup_no_match'],
    ['lookup_generate', 'lookup_guard'], ['lookup_guard', 'lookup_caveat'],
    ['output_guard', 'record_turn'], ['add_caveat', 'record_turn'], ['no_match', 'record_turn'],
    ['lookup_guard', 'record_turn'], ['lookup_caveat', 'record_turn'], ['lookup_no_match', 'record_turn'],
    ['smalltalk', 'record_turn'], ['blocked_input', 'record_turn'],
    ['record_turn', 'compact_history'],
  ],
  ticket: [
    ['input_guard', 'classify_ticket'], ['input_guard', 'analyze_ticket'],
    ['analyze_ticket', 'retrieve_policies'], ['analyze_ticket', 'retrieve_cases'],
    ['retrieve_policies', 'join_retrieval'], ['retrieve_cases', 'join_retrieval'],
    ['join_retrieval', 'find_precedents'],
    ['find_precedents', 'draft_reply'], ['find_precedents', 'ticket_no_match'],
    ['draft_reply', 'ticket_output_guard'], ['ticket_output_guard', 'draft_reply'],
  ],
};

const GRAPHS = [
  { key: 'chat', table: '#nodes-chat', label: 'Chat graph (20 nodes)', other: 'ticket graph' },
  { key: 'ticket', table: '#nodes-ticket', label: 'Ticket graph (10 nodes)', other: 'chat graph' },
];

const ROLE_TEXT = {
  main: 'Main model: the prose a person reads',
  cheap: 'Cheap model: structured output',
  rules: 'Deterministic checks, with an optional model judge',
  reranker: 'Embeddings and the reranker',
  embeddings: 'Embeddings',
  none: 'No model call',
};

const GROUP_TEXT = {
  parent: 'Parent graph',
  complaint: 'Complaint lane',
  lookup: 'Lookup lane',
  ticket: 'Ticket graph',
};

const NODE_H = 34;
const CHAR_W = 7.3;

function el(name, attrs = {}, parent) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (parent) parent.appendChild(node);
  return node;
}

function readRows(selector) {
  return [...document.querySelectorAll(`${selector} tbody tr[data-node]`)].map((tr) => {
    const cells = tr.querySelectorAll('td');
    return {
      name: tr.dataset.node,
      role: tr.dataset.role,
      shared: tr.dataset.shared === 'true',
      group: tr.dataset.group,
      what: cells[2].textContent.trim(),
      model: cells[3].textContent.trim(),
    };
  });
}

function nodeWidth(name) {
  return Math.round(name.length * CHAR_W + 26);
}

function edgePath([x1, y1, w1], [x2, y2, w2]) {
  if (y2 < y1) {
    // The guard's retry loops back up the left side.
    const a = x1 - w1 / 2;
    const b = x2 - w2 / 2;
    return `M${a} ${y1} C${a - 44} ${y1}, ${b - 44} ${y2}, ${b} ${y2}`;
  }
  if (y2 === y1) {
    const dir = x2 > x1 ? 1 : -1;
    return `M${x1 + (dir * w1) / 2} ${y1} H${x2 - (dir * w2) / 2}`;
  }
  const top = y1 + NODE_H / 2;
  const bottom = y2 - NODE_H / 2;
  const mid = (top + bottom) / 2;
  return `M${x1} ${top} C${x1} ${mid}, ${x2} ${mid}, ${x2} ${bottom}`;
}

function drawGraph(key, rows, onSelect) {
  const layout = LAYOUT[key];
  const svg = el('svg', {
    viewBox: `0 0 ${layout.width} ${layout.height}`,
    class: 'explorer__svg',
    role: 'group',
    'aria-label': key === 'chat' ? 'Chat graph nodes' : 'Ticket graph nodes',
  });
  const defs = el('defs', {}, svg);
  const marker = el('marker', {
    id: `ex-arrow-${key}`, viewBox: '0 0 10 10', refX: '9', refY: '5',
    markerWidth: '6', markerHeight: '6', orient: 'auto-start-reverse',
  }, defs);
  el('path', { d: 'M0 0 L10 5 L0 10 z', class: 'explorer__arrowhead' }, marker);

  for (const lane of layout.lanes) {
    el('rect', { x: lane.x, y: lane.y, width: lane.w, height: lane.h, rx: 14, class: 'explorer__lane' }, svg);
    const label = el('text', { x: lane.x + 14, y: lane.y + 20, class: 'explorer__lane-label' }, svg);
    label.textContent = lane.label;
  }

  const geometry = Object.fromEntries(
    rows.map((r) => [r.name, [...layout.nodes[r.name], nodeWidth(r.name)]]),
  );
  const edges = el('g', { class: 'explorer__edges' }, svg);
  for (const [from, to] of EDGES[key]) {
    el('path', { d: edgePath(geometry[from], geometry[to]), 'marker-end': `url(#ex-arrow-${key})` }, edges);
  }

  const nodes = rows.map((row) => {
    const [x, y, w] = geometry[row.name];
    const g = el('g', {
      class: `node node--${row.role}${row.shared ? ' node--shared' : ''}`,
      'data-node': row.name,
      tabindex: '0',
      role: 'button',
      'aria-label': row.name,
      'aria-pressed': 'false',
    }, svg);
    if (row.shared) {
      el('rect', { x: x - w / 2 - 4, y: y - NODE_H / 2 - 4, width: w + 8, height: NODE_H + 8, rx: 12, class: 'node__ring' }, g);
    }
    el('rect', { x: x - w / 2, y: y - NODE_H / 2, width: w, height: NODE_H, rx: 9, class: 'node__box' }, g);
    const text = el('text', { x, y: y + 4, 'text-anchor': 'middle', class: 'node__label' }, g);
    text.textContent = row.name;
    g.addEventListener('click', () => onSelect(row, g));
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onSelect(row, g);
      }
    });
    return g;
  });
  return { svg, nodes };
}

function renderDetail(panel, row, other) {
  panel.replaceChildren();
  const title = document.createElement('p');
  title.className = 'explorer__name';
  const code = document.createElement('code');
  code.textContent = row.name;
  title.append(code);
  const group = document.createElement('p');
  group.className = 'explorer__group';
  group.textContent = GROUP_TEXT[row.group] ?? '';
  const what = document.createElement('p');
  what.className = 'explorer__what';
  what.textContent = row.what;
  const meta = document.createElement('dl');
  meta.className = 'explorer__meta';
  const add = (term, value) => {
    const dt = document.createElement('dt');
    dt.textContent = term;
    const dd = document.createElement('dd');
    dd.textContent = value;
    meta.append(dt, dd);
  };
  add('Model', `${row.model}. ${ROLE_TEXT[row.role] ?? ''}`.trim());
  if (row.shared) add('Shared', `Shared with the ${other}: the same node runs in both agents.`);
  panel.append(title, group, what, meta);
}

export function initExplorer(root) {
  const detail = document.createElement('div');
  detail.id = 'node-detail';
  detail.className = 'explorer__detail';
  detail.setAttribute('aria-live', 'polite');

  const tablist = document.createElement('div');
  tablist.className = 'explorer__tabs';
  tablist.setAttribute('role', 'tablist');
  tablist.setAttribute('aria-label', 'LangGraph agents');

  const stage = document.createElement('div');
  stage.className = 'explorer__stage';

  const views = GRAPHS.map((graph, i) => {
    const rows = readRows(graph.table);
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.id = `explorer-tab-${graph.key}`;
    tab.className = 'explorer__tab';
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', `explorer-panel-${graph.key}`);
    tab.textContent = graph.label;
    tablist.append(tab);

    const panel = document.createElement('div');
    panel.id = `explorer-panel-${graph.key}`;
    panel.className = 'explorer__panel';
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', tab.id);
    const view = { graph, rows, tab, panel, selected: null };
    const { svg, nodes } = drawGraph(graph.key, rows, (row, g) => select(view, row, g));
    view.nodes = nodes;
    panel.append(svg);
    stage.append(panel);
    tab.addEventListener('click', () => show(i));
    return view;
  });

  function select(view, row, g) {
    for (const n of view.nodes) n.setAttribute('aria-pressed', String(n === g));
    view.selected = row;
    renderDetail(detail, row, view.graph.other);
  }

  function show(index) {
    views.forEach((view, i) => {
      const active = i === index;
      view.tab.setAttribute('aria-selected', String(active));
      view.tab.tabIndex = active ? 0 : -1;
      view.panel.hidden = !active;
    });
    const view = views[index];
    const row = view.selected ?? view.rows[0];
    select(view, row, view.nodes[view.rows.indexOf(row)]);
  }

  tablist.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const current = views.findIndex((v) => v.tab.getAttribute('aria-selected') === 'true');
    const next = (current + (e.key === 'ArrowRight' ? 1 : views.length - 1)) % views.length;
    show(next);
    views[next].tab.focus();
  });

  const legend = document.createElement('ul');
  legend.className = 'explorer__legend';
  for (const [role, text] of [['main', 'Main model'], ['cheap', 'Cheap model'], ['reranker', 'Retrieval'], ['rules', 'Checks'], ['none', 'No model']]) {
    const li = document.createElement('li');
    li.className = `legend legend--${role}`;
    li.textContent = text;
    legend.append(li);
  }
  const sharedLi = document.createElement('li');
  sharedLi.className = 'legend legend--shared';
  sharedLi.textContent = 'Shared by both agents';
  legend.append(sharedLi);

  const body = document.createElement('div');
  body.className = 'explorer__body';
  body.append(stage, detail);
  root.append(tablist, body, legend);
  show(0);
  root.hidden = false;

  // The tables stay on the page for reference, closed now that the explorer covers them.
  for (const d of document.querySelectorAll('#architecture details.graph')) d.open = false;
}

const root = document.getElementById('explorer');
if (root) initExplorer(root);
