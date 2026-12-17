package handlers

import (
	"context"
	"encoding/json"
	"net/http"
	"sort"

	"github.com/dlddu/economic-opinion-trend-monitor/go/gen"
)

// AC3.11 — 소스(행) × 서술 대상 키(열) 전체 표.
//
// 셀 값은 **그 소스 안에서** 그 대상이 차지한 비율이다. 소스가 그 대상에 대해 낸
// 언급 수를 그 소스의 전체 언급 수로 나눈 값이라 한 행의 셀은 100% 로 합쳐지고
// (AC3.11 검증 방법), 소스 간 가중이 없어 다른 화면의 정규화 비율과 직접 비교하지
// 않는다(AC3.8).
//
// 언급 수는 집계기가 접어 둔 subject_source_contribution 의 raw_count 를 읽고 다시
// 계산하지 않는다 — 두 번째 계산법을 쓰면 자기가 설명하는 수와 조용히 어긋나기
// 때문이다(AC3.9). 행 끝의 기사 수는 집계기가 센 대로의 기사(article_pick) 이고,
// 둘은 다른 단위이므로 표에 따로 적는다.

const sourceMatrixMinSample = 5

type sourceMatrixCell struct {
	Subject                string  `json:"subject"`
	RawCount               int64   `json:"raw_count"`
	Share                  float64 `json:"share"`
	NormalizedContribution float64 `json:"normalized_contribution"`
}

type sourceMatrixRow struct {
	SourceID       string             `json:"source_id"`
	Axis           string             `json:"axis"`
	ArticleCount   int                `json:"article_count"`
	MentionCount   int64              `json:"mention_count"`
	NoArticles     bool               `json:"no_articles"`
	BelowMinSample bool               `json:"below_min_sample"`
	Cells          []sourceMatrixCell `json:"cells"`
}

type sourceMatrixBasis struct {
	Axis       string `json:"axis"`
	BucketUnit string `json:"bucket_unit"`
	TimeBucket string `json:"time_bucket"`
	MinSample  int    `json:"min_sample"`
	Method     string `json:"method"`
}

type sourceMatrixResponse struct {
	Basis    sourceMatrixBasis `json:"basis"`
	Subjects []string          `json:"subjects"`
	Rows     []sourceMatrixRow `json:"rows"`
}

// sourceMatrixSource is the extra read the matrix needs on top of goldSource:
// every contribution of one bucket, and the articles the aggregation counted.
type sourceMatrixSource interface {
	sourceContributionsInBucket(ctx context.Context, axis string, unit gen.BucketUnit, bucket string) ([]gen.SubjectSourceContribution, error)
	articlePicks(ctx context.Context, axis string, unit gen.BucketUnit) ([]gen.ArticlePick, error)
}

// lakeGold reads the matrix from the lake's own Gold datasets.
func (g *lakeGold) sourceContributionsInBucket(ctx context.Context, axis string, unit gen.BucketUnit, bucket string) ([]gen.SubjectSourceContribution, error) {
	return g.lake.SubjectSourceContributionsWhere(ctx, func(p *gen.SubjectSourceContribution) bool {
		return (axis == "" || string(p.Axis) == axis) && p.BucketUnit == unit && p.TimeBucket == bucket
	})
}

func (g *lakeGold) articlePicks(ctx context.Context, axis string, unit gen.BucketUnit) ([]gen.ArticlePick, error) {
	var out []gen.ArticlePick
	err := g.lake.EachArticlePick(ctx, func(p *gen.ArticlePick) error {
		if axis != "" && string(p.Axis) != axis {
			return nil
		}
		if p.BucketUnit != unit {
			return nil
		}
		out = append(out, *p)
		return nil
	})
	return out, err
}

