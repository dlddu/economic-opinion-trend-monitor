import pytest
from econ_aggregation.aggregate import (
    ALL_AXIS,
    BUCKET_UNITS,
    _bucket,
    bucket_articles,
    build_axis_sentiment,
    build_axis_sentiment_all_units,
    build_subject_trends,
    build_subject_trends_all_units,
    subject_sentiment,
)


def _bronze(rid: str, axis: str, source: str, hour: int = 14) -> dict:
    return {
        "record_id": rid,
        "source_id": source,
        "axis": axis,
        "collected_at": f"2026-06-23T{hour:02d}:00:00+00:00",
    }


def _silver(rid: str, subjects: list[str], sentiment: str | None, status: str) -> dict:
    return {
        "record_id": rid,
        "narrative_subjects": subjects,
        "sentiment": sentiment,
        "analysis_status": status,
    }


def _axes(rows: list[dict]) -> list[dict]:
    return [row for row in rows if row["axis"] != ALL_AXIS]


def test_subject_trend_shares_sum_to_one_per_axis() -> None:
    bronze = [_bronze("1", "KR", "src"), _bronze("2", "KR", "src")]
    silver = [
        _silver("1", ["A"], "positive", "analyzed"),
        _silver("2", ["B"], "neutral", "analyzed"),
    ]
    kr = [t for t in build_subject_trends(bronze, silver) if t["axis"] == "KR"]
    assert round(sum(t["normalized_share"] for t in kr), 2) == 1.0
    assert all(t["bucket_unit"] == "hour" for t in kr)


def test_subject_trend_delta_and_spark_come_from_real_buckets() -> None:
    # 1/2 -> 3/4 (and the mirror image for B) keeps the deltas exact — nothing below rounds.
    bronze = [
        _bronze("1", "KR", "src", hour=14),
        _bronze("2", "KR", "src", hour=14),
        _bronze("3", "KR", "src", hour=15),
        _bronze("4", "KR", "src", hour=15),
        _bronze("5", "KR", "src", hour=15),
        _bronze("6", "KR", "src", hour=15),
    ]
    silver = [
        _silver("1", ["A"], "positive", "analyzed"),
        _silver("2", ["B"], "neutral", "analyzed"),
        _silver("3", ["A"], "positive", "analyzed"),
        _silver("4", ["A"], "positive", "analyzed"),
        _silver("5", ["A"], "positive", "analyzed"),
        _silver("6", ["B"], "neutral", "analyzed"),
    ]
    rows = {
        (t["subject"], t["time_bucket"]): t
        for t in build_subject_trends(bronze, silver)
        if t["axis"] == "KR"
    }

    assert rows[("A", "2026-06-23T14")]["normalized_share"] == 0.5
    assert rows[("A", "2026-06-23T15")]["normalized_share"] == 0.75

    assert rows[("A", "2026-06-23T14")]["delta"] == 0.0
    assert rows[("A", "2026-06-23T14")]["spark"] == [0.5]

    assert rows[("A", "2026-06-23T15")]["delta"] == 25.0
    assert rows[("A", "2026-06-23T15")]["spark"] == [0.5, 0.75]
    assert rows[("B", "2026-06-23T15")]["delta"] == -25.0

    assert rows[("A", "2026-06-23T15")]["raw_count"] == 3


def test_subject_trend_single_bucket_is_not_a_synthetic_ramp() -> None:
    bronze = [_bronze("1", "KR", "src")]
    silver = [_silver("1", ["A"], "positive", "analyzed")]
    (row,) = [t for t in build_subject_trends(bronze, silver) if t["axis"] == "KR"]
    assert row["delta"] == 0.0
    assert row["spark"] == [row["normalized_share"]]


