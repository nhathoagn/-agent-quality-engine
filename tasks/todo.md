# Agent Quality Engine — Checklist V2.1

Theo [kế hoạch V2.1](plan.md). Giữ V01–V27, thêm V02A và V20A. Đường dẫn dự kiến tương đối với `agent-quality-engine/`, trừ `my-hasness/` là repo ngang hàng. S: 1–2 file, M: 3–5 file. Mỗi task có phụ thuộc, đầu ra, cách kiểm và file dự kiến. Tên lệnh kiểm tra là mục tiêu khi triển khai, không phải kết quả đã chạy. Chỉ chạy trên đích và test đã kiểm tra an toàn. Mỗi cổng lưu ID bằng chứng, phần chưa xác minh và quyết định của người phụ trách riêng cho AGY, Claude Code và OMP. Không bật tự động khi thiếu điều kiện.

## P0 — Chứng minh đường chạy tối thiểu

Tiến độ local: [V01 demo](pilot.md) và [kết quả V02/V02A/V03](host-matrix.md). Đã quan sát mở/đóng phiên Claude và OMP, AGY phát hiện plugin. Còn thiếu phiên AGY, tool và guard do host kích hoạt, hủy, subagent, resume hội thoại thật và phê duyệt độc lập. Không dùng demo để mở baseline.

- [ ] V01 · S · Sau: — · Chọn ticket thật React + Go, nguồn expected và owner. Kiểm: một QA khác xác định được kết quả với bỏ trống, 0, sai kiểu từ nguồn độc lập; ghi rõ môi trường và kết nối được phép. Không có ticket thì chỉ dùng demo. File: `tasks/pilot.md`.
- [ ] V02 · M · Sau: — · CLI chẩn đoán và plugin Claude tối thiểu không phụ thuộc mykit. Kiểm: cài sạch, mở phiên chỉ đọc, chạy việc con, hủy, resume, tắt; ghi nhận sự kiện và ID thực sự quan sát được, không lưu nội dung. File: `cli.mjs`, `package.json`, `.claude-plugin/plugin.json`, `hooks/hooks.json`, `adapters/claude/hook.mjs`.
- [ ] V02A · M · Sau: V02 · Đóng gói AGY native tại root, tách khỏi hook Claude. Kiểm: cài AGY sạch không mykit; chạy lệnh đọc thành công/thất bại và sửa file thử cô lập; xác minh Pre/Post thực nhận, tool ID, dữ liệu trả về, hủy, resume, skill discovery và tắt hook. Chỉ ghi metadata lọc. File: `plugin.json`, `hooks.json`, `adapters/agy/hook.mjs`, `tests/agy.test.mjs`.
- [ ] V03 · M · Sau: V02, V02A · Đăng ký extension OMP và lập ma trận ba host theo plan. Kiểm: lặp V02 trên OMP thật không cài Pi/mykit; kiểm session, subagent, dispatch, token, browser, phê duyệt và receipt. Trên AGY kiểm riêng evidence-guard có được nạp và thực thi bằng tình huống an toàn, không commit/push; không suy từ cấu hình mykit. File: `package.json`, `extensions/agent-quality-engine.mjs`, `tasks/host-matrix.md`.
- [ ] Cổng P0: ghi riêng kết quả cài, nạp hook, event thực nhận và guard trên mỗi host. Có pilot được phép; không có nguồn duyệt tin cậy thì giới hạn ở quan sát. Host chưa kiểm không được công bố tương thích.

## P1 — Chỉ quan sát, không thay đổi workflow

