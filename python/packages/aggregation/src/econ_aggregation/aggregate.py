"""Normalize/aggregate Silver into Gold.

A subject's first bucket has nothing to compare against, so it reports
``delta = 0.0`` and a single-point spark — the degenerate case is the honest
answer, not a placeholder to synthesize over.

``normalized_share`` is deliberately *not* summed across the finer buckets: it
is a share of its own bucket, so adding hourly shares stops being a
distribution. The wider bucket recomputes the normalization instead.
"""

from __future__ import annotations

import math
import sys
from collections import defaultdict
from collections.abc import Iterable, Iterator
from dataclasses import asdict
from datetime import date, datetime, timedelta
from typing import NamedTuple

from econ_core.models import (
    ArticlePick,
    AxisSentiment,
    AxisWindow,
    SentimentDistribution,
    SubjectSentiment,
    SubjectSentimentCounts,
    SubjectSentimentShare,
    SubjectTrend,
    SubjectWindow,
)
from econ_core.silver import grouping_keys

DEFAULT_BUCKET_UNIT = "hour"
BUCKET_UNITS = ("hour", "day", "week")

SPARK_WINDOW = 6

# The axis SubjectTrend and AxisSentiment add beside KR/US/GLOBAL: every axis read as one.
ALL_AXIS = "ALL"

# Window lengths in hours, as the serving layer names them.
WINDOW_RANGES = {"24h": 24, "7d": 7 * 24, "30d": 30 * 24}


def _bucket(collected_at: str, unit: str = DEFAULT_BUCKET_UNIT) -> str:
    """Cut a collection timestamp down to its bucket label in ``unit`` (AC3.3).

    Every label is zero-padded, so lexical order is chronological order *within*
    a unit — the assumption both the serving layer and the delta/spark history
    below are built on. Across units it does not hold (``2026-W26`` sorts above
    ``2026-06-23T14``), which is why consumers settle on one unit before they
    compare buckets.
    """
    if unit == "hour":
        return collected_at[:13]
    if unit == "day":
        return collected_at[:10]
    if unit == "week":
        iso = date.fromisoformat(collected_at[:10]).isocalendar()
        # ISO week-numbering year, which is not always the calendar year in the
        # days around New Year — the point of using it here.
        return f"{iso[0]}-W{iso[1]:02d}"
    raise ValueError(f"unknown bucket unit {unit!r} — expected one of {BUCKET_UNITS}")


def article_key(item: dict) -> str:
    """The article an observation is of: its link, or the record itself when it has none."""
    return item.get("source_url") or item["record_id"]


class Pick(NamedTuple):
    """What the Gold builders read of one picked observation — nothing more is kept."""

    collected_at: str
    record_id: str
    source_id: str
    keys: tuple[str, ...]
    sentiment: str


def _pick_of(item: dict, analysis: dict) -> Pick:
    unanalyzed = analysis["analysis_status"] == "unanalyzed" or analysis["sentiment"] is None
    return Pick(
        collected_at=sys.intern(item["collected_at"]),
        record_id=item["record_id"],
        source_id=sys.intern(item["source_id"]),
        keys=tuple(sys.intern(k) for k in dict.fromkeys(grouping_keys(analysis))),
        sentiment="unanalyzed" if unanalyzed else sys.intern(analysis["sentiment"]),
    )


