/* JRN-subject-articles — 페이지 고유 조작.
 * 1~3단계는 화면 `fairness`(원문 목록 + 출처 구성 요약), 4단계는 화면 `trace`(원문 상세)를
 * 같은 구조로 다시 그리므로 요소를 id 가 아니라 「단계 섹션 안의 [data-role]」 로 찾는다.
 * 동적 내용(출처 요약·기사 목록·원문 카드)은 그 단계에 들어간 뒤에야 DOM 에 있다.
 * 이 여정의 대상은 승계된 조건이다 — 화면 안에서 고르는 컨트롤은 축(조건) 하나와
 * 출처 필터·본문 중복 필터다. 축을 바꾸면 그 축의 대상(과 그 축이 갖는 상태)이 함께 바뀐다. */
const S1 = 'STP-open-article-list', S2 = 'STP-read-source-mix',
      S3 = 'STP-filter-source', S4 = 'STP-open-article';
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
const lookup = (t, w, d, step, id) => {
  R(d, step, 'tr-record').value = id;
  t.fire(w, R(d, step, 'tr-lookup'), 'submit');
};
const artRows = (d, step) => [...R(d, step, 'art-list').querySelectorAll('.sv-art-row')];
const filterNote = (d, step) => R(d, step, 'art-filters').querySelector('[data-filter-note]').textContent;

