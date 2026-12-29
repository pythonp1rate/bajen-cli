// BAJEN: tables. CSV files and answers from a database are shown with this. Click a column's name to sort.

// Splits CSV text into rows. Values can be "in quotes", with commas and new lines inside.
window.parseCsv = function (text, sep = ',', most = Infinity) {
  const rows = [];
  let row = [], value = '', quoted = false, i = 0;
  const end = () => { row.push(value); value = ''; };
  for (; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') value += c;
      else if (text[i + 1] === '"') { value += '"'; i++; } else quoted = false;
    } else if (c === '"' && !value) quoted = true;
    else if (c === sep) end();
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      end();
      if (row.length > 1 || row[0]) rows.push(row);
      row = [];
      if (rows.length >= most) return { rows, more: i < text.length - 1 };
    } else value += c;
  }
  if (value || row.length) { end(); rows.push(row); }
  return { rows, more: false };
};
window.csvSeparator = (text, file) => {
  if (/\.tsv$/i.test(file)) return '\t';
  const line = text.slice(0, 5000).split('\n')[0].replace(/"[^"]*"/g, '');
  return [',', ';', '\t', '|'].map((s) => [line.split(s).length, s]).sort((a, b) => b[0] - a[0])[0][1];
};

window.drawTable = function (into, { columns, rows, empty }) {
  let sorted = null; // { column, down }
  const isNumber = columns.map((_, c) => { const v = rows.map((r) => r[c]).filter((x) => x !== '' && x !== null && x !== undefined); return v.length > 0 && v.every((x) => /^-?[\d\s]*[.,]?\d+(e[+-]?\d+)?$/i.test(x)); });
  function draw() {
    into.innerHTML = '';
    const table = document.createElement('table');
    table.className = 'data-table';
    const head = table.createTHead().insertRow();
    head.appendChild(Object.assign(document.createElement('th'), { className: 'row-number' }));
    columns.forEach((name, c) => {
      const th = head.appendChild(document.createElement('th'));
      const b = th.appendChild(Object.assign(document.createElement('button'), { textContent: name + (sorted && sorted.column === c ? (sorted.down ? ' \u2193' : ' \u2191') : ''), title: 'Sort' }));
      b.addEventListener('click', () => { sorted = sorted && sorted.column === c ? (sorted.down ? null : { column: c, down: true }) : { column: c, down: false }; draw(); });
    });
    const body = table.createTBody();
    let list = rows.map((r, i) => [r, i + 1]);
    if (sorted) {
      const { column: c, down } = sorted;
      const number = (v) => parseFloat(String(v).replace(/\s/g, '').replace(',', '.'));
      list.sort(([a], [b]) => {
        if ((a[c] ?? '') === '' || (b[c] ?? '') === '') return ((a[c] ?? '') === '') - ((b[c] ?? '') === ''); // empty ones last
        return (isNumber[c] ? number(a[c]) - number(b[c]) : String(a[c]).localeCompare(String(b[c]), undefined, { numeric: true })) * (down ? -1 : 1);
      });
    }
    for (const [r, n] of list) {
      const tr = body.insertRow();
      tr.insertCell().textContent = n;
      tr.cells[0].className = 'row-number';
      for (let c = 0; c < columns.length; c++) {
        const td = tr.insertCell();
        const v = r[c];
        if (v === null) { td.textContent = 'null'; td.className = 'is-null'; } else { td.textContent = v === undefined ? '' : v.length > 300 ? `${v.slice(0, 300)}\u2026` : v; if (v && v.length > 30) td.title = v.slice(0, 2000); }
        if (isNumber[c]) td.classList.add('is-number');
      }
    }
    into.appendChild(table);
    if (!rows.length) into.appendChild(Object.assign(document.createElement('div'), { className: 'quick-note', textContent: empty || 'No rows' }));
  }
  draw();
};
window.drawCsv = function (into, text, file) {
  const MOST = 3000;
  const { rows, more } = window.parseCsv(text.replace(/^\ufeff/, ''), window.csvSeparator(text, file), MOST + 1);
  const width = Math.max(0, ...rows.map((r) => r.length));
  const columns = Array.from({ length: width }, (_, i) => (rows[0] && rows[0][i]) || `column ${i + 1}`);
  window.drawTable(into, { columns, rows: rows.slice(1), empty: 'This file has no rows' });
  if (more) into.prepend(Object.assign(document.createElement('div'), { className: 'quick-note', textContent: `Only the first ${MOST} rows show here` }));
};