class ArticlePicks:
    """One :class:`Pick` per article per bucket, fed one joined observation at a time.

    The latest observation of an article in a bucket wins.
    """

    def __init__(self, units: tuple[str, ...] = BUCKET_UNITS) -> None:
        self._latest: dict[str, dict[tuple[str, str, str], Pick]] = {u: {} for u in units}

    def add(self, item: dict, analysis: dict) -> None:
        pick: Pick | None = None
        order = (item["collected_at"], item["record_id"])
        article = sys.intern(article_key(item))
        axis = sys.intern(item["axis"])
        for unit, latest in self._latest.items():
            key = (axis, sys.intern(_bucket(item["collected_at"], unit)), article)
            seen = latest.get(key)
            if seen is None or order > (seen.collected_at, seen.record_id):
                pick = pick or _pick_of(item, analysis)
                latest[key] = pick

    def join(self, bronze: Iterable[dict], silver: Iterable[dict]) -> None:
        """Add every Silver row whose observation ``bronze`` holds, in Silver order."""
        by_id = {b["record_id"]: b for b in bronze}
        for analysis in silver:
            item = by_id.get(analysis["record_id"])
            if item is not None:
                self.add(item, analysis)

    def articles(self, unit: str) -> Iterator[tuple[str, str, Pick]]:
        for (axis, bucket, _), pick in self._latest[unit].items():
            yield axis, bucket, pick

    def keyed_articles(self, unit: str) -> Iterator[tuple[str, str, str, Pick]]:
        """:meth:`articles` with each pick's article key."""
        for (axis, bucket, article), pick in self._latest[unit].items():
            yield axis, bucket, article, pick


def bucket_articles(
    bronze: list[dict], silver: list[dict], unit: str = DEFAULT_BUCKET_UNIT
) -> list[tuple[str, str, Pick]]:
    """One ``(axis, bucket, pick)`` per article per bucket (:class:`ArticlePicks`)."""
    picks = ArticlePicks((unit,))
    picks.join(bronze, silver)
    return list(picks.articles(unit))


def article_picks(articles: Iterable[tuple[str, str, Pick]], unit: str) -> Iterator[dict]:
    """The Gold rows of the articles :func:`count_articles` counts, one per article per bucket.

    Written beside SubjectTrend so the list behind a ``raw_count`` is the same picks, not a
    second calculation of them: the rows of one (subject, axis, bucket) number its raw_count.
    """
    for axis, bucket, pick in articles:
        if not pick.keys:
            continue
        yield asdict(
            ArticlePick(
                axis=axis,
                bucket_unit=unit,
                time_bucket=bucket,
                record_id=pick.record_id,
                source_id=pick.source_id,
                collected_at=pick.collected_at,
                counted_subjects=list(pick.keys),
            )
        )


class SourceCounts(defaultdict):
    """One source's mentions per subject in a bucket, plus how many articles it had there.

    The two differ — an article with two subject keys is two mentions — and AC3.1 reads both:
    the mentions give the source's own shares, the article count gives its weight.
    """

    def __init__(self) -> None:
        super().__init__(int)
        self.articles = 0

    def merge(self, other: SourceCounts) -> None:
        for subject, n in other.items():
            self[subject] += n
        self.articles += other.articles


Counts = dict[str, dict[str, dict[str, SourceCounts]]]


def count_articles(articles: Iterable[tuple[str, str, Pick]]) -> Counts:
    # counts[axis][bucket][source][subject] -> n
    counts: Counts = defaultdict(lambda: defaultdict(lambda: defaultdict(SourceCounts)))
    for axis, bucket, pick in articles:
        source = counts[axis][bucket][pick.source_id]
        source.articles += 1
        for subject in pick.keys:
            source[subject] += 1
    return counts


def count_by_source(
    bronze: list[dict], silver: list[dict], unit: str = DEFAULT_BUCKET_UNIT
) -> Counts:
    return count_articles(bucket_articles(bronze, silver, unit))


def fold_bucket(
    sources: dict[str, SourceCounts],
) -> tuple[dict[str, tuple[float, int]], dict[str, dict[str, tuple[float, int]]], float]:
    averaged: dict[str, float] = defaultdict(float)
    raw_total: dict[str, int] = defaultdict(int)
    terms: dict[str, dict[str, tuple[float, int]]] = defaultdict(dict)
    # AC3.1: each source's own shares, averaged with weights proportional to the square root of
    # its article count in the bucket (weights sum to 1; a source without articles weighs 0).
    weights = {source: math.sqrt(counts.articles) for source, counts in sources.items()}
    weight_sum = sum(weights.values()) or 1.0
    for source, subject_counts in sources.items():
        source_total = sum(subject_counts.values()) or 1
        for subject, n in subject_counts.items():
            term = (n / source_total) * (weights[source] / weight_sum)
            averaged[subject] += term
            raw_total[subject] += n
            terms[subject][source] = (term, n)
    denom = sum(averaged.values()) or 1.0
    folded = {
        subject: (round(share / denom, 4), raw_total[subject])
        for subject, share in averaged.items()
    }
    return folded, terms, denom