module.exports = {
  unlock: {},

  async inputs(t) {
    const { w, d } = t.boot();

    for (const step of [S1, S2, S3]) {
      go(t, w, step);
      t.is(R(d, step, 'art-source').tagName, 'SELECT', `(d) ${step} 출처 필터가 실제 <select> 다`);
      t.is(R(d, step, 'art-dup').type, 'checkbox', `(d) ${step} 본문 중복 필터가 실제 <input type=checkbox> 다`);
      t.is([...R(d, step, 'fa-axis').querySelectorAll('input')].every(e => e.type === 'radio'), true,
        `(d) ${step} 축(승계된 조건) 전환이 실제 <input type=radio> 다`);
    }
    go(t, w, S4);
    t.is(R(d, S4, 'tr-record').tagName, 'INPUT', '(d) 원문 조회 키가 실제 <input> 다');
    t.is(R(d, S4, 'tr-record').type, 'text', '(d) 원문 조회 키의 type 은 text');
    t.is(d.querySelectorAll('.seg').length, 0, '(d) 제품 평면에 class="seg" 의사 컨트롤이 없다');
    t.is(d.querySelectorAll('.branches').length, 0, '(d) 페이지 수준 분기 목록이 없다 — 분기는 화면 안 그 상황의 자리에 있다');

    /* 1단계 — 원문 목록 */
    go(t, w, S1);
    {
      t.is(artRows(d, S1).length, 10, '(h) 원문 목록이 원시 카운트만큼 렌더된다');
      t.is(R(d, S1, 'art-count').textContent, '목록 10건 · 원시 카운트 10건', '(d) 목록 머리가 목록 건수와 원시 건수를 나란히 적는다');
      t.is(artRows(d, S1).every(r => r.textContent.includes('수집원')), true, '(h) 기사 행이 출처·수집 시각을 함께 적는다');
      pickOption(t, w, R(d, S1, 'art-source'), 'kr-wire');
      t.is(artRows(d, S1).length, 5, '(d) 「출처로 좁히기」 <select> 가 목록을 실제로 좁힌다');
      t.is(filterNote(d, S1).includes('kr-wire'), true, '(d) 적용 중 필터가 목록 머리에 표기된다');
      pickOption(t, w, R(d, S1, 'art-source'), '');
      t.is(artRows(d, S1).length, 10, '(d) 필터를 풀면 목록이 복원된다');
      const dup = R(d, S1, 'art-dup');
      dup.checked = true; t.fire(w, dup, 'change');
      t.is(artRows(d, S1).length, 4, '(d) 「본문 중복으로 잡힌 것만」 체크박스가 중복 기사만 남긴다');
      t.is(artRows(d, S1).every(r => r.textContent.includes('본문 중복')), true, '(d) 중복 기사에만 「본문 중복」 표기가 붙는다');
      dup.checked = false; t.fire(w, dup, 'change');
      t.is(artRows(d, S1).length, 10, '(d) 체크박스를 풀면 목록이 복원된다');
      const mixBefore = R(d, S1, 'src-list').innerHTML;
      radio(t, w, d, S1, 'fa-axis', 'US');
      t.is(R(d, S1, 'fa-axpill').textContent.trim(), 'US', '(d) 화면 안 축 전환 라디오가 축 표기를 바꾼다');
      t.is(R(d, S1, 'src-list').innerHTML !== mixBefore, true, '(d) 축(승계된 조건)을 바꾸면 출처 구성 요약이 그 축의 값으로 다시 계산된다');
      t.is(artRows(d, S1).length, 5, '(d) 축을 바꾸면 그 축의 대상 목록으로 바뀐다');
      t.is(R(d, S1, 'art-mismatch').hidden, false, '(d) 목록 건수와 원시 건수가 다르면 갈렸다고 적는다');
      radio(t, w, d, S1, 'fa-axis', 'GLOBAL');
      t.is(artRows(d, S1).length, 0, '(d) 기사가 없는 축에서는 목록이 비어 있다');
      t.is(R(d, S1, 'art-empty').hidden, false, '(d) 빈 목록을 지어내지 않고 빈 상태를 보인다');
      radio(t, w, d, S1, 'fa-axis', 'KR');
      t.is(artRows(d, S1).length, 10, '(d) 축을 되돌리면 목록이 복원된다');
      t.is(R(d, S1, 'art-mismatch').hidden, true, '(d) 건수가 맞으면 갈렸다는 안내가 내려간다');
    }

    /* 2단계 — 출처 구성 요약 확인 */
    t.click(w, sec(d, S1).querySelector('[data-advance]'));
    t.is(t.visible(d), [S2], '(c) 출처 구성 요약 확인으로 넘어간다');
    {
      const row = R(d, S2, 'src-list').querySelector('button[data-source]');
      t.is(!!row, true, '(h) 출처 구성 요약이 누를 수 있는 행으로 렌더된다');
      const src = row.dataset.source;
      t.click(w, row);
      t.is(filterNote(d, S2).includes(src), true, '(d) 출처 행을 누르면 그 출처로 필터가 적용된다');
      t.is(artRows(d, S2).every(r => r.textContent.includes(src)), true, '(d) 적용된 필터가 목록에 실제로 반영된다');
      t.click(w, R(d, S2, 'src-list').querySelector(`button[data-source="${src}"]`));
      t.is(filterNote(d, S2).includes('적용 중 필터 없음'), true, '(d) 같은 행을 다시 누르면 필터가 해제된다');
    }

    /* 3단계 — 출처로 좁히기 */
    t.click(w, sec(d, S2).querySelector('[data-advance]'));
    t.is(t.visible(d), [S3], '(c) 출처로 좁히기로 넘어간다');
    {
      const src = 'kr-econ';
      pickOption(t, w, R(d, S3, 'art-source'), src);
      t.is(artRows(d, S3).every(r => r.textContent.includes(src)), true, '(d) 좁히기가 그대로 적용된 화면에서 목록이 좁혀진다');
      t.is(filterNote(d, S3).includes(src), true, '(d) 적용 중 필터가 화면 머리에 남는다');
      pickOption(t, w, R(d, S3, 'art-source'), '');
      t.is(artRows(d, S3).length, 10, '(d) 필터를 해제하면 목록이 복원된다');
    }

    /* 4단계 — 원문·분석 근거 열기 */
    t.click(w, sec(d, S3).querySelector('[data-advance]'));
    t.is(t.visible(d), [S4], '(c) 원문 상세로 넘어간다');
    {
      t.is(R(d, S4, 'tr-title').textContent.length > 1, true, '(h) 원문 카드가 렌더된다');
      t.is(R(d, S4, 'tr-link-badge').textContent, '링크 정상', '(d) 링크 상태 배지를 항상 적는다');
      t.is(R(d, S4, 'tr-rationale').textContent.length > 0, true, '(d) 판단 근거를 적는다');
      t.is(R(d, S4, 'tr-crumb').textContent.replace(/\s+/g, ' ').includes('bronze 원문 수집'), true, '(h) 계보 크럼이 렌더된다');
      lookup(t, w, d, S4, 'kr-portal-20261016-0907');
      t.is(R(d, S4, 'tr-link-badge').textContent, '링크 만료 (404)', '(d) 만료된 기사의 링크 상태 배지가 바뀐다');
      t.is(R(d, S4, 'tr-open').hidden, true, '(d) 링크가 끊기면 「원문 열기」 를 두지 않는다');
      t.is(R(d, S4, 'tr-body').textContent.length > 0, true, '(d) 보존 원문 전체를 대신 보여 준다');
      lookup(t, w, d, S4, 'kr-wire-20261016-0112');
      t.is(R(d, S4, 'tr-title').textContent, '정부, 반도체 보조금 3조 원 추가 투입 검토', '(d) record_id 조회 제출이 그 기사로 화면을 다시 그린다');
      t.is(R(d, S4, 'tr-sentiment').textContent, '긍정', '(d) 분위기 칸이 그 기사의 분위기를 적는다');
    }
  },

  async states(t) {
    {
      const { w, d } = t.boot();
      go(t, w, S1);
      radio(t, w, d, S1, 'fa-axis', 'GLOBAL');
      t.is(t.shown(d, 'list-empty'), true, '(e) list-empty — 집계된 기사가 없으면 빈 목록을 지어내지 않는다');
      radio(t, w, d, S1, 'fa-axis', 'KR');
      t.is(t.shown(d, 'list-empty'), false, '(e) list-empty — 조건을 되돌리면 해소된다');
    }
    {
      const { w, d } = t.boot();
      go(t, w, S1);
      radio(t, w, d, S1, 'fa-axis', 'US');
      t.is(t.shown(d, 'list-count-mismatch'), true, '(e) list-count-mismatch — 목록 건수와 원시 건수가 다르면 갈렸다고 적는다');
    }
    {
      const { w, d } = t.boot();
      go(t, w, S2);
      radio(t, w, d, S2, 'fa-axis', 'GLOBAL');
      t.is(t.shown(d, 'mix-empty'), true, '(e) mix-empty — 분해된 수집원이 없으면 0 대신 빈 상태');
    }
    {
      const { w, d } = t.boot();
      go(t, w, S3);
      radio(t, w, d, S3, 'fa-axis', 'US');
      pickOption(t, w, R(d, S3, 'art-source'), 'us-biz');
      t.is(t.shown(d, 'filter-empty'), true, '(e) filter-empty — 필터 결과 0건');
    }
    {
      const { w, d } = t.boot();
      go(t, w, S4);
      lookup(t, w, d, S4, 'kr-portal-20261016-0907');
      t.is(t.shown(d, 'article-link-dead'), true, '(e) article-link-dead — 링크가 만료된 기사에서 보존 원문 대체에 도달');
      t.is(R(d, S4, 'tr-link-badge').textContent, '링크 만료 (404)', '(e) article-link-dead — 배지가 링크 만료를 적는다');
      lookup(t, w, d, S4, 'kr-econ-20261016-0233');
      t.is(t.shown(d, 'article-missing'), true, '(e) article-missing — 보존 원문 자체가 없는 관측');
      t.is(t.shown(d, 'article-link-dead'), false, '(e) article-link-dead — 링크가 살아 있는 기사에서는 해소된다');
      lookup(t, w, d, S4, 'kr-market-20261016-1210');
      t.is(t.shown(d, 'article-unanalyzed'), true, '(e) article-unanalyzed — 미분석 기사의 분위기 칸');
      t.is(R(d, S4, 'tr-sentiment').textContent, '미분석', '(e) article-unanalyzed — 분위기 칸이 「미분석」');
    }
    /* 데이터로 도달할 수 없는 상태(로딩·API 오류)는 딥링크로 연다 — 하네스 (i) 가 전부 확인한다. */
    for (const [step, st] of [[S1, 'list-loading'], [S1, 'list-api-error'], [S2, 'mix-loading'], [S4, 'article-loading']]) {
      const { w, d } = t.boot();
      w.location.hash = `#${step}/${st}`;
      w.dispatchEvent(new w.HashChangeEvent('hashchange'));
      t.is(t.shown(d, st), true, `(e) ${st} — 딥링크 #${step}/${st} 로 도달`);
    }
  },

  async renders(t) {
    const { w, d } = t.boot();
    go(t, w, S1);
    t.is(R(d, S1, 'src-list').querySelectorAll('.sv-src-row').length > 1, true, '(h) 출처 구성 요약이 렌더된다');
    t.is(artRows(d, S1).length > 0, true, '(h) 원문 목록이 렌더된다');
    go(t, w, S4);
    t.is(R(d, S4, 'tr-title').textContent.length > 1, true, '(h) 원문 카드가 렌더된다');
    t.is(R(d, S4, 'tr-hash').textContent.length, 64, '(h) 본문 해시가 접히지 않고 전부 보인다');
  },
};
