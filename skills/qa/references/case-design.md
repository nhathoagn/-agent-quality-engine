# QA độc lập — P3

## Khóa trước implement

Lấy CR đã duyệt, spec, AC, contract hoặc legacy đã xác nhận theo thẩm quyền dự án. Ghi mã nguồn kèm phiên bản. Nếu legacy trái CR chưa phân xử đặt conflict=true. Tách riêng không truyền, null, 0, sai kiểu, biên trên/dưới, quyền bị từ chối và chuyển trạng thái không hợp lệ. Kiểm cả dữ liệu, thứ tự và tác dụng phụ cần thiết, không chỉ status. Yêu cầu chưa có case giữ cases=[]; không xóa để tăng coverage.

Thêm trường oracle dưới đây vào JSON register của [P2](../../../tasks/baseline.md), dùng dataset demo khi chưa có pilot. Đây là ví dụ dữ liệu, không phải lệnh được phép chạy.

~~~json
{"version":1,"environment":"local","requirements":[{"id":"R1","source":"CR-001:v3","cases":[{"id":"F02","input":{"status":0},"expected":{"status":200,"rows":["A"]},"check":"filter","command":"node --test filter.test.mjs"}]}]}
~~~

ID requirement và case duy nhất trong từng loại. ID, môi trường, tên check và assertion dùng chữ/số ASCII, dấu chấm, gạch ngang hoặc dưới, bắt đầu bằng chữ/số, tối đa 64 ký tự. Chỉ dùng mã không nhạy cảm. Input khớp toàn bộ JSON; mỗi trường expected bằng đúng giá trị JSON cùng tên, có xét thứ tự mảng. Dùng số biểu diễn chính xác trong JS. AQE lưu hash SHA-256 cho nguồn, lệnh và giá trị, không phải mã hóa bí mật. Giữ bản gốc ngoài kho AQE để QA đối chiếu. Thay expected phải tăng version và đăng ký run mới.

## Thu theo attempt

1. Tạo attempt after. Chạy node cli.mjs qa-begin TOKEN trong Git worktree đích với token mới. Cần repo không có file untracked chưa ignore; không tự stage hoặc xóa file. Ghi revision trả về. Nếu không xác định được revision thì dừng.
2. Dùng đường kiểm đã được duyệt của repo qua evidence-guard, đúng tên check và command. AQE chỉ đọc receipt, không thực thi lệnh từ JSON. Xác minh riêng build thực sự được phục vụ trùng revision và nguồn case thực chạy; nếu không biết, bỏ result đó. Không lấy revision từ qa-begin làm bằng chứng build. Không nhập URL, token, nội dung thô hoặc dữ liệu cá nhân.
3. Truyền JSON stdin vào node cli.mjs qa-capture TOKEN. Mỗi attempt chỉ ghi một lần. Ví dụ cấu trúc:

~~~json
{"environment":"local","build":"revision-from-verified-build","results":[{"id":"F02","kind":"real","input":{"status":0},"actual":{"status":200,"rows":["A","B"]}}]}
~~~

4. Dùng kind real, mock, skip hoặc blocked theo thực tế. Không có receipt mới khớp command, workspace thay đổi, mock, skip, thiếu assertion hoặc input lệch không đủ để PASS. So trạng thái trước và sau không phát hiện sửa rồi hoàn tác giữa hai mốc. Không dùng để xác nhận file ignored hay dịch vụ ngoài nếu chưa có kiểm chứng riêng. Retry tạo attempt retry, sửa sản phẩm dùng rework. Hai kết quả xác định trái nhau trên cùng revision cho UNKNOWN. Chỉ review sau stop TOKEN done trên attempt cuối. Khi resume hoặc đổi host tạo run mới, không dùng lại token đã dừng.

## Phê duyệt ngoại tuyến