def build_subject_trends(
    bronze: list[dict], silver: list[dict], unit: str = DEFAULT_BUCKET_UNIT
) -> list[dict]:
    return list(subject_trends(count_by_source(bronze, silver, unit), unit))


Folded = dict[str, tuple[float, int]]


def with_all_axis(folded: dict[str, dict[str, Folded]]) -> dict[str, dict[str, Folded]]:
    """``folded[axis][bucket]`` plus an ``ALL`` axis: the axes' folded shares, equally weighted.

    An axis with no subjects in a bucket drops out of that bucket's mean, so the rest split
    the weight evenly; a subject an included axis lacks counts 0 there (AC3.4).
    """
    every: dict[str, Folded] = defaultdict(dict)
    buckets = {bucket for by_bucket in folded.values() for bucket in by_bucket}
    for bucket in buckets:
        axes = [by_bucket[bucket] for by_bucket in folded.values() if by_bucket.get(bucket)]
        if not axes:
            continue
        subjects = {subject for rows in axes for subject in rows}
        every[bucket] = {
            subject: (
                round(sum(rows.get(subject, (0.0, 0))[0] for rows in axes) / len(axes), 4),
                sum(rows.get(subject, (0.0, 0))[1] for rows in axes),
            )
            for subject in subjects
        }
    return {**folded, ALL_AXIS: every} if every else folded


def subject_trends(counts: Counts, unit: str) -> Iterator[dict]:
    # shares[axis][bucket][subject] -> (normalized_share, raw_count). Built in
    # full before any row is emitted: delta/spark need the neighbouring buckets.
    shares: dict[str, dict[str, dict[str, tuple[float, int]]]] = defaultdict(dict)
    folded = {
        axis: {bucket: fold_bucket(sources)[0] for bucket, sources in buckets.items()}
        for axis, buckets in counts.items()
    }
    for axis, buckets in with_all_axis(folded).items():
        shares[axis] = buckets

    for axis, buckets in shares.items():
        ordered = sorted(buckets)
        # history[subject] -> shares so far, oldest first (only buckets the
        # subject actually appears in; an absent bucket is not a zero reading).
        history: dict[str, list[float]] = defaultdict(list)
        for bucket in ordered:
            rows = buckets[bucket]
            for subject, (normalized, raw) in sorted(
                rows.items(), key=lambda kv: kv[1][0], reverse=True
            ):
                past = history[subject]
                delta = round((normalized - past[-1]) * 100, 4) if past else 0.0
                spark = [*past, normalized][-SPARK_WINDOW:]
                past.append(normalized)
                yield asdict(
                    SubjectTrend(
                        subject=subject,
                        axis=axis,
                        bucket_unit=unit,
                        time_bucket=bucket,
                        raw_count=raw,
                        normalized_share=normalized,
                        delta=delta,
                        spark=spark,
                    )
                )


def build_axis_sentiment(
    bronze: list[dict], silver: list[dict], unit: str = DEFAULT_BUCKET_UNIT
) -> list[dict]:
    return list(axis_sentiment(bucket_articles(bronze, silver, unit), unit))


