# PR 수동 승인 정책

> 수동 승인 케이스 · 위험 표면 · 의도적 제외 · 미탐 원장의 SSOT. 2026-09-29 최초 등재 (reconciler `rct_20260929-0001`, 모델 `tbm_econ-opinion-monitor-pr-manual-approval`).
> 판정기(`scripts/check-data-format-change.py`)는 이 문서의 케이스 ID 를 판정 근거 라벨로 쓰고 케이스 본문을 되풀이하지 않는다.

이 레포의 PR 수동 승인은 **하나의 프로세스**다. 판정기 하나가 PR 이 아래 케이스 어디에도 닿지 않았다고 확인될 때만 head 커밋에 `review/manual-approval` = success 를 붙이고, 기본 브랜치 ruleset 이 그 status 를 required 로 요구한다. 닿았을 가능성이 있으면 판정기는 아무 status 도 붙이지 않는다 — status 의 **부재**가 곧 「사람이 본다」이고, 판정기가 죽거나 판정이 불가능해도(git 오류 등) 같은 결과가 된다. 사람의 승인은 PR 을 검토한 사람이 **같은 context 로 직접 success 를 붙이는 것**(수동 status) 하나뿐이다.

## 프로세스

| 항목 | 값 |
|---|---|
| status context | `review/manual-approval` |
| 판정기 | `scripts/check-data-format-change.py` (`<base-sha> <head-sha>`; 케이스에 닿으면 `format_changed=true` 와 함께 근거 줄마다 케이스 ID 를 찍는다) |
| 워크플로 | `.github/workflows/review-gate.yml` — `pull_request_target`, **base 브랜치 tip 을 체크아웃**해 base 쪽 판정기로 돌고, PR head 는 `refs/pull/<N>/head` 로 fetch 해 `git diff` 의 입력(데이터)으로만 쓴다. PR 코드는 실행하지 않는다. context 는 job env `CONTEXT` |
| 게이트 | 기본 브랜치 ruleset `default`(id 23666459)의 required status check — `required`(integration 15368) · `review/manual-approval`(integration 미고정). `review/` 계열 required context 는 이것 하나다. 확인: `gh api "repos/dlddu/economic-opinion-trend-monitor/rules/branches/main" --jq '.[] \| select(.type=="required_status_checks") \| .parameters.required_status_checks[] \| "\(.context) integration=\(.integration_id // "any")"'` → `review/manual-approval integration=any` 가 있어야 한다 |
| 사람 승인 | 수동 status. 승인할 수 있는 사람: 저장소 소유자(`dlddu`). PR 을 검토한 뒤 head 커밋에 붙인다: `gh api -X POST "repos/dlddu/economic-opinion-trend-monitor/statuses/<head sha>" -f state=success -f context=review/manual-approval -f description="수동 승인 — <승인자>" -f target_url=<PR URL>`. 사람의 지시로 도는 승인 전용 도구: reconciler `reconciler-manual-approval` 스킬(사람 세션 전용) → homelab-k3s-mcp `github_commit_status_create` — 붙일 수 있는 context 는 서버 env `GITHUB_COMMIT_STATUS_CONTEXT_PREFIXES` = `review/` 로 제한되고(`dlddu/homelab-k3s-mcp` `k8s/deployment.yaml`), 이 레포에서 그 네임스페이스의 required check 는 `review/manual-approval` 하나다. ruleset bypass · 관리자 머지 · required check 해제는 승인 경로가 아니다. 승인 뒤 새 푸시로 head 가 바뀌면 승인은 무효가 되고 판정기가 다시 판정한다 |
| 마지막 재검토 | 2026-12-29 |
| 다음 재검토 | 2027-03-29 |

재검토 때는 날짜만 옮기지 않는다: 아래 `surface` 블록이 여전히 위험을 다 담는지(ERE 가 모르는 새 저장 기술·새 디렉터리가 없는지), ruleset 의 bypass 목록이 비어 있는지(admin 권한 필요)를 사람이 보고 결과를 이 절에 한 줄로 남긴다.

