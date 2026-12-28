import { Fragment, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import { INDEX_NOT_READY, errorText } from "../api/indexState";
import { IndexNotReady } from "./IndexNotReady";
import type {
  Axis,
  ContributionsResponse,
  FairnessResponse,
  FairnessRow,
  SourceContributionsResponse,
  SourceMatrixResponse,
  SpikeBaseline,
  SpikeRow,
  SpikesResponse,
  TraceResponse,
} from "../api/types";
import { MapStrip } from "../shell/MapStrip";
import { sourceTrendPath } from "./fairnessPath";

// 급등 검증의 첫 갈래: 이 급등은 관심이 몰린 것인가, 한 수집원이 쏟아낸 것인가.
//
// 순위 하나로는 답할 수 없고 **대조**가 답한다. 그래서 이 화면의 중심은 표가
// 아니라 같은 대상을 두 가지로 센 결과를 나란히 놓는 것이다 — 집계가 계산한
// 정규화 비율(소스 안에서 점유율을 먼저 내고 축으로 결합, AC3.1)과 독자가 원시
// 건수를 그냥 나눴다면 얻었을 순진한 카운트 점유율. 원시에서 앞서고 정규화에서
// 밀리는 대상이 곧 「한 매체의 편집 결정」이다.
//
// 편중 의심의 **어디서**에 답하는 것이 소스별 기여 분해다(AC3.9): 고른 값에
// 수집원마다 원시 건수·원시 기여 비중·정규화 후 기여를 적는다. 그 수는 화면이
// 새로 계산한 것이 아니라 집계가 정규화를 내며 접어 두었던 항 그대로다 — 두 번째
// 계산법을 쓰면 자기가 설명한다는 값과 조용히 어긋나는 분해가 된다.

const AXES: { id: Axis; label: string; pill: string }[] = [
  { id: "KR", label: "한국", pill: "ax-kr" },
  { id: "US", label: "미국", pill: "ax-us" },
  { id: "GLOBAL", label: "전세계", pill: "ax-gl" },
];

const UNIT_LABEL: Record<string, string> = { hour: "시간", day: "일", week: "주" };

type Mode = "normalized" | "raw";

function pct(x: number, digits = 1): string {
  return `${(x * 100).toFixed(digits)}%`;
}

function shareIn(row: FairnessRow, mode: Mode): number {
  return mode === "normalized" ? row.normalized_share : row.raw_share;
}

function multipleIn(row: SpikeRow, mode: Mode): number | null {
  return mode === "normalized" ? row.normalized_multiple : row.raw_multiple;
}

function multipleClass(m: number | null, threshold: number): string {
  return m !== null && m >= threshold ? "up" : "fl";
}

function multipleLabel(row: SpikeRow | undefined, m: number | null): string {
  if (m !== null) return `×${m.toFixed(1)}`;
  return row?.is_new ? "신규" : "—";
}

// AC3.12: 기사 행의 분위기. AC2.5 는 저신뢰 기록을 「미분석」으로 두므로
// 분석 결과가 없으면 네 분류 중 어느 것으로도 칠하지 않는다.
function sentimentLabel(sentiment: string): string {
  if (sentiment === "positive") return "긍정";
  if (sentiment === "negative") return "부정";
  if (sentiment === "mixed") return "혼합";
  return "중립";
}

function sentimentBadge(sentiment: string): string {
  if (sentiment === "positive") return "b-pos";
  if (sentiment === "negative") return "b-neg";
  if (sentiment === "mixed") return "b-mix";
  return "b-neu";
}

function axisFrom(value: string | null): Axis {
  return value === "US" || value === "GLOBAL" ? value : "KR";
}

const ALL_SOURCES = "";

export function Fairness() {
  const [params, setParams] = useSearchParams();
  const axis = axisFrom(params.get("axis"));
  const baseline: SpikeBaseline = params.get("baseline") === "30d" ? "30d" : "7d";
  const picked = params.get("subject") ?? "";
  // 다른 화면(sentiment)이 고른 구간을 달고 올 수 있다 — 없으면 서빙이 최신 구간을 고른다.
  const wantedUnit = params.get("unit") ?? "";
  const wantedBucket = params.get("time_bucket") ?? "";
  const [mode, setMode] = useState<Mode>("normalized");
  const [data, setData] = useState<FairnessResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [spikes, setSpikes] = useState<SpikesResponse | null>(null);
  const urlSource = params.get("source_id") ?? ALL_SOURCES;
  const [source, setSource] = useState<string>(urlSource);
  const [dupOnly, setDupOnly] = useState(false);
  const [contrib, setContrib] = useState<ContributionsResponse | null>(null);
  const [contribError, setContribError] = useState<string | null>(null);
  const [split, setSplit] = useState<SourceContributionsResponse | null>(null);
  const [splitError, setSplitError] = useState<string | null>(null);
  // AC3.11: 소스 × 서술 대상 비율 표. 표는 여정의 첫 단계(표를 연다)에
  // 맞춰 눌러서 연다 — 여는 순간에 한 번 읽으면 그때의 버킷이 그대로 남는다.
  const [matrix, setMatrix] = useState<SourceMatrixResponse | null>(null);
  const [matrixError, setMatrixError] = useState<string | null>(null);
  const [matrixMode, setMatrixMode] = useState<"share" | "count">("share");
  const [matrixOrder, setMatrixOrder] = useState<"source" | "articles">("source");
  const [matrixColumn, setMatrixColumn] = useState<string>("");
  const [matrixFold, setMatrixFold] = useState<string[]>([]);
  // AC3.12: 기사를 열면 보존 원문 전체 · 원문 링크 · 분석 결과 · 판단 근거를
  // 함께 보여 준다 — 목록을 떠나지 않고 그 자리에서 읽는다.
  const [openArticle, setOpenArticle] = useState<string | null>(null);
  const [detail, setDetail] = useState<TraceResponse | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);

  function writeParams(next: { axis?: Axis; subject?: string }) {
    const out = new URLSearchParams({ axis: next.axis ?? axis });
    const subject = next.subject ?? (next.axis ? "" : picked);
    if (subject) out.set("subject", subject);
    if (baseline !== "7d") out.set("baseline", baseline);
    if (wantedBucket && !next.axis) {
      if (wantedUnit) out.set("unit", wantedUnit);
      out.set("time_bucket", wantedBucket);
    }
    setParams(out, { replace: true });
  }

  function setAxis(next: Axis) {
    if (next !== axis) writeParams({ axis: next });
  }

  function setPicked(subject: string) {
    writeParams({ subject });
    setSource(ALL_SOURCES);
  }

  useEffect(() => {
    let active = true;
    setData(null);
    setError(null);
    setSource(urlSource);
    api
      .fairness(axis, wantedUnit, wantedBucket)
      .then((d) => active && setData(d))
      .catch((e: unknown) => active && setError(String(e)));
    return () => {
      active = false;
    };
  }, [axis, wantedUnit, wantedBucket, urlSource]);

  useEffect(() => {
    let active = true;
    setSpikes(null);
    api
      .spikes(axis, baseline)
      .then((d) => active && setSpikes(d))
      .catch(() => active && setSpikes(null));
    return () => {
      active = false;
    };
  }, [axis, baseline]);

  const axisDef = AXES.find((a) => a.id === axis) ?? AXES[0];

  function openMatrix() {
    if (matrix || matrixError) return;
    api
      .sourceMatrix()
      .then((d) => setMatrix(d))
      .catch((e: unknown) => setMatrixError(errorText(e)));
  }

  // 열은 전체 언급 합이 큰 순서로 세운다 — 어느 대상이 이 표의 무게중심인지
  // 먼저 보이게 하려는 것이고, 그 순서를 독자가 바꿀 수도 있다.
  const matrixColumns = matrix
    ? [...matrix.subjects].sort((a, b) => {
        if (a === matrixColumn || b === matrixColumn) {
          if (a === b) return 0;
          return a === matrixColumn ? -1 : 1;
        }
        const total = (subject: string) =>
          matrix.rows.reduce((sum, row) => sum + (row.cells.find((c) => c.subject === subject)?.raw_count ?? 0), 0);
        return total(b) - total(a);
      })
    : [];
  const matrixRows = matrix
    ? [...matrix.rows].sort((a, b) =>
        matrixOrder === "articles" ? b.article_count - a.article_count : a.source_id.localeCompare(b.source_id),
      )
    : [];
  const matrixAxes = matrix
    ? [...new Set(matrix.rows.map((row) => row.axis))].sort((a, b) => a.localeCompare(b))
    : [];
  const unitLabel = data ? (UNIT_LABEL[data.basis.bucket_unit] ?? data.basis.bucket_unit) : "";

  // 순위는 세는 방식을 따라간다 — 그래야 "정규화하면 순위가 유지되나?" 라는
  // 질문이 화면 위에서 실제로 답해진다.
  const rows = data ? [...data.rows].sort((a, b) => shareIn(b, mode) - shareIn(a, mode)) : [];
  const leadRaw = data ? [...data.rows].sort((a, b) => b.raw_share - a.raw_share)[0] : undefined;
  const leadNorm = data
    ? [...data.rows].sort((a, b) => b.normalized_share - a.normalized_share)[0]
    : undefined;
  const rankingDiverges = Boolean(leadRaw && leadNorm && leadRaw.subject !== leadNorm.subject);

  // 기여 기사 목록의 대상은 표에서 고른 것이고, 아무것도 고르지 않았으면 지금
  // 세는 방식의 1위다 — 화면이 열리는 순간 설명이 필요한 값이 그 값이기 때문이다.
  const subject = picked || rows[0]?.subject || "";
  const bucket = data?.basis.time_bucket ?? "";
  const bucketUnit = data?.basis.bucket_unit ?? "";

  useEffect(() => {
    if (!subject || !bucket) return;
    let active = true;
    setContrib(null);
    setContribError(null);
    api
      .contributions(axis, subject, bucketUnit, bucket, source)
      .then((d) => active && setContrib(d))
      .catch((e: unknown) => active && setContribError(errorText(e)));
    return () => {
      active = false;
    };
  }, [axis, subject, bucket, bucketUnit, source]);

  useEffect(() => {
    if (!subject || !bucket) return;
    let active = true;
    setSplit(null);
    setSplitError(null);
    api
      .sourceContributions(axis, subject, bucketUnit, bucket)
      .then((d) => active && setSplit(d))
      .catch((e: unknown) => active && setSplitError(String(e)));
    return () => {
      active = false;
    };
  }, [axis, subject, bucket, bucketUnit]);

  useEffect(() => {
    if (!openArticle) {
      setDetail(null);
      setDetailError(null);
      return;
    }
    let active = true;
    setDetail(null);
    setDetailError(null);
    api
      .trace(openArticle)
      .then((d) => active && setDetail(d))
      .catch((e: unknown) => active && setDetailError(String(e)));
    return () => {
      active = false;
    };
  }, [openArticle]);

  // AC3.9 의 두 합 등식. 화면이 판정하는 것이 아니라 서빙이 실측한 네 수치를
  // 대조하는 것이다 — 그래서 어긋남이 관측 가능하다.
  const rawAdds = Boolean(split) && split?.basis.raw_total === split?.basis.raw_count;
  const normAdds = Boolean(split) && split?.basis.normalized_total === split?.basis.normalized_share;

  const threshold = spikes?.basis.threshold ?? 1.5;
  const spikeOf = new Map((spikes?.rows ?? []).map((r) => [r.subject, r]));
  const current = spikeOf.get(subject);
  const rowMultiple = (s: string): number | null => {
    const row = spikeOf.get(s);
    return row ? multipleIn(row, mode) : null;
  };

  const articles = (contrib?.rows ?? []).filter((row) => !dupOnly || row.body_duplicate);
  const sources = contrib?.sources ?? [];
  // 목록이 그 값을 설명하는지는 건수 등식으로만 말할 수 있다(AC3.10). 좁히기 전
  // 전체 건수와 Gold 원시 카운트를 같은 자리에 적고, 어긋나면 어긋났다고 적는다.
  const reconciles = Boolean(contrib) && contrib?.basis.total === contrib?.basis.raw_count;

  return (
    <>
      <div className="dash-controls">
        {/* CMP-seg — 축 전환은 서빙이 축마다 Gold 를 다시 읽으므로 실동작한다. */}
        <div className="seg">
          {AXES.map((a) => (
            <button key={a.id} className={axis === a.id ? "on" : ""} onClick={() => setAxis(a.id)}>
              {a.label}
            </button>
          ))}
        </div>
        {/* CMP-axpill */}
        <span className={`axpill ${axisDef.pill}`}>
          <span className="fl" />
          {axis}
        </span>
        {/* CMP-norm-toggle — 정규화 비율 ↔ 원시 카운트 전환(AC3.8).
            허위 컨트롤이 아니다: 두 값이 같은 응답에 함께 오므로 누르면 순위·막대·
            수치가 실제로 바뀐다. 스위치의 표기는 목업의 `.norm-toggle` 그대로다. */}
        <button
          type="button"
          className={`norm-toggle${mode === "raw" ? " raw" : ""}`}
          aria-pressed={mode === "raw"}
          onClick={() => setMode(mode === "normalized" ? "raw" : "normalized")}
        >
          <span className="sw" />
          {mode === "normalized" ? "수집량 정규화" : "원시 건수"}
        </button>
      </div>

      <p className="lede">
        같은 대상을 두 방식으로 각각 세어 나란히 놓고 수집원과 기사까지 내려갑니다 — 정규화 이후에도 남는
        급등인지, 한 곳에서 쏟아진 것인지를 차례로 가릅니다.
      </p>

      {/* CMP-note — 표기 원칙. */}
      <div className="note fair-notation">
        <div>
          <b>모든 수치 옆에 세는 방식을 항상 적어 둡니다.</b>{" "}
          표기가 없으면 원시 건수와 점유율을 섞어 읽게 되고, 그 순간 비교는 무의미해집니다.
        </div>
      </div>

      {error && (
        <div className="note">
          <div>
            <b>API 오류:</b> {error} — Go 서빙(:8080)이 떠 있고 파이프라인이 실행됐는지 확인하세요.
          </div>
        </div>
      )}
      {!data && !error && <div className="placeholder-note">불러오는 중…</div>}

      {data && rows.length === 0 && (
        <div className="placeholder-note">
          {axisDef.label} 축에 집계된 버킷이 없습니다. 빈 순위를 0%로 그리지 않고{" "}
          <b>그리지 않습니다</b> — 집계가 없는 것과 관심이 0인 것은 다릅니다.
        </div>
      )}

      {data && rows.length > 0 && (
        <>
          <div className="grid g-12">
            <div className="card col-9">
              <div className="card-h">
                <h3>원시 · 정규화 대비</h3>
                <span className="sub">
                  같은 대상, 두 가지 세는 방식 · {data.basis.time_bucket} ({unitLabel} 단위)
                </span>
                <div className="r">
                  {mode === "normalized" ? (
                    <span className="norm-flag">▣ 정규화 비율</span>
                  ) : (
                    <span className="raw-flag">▢ 원시 건수</span>
                  )}
                </div>
              </div>
              <div className="card-b fair-cmp">
                {/* PAT-raw-vs-norm — 원시 · 정규화 대비. */}
                <table className="tbl">
                  <thead>
                    <tr>
                      <th>대상</th>
                      <th className="num">원시 건수</th>
                      <th>원시 점유율</th>
                      <th>정규화 비율</th>
                      <th className="num">평소 대비</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.subject} className={r.subject === subject ? "fair-picked" : ""}>
                        <td>
                          <button
                            type="button"
                            className={`art-pick${r.subject === subject ? " on" : ""}`}
                            aria-pressed={r.subject === subject}
                            onClick={() => setPicked(r.subject)}
                          >
                            {r.subject}
                          </button>
                        </td>
                        <td className="num">
                          <span className="meta">원시 {r.raw_count}건</span>
                        </td>
                        <td>
                          <div className={`share${mode === "raw" ? " fair-on" : " fair-off"}`}>
                            <span className="bar">
                              <i style={{ width: pct(r.raw_share) }} />
                            </span>
                            <span className="pct">{pct(r.raw_share)}</span>
                          </div>
                        </td>
                        <td>
                          <div className={`share${mode === "normalized" ? " fair-on" : " fair-off"}`}>
                            <span className="bar">
                              <i style={{ width: pct(r.normalized_share) }} />
                            </span>
                            <span className="pct">{pct(r.normalized_share)}</span>
                          </div>
                        </td>
                        <td className="num">
                          {/* CMP-delta */}
                          <span className={`delta ${multipleClass(rowMultiple(r.subject), threshold)}`}>
                            {multipleLabel(spikeOf.get(r.subject), rowMultiple(r.subject))}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {mode === "normalized" &&
                  current?.normalized_away &&
                  current.raw_multiple !== null &&
                  current.normalized_multiple !== null && (
                    <div className="fair-sp-banner warn" data-testid="spike-normalized-away">
                      <div>
                        <b>정규화하면 급등이 사라집니다.</b> {current.subject}은 원시 건수로는 ×
                        {current.raw_multiple.toFixed(1)}이지만 정규화 비율로 보면 ×
                        {current.normalized_multiple.toFixed(1)}입니다. 그 축의 수집 자체가 늘어난 것이지 이
                        대상에 관심이 몰린 것이 아닙니다 — 원문까지 내려가지 않고 <b>“편중”</b>으로 닫아도 되는
                        갈래입니다.
                      </div>
                    </div>
                  )}
              </div>
            </div>

            <div className="col-3 grid fair-side">
              <div className="card metric">
                <div className="ml">두 방식의 1위</div>
                <div className="mv fair-verdict">{rankingDiverges ? "갈림" : "일치"}</div>
                <div className="md">
                  {rankingDiverges ? (
                    <>
                      원시 <b>{leadRaw?.subject}</b> ↔ 정규화 <b>{leadNorm?.subject}</b> — 정규화하면
                      순위가 뒤집힙니다. 수집 편중을 의심할 근거입니다.
                    </>
                  ) : (
                    <>
                      두 방식 모두 <b>{leadNorm?.subject}</b> 가 1위입니다 — 이 급등은 정규화 이후에도
                      남습니다.
                    </>
                  )}
                </div>
              </div>

              {/* CMP-kv — 세는 기준. */}
              <div className="card">
                <div className="card-h">
                  <h3>세는 기준</h3>
                </div>
                <div className="card-b">
                  <div className="kv">
                    <span className="k">기준 버킷</span>
                    <span className="v mono">{data.basis.time_bucket}</span>
                  </div>
                  <div className="kv">
                    <span className="k">버킷 단위</span>
                    <span className="v">{unitLabel}</span>
                  </div>
                  <div className="kv">
                    <span className="k">원시 총 건수</span>
                    <span className="v mono">{data.basis.raw_total}건</span>
                  </div>
                  <div className="kv">
                    <span className="k">평소 기준</span>
                    <span className="v">최근 {baseline === "30d" ? 30 : 7}일 평균</span>
                  </div>
                  <div className="kv">
                    <span className="k">정규화 기준</span>
                    {/* CMP-badge */}
                    <span className="v">
                      <span className="badge b-neu">{data.basis.method}</span>
                    </span>
                  </div>
                </div>
              </div>

              {/* CMP-ranklist — 소스별 기여. 고른 값을 수집원으로 가른다(AC3.9). */}
              <div className="card src-card">
                <div className="card-h">
                  <h3>소스별 기여</h3>
                  <span className="sub">이 대상의 언급이 어디서 왔는가 · {subject}</span>
                  <div className="r">
                    <span className="tag src-sums">
                      {split
                        ? `합 ${split.basis.raw_total}건 · 원시 카운트 ${split.basis.raw_count}건`
                        : "불러오는 중…"}
                    </span>
                  </div>
                </div>
                <div className="card-b">
                  {splitError && (
                    <div className="note">
                      <div>
                        <b>API 오류:</b> {splitError}
                      </div>
                    </div>
                  )}
                  {!split && !splitError && <div className="placeholder-note">불러오는 중…</div>}

                  {split && split.rows.length === 0 && (
                    <div className="placeholder-note" data-testid="src-empty">
                      이 값에는 분해된 수집원이 없습니다. 집계가 이 버킷의 소스 차원을 쓰기 전이라면{" "}
                      <b>0으로 그리지 않습니다</b> — 기여가 없는 것과 아직 없는 것은 다릅니다.
                    </div>
                  )}

                  {split && split.rows.length > 0 && (
                    <>
                      <p className="src-lede" data-testid="src-weight">
                        기여 비중은 구간마다 그 소스의 기사 수의 제곱근으로 가중해 평균한 결과라 건수 비율과 다릅니다.
                        수집원을 누르면 아래 기여 뉴스가 그 수집원 기사만 남습니다.
                      </p>
                      <div className="src-list">
                        <div className="src-row src-hd">
                          <span>수집원</span>
                          <span>원시 건수</span>
                          <span>기여 비중</span>
                          <span>정규화 후</span>
                        </div>
                        {split.rows.map((row) => (
                          <div
                            className="src-row"
                            key={row.source_id}
                            data-testid={`src-row-${row.source_id}`}
                          >
                            <span className="mono">
                              <button
                                type="button"
                                className={`art-pick${source === row.source_id ? " on" : ""}`}
                                aria-pressed={source === row.source_id}
                                data-testid={`src-pick-${row.source_id}`}
                                onClick={() => setSource(source === row.source_id ? ALL_SOURCES : row.source_id)}
                              >
                                {row.source_id}
                              </button>
                            </span>
                            <span className="mono">{row.raw_count}건</span>
                            <span className="mono src-raw">{pct(row.raw_share)}</span>
                            <span className="mono src-norm">{pct(row.normalized_contribution)}</span>
                          </div>
                        ))}
                      </div>

                      <div className="src-conc">
                        <h4 className="src-conc-h">한 곳에서 다 나왔나</h4>
                        <div className="kv">
                          <span className="k">최다 기여</span>
                          <span className="v mono">{split.concentration.top_source_id}</span>
                        </div>
                        <div className="kv">
                          <span className="k">그 소스 비중</span>
                          <span className="v mono">{pct(split.concentration.top_share)}</span>
                        </div>
                        <div className="kv">
                          <span className="k">기여 소스 수</span>
                          <span className="v mono">{split.concentration.source_count}개</span>
                        </div>
                        <p className="src-lede" data-testid="src-lede">
                          한 수집원이 절반을 넘기면 여론이 아니라 그 매체의 편집 결정을 보고 있는 것일 수 있습니다.
                        </p>
                      </div>

                      <div className="note src-identity" data-testid="src-identity">
                        <div>
                          {rawAdds && normAdds ? (
                            <>
                              <b>부분이 전체와 맞습니다.</b> 수집원별 원시 건수의 합{" "}
                              <span className="mono">{split.basis.raw_total}건</span> 이 이 값의 원시
                              카운트와 같고, 정규화 후 기여의 합{" "}
                              <span className="mono">{pct(split.basis.normalized_total, 2)}</span> 이
                              정규화 비율과 같습니다 — 분해는 {split.basis.method} 계산에서 그대로
                              나온 것입니다.
                            </>
                          ) : (
                            <>
                              <b>부분이 전체와 갈립니다.</b> 원시 건수 합{" "}
                              <span className="mono">{split.basis.raw_total}건</span> ↔ 원시 카운트{" "}
                              <span className="mono">{split.basis.raw_count}건</span>, 정규화 후 기여 합{" "}
                              <span className="mono">{pct(split.basis.normalized_total, 2)}</span> ↔
                              정규화 비율{" "}
                              <span className="mono">{pct(split.basis.normalized_share, 2)}</span>.
                              수를 맞추려고 분해를 깎지 않고 갈렸다고 적습니다.
                            </>
                          )}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* AC3.11 — 소스 × 서술 대상 비율 표. 행 = 수집원, 열 = 서술 대상,
              셀 = 그 수집원 안에서 그 대상이 차지한 비율(행 합 100%). */}
          <div className="card mx-card">
            <div className="card-h">
              <h3>소스 × 대상 비율 표</h3>
              <span className="sub">
                모든 축 · 행 = 수집원 · 열 = 서술 대상 · 셀 = 그 수집원 안에서 그 대상이 차지한 비율
              </span>
              <div className="r">
                {!matrix && !matrixError && (
                  <button type="button" className="btn sm" data-testid="mx-open" onClick={openMatrix}>
                    표 열기
                  </button>
                )}
                {matrix && (
                  <span className="tag">
                    {matrix.basis.time_bucket} · 수집원 {matrix.rows.length}개 · 대상 {matrix.subjects.length}개
                  </span>
                )}
              </div>
            </div>
            <div className="card-b">
              {matrixError && (
                <div className="note">
                  <div>
                    <b>API 오류:</b> {matrixError}
                  </div>
                </div>
              )}
              {matrix && (
                <>
                  <div className="mx-bar">
                    <button
                      type="button"
                      className={`btn sm${matrixMode === "share" ? " on" : ""}`}
                      data-testid="mx-mode-share"
                      onClick={() => setMatrixMode("share")}
                    >
                      비율
                    </button>
                    <button
                      type="button"
                      className={`btn sm${matrixMode === "count" ? " on" : ""}`}
                      data-testid="mx-mode-count"
                      onClick={() => setMatrixMode("count")}
                    >
                      건수
                    </button>
                    <button
                      type="button"
                      className="btn sm"
                      data-testid="mx-order-articles"
                      onClick={() => setMatrixOrder(matrixOrder === "articles" ? "source" : "articles")}
                    >
                      {matrixOrder === "articles" ? "수집원순" : "기사 수순"}
                    </button>
                    <span className="mx-hint">
                      셀이 0 이어도 0% 로 칠하지 않습니다 — 수집 없음은 따로 적습니다.
                    </span>
                  </div>
                  <div className="mx-wrap">
                    <table className="mx-table">
                      <thead>
                        <tr>
                          <th className="mx-left">수집원</th>
                          <th className="mx-left">기사 수</th>
                          {matrixColumns.map((subject) => (
                            <th key={subject}>
                              <button
                                type="button"
                                className="mx-sort"
                                data-testid={`mx-col-${subject}`}
                                onClick={() => setMatrixColumn(matrixColumn === subject ? "" : subject)}
                              >
                                {subject}
                              </button>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {matrixAxes.map((axisName) => (
                          <Fragment key={axisName}>
                            <tr className="mx-axis">
                              <td className="mx-left" colSpan={2 + matrixColumns.length}>
                                <button
                                  type="button"
                                  data-testid={`mx-axis-${axisName}`}
                                  onClick={() =>
                                    setMatrixFold(
                                      matrixFold.includes(axisName)
                                        ? matrixFold.filter((a) => a !== axisName)
                                        : [...matrixFold, axisName],
                                    )
                                  }
                                >
                                  {axisName} · {matrixRows.filter((row) => row.axis === axisName).length}개 수집원 ·{" "}
                                  {matrixFold.includes(axisName) ? "펼치기" : "접기"}
                                </button>
                              </td>
                            </tr>
                            {!matrixFold.includes(axisName) &&
                              matrixRows
                                .filter((row) => row.axis === axisName)
                                .map((row) => (
                                  <tr
                                    key={row.source_id}
                                    className={row.below_min_sample ? "mx-dim" : ""}
                                    data-testid={`mx-row-${row.source_id}`}
                                  >
                                    <td className="mx-left mono">{row.source_id}</td>
                                    <td className="mx-left mono">
                                      {row.no_articles ? "수집 없음" : `${row.article_count}건`}
                                    </td>
                                    {matrixColumns.map((subject) => {
                                      const cell = row.cells.find((c) => c.subject === subject);
                                      if (row.no_articles) {
                                        return (
                                          <td key={subject} className="mx-none">
                                            수집 없음
                                          </td>
                                        );
                                      }
                                      if (!cell || cell.raw_count === 0) {
                                        return <td key={subject}>·</td>;
                                      }
                                      return (
                                        <td key={subject}>
                                          <Link
                                            to={`/fairness?axis=${encodeURIComponent(row.axis)}&subject=${encodeURIComponent(
                                              subject,
                                            )}&source_id=${encodeURIComponent(row.source_id)}`}
                                            data-testid={`mx-cell-${row.source_id}-${subject}`}
                                          >
                                            {matrixMode === "share" ? pct(cell.share) : `${cell.raw_count}건`}
                                          </Link>{" "}
                                          {/* AC3.11 · STP-pick-cell — the cell opens the subject's
                                              trend as this collector contributed it. The collector
                                              condition rides in the path, so the screen it opens
                                              says which condition the numbers answer. */}
                                          <Link
                                            className="mx-drill"
                                            to={sourceTrendPath(row.axis, subject, row.source_id)}
                                            data-testid={`mx-cell-trend-${row.source_id}-${subject}`}
                                          >
                                            추세
                                          </Link>
                                        </td>
                                      );
                                    })}
                                  </tr>
                                ))}
                          </Fragment>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="src-lede">
                    셀은 <b>그 수집원 안에서</b> 그 대상이 차지한 비율이라 한 행이 100% 로 합쳐집니다.
                    수집원 간 가중이 없어 다른 화면의 정규화 비율과 직접 비교하지 않습니다. 기사 수가{" "}
                    {matrix.basis.min_sample}건 미만인 행은 흐리게 표시했습니다.
                  </p>
                </>
              )}
            </div>
          </div>

          {/* CMP-ranklist — 기여 뉴스. 고른 대상의 값을 만든 개별 기사들(AC3.10). */}
          <div className="card art-card">
            <div className="card-h">
              <h3>기여 뉴스</h3>
              <span className="sub">
                이 데이터 포인트를 만든 개별 기사 · {subject} · {bucket} ({unitLabel} 단위)
              </span>
              <div className="r">
                <span className="tag art-count">
                  {contrib ? `목록 ${contrib.basis.total}건 · 원시 카운트 ${contrib.basis.raw_count}건` : "불러오는 중…"}
                </span>
              </div>
            </div>
            <div className="card-b">
              {source !== ALL_SOURCES && (
                <div className="note art-active" data-testid="art-active-filter">
                  <div>
                    <b>적용 중 필터:</b> 수집원 <span className="mono">{source}</span> · {articles.length}건만 보입니다.{" "}
                    <button type="button" className="btn sm" onClick={() => setSource(ALL_SOURCES)}>
                      필터 해제
                    </button>
                  </div>
                </div>
              )}
              <div className="formrow art-filters">
                <label className="fld art-src">
                  <span className="fl">수집원으로 좁히기</span>
                  <select
                    name="art-source"
                    value={source}
                    onChange={(e) => setSource(e.target.value)}
                  >
                    <option value={ALL_SOURCES}>전체 ({contrib?.basis.total ?? 0}건)</option>
                    {sources.map((sc) => (
                      <option key={sc.source_id} value={sc.source_id}>
                        {sc.source_id} ({sc.listed}건)
                      </option>
                    ))}
                  </select>
                </label>
                <label className="chk art-dup">
                  <input
                    type="checkbox"
                    name="art-dup-only"
                    checked={dupOnly}
                    onChange={(e) => setDupOnly(e.target.checked)}
                  />
                  본문 중복으로 잡힌 것만
                </label>
              </div>

              {contribError === INDEX_NOT_READY && <IndexNotReady />}
              {contribError && contribError !== INDEX_NOT_READY && (
                <div className="note">
                  <div>
                    <b>기여 기사 조회 실패:</b> {contribError}
                  </div>
                </div>
              )}

              {contrib && !reconciles && (
                <div className="note art-mismatch">
                  <div>
                    <b>목록 건수가 원시 카운트와 다릅니다.</b> 목록 {contrib.basis.total}건 ↔ 원시 카운트{" "}
                    {contrib.basis.raw_count}건 — 둘이 갈리면 이 목록은 화면의 값을 설명하지 못합니다.
                    수를 맞춰 보이려고 목록을 깎지 않고, 갈렸다고 적습니다.
                  </div>
                </div>
              )}

              {contrib && articles.length === 0 && (
                <div className="placeholder-note">
                  {dupOnly
                    ? "본문 중복으로 잡힌 기사가 이 목록에 없습니다."
                    : "이 값에 기여한 기사가 없습니다 — 빈 목록을 지어내지 않습니다."}
                </div>
              )}

              <div className="art-list">
                {articles.map((row) => (
                  <div className="art-row" key={row.record_id}>
                    <div className="art-head">
                      <button
                        type="button"
                        className="art-title art-open"
                        aria-expanded={openArticle === row.record_id}
                        data-testid={`art-open-${row.record_id}`}
                        onClick={() =>
                          setOpenArticle(openArticle === row.record_id ? null : row.record_id)
                        }
                      >
                        {row.title}
                      </button>
                      {row.sentiment ? (
                        <span
                          className={`badge ${sentimentBadge(row.sentiment)} art-sent`}
                          data-testid={`art-sent-${row.record_id}`}
                        >
                          {sentimentLabel(row.sentiment)}
                        </span>
                      ) : (
                        <span className="badge b-neu art-sent" data-testid={`art-sent-${row.record_id}`}>
                          미분석
                        </span>
                      )}
                      {row.body_duplicate && (
                        <span className="badge b-neu art-dup-badge">본문 중복 {row.body_shares}건</span>
                      )}
                    </div>
                    <div className="art-meta">
                      <span className="meta">수집원 {row.source_id}</span>
                      <span className="meta">수집 {row.collected_at}</span>
                      <span className="meta mono">{row.record_id}</span>
                    </div>
                    <div className="art-links">
                      <a className="btn sm" href={row.source_url} target="_blank" rel="noreferrer">
                        원문 열기 ↗
                      </a>
                      <Link className="btn sm" to={`/trace?record_id=${encodeURIComponent(row.record_id)}`}>
                        원문 역추적 →
                      </Link>
                      <Link className="btn sm" to={`/debug?record_id=${encodeURIComponent(row.record_id)}`}>
                        판단 되짚기 →
                      </Link>
                      {!row.body_available && <span className="meta">수집 시점 본문 미확보</span>}
                    </div>
                    {openArticle === row.record_id && (
                      <div className="note art-detail" data-testid={`art-detail-${row.record_id}`}>
                        <div>
                          {detailError && (
                            <>
                              <b>기사 상세 조회 실패:</b> {detailError}
                            </>
                          )}
                          {!detail && !detailError && <span>불러오는 중…</span>}
                          {detail && !detail.found && <span>이 기록을 찾지 못했습니다.</span>}
                          {detail && detail.found && detail.bronze && (
                            <>
                              <b>보존된 원문 전체</b>
                              <p>
                                {detail.bronze.body_text ||
                                  "보존된 원문 텍스트가 없습니다 — 수집 시점 본문 미확보입니다."}
                              </p>
                              <p>
                                <a
                                  className="btn sm"
                                  href={detail.bronze.source_url}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  원문 링크 ↗
                                </a>{" "}
                                <span className="meta">
                                  {detail.bronze.body_preserved
                                    ? "링크 상태와 무관하게 보존 원문으로 열람 가능"
                                    : "보존 원문 없음 — 링크가 열려야만 원문을 볼 수 있습니다"}
                                </span>
                              </p>
                              {detail.silver ? (
                                <>
                                  <b>분석 결과</b>
                                  <p className="mono">
                                    서술 대상 {detail.silver.narrative_subjects.join(", ") || "—"} · 카테고리{" "}
                                    {(detail.silver.subject_categories ?? []).join(", ") || "—"} · 분위기{" "}
                                    {detail.silver.sentiment ?? "미분석"}
                                  </p>
                                  {detail.silver.sentiment_rationale && (
                                    <>
                                      <b>판단 근거</b>
                                      <p>{detail.silver.sentiment_rationale}</p>
                                    </>
                                  )}
                                </>
                              ) : (
                                <p>이 기사는 분석되지 않았습니다.</p>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="art-hints" data-testid="art-hints">
                <div>
                  <b>「원문 열기」가 열리지 않으면</b> — 링크가 만료·404여도 수집 시점에 보존한 원문 전체는 남아
                  있습니다.
                  <Link className="btn sm" to="/trace">
                    보존 원문으로 이어서 보기 →
                  </Link>
                </div>
                <div>
                  <b>기사가 이 대상이 아니라면</b> — 분류 규칙 자체의 문제입니다. 범위를 정해 다시 분석하는 운영
                  흐름으로 넘깁니다.
                  <Link className="btn sm" to="/reprocess">
                    재처리 범위 정하기 →
                  </Link>
                </div>
              </div>
            </div>
          </div>

          <MapStrip
            chips={[
              { value: "JRN-spike-verification", text: "여정" },
              { value: "STP-check-normalized · STP-drilldown-articles", text: "단계" },
              { value: "AC3.1 · AC3.8", text: "정규화 · 구분 표기" },
              { text: `${rows.length}개 대상 · ${data.basis.raw_total}건` },
              { text: `${subject} 기여 기사 ${contrib?.basis.total ?? 0}건` },
            ]}
          />
        </>
      )}
    </>
  );
}
