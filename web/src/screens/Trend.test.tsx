/// <reference types="vite/client" />
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Trend } from "./Trend";
import type { TrendResponse } from "../api/types";
import { fairnessPath } from "./fairnessPath";

function renderTrend(entry = "/trend") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Trend />
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  // 저장소도 테스트 사이에 살아남는다 — 지우지 않으면 앞 테스트가 남긴 조건이 다음 테스트의 진입 조건이 된다.
  localStorage.clear();
  sessionStorage.clear();
});

const BUCKETS = ["2026-06-23T12", "2026-06-23T13", "2026-06-23T14"];

function seriesResponse(buckets: string[], shares: number[]): TrendResponse {
  return {
    axis: "KR",
    subject: "기준금리",
    basis: {
      bucket_unit: "hour",
      first_bucket: buckets[0],
      latest_bucket: buckets[buckets.length - 1],
      buckets,
      normalized: true,
    },
    series: [
      {
        subject: "기준금리",
        selected: true,
        latest_share: shares[shares.length - 1],
        delta: 0,
        points: buckets.map((b, i) => ({ time_bucket: b, normalized_share: shares[i], raw_count: 1 })),
      },
    ],
  };
}

function axisLabels(container: HTMLElement, anchor: "middle" | "end"): string[] {
  return Array.from(container.querySelectorAll("text.axlab"))
    .filter((el) => el.getAttribute("y") === "240" && (el.getAttribute("text-anchor") ?? "") === anchor)
    .map((el) => el.textContent ?? "");
}

function response(selected = "기준금리"): TrendResponse {
  const series = [
    { subject: "기준금리", shares: [0.2, 0.3, 0.5], delta: 20 },
    { subject: "삼성전자", shares: [0.5, 0.4, 0.3], delta: -10 },
  ];
  return {
    axis: "KR",
    subject: selected,
    basis: {
      bucket_unit: "hour",
      first_bucket: BUCKETS[0],
      latest_bucket: BUCKETS[2],
      buckets: BUCKETS,
      normalized: true,
    },
    series: series.map((s) => ({
      subject: s.subject,
      selected: s.subject === selected,
      latest_share: s.shares[2],
      delta: s.delta,
      points: s.shares.map((share, i) => ({
        time_bucket: BUCKETS[i],
        normalized_share: share,
        raw_count: Math.round(share * 100),
      })),
    })),
  };
}

function stubTrend(bodies: TrendResponse[]) {
  const urls: string[] = [];
  let call = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      urls.push(url);
      const body = bodies[Math.min(call, bodies.length - 1)];
      call += 1;
      return { ok: true, status: 200, statusText: "OK", json: async () => body };
    }),
  );
  return urls;
}

function polylinePoints(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll("polyline")).map((el) =>
    el.getAttribute("points") ?? "",
  );
}

function legendNames(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll(".trend-legend > span")).map((el) =>
    (el.textContent ?? "").trim(),
  );
}


// The collector condition the entry carried has to reach the API and stay on
// the screen — a trend that quietly answered about the whole axis would be a
// different question than the reader asked.
it("keeps the collector condition the entry carried", async () => {
  const urls = stubTrend([response()]);
  const { container } = renderTrend("/trend?axis=KR&subject=기준금리&source_id=yna");

  await waitFor(() => expect(container.querySelectorAll("polyline")).toHaveLength(1));

  expect(urls[0]).toContain("source_id=yna");
  const note = container.querySelector('[data-testid="tr-source"]');
  expect(note?.textContent).toContain("yna");
  expect(container.textContent).toContain("수집원 yna 조건");
  // The decomposition carries the three collection axes only — offering the
  // folded ALL axis here would answer a different question.
  expect([...container.querySelectorAll(".seg button")].map((b) => b.textContent)).not.toContain(
    "전체",
  );
});