def test_axis_sentiment_separates_unanalyzed() -> None:
    bronze = [_bronze("1", "KR", "src"), _bronze("2", "KR", "src")]
    silver = [
        _silver("1", ["A"], "positive", "analyzed"),
        _silver("2", ["A"], None, "unanalyzed"),
    ]
    kr = next(r for r in build_axis_sentiment(bronze, silver) if r["axis"] == "KR")
    assert kr["analyzed_total"] == 1
    assert kr["distribution"]["unanalyzed"] == 0.5
    assert kr["distribution"]["positive"] == 1.0


# Two hours of one day, a second day in the same ISO week and a third in the next —
# so "day" and "week" each have something to actually roll up and a boundary to get wrong.
_SPAN = [
    ("1", "2026-06-23T14:00:00+00:00", ["A"]),
    ("2", "2026-06-23T14:30:00+00:00", ["B"]),
    ("3", "2026-06-23T15:00:00+00:00", ["A"]),
    ("4", "2026-06-28T09:00:00+00:00", ["A"]),
    ("5", "2026-06-29T09:00:00+00:00", ["B"]),
]


def _span_bronze() -> list[dict]:
    return [
        {"record_id": rid, "source_id": "src", "axis": "KR", "collected_at": stamp}
        for rid, stamp, _ in _SPAN
    ]


def _span_silver() -> list[dict]:
    return [_silver(rid, subjects, "positive", "analyzed") for rid, _, subjects in _SPAN]


def test_bucket_labels_are_zero_padded_per_unit() -> None:
    stamp = "2026-06-23T14:37:02+00:00"
    assert _bucket(stamp) == "2026-06-23T14"
    assert _bucket(stamp, "hour") == "2026-06-23T14"
    assert _bucket(stamp, "day") == "2026-06-23"
    assert _bucket(stamp, "week") == "2026-W26"
    assert _bucket("2026-06-29T09:00:00+00:00", "week") == "2026-W27"


def test_unknown_bucket_unit_is_refused_rather_than_silently_hour() -> None:
    with pytest.raises(ValueError, match="unknown bucket unit"):
        _bucket("2026-06-23T14:00:00+00:00", "fortnight")


def test_every_unit_is_emitted_finest_first() -> None:
    rows = build_subject_trends_all_units(_span_bronze(), _span_silver())
    units = [row["bucket_unit"] for row in rows]
    assert set(units) == set(BUCKET_UNITS)
    # Readers that stop at the first unit they recognize get the default (AC3.3: 기본 단위는 시간).
    assert units == sorted(units, key=lambda u: BUCKET_UNITS.index(u))


def test_rollup_raw_counts_equal_the_sum_of_the_finer_buckets() -> None:
    bronze, silver = _span_bronze(), _span_silver()
    by_unit = {unit: _axes(build_subject_trends(bronze, silver, unit)) for unit in BUCKET_UNITS}

    def counts(unit: str) -> dict[tuple[str, str], int]:
        return {(row["time_bucket"], row["subject"]): row["raw_count"] for row in by_unit[unit]}

    hours, days, weeks = counts("hour"), counts("day"), counts("week")

    for (day, subject), n in days.items():
        rolled = sum(c for (bucket, s), c in hours.items() if s == subject and bucket[:10] == day)
        assert n == rolled, f"{day}/{subject}: day {n} != hours {rolled}"
    assert weeks[("2026-W26", "A")] == days[("2026-06-23", "A")] + days[("2026-06-28", "A")]
    assert weeks[("2026-W27", "B")] == days[("2026-06-29", "B")]

    for unit in BUCKET_UNITS:
        assert sum(row["raw_count"] for row in by_unit[unit]) == len(_SPAN)


def test_rollup_shares_stay_a_distribution_inside_each_bucket() -> None:
    bronze, silver = _span_bronze(), _span_silver()
    for unit in BUCKET_UNITS:
        per_bucket: dict[str, float] = {}
        for row in _axes(build_subject_trends(bronze, silver, unit)):
            per_bucket[row["time_bucket"]] = (
                per_bucket.get(row["time_bucket"], 0.0) + row["normalized_share"]
            )
        for bucket, total in per_bucket.items():
            assert round(total, 2) == 1.0, f"{unit}/{bucket} shares sum to {total}"


