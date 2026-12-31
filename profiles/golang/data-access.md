# Ranh giới dữ liệu — chỉ đọc mã

Theo dependency thực từ service đến repository và driver. Xác định in-memory, mock hay DB thật; không suy ra DB từ tên hàm. Không mở kết nối, chạy migration, seed, reset, ghi thử rồi rollback hoặc dùng fixture có thể thay đổi dữ liệu.

- Đối chiếu điều kiện lọc, tham số bind, tenant/quyền, NULL khác 0, thứ tự và phân trang. Kiểm truyền context đến driver, lỗi `Scan`, `rows.Err` và `Close`, phân biệt không có bản ghi với lỗi truy vấn.
- Vẽ đường `BeginTx` → thao tác → `Commit` hoặc `Rollback`. Xác định bên sở hữu transaction, kiểm mọi thao tác dùng cùng transaction, mức cô lập theo yêu cầu, nhánh lỗi/hủy/panic, lỗi commit và xử lý rollback không che lỗi gốc. Không coi lỗi commit là bằng chứng có thể retry an toàn.
- Báo riêng điều đã thấy trong mã, điều test in-memory đã chứng minh và điều chưa kiểm được ở DB. Demo chỉ có dữ liệu trong bộ nhớ không xác nhận SQL, transaction, khóa hay hiệu năng DB.