// indexGold answers the same two questions from the serving index.
func (g indexGold) sourceContributionsInBucket(ctx context.Context, axis string, unit gen.BucketUnit, bucket string) ([]gen.SubjectSourceContribution, error) {
	q := `SELECT subject, axis, bucket_unit, time_bucket, source_id, raw_count, raw_share, normalized_contribution
		FROM subject_source_contribution WHERE bucket_unit = ? AND time_bucket = ?`
	args := []any{string(unit), bucket}
	if axis != "" {
		q += ` AND axis = ?`
		args = append(args, axis)
	}
	rs, err := g.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	var out []gen.SubjectSourceContribution
	for rs.Next() {
		var p gen.SubjectSourceContribution
		if err := rs.Scan(&p.Subject, &p.Axis, &p.BucketUnit, &p.TimeBucket, &p.SourceID, &p.RawCount,
			&p.RawShare, &p.NormalizedContribution); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rs.Err()
}

func (g indexGold) articlePicks(ctx context.Context, axis string, unit gen.BucketUnit) ([]gen.ArticlePick, error) {
	q := `SELECT axis, bucket_unit, time_bucket, record_id, source_id, collected_at, counted_subjects
		FROM article_pick WHERE bucket_unit = ?`
	args := []any{string(unit)}
	if axis != "" {
		q += ` AND axis = ?`
		args = append(args, axis)
	}
	rs, err := g.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	var out []gen.ArticlePick
	for rs.Next() {
		var p gen.ArticlePick
		var axisRaw, unitRaw, subjectsRaw string
		if err := rs.Scan(&axisRaw, &unitRaw, &p.TimeBucket, &p.RecordID, &p.SourceID, &p.CollectedAt, &subjectsRaw); err != nil {
			return nil, err
		}
		p.Axis = gen.Axis(axisRaw)
		p.BucketUnit = gen.BucketUnit(unitRaw)
		if err := json.Unmarshal([]byte(subjectsRaw), &p.CountedSubjects); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rs.Err()
}

// sourceMatrix serves the whole source x subject table of one bucket.
func (h *Handlers) sourceMatrix(w http.ResponseWriter, r *http.Request, gold goldSource) {
	src, ok := gold.(sourceMatrixSource)
	if !ok {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "source_matrix_unavailable"})
		return
	}
	ctx := r.Context()
	axis := r.URL.Query().Get("axis")
	unit := unitParam(r, "")
	if unit == "" {
		units, err := gold.trendUnits(ctx, axis)
		goldFailed(r, err)
		unit = finestUnit(units)
	}
	picks, err := src.articlePicks(ctx, axis, unit)
	goldFailed(r, err)
	bucket := r.URL.Query().Get("time_bucket")
	if bucket == "" {
		bucket = latestPickBucket(picks)
	}
	contribs, err := src.sourceContributionsInBucket(ctx, axis, unit, bucket)
	goldFailed(r, err)
	writeJSON(w, http.StatusOK, buildSourceMatrix(axis, string(unit), bucket, picks, contribs, sourceMatrixMinSample))
}

// latestPickBucket is the greatest bucket label the picks carry, so a screen that
// asks for "now" gets the newest bucket the aggregation actually counted.
func latestPickBucket(picks []gen.ArticlePick) string {
	latest := ""
	for _, p := range picks {
		if p.TimeBucket > latest {
			latest = p.TimeBucket
		}
	}
	return latest
}

// buildSourceMatrix turns the two Gold reads into the table. The unit of a cell
// is a mention; the unit of a row's end is an article. They are different
// measures, so the row says which is which instead of one standing in for the
// other.
func buildSourceMatrix(axis, unit, bucket string, picks []gen.ArticlePick, contribs []gen.SubjectSourceContribution, minSample int) sourceMatrixResponse {
	catalog := map[string]string{}
	articles := map[string]map[string]bool{}
	for _, p := range picks {
		catalog[p.SourceID] = string(p.Axis)
		if p.TimeBucket != bucket {
			continue
		}
		if articles[p.SourceID] == nil {
			articles[p.SourceID] = map[string]bool{}
		}
		articles[p.SourceID][p.RecordID] = true
	}
	counts := map[string]map[string]int64{}
	normalized := map[string]map[string]float64{}
	subjectSet := map[string]bool{}
	for _, c := range contribs {
		if counts[c.SourceID] == nil {
			counts[c.SourceID] = map[string]int64{}
			normalized[c.SourceID] = map[string]float64{}
		}
		counts[c.SourceID][c.Subject] += c.RawCount
		normalized[c.SourceID][c.Subject] = c.NormalizedContribution
		subjectSet[c.Subject] = true
	}
	subjects := make([]string, 0, len(subjectSet))
	for s := range subjectSet {
		subjects = append(subjects, s)
	}
	sort.Strings(subjects)
	rows := make([]sourceMatrixRow, 0, len(catalog))
	for source, sourceAxis := range catalog {
		var mentions int64
		for _, n := range counts[source] {
			mentions += n
		}
		cells := make([]sourceMatrixCell, 0, len(subjects))
		for _, s := range subjects {
			n := counts[source][s]
			share := 0.0
			if mentions > 0 {
				share = roundTo4(float64(n) / float64(mentions))
			}
			cells = append(cells, sourceMatrixCell{
				Subject:                s,
				RawCount:               n,
				Share:                  share,
				NormalizedContribution: normalized[source][s],
			})
		}
		articleCount := len(articles[source])
		rows = append(rows, sourceMatrixRow{
			SourceID:       source,
			Axis:           sourceAxis,
			ArticleCount:   articleCount,
			MentionCount:   mentions,
			NoArticles:     articleCount == 0,
			BelowMinSample: articleCount > 0 && articleCount < minSample,
			Cells:          cells,
		})
	}
	sort.SliceStable(rows, func(i, j int) bool {
		if rows[i].Axis != rows[j].Axis {
			return rows[i].Axis < rows[j].Axis
		}
		return rows[i].SourceID < rows[j].SourceID
	})
	return sourceMatrixResponse{
		Basis: sourceMatrixBasis{
			Axis:       axis,
			BucketUnit: unit,
			TimeBucket: bucket,
			MinSample:  minSample,
			Method:     "소스 내 점유율",
		},
		Subjects: subjects,
		Rows:     rows,
	}
}