Quản trị viên quản lý C:\Program Files\AgentQualityEngine\reviewers.json trên Windows hoặc /etc/agent-quality-engine/reviewers.json trên Unix. Chạy AQE không nâng quyền; chỉ quản trị viên kiểm soát thư mục và file. Mỗi ID ổn định trỏ tới đối tượng có role là actor hoặc reviewer và key là PEM SPKI Ed25519 công khai. Không cấp nhiều danh tính cho một người. Khóa riêng thuộc hai người khác nhau ở ngoài quyền đọc của agent. Không có registry hợp lệ thì chỉ quan sát.

- Trên macOS dùng `/private/etc/agent-quality-engine/reviewers.json`. Đặt `disabled: true` để thu hồi danh tính. Nếu dùng `personId`, cả hai mục phải có ID người khác nhau do quản trị viên cấp. Không dùng hai tài khoản của cùng người. `node cli.mjs qa-check alice bob` phải trả `READY` trên từng máy tin cậy; đây không phải phê duyệt.
- Đưa JSON {"actor":"alice","reviewer":"bob"} qua stdin vào node cli.mjs qa-review TOKEN để lấy dossier và message. Kiểm tra độc lập nguồn, bản case đã khóa, lịch sử attempt/phiên, receipt và dữ liệu thực. Bản tự khai selfReported không thuộc phạm vi ký. Không ký nếu chỉ có hash mà không đối chiếu được bản gốc.
- Mỗi người dùng bản AQE tin cậy chạy `node cli.mjs qa-message alice bob < draft.json > message.bin` (JSON tối đa 1 MiB). Chỉ ký khi lệnh thành công, sau khi tự kiểm tra dossier. Lệnh đối chiếu kết quả và xuất đúng byte cần ký, không thêm newline. Không ký file rỗng hoặc nội dung do bên gửi tự chọn.
- Trên máy tin cậy, tái tính message = AQE:review:v1: nối SHA-256 hex của JSON.stringify({actor,reviewer,record:dossier}) với khóa mọi object sắp xếp đệ quy theo JS, giữ thứ tự mảng, UTF-8. Đối chiếu với message rồi mỗi người ký Ed25519 lên đúng bytes UTF-8 của message, không thêm newline. Chuyển hai chữ ký Base64 vào actorSignature và reviewerSignature cùng hai ID trong JSON gửi lại qa-review. Không đưa private key vào AQE.
- node cli.mjs qa-status TOKEN kiểm lại phê duyệt đã lưu với registry và bằng chứng hiện hành. Không có phê duyệt đã lưu thì lệnh báo lỗi. Khi chữ ký không hợp lệ, observed không phải verdict chính thức. Chỉ tin kết quả trên bản AQE và máy xác minh được quản lý độc lập. Chữ ký không chứng minh một câu trả lời tự khai là dữ liệu thật.
- Tổng hợp FAIL > BLOCKED > UNKNOWN > PASS. Không lấy mã thoát CLI làm verdict. Không tự thay đổi quyền, baseline, commit hoặc cấu hình host.

## Báo cáo theo ticket

Từ worktree gốc, sau `stop ... done`, dùng token của attempt cuối. Xuất ra ngoài worktree để không thay đổi fingerprint:

```sh
node "$AQE" qa-report "$TOKEN" md "$PUBLIC_TICKET" > "$OUT/report.md"
node "$AQE" qa-report "$TOKEN" json > "$OUT/report.json"
```

`AQE` trỏ tới `cli.mjs`, `OUT` là thư mục riêng được bảo vệ. Bỏ đối số ticket để dùng mã băm. Chỉ truyền mã công khai trùng lúc register, tối đa 64 ký tự theo định dạng identifier. Chỉ dùng tên case, assertion và môi trường không nhạy cảm. Báo cáo là ảnh chụp tại lúc xuất, không phải bằng chứng đã ký. Xem `verified`, `approvalStatus` và `verdict` riêng. `STALE_EVIDENCE` giữ lịch sử nhưng không cấp coverage hiện tại. `INSUFFICIENT_EVIDENCE` không cho ký. Khi đã lưu duyệt, dùng `qa-status`, không gửi lại `qa-review`. Không đưa dossier hoặc file chữ ký lên ticket.