describe("Trend", () => {
  it("plots one x position per bucket, in bucket order", async () => {
    stubTrend([response()]);
    const { container } = renderTrend();

    await waitFor(() => expect(container.querySelectorAll("polyline")).toHaveLength(1));

    const [lead] = polylinePoints(container);
    const xs = lead.split(" ").map((p) => Number.parseFloat(p.split(",")[0]));
    const ys = lead.split(" ").map((p) => Number.parseFloat(p.split(",")[1]));

    expect(xs).toHaveLength(BUCKETS.length);
    expect(xs[0]).toBeLessThan(xs[1]);
    expect(xs[1]).toBeLessThan(xs[2]);
    // The lead series rises 0.2 -> 0.3 -> 0.5, and SVG y grows downward, so a
    // rising share has to come back as a falling y. This is what catches an
    // inverted scale, which a shares-only assertion would miss.
    expect(ys[0]).toBeGreaterThan(ys[1]);
    expect(ys[1]).toBeGreaterThan(ys[2]);
  });

  it("labels at most seven buckets, dated once the window spans days", async () => {
    const start = Date.UTC(2026, 8, 24, 2);
    const buckets = Array.from({ length: 100 }, (_, i) =>
      new Date(start + i * 3_600_000).toISOString().slice(0, 13),
    );
    stubTrend([seriesResponse(buckets, buckets.map(() => 0.01))]);
    const { container } = renderTrend();

    await waitFor(() => expect(container.querySelectorAll("polyline")).toHaveLength(1));
    const ticks = [...axisLabels(container, "middle"), ...axisLabels(container, "end")];
    expect(ticks).toHaveLength(7);
    expect(ticks[0]).toBe("09-24 02시");
    expect(axisLabels(container, "end")).toEqual(["09-28 05시"]);
  });

  it("keeps same-day hourly ticks to the hour", async () => {
    stubTrend([response()]);
    const { container } = renderTrend();

    await waitFor(() => expect(container.querySelectorAll("polyline")).toHaveLength(1));
    expect(axisLabels(container, "middle")).toEqual(["12시", "13시", "14시"]);
  });

  it("steps the share axis so no two gridline labels read the same", async () => {
    stubTrend([seriesResponse(["2026-06-23T12", "2026-06-23T13"], [0.004, 0.019])]);
    const { container } = renderTrend();

    await waitFor(() => expect(container.querySelectorAll("polyline")).toHaveLength(1));
    const labels = Array.from(container.querySelectorAll("svg.trend-chart text.axlab"))
      .filter((el) => el.getAttribute("text-anchor") === "end" && el.getAttribute("x") === "48")
      .map((el) => el.textContent);
    expect(labels).toEqual(["2.0%", "1.5%", "1.0%", "0.5%", "0"]);
  });

  it("draws the picked subject alone until 겹쳐 보기 is opted into", async () => {
    stubTrend([response()]);
    const { container } = renderTrend();

    await waitFor(() => expect(container.querySelectorAll("polyline")).toHaveLength(1));
    const box = container.querySelector("input[name='tr-compare']") as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(box.closest("label")?.textContent).toContain("상위 대상 3개를 겹쳐 보기");
    expect(legendNames(container)).toEqual(["기준금리"]);
    expect(container.querySelectorAll("table.tbl tr.click")).toHaveLength(2);
    const [soloPoints] = polylinePoints(container);
    const soloStroke = container.querySelector("polyline")?.getAttribute("stroke");

    fireEvent.click(box);

    await waitFor(() => expect(container.querySelectorAll("polyline")).toHaveLength(2));
    expect(legendNames(container)).toEqual(["기준금리", "삼성전자"]);
    expect(polylinePoints(container)[0]).toBe(soloPoints);
    expect(container.querySelector("polyline")?.getAttribute("stroke")).toBe(soloStroke);

    fireEvent.click(box);

    await waitFor(() => expect(container.querySelectorAll("polyline")).toHaveLength(1));
  });

  it("shows the selected subject's headline share and delta", async () => {
    stubTrend([response()]);
    const { container } = renderTrend();

    await waitFor(() => expect(container.querySelector(".metric .mv")).not.toBeNull());
    expect(container.querySelector(".metric .mv")?.textContent).toContain("50.0");
    expect(container.querySelector(".metric .md")?.textContent).toContain("▲ 20.0%p");
  });

  it("re-asks the API for the subject the reader picks", async () => {
    const urls = stubTrend([response(), response("삼성전자")]);
    const { container } = renderTrend();

    await waitFor(() => expect(container.querySelectorAll("table.tbl tr.click")).toHaveLength(2));
    // The comparison table doubles as the picker, as the mockup's
    // `STP-drill-trend` draws it: selecting resolves server side, because the
    // comparison set itself depends on which subject is selected.
    fireEvent.click(container.querySelectorAll("table.tbl tr.click")[1]);

    await waitFor(() => expect(urls).toHaveLength(2));
    expect(urls[0]).toContain("/api/trend?axis=KR");
    expect(urls[0]).not.toContain("subject=");
    expect(urls[1]).toContain(`subject=${encodeURIComponent("삼성전자")}`);

    await waitFor(() =>
      expect(container.querySelector("table.tbl tr.click.on")?.textContent).toContain("삼성전자"),
    );
  });

  it("puts the window mean beside the current share, as the mockup's table does", async () => {
    stubTrend([response()]);
    const { container } = renderTrend();

    await waitFor(() => expect(container.querySelectorAll("table.tbl tr.click")).toHaveLength(2));

    const headers = Array.from(container.querySelectorAll("table.tbl thead th")).map(
      (th) => th.textContent ?? "",
    );
    expect(headers[1]).toBe("현재 점유율");
    expect(headers[2]).toBe("구간 평균");

    // 기준금리 rises 0.2 -> 0.3 -> 0.5: the mean (33.3%) is a *different* number
    // from the latest share (50.0%), so a column that copies the headline value
    // instead of averaging the buckets fails here.
    const lead = container.querySelectorAll("table.tbl tbody tr")[0].querySelectorAll("td");
    expect(lead[1].textContent).toBe("50.0%");
    expect(lead[2].textContent).toBe("33.3%");

    const other = container.querySelectorAll("table.tbl tbody tr")[1].querySelectorAll("td");
    expect(other[1].textContent).toBe("30.0%");
    expect(other[2].textContent).toBe("40.0%");
  });

  it("says an axis has nothing aggregated instead of drawing an empty chart", async () => {
    const empty: TrendResponse = {
      axis: "KR",
      subject: "",
      basis: {
        bucket_unit: "",
        first_bucket: "",
        latest_bucket: "",
        buckets: [],
        normalized: true,
      },
      series: [],
    };
    stubTrend([empty]);
    const { container } = renderTrend();

    await waitFor(() => expect(container.querySelector(".trend-empty")).not.toBeNull());
    expect(container.querySelectorAll("polyline")).toHaveLength(0);
  });

  it("draws 기사 건수 bars under the share line, one per bucket, from raw_count", async () => {
    const res = seriesResponse(BUCKETS, [0.2, 0.3, 0.5]);
    res.series[0].points = res.series[0].points.map((p, i) => ({ ...p, raw_count: [2, 4, 8][i] }));
    stubTrend([res]);
    const { container } = renderTrend();

    await waitFor(() => expect(container.querySelector("[data-role='tr-bars']")).not.toBeNull());
    const bars = Array.from(container.querySelectorAll("[data-role='tr-bars'] rect"));
    expect(bars).toHaveLength(3);
    const heights = bars.map((b) => Number.parseFloat(b.getAttribute("height") ?? "0"));
    expect(heights[0]).toBeCloseTo(heights[2] / 4, 5);
    expect(heights[1]).toBeCloseTo(heights[2] / 2, 5);
    expect(container.querySelector("[data-role='tr-bars-sub']")?.textContent).toContain("최대 8건");
    expect(container.querySelector("[data-role='tr-gap-note']")).toBeNull();
  });

  it("marks a bucket the subject never appeared in with ○ and 언급 없음, not a zero", async () => {
    const res = seriesResponse(["2026-06-21", "2026-06-22", "2026-06-23"], [0.2, 0.3, 0.5]);
    res.basis.bucket_unit = "day";
    res.series[0].points = res.series[0].points.filter((p) => p.time_bucket !== "2026-06-22");
    stubTrend([res]);
    const { container } = renderTrend();

    await waitFor(() => expect(container.querySelector("[data-role='tr-gap']")).not.toBeNull());
    expect(container.querySelectorAll("[data-role='tr-gap']")).toHaveLength(1);
    expect(container.querySelector("[data-role='tr-bars']")?.textContent).toContain("언급 없음");
    expect(container.querySelector("[data-role='tr-gap-note']")).not.toBeNull();
  });

  it("does not offer a bucket-unit switch while rollups are unimplemented", async () => {
    stubTrend([response()]);
    const { container } = renderTrend();

    await waitFor(() => expect(container.querySelectorAll("polyline")).toHaveLength(1));
    const labels = Array.from(container.querySelectorAll("button")).map((b) => b.textContent ?? "");
    expect(labels.filter((l) => ["시간", "일", "주"].includes(l.trim()))).toHaveLength(0);
    expect(container.querySelectorAll(".seg button")).toHaveLength(4);
  });

  it("offers 전체 beside the three axes, and draws it from serving's ALL axis", async () => {
    const urls = stubTrend([response(), { ...response(), axis: "ALL" }]);
    const { container } = renderTrend("/trend?axis=KR&subject=기준금리");

    await waitFor(() => expect(container.querySelectorAll("polyline")).toHaveLength(1));
    const tabs = [...container.querySelectorAll<HTMLButtonElement>(".seg button")];
    expect(tabs.map((t) => t.textContent)).toEqual(["전체", "한국", "미국", "전세계"]);

    fireEvent.click(tabs[0]);
    await waitFor(() => expect(urls).toHaveLength(2));
    expect(urls[1]).toBe("/api/trend?axis=ALL");
    await waitFor(() => expect(container.querySelector(".axpill")?.className).toBe("axpill ax-all"));
    expect(container.querySelector(".axpill")?.textContent).toBe("ALL");
  });

  it("reopens on the conditions the reader left", async () => {
    const urls = stubTrend([response(), response("삼성전자")]);
    const first = renderTrend();

    await waitFor(() =>
      expect(first.container.querySelectorAll("table.tbl tr.click")).toHaveLength(2),
    );
    fireEvent.click(first.container.querySelectorAll("table.tbl tr.click")[1]);
    await waitFor(() => expect(urls).toHaveLength(2));
    first.unmount();

    const again = renderTrend();
    await waitFor(() => expect(urls).toHaveLength(3));
    expect(urls[2]).toContain(`subject=${encodeURIComponent("삼성전자")}`);

    await waitFor(() =>
      expect(again.container.querySelector("table.tbl tr.click.on")?.textContent).toContain("삼성전자"),
    );
  });

  it("keeps the reader's conditions past the tab, like the dash brief card does", async () => {
    const urls = stubTrend([response(), response("삼성전자")]);
    const { container, unmount } = renderTrend();

    await waitFor(() => expect(container.querySelectorAll("table.tbl tr.click")).toHaveLength(2));
    fireEvent.click(container.querySelectorAll("table.tbl tr.click")[1]);
    await waitFor(() => expect(urls).toHaveLength(2));
    unmount();

    expect(sessionStorage.getItem("econ-monitor:trend:view")).toBeNull();
    const stored = localStorage.getItem("econ-monitor:trend:view");
    expect(stored).not.toBeNull();
    expect(JSON.parse(stored as string)).toMatchObject({ subject: "삼성전자" });
  });

  it("opens the subject the entry query names, not the axis default", async () => {
    const urls = stubTrend([response("삼성전자")]);
    renderTrend(`/trend?axis=KR&subject=${encodeURIComponent("삼성전자")}`);

    await waitFor(() => expect(urls).toHaveLength(1));
    expect(urls[0]).toContain("axis=KR");
    expect(urls[0]).toContain(`subject=${encodeURIComponent("삼성전자")}`);
  });

  it("carries the axis the entry query names", async () => {
    const urls = stubTrend([response()]);
    renderTrend("/trend?axis=US");

    await waitFor(() => expect(urls).toHaveLength(1));
    expect(urls[0]).toContain("/api/trend?axis=US");
    expect(urls[0]).not.toContain("subject=");
  });

  it("lets the entry query beat the session the reader left behind", async () => {
    const first = stubTrend([response(), response("삼성전자")]);
    const left = renderTrend();
    await waitFor(() => expect(left.container.querySelectorAll("table.tbl tr.click")).toHaveLength(2));
    fireEvent.click(left.container.querySelectorAll("table.tbl tr.click")[1]);
    await waitFor(() => expect(first).toHaveLength(2));
    left.unmount();

    const urls = stubTrend([response()]);
    renderTrend(`/trend?axis=KR&subject=${encodeURIComponent("기준금리")}`);

    await waitFor(() => expect(urls).toHaveLength(1));
    expect(urls[0]).toContain(`subject=${encodeURIComponent("기준금리")}`);
    expect(urls[0]).not.toContain(encodeURIComponent("삼성전자"));
  });
});

