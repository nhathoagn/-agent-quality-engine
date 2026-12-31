# V01 — DEMO, không tính baseline

Nguồn: lựa chọn demo local của người dùng và ba đầu vào tại [plan.md](plan.md) mục Quyết định cần chứng minh. Không có ticket, spec nghiệp vụ, ứng dụng React + Go hoặc người duyệt độc lập được chỉ định. Người phân xử khi chuyển sang pilot thật: chủ yêu cầu hoặc QA do chủ yêu cầu chỉ định, không phải Coding Agent. Không tự nhận đây là hành vi hệ thống thật.

Dữ liệu quy ước trên giấy: A có status=0, B có status=1. Lọc chính xác theo số nguyên 0 hoặc 1. Thiếu tham số nghĩa là không lọc; chuỗi sai kiểu là lỗi, không tự chuyển về 0. Các mã HTTP sau là quy ước demo.

| Case | Request mô tả | Expected HTTP / dữ liệu | Expected UI |
|---|---|---|---|
| F01 | Không truyền status | 200; A và B | Hiện đủ hai dòng |
| F02 | status=0 | 200; chỉ A | Bộ lọc giữ 0, không hiện B |
| F03 | status=abc | 400; lỗi trường status | Báo lỗi, không hiển thị kết quả thành công |

P0 chỉ kiểm tra chẩn đoán plugin. Không gửi request, kết nối DB, gọi model hoặc ghi cấu hình cá nhân. Không có kết quả actual; trạng thái kiểm chứng nghiệp vụ UNKNOWN. Trước khi tính baseline phải có ticket đã duyệt, người xác nhận độc lập, revision, build, đích local, kết nối và kiểm tra quyền; dùng ID mới thay vì đổi nhãn demo.

## V09 — Thiết kế trước can thiệp

Dùng [quy trình đăng ký P2](baseline.md). Tập thật chưa mở. Chỉ nhận ticket mới đã được chủ yêu cầu duyệt, phân loại trước khi có kết quả. Không đổi nhãn dữ liệu demo. So quy trình hiện tại với đúng một thay đổi đã duyệt, giữ cùng host/phiên bản, model, quyền, bộ công cụ, profile, loại việc và độ khó. Phân bổ trước theo cặp ticket tương đương; không tự chọn lại nhóm sau khi có kết quả. Tách hai nhóm bằng hai worktree cùng repo, cùng revision xuất phát; không trộn lượt replay với ticket mới.

| Tiêu chí đã chốt | Điều kiện để cân nhắc thử tiếp |
|---|---|
| Mẫu thăm dò | Ít nhất 30 ticket thật khác nhau mỗi nhóm tương đương, không tính lượt chạy lại. Không phải chứng minh thống kê |
| Chính | `firstPass` trên toàn bộ task tăng ít nhất 10 **điểm phần trăm** |
| Công người | Phút reviewer trung bình trên task không tăng; đối chiếu với người phụ trách từng ticket |
| Chi phí | Chi phí mỗi task bàn giao đúng tăng tối đa 0%; tính cả chi phí làm lại |
| Chất lượng | Không tăng tỷ lệ chưa xác định, không giảm coverage, không tăng lỗi nghiêm trọng. Theo dõi mở lại đủ 14 ngày cho cả hai nhóm |
| Dừng | Dừng ngay khi vi phạm an toàn. Thiếu dữ liệu, phiên bản không tương đương, mất task hết hạn hoặc chưa phân xử thì không kết luận; không tự đổi quy trình |

Trước khi quyết định, đối chiếu từng ticket gốc với kết quả lần đầu, lịch sử sửa, công reviewer, chi phí và nguyên nhân mở lại. Chỉ chọn vấn đề ưu tiên khi có nguồn độc lập. Hiện tại các số liệu thật là N/A. Không dùng dữ liệu tự khai để tự phê duyệt.