def test_axis_sentiment_rolls_up_on_the_same_buckets() -> None:
    bronze, silver = _span_bronze(), _span_silver()
    by_unit = {
        unit: _axes(build_axis_sentiment_all_units(bronze, silver, (unit,)))
        for unit in BUCKET_UNITS
    }

    hours = {row["time_bucket"]: row["analyzed_total"] for row in by_unit["hour"]}
    days = {row["time_bucket"]: row["analyzed_total"] for row in by_unit["day"]}
    weeks = {row["time_bucket"]: row["analyzed_total"] for row in by_unit["week"]}

    assert days["2026-06-23"] == hours["2026-06-23T14"] + hours["2026-06-23T15"]
    assert weeks["2026-W26"] == days["2026-06-23"] + days["2026-06-28"]
    for unit in BUCKET_UNITS:
        assert sum(row["analyzed_total"] for row in by_unit[unit]) == len(_SPAN)


def test_default_unit_is_the_hour_so_existing_callers_are_unchanged() -> None:
    bronze, silver = _span_bronze(), _span_silver()
    assert build_subject_trends(bronze, silver) == build_subject_trends(bronze, silver, "hour")
    assert build_axis_sentiment(bronze, silver) == build_axis_sentiment(bronze, silver, "hour")


def _observed(rid: str, url: str, hour: int, source: str = "src") -> dict:
    return {**_bronze(rid, "KR", source, hour=hour), "source_url": url}


def test_day_bucket_counts_an_article_once_however_often_it_was_observed() -> None:
    bronze = [
        _observed("a14", "https://n.test/a", 14),
        _observed("a15", "https://n.test/a", 15),
        _observed("a16", "https://n.test/a", 16),
        _observed("b14", "https://n.test/b", 14),
    ]
    silver = [
        _silver("a14", ["A"], "positive", "analyzed"),
        _silver("a15", ["A"], "positive", "analyzed"),
        _silver("a16", ["A"], "positive", "analyzed"),
        _silver("b14", ["B"], "neutral", "analyzed"),
    ]
    day = {t["subject"]: t for t in _axes(build_subject_trends(bronze, silver, "day"))}
    assert day["A"]["raw_count"] == 1
    assert day["A"]["normalized_share"] == 0.5
    assert day["B"]["normalized_share"] == 0.5

    hour = [t for t in _axes(build_subject_trends(bronze, silver, "hour")) if t["subject"] == "A"]
    assert [t["raw_count"] for t in hour] == [1, 1, 1]

    sentiment = build_axis_sentiment(bronze, silver, "day")
    assert sentiment[0]["analyzed_total"] == 2
    assert sentiment[0]["distribution"]["positive"] == 0.5


def test_article_is_read_through_its_latest_observation_in_the_bucket() -> None:
    bronze = [_observed("a14", "https://n.test/a", 14), _observed("a15", "https://n.test/a", 15)]
    silver = [
        _silver("a15", ["new"], "negative", "analyzed"),
        _silver("a14", ["old"], "positive", "analyzed"),
    ]
    day = _axes(build_subject_trends(bronze, silver, "day"))
    assert [t["subject"] for t in day] == ["new"]
    assert build_axis_sentiment(bronze, silver, "day")[0]["distribution"]["negative"] == 1.0


def test_subject_repeated_within_one_analysis_counts_once() -> None:
    bronze = [_observed("1", "https://n.test/a", 14)]
    silver = [_silver("1", ["A", "A", "B"], "neutral", "analyzed")]
    rows = {t["subject"]: t for t in build_subject_trends(bronze, silver)}
    assert rows["A"]["raw_count"] == 1
    assert rows["A"]["normalized_share"] == 0.5


