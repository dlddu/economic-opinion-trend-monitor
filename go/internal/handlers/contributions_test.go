package handlers

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/dlddu/economic-opinion-trend-monitor/go/internal/store"
)

// The Gold below is the aggregation's own output — Bronze/Silver fed through
// econ_core.silver.select_serving + build_subject_trends_all_units and
// build_article_picks_all_units, pasted in. The list is read from the picks, so
// hand-fitting them to this handler would make the sum identities prove nothing.
//
// What the rows are arranged to hold, for KR / hour / 2026-06-23T14:
//
//	r1, r3   kr_wire, one shared body hash (AC1.7 syndication — the case a
//	         reader checking a spike is looking for); r3 is the one article
//	         whose verdict is positive, the rest are neutral
//	r2       kr_wire, analyzed twice (v1 then v2) — must be counted once
//	r4       kr_daily, carries two subjects at once
//	r5       kr_daily, a different subject only
//	r6       the previous hour — a bucket filter that leaks shows up here
//	r7       the US axis — an axis filter that leaks shows up here
//	r8       collected but unanalyzed: no subjects, so it is in no list
const (
	contribBronze = `{"record_id": "r1", "source_id": "kr_wire", "axis": "KR", "rank": 1, "view_count": 100, "title": "삼성전자 실적 발표", "source_url": "https://wire.example/1", "body_hash": "b1shared", "body_available": true, "collected_at": "2026-06-23T14:05:00Z", "collection_cycle": "2026-06-23T14"}
{"record_id": "r2", "source_id": "kr_wire", "axis": "KR", "rank": 1, "view_count": 100, "title": "삼성전자 증설 계획", "source_url": "https://wire.example/2", "body_hash": "b2", "body_available": true, "collected_at": "2026-06-23T14:10:00Z", "collection_cycle": "2026-06-23T14"}
{"record_id": "r3", "source_id": "kr_wire", "axis": "KR", "rank": 1, "view_count": 100, "title": "[전재] 삼성전자 실적 발표", "source_url": "https://wire.example/3", "body_hash": "b1shared", "body_available": true, "collected_at": "2026-06-23T14:20:00Z", "collection_cycle": "2026-06-23T14"}
{"record_id": "r4", "source_id": "kr_daily", "axis": "KR", "rank": 1, "view_count": 100, "title": "삼성전자와 협력사", "source_url": "https://daily.example/4", "body_hash": "b4", "body_available": true, "collected_at": "2026-06-23T14:40:00Z", "collection_cycle": "2026-06-23T14"}
{"record_id": "r5", "source_id": "kr_daily", "axis": "KR", "rank": 1, "view_count": 100, "title": "환율 급등", "source_url": "https://daily.example/5", "body_hash": "b5", "body_available": true, "collected_at": "2026-06-23T14:50:00Z", "collection_cycle": "2026-06-23T14"}
{"record_id": "r6", "source_id": "kr_wire", "axis": "KR", "rank": 1, "view_count": 100, "title": "지난 시간 삼성전자", "source_url": "https://wire.example/6", "body_hash": "b6", "body_available": true, "collected_at": "2026-06-23T13:30:00Z", "collection_cycle": "2026-06-23T13"}
{"record_id": "r7", "source_id": "us_wire", "axis": "US", "rank": 1, "view_count": 100, "title": "Samsung earnings", "source_url": "https://us.example/7", "body_hash": "b7", "body_available": true, "collected_at": "2026-06-23T14:15:00Z", "collection_cycle": "2026-06-23T14"}
{"record_id": "r8", "source_id": "kr_daily", "axis": "KR", "rank": 1, "view_count": 100, "title": "판독 불가 기사", "source_url": "https://daily.example/8", "body_hash": "", "body_available": false, "collected_at": "2026-06-23T14:55:00Z", "collection_cycle": "2026-06-23T14"}`

	contribSilver = `{"record_id": "r1", "analysis_status": "analyzed", "sentiment": "neutral", "target_countries": ["KR"], "narrative_subjects": ["삼성전자"], "confidence": 0.9, "analyzed_at": "2026-06-23T14:30:00Z", "analyzer_version": "v1"}
{"record_id": "r2", "analysis_status": "analyzed", "sentiment": "neutral", "target_countries": ["KR"], "narrative_subjects": ["삼성전자"], "confidence": 0.9, "analyzed_at": "2026-06-23T14:31:00Z", "analyzer_version": "v1"}
{"record_id": "r2", "analysis_status": "analyzed", "sentiment": "neutral", "target_countries": ["KR"], "narrative_subjects": ["삼성전자"], "confidence": 0.9, "analyzed_at": "2026-06-23T15:00:00Z", "analyzer_version": "v2"}
{"record_id": "r3", "analysis_status": "analyzed", "sentiment": "positive", "target_countries": ["KR"], "narrative_subjects": ["삼성전자"], "confidence": 0.9, "analyzed_at": "2026-06-23T14:30:00Z", "analyzer_version": "v1"}
{"record_id": "r4", "analysis_status": "analyzed", "sentiment": "neutral", "target_countries": ["KR"], "narrative_subjects": ["삼성전자", "환율"], "confidence": 0.9, "analyzed_at": "2026-06-23T14:30:00Z", "analyzer_version": "v1"}
{"record_id": "r5", "analysis_status": "analyzed", "sentiment": "neutral", "target_countries": ["KR"], "narrative_subjects": ["환율"], "confidence": 0.9, "analyzed_at": "2026-06-23T14:30:00Z", "analyzer_version": "v1"}
{"record_id": "r6", "analysis_status": "analyzed", "sentiment": "neutral", "target_countries": ["KR"], "narrative_subjects": ["삼성전자"], "confidence": 0.9, "analyzed_at": "2026-06-23T14:30:00Z", "analyzer_version": "v1"}
{"record_id": "r7", "analysis_status": "analyzed", "sentiment": "neutral", "target_countries": ["KR"], "narrative_subjects": ["삼성전자"], "confidence": 0.9, "analyzed_at": "2026-06-23T14:30:00Z", "analyzer_version": "v1"}
{"record_id": "r8", "analysis_status": "unanalyzed", "sentiment": null, "target_countries": ["KR"], "narrative_subjects": [], "confidence": 0.9, "analyzed_at": "2026-06-23T14:30:00Z", "analyzer_version": "v1"}`

	contribGold = `{"subject": "삼성전자", "axis": "KR", "bucket_unit": "hour", "time_bucket": "2026-06-23T13", "raw_count": 1, "normalized_share": 1.0, "delta": 0.0, "spark": [1.0]}
{"subject": "삼성전자", "axis": "KR", "bucket_unit": "hour", "time_bucket": "2026-06-23T14", "raw_count": 4, "normalized_share": 0.6667, "delta": -33.33, "spark": [1.0, 0.6667]}
{"subject": "환율", "axis": "KR", "bucket_unit": "hour", "time_bucket": "2026-06-23T14", "raw_count": 2, "normalized_share": 0.3333, "delta": 0.0, "spark": [0.3333]}
{"subject": "삼성전자", "axis": "US", "bucket_unit": "hour", "time_bucket": "2026-06-23T14", "raw_count": 1, "normalized_share": 1.0, "delta": 0.0, "spark": [1.0]}
{"subject": "삼성전자", "axis": "KR", "bucket_unit": "day", "time_bucket": "2026-06-23", "raw_count": 5, "normalized_share": 0.6667, "delta": 0.0, "spark": [0.6667]}
{"subject": "환율", "axis": "KR", "bucket_unit": "day", "time_bucket": "2026-06-23", "raw_count": 2, "normalized_share": 0.3333, "delta": 0.0, "spark": [0.3333]}
{"subject": "삼성전자", "axis": "US", "bucket_unit": "day", "time_bucket": "2026-06-23", "raw_count": 1, "normalized_share": 1.0, "delta": 0.0, "spark": [1.0]}
{"subject": "삼성전자", "axis": "KR", "bucket_unit": "week", "time_bucket": "2026-W26", "raw_count": 5, "normalized_share": 0.6667, "delta": 0.0, "spark": [0.6667]}
{"subject": "환율", "axis": "KR", "bucket_unit": "week", "time_bucket": "2026-W26", "raw_count": 2, "normalized_share": 0.3333, "delta": 0.0, "spark": [0.3333]}
{"subject": "삼성전자", "axis": "US", "bucket_unit": "week", "time_bucket": "2026-W26", "raw_count": 1, "normalized_share": 1.0, "delta": 0.0, "spark": [1.0]}`

	contribPicks = `{"axis": "KR", "bucket_unit": "hour", "time_bucket": "2026-06-23T14", "record_id": "r1", "source_id": "kr_wire", "collected_at": "2026-06-23T14:05:00Z", "counted_subjects": ["삼성전자"]}
{"axis": "KR", "bucket_unit": "hour", "time_bucket": "2026-06-23T14", "record_id": "r2", "source_id": "kr_wire", "collected_at": "2026-06-23T14:10:00Z", "counted_subjects": ["삼성전자"]}
{"axis": "KR", "bucket_unit": "hour", "time_bucket": "2026-06-23T14", "record_id": "r3", "source_id": "kr_wire", "collected_at": "2026-06-23T14:20:00Z", "counted_subjects": ["삼성전자"]}
{"axis": "KR", "bucket_unit": "hour", "time_bucket": "2026-06-23T14", "record_id": "r4", "source_id": "kr_daily", "collected_at": "2026-06-23T14:40:00Z", "counted_subjects": ["삼성전자", "환율"]}
{"axis": "KR", "bucket_unit": "hour", "time_bucket": "2026-06-23T14", "record_id": "r5", "source_id": "kr_daily", "collected_at": "2026-06-23T14:50:00Z", "counted_subjects": ["환율"]}
{"axis": "KR", "bucket_unit": "hour", "time_bucket": "2026-06-23T13", "record_id": "r6", "source_id": "kr_wire", "collected_at": "2026-06-23T13:30:00Z", "counted_subjects": ["삼성전자"]}
{"axis": "US", "bucket_unit": "hour", "time_bucket": "2026-06-23T14", "record_id": "r7", "source_id": "us_wire", "collected_at": "2026-06-23T14:15:00Z", "counted_subjects": ["삼성전자"]}
{"axis": "KR", "bucket_unit": "day", "time_bucket": "2026-06-23", "record_id": "r1", "source_id": "kr_wire", "collected_at": "2026-06-23T14:05:00Z", "counted_subjects": ["삼성전자"]}
{"axis": "KR", "bucket_unit": "day", "time_bucket": "2026-06-23", "record_id": "r2", "source_id": "kr_wire", "collected_at": "2026-06-23T14:10:00Z", "counted_subjects": ["삼성전자"]}
{"axis": "KR", "bucket_unit": "day", "time_bucket": "2026-06-23", "record_id": "r3", "source_id": "kr_wire", "collected_at": "2026-06-23T14:20:00Z", "counted_subjects": ["삼성전자"]}
{"axis": "KR", "bucket_unit": "day", "time_bucket": "2026-06-23", "record_id": "r4", "source_id": "kr_daily", "collected_at": "2026-06-23T14:40:00Z", "counted_subjects": ["삼성전자", "환율"]}
{"axis": "KR", "bucket_unit": "day", "time_bucket": "2026-06-23", "record_id": "r5", "source_id": "kr_daily", "collected_at": "2026-06-23T14:50:00Z", "counted_subjects": ["환율"]}
{"axis": "KR", "bucket_unit": "day", "time_bucket": "2026-06-23", "record_id": "r6", "source_id": "kr_wire", "collected_at": "2026-06-23T13:30:00Z", "counted_subjects": ["삼성전자"]}
{"axis": "US", "bucket_unit": "day", "time_bucket": "2026-06-23", "record_id": "r7", "source_id": "us_wire", "collected_at": "2026-06-23T14:15:00Z", "counted_subjects": ["삼성전자"]}
{"axis": "KR", "bucket_unit": "week", "time_bucket": "2026-W26", "record_id": "r1", "source_id": "kr_wire", "collected_at": "2026-06-23T14:05:00Z", "counted_subjects": ["삼성전자"]}
{"axis": "KR", "bucket_unit": "week", "time_bucket": "2026-W26", "record_id": "r2", "source_id": "kr_wire", "collected_at": "2026-06-23T14:10:00Z", "counted_subjects": ["삼성전자"]}
{"axis": "KR", "bucket_unit": "week", "time_bucket": "2026-W26", "record_id": "r3", "source_id": "kr_wire", "collected_at": "2026-06-23T14:20:00Z", "counted_subjects": ["삼성전자"]}
{"axis": "KR", "bucket_unit": "week", "time_bucket": "2026-W26", "record_id": "r4", "source_id": "kr_daily", "collected_at": "2026-06-23T14:40:00Z", "counted_subjects": ["삼성전자", "환율"]}
{"axis": "KR", "bucket_unit": "week", "time_bucket": "2026-W26", "record_id": "r5", "source_id": "kr_daily", "collected_at": "2026-06-23T14:50:00Z", "counted_subjects": ["환율"]}
{"axis": "KR", "bucket_unit": "week", "time_bucket": "2026-W26", "record_id": "r6", "source_id": "kr_wire", "collected_at": "2026-06-23T13:30:00Z", "counted_subjects": ["삼성전자"]}
{"axis": "US", "bucket_unit": "week", "time_bucket": "2026-W26", "record_id": "r7", "source_id": "us_wire", "collected_at": "2026-06-23T14:15:00Z", "counted_subjects": ["삼성전자"]}`
)

