// High Cheers play option editor for the WebUI pages "play options" (profile tab) and "option defaults".
// The fields, their sections, value names and ranges come from the server (handler/options.ts, pnmOptionFields).
(function () {
  if (window.PopnOptions) return;

  const css = `
  .po-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem; align-items: start; }
  .po-bottom { margin-top: 1rem; padding-top: .25rem; padding-bottom: .25rem; }
  .po-bottom .po-row { border-top: 0; }
  .po-group { background: #fff; border: 1px solid #e6e8ef; border-radius: 10px; padding: .25rem 1rem .5rem; }
  .po-group h4 { font-size: .8rem; font-weight: 700; color: #7a8299; letter-spacing: .04em; margin: .6rem 0 .2rem; }
  .po-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .4rem .75rem; padding: .55rem 0; border-top: 1px solid #f1f2f6; min-height: 3rem; }
  .po-group h4 + .po-row { border-top: 0; }
  .po-label { font-weight: 600; color: #2b3045; line-height: 1.25; flex: 1 1 13rem; min-width: 0; display: flex; align-items: center; gap: .6rem; }
  .po-label > div { min-width: 0; }
  .po-icon { position: relative; width: 4.3rem; height: 4rem; flex-shrink: 0; }
  .po-icon img { position: absolute; display: block; }
  .po-icon .po-icon-base { inset: 0; width: 100%; height: 100%; }
  .po-icon .po-icon-value { left: 12%; top: 30%; width: 76%; height: 52%; object-fit: contain; }
  .po-icon.is-empty { width: 4.3rem; height: 1rem; }
  .po-label small { display: block; font-weight: 400; color: #9aa1b4; font-size: .72rem; margin-top: .1rem; }
  .po-label .po-default { display: inline-block; font-size: .65rem; font-weight: 600; color: #8a90a6; background: #f1f2f6; border-radius: 4px; padding: 0 .3rem; margin-left: .35rem; vertical-align: middle; }
  .po-control { display: flex; align-items: center; gap: .5rem; margin-left: auto; justify-content: flex-end; }
  .po-seg { display: inline-flex; border: 1px solid #d5d9e4; border-radius: 8px; overflow: hidden; }
  .po-seg button { white-space: nowrap; border: 0; background: #fff; color: #4a5068; font-size: .78rem; font-weight: 600; padding: .38rem .6rem; cursor: pointer; border-left: 1px solid #e3e6ee; }
  .po-seg button:first-child { border-left: 0; }
  .po-seg button.is-on { background: #3e56c4; color: #fff; }
  .po-step { display: inline-flex; align-items: center; border: 1px solid #d5d9e4; border-radius: 8px; overflow: hidden; }
  .po-step button { border: 0; background: #f6f7fb; width: 2rem; height: 2rem; font-size: 1rem; color: #4a5068; cursor: pointer; }
  .po-step button:hover { background: #e9ecf6; }
  .po-step input { border: 0; width: 4.2rem; height: 2rem; text-align: center; font-weight: 700; color: #2b3045; font-size: .9rem; -moz-appearance: textfield; }
  .po-step input::-webkit-outer-spin-button, .po-step input::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
  .po-step.is-disabled { opacity: .4; pointer-events: none; }
  .po-switch { position: relative; width: 2.6rem; height: 1.5rem; flex-shrink: 0; }
  .po-switch input { opacity: 0; width: 0; height: 0; }
  .po-switch span { position: absolute; inset: 0; background: #d5d9e4; border-radius: 1rem; transition: .15s; cursor: pointer; }
  .po-switch span:before { content: ''; position: absolute; width: 1.1rem; height: 1.1rem; left: .2rem; top: .2rem; background: #fff; border-radius: 50%; transition: .15s; box-shadow: 0 1px 2px rgba(0,0,0,.2); }
  .po-switch input:checked + span { background: #3e56c4; }
  .po-switch input:checked + span:before { transform: translateX(1.1rem); }
  .po-select select { border: 1px solid #d5d9e4; border-radius: 8px; padding: .35rem .5rem; font-size: .82rem; font-weight: 600; color: #2b3045; background: #fff; }
  .po-bar { position: sticky; bottom: 0; display: flex; align-items: center; gap: .75rem; justify-content: flex-end; padding: .75rem 0; margin-top: 1rem; background: linear-gradient(rgba(255,255,255,0), #fff 30%); }
  .po-bar .po-note { margin-right: auto; color: #8a90a6; font-size: .82rem; }
  .po-chip { display: inline-block; font-size: .72rem; font-weight: 600; color: #3e4560; background: #eef0f7; border-radius: 6px; padding: .1rem .45rem; margin: .1rem .25rem .1rem 0; white-space: nowrap; }
  .po-chip.is-speed { background: #3e56c4; color: #fff; }
  .po-sheet { display: inline-block; font-size: .72rem; font-weight: 700; border-radius: 6px; padding: .12rem .5rem; color: #fff; white-space: nowrap; }
  .po-sheet.s0 { background: #3a86d8; } .po-sheet.s1 { background: #3fae3a; } .po-sheet.s2 { background: #d6a000; } .po-sheet.s3 { background: #e2456f; }
  .po-table { width: 100%; border-collapse: collapse; }
  .po-table th { text-align: left; font-size: .75rem; color: #8a90a6; font-weight: 600; padding: .4rem .5rem; border-bottom: 1px solid #e6e8ef; }
  .po-table td { padding: .55rem .5rem; border-bottom: 1px solid #f1f2f6; vertical-align: middle; }
  .po-table tr:hover td { background: #fafbfe; }
  .po-table th.is-sortable { cursor: pointer; user-select: none; white-space: nowrap; }
  .po-table th.is-sortable:hover { color: #3e56c4; }
  .po-table th.is-sorted { color: #3e56c4; }
  .po-level { font-weight: 700; color: #2b3045; }
  .po-filter { display: inline-flex; align-items: center; gap: .35rem; font-size: .78rem; font-weight: 600; color: #6b7290; }
  .po-filter input { width: 3.4rem; border: 1px solid #d5d9e4; border-radius: 6px; padding: .3rem .35rem; font-size: .8rem; text-align: center; }
  .po-seg.is-small button { font-size: .72rem; padding: .3rem .5rem; }
  .po-pager { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .75rem; margin-top: .75rem; }
  .po-pager .po-count { color: #8a90a6; font-size: .8rem; }
  .po-pager .pagination { margin: 0; }
  .po-pager select { border: 1px solid #d5d9e4; border-radius: 6px; padding: .2rem .3rem; font-size: .8rem; }
  .po-song { font-weight: 700; color: #2b3045; }
  .po-song small { display: block; font-weight: 400; color: #9aa1b4; font-size: .72rem; }
  .po-from { font-size: .65rem; font-weight: 700; color: #b0662a; background: #fff1e4; border-radius: 4px; padding: 0 .3rem; margin-left: .35rem; }
  .po-toolbar { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; margin-bottom: .75rem; }
  .po-toolbar input[type=search] { flex: 1; min-width: 12rem; border: 1px solid #d5d9e4; border-radius: 8px; padding: .4rem .65rem; }
  .po-empty { color: #9aa1b4; padding: 2rem 0; text-align: center; }
  .po-modal-card { width: min(760px, 96vw); }
  .po-modal-card .modal-card-body { background: #f7f8fb; }
  @media (max-width: 900px) { .po-grid { grid-template-columns: 1fr; } }
  @media (max-width: 560px) { .po-seg button { padding: .38rem .45rem; } }
  `;
  const style = document.createElement('style'); style.textContent = css; document.head.appendChild(style);

  const el = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };

  // one request at a time: CORE answers 500 to WebUI events that arrive at the same moment
  let queue = Promise.resolve();
  const call = (event, data) => {
    const run = () => emit(event, data).catch(() => new Promise((ok) => setTimeout(ok, 300)).then(() => emit(event, data)));
    const next = queue.then(run, run);
    queue = next.catch(() => {});
    return next.then((response) => response.data);
  };

  const speedText = (value) => '×' + (Number(value) / 10).toFixed(1);
  // the option screen's icons, prepared by the WebUI Asset Update (handler/playshare.ts)
  const ICONS = 'static/asset/playshare/option/';

  /** Builds the editor for `values` into `container`; returns { values(), changed(), onChange(fn) }. */
  const editor = (container, fields, initial, options = {}) => {
    const current = Object.assign({}, initial);
    const listeners = [];
    const changed = () => fields.some((field) => Number(current[field.name]) !== Number(initial[field.name]));
    const notify = () => listeners.forEach((fn) => fn(changed()));
    const set = (name, value) => { current[name] = value; notify(); };
    const saved = options.saved || null;
    const paired = {};
    for (const field of fields) if (field.pairOf) paired[field.pairOf] = field;

    const stepper = (field) => {
      const box = el('div', 'po-step');
      const minus = el('button', '', '−'); minus.type = 'button';
      const plus = el('button', '', '+'); plus.type = 'button';
      const input = el('input'); input.type = 'text'; input.inputMode = 'decimal';
      const show = () => {
        const value = Number(current[field.name]);
        if (field.control === 'speed') input.value = speedText(value);
        else if (field.unset !== undefined && value === field.unset) { input.value = ''; input.placeholder = 'Default'; }
        else input.value = (field.name === 'judge_ad' && value > 0 ? '+' : '') + value;
      };
      const clamp = (value) => Math.max(field.min, Math.min(field.max, Math.round(value)));
      const step = (direction) => {
        let value = Number(current[field.name]);
        if (field.unset !== undefined && value === field.unset) value = direction > 0 ? Math.max(field.min, 0) : field.min;
        else value = clamp(value + direction * (field.step || 1));
        if (field.unset !== undefined && value < 0) value = field.unset;
        set(field.name, value); show();
      };
      minus.addEventListener('click', () => step(-1));
      plus.addEventListener('click', () => step(1));
      input.addEventListener('focus', () => { if (field.control === 'speed') input.value = (Number(current[field.name]) / 10).toFixed(1); input.select(); });
      input.addEventListener('change', () => {
        const text = input.value.replace(/[×x\s+]/gi, '');
        if (text === '' && field.unset !== undefined) set(field.name, field.unset);
        else if (text !== '' && Number.isFinite(Number(text))) set(field.name, clamp(field.control === 'speed' ? Number(text) * 10 : Number(text)));
        show();
      });
      input.addEventListener('blur', show);
      box.append(minus, input, plus);
      show();
      return box;
    };
    const toggle = (field, onChange) => {
      const label = el('label', 'po-switch');
      const input = el('input'); input.type = 'checkbox'; input.checked = !!Number(current[field.name]);
      input.addEventListener('change', () => { set(field.name, input.checked ? 1 : 0); if (onChange) onChange(input.checked); });
      label.append(input, el('span'));
      return label;
    };
    const choice = (field) => {
      if (field.choices.length > 5 || field.choices.join('').length > 32) {
        const wrap = el('div', 'po-select');
        const select = el('select');
        field.choices.forEach((name, index) => { const option = el('option', '', name); option.value = String(index); if (field.choiceHints && field.choiceHints[index]) option.title = field.choiceHints[index]; select.appendChild(option); });
        select.value = String(current[field.name]);
        select.addEventListener('change', () => set(field.name, Number(select.value)));
        wrap.appendChild(select);
        return wrap;
      }
      const seg = el('div', 'po-seg');
      field.choices.forEach((name, index) => {
        const button = el('button', Number(current[field.name]) === index ? 'is-on' : '', name); button.type = 'button';
        if (field.choiceHints && field.choiceHints[index]) button.title = field.choiceHints[index];
        button.addEventListener('click', () => { [...seg.children].forEach((b) => b.classList.remove('is-on')); button.classList.add('is-on'); set(field.name, index); });
        seg.appendChild(button);
      });
      return seg;
    };

    container.innerHTML = '';
    const grid = el('div', 'po-grid');
    const bottom = el('div', 'po-group po-bottom');
    const groups = [];
    for (const field of fields) {
      if (field.pairOf) continue;
      let group = groups.find((g) => g.name === field.group);
      if (field.bottom) group = { node: bottom };
      else if (!group) { group = { name: field.group, node: el('div', 'po-group') }; group.node.appendChild(el('h4', '', field.group)); groups.push(group); grid.appendChild(group.node); }
      const row = el('div', 'po-row');
      const label = el('div', 'po-label');
      const icon = el('div', 'po-icon' + (field.icon ? '' : ' is-empty'));
      if (!field.icon && field.bottom) icon.style.display = 'none';
      if (field.icon) {
        const base = el('img', 'po-icon-base'); base.alt = ''; base.src = ICONS + field.icon + '.png';
        base.onerror = () => { icon.classList.add('is-empty'); base.remove(); };
        icon.appendChild(base);
        if (field.valueIcon) {
          const picture = el('img', 'po-icon-value'); picture.alt = '';
          const show = () => {
            const value = Number(current[field.name]);
            picture.src = ICONS + field.valueIcon + (field.valueIconInvert ? (value ? 0 : 1) : value) + '.png';
          };
          picture.onerror = () => { picture.style.visibility = 'hidden'; };
          picture.onload = () => { picture.style.visibility = ''; };
          listeners.push(show); show();
          icon.appendChild(picture);
        }
      }
      const text = el('div', '', field.label);
      if (saved && saved.indexOf(field.name) < 0) text.appendChild(el('span', 'po-default', 'default'));
      if (field.hint) text.appendChild(el('small', '', field.hint));
      label.append(icon, text);
      const control = el('div', 'po-control');
      if (field.control === 'toggle') {
        const pair = paired[field.name];
        let pairBox = null;
        if (pair) { pairBox = stepper(pair); pairBox.classList.toggle('is-disabled', !Number(current[field.name])); control.appendChild(pairBox); }
        control.appendChild(toggle(field, (on) => { if (pairBox) pairBox.classList.toggle('is-disabled', !on); }));
      } else if (field.control === 'choice') control.appendChild(choice(field));
      else control.appendChild(stepper(field));
      row.append(label, control);
      group.node.appendChild(row);
    }
    container.appendChild(grid);
    if (bottom.childNodes.length) container.appendChild(bottom);
    return {
      values: () => { const out = {}; for (const field of fields) out[field.name] = Number(current[field.name]); return out; },
      changed,
      onChange: (fn) => listeners.push(fn),
    };
  };

  /** Short labels of a chart's options for the list: the speed always, the rest where they differ from `defaults`. */
  const summary = (fields, options, defaults = {}) => {
    const chips = [];
    const byName = {}; fields.forEach((field) => { byName[field.name] = field; });
    const value = (name) => Number(options[name]);
    if (options.hispeed !== undefined) chips.push({ text: speedText(value('hispeed')), speed: true });
    const differs = (name) => options[name] !== undefined && Number(options[name]) !== Number(defaults[name] ?? 0);
    for (const field of fields) {
      // the speed comes first; a paired value shows with its toggle; the detailed settings screen is not worth a chip
      if (field.name === 'hispeed' || field.name === 'full_setting' || field.pairOf || options[field.name] === undefined) continue;
      const v = value(field.name);
      const pair = Object.values(byName).find((f) => f.pairOf === field.name);
      if (!differs(field.name) && !(pair && v && differs(pair.name))) continue;
      if (field.control === 'choice') { if (field.choices[v] !== undefined) chips.push({ text: (field.name === 'randmir' || field.name === 'gauge_type' ? '' : field.label + ' ') + field.choices[v] }); }
      else if (field.control === 'toggle') {
        if (!v) { chips.push({ text: field.label + ' OFF' }); continue; }
        const rate = pair ? value(pair.name) : undefined;
        chips.push({ text: field.label + (rate !== undefined && (pair.unset === undefined || rate !== pair.unset) ? ' ' + rate : '') });
      } else if (field.name === 'judge_ad') chips.push({ text: 'JUDGE ' + (v > 0 ? '+' : '') + v });
      else chips.push({ text: field.label + ' ' + v });
    }
    return chips;
  };

  window.PopnOptions = { call, editor, summary, el, speedText };
})();