def test_subject_trend_counts_categories_and_falls_back_to_subjects_without_them() -> None:
    bronze = [_bronze("1", "KR", "src"), _bronze("2", "KR", "src"), _bronze("3", "KR", "src")]
    silver = [
        {**_silver("1", ["삼성전자"], "positive", "analyzed"), "subject_categories": ["반도체"]},
        {
            **_silver("2", ["SK하이닉스"], "neutral", "analyzed"),
            "subject_categories": ["반도체", "주식시장"],
        },
        # Written before categories existed: counted under its subjects.
        {**_silver("3", ["삼성전자"], "neutral", "analyzed"), "subject_categories": None},
    ]
    rows = {t["subject"]: t["raw_count"] for t in build_subject_trends(bronze, silver)}
    assert rows == {"반도체": 2, "주식시장": 1, "삼성전자": 1}


def test_all_axis_is_the_equal_mean_of_the_axis_shares() -> None:
    # kr: A 2/3 · B 1/3 over 3 articles, us: C 1 over 1 — each axis weighs 1/2, however many
    # articles it holds.
    bronze = [
        _bronze("1", "KR", "kr"),
        _bronze("2", "KR", "kr"),
        _bronze("3", "KR", "kr"),
        _bronze("4", "US", "us"),
    ]
    silver = [
        _silver("1", ["A"], "positive", "analyzed"),
        _silver("2", ["A"], "positive", "analyzed"),
        _silver("3", ["B"], "neutral", "analyzed"),
        _silver("4", ["C"], "negative", "analyzed"),
    ]
    every = {t["subject"]: t for t in build_subject_trends(bronze, silver) if t["axis"] == ALL_AXIS}
    assert {s: t["normalized_share"] for s, t in every.items()} == {
        "A": pytest.approx(0.3333, abs=2e-4),
        "B": pytest.approx(0.1667, abs=2e-4),
        "C": 0.5,
    }
    assert {s: t["raw_count"] for s, t in every.items()} == {"A": 2, "B": 1, "C": 1}


def test_all_axis_leaves_out_an_axis_with_no_data_in_the_bucket() -> None:
    # US reports only in the second hour: the first hour's ALL is KR alone, the second splits
    # 1/2 · 1/2 between KR and US.
    bronze = [
        _bronze("1", "KR", "kr", hour=10),
        _bronze("2", "KR", "kr", hour=11),
        _bronze("3", "US", "us", hour=11),
    ]
    silver = [
        _silver("1", ["A"], "neutral", "analyzed"),
        _silver("2", ["A"], "neutral", "analyzed"),
        _silver("3", ["B"], "neutral", "analyzed"),
    ]
    rows = [t for t in build_subject_trends(bronze, silver) if t["axis"] == ALL_AXIS]
    by_bucket = {(t["time_bucket"], t["subject"]): t["normalized_share"] for t in rows}
    assert by_bucket == {
        ("2026-06-23T10", "A"): 1.0,
        ("2026-06-23T11", "A"): 0.5,
        ("2026-06-23T11", "B"): 0.5,
    }


def test_all_axis_rows_follow_the_source_axes() -> None:
    bronze, silver = _span_bronze(), _span_silver()
    axes = [row["axis"] for row in build_subject_trends(bronze, silver, "day")]
    assert axes == sorted(axes, key=lambda a: a == ALL_AXIS)
    assert build_subject_trends([], []) == []
    assert build_axis_sentiment([], []) == []


def test_all_axis_sentiment_tallies_every_axis_together() -> None:
    bronze = [
        _bronze("1", "KR", "kr"),
        _bronze("2", "KR", "kr"),
        _bronze("3", "US", "us"),
        _bronze("4", "GLOBAL", "gl"),
    ]
    silver = [
        _silver("1", ["A"], "positive", "analyzed"),
        _silver("2", ["A"], "positive", "analyzed"),
        _silver("3", ["A"], "negative", "analyzed"),
        _silver("4", ["A"], None, "unanalyzed"),
    ]
    every = next(s for s in build_axis_sentiment(bronze, silver) if s["axis"] == ALL_AXIS)
    assert every["analyzed_total"] == 3
    assert every["distribution"]["positive"] == 0.6667
    assert every["distribution"]["negative"] == 0.3333
    assert every["distribution"]["unanalyzed"] == 0.25