재검토 2026-12-29 — 이 재검토를 승인한 사람이 확인한 결과: ① `surface` 블록이 여전히 위험을 다 담는다 — ERE 사각지대에 새 저장 기술 0건(Go 의 `modernc.org/sqlite` 는 MA6 `go/internal/servingindex/**` 안에서 파생 인덱스만 쓸 뿐 레이크 기록 형식은 `data.jsonl` 이 그대로다 · `web/` 의 `localStorage`/`sessionStorage` 는 브라우저 UI 상태지 레이크가 아니다), 새 레이크 쓰기 디렉터리 0건(`web/`·`scripts/`·`tests/`·`docs/` 는 레이크에 쓰지 않는다), 표면 72건은 전부 MA1~MA6 또는 의도적 제외 5행에 귀속(미분류 0건). ② ruleset `default`(id 23666459) 의 bypass 목록은 비어 있다 — `GET /repos/dlddu/economic-opinion-trend-monitor/rulesets/23666459` 응답에 `bypass_actors` 항목이 없고 `current_user_can_bypass=never`.

## 수동 승인 케이스

| ID | 대상 | 이유 |
|---|---|---|
| MA1 | `contracts/**` 의 모든 변경(JSON Schema · Avro · `codegen.py`) | 레이크에 저장되는 레코드 모양의 단일 소스다. 필드 추가·삭제·타입 변경은 저장 형식을 바꾸고 양 언어 코드젠을 거쳐 배치와 서빙에 함께 퍼진다 |
| MA2 | `go/gen/**` | `contracts/` 에서 생성된 Go 레코드 타입 — 서빙이 Gold 를 디코딩하는 형이다. 손으로 고치면 계약과 갈라진다 |
| MA3 | `python/packages/core/src/econ_core/models/**` | `contracts/` 에서 생성된 Python 레코드 타입 — 배치 3단이 레이크에 쓰는 형이다 |
| MA4 | 배치 생산자 `python/packages/{ingestion,analysis,aggregation}/src/**/*.py` 에서 **추가·삭제된 줄**(주석 줄 제외)이 계약 필드에 값을 채운다 — `field=value`(키워드 인자) 또는 `"field": value`. 필드 이름은 판정 때 `contracts/` 의 Avro `fields` · JSON Schema `properties` 에서 읽는다. 테스트(`**/tests/**` · `**/test_*.py` · `**/*_test.go`)는 보지 않는다 | 스키마가 그대로여도 저장되는 값의 형식이 바뀔 수 있다(예: `bucket_unit=unit` 의 단위 표기). 계약에 일반명 필드(`status`·`count`)를 들이면 이 케이스가 무관한 생산자 수정까지 끌어온다 — 새 필드 이름은 한정형으로 짓는다 |
| MA6 | Go 가 레이크 볼륨에 쓰는 코드 — `go/internal/servingindex/**` · `go/cmd/econ-index/**` | 배치의 `index` 단계가 공유 볼륨의 `serving/` 아래에 서빙 인덱스를 발행하고 유예가 지난 옛 인덱스를 지운다. 인덱스 자체는 레이크에서 다시 만들 수 있는 파생물이지만, 지우는 범위가 `serving/` 의 자기 이름 밖으로 새면 레이크를 잃고, 발행 순서(새 이름에 쓰고 포인터만 옮기기)가 깨지면 다른 노드의 서빙이 바뀌는 파일을 읽는다 |
| MA5 | 판정기·워크플로·정책 자신 — `scripts/check-data-format-change.py` · `.github/workflows/review-gate.yml` · `docs/econ-opinion-monitor-review-policy.md` | 워크플로가 `pull_request_target` 이라 PR 은 **base 쪽 판정기**로 판정된다 — PR 이 규칙을 고쳐 자기를 통과시킬 수는 없지만, 그 변경 자체(케이스를 줄이거나 자기 경로를 빼는 편집)는 옛 판정기가 보지 못한 채 다음 PR 부터 효력을 가진다. 그래서 이 세 파일의 변경은 사람 눈에 올린다 |
| MA7 | 제품 문서 — 가치·PRD·테스트·여정: `docs/econ-opinion-monitor-values.md` · `docs/econ-opinion-monitor-prd-*.md` · `docs/econ-opinion-monitor-test-*.md` · `docs/user-journeys/**` 의 **모든** 변경. 집계(`docs/econ-opinion-monitor-doc-tracker/`)·목업(`docs/mockups/`)은 대상이 아니다 | 제품이 무엇을 왜 하는가의 결정이고, 소유자는 사용자다(`docs/econ-opinion-monitor-values.md` 「제품 소유자」). 정합성 루프(reconciler docs-impl·scenario-e2e 등)가 어긋남을 「문서를 구현에 맞추는」 방향으로 닫으면 제품 결정이 사람 눈 없이 바뀐다 — 문서 변경이라 다른 케이스에 걸리지 않아 판정기가 자동 success 를 붙여 왔다(2026-11-04 점검: pocket-aide #364 PRD-8 AC4 결정 개정에 자동 success). 테스트 문서는 AC 의 검증 기준을 정하므로 함께 건다. 집계 문서(doc-tracker)는 결정을 담지 않아 대상이 아니다 |

## 위험 표면

케이스의 위험이 코드에 나타나는 모양. reconciler as-is 지문이 이 블록에 걸리는 (파일, 토큰) 집합을 잰다 — 새 파일이 표면이 되거나 토큰이 바뀌면 지문이 움직여 이 정책이 다시 판정된다. 걸리는 파일은 전부 위 케이스에 덮이거나 아래 「의도적 제외」에 있어야 한다. 마지막 두 `ere` 줄은 제외의 재개 조건을 심은 트립와이어다 — 앞 줄은 지금 걸리는 곳이 없고, 뒷줄은 MA6 의 서빙 인덱스 빌더(`go/internal/servingindex/`)에만 걸린다.

```surface
scope: contracts go python/packages deploy
exclude: (^|/)tests/|_test\.go$|/test_[^/]*\.py$
ere: Code generated by contracts/codegen\.py|"(fields|properties)"[[:space:]]*:
ere: ^from econ_core\.models(\.[a-z]+)? import|/go/gen"
ere: def (write_records|merge_records|read_records|open_store)\(|^DS_[A-Z_]+ = |PARTITION_FILE = "[^"]*"
ere: kind: PersistentVolumeClaim|claimName: [a-z0-9-]+
ere: ^(import|from) (pyarrow|fastavro|avro|pandas|polars|duckdb|sqlite3)([[:space:].]|$)
ere: os\.(Create|WriteFile|OpenFile|Remove|RemoveAll|Rename)\(
```

## 앵커

케이스가 이름으로 지목하는 경로. 하나라도 사라지면 그 케이스는 죽은 케이스다 — 판정기와 이 문서를 새 위치로 옮기거나, 위험 자체가 사라졌으면 케이스를 지운다.

```anchors
contracts/*/*.avsc
contracts/*/*.schema.json
contracts/codegen.py
go/gen/*.go
go/internal/servingindex/*.go
go/cmd/econ-index/*.go
python/packages/core/src/econ_core/models/*.py
python/packages/ingestion/src/**/*.py
python/packages/analysis/src/**/*.py
python/packages/aggregation/src/**/*.py
docs/econ-opinion-monitor-values.md
docs/econ-opinion-monitor-prd-*.md
docs/econ-opinion-monitor-test-*.md
docs/user-journeys/*.md
scripts/check-data-format-change.py
.github/workflows/review-gate.yml
docs/econ-opinion-monitor-review-policy.md
```

## 의도적 제외

판정기가 보지 않지만 운영 데이터를 깨뜨릴 수 있는 변경. 2026-09-24 축소(#127)로 직렬화·레이크 경로·`data/`·볼륨·마운트 규칙을 뺐다 — 그 몫은 일반 코드 리뷰가 진다. **그러므로 `review/manual-approval` 초록은 「레이크 저장 형식을 깨뜨리는 변경이 없다」의 보증이 아니다.** 재개 조건이 참이 되면 그 행을 지우고 케이스를 더한다. 제외를 연장하려면 새 재개 조건을 쓴다.

| 대상 | 사유 | 재개 조건 | 소관 |
|---|---|---|---|
| `python/packages/core/src/econ_core/storage.py` 직렬화(JSONL) · 파티션 경로 · replace/merge 의미(`write_records`·`merge_records`·`read_records`·`open_store`) | 형식이 바뀌면 이미 쌓인 레이크를 읽지 못하지만, 파일 단위로 케이스를 걸면 형식과 무관한 수정마다 울린다 | 파티션 파일이 JSONL 이 아니게 되거나 직렬화 라이브러리가 들어온다 — `git grep -c 'PARTITION_FILE = "data.jsonl"' -- python/packages/core/src/econ_core/storage.py` 가 0, 또는 `git grep -nE '^(import\|from) (pyarrow\|fastavro\|avro\|pandas\|polars\|duckdb\|sqlite3)([[:space:].]\|$)' -- python/packages go` 1건 이상 | 코드 리뷰 |
| `python/packages/core/src/econ_core/domain.py` 레이어·데이터셋(`DS_*`) 이름 · `body_hash` 콘텐츠 주소 | 이름을 바꾸면 기존 파티션이 고아가 되지만 데이터셋 추가·상수 정리와 구별되지 않는다. 레이어는 `contracts/codegen.py` 도 `bronze\|silver\|gold` 로 하드코딩한다 | 레이어가 셋에서 바뀐다 — `git grep -cE '^[A-Z]+ = "[a-z]+"$' -- python/packages/core/src/econ_core/domain.py` 가 3 이 아니다 | 코드 리뷰 |
| `go/internal/store/` · `go/internal/handlers/` 의 `go/gen` 소비(Gold 리더 · 경로 · 디코딩) | 서빙은 레이크를 **읽기만** 한다 — 리더가 틀리면 화면이 깨질 뿐 저장된 데이터는 그대로다. 레이크에 쓰는 Go 코드는 MA6 의 서빙 인덱스 빌더뿐이다(2026-10-11 연장: 옛 재개 조건이 그 빌더로 참이 되어 케이스로 옮기고 조건에서 뺐다) | 서빙 인덱스 빌더 밖의 Go 가 레이크에 쓰기 시작한다 — `git grep -nE 'os\.(Create\|WriteFile\|OpenFile\|Remove\|RemoveAll\|Rename)\(' -- 'go/**/*.go' ':!*_test.go' ':!go/internal/servingindex/**' ':!go/cmd/econ-index/**'` 1건 이상 | 코드 리뷰 |
| `data/` 로컬 레이크 디렉터리 구조 | 로컬 개발용 빈 골격(`.gitkeep` 셋)이고 운영 레이크는 볼륨에 있다 | 골격 밖 파일이 커밋된다 — `git ls-files data \| wc -l` 가 3 이 아니다 | 코드 리뷰 |
| `deploy/` 의 레이크 볼륨 · 마운트(`batch-pvc.yaml` · `claimName` · `ECON_DATA_ROOT`) | 볼륨을 바꾸면 배치가 빈 레이크를 보지만, 매니페스트 수정 대부분은 무관하고 프리뷰·e2e 가 같은 모양을 먼저 돈다 | 운영 볼륨이 둘 이상이 되거나 claim 이름이 바뀐다 — `git grep -l 'kind: PersistentVolumeClaim' -- deploy` 가 2파일 이상, 또는 `git grep -c 'claimName: econ-batch-data' -- deploy/overlays/prod/kustomization.yaml` 가 2 가 아니다 | 코드 리뷰 |

## 미탐 원장

`review/manual-approval` 이 자동으로 붙어 머지된 PR 에서, 사람 승인이 필요했던 변경을 뒤늦게 발견하면 한 행을 더한다. 보강 케이스 ID 는 케이스 표와 판정기에 실재해야 한다. 비어 있는 것이 정상이다.

| PR | 놓친 것 | 보강 케이스 ID | 기록일 |
|---|---|---|---|
