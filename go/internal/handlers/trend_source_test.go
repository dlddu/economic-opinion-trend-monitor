package handlers

import (
	"testing"

	"github.com/dlddu/economic-opinion-trend-monitor/go/gen"
)

// The collector's condition has to survive into the numbers: a trend that
// quietly answered about the whole axis would say something else than what
// the reader asked for, and the screen cannot tell.
func TestSourceTrendSeriesKeepsTheCollectorCondition(t *testing.T) {
	rows := []gen.SubjectSourceContribution{
		{Subject: "fed", Axis: "KR", BucketUnit: "hour", TimeBucket: "2026-12-16T11", SourceID: "yna", RawCount: 2, NormalizedContribution: 0.2},
		{Subject: "fed", Axis: "KR", BucketUnit: "hour", TimeBucket: "2026-12-16T12", SourceID: "yna", RawCount: 3, NormalizedContribution: 0.5},
	}

	series := sourceTrendSeries(rows)
	if len(series) != 1 {
		t.Fatalf("series = %d, want 1", len(series))
	}
	if got, want := series[0].Subject, "fed"; got != want {
		t.Errorf("subject = %q, want %q", got, want)
	}
	if len(series[0].Points) != 2 {
		t.Fatalf("points = %d, want 2", len(series[0].Points))
	}
	if got, want := series[0].Points[0].NormalizedShare, 0.2; got != want {
		t.Errorf("first point share = %v, want %v", got, want)
	}
	if got, want := series[0].Points[1].RawCount, int64(3); got != want {
		t.Errorf("last point raw_count = %v, want %v", got, want)
	}
	// The change against the previous bucket, in percentage points — the rule
	// the aggregation applies to subject_trend.
	if got, want := series[0].Delta, 30.0; got != want {
		t.Errorf("delta = %v, want %v", got, want)
	}
	if got, want := series[0].LatestShare, 0.5; got != want {
		t.Errorf("latest_share = %v, want %v", got, want)
	}
}

// Two collectors of the same subject are two lines, and neither line may carry
// the other's numbers.
func TestSourceTrendSeriesSeparatesCollectors(t *testing.T) {
	rows := []gen.SubjectSourceContribution{
		{Subject: "fed", Axis: "KR", BucketUnit: "hour", TimeBucket: "2026-12-16T12", SourceID: "yna", RawCount: 3, NormalizedContribution: 0.5},
		{Subject: "fed", Axis: "KR", BucketUnit: "hour", TimeBucket: "2026-12-16T12", SourceID: "hanja", RawCount: 1, NormalizedContribution: 0.25},
	}

	series := sourceTrendSeries(rows)
	if len(series) != 1 {
		t.Fatalf("series = %d, want 1 (one subject, one line)", len(series))
	}
	if got, want := series[0].Points[0].NormalizedShare, 0.5; got != want {
		t.Errorf("share = %v, want %v (the row's own collector)", got, want)
	}
}

// A collector that never wrote a row for the subject has no line — an absent
// bucket is not a zero reading.
func TestSourceTrendSeriesHasNoLineWithoutRows(t *testing.T) {
	if series := sourceTrendSeries(nil); len(series) != 0 {
		t.Fatalf("series = %d, want 0", len(series))
	}
}

// The buckets of the conditioned lines are the ones the lines actually have.
func TestSourceTrendBucketsListsTheRun(t *testing.T) {
	rows := []gen.SubjectSourceContribution{
		{Subject: "fed", Axis: "KR", BucketUnit: "hour", TimeBucket: "2026-12-16T12", SourceID: "yna", NormalizedContribution: 0.5},
		{Subject: "fed", Axis: "KR", BucketUnit: "hour", TimeBucket: "2026-12-16T11", SourceID: "yna", NormalizedContribution: 0.2},
		{Subject: "jobs", Axis: "KR", BucketUnit: "hour", TimeBucket: "2026-12-16T11", SourceID: "yna", NormalizedContribution: 0.1},
	}
	buckets := sourceTrendBuckets(sourceTrendSeries(rows))
	if len(buckets) != 2 || buckets[0] != "2026-12-16T11" || buckets[1] != "2026-12-16T12" {
		t.Fatalf("buckets = %v, want [2026-12-16T11 2026-12-16T12]", buckets)
	}
}
