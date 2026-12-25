/* JRN-axis-share — 페이지 고유 조작.
 * 네 단계가 모두 같은 화면 `axis-compare` 를 같은 구조로 다시 그리므로 요소를 id 가 아니라
 * 「단계 섹션 안의 [data-role]」 로 찾는다. 기간·필터는 `<select>` 자체가 role 을 들고 있고
 * 집계 단위는 둘 중 하나만 role 을 들기 때문에 단위 라디오는 이름으로 모은다.
 * 데이터로 도달할 수 없는 상태(로딩·오류)는 딥링크로 연다 — 하네스 (i) 가 확인한다. */
const S1 = 'STP-open-axis-compare', S2 = 'STP-mark-common-unique', S3 = 'STP-compare-axis-sentiment', S4 = 'STP-pick-axis-subject';
const sec = (d, step) => d.querySelector(`section.jstep[data-step="${step}"]`);
const base = (d, step) => sec(d, step).querySelector('.screen[data-screen]:not([data-state])');
const R = (d, step, role) => base(d, step).querySelector(`[data-role="${role}"]`);
const units = (d, step) => [...sec(d, step).querySelectorAll('input[name="ax-unit"]')];
const go = (t, w, step) => {
  w.location.hash = '#' + step;
  w.dispatchEvent(new w.HashChangeEvent('hashchange'));
};
const pick = (t, w, d, step, role, v) => {
  const el = R(d, step, role);
  if (!el || el.tagName !== 'SELECT') { t.bad(`(d) ${step} ${role} 에 select 이 없다`); return; }
  el.value = v;
  t.fire(w, el, 'change');
};
const check = (t, w, d, step, role, on) => {
  const el = R(d, step, role);
  if (!el || el.type !== 'checkbox') { t.bad(`(d) ${step} ${role} 에 checkbox 가 없다`); return; }
  el.checked = on;
  t.fire(w, el, 'change');
};
const radio = (t, w, d, step, v) => {
  const el = units(d, step).find(e => e.value === v);
  if (!el) { t.bad(`(d) ${step} 에 value=${v} 라디오가 없다`); return; }
  el.checked = true;
  t.fire(w, el, 'change');
};
const rowsOf = (d, step) => [...R(d, step, 'ax-table').querySelectorAll('tr[data-subject]')];