def test_share_weights_sources_by_root_article_count_ac31_example() -> None:
    # AC3.1 example: source A 30 articles (15 semiconductor), source B 2 articles (all rates).
    # Pooled: 반도체 47% · 금리 6%; equal-source: 25% · 50%; √-weighted: ≈40% · ≈20%.
    bronze = [_bronze(f"a{i}", "KR", "A") for i in range(30)] + [
        _bronze(f"b{i}", "KR", "B") for i in range(2)
    ]
    silver = [
        _silver(f"a{i}", ["반도체" if i < 15 else "기타"], "neutral", "analyzed") for i in range(30)
    ]
    silver += [_silver(f"b{i}", ["금리"], "neutral", "analyzed") for i in range(2)]
    rows = {t["subject"]: t for t in build_subject_trends(bronze, silver) if t["axis"] == "KR"}
    assert rows["반도체"]["normalized_share"] == pytest.approx(0.397, abs=1e-3)
    assert rows["금리"]["normalized_share"] == pytest.approx(0.205, abs=1e-3)
    assert rows["반도체"]["raw_count"] == 15


def test_a_two_article_source_does_not_swing_the_share() -> None:
    bronze = [_bronze(f"a{i}", "KR", "A") for i in range(30)]
    silver = [_silver(f"a{i}", ["반도체"], "neutral", "analyzed") for i in range(30)]
    base = {
        t["subject"]: t["normalized_share"]
        for t in build_subject_trends(bronze, silver)
        if t["axis"] == "KR"
    }
    bronze += [_bronze(f"b{i}", "KR", "B") for i in range(2)]
    silver += [_silver(f"b{i}", ["금리"], "neutral", "analyzed") for i in range(2)]
    after = {
        t["subject"]: t["normalized_share"]
        for t in build_subject_trends(bronze, silver)
        if t["axis"] == "KR"
    }
    assert base == {"반도체": 1.0}
    assert after["금리"] < 0.21 and after["반도체"] > 0.79


def test_subject_sentiment_counts_per_source_and_weights_them_together() -> None:
    # Two sources, one subject, one bucket. Each source keeps its own counts — the
    # source condition answers without a second aggregation pass — and the pooled
    # row weights them the way AC3.1 weights the mention shares (AC3.4).
    bronze = [
        _bronze("1", "KR", "big"),
        _bronze("2", "KR", "big"),
        _bronze("3", "KR", "small"),
        _bronze("4", "KR", "small"),
    ]
    silver = [
        _silver("1", ["A"], "positive", "analyzed"),
        _silver("2", ["A"], "negative", "analyzed"),
        _silver("3", ["A"], "positive", "analyzed"),
        _silver("4", ["A"], None, "unanalyzed"),
    ]
    rows = list(subject_sentiment(bucket_articles(bronze, silver, "hour"), "hour"))
    by_source = {row["source_id"]: row for row in rows}

    assert set(by_source) == {"big", "small", "_all"}
    big = by_source["big"]
    small = by_source["small"]
    pooled = by_source["_all"]

    assert big["counts"]["positive"] == 1
    assert big["counts"]["negative"] == 1
    assert small["counts"]["positive"] == 1
    assert small["counts"]["unanalyzed"] == 1
    assert pooled["counts"]["total"] == 4
    assert pooled["counts"]["unanalyzed"] == 1
    assert pooled["analyzed_total"] == 3

    # The pooled share is weighted across the sources — big's sqrt(2) against
    # small's sqrt(1) — so it sits between the two sources' own shares.
    assert pooled["distribution"]["positive"] == pytest.approx(0.7071, abs=1e-3)
    assert pooled["distribution"]["negative"] == pytest.approx(0.2929, abs=1e-3)
    # 미분석 is its own share of the whole and never joins the four classes (AC2.5).
    assert pooled["distribution"]["unanalyzed"] == pytest.approx(0.25, abs=1e-3)
