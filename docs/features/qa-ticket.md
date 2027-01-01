# [FEAT] Phê duyệt QA độc lập và báo cáo theo ticket

## TL;DR
Một người có thể tự kiểm bằng Solo mà không cần registry. Chỉ hai danh tính độc lập mới có thể xác nhận hồ sơ bằng chữ ký ngoại tuyến.

## 1. Bối cảnh & Mục tiêu
- **Vấn đề hiện tại:** Một lệnh chạy thành công không xác nhận nghiệp vụ; phản hồi tự khai không chứng minh có QA độc lập.
- **Mục tiêu:** Kiểm tra được danh tính, hồ sơ, bằng chứng hiện hành và lý do chưa thể kết luận.
- **Success metric:** Hai chữ ký đúng xác nhận được cả kết quả FAIL. Đổi run, người, bằng chứng hay workspace không được kế thừa kết luận.

## 2. Phạm vi
| In Scope (Làm) | Out of Scope (Không làm) |
|---|---|
| Tạo và xác nhận nháp từ ticket, so sánh kết quả, kiểm registry, tính nội dung ký, lưu và kiểm lại hai chữ ký, xuất Markdown/JSON | Tự phân xử yêu cầu mâu thuẫn, cấp tài khoản, lưu khóa riêng, tự ký, đăng lên tracker, cập nhật baseline, cấp quyền commit |

## 3. User Story & Flow
- **Ai:** Người thực hiện và QA độc lập.
- **Muốn:** Xác nhận cùng một lượt kiểm thử và chia sẻ kết quả đã lọc.
- **Để:** Phân biệt sai nghiệp vụ với thiếu bằng chứng hoặc thiếu chữ ký.

**Flow chính:**
1. Quản trị viên cấp hai danh tính riêng biệt. Kiểm tra `qa-check ACTOR REVIEWER` trên máy xác minh và máy ký.
2. Sau `stop TOKEN done`, đưa JSON hai ID vào `qa-review TOKEN` lấy bản nháp của attempt cuối.
3. Mỗi người đối chiếu độc lập nguồn expected, receipt, lịch sử và kết quả gốc. Dùng `qa-message ACTOR REVIEWER < draft.json` trên máy tin cậy. Ký đúng byte trả về, không thêm newline.
4. Gửi lại hai ID cùng `actorSignature` và `reviewerSignature` Base64 qua stdin cho `qa-review TOKEN`. Kiểm lại bằng `qa-status TOKEN`.
5. Dùng `qa-report TOKEN [md|json] [TICKET]` xuất ra ngoài worktree. Bước này không bắt buộc đã ký. Xem [hướng dẫn CLI](../../skills/qa/references/case-design.md).

## 4. Specs Chi Tiết
- **UI/UX:** CLI mặc định Markdown, tùy chọn JSON. Lỗi tham số, sai worktree, token cũ hoặc ticket sai trả mã khác 0. `READY` không phải duyệt. Xem `verified` và `verdict`, không suy từ exit code.
- **Logic:** `qa-message` kiểm lại digest và kết quả từ dossier. `qa-review` chỉ lưu một lần khi hai chữ ký Ed25519 hợp lệ, bằng chứng còn mới và observed là PASS hoặc FAIL. `qa-status` yêu cầu đã có bản duyệt. Báo cáo đọc lại cùng quy tắc nhưng chấp nhận thiếu chữ ký. `STALE_EVIDENCE` không tính coverage hiện tại. Lịch sử thể hiện kết quả tại thời điểm chạy.
- **Data:** TOKEN → báo cáo gồm mã băm hoặc ticket công khai đã đối chiếu, dataset, host, profile, oracle, attempt, case, assertion, đối chứng, provenance, coverage, phê duyệt và phản hồi tự khai tách riêng. Không xuất dossier, token, lệnh, chữ ký hay giá trị actual.
- **Phân quyền:** Registry máy do quản trị viên kiểm soát. Vai trò actor/reviewer và khóa khác nhau. Nếu có `personId`, cả hai phải có và khác nhau. `disabled: true` vô hiệu hóa danh tính khi kiểm lại.

### Tự kiểm Solo

1. Người làm một mình khóa nguồn và expected qua `register` hoặc `qa-confirm` trước khi chạy. Không tạo reviewer giả. Xem [quy trình thu bằng chứng](../../skills/qa/references/case-design.md).
2. Sau `qa-capture` và `stop TOKEN done`, chạy `node "$AQE" qa-solo "$TOKEN" md "$TICKET"` trong worktree gốc. Thay `md` bằng `json` cho máy đọc. Dùng `mykit aqe` thay `node "$AQE"` khi kit và dự án cùng bật.
3. Đọc `solo.result` từ `observed`, không dùng `business` hoặc phản hồi tự khai. `failed` liệt kê case lỗi, `unresolved` liệt kê yêu cầu bị chặn hoặc case chưa đủ bằng chứng. `solo.action` chỉ đề xuất bước tiếp theo, không thực thi.

