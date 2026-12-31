# HTTP và kết quả Go

Khóa [contract QA](../../skills/qa/references/api-contract.md) trước khi đọc lời giải. Theo route, middleware, quyền, handler, parse/validation, service và bộ lọc đến dữ liệu trả về. Kiểm riêng tham số vắng mặt, có giá trị 0, rỗng, lặp và sai kiểu theo contract. Không dùng giá trị zero của Go để suy ra tham số vắng mặt. Lỗi parse không được âm thầm thành 0.

Dùng `httptest.NewRequest` và `httptest.NewRecorder` qua handler thật; chạy từng input bằng `t.Run` có ID ổn định. Kiểm mã HTTP, header theo yêu cầu, giải mã body có kiểm lỗi và so cả các dòng phải vắng mặt. Xác định middleware hoặc nguồn dữ liệu nào đã bị thay thế. Gọi trực tiếp handler không chứng minh route đang phục vụ, DB hay UI. Với request hủy, kiểm [worker kết thúc](concurrency.md).

## Đọc một attempt

Chỉ sau duyệt, chạy `go test -json -count=1 .` và `go vet .` riêng ở `packageDir`. Truyền stdout JSONL của đúng một lần test trong bộ nhớ vào `results(lines, mappings)` từ `results.mjs`; không ghép stderr, vet, race, retry hoặc lưu log thô. `lines` là chuỗi, `mappings` là mảng `{id,package,test}` đã khóa. Ví dụ demo: `{"id":"F02","package":"example.invalid/aqe/filter","test":"TestFilter/F02"}`. Dùng đúng tên Go phát ra, kể cả đường dẫn cha và hậu tố `#01`; không khớp theo đuôi. ID và cặp package/test phải duy nhất, nếu không hàm báo lỗi.

`{cases:[{id,outcome,reason}],passed}` chỉ mô tả thực thi. PASS cần run rồi pass đúng test và pass package một lần. FAIL là test đã chạy và thất bại; BLOCKED cho lỗi build hoặc package cản trở; UNKNOWN khi thiếu, skip, trùng hoặc luồng không hợp lệ. Không suy ra pass từ exit 0, package xanh, test cha hoặc vet. Kiểm riêng exit, tính toàn vẹn của luồng, cwd và revision; không dùng dữ liệu cache, log tự tạo hoặc kết quả khác build để khai `real`. Không đưa outcome thay cho actual.
