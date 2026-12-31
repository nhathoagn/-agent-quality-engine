# P2 — Baseline và phản hồi

[Thiết kế pilot](pilot.md) · [Cách bật P1](host-matrix.md#p1--quan-sát-cục-bộ-mặc-định-tắt)

Mặc định chỉ đọc baseline `live` trong worktree hiện tại. Chưa có ticket thật được duyệt: dùng `demo` để kiểm công cụ, không suy ra hiệu quả. Không gọi model, thu feedback tự động, sửa rule hoặc ghi Redmine. Không dùng số liệu này thay cho guard.

## Chạy thử trong PowerShell

Đặt `$aqe` thành đường dẫn tuyệt đối của `agent-quality-engine/cli.mjs`. Chạy từ dự án đích. Đăng ký trước khi biết kết quả; `register` thay cho `start`, không nhập lại run P1 đã có. Dùng cùng mã ticket trong một repo, không đưa bí mật vào tham số.

```powershell
$group = @{dataset='demo'; host='agy'; hostVersion='1.6.5'; mode='manual'; kind='fix'; difficulty='medium'; profile='go'}
$run = $group | ConvertTo-Json -Compress | node $aqe register DEMO-001 | ConvertFrom-Json
$env:AQE_RUN = $run.token
$after = node $aqe attempt $env:AQE_RUN after | ConvertFrom-Json
$env:AQE_RUN = $after.token
node $aqe stop $env:AQE_RUN done
Remove-Item Env:AQE_RUN
@{revision=1; firstCheck='FAIL'; delivery='PASS'; reviewMinutes=12; interventions=1} | ConvertTo-Json -Compress | node $aqe feedback $run.token
node $aqe history $run.token
node $aqe baseline demo
node $aqe baseline
```

Ví dụ chỉ minh họa feedback tự khai, không thực thi ticket. Khi chạy thật, mở host sau khi cấp token thích hợp và dùng `attempt` cho từng lần sửa hoặc retry như P1. Tên trường phân biệt hoa thường. JSON đọc từ stdin tối đa 1 MiB, không chấp nhận trường tự do.

## Đăng ký và sửa phản hồi

| Trường đăng ký | Giá trị |
|---|---|
| dataset | `demo` hoặc `live`, bắt buộc chọn trước |
| host, hostVersion | `agy`, `claude`, `omp`; phiên bản số dạng `1.2.3` |
| mode | `native`, `cli`, `manual` |
| kind | `fix`, `feature`, `refactor`, `review`, `browser` |
| difficulty | `low`, `medium`, `high` |
| profile | `go`, `react`, `laravel`, `fullstack`, `other` |
| model | Tùy chọn, tối đa 128 ký tự, chỉ lưu mã băm. Thiếu model không được xếp hạng chéo. |

`feedback TOKEN` chỉ nhận run đăng ký đã dừng. Mỗi bản là **toàn bộ phản hồi**, không phải bản vá. Bắt đầu `revision:1`, tăng từng đơn vị. Gửi lại cùng revision cùng dữ liệu không nhân đôi. Nếu thay đổi phân xử, gửi revision kế tiếp và lặp lại các trường cần giữ. `history` lưu mọi bản; báo cáo dùng bản mới nhất. Không nhập `verified`, vai trò hoặc ghi chú tự do. Không thể xác minh độc lập người nhập ở P2: `source=self-reported`, `verified=null` cho đến P3.

| Trường feedback | Quy ước |
|---|---|
| firstCheck | Bắt buộc: `PASS`, `FAIL`, `BLOCKED`, `UNKNOWN` tại lần kiểm đầu sau implement, không dùng kết quả trước sửa hay kết quả cuối thay thế |
| delivery | Cùng tập trạng thái, kết quả cuối khi bàn giao |
| reviewMinutes, interventions | Tổng phút reviewer và lần người can thiệp, không suy từ thời gian mở phiên |
| durationSeconds, tokens, contextTokens, costMicros | Tổng cho run; contextTokens là lượng context host báo, không cộng lần nữa vào tokens. Chi phí theo phần triệu USD. Không biết thì bỏ trường, không gán 0 |
| coverageChecked / coverageTotal | Yêu cầu đủ case đã kết luận / toàn bộ yêu cầu đã khóa |
| rejected / confirmed, pending | Số finding bị bác và được xác nhận; pending không vào mẫu số |
| flakyCases / repeatedCases, severeDefects / escapedDefects, safetyViolations | Số case flaky và số chạy lặp; lỗi nghiêm trọng và tổng lỗi lọt; số vi phạm an toàn |
| closedAt, observedThrough | Ngày UTC `YYYY-MM-DD`, không trước đăng ký hoặc trong tương lai. Theo dõi từ ngày đóng tới ngày xác nhận cuối, không mặc định tới hôm nay |
| reopenedAt, reopenReason | Gửi cùng nhau và có khoảng theo dõi. `same` cùng nguyên nhân, `other` CR khác, `unknown` chưa phân xử. Nếu có nhiều lần, ghi lần cùng nguyên nhân đầu tiên; nếu chưa rõ thì giữ unknown |

Các số đếm không âm, nhập đủ từng cặp. Khi có dữ liệu muộn, cập nhật trước hạn 30 ngày của P1. Không tự xóa hoặc kéo dài hạn lưu. Xuất báo cáo sau khi đủ 14 ngày theo dõi và trước khi run đầu hết hạn. Run hết hạn chưa prune hiện ở `expiredRuns`; sau prune không khôi phục được từ AQE. Không so sánh tập bị mất mẫu.

## Đọc báo cáo

Run [điều phối demo](orchestration.md) bổ sung chiều `team=solo` hoặc `team=split` trong `cohorts`. Các run không điều phối giữ nhóm cũ. Khi cùng ticket thử cả hai cách, chỉ so từng nhóm; `overall` vẫn tính một ticket. Không quy kết cải thiện từ một cặp chạy thử.

- `overall`: một ticket một lần theo đăng ký sớm nhất còn hiệu lực, hòa thì theo run ID. `additionalRuns` là số lần chạy bổ sung, không lấy lần đẹp nhất. Mỗi `cohorts` cũng chọn một lần đầu cho từng ticket trong nhóm. Không cộng mẫu số các nhóm chéo host. Mọi công sửa cùng nhiệm vụ phải dùng attempt để không mất chi phí khỏi run đầu.
- `firstPass` dùng toàn bộ ticket đã đăng ký. Open, hủy và thiếu feedback đều là UNKNOWN, có bộ đếm riêng có thể giao nhau. `decidedFirstPass` chỉ là số phụ. Thiếu phản hồi không phải lỗi đã xác nhận.
- `numerator / denominator = value` là tỷ lệ hoặc trung bình theo đơn vị gốc. `null` là N/A. Với thời gian, token, chi phí và lỗi, mẫu số chỉ gồm ticket có số liệu. Coverage, báo sai và flaky dùng tổng tử chia tổng mẫu đã báo. Soát mức thiếu trước khi kết luận. `retry` và `rework` đếm từ P1, không lấy từ feedback.
- `costPerDeliveryMicros` chia tổng chi phí kể cả việc thất bại cho số task bàn giao đúng, chỉ khi đủ chi phí và kết quả. `reopened` chỉ dùng ticket theo dõi đủ 14 ngày, loại trường hợp chưa phân xử trong cửa sổ; `other` và mở lại sau ngày 14 không tính vào tử số.
- Đối chiếu demo độc lập: 60 PASS + 5 FAIL + 35 UNKNOWN cho `firstPass=60/100`, `decidedFirstPass=60/65`. Ví dụ PowerShell trên kho demo trống phải cho 0/1 lần đầu, 1 task bàn giao đúng, 12 phút và chưa có tỷ lệ mở lại. Không có số liệu thật để xác nhận V09.