| Trạng thái | Hành động |
|---|---|
| PASS | COMPLETE — đã tự kiểm đủ yêu cầu đăng ký |
| FAIL | FIX — sửa lỗi rồi kiểm tra lại |
| UNKNOWN | COLLECT — thiếu bằng chứng hoặc mâu thuẫn |
| BLOCKED | UNBLOCK — giải quyết điều kiện bị chặn |
| STALE_EVIDENCE | RERUN — ưu tiên chạy lại, không dùng kết quả lịch sử |

`qa-solo` không đăng ký run mới, không ghi feedback, không thay `mode` của host hay `team` điều phối. Báo cáo giữ nguyên trạng thái chữ ký hiện có. Với run chưa ký, tự kiểm PASS hoặc FAIL vẫn có `verified:false` và `verdict:BLOCKED`. Exit 0 chỉ xác nhận đã xuất báo cáo.

### Tạo case từ ticket và xác nhận trước khi đăng ký (FIX-19)

Lưu JSON đầu vào ngoài worktree ở thư mục riêng. Chỉ dùng nội dung đã loại bí mật và dữ liệu cá nhân. Ví dụ minh họa cho dự án có lệnh kiểm tra đã được phép:

```json
{
  "ticket": "FILTER-1",
  "description": "## Tiêu chí nghiệm thu\n- {} => {\"rows\":[\"A\",\"B\"]}\n- {\"status\":0} => {\"rows\":[\"A\"]}\n- {\"status\":\"abc\"} => {\"status\":400}",
  "source": "CR-FILTER-1:v3",
  "version": 1,
  "environment": "local",
  "group": {"dataset":"demo","host":"omp","hostVersion":"19.9.1","kind":"fix","mode":"cli","difficulty":"medium","profile":"go"},
  "check": "filter",
  "command": "node --test filter.test.mjs"
}
```

1. Chạy `node "$AQE" qa-draft < ticket.json > draft.json`. Lệnh không tạo run, không gọi model và không chạy mã trong ticket. Bản nháp chứa văn bản, input, expected và lệnh thô. Không đăng bản nháp lên tracker.
2. Đối chiếu từng `evidence.line` với yêu cầu độc lập. `NEEDS_INPUT` liệt kê `gaps` và không cấp mã xác nhận. Bổ sung trường còn thiếu vào **ticket.json**, ví dụ `"answers":{"F01":{"expected":{"status":400}}}`. `supplied` ghi tên trường do người dùng điền. Đặt `conflict:true` khi các nguồn trái nhau. Chỉ người có thẩm quyền được giải quyết mâu thuẫn.
3. Chạy lại `qa-draft`. Khi hiện `AWAITING_CONFIRMATION`, kiểm tra phiên bản nguồn, phạm vi, toàn bộ case và lệnh. Người xác nhận chọn đúng `reviewHash` đã xem. Không tự nối đầu ra của bước tạo nháp vào bước xác nhận.
4. Chạy `node "$AQE" qa-confirm FILTER-1 "$REVIEW_HASH" < ticket.json` từ dự án đích. Lệnh kiểm lại ticket và hash, rồi đăng ký run và khóa oracle như `register`. Không đăng ký lần hai. Tiếp tục `attempt ... after`. Mã xác nhận không chứng minh danh tính, không thay thế chữ ký QA và không phải quyền chạy lệnh.

**Định dạng:** Tối đa 65.536 ký tự mô tả, 100 case. Nhận `Input`/`Đầu vào`, `Steps to Reproduce`, `Expected`/`Mong đợi`, `Given`–`When`–`Then` từng dòng và từng dòng `input => expected` dưới `Acceptance Criteria` hoặc `Tiêu chí nghiệm thu`. Dùng JSON để giữ kiểu dữ liệu. Expected dạng câu thành trường `text`, giá trị JSON không phải object thành `value`. Không dùng `Actual` thay cho `Expected`. Cú pháp JavaScript không phải JSON cần người đọc chuyển đổi. Mỗi case thành một yêu cầu riêng. Nếu thay đổi expected sau khi đăng ký, tăng version và tạo run mới.

**Giới hạn:** Bộ tách theo nhãn không hiểu mọi mô tả tự do, không kiểm chứng tính đúng của nguồn và không bảo đảm đủ các biên chưa nêu. Người duyệt phải rà lại các case bị thiếu. `register` cho oracle soạn thủ công vẫn hoạt động độc lập.

### So sánh quan sát trước và sau (FIX-17)

Dùng `qa-report` xuất hai bản JSON với cùng mã ticket công khai đã kiểm tra. Báo cáo cũ chưa có `contract` và `inputHash` cần xuất lại từ attempt gốc. Hai trường này là hash của nguồn yêu cầu và expected, và của input đã khóa. Hash không giữ bí mật cho dữ liệu dễ đoán.