[Hướng dẫn CLI và giới hạn quan sát](host-matrix.md#p1--quan-sát-cục-bộ-mặc-định-tắt). V04 lọc ngay trong `core/events.mjs`, không có bước ghi payload thô. P1 opt-in độc lập với guard, không mở cổng P0 hay tự bật thu thập.

- [x] V04 · M · Sau: V01, V03 · Định nghĩa sự kiện tối thiểu và lọc trước mọi lần ghi. Kiểm: `node --test tests/events.test.mjs tests/store.test.mjs`; phân biệt task/run/attempt, before/after/retry/rework, thiếu ID, phiên bản không tương thích; secret đánh dấu không được lọt ra log/lỗi. File: `core/events.mjs`, `tests/events.test.mjs`, `core/probe.mjs`.
- [x] V05 · M · Sau: V04 · Kho cục bộ ngoài Git, cách ly repo/worktree, quyền đọc và thời hạn lưu. Kiểm: `node --test tests/store.test.mjs`; hai writer, nhận lặp, ngắt giữa ghi, đọc lại, sự kiện đến muộn, không trộn worktree. File: `core/store.mjs`, `tests/store.test.mjs`, `cli.mjs`.
- [ ] V06 · M · Sau: V05 · Nối adapter với kho theo chế độ opt-in. Kiểm: chạy cùng việc trên AGY, Claude Code và OMP khi tắt/bật; đối chiếu Pre/Post, tên tool, resume, hủy, lỗi ghi kho và thiếu ID. Không ghép ID trùng giữa host; không đổi hành vi hay sinh thêm test. File: `adapters/agy/hook.mjs`, `adapters/claude/hook.mjs`, `extensions/agent-quality-engine.mjs`, `tests/host-parity.test.mjs`.
- [ ] Cổng P1: dựng lại một task có lần sửa trên mỗi host, không nhân đôi task, không ghi dữ liệu nhạy cảm, tắt thu độc lập với guard.

## P2 — Baseline trước khi thêm agent

[CLI và hợp đồng dữ liệu](baseline.md) · [Ngưỡng pilot đã chốt](pilot.md). Đánh dấu V07–V08 cho chức năng local, không phải kết quả pilot hoặc xác nhận P1. V09 còn thiếu đối chiếu với ticket và reviewer thật.
 
- [x] V07 · M · Sau: V06 · Đăng ký trước, lưu feedback phiên bản hóa. Kiểm: `node --test tests/feedback.test.mjs tests/metrics.test.mjs`; feedback muộn, trùng, thay đổi phân xử, CR khác, thiếu thời gian người dùng và ticket chưa đủ 14 ngày. File: `cli.mjs`, `core/feedback.mjs`, `core/store.mjs`, `tests/feedback.test.mjs`.
- [x] V08 · M · Sau: V07 · Báo cáo baseline theo định nghĩa trong plan, tách số tự khai khỏi kết quả đã xác nhận. Kiểm: `node --test tests/metrics.test.mjs`; tập 100 task có 60 PASS, 5 FAIL, 35 UNKNOWN phải ghi 60% trên toàn tập, không dùng 92,3% để tuyên bố tốt hơn; kiểm mẫu rỗng, hủy, task nhiều vai trò. File: `core/metrics.mjs`, `core/report.mjs`, `cli.mjs`, `tests/metrics.test.mjs`, `package.json`.
- [ ] V09 · S · Sau: V08 · Chốt thiết kế pilot trước can thiệp: nhóm đối chứng, metric chính, mức cải thiện, cỡ mẫu, chi phí, thời gian quan sát và ngưỡng dừng. Kiểm: đối chiếu thủ công báo cáo với ticket và thời gian reviewer; đánh dấu N/A nếu không xác minh được. File: `tasks/pilot.md`, `tasks/baseline.md`.
- [ ] Cổng P2: V08–V09 xuất riêng baseline AGY, Claude Code và OMP theo phiên bản và chế độ thực thi; token thiếu là N/A. Người phụ trách chọn một vấn đề từ dữ liệu thật. Chưa có tín hiệu thì giữ quan sát, không bật điều phối hoặc công bố cải thiện. Có thể bàn giao P0–P2 độc lập.

## P3 — QA và tính độc lập của bằng chứng

[Quy trình QA và cấu hình duyệt](../skills/qa/references/case-design.md). Các mục local không xác nhận host, ticket pilot hay danh tính thật. Baseline P2 vẫn tự khai.
 
- [x] V10 · M · Sau: V09 · Khóa ma trận requirement/case/expected/assertion khi register. Kiểm: `node --test tests/oracle.test.mjs tests/verdict.test.mjs`; biên, quyền, chuyển trạng thái, yêu cầu không có case, legacy trái CR chưa phân xử, thay expected giữa run. File: `skills/qa/SKILL.md`, `skills/qa/references/case-design.md`, `core/oracle.mjs`, `core/store.mjs`, `tests/oracle.test.mjs`.
- [ ] V11 · M · Sau: V10 · Hai chữ ký Ed25519 đã có kiểm thử khóa tạm. Còn kiểm registry quản trị và người duyệt thật trên host. Kiểm: `node --test tests/approval.test.mjs`; từ chối tự đổi role, dùng lại duyệt cũ sau resume, sửa evidence và cùng người tự duyệt. Không xác minh được thì chỉ quan sát. File: `core/approval.mjs`, `core/qa.mjs`, `tests/approval.test.mjs`.
- [x] V12 · M · Sau: V11 · Tách execution, assertion, coverage, outcome và xuất verdict theo case. Kiểm: `node --test tests/verdict.test.mjs`; exit 0 nhưng không chạy case, mock, sai command, input khác, sửa giữa lúc test, receipt cũ, retry trái nhau, HTTP 200 sai dữ liệu. Đối chiếu guard thật chỉ đọc, không sao chép outputTail. File: `core/verdict.mjs`, `adapters/evidence-guard.mjs`, `cli.mjs`, `tests/verdict.test.mjs`.
- [ ] Cổng P3: QA độc lập bắt được một lỗi nghiệp vụ dù test hiện hành xanh. Thử tự duyệt xuyên phiên và đổi host bằng cùng danh tính; phải từ chối cả hai. AQE không cấp quyền commit.

## P4 — Backend Go theo convention dự án

Phạm vi local: `npm run test:go`, [hướng dẫn backend](../skills/backend/SKILL.md). Fixture `tests/filter/` không dùng DB; `tests/go-demo.test.mjs` chạy CLI, Go JSON và vet. Race chưa kiểm được do CGO tắt.

- [x] V13 · M · Sau: V12 · Chọn module theo file, `go.work`, `go.mod`, cấu hình và import thật. Kiểm monorepo, module lồng, không có Go và khác Git root. File: `profiles/golang/detect.mjs`, `profiles/golang/engineering.md`, `tests/go-profile.test.mjs`.
- [x] V14 · M · Sau: V13 · Ánh xạ package/test/subtest, skip, không có test, build fail, subtest trùng tên và `httptest` cho ba input pilot. File: `profiles/golang/results.mjs`, `profiles/golang/http.md`, `tests/go-results.test.mjs`, `skills/qa/references/api-contract.md`.
- [x] V15 · M · Sau: V14 · Hủy request phải kết thúc worker; kiểm context, timeout, đồng bộ và tài nguyên. Chạy `go test -race -count=1 .` khi hỗ trợ; race xanh không chứng minh không leak. File: `profiles/golang/concurrency.md`, `profiles/golang/data-access.md`, `profiles/golang/checks.mjs`, `tests/go-checks.test.mjs`.
- [ ] Cổng P4: truy vết handler → service → nguồn dữ liệu trên ca thật. Cùng bằng chứng Go từ đúng package qua ba adapter phải cho cùng verdict, không nhân bản profile. Chỉ báo phần DB đã kiểm chứng, không tự cài công cụ.

## P5 — Browser Agent chỉ đọc

Phạm vi local: `npm run test:browser`, [đường thực thi từng host](host-matrix.md). Không trộn chẩn đoán demo vào baseline.

- [x] V16 · M · Sau: V12 · Context cô lập, kiểm hai server loopback, redirect, hành động ghi và tài nguyên phụ. File: `skills/browser/SKILL.md`, `skills/browser/policy.mjs`, `tests/browser-policy.test.mjs`.
- [x] V17 · M · Sau: V16 · Reporter lọc tại nguồn, kiểm marker cả trong file tạm, log và artifact; giữ project, case, input và retry trước/sau, kiểm đổi tên, mất case, flaky. File: `skills/browser/reporter.mjs`, `skills/browser/compare.mjs`, `tests/browser-report.test.mjs`.
- [x] V18 · M · Sau: V15, V17 · Ghép UI React và API Go theo input, role, build, locale, timezone, viewport và dữ liệu. Tách FE bỏ 0, BE trả sai, selector hỏng, build cũ; chỉ so legacy khi cả hai đích được phép. File: `skills/browser/references/compare.md`, `skills/browser/observe.mjs`, `skills/browser/correlate.mjs`, `tests/filter.spec.mjs`.
- [ ] Cổng P5: V16–V18 ghi rõ đường native, MCP hoặc Playwright CLI thực dùng trên từng host. Mỗi đường phải qua cùng kiểm tra an toàn và truy vết expected/actual. Không lưu dữ liệu thô trước lọc; không có đường an toàn thì BLOCKED. Có thể dùng browser mà không cần orchestration.

## P6 — Điều phối theo nhu cầu

[CLI, checkpoint và cách tắt](orchestration.md) · `npm run test:coordination`. Dấu hoàn thành chỉ áp dụng cho demo CLI, payload adapter và sync local. Chưa bật dispatch tự động. Kiểm lại quyền và phiên bản từng host trước khi thay đường thủ công.

- [x] V19 · M · Sau: V18 · Mặc định một agent, chọn profile và playbook liên quan; thêm vai trò khi có lý do. Kiểm: `node --test tests/routing.test.mjs`; sửa chữ không mở QA toàn diện, task Go không nạp React, full-stack chọn đúng phạm vi, thiếu capability ghi bước thủ công. File: `core/routing.mjs`, `core/context.mjs`, `tests/routing.test.mjs`.
- [x] V20 · M · Sau: V19 · Giao việc theo khả năng đã xác minh; khóa phạm vi writer, handoff có ID, checkpoint resume và ngân sách tối đa hai vòng sửa hoặc ít hơn theo repo. Kiểm: Claude Code và OMP, hủy giữa chừng, lặp lỗi không có bằng chứng mới, hai writer cùng file, kết quả cũ đến muộn. File: `core/orchestration.mjs`, `core/checkpoint.mjs`, `core/store.mjs`, `adapters/claude/hook.mjs`, `extensions/agent-quality-engine.mjs`, `tests/orchestration.test.mjs`.
- [x] V20A · M · Sau: V20 · Nối AGY với bộ điều phối chung theo ma trận V03. Kiểm: lặp ca V20 trên AGY; chỉ dispatch tự động nếu đã chứng minh được quyền và ID. Nếu thiếu thì bàn giao CLI có ID và người nhận xác nhận, không phát sự kiện con giả; đổi phiên bản phải kiểm lại capability. File: `adapters/agy/hook.mjs`, `cli.mjs`, `tests/agy-routing.test.mjs`, `tests/coordination-fixture.mjs`.
- [x] V21 · M · Sau: V20A · Nối tùy chọn coding/fixbug/verify-pw, giữ alias và gate; chỉ Coding Agent sửa. Kiểm: bật/tắt, thiếu AQE, thiếu mykit; trên AGY kiểm skill và danh mục workflow, xung đột cài native, sync lặp không nhân đôi hook. Không mykit vẫn dùng được CLI. Nhánh AQE không ghi JSON thô hoặc giao sửa hai lần. File: `my-hasness/kits.json`, `my-hasness/runtime/workflows/{coding,fixbug,verify-pw}.md`, `tests/workflows.test.mjs`.
- [ ] Cổng P6: có thể chạy một ticket ở chế độ một agent và chế độ phân vai, đo công người/context/chi phí khi có; tự động hóa chỉ bật thử theo repo. Tắt trả đường cũ, không làm yếu guard.

## P7 — Thử nghiệm cải tiến và rollback

[Quy trình và kết quả pilot](pilot-results.md) · `npm run test:pilot`. Các mục local dùng demo và khóa tạm, không thay cổng P3 hay quyết định triển khai thật.

- [x] V22 · M · Sau: V20 · Gom lỗi đã phân xử theo nguyên nhân; ba retry cùng ticket không đủ, ba ticket chỉ mở điều tra, lỗi chưa xác nhận không tạo lesson đã duyệt. File: `core/proposal.mjs`, `core/pilot.mjs`, `cli.mjs`, `tests/proposal.test.mjs`.
- [x] V23 · M · Sau: V22 · Duyệt thử, đóng băng phiên bản và tập giữ lại trước replay. Chặn trùng tập học, thiếu mẫu, cohort lệch, 1 ngày so với 14 ngày, giảm coverage, tăng UNKNOWN hoặc lỗi nghiêm trọng. File: `core/comparison.mjs`, `core/rollout.mjs`, `tests/comparison.test.mjs`.
- [x] V24 · M · Sau: V21, V23 · Pilot giới hạn trên task mới, người duyệt quyết định giữ bản cũ, tiếp tục đo hoặc chấp thuận. Từ chối, hết hạn và rollback khôi phục context gốc, không tự sửa skill/rule. File: `core/context.mjs`, `core/store.mjs`, `core/orchestration.mjs`, `tests/rollout.test.mjs`, `tasks/pilot-results.md`.
- [ ] Cổng P7: V23 kiểm cùng ticket chạy ba host chỉ tính một ticket. Khác model, skill, công cụ, quyền hoặc điều kiện pilot thì không xếp hạng chéo. Công bố tử số, mẫu số, chi phí, công reviewer và phần chưa xác định. Chưa đủ dữ liệu không phải lý do hạ ngưỡng.

## P8 — Mở rộng sau khi có bằng chứng

- [x] V25 · M · Sau: V15 · Laravel: nhận diện dependency và convention; validation, ORM, service, transaction, PHPUnit/Pest. Chỉ lập lệnh cho tập con PHP thuần; không chạy framework hoặc fixture reset, seed, ghi DB. File: `profiles/laravel/detect.mjs`, `profiles/laravel/engineering.md`, `profiles/laravel/checks.mjs`, `tests/laravel.test.mjs`.
- [x] V26 · M · Sau: V25 · Kiểm tra tương thích profile và playbook theo framework. `npm run test:profiles`; không chọn Spring, NestJS, .NET hoặc profile ngoài phạm vi. File: `profiles/check.mjs`, `tests/profiles.test.mjs`, `skills/backend/references/profiles.md`.
- [x] V27 local · Gói private 0.2.0, `npm run test:install`: giải nén độc lập và cùng mykit, kiểm adapter, dữ liệu P1 và khôi phục cây đã lưu. Không thay kiểm chứng bản cũ, quyền và phiên host thực tế.
- [ ] V27 · M · Sau: V24, V26 · Đóng gói bản mở rộng và hướng dẫn opt-in, nâng cấp, chẩn đoán, rollback. Kiểm: cài sạch, nâng từ bản quan sát, tắt từng tính năng và rollback trên AGY, Claude Code và OMP có/không mykit. Kiểm version manifest đồng nhất, không mất lịch sử, không đổi quyền, không xóa plugin do người dùng cài. File: `README.md`, `package.json`, `plugin.json`, `.claude-plugin/plugin.json`, `tests/install.test.mjs`.
- [ ] Cổng P8: phát hành đúng ma trận đã kiểm chứng. Chỉ đề xuất tách plugin khi có nhu cầu dùng hoặc phát hành độc lập.

## Đối chiếu backlog V1 → V2

Không đánh dấu hoàn thành các task V1. Mã mới thay thế theo trách nhiệm, không phải hai backlog chạy song song.

| V1 | V2 | Điều chỉnh |
|---|---|---|
| T01, T02 | V01–V03 | Kiểm cài độc lập ngay đầu |
| T03, T04, T05 | V04–V06, V12, V14 | Tách quan sát khỏi thực thi và verdict |
| T06, T07, T08 | V02–V03, V06 | CLI trước, so capability thật |
| T09 | V10–V12 | Phiên bản expected và chống tự duyệt |
| T10, T11 | V13–V15 | Tách module, HTTP, concurrency |
| T12, T13, T14 | V16–V18 | Lọc tại nguồn, giữ retry |
| T15, T16, T17 | V19–V21 | Một agent mặc định, mykit tùy chọn |
| T18, T19 | V07–V09 | Đo trước can thiệp |
| T20 | V22–V24 | Duyệt thử, đối chứng và rollback |
| T21, T22, T23 | V25–V27, V02–V03 | Mở rộng sau, cài tối thiểu trước |
