# Contract API độc lập

Theo [thiết kế case](case-design.md), khóa nguồn đã duyệt và phiên bản trước khi xem handler. Với mỗi ID ghi method, route, quyền, input có kiểu, cách mã hóa trên wire, dataset, build, môi trường và expected. Phân biệt tham số vắng mặt, rỗng, null và số 0. Ghi chính xác status, trường lỗi, kiểu dữ liệu, tập dòng phải có và phải vắng, thứ tự nếu có ý nghĩa và tác dụng phụ bị cấm. Thiếu quyết định nghiệp vụ thì giữ khoảng trống hoặc BLOCKED; không lấy response hiện tại làm expected.

[Demo F01–F03](../../../tasks/pilot.md) dùng GET `/api`: bỏ status, gửi `?status=0`, gửi `?status=abc`. Khóa riêng từng case và đối chiếu bảng pilot; mã 200 không thay cho kiểm dữ liệu. Demo không phải yêu cầu thật và không tính baseline.

Khi dùng [Go](../../../profiles/golang/http.md), nối ID với package và tên subtest đầy đủ trước lần chạy. Khi quan sát qua UI, đối chiếu request thực với input đã khóa rồi so riêng response và phần hiển thị trong cùng role, build, locale, timezone, viewport và dataset. Request thiếu 0 khác với API nhận đúng 0 nhưng trả thừa dòng. Không ghép quan sát khác build, mock hoặc retry vào cùng attempt.

Chỉ gửi trường actual đã quan sát và được phép vào quy trình QA; không điền từ expected, PASS của test hay mã thoát. Không lưu payload thô, header bí mật hoặc thông tin cá nhân. Không có đường kiểm an toàn thì báo BLOCKED. Chỉ kết luận chính thức qua hồ sơ được duyệt độc lập.