```sh
jq -n --slurpfile a before.json --slurpfile b after.json \
  --slurpfile x before-plan.json --slurpfile y after-plan.json \
  '{before:$a[0],after:$b[0],beforePlan:$x[0],afterPlan:$y[0]}' > pair.json
node "$AQE" qa-compare md < pair.json
node "$AQE" qa-compare json < pair.json
```

- Thứ tự do người chạy chỉ định. JSON đầu vào tối đa 1 MiB. Hai bên phải khớp ticket, dataset, môi trường, host và phiên bản, mode, profile, loại việc và phiên bản oracle.
- Có thể bỏ cả hai plan để so hash input nguyên bản. Nếu cung cấp cả hai, AQE kiểm hash từng plan với báo cáo, sau đó so theo case, bỏ origin loopback và danh sách tài nguyên riêng của build. Giữ nguyên scope, selector, đường dẫn, query, expected và cấu hình của case. Dùng cùng ID bản ghi thử ở hai build.
- `improved`: FAIL → PASS. `regressed`: PASS → FAIL. `unchanged` gồm cả hai lần FAIL. `added` và `missing` chỉ có ở một bên. `changed` là thay đổi yêu cầu, input hoặc expected. `unknown` khi thiếu bằng chứng, assertion chưa đủ, retry mâu thuẫn hoặc bằng chứng đã cũ.
- Chỉ so quan sát tại thời điểm xuất báo cáo. Không xác thực lại chữ ký, không kiểm tra receipt hiện tại, không dùng để duyệt hay cộng vào baseline. Không chia sẻ file ghép có plan thô.

## 5. Cách Triển Khai
- **Solo:** `cli.mjs` chuyển `qa-solo` sang `core/ticket-report.mjs:ticketReport` với tùy chọn `solo`. `selfCheck` diễn giải kết quả từ `review`, `markdown` hiển thị hướng xử lý. Không có đường ký mới.
- **Kiến trúc:** Runtime owner `core/qa.mjs:review`, quyết định extend. `cli.mjs` gọi `core/approval.mjs:checkReviewers`, `core/qa.mjs:signingMessage` và `core/ticket-report.mjs:ticketReport`. Tái sử dụng `evaluate` và `execution`; không dùng báo cáo baseline để suy verdict.
- **Component ảnh hưởng:** `core/ticket-draft.mjs` tách case và kiểm mã xác nhận trước `core/store.mjs:start`; `core/ticket-comparison.mjs` so báo cáo, `skills/browser/collection.mjs` tạo khóa kịch bản. Kiểm thử: `tests/oracle.test.mjs`, `tests/approval.test.mjs`, `tests/approval-host.test.mjs`, `tests/verdict.test.mjs`. Quy trình: `skills/qa/references/case-design.md`.
- **Phụ thuộc:** Git, evidence-guard và registry quản trị. Test cô lập chạy riêng `node --test tests/approval-host.test.mjs`, cần Docker có sẵn image `node:24-bookworm` và repo `evidence-guard` bên cạnh AQE.

## 6. Trường hợp đặc biệt & Rủi ro
- Thiếu registry hoặc cùng người/khóa không được duyệt. Hai khóa khác nhau không tự chứng minh hai người khác nhau; tổ chức phải kiểm soát cấp phát và thu hồi.
- Bản nháp tối đa 1 MiB cho `qa-message`. Không ký khi không kiểm tra được dữ liệu gốc. Không coi Markdown/JSON là tài liệu đã ký. Chỉ dùng định danh không nhạy cảm cho môi trường, case và assertion.
- `SOURCE_MISMATCH` có thể đi cùng business FAIL và verdict UNKNOWN. Dữ liệu demo không đại diện cho live.

## 7. Checklist Done
- [x] Kiểm tra hai chữ ký thử, sai người, sửa hồ sơ, replay qua host khác, đổi receipt và workspace.
- [x] Kiểm tra báo cáo có và không có chữ ký, sai mã ticket, phản hồi tự khai và lọc payload.
- [x] Đọc lại bằng chứng demo Grafana #116440, hai case FE_REQUEST, không cấp verdict chính thức.
- [x] So sánh hai chiều Mailpit #450 và #238 với dữ liệu demo. Chặn plan không khớp báo cáo.
- [x] Tách bước và expected từ Mailpit #546, giữ khoảng trắng của #238, yêu cầu bổ sung khi thiếu dữ liệu. Kiểm tra xác nhận trên fixture cô lập.
- [x] Solo từ chối sai ticket và attempt cũ; không lấy feedback PASS thay lỗi; yêu cầu chạy lại khi workspace thay đổi.
- [x] Đọc lại hai hồ sơ demo Memos #4549: FAIL/FIX và PASS/COMPLETE, không thay đổi trạng thái chữ ký hoặc kết luận chính thức.
- [ ] Xác minh trên registry tổ chức với hai người thật.

## 8. Câu hỏi mở
- [ ] Ai chịu trách nhiệm quản lý danh tính, thu hồi khóa và phê duyệt trên từng host thật?
