/* JRN-source-share — 페이지 고유 조작.
 * 네 단계가 모두 같은 화면 `source-compare` 를 같은 구조로 다시 그리므로 요소를 id 가 아니라
 * 「단계 섹션 안의 [data-role]」 로 찾는다. 표의 셀은 [data-cell](출처) · [data-subj](대상) 로,
 * 행 머리는 [data-row], 열 머리는 [data-col] 로 찾는다. */
const S1 = 'STP-open-source-matrix', S2 = 'STP-switch-count', S3 = 'STP-scan-source-bias', S4 = 'STP-pick-cell';
const sec = (d, step) => d.querySelector(`section.jstep[data-step="${step}"]`);
const base = (d, step) => sec(d, step).querySelector('.screen[data-screen]:not([data-state])');
const R = (d, step, role) => base(d, step).querySelector(`[data-role="${role}"]`);
const go = (t, w, step) => {
  w.location.hash = '#' + step;
  w.dispatchEvent(new w.HashChangeEvent('hashchange'));
};
const pickOption = (t, w, sel, v) => {
  const opt = [...(sel.options || [])].find(o => o.value === v);
  if (!opt) { t.bad(`(d) <select data-role=${sel.dataset.role}> 에 <option value=${v}> 가 없다`); return false; }
  opt.selected = true;
  t.fire(w, sel, 'change');
  return true;
};
const radio = (t, w, d, step, role, v) => {
  const el = R(d, step, role).querySelector(`input[type=radio][value="${v}"]`);
  if (!el) { t.bad(`(d) ${step} ${role} 에 value=${v} 라디오가 없다`); return; }
  el.checked = true;
  t.fire(w, el, 'change');
};
const table = (d, step) => R(d, step, 'matrix');
const rows = (d, step) => [...table(d, step).querySelectorAll('tr.mxrow')];
const cols = (d, step) => [...table(d, step).querySelectorAll('thead th.mxcol')];
const cells = (d, step) => [...table(d, step).querySelectorAll('button.mcell')];
const rowOf = (d, step, src) => table(d, step).querySelector(`tr[data-src="${src}"]`);
const cellOf = (d, step, src, subj) => {
  const r = rowOf(d, step, src);
  return r ? r.querySelector(`button.mcell[data-subj="${subj}"]`) : null;
};
const colHead = (d, step, subj) => table(d, step).querySelector(`button[data-col="${subj}"]`);
const rowHead = (d, step, src) => table(d, step).querySelector(`button[data-row="${src}"]`);