def axis_sentiment(articles: Iterable[tuple[str, str, Pick]], unit: str) -> Iterator[dict]:
    # tally[axis][bucket][key] -> n, where key is a sentiment, "unanalyzed", or "_total"
    tally: dict[str, dict[str, dict[str, int]]] = defaultdict(
        lambda: defaultdict(lambda: defaultdict(int))
    )
    every: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    for axis, bucket, pick in articles:
        for counted in (tally[axis][bucket], every[bucket]):
            counted[pick.sentiment] += 1
            counted["_total"] += 1
    if every:
        tally[ALL_AXIS] = every

    for axis, buckets in tally.items():
        for bucket, c in buckets.items():
            total = c["_total"] or 1
            analyzed = total - c["unanalyzed"]
            analyzed_denom = analyzed or 1
            distribution = SentimentDistribution(
                positive=round(c["positive"] / analyzed_denom, 4),
                neutral=round(c["neutral"] / analyzed_denom, 4),
                negative=round(c["negative"] / analyzed_denom, 4),
                mixed=round(c["mixed"] / analyzed_denom, 4),
                unanalyzed=round(c["unanalyzed"] / total, 4),
            )
            yield asdict(
                AxisSentiment(
                    axis=axis,
                    bucket_unit=unit,
                    time_bucket=bucket,
                    distribution=distribution,
                    analyzed_total=analyzed,
                )
            )


ALL_SOURCES = "_all"

_SENTIMENT_KEYS = ("positive", "neutral", "negative", "mixed")


def _analyzed(c: dict[str, int]) -> int:
    """The analyzed items behind a tally row — the denominator of the four ratios."""
    return c["_total"] - c["unanalyzed"]


def _sentiment_counts(c: dict[str, int]) -> SubjectSentimentCounts:
    """The raw counts of one tally row — the unweighted distribution (AC3.8)."""
    return SubjectSentimentCounts(
        positive=c["positive"],
        neutral=c["neutral"],
        negative=c["negative"],
        mixed=c["mixed"],
        unanalyzed=c["unanalyzed"],
        total=c["_total"],
    )


def _sentiment_share(c: dict[str, int]) -> SubjectSentimentShare:
    """One source's own ratios: four classes over the analyzed, unanalyzed apart (AC2.5)."""
    total = c["_total"] or 1
    denom = _analyzed(c) or 1
    return SubjectSentimentShare(
        positive=round(c["positive"] / denom, 4),
        neutral=round(c["neutral"] / denom, 4),
        negative=round(c["negative"] / denom, 4),
        mixed=round(c["mixed"] / denom, 4),
        unanalyzed=round(c["unanalyzed"] / total, 4),
    )


def _weighted_share(sources: dict[str, dict[str, int]]) -> SubjectSentimentShare:
    """AC3.1's weighting across the sources, applied to the sentiment classes.

    Every source's own distribution is weighted by the square root of the
    analyzed articles it contributed, then averaged — the same correction the
    mention shares get, so a source that simply collects a lot does not decide
    the subject's mood (AC3.4).
    """
    weights: dict[str, float] = {}
    for source, c in sources.items():
        analyzed = _analyzed(c)
        weights[source] = math.sqrt(analyzed) if analyzed > 0 else 0.0
    wsum = sum(weights.values())
    if wsum <= 0:
        pooled: dict[str, int] = defaultdict(int)
        for c in sources.values():
            for key in ("positive", "neutral", "negative", "mixed", "unanalyzed", "_total"):
                pooled[key] += c[key]
        return _sentiment_share(pooled)
    acc = {key: 0.0 for key in _SENTIMENT_KEYS}
    for source, c in sources.items():
        weight = weights[source]
        if weight <= 0:
            continue
        denom = _analyzed(c) or 1
        for key in acc:
            acc[key] += weight * (c[key] / denom)
    pooled_unanalyzed = sum(c["unanalyzed"] for c in sources.values())
    pooled_total = sum(c["_total"] for c in sources.values())
    return SubjectSentimentShare(
        positive=round(acc["positive"] / wsum, 4),
        neutral=round(acc["neutral"] / wsum, 4),
        negative=round(acc["negative"] / wsum, 4),
        mixed=round(acc["mixed"] / wsum, 4),
        unanalyzed=round(pooled_unanalyzed / (pooled_total or 1), 4),
    )


