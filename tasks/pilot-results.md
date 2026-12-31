# P7 — Quy trình thử nghiệm có phê duyệt

**Kết quả thực tế: N/A.** Chưa có tập ticket thật, registry reviewer được kiểm chứng trên host hoặc pilot sản phẩm. Không công bố cải thiện. Chỉ dùng `dataset=demo`; không thay đổi mặc định sản phẩm, skill, rule, guard, model hay quyền. Thử nghiệm duy nhất là bổ sung một tài liệu có sẵn vào context P6. Cần phê duyệt riêng trước khi triển khai ngoài demo.

## Dữ liệu và xác nhận

Từ worktree đích, dùng đường dẫn tuyệt đối `$aqe` đến CLI. Mỗi lệnh nhận một JSON stdin, tối đa 1 MiB. Không đưa khóa riêng, ticket text, URL, dữ liệu khách hàng hoặc logs vào hồ sơ.

```powershell
function Pilot($request) {
  $reply = $request | ConvertTo-Json -Depth 24 -Compress | node $aqe pilot
  if ($LASTEXITCODE -ne 0) { throw 'AQE pilot blocked' }
  $reply | ConvertFrom-Json
}
Pilot @{action='status'}
$ids = Pilot @{action='ids';tickets=@('DEMO-001','DEMO-002');model='demo-model-v1'}
```

`ids` không đăng ký run. Mã ticket, repo và model dùng chung cách băm với [P2](baseline.md). Mã phiên bản, nguyên nhân và điều kiện bắt đầu bằng chữ hoặc số ASCII; dùng tối đa 64 ký tự chữ số, chấm, gạch ngang, gạch dưới. Dùng ID có phiên bản, không dùng nhãn như latest.

1. Ngay sau một `FAIL` được xác nhận bằng [P3](../skills/qa/references/case-design.md), gửi `action=adjudicate`, `token` attempt cuối, `cause` và `proof={actor,reviewer}`. Không nhận kết quả tự khai. Xem `decision` và `message`. Hai người kiểm chứng nguyên nhân độc lập và ký `decision` như record P3. Gửi lại cùng request, bổ sung hai chữ ký vào proof. Giữ `{decision,proof}` đã ký ngoài worktree. Không coi kết quả `verified` do người gửi nhập là bằng chứng.
2. `action=investigate`, `records` là mảng `{decision,proof}`, `cause` và `profile`. Chỉ tính FAIL đã ký đúng repo/profile/demo/nguyên nhân. Ba ticket khác nhau chỉ trả `investigate`, không tự sinh rule. Người duyệt kiểm lịch sử và mọi phân xử đính chính trước khi chọn đề xuất.
3. Cho mọi quyết định bên dưới, gửi `proof={actor,reviewer}` để nhận bản dự thảo `record`, `message`, `applied=false`. Hai người xem lại bản gốc, điều kiện đối chứng và nguồn chi phí, tái tính rồi ký **record** theo P3. Gửi lại request ban đầu trong một giờ, thêm `at` bằng `record.at` và `proof.actorSignature`, `proof.reviewerSignature` Base64. Không gửi khóa riêng. Phải kiểm cả `verified` và `applied`. Hồ sơ thay đổi thì ký lại. Reviewer phải giữ cùng danh tính trong vòng đời một đề xuất.

## Từ tập giữ lại đến task mới

- `action=freeze`: gửi `records`, `cause`, `version`, `topic` (`qa`, `go-http`, `go-data`, `go-concurrency`), `scope`, `exceptions` (mảng taskId loại trừ), `expiresAt` (UTC mili giây), `groups={control:[…],candidate:[…]}`. Mỗi nhóm từ 30–500 ID khác nhau, số lượng bằng nhau, không trùng tập học, ngoại lệ hoặc ticket đã đăng ký. Dùng `ids` trước khi `register`. Chữ ký khóa nguồn, phạm vi, danh sách, phiên bản, hash nội dung playbook và phương án khôi phục. Mỗi repo một thí nghiệm đang hoạt động.
- `scope` gồm đúng `host,hostVersion,mode,profile,kind,difficulty,modelId,dataset,skills,tools,permissions,revision,input,environment`. Sáu trường cuối là mã bộ skill/rule nền, công cụ, quyền, revision xuất phát, bộ input và môi trường đã duyệt. Khai chúng trong object `conditions` ở `register`, các trường còn lại theo P2 (truyền `model`, không truyền `modelId`). Đây là điều kiện được người vận hành khai báo; chữ ký không tự đo môi trường.
- Chạy [P6](orchestration.md) sau khi khóa, tách hai worktree cùng Git repo. Xem `plan.pilot` khi init. Control dùng nguyên context; candidate nhận thêm đúng một tài liệu. Nếu tài liệu đã được chọn sẵn, chỉ sửa chữ hoặc lệch profile, không tính lần đó như đã thử. Không nhập kết quả thay thế bằng CLI pilot. Dùng feedback P2 từng run, kể cả FAIL/UNKNOWN. Cần `firstCheck,delivery,reviewMinutes,costMicros,coverageChecked,coverageTotal,escapedDefects,severeDefects,safetyViolations,pending,closedAt,observedThrough`. Ghi ngày mở lại và nguyên nhân nếu có. Theo dõi đủ 14 ngày trước khi run hết hạn 30 ngày; xử lý mỗi đợt trước prune.
- `action=compare`: trả `control`, `candidate`, `eligible`, `reasons` và mã băm evidence. Mẫu số firstPass gồm cả ticket chưa rõ; chỉ lấy lần đầu mỗi ticket. Không xếp hạng chéo host. [Ngưỡng đã khóa](pilot.md#v09--thiết-kế-trước-can-thiệp) áp dụng riêng ở mỗi đợt. UNKNOWN và BLOCKED không được tăng riêng lẻ. Thiếu dữ liệu hoặc lệch scope thì không được tiến bước. Báo cáo đủ ngưỡng vẫn chưa phải quyết định.
- `action=pilot` kèm `groups` hoàn toàn mới, không trùng tập replay. Chỉ mở sau so sánh replay đạt và ký riêng. `continue` giữ nguyên nhóm, hạn dùng và phiên bản để đo tiếp. `accept` cần báo cáo pilot đạt và lần ký riêng nữa; chỉ áp dụng cho ticket demo mới đúng scope có `conditions`, ngoài mọi tập cũ và ngoại lệ, đến hạn đã chốt. Không tự đổi mặc định live.
- `reject` hoặc `rollback` là quyết định có chữ ký, trả context gốc khi `route` hoặc `resume`. Hết hạn, mất tin cậy, tài liệu thay đổi hoặc phát hiện vi phạm an toàn thì không áp dụng bổ sung. Khi cần dừng ngay, ngừng chạy host, hủy lượt P6, tắt cấp việc bằng `.aqe.json` theo P6. Không thể thu hồi tài liệu một phiên đã đọc; bắt đầu lại phiên sạch.

Nhật ký quyết định nằm ngoài worktree tại `~/.aqe/runs/<repo>/pilot-<n>.json`, nối theo hash quyết định trước, không bị xóa bởi prune run P1. Kho local không chống được người có quyền xóa cả đuôi nhật ký; giữ bản ký và head độc lập để kiểm trước khi tin quyết định. Không cài registry hoặc bật thử nghiệm khi chạy `npm run test:pilot`; kiểm bằng khóa tạm và dữ liệu tổng hợp.