module.exports = {
  unlock: {},

  async inputs(t) {
    const { w, d } = t.boot();

    const shape = (step, role, tag, type) => {
      const el = R(d, step, role);
      if (!el) return t.bad(`(d) ${step} [data-role=${role}] 컨트롤이 없다`);
      t.is(el.tagName, tag, `(d) ${step} ${role} 는 실제 <${tag.toLowerCase()}> 다`);
      if (type) t.is(el.type, type, `(d) ${step} ${role} 의 type 은 ${type}`);
    };
    for (const step of [S1, S2, S3, S4]) {
      go(t, w, step);
      shape(step, 'period', 'SELECT');
      shape(step, 'axis-group', 'INPUT', 'checkbox');
      shape(step, 'col-sort', 'SELECT');
      shape(step, 'row-sort', 'SELECT');
      const unit = R(d, step, 'unit');
      t.is(unit && [...unit.querySelectorAll('input')].length === 2
        && [...unit.querySelectorAll('input')].every(e => e.type === 'radio'), true,
        `(d) ${step} 표 머리의 비율/건수 전환이 실제 <input type=radio> 두 개다`);
    }

    /* ── 1단계 · 출처 × 대상 표 열기 ───────────────────────────── */
    go(t, w, S1);
    t.is(rows(d, S1).length, 18, '(d) 출처 18개가 행으로 그려진다');
    t.is(cols(d, S1).length, 25, '(d) 대상 25개가 열로 그려진다');
    t.is(cells(d, S1).length, 17 * 25, '(d) 수집이 있는 17개 출처 × 25개 대상의 색 농도 셀이 그려진다(수집 0건 출처 행은 칠하지 않는다)');
    t.is(rows(d, S1)[0].querySelector('td.mxnum').textContent.trim(), '142건',
      '(d) 행 끝에 그 출처의 기사 수가 붙는다');
    t.is(rowOf(d, S1, '브레이크뉴스').textContent.includes('수집 없음'), true,
      '(d) 기간 내 수집 0건 출처는 0 비율로 칠하지 않고 「수집 없음」으로 표기된다');
    t.is(cellOf(d, S1, '브레이크뉴스', '반도체'), null,
      '(d) 수집 0건 출처의 셀에는 비율이 그려지지 않는다');

    {
      const before = cells(d, S1).map(e => e.textContent);
      pickOption(t, w, R(d, S1, 'period'), '30');
      const after = cells(d, S1).map(e => e.textContent);
      t.is(JSON.stringify(before) !== JSON.stringify(after), true,
        '(d) 기간 <select> 가 표의 셀 값을 실제로 다시 그린다');
      t.is(after.length, 18 * 25, '(d) 기간을 넓히면 수집 0건 출처 행에도 칠할 수 있는 셀이 생긴다');
      t.is(d.querySelector('[data-role="tb-pill"]').textContent.includes('최근 30일'), true,
        '(d) 토프바 pill 이 고른 기간을 따라간다');
      pickOption(t, w, R(d, S1, 'period'), '7');
    }
    {
      const ax = () => table(d, S1).querySelectorAll('tr.mxax').length;
      const ag = R(d, S1, 'axis-group');
      t.is(ax(), 0, '(d) 축 묶기가 꺼져 있으면 축 머리 행이 없다');
      ag.checked = true; t.fire(w, ag, 'change');
      t.is(ax(), 3, '(d) 축 묶기를 켜면 축 3개 머리 행이 접혀 들어간다');
      ag.checked = false; t.fire(w, ag, 'change');
      t.is(ax(), 0, '(d) 축 묶기를 끄면 다시 펼친다');
    }
    {
      const cell = cellOf(d, S1, '한국경제', '반도체');
      t.click(w, cell);
      const card = R(d, S1, 'pick-card').textContent;
      t.is(card.includes('한국경제') && card.includes('반도체'), true,
        '(d) 셀을 누르면 고른 출처·대상이 카드에 담긴다');
      t.is(cellOf(d, S1, '한국경제', '반도체').classList.contains('sel'), true,
        '(d) 고른 셀이 강조된다');
      t.is(R(d, S1, 'matrix').querySelector('tr.mxrow.selrow') !== null, true,
        '(d) 고른 행이 강조된다');
    }

    /* ── 2단계 · 비율 ↔ 건수 전환 ─────────────────────────────── */
    go(t, w, S2);
    {
      const first = () => cells(d, S2).filter(c => c.getAttribute('data-cell') === '한국경제').map(e => e.textContent);
      t.is(first().every(v => v.endsWith('%')), true, '(d) 기본은 출처 내 비율(%) 다');
      radio(t, w, d, S2, 'unit', 'count');
      t.is(first().every(v => v.endsWith('건')), true, '(d) 표 머리의 라디오가 셀 값을 건수로 실제로 바꾼다');
      t.is(R(d, S2, 'matrix-mode').textContent, '건수', '(d) 표 머리 표기가 건수로 바뀐다');
      radio(t, w, d, S2, 'unit', 'ratio');
      t.is(first().every(v => v.endsWith('%')), true, '(d) 비율로 되돌리면 값이 돌아온다');
    }

    /* ── 3단계 · 쏠림 찾기 ────────────────────────────────────── */
    go(t, w, S3);
    {
      const order = () => cols(d, S3).map(e => e.textContent.trim());
      const before = order();
      pickOption(t, w, R(d, S3, 'col-sort'), 'name');
      const after = order();
      t.is(JSON.stringify(before) !== JSON.stringify(after) && after.length === before.length, true,
        '(d) 대상 열 순서 <select> 가 열 순서를 실제로 바꾼다');
      pickOption(t, w, R(d, S3, 'col-sort'), 'overall');

      pickOption(t, w, R(d, S3, 'row-sort'), 'count');
      const counts = rows(d, S3).map(r => {
        const raw = r.querySelector('td.mxnum').textContent.replace(/[^0-9]/g, '');
        return raw === '' ? 0 : parseInt(raw, 10);
      });
      t.is(counts.every((v, i) => i === 0 || counts[i - 1] >= v), true,
        '(d) 출처 행 순서 <select> 가 행을 기사 수 순으로 다시 그린다');
      pickOption(t, w, R(d, S3, 'row-sort'), 'axis');

      t.click(w, colHead(d, S3, '반도체'));
      const bias = R(d, S3, 'bias-list').textContent;
      t.is(bias.includes('반도체'), true, '(d) 열 머리를 누르면 그 대상의 쏠림 목록이 열린다');
      t.is(R(d, S3, 'bias-list').querySelectorAll('.mxrank .r').length > 0, true,
        '(d) 쏠림 목록이 출처 순으로 그려진다');
      t.click(w, rowHead(d, S3, '한국경제'));
      const rowBias = R(d, S3, 'bias-list').textContent;
      t.is(rowBias.includes('한국경제') && !rowBias.includes('선택한 대상'), true,
        '(d) 행 머리를 누르면 그 출처의 대상 비율 순으로 목록이 바뀐다');
    }

    /* ── 4단계 · 셀 골라 상세로 ───────────────────────────────── */
    go(t, w, S4);
    {
      t.click(w, cellOf(d, S4, 'CNBC', '물가'));
      const card = R(d, S4, 'pick-card').textContent;
      t.is(card.includes('승계 조건') && card.includes('CNBC') && card.includes('물가'), true,
        '(d) 고른 셀의 출처·대상 조건이 상세로 승계될 형태로 보인다');
      const entries = [...R(d, S4, 'entry').querySelectorAll('a[data-goto]')];
      t.is(entries.map(a => a.getAttribute('data-goto')),
        ['JRN-subject-articles#STP-open-article-list', 'JRN-subject-sentiment#STP-open-subject-sentiment',
         'JRN-subject-trend#STP-open-subject-trend'],
        '(d) 고른 셀의 세 갈래 진입(원문·분위기·추세)이 열린다');
      t.is(entries.map(a => a.getAttribute('href')),
        ['JRN-subject-articles.html#STP-open-article-list', 'JRN-subject-sentiment.html#STP-open-subject-sentiment',
         'JRN-subject-trend.html#STP-open-subject-trend'],
        '(d) 세 갈래 진입이 각 여정 페이지의 해당 단계로 착지한다');
    }
  },

  async states(t) {
    /* 1단계 · 표 집계 중 — 기간을 바꾼 직후 */
    {
      const { w, d } = t.boot();
      go(t, w, S1);
      t.is(t.shown(d, 'matrix-loading'), false, '(e) matrix-loading — 표를 고른 직후에는 집계 중이 아니다');
      pickOption(t, w, R(d, S1, 'period'), '30');
      t.is(t.shown(d, 'matrix-loading'), true, '(e) matrix-loading — 기간을 바꾼 직후 표가 다시 그려지는 동안 aggregates');
      await t.sleep(500);
      t.is(t.shown(d, 'matrix-loading'), false, '(e) matrix-loading — 집계가 끝나면 상태가 사라진다');
    }
    /* 1단계 · 집계 구간이 비어 있음 */
    {
      const { w, d } = t.boot();
      go(t, w, S1);
      pickOption(t, w, R(d, S1, 'period'), '1');
      t.is(t.shown(d, 'matrix-empty'), true, '(e) matrix-empty — 집계 구간이 비면 「표시할 대상 없음」 으로 간다');
      t.is(cells(d, S1).length, 0, '(e) matrix-empty — 빈 집계 구간에 색 농도 셀을 그리지 않는다');
      pickOption(t, w, R(d, S1, 'period'), '7');
      t.is(t.shown(d, 'matrix-empty'), false, '(e) matrix-empty — 기간을 되돌리면 해소된다');
    }
    /* 1단계 · 집계 API 오류 */
    {
      const { w, d } = t.boot();
      go(t, w, S1);
      t.click(w, rowOf(d, S1, '브레이크뉴스').querySelector('button[data-reload]'));
      t.is(t.shown(d, 'matrix-api-error'), true, '(e) matrix-api-error — 수집이 멈춘 출처를 다시 불러오면 오류로 번진다');
      t.is(cells(d, S1).length, 0, '(e) matrix-api-error — 오류 화면에 표를 그리지 않는다');
      t.click(w, sec(d, S1).querySelector('[data-state="matrix-api-error"] button[data-retry]'));
      t.is(t.shown(d, 'matrix-api-error'), false, '(e) matrix-api-error — 다시 시도하면 표로 돌아온다');
    }
    /* 1단계 · 기간 내 수집 0건 출처 */
    {
      const { w, d } = t.boot();
      go(t, w, S1);
      t.is(t.shown(d, 'source-no-collect'), true, '(e) source-no-collect — 수집 0건 출처가 있는 기간에는 안내가 뜬다');
      pickOption(t, w, R(d, S1, 'period'), '30');
      t.is(t.shown(d, 'source-no-collect'), false, '(e) source-no-collect — 그 출처가 기간 안에 모이면 안내가 사라진다');
    }
    /* 2단계 · 최소 표본 미만 */
    {
      const { w, d } = t.boot();
      go(t, w, S2);
      radio(t, w, d, S2, 'unit', 'count');
      t.is(t.shown(d, 'thin-sample'), false, '(e) thin-sample — 표본이 적은 행을 고르기 전에는 뜨지 않는다');
      t.click(w, cellOf(d, S2, '글로벌포스트', '반도체'));
      t.is(t.shown(d, 'thin-sample'), true, '(e) thin-sample — 건수로 바꾼 뒤 표본이 적은 행을 고르면 「표본 부족」 으로 간다');
      t.is(rowOf(d, S2, '글로벌포스트').classList.contains('thinrow'), true,
        '(e) thin-sample — 표본이 적은 행은 흐리게 그린다');
    }
    /* 3단계 · 쏠림 후보 없음 */
    {
      const { w, d } = t.boot();
      go(t, w, S3);
      t.is(t.shown(d, 'bias-empty'), false, '(e) bias-empty — 대상을 고르기 전에는 뜨지 않는다');
      t.click(w, colHead(d, S3, '여행·레저'));
      t.is(t.shown(d, 'bias-empty'), true, '(e) bias-empty — 고르게 퍼진 대상을 고르면 「쏠림 없음」 으로 간다');
      t.click(w, colHead(d, S3, '반도체'));
      t.is(t.shown(d, 'bias-empty'), false, '(e) bias-empty — 한 출처에 몰린 대상을 고르면 해소된다');
    }
    /* 4단계 · 고른 셀이 사라짐 */
    {
      const { w, d } = t.boot();
      go(t, w, S4);
      t.click(w, cellOf(d, S4, '한국경제', '기준금리'));
      t.is(t.shown(d, 'cell-lost'), false, '(e) cell-lost — 고른 셀이 있으면 유실 안내가 없다');
      pickOption(t, w, R(d, S4, 'period'), '1');
      t.is(t.shown(d, 'cell-lost'), true, '(e) cell-lost — 조건이 바뀌어 셀이 사라지면 유실 안내로 간다');
    }
  },

  async renders(t) {
    const { w, d } = t.boot();
    go(t, w, S1);
    t.is(cells(d, S1).length, 17 * 25, '(h) 색 농도 표(출처 18행 × 대상 25열)가 렌더된다');
    t.is(R(d, S1, 'matrix').querySelectorAll('thead th.mxcol').length, 25, '(h) 대상 열 25개가 렌더된다');
    go(t, w, S3);
    t.click(w, colHead(d, S3, '반도체'));
    t.is(R(d, S3, 'bias-list').querySelectorAll('.mxrank .r').length > 0, true, '(h) 쏠림 순위 목록이 렌더된다');
  },
};
