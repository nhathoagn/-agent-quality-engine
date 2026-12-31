# P6 — Điều phối demo theo phạm vi

Từ worktree đã duyệt, dùng Node CLI của AQE. Không cần mykit. Không tự gọi host, mua quota, gửi prompt, chạy lệnh từ ticket, cấp quyền hệ điều hành hay thay guard. [Ma trận host](host-matrix.md) chưa xác nhận dispatch và ID phiên con trên AGY, Claude Code hoặc OMP. Chọn `native` khi đăng ký không làm thay đổi điều này. Không giả lập phiên con. Nếu host, phiên bản, quyền hoặc cách cài thay đổi, hủy run, kiểm lại và đăng ký mới.

## Đường chạy

Dùng `register` theo [baseline](baseline.md), dataset `demo`, hồ sơ đúng với repo. Đăng ký oracle trước khi sửa nếu cần P3. `route` chỉ xem kế hoạch; `coordinate` ghi checkpoint. `resume` đọc trạng thái, không tự phát lại thao tác. Ví dụ PowerShell, `$aqe` là đường dẫn tuyệt đối tới `cli.mjs` đáng tin cậy, `$run` là kết quả register mới cho Go:

```powershell
$plan = @{files=@('internal/api/handler.go'); roles=@('qa'); maxReworks=1}
$plan | ConvertTo-Json -Compress | node $aqe route $run.token
function Step($request) {
  $reply = $request | ConvertTo-Json -Compress | node $aqe coordinate $run.token
  if ($LASTEXITCODE -ne 0) { throw 'Dừng và đọc lại checkpoint' }
  $reply | ConvertFrom-Json
}
$s = Step ($plan + @{action='init'})
$s = Step @{action='offer';revision=$s.revision;role='coding';recipient='dev01'}
$s = node $aqe resume $run.token | ConvertFrom-Json
```

Bàn giao qua kênh đã xác nhận cho người nhận. Gửi ID, phạm vi gốc đã duyệt và yêu cầu có nguồn; không gửi secret, prompt thô hay transcript. Trong phiên người nhận, nạp lại hàm Step, `$aqe`, `$run.token` và `resume`. Người nhận tự xác nhận:

```powershell
$who = @{recipient='dev01';handoffId=$s.active.handoffId}
$s = Step ($who + @{action='ack';revision=$s.revision})
$env:AQE_RUN = $s.activeToken
$env:AQE_HANDOFF = $s.active.handoffId
```

Khởi động host đã được phép **sau** khi đặt biến phiên. Adapter chỉ liên kết quan sát với lượt đã ack, cùng host và đúng attempt. Nếu host không nạp hook, dùng thủ công và ghi thiếu dữ liệu, không tạo event thay thế. Dùng `qa-begin` và `qa-capture` với activeToken theo [P3](../skills/qa/references/case-design.md) nếu cần. Không dùng lệnh `attempt` riêng trên run đã điều phối. Sau khi hoàn thành, `$outcome` là quan sát và `$digest` là SHA-256 hex chữ thường của bằng chứng đã lọc, không phải của timestamp hay ID lần chạy:

```powershell
$s = Step ($who + @{action='result';revision=$s.revision;outcome=$outcome;evidence=$digest})
Remove-Item Env:AQE_HANDOFF, Env:AQE_RUN
```

- Không truyền `roles` để chạy solo. Thêm `qa` khi cần đối chiếu độc lập, `backend` cho Go hoặc Laravel và `browser` cho UI khi có lý do. `wording:true` chỉ sửa chữ, không mở vai trò chuyên biệt. `plan.context` chỉ là tài liệu bổ sung, không loại rule bắt buộc. Dùng [profile](../skills/backend/references/profiles.md) trên file có thật trước khi giao việc; thiếu bằng chứng framework không cấp vai trò tương ứng.
- `files` là file tương đối từ Git root (ngoài Git: thư mục hiện tại), không phải glob. Kế hoạch lưu mã băm, không lưu đường dẫn gốc. Mỗi run chỉ một lượt đang hoạt động; toàn worktree trong cùng kho AQE chỉ một lượt `coding` được giữ quyền writer. Các vai trò khác chỉ đọc. Đây là khóa cấp việc trong AQE, không chặn ứng dụng khác ghi lên đĩa; host phải có guard riêng. Không dùng cùng ID cho writer và reviewer. `ack` xác nhận quy trình, không phải xác thực danh tính bằng chữ ký.
- `revision` bắt buộc sau init. Dùng `resume` khi gặp lỗi, không lặp offer đã có. Lặp offer → ack → result cho từng vai trò còn lại với ID người nhận riêng. `PASS` chỉ là kết quả tự khai. Khi tất cả đạt ở vòng hiện tại: `$s = Step @{action='finish';revision=$s.revision}`. Lệnh đóng run; nếu cần, dùng `qa-review` trên activeToken cuối. Gửi feedback theo P2 sau khi dừng.
- `FAIL` có bằng chứng mới và `reason=needs-rework`: `$s = Step @{action='rework';revision=$s.revision}` tạo attempt mới, giao lại theo kế hoạch. Tối đa hai vòng sửa. `repeated-evidence`, `budget`, `needs-review` (UNKNOWN/BLOCKED) dừng để người phụ trách phân xử, không cấp việc mới. `$s = Step @{action='cancel';revision=$s.revision}` hủy, không chấp nhận kết quả đến muộn. Dừng tiến trình host thủ công; hủy AQE không giết phiên bên ngoài.
- Checkpoint dùng kho và thời hạn P1. Nếu tiến trình bị kill trong lúc giữ `coord.lock`, không tự phá khóa. Chỉ quản trị viên xác nhận không còn writer và kiểm tra checkpoint trước khi gỡ thư mục khóa rỗng trong thư mục worktree của kho AQE. Không xóa lịch sử.

## Opt-in và tắt

CLI trực tiếp chỉ hoạt động với demo do người dùng khởi tạo. Nếu có `.aqe.json` tại root, cần `{"enabled":true,"maxReworks":1}`; chọn 0, 1 hoặc 2, không vượt mức thấp hơn đã khóa khi init. `enabled:false` chặn cấp việc, vẫn cho đọc và hủy. mykit cần cả cấu hình repo và kit local `agent-quality-engine` bật trong `my-hasness/kits.json`. Tắt kit hoặc bỏ opt-in để trở về workflow gốc; hủy lượt đang làm trước khi chuyển. Nếu đã bật mà thiếu CLI hoặc thiếu điều kiện an toàn, dừng thay vì chạy nhánh ghi thô.

`npm run test:coordination` kiểm CLI, payload thử ba adapter và manager sync trong thư mục tạm. So cùng ticket giữa solo và split qua `baseline demo`, không gộp chi phí giữa hai chế độ, không coi một lần chạy là kết luận cải tiến.