module.exports = {
  unlock: {},

  async inputs(t) {
    const { w, d } = t.boot();

    for (const step of [S1, S2, S3, S4]) {
      go(t, w, step);
      t.is(R(d, step, 'ax-period').tagName, 'SELECT', `(d) ${step} 기간 선택이 실제 <select> 다`);
      t.is(units(d, step).map(e => e.type + ':' + e.value), ['radio:day', 'radio:week'], `(d) ${step} 집계 단위가 일·주 라디오다`);
      t.is(R(d, step, 'ax-norm').type, 'checkbox', `(d) ${step} 정규화/원시 전환이 실제 <input type=checkbox> 다`);
      t.is(R(d, step, 'ax-filter').tagName, 'SELECT', `(d) ${step} 대상 필터가 실제 <select> 다`);
    }

    go(t, w, S1);
    {
      const basis = R(d, S1, 'ax-basis').textContent;
      t.is(basis.includes('기간 14일'), true, '(d) 기준 문구가 기간을 보여 준다');
      pick(t, w, d, S1, 'ax-period', '90');
      t.is(R(d, S1, 'ax-basis').textContent !== basis, true, '(d) 기간 선택이 기준 문구를 실제로 바꾼다');
      pick(t, w, d, S1, 'ax-period', '14');
      radio(t, w, d, S1, 'week');
      t.is(R(d, S1, 'ax-basis').textContent.includes('주 단위'), true, '(d) 집계 단위 라디오가 기준 문구를 바꾼다');
      radio(t, w, d, S1, 'day');
      const cell = R(d, S1, 'ax-table').textContent;
      check(t, w, d, S1, 'ax-norm', false);
      t.is(R(d, S1, 'ax-table').textContent !== cell, true, '(d) 정규화/원시 체크박스가 표의 값을 실제로 바꾼다');
      check(t, w, d, S1, 'ax-norm', true);
      const all = rowsOf(d, S1).length;
      pick(t, w, d, S1, 'ax-filter', 'unique');
      t.is(rowsOf(d, S1).length < all && rowsOf(d, S1).length > 0, true, '(d) 대상 필터가 목록을 실제로 좁힌다');
      pick(t, w, d, S1, 'ax-filter', 'all');
      t.is(rowsOf(d, S1).length, all, '(d) 필터를 되돌리면 목록이 복원된다');
    }

    go(t, w, S2);
    {
      t.is(R(d, S2, 'ax-badges').textContent.includes('공통'), true, '(d) 공통/고유 배지가 그려진다');
      t.click(w, d.querySelector('#ax-unique-only'));
      t.is(R(d, S2, 'ax-hint').textContent.includes('고유'), true, '(d) 고유 대상만 위로 버튼이 목록을 실제로 바꾼다');
      t.click(w, d.querySelector('#ax-unique-only'));
    }

    go(t, w, S3);
    {
      t.is(R(d, S3, 'ax-sent').textContent.includes('미분석'), true, '(d) 축별 분위기 바가 미분석 비중을 함께 보여 준다');
    }

    go(t, w, S4);
    {
      const row = rowsOf(d, S4)[0];
      const name = row.getAttribute('data-subject');
      t.click(w, row);
      t.is(R(d, S4, 'ax-inherit').textContent.includes(name), true, '(d) 순위 행을 누르면 그 대상이 승계 표기에 오른다');
      t.is(R(d, S4, 'ax-inherit').textContent.includes('기간'), true, '(d) 승계 표기에 기간 조건이 남는다');
    }
  },

  async states(t) {
    {
      const { w, d } = t.boot();
      go(t, w, S1);
      t.is(t.shown(d, 'axis-empty'), false, '(e) axis-empty — 14일 기준에서는 모든 축에 데이터가 있다');
      pick(t, w, d, S1, 'ax-period', '90');
      t.is(t.shown(d, 'axis-empty'), true, '(e) axis-empty — 데이터가 없는 축이 있으면 「데이터 없음」 상태에 도달');
      pick(t, w, d, S1, 'ax-period', '14');
      t.is(t.shown(d, 'axis-empty'), false, '(e) axis-empty — 기간을 되돌리면 해소된다');
    }
    {
      const { w, d } = t.boot();
      go(t, w, S2);
      pick(t, w, d, S2, 'ax-period', '90');
      pick(t, w, d, S2, 'ax-filter', 'common');
      t.is(t.shown(d, 'common-empty'), true, '(e) common-empty — 세 축 공통 대상이 0건이면 상태에 도달');
      pick(t, w, d, S2, 'ax-filter', 'all');
      t.is(t.shown(d, 'common-empty'), false, '(e) common-empty — 전체 보기에서는 해소된다');
    }
    {
      const { w, d } = t.boot();
      go(t, w, S3);
      t.is(t.shown(d, 'sent-thin'), false, '(e) sent-thin — 버튼을 누르기 전에는 경고 상태가 아니다');
      t.click(w, d.querySelector('#ax-sent-thin'));
      t.is(t.shown(d, 'sent-thin'), true, '(e) sent-thin — 미분석 비중 보기에서 경고 상태에 도달');
    }
    {
      const { w, d } = t.boot();
      go(t, w, S4);
      t.is(t.shown(d, 'pick-empty'), true, '(e) pick-empty — 4단계 진입 직후 대상이 미선택');
      t.click(w, rowsOf(d, S4)[0]);
      t.is(t.shown(d, 'pick-empty'), false, '(e) pick-empty — 대상을 고르면 해소된다');
    }
    for (const [step, st] of [[S1, 'axis-loading'], [S1, 'axis-error']]) {
      const { w, d } = t.boot();
      go(t, w, step);
      w.location.hash = `#${step}/${st}`;
      w.dispatchEvent(new w.HashChangeEvent('hashchange'));
      t.is(t.shown(d, st), true, `(e) ${st} — 딥링크 #${step}/${st} 로 도달`);
    }
  },

  async renders(t) {
    const { w, d } = t.boot();
    go(t, w, S1);
    t.is(rowsOf(d, S1).length > 0, true, '(h) 축별 대상 순위 표가 렌더된다');
    t.is(R(d, S1, 'ax-table').querySelectorAll('.bar i').length > 0, true, '(h) 축별 비율 막대가 렌더된다');
    go(t, w, S3);
    t.is(R(d, S3, 'ax-sent').querySelectorAll('.bar i').length, 3, '(h) 축 3개의 분위기 바가 렌더된다');
  },
};
