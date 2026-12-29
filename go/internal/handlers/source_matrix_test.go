package handlers

import (
	"math"
	"testing"

	"github.com/dlddu/economic-opinion-trend-monitor/go/gen"
)

func TestBuildSourceMatrixCellsShareTheSource(t *testing.T) {
	picks := []gen.ArticlePick{
		{Axis: "KR", BucketUnit: "hour", TimeBucket: "2026-12-16T12", RecordID: "r1", SourceID: "yna"},
		{Axis: "KR", BucketUnit: "hour", TimeBucket: "2026-12-16T12", RecordID: "r2", SourceID: "yna"},
		{Axis: "KR", BucketUnit: "hour", TimeBucket: "2026-12-16T11", RecordID: "r0", SourceID: "hanja"},
	}
	contribs := []gen.SubjectSourceContribution{
		{Subject: "fed", Axis: "KR", BucketUnit: "hour", TimeBucket: "2026-12-16T12", SourceID: "yna", RawCount: 3, NormalizedContribution: 0.5},
		{Subject: "jobs", Axis: "KR", BucketUnit: "hour", TimeBucket: "2026-12-16T12", SourceID: "yna", RawCount: 1, NormalizedContribution: 0.25},
	}
	m := buildSourceMatrix("", "hour", "2026-12-16T12", picks, contribs, sourceMatrixMinSample)
	if len(m.Rows) != 2 {
		t.Fatalf("rows = %d, want 2", len(m.Rows))
	}
	if got, want := m.Subjects, []string{"fed", "jobs"}; len(got) != 2 || got[0] != want[0] || got[1] != want[1] {
		t.Fatalf("subjects = %v, want %v", got, want)
	}
	var yna sourceMatrixRow
	for _, r := range m.Rows {
		if r.SourceID == "yna" {
			yna = r
		}
	}
	if yna.ArticleCount != 2 {
		t.Errorf("yna article_count = %d, want 2", yna.ArticleCount)
	}
	if yna.MentionCount != 4 {
		t.Errorf("yna mention_count = %d, want 4", yna.MentionCount)
	}
	sum := 0.0
	for _, c := range yna.Cells {
		sum += c.Share
	}
	if math.Abs(sum-1.0) > 1e-6 {
		t.Errorf("cell shares sum = %v, want 1.0 (row sum = 100%%)", sum)
	}
	if yna.Cells[0].Share != 0.75 {
		t.Errorf("fed share = %v, want 0.75", yna.Cells[0].Share)
	}
}

func TestBuildSourceMatrixMarksNoArticlesAndSmallSamples(t *testing.T) {
	picks := []gen.ArticlePick{
		{Axis: "KR", BucketUnit: "hour", TimeBucket: "2026-12-16T11", RecordID: "r0", SourceID: "hanja"},
		{Axis: "KR", BucketUnit: "hour", TimeBucket: "2026-12-16T12", RecordID: "r1", SourceID: "yna"},
	}
	contribs := []gen.SubjectSourceContribution{
		{Subject: "fed", Axis: "KR", BucketUnit: "hour", TimeBucket: "2026-12-16T12", SourceID: "yna", RawCount: 1},
	}
	m := buildSourceMatrix("", "hour", "2026-12-16T12", picks, contribs, sourceMatrixMinSample)
	for _, r := range m.Rows {
		switch r.SourceID {
		case "hanja":
			if !r.NoArticles {
				t.Errorf("hanja no_articles = false, want true (its bucket has no article)")
			}
			if r.MentionCount != 0 {
				t.Errorf("hanja mention_count = %d, want 0", r.MentionCount)
			}
			for _, c := range r.Cells {
				if c.Share != 0 {
					t.Errorf("hanja cell share = %v, want 0 (a missing source is not painted 0%%)", c.Share)
				}
			}
		case "yna":
			if r.NoArticles {
				t.Errorf("yna no_articles = true, want false")
			}
			if !r.BelowMinSample {
				t.Errorf("yna below_min_sample = false, want true (1 article < %d)", sourceMatrixMinSample)
			}
		}
	}
}