def subject_sentiment(
    articles: Iterable[tuple[str, str, Pick]], unit: str
) -> Iterator[dict]:
    """The Gold rows of one subject's sentiment per bucket and source (AC3.4, AC3.6).

    Two kinds of row come out of the same counting pass: one per source, with
    that source's own counts, and one ``_all`` row per (subject, axis, bucket)
    that pools them. The pooled row's distribution is the AC3.1 weighting
    across the sources and the counts beside it are the unweighted ones — that
    pair is what AC3.8 asks a screen to offer as 정규화 전/후.
    """
    # tally[axis][bucket][subject][source][key] -> n, key is a sentiment or "_total"
    tally: dict[str, dict[str, dict[str, dict[str, dict[str, int]]]]] = defaultdict(
        lambda: defaultdict(lambda: defaultdict(lambda: defaultdict(lambda: defaultdict(int))))
    )
    for axis, bucket, pick in articles:
        for subject in pick.keys:
            counted = tally[axis][bucket][subject][pick.source_id]
            counted[pick.sentiment] += 1
            counted["_total"] += 1

    for axis, buckets in tally.items():
        for bucket, subjects in buckets.items():
            for subject, sources in subjects.items():
                for source in sorted(sources):
                    c = sources[source]
                    yield asdict(
                        SubjectSentiment(
                            subject=subject,
                            axis=axis,
                            bucket_unit=unit,
                            time_bucket=bucket,
                            source_id=source,
                            counts=_sentiment_counts(c),
                            distribution=_sentiment_share(c),
                            analyzed_total=_analyzed(c),
                        )
                    )
                pooled: dict[str, int] = defaultdict(int)
                for c in sources.values():
                    for key in ("positive", "neutral", "negative", "mixed", "unanalyzed", "_total"):
                        pooled[key] += c[key]
                yield asdict(
                    SubjectSentiment(
                        subject=subject,
                        axis=axis,
                        bucket_unit=unit,
                        time_bucket=bucket,
                        source_id=ALL_SOURCES,
                        counts=_sentiment_counts(pooled),
                        distribution=_weighted_share(sources),
                        analyzed_total=_analyzed(pooled),
                    )
                )


def build_subject_sentiment(
    bronze: list[dict], silver: list[dict], unit: str = DEFAULT_BUCKET_UNIT
) -> list[dict]:
    return list(subject_sentiment(bucket_articles(bronze, silver, unit), unit))


def build_subject_sentiment_all_units(
    bronze: list[dict], silver: list[dict], units: tuple[str, ...] = BUCKET_UNITS
) -> list[dict]:
    return [row for unit in units for row in build_subject_sentiment(bronze, silver, unit)]


def build_subject_trends_all_units(
    bronze: list[dict], silver: list[dict], units: tuple[str, ...] = BUCKET_UNITS
) -> list[dict]:
    return [row for unit in units for row in build_subject_trends(bronze, silver, unit)]


def build_article_picks_all_units(
    bronze: list[dict], silver: list[dict], units: tuple[str, ...] = BUCKET_UNITS
) -> list[dict]:
    return [
        row for unit in units for row in article_picks(bucket_articles(bronze, silver, unit), unit)
    ]


def build_axis_sentiment_all_units(
    bronze: list[dict], silver: list[dict], units: tuple[str, ...] = BUCKET_UNITS
) -> list[dict]:
    return [row for unit in units for row in build_axis_sentiment(bronze, silver, unit)]


class Windows(NamedTuple):
    """One pick per article per (axis, range, period), and the hour bounds of each window."""

    picks: dict[tuple[str, str, str], list[Pick]]
    bounds: dict[tuple[str, str], tuple[str, str]]


def _hour_label(at: datetime) -> str:
    return at.strftime("%Y-%m-%dT%H")