it("hands the axis and the selected subject to the spike check", async () => {
  stubTrend([response("삼성전자")]);
  const { container } = renderTrend("/trend?axis=KR&subject=%EC%82%BC%EC%84%B1%EC%A0%84%EC%9E%90");

  await waitFor(() => expect(container.querySelector(".trend-spike-exit a")).not.toBeNull());
  expect(container.querySelector(".trend-spike-exit a")?.getAttribute("href")).toBe(
    fairnessPath("KR", "삼성전자"),
  );
});

it("offers no spike check from the all-axes view", async () => {
  stubTrend([{ ...response("삼성전자"), axis: "ALL" }]);
  const { container } = renderTrend("/trend?axis=ALL&subject=%EC%82%BC%EC%84%B1%EC%A0%84%EC%9E%90");

  await waitFor(() => expect(container.querySelector(".trend-side .metric")).not.toBeNull());
  expect(container.querySelector(".trend-spike-exit")).toBeNull();
});

it("re-asks the API with the unit the reader picks and keeps the radios while it reloads", async () => {
  const urls = stubTrend([response()]);
  const { container } = renderTrend();

  await waitFor(() => expect(container.querySelector('[data-role="tr-unit"]')).not.toBeNull());
  expect(urls[0]).not.toContain("unit=");
  const radios = () => Array.from(container.querySelectorAll<HTMLInputElement>('input[name="tr-unit"]'));
  expect(radios().map((r) => r.value)).toEqual(["hour", "day", "week"]);
  expect(radios().find((r) => r.checked)?.value).toBe("hour");

  fireEvent.click(radios().find((r) => r.value === "week")!);

  await waitFor(() => expect(urls).toHaveLength(2));
  expect(urls[1]).toContain("unit=week");
  await waitFor(() => expect(container.querySelector('[data-role="tr-reloading"]')).toBeNull());
  expect(container.querySelector('[data-role="tr-plot"]')).not.toBeNull();
});
