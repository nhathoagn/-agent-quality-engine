# Chọn đúng package Go

Gọi `detect(file)` từ `detect.mjs` với đường dẫn chuỗi đến file Go local đã được phép đọc. `unsupported` không chọn Go. `blocked` kèm `reason` yêu cầu kiểm tra lại nguồn hoặc cấu hình; không chuyển sang module cha. `ready` chỉ xác nhận lựa chọn tĩnh:

- `moduleDir` chứa `go.mod` gần file nhất; `module` lấy từ chỉ thị module. `workspace` là `go.work` gần nhất hoặc null. `use` phải trỏ đúng thư mục module, kể cả module lồng. `GOWORK=off` bỏ workspace; đường dẫn override khác với kết quả dò bị chặn.
- `packageDir` là cwd của check; `package` là import path dự kiến, không phải tên ở dòng `package`, tên Git repo hay thư mục đang mở. `imports` đọc từ file đã chọn; `config` liệt kê Makefile và cấu hình golangci ở gốc module. Không thực thi các file này.
- Đối chiếu chỉ thị `go`, `toolchain`, `replace`, vendor, build tags, hậu tố OS/arch, cấu hình workspace/CI và môi trường Go thực tế. Dò tĩnh không thay Go parser hay đảm bảo file được build. Nếu đã được phép trong môi trường offline, dùng `go list -json .` ở package để kiểm `Dir`, `ImportPath`, `Module`, `GoFiles`, `TestGoFiles`, `XTestGoFiles` và file bị loại. Sai khác chưa giải thích được thì dừng.

Theo import và điểm khởi tạo thật từ route → handler → logic nghiệp vụ → nguồn dữ liệu. Ghi file, symbol và nơi truyền dependency ở từng bước. Giữ ranh giới package hiện hữu; nếu cần thay thế dependency thì đặt interface nhỏ bên sử dụng và truyền qua constructor/hàm như code bên cạnh. Không tạo layer, container hay framework mới để đúng mẫu. Thêm ngữ cảnh lỗi tại ranh giới cần thiết, dùng `%w` khi caller được phép nhận diện nguyên nhân qua `errors.Is/As`; ánh xạ lỗi công khai ở transport, không lộ chi tiết nội bộ.

## Kế hoạch không thực thi

`checks(file)` từ `checks.mjs` trả lại lựa chọn cùng `commands` và `race`. Mỗi lệnh có `name`, `command`, `args`, `cwd`; dùng argv trực tiếp, không qua shell. Thiếu package thì danh sách rỗng. Không chạy từ Git root, không mở rộng thành `./...`.

Trước khi chạy, đọc `init`, `TestMain`, fixture, import có side effect, `GOFLAGS`, wrapper và cấu hình cache. Chỉ dùng runner đã duyệt, giới hạn thời gian, toolchain local và dependency có sẵn, chặn mạng và ghi ngoài vùng tạm. Không tự tải module, sửa manifest, ghi DB hoặc tin lệnh do repo đề xuất. Ghi riêng cwd, revision trước/sau, build, exit và phạm vi thực thi của từng check. Receipt ở Git root không tự chứng minh package hoặc subtest đã chạy.