def window_articles(hours: Iterable[tuple[str, str, str, Pick]]) -> Windows:
    """Fold hour-bucket picks into the current and previous window of every range.

    The current window is the ``range`` hours ending at the latest collected hour, on every
    axis alike, so an axis that stopped collecting shows an emptier window rather than an older
    one. An article observed in several hours of a window is read through its latest observation
    there, as in a bucket.
    """
    hours = list(hours)
    if not hours:
        return Windows({}, {})
    end = datetime.strptime(max(bucket for _, bucket, _, _ in hours), "%Y-%m-%dT%H")
    bounds = {}
    for rng, span in WINDOW_RANGES.items():
        bounds[(rng, "current")] = (_hour_label(end - timedelta(hours=span - 1)), _hour_label(end))
        bounds[(rng, "previous")] = (
            _hour_label(end - timedelta(hours=2 * span - 1)),
            _hour_label(end - timedelta(hours=span)),
        )
    latest: dict[tuple[str, str, str, str], Pick] = {}
    for axis, bucket, article, pick in hours:
        back = (end - datetime.strptime(bucket, "%Y-%m-%dT%H")) // timedelta(hours=1)
        for rng, span in WINDOW_RANGES.items():
            if back >= 2 * span:
                continue
            key = (axis, rng, "current" if back < span else "previous", article)
            seen = latest.get(key)
            if seen is None or (pick.collected_at, pick.record_id) > (
                seen.collected_at,
                seen.record_id,
            ):
                latest[key] = pick
    picks: dict[tuple[str, str, str], list[Pick]] = defaultdict(list)
    for (axis, rng, period, _), pick in latest.items():
        picks[(axis, rng, period)].append(pick)
    return Windows(dict(picks), bounds)


def subject_windows(windows: Windows) -> Iterator[dict]:
    # counts[axis][(range, period)][source][subject] -> n, folded per window as a bucket is.
    counts: Counts = defaultdict(lambda: defaultdict(lambda: defaultdict(SourceCounts)))
    for (axis, rng, period), picks in windows.picks.items():
        for pick in picks:
            source = counts[axis][f"{rng}/{period}"][pick.source_id]
            source.articles += 1
            for subject in pick.keys:
                source[subject] += 1
    folded_axes = {
        axis: {key: fold_bucket(sources)[0] for key, sources in keyed.items()}
        for axis, keyed in counts.items()
    }
    for axis, keyed in with_all_axis(folded_axes).items():
        for key, folded in keyed.items():
            rng, period = key.split("/")
            start, end = windows.bounds[(rng, period)]
            for subject, (normalized, raw) in sorted(
                folded.items(), key=lambda kv: kv[1][0], reverse=True
            ):
                yield asdict(
                    SubjectWindow(
                        subject=subject,
                        axis=axis,
                        range=rng,
                        period=period,
                        window_start=start,
                        window_end=end,
                        raw_count=raw,
                        normalized_share=normalized,
                    )
                )


def axis_windows(windows: Windows) -> Iterator[dict]:
    # tally[axis][(range, period)] -> [collected, analyzed]
    tally: dict[str, dict[tuple[str, str], list[int]]] = defaultdict(
        lambda: defaultdict(lambda: [0, 0])
    )
    for (axis, rng, period), picks in windows.picks.items():
        for counted in (tally[axis][(rng, period)], tally[ALL_AXIS][(rng, period)]):
            counted[0] += len(picks)
            counted[1] += sum(1 for p in picks if p.sentiment != "unanalyzed")
    for axis in sorted(tally, key=lambda a: a == ALL_AXIS):
        for (rng, period), (collected, analyzed) in tally[axis].items():
            start, end = windows.bounds[(rng, period)]
            yield asdict(
                AxisWindow(
                    axis=axis,
                    range=rng,
                    period=period,
                    window_start=start,
                    window_end=end,
                    collected=collected,
                    analyzed_total=analyzed,
                )
            )


def _windows_of(bronze: list[dict], silver: list[dict]) -> Windows:
    picks = ArticlePicks(("hour",))
    picks.join(bronze, silver)
    return window_articles(picks.keyed_articles("hour"))


def build_subject_windows(bronze: list[dict], silver: list[dict]) -> list[dict]:
    return list(subject_windows(_windows_of(bronze, silver)))


def build_axis_windows(bronze: list[dict], silver: list[dict]) -> list[dict]:
    return list(axis_windows(_windows_of(bronze, silver)))