const (
	contribSubject = "삼성전자"
	contribBucket  = "2026-06-23T14"
)

func writeContributionLake(t *testing.T, dir string) {
	t.Helper()
	gold := filepath.Join(dir, "gold")
	if err := os.MkdirAll(gold, 0o755); err != nil {
		t.Fatal(err)
	}
	for name, content := range map[string]string{"subject_trend": contribGold, "article_pick": contribPicks, "subject_source_contribution": contribSourceGold} {
		if err := os.WriteFile(filepath.Join(gold, name+".jsonl"), []byte(content+"\n"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	for _, ds := range []struct{ dataset, content string }{
		{"bronze/news_item", contribBronze},
		{"silver/analysis", contribSilver},
	} {
		part := filepath.Join(dir, ds.dataset, "year=2026", "month=06", "day=23", "hour=14")
		if err := os.MkdirAll(part, 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(part, "data.jsonl"), []byte(ds.content+"\n"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}

func getContributions(t *testing.T, dir, query string) contributionsResponse {
	t.Helper()
	indexLake(t, dir)
	mux := http.NewServeMux()
	New(store.New(dir)).Register(mux)
	srv := httptest.NewServer(mux)
	defer srv.Close()

	resp, err := http.Get(srv.URL + "/api/contributions" + query)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("status = %d", resp.StatusCode)
	}
	var out contributionsResponse
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		t.Fatal(err)
	}
	return out
}

func rowByRecord(t *testing.T, rows []contributionRow, id string) contributionRow {
	t.Helper()
	for _, row := range rows {
		if row.RecordID == id {
			return row
		}
	}
	t.Fatalf("no row for %s in %+v", id, rows)
	return contributionRow{}
}

func TestContributionsListMatchesTheGoldRawCount(t *testing.T) {
	dir := t.TempDir()
	writeContributionLake(t, dir)

	got := getContributions(t, dir, "?axis=KR")

	if got.Basis.Subject != contribSubject || got.Basis.TimeBucket != contribBucket {
		t.Fatalf("basis did not settle on the leading subject of the latest bucket: %+v", got.Basis)
	}
	if got.Basis.BucketUnit != "hour" {
		t.Fatalf("bucket unit = %q, want the finest unit present", got.Basis.BucketUnit)
	}
	if int64(len(got.Rows)) != got.Basis.RawCount {
		t.Fatalf("listed %d articles for a value whose raw count is %d", len(got.Rows), got.Basis.RawCount)
	}
	if got.Basis.Total != len(got.Rows) || got.Basis.Listed != len(got.Rows) {
		t.Fatalf("unfiltered total/listed disagree with the rows: %+v", got.Basis)
	}

	row := rowByRecord(t, got.Rows, "r2")
	if row.SourceID != "kr_wire" || row.CollectedAt == "" || row.SourceURL == "" || row.Title == "" {
		t.Fatalf("row is missing the collector, the collection time or the link: %+v", row)
	}
}

func TestContributionsNarrowedBySourceSumsToTheWhole(t *testing.T) {
	dir := t.TempDir()
	writeContributionLake(t, dir)

	whole := getContributions(t, dir, "?axis=KR")
	if len(whole.Sources) < 2 {
		t.Fatalf("fixture must span at least two collectors, got %+v", whole.Sources)
	}

	tallied := 0
	fetched := 0
	for _, src := range whole.Sources {
		tallied += src.Listed
		narrowed := getContributions(t, dir, "?axis=KR&source="+src.SourceID)
		if narrowed.Basis.Source != src.SourceID {
			t.Fatalf("narrowed response does not name its filter: %+v", narrowed.Basis)
		}
		if narrowed.Basis.Listed != src.Listed || len(narrowed.Rows) != src.Listed {
			t.Fatalf("%s: listed %d rows, tally says %d", src.SourceID, len(narrowed.Rows), src.Listed)
		}
		if narrowed.Basis.Total != whole.Basis.Total {
			t.Fatalf("%s: total moved with the filter (%d != %d)", src.SourceID, narrowed.Basis.Total, whole.Basis.Total)
		}
		for _, row := range narrowed.Rows {
			if row.SourceID != src.SourceID {
				t.Fatalf("%s: filter leaked %s", src.SourceID, row.SourceID)
			}
		}
		fetched += len(narrowed.Rows)
	}
	if tallied != whole.Basis.Total || fetched != whole.Basis.Total {
		t.Fatalf("per-source counts sum to %d (fetched %d), whole is %d", tallied, fetched, whole.Basis.Total)
	}
}

// AC3.12 말미의 「분위기」 조건 — 목록은 그 조건으로 다시 좁혀진다. 좁혀도
// 전체 건수는 그대로여야 하고(좁힌 수가 그 값의 전부인 것처럼 읽히면 안 된다),
// 조건에 맞지 않는 기사는 한 건도 남지 않아야 한다.
func TestContributionsNarrowedBySentimentKeepsTheWholeOnRecord(t *testing.T) {
	dir := t.TempDir()
	writeContributionLake(t, dir)

	whole := getContributions(t, dir, "?axis=KR")
	if len(whole.Rows) < 2 {
		t.Fatalf("fixture must list at least two articles, got %d", len(whole.Rows))
	}

	positive := getContributions(t, dir, "?axis=KR&sentiment=positive")
	if positive.Basis.Sentiment != "positive" {
		t.Fatalf("narrowed response does not name its condition: %+v", positive.Basis)
	}
	if positive.Basis.Total != whole.Basis.Total {
		t.Fatalf("total moved with the condition (%d != %d)", positive.Basis.Total, whole.Basis.Total)
	}
	if len(positive.Rows) != 1 {
		t.Fatalf("the positive condition kept %d articles, want the one positive article", len(positive.Rows))
	}
	if row := positive.Rows[0]; row.Sentiment == nil || *row.Sentiment != "positive" {
		t.Fatalf("the condition leaked %+v", row)
	}

	neutral := getContributions(t, dir, "?axis=KR&sentiment=neutral")
	if len(neutral.Rows)+len(positive.Rows) != len(whole.Rows) {
		t.Fatalf("the two verdicts cover %d of %d articles", len(neutral.Rows)+len(positive.Rows), len(whole.Rows))
	}
	for _, row := range neutral.Rows {
		if row.Sentiment == nil || *row.Sentiment != "neutral" {
			t.Fatalf("the condition leaked %+v", row)
		}
	}

	// AC2.5: 분석되지 않은 기사는 네 분류와 다른 조건이다 — 이 픽스처엔 없다.
	unanalyzed := getContributions(t, dir, "?axis=KR&sentiment=unanalyzed")
	if len(unanalyzed.Rows) != 0 {
		t.Fatalf("the unanalyzed condition kept %d articles", len(unanalyzed.Rows))
	}
	if unanalyzed.Basis.Total != whole.Basis.Total {
		t.Fatalf("an empty condition moved the total (%d != %d)", unanalyzed.Basis.Total, whole.Basis.Total)
	}
}

func TestContributionsCountsAReanalyzedRecordOnce(t *testing.T) {
	dir := t.TempDir()
	writeContributionLake(t, dir)

	got := getContributions(t, dir, "?axis=KR")

	seen := 0
	for _, row := range got.Rows {
		if row.RecordID == "r2" {
			seen++
		}
	}
	if seen != 1 {
		t.Fatalf("the twice-analyzed record appears %d times", seen)
	}
	if got.Basis.AnalyzerVersion != "" {
		t.Fatalf("analyzer version = %q, want empty for newest-per-record", got.Basis.AnalyzerVersion)
	}
}

func TestContributionsMarksSharedBodiesAsDuplicates(t *testing.T) {
	dir := t.TempDir()
	writeContributionLake(t, dir)

	got := getContributions(t, dir, "?axis=KR")

	for _, id := range []string{"r1", "r3"} {
		row := rowByRecord(t, got.Rows, id)
		if !row.BodyDuplicate || row.BodyShares != 2 {
			t.Fatalf("%s shares its body with another observation but reads %+v", id, row)
		}
	}
	for _, id := range []string{"r2", "r4"} {
		row := rowByRecord(t, got.Rows, id)
		if row.BodyDuplicate || row.BodyShares != 1 {
			t.Fatalf("%s has its own body but reads %+v", id, row)
		}
	}
}

func TestContributionsHonoursTheRequestedUnitAndBucket(t *testing.T) {
	dir := t.TempDir()
	writeContributionLake(t, dir)

	hourWide := getContributions(t, dir, "?axis=KR&subject="+contribSubject)
	day := getContributions(t, dir, "?axis=KR&unit=day&subject="+contribSubject)
	if day.Basis.BucketUnit != "day" || day.Basis.TimeBucket != "2026-06-23" {
		t.Fatalf("day basis wrong: %+v", day.Basis)
	}
	if int64(len(day.Rows)) != day.Basis.RawCount {
		t.Fatalf("day: listed %d for raw count %d", len(day.Rows), day.Basis.RawCount)
	}
	// The day holds the previous hour's observation too, so a unit parameter that
	// was quietly ignored would show up as the two lists being the same length.
	if len(day.Rows) <= len(hourWide.Rows) {
		t.Fatalf("day list (%d) is not wider than the hour list (%d)", len(day.Rows), len(hourWide.Rows))
	}

	hour := getContributions(t, dir, "?axis=KR&subject="+contribSubject+"&time_bucket=2026-06-23T13")
	if hour.Basis.TimeBucket != "2026-06-23T13" {
		t.Fatalf("explicit bucket ignored: %+v", hour.Basis)
	}
	if int64(len(hour.Rows)) != hour.Basis.RawCount || len(hour.Rows) != 1 {
		t.Fatalf("previous hour: listed %d for raw count %d", len(hour.Rows), hour.Basis.RawCount)
	}
	if hour.Rows[0].RecordID != "r6" {
		t.Fatalf("previous hour listed %s", hour.Rows[0].RecordID)
	}
}

func TestContributionsAnswersAnUnknownSubjectWithAnEmptyList(t *testing.T) {
	dir := t.TempDir()
	writeContributionLake(t, dir)

	const absent = "없는 대상"
	got := getContributions(t, dir, "?axis=KR&subject="+url.QueryEscape(absent))

	if got.Basis.Subject != absent {
		t.Fatalf("subject was substituted: %+v", got.Basis)
	}
	if got.Basis.RawCount != 0 || len(got.Rows) != 0 || got.Basis.Total != 0 {
		t.Fatalf("an absent subject produced a list: %+v", got.Basis)
	}
	if got.Sources == nil || len(got.Sources) != 0 {
		t.Fatalf("sources = %+v, want an empty list", got.Sources)
	}
}

// The Gold is build_subject_trends_all_units' and build_article_picks_all_units' output for
// this lake, day unit, pasted in.
func TestContributionsListsAReobservedArticleOnceThroughItsLatestObservation(t *testing.T) {
	dir := t.TempDir()
	bronze := `{"record_id": "a13", "source_id": "kr_wire", "axis": "KR", "rank": 1, "view_count": 1, "title": "삼성전자 1보", "source_url": "https://wire.example/a", "body_hash": "ha1", "body_available": true, "collected_at": "2026-06-23T13:00:00Z", "collection_cycle": "2026-06-23T13"}
{"record_id": "a14", "source_id": "kr_wire", "axis": "KR", "rank": 1, "view_count": 1, "title": "삼성전자 2보", "source_url": "https://wire.example/a", "body_hash": "ha2", "body_available": true, "collected_at": "2026-06-23T14:00:00Z", "collection_cycle": "2026-06-23T14"}
{"record_id": "b13", "source_id": "kr_wire", "axis": "KR", "rank": 2, "view_count": 1, "title": "환율", "source_url": "https://wire.example/b", "body_hash": "hb", "body_available": true, "collected_at": "2026-06-23T13:00:00Z", "collection_cycle": "2026-06-23T13"}
{"record_id": "b14", "source_id": "kr_wire", "axis": "KR", "rank": 2, "view_count": 1, "title": "환율", "source_url": "https://wire.example/b", "body_hash": "hb", "body_available": true, "collected_at": "2026-06-23T14:00:00Z", "collection_cycle": "2026-06-23T14"}`
	silver := `{"record_id": "a13", "analysis_status": "analyzed", "sentiment": "neutral", "target_countries": ["KR"], "narrative_subjects": ["삼성전자", "환율"], "confidence": 0.9, "analyzed_at": "2026-06-23T13:10:00Z", "analyzer_version": "v1"}
{"record_id": "a14", "analysis_status": "analyzed", "sentiment": "neutral", "target_countries": ["KR"], "narrative_subjects": ["삼성전자"], "confidence": 0.9, "analyzed_at": "2026-06-23T14:10:00Z", "analyzer_version": "v1"}
{"record_id": "b13", "analysis_status": "analyzed", "sentiment": "neutral", "target_countries": ["KR"], "narrative_subjects": ["환율"], "confidence": 0.9, "analyzed_at": "2026-06-23T13:10:00Z", "analyzer_version": "v1"}
{"record_id": "b14", "analysis_status": "analyzed", "sentiment": "neutral", "target_countries": ["KR"], "narrative_subjects": ["환율"], "confidence": 0.9, "analyzed_at": "2026-06-23T14:10:00Z", "analyzer_version": "v1"}`
	gold := `{"subject": "삼성전자", "axis": "KR", "bucket_unit": "day", "time_bucket": "2026-06-23", "raw_count": 1, "normalized_share": 0.5, "delta": 0.0, "spark": [0.5]}
{"subject": "환율", "axis": "KR", "bucket_unit": "day", "time_bucket": "2026-06-23", "raw_count": 1, "normalized_share": 0.5, "delta": 0.0, "spark": [0.5]}`
	picks := `{"axis": "KR", "bucket_unit": "day", "time_bucket": "2026-06-23", "record_id": "a14", "source_id": "kr_wire", "collected_at": "2026-06-23T14:00:00Z", "counted_subjects": ["삼성전자"]}
{"axis": "KR", "bucket_unit": "day", "time_bucket": "2026-06-23", "record_id": "b14", "source_id": "kr_wire", "collected_at": "2026-06-23T14:00:00Z", "counted_subjects": ["환율"]}`
	for path, content := range map[string]string{
		"gold/subject_trend.jsonl":             gold,
		"gold/article_pick.jsonl":              picks,
		"bronze/news_item/hour=all/data.jsonl": bronze,
		"silver/analysis/hour=all/data.jsonl":  silver,
	} {
		full := filepath.Join(dir, path)
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte(content+"\n"), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	samsung := getContributions(t, dir, "?unit=day&time_bucket=2026-06-23&subject="+url.QueryEscape("삼성전자"))
	if samsung.Basis.Total != int(samsung.Basis.RawCount) || len(samsung.Rows) != 1 || samsung.Rows[0].RecordID != "a14" {
		t.Fatalf("삼성전자: want the one article through a14, total == raw_count 1; got %+v", samsung)
	}

	// a13 named 환율 but a14 — the article as it last read — does not: only b counts.
	fx := getContributions(t, dir, "?unit=day&time_bucket=2026-06-23&subject="+url.QueryEscape("환율"))
	if fx.Basis.Total != int(fx.Basis.RawCount) || len(fx.Rows) != 1 || fx.Rows[0].RecordID != "b14" {
		t.Fatalf("환율: want b14 alone, total == raw_count 1; got %+v", fx)
	}
	if fx.Rows[0].BodyDuplicate || fx.Rows[0].BodyShares != 1 {
		t.Fatalf("re-observation counted as body reuse: %+v", fx.Rows[0])
	}
}

// The Gold is build_subject_trends' and article_picks' output for this lake, day unit, pasted in. c1
// and c2 carry categories, c3 was written before categories existed.
func TestContributionsFindsArticlesByTheKeysGoldCountedThemUnder(t *testing.T) {
	dir := t.TempDir()
	bronze := `{"record_id": "c1", "source_id": "kr_wire", "axis": "KR", "rank": 1, "view_count": 1, "title": "삼성전자 HBM 증설", "source_url": "https://wire.example/c1", "body_hash": "hc1", "body_available": true, "collected_at": "2026-06-23T14:00:00Z", "collection_cycle": "2026-06-23T14"}
{"record_id": "c2", "source_id": "kr_wire", "axis": "KR", "rank": 1, "view_count": 1, "title": "SK하이닉스 수출", "source_url": "https://wire.example/c2", "body_hash": "hc2", "body_available": true, "collected_at": "2026-06-23T14:00:00Z", "collection_cycle": "2026-06-23T14"}
{"record_id": "c3", "source_id": "kr_wire", "axis": "KR", "rank": 1, "view_count": 1, "title": "삼성전자 노사", "source_url": "https://wire.example/c3", "body_hash": "hc3", "body_available": true, "collected_at": "2026-06-23T14:00:00Z", "collection_cycle": "2026-06-23T14"}`
	silver := `{"record_id": "c1", "analysis_status": "analyzed", "sentiment": "neutral", "target_countries": ["KR"], "narrative_subjects": ["삼성전자"], "subject_categories": ["반도체", "기업 경영·실적"], "confidence": 0.9, "analyzed_at": "2026-06-23T14:10:00Z", "analyzer_version": "v3"}
{"record_id": "c2", "analysis_status": "analyzed", "sentiment": "neutral", "target_countries": ["KR"], "narrative_subjects": ["SK하이닉스"], "subject_categories": ["반도체"], "confidence": 0.9, "analyzed_at": "2026-06-23T14:10:00Z", "analyzer_version": "v3"}
{"record_id": "c3", "analysis_status": "analyzed", "sentiment": "neutral", "target_countries": ["KR"], "narrative_subjects": ["삼성전자"], "confidence": 0.9, "analyzed_at": "2026-06-23T14:10:00Z", "analyzer_version": "v1"}`
	gold := `{"subject": "반도체", "axis": "KR", "bucket_unit": "day", "time_bucket": "2026-06-23", "raw_count": 2, "normalized_share": 0.5, "delta": 0.0, "spark": [0.5]}
{"subject": "기업 경영·실적", "axis": "KR", "bucket_unit": "day", "time_bucket": "2026-06-23", "raw_count": 1, "normalized_share": 0.25, "delta": 0.0, "spark": [0.25]}
{"subject": "삼성전자", "axis": "KR", "bucket_unit": "day", "time_bucket": "2026-06-23", "raw_count": 1, "normalized_share": 0.25, "delta": 0.0, "spark": [0.25]}`
	picks := `{"axis": "KR", "bucket_unit": "day", "time_bucket": "2026-06-23", "record_id": "c1", "source_id": "kr_wire", "collected_at": "2026-06-23T14:00:00Z", "counted_subjects": ["반도체", "기업 경영·실적"]}
{"axis": "KR", "bucket_unit": "day", "time_bucket": "2026-06-23", "record_id": "c2", "source_id": "kr_wire", "collected_at": "2026-06-23T14:00:00Z", "counted_subjects": ["반도체"]}
{"axis": "KR", "bucket_unit": "day", "time_bucket": "2026-06-23", "record_id": "c3", "source_id": "kr_wire", "collected_at": "2026-06-23T14:00:00Z", "counted_subjects": ["삼성전자"]}`
	for path, content := range map[string]string{
		"gold/subject_trend.jsonl":             gold,
		"gold/article_pick.jsonl":              picks,
		"bronze/news_item/hour=all/data.jsonl": bronze,
		"silver/analysis/hour=all/data.jsonl":  silver,
	} {
		full := filepath.Join(dir, path)
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte(content+"\n"), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	for _, tc := range []struct {
		subject string
		want    []string
	}{
		{"반도체", []string{"c1", "c2"}},
		{"기업 경영·실적", []string{"c1"}},
		// c1 names 삼성전자 too, but Gold counted c1 under its categories.
		{"삼성전자", []string{"c3"}},
	} {
		got := getContributions(t, dir, "?unit=day&time_bucket=2026-06-23&subject="+url.QueryEscape(tc.subject))
		if got.Basis.Total != int(got.Basis.RawCount) || len(got.Rows) != len(tc.want) {
			t.Fatalf("%s: want %v, total == raw_count; got %+v", tc.subject, tc.want, got)
		}
		for _, id := range tc.want {
			rowByRecord(t, got.Rows, id)
		}
	}
}

// The list is read from the picks, not re-derived from Bronze/Silver: here the picks disagree
// with what the lake would give, and the list follows the picks. r9 has no Bronze row left.
func TestContributionsListsTheArticlesGoldPicked(t *testing.T) {
	dir := t.TempDir()
	writeContributionLake(t, dir)
	picks := `{"axis": "KR", "bucket_unit": "hour", "time_bucket": "2026-06-23T14", "record_id": "r3", "source_id": "kr_wire", "collected_at": "2026-06-23T14:20:00Z", "counted_subjects": ["삼성전자"]}
{"axis": "KR", "bucket_unit": "hour", "time_bucket": "2026-06-23T14", "record_id": "r9", "source_id": "kr_daily", "collected_at": "2026-06-23T14:59:00Z", "counted_subjects": ["환율", "삼성전자"]}
{"axis": "KR", "bucket_unit": "hour", "time_bucket": "2026-06-23T14", "record_id": "r5", "source_id": "kr_daily", "collected_at": "2026-06-23T14:50:00Z", "counted_subjects": ["환율"]}`
	if err := os.WriteFile(filepath.Join(dir, "gold", "article_pick.jsonl"), []byte(picks+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	got := getContributions(t, dir, "?axis=KR&subject="+url.QueryEscape(contribSubject))

	if len(got.Rows) != 2 || got.Rows[0].RecordID != "r9" || got.Rows[1].RecordID != "r3" {
		t.Fatalf("want r9 then r3 (newest first), got %+v", got.Rows)
	}
	if r9 := got.Rows[0]; r9.SourceID != "kr_daily" || r9.Title != "" || r9.BodyShares != 0 {
		t.Fatalf("a pick with no Bronze row must still list, bare: %+v", r9)
	}
	if r3 := got.Rows[1]; r3.Title == "" || !r3.BodyDuplicate {
		t.Fatalf("a pick must carry its Bronze title and body reuse: %+v", r3)
	}
}

func TestContributionsWaitForAnIndexBuiltWithThePicks(t *testing.T) {
	dir := t.TempDir()
	writeContributionLake(t, dir)
	if err := os.Remove(filepath.Join(dir, "gold", "article_pick.jsonl")); err != nil {
		t.Fatal(err)
	}
	indexLake(t, dir)
	mux := http.NewServeMux()
	New(store.New(dir)).Register(mux)

	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/contributions?axis=KR", nil))

	if rec.Code != http.StatusServiceUnavailable || !strings.Contains(rec.Body.String(), "index_not_ready") {
		t.Fatalf("a lake never aggregated with picks must read as not ready, got %d %s", rec.Code, rec.Body.String())
	}
}

func TestContributionsSourceCompositionSummaryComesFromGold(t *testing.T) {
	dir := t.TempDir()
	writeContributionLake(t, dir)

	got := getContributions(t, dir, "?axis=KR&subject="+url.QueryEscape(contribSubject)+"&unit=hour&time_bucket="+contribBucket)
	want := map[string]contributionSource{
		"kr_wire":  {SourceID: "kr_wire", Listed: 3, RawShare: 0.75, NormalizedContribution: 0.5},
		"kr_daily": {SourceID: "kr_daily", Listed: 1, RawShare: 0.25, NormalizedContribution: 0.1667},
	}
	if len(got.Sources) != len(want) {
		t.Fatalf("sources = %+v", got.Sources)
	}
	var contribution float64
	for _, src := range got.Sources {
		if src != want[src.SourceID] {
			t.Errorf("%s = %+v, want %+v", src.SourceID, src, want[src.SourceID])
		}
		contribution += src.NormalizedContribution
	}
	if roundTo4(contribution) != 0.6667 {
		t.Errorf("contribution sum = %v, want the subject's normalized share 0.6667", contribution)
	}
	if got.Concentration.TopSourceID != "kr_wire" || got.Concentration.TopShare != 0.75 || got.Concentration.SourceCount != 2 {
		t.Errorf("concentration = %+v", got.Concentration)
	}
}

func TestContributionsConcentrationIgnoresTheSourceFilter(t *testing.T) {
	dir := t.TempDir()
	writeContributionLake(t, dir)

	q := "?axis=KR&subject=" + url.QueryEscape(contribSubject) + "&unit=hour&time_bucket=" + contribBucket
	whole := getContributions(t, dir, q)
	narrowed := getContributions(t, dir, q+"&source=kr_daily")
	if whole.Concentration != narrowed.Concentration {
		t.Errorf("filter moved the summary: %+v != %+v", narrowed.Concentration, whole.Concentration)
	}
}
